import test from "node:test";
import assert from "node:assert/strict";
import {
  computeHeldStockSummary,
  getPullableQuotations,
  isQuotationBilled,
  isQuotationCancelled,
  getUsedQuotationRefs,
} from "../../frontend/src/app/utils/quotationHoldUtils.ts";
import {
  computeServerHeldStock,
} from "../db/mappers.ts";

const products: any[] = [
  {
    id: "p_cardamom",
    name: "Green Cardamom",
    category: "Spices",
    unit: "kg",
    buyPrice: 120,
    sellPrice: 160,
    isPerishable: false,
    expiryDays: 0,
    stock: 100,
    godownStocks: { CGD: 100 },
  },
  {
    id: "p_rice",
    name: "Basmati Rice",
    category: "Other",
    unit: "kg",
    buyPrice: 20,
    sellPrice: 30,
    isPerishable: false,
    expiryDays: 0,
    stock: 250,
    godownStocks: { CGD: 250 },
  },
];

test("Active holdStock quotation reserves product qty and blocks other billing", () => {
  const entries: any[] = [
    {
      id: "qtn_1",
      invoiceNo: "QTN-100001",
      type: "out",
      subType: "quotation",
      date: "2026-12-12",
      partner: "Customer A",
      holdStock: true,
      quotationStatus: "active",
      items: [
        { productId: "p_cardamom", godown: "CGD", quantity: 70, pricePerUnit: 160, gstPercent: 0, subTotal: 11200, grandTotal: 11200 },
      ],
    },
  ];

  // For another bill (no quotation pulled): 70 kg is held, only 30 kg free
  const summaryOther = computeHeldStockSummary(entries, products, { fallbackGodown: "CGD" });
  assert.equal(summaryOther.getHeldQty("p_cardamom", "CGD"), 70);
  assert.equal(summaryOther.activeHoldingCount, 1);
  assert.deepEqual(summaryOther.getHoldingQuotations("p_cardamom", "CGD").map((h) => h.refNo), ["QTN-100001"]);

  // Server helper agrees identically
  const serverHold = computeServerHeldStock(entries, products);
  assert.equal(serverHold.heldByKey.get("p_cardamom::CGD"), 70);

  // Pullable quotations includes QTN-100001
  assert.deepEqual(getPullableQuotations(entries).map((q) => q.id), ["qtn_1"]);
});

test("Pulling the quotation in Sales Billing unlocks its own held stock while keeping other quotations locked", () => {
  const entries: any[] = [
    {
      id: "qtn_1",
      invoiceNo: "QTN-100001",
      type: "out",
      subType: "quotation",
      date: "2026-12-12",
      partner: "Customer A",
      holdStock: true,
      quotationStatus: "active",
      items: [
        { productId: "p_cardamom", godown: "CGD", quantity: 60, pricePerUnit: 160, gstPercent: 0, subTotal: 9600, grandTotal: 9600 },
      ],
    },
    {
      id: "qtn_2",
      invoiceNo: "QTN-100002",
      type: "out",
      subType: "quotation",
      date: "2026-12-12",
      partner: "Customer B",
      holdStock: true,
      quotationStatus: "active",
      items: [
        { productId: "p_cardamom", godown: "CGD", quantity: 25, pricePerUnit: 160, gstPercent: 0, subTotal: 4000, grandTotal: 4000 },
      ],
    },
  ];

  // Pulling qtn_1 releases qtn_1's 60 kg for qtn_1's bill, while qtn_2's 25 kg remains held!
  const summaryPullingQ1 = computeHeldStockSummary(entries, products, {
    excludeQuotationId: "qtn_1",
    fallbackGodown: "CGD",
  });
  assert.equal(summaryPullingQ1.getHeldQty("p_cardamom", "CGD"), 25);
  assert.deepEqual(summaryPullingQ1.getHoldingQuotations("p_cardamom", "CGD").map((h) => h.refNo), ["QTN-100002"]);

  const serverPullingQ1 = computeServerHeldStock(entries, products, "qtn_1", "QTN-100001");
  assert.equal(serverPullingQ1.heldByKey.get("p_cardamom::CGD"), 25);
});

test("Cancelling a quotation immediately releases held stock and removes it from Pull Quotation", () => {
  const entries: any[] = [
    {
      id: "qtn_1",
      invoiceNo: "QTN-100001",
      type: "out",
      subType: "quotation",
      date: "2026-12-12",
      partner: "Customer A",
      holdStock: false,
      isCancelled: true,
      quotationStatus: "cancelled",
      cancelledAt: "2026-12-12T10:00:00.000Z",
      items: [
        { productId: "p_cardamom", godown: "CGD", quantity: 70, pricePerUnit: 160, gstPercent: 0, subTotal: 11200, grandTotal: 11200 },
      ],
    },
    // Even if an older record somehow kept holdStock: true alongside isCancelled: true, cancelled wins!
    {
      id: "qtn_2",
      invoiceNo: "QTN-100002",
      type: "out",
      subType: "quotation",
      date: "2026-12-12",
      partner: "Customer B",
      holdStock: true,
      isCancelled: true,
      quotationStatus: "cancelled",
      items: [
        { productId: "p_cardamom", godown: "CGD", quantity: 30, pricePerUnit: 160, gstPercent: 0, subTotal: 4800, grandTotal: 4800 },
      ],
    },
  ];

  assert.equal(isQuotationCancelled(entries[0]), true);
  assert.equal(isQuotationCancelled(entries[1]), true);
  assert.equal(getPullableQuotations(entries).length, 0);

  const summary = computeHeldStockSummary(entries, products, { fallbackGodown: "CGD" });
  assert.equal(summary.getHeldQty("p_cardamom", "CGD"), 0);
  assert.equal(summary.activeHoldingCount, 0);

  const serverHold = computeServerHeldStock(entries, products);
  assert.equal(serverHold.heldByKey.get("p_cardamom::CGD") || 0, 0);
});

