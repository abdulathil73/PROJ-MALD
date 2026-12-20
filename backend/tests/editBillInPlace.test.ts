import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Database } from "../db/database.ts";
import { rowToProduct } from "../db/mappers.ts";

test("Editing a Purchase Bill updates the SAME bill in place (no duplicate in history), syncs linked GRN, and adjusts product stock", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      ["p1", "BASMATI RICE-25KG", "GRAINS", "BAG", 100, 130, JSON.stringify({ CGU: 100 }), 100]
    );

    // Existing Purchase Bill PUR-261220-0001 + auto-generated GRN-PUR-261220-0001 (100 BAG @ 100 = 10,000)
    await db.query(
      `INSERT INTO stock_entries (id, product_id, godown, type, quantity, price_per_unit, date, partner, note, sub_type, payment_type, sub_total, grand_total, invoice_no, delivery_status, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      ["e_pur_1", "p1", "CGU", "in", 100, 100, "2026-12-20", "Supplier A", "Initial purchase", "billing", "cash", 10000, 10000, "PUR-261220-0001", "delivered", JSON.stringify({})]
    );
    await db.query(
      `INSERT INTO invoice_items (entry_id, product_id, godown, quantity, price_per_unit, gst_percent, sub_total, grand_total, delivery_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      ["e_pur_1", "p1", "CGU", 100, 100, 0, 10000, 10000, "delivered"]
    );

    await db.query(
      `INSERT INTO stock_entries (id, product_id, godown, type, quantity, price_per_unit, date, partner, note, sub_type, payment_type, sub_total, grand_total, invoice_no, delivery_status, billed_invoice_no, is_billed, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      ["entry_grn_1", "p1", "CGU", "in", 100, 100, "2026-12-20", "Supplier A", "Auto-generated Goods Receipt Note for Purchase Bill #PUR-261220-0001", "grn", "cash", 10000, 10000, "GRN-PUR-261220-0001", "delivered", "PUR-261220-0001", true, JSON.stringify({})]
    );
    await db.query(
      `INSERT INTO invoice_items (entry_id, product_id, godown, quantity, price_per_unit, gst_percent, sub_total, grand_total, delivery_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      ["entry_grn_1", "p1", "CGU", 100, 100, 0, 10000, 10000, "delivered"]
    );

    const clientLike: any = { query: (sql: string, params?: any[]) => db.query(sql, params) };

    // Edit PUR-261220-0001 in place: change qty 100 -> 140 and rate 100 -> 110 (total 15,400)
    await db.exec("BEGIN");
    const updated = await Database.updateEntryWithClient(clientLike, "e_pur_1", {
      partner: "Supplier A Updated",
      note: "Edited purchase bill",
      items: [
        {
          productId: "p1",
          godown: "CGU",
          quantity: 140,
          pricePerUnit: 110,
          gstPercent: 0,
          subTotal: 15400,
          grandTotal: 15400,
          deliveryStatus: "delivered",
        },
      ],
      payments: [{ method: "cash", amount: 15400 }],
      deliveryStatus: "delivered",
    });
    await db.exec("COMMIT");

    assert.ok(updated);
    assert.equal(updated.id, "e_pur_1");
    assert.equal(updated.invoiceNo, "PUR-261220-0001");
    assert.equal(updated.quantity, 140);
    assert.equal(updated.grandTotal, 15400);
    assert.equal(updated.partner, "Supplier A Updated");

    // Still ONLY 2 rows in stock_entries (1 Purchase Bill + 1 linked GRN — NO duplicate!)
    const { rows: allRows } = await db.query(`SELECT id, invoice_no, quantity, grand_total, partner FROM stock_entries ORDER BY seq_order ASC`);
    assert.equal(allRows.length, 2);
    assert.equal(allRows[0].id, "e_pur_1");
    assert.equal(Number(allRows[0].quantity), 140);
    assert.equal(Number(allRows[0].grand_total), 15400);
    // Linked GRN also synced to 140 units & updated partner
    assert.equal(allRows[1].id, "entry_grn_1");
    assert.equal(Number(allRows[1].quantity), 140);
    assert.equal(Number(allRows[1].grand_total), 15400);
    assert.equal(allRows[1].partner, "Supplier A Updated");

    // Product stock in CGU updated cleanly from 100 -> 140
    const { rows: prodRows } = await db.query(`SELECT * FROM products WHERE id = 'p1'`);
    const prod = rowToProduct(prodRows[0]);
    assert.equal(prod.stock, 140);
    assert.equal(prod.godownStocks?.CGU, 140);
  } finally {
    await db.close();
  }
});

