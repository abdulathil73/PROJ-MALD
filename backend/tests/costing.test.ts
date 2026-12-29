import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  allocateInwardCostToItems,
  buildCostingAccountTransferVouchers,
  computeInwardCostingSummary,
  computeInvoiceValueInUsd,
  getPayableLedgers,
  getSupplierAccountOptions,
  matchSupplierNameToAccount,
  resolveCostingPurchaseDebitAccount,
  type CostingLineItem,
} from "../../frontend/src/app/utils/costingUtils.ts";
import {
  computeMasterLedgerStatement,
  type MasterGroupRecord,
  type MasterLedgerRecord,
} from "../../frontend/src/app/utils/masterLedgers.ts";
import { pickExtra, rowToVoucher, VOUCHER_KNOWN_KEYS } from "../db/mappers.ts";
import { isUsdCurrencyVoucher } from "../../frontend/src/app/utils/voucherUtils.ts";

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

const SAMPLE_GROUPS: MasterGroupRecord[] = [
  { id: "g_bank", name: "BANK ACCOUNTS", type: "Asset" },
  { id: "g_cash", name: "CASH ACCOUNT", type: "Asset" },
  { id: "g_pay", name: "PAYABLE", type: "Liability" },
  { id: "g_rec", name: "RECIVABLE", type: "Asset" },
  { id: "g_cred", name: "SUNDRY CREDITORS", type: "Liability" },
  { id: "g_debt", name: "SUNDRY DEBTORS", type: "Asset" },
  { id: "g_ship", name: "Shipment Expenses", type: "Expense" },
];

const SAMPLE_LEDGERS: MasterLedgerRecord[] = [
  { id: "l_bml", name: "BANK OF MALDIVES-MVR", group: "BANK ACCOUNTS" },
  { id: "l_bml_usd", name: "BANK OF MALDIVES-USD", group: "BANK ACCOUNTS" },
  { id: "l_cash", name: "SALES CASH", group: "CASH ACCOUNT" },
  { id: "l_gst", name: "GST PAYABLE", group: "PAYABLE" },
  { id: "l_ship_pay", name: "SHIPMENT EXPENSES PAYABLE", group: "PAYABLE" },
  { id: "l_clr_pay", name: "CLEARING AGENT PAYABLE", group: "PAYABLE" },
  {
    id: "l_supp_akj",
    name: "AKJ PLUS GENERAL TRADING LLC",
    group: "SUNDRY CREDITORS",
    partyType: "supplier",
    partyId: "supp_akj",
    partyName: "AKJ PLUS GENERAL TRADING LLC",
  },
  {
    id: "l_supp_fb",
    name: "F&B EVENING STORE PVT LTD (Supplier)",
    group: "SUNDRY CREDITORS",
    partyType: "supplier",
    partyId: "supp_fb",
    partyName: "F&B EVENING STORE PVT LTD",
  },
  {
    id: "l_cust_fb",
    name: "F&B EVENING STORE PVT LTD",
    group: "SUNDRY DEBTORS",
    partyType: "customer",
    partyId: "cust_fb",
    partyName: "F&B EVENING STORE PVT LTD",
  },
  { id: "l_customs", name: "CUSTOMS DUTY", group: "Shipment Expenses" },
  { id: "l_port", name: "PORT HANDLING", group: "Shipment Expenses" },
];

test("getPayableLedgers returns strictly created Payable accounts (excluding Bank/Cash/Debtors/Suppliers/Shipment Expenses) and prioritizes dedicated payables ahead of GST PAYABLE", () => {
  const payables = getPayableLedgers(SAMPLE_LEDGERS, SAMPLE_GROUPS);
  assert.deepEqual(
    payables.map((l) => l.name),
    ["CLEARING AGENT PAYABLE", "SHIPMENT EXPENSES PAYABLE", "GST PAYABLE"]
  );
  assert.deepEqual(getPayableLedgers([], SAMPLE_GROUPS), []);
});

test("getSupplierAccountOptions resolves exact dual-role Supplier ledgers and fuzzy-matches PDF supplier names", () => {
  const suppliers: any[] = [
    { id: "supp_akj", name: "AKJ PLUS GENERAL TRADING LLC", currency: "USD" },
    { id: "supp_fb", name: "F&B EVENING STORE PVT LTD", currency: "MVR" },
  ];
  const options = getSupplierAccountOptions(suppliers, SAMPLE_LEDGERS, SAMPLE_GROUPS);
  const fbOpt = options.find((o) => o.supplierId === "supp_fb");
  assert.equal(fbOpt?.ledgerName, "F&B EVENING STORE PVT LTD (Supplier)");

  const pdfMatch = matchSupplierNameToAccount("AKJ Plus General Trading", options);
  assert.equal(pdfMatch?.ledgerName, "AKJ PLUS GENERAL TRADING LLC");
});

