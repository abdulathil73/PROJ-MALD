import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  computeBalanceSheetSummary,
  computeGodownMovementStats,
  computePostedClosingSnapshotOnDate,
  computeStockValuationAsOfDate,
  computeTradingProfitAndLoss,
} from "../../frontend/src/app/utils/financialStatementsUtils.ts";
import { buildStockIndexFromEntries } from "../db/mappers.ts";
import type { Product, StockEntry } from "../../frontend/src/app/types.ts";
import type { ClosingStockRecordLike } from "../../frontend/src/app/utils/physicalStockUtils.ts";

test("City Sales 19/12/2026 regression: Opening Stock is NOT double-counted, Net Profit is 0.00 (not -286,980.06), and Owner's Capital is 1,814,955.67 (not 2,101,935.73)", () => {
  // Reproduces the exact City Sales Pvt Ltd numbers from 18/12/2026 & 19/12/2026
  const products: Product[] = [
    {
      id: "p_cgu_18",
      name: "AJINO MOTO-160X100G",
      category: "FOOD",
      unit: "PKT",
      buyPrice: 10,
      sellPrice: 12,
      isPerishable: false,
      expiryDays: 365,
      stock: 143139.016, // 28,698.006 from 18/12 + 114,441.010 from 19/12 = MVR 1,431,390.16
      godownStocks: { CGU: 143139.016 },
    },
    {
      id: "p_cgd_19",
      name: "ALMOND-1KG",
      category: "DRY FRUITS",
      unit: "KG",
      buyPrice: 10,
      sellPrice: 14,
      isPerishable: false,
      expiryDays: 365,
      stock: 31295.57, // MVR 312,955.70 added on 19/12
      godownStocks: { CGD: 31295.57 },
    },
    {
      id: "p_cgp_19",
      name: "SUGAR-50KG",
      category: "GROCERY",
      unit: "BAG",
      buyPrice: 10,
      sellPrice: 13,
      isPerishable: false,
      expiryDays: 365,
      stock: 7060.981, // MVR 70,609.81 added on 19/12
      godownStocks: { CGP: 7060.981 },
    },
  ];

  const entries: StockEntry[] = [
    {
      id: "phys_adj_2026-12-18_CGU_p_cgu_18",
      productId: "p_cgu_18",
      godown: "CGU",
      type: "in",
      subType: "physical_adjustment",
      quantity: 28698.006, // MVR 286,980.06
      pricePerUnit: 10,
      date: "2026-12-18",
      partner: "Physical Stock Reconciliation",
      note: "Physical stock count",
      invoiceNo: "PHY-261218-CGU",
    },
    {
      id: "phys_adj_2026-12-19_CGU_p_cgu_18",
      productId: "p_cgu_18",
      godown: "CGU",
      type: "in",
      subType: "physical_adjustment",
      quantity: 114441.01, // +MVR 1,144,410.10
      pricePerUnit: 10,
      date: "2026-12-19",
      partner: "Physical Stock Reconciliation",
      note: "Physical stock count",
      invoiceNo: "PHY-261219-CGU",
    },
    {
      id: "phys_adj_2026-12-19_CGD_p_cgd_19",
      productId: "p_cgd_19",
      godown: "CGD",
      type: "in",
      subType: "physical_adjustment",
      quantity: 31295.57, // +MVR 312,955.70
      pricePerUnit: 10,
      date: "2026-12-19",
      partner: "Physical Stock Reconciliation",
      note: "Physical stock count",
      invoiceNo: "PHY-261219-CGD",
    },
    {
      id: "phys_adj_2026-12-19_CGP_p_cgp_19",
      productId: "p_cgp_19",
      godown: "CGP",
      type: "in",
      subType: "physical_adjustment",
      quantity: 7060.981, // +MVR 70,609.81
      pricePerUnit: 10,
      date: "2026-12-19",
      partner: "Physical Stock Reconciliation",
      note: "Physical stock count",
      invoiceNo: "PHY-261219-CGP",
    },
  ];

  const closingRecords: ClosingStockRecordLike[] = [
    {
      date: "2026-12-18",
      companyId: "city_sales",
      godownId: "CGU",
      items: [
        {
          productId: "p_cgu_18",
          productName: "AJINO MOTO-160X100G",
          physicalClosing: 28698.006,
          pricePerUnit: 10,
        } as any,
      ],
    },
  ];

  // 1. Single-day view: 19/12/2026 -> 19/12/2026
  const pl19 = computeTradingProfitAndLoss({
    products,
    entries,
    closingRecords,
    activeCompanyId: "city_sales",
    startDate: "2026-12-19",
    endDate: "2026-12-19",
    periodPreset: "today",
  });
  assert.equal(pl19.openingStockValuation, 286980.06);
  assert.equal(pl19.closingStockValuation, 1814955.67);
  assert.equal(pl19.physicalStockAdjustmentVal, 1527975.61);
  assert.equal(pl19.cogs, 0);
  assert.equal(pl19.grossProfit, 0);
  assert.equal(pl19.netProfit, 0);

  const bs19 = computeBalanceSheetSummary({
    pl: pl19,
    cashBalance: 0,
    bankBalance: 0,
    debtors: 0,
    creditors: 0,
    ownerCapitalLedger: 0,
  });
  assert.equal(bs19.totalAssets, 1814955.67);
  assert.equal(bs19.netProfitFromPl, 0);
  assert.equal(bs19.capitalAccount, 1814955.67);
  assert.equal(bs19.retainedEarnings, 0);
  assert.equal(bs19.totalLiabilitiesAndEquity, 1814955.67);
  assert.equal(bs19.isBalanced, true);

  // 2. Range view: 14/12/2026 -> 19/12/2026 (matches 19/12 Balance Sheet capital & profit!)
  const pl14to19 = computeTradingProfitAndLoss({
    products,
    entries,
    closingRecords,
    activeCompanyId: "city_sales",
    startDate: "2026-12-14",
    endDate: "2026-12-19",
    periodPreset: "custom",
  });
  assert.equal(pl14to19.openingStockValuation, 0);
  assert.equal(pl14to19.closingStockValuation, 1814955.67);
  assert.equal(pl14to19.physicalStockAdjustmentVal, 1814955.67);
  assert.equal(pl14to19.cogs, 0);
  assert.equal(pl14to19.netProfit, 0);

  const bs14to19 = computeBalanceSheetSummary({
    pl: pl14to19,
    cashBalance: 0,
    bankBalance: 0,
    debtors: 0,
    creditors: 0,
    ownerCapitalLedger: 0,
  });
  assert.equal(bs14to19.capitalAccount, 1814955.67);
  assert.equal(bs14to19.totalAssets, 1814955.67);

  // 3. Historical endDate view: 14/12/2026 -> 18/12/2026 respects 18/12 closing stock (286,980.06, NOT 19/12's 1,814,955.67)
  const pl14to18 = computeTradingProfitAndLoss({
    products,
    entries,
    closingRecords,
    activeCompanyId: "city_sales",
    startDate: "2026-12-14",
    endDate: "2026-12-18",
    periodPreset: "custom",
  });
  assert.equal(pl14to18.openingStockValuation, 0);
  assert.equal(pl14to18.closingStockValuation, 286980.06);
  assert.equal(pl14to18.cogs, 0);
  assert.equal(pl14to18.netProfit, 0);

  const bs14to18 = computeBalanceSheetSummary({
    pl: pl14to18,
    cashBalance: 0,
    bankBalance: 0,
    debtors: 0,
    creditors: 0,
    ownerCapitalLedger: 0,
  });
  assert.equal(bs14to18.totalAssets, 286980.06);
  assert.equal(bs14to18.capitalAccount, 286980.06);
});

