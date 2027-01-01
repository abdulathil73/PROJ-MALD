import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  SALES_PRICE_DIVISOR,
  SALES_PRICE_TIER_OPTIONS,
  computeSalesTierRate,
  divideSalesPriceBy108,
  formatDividedSalesPrice,
  getProductStandardBuyCost,
  normalizeSalesPriceTier,
  repriceSalesCartForTier,
  resolveSalesLineBilling,
} from "../../frontend/src/app/utils/salesPriceUtils.ts";

describe("Sales Billing optional Price input (÷1.08 + product GST)", () => {
  it("divides entered price by 1.08 and formats to 2 decimal places", () => {
    assert.equal(SALES_PRICE_DIVISOR, 1.08);
    assert.equal(divideSalesPriceBy108("108"), 100);
    assert.equal(formatDividedSalesPrice(100), "100.00");
    assert.equal(divideSalesPriceBy108("100"), 92.59);
    assert.equal(formatDividedSalesPrice(92.59), "92.59");
    assert.equal(divideSalesPriceBy108("54"), 50);
    assert.equal(divideSalesPriceBy108(""), null);
    assert.equal(divideSalesPriceBy108("0"), null);
    assert.equal(divideSalesPriceBy108("-20"), null);
  });

  it("uses fixed Rate when optional Price input is left blank", () => {
    const res = resolveSalesLineBilling({
      quantity: 3,
      fixedRate: 150,
      priceInput: "",
      isPriceConverted: false,
      gstPercent: 8,
    });
    assert.equal(res.usedCustomPrice, false);
    assert.equal(res.effectiveUnitRate, 150);
    assert.equal(res.subTotal, 450);
    assert.equal(res.gstAmount, 36);
    assert.equal(res.grandTotal, 486);
  });

  it("uses converted Price + product's respective GST in grand total without double-dividing", () => {
    // 1) User typed 108 -> divided in-place to 100.00 (isPriceConverted = true)
    const converted8 = resolveSalesLineBilling({
      quantity: 2,
      fixedRate: 150,
      priceInput: "100.00",
      isPriceConverted: true,
      gstPercent: 8,
    });
    assert.equal(converted8.usedCustomPrice, true);
    assert.equal(converted8.effectiveUnitRate, 100);
    assert.equal(converted8.subTotal, 200);
    assert.equal(converted8.gstAmount, 16);
    assert.equal(converted8.grandTotal, 216);

    // 2) Same 100.00 on a 0% GST product -> grand total = 200 + 0% GST = 200
    const converted0 = resolveSalesLineBilling({
      quantity: 2,
      fixedRate: 150,
      priceInput: "100.00",
      isPriceConverted: true,
      gstPercent: 0,
    });
    assert.equal(converted0.usedCustomPrice, true);
    assert.equal(converted0.subTotal, 200);
    assert.equal(converted0.gstAmount, 0);
    assert.equal(converted0.grandTotal, 200);

    // 3) Same 100.00 on a 12% GST product -> grand total = 200 + 12% GST = 224
    const converted12 = resolveSalesLineBilling({
      quantity: 2,
      fixedRate: 150,
      priceInput: "100.00",
      isPriceConverted: true,
      gstPercent: 12,
    });
    assert.equal(converted12.gstAmount, 24);
    assert.equal(converted12.grandTotal, 224);
  });

  it("divides once automatically if billed before blur/Enter conversion", () => {
    const res = resolveSalesLineBilling({
      quantity: 1,
      fixedRate: 150,
      priceInput: "108",
      isPriceConverted: false,
      gstPercent: 8,
    });
    assert.equal(res.usedCustomPrice, true);
    assert.equal(res.effectiveUnitRate, 100);
    assert.equal(res.subTotal, 100);
    assert.equal(res.gstAmount, 8);
    assert.equal(res.grandTotal, 108);
  });
});

