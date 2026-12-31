import React, { useState, useEffect, useMemo } from "react";
import { Package, Search, X, PlusCircle, Keyboard, Lock, Filter, Boxes, Warehouse, LayoutGrid, List } from "lucide-react";
import { toast } from "sonner";
import type { Product, StockEntry } from "../types";
import {
  CATEGORY_COLORS,
  fmt,
  fmtAmount,
  formatDDMMYYYY,
  getAvailableMasterCategories,
  getCompanyGodowns,
  getDaysRemainingFromExpiry,
  getGodownDisplayName,
  getPreconfiguredCompanyGodowns,
  parseExpiryDateToTimestamp,
} from "../utils/appUtils";
import {
  collectInventoryGodowns,
  computeInventoryGodownSummaries,
  formatInventoryGodownLabel,
  getProductQtyInGodown,
  normalizeInventoryGodownCode,
} from "../utils/inventoryGodownUtils";
import { computeHeldStockSummary } from "../utils/quotationHoldUtils";
import { computeStockByPackingTypes, formatStockQty } from "../packingUtils";
import {
  Badge
} from "../components/SharedWidgets";
import AddProductModal from "../components/AddProductModal";
import ProductHistoryModal from "../components/ProductHistoryModal";

function InventoryPage({
  products = [],
  entries = [],
  onAddProduct,
  activeCompanyId,
  setPage,
}: {
  products: Product[];
  entries?: StockEntry[];
  onAddProduct: (p: any) =>Promise<boolean>;
  activeCompanyId?: string;
  setPage?: (p: string) =>void;
}) {
  const [search, setSearch] = useState("");
  const [filterCat, setFilterCat] = useState<string>("All");
  const [selectedGodown, setSelectedGodown] = useState<string>("all");
  const [viewLayout, setViewLayout] = useState<"list" | "matrix">("list");
  const [includeZeroInGodown, setIncludeZeroInGodown] = useState<boolean>(false);
  const [serverGodowns, setServerGodowns] = useState<Array<{ id?: string; code?: string; name?: string }>>([]);
  const [godownsTick, setGodownsTick] = useState<number>(0);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [selectedProductForHistory, setSelectedProductForHistory] = useState<Product | null>(null);

  useEffect(() => {
    setSelectedGodown("all");
    setIncludeZeroInGodown(false);
  }, [activeCompanyId]);

  useEffect(() => {
    const onGodownsUpdate = () => setGodownsTick((n) => n + 1);
    window.addEventListener("godowns_updated", onGodownsUpdate);
    window.addEventListener("storage", onGodownsUpdate);
    return () => {
      window.removeEventListener("godowns_updated", onGodownsUpdate);
      window.removeEventListener("storage", onGodownsUpdate);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadGodowns = async () => {
      if (typeof fetch !== "function") return;
      if (!activeCompanyId || activeCompanyId === "all") {
        const companyIds = ["city_sales", "fb_evening", "fb_fihara", "annlee"];
        const combined: Array<{ id?: string; code?: string; name?: string }> = [];
        await Promise.all(
          companyIds.map(async (cId) => {
            const res = await fetch("/api/master/godowns", { headers: { "X-Company-Id": cId } }).catch(() => null);
            if (res && res.ok) {
              const rows = await res.json().catch(() => []);
              if (Array.isArray(rows)) combined.push(...rows);
            }
          })
        );
        if (!cancelled) setServerGodowns(combined);
        return;
      }
      try {
        const res = await fetch("/api/master/godowns", { headers: { "X-Company-Id": activeCompanyId } });
        if (!cancelled && res.ok) {
          const rows = await res.json().catch(() => []);
          if (Array.isArray(rows)) {
            setServerGodowns(rows);
            return;
          }
        }
      } catch {}
      if (!cancelled) setServerGodowns([]);
    };
    void loadGodowns();
    return () => {
      cancelled = true;
    };
  }, [activeCompanyId, godownsTick]);

  const masterCategoriesList = useMemo(() =>{
    return getAvailableMasterCategories(products);
  }, [products, activeCompanyId]);

  const [holdClockTick, setHoldClockTick] = useState<number>(() => Date.now());
  useEffect(() => {
    const intervalId = window.setInterval(() => setHoldClockTick(Date.now()), 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  const heldStockSummary = useMemo(() => {
    return computeHeldStockSummary(entries, products, { activeCompanyId, nowMs: holdClockTick });
  }, [entries, products, activeCompanyId, holdClockTick]);

  const inventoryGodowns = useMemo(() => {
    return collectInventoryGodowns({
      serverGodowns,
      companyGodownCodes: getCompanyGodowns(activeCompanyId),
      defaultGodownCodes: getPreconfiguredCompanyGodowns(activeCompanyId),
      products,
      resolveDisplayName: (code) => getGodownDisplayName(activeCompanyId === "all" ? undefined : activeCompanyId, code),
    });
  }, [serverGodowns, activeCompanyId, products, godownsTick]);

  // Keep selectedGodown valid if company godowns change
  useEffect(() => {
    if (
      selectedGodown !== "all" &&
      inventoryGodowns.length > 0 &&
      !inventoryGodowns.some((g) => g.code === selectedGodown)
    ) {
      setSelectedGodown("all");
    }
  }, [inventoryGodowns, selectedGodown]);

  const godownSummaries = useMemo(() => {
    return computeInventoryGodownSummaries(products, inventoryGodowns, (productId, gCode) =>
      heldStockSummary.getHeldQty(productId, gCode)
    );
  }, [products, inventoryGodowns, heldStockSummary]);

  const activeGodownSummary = useMemo(() => {
    if (selectedGodown === "all") return null;
    return godownSummaries.find((g) => g.code === selectedGodown) || null;
  }, [godownSummaries, selectedGodown]);

  // Helper returning the relevant stock qty for the currently selected godown (or total stock for "all")
  const getScopedQty = (p: Product): number => getProductQtyInGodown(p, selectedGodown);

  // Pre-compute category counts in a single O(P) pass instead of products.filter() per category chip on every render
  const categoryCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products || []) {
      const key = String(p?.category || "").toLowerCase().trim();
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  }, [products]);

  const filtered = useMemo(() =>{
    const searchLower = search.toLowerCase();
    const filterCatLower = filterCat.toLowerCase().trim();
    const withQty: Array<{ p: Product; qty: number }> = [];
    for (const p of products || []) {
      if (!p || !p.name) continue;
      if (searchLower && !p.name.toLowerCase().includes(searchLower)) continue;
      if (filterCat !== "All" && (!p.category || p.category.toLowerCase().trim() !== filterCatLower)) continue;
      const qty = getProductQtyInGodown(p, selectedGodown);
      if (selectedGodown !== "all" && !includeZeroInGodown && qty <= 0) continue;
      withQty.push({ p, qty });
    }
    withQty.sort((a, b) => b.qty - a.qty || a.p.name.localeCompare(b.p.name));
    return withQty.map((x) => x.p);
  }, [products, search, filterCat, selectedGodown, includeZeroInGodown]);

  // Single-pass grand totals over products (replaces 3 separate reduce/filter passes)
  const { grandTotalCostValue, grandTotalStockQty, totalStockedProductsAll } = useMemo(() => {
    let cost = 0;
    let qty = 0;
    let stocked = 0;
    for (const p of products || []) {
      const st = Number(p?.stock) || 0;
      qty += st;
      cost += st * (Number(p?.buyPrice) || 0);
      if (st > 0) stocked += 1;
    }
    return { grandTotalCostValue: cost, grandTotalStockQty: qty, totalStockedProductsAll: stocked };
  }, [products]);

  // Single-pass filtered totals
  const { filteredCostValue, filteredStockQty } = useMemo(() => {
    let cost = 0;
    let qty = 0;
    for (const p of filtered) {
      const q = getProductQtyInGodown(p, selectedGodown);
      qty += q;
      cost += q * (Number(p.buyPrice) || 0);
    }
    return { filteredCostValue: cost, filteredStockQty: qty };
  }, [filtered, selectedGodown]);

  // Per-godown totals across the currently filtered products (only computed when Matrix view is active!)
  const filteredMatrixGodownTotals = useMemo(() => {
    if (viewLayout !== "matrix") return [];
    return computeInventoryGodownSummaries(filtered, inventoryGodowns, (productId, gCode) =>
      heldStockSummary.getHeldQty(productId, gCode)
    );
  }, [viewLayout, filtered, inventoryGodowns, heldStockSummary]);

  // Pre-index recorded batch expiry dates per product in O(N) so 370+ rows render smoothly
  const productExpiryMap = useMemo(() => {
    type BatchExpiryEntry = {
      rawDate: string;
      formattedDate: string;
      ts: number;
      daysLeft?: number;
      godown?: string;
    };

    const companyEntries = (entries || []).filter((e) => {
      if (!e) return false;
      if (activeCompanyId && activeCompanyId !== "all" && (e as any).companyId) {
        return (e as any).companyId === activeCompanyId;
      }
      return true;
    });

    const normGodown = (g?: string) => String(g || "").replace(/^Godown\s+/i, "").trim().toUpperCase();

    // productId -> Map<`${godown}::${formattedDate}`, { rawDate, formattedDate, ts, godown, qty }>
    const batchQtyByProduct = new Map<
      string,
      Map<string, { rawDate: string; formattedDate: string; ts: number; godown: string; qty: number }>
    >();
    const latestRecordedByProduct = new Map<string, { rawDate: string; formattedDate: string; ts: number; godown: string }>();

    const recordIn = (productId: string, rawExp: string, godown: string, qty: number) => {
      if (!productId || !rawExp) return;
      const ts = parseExpiryDateToTimestamp(rawExp);
      if (ts === Infinity) return;
      const formattedDate = formatDDMMYYYY(rawExp) || rawExp;
      const g = normGodown(godown);
      let map = batchQtyByProduct.get(productId);
      if (!map) {
        map = new Map();
        batchQtyByProduct.set(productId, map);
      }
      const key = `${g}::${formattedDate}`;
      const existing = map.get(key);
      if (existing) {
        existing.qty += qty;
      } else {
        map.set(key, { rawDate: rawExp, formattedDate, ts, godown: g, qty });
      }
      latestRecordedByProduct.set(productId, { rawDate: rawExp, formattedDate, ts, godown: g });
    };

    const recordOut = (productId: string, rawExp: string, godown: string, qty: number) => {
      if (!productId || !rawExp) return;
      const formattedDate = formatDDMMYYYY(rawExp) || rawExp;
      const g = normGodown(godown);
      const map = batchQtyByProduct.get(productId);
      if (!map) return;
      const existing = map.get(`${g}::${formattedDate}`);
      if (existing) {
        existing.qty -= qty;
      }
    };

    for (const e of companyEntries) {
      const sub = String(e.subType || "").toLowerCase();
      if (sub === "quotation" || sub === "purchase_order" || sub === "logistics") continue;
      const items =
        Array.isArray(e.items) && e.items.length > 0
          ? e.items
          : e.productId
          ? [{ productId: e.productId, godown: e.godown, quantity: e.quantity || 0, expiryDate: e.expiryDate }]
          : [];

      for (const it of items as any[]) {
        if (!it?.productId) continue;
        const rawExp = String(it.expiryDate || e.expiryDate || "").trim();
        if (!rawExp) continue;
        const qty = Math.max(0, Number(it.quantity) || 0);
        if (e.type === "in") {
          recordIn(it.productId, rawExp, it.godown || e.godown || "", qty);
        } else if (e.type === "out") {
          recordOut(it.productId, rawExp, it.godown || e.godown || "", qty);
        }
      }
    }

    const result = new Map<string, BatchExpiryEntry[]>();
    for (const p of products || []) {
      if (!p?.id) continue;
      const activeGodowns = new Set<string>();
      Object.entries(p.godownStocks || {}).forEach(([gKey, val]) => {
        if (Number(val) > 0) activeGodowns.add(normGodown(gKey));
      });

      const rawMap = batchQtyByProduct.get(p.id);
      const activeBatches: BatchExpiryEntry[] = [];
      if (rawMap) {
        const dedupByDate = new Map<string, BatchExpiryEntry>();
        const candidates = Array.from(rawMap.values()).filter((b) => {
          if (b.qty <= 0) return false;
          if (activeGodowns.size > 0 && b.godown && !activeGodowns.has(b.godown)) return false;
          return true;
        });
        const sourceList =
          candidates.length > 0
            ? candidates
            : Array.from(rawMap.values()).filter((b) => b.qty > 0);
        sourceList.sort((a, b) => a.ts - b.ts);
        for (const b of sourceList) {
          if (!dedupByDate.has(b.formattedDate)) {
            dedupByDate.set(b.formattedDate, {
              rawDate: b.rawDate,
              formattedDate: b.formattedDate,
              ts: b.ts,
              daysLeft: getDaysRemainingFromExpiry(b.rawDate),
              godown: b.godown || undefined,
            });
          }
        }
        activeBatches.push(...dedupByDate.values());
      }

      if (activeBatches.length === 0 && (Number(p.stock) || 0) > 0) {
        const latest = latestRecordedByProduct.get(p.id);
        if (latest) {
          activeBatches.push({
            rawDate: latest.rawDate,
            formattedDate: latest.formattedDate,
            ts: latest.ts,
            daysLeft: getDaysRemainingFromExpiry(latest.rawDate),
            godown: latest.godown || undefined,
          });
        }
      }

      result.set(p.id, activeBatches);
    }
    return result;
  }, [entries, products, activeCompanyId]);

  const filteredExpiringStats = useMemo(() => {
    let expired = 0;
    let soon = 0;
    for (const p of filtered) {
      const list = productExpiryMap.get(p.id) || [];
      if (list.length === 0) continue;
      const earliestDays = list[0].daysLeft;
      if (earliestDays !== undefined) {
        if (earliestDays < 0) expired++;
        else if (earliestDays <= 30) soon++;
      }
    }
    return { expired, soon };
  }, [filtered, productExpiryMap]);

  const avgBuyRate = grandTotalStockQty >0 ? (grandTotalCostValue / grandTotalStockQty) : 0;
  const filteredAvgBuyRate = filteredStockQty >0 ? (filteredCostValue / filteredStockQty) : 0;

  // Global Ctrl + C hotkey listener
  useEffect(() => {
    const handleGlobalKeys = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key.toLowerCase() === "c" || e.code === "KeyC")) {
        const activeEl = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
        const hasInputSelection =
          activeEl &&
          typeof activeEl.selectionStart === "number" &&
          typeof activeEl.selectionEnd === "number" &&
          activeEl.selectionStart !== activeEl.selectionEnd;
        if (window.getSelection()?.toString() || hasInputSelection) return;
        e.preventDefault();
        if (activeCompanyId === "all") {
          toast.warning("All Companies view is read-only. Switch to a specific company branch to add products.");
          return;
        }
        setIsModalOpen(true);
      }
    };
    window.addEventListener("keydown", handleGlobalKeys);
    return () => window.removeEventListener("keydown", handleGlobalKeys);
  }, [activeCompanyId]);

  // Helper to render godown badges showing where product is located (scoped when a specific godown is selected)
  const renderGodownBadges = (p: Product) =>{
    if (!p || !p.godownStocks) {
      return <span className="text-xs text-muted-foreground">—</span>;
    }

    const godownsMap = new Map<string, number>();

    Object.entries(p.godownStocks).forEach(([gKey, val]) =>{
      const numVal = Number(val) || 0;
      if (numVal <= 0) return;
      const cleanKey = normalizeInventoryGodownCode(gKey);
      if (!cleanKey) return;
      godownsMap.set(cleanKey, (godownsMap.get(cleanKey) || 0) + numVal);
    });

    const entriesToRender =
      selectedGodown !== "all"
        ? (() => {
            const qty = godownsMap.get(selectedGodown) || 0;
            return qty > 0 ? [[selectedGodown, qty] as [string, number]] : [];
          })()
        : Array.from(godownsMap.entries());

    if (entriesToRender.length === 0) {
      return <span className="text-xs text-muted-foreground">—</span>;
    }

    return (
      <div className="flex flex-wrap gap-1">
        {entriesToRender.map(([gName, qty]) => {
          const heldQty = heldStockSummary.getHeldQty(p.id, gName);
          const freeQty = Math.max(0, qty - heldQty);
          const holdingDetails = heldQty > 0 ? heldStockSummary.getHoldingQuotations(p.id, gName) : [];
          const holdingRefs = Array.from(new Set(holdingDetails.map((h) => h.refNo))).join(", ");
          const hasBillHold = holdingDetails.some((h) => h.sourceType === "sales_bill");
          const hasQuoteHold = holdingDetails.some((h) => h.sourceType !== "sales_bill");
          const holdSourceLabel =
            hasBillHold && hasQuoteHold
              ? "pending Sales Bill(s) (6h) / Quotation(s)"
              : hasBillHold
              ? "pending Sales Bill(s) awaiting Delivery Note (6h hold)"
              : "quotation(s)";
          const gBreakdown = computeStockByPackingTypes(qty, p);
          const gBreakdownLabel = gBreakdown.map((b) => `${b.packingType}: ${b.formattedQty}`).join(" · ");
          const unitLower = String(p.unit || "units").trim().toLowerCase();
          const packingExtras = gBreakdown.filter(
            (b) => Math.abs(b.multiplier - 1) > 1e-6 || b.packingType.trim().toLowerCase() !== unitLower
          );
          const baseLabel = `${formatStockQty(qty)} ${p.unit || ""}`.trim();
          const packingLabel = packingExtras.map((b) => `${b.packingType}: ${b.formattedQty}`).join(" · ");
          const isHighlighted = selectedGodown !== "all" && selectedGodown === gName;
          return (
            <span
              key={gName}
              className={`px-1.5 py-0.5 rounded text-[11px] font-medium tabular-nums border inline-flex flex-wrap items-center gap-1 ${
                isHighlighted
                  ? "border-primary/40 bg-primary/10 text-foreground"
                  : "border-border bg-secondary/70 text-foreground"
              }`}
              title={
                heldQty > 0
                  ? `Godown ${gName}: ${baseLabel}${packingLabel ? ` | ${packingLabel}` : ""} | 🔒 ${formatStockQty(heldQty)} held by ${holdSourceLabel} [${holdingRefs}] | ${formatStockQty(freeQty)} available`
                  : `Godown ${gName}: ${baseLabel}${packingLabel ? ` | ${gBreakdownLabel}` : ""}`
              }
            >
              <span>
                {gName}{" "}
                <span className="font-semibold text-foreground">({baseLabel})</span>
                {packingLabel && (
                  <span className="ml-1 text-[10px] font-mono text-primary">
                    [{packingLabel}]
                  </span>
                )}
              </span>
              {heldQty > 0 && (
                <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40 text-[9.5px] font-mono font-bold">
                  🔒 {formatStockQty(heldQty)} held
                </span>
              )}
            </span>
          );
        })}
      </div>
    );
  };

  // Reset selectedIndex to 0 whenever search, category, or godown filter changes
  useEffect(() =>{
    setSelectedIndex(0);
  }, [search, filterCat, selectedGodown, viewLayout]);

  // Handle Keyboard Arrow Navigation & Enter Selection
  const handleKeyDown = (e: React.KeyboardEvent) =>{
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex(prev =>Math.min(filtered.length - 1, prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex(prev =>Math.max(0, prev - 1));
    } else if (e.key === "Enter"&& filtered.length >0) {
      e.preventDefault();
      const prod = filtered[selectedIndex] || filtered[0];
      if (prod) {
        setSelectedProductForHistory(prod);
      }
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 pb-3 border-b border-border">
        <div>
          <h1 className="text-lg font-semibold tracking-[-0.015em] text-foreground">Inventory ledger</h1>
          <p className="text-muted-foreground text-xs mt-0.5">Master product catalog, godown distribution, and closing stock valuation</p>
        </div>
        {activeCompanyId === "all"? (
          <div className="px-3 py-1.5 bg-amber-500/10 border border-amber-500/25 rounded-md flex items-center gap-1.5 text-amber-700 dark:text-amber-400 text-xs font-medium">
            <Lock size={14} />Read-only view (All companies)
          </div>
        ) : (
          <button
            onClick={() =>setIsModalOpen(true)}
            className="flex items-center gap-2 px-3.5 py-2 bg-primary text-primary-foreground rounded-md text-xs font-medium hover:opacity-95 transition-opacity"
          >
            <PlusCircle size={15} />Add product
          </button>
        )}
      </div>

      {/* Stock Inventory Valuation & Closing Stock Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 bg-card border border-border rounded-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              {activeGodownSummary ? `${formatInventoryGodownLabel(activeGodownSummary)} cost value` : "Total stock cost value"}
            </span>
            <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-secondary text-muted-foreground border border-border">
              {activeGodownSummary ? activeGodownSummary.code : "Closing stock"}
            </span>
          </div>
          <div className="text-[22px] leading-tight font-semibold tabular-nums tracking-[-0.02em] text-foreground mt-1.5">
            {fmt(activeGodownSummary ? activeGodownSummary.totalCostValue : grandTotalCostValue)}
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums mt-1">
            <span>
              {activeGodownSummary
                ? `Branch total: ${fmt(grandTotalCostValue)}`
                : filtered.length !== products.length
                ? `Showing ${filtered.length} of ${products.length} items`
                : `All ${products.length} products`}
            </span>
            {(filtered.length !== products.length || selectedGodown !== "all") && (
              <span className="text-foreground font-medium">Visible: {fmt(filteredCostValue)}</span>
            )}
          </div>
        </div>

        <div className="p-3.5 bg-card border border-border rounded-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              {activeGodownSummary ? `${activeGodownSummary.code} stock on hand` : "Total stock on hand"}
            </span>
            <Package size={15} className="text-muted-foreground"/>
          </div>
          <div className="text-[22px] leading-tight font-semibold tabular-nums tracking-[-0.02em] text-foreground mt-1.5">
            {(activeGodownSummary ? activeGodownSummary.totalQty : grandTotalStockQty).toLocaleString()}{" "}
            <span className="text-xs font-normal text-muted-foreground">units</span>
          </div>
          <div className="text-xs text-muted-foreground tabular-nums mt-1">
            {activeGodownSummary ? (
              <>
                {activeGodownSummary.stockedItemsCount} stocked items ·{" "}
                {activeGodownSummary.heldQty > 0 ? (
                  <strong className="text-amber-700 dark:text-amber-400 font-medium">
                    🔒 {formatStockQty(activeGodownSummary.heldQty)} held
                  </strong>
                ) : (
                  <>Branch total: {grandTotalStockQty.toLocaleString()}</>
                )}
              </>
            ) : (
              <>Weighted avg buy rate: <strong className="text-foreground font-medium">{fmt(avgBuyRate)}</strong></>
            )}
          </div>
        </div>

        <div className="p-3.5 bg-card border border-border rounded-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              Closing stock valuation
            </span>
            <span className="inline-flex h-2 w-2 rounded-full bg-primary"aria-hidden="true"/>
          </div>
          <div className="text-[22px] leading-tight font-semibold tabular-nums tracking-[-0.02em] text-primary mt-1.5">
            {fmt(grandTotalCostValue)}
          </div>
          <div className="text-xs text-muted-foreground mt-1 flex items-center justify-between">
            <span>Linked to closing ledger</span>
            {setPage && (
              <button
                type="button"
                onClick={() =>setPage("closing-stock-entry")}
                className="text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                Reconcile
              </button>
            )}
          </div>
        </div>

        <div className="p-3.5 bg-card border border-border rounded-lg flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Product catalog
              </span>
              <Boxes size={15} className="text-muted-foreground"/>
            </div>
            <div className="text-[22px] leading-tight font-semibold tabular-nums tracking-[-0.02em] text-foreground mt-1.5">
              {filtered.length} <span className="text-xs font-normal text-muted-foreground">of {products.length} products</span>
            </div>
          </div>
          <div className="text-xs text-muted-foreground tabular-nums mt-1 flex items-center justify-between pt-1.5 border-t border-border/70">
            <span>{inventoryGodowns.length} Godowns · {masterCategoriesList.length} Categories</span>
            {setPage && (
              <button
                type="button"
                onClick={() =>setPage("reports-closing-stock")}
                className="font-medium text-primary hover:underline text-xs cursor-pointer"
              >
                Audit report
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Godown-Wise Stock Visibility Strip */}
      <div className="bg-card border border-border rounded-lg p-3.5 space-y-2.5" data-godown-visibility-panel="true">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Warehouse size={15} className="text-primary" />
            <span className="text-xs font-semibold text-foreground">
              Godown-wise stock visibility ({inventoryGodowns.length} {inventoryGodowns.length === 1 ? "Godown" : "Godowns"})
            </span>
            {selectedGodown !== "all" && (
              <button
                type="button"
                onClick={() => setSelectedGodown("all")}
                className="px-2 py-0.5 rounded text-[11px] font-medium bg-primary/10 text-primary border border-primary/25 hover:bg-primary/15 transition-colors cursor-pointer"
              >
                Showing {selectedGodown} ×
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {selectedGodown !== "all" && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeZeroInGodown}
                  onChange={(e) => setIncludeZeroInGodown(e.target.checked)}
                  className="rounded border-border accent-primary"
                />
                <span>Include 0-stock items</span>
              </label>
            )}
            <div className="inline-flex items-center bg-secondary/70 border border-border rounded-md p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setViewLayout("list")}
                className={`px-2.5 py-1 rounded inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  viewLayout === "list"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <List size={12} /> List view
              </button>
              <button
                type="button"
                onClick={() => setViewLayout("matrix")}
                className={`px-2.5 py-1 rounded inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  viewLayout === "matrix"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <LayoutGrid size={12} /> Godown matrix
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
          <button
            type="button"
            onClick={() => setSelectedGodown("all")}
            className={`text-left p-2.5 rounded-lg border transition-all cursor-pointer ${
              selectedGodown === "all"
                ? "bg-primary/10 border-primary ring-1 ring-primary/30"
                : "bg-secondary/35 border-border hover:bg-secondary/70"
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-semibold text-foreground truncate">All Godowns</span>
              <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-card border border-border text-muted-foreground">
                ALL
              </span>
            </div>
            <div className="text-sm font-bold tabular-nums text-primary mt-1 truncate">
              {fmt(grandTotalCostValue)}
            </div>
            <div className="text-[11px] text-muted-foreground tabular-nums mt-0.5 truncate">
              {grandTotalStockQty.toLocaleString()} units · {totalStockedProductsAll} items
            </div>
          </button>

          {godownSummaries.map((g) => {
            const isSelected = selectedGodown === g.code;
            return (
              <button
                key={g.code}
                type="button"
                onClick={() => setSelectedGodown(isSelected ? "all" : g.code)}
                className={`text-left p-2.5 rounded-lg border transition-all cursor-pointer ${
                  isSelected
                    ? "bg-primary/10 border-primary ring-1 ring-primary/30"
                    : "bg-secondary/35 border-border hover:bg-secondary/70"
                }`}
                title={`Click to filter Inventory to ${formatInventoryGodownLabel(g)} (${g.stockedItemsCount} stocked items, ${g.totalQty.toLocaleString()} units, cost value ${fmt(g.totalCostValue)})`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-foreground truncate">
                    {formatInventoryGodownLabel(g)}
                  </span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-bold border ${
                      isSelected
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-card text-foreground border-border"
                    }`}
                  >
                    {g.code}
                  </span>
                </div>
                <div className="text-sm font-bold tabular-nums text-foreground mt-1 truncate">
                  {fmt(g.totalCostValue)}
                </div>
                <div className="flex items-center justify-between gap-1 text-[11px] text-muted-foreground tabular-nums mt-0.5">
                  <span className="truncate">
                    {g.totalQty.toLocaleString()} units · {g.stockedItemsCount} items
                  </span>
                  {g.heldQty > 0 && (
                    <span className="shrink-0 px-1 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35 text-[9.5px] font-mono font-bold">
                      🔒 {formatStockQty(g.heldQty)}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Search & Category Filter Toolbar */}
      <div className="bg-card border border-border rounded-lg p-3 space-y-3">
        <div className="relative w-full">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"/>
          <input
            value={search}
            onChange={e =>setSearch(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search products by name (use Up/Down keys to select, press Enter for 360 history)..."
            className="w-full pl-9 pr-9 py-2 text-base sm:text-sm rounded-md border border-border bg-input-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          {search && (
            <button
              type="button"
              onClick={() =>setSearch("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground rounded transition-colors"
              title="Clear search"
            >
              <X size={15} />
            </button>
          )}
        </div>

        {/* Dynamic Master Category Filter Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
          <span className="text-xs font-medium text-muted-foreground whitespace-nowrap mr-1 flex items-center gap-1">
            <Filter size={13} />Category:
          </span>
          <button
            onClick={() =>setFilterCat("All")}
            className={`px-3 py-1 rounded-md text-xs tabular-nums whitespace-nowrap transition-colors ${
              filterCat === "All"
                ? "bg-primary text-primary-foreground font-medium"
                : "bg-secondary/70 text-foreground hover:bg-secondary border border-border/70"
            }`}
          >
            All ({products.length})
          </button>
          {masterCategoriesList.map(cat =>{
            const catKey = cat.toLowerCase().trim();
            const isSelected = filterCat.toLowerCase().trim() === catKey;
            const count = categoryCountMap.get(catKey) || 0;
            return (
              <button
                key={cat}
                onClick={() =>setFilterCat(cat)}
                className={`px-3 py-1 rounded-md text-xs tabular-nums whitespace-nowrap transition-colors ${
                  isSelected
                    ? "bg-primary text-primary-foreground font-medium"
                    : "bg-secondary/70 text-foreground hover:bg-secondary border border-border/70"
                }`}
              >
                {cat} {count >0 ? `(${count})`: ""}
              </button>
            );
          })}
        </div>
      </div>

      {/* Ledger Data Table (List View or Godown-Wise Stock Matrix) */}
      {viewLayout === "matrix" ? (
        <div className="bg-card rounded-lg border border-border overflow-hidden" data-godown-matrix="true">
          <div className="overflow-x-auto max-h-[calc(100dvh-16rem)] overflow-y-auto custom-scrollbar relative">
            <table className="w-full border-collapse">
              <thead className="sticky top-0 z-20 bg-secondary border-b border-border">
                <tr>
                  <th className="text-left px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary sticky left-0 z-30 min-w-[200px] border-r border-border/70">
                    Product
                  </th>
                  <th className="text-left px-3 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">
                    Category
                  </th>
                  {inventoryGodowns.map((g) => (
                    <th
                      key={g.code}
                      onClick={() => setSelectedGodown(selectedGodown === g.code ? "all" : g.code)}
                      className={`text-right px-3 py-2.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors border-l border-border/50 ${
                        selectedGodown === g.code
                          ? "bg-primary/15 text-primary"
                          : "bg-secondary text-foreground hover:bg-secondary/70"
                      }`}
                      title={`Click to filter by ${formatInventoryGodownLabel(g)}`}
                    >
                      <div>{g.code}</div>
                      {g.name && g.name.toUpperCase() !== g.code && g.name.toUpperCase() !== `GODOWN ${g.code}` && (
                        <div className="text-[10px] font-normal text-muted-foreground truncate max-w-[110px] ml-auto">
                          {g.name}
                        </div>
                      )}
                    </th>
                  ))}
                  <th className="text-right px-3.5 py-2.5 text-xs font-semibold text-foreground bg-secondary border-l border-border">
                    Total stock
                  </th>
                  <th className="text-right px-3.5 py-2.5 text-xs font-semibold text-foreground bg-secondary border-l border-border">
                    {selectedGodown !== "all" ? `${selectedGodown} cost value` : "Total stock cost value"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={inventoryGodowns.length + 4} className="text-center py-10 px-4 text-muted-foreground text-xs">
                      {search
                        ? `No catalog products match "${search}" in the selected godown filter.`
                        : "No stocked products match the active godown / category filters."}
                    </td>
                  </tr>
                ) : (
                  filtered.map((p, i) => {
                    const isSelected = i === selectedIndex;
                    const scopedQty = getScopedQty(p);
                    const totalQty = Number(p.stock) || 0;
                    return (
                      <tr
                        key={p.id}
                        onClick={() => {
                          setSelectedIndex(i);
                          setSelectedProductForHistory(p);
                        }}
                        className={`border-b border-border/70 cursor-pointer transition-colors ${
                          isSelected ? "bg-primary/10 text-foreground" : "hover:bg-secondary/40"
                        }`}
                      >
                        <td className="px-3.5 py-2 sticky left-0 z-10 bg-card border-r border-border/70">
                          <div className="flex items-center gap-2">
                            {isSelected && <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" aria-hidden="true" />}
                            <div>
                              <div className={`text-xs sm:text-sm ${isSelected ? "font-semibold text-primary" : "font-medium text-foreground"}`}>
                                {p.name}
                              </div>
                              <div className="text-[11px] text-muted-foreground">per {p.unit}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <Badge label={p.category} color={CATEGORY_COLORS[p.category]} />
                        </td>
                        {inventoryGodowns.map((g) => {
                          const gQty = getProductQtyInGodown(p, g.code);
                          const heldQty = heldStockSummary.getHeldQty(p.id, g.code);
                          const isColSelected = selectedGodown === g.code;
                          return (
                            <td
                              key={g.code}
                              className={`px-3 py-2 text-right tabular-nums text-xs border-l border-border/40 whitespace-nowrap ${
                                isColSelected ? "bg-primary/5" : ""
                              }`}
                            >
                              {gQty > 0 ? (
                                <div className="inline-flex flex-col items-end">
                                  <span className="font-semibold text-foreground">
                                    {formatStockQty(gQty)} <span className="text-[10px] font-normal text-muted-foreground">{p.unit}</span>
                                  </span>
                                  {heldQty > 0 && (
                                    <span className="text-[9.5px] font-mono font-bold text-amber-700 dark:text-amber-300">
                                      🔒 {formatStockQty(heldQty)} held
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-muted-foreground/45">—</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="px-3.5 py-2 text-right tabular-nums text-xs font-bold text-foreground border-l border-border whitespace-nowrap">
                          {formatStockQty(selectedGodown !== "all" ? scopedQty : totalQty)}{" "}
                          <span className="text-[10px] font-normal text-muted-foreground">{p.unit}</span>
                        </td>
                        <td className="px-3.5 py-2 text-right tabular-nums text-xs font-semibold text-foreground bg-secondary/25 border-l border-border whitespace-nowrap">
                          {fmt(scopedQty * (Number(p.buyPrice) || 0))}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="sticky bottom-0 z-20 bg-secondary border-t border-border">
                <tr>
                  <td colSpan={2} className="px-3.5 py-2.5 text-xs font-semibold text-foreground sticky left-0 z-30 bg-secondary border-r border-border/70">
                    <div>Godown-wise totals ({filtered.length} products)</div>
                    <div className="text-[10px] font-normal text-muted-foreground">Units &amp; cost valuation per godown</div>
                  </td>
                  {filteredMatrixGodownTotals.map((g) => (
                    <td
                      key={g.code}
                      className={`px-3 py-2.5 text-right tabular-nums border-l border-border/50 whitespace-nowrap ${
                        selectedGodown === g.code ? "bg-primary/15" : ""
                      }`}
                    >
                      <div className="text-xs font-bold text-foreground">{g.totalQty.toLocaleString()}</div>
                      <div className="text-[10px] font-medium text-primary">{fmt(g.totalCostValue)}</div>
                    </td>
                  ))}
                  <td className="px-3.5 py-2.5 text-right tabular-nums font-bold text-xs text-foreground border-l border-border whitespace-nowrap">
                    {filteredStockQty.toLocaleString()} units
                  </td>
                  <td className="px-3.5 py-2.5 text-right tabular-nums font-bold text-sm text-primary border-l border-border whitespace-nowrap">
                    {fmt(filteredCostValue)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : (
      <div className="bg-card rounded-lg border border-border overflow-hidden">
        <div className="overflow-x-auto max-h-[calc(100dvh-16rem)] overflow-y-auto custom-scrollbar relative">
          <table className="w-full border-collapse">
            <thead className="sticky top-0 z-20 bg-secondary border-b border-border">
              <tr>
                <th className="text-left px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Product</th>
                <th className="text-left px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Packing types</th>
                <th className="text-left px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Category</th>
                <th className="text-left px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">
                  {selectedGodown !== "all" ? `Godown (${selectedGodown})` : "Godown"}
                </th>
                <th className="text-right px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Expiry date</th>
                <th className="text-right px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Est. buy rate</th>
                <th className="text-right px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Est. sell rate</th>
                <th className="text-right px-3.5 py-2.5 text-xs font-medium text-foreground bg-secondary">
                  {selectedGodown !== "all" ? `${selectedGodown} stock cost value` : "Total stock cost value"}
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-10 px-4 text-muted-foreground text-xs">
                    {search
                      ? `No catalog products match "${search}". Clear the search query or switch godown / category filters.`
                      : selectedGodown !== "all"
                      ? `No stocked items currently in Godown ${selectedGodown}. Toggle "Include 0-stock items" or switch godown above.`
                      : "Branch stock catalog is empty. Press Ctrl+C or click Add product to register an item."}
                  </td>
                </tr>
              ) : (
                filtered.map((p, i) =>{
                  const isSelected = i === selectedIndex;
                  const scopedQty = getScopedQty(p);
                  const rawExpList = productExpiryMap.get(p.id) || [];
                  const scopedExpList =
                    selectedGodown !== "all"
                      ? (() => {
                          const byG = rawExpList.filter((exp) => exp.godown === selectedGodown);
                          return byG.length > 0 ? byG : rawExpList;
                        })()
                      : rawExpList;
                  return (
                    <tr
                      key={p.id}
                      onClick={() =>{
                        setSelectedIndex(i);
                        setSelectedProductForHistory(p);
                      }}
                      className={`border-b border-border/70 cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-primary/10 text-foreground"
                          : "hover:bg-secondary/40"
                      }`}
                    >
                      <td className="px-3.5 py-2.5">
                        <div className="flex items-center gap-2">
                          {isSelected && <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0"aria-hidden="true"/>}
                          <div>
                            <div className={`text-sm ${isSelected ? "font-semibold text-primary": "font-medium text-foreground"}`}>
                              {p.name}
                            </div>
                            <div className="text-xs text-muted-foreground">per {p.unit}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5">
                        {p.packingTypes && p.packingTypes.length >0 ? (
                          <div className="flex flex-wrap gap-1">
                            {p.packingTypes.map((pt: string, idx: number) =>{
                              const pPrice = (p as any).packingPrices?.[pt];
                              return (
                                <span key={idx} className="px-1.5 py-0.5 rounded text-[11px] font-medium tabular-nums bg-secondary text-foreground border border-border">
                                  {pt} {pPrice ? `(MVR ${fmtAmount(pPrice)})`: ""}
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">{p.packingType || `per ${p.unit}`}</span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <Badge label={p.category} color={CATEGORY_COLORS[p.category]} />
                      </td>
                      <td className="px-3.5 py-2.5">
                        {renderGodownBadges(p)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        {(() => {
                          const expList = scopedExpList;
                          if (expList.length === 0) {
                            return (
                              <span
                                className="text-xs text-muted-foreground"
                                title="No expiry date recorded on purchase or stock entry"
                              >
                                —
                              </span>
                            );
                          }
                          const showGodownTag = selectedGodown === "all" && expList.length > 1;
                          return (
                            <div className="flex flex-col items-end gap-1">
                              {expList.slice(0, 3).map((exp) => {
                                const days = exp.daysLeft;
                                const isExpired = days !== undefined && days < 0;
                                const isCritical = days !== undefined && days >= 0 && days <= 30;
                                const isWarning = days !== undefined && days > 30 && days <= 60;
                                const pillCls = isExpired
                                  ? "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/35"
                                  : isCritical
                                  ? "bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30"
                                  : isWarning
                                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35"
                                  : "bg-secondary/70 text-foreground border-border";
                                const statusHint =
                                  days === undefined
                                    ? ""
                                    : isExpired
                                    ? `Expired ${Math.abs(days)}d ago`
                                    : days === 0
                                    ? "Expires today"
                                    : `${days}d left`;
                                return (
                                  <span
                                    key={`${exp.formattedDate}-${exp.godown || ""}`}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold border whitespace-nowrap ${pillCls}`}
                                    title={`${exp.godown ? `Godown ${exp.godown} · ` : ""}Expiry: ${exp.formattedDate}${statusHint ? ` (${statusHint})` : ""}`}
                                  >
                                    {showGodownTag && exp.godown && (
                                      <span className="text-[10px] opacity-75">{exp.godown}:</span>
                                    )}
                                    <span>{exp.formattedDate}</span>
                                    {(isExpired || isCritical) && (
                                      <span className="text-[9.5px] font-sans font-bold uppercase">
                                        {isExpired ? "EXP" : `${days}d`}
                                      </span>
                                    )}
                                  </span>
                                );
                              })}
                              {expList.length > 3 && (
                                <span className="text-[10px] text-muted-foreground font-medium">
                                  +{expList.length - 3} more
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-sm text-muted-foreground">{fmt(p.buyPrice)}</td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-sm text-primary font-medium">{fmt(p.sellPrice)}</td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-sm text-foreground font-semibold bg-secondary/25">
                        <div>{fmt(scopedQty * p.buyPrice)}</div>
                        {selectedGodown !== "all" && (Number(p.stock) || 0) > scopedQty && (
                          <div className="text-[10px] font-normal text-muted-foreground">
                            All: {formatStockQty(p.stock)} {p.unit}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-20 bg-secondary border-t border-border">
              <tr>
                <td colSpan={4} className="px-3.5 py-3 text-xs font-semibold text-foreground">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-foreground">
                      {selectedGodown !== "all" ? `Godown ${selectedGodown} total` : "Grand total (Closing stock)"}
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-primary/10 text-primary border border-primary/25">
                      {selectedGodown !== "all" ? `${filteredStockQty.toLocaleString()} units` : "Live closing valuation"}
                    </span>
                    {(filtered.length !== products.length || selectedGodown !== "all") && (
                      <span className="text-xs text-muted-foreground font-normal tabular-nums">
                        (Showing {filtered.length} of {products.length} products; branch total: {fmt(grandTotalCostValue)})
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-3.5 py-3 text-right tabular-nums text-xs">
                  {filteredExpiringStats.expired > 0 || filteredExpiringStats.soon > 0 ? (
                    <div className="flex flex-col items-end gap-0.5">
                      {filteredExpiringStats.expired > 0 && (
                        <span className="font-semibold text-red-600 dark:text-red-400">
                          {filteredExpiringStats.expired} expired
                        </span>
                      )}
                      {filteredExpiringStats.soon > 0 && (
                        <span className="font-semibold text-amber-600 dark:text-amber-400">
                          {filteredExpiringStats.soon} expiring ≤30d
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-3.5 py-3 text-right tabular-nums font-medium text-xs text-muted-foreground">
                  {filteredAvgBuyRate >0 ? fmt(filteredAvgBuyRate) : "—"}
                  <div className="text-[11px] font-normal text-muted-foreground">Avg buy rate</div>
                </td>
                <td className="px-3.5 py-3 text-right font-medium text-xs text-muted-foreground">
                  —
                </td>
                <td className="px-3.5 py-3 text-right tabular-nums font-semibold text-foreground bg-secondary border-l border-border">
                  <div className="text-[11px] text-muted-foreground font-medium leading-none mb-0.5">
                    {selectedGodown !== "all" ? `${selectedGodown} stock total` : "Closing stock total"}
                  </div>
                  <div className="text-base font-semibold text-primary">{fmt(filteredCostValue)}</div>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      )}

      {/* Keyboard helper bar */}
      <div className="bg-card border border-border px-3.5 py-2.5 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground no-print">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Keyboard className="text-primary"size={15} />
          <span className="font-medium text-foreground">Keyboard shortcuts:</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] text-foreground">Up / Down</kbd>Select row</span>
          <span className="border-l border-border pl-2.5"><kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] text-foreground">Enter</kbd>View product history</span>
          <span className="border-l border-border pl-2.5"><kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[11px] text-foreground">Ctrl + C</kbd>Add product</span>
        </div>

        {filtered[selectedIndex] && (
          <button
            type="button"
            onClick={() =>setSelectedProductForHistory(filtered[selectedIndex])}
            className="px-3 py-1.5 bg-card border border-border hover:bg-secondary text-foreground rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors"
          >
            <span>View history of "{filtered[selectedIndex].name}"</span>
          </button>
        )}
      </div>

      <AddProductModal isOpen={isModalOpen} onClose={() =>setIsModalOpen(false)} onSave={onAddProduct} />

      {/* 360 Audit & History Modal */}
      <ProductHistoryModal
        product={selectedProductForHistory}
        entries={entries}
        isOpen={!!selectedProductForHistory}
        onClose={() =>setSelectedProductForHistory(null)}
      />
    </div>
  );
}

export default InventoryPage;
