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

  await withTransaction(async (client) => {
    for (const identifier of raw.deletedProducts || []) {
      await client.query(
        `INSERT INTO deleted_products (identifier) VALUES ($1) ON CONFLICT (identifier) DO NOTHING`,
        [String(identifier)]
      );
    }

    for (const p of raw.products || []) {
      if (!p || !p.id || !p.name) continue;
      await client.query(
        `INSERT INTO products (
          id, name, category, unit, packing_type, packing_types, packing_prices,
          buy_price, sell_price, is_perishable, expiry_days, gst_percent,
          godown_stocks, stock, extra
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        ON CONFLICT (id) DO NOTHING`,
        [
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
        ]
      );
    }

    for (const c of raw.customers || []) {
      if (!c || !c.id || !c.name) continue;
      await client.query(
        `INSERT INTO customers (
          id, name, address, phone, gst_no, email, credit_limit_days, credit_limit_amount, extra
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (id) DO NOTHING`,
        [
          c.id,
          c.name,
          c.address || "N/A",
          c.phone || "N/A",
          c.gstNo || "URP",
          c.email || "",
          Number(c.creditLimitDays || 0),
          Number(c.creditLimitAmount || 0),
          JSON.stringify(pickExtra(c, CUSTOMER_KNOWN_KEYS)),
        ]
      );
    }

    for (const s of raw.suppliers || []) {
      if (!s || !s.id || !s.name) continue;
      await client.query(
        `INSERT INTO suppliers (
          id, name, address, phone, gst_no, email, extra
        ) VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (id) DO NOTHING`,
        [
          s.id,
          s.name,
          s.address || "N/A",
          s.phone || "N/A",
          s.gstNo || "URP",
          s.email || "",
          JSON.stringify(pickExtra(s, SUPPLIER_KNOWN_KEYS)),
        ]
      );
    }

    for (const e of raw.entries || []) {
      if (!e || !e.id) continue;
      const inserted = await client.query(
        `INSERT INTO stock_entries (
          id, product_id, godown, type, quantity, price_per_unit, date, due_date, expiry_date,
          partner, note, sub_type, payment_type, partner_address, partner_phone, partner_gst,
          gst_percent, sub_total, grand_total, invoice_no, delivery_status,
          godown_delivery_status, product_delivery_status, billed_invoice_no, is_billed,
          paid_amount, is_paid, extra
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28
        ) ON CONFLICT (id) DO NOTHING RETURNING id`,
        [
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
        ]
      );

      if (inserted.rowCount && inserted.rowCount > 0) {
        for (const item of e.items || []) {
          await client.query(
            `INSERT INTO invoice_items (
              entry_id, product_id, godown, quantity, price_per_unit, gst_percent,
              sub_total, grand_total, expiry_date, buy_price, delivery_status, extra
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
            [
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
            ]
          );
        }

        for (const pay of e.payments || []) {
          await client.query(
            `INSERT INTO entry_payments (entry_id, method, amount) VALUES ($1,$2,$3)`,
            [e.id, pay.method, Number(pay.amount || 0)]
          );
        }
      }
    }

    for (const v of raw.vouchers || []) {
      if (!v || !v.id) continue;
      await client.query(
        `INSERT INTO vouchers (
          id, voucher_no, type, date, debit_account, credit_account, amount, mode, reference_no, narration, extra
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (id) DO NOTHING`,
        [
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
        ]
      );
    }

    for (const s of raw.spoilages || []) {
      if (!s || !s.id) continue;
      await client.query(
        `INSERT INTO spoilages (
          id, spoilage_no, product_id, product_name, godown, quantity, unit,
          unit_cost, total_loss, date, reason, logged_by, notes, extra
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        ON CONFLICT (id) DO NOTHING`,
        [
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
        ]
      );
    }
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
