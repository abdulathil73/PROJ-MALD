import { useEffect, useState } from "react";
import type { StockEntry, Voucher } from "../types";

export interface MasterLedgerRecord {
  id: string;
  code?: string;
  name: string;
  group?: string;
  groupName?: string;
  openingBalance?: number;
  description?: string;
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
  return {
    id: String(raw.id || name),
    code: String(raw.code || "").trim(),
    name,
    group,
    groupName: group,
    openingBalance: Number(raw.openingBalance ?? raw.opening_balance ?? 0) || 0,
    description: String(raw.description || "").trim(),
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

export function getFirstCreatedLedgerName(companyId?: string, kind: "bank" | "cash" | "bank_or_cash" | "any" = "bank_or_cash"): string {
  const ledgers = readStoredMasterLedgers(companyId);
  const { allNames, bankOnlyNames, cashOnlyNames, bankAndCashNames } = classifyMasterLedgers(ledgers);
  if (kind === "bank") return bankOnlyNames[0] || bankAndCashNames[0] || "";
  if (kind === "cash") return cashOnlyNames[0] || bankAndCashNames[0] || "";
  if (kind === "bank_or_cash") return bankAndCashNames[0] || "";
  return allNames[0] || "";
}

export function getLedgerBalanceType(
  ledger: Pick<MasterLedgerRecord, "name" | "group" | "groupName"> | null | undefined,
  groups: MasterGroupRecord[] = []
): "Dr" | "Cr" {
  if (!ledger) return "Dr";
  const groupName = String(ledger.group || ledger.groupName || "").trim();
  const matchedGroup = groups.find((g) => g.name.toLowerCase() === groupName.toLowerCase());
  const typeText = `${matchedGroup?.type || ""} ${matchedGroup?.nature || ""} ${groupName} ${ledger.name || ""}`.toLowerCase();
  if (/(liability|liabilities|equity|capital|income|revenue|creditor|payable|sales)/i.test(typeText)) {
    return "Cr";
  }
  return "Dr";
}

function isFinancialEntryLocal(e: StockEntry): boolean {
  if (!e) return false;
  const sub = String(e.subType || "").toLowerCase();
  return ![
    "quotation",
    "sales-quotation",
    "purchase_order",
    "purchase-order",
    "delivery_note",
    "sales-delivery",
    "proforma",
    "stock_transfer",
    "logistics",
  ].includes(sub);
}

export interface MasterLedgerTx {
  date: string;
  ref: string;
  type: string;
  dr: number;
  cr: number;
  balance: number;
}

/**
 * Computes running statement transactions strictly for a ledger created in Master Data.
 */
export function computeMasterLedgerStatement(params: {
  ledger: MasterLedgerRecord | null | undefined;
  groups: MasterGroupRecord[];
  entries: StockEntry[];
  vouchers: Voucher[];
}): {
  initialBalance: number;
  balanceType: "Dr" | "Cr";
  finalTxs: MasterLedgerTx[];
  totalDr: number;
  totalCr: number;
  closingBalance: number;
} {
  const { ledger, groups = [], entries = [], vouchers = [] } = params;
  if (!ledger || !ledger.name) {
    return { initialBalance: 0, balanceType: "Dr", finalTxs: [], totalDr: 0, totalCr: 0, closingBalance: 0 };
  }

  const initialBalance = Number(ledger.openingBalance || 0) || 0;
  const balanceType = getLedgerBalanceType(ledger, groups);
  const targetLower = ledger.name.toLowerCase().trim();
  const txs: MasterLedgerTx[] = [];

  // 1. Match vouchers where this created ledger appears as Debit or Credit account
  for (const v of vouchers || []) {
    const amt = Number(v?.amount || 0);
    if (!amt) continue;
    const drAcc = String(v.debitAccount || "").toLowerCase().trim();
    const crAcc = String(v.creditAccount || "").toLowerCase().trim();
    const ref = v.voucherNo || v.id;

    if (drAcc === targetLower) {
      const label =
        v.type === "usd_contra"
          ? `USD Contra (Dr) — ${v.creditAccount}`
          : v.type === "contra"
          ? `Contra (Dr) — ${v.creditAccount}`
          : v.type === "receipt"
          ? `Receipt — ${v.creditAccount}`
          : v.type === "payment"
          ? `Payment — ${v.creditAccount}`
          : `Journal (Dr) — ${v.creditAccount}`;
      txs.push({ date: v.date || "", ref, type: label, dr: amt, cr: 0, balance: 0 });
    }
    if (crAcc === targetLower) {
      const label =
        v.type === "usd_contra"
          ? `USD Contra (Cr) — ${v.debitAccount}`
          : v.type === "contra"
          ? `Contra (Cr) — ${v.debitAccount}`
          : v.type === "receipt"
          ? `Receipt — ${v.debitAccount}`
          : v.type === "payment"
          ? `Payment — ${v.debitAccount}`
          : `Journal (Cr) — ${v.debitAccount}`;
      txs.push({ date: v.date || "", ref, type: label, dr: 0, cr: amt, balance: 0 });
    }
  }

  // 2. Match stock entries when this created ledger corresponds to a Customer, Supplier, Sales, or Purchase ledger
  const isSalesLedger = /\bsales\b/i.test(targetLower) && !/\bpurchase\b/i.test(targetLower);
  const isPurchaseLedger = /\bpurchase\b/i.test(targetLower) && !/\bsales\b/i.test(targetLower);

  for (const e of entries || []) {
    if (!isFinancialEntryLocal(e)) continue;
    const amt = Number(e.grandTotal || e.subTotal || 0);
    if (!amt) continue;
    const ref = e.invoiceNo || e.id;
    const partnerLower = String(e.partner || "").toLowerCase().trim();

    if (e.type === "out") {
      if (isSalesLedger) {
        txs.push({ date: e.date || "", ref, type: `Sales Invoice — ${e.partner || "Customer"}`, dr: 0, cr: amt, balance: 0 });
      } else if (partnerLower && partnerLower === targetLower) {
        const pays = e.payments && e.payments.length > 0 ? e.payments : [{ method: e.paymentType || "cash", amount: amt }];
        const creditAmt = pays.filter((p) => p.method === "credit").reduce((s, p) => s + Number(p.amount || 0), 0);
        if (creditAmt > 0) {
          txs.push({ date: e.date || "", ref, type: "Credit Sale Invoice", dr: creditAmt, cr: 0, balance: 0 });
        }
      }
    } else if (e.type === "in") {
      if (isPurchaseLedger) {
        txs.push({ date: e.date || "", ref, type: `Purchase Invoice — ${e.partner || "Supplier"}`, dr: amt, cr: 0, balance: 0 });
      } else if (partnerLower && partnerLower === targetLower) {
        const pays = e.payments && e.payments.length > 0 ? e.payments : [{ method: e.paymentType || "cash", amount: amt }];
        const creditAmt = pays.filter((p) => p.method === "credit").reduce((s, p) => s + Number(p.amount || 0), 0);
        if (creditAmt > 0) {
          txs.push({ date: e.date || "", ref, type: "Credit Purchase Invoice", dr: 0, cr: creditAmt, balance: 0 });
        }
      }
    }
  }

  txs.sort((a, b) => a.date.localeCompare(b.date));

  let running = initialBalance;
  const finalTxs = txs.map((t) => {
    running = balanceType === "Dr" ? running + t.dr - t.cr : running + t.cr - t.dr;
    return { ...t, balance: running };
  });

  const totalDr = finalTxs.reduce((s, t) => s + t.dr, 0);
  const totalCr = finalTxs.reduce((s, t) => s + t.cr, 0);

  return {
    initialBalance,
    balanceType,
    finalTxs,
    totalDr,
    totalCr,
    closingBalance: running,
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
}): {
  rows: MasterTrialBalanceRow[];
  totalDr: number;
  totalCr: number;
  isBalanced: boolean;
} {
  const { ledgers = [], groups = [], entries = [], vouchers = [] } = params;
  const rows: MasterTrialBalanceRow[] = ledgers.map((ledger) => {
    const stmt = computeMasterLedgerStatement({ ledger, groups, entries, vouchers });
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
}): MasterGroupReportSection[] {
  const { ledgers = [], groups = [], entries = [], vouchers = [] } = params;
  const groupMap = new Map<string, MasterGroupReportSection>();

  for (const g of groups) {
    const key = g.name.toLowerCase();
    if (!groupMap.has(key)) {
      const bType = /(liability|liabilities|equity|capital|income|revenue)/i.test(`${g.type || ""} ${g.nature || ""} ${g.name}`)
        ? "Cr"
        : "Dr";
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
    const stmt = computeMasterLedgerStatement({ ledger, groups, entries, vouchers });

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
