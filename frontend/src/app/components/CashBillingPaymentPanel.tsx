import React from "react";
import {
  Banknote,
  Clock,
  ArrowLeftRight,
  CreditCard,
  Layers,
  RotateCcw,
  CircleCheck,
  AlertTriangle,
} from "lucide-react";
import type { Customer } from "../types";
import {
  CASH_BILLING_PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  getSplitTotalAllocated,
  roundMoney,
  type PaymentMethod,
  type SplitPaymentAmounts,
  type SplitPaymentInputs,
} from "../utils/splitPaymentUtils";
import { DDMMYYYYDateInput } from "./SharedWidgets";

interface CashBillingPaymentPanelProps {
  grandTotal: number;
  splitInputs: SplitPaymentInputs;
  splitAmounts: SplitPaymentAmounts;
  onSplitInputChange: (method: PaymentMethod, value: string) => void;
  onAutofillMethod: (method: PaymentMethod) => void;
  onResetSplit: () => void;
  dueDate: string;
  setDueDate: (val: string) => void;
  activeCustomer: Customer | null;
  dueDateInputRef?: React.RefObject<HTMLInputElement | null>;
  compact?: boolean;
}

const METHOD_META: Record<
  PaymentMethod,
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
  credit: {
    icon: Clock,
    activeCard: "border-amber-500/70 bg-amber-500/8 shadow-xs",
    labelColor: "text-amber-600 dark:text-amber-400",
    fillBtn: "bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border-amber-500/30",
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
  dueDate,
  setDueDate,
  activeCustomer,
  dueDateInputRef,
  compact = false,
}: CashBillingPaymentPanelProps) {
  const safeGrandTotal = roundMoney(Math.max(0, grandTotal || 0));
  const totalAllocated = getSplitTotalAllocated(splitAmounts);
  const hasAnyEntered = totalAllocated > 0;
  const diff = roundMoney(safeGrandTotal - totalAllocated);
  const isMatched = hasAnyEntered && safeGrandTotal > 0 && Math.abs(diff) <= 0.05;
  const isOver = hasAnyEntered && diff < -0.05;
  const activeCount = CASH_BILLING_PAYMENT_METHODS.filter((m) => splitAmounts[m] > 0).length;

  const creditPortion = roundMoney(splitAmounts.credit);
  const nonCreditPaid = roundMoney(splitAmounts.cash + splitAmounts.transfer + splitAmounts.card);
  const showCreditControls = creditPortion > 0;
  const creditLimitAmount = Number(activeCustomer?.creditLimitAmount || 0);
  const isCreditLimitExceeded = creditLimitAmount > 0 && creditPortion > creditLimitAmount;

  return (
    <div
      className={`bg-card border border-border rounded-lg shadow-sm flex-shrink-0 ${
        compact ? "px-3 py-2 space-y-2" : "p-3.5 space-y-2.5"
      }`}
    >
      {/* Header Row: Title, Live Split Status & Reset */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] tabular-nums font-bold uppercase tracking-wide text-foreground flex items-center gap-1.5">
            <Layers size={12} className="text-primary shrink-0" />
            Split Payment (Cash Billing)
          </span>

          <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
            {safeGrandTotal <= 0 ? (
              <span className="px-2 py-0.5 rounded bg-secondary text-muted-foreground text-[10px] font-semibold">
                Add items to enter payment amounts
              </span>
            ) : !hasAnyEntered ? (
              <span className="px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/25 text-[10px] font-bold">
                Default: Full Cash (MVR {safeGrandTotal.toFixed(2)}) — or enter split amounts below
              </span>
            ) : (
              <>
                <span className="text-muted-foreground font-semibold">
                  Paid / Allocated:{" "}
                  <strong className="text-foreground font-mono">
                    MVR {totalAllocated.toFixed(2)}
                  </strong>{" "}
                  / MVR {safeGrandTotal.toFixed(2)}
                </span>

                {isMatched ? (
                  <span className="px-2 py-0.5 rounded bg-primary/15 text-primary border border-primary/30 text-[10px] font-bold inline-flex items-center gap-1">
                    <CircleCheck size={11} />
                    {creditPortion > 0
                      ? `Balanced (Paid MVR ${nonCreditPaid.toFixed(2)} + Credit MVR ${creditPortion.toFixed(2)})`
                      : activeCount > 1
                      ? `Paid Fully (${activeCount} methods)`
                      : "Paid Fully"}
                  </span>
                ) : isOver ? (
                  <span className="px-2 py-0.5 rounded bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30 text-[10px] font-bold">
                    Over by MVR {Math.abs(diff).toFixed(2)}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                    Remaining: MVR {diff.toFixed(2)}
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        {hasAnyEntered && (
          <button
            type="button"
            onClick={onResetSplit}
            className="px-2 py-1 rounded-md border border-border bg-secondary/50 hover:bg-secondary text-muted-foreground hover:text-foreground text-[10px] tabular-nums font-bold uppercase flex items-center gap-1 transition-colors cursor-pointer"
            title="Clear all 4 split payment amounts"
          >
            <RotateCcw size={11} /> Clear Split
          </button>
        )}
      </div>

      {/* Direct 4-Method Split Payment Grid: Cash, Credit, Transfer, Card */}
      <div
        className="grid grid-cols-2 lg:grid-cols-4 gap-2"
        role="group"
        aria-label="Split payment methods for Cash Billing"
      >
        {CASH_BILLING_PAYMENT_METHODS.map((method) => {
          const meta = METHOD_META[method];
          const Icon = meta.icon;
          const numericVal = splitAmounts[method];
          const isPositive = numericVal > 0;
          const fillAmount = roundMoney(
            Math.max(0, safeGrandTotal - (totalAllocated - numericVal))
          );

          return (
            <div
              key={method}
              className={`rounded-lg border p-2 transition-colors ${
                isPositive ? meta.activeCard : "border-border bg-background/60"
              }`}
            >
              <div className="flex items-center justify-between gap-1 mb-1">
                <label
                  htmlFor={`cash-split-${method}`}
                  className={`text-[10px] tabular-nums font-bold uppercase flex items-center gap-1 ${
                    isPositive ? meta.labelColor : "text-muted-foreground"
                  }`}
                >
                  <Icon size={11} />
                  <span>{PAYMENT_METHOD_LABELS[method]}</span>
                </label>
                <button
                  type="button"
                  onClick={() => onAutofillMethod(method)}
                  disabled={safeGrandTotal <= 0 || fillAmount <= 0}
                  className={`px-1.5 py-0.5 rounded border text-[9px] tabular-nums font-bold uppercase transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${meta.fillBtn}`}
                  title={
                    fillAmount > 0
                      ? `Fill MVR ${fillAmount.toFixed(2)} into ${PAYMENT_METHOD_LABELS[method]}`
                      : `No remaining balance to fill`
                  }
                >
                  {!hasAnyEntered && safeGrandTotal > 0
                    ? "Full"
                    : fillAmount > 0 && !isPositive
                    ? `+${fillAmount.toFixed(0)}`
                    : "Fill"}
                </button>
              </div>
              <div className="relative">
                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-muted-foreground pointer-events-none">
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
                  placeholder="0.00"
                  className="w-full pl-9 pr-2 py-1 text-right font-mono font-bold text-xs border border-border rounded-md bg-input-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Credit Due Date & Limit Warning when Credit portion > 0 inside Split Payment */}
      {showCreditControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/60">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] tabular-nums font-bold uppercase text-amber-600 dark:text-amber-400">
              Credit Due Date (Credit Part: MVR {creditPortion.toFixed(2)})
            </span>
            <DDMMYYYYDateInput
              inputRef={dueDateInputRef}
              value={dueDate}
              onChange={setDueDate}
              className="w-36 px-2 py-1 border border-amber-500/40 rounded-md bg-input-background text-foreground text-xs tabular-nums font-bold"
            />
            {activeCustomer?.creditLimitDays ? (
              <span className="text-[9px] tabular-nums font-bold text-amber-600 dark:text-amber-400 bg-amber-500/15 px-1.5 py-0.5 rounded border border-amber-500/30">
                +{activeCustomer.creditLimitDays}d Terms
              </span>
            ) : null}
          </div>

          {isCreditLimitExceeded && (
            <div className="px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/30 text-[10px] tabular-nums font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
              <AlertTriangle size={12} className="shrink-0" />
              <span>
                Credit MVR {creditPortion.toFixed(2)} exceeds limit MVR{" "}
                {new Intl.NumberFormat("en-US").format(creditLimitAmount)}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
