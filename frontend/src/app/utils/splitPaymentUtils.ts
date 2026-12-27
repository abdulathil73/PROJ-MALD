export type PaymentMethod = "cash" | "credit" | "transfer" | "card";
export type CashBillingSplitMethod = "cash" | "transfer" | "card";

export const CASH_BILLING_PAYMENT_METHODS: readonly CashBillingSplitMethod[] = [
  "cash",
  "transfer",
  "card",
] as const;

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  credit: "Credit",
  transfer: "Transfer",
  card: "Card",
};

export interface PaymentAllocation {
  method: PaymentMethod;
  amount: number;
}

export interface SplitPaymentAmounts {
  cash: number;
  transfer: number;
  card: number;
  credit?: number;
}

export interface SplitPaymentInputs {
  cash: string;
  transfer: string;
  card: string;
  credit?: string;
}

export const EMPTY_SPLIT_PAYMENTS: SplitPaymentAmounts = {
  cash: 0,
  transfer: 0,
  card: 0,
};

export const EMPTY_SPLIT_PAYMENT_INPUTS: SplitPaymentInputs = {
  cash: "",
  transfer: "",
  card: "",
};

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * 3-method split payment (Cash, Transfer, Card) is strictly enabled ONLY
 * in Sales Billing while in Cash billing mode.
 */
export function isCashSalesBillingMode(
  transactionType: string | undefined,
  paymentType: string | undefined
): boolean {
  return transactionType === "billing" && paymentType === "cash";
}

export function parseSplitPaymentInputs(inputs: SplitPaymentInputs): SplitPaymentAmounts {
  const parse = (raw?: string): number => {
    const n = parseFloat(String(raw || "").trim());
    if (!Number.isFinite(n) || n < 0) return 0;
    return roundMoney(n);
  };
  return {
    cash: parse(inputs?.cash),
    transfer: parse(inputs?.transfer),
    card: parse(inputs?.card),
  };
}

export function getSplitTotalAllocated(amounts: SplitPaymentAmounts): number {
  return roundMoney(
    Number(amounts.cash || 0) +
      Number(amounts.transfer || 0) +
      Number(amounts.card || 0)
  );
}

export function computeAutofillSplitAmount(
  amounts: SplitPaymentAmounts,
  method: CashBillingSplitMethod,
  grandTotal: number
): number {
  const others = CASH_BILLING_PAYMENT_METHODS.reduce(
    (sum, m) => (m === method ? sum : sum + Number(amounts[m] || 0)),
    0
  );
  return roundMoney(Math.max(0, roundMoney(grandTotal) - roundMoney(others)));
}

/**
 * Reconciles Cash Billing split inputs so Cash automatically receives the
 * remaining bill total after Transfer and Card:
 *   cash = max(0, grandTotal - transfer - card)
 * Example: bill 1000 -> cash 1000.00; transfer 300 -> cash 700.00; card 200 -> cash 500.00.
 */
export function reconcileCashAutoTally(
  inputs: SplitPaymentInputs,
  grandTotal: number
): SplitPaymentInputs {
  const safeTotal = roundMoney(Math.max(0, Number(grandTotal || 0)));
  if (safeTotal <= 0) {
    return { ...EMPTY_SPLIT_PAYMENT_INPUTS };
  }
  const parsed = parseSplitPaymentInputs(inputs);
  const cashRemainder = roundMoney(Math.max(0, safeTotal - parsed.transfer - parsed.card));
  return {
    cash: cashRemainder > 0 ? cashRemainder.toFixed(2) : "",
    transfer: inputs?.transfer || "",
    card: inputs?.card || "",
  };
}

/**
 * Applies a user edit to a Cash Billing split payment input:
 * - Editing `transfer` or `card` keeps the exact typed text and automatically
 *   tallies `cash = max(0, grandTotal - transfer - card)`.
 * - Editing `cash` directly keeps the user's manual Cash entry untouched.
 */
export function applyCashBillingSplitChange(
  prev: SplitPaymentInputs,
  method: CashBillingSplitMethod,
  rawValue: string,
  grandTotal: number
): SplitPaymentInputs {
  const sanitized = rawValue === "" ? "" : rawValue.replace(/[^0-9.]/g, "");
  const next: SplitPaymentInputs = {
    cash: prev?.cash || "",
    transfer: prev?.transfer || "",
    card: prev?.card || "",
    [method]: sanitized,
  };
  if (method === "cash") {
    return next;
  }
  return reconcileCashAutoTally(next, grandTotal);
}