test("Normal trading day with Sales, Purchases, Physical Stock Loading, Expenses, Other Income, and explicit Capital balances to the exact cent", () => {
  // Day 1 (19/12): Initial physical stock 100 units @ MVR 100 = MVR 10,000
  // Day 2 (20/12):
  //   - Purchase Bill: +50 units @ MVR 100 (Cash, MVR 5,000)
  //   - Sales Bill:    -60 units @ MVR 150 (Cash, MVR 9,000; COGS = 6,000)
  //   - Physical Adj:  +20 units @ MVR 100 (+MVR 2,000 found in another godown)
  //   - Ending Stock:  100 + 50 - 60 + 20 = 110 units @ 100 = MVR 11,000
  //   - Vouchers:      Other Income +500, Rent Expense -1,200
  const products: Product[] = [
    {
      id: "p1",
      name: "Basmati Rice 25kg",
      category: "Grains",
      unit: "BAG",
      buyPrice: 100,
      sellPrice: 150,
      isPerishable: false,
      expiryDays: 365,
      stock: 110,
      godownStocks: { CGU: 90, CGD: 20 },
    },
  ];

  const entries: StockEntry[] = [
    {
      id: "phys_19",
      productId: "p1",
      godown: "CGU",
      type: "in",
      subType: "physical_adjustment",
      quantity: 100,
      pricePerUnit: 100,
      date: "2026-12-19",
      partner: "Physical Stock Reconciliation",
      note: "Opening physical stock",
      invoiceNo: "PHY-261219-CGU",
    },
    {
      id: "pur_20",
      productId: "p1",
      godown: "CGU",
      type: "in",
      subType: "billing",
      quantity: 50,
      pricePerUnit: 100,
      subTotal: 5000,
      grandTotal: 5000,
      gstPercent: 0,
      date: "2026-12-20",
      partner: "Supplier A",
      note: "Cash purchase",
      invoiceNo: "PUR-001",
      deliveryStatus: "delivered",
    },
    {
      id: "sal_20",
      productId: "p1",
      godown: "CGU",
      type: "out",
      subType: "billing",
      quantity: 60,
      pricePerUnit: 150,
      subTotal: 9000,
      grandTotal: 9000,
      gstPercent: 0,
      date: "2026-12-20",
      partner: "Customer A",
      note: "Cash sale",
      invoiceNo: "INV-001",
      deliveryStatus: "delivered",
    },
    {
      id: "phys_20",
      productId: "p1",
      godown: "CGD",
      type: "in",
      subType: "physical_adjustment",
      quantity: 20,
      pricePerUnit: 100,
      date: "2026-12-20",
      partner: "Physical Stock Reconciliation",
      note: "Additional godown count",
      invoiceNo: "PHY-261220-CGD",
    },
    // Internal transfer should NOT distort total stock
    {
      id: "tr_20",
      productId: "p1",
      godown: "CGU",
      type: "out",
      subType: "stock_transfer",
      quantity: 10,
      pricePerUnit: 100,
      date: "2026-12-20",
      partner: "Internal Transfer",
      note: "CGU to CGD",
    },
  ];

  const pl = computeTradingProfitAndLoss({
    products,
    entries,
    activeCompanyId: "city_sales",
    startDate: "2026-12-20",
    endDate: "2026-12-20",
    periodPreset: "today",
    doubleEntryPeriodOtherIncome: 500,
    doubleEntryPeriodExpenses: 1200,
  });

  assert.equal(pl.openingStockValuation, 10000);
  assert.equal(pl.purchasesRevenue, 5000);
  assert.equal(pl.physicalStockAdjustmentVal, 2000);
  assert.equal(pl.closingStockValuation, 11000);
  // COGS = 10,000 + 5,000 + 2,000 - 11,000 = 6,000 (NOT masked by +2,000 physical stock entry!)
  assert.equal(pl.cogs, 6000);
  assert.equal(pl.salesRevenue, 9000);
  assert.equal(pl.grossProfit, 3000);
  assert.equal(pl.otherIncome, 500);
  assert.equal(pl.operatingExpenses, 1200);
  assert.equal(pl.totalIndirectExpenses, 1200);
  assert.equal(pl.netProfit, 2300); // 3,000 + 500 - 1,200

  // Cash = +9,000 (sale) - 5,000 (purchase) + 500 (other income) - 1,200 (rent) = +3,300
  // Assets = 11,000 (stock) + 3,300 (cash) = 14,300
  const bsAuto = computeBalanceSheetSummary({
    pl,
    cashBalance: 3300,
    bankBalance: 0,
    debtors: 0,
    creditors: 0,
    ownerCapitalLedger: 0,
  });
  assert.equal(bsAuto.totalAssets, 14300);
  assert.equal(bsAuto.hasExplicitOwnerCapital, false);
  // Auto opening capital = 10,000 (initial stock) + 2,000 (additional physical stock) = 12,000!
  assert.equal(bsAuto.capitalAccount, 12000);
  assert.equal(bsAuto.netProfitFromPl, 2300);
  assert.equal(bsAuto.retainedEarnings, 0);
  assert.equal(bsAuto.totalLiabilitiesAndEquity, 14300);
  assert.equal(bsAuto.isBalanced, true);

  // When explicit Capital ledger = 10,000 is configured, excess 2,000 goes to Retained Earnings / Reserves
  const bsExplicit = computeBalanceSheetSummary({
    pl,
    cashBalance: 3300,
    bankBalance: 0,
    debtors: 0,
    creditors: 0,
    ownerCapitalLedger: 10000,
  });
  assert.equal(bsExplicit.hasExplicitOwnerCapital, true);
  assert.equal(bsExplicit.capitalAccount, 10000);
  assert.equal(bsExplicit.retainedEarnings, 2000);
  assert.equal(bsExplicit.totalLiabilitiesAndEquity, 14300);
  assert.equal(bsExplicit.isBalanced, true);
});

