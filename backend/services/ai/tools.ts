import { DynamicStructuredTool } from "@langchain/core/tools";
import { z } from "zod";
import {
  Database,
  executeReadOnlyQuery,
  getGodownClimate,
  computeStockFromEntries,
} from "../../db/index.js";
import { compactToolOutput } from "./contextManager.js";
import { governancePolicy, maskDataForRole, validateReadOnlySql } from "./guardrails.js";
import type { AgentTraceSession, CitationItem } from "./observability.js";
import { formatCompactSchemaDigest, type LiveSchemaSnapshot } from "./schemaRegistry.js";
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
 * Builds the RBAC-filtered & schema-aware LangChain tools (`langchain-build-agent` + `agent-governance`).
 */
export function buildGovernedErpTools(params: {
  role: AccessRole;
  schema: LiveSchemaSnapshot;
  trace: AgentTraceSession;
  collector: ToolExecutionCollector;
}): DynamicStructuredTool[] {
  const { role, schema, trace, collector } = params;
  const allowedSet = new Set(governancePolicy.roles[role]?.allowedTools || []);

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
    // 1. Stocks, Godowns, Perishable Expiry & Spoilages
    wrapTool({
      name: "query_stock_and_godowns",
      description:
        "Query live product inventory, multi-godown stock distribution, unit buy/sell prices and margins, low-stock items, perishable batches nearing expiry, and warehouse spoilage records. Call this for any question about stock, products, categories, godowns/warehouses, expiry, or spoilage.",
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

        const [products, entries, spoilages, allGodowns] = await Promise.all([
          Database.getProducts(),
          Database.getEntries(),
          Database.getSpoilages(),
          Database.getGodowns(),
        ]);

        const prodNeedle = input.productSearch?.trim().toLowerCase();
        const catNeedle = input.category?.trim().toLowerCase();
        const godownNeedle = input.godown?.trim().toLowerCase().replace(/\bgodown\b|\bwarehouse\b/g, "").trim();

        const matchedGodowns = godownNeedle
          ? allGodowns.filter((g) => g.toLowerCase().includes(godownNeedle))
          : allGodowns;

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
            let computedTotal = 0;
            for (const g of allGodowns) {
              const gStock =
                p.godownStocks && typeof p.godownStocks[g] === "number"
                  ? Number(p.godownStocks[g])
                  : computeStockFromEntries(entries, p.id, g);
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
              buyPrice: p.buyPrice,
              sellPrice: p.sellPrice,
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
          return {
            godown: g,
            climateSpec: getGodownClimate(g),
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
        };
      },
    }),

    // 2. Customers, Credit Limits & Overdue Receivables
    wrapTool({
      name: "query_customers_and_credit",
      description:
        "Query customer details, contact/GST info, credit limits, total sales billed, paid amounts, outstanding receivables, and overdue credit accounts.",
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
        const rows = await executeReadOnlyQuery(
          `SELECT * FROM v_ai_customer_credit ${whereSql} ORDER BY outstanding_balance DESC, total_sales_amount DESC LIMIT 30`,
          sqlParams
        );

        const totals = await executeReadOnlyQuery<{
          total_customers: number;
          customers_with_dues: number;
          total_sales: number;
          total_outstanding: number;
        }>(`
          SELECT
            COUNT(*)::int AS total_customers,
            COUNT(*) FILTER (WHERE outstanding_balance > 0)::int AS customers_with_dues,
            ROUND(COALESCE(SUM(total_sales_amount), 0)::numeric, 2)::double precision AS total_sales,
            ROUND(COALESCE(SUM(outstanding_balance), 0)::numeric, 2)::double precision AS total_outstanding
          FROM v_ai_customer_credit
        `);

        addCitation(collector, {
          sourceType: "postgres_view",
          sourceId: "v_ai_customer_credit",
          label: "PostgreSQL Customers & Credit Receivables Ledger",
        });

        return {
          currency: "MVR",
          portfolioSummary: totals[0] || {},
          matchedCustomers: rows,
        };
      },
    }),

    // 3. Suppliers & Inbound Purchases
    wrapTool({
      name: "query_suppliers_and_purchases",
      description:
        "Query supplier master records, contact/GST details, inbound shipment counts, and purchase totals.",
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

        const rows = await executeReadOnlyQuery(
          `SELECT * FROM v_ai_supplier_summary ${whereSql} ORDER BY total_purchase_amount DESC LIMIT 25`,
          sqlParams
        );

        addCitation(collector, {
          sourceType: "postgres_view",
          sourceId: "v_ai_supplier_summary",
          label: "PostgreSQL Suppliers & Purchase Shipments",
        });

        return {
          currency: "MVR",
          supplierCount: rows.length,
          suppliers: rows,
        };
      },
    }),

    // 4. Financials, P&L, Sales/Purchase Summary & Accounting Vouchers
    wrapTool({
      name: "query_financials_and_vouchers",
      description:
        "Query company financial performance: total sales revenue, purchase cost, gross profit, spoilage losses, payment modes (cash vs credit), and accounting vouchers (payment, receipt, contra, usd_contra, journal).",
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

        const [pnlRows, voucherAgg, recentVouchers, spoilageAgg] = await Promise.all([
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
          executeReadOnlyQuery(
            input.voucherType
              ? `SELECT voucher_no, type, date, debit_account, credit_account, amount, mode, narration FROM vouchers WHERE type = $1 ORDER BY date DESC, seq_order DESC LIMIT 15`
              : `SELECT voucher_no, type, date, debit_account, credit_account, amount, mode, narration FROM vouchers ORDER BY date DESC, seq_order DESC LIMIT 15`,
            input.voucherType ? [input.voucherType] : []
          ),
          executeReadOnlyQuery<{ spoilage_loss: number; spoilage_count: number }>(
            `SELECT COUNT(*)::int AS spoilage_count, ROUND(COALESCE(SUM(total_loss), 0)::numeric, 2)::double precision AS spoilage_loss FROM spoilages`
          ),
        ]);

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

        return {
          currency: "MVR",
          dateFilter: { from: input.dateFrom || "all", to: input.dateTo || "all" },
          tradingSummary: {
            ...pnl,
            spoilageLossMvr: spLoss,
            netTradingCashSurplusMvr: netTradingSurplus,
          },
          vouchersByType: voucherAgg,
          recentVouchers,
        };
      },
    }),

    // 5. Employees & Staff (Schema-Adaptive: auto-queries `employees`/`staff` table as soon as DB team adds it!)
    wrapTool({
      name: "query_employees_and_staff",
      description:
        "Query company employees, warehouse staff, sales staff activity, department headcount, or HR details. Automatically queries the dedicated `employees`/`staff` table if present in PostgreSQL, or falls back to logged operational staff activity in current ERP tables without fabricating records.",
      schema: z.object({
        staffSearch: z.string().optional().describe("Optional employee/staff name, role, godown, or department."),
      }),
      execute: async (input) => {
        if (input.staffSearch) collector.entities.staffSearch = input.staffSearch;

        // Case A: DB team has added an `employees` / `staff` table or view!
        if (schema.employeeTableName) {
          const tableName = schema.employeeTableName;
          const cols = schema.tables[tableName]?.columns.map((c) => c.name) || [];
          const textCols = cols.filter((c) =>
            /name|role|designation|department|godown|email|emp_code|status/i.test(c)
          );

          const paramsList: any[] = [];
          let whereClause = "";
          if (input.staffSearch?.trim() && textCols.length > 0) {
            paramsList.push(`%${input.staffSearch.trim()}%`);
            whereClause = `WHERE ${textCols.map((c) => `"${c}"::text ILIKE $1`).join(" OR ")}`;
          }

          const [rows, countRes] = await Promise.all([
            executeReadOnlyQuery(`SELECT * FROM "${tableName}" ${whereClause} LIMIT 30`, paramsList),
            executeReadOnlyQuery<{ total_headcount: number }>(
              `SELECT COUNT(*)::int AS total_headcount FROM "${tableName}"`
            ),
          ]);

          addCitation(collector, {
            sourceType: "postgres_table",
            sourceId: tableName,
            label: `PostgreSQL Live HR Table (${tableName})`,
          });

          return {
            dedicatedEmployeesTablePresent: true,
            sourceTable: tableName,
            totalHeadcount: countRes[0]?.total_headcount ?? rows.length,
            matchedRecords: rows,
          };
        }

        // Case B: Current ERP schema (no dedicated `employees` table yet) -> report verified operational staff references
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
          label: "PostgreSQL Operational Staff Logs (Current Schema)",
        });

        return {
          dedicatedEmployeesTablePresent: false,
          schemaNotice:
            "A dedicated `employees` / `staff` master table has not yet been added to PostgreSQL by the database team. Showing verified staff activity logged in operational transactions (`spoilages.logged_by` and `stock_entries`). Once the DB team adds `employees` or `staff`, this tool automatically queries it.",
          warehouseSpoilageLoggers: spoilageStaff,
          salesStaffInEntries: entrySalesStaff,
        };
      },
    }),

    // 6. Hybrid Vector + Lexical Company Knowledge Base (`embed-v5.0-fast` + `pgvector`)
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
          callerRole: role,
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

    // 7. Dynamic Read-Only SQL Explorer (Auto-adapts to ANY future DB schema updates!)
    wrapTool({
      name: "run_readonly_erp_sql",
      description: `Execute a strictly sandboxed READ-ONLY PostgreSQL SELECT query for complex ad-hoc CEO/MD analytics, joins, rankings, or newly added database tables/columns.\nLive PostgreSQL Schema:\n${formatCompactSchemaDigest(schema)}`,
      schema: z.object({
        sql: z
          .string()
          .describe(
            "Single PostgreSQL SELECT query (no semicolons, no DML/DDL). Prefer the `v_ai_*` views or live tables listed in the schema digest."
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
          const rows = await executeReadOnlyQuery(check.sanitizedSql);
          addCitation(collector, {
            sourceType: "postgres_table",
            sourceId: "readonly_sql",
            label: `Verified Read-Only SQL (${input.purpose})`,
          });
          return {
            executed: true,
            purpose: input.purpose,
            rowCount: rows.length,
            rows,
          };
        } catch (err: any) {
          return {
            executed: false,
            error: `PostgreSQL query error: ${err?.message || String(err)}`,
          };
        }
      },
    }),

    // 8. Human-in-the-Loop UI Directives (Charts, Draft Invoices requiring human confirmation, Module Navigation)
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
              title: input.chartTitle || "ERP Executive Breakdown",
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
