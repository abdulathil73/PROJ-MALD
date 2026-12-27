import React, { useState, useEffect, useMemo } from "react";
import { Package, Search, X, PlusCircle, Keyboard, Lock, Filter, Boxes } from "lucide-react";
import { toast } from "sonner";
import type { Product, StockEntry } from "../types";
import {
  CATEGORY_COLORS, fmt, fmtAmount, getAvailableMasterCategories
} from "../utils/appUtils";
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
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [selectedProductForHistory, setSelectedProductForHistory] = useState<Product | null>(null);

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

  const filtered = useMemo(() =>{
    return (products || [])
      .filter(p =>{
        if (!p || !p.name) return false;
        const matchSearch = p.name.toLowerCase().includes(search.toLowerCase());
        const matchCat = filterCat === "All"|| (p.category && p.category.toLowerCase().trim() === filterCat.toLowerCase().trim());
        return matchSearch && matchCat;
      })
      .sort((a, b) =>(b.stock || 0) - (a.stock || 0) || a.name.localeCompare(b.name));
  }, [products, search, filterCat]);

  // Grand Total Stock Cost Value & Quantities (Linked Directly with Closing Stock)
  const grandTotalCostValue = useMemo(() =>{
    return (products || []).reduce((acc, p) =>acc + ((Number(p.stock) || 0) * (Number(p.buyPrice) || 0)), 0);
  }, [products]);

  const grandTotalStockQty = useMemo(() =>{
    return (products || []).reduce((acc, p) =>acc + (Number(p.stock) || 0), 0);
  }, [products]);

  const filteredCostValue = useMemo(() =>{
    return (filtered || []).reduce((acc, p) =>acc + ((Number(p.stock) || 0) * (Number(p.buyPrice) || 0)), 0);
  }, [filtered]);

  const filteredStockQty = useMemo(() =>{
    return (filtered || []).reduce((acc, p) =>acc + (Number(p.stock) || 0), 0);
  }, [filtered]);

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

  // Helper to render godown badges showing where product is located
  const renderGodownBadges = (p: Product) =>{
    if (!p || !p.godownStocks) {
      return <span className="text-xs text-muted-foreground">—</span>;
    }

    const legacyCodes = new Set("ABCDEFGHIJKLMNOPQR".split(""));
    const godownsMap = new Map<string, number>();

    Object.entries(p.godownStocks).forEach(([gKey, val]) =>{
      if (!val || val <= 0) return;
      const cleanKey = gKey.replace(/^Godown\s+/i, "").trim().toUpperCase();
      if (legacyCodes.has(cleanKey)) return;
      godownsMap.set(cleanKey, val);
    });

    if (godownsMap.size === 0) {
      return <span className="text-xs text-muted-foreground">—</span>;
    }

    return (
      <div className="flex flex-wrap gap-1">
        {Array.from(godownsMap.entries()).map(([gName, qty]) => {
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
          return (
            <span
              key={gName}
              className="px-1.5 py-0.5 rounded text-[11px] font-medium tabular-nums border border-border bg-secondary/70 text-foreground inline-flex flex-wrap items-center gap-1"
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

  // Reset selectedIndex to 0 whenever search or category filter changes
  useEffect(() =>{
    setSelectedIndex(0);
  }, [search, filterCat]);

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
              Total stock cost value
            </span>
            <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-secondary text-muted-foreground border border-border">
              Closing stock
            </span>
          </div>
          <div className="text-[22px] leading-tight font-semibold tabular-nums tracking-[-0.02em] text-foreground mt-1.5">
            {fmt(grandTotalCostValue)}
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums mt-1">
            <span>{filtered.length !== products.length ? `Showing ${filtered.length} of ${products.length} items`: `All ${products.length} products`}</span>
            {filtered.length !== products.length && (
              <span className="text-foreground font-medium">Filtered: {fmt(filteredCostValue)}</span>
            )}
          </div>
        </div>

        <div className="p-3.5 bg-card border border-border rounded-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              Total stock on hand
            </span>
            <Package size={15} className="text-muted-foreground"/>
          </div>
          <div className="text-[22px] leading-tight font-semibold tabular-nums tracking-[-0.02em] text-foreground mt-1.5">
            {grandTotalStockQty.toLocaleString()} <span className="text-xs font-normal text-muted-foreground">units</span>
          </div>
          <div className="text-xs text-muted-foreground tabular-nums mt-1">
            Weighted avg buy rate: <strong className="text-foreground font-medium">{fmt(avgBuyRate)}</strong>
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
                className="text-xs font-medium text-primary hover:underline"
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
            <span>Categories: {masterCategoriesList.length}</span>
            {setPage && (
              <button
                type="button"
                onClick={() =>setPage("reports-closing-stock")}
                className="font-medium text-primary hover:underline text-xs"
              >
                Audit report
              </button>
            )}
          </div>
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
            const isSelected = filterCat.toLowerCase().trim() === cat.toLowerCase().trim();
            const count = products.filter(p =>p.category && p.category.toLowerCase().trim() === cat.toLowerCase().trim()).length;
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

      {/* Ledger Data Table */}
      <div className="bg-card rounded-lg border border-border overflow-hidden">
        <div className="overflow-x-auto max-h-[calc(100dvh-16rem)] overflow-y-auto custom-scrollbar relative">
          <table className="w-full border-collapse">
            <thead className="sticky top-0 z-20 bg-secondary border-b border-border">
              <tr>
                <th className="text-left px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Product</th>
                <th className="text-left px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Packing types</th>
                <th className="text-left px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Category</th>
                <th className="text-left px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Godown</th>
                <th className="text-right px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Stock (by packing)</th>
                <th className="text-right px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Est. buy rate</th>
                <th className="text-right px-3.5 py-2.5 text-xs font-medium text-muted-foreground bg-secondary">Est. sell rate</th>
                <th className="text-right px-3.5 py-2.5 text-xs font-medium text-foreground bg-secondary">Total stock cost value</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-10 px-4 text-muted-foreground text-xs">
                    {search
                      ? `No catalog products match "${search}". Clear the search query or switch category filters.`
                      : "Branch stock catalog is empty. Press Ctrl+C or click Add product to register an item."}
                  </td>
                </tr>
              ) : (
                filtered.map((p, i) =>{
                  const isSelected = i === selectedIndex;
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
                          const breakdown = computeStockByPackingTypes(p.stock || 0, p);
                          const hasBasePack = breakdown.some((b) => Math.abs(b.multiplier - 1) <= 1e-6);
                          return (
                            <div className="flex flex-col items-end gap-1">
                              <div className="flex flex-wrap justify-end gap-1">
                                {breakdown.map((b) => (
                                  <span
                                    key={b.packingType}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono border ${
                                      (p.stock || 0) <= 0
                                        ? "bg-secondary/40 text-muted-foreground border-border/60"
                                        : "bg-primary/10 text-foreground border-primary/25"
                                    }`}
                                    title={`${b.formattedQty} × ${b.packingType} (= ${formatStockQty(p.stock || 0)} ${p.unit || "units"})`}
                                  >
                                    <span className="text-muted-foreground font-semibold">{b.packingType}:</span>
                                    <span className={`font-bold ${(p.stock || 0) <= 0 ? "text-muted-foreground" : "text-primary"}`}>
                                      {b.formattedQty}
                                    </span>
                                  </span>
                                ))}
                              </div>
                              {!hasBasePack && (
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  ({formatStockQty(p.stock || 0)} {p.unit || "units"})
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-sm text-muted-foreground">{fmt(p.buyPrice)}</td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-sm text-primary font-medium">{fmt(p.sellPrice)}</td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-sm text-foreground font-semibold bg-secondary/25">
                        {fmt(p.stock * p.buyPrice)}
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
                    <span className="text-sm font-semibold text-foreground">Grand total (Closing stock)</span>
                    <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-primary/10 text-primary border border-primary/25">
                      Live closing valuation
                    </span>
                    {filtered.length !== products.length && (
                      <span className="text-xs text-muted-foreground font-normal tabular-nums">
                        (Filtered {filtered.length} of {products.length} products; full total: {fmt(grandTotalCostValue)})
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-3.5 py-3 text-right tabular-nums font-semibold text-sm text-foreground">
                  {filteredStockQty.toLocaleString()}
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
                    Closing stock total
                  </div>
                  <div className="text-base font-semibold text-primary">{fmt(filteredCostValue)}</div>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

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
