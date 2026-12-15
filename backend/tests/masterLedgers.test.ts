import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  classifyMasterLedgers,
  computeMasterGroupReport,
  computeMasterLedgerStatement,
  computeMasterTrialBalance,
  getLedgerBalanceType,
  isBankLedgerRecord,
  isCashLedgerRecord,
  type MasterGroupRecord,
  type MasterLedgerRecord,
} from "../../frontend/src/app/utils/masterLedgers.js";
import { USD_CONTRA_ACCOUNTS } from "../../frontend/src/app/utils/voucherUtils.js";

describe("Master Ledgers — strict Master-only behavior (zero defaults when empty)", () => {
  it("returns completely empty classifications, trial balance, and group reports when 0 ledgers are created", () => {
    const classified = classifyMasterLedgers([]);
    assert.deepEqual(classified, {
      allNames: [],
      bankAndCashNames: [],
      bankOnlyNames: [],
      cashOnlyNames: [],
      nonBankCashNames: [],
    });

    const tb = computeMasterTrialBalance({
      ledgers: [],
      groups: [],
      entries: [
        {
          id: "e1",
          type: "out",
          productId: "p1",
          godown: "CGD",
          quantity: 10,
          pricePerUnit: 50,
          grandTotal: 500,
          date: "2026-12-14",
          partner: "Walk-in Customer",
          paymentType: "cash",
        } as any,
      ],
      vouchers: [
        {
          id: "v1",
          voucherNo: "PAY-1",
          type: "payment",
          date: "2026-12-14",
          debitAccount: "Rent",
          creditAccount: "Cash",
          amount: 200,
          mode: "cash",
        } as any,
      ],
    });
    assert.deepEqual(tb.rows, []);
    assert.equal(tb.totalDr, 0);
    assert.equal(tb.totalCr, 0);
    assert.equal(tb.isBalanced, true);

    const groupsReport = computeMasterGroupReport({
      ledgers: [],
      groups: [],
      entries: [],
      vouchers: [],
    });
    assert.deepEqual(groupsReport, []);
    assert.deepEqual(USD_CONTRA_ACCOUNTS, []);
  });

  it("classifies created Master ledgers (finance, bank, cash, customer, supplier, fees structure)", () => {
    const ledgers: MasterLedgerRecord[] = [
      { id: "l1", name: "BML MVR Bank", group: "Bank Accounts", openingBalance: 10000 },
      { id: "l2", name: "MIB USD Bank", group: "Bank Accounts", openingBalance: 5000 },
      { id: "l3", name: "Main Cash Box", group: "Cash in Hand", openingBalance: 2500 },
      { id: "l4", name: "Finance Control", group: "Finance", openingBalance: 0 },
      { id: "l5", name: "Island Mart", group: "Customers", openingBalance: 0 },
      { id: "l6", name: "Lanka Spices", group: "Suppliers", openingBalance: 0 },
      { id: "l7", name: "Customs Fees Structure", group: "Fees Structure", openingBalance: 0 },
    ];

    assert.equal(isBankLedgerRecord(ledgers[0]), true);
    assert.equal(isCashLedgerRecord(ledgers[2]), true);
    assert.equal(isBankLedgerRecord(ledgers[3]), false);
    assert.equal(isCashLedgerRecord(ledgers[3]), false);

    const classified = classifyMasterLedgers(ledgers);
    assert.deepEqual(classified.bankOnlyNames, ["BML MVR Bank", "MIB USD Bank"]);
    assert.deepEqual(classified.cashOnlyNames, ["Main Cash Box"]);
    assert.deepEqual(classified.bankAndCashNames, ["BML MVR Bank", "MIB USD Bank", "Main Cash Box"]);
    assert.deepEqual(classified.nonBankCashNames, [
      "Finance Control",
      "Island Mart",
      "Lanka Spices",
      "Customs Fees Structure",
    ]);
    assert.equal(classified.allNames.length, 7);
  });

  it("computes running Ledger Statement, Trial Balance, and Group Report strictly for created Master ledgers", () => {
    const groups: MasterGroupRecord[] = [
      { id: "g1", name: "Bank Accounts", type: "Asset" },
      { id: "g2", name: "Customers", type: "Asset" },
      { id: "g3", name: "Fees Structure", type: "Expense" },
      { id: "g4", name: "Suppliers", type: "Liability" },
    ];
    const ledgers: MasterLedgerRecord[] = [
      { id: "l1", name: "BML MVR Bank", group: "Bank Accounts", openingBalance: 10000 },
      { id: "l2", name: "Island Mart", group: "Customers", openingBalance: 1000 },
      { id: "l3", name: "Port Fees Structure", group: "Fees Structure", openingBalance: 0 },
      { id: "l4", name: "Lanka Spices", group: "Suppliers", openingBalance: 3000 },
    ];

    assert.equal(getLedgerBalanceType(ledgers[0], groups), "Dr");
    assert.equal(getLedgerBalanceType(ledgers[3], groups), "Cr");

    const entries: any[] = [
      {
        id: "inv1",
        invoiceNo: "INV-001",
        type: "out",
        date: "2026-12-10",
        partner: "Island Mart",
        grandTotal: 2500,
        paymentType: "credit",
      },
      {
        id: "pur1",
        invoiceNo: "PUR-001",
        type: "in",
        date: "2026-12-11",
        partner: "Lanka Spices",
        grandTotal: 4000,
        paymentType: "credit",
      },
    ];
    const vouchers: any[] = [
      {
        id: "v1",
        voucherNo: "REC-001",
        type: "receipt",
        date: "2026-12-12",
        debitAccount: "BML MVR Bank",
        creditAccount: "Island Mart",
        amount: 1500,
        mode: "bank",
      },
      {
        id: "v2",
        voucherNo: "PAY-001",
        type: "payment",
        date: "2026-12-13",
        debitAccount: "Port Fees Structure",
        creditAccount: "BML MVR Bank",
        amount: 600,
        mode: "bank",
      },
    ];

    const bankStmt = computeMasterLedgerStatement({ ledger: ledgers[0], groups, entries, vouchers });
    assert.equal(bankStmt.initialBalance, 10000);
    assert.equal(bankStmt.totalDr, 1500);
    assert.equal(bankStmt.totalCr, 600);
    assert.equal(bankStmt.closingBalance, 10900);

    const custStmt = computeMasterLedgerStatement({ ledger: ledgers[1], groups, entries, vouchers });
    assert.equal(custStmt.initialBalance, 1000);
    assert.equal(custStmt.totalDr, 2500);
    assert.equal(custStmt.totalCr, 1500);
    assert.equal(custStmt.closingBalance, 2000);

    const suppStmt = computeMasterLedgerStatement({ ledger: ledgers[3], groups, entries, vouchers });
    assert.equal(suppStmt.balanceType, "Cr");
    assert.equal(suppStmt.closingBalance, 7000);

    const tb = computeMasterTrialBalance({ ledgers, groups, entries, vouchers });
    assert.equal(tb.rows.length, 4);
    assert.deepEqual(
      tb.rows.map((r) => r.account),
      ["BML MVR Bank", "Island Mart", "Port Fees Structure", "Lanka Spices"]
    );
    assert.equal(tb.rows[0].dr, 10900);
    assert.equal(tb.rows[1].dr, 2000);
    assert.equal(tb.rows[2].dr, 600);
    assert.equal(tb.rows[3].cr, 7000);

    const groupReport = computeMasterGroupReport({ ledgers, groups, entries, vouchers });
    assert.equal(groupReport.length, 4);
    assert.deepEqual(
      groupReport.map((g) => g.groupName),
      ["Bank Accounts", "Customers", "Fees Structure", "Suppliers"]
    );
    assert.equal(groupReport[0].totalBalance, 10900);
    assert.equal(groupReport[2].ledgers[0].name, "Port Fees Structure");
  });
});

