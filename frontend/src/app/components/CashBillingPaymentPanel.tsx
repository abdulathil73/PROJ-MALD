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
  isSplitPayment: boolean;
  onToggleSplitPayment: (split: boolean) => void;
  cashSingleMethod: PaymentMethod;
  onSelectSingleMethod: (method: PaymentMethod) => void;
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
    activeBtn: string;
    activeCard: string;
    labelColor: string;
    fillBtn: string;
  }
> = {
  cash: {
    icon: Banknote,
    activeBtn: "bg-primary text-white border-primary shadow-sm",
    activeCard: "border-primary/60 bg-primary/5",
    labelColor: "text-primary",
    fillBtn: "bg-primary/15 hover:bg-primary/25 text-primary border-primary/30",
  },
  credit: {
    icon: Clock,
    activeBtn: "bg-amber-600 text-white border-amber-600 shadow-sm",
    activeCard: "border-amber-500/60 bg-amber-500/5",
    labelColor: "text-amber-600 dark:text-amber-400",
    fillBtn: "bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  transfer: {
    icon: ArrowLeftRight,
    activeBtn: "bg-blue-600 text-white border-blue-600 shadow-sm",
    activeCard: "border-blue-500/60 bg-blue-500/5",
    labelColor: "text-blue-600 dark:text-blue-400",
    fillBtn: "bg-blue-500/15 hover:bg-blue-500/25 text-blue-700 dark:text-blue-300 border-blue-500/30",
  },
  card: {
    icon: CreditCard,
    activeBtn: "bg-violet-600 text-white border-violet-600 shadow-sm",
    activeCard: "border-violet-500/60 bg-violet-500/5",
    labelColor: "text-violet-600 dark:text-violet-400",
    fillBtn: "bg-violet-500/15 hover:bg-violet-500/25 text-violet-700 dark:text-violet-300 border-violet-500/30",
  },
};

export default function CashBillingPaymentPanel({
  grandTotal,
  isSplitPayment,
  onToggleSplitPayment,
  cashSingleMethod,
  onSelectSingleMethod,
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
  const diff = roundMoney(safeGrandTotal - totalAllocated);
  const isMatched = safeGrandTotal > 0 && Math.abs(diff) <= 0.05;
  const isOver = diff < -0.05;

  const creditPortion = isSplitPayment
    ? roundMoney(splitAmounts.credit)
    : cashSingleMethod === "credit"
    ? safeGrandTotal
    : 0;
  const showCreditControls = creditPortion > 0 || (!isSplitPayment && cashSingleMethod === "credit");
  const creditLimitAmount = Number(activeCustomer?.creditLimitAmount || 0);
  const isCreditLimitExceeded = creditLimitAmount > 0 && creditPortion > creditLimitAmount;

  return (
    <div
      className={`bg-card border border-border rounded-lg shadow-sm flex-shrink-0 ${
        compact ? "px-3 py-2 space-y-2" : "p-3.5 space-y-2.5"
      }`}
    >
      {/* Header Row: Title, Quick 4-Method Pills (when Single), Split Toggle & Live Allocation Status */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] tabular-nums font-bold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
            <Layers size={12} className="text-primary shrink-0" />
            Payment Methods (Cash Billing)
          </span>

          {!isSplitPayment ? (
            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label="Select Cash Billing payment method"
            >
              {CASH_BILLING_PAYMENT_METHODS.map((method) => {
                const meta = METHOD_META[method];
                const Icon = meta.icon;
                const isActive = cashSingleMethod === method;
                return (
                  <button
                    key={method}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onSelectSingleMethod(method)}
                    className={`px-2.5 py-1 rounded-md border text-[11px] tabular-nums font-bold uppercase transition-all flex items-center gap-1.5 cursor-pointer ${
                      isActive
                        ? meta.activeBtn
                        : "bg-secondary/50 text-muted-foreground border-border hover:bg-secondary hover:text-foreground"
                    }`}
                  >
                    <Icon size={12} />
                    <span>{PAYMENT_METHOD_LABELS[method]}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
              <span className="px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/25 font-bold uppercase text-[10px]">
                Multiple Payment
              </span>
              <span className="text-muted-foreground font-semibold">
                Allocated:{" "}
                <strong className="text-foreground font-mono">
                  MVR {totalAllocated.toFixed(2)}
                </strong>{" "}
                / MVR {safeGrandTotal.toFixed(2)}
              </span>
              {safeGrandTotal <= 0 ? (
                <span className="px-2 py-0.5 rounded bg-secondary text-muted-foreground text-[10px] font-semibold">
                  Add items to split
                </span>
              ) : isMatched ? (
                <span className="px-2 py-0.5 rounded bg-primary/15 text-primary border border-primary/30 text-[10px] font-bold inline-flex items-center gap-1">
                  <CircleCheck size={11} /> Balanced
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
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isSplitPayment && (
            <button
              type="button"
              onClick={onResetSplit}
              className="px-2 py-1 rounded-md border border-border bg-secondary/50 hover:bg-secondary text-muted-foreground hover:text-foreground text-[10px] tabular-nums font-bold uppercase flex items-center gap-1 transition-colors cursor-pointer"
              title="Clear all split payment amounts"
            >
              <RotateCcw size={11} /> Reset
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleSplitPayment(!isSplitPayment)}
            aria-pressed={isSplitPayment}
            className={`px-2.5 py-1 rounded-md border text-[10px] tabular-nums font-bold uppercase flex items-center gap-1.5 transition-all cursor-pointer ${
              isSplitPayment
                ? "bg-foreground text-background border-foreground hover:opacity-90"
                : "bg-primary/10 hover:bg-primary/20 text-primary border-primary/30"
            }`}
          >
            <Layers size={11} />
            <span>{isSplitPayment ? "Use Single Method" : "Multiple Payment (Split)"}</span>
          </button>
        </div>
      </div>

      {/* 4-Method Split Input Grid (Cash, Credit, Transfer, Card) */}
      {isSplitPayment && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {CASH_BILLING_PAYMENT_METHODS.map((method) => {
            const meta = METHOD_META[method];
            const Icon = meta.icon;
            const numericVal = splitAmounts[method];
            const isPositive = numericVal > 0;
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
                    disabled={safeGrandTotal <= 0}
                    className={`px-1.5 py-0.5 rounded border text-[9px] tabular-nums font-bold uppercase transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${meta.fillBtn}`}
                    title={`Fill remaining balance into ${PAYMENT_METHOD_LABELS[method]}`}
                  >
                    Fill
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
      )}

      {/* Credit Due Date & Limit Warning when Credit portion > 0 inside Cash Billing */}
      {showCreditControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/60">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] tabular-nums font-bold uppercase text-amber-600 dark:text-amber-400">
              Credit Due Date
              {isSplitPayment && creditPortion > 0
                ? ` (Credit Part: MVR ${creditPortion.toFixed(2)})`
                : ""}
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
