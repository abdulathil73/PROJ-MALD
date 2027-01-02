import { useEffect, useState } from "react";
import type { StockEntry, Voucher } from "../types";
import {
  FIXED_CASH_IN_DRAWER,
  calculateDayEndSheet,
  normalizeDayEndPayload,
  type SavedDayEndReport,
} from "./dayEndUtils";

export interface MasterLedgerRecord {
  id: string;
  code?: string;
  name: string;
  group?: string;
  groupName?: string;
  openingBalance?: number;
  description?: string;
  partyType?: "customer" | "supplier";
  partyId?: string;
  partyName?: string;
}

export type ConnectedLedgerRole =
  | "sales_cash"
  | "bml_mvr"
  | "petty_cash"
  | "cash_in_drawer"
  | "shortage_excess_cash"
  | "gst_payable"
  | "sundry_debtor"
  | "sundry_creditor"
  | "generic";

export function normalizeLedgerKey(value: string | undefined | null): string {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export interface MasterGroupRecord {
  id: string;
  code?: string;
  name: string;
  type?: string;
  description?: string;
  nature?: string;
}

export const MASTER_LEDGERS_UPDATED_EVENT = "rjgoc-master-ledgers-updated";
const ALL_COMPANY_IDS = ["city_sales", "fb_evening", "fb_fihara", "annlee"];

export function notifyMasterLedgersUpdated(companyId?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(MASTER_LEDGERS_UPDATED_EVENT, { detail: { companyId } }));
}

function normalizeLedger(raw: any): MasterLedgerRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name || "").trim();
  if (!name) return null;
  const group = String(raw.group ?? raw.groupName ?? raw.group_name ?? "").trim();
  const partyType =
    raw.partyType === "customer" || raw.partyType === "supplier"
      ? raw.partyType
      : undefined;
  return {
    id: String(raw.id || name),
    code: String(raw.code || "").trim(),
    name,
    group,
    groupName: group,
    openingBalance: Number(raw.openingBalance ?? raw.opening_balance ?? 0) || 0,
    description: String(raw.description || "").trim(),
    ...(partyType ? { partyType } : {}),
    ...(raw.partyId ? { partyId: String(raw.partyId).trim() } : {}),
    ...(raw.partyName ? { partyName: String(raw.partyName).trim() } : {}),
  };
}

function normalizeGroup(raw: any): MasterGroupRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name || "").trim();
  if (!name) return null;
  return {
    id: String(raw.id || name),
    code: String(raw.code || "").trim(),
    name,
    type: String(raw.type || "Asset").trim(),
    description: String(raw.description || "").trim(),
    nature: String(raw.nature || "").trim(),
  };
}

export function readStoredMasterLedgers(companyId?: string): MasterLedgerRecord[] {
  if (typeof localStorage === "undefined") return [];
  const cId = companyId || localStorage.getItem("active_company_id") || "city_sales";
  const seen = new Set<string>();
  const result: MasterLedgerRecord[] = [];

  const collectFromKey = (key: string) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        const norm = normalizeLedger(item);
        if (!norm) continue;
        const k = norm.name.toLowerCase();
        if (!seen.has(k)) {
          seen.add(k);
          result.push(norm);
        }
      }
    } catch {
      // Ignore malformed cache
    }
  };

  if (cId === "all") {
    ALL_COMPANY_IDS.forEach((id) => collectFromKey(`company_${id}_master_ledgers`));
  } else {
    collectFromKey(`company_${cId}_master_ledgers`);
  }
  return result;
}

export function readStoredMasterGroups(companyId?: string): MasterGroupRecord[] {
  if (typeof localStorage === "undefined") return [];
  const cId = companyId || localStorage.getItem("active_company_id") || "city_sales";
  const seen = new Set<string>();
  const result: MasterGroupRecord[] = [];

  const collectFromKey = (key: string) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        const norm = normalizeGroup(item);
        if (!norm) continue;
        const k = norm.name.toLowerCase();
        if (!seen.has(k)) {
          seen.add(k);
          result.push(norm);
        }
      }
    } catch {
      // Ignore malformed cache
    }
  };

  if (cId === "all") {
    ALL_COMPANY_IDS.forEach((id) => collectFromKey(`company_${id}_master_groups`));
  } else {
    collectFromKey(`company_${cId}_master_groups`);
  }
  return result;
}

export function isBankLedgerRecord(ledger: Pick<MasterLedgerRecord, "name" | "group" | "groupName">): boolean {
  const hay = `${ledger.name || ""} ${ledger.group || ""} ${ledger.groupName || ""}`.toLowerCase();
  return /\b(bank|bml|mib|hdfc|sbi|cbm|icici|current\s*a\/c|savings\s*a\/c|usd\s*bank|mvr\s*bank)\b/i.test(hay);
}

export function isCashLedgerRecord(ledger: Pick<MasterLedgerRecord, "name" | "group" | "groupName">): boolean {
  const hay = `${ledger.name || ""} ${ledger.group || ""} ${ledger.groupName || ""}`.toLowerCase();
  return /\b(cash|petty|till|cash\s*in\s*hand|cash\s*box)\b/i.test(hay);
}

export function isBankOrCashLedgerRecord(ledger: Pick<MasterLedgerRecord, "name" | "group" | "groupName">): boolean {
  return isBankLedgerRecord(ledger) || isCashLedgerRecord(ledger);
}

