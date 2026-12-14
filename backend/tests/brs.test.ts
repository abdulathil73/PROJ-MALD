import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractBookBankTransactions,
  generateSampleBrsCsv,
  parseBankAmount,
  parseBankDateToIso,
  parseBankStatementCsvText,
  parseBankStatementPlainText,
  reconcileBankStatement,
} from "../../frontend/src/app/utils/brsEngine.js";
import {
  parseCsvStatement,
  parsePlainTextStatement,
  parseUploadedBankStatement,
} from "../services/brsParser.service.js";
import type { StockEntry, Voucher } from "../../frontend/src/app/types.js";

describe("BRS date, amount & statement parsers", () => {
  it("parses dd/mm/yyyy, iso, and named month bank dates accurately", () => {
    assert.equal(parseBankDateToIso("14/12/2026"), "2026-12-14");
    assert.equal(parseBankDateToIso("05-Jan-2026"), "2026-01-05");
    assert.equal(parseBankDateToIso("2026-12-03 14:22:00"), "2026-12-03");
    assert.equal(parseBankDateToIso("02/12/26"), "2026-12-02");
  });

  it("parses formatted currency strings including negatives and parentheses", () => {
    assert.equal(parseBankAmount("MVR 12,500.50"), 12500.5);
    assert.equal(parseBankAmount("(1,250.00)"), -1250);
    assert.equal(parseBankAmount("-$450.25"), -450.25);
    assert.equal(parseBankAmount("-"), 0);
  });

  it("parses CSV statements with bank metadata preamble and Opening/Closing rows", () => {
    const csv = [
      "Bank of Maldives Plc",
      "Account No: 7730000123456,Currency: MVR",
      "Date,Description,Reference,Debit,Credit,Balance",
      "01/12/2026,Opening Balance,,,,50000.00",
      "02/12/2026,POS Sales Settlement,INV-1001,,12500.00,62500.00",
      "03/12/2026,Supplier Payment,PAY-2026-0001,8400.00,,54100.00",
      "04/12/2026,Closing Balance,,,,54100.00",
    ].join("\n");

    const parsed = parseBankStatementCsvText(csv);
    assert.equal(parsed.rows.length, 2);
    assert.equal(parsed.metadata.accountNo, "7730000123456");
    assert.equal(parsed.metadata.currency, "MVR");
    assert.equal(parsed.metadata.openingBalance, 50000);
    assert.equal(parsed.metadata.closingBalance, 54100);
    assert.equal(parsed.rows[0].direction, "inflow");
    assert.equal(parsed.rows[0].amount, 12500);
    assert.equal(parsed.rows[1].direction, "outflow");
    assert.equal(parsed.rows[1].amount, 8400);

    // Backend CSV parser produces identical rows
    const backendParsed = parseCsvStatement(csv);
    assert.equal(backendParsed.rows.length, 2);
    assert.equal(backendParsed.metadata.openingBalance, 50000);
    assert.equal(backendParsed.metadata.closingBalance, 54100);
  });

  it("parses single Amount + Dr/Cr column USD bank CSV statements", async () => {
    const usdCsv = [
      "MIB USD Statement",
      "Txn Date,Particulars,Ref No,Amount,Type,Balance",
      "10/12/2026,USD Contra Transfer In,UCN-2026-0001,$1000.00,CR,$5000.00",
      "11/12/2026,SWIFT Wire Charge,CHG-01,$35.00,DR,$4965.00",
    ].join("\n");

    const parsed = await parseUploadedBankStatement({
      buffer: Buffer.from(usdCsv, "utf8"),
      fileName: "mib-usd.csv",
      mimeType: "text/csv",
    });
    assert.equal(parsed.metadata.currency, "USD");
    assert.equal(parsed.rows.length, 2);
    assert.equal(parsed.rows[0].direction, "inflow");
    assert.equal(parsed.rows[0].amount, 1000);
    assert.equal(parsed.rows[1].direction, "outflow");
    assert.equal(parsed.rows[1].amount, 35);
    assert.equal(parsed.rows[1].inferredCategory, "bank_charges");
  });

  it("parses plain-text PDF statement lines with balance delta direction detection", () => {
    const text = [
      "Bank of Maldives Statement",
      "Opening Balance 10,000.00",
      "02/12/2026 Customer Transfer INV-2001 2,500.00 12,500.00",
      "03/12/2026 Supplier Wire PAY-2026-0002 1,200.00 11,300.00",
    ].join("\n");

    const fe = parseBankStatementPlainText(text);
    const be = parsePlainTextStatement(text);
    assert.equal(fe.rows.length, 2);
    assert.equal(be.rows.length, 2);
    assert.equal(fe.rows[0].direction, "inflow");
    assert.equal(fe.rows[0].amount, 2500);
    assert.equal(fe.rows[1].direction, "outflow");
    assert.equal(fe.rows[1].amount, 1200);
  });
});

