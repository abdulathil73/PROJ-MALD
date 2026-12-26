import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Warehouse, Truck, Calendar, AlertTriangle, CircleCheck, ShoppingCart, Tag
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Product, StockEntry } from "../types";
import {
  CATEGORY_COLORS, fmtAmount, formatDDMMYYYY, parseCustomDateString, getDaysRemainingFromExpiry, normalizeToISODate
} from "../utils/appUtils";

export function DDMMYYYYDateInput({
  value,
  onChange,
  className,
  wrapperClassName,
  placeholder = "dd/mm/yyyy",
  inputRef,
  onKeyDown,
  onEnterCommit,
  onFocus,
  disabled = false,
  required = false,
  allowClear = false,
  min,
  ariaLabel,
}: {
  value: string;
  onChange: (val: string) => void;
  className?: string;
  wrapperClassName?: string;
  placeholder?: string;
  inputRef?: any;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onEnterCommit?: (committedIso: string, e: React.KeyboardEvent<HTMLInputElement>) => void;
  onFocus?: (e: React.FocusEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  required?: boolean;
  allowClear?: boolean;
  min?: string;
  ariaLabel?: string;
}) {
  const [localText, setLocalText] = useState(() => formatDDMMYYYY(value));
  const isEditingRef = useRef(false);
  const hiddenDateInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isEditingRef.current) {
      setLocalText(formatDDMMYYYY(value));
    }
  }, [value]);

  const commitDate = (textToParse: string): string => {
    const trimmed = (textToParse || "").trim();
    if (!trimmed) {
      if (allowClear) {
        if (value) onChange("");
        setLocalText("");
        return "";
      }
      if (value) {
        onChange(value);
        setLocalText(formatDDMMYYYY(value));
        return value;
      }
      return "";
    }
    const resolvedIso = parseCustomDateString(trimmed, value);
    onChange(resolvedIso);
    setLocalText(formatDDMMYYYY(resolvedIso));
    return resolvedIso;
  };

  const handleInternalKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const isEnter = e.key === "Enter" || e.code === "NumpadEnter";
    if (isEnter) {
      const committedIso = commitDate(localText);
      isEditingRef.current = false;
      if (onEnterCommit && !e.ctrlKey && !e.metaKey && !e.altKey) {
        onEnterCommit(committedIso, e);
      }
    }

    if (onKeyDown) {
      onKeyDown(e);
    }
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value;

    const parts = raw.split("/");
    if (parts.length === 1 && !raw.includes("/")) {
      const digitsOnly = raw.replace(/\D/g, "");
      if (digitsOnly.length === 6) {
        const dd = digitsOnly.slice(0, 2);
        const mm = digitsOnly.slice(2, 4);
        const yy = digitsOnly.slice(4, 6);
        const fullYear = parseInt(yy, 10) > 50 ? `19${yy}` : `20${yy}`;
        raw = `${dd}/${mm}/${fullYear}`;
      } else if (digitsOnly.length === 8) {
        raw = `${digitsOnly.slice(0, 2)}/${digitsOnly.slice(2, 4)}/${digitsOnly.slice(4, 8)}`;
      }
    }

    setLocalText(raw);
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    if (disabled) return;
    isEditingRef.current = true;
    const target = e.target;
    target.select();
    setTimeout(() => {
      try {
        target.select();
      } catch {}
    }, 0);
    if (onFocus) {
      onFocus(e);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLInputElement>) => {
    if (disabled) return;
    e.currentTarget.select();
  };

  const handleBlur = () => {
    isEditingRef.current = false;
    commitDate(localText);
  };

  const handleHiddenDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.target.value) {
      const formatted = formatDDMMYYYY(e.target.value);
      setLocalText(formatted);
      onChange(e.target.value);
    } else if (allowClear) {
      setLocalText("");
      onChange("");
    }
  };

  const triggerPicker = () => {
    if (disabled) return;
    if (hiddenDateInputRef.current) {
      if (typeof hiddenDateInputRef.current.showPicker === "function") {
        hiddenDateInputRef.current.showPicker();
      } else {
        hiddenDateInputRef.current.click();
        hiddenDateInputRef.current.focus();
      }
    }
  };

  return (
    <div className={`relative inline-block ${wrapperClassName || "w-full"}`}>
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        disabled={disabled}
        required={required}
        aria-label={ariaLabel}
        value={localText}
        onChange={handleTextChange}
        onFocus={handleFocus}
        onClick={handleClick}
        onBlur={handleBlur}
        onKeyDown={handleInternalKeyDown}
        placeholder={placeholder}
        className={`ddmmyyyy-date-input ${className || ""} pr-8 font-mono text-[13px] tabular-nums`}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={triggerPicker}
        className={`absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground p-0.5 rounded z-10 ${
          disabled ? "opacity-40 cursor-not-allowed" : "hover:text-foreground cursor-pointer"
        }`}
        title="Open calendar picker (dd/mm/yyyy)"
        aria-label={ariaLabel ? `Pick ${ariaLabel}` : "Open calendar picker"}
      >
        <Calendar size={14} />
      </button>
      <input
        ref={hiddenDateInputRef}
        type="date"
        disabled={disabled}
        min={min}
        value={value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ""}
        onChange={handleHiddenDateChange}
        className="sr-only absolute pointer-events-none opacity-0 w-0 h-0"
        tabIndex={-1}
      />
    </div>
  );
}