test("computePostedClosingSnapshotOnDate aggregates ALL godowns cleanly, skips draft records, and ignores 'all' when godown records exist", () => {
  const records: ClosingStockRecordLike[] = [
    {
      date: "2026-12-18",
      companyId: "city_sales",
      godownId: "CGU",
      items: [{ productId: "p1", productName: "Item 1", physicalClosing: 100, pricePerUnit: 10 } as any],
    },
    {
      date: "2026-12-18",
      companyId: "city_sales",
      godownId: "CGD",
      items: [{ productId: "p1", productName: "Item 1", physicalClosing: 50, pricePerUnit: 10 } as any],
    },
    {
      date: "2026-12-18",
      companyId: "city_sales",
      godownId: "CGP",
      status: "draft" as any, // must be ignored!
      items: [{ productId: "p1", productName: "Item 1", physicalClosing: 999, pricePerUnit: 10 } as any],
    } as any,
    {
      date: "2026-12-18",
      companyId: "city_sales",
      godownId: "all", // must be ignored since godown-specific records exist
      items: [{ productId: "p1", productName: "Item 1", physicalClosing: 150, pricePerUnit: 10 } as any],
    },
  ];

  const snap = computePostedClosingSnapshotOnDate({
    closingRecords: records,
    dateIso: "2026-12-18",
    activeCompanyId: "city_sales",
  });
  assert.ok(snap);
  assert.equal(snap.totalUnits, 150); // 100 (CGU) + 50 (CGD); ignores draft CGP and 'all'
  assert.equal(snap.totalValuation, 1500);

  // Used as fallback only when entries is empty
  const asOf = computeStockValuationAsOfDate({
    products: [],
    entries: [],
    asOfDate: "2026-12-18",
    closingRecords: records,
    activeCompanyId: "city_sales",
  });
  assert.equal(asOf.totalValuation, 1500);
});

