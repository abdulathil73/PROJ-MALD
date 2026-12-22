import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

import {
  FIXED_CASH_IN_DRAWER,
  calculateDayEndSheet,
  computeDayEndAutoValues,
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