export function classifyMasterLedgers(ledgers: MasterLedgerRecord[]): {
  allNames: string[];
  bankAndCashNames: string[];
  bankOnlyNames: string[];
  cashOnlyNames: string[];
  nonBankCashNames: string[];
} {
  const allNames: string[] = [];
  const bankAndCashNames: string[] = [];
  const bankOnlyNames: string[] = [];
  const cashOnlyNames: string[] = [];
  const nonBankCashNames: string[] = [];
  const seen = new Set<string>();

  for (const l of ledgers || []) {
    const name = String(l?.name || "").trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    allNames.push(name);
    const isBank = isBankLedgerRecord(l);
    const isCash = isCashLedgerRecord(l);
    if (isBank) bankOnlyNames.push(name);
    if (isCash) cashOnlyNames.push(name);
    if (isBank || isCash) {
      bankAndCashNames.push(name);
    } else {
      nonBankCashNames.push(name);
    }
  }

  return {
    allNames,
    bankAndCashNames,
    bankOnlyNames,
    cashOnlyNames,
    nonBankCashNames,
  };
}

export function resolveConnectedLedgerRole(
  ledger: Pick<MasterLedgerRecord, "name" | "group" | "groupName" | "partyType"> | null | undefined,
  groups: MasterGroupRecord[] = []
): ConnectedLedgerRole {
  if (!ledger || !ledger.name) return "generic";
  const nameKey = normalizeLedgerKey(ledger.name);
  const groupKey = normalizeLedgerKey(ledger.group || ledger.groupName);

  if (nameKey === "sales cash") return "sales_cash";
  if (nameKey === "bank of maldives mvr" || nameKey === "bml mvr") return "bml_mvr";
  if (nameKey === "petty cash") return "petty_cash";
  if (nameKey === "cash in drawer") return "cash_in_drawer";
  if (nameKey === "shortage excess cash" || nameKey === "shortage and excess cash") {
    return "shortage_excess_cash";
  }
  if (nameKey === "gst payable") return "gst_payable";

  if (ledger.partyType === "customer" || groupKey === "sundry debtors") {
    return "sundry_debtor";
  }
  if (ledger.partyType === "supplier" || groupKey === "sundry creditors") {
    return "sundry_creditor";
  }

  // Fallback check via group metadata if renamed slightly
  const matchedGroup = groups.find((g) => normalizeLedgerKey(g.name) === groupKey);
  if (matchedGroup) {
    const mgKey = normalizeLedgerKey(matchedGroup.name);
    if (mgKey === "sundry debtors") return "sundry_debtor";
    if (mgKey === "sundry creditors") return "sundry_creditor";
  }
  return "generic";
}

export function getConnectedLedgerBadge(
  ledger: Pick<MasterLedgerRecord, "name" | "group" | "groupName" | "partyType"> | null | undefined,
  groups: MasterGroupRecord[] = []
): string | null {
  const role = resolveConnectedLedgerRole(ledger, groups);
  switch (role) {
    case "sales_cash":
      return "Auto-connected: Cash Sales & Cash Collections";
    case "bml_mvr":
      return "Auto-connected: Transfer Sales & Card Sales";
    case "petty_cash":
      return "Auto-connected: Cash Purchases & Expenses";
    case "cash_in_drawer":
      return `Auto-connected: Fixed Cash Float (MVR ${FIXED_CASH_IN_DRAWER.toLocaleString("en-US")})`;
    case "shortage_excess_cash":
      return "Auto-connected: Day End Cash Shortage & Excess";
    case "gst_payable":
      return "Auto-connected: Sales Output GST & Purchase Input GST";
    case "sundry_debtor":
      return "Auto-connected: Customer Account (Sundry Debtors)";
    case "sundry_creditor":
      return "Auto-connected: Supplier Account (Sundry Creditors)";
    default:
      return null;
  }
}

export function findConnectedLedger(
  ledgers: MasterLedgerRecord[],
  role: Exclude<ConnectedLedgerRole, "generic" | "sundry_debtor" | "sundry_creditor">,
  groups: MasterGroupRecord[] = []
): MasterLedgerRecord | null {
  return (ledgers || []).find((l) => resolveConnectedLedgerRole(l, groups) === role) || null;
}

export function getPreferredConnectedLedgerName(
  companyId: string | undefined,
  role: Exclude<ConnectedLedgerRole, "generic" | "sundry_debtor" | "sundry_creditor">
): string {
  const ledgers = readStoredMasterLedgers(companyId);
  const found = findConnectedLedger(ledgers, role);
  if (found) return found.name;
  if (role === "bml_mvr") return getFirstCreatedLedgerName(companyId, "bank");
  if (role === "sales_cash" || role === "petty_cash" || role === "cash_in_drawer" || role === "shortage_excess_cash") {
    return getFirstCreatedLedgerName(companyId, "cash");
  }
  return getFirstCreatedLedgerName(companyId, "any");
}

export function getFirstCreatedLedgerName(companyId?: string, kind: "bank" | "cash" | "bank_or_cash" | "any" = "bank_or_cash"): string {
  const ledgers = readStoredMasterLedgers(companyId);
  const { allNames, bankOnlyNames, cashOnlyNames, bankAndCashNames } = classifyMasterLedgers(ledgers);
  if (kind === "bank") {
    const bml = findConnectedLedger(ledgers, "bml_mvr");
    return bml?.name || bankOnlyNames[0] || bankAndCashNames[0] || "";
  }
  if (kind === "cash") {
    const salesCash = findConnectedLedger(ledgers, "sales_cash");
    return salesCash?.name || cashOnlyNames[0] || bankAndCashNames[0] || "";
  }
  if (kind === "bank_or_cash") return bankAndCashNames[0] || "";
  return allNames[0] || "";
}

