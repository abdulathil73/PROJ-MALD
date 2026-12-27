import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";

import {
  FIXED_CASH_IN_DRAWER,
  calculateDayEndSheet,
  computeDayEndAutoValues,
  computeDayEndCreditCustomerList,
  formatDayEndAmount,
  formatDayEndDateDash,
  getNextDayEndSheetNo,
  normalizeDayEndPayload,
} from "../../frontend/src/app/utils/dayEndUtils.ts";
import { buildDayEndPdf, dayEndPdfFileName } from "../../frontend/src/app/utils/dayEndPdf.ts";

test("calculateDayEndSheet matches every single figure from the reference PDF (Sheet #9, 18-12-2026)", () => {
  const input = {
    sheetNo: "9",
    date: "2026-12-18",
    totalSales: 17732.05,
    creditSales: 5330.38,
    transfer: 3983.01,
    card: 313.1,
    creditCollectionCash: 0,
    creditCollectionChequeOrCard: 0,
    creditCollectionTransfer: 1300,
    denominations: {
      1000: 0,
      500: 15,
      100: 30,
      50: 3,
      20: 117,
      10: 258,
      5: 301,
      2: 0,
      1: 0,
    },
    lessCashInDrawer: 1234, // overridden by fixed 9000
  };

  const out = calculateDayEndSheet(input);

  assert.equal(formatDayEndDateDash(input.date), "18-12-2026");
  assert.equal(out.cashSales, 8105.56);
  assert.equal(out.totalCash, 8105.56);
  assert.deepEqual(
    out.denominationRows.map((r) => [r.denomination, r.count, r.amount]),
    [
      [1000, 0, 0],
      [500, 15, 7500],
      [100, 30, 3000],
      [50, 3, 150],
      [20, 117, 2340],
      [10, 258, 2580],
      [5, 301, 1505],
      [2, 0, 0],
      [1, 0, 0],
    ]
  );
  assert.equal(out.denominationTotal, 17075);
  assert.equal(out.lessCashInDrawer, FIXED_CASH_IN_DRAWER);
  assert.equal(out.subTotalAfterDrawer, 8075);
  assert.equal(out.depositCash, 8105.56);
  assert.equal(out.shortageExcess, -30.56);
  assert.equal(formatDayEndAmount(out.shortageExcess), "-30.56");
});