test("Converting quotation to Sales Bill releases quotation hold and removes it from Pull Quotation", () => {
  const entries: any[] = [
    {
      id: "qtn_1",
      invoiceNo: "QTN-100001",
      type: "out",
      subType: "quotation",
      date: "2026-12-12",
      partner: "Customer A",
      holdStock: true,
      quotationStatus: "active",
      items: [
        { productId: "p_cardamom", godown: "CGD", quantity: 70, pricePerUnit: 160, gstPercent: 0, subTotal: 11200, grandTotal: 11200 },
      ],
    },
    {
      id: "inv_1",
      invoiceNo: "INV-200001",
      type: "out",
      subType: "billing",
      date: "2026-12-12",
      partner: "Customer A",
      quotationNo: "QTN-100001",
      pulledQuotationId: "qtn_1",
      items: [
        { productId: "p_cardamom", godown: "CGD", quantity: 70, pricePerUnit: 160, gstPercent: 0, subTotal: 11200, grandTotal: 11200 },
      ],
    },
  ];

  const used = getUsedQuotationRefs(entries);
  assert.equal(isQuotationBilled(entries[0], used), true);
  assert.equal(getPullableQuotations(entries).length, 0);
  assert.equal(computeHeldStockSummary(entries, products, { fallbackGodown: "CGD" }).getHeldQty("p_cardamom", "CGD"), 0);
  assert.equal(computeServerHeldStock(entries, products).heldByKey.get("p_cardamom::CGD") || 0, 0);
});

test("Packing multiplier (e.g., 25KG BAG) is applied accurately to held stock", () => {
  const entries: any[] = [
    {
      id: "qtn_bag",
      invoiceNo: "QTN-100009",
      type: "out",
      subType: "quotation",
      date: "2026-12-12",
      partner: "Wholesale Co",
      holdStock: true,
      quotationStatus: "active",
      items: [
        { productId: "p_rice", godown: "CGD", quantity: 4, packingType: "25KG BAG", pricePerUnit: 750, gstPercent: 0, subTotal: 3000, grandTotal: 3000 },
      ],
    },
  ];

  // 4 x 25kg bag = 100 kg held
  assert.equal(computeHeldStockSummary(entries, products, { fallbackGodown: "CGD" }).getHeldQty("p_rice", "CGD"), 100);
  assert.equal(computeServerHeldStock(entries, products).heldByKey.get("p_rice::CGD"), 100);
});

test("Non-holding quotation (holdStock: false) does not lock stock", () => {
  const entries: any[] = [
    {
      id: "qtn_nohold",
      invoiceNo: "QTN-100010",
      type: "out",
      subType: "quotation",
      date: "2026-12-12",
      partner: "Walk-in",
      holdStock: false,
      quotationStatus: "active",
      items: [
        { productId: "p_cardamom", godown: "CGD", quantity: 50, pricePerUnit: 160, gstPercent: 0, subTotal: 8000, grandTotal: 8000 },
      ],
    },
  ];

  assert.equal(getPullableQuotations(entries).length, 1);
  assert.equal(computeHeldStockSummary(entries, products, { fallbackGodown: "CGD" }).getHeldQty("p_cardamom", "CGD"), 0);
  assert.equal(computeServerHeldStock(entries, products).heldByKey.get("p_cardamom::CGD") || 0, 0);
});

test("Only Sales Quotation bypasses zero-stock blocking while Billing, Delivery Note, and Stock Transfer still enforce stock checks", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const salesSrc = fs.readFileSync(path.resolve("frontend/src/app/pages/SalesPage.tsx"), "utf8");
  const appSrc = fs.readFileSync(path.resolve("frontend/src/app/App.tsx"), "utf8");
  const dbSrc = fs.readFileSync(path.resolve("backend/db/database.ts"), "utf8");

  assert.equal(
    salesSrc.includes('transactionType !== "quotation" || holdStock'),
    false,
    "SalesPage must never block zero-stock items in Sales Quotation even when Hold Stock is ON"
  );
  assert.ok(
    salesSrc.includes('batches.length === 0 && transactionType === "quotation"'),
    "SalesPage must still offer company godowns for zero-stock items in Sales Quotation"
  );
  assert.equal(
    appSrc.includes('newEntry.subType !== "quotation" || Boolean(newEntry.holdStock)'),
    false,
    "App.handleAddEntry must not block zero-stock Sales Quotations"
  );
  assert.ok(
    appSrc.includes('newEntry.subType !== "quotation"'),
    "App.handleAddEntry must still validate outbound stock on Billing, Delivery Note, and Stock Transfer"
  );
  assert.equal(
    dbSrc.includes('subTypeLower !== "quotation" || Boolean((entryData as any).holdStock)'),
    false,
    "Database.addEntryWithClient must not reject zero-stock Sales Quotations"
  );
  assert.ok(
    dbSrc.includes('subTypeLower !== "quotation"'),
    "Database.addEntryWithClient must still enforce held-stock checks on non-quotation outbound entries"
  );
});
