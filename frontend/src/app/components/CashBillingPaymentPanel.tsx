import React from "react";
import {
  Banknote,
  ArrowLeftRight,
  CreditCard,
  Layers,
  RotateCcw,
  CircleCheck,
} from "lucide-react";
import { fmtAmount } from "../utils/appUtils";
import {
  CASH_BILLING_PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  getSplitTotalAllocated,
  roundMoney,
  type CashBillingSplitMethod,
  type SplitPaymentAmounts,
  type SplitPaymentInputs,
} from "../utils/splitPaymentUtils";

interface CashBillingPaymentPanelProps {
  grandTotal: number;
  splitInputs: SplitPaymentInputs;
  splitAmounts: SplitPaymentAmounts;
  onSplitInputChange: (method: CashBillingSplitMethod, value: string) => void;
  onAutofillMethod: (method: CashBillingSplitMethod) => void;
  onResetSplit: () => void;
  cashManuallyEdited?: boolean;
  compact?: boolean;
}

const METHOD_META: Record<
  CashBillingSplitMethod,
  {
    icon: React.ComponentType<{ size?: number; className?: string }>;
    activeCard: string;
    labelColor: string;
    fillBtn: string;
  }
> = {
  cash: {
    icon: Banknote,
    activeCard: "border-primary/70 bg-primary/8 shadow-xs",
    labelColor: "text-primary",
    fillBtn: "bg-primary/15 hover:bg-primary/25 text-primary border-primary/30",
  },
  transfer: {
    icon: ArrowLeftRight,
    activeCard: "border-blue-500/70 bg-blue-500/8 shadow-xs",
    labelColor: "text-blue-600 dark:text-blue-400",
    fillBtn: "bg-blue-500/15 hover:bg-blue-500/25 text-blue-700 dark:text-blue-300 border-blue-500/30",
  },
  card: {
    icon: CreditCard,
    activeCard: "border-violet-500/70 bg-violet-500/8 shadow-xs",
    labelColor: "text-violet-600 dark:text-violet-400",
    fillBtn: "bg-violet-500/15 hover:bg-violet-500/25 text-violet-700 dark:text-violet-300 border-violet-500/30",
  },
};