test("computeDayEndAutoValues aggregates single-day Sales splits, Credit Collections, and Cash Expenses while excluding quotations, delivery notes, and other dates", () => {
  const entries: any[] = [
    // Split cash + transfer + card sales bill on 2026-12-18
    {
      id: "s1",
      type: "out",
      subType: "billing",
      date: "2026-12-18",
      grandTotal: 1000,
      paymentType: "cash",
      payments: [
        { method: "cash", amount: 500 },
        { method: "transfer", amount: 300 },
        { method: "card", amount: 200 },
      ],
    },
    // Credit sales bill on 2026-12-18
    {
      id: "s2",
      type: "out",
      subType: "billing",
      date: "2026-12-18",
      grandTotal: 450,
      paymentType: "credit",
    },
    // Quotation on same date -> MUST be excluded
    {
      id: "q1",
      type: "out",
      subType: "quotation",
      invoiceNo: "QTN-001",
      date: "2026-12-18",
      grandTotal: 9999,
      paymentType: "cash",
    },
    // Delivery Note on same date -> MUST be excluded
    {
      id: "dn1",
      type: "out",
      subType: "delivery_note",
      invoiceNo: "DN-001",
      date: "2026-12-18",
      grandTotal: 1000,
      paymentType: "cash",
    },
    // Different date -> MUST be excluded
    {
      id: "s3",
      type: "out",
      subType: "billing",
      date: "2026-12-17",
      grandTotal: 2500,
      paymentType: "cash",
    },
  ];

  const vouchers: any[] = [
    {
      id: "v1",
      type: "receipt",
      date: "2026-12-18",
      debitAccount: "Cash in Hand",
      creditAccount: "Customer A",
      amount: 250,
      mode: "cash",
      narration: "Credit recovery receipt",
    },
    {
      id: "v2",
      type: "receipt",
      date: "2026-12-18",
      debitAccount: "BML Bank",
      creditAccount: "Customer B",
      amount: 1300,
      mode: "bank",
      narration: "Bank transfer collection",
    },
    {
      id: "v3",
      type: "payment",
      date: "2026-12-18",
      debitAccount: "Transport Expense",
      creditAccount: "Cash",
      amount: 75,
      mode: "cash",
      narration: "Delivery van fuel",
    },
  ];

  const auto = computeDayEndAutoValues("2026-12-18", entries, vouchers, {
    sheetNo: "10",
    lessCashInDrawer: 5000,
  });

  assert.equal(auto.totalSales, 1450);
  assert.equal(auto.creditSales, 450);
  assert.equal(auto.transfer, 300);
  assert.equal(auto.card, 200);
  assert.equal(auto.creditCollectionCash, 250);
  assert.equal(auto.creditCollectionTransfer, 1300);
  assert.equal(auto.lessCashInDrawer, 9000);

  const computed = calculateDayEndSheet(auto);
  assert.equal(computed.cashSales, 500);
  assert.equal(computed.totalCash, 750); // 500 cash sales + 250 cash credit collection (excludes 1300 bank transfer)
  assert.equal(computed.lessCashInDrawer, 9000);
  assert.equal(getNextDayEndSheetNo([{ id: "d1", sheetNo: "9", date: "2026-12-18", payload: auto }]), "10");

  // Legacy saved payload normalization retains previously saved cash & transfer collections and fixes drawer to 9000
  const normalizedLegacy = normalizeDayEndPayload(
    {
      sheetNo: "5",
      date: "2026-12-15",
      totalSales: 1000,
      creditCollectionCashPos: 100,
      creditCollectionCashIfcr: 50,
      creditCollectionTransferIfcr: 400,
      creditCollectionTransferPos: 200,
      lessCashInDrawer: 3000,
    },
    "2026-12-15"
  );
  assert.equal(normalizedLegacy.creditCollectionCash, 150);
  assert.equal(normalizedLegacy.creditCollectionTransfer, 600);
  assert.equal(normalizedLegacy.lessCashInDrawer, 9000);
});

