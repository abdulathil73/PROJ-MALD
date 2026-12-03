import React, { useState, useEffect, useMemo } from "react";
import {
  Bar
} from "recharts";
import {
  Package, Search, X, PlusCircle, Keyboard, Lock, Filter, History, Boxes
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Category, Product, StockEntry } from "../types";
import {
  CATEGORY_COLORS, fmt, getAvailableMasterCategories
} from "../utils/appUtils";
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
  onAddProduct: (p: any) => Promise<boolean>;
  activeCompanyId?: string;
  setPage?: (p: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [filterCat, setFilterCat] = useState<string>("All");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [selectedProductForHistory, setSelectedProductForHistory] = useState<Product | null>(null);

  const masterCategoriesList = useMemo(() => {
    return getAvailableMasterCategories(products);
  }, [products, activeCompanyId]);

  const filtered = useMemo(() => {
    return (products || [])
      .filter(p => {
        if (!p || !p.name) return false;
        const matchSearch = p.name.toLowerCase().includes(search.toLowerCase());
        const matchCat = filterCat === "All" || (p.category && p.category.toLowerCase().trim() === filterCat.toLowerCase().trim());
        return matchSearch && matchCat;
      })
      .sort((a, b) => (b.stock || 0) - (a.stock || 0) || a.name.localeCompare(b.name));
  }, [products, search, filterCat]);

  // Grand Total Stock Cost Value & Quantities (Linked Directly with Closing Stock)
  const grandTotalCostValue = useMemo(() => {
    return (products || []).reduce((acc, p) => acc + ((Number(p.stock) || 0) * (Number(p.buyPrice) || 0)), 0);
  }, [products]);

  const grandTotalStockQty = useMemo(() => {
    return (products || []).reduce((acc, p) => acc + (Number(p.stock) || 0), 0);
  }, [products]);

  const filteredCostValue = useMemo(() => {
    return (filtered || []).reduce((acc, p) => acc + ((Number(p.stock) || 0) * (Number(p.buyPrice) || 0)), 0);
  }, [filtered]);

  const filteredStockQty = useMemo(() => {
    return (filtered || []).reduce((acc, p) => acc + (Number(p.stock) || 0), 0);
  }, [filtered]);

  const avgBuyRate = grandTotalStockQty > 0 ? (grandTotalCostValue / grandTotalStockQty) : 0;
  const filteredAvgBuyRate = filteredStockQty > 0 ? (filteredCostValue / filteredStockQty) : 0;

  // Global Ctrl + C hotkey listener
  useEffect(() => {
    const handleGlobalKeys = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === "c" || e.key === "C")) {
        e.preventDefault();
        if (activeCompanyId === "all") {
          toast.warning("🔒 All Companies view is READ-ONLY. Switch to a specific company branch to add products.");
          return;
        }
        setIsModalOpen(true);
      }
    };
    window.addEventListener("keydown", handleGlobalKeys);
    return () => window.removeEventListener("keydown", handleGlobalKeys);
  }, [activeCompanyId]);

  // Helper to render godown badges showing where product is located
  const renderGodownBadges = (p: Product) => {
    if (!p || !p.godownStocks) {
      return <span className="text-[10px] font-mono text-muted-foreground">—</span>;
    }

    const legacyCodes = new Set("ABCDEFGHIJKLMNOPQR".split(""));
    const godownsMap = new Map<string, number>();

    Object.entries(p.godownStocks).forEach(([gKey, val]) => {
      if (!val || val <= 0) return;
      const cleanKey = gKey.replace(/^Godown\s+/i, "").trim().toUpperCase();
      if (legacyCodes.has(cleanKey)) return;
      godownsMap.set(cleanKey, val);
    });

    if (godownsMap.size === 0) {
      return <span className="text-[10px] font-mono text-muted-foreground">—</span>;
    }

    const badgeStyles: Record<string, string> = {
      CGD: "bg-emerald-500/10 text-emerald-600 border-emerald-500/30 dark:text-emerald-400",
      CGP: "bg-amber-500/10 text-amber-600 border-amber-500/30 dark:text-amber-400",
      CGU: "bg-blue-500/10 text-blue-600 border-blue-500/30 dark:text-blue-400",
      CSD: "bg-purple-500/10 text-purple-600 border-purple-500/30 dark:text-purple-400",
      CSU: "bg-gray-500/10 text-gray-600 border-gray-500/30 dark:text-gray-400",
    };

    return (
      <div className="flex flex-wrap gap-1">
        {Array.from(godownsMap.entries()).map(([gName, qty]) => {
          const style = badgeStyles[gName] || "bg-secondary text-secondary-foreground border-border";
          return (
            <span
              key={gName}
              className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold border ${style}`}
              title={`${qty} ${p.unit || "units"} stored in Godown ${gName}`}
            >
              {gName} <span className="opacity-80">({qty})</span>
            </span>
          );
        })}
      </div>
    );
  };

  // Reset selectedIndex to 0 whenever search or category filter changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [search, filterCat]);

  // Handle Keyboard Arrow Navigation & Enter Selection
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex(prev => Math.min(filtered.length - 1, prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex(prev => Math.max(0, prev - 1));
    } else if (e.key === "Enter" && filtered.length > 0) {
      e.preventDefault();
      const prod = filtered[selectedIndex] || filtered[0];
      if (prod) {
        setSelectedProductForHistory(prod);
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-foreground font-serif">Inventory Dashboard</h1>
          <p className="text-muted-foreground text-sm mt-1">Product catalog and dynamic stock levels</p>
        </div>
        {activeCompanyId === "all" ? (
          <div className="px-3 py-2 bg-amber-500/10 border border-amber-500/30 rounded-lg flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-mono text-xs font-bold">
            <Lock size={14} /> READ-ONLY VIEW (ALL COMPANIES)
          </div>
        ) : (
          <button
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
          >
            <PlusCircle size={16} /> Add New Product
          </button>
        )}
      </div>

      {/* Stock Inventory Valuation & Closing Stock Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 bg-blue-500/10 border border-blue-500/25 rounded-2xl shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase font-bold text-blue-600 dark:text-blue-400 tracking-wider">
              Total Stock Cost Value
            </span>
            <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-500/30 uppercase">
              Closing Stock
            </span>
          </div>
          <div className="text-2xl font-black font-mono text-blue-600 dark:text-blue-400 mt-1.5 tracking-tight">
            {fmt(grandTotalCostValue)}
          </div>
          <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono mt-1">
            <span>{filtered.length !== products.length ? `Showing: ${filtered.length} of ${products.length} items` : `All ${products.length} products`}</span>
            {filtered.length !== products.length && (
              <span className="text-foreground font-semibold">Filtered Val: {fmt(filteredCostValue)}</span>
            )}
          </div>
        </div>

        <div className="p-4 bg-card border border-border rounded-2xl shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase font-bold text-muted-foreground tracking-wider">
              Total Stock On Hand
            </span>
            <Package size={16} className="text-emerald-600" />
          </div>
          <div className="text-2xl font-black font-mono text-foreground mt-1.5 tracking-tight">
            {grandTotalStockQty.toLocaleString()} <span className="text-xs font-semibold text-muted-foreground">units</span>
          </div>
          <div className="text-[11px] text-muted-foreground font-mono mt-1">
            Weighted Avg Buy Rate: <strong className="text-foreground">{fmt(avgBuyRate)}</strong>
          </div>
        </div>

        <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase font-bold text-emerald-700 dark:text-emerald-300 tracking-wider">
              Closing Stock Valuation
            </span>
            <span className="flex h-2 w-2 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
          </div>
          <div className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400 mt-1.5 tracking-tight">
            {fmt(grandTotalCostValue)}
          </div>
          <div className="text-[11px] text-emerald-700/90 dark:text-emerald-300/90 font-mono mt-1 flex items-center justify-between">
            <span>Linked to Closing Ledger</span>
            {setPage && (
              <button
                type="button"
                onClick={() => setPage("closing-stock-entry")}
                className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
              >
                Reconcile ➜
              </button>
            )}
          </div>
        </div>

        <div className="p-4 bg-secondary/40 border border-border rounded-2xl shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase font-bold text-muted-foreground tracking-wider">
                Product Catalog
              </span>
              <Boxes size={16} className="text-purple-600" />
            </div>
            <div className="text-2xl font-black font-mono text-foreground mt-1.5 tracking-tight">
              {filtered.length} <span className="text-xs font-semibold text-muted-foreground">of {products.length} Products</span>
            </div>
          </div>
          <div className="text-[10px] text-muted-foreground font-mono mt-1 flex items-center justify-between pt-1 border-t border-border/40">
            <span>Categories: {masterCategoriesList.length}</span>
            {setPage && (
              <button
                type="button"
                onClick={() => setPage("reports-closing-stock")}
                className="font-bold text-primary hover:underline text-[10px]"
              >
                Audit Report ➜
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Search Bar - Prominent & Full Width */}
      <div className="relative w-full">
        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Search products by name (Use ↑ ↓ arrow keys to select, Press Enter for history)..."
          className="w-full pl-10 pr-10 py-3 text-sm rounded-xl border border-border bg-input-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm font-mono"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch("")}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground rounded-md transition-colors"
            title="Clear search"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Dynamic Master Category Pills Bar - Single Row In-Line & Deduplicated */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        <span className="text-xs font-mono font-bold text-muted-foreground uppercase tracking-wider whitespace-nowrap mr-1 flex items-center gap-1">
          <Filter size={13} /> Category:
        </span>
        <button
          onClick={() => setFilterCat("All")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-mono whitespace-nowrap transition-all ${
            filterCat === "All"
              ? "bg-primary text-primary-foreground font-bold shadow-sm"
              : "bg-secondary/80 text-secondary-foreground hover:bg-secondary font-medium border border-border/40"
          }`}
        >
          All ({products.length})
        </button>
        {masterCategoriesList.map(cat => {
          const isSelected = filterCat.toLowerCase().trim() === cat.toLowerCase().trim();
          const count = products.filter(p => p.category && p.category.toLowerCase().trim() === cat.toLowerCase().trim()).length;
          return (
            <button
              key={cat}
              onClick={() => setFilterCat(cat)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-mono whitespace-nowrap transition-all ${
                isSelected
                  ? "bg-primary text-primary-foreground font-bold shadow-sm"
                  : "bg-secondary/80 text-secondary-foreground hover:bg-secondary font-medium border border-border/40"
              }`}
            >
              {cat} {count > 0 ? `(${count})` : ""}
            </button>
          );
        })}
      </div>

      <div className="bg-card rounded-xl border border-border overflow-hidden">
        <div className="overflow-x-auto max-h-[calc(100vh-16rem)] overflow-y-auto custom-scrollbar relative">
          <table className="w-full border-collapse">
            <thead className="sticky top-0 z-20 bg-secondary border-b border-border shadow-xs">
              <tr className="bg-secondary">
                <th className="text-left px-4 py-3 text-xs font-mono uppercase tracking-widest text-muted-foreground bg-secondary">Product</th>
                <th className="text-left px-4 py-3 text-xs font-mono uppercase tracking-widest text-muted-foreground bg-secondary">Packing Types</th>
                <th className="text-left px-4 py-3 text-xs font-mono uppercase tracking-widest text-muted-foreground bg-secondary">Category</th>
                <th className="text-left px-4 py-3 text-xs font-mono uppercase tracking-widest text-muted-foreground bg-secondary">Godown</th>
                <th className="text-right px-4 py-3 text-xs font-mono uppercase tracking-widest text-muted-foreground bg-secondary">Total Stock</th>
                <th className="text-right px-4 py-3 text-xs font-mono uppercase tracking-widest text-muted-foreground bg-secondary">Est Buy Rate</th>
                <th className="text-right px-4 py-3 text-xs font-mono uppercase tracking-widest text-muted-foreground bg-secondary">Est Sell Rate</th>
                <th className="text-right px-4 py-3 text-xs font-mono uppercase tracking-widest text-blue-600 dark:text-blue-400 font-bold bg-secondary">Total Stock Cost Value</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-muted-foreground text-xs font-mono">
                    No products matching "{search}"
                  </td>
                </tr>
              ) : (
                filtered.map((p, i) => {
                  const isSelected = i === selectedIndex;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => {
                        setSelectedIndex(i);
                        setSelectedProductForHistory(p);
                      }}
                      className={`border-b border-border cursor-pointer transition-all ${
                        isSelected
                          ? "bg-blue-600/15 border-l-4 border-l-blue-600 ring-2 ring-blue-500/40 text-blue-900 dark:text-blue-200 font-bold shadow-sm"
                          : i % 2 === 0 ? "hover:bg-secondary/30" : "bg-secondary/10 hover:bg-secondary/30"
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className={`font-semibold text-sm ${isSelected ? "text-blue-600 dark:text-blue-400 font-bold" : "text-foreground"}`}>
                          {isSelected && <span className="mr-1.5 font-mono text-blue-600">▶</span>}
                          {p.name}
                        </div>
                        <div className="text-[10px] text-muted-foreground font-mono">per {p.unit}</div>
                      </td>
                      <td className="px-4 py-3">
                        {p.packingTypes && p.packingTypes.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {p.packingTypes.map((pt: string, idx: number) => {
                              const pPrice = (p as any).packingPrices?.[pt];
                              return (
                                <span key={idx} className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-blue-500/10 text-blue-600 border border-blue-500/30">
                                  {pt} {pPrice ? `(MVR ${pPrice})` : ""}
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-[10px] font-mono text-muted-foreground">{p.packingType || `per ${p.unit}`}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge label={p.category} color={CATEGORY_COLORS[p.category]} />
                      </td>
                      <td className="px-4 py-3">
                        {renderGodownBadges(p)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className={`font-mono text-sm font-semibold ${p.stock === 0 ? "text-muted-foreground" : "text-foreground"}`}>{p.stock}</span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-sm text-muted-foreground">{fmt(p.buyPrice)}</td>
                      <td className="px-4 py-3 text-right font-mono text-sm text-primary font-semibold">{fmt(p.sellPrice)}</td>
                      <td className="px-4 py-3 text-right font-mono text-sm text-blue-600 dark:text-blue-400 font-bold bg-blue-500/5">
                        {fmt(p.stock * p.buyPrice)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-20 bg-secondary/95 dark:bg-card border-t-2 border-border shadow-lg backdrop-blur-xs font-mono">
              <tr className="bg-secondary/90">
                <td colSpan={4} className="px-4 py-3.5 text-xs font-black uppercase tracking-wider text-foreground">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-black text-foreground">GRAND TOTAL (CLOSING STOCK)</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 uppercase">
                      LIVE CLOSING VALUATION
                    </span>
                    {filtered.length !== products.length && (
                      <span className="text-[10px] text-muted-foreground font-normal">
                        (Filtered {filtered.length} of {products.length} products • Full Total: {fmt(grandTotalCostValue)})
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3.5 text-right font-black text-sm text-foreground">
                  {filteredStockQty.toLocaleString()}
                </td>
                <td className="px-4 py-3.5 text-right font-semibold text-xs text-muted-foreground">
                  {filteredAvgBuyRate > 0 ? fmt(filteredAvgBuyRate) : "-"}
                  <div className="text-[9px] font-normal text-muted-foreground">Avg Buy Rate</div>
                </td>
                <td className="px-4 py-3.5 text-right font-semibold text-xs text-muted-foreground">
                  —
                </td>
                <td className="px-4 py-3.5 text-right font-mono text-base font-black text-blue-600 dark:text-blue-400 bg-blue-500/15 border-l border-blue-500/30">
                  <div className="text-[9px] uppercase tracking-wider text-blue-500 font-bold leading-none mb-0.5">
                    Grand Total Closing Stock
                  </div>
                  <div className="text-lg">{fmt(filteredCostValue)}</div>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Keyboard helper bar */}
      <div className="bg-secondary/20 border border-border p-3 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground no-print mt-4">
        <div className="flex items-center gap-3">
          <Keyboard className="text-primary" size={16} />
          <div>
            <span className="font-semibold text-foreground">Shortcuts: </span>
            <span className="font-mono">
              [↑ / ↓ Arrow Keys] Select Row • [Enter] View Product 360° History • [Ctrl + C] Add Product
            </span>
          </div>
        </div>

        {filtered[selectedIndex] && (
          <button
            type="button"
            onClick={() => setSelectedProductForHistory(filtered[selectedIndex])}
            className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-mono font-bold flex items-center gap-1.5 shadow"
          >
            <span>View History of "{filtered[selectedIndex].name}"</span>
          </button>
        )}
      </div>

      <AddProductModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onSave={onAddProduct} />

      {/* 360 Audit & History Modal */}
      <ProductHistoryModal
        product={selectedProductForHistory}
        entries={entries}
        isOpen={!!selectedProductForHistory}
        onClose={() => setSelectedProductForHistory(null)}
      />
    </div>
  );
}


export default InventoryPage;