test("ReportsPage and DashboardPage use shared financialStatementsUtils with no stale localStorage single-godown bug", () => {
  const reportsSrc = fs.readFileSync(
    path.join(process.cwd(), "frontend/src/app/pages/ReportsPage.tsx"),
    "utf8"
  );
  const dashboardSrc = fs.readFileSync(
    path.join(process.cwd(), "frontend/src/app/pages/DashboardPage.tsx"),
    "utf8"
  );

  assert.ok(reportsSrc.includes("computeTradingProfitAndLoss"));
  assert.ok(reportsSrc.includes("computeBalanceSheetSummary"));
  assert.ok(reportsSrc.includes("doubleEntryBalances.periodOtherIncome"));
  assert.ok(reportsSrc.includes("doubleEntryBalances.periodExpenses"));
  assert.equal(reportsSrc.includes("const operatingExpenses = 0;"), false);
  assert.equal(reportsSrc.includes("savedPriorRecordVal !== null && savedPriorRecordVal > 0"), false);

  assert.ok(dashboardSrc.includes("computeStockValuationAsOfDate"));
  assert.ok(dashboardSrc.includes("computePeriodPhysicalAdjustmentVal"));
  assert.ok(dashboardSrc.includes("computeGodownMovementStats"));
  assert.equal(dashboardSrc.includes("savedPriorRecordVal"), false);
});

