import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Database } from "../db/database.ts";
import {
  buildStockIndexFromEntries,
  collectPurchaseCascadeDeleteEntries,
  rowToEntry,
  rowToProduct,
} from "../db/mappers.ts";
import {
  computeBalanceSheetSummary,
  computeGodownMovementStats,
  computeTradingProfitAndLoss,
} from "../../frontend/src/app/utils/financialStatementsUtils.ts";
import type { StockEntry } from "../types/index.ts";

async function insertTestEntry(
  db: PGlite,
  entry: StockEntry & Record<string, any>
) {
  const {
    id,
    productId = "",
    godown = "",
    type,
    quantity = 0,
    pricePerUnit = 0,
    date,
    partner = "Supplier",
    note = "",
    subType = null,
    paymentType = "cash",
    subTotal = 0,
    grandTotal = 0,
    invoiceNo = null,
    deliveryStatus = "not_delivered",
    billedInvoiceNo = null,
    isBilled = null,
    items = [],
    ...rest
  } = entry;

  // Strip known keys from extra
  const extra: Record<string, any> = {};
  for (const k of ["poNo", "grnNo", "pulledPoId", "pulledGrnId", "isFromGrn", "isFulfilled", "fulfilledInGRN"]) {
    if (rest[k] !== undefined) extra[k] = rest[k];
  }

  await db.query(
    `INSERT INTO stock_entries (
      id, product_id, godown, type, quantity, price_per_unit, date, partner, note,
      sub_type, payment_type, sub_total, grand_total, invoice_no, delivery_status,
      billed_invoice_no, is_billed, extra
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [
      id,
      productId,
      godown,
      type,
      quantity,
      pricePerUnit,
      date,
      partner,
      note,
      subType,
      paymentType,
      subTotal,
      grandTotal,
      invoiceNo,
      deliveryStatus,
      billedInvoiceNo,
      isBilled,
      JSON.stringify(extra),
    ]
  );

  for (const it of items) {
    await db.query(
      `INSERT INTO invoice_items (
        entry_id, product_id, godown, quantity, price_per_unit, gst_percent, sub_total, grand_total, delivery_status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        id,
        it.productId,
        it.godown,
        it.quantity,
        it.pricePerUnit || 0,
        it.gstPercent || 0,
        it.subTotal || 0,
        it.grandTotal || 0,
        it.deliveryStatus || deliveryStatus,
      ]
    );
  }
}