export function StatCard({ label, value, sub, icon: Icon, accent = false, className }: {
  label: string; value: string; sub?: string; icon: React.ElementType; accent?: boolean; className?: string;
}) {
  return (
    <div
      className={`rounded-lg border p-3.5 flex flex-col justify-between gap-2 ${
        className || (accent ? "bg-primary text-primary-foreground border-primary" : "bg-card text-card-foreground border-border")
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-medium truncate ${accent ? "text-primary-foreground/85" : "text-muted-foreground"}`}>
          {label}
        </span>
        <Icon size={15} className={`shrink-0 ${accent ? "text-primary-foreground/80" : "text-muted-foreground"}`} />
      </div>
      <div>
        <div className="text-xl font-semibold tabular-nums tracking-tight leading-tight whitespace-nowrap truncate">
          {value}
        </div>
        {sub && (
          <div className={`text-xs mt-0.5 truncate ${accent ? "text-primary-foreground/80" : "text-muted-foreground"}`}>
            {sub}
          </div>
        )}
      </div>
    </div>
  );
}

export function Badge({ label, color }: { label: string; color: string }) {
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium"
      style={{ background: color + "18", color }}
    >
      {label}
    </span>
  );
}

export function ShipmentLedBoardCard({ ship, products, onOpenLogistics }: { ship: StockEntry; products: Product[]; idx: number; onOpenLogistics?: () => void }) {
  if (!ship) return null;
  const isLogisticsShip = ship.subType === "logistics" || (!!ship.invoiceNo && ship.invoiceNo.toUpperCase().startsWith("LOG"));
  const expectedEtaRaw = ship.expectedDeliveryDate || ship.items?.find(i => i.expectedDeliveryDate)?.expectedDeliveryDate || "";
  const expectedEtaIso = expectedEtaRaw ? normalizeToISODate(expectedEtaRaw) : "";
  const etaDaysRemaining = expectedEtaIso ? getDaysRemainingFromExpiry(expectedEtaIso) : undefined;
  const isLogisticsDelivered = ship.deliveryStatus === "delivered";
  const isOverdue = isLogisticsShip && !isLogisticsDelivered && etaDaysRemaining !== undefined && etaDaysRemaining < 0;

  const itemsList = useMemo(() => {
    if (ship.items && ship.items.length > 0) {
      return ship.items.map((it, i) => {
        const matchedProd = products.find(p => p && p.id === it.productId) || products.find(p => p.name && (it as any).productName && p.name.toLowerCase() === (it as any).productName.toLowerCase());
        const name = (it as any).productName || matchedProd?.name || `Item #${i + 1}`;
        const qty = Number(it.quantity) || 0;
        const unit = (it as any).unit || matchedProd?.unit || "kg";
        const rate = Number(it.pricePerUnit) || Number(matchedProd?.sellPrice) || 0;
        const total = Number(it.grandTotal) || Number(it.subTotal) || (qty * rate);
        return { name, qty, unit, rate, total };
      });
    }

    const matchedProd = products.find(p => p && p.id === ship.productId) || products.find(p => p.name && (ship as any).productName && p.name.toLowerCase() === (ship as any).productName.toLowerCase());
    const name = matchedProd?.name || (ship as any).productName || "Product item";
    const qty = Number(ship.quantity) || 0;
    const unit = matchedProd?.unit || "kg";
    const rate = Number(ship.pricePerUnit) || Number(matchedProd?.sellPrice) || 0;
    const total = qty * rate;
    return [{ name, qty, unit, rate, total }];
  }, [ship, products]);

  const isImport = ship.type === "in";
  const totalQty = itemsList.reduce((s, i) => s + i.qty, 0);
  const mainUnit = itemsList[0]?.unit || "kg";
  const totalBillValue = ship.grandTotal || ship.subTotal || itemsList.reduce((sum, i) => sum + (i.total || i.qty * i.rate), 0);
  const currencyPrefix = ship.currency === "USD" ? "$" : "MVR ";
  const visibleItems = itemsList.slice(0, 3);
  const remainingCount = Math.max(0, itemsList.length - visibleItems.length);

  return (
    <div
      onClick={isLogisticsShip && onOpenLogistics ? onOpenLogistics : undefined}
      className={`p-3.5 bg-card rounded-lg border flex flex-col justify-between gap-2.5 transition-colors font-sans ${
        isLogisticsShip && onOpenLogistics ? "hover:bg-secondary/40 cursor-pointer" : ""
      } ${
        isOverdue
          ? "border-destructive/40"
          : isLogisticsDelivered
          ? "border-primary/30"
          : "border-border"
      }`}
    >
      <div className="space-y-1.5 pb-2.5 border-b border-border/70">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                isOverdue
                  ? "bg-destructive"
                  : etaDaysRemaining === 0 && !isLogisticsDelivered
                  ? "bg-amber-600"
                  : "bg-primary"
              }`}
            />
            <span className="text-sm font-semibold text-foreground truncate">
              {ship.partner || "Direct trade"}
            </span>
          </div>
          {isLogisticsShip ? (
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-medium shrink-0 border ${
                isLogisticsDelivered
                  ? "bg-primary/10 text-primary border-primary/25"
                  : isOverdue
                  ? "bg-destructive/10 text-destructive border-destructive/25"
                  : etaDaysRemaining === 0
                  ? "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30"
                  : "bg-secondary text-foreground border-border"
              }`}
            >
              {isLogisticsDelivered
                ? "Delivered"
                : isOverdue
                ? `Overdue (${Math.abs(etaDaysRemaining!)}d)`
                : etaDaysRemaining === 0
                ? "Due today"
                : etaDaysRemaining !== undefined
                ? `Scheduled (${etaDaysRemaining}d)`
                : "Scheduled"}
            </span>
          ) : (
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-medium shrink-0 border ${
                isImport
                  ? "bg-primary/10 text-primary border-primary/25"
                  : "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/30"
              }`}
            >
              {isImport ? "Inward" : "Outward"}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="truncate tabular-nums">
            <span className="font-mono text-[13px] text-foreground/90">
              #{ship.invoiceNo || `LOG-${ship.id.slice(0, 6)}`}
            </span>
            <span className="mx-1.5 text-border">|</span>
            <span>{formatDDMMYYYY(ship.date)}</span>
          </div>
          <span className="px-1.5 py-0.5 rounded bg-secondary text-muted-foreground border border-border text-[11px] tabular-nums shrink-0 whitespace-nowrap">
            ETA: {expectedEtaIso ? formatDDMMYYYY(expectedEtaIso) : "Pending"}
          </span>
        </div>
      </div>

      <div className="bg-secondary/35 border border-border/80 rounded-md divide-y divide-border/60">
        {visibleItems.map((item, i) => (
          <div key={i} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-foreground truncate">{item.name}</span>
            <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
              <span className="text-muted-foreground">{item.qty} {item.unit}</span>
              <span className="font-medium text-foreground">{currencyPrefix}{item.total.toLocaleString("en-US")}</span>
            </div>
          </div>
        ))}
        {remainingCount > 0 && (
          <div className="px-2.5 py-1 text-[11px] text-muted-foreground">
            +{remainingCount} additional manifest {remainingCount === 1 ? "line" : "lines"}
          </div>
        )}
      </div>

      <div className="pt-2 border-t border-border/70 flex items-center justify-between text-xs">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <span>{isLogisticsDelivered ? "Cleared" : "Expected cargo"}:</span>
          <span className="text-foreground font-medium tabular-nums">{totalQty} {mainUnit}</span>
        </div>
        <div className="text-[13px] font-mono font-semibold tabular-nums text-foreground">
          {currencyPrefix}{totalBillValue.toLocaleString("en-US")}
        </div>
      </div>
    </div>
  );
}

export function LogisticsVisualizer({ entries, products, setPage }: { entries: StockEntry[]; products: Product[]; setPage?: (page: string) => void }) {
  return (
    <ShipmentLedgerBoard products={products} entries={entries} setPage={setPage} />
  );
}

export function ShipmentLedgerBoard({ products, entries, setPage }: { products: Product[]; entries: StockEntry[]; setPage?: (page: string) => void }) {
  const upcomingLogisticsShipments = useMemo(() => {
    const seen = new Set<string>();
    const logList: StockEntry[] = [];
    for (const e of entries || []) {
      if (!e || e.type !== "in") continue;
      const isLog = e.subType === "logistics" || (!!e.invoiceNo && e.invoiceNo.toUpperCase().startsWith("LOG"));
      if (!isLog) continue;
      if (e.deliveryStatus === "delivered") continue;
      const key = (e.invoiceNo || e.id || "").toLowerCase().trim();
      if (!seen.has(key)) {
        seen.add(key);
        logList.push(e);
      }
    }

    const getEtaIso = (e: StockEntry) => {
      const raw = e.expectedDeliveryDate || e.items?.find(i => i.expectedDeliveryDate)?.expectedDeliveryDate || "";
      return raw ? normalizeToISODate(raw) : "";
    };

    return logList.sort((a, b) => {
      const etaA = getEtaIso(a) || "9999-12-31";
      const etaB = getEtaIso(b) || "9999-12-31";
      return etaA.localeCompare(etaB);
    });
  }, [entries]);

  if (upcomingLogisticsShipments.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border p-5 text-center space-y-1.5 text-xs bg-card">
        <Truck size={20} className="mx-auto text-muted-foreground mb-1" />
        <p className="font-semibold text-foreground">No active inbound shipments scheduled</p>
        <p className="text-muted-foreground">
          Record upcoming consignments and ETAs in{" "}
          <button
            type="button"
            onClick={() => setPage?.("logistics")}
            className="text-primary font-medium underline cursor-pointer"
          >
            Logistics
          </button>{" "}
          to monitor arrivals here.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
      {upcomingLogisticsShipments.map((ship, idx) => (
        <ShipmentLedBoardCard
          key={ship?.id || idx}
          ship={ship}
          products={products}
          idx={idx}
          onOpenLogistics={setPage ? () => setPage("logistics") : undefined}
        />
      ))}
    </div>
  );
}

export function PerishableMonitor({
  products,
  entries,
  onRefresh,
  onLoadClearancePromo
}: {
  products: Product[];
  entries: StockEntry[];
  onRefresh: () => void;
  onLoadClearancePromo?: (prod: Product, godown: Godown, rate: number, qty: number) => void;
}) {
  const perishableBatches = useMemo(() => {
    const list: {
      entry: StockEntry;
      product: Product;
      daysRemaining: number;
      freshnessPercent: number;
      isExpired: boolean;
      status: "fresh" | "warning" | "expired";
      suggestedDiscountPercent: number;
      suggestedClearanceRate: number;
    }[] = [];

    entries.forEach(e => {
      const processItem = (prodId: string, godown: Godown, expiryDate?: string) => {
        if (e.type === "in" && expiryDate) {
          const prod = products.find(p => p && p.id === prodId);
          if (!prod || !prod.isPerishable) return;

          const currentGodownStock = prod.godownStocks?.[godown] || 0;
          if (currentGodownStock <= 0) return;

          const expiry = new Date(expiryDate).getTime();
          const entered = new Date(e.date).getTime();
          const now = new Date().getTime();

          const totalLife = expiry - entered;
          const remainingLife = expiry - now;

          const daysRemaining = Math.ceil(remainingLife / (1000 * 60 * 60 * 24));
          const freshnessPercent = Math.max(0, Math.min(100, Math.round((remainingLife / totalLife) * 100)));
          const isExpired = daysRemaining <= 0;

          let status: "fresh" | "warning" | "expired" = "fresh";
          if (isExpired) status = "expired";
          else if (daysRemaining <= 3) status = "warning";

          let suggestedDiscountPercent = 0;
          if (!isExpired) {
            if (daysRemaining <= 2) suggestedDiscountPercent = 50;
            else if (daysRemaining <= 4) suggestedDiscountPercent = 30;
            else if (daysRemaining <= 7) suggestedDiscountPercent = 15;
          }

          const suggestedClearanceRate = Math.round(prod.sellPrice * (1 - suggestedDiscountPercent / 100));

          list.push({
            entry: e,
            product: prod,
            daysRemaining,
            freshnessPercent,
            isExpired,
            status,
            suggestedDiscountPercent,
            suggestedClearanceRate
          });
        }
      };

      if (e.items && e.items.length > 0) {
        e.items.forEach(i => processItem(i.productId, i.godown, i.expiryDate));
      } else if (e.productId) {
        processItem(e.productId, e.godown, e.expiryDate);
      }
    });

    return list.sort((a, b) => a.daysRemaining - b.daysRemaining);
  }, [entries, products]);

  const clearanceEligible = perishableBatches.filter(b => !b.isExpired && b.suggestedDiscountPercent > 0);

  async function disposeBatch(batch: typeof perishableBatches[0]) {
    try {
      const clearQty = batch.product.stock;
      if (clearQty <= 0) {
        toast.info("No stock left to dispose.");
        return;
      }

      const payload = {
        type: "out" as const,
        date: new Date().toISOString().split("T")[0],
        partner: "Disposal & Spoilage Write-off",
        note: "Automatic cleanup of expired batch",
        paymentType: "cash" as const,
        partnerAddress: "Warehouse Disposal Area",
        partnerPhone: "N/A",
        partnerGST: "N/A",
        items: [{
          productId: batch.product.id,
          godown: batch.entry.godown,
          quantity: clearQty,
          pricePerUnit: 0,
          gstPercent: 0,
          subTotal: 0,
          grandTotal: 0
        }]
      };

      const res = await fetch("/api/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to clear batch");
      }

      toast.success(`Expired batch of ${batch.product.name} cleared and written off.`);
      onRefresh();
    } catch (e: any) {
      toast.error(e.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 border-b border-border pb-3.5">
        <div>
          <h2 className="text-lg font-semibold text-foreground tracking-tight flex items-center gap-2">
            <AlertTriangle className="text-amber-600" size={18} />
            <span>Perishables freshness & spoilage control</span>
          </h2>
          <p className="text-muted-foreground text-xs mt-0.5">
            Monitor remaining shelf life across refrigerated godowns and apply clearance pricing before expiry.
          </p>
        </div>
      </div>

      {clearanceEligible.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/25 rounded-lg p-4 space-y-3">
          <div className="flex justify-between items-center">
            <span className="text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-2">
              <Tag size={14} className="text-amber-600" />
              <span>Recommended clearance pricing ({clearanceEligible.length} eligible {clearanceEligible.length === 1 ? "lot" : "lots"})</span>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {clearanceEligible.map((b, i) => (
              <div key={i} className="bg-card border border-border p-3 rounded-lg flex flex-col justify-between gap-2.5">
                <div>
                  <div className="flex justify-between items-start gap-2">
                    <span className="font-semibold text-foreground text-xs">{b.product.name}</span>
                    <span className="text-[11px] font-medium px-1.5 py-0.5 bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 rounded shrink-0 tabular-nums">
                      -{b.suggestedDiscountPercent}%
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 tabular-nums">
                    Godown {b.entry.godown} — {b.daysRemaining} {b.daysRemaining === 1 ? "day" : "days"} remaining
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                    <span className="text-[13px] font-mono font-semibold text-primary">
                      MVR {fmtAmount(b.suggestedClearanceRate)}/{b.product.unit}
                    </span>
                    <span className="text-xs line-through text-muted-foreground">
                      MVR {fmtAmount(b.product.sellPrice)}
                    </span>
                  </div>
                </div>

                {onLoadClearancePromo && (
                  <button
                    type="button"
                    onClick={() => onLoadClearancePromo(b.product, b.entry.godown, b.suggestedClearanceRate, Math.min(20, b.product.stock))}
                    className="w-full py-1.5 px-3 bg-primary text-primary-foreground hover:opacity-95 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
                  >
                    <ShoppingCart size={13} /> Apply clearance to sales billing
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {perishableBatches.length === 0 ? (
        <div className="bg-card border border-border rounded-lg p-8 text-center text-muted-foreground space-y-1">
          <Warehouse size={24} className="mx-auto mb-1.5 opacity-60" />
          <p className="text-sm font-medium text-foreground">Zero perishable lots currently in cold storage</p>
          <p className="text-xs">Record a purchase or goods receipt with an expiry date to track freshness here.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {perishableBatches.map((batch, idx) => {
            const getProgressColor = () => {
              if (batch.status === "expired") return "bg-destructive";
              if (batch.status === "warning") return "bg-amber-500";
              return "bg-primary";
            };

            return (
              <div key={idx} className="bg-card border border-border rounded-lg p-4 flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-semibold text-foreground text-sm">{batch.product.name}</h4>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        Lot received: {formatDDMMYYYY(batch.entry.date)}
                      </div>
                    </div>
                    <Badge label={`Godown ${batch.entry.godown}`} color={CATEGORY_COLORS[batch.product.category]} />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Remaining shelf life</span>
                      <span className="font-semibold tabular-nums">{batch.freshnessPercent}%</span>
                    </div>
                    <div className="w-full bg-secondary h-1.5 rounded-sm overflow-hidden">
                      <div className={`h-full ${getProgressColor()} transition-all`} style={{ width: `${batch.freshnessPercent}%` }} />
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-0.5">
                    <span className="text-muted-foreground">Time until expiry</span>
                    <span className={`font-semibold tabular-nums ${batch.status === "expired" ? "text-destructive" : batch.status === "warning" ? "text-amber-600" : "text-foreground"}`}>
                      {batch.isExpired ? "Expired" : `${batch.daysRemaining} days`}
                    </span>
                  </div>
                </div>

                <div className="border-t border-border pt-3 flex justify-between items-center">
                  <div className="text-xs tabular-nums">
                    <span className="text-muted-foreground">On hand: </span>
                    <span className="font-semibold text-foreground">{batch.product.stock} {batch.product.unit}</span>
                  </div>

                  {batch.isExpired ? (
                    <button
                      type="button"
                      onClick={() => disposeBatch(batch)}
                      className="px-2.5 py-1 bg-destructive/10 text-destructive border border-destructive/25 hover:bg-destructive hover:text-destructive-foreground rounded-md text-xs font-medium transition-colors cursor-pointer"
                    >
                      Write off stock
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-primary flex items-center gap-1">
                      <CircleCheck size={13} /> Clear
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