/**
 * Applies a Fill / Full button click for a payment method in Cash Billing:
 * - `cash`: sets Cash to the exact remaining balance after Transfer + Card.
 * - `transfer` / `card`: when Cash is auto-tallied (`!cashManuallyEdited`), fills the
 *   remaining non-cash portion (`grandTotal - otherNonCash`) and auto-tallies Cash to 0;
 *   when Cash was manually typed, fills the unallocated balance without changing Cash.
 */
export function applyCashBillingAutofill(
  prev: SplitPaymentInputs,
  method: CashBillingSplitMethod,
  grandTotal: number,
  cashManuallyEdited = false
): SplitPaymentInputs {
  const safeTotal = roundMoney(Math.max(0, Number(grandTotal || 0)));
  if (safeTotal <= 0) {
    return { ...EMPTY_SPLIT_PAYMENT_INPUTS };
  }
  if (method === "cash") {
    return reconcileCashAutoTally(prev, safeTotal);
  }
  const parsed = parseSplitPaymentInputs(prev);
  if (cashManuallyEdited) {
    const remainder = computeAutofillSplitAmount(parsed, method, safeTotal);
    return {
      cash: prev?.cash || "",
      transfer: prev?.transfer || "",
      card: prev?.card || "",
      [method]: remainder > 0 ? remainder.toFixed(2) : "",
    };
  }
  const otherNonCash = method === "transfer" ? parsed.card : parsed.transfer;
  const fillAmt = roundMoney(Math.max(0, safeTotal - otherNonCash));
  const next: SplitPaymentInputs = {
    cash: prev?.cash || "",
    transfer: prev?.transfer || "",
    card: prev?.card || "",
    [method]: fillAmt > 0 ? fillAmt.toFixed(2) : "",
  };
  return reconcileCashAutoTally(next, safeTotal);
}

export interface ResolvedBillingPayment {
  payments: PaymentAllocation[];
  effectivePaymentType: PaymentMethod;
  creditAmount: number;
  nonCreditPaidAmount: number;
  isPaid: boolean;
  totalAllocated: number;
  remaining: number;
  isValid: boolean;
  error?: string;
}

/**
 * Resolves billing payment allocations:
 * - Outside Sales Billing (Cash): uses pure single `paymentType` (ignores split inputs).
 * - Inside Sales Billing (Cash): directly uses the 3 split amounts (Cash, Transfer, Card).
 *   - If all 3 inputs are empty (0), defaults to 100% Cash for fast checkout.
 *   - If any amount is entered across Cash / Transfer / Card, the sum MUST equal
 *     `grandTotal` (within 0.05 MVR rounding tolerance) so the bill is fully allocated.
 */
