import type { StockEntry, Voucher } from "../types";
import { fmtAmount } from "./appUtils";
import { getNormalizedEntryPayments } from "./splitPaymentUtils";
import { getVoucherUsdDisplayInfo } from "./voucherUtils";

export type BrsDirection = "inflow" | "outflow";

export type BrsBookFunctionKey =
  | "sales_bank"
  | "purchase_bank"
  | "receipt_voucher"
  | "payment_voucher"
  | "contra_voucher"
  | "usd_contra_voucher"
  | "journal_voucher";

export type BrsBankOnlyCategory =
  | "bank_charges"
  | "bank_interest"
  | "bank_pos_settlement"
  | "bank_unrecorded_deposit"
  | "bank_unrecorded_withdrawal";

export interface BrsStatementRow {
  id: string;
  date: string; // YYYY-MM-DD
  rawDate?: string;
  description: string;
  reference: string;
  debit: number; // Withdrawal / Money out of bank account
  credit: number; // Deposit / Money into bank account
  direction: BrsDirection;
  amount: number; // Positive magnitude
  balance?: number | null;
  currency?: string;
  inferredCategory?: BrsBankOnlyCategory;
}

export interface BrsParsedStatementMetadata {
  bankName: string;
  accountNo: string;
  currency: "MVR" | "USD";
  periodFrom: string;
  periodTo: string;
  openingBalance: number | null;
  closingBalance: number | null;
  extractionMethod: "csv" | "pdf_text" | "pdf_ai" | "image_ai" | "ocr" | "manual";
  warnings: string[];
}

export interface BrsParsedStatement {
  rows: BrsStatementRow[];
  metadata: BrsParsedStatementMetadata;
}

export interface BrsBookTransaction {
  id: string;
  sourceId: string;
  sourceType: "entry" | "voucher";
  functionKey: BrsBookFunctionKey;
  functionLabel: string;
  date: string; // YYYY-MM-DD
  reference: string;
  description: string;
  party: string;
  bankAccount: string;
  mode: string;
  direction: BrsDirection; // inflow = Bank Debit in Books, outflow = Bank Credit in Books
  amount: number;
  currency: "MVR" | "USD";
}

export interface BrsMatchedPair {
  id: string;
  bankRow: BrsStatementRow;
  bookRow: BrsBookTransaction;
  matchType: "exact" | "manual";
  matchReason: string;
  dateDiffDays: number;
  confidence: number;
}

export interface BrsMismatchPair {
  id: string;
  bankRow: BrsStatementRow;
  bookRow: BrsBookTransaction;
  bankAmount: number;
  bookAmount: number;
  /** Signed amount difference: bankAmount - bookAmount */
  difference: number;
  dateDiffDays: number;
  reason: string;
}

export interface BrsFunctionTallyRow {
  functionKey: string;
  functionLabel: string;
  side: "book" | "bank_only";
  directionHint: "inflow" | "outflow" | "both";
  bookCount: number;
  bookTotal: number;
  bankMatchedCount: number;
  bankMatchedTotal: number;
  mismatchCount: number;
  mismatchAmountDiff: number;
  missingInBankCount: number;
  missingInBankTotal: number;
  missingInBooksCount: number;
  missingInBooksTotal: number;
  /** Bank total attributed to this function minus Our Report total */
  netDifference: number;
  status: "tallied" | "mismatch" | "missing_in_bank" | "missing_in_books";
}

export interface BrsReconciliationSummary {
  currency: "MVR" | "USD";
  bankRowCount: number;
  bookRowCount: number;
  matchedCount: number;
  mismatchCount: number;
  missingInBooksCount: number;
  missingInBankCount: number;
  bankTotalInflow: number;
  bankTotalOutflow: number;
  bankNetMovement: number;
  bookTotalInflow: number;
  bookTotalOutflow: number;
  bookNetMovement: number;
  /** bankNetMovement - bookNetMovement */
  netMovementDifference: number;
  totalAmountMismatchVariance: number;
  missingInBooksInflow: number;
  missingInBooksOutflow: number;
  missingInBankInflow: number;
  missingInBankOutflow: number;
  statementOpeningBalance: number | null;
  statementClosingBalance: number | null;
  bookOpeningBalance: number;
  bookClosingBalance: number;
  reconciledBankBalanceFromBooks: number;
  closingBalanceVariance: number | null;
  matchRatePct: number;
  isTallied: boolean;
}

export interface BrsReconciliationResult {
  matched: BrsMatchedPair[];
  amountMismatches: BrsMismatchPair[];
  missingInBooks: BrsStatementRow[];
  missingInBank: BrsBookTransaction[];
  functionSummary: BrsFunctionTallyRow[];
  summary: BrsReconciliationSummary;
}

export const BRS_FUNCTION_LABELS: Record<BrsBookFunctionKey, string> = {
  sales_bank: "Sales (Card & Bank Transfer)",
  purchase_bank: "Purchase (Bank & Card Payments)",
  receipt_voucher: "Receipt Vouchers (Bank)",
  payment_voucher: "Payment Vouchers (Bank)",
  contra_voucher: "Contra Vouchers (Bank)",
  usd_contra_voucher: "USD Contra Vouchers",
  journal_voucher: "Journal Adjustments (Bank)",
};

export const BRS_BANK_ONLY_LABELS: Record<BrsBankOnlyCategory, string> = {
  bank_charges: "Bank Charges & Fees (Unrecorded)",
  bank_interest: "Bank Interest / Profit (Unrecorded)",
  bank_pos_settlement: "POS / Card Settlement (Unrecorded)",
  bank_unrecorded_deposit: "Unrecorded Bank Deposits / Credits",
  bank_unrecorded_withdrawal: "Unrecorded Bank Withdrawals / Debits",
};

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function toIsoYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Parse bank statement date strings into YYYY-MM-DD.
 * Prioritizes DD/MM/YYYY (standard in Maldives, India, UK, and this ERP) when ambiguous.
 */