export function getLedgerBalanceType(
  ledger: Pick<MasterLedgerRecord, "name" | "group" | "groupName" | "partyType"> | null | undefined,
  groups: MasterGroupRecord[] = []
): "Dr" | "Cr" {
  if (!ledger) return "Dr";
  const role = resolveConnectedLedgerRole(ledger, groups);
  if (
    role === "sales_cash" ||
    role === "bml_mvr" ||
    role === "petty_cash" ||
    role === "cash_in_drawer" ||
    role === "shortage_excess_cash" ||
    role === "sundry_debtor"
  ) {
    return "Dr";
  }
  if (role === "gst_payable" || role === "sundry_creditor") {
    return "Cr";
  }

  const groupName = String(ledger.group || ledger.groupName || "").trim();
  // Walk parent group chain so nested sub-groups (e.g. SHIPMENT PAYABLE -> PAYABLE -> Liability)
  // inherit their ancestor's Dr/Cr classification cleanly.
  const visitedGroups = new Set<string>();
  let curGroupKey = groupName.toLowerCase();
  let explicitGroupType = "";
  let depth = 0;
  while (curGroupKey && !visitedGroups.has(curGroupKey) && depth < 8) {
    visitedGroups.add(curGroupKey);
    depth += 1;
    const matchedGroup = groups.find((g) => g.name.toLowerCase() === curGroupKey);
    if (!matchedGroup) break;
    const stepText = `${matchedGroup.type || ""} ${matchedGroup.nature || ""}`.trim();
    explicitGroupType = `${explicitGroupType} ${stepText}`.trim().toLowerCase();
    const nextParent = String(matchedGroup.type || "").trim().toLowerCase();
    if (nextParent && groups.some((g) => g.name.toLowerCase() === nextParent)) {
      curGroupKey = nextParent;
    } else {
      break;
    }
  }
  if (/(asset|expense)/i.test(explicitGroupType)) {
    return "Dr";
  }
  if (/(liability|liabilities|equity|capital|income|revenue)/i.test(explicitGroupType)) {
    return "Cr";
  }

  const typeText = `${groupName} ${explicitGroupType} ${ledger.name || ""}`.toLowerCase();
  if (/(liability|liabilities|equity|capital|income|revenue|creditor|payable|sales)/i.test(typeText)) {
    return "Cr";
  }
  return "Dr";
}

function isFinancialEntryLocal(e: StockEntry): boolean {
  if (!e) return false;
  const sub = String(e.subType || "").toLowerCase().trim();
  if (
    [
      "quotation",
      "sales-quotation",
      "purchase_order",
      "purchase-order",
      "grn",
      "purchase-grn",
      "purchase_grn",
      "delivery_note",
      "sales-delivery",
      "proforma",
      "stock_transfer",
      "logistics",
      "physical_stock",
      "physical_adjustment",
      "costing_inward",
    ].includes(sub)
  ) {
    return false;
  }
  const invUpper = String(e.invoiceNo || "").trim().toUpperCase();
  if (!sub && /^(QTN|PO-|GRN-|DLN-|LOG-|ST-|PHY-|COST-)/.test(invUpper)) {
    return false;
  }
  return true;
}

function isCreditNoteEntry(e: StockEntry): boolean {
  const sub = String(e.subType || "").toLowerCase().trim();
  const invUpper = String(e.invoiceNo || "").trim().toUpperCase();
  return sub === "credit_note" || sub === "sales_return" || /^(CN-|CRN-)/.test(invUpper);
}

function isDebitNoteEntry(e: StockEntry): boolean {
  const sub = String(e.subType || "").toLowerCase().trim();
  const invUpper = String(e.invoiceNo || "").trim().toUpperCase();
  return sub === "debit_note" || sub === "purchase_return" || /^DRN-/.test(invUpper);
}

function roundMoney2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function extractEntryGrandTotal(e: StockEntry): number {
  const gt = Number(e.grandTotal);
  if (Number.isFinite(gt) && gt > 0) return roundMoney2(gt);
  const st = Number(e.subTotal);
  if (Number.isFinite(st) && st > 0) return roundMoney2(st);
  if (Array.isArray(e.items) && e.items.length > 0) {
    const sum = e.items.reduce(
      (s, it) => s + Number(it?.grandTotal || it?.subTotal || (Number(it?.quantity || 0) * Number(it?.pricePerUnit || 0))),
      0
    );
    return roundMoney2(sum);
  }
  return roundMoney2((Number(e.quantity) || 0) * (Number(e.pricePerUnit) || 0));
}

function extractEntryGstAmount(e: StockEntry): number {
  if (Array.isArray(e.items) && e.items.length > 0) {
    let itemGst = 0;
    let hasItemTax = false;
    for (const it of e.items) {
      const sub = Number(it?.subTotal || (Number(it?.quantity || 0) * Number(it?.pricePerUnit || 0))) || 0;
      const grand = Number(it?.grandTotal || 0);
      if (grand > sub + 0.001) {
        itemGst += grand - sub;
        hasItemTax = true;
      } else if (Number(it?.gstPercent || 0) > 0 && sub > 0) {
        itemGst += sub * (Number(it.gstPercent) / 100);
        hasItemTax = true;
      }
    }
    if (hasItemTax) return roundMoney2(itemGst);
  }
  const sub = Number(e.subTotal || 0);
  const grand = Number(e.grandTotal || 0);
  if (grand > sub + 0.001 && sub > 0) {
    return roundMoney2(grand - sub);
  }
  return 0;
}

