import { useState, useMemo, useEffect } from "react";
import {
  Bar
} from "recharts";
import {
  Warehouse, Sparkles, Search, Calendar, Lock, User, Filter, CheckCircle2, History, Boxes
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Category, Product, StockEntry } from "../types";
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

    // 2. Accounting Derivation from Live Stock:
    // If no sales or purchase bills are posted on targetDateStr, Opening Stock strictly equals Closing Stock.
    // If transactions occurred on targetDateStr, Opening Stock = Live Stock - Inward + Outward on targetDateStr.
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

      // Accounting & User formula:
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

  const filteredItems = useMemo(() => {
    return reconciliationItems.filter(item => {
      const matchCat = selectedCategory === "all" || item.category === selectedCategory;
      const matchSearch = !searchQuery || item.productName.toLowerCase().includes(searchQuery.toLowerCase());
      return matchCat && matchSearch;
    });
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
      toast.warning("🔒 All Companies view is READ-ONLY. Switch to a specific company branch to auto-fill or reconcile stock.");
      return;
    }
    const newInputs: Record<string, number> = {};
    filteredItems.forEach(item => {
      newInputs[item.productId] = item.expectedClosing;
    });
    setPhysicalInputs(prev => ({ ...prev, ...newInputs }));
    toast.success("Auto-filled physical closing stock to match calculated expected stock!");
  };

  const handlePostClosingStock = async () => {
    if (activeCompanyId === "all") {
      toast.warning("🔒 All Companies view is READ-ONLY. Switch to a specific company branch to post closing stock.");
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

    toast.success(`Closing Stock saved to PostgreSQL for ${selectedDate}! Tomorrow's Opening Stock (${nextDateStr}) is locked & inherited!`);
  };

  const masterCategories = getAvailableMasterCategories(products);

  return (
    <div className="space-y-5 font-mono">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-card border border-border p-5 rounded-2xl shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold font-serif text-foreground tracking-tight flex items-center gap-2">
              <Boxes className="text-emerald-600" size={24} /> Daily Physical Stock Entry & Opening Balance Ledger
            </h1>
            <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold rounded border border-emerald-500/30 uppercase">
              Sales Cockpit Feature
            </span>
          </div>
          <p className="text-xs text-muted-foreground font-mono mt-1">
            Enforces the core rule: <strong className="text-emerald-600">Yesterday's Closing Stock = Today's Opening Stock</strong> &bull; Strict Formula: <strong className="text-purple-600 dark:text-purple-400">Opening Stock + Total Purchases - Closing Stock = Consumption</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("reconciliation")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeTab === "reconciliation" ? "bg-emerald-600 text-white shadow" : "bg-secondary text-foreground hover:bg-secondary/80"
            }`}
          >
            <Boxes size={14} /> Stock Entry & Reconciliation
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeTab === "history" ? "bg-emerald-600 text-white shadow" : "bg-secondary text-foreground hover:bg-secondary/80"
            }`}
          >
            <History size={14} /> Closing Logs History ({closingRecords.length})
          </button>
        </div>
      </div>

      {activeTab === "reconciliation" && (
        <>
          {/* Summary Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-card border border-border p-3.5 rounded-xl shadow-xs space-y-1">
              <span className="text-[10px] text-muted-foreground uppercase font-bold">Monitored Products</span>
              <span className="text-lg font-bold text-foreground block">{summaryMetrics.totalProds} Items</span>
              <span className="text-[9px] text-emerald-600 font-semibold block">Date: {selectedDate}</span>
            </div>

            <div className="bg-card border border-blue-500/25 bg-blue-500/5 p-3.5 rounded-xl shadow-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-blue-600 dark:text-blue-400 uppercase font-bold">Yesterday's Closing (Opening)</span>
                <span className="px-1.5 py-0.2 rounded text-[8px] bg-blue-500/20 text-blue-700 dark:text-blue-300 font-bold uppercase">Carried</span>
              </div>
              <span className="text-lg font-bold text-blue-600 dark:text-blue-400 block">{fmt(summaryMetrics.totalOpeningVal)}</span>
              <span className="text-[9px] text-muted-foreground font-semibold flex items-center justify-between">
                <span>{summaryMetrics.totalOpeningQty.toLocaleString()} units carried</span>
                <span className="text-[9px] text-blue-600">Day (T-1)</span>
              </span>
            </div>

            <div className="bg-card border border-emerald-500/30 bg-emerald-500/5 p-3.5 rounded-xl shadow-xs space-y-1">
              <span className="text-[10px] text-emerald-700 dark:text-emerald-300 uppercase font-bold">Physical Closing Valuation</span>
              <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400 block">{fmt(summaryMetrics.totalPhysicalVal)}</span>
              <span className="text-[9px] text-emerald-600 font-semibold block">{summaryMetrics.totalPhysicalQty.toLocaleString()} units counted</span>
            </div>

            <div className="bg-card border border-purple-500/30 bg-purple-500/5 p-3.5 rounded-xl shadow-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-purple-700 dark:text-purple-300 uppercase font-bold">Total Stock Consumption</span>
                <span className="px-1.5 py-0.2 rounded text-[8px] bg-purple-500/20 text-purple-700 dark:text-purple-300 font-bold uppercase">COGS</span>
              </div>
              <span className="text-lg font-bold text-purple-700 dark:text-purple-300 block">{fmt(summaryMetrics.totalConsumptionVal)}</span>
              <span className="text-[9px] text-purple-600 dark:text-purple-400 font-semibold block truncate" title="Formula: Opening + Total Purchases - Closing Stock = Consumption">
                {summaryMetrics.totalConsumptionQty.toLocaleString()} units consumed
              </span>
            </div>

            <div className={`border p-3.5 rounded-xl shadow-xs space-y-1 ${
              summaryMetrics.totalDiscrepantCount > 0 ? "bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300" : "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
            }`}>
              <span className="text-[10px] uppercase font-bold block">Reconciliation Discrepancies</span>
              <span className="text-lg font-bold block">{summaryMetrics.totalDiscrepantCount} Products</span>
              <span className="text-[9px] font-semibold block">Net Val Variance: {fmt(summaryMetrics.netVarianceVal)}</span>
            </div>
          </div>

          {/* Filters Bar & Post Button */}
          <div className="bg-card border border-border p-4 rounded-2xl shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
            <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
              <div>
                <label className="block text-[9px] text-muted-foreground uppercase font-bold mb-1">Select Date</label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={e => setSelectedDate(e.target.value)}
                  className="px-3 py-1.5 bg-background border border-border rounded-xl text-xs font-bold text-foreground focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[9px] text-muted-foreground uppercase font-bold mb-1">Godown / Warehouse</label>
                <select
                  value={selectedGodown}
                  onChange={e => setSelectedGodown(e.target.value)}
                  className="px-3 py-1.5 bg-background border border-border rounded-xl text-xs font-bold text-foreground focus:outline-none focus:border-emerald-500"
                >
                  <option value="all">All Godowns</option>
                  {getAvailableMasterGodowns().map(g => (
                    <option key={g.id} value={g.id}>{g.name} ({g.code})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[9px] text-muted-foreground uppercase font-bold mb-1">Category</label>
                <select
                  value={selectedCategory}
                  onChange={e => setSelectedCategory(e.target.value)}
                  className="px-3 py-1.5 bg-background border border-border rounded-xl text-xs font-bold text-foreground focus:outline-none focus:border-emerald-500"
                >
                  <option value="all">All Categories</option>
                  {masterCategories.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[9px] text-muted-foreground uppercase font-bold mb-1">Search Product</label>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Filter name..."
                  className="px-3 py-1.5 bg-background border border-border rounded-xl text-xs font-bold text-foreground focus:outline-none focus:border-emerald-500 w-36"
                />
              </div>
            </div>

            <div className="flex items-center gap-2.5 w-full md:w-auto justify-end">
              {activeCompanyId === "all" ? (
                <div className="px-3.5 py-2 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-mono text-xs font-bold">
                  <Lock size={14} /> READ-ONLY VIEW (ALL COMPANIES)
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleAutoFillExpected}
                    className="px-3.5 py-2 bg-secondary hover:bg-secondary/80 text-foreground text-xs font-bold rounded-xl border border-border transition-all flex items-center gap-1.5"
                  >
                    <Sparkles size={13} className="text-amber-500" /> Auto-Fill Expected Stock
                  </button>

                  <button
                    type="button"
                    onClick={handlePostClosingStock}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-md transition-all flex items-center gap-1.5"
                  >
                    <CheckCircle2 size={15} /> Post Closing & Set Tomorrow's Opening
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Daily Closing Stock Reconciliation Table */}
          <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
            <div className="p-3.5 border-b border-border bg-secondary/30 flex justify-between items-center text-xs font-bold">
              <div className="flex items-center gap-2">
                <Boxes size={15} className="text-emerald-600" />
                <span>Daily Stock Reconciliation Table ({filteredItems.length} Products)</span>
              </div>
              <span className="text-[10px] text-muted-foreground">
                Inheritance Active: Opening Stock Date ({selectedDate}) = Physical Closing Date ({getPreviousDateStr(selectedDate)})
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-secondary/50 border-b border-border text-[10px] uppercase text-muted-foreground font-bold">
                  <tr>
                    <th className="p-3">Product Item</th>
                    <th className="p-3 text-center bg-blue-500/5 text-blue-700 dark:text-blue-300">Opening Stock (Yesterday's Closing)</th>
                    <th className="p-3 text-center bg-emerald-500/5 text-emerald-700 dark:text-emerald-300">Purchases (+In)</th>
                    <th className="p-3 text-center bg-rose-500/5 text-rose-700 dark:text-rose-300">Sales (-Out)</th>
                    <th className="p-3 text-center font-extrabold">Expected Closing</th>
                    <th className="p-3 text-center bg-amber-500/10 text-amber-800 dark:text-amber-200">Physical Closing Stock</th>
                    <th className="p-3 text-center bg-purple-500/10 text-purple-800 dark:text-purple-200 font-extrabold">Consumption (Opening + In - Closing)</th>
                    <th className="p-3 text-center">Variance</th>
                    <th className="p-3 text-right bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 font-extrabold">Total Amount of Physical Closing Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredItems.map(item => {
                    const isMatched = Math.abs(item.variance) < 0.001;
                    const isSurplus = item.variance > 0.001;

                    return (
                      <tr key={item.productId} className="hover:bg-secondary/20 transition-colors">
                        <td className="p-3 font-semibold text-foreground">
                          <div>{item.productName}</div>
                          <span className="text-[9px] text-muted-foreground font-normal">{item.category} ({item.unit})</span>
                        </td>

                        <td className="p-3 text-center font-bold text-blue-600 dark:text-blue-400 bg-blue-500/5">
                          <div>{item.openingStock} {item.unit}</div>
                          <span className="text-[9px] text-muted-foreground font-mono">{fmt(item.openingStock * item.pricePerUnit)}</span>
                        </td>

                        <td className="p-3 text-center font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/5">
                          <div>+{item.stockIn}</div>
                          <span className="text-[9px] text-muted-foreground font-mono">+{fmt(item.stockIn * item.pricePerUnit)}</span>
                        </td>

                        <td className="p-3 text-center font-bold text-rose-600 dark:text-rose-400 bg-rose-500/5">
                          -{item.stockOut}
                        </td>

                        <td className="p-3 text-center font-extrabold text-foreground">
                          {item.expectedClosing} {item.unit}
                        </td>

                        <td className="p-3 text-center bg-amber-500/5">
                          <input
                            type="number"
                            step="any"
                            disabled={activeCompanyId === "all"}
                            value={item.physicalClosing}
                            onChange={e => {
                              const val = parseFloat(e.target.value) || 0;
                              setPhysicalInputs(prev => ({ ...prev, [item.productId]: val }));
                            }}
                            className={`w-24 px-2 py-1 bg-background border border-amber-500/50 rounded-lg text-center font-bold text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-amber-500 ${activeCompanyId === "all" ? "opacity-60 cursor-not-allowed bg-secondary/30" : ""}`}
                          />
                        </td>

                        <td className="p-3 text-center font-extrabold text-purple-700 dark:text-purple-300 bg-purple-500/5">
                          <div>{item.consumption} {item.unit}</div>
                          <span className="text-[9px] text-purple-600 dark:text-purple-400 font-mono font-bold block">{fmt(item.consumptionVal)}</span>
                        </td>

                        <td className="p-3 text-center">
                          <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                            isMatched
                              ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/30"
                              : isSurplus
                              ? "bg-blue-500/10 text-blue-600 border border-blue-500/30"
                              : "bg-rose-500/10 text-rose-600 border border-rose-500/30"
                          }`}>
                            {isMatched ? "0.00 (Matched)" : isSurplus ? `+${item.variance.toFixed(2)} (Surplus)` : `${item.variance.toFixed(2)} (Deficit)`}
                          </span>
                        </td>

                        <td className="p-3 text-right font-black text-emerald-600 dark:text-emerald-400 font-mono bg-emerald-500/5">
                          {fmt(item.physicalClosing * item.pricePerUnit)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-secondary/70 border-t-2 border-border font-mono font-bold text-xs sticky bottom-0 z-10 shadow-md backdrop-blur-xs">
                  <tr className="bg-secondary/90">
                    <td className="p-3 uppercase text-foreground">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-extrabold">GRAND TOTAL (CLOSING STOCK)</span>
                        <span className="px-1.5 py-0.5 rounded text-[9px] bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 uppercase">
                          SYNCHRONIZED WITH INVENTORY
                        </span>
                      </div>
                    </td>
                    <td className="p-3 text-center text-blue-600 dark:text-blue-400 font-extrabold bg-blue-500/5">
                      <div>{summaryMetrics.totalOpeningQty.toLocaleString()}</div>
                      <span className="text-[9px] font-normal block">{fmt(summaryMetrics.totalOpeningVal)}</span>
                    </td>
                    <td className="p-3 text-center text-emerald-600 dark:text-emerald-400 font-extrabold bg-emerald-500/5">
                      <div>+{summaryMetrics.totalInQty.toLocaleString()}</div>
                      <span className="text-[9px] font-normal block">+{fmt(summaryMetrics.totalInVal)}</span>
                    </td>
                    <td className="p-3 text-center text-rose-600 dark:text-rose-400 font-extrabold bg-rose-500/5">
                      -{summaryMetrics.totalOutQty.toLocaleString()}
                    </td>
                    <td className="p-3 text-center text-foreground font-black">
                      {summaryMetrics.totalExpectedQty.toLocaleString()}
                    </td>
                    <td className="p-3 text-center font-black text-amber-700 dark:text-amber-300 bg-amber-500/5">
                      {summaryMetrics.totalPhysicalQty.toLocaleString()}
                    </td>
                    <td className="p-3 text-center text-purple-700 dark:text-purple-300 font-black bg-purple-500/5">
                      <div>{summaryMetrics.totalConsumptionQty.toLocaleString()}</div>
                      <span className="text-[9px] text-purple-600 dark:text-purple-400 font-bold block">{fmt(summaryMetrics.totalConsumptionVal)}</span>
                    </td>
                    <td className="p-3 text-center font-bold">
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] ${
                        Math.abs(summaryMetrics.netVarianceVal) < 0.01
                          ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/30"
                          : summaryMetrics.netVarianceVal > 0
                          ? "bg-blue-500/10 text-blue-600 border border-blue-500/30"
                          : "bg-rose-500/10 text-rose-600 border border-rose-500/30"
                      }`}>
                        {Math.abs(summaryMetrics.netVarianceVal) < 0.01 ? "0.00 (Matched)" : fmt(summaryMetrics.netVarianceVal)}
                      </span>
                    </td>
                    <td className="p-3 text-right font-black text-emerald-600 dark:text-emerald-400 font-mono text-base bg-emerald-500/10 border-l border-emerald-500/20">
                      <div className="text-[9px] uppercase tracking-wider text-emerald-600 font-bold leading-none mb-0.5">
                        Closing Stock Valuation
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
        <div className="bg-card border border-border rounded-2xl shadow-sm p-4 space-y-4">
          <div className="flex justify-between items-center border-b border-border pb-3">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <History size={16} className="text-emerald-600" /> Saved Daily Closing Stock Logs ({closingRecords.length})
            </h3>
          </div>

          {closingRecords.length === 0 ? (
            <div className="p-12 text-center text-muted-foreground text-xs space-y-2">
              <Boxes size={36} className="mx-auto opacity-30 mb-2" />
              <p>No daily closing stock entries posted yet.</p>
              <p className="text-[10px]">Use the "Stock Entry & Reconciliation" tab above to record your first daily closing stock.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {closingRecords.map(rec => (
                <div key={rec.id} className="p-4 bg-secondary/30 border border-border rounded-xl space-y-2 text-xs">
                  <div className="flex justify-between items-center border-b border-border/60 pb-2">
                    <div className="flex items-center gap-2 font-bold text-foreground">
                      <Calendar size={14} className="text-emerald-600" />
                      <span>Date: {rec.date}</span>
                      <span className="text-[10px] px-2 py-0.5 bg-emerald-500/20 text-emerald-700 rounded">
                        {rec.godownId === "all" ? "All Godowns" : `Godown ${rec.godownId}`}
                      </span>
                    </div>
                    <span className="text-[10px] text-muted-foreground">Posted At: {new Date(rec.postedAt).toLocaleString()}</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] pt-1">
                    <div>Total Items: <strong>{rec.items?.length || 0}</strong></div>
                    <div>Matched Items: <strong>{rec.items?.filter(i => Math.abs(i.variance) < 0.001).length || 0}</strong></div>
                    <div>Variance Items: <strong className="text-amber-600">{rec.items?.filter(i => Math.abs(i.variance) >= 0.001).length || 0}</strong></div>
                    <div>Status: <strong className="text-emerald-600">Locked as Opening Stock for Next Day</strong></div>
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
