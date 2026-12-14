import test from "node:test";
import assert from "node:assert/strict";
import {
  collectAllPhysicalStockGodowns,
  computeGodownOverviewMetrics,
  formatGodownOptionLabel,
  formatISOToDDMMYYYY,
  getExpiryBadgeStatus,
  getProductGodownBreakdown,
  getProductStockForGodown,
  normalizeExpiryToISO,
  normalizePhysicalGodownCode,
  resolveClosingSavedExpiries,
  resolveProductExpiryInfo,
} from "../../frontend/src/app/utils/physicalStockUtils.ts";
import type { Product, StockEntry } from "../../frontend/src/app/types.ts";

const sampleProducts: Product[] = [
  {
    id: "p1",
    name: "Fresh Milk 1L",
    category: "Dairy",
    unit: "pcs",
    buyPrice: 20,
    sellPrice: 25,
    isPerishable: true,
    expiryDays: 30,
    stock: 45,
    godownStocks: { CGD: 25, CGP: 15, CSD: 5 },
  },
  {
    id: "p2",
    name: "Basmati Rice 25kg",
    category: "Grains",
    unit: "bag",
    buyPrice: 400,
    sellPrice: 480,
    isPerishable: false,
    expiryDays: 365,
    stock: 10,
    godownStocks: { "Godown CGU": 6, CSU: 4 },
  },
];

const sampleEntries: StockEntry[] = [
  {
    id: "e1",
    productId: "p1",
    godown: "CGD",
    type: "in",
    quantity: 25,
    pricePerUnit: 20,
    date: "2026-12-01",
    partner: "Dairy Co",
    note: "Purchase",
    items: [
      {
        productId: "p1",
        godown: "CGD",
        quantity: 10,
        pricePerUnit: 20,
        gstPercent: 0,
        subTotal: 200,
        grandTotal: 200,
        expiryDate: "2026-12-25",
      },
      {
        productId: "p1",
        godown: "CGD",
        quantity: 15,
        pricePerUnit: 20,
        gstPercent: 0,
        subTotal: 300,
        grandTotal: 300,
        expiryDate: "2027-01-15",
      },
    ],
  },
  {
    id: "e2",
    productId: "p1",
    godown: "CGP",
    type: "in",
    quantity: 15,
    pricePerUnit: 20,
    date: "2026-12-05",
    partner: "Dairy Co",
    note: "Purchase CGP",
    expiryDate: "10/01/2027",
  },
];

test("collectAllPhysicalStockGodowns merges server, company, product, and entry godowns without dropping any", () => {
  const godowns = collectAllPhysicalStockGodowns({
    serverGodowns: [
      { id: "gdn_1", code: "CGD", name: "City Dry Store" },
      { id: "gdn_2", code: "CGP", name: "City Perishable" },
    ],
    companyGodownCodes: ["CGD", "CGP", "CGU", "CSD", "CSU"],
    products: sampleProducts,
    entries: [
      ...sampleEntries,
      {
        ...sampleEntries[0],
        id: "e3",
        godown: "CUSTOM-9",
        items: undefined,
      },
    ],
  });

  const codes = godowns.map((g) => g.code);
  assert.deepEqual(codes, ["CGD", "CGP", "CGU", "CSD", "CSU", "CUSTOM-9"]);
  assert.equal(godowns[0].name, "City Dry Store");
  assert.equal(godowns[1].name, "City Perishable");
});

test("getProductStockForGodown & getProductGodownBreakdown normalize godown names and display ALL godowns", () => {
  const godowns = collectAllPhysicalStockGodowns({
    companyGodownCodes: ["CGD", "CGP", "CGU", "CSD", "CSU"],
  });

  assert.equal(getProductStockForGodown(sampleProducts[0], "cgd"), 25);
  assert.equal(getProductStockForGodown(sampleProducts[0], "Godown CGP"), 15);
  assert.equal(getProductStockForGodown(sampleProducts[1], "CGU"), 6);
  assert.equal(getProductStockForGodown(sampleProducts[0], "all"), 45);

  const breakdown = getProductGodownBreakdown(sampleProducts[0], godowns);
  assert.deepEqual(
    breakdown.map((b) => [b.code, b.qty]),
    [
      ["CGD", 25],
      ["CGP", 15],
      ["CGU", 0],
      ["CSD", 5],
      ["CSU", 0],
    ]
  );
});