test("computeInvoiceValueInUsd converts EUR/INR invoices cleanly into USD and supports optional freight inclusion", () => {
  const usdDirect = computeInvoiceValueInUsd({
    selectedCurrency: "USD",
    baseForeignValue: 1250,
    basePurchaseMvr: 19275,
    usdToMvrRate: 15.42,
    includeFreightUsd: false,
    freightChargesUsd: 200,
  });
  assert.equal(usdDirect.invoiceUsd, 1250);
  assert.equal(usdDirect.totalSupplierUsd, 1250);
  assert.equal(usdDirect.mvrEquivalent, 19275);

  const eurToUsd = computeInvoiceValueInUsd({
    selectedCurrency: "EUR",
    baseForeignValue: 1000,
    basePurchaseMvr: 16850,
    usdToMvrRate: 15.42,
    includeFreightUsd: true,
    freightChargesUsd: 100,
  });
  // 16850 / 15.42 = 1092.74 USD + 100 USD freight = 1192.74 USD
  assert.equal(eurToUsd.invoiceUsd, 1092.74);
  assert.equal(eurToUsd.totalSupplierUsd, 1192.74);
  assert.equal(eurToUsd.mvrEquivalent, 18392);
});

test("buildCostingAccountTransferVouchers transfers Invoice Value to Supplier Account in USD and Shipment Expenses to Created Payable Account(s) in MVR", () => {
  const purchaseDebit = resolveCostingPurchaseDebitAccount(SAMPLE_LEDGERS, SAMPLE_GROUPS);
  const plan = buildCostingAccountTransferVouchers({
    date: "2026-12-29",
    costingRef: "COST-900123",
    billNotes: "INV-AKJ-778",
    supplierAccount: "AKJ PLUS GENERAL TRADING LLC",
    selectedCurrency: "USD",
    baseForeignValue: 2500,
    basePurchaseMvr: 38550,
    usdToMvrRate: 15.42,
    feeRows: [
      { id: "f1", name: "CUSTOMS DUTY", amountMvr: 6500 },
      { id: "f2", name: "PORT HANDLING", amountMvr: 1850, payableAccount: "CLEARING AGENT PAYABLE" },
    ],
    defaultPayableAccount: "SHIPMENT EXPENSES PAYABLE",
    purchaseDebitAccount: purchaseDebit,
  });

  assert.equal(plan.missingSupplier, false);
  assert.deepEqual(plan.missingPayableExpenses, []);
  assert.equal(plan.supplierUsdTotal, 2500);
  assert.equal(plan.supplierMvrTotal, 38550);
  assert.equal(plan.expensesMvrTotal, 8350);
  assert.equal(plan.vouchers.length, 3);

  // 1. Invoice Value -> Supplier Account in USD
  const invVoucher = plan.vouchers[0];
  assert.equal(invVoucher.type, "journal");
  assert.equal(invVoucher.creditAccount, "AKJ PLUS GENERAL TRADING LLC");
  assert.equal(invVoucher.currency, "USD");
  assert.equal(invVoucher.usdAmount, 2500);
  assert.equal(invVoucher.exchangeRate, 15.42);
  assert.equal(invVoucher.amount, 38550);
  assert.equal(invVoucher.source, "costing_invoice_usd");
  assert.equal(isUsdCurrencyVoucher(invVoucher), true);

  // 2. Expense 1 -> Default Created Payable Account in MVR
  const exp1 = plan.vouchers[1];
  assert.equal(exp1.debitAccount, "CUSTOMS DUTY");
  assert.equal(exp1.creditAccount, "SHIPMENT EXPENSES PAYABLE");
  assert.equal(exp1.currency, "MVR");
  assert.equal(exp1.amount, 6500);
  assert.equal(exp1.usdAmount, undefined);
  assert.equal(isUsdCurrencyVoucher(exp1), false);

  // 3. Expense 2 -> Per-row Created Payable Account in MVR
  const exp2 = plan.vouchers[2];
  assert.equal(exp2.debitAccount, "PORT HANDLING");
  assert.equal(exp2.creditAccount, "CLEARING AGENT PAYABLE");
  assert.equal(exp2.currency, "MVR");
  assert.equal(exp2.amount, 1850);

  // Verify ledger statements reflect Supplier in USD and Payable Accounts in MVR
  const persistedVouchers = plan.vouchers.map((p, idx) => {
    const extra = pickExtra({ id: `v_${idx}`, voucherNo: `JRN-261229-000${idx + 1}`, ...p }, VOUCHER_KNOWN_KEYS);
    return rowToVoucher({
      id: `v_${idx}`,
      voucher_no: `JRN-261229-000${idx + 1}`,
      type: p.type,
      date: p.date,
      debit_account: p.debitAccount,
      credit_account: p.creditAccount,
      amount: p.amount,
      mode: p.mode,
      reference_no: p.referenceNo,
      narration: p.narration,
      extra,
    });
  });

  const supplierStmt = computeMasterLedgerStatement({
    ledger: SAMPLE_LEDGERS.find((l) => l.name === "AKJ PLUS GENERAL TRADING LLC"),
    groups: SAMPLE_GROUPS,
    entries: [],
    vouchers: persistedVouchers,
  });
  assert.equal(supplierStmt.balanceType, "Cr");
  assert.equal(supplierStmt.hasUsdTransactions, true);
  assert.equal(supplierStmt.totalUsdCr, 2500);
  assert.equal(supplierStmt.closingUsdBalance, 2500);
  assert.equal(supplierStmt.closingBalance, 38550);

  const shipPayableStmt = computeMasterLedgerStatement({
    ledger: SAMPLE_LEDGERS.find((l) => l.name === "SHIPMENT EXPENSES PAYABLE"),
    groups: SAMPLE_GROUPS,
    entries: [],
    vouchers: persistedVouchers,
  });
  assert.equal(shipPayableStmt.balanceType, "Cr");
  assert.equal(shipPayableStmt.hasUsdTransactions, false);
  assert.equal(shipPayableStmt.totalCr, 6500);
  assert.equal(shipPayableStmt.closingBalance, 6500);

  const clrPayableStmt = computeMasterLedgerStatement({
    ledger: SAMPLE_LEDGERS.find((l) => l.name === "CLEARING AGENT PAYABLE"),
    groups: SAMPLE_GROUPS,
    entries: [],
    vouchers: persistedVouchers,
  });
  assert.equal(clrPayableStmt.closingBalance, 1850);

  const customsExpenseStmt = computeMasterLedgerStatement({
    ledger: SAMPLE_LEDGERS.find((l) => l.name === "CUSTOMS DUTY"),
    groups: SAMPLE_GROUPS,
    entries: [],
    vouchers: persistedVouchers,
  });
  assert.equal(customsExpenseStmt.totalDr, 6500);
  assert.equal(customsExpenseStmt.closingBalance, 6500);
});

