import type pg from "pg";
import { ALL_COMPANY_IDS, ensureSchema, getActiveCompanyId, initCompanyPools, pool, runWithCompany, withTransaction } from "./pg.js";
import { findDuplicateSupplierInvoice } from "../services/invoiceReader/invoiceValidator.service.js";
import { deletePartyLedger, upsertPartyLedger } from "../services/partyLedgerSync.service.js";
import {
  computeNextSequentialDocNo,
  computeNextSequentialEntryInvoiceNo,
} from "../utils/invoiceNumberUtils.js";
import {
  ALL_GODOWNS,
  PRODUCT_KNOWN_KEYS,
  CUSTOMER_KNOWN_KEYS,
  SUPPLIER_KNOWN_KEYS,
  ENTRY_KNOWN_KEYS,
  ITEM_KNOWN_KEYS,
  VOUCHER_KNOWN_KEYS,
  SPOILAGE_KNOWN_KEYS,
  USER_KNOWN_KEYS,
  pickExtra,
  rowToProduct,
  rowToItem,
  rowToCustomer,
  rowToSupplier,
  rowToEntry,
  rowToVoucher,
  rowToSpoilage,
  rowToUser,
  buildStockIndexFromEntries,
  collectPurchaseCascadeDeleteEntries,
  computeStockFromEntries,
  computeServerHeldStock,
  getServerPackingMultiplier,
  normalizeServerHoldGodown,
  isServerQuotationEntry,
  SERVER_SALES_BILL_HOLD_DURATION_MS,
} from "./mappers.js";
import type {
  Godown,
  Category,
  Product,
  Customer,
  Supplier,
  InvoiceItem,
  StockEntry,
  Voucher,
  SpoilageRecord,
  EmployeeUser,
} from "../types/index.js";

type QueryRunner = pg.Pool | pg.PoolClient;

