import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";
import {
  SALES_BILL_HOLD_DURATION_MS,
  SALES_BILL_HOLD_HOURS,
  computeHeldStockSummary,
  getSalesBillHoldStatus,
} from "../../frontend/src/app/utils/quotationHoldUtils.ts";
import { computeProductGodownBatches } from "../../frontend/src/app/utils/appUtils.ts";
import { computeServerHeldStock } from "../db/mappers.ts";
import { Database } from "../db/database.ts";

const ONE_HOUR_MS = 60 * 60 * 1000;
const BASE_NOW = Date.parse("2026-12-27T10:00:00.000Z");

const products: any[] = [
  {
    id: "p_onion",
    name: "RED ONION",
    category: "Vegetables",
    unit: "kg",
    buyPrice: 12,
    sellPrice: 18,
    isPerishable: false,
    expiryDays: 0,
    stock: 100,
    godownStocks: { CGD: 100 },
  },
  {
    id: "p_rice",
    name: "BASMATI RICE",
    category: "Grains",
    unit: "kg",
    buyPrice: 20,
    sellPrice: 30,
    isPerishable: false,
    expiryDays: 0,
    stock: 200,
    godownStocks: { CGD: 200 },
  },
];

test("Posted Cash and Credit Sales Bills hold product qty (including packing multiplier) for 6 hours and auto-release after 6 hours", () => {
  assert.equal(SALES_BILL_HOLD_HOURS, 6);
  assert.equal(SALES_BILL_HOLD_DURATION_MS, 6 * ONE_HOUR_MS);

  const cashBill: any = {
    id: "entry_cash_1",
    invoiceNo: "INV-100001",
    type: "out",
    subType: "billing",
    paymentType: "cash",
    date: "2026-12-27",
    partner: "CASH",
    deliveryStatus: "not_delivered",
    createdAt: new Date(BASE_NOW).toISOString(),
    holdExpiresAt: new Date(BASE_NOW + SALES_BILL_HOLD_DURATION_MS).toISOString(),
    companyId: "city_sales",
    items: [
      { productId: "p_onion", godown: "CGD", quantity: 60, pricePerUnit: 18, gstPercent: 0, subTotal: 1080, grandTotal: 1080 },
    ],
  };

  // Auto-generated Delivery Note must NEVER double-hold on top of the Sales Bill
  const cashDn: any = {
    ...cashBill,
    id: "entry_dn_cash_1",
    invoiceNo: "DN-INV-100001",
    billedInvoiceNo: "INV-100001",
    subType: "delivery_note",
    note: "Auto-generated Delivery Note for Sales Bill #INV-100001",
  };

  const creditBill: any = {
    id: "entry_credit_1",
    invoiceNo: "INV-100002",
    type: "out",
    subType: "billing",
    paymentType: "credit",
    date: "2026-12-27",
    partner: "HAFIL INVESTMENT",
    deliveryStatus: "not_delivered",
    createdAt: new Date(BASE_NOW).toISOString(),
    holdExpiresAt: new Date(BASE_NOW + SALES_BILL_HOLD_DURATION_MS).toISOString(),
    companyId: "city_sales",
    items: [
      // 3 x 25KG BAG = 75 kg held in base units
      { productId: "p_rice", godown: "CGD", quantity: 3, packingType: "25KG BAG", pricePerUnit: 750, gstPercent: 0, subTotal: 2250, grandTotal: 2250 },
    ],
  };

  const entries = [cashBill, cashDn, creditBill];

  // Immediately after posting (0h): both Cash & Credit bills hold stock; DN does NOT double-hold
  const at0h = computeHeldStockSummary(entries, products, {
    fallbackGodown: "CGD",
    activeCompanyId: "city_sales",
    nowMs: BASE_NOW + 1000,
  });
  assert.equal(at0h.getHeldQty("p_onion", "CGD"), 60, "Cash bill must hold exactly 60 kg (not 120 kg)");
  assert.equal(at0h.getHeldQty("p_rice", "CGD"), 75, "Credit bill with 3 x 25KG BAG must hold 75 kg");
  assert.equal(at0h.getHoldingQuotations("p_onion", "CGD")[0]?.sourceType, "sales_bill");
  assert.equal(at0h.getHoldingQuotations("p_rice", "CGD")[0]?.sourceType, "sales_bill");

  // Server helper agrees identically
  const serverAt0h = computeServerHeldStock(entries, products, undefined, undefined, { nowMs: BASE_NOW + 1000 });
  assert.equal(serverAt0h.heldByKey.get("p_onion::CGD"), 60);
  assert.equal(serverAt0h.heldByKey.get("p_rice::CGD"), 75);

  // At 5h 59m: still held!
  const at5h59m = computeHeldStockSummary(entries, products, {
    fallbackGodown: "CGD",
    activeCompanyId: "city_sales",
    nowMs: BASE_NOW + SALES_BILL_HOLD_DURATION_MS - 60_000,
  });
  assert.equal(at5h59m.getHeldQty("p_onion", "CGD"), 60);
  assert.equal(at5h59m.getHeldQty("p_rice", "CGD"), 75);

  // Batch calculation reduces available qty by held qty (100 - 60 = 40)
  const batchesAt5h = computeProductGodownBatches(
    products[0],
    entries,
    ["CGD"],
    [],
    "city_sales",
    undefined,
    undefined,
    BASE_NOW + 5 * ONE_HOUR_MS
  );
  assert.equal(batchesAt5h[0]?.availableQty, 40);
  assert.equal(batchesAt5h[0]?.heldQty, 60);

  // Editing the same bill (excludeEntryId) does not self-block
  const editingSelf = computeHeldStockSummary(entries, products, {
    fallbackGodown: "CGD",
    activeCompanyId: "city_sales",
    excludeEntryId: "entry_cash_1",
    nowMs: BASE_NOW + 1000,
  });
  assert.equal(editingSelf.getHeldQty("p_onion", "CGD"), 0);
  assert.equal(editingSelf.getHeldQty("p_rice", "CGD"), 75);

  // At exactly 6h (and 6h + 1m): hold AUTOMATICALLY releases even though still not_delivered
  for (const elapsed of [SALES_BILL_HOLD_DURATION_MS, SALES_BILL_HOLD_DURATION_MS + 60_000]) {
    const after6h = computeHeldStockSummary(entries, products, {
      fallbackGodown: "CGD",
      activeCompanyId: "city_sales",
      nowMs: BASE_NOW + elapsed,
    });
    assert.equal(after6h.getHeldQty("p_onion", "CGD"), 0, "Cash bill hold must release after 6h");
    assert.equal(after6h.getHeldQty("p_rice", "CGD"), 0, "Credit bill hold must release after 6h");

    const serverAfter6h = computeServerHeldStock(entries, products, undefined, undefined, {
      nowMs: BASE_NOW + elapsed,
    });
    assert.equal(serverAfter6h.heldByKey.get("p_onion::CGD") || 0, 0);
    assert.equal(serverAfter6h.heldByKey.get("p_rice::CGD") || 0, 0);

    const dnStatus = getSalesBillHoldStatus(cashDn, entries, BASE_NOW + elapsed);
    assert.equal(dnStatus.isHolding, false);
    assert.equal(dnStatus.isExpired, true);
  }
});

