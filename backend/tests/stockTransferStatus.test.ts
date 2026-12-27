import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";
import { getStockTransferLegStatus } from "../../frontend/src/app/utils/stockTransferStatus.ts";
import { buildStockIndexFromEntries } from "../db/mappers.ts";
import { Database } from "../db/database.ts";

test("getStockTransferLegStatus resolves dual-leg and legacy stock transfers accurately", () => {
  // New transfer: explicitly not delivered & not received
  const fresh = getStockTransferLegStatus({
    subType: "stock_transfer",
    fromGodown: "CGD",
    targetGodown: "CGP",
    sourceDeliveryStatus: "not_delivered",
    destinationReceiveStatus: "not_received",
  });
  assert.equal(fresh.hasExplicitLegStatus, true);
  assert.equal(fresh.isSourceDelivered, false);
  assert.equal(fresh.isDestinationReceived, false);
  assert.equal(fresh.overallDeliveryStatus, "not_delivered");
  assert.equal(fresh.fromGodown, "CGD");
  assert.equal(fresh.toGodown, "CGP");

  // Source delivered, destination not yet received (in transit)
  const inTransit = getStockTransferLegStatus({
    subType: "stock_transfer",
    fromGodown: "CGD",
    targetGodown: "CGP",
    sourceDeliveryStatus: "delivered",
    destinationReceiveStatus: "not_received",
  });
  assert.equal(inTransit.isSourceDelivered, true);
  assert.equal(inTransit.isDestinationReceived, false);
  assert.equal(inTransit.overallDeliveryStatus, "not_delivered");

  // Both legs complete
  const completed = getStockTransferLegStatus({
    subType: "stock_transfer",
    fromGodown: "CGD",
    targetGodown: "CGP",
    sourceDeliveryStatus: "delivered",
    destinationReceiveStatus: "received",
  });
  assert.equal(completed.isSourceDelivered, true);
  assert.equal(completed.isDestinationReceived, true);
  assert.equal(completed.overallDeliveryStatus, "delivered");

  // Legacy transfer without explicit leg fields stays delivered + received (preserves historical balances)
  const legacy = getStockTransferLegStatus({
    subType: "stock_transfer",
    partner: "[GODOWN TRANSFER] Godown #CGD ➔ Godown #CGP",
  });
  assert.equal(legacy.hasExplicitLegStatus, false);
  assert.equal(legacy.isSourceDelivered, true);
  assert.equal(legacy.isDestinationReceived, true);
  assert.equal(legacy.fromGodown, "CGD");
  assert.equal(legacy.toGodown, "CGP");
});

