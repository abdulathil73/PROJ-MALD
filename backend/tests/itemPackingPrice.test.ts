import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  getPackingMultiplier,
  isKgFractionalPacking,
  isSellingPriceBlockedBelowCost,
} from "../../frontend/src/app/packingUtils.js";
import { getServerPackingMultiplier } from "../db/mappers.js";

describe("Item creation selling price vs Standard Purchase Cost rule for kg fractional packing", () => {
  it("allows selling price below buy cost when unit is kg and packing type has 0. or leading . (e.g. 0.5, .5, 0.6, .6)", () => {
    assert.equal(isKgFractionalPacking("kg", "0.5"), true);
    assert.equal(isKgFractionalPacking("kg", ".5"), true);
    assert.equal(isKgFractionalPacking("KG", ".6kg"), true);
    assert.equal(isKgFractionalPacking("KG", "0.6kg"), true);
    assert.equal(isKgFractionalPacking("Kg", ".25 kg Pouch"), true);
    assert.equal(isKgFractionalPacking("kilogram", "Pack .75kg"), true);
    assert.equal(getPackingMultiplier(".5", "kg"), 0.5);
    assert.equal(getPackingMultiplier(".25kg", "kg"), 0.25);
    assert.equal(getServerPackingMultiplier(".5kg", "kg"), 0.5);

    assert.equal(
      isSellingPriceBlockedBelowCost({
        unit: "kg",
        packingType: ".5",
        purchaseCost: 100,
        sellingPrice: ".5",
      }),
      false
    );
    assert.equal(
      isSellingPriceBlockedBelowCost({
        unit: "kg",
        packingType: ".6kg",
        purchaseCost: 100,
        sellingPrice: "70",
      }),
      false
    );
    assert.equal(
      isSellingPriceBlockedBelowCost({
        unit: "KG",
        packingType: "0.6kg Bag",
        purchaseCost: 100,
        sellingPrice: "70",
      }),
      false
    );
  });

  it("blocks selling price below buy cost when packing does NOT have fractional 0. / .x (including 1kg, 1.5kg, 10.5kg, .0, empty)", () => {
    assert.equal(isKgFractionalPacking("kg", "1kg"), false);
    assert.equal(isKgFractionalPacking("kg", "1.5kg"), false);
    assert.equal(isKgFractionalPacking("kg", "10.5kg"), false);
    assert.equal(isKgFractionalPacking("kg", "20.5 kg Sack"), false);
    assert.equal(isKgFractionalPacking("kg", "50kg Sack"), false);
    assert.equal(isKgFractionalPacking("kg", "0.0kg"), false);
    assert.equal(isKgFractionalPacking("kg", ".0kg"), false);
    assert.equal(isKgFractionalPacking("kg", ""), false);

    assert.equal(
      isSellingPriceBlockedBelowCost({
        unit: "kg",
        packingType: "1kg",
        purchaseCost: 100,
        sellingPrice: "80",
      }),
      true
    );
    assert.equal(
      isSellingPriceBlockedBelowCost({
        unit: "kg",
        packingType: "10.5kg",
        purchaseCost: 100,
        sellingPrice: "80",
      }),
      true
    );
    assert.equal(
      isSellingPriceBlockedBelowCost({
        unit: "kg",
        packingType: "",
        purchaseCost: 100,
        sellingPrice: "80",
      }),
      true
    );
  });

  it("blocks selling price below buy cost when unit is NOT kg even if packing contains 0.", () => {
    assert.equal(isKgFractionalPacking("pkt", "0.5"), false);
    assert.equal(isKgFractionalPacking("pcs", "0.5 pcs"), false);
    assert.equal(isKgFractionalPacking("box", "0.6 box"), false);

    assert.equal(
      isSellingPriceBlockedBelowCost({
        unit: "pkt",
        packingType: "0.5",
        purchaseCost: 100,
        sellingPrice: "60",
      }),
      true
    );
  });

  it("allows selling price equal to or above buy cost for any unit/packing", () => {
    assert.equal(
      isSellingPriceBlockedBelowCost({
        unit: "kg",
        packingType: "1kg",
        purchaseCost: 100,
        sellingPrice: "100",
      }),
      false
    );
    assert.equal(
      isSellingPriceBlockedBelowCost({
        unit: "pkt",
        packingType: "Standard",
        purchaseCost: 100,
        sellingPrice: "120",
      }),
      false
    );
  });
});

describe("Deleted-then-recreated product visibility (no ghost duplicate)", () => {
  it("clears deleted_products on init and product upsert, and getProducts returns all rows in products", () => {
    const dbSource = fs.readFileSync(path.join(process.cwd(), "backend/db/database.ts"), "utf8");
    assert.ok(dbSource.includes("DELETE FROM deleted_products"), "Expected database.ts to clear deleted_products on init/upsert");
    const getProductsBlock = dbSource.slice(
      dbSource.indexOf("static async getProducts()"),
      dbSource.indexOf("static async getProductsWithStocks()")
    );
    assert.ok(
      !getProductsBlock.includes("deleted_products"),
      "getProducts() must not hide rows that exist in products table"
    );
  });
});