test("Partial and full delivery in Delivery Note immediately releases delivered item hold without double-counting", () => {
  const multiBill: any = {
    id: "entry_multi_1",
    invoiceNo: "INV-200001",
    type: "out",
    subType: "billing",
    paymentType: "cash",
    date: "2026-12-27",
    partner: "CASH",
    deliveryStatus: "not_delivered",
    createdAt: new Date(BASE_NOW).toISOString(),
    holdExpiresAt: new Date(BASE_NOW + SALES_BILL_HOLD_DURATION_MS).toISOString(),
    items: [
      { productId: "p_onion", godown: "CGD", quantity: 40, pricePerUnit: 18, gstPercent: 0, subTotal: 720, grandTotal: 720, deliveryStatus: "not_delivered" },
      { productId: "p_rice", godown: "CGD", quantity: 50, pricePerUnit: 30, gstPercent: 0, subTotal: 1500, grandTotal: 1500, deliveryStatus: "not_delivered" },
    ],
  };

  // Warehouse marks Line 0 (onion) Delivered in Delivery Note while Line 1 (rice) stays not_delivered
  const partialDn: any = {
    ...multiBill,
    id: "entry_dn_multi_1",
    invoiceNo: "DN-INV-200001",
    billedInvoiceNo: "INV-200001",
    subType: "delivery_note",
    deliveryStatus: "not_delivered",
    items: [
      { ...multiBill.items[0], deliveryStatus: "delivered" },
      { ...multiBill.items[1], deliveryStatus: "not_delivered" },
    ],
  };

  const partialSummary = computeHeldStockSummary([multiBill, partialDn], products, {
    fallbackGodown: "CGD",
    nowMs: BASE_NOW + ONE_HOUR_MS,
  });
  assert.equal(partialSummary.getHeldQty("p_onion", "CGD"), 0, "Delivered line must release hold immediately");
  assert.equal(partialSummary.getHeldQty("p_rice", "CGD"), 50, "Undelivered line must remain held");

  const serverPartial = computeServerHeldStock([multiBill, partialDn], products, undefined, undefined, {
    nowMs: BASE_NOW + ONE_HOUR_MS,
  });
  assert.equal(serverPartial.heldByKey.get("p_onion::CGD") || 0, 0);
  assert.equal(serverPartial.heldByKey.get("p_rice::CGD"), 50);

  // Now warehouse delivers Line 1 as well -> all delivered, 100% hold released!
  const fullDn: any = {
    ...partialDn,
    deliveryStatus: "delivered",
    items: [
      { ...multiBill.items[0], deliveryStatus: "delivered" },
      { ...multiBill.items[1], deliveryStatus: "delivered" },
    ],
  };
  const fullSummary = computeHeldStockSummary([multiBill, fullDn], products, {
    fallbackGodown: "CGD",
    nowMs: BASE_NOW + ONE_HOUR_MS,
  });
  assert.equal(fullSummary.getHeldQty("p_onion", "CGD"), 0);
  assert.equal(fullSummary.getHeldQty("p_rice", "CGD"), 0);

  const statusAfterFull = getSalesBillHoldStatus(fullDn, [multiBill, fullDn], BASE_NOW + ONE_HOUR_MS);
  assert.equal(statusAfterFull.isDelivered, true);
  assert.equal(statusAfterFull.isHolding, false);
  assert.equal(statusAfterFull.isExpired, false);
});

