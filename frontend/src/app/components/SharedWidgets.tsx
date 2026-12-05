import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Warehouse, Sparkles, Truck, RefreshCw, Calendar, AlertTriangle, User, CheckCircle2, ShoppingCart, Clock, CalendarClock
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Product, StockEntry } from "../types";
import {
  CATEGORY_COLORS, formatDDMMYYYY, parseCustomDateString, getStockEntryGrandTotal, getDaysRemainingFromExpiry, normalizeToISODate
} from "../utils/appUtils";

export function DDMMYYYYDateInput({
  value,
  onChange,
  className,
  placeholder = "DD/MM/YYYY",
  inputRef,
  onKeyDown
}: {
  value: string;
  onChange: (val: string) => void;
  className?: string;
  placeholder?: string;
  inputRef?: any;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}) {
  const [localText, setLocalText] = useState(() => formatDDMMYYYY(value));
  const isEditingRef = useRef(false);
  const hiddenDateInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isEditingRef.current) {
      setLocalText(formatDDMMYYYY(value));
    }
  }, [value]);

  const commitDate = (textToParse: string) => {
    const trimmed = (textToParse || "").trim();
    if (!trimmed) {
      // User pressed Enter on empty or kept old date: take old value!
      if (value) {
        onChange(value);
        setLocalText(formatDDMMYYYY(value));
      }
      return;
    }
    const resolvedIso = parseCustomDateString(trimmed, value);
    onChange(resolvedIso);
    setLocalText(formatDDMMYYYY(resolvedIso));
  };

  const handleInternalKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      commitDate(localText);
      isEditingRef.current = false;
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
    isEditingRef.current = true;
    const target = e.target;
    target.select();
    setTimeout(() => {
      try {
        target.select();
      } catch {}
    }, 0);
  };

  const handleClick = (e: React.MouseEvent<HTMLInputElement>) => {
    e.currentTarget.select();
  };

  const handleBlur = () => {
    isEditingRef.current = false;
    commitDate(localText);
  };

  const handleHiddenDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.value) {
      const formatted = formatDDMMYYYY(e.target.value);
      setLocalText(formatted);
      onChange(e.target.value);
    }
  };

  const triggerPicker = () => {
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
    <div className="relative inline-block w-full">
      <input
        ref={inputRef}
        type="text"
        value={localText}
        onChange={handleTextChange}
        onFocus={handleFocus}
        onClick={handleClick}
        onBlur={handleBlur}
        onKeyDown={handleInternalKeyDown}
        placeholder={placeholder}
        className={`${className} pr-8 font-mono`}
      />
      <button
        type="button"
        onClick={triggerPicker}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer z-10"
        title="Open Calendar Picker"
      >
        <Calendar size={14} />
      </button>
      <input
        ref={hiddenDateInputRef}
        type="date"
        value={value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : ""}
        onChange={handleHiddenDateChange}
        className="sr-only absolute pointer-events-none opacity-0 w-0 h-0"
        tabIndex={-1}
      />
    </div>
  );
}

// ─── Components ──────────────────────────────────────────────────────────────

export function StatCard({ label, value, sub, icon: Icon, accent = false, className }: {
  label: string; value: string; sub?: string; icon: React.ElementType; accent?: boolean; className?: string;
}) {
  return (
    <div className={`rounded-xl border p-3.5 flex flex-col justify-between gap-1.5 transition-all duration-300 hover:shadow-md hover:scale-[1.01] ${className || (accent ? "bg-primary text-primary-foreground border-primary" : "bg-card text-card-foreground border-border")}`}>
      <div className="flex items-center justify-between gap-1">
        <span className="text-[10px] font-mono uppercase tracking-wider truncate font-bold opacity-90">{label}</span>
        <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 bg-black/10 dark:bg-white/10">
          <Icon size={14} className="currentColor" />
        </div>
      </div>
      <div>
        <div className="text-lg font-bold font-serif leading-tight whitespace-nowrap truncate">{value}</div>
        {sub && <div className="text-[10px] mt-0.5 font-mono truncate opacity-85 font-medium">{sub}</div>}
      </div>
    </div>
  );
}

