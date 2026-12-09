import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { ensureSchema, pool, withTransaction } from "./pg.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_FILE = path.join(__dirname, "data.json");

const PRODUCT_KNOWN_KEYS = new Set([
  "id",
  "name",
  "category",
  "unit",
  "packingType",
  "packingTypes",
  "packingPrices",
  "buyPrice",
  "sellPrice",
  "isPerishable",
  "expiryDays",
  "gstPercent",
  "godownStocks",
  "stock",
]);

const CUSTOMER_KNOWN_KEYS = new Set([
  "id",
  "name",
  "address",
  "phone",
  "gstNo",
  "email",
  "creditLimitDays",
  "creditLimitAmount",
]);

const SUPPLIER_KNOWN_KEYS = new Set([
  "id",
  "name",
  "address",
  "phone",
  "gstNo",
  "email",
]);

const ENTRY_KNOWN_KEYS = new Set([
  "id",
  "productId",
  "godown",
  "type",
  "quantity",
  "pricePerUnit",
  "date",
  "dueDate",
  "expiryDate",
  "partner",
  "note",
  "subType",
  "paymentType",
  "partnerAddress",
  "partnerPhone",
  "partnerGST",
  "gstPercent",
  "subTotal",
  "grandTotal",
  "invoiceNo",
  "deliveryStatus",
  "godownDeliveryStatus",
  "productDeliveryStatus",
  "billedInvoiceNo",
  "isBilled",
  "paidAmount",
  "isPaid",
  "items",
  "payments",
]);

const ITEM_KNOWN_KEYS = new Set([
  "productId",
  "godown",
  "quantity",
  "pricePerUnit",
  "gstPercent",
  "subTotal",
  "grandTotal",
  "expiryDate",
  "buyPrice",
  "deliveryStatus",
]);

const VOUCHER_KNOWN_KEYS = new Set([
  "id",
  "voucherNo",
  "type",
  "date",
  "debitAccount",
  "creditAccount",
  "amount",
  "mode",
  "referenceNo",
  "narration",
]);

const SPOILAGE_KNOWN_KEYS = new Set([
  "id",
  "spoilageNo",
  "productId",
  "productName",
  "godown",
  "quantity",
  "unit",
  "unitCost",
  "totalLoss",
  "date",
  "reason",
  "loggedBy",
  "notes",
]);

function pickExtra(obj: Record<string, any>, known: Set<string>): Record<string, any> {
  const extra: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!known.has(k) && v !== undefined) {
      extra[k] = v;
    }
  }
  return extra;
}

