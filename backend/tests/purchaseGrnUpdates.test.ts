import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";

import { Database } from "../db/database.ts";
import { filterAvailableGrnsForBilling, isGrnAlreadyUsed } from "../../frontend/src/app/utils/purchaseGrnUtils.ts";
import type { StockEntry } from "../../frontend/src/app/types.ts";

const makeGrn = (id: string, invoiceNo: string, extra: Record<string, any> = {}): StockEntry =>
  ({
    id,
    invoiceNo,
    type: "in",
    subType: "grn",
    date: "2026-12-21",
    partner: "MWI TRADERS",
    productId: "p_1",
    godown: "CGD",
    quantity: 10,
    pricePerUnit: 50,
    gstPercent: 0,
    subTotal: 500,
    grandTotal: 500,
    note: "GRN Receive",
    items: [
      {
        productId: "p_1",
        godown: "CGD",
        quantity: 10,
        pricePerUnit: 50,
        gstPercent: 0,
        subTotal: 500,
        grandTotal: 500,
      },
    ],
    ...extra,
  }) as any;

const makeBill = (id: string, invoiceNo: string, extra: Record<string, any> = {}): StockEntry =>
  ({
    id,
    invoiceNo,
    type: "in",
    subType: "billing",
    date: "2026-12-22",
    partner: "MWI TRADERS",
    productId: "p_1",
    godown: "CGD",
    quantity: 10,
    pricePerUnit: 50,
    gstPercent: 8,
    subTotal: 500,
    grandTotal: 540,
    note: "Multi-product Purchase",
    items: [
      {
        productId: "p_1",
        godown: "CGD",
        quantity: 10,
        pricePerUnit: 50,
        gstPercent: 8,
        subTotal: 500,
        grandTotal: 540,
      },
    ],
    ...extra,
  }) as any;

test("filterAvailableGrnsForBilling hides used GRNs across isBilled, pulledGrnId, grnNo (# prefix), note, PO link, and auto-GRN while keeping unused GRNs", () => {
  const grnUnused = makeGrn("e_unused1", "GRN-900001", {
    partner: "FRESH SUPPLIER",
    items: [{ productId: "p_unused", godown: "CGD", quantity: 7, pricePerUnit: 20, gstPercent: 0, subTotal: 140, grandTotal: 140 }],
  });
  const grnByFlag = makeGrn("e_flag1", "GRN-900002", { isBilled: true, billedInvoiceNo: "PUR-100" });
  const grnByPulledId = makeGrn("e_pulled1", "GRN-900003", {
    partner: "SUPP A",
    items: [{ productId: "p_a", godown: "CGD", quantity: 19, pricePerUnit: 85, gstPercent: 0, subTotal: 1615, grandTotal: 1615 }],
  });
  const billByPulledId = makeBill("e_bill1", "PUR-101", {
    partner: "SUPP A",
    pulledGrnId: "e_pulled1",
    note: "User replaced note text completely",
    items: [{ productId: "p_a", godown: "CGD", quantity: 18, pricePerUnit: 85, gstPercent: 8, subTotal: 1530, grandTotal: 1652.4 }],
  });
  const grnByHashGrnNo = makeGrn("e_hash1", "GRN-900004", {
    partner: "SUPP B",
    items: [{ productId: "p_b", godown: "CGD", quantity: 5, pricePerUnit: 10, gstPercent: 0, subTotal: 50, grandTotal: 50 }],
  });
  const billByHashGrnNo = makeBill("e_bill2", "PUR-102", {
    partner: "SUPP B",
    grnNo: "#GRN-900004",
    items: [{ productId: "p_b", godown: "CGD", quantity: 6, pricePerUnit: 10, gstPercent: 8, subTotal: 60, grandTotal: 64.8 }],
  });
  const grnByNote = makeGrn("e_note1", "GRN-900005", {
    partner: "SUPP C",
    items: [{ productId: "p_c", godown: "CGD", quantity: 3, pricePerUnit: 100, gstPercent: 0, subTotal: 300, grandTotal: 300 }],
  });
  const billByNote = makeBill("e_bill3", "PUR-103", {
    partner: "SUPP C",
    note: "Converted from GRN #GRN-900005",
    items: [{ productId: "p_c", godown: "CGD", quantity: 4, pricePerUnit: 100, gstPercent: 8, subTotal: 400, grandTotal: 432 }],
  });
  const grnAuto = makeGrn("e_auto1", "GRN-PUR-999", {
    note: "Auto-generated Goods Receipt Note for Purchase Bill #PUR-999",
  });

  const allEntries = [
    grnUnused,
    grnByFlag,
    grnByPulledId,
    billByPulledId,
    grnByHashGrnNo,
    billByHashGrnNo,
    grnByNote,
    billByNote,
    grnAuto,
  ];

  const available = filterAvailableGrnsForBilling(allEntries);
  assert.deepEqual(
    available.map((g) => g.id),
    ["e_unused1"]
  );
  assert.equal(isGrnAlreadyUsed(grnByPulledId, allEntries), true);
  assert.equal(isGrnAlreadyUsed(grnByHashGrnNo, allEntries), true);
  assert.equal(isGrnAlreadyUsed(grnUnused, allEntries), false);
});

