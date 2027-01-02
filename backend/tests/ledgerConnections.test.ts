import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeMasterGroupReport,
  computeMasterLedgerStatement,
  computeMasterTrialBalance,
  findConnectedLedger,
  getConnectedLedgerBadge,
  getLedgerBalanceType,
  resolveConnectedLedgerRole,
  type MasterGroupRecord,
  type MasterLedgerRecord,
} from "../../frontend/src/app/utils/masterLedgers.js";
import { FIXED_CASH_IN_DRAWER, type SavedDayEndReport } from "../../frontend/src/app/utils/dayEndUtils.js";
import {
  SUNDRY_CREDITORS_GROUP,
  SUNDRY_DEBTORS_GROUP,
  buildPartyLedgerId,
  upsertPartyLedger,
  deletePartyLedger,
  syncAllPartyLedgers,
} from "../services/partyLedgerSync.service.js";

const citySalesGroups: MasterGroupRecord[] = [
  { id: "g1", name: "CASH ACCOUNT", type: "Asset" },
  { id: "g2", name: "BANK ACCOUNTS", type: "Asset" },
  { id: "g3", name: "PAYABLE", type: "Liability" },
  { id: "g4", name: "RECIVABLE", type: "Asset" },
  { id: "g5", name: "SUNDRY CREDITORS", type: "Liability" },
  { id: "g6", name: "SUNDRY DEBTORS", type: "Asset" },
];

const citySalesLedgers: MasterLedgerRecord[] = [
  { id: "l1", name: "SALES CASH", group: "CASH ACCOUNT", openingBalance: 0 },
  { id: "l2", name: "PETTY CASH", group: "CASH ACCOUNT", openingBalance: 5000 },
  { id: "l3", name: "SHORTAGE/EXCESS CASH", group: "CASH ACCOUNT", openingBalance: 0 },
  { id: "l4", name: "BANK OF MALDIVES-MVR", group: "BANK ACCOUNTS", openingBalance: 10000 },
  { id: "l5", name: "BANK OF MALDIVES-USD", group: "BANK ACCOUNTS", openingBalance: 0 },
  { id: "l6", name: "CASH IN DRAWER", group: "CASH ACCOUNT", openingBalance: 0 },
  { id: "l7", name: "GST PAYABLE", group: "PAYABLE", openingBalance: 0 },
  { id: "l_cust_1", name: "L L CAFE", group: "SUNDRY DEBTORS", openingBalance: 0, partyType: "customer", partyName: "L L CAFE" },
  { id: "l_cust_2", name: "F&B EVENING STORE PVT LTD", group: "SUNDRY DEBTORS", openingBalance: 0, partyType: "customer", partyName: "F&B EVENING STORE PVT LTD" },
  { id: "l_supp_1", name: "WILD HARBOUR", group: "SUNDRY CREDITORS", openingBalance: 0, partyType: "supplier", partyName: "WILD HARBOUR" },
  { id: "l_supp_2", name: "F&B EVENING STORE PVT LTD (Supplier)", group: "SUNDRY CREDITORS", openingBalance: 0, partyType: "supplier", partyName: "F&B EVENING STORE PVT LTD" },
];