describe("Static guard: zero hardcoded default ledgers in UI modules", () => {
  const root = process.cwd();
  const forbiddenStrings = [
    "HDFC Bank A/C 50200088991122",
    "State Bank of India A/C 1002998811",
    "Warehouse Rent Expense",
    "Office Maintenance",
    "Operating Expenses & Wages",
    "Owner's Capital Account",
    "BML MVR Bank A/C",
    "MIB MVR Bank A/C",
    "BML USD Bank A/C",
    "MIB USD Bank A/C",
    "USD Petty Cash Account",
    "SBI & HDFC Bank Accounts",
  ];

  const filesToAudit = [
    "frontend/src/app/pages/ReportsPage.tsx",
    "frontend/src/app/pages/VouchersPage.tsx",
    "frontend/src/app/pages/BrsPage.tsx",
    "frontend/src/app/pages/SalarySheetPage.tsx",
    "frontend/src/app/pages/SalesPage.tsx",
    "frontend/src/app/pages/PurchasePage.tsx",
    "frontend/src/app/pages/CreditRecoveryPage.tsx",
    "frontend/src/app/utils/voucherUtils.ts",
  ];

  it("ensures none of the audited UI files contain hardcoded default ledger names", () => {
    for (const rel of filesToAudit) {
      const content = fs.readFileSync(path.join(root, rel), "utf8");
      for (const bad of forbiddenStrings) {
        assert.equal(
          content.includes(bad),
          false,
          `Unexpected hardcoded default ledger ${JSON.stringify(bad)} found in ${rel}`
        );
      }
    }
  });
});