test("collectPurchaseCascadeDeleteEntries resolves PO -> GRN -> Bill, PO -> Bill + Auto-GRN, GRN -> Bill, and Direct Bill + Auto-GRN without touching unrelated orders", () => {
  const entries: any[] = [
    // Chain 1: PO-001 -> GRN-001 -> PUR-001
    {
      id: "e_po_1",
      type: "in",
      subType: "purchase_order",
      invoiceNo: "PO-001",
      date: "2026-12-20",
      partner: "Supplier A",
      isBilled: true,
      isFulfilled: true,
      fulfilledInGRN: "GRN-001",
      billedInvoiceNo: "GRN-001",
    },
    {
      id: "e_grn_1",
      type: "in",
      subType: "grn",
      invoiceNo: "GRN-001",
      date: "2026-12-20",
      partner: "Supplier A",
      poNo: "PO-001",
      pulledPoId: "e_po_1",
      isBilled: true,
      billedInvoiceNo: "PUR-001",
    },
    {
      id: "e_pur_1",
      type: "in",
      subType: "billing",
      invoiceNo: "PUR-001",
      date: "2026-12-20",
      partner: "Supplier A",
      grnNo: "GRN-001",
      pulledGrnId: "e_grn_1",
      isFromGrn: true,
    },

    // Chain 2: PO-002 -> PUR-002 (pulled directly from PO) + auto-generated GRN-PUR-002
    {
      id: "e_po_2",
      type: "in",
      subType: "purchase_order",
      invoiceNo: "PO-002",
      date: "2026-12-20",
      partner: "Supplier A",
      isBilled: true,
      billedInvoiceNo: "PUR-002",
    },
    {
      id: "e_pur_2",
      type: "in",
      subType: "billing",
      invoiceNo: "PUR-002",
      date: "2026-12-20",
      partner: "Supplier A",
      poNo: "PO-002",
      pulledPoId: "e_po_2",
    },
    {
      id: "entry_grn_auto_2",
      type: "in",
      subType: "grn",
      invoiceNo: "GRN-PUR-002",
      date: "2026-12-20",
      partner: "Supplier A",
      note: "Auto-generated Goods Receipt Note for Purchase Bill #PUR-002",
      billedInvoiceNo: "PUR-002",
      isBilled: true,
    },

    // Chain 3: Standalone GRN-003 -> PUR-003 (no PO)
    {
      id: "e_grn_3",
      type: "in",
      subType: "grn",
      invoiceNo: "GRN-003",
      date: "2026-12-20",
      partner: "Supplier B",
      isBilled: true,
      billedInvoiceNo: "PUR-003",
    },
    {
      id: "e_pur_3",
      type: "in",
      subType: "billing",
      invoiceNo: "PUR-003",
      date: "2026-12-20",
      partner: "Supplier B",
      grnNo: "GRN-003",
      pulledGrnId: "e_grn_3",
      isFromGrn: true,
    },

    // Chain 4: Direct PUR-004 + Auto-GRN (no prior GRN/PO)
    {
      id: "e_pur_4",
      type: "in",
      subType: "billing",
      invoiceNo: "PUR-004",
      date: "2026-12-20",
      partner: "Supplier C",
    },
    {
      id: "entry_grn_auto_4",
      type: "in",
      subType: "grn",
      invoiceNo: "GRN-PUR-004",
      date: "2026-12-20",
      partner: "Supplier C",
      note: "Auto-generated Goods Receipt Note for Purchase Bill #PUR-004",
      billedInvoiceNo: "PUR-004",
      isBilled: true,
    },
  ];

  // Deleting PUR-001 removes PUR-001 + GRN-001 + PO-001 ONLY (leaves chains 2, 3, 4 untouched)
  const del1 = collectPurchaseCascadeDeleteEntries(entries, "e_pur_1").map((e) => e.id).sort();
  assert.deepEqual(del1, ["e_grn_1", "e_po_1", "e_pur_1"]);

  // Deleting PUR-002 removes PUR-002 + GRN-PUR-002 + PO-002 ONLY
  const del2 = collectPurchaseCascadeDeleteEntries(entries, "PUR-002").map((e) => e.id).sort();
  assert.deepEqual(del2, ["e_po_2", "e_pur_2", "entry_grn_auto_2"]);

  // Deleting PUR-003 removes PUR-003 + GRN-003 ONLY
  const del3 = collectPurchaseCascadeDeleteEntries(entries, "e_pur_3").map((e) => e.id).sort();
  assert.deepEqual(del3, ["e_grn_3", "e_pur_3"]);

  // Deleting PUR-004 removes PUR-004 + GRN-PUR-004 ONLY
  const del4 = collectPurchaseCascadeDeleteEntries(entries, "e_pur_4").map((e) => e.id).sort();
  assert.deepEqual(del4, ["e_pur_4", "entry_grn_auto_4"]);
});