describe("All 9 Feature <-> Ledger Connections", () => {
  it("recognizes all connected ledger roles and correct Dr/Cr balance nature (including SALES CASH = Dr)", () => {
    assert.equal(resolveConnectedLedgerRole(citySalesLedgers[0], citySalesGroups), "sales_cash");
    assert.equal(getLedgerBalanceType(citySalesLedgers[0], citySalesGroups), "Dr");

    assert.equal(resolveConnectedLedgerRole(citySalesLedgers[1], citySalesGroups), "petty_cash");
    assert.equal(getLedgerBalanceType(citySalesLedgers[1], citySalesGroups), "Dr");

    assert.equal(resolveConnectedLedgerRole(citySalesLedgers[2], citySalesGroups), "shortage_excess_cash");
    assert.equal(getLedgerBalanceType(citySalesLedgers[2], citySalesGroups), "Dr");

    assert.equal(resolveConnectedLedgerRole(citySalesLedgers[3], citySalesGroups), "bml_mvr");
    assert.equal(getLedgerBalanceType(citySalesLedgers[3], citySalesGroups), "Dr");

    assert.equal(resolveConnectedLedgerRole(citySalesLedgers[5], citySalesGroups), "cash_in_drawer");
    assert.equal(getLedgerBalanceType(citySalesLedgers[5], citySalesGroups), "Dr");

    assert.equal(resolveConnectedLedgerRole(citySalesLedgers[6], citySalesGroups), "gst_payable");
    assert.equal(getLedgerBalanceType(citySalesLedgers[6], citySalesGroups), "Cr");

    assert.equal(resolveConnectedLedgerRole(citySalesLedgers[7], citySalesGroups), "sundry_debtor");
    assert.equal(getLedgerBalanceType(citySalesLedgers[7], citySalesGroups), "Dr");

    assert.equal(resolveConnectedLedgerRole(citySalesLedgers[9], citySalesGroups), "sundry_creditor");
    assert.equal(getLedgerBalanceType(citySalesLedgers[9], citySalesGroups), "Cr");

    assert.equal(findConnectedLedger(citySalesLedgers, "petty_cash")?.name, "PETTY CASH");
    assert.equal(findConnectedLedger(citySalesLedgers, "bml_mvr")?.name, "BANK OF MALDIVES-MVR");
    assert.ok(getConnectedLedgerBadge(citySalesLedgers[0], citySalesGroups)?.includes("Cash Sales"));
  });

  it("posts Cash/Transfer/Card/Split Sales, Purchases, Expenses, Customers, Suppliers, GST, Fixed Cash 9000, and Shortage/Excess accurately", () => {
    const entries: any[] = [
      // 1. Split Cash (400) + Transfer (300) + Card (380) Sale = 1,080 (SubTotal 1,000, GST 80)
      {
        id: "e_split",
        invoiceNo: "INV-1001",
        type: "out",
        subType: "billing",
        date: "2026-12-20",
        partner: "L L CAFE",
        paymentType: "cash",
        payments: [
          { method: "cash", amount: 400 },
          { method: "transfer", amount: 300 },
          { method: "card", amount: 380 },
        ],
        subTotal: 1000,
        grandTotal: 1080,
      },
      // 2. Credit Sale to dual-role customer F&B EVENING STORE PVT LTD = 950 (0% GST)
      {
        id: "e_cred_sale",
        invoiceNo: "INV-1002",
        type: "out",
        subType: "billing",
        date: "2026-12-21",
        partner: "F&B EVENING STORE PVT LTD",
        paymentType: "credit",
        subTotal: 950,
        grandTotal: 950,
      },
      // 3. Cash Purchase from WILD HARBOUR = 540 (SubTotal 500, Input GST 40) -> PETTY CASH + GST PAYABLE + WILD HARBOUR
      {
        id: "e_cash_pur",
        invoiceNo: "PUR-2001",
        type: "in",
        subType: "billing",
        date: "2026-12-21",
        partner: "WILD HARBOUR",
        paymentType: "cash",
        subTotal: 500,
        grandTotal: 540,
      },
      // 4. Credit Purchase from dual-role supplier F&B EVENING STORE PVT LTD = 2,160 (SubTotal 2,000, Input GST 160)
      {
        id: "e_cred_pur",
        invoiceNo: "PUR-2002",
        type: "in",
        subType: "billing",
        date: "2026-12-22",
        partner: "F&B EVENING STORE PVT LTD",
        paymentType: "credit",
        subTotal: 2000,
        grandTotal: 2160,
      },
      // 5. Non-financial entries MUST be ignored (Physical Stock & GRN)
      {
        id: "e_phy",
        invoiceNo: "PHY-999",
        type: "in",
        subType: "physical_stock",
        date: "2026-12-22",
        partner: "WILD HARBOUR",
        paymentType: "cash",
        subTotal: 50000,
        grandTotal: 54000,
      },
      {
        id: "e_grn",
        invoiceNo: "GRN-999",
        type: "in",
        subType: "grn",
        date: "2026-12-22",
        partner: "WILD HARBOUR",
        paymentType: "cash",
        subTotal: 10000,
        grandTotal: 10800,
      },
    ];

    const vouchers: any[] = [
      // Expense paid out of PETTY CASH
      {
        id: "v_exp",
        voucherNo: "PAY-001",
        type: "payment",
        date: "2026-12-22",
        debitAccount: "Office Expense",
        creditAccount: "PETTY CASH",
        amount: 250,
        mode: "cash",
      },
      // Receipt collected from F&B EVENING STORE PVT LTD into SALES CASH
      {
        id: "v_rec",
        voucherNo: "REC-001",
        type: "receipt",
        date: "2026-12-23",
        debitAccount: "SALES CASH",
        creditAccount: "F&B EVENING STORE PVT LTD",
        amount: 350,
        mode: "cash",
      },
    ];

    const dayEndReports: SavedDayEndReport[] = [
      // Day 1: Cash sales 400, counted denomination 10x1000 = 10000; minus 9000 drawer = 1000; deposit 400 => +600 Excess
      {
        id: "dayend_2026-12-20",
        sheetNo: "1",
        date: "2026-12-20",
        payload: {
          sheetNo: "1",
          date: "2026-12-20",
          totalSales: 1080,
          creditSales: 0,
          transfer: 300,
          card: 380,
          creditCollectionCash: 0,
          creditCollectionChequeOrCard: 0,
          creditCollectionTransfer: 0,
          denominations: { 1000: 10, 500: 0, 100: 0, 50: 0, 20: 0, 10: 0, 5: 0, 2: 0, 1: 0 },
          lessCashInDrawer: FIXED_CASH_IN_DRAWER,
        },
      },
      // Day 2: Cash collection 350, counted 9200; minus 9000 drawer = 200; deposit 350 => -150 Shortage
      {
        id: "dayend_2026-12-23",
        sheetNo: "2",
        date: "2026-12-23",
        payload: {
          sheetNo: "2",
          date: "2026-12-23",
          totalSales: 0,
          creditSales: 0,
          transfer: 0,
          card: 0,
          creditCollectionCash: 350,
          creditCollectionChequeOrCard: 0,
          creditCollectionTransfer: 0,
          denominations: { 1000: 9, 500: 0, 100: 2, 50: 0, 20: 0, 10: 0, 5: 0, 2: 0, 1: 0 },
          lessCashInDrawer: FIXED_CASH_IN_DRAWER,
        },
      },
    ];

    // 1. Cash sales + cash receipt -> SALES CASH (400 + 350 = 750 Dr)
    const salesCashStmt = computeMasterLedgerStatement({
      ledger: citySalesLedgers[0],
      groups: citySalesGroups,
      entries,
      vouchers,
      dayEndReports,
    });
    assert.equal(salesCashStmt.totalDr, 750);
    assert.equal(salesCashStmt.totalCr, 0);
    assert.equal(salesCashStmt.closingBalance, 750);

    // 2. Transfer (300) + Card (380) sales -> BANK OF MALDIVES-MVR (opening 10000 + 680 = 10680 Dr)
    const bmlStmt = computeMasterLedgerStatement({
      ledger: citySalesLedgers[3],
      groups: citySalesGroups,
      entries,
      vouchers,
      dayEndReports,
    });
    assert.equal(bmlStmt.totalDr, 680);
    assert.equal(bmlStmt.closingBalance, 10680);

    // 3. Purchases (540 cash) + Expenses (250 voucher) -> PETTY CASH (opening 5000 - 540 - 250 = 4210 Dr; PHY & GRN ignored!)
    const pettyStmt = computeMasterLedgerStatement({
      ledger: citySalesLedgers[1],
      groups: citySalesGroups,
      entries,
      vouchers,
      dayEndReports,
    });
    assert.equal(pettyStmt.totalCr, 790);
    assert.equal(pettyStmt.closingBalance, 4210);

    // 4. Fixed Cash 9000 -> CASH IN DRAWER (stays exactly 9000 Dr across 2 Day End saves!)
    const drawerStmt = computeMasterLedgerStatement({
      ledger: citySalesLedgers[5],
      groups: citySalesGroups,
      entries,
      vouchers,
      dayEndReports,
    });
    assert.equal(drawerStmt.closingBalance, 9000);
    assert.ok(drawerStmt.finalTxs.some((t) => t.ref === "DAYEND-1"));
    assert.ok(drawerStmt.finalTxs.some((t) => t.ref === "DAYEND-2"));

    // 5. Shortage & Excess Cash -> SHORTAGE/EXCESS CASH (+600 Dr - 150 Cr = 450 Dr)
    const shortExcessStmt = computeMasterLedgerStatement({
      ledger: citySalesLedgers[2],
      groups: citySalesGroups,
      entries,
      vouchers,
      dayEndReports,
    });
    assert.equal(shortExcessStmt.totalDr, 600);
    assert.equal(shortExcessStmt.totalCr, 150);
    assert.equal(shortExcessStmt.closingBalance, 450);

    // 6. GST -> GST PAYABLE (Output GST 80 Cr - Input GST 40 Dr - Input GST 160 Dr = -120 Cr)
    const gstStmt = computeMasterLedgerStatement({
      ledger: citySalesLedgers[6],
      groups: citySalesGroups,
      entries,
      vouchers,
      dayEndReports,
    });
    assert.equal(gstStmt.totalCr, 80);
    assert.equal(gstStmt.totalDr, 200);
    assert.equal(gstStmt.closingBalance, -120);

    // 7. Customer under SUNDRY DEBTORS: L L CAFE shows settled split sale (Dr 1080 + Cr 1080 -> 0 due)
    const cust1Stmt = computeMasterLedgerStatement({
      ledger: citySalesLedgers[7],
      groups: citySalesGroups,
      entries,
      vouchers,
      dayEndReports,
    });
    assert.equal(cust1Stmt.totalDr, 1080);
    assert.equal(cust1Stmt.totalCr, 1080);
    assert.equal(cust1Stmt.closingBalance, 0);

    // 8. Dual-role party Customer ledger under SUNDRY DEBTORS: F&B EVENING STORE PVT LTD (950 Dr - 350 Cr receipt = 600 Dr)
    const dualCustStmt = computeMasterLedgerStatement({
      ledger: citySalesLedgers[8],
      groups: citySalesGroups,
      entries,
      vouchers,
      dayEndReports,
    });
    assert.equal(dualCustStmt.totalDr, 950);
    assert.equal(dualCustStmt.totalCr, 350);
    assert.equal(dualCustStmt.closingBalance, 600);

    // 9. Dual-role party Supplier ledger under SUNDRY CREDITORS: F&B EVENING STORE PVT LTD (Supplier) (2160 Cr, ignores sales & receipt!)
    const dualSuppStmt = computeMasterLedgerStatement({
      ledger: citySalesLedgers[10],
      groups: citySalesGroups,
      entries,
      vouchers,
      dayEndReports,
    });
    assert.equal(dualSuppStmt.balanceType, "Cr");
    assert.equal(dualSuppStmt.totalCr, 2160);
    assert.equal(dualSuppStmt.totalDr, 0);
    assert.equal(dualSuppStmt.closingBalance, 2160);

    // Group report & Trial balance include all connected balances cleanly
    const groupReport = computeMasterGroupReport({
      ledgers: citySalesLedgers,
      groups: citySalesGroups,
      entries,
      vouchers,
      dayEndReports,
    });
    const debtorsSection = groupReport.find((g) => g.groupName === "SUNDRY DEBTORS");
    const creditorsSection = groupReport.find((g) => g.groupName === "SUNDRY CREDITORS");
    assert.equal(debtorsSection?.totalBalance, 600);
    assert.equal(creditorsSection?.totalBalance, 2160);

    const tb = computeMasterTrialBalance({
      ledgers: citySalesLedgers,
      groups: citySalesGroups,
      entries,
      vouchers,
      dayEndReports,
    });
    assert.equal(tb.rows.find((r) => r.account === "SALES CASH")?.dr, 750);
    assert.equal(tb.rows.find((r) => r.account === "CASH IN DRAWER")?.dr, 9000);
  });

  it("auto-creates, renames, handles dual-role collisions, and deletes Customer/Supplier ledgers in PostgreSQL client mock", async () => {
    const groupsTable: any[] = [];
    const ledgersTable: any[] = [];
    const customersTable: any[] = [{ id: "c1", name: "F&B EVENING STORE PVT LTD" }];
    const suppliersTable: any[] = [{ id: "s1", name: "F&B EVENING STORE PVT LTD" }, { id: "s2", name: "MWI TRADERS" }];

    const mockClient: any = {
      async query(sql: string, params: any[] = []) {
        const s = sql.replace(/\s+/g, " ").trim();
        if (s.startsWith("SELECT id, name FROM account_groups") || s.startsWith("SELECT name FROM account_groups")) {
          return { rows: [...groupsTable] };
        }
        if (s.startsWith("INSERT INTO account_groups")) {
          if (!groupsTable.some((g) => g.id === params[0])) {
            groupsTable.push({ id: params[0], code: params[1], name: params[2], type: params[3] });
          }
          return { rows: [] };
        }
        if (s.startsWith("SELECT id, name, group_name")) {
          return { rows: [...ledgersTable] };
        }
        if (s.startsWith("INSERT INTO account_ledgers")) {
          const row = {
            id: params[0],
            code: params[1],
            name: params[2],
            group_name: params[3],
            opening_balance: params[4],
            description: params[5],
            extra: JSON.parse(params[6]),
          };
          const idx = ledgersTable.findIndex((l) => l.id === row.id);
          if (idx >= 0) ledgersTable[idx] = row;
          else ledgersTable.push(row);
          return { rows: [row] };
        }
        if (s.startsWith("DELETE FROM account_ledgers")) {
          for (let i = ledgersTable.length - 1; i >= 0; i--) {
            if (
              ledgersTable[i].id === params[0] ||
              (ledgersTable[i].extra?.partyType === params[1] && ledgersTable[i].extra?.partyId === params[2])
            ) {
              ledgersTable.splice(i, 1);
            }
          }
          return { rows: [] };
        }
        if (s.startsWith("SELECT id, name FROM customers")) {
          return { rows: [...customersTable] };
        }
        if (s.startsWith("SELECT id, name FROM suppliers")) {
          return { rows: [...suppliersTable] };
        }
        return { rows: [] };
      },
    };

    await syncAllPartyLedgers(mockClient);
    assert.ok(groupsTable.some((g) => g.name === SUNDRY_DEBTORS_GROUP));
    assert.ok(groupsTable.some((g) => g.name === SUNDRY_CREDITORS_GROUP));
    assert.equal(ledgersTable.length, 3);
    assert.equal(ledgersTable.find((l) => l.id === buildPartyLedgerId("customer", "c1"))?.name, "F&B EVENING STORE PVT LTD");
    assert.equal(ledgersTable.find((l) => l.id === buildPartyLedgerId("supplier", "s1"))?.name, "F&B EVENING STORE PVT LTD (Supplier)");
    assert.equal(ledgersTable.find((l) => l.id === buildPartyLedgerId("supplier", "s2"))?.group_name, SUNDRY_CREDITORS_GROUP);

    // Custom user group reassignment (e.g. moving a supplier ledger to SHIPMENT PAYABLE) MUST be preserved across syncAllPartyLedgers & upsertPartyLedger
    const s2Row = ledgersTable.find((l) => l.id === buildPartyLedgerId("supplier", "s2"));
    assert.ok(s2Row);
    s2Row.group_name = "SHIPMENT PAYABLE";
    s2Row.extra = { ...s2Row.extra, customGroup: true };

    await syncAllPartyLedgers(mockClient);
    assert.equal(
      ledgersTable.find((l) => l.id === buildPartyLedgerId("supplier", "s2"))?.group_name,
      "SHIPMENT PAYABLE",
      "syncAllPartyLedgers must preserve customGroup reassigned by the user"
    );

    // Rename supplier (still preserves customGroup)
    await upsertPartyLedger("supplier", { id: "s2", name: "MWI TRADERS PVT LTD", oldName: "MWI TRADERS" }, mockClient);
    assert.equal(ledgersTable.find((l) => l.id === buildPartyLedgerId("supplier", "s2"))?.name, "MWI TRADERS PVT LTD");
    assert.equal(
      ledgersTable.find((l) => l.id === buildPartyLedgerId("supplier", "s2"))?.group_name,
      "SHIPMENT PAYABLE",
      "upsertPartyLedger must preserve customGroup reassigned by the user"
    );

    // Delete supplier
    await deletePartyLedger("supplier", "s2", mockClient);
    assert.equal(ledgersTable.length, 2);
  });
});
