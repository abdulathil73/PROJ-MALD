export type PaymentMethod = "cash" | "credit" | "transfer" | "card";

export const CASH_BILLING_PAYMENT_METHODS: readonly PaymentMethod[] = [
  "cash",
  "credit",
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
  credit: number;
  transfer: number;
  card: number;
}

export interface SplitPaymentInputs {
  cash: string;
  credit: string;
  transfer: string;
  card: string;
}

export const EMPTY_SPLIT_PAYMENTS: SplitPaymentAmounts = {
  cash: 0,
  credit: 0,
  transfer: 0,
  card: 0,
};

export const EMPTY_SPLIT_PAYMENT_INPUTS: SplitPaymentInputs = {
  cash: "",
  credit: "",
  transfer: "",
  card: "",
};

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * 4-method split payment (Cash, Credit, Transfer, Card) is strictly enabled ONLY
 * in Sales Billing while in Cash billing mode.
 */
export function isCashSalesBillingMode(
  transactionType: string | undefined,
  paymentType: string | undefined
): boolean {
  return transactionType === "billing" && paymentType === "cash";
}

export function parseSplitPaymentInputs(inputs: SplitPaymentInputs): SplitPaymentAmounts {
  const parse = (raw: string): number => {
    const n = parseFloat(String(raw || "").trim());
    if (!Number.isFinite(n) || n < 0) return 0;
    return roundMoney(n);
  };
  return {
    cash: parse(inputs.cash),
    credit: parse(inputs.credit),
    transfer: parse(inputs.transfer),
    card: parse(inputs.card),
  };
}

export function getSplitTotalAllocated(amounts: SplitPaymentAmounts): number {
  return roundMoney(
    Number(amounts.cash || 0) +
      Number(amounts.credit || 0) +
      Number(amounts.transfer || 0) +
      Number(amounts.card || 0)
  );
}

export function computeAutofillSplitAmount(
  amounts: SplitPaymentAmounts,
  method: PaymentMethod,
  grandTotal: number
): number {
  const others = CASH_BILLING_PAYMENT_METHODS.reduce(
    (sum, m) => (m === method ? sum : sum + Number(amounts[m] || 0)),
    0
  );
  return roundMoney(Math.max(0, roundMoney(grandTotal) - roundMoney(others)));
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
 * - Inside Sales Billing (Cash): directly uses the 4 split amounts (Cash, Credit, Transfer, Card).
 *   - If all 4 inputs are empty (0), defaults to 100% Cash for fast checkout.
 *   - If any amount is entered across Cash / Credit / Transfer / Card, the sum MUST equal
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

  const sanitized: SplitPaymentAmounts = {
    cash: roundMoney(Number(params.splitPayments.cash || 0)),
    credit: roundMoney(Number(params.splitPayments.credit || 0)),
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
    const diffMsg =
      remaining > 0
        ? `Remaining MVR ${remaining.toFixed(2)} is still unpaid.`
        : `Overpaid by MVR ${Math.abs(remaining).toFixed(2)}.`;
    return {
      payments,
      effectivePaymentType: sanitized.credit > 0 ? "credit" : "cash",
      creditAmount: sanitized.credit,
      nonCreditPaidAmount: roundMoney(sanitized.cash + sanitized.transfer + sanitized.card),
      isPaid: false,
      totalAllocated,
      remaining,
      isValid: false,
      error: `Split payment mismatch! ${diffMsg} Total entered: MVR ${totalAllocated.toFixed(2)}, Bill Total: MVR ${grandTotal.toFixed(2)}.`,
    };
  }

  const creditAmount = sanitized.credit;
  const nonCreditPaidAmount = roundMoney(sanitized.cash + sanitized.transfer + sanitized.card);

  let effectivePaymentType: PaymentMethod = "cash";
  if (creditAmount > 0) {
    effectivePaymentType = "credit";
  } else if (payments.length === 1) {
    effectivePaymentType = payments[0].method;
  } else if (sanitized.cash > 0) {
    effectivePaymentType = "cash";
  } else if (payments.length > 0) {
    effectivePaymentType = payments[0].method;
  }

  const isPaid = creditAmount <= 0.01 && (grandTotal === 0 || nonCreditPaidAmount >= grandTotal - 0.05);

  return {
    payments,
    effectivePaymentType,
    creditAmount,
    nonCreditPaidAmount,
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
  if (normalized.length > 1) {
    const inputs: SplitPaymentInputs = { ...EMPTY_SPLIT_PAYMENT_INPUTS };
    for (const p of normalized) {
      const prev = parseFloat(inputs[p.method] || "0") || 0;
      inputs[p.method] = roundMoney(prev + p.amount).toFixed(2);
    }
    return {
      billingMode: "cash",
      splitInputs: inputs,
    };
  }

  const singleMethodRaw = (normalized[0]?.method || entry.paymentType || "cash").toLowerCase();
  if (singleMethodRaw === "credit") {
    return {
      billingMode: "credit",
      splitInputs: { ...EMPTY_SPLIT_PAYMENT_INPUTS },
    };
  }

  const singleMethod: PaymentMethod =
    singleMethodRaw === "transfer" || singleMethodRaw === "card" ? singleMethodRaw : "cash";
  const singleAmt = roundMoney(Number(normalized[0]?.amount || entry.grandTotal || 0));
  const inputs: SplitPaymentInputs = { ...EMPTY_SPLIT_PAYMENT_INPUTS };
  if (singleAmt > 0 && (singleMethod === "transfer" || singleMethod === "card")) {
    inputs[singleMethod] = singleAmt.toFixed(2);
  }
  return {
    billingMode: "cash",
    splitInputs: inputs,
  };
}