test("Database.deleteEntryCascadeWithClient removes Purchase Bill + GRN + PO + linked Vouchers, reverts product stock cleanly, and leaves zero trace in P&L, Balance Sheet, and Godown Reports", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    // Product starts with 50 PKT in CGU from Physical Stock, then +100 PKT added by GRN-001 -> total 150 PKT
    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      ["p_rice", "BASMATI RICE-25KG", "GRAINS", "BAG", 100, 130, JSON.stringify({ CGU: 150 }), 150]
    );

    // Prior physical stock (50 BAG) that MUST remain intact
    await insertTestEntry(db, {
      id: "phys_adj_2026-12-19_CGU_p_rice",
      productId: "p_rice",
      godown: "CGU",
      type: "in",
      subType: "physical_adjustment",
      quantity: 50,
      pricePerUnit: 100,
      date: "2026-12-19",
      partner: "Physical Stock Reconciliation",
      note: "Physical stock count",
      invoiceNo: "PHY-261219-CGU",
      deliveryStatus: "delivered",
      items: [{ productId: "p_rice", godown: "CGU", quantity: 50, pricePerUnit: 100, gstPercent: 0, subTotal: 0, grandTotal: 0, deliveryStatus: "delivered" }],
    });

    // Chain 1 to delete: PO-001 -> GRN-001 (delivered +100 BAG) -> PUR-001 (MVR 10,000) + Voucher VCH-1
    await insertTestEntry(db, {
      id: "e_po_1",
      productId: "p_rice",
      godown: "CGU",
      type: "in",
      subType: "purchase_order",
      quantity: 100,
      pricePerUnit: 100,
      subTotal: 10000,
      grandTotal: 10000,
      date: "2026-12-20",
      partner: "Supplier A",
      note: "Purchase Order",
      invoiceNo: "PO-261220-0001",
      isBilled: true,
      isFulfilled: true,
      fulfilledInGRN: "GRN-261220-0001",
      billedInvoiceNo: "GRN-261220-0001",
      items: [{ productId: "p_rice", godown: "CGU", quantity: 100, pricePerUnit: 100, gstPercent: 0, subTotal: 10000, grandTotal: 10000 }],
    });

    await insertTestEntry(db, {
      id: "e_grn_1",
      productId: "p_rice",
      godown: "CGU",
      type: "in",
      subType: "grn",
      quantity: 100,
      pricePerUnit: 100,
      subTotal: 10000,
      grandTotal: 10000,
      date: "2026-12-20",
      partner: "Supplier A",
      note: "GRN Receive",
      invoiceNo: "GRN-261220-0001",
      deliveryStatus: "delivered",
      poNo: "PO-261220-0001",
      pulledPoId: "e_po_1",
      isBilled: true,
      billedInvoiceNo: "PUR-261220-0001",
      items: [{ productId: "p_rice", godown: "CGU", quantity: 100, pricePerUnit: 100, gstPercent: 0, subTotal: 10000, grandTotal: 10000, deliveryStatus: "delivered" }],
    });

    await insertTestEntry(db, {
      id: "e_pur_1",
      productId: "p_rice",
      godown: "CGU",
      type: "in",
      subType: "billing",
      quantity: 100,
      pricePerUnit: 100,
      subTotal: 10000,
      grandTotal: 10000,
      date: "2026-12-20",
      partner: "Supplier A",
      note: "Purchase Bill from GRN",
      invoiceNo: "PUR-261220-0001",
      deliveryStatus: "delivered",
      grnNo: "GRN-261220-0001",
      pulledGrnId: "e_grn_1",
      isFromGrn: true,
      items: [{ productId: "p_rice", godown: "CGU", quantity: 100, pricePerUnit: 100, gstPercent: 0, subTotal: 10000, grandTotal: 10000, deliveryStatus: "delivered" }],
    });

    // Linked supplier payment voucher referencing PUR-261220-0001 + unrelated rent voucher
    await db.query(
      `INSERT INTO vouchers (id, voucher_no, type, date, debit_account, credit_account, amount, mode, reference_no, narration)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10), ($11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
      [
        "v_pur_1", "PAY-0001", "payment", "2026-12-20", "Supplier A", "Bank", 10000, "bank", "PUR-261220-0001", "Payment for PUR-261220-0001",
        "v_rent", "PAY-0002", "payment", "2026-12-20", "Warehouse Rent", "Cash", 500, "cash", "RENT-DEC", "Monthly rent",
      ]
    );

    const clientLike: any = { query: (sql: string, params?: any[]) => db.query(sql, params) };

    await db.exec("BEGIN");
    const result = await Database.deleteEntryCascadeWithClient(clientLike, "e_pur_1");
    await db.exec("COMMIT");

    assert.equal(result.deleted, true);
    assert.deepEqual(result.deletedIds.sort(), ["e_grn_1", "e_po_1", "e_pur_1"]);
    assert.deepEqual(result.deletedInvoiceNos.sort(), ["GRN-261220-0001", "PO-261220-0001", "PUR-261220-0001"]);
    assert.equal(result.deletedVouchersCount, 1);
    assert.deepEqual(result.updatedProductIds, ["p_rice"]);

    // Verify ONLY the prior physical stock entry remains in stock_entries (PO, GRN, PUR all gone)
    const { rows: remEntries } = await db.query(`SELECT * FROM stock_entries ORDER BY seq_order ASC`);
    assert.equal(remEntries.length, 1);
    assert.equal(remEntries[0].id, "phys_adj_2026-12-19_CGU_p_rice");

    // Verify invoice_items also cascaded cleanly
    const { rows: remItems } = await db.query(`SELECT * FROM invoice_items`);
    assert.equal(remItems.length, 1);
    assert.equal(remItems[0].entry_id, "phys_adj_2026-12-19_CGU_p_rice");

    // Verify linked payment voucher is deleted while unrelated rent voucher remains
    const { rows: remVouchers } = await db.query(`SELECT id FROM vouchers`);
    assert.deepEqual(remVouchers.map((r: any) => r.id), ["v_rent"]);

    // Verify product stock in products table reverted cleanly from 150 -> 50 (NO phantom stock, NO double-deduct!)
    const { rows: prodRows } = await db.query(`SELECT * FROM products WHERE id = 'p_rice'`);
    const updatedProd = rowToProduct(prodRows[0]);
    assert.equal(updatedProd.stock, 50);
    assert.equal(updatedProd.godownStocks?.CGU, 50);

    // Verify Reports (P&L, Balance Sheet, Godown Movements) have ZERO trace of the deleted PO/GRN/PUR
    const entryObjs = remEntries.map((r: any) => rowToEntry(r, [], []));
    const pl = computeTradingProfitAndLoss({
      products: [updatedProd as any],
      entries: entryObjs as any,
      startDate: "2026-12-20",
      endDate: "2026-12-20",
      periodPreset: "today",
    });
    assert.equal(pl.purchasesRevenue, 0);
    assert.equal(pl.purchaseCount, 0);
    assert.equal(pl.openingStockValuation, 5000);
    assert.equal(pl.closingStockValuation, 5000);
    assert.equal(pl.cogs, 0);

    const bs = computeBalanceSheetSummary({
      pl,
      cashBalance: 0,
      bankBalance: 0,
      debtors: 0,
      creditors: 0,
      ownerCapitalLedger: 0,
    });
    assert.equal(bs.totalAssets, 5000);
    assert.equal(bs.creditors, 0);

    const godownMoves = computeGodownMovementStats({
      godowns: [{ key: "CGU", displayName: "Godown CGU" }],
      products: [updatedProd as any],
      entries: entryObjs as any,
    });
    assert.equal(godownMoves[0].in, 50);
    assert.equal(godownMoves[0].out, 0);
    assert.equal(godownMoves[0].stock, 50);

    const stockIdx = buildStockIndexFromEntries(entryObjs as any);
    assert.equal(stockIdx.byProductGodown.get("p_rice")?.get("CGU"), 50);
  } finally {
    await db.close();
  }
});

test("Deleting a Purchase Bill when product had ZERO prior stock leaves products.stock = 0 (no stale godown_stocks fallback)", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      ["p_sugar", "SUGAR-50KG", "GROCERY", "BAG", 40, 55, JSON.stringify({ CGD: 25 }), 25]
    );

    // PO -> Direct Purchase Bill + Auto-GRN (delivered 25 BAG into CGD)
    await insertTestEntry(db, {
      id: "e_po_9",
      productId: "p_sugar",
      godown: "CGD",
      type: "in",
      subType: "purchase_order",
      quantity: 25,
      pricePerUnit: 40,
      grandTotal: 1000,
      date: "2026-12-20",
      partner: "Sugar Mill",
      invoiceNo: "PO-900",
      isBilled: true,
      billedInvoiceNo: "PUR-900",
      items: [{ productId: "p_sugar", godown: "CGD", quantity: 25, pricePerUnit: 40, gstPercent: 0, subTotal: 1000, grandTotal: 1000 }],
    });

    await insertTestEntry(db, {
      id: "e_pur_9",
      productId: "p_sugar",
      godown: "CGD",
      type: "in",
      subType: "billing",
      quantity: 25,
      pricePerUnit: 40,
      grandTotal: 1000,
      date: "2026-12-20",
      partner: "Sugar Mill",
      invoiceNo: "PUR-900",
      deliveryStatus: "delivered",
      poNo: "PO-900",
      pulledPoId: "e_po_9",
      items: [{ productId: "p_sugar", godown: "CGD", quantity: 25, pricePerUnit: 40, gstPercent: 0, subTotal: 1000, grandTotal: 1000, deliveryStatus: "delivered" }],
    });

    await insertTestEntry(db, {
      id: "entry_grn_auto_9",
      productId: "p_sugar",
      godown: "CGD",
      type: "in",
      subType: "grn",
      quantity: 25,
      pricePerUnit: 40,
      grandTotal: 1000,
      date: "2026-12-20",
      partner: "Sugar Mill",
      note: "Auto-generated Goods Receipt Note for Purchase Bill #PUR-900",
      invoiceNo: "GRN-PUR-900",
      deliveryStatus: "delivered",
      billedInvoiceNo: "PUR-900",
      isBilled: true,
      items: [{ productId: "p_sugar", godown: "CGD", quantity: 25, pricePerUnit: 40, gstPercent: 0, subTotal: 1000, grandTotal: 1000, deliveryStatus: "delivered" }],
    });

    const clientLike: any = { query: (sql: string, params?: any[]) => db.query(sql, params) };

    await db.exec("BEGIN");
    const result = await Database.deleteEntryCascadeWithClient(clientLike, "e_pur_9");
    await db.exec("COMMIT");

    assert.equal(result.deleted, true);
    assert.deepEqual(result.deletedIds.sort(), ["e_po_9", "e_pur_9", "entry_grn_auto_9"]);

    const { rows: remEntries } = await db.query(`SELECT id FROM stock_entries`);
    assert.equal(remEntries.length, 0);

    const { rows: prodRows } = await db.query(`SELECT * FROM products WHERE id = 'p_sugar'`);
    const prod = rowToProduct(prodRows[0]);
    assert.equal(prod.stock, 0);
    assert.equal(prod.godownStocks?.CGD, 0);
  } finally {
    await db.close();
  }
});