export function resolveBillingPayments(params: {
  transactionType: string;
  paymentType: PaymentMethod;
  splitPayments: SplitPaymentAmounts;
  grandTotal: number;
}): ResolvedBillingPayment {
  const grandTotal = roundMoney(Math.max(0, Number(params.grandTotal || 0)));
  const cashBillingActive = isCashSalesBillingMode(params.transactionType, params.paymentType);

  if (!cashBillingActive) {
    const method = params.paymentType || "cash";
    const creditAmount = method === "credit" ? grandTotal : 0;
    const nonCreditPaidAmount = method === "credit" ? 0 : grandTotal;
    return {
      payments: grandTotal > 0 ? [{ method, amount: grandTotal }] : [],
      effectivePaymentType: method,
      creditAmount,
      nonCreditPaidAmount,
      isPaid: method !== "credit" && grandTotal > 0,
      totalAllocated: grandTotal,
      remaining: 0,
      isValid: true,
    };
  }

  const sanitized: Record<CashBillingSplitMethod, number> = {
    cash: roundMoney(Number(params.splitPayments.cash || 0)),
    transfer: roundMoney(Number(params.splitPayments.transfer || 0)),
    card: roundMoney(Number(params.splitPayments.card || 0)),
  };

  for (const m of CASH_BILLING_PAYMENT_METHODS) {
    if (sanitized[m] < 0) {
      return {
        payments: [],
        effectivePaymentType: "cash",
        creditAmount: 0,
        nonCreditPaidAmount: 0,
        isPaid: false,
        totalAllocated: 0,
        remaining: grandTotal,
        isValid: false,
        error: `${PAYMENT_METHOD_LABELS[m]} payment amount cannot be negative.`,
      };
    }
  }

  const payments: PaymentAllocation[] = CASH_BILLING_PAYMENT_METHODS
    .map((method) => ({ method, amount: sanitized[method] }))
    .filter((p) => p.amount > 0);

  // If no split amount was entered in Cash Billing, default to 100% Cash.
  if (payments.length === 0) {
    return {
      payments: grandTotal > 0 ? [{ method: "cash", amount: grandTotal }] : [],
      effectivePaymentType: "cash",
      creditAmount: 0,
      nonCreditPaidAmount: grandTotal,
      isPaid: grandTotal > 0,
      totalAllocated: grandTotal,
      remaining: 0,
      isValid: true,
    };
  }

  const totalAllocated = getSplitTotalAllocated(sanitized);
  const remaining = roundMoney(grandTotal - totalAllocated);

  if (Math.abs(totalAllocated - grandTotal) > 0.05) {
    const fmtM = (v: number) =>
      v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const diffMsg =
      remaining > 0
        ? `Remaining MVR ${fmtM(remaining)} is still unpaid.`
        : `Overpaid by MVR ${fmtM(Math.abs(remaining))}.`;
    return {
      payments,
      effectivePaymentType: "cash",
      creditAmount: 0,
      nonCreditPaidAmount: totalAllocated,
      isPaid: false,
      totalAllocated,
      remaining,
      isValid: false,
      error: `Split payment mismatch! ${diffMsg} Total entered: MVR ${fmtM(totalAllocated)}, Bill Total: MVR ${fmtM(grandTotal)}.`,
    };
  }

  let effectivePaymentType: PaymentMethod = "cash";
  if (payments.length === 1) {
    effectivePaymentType = payments[0].method;
  } else if (sanitized.cash > 0) {
    effectivePaymentType = "cash";
  } else if (payments.length > 0) {
    effectivePaymentType = payments[0].method;
  }

  const isPaid = grandTotal === 0 || totalAllocated >= grandTotal - 0.05;

  return {
    payments,
    effectivePaymentType,
    creditAmount: 0,
    nonCreditPaidAmount: totalAllocated,
    isPaid,
    totalAllocated,
    remaining: 0,
    isValid: true,
  };
}

/**
 * Returns the total amount already paid against a sales invoice, including
 * upfront non-credit split payments (Cash / Transfer / Card) without double-counting
 * subsequent receipt-voucher credit payments stored in `entry.paidAmount`.
 */
export function getEntryCreditPaidAmount(entry: {
  paidAmount?: number;
  payments?: { method: string; amount: number }[];
  paymentType?: string;
}): number {
  const recordedPaid = Number(entry?.paidAmount || 0);
  const upfrontNonCredit = Array.isArray(entry?.payments)
    ? roundMoney(
        entry.payments
          .filter((p) => p && String(p.method || "").toLowerCase() !== "credit" && Number(p.amount) > 0)
          .reduce((sum, p) => sum + Number(p.amount || 0), 0)
      )
    : 0;
  return roundMoney(Math.max(recordedPaid, upfrontNonCredit));
}

export function getNormalizedEntryPayments(entry: {
  paymentType?: string;
  payments?: { method: string; amount: number }[];
}): PaymentAllocation[] {
  if (!Array.isArray(entry?.payments) || entry.payments.length === 0) return [];
  return entry.payments
    .filter((p) => p && Number(p.amount) > 0)
    .map((p) => {
      const m = String(p.method || "cash").toLowerCase();
      const method: PaymentMethod =
        m === "credit" || m === "transfer" || m === "card" || m === "cash" ? m : "cash";
      return { method, amount: roundMoney(Number(p.amount)) };
    });
}