export function Badge({ label, color }: { label: string; color: string }) {
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-mono font-medium" style={{ background: color + "18", color }}>
      {label}
    </span>
  );
}

// ─── Live Shipments Status Monitor ──────────────────────────────────────────

// ─── Live Shipments Status Monitor (Theme LED Ticker Display) ────────────────

export function ShipmentLedBoardCard({ ship, products, idx, onOpenLogistics }: { ship: StockEntry; products: Product[]; idx: number; onOpenLogistics?: () => void }) {
  if (!ship) return null;
  const isLogisticsShip = ship.subType === "logistics" || (!!ship.invoiceNo && ship.invoiceNo.toUpperCase().startsWith("LOG"));
  const expectedEtaRaw = ship.expectedDeliveryDate || ship.items?.find(i => i.expectedDeliveryDate)?.expectedDeliveryDate || "";
  const expectedEtaIso = expectedEtaRaw ? normalizeToISODate(expectedEtaRaw) : "";
  const etaDaysRemaining = expectedEtaIso ? getDaysRemainingFromExpiry(expectedEtaIso) : undefined;
  const isLogisticsDelivered = ship.deliveryStatus === "delivered";

  // Normalize all products in this bill/shipment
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
    const name = matchedProd?.name || (ship as any).productName || "Product Item";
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

  // Repeat products list to ensure smooth continuous marquee loop
  const tickerItems = useMemo(() => {
    return [...itemsList, ...itemsList, ...itemsList];
  }, [itemsList]);

  return (
    <div
      onClick={isLogisticsShip && onOpenLogistics ? onOpenLogistics : undefined}
      className={`p-3.5 bg-card hover:bg-secondary/20 rounded-xl border flex flex-col justify-between shadow-sm hover:shadow-md transition-all duration-200 group font-sans overflow-hidden ${
        isLogisticsShip
          ? isLogisticsDelivered
            ? "border-emerald-500/40"
            : etaDaysRemaining !== undefined && etaDaysRemaining < 0
            ? "border-red-500/50 cursor-pointer"
            : "border-cyan-500/40 cursor-pointer"
          : "border-border"
      }`}
    >
      {/* 1. Header: Partner, Invoice, Date, Badges & Expected Delivery / Godown */}
      <div className="space-y-1.5 pb-2 border-b border-border/60">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${
              isLogisticsShip && !isLogisticsDelivered
                ? etaDaysRemaining !== undefined && etaDaysRemaining < 0
                  ? "bg-red-500 animate-ping"
                  : "bg-cyan-500 animate-ping"
                : idx === 0
                ? "bg-emerald-500 animate-ping"
                : "bg-emerald-500"
            }`} />
            <span className="text-sm font-extrabold text-foreground truncate group-hover:text-primary transition-colors">
              {ship.partner || "Direct Trade"}
            </span>
          </div>
          {isLogisticsShip ? (
            <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-extrabold uppercase tracking-wide shrink-0 ${
              isLogisticsDelivered
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
                : etaDaysRemaining !== undefined && etaDaysRemaining < 0
                ? "bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30"
                : etaDaysRemaining === 0
                ? "bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40"
                : "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30"
            }`}>
              {isLogisticsDelivered
                ? "🚚 DELIVERED"
                : etaDaysRemaining !== undefined && etaDaysRemaining < 0
                ? `⚠️ OVERDUE (${Math.abs(etaDaysRemaining)}D)`
                : etaDaysRemaining === 0
                ? "🚚 DUE TODAY"
                : etaDaysRemaining !== undefined
                ? `🚚 UPCOMING (${etaDaysRemaining}D)`
                : "🚚 UPCOMING"}
            </span>
          ) : (
            <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-extrabold uppercase tracking-wide shrink-0 ${
              isImport 
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20" 
                : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
            }`}>
              {isImport ? "INWARD" : "OUTWARD"}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground">
          <div className="truncate">
            #{ship.invoiceNo || `BILL-${ship.id.slice(0, 6)}`} • {formatDDMMYYYY(ship.date)}
          </div>
          {isLogisticsShip ? (
            <span className="font-bold text-cyan-700 dark:text-cyan-300 bg-cyan-500/10 px-1.5 py-0.5 rounded text-[10px] border border-cyan-500/30 shrink-0">
              📅 ETA: {expectedEtaIso ? formatDDMMYYYY(expectedEtaIso) : "Pending"}
            </span>
          ) : (() => {
            // Resolve actual godown: prefer items[0].godown over ship.godown; skip old legacy "1" id
            const rawGdn = (ship.items && ship.items.length > 0 ? ship.items[0].godown : null) || ship.godown;
            const legacyIds = new Set(["1","2","3","4","5","6","7","8","9","A","B","C","D","E","F","G","H","I","J","K","L","M","N","O","P","Q","R"]);
            const isLegacy = !rawGdn || legacyIds.has(String(rawGdn).toUpperCase());
            const godownLabel = isLegacy ? "—" : String(rawGdn);
            return (
              <span className="font-bold text-foreground bg-secondary px-1.5 py-0.5 rounded text-[10px] border border-border shrink-0">
                {isLegacy ? "Godown N/A" : `Godown ${godownLabel}`}
              </span>
            );
          })()}
        </div>
      </div>

      {/* 2. RUNNING LED BOARD TICKER DISPLAY */}
      <div className="my-2 bg-secondary/60 border border-border rounded-lg p-2 font-mono text-xs overflow-hidden relative shadow-inner">
        <div className="w-full overflow-hidden relative">
          <div className="flex items-center whitespace-nowrap animate-ticker-slide hover:[animation-play-state:paused] py-0.5">
            {tickerItems.map((item, i) => (
              <div key={i} className="inline-flex items-center gap-2 mr-6 text-[11px] bg-background/80 px-2.5 py-1 rounded-md border border-border/60 shadow-xs shrink-0">
                <span className="text-primary font-bold">▸ {item.name}</span>
                <span className="text-muted-foreground font-semibold">({item.qty} {item.unit})</span>
                <span className="text-foreground font-extrabold">{currencyPrefix}{item.total.toLocaleString("en-US")}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3. Footer: Stock Status & Grand Total */}
      <div className="pt-2 border-t border-border/50 flex items-center justify-between text-xs font-mono">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-muted-foreground">
          <span>{isLogisticsShip ? (isLogisticsDelivered ? "Delivered" : "Expected Purchase") : isImport ? "Received" : "Dispatched"}</span>
          <span>•</span>
          <span className="text-foreground font-bold">{totalQty} {mainUnit}</span>
        </div>
        <div className="text-sm font-extrabold font-mono text-primary">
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
  const [feedFilter, setFeedFilter] = useState<"all" | "upcoming" | "delivered">("all");

  const logisticsQuickInsights = useMemo(() => {
    const seen = new Set<string>();
    const logList: StockEntry[] = [];
    for (const e of entries || []) {
      if (!e || e.type !== "in") continue;
      const isLog = e.subType === "logistics" || (!!e.invoiceNo && e.invoiceNo.toUpperCase().startsWith("LOG"));
      if (!isLog) continue;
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

    const getMvrAmt = (e: StockEntry) => {
      const amt = getStockEntryGrandTotal(e);
      return e.currency === "USD" ? amt * (e.currencyRate || 15.42) : amt;
    };

    const upcoming = logList.filter(e => e.deliveryStatus !== "delivered");
    const delivered = logList.filter(e => e.deliveryStatus === "delivered");

    let arrivingSoonCount = 0;
    let arrivingTodayCount = 0;
    let overdueCount = 0;
    let nextArrival: { eta: string; partner: string; days?: number } | null = null;

    const upcomingSortedByEta = [...upcoming].sort((a, b) => {
      const etaA = getEtaIso(a) || "9999-12-31";
      const etaB = getEtaIso(b) || "9999-12-31";
      return etaA.localeCompare(etaB);
    });

    upcomingSortedByEta.forEach(e => {
      const eta = getEtaIso(e);
      if (!eta) return;
      const days = getDaysRemainingFromExpiry(eta);
      if (days === undefined) return;
      if (days < 0) {
        overdueCount++;
      } else {
        if (days === 0) arrivingTodayCount++;
        if (days <= 3) arrivingSoonCount++;
        if (!nextArrival) {
          nextArrival = { eta, partner: e.partner || "Supplier", days };
        }
      }
    });

    if (!nextArrival && upcomingSortedByEta.length > 0) {
      const firstEta = getEtaIso(upcomingSortedByEta[0]);
      if (firstEta) {
        nextArrival = {
          eta: firstEta,
          partner: upcomingSortedByEta[0].partner || "Supplier",
          days: getDaysRemainingFromExpiry(firstEta),
        };
      }
    }

    const upcomingValueMvr = upcoming.reduce((sum, e) => sum + getMvrAmt(e), 0);
    const totalLogisticsValueMvr = logList.reduce((sum, e) => sum + getMvrAmt(e), 0);

    return {
      totalCount: logList.length,
      upcomingCount: upcoming.length,
      deliveredCount: delivered.length,
      arrivingSoonCount,
      arrivingTodayCount,
      overdueCount,
      upcomingValueMvr,
      totalLogisticsValueMvr,
      nextArrival: nextArrival as { eta: string; partner: string; days?: number } | null,
    };
  }, [entries]);

  const lastShipments = useMemo(() => {
    const filtered = (entries || []).filter(e => {
      if (!e) return false;
      const sub = (e.subType || "").toLowerCase();
      const invNo = (e.invoiceNo || "").toUpperCase();
      const noteStr = (e.note || "").toLowerCase();
      const isLog = sub === "logistics" || invNo.startsWith("LOG");

      if (feedFilter === "upcoming") {
        return isLog && e.deliveryStatus !== "delivered";
      }
      if (feedFilter === "delivered") {
        return isLog && e.deliveryStatus === "delivered";
      }

      // Always include Logistics shipments in "all" view
      if (isLog) return true;

      // Exclude GRNs, Delivery Notes, POs, Quotations so only primary Sales, Purchase Bills & Logistics show
      if (sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn") return false;
      if (sub === "delivery_note" || sub === "sales-delivery" || sub === "dn") return false;
      if (sub === "purchase_order" || sub === "po" || sub === "quotation" || sub === "sales-quotation") return false;

      if (invNo.startsWith("GRN") || invNo.startsWith("DN") || invNo.startsWith("DLN") || invNo.startsWith("PO") || invNo.startsWith("QTN")) return false;
      if (noteStr.includes("auto-generated goods receipt note") || noteStr.includes("auto-generated delivery note")) return false;

      return true;
    });

    // Prioritize upcoming undelivered Logistics entries by soonest ETA first, then newest transactions
    const sorted = filtered.slice().sort((a, b) => {
      const aLogUpcoming = (a.subType === "logistics" || a.invoiceNo?.toUpperCase().startsWith("LOG")) && a.deliveryStatus !== "delivered";
      const bLogUpcoming = (b.subType === "logistics" || b.invoiceNo?.toUpperCase().startsWith("LOG")) && b.deliveryStatus !== "delivered";
      if (aLogUpcoming && !bLogUpcoming) return -1;
      if (!aLogUpcoming && bLogUpcoming) return 1;
      if (aLogUpcoming && bLogUpcoming) {
        const etaA = normalizeToISODate(a.expectedDeliveryDate || a.items?.[0]?.expectedDeliveryDate || "") || "9999-12-31";
        const etaB = normalizeToISODate(b.expectedDeliveryDate || b.items?.[0]?.expectedDeliveryDate || "") || "9999-12-31";
        return etaA.localeCompare(etaB);
      }
      return (b?.date || "").localeCompare(a?.date || "");
    });
    return sorted.slice(0, 12);
  }, [entries, feedFilter]);

  return (
    <div className="space-y-3">
      {/* Quick Insights of Logistics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 font-sans">
        <div
          onClick={() => setPage?.("logistics")}
          className="bg-cyan-500/10 hover:bg-cyan-500/15 border border-cyan-500/30 rounded-xl p-2.5 flex items-center justify-between transition-all cursor-pointer group"
          title="Click to open Logistics Upcoming Deliveries"
        >
          <div className="min-w-0">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-300 flex items-center gap-1">
              <Truck size={12} /> UPCOMING DELIVERIES
            </span>
            <div className="text-base font-extrabold font-mono text-foreground mt-0.5 group-hover:text-cyan-600 dark:group-hover:text-cyan-300 transition-colors">
              {logisticsQuickInsights.upcomingCount} Pending
            </div>
            <div className="text-[10px] font-mono text-muted-foreground truncate">
              MVR {logisticsQuickInsights.upcomingValueMvr.toLocaleString("en-US", { maximumFractionDigits: 0 })} incoming value
            </div>
          </div>
          <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-800 dark:text-cyan-200 border border-cyan-500/30 shrink-0">
            IN TRANSIT
          </span>
        </div>

        <div
          onClick={() => setPage?.("logistics")}
          className="bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/30 rounded-xl p-2.5 flex items-center justify-between transition-all cursor-pointer group"
          title="Next scheduled purchase delivery date"
        >
          <div className="min-w-0">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 flex items-center gap-1">
              <CalendarClock size={12} /> NEXT EXPECTED ETA
            </span>
            <div className="text-base font-extrabold font-mono text-foreground mt-0.5 truncate">
              {logisticsQuickInsights.nextArrival
                ? formatDDMMYYYY(logisticsQuickInsights.nextArrival.eta)
                : "No Pending ETA"}
            </div>
            <div className="text-[10px] font-mono text-muted-foreground truncate">
              {logisticsQuickInsights.nextArrival
                ? `${logisticsQuickInsights.nextArrival.partner} (${logisticsQuickInsights.arrivingSoonCount} due ≤3d)`
                : `${logisticsQuickInsights.arrivingSoonCount} arriving within 3 days`}
            </div>
          </div>
          <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/30 shrink-0">
            {logisticsQuickInsights.arrivingTodayCount > 0 ? "DUE TODAY" : "SCHEDULE"}
          </span>
        </div>

        <div
          onClick={() => setPage?.("logistics")}
          className={`${
            logisticsQuickInsights.overdueCount > 0
              ? "bg-red-500/10 hover:bg-red-500/15 border-red-500/35"
              : "bg-secondary/40 hover:bg-secondary/60 border-border"
          } border rounded-xl p-2.5 flex items-center justify-between transition-all cursor-pointer`}
          title="Shipments past their expected delivery date"
        >
          <div className="min-w-0">
            <span className={`text-[10px] font-mono font-bold uppercase tracking-wider flex items-center gap-1 ${
              logisticsQuickInsights.overdueCount > 0 ? "text-red-600 dark:text-red-400" : "text-muted-foreground"
            }`}>
              <Clock size={12} /> OVERDUE SHIPMENTS
            </span>
            <div className={`text-base font-extrabold font-mono mt-0.5 ${
              logisticsQuickInsights.overdueCount > 0 ? "text-red-600 dark:text-red-400" : "text-foreground"
            }`}>
              {logisticsQuickInsights.overdueCount} Overdue
            </div>
            <div className="text-[10px] font-mono text-muted-foreground truncate">
              {logisticsQuickInsights.overdueCount > 0 ? "Action required on delayed ETA" : "All deliveries on schedule"}
            </div>
          </div>
          <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${
            logisticsQuickInsights.overdueCount > 0
              ? "bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/30"
              : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
          }`}>
            {logisticsQuickInsights.overdueCount > 0 ? "DELAYED" : "ON TIME"}
          </span>
        </div>

        <div
          onClick={() => setPage?.("logistics")}
          className="bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/30 rounded-xl p-2.5 flex items-center justify-between transition-all cursor-pointer"
          title="Completed logistics deliveries & total tracked value"
        >
          <div className="min-w-0">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
              <CheckCircle2 size={12} /> LOGISTICS COMPLETED
            </span>
            <div className="text-base font-extrabold font-mono text-foreground mt-0.5">
              {logisticsQuickInsights.deliveredCount} / {logisticsQuickInsights.totalCount} Delivered
            </div>
            <div className="text-[10px] font-mono text-muted-foreground truncate">
              Total Tracked: MVR {logisticsQuickInsights.totalLogisticsValueMvr.toLocaleString("en-US", { maximumFractionDigits: 0 })}
            </div>
          </div>
          <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 border border-emerald-500/30 shrink-0">
            RECEIVED
          </span>
        </div>
      </div>

      {/* Live Shipment & Cargo Cards Feed */}
      <div className="bg-card rounded-xl border border-border p-3.5 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between border-b border-border pb-2.5 gap-2">
          <h3 className="text-xs sm:text-sm font-mono font-black uppercase tracking-wider text-foreground flex items-center gap-2">
            <Truck size={16} className="text-emerald-500" /> Live Shipments & Cargo Logistics Status
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "All Live & Logistics" },
                { id: "upcoming", label: `Upcoming (${logisticsQuickInsights.upcomingCount})` },
                { id: "delivered", label: `Delivered (${logisticsQuickInsights.deliveredCount})` },
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFeedFilter(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold border transition-all cursor-pointer ${
                  feedFilter === tab.id
                    ? "bg-primary text-primary-foreground border-primary shadow-xs"
                    : "bg-secondary/50 text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            ))}
            <div className="flex items-center gap-1.5 text-[11px] text-primary font-mono bg-primary/10 px-2 py-1 rounded-lg border border-primary/20 font-bold">
              <RefreshCw size={12} className="animate-spin text-primary" /> Live Sync
            </div>
          </div>
        </div>

        {!lastShipments || lastShipments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-5 text-center space-y-1.5 font-mono text-xs">
            <Truck size={24} className="mx-auto text-muted-foreground/60 mb-1" />
            <p className="font-bold text-foreground">
              {feedFilter === "upcoming"
                ? "No Upcoming Logistics Deliveries Scheduled"
                : feedFilter === "delivered"
                ? "No Completed Logistics Deliveries Yet"
                : "No Live Shipments or Upcoming Logistics Recorded"}
            </p>
            <p className="text-muted-foreground text-[11px]">
              Record upcoming purchases & expected delivery dates in the{" "}
              <button
                type="button"
                onClick={() => setPage?.("logistics")}
                className="text-cyan-600 dark:text-cyan-400 font-bold underline cursor-pointer"
              >
                Logistics
              </button>{" "}
              section to monitor real-time arrival insights here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-3.5">
            {lastShipments.map((ship, idx) => (
              <ShipmentLedBoardCard
                key={ship?.id || idx}
                ship={ship}
                products={products}
                idx={idx}
                onOpenLogistics={setPage ? () => setPage("logistics") : undefined}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Perishables Freshness Monitor ──────────────────────────────────────────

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
        note: `Automatic cleanup of expired batch`,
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
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-border/80 pb-4">
        <div>
          <h2 className="text-2xl font-semibold text-foreground font-serif flex items-center gap-2">
            <AlertTriangle className="text-amber-500" size={24} /> Perishables Freshness & AI Waste Prevention
          </h2>
          <p className="text-muted-foreground text-xs font-mono mt-0.5">
            Track shelf-life degradation in refrigerated godowns (M–R) and trigger AI clearance promotions.
          </p>
        </div>
      </div>

      {/* AI Clearance Bundle & Waste Mitigation Banner */}
      {clearanceEligible.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 space-y-3">
          <div className="flex justify-between items-center">
            <span className="text-xs font-mono font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider flex items-center gap-2">
              <Sparkles size={16} className="text-amber-500 animate-pulse" /> AI Spoilage Waste Prevention & Clearance Suggester ({clearanceEligible.length} Active Deals)
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {clearanceEligible.map((b, i) => (
              <div key={i} className="bg-card border border-amber-200 dark:border-amber-900/40 p-3 rounded-lg flex flex-col justify-between gap-2 shadow-sm">
                <div>
                  <div className="flex justify-between items-start">
                    <span className="font-semibold text-foreground text-xs">{b.product.name}</span>
                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 bg-amber-500 text-white rounded">
                      -{b.suggestedDiscountPercent}% OFF
                    </span>
                  </div>
                  <div className="text-[10px] text-muted-foreground font-mono mt-1">
                    Godown {b.entry.godown} • {b.daysRemaining} days to expire
                  </div>
                  <div className="mt-1 flex items-baseline gap-2 font-mono">
                    <span className="text-xs font-bold text-emerald-600">MVR {b.suggestedClearanceRate}/{b.product.unit}</span>
                    <span className="text-[10px] line-through text-muted-foreground">MVR {b.product.sellPrice}</span>
                  </div>
                </div>

                {onLoadClearancePromo && (
                  <button
                    type="button"
                    onClick={() => onLoadClearancePromo(b.product, b.entry.godown, b.suggestedClearanceRate, Math.min(20, b.product.stock))}
                    className="w-full py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-mono text-[10px] font-bold rounded flex items-center justify-center gap-1 transition-colors uppercase tracking-wider"
                  >
                    <ShoppingCart size={12} /> Apply Clearance to Sales Billing
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {perishableBatches.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-8 text-center text-muted-foreground">
          <Warehouse size={32} className="mx-auto mb-2 opacity-50" />
          <p className="text-sm">No fresh perishable batches (Fruits/Vegetables) are currently tracked.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {perishableBatches.map((batch, idx) => {
            const getProgressColor = () => {
              if (batch.status === "expired") return "bg-destructive";
              if (batch.status === "warning") return "bg-amber-500";
              return "bg-green-600";
            };

            return (
              <div key={idx} className="bg-card border border-border rounded-xl p-4 flex flex-col justify-between gap-4 transition-all hover:shadow-md">
                <div className="space-y-2">
                  <div className="flex items-start justify-between">
                    <div>
                      <h4 className="font-semibold text-foreground text-sm">{batch.product.name}</h4>
                      <div className="text-[10px] text-muted-foreground font-mono font-medium">Lot Received: {formatDDMMYYYY(batch.entry.date)}</div>
                    </div>
                    <Badge label={`Godown ${batch.entry.godown}`} color={CATEGORY_COLORS[batch.product.category]} />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-muted-foreground font-medium">Freshness Level</span>
                      <span className="font-semibold">{batch.freshnessPercent}%</span>
                    </div>
                    <div className="w-full bg-secondary h-2 rounded-full overflow-hidden">
                      <div className={`h-full ${getProgressColor()} transition-all`} style={{ width: `${batch.freshnessPercent}%` }} />
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1">
                    <span className="text-muted-foreground font-mono">Days to Spoil:</span>
                    <span className={`font-semibold font-mono ${batch.status === "expired" ? "text-destructive" : batch.status === "warning" ? "text-amber-500" : "text-foreground"}`}>
                      {batch.isExpired ? "Expired" : `${batch.daysRemaining} days`}
                    </span>
                  </div>
                </div>

                <div className="border-t border-border pt-3 flex justify-between items-center">
                  <div className="text-xs">
                    <span className="text-muted-foreground font-mono">Qty: </span>
                    <span className="font-semibold font-mono text-foreground">{batch.product.stock} {batch.product.unit}</span>
                  </div>

                  {batch.isExpired ? (
                    <button
                      onClick={() => disposeBatch(batch)}
                      className="px-2.5 py-1 bg-destructive/10 text-destructive border border-destructive/20 hover:bg-destructive hover:text-white rounded text-xs font-mono font-semibold transition-colors"
                    >
                      Write-off Stock
                    </button>
                  ) : (
                    <span className="text-xs font-mono font-bold text-green-600 flex items-center gap-1">
                      <CheckCircle2 size={12} /> OK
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
