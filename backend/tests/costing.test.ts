import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  allocateInwardCostToItems,
  buildCostingAccountTransferVouchers,
  buildCostingInventoryEntryPayload,
  computeInwardCostingSummary,
  computeInvoiceValueInUsd,
  findSyncedCostingInventoryEntry,
  getCostingPayableAccountOptions,
  getPayableGroupCandidates,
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
import {
  buildStockIndexFromEntries,
  pickExtra,
  rowToVoucher,
  VOUCHER_KNOWN_KEYS,
} from "../db/mappers.ts";
import { isUsdCurrencyVoucher } from "../../frontend/src/app/utils/voucherUtils.ts";
import { isFinancialEntry } from "../../frontend/src/app/utils/appUtils.ts";
import { isPurchaseBillEntry } from "../../frontend/src/app/utils/purchaseGrnUtils.ts";
import { computeStockValuationAsOfDate } from "../../frontend/src/app/utils/financialStatementsUtils.ts";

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

test("getPayableLedgers walks nested SHIPMENT PAYABLE -> PAYABLE -> Liability parent groups and includes user-reassigned payable ledgers", () => {
  const nestedGroups: MasterGroupRecord[] = [
    { id: "g_pay", name: "PAYABLE", type: "Liability" },
    { id: "g_ship_pay", name: "SHIPMENT PAYABLE", type: "PAYABLE" },
    { id: "g_agents", name: "PORT CLEARING AGENTS", type: "SHIPMENT PAYABLE" },
    { id: "g_cred", name: "SUNDRY CREDITORS", type: "Liability" },
    { id: "g_debt", name: "SUNDRY DEBTORS", type: "Asset" },
    { id: "g_dir", name: "DIRECT EXPENSES", type: "Expense" },
    { id: "g_ship_exp", name: "SHIPMENT EXPENSES", type: "DIRECT EXPENSES" },
  ];
  const ledgers: MasterLedgerRecord[] = [
    { id: "l_gst", name: "GST PAYABLE", group: "PAYABLE" },
    { id: "l_gen", name: "UTILITIES PAYABLE", group: "PAYABLE" },
    { id: "l_port_agent", name: "MALE PORT CLEARANCE", group: "PORT CLEARING AGENTS" },
    {
      id: "l_supp_moved",
      name: "MALDIVES PORT LIMITED",
      group: "SHIPMENT PAYABLE",
      partyType: "supplier",
      partyId: "supp_mpl",
      partyName: "MALDIVES PORT LIMITED",
    },
    {
      id: "l_supp_cred",
      name: "AKJ PLUS GENERAL TRADING LLC",
      group: "SUNDRY CREDITORS",
      partyType: "supplier",
      partyId: "supp_akj",
      partyName: "AKJ PLUS GENERAL TRADING LLC",
    },
    { id: "l_customs_exp", name: "CUSTOMS CHARGES", group: "SHIPMENT EXPENSES" },
  ];

  const payables = getPayableLedgers(ledgers, nestedGroups);
  assert.deepEqual(
    payables.map((l) => l.name),
    ["MALDIVES PORT LIMITED", "MALE PORT CLEARANCE", "UTILITIES PAYABLE", "GST PAYABLE"]
  );
  assert.deepEqual(getPayableGroupCandidates(nestedGroups), [
    "SHIPMENT PAYABLE",
    "PAYABLE",
    "PORT CLEARING AGENTS",
    "SUNDRY CREDITORS",
  ]);
});

