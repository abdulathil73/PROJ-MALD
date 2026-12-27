import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CASH_BILLING_PAYMENT_METHODS,
  EMPTY_SPLIT_PAYMENT_INPUTS,
  applyCashBillingAutofill,
  applyCashBillingSplitChange,
  computeAutofillSplitAmount,
  getEntryCreditPaidAmount,
  hydrateCashBillingPaymentState,
  isCashSalesBillingMode,
  parseSplitPaymentInputs,
  reconcileCashAutoTally,
  resolveBillingPayments,
} from "../../frontend/src/app/utils/splitPaymentUtils.ts";

test("isCashSalesBillingMode enables 3-method split payment (Cash, Transfer, Card) ONLY in Sales Billing (Cash)", () => {
  assert.equal(isCashSalesBillingMode("billing", "cash"), true);
  assert.equal(isCashSalesBillingMode("billing", "credit"), false);
  assert.equal(isCashSalesBillingMode("billing", "card"), false);
  assert.equal(isCashSalesBillingMode("billing", "transfer"), false);
  assert.equal(isCashSalesBillingMode("quotation", "cash"), false);
  assert.equal(isCashSalesBillingMode("delivery_note", "cash"), false);
  assert.equal(isCashSalesBillingMode("credit_note", "cash"), false);
  assert.equal(isCashSalesBillingMode("stock_transfer", "cash"), false);
  assert.equal(isCashSalesBillingMode("purchase", "cash"), false);
  assert.deepEqual([...CASH_BILLING_PAYMENT_METHODS], ["cash", "transfer", "card"]);
});

test("resolveBillingPayments splits 100 MVR as 50 Cash + 30 Card + 20 Transfer (fully paid)", () => {
  const res = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 50, transfer: 20, card: 30 },
    grandTotal: 100,
  });

  assert.equal(res.isValid, true);
  assert.equal(res.effectivePaymentType, "cash");
  assert.equal(res.nonCreditPaidAmount, 100);
  assert.equal(res.creditAmount, 0);
  assert.equal(res.isPaid, true);
  assert.deepEqual(res.payments, [
    { method: "cash", amount: 50 },
    { method: "transfer", amount: 20 },
    { method: "card", amount: 30 },
  ]);
});

test("resolveBillingPayments defaults to 100% Cash when all 3 split inputs are blank", () => {
  const res = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 0, transfer: 0, card: 0 },
    grandTotal: 100,
  });

  assert.equal(res.isValid, true);
  assert.equal(res.effectivePaymentType, "cash");
  assert.equal(res.nonCreditPaidAmount, 100);
  assert.equal(res.creditAmount, 0);
  assert.equal(res.isPaid, true);
  assert.deepEqual(res.payments, [{ method: "cash", amount: 100 }]);
});

test("resolveBillingPayments handles full single method entered in Cash, Transfer, or Card and ignores credit in Cash split", () => {
  const cardOnly = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 0, transfer: 0, card: 450 },
    grandTotal: 450,
  });
  assert.equal(cardOnly.isValid, true);
  assert.equal(cardOnly.effectivePaymentType, "card");
  assert.equal(cardOnly.isPaid, true);
  assert.deepEqual(cardOnly.payments, [{ method: "card", amount: 450 }]);

  const transferOnly = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 0, transfer: 800, card: 0 },
    grandTotal: 800,
  });
  assert.equal(transferOnly.isValid, true);
  assert.equal(transferOnly.effectivePaymentType, "transfer");
  assert.equal(transferOnly.isPaid, true);
  assert.deepEqual(transferOnly.payments, [{ method: "transfer", amount: 800 }]);

  // Stale credit value in splitPayments is ignored in Cash Billing split (only Cash/Transfer/Card allowed)
  const staleCredit = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 400, credit: 100, transfer: 300, card: 300 },
    grandTotal: 1000,
  });
  assert.equal(staleCredit.isValid, true);
  assert.equal(staleCredit.creditAmount, 0);
  assert.equal(staleCredit.nonCreditPaidAmount, 1000);
  assert.equal(staleCredit.isPaid, true);
  assert.deepEqual(staleCredit.payments, [
    { method: "cash", amount: 400 },
    { method: "transfer", amount: 300 },
    { method: "card", amount: 300 },
  ]);
});

test("resolveBillingPayments rejects underpaid, overpaid, or negative split allocations", () => {
  const underRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 50, transfer: 0, card: 30 },
    grandTotal: 100,
  });
  assert.equal(underRes.isValid, false);
  assert.match(underRes.error || "", /Remaining MVR 20\.00/i);

  const overRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 60, transfer: 20, card: 40 },
    grandTotal: 100,
  });
  assert.equal(overRes.isValid, false);
  assert.match(overRes.error || "", /Overpaid by MVR 20\.00/i);

  const negRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 150, transfer: -50, card: 0 },
    grandTotal: 100,
  });
  assert.equal(negRes.isValid, false);
});