test("buildCostingAccountTransferVouchers reports missing supplier or payable account cleanly", () => {
  const missingPlan = buildCostingAccountTransferVouchers({
    date: "2026-12-29",
    costingRef: "COST-900124",
    supplierAccount: "",
    selectedCurrency: "USD",
    baseForeignValue: 1000,
    basePurchaseMvr: 15420,
    usdToMvrRate: 15.42,
    feeRows: [{ id: "f1", name: "CUSTOMS DUTY", amountMvr: 3000 }],
    defaultPayableAccount: "",
  });

  assert.equal(missingPlan.missingSupplier, true);
  assert.deepEqual(missingPlan.missingPayableExpenses, ["CUSTOMS DUTY"]);
  assert.equal(missingPlan.vouchers.length, 0);
});

test("vouchers.routes.ts preserves USD metadata on journal vouchers and restricts applyPaymentToEntryByRef to payment/receipt only", () => {
  const routeSrc = fs.readFileSync(path.resolve("backend/routes/vouchers.routes.ts"), "utf8");
  assert.ok(routeSrc.includes("isUsdVoucher"), "vouchers.routes.ts must support USD currency on journal/non-contra vouchers");
  assert.ok(
    routeSrc.includes('const isSettlementVoucher = type === "payment" || type === "receipt"'),
    "vouchers.routes.ts must only call applyPaymentToEntryByRef for payment/receipt vouchers"
  );
});