test("computeGodownMovementStats and buildStockIndexFromEntries NEVER report Physical Stock entries as Outbound qty", () => {
  const products: Product[] = [
    {
      id: "p_chilli",
      name: "CHILLI POWDER-300X100G- SAKTHI",
      category: "MASALA",
      unit: "PKT",
      buyPrice: 6.27,
      sellPrice: 8,
      isPerishable: false,
      expiryDays: 365,
      stock: 2100,
      godownStocks: { CGU: 2100, CGD: 0 },
    },
  ];

  // Reproduces the legacy 18/12 (+3000) and 19/12 (-900 physical_adjustment out) entries
  const physOnlyEntries: StockEntry[] = [
    {
      id: "phys_adj_2026-12-18_CGU_p_chilli",
      productId: "p_chilli",
      godown: "CGU",
      type: "in",
      subType: "physical_adjustment",
      quantity: 3000,
      pricePerUnit: 6.27,
      date: "2026-12-18",
      partner: "Physical Stock Reconciliation",
      note: "",
      invoiceNo: "PHY-261218-CGU",
    },
    {
      id: "phys_adj_2026-12-19_CGU_p_chilli",
      productId: "p_chilli",
      godown: "CGU",
      type: "out",
      subType: "physical_adjustment",
      quantity: 900,
      pricePerUnit: 6.27,
      date: "2026-12-19",
      partner: "Physical Stock Reconciliation",
      note: "",
      invoiceNo: "PHY-261219-CGU",
    },
  ];

  const stats = computeGodownMovementStats({
    godowns: [
      { key: "CGU", displayName: "Godown CGU" },
      { key: "CGD", displayName: "Godown CGD" },
    ],
    products,
    entries: physOnlyEntries,
  });

  // CGU must show Out = 0 (never 900 from physical_adjustment) and In = 2100 (net stock added)
  assert.equal(stats[0].out, 0);
  assert.equal(stats[0].in, 2100);
  assert.equal(stats[0].stock, 2100);

  // Backend buildStockIndexFromEntries().godownTotals must also show totalOut = 0
  const backendIdx = buildStockIndexFromEntries(physOnlyEntries);
  assert.equal(backendIdx.godownTotals.get("CGU")?.totalOut, 0);
  assert.equal(backendIdx.godownTotals.get("CGU")?.totalIn, 2100);

  // Real Sales & Stock Transfers DO show cleanly in Outbound (without double-counting linked DN)
  const mixedEntries: StockEntry[] = [
    ...physOnlyEntries,
    {
      id: "sal_1",
      productId: "p_chilli",
      godown: "CGU",
      type: "out",
      subType: "billing",
      quantity: 100,
      pricePerUnit: 8,
      date: "2026-12-20",
      partner: "Customer A",
      note: "Sale",
      invoiceNo: "INV-001",
      deliveryStatus: "delivered",
    },
    {
      id: "entry_dn_1",
      productId: "p_chilli",
      godown: "CGU",
      type: "out",
      subType: "delivery_note",
      quantity: 100,
      pricePerUnit: 8,
      date: "2026-12-20",
      partner: "Customer A",
      note: "Auto-generated DN",
      invoiceNo: "DN-INV-001",
      deliveryStatus: "delivered",
    },
    {
      id: "tr_1",
      productId: "p_chilli",
      godown: "CGU",
      type: "out",
      subType: "stock_transfer",
      quantity: 50,
      pricePerUnit: 6.27,
      date: "2026-12-20",
      partner: "Internal Transfer",
      note: "CGU -> CGD",
      targetGodown: "CGD",
    } as any,
  ];

  const mixedStats = computeGodownMovementStats({
    godowns: [
      { key: "CGU", displayName: "Godown CGU" },
      { key: "CGD", displayName: "Godown CGD" },
    ],
    products,
    entries: mixedEntries,
  });

  // CGU Out = 100 (Sale/DN counted once) + 50 (Transfer out) = 150 (NOT +900!)
  assert.equal(mixedStats[0].out, 150);
  // CGD In = 50 (Transfer in from CGU)
  assert.equal(mixedStats[1].in, 50);
  assert.equal(mixedStats[1].out, 0);
});

