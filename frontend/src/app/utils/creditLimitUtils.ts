import type { Customer, StockEntry } from "../types";
import { getEntryCreditPaidAmount, getNormalizedEntryPayments, roundMoney } from "./splitPaymentUtils";

export type CreditLimitFieldValue = string | number | undefined;

/**
 * Sanitizes a Credit Limit (Days) text/number input while preserving:
 * - blank ("") so the field stays empty and never snaps back to 0
 * - explicit "0" so zero is accepted as a valid value
 * - non-negative integer digits
 */
export function sanitizeCreditDaysInput(raw: string): string {
  const trimmed = String(raw ?? "").trim();
  if (trimmed === "") return "";
  const digitsOnly = trimmed.replace(/[^\d]/g, "");
  if (digitsOnly === "") return "";
  return String(parseInt(digitsOnly, 10));
}

/**
 * Sanitizes a Credit Limit (Amount) text/number input while preserving:
 * - blank ("") so the field stays empty and never snaps back to 0
 * - explicit "0", "0.", "0.5", etc. so zero and decimals are accepted cleanly
 * - non-negative numbers only
 */
export function sanitizeCreditAmountInput(raw: string): string {
  const trimmed = String(raw ?? "").trim();
  if (trimmed === "") return "";
  const cleaned = trimmed.replace(/-/g, "");
  if (/^\d*\.?\d*$/.test(cleaned)) {
    return cleaned.startsWith(".") ? `0${cleaned}` : cleaned;
  }
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? String(parsed) : "";
}

/**
 * Parses an optional Credit Limit (Days) form value into a non-negative integer for persistence.
 * Blank or invalid values normalize to 0; explicit "0" normalizes to 0.
 */
