import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  divideSalesPriceBy108,
  formatDividedSalesPrice,
  resolveSalesLineBilling,
  SALES_PRICE_DIVISOR,
} from "../../frontend/src/app/utils/salesPriceUtils.js";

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
