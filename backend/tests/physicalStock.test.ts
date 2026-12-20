import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Database } from "../db/database.ts";
import { buildStockIndexFromEntries } from "../db/mappers.ts";
import {
  collectAllPhysicalStockGodowns,
  computeGodownOverviewMetrics,
  computeSystemStockIndex,
  evaluatePhysicalQtyExpression,
  extractPackXMultiplierFromText,
  formatGodownOptionLabel,
  formatISOToDDMMYYYY,
  getExpiryBadgeStatus,
  getNextPhysicalBatchFocusStep,
  getNextPhysicalStockFocusStep,
  getProductGodownBreakdown,
  getProductPackXMultiplier,
  getProductStockForGodown,
  getSystemStockForProduct,
  hasQtyExpressionOperator,
  normalizeExpiryDateList,
  normalizeExpiryToISO,
  normalizePhysicalGodownCode,
  resolveAdditivePhysicalBatches,
  resolveAdditivePhysicalEntry,
  resolveClosingSavedExpiries,
  resolvePhysicalClosingQuantities,
  resolveProductExpiryInfo,
  resolveSameDayItemOpeningStock,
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

test("evaluatePhysicalQtyExpression calculates '+' expressions for both Physical closing and Unit Qty", () => {
  // User examples: 20+20 -> 40, 100+50 -> 150
  assert.equal(evaluatePhysicalQtyExpression("20+20"), 40);
  assert.equal(evaluatePhysicalQtyExpression("20 + 20"), 40);
  assert.equal(evaluatePhysicalQtyExpression("20+20+10"), 50);
  assert.equal(evaluatePhysicalQtyExpression("100+50"), 150);
  assert.equal(evaluatePhysicalQtyExpression("1.5+2.5+0.25"), 4.25);
  assert.equal(evaluatePhysicalQtyExpression("20+"), 20); // mid-typing preserves partial sum
  assert.equal(evaluatePhysicalQtyExpression("50-10"), 40);
  assert.equal(evaluatePhysicalQtyExpression("10-30"), 0); // never negative
  assert.equal(evaluatePhysicalQtyExpression("0"), 0);
  assert.equal(evaluatePhysicalQtyExpression(""), null);
  assert.equal(evaluatePhysicalQtyExpression("abc"), null);
  assert.equal(evaluatePhysicalQtyExpression("1.2.3"), null);

  assert.equal(hasQtyExpressionOperator("20+20"), true);
  assert.equal(hasQtyExpressionOperator("40"), false);

  // Physical closing "20+20" on AJINO MOTO-160X100G -> Physical = 40, Unit Qty = 40 * 160 = 6400
  const pack160 = extractPackXMultiplierFromText("AJINO MOTO-160X100G");
  const phyVal = evaluatePhysicalQtyExpression("20+20");
  assert.equal(phyVal, 40);
  const resFromPhysical = resolvePhysicalClosingQuantities({
    expectedClosing: 0,
    packInfo: pack160,
    override: { source: "physical", value: phyVal! },
  });
  assert.equal(resFromPhysical.enteredPhysicalQty, 40);
  assert.equal(resFromPhysical.unitQty, 6400);
  assert.equal(resFromPhysical.effectivePhysicalClosing, 6400);

  // Unit Qty "100+50" on AJINOMOTO-50X350G -> Unit Qty = 150, Physical closing = 150 / 50 = 3
  const pack50 = extractPackXMultiplierFromText("AJINOMOTO-50X350G");
  const unitVal = evaluatePhysicalQtyExpression("100+50");
  assert.equal(unitVal, 150);
  const resFromUnit = resolvePhysicalClosingQuantities({
    expectedClosing: 0,
    packInfo: pack50,
    override: { source: "unit", value: unitVal! },
  });
  assert.equal(resFromUnit.unitQty, 150);
  assert.equal(resFromUnit.enteredPhysicalQty, 3);
  assert.equal(resFromUnit.effectivePhysicalClosing, 150);

  // Standard 1KG product: "20+20" updates Physical closing directly to 40
  const res1kg = resolvePhysicalClosingQuantities({
    expectedClosing: 0,
    packInfo: null,
    override: { source: "physical", value: evaluatePhysicalQtyExpression("20+20")! },
  });
  assert.equal(res1kg.enteredPhysicalQty, 40);
  assert.equal(res1kg.unitQty, null);
  assert.equal(res1kg.effectivePhysicalClosing, 40);
});

test("getNextPhysicalStockFocusStep follows Product -> Unit Qty (if active) -> Physical -> Expiry(s) -> Save & Product loop", () => {
  // NxM product with 1 expiry box follows left-to-right column order: Unit Qty -> Physical closing -> Expiry
  assert.deepEqual(getNextPhysicalStockFocusStep({ current: "product", isUnitQtyActive: true }), {
    kind: "unit",
  });
  assert.deepEqual(getNextPhysicalStockFocusStep({ current: "unit", isUnitQtyActive: true }), {
    kind: "physical",
  });
  assert.deepEqual(getNextPhysicalStockFocusStep({ current: "physical", isUnitQtyActive: true }), {
    kind: "expiry",
    index: 0,
  });
  assert.deepEqual(
    getNextPhysicalStockFocusStep({
      current: "expiry",
      isUnitQtyActive: true,
      expiryIndex: 0,
      expirySlotCount: 1,
    }),
    { kind: "commit_and_product" }
  );

  // NxM product with 3 expiry boxes steps through all 3 before committing & looping back to product
  assert.deepEqual(
    getNextPhysicalStockFocusStep({
      current: "expiry",
      isUnitQtyActive: true,
      expiryIndex: 0,
      expirySlotCount: 3,
    }),
    { kind: "expiry", index: 1 }
  );
  assert.deepEqual(
    getNextPhysicalStockFocusStep({
      current: "expiry",
      isUnitQtyActive: true,
      expiryIndex: 1,
      expirySlotCount: 3,
    }),
    { kind: "expiry", index: 2 }
  );
  assert.deepEqual(
    getNextPhysicalStockFocusStep({
      current: "expiry",
      isUnitQtyActive: true,
      expiryIndex: 2,
      expirySlotCount: 3,
    }),
    { kind: "commit_and_product" }
  );

  // Non-X product (e.g. ALMOND-1KG) skips inactive Unit Qty and jumps from Product -> Physical closing -> Expiry Date
  assert.deepEqual(getNextPhysicalStockFocusStep({ current: "product", isUnitQtyActive: false }), {
    kind: "physical",
  });
  assert.deepEqual(getNextPhysicalStockFocusStep({ current: "physical", isUnitQtyActive: false }), {
    kind: "expiry",
    index: 0,
  });
});

test("multiple expiry dates per product persist, normalize, carry forward, and preserve empty editing slots", () => {
  assert.deepEqual(normalizeExpiryDateList(["15/01/2027", "2026-12-25", "", "25/12/2026"]), [
    "2026-12-25",
    "2027-01-15",
  ]);

  // Manual multi-expiry with an empty newly-added 3rd box preserves slot in displayExpirySlots
  const editingMulti = resolveProductExpiryInfo({
    productId: "p1",
    selectedGodown: "CGD",
    entries: [],
    hasManualOverride: true,
    manualExpiryDates: ["2027-02-10", "2026-12-25", ""],
  });
  assert.equal(editingMulti.expiryDate, "2026-12-25"); // earliest becomes primary
  assert.deepEqual(editingMulti.expiryDates, ["2026-12-25", "2027-02-10"]);
  assert.deepEqual(editingMulti.displayExpirySlots, ["2027-02-10", "2026-12-25", ""]);
  assert.equal(editingMulti.source, "manual");

  // Saved multi-expiry dates restore across reload and carry forward to next day
  const multiRecords = [
    {
      date: "2026-12-17",
      companyId: "city_sales",
      godownId: "CGD",
      items: [
        {
          productId: "p1",
          expiryDate: "2026-12-25",
          expiryDates: ["2026-12-25", "2027-01-15", "2027-04-01"],
        },
      ],
    },
  ];

  const sameDay = resolveClosingSavedExpiries({
    closingRecords: multiRecords,
    productId: "p1",
    selectedDate: "2026-12-17",
    selectedGodown: "CGD",
    activeCompanyId: "city_sales",
  });
  assert.equal(sameDay.savedExpiryDate, "2026-12-25");
  assert.deepEqual(sameDay.savedExpiryDates, ["2026-12-25", "2027-01-15", "2027-04-01"]);

  const resolvedSaved = resolveProductExpiryInfo({
    productId: "p1",
    selectedGodown: "CGD",
    entries: [],
    savedExpiryDate: sameDay.savedExpiryDate,
    savedExpiryDates: sameDay.savedExpiryDates,
  });
  assert.equal(resolvedSaved.expiryDate, "2026-12-25");
  assert.deepEqual(resolvedSaved.expiryDates, ["2026-12-25", "2027-01-15", "2027-04-01"]);
  assert.deepEqual(resolvedSaved.displayExpirySlots, ["2026-12-25", "2027-01-15", "2027-04-01"]);

  // Next day carries forward all multiple expiry dates
  const nextDay = resolveClosingSavedExpiries({
    closingRecords: multiRecords,
    productId: "p1",
    selectedDate: "2026-12-18",
    selectedGodown: "CGD",
    activeCompanyId: "city_sales",
  });
  assert.equal(nextDay.prevSavedExpiryDate, "2026-12-25");
  assert.deepEqual(nextDay.prevSavedExpiryDates, ["2026-12-25", "2027-01-15", "2027-04-01"]);
});

test("Database.syncPhysicalStockItemsToGodown updates selected godown stock, preserves other godowns, and avoids duplicate entries on re-edit", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    // Seed product with existing stock in CGP = 50 and 0 in CGD
    await db.query(
      `INSERT INTO products (id, name, category, unit, packing_type, buy_price, sell_price, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      ["p_ajino", "AJINO MOTO-160X100G", "SPICES", "PKT", "160X100G", 10, 15, JSON.stringify({ CGP: 50 }), 50]
    );

    const clientLike: any = {
      query: (sql: string, params?: any[]) => db.query(sql, params),
    };

    // 1. User enters 20+20 = 40 -> 6400 PKT in CGD with two expiry dates
    await db.exec("BEGIN");
    const sync1 = await Database.syncPhysicalStockItemsToGodown(clientLike, {
      date: "2026-12-17",
      godownId: "CGD",
      items: [
        {
          productId: "p_ajino",
          productName: "AJINO MOTO-160X100G",
          unit: "PKT",
          physicalClosing: 6400,
          pricePerUnit: 10,
          expiryDate: "2026-12-25",
          expiryDates: ["2026-12-25", "2027-01-15"],
        },
      ],
    });
    await db.exec("COMMIT");

    assert.equal(sync1.length, 1);
    assert.equal(sync1[0].godown, "CGD");
    assert.equal(sync1[0].godownStocks.CGD, 6400);
    assert.equal(sync1[0].godownStocks.CGP, 50);
    assert.equal(sync1[0].stock, 6450);

    // 2. User corrects same product on same date in CGD to 8000 -> replaces same-day adj without duplicating
    await db.exec("BEGIN");
    const sync2 = await Database.syncPhysicalStockItemsToGodown(clientLike, {
      date: "2026-12-17",
      godownId: "CGD",
      items: [
        {
          productId: "p_ajino",
          productName: "AJINO MOTO-160X100G",
          unit: "PKT",
          physicalClosing: 8000,
          pricePerUnit: 10,
          expiryDate: "2026-12-25",
          expiryDates: ["2026-12-25", "2027-02-01"],
        },
      ],
    });
    await db.exec("COMMIT");

    assert.equal(sync2[0].godownStocks.CGD, 8000);
    assert.equal(sync2[0].godownStocks.CGP, 50);
    assert.equal(sync2[0].stock, 8050);

    const { rows: entryRows } = await db.query(
      `SELECT id, godown, type, quantity, sub_type, expiry_date, extra FROM stock_entries`
    );
    assert.equal(entryRows.length, 1);
    assert.equal(entryRows[0].id, "phys_adj_2026-12-17_CGD_p_ajino");
    assert.equal(entryRows[0].sub_type, "physical_adjustment");
    assert.equal(Number(entryRows[0].quantity), 8000);
    assert.equal(entryRows[0].expiry_date, "2026-12-25");
    assert.deepEqual(entryRows[0].extra.expiryDates, ["2026-12-25", "2027-02-01"]);

    // Verify stock index agrees with CGD = 8000
    const idx = buildStockIndexFromEntries([
      {
        id: entryRows[0].id,
        productId: "p_ajino",
        godown: "CGD",
        type: "in",
        subType: "physical_adjustment",
        quantity: 8000,
        pricePerUnit: 10,
        date: "2026-12-17",
        partner: "Physical Stock Reconciliation",
        note: "",
      },
    ]);
    assert.equal(idx.byProductGodown.get("p_ajino")?.get("CGD"), 8000);

    // 3. Day 2 (2026-12-18): Physical stock is strictly add-only (NEVER creates outward "out" entries or reduces stock)
    await db.exec("BEGIN");
    const syncDay2Lower = await Database.syncPhysicalStockItemsToGodown(clientLike, {
      date: "2026-12-18",
      godownId: "CGD",
      items: [
        {
          productId: "p_ajino",
          productName: "AJINO MOTO-160X100G",
          unit: "PKT",
          physicalClosing: 5000,
          pricePerUnit: 10,
        },
      ],
    });
    await db.exec("COMMIT");

    // Must NOT reduce CGD from 8000 to 5000 and must NOT insert any type='out' entry
    assert.equal(syncDay2Lower[0].godownStocks.CGD, 8000);
    assert.equal(syncDay2Lower[0].godownStocks.CGP, 50);
    assert.equal(syncDay2Lower[0].stock, 8050);

    const { rows: afterLowerRows } = await db.query(
      `SELECT id, godown, type, quantity, sub_type FROM stock_entries ORDER BY seq_order ASC`
    );
    assert.equal(afterLowerRows.length, 1);
    assert.equal(afterLowerRows.some((r: any) => r.type === "out"), false);

    // 4. Day 2 (2026-12-18): Adding +2000 (target 10000) inserts a clean type='in' entry of 2000
    await db.exec("BEGIN");
    const syncDay2Add = await Database.syncPhysicalStockItemsToGodown(clientLike, {
      date: "2026-12-18",
      godownId: "CGD",
      items: [
        {
          productId: "p_ajino",
          productName: "AJINO MOTO-160X100G",
          unit: "PKT",
          physicalClosing: 10000,
          pricePerUnit: 10,
        },
      ],
    });
    await db.exec("COMMIT");

    assert.equal(syncDay2Add[0].godownStocks.CGD, 10000);
    assert.equal(syncDay2Add[0].godownStocks.CGP, 50);
    assert.equal(syncDay2Add[0].stock, 10050);

    const { rows: allAdjRows } = await db.query(
      `SELECT id, godown, type, quantity, sub_type FROM stock_entries ORDER BY seq_order ASC`
    );
    assert.equal(allAdjRows.length, 2);
    assert.equal(allAdjRows[1].type, "in");
    assert.equal(Number(allAdjRows[1].quantity), 2000);

    const idxDay2 = buildStockIndexFromEntries(
      allAdjRows.map((r: any) => ({
        id: r.id,
        productId: "p_ajino",
        godown: r.godown,
        type: r.type,
        subType: r.sub_type,
        quantity: Number(r.quantity),
        pricePerUnit: 10,
        date: "2026-12-18",
        partner: "Physical Stock Reconciliation",
        note: "",
      }))
    );
    assert.equal(idxDay2.byProductGodown.get("p_ajino")?.get("CGD"), 10000);
    assert.equal(idxDay2.godownTotals.get("CGD")?.totalOut, 0);
  } finally {
    await db.close();
  }
});

test("Physical stock workflow saves draft on Enter without updating godown, posts & updates Opening on Post closing, and shows Physical/System/Variance columns", () => {
  const routesSrc = fs.readFileSync(
    path.join(process.cwd(), "backend/routes/features.routes.ts"),
    "utf8"
  );
  const pageSrc = fs.readFileSync(
    path.join(process.cwd(), "frontend/src/app/pages/ClosingStockPage.tsx"),
    "utf8"
  );

  // Backend: /closing-stocks/item defaults syncGodownStock to false (draft only)
  const itemRouteIdx = routesSrc.indexOf('router.post("/closing-stocks/item"');
  const deleteRouteIdx = routesSrc.indexOf('router.delete("/closing-stocks/:id"');
  assert.ok(itemRouteIdx > 0 && deleteRouteIdx > itemRouteIdx, "Expected /closing-stocks/item route");
  const itemRouteSlice = routesSrc.slice(itemRouteIdx, deleteRouteIdx);
  assert.ok(
    itemRouteSlice.includes("const syncGodownStock = Boolean(req.body?.syncGodownStock);"),
    "Single-item draft save must default syncGodownStock to false"
  );
  assert.ok(
    itemRouteSlice.includes("isDraft: !syncGodownStock"),
    "Single-item save must tag draft items with isDraft"
  );

  // Backend: /closing-stocks defaults syncGodownStock to true (stores in godown on Post closing)
  const postRouteIdx = routesSrc.indexOf('router.post("/closing-stocks",');
  assert.ok(postRouteIdx > 0 && itemRouteIdx > postRouteIdx, "Expected /closing-stocks route");
  const postRouteSlice = routesSrc.slice(postRouteIdx, itemRouteIdx);
  assert.ok(
    postRouteSlice.includes("const syncGodownStock = req.body?.syncGodownStock !== false;"),
    "Post closing route must sync godown stock by default"
  );
  assert.ok(
    postRouteSlice.includes("Database.syncPhysicalStockItemsToGodown"),
    "Post closing route must invoke Database.syncPhysicalStockItemsToGodown"
  );

  // Frontend: Enter/draft save sends syncGodownStock: false; Post closing sends syncGodownStock: true & updates openingStock
  assert.ok(
    pageSrc.includes("syncGodownStock: false"),
    "Frontend draft entry commit must pass syncGodownStock: false"
  );
  assert.ok(
    pageSrc.includes("syncGodownStock: true"),
    "Frontend Post closing must pass syncGodownStock: true"
  );
  assert.ok(
    pageSrc.includes("const postedOpening = nextPhysicalStock;") &&
      pageSrc.includes("openingStock: postedOpening"),
    "Post closing must update each product row's openingStock to its stored physical stock"
  );
  assert.ok(
    pageSrc.includes("resolveAdditivePhysicalBatches") &&
      pageSrc.includes("getNextPhysicalBatchFocusStep") &&
      pageSrc.includes("targetGodownStock: nextGodownStock") &&
      pageSrc.includes("expiryBatches"),
    "Physical stock entry must pair Unit Qty & Physical closing per expiry date, add entered qty into godown stock & stored physical stock, and clear inputs after Post closing"
  );

  // Frontend table headers: Consumption & Closing value removed; replaced with Physical stock, System stock, and Variance last
  const theadMatch = pageSrc.match(/<thead[\s\S]*?<\/thead>/);
  assert.ok(theadMatch, "Expected reconciliation table <thead>");
  const theadHtml = theadMatch[0].replace(/\s+/g, " ").replace(/>\s+/g, ">").replace(/\s+</g, "<");
  assert.equal(theadHtml.includes(">Consumption<"), false, "Consumption column must be removed");
  assert.equal(theadHtml.includes(">Closing value<"), false, "Closing value column must be removed");

  const unitQtyIdx = theadHtml.indexOf(">Unit Qty<");
  const physicalClosingIdx = theadHtml.indexOf(">Physical closing<");
  const physicalStockIdx = theadHtml.indexOf(">Physical stock<");
  const systemStockIdx = theadHtml.indexOf(">System stock<");
  const varianceIdx = theadHtml.indexOf(">Variance<");

  assert.ok(unitQtyIdx > 0 && physicalClosingIdx > unitQtyIdx, "Unit Qty must come before Physical closing");
  assert.ok(physicalStockIdx > physicalClosingIdx, "Physical stock column must appear after Physical closing");
  assert.ok(systemStockIdx > physicalStockIdx, "System stock column must appear after Physical stock");
  assert.ok(varianceIdx > systemStockIdx, "Variance column must be last");
  assert.equal(theadHtml.indexOf("<th", varianceIdx), -1, "No column header should appear after Variance");

  // Variance column shows both Qty variance and Amount variance
  assert.ok(
    pageSrc.includes("const variance = roundPhysicalQty(physical - systemStock);") &&
      pageSrc.includes("const varianceVal = variance * pricePerUnit;"),
    "Variance must compute both qty variance and amount variance"
  );
  assert.ok(
    pageSrc.includes("fmtSignedQty(item.variance)") && pageSrc.includes("fmtSigned(item.varianceVal)"),
    "Variance cell must display both qty variance and amount variance"
  );
  assert.ok(
    pageSrc.includes("computeSystemStockIndex(entries, selectedDate)") &&
      pageSrc.includes("getSystemStockForProduct(systemStockIndex, pId, selectedGodown)"),
    "System stock must be derived from Purchase/Sales inward-outward movements (excluding physical adjustments)"
  );
});

test("computeSystemStockIndex calculates System stock purely from Purchase & Sales inward/outward and excludes Physical Stock entries", () => {
  const entries: StockEntry[] = [
    // Direct Physical Stock adjustment -> MUST be excluded from System stock
    {
      id: "phys_adj_2026-12-18_CGU_p1",
      productId: "p1",
      godown: "CGU",
      type: "in",
      subType: "physical_adjustment",
      quantity: 9660,
      pricePerUnit: 10,
      date: "2026-12-18",
      partner: "Physical Stock Reconciliation",
      note: "Physical stock count",
      invoiceNo: "PHY-261218-CGU",
    },
    // Direct Purchase Bill (+100 in CGU) + auto-generated GRN duplicate (must count ONCE = +100)
    {
      id: "e_pb_1",
      productId: "p1",
      godown: "CGU",
      type: "in",
      subType: "billing",
      quantity: 100,
      pricePerUnit: 10,
      date: "2026-12-17",
      partner: "Supplier A",
      note: "Purchase Bill",
      invoiceNo: "PUR-001",
      deliveryStatus: "delivered",
    },
    {
      id: "entry_grn_1",
      productId: "p1",
      godown: "CGU",
      type: "in",
      subType: "grn",
      quantity: 100,
      pricePerUnit: 10,
      date: "2026-12-17",
      partner: "Supplier A",
      note: "Auto-generated Goods Receipt Note for Purchase Bill #PUR-001",
      invoiceNo: "GRN-PUR-001",
      deliveryStatus: "delivered",
    },
    // Direct Sales Bill (-30 from CGU) + auto-generated DN duplicate (must count ONCE = -30)
    {
      id: "e_sb_1",
      productId: "p1",
      godown: "CGU",
      type: "out",
      subType: "billing",
      quantity: 30,
      pricePerUnit: 15,
      date: "2026-12-18",
      partner: "Customer A",
      note: "Cash Sale",
      invoiceNo: "INV-001",
      deliveryStatus: "not_delivered",
    },
    {
      id: "entry_dn_1",
      productId: "p1",
      godown: "CGU",
      type: "out",
      subType: "delivery_note",
      quantity: 30,
      pricePerUnit: 15,
      date: "2026-12-18",
      partner: "Customer A",
      note: "Auto-generated Delivery Note for Sales Bill #INV-001",
      invoiceNo: "DN-INV-001",
      deliveryStatus: "not_delivered",
    },
    // Standalone GRN (+50 in CGD) pulled into a Purchase Bill (must count ONCE = +50)
    {
      id: "e_grn_standalone",
      productId: "p1",
      godown: "CGD",
      type: "in",
      subType: "grn",
      quantity: 50,
      pricePerUnit: 10,
      date: "2026-12-18",
      partner: "Supplier B",
      note: "GRN Receive",
      invoiceNo: "GRN-002",
      deliveryStatus: "delivered",
    },
    {
      id: "e_pb_from_grn",
      productId: "p1",
      godown: "CGD",
      type: "in",
      subType: "billing",
      quantity: 50,
      pricePerUnit: 10,
      date: "2026-12-18",
      partner: "Supplier B",
      note: "Purchase Bill from GRN",
      invoiceNo: "PUR-002",
      grnNo: "GRN-002",
      isFromGrn: true,
    } as any,
    // Credit Note / Sales Return (+5 in CGU) & Debit Note / Purchase Return (-10 in CGD)
    {
      id: "e_cn_1",
      productId: "p1",
      godown: "CGU",
      type: "in",
      subType: "credit_note",
      quantity: 5,
      pricePerUnit: 15,
      date: "2026-12-18",
      partner: "Customer A",
      note: "Return",
      invoiceNo: "CRN-001",
    },
    {
      id: "e_dn_ret_1",
      productId: "p1",
      godown: "CGD",
      type: "out",
      subType: "debit_note",
      quantity: 10,
      pricePerUnit: 10,
      date: "2026-12-18",
      partner: "Supplier B",
      note: "Purchase return",
      invoiceNo: "DBN-001",
    },
    // Stock Transfer: 15 from CGU -> CGD
    {
      id: "e_tr_1",
      productId: "p1",
      godown: "CGU",
      type: "out",
      subType: "stock_transfer",
      quantity: 15,
      pricePerUnit: 10,
      date: "2026-12-18",
      partner: "Internal Transfer",
      note: "Transfer CGU to CGD",
      targetGodown: "CGD",
    } as any,
    // Quotation & PO & Future purchase -> MUST be excluded
    {
      id: "e_qtn_1",
      productId: "p1",
      godown: "CGU",
      type: "out",
      subType: "quotation",
      quantity: 200,
      pricePerUnit: 15,
      date: "2026-12-18",
      partner: "Customer Q",
      note: "Quotation",
      invoiceNo: "QTN-001",
    },
    {
      id: "e_po_1",
      productId: "p1",
      godown: "CGU",
      type: "in",
      subType: "purchase_order",
      quantity: 300,
      pricePerUnit: 10,
      date: "2026-12-18",
      partner: "Supplier P",
      note: "PO",
      invoiceNo: "PO-001",
    },
    {
      id: "e_future_1",
      productId: "p1",
      godown: "CGU",
      type: "in",
      subType: "billing",
      quantity: 999,
      pricePerUnit: 10,
      date: "2026-12-19",
      partner: "Future Supplier",
      note: "Next day",
      invoiceNo: "PUR-009",
    },
  ];

  // Physical-only entries produce System stock = 0
  const physOnlyIdx = computeSystemStockIndex([entries[0]], "2026-12-18");
  assert.equal(getSystemStockForProduct(physOnlyIdx, "p1", "CGU"), 0);
  assert.equal(getSystemStockForProduct(physOnlyIdx, "p1", "all"), 0);

  // Full purchase/sales ledger as of 2026-12-18:
  // CGU: +100 (PB) - 30 (SB) + 5 (CN) - 15 (Transfer out) = 60 (ignores 9660 phys_adj, QTN, PO, future PB)
  // CGD: +50 (GRN) - 10 (DBN) + 15 (Transfer in) = 55
  // All: 60 + 55 = 115
  const idx = computeSystemStockIndex(entries, "2026-12-18");
  assert.equal(getSystemStockForProduct(idx, "p1", "CGU"), 60);
  assert.equal(getSystemStockForProduct(idx, "p1", "CGD"), 55);
  assert.equal(getSystemStockForProduct(idx, "p1", "all"), 115);
});

test("resolveSameDayItemOpeningStock keeps pre-post Opening on drafts and shows posted qty for posted & legacy snapshots", () => {
  // Draft item saved on Enter before Post closing -> keeps pre-post opening (0)
  assert.equal(
    resolveSameDayItemOpeningStock({ openingStock: 0, physicalClosing: 6400, isDraft: true }),
    0
  );
  assert.equal(
    resolveSameDayItemOpeningStock({ openingStock: 100, physicalClosing: 6400, isDraft: true }),
    100
  );

  // Newly posted item -> shows posted openingStock (6400)
  assert.equal(
    resolveSameDayItemOpeningStock({ openingStock: 6400, physicalClosing: 6400, isDraft: false }),
    6400
  );

  // Legacy already-posted item (saved earlier with openingStock: 0, physicalClosing: 9660, no isDraft) -> shows 9660
  assert.equal(
    resolveSameDayItemOpeningStock({ openingStock: 0, physicalClosing: 9660 }),
    9660
  );

  // Posted zero item -> stays 0
  assert.equal(
    resolveSameDayItemOpeningStock({ openingStock: 0, physicalClosing: 0, isDraft: false }),
    0
  );
});

test("resolveAdditivePhysicalEntry keeps inputs empty after post, adds entered qty into stored Physical stock, and restores unposted drafts", () => {
  const pack160 = extractPackXMultiplierFromText("AJINO MOTO-160X100G");
  const pack50 = extractPackXMultiplierFromText("AJINOMOTO-50X350G");

  // 1. Untouched or already-posted product -> BOTH Unit Qty & Physical closing inputs are EMPTY (null)
  const initial = resolveAdditivePhysicalEntry({
    storedPhysicalStock: 9660,
    packInfo: pack160,
    savedItem: { physicalClosing: 9660, pendingAddQty: 0, isDraft: false },
  });
  assert.equal(initial.hasPendingEntry, false);
  assert.equal(initial.inputPhysicalQty, null);
  assert.equal(initial.inputUnitQty, null);
  assert.equal(initial.pendingAddQty, 0);
  assert.equal(initial.storedPhysicalStock, 9660);
  assert.equal(initial.totalPhysicalStock, 9660);

  // 2. User enters 20+20 = 40 in Physical closing -> Unit Qty = 6400, adds +6400 onto stored 9660 = 16060
  const enteredPhy = resolveAdditivePhysicalEntry({
    storedPhysicalStock: 9660,
    packInfo: pack160,
    override: { source: "physical", value: evaluatePhysicalQtyExpression("20+20")! },
  });
  assert.equal(enteredPhy.hasPendingEntry, true);
  assert.equal(enteredPhy.inputPhysicalQty, 40);
  assert.equal(enteredPhy.inputUnitQty, 6400);
  assert.equal(enteredPhy.pendingAddQty, 6400);
  assert.equal(enteredPhy.totalPhysicalStock, 16060);

  // 3. User enters 100+50 = 150 in Unit Qty on 50X350G -> Physical closing = 3, adds +150 onto stored 500 = 650
  const enteredUnit = resolveAdditivePhysicalEntry({
    storedPhysicalStock: 500,
    packInfo: pack50,
    override: { source: "unit", value: evaluatePhysicalQtyExpression("100+50")! },
  });
  assert.equal(enteredUnit.hasPendingEntry, true);
  assert.equal(enteredUnit.inputUnitQty, 150);
  assert.equal(enteredUnit.inputPhysicalQty, 3);
  assert.equal(enteredUnit.pendingAddQty, 150);
  assert.equal(enteredUnit.totalPhysicalStock, 650);

  // 4. Reload while unposted draft exists -> restores entered draft values in input boxes
  const restoredDraft = resolveAdditivePhysicalEntry({
    storedPhysicalStock: 9660,
    packInfo: pack160,
    savedItem: {
      basePhysicalStock: 9660,
      pendingAddQty: 6400,
      enteredPhysicalQty: 40,
      unitQty: 6400,
      physicalClosing: 16060,
      isDraft: true,
    },
  });
  assert.equal(restoredDraft.hasPendingEntry, true);
  assert.equal(restoredDraft.inputPhysicalQty, 40);
  assert.equal(restoredDraft.inputUnitQty, 6400);
  assert.equal(restoredDraft.pendingAddQty, 6400);
  assert.equal(restoredDraft.totalPhysicalStock, 16060);

  // 5. After clicking Post closing -> inputs clear to EMPTY again while 16060 remains stored as Physical stock
  const afterPost = resolveAdditivePhysicalEntry({
    storedPhysicalStock: 16060,
    packInfo: pack160,
    savedItem: {
      basePhysicalStock: 16060,
      pendingAddQty: 0,
      enteredPhysicalQty: 40,
      unitQty: 6400,
      physicalClosing: 16060,
      isDraft: false,
    },
  });
  assert.equal(afterPost.hasPendingEntry, false);
  assert.equal(afterPost.inputPhysicalQty, null);
  assert.equal(afterPost.inputUnitQty, null);
  assert.equal(afterPost.pendingAddQty, 0);
  assert.equal(afterPost.storedPhysicalStock, 16060);
  assert.equal(afterPost.totalPhysicalStock, 16060);
});

test("Database.syncPhysicalStockItemsToGodown honors additive targetGodownStock on top of existing Purchase/Sales stock", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      ["p_almond", "ALMOND-1KG", "DRY FRUITS", "KG", 100, 130, JSON.stringify({ CGD: 70 }), 70]
    );
    await db.query(
      `INSERT INTO stock_entries (id, product_id, godown, type, quantity, price_per_unit, date, partner, note, sub_type, delivery_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      ["e_pur_1", "p_almond", "CGD", "in", 70, 100, "2026-12-19", "Supplier", "Purchase", "billing", "delivered"]
    );

    const clientLike: any = {
      query: (sql: string, params?: any[]) => db.query(sql, params),
    };

    // First physical post adds +50 KG onto existing 70 KG -> CGD becomes 120 KG, stored physical = 50 KG
    await db.exec("BEGIN");
    const sync1 = await Database.syncPhysicalStockItemsToGodown(clientLike, {
      date: "2026-12-19",
      godownId: "CGD",
      items: [
        {
          productId: "p_almond",
          productName: "ALMOND-1KG",
          unit: "KG",
          physicalClosing: 50,
          targetGodownStock: 120,
          pricePerUnit: 100,
        } as any,
      ],
    });
    await db.exec("COMMIT");
    assert.equal(sync1[0].godownStocks.CGD, 120);

    // Second physical post on same day adds +30 KG -> CGD becomes 150 KG, stored physical = 80 KG
    await db.exec("BEGIN");
    const sync2 = await Database.syncPhysicalStockItemsToGodown(clientLike, {
      date: "2026-12-19",
      godownId: "CGD",
      items: [
        {
          productId: "p_almond",
          productName: "ALMOND-1KG",
          unit: "KG",
          physicalClosing: 80,
          targetGodownStock: 150,
          pricePerUnit: 100,
        } as any,
      ],
    });
    await db.exec("COMMIT");
    assert.equal(sync2[0].godownStocks.CGD, 150);

    const { rows: adjRows } = await db.query(
      `SELECT id, type, quantity FROM stock_entries WHERE sub_type = 'physical_adjustment'`
    );
    assert.equal(adjRows.length, 1);
    assert.equal(adjRows[0].type, "in");
    assert.equal(Number(adjRows[0].quantity), 80); // 70 (purchase) + 80 (physical) = 150
  } finally {
    await db.close();
  }
});

