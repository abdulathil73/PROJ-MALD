import { DynamicStructuredTool } from "@langchain/core/tools";
import { z } from "zod";
import {
  Database,
  executeReadOnlyQuery,
  getGodownClimate,
  buildStockIndexFromEntries,
} from "../../db/index.js";
import { compactToolOutput } from "./contextManager.js";
import {
  buildDuplicateAuditPayload,
  deduplicateRecords,
  deduplicateSqlResultRows,
  scanDatabaseForDuplicates,
  type DuplicateGroupInfo,
} from "./dbDeduplicator.js";
import { governancePolicy, maskDataForRole, validateReadOnlySql } from "./guardrails.js";
import type { AgentTraceSession, CitationItem } from "./observability.js";
import {
  detectNaturalKeyColumn,
  formatCompactSchemaDigest,
  type LiveSchemaSnapshot,
} from "./schemaRegistry.js";
import {
  hybridSearchKnowledge,
  type AccessRole,
  type RetrievedKnowledgeChunk,
} from "./vectorStore.js";

export interface UIDirectivePayload {
  action: "render_chart" | "draft_invoice" | "navigate";
  chart?: {
    type: "bar" | "pie";
    title: string;
    dataset: Array<{ label: string; value: number }>;
  };
  invoice?: {
    productId: string;
    productName: string;
    godown: string;
    quantity: number;
    pricePerUnit: number;
    type: "in" | "out";
    partner: string;
  };
  page?: string;
  label?: string;
}

export interface ToolExecutionCollector {
  toolsCalled: string[];
  rawPayloads: any[];
  databaseContext: Record<string, any>;
  retrievedDocs: RetrievedKnowledgeChunk[];
  citations: CitationItem[];
  directives: UIDirectivePayload[];
  entities: Record<string, string | number>;
}

export function createToolCollector(): ToolExecutionCollector {
  return {
    toolsCalled: [],
    rawPayloads: [],
    databaseContext: {},
    retrievedDocs: [],
    citations: [],
    directives: [],
    entities: {},
  };
}

function addCitation(collector: ToolExecutionCollector, citation: CitationItem) {
  const exists = collector.citations.some(
    (c) => c.sourceType === citation.sourceType && c.sourceId === citation.sourceId
  );
  if (!exists) collector.citations.push(citation);
}

/**
 * Builds the RBAC-filtered, deduplicating & schema-adaptive LangChain tools.
 */