test("getCostingPayableAccountOptions surfaces SHIPMENT PAYABLE, PAYABLE, MVR & USD SUNDRY CREDITORS, and GST PAYABLE last (never empty or GST-only)", () => {
  const citySalesGroups: MasterGroupRecord[] = [
    { id: "g1", name: "BANK ACCOUNTS", type: "Asset" },
    { id: "g2", name: "CASH ACCOUNT", type: "Asset" },
    { id: "g3", name: "DIRECT EXPENSES", type: "Expense" },
    { id: "g4", name: "PAYABLE", type: "Liability" },
    { id: "g5", name: "RECIVABLE", type: "Asset" },
    { id: "g6", name: "SHIPMENT EXPENSES", type: "DIRECT EXPENSES" },
    { id: "g7", name: "SHIPMENT PAYABLE", type: "PAYABLE" },
    { id: "g8", name: "SUNDRY CREDITORS", type: "Liability" },
    { id: "g9", name: "SUNDRY DEBTORS", type: "Asset" },
  ];
  const citySalesLedgers: MasterLedgerRecord[] = [
    { id: "l_bml", name: "BANK OF MALDIVES-MVR", group: "BANK ACCOUNTS" },
    { id: "l_cash", name: "SALES CASH", group: "CASH ACCOUNT" },
    { id: "l_gst", name: "GST PAYABLE", group: "PAYABLE" },
    { id: "l_ship_p", name: "PORT CHARGES PAYABLE", group: "SHIPMENT PAYABLE" },
    { id: "l_exp", name: "CUSTOMS CHARGES", group: "SHIPMENT EXPENSES" },
    { id: "l_cust", name: "L L CAFE", group: "SUNDRY DEBTORS", partyType: "customer", partyName: "L L CAFE" },
    { id: "l_s1", name: "AKJ PLUS GENERAL TRADING LLC", group: "SUNDRY CREDITORS", partyType: "supplier", partyId: "s1", partyName: "AKJ PLUS GENERAL TRADING LLC" },
    { id: "l_s2", name: "MALDIVES CUSTOMS SERVICE", group: "SUNDRY CREDITORS", partyType: "supplier", partyId: "s2", partyName: "MALDIVES CUSTOMS SERVICE" },
    { id: "l_s3", name: "MALDIVES PORT LIMITED", group: "SUNDRY CREDITORS", partyType: "supplier", partyId: "s3", partyName: "MALDIVES PORT LIMITED" },
    { id: "l_s4", name: "MIDSEA SHIPPING LINE COMPANY", group: "SUNDRY CREDITORS", partyType: "supplier", partyId: "s4", partyName: "MIDSEA SHIPPING LINE COMPANY" },
  ];
  const citySalesSuppliers: any[] = [
    { id: "s1", name: "AKJ PLUS GENERAL TRADING LLC", currency: "USD" },
    { id: "s2", name: "MALDIVES CUSTOMS SERVICE", currency: "MVR" },
    { id: "s3", name: "MALDIVES PORT LIMITED", currency: "MVR" },
    { id: "s4", name: "MIDSEA SHIPPING LINE COMPANY", currency: "MVR" },
  ];

  const options = getCostingPayableAccountOptions(citySalesLedgers, citySalesGroups, citySalesSuppliers);
  assert.deepEqual(
    options.map((o) => o.ledgerName),
    [
      "PORT CHARGES PAYABLE",
      "MALDIVES CUSTOMS SERVICE",
      "MALDIVES PORT LIMITED",
      "MIDSEA SHIPPING LINE COMPANY",
      "AKJ PLUS GENERAL TRADING LLC",
      "GST PAYABLE",
    ]
  );
  assert.equal(options[0].category, "shipment_payable");
  assert.equal(options[1].category, "creditor");
  assert.equal(options[1].currency, "MVR");
  assert.equal(options[4].currency, "USD");
  assert.equal(options[5].category, "gst_payable");

  // Even when SHIPMENT PAYABLE has 0 ledgers (only GST PAYABLE + SUNDRY CREDITORS), all MVR/USD creditors remain selectable ahead of GST PAYABLE
  const withoutShipPayable = getCostingPayableAccountOptions(
    citySalesLedgers.filter((l) => l.id !== "l_ship_p"),
    citySalesGroups,
    citySalesSuppliers
  );
  assert.equal(withoutShipPayable[0].ledgerName, "MALDIVES CUSTOMS SERVICE");
  assert.equal(withoutShipPayable[withoutShipPayable.length - 1].ledgerName, "GST PAYABLE");

  // Zero hardcoded defaults when nothing is created
  assert.deepEqual(getCostingPayableAccountOptions([], citySalesGroups, []), []);

  // Verify MVR expense transfer to a selected SUNDRY CREDITORS vendor (e.g. MALDIVES CUSTOMS SERVICE) posts accurately in MVR
  const plan = buildCostingAccountTransferVouchers({
    date: "2027-01-02",
    costingRef: "COST-901001",
    supplierAccount: "AKJ PLUS GENERAL TRADING LLC",
    selectedCurrency: "USD",
    baseForeignValue: 1000,
    basePurchaseMvr: 15420,
    usdToMvrRate: 15.42,
    feeRows: [
      { id: "f1", name: "CUSTOMS CHARGES", amountMvr: 4200, payableAccount: "MALDIVES CUSTOMS SERVICE" },
      { id: "f2", name: "WHARFAGE&HANDLING CHARGES", amountMvr: 1800, payableAccount: "MALDIVES PORT LIMITED" },
    ],
    defaultPayableAccount: "",
  });
  assert.deepEqual(plan.missingPayableExpenses, []);
  assert.equal(plan.expensesMvrTotal, 6000);
  assert.equal(plan.vouchers.length, 3);
  assert.equal(plan.vouchers[1].creditAccount, "MALDIVES CUSTOMS SERVICE");
  assert.equal(plan.vouchers[1].currency, "MVR");
  assert.equal(plan.vouchers[2].creditAccount, "MALDIVES PORT LIMITED");
  assert.equal(plan.vouchers[2].currency, "MVR");

  const persisted = plan.vouchers.map((p, idx) =>
    rowToVoucher({
      id: `vc_${idx}`,
      voucher_no: `JRN-270102-000${idx + 1}`,
      type: p.type,
      date: p.date,
      debit_account: p.debitAccount,
      credit_account: p.creditAccount,
      amount: p.amount,
      mode: p.mode,
      reference_no: p.referenceNo,
      narration: p.narration,
      extra: pickExtra({ id: `vc_${idx}`, ...p }, VOUCHER_KNOWN_KEYS),
    })
  );
  const customsStmt = computeMasterLedgerStatement({
    ledger: citySalesLedgers.find((l) => l.name === "MALDIVES CUSTOMS SERVICE"),
    groups: citySalesGroups,
    entries: [],
    vouchers: persisted,
  });
  assert.equal(customsStmt.balanceType, "Cr");
  assert.equal(customsStmt.hasUsdTransactions, false);
  assert.equal(customsStmt.closingBalance, 4200);
});

