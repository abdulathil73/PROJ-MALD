import test from "node:test";
import assert from "node:assert/strict";
import {
  allocateInwardCostToItems,
  computeInwardCostingSummary,
  type CostingLineItem,
} from "../../frontend/src/app/utils/costingUtils.ts";

const sampleItems: CostingLineItem[] = [
  { id: "i1", name: "Cardamom 10kg", quantity: 10, unitPriceUsd: 60, totalUsd: 600 },
  { id: "i2", name: "Cloves 20kg", quantity: 20, unitPriceUsd: 20, totalUsd: 400 },
];

test("computeInwardCostingSummary converts USD freight to MVR and includes it in grand landed cost", () => {
  const summary = computeInwardCostingSummary({
    items: sampleItems,
    purchaseBillForeign: "",
    activeRate: 15.42,
    freightChargesUsd: "250",
    usdToMvrRate: 15.42,
    feeRows: [{ id: "f1", name: "Customs Duty", amountMvr: 1000 }],
  });

  assert.equal(summary.itemsSubtotalForeign, 1000);
  assert.equal(summary.baseForeignValue, 1000);
  assert.equal(summary.basePurchaseMvr, 15420);
  assert.equal(summary.freightChargesUsd, 250);
  assert.equal(summary.freightChargesMvr, 3855);
  assert.equal(summary.totalFeesMvr, 1000);
  assert.equal(summary.totalAllocatedOverheadsMvr, 4855);
  assert.equal(summary.grandLandedCostMvr, 20275);
});

test("computeInwardCostingSummary keeps freight strictly in USD even when invoice currency is EUR", () => {
  const summary = computeInwardCostingSummary({
    items: sampleItems,
    purchaseBillForeign: "1000",
    activeRate: 16.85,
    freightChargesUsd: "100",
    usdToMvrRate: 15.42,
    feeRows: [],
  });

  assert.equal(summary.basePurchaseMvr, 16850);
  assert.equal(summary.freightChargesUsd, 100);
  assert.equal(summary.freightChargesMvr, 1542);
  assert.equal(summary.grandLandedCostMvr, 18392);
});

test("allocateInwardCostToItems allocates USD freight + MVR fees proportionally across items", () => {
  const summary = computeInwardCostingSummary({
    items: sampleItems,
    purchaseBillForeign: "",
    activeRate: 15.42,
    freightChargesUsd: "250",
    usdToMvrRate: 15.42,
    feeRows: [{ id: "f1", name: "Customs Duty", amountMvr: 1000 }],
  });

  const allocated = allocateInwardCostToItems({
    items: sampleItems,
    activeRate: 15.42,
    basePurchaseMvr: summary.basePurchaseMvr,
    totalAllocatedOverheadsMvr: summary.totalAllocatedOverheadsMvr,
  });

  // 60% / 40% proportional split of 4855 MVR
  assert.ok(Math.abs(allocated[0].allocatedOverheadMvr - 2913) < 0.001);
  assert.ok(Math.abs(allocated[1].allocatedOverheadMvr - 1942) < 0.001);
  assert.ok(
    Math.abs(
      allocated.reduce((s, a) => s + a.totalLandedMvr, 0) - summary.grandLandedCostMvr
    ) < 0.001
  );
  // Item 1 unit cost: (9252 + 2913) / 10 = 1216.50 MVR
  assert.ok(Math.abs(allocated[0].unitLandedCostMvr - 1216.5) < 0.001);
});

test("negative or empty freight charges default cleanly to 0", () => {
  const summary = computeInwardCostingSummary({
    items: [],
    purchaseBillForeign: "500",
    activeRate: 15.42,
    freightChargesUsd: "-50",
    usdToMvrRate: 15.42,
    feeRows: [],
  });

  assert.equal(summary.freightChargesUsd, 0);
  assert.equal(summary.freightChargesMvr, 0);
  assert.equal(summary.grandLandedCostMvr, 7710);
});