export function hydrateCashBillingPaymentState(entry: {
  paymentType?: string;
  payments?: { method: string; amount: number }[];
  grandTotal?: number;
}): {
  billingMode: "cash" | "credit";
  splitInputs: SplitPaymentInputs;
} {
  const normalized = getNormalizedEntryPayments(entry);
  const cashSplitOnly = normalized.filter(
    (p): p is { method: CashBillingSplitMethod; amount: number } =>
      p.method === "cash" || p.method === "transfer" || p.method === "card"
  );

  if (cashSplitOnly.length > 1) {
    const inputs: SplitPaymentInputs = { ...EMPTY_SPLIT_PAYMENT_INPUTS };
    for (const p of cashSplitOnly) {
      const prev = parseFloat(inputs[p.method] || "0") || 0;
      inputs[p.method] = roundMoney(prev + p.amount).toFixed(2);
    }
    return {
      billingMode: "cash",
      splitInputs: inputs,
    };
  }

  const singleMethodRaw = (normalized[0]?.method || entry.paymentType || "cash").toLowerCase();
  if (singleMethodRaw === "credit" && cashSplitOnly.length === 0) {
    return {
      billingMode: "credit",
      splitInputs: { ...EMPTY_SPLIT_PAYMENT_INPUTS },
    };
  }

  const target = cashSplitOnly[0];
  const singleMethod: CashBillingSplitMethod =
    target?.method ||
    (singleMethodRaw === "transfer" || singleMethodRaw === "card" ? singleMethodRaw : "cash");
  const singleAmt = roundMoney(Number(target?.amount || entry.grandTotal || 0));
  const inputs: SplitPaymentInputs = { ...EMPTY_SPLIT_PAYMENT_INPUTS };
  if (singleAmt > 0 && (singleMethod === "transfer" || singleMethod === "card")) {
    inputs[singleMethod] = singleAmt.toFixed(2);
  }
  return {
    billingMode: "cash",
    splitInputs: inputs,
  };
}

const CASH_ONLY_CUSTOMER_NAMES = new Set([
  "cash",
  "cash customer",
  "cash sale",
  "cash sales",
  "counter cash",
  "walk-in",
  "walk-in customer",
  "walkin",
  "walkin customer",
  "cash a/c",
  "cash account",
]);

/** Returns true when the customer name represents a Cash-only / walk-in customer (e.g. "CASH"). */
export function isCashOnlyCustomerName(partnerName?: string | null): boolean {
  const normalized = String(partnerName || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  if (!normalized) return false;
  return CASH_ONLY_CUSTOMER_NAMES.has(normalized);
}

/** Returns true if an entry represents a posted Cash (non-credit) Sales Billing invoice. */
export function isCashBillingEntry(
  entry?: {
    type?: string;
    subType?: string;
    paymentType?: string;
    payments?: { method?: string; amount?: number }[];
  } | null
): boolean {
  if (!entry) return false;
  if (entry.type && entry.type !== "out") return false;
  const sub = String(entry.subType || "").trim().toLowerCase();
  const isBilling = !sub || sub === "billing" || sub === "sales";
  if (!isBilling) return false;
  if (String(entry.paymentType || "").trim().toLowerCase() === "credit") return false;
  if (
    Array.isArray(entry.payments) &&
    entry.payments.some(
      (p) => p && String(p.method || "").trim().toLowerCase() === "credit" && Number(p.amount) > 0
    )
  ) {
    return false;
  }
  return true;
}

export interface SalesBillingCashLockResult {
  locked: boolean;
  reason: "cash_customer" | "cash_invoice_edit" | null;
  message: string;
}

/**
 * Determines whether Sales Billing must stay strictly in Cash mode (no Credit allowed):
 * 1. Customer is a Cash-only customer (e.g. "CASH") -> Cash invoices only, never Credit.
 * 2. Editing an existing posted Cash Sales Invoice -> can edit products, qty, rates, splits, etc.,
 *    but cannot change Cash to Credit.
 */
export function isSalesBillingCashLocked(params: {
  transactionType?: string;
  partnerName?: string | null;
  editingEntry?: {
    type?: string;
    subType?: string;
    paymentType?: string;
    partner?: string;
    payments?: { method?: string; amount?: number }[];
  } | null;
}): SalesBillingCashLockResult {
  const tx = String(params.transactionType || "billing").trim().toLowerCase();
  if (tx !== "billing" && tx !== "sales" && tx !== "") {
    return { locked: false, reason: null, message: "" };
  }

  if (isCashOnlyCustomerName(params.partnerName)) {
    const label = String(params.partnerName || "CASH").trim();
    return {
      locked: true,
      reason: "cash_customer",
      message: `Customer "${label}" accepts Cash invoices only — Credit billing is not allowed.`,
    };
  }

  if (params.editingEntry && isCashBillingEntry(params.editingEntry)) {
    return {
      locked: true,
      reason: "cash_invoice_edit",
      message:
        "Cash invoices cannot be changed to Credit. You can edit products, quantities, rates, or Cash/Card/Transfer payments, but the invoice must stay Cash.",
    };
  }

  return { locked: false, reason: null, message: "" };
}