describe("Sales Invoice Price Tier dropdown (Standard Buy Cost + unique tier %)", () => {
  const sampleProducts: any[] = [
    {
      id: "p_chilli",
      name: "DRY CHILLI-10X1KG",
      unit: "kg",
      buyPrice: 113,
      sellPrice: 130,
      packingType: "1KG, 10KG-BAG, .100GM",
      packingTypes: ["1KG", "10KG-BAG", ".100GM"],
      packingPrices: { "1KG": 130, "10KG-BAG": 1200, ".100GM": 15 },
      gstPercent: 8,
    },
    {
      id: "p_pappadam",
      name: "PAPPADAM-60X100G-RJ",
      unit: "PKT",
      buyPrice: 4.69,
      sellPrice: 5.56,
      packingType: "1PKT, 60-PKT-BOX",
      packingTypes: ["1PKT", "60-PKT-BOX"],
      packingPrices: { "1PKT": 5.56, "60-PKT-BOX": 300.93 },
      gstPercent: 0,
    },
    {
      id: "p_nocost",
      name: "NO COST ITEM",
      unit: "kg",
      buyPrice: 0,
      sellPrice: 95,
      gstPercent: 0,
    },
  ];

  it("exposes all 5 invoice tier options with exact percentages (None 0%, Sister Concern 5%, Super Wholesale 7%, Restaurant 10%, 5 Star Hotel 15%)", () => {
    assert.equal(SALES_PRICE_TIER_OPTIONS.length, 5);
    assert.deepEqual(
      SALES_PRICE_TIER_OPTIONS.map((o) => [o.id, o.markupPercent]),
      [
        ["none", 0],
        ["sister_concern", 5],
        ["super_wholesale", 7],
        ["restaurant", 10],
        ["five_star_hotel", 15],
      ]
    );
    assert.equal(normalizeSalesPriceTier("Sister Concern"), "sister_concern");
    assert.equal(normalizeSalesPriceTier("5 Star Hotel"), "five_star_hotel");
    assert.equal(normalizeSalesPriceTier("unknown"), "none");
  });

  it("calculates rate as Standard Buy Cost + tier % across base and packed units", () => {
    const chilli = sampleProducts[0];
    // 1KG: buy cost = 113
    assert.equal(getProductStandardBuyCost(chilli, "1KG"), 113);
    assert.equal(computeSalesTierRate({ product: chilli, packingType: "1KG", tier: "none", normalRate: 130 }).rate, 130);
    assert.equal(computeSalesTierRate({ product: chilli, packingType: "1KG", tier: "sister_concern", normalRate: 130 }).rate, 118.65);
    assert.equal(computeSalesTierRate({ product: chilli, packingType: "1KG", tier: "super_wholesale", normalRate: 130 }).rate, 120.91);
    assert.equal(computeSalesTierRate({ product: chilli, packingType: "1KG", tier: "restaurant", normalRate: 130 }).rate, 124.3);
    assert.equal(computeSalesTierRate({ product: chilli, packingType: "1KG", tier: "five_star_hotel", normalRate: 130 }).rate, 129.95);

    // 10KG-BAG: buy cost = 113 * 10 = 1130
    assert.equal(getProductStandardBuyCost(chilli, "10KG-BAG"), 1130);
    assert.equal(computeSalesTierRate({ product: chilli, packingType: "10KG-BAG", tier: "sister_concern", normalRate: 1200 }).rate, 1186.5);
    assert.equal(computeSalesTierRate({ product: chilli, packingType: "10KG-BAG", tier: "five_star_hotel", normalRate: 1200 }).rate, 1299.5);

    // 60-PKT-BOX: buy cost = 4.69 * 60 = 281.40
    const pap = sampleProducts[1];
    assert.equal(getProductStandardBuyCost(pap, "60-PKT-BOX"), 281.4);
    assert.equal(computeSalesTierRate({ product: pap, packingType: "60-PKT-BOX", tier: "sister_concern", normalRate: 300.93 }).rate, 295.47);
    assert.equal(computeSalesTierRate({ product: pap, packingType: "60-PKT-BOX", tier: "super_wholesale", normalRate: 300.93 }).rate, 301.1);
    assert.equal(computeSalesTierRate({ product: pap, packingType: "60-PKT-BOX", tier: "restaurant", normalRate: 300.93 }).rate, 309.54);
    assert.equal(computeSalesTierRate({ product: pap, packingType: "60-PKT-BOX", tier: "five_star_hotel", normalRate: 300.93 }).rate, 323.61);

    // Product with 0 buy cost safely falls back to normal selling price
    const noCostRes = computeSalesTierRate({
      product: sampleProducts[2],
      packingType: "1KG",
      tier: "restaurant",
      normalRate: 95,
    });
    assert.equal(noCostRes.rate, 95);
    assert.equal(noCostRes.missingBuyCost, true);
    assert.equal(noCostRes.usedTierMarkup, false);
  });

  it("reprices ALL items already in the cart when the invoice tier changes, and restores normal sell prices on None", () => {
    const initialCart: any[] = [
      { productId: "p_chilli", godown: "CGD", quantity: 2, packingType: "1KG", pricePerUnit: 130, gstPercent: 8, subTotal: 260, grandTotal: 280.8 },
      { productId: "p_pappadam", godown: "CGD", quantity: 1, packingType: "60-PKT-BOX", pricePerUnit: 300.93, gstPercent: 0, subTotal: 300.93, grandTotal: 300.93 },
      { productId: "p_nocost", godown: "CGD", quantity: 1, packingType: "1KG", pricePerUnit: 95, gstPercent: 0, subTotal: 95, grandTotal: 95 },
    ];
    const getNormal = (p: any, pt?: string) => (pt && p.packingPrices?.[pt]) || p.sellPrice;

    // Switch invoice to Restaurant (+10%)
    const res10 = repriceSalesCartForTier({
      cartItems: initialCart,
      products: sampleProducts,
      tier: "restaurant",
      getNormalRate: getNormal,
    });
    assert.equal(res10.items[0].pricePerUnit, 124.3);
    assert.equal(res10.items[0].subTotal, 248.6);
    assert.equal(res10.items[0].grandTotal, 268.488);
    assert.equal(res10.items[1].pricePerUnit, 309.54);
    assert.equal(res10.items[2].pricePerUnit, 95);
    assert.deepEqual(res10.missingCostNames, ["NO COST ITEM"]);

    // Switch invoice back to None -> restores normal selling prices
    const resNone = repriceSalesCartForTier({
      cartItems: res10.items,
      products: sampleProducts,
      tier: "none",
      getNormalRate: getNormal,
    });
    assert.equal(resNone.items[0].pricePerUnit, 130);
    assert.equal(resNone.items[1].pricePerUnit, 300.93);
    assert.equal(resNone.items[2].pricePerUnit, 95);
  });

  it("wires the Price Tier dropdown strictly on SalesPage (never PurchasePage)", () => {
    const salesSrc = fs.readFileSync(
      path.join(process.cwd(), "frontend/src/app/pages/SalesPage.tsx"),
      "utf8"
    );
    const purchaseSrc = fs.readFileSync(
      path.join(process.cwd(), "frontend/src/app/pages/PurchasePage.tsx"),
      "utf8"
    );

    assert.ok(salesSrc.includes("PRICE TIER (INVOICE)"), "SalesPage must show Invoice Price Tier dropdown");
    assert.ok(salesSrc.includes("handleChangeSalesPriceTier"), "SalesPage must reprice invoice on tier change");
    assert.ok(salesSrc.includes("SALES_PRICE_TIER_OPTIONS"), "SalesPage must render all 5 price tier options");
    assert.equal(purchaseSrc.includes("SALES_PRICE_TIER_OPTIONS"), false, "PurchasePage must NOT have sales price tiers");
  });
});