function extractEntryPaymentBreakdown(e: StockEntry, totalAmt: number): {
  cash: number;
  transfer: number;
  card: number;
  credit: number;
} {
  let cash = 0;
  let transfer = 0;
  let card = 0;
  let credit = 0;

  if (Array.isArray(e.payments) && e.payments.length > 0) {
    let sumValid = 0;
    for (const p of e.payments) {
      const amt = Number(p?.amount || 0);
      if (!Number.isFinite(amt) || amt <= 0) continue;
      sumValid += amt;
      const m = String(p?.method || "cash").toLowerCase().trim();
      if (m === "credit") credit += amt;
      else if (m === "card") card += amt;
      else if (m === "transfer" || m === "bank" || m === "online") transfer += amt;
      else cash += amt;
    }
    if (sumValid > 0) {
      return {
        cash: roundMoney2(cash),
        transfer: roundMoney2(transfer),
        card: roundMoney2(card),
        credit: roundMoney2(credit),
      };
    }
  }

  const pType = String(e.paymentType || "cash").toLowerCase().trim();
  if (pType === "credit") credit = totalAmt;
  else if (pType === "card") card = totalAmt;
  else if (pType === "transfer" || pType === "bank" || pType === "online") transfer = totalAmt;
  else cash = totalAmt;

  return {
    cash: roundMoney2(cash),
    transfer: roundMoney2(transfer),
    card: roundMoney2(card),
    credit: roundMoney2(credit),
  };
}

function getLedgerPartyMatchKey(ledger: MasterLedgerRecord): string {
  if (ledger.partyName && ledger.partyName.trim()) {
    return ledger.partyName.trim().toLowerCase();
  }
  return ledger.name
    .replace(/\s*\((supplier|customer)\)\s*$/i, "")
    .trim()
    .toLowerCase();
}

export interface MasterLedgerTx {
  date: string;
  ref: string;
  type: string;
  dr: number;
  cr: number;
  balance: number;
  currency?: string;
  usdDr?: number;
  usdCr?: number;
  usdBalance?: number;
  exchangeRate?: number;
  narration?: string;
}

/**
 * Computes running statement transactions strictly for a ledger created in Master Data,
 * incorporating all connected ERP features:
 * - Cash sales -> SALES CASH
 * - Customers -> Ledgers under SUNDRY DEBTORS
 * - Suppliers -> Ledgers under SUNDRY CREDITORS
 * - Transfer sale & Card sale -> BANK OF MALDIVES MVR (BANK OF MALDIVES-MVR)
 * - Purchases & Expenses -> PETTY CASH
 * - Fixed Cash 9000 -> CASH IN DRAWER
 * - Shortage & Excess Cash -> SHORTAGE/EXCESS CASH
 * - GST -> GST PAYABLE
 */
