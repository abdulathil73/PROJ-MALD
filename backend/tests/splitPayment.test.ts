import test from "node:test";
import assert from "node:assert/strict";
import {
  CASH_BILLING_PAYMENT_METHODS,
  computeAutofillSplitAmount,
  getEntryCreditPaidAmount,
  hydrateCashBillingPaymentState,
  isCashSalesBillingMode,
  parseSplitPaymentInputs,
  resolveBillingPayments,
} from "../../frontend/src/app/utils/splitPaymentUtils.ts";

test("isCashSalesBillingMode enables 4-method split payment ONLY in Sales Billing (Cash)", () => {
  assert.equal(isCashSalesBillingMode("billing", "cash"), true);
  assert.equal(isCashSalesBillingMode("billing", "credit"), false);
  assert.equal(isCashSalesBillingMode("billing", "card"), false);
  assert.equal(isCashSalesBillingMode("billing", "transfer"), false);
  assert.equal(isCashSalesBillingMode("quotation", "cash"), false);
  assert.equal(isCashSalesBillingMode("delivery_note", "cash"), false);
  assert.equal(isCashSalesBillingMode("credit_note", "cash"), false);
  assert.equal(isCashSalesBillingMode("stock_transfer", "cash"), false);
  assert.equal(isCashSalesBillingMode("purchase", "cash"), false);
  assert.deepEqual([...CASH_BILLING_PAYMENT_METHODS], ["cash", "credit", "transfer", "card"]);
});

test("resolveBillingPayments splits 100 MVR as 50 Cash + 30 Card + 20 Transfer (fully paid)", () => {
  const res = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 50, credit: 0, transfer: 20, card: 30 },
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

test("resolveBillingPayments defaults to 100% Cash when all 4 split inputs are blank", () => {
  const res = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 0, credit: 0, transfer: 0, card: 0 },
    grandTotal: 100,
  });

  assert.equal(res.isValid, true);
  assert.equal(res.effectivePaymentType, "cash");
  assert.equal(res.nonCreditPaidAmount, 100);
  assert.equal(res.creditAmount, 0);
  assert.equal(res.isPaid, true);
  assert.deepEqual(res.payments, [{ method: "cash", amount: 100 }]);
});

test("resolveBillingPayments handles full single method entered in any of the 4 boxes", () => {
  const cardOnly = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 0, credit: 0, transfer: 0, card: 450 },
    grandTotal: 450,
  });
  assert.equal(cardOnly.isValid, true);
  assert.equal(cardOnly.effectivePaymentType, "card");
  assert.equal(cardOnly.isPaid, true);
  assert.deepEqual(cardOnly.payments, [{ method: "card", amount: 450 }]);

  const transferOnly = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 0, credit: 0, transfer: 800, card: 0 },
    grandTotal: 800,
  });
  assert.equal(transferOnly.isValid, true);
  assert.equal(transferOnly.effectivePaymentType, "transfer");
  assert.equal(transferOnly.isPaid, true);
  assert.deepEqual(transferOnly.payments, [{ method: "transfer", amount: 800 }]);

  const creditOnly = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 0, credit: 600, transfer: 0, card: 0 },
    grandTotal: 600,
  });
  assert.equal(creditOnly.isValid, true);
  assert.equal(creditOnly.effectivePaymentType, "credit");
  assert.equal(creditOnly.nonCreditPaidAmount, 0);
  assert.equal(creditOnly.creditAmount, 600);
  assert.equal(creditOnly.isPaid, false);
  assert.deepEqual(creditOnly.payments, [{ method: "credit", amount: 600 }]);
});

test("resolveBillingPayments handles 4-way split (Cash + Credit + Transfer + Card)", () => {
  const res = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 400, credit: 100, transfer: 300, card: 200 },
    grandTotal: 1000,
  });

  assert.equal(res.isValid, true);
  assert.equal(res.effectivePaymentType, "credit");
  assert.equal(res.nonCreditPaidAmount, 900);
  assert.equal(res.creditAmount, 100);
  assert.equal(res.isPaid, false);
  assert.deepEqual(res.payments, [
    { method: "cash", amount: 400 },
    { method: "credit", amount: 100 },
    { method: "transfer", amount: 300 },
    { method: "card", amount: 200 },
  ]);
});

test("resolveBillingPayments rejects underpaid, overpaid, or negative split allocations", () => {
  const underRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 50, credit: 0, transfer: 0, card: 30 },
    grandTotal: 100,
  });
  assert.equal(underRes.isValid, false);
  assert.match(underRes.error || "", /Remaining MVR 20\.00/i);

  const overRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 60, credit: 0, transfer: 20, card: 40 },
    grandTotal: 100,
  });
  assert.equal(overRes.isValid, false);
  assert.match(overRes.error || "", /Overpaid by MVR 20\.00/i);

  const negRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    splitPayments: { cash: 150, credit: -50, transfer: 0, card: 0 },
    grandTotal: 100,
  });
  assert.equal(negRes.isValid, false);
});

test("resolveBillingPayments ignores split state outside Sales Billing (Cash)", () => {
  const creditBilling = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "credit",
    splitPayments: { cash: 50, credit: 50, transfer: 0, card: 0 },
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
    splitPayments: { cash: 50, credit: 0, transfer: 0, card: 0 },
    grandTotal: 100,
  });
  assert.equal(quotation.isValid, true);
  assert.equal(quotation.effectivePaymentType, "cash");
  assert.deepEqual(quotation.payments, [{ method: "cash", amount: 100 }]);
});

test("computeAutofillSplitAmount & parseSplitPaymentInputs handle decimals accurately", () => {
  const parsed = parseSplitPaymentInputs({
    cash: "50",
    credit: "",
    transfer: "",
    card: "30",
  });
  assert.deepEqual(parsed, { cash: 50, credit: 0, transfer: 0, card: 30 });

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
  assert.equal(multi.splitInputs.credit, "");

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