export function parseOptionalCreditDays(value: CreditLimitFieldValue | null): number {
  if (value === "" || value === null || value === undefined) return 0;
  const n = typeof value === "number" ? value : parseInt(String(value).trim(), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

/**
 * Parses an optional Credit Limit (Amount) form value into a non-negative number for persistence.
 * Blank or invalid values normalize to 0; explicit "0" normalizes to 0.
 */
export function parseOptionalCreditAmount(value: CreditLimitFieldValue | null): number {
  if (value === "" || value === null || value === undefined) return 0;
  const n = typeof value === "number" ? value : parseFloat(String(value).trim());
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

/**
 * Formats an existing record's credit limit value when loading it into an edit form:
 * leaves unset/0 fields blank so the user sees a clean blank input (and can still type 0 if desired),
 * while preserving any positive configured value.
 */
export function formatCreditLimitForEdit(value: CreditLimitFieldValue | null): string {
  if (value === "" || value === null || value === undefined) return "";
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "";
  return String(n);
}

export function normalizeCreditPartnerKey(raw?: string | null): string {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/** True if the entry is a posted Sales Billing invoice (not Quotation, Delivery Note, Credit Note, Stock Transfer, or Logistics). */
export function isSalesBillingCreditEligibleEntry(entry?: StockEntry | null): boolean {
  if (!entry || entry.type !== "out") return false;
  const sub = String(entry.subType || "").trim().toLowerCase();
  if (sub && sub !== "billing" && sub !== "sales") return false;
  const inv = String(entry.invoiceNo || "").trim().toUpperCase();
  if (
    inv.startsWith("QTN") ||
    inv.startsWith("DN") ||
    inv.startsWith("DLN") ||
    inv.startsWith("CRN") ||
    inv.startsWith("TRN") ||
    inv.startsWith("LOG")
  ) {
    return false;
  }
  const note = String(entry.note || "").toLowerCase();
  if (note.includes("auto-generated delivery note") || note.includes("auto-generated")) {
    if (inv.startsWith("DN") || sub === "delivery_note") return false;
  }
  return true;
}

/**
 * Returns the remaining unpaid credit balance on a single Sales Billing invoice.
 * Matches CreditRecoveryPage, SalesPage history, and PostgreSQL schema logic:
 *   remaining = max(0, billTotal - max(paidAmount, upfrontNonCreditPayments)).
 */
export function getEntryUnpaidCreditBalance(entry?: StockEntry | null): number {
  if (!entry || !isSalesBillingCreditEligibleEntry(entry)) return 0;
  if (Boolean((entry as any).isPaid)) return 0;

  const normalizedPays = getNormalizedEntryPayments(entry);
  const hasCredit =
    String(entry.paymentType || "").trim().toLowerCase() === "credit" ||
    normalizedPays.some((p) => p.method === "credit" && p.amount > 0);
  if (!hasCredit) return 0;

  const billTotal =
    Number(entry.grandTotal || 0) > 0
      ? Number(entry.grandTotal)
      : Number(entry.subTotal || 0) > 0
      ? Number(entry.subTotal)
      : Array.isArray(entry.items) && entry.items.length > 0
      ? entry.items.reduce(
          (sum, it) =>
            sum +
            (Number(it.grandTotal || 0) > 0
              ? Number(it.grandTotal)
              : Number(it.quantity || 0) * Number(it.pricePerUnit || 0)),
          0
        )
      : Number(entry.quantity || 0) * Number(entry.pricePerUnit || 0);

  if (billTotal <= 0) return 0;

  const paidAmt = getEntryCreditPaidAmount(entry);
  const remaining = roundMoney(Math.max(0, billTotal - paidAmt));
  return remaining > 0.01 ? remaining : 0;
}

/**
 * Computes a customer's total existing unpaid credit balance across posted Sales Billing invoices
 * (optionally excluding `excludeEntryId` when editing an existing credit invoice in place).
 */
export function getCustomerExistingUnpaidCredit(params: {
  partnerName?: string | null;
  entries?: StockEntry[];
  activeCompanyId?: string;
  excludeEntryId?: string;
}): number {
  const targetKey = normalizeCreditPartnerKey(params.partnerName);
  if (!targetKey) return 0;

  const activeCompanyNorm =
    params.activeCompanyId && params.activeCompanyId !== "all"
      ? String(params.activeCompanyId).trim().toLowerCase()
      : "";

  let total = 0;
  for (const e of params.entries || []) {
    if (!e) continue;
    if (params.excludeEntryId && e.id === params.excludeEntryId) continue;
    if (normalizeCreditPartnerKey(e.partner) !== targetKey) continue;
    if (activeCompanyNorm) {
      const entryComp = String((e as any).companyId || "").trim().toLowerCase();
      if (entryComp && entryComp !== activeCompanyNorm) continue;
    }
    total += getEntryUnpaidCreditBalance(e);
  }
  return roundMoney(total);
}

/** Exact Sales Billing grand total math (items subtotal + discount + proportional GST). */
export function computeSalesCartGrandTotal(
  items: Array<{ subTotal: number; grandTotal: number }>,
  discountVal?: string | number,
  discountType: "flat" | "percent" = "flat"
): number {
  const rawSubtotal = (items || []).reduce((sum, item) => sum + Number(item?.subTotal || 0), 0);
  const rawTax = (items || []).reduce(
    (sum, item) => sum + (Number(item?.grandTotal || 0) - Number(item?.subTotal || 0)),
    0
  );

  let discountAmount = 0;
  const trimmed = String(discountVal ?? "").trim();
  if (trimmed.endsWith("%") || discountType === "percent") {
    const pct = parseFloat(trimmed.replace("%", "")) || 0;
    discountAmount = (rawSubtotal * pct) / 100;
  } else {
    discountAmount = parseFloat(trimmed) || 0;
  }

  discountAmount = Math.max(0, Math.min(rawSubtotal, discountAmount));
  const taxableSubtotal = Math.max(0, rawSubtotal - discountAmount);
  const effectiveTax = rawSubtotal > 0 ? (taxableSubtotal / rawSubtotal) * rawTax : rawTax;
  return roundMoney(Math.max(0, taxableSubtotal + effectiveTax));
}

export interface CustomerCreditLimitEvaluation {
  hasLimit: boolean;
  customerName: string;
  creditLimit: number;
  existingUnpaidCredit: number;
  availableCredit: number;
  proposedCreditAmount: number;
  projectedTotalCredit: number;
  exceeded: boolean;
  exceededBy: number;
  message: string;
}

const fmtMvr = (n: number): string =>
  (Number(n) || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

/**
 * Evaluates whether a proposed Sales Billing credit amount crosses the customer's credit amount limit,
 * accounting for ALL existing unpaid credit balances already owed by that customer.
 *
 * Examples:
 * - Credit Limit = 5,000, Existing Unpaid Credit = 0 -> Max allowed = 5,000 (anything > 5,000 blocked).
 * - Credit Limit = 20,000, Existing Unpaid Credit = 18,000 -> Max allowed = 2,000 (anything > 2,000 blocked).
 */
export function evaluateCustomerCreditLimit(params: {
  customer?: Pick<Customer, "name" | "creditLimitAmount"> | null;
  partnerName?: string | null;
  entries?: StockEntry[];
  activeCompanyId?: string;
  excludeEntryId?: string;
  proposedCreditAmount: number;
}): CustomerCreditLimitEvaluation {
  const customerName = String(params.customer?.name || params.partnerName || "").trim();
  const creditLimit = roundMoney(Math.max(0, Number(params.customer?.creditLimitAmount || 0)));
  const proposedCreditAmount = roundMoney(Math.max(0, Number(params.proposedCreditAmount || 0)));

  if (creditLimit <= 0) {
    return {
      hasLimit: false,
      customerName,
      creditLimit: 0,
      existingUnpaidCredit: 0,
      availableCredit: Infinity,
      proposedCreditAmount,
      projectedTotalCredit: proposedCreditAmount,
      exceeded: false,
      exceededBy: 0,
      message: "",
    };
  }

  const existingUnpaidCredit = getCustomerExistingUnpaidCredit({
    partnerName: customerName,
    entries: params.entries,
    activeCompanyId: params.activeCompanyId,
    excludeEntryId: params.excludeEntryId,
  });
  const availableCredit = roundMoney(Math.max(0, creditLimit - existingUnpaidCredit));
  const projectedTotalCredit = roundMoney(existingUnpaidCredit + proposedCreditAmount);
  const exceeded = proposedCreditAmount > 0.01 && proposedCreditAmount > availableCredit + 0.01;
  const exceededBy = exceeded ? roundMoney(proposedCreditAmount - availableCredit) : 0;

  let message = "";
  if (exceeded) {
    if (existingUnpaidCredit > 0.01) {
      message =
        `Credit Amount Limit Exceeded for ${customerName || "Customer"}! ` +
        `Credit Limit: MVR ${fmtMvr(creditLimit)} | Existing Unpaid Credit: MVR ${fmtMvr(existingUnpaidCredit)} | ` +
        `Available Credit Remaining: MVR ${fmtMvr(availableCredit)}. ` +
        `You entered MVR ${fmtMvr(proposedCreditAmount)} (exceeds limit by MVR ${fmtMvr(exceededBy)}). ` +
        `Maximum credit allowed is MVR ${fmtMvr(availableCredit)}.`;
    } else {
      message =
        `Credit Amount Limit Exceeded for ${customerName || "Customer"}! ` +
        `Entered credit amount MVR ${fmtMvr(proposedCreditAmount)} crosses the customer's credit limit of MVR ${fmtMvr(creditLimit)} ` +
        `by MVR ${fmtMvr(exceededBy)}. Maximum credit allowed is MVR ${fmtMvr(availableCredit)}.`;
    }
  }

  return {
    hasLimit: true,
    customerName,
    creditLimit,
    existingUnpaidCredit,
    availableCredit,
    proposedCreditAmount,
    projectedTotalCredit,
    exceeded,
    exceededBy,
    message,
  };
}
