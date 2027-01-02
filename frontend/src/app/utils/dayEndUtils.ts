import type { Customer, StockEntry, Voucher } from "../types";
import { getStockEntryGrandTotal } from "./appUtils";
import { getEntryCreditPaidAmount, getNormalizedEntryPayments } from "./splitPaymentUtils";

export const DAY_END_DENOMINATIONS = [1000, 500, 100, 50, 20, 10, 5, 2, 1] as const;
export type DayEndDenomination = (typeof DAY_END_DENOMINATIONS)[number];

export const FIXED_CASH_IN_DRAWER = 9000;

export type DenominationCounts = Record<DayEndDenomination, number>;

export interface DayEndInputValues {
  sheetNo: string;
  date: string; // YYYY-MM-DD
  totalSales: number;
  creditSales: number;
  transfer: number;
  card: number;
  creditCollectionCash: number;
  creditCollectionChequeOrCard: number;
  creditCollectionTransfer: number;
  denominations: DenominationCounts;
  lessCashInDrawer: number;
}

export interface DayEndComputedValues {
  cashSales: number;
  totalCash: number;
  denominationRows: {
    denomination: DayEndDenomination;
    count: number;
    amount: number;
  }[];
  denominationTotal: number;
  lessCashInDrawer: number;
  subTotalAfterDrawer: number;
  depositCash: number;
  shortageExcess: number;
}

export interface DayEndCreditCustomerRow {
  customerName: string;
  phone?: string;
  creditSales: number;
  creditCollected: number;
  todayCreditSales: number;
  todayCreditCollected: number;
  balance: number;
  invoiceCount: number;
}

export interface DayEndCreditCustomerSummary {
  customers: DayEndCreditCustomerRow[];
  totalCreditSales: number;
  totalCreditCollected: number;
  totalTodayCreditSales: number;
  totalTodayCreditCollected: number;
  totalBalance: number;
}

export interface SavedDayEndReport {
  id: string;
  sheetNo: string;
  date: string;
  payload: DayEndInputValues;
  savedBy?: string;
  updatedAt?: string;
  createdAt?: string;
}

export function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function createEmptyDenominations(): DenominationCounts {
  return {
    1000: 0,
    500: 0,
    100: 0,
    50: 0,
    20: 0,
    10: 0,
    5: 0,
    2: 0,
    1: 0,
  };
}

export function normalizeDenominations(raw?: Partial<Record<number | string, unknown>>): DenominationCounts {
  const base = createEmptyDenominations();
  if (!raw || typeof raw !== "object") return base;
  for (const d of DAY_END_DENOMINATIONS) {
    const v = Number((raw as any)[d] ?? (raw as any)[String(d)] ?? 0);
    base[d] = Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  }
  return base;
}

export function normalizeDayEndPayload(
  raw: Record<string, any> | null | undefined,
  fallbackDate: string,
  fallbackSheetNo = "1"
): DayEndInputValues {
  const p = raw || {};
  const creditCollectionCash =
    p.creditCollectionCash !== undefined
      ? Number(p.creditCollectionCash) || 0
      : round2((Number(p.creditCollectionCashIfcr) || 0) + (Number(p.creditCollectionCashPos) || 0));
  const creditCollectionTransfer =
    p.creditCollectionTransfer !== undefined
      ? Number(p.creditCollectionTransfer) || 0
      : round2((Number(p.creditCollectionTransferIfcr) || 0) + (Number(p.creditCollectionTransferPos) || 0));

  return {
    sheetNo: String(p.sheetNo || fallbackSheetNo || "1"),
    date: String(p.date || fallbackDate),
    totalSales: Number(p.totalSales) || 0,
    creditSales: Number(p.creditSales) || 0,
    transfer: Number(p.transfer) || 0,
    card: Number(p.card) || 0,
    creditCollectionCash,
    creditCollectionChequeOrCard: Number(p.creditCollectionChequeOrCard) || 0,
    creditCollectionTransfer,
    denominations: normalizeDenominations(p.denominations),
    lessCashInDrawer: FIXED_CASH_IN_DRAWER,
  };
}

export function formatDayEndDateDash(isoDate: string): string {
  const s = String(isoDate || "").trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return s;
}