test("City Sales 22/12/2026 regression: Closing Stock includes full Purchase Bill cost (case/pack multiplier, updated rate, and GST) so COGS=0 on zero-sale purchase day and weighted-avg COGS applies on subsequent sales", () => {
  // Reproduces the exact City Sales Pvt Ltd 22/12/2026 P&L scenario:
  // - 20/12: Physical stock 84 BOT of NESCAFE-12X200G @ MVR 177.01 = MVR 14,868.84
  // - 21/12: Unbilled GRN-809390 for 2 PKT CHICKEN FRANKS @ 17.08 = MVR 34.16 (not financially billed yet)
  // - 22/12: Purchase Bill PUR-911703 (from GRN-652481, NEW EROAD): 5x 12BOT-CASE (=60 BOT) NESCAFE @ 3,564/case + 8% GST = MVR 19,245.60
  // - 22/12: Purchase Bill PUR-972158 (+ Auto-GRN, KAADU FIHARA):
  //          2x 10KG-CASE (=20 kg) FRENCH FRIES @ 388.89/case + 8% GST = MVR 840.0024
  //          3x 12KG-CASE (=36 kg) BREAST CHICKEN @ 587.96/case + 8% GST = MVR 1,904.9904
  //          Total Purchases on 22/12 = MVR 21,990.59, Zero Sales on 22/12
  const products: Product[] = [
    {
      id: "p_nescafe",
      name: "NESCAFE-12X200G",
      category: "FOOD STUFF",
      unit: "BOT",
      packingType: "1BOT, 12BOT-CASE",
      buyPrice: 177.01,
      sellPrice: 189.81,
      isPerishable: false,
      expiryDays: 0,
      gstPercent: 8,
      stock: 144, // 84 + (5 * 12)
      godownStocks: { CSU: 144 },
    },
    {
      id: "p_fries",
      name: "FRENCH FRIES-10X1",
      category: "FROZEN FOODS",
      unit: "kg",
      packingType: "1KG, 10KG-CASE",
      buyPrice: 38.8888,
      sellPrice: 42.5925,
      isPerishable: false,
      expiryDays: 0,
      gstPercent: 8,
      stock: 20, // 2 * 10
      godownStocks: { CSD: 20 },
    },
    {
      id: "p_chicken",
      name: "BREAST CHICKEN-12X1",
      category: "FROZEN FOODS",
      unit: "kg",
      packingType: "1KG, 12KG-CASE",
      buyPrice: 48.99,
      sellPrice: 53.7037,
      isPerishable: false,
      expiryDays: 0,
      gstPercent: 8,
      stock: 36, // 3 * 12
      godownStocks: { CSD: 36 },
    },
    {
      id: "p_franks",
      name: "CHICKEN FRANKS(SAUSAGE)-24X340GM",
      category: "FROZEN FOODS",
      unit: "PKT",
      packingType: "1PKT",
      buyPrice: 17.08,
      sellPrice: 20,
      isPerishable: false,
      expiryDays: 0,
      gstPercent: 0,
      stock: 2, // from unbilled GRN-809390
      godownStocks: { CSD: 2 },
    },
  ];

  const entries: StockEntry[] = [
    {
      id: "phys_20_nescafe",
      productId: "p_nescafe",
      godown: "CSU",
      type: "in",
      subType: "physical_adjustment",
      quantity: 84,
      pricePerUnit: 177.01,
      date: "2026-12-20",
      partner: "Physical Stock Reconciliation",
      note: "Physical stock count",
      invoiceNo: "PHY-261220-CSU",
      items: [
        {
          productId: "p_nescafe",
          godown: "CSU",
          quantity: 84,
          pricePerUnit: 177.01,
          gstPercent: 0,
          subTotal: 0,
          grandTotal: 0,
          deliveryStatus: "delivered",
        } as any,
      ],
    },
    {
      id: "grn_21_unbilled",
      productId: "p_franks",
      godown: "CSD",
      type: "in",
      subType: "grn",
      invoiceNo: "GRN-809390",
      date: "2026-12-21",
      partner: "WILD HARBOUR",
      note: "Unbilled GRN",
      quantity: 2,
      pricePerUnit: 17.08,
      subTotal: 34.16,
      grandTotal: 34.16,
      deliveryStatus: "delivered",
      items: [
        {
          productId: "p_franks",
          godown: "CSD",
          unit: "PKT",
          packingType: "1PKT",
          quantity: 2,
          pricePerUnit: 17.08,
          gstPercent: 0,
          subTotal: 34.16,
          grandTotal: 34.16,
          deliveryStatus: "delivered",
        } as any,
      ],
    },
    {
      id: "grn_22_nescafe",
      productId: "p_nescafe",
      godown: "CSU",
      type: "in",
      subType: "grn",
      invoiceNo: "GRN-652481",
      date: "2026-12-22",
      partner: "NEW EROAD",
      note: "NER-IP-2026-997",
      quantity: 5,
      pricePerUnit: 3564,
      subTotal: 17820,
      grandTotal: 19245.6,
      deliveryStatus: "delivered",
      items: [
        {
          productId: "p_nescafe",
          godown: "CSU",
          unit: "BOT",
          packingType: "12BOT-CASE",
          quantity: 5,
          pricePerUnit: 3564,
          gstPercent: 8,
          subTotal: 17820,
          grandTotal: 19245.6,
          deliveryStatus: "delivered",
        } as any,
      ],
    },
    {
      id: "pur_22_nescafe",
      productId: "p_nescafe",
      godown: "CSU",
      type: "in",
      subType: "billing",
      invoiceNo: "PUR-911703",
      date: "2026-12-22",
      partner: "NEW EROAD",
      paymentType: "credit",
      note: "Converted from GRN #GRN-652481",
      quantity: 5,
      pricePerUnit: 3564,
      subTotal: 17820,
      grandTotal: 19245.6,
      deliveryStatus: "delivered",
      grnNo: "GRN-652481",
      pulledGrnId: "grn_22_nescafe",
      isFromGrn: true,
      items: [
        {
          productId: "p_nescafe",
          godown: "CSU",
          unit: "BOT",
          packingType: "12BOT-CASE",
          quantity: 5,
          pricePerUnit: 3564,
          gstPercent: 8,
          subTotal: 17820,
          grandTotal: 19245.6,
          deliveryStatus: "delivered",
        } as any,
      ],
    } as any,
    {
      id: "pur_22_kaadu",
      productId: "p_fries",
      godown: "CSD",
      type: "in",
      subType: "billing",
      invoiceNo: "PUR-972158",
      date: "2026-12-22",
      partner: "KAADU FIHARA",
      paymentType: "credit",
      note: "22-12-26",
      quantity: 2,
      pricePerUnit: 388.89,
      subTotal: 2541.66,
      grandTotal: 2744.9928,
      deliveryStatus: "delivered",
      items: [
        {
          productId: "p_fries",
          godown: "CSD",
          unit: "kg",
          packingType: "10KG-CASE",
          quantity: 2,
          pricePerUnit: 388.89,
          gstPercent: 8,
          subTotal: 777.78,
          grandTotal: 840.0024,
        } as any,
        {
          productId: "p_chicken",
          godown: "CSD",
          unit: "kg",
          packingType: "12KG-CASE",
          quantity: 3,
          pricePerUnit: 587.96,
          gstPercent: 8,
          subTotal: 1763.88,
          grandTotal: 1904.9904,
        } as any,
      ],
    },
    {
      id: "entry_grn_22_kaadu",
      productId: "p_fries",
      godown: "CSD",
      type: "in",
      subType: "grn",
      invoiceNo: "GRN-PUR-972158",
      date: "2026-12-22",
      partner: "KAADU FIHARA",
      note: "Auto-generated Goods Receipt Note for Purchase Bill #PUR-972158",
      quantity: 2,
      pricePerUnit: 388.89,
      subTotal: 2541.66,
      grandTotal: 2744.9928,
      deliveryStatus: "delivered",
      items: [
        {
          productId: "p_fries",
          godown: "CSD",
          unit: "kg",
          packingType: "10KG-CASE",
          quantity: 2,
          pricePerUnit: 388.89,
          gstPercent: 8,
          subTotal: 777.78,
          grandTotal: 840.0024,
          deliveryStatus: "delivered",
        } as any,
        {
          productId: "p_chicken",
          godown: "CSD",
          unit: "kg",
          packingType: "12KG-CASE",
          quantity: 3,
          pricePerUnit: 587.96,
          gstPercent: 8,
          subTotal: 1763.88,
          grandTotal: 1904.9904,
          deliveryStatus: "delivered",
        } as any,
      ],
    },
  ];

  // 1. Backend stock index must multiply by packingType (12BOT-CASE -> 60, 10KG-CASE -> 20, 12KG-CASE -> 36)
  const stockIdx = buildStockIndexFromEntries(entries, products);
  assert.equal(stockIdx.totalByProduct.get("p_nescafe"), 144);
  assert.equal(stockIdx.totalByProduct.get("p_fries"), 20);
  assert.equal(stockIdx.totalByProduct.get("p_chicken"), 36);
  assert.equal(stockIdx.totalByProduct.get("p_franks"), 2);

  // 2. P&L on 22/12/2026 (zero sales, MVR 21,990.59 purchases): Closing Stock MUST equal Opening + Purchases, COGS = 0!
  const pl22 = computeTradingProfitAndLoss({
    products,
    entries,
    activeCompanyId: "city_sales",
    startDate: "2026-12-22",
    endDate: "2026-12-22",
    periodPreset: "today",
  });
  assert.equal(pl22.openingStockValuation, 14868.84); // 84 * 177.01 (excludes unbilled GRN)
  assert.equal(pl22.purchasesRevenue, 21990.59); // 19,245.60 + 2,744.9928
  assert.equal(pl22.closingStockValuation, 36859.43); // 14,868.84 + 21,990.59 EXACTLY!
  assert.equal(pl22.cogs, 0);
  assert.equal(pl22.grossProfit, 0);
  assert.equal(pl22.netProfit, 0);

  // Balance Sheet on 22/12/2026: Stock Asset (+21,990.59) balances Credit Purchase Creditors (+21,990.59) cleanly
  const bs22 = computeBalanceSheetSummary({
    pl: pl22,
    cashBalance: 0,
    bankBalance: 0,
    debtors: 0,
    creditors: 21990.59,
    ownerCapitalLedger: 0,
  });
  assert.equal(bs22.totalAssets, 36859.43);
  assert.equal(bs22.creditors, 21990.59);
  assert.equal(bs22.capitalAccount, 14868.84); // Exact opening stock capital untouched!
  assert.equal(bs22.netProfitFromPl, 0);
  assert.equal(bs22.isBalanced, true);

  // 3. Subsequent day (23/12/2026): selling 1x 12BOT-CASE (=12 BOT) NESCAFE at MVR 4,200 uses weighted-avg cost (34,114.44 / 144 * 12 = 2,842.87)
  const entriesWithSale23: StockEntry[] = [
    ...entries,
    {
      id: "sal_23_nescafe",
      productId: "p_nescafe",
      godown: "CSU",
      type: "out",
      subType: "billing",
      invoiceNo: "INV-23001",
      date: "2026-12-23",
      partner: "Customer X",
      paymentType: "cash",
      note: "Case sale",
      quantity: 1,
      pricePerUnit: 4200,
      subTotal: 4200,
      grandTotal: 4200,
      deliveryStatus: "delivered",
      items: [
        {
          productId: "p_nescafe",
          godown: "CSU",
          unit: "BOT",
          packingType: "12BOT-CASE",
          quantity: 1,
          pricePerUnit: 4200,
          gstPercent: 0,
          subTotal: 4200,
          grandTotal: 4200,
        } as any,
      ],
    },
  ];
  const productsAfterSale23 = products.map((p) =>
    p.id === "p_nescafe" ? { ...p, stock: 132, godownStocks: { CSU: 132 } } : p
  );
  const pl23 = computeTradingProfitAndLoss({
    products: productsAfterSale23,
    entries: entriesWithSale23,
    activeCompanyId: "city_sales",
    startDate: "2026-12-23",
    endDate: "2026-12-23",
    periodPreset: "today",
  });
  assert.equal(pl23.openingStockValuation, 36859.43);
  assert.equal(pl23.salesRevenue, 4200);
  assert.equal(pl23.cogs, 2842.87); // 12 * (34,114.44 / 144)
  assert.equal(pl23.closingStockValuation, 34016.56); // 36,859.43 - 2,842.87
  assert.equal(pl23.grossProfit, 1357.13); // 4,200.00 - 2,842.87
});