export function parseBankDateToIso(raw: string | null | undefined): string {
  const s = String(raw || "").trim().replace(/^["']|["']$/g, "");
  if (!s) return "";

  // Strip time suffix if present (e.g. "14/12/2026 10:30:00" or "2026-12-14T10:30:00Z")
  const datePart = s.split(/[T\s]+/)[0].trim();

  // YYYY-MM-DD or YYYY/MM/DD
  let m = datePart.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (isValidYmd(y, mo, d)) return toIsoYmd(y, mo, d);
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (2-digit or 4-digit year)
  m = datePart.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    const first = Number(m[1]);
    const second = Number(m[2]);
    let year = Number(m[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    // Prefer DD/MM/YYYY; fall back to MM/DD/YYYY only if second > 12 and first <= 12
    if (isValidYmd(year, second, first)) return toIsoYmd(year, second, first);
    if (isValidYmd(year, first, second)) return toIsoYmd(year, first, second);
  }

  // DD MMM YYYY or DD-MMM-YYYY or DD MMM YY (e.g. "14 Dec 2026", "05-Jan-26")
  m = s.match(/^(\d{1,2})[\s/-]+([A-Za-z]{3,9})[\s,/-]+(\d{2,4})/);
  if (m) {
    const day = Number(m[1]);
    const month = MONTH_MAP[m[2].toLowerCase()];
    let year = Number(m[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (month && isValidYmd(year, month, day)) return toIsoYmd(year, month, day);
  }

  // MMM DD, YYYY (e.g. "Dec 14, 2026")
  m = s.match(/^([A-Za-z]{3,9})[\s.-]+(\d{1,2})[\s,/-]+(\d{2,4})/);
  if (m) {
    const month = MONTH_MAP[m[1].toLowerCase()];
    const day = Number(m[2]);
    let year = Number(m[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (month && isValidYmd(year, month, day)) return toIsoYmd(year, month, day);
  }

  return "";
}

/**
 * Parse currency-formatted amount strings (e.g., "MVR 1,250.50", "(500.00)", "-42.5", "1,200.00 CR").
 */
export function parseBankAmount(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? round2(raw) : 0;
  let s = String(raw ?? "").trim();
  if (!s || s === "-" || s === "--" || s.toLowerCase() === "nil" || s.toLowerCase() === "n/a") return 0;

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  if (/\bDR\b$/i.test(s)) {
    s = s.replace(/\bDR\b$/i, "").trim();
  }
  if (/\bCR\b$/i.test(s)) {
    s = s.replace(/\bCR\b$/i, "").trim();
  }
  // Remove currency prefixes/symbols and thousands separators
  s = s.replace(/(?:MVR|USD|INR|EUR|AED|RF\.?|MRF|\$|€|₹|£)/gi, "").replace(/,/g, "").replace(/\s+/g, "");
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith("+")) {
    s = s.slice(1);
  }
  const num = parseFloat(s);
  if (!Number.isFinite(num)) return 0;
  return round2(negative ? -Math.abs(num) : num);
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function detectDelimiter(lines: string[]): string {
  const sample = lines.slice(0, 20);
  const candidates = [",", "\t", ";", "|"];
  let bestDelim = ",";
  let bestScore = -1;

  for (const d of candidates) {
    const counts = sample.map((l) => splitDelimitedLine(l, d).length).filter((c) => c >= 3);
    const score = counts.reduce((s, c) => s + c, 0);
    if (score > bestScore) {
      bestScore = score;
      bestDelim = d;
    }
  }
  return bestDelim;
}

export function inferBankOnlyCategory(description: string, direction: BrsDirection): BrsBankOnlyCategory {
  const lower = (description || "").toLowerCase();
  if (/charge|fee|commission|sms alert|service chg|annual fee|swift fee|transfer fee|cheque book|maintenance/i.test(lower)) {
    return "bank_charges";
  }
  if (/interest|profit credit|dividend|hibah|profit payout/i.test(lower)) {
    return "bank_interest";
  }
  if (/pos\b|merchant|card settle|visa|mastercard|bml pos|mib pos|mpgs|eftpos/i.test(lower)) {
    return "bank_pos_settlement";
  }
  return direction === "inflow" ? "bank_unrecorded_deposit" : "bank_unrecorded_withdrawal";
}

function isSummaryOrBalanceLine(description: string): "opening" | "closing" | "total" | null {
  const lower = (description || "").toLowerCase().trim();
  if (!lower) return null;
  if (/^(opening|brought\s+forward|b\/f|bal\s+b\/f|beginning)\s*(bal|balance)?\b/.test(lower)) return "opening";
  if (/^(closing|carried\s+forward|c\/f|ending|final)\s*(bal|balance)?\b/.test(lower)) return "closing";
  if (/^(total|grand\s+total|sub\s*total|summary)\b/.test(lower)) return "total";
  return null;
}

function detectCurrencyFromText(text: string): "MVR" | "USD" {
  const upper = (text || "").toUpperCase();
  const usdHits = (upper.match(/\bUSD\b|\$|\bUS\s*DOLLAR/g) || []).length;
  const mvrHits = (upper.match(/\bMVR\b|\bMRF\b|\bRUFIYAA\b/g) || []).length;
  if (usdHits > 0 && mvrHits === 0) return "USD";
  if (usdHits > mvrHits * 2 && usdHits >= 2) return "USD";
  return "MVR";
}

/**
 * Deterministic CSV / TSV / semicolon-delimited bank statement parser.
 * Handles multi-line bank headers, BML/MIB/HDFC/SBI column conventions, separate Dr/Cr columns,
 * signed Amount columns, and Opening/Closing balance extraction.
 */
export function parseBankStatementCsvText(csvText: string): BrsParsedStatement {
  const warnings: string[] = [];
  const rawLines = String(csvText || "")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const emptyMeta: BrsParsedStatementMetadata = {
    bankName: "",
    accountNo: "",
    currency: detectCurrencyFromText(csvText),
    periodFrom: "",
    periodTo: "",
    openingBalance: null,
    closingBalance: null,
    extractionMethod: "csv",
    warnings,
  };

  if (rawLines.length === 0) {
    warnings.push("Uploaded statement file is empty.");
    return { rows: [], metadata: emptyMeta };
  }

  const delimiter = detectDelimiter(rawLines);

  // Extract metadata from preamble lines before the header
  let headerIdx = -1;
  let colMap = {
    date: -1,
    description: -1,
    reference: -1,
    debit: -1,
    credit: -1,
    amount: -1,
    drCr: -1,
    balance: -1,
  };

  for (let i = 0; i < Math.min(rawLines.length, 30); i++) {
    const cells = splitDelimitedLine(rawLines[i], delimiter).map((c) => c.toLowerCase().trim());
    if (cells.length < 3) continue;

    const findCol = (patterns: RegExp[], exclude?: number[]) =>
      cells.findIndex((c, idx) => !(exclude || []).includes(idx) && patterns.some((p) => p.test(c)));

    const dateIdx = findCol([/^(txn|trans|transaction|value|posting|entry)?\s*date$/i, /\bdate\b/i]);
    const descIdx = findCol(
      [/description|narration|particulars|details|remarks|memo|transaction\s*details|payee/i],
      [dateIdx]
    );
    const refIdx = findCol(
      [/ref|reference|cheque|chq|utr|txn\s*id|tran\s*id|doc\s*no|voucher|trace/i],
      [dateIdx, descIdx]
    );
    const debitIdx = findCol(
      [/debit|withdrawal|withdraw|dr\b|paid\s*out|money\s*out|debit\s*amount/i],
      [dateIdx, descIdx, refIdx]
    );
    const creditIdx = findCol(
      [/credit|deposit|cr\b|paid\s*in|money\s*in|credit\s*amount/i],
      [dateIdx, descIdx, refIdx, debitIdx]
    );
    const amountIdx = findCol(
      [/^amount$|txn\s*amount|transaction\s*amount|net\s*amount|value/i],
      [dateIdx, descIdx, refIdx, debitIdx, creditIdx]
    );
    const drCrIdx = findCol(
      [/^dr\/cr$|^cr\/dr$|^type$|^dc$|^indicator$|^txn\s*type$/i],
      [dateIdx, descIdx, refIdx, debitIdx, creditIdx, amountIdx]
    );
    const balIdx = findCol(
      [/balance|running\s*bal|closing\s*bal|bal\b/i],
      [dateIdx, descIdx, refIdx, debitIdx, creditIdx, amountIdx, drCrIdx]
    );

    const hasAmountSignal = debitIdx >= 0 || creditIdx >= 0 || amountIdx >= 0;
    if (dateIdx >= 0 && hasAmountSignal) {
      headerIdx = i;
      colMap = {
        date: dateIdx,
        description: descIdx,
        reference: refIdx,
        debit: debitIdx,
        credit: creditIdx,
        amount: amountIdx,
        drCr: drCrIdx,
        balance: balIdx,
      };
      break;
    }
  }

  // Scan preamble lines for bank name, account number, opening/closing balances
  const preambleEnd = headerIdx >= 0 ? headerIdx : Math.min(rawLines.length, 6);
  for (let i = 0; i < preambleEnd; i++) {
    const line = rawLines[i];
    if (!emptyMeta.bankName && /(bank|bml|mib|hdfc|sbi|islamic|commercial|maldives)/i.test(line)) {
      emptyMeta.bankName = line.replace(/[,;\t|]+/g, " ").trim().slice(0, 80);
    }
    const acctMatch = line.match(/(?:account|a\/c|acc)\s*(?:no\.?|number|#|:)?\s*[:,-]?\s*([A-Z0-9-]{6,24})/i);
    if (acctMatch && !emptyMeta.accountNo) {
      emptyMeta.accountNo = acctMatch[1].trim();
    }
    const openMatch = line.match(/opening\s*bal(?:ance)?[^0-9(-]*([-+(]?[\d,]+\.?\d*\)?)/i);
    if (openMatch && emptyMeta.openingBalance === null) {
      emptyMeta.openingBalance = parseBankAmount(openMatch[1]);
    }
    const closeMatch = line.match(/closing\s*bal(?:ance)?[^0-9(-]*([-+(]?[\d,]+\.?\d*\)?)/i);
    if (closeMatch && emptyMeta.closingBalance === null) {
      emptyMeta.closingBalance = parseBankAmount(closeMatch[1]);
    }
  }

  // Headerless fallback: assume Date, Description, Reference, Debit, Credit, Balance
  const startRow = headerIdx >= 0 ? headerIdx + 1 : 0;
  if (headerIdx < 0) {
    colMap = { date: 0, description: 1, reference: 2, debit: 3, credit: 4, amount: -1, drCr: -1, balance: 5 };
    warnings.push("No explicit header row found; parsed using positional column order (Date, Description, Ref, Debit, Credit, Balance).");
  }

  const rows: BrsStatementRow[] = [];
  let lastBalance: number | null = null;
  let firstRowBalance: number | null = null;

  for (let i = startRow; i < rawLines.length; i++) {
    const cells = splitDelimitedLine(rawLines[i], delimiter);
    if (cells.length < 2) continue;

    const rawDate = colMap.date >= 0 ? cells[colMap.date] || "" : "";
    const isoDate = parseBankDateToIso(rawDate);
    const description = colMap.description >= 0 ? (cells[colMap.description] || "").trim() : "";
    const reference = colMap.reference >= 0 ? (cells[colMap.reference] || "").trim() : "";
    const balanceRaw = colMap.balance >= 0 ? cells[colMap.balance] : "";
    const hasBalanceVal = balanceRaw !== undefined && String(balanceRaw).trim() !== "";
    const parsedBalance = hasBalanceVal ? parseBankAmount(balanceRaw) : null;

    const summaryKind = isSummaryOrBalanceLine(description) || isSummaryOrBalanceLine(rawDate);
    if (summaryKind === "opening") {
      if (parsedBalance !== null) emptyMeta.openingBalance = parsedBalance;
      else if (colMap.credit >= 0 || colMap.amount >= 0) {
        const candidate = parseBankAmount(cells[colMap.credit >= 0 ? colMap.credit : colMap.amount]);
        if (candidate !== 0) emptyMeta.openingBalance = candidate;
      }
      continue;
    }
    if (summaryKind === "closing") {
      if (parsedBalance !== null) emptyMeta.closingBalance = parsedBalance;
      continue;
    }
    if (summaryKind === "total") continue;

    if (!isoDate) continue;

    let debit = 0;
    let credit = 0;

    if (colMap.debit >= 0 || colMap.credit >= 0) {
      const rawDebit = colMap.debit >= 0 ? parseBankAmount(cells[colMap.debit]) : 0;
      const rawCredit = colMap.credit >= 0 ? parseBankAmount(cells[colMap.credit]) : 0;
      debit = Math.abs(rawDebit);
      credit = Math.abs(rawCredit);
    } else if (colMap.amount >= 0) {
      const rawAmtStr = String(cells[colMap.amount] || "").trim();
      const rawAmt = parseBankAmount(rawAmtStr);
      const drCrCell = colMap.drCr >= 0 ? String(cells[colMap.drCr] || "").trim().toLowerCase() : "";
      const isDebitFlag =
        /^dr|debit|withdraw|out|paid/i.test(drCrCell) || /\bDR\b/i.test(rawAmtStr) || rawAmt < 0;
      const isCreditFlag =
        /^cr|credit|deposit|in|rec/i.test(drCrCell) || /\bCR\b/i.test(rawAmtStr);

      if (isDebitFlag && !isCreditFlag) {
        debit = Math.abs(rawAmt);
      } else {
        credit = Math.abs(rawAmt);
      }
    }

    if (debit <= 0 && credit <= 0) continue;

    const direction: BrsDirection = credit >= debit ? "inflow" : "outflow";
    const amount = round2(direction === "inflow" ? credit : debit);
    const cleanDesc = description || reference || (direction === "inflow" ? "Bank Deposit" : "Bank Withdrawal");

    if (firstRowBalance === null && parsedBalance !== null) {
      firstRowBalance = parsedBalance;
      if (emptyMeta.openingBalance === null) {
        emptyMeta.openingBalance = round2(direction === "inflow" ? parsedBalance - amount : parsedBalance + amount);
      }
    }
    if (parsedBalance !== null) {
      lastBalance = parsedBalance;
    }

    rows.push({
      id: `bank_${i}_${rows.length + 1}`,
      date: isoDate,
      rawDate,
      description: cleanDesc,
      reference: reference.replace(/^["']|["']$/g, ""),
      debit: round2(debit),
      credit: round2(credit),
      direction,
      amount,
      balance: parsedBalance,
      currency: emptyMeta.currency,
      inferredCategory: inferBankOnlyCategory(cleanDesc, direction),
    });
  }

  if (emptyMeta.closingBalance === null && lastBalance !== null) {
    emptyMeta.closingBalance = lastBalance;
  }

  if (rows.length > 0) {
    const sortedDates = rows.map((r) => r.date).filter(Boolean).sort();
    emptyMeta.periodFrom = sortedDates[0] || "";
    emptyMeta.periodTo = sortedDates[sortedDates.length - 1] || "";
  }

  return { rows, metadata: emptyMeta };
}

/**
 * Deterministic fallback parser for digital PDF / plain text bank statements
 * (handles lines with Date + Description + Amount(s) + optional Running Balance).
 */
export function parseBankStatementPlainText(text: string): BrsParsedStatement {
  const warnings: string[] = [];
  const currency = detectCurrencyFromText(text);
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const rows: BrsStatementRow[] = [];
  let openingBalance: number | null = null;
  let closingBalance: number | null = null;
  let prevBalance: number | null = null;
  let bankName = "";
  let accountNo = "";

  const dateLineRegex =
    /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[\s/-]+[A-Za-z]{3,9}[\s/-]+\d{2,4})\s+(.+)$/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!bankName && /(bank of maldives|maldives islamic bank|hdfc bank|commercial bank|state bank|bml|mib)/i.test(line)) {
      bankName = line.slice(0, 80);
    }
    if (!accountNo) {
      const mAcct = line.match(/(?:account|a\/c|acc)\s*(?:no\.?|number|#)?\s*[:#-]?\s*([A-Z0-9-]{6,24})/i);
      if (mAcct) accountNo = mAcct[1].trim();
    }
    if (openingBalance === null && /opening\s*bal/i.test(line)) {
      const nums = line.match(/[-+]?[\d,]+\.\d{2}/g);
      if (nums && nums.length > 0) {
        openingBalance = parseBankAmount(nums[nums.length - 1]);
        prevBalance = openingBalance;
      }
      continue;
    }
    if (/closing\s*bal/i.test(line)) {
      const nums = line.match(/[-+]?[\d,]+\.\d{2}/g);
      if (nums && nums.length > 0) closingBalance = parseBankAmount(nums[nums.length - 1]);
      continue;
    }

    const dm = line.match(dateLineRegex);
    if (!dm) continue;

    const isoDate = parseBankDateToIso(dm[1]);
    if (!isoDate) continue;

    const rest = dm[2].trim();
    const moneyTokens = Array.from(rest.matchAll(/([-+]?\(?[\d,]+\.\d{2}\)?(?:\s*(?:CR|DR))?)/gi));
    if (moneyTokens.length === 0) continue;

    const firstNumIndex = moneyTokens[0].index ?? rest.length;
    const descPart = rest.slice(0, firstNumIndex).trim();
    if (isSummaryOrBalanceLine(descPart)) continue;

    const parsedVals = moneyTokens.map((t) => ({
      raw: t[0],
      val: parseBankAmount(t[0]),
      isCr: /\bCR\b/i.test(t[0]),
      isDr: /\bDR\b/i.test(t[0]),
    }));

    let debit = 0;
    let credit = 0;
    let balance: number | null = null;

    if (parsedVals.length >= 3) {
      // Typically: Debit, Credit, Balance
      debit = Math.abs(parsedVals[parsedVals.length - 3].val);
      credit = Math.abs(parsedVals[parsedVals.length - 2].val);
      balance = parsedVals[parsedVals.length - 1].val;
    } else if (parsedVals.length === 2) {
      // Typically: Amount, Balance — use balance delta or CR/DR/sign to determine direction
      const txnToken = parsedVals[0];
      balance = parsedVals[1].val;
      if (txnToken.isDr || txnToken.val < 0) {
        debit = Math.abs(txnToken.val);
      } else if (txnToken.isCr) {
        credit = Math.abs(txnToken.val);
      } else if (prevBalance !== null) {
        const delta = round2(balance - prevBalance);
        if (Math.abs(delta - Math.abs(txnToken.val)) <= 0.05) {
          credit = Math.abs(txnToken.val);
        } else if (Math.abs(delta + Math.abs(txnToken.val)) <= 0.05) {
          debit = Math.abs(txnToken.val);
        } else if (delta < 0) {
          debit = Math.abs(txnToken.val);
        } else {
          credit = Math.abs(txnToken.val);
        }
      } else if (/payment|withdrawal|debit|fee|charge|transfer out|cheque|chq|purchase/i.test(descPart)) {
        debit = Math.abs(txnToken.val);
      } else {
        credit = Math.abs(txnToken.val);
      }
    } else {
      const only = parsedVals[0];
      if (only.isDr || only.val < 0 || /payment|withdrawal|debit|fee|charge/i.test(descPart)) {
        debit = Math.abs(only.val);
      } else {
        credit = Math.abs(only.val);
      }
    }

    if (debit <= 0 && credit <= 0) continue;

    const direction: BrsDirection = credit >= debit ? "inflow" : "outflow";
    const amount = round2(direction === "inflow" ? credit : debit);
    if (balance !== null) {
      if (openingBalance === null && prevBalance === null) {
        openingBalance = round2(direction === "inflow" ? balance - amount : balance + amount);
      }
      prevBalance = balance;
      closingBalance = balance;
    }

    const refMatch = descPart.match(/\b((?:INV|BIL|VCH|PAY|REC|CNT|UCN|JRN|CHQ|TT|TXN|REF)[-#/]?[A-Z0-9-]{3,20})\b/i);
    rows.push({
      id: `pdf_${i}_${rows.length + 1}`,
      date: isoDate,
      rawDate: dm[1],
      description: descPart || (direction === "inflow" ? "Bank Credit" : "Bank Debit"),
      reference: refMatch ? refMatch[1] : "",
      debit: round2(debit),
      credit: round2(credit),
      direction,
      amount,
      balance,
      currency,
      inferredCategory: inferBankOnlyCategory(descPart, direction),
    });
  }

  const dates = rows.map((r) => r.date).filter(Boolean).sort();
  return {
    rows,
    metadata: {
      bankName,
      accountNo,
      currency,
      periodFrom: dates[0] || "",
      periodTo: dates[dates.length - 1] || "",
      openingBalance,
      closingBalance,
      extractionMethod: "pdf_text",
      warnings,
    },
  };
}

function isFinancialBookEntry(e: StockEntry): boolean {
  if (!e) return false;
  const sub = String(e.subType || "").toLowerCase();
  if (
    sub === "quotation" ||
    sub === "sales-quotation" ||
    sub === "purchase_order" ||
    sub === "purchase-order" ||
    sub === "delivery_note" ||
    sub === "sales-delivery" ||
    sub === "proforma" ||
    sub === "stock_transfer"
  ) {
    return false;
  }
  return true;
}

function isBankAccountName(name: string): boolean {
  const lower = (name || "").toLowerCase();
  return /bank|bml|mib|hdfc|sbi|icici|cbm|transfer|card|pos|usd\s*bank|current\s*a\/c|savings\s*a\/c/i.test(lower);
}

function matchesSelectedBankAccount(accountName: string, selectedBankAccount: string): boolean {
  if (!selectedBankAccount || selectedBankAccount === "all") return true;
  const sel = selectedBankAccount.toLowerCase().trim();
  const acc = (accountName || "").toLowerCase().trim();
  if (!acc) return true;
  if (acc === sel || acc.includes(sel) || sel.includes(acc)) return true;

  // Token overlap for e.g. "BML USD Bank A/C" vs "BML USD"
  const selTokens = sel.split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !["bank", "account", "ac", "the"].includes(t));
  const accTokens = new Set(acc.split(/[^a-z0-9]+/).filter((t) => t.length >= 2));
  if (selTokens.length > 0 && selTokens.every((t) => accTokens.has(t))) return true;
  return false;
}

/**
 * Extract all bank-touching transactions from ERP reports (Sales, Purchases, Vouchers)
 * aligned with ReportsPage Bank Ledger & Day Book logic.
 */
export function extractBookBankTransactions(params: {
  entries: StockEntry[];
  vouchers: Voucher[];
  bankAccount?: string;
  currency?: "MVR" | "USD";
  dateFrom?: string;
  dateTo?: string;
}): BrsBookTransaction[] {
  const { entries = [], vouchers = [], bankAccount = "all", currency = "MVR", dateFrom = "", dateTo = "" } = params;
  const txs: BrsBookTransaction[] = [];

  const inRange = (d: string) => {
    const iso = parseBankDateToIso(d) || d;
    if (!iso) return true;
    if (dateFrom && iso < dateFrom) return false;
    if (dateTo && iso > dateTo) return false;
    return true;
  };

  // 1. Sales & Purchase Bank / Card / Transfer settlements (MVR reports)
  if (currency === "MVR") {
    for (const e of entries) {
      if (!isFinancialBookEntry(e)) continue;
      const isoDate = parseBankDateToIso(e.date) || e.date || "";
      if (!inRange(isoDate)) continue;

      const normalizedPays = getNormalizedEntryPayments(e);
      const fallbackAmt = round2(
        Number(e.grandTotal || 0) ||
          Number(e.subTotal || 0) ||
          Number(e.quantity || 0) * Number(e.pricePerUnit || 0)
      );
      const pays =
        normalizedPays.length > 0
          ? normalizedPays
          : fallbackAmt > 0
          ? [{ method: String(e.paymentType || "cash").toLowerCase(), amount: fallbackAmt }]
          : [];
      const bankPays = pays.filter((p) => p.method === "card" || p.method === "transfer");
      if (bankPays.length === 0) continue;

      bankPays.forEach((p, idx) => {
        const amt = round2(p.amount);
        if (amt <= 0) return;

        const isSales = e.type === "out";
        const functionKey: BrsBookFunctionKey = isSales ? "sales_bank" : "purchase_bank";
        const methodLabel = p.method === "card" ? "Card" : "Bank Transfer";
        const ref = e.invoiceNo || e.id;
        const defaultBank = "Bank Account (POS / Transfer)";

        // Include entries in "all" or if user selected an MVR bank ledger
        if (bankAccount !== "all" && /\busd\b/i.test(bankAccount)) return;

        txs.push({
          id: `book_entry_${e.id}_${idx}`,
          sourceId: e.id,
          sourceType: "entry",
          functionKey,
          functionLabel: BRS_FUNCTION_LABELS[functionKey],
          date: isoDate,
          reference: ref,
          description: `${isSales ? "Sales" : "Purchase"} ${methodLabel} - ${e.partner || "Walk-in"} (${ref})`,
          party: e.partner || "",
          bankAccount: defaultBank,
          mode: p.method,
          direction: isSales ? "inflow" : "outflow",
          amount: amt,
          currency: "MVR",
        });
      });
    }
  }

  // 2. Accounting Vouchers touching Bank accounts
  for (const v of vouchers) {
    const isoDate = parseBankDateToIso(v.date) || v.date || "";
    if (!inRange(isoDate)) continue;

    const debitAcc = (v.debitAccount || "").trim();
    const creditAcc = (v.creditAccount || "").trim();
    const ref = v.referenceNo || v.voucherNo || v.id;

    if (v.type === "usd_contra") {
      const usdInfo = getVoucherUsdDisplayInfo(v);
      const amt = currency === "USD" ? round2(usdInfo.usdAmount) : round2(usdInfo.mvrAmount);
      if (amt <= 0) continue;

      const debitIsBank = isBankAccountName(debitAcc);
      const creditIsBank = isBankAccountName(creditAcc);

      if (debitIsBank && matchesSelectedBankAccount(debitAcc, bankAccount)) {
        txs.push({
          id: `book_vch_${v.id}_dr`,
          sourceId: v.id,
          sourceType: "voucher",
          functionKey: "usd_contra_voucher",
          functionLabel: BRS_FUNCTION_LABELS.usd_contra_voucher,
          date: isoDate,
          reference: ref,
          description: `USD Contra Deposit into ${debitAcc} from ${creditAcc}${v.narration ? ` — ${v.narration}` : ""}`,
          party: creditAcc,
          bankAccount: debitAcc,
          mode: v.mode || "bank",
          direction: "inflow",
          amount: amt,
          currency,
        });
      }
      if (creditIsBank && matchesSelectedBankAccount(creditAcc, bankAccount)) {
        txs.push({
          id: `book_vch_${v.id}_cr`,
          sourceId: v.id,
          sourceType: "voucher",
          functionKey: "usd_contra_voucher",
          functionLabel: BRS_FUNCTION_LABELS.usd_contra_voucher,
          date: isoDate,
          reference: ref,
          description: `USD Contra Transfer out of ${creditAcc} to ${debitAcc}${v.narration ? ` — ${v.narration}` : ""}`,
          party: debitAcc,
          bankAccount: creditAcc,
          mode: v.mode || "bank",
          direction: "outflow",
          amount: amt,
          currency,
        });
      }
      continue;
    }

    // Standard MVR vouchers (or USD if specifically marked USD)
    const vCurrency: "MVR" | "USD" = v.currency === "USD" || /\busd\b/i.test(`${debitAcc} ${creditAcc}`) ? "USD" : "MVR";
    if (vCurrency !== currency) continue;

    const amt = round2(vCurrency === "USD" && Number(v.usdAmount) > 0 ? Number(v.usdAmount) : Number(v.amount || 0));
    if (amt <= 0) continue;

    if (v.type === "receipt") {
      if (v.mode === "cash" && !isBankAccountName(debitAcc)) continue;
      if (!matchesSelectedBankAccount(debitAcc, bankAccount)) continue;
      txs.push({
        id: `book_vch_${v.id}`,
        sourceId: v.id,
        sourceType: "voucher",
        functionKey: "receipt_voucher",
        functionLabel: BRS_FUNCTION_LABELS.receipt_voucher,
        date: isoDate,
        reference: ref,
        description: `Receipt from ${creditAcc}${v.narration ? ` — ${v.narration}` : ""}`,
        party: creditAcc,
        bankAccount: debitAcc || "Bank Account",
        mode: v.mode || "bank",
        direction: "inflow",
        amount: amt,
        currency,
      });
    } else if (v.type === "payment") {
      if (v.mode === "cash" && !isBankAccountName(creditAcc)) continue;
      if (!matchesSelectedBankAccount(creditAcc, bankAccount)) continue;
      txs.push({
        id: `book_vch_${v.id}`,
        sourceId: v.id,
        sourceType: "voucher",
        functionKey: "payment_voucher",
        functionLabel: BRS_FUNCTION_LABELS.payment_voucher,
        date: isoDate,
        reference: ref,
        description: `Payment to ${debitAcc}${v.narration ? ` — ${v.narration}` : ""}`,
        party: debitAcc,
        bankAccount: creditAcc || "Bank Account",
        mode: v.mode || "bank",
        direction: "outflow",
        amount: amt,
        currency,
      });
    } else if (v.type === "contra") {
      const debitIsBank = isBankAccountName(debitAcc);
      const creditIsBank = isBankAccountName(creditAcc);
      if (debitIsBank && matchesSelectedBankAccount(debitAcc, bankAccount)) {
        txs.push({
          id: `book_vch_${v.id}_dr`,
          sourceId: v.id,
          sourceType: "voucher",
          functionKey: "contra_voucher",
          functionLabel: BRS_FUNCTION_LABELS.contra_voucher,
          date: isoDate,
          reference: ref,
          description: `Contra Deposit into ${debitAcc} from ${creditAcc}${v.narration ? ` — ${v.narration}` : ""}`,
          party: creditAcc,
          bankAccount: debitAcc,
          mode: v.mode || "bank",
          direction: "inflow",
          amount: amt,
          currency,
        });
      }
      if (creditIsBank && matchesSelectedBankAccount(creditAcc, bankAccount)) {
        txs.push({
          id: `book_vch_${v.id}_cr`,
          sourceId: v.id,
          sourceType: "voucher",
          functionKey: "contra_voucher",
          functionLabel: BRS_FUNCTION_LABELS.contra_voucher,
          date: isoDate,
          reference: ref,
          description: `Contra Withdrawal from ${creditAcc} to ${debitAcc}${v.narration ? ` — ${v.narration}` : ""}`,
          party: debitAcc,
          bankAccount: creditAcc,
          mode: v.mode || "bank",
          direction: "outflow",
          amount: amt,
          currency,
        });
      }
    } else if (v.type === "journal") {
      if (isBankAccountName(debitAcc) && matchesSelectedBankAccount(debitAcc, bankAccount)) {
        txs.push({
          id: `book_vch_${v.id}_dr`,
          sourceId: v.id,
          sourceType: "voucher",
          functionKey: "journal_voucher",
          functionLabel: BRS_FUNCTION_LABELS.journal_voucher,
          date: isoDate,
          reference: ref,
          description: `Journal (Dr Bank) vs ${creditAcc}${v.narration ? ` — ${v.narration}` : ""}`,
          party: creditAcc,
          bankAccount: debitAcc,
          mode: "journal",
          direction: "inflow",
          amount: amt,
          currency,
        });
      }
      if (isBankAccountName(creditAcc) && matchesSelectedBankAccount(creditAcc, bankAccount)) {
        txs.push({
          id: `book_vch_${v.id}_cr`,
          sourceId: v.id,
          sourceType: "voucher",
          functionKey: "journal_voucher",
          functionLabel: BRS_FUNCTION_LABELS.journal_voucher,
          date: isoDate,
          reference: ref,
          description: `Journal (Cr Bank) vs ${debitAcc}${v.narration ? ` — ${v.narration}` : ""}`,
          party: debitAcc,
          bankAccount: creditAcc,
          mode: "journal",
          direction: "outflow",
          amount: amt,
          currency,
        });
      }
    }
  }

  return txs.sort((a, b) => a.date.localeCompare(b.date) || a.reference.localeCompare(b.reference));
}

function dateDiffInDays(isoA: string, isoB: string): number {
  if (!isoA || !isoB) return 999;
  const a = Date.parse(`${isoA}T00:00:00Z`);
  const b = Date.parse(`${isoB}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999;
  return Math.round(Math.abs(a - b) / 86_400_000);
}

function normalizeRef(raw: string): string {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function extractRefTokens(text: string): string[] {
  const matches = String(text || "")
    .toUpperCase()
    .match(/[A-Z0-9]{4,}/g);
  return matches ? Array.from(new Set(matches)) : [];
}

function hasReferenceMatch(bankRow: BrsStatementRow, bookRow: BrsBookTransaction): boolean {
  const bRef = normalizeRef(bankRow.reference);
  const kRef = normalizeRef(bookRow.reference);
  if (bRef.length >= 4 && kRef.length >= 4 && (bRef === kRef || bRef.includes(kRef) || kRef.includes(bRef))) {
    return true;
  }
  const bankHaystack = normalizeRef(`${bankRow.reference} ${bankRow.description}`);
  if (kRef.length >= 4 && bankHaystack.includes(kRef)) return true;

  const bookHaystack = normalizeRef(`${bookRow.reference} ${bookRow.description}`);
  if (bRef.length >= 4 && bookHaystack.includes(bRef)) return true;

  // Check shared alphanumeric codes containing at least one digit (e.g. INV1042, CHQ8821)
  const bankCodes = extractRefTokens(`${bankRow.reference} ${bankRow.description}`).filter((t) => /\d/.test(t));
  const bookCodes = new Set(extractRefTokens(`${bookRow.reference} ${bookRow.description}`).filter((t) => /\d/.test(t)));
  return bankCodes.some((c) => c.length >= 5 && bookCodes.has(c));
}

const STOP_WORDS = new Set([
  "bank", "transfer", "payment", "receipt", "voucher", "sales", "purchase", "from", "into",
  "account", "cash", "card", "credit", "debit", "contra", "deposit", "withdrawal", "inv",
  "pvt", "ltd", "company", "store", "trading", "maldives", "male", "mvr", "usd", "the", "and",
]);

function countMeaningfulTokenOverlap(a: string, b: string): number {
  const tokA = new Set(
    String(a || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3 && !STOP_WORDS.has(t))
  );
  const tokB = String(b || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));

  let hits = 0;
  const seen = new Set<string>();
  for (const t of tokB) {
    if (tokA.has(t) && !seen.has(t)) {
      seen.add(t);
      hits++;
    }
  }
  return hits;
}

/**
 * Core Bank Reconciliation Statement (BRS) comparison engine.
 * Compares uploaded bank statement rows against ERP book report entries and produces:
 * - Exact & manual matches
 * - Amount mismatches with exact signed difference
 * - Items missing in our reports (present on bank statement only)
 * - Items missing in bank statement (present in our reports only)
 * - Function-wise tally breakdown + BRS reconciliation balance bridge
 */
export function reconcileBankStatement(params: {
  bankRows: BrsStatementRow[];
  bookRows: BrsBookTransaction[];
  currency?: "MVR" | "USD";
  dateToleranceDays?: number;
  amountTolerance?: number;
  manualLinks?: Array<{ bankId: string; bookId: string }>;
  statementOpeningBalance?: number | null;
  statementClosingBalance?: number | null;
  bookOpeningBalance?: number;
}): BrsReconciliationResult {
  const {
    bankRows = [],
    bookRows = [],
    currency = "MVR",
    dateToleranceDays = 3,
    amountTolerance = 0.01,
    manualLinks = [],
    statementOpeningBalance = null,
    statementClosingBalance = null,
    bookOpeningBalance = 0,
  } = params;

  const usedBankIds = new Set<string>();
  const usedBookIds = new Set<string>();
  const matched: BrsMatchedPair[] = [];
  const amountMismatches: BrsMismatchPair[] = [];

  const bankById = new Map(bankRows.map((r) => [r.id, r]));
  const bookById = new Map(bookRows.map((r) => [r.id, r]));

  // Pass 0: Apply user manual links first
  for (const link of manualLinks) {
    const bankRow = bankById.get(link.bankId);
    const bookRow = bookById.get(link.bookId);
    if (!bankRow || !bookRow || usedBankIds.has(bankRow.id) || usedBookIds.has(bookRow.id)) continue;

    usedBankIds.add(bankRow.id);
    usedBookIds.add(bookRow.id);

    const amtDiff = round2(bankRow.amount - bookRow.amount);
    const dDiff = dateDiffInDays(bankRow.date, bookRow.date);

    if (bankRow.direction === bookRow.direction && Math.abs(amtDiff) <= Math.max(0.01, amountTolerance)) {
      matched.push({
        id: `m_manual_${bankRow.id}_${bookRow.id}`,
        bankRow,
        bookRow,
        matchType: "manual",
        matchReason: "Manually matched",
        dateDiffDays: dDiff,
        confidence: 100,
      });
    } else {
      amountMismatches.push({
        id: `mm_manual_${bankRow.id}_${bookRow.id}`,
        bankRow,
        bookRow,
        bankAmount: bankRow.amount,
        bookAmount: bookRow.amount,
        difference: amtDiff,
        dateDiffDays: dDiff,
        reason:
          bankRow.direction !== bookRow.direction
            ? `Manually linked with opposite direction (Bank ${bankRow.direction} vs Book ${bookRow.direction})`
            : `Manually linked with amount variance of ${amtDiff >= 0 ? "+" : ""}${fmtAmount(amtDiff)}`,
      });
    }
  }

  // Pass 1: Exact amount + same direction candidates scored globally (greedy best-first 1-to-1)
  interface ExactCandidate {
    bankRow: BrsStatementRow;
    bookRow: BrsBookTransaction;
    score: number;
    dateDiff: number;
    reason: string;
  }
  const exactCandidates: ExactCandidate[] = [];

  for (const bankRow of bankRows) {
    if (usedBankIds.has(bankRow.id)) continue;
    for (const bookRow of bookRows) {
      if (usedBookIds.has(bookRow.id)) continue;
      if (bankRow.direction !== bookRow.direction) continue;

      const amtDiff = Math.abs(bankRow.amount - bookRow.amount);
      if (amtDiff > Math.max(0.01, amountTolerance)) continue;

      const dDiff = dateDiffInDays(bankRow.date, bookRow.date);
      const refHit = hasReferenceMatch(bankRow, bookRow);
      const tokenOverlap = countMeaningfulTokenOverlap(
        `${bankRow.description} ${bankRow.reference}`,
        `${bookRow.party} ${bookRow.description} ${bookRow.reference}`
      );

      // Allow wider date window (up to 14 days) if explicit reference matches (e.g. cheque cleared later)
      const allowedDays = refHit ? Math.max(dateToleranceDays, 14) : dateToleranceDays;
      if (dDiff > allowedDays) continue;

      let score = 50;
      const reasons: string[] = [];
      if (refHit) {
        score += 40;
        reasons.push("Ref match");
      }
      if (dDiff === 0) {
        score += 20;
        reasons.push("Same date");
      } else {
        score += Math.max(0, 15 - dDiff * 2);
        reasons.push(`Date ±${dDiff}d`);
      }
      if (tokenOverlap > 0) {
        score += Math.min(20, tokenOverlap * 8);
        reasons.push("Party/Narration match");
      }
      reasons.push(amtDiff <= 0.01 ? "Exact amount" : `Within tolerance (${fmtAmount(amtDiff)})`);

      exactCandidates.push({
        bankRow,
        bookRow,
        score,
        dateDiff: dDiff,
        reason: reasons.join(" + "),
      });
    }
  }

  exactCandidates.sort((a, b) => b.score - a.score || a.dateDiff - b.dateDiff);
  for (const cand of exactCandidates) {
    if (usedBankIds.has(cand.bankRow.id) || usedBookIds.has(cand.bookRow.id)) continue;
    usedBankIds.add(cand.bankRow.id);
    usedBookIds.add(cand.bookRow.id);
    matched.push({
      id: `m_${cand.bankRow.id}_${cand.bookRow.id}`,
      bankRow: cand.bankRow,
      bookRow: cand.bookRow,
      matchType: "exact",
      matchReason: cand.reason,
      dateDiffDays: cand.dateDiff,
      confidence: Math.min(100, cand.score),
    });
  }

  // Pass 2: Amount Mismatches — same direction + strong reference or party/date link, different amount
  interface MismatchCandidate {
    bankRow: BrsStatementRow;
    bookRow: BrsBookTransaction;
    score: number;
    dateDiff: number;
    reason: string;
  }
  const mismatchCandidates: MismatchCandidate[] = [];

  for (const bankRow of bankRows) {
    if (usedBankIds.has(bankRow.id)) continue;
    for (const bookRow of bookRows) {
      if (usedBookIds.has(bookRow.id)) continue;
      if (bankRow.direction !== bookRow.direction) continue;

      const dDiff = dateDiffInDays(bankRow.date, bookRow.date);
      const refHit = hasReferenceMatch(bankRow, bookRow);
      const tokenOverlap = countMeaningfulTokenOverlap(
        `${bankRow.description} ${bankRow.reference}`,
        `${bookRow.party} ${bookRow.description} ${bookRow.reference}`
      );
      const maxAmt = Math.max(bankRow.amount, bookRow.amount, 1);
      const pctDiff = Math.abs(bankRow.amount - bookRow.amount) / maxAmt;

      // Require genuine linkage so unrelated missing rows are NOT falsely paired as mismatches:
      // 1) Explicit reference match (within 14 days), OR
      // 2) Same/near date (<= dateToleranceDays) AND meaningful party/narration overlap, OR
      // 3) Exact same date (dDiff === 0) AND amounts within 15% (e.g. bank deducted fee or slight typo)
      const isValidLink =
        (refHit && dDiff <= Math.max(dateToleranceDays, 14)) ||
        (tokenOverlap >= 1 && dDiff <= dateToleranceDays) ||
        (dDiff === 0 && pctDiff <= 0.15);

      if (!isValidLink) continue;

      let score = 0;
      const parts: string[] = [];
      if (refHit) {
        score += 60;
        parts.push(`Reference "${bookRow.reference || bankRow.reference}" matched`);
      }
      if (tokenOverlap >= 1) {
        score += Math.min(30, tokenOverlap * 15);
        parts.push("Party/Narration matched");
      }
      if (dDiff === 0) {
        score += 20;
        parts.push("Same date");
      } else {
        score += Math.max(0, 12 - dDiff * 2);
        parts.push(`Date ±${dDiff}d`);
      }
      score += Math.round((1 - Math.min(1, pctDiff)) * 10);

      const diff = round2(bankRow.amount - bookRow.amount);
      parts.push(
        `Bank ${fmtAmount(bankRow.amount)} vs Report ${fmtAmount(bookRow.amount)} (Diff: ${diff >= 0 ? "+" : ""}${fmtAmount(diff)})`
      );

      mismatchCandidates.push({
        bankRow,
        bookRow,
        score,
        dateDiff: dDiff,
        reason: parts.join(" • "),
      });
    }
  }

  mismatchCandidates.sort((a, b) => b.score - a.score || a.dateDiff - b.dateDiff);
  for (const cand of mismatchCandidates) {
    if (usedBankIds.has(cand.bankRow.id) || usedBookIds.has(cand.bookRow.id)) continue;
    usedBankIds.add(cand.bankRow.id);
    usedBookIds.add(cand.bookRow.id);
    amountMismatches.push({
      id: `mm_${cand.bankRow.id}_${cand.bookRow.id}`,
      bankRow: cand.bankRow,
      bookRow: cand.bookRow,
      bankAmount: cand.bankRow.amount,
      bookAmount: cand.bookRow.amount,
      difference: round2(cand.bankRow.amount - cand.bookRow.amount),
      dateDiffDays: cand.dateDiff,
      reason: cand.reason,
    });
  }

  // Pass 3: Unmatched / Missing rows
  const missingInBooks = bankRows
    .filter((r) => !usedBankIds.has(r.id))
    .map((r) => ({
      ...r,
      inferredCategory: r.inferredCategory || inferBankOnlyCategory(r.description, r.direction),
    }));

  const missingInBank = bookRows.filter((r) => !usedBookIds.has(r.id));

  // Build Function-Wise Tally Summary
  const fnMap = new Map<string, BrsFunctionTallyRow>();

  const ensureBookFn = (key: BrsBookFunctionKey): BrsFunctionTallyRow => {
    let row = fnMap.get(key);
    if (!row) {
      const directionHint: "inflow" | "outflow" | "both" =
        key === "sales_bank" || key === "receipt_voucher"
          ? "inflow"
          : key === "purchase_bank" || key === "payment_voucher"
          ? "outflow"
          : "both";
      row = {
        functionKey: key,
        functionLabel: BRS_FUNCTION_LABELS[key],
        side: "book",
        directionHint,
        bookCount: 0,
        bookTotal: 0,
        bankMatchedCount: 0,
        bankMatchedTotal: 0,
        mismatchCount: 0,
        mismatchAmountDiff: 0,
        missingInBankCount: 0,
        missingInBankTotal: 0,
        missingInBooksCount: 0,
        missingInBooksTotal: 0,
        netDifference: 0,
        status: "tallied",
      };
      fnMap.set(key, row);
    }
    return row;
  };

  for (const m of matched) {
    const fn = ensureBookFn(m.bookRow.functionKey);
    fn.bookCount += 1;
    fn.bookTotal = round2(fn.bookTotal + m.bookRow.amount);
    fn.bankMatchedCount += 1;
    fn.bankMatchedTotal = round2(fn.bankMatchedTotal + m.bankRow.amount);
  }

  for (const mm of amountMismatches) {
    const fn = ensureBookFn(mm.bookRow.functionKey);
    fn.bookCount += 1;
    fn.bookTotal = round2(fn.bookTotal + mm.bookAmount);
    fn.bankMatchedCount += 1;
    fn.bankMatchedTotal = round2(fn.bankMatchedTotal + mm.bankAmount);
    fn.mismatchCount += 1;
    fn.mismatchAmountDiff = round2(fn.mismatchAmountDiff + mm.difference);
  }

  for (const b of missingInBank) {
    const fn = ensureBookFn(b.functionKey);
    fn.bookCount += 1;
    fn.bookTotal = round2(fn.bookTotal + b.amount);
    fn.missingInBankCount += 1;
    fn.missingInBankTotal = round2(fn.missingInBankTotal + b.amount);
  }

  // Bank-only (missing in our reports) categories
  for (const br of missingInBooks) {
    const cat = br.inferredCategory || inferBankOnlyCategory(br.description, br.direction);
    let row = fnMap.get(cat);
    if (!row) {
      row = {
        functionKey: cat,
        functionLabel: BRS_BANK_ONLY_LABELS[cat],
        side: "bank_only",
        directionHint: br.direction,
        bookCount: 0,
        bookTotal: 0,
        bankMatchedCount: 0,
        bankMatchedTotal: 0,
        mismatchCount: 0,
        mismatchAmountDiff: 0,
        missingInBankCount: 0,
        missingInBankTotal: 0,
        missingInBooksCount: 0,
        missingInBooksTotal: 0,
        netDifference: 0,
        status: "missing_in_books",
      };
      fnMap.set(cat, row);
    }
    row.missingInBooksCount += 1;
    row.missingInBooksTotal = round2(row.missingInBooksTotal + br.amount);
    row.bankMatchedTotal = round2(row.bankMatchedTotal + br.amount);
  }

  const functionSummary: BrsFunctionTallyRow[] = Array.from(fnMap.values()).map((r) => {
    const netDifference = round2(r.bankMatchedTotal - r.bookTotal);
    let status: BrsFunctionTallyRow["status"] = "tallied";
    if (r.side === "bank_only") {
      status = "missing_in_books";
    } else if (r.mismatchCount > 0) {
      status = "mismatch";
    } else if (r.missingInBankCount > 0) {
      status = "missing_in_bank";
    } else if (Math.abs(netDifference) > 0.01) {
      status = "mismatch";
    }
    return { ...r, netDifference, status };
  });

  // Compute global totals and BRS reconciliation bridge
  const bankTotalInflow = round2(bankRows.filter((r) => r.direction === "inflow").reduce((s, r) => s + r.amount, 0));
  const bankTotalOutflow = round2(bankRows.filter((r) => r.direction === "outflow").reduce((s, r) => s + r.amount, 0));
  const bankNetMovement = round2(bankTotalInflow - bankTotalOutflow);

  const bookTotalInflow = round2(bookRows.filter((r) => r.direction === "inflow").reduce((s, r) => s + r.amount, 0));
  const bookTotalOutflow = round2(bookRows.filter((r) => r.direction === "outflow").reduce((s, r) => s + r.amount, 0));
  const bookNetMovement = round2(bookTotalInflow - bookTotalOutflow);

  const netMovementDifference = round2(bankNetMovement - bookNetMovement);

  const missingInBooksInflow = round2(
    missingInBooks.filter((r) => r.direction === "inflow").reduce((s, r) => s + r.amount, 0)
  );
  const missingInBooksOutflow = round2(
    missingInBooks.filter((r) => r.direction === "outflow").reduce((s, r) => s + r.amount, 0)
  );
  const missingInBankInflow = round2(
    missingInBank.filter((r) => r.direction === "inflow").reduce((s, r) => s + r.amount, 0)
  );
  const missingInBankOutflow = round2(
    missingInBank.filter((r) => r.direction === "outflow").reduce((s, r) => s + r.amount, 0)
  );

  // Net signed effect of amount mismatches on Bank Net - Book Net:
  // For inflows: +(bank - book); for outflows: -(bank - book)
  const totalAmountMismatchVariance = round2(
    amountMismatches.reduce(
      (s, mm) => s + (mm.bankRow.direction === "inflow" ? mm.difference : -mm.difference),
      0
    )
  );

  const effectiveBookOpening = round2(
    bookOpeningBalance !== 0 ? bookOpeningBalance : statementOpeningBalance ?? 0
  );
  const bookClosingBalance = round2(effectiveBookOpening + bookNetMovement);
  const reconciledBankBalanceFromBooks = round2(
    bookClosingBalance +
      missingInBooksInflow -
      missingInBooksOutflow -
      missingInBankInflow +
      missingInBankOutflow +
      totalAmountMismatchVariance
  );

  const closingBalanceVariance =
    statementClosingBalance !== null
      ? round2(statementClosingBalance - bookClosingBalance)
      : null;

  const totalItems = matched.length + amountMismatches.length + missingInBooks.length + missingInBank.length;
  const matchRatePct = totalItems > 0 ? round2((matched.length / totalItems) * 100) : 100;

  const isTallied =
    bankRows.length > 0 &&
    amountMismatches.length === 0 &&
    missingInBooks.length === 0 &&
    missingInBank.length === 0 &&
    Math.abs(netMovementDifference) <= 0.01;

  return {
    matched,
    amountMismatches,
    missingInBooks,
    missingInBank,
    functionSummary,
    summary: {
      currency,
      bankRowCount: bankRows.length,
      bookRowCount: bookRows.length,
      matchedCount: matched.length,
      mismatchCount: amountMismatches.length,
      missingInBooksCount: missingInBooks.length,
      missingInBankCount: missingInBank.length,
      bankTotalInflow,
      bankTotalOutflow,
      bankNetMovement,
      bookTotalInflow,
      bookTotalOutflow,
      bookNetMovement,
      netMovementDifference,
      totalAmountMismatchVariance,
      missingInBooksInflow,
      missingInBooksOutflow,
      missingInBankInflow,
      missingInBankOutflow,
      statementOpeningBalance,
      statementClosingBalance,
      bookOpeningBalance: effectiveBookOpening,
      bookClosingBalance,
      reconciledBankBalanceFromBooks,
      closingBalanceVariance,
      matchRatePct,
      isTallied,
    },
  };
}

export function generateSampleBrsCsv(): string {
  return [
    "Date,Description,Reference,Debit,Credit,Balance",
    "01/12/2026,Opening Balance,,,,50000.00",
    "02/12/2026,POS Sales Settlement - Customer Transfer,INV-1001,,12500.00,62500.00",
    "03/12/2026,Supplier Payment - Spice Traders,PAY-2026-0001,8400.00,,54100.00",
    "05/12/2026,Customer Bank Receipt,REC-2026-0004,,6200.00,60300.00",
    "06/12/2026,Monthly Bank Service Charge,BML-CHG-12,150.00,,60150.00",
  ].join("\n");
}