test("Sales Bill converted from an already-delivered standalone Delivery Note does NOT double-hold stock", () => {
  const deliveredDn: any = {
    id: "dn_standalone_1",
    invoiceNo: "DN-555555",
    type: "out",
    subType: "delivery_note",
    date: "2026-12-27",
    partner: "HAFIL INVESTMENT",
    deliveryStatus: "delivered",
    items: [
      { productId: "p_onion", godown: "CGD", quantity: 30, pricePerUnit: 0, gstPercent: 0, subTotal: 0, grandTotal: 0, deliveryStatus: "delivered" },
    ],
  };
  const billFromDeliveredDn: any = {
    id: "inv_from_dn_1",
    invoiceNo: "INV-555555",
    type: "out",
    subType: "billing",
    paymentType: "credit",
    deliveryNoteNo: "DN-555555",
    date: "2026-12-27",
    partner: "HAFIL INVESTMENT",
    createdAt: new Date(BASE_NOW).toISOString(),
    holdExpiresAt: new Date(BASE_NOW + SALES_BILL_HOLD_DURATION_MS).toISOString(),
    items: [
      { productId: "p_onion", godown: "CGD", quantity: 30, pricePerUnit: 18, gstPercent: 0, subTotal: 540, grandTotal: 540 },
    ],
  };

  const summary = computeHeldStockSummary([deliveredDn, billFromDeliveredDn], products, {
    fallbackGodown: "CGD",
    nowMs: BASE_NOW + 1000,
  });
  assert.equal(summary.getHeldQty("p_onion", "CGD"), 0);
  assert.equal(
    computeServerHeldStock([deliveredDn, billFromDeliveredDn], products, undefined, undefined, { nowMs: BASE_NOW + 1000 })
      .heldByKey.get("p_onion::CGD") || 0,
    0
  );
});