export default function CashBillingPaymentPanel({
  grandTotal,
  splitInputs,
  splitAmounts,
  onSplitInputChange,
  onAutofillMethod,
  onResetSplit,
  cashManuallyEdited = false,
  compact = false,
}: CashBillingPaymentPanelProps) {
  const safeGrandTotal = roundMoney(Math.max(0, grandTotal || 0));
  const totalAllocated = getSplitTotalAllocated(splitAmounts);
  const hasAnyEntered = totalAllocated > 0;
  const hasNonCashOrCustomSplit =
    splitAmounts.transfer > 0 || splitAmounts.card > 0 || cashManuallyEdited;
  const diff = roundMoney(safeGrandTotal - totalAllocated);
  const isMatched = hasAnyEntered && safeGrandTotal > 0 && Math.abs(diff) <= 0.05;
  const isOver = hasAnyEntered && diff < -0.05;
  const activeCount = CASH_BILLING_PAYMENT_METHODS.filter((m) => splitAmounts[m] > 0).length;

  return (
    <div
      className={`bg-card border border-border rounded-lg shadow-sm flex-shrink-0 ${
        compact ? "px-2.5 py-1.5 space-y-1" : "p-3.5 space-y-2.5"
      }`}
    >
      {/* Header Row: Title, Live Split Status & Reset */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] tabular-nums font-bold uppercase tracking-wide text-foreground flex items-center gap-1">
            <Layers size={11} className="text-primary shrink-0" />
            Split Payment
          </span>

          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] tabular-nums">
            {safeGrandTotal <= 0 ? (
              <span className="px-1.5 py-0.2 rounded bg-secondary text-muted-foreground text-[10px] font-semibold">
                Add items to enter payment
              </span>
            ) : !hasAnyEntered ? (
              <span className="px-1.5 py-0.2 rounded bg-primary/10 text-primary border border-primary/25 text-[10px] font-bold">
                Default: Full Cash (MVR {fmtAmount(safeGrandTotal)})
              </span>
            ) : (
              <>
                <span className="text-muted-foreground font-semibold">
                  Allocated:{" "}
                  <strong className="text-foreground font-mono">
                    MVR {fmtAmount(totalAllocated)}
                  </strong>{" "}
                  / MVR {fmtAmount(safeGrandTotal)}
                </span>

                {isMatched ? (
                  <span className="px-1.5 py-0.2 rounded bg-primary/15 text-primary border border-primary/30 text-[10px] font-bold inline-flex items-center gap-1">
                    <CircleCheck size={10} />
                    {activeCount > 1
                      ? `Paid (${activeCount} methods)`
                      : splitAmounts.cash > 0
                      ? "Full Cash"
                      : "Paid Fully"}
                  </span>
                ) : isOver ? (
                  <span className="px-1.5 py-0.2 rounded bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30 text-[10px] font-bold">
                    Over by MVR {fmtAmount(Math.abs(diff))}
                  </span>
                ) : (
                  <span className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                    Remaining: MVR {fmtAmount(diff)}
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        {hasNonCashOrCustomSplit && (
          <button
            type="button"
            onClick={onResetSplit}
            className="px-1.5 py-0.5 rounded border border-border bg-secondary/50 hover:bg-secondary text-muted-foreground hover:text-foreground text-[9.5px] tabular-nums font-bold uppercase flex items-center gap-1 transition-colors cursor-pointer"
            title="Reset payment back to 100% Cash"
          >
            <RotateCcw size={10} /> Reset Cash
          </button>
        )}
      </div>

      {/* Direct 3-Method Split Payment Grid: Cash, Transfer, Card */}
      <div
        className="grid grid-cols-1 sm:grid-cols-3 gap-1.5"
        role="group"
        aria-label="Split payment methods for Cash Billing"
      >
        {CASH_BILLING_PAYMENT_METHODS.map((method) => {
          const meta = METHOD_META[method];
          const Icon = meta.icon;
          const numericVal = splitAmounts[method];
          const isPositive = numericVal > 0;
          const fillAmount =
            method === "cash"
              ? roundMoney(Math.max(0, safeGrandTotal - splitAmounts.transfer - splitAmounts.card))
              : !cashManuallyEdited
              ? roundMoney(
                  Math.max(
                    0,
                    safeGrandTotal - (method === "transfer" ? splitAmounts.card : splitAmounts.transfer)
                  )
                )
              : roundMoney(Math.max(0, safeGrandTotal - (totalAllocated - numericVal)));
          const isAlreadyFilled = safeGrandTotal > 0 && Math.abs(fillAmount - numericVal) <= 0.005;
          const fillLabel =
            !isPositive && safeGrandTotal > 0 && Math.abs(fillAmount - safeGrandTotal) <= 0.005
              ? "Full"
              : fillAmount > 0 && !isPositive
              ? `+${fmtAmount(fillAmount, 0)}`
              : "Fill";

          return (
            <div
              key={method}
              className={`rounded-md border transition-colors ${
                compact ? "px-2 py-1 flex items-center gap-1.5" : "p-2"
              } ${
                isPositive ? meta.activeCard : "border-border bg-background/60"
              }`}
            >
              <div className={compact ? "flex items-center gap-1 shrink-0" : "flex items-center justify-between gap-1 mb-1"}>
                <label
                  htmlFor={`cash-split-${method}`}
                  className={`text-[10px] tabular-nums font-bold uppercase flex items-center gap-1 whitespace-nowrap ${
                    isPositive ? meta.labelColor : "text-muted-foreground"
                  }`}
                >
                  <Icon size={11} />
                  <span>{PAYMENT_METHOD_LABELS[method]}</span>
                </label>
                {!compact && (
                  <button
                    type="button"
                    onClick={() => onAutofillMethod(method)}
                    disabled={safeGrandTotal <= 0 || fillAmount <= 0 || isAlreadyFilled}
                    className={`px-1.5 py-0.5 rounded border text-[9px] tabular-nums font-bold uppercase transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${meta.fillBtn}`}
                    title={
                      fillAmount > 0 && !isAlreadyFilled
                        ? `Fill MVR ${fmtAmount(fillAmount)} into ${PAYMENT_METHOD_LABELS[method]}`
                        : `Already allocated`
                    }
                  >
                    {fillLabel}
                  </button>
                )}
              </div>
              <div className="relative flex-1 min-w-0">
                <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[9.5px] font-mono text-muted-foreground pointer-events-none">
                  MVR
                </span>
                <input
                  id={`cash-split-${method}`}
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={splitInputs[method]}
                  onChange={(e) => onSplitInputChange(method, e.target.value)}
                  onFocus={(e) => {
                    const el = e.currentTarget;
                    el.select();
                    setTimeout(() => {
                      if (document.activeElement === el) el.select();
                    }, 0);
                  }}
                  placeholder="0.00"
                  className="w-full pl-8 pr-1.5 py-0.5 text-right font-mono font-bold text-xs border border-border rounded bg-input-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
              {compact && (
                <button
                  type="button"
                  onClick={() => onAutofillMethod(method)}
                  disabled={safeGrandTotal <= 0 || fillAmount <= 0 || isAlreadyFilled}
                  className={`px-1.5 py-0.5 rounded border text-[9px] tabular-nums font-bold uppercase transition-colors cursor-pointer shrink-0 disabled:opacity-35 disabled:cursor-not-allowed ${meta.fillBtn}`}
                  title={
                    fillAmount > 0 && !isAlreadyFilled
                      ? `Fill MVR ${fmtAmount(fillAmount)} into ${PAYMENT_METHOD_LABELS[method]}`
                      : `Already allocated`
                  }
                >
                  {fillLabel}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