test("day_end_reports schema table supports per-date upsert in PostgreSQL (PGlite) and PDF export builds cleanly", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    const payload1 = { sheetNo: "9", date: "2026-12-18", totalSales: 17732.05 };
    await db.query(
      `INSERT INTO day_end_reports (id, sheet_no, date, payload, saved_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (date) DO UPDATE SET sheet_no = EXCLUDED.sheet_no, payload = EXCLUDED.payload, updated_at = NOW()`,
      ["dayend_2026-12-18", "9", "2026-12-18", JSON.stringify(payload1), "Admin"]
    );

    const payload2 = { sheetNo: "9", date: "2026-12-18", totalSales: 18000 };
    await db.query(
      `INSERT INTO day_end_reports (id, sheet_no, date, payload, saved_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (date) DO UPDATE SET sheet_no = EXCLUDED.sheet_no, payload = EXCLUDED.payload, updated_at = NOW()`,
      ["dayend_2026-12-18", "9", "2026-12-18", JSON.stringify(payload2), "Admin"]
    );

    const res = await db.query(`SELECT * FROM day_end_reports WHERE date = $1`, ["2026-12-18"]);
    assert.equal(res.rows.length, 1);
    assert.equal((res.rows[0] as any).payload.totalSales, 18000);
  } finally {
    await db.close();
  }

  const pdfDoc = await buildDayEndPdf(
    {
      sheetNo: "9",
      date: "2026-12-18",
      totalSales: 17732.05,
      creditSales: 5330.38,
      transfer: 3983.01,
      card: 313.1,
      creditCollectionCash: 0,
      creditCollectionChequeOrCard: 0,
      creditCollectionTransfer: 1300,
      denominations: { 1000: 0, 500: 15, 100: 30, 50: 3, 20: 117, 10: 258, 5: 301, 2: 0, 1: 0 },
      lessCashInDrawer: 9000,
    },
    "city_sales"
  );
  assert.ok(pdfDoc);
  assert.equal(dayEndPdfFileName("2026-12-18", "9"), "Day_End_9_18-12-2026.pdf");

  // UI and PDF labels must exclude removed rows and fix cash in drawer at 9000
  const viewSrc = fs.readFileSync(path.join(process.cwd(), "frontend/src/app/components/DayEndReportView.tsx"), "utf8");
  const pdfSrc = fs.readFileSync(path.join(process.cwd(), "frontend/src/app/utils/dayEndPdf.ts"), "utf8");
  for (const [name, src] of [
    ["DayEndReportView.tsx", viewSrc],
    ["dayEndPdf.ts", pdfSrc],
  ]) {
    assert.ok(src.includes("CREDIT COLLECTION CASH"), `${name} should include CREDIT COLLECTION CASH`);
    assert.ok(src.includes("CREDIT COLLECTION TRANSFER"), `${name} should include CREDIT COLLECTION TRANSFER`);
    assert.ok(src.includes("FIXED_CASH_IN_DRAWER"), `${name} should use FIXED_CASH_IN_DRAWER (9000)`);
    assert.equal(/POS CREDIT/i.test(src), false, `${name} should not contain POS CREDIT`);
    assert.equal(/CASH POS/i.test(src), false, `${name} should not contain CASH POS`);
    assert.equal(/TRANSFER POS/i.test(src), false, `${name} should not contain TRANSFER POS`);
    assert.equal(/\bIFCR\b/i.test(src), false, `${name} should not contain IFCR`);
    assert.equal(/ADD EXPENSES/i.test(src), false, `${name} should not contain ADD EXPENSES`);
    assert.equal(/CASH PAID TO OFFICE/i.test(src), false, `${name} should not contain CASH PAID TO OFFICE`);
  }
});

