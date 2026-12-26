import { useState, useMemo } from "react";
import { ArrowLeftRight, Coins, RefreshCw } from "lucide-react";
import { fmtAmount } from "../utils/appUtils";
import { Select } from "../components/SearchableSelect";

// ─── Currency & FX Exchange Rates Console ────────────────────────────────────

export function CurrencyPage({
  rates = { USD: 15.42, EUR: 16.75, INR: 0.185 },
}: {
  rates?: { USD: number; EUR: number; INR: number };
}) {
  const [usdRate, setUsdRate] = useState<number>(rates.USD || 15.42);
  const [eurRate, setEurRate] = useState<number>(rates.EUR || 16.75);

  // FX Calculator State
  const [calcAmount, setCalcAmount] = useState<string>("100");
  const [fromCurr, setFromCurr] = useState<"MVR" | "USD" | "EUR">("USD");
  const [toCurr, setToCurr] = useState<"MVR" | "USD" | "EUR">("MVR");

  const parsedAmount = parseFloat(calcAmount) || 0;

  // Calculate conversion
  const convertedResult = useMemo(() => {
    const amt = parseFloat(calcAmount) || 0;
    if (amt <= 0) return 0;

    // Convert from source currency to MVR base
    let mvrVal = amt;
    if (fromCurr === "USD") mvrVal = amt * usdRate;
    else if (fromCurr === "EUR") mvrVal = amt * eurRate;

    // Convert from MVR base to target currency
    if (toCurr === "MVR") return mvrVal;
    if (toCurr === "USD") return usdRate > 0 ? mvrVal / usdRate : 0;
    if (toCurr === "EUR") return eurRate > 0 ? mvrVal / eurRate : 0;

    return mvrVal;
  }, [calcAmount, fromCurr, toCurr, usdRate, eurRate]);

  const effectiveUnitRate = useMemo(() => {
    if (fromCurr === toCurr) return 1;
    let oneInMvr = 1;
    if (fromCurr === "USD") oneInMvr = usdRate;
    else if (fromCurr === "EUR") oneInMvr = eurRate;
    if (toCurr === "MVR") return oneInMvr;
    if (toCurr === "USD") return usdRate > 0 ? oneInMvr / usdRate : 0;
    if (toCurr === "EUR") return eurRate > 0 ? oneInMvr / eurRate : 0;
    return oneInMvr;
  }, [fromCurr, toCurr, usdRate, eurRate]);

  const formatSymbol = (curr: "MVR" | "USD" | "EUR") =>
    curr === "USD" ? "$" : curr === "EUR" ? "€" : "MVR ";

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-card border border-border px-4 py-3.5 rounded-lg">
        <div>
          <h2 className="text-base font-semibold text-foreground tracking-tight flex items-center gap-2">
            <Coins className="text-primary shrink-0" size={18} />
            <span>Currency &amp; FX Exchange Rates</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Live conversions between Maldivian Rufiyaa (MVR), US Dollar (USD), and Euro (EUR) for sales and purchase billing
          </p>
        </div>

        <div className="flex items-center gap-2 bg-secondary border border-border px-3 py-1.5 rounded-md text-xs text-foreground font-medium shrink-0">
          <span>Reference: MMA Official Standard</span>
        </div>
      </div>

      {/* Exchange Rates Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {/* USD Card */}
        <div className="bg-card border border-border p-4 rounded-lg space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="px-2 py-1 rounded bg-secondary border border-border text-xs font-mono font-semibold text-foreground shrink-0">
                USD
              </span>
              <div className="min-w-0">
                <h3 className="font-semibold text-foreground text-sm truncate">US Dollar</h3>
                <span className="text-[11px] text-muted-foreground">USD to MVR</span>
              </div>
            </div>
            <span className="px-2 py-0.5 bg-primary/10 text-primary font-medium text-[11px] rounded border border-primary/20 shrink-0">
              $ USD
            </span>
          </div>

          <div className="p-3 bg-secondary/40 rounded-md border border-border space-y-1.5">
            <label htmlFor="fx-usd-rate" className="text-xs text-muted-foreground font-medium block">
              1 USD to MVR rate
            </label>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground font-medium shrink-0">MVR</span>
              <input
                id="fx-usd-rate"
                type="number"
                step="0.01"
                min="0"
                value={usdRate}
                onChange={e => setUsdRate(parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-1.5 border border-border rounded-md bg-card text-foreground text-sm font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-primary/30 text-right tabular-nums"
              />
            </div>
          </div>

          <div className="text-xs text-muted-foreground flex justify-between pt-0.5 tabular-nums">
            <span>$100.00 USD</span>
            <span className="font-semibold text-foreground">MVR {(100 * usdRate).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
        </div>

        {/* EUR Card */}
        <div className="bg-card border border-border p-4 rounded-lg space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="px-2 py-1 rounded bg-secondary border border-border text-xs font-mono font-semibold text-foreground shrink-0">
                EUR
              </span>
              <div className="min-w-0">
                <h3 className="font-semibold text-foreground text-sm truncate">Euro</h3>
                <span className="text-[11px] text-muted-foreground">EUR to MVR</span>
              </div>
            </div>
            <span className="px-2 py-0.5 bg-sky-700/10 text-sky-800 dark:text-sky-300 font-medium text-[11px] rounded border border-sky-700/20 shrink-0">
              € EUR
            </span>
          </div>

          <div className="p-3 bg-secondary/40 rounded-md border border-border space-y-1.5">
            <label htmlFor="fx-eur-rate" className="text-xs text-muted-foreground font-medium block">
              1 EUR to MVR rate
            </label>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground font-medium shrink-0">MVR</span>
              <input
                id="fx-eur-rate"
                type="number"
                step="0.01"
                min="0"
                value={eurRate}
                onChange={e => setEurRate(parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-1.5 border border-border rounded-md bg-card text-foreground text-sm font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-primary/30 text-right tabular-nums"
              />
            </div>
          </div>

          <div className="text-xs text-muted-foreground flex justify-between pt-0.5 tabular-nums">
            <span>€100.00 EUR</span>
            <span className="font-semibold text-foreground">MVR {(100 * eurRate).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
        </div>

        {/* MVR Base Card */}
        <div className="bg-card border border-border p-4 rounded-lg space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="px-2 py-1 rounded bg-secondary border border-border text-xs font-mono font-semibold text-foreground shrink-0">
                MVR
              </span>
              <div className="min-w-0">
                <h3 className="font-semibold text-foreground text-sm truncate">Maldivian Rufiyaa</h3>
                <span className="text-[11px] text-muted-foreground">Base ledger currency</span>
              </div>
            </div>
            <span className="px-2 py-0.5 bg-amber-600/10 text-amber-800 dark:text-amber-300 font-medium text-[11px] rounded border border-amber-600/20 shrink-0">
              MVR
            </span>
          </div>

          <div className="p-3 bg-secondary/40 rounded-md border border-border space-y-1.5">
            <span className="text-xs text-muted-foreground font-medium block">Domestic reference</span>
            <div className="text-sm font-semibold text-foreground font-mono text-right py-1.5 tabular-nums">
              1.00 MVR = 1.00 MVR
            </div>
          </div>

          <div className="text-xs text-muted-foreground flex justify-between pt-0.5 tabular-nums">
            <span>MVR 1,000.00</span>
            <span className="font-semibold text-foreground">${usdRate > 0 ? fmtAmount(1000 / usdRate) : "0.00"} USD</span>
          </div>
        </div>
      </div>

      {/* Interactive FX Calculator Console */}
      <div className="bg-card border border-border p-4 sm:p-5 rounded-lg space-y-4">
        <div className="border-b border-border pb-3">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <RefreshCw size={15} className="text-primary shrink-0" />
            <span>Multi-Currency Converter</span>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Convert any billing amount between MVR, USD, and EUR using the rates above
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          {/* Amount Input */}
          <div className="md:col-span-4">
            <label htmlFor="fx-calc-amount" className="block text-xs text-muted-foreground mb-1 font-medium">
              Amount
            </label>
            <input
              id="fx-calc-amount"
              type="number"
              step="0.01"
              min="0"
              value={calcAmount}
              onChange={e => setCalcAmount(e.target.value)}
              placeholder="100.00"
              className="w-full min-h-[40px] px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-sm font-mono font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          {/* From Currency */}
          <div className="md:col-span-3">
            <label htmlFor="fx-from-curr" className="block text-xs text-muted-foreground mb-1 font-medium">
              From currency
            </label>
            <Select
              id="fx-from-curr"
              value={fromCurr}
              onChange={e => setFromCurr(e.target.value as "MVR" | "USD" | "EUR")}
              className="w-full min-h-[40px] px-3 py-2 border border-border rounded-md bg-card text-foreground text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/30 cursor-pointer"
            >
              <option value="MVR">MVR — Maldivian Rufiyaa</option>
              <option value="USD">USD — US Dollar ($)</option>
              <option value="EUR">EUR — Euro (€)</option>
            </Select>
          </div>

          {/* To Currency */}
          <div className="md:col-span-3">
            <label htmlFor="fx-to-curr" className="block text-xs text-muted-foreground mb-1 font-medium">
              To currency
            </label>
            <Select
              id="fx-to-curr"
              value={toCurr}
              onChange={e => setToCurr(e.target.value as "MVR" | "USD" | "EUR")}
              className="w-full min-h-[40px] px-3 py-2 border border-border rounded-md bg-card text-foreground text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/30 cursor-pointer"
            >
              <option value="MVR">MVR — Maldivian Rufiyaa</option>
              <option value="USD">USD — US Dollar ($)</option>
              <option value="EUR">EUR — Euro (€)</option>
            </Select>
          </div>

          {/* Swap Button */}
          <div className="md:col-span-2">
            <button
              type="button"
              onClick={() => {
                const temp = fromCurr;
                setFromCurr(toCurr);
                setToCurr(temp);
              }}
              className="w-full min-h-[40px] px-3 py-2 bg-card hover:bg-secondary border border-border text-foreground rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowLeftRight size={14} aria-hidden="true" /> Swap
            </button>
          </div>
        </div>

        {/* High-Contrast Calculation Result Panel */}
        <div className="p-4 sm:p-5 bg-primary text-primary-foreground rounded-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="text-xs font-medium text-primary-foreground/80 block">
              Converted equivalent
            </span>
            <span className="text-xs text-primary-foreground/90 tabular-nums block">
              {parsedAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {fromCurr} ={" "}
              {convertedResult.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {toCurr}
              {" "}(1 {fromCurr} = {effectiveUnitRate.toFixed(4)} {toCurr})
            </span>
          </div>

          <div className="sm:text-right font-mono tabular-nums">
            <div className="text-2xl sm:text-3xl font-semibold text-primary-foreground tracking-tight">
              {formatSymbol(toCurr)}
              {convertedResult.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              {toCurr !== "MVR" ? ` ${toCurr}` : ""}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Currency Converter Page Wrapper ───────────────────────────────────────
export function CurrencyConvertPage({ products = [], entries = [] }: { products?: any[]; entries?: any[] }) {
  return <CurrencyPage rates={{ USD: 15.42, EUR: 16.75, INR: 0.185 }} />;
}

export default CurrencyConvertPage;