test("getNextPhysicalBatchFocusStep walks Unit Qty -> Physical closing -> Expiry across multiple expiry batches before returning to Product", () => {
  // NxM pack with 2 expiry batches:
  // Product -> batch 0 unit -> batch 0 physical -> batch 0 expiry -> batch 1 unit -> batch 1 physical -> batch 1 expiry -> commit_and_product
  assert.deepEqual(
    getNextPhysicalBatchFocusStep({ current: "product", isUnitQtyActive: true, batchCount: 2 }),
    { kind: "unit", batchIndex: 0 }
  );
  assert.deepEqual(
    getNextPhysicalBatchFocusStep({ current: "unit", isUnitQtyActive: true, batchIndex: 0, batchCount: 2 }),
    { kind: "physical", batchIndex: 0 }
  );
  assert.deepEqual(
    getNextPhysicalBatchFocusStep({ current: "physical", isUnitQtyActive: true, batchIndex: 0, batchCount: 2 }),
    { kind: "expiry", batchIndex: 0 }
  );
  assert.deepEqual(
    getNextPhysicalBatchFocusStep({ current: "expiry", isUnitQtyActive: true, batchIndex: 0, batchCount: 2 }),
    { kind: "unit", batchIndex: 1 }
  );
  assert.deepEqual(
    getNextPhysicalBatchFocusStep({ current: "unit", isUnitQtyActive: true, batchIndex: 1, batchCount: 2 }),
    { kind: "physical", batchIndex: 1 }
  );
  assert.deepEqual(
    getNextPhysicalBatchFocusStep({ current: "physical", isUnitQtyActive: true, batchIndex: 1, batchCount: 2 }),
    { kind: "expiry", batchIndex: 1 }
  );
  assert.deepEqual(
    getNextPhysicalBatchFocusStep({ current: "expiry", isUnitQtyActive: true, batchIndex: 1, batchCount: 2 }),
    { kind: "commit_and_product" }
  );

  // Non-X product with 2 expiry batches skips Unit Qty:
  // Product -> batch 0 physical -> batch 0 expiry -> batch 1 physical -> batch 1 expiry -> commit_and_product
  assert.deepEqual(
    getNextPhysicalBatchFocusStep({ current: "product", isUnitQtyActive: false, batchCount: 2 }),
    { kind: "physical", batchIndex: 0 }
  );
  assert.deepEqual(
    getNextPhysicalBatchFocusStep({ current: "physical", isUnitQtyActive: false, batchIndex: 0, batchCount: 2 }),
    { kind: "expiry", batchIndex: 0 }
  );
  assert.deepEqual(
    getNextPhysicalBatchFocusStep({ current: "expiry", isUnitQtyActive: false, batchIndex: 0, batchCount: 2 }),
    { kind: "physical", batchIndex: 1 }
  );
  assert.deepEqual(
    getNextPhysicalBatchFocusStep({ current: "expiry", isUnitQtyActive: false, batchIndex: 1, batchCount: 2 }),
    { kind: "commit_and_product" }
  );
});