test("Editing a Sales Bill updates the SAME invoice in place (no duplicate in history), syncs linked Delivery Note, and adjusts stock", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    // Product started with 100 physical stock, then Sales Bill INV-001 sold 20 -> remaining 80
    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      ["p1", "SUGAR-50KG", "GROCERY", "BAG", 50, 70, JSON.stringify({ CGU: 80 }), 80]
    );
    await db.query(
      `INSERT INTO stock_entries (id, product_id, godown, type, quantity, price_per_unit, date, partner, note, sub_type, delivery_status, invoice_no, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      ["phys_1", "p1", "CGU", "in", 100, 50, "2026-12-19", "Physical Stock Reconciliation", "", "physical_adjustment", "delivered", "PHY-1", JSON.stringify({})]
    );
    await db.query(
      `INSERT INTO stock_entries (id, product_id, godown, type, quantity, price_per_unit, date, partner, note, sub_type, payment_type, sub_total, grand_total, invoice_no, delivery_status, paid_amount, is_paid, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      ["e_sal_1", "p1", "CGU", "out", 20, 70, "2026-12-20", "Customer X", "Cash sale", "billing", "cash", 1400, 1400, "INV-261220-0001", "delivered", 1400, true, JSON.stringify({})]
    );
    await db.query(
      `INSERT INTO invoice_items (entry_id, product_id, godown, quantity, price_per_unit, gst_percent, sub_total, grand_total, delivery_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      ["e_sal_1", "p1", "CGU", 20, 70, 0, 1400, 1400, "delivered"]
    );
    await db.query(
      `INSERT INTO stock_entries (id, product_id, godown, type, quantity, price_per_unit, date, partner, note, sub_type, payment_type, sub_total, grand_total, invoice_no, delivery_status, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      ["entry_dn_1", "p1", "CGU", "out", 20, 70, "2026-12-20", "Customer X", "Auto-generated Delivery Note for Sales Bill #INV-261220-0001", "delivery_note", "cash", 1400, 1400, "DN-INV-261220-0001", "delivered", JSON.stringify({})]
    );
    await db.query(
      `INSERT INTO invoice_items (entry_id, product_id, godown, quantity, price_per_unit, gst_percent, sub_total, grand_total, delivery_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      ["entry_dn_1", "p1", "CGU", 20, 70, 0, 1400, 1400, "delivered"]
    );

    const clientLike: any = { query: (sql: string, params?: any[]) => db.query(sql, params) };

    // Edit INV-261220-0001 in place: change qty 20 -> 35 (total 2,450 split Cash 1,450 + Transfer 1,000)
    await db.exec("BEGIN");
    const updated = await Database.updateEntryWithClient(clientLike, "e_sal_1", {
      items: [
        {
          productId: "p1",
          godown: "CGU",
          quantity: 35,
          pricePerUnit: 70,
          gstPercent: 0,
          subTotal: 2450,
          grandTotal: 2450,
          deliveryStatus: "delivered",
        },
      ],
      payments: [
        { method: "cash", amount: 1450 },
        { method: "transfer", amount: 1000 },
      ],
      subTotal: 2450,
      grandTotal: 2450,
    });
    await db.exec("COMMIT");

    assert.ok(updated);
    assert.equal(updated.id, "e_sal_1");
    assert.equal(updated.invoiceNo, "INV-261220-0001");
    assert.equal(updated.grandTotal, 2450);
    assert.equal((updated as any).paidAmount, 2450);
    assert.equal((updated as any).isPaid, true);

    // Still ONLY 3 rows (phys_1 + e_sal_1 + entry_dn_1 — NO duplicate invoice!)
    const { rows: allRows } = await db.query(`SELECT id, quantity, grand_total FROM stock_entries ORDER BY seq_order ASC`);
    assert.equal(allRows.length, 3);
    assert.equal(Number(allRows[1].quantity), 35);
    assert.equal(Number(allRows[2].quantity), 35);

    // Product stock in CGU updated cleanly: 100 - 35 = 65
    const { rows: prodRows } = await db.query(`SELECT * FROM products WHERE id = 'p1'`);
    const prod = rowToProduct(prodRows[0]);
    assert.equal(prod.stock, 65);
    assert.equal(prod.godownStocks?.CGU, 65);
  } finally {
    await db.close();
  }
});

test("App, PurchasePage, and SalesPage wire editingEntryId and onUpdateEntry so re-saving edits updates in place without duplicating", () => {
  const appSrc = fs.readFileSync(path.join(process.cwd(), "frontend/src/app/App.tsx"), "utf8");
  const purSrc = fs.readFileSync(path.join(process.cwd(), "frontend/src/app/pages/PurchasePage.tsx"), "utf8");
  const salSrc = fs.readFileSync(path.join(process.cwd(), "frontend/src/app/pages/SalesPage.tsx"), "utf8");

  assert.ok(appSrc.includes("const handleUpdateEntry = async"));
  assert.ok(appSrc.includes("onUpdateEntry={handleUpdateEntry}"));

  assert.ok(purSrc.includes("editingEntryId && onUpdateEntry"));
  assert.ok(purSrc.includes("await onUpdateEntry(editingEntryId, payload)"));
  assert.ok(purSrc.includes("setEditingEntryId(e.id || \"\")"));

  assert.ok(salSrc.includes("editingEntryId && onUpdateEntry"));
  assert.ok(salSrc.includes("await onUpdateEntry(editingEntryId, payload)"));
  assert.ok(salSrc.includes("setEditingEntryId(e.id || \"\")"));
});