function roundMoneyServer(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

function fmtMvrServer(val: number): string {
  return roundMoneyServer(val).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function normalizeServerPartnerName(raw?: string | null): string {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function getServerEntryCreditPortion(entry: {
  paymentType?: string;
  payments?: { method?: string; amount?: number }[];
  grandTotal?: number;
  subTotal?: number;
  quantity?: number;
  pricePerUnit?: number;
}): number {
  const pays = Array.isArray(entry.payments)
    ? entry.payments.filter((p) => p && Number(p.amount) > 0)
    : [];
  if (pays.length > 0) {
    return roundMoneyServer(
      pays
        .filter((p) => String(p.method || "").trim().toLowerCase() === "credit")
        .reduce((sum, p) => sum + Number(p.amount || 0), 0)
    );
  }
  if (String(entry.paymentType || "").trim().toLowerCase() === "credit") {
    const total =
      Number(entry.grandTotal || 0) > 0
        ? Number(entry.grandTotal)
        : Number(entry.subTotal || 0) > 0
        ? Number(entry.subTotal)
        : Number(entry.quantity || 0) * Number(entry.pricePerUnit || 0);
    return roundMoneyServer(Math.max(0, total));
  }
  return 0;
}

function getServerEntryUnpaidCredit(entry: StockEntry): number {
  if (!entry || entry.type !== "out") return 0;
  const sub = String(entry.subType || "").trim().toLowerCase();
  if (sub && sub !== "billing" && sub !== "sales") return 0;
  const inv = String(entry.invoiceNo || "").trim().toUpperCase();
  if (
    inv.startsWith("QTN") ||
    inv.startsWith("DN") ||
    inv.startsWith("DLN") ||
    inv.startsWith("CRN") ||
    inv.startsWith("CN-") ||
    /^CN\d/.test(inv) ||
    inv.startsWith("DBN") ||
    inv.startsWith("DRN") ||
    inv.startsWith("TRN") ||
    inv.startsWith("TRF") ||
    inv.startsWith("LOG")
  ) {
    return 0;
  }
  if (Boolean((entry as any).isPaid)) return 0;

  const pays = Array.isArray((entry as any).payments) ? (entry as any).payments : [];
  const hasCredit =
    String(entry.paymentType || "").trim().toLowerCase() === "credit" ||
    pays.some((p: any) => p && String(p.method || "").trim().toLowerCase() === "credit" && Number(p.amount) > 0);
  if (!hasCredit) return 0;

  const billTotal =
    Number(entry.grandTotal || 0) > 0
      ? Number(entry.grandTotal)
      : Number(entry.subTotal || 0) > 0
      ? Number(entry.subTotal)
      : Number(entry.quantity || 0) * Number(entry.pricePerUnit || 0);
  if (billTotal <= 0) return 0;

  const recordedPaid = Number((entry as any).paidAmount || 0);
  const upfrontNonCredit = pays
    .filter((p: any) => p && String(p.method || "").trim().toLowerCase() !== "credit" && Number(p.amount) > 0)
    .reduce((sum: number, p: any) => sum + Number(p.amount || 0), 0);
  const paidAmt = Math.max(recordedPaid, upfrontNonCredit);
  const remaining = roundMoneyServer(Math.max(0, billTotal - paidAmt));
  return remaining > 0.01 ? remaining : 0;
}

/**
 * Enforces each credit customer's configured `credit_limit_amount` in PostgreSQL:
 * existing unpaid credit balance + proposed credit amount must never cross the customer's credit limit.
 */
async function assertServerCustomerCreditLimit(
  dbClient: QueryRunner,
  params: {
    partnerName?: string | null;
    proposedCreditAmount: number;
    allEntries: StockEntry[];
    excludeEntryId?: string;
  }
): Promise<void> {
  const proposed = roundMoneyServer(Math.max(0, Number(params.proposedCreditAmount || 0)));
  if (proposed <= 0.01) return;

  const targetKey = normalizeServerPartnerName(params.partnerName);
  if (!targetKey) return;

  let custRes = await dbClient.query(
    `SELECT id, name, credit_limit_amount FROM customers WHERE LOWER(TRIM(name)) = $1 LIMIT 1`,
    [targetKey]
  );
  let matchedCustomer = custRes.rows?.[0];
  if (!matchedCustomer && /\s/.test(targetKey)) {
    // Fallback for multi-space normalization edge cases
    const allCustRes = await dbClient.query(
      `SELECT id, name, credit_limit_amount FROM customers WHERE COALESCE(credit_limit_amount, 0) > 0`
    );
    matchedCustomer = (allCustRes.rows || []).find(
      (c: any) => normalizeServerPartnerName(c?.name) === targetKey
    );
  }
  if (!matchedCustomer) return;

  const creditLimit = roundMoneyServer(Math.max(0, Number(matchedCustomer.credit_limit_amount || 0)));
  if (creditLimit <= 0) return;

  let existingUnpaid = 0;
  for (const e of params.allEntries || []) {
    if (!e) continue;
    if (params.excludeEntryId && e.id === params.excludeEntryId) continue;
    if (normalizeServerPartnerName(e.partner) !== targetKey) continue;
    existingUnpaid += getServerEntryUnpaidCredit(e);
  }
  existingUnpaid = roundMoneyServer(existingUnpaid);

  const availableCredit = roundMoneyServer(Math.max(0, creditLimit - existingUnpaid));
  if (proposed > availableCredit + 0.01) {
    const exceededBy = roundMoneyServer(proposed - availableCredit);
    const label = String(matchedCustomer.name || params.partnerName || "Customer").trim();
    throw new Error(
      `Credit Amount Limit Exceeded for "${label}": Credit Limit is MVR ${fmtMvrServer(creditLimit)}, ` +
        `existing unpaid credit is MVR ${fmtMvrServer(existingUnpaid)}, so only MVR ${fmtMvrServer(availableCredit)} ` +
        `is available (attempted MVR ${fmtMvrServer(proposed)}, exceeds limit by MVR ${fmtMvrServer(exceededBy)}).`
    );
  }
}

async function fetchEntriesWithChildren(
  dbClient: QueryRunner,
  options?: { includePayments?: boolean }
): Promise<StockEntry[]> {
  const includePayments = options?.includePayments !== false;
  const isPool = dbClient === pool;
  let entryRows: any[];
  let itemRows: any[];
  let payRows: any[] = [];

  if (isPool) {
    const queries: Promise<any>[] = [
      dbClient.query(`SELECT * FROM stock_entries ORDER BY seq_order ASC`),
      dbClient.query(`SELECT * FROM invoice_items ORDER BY id ASC`),
    ];
    if (includePayments) {
      queries.push(dbClient.query(`SELECT * FROM entry_payments ORDER BY id ASC`));
    }
    const [entryRes, itemRes, payRes] = await Promise.all(queries);
    entryRows = entryRes.rows;
    itemRows = itemRes.rows;
    payRows = payRes ? payRes.rows : [];
  } else {
    // Never run Promise.all concurrently on a single pg.PoolClient inside a transaction
    entryRows = (await dbClient.query(`SELECT * FROM stock_entries ORDER BY seq_order ASC`)).rows;
    itemRows = (await dbClient.query(`SELECT * FROM invoice_items ORDER BY id ASC`)).rows;
    if (includePayments) {
      payRows = (await dbClient.query(`SELECT * FROM entry_payments ORDER BY id ASC`)).rows;
    }
  }

  const itemsByEntry = new Map<string, InvoiceItem[]>();
  for (const r of itemRows) {
    const list = itemsByEntry.get(r.entry_id) || [];
    list.push(rowToItem(r));
    itemsByEntry.set(r.entry_id, list);
  }

  const paysByEntry = new Map<string, { method: "cash" | "card" | "transfer" | "credit"; amount: number }[]>();
  for (const r of payRows) {
    const list = paysByEntry.get(r.entry_id) || [];
    list.push({ method: r.method, amount: Number(r.amount || 0) });
    paysByEntry.set(r.entry_id, list);
  }

  return entryRows.map((r) =>
    rowToEntry(r, itemsByEntry.get(r.id) || [], paysByEntry.get(r.id) || [])
  );
}

async function batchUpdateProductStocks(
  client: QueryRunner,
  updates: Array<{ id: string; godownStocks: Record<string, number>; stock: number }>
): Promise<void> {
  if (!updates || updates.length === 0) return;
  if (updates.length === 1) {
    const u = updates[0];
    await client.query(`UPDATE products SET godown_stocks = $2, stock = $3 WHERE id = $1`, [
      u.id,
      JSON.stringify(u.godownStocks),
      u.stock,
    ]);
    return;
  }
  const ids = updates.map((u) => u.id);
  const stocksJson = updates.map((u) => JSON.stringify(u.godownStocks));
  const totals = updates.map((u) => u.stock);
  await client.query(
    `UPDATE products AS p
     SET godown_stocks = v.gs::jsonb, stock = v.st
     FROM UNNEST($1::text[], $2::text[], $3::double precision[]) AS v(id, gs, st)
     WHERE p.id = v.id`,
    [ids, stocksJson, totals]
  );
}

async function batchInsertEntryRows(client: pg.PoolClient, entries: StockEntry[]): Promise<void> {
  if (!entries || entries.length === 0) return;
  const CHUNK = 100;
  for (let start = 0; start < entries.length; start += CHUNK) {
    const chunk = entries.slice(start, start + CHUNK);
    const values: any[] = [];
    const placeholders = chunk.map((entry, idx) => {
      const b = idx * 28;
      values.push(
        entry.id,
        entry.productId || "",
        entry.godown || "",
        entry.type,
        Number(entry.quantity || 0),
        Number(entry.pricePerUnit || 0),
        entry.date,
        entry.dueDate || null,
        entry.expiryDate || null,
        entry.partner || "",
        entry.note || "",
        entry.subType || null,
        entry.paymentType || "cash",
        entry.partnerAddress || "",
        entry.partnerPhone || "",
        entry.partnerGST || "",
        Number(entry.gstPercent || 0),
        Number(entry.subTotal || 0),
        Number(entry.grandTotal || 0),
        entry.invoiceNo || null,
        entry.deliveryStatus || "not_delivered",
        JSON.stringify(entry.godownDeliveryStatus || {}),
        JSON.stringify(entry.productDeliveryStatus || {}),
        entry.billedInvoiceNo || null,
        entry.isBilled !== undefined ? Boolean(entry.isBilled) : null,
        Number((entry as any).paidAmount || 0),
        Boolean((entry as any).isPaid),
        JSON.stringify(pickExtra(entry as any, ENTRY_KNOWN_KEYS))
      );
      const cols: string[] = [];
      for (let c = 1; c <= 28; c++) cols.push(`$${b + c}`);
      return `(${cols.join(",")})`;
    });
    await client.query(
      `INSERT INTO stock_entries (
        id, product_id, godown, type, quantity, price_per_unit, date, due_date, expiry_date,
        partner, note, sub_type, payment_type, partner_address, partner_phone, partner_gst,
        gst_percent, sub_total, grand_total, invoice_no, delivery_status,
        godown_delivery_status, product_delivery_status, billed_invoice_no, is_billed,
        paid_amount, is_paid, extra
      ) VALUES ${placeholders.join(", ")}`,
      values
    );
  }

  const flatItems: Array<{ entryId: string; item: InvoiceItem }> = [];
  for (const entry of entries) {
    if (entry.items && entry.items.length > 0) {
      for (const item of entry.items) flatItems.push({ entryId: entry.id, item });
    }
  }
  const ITEM_CHUNK = 200;
  for (let start = 0; start < flatItems.length; start += ITEM_CHUNK) {
    const chunk = flatItems.slice(start, start + ITEM_CHUNK);
    const values: any[] = [];
    const placeholders = chunk.map(({ entryId, item }, idx) => {
      const base = idx * 12;
      values.push(
        entryId,
        item.productId || "",
        item.godown || "",
        Number(item.quantity || 0),
        Number(item.pricePerUnit || 0),
        Number(item.gstPercent || 0),
        Number(item.subTotal || 0),
        Number(item.grandTotal || 0),
        item.expiryDate || null,
        item.buyPrice !== undefined && item.buyPrice !== null ? Number(item.buyPrice) : null,
        item.deliveryStatus || "",
        JSON.stringify(pickExtra(item as any, ITEM_KNOWN_KEYS))
      );
      return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10},$${base + 11},$${base + 12})`;
    });
    await client.query(
      `INSERT INTO invoice_items (
        entry_id, product_id, godown, quantity, price_per_unit, gst_percent,
        sub_total, grand_total, expiry_date, buy_price, delivery_status, extra
      ) VALUES ${placeholders.join(", ")}`,
      values
    );
  }
}

async function batchInsertInvoiceItems(
  client: pg.PoolClient,
  entryId: string,
  items: InvoiceItem[]
): Promise<void> {
  if (!items || items.length === 0) return;
  const CHUNK_SIZE = 200;
  for (let start = 0; start < items.length; start += CHUNK_SIZE) {
    const chunk = items.slice(start, start + CHUNK_SIZE);
    const values: any[] = [];
    const placeholders = chunk.map((item, idx) => {
      const base = idx * 12;
      values.push(
        entryId,
        item.productId || "",
        item.godown || "",
        Number(item.quantity || 0),
        Number(item.pricePerUnit || 0),
        Number(item.gstPercent || 0),
        Number(item.subTotal || 0),
        Number(item.grandTotal || 0),
        item.expiryDate || null,
        item.buyPrice !== undefined && item.buyPrice !== null ? Number(item.buyPrice) : null,
        item.deliveryStatus || "",
        JSON.stringify(pickExtra(item as any, ITEM_KNOWN_KEYS))
      );
      return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10},$${base + 11},$${base + 12})`;
    });
    await client.query(
      `INSERT INTO invoice_items (
        entry_id, product_id, godown, quantity, price_per_unit, gst_percent,
        sub_total, grand_total, expiry_date, buy_price, delivery_status, extra
      ) VALUES ${placeholders.join(", ")}`,
      values
    );
  }
}

async function batchInsertEntryPayments(
  client: pg.PoolClient,
  entryId: string,
  payments: { method: string; amount: number }[]
): Promise<void> {
  if (!payments || payments.length === 0) return;
  const values: any[] = [];
  const placeholders = payments.map((pay, idx) => {
    const base = idx * 3;
    values.push(entryId, pay.method, Number(pay.amount || 0));
    return `($${base + 1},$${base + 2},$${base + 3})`;
  });
  await client.query(
    `INSERT INTO entry_payments (entry_id, method, amount) VALUES ${placeholders.join(", ")}`,
    values
  );
}

async function insertEntryRow(client: pg.PoolClient, entry: StockEntry): Promise<void> {
  await client.query(
    `INSERT INTO stock_entries (
      id, product_id, godown, type, quantity, price_per_unit, date, due_date, expiry_date,
      partner, note, sub_type, payment_type, partner_address, partner_phone, partner_gst,
      gst_percent, sub_total, grand_total, invoice_no, delivery_status,
      godown_delivery_status, product_delivery_status, billed_invoice_no, is_billed,
      paid_amount, is_paid, extra
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28
    )`,
    [
      entry.id,
      entry.productId || "",
      entry.godown || "",
      entry.type,
      Number(entry.quantity || 0),
      Number(entry.pricePerUnit || 0),
      entry.date,
      entry.dueDate || null,
      entry.expiryDate || null,
      entry.partner || "",
      entry.note || "",
      entry.subType || null,
      entry.paymentType || "cash",
      entry.partnerAddress || "",
      entry.partnerPhone || "",
      entry.partnerGST || "",
      Number(entry.gstPercent || 0),
      Number(entry.subTotal || 0),
      Number(entry.grandTotal || 0),
      entry.invoiceNo || null,
      entry.deliveryStatus || "not_delivered",
      JSON.stringify(entry.godownDeliveryStatus || {}),
      JSON.stringify(entry.productDeliveryStatus || {}),
      entry.billedInvoiceNo || null,
      entry.isBilled !== undefined ? Boolean(entry.isBilled) : null,
      Number((entry as any).paidAmount || 0),
      Boolean((entry as any).isPaid),
      JSON.stringify(pickExtra(entry as any, ENTRY_KNOWN_KEYS)),
    ]
  );

  await batchInsertInvoiceItems(client, entry.id, entry.items || []);
  await batchInsertEntryPayments(client, entry.id, entry.payments || []);
}

export class Database {
  static async init(): Promise<void> {
    await initCompanyPools();
    await Promise.all(
      ALL_COMPANY_IDS.map((companyId) =>
        runWithCompany(companyId, async () => {
          await ensureSchema();
          // Heal any previously deleted-then-recreated products stuck in deleted_products
          await pool
            .query(
              `DELETE FROM deleted_products
               WHERE LOWER(TRIM(identifier)) IN (
                 SELECT LOWER(TRIM(id)) FROM products
                 UNION
                 SELECT LOWER(TRIM(name)) FROM products
               )`
            )
            .catch(() => {});
        })
      )
    );
  }

  static async healthCheck(): Promise<boolean> {
    await Promise.all(
      ALL_COMPANY_IDS.map((companyId) =>
        runWithCompany(companyId, () => pool.query("SELECT 1"))
      )
    );
    return true;
  }

  private static async upsertProductWithClient(
    client: QueryRunner,
    productData: Partial<Product> & Record<string, any>
  ): Promise<Product> {
    const cleanName = String(productData.name || "").trim();
    const existingByIdRes = productData.id
      ? await client.query(`SELECT * FROM products WHERE id = $1`, [productData.id])
      : { rows: [] as any[] };

    if (existingByIdRes.rows.length > 0) {
      const existing = rowToProduct(existingByIdRes.rows[0]);
      const nextName = cleanName || existing.name;
      if (nextName) {
        const dupNameRes = await client.query(
          `SELECT id, name FROM products WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) AND id <> $2 LIMIT 1`,
          [nextName, existing.id]
        );
        if (dupNameRes.rows.length > 0) {
          const err: any = new Error(
            `Duplicate item: "${dupNameRes.rows[0].name}" already exists in the database and cannot be duplicated.`
          );
          err.statusCode = 409;
          throw err;
        }
      }
      const merged: any = { ...existing, ...productData, name: nextName };
      await client.query(
        `UPDATE products SET
          name = $2, category = $3, unit = $4, packing_type = $5,
          packing_types = $6, packing_prices = $7, buy_price = $8, sell_price = $9,
          is_perishable = $10, expiry_days = $11, gst_percent = $12,
          godown_stocks = $13, stock = $14, extra = $15
        WHERE id = $1`,
        [
          existing.id,
          merged.name,
          merged.category || "Other",
          merged.unit || "kg",
          merged.packingType || "",
          JSON.stringify(merged.packingTypes || []),
          JSON.stringify(merged.packingPrices || {}),
          Number(merged.buyPrice || 0),
          Number(merged.sellPrice || 0),
          Boolean(merged.isPerishable),
          Number(merged.expiryDays || 0),
          merged.gstPercent !== undefined ? Number(merged.gstPercent) : null,
          JSON.stringify(merged.godownStocks || {}),
          merged.stock !== undefined ? Number(merged.stock) : null,
          JSON.stringify(pickExtra(merged, PRODUCT_KNOWN_KEYS)),
        ]
      );
      await client
        .query(
          `DELETE FROM deleted_products
           WHERE LOWER(TRIM(identifier)) = LOWER(TRIM($1))
              OR LOWER(TRIM(identifier)) = LOWER(TRIM($2))`,
          [existing.id, merged.name || ""]
        )
        .catch(() => {});
      return merged;
    }

    if (cleanName) {
      const dupRes = await client.query(
        `SELECT id, name FROM products WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1`,
        [cleanName]
      );
      if (dupRes.rows.length > 0) {
        const err: any = new Error(
          `Duplicate item: "${dupRes.rows[0].name}" already exists in the database and cannot be entered again.`
        );
        err.statusCode = 409;
        throw err;
      }
    }

    const newProduct: any = {
      id: productData.id || `p_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`,
      isPerishable: false,
      expiryDays: 0,
      buyPrice: 0,
      sellPrice: 0,
      ...productData,
      name: cleanName || productData.name,
    };

    await client.query(
      `INSERT INTO products (
        id, name, category, unit, packing_type, packing_types, packing_prices,
        buy_price, sell_price, is_perishable, expiry_days, gst_percent,
        godown_stocks, stock, extra
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        newProduct.id,
        newProduct.name,
        newProduct.category || "Other",
        newProduct.unit || "kg",
        newProduct.packingType || "",
        JSON.stringify(newProduct.packingTypes || []),
        JSON.stringify(newProduct.packingPrices || {}),
        Number(newProduct.buyPrice || 0),
        Number(newProduct.sellPrice || 0),
        Boolean(newProduct.isPerishable),
        Number(newProduct.expiryDays || 0),
        newProduct.gstPercent !== undefined ? Number(newProduct.gstPercent) : null,
        JSON.stringify(newProduct.godownStocks || {}),
        newProduct.stock !== undefined ? Number(newProduct.stock) : null,
        JSON.stringify(pickExtra(newProduct, PRODUCT_KNOWN_KEYS)),
      ]
    );

    // Ensure re-created products are removed from deleted_products so they are never hidden
    await client
      .query(
        `DELETE FROM deleted_products
         WHERE LOWER(TRIM(identifier)) = LOWER(TRIM($1))
            OR LOWER(TRIM(identifier)) = LOWER(TRIM($2))`,
        [newProduct.id, newProduct.name || ""]
      )
      .catch(() => {});

    // Keep dedicated categories & units tables automatically synced when products are created (single indexed statement each)
    const catName = String(newProduct.category || "").trim();
    if (catName && catName.toLowerCase() !== "other") {
      try {
        await client.query(
          `INSERT INTO categories (id, name, hsn_code, gst_rate, description, extra)
           SELECT $1, $2, $3, $4, $5, $6
           WHERE NOT EXISTS (SELECT 1 FROM categories WHERE LOWER(TRIM(name)) = LOWER($2))`,
          [`cat_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, catName, "", Number(newProduct.gstPercent || 0), "", JSON.stringify({})]
        );
      } catch {}
    }
    const unitShort = String(newProduct.unit || "").trim();
    if (unitShort) {
      try {
        await client.query(
          `INSERT INTO units (id, short_name, full_name, decimal_places, extra)
           SELECT $1, $2, $3, $4, $5
           WHERE NOT EXISTS (SELECT 1 FROM units WHERE LOWER(TRIM(short_name)) = LOWER($2))`,
          [`u_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, unitShort, unitShort, unitShort.toLowerCase() === "kg" ? 2 : 0, JSON.stringify({})]
        );
      } catch {}
    }

    return newProduct;
  }

  // PRODUCTS
  static async getProducts(): Promise<Product[]> {
    const prodRes = await pool.query(`SELECT * FROM products ORDER BY seq_order ASC`);
    return prodRes.rows.map(rowToProduct).filter((p) => p && p.name);
  }

  static async getProductsWithStocks(): Promise<(Product & { stock: number; godownStocks: Record<string, number> })[]> {
    const [products, entries] = await Promise.all([
      this.getProducts(),
      fetchEntriesWithChildren(pool, { includePayments: false }),
    ]);
    const stockIndex = buildStockIndexFromEntries(entries, products);
    return products.map((p) => {
      const existingG = (p as any).godownStocks && typeof (p as any).godownStocks === "object" ? (p as any).godownStocks : {};
      const productGodownMap = stockIndex.byProductGodown.get(p.id);
      const keys = new Set<string>([
        ...stockIndex.entryGodowns,
        ...(productGodownMap ? Array.from(productGodownMap.keys()) : []),
        ...Object.keys(existingG),
      ]);
      const godownStocks: Record<string, number> = {};
      let sumOfComputedGodowns = 0;
      for (const g of keys) {
        const computed = productGodownMap?.get(g) || 0;
        sumOfComputedGodowns += computed;
        godownStocks[g] = computed !== 0 ? computed : Number(existingG[g] || 0);
      }
      const computedTotal = stockIndex.totalByProduct.get(p.id) || 0;
      const unassignedDelta = computedTotal - sumOfComputedGodowns;
      const godownSum = Object.values(godownStocks).reduce((s, v) => s + Number(v || 0), 0);
      const totalStock = godownSum + unassignedDelta;
      return {
        ...p,
        stock: totalStock,
        godownStocks,
      };
    });
  }

  static async addProduct(productData: Partial<Product> & { name?: string; category?: Category; unit?: string }): Promise<Product> {
    return this.upsertProductWithClient(pool, productData);
  }

  static async deleteProduct(id: string): Promise<boolean> {
    return withTransaction(async (client) => {
      const query = String(id).toLowerCase().trim();
      const { rows } = await client.query(
        `SELECT id, name FROM products WHERE id = $1 OR LOWER(TRIM(name)) = $2`,
        [id, query]
      );
      const target = rows[0];
      const targetId = target ? target.id : id;
      const targetName = target ? String(target.name).toLowerCase().trim() : query;

      await client.query(
        `DELETE FROM products WHERE id = $1 OR LOWER(TRIM(name)) = $2`,
        [targetId, targetName]
      );
      await client.query(
        `INSERT INTO deleted_products (identifier) VALUES ($1), ($2) ON CONFLICT (identifier) DO NOTHING`,
        [targetId, targetName]
      );
      return true;
    });
  }

  // CUSTOMERS
  static async getCustomers(): Promise<Customer[]> {
    const { rows } = await pool.query(`SELECT * FROM customers ORDER BY seq_order ASC`);
    return rows.map(rowToCustomer);
  }

  static async deleteCustomer(id: string): Promise<boolean> {
    await pool.query(`DELETE FROM customers WHERE id = $1`, [id]);
    try {
      await deletePartyLedger("customer", id);
    } catch (err) {
      console.warn("deletePartyLedger(customer) warning:", err);
    }
    return true;
  }

  static async addCustomer(customerData: Omit<Customer, "id"> & Record<string, any>): Promise<Customer> {
    const dup = await pool.query(`SELECT 1 FROM customers WHERE LOWER(name) = LOWER($1) LIMIT 1`, [customerData.name]);
    if (dup.rows.length > 0) {
      throw new Error(`Customer "${customerData.name}" is already registered.`);
    }
    const newCustomer: any = {
      id: "c_" + Math.random().toString(36).substring(2, 9),
      ...customerData,
    };
    await pool.query(
      `INSERT INTO customers (id, name, address, phone, gst_no, email, credit_limit_days, credit_limit_amount, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        newCustomer.id,
        newCustomer.name,
        newCustomer.address || "N/A",
        newCustomer.phone || "N/A",
        newCustomer.gstNo || "URP",
        newCustomer.email || "",
        Number(newCustomer.creditLimitDays || 0),
        Number(newCustomer.creditLimitAmount || 0),
        JSON.stringify(pickExtra(newCustomer, CUSTOMER_KNOWN_KEYS)),
      ]
    );
    try {
      await upsertPartyLedger("customer", { id: newCustomer.id, name: newCustomer.name });
    } catch (err) {
      console.warn("upsertPartyLedger(customer) warning:", err);
    }
    return newCustomer;
  }

  static async updateCustomer(id: string, customerData: Partial<Customer> & Record<string, any>): Promise<Customer> {
    let { rows } = await pool.query(`SELECT * FROM customers WHERE id = $1`, [id]);
    if (rows.length === 0 && customerData.name) {
      rows = (await pool.query(`SELECT * FROM customers WHERE LOWER(name) = LOWER($1)`, [customerData.name])).rows;
    }
    if (rows.length === 0) {
      throw new Error("Customer not found.");
    }
    const current = rowToCustomer(rows[0]);
    const updated: any = { ...current, ...customerData };
    await pool.query(
      `UPDATE customers SET name = $2, address = $3, phone = $4, gst_no = $5, email = $6, credit_limit_days = $7, credit_limit_amount = $8, extra = $9 WHERE id = $1`,
      [
        current.id,
        updated.name,
        updated.address || "N/A",
        updated.phone || "N/A",
        updated.gstNo || "URP",
        updated.email || "",
        Number(updated.creditLimitDays || 0),
        Number(updated.creditLimitAmount || 0),
        JSON.stringify(pickExtra(updated, CUSTOMER_KNOWN_KEYS)),
      ]
    );
    try {
      await upsertPartyLedger("customer", { id: current.id, name: updated.name, oldName: current.name });
    } catch (err) {
      console.warn("upsertPartyLedger(customer update) warning:", err);
    }
    return updated;
  }

  // SUPPLIERS
  static async getSuppliers(): Promise<Supplier[]> {
    const { rows } = await pool.query(`SELECT * FROM suppliers ORDER BY seq_order ASC`);
    return rows.map(rowToSupplier);
  }

  static async addSupplier(supplierData: Omit<Supplier, "id"> & Record<string, any>): Promise<Supplier> {
    const dup = await pool.query(`SELECT 1 FROM suppliers WHERE LOWER(name) = LOWER($1) LIMIT 1`, [supplierData.name]);
    if (dup.rows.length > 0) {
      throw new Error(`Supplier "${supplierData.name}" is already registered.`);
    }
    const newSupplier: any = {
      id: "s_" + Math.random().toString(36).substring(2, 9),
      ...supplierData,
    };
    await pool.query(
      `INSERT INTO suppliers (id, name, address, phone, gst_no, email, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        newSupplier.id,
        newSupplier.name,
        newSupplier.address || "N/A",
        newSupplier.phone || "N/A",
        newSupplier.gstNo || "URP",
        newSupplier.email || "",
        JSON.stringify(pickExtra(newSupplier, SUPPLIER_KNOWN_KEYS)),
      ]
    );
    try {
      await upsertPartyLedger("supplier", { id: newSupplier.id, name: newSupplier.name });
    } catch (err) {
      console.warn("upsertPartyLedger(supplier) warning:", err);
    }
    return newSupplier;
  }

  static async deleteSupplier(id: string): Promise<boolean> {
    await pool.query(`DELETE FROM suppliers WHERE id = $1`, [id]);
    try {
      await deletePartyLedger("supplier", id);
    } catch (err) {
      console.warn("deletePartyLedger(supplier) warning:", err);
    }
    return true;
  }

  static async updateSupplier(id: string, supplierData: Partial<Supplier> & Record<string, any>): Promise<Supplier> {
    let { rows } = await pool.query(`SELECT * FROM suppliers WHERE id = $1`, [id]);
    if (rows.length === 0 && supplierData.name) {
      rows = (await pool.query(`SELECT * FROM suppliers WHERE LOWER(name) = LOWER($1)`, [supplierData.name])).rows;
    }
    if (rows.length === 0) {
      throw new Error("Supplier not found.");
    }
    const current = rowToSupplier(rows[0]);
    const updated: any = { ...current, ...supplierData };
    await pool.query(
      `UPDATE suppliers SET name = $2, address = $3, phone = $4, gst_no = $5, email = $6, extra = $7 WHERE id = $1`,
      [
        current.id,
        updated.name,
        updated.address || "N/A",
        updated.phone || "N/A",
        updated.gstNo || "URP",
        updated.email || "",
        JSON.stringify(pickExtra(updated, SUPPLIER_KNOWN_KEYS)),
      ]
    );
    try {
      await upsertPartyLedger("supplier", { id: current.id, name: updated.name, oldName: current.name });
    } catch (err) {
      console.warn("upsertPartyLedger(supplier update) warning:", err);
    }
    return updated;
  }

  // ENTRIES / LEDGER
  static async getEntries(): Promise<StockEntry[]> {
    return fetchEntriesWithChildren(pool);
  }

  static async deleteEntryCascadeWithClient(
    client: pg.PoolClient | { query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }> },
    idOrInvoiceNo: string
  ): Promise<{
    deleted: boolean;
    deletedIds: string[];
    deletedInvoiceNos: string[];
    deletedVouchersCount: number;
    updatedProductIds: string[];
  }> {
    const round4 = (n: number) => Math.round(n * 10000) / 10000;
    const normalizeGodownKey = (raw?: string | null): string =>
      String(raw ?? "").trim().replace(/^Godown\s+/i, "").trim().toUpperCase();

    const allEntries = await fetchEntriesWithChildren(client as any, { includePayments: false });
    const entriesToDelete = collectPurchaseCascadeDeleteEntries(allEntries, idOrInvoiceNo);
    if (entriesToDelete.length === 0) {
      return {
        deleted: false,
        deletedIds: [],
        deletedInvoiceNos: [],
        deletedVouchersCount: 0,
        updatedProductIds: [],
      };
    }

    const deletedIdSet = new Set(entriesToDelete.map((e) => e.id));
    const deletedIds = Array.from(deletedIdSet);
    const deletedInvoiceNos = Array.from(
      new Set(entriesToDelete.map((e) => String(e.invoiceNo || "").trim()).filter(Boolean))
    );

    const remainingEntries = allEntries.filter((e) => !deletedIdSet.has(e.id));
    const beforeIndex = buildStockIndexFromEntries(allEntries);
    const afterIndex = buildStockIndexFromEntries(remainingEntries);

    // 1. Delete Purchase Bill + linked GRN(s) + linked Purchase Order(s) (invoice_items & entry_payments cascade)
    await client.query(`DELETE FROM stock_entries WHERE id = ANY($1::text[])`, [deletedIds]);

    // 2. Delete any vouchers directly referencing the deleted Purchase Bill / GRN / PO numbers or IDs
    const voucherRefTargets = Array.from(
      new Set(
        [...deletedIds, ...deletedInvoiceNos]
          .map((r) => String(r || "").replace(/^#/, "").trim().toLowerCase())
          .filter(Boolean)
      )
    );
    let deletedVouchersCount = 0;
    if (voucherRefTargets.length > 0) {
      const vRes = await client.query(
        `DELETE FROM vouchers
         WHERE REGEXP_REPLACE(LOWER(TRIM(COALESCE(reference_no, ''))), '^#', '') = ANY($1::text[])`,
        [voucherRefTargets]
      );
      deletedVouchersCount = Number(vRes.rowCount || 0);
    }

    // 3. Revert affected product stocks in `products` table so zero phantom stock remains in inventory or reports
    const affectedProductIds = new Set<string>();
    for (const e of entriesToDelete) {
      if (Array.isArray(e.items) && e.items.length > 0) {
        for (const it of e.items) {
          if (it?.productId) affectedProductIds.add(it.productId);
        }
      } else if (e.productId) {
        affectedProductIds.add(e.productId);
      }
    }

    const updatedProductIds: string[] = [];
    if (affectedProductIds.size > 0) {
      const prodIdsArr = Array.from(affectedProductIds);
      const prodRes = await client.query(`SELECT * FROM products WHERE id = ANY($1::text[])`, [prodIdsArr]);
      const deletedLinkedBases = new Set<string>();
      for (const e of allEntries) {
        const inv = String(e.invoiceNo || "").trim();
        if (inv.startsWith("DN-")) deletedLinkedBases.add(inv.slice(3));
        if (inv.startsWith("GRN-")) deletedLinkedBases.add(inv.slice(4));
      }
      const productStockUpdates: Array<{ id: string; godownStocks: Record<string, number>; stock: number }> = [];
      for (const row of prodRes.rows) {
        const prod = rowToProduct(row);
        const existingG: Record<string, number> =
          prod.godownStocks && typeof prod.godownStocks === "object" ? { ...prod.godownStocks } : {};

        const beforeMap = beforeIndex.byProductGodown.get(prod.id);
        const afterMap = afterIndex.byProductGodown.get(prod.id);

        // Collect all normalized godowns touched by before/after/existing for this product
        const normToDisplayKey = new Map<string, string>();
        for (const k of Object.keys(existingG)) {
          const nk = normalizeGodownKey(k);
          if (nk) normToDisplayKey.set(nk, k);
        }
        if (beforeMap) {
          for (const k of beforeMap.keys()) {
            const nk = normalizeGodownKey(k);
            if (nk && !normToDisplayKey.has(nk)) normToDisplayKey.set(nk, k);
          }
        }
        if (afterMap) {
          for (const k of afterMap.keys()) {
            const nk = normalizeGodownKey(k);
            if (nk && !normToDisplayKey.has(nk)) normToDisplayKey.set(nk, k);
          }
        }

        const sumMapByNorm = (m?: Map<string, number>) => {
          const acc = new Map<string, number>();
          if (!m) return acc;
          for (const [k, v] of m.entries()) {
            const nk = normalizeGodownKey(k);
            if (nk) acc.set(nk, round4((acc.get(nk) || 0) + Number(v || 0)));
          }
          return acc;
        };

        const beforeNorm = sumMapByNorm(beforeMap);
        const afterNorm = sumMapByNorm(afterMap);

        // Also compute packed effective delta from deleted stock-affecting entries (deduplicated identically
        // to buildStockIndexFromEntries so a Purchase Bill + its linked GRN never double-subtract stock)
        const effectiveRemovedByNorm = new Map<string, number>();
        for (const e of entriesToDelete) {
          const sub = String(e.subType || "").toLowerCase().trim();
          if (sub === "quotation" || sub === "purchase_order" || sub === "logistics") continue;
          const isGRN = sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn";
          const isDN = sub === "delivery_note" || sub === "sales-delivery";
          const isBilling = sub === "billing" || !sub;
          const anyE = e as any;
          if (isBilling) {
            if (anyE.deliveryNoteNo || anyE.grnNo || anyE.pulledGrnId || anyE.isFromGrn) continue;
            if (e.invoiceNo && deletedLinkedBases.has(String(e.invoiceNo).trim())) continue;
            if (e.deliveryStatus && e.deliveryStatus !== "delivered") continue;
          }
          const coeff = e.type === "in" ? 1 : -1;
          const items = Array.isArray(e.items) && e.items.length > 0 ? e.items : e.productId ? [e as any] : [];
          for (const it of items) {
            if (!it || it.productId !== prod.id) continue;
            if (isGRN || isDN) {
              const itemDelivered =
                it.deliveryStatus === "delivered" || (!it.deliveryStatus && e.deliveryStatus === "delivered");
              if (!itemDelivered) continue;
            }
            const nk = normalizeGodownKey(it.godown || e.godown);
            if (!nk) continue;
            const mult = getServerPackingMultiplier((it as any).packingType, prod.unit);
            const eff = (Number(it.quantity) || 0) * mult * coeff;
            if (Math.abs(eff) > 1e-9) {
              effectiveRemovedByNorm.set(nk, round4((effectiveRemovedByNorm.get(nk) || 0) + eff));
            }
          }
        }

        let changed = false;
        const nextGodownStocks: Record<string, number> = { ...existingG };

        for (const [nk, displayKey] of normToDisplayKey.entries()) {
          const bVal = beforeNorm.get(nk) || 0;
          const aVal = afterNorm.get(nk) || 0;
          const rawRemovedDelta = round4(bVal - aVal);
          if (Math.abs(rawRemovedDelta) < 1e-6) continue;

          changed = true;
          const prevExisting = Number(existingG[displayKey] || 0);
          if (Math.abs(aVal) > 1e-6) {
            nextGodownStocks[displayKey] = Math.max(0, round4(aVal));
          } else {
            const effDelta = effectiveRemovedByNorm.get(nk) || rawRemovedDelta;
            const deduct =
              Math.sign(rawRemovedDelta) * Math.max(Math.abs(rawRemovedDelta), Math.abs(effDelta));
            nextGodownStocks[displayKey] = Math.max(0, round4(prevExisting - deduct));
          }
        }

        if (changed) {
          const totalStock = round4(
            Object.values(nextGodownStocks).reduce((sum, v) => sum + Number(v || 0), 0)
          );
          productStockUpdates.push({ id: prod.id, godownStocks: nextGodownStocks, stock: totalStock });
          updatedProductIds.push(prod.id);
        }
      }
      await batchUpdateProductStocks(client, productStockUpdates);
    }

    return {
      deleted: true,
      deletedIds,
      deletedInvoiceNos,
      deletedVouchersCount,
      updatedProductIds,
    };
  }

  static async deleteEntryCascade(idOrInvoiceNo: string): Promise<{
    deleted: boolean;
    deletedIds: string[];
    deletedInvoiceNos: string[];
    deletedVouchersCount: number;
    updatedProductIds: string[];
  }> {
    return withTransaction(async (client) => this.deleteEntryCascadeWithClient(client, idOrInvoiceNo));
  }

  static async deleteEntry(idOrInvoiceNo: string): Promise<boolean> {
    const result = await this.deleteEntryCascade(idOrInvoiceNo);
    return result.deleted;
  }

  static async applyPaymentToEntryByRef(referenceNo: string, amount: number): Promise<boolean> {
    const q = String(referenceNo || "").toLowerCase().trim();
    if (!q) return false;
    const qStripped = q.replace(/^(inv|bill|pur|dn|grn)-/i, "").trim();

    return withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT id, paid_amount, grand_total, sub_total FROM stock_entries
         WHERE LOWER(TRIM(id)) = $1
            OR LOWER(TRIM(COALESCE(invoice_no, ''))) = $1
            OR REGEXP_REPLACE(LOWER(TRIM(COALESCE(invoice_no, ''))), '^(inv|bill|pur|dn|grn)-', '') = $2
         ORDER BY seq_order ASC
         LIMIT 1`,
        [q, qStripped]
      );
      if (rows.length === 0) return false;

      const row = rows[0];
      const prevPaid = Number(row.paid_amount || 0);
      const newPaid = prevPaid + Number(amount || 0);
      const grandTotal = Number(row.grand_total || row.sub_total || 0);
      const isFullyPaid = newPaid >= grandTotal - 0.01;

      await client.query(
        `UPDATE stock_entries SET paid_amount = $2, is_paid = $3 WHERE id = $1`,
        [row.id, newPaid, isFullyPaid]
      );
      return true;
    });
  }

  static async updateEntryWithClient(
    client: pg.PoolClient | { query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }> },
    idOrInvoiceNo: string,
    updates: Partial<StockEntry>
  ): Promise<StockEntry | null> {
    const round4 = (n: number) => Math.round(n * 10000) / 10000;
    const normalizeGodownKey = (raw?: string | null): string =>
      String(raw ?? "").trim().replace(/^Godown\s+/i, "").trim().toUpperCase();
    const normRef = (val?: string | null): string =>
      String(val || "").replace(/^#/, "").trim().toLowerCase();

    const allEntriesBefore = await fetchEntriesWithChildren(client as any);
    const q = normRef(idOrInvoiceNo);
    const qStripped = q.replace(/^(inv|bill|pur|dn|grn|qtn|po)-/i, "").trim();

    // Exact id match first, then exact invoiceNo, then stripped prefix fallback (prevents updating wrong doc!)
    const target =
      allEntriesBefore.find((e) => normRef(e.id) === q) ||
      allEntriesBefore.find((e) => normRef(e.invoiceNo) === q) ||
      allEntriesBefore.find((e) => {
        const inv = normRef(e.invoiceNo);
        return Boolean(qStripped && inv && inv.replace(/^(inv|bill|pur|dn|grn|qtn|po)-/i, "").trim() === qStripped);
      });

    if (!target) return null;

    const persistEntryUpdate = async (entryToSave: StockEntry, replaceItems: boolean, replacePayments: boolean) => {
      await client.query(
        `UPDATE stock_entries SET
          product_id = $2, godown = $3, type = $4, quantity = $5, price_per_unit = $6,
          date = $7, due_date = $8, expiry_date = $9, partner = $10, note = $11,
          sub_type = $12, payment_type = $13, partner_address = $14, partner_phone = $15,
          partner_gst = $16, gst_percent = $17, sub_total = $18, grand_total = $19,
          invoice_no = $20, delivery_status = $21, godown_delivery_status = $22,
          product_delivery_status = $23, billed_invoice_no = $24, is_billed = $25,
          paid_amount = $26, is_paid = $27, extra = $28
        WHERE id = $1`,
        [
          entryToSave.id,
          entryToSave.productId || "",
          entryToSave.godown || "",
          entryToSave.type,
          Number(entryToSave.quantity || 0),
          Number(entryToSave.pricePerUnit || 0),
          entryToSave.date,
          entryToSave.dueDate || null,
          entryToSave.expiryDate || null,
          entryToSave.partner || "",
          entryToSave.note || "",
          entryToSave.subType || null,
          entryToSave.paymentType || "cash",
          entryToSave.partnerAddress || "",
          entryToSave.partnerPhone || "",
          entryToSave.partnerGST || "",
          Number(entryToSave.gstPercent || 0),
          Number(entryToSave.subTotal || 0),
          Number(entryToSave.grandTotal || 0),
          entryToSave.invoiceNo || null,
          entryToSave.deliveryStatus || "not_delivered",
          JSON.stringify(entryToSave.godownDeliveryStatus || {}),
          JSON.stringify(entryToSave.productDeliveryStatus || {}),
          entryToSave.billedInvoiceNo || null,
          entryToSave.isBilled !== undefined ? Boolean(entryToSave.isBilled) : null,
          Number((entryToSave as any).paidAmount || 0),
          Boolean((entryToSave as any).isPaid),
          JSON.stringify(pickExtra(entryToSave as any, ENTRY_KNOWN_KEYS)),
        ]
      );

      if (replaceItems && Array.isArray(entryToSave.items)) {
        await client.query(`DELETE FROM invoice_items WHERE entry_id = $1`, [entryToSave.id]);
        await batchInsertInvoiceItems(client as any, entryToSave.id, entryToSave.items);
      }
      if (replacePayments && Array.isArray(entryToSave.payments)) {
        await client.query(`DELETE FROM entry_payments WHERE entry_id = $1`, [entryToSave.id]);
        await batchInsertEntryPayments(client as any, entryToSave.id, entryToSave.payments);
      }
    };

    const updated: StockEntry = {
      ...target,
      ...updates,
      // Always preserve primary identity so editing never spawns or renumbers a bill
      id: target.id,
      invoiceNo: target.invoiceNo || updates.invoiceNo,
    };

    // Enforce Cash-only rule on Sales Billing edits:
    // - Cash-only customers (e.g. "CASH") cannot be billed or switched to Credit.
    // - A posted Cash sales invoice can edit products/qty/rates/splits, but can NEVER be changed to Credit.
    const updSubLower = String(updated.subType || "").trim().toLowerCase();
    const isUpdatedSalesBill = updated.type === "out" && (!updSubLower || updSubLower === "billing" || updSubLower === "sales");
    if (isUpdatedSalesBill) {
      const cashOnlyNames = new Set([
        "cash",
        "cash customer",
        "cash sale",
        "cash sales",
        "counter cash",
        "walk-in",
        "walk-in customer",
        "walkin",
        "walkin customer",
        "cash a/c",
        "cash account",
      ]);
      const hasCreditIn = (payType?: string, pays?: any[]) =>
        String(payType || "").trim().toLowerCase() === "credit" ||
        (Array.isArray(pays) &&
          pays.some((p) => p && String(p.method || "").trim().toLowerCase() === "credit" && Number(p.amount) > 0));
      const normPartner = String(updated.partner || "").trim().replace(/\s+/g, " ").toLowerCase();
      const targetWasCash = !hasCreditIn(target.paymentType, (target as any).payments);
      const nextIsCredit = hasCreditIn(updated.paymentType, (updated as any).payments);

      if (nextIsCredit && cashOnlyNames.has(normPartner)) {
        throw new Error(`Customer "${updated.partner || "CASH"}" accepts Cash invoices only — cannot change to Credit.`);
      }
      if (nextIsCredit && targetWasCash) {
        throw new Error(
          "Cash sales invoices cannot be changed to Credit. You can edit products, quantities, rates, or Cash/Card/Transfer payments, but the invoice must remain Cash."
        );
      }
    }

    // Recompute summary header fields whenever items are edited
    if (Array.isArray(updates.items) && updates.items.length > 0) {
      const items = updates.items;
      const firstItem = items[0];
      const computedSub = round4(items.reduce((sum, i) => sum + Number(i.subTotal || 0), 0));
      const computedGrand = round4(items.reduce((sum, i) => sum + Number(i.grandTotal || 0), 0));
      updated.items = items;
      updated.productId = firstItem.productId || updated.productId;
      updated.godown = firstItem.godown || updated.godown;
      updated.quantity = Number(firstItem.quantity || 0);
      updated.pricePerUnit = Number(firstItem.pricePerUnit || 0);
      updated.gstPercent = Number(firstItem.gstPercent || 0);
      updated.expiryDate = firstItem.expiryDate ?? updated.expiryDate;
      updated.subTotal =
        updates.subTotal !== undefined && Number(updates.subTotal) > 0 ? Number(updates.subTotal) : computedSub;
      updated.grandTotal =
        updates.grandTotal !== undefined && Number(updates.grandTotal) > 0 ? Number(updates.grandTotal) : computedGrand;
    }

    // Recompute payment status cleanly when payments are updated on a billing invoice
    if (Array.isArray(updates.payments) && updates.paidAmount === undefined) {
      const subLower = String(updated.subType || "").toLowerCase();
      if (subLower === "billing" || !subLower) {
        const validPays = updates.payments.filter((p) => p && Number(p.amount) > 0);
        const nonCreditPaid = validPays
          .filter((p) => String(p.method || "").toLowerCase() !== "credit")
          .reduce((s, p) => s + Number(p.amount || 0), 0);
        const creditPart = validPays
          .filter((p) => String(p.method || "").toLowerCase() === "credit")
          .reduce((s, p) => s + Number(p.amount || 0), 0);
        if (creditPart <= 0.01) {
          (updated as any).paidAmount = round4(nonCreditPaid);
          (updated as any).isPaid = Number(updated.grandTotal || 0) <= 0 || nonCreditPaid >= Number(updated.grandTotal || 0) - 0.05;
        } else {
          const existingPaid = Number((target as any).paidAmount || 0);
          (updated as any).paidAmount = Math.max(existingPaid, round4(nonCreditPaid));
          (updated as any).isPaid = Number((updated as any).paidAmount) >= Number(updated.grandTotal || 0) - 0.05;
        }
      }
    }

    // Enforce customer credit amount limit on Sales Billing updates:
    // Allow paying down / reducing unpaid balance or non-credit edits, but block increasing
    // unpaid credit (or switching to a lower-limit customer) beyond available credit limit.
    if (isUpdatedSalesBill) {
      const prevUnpaidOnThisBill = getServerEntryUnpaidCredit(target);
      const nextUnpaidOnThisBill = getServerEntryUnpaidCredit(updated);
      const partnerChanged =
        normalizeServerPartnerName(updated.partner) !== normalizeServerPartnerName(target.partner);
      if (
        nextUnpaidOnThisBill > 0.01 &&
        (nextUnpaidOnThisBill > prevUnpaidOnThisBill + 0.01 || partnerChanged)
      ) {
        await assertServerCustomerCreditLimit(client as any, {
          partnerName: updated.partner,
          proposedCreditAmount: nextUnpaidOnThisBill,
          allEntries: allEntriesBefore,
          excludeEntryId: updated.id,
        });
      }
    }

    await persistEntryUpdate(updated, Array.isArray(updates.items), Array.isArray(updates.payments));

    // When a Sales Bill or Purchase Bill's items are edited, also keep its linked GRN / Delivery Note in sync
    // so stock quantities & GRN/DN history match the edited bill with zero duplicate rows.
    const syncedSiblings: StockEntry[] = [];
    if (Array.isArray(updates.items) && updates.items.length > 0) {
      const subLower = String(updated.subType || "").toLowerCase();
      const isBill = subLower === "billing" || !subLower;
      const billInvNorm = normRef(updated.invoiceNo);
      const anyUpd = updated as any;

      if (isBill && updated.type === "in") {
        const grnTargetRefs = new Set<string>(
          [
            normRef(anyUpd.pulledGrnId),
            normRef(anyUpd.grnNo),
            billInvNorm ? `grn-${billInvNorm}` : "",
          ].filter(Boolean)
        );
        for (const e of allEntriesBefore) {
          if (!e || e.id === updated.id || e.type !== "in") continue;
          const eSub = String(e.subType || "").toLowerCase();
          const isGrn =
            eSub === "grn" ||
            eSub === "purchase-grn" ||
            eSub === "purchase_grn" ||
            String(e.id || "").toLowerCase().startsWith("entry_grn_") ||
            String(e.invoiceNo || "").toUpperCase().startsWith("GRN");
          if (!isGrn) continue;
          const matchesGrn =
            grnTargetRefs.has(normRef(e.id)) ||
            grnTargetRefs.has(normRef(e.invoiceNo)) ||
            (billInvNorm && normRef(e.billedInvoiceNo) === billInvNorm);
          if (!matchesGrn) continue;

          const syncedGrn: StockEntry = {
            ...e,
            productId: updated.productId,
            godown: updated.godown,
            quantity: updated.quantity,
            pricePerUnit: updated.pricePerUnit,
            gstPercent: updated.gstPercent,
            expiryDate: updated.expiryDate,
            date: updated.date,
            partner: updated.partner,
            partnerAddress: updated.partnerAddress,
            partnerPhone: updated.partnerPhone,
            partnerGST: updated.partnerGST,
            subTotal: updated.subTotal,
            grandTotal: updated.grandTotal,
            items: updated.items.map((it, idx) => {
              const prevSibling = (e.items || [])[idx] as any;
              const photo = (it as any)?.deliveryPhoto || prevSibling?.deliveryPhoto;
              return {
                ...it,
                deliveryStatus: it.deliveryStatus || e.deliveryStatus || updated.deliveryStatus,
                ...(photo ? { deliveryPhoto: photo } : {}),
              };
            }),
            ...(updates.deliveryStatus ? { deliveryStatus: updates.deliveryStatus } : {}),
          };
          await persistEntryUpdate(syncedGrn, true, false);
          syncedSiblings.push(syncedGrn);
        }
      } else if (isBill && updated.type === "out") {
        const dnTargetRefs = new Set<string>(
          [
            normRef(anyUpd.deliveryNoteNo),
            billInvNorm ? `dn-${billInvNorm}` : "",
          ].filter(Boolean)
        );
        for (const e of allEntriesBefore) {
          if (!e || e.id === updated.id || e.type !== "out") continue;
          const eSub = String(e.subType || "").toLowerCase();
          const isDn =
            eSub === "delivery_note" ||
            eSub === "sales-delivery" ||
            String(e.id || "").toLowerCase().startsWith("entry_dn_") ||
            String(e.invoiceNo || "").toUpperCase().startsWith("DN-");
          if (!isDn) continue;
          const matchesDn =
            dnTargetRefs.has(normRef(e.id)) ||
            dnTargetRefs.has(normRef(e.invoiceNo)) ||
            (billInvNorm && normRef(e.billedInvoiceNo) === billInvNorm);
          if (!matchesDn) continue;

          const syncedDn: StockEntry = {
            ...e,
            productId: updated.productId,
            godown: updated.godown,
            quantity: updated.quantity,
            pricePerUnit: updated.pricePerUnit,
            gstPercent: updated.gstPercent,
            date: updated.date,
            partner: updated.partner,
            partnerAddress: updated.partnerAddress,
            partnerPhone: updated.partnerPhone,
            partnerGST: updated.partnerGST,
            subTotal: updated.subTotal,
            grandTotal: updated.grandTotal,
            items: updated.items.map((it, idx) => {
              const prevSibling = (e.items || [])[idx] as any;
              const photo = (it as any)?.deliveryPhoto || prevSibling?.deliveryPhoto;
              return {
                ...it,
                deliveryStatus: it.deliveryStatus || e.deliveryStatus || updated.deliveryStatus,
                ...(photo ? { deliveryPhoto: photo } : {}),
              };
            }),
            ...(updates.deliveryStatus ? { deliveryStatus: updates.deliveryStatus } : {}),
          };
          await persistEntryUpdate(syncedDn, true, false);
          syncedSiblings.push(syncedDn);
        }
      }
    }

    // Keep Delivery Note <-> Sales Bill AND GRN <-> Purchase Bill delivery & final delivery statuses atomically synchronized in PostgreSQL
    // so marking a Delivery Note Delivered / Final Delivered (or GRN Received) immediately updates its linked Bill and stock.
    if (
      (updated.type === "out" || updated.type === "in") &&
      (updates.deliveryStatus !== undefined ||
        updates.godownDeliveryStatus !== undefined ||
        updates.productDeliveryStatus !== undefined ||
        updates.finalDeliveryStatus !== undefined)
    ) {
      if (updated.type === "out" && updated.deliveryStatus !== "delivered" && updated.finalDeliveryStatus === "delivered") {
        updated.finalDeliveryStatus = "not_delivered";
        updated.finalDeliveredAt = "";
        updated.finalDeliveredBy = "";
        await persistEntryUpdate(updated, false, false);
      }
      const subLower = String(updated.subType || "").trim().toLowerCase();
      const invNorm = normRef(updated.invoiceNo);
      const alreadySyncedIds = new Set<string>([updated.id, ...syncedSiblings.map((s) => s.id)]);

      if (updated.type === "out") {
        const isDnUpdated =
          subLower === "delivery_note" ||
          subLower === "sales-delivery" ||
          String(updated.id || "").toLowerCase().startsWith("entry_dn_") ||
          invNorm.startsWith("dn-") ||
          /^dn\d/.test(invNorm) ||
          invNorm.startsWith("dln-");
        const isBillUpdated = !subLower || subLower === "billing" || subLower === "sales";

        const finalDeliveryPatch: Partial<StockEntry> =
          updated.finalDeliveryStatus !== undefined
            ? {
                finalDeliveryStatus:
                  updated.deliveryStatus === "delivered" ? updated.finalDeliveryStatus : "not_delivered",
                finalDeliveredAt:
                  updated.deliveryStatus === "delivered" && updated.finalDeliveryStatus === "delivered"
                    ? updated.finalDeliveredAt || new Date().toISOString()
                    : "",
                finalDeliveredBy:
                  updated.deliveryStatus === "delivered" && updated.finalDeliveryStatus === "delivered"
                    ? updated.finalDeliveredBy || ""
                    : "",
              }
            : updated.deliveryStatus !== "delivered"
              ? { finalDeliveryStatus: "not_delivered", finalDeliveredAt: "", finalDeliveredBy: "" }
              : {};

        if (isDnUpdated) {
          const strippedBillInv = invNorm.replace(/^dn-/, "");
          const billedRef = normRef(updated.billedInvoiceNo);
          const noteBillMatch = String(updated.note || "").match(/sales bill #([a-z0-9\-]+)/i);
          const noteBillRef = noteBillMatch ? normRef(noteBillMatch[1]) : "";
          for (const e of allEntriesBefore) {
            if (!e || alreadySyncedIds.has(e.id) || e.type !== "out") continue;
            const eSub = String(e.subType || "").trim().toLowerCase();
            if (eSub && eSub !== "billing" && eSub !== "sales") continue;
            const eId = normRef(e.id);
            const eInv = normRef(e.invoiceNo);
            const eDn = normRef((e as any).deliveryNoteNo);
            const matchesBill =
              (billedRef && (eInv === billedRef || eId === billedRef)) ||
              (strippedBillInv && strippedBillInv !== invNorm && eInv === strippedBillInv) ||
              (noteBillRef && eInv === noteBillRef) ||
              (invNorm && eDn === invNorm);
            if (!matchesBill) continue;

            const syncedItems = (e.items || []).map((it, idx) => {
              const dnItem = (updated.items || [])[idx] as any;
              const photo = dnItem?.deliveryPhoto || (it as any)?.deliveryPhoto;
              return {
                ...it,
                deliveryStatus: dnItem?.deliveryStatus || updated.deliveryStatus || it.deliveryStatus,
                ...(photo ? { deliveryPhoto: photo } : {}),
              };
            });
            const syncedBill: StockEntry = {
              ...e,
              deliveryStatus: updated.deliveryStatus,
              godownDeliveryStatus: updated.godownDeliveryStatus || e.godownDeliveryStatus,
              productDeliveryStatus: updated.productDeliveryStatus || e.productDeliveryStatus,
              ...finalDeliveryPatch,
              items: syncedItems,
            };
            await persistEntryUpdate(syncedBill, syncedItems.length > 0, false);
            syncedSiblings.push(syncedBill);
            alreadySyncedIds.add(e.id);
          }
        } else if (isBillUpdated) {
          const dnRefs = new Set<string>(
            [normRef((updated as any).deliveryNoteNo), invNorm ? `dn-${invNorm}` : ""].filter(Boolean)
          );
          for (const e of allEntriesBefore) {
            if (!e || alreadySyncedIds.has(e.id) || e.type !== "out") continue;
            const eSub = String(e.subType || "").trim().toLowerCase();
            const eIsDn =
              eSub === "delivery_note" ||
              eSub === "sales-delivery" ||
              String(e.id || "").toLowerCase().startsWith("entry_dn_") ||
              normRef(e.invoiceNo).startsWith("dn-") ||
              /^dn\d/.test(normRef(e.invoiceNo));
            if (!eIsDn) continue;
            const matchesDn =
              dnRefs.has(normRef(e.id)) ||
              dnRefs.has(normRef(e.invoiceNo)) ||
              (invNorm && normRef(e.billedInvoiceNo) === invNorm);
            if (!matchesDn) continue;

            const syncedItems = (e.items || []).map((it, idx) => {
              const billItem = (updated.items || [])[idx] as any;
              const photo = billItem?.deliveryPhoto || (it as any)?.deliveryPhoto;
              return {
                ...it,
                deliveryStatus: billItem?.deliveryStatus || updated.deliveryStatus || it.deliveryStatus,
                ...(photo ? { deliveryPhoto: photo } : {}),
              };
            });
            const syncedDn: StockEntry = {
              ...e,
              deliveryStatus: updated.deliveryStatus,
              godownDeliveryStatus: updated.godownDeliveryStatus || e.godownDeliveryStatus,
              productDeliveryStatus: updated.productDeliveryStatus || e.productDeliveryStatus,
              ...finalDeliveryPatch,
              items: syncedItems,
            };
            await persistEntryUpdate(syncedDn, syncedItems.length > 0, false);
            syncedSiblings.push(syncedDn);
            alreadySyncedIds.add(e.id);
          }
        }
      } else if (updated.type === "in") {
        const isGrnUpdated =
          subLower === "grn" ||
          subLower === "purchase-grn" ||
          subLower === "purchase_grn" ||
          String(updated.id || "").toLowerCase().startsWith("entry_grn_") ||
          invNorm.startsWith("grn-") ||
          /^grn\d/.test(invNorm);
        const isPurBillUpdated = !subLower || subLower === "billing" || subLower === "purchase";

        if (isGrnUpdated) {
          const strippedBillInv = invNorm.replace(/^grn-/, "");
          const billedRef = normRef(updated.billedInvoiceNo);
          const noteBillMatch = String(updated.note || "").match(/purchase bill #([a-z0-9\-]+)/i);
          const noteBillRef = noteBillMatch ? normRef(noteBillMatch[1]) : "";
          for (const e of allEntriesBefore) {
            if (!e || alreadySyncedIds.has(e.id) || e.type !== "in") continue;
            const eSub = String(e.subType || "").trim().toLowerCase();
            if (eSub && eSub !== "billing" && eSub !== "purchase") continue;
            const eId = normRef(e.id);
            const eInv = normRef(e.invoiceNo);
            const eGrn = normRef((e as any).grnNo);
            const ePulledGrn = normRef((e as any).pulledGrnId);
            const matchesBill =
              (billedRef && (eInv === billedRef || eId === billedRef)) ||
              (strippedBillInv && strippedBillInv !== invNorm && eInv === strippedBillInv) ||
              (noteBillRef && eInv === noteBillRef) ||
              (invNorm && eGrn === invNorm) ||
              (normRef(updated.id) && ePulledGrn === normRef(updated.id));
            if (!matchesBill) continue;

            const syncedItems = (e.items || []).map((it, idx) => {
              const grnItem = (updated.items || [])[idx] as any;
              const photo = grnItem?.deliveryPhoto || (it as any)?.deliveryPhoto;
              return {
                ...it,
                deliveryStatus: grnItem?.deliveryStatus || updated.deliveryStatus || it.deliveryStatus,
                ...(photo ? { deliveryPhoto: photo } : {}),
              };
            });
            const syncedBill: StockEntry = {
              ...e,
              deliveryStatus: updated.deliveryStatus,
              godownDeliveryStatus: updated.godownDeliveryStatus || e.godownDeliveryStatus,
              productDeliveryStatus: updated.productDeliveryStatus || e.productDeliveryStatus,
              items: syncedItems,
            };
            await persistEntryUpdate(syncedBill, syncedItems.length > 0, false);
            syncedSiblings.push(syncedBill);
            alreadySyncedIds.add(e.id);
          }
        } else if (isPurBillUpdated) {
          const grnRefs = new Set<string>(
            [
              normRef((updated as any).pulledGrnId),
              normRef((updated as any).grnNo),
              invNorm ? `grn-${invNorm}` : "",
            ].filter(Boolean)
          );
          for (const e of allEntriesBefore) {
            if (!e || alreadySyncedIds.has(e.id) || e.type !== "in") continue;
            const eSub = String(e.subType || "").trim().toLowerCase();
            const eIsGrn =
              eSub === "grn" ||
              eSub === "purchase-grn" ||
              eSub === "purchase_grn" ||
              String(e.id || "").toLowerCase().startsWith("entry_grn_") ||
              normRef(e.invoiceNo).startsWith("grn-") ||
              /^grn\d/.test(normRef(e.invoiceNo));
            if (!eIsGrn) continue;
            const matchesGrn =
              grnRefs.has(normRef(e.id)) ||
              grnRefs.has(normRef(e.invoiceNo)) ||
              (invNorm && normRef(e.billedInvoiceNo) === invNorm);
            if (!matchesGrn) continue;

            const syncedItems = (e.items || []).map((it, idx) => {
              const billItem = (updated.items || [])[idx] as any;
              const photo = billItem?.deliveryPhoto || (it as any)?.deliveryPhoto;
              return {
                ...it,
                deliveryStatus: billItem?.deliveryStatus || updated.deliveryStatus || it.deliveryStatus,
                ...(photo ? { deliveryPhoto: photo } : {}),
              };
            });
            const syncedGrn: StockEntry = {
              ...e,
              deliveryStatus: updated.deliveryStatus,
              godownDeliveryStatus: updated.godownDeliveryStatus || e.godownDeliveryStatus,
              productDeliveryStatus: updated.productDeliveryStatus || e.productDeliveryStatus,
              items: syncedItems,
            };
            await persistEntryUpdate(syncedGrn, syncedItems.length > 0, false);
            syncedSiblings.push(syncedGrn);
            alreadySyncedIds.add(e.id);
          }
        }
      }
    }

    // Recompute affected product stocks in `products` table when items, delivery status, or stock-transfer leg statuses changed
    if (
      Array.isArray(updates.items) ||
      updates.deliveryStatus !== undefined ||
      (updates as any).sourceDeliveryStatus !== undefined ||
      (updates as any).destinationReceiveStatus !== undefined
    ) {
      const updatedById = new Map<string, StockEntry>([[updated.id, updated]]);
      syncedSiblings.forEach((s) => updatedById.set(s.id, s));
      const allEntriesAfter = allEntriesBefore.map((e) => updatedById.get(e.id) || e);

      const affectedProductIds = new Set<string>();
      const collectProductIds = (e?: StockEntry | null) => {
        if (!e) return;
        if (Array.isArray(e.items) && e.items.length > 0) {
          e.items.forEach((it) => { if (it?.productId) affectedProductIds.add(it.productId); });
        } else if (e.productId) {
          affectedProductIds.add(e.productId);
        }
      };
      collectProductIds(target);
      collectProductIds(updated);
      syncedSiblings.forEach(collectProductIds);

      if (affectedProductIds.size > 0) {
        const prodRes = await client.query(`SELECT * FROM products WHERE id = ANY($1::text[])`, [
          Array.from(affectedProductIds),
        ]);
        const affectedProducts = prodRes.rows.map(rowToProduct);
        const beforeIndex = buildStockIndexFromEntries(allEntriesBefore, affectedProducts);
        const afterIndex = buildStockIndexFromEntries(allEntriesAfter, affectedProducts);

        const sumByNorm = (m?: Map<string, number>) => {
          const acc = new Map<string, number>();
          if (!m) return acc;
          for (const [k, v] of m.entries()) {
            const nk = normalizeGodownKey(k);
            if (nk) acc.set(nk, round4((acc.get(nk) || 0) + Number(v || 0)));
          }
          return acc;
        };

        const productUpdates: Array<{ id: string; godownStocks: Record<string, number>; stock: number }> = [];
        for (const prod of affectedProducts) {
          const existingG: Record<string, number> =
            prod.godownStocks && typeof prod.godownStocks === "object" ? { ...prod.godownStocks } : {};
          const bNorm = sumByNorm(beforeIndex.byProductGodown.get(prod.id));
          const aNorm = sumByNorm(afterIndex.byProductGodown.get(prod.id));

          const normToKey = new Map<string, string>();
          for (const k of Object.keys(existingG)) {
            const nk = normalizeGodownKey(k);
            if (nk) normToKey.set(nk, k);
          }
          for (const nk of new Set([...bNorm.keys(), ...aNorm.keys()])) {
            if (!normToKey.has(nk)) normToKey.set(nk, nk);
          }

          let changed = false;
          const nextG: Record<string, number> = { ...existingG };
          for (const [nk, displayKey] of normToKey.entries()) {
            const bVal = bNorm.get(nk) || 0;
            const aVal = aNorm.get(nk) || 0;
            const diff = round4(aVal - bVal);
            if (Math.abs(diff) < 1e-6) continue;
            changed = true;
            // Apply net delta to existing godown stock so products with initial opening stock
            // (not backed by a prior purchase entry) deduct/restore accurately without ever wiping stock to 0.
            nextG[displayKey] = Math.max(0, round4(Number(existingG[displayKey] || 0) + diff));
          }

          if (changed) {
            const totalStock = round4(Object.values(nextG).reduce((s, v) => s + Number(v || 0), 0));
            productUpdates.push({ id: prod.id, godownStocks: nextG, stock: totalStock });
          }
        }
        await batchUpdateProductStocks(client, productUpdates);
      }
    }

    return updated;
  }

  static async updateEntry(idOrInvoiceNo: string, updates: Partial<StockEntry>): Promise<StockEntry | null> {
    return withTransaction(async (client) => this.updateEntryWithClient(client, idOrInvoiceNo, updates));
  }

  static async cancelQuotation(idOrInvoiceNo: string): Promise<StockEntry | null> {
    return this.updateEntry(idOrInvoiceNo, {
      isCancelled: true,
      quotationStatus: "cancelled",
      holdStock: false,
      cancelledAt: new Date().toISOString(),
    } as any);
  }

  static async addEntry(
    entryData: Omit<StockEntry, "id" | "invoiceNo" | "productId" | "godown" | "quantity" | "pricePerUnit"> & {
      productId?: string;
      godown?: Godown;
      quantity?: number;
      pricePerUnit?: number;
      items?: InvoiceItem[];
    }
  ): Promise<StockEntry> {
    return withTransaction(async (client) => this.addEntryWithClient(client, entryData));
  }

  static async addEntryWithClient(
    client: QueryRunner,
    entryData: Omit<StockEntry, "id" | "invoiceNo" | "productId" | "godown" | "quantity" | "pricePerUnit"> & {
      productId?: string;
      godown?: Godown;
      quantity?: number;
      pricePerUnit?: number;
      items?: InvoiceItem[];
    }
  ): Promise<StockEntry> {
      // Serialize concurrent stock checks and invoice number generation
      await client.query(`SELECT pg_advisory_xact_lock(7301)`).catch(() => {});

      const prodRes = await client.query(`SELECT * FROM products`);
      const entries = await fetchEntriesWithChildren(client);
      const products = prodRes.rows.map(rowToProduct);

      // Guard against duplicate supplier invoice submissions inside transaction
      const supplierInvNo = String((entryData as any).supplierInvoiceNo || "").trim();
      const isAutoGenerated = String(entryData.note || "").includes("Auto-generated");
      if (entryData.type === "in" && supplierInvNo && !isAutoGenerated) {
        const dup = findDuplicateSupplierInvoice(supplierInvNo, entryData.partner || null, entries);
        if (dup) {
          throw new Error(
            `Duplicate supplier invoice "${supplierInvNo}" already recorded for "${entryData.partner}" (${dup.invoiceNo || dup.id}).`
          );
        }
      }

      const items: InvoiceItem[] = entryData.items ? [...entryData.items] : [];
      if (items.length === 0) {
        if (entryData.productId || entryData.quantity || entryData.pricePerUnit) {
          items.push({
            productId: entryData.productId || "",
            godown: entryData.godown || "",
            quantity: Number(entryData.quantity || 0),
            pricePerUnit: Number(entryData.pricePerUnit || 0),
            gstPercent: Number(entryData.gstPercent || 0),
            subTotal: Number(entryData.subTotal ?? (Number(entryData.quantity || 0) * Number(entryData.pricePerUnit || 0))),
            grandTotal: Number(entryData.grandTotal ?? (Number(entryData.quantity || 0) * Number(entryData.pricePerUnit || 0))),
          });
        }
      }

      const subTypeLower = String(entryData.subType || "").toLowerCase();

      // Idempotency guard: prevent the same Inward Costing reference from adding stock twice
      if (subTypeLower === "costing_inward") {
        const costingRefNorm = String((entryData as any).invoiceNo || (entryData as any).costingRef || "")
          .trim()
          .toLowerCase();
        if (costingRefNorm) {
          const alreadySynced = entries.find((e) => {
            if (!e || e.type !== "in") return false;
            if (String(e.subType || "").trim().toLowerCase() !== "costing_inward") return false;
            const eInv = String(e.invoiceNo || "").trim().toLowerCase();
            const eRef = String((e as any).costingRef || "").trim().toLowerCase();
            return eInv === costingRefNorm || eRef === costingRefNorm;
          });
          if (alreadySynced) {
            throw new Error(
              `Costing "${(entryData as any).invoiceNo || (entryData as any).costingRef}" has already been added to Inventory stock.`
            );
          }
        }
      }

      // Check if this Sales Bill is converting an already-delivered Delivery Note (whose stock was already deducted)
      const refDnNo = String((entryData as any).deliveryNoteNo || "").replace(/^#/, "").trim().toLowerCase();
      const matchedPriorDeliveredDn =
        entryData.type === "out" && (subTypeLower === "billing" || !subTypeLower) && refDnNo
          ? entries.find((e) => {
              if (!e || e.type !== "out") return false;
              const eInv = String(e.invoiceNo || "").replace(/^#/, "").trim().toLowerCase();
              const eId = String(e.id || "").trim().toLowerCase();
              return (eInv === refDnNo || eId === refDnNo) && e.deliveryStatus === "delivered";
            })
          : undefined;

      // Server-side Stock Hold enforcement (Active Quotations + 6-hour Posted Sales Bills awaiting delivery):
      // Prevent billing, dispatching, or transferring stock that is currently held by active quotations or undelivered bills.
      // Sales Quotation itself is exempt so zero-stock items can be quoted freely.
      const shouldCheckHeldStock =
        entryData.type === "out" &&
        !isAutoGenerated &&
        !matchedPriorDeliveredDn &&
        subTypeLower !== "credit_note" &&
        subTypeLower !== "sales_return" &&
        subTypeLower !== "quotation";

      if (shouldCheckHeldStock && items.length > 0) {
        const { heldByKey, refsByKey, sourcesByKey } = computeServerHeldStock(
          entries,
          products,
          (entryData as any).pulledQuotationId,
          (entryData as any).quotationNo
        );
        const requestedByKey = new Map<string, { productId: string; godown: string; qty: number }>();
        for (const it of items as any[]) {
          if (!it?.productId) continue;
          const prod = products.find((p) => p.id === it.productId);
          const mult = getServerPackingMultiplier(it.packingType, prod?.unit);
          const qty = Math.max(0, (Number(it.quantity) || 0) * mult);
          if (qty <= 0) continue;
          const g = normalizeServerHoldGodown(it.godown);
          const key = `${it.productId}::${g}`;
          const prev = requestedByKey.get(key);
          requestedByKey.set(key, { productId: it.productId, godown: g, qty: (prev?.qty || 0) + qty });
        }

        for (const [key, req] of requestedByKey.entries()) {
          const heldQty = heldByKey.get(key) || 0;
          if (heldQty <= 0) continue;
          const prod: any = products.find((p) => p.id === req.productId);
          if (!prod) continue;
          const gStocks: Record<string, number> = prod.godownStocks || {};
          const matchedGKey = Object.keys(gStocks).find(
            (k) => normalizeServerHoldGodown(k) === req.godown
          );
          const totalStock =
            matchedGKey !== undefined
              ? Number(gStocks[matchedGKey] || 0)
              : Object.keys(gStocks).length > 0
              ? 0
              : Number(prod.stock || 0);
          const availableUnheld = Math.max(0, totalStock - heldQty);
          if (req.qty > availableUnheld + 1e-6) {
            const refs = (refsByKey.get(key) || []).join(", ");
            const srcs = sourcesByKey.get(key) || [];
            const hasBillHold = srcs.includes("sales_bill");
            const hasQtnHold = srcs.includes("quotation");
            const sourceLabel =
              hasBillHold && hasQtnHold
                ? "pending Sales Bill(s) / Quotation(s)"
                : hasBillHold
                ? "pending Sales Bill(s) awaiting delivery (6h hold)"
                : "quotation";
            const actionHint = hasBillHold
              ? "Accept & mark Delivered in Delivery Note, or wait for the 6-hour hold to expire."
              : "Cancel the quotation in Pull Quotation to release stock.";
            throw new Error(
              `Stock held by ${sourceLabel} (${refs || "Active Hold"}): "${prod.name}" in Godown ${req.godown} has ${totalStock} ${prod.unit || "units"} total, ${heldQty} held, only ${availableUnheld} available (requested ${req.qty}). ${actionHint}`
            );
          }
        }
      }
      for (const item of items) {
        const product = products.find((p) => p.id === item.productId);
        if (product) {
          if (item.buyPrice === undefined || item.buyPrice === null) {
            item.buyPrice = product.buyPrice || 0;
          }
          if (entryData.type === "in" && product.isPerishable && product.expiryDays > 0 && !item.expiryDate) {
            const baseDate = new Date(entryData.date);
            if (!Number.isNaN(baseDate.getTime())) {
              baseDate.setDate(baseDate.getDate() + product.expiryDays);
              item.expiryDate = baseDate.toISOString().split("T")[0];
            }
          }
        }
      }

      const invoiceNo = computeNextSequentialEntryInvoiceNo(entries, {
        type: entryData.type,
        subType: entryData.subType,
      });

      const totalSub = items.length > 0 ? items.reduce((sum, i) => sum + Number(i.subTotal || 0), 0) : Number(entryData.subTotal || 0);
      const totalGrand = items.length > 0 ? items.reduce((sum, i) => sum + Number(i.grandTotal || 0), 0) : Number(entryData.grandTotal || 0);
      const firstItem = items[0] || {
        productId: entryData.productId || "",
        godown: entryData.godown || "",
        quantity: Number(entryData.quantity || 0),
        pricePerUnit: Number(entryData.pricePerUnit || 0),
        gstPercent: Number(entryData.gstPercent || 0),
        expiryDate: entryData.expiryDate,
      };

      const rawPayments = Array.isArray((entryData as any).payments)
        ? ((entryData as any).payments as { method: string; amount: number }[]).filter(
            (p) => p && Number(p.amount) > 0
          )
        : [];
      const isSalesBilling = entryData.type === "out" && (subTypeLower === "billing" || !subTypeLower);
      if (isSalesBilling) {
        const cashOnlyNames = new Set([
          "cash",
          "cash customer",
          "cash sale",
          "cash sales",
          "counter cash",
          "walk-in",
          "walk-in customer",
          "walkin",
          "walkin customer",
          "cash a/c",
          "cash account",
        ]);
        const normPartner = String(entryData.partner || "").trim().replace(/\s+/g, " ").toLowerCase();
        const isCreditCreate =
          String(entryData.paymentType || "").trim().toLowerCase() === "credit" ||
          rawPayments.some((p) => String(p.method || "").trim().toLowerCase() === "credit" && Number(p.amount) > 0);
        if (cashOnlyNames.has(normPartner) && isCreditCreate) {
          throw new Error(
            `Customer "${entryData.partner || "CASH"}" accepts Cash invoices only — Credit invoices are not allowed.`
          );
        }
        if (isCreditCreate && !isAutoGenerated) {
          const effectiveBillGrand =
            entryData.grandTotal !== undefined && Number(entryData.grandTotal) > 0
              ? Number(entryData.grandTotal)
              : totalGrand;
          const proposedCredit = getServerEntryCreditPortion({
            paymentType: entryData.paymentType,
            payments: rawPayments,
            grandTotal: effectiveBillGrand,
            subTotal: totalSub,
            quantity: firstItem.quantity,
            pricePerUnit: firstItem.pricePerUnit,
          });
          await assertServerCustomerCreditLimit(client, {
            partnerName: entryData.partner,
            proposedCreditAmount: proposedCredit,
            allEntries: entries,
          });
        }
      }
      let derivedPaidAmount = (entryData as any).paidAmount;
      let derivedIsPaid = (entryData as any).isPaid;
      if (isSalesBilling && rawPayments.length > 0 && derivedPaidAmount === undefined) {
        const nonCreditPaid = rawPayments
          .filter((p) => String(p.method || "").toLowerCase() !== "credit")
          .reduce((sum, p) => sum + Number(p.amount || 0), 0);
        const creditPart = rawPayments
          .filter((p) => String(p.method || "").toLowerCase() === "credit")
          .reduce((sum, p) => sum + Number(p.amount || 0), 0);
        derivedPaidAmount = Math.round((nonCreditPaid + Number.EPSILON) * 100) / 100;
        derivedIsPaid = creditPart <= 0.01 && (totalGrand <= 0 || derivedPaidAmount >= totalGrand - 0.05);
      }

      const nowIso = (entryData as any).createdAt || (entryData as any).postedAt || new Date().toISOString();
      const nowParsed = Date.parse(nowIso);
      const postedAtMs = Number.isFinite(nowParsed) ? nowParsed : Date.now();
      const resolvedDeliveryStatus =
        (entryData as any).deliveryStatus ||
        (matchedPriorDeliveredDn ? "delivered" : "not_delivered");
      const holdExpiresAtIso =
        isSalesBilling && !isAutoGenerated && resolvedDeliveryStatus !== "delivered"
          ? ((entryData as any).holdExpiresAt ||
            new Date(postedAtMs + SERVER_SALES_BILL_HOLD_DURATION_MS).toISOString())
          : (entryData as any).holdExpiresAt;

      const newEntry: StockEntry = {
        ...entryData,
        id: (entryData as any).id || "e_" + Math.random().toString(36).substring(2, 9),
        productId: firstItem.productId,
        godown: firstItem.godown,
        type: entryData.type,
        quantity: firstItem.quantity,
        pricePerUnit: firstItem.pricePerUnit,
        expiryDate: firstItem.expiryDate,
        date: entryData.date,
        dueDate: entryData.dueDate,
        partner: entryData.partner,
        note: entryData.note || "",
        subType: entryData.subType,
        paymentType: entryData.paymentType || "cash",
        partnerAddress: entryData.partnerAddress || "",
        partnerPhone: entryData.partnerPhone || "",
        partnerGST: entryData.partnerGST || "",
        gstPercent: firstItem.gstPercent,
        subTotal: totalSub,
        grandTotal: totalGrand,
        invoiceNo: (entryData as any).invoiceNo || invoiceNo,
        items,
        payments: (entryData as any).payments,
        ...(derivedPaidAmount !== undefined ? { paidAmount: derivedPaidAmount } : {}),
        ...(derivedIsPaid !== undefined ? { isPaid: derivedIsPaid } : {}),
        deliveryStatus: resolvedDeliveryStatus,
        godownDeliveryStatus: (entryData as any).godownDeliveryStatus || {},
        productDeliveryStatus: (entryData as any).productDeliveryStatus || {},
        billedInvoiceNo: (entryData as any).billedInvoiceNo,
        isBilled: (entryData as any).isBilled,
        createdAt: nowIso,
        ...(holdExpiresAtIso ? { holdExpiresAt: holdExpiresAtIso } : {}),
      } as any;

      await insertEntryRow(client, newEntry);

      // Atomically sync cached product godown_stocks & total stock for Inward Costing stock additions
      if (subTypeLower === "costing_inward" && items.length > 0) {
        const allEntriesAfter = [...entries, newEntry];
        const affectedIds = Array.from(
          new Set(items.map((it) => String(it?.productId || "").trim()).filter(Boolean))
        );
        const affectedProducts = products.filter((p) => affectedIds.includes(p.id));
        if (affectedProducts.length > 0) {
          const beforeIdx = buildStockIndexFromEntries(entries, affectedProducts);
          const afterIdx = buildStockIndexFromEntries(allEntriesAfter, affectedProducts);
          const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;
          const stockUpdates: Array<{ id: string; godownStocks: Record<string, number>; stock: number }> = [];
          for (const prod of affectedProducts) {
            const nextG: Record<string, number> =
              prod.godownStocks && typeof prod.godownStocks === "object" ? { ...prod.godownStocks } : {};
            const bMap = beforeIdx.byProductGodown.get(prod.id);
            const aMap = afterIdx.byProductGodown.get(prod.id);
            const touchedGodowns = new Set<string>([
              ...(bMap ? Array.from(bMap.keys()) : []),
              ...(aMap ? Array.from(aMap.keys()) : []),
            ]);
            for (const g of touchedGodowns) {
              const diff = round4((aMap?.get(g) || 0) - (bMap?.get(g) || 0));
              if (Math.abs(diff) > 1e-6) {
                nextG[g] = Math.max(0, round4(Number(nextG[g] || 0) + diff));
              }
            }
            const totalStock = round4(Object.values(nextG).reduce((s, v) => s + Number(v || 0), 0));
            stockUpdates.push({ id: prod.id, godownStocks: nextG, stock: totalStock });
          }
          await batchUpdateProductStocks(client, stockUpdates);
        }
      }

      // If this outbound bill converted a pulled quotation, mark that quotation as billed so its held stock is finalized
      const refQtnId = String((entryData as any).pulledQuotationId || "").trim().toLowerCase();
      const refQtnNo = String((entryData as any).quotationNo || "").trim().toLowerCase();
      if (entryData.type === "out" && subTypeLower !== "quotation" && !isAutoGenerated && (refQtnId || refQtnNo)) {
        const matchedQtn = entries.find((e) => {
          if (!isServerQuotationEntry(e)) return false;
          const eId = String(e.id || "").trim().toLowerCase();
          const eInv = String(e.invoiceNo || "").trim().toLowerCase();
          const eShort = `qtn-${eId.slice(0, 6)}`;
          return (
            (Boolean(refQtnId) && (eId === refQtnId || eInv === refQtnId || eShort === refQtnId)) ||
            (Boolean(refQtnNo) && (eId === refQtnNo || eInv === refQtnNo || eShort === refQtnNo))
          );
        });
        if (matchedQtn) {
          const nextExtra = {
            ...pickExtra(matchedQtn as any, ENTRY_KNOWN_KEYS),
            quotationStatus: "billed",
          };
          await client.query(
            `UPDATE stock_entries SET is_billed = TRUE, billed_invoice_no = $2, extra = $3 WHERE id = $1`,
            [matchedQtn.id, newEntry.invoiceNo, JSON.stringify(nextExtra)]
          );
        }
      }

      // If this inbound Purchase Bill converted a pulled GRN (or PO), atomically mark the source GRN/PO as billed in PostgreSQL
      const isInboundPurchaseBill =
        entryData.type === "in" &&
        !isAutoGenerated &&
        (subTypeLower === "billing" || subTypeLower === "purchase" || !subTypeLower);
      const isInboundGrn =
        entryData.type === "in" &&
        !isAutoGenerated &&
        (subTypeLower === "grn" || subTypeLower === "purchase-grn" || subTypeLower === "purchase_grn");

      const normDocRef = (raw: unknown) => String(raw || "").replace(/^#+/, "").trim().toLowerCase();
      const stripPrefix = (ref: string) => ref.replace(/^(?:grn|bill|pur|inv|po)-?/, "").trim();

      if (isInboundPurchaseBill) {
        const grnRefTargets = new Set<string>();
        const addGrnTarget = (raw: unknown) => {
          const n = normDocRef(raw);
          if (!n) return;
          grnRefTargets.add(n);
          const s = stripPrefix(n);
          if (s && s.length >= 4) grnRefTargets.add(s);
        };
        addGrnTarget((entryData as any).pulledGrnId);
        addGrnTarget((entryData as any).grnNo);
        const noteGrnMatches = String(entryData.note || "").match(
          /(?:Goods Receipt Note|Goods Receive Note|GRN)\s*#?([A-Za-z0-9_\/\-\.]+)/gi
        );
        if (noteGrnMatches) {
          for (const m of noteGrnMatches) {
            addGrnTarget(m.replace(/^(?:Goods Receipt Note|Goods Receive Note|GRN)\s*#?/i, ""));
          }
        }

        if (grnRefTargets.size > 0) {
          const matchedGrns = entries.filter((e) => {
            if (!e || e.id === newEntry.id || e.type !== "in") return false;
            const eSub = String(e.subType || "").toLowerCase();
            const eInvRaw = String(e.invoiceNo || "").trim().toUpperCase();
            const eIsGrn =
              eSub === "grn" || eSub === "purchase-grn" || eSub === "purchase_grn" || eInvRaw.startsWith("GRN");
            if (!eIsGrn) return false;
            const eId = normDocRef(e.id);
            const eInv = normDocRef(e.invoiceNo);
            const eClean = stripPrefix(eInv);
            const eShort = eId ? `grn-${eId.slice(0, 6)}` : "";
            return (
              (Boolean(eId) && grnRefTargets.has(eId)) ||
              (Boolean(eInv) && grnRefTargets.has(eInv)) ||
              (Boolean(eClean) && grnRefTargets.has(eClean)) ||
              (Boolean(eShort) && grnRefTargets.has(eShort))
            );
          });

          for (const grn of matchedGrns) {
            await client.query(
              `UPDATE stock_entries SET is_billed = TRUE, billed_invoice_no = $2 WHERE id = $1`,
              [grn.id, newEntry.invoiceNo]
            );
          }
        }
      }

      if (isInboundPurchaseBill || isInboundGrn) {
        const poRefTargets = new Set<string>();
        const addPoTarget = (raw: unknown) => {
          const n = normDocRef(raw);
          if (!n) return;
          poRefTargets.add(n);
          const s = stripPrefix(n);
          if (s && s.length >= 4) poRefTargets.add(s);
        };
        addPoTarget((entryData as any).pulledPoId);
        addPoTarget((entryData as any).poNo);
        const notePoMatches = String(entryData.note || "").match(/(?:Purchase Order|PO)\s*#?([A-Za-z0-9_\/\-\.]+)/gi);
        if (notePoMatches) {
          for (const m of notePoMatches) {
            addPoTarget(m.replace(/^(?:Purchase Order|PO)\s*#?/i, ""));
          }
        }

        if (poRefTargets.size > 0) {
          const matchedPos = entries.filter((e) => {
            if (!e || e.id === newEntry.id || e.type !== "in") return false;
            const eSub = String(e.subType || "").toLowerCase();
            const eInvRaw = String(e.invoiceNo || "").trim().toUpperCase();
            const eIsPo = eSub === "purchase_order" || eInvRaw.startsWith("PO");
            if (!eIsPo) return false;
            const eId = normDocRef(e.id);
            const eInv = normDocRef(e.invoiceNo);
            const eClean = stripPrefix(eInv);
            const eShort = eId ? `po-${eId.slice(0, 6)}` : "";
            return (
              (Boolean(eId) && poRefTargets.has(eId)) ||
              (Boolean(eInv) && poRefTargets.has(eInv)) ||
              (Boolean(eClean) && poRefTargets.has(eClean)) ||
              (Boolean(eShort) && poRefTargets.has(eShort))
            );
          });

          for (const po of matchedPos) {
            const nextExtra = {
              ...pickExtra(po as any, ENTRY_KNOWN_KEYS),
              isFulfilled: true,
              fulfilledInGRN: newEntry.invoiceNo,
            };
            await client.query(
              `UPDATE stock_entries SET is_billed = TRUE, billed_invoice_no = $2, extra = $3 WHERE id = $1`,
              [po.id, newEntry.invoiceNo, JSON.stringify(nextExtra)]
            );
          }
        }
      }

      return newEntry;
  }

  static async getStock(productId: string, godown?: Godown): Promise<number> {
    const entries = await this.getEntries();
    return computeStockFromEntries(entries, productId, godown);
  }

  static async getAnalytics() {
    const [products, entries, godowns] = await Promise.all([
      this.getProducts(),
      this.getEntries(),
      this.getGodowns(),
    ]);
    let totalRevenue = 0;
    let totalCost = 0;

    const productPL: Record<string, { revenue: number; cost: number; profit: number; sold: number; stock: number }> = {};
    for (const p of products) {
      productPL[p.id] = { revenue: 0, cost: 0, profit: 0, sold: 0, stock: 0 };
    }

    for (const e of entries) {
      if (e.subType === "quotation" || e.subType === "purchase_order") continue;

      const processItem = (prodId: string, qty: number, rate: number) => {
        const item = productPL[prodId];
        if (!item) return;
        const val = qty * rate;
        if (e.type === "in") {
          item.cost += val;
          totalCost += val;
        } else {
          item.revenue += val;
          totalRevenue += val;
          item.sold += qty;
        }
      };

      if (e.items && e.items.length > 0) {
        for (const item of e.items) {
          processItem(item.productId, item.quantity, item.pricePerUnit);
        }
      } else if (e.productId) {
        processItem(e.productId, e.quantity || 0, e.pricePerUnit || 0);
      }
    }

    const stockIndex = buildStockIndexFromEntries(entries, products);
    for (const p of products) {
      const item = productPL[p.id];
      if (item) {
        item.stock = stockIndex.totalByProduct.get(p.id) || 0;
        item.profit = item.revenue - item.cost;
      }
    }

    const godownStats = godowns.map((g) => {
      const stat = stockIndex.godownTotals.get(g);
      const totalIn = stat ? stat.totalIn : 0;
      const totalOut = stat ? stat.totalOut : 0;
      return {
        godown: g,
        totalIn,
        totalOut,
        current: totalIn - totalOut,
        uniqueProducts: stat ? stat.uniqueProductIds.size : 0,
      };
    });

    return {
      revenue: totalRevenue,
      cost: totalCost,
      profit: totalRevenue - totalCost,
      productPL,
      godownStats,
    };
  }

  static async getGodowns(): Promise<string[]> {
    const COMPANY_DEFAULT_GODOWNS: Record<string, string[]> = {
      city_sales: ["CGD", "CGP", "CGU", "CSD", "CSU"],
      fb_evening: ["1", "2", "3", "4"],
      fb_fihara: ["1", "2", "3"],
      annlee: ["1", "2", "3", "4"],
    };

    const [masterG, entryG, itemG, spoilG, prodG] = await Promise.all([
      pool.query(`SELECT code AS godown FROM godowns WHERE code <> '' ORDER BY seq_order ASC`).catch(() => ({ rows: [] })),
      pool.query(`SELECT DISTINCT godown FROM stock_entries WHERE godown <> ''`),
      pool.query(`SELECT DISTINCT godown FROM invoice_items WHERE godown <> ''`),
      pool.query(`SELECT DISTINCT godown FROM spoilages WHERE godown <> ''`),
      pool.query(`SELECT DISTINCT jsonb_object_keys(godown_stocks) AS godown FROM products WHERE jsonb_typeof(godown_stocks) = 'object'`),
    ]);

    const set = new Set<string>();
    for (const res of [masterG, entryG, itemG, spoilG, prodG]) {
      for (const r of res.rows) {
        if (r.godown) set.add(r.godown);
      }
    }

    const activeCompany = getActiveCompanyId();
    for (const g of COMPANY_DEFAULT_GODOWNS[activeCompany] || COMPANY_DEFAULT_GODOWNS.city_sales) {
      set.add(g);
    }

    return Array.from(set);
  }

  // VOUCHERS
  static async getVouchers(): Promise<Voucher[]> {
    const { rows } = await pool.query(`SELECT * FROM vouchers ORDER BY seq_order ASC`);
    return rows.map(rowToVoucher);
  }

  static async addVoucher(voucherData: Omit<Voucher, "id" | "voucherNo"> & { voucherNo?: string }): Promise<Voucher> {
    return withTransaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(7302)`);

      const prefixMap: Record<VoucherType, string> = {
        payment: "PAY",
        receipt: "REC",
        contra: "CNT",
        usd_contra: "UCN",
        journal: "JRN",
      };

      const dateStr = (voucherData.date || new Date().toISOString().split("T")[0]).replace(/-/g, "").slice(2, 8);
      const { rows } = await client.query(`SELECT COUNT(*)::int AS cnt FROM vouchers WHERE type = $1`, [voucherData.type]);
      const count = rows[0].cnt + 1;
      const generatedNo = `${prefixMap[voucherData.type] || "VCH"}-${dateStr}-${String(count).padStart(4, "0")}`;

      const newVoucher: Voucher = {
        id: "v_" + Math.random().toString(36).substring(2, 9),
        voucherNo: voucherData.voucherNo || generatedNo,
        ...voucherData,
      };

      await client.query(
        `INSERT INTO vouchers (id, voucher_no, type, date, debit_account, credit_account, amount, mode, reference_no, narration, extra)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          newVoucher.id,
          newVoucher.voucherNo,
          newVoucher.type,
          newVoucher.date,
          newVoucher.debitAccount,
          newVoucher.creditAccount,
          Number(newVoucher.amount || 0),
          newVoucher.mode || "cash",
          newVoucher.referenceNo || "",
          newVoucher.narration || "",
          JSON.stringify(pickExtra(newVoucher as any, VOUCHER_KNOWN_KEYS)),
        ]
      );

      return newVoucher;
    });
  }

  static async deleteVoucher(id: string): Promise<boolean> {
    const res = await pool.query(`DELETE FROM vouchers WHERE id = $1`, [id]);
    return (res.rowCount ?? 0) > 0;
  }

  // SPOILAGE RECORDS
  static async getSpoilages(): Promise<SpoilageRecord[]> {
    const { rows } = await pool.query(`SELECT * FROM spoilages ORDER BY seq_order ASC`);
    return rows.map(rowToSpoilage);
  }

  static async addSpoilage(spoilageData: Omit<SpoilageRecord, "id" | "spoilageNo"> & { spoilageNo?: string }): Promise<SpoilageRecord> {
    return withTransaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(7303)`);

      const { rows } = await client.query(`SELECT spoilage_no FROM spoilages`);
      const generatedNo = computeNextSequentialDocNo(
        rows.map((r: any) => r.spoilage_no),
        "SPL"
      );

      const newRecord: SpoilageRecord = {
        id: "spl_" + Math.random().toString(36).substring(2, 9),
        spoilageNo: spoilageData.spoilageNo || generatedNo,
        ...spoilageData,
      };

      await client.query(
        `INSERT INTO spoilages (
          id, spoilage_no, product_id, product_name, godown, quantity, unit,
          unit_cost, total_loss, date, reason, logged_by, notes, extra
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          newRecord.id,
          newRecord.spoilageNo,
          newRecord.productId || "",
          newRecord.productName,
          newRecord.godown,
          Number(newRecord.quantity || 0),
          newRecord.unit || "kg",
          Number(newRecord.unitCost || 0),
          Number(newRecord.totalLoss || 0),
          newRecord.date,
          newRecord.reason || "",
          newRecord.loggedBy || "",
          newRecord.notes || "",
          JSON.stringify(pickExtra(newRecord as any, SPOILAGE_KNOWN_KEYS)),
        ]
      );

      const prodRes = await client.query(
        `SELECT * FROM products WHERE id = $1 OR LOWER(TRIM(name)) = $2 LIMIT 1`,
        [spoilageData.productId, spoilageData.productName.toLowerCase().trim()]
      );
      if (prodRes.rows.length > 0) {
        const prod = rowToProduct(prodRes.rows[0]) as any;
        const godownStocks: Record<string, number> = { ...(prod.godownStocks || {}) };
        const currentGdnStock = Number(godownStocks[spoilageData.godown] || 0);
        godownStocks[spoilageData.godown] = Math.max(0, currentGdnStock - spoilageData.quantity);
        const totalStock = Object.values(godownStocks).reduce((s, v) => s + Number(v || 0), 0);

        await client.query(
          `UPDATE products SET godown_stocks = $2, stock = $3 WHERE id = $1`,
          [prod.id, JSON.stringify(godownStocks), totalStock]
        );
      }

      return newRecord;
    });
  }

  // USERS / EMPLOYEES
  static async getUsers(): Promise<EmployeeUser[]> {
    const { rows } = await pool.query(`SELECT * FROM users ORDER BY seq_order ASC`);
    return rows.map(rowToUser);
  }

  static async addUser(userData: Partial<EmployeeUser> & Record<string, any>): Promise<EmployeeUser> {
    const name = String(userData.employeeName || "").trim();
    if (!name) throw new Error("Employee Name is required.");

    const existingCountRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM users`);
    const nextIdx = (existingCountRes.rows[0]?.cnt || 0) + 1;
    const basicSalary = Number(userData.basicSalary || 0);
    const allowances = Number(userData.allowances || 0);
    const overtime = Number(userData.overtime || 0);
    const totalSalary = basicSalary + allowances + overtime;

    const newUser: any = {
      ...userData,
      id: userData.id && String(userData.id).trim() ? String(userData.id).trim() : "usr_" + Date.now() + "_" + Math.random().toString(36).substring(2, 6),
      employeeId: String(userData.employeeId || "").trim() || `EMP-${String(nextIdx).padStart(3, "0")}`,
      employeeName: name,
      username: String(userData.username || "").trim().toLowerCase() || name.toLowerCase().replace(/\s+/g, ""),
      password: String(userData.password || "").trim() || "123",
      role: String(userData.role || "Staff").trim() || "Staff",
      responsibility: String(userData.responsibility || "").trim(),
      basicSalary,
      allowances,
      overtime,
      totalSalary,
    };

    await pool.query(
      `INSERT INTO users (
        id, employee_id, employee_name, username, password, role, responsibility,
        basic_salary, allowances, overtime, total_salary, extra
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT (id) DO UPDATE SET
        employee_id = EXCLUDED.employee_id,
        employee_name = EXCLUDED.employee_name,
        username = EXCLUDED.username,
        password = EXCLUDED.password,
        role = EXCLUDED.role,
        responsibility = EXCLUDED.responsibility,
        basic_salary = EXCLUDED.basic_salary,
        allowances = EXCLUDED.allowances,
        overtime = EXCLUDED.overtime,
        total_salary = EXCLUDED.total_salary,
        extra = EXCLUDED.extra`,
      [
        newUser.id,
        newUser.employeeId,
        newUser.employeeName,
        newUser.username,
        newUser.password,
        newUser.role,
        newUser.responsibility,
        basicSalary,
        allowances,
        overtime,
        totalSalary,
        JSON.stringify(pickExtra(newUser, USER_KNOWN_KEYS)),
      ]
    );
    return newUser;
  }

  static async updateUser(id: string, userData: Partial<EmployeeUser> & Record<string, any>): Promise<EmployeeUser> {
    const { rows } = await pool.query(`SELECT * FROM users WHERE id = $1`, [id]);
    if (rows.length === 0) {
      return this.addUser({ ...userData, id });
    }
    const current = rowToUser(rows[0]);
    const merged: any = { ...current, ...userData, id: current.id };
    const basicSalary = Number(merged.basicSalary || 0);
    const allowances = Number(merged.allowances || 0);
    const overtime = Number(merged.overtime || 0);
    merged.basicSalary = basicSalary;
    merged.allowances = allowances;
    merged.overtime = overtime;
    merged.totalSalary = basicSalary + allowances + overtime;

    await pool.query(
      `UPDATE users SET
        employee_id = $2, employee_name = $3, username = $4, password = $5,
        role = $6, responsibility = $7, basic_salary = $8, allowances = $9,
        overtime = $10, total_salary = $11, extra = $12
       WHERE id = $1`,
      [
        current.id,
        merged.employeeId || "",
        merged.employeeName || current.employeeName,
        merged.username || "",
        merged.password || "123",
        merged.role || "Staff",
        merged.responsibility || "",
        basicSalary,
        allowances,
        overtime,
        merged.totalSalary,
        JSON.stringify(pickExtra(merged, USER_KNOWN_KEYS)),
      ]
    );
    return merged;
  }

  static async deleteUser(id: string): Promise<boolean> {
    await pool.query(`DELETE FROM users WHERE id = $1`, [id]);
    return true;
  }

  static async clearHistory(): Promise<void> {
    await withTransaction(async (client) => {
      await client.query(`DELETE FROM stock_entries`);
      await client.query(`DELETE FROM vouchers`);
      await client.query(`DELETE FROM spoilages`);
    });
  }

  /**
   * Synchronizes physical closing stock quantities into a specific godown's live
   * inventory (`products.godown_stocks` + non-financial `physical_adjustment`
   * reconciliation entry in `stock_entries`) inside the caller's DB transaction.
   */
  static async syncPhysicalStockItemsToGodown(
    client: pg.PoolClient,
    params: {
      date: string;
      godownId: string;
      items: Array<{
        productId: string;
        productName?: string;
        unit?: string;
        physicalClosing: number;
        pricePerUnit?: number;
        expiryDate?: string;
        expiryDates?: string[];
      }>;
      onlyWhenChanged?: boolean;
    }
  ): Promise<Array<{ productId: string; godown: string; stock: number; godownStocks: Record<string, number> }>> {
    const normalizeGodownKey = (raw?: string | null): string =>
      String(raw ?? "").trim().replace(/^Godown\s+/i, "").trim().toUpperCase();

    const targetGodown = normalizeGodownKey(params.godownId);
    if (!targetGodown || targetGodown === "ALL") return [];

    const validItems = (params.items || []).filter(
      (it) => it && it.productId && Number.isFinite(Number(it.physicalClosing))
    );
    if (validItems.length === 0) return [];

    await client.query(`SELECT pg_advisory_xact_lock(7301)`);

    const round4 = (n: number) => Math.round(n * 10000) / 10000;
    const makeAdjId = (productId: string) => `phys_adj_${params.date}_${targetGodown}_${productId}`;

    // Read current state sequentially on the transaction client to detect changed items accurately (skipping unused entry_payments)
    const prodRowsRes = await client.query(`SELECT * FROM products WHERE id = ANY($1::text[])`, [
      validItems.map((i) => i.productId),
    ]);
    const beforeEntries = await fetchEntriesWithChildren(client, { includePayments: false });
    const prodById = new Map<string, Product>();
    for (const r of prodRowsRes.rows) {
      const p = rowToProduct(r);
      prodById.set(p.id, p);
    }

    const beforeIndex = buildStockIndexFromEntries(beforeEntries, prodById);
    const itemsToProcess = validItems.filter((it) => {
      if (!prodById.has(it.productId)) return false;
      if (!params.onlyWhenChanged) return true;
      const prod: any = prodById.get(it.productId)!;
      const existingG: Record<string, number> =
        prod.godownStocks && typeof prod.godownStocks === "object" ? prod.godownStocks : {};
      const prodGMap = beforeIndex.byProductGodown.get(it.productId);
      let currentComputed = 0;
      if (prodGMap) {
        for (const [k, v] of prodGMap.entries()) {
          if (normalizeGodownKey(k) === targetGodown) currentComputed += Number(v || 0);
        }
      }
      let currentExisting = 0;
      for (const [k, v] of Object.entries(existingG)) {
        if (normalizeGodownKey(k) === targetGodown) currentExisting += Number(v || 0);
      }
      const currentEffective = currentComputed !== 0 ? currentComputed : currentExisting;
      const rawTarget =
        (it as any).targetGodownStock !== undefined && (it as any).targetGodownStock !== null
          ? Number((it as any).targetGodownStock)
          : Number(it.physicalClosing || 0);
      const targetQty = Math.max(0, round4(rawTarget));
      // Physical stock is strictly add-only (never reduces/deducts stock as outwards)
      return targetQty > currentEffective + 1e-6;
    });

    if (itemsToProcess.length === 0) return [];

    // Remove prior same-day physical reconciliation adjustments for these (date, godown, product) tuples
    const adjIdsToClear = itemsToProcess.map((it) => makeAdjId(it.productId));
    await client.query(`DELETE FROM stock_entries WHERE id = ANY($1::text[])`, [adjIdsToClear]);

    // Recompute entries index without those replaced same-day adjustment rows (O(E) via Set)
    const adjIdsSet = new Set(adjIdsToClear);
    const cleanedEntries = beforeEntries.filter((e) => !adjIdsSet.has(e.id));
    const stockIndex = buildStockIndexFromEntries(cleanedEntries, prodById);

    const updatedProducts: Array<{ productId: string; godown: string; stock: number; godownStocks: Record<string, number> }> = [];
    const adjEntriesToInsert: StockEntry[] = [];
    const productUpdatesToBatch: Array<{ id: string; godownStocks: Record<string, number>; stock: number }> = [];

    for (const item of itemsToProcess) {
      const prod: any = prodById.get(item.productId);
      if (!prod) continue;

      const rawTarget =
        (item as any).targetGodownStock !== undefined && (item as any).targetGodownStock !== null
          ? Number((item as any).targetGodownStock)
          : Number(item.physicalClosing || 0);
      const targetQty = Math.max(0, round4(rawTarget));
      const prodGMap = stockIndex.byProductGodown.get(item.productId);
      let entriesNetForGodown = 0;
      if (prodGMap) {
        for (const [k, v] of prodGMap.entries()) {
          if (normalizeGodownKey(k) === targetGodown) entriesNetForGodown += Number(v || 0);
        }
      }

      const delta = round4(targetQty - entriesNetForGodown);
      const effectiveTargetQty = delta > 1e-6 ? targetQty : Math.max(0, round4(entriesNetForGodown));
      const rawExpiries = [
        ...(Array.isArray(item.expiryDates) ? item.expiryDates : []),
        ...(item.expiryDate ? [item.expiryDate] : []),
      ]
        .map((d) => String(d || "").trim())
        .filter(Boolean);
      const validExpiries = Array.from(new Set(rawExpiries)).sort();
      const primaryExpiry = validExpiries[0] || undefined;

      // Physical stock is ONLY for adding stock (type: "in"), NEVER for outward deductions ("out")
      if (delta > 1e-6) {
        const adjId = makeAdjId(item.productId);
        const unitCost = Number(item.pricePerUnit ?? prod.buyPrice ?? 0);
        const adjEntry: StockEntry = {
          id: adjId,
          productId: item.productId,
          godown: targetGodown,
          type: "in",
          quantity: delta,
          pricePerUnit: unitCost,
          date: params.date,
          expiryDate: primaryExpiry,
          partner: "Physical Stock Reconciliation",
          note: `Physical stock count (${targetGodown}: ${effectiveTargetQty} ${item.unit || prod.unit || ""}${
            validExpiries.length > 0 ? ` | Exp: ${validExpiries.join(", ")}` : ""
          })`,
          subType: "physical_adjustment",
          paymentType: "cash",
          partnerAddress: "",
          partnerPhone: "",
          partnerGST: "",
          gstPercent: 0,
          subTotal: 0,
          grandTotal: 0,
          invoiceNo: `PHY-${params.date.replace(/-/g, "").slice(2)}-${targetGodown}`,
          deliveryStatus: "delivered",
          godownDeliveryStatus: { [targetGodown]: "delivered" },
          productDeliveryStatus: {},
          items: [
            {
              productId: item.productId,
              godown: targetGodown,
              quantity: delta,
              pricePerUnit: unitCost,
              gstPercent: 0,
              subTotal: 0,
              grandTotal: 0,
              expiryDate: primaryExpiry,
              buyPrice: unitCost,
              deliveryStatus: "delivered",
              ...(validExpiries.length > 0 ? { expiryDates: validExpiries } : {}),
            } as any,
          ],
          ...(validExpiries.length > 0 ? { expiryDates: validExpiries } : {}),
        };
        adjEntriesToInsert.push(adjEntry);
      }

      // Compute updated products.godown_stocks and products.stock
      const nextGodownStocks: Record<string, number> = {};
      const existingG: Record<string, number> =
        prod.godownStocks && typeof prod.godownStocks === "object" ? prod.godownStocks : {};
      for (const [k, v] of Object.entries(existingG)) {
        if (normalizeGodownKey(k) === targetGodown) continue;
        nextGodownStocks[k] = Number(v || 0);
      }
      if (prodGMap) {
        for (const [k, v] of prodGMap.entries()) {
          if (normalizeGodownKey(k) === targetGodown) continue;
          if (Number(v || 0) !== 0) {
            nextGodownStocks[k] = Number(v || 0);
          }
        }
      }
      nextGodownStocks[targetGodown] = effectiveTargetQty;
      const totalStock = round4(
        Object.values(nextGodownStocks).reduce((sum, val) => sum + Number(val || 0), 0)
      );

      productUpdatesToBatch.push({
        id: prod.id,
        godownStocks: nextGodownStocks,
        stock: totalStock,
      });

      updatedProducts.push({
        productId: prod.id,
        godown: targetGodown,
        stock: totalStock,
        godownStocks: nextGodownStocks,
      });
    }

    // Batch-write all adjustment entries, items, and product stock updates (3 queries instead of 3N)
    if (adjEntriesToInsert.length > 0) {
      await batchInsertEntryRows(client, adjEntriesToInsert);
    }
    await batchUpdateProductStocks(client, productUpdatesToBatch);

    return updatedProducts;
  }

  /**
   * Applies delta edits from Physical Stock History (quantity increases, decreases,
   * item removals, additions, or expiry date updates on an already-posted closing record)
   * atomically into `stock_entries` (`physical_adjustment`) and `products.godown_stocks` / `products.stock`.
   * Never creates fake outward ("out") physical adjustments: if a date's physical_adjustment
   * drops to <= 0, the adjustment row is cleanly removed.
   */
  static async applyPhysicalStockHistoryEdits(
    client: pg.PoolClient,
    params: {
      date: string;
      godownId: string;
      changes: Array<{
        productId: string;
        productName?: string;
        unit?: string;
        qtyDelta: number;
        pricePerUnit?: number;
        expiryDate?: string;
        expiryDates?: string[];
        hasExpiryChange?: boolean;
      }>;
    }
  ): Promise<Array<{ productId: string; godown: string; stock: number; godownStocks: Record<string, number> }>> {
    const normalizeGodownKey = (raw?: string | null): string =>
      String(raw ?? "").trim().replace(/^Godown\s+/i, "").trim().toUpperCase();

    const targetGodown = normalizeGodownKey(params.godownId);
    if (!targetGodown || targetGodown === "ALL") return [];

    const actionable = (params.changes || []).filter(
      (c) =>
        c &&
        c.productId &&
        ((Number.isFinite(Number(c.qtyDelta)) && Math.abs(Number(c.qtyDelta)) > 1e-6) ||
          Boolean(c.hasExpiryChange))
    );
    if (actionable.length === 0) return [];

    await client.query(`SELECT pg_advisory_xact_lock(7301)`);

    const round4 = (n: number) => Math.round(n * 10000) / 10000;
    const makeAdjId = (productId: string) => `phys_adj_${params.date}_${targetGodown}_${productId}`;

    const prodIds = Array.from(new Set(actionable.map((c) => c.productId)));
    const prodRowsRes = await client.query(`SELECT * FROM products WHERE id = ANY($1::text[])`, [prodIds]);
    const beforeEntries = await fetchEntriesWithChildren(client);
    const prodById = new Map<string, Product>();
    for (const r of prodRowsRes.rows) {
      const p = rowToProduct(r);
      prodById.set(p.id, p);
    }

    const beforeIndex = buildStockIndexFromEntries(beforeEntries, prodById);
    const entryById = new Map<string, StockEntry>();
    for (const e of beforeEntries) {
      entryById.set(e.id, e);
    }

    const updatedProducts: Array<{ productId: string; godown: string; stock: number; godownStocks: Record<string, number> }> = [];

    for (const change of actionable) {
      const prod: any = prodById.get(change.productId);
      if (!prod) continue;

      const adjId = makeAdjId(change.productId);
      const existingAdj = entryById.get(adjId);
      let existingAdjQty = 0;
      let existingExpiries: string[] = [];

      if (existingAdj) {
        const coeff = existingAdj.type === "out" ? -1 : 1;
        if (Array.isArray(existingAdj.items) && existingAdj.items.length > 0) {
          for (const it of existingAdj.items as any[]) {
            existingAdjQty += (Number(it.quantity) || 0) * coeff;
            if (it.expiryDate) existingExpiries.push(String(it.expiryDate));
            if (Array.isArray(it.expiryDates)) {
              existingExpiries.push(...it.expiryDates.map((d: any) => String(d || "")));
            }
          }
        } else {
          existingAdjQty = (Number(existingAdj.quantity) || 0) * coeff;
        }
        if (existingAdj.expiryDate) existingExpiries.push(String(existingAdj.expiryDate));
        if (Array.isArray((existingAdj as any).expiryDates)) {
          existingExpiries.push(...((existingAdj as any).expiryDates as any[]).map((d) => String(d || "")));
        }
      }
      existingAdjQty = Math.max(0, round4(existingAdjQty));

      const qtyDelta = Number.isFinite(Number(change.qtyDelta)) ? round4(Number(change.qtyDelta)) : 0;
      const effectiveNewAdjQty = Math.max(0, round4(existingAdjQty + qtyDelta));
      const appliedDelta = round4(effectiveNewAdjQty - existingAdjQty);

      // Compute current effective godown stock (prefer ledger index when present, fallback to products.godown_stocks)
      const prodGMap = beforeIndex.byProductGodown.get(change.productId);
      let beforeEntriesNet = 0;
      if (prodGMap) {
        for (const [k, v] of prodGMap.entries()) {
          if (normalizeGodownKey(k) === targetGodown) beforeEntriesNet += Number(v || 0);
        }
      }
      const existingG: Record<string, number> =
        prod.godownStocks && typeof prod.godownStocks === "object" ? prod.godownStocks : {};
      let existingGodownQty = 0;
      for (const [k, v] of Object.entries(existingG)) {
        if (normalizeGodownKey(k) === targetGodown) existingGodownQty += Number(v || 0);
      }

      const baseGodownQty = beforeEntriesNet !== 0 ? beforeEntriesNet : existingGodownQty;
      const nextGodownQty = Math.max(0, round4(baseGodownQty + appliedDelta));

      // Remove existing same-day physical_adjustment row before inserting updated quantity (or leave removed if 0)
      if (existingAdj) {
        await client.query(`DELETE FROM stock_entries WHERE id = $1`, [adjId]);
      }

      const rawExpiries = change.hasExpiryChange
        ? [
            ...(Array.isArray(change.expiryDates) ? change.expiryDates : []),
            ...(change.expiryDate ? [change.expiryDate] : []),
          ]
        : [
            ...existingExpiries,
            ...(Array.isArray(change.expiryDates) ? change.expiryDates : []),
            ...(change.expiryDate ? [change.expiryDate] : []),
          ];
      const validExpiries = Array.from(
        new Set(rawExpiries.map((d) => String(d || "").trim()).filter(Boolean))
      ).sort();
      const primaryExpiry = validExpiries[0] || undefined;

      if (effectiveNewAdjQty > 1e-6) {
        const unitCost = Number(change.pricePerUnit ?? prod.buyPrice ?? 0);
        const adjEntry: StockEntry = {
          id: adjId,
          productId: change.productId,
          godown: targetGodown,
          type: "in",
          quantity: effectiveNewAdjQty,
          pricePerUnit: unitCost,
          date: params.date,
          expiryDate: primaryExpiry,
          partner: "Physical Stock Reconciliation",
          note: `Physical stock count (${targetGodown}: ${nextGodownQty} ${change.unit || prod.unit || ""}${
            validExpiries.length > 0 ? ` | Exp: ${validExpiries.join(", ")}` : ""
          })`,
          subType: "physical_adjustment",
          paymentType: "cash",
          partnerAddress: "",
          partnerPhone: "",
          partnerGST: "",
          gstPercent: 0,
          subTotal: 0,
          grandTotal: 0,
          invoiceNo: `PHY-${params.date.replace(/-/g, "").slice(2)}-${targetGodown}`,
          deliveryStatus: "delivered",
          godownDeliveryStatus: { [targetGodown]: "delivered" },
          productDeliveryStatus: {},
          items: [
            {
              productId: change.productId,
              godown: targetGodown,
              quantity: effectiveNewAdjQty,
              pricePerUnit: unitCost,
              gstPercent: 0,
              subTotal: 0,
              grandTotal: 0,
              expiryDate: primaryExpiry,
              buyPrice: unitCost,
              deliveryStatus: "delivered",
              ...(validExpiries.length > 0 ? { expiryDates: validExpiries } : {}),
            } as any,
          ],
          ...(validExpiries.length > 0 ? { expiryDates: validExpiries } : {}),
        };
        await insertEntryRow(client, adjEntry);
      }

      // Rebuild godown_stocks preserving other godowns and updating targetGodown
      const nextGodownStocks: Record<string, number> = {};
      for (const [k, v] of Object.entries(existingG)) {
        if (normalizeGodownKey(k) === targetGodown) continue;
        nextGodownStocks[k] = Number(v || 0);
      }
      if (prodGMap) {
        for (const [k, v] of prodGMap.entries()) {
          if (normalizeGodownKey(k) === targetGodown) continue;
          if (Number(v || 0) !== 0) {
            nextGodownStocks[k] = Number(v || 0);
          }
        }
      }
      nextGodownStocks[targetGodown] = nextGodownQty;
      const totalStock = round4(
        Object.values(nextGodownStocks).reduce((sum, val) => sum + Number(val || 0), 0)
      );

      await client.query(
        `UPDATE products SET godown_stocks = $2, stock = $3 WHERE id = $1`,
        [prod.id, JSON.stringify(nextGodownStocks), totalStock]
      );

      updatedProducts.push({
        productId: prod.id,
        godown: targetGodown,
        stock: totalStock,
        godownStocks: nextGodownStocks,
      });
    }

    return updatedProducts;
  }
}