export function computeMasterLedgerStatement(params: {
  ledger: MasterLedgerRecord | null | undefined;
  groups: MasterGroupRecord[];
  entries: StockEntry[];
  vouchers: Voucher[];
  dayEndReports?: SavedDayEndReport[];
}): {
  initialBalance: number;
  balanceType: "Dr" | "Cr";
  finalTxs: MasterLedgerTx[];
  totalDr: number;
  totalCr: number;
  closingBalance: number;
  hasUsdTransactions: boolean;
  totalUsdDr: number;
  totalUsdCr: number;
  closingUsdBalance: number;
} {
  const { ledger, groups = [], entries = [], vouchers = [], dayEndReports = [] } = params;
  if (!ledger || !ledger.name) {
    return {
      initialBalance: 0,
      balanceType: "Dr",
      finalTxs: [],
      totalDr: 0,
      totalCr: 0,
      closingBalance: 0,
      hasUsdTransactions: false,
      totalUsdDr: 0,
      totalUsdCr: 0,
      closingUsdBalance: 0,
    };
  }

  const initialBalance = Number(ledger.openingBalance || 0) || 0;
  const balanceType = getLedgerBalanceType(ledger, groups);
  const role = resolveConnectedLedgerRole(ledger, groups);
  const targetLower = ledger.name.toLowerCase().trim();
  const targetKey = normalizeLedgerKey(ledger.name);
  const partyMatchLower = getLedgerPartyMatchKey(ledger);
  const txs: MasterLedgerTx[] = [];

  const matchesVoucherAccount = (accountName: string, side: "dr" | "cr", voucherType: string): boolean => {
    const rawLower = String(accountName || "").toLowerCase().trim();
    if (!rawLower) return false;
    if (rawLower === targetLower) return true;
    const rawKey = normalizeLedgerKey(rawLower);
    if (rawKey && rawKey === targetKey) return true;
    // Handle suffixed dual-role party ledger names (e.g. "F&B EVENING STORE PVT LTD (Supplier)")
    if (partyMatchLower && partyMatchLower !== targetLower && rawLower === partyMatchLower) {
      if (role === "sundry_debtor") {
        return voucherType === "receipt" || (voucherType === "journal" && side === "dr");
      }
      if (role === "sundry_creditor") {
        return voucherType === "payment" || (voucherType === "journal" && side === "cr");
      }
    }
    return false;
  };

  // 1. Match vouchers where this created ledger appears as Debit or Credit account
  for (const v of vouchers || []) {
    const amt = roundMoney2(Number(v?.amount || 0));
    if (!amt) continue;
    const ref = v.voucherNo || v.id;
    const vType = String(v.type || "").toLowerCase();
    const isUsdVoucher =
      v.type === "usd_contra" ||
      String(v.currency || "").trim().toUpperCase() === "USD" ||
      Number(v.usdAmount) > 0;
    const exRate = Number(v.exchangeRate) > 0 ? Number(v.exchangeRate) : 15.42;
    const usdAmt = isUsdVoucher
      ? roundMoney2(Number(v.usdAmount) > 0 ? Number(v.usdAmount) : amt / exRate)
      : 0;
    const vSource = String((v as any).source || "").trim();

    if (matchesVoucherAccount(v.debitAccount, "dr", vType)) {
      const label =
        v.type === "usd_contra"
          ? `USD Contra (Dr) — ${v.creditAccount}`
          : v.type === "contra"
          ? `Contra (Dr) — ${v.creditAccount}`
          : v.type === "receipt"
          ? `Receipt — ${v.creditAccount}`
          : v.type === "payment"
          ? `Payment — ${v.creditAccount}`
          : vSource === "costing_expense_mvr"
          ? `Costing Expense (MVR) — ${v.creditAccount}`
          : vSource === "costing_invoice_usd"
          ? `Costing Invoice (USD) — ${v.creditAccount}`
          : `Journal (Dr) — ${v.creditAccount}`;
      txs.push({
        date: v.date || "",
        ref,
        type: label,
        dr: amt,
        cr: 0,
        balance: 0,
        ...(isUsdVoucher ? { currency: "USD", usdDr: usdAmt, exchangeRate: exRate } : {}),
        ...(v.narration ? { narration: v.narration } : {}),
      });
    }
    if (matchesVoucherAccount(v.creditAccount, "cr", vType)) {
      const label =
        v.type === "usd_contra"
          ? `USD Contra (Cr) — ${v.debitAccount}`
          : v.type === "contra"
          ? `Contra (Cr) — ${v.debitAccount}`
          : v.type === "receipt"
          ? `Receipt — ${v.debitAccount}`
          : v.type === "payment"
          ? `Payment — ${v.debitAccount}`
          : vSource === "costing_invoice_usd"
          ? `Costing Invoice (USD) — ${v.debitAccount}`
          : vSource === "costing_expense_mvr"
          ? `Costing Expense Payable (MVR) — ${v.debitAccount}`
          : `Journal (Cr) — ${v.debitAccount}`;
      txs.push({
        date: v.date || "",
        ref,
        type: label,
        dr: 0,
        cr: amt,
        balance: 0,
        ...(isUsdVoucher ? { currency: "USD", usdCr: usdAmt, exchangeRate: exRate } : {}),
        ...(v.narration ? { narration: v.narration } : {}),
      });
    }
  }

  // 2. Match financial stock entries (Sales, Purchases, Credit/Debit Notes, GST) according to connected ledger role
  const isGenericSalesRevenueLedger =
    role === "generic" && /\bsales\b/i.test(targetLower) && !/\bpurchase\b/i.test(targetLower) && !/\bcash\b/i.test(targetLower);
  const isGenericPurchaseExpenseLedger =
    role === "generic" && /\bpurchase\b/i.test(targetLower) && !/\bsales\b/i.test(targetLower);

  for (const e of entries || []) {
    if (!isFinancialEntryLocal(e)) continue;
    const amt = extractEntryGrandTotal(e);
    if (!amt) continue;

    const ref = e.invoiceNo || e.id;
    const partnerRaw = String(e.partner || "").trim();
    const partnerLower = partnerRaw.toLowerCase();
    const creditNote = isCreditNoteEntry(e);
    const debitNote = isDebitNoteEntry(e);
    const pay = extractEntryPaymentBreakdown(e, amt);
    const gstAmt = extractEntryGstAmount(e);

    if (role === "sales_cash") {
      if (e.type === "out" && !creditNote && !debitNote) {
        if (pay.cash > 0) {
          txs.push({
            date: e.date || "",
            ref,
            type: `Cash Sale — ${partnerRaw || "Walk-in Customer"}`,
            dr: pay.cash,
            cr: 0,
            balance: 0,
          });
        }
      } else if (creditNote && pay.cash > 0) {
        txs.push({
          date: e.date || "",
          ref,
          type: `Cash Sales Return (Credit Note) — ${partnerRaw || "Customer"}`,
          dr: 0,
          cr: pay.cash,
          balance: 0,
        });
      }
      continue;
    }

    if (role === "bml_mvr") {
      if (e.type === "out" && !creditNote && !debitNote) {
        if (pay.transfer > 0) {
          txs.push({
            date: e.date || "",
            ref,
            type: `Transfer Sale — ${partnerRaw || "Customer"}`,
            dr: pay.transfer,
            cr: 0,
            balance: 0,
          });
        }
        if (pay.card > 0) {
          txs.push({
            date: e.date || "",
            ref,
            type: `Card Sale — ${partnerRaw || "Customer"}`,
            dr: pay.card,
            cr: 0,
            balance: 0,
          });
        }
      } else if (creditNote) {
        const bankRefund = roundMoney2(pay.transfer + pay.card);
        if (bankRefund > 0) {
          txs.push({
            date: e.date || "",
            ref,
            type: `Bank/Card Sales Return — ${partnerRaw || "Customer"}`,
            dr: 0,
            cr: bankRefund,
            balance: 0,
          });
        }
      } else if (e.type === "in" && !creditNote && !debitNote) {
        const bankPurchase = roundMoney2(pay.transfer + pay.card);
        if (bankPurchase > 0) {
          txs.push({
            date: e.date || "",
            ref,
            type: `Bank/Card Purchase — ${partnerRaw || "Supplier"}`,
            dr: 0,
            cr: bankPurchase,
            balance: 0,
          });
        }
      }
      continue;
    }

    if (role === "petty_cash") {
      if (e.type === "in" && !creditNote && !debitNote) {
        if (pay.cash > 0) {
          txs.push({
            date: e.date || "",
            ref,
            type: `Cash Purchase — ${partnerRaw || "Supplier"}`,
            dr: 0,
            cr: pay.cash,
            balance: 0,
          });
        }
      } else if (debitNote && pay.cash > 0) {
        txs.push({
          date: e.date || "",
          ref,
          type: `Cash Purchase Return (Debit Note) — ${partnerRaw || "Supplier"}`,
          dr: pay.cash,
          cr: 0,
          balance: 0,
        });
      }
      continue;
    }

    if (role === "gst_payable") {
      if (gstAmt <= 0) continue;
      if (e.type === "out" && !creditNote && !debitNote) {
        txs.push({
          date: e.date || "",
          ref,
          type: `Output GST (Sales) — ${partnerRaw || "Customer"}`,
          dr: 0,
          cr: gstAmt,
          balance: 0,
        });
      } else if (creditNote) {
        txs.push({
          date: e.date || "",
          ref,
          type: `Output GST Reversal (Credit Note) — ${partnerRaw || "Customer"}`,
          dr: gstAmt,
          cr: 0,
          balance: 0,
        });
      } else if (e.type === "in" && !creditNote && !debitNote) {
        txs.push({
          date: e.date || "",
          ref,
          type: `Input GST Credit (Purchase) — ${partnerRaw || "Supplier"}`,
          dr: gstAmt,
          cr: 0,
          balance: 0,
        });
      } else if (debitNote) {
        txs.push({
          date: e.date || "",
          ref,
          type: `Input GST Reversal (Debit Note) — ${partnerRaw || "Supplier"}`,
          dr: 0,
          cr: gstAmt,
          balance: 0,
        });
      }
      continue;
    }

    if (role === "sundry_debtor") {
      if (!partnerLower || partnerLower !== partyMatchLower) continue;
      if (creditNote) {
        txs.push({
          date: e.date || "",
          ref,
          type: "Sales Credit Note (Return)",
          dr: 0,
          cr: amt,
          balance: 0,
        });
      } else if (e.type === "out" && !debitNote) {
        if (pay.credit > 0) {
          txs.push({
            date: e.date || "",
            ref,
            type: "Credit Sale Invoice",
            dr: pay.credit,
            cr: 0,
            balance: 0,
          });
        }
        const paidNow = roundMoney2(pay.cash + pay.transfer + pay.card);
        if (paidNow > 0) {
          const modes: string[] = [];
          if (pay.cash > 0) modes.push("Cash");
          if (pay.transfer > 0) modes.push("Transfer");
          if (pay.card > 0) modes.push("Card");
          txs.push({
            date: e.date || "",
            ref,
            type: `Sales Invoice (${modes.join(" + ")})`,
            dr: paidNow,
            cr: 0,
            balance: 0,
          });
          txs.push({
            date: e.date || "",
            ref,
            type: `Payment Settled (${modes.join(" + ")})`,
            dr: 0,
            cr: paidNow,
            balance: 0,
          });
        }
      }
      continue;
    }

    if (role === "sundry_creditor") {
      if (!partnerLower || partnerLower !== partyMatchLower) continue;
      if (debitNote) {
        txs.push({
          date: e.date || "",
          ref,
          type: "Purchase Debit Note (Return)",
          dr: amt,
          cr: 0,
          balance: 0,
        });
      } else if (e.type === "in" && !creditNote) {
        if (pay.credit > 0) {
          txs.push({
            date: e.date || "",
            ref,
            type: "Credit Purchase Bill",
            dr: 0,
            cr: pay.credit,
            balance: 0,
          });
        }
        const paidNow = roundMoney2(pay.cash + pay.transfer + pay.card);
        if (paidNow > 0) {
          const modes: string[] = [];
          if (pay.cash > 0) modes.push("Petty Cash");
          if (pay.transfer > 0) modes.push("Transfer");
          if (pay.card > 0) modes.push("Card");
          txs.push({
            date: e.date || "",
            ref,
            type: `Purchase Bill (${modes.join(" + ")})`,
            dr: 0,
            cr: paidNow,
            balance: 0,
          });
          txs.push({
            date: e.date || "",
            ref,
            type: `Payment Settled (${modes.join(" + ")})`,
            dr: paidNow,
            cr: 0,
            balance: 0,
          });
        }
      }
      continue;
    }

    // Generic custom ledgers (backwards compatible)
    if (e.type === "out" && !creditNote && !debitNote) {
      if (isGenericSalesRevenueLedger) {
        txs.push({ date: e.date || "", ref, type: `Sales Invoice — ${partnerRaw || "Customer"}`, dr: 0, cr: amt, balance: 0 });
      } else if (partnerLower && partnerLower === targetLower) {
        if (pay.credit > 0) {
          txs.push({ date: e.date || "", ref, type: "Credit Sale Invoice", dr: pay.credit, cr: 0, balance: 0 });
        }
      }
    } else if (e.type === "in" && !creditNote && !debitNote) {
      if (isGenericPurchaseExpenseLedger) {
        txs.push({ date: e.date || "", ref, type: `Purchase Invoice — ${partnerRaw || "Supplier"}`, dr: amt, cr: 0, balance: 0 });
      } else if (partnerLower && partnerLower === targetLower) {
        if (pay.credit > 0) {
          txs.push({ date: e.date || "", ref, type: "Credit Purchase Invoice", dr: 0, cr: pay.credit, balance: 0 });
        }
      }
    }
  }

  // 3. Match Day End Reports -> CASH IN DRAWER (Fixed Cash 9,000) and SHORTAGE/EXCESS CASH
  const sortedDayEnds = [...(dayEndReports || [])]
    .filter((r) => r && r.date && r.payload)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  if (role === "cash_in_drawer") {
    if (sortedDayEnds.length > 0) {
      let floatEstablished = initialBalance >= FIXED_CASH_IN_DRAWER - 0.005;
      for (const rep of sortedDayEnds) {
        const sheetNo = String(rep.sheetNo || rep.payload?.sheetNo || "1").trim();
        const ref = `DAYEND-${sheetNo}`;
        if (!floatEstablished) {
          const needed = roundMoney2(Math.max(0, FIXED_CASH_IN_DRAWER - initialBalance));
          if (needed > 0) {
            txs.push({
              date: rep.date,
              ref,
              type: `Day End #${sheetNo} — Fixed Cash in Drawer Float`,
              dr: needed,
              cr: 0,
              balance: 0,
            });
          }
          floatEstablished = true;
        } else {
          // Record daily fixed drawer verification without inflating balance beyond MVR 9,000.00
          txs.push({
            date: rep.date,
            ref,
            type: `Day End #${sheetNo} — Prior Drawer Float Carried`,
            dr: 0,
            cr: FIXED_CASH_IN_DRAWER,
            balance: 0,
          });
          txs.push({
            date: rep.date,
            ref,
            type: `Day End #${sheetNo} — Fixed Cash in Drawer Retained`,
            dr: FIXED_CASH_IN_DRAWER,
            cr: 0,
            balance: 0,
          });
        }
      }
    } else if (initialBalance === 0 && txs.length === 0) {
      txs.push({
        date: new Date().toISOString().split("T")[0],
        ref: "FIXED-9000",
        type: "Fixed Cash in Drawer Float (Day End Default)",
        dr: FIXED_CASH_IN_DRAWER,
        cr: 0,
        balance: 0,
      });
    }
  } else if (role === "shortage_excess_cash") {
    for (const rep of sortedDayEnds) {
      const sheetNo = String(rep.sheetNo || rep.payload?.sheetNo || "1").trim();
      const ref = `DAYEND-${sheetNo}`;
      const normalized = normalizeDayEndPayload(rep.payload as any, rep.date, sheetNo);
      const computed = calculateDayEndSheet(normalized);
      if (computed.shortageExcess > 0.005) {
        txs.push({
          date: rep.date,
          ref,
          type: `Day End #${sheetNo} — Excess Cash`,
          dr: roundMoney2(computed.shortageExcess),
          cr: 0,
          balance: 0,
        });
      } else if (computed.shortageExcess < -0.005) {
        txs.push({
          date: rep.date,
          ref,
          type: `Day End #${sheetNo} — Cash Shortage`,
          dr: 0,
          cr: roundMoney2(Math.abs(computed.shortageExcess)),
          balance: 0,
        });
      }
    }
  }

  txs.sort((a, b) => a.date.localeCompare(b.date));

  let running = initialBalance;
  let runningUsd = 0;
  let hasUsdTransactions = false;
  const finalTxs = txs.map((t) => {
    running = roundMoney2(balanceType === "Dr" ? running + t.dr - t.cr : running + t.cr - t.dr);
    const uDr = Number(t.usdDr || 0);
    const uCr = Number(t.usdCr || 0);
    if (uDr > 0 || uCr > 0) {
      hasUsdTransactions = true;
      runningUsd = roundMoney2(balanceType === "Dr" ? runningUsd + uDr - uCr : runningUsd + uCr - uDr);
      return { ...t, balance: running, usdBalance: runningUsd };
    }
    return { ...t, balance: running };
  });

  const totalDr = roundMoney2(finalTxs.reduce((s, t) => s + t.dr, 0));
  const totalCr = roundMoney2(finalTxs.reduce((s, t) => s + t.cr, 0));
  const totalUsdDr = roundMoney2(finalTxs.reduce((s, t) => s + (Number(t.usdDr) || 0), 0));
  const totalUsdCr = roundMoney2(finalTxs.reduce((s, t) => s + (Number(t.usdCr) || 0), 0));

  return {
    initialBalance,
    balanceType,
    finalTxs,
    totalDr,
    totalCr,
    closingBalance: running,
    hasUsdTransactions,
    totalUsdDr,
    totalUsdCr,
    closingUsdBalance: runningUsd,
  };
}