describe("BRS reconciliation engine — tally, function summary, mismatches & missing", () => {
  const sampleEntries: StockEntry[] = [
    {
      id: "e1",
      productId: "p1",
      godown: "CGD",
      type: "out",
      quantity: 10,
      pricePerUnit: 1250,
      date: "2026-12-02",
      partner: "Coral Resort",
      note: "",
      paymentType: "transfer",
      grandTotal: 12500,
      invoiceNo: "INV-1001",
    },
    {
      id: "e2",
      productId: "p1",
      godown: "CGD",
      type: "out",
      quantity: 5,
      pricePerUnit: 100,
      date: "2026-12-02",
      partner: "Cash Customer",
      note: "",
      paymentType: "cash",
      grandTotal: 500,
      invoiceNo: "INV-CASH-1",
    },
    {
      id: "e3",
      productId: "p1",
      godown: "CGD",
      type: "out",
      quantity: 2,
      pricePerUnit: 500,
      date: "2026-12-02",
      partner: "Quote Only",
      note: "",
      subType: "quotation",
      paymentType: "transfer",
      grandTotal: 1000,
      invoiceNo: "QTN-01",
    },
  ];

  const sampleVouchers: Voucher[] = [
    {
      id: "v1",
      voucherNo: "PAY-2026-0001",
      type: "payment",
      date: "2026-12-03",
      debitAccount: "Spice Traders",
      creditAccount: "BML MVR Bank A/C",
      amount: 8400,
      mode: "bank",
      referenceNo: "PAY-2026-0001",
      narration: "Supplier bill settlement",
    },
    {
      id: "v2",
      voucherNo: "REC-2026-0004",
      type: "receipt",
      date: "2026-12-05",
      debitAccount: "BML MVR Bank A/C",
      creditAccount: "Island Mart",
      amount: 6200,
      mode: "bank",
      referenceNo: "REC-2026-0004",
      narration: "Credit invoice receipt",
    },
    {
      id: "v3",
      voucherNo: "REC-2026-0005",
      type: "receipt",
      date: "2026-12-06",
      debitAccount: "BML MVR Bank A/C",
      creditAccount: "Lagoon Cafe",
      amount: 3500,
      mode: "bank",
      referenceNo: "REC-2026-0005",
      narration: "Cheque deposited not yet cleared",
    },
    {
      id: "v4",
      voucherNo: "UCN-2026-0001",
      type: "usd_contra",
      date: "2026-12-04",
      debitAccount: "BML USD Bank A/C",
      creditAccount: "USD Petty Cash Account",
      amount: 15420,
      currency: "USD",
      usdAmount: 1000,
      exchangeRate: 15.42,
      mode: "bank",
      referenceNo: "UCN-2026-0001",
      narration: "USD deposit to bank",
    },
  ];

  it("extracts only bank-affecting book transactions and skips cash-only & quotation entries", () => {
    const mvrBooks = extractBookBankTransactions({
      entries: sampleEntries,
      vouchers: sampleVouchers,
      currency: "MVR",
    });
    // Expect: INV-1001 (sales), PAY-2026-0001 (payment), REC-2026-0004 (receipt), REC-2026-0005 (receipt), UCN-2026-0001 (usd_contra MVR leg)
    assert.equal(mvrBooks.length, 5);
    assert.ok(!mvrBooks.some((b) => b.reference === "INV-CASH-1"));
    assert.ok(!mvrBooks.some((b) => b.reference === "QTN-01"));

    // USD mode pulls usd_contra in USD amount (1000)
    const usdBooks = extractBookBankTransactions({
      entries: sampleEntries,
      vouchers: sampleVouchers,
      currency: "USD",
      bankAccount: "BML USD Bank A/C",
    });
    assert.equal(usdBooks.length, 1);
    assert.equal(usdBooks[0].amount, 1000);
    assert.equal(usdBooks[0].functionKey, "usd_contra_voucher");
  });

  it("identifies exact matches, amount mismatches, missing in reports, missing in bank, and reconciles balance bridge", () => {
    const csv = [
      "Date,Description,Reference,Debit,Credit,Balance",
      "01/12/2026,Opening Balance,,,,50000.00",
      "02/12/2026,POS Sales Settlement - Coral Resort,INV-1001,,12500.00,62500.00",
      // Amount mismatch: Bank shows 8550 vs Report 8400 (Diff: +150 on outflow)
      "03/12/2026,Supplier Payment - Spice Traders,PAY-2026-0001,8550.00,,53950.00",
      "05/12/2026,Customer Bank Receipt - Island Mart,REC-2026-0004,,6200.00,60150.00",
      // Missing in our reports: Bank service charge 150
      "06/12/2026,Monthly Bank Service Charge,BML-CHG-12,150.00,,60000.00",
      // Missing in our reports: Unrecorded direct deposit 2000
      "06/12/2026,Direct Customer Credit,TT-9981,,2000.00,62000.00",
    ].join("\n");

    const parsed = parseBankStatementCsvText(csv);
    const bookRows = extractBookBankTransactions({
      entries: sampleEntries,
      vouchers: sampleVouchers.filter((v) => v.type !== "usd_contra"),
      currency: "MVR",
    });

    const result = reconcileBankStatement({
      bankRows: parsed.rows,
      bookRows,
      currency: "MVR",
      statementOpeningBalance: parsed.metadata.openingBalance,
      statementClosingBalance: parsed.metadata.closingBalance,
    });

    assert.equal(result.summary.isTallied, false);
    assert.equal(result.matched.length, 2); // INV-1001 & REC-2026-0004
    assert.equal(result.amountMismatches.length, 1); // PAY-2026-0001
    assert.equal(result.amountMismatches[0].difference, 150);
    assert.equal(result.missingInBooks.length, 2); // Bank charge 150 + Direct credit 2000
    assert.equal(result.missingInBank.length, 1); // REC-2026-0005 (3500)

    // Verify Function-Wise Tally Summary
    const salesFn = result.functionSummary.find((f) => f.functionKey === "sales_bank");
    assert.ok(salesFn);
    assert.equal(salesFn.bookTotal, 12500);
    assert.equal(salesFn.bankMatchedTotal, 12500);
    assert.equal(salesFn.status, "tallied");

    const payFn = result.functionSummary.find((f) => f.functionKey === "payment_voucher");
    assert.ok(payFn);
    assert.equal(payFn.bookTotal, 8400);
    assert.equal(payFn.bankMatchedTotal, 8550);
    assert.equal(payFn.netDifference, 150);
    assert.equal(payFn.status, "mismatch");

    const recFn = result.functionSummary.find((f) => f.functionKey === "receipt_voucher");
    assert.ok(recFn);
    assert.equal(recFn.bookTotal, 9700); // 6200 + 3500
    assert.equal(recFn.bankMatchedTotal, 6200);
    assert.equal(recFn.missingInBankCount, 1);
    assert.equal(recFn.missingInBankTotal, 3500);
    assert.equal(recFn.status, "missing_in_bank");

    const chargesFn = result.functionSummary.find((f) => f.functionKey === "bank_charges");
    assert.ok(chargesFn);
    assert.equal(chargesFn.missingInBooksTotal, 150);
    assert.equal(chargesFn.status, "missing_in_books");

    // Verify accounting BRS bridge ties out EXACTLY to bank closing balance (62,000.00)!
    assert.equal(result.summary.reconciledBankBalanceFromBooks, 62000);
    assert.equal(result.summary.statementClosingBalance, 62000);
  });

  it("reports 100% tallied when all entries match cleanly and supports manual links", () => {
    const sampleParsed = parseBankStatementCsvText(generateSampleBrsCsv());
    const rowsWithoutCharge = sampleParsed.rows.filter((r) => r.inferredCategory !== "bank_charges");
    const bookRows = extractBookBankTransactions({
      entries: sampleEntries,
      vouchers: sampleVouchers.filter((v) => v.id === "v1" || v.id === "v2"),
      currency: "MVR",
    });

    const tallied = reconcileBankStatement({
      bankRows: rowsWithoutCharge,
      bookRows,
      currency: "MVR",
    });
    assert.equal(tallied.summary.isTallied, true);
    assert.equal(tallied.summary.netMovementDifference, 0);
    assert.equal(tallied.summary.matchRatePct, 100);
    assert.ok(tallied.functionSummary.every((f) => f.status === "tallied"));

    // Manual link test: even if dates are far apart and refs differ, manual link reconciles them
    const farBank = [{ ...rowsWithoutCharge[0], id: "b_far", date: "2026-12-28", reference: "OTHER", description: "Mystery deposit" }];
    const earlyBook = [bookRows[0]];
    const unlinked = reconcileBankStatement({ bankRows: farBank, bookRows: earlyBook, dateToleranceDays: 3 });
    assert.equal(unlinked.matched.length, 0);
    assert.equal(unlinked.missingInBooks.length, 1);
    assert.equal(unlinked.missingInBank.length, 1);

    const linked = reconcileBankStatement({
      bankRows: farBank,
      bookRows: earlyBook,
      dateToleranceDays: 3,
      manualLinks: [{ bankId: "b_far", bookId: earlyBook[0].id }],
    });
    assert.equal(linked.matched.length, 1);
    assert.equal(linked.summary.isTallied, true);
  });
});
