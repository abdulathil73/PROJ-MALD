import test from "node:test";
import assert from "node:assert/strict";
import {
  collectAllPhysicalStockGodowns,
  computeGodownOverviewMetrics,
  extractPackXMultiplierFromText,
  formatGodownOptionLabel,
  formatISOToDDMMYYYY,
  getExpiryBadgeStatus,
  getProductGodownBreakdown,
  getProductPackXMultiplier,
  getProductStockForGodown,
  normalizeExpiryToISO,
  normalizePhysicalGodownCode,
  resolveClosingSavedExpiries,
  resolvePhysicalClosingQuantities,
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

test("extractPackXMultiplierFromText & getProductPackXMultiplier detect NxM packing types and ignore non-X products like 1KG", () => {
  // User examples & screenshot products
  assert.deepEqual(extractPackXMultiplierFromText("60X100"), { multiplier: 60, spec: "60X100" });
  assert.deepEqual(extractPackXMultiplierFromText("40X150"), { multiplier: 40, spec: "40X150" });
  assert.deepEqual(extractPackXMultiplierFromText("20X200"), { multiplier: 20, spec: "20X200" });
  assert.deepEqual(extractPackXMultiplierFromText("AJINO MOTO-160X100G"), { multiplier: 160, spec: "160X100G" });
  assert.deepEqual(extractPackXMultiplierFromText("AJINOMOTO-50X350G"), { multiplier: 50, spec: "50X350G" });
  assert.deepEqual(extractPackXMultiplierFromText("AJINOMOTO-80X200G"), { multiplier: 80, spec: "80X200G" });
  assert.deepEqual(extractPackXMultiplierFromText("AJWAN(OMAM)-60X500G-RJ"), { multiplier: 60, spec: "60X500G" });
  assert.deepEqual(extractPackXMultiplierFromText("ALU.FOIL-6X45CM-DELUXE"), { multiplier: 6, spec: "6X45CM" });
  assert.deepEqual(extractPackXMultiplierFromText("ASAFAOETIDA-10X50GM"), { multiplier: 10, spec: "10X50GM" });
  assert.deepEqual(extractPackXMultiplierFromText("FRENCH FRIES4X2.5KG"), { multiplier: 4, spec: "4X2.5KG" });
  assert.deepEqual(extractPackXMultiplierFromText("40 x 100"), { multiplier: 40, spec: "40X100" });
  assert.deepEqual(extractPackXMultiplierFromText("60×100g"), { multiplier: 60, spec: "60X100G" });

  // Non-X products & false positives must return null
  assert.equal(extractPackXMultiplierFromText("ALMOND-1KG"), null);
  assert.equal(extractPackXMultiplierFromText("ARBORIO RICE-1KG"), null);
  assert.equal(extractPackXMultiplierFromText("1kg"), null);
  assert.equal(extractPackXMultiplierFromText("COOKING OIL 18 LTR"), null);
  assert.equal(extractPackXMultiplierFromText("MIX 500G"), null);
  assert.equal(extractPackXMultiplierFromText("BOX 10KG"), null);
  assert.equal(extractPackXMultiplierFromText("EXTRA VIRGIN OIL 1L"), null);
  assert.equal(extractPackXMultiplierFromText("3X SPICY CHILLI"), null);
  assert.equal(extractPackXMultiplierFromText("0X100"), null);

  // Inspects product packing fields first, then product name
  assert.deepEqual(
    getProductPackXMultiplier({
      name: "SPICE PACK",
      packingType: "40X100",
    }),
    { multiplier: 40, spec: "40X100" }
  );
  assert.deepEqual(
    getProductPackXMultiplier({
      name: "AJINO MOTO-160X100G",
      packingTypes: ["PKT", "CTN"],
    }),
    { multiplier: 160, spec: "160X100G" }
  );
  assert.equal(
    getProductPackXMultiplier({
      name: "ALMOND-1KG",
      packingType: "1KG",
      packingTypes: ["1KG"],
    }),
    null
  );
});

test("resolvePhysicalClosingQuantities multiplies value before X into Unit Qty only for NxM products and uses Physical closing directly for 1KG", () => {
  const pack40 = extractPackXMultiplierFromText("40X100");
  const pack60 = extractPackXMultiplierFromText("60X100");

  // 1. 40X100 product: user enters 3 in Physical closing -> Unit Qty = 40 * 3 = 120
  const entered40 = resolvePhysicalClosingQuantities({
    expectedClosing: 0,
    packInfo: pack40,
    override: { source: "physical", value: 3 },
  });
  assert.equal(entered40.isUnitQtyActive, true);
  assert.equal(entered40.packMultiplier, 40);
  assert.equal(entered40.enteredPhysicalQty, 3);
  assert.equal(entered40.unitQty, 120);
  assert.equal(entered40.effectivePhysicalClosing, 120);

  // 2. 40X100 product: user edits Unit Qty directly to 125 -> effective = 125, Physical closing = 3.125
  const directUnit = resolvePhysicalClosingQuantities({
    expectedClosing: 0,
    packInfo: pack40,
    override: { source: "unit", value: 125 },
  });
  assert.equal(directUnit.isUnitQtyActive, true);
  assert.equal(directUnit.unitQty, 125);
  assert.equal(directUnit.enteredPhysicalQty, 3.125);
  assert.equal(directUnit.effectivePhysicalClosing, 125);

  // 3. 1KG product (no X packing): Unit Qty inactive, takes entered qty as Physical closing directly
  const std1kg = resolvePhysicalClosingQuantities({
    expectedClosing: 10,
    packInfo: null,
    override: { source: "physical", value: 7 },
  });
  assert.equal(std1kg.isUnitQtyActive, false);
  assert.equal(std1kg.unitQty, null);
  assert.equal(std1kg.packMultiplier, null);
  assert.equal(std1kg.enteredPhysicalQty, 7);
  assert.equal(std1kg.effectivePhysicalClosing, 7);

  // 4. Default (no override, no saved record) preserves exact expectedClosing with zero rounding drift
  const default60 = resolvePhysicalClosingQuantities({
    expectedClosing: 100,
    packInfo: pack60,
  });
  assert.equal(default60.isUnitQtyActive, true);
  assert.equal(default60.effectivePhysicalClosing, 100);
  assert.equal(default60.unitQty, 100);
  assert.equal(default60.enteredPhysicalQty, 1.6667);

  // 5. Restores saved closing record (both new format and legacy physicalClosing-only format)
  const restoredNew = resolvePhysicalClosingQuantities({
    expectedClosing: 0,
    packInfo: pack40,
    savedItem: { physicalClosing: 200, enteredPhysicalQty: 5, unitQty: 200 },
  });
  assert.equal(restoredNew.enteredPhysicalQty, 5);
  assert.equal(restoredNew.unitQty, 200);
  assert.equal(restoredNew.effectivePhysicalClosing, 200);

  const restoredLegacy = resolvePhysicalClosingQuantities({
    expectedClosing: 0,
    packInfo: pack40,
    savedItem: { physicalClosing: 160 },
  });
  assert.equal(restoredLegacy.enteredPhysicalQty, 4);
  assert.equal(restoredLegacy.unitQty, 160);
  assert.equal(restoredLegacy.effectivePhysicalClosing, 160);
});