test("Database.addEntryWithClient atomically marks source GRN as is_billed=true in PostgreSQL when converted to Purchase Bill", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, gst_percent, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      ["p1", "LEEKS", "VEGETABLE", "kg", 85.36, 100, 8, JSON.stringify({ CGD: 19 }), 19]
    );

    const clientLike: any = { query: (sql: string, params?: any[]) => db.query(sql, params) };

    await db.exec("BEGIN");
    await Database.addEntryWithClient(clientLike, {
      id: "e_grn_1",
      invoiceNo: "GRN-121218",
      type: "in",
      subType: "grn",
      date: "2026-12-21",
      partner: "MWI TRADERS",
      note: "GRN Receive",
      deliveryStatus: "delivered",
      items: [
        {
          productId: "p1",
          godown: "CGD",
          quantity: 19,
          pricePerUnit: 85.36,
          gstPercent: 0,
          subTotal: 1621.84,
          grandTotal: 1621.84,
        },
      ],
    } as any);
    await db.exec("COMMIT");

    await db.exec("BEGIN");
    await Database.addEntryWithClient(clientLike, {
      id: "e_bill_1",
      invoiceNo: "PUR-261222-0001",
      type: "in",
      subType: "billing",
      date: "2026-12-22",
      partner: "MWI TRADERS",
      paymentType: "cash",
      note: "Converted from GRN #GRN-121218",
      deliveryStatus: "delivered",
      pulledGrnId: "e_grn_1",
      grnNo: "GRN-121218",
      isFromGrn: true,
      items: [
        {
          productId: "p1",
          godown: "CGD",
          quantity: 19,
          pricePerUnit: 85.36,
          gstPercent: 8,
          subTotal: 1621.84,
          grandTotal: 1751.59,
        },
      ],
    } as any);
    await db.exec("COMMIT");

    const grnRes = await db.query(`SELECT id, is_billed, billed_invoice_no FROM stock_entries WHERE id = $1`, ["e_grn_1"]);
    const grnRow: any = grnRes.rows[0];
    assert.ok(grnRow, "GRN row should exist");
    assert.equal(grnRow.is_billed, true, "GRN must be marked is_billed=true in DB");
    assert.equal(grnRow.billed_invoice_no, "PUR-261222-0001", "GRN must link billed_invoice_no in DB");
  } finally {
    await db.close();
  }
});

