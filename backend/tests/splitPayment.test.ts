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

test("isCashSalesBillingMode enables 4-method payment ONLY in Sales Billing (Cash)", () => {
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

test("resolveBillingPayments handles all 4 single methods in Sales Billing (Cash)", () => {
  const zeroSplit = { cash: 0, credit: 0, transfer: 0, card: 0 };

  const cashRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    isSplitPayment: false,
    cashSingleMethod: "cash",
    splitPayments: zeroSplit,
    grandTotal: 1250.5,
  });
  assert.equal(cashRes.isValid, true);
  assert.equal(cashRes.effectivePaymentType, "cash");
  assert.equal(cashRes.nonCreditPaidAmount, 1250.5);
  assert.equal(cashRes.creditAmount, 0);
  assert.equal(cashRes.isPaid, true);
  assert.deepEqual(cashRes.payments, [{ method: "cash", amount: 1250.5 }]);

  const transferRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    isSplitPayment: false,
    cashSingleMethod: "transfer",
    splitPayments: zeroSplit,
    grandTotal: 800,
  });
  assert.equal(transferRes.effectivePaymentType, "transfer");
  assert.equal(transferRes.isPaid, true);
  assert.deepEqual(transferRes.payments, [{ method: "transfer", amount: 800 }]);

  const cardRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    isSplitPayment: false,
    cashSingleMethod: "card",
    splitPayments: zeroSplit,
    grandTotal: 450,
  });
  assert.equal(cardRes.effectivePaymentType, "card");
  assert.equal(cardRes.isPaid, true);
  assert.deepEqual(cardRes.payments, [{ method: "card", amount: 450 }]);

  const creditRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    isSplitPayment: false,
    cashSingleMethod: "credit",
    splitPayments: zeroSplit,
    grandTotal: 600,
  });
  assert.equal(creditRes.effectivePaymentType, "credit");
  assert.equal(creditRes.nonCreditPaidAmount, 0);
  assert.equal(creditRes.creditAmount, 600);
  assert.equal(creditRes.isPaid, false);
  assert.deepEqual(creditRes.payments, [{ method: "credit", amount: 600 }]);
});

test("resolveBillingPayments handles 4-way split (Cash + Credit + Transfer + Card)", () => {
  const res = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    isSplitPayment: true,
    cashSingleMethod: "cash",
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

test("resolveBillingPayments handles non-credit split (Transfer + Card) as settled", () => {
  const res = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    isSplitPayment: true,
    cashSingleMethod: "cash",
    splitPayments: { cash: 0, credit: 0, transfer: 650.25, card: 349.75 },
    grandTotal: 1000,
  });

  assert.equal(res.isValid, true);
  assert.equal(res.effectivePaymentType, "transfer");
  assert.equal(res.nonCreditPaidAmount, 1000);
  assert.equal(res.creditAmount, 0);
  assert.equal(res.isPaid, true);
  assert.deepEqual(res.payments, [
    { method: "transfer", amount: 650.25 },
    { method: "card", amount: 349.75 },
  ]);
});

test("resolveBillingPayments rejects mismatched, empty, or negative split allocations", () => {
  const underRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    isSplitPayment: true,
    cashSingleMethod: "cash",
    splitPayments: { cash: 400, credit: 0, transfer: 100, card: 0 },
    grandTotal: 1000,
  });
  assert.equal(underRes.isValid, false);
  assert.match(underRes.error || "", /mismatch/i);

  const emptyRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    isSplitPayment: true,
    cashSingleMethod: "cash",
    splitPayments: { cash: 0, credit: 0, transfer: 0, card: 0 },
    grandTotal: 500,
  });
  assert.equal(emptyRes.isValid, false);

  const negRes = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "cash",
    isSplitPayment: true,
    cashSingleMethod: "cash",
    splitPayments: { cash: 600, credit: -100, transfer: 0, card: 0 },
    grandTotal: 500,
  });
  assert.equal(negRes.isValid, false);
});

test("resolveBillingPayments ignores split state outside Sales Billing (Cash)", () => {
  const creditBilling = resolveBillingPayments({
    transactionType: "billing",
    paymentType: "credit",
    isSplitPayment: true,
    cashSingleMethod: "card",
    splitPayments: { cash: 500, credit: 500, transfer: 0, card: 0 },
    grandTotal: 1000,
  });
  assert.equal(creditBilling.isValid, true);
  assert.equal(creditBilling.effectivePaymentType, "credit");
  assert.equal(creditBilling.nonCreditPaidAmount, 0);
  assert.equal(creditBilling.creditAmount, 1000);
  assert.deepEqual(creditBilling.payments, [{ method: "credit", amount: 1000 }]);

  const quotation = resolveBillingPayments({
    transactionType: "quotation",
    paymentType: "cash",
    isSplitPayment: true,
    cashSingleMethod: "card",
    splitPayments: { cash: 100, credit: 0, transfer: 0, card: 0 },
    grandTotal: 1000,
  });
  assert.equal(quotation.isValid, true);
  assert.equal(quotation.effectivePaymentType, "cash");
  assert.deepEqual(quotation.payments, [{ method: "cash", amount: 1000 }]);
});

test("computeAutofillSplitAmount & parseSplitPaymentInputs handle decimals accurately", () => {
  const parsed = parseSplitPaymentInputs({
    cash: "333.33",
    credit: "",
    transfer: "222.22",
    card: "",
  });
  assert.deepEqual(parsed, { cash: 333.33, credit: 0, transfer: 222.22, card: 0 });

  const fillCard = computeAutofillSplitAmount(parsed, "card", 1000);
  assert.equal(fillCard, 444.45);
});

test("getEntryCreditPaidAmount accounts for upfront split payments without double counting", () => {
  const splitPayments = [
    { method: "cash", amount: 400 },
    { method: "transfer", amount: 200 },
    { method: "credit", amount: 400 },
  ];

  // Saved with upfront non-credit paidAmount = 600
  assert.equal(getEntryCreditPaidAmount({ paidAmount: 600, payments: splitPayments }), 600);
  // After partial receipt voucher of 150 -> paidAmount becomes 750
  assert.equal(getEntryCreditPaidAmount({ paidAmount: 750, payments: splitPayments }), 750);
  // Legacy record missing paidAmount still recognizes upfront 600
  assert.equal(getEntryCreditPaidAmount({ paidAmount: 0, payments: splitPayments }), 600);
});

test("hydrateCashBillingPaymentState restores split and single methods cleanly", () => {
  const multi = hydrateCashBillingPaymentState({
    paymentType: "credit",
    payments: [
      { method: "cash", amount: 300 },
      { method: "card", amount: 200 },
      { method: "credit", amount: 500 },
    ],
  });
  assert.equal(multi.billingMode, "cash");
  assert.equal(multi.isSplitPayment, true);
  assert.equal(multi.splitInputs.cash, "300.00");
  assert.equal(multi.splitInputs.card, "200.00");
  assert.equal(multi.splitInputs.credit, "500.00");
  assert.equal(multi.splitInputs.transfer, "");

  const singleCard = hydrateCashBillingPaymentState({
    paymentType: "card",
    payments: [{ method: "card", amount: 500 }],
  });
  assert.equal(singleCard.billingMode, "cash");
  assert.equal(singleCard.isSplitPayment, false);
  assert.equal(singleCard.cashSingleMethod, "card");

  const pureCredit = hydrateCashBillingPaymentState({
    paymentType: "credit",
    payments: [{ method: "credit", amount: 500 }],
  });
  assert.equal(pureCredit.billingMode, "credit");
  assert.equal(pureCredit.isSplitPayment, false);
});