async function main() {
  if (!fs.existsSync(DATA_FILE)) {
    console.error("No backend/db/data.json found to migrate.");
    process.exit(1);
  }

  await ensureSchema();
  const raw = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));

  async function batchInsert(
    client: any,
    table: string,
    columns: string[],
    rows: any[][],
    suffix = "",
    chunkSize = 200
  ): Promise<any[]> {
    if (rows.length === 0) return [];
    const returned: any[] = [];
    const colsPerRow = columns.length;
    for (let start = 0; start < rows.length; start += chunkSize) {
      const chunk = rows.slice(start, start + chunkSize);
      const values: any[] = [];
      const placeholders = chunk.map((row, idx) => {
        const base = idx * colsPerRow;
        for (let c = 0; c < colsPerRow; c++) values.push(row[c]);
        return `(${Array.from({ length: colsPerRow }, (_, c) => `$${base + c + 1}`).join(",")})`;
      });
      const res = await client.query(
        `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${placeholders.join(", ")} ${suffix}`,
        values
      );
      if (res.rows?.length) returned.push(...res.rows);
    }
    return returned;
  }

  await withTransaction(async (client) => {
    const deletedRows = (raw.deletedProducts || []).map((id: any) => [String(id)]);
    await batchInsert(client, "deleted_products", ["identifier"], deletedRows, "ON CONFLICT (identifier) DO NOTHING");

    const productRows = (raw.products || [])
      .filter((p: any) => p && p.id && p.name)
      .map((p: any) => [
        p.id,
        p.name,
        p.category || "Other",
        p.unit || "kg",
        p.packingType || "",
        JSON.stringify(p.packingTypes || []),
        JSON.stringify(p.packingPrices || {}),
        Number(p.buyPrice || 0),
        Number(p.sellPrice || 0),
        Boolean(p.isPerishable),
        Number(p.expiryDays || 0),
        p.gstPercent !== undefined ? Number(p.gstPercent) : null,
        JSON.stringify(p.godownStocks || {}),
        p.stock !== undefined ? Number(p.stock) : null,
        JSON.stringify(pickExtra(p, PRODUCT_KNOWN_KEYS)),
      ]);
    await batchInsert(
      client,
      "products",
      [
        "id", "name", "category", "unit", "packing_type", "packing_types", "packing_prices",
        "buy_price", "sell_price", "is_perishable", "expiry_days", "gst_percent",
        "godown_stocks", "stock", "extra",
      ],
      productRows,
      "ON CONFLICT (id) DO NOTHING"
    );

    const customerRows = (raw.customers || [])
      .filter((c: any) => c && c.id && c.name)
      .map((c: any) => [
        c.id,
        c.name,
        c.address || "N/A",
        c.phone || "N/A",
        c.gstNo || "URP",
        c.email || "",
        Number(c.creditLimitDays || 0),
        Number(c.creditLimitAmount || 0),
        JSON.stringify(pickExtra(c, CUSTOMER_KNOWN_KEYS)),
      ]);
    await batchInsert(
      client,
      "customers",
      ["id", "name", "address", "phone", "gst_no", "email", "credit_limit_days", "credit_limit_amount", "extra"],
      customerRows,
      "ON CONFLICT (id) DO NOTHING"
    );

    const supplierRows = (raw.suppliers || [])
      .filter((s: any) => s && s.id && s.name)
      .map((s: any) => [
        s.id,
        s.name,
        s.address || "N/A",
        s.phone || "N/A",
        s.gstNo || "URP",
        s.email || "",
        JSON.stringify(pickExtra(s, SUPPLIER_KNOWN_KEYS)),
      ]);
    await batchInsert(
      client,
      "suppliers",
      ["id", "name", "address", "phone", "gst_no", "email", "extra"],
      supplierRows,
      "ON CONFLICT (id) DO NOTHING"
    );

    const validEntries = (raw.entries || []).filter((e: any) => e && e.id);
    const entryRows = validEntries.map((e: any) => [
      e.id,
      e.productId || "",
      e.godown || "",
      e.type,
      Number(e.quantity || 0),
      Number(e.pricePerUnit || 0),
      e.date,
      e.dueDate || null,
      e.expiryDate || null,
      e.partner || "",
      e.note || "",
      e.subType || null,
      e.paymentType || "cash",
      e.partnerAddress || "",
      e.partnerPhone || "",
      e.partnerGST || "",
      Number(e.gstPercent || 0),
      Number(e.subTotal || 0),
      Number(e.grandTotal || 0),
      e.invoiceNo || null,
      e.deliveryStatus || "not_delivered",
      JSON.stringify(e.godownDeliveryStatus || {}),
      JSON.stringify(e.productDeliveryStatus || {}),
      e.billedInvoiceNo || null,
      e.isBilled !== undefined ? Boolean(e.isBilled) : null,
      Number(e.paidAmount || 0),
      Boolean(e.isPaid),
      JSON.stringify(pickExtra(e, ENTRY_KNOWN_KEYS)),
    ]);
    const insertedEntries = await batchInsert(
      client,
      "stock_entries",
      [
        "id", "product_id", "godown", "type", "quantity", "price_per_unit", "date", "due_date", "expiry_date",
        "partner", "note", "sub_type", "payment_type", "partner_address", "partner_phone", "partner_gst",
        "gst_percent", "sub_total", "grand_total", "invoice_no", "delivery_status",
        "godown_delivery_status", "product_delivery_status", "billed_invoice_no", "is_billed",
        "paid_amount", "is_paid", "extra",
      ],
      entryRows,
      "ON CONFLICT (id) DO NOTHING RETURNING id",
      100
    );
    const insertedEntryIds = new Set(insertedEntries.map((r: any) => r.id));

    const itemRows: any[][] = [];
    const paymentRows: any[][] = [];
    for (const e of validEntries) {
      if (!insertedEntryIds.has(e.id)) continue;
      for (const item of e.items || []) {
        itemRows.push([
          e.id,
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
          JSON.stringify(pickExtra(item, ITEM_KNOWN_KEYS)),
        ]);
      }
      for (const pay of e.payments || []) {
        paymentRows.push([e.id, pay.method, Number(pay.amount || 0)]);
      }
    }
    await batchInsert(
      client,
      "invoice_items",
      [
        "entry_id", "product_id", "godown", "quantity", "price_per_unit", "gst_percent",
        "sub_total", "grand_total", "expiry_date", "buy_price", "delivery_status", "extra",
      ],
      itemRows
    );
    await batchInsert(client, "entry_payments", ["entry_id", "method", "amount"], paymentRows);

    const voucherRows = (raw.vouchers || [])
      .filter((v: any) => v && v.id)
      .map((v: any) => [
        v.id,
        v.voucherNo || "",
        v.type,
        v.date,
        v.debitAccount,
        v.creditAccount,
        Number(v.amount || 0),
        v.mode || "cash",
        v.referenceNo || "",
        v.narration || "",
        JSON.stringify(pickExtra(v, VOUCHER_KNOWN_KEYS)),
      ]);
    await batchInsert(
      client,
      "vouchers",
      ["id", "voucher_no", "type", "date", "debit_account", "credit_account", "amount", "mode", "reference_no", "narration", "extra"],
      voucherRows,
      "ON CONFLICT (id) DO NOTHING"
    );

    const spoilageRows = (raw.spoilages || [])
      .filter((s: any) => s && s.id)
      .map((s: any) => [
        s.id,
        s.spoilageNo || "",
        s.productId || "",
        s.productName || "",
        s.godown || "",
        Number(s.quantity || 0),
        s.unit || "kg",
        Number(s.unitCost || 0),
        Number(s.totalLoss || 0),
        s.date,
        s.reason || "",
        s.loggedBy || "",
        s.notes || "",
        JSON.stringify(pickExtra(s, SPOILAGE_KNOWN_KEYS)),
      ]);
    await batchInsert(
      client,
      "spoilages",
      [
        "id", "spoilage_no", "product_id", "product_name", "godown", "quantity", "unit",
        "unit_cost", "total_loss", "date", "reason", "logged_by", "notes", "extra",
      ],
      spoilageRows,
      "ON CONFLICT (id) DO NOTHING"
    );
  });

  const counts = await pool.query(`
    SELECT
      (SELECT COUNT(*)::int FROM products) AS products,
      (SELECT COUNT(*)::int FROM customers) AS customers,
      (SELECT COUNT(*)::int FROM suppliers) AS suppliers,
      (SELECT COUNT(*)::int FROM stock_entries) AS entries,
      (SELECT COUNT(*)::int FROM invoice_items) AS invoice_items,
      (SELECT COUNT(*)::int FROM vouchers) AS vouchers,
      (SELECT COUNT(*)::int FROM spoilages) AS spoilages,
      (SELECT COUNT(*)::int FROM deleted_products) AS deleted_products
  `);
  console.log("Migration complete. PostgreSQL row counts:", counts.rows[0]);
  await pool.end();
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