test("computeGodownOverviewMetrics calculates totals per godown accurately", () => {
  const godowns = collectAllPhysicalStockGodowns({
    companyGodownCodes: ["CGD", "CGP", "CGU", "CSD", "CSU"],
  });
  const metrics = computeGodownOverviewMetrics(sampleProducts, godowns);
  const byCode = new Map(metrics.map((m) => [m.code, m]));

  assert.equal(byCode.get("CGD")?.totalQty, 25);
  assert.equal(byCode.get("CGD")?.totalValue, 500);
  assert.equal(byCode.get("CGD")?.stockedItemsCount, 1);

  assert.equal(byCode.get("CGU")?.totalQty, 6);
  assert.equal(byCode.get("CGU")?.totalValue, 2400);
  assert.equal(byCode.get("CGU")?.stockedItemsCount, 1);
});

test("resolveProductExpiryInfo resolves FEFO batch expiry per godown and honors manual/saved overrides", () => {
  // Earliest batch in CGD is 2026-12-25 (and 2027-01-15 is second batch)
  const cgdExp = resolveProductExpiryInfo({
    productId: "p1",
    selectedGodown: "CGD",
    entries: sampleEntries,
  });
  assert.equal(cgdExp.expiryDate, "2026-12-25");
  assert.deepEqual(cgdExp.batchExpiries, ["2026-12-25", "2027-01-15"]);
  assert.equal(cgdExp.source, "batch");

  // CGP has DD/MM/YYYY purchase expiry -> normalized to 2027-01-10
  const cgpExp = resolveProductExpiryInfo({
    productId: "p1",
    selectedGodown: "CGP",
    entries: sampleEntries,
  });
  assert.equal(cgpExp.expiryDate, "2027-01-10");
  assert.equal(cgpExp.source, "batch");

  // Saved closing stock expiry overrides batch default
  const savedExp = resolveProductExpiryInfo({
    productId: "p1",
    selectedGodown: "CGD",
    entries: sampleEntries,
    savedExpiryDate: "2027-02-01",
  });
  assert.equal(savedExp.expiryDate, "2027-02-01");
  assert.equal(savedExp.source, "saved");

  // Manual override takes highest priority (including clearing to empty string)
  const manualCleared = resolveProductExpiryInfo({
    productId: "p1",
    selectedGodown: "CGD",
    entries: sampleEntries,
    savedExpiryDate: "2027-02-01",
    hasManualOverride: true,
    manualExpiryDate: "",
  });
  assert.equal(manualCleared.expiryDate, "");
  assert.equal(manualCleared.source, "manual");

  // Previous day's expiry carries forward when no batch or today's saved expiry exists
  const carried = resolveProductExpiryInfo({
    productId: "p2",
    selectedGodown: "all",
    entries: sampleEntries,
    prevSavedExpiryDate: "2027-06-30",
  });
  assert.equal(carried.expiryDate, "2027-06-30");
  assert.equal(carried.source, "carried");
});

test("getExpiryBadgeStatus and date helpers format and classify expiry statuses accurately", () => {
  assert.equal(normalizePhysicalGodownCode("Godown cgd "), "CGD");
  assert.equal(normalizeExpiryToISO("25/12/2026"), "2026-12-25");
  assert.equal(formatISOToDDMMYYYY("2026-12-25"), "25/12/2026");

  assert.equal(getExpiryBadgeStatus("", "2026-12-13").status, "none");
  assert.equal(getExpiryBadgeStatus("2026-12-10", "2026-12-13").status, "expired");
  assert.equal(getExpiryBadgeStatus("2026-12-13", "2026-12-13").label, "Expires today");
  assert.equal(getExpiryBadgeStatus("2026-12-25", "2026-12-13").status, "soon");
  assert.equal(getExpiryBadgeStatus("2026-12-25", "2026-12-13").daysRemaining, 12);
  assert.equal(getExpiryBadgeStatus("2027-03-01", "2026-12-13").status, "ok");
});

