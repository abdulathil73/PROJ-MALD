import { useState, useMemo, useEffect } from "react";
import {
  Calendar, Lock, CircleCheck, History, Boxes, RefreshCw
} from "lucide-react";
import { toast } from "sonner";
import type { Product, StockEntry } from "../types";
import {
  isFinancialEntry, fmt, getAvailableMasterCategories, getAvailableMasterGodowns
} from "../utils/appUtils";

// ─── Daily Closing Stock Reconciliation & Opening Balance Ledger Page ───────────

interface DailyClosingStockItem {
  productId: string;
  productName: string;
  category: string;
  unit: string;
  openingStock: number;
  stockIn: number;
  stockOut: number;
  expectedClosing: number;
  physicalClosing: number;
  consumption: number;
  consumptionVal: number;
  variance: number;
  pricePerUnit: number;
}

interface DailyClosingStockRecord {
  id: string;
  date: string;
  companyId: string;
  godownId: string;
  items: DailyClosingStockItem[];
  postedAt: string;
  postedBy: string;
}

function ClosingStockPage({
  products = [],
  entries = [],
  activeCompanyId = "fb_evening",
  setPage,
  onRefresh,
}: {
  products?: Product[];
  entries?: StockEntry[];
  activeCompanyId?: string;
  setPage?: (p: string) => void;
  onRefresh?: () => void;
}) {
  const getTodayStr = () => new Date().toISOString().split("T")[0];
  const [selectedDate, setSelectedDate] = useState<string>(getTodayStr());
  const [selectedGodown, setSelectedGodown] = useState<string>("all");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"reconciliation" | "history">("reconciliation");

  const [closingRecords, setClosingRecords] = useState<DailyClosingStockRecord[]>([]);

  useEffect(() => {
    let cancelled = false;
    const loadClosing = async () => {
      if (!activeCompanyId || activeCompanyId === "all") {
        const companyIds = ["city_sales", "fb_evening", "fb_fihara", "annlee"];
        const all: DailyClosingStockRecord[] = [];
        await Promise.all(
          companyIds.map(async (cId) => {
            const r = await fetch("/api/features/closing-stocks", { headers: { "X-Company-Id": cId } }).catch(() => null);
            if (r && r.ok) {
              const rows = await r.json().catch(() => []);
              if (Array.isArray(rows)) all.push(...rows);
            }
          })
        );
        if (!cancelled) setClosingRecords(all);
        return;
      }
      try {
        const res = await fetch("/api/features/closing-stocks", { headers: { "X-Company-Id": activeCompanyId } });
        if (!cancelled && res.ok) {
          const rows = await res.json().catch(() => []);
          if (Array.isArray(rows)) {
            setClosingRecords(rows);
            localStorage.setItem("daily_closing_stocks", JSON.stringify(rows));
            return;
          }
        }
      } catch {}
    };
    void loadClosing();
    return () => { cancelled = true; };
  }, [activeCompanyId]);

  const getPreviousDateStr = (dateStr: string) => {
    const d = new Date(dateStr);
    d.setDate(d.getDate() - 1);
    return d.toISOString().split("T")[0];
  };

  const getOpeningStockForDate = (productId: string, godownId: string, targetDateStr: string): number => {
    const prevDateStr = getPreviousDateStr(targetDateStr);

    // 1. Direct match for yesterday's recorded closing snapshot (T - 1)
    const prevRecord = closingRecords.find(r =>
      r && r.date === prevDateStr &&
      (r.companyId === activeCompanyId || r.companyId === "all" || !r.companyId) &&
      (godownId === "all" || r.godownId === godownId || r.godownId === "all" || !r.godownId)
    );

    if (prevRecord && Array.isArray(prevRecord.items)) {
      const prevItem = prevRecord.items.find(i => i.productId === productId);
      if (prevItem && typeof prevItem.physicalClosing === "number") {
        return prevItem.physicalClosing;
      }
      if (prevItem && typeof prevItem.expectedClosing === "number") {
        return prevItem.expectedClosing;
      }
    }

    // 2. Accounting Derivation from Live Stock
    const prod = products.find(p => p && p.id === productId);
    if (!prod) return 0;
    const currentStock = (godownId !== "all" && prod.godownStocks) ? (prod.godownStocks[godownId] || 0) : (prod.stock || 0);

    const { stockIn, stockOut } = getTodayTransactions(productId, godownId, targetDateStr);
    return Math.max(0, currentStock - stockIn + stockOut);
  };

  const getTodayTransactions = (productId: string, godownId: string, dateStr: string) => {
    let stockIn = 0;
    let stockOut = 0;

    (entries || []).forEach(entry => {
      if (!entry || !isFinancialEntry(entry)) return;
      const entryDate = entry.date ? entry.date.split("T")[0] : "";
      if (entryDate !== dateStr) return;

      const itemsList = entry.items && entry.items.length > 0 ? entry.items : [{
        productId: entry.productId,
        quantity: entry.quantity || 0,
        godown: entry.godown
      }];

      itemsList.forEach((item: any) => {
        if (item.productId !== productId) return;
        if (godownId !== "all" && item.godown && item.godown !== godownId) return;

        const qty = item.quantity || 0;
        if (entry.type === "in") {
          stockIn += qty;
        } else if (entry.type === "out") {
          stockOut += qty;
        }
      });
    });

    return { stockIn, stockOut };
  };

  const [physicalInputs, setPhysicalInputs] = useState<Record<string, number>>({});

  const reconciliationItems = useMemo(() => {
    const existingRecord = closingRecords.find(r =>
      r && r.date === selectedDate &&
      (r.companyId === activeCompanyId || r.companyId === "all") &&
      (selectedGodown === "all" || r.godownId === selectedGodown)
    );

    return (products || []).map(prod => {
      const pId = prod.id;
      const opening = getOpeningStockForDate(pId, selectedGodown, selectedDate);
      const { stockIn, stockOut } = getTodayTransactions(pId, selectedGodown, selectedDate);
      const expected = opening + stockIn - stockOut;

      let physical = expected;
      if (physicalInputs[pId] !== undefined) {
        physical = physicalInputs[pId];
      } else if (existingRecord && existingRecord.items) {
        const savedItem = existingRecord.items.find(i => i.productId === pId);
        if (savedItem && typeof savedItem.physicalClosing === "number") {
          physical = savedItem.physicalClosing;
        }
      }

      // OPENING STOCK + TOTAL PURCHASES - CLOSING STOCK = CONSUMPTION
      const consumption = Math.max(0, opening + stockIn - physical);
      const pricePerUnit = Number(prod.buyPrice) || 0;
      const consumptionVal = consumption * pricePerUnit;
      const variance = physical - expected;

      return {
        productId: pId,
        productName: prod.name,
        category: prod.category || "General",
        unit: prod.unit || "KG",
        openingStock: opening,
        stockIn,
        stockOut,
        expectedClosing: expected,
        physicalClosing: physical,
        consumption,
        consumptionVal,
        variance,
        pricePerUnit
      };
    });
  }, [products, entries, selectedDate, selectedGodown, closingRecords, physicalInputs, activeCompanyId]);

  // Categories are compared and shown in CAPS, so "Spices", "SPICES" and " spices " are the same category.
  const catKey = (c: string | undefined) => String(c || "").trim().toUpperCase();

  const filteredItems = useMemo(() => {
    return reconciliationItems
      .filter(item => {
        const matchCat = selectedCategory === "all" || catKey(item.category) === selectedCategory;
        const matchSearch = !searchQuery || item.productName.toLowerCase().includes(searchQuery.toLowerCase());
        return matchCat && matchSearch;
      })
      // Product items in alphabetical order (A→Z, numbers in natural order, case ignored).
      .sort((a, b) => String(a.productName || "").localeCompare(String(b.productName || ""), undefined, { numeric: true, sensitivity: "base" }));
  }, [reconciliationItems, selectedCategory, searchQuery]);

  const summaryMetrics = useMemo(() => {
    const totalProds = filteredItems.length;
    const totalOpeningQty = filteredItems.reduce((acc, i) => acc + (i.openingStock || 0), 0);
    const totalOpeningVal = filteredItems.reduce((acc, i) => acc + ((i.openingStock || 0) * i.pricePerUnit), 0);
    const totalInQty = filteredItems.reduce((acc, i) => acc + (i.stockIn || 0), 0);
    const totalInVal = filteredItems.reduce((acc, i) => acc + ((i.stockIn || 0) * i.pricePerUnit), 0);
    const totalOutQty = filteredItems.reduce((acc, i) => acc + (i.stockOut || 0), 0);
    const totalExpectedQty = filteredItems.reduce((acc, i) => acc + (i.expectedClosing || 0), 0);
    const totalPhysicalQty = filteredItems.reduce((acc, i) => acc + (i.physicalClosing || 0), 0);
    const totalExpectedVal = filteredItems.reduce((acc, i) => acc + (i.expectedClosing * i.pricePerUnit), 0);
    const totalPhysicalVal = filteredItems.reduce((acc, i) => acc + (i.physicalClosing * i.pricePerUnit), 0);
    const totalConsumptionQty = filteredItems.reduce((acc, i) => acc + (i.consumption || 0), 0);
    const totalConsumptionVal = filteredItems.reduce((acc, i) => acc + (i.consumptionVal || 0), 0);
    const netVarianceVal = totalPhysicalVal - totalExpectedVal;
    const totalDiscrepantCount = filteredItems.filter(i => Math.abs(i.variance) > 0.001).length;

    return {
      totalProds,
      totalOpeningQty,
      totalOpeningVal,
      totalInQty,
      totalInVal,
      totalOutQty,
      totalExpectedQty,
      totalPhysicalQty,
      totalExpectedVal,
      totalPhysicalVal,
      totalConsumptionQty,
      totalConsumptionVal,
      netVarianceVal,
      totalDiscrepantCount
    };
  }, [filteredItems]);

  const handleAutoFillExpected = () => {
    if (activeCompanyId === "all") {
      toast.warning("All Companies view is read-only. Switch to a specific company branch to auto-fill or reconcile stock.");
      return;
    }
    const newInputs: Record<string, number> = {};
    filteredItems.forEach(item => {
      newInputs[item.productId] = item.expectedClosing;
    });
    setPhysicalInputs(prev => ({ ...prev, ...newInputs }));
    toast.success("Filled physical closing stock to match calculated expected stock.");
  };

  const handlePostClosingStock = async () => {
    if (activeCompanyId === "all") {
      toast.warning("All Companies view is read-only. Switch to a specific company branch to post closing stock.");
      return;
    }
    const recordId = `closing-${selectedDate}-${selectedGodown}-${Date.now()}`;
    const newRecord: DailyClosingStockRecord = {
      id: recordId,
      date: selectedDate,
      companyId: activeCompanyId,
      godownId: selectedGodown,
      items: reconciliationItems,
      postedAt: new Date().toISOString(),
      postedBy: "Merchant Admin"
    };

    try {
      const res = await fetch("/api/features/closing-stocks", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify(newRecord),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(`Failed to save closing stock to database: ${err?.error || res.statusText}`);
        return;
      }
      const saved = await res.json().catch(() => newRecord);
      const updatedRecords = [saved, ...closingRecords.filter(r => !(r.date === selectedDate && r.godownId === selectedGodown))];
      setClosingRecords(updatedRecords);
      localStorage.setItem("daily_closing_stocks", JSON.stringify(updatedRecords));
    } catch (err: any) {
      toast.error(`Failed to save closing stock: ${err?.message || "Network error"}`);
      return;
    }

    const nextDate = new Date(selectedDate);
    nextDate.setDate(nextDate.getDate() + 1);
    const nextDateStr = nextDate.toISOString().split("T")[0];

    toast.success(`Closing stock saved for ${selectedDate}. Opening stock for ${nextDateStr} is now locked.`);
  };

  // Category filter options: every category in the Category catalog (plus any category a product uses),
  // shown in CAPS, without duplicates, in alphabetical order.
  const masterCategories = useMemo(
    () =>
      Array.from(new Set(getAvailableMasterCategories(products).map(catKey).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
      ),
    [products]
  );

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 border-b border-border pb-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg font-semibold tracking-[-0.015em] text-foreground flex items-center gap-2">
              <Boxes className="text-primary" size={18} /> Daily closing stock & opening balance ledger
            </h1>
            <span className="px-2 py-0.5 bg-secondary text-muted-foreground text-[11px] font-medium rounded border border-border">
              Daily reconciliation
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Yesterday's closing stock carries forward as today's opening stock. Formula: <strong className="text-foreground font-medium">Opening + Purchases - Closing = Consumption</strong>.
          </p>
        </div>

        <div className="bg-secondary p-1 rounded-md border border-border flex items-center gap-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveTab("reconciliation")}
            className={`px-3 py-1.5 rounded transition-colors flex items-center gap-1.5 ${
              activeTab === "reconciliation" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Boxes size={14} /> Stock reconciliation
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`px-3 py-1.5 rounded transition-colors flex items-center gap-1.5 tabular-nums ${
              activeTab === "history" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <History size={14} /> Closing logs ({closingRecords.length})
          </button>
        </div>
      </div>

      {activeTab === "reconciliation" && (
        <>
          {/* Summary Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Monitored products</span>
              <span className="text-xl font-semibold tabular-nums tracking-[-0.02em] text-foreground block">{summaryMetrics.totalProds} items</span>
              <span className="text-xs text-muted-foreground tabular-nums block">Date: {selectedDate}</span>
            </div>

            <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">Opening balance</span>
                <span className="px-1.5 py-0.2 rounded text-[11px] bg-secondary text-muted-foreground border border-border font-medium">T-1</span>
              </div>
              <span className="text-xl font-semibold tabular-nums tracking-[-0.02em] text-foreground block">{fmt(summaryMetrics.totalOpeningVal)}</span>
              <span className="text-xs text-muted-foreground tabular-nums block">
                {summaryMetrics.totalOpeningQty.toLocaleString()} units carried
              </span>
            </div>

            <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Physical closing value</span>
              <span className="text-xl font-semibold tabular-nums tracking-[-0.02em] text-primary block">{fmt(summaryMetrics.totalPhysicalVal)}</span>
              <span className="text-xs text-muted-foreground tabular-nums block">{summaryMetrics.totalPhysicalQty.toLocaleString()} units counted</span>
            </div>

            <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">Stock consumption</span>
                <span className="px-1.5 py-0.2 rounded text-[11px] bg-secondary text-muted-foreground border border-border font-medium">COGS</span>
              </div>
              <span className="text-xl font-semibold tabular-nums tracking-[-0.02em] text-foreground block">{fmt(summaryMetrics.totalConsumptionVal)}</span>
              <span className="text-xs text-muted-foreground tabular-nums block truncate" title="Formula: Opening + Total Purchases - Closing Stock = Consumption">
                {summaryMetrics.totalConsumptionQty.toLocaleString()} units consumed
              </span>
            </div>

            <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Discrepancies</span>
              <span className={`text-xl font-semibold tabular-nums tracking-[-0.02em] block ${
                summaryMetrics.totalDiscrepantCount > 0 ? "text-amber-700 dark:text-amber-400" : "text-primary"
              }`}>
                {summaryMetrics.totalDiscrepantCount} products
              </span>
              <span className="text-xs text-muted-foreground tabular-nums block">Net variance: {fmt(summaryMetrics.netVarianceVal)}</span>
            </div>
          </div>

          {/* Filters Bar & Post Button */}
          <div className="bg-card border border-border p-3.5 rounded-lg flex flex-col md:flex-row justify-between items-start md:items-end gap-3">
            <div className="flex flex-wrap items-end gap-3 w-full md:w-auto">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Reconciliation date</label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={e => setSelectedDate(e.target.value)}
                  className="px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs tabular-nums font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Godown</label>
                <select
                  value={selectedGodown}
                  onChange={e => setSelectedGodown(e.target.value)}
                  className="px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="all">All godowns</option>
                  {getAvailableMasterGodowns().map(g => (
                    <option key={g.id} value={g.id}>{g.name} ({g.code})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Category</label>
                <select
                  value={selectedCategory}
                  onChange={e => setSelectedCategory(e.target.value)}
                  className="px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="all">All categories</option>
                  {masterCategories.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Search product</label>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Filter name..."
                  className="px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring w-40"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 w-full md:w-auto justify-end">
              {activeCompanyId === "all" ? (
                <div className="px-3 py-1.5 bg-amber-500/10 border border-amber-500/25 rounded-md flex items-center gap-1.5 text-amber-700 dark:text-amber-400 text-xs font-medium">
                  <Lock size={14} /> Read-only view (All companies)
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleAutoFillExpected}
                    className="px-3 py-2 bg-card hover:bg-secondary text-foreground text-xs font-medium rounded-md border border-border transition-colors flex items-center gap-1.5"
                  >
                    <RefreshCw size={13} /> Fill expected stock
                  </button>

                  <button
                    type="button"
                    onClick={handlePostClosingStock}
                    className="px-3.5 py-2 bg-primary text-primary-foreground hover:opacity-95 text-xs font-medium rounded-md transition-opacity flex items-center gap-1.5"
                  >
                    <CircleCheck size={14} /> Post closing & lock tomorrow's opening
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Daily Closing Stock Reconciliation Table */}
          <div className="bg-card border border-border rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-secondary/40 flex flex-wrap justify-between items-center gap-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                <Boxes size={15} className="text-primary" />
                <span>Daily stock reconciliation ({filteredItems.length} products)</span>
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">
                Opening balance ({selectedDate}) inherits physical closing ({getPreviousDateStr(selectedDate)})
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-secondary/60 border-b border-border text-xs font-medium text-muted-foreground">
                  <tr>
                    <th className="px-3.5 py-2.5">Product item</th>
                    <th className="px-3.5 py-2.5 text-right">Opening stock (T-1)</th>
                    <th className="px-3.5 py-2.5 text-right">Purchases (+In)</th>
                    <th className="px-3.5 py-2.5 text-right">Sales (-Out)</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold text-foreground">Expected closing</th>
                    <th className="px-3.5 py-2.5 text-center">Physical closing</th>
                    <th className="px-3.5 py-2.5 text-right">Consumption</th>
                    <th className="px-3.5 py-2.5 text-center">Variance</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold text-foreground">Physical closing value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 px-4 text-center text-muted-foreground text-xs">
                        No products match the selected category or search query. Adjust the filters above to reconcile closing stock.
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map(item => {
                      const isMatched = Math.abs(item.variance) < 0.001;
                      const isSurplus = item.variance > 0.001;

                      return (
                        <tr key={item.productId} className="hover:bg-secondary/40 transition-colors">
                          <td className="px-3.5 py-2.5 font-medium text-foreground">
                            <div>{item.productName}</div>
                            <span className="text-[11px] text-muted-foreground font-normal">{catKey(item.category)} ({item.unit})</span>
                          </td>

                          <td className="px-3.5 py-2.5 text-right tabular-nums text-foreground">
                            <div className="font-medium">{item.openingStock} {item.unit}</div>
                            <span className="text-[11px] text-muted-foreground">{fmt(item.openingStock * item.pricePerUnit)}</span>
                          </td>

                          <td className="px-3.5 py-2.5 text-right tabular-nums text-primary">
                            <div className="font-medium">+{item.stockIn}</div>
                            <span className="text-[11px] text-muted-foreground">+{fmt(item.stockIn * item.pricePerUnit)}</span>
                          </td>

                          <td className="px-3.5 py-2.5 text-right tabular-nums text-destructive font-medium">
                            -{item.stockOut}
                          </td>

                          <td className="px-3.5 py-2.5 text-right tabular-nums font-semibold text-foreground">
                            {item.expectedClosing} {item.unit}
                          </td>

                          <td className="px-3.5 py-2.5 text-center">
                            <input
                              type="number"
                              step="any"
                              disabled={activeCompanyId === "all"}
                              value={item.physicalClosing}
                              onChange={e => {
                                const val = parseFloat(e.target.value) || 0;
                                setPhysicalInputs(prev => ({ ...prev, [item.productId]: val }));
                              }}
                              className={`w-24 px-2 py-1 bg-input-background border border-border rounded-md text-center tabular-nums font-semibold text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring ${activeCompanyId === "all" ? "opacity-60 cursor-not-allowed bg-secondary/40" : ""}`}
                            />
                          </td>

                          <td className="px-3.5 py-2.5 text-right tabular-nums text-foreground">
                            <div className="font-semibold">{item.consumption} {item.unit}</div>
                            <span className="text-[11px] text-muted-foreground block">{fmt(item.consumptionVal)}</span>
                          </td>

                          <td className="px-3.5 py-2.5 text-center">
                            <span className={`inline-block px-2 py-0.5 rounded text-[11px] tabular-nums font-medium border ${
                              isMatched
                                ? "bg-primary/10 text-primary border-primary/25"
                                : isSurplus
                                ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25"
                                : "bg-destructive/10 text-destructive border-destructive/25"
                            }`}>
                              {isMatched ? "0.00 (Matched)" : isSurplus ? `+${item.variance.toFixed(2)} (Surplus)` : `${item.variance.toFixed(2)} (Deficit)`}
                            </span>
                          </td>

                          <td className="px-3.5 py-2.5 text-right tabular-nums font-semibold text-primary bg-secondary/20">
                            {fmt(item.physicalClosing * item.pricePerUnit)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot className="bg-secondary border-t border-border font-semibold text-xs sticky bottom-0 z-10">
                  <tr>
                    <td className="px-3.5 py-3 text-foreground">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm">Grand total (Closing stock)</span>
                        <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-primary/10 text-primary border border-primary/25">
                          Synced with inventory
                        </span>
                      </div>
                    </td>
                    <td className="px-3.5 py-3 text-right tabular-nums text-foreground">
                      <div>{summaryMetrics.totalOpeningQty.toLocaleString()}</div>
                      <span className="text-[11px] font-normal text-muted-foreground block">{fmt(summaryMetrics.totalOpeningVal)}</span>
                    </td>
                    <td className="px-3.5 py-3 text-right tabular-nums text-primary">
                      <div>+{summaryMetrics.totalInQty.toLocaleString()}</div>
                      <span className="text-[11px] font-normal text-muted-foreground block">+{fmt(summaryMetrics.totalInVal)}</span>
                    </td>
                    <td className="px-3.5 py-3 text-right tabular-nums text-destructive">
                      -{summaryMetrics.totalOutQty.toLocaleString()}
                    </td>
                    <td className="px-3.5 py-3 text-right tabular-nums text-foreground">
                      {summaryMetrics.totalExpectedQty.toLocaleString()}
                    </td>
                    <td className="px-3.5 py-3 text-center tabular-nums text-foreground">
                      {summaryMetrics.totalPhysicalQty.toLocaleString()}
                    </td>
                    <td className="px-3.5 py-3 text-right tabular-nums text-foreground">
                      <div>{summaryMetrics.totalConsumptionQty.toLocaleString()}</div>
                      <span className="text-[11px] text-muted-foreground font-medium block">{fmt(summaryMetrics.totalConsumptionVal)}</span>
                    </td>
                    <td className="px-3.5 py-3 text-center tabular-nums">
                      <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium border ${
                        Math.abs(summaryMetrics.netVarianceVal) < 0.01
                          ? "bg-primary/10 text-primary border-primary/25"
                          : summaryMetrics.netVarianceVal > 0
                          ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25"
                          : "bg-destructive/10 text-destructive border-destructive/25"
                      }`}>
                        {Math.abs(summaryMetrics.netVarianceVal) < 0.01 ? "0.00 (Matched)" : fmt(summaryMetrics.netVarianceVal)}
                      </span>
                    </td>
                    <td className="px-3.5 py-3 text-right tabular-nums text-base font-semibold text-primary border-l border-border">
                      <div className="text-[11px] text-muted-foreground font-medium leading-none mb-0.5">
                        Closing valuation
                      </div>
                      <div>{fmt(summaryMetrics.totalPhysicalVal)}</div>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}

      {activeTab === "history" && (
        <div className="bg-card border border-border rounded-lg p-4 space-y-4">
          <div className="flex justify-between items-center border-b border-border pb-3">
            <h3 className="font-semibold text-sm text-foreground flex items-center gap-2">
              <History size={16} className="text-primary" /> Saved daily closing stock logs ({closingRecords.length})
            </h3>
          </div>

          {closingRecords.length === 0 ? (
            <div className="py-12 px-4 text-center text-muted-foreground text-xs space-y-1.5">
              <Boxes size={28} className="mx-auto opacity-35 mb-1.5" />
              <p className="font-semibold text-foreground text-sm">No daily closing stock entries posted yet</p>
              <p>Switch to the Stock reconciliation tab, verify physical counts, and click Post closing to lock your first daily snapshot.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {closingRecords.map(rec => (
                <div key={rec.id} className="p-3.5 bg-secondary/35 border border-border rounded-lg space-y-2 text-xs">
                  <div className="flex flex-wrap justify-between items-center gap-2 border-b border-border/70 pb-2">
                    <div className="flex items-center gap-2 font-semibold text-foreground tabular-nums">
                      <Calendar size={14} className="text-primary" />
                      <span>Date: {rec.date}</span>
                      <span className="text-[11px] font-medium px-2 py-0.5 bg-primary/10 text-primary border border-primary/25 rounded">
                        {rec.godownId === "all" ? "All godowns" : `Godown ${rec.godownId}`}
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">Posted: {new Date(rec.postedAt).toLocaleString()}</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums pt-1">
                    <div>Total items: <strong className="text-foreground">{rec.items?.length || 0}</strong></div>
                    <div>Matched items: <strong className="text-foreground">{rec.items?.filter(i => Math.abs(i.variance) < 0.001).length || 0}</strong></div>
                    <div>Variance items: <strong className="text-amber-700 dark:text-amber-400">{rec.items?.filter(i => Math.abs(i.variance) >= 0.001).length || 0}</strong></div>
                    <div>Status: <strong className="text-primary">Locked for next day opening</strong></div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default ClosingStockPage;