test("computeDayEndCreditCustomerList computes accurate net credit customer balances after credit collection as of Day End date", () => {
  const customers: any[] = [
    { id: "c1", name: "HAFIL INVESTMENT", phone: "+9607771111" },
    { id: "c2", name: "ISLAND MART", phone: "+9607772222" },
    { id: "c3", name: "L.L CAFE", phone: "+9607773333" },
  ];

  const entries: any[] = [
    // HAFIL INVESTMENT: 10,000 credit on Dec 26 + 4,320 credit on Dec 27 = 14,320 total credit
    {
      id: "inv_1",
      invoiceNo: "INV-1001",
      type: "out",
      subType: "billing",
      date: "2026-12-26",
      partner: "HAFIL INVESTMENT",
      paymentType: "credit",
      grandTotal: 10000,
      paidAmount: 4000, // synced by receipt voucher v_col_1 below — must NOT double-count!
    },
    {
      id: "inv_2",
      invoiceNo: "INV-1002",
      type: "out",
      subType: "billing",
      date: "2026-12-27",
      partner: "hafil investment", // case-insensitive merge
      paymentType: "credit",
      grandTotal: 4320,
    },
    // ISLAND MART: 5,000 credit on Dec 25, fully collected on Dec 27 -> settled (0 balance) on Dec 27!
    {
      id: "inv_3",
      invoiceNo: "INV-1003",
      type: "out",
      subType: "billing",
      date: "2026-12-25",
      partner: "ISLAND MART",
      paymentType: "credit",
      grandTotal: 5000,
      paidAmount: 5000,
      isPaid: true,
    },
    // L.L CAFE: Split bill on Dec 27 (Cash 1,000 + Credit 2,500) -> only 2,500 credit!
    {
      id: "inv_4",
      invoiceNo: "INV-1004",
      type: "out",
      subType: "billing",
      date: "2026-12-27",
      partner: "L.L CAFE",
      paymentType: "cash",
      grandTotal: 3500,
      paidAmount: 1000,
      payments: [
        { method: "cash", amount: 1000 },
        { method: "credit", amount: 2500 },
      ],
    },
    // Future Dec 28 credit bill -> MUST NOT appear in Dec 27 Day End!
    {
      id: "inv_future",
      invoiceNo: "INV-1005",
      type: "out",
      subType: "billing",
      date: "2026-12-28",
      partner: "L.L CAFE",
      paymentType: "credit",
      grandTotal: 9000,
    },
    // Quotation & Delivery Note -> MUST be ignored!
    {
      id: "qtn_ignore",
      invoiceNo: "QTN-1001",
      type: "out",
      subType: "quotation",
      date: "2026-12-27",
      partner: "HAFIL INVESTMENT",
      paymentType: "credit",
      grandTotal: 50000,
    },
    {
      id: "dn_ignore",
      invoiceNo: "DN-INV-1002",
      type: "out",
      subType: "delivery_note",
      date: "2026-12-27",
      partner: "HAFIL INVESTMENT",
      paymentType: "credit",
      grandTotal: 4320,
    },
  ];

  const vouchers: any[] = [
    // Credit collection for HAFIL INVESTMENT on Dec 27 (MVR 4,000 transfer)
    {
      id: "v_col_1",
      type: "receipt",
      date: "2026-12-27",
      debitAccount: "BANK OF MALDIVES MVR",
      creditAccount: "HAFIL INVESTMENT",
      amount: 4000,
      mode: "bank",
      referenceNo: "INV-1001",
    },
    // Full credit collection for ISLAND MART on Dec 27 (MVR 5,000 cash)
    {
      id: "v_col_2",
      type: "receipt",
      date: "2026-12-27",
      debitAccount: "SALES CASH",
      creditAccount: "ISLAND MART",
      amount: 5000,
      mode: "cash",
      referenceNo: "INV-1003",
    },
    // Future Dec 28 collection for L.L CAFE (MVR 1,500) -> MUST NOT reduce Dec 27 balance!
    {
      id: "v_col_future",
      type: "receipt",
      date: "2026-12-28",
      debitAccount: "SALES CASH",
      creditAccount: "L.L CAFE",
      amount: 1500,
      mode: "cash",
    },
  ];

  // As of Dec 27:
  // - HAFIL INVESTMENT: 14,320 credit - 4,000 collected = 10,320 balance (todayCredit=4,320, todayCollected=4,000)
  // - L.L CAFE: 2,500 credit - 0 collected (future Dec 28 voucher excluded) = 2,500 balance
  // - ISLAND MART: 5,000 - 5,000 = 0 (settled after credit collection -> excluded from open list!)
  const dec27 = computeDayEndCreditCustomerList("2026-12-27", entries, vouchers, customers);
  assert.equal(dec27.customers.length, 2);
  assert.equal(dec27.customers[0].customerName, "HAFIL INVESTMENT");
  assert.equal(dec27.customers[0].creditSales, 14320);
  assert.equal(dec27.customers[0].creditCollected, 4000);
  assert.equal(dec27.customers[0].todayCreditSales, 4320);
  assert.equal(dec27.customers[0].todayCreditCollected, 4000);
  assert.equal(dec27.customers[0].balance, 10320);

  assert.equal(dec27.customers[1].customerName, "L.L CAFE");
  assert.equal(dec27.customers[1].creditSales, 2500);
  assert.equal(dec27.customers[1].creditCollected, 0);
  assert.equal(dec27.customers[1].balance, 2500);

  assert.equal(dec27.totalCreditSales, 16820);
  assert.equal(dec27.totalCreditCollected, 4000);
  assert.equal(dec27.totalBalance, 12820);

  // As of Dec 26 (before Dec 27 collections):
  // - HAFIL INVESTMENT: 10,000 (Dec 27 payment must NOT leak back into Dec 26!)
  // - ISLAND MART: 5,000 (not yet collected on Dec 26!)
  const dec26 = computeDayEndCreditCustomerList("2026-12-26", entries, vouchers, customers);
  assert.equal(dec26.customers.length, 2);
  assert.equal(dec26.customers[0].customerName, "HAFIL INVESTMENT");
  assert.equal(dec26.customers[0].balance, 10000);
  assert.equal(dec26.customers[1].customerName, "ISLAND MART");
  assert.equal(dec26.customers[1].balance, 5000);
  assert.equal(dec26.totalBalance, 15000);
});