export interface MasterTrialBalanceRow {
  account: string;
  group: string;
  dr: number;
  cr: number;
}

export function computeMasterTrialBalance(params: {
  ledgers: MasterLedgerRecord[];
  groups: MasterGroupRecord[];
  entries: StockEntry[];
  vouchers: Voucher[];
  dayEndReports?: SavedDayEndReport[];
}): {
  rows: MasterTrialBalanceRow[];
  totalDr: number;
  totalCr: number;
  isBalanced: boolean;
} {
  const { ledgers = [], groups = [], entries = [], vouchers = [], dayEndReports = [] } = params;
  const rows: MasterTrialBalanceRow[] = ledgers.map((ledger) => {
    const stmt = computeMasterLedgerStatement({ ledger, groups, entries, vouchers, dayEndReports });
    const signedDrNet = stmt.balanceType === "Dr" ? stmt.closingBalance : -stmt.closingBalance;
    return {
      account: ledger.name,
      group: ledger.group || ledger.groupName || "Ungrouped",
      dr: signedDrNet > 0 ? signedDrNet : 0,
      cr: signedDrNet < 0 ? Math.abs(signedDrNet) : 0,
    };
  });

  const totalDr = rows.reduce((s, r) => s + r.dr, 0);
  const totalCr = rows.reduce((s, r) => s + r.cr, 0);
  return {
    rows,
    totalDr,
    totalCr,
    isBalanced: Math.abs(totalDr - totalCr) < 0.1,
  };
}