test("resolveBillingPayments ignores split state outside Sales Billing (Cash)", () => {
  const creditBilling = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "credit",
    splitPayments: { cash: 50, transfer: 0, card: 0 },
    grandTotal: 100,
  });
  assert.equal(creditBilling.isValid, true);
  assert.equal(creditBilling.effectivePaymentType, "credit");
  assert.equal(creditBilling.nonCreditPaidAmount, 0);
  assert.equal(creditBilling.creditAmount, 100);
  assert.deepEqual(creditBilling.payments, [{ method: "credit", amount: 100 }]);

  const quotation = resolveBillingPayments({
    transactionType: "quotation",
    paymentType: "cash",
    splitPayments: { cash: 50, transfer: 0, card: 0 },
    grandTotal: 100,
  });
  assert.equal(quotation.isValid, true);
  assert.equal(quotation.effectivePaymentType, "cash");
  assert.deepEqual(quotation.payments, [{ method: "cash", amount: 100 }]);
});

test("computeAutofillSplitAmount & parseSplitPaymentInputs handle decimals accurately", () => {
  const parsed = parseSplitPaymentInputs({
    cash: "50",
    credit: "99",
    transfer: "",
    card: "30",
  });
  assert.deepEqual(parsed, { cash: 50, transfer: 0, card: 30 });

  const fillTransfer = computeAutofillSplitAmount(parsed, "transfer", 100);
  assert.equal(fillTransfer, 20);
});

test("getEntryCreditPaidAmount accounts for upfront split payments without double counting", () => {
  const splitPayments = [
    { method: "cash", amount: 50 },
    { method: "card", amount: 30 },
    { method: "credit", amount: 20 },
  ];

  assert.equal(getEntryCreditPaidAmount({ paidAmount: 80, payments: splitPayments }), 80);
  assert.equal(getEntryCreditPaidAmount({ paidAmount: 90, payments: splitPayments }), 90);
  assert.equal(getEntryCreditPaidAmount({ paidAmount: 0, payments: splitPayments }), 80);
});

test("hydrateCashBillingPaymentState restores split and single methods cleanly", () => {
  const multi = hydrateCashBillingPaymentState({
    paymentType: "cash",
    payments: [
      { method: "cash", amount: 50 },
      { method: "card", amount: 30 },
      { method: "transfer", amount: 20 },
    ],
  });
  assert.equal(multi.billingMode, "cash");
  assert.equal(multi.splitInputs.cash, "50.00");
  assert.equal(multi.splitInputs.card, "30.00");
  assert.equal(multi.splitInputs.transfer, "20.00");
  assert.equal(multi.splitInputs.credit, undefined);

  const singleCard = hydrateCashBillingPaymentState({
    paymentType: "card",
    payments: [{ method: "card", amount: 100 }],
  });
  assert.equal(singleCard.billingMode, "cash");
  assert.equal(singleCard.splitInputs.card, "100.00");

  const pureCredit = hydrateCashBillingPaymentState({
    paymentType: "credit",
    payments: [{ method: "credit", amount: 100 }],
  });
  assert.equal(pureCredit.billingMode, "credit");
});