test("PostgreSQL backend holds Cash & Credit Sales Bills until DN Delivered (with atomic sync) and releases automatically after 6 hours", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, gst_percent, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9), ($10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [
        "p_onion", "RED ONION", "Vegetables", "kg", 12, 18, 0, JSON.stringify({ CGD: 100 }), 100,
        "p_rice", "BASMATI RICE", "Grains", "kg", 20, 30, 0, JSON.stringify({ CGD: 50 }), 50,
      ]
    );

    const clientLike: any = { query: (sql: string, params?: any[]) => db.query(sql, params) };

    // 1. Post CASH Sales Bill for 70/100 kg Onion + auto-generated Delivery Note
    const cashBill = await Database.addEntryWithClient(clientLike, {
      id: "entry_cash_bill_1",
      invoiceNo: "INV-800001",
      type: "out",
      subType: "billing",
      paymentType: "cash",
      date: "2026-12-27",
      partner: "CASH",
      subTotal: 1260,
      grandTotal: 1260,
      items: [
        { productId: "p_onion", godown: "CGD", quantity: 70, pricePerUnit: 18, gstPercent: 0, subTotal: 1260, grandTotal: 1260 },
      ],
    } as any);
    assert.ok((cashBill as any).holdExpiresAt, "Cash Sales Bill must receive 6-hour holdExpiresAt timestamp");
    assert.equal(cashBill.deliveryStatus, "not_delivered");

    // Auto-generated DN for that Cash Bill must insert cleanly without self-blocking
    const cashDn = await Database.addEntryWithClient(clientLike, {
      id: "entry_dn_cash_bill_1",
      invoiceNo: "DN-INV-800001",
      billedInvoiceNo: "INV-800001",
      type: "out",
      subType: "delivery_note",
      paymentType: "cash",
      date: "2026-12-27",
      partner: "CASH",
      note: "Auto-generated Delivery Note for Sales Bill #INV-800001",
      deliveryStatus: "not_delivered",
      subTotal: 1260,
      grandTotal: 1260,
      items: [
        { productId: "p_onion", godown: "CGD", quantity: 70, pricePerUnit: 18, gstPercent: 0, subTotal: 1260, grandTotal: 1260 },
      ],
    } as any);
    assert.equal(cashDn.invoiceNo, "DN-INV-800001");

    // Another customer trying to bill 40 kg (> 30 remaining unheld) MUST BE BLOCKED!
    await assert.rejects(
      () =>
        Database.addEntryWithClient(clientLike, {
          id: "entry_blocked_40",
          invoiceNo: "INV-800002",
          type: "out",
          subType: "billing",
          paymentType: "cash",
          date: "2026-12-27",
          partner: "CASH",
          subTotal: 720,
          grandTotal: 720,
          items: [
            { productId: "p_onion", godown: "CGD", quantity: 40, pricePerUnit: 18, gstPercent: 0, subTotal: 720, grandTotal: 720 },
          ],
        } as any),
      /pending Sales Bill\(s\) awaiting delivery \(6h hold\)/i
    );

    // Billing the exact remaining 30 kg unheld MUST SUCCEED!
    const bill30 = await Database.addEntryWithClient(clientLike, {
      id: "entry_ok_30",
      invoiceNo: "INV-800003",
      type: "out",
      subType: "billing",
      paymentType: "credit",
      date: "2026-12-27",
      partner: "ISLAND MART",
      subTotal: 540,
      grandTotal: 540,
      items: [
        { productId: "p_onion", godown: "CGD", quantity: 30, pricePerUnit: 18, gstPercent: 0, subTotal: 540, grandTotal: 540 },
      ],
    } as any);
    assert.equal(bill30.invoiceNo, "INV-800003");

    // Now 70 + 30 = 100 kg held -> even 1 kg must be rejected!
    await assert.rejects(
      () =>
        Database.addEntryWithClient(clientLike, {
          id: "entry_blocked_1",
          invoiceNo: "INV-800004",
          type: "out",
          subType: "billing",
          paymentType: "cash",
          date: "2026-12-27",
          partner: "CASH",
          subTotal: 18,
          grandTotal: 18,
          items: [
            { productId: "p_onion", godown: "CGD", quantity: 1, pricePerUnit: 18, gstPercent: 0, subTotal: 18, grandTotal: 18 },
          ],
        } as any),
      /Stock held by pending Sales Bill/i
    );

    // 2. Accept & Mark DN-INV-800001 as DELIVERED -> atomically marks INV-800001 delivered & deducts physical stock once (100 -> 30 kg)
    await Database.updateEntryWithClient(clientLike, "entry_dn_cash_bill_1", {
      deliveryStatus: "delivered",
      items: [
        { productId: "p_onion", godown: "CGD", quantity: 70, pricePerUnit: 18, gstPercent: 0, subTotal: 1260, grandTotal: 1260, deliveryStatus: "delivered" },
      ],
    });

    const billRowAfterDn = await db.query(`SELECT delivery_status FROM stock_entries WHERE id = $1`, ["entry_cash_bill_1"]);
    assert.equal(billRowAfterDn.rows[0]?.delivery_status, "delivered", "Linked Sales Bill must sync to delivered in PostgreSQL");

    const onionProdAfterDn = await db.query(`SELECT stock, godown_stocks FROM products WHERE id = $1`, ["p_onion"]);
    assert.equal(Number(onionProdAfterDn.rows[0]?.stock), 30, "Physical stock must deduct 70 once (100 -> 30), never double-deducted");

    // 3. Post CREDIT Sales Bill for 50/50 kg Rice -> blocks 1 kg -> backdate past 6 hours -> automatically released!
    await Database.addEntryWithClient(clientLike, {
      id: "entry_credit_rice_1",
      invoiceNo: "INV-900001",
      type: "out",
      subType: "billing",
      paymentType: "credit",
      date: "2026-12-27",
      partner: "HAFIL INVESTMENT",
      subTotal: 1500,
      grandTotal: 1500,
      items: [
        { productId: "p_rice", godown: "CGD", quantity: 50, pricePerUnit: 30, gstPercent: 0, subTotal: 1500, grandTotal: 1500 },
      ],
    } as any);

    await assert.rejects(
      () =>
        Database.addEntryWithClient(clientLike, {
          id: "entry_rice_blocked",
          invoiceNo: "INV-900002",
          type: "out",
          subType: "billing",
          paymentType: "cash",
          date: "2026-12-27",
          partner: "CASH",
          subTotal: 30,
          grandTotal: 30,
          items: [
            { productId: "p_rice", godown: "CGD", quantity: 1, pricePerUnit: 30, gstPercent: 0, subTotal: 30, grandTotal: 30 },
          ],
        } as any),
      /pending Sales Bill\(s\) awaiting delivery \(6h hold\)/i
    );

    // Simulate 6 hours + 1 minute passing by backdating created_at & extra.holdExpiresAt
    const sevenHoursAgo = new Date(Date.now() - 7 * ONE_HOUR_MS).toISOString();
    const oneHourAgo = new Date(Date.now() - 1 * ONE_HOUR_MS).toISOString();
    await db.query(
      `UPDATE stock_entries
       SET created_at = $2::timestamptz,
           extra = COALESCE(extra, '{}'::jsonb) || jsonb_build_object('createdAt', $2::text, 'holdExpiresAt', $3::text)
       WHERE id = $1`,
      ["entry_credit_rice_1", sevenHoursAgo, oneHourAgo]
    );

    // Now the 6-hour hold is automatically released -> billing all 50 kg MUST SUCCEED!
    const riceAfter6h = await Database.addEntryWithClient(clientLike, {
      id: "entry_rice_after_6h",
      invoiceNo: "INV-900003",
      type: "out",
      subType: "billing",
      paymentType: "cash",
      date: "2026-12-27",
      partner: "CASH",
      subTotal: 1500,
      grandTotal: 1500,
      items: [
        { productId: "p_rice", godown: "CGD", quantity: 50, pricePerUnit: 30, gstPercent: 0, subTotal: 1500, grandTotal: 1500 },
      ],
    } as any);
    assert.equal(riceAfter6h.invoiceNo, "INV-900003");
  } finally {
    await db.close();
  }
});