export interface MasterGroupReportSection {
  groupName: string;
  groupType: string;
  balanceType: "Dr" | "Cr";
  totalBalance: number;
  ledgers: Array<{
    id: string;
    name: string;
    openingBalance: number;
    closingBalance: number;
    balanceType: "Dr" | "Cr";
  }>;
}

export function computeMasterGroupReport(params: {
  ledgers: MasterLedgerRecord[];
  groups: MasterGroupRecord[];
  entries: StockEntry[];
  vouchers: Voucher[];
  dayEndReports?: SavedDayEndReport[];
}): MasterGroupReportSection[] {
  const { ledgers = [], groups = [], entries = [], vouchers = [], dayEndReports = [] } = params;
  const groupMap = new Map<string, MasterGroupReportSection>();

  for (const g of groups) {
    const key = g.name.toLowerCase();
    if (!groupMap.has(key)) {
      const bType = getLedgerBalanceType({ name: g.name, group: g.name }, groups);
      groupMap.set(key, {
        groupName: g.name,
        groupType: g.type || "Asset",
        balanceType: bType,
        totalBalance: 0,
        ledgers: [],
      });
    }
  }

  for (const ledger of ledgers) {
    const gName = String(ledger.group || ledger.groupName || "Ungrouped").trim() || "Ungrouped";
    const key = gName.toLowerCase();
    const stmt = computeMasterLedgerStatement({ ledger, groups, entries, vouchers, dayEndReports });

    if (!groupMap.has(key)) {
      groupMap.set(key, {
        groupName: gName,
        groupType: stmt.balanceType === "Cr" ? "Liability / Income" : "Asset / Expense",
        balanceType: stmt.balanceType,
        totalBalance: 0,
        ledgers: [],
      });
    }
    const section = groupMap.get(key)!;
    section.ledgers.push({
      id: ledger.id,
      name: ledger.name,
      openingBalance: stmt.initialBalance,
      closingBalance: stmt.closingBalance,
      balanceType: stmt.balanceType,
    });
    section.totalBalance += stmt.closingBalance;
  }

  return Array.from(groupMap.values());
}