test("Sales Billing auto-fills total bill into Cash and auto-tallies Cash when Transfer and Card are entered (1000 -> 700 -> 500)", () => {
  // 1. Bill total is 1000 -> automatically goes to Cash (1000.00)
  const initial = reconcileCashAutoTally(EMPTY_SPLIT_PAYMENT_INPUTS, 1000);
  assert.deepEqual(initial, { cash: "1000.00", transfer: "", card: "" });

  // 2. User enters Transfer = 300 -> Cash automatically tallies to 700.00
  const afterTransfer = applyCashBillingSplitChange(initial, "transfer", "300", 1000);
  assert.deepEqual(afterTransfer, { cash: "700.00", transfer: "300", card: "" });

  const resolvedAfterTransfer = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: parseSplitPaymentInputs(afterTransfer),
    grandTotal: 1000,
  });
  assert.equal(resolvedAfterTransfer.isValid, true);
  assert.deepEqual(resolvedAfterTransfer.payments, [
    { method: "cash", amount: 700 },
    { method: "transfer", amount: 300 },
  ]);

  // 3. User enters Card = 200 -> Cash automatically tallies to 500.00
  const afterCard = applyCashBillingSplitChange(afterTransfer, "card", "200", 1000);
  assert.deepEqual(afterCard, { cash: "500.00", transfer: "300", card: "200" });

  const resolvedAfterCard = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: parseSplitPaymentInputs(afterCard),
    grandTotal: 1000,
  });
  assert.equal(resolvedAfterCard.isValid, true);
  assert.deepEqual(resolvedAfterCard.payments, [
    { method: "cash", amount: 500 },
    { method: "transfer", amount: 300 },
    { method: "card", amount: 200 },
  ]);

  // 4. Adding another item making bill 1500 tallies Cash up to 1000.00 while preserving Transfer 300 & Card 200
  const afterCartIncrease = reconcileCashAutoTally(afterCard, 1500);
  assert.deepEqual(afterCartIncrease, { cash: "1000.00", transfer: "300", card: "200" });

  // 5. Clearing Transfer tallies Cash back up to 800.00 (1000 - 200 card)
  const afterClearTransfer = applyCashBillingSplitChange(afterCard, "transfer", "", 1000);
  assert.deepEqual(afterClearTransfer, { cash: "800.00", transfer: "", card: "200" });

  // 6. Full Transfer (1000) sets Cash to "" (0) so invoice resolves as 100% Transfer
  const fullTransfer = applyCashBillingAutofill(initial, "transfer", 1000, false);
  assert.deepEqual(fullTransfer, { cash: "", transfer: "1000.00", card: "" });
  const resolvedTransferOnly = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: parseSplitPaymentInputs(fullTransfer),
    grandTotal: 1000,
  });
  assert.equal(resolvedTransferOnly.isValid, true);
  assert.equal(resolvedTransferOnly.effectivePaymentType, "transfer");

  // 7. Clicking Fill on Card when Transfer is 300 fills remaining 700 into Card and sets Cash to ""
  const fillRemainingCard = applyCashBillingAutofill(afterTransfer, "card", 1000, false);
  assert.deepEqual(fillRemainingCard, { cash: "", transfer: "300", card: "700.00" });

  // 8. Empty cart (grandTotal = 0) clears all fields
  assert.deepEqual(reconcileCashAutoTally(afterCard, 0), EMPTY_SPLIT_PAYMENT_INPUTS);
});

test("SSR SalesPage automatically displays full bill total (1000.00) in Cash input and tallies Cash when Transfer/Card are set", async () => {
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
      id: "p1",
      name: "SUGAR 50KG",
      category: "Grains",
      unit: "kg",
      buyPrice: 400,
      sellPrice: 500,
      stock: 100,
      godownStocks: { CGD: 100 },
      isPerishable: false,
      expiryDays: 0,
    },
  ];

  // Cart has 1,000 MVR total, no split entered yet -> Cash input MUST auto-populate "1000.00"
  (globalThis as any).localStorage.setItem(
    "rjgoc_draft:default:anon:sales.city_sales.billing.cartItems",
    JSON.stringify([
      {
        productId: "p1",
        godown: "CGD",
        quantity: 2,
        pricePerUnit: 500,
        gstPercent: 0,
        subTotal: 1000,
        grandTotal: 1000,
      },
    ])
  );

  const htmlDefaultCash = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products,
      customers: [],
      suppliers: [],
      entries: [],
      activeCompanyId: "city_sales",
      transactionType: "billing",
      paymentType: "cash",
      setPaymentType: () => {},
      isInvoiceOpen: false,
      onAddEntry: async () => null,
      onAddCustomer: async () => null,
      viewMode: "new",
      setViewMode: () => {},
    })
  );

  assert.match(
    htmlDefaultCash,
    /id="cash-split-cash"[^>]*value="1000\.00"/,
    "Cash input must automatically display 1000.00 for a 1000 MVR bill"
  );

  // With Transfer = 300 and Card = 200 -> Cash input MUST tally to 500.00
  (globalThis as any).localStorage.setItem(
    "rjgoc_draft:default:anon:sales.city_sales.billing.splitPaymentInputs",
    JSON.stringify({ cash: "1000.00", transfer: "300", card: "200" })
  );

  const htmlTallied = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products,
      customers: [],
      suppliers: [],
      entries: [],
      activeCompanyId: "city_sales",
      transactionType: "billing",
      paymentType: "cash",
      setPaymentType: () => {},
      isInvoiceOpen: false,
      onAddEntry: async () => null,
      onAddCustomer: async () => null,
      viewMode: "new",
      setViewMode: () => {},
    })
  );
  (globalThis as any).localStorage.clear();

  assert.match(
    htmlTallied,
    /id="cash-split-cash"[^>]*value="500\.00"/,
    "Cash input must automatically tally to 500.00 when Transfer=300 and Card=200 on a 1000 MVR bill"
  );
});
