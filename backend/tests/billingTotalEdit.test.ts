import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  deriveUnitRateFromSubTotal,
  formatEditableRateValue,
  parseEditableAmountInput,
  recalculateLineFromGrandTotal,
  reconcileCartToTargetGrandTotal,
} from "../../frontend/src/app/utils/billingTotalEditUtils.ts";

test("parseEditableAmountInput parses formatted currency strings cleanly and rejects invalid/negative values", () => {
  assert.equal(parseEditableAmountInput("4,500.00"), 4500);
  assert.equal(parseEditableAmountInput(" 125.75 "), 125.75);
  assert.equal(parseEditableAmountInput("0"), 0);
  assert.equal(parseEditableAmountInput(""), null);
  assert.equal(parseEditableAmountInput("-50"), null);
  assert.equal(parseEditableAmountInput("abc"), null);
});

test("deriveUnitRateFromSubTotal accurately back-calculates unit rate from edited top-bar total", () => {
  assert.equal(deriveUnitRateFromSubTotal({ quantity: 10, targetSubTotal: 4500 }), 450);
  assert.equal(deriveUnitRateFromSubTotal({ quantity: 3, targetSubTotal: 100 }), 33.3333);
  assert.equal(formatEditableRateValue(450), "450");
  assert.equal(formatEditableRateValue(33.3333), "33.3333");
  assert.equal(deriveUnitRateFromSubTotal({ quantity: 0, targetSubTotal: 100 }), null);
});

test("recalculateLineFromGrandTotal updates Rate, SubTotal, GST, and exact GrandTotal for 0% and GST-bearing lines", () => {
  // 0% GST item: qty 10, edited total -> 4200
  const zeroGst = recalculateLineFromGrandTotal({
    item: {
      productId: "p1",
      godown: "CGD",
      quantity: 10,
      pricePerUnit: 450,
      gstPercent: 0,
      subTotal: 4500,
      grandTotal: 4500,
    },
    targetGrandTotal: 4200,
  });
  assert.equal(zeroGst.grandTotal, 4200);
  assert.equal(zeroGst.subTotal, 4200);
  assert.equal(zeroGst.pricePerUnit, 420);

  // 8% GST item: qty 10, edited total -> 540 (subTotal = 500, tax = 40, rate = 50)
  const eightGst = recalculateLineFromGrandTotal({
    item: {
      productId: "p2",
      godown: "CGD",
      quantity: 10,
      pricePerUnit: 40,
      gstPercent: 8,
      subTotal: 400,
      grandTotal: 432,
    },
    targetGrandTotal: 540,
  });
  assert.equal(eightGst.grandTotal, 540);
  assert.equal(eightGst.subTotal, 500);
  assert.equal(eightGst.gstAmount, 40);
  assert.equal(eightGst.pricePerUnit, 50);

  // Non-divisible total: qty 3, 0% GST, edited total -> 100 (exact 100.00 grandTotal, 33.3333 rate)
  const oddTotal = recalculateLineFromGrandTotal({
    item: {
      productId: "p3",
      godown: "CGD",
      quantity: 3,
      pricePerUnit: 30,
      gstPercent: 0,
      subTotal: 90,
      grandTotal: 90,
    },
    targetGrandTotal: 100,
  });
  assert.equal(oddTotal.grandTotal, 100);
  assert.equal(oddTotal.subTotal, 100);
  assert.equal(oddTotal.pricePerUnit, 33.3333);
});

test("reconcileCartToTargetGrandTotal scales single & multi-item invoices to exact edited Net Grand Total (up or down) with zero cent drift", () => {
  const multiCart: any[] = [
    { productId: "p1", godown: "CGD", quantity: 4, pricePerUnit: 700, gstPercent: 0, subTotal: 2800, grandTotal: 2800 },
    { productId: "p2", godown: "CGD", quantity: 1, pricePerUnit: 333.33, gstPercent: 8, subTotal: 333.33, grandTotal: 360 },
    { productId: "p3", godown: "CSD", quantity: 2, pricePerUnit: 420, gstPercent: 0, subTotal: 840, grandTotal: 840 },
  ];

  // Decrease from 4000.00 -> 3500.00
  const scaledDown = reconcileCartToTargetGrandTotal({
    cartItems: multiCart,
    targetGrandTotal: 3500,
  });
  const downSum = Number(scaledDown.reduce((s, it) => s + it.grandTotal, 0).toFixed(2));
  assert.equal(downSum, 3500);
  assert.equal(scaledDown[1].gstPercent, 8);
  assert.equal(Number((scaledDown[1].subTotal + (scaledDown[1].gstAmount || 0)).toFixed(2)), scaledDown[1].grandTotal);

  // Increase from 4000.00 -> 4123.45 (checks penny rounding absorption)
  const scaledUp = reconcileCartToTargetGrandTotal({
    cartItems: multiCart,
    targetGrandTotal: 4123.45,
  });
  const upSum = Number(scaledUp.reduce((s, it) => s + it.grandTotal, 0).toFixed(2));
  assert.equal(upSum, 4123.45);

  // Single-item bill -> exact update
  const single = reconcileCartToTargetGrandTotal({
    cartItems: [multiCart[0]],
    targetGrandTotal: 3000,
  });
  assert.equal(single[0].grandTotal, 3000);
  assert.equal(single[0].pricePerUnit, 750);
});

test("Both SalesPage and PurchasePage expose editable Line Total and Net Grand Total inputs", () => {
  const salesSrc = fs.readFileSync(path.resolve("frontend/src/app/pages/SalesPage.tsx"), "utf8");
  const purchaseSrc = fs.readFileSync(path.resolve("frontend/src/app/pages/PurchasePage.tsx"), "utf8");

  assert.equal(salesSrc.includes("data-sales-cart-total"), true, "SalesPage cart rows must have editable Total input");
  assert.equal(salesSrc.includes("data-sales-grand-total-input"), true, "SalesPage footer must have editable Net Grand Total input");
  assert.equal(salesSrc.includes("handleUpdateCartItemTotal"), true);
  assert.equal(salesSrc.includes("handleCommitInvoiceGrandTotal"), true);

  assert.equal(purchaseSrc.includes("data-purchase-cart-total"), true, "PurchasePage cart rows must have editable Total input");
  assert.equal(purchaseSrc.includes("data-purchase-grand-total-input"), true, "PurchasePage footer must have editable Net Grand Total input");
  assert.equal(purchaseSrc.includes("handleUpdateCartItemTotal"), true);
  assert.equal(purchaseSrc.includes("handleCommitInvoiceGrandTotal"), true);
});