/**
 * React hook returning the authoritative Master Data Ledgers and Groups from PostgreSQL
 * (zero hardcoded defaults; empty when no ledgers/groups have been created in Master Data).
 */
export function useMasterLedgers(activeCompanyId?: string) {
  const cId =
    activeCompanyId ||
    (typeof localStorage !== "undefined" ? localStorage.getItem("active_company_id") : null) ||
    "city_sales";

  const [ledgers, setLedgers] = useState<MasterLedgerRecord[]>(() => readStoredMasterLedgers(cId));
  const [groups, setGroups] = useState<MasterGroupRecord[]>(() => readStoredMasterGroups(cId));
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLedgers(readStoredMasterLedgers(cId));
      setGroups(readStoredMasterGroups(cId));
      if (typeof fetch === "undefined") return;
      setLoading(true);
      try {
        if (cId === "all") {
          const allL: MasterLedgerRecord[] = [];
          const allG: MasterGroupRecord[] = [];
          const seenL = new Set<string>();
          const seenG = new Set<string>();
          await Promise.all(
            ALL_COMPANY_IDS.map(async (id) => {
              const res = await fetch("/api/master/all", { headers: { "X-Company-Id": id }, cache: "no-store" }).catch(() => null);
              if (!res || !res.ok) return;
              const data = await res.json().catch(() => null);
              if (Array.isArray(data?.ledgers)) {
                localStorage.setItem(`company_${id}_master_ledgers`, JSON.stringify(data.ledgers));
                for (const item of data.ledgers) {
                  const n = normalizeLedger(item);
                  if (n && !seenL.has(n.name.toLowerCase())) {
                    seenL.add(n.name.toLowerCase());
                    allL.push(n);
                  }
                }
              }
              if (Array.isArray(data?.groups)) {
                localStorage.setItem(`company_${id}_master_groups`, JSON.stringify(data.groups));
                for (const item of data.groups) {
                  const n = normalizeGroup(item);
                  if (n && !seenG.has(n.name.toLowerCase())) {
                    seenG.add(n.name.toLowerCase());
                    allG.push(n);
                  }
                }
              }
            })
          );
          if (!cancelled) {
            setLedgers(allL);
            setGroups(allG);
          }
        } else {
          const res = await fetch("/api/master/all", { headers: { "X-Company-Id": cId }, cache: "no-store" }).catch(() => null);
          if (!res || !res.ok) return;
          const data = await res.json().catch(() => null);
          const nextL = Array.isArray(data?.ledgers)
            ? data.ledgers.map(normalizeLedger).filter((x: any): x is MasterLedgerRecord => Boolean(x))
            : [];
          const nextG = Array.isArray(data?.groups)
            ? data.groups.map(normalizeGroup).filter((x: any): x is MasterGroupRecord => Boolean(x))
            : [];
          localStorage.setItem(`company_${cId}_master_ledgers`, JSON.stringify(nextL));
          localStorage.setItem(`company_${cId}_master_groups`, JSON.stringify(nextG));
          // Remove legacy unscoped keys so stale data never leaks
          localStorage.removeItem("master_ledgers");
          localStorage.removeItem("master_groups");
          if (!cancelled) {
            setLedgers(nextL);
            setGroups(nextG);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    const onUpdated = () => {
      void load();
    };
    window.addEventListener(MASTER_LEDGERS_UPDATED_EVENT, onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(MASTER_LEDGERS_UPDATED_EVENT, onUpdated);
    };
  }, [cId]);

  return { ledgers, groups, loading };
}