test("collectAllPhysicalStockGodowns preserves all preconfigured godowns even when server/localStorage has only a partial subset", () => {
  const godowns = collectAllPhysicalStockGodowns({
    serverGodowns: [{ id: "gdn_custom", code: "CGX", name: "Cold Annex" }],
    companyGodownCodes: ["CGX"],
    defaultGodownCodes: ["CGD", "CGP", "CGU", "CSD", "CSU"],
    closingRecords: [
      {
        date: "2026-12-13",
        godownId: "EXTRA-2",
        items: [{ productId: "p1", godownBreakdown: { CGD: 10, "EXTRA-3": 4 } }],
      },
    ],
  });

  assert.deepEqual(
    godowns.map((g) => g.code),
    ["CGX", "CGD", "CGP", "CGU", "CSD", "CSU", "EXTRA-2", "EXTRA-3"]
  );
  assert.equal(formatGodownOptionLabel({ code: "1", name: "Godown 1" }), "Godown 1");
  assert.equal(formatGodownOptionLabel({ code: "CGD", name: "CGD" }), "Godown CGD");
  assert.equal(formatGodownOptionLabel({ code: "CGX", name: "Cold Annex" }), "Cold Annex (CGX)");
});

test("resolveClosingSavedExpiries bridges godown-specific and all-godown snapshots and carries forward across skipped days", () => {
  const records = [
    {
      date: "2026-12-14",
      companyId: "city_sales",
      godownId: "CGD",
      items: [{ productId: "p1", expiryDate: "2027-03-15" }],
    },
    {
      date: "2026-12-14",
      companyId: "city_sales",
      godownId: "CGP",
      items: [{ productId: "p1", expiryDate: "2027-01-20" }],
    },
    {
      date: "2026-12-10",
      companyId: "city_sales",
      godownId: "all",
      items: [{ productId: "p2", expiryDate: "2027-08-01" }],
    },
    {
      date: "2026-12-14",
      companyId: "fb_evening",
      godownId: "1",
      items: [{ productId: "p2", expiryDate: "2026-12-18" }],
    },
  ];

  // Viewing "all" on 2026-12-14 aggregates CGD & CGP and picks earliest expiry (2027-01-20)
  const allView = resolveClosingSavedExpiries({
    closingRecords: records,
    productId: "p1",
    selectedDate: "2026-12-14",
    selectedGodown: "all",
    activeCompanyId: "city_sales",
  });
  assert.equal(allView.savedExpiryDate, "2027-01-20");
  assert.deepEqual(allView.savedCrossGodownExpiries, ["2027-01-20", "2027-03-15"]);

  // Viewing CGD specifically picks CGD's saved expiry (2027-03-15)
  const cgdView = resolveClosingSavedExpiries({
    closingRecords: records,
    productId: "p1",
    selectedDate: "2026-12-14",
    selectedGodown: "CGD",
    activeCompanyId: "city_sales",
  });
  assert.equal(cgdView.savedExpiryDate, "2027-03-15");

  // Viewing p2 on 2026-12-14 carries forward from 2026-12-10 across skipped days & ignores other company
  const p2Carry = resolveClosingSavedExpiries({
    closingRecords: records,
    productId: "p2",
    selectedDate: "2026-12-14",
    selectedGodown: "CGD",
    activeCompanyId: "city_sales",
  });
  assert.equal(p2Carry.savedExpiryDate, "");
  assert.equal(p2Carry.prevSavedExpiryDate, "2027-08-01");
});