test("PostgreSQL backend updates Source Godown on Delivered/Not Delivered and Destination Godown on Received/Not Received independently", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, gst_percent, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      ["p_rice", "BASMATI RICE", "Grains", "kg", 20, 30, 0, JSON.stringify({ CGD: 100, CGP: 10 }), 110]
    );

    const clientLike: any = { query: (sql: string, params?: any[]) => db.query(sql, params) };

    // 1. Create Stock Transfer: 2 x 25KG BAG (= 50 kg) from CGD -> CGP, initially Not Delivered & Not Received
    const created = await Database.addEntryWithClient(clientLike, {
      id: "trn_1",
      invoiceNo: "TRN-100001",
      type: "out",
      subType: "stock_transfer",
      date: "2026-12-27",
      partner: "[GODOWN TRANSFER] Godown #CGD ➔ Godown #CGP",
      fromGodown: "CGD",
      targetGodown: "CGP",
      sourceDeliveryStatus: "not_delivered",
      destinationReceiveStatus: "not_received",
      deliveryStatus: "not_delivered",
      items: [
        {
          productId: "p_rice",
          godown: "CGD",
          targetGodown: "CGP",
          quantity: 2,
          packingType: "25KG BAG",
          pricePerUnit: 0,
          gstPercent: 0,
          subTotal: 0,
          grandTotal: 0,
        },
      ],
    } as any);
    assert.equal((created as any).sourceDeliveryStatus, "not_delivered");
    assert.equal((created as any).destinationReceiveStatus, "not_received");

    const getStock = async () => {
      const r = await db.query(`SELECT stock, godown_stocks FROM products WHERE id = 'p_rice'`);
      return { stock: Number(r.rows[0].stock), godowns: r.rows[0].godown_stocks as Record<string, number> };
    };

    // Before clicking any button: CGD = 100, CGP = 10
    let st = await getStock();
    assert.equal(st.godowns.CGD, 100);
    assert.equal(st.godowns.CGP, 10);

    // 2. Source Godown marks DELIVERED -> CGD deducts 50 kg (100 -> 50), CGP stays 10 (in transit!)
    await Database.updateEntryWithClient(clientLike, "trn_1", {
      sourceDeliveryStatus: "delivered",
      destinationReceiveStatus: "not_received",
      deliveryStatus: "not_delivered",
    } as any);
    st = await getStock();
    assert.equal(st.godowns.CGD, 50, "Source Godown CGD must deduct 50 kg when marked Delivered");
    assert.equal(st.godowns.CGP, 10, "Destination Godown CGP must remain 10 kg until marked Received");

    // 3. Destination Godown marks RECEIVED -> CGP adds 50 kg (10 -> 60), CGD stays 50, total = 110
    await Database.updateEntryWithClient(clientLike, "trn_1", {
      sourceDeliveryStatus: "delivered",
      destinationReceiveStatus: "received",
      deliveryStatus: "delivered",
    } as any);
    st = await getStock();
    assert.equal(st.godowns.CGD, 50);
    assert.equal(st.godowns.CGP, 60, "Destination Godown CGP must add 50 kg when marked Received");
    assert.equal(st.stock, 110);

    // 4. Destination Godown reverts to NOT RECEIVED -> CGP reverses 50 kg (60 -> 10), CGD stays 50
    await Database.updateEntryWithClient(clientLike, "trn_1", {
      sourceDeliveryStatus: "delivered",
      destinationReceiveStatus: "not_received",
      deliveryStatus: "not_delivered",
    } as any);
    st = await getStock();
    assert.equal(st.godowns.CGD, 50);
    assert.equal(st.godowns.CGP, 10, "Destination Godown CGP must reverse 50 kg when marked Not Received");

    // 5. Source Godown reverts to NOT DELIVERED -> CGD restores 50 kg (50 -> 100), CGP stays 10
    await Database.updateEntryWithClient(clientLike, "trn_1", {
      sourceDeliveryStatus: "not_delivered",
      destinationReceiveStatus: "not_received",
      deliveryStatus: "not_delivered",
    } as any);
    st = await getStock();
    assert.equal(st.godowns.CGD, 100, "Source Godown CGD must restore 50 kg when marked Not Delivered");
    assert.equal(st.godowns.CGP, 10);
    assert.equal(st.stock, 110);

    // 6. Legacy transfer (no explicit leg status) still moves both godowns in buildStockIndexFromEntries
    const legacyIdx = buildStockIndexFromEntries(
      [
        {
          id: "trn_legacy",
          type: "out",
          subType: "stock_transfer",
          date: "2026-12-20",
          fromGodown: "CGD",
          targetGodown: "CGP",
          items: [{ productId: "p_rice", godown: "CGD", targetGodown: "CGP", quantity: 15 } as any],
        } as any,
      ],
      [{ id: "p_rice", unit: "kg" } as any]
    );
    assert.equal(legacyIdx.byProductGodown.get("p_rice")?.get("CGD"), -15);
    assert.equal(legacyIdx.byProductGodown.get("p_rice")?.get("CGP"), 15);
  } finally {
    await db.close();
  }
});

test("SSR SalesPage Stock Transfer History renders Source (Delivered / Not Delivered) and Destination (Received / Not Received) buttons", async () => {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };
  (globalThis as any).window = globalThis;

  const { default: SalesPage } = await import("../../frontend/src/app/pages/SalesPage.tsx");

  const products: any[] = [
    {
      id: "p_rice",
      name: "BASMATI RICE",
      category: "Grains",
      unit: "kg",
      buyPrice: 20,
      sellPrice: 30,
      stock: 110,
      godownStocks: { CGD: 100, CGP: 10 },
      isPerishable: false,
      expiryDays: 0,
    },
  ];

  const entries: any[] = [
    {
      id: "trn_ui_1",
      invoiceNo: "TRN-500001",
      type: "out",
      subType: "stock_transfer",
      date: "2026-12-27",
      partner: "[GODOWN TRANSFER] Godown #CGD ➔ Godown #CGP",
      fromGodown: "CGD",
      targetGodown: "CGP",
      sourceDeliveryStatus: "delivered",
      destinationReceiveStatus: "not_received",
      deliveryStatus: "not_delivered",
      items: [
        { productId: "p_rice", godown: "CGD", targetGodown: "CGP", quantity: 10, pricePerUnit: 0, gstPercent: 0, subTotal: 0, grandTotal: 0 },
      ],
    },
  ];

  const html = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products,
      customers: [],
      suppliers: [],
      entries,
      activeCompanyId: "city_sales",
      transactionType: "stock_transfer",
      paymentType: "cash",
      setPaymentType: () => {},
      isInvoiceOpen: false,
      onAddEntry: async () => null,
      onAddCustomer: async () => null,
      onUpdateStockTransferStatus: () => {},
      viewMode: "history",
      setViewMode: () => {},
    })
  );

  assert.ok(html.includes("Source Godown"), "Stock Transfer History must have Source Godown column");
  assert.ok(html.includes("Destination Godown"), "Stock Transfer History must have Destination Godown column");
  assert.ok(html.includes("From: Godown CGD"), "Source Godown cell must display source godown code");
  assert.ok(html.includes("To: Godown CGP"), "Destination Godown cell must display destination godown code");
  assert.ok(html.includes("✓ Delivered"), "Source Godown cell must render Delivered button");
  assert.ok(html.includes("✕ Not Delivered"), "Source Godown cell must render Not Delivered button");
  assert.ok(html.includes("✓ Received"), "Destination Godown cell must render Received button");
  assert.ok(html.includes("✕ Not Received"), "Destination Godown cell must render Not Received button");
});
