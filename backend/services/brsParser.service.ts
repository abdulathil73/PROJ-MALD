import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import { extractTextFromPdfBuffer } from "./invoiceReader/pdfExtractor.service.js";
import { runTesseractOcr } from "./invoiceReader/ocr.service.js";

dotenv.config();

export type BrsDirection = "inflow" | "outflow";

export type BrsBankOnlyCategory =
  | "bank_charges"
  | "bank_interest"
  | "bank_pos_settlement"
  | "bank_unrecorded_deposit"
  | "bank_unrecorded_withdrawal";

export interface ParsedBrsRow {
  id: string;
  date: string; // YYYY-MM-DD
  rawDate?: string;
  description: string;
  reference: string;
  debit: number;
  credit: number;
  direction: BrsDirection;
  amount: number;
  balance: number | null;
  currency: "MVR" | "USD";
  inferredCategory: BrsBankOnlyCategory;
}

export interface ParsedBrsStatement {
  rows: ParsedBrsRow[];
  metadata: {
    bankName: string;
    accountNo: string;
    currency: "MVR" | "USD";
    periodFrom: string;
    periodTo: string;
    openingBalance: number | null;
    closingBalance: number | null;
    extractionMethod: "csv" | "pdf_text" | "pdf_ai" | "image_ai" | "ocr" | "manual";
    warnings: string[];
  };
}

const GEMINI_TIMEOUT_MS = 45_000;
const MAX_INLINE_RAW_BYTES = 13 * 1024 * 1024;
const unavailableModels = new Set<string>();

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