test("resolveAdditivePhysicalBatches creates paired Unit Qty & Physical closing inputs per expiry date, sums across batches, restores unsorted drafts, and clears on post", () => {
  const pack160 = extractPackXMultiplierFromText("AJINO MOTO-160X100G");

  // 1. User enters 20 cartons on Batch 0 (2026-12-25) and clicks "+" to add a 2nd expiry date ("")
  const afterAddSlot = resolveAdditivePhysicalBatches({
    storedPhysicalStock: 1000,
    packInfo: pack160,
    displayExpirySlots: ["2026-12-25", ""],
    hasManualExpiryOverride: true,
    batchQtyOverrides: {
      0: { source: "physical", value: 20 },
    },
  });
  assert.equal(afterAddSlot.batches.length, 2);
  assert.equal(afterAddSlot.batches[0].expiryDate, "2026-12-25");
  assert.equal(afterAddSlot.batches[0].inputPhysicalQty, 20);
  assert.equal(afterAddSlot.batches[0].inputUnitQty, 3200);
  assert.equal(afterAddSlot.batches[0].effectiveQty, 3200);
  // New 2nd expiry date gets its own empty Physical closing & Unit Qty inputs
  assert.equal(afterAddSlot.batches[1].expiryDate, "");
  assert.equal(afterAddSlot.batches[1].inputPhysicalQty, null);
  assert.equal(afterAddSlot.batches[1].inputUnitQty, null);
  assert.equal(afterAddSlot.batches[1].effectiveQty, 0);
  assert.equal(afterAddSlot.totalPendingAddQty, 3200);
  assert.equal(afterAddSlot.totalPhysicalStock, 4200);

  // 2. User fills Batch 1 with 5+5 = 10 cartons (or Unit Qty 1600) and expiry 2026-06-15 -> sums cleanly across both batches
  const twoBatchesFilled = resolveAdditivePhysicalBatches({
    storedPhysicalStock: 1000,
    packInfo: pack160,
    displayExpirySlots: ["2026-12-25", "2026-06-15"],
    hasManualExpiryOverride: true,
    batchQtyOverrides: {
      0: { source: "physical", value: evaluatePhysicalQtyExpression("10+10")! },
      1: { source: "physical", value: evaluatePhysicalQtyExpression("5+5")! },
    },
  });
  assert.equal(twoBatchesFilled.batches[0].inputPhysicalQty, 20);
  assert.equal(twoBatchesFilled.batches[0].inputUnitQty, 3200);
  assert.equal(twoBatchesFilled.batches[1].inputPhysicalQty, 10);
  assert.equal(twoBatchesFilled.batches[1].inputUnitQty, 1600);
  assert.equal(twoBatchesFilled.totalEnteredPhysicalQty, 30);
  assert.equal(twoBatchesFilled.totalInputUnitQty, 4800);
  assert.equal(twoBatchesFilled.totalPendingAddQty, 4800);
  assert.equal(twoBatchesFilled.totalPhysicalStock, 5800);

  // 3. Reloading an unposted draft preserves exact unsorted expiry-to-qty pairing from savedItem.expiryBatches
  const reloadedDraft = resolveAdditivePhysicalBatches({
    storedPhysicalStock: 1000,
    packInfo: pack160,
    // Even if expiryInfo sorted dates chronologically ["2026-06-15", "2026-12-25"],
    // savedItem.expiryBatches preserves each batch's exact paired date & qty!
    displayExpirySlots: ["2026-06-15", "2026-12-25"],
    hasManualExpiryOverride: false,
    savedItem: {
      isDraft: true,
      pendingAddQty: 4800,
      expiryBatches: [
        { expiryDate: "2026-12-25", enteredPhysicalQty: 20, unitQty: 3200, effectiveQty: 3200 },
        { expiryDate: "2026-06-15", enteredPhysicalQty: 10, unitQty: 1600, effectiveQty: 1600 },
      ],
    },
  });
  assert.equal(reloadedDraft.batches.length, 2);
  assert.equal(reloadedDraft.batches[0].expiryDate, "2026-12-25");
  assert.equal(reloadedDraft.batches[0].inputPhysicalQty, 20);
  assert.equal(reloadedDraft.batches[0].inputUnitQty, 3200);
  assert.equal(reloadedDraft.batches[1].expiryDate, "2026-06-15");
  assert.equal(reloadedDraft.batches[1].inputPhysicalQty, 10);
  assert.equal(reloadedDraft.batches[1].inputUnitQty, 1600);
  assert.equal(reloadedDraft.totalPendingAddQty, 4800);

  // 4. Removing Batch 1 locally immediately shrinks batches to 1 even before savedItem.expiryBatches updates from server
  const afterRemove = resolveAdditivePhysicalBatches({
    storedPhysicalStock: 1000,
    packInfo: pack160,
    displayExpirySlots: ["2026-12-25"],
    hasManualExpiryOverride: true,
    batchQtyOverrides: {
      0: { source: "unit", value: 3200 },
    },
    savedItem: {
      isDraft: true,
      pendingAddQty: 4800,
      expiryBatches: [
        { expiryDate: "2026-12-25", enteredPhysicalQty: 20, unitQty: 3200, effectiveQty: 3200 },
        { expiryDate: "2026-06-15", enteredPhysicalQty: 10, unitQty: 1600, effectiveQty: 1600 },
      ],
    },
  });
  assert.equal(afterRemove.batches.length, 1);
  assert.equal(afterRemove.batches[0].expiryDate, "2026-12-25");
  assert.equal(afterRemove.totalPendingAddQty, 3200);
  assert.equal(afterRemove.totalPhysicalStock, 4200);

  // 5. Legacy single-slot draft (saved without expiryBatches) still restores cleanly into slot 0
  const legacyDraft = resolveAdditivePhysicalBatches({
    storedPhysicalStock: 500,
    packInfo: pack160,
    displayExpirySlots: ["2027-01-10"],
    savedItem: {
      isDraft: true,
      basePhysicalStock: 500,
      pendingAddQty: 3200,
      enteredPhysicalQty: 20,
      unitQty: 3200,
      physicalClosing: 3700,
    },
  });
  assert.equal(legacyDraft.batches.length, 1);
  assert.equal(legacyDraft.batches[0].inputPhysicalQty, 20);
  assert.equal(legacyDraft.batches[0].inputUnitQty, 3200);
  assert.equal(legacyDraft.totalPendingAddQty, 3200);

  // 6. Once posted (isDraft: false), all expiry rows clear their Unit Qty & Physical closing back to empty (null)
  const afterPost = resolveAdditivePhysicalBatches({
    storedPhysicalStock: 5800,
    packInfo: pack160,
    displayExpirySlots: ["2026-06-15", "2026-12-25"],
    savedItem: {
      isDraft: false,
      pendingAddQty: 0,
      physicalClosing: 5800,
      expiryBatches: [
        { expiryDate: "2026-12-25", enteredPhysicalQty: 20, unitQty: 3200, effectiveQty: 3200 },
        { expiryDate: "2026-06-15", enteredPhysicalQty: 10, unitQty: 1600, effectiveQty: 1600 },
      ],
    },
  });
  assert.equal(afterPost.batches.length, 2);
  assert.equal(afterPost.hasPendingEntry, false);
  assert.equal(afterPost.batches[0].inputPhysicalQty, null);
  assert.equal(afterPost.batches[0].inputUnitQty, null);
  assert.equal(afterPost.batches[1].inputPhysicalQty, null);
  assert.equal(afterPost.batches[1].inputUnitQty, null);
  assert.equal(afterPost.totalPendingAddQty, 0);
  assert.equal(afterPost.totalPhysicalStock, 5800);
});