test("buildCostingInventoryEntryPayload adds Costing items into Inventory & Godown stock cleanly with zero double-counting in Financials or Supplier Payables", () => {
  const products: any[] = [
    {
      id: "p_onion",
      name: "ONION-25X1-BAG",
      category: "PERISHABLE",
      unit: "kg",
      buyPrice: 5.23,
      sellPrice: 20,
      stock: 1539,
      godownStocks: { CGP: 1475, CSD: 64 },
    },
    {
      id: "p_pine",
      name: "PINEAPPLE-6X1-IND",
      category: "PERISHABLE",
      unit: "NOS",
      buyPrice: 26.93,
      sellPrice: 60,
      stock: 0,
      godownStocks: { CGP: 0, CSD: 0 },
    },
    {
      id: "p_banana",
      name: "BANANA-18X1-BUNCH",
      category: "PERISHABLE",
      unit: "kg",
      buyPrice: 8.14,
      sellPrice: 35,
      stock: 0,
      godownStocks: { CGP: 0, CSD: 0 },
    },
  ];

  // Existing physical stock entries before Costing
  const existingEntries: any[] = [
    {
      id: "phys_onion_cgp",
      invoiceNo: "PHY-261231-CGP",
      type: "in",
      subType: "physical_adjustment",
      date: "2026-12-31",
      partner: "Physical Stock",
      godown: "CGP",
      deliveryStatus: "delivered",
      items: [{ productId: "p_onion", godown: "CGP", quantity: 1475, pricePerUnit: 5.23, subTotal: 7714.25, grandTotal: 7714.25 }],
    },
    {
      id: "phys_onion_csd",
      invoiceNo: "PHY-261231-CSD",
      type: "in",
      subType: "physical_adjustment",
      date: "2026-12-31",
      partner: "Physical Stock",
      godown: "CSD",
      deliveryStatus: "delivered",
      items: [{ productId: "p_onion", godown: "CSD", quantity: 64, pricePerUnit: 5.23, subTotal: 334.72, grandTotal: 334.72 }],
    },
  ];

  // Not yet synced
  assert.equal(findSyncedCostingInventoryEntry("COST-285166", existingEntries), null);

  // Build costing_inward inventory sync payload (default CGP, override Banana to CSD)
  const plan = buildCostingInventoryEntryPayload({
    date: "2027-01-02",
    costingRef: "COST-285166",
    billNotes: "INV-FINESSE-01",
    supplierAccount: "FINESSE MARKET LINK PVT LTD",
    defaultGodown: "CGP",
    items: [
      { productId: "p_onion", name: "ONION-25X1-BAG", quantity: 2000, landedUnitCostMvr: 5.23 },
      { productId: "p_pine", name: "PINEAPPLE-6X1-IND", quantity: 180, landedUnitCostMvr: 26.93 },
      { productId: "p_banana", name: "BANANA-18X1-BUNCH", quantity: 144, landedUnitCostMvr: 8.14, godown: "CSD" },
    ],
    products,
  });

  assert.equal(plan.missingGodown, false);
  assert.deepEqual(plan.unmappedItems, []);
  assert.ok(plan.entryPayload);
  assert.equal(plan.entryPayload.subType, "costing_inward");
  assert.equal(plan.entryPayload.invoiceNo, "COST-285166");
  assert.equal(plan.totalUnits, 2324);
  assert.equal(plan.entryPayload.items[2].godown, "CSD");

  const costingEntry: any = { id: "e_cost_1", ...plan.entryPayload };
  const allEntries = [...existingEntries, costingEntry];

  // 1. Live Inventory & Godown Stock index immediately shows all Costing items (including previously 0-stock items!)
  const stockIndex = buildStockIndexFromEntries(allEntries, products);
  assert.equal(stockIndex.totalByProduct.get("p_onion"), 3539);
  assert.equal(stockIndex.byProductGodown.get("p_onion")?.get("CGP"), 3475);
  assert.equal(stockIndex.byProductGodown.get("p_onion")?.get("CSD"), 64);
  assert.equal(stockIndex.totalByProduct.get("p_pine"), 180);
  assert.equal(stockIndex.byProductGodown.get("p_pine")?.get("CGP"), 180);
  assert.equal(stockIndex.totalByProduct.get("p_banana"), 144);
  assert.equal(stockIndex.byProductGodown.get("p_banana")?.get("CSD"), 144);

  // 2. Sync detection now finds COST-285166 cleanly (case-insensitive)
  assert.equal(findSyncedCostingInventoryEntry("cost-285166", allEntries)?.id, "e_cost_1");

  // 3. Excluded from financial purchase bills & supplier double-counting (USD journal voucher handles accounting!)
  assert.equal(isFinancialEntry(costingEntry), false);
  assert.equal(isPurchaseBillEntry(costingEntry), false);

  const supplierLedger: MasterLedgerRecord = {
    id: "l_supp_fin",
    name: "FINESSE MARKET LINK PVT LTD",
    group: "SUNDRY CREDITORS",
    partyType: "supplier",
    partyName: "FINESSE MARKET LINK PVT LTD",
  };
  const usdVoucher: any = {
    id: "v_1",
    voucherNo: "JRN-270102-0001",
    type: "journal",
    date: "2027-01-02",
    debitAccount: "Import Purchase (Costing)",
    creditAccount: "FINESSE MARKET LINK PVT LTD",
    amount: 37919.78,
    currency: "USD",
    usdAmount: 2459.13,
    exchangeRate: 15.42,
    source: "costing_invoice_usd",
  };
  const suppStmt = computeMasterLedgerStatement({
    ledger: supplierLedger,
    groups: SAMPLE_GROUPS,
    entries: allEntries,
    vouchers: [usdVoucher],
  });
  // Exactly 37,919.78 Cr from the USD journal voucher — NOT double-counted by costing_inward entry!
  assert.equal(suppStmt.closingBalance, 37919.78);
  assert.equal(suppStmt.closingUsdBalance, 2459.13);

  // 4. Closing Stock Valuation includes the added costing items at their exact landed MVR cost
  const updatedProducts = products.map((p) => ({
    ...p,
    stock: stockIndex.totalByProduct.get(p.id) || 0,
  }));
  const snap = computeStockValuationAsOfDate({
    products: updatedProducts,
    entries: allEntries,
    asOfDate: "2027-01-02",
  });
  assert.equal(snap.totalUnits, 3863);
  const pineVal = snap.itemsList.find((i) => i.productId === "p_pine");
  assert.equal(pineVal?.qty, 180);
  assert.ok(Math.abs((pineVal?.totalVal || 0) - 180 * 26.93) < 0.05);
});

