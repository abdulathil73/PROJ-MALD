import type { StockEntry, Voucher } from "../types";
import { getStockEntryGrandTotal } from "./appUtils";
import { getNormalizedEntryPayments } from "./splitPaymentUtils";

export const DAY_END_DENOMINATIONS = [1000, 500, 100, 50, 20, 10, 5, 2, 1] as const;
export type DayEndDenomination = (typeof DAY_END_DENOMINATIONS)[number];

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
  addExpenses: number;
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
  subTotalWithExpenses: number;
  subTotalAfterDrawer: number;
  depositCash: number;
  shortageExcess: number;
  cashPaidToOffice: number;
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
    addExpenses: Number(p.addExpenses) || 0,
    lessCashInDrawer: Number(p.lessCashInDrawer) || 0,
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
  let addExpenses = 0;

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
    } else if (vType === "payment" && mode === "cash") {
      // Cash paid out of the drawer during the day (expenses / cash payouts)
      addExpenses += amt;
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
    addExpenses: round2(addExpenses),
    lessCashInDrawer: round2(options?.lessCashInDrawer ?? 0),
  };
}

/**
 * Exact Day End sheet formulas:
 * - CASH SALES = TOTAL SALES - CREDIT SALES - TRANSFER - CARD
 * - TOTAL CASH = CASH SALES + CREDIT COLLECTION CASH
 * - DENOMINATION TOTAL = sum(denomination * count) across 1000, 500, 100, 50, 20, 10, 5, 2, 1
 * - SUB-TOTAL (1) = DENOMINATION TOTAL + ADD EXPENSES
 * - SUB-TOTAL (2) = SUB-TOTAL (1) - LESS CASH IN DRAWER
 * - DEPOSIT CASH = TOTAL CASH
 * - SHORTAGE/EXCESS = SUB-TOTAL (2) - DEPOSIT CASH  (negative = shortage, positive = excess)
 * - CASH PAID TO OFFICE = DEPOSIT CASH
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
  const addExpenses = Number(input.addExpenses) || 0;
  const subTotalWithExpenses = round2(denominationTotal + addExpenses);

  const lessCashInDrawer = Number(input.lessCashInDrawer) || 0;
  const subTotalAfterDrawer = round2(subTotalWithExpenses - lessCashInDrawer);

  const depositCash = totalCash;
  const shortageExcess = round2(subTotalAfterDrawer - depositCash);
  const cashPaidToOffice = depositCash;

  return {
    cashSales,
    totalCash,
    denominationRows,
    denominationTotal,
    subTotalWithExpenses,
    subTotalAfterDrawer,
    depositCash,
    shortageExcess,
    cashPaidToOffice,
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