export function parseStatementDateToIso(raw: unknown): string {
  const s = String(raw || "").trim().replace(/^["']|["']$/g, "");
  if (!s) return "";
  const datePart = s.split(/[T\s]+/)[0].trim();

  let m = datePart.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (isValidYmd(y, mo, d)) return toIsoYmd(y, mo, d);
  }

  m = datePart.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    const first = Number(m[1]), second = Number(m[2]);
    let year = Number(m[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (isValidYmd(year, second, first)) return toIsoYmd(year, second, first);
    if (isValidYmd(year, first, second)) return toIsoYmd(year, first, second);
  }

  m = s.match(/^(\d{1,2})[\s/-]+([A-Za-z]{3,9})[\s,/-]+(\d{2,4})/);
  if (m) {
    const day = Number(m[1]);
    const month = MONTH_MAP[m[2].toLowerCase()];
    let year = Number(m[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (month && isValidYmd(year, month, day)) return toIsoYmd(year, month, day);
  }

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

export function parseStatementAmount(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? round2(raw) : 0;
  let s = String(raw ?? "").trim();
  if (!s || s === "-" || s === "--" || /^nil$/i.test(s) || /^n\/a$/i.test(s)) return 0;

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/\b(?:DR|CR)\b$/i, "").trim();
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

function inferBankCategory(description: string, direction: BrsDirection): BrsBankOnlyCategory {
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

function detectCurrency(text: string): "MVR" | "USD" {
  const upper = (text || "").toUpperCase();
  const usdHits = (upper.match(/\bUSD\b|\$|\bUS\s*DOLLAR/g) || []).length;
  const mvrHits = (upper.match(/\bMVR\b|\bMRF\b|\bRUFIYAA\b/g) || []).length;
  if (usdHits > 0 && mvrHits === 0) return "USD";
  if (usdHits > mvrHits * 2 && usdHits >= 2) return "USD";
  return "MVR";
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
  let bestDelim = ",";
  let bestScore = -1;
  for (const d of [",", "\t", ";", "|"]) {
    const score = sample
      .map((l) => splitDelimitedLine(l, d).length)
      .filter((c) => c >= 3)
      .reduce((s, c) => s + c, 0);
    if (score > bestScore) {
      bestScore = score;
      bestDelim = d;
    }
  }
  return bestDelim;
}

function isSummaryLine(text: string): "opening" | "closing" | "total" | null {
  const lower = (text || "").toLowerCase().trim();
  if (!lower) return null;
  if (/^(opening|brought\s+forward|b\/f|bal\s+b\/f|beginning)\s*(bal|balance)?\b/.test(lower)) return "opening";
  if (/^(closing|carried\s+forward|c\/f|ending|final)\s*(bal|balance)?\b/.test(lower)) return "closing";
  if (/^(total|grand\s+total|sub\s*total|summary)\b/.test(lower)) return "total";
  return null;
}

export function parseCsvStatement(csvText: string): ParsedBrsStatement {
  const warnings: string[] = [];
  const rawLines = String(csvText || "")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const currency = detectCurrency(csvText);
  const metadata: ParsedBrsStatement["metadata"] = {
    bankName: "",
    accountNo: "",
    currency,
    periodFrom: "",
    periodTo: "",
    openingBalance: null,
    closingBalance: null,
    extractionMethod: "csv",
    warnings,
  };

  if (rawLines.length === 0) {
    warnings.push("Uploaded CSV statement is empty.");
    return { rows: [], metadata };
  }

  const delimiter = detectDelimiter(rawLines);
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
    const findCol = (patterns: RegExp[], exclude: number[] = []) =>
      cells.findIndex((c, idx) => !exclude.includes(idx) && patterns.some((p) => p.test(c)));

    const dateIdx = findCol([/^(txn|trans|transaction|value|posting|entry)?\s*date$/i, /\bdate\b/i]);
    const descIdx = findCol([/description|narration|particulars|details|remarks|memo|payee/i], [dateIdx]);
    const refIdx = findCol([/ref|reference|cheque|chq|utr|txn\s*id|tran\s*id|doc\s*no|voucher|trace/i], [dateIdx, descIdx]);
    const debitIdx = findCol([/debit|withdrawal|withdraw|dr\b|paid\s*out|money\s*out/i], [dateIdx, descIdx, refIdx]);
    const creditIdx = findCol([/credit|deposit|cr\b|paid\s*in|money\s*in/i], [dateIdx, descIdx, refIdx, debitIdx]);
    const amountIdx = findCol([/^amount$|txn\s*amount|transaction\s*amount|net\s*amount|value/i], [dateIdx, descIdx, refIdx, debitIdx, creditIdx]);
    const drCrIdx = findCol([/^dr\/cr$|^cr\/dr$|^type$|^dc$|^indicator$|^txn\s*type$/i], [dateIdx, descIdx, refIdx, debitIdx, creditIdx, amountIdx]);
    const balIdx = findCol([/balance|running\s*bal|closing\s*bal|bal\b/i], [dateIdx, descIdx, refIdx, debitIdx, creditIdx, amountIdx, drCrIdx]);

    if (dateIdx >= 0 && (debitIdx >= 0 || creditIdx >= 0 || amountIdx >= 0)) {
      headerIdx = i;
      colMap = { date: dateIdx, description: descIdx, reference: refIdx, debit: debitIdx, credit: creditIdx, amount: amountIdx, drCr: drCrIdx, balance: balIdx };
      break;
    }
  }

  const preambleEnd = headerIdx >= 0 ? headerIdx : Math.min(rawLines.length, 6);
  for (let i = 0; i < preambleEnd; i++) {
    const line = rawLines[i];
    if (!metadata.bankName && /(bank|bml|mib|hdfc|sbi|islamic|commercial|maldives)/i.test(line)) {
      metadata.bankName = line.replace(/[,;\t|]+/g, " ").trim().slice(0, 80);
    }
    const acctMatch = line.match(/(?:account|a\/c|acc)\s*(?:no\.?|number|#|:)?\s*[:,-]?\s*([A-Z0-9-]{6,24})/i);
    if (acctMatch && !metadata.accountNo) metadata.accountNo = acctMatch[1].trim();
    const openMatch = line.match(/opening\s*bal(?:ance)?[^0-9(-]*([-+(]?[\d,]+\.?\d*\)?)/i);
    if (openMatch && metadata.openingBalance === null) metadata.openingBalance = parseStatementAmount(openMatch[1]);
    const closeMatch = line.match(/closing\s*bal(?:ance)?[^0-9(-]*([-+(]?[\d,]+\.?\d*\)?)/i);
    if (closeMatch && metadata.closingBalance === null) metadata.closingBalance = parseStatementAmount(closeMatch[1]);
  }

  const startRow = headerIdx >= 0 ? headerIdx + 1 : 0;
  if (headerIdx < 0) {
    colMap = { date: 0, description: 1, reference: 2, debit: 3, credit: 4, amount: -1, drCr: -1, balance: 5 };
    warnings.push("No header row matched; used positional order (Date, Description, Ref, Debit, Credit, Balance).");
  }

  const rows: ParsedBrsRow[] = [];
  let firstRowBalance: number | null = null;
  let lastBalance: number | null = null;

  for (let i = startRow; i < rawLines.length; i++) {
    const cells = splitDelimitedLine(rawLines[i], delimiter);
    if (cells.length < 2) continue;

    const rawDate = colMap.date >= 0 ? cells[colMap.date] || "" : "";
    const isoDate = parseStatementDateToIso(rawDate);
    const description = colMap.description >= 0 ? (cells[colMap.description] || "").trim() : "";
    const reference = colMap.reference >= 0 ? (cells[colMap.reference] || "").trim() : "";
    const balRaw = colMap.balance >= 0 ? cells[colMap.balance] : "";
    const parsedBal = balRaw !== undefined && String(balRaw).trim() !== "" ? parseStatementAmount(balRaw) : null;

    const sumKind = isSummaryLine(description) || isSummaryLine(rawDate);
    if (sumKind === "opening") {
      if (parsedBal !== null) metadata.openingBalance = parsedBal;
      continue;
    }
    if (sumKind === "closing") {
      if (parsedBal !== null) metadata.closingBalance = parsedBal;
      continue;
    }
    if (sumKind === "total" || !isoDate) continue;

    let debit = 0;
    let credit = 0;
    if (colMap.debit >= 0 || colMap.credit >= 0) {
      debit = Math.abs(colMap.debit >= 0 ? parseStatementAmount(cells[colMap.debit]) : 0);
      credit = Math.abs(colMap.credit >= 0 ? parseStatementAmount(cells[colMap.credit]) : 0);
    } else if (colMap.amount >= 0) {
      const rawAmtStr = String(cells[colMap.amount] || "").trim();
      const rawAmt = parseStatementAmount(rawAmtStr);
      const drCrCell = colMap.drCr >= 0 ? String(cells[colMap.drCr] || "").trim().toLowerCase() : "";
      const isDebit = /^dr|debit|withdraw|out|paid/i.test(drCrCell) || /\bDR\b/i.test(rawAmtStr) || rawAmt < 0;
      const isCredit = /^cr|credit|deposit|in|rec/i.test(drCrCell) || /\bCR\b/i.test(rawAmtStr);
      if (isDebit && !isCredit) debit = Math.abs(rawAmt);
      else credit = Math.abs(rawAmt);
    }

    if (debit <= 0 && credit <= 0) continue;

    const direction: BrsDirection = credit >= debit ? "inflow" : "outflow";
    const amount = round2(direction === "inflow" ? credit : debit);
    const cleanDesc = description || reference || (direction === "inflow" ? "Bank Deposit" : "Bank Withdrawal");

    if (firstRowBalance === null && parsedBal !== null) {
      firstRowBalance = parsedBal;
      if (metadata.openingBalance === null) {
        metadata.openingBalance = round2(direction === "inflow" ? parsedBal - amount : parsedBal + amount);
      }
    }
    if (parsedBal !== null) lastBalance = parsedBal;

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
      balance: parsedBal,
      currency,
      inferredCategory: inferBankCategory(cleanDesc, direction),
    });
  }

  if (metadata.closingBalance === null && lastBalance !== null) {
    metadata.closingBalance = lastBalance;
  }
  const dates = rows.map((r) => r.date).filter(Boolean).sort();
  metadata.periodFrom = dates[0] || "";
  metadata.periodTo = dates[dates.length - 1] || "";

  return { rows, metadata };
}

export function parsePlainTextStatement(text: string): ParsedBrsStatement {
  const warnings: string[] = [];
  const currency = detectCurrency(text);
  const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows: ParsedBrsRow[] = [];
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
      if (nums?.length) {
        openingBalance = parseStatementAmount(nums[nums.length - 1]);
        prevBalance = openingBalance;
      }
      continue;
    }
    if (/closing\s*bal/i.test(line)) {
      const nums = line.match(/[-+]?[\d,]+\.\d{2}/g);
      if (nums?.length) closingBalance = parseStatementAmount(nums[nums.length - 1]);
      continue;
    }

    const dm = line.match(dateLineRegex);
    if (!dm) continue;
    const isoDate = parseStatementDateToIso(dm[1]);
    if (!isoDate) continue;

    const rest = dm[2].trim();
    const moneyTokens = Array.from(rest.matchAll(/([-+]?\(?[\d,]+\.\d{2}\)?(?:\s*(?:CR|DR))?)/gi));
    if (moneyTokens.length === 0) continue;

    const firstNumIdx = moneyTokens[0].index ?? rest.length;
    const descPart = rest.slice(0, firstNumIdx).trim();
    if (isSummaryLine(descPart)) continue;

    const parsedVals = moneyTokens.map((t) => ({
      val: parseStatementAmount(t[0]),
      isCr: /\bCR\b/i.test(t[0]),
      isDr: /\bDR\b/i.test(t[0]),
    }));

    let debit = 0;
    let credit = 0;
    let balance: number | null = null;

    if (parsedVals.length >= 3) {
      debit = Math.abs(parsedVals[parsedVals.length - 3].val);
      credit = Math.abs(parsedVals[parsedVals.length - 2].val);
      balance = parsedVals[parsedVals.length - 1].val;
    } else if (parsedVals.length === 2) {
      const txn = parsedVals[0];
      balance = parsedVals[1].val;
      if (txn.isDr || txn.val < 0) debit = Math.abs(txn.val);
      else if (txn.isCr) credit = Math.abs(txn.val);
      else if (prevBalance !== null) {
        const delta = round2(balance - prevBalance);
        if (Math.abs(delta - Math.abs(txn.val)) <= 0.05) credit = Math.abs(txn.val);
        else if (Math.abs(delta + Math.abs(txn.val)) <= 0.05) debit = Math.abs(txn.val);
        else if (delta < 0) debit = Math.abs(txn.val);
        else credit = Math.abs(txn.val);
      } else if (/payment|withdrawal|debit|fee|charge|cheque|chq|purchase/i.test(descPart)) {
        debit = Math.abs(txn.val);
      } else {
        credit = Math.abs(txn.val);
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
      id: `txt_${i}_${rows.length + 1}`,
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
      inferredCategory: inferBankCategory(descPart, direction),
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

const BRS_GEMINI_PROMPT = `You are a high-precision Bank Statement Extraction Engine for an accounting BRS (Bank Reconciliation Statement) module.
Extract EVERY transaction row across ALL pages of the provided bank statement (BML, MIB, HDFC, SBI, Commercial Bank, or any international bank statement).

CRITICAL RULES:
1. Extract EVERY single transaction line verbatim. Do NOT summarize, merge, or invent rows.
2. Skip Opening Balance / Closing Balance / Carried Forward / Page Total rows from the transactions array — instead put them into openingBalance and closingBalance fields.
3. Bank statement convention:
   - "debit" = money going OUT of the bank account (Withdrawal / Dr / Paid Out / Charges).
   - "credit" = money coming INTO the bank account (Deposit / Cr / Paid In / Received).
   Always return positive numbers for debit and credit (and 0 for the unused side).
4. Format all dates as YYYY-MM-DD (note: dates like 05/12/2026 are DD/MM/YYYY unless clearly US MM/DD/YYYY).
5. Return ONLY valid JSON (no markdown fences):
{
  "bankName": "string or empty",
  "accountNo": "string or empty",
  "currency": "MVR or USD",
  "openingBalance": number or null,
  "closingBalance": number or null,
  "transactions": [
    {
      "date": "YYYY-MM-DD",
      "description": "string",
      "reference": "string",
      "debit": number,
      "credit": number,
      "balance": number or null
    }
  ]
}`;

async function extractStatementWithGemini(params: {
  fileName: string;
  extractedText?: string;
  inlineMedia?: { mimeType: string; dataBuffer: Buffer };
}): Promise<ParsedBrsStatement | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  if (params.inlineMedia && params.inlineMedia.dataBuffer.length > MAX_INLINE_RAW_BYTES) {
    return null;
  }

  const genAI = new GoogleGenAI({ apiKey });
  const allModels = [
    process.env.GEMINI_MODEL?.trim(),
    "gemini-3.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-flash-latest",
    "gemini-2.5-flash",
  ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);
  const candidateModels = allModels.filter((m) => !unavailableModels.has(m));
  const modelsToTry = candidateModels.length > 0 ? candidateModels : allModels;

  const parts: any[] = [{ text: `${BRS_GEMINI_PROMPT}\n\nFile Name: "${params.fileName}"` }];
  if (params.extractedText?.trim()) {
    parts.push({ text: `BANK STATEMENT TEXT:\n"""\n${params.extractedText.slice(0, 75_000)}\n"""` });
  }
  if (params.inlineMedia && params.inlineMedia.dataBuffer.length > 0) {
    parts.push({
      inlineData: {
        mimeType: params.inlineMedia.mimeType,
        data: params.inlineMedia.dataBuffer.toString("base64"),
      },
    });
  }

  for (const modelName of modelsToTry) {
    try {
      const response = await Promise.race([
        genAI.models.generateContent({
          model: modelName,
          contents: [{ role: "user", parts }],
          config: {
            responseMimeType: "application/json",
            temperature: 0.05,
          },
        }),
        new Promise<never>((_resolve, reject) =>
          setTimeout(() => reject(new Error("Gemini BRS extraction timed out")), GEMINI_TIMEOUT_MS)
        ),
      ]);
      const rawText = (response.text || "").trim();
      const cleaned = rawText.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(cleaned);
      const rawTxns = Array.isArray(parsed?.transactions) ? parsed.transactions : [];

      const currency: "MVR" | "USD" = String(parsed?.currency || "").toUpperCase() === "USD" ? "USD" : "MVR";
      const rows: ParsedBrsRow[] = [];

      rawTxns.forEach((t: any, idx: number) => {
        const isoDate = parseStatementDateToIso(t?.date);
        if (!isoDate) return;
        const debit = Math.abs(parseStatementAmount(t?.debit));
        const credit = Math.abs(parseStatementAmount(t?.credit));
        if (debit <= 0 && credit <= 0) return;

        const direction: BrsDirection = credit >= debit ? "inflow" : "outflow";
        const amount = round2(direction === "inflow" ? credit : debit);
        const description = String(t?.description || "").trim() || (direction === "inflow" ? "Bank Deposit" : "Bank Withdrawal");
        const reference = String(t?.reference || "").trim();
        const balance = t?.balance !== null && t?.balance !== undefined && t?.balance !== "" ? parseStatementAmount(t.balance) : null;

        rows.push({
          id: `ai_${idx + 1}`,
          date: isoDate,
          rawDate: String(t?.date || ""),
          description,
          reference,
          debit: round2(debit),
          credit: round2(credit),
          direction,
          amount,
          balance,
          currency,
          inferredCategory: inferBankCategory(description, direction),
        });
      });

      const dates = rows.map((r) => r.date).filter(Boolean).sort();
      const openingBalance =
        parsed?.openingBalance !== null && parsed?.openingBalance !== undefined && parsed?.openingBalance !== ""
          ? parseStatementAmount(parsed.openingBalance)
          : null;
      const closingBalance =
        parsed?.closingBalance !== null && parsed?.closingBalance !== undefined && parsed?.closingBalance !== ""
          ? parseStatementAmount(parsed.closingBalance)
          : rows.length > 0 && rows[rows.length - 1].balance !== null
          ? rows[rows.length - 1].balance
          : null;

      return {
        rows,
        metadata: {
          bankName: String(parsed?.bankName || "").trim(),
          accountNo: String(parsed?.accountNo || "").trim(),
          currency,
          periodFrom: dates[0] || "",
          periodTo: dates[dates.length - 1] || "",
          openingBalance,
          closingBalance,
          extractionMethod: params.inlineMedia?.mimeType?.startsWith("image/") ? "image_ai" : "pdf_ai",
          warnings: [],
        },
      };
    } catch (err: any) {
      const msg = String(err?.message || err || "");
      const status = Number(err?.status || err?.statusCode || 0);
      if (status === 404 || /404 Not Found|no longer available/i.test(msg)) {
        unavailableModels.add(modelName);
      }
      console.warn(`[BRS Parser] Gemini model ${modelName} failed: ${msg}`);
    }
  }
  return null;
}

/**
 * Parse an uploaded bank statement file (CSV, TSV, TXT, PDF, JPG, PNG, WEBP)
 * into normalized transaction rows and statement metadata.
 */
export async function parseUploadedBankStatement(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
}): Promise<ParsedBrsStatement> {
  const { buffer, fileName, mimeType } = params;
  const lowerName = (fileName || "").toLowerCase();
  const lowerMime = (mimeType || "").toLowerCase();

  // 1. CSV / TSV / TXT files
  if (
    lowerName.endsWith(".csv") ||
    lowerName.endsWith(".tsv") ||
    lowerName.endsWith(".txt") ||
    lowerMime.includes("csv") ||
    lowerMime.includes("tab-separated") ||
    lowerMime.startsWith("text/")
  ) {
    const text = buffer.toString("utf8");
    const csvParsed = parseCsvStatement(text);
    if (csvParsed.rows.length > 0) return csvParsed;
    const plainFallback = parsePlainTextStatement(text);
    if (plainFallback.rows.length > 0) {
      plainFallback.metadata.warnings.push("Parsed as plain-text statement lines.");
      return plainFallback;
    }
    return csvParsed;
  }

  // 2. PDF files (digital or scanned)
  const isPdf = lowerName.endsWith(".pdf") || lowerMime.includes("pdf") || buffer.slice(0, 4).toString("ascii") === "%PDF";
  if (isPdf) {
    let extractedText = "";
    let isScanned = false;
    try {
      const pdfRes = await extractTextFromPdfBuffer(buffer);
      extractedText = pdfRes.combinedText;
      isScanned = pdfRes.isScanned;
    } catch (err: any) {
      isScanned = true;
      console.warn(`[BRS Parser] pdfjs text extraction fallback to multimodal AI: ${err?.message || err}`);
    }

    // Try Gemini AI extraction first for highest accuracy across varied bank PDF table formats
    const aiResult = await extractStatementWithGemini({
      fileName,
      extractedText: isScanned ? undefined : extractedText,
      inlineMedia: isScanned || !extractedText ? { mimeType: "application/pdf", dataBuffer: buffer } : undefined,
    });
    if (aiResult && aiResult.rows.length > 0) {
      return aiResult;
    }

    // Deterministic fallback for digital PDFs when Gemini is unavailable
    if (extractedText) {
      const plainParsed = parsePlainTextStatement(extractedText);
      if (plainParsed.rows.length > 0) {
        plainParsed.metadata.warnings.push("Extracted directly from PDF text layout. Please verify columns before saving.");
        return plainParsed;
      }
    }

    return {
      rows: [],
      metadata: {
        bankName: "",
        accountNo: "",
        currency: detectCurrency(extractedText),
        periodFrom: "",
        periodTo: "",
        openingBalance: null,
        closingBalance: null,
        extractionMethod: "pdf_text",
        warnings: [
          "Could not extract transaction rows from this PDF. Try exporting the bank statement as CSV from online banking or ensure the PDF is readable.",
        ],
      },
    };
  }

  // 3. Images (JPG / PNG / WEBP)
  const isImage =
    /\.(png|jpe?g|webp)$/i.test(lowerName) ||
    lowerMime.startsWith("image/");
  if (isImage) {
    const mime =
      lowerName.endsWith(".png") || lowerMime.includes("png")
        ? "image/png"
        : lowerName.endsWith(".webp") || lowerMime.includes("webp")
        ? "image/webp"
        : "image/jpeg";

    const aiResult = await extractStatementWithGemini({
      fileName,
      inlineMedia: { mimeType: mime, dataBuffer: buffer },
    });
    if (aiResult && aiResult.rows.length > 0) {
      return aiResult;
    }

    // Fallback to Tesseract OCR + plain text parser
    try {
      const ocr = await runTesseractOcr([buffer]);
      if (ocr.text) {
        const plainParsed = parsePlainTextStatement(ocr.text);
        plainParsed.metadata.extractionMethod = "ocr";
        if (plainParsed.rows.length > 0) {
          plainParsed.metadata.warnings.push("Extracted via OCR fallback. Please review amounts and dates.");
          return plainParsed;
        }
      }
    } catch (err: any) {
      console.warn(`[BRS Parser] OCR fallback failed: ${err?.message || err}`);
    }

    return {
      rows: [],
      metadata: {
        bankName: "",
        accountNo: "",
        currency: "MVR",
        periodFrom: "",
        periodTo: "",
        openingBalance: null,
        closingBalance: null,
        extractionMethod: "ocr",
        warnings: ["Could not read transactions from this image. Please upload a clearer image, PDF, or CSV bank statement."],
      },
    };
  }

  throw new Error("Unsupported bank statement format. Please upload a CSV, TSV, TXT, PDF, JPG, or PNG file.");
}