test("Database.addEntryWithClient atomically syncs costing_inward stock to products table and blocks duplicate COST ref", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { Database } = await import("../db/database.ts");
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, is_perishable, expiry_days, godown_stocks, stock, extra)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        "p_pine",
        "PINEAPPLE-6X1-IND",
        "PERISHABLE",
        "NOS",
        26.93,
        60,
        true,
        14,
        JSON.stringify({ CGP: 0, CSD: 0 }),
        0,
        JSON.stringify({}),
      ]
    );

    const clientLike: any = {
      query: (sql: string, params?: any[]) => db.query(sql, params),
    };

    const costRef = "COST-285166";
    await db.exec("BEGIN");
    const entry = await Database.addEntryWithClient(clientLike, {
      type: "in",
      subType: "costing_inward",
      invoiceNo: costRef,
      date: "2027-01-02",
      partner: "FINESSE MARKET LINK PVT LTD",
      godown: "CGP",
      paymentType: "credit",
      deliveryStatus: "delivered",
      note: `Inward Costing Inventory Stock Sync [${costRef}]`,
      costingRef: costRef,
      subTotal: 4847.4,
      grandTotal: 4847.4,
      items: [
        {
          productId: "p_pine",
          godown: "CGP",
          quantity: 180,
          pricePerUnit: 26.93,
          gstPercent: 0,
          subTotal: 4847.4,
          grandTotal: 4847.4,
          buyPrice: 26.93,
          deliveryStatus: "delivered",
        },
      ],
    } as any);
    await db.exec("COMMIT");

    assert.equal(entry.invoiceNo, costRef);

    const prodRow = (await db.query(`SELECT stock, godown_stocks FROM products WHERE id = 'p_pine'`)).rows[0] as any;
    assert.equal(Number(prodRow.stock), 180);
    assert.equal(Number(prodRow.godown_stocks?.CGP), 180);

    // Duplicate sync for the exact same COST ref MUST be blocked cleanly
    await assert.rejects(
      () =>
        Database.addEntryWithClient(clientLike, {
          type: "in",
          subType: "costing_inward",
          invoiceNo: costRef,
          date: "2027-01-02",
          partner: "FINESSE MARKET LINK PVT LTD",
          godown: "CGP",
          paymentType: "credit",
          deliveryStatus: "delivered",
          items: [
            {
              productId: "p_pine",
              godown: "CGP",
              quantity: 180,
              pricePerUnit: 26.93,
              gstPercent: 0,
              subTotal: 4847.4,
              grandTotal: 4847.4,
            },
          ],
        } as any),
      /already been added to Inventory stock/i
    );
  } finally {
    await db.close();
  }
});