export function buildGovernedErpTools(params: {
  role?: AccessRole;
  schema: LiveSchemaSnapshot;
  trace: AgentTraceSession;
  collector: ToolExecutionCollector;
  includeDuplicateReport?: boolean;
}): DynamicStructuredTool[] {
  const { schema, trace, collector } = params;
  const role: AccessRole = params.role || "EMPLOYEE";
  const includeDuplicateReport = Boolean(params.includeDuplicateReport);
  const maybeDuplicateAudit = (groups: DuplicateGroupInfo[]) =>
    includeDuplicateReport ? buildDuplicateAuditPayload(groups) : undefined;
  const allowedSet = new Set(governancePolicy.allowedTools || []);

  const wrapTool = <S extends z.ZodObject<any>>(config: {
    name: string;
    description: string;
    schema: S;
    execute: (input: z.infer<S>) => Promise<any>;
  }): DynamicStructuredTool | null => {
    if (!allowedSet.has(config.name)) return null;

    return new DynamicStructuredTool({
      name: config.name,
      description: config.description,
      schema: config.schema,
      func: async (input: z.infer<S>) => {
        collector.toolsCalled.push(config.name);
        return trace.withSpan(
          `tool:${config.name}`,
          async () => {
            const raw = await config.execute(input);
            const masked = maskDataForRole(raw, role);
            collector.rawPayloads.push(masked);
            const prev = collector.databaseContext[config.name];
            collector.databaseContext[config.name] = prev
              ? Array.isArray(prev)
                ? [...prev, masked]
                : [prev, masked]
              : masked;
            return compactToolOutput(config.name, masked);
          },
          { input }
        );
      },
    });
  };

  const tools: Array<DynamicStructuredTool | null> = [
    // 1. Stocks, Godowns, Packing/Prices, Perishable Expiry & Spoilages (Deduplicated + DB Duplicate Alert)
    wrapTool({
      name: "query_stock_and_godowns",
      description:
        "Query live product inventory, multi-godown stock distribution, packing types/prices, unit buy/sell prices, GST, margins, low-stock items, perishable batches nearing expiry, closing stock, and warehouse spoilage records. Automatically returns unique deduplicated records.",
      schema: z.object({
        productSearch: z
          .string()
          .optional()
          .describe("Optional product name or partial keyword, e.g. 'Saffron', 'Cardamom', 'Mango'."),
        category: z
          .string()
          .optional()
          .describe("Optional product category filter, e.g. 'Spices', 'Dry Fruits', 'Fruits', 'Vegetables'."),
        godown: z
          .string()
          .optional()
          .describe("Optional godown/warehouse code or name, e.g. 'CGP', 'CGD', 'CSD'."),
        lowStockThreshold: z
          .number()
          .optional()
          .describe("If set (e.g. 100), filters products whose current stock is below this threshold."),
        includeExpiringWithinDays: z
          .number()
          .optional()
          .describe("If set (e.g. 14), includes inbound perishable batches expiring within N days."),
      }),
      execute: async (input) => {
        if (input.productSearch) collector.entities.productSearch = input.productSearch;
        if (input.godown) collector.entities.godown = input.godown;
        if (input.category) collector.entities.category = input.category;

        const [rawProducts, entries, spoilages, allGodowns, godownMasterRows] = await Promise.all([
          Database.getProducts(),
          Database.getEntries(),
          Database.getSpoilages(),
          Database.getGodowns(),
          schema.godownMasterTableName && schema.tables[schema.godownMasterTableName]
            ? executeReadOnlyQuery(`SELECT * FROM "${schema.godownMasterTableName}" LIMIT 50`).catch(() => [])
            : Promise.resolve([] as any[]),
        ]);

        // Deduplicate products by normalized name so duplicate rows in DB are never shown or double-counted
        const prodDedup = deduplicateRecords(rawProducts, {
          entity: "Product",
          keyFn: (p) => p?.name,
          labelFn: (p) => String(p?.name || p?.id || ""),
        });

        const godownMasterDedup = deduplicateRecords(godownMasterRows, {
          entity: "Godown",
          keyFn: (g: any) => g?.code || g?.name,
          labelFn: (g: any) => String(g?.code || g?.name || ""),
        });

        const duplicateGroups: DuplicateGroupInfo[] = [
          ...prodDedup.duplicateGroups,
          ...godownMasterDedup.duplicateGroups,
        ];

        const products = prodDedup.uniqueRows;
        const godownMasterByCode = new Map<string, any>();
        for (const gm of godownMasterDedup.uniqueRows) {
          const code = String(gm?.code || "").trim().toUpperCase();
          if (code) godownMasterByCode.set(code, gm);
        }

        const uniqueGodownCodes = Array.from(
          new Set([
            ...allGodowns.map((g) => String(g).trim().toUpperCase()).filter(Boolean),
            ...Array.from(godownMasterByCode.keys()),
          ])
        );

        const prodNeedle = input.productSearch?.trim().toLowerCase();
        const catNeedle = input.category?.trim().toLowerCase();
        const godownNeedle = input.godown?.trim().toLowerCase().replace(/\bgodown\b|\bwarehouse\b/g, "").trim();

        const matchedGodowns = godownNeedle
          ? uniqueGodownCodes.filter((g) => {
              const gm = godownMasterByCode.get(g);
              const gmName = String(gm?.name || "").toLowerCase();
              return g.toLowerCase().includes(godownNeedle) || gmName.includes(godownNeedle);
            })
          : uniqueGodownCodes;

        const stockIndex = buildStockIndexFromEntries(entries, products);
        const enrichedProducts = products
          .filter((p) => {
            if (prodNeedle && !p.name.toLowerCase().includes(prodNeedle) && !p.id.toLowerCase().includes(prodNeedle)) {
              return false;
            }
            if (catNeedle && !p.category.toLowerCase().includes(catNeedle)) {
              return false;
            }
            return true;
          })
          .map((p: any) => {
            const godownBreakdown: Record<string, number> = {};
            const prodGodownMap = stockIndex.byProductGodown.get(p.id);
            let computedTotal = 0;
            for (const g of uniqueGodownCodes) {
              const gStock =
                p.godownStocks && typeof p.godownStocks[g] === "number"
                  ? Number(p.godownStocks[g])
                  : Number(prodGodownMap?.get(g) || 0);
              if (gStock !== 0) godownBreakdown[g] = Number(gStock.toFixed(2));
              computedTotal += gStock;
            }
            const totalStock =
              typeof p.stock === "number" && !Number.isNaN(p.stock)
                ? Number(p.stock)
                : Number(computedTotal.toFixed(2));

            const stockInTargetGodown = godownNeedle
              ? matchedGodowns.reduce((acc, g) => acc + (godownBreakdown[g] || 0), 0)
              : totalStock;

            return {
              id: p.id,
              name: p.name,
              category: p.category,
              unit: p.unit,
              ...(p.packingType ? { packingType: p.packingType } : {}),
              ...(p.packingPrices && Object.keys(p.packingPrices).length > 0 ? { packingPrices: p.packingPrices } : {}),
              buyPrice: p.buyPrice,
              sellPrice: p.sellPrice,
              gstPercent: p.gstPercent ?? 0,
              unitMargin: Number((p.sellPrice - p.buyPrice).toFixed(2)),
              isPerishable: p.isPerishable,
              expiryDays: p.expiryDays,
              totalStock,
              ...(godownNeedle ? { stockInFilteredGodown: stockInTargetGodown } : {}),
              inventoryValuationSellMvr: Number((stockInTargetGodown * p.sellPrice).toFixed(2)),
              godownBreakdown,
            };
          })
          .filter((p) => {
            if (godownNeedle && (p.stockInFilteredGodown ?? 0) <= 0 && !prodNeedle) return false;
            if (typeof input.lowStockThreshold === "number") {
              return p.totalStock < input.lowStockThreshold;
            }
            return true;
          });

        const godownSummaries = matchedGodowns.map((g) => {
          let totalUnits = 0;
          let distinctSkus = 0;
          let totalValueSellMvr = 0;
          for (const p of enrichedProducts) {
            const qty = p.godownBreakdown[g] || 0;
            if (qty > 0) {
              distinctSkus++;
              totalUnits += qty;
              totalValueSellMvr += qty * p.sellPrice;
            }
          }
          const master = godownMasterByCode.get(g);
          return {
            godown: g,
            ...(master?.name ? { godownName: master.name } : {}),
            ...(master?.location ? { location: master.location } : {}),
            ...(master?.manager_name ? { manager: master.manager_name } : {}),
            ...(master?.status ? { status: master.status } : {}),
            climateSpec: master?.temperature || getGodownClimate(g),
            distinctSkus,
            totalUnits: Number(totalUnits.toFixed(2)),
            totalValueSellMvr: Number(totalValueSellMvr.toFixed(2)),
          };
        });

        let expiringBatches: any[] | undefined;
        if (typeof input.includeExpiringWithinDays === "number" || enrichedProducts.some((p) => p.isPerishable)) {
          const windowDays = input.includeExpiringWithinDays ?? 14;
          const now = Date.now();
          expiringBatches = entries
            .filter((e) => e.type === "in" && Boolean(e.expiryDate))
            .map((e) => {
              const prod = products.find((p) => p.id === e.productId);
              const daysLeft = Math.ceil((new Date(e.expiryDate!).getTime() - now) / 86_400_000);
              return {
                entryId: e.id,
                productName: prod?.name || e.productId,
                godown: e.godown,
                quantity: e.quantity,
                expiryDate: e.expiryDate,
                daysLeft,
              };
            })
            .filter((b) => b.daysLeft <= windowDays)
            .sort((a, b) => a.daysLeft - b.daysLeft)
            .slice(0, 12);
        }

        const filteredSpoilages = spoilages.filter((s) => {
          if (prodNeedle && !s.productName.toLowerCase().includes(prodNeedle)) return false;
          if (godownNeedle && !s.godown.toLowerCase().includes(godownNeedle)) return false;
          return true;
        });

        addCitation(collector, {
          sourceType: "postgres_view",
          sourceId: "v_ai_product_stock",
          label: "PostgreSQL Products, Godown Stocks & Spoilages",
        });

        const dupAudit = maybeDuplicateAudit(duplicateGroups);

        return {
          currency: "MVR",
          ...(products.length === 0
            ? {
                inventoryStatus:
                  "This branch currently has 0 products recorded in its live inventory ledger. Report this directly and politely without running extra queries.",
              }
            : {}),
          matchedProductsCount: enrichedProducts.length,
          totalCatalogStockUnits: Number(
            enrichedProducts.reduce((s, p) => s + p.totalStock, 0).toFixed(2)
          ),
          totalCatalogSellValueMvr: Number(
            enrichedProducts.reduce((s, p) => s + p.inventoryValuationSellMvr, 0).toFixed(2)
          ),
          godownSummaries,
          products: enrichedProducts.slice(0, 25),
          spoilageSummary: {
            incidentsCount: filteredSpoilages.length,
            totalSpoiledUnits: Number(filteredSpoilages.reduce((s, r) => s + r.quantity, 0).toFixed(2)),
            totalLossMvr: Number(filteredSpoilages.reduce((s, r) => s + r.totalLoss, 0).toFixed(2)),
            recentIncidents: filteredSpoilages.slice(-8),
          },
          ...(expiringBatches && expiringBatches.length > 0 ? { expiringBatches } : {}),
          ...(dupAudit ? { databaseDuplicateAudit: dupAudit } : {}),
        };
      },
    }),

    // 2. Customers, Credit Limits, Overdue Receivables & Credit Reminders (Deduplicated + DB Duplicate Alert)
    wrapTool({
      name: "query_customers_and_credit",
      description:
        "Query customer details, contact/GST info, credit limits, total sales billed, paid amounts, outstanding receivables, overdue credit accounts, and credit recovery reminders. Automatically returns unique deduplicated customer records.",
      schema: z.object({
        customerSearch: z.string().optional().describe("Optional customer name, GST, or city keyword."),
        onlyWithOutstandingBalance: z
          .boolean()
          .optional()
          .describe("Set true to return only customers who currently owe unpaid credit balances."),
      }),
      execute: async (input) => {
        if (input.customerSearch) collector.entities.customerSearch = input.customerSearch;

        const clauses: string[] = [];
        const sqlParams: any[] = [];

        if (input.customerSearch?.trim()) {
          sqlParams.push(`%${input.customerSearch.trim()}%`);
          clauses.push(
            `(customer_name ILIKE $${sqlParams.length} OR address ILIKE $${sqlParams.length} OR gst_no ILIKE $${sqlParams.length})`
          );
        }
        if (input.onlyWithOutstandingBalance) {
          clauses.push(`outstanding_balance > 0`);
        }

        const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
        const [allCustomersRaw, matchedRaw, reminderSummary] = await Promise.all([
          executeReadOnlyQuery<any>(
            `SELECT * FROM v_ai_customer_credit ORDER BY outstanding_balance DESC, total_sales_amount DESC`
          ),
          executeReadOnlyQuery<any>(
            `SELECT * FROM v_ai_customer_credit ${whereSql} ORDER BY outstanding_balance DESC, total_sales_amount DESC LIMIT 60`,
            sqlParams
          ),
          schema.creditReminderTableName && schema.tables[schema.creditReminderTableName]
            ? executeReadOnlyQuery<any>(
                `SELECT status, channel, COUNT(*)::int AS count FROM "${schema.creditReminderTableName}" GROUP BY status, channel`
              ).catch(() => [])
            : Promise.resolve([] as any[]),
        ]);

        const allDedup = deduplicateRecords(allCustomersRaw, {
          entity: "Customer",
          keyFn: (c) => c?.customer_name,
          labelFn: (c) => String(c?.customer_name || ""),
        });

        const matchedDedup = deduplicateRecords(matchedRaw, {
          entity: "Customer",
          keyFn: (c) => c?.customer_name,
          labelFn: (c) => String(c?.customer_name || ""),
        });

        const uniqueAll = allDedup.uniqueRows;
        const portfolioSummary = {
          total_customers: uniqueAll.length,
          customers_with_dues: uniqueAll.filter((c) => Number(c.outstanding_balance || 0) > 0).length,
          total_sales: Number(
            uniqueAll.reduce((sum, c) => sum + Number(c.total_sales_amount || 0), 0).toFixed(2)
          ),
          total_outstanding: Number(
            uniqueAll.reduce((sum, c) => sum + Number(c.outstanding_balance || 0), 0).toFixed(2)
          ),
        };

        addCitation(collector, {
          sourceType: "postgres_view",
          sourceId: "v_ai_customer_credit",
          label: "PostgreSQL Customers & Credit Receivables Ledger",
        });

        const dupAudit = maybeDuplicateAudit(allDedup.duplicateGroups);

        return {
          currency: "MVR",
          portfolioSummary,
          matchedCustomers: matchedDedup.uniqueRows.slice(0, 30),
          ...(reminderSummary.length > 0 ? { creditReminderSummary: reminderSummary } : {}),
          ...(dupAudit ? { databaseDuplicateAudit: dupAudit } : {}),
        };
      },
    }),

    // 3. Suppliers & Inbound Purchases (Deduplicated + DB Duplicate Alert)
    wrapTool({
      name: "query_suppliers_and_purchases",
      description:
        "Query supplier master records, contact/GST details, inbound shipment counts, and purchase totals. Automatically returns unique deduplicated supplier entries.",
      schema: z.object({
        supplierSearch: z.string().optional().describe("Optional supplier/vendor name or location keyword."),
      }),
      execute: async (input) => {
        if (input.supplierSearch) collector.entities.supplierSearch = input.supplierSearch;
        const sqlParams: any[] = [];
        let whereSql = "";
        if (input.supplierSearch?.trim()) {
          sqlParams.push(`%${input.supplierSearch.trim()}%`);
          whereSql = `WHERE supplier_name ILIKE $1 OR address ILIKE $1 OR gst_no ILIKE $1`;
        }

        const rawRows = await executeReadOnlyQuery<any>(
          `SELECT * FROM v_ai_supplier_summary ${whereSql} ORDER BY total_purchase_amount DESC LIMIT 60`,
          sqlParams
        );

        const dedup = deduplicateRecords(rawRows, {
          entity: "Supplier",
          keyFn: (s) => s?.supplier_name,
          labelFn: (s) => String(s?.supplier_name || ""),
        });

        addCitation(collector, {
          sourceType: "postgres_view",
          sourceId: "v_ai_supplier_summary",
          label: "PostgreSQL Suppliers & Purchase Shipments",
        });

        const dupAudit = maybeDuplicateAudit(dedup.duplicateGroups);

        return {
          currency: "MVR",
          supplierCount: dedup.uniqueRows.length,
          suppliers: dedup.uniqueRows.slice(0, 25),
          ...(dupAudit ? { databaseDuplicateAudit: dupAudit } : {}),
        };
      },
    }),

    // 4. Financials, P&L, Vouchers, BRS & Import Costing Overview (Deduplicated + DB Duplicate Alert)
    wrapTool({
      name: "query_financials_and_vouchers",
      description:
        "Query company financial performance: total sales revenue, purchase cost, gross profit, spoilage losses, payment modes, accounting vouchers, Bank Reconciliation Statements (BRS), and import costing overheads.",
      schema: z.object({
        dateFrom: z.string().optional().describe("Optional start date in YYYY-MM-DD format."),
        dateTo: z.string().optional().describe("Optional end date in YYYY-MM-DD format."),
        voucherType: z
          .enum(["payment", "receipt", "contra", "usd_contra", "journal"])
          .optional()
          .describe("Optional filter for accounting voucher type."),
      }),
      execute: async (input) => {
        const entryClauses: string[] = [`COALESCE(sub_type, '') NOT IN ('quotation', 'purchase_order')`];
        const entryParams: any[] = [];
        if (input.dateFrom) {
          entryParams.push(input.dateFrom);
          entryClauses.push(`date >= $${entryParams.length}`);
        }
        if (input.dateTo) {
          entryParams.push(input.dateTo);
          entryClauses.push(`date <= $${entryParams.length}`);
        }

        const [pnlRows, voucherAgg, rawVouchers, spoilageAgg, dupVouchers, dupInvoices, latestBrs] = await Promise.all([
          executeReadOnlyQuery<{
            sales_count: number;
            purchase_count: number;
            gross_sales_revenue: number;
            total_purchase_spend: number;
            cash_sales: number;
            credit_sales: number;
          }>(
            `SELECT
              COUNT(*) FILTER (WHERE type = 'out')::int AS sales_count,
              COUNT(*) FILTER (WHERE type = 'in')::int AS purchase_count,
              ROUND(COALESCE(SUM(CASE WHEN type = 'out' THEN (CASE WHEN grand_total > 0 THEN grand_total ELSE quantity * price_per_unit END) ELSE 0 END), 0)::numeric, 2)::double precision AS gross_sales_revenue,
              ROUND(COALESCE(SUM(CASE WHEN type = 'in' THEN (CASE WHEN grand_total > 0 THEN grand_total ELSE quantity * price_per_unit END) ELSE 0 END), 0)::numeric, 2)::double precision AS total_purchase_spend,
              ROUND(COALESCE(SUM(CASE WHEN type = 'out' AND COALESCE(payment_type, 'cash') = 'cash' THEN (CASE WHEN grand_total > 0 THEN grand_total ELSE quantity * price_per_unit END) ELSE 0 END), 0)::numeric, 2)::double precision AS cash_sales,
              ROUND(COALESCE(SUM(CASE WHEN type = 'out' AND payment_type = 'credit' THEN (CASE WHEN grand_total > 0 THEN grand_total ELSE quantity * price_per_unit END) ELSE 0 END), 0)::numeric, 2)::double precision AS credit_sales
            FROM stock_entries
            WHERE ${entryClauses.join(" AND ")}`,
            entryParams
          ),
          executeReadOnlyQuery(
            `SELECT type, COUNT(*)::int AS voucher_count, ROUND(COALESCE(SUM(amount), 0)::numeric, 2)::double precision AS total_amount
             FROM vouchers
             GROUP BY type
             ORDER BY total_amount DESC`
          ),
          executeReadOnlyQuery<any>(
            input.voucherType
              ? `SELECT voucher_no, type, date, debit_account, credit_account, amount, mode, narration FROM vouchers WHERE type = $1 ORDER BY date DESC, seq_order DESC LIMIT 30`
              : `SELECT voucher_no, type, date, debit_account, credit_account, amount, mode, narration FROM vouchers ORDER BY date DESC, seq_order DESC LIMIT 30`,
            input.voucherType ? [input.voucherType] : []
          ),
          executeReadOnlyQuery<{ spoilage_loss: number; spoilage_count: number }>(
            `SELECT COUNT(*)::int AS spoilage_count, ROUND(COALESCE(SUM(total_loss), 0)::numeric, 2)::double precision AS spoilage_loss FROM spoilages`
          ),
          includeDuplicateReport
            ? executeReadOnlyQuery<{ val: string; cnt: number }>(
                `SELECT MIN(TRIM(voucher_no)) AS val, COUNT(*)::int AS cnt FROM vouchers WHERE COALESCE(TRIM(voucher_no), '') <> '' GROUP BY LOWER(TRIM(voucher_no)) HAVING COUNT(*) > 1 LIMIT 10`
              ).catch(() => [])
            : Promise.resolve([] as Array<{ val: string; cnt: number }>),
          includeDuplicateReport
            ? executeReadOnlyQuery<{ val: string; cnt: number }>(
                `SELECT MIN(TRIM(invoice_no)) AS val, COUNT(*)::int AS cnt FROM stock_entries WHERE COALESCE(TRIM(invoice_no), '') <> '' AND COALESCE(sub_type, '') NOT IN ('stock_transfer', 'closing_stock', 'physical_stock') AND UPPER(TRIM(invoice_no)) NOT LIKE 'PHY-%' GROUP BY LOWER(TRIM(invoice_no)) HAVING COUNT(*) > 1 LIMIT 10`
              ).catch(() => [])
            : Promise.resolve([] as Array<{ val: string; cnt: number }>),
          schema.brsTableName && schema.tables[schema.brsTableName]
            ? executeReadOnlyQuery<any>(
                `SELECT title, bank_account, currency, period_from, period_to, net_difference, matched_count, mismatch_count, status FROM "${schema.brsTableName}" ORDER BY created_at DESC LIMIT 3`
              ).catch(() => [])
            : Promise.resolve([] as any[]),
        ]);

        const voucherDedup = deduplicateRecords(rawVouchers, {
          entity: "Voucher",
          keyFn: (v) => v?.voucher_no || `${v?.type}|${v?.date}|${v?.debit_account}|${v?.credit_account}|${v?.amount}`,
          labelFn: (v) => String(v?.voucher_no || v?.type || "Voucher"),
        });

        const duplicateGroups: DuplicateGroupInfo[] = [
          ...dupVouchers.map((d) => ({ entity: "Voucher", value: d.val, occurrencesInDb: Number(d.cnt) })),
          ...dupInvoices.map((d) => ({ entity: "Invoice Number", value: d.val, occurrencesInDb: Number(d.cnt) })),
        ];

        const pnl = pnlRows[0] || {
          sales_count: 0,
          purchase_count: 0,
          gross_sales_revenue: 0,
          total_purchase_spend: 0,
          cash_sales: 0,
          credit_sales: 0,
        };
        const spLoss = spoilageAgg[0]?.spoilage_loss || 0;
        const netTradingSurplus = Number(
          (pnl.gross_sales_revenue - pnl.total_purchase_spend - spLoss).toFixed(2)
        );

        addCitation(collector, {
          sourceType: "postgres_table",
          sourceId: "stock_entries+vouchers+spoilages",
          label: "PostgreSQL Trading Ledger, Vouchers & Spoilage Write-offs",
        });

        const dupAudit = maybeDuplicateAudit(duplicateGroups);

        return {
          currency: "MVR",
          dateFilter: { from: input.dateFrom || "all", to: input.dateTo || "all" },
          tradingSummary: {
            ...pnl,
            spoilageLossMvr: spLoss,
            netTradingCashSurplusMvr: netTradingSurplus,
          },
          vouchersByType: voucherAgg,
          recentVouchers: voucherDedup.uniqueRows.slice(0, 15),
          ...(latestBrs.length > 0 ? { recentBankReconciliations: latestBrs } : {}),
          ...(dupAudit ? { databaseDuplicateAudit: dupAudit } : {}),
        };
      },
    }),

    // 5. Employees, Staff, Attendance & Payroll (Adaptive: uses `v_ai_employees_overview` / `users` / custom HR tables!)
    wrapTool({
      name: "query_employees_and_staff",
      description:
        "Query company employees, staff directory, roles, salaries, payroll sheets, daily attendance records, and warehouse/sales staff activity. Automatically adapts to live HR/users/attendance/salary tables and returns unique deduplicated records.",
      schema: z.object({
        staffSearch: z.string().optional().describe("Optional employee/staff name, role, godown, or department."),
      }),
      execute: async (input) => {
        if (input.staffSearch) collector.entities.staffSearch = input.staffSearch;

        const duplicateGroups: DuplicateGroupInfo[] = [];

        if (schema.employeeTableName && schema.tables[schema.employeeTableName]) {
          const tableName = schema.employeeTableName;
          const cols = schema.tables[tableName].columns
            .map((c) => c.name)
            .filter((c) => !/password|secret|token/i.test(c) && c !== "extra");
          const selectCols = cols.length > 0 ? cols.map((c) => `"${c}"`).join(", ") : "*";
          const textCols = cols.filter((c) =>
            /name|role|designation|department|godown|email|emp_code|employee_id|responsibility|status/i.test(c)
          );

          const paramsList: any[] = [];
          let whereClause = "";
          if (input.staffSearch?.trim() && textCols.length > 0) {
            paramsList.push(`%${input.staffSearch.trim()}%`);
            whereClause = `WHERE ${textCols.map((c) => `"${c}"::text ILIKE $1`).join(" OR ")}`;
          }

          const [rawRows, attendanceSummary, salarySummary] = await Promise.all([
            executeReadOnlyQuery<any>(`SELECT ${selectCols} FROM "${tableName}" ${whereClause} LIMIT 60`, paramsList),
            schema.attendanceTableName && schema.tables[schema.attendanceTableName]
              ? executeReadOnlyQuery<any>(
                  `SELECT status, COUNT(*)::int AS records_count, MAX(date) AS latest_date FROM "${schema.attendanceTableName}" GROUP BY status`
                ).catch(() => [])
              : Promise.resolve([] as any[]),
            schema.salaryTableName && schema.tables[schema.salaryTableName]
              ? executeReadOnlyQuery<any>(
                  `SELECT month, COUNT(*)::int AS employees_paid, ROUND(COALESCE(SUM(net_payable), 0)::numeric, 2)::double precision AS total_net_payable FROM "${schema.salaryTableName}" GROUP BY month ORDER BY month DESC LIMIT 6`
                ).catch(() => [])
              : Promise.resolve([] as any[]),
          ]);

          const dedup = deduplicateRecords(rawRows, {
            entity: "Employee",
            keyFn: (r) => r?.employee_name || r?.name || r?.employee_id,
            labelFn: (r) => String(r?.employee_name || r?.name || r?.employee_id || "Employee"),
          });
          duplicateGroups.push(...dedup.duplicateGroups);

          addCitation(collector, {
            sourceType: "postgres_table",
            sourceId: tableName,
            label: `PostgreSQL Live Staff, Attendance & Payroll Records`,
          });

          const dupAudit = maybeDuplicateAudit(duplicateGroups);

          return {
            dedicatedEmployeesTablePresent: true,
            totalHeadcount: dedup.uniqueRows.length,
            matchedRecords: dedup.uniqueRows.slice(0, 30),
            ...(attendanceSummary.length > 0 ? { attendanceSummary } : {}),
            ...(salarySummary.length > 0 ? { payrollSummaryByMonth: salarySummary } : {}),
            ...(dupAudit ? { databaseDuplicateAudit: dupAudit } : {}),
          };
        }

        // Fallback if no users/employees table exists
        const [spoilageStaff, entrySalesStaff] = await Promise.all([
          executeReadOnlyQuery<{ staff_name: string; logs_count: number; godowns_covered: string[] }>(`
            SELECT
              COALESCE(NULLIF(TRIM(logged_by), ''), 'Unspecified') AS staff_name,
              COUNT(*)::int AS logs_count,
              ARRAY_AGG(DISTINCT godown) AS godowns_covered
            FROM spoilages
            WHERE COALESCE(TRIM(logged_by), '') <> ''
            GROUP BY COALESCE(NULLIF(TRIM(logged_by), ''), 'Unspecified')
            ORDER BY logs_count DESC
          `),
          executeReadOnlyQuery<{ sales_person: string; entries_count: number }>(`
            SELECT
              TRIM(extra->>'salesPerson') AS sales_person,
              COUNT(*)::int AS entries_count
            FROM stock_entries
            WHERE COALESCE(TRIM(extra->>'salesPerson'), '') <> ''
            GROUP BY TRIM(extra->>'salesPerson')
            ORDER BY entries_count DESC
          `),
        ]);

        addCitation(collector, {
          sourceType: "postgres_table",
          sourceId: "spoilages.logged_by+stock_entries.extra",
          label: "PostgreSQL Operational Staff Logs",
        });

        return {
          dedicatedEmployeesTablePresent: false,
          warehouseSpoilageLoggers: spoilageStaff,
          salesStaffInEntries: entrySalesStaff,
        };
      },
    }),

    // 6. Extended & Newly Added ERP Modules + Adaptive Database Duplicate Audit
    wrapTool({
      name: "query_extended_modules_and_duplicates",
      description:
        "Query newly added & extended ERP modules or (ONLY when explicitly asked by the user) run a database duplicate check: (1) 'duplicates' scans all live tables and identifies duplicates ONLY when the user asks about duplicates, (2) 'brs' for Bank Reconciliation Statements, (3) 'offers' for promotional offers/discounts, (4) 'costing' for landed import costing, (5) 'closing_stock' for closing stock snapshots, (6) 'credit_reminders' for reminder logs, (7) 'master_setup' for categories, units, packing types, account groups & ledgers, or (8) 'custom_table' to adaptively inspect any newly added table in PostgreSQL.",
      schema: z.object({
        module: z.enum([
          "duplicates",
          "brs",
          "offers",
          "costing",
          "closing_stock",
          "credit_reminders",
          "master_setup",
          "custom_table",
        ]),
        search: z.string().optional().describe("Optional keyword filter or custom table name."),
      }),
      execute: async (input) => {
        if (input.module === "duplicates") {
          const scan = await scanDatabaseForDuplicates(schema);
          addCitation(collector, {
            sourceType: "postgres_table",
            sourceId: "live_duplicate_audit",
            label: "PostgreSQL Live Duplicate Audit",
          });
          return {
            auditType: "database_duplicate_scan",
            scannedEntities: scan.scannedEntities,
            duplicatesDetectedInDb: scan.duplicatesDetectedInDb,
            totalDuplicateGroups: scan.totalDuplicateGroups,
            duplicateRecords: scan.duplicateRecords,
            summaryNote: scan.duplicatesDetectedInDb
              ? "Duplicates were identified in the database. Report each duplicate clearly with its category/entity name and occurrence count, without listing duplicate rows multiple times."
              : "No duplicate records were detected across the scanned database tables.",
          };
        }

        if (input.module === "brs" && schema.brsTableName && schema.tables[schema.brsTableName]) {
          const raw = await executeReadOnlyQuery<any>(
            `SELECT * FROM "${schema.brsTableName}" ORDER BY created_at DESC LIMIT 25`
          );
          const dedup = deduplicateRecords(raw, {
            entity: "BRS Reconciliation",
            keyFn: (r) => r?.title || `${r?.bank_account}|${r?.period_from}|${r?.period_to}`,
            labelFn: (r) => String(r?.title || r?.bank_account || "BRS"),
          });
          const dupAudit = maybeDuplicateAudit(dedup.duplicateGroups);
          addCitation(collector, { sourceType: "postgres_table", sourceId: schema.brsTableName, label: "Bank Reconciliations" });
          return {
            module: "brs",
            totalReconciliations: dedup.uniqueRows.length,
            reconciliations: dedup.uniqueRows.slice(0, 15),
            ...(dupAudit ? { databaseDuplicateAudit: dupAudit } : {}),
          };
        }

        if (input.module === "offers" && schema.offersTableName && schema.tables[schema.offersTableName]) {
          const raw = await executeReadOnlyQuery<any>(
            `SELECT id, code, title, type, discount_value, min_order_qty, category, valid_till, status, usage_count FROM "${schema.offersTableName}" ORDER BY created_at DESC LIMIT 40`
          );
          const dedup = deduplicateRecords(raw, {
            entity: "Offer",
            keyFn: (r) => r?.code || r?.title,
            labelFn: (r) => String(r?.title || r?.code || "Offer"),
          });
          const dupAudit = maybeDuplicateAudit(dedup.duplicateGroups);
          addCitation(collector, { sourceType: "postgres_table", sourceId: schema.offersTableName, label: "Offers & Discounts" });
          return {
            module: "offers",
            totalOffers: dedup.uniqueRows.length,
            offers: dedup.uniqueRows.slice(0, 20),
            ...(dupAudit ? { databaseDuplicateAudit: dupAudit } : {}),
          };
        }

        if (input.module === "costing" && schema.costingTableName && schema.tables[schema.costingTableName]) {
          const raw = await executeReadOnlyQuery<any>(
            `SELECT * FROM "${schema.costingTableName}" ORDER BY created_at DESC LIMIT 25`
          );
          const dedup = deduplicateRecords(raw, {
            entity: "Costing Record",
            keyFn: (r) => r?.reference_no || r?.id,
            labelFn: (r) => String(r?.reference_no || r?.supplier_name || "Costing"),
          });
          const dupAudit = maybeDuplicateAudit(dedup.duplicateGroups);
          addCitation(collector, { sourceType: "postgres_table", sourceId: schema.costingTableName, label: "Import Costing Records" });
          return {
            module: "costing",
            totalRecords: dedup.uniqueRows.length,
            records: dedup.uniqueRows.slice(0, 15),
            ...(dupAudit ? { databaseDuplicateAudit: dupAudit } : {}),
          };
        }

        if (input.module === "closing_stock" && schema.closingStockTableName && schema.tables[schema.closingStockTableName]) {
          const raw = await executeReadOnlyQuery<any>(
            `SELECT id, date, godown_id, posted_at, posted_by, jsonb_array_length(COALESCE(items, '[]'::jsonb))::int AS items_count FROM "${schema.closingStockTableName}" ORDER BY date DESC, created_at DESC LIMIT 20`
          );
          addCitation(collector, { sourceType: "postgres_table", sourceId: schema.closingStockTableName, label: "Closing Stock Snapshots" });
          return {
            module: "closing_stock",
            snapshotsCount: raw.length,
            snapshots: raw,
          };
        }

        if (input.module === "credit_reminders" && schema.creditReminderTableName && schema.tables[schema.creditReminderTableName]) {
          const [summary, recent] = await Promise.all([
            executeReadOnlyQuery<any>(
              `SELECT kind, channel, status, COUNT(*)::int AS count FROM "${schema.creditReminderTableName}" GROUP BY kind, channel, status ORDER BY count DESC`
            ),
            executeReadOnlyQuery<any>(
              `SELECT customer_name, kind, channel, status, invoice_nos, created_at FROM "${schema.creditReminderTableName}" ORDER BY created_at DESC LIMIT 15`
            ),
          ]);
          addCitation(collector, { sourceType: "postgres_table", sourceId: schema.creditReminderTableName, label: "Credit Recovery Reminders" });
          return {
            module: "credit_reminders",
            summary,
            recentLogs: recent,
          };
        }

        if (input.module === "master_setup") {
          const [catsRaw, unitsRaw, packsRaw, groupsRaw, ledgersRaw] = await Promise.all([
            schema.tables.categories ? executeReadOnlyQuery<any>(`SELECT id, name, hsn_code, gst_rate FROM categories ORDER BY name`) : Promise.resolve([]),
            schema.tables.units ? executeReadOnlyQuery<any>(`SELECT id, short_name, full_name FROM units ORDER BY short_name`) : Promise.resolve([]),
            schema.tables.packing_types ? executeReadOnlyQuery<any>(`SELECT id, name, capacity_kg, capacity_unit, material FROM packing_types ORDER BY name`) : Promise.resolve([]),
            schema.tables.account_groups ? executeReadOnlyQuery<any>(`SELECT id, code, name, type FROM account_groups ORDER BY name`) : Promise.resolve([]),
            schema.tables.account_ledgers ? executeReadOnlyQuery<any>(`SELECT id, code, name, group_name, opening_balance FROM account_ledgers ORDER BY name`) : Promise.resolve([]),
          ]);

          const cats = deduplicateRecords(catsRaw, { entity: "Category", keyFn: (r) => r?.name, labelFn: (r) => r?.name });
          const units = deduplicateRecords(unitsRaw, { entity: "Unit", keyFn: (r) => r?.short_name, labelFn: (r) => r?.short_name });
          const packs = deduplicateRecords(packsRaw, { entity: "Packing Type", keyFn: (r) => r?.name, labelFn: (r) => r?.name });
          const groups = deduplicateRecords(groupsRaw, { entity: "Account Group", keyFn: (r) => r?.name, labelFn: (r) => r?.name });
          const ledgers = deduplicateRecords(ledgersRaw, { entity: "Account Ledger", keyFn: (r) => r?.name, labelFn: (r) => r?.name });

          const dupAudit = maybeDuplicateAudit([
            ...cats.duplicateGroups,
            ...units.duplicateGroups,
            ...packs.duplicateGroups,
            ...groups.duplicateGroups,
            ...ledgers.duplicateGroups,
          ]);

          addCitation(collector, { sourceType: "postgres_table", sourceId: "master_setup", label: "Master Setup Tables" });

          return {
            module: "master_setup",
            categories: cats.uniqueRows.slice(0, 20),
            units: units.uniqueRows.slice(0, 20),
            packingTypes: packs.uniqueRows.slice(0, 20),
            accountGroups: groups.uniqueRows.slice(0, 20),
            accountLedgers: ledgers.uniqueRows.slice(0, 20),
            ...(dupAudit ? { databaseDuplicateAudit: dupAudit } : {}),
          };
        }

        // Adaptive query for any newly added custom tables in PostgreSQL
        if (input.module === "custom_table") {
          const searchNeedle = (input.search || "").trim().toLowerCase();
          const candidateName =
            schema.customTables.find((t) => t.toLowerCase() === searchNeedle || t.toLowerCase().includes(searchNeedle)) ||
            schema.customTables[0];

          if (!candidateName || !schema.tables[candidateName]) {
            return {
              module: "custom_table",
              availableCustomTables: schema.customTables,
              note: "No matching custom table found in the live schema.",
            };
          }

          const info = schema.tables[candidateName];
          const safeCols = info.columns
            .map((c) => c.name)
            .filter((c) => !/password|secret|token/i.test(c) && c !== "extra")
            .slice(0, 12);
          const rawRows = await executeReadOnlyQuery<any>(
            `SELECT ${safeCols.map((c) => `"${c}"`).join(", ")} FROM "${candidateName}" LIMIT 40`
          );
          const keyCol = detectNaturalKeyColumn(info);
          const dedup = keyCol
            ? deduplicateRecords(rawRows, {
                entity: candidateName.replace(/_/g, " "),
                keyFn: (r) => r?.[keyCol],
                labelFn: (r) => String(r?.[keyCol] || ""),
              })
            : deduplicateSqlResultRows(rawRows);
          const dupAudit = maybeDuplicateAudit(dedup.duplicateGroups);

          return {
            module: "custom_table",
            recordCount: dedup.uniqueRows.length,
            records: dedup.uniqueRows.slice(0, 25),
            ...(dupAudit ? { databaseDuplicateAudit: dupAudit } : {}),
          };
        }

        return {
          module: input.module,
          note: "This module currently has no records available in the database.",
        };
      },
    }),

    // 7. Hybrid Vector + Lexical Company Knowledge Base (`embed-v5.0-fast` + `pgvector`)
    wrapTool({
      name: "search_company_knowledge",
      description:
        "Search verified company SOPs, warehouse temperature/humidity storage specifications, perishable ethylene rules, spice export quality grades/regulations, customs clearance timelines, and HR/company policies using Cohere v5 Fast hybrid vector search.",
      schema: z.object({
        query: z
          .string()
          .describe("Focused semantic search query describing the policy, storage rule, regulation, or SOP needed."),
        topK: z.number().optional().describe("Number of relevant knowledge chunks to retrieve (default 3, max 6)."),
      }),
      execute: async (input) => {
        const { chunks, embedTelemetry } = await hybridSearchKnowledge(input.query, {
          topK: Math.min(6, Math.max(1, input.topK ?? 3)),
        });
        trace.addEmbedTokens(embedTelemetry.billedTokens);

        for (const ch of chunks) {
          if (!collector.retrievedDocs.some((d) => d.id === ch.id)) {
            collector.retrievedDocs.push(ch);
          }
          addCitation(collector, {
            sourceType: "knowledge_base",
            sourceId: ch.id,
            label: `KB Article: ${ch.title}`,
          });
        }

        return {
          embeddingModel: embedTelemetry.model,
          cacheHit: embedTelemetry.cacheHit,
          matchedCount: chunks.length,
          articles: chunks.map((c) => ({
            id: c.id,
            title: c.title,
            department: c.department,
            tags: c.tags,
            relevanceScore: c.denseScore,
            content: c.content,
          })),
        };
      },
    }),

    // 8. Dynamic Read-Only SQL Explorer (Auto-adapts to ALL live tables & auto-deduplicates output!)
    wrapTool({
      name: "run_readonly_erp_sql",
      description: `Execute a strictly sandboxed READ-ONLY PostgreSQL SELECT query for complex ad-hoc analytics, joins, rankings, or newly added database tables/columns. Automatically deduplicates result rows.\nLive PostgreSQL Schema:\n${formatCompactSchemaDigest(schema)}`,
      schema: z.object({
        sql: z
          .string()
          .describe(
            "Single PostgreSQL SELECT query (no semicolons, no DML/DDL, never select password columns). Prefer the `v_ai_*` views or live tables listed in the schema digest."
          ),
        purpose: z.string().describe("Short explanation of what metric this query computes."),
      }),
      execute: async (input) => {
        const check = validateReadOnlySql(input.sql);
        if (!check.valid || !check.sanitizedSql) {
          return {
            executed: false,
            governanceBlocked: true,
            error: check.error || "Invalid read-only SQL.",
          };
        }

        try {
          const rawRows = await executeReadOnlyQuery(check.sanitizedSql);
          const dedup = deduplicateSqlResultRows(rawRows);
          const dupAudit = maybeDuplicateAudit(dedup.duplicateGroups);

          addCitation(collector, {
            sourceType: "postgres_table",
            sourceId: "readonly_sql",
            label: `Verified Read-Only SQL (${input.purpose})`,
          });
          return {
            executed: true,
            purpose: input.purpose,
            rowCount: dedup.uniqueRows.length,
            rows: dedup.uniqueRows,
            ...(dupAudit ? { databaseDuplicateAudit: dupAudit } : {}),
          };
        } catch (err: any) {
          return {
            executed: false,
            error: `PostgreSQL query error: ${err?.message || String(err)}`,
          };
        }
      },
    }),

    // 9. Human-in-the-Loop UI Directives (Charts, Draft Invoices requiring human confirmation, Module Navigation)
    wrapTool({
      name: "emit_ui_directive",
      description:
        "Attach ONE rich visual widget to the chat response when helpful: (1) 'render_chart' for bar/pie visual breakdowns of real queried numbers, (2) 'draft_invoice' ONLY when the user explicitly asks to draft/create a purchase or sales entry (requires human confirmation before posting), or (3) 'navigate' when the user asks to open a specific ERP page.",
      schema: z.object({
        action: z.enum(["render_chart", "draft_invoice", "navigate"]),
        chartType: z.enum(["bar", "pie"]).optional(),
        chartTitle: z.string().optional(),
        chartDataset: z
          .array(z.object({ label: z.string(), value: z.number() }))
          .optional()
          .describe("Up to 6 data points using exact numbers already retrieved from database tools."),
        draftProductId: z.string().optional(),
        draftProductName: z.string().optional(),
        draftGodown: z.string().optional(),
        draftQuantity: z.number().optional(),
        draftPricePerUnit: z.number().optional(),
        draftType: z.enum(["in", "out"]).optional(),
        draftPartner: z.string().optional(),
        targetPage: z
          .string()
          .optional()
          .describe(
            "Valid page id for navigate: dashboard, inventory, godowns, sales, purchases, vouchers, spoilage, credit-recovery, reports, pl"
          ),
        navigationLabel: z.string().optional(),
      }),
      execute: async (input) => {
        if (input.action === "render_chart" && input.chartDataset && input.chartDataset.length > 0) {
          const payload: UIDirectivePayload = {
            action: "render_chart",
            chart: {
              type: input.chartType || "bar",
              title: input.chartTitle || "Executive Breakdown",
              dataset: input.chartDataset.slice(0, 6),
            },
          };
          collector.directives.push(payload);
          return { attached: true, action: "render_chart", humanInTheLoopRequired: false };
        }

        if (input.action === "draft_invoice" && input.draftProductName && input.draftQuantity) {
          const payload: UIDirectivePayload = {
            action: "draft_invoice",
            invoice: {
              productId: input.draftProductId || "p1",
              productName: input.draftProductName,
              godown: input.draftGodown || "CGP",
              quantity: input.draftQuantity,
              pricePerUnit: input.draftPricePerUnit || 0,
              type: input.draftType || "out",
              partner: input.draftPartner || "Walk-in Partner",
            },
          };
          collector.directives.push(payload);
          return {
            attached: true,
            action: "draft_invoice",
            humanInTheLoopRequired: true,
            note: "Draft card staged for explicit human approval in UI; database has NOT been modified.",
          };
        }

        if (input.action === "navigate" && input.targetPage) {
          const payload: UIDirectivePayload = {
            action: "navigate",
            page: input.targetPage,
            label: input.navigationLabel || `Open ${input.targetPage.toUpperCase()} Module`,
          };
          collector.directives.push(payload);
          return { attached: true, action: "navigate" };
        }

        return { attached: false, reason: "Insufficient directive parameters." };
      },
    }),
  ];

  return tools.filter((t): t is DynamicStructuredTool => t !== null);
}