test("DayEndReportView SSR and Day End PDF render Total Credit Customer List right after Credit Collection", async () => {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };
  (globalThis as any).window = globalThis;

  const { default: DayEndReportView } = await import(
    "../../frontend/src/app/components/DayEndReportView.tsx"
  );

  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  const entries: any[] = [
    {
      id: "inv_dayend_1",
      invoiceNo: "INV-9001",
      type: "out",
      subType: "billing",
      date: todayIso,
      partner: "HAFIL INVESTMENT",
      paymentType: "credit",
      grandTotal: 4320,
    },
  ];
  const vouchers: any[] = [
    {
      id: "v_dayend_1",
      type: "receipt",
      date: todayIso,
      debitAccount: "SALES CASH",
      creditAccount: "HAFIL INVESTMENT",
      amount: 1000,
      mode: "cash",
    },
  ];
  const customers: any[] = [{ id: "c1", name: "HAFIL INVESTMENT", phone: "+9607771111" }];

  const html = renderToStaticMarkup(
    React.createElement(DayEndReportView, {
      entries,
      vouchers,
      customers,
      activeCompanyId: "city_sales",
    })
  );

  assert.ok(
    html.includes("Total Credit Customer List (After Credit Collection)"),
    "DayEndReportView must render Total Credit Customer List (After Credit Collection) heading"
  );
  assert.ok(html.includes("HAFIL INVESTMENT"), "DayEndReportView must list credit customer name");
  assert.ok(html.includes("3,320.00"), "DayEndReportView must display net balance after credit collection (4,320 - 1,000 = 3,320.00)");

  // Verify placement: Credit Customer List appears AFTER Credit Collection / TOTAL CASH and BEFORE Denomination Breakdown
  const idxCreditCol = html.indexOf("CREDIT COLLECTION TRANSFER");
  const idxCustList = html.indexOf("Total Credit Customer List (After Credit Collection)");
  const idxDenom = html.indexOf("Denomination Breakdown");
  assert.ok(idxCreditCol > 0 && idxCustList > idxCreditCol && idxDenom > idxCustList, "Credit Customer List must sit right after Credit Collection and before Denomination Breakdown");

  // Verify PDF export with credit customer summary builds cleanly (including pagination check with 30 customers)
  const manyCustomers = Array.from({ length: 30 }, (_, i) => ({
    customerName: `CREDIT CUSTOMER ${i + 1}`,
    creditSales: 5000,
    creditCollected: 1000,
    todayCreditSales: 500,
    todayCreditCollected: 100,
    balance: 4000,
    invoiceCount: 2,
  }));
  const pdfWithCredits = await buildDayEndPdf(
    {
      sheetNo: "2",
      date: todayIso,
      totalSales: 4320,
      creditSales: 4320,
      transfer: 0,
      card: 0,
      creditCollectionCash: 1000,
      creditCollectionChequeOrCard: 0,
      creditCollectionTransfer: 0,
      denominations: { 1000: 0, 500: 0, 100: 0, 50: 0, 20: 0, 10: 0, 5: 0, 2: 0, 1: 0 },
      lessCashInDrawer: FIXED_CASH_IN_DRAWER,
    },
    "city_sales",
    {
      customers: manyCustomers,
      totalCreditSales: 150000,
      totalCreditCollected: 30000,
      totalTodayCreditSales: 15000,
      totalTodayCreditCollected: 3000,
      totalBalance: 120000,
    }
  );
  assert.ok(pdfWithCredits);
  assert.ok(pdfWithCredits.getNumberOfPages() >= 2, "Long credit customer list in Day End PDF must paginate cleanly across pages");
});