export function formatDayEndAmount(val: number): string {
  const num = Number.isFinite(val) ? val : 0;
  const normalized = Math.abs(num) < 0.005 ? 0 : num;
  return normalized.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function isActualSalesInvoice(e: StockEntry | null | undefined): boolean {
  if (!e || e.type !== "out") return false;
  const sub = String(e.subType || "").toLowerCase();
  const inv = String(e.invoiceNo || "").trim().toUpperCase();
  const note = String(e.note || "").toLowerCase();
  if (
    sub === "quotation" ||
    sub === "delivery_note" ||
    sub === "sales-delivery" ||
    sub === "credit_note" ||
    sub === "sales_return" ||
    sub === "stock_transfer" ||
    sub === "logistics" ||
    sub === "physical_stock" ||
    sub === "physical_adjustment" ||
    sub === "costing_inward" ||
    sub === "debit_note"
  ) {
    return false;
  }
  if (
    inv.startsWith("QTN") ||
    inv.startsWith("DN") ||
    inv.startsWith("DLN") ||
    inv.startsWith("CRN") ||
    inv.startsWith("LOG") ||
    inv.startsWith("TRN")
  ) {
    return false;
  }
  if (note.includes("auto-generated")) return false;
  return true;
}

function normalizeIsoDay(raw: unknown): string {
  const s = String(raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return s;
}

/**
 * Computes auto-filled Day End inputs from live ERP Sales Bills and Vouchers for a specific YYYY-MM-DD date.
 */
export function computeDayEndAutoValues(
  dateIso: string,
  entries: StockEntry[],
  vouchers: Voucher[],
  options?: {
    sheetNo?: string;
    lessCashInDrawer?: number;
    denominations?: DenominationCounts;
  }
): DayEndInputValues {
  const targetDay = normalizeIsoDay(dateIso);

  let totalSales = 0;
  let creditSales = 0;
  let transfer = 0;
  let card = 0;

  for (const e of entries || []) {
    if (!isActualSalesInvoice(e)) continue;
    if (normalizeIsoDay(e.date) !== targetDay) continue;

    const grand = getStockEntryGrandTotal(e);
    totalSales += grand;

    const payments = getNormalizedEntryPayments(e);
    if (payments.length > 0) {
      for (const p of payments) {
        if (p.method === "credit") creditSales += p.amount;
        else if (p.method === "transfer") transfer += p.amount;
        else if (p.method === "card") card += p.amount;
      }
    } else {
      const pType = String(e.paymentType || "cash").toLowerCase();
      if (pType === "credit") creditSales += grand;
      else if (pType === "transfer" || pType === "bank" || pType === "online") transfer += grand;
      else if (pType === "card") card += grand;
    }
  }

  let creditCollectionCash = 0;
  let creditCollectionChequeOrCard = 0;
  let creditCollectionTransfer = 0;

  for (const v of vouchers || []) {
    if (!v || normalizeIsoDay(v.date) !== targetDay) continue;
    const amt = Number(v.amount) || 0;
    if (amt <= 0) continue;

    const vType = String(v.type || "").toLowerCase();
    const mode = String(v.mode || "").toLowerCase();
    const text = `${v.debitAccount || ""} ${v.creditAccount || ""} ${v.narration || ""} ${v.referenceNo || ""}`.toLowerCase();

    if (vType === "receipt") {
      if (mode === "cash") {
        creditCollectionCash += amt;
      } else if (mode === "cheque" || text.includes("cheque") || text.includes("card")) {
        creditCollectionChequeOrCard += amt;
      } else if (mode === "bank" || mode === "online" || text.includes("transfer")) {
        creditCollectionTransfer += amt;
      }
    }
  }

  return {
    sheetNo: options?.sheetNo ?? "1",
    date: targetDay,
    totalSales: round2(totalSales),
    creditSales: round2(creditSales),
    transfer: round2(transfer),
    card: round2(card),
    creditCollectionCash: round2(creditCollectionCash),
    creditCollectionChequeOrCard: round2(creditCollectionChequeOrCard),
    creditCollectionTransfer: round2(creditCollectionTransfer),
    denominations: options?.denominations ? normalizeDenominations(options.denominations) : createEmptyDenominations(),
    lessCashInDrawer: FIXED_CASH_IN_DRAWER,
  };
}

/**
 * Exact Day End sheet formulas:
 * - CASH SALES = TOTAL SALES - CREDIT SALES - TRANSFER - CARD
 * - TOTAL CASH = CASH SALES + CREDIT COLLECTION CASH
 * - DENOMINATION TOTAL = sum(denomination * count) across 1000, 500, 100, 50, 20, 10, 5, 2, 1
 * - LESS CASH IN DRAWER = 9,000.00 (fixed)
 * - SUB-TOTAL = DENOMINATION TOTAL - LESS CASH IN DRAWER
 * - DEPOSIT CASH = TOTAL CASH
 * - SHORTAGE/EXCESS = SUB-TOTAL - DEPOSIT CASH  (negative = shortage, positive = excess)
 */
export function calculateDayEndSheet(input: DayEndInputValues): DayEndComputedValues {
  const totalSales = Number(input.totalSales) || 0;
  const creditSales = Number(input.creditSales) || 0;
  const transfer = Number(input.transfer) || 0;
  const card = Number(input.card) || 0;

  const cashSales = round2(totalSales - creditSales - transfer - card);

  const raw = input as any;
  const cashCollection =
    input.creditCollectionCash !== undefined
      ? Number(input.creditCollectionCash) || 0
      : round2((Number(raw.creditCollectionCashIfcr) || 0) + (Number(raw.creditCollectionCashPos) || 0));
  const totalCash = round2(cashSales + cashCollection);

  const normalizedDenoms = normalizeDenominations(input.denominations);
  const denominationRows = DAY_END_DENOMINATIONS.map((denomination) => {
    const count = normalizedDenoms[denomination] || 0;
    return {
      denomination,
      count,
      amount: round2(denomination * count),
    };
  });

  const denominationTotal = round2(denominationRows.reduce((sum, r) => sum + r.amount, 0));
  const lessCashInDrawer = FIXED_CASH_IN_DRAWER;
  const subTotalAfterDrawer = round2(denominationTotal - lessCashInDrawer);

  const depositCash = totalCash;
  const shortageExcess = round2(subTotalAfterDrawer - depositCash);

  return {
    cashSales,
    totalCash,
    denominationRows,
    denominationTotal,
    lessCashInDrawer,
    subTotalAfterDrawer,
    depositCash,
    shortageExcess,
  };
}

export function getNextDayEndSheetNo(savedReports: SavedDayEndReport[]): string {
  let maxNo = 0;
  for (const rep of savedReports || []) {
    const n = parseInt(String(rep.sheetNo || rep.payload?.sheetNo || "").trim(), 10);
    if (Number.isFinite(n) && n > maxNo) maxNo = n;
  }
  return String(maxNo + 1);
}

function normalizeCustomerKey(raw?: string | null): string {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/**
 * Computes the customer-wise Credit Customer List (net credit balance AFTER credit collection)
 * as of the selected Day End Date (YYYY-MM-DD).
 *
 * - Sums all Credit Sales billed up to `dateIso` per customer (full credit & credit portion of split bills).
 * - Deducts all Credit Collections received up to `dateIso` (Receipt vouchers & Journal credits; plus
 *   any legacy direct `paidAmount` on invoices not backed by a receipt voucher, without double-counting
 *   or leaking collections recorded on dates after `dateIso`).
 * - Returns customers with remaining net credit balance > 0.005, sorted highest balance first,
 *   along with grand totals.
 */
export function computeDayEndCreditCustomerList(
  dateIso: string,
  entries: StockEntry[] = [],
  vouchers: Voucher[] = [],
  customersList: Customer[] = []
): DayEndCreditCustomerSummary {
  const targetDay = normalizeIsoDay(dateIso);

  const canonicalCustomerByKey = new Map<string, { name: string; phone?: string }>();
  for (const c of customersList || []) {
    if (!c || !c.name) continue;
    const key = normalizeCustomerKey(c.name);
    if (!key) continue;
    if (!canonicalCustomerByKey.has(key)) {
      canonicalCustomerByKey.set(key, {
        name: c.name.trim(),
        phone: c.phone && c.phone !== "N/A" ? c.phone : undefined,
      });
    }
  }

  interface Acc {
    customerName: string;
    phone?: string;
    creditSales: number;
    todayCreditSales: number;
    voucherCollectedUpToDate: number;
    todayCreditCollected: number;
    allTimeVoucherCollected: number;
    directCreditPaidOnEntriesUpToDate: number;
    invoiceCount: number;
  }

  const accByKey = new Map<string, Acc>();
  const ensureAcc = (rawName: string): Acc | null => {
    const key = normalizeCustomerKey(rawName);
    if (!key) return null;
    let acc = accByKey.get(key);
    if (!acc) {
      const canonical = canonicalCustomerByKey.get(key);
      acc = {
        customerName: canonical?.name || rawName.trim(),
        phone: canonical?.phone,
        creditSales: 0,
        todayCreditSales: 0,
        voucherCollectedUpToDate: 0,
        todayCreditCollected: 0,
        allTimeVoucherCollected: 0,
        directCreditPaidOnEntriesUpToDate: 0,
        invoiceCount: 0,
      };
      accByKey.set(key, acc);
    }
    return acc;
  };

  // 1. Accumulate Credit Sales up to selected Day End date
  for (const e of entries || []) {
    if (!isActualSalesInvoice(e)) continue;
    const entryDay = normalizeIsoDay(e.date);
    if (targetDay && entryDay && entryDay > targetDay) continue;

    const grand = getStockEntryGrandTotal(e);
    if (grand <= 0) continue;

    const payments = getNormalizedEntryPayments(e);
    let creditPortion = 0;
    let upfrontNonCredit = 0;
    if (payments.length > 0) {
      for (const p of payments) {
        if (p.method === "credit") creditPortion += p.amount;
        else upfrontNonCredit += p.amount;
      }
    } else if (String(e.paymentType || "").trim().toLowerCase() === "credit") {
      creditPortion = grand;
    }

    if (creditPortion <= 0.005) continue;

    const acc = ensureAcc(e.partner || "");
    if (!acc) continue;
    if (!acc.phone && e.partnerPhone && e.partnerPhone !== "N/A") {
      acc.phone = e.partnerPhone;
    }

    acc.creditSales += creditPortion;
    acc.invoiceCount += 1;
    if (targetDay && entryDay === targetDay) {
      acc.todayCreditSales += creditPortion;
    }

    // Track credit paid directly on the invoice (above any upfront cash/card/transfer split)
    const entryPaid = getEntryCreditPaidAmount(e);
    const directPaidAgainstCredit = Boolean((e as any).isPaid)
      ? creditPortion
      : Math.min(creditPortion, Math.max(0, entryPaid - upfrontNonCredit));
    if (directPaidAgainstCredit > 0.005) {
      acc.directCreditPaidOnEntriesUpToDate += directPaidAgainstCredit;
    }
  }

  // 2. Accumulate Credit Collections (Receipt vouchers & Journal adjustments)
  const isKnownCustomerKey = (key: string): boolean =>
    Boolean(key && (canonicalCustomerByKey.has(key) || accByKey.has(key)));

  for (const v of vouchers || []) {
    if (!v) continue;
    const amt = Number(v.amount) || 0;
    if (amt <= 0) continue;

    const vDay = normalizeIsoDay(v.date);
    const isUpToTarget = !targetDay || !vDay || vDay <= targetDay;
    const isOnTarget = Boolean(targetDay && vDay === targetDay);
    const vType = String(v.type || "").trim().toLowerCase();

    if (vType === "receipt") {
      const creditKey = normalizeCustomerKey(v.creditAccount);
      if (isKnownCustomerKey(creditKey)) {
        const acc = ensureAcc(v.creditAccount);
        if (acc) {
          acc.allTimeVoucherCollected += amt;
          if (isUpToTarget) {
            acc.voucherCollectedUpToDate += amt;
            if (isOnTarget) acc.todayCreditCollected += amt;
          }
        }
      }
    } else if (vType === "journal") {
      const debitKey = normalizeCustomerKey(v.debitAccount);
      const creditKey = normalizeCustomerKey(v.creditAccount);
      if (isUpToTarget && isKnownCustomerKey(debitKey)) {
        const acc = ensureAcc(v.debitAccount);
        if (acc) {
          acc.creditSales += amt;
          if (isOnTarget) acc.todayCreditSales += amt;
        }
      }
      if (isKnownCustomerKey(creditKey)) {
        const acc = ensureAcc(v.creditAccount);
        if (acc) {
          acc.allTimeVoucherCollected += amt;
          if (isUpToTarget) {
            acc.voucherCollectedUpToDate += amt;
            if (isOnTarget) acc.todayCreditCollected += amt;
          }
        }
      }
    }
  }

  // 3. Build net remaining balance AFTER credit collection per customer
  const rows: DayEndCreditCustomerRow[] = [];
  let totalCreditSales = 0;
  let totalCreditCollected = 0;
  let totalTodayCreditSales = 0;
  let totalTodayCreditCollected = 0;
  let totalBalance = 0;

  for (const acc of accByKey.values()) {
    const creditSales = round2(acc.creditSales);
    const extraUnvoucheredPaid = Math.max(0, acc.directCreditPaidOnEntriesUpToDate - acc.allTimeVoucherCollected);
    const creditCollected = round2(Math.min(creditSales, acc.voucherCollectedUpToDate + extraUnvoucheredPaid));
    const balance = round2(Math.max(0, creditSales - creditCollected));
    if (balance <= 0.005) continue;

    const todayCreditSales = round2(acc.todayCreditSales);
    const todayCreditCollected = round2(acc.todayCreditCollected);

    rows.push({
      customerName: acc.customerName,
      phone: acc.phone,
      creditSales,
      creditCollected,
      todayCreditSales,
      todayCreditCollected,
      balance,
      invoiceCount: acc.invoiceCount,
    });

    totalCreditSales += creditSales;
    totalCreditCollected += creditCollected;
    totalTodayCreditSales += todayCreditSales;
    totalTodayCreditCollected += todayCreditCollected;
    totalBalance += balance;
  }

  rows.sort((a, b) => b.balance - a.balance || a.customerName.localeCompare(b.customerName));

  return {
    customers: rows,
    totalCreditSales: round2(totalCreditSales),
    totalCreditCollected: round2(totalCreditCollected),
    totalTodayCreditSales: round2(totalTodayCreditSales),
    totalTodayCreditCollected: round2(totalTodayCreditCollected),
    totalBalance: round2(totalBalance),
  };
}