test("UI source checks: no Rf currency labels, no Credit Due in print/PDF invoices, no Cash/Credit in GRN, Enter key fixed", () => {
  const root = process.cwd();
  const invoiceModal = fs.readFileSync(path.join(root, "frontend/src/app/components/InvoiceModal.tsx"), "utf8");
  const invoicePdf = fs.readFileSync(path.join(root, "frontend/src/app/utils/invoicePdf.ts"), "utf8");
  const purchasePage = fs.readFileSync(path.join(root, "frontend/src/app/pages/PurchasePage.tsx"), "utf8");
  const sharedWidgets = fs.readFileSync(path.join(root, "frontend/src/app/components/SharedWidgets.tsx"), "utf8");

  // 1. MVR instead of Rf in invoices & Purchase
  assert.doesNotMatch(invoiceModal, /\bRf\b/);
  assert.doesNotMatch(invoicePdf, /\bRf\b/);
  assert.doesNotMatch(purchasePage, /\bRf\b/);
  assert.match(invoiceModal, /const invSymbol = isUsd \? "\$" : "MVR ";/);
  assert.match(invoicePdf, /const invSymbol = isUsd \? "\$" : "MVR ";/);

  // 2. No Credit Due in print invoice or PDF invoice
  assert.doesNotMatch(invoiceModal, /Credit Due/i);
  assert.doesNotMatch(invoicePdf, /Credit Due/i);

  // 3. No Cash/Credit Payment Mode or Credit Due Date in GRN
  assert.match(purchasePage, /\{transactionType !== "grn" && paymentType === "credit" && \(/);
  assert.match(purchasePage, /\{transactionType !== "grn" && \(\s*<div className="w-full sm:w-48">\s*<span[^>]*>PAYMENT MODE<\/span>/);

  // 4. Enter key improvements in GRN & Purchase + DDMMYYYYDateInput
  assert.match(purchasePage, /const isPlainEnter = \(e: React\.KeyboardEvent\)/);
  assert.match(purchasePage, /handleGenerateBillRef\.current\(\)/);
  assert.match(purchasePage, /onEnterCommit=\{\(committedIso, e\) => \{/);
  assert.match(purchasePage, /ref=\{supplierInvoiceNoInputRef\}/);
  assert.match(sharedWidgets, /e\.code === "NumpadEnter"/);
});

test("Billed Purchase GRN defaults to NOT RECEIVED and Billed Sales DN defaults to NOT DELIVERED until user switches them", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, gst_percent, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      ["p_dhal", "MASOOR DHAL", "Dhal", "kg", 20, 30, 0, JSON.stringify({ CGD: 50 }), 50]
    );

    const clientLike: any = { query: (sql: string, params?: any[]) => db.query(sql, params) };

    // 1. Direct Purchase Bill + auto-generated GRN MUST default to not_delivered (Not Received), stock stays 50
    const purBill = await Database.addEntryWithClient(clientLike, {
      id: "pur_new_1",
      invoiceNo: "PUR-700001",
      type: "in",
      subType: "billing",
      date: "2026-12-27",
      partner: "MWI TRADERS",
      paymentType: "cash",
      items: [
        { productId: "p_dhal", godown: "CGD", quantity: 40, pricePerUnit: 20, gstPercent: 0, subTotal: 800, grandTotal: 800 },
      ],
    } as any);
    assert.equal(purBill.deliveryStatus, "not_delivered", "New Purchase Bill must default to not_delivered");

    const autoGrn = await Database.addEntryWithClient(clientLike, {
      id: "entry_grn_700001",
      invoiceNo: "GRN-PUR-700001",
      billedInvoiceNo: "PUR-700001",
      isBilled: true,
      type: "in",
      subType: "grn",
      date: "2026-12-27",
      partner: "MWI TRADERS",
      note: "Auto-generated Goods Receipt Note for Purchase Bill #PUR-700001",
      items: [
        { productId: "p_dhal", godown: "CGD", quantity: 40, pricePerUnit: 20, gstPercent: 0, subTotal: 800, grandTotal: 800 },
      ],
    } as any);
    assert.equal(autoGrn.deliveryStatus, "not_delivered", "Auto-generated GRN must default to not_delivered (Not Received)");

    let stockRow = await db.query(`SELECT stock, godown_stocks FROM products WHERE id = 'p_dhal'`);
    assert.equal(Number(stockRow.rows[0].stock), 50, "Stock must NOT add until user switches GRN to Received");

    // 2. User switches GRN to RECEIVED ("delivered") -> stock adds once (50 -> 90) & linked Purchase Bill syncs!
    await Database.updateEntryWithClient(clientLike, "entry_grn_700001", {
      deliveryStatus: "delivered",
      items: [
        { productId: "p_dhal", godown: "CGD", quantity: 40, pricePerUnit: 20, gstPercent: 0, subTotal: 800, grandTotal: 800, deliveryStatus: "delivered" },
      ],
    });
    stockRow = await db.query(`SELECT stock, godown_stocks FROM products WHERE id = 'p_dhal'`);
    assert.equal(Number(stockRow.rows[0].stock), 90, "Switching GRN to Received must add 40 kg (50 -> 90)");

    const purStatusRow = await db.query(`SELECT delivery_status FROM stock_entries WHERE id = 'pur_new_1'`);
    assert.equal(purStatusRow.rows[0]?.delivery_status, "delivered", "Linked Purchase Bill must sync when GRN is marked Received");

    // 3. User switches GRN back to NOT RECEIVED ("not_delivered") -> stock reverts (90 -> 50)
    await Database.updateEntryWithClient(clientLike, "entry_grn_700001", {
      deliveryStatus: "not_delivered",
      items: [
        { productId: "p_dhal", godown: "CGD", quantity: 40, pricePerUnit: 20, gstPercent: 0, subTotal: 800, grandTotal: 800, deliveryStatus: "not_delivered" },
      ],
    });
    stockRow = await db.query(`SELECT stock, godown_stocks FROM products WHERE id = 'p_dhal'`);
    assert.equal(Number(stockRow.rows[0].stock), 50, "Switching GRN back to Not Received must revert stock to 50");
  } finally {
    await db.close();
  }

  // 4. SSR + source assertions: GRN History shows NOT RECEIVED and Delivery Note History shows NOT DELIVERED
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };
  (globalThis as any).window = globalThis;

  const { default: PurchasePage } = await import("../../frontend/src/app/pages/PurchasePage.tsx");
  const { default: SalesPage } = await import("../../frontend/src/app/pages/SalesPage.tsx");

  const products: any[] = [
    { id: "p_dhal", name: "MASOOR DHAL", category: "Dhal", unit: "kg", buyPrice: 20, sellPrice: 30, stock: 50, godownStocks: { CGD: 50 }, isPerishable: false, expiryDays: 0 },
  ];

  const grnHtml = renderToStaticMarkup(
    React.createElement(PurchasePage, {
      products,
      suppliers: [],
      customers: [],
      entries: [
        {
          id: "grn_ui_1",
          invoiceNo: "GRN-PUR-700001",
          type: "in",
          subType: "grn",
          date: "2026-12-27",
          partner: "MWI TRADERS",
          deliveryStatus: "not_delivered",
          items: [{ productId: "p_dhal", godown: "CGD", quantity: 40, pricePerUnit: 20, gstPercent: 0, subTotal: 800, grandTotal: 800, deliveryStatus: "not_delivered" }],
        } as any,
      ],
      activeCompanyId: "city_sales",
      transactionType: "grn",
      paymentType: "cash",
      setPaymentType: () => {},
      isInvoiceOpen: false,
      onAddEntry: async () => null,
      onAddSupplier: async () => null,
      viewMode: "history",
      setViewMode: () => {},
    })
  );
  assert.ok(grnHtml.includes("✕ NOT RECEIVED (0/1)"), "GRN History must display ✕ NOT RECEIVED (0/1) for freshly billed purchase");

  const dnHtml = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products,
      suppliers: [],
      customers: [],
      entries: [
        {
          id: "dn_ui_1",
          invoiceNo: "DN-INV-700001",
          type: "out",
          subType: "delivery_note",
          date: "2026-12-27",
          partner: "CASH",
          deliveryStatus: "not_delivered",
          items: [{ productId: "p_dhal", godown: "CGD", quantity: 10, pricePerUnit: 30, gstPercent: 0, subTotal: 300, grandTotal: 300, deliveryStatus: "not_delivered" }],
        } as any,
      ],
      activeCompanyId: "city_sales",
      transactionType: "delivery_note",
      paymentType: "cash",
      setPaymentType: () => {},
      isInvoiceOpen: false,
      onAddEntry: async () => null,
      onAddCustomer: async () => null,
      viewMode: "history",
      setViewMode: () => {},
    })
  );
  assert.ok(dnHtml.includes("✕ NOT DELIVERED (0/1)"), "Delivery Note History must display ✕ NOT DELIVERED (0/1) for freshly billed sale");

  const appSrc = fs.readFileSync(path.join(process.cwd(), "frontend/src/app/App.tsx"), "utf8");
  const purSrc = fs.readFileSync(path.join(process.cwd(), "frontend/src/app/pages/PurchasePage.tsx"), "utf8");
  assert.equal(appSrc.includes('const dStatus = newEntry.deliveryStatus || "delivered"'), false, "App must never default auto-GRN to delivered");
  assert.equal(purSrc.includes('editingEntryRecord?.deliveryStatus || "delivered"'), false, "PurchasePage must never default new Purchase Bill to delivered");
});