test("SSR SalesPage Delivery Note History and Billing History render live 6-hour hold countdown and auto-release badges", async () => {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };
  (globalThis as any).window = globalThis;

  const { default: SalesPage } = await import("../../frontend/src/app/pages/SalesPage.tsx");

  const now = Date.now();
  const activeBill: any = {
    id: "inv_active_hold",
    invoiceNo: "INV-700001",
    type: "out",
    subType: "billing",
    paymentType: "cash",
    date: "2026-12-27",
    partner: "CASH",
    deliveryStatus: "not_delivered",
    createdAt: new Date(now - 30 * 60 * 1000).toISOString(),
    holdExpiresAt: new Date(now + 5.5 * ONE_HOUR_MS).toISOString(),
    grandTotal: 900,
    companyId: "city_sales",
    items: [{ productId: "p_onion", godown: "CGD", quantity: 50, pricePerUnit: 18, gstPercent: 0, subTotal: 900, grandTotal: 900 }],
  };
  const activeDn: any = {
    ...activeBill,
    id: "dn_active_hold",
    invoiceNo: "DN-INV-700001",
    billedInvoiceNo: "INV-700001",
    subType: "delivery_note",
    note: "Auto-generated Delivery Note for Sales Bill #INV-700001",
  };
  const expiredBill: any = {
    id: "inv_expired_hold",
    invoiceNo: "INV-700002",
    type: "out",
    subType: "billing",
    paymentType: "credit",
    date: "2026-12-27",
    partner: "HAFIL INVESTMENT",
    deliveryStatus: "not_delivered",
    createdAt: new Date(now - 7 * ONE_HOUR_MS).toISOString(),
    holdExpiresAt: new Date(now - 1 * ONE_HOUR_MS).toISOString(),
    grandTotal: 1500,
    companyId: "city_sales",
    items: [{ productId: "p_rice", godown: "CGD", quantity: 50, pricePerUnit: 30, gstPercent: 0, subTotal: 1500, grandTotal: 1500 }],
  };
  const expiredDn: any = {
    ...expiredBill,
    id: "dn_expired_hold",
    invoiceNo: "DN-INV-700002",
    billedInvoiceNo: "INV-700002",
    subType: "delivery_note",
    note: "Auto-generated Delivery Note for Sales Bill #INV-700002",
  };

  const dnHtml = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products,
      customers: [],
      suppliers: [],
      entries: [activeBill, activeDn, expiredBill, expiredDn],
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

  assert.ok(dnHtml.includes("Stock Held"), "Delivery Note History must show Stock Held countdown pill for active 6h bill hold");
  assert.ok(dnHtml.includes("6h Hold Released"), "Delivery Note History must show 6h Hold Released badge after 6 hours");

  const billingHtml = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products,
      customers: [],
      suppliers: [],
      entries: [activeBill, activeDn, expiredBill, expiredDn],
      activeCompanyId: "city_sales",
      transactionType: "billing",
      paymentType: "cash",
      setPaymentType: () => {},
      isInvoiceOpen: false,
      onAddEntry: async () => null,
      onAddCustomer: async () => null,
      viewMode: "history",
      setViewMode: () => {},
    })
  );

  assert.ok(billingHtml.includes("HELD ·"), "Sales Billing History must show active hold countdown pill for undelivered bill");
  assert.ok(billingHtml.includes("6h Hold Released"), "Sales Billing History must show 6h Hold Released badge after 6 hours");
});
