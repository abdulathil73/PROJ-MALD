import { useState, useMemo } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend
} from "recharts";
import {
  Package, TrendingUp, TrendingDown, ArrowDownToLine, ArrowUpFromLine, Search, Plus, LayoutDashboard, BarChart2, Calendar, CreditCard, Lock, User, Coins, Filter, History, Boxes, Activity, ArrowUpRight, ArrowDownLeft, ArrowRightLeft, Building2, BarChart3, PieChart as PieChartIcon
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Category, Product, StockEntry, Voucher, Analytics } from "../types";
import { getPackingMultiplier } from "../packingUtils";
import {
  PRECONFIGURED_COMPANIES, ALL_COMPANIES_OBJECT, getCompanyGodowns, isFinancialEntry, normalizeToISODate, fmt, getAvailableMasterCategories, formatDDMMYYYY, getCompanyKpiPalette
} from "../utils/appUtils";
import {
  StatCard, Badge, LogisticsVisualizer
} from "../components/SharedWidgets";

// ─── Dashboard Page ──────────────────────────────────────────────────────────

function DashboardPage({
  products,
  entries,
  analytics,
  onRefresh,
  activeCompanyId,
  onSelectCompany,
  setPage
}: {
  products: Product[];
  entries: StockEntry[];
  analytics: Analytics | null;
  onRefresh: () => void;
  activeCompanyId: string;
  onSelectCompany: (id: string) => void;
  setPage?: (page: string) => void;
}) {
  const activeCompany = useMemo(() => {
    if (activeCompanyId === "all" || !activeCompanyId) {
      return ALL_COMPANIES_OBJECT;
    }
    return PRECONFIGURED_COMPANIES.find(c => c && c.id === activeCompanyId) || PRECONFIGURED_COMPANIES[0];
  }, [activeCompanyId]);

  const kpiP = useMemo(() => getCompanyKpiPalette(activeCompany, activeCompanyId), [activeCompany, activeCompanyId]);

  const [dashboardUiMode, setDashboardUiMode] = useState<"standard" | "ui_2" | "ui_3" | "ui_4">(
    () => (localStorage.getItem("dashboard_ui_mode") as "standard" | "ui_2" | "ui_3" | "ui_4") || "ui_4"
  );

  type DashboardPeriod = "today" | "one_week" | "this_month" | "last_30" | "all_time";
  const [selectedPeriod, setSelectedPeriod] = useState<DashboardPeriod>(
    () => {
      const stored = localStorage.getItem("dashboard_selected_period");
      if (stored === "one_week" || stored === "this_month" || stored === "last_30") {
        return stored as DashboardPeriod;
      }
      return "today";
    }
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedGodownFilter, setSelectedGodownFilter] = useState("all");

  const periodDates = useMemo(() => {
    const getLocalIso = (d: Date) => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    };
    const now = new Date();
    const todayStr = getLocalIso(now);

    if (selectedPeriod === "today") {
      const yest = new Date(now);
      yest.setDate(yest.getDate() - 1);
      return {
        startDate: todayStr,
        endDate: todayStr,
        dayBeforeStr: getLocalIso(yest),
        label: "Today"
      };
    }
    if (selectedPeriod === "one_week") {
      const wStart = new Date(now);
      wStart.setDate(wStart.getDate() - 7);
      const dayBefore = new Date(wStart);
      dayBefore.setDate(dayBefore.getDate() - 1);
      return {
        startDate: getLocalIso(wStart),
        endDate: todayStr,
        dayBeforeStr: getLocalIso(dayBefore),
        label: "1 Week"
      };
    }
    if (selectedPeriod === "this_month") {
      const mStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const dayBefore = new Date(mStart);
      dayBefore.setDate(dayBefore.getDate() - 1); // Last day of previous month
      return {
        startDate: getLocalIso(mStart),
        endDate: todayStr,
        dayBeforeStr: getLocalIso(dayBefore),
        label: "This Month"
      };
    }
    if (selectedPeriod === "last_30") {
      const lStart = new Date(now);
      lStart.setDate(lStart.getDate() - 30);
      const dayBefore = new Date(lStart);
      dayBefore.setDate(dayBefore.getDate() - 1);
      return {
        startDate: getLocalIso(lStart),
        endDate: todayStr,
        dayBeforeStr: getLocalIso(dayBefore),
        label: "Last 30 Days"
      };
    }
    // all_time
    return {
      startDate: "",
      endDate: todayStr,
      dayBeforeStr: "",
      label: "All Time"
    };
  }, [selectedPeriod]);

  const { revenue, cost, profit, cashSales, creditSales, cashSalesCount, creditSalesCount, openingStockValuation, closingStockValuation, consumption } = useMemo(() => {
    const isEntryInPeriod = (entryDate: string) => {
      if (!entryDate || selectedPeriod === "all_time") return true;
      const iso = normalizeToISODate(entryDate);
      if (periodDates.startDate && iso < periodDates.startDate) return false;
      if (periodDates.endDate && iso > periodDates.endDate) return false;
      return true;
    };

    const validOutEntries = (entries || []).filter(e => e.type === "out" && isFinancialEntry(e) && isEntryInPeriod(e.date));
    const validInEntries = (entries || []).filter(e => {
      if (!e || e.type !== "in" || !isFinancialEntry(e) || !isEntryInPeriod(e.date)) return false;
      const sub = (e.subType || "").toLowerCase();
      const partner = (e.partner || "").toLowerCase();
      const id = String(e.id || "");
      const inv = String(e.invoiceNo || "").toUpperCase();
      if (sub === "initial" || sub === "opening" || sub === "stock-transfer" || sub === "transfer" || sub === "grn") return false;
      if (partner.includes("initial") || partner.includes("opening") || partner.includes("sample")) return false;
      if (id.startsWith("sample") || id.startsWith("init") || ["e1", "e2", "e3", "e4", "1", "2", "3", "4"].includes(id)) return false;
      if (inv.startsWith("GRN") || inv.startsWith("DN") || inv.startsWith("DLN") || inv.startsWith("QTN") || inv.startsWith("PO")) return false;
      return true;
    });

    let cashSum = 0;
    let creditSum = 0;
    let cashCount = 0;
    let creditCount = 0;

    validOutEntries.forEach(e => {
      const amt = e.grandTotal || e.items?.reduce((is, i) => is + (i.grandTotal || 0), 0) || ((e.quantity || 0) * (e.pricePerUnit || 0)) || 0;
      if (e.paymentType === "credit") {
        creditSum += amt;
        creditCount += 1;
      } else {
        cashSum += amt;
        cashCount += 1;
      }
    });

    const totalRev = cashSum + creditSum;

    let totalPurchaseCost = 0;
    validInEntries.forEach(e => {
      const amt = (typeof e.grandTotal === "number" && e.grandTotal > 0)
        ? e.grandTotal
        : (e.items && e.items.length > 0)
          ? e.items.reduce((sum, item) => sum + (item.grandTotal || item.subTotal || ((item.quantity || 0) * (item.pricePerUnit || 0) * (1 + (item.gstPercent || 0)/100))), 0)
          : (e.subTotal ? e.subTotal * (1 + (e.gstPercent || 12)/100) : (e.quantity || 0) * (e.pricePerUnit || 0) * (1 + (e.gstPercent || 12)/100));
      totalPurchaseCost += amt;
    });

    // 1. Calculate actual Cost of Goods Sold (COGS) from sold items in sales entries within period
    const prodMap = new Map((products || []).map(p => [p?.id, p]));
    let cogsOfSoldGoods = 0;
    validOutEntries.forEach(e => {
      if (e.items && e.items.length > 0) {
        e.items.forEach(i => {
          if (!i) return;
          const p = prodMap.get(i.productId);
          const buyRate = Number(p?.buyPrice || p?.standardPurchaseCost || i.costPrice || i.buyPrice || 0);
          const packingMultiplier = getPackingMultiplier(i.packingType, p?.unit);
          const effectiveQty = (Number(i.quantity) || 0) * (packingMultiplier || 1);
          cogsOfSoldGoods += effectiveQty * buyRate;
        });
      } else if (e.productId) {
        const p = prodMap.get(e.productId);
        const buyRate = Number(p?.buyPrice || p?.standardPurchaseCost || 0);
        const packingMultiplier = getPackingMultiplier(e.packingType, p?.unit);
        const effectiveQty = (Number(e.quantity) || 0) * (packingMultiplier || 1);
        cogsOfSoldGoods += effectiveQty * buyRate;
      }
    });

    // 2. Closing Stock Valuation (Linked directly with Stock Inventory Grand Total)
    const closingVal = (products || []).reduce((acc, p) => acc + ((Number(p?.stock) || 0) * (Number(p?.buyPrice) || 0)), 0);

    // 3. Opening Stock Valuation determination based on selected time condition
    // For any period with a prior reference date, opening stock is yesterday's / prior period's closing stock
    let openingVal = 0;

    if (selectedPeriod === "all_time") {
      openingVal = 0;
    } else {
      let savedPriorRecordVal: number | null = null;
      if (periodDates.dayBeforeStr) {
        try {
          const rawDaily = localStorage.getItem("daily_closing_stocks");
          if (rawDaily) {
            const parsedDaily = JSON.parse(rawDaily);
            if (Array.isArray(parsedDaily)) {
              // Direct match for yesterday's recorded snapshot (day before period)
              const found = parsedDaily.find((r: any) =>
                r && r.date === periodDates.dayBeforeStr &&
                (r.companyId === activeCompanyId || r.companyId === "all" || !r.companyId)
              );
              if (found && Array.isArray(found.items)) {
                savedPriorRecordVal = found.items.reduce((acc: number, item: any) =>
                  acc + ((Number(item.physicalClosing ?? item.expectedClosing ?? 0)) * (Number(item.pricePerUnit || item.buyPrice || 0))), 0
                );
              }
            }
          }
        } catch (e) {}
      }

      if (savedPriorRecordVal !== null && savedPriorRecordVal > 0) {
        openingVal = savedPriorRecordVal;
      } else {
        // Standard Accounting Dynamic Derivation:
        // Opening Stock Qty per product = currentStock - periodPurchases + periodSales
        // Opening Stock Valuation = sum(Opening Qty * buyPrice)
        let derivedOpeningVal = 0;
        (products || []).forEach(p => {
          if (!p) return;
          const currentQty = Number(p.stock || 0);
          const buyRate = Number(p.buyPrice || p.standardPurchaseCost || 0);
          let pPurchased = 0;
          let pSold = 0;
          validInEntries.forEach(e => {
            if (e.items && e.items.length > 0) {
              e.items.forEach(i => {
                if (i.productId === p.id) {
                  const mult = getPackingMultiplier(i.packingType, p.unit);
                  pPurchased += (Number(i.quantity) || 0) * mult;
                }
              });
            } else if (e.productId === p.id) {
              const mult = getPackingMultiplier(e.packingType, p.unit);
              pPurchased += (Number(e.quantity) || 0) * mult;
            }
          });
          validOutEntries.forEach(e => {
            if (e.items && e.items.length > 0) {
              e.items.forEach(i => {
                if (i.productId === p.id) {
                  const mult = getPackingMultiplier(i.packingType, p.unit);
                  pSold += (Number(i.quantity) || 0) * mult;
                }
              });
            } else if (e.productId === p.id) {
              const mult = getPackingMultiplier(e.packingType, p.unit);
              pSold += (Number(e.quantity) || 0) * mult;
            }
          });
          const openQty = Math.max(0, currentQty - pPurchased + pSold);
          derivedOpeningVal += openQty * buyRate;
        });

        openingVal = derivedOpeningVal > 0 ? derivedOpeningVal : Math.max(0, closingVal - totalPurchaseCost + cogsOfSoldGoods);
      }
    }

    // Accounting & User formula: TOTAL CONSUMPTION (COGS) = OPENING STOCK + TOTAL PURCHASES - CLOSING STOCK
    let calculatedConsumption = openingVal + totalPurchaseCost - closingVal;
    if (calculatedConsumption < 0) {
      calculatedConsumption = 0;
    }

    // NET PROFIT = TOTAL SALES - CONSUMPTION
    const netProfit = totalRev - calculatedConsumption;

    return {
      revenue: totalRev,
      cost: totalPurchaseCost,
      profit: netProfit,
      cashSales: cashSum,
      creditSales: creditSum,
      cashSalesCount: cashCount,
      creditSalesCount: creditCount,
      openingStockValuation: openingVal,
      closingStockValuation: closingVal,
      consumption: calculatedConsumption
    };
  }, [entries, products, selectedPeriod, periodDates, activeCompanyId]);

  const totalProducts = products.length;
  const currentStock = products.reduce((s, p) => s + (Number(p?.stock) || 0), 0);

  const godownData = useMemo(() => {
    // Strictly fetch active company godowns from Master Godowns configuration (matches Godown Hub)
    const activeGodownKeys = getCompanyGodowns(activeCompanyId);

    const masterGodownsList = activeGodownKeys.length > 0 
      ? activeGodownKeys 
      : ["CGD", "CGP", "CGU", "CSD", "CSU"];

    return masterGodownsList.map(gKey => {
      const gClean = String(gKey).trim();
      const gLower = gClean.toLowerCase();

      // Get metadata display name if available
      let displayName = gClean;
      try {
        const metaSaved = localStorage.getItem(`company_${activeCompanyId}_godowns_metadata`);
        if (metaSaved) {
          const parsed = JSON.parse(metaSaved);
          if (parsed[gClean]?.name) displayName = parsed[gClean].name;
          else if (parsed[gKey]?.name) displayName = parsed[gKey].name;
        }
      } catch (e) {}

      if (!displayName || displayName === gClean) {
        displayName = gClean.toUpperCase().startsWith("GODOWN") ? gClean : `Godown ${gClean}`;
      }

      const dNameLower = displayName.toLowerCase();

      let totalIn = 0;
      let totalOut = 0;

      (entries || []).forEach(e => {
        if (!e) return;
        if (e.items && Array.isArray(e.items)) {
          e.items.forEach(i => {
            if (!i || !i.godown) return;
            const iG = String(i.godown).trim().toLowerCase();
            if (iG === gLower || iG === dNameLower || iG === `godown ${gLower}`) {
              if (e.type === "in") totalIn += Number(i.quantity) || 0;
              else totalOut += Number(i.quantity) || 0;
            }
          });
        } else if (e.godown) {
          const eG = String(e.godown).trim().toLowerCase();
          if (eG === gLower || eG === dNameLower || eG === `godown ${gLower}`) {
            if (e.type === "in") totalIn += Number(e.quantity) || 0;
            else totalOut += Number(e.quantity) || 0;
          }
        }
      });

      // Stock quantity matching Godown Hub exactly
      const godownStock = (products || []).reduce((sum, p) => {
        if (!p) return sum;
        let matchStock = 0;
        if (p.godownStocks && typeof p.godownStocks === "object") {
          Object.entries(p.godownStocks).forEach(([k, val]) => {
            const kLower = String(k).trim().toLowerCase();
            if (kLower === gLower || kLower === dNameLower || kLower === `godown ${gLower}`) {
              matchStock += Number(val) || 0;
            }
          });
        }
        if (matchStock === 0 && p.godown) {
          const pG = String(p.godown).trim().toLowerCase();
          if (pG === gLower || pG === dNameLower || pG === `godown ${gLower}`) {
            matchStock = Number(p.stock) || 0;
          }
        }
        return sum + matchStock;
      }, 0);

      const finalIn = totalIn > 0 ? totalIn : godownStock;
      const finalOut = totalOut;
      const finalStock = godownStock;

      return {
        godownKey: gClean,
        godown: displayName,
        in: finalIn,
        out: finalOut,
        stock: finalStock
      };
    });
  }, [entries, products, activeCompanyId]);

  const DYNAMIC_CATEGORY_COLORS = useMemo(() => [
    "#10B981", // Emerald
    "#F59E0B", // Amber
    "#3B82F6", // Blue
    "#EC4899", // Pink
    "#8B5CF6", // Purple
    "#14B8A6", // Teal
    "#F97316", // Orange
    "#6366F1", // Indigo
    "#06B6D4", // Cyan
    "#84CC16", // Lime
    "#D946EF", // Fuchsia
    "#EAB308", // Yellow
    "#A855F7", // Violet
    "#0EA5E9", // Sky
    "#64748B", // Slate
    "#E11D48"  // Rose
  ], []);

  const categoryData = useMemo(() => {
    // 1. Get all available master categories (covers all standard & configured master categories)
    const masterCats = getAvailableMasterCategories(products);

    // 2. Map every category to its current real warehouse stock
    const allMapped = masterCats.map((cat, idx) => {
      const catLower = cat.trim().toLowerCase();
      const catProducts = products.filter(p => {
        const pCat = (p?.category || "").trim().toLowerCase();
        if (pCat === catLower) return true;
        if ((catLower === "cooking oil" || catLower === "oil") && (pCat === "cooking oil" || pCat === "oil")) return true;
        if ((catLower === "packing material" || catLower === "packing materials") && (pCat === "packing material" || pCat === "packing materials")) return true;
        if ((catLower === "dairy products" || catLower === "dairy") && (pCat === "dairy products" || pCat === "dairy product" || pCat === "dairy")) return true;
        if ((catLower === "frozen foods" || catLower === "frozen food") && (pCat === "frozen foods" || pCat === "frozen food")) return true;
        return false;
      });
      const realStock = catProducts.reduce((sum, p) => sum + (Number(p?.stock) || 0), 0);
      const color = DYNAMIC_CATEGORY_COLORS[idx % DYNAMIC_CATEGORY_COLORS.length];

      return {
        name: cat,
        value: realStock,
        realStock: realStock,
        color: color
      };
    });

    // 3. User requirement:
    // Once stock is inwarded, show only the categories that currently have stock in warehouse!
    // If no stock is inwarded yet (all categories 0), show all categories so portfolio is visible.
    const withStock = allMapped.filter(c => c.realStock > 0);
    if (withStock.length > 0) {
      return withStock;
    }

    return allMapped.map(c => ({ ...c, value: 1 }));
  }, [products, activeCompanyId, DYNAMIC_CATEGORY_COLORS]);

  const revenueTrendData = useMemo(() => [
    { month: "Jan", revenue: 420000, profit: 98000 },
    { month: "Feb", revenue: 510000, profit: 124000 },
    { month: "Mar", revenue: 480000, profit: 115000 },
    { month: "Apr", revenue: 630000, profit: 158000 },
    { month: "May", revenue: 590000, profit: 142000 },
    { month: "Jun", revenue: 740000, profit: 189000 },
    { month: "Jul", revenue: 820000, profit: 210000 },
    { month: "Aug", revenue: 910000, profit: 245000 }
  ], []);

  const recentEntries = useMemo(() => {
    return (entries || []).filter(e => {
      if (!e) return false;
      const sub = (e.subType || "").toLowerCase();
      const invNo = (e.invoiceNo || "").toUpperCase();
      if (sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn" || sub === "delivery_note" || sub === "sales-delivery" || sub === "dn") return false;
      if (invNo.startsWith("GRN") || invNo.startsWith("DN") || invNo.startsWith("DLN") || invNo.startsWith("PO") || invNo.startsWith("QTN")) return false;
      return true;
    }).slice().sort((a, b) => (b?.date || "").localeCompare(a?.date || "")).slice(0, 6);
  }, [entries]);

  const filteredRecentEntries = useMemo(() => {
    let result = (entries || []).filter(e => {
      if (!e) return false;
      const sub = (e.subType || "").toLowerCase();
      const invNo = (e.invoiceNo || "").toUpperCase();
      if (sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn" || sub === "delivery_note" || sub === "sales-delivery" || sub === "dn") return false;
      if (invNo.startsWith("GRN") || invNo.startsWith("DN") || invNo.startsWith("DLN") || invNo.startsWith("PO") || invNo.startsWith("QTN")) return false;
      return true;
    }).slice().sort((a, b) => (b?.date || "").localeCompare(a?.date || ""));
    if (selectedGodownFilter !== "all") {
      result = result.filter(e => {
        if (!e) return false;
        if (e.items && e.items.length > 0) return e.items.some(i => i && String(i.godown) === selectedGodownFilter);
        return String(e.godown) === selectedGodownFilter;
      });
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(e => {
        if (!e) return false;
        const partner = (e.partner || "").toLowerCase();
        const inv = (e.invoiceNo || e.id || "").toLowerCase();
        const note = (e.note || "").toLowerCase();
        const itemsStr = (e.items || []).map(i => {
          if (!i) return "";
          const p = (products || []).find(prod => prod && prod.id === i.productId);
          return (p?.name || "").toLowerCase();
        }).join(" ");
        return partner.includes(q) || inv.includes(q) || note.includes(q) || itemsStr.includes(q);
      });
    }
    return result.slice(0, 10);
  }, [entries, searchQuery, selectedGodownFilter, products]);

  return (
    <div className="space-y-3 font-sans">
      {/* 4-Way Dashboard Mode Switcher Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border p-2.5 rounded-xl shadow-sm">
        <div className="flex items-center gap-2">
          <LayoutDashboard className="text-emerald-500 animate-pulse" size={20} />
          <div>
            <h2 className="text-xs font-mono font-bold text-foreground flex items-center gap-2">
              📊 DASHBOARD OVERVIEW
              <span className="text-[10px] font-mono font-bold bg-primary/10 text-primary px-2 py-0.5 rounded border border-primary/20 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping inline-block"></span>
                {dashboardUiMode === "ui_4" ? "🚀 UI 4 • COMMAND CENTER" : dashboardUiMode === "ui_3" ? "⚡ UI 3 • ULTRA EXECUTIVE" : dashboardUiMode === "ui_2" ? "📊 UI 2 • SINGLE FRAME" : "📋 UI 1 • STANDARD FULL"}
              </span>
            </h2>
          </div>
        </div>

        {/* Quick Action Navigation Hotkeys (UI 4 & UI 3) */}
        {(dashboardUiMode === "ui_4" || dashboardUiMode === "ui_3") && (
          <div className="hidden lg:flex items-center gap-1.5">
            {activeCompanyId === "all" ? (
              <div className="px-3 py-1 bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 rounded-lg text-xs font-mono font-bold flex items-center gap-1.5 shadow-xs">
                <Lock size={12} /> READ-ONLY DISPLAY
              </div>
            ) : (
              <>
                <button
                  onClick={() => setPage?.("sales-billing")}
                  className="px-2.5 py-1 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 rounded-lg text-[11px] font-mono font-bold flex items-center gap-1 transition-all"
                >
                  <Plus size={12} /> New Sale <span className="opacity-60 text-[9px] bg-emerald-500/20 px-1 rounded">[F8]</span>
                </button>
                <button
                  onClick={() => setPage?.("purchase-billing")}
                  className="px-2.5 py-1 bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/30 rounded-lg text-[11px] font-mono font-bold flex items-center gap-1 transition-all"
                >
                  <Plus size={12} /> New Purchase <span className="opacity-60 text-[9px] bg-blue-500/20 px-1 rounded">[F9]</span>
                </button>
                <button
                  onClick={() => setPage?.("sales-transfer")}
                  className="px-2.5 py-1 bg-purple-500/10 hover:bg-purple-500/20 text-purple-600 dark:text-purple-400 border border-purple-500/30 rounded-lg text-[11px] font-mono font-bold flex items-center gap-1 transition-all"
                >
                  <ArrowRightLeft size={12} /> Transfer <span className="opacity-60 text-[9px] bg-purple-500/20 px-1 rounded">[Alt+Shift+T]</span>
                </button>
                <button
                  onClick={() => setPage?.("master-godowns")}
                  className="px-2.5 py-1 bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 rounded-lg text-[11px] font-mono font-bold flex items-center gap-1 transition-all"
                >
                  <Building2 size={12} /> Godowns <span className="opacity-60 text-[9px] bg-amber-500/20 px-1 rounded">[F10]</span>
                </button>
              </>
            )}
          </div>
        )}

        {/* 4-Way Mode Switcher */}
        <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-xl border border-border shadow-inner">
          <button
            type="button"
            onClick={() => {
              setDashboardUiMode("ui_4");
              localStorage.setItem("dashboard_ui_mode", "ui_4");
              toast.info("Switched to UI 4: Cyber Command Center Dashboard");
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all ${
              dashboardUiMode === "ui_4" ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md font-bold" : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            🚀 UI 4 (COMMAND CENTER)
          </button>
          <button
            type="button"
            onClick={() => {
              setDashboardUiMode("ui_3");
              localStorage.setItem("dashboard_ui_mode", "ui_3");
              toast.info("Switched to UI 3: Ultra Executive Single-Frame Dashboard");
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all ${
              dashboardUiMode === "ui_3" ? "bg-emerald-600 text-white shadow-md font-bold" : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            ⚡ UI 3 (ULTRA)
          </button>
          <button
            type="button"
            onClick={() => {
              setDashboardUiMode("ui_2");
              localStorage.setItem("dashboard_ui_mode", "ui_2");
              toast.info("Switched to UI 2: Executive Single-Frame Dashboard");
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all ${
              dashboardUiMode === "ui_2" ? "bg-blue-600 text-white shadow-md font-bold" : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            📊 UI 2 (SINGLE FRAME)
          </button>
          <button
            type="button"
            onClick={() => {
              setDashboardUiMode("standard");
              localStorage.setItem("dashboard_ui_mode", "standard");
              toast.info("Switched to Standard UI: Full Scroll Dashboard");
            }}
            className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all ${
              dashboardUiMode === "standard" ? "bg-primary text-primary-foreground shadow-md" : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            📋 UI 1 (FULL)
          </button>
        </div>
      </div>

      {/* Time Horizon / Period Condition Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-card border border-border px-3 py-2 rounded-xl shadow-xs">
        <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar py-0.5">
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-muted-foreground mr-1 flex items-center gap-1 shrink-0">
            <Calendar size={13} className="text-primary" /> Period:
          </span>
          {[
            { id: "today", label: "Today", hint: "Day's activity (Opening Stock = Yesterday's Closing Stock)" },
            { id: "one_week", label: "1 Week", hint: "Past 7 days (Opening Stock = Closing of day before week)" },
            { id: "this_month", label: "This Month", hint: "Current month (Opening Stock = Closing of last month)" },
            { id: "last_30", label: "Last 30 Days", hint: "Past 30 days (Opening Stock = Closing 31 days ago)" },
            { id: "all_time", label: "All Time", hint: "All transactions history" },
          ].map((tab) => {
            const isActive = selectedPeriod === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSelectedPeriod(tab.id as DashboardPeriod);
                  localStorage.setItem("dashboard_selected_period", tab.id);
                  toast.success(`Dashboard filter: ${tab.label}`);
                }}
                title={tab.hint}
                className={`px-3 py-1 rounded-lg text-xs font-mono font-bold transition-all flex items-center gap-1.5 shrink-0 ${
                  isActive
                    ? "bg-primary text-primary-foreground shadow-xs ring-2 ring-primary/30"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/70 border border-transparent"
                }`}
              >
                <span>{tab.label}</span>
                {isActive && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-ping"></span>}
              </button>
            );
          })}
        </div>

        {/* Selected Period Explanation Badge */}
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-muted-foreground ml-auto">
          <span className="bg-secondary/70 border border-border px-2 py-0.5 rounded flex items-center gap-1 font-semibold">
            📅 {periodDates.startDate ? `${periodDates.startDate} → ${periodDates.endDate}` : "All Time"}
          </span>
          <span className="bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20 px-2 py-0.5 rounded font-bold" title={selectedPeriod === "today" ? `Opening Stock as of yesterday (${periodDates.dayBeforeStr || "Yesterday"})` : `Closing stock of day before period (${periodDates.dayBeforeStr})`}>
            {`Opening: ${fmt(openingStockValuation)}`}
          </span>
          <span className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded font-bold" title={`Total Purchases in period: ${fmt(cost)}`}>
            {`Purchases: ${fmt(cost)}`}
          </span>
          <span className="bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 px-2 py-0.5 rounded font-bold" title={`Live Closing Stock Valuation: ${fmt(closingStockValuation)}`}>
            {`Closing: ${fmt(closingStockValuation)}`}
          </span>
          <span className="bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/20 px-2 py-0.5 rounded font-bold" title={`Consumption (COGS) = Opening + Purchases - Closing: ${fmt(consumption)}`}>
            {`Consumption: ${fmt(consumption)}`}
          </span>
        </div>
      </div>

      {dashboardUiMode === "ui_4" ? (
        /* UI 4: CYBER COMMAND CENTER (100% SINGLE FRAME VIEWPORT - HIGH-IMPACT EXECUTIVE TELEMETRY) */
        <div className="h-[calc(100vh-8.8rem)] flex flex-col overflow-hidden space-y-2.5 text-foreground">
          {/* Cyber HUD 5 Holographic Metric Strip */}
          {(() => {
            const profitMarginPct = revenue > 0 ? (profit / revenue) * 100 : 0;
            const profitMarginStr = `${profitMarginPct >= 0 ? "+" : ""}${profitMarginPct.toFixed(2)}%`;
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 shrink-0">
                {/* Box 1: Cash Sales (Lightest) */}
                <div
                  onClick={() => setPage?.("sales-billing")}
                  className={`${kpiP.box1.bg} border ${kpiP.box1.border} p-2.5 rounded-xl shadow-xs flex items-center justify-between cursor-pointer transition-all hover:shadow-md group`}
                >
                  <div className="space-y-0.5">
                    <span className={`text-[9px] font-mono ${kpiP.box1.label} uppercase font-bold tracking-wider flex items-center gap-1`}>
                      <Coins size={12} /> SALES IN CASH
                    </span>
                    <span className={`text-lg font-bold font-mono ${kpiP.box1.text} block group-hover:scale-105 transition-transform`}>
                      {fmt(cashSales)}
                    </span>
                    <span className={`text-[9px] font-mono ${kpiP.box1.sub} font-semibold block`}>
                      {cashSalesCount} Completed Orders
                    </span>
                  </div>
                  <div className="text-right flex flex-col items-end">
                    <span className={`text-[9px] font-mono font-bold ${kpiP.box1.badge} px-1.5 py-0.5 rounded border`}>
                      LIVE
                    </span>
                  </div>
                </div>

                {/* Box 2: Credit Receivables (Light-Medium) */}
                <div
                  onClick={() => setPage?.("reports-receivable")}
                  className={`${kpiP.box2.bg} border ${kpiP.box2.border} p-2.5 rounded-xl shadow-xs flex items-center justify-between cursor-pointer transition-all hover:shadow-md group`}
                >
                  <div className="space-y-0.5">
                    <span className={`text-[9px] font-mono ${kpiP.box2.label} uppercase font-bold tracking-wider flex items-center gap-1`}>
                      <TrendingUp size={12} /> SALES IN CREDIT
                    </span>
                    <span className={`text-lg font-bold font-mono ${kpiP.box2.text} block group-hover:scale-105 transition-transform`}>
                      {fmt(creditSales)}
                    </span>
                    <span className={`text-[9px] font-mono ${kpiP.box2.sub} font-semibold block`}>
                      {creditSalesCount} Pending Invoices
                    </span>
                  </div>
                  <div className="text-right flex flex-col items-end">
                    <span className={`text-[9px] font-mono font-bold ${kpiP.box2.badge} px-1.5 py-0.5 rounded border`}>
                      DUE
                    </span>
                  </div>
                </div>

                {/* Box 3: Gross Revenue (Medium) */}
                <div
                  onClick={() => setPage?.("reports-pl")}
                  className={`${kpiP.box3.bg} border ${kpiP.box3.border} p-2.5 rounded-xl shadow-xs flex items-center justify-between cursor-pointer transition-all hover:shadow-md group`}
                >
                  <div className="space-y-0.5">
                    <span className={`text-[9px] font-mono ${kpiP.box3.label} uppercase font-bold tracking-wider flex items-center gap-1`}>
                      <ArrowUpRight size={12} /> TOTAL SALES
                    </span>
                    <span className={`text-lg font-bold font-mono ${kpiP.box3.text} block group-hover:scale-105 transition-transform`}>
                      {fmt(revenue)}
                    </span>
                    <span className={`text-[9px] font-mono ${kpiP.box3.sub} font-semibold block`}>
                      {cashSalesCount + creditSalesCount} Volume Billed
                    </span>
                  </div>
                  <div className="text-right flex flex-col items-end">
                    <span className={`text-[9px] font-mono font-bold ${kpiP.box3.badge} px-1.5 py-0.5 rounded border`}>
                      GROSS
                    </span>
                  </div>
                </div>

                {/* Box 4: Purchase / Consumption Formula (Darker) */}
                <div
                  onClick={() => setPage?.("purchase-billing")}
                  className={`${kpiP.box4.bg} border ${kpiP.box4.border} p-2.5 rounded-xl shadow-xs flex items-center justify-between cursor-pointer transition-all hover:shadow-md group`}
                  title={`[${periodDates.label}] Opening Stock (Day Before Closing): ${fmt(openingStockValuation)} | Closing Stock: ${fmt(closingStockValuation)} | Consumption (COGS): ${fmt(consumption)} | Total Purchases: ${fmt(cost)}`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <span className={`text-[9px] font-mono ${kpiP.box4.label} uppercase font-bold tracking-wider flex items-center gap-1 truncate`}>
                      <ArrowDownLeft size={12} className="shrink-0" /> TOTAL CONSUMPTION
                    </span>
                    <span className={`text-lg font-bold font-mono ${kpiP.box4.text} block group-hover:scale-105 transition-transform`}>
                      {fmt(consumption)}
                    </span>
                    <span className={`text-[8.5px] font-mono ${kpiP.box4.sub} font-semibold block truncate`} title={`Opening: ${fmt(openingStockValuation)} | Purchases: ${fmt(cost)}`}>
                      {`Opening: ${fmt(openingStockValuation)} • Purchases: ${fmt(cost)}`}
                    </span>
                  </div>
                  <div className="text-right flex flex-col items-end shrink-0 pl-1.5">
                    <span className={`text-[9px] font-mono font-bold ${kpiP.box4.badge} px-1.5 py-0.5 rounded border uppercase`}>
                      INWARD
                    </span>
                  </div>
                </div>

                {/* Box 5: Net Profit Matrix (Darkest) */}
                <div
                  onClick={() => setPage?.("reports-pl")}
                  className={`${kpiP.box5.bg} border ${kpiP.box5.border} p-2.5 rounded-xl shadow-md flex items-center justify-between cursor-pointer transition-all hover:shadow-lg group`}
                >
                  <div className="space-y-0.5">
                    <span className={`text-[9px] font-mono ${kpiP.box5.label} uppercase font-bold tracking-wider flex items-center gap-1`}>
                      <PieChartIcon size={12} /> NET PROFIT
                    </span>
                    <div className="flex items-baseline gap-1.5">
                      <span className={`text-lg font-bold font-mono ${kpiP.box5.text} block group-hover:scale-105 transition-transform`}>
                        {fmt(profit)}
                      </span>
                    </div>
                    <span className={`text-[9px] font-mono ${kpiP.box5.sub} font-semibold block`}>
                      Operating Margin
                    </span>
                  </div>
                  <div className="text-right flex flex-col items-end shrink-0">
                    <span className={`text-lg font-mono font-bold px-1.5 py-0.5 rounded border ${kpiP.box5.badge}`}>
                      {profitMarginStr}
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Main Command Center Viewport Container */}
          <div className="flex flex-col gap-3 flex-1 min-h-0">
            
            {/* Top Row: Category Pie Chart (4 cols) + Dual-Bar Stock Movement Telemetry (8 cols) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 shrink-0">
              {/* Category Ratio Pie/Donut Chart Card */}
              <div className="lg:col-span-4 bg-card border border-border rounded-xl p-3 shadow-sm flex flex-col h-56 min-h-0">
                <div className="flex items-center justify-between mb-1 shrink-0 border-b border-border/50 pb-1 font-mono">
                  <div className="flex items-center gap-1.5 whitespace-nowrap">
                    <PieChartIcon className="text-blue-500 shrink-0" size={16} />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-foreground whitespace-nowrap">
                      STOCK BY CATEGORY
                    </h3>
                  </div>
                  <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20 whitespace-nowrap">
                    RATIO
                  </span>
                </div>

                <div className="w-full flex-1 min-h-0 pt-0.5 pb-0.5">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart margin={{ top: 2, bottom: 2, left: 2, right: 2 }}>
                      <Pie
                        data={categoryData}
                        cx="50%"
                        cy="36%"
                        innerRadius={26}
                        outerRadius={46}
                        paddingAngle={0}
                        dataKey="value"
                        stroke="none"
                      >
                        {categoryData.map((entry, index) => (
                          <Cell key={index} fill={entry.color} stroke="none" />
                        ))}
                      </Pie>
                      <Legend
                        verticalAlign="bottom"
                        align="center"
                        iconSize={8}
                        wrapperStyle={{ paddingTop: "4px", fontSize: "8.5px", maxHeight: "55px", overflowY: "auto" }}
                        formatter={(val) => <span className="text-[8.5px] font-mono text-foreground font-semibold">{val}</span>}
                      />
                      <Tooltip
                        contentStyle={{ backgroundColor: "var(--card)", fontFamily: "Outfit", fontSize: 10, borderRadius: 6, border: "1px solid var(--border)", color: "var(--foreground)" }}
                        formatter={(val: any, name: any, item: any) => [
                          item?.payload?.realStock !== undefined
                            ? (item.payload.realStock > 0 ? `${item.payload.realStock.toLocaleString()} units` : "0 units (Empty)")
                            : `${val} units`,
                          name
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Dual-Bar Stock Movement Telemetry Chart Card */}
              <div className="lg:col-span-8 bg-card border border-border rounded-xl p-3 shadow-sm flex flex-col h-56 min-h-0">
                <div className="flex items-center justify-between mb-1 shrink-0">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="text-emerald-500" size={16} />
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground">
                      WAREHOUSE STOCK MOVEMENTS (IN vs OUT BY GODOWN)
                    </h3>
                  </div>
                  <span className="text-[10px] font-mono font-bold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                    TELEMETRY BAR GRAPH
                  </span>
                </div>

                <div className="w-full flex-1 min-h-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={godownData} barGap={4} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.4} />
                      <XAxis dataKey="godown" tick={{ fontSize: 9, fontFamily: "Outfit", fill: "currentColor" }} />
                      <YAxis tick={{ fontSize: 9, fontFamily: "Outfit", fill: "currentColor" }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--card)",
                          fontFamily: "Outfit",
                          fontSize: 10,
                          borderRadius: 8,
                          border: "1px solid var(--border)",
                          color: "var(--foreground)"
                        }}
                      />
                      <Bar dataKey="in" name="Inbound Stock (Qty)" fill="#10b981" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="out" name="Outbound Sales (Qty)" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Bottom Section: EXPANDED FULL-WIDTH LIVE SHIPMENT & WAREHOUSE LOGISTICS HUB */}
            <div className="bg-card border border-border rounded-xl p-3 shadow-sm flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2 shrink-0 border-b border-border/50 pb-2">
                <div className="flex items-center gap-2">
                  <Building2 className="text-amber-500" size={18} />
                  <div>
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground flex items-center gap-2">
                      🏬 LIVE SHIPMENT & WAREHOUSE LOGISTICS STATUS
                      <span className="text-[9px] font-mono bg-amber-500/15 text-amber-600 px-1.5 py-0.5 rounded font-bold border border-amber-500/30">
                        REAL-TIME MONITOR
                      </span>
                    </h3>
                  </div>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto custom-scrollbar pr-1">
                <LogisticsVisualizer products={products} entries={entries} />
              </div>
            </div>

          </div>
        </div>
      ) : dashboardUiMode === "ui_3" ? (
        /* UI 3: ULTRA EXECUTIVE SINGLE FRAME VIEWPORT (100% FIT - ZERO WINDOW SCROLL) */
        <div className="h-[calc(100vh-8.8rem)] flex flex-col overflow-hidden space-y-3 text-foreground">
          {/* KPI 5 Interactive Stat Cards Strip */}
          {(() => {
            const profitMarginPct = revenue > 0 ? (profit / revenue) * 100 : 0;
            const profitMarginStr = `${profitMarginPct >= 0 ? "+" : ""}${profitMarginPct.toFixed(2)}%`;
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 shrink-0">
                {/* Box 1: Cash Sales (Lightest) */}
                <div
                  onClick={() => setPage?.("sales-billing")}
                  className={`${kpiP.box1.bg} border ${kpiP.box1.border} p-3 rounded-xl shadow-xs flex items-center justify-between cursor-pointer transition-all hover:-translate-y-0.5 group`}
                >
                  <div>
                    <span className={`text-[10px] font-mono ${kpiP.box1.label} uppercase font-bold tracking-wider block`}>SALES IN CASH</span>
                    <span className={`text-lg font-bold font-mono ${kpiP.box1.text} block group-hover:scale-105 transition-transform`}>{fmt(cashSales)}</span>
                    <span className={`text-[10px] font-mono ${kpiP.box1.sub} font-semibold`}>{cashSalesCount} Transactions</span>
                  </div>
                  <div className={`p-2.5 ${kpiP.box1.badge} rounded-lg border`}>
                    <Coins size={22} className={kpiP.box1.icon} />
                  </div>
                </div>

                {/* Box 2: Credit Sales (Light-Medium) */}
                <div
                  onClick={() => setPage?.("reports-receivable")}
                  className={`${kpiP.box2.bg} border ${kpiP.box2.border} p-3 rounded-xl shadow-xs flex items-center justify-between cursor-pointer transition-all hover:-translate-y-0.5 group`}
                >
                  <div>
                    <span className={`text-[10px] font-mono ${kpiP.box2.label} uppercase font-bold tracking-wider block`}>SALES IN CREDIT</span>
                    <span className={`text-lg font-bold font-mono ${kpiP.box2.text} block group-hover:scale-105 transition-transform`}>{fmt(creditSales)}</span>
                    <span className={`text-[10px] font-mono ${kpiP.box2.sub} font-semibold`}>{creditSalesCount} Receivables</span>
                  </div>
                  <div className={`p-2.5 ${kpiP.box2.badge} rounded-lg border`}>
                    <TrendingUp size={22} className={kpiP.box2.icon} />
                  </div>
                </div>

                {/* Box 3: Total Revenue (Medium) */}
                <div
                  onClick={() => setPage?.("reports-pl")}
                  className={`${kpiP.box3.bg} border ${kpiP.box3.border} p-3 rounded-xl shadow-xs flex items-center justify-between cursor-pointer transition-all hover:-translate-y-0.5 group`}
                >
                  <div>
                    <span className={`text-[10px] font-mono ${kpiP.box3.label} uppercase font-bold tracking-wider block`}>TOTAL SALES</span>
                    <span className={`text-lg font-bold font-mono ${kpiP.box3.text} block group-hover:scale-105 transition-transform`}>{fmt(revenue)}</span>
                    <span className={`text-[10px] font-mono ${kpiP.box3.sub} font-semibold`}>{cashSalesCount + creditSalesCount} Orders Total</span>
                  </div>
                  <div className={`p-2.5 ${kpiP.box3.badge} rounded-lg border`}>
                    <ArrowUpRight size={22} className={kpiP.box3.icon} />
                  </div>
                </div>

                {/* Box 4: Purchase / Consumption Formula (Darker) */}
                <div
                  onClick={() => setPage?.("purchase-billing")}
                  className={`${kpiP.box4.bg} border ${kpiP.box4.border} p-3 rounded-xl shadow-xs flex items-center justify-between cursor-pointer transition-all hover:-translate-y-0.5 group`}
                  title={`[${periodDates.label}] Opening Stock (Day Before Closing): ${fmt(openingStockValuation)} | Closing Stock: ${fmt(closingStockValuation)} | Consumption (COGS): ${fmt(consumption)} | Total Purchases: ${fmt(cost)}`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <span className={`text-[10px] font-mono ${kpiP.box4.label} uppercase font-bold tracking-wider block truncate`}>
                      TOTAL CONSUMPTION
                    </span>
                    <span className={`text-lg font-bold font-mono ${kpiP.box4.text} block group-hover:scale-105 transition-transform`}>
                      {fmt(consumption)}
                    </span>
                    <span className={`text-[9.5px] font-mono ${kpiP.box4.sub} font-semibold block truncate`} title={`Opening: ${fmt(openingStockValuation)} | Purchases: ${fmt(cost)}`}>
                      {`Opening: ${fmt(openingStockValuation)} • Purchases: ${fmt(cost)}`}
                    </span>
                  </div>
                  <div className={`p-2.5 ${kpiP.box4.badge} rounded-lg border flex items-center justify-center shrink-0`}>
                    <ArrowDownLeft size={22} className={kpiP.box4.icon} />
                  </div>
                </div>

                {/* Box 5: Net Profit & Margin (Darkest) */}
                <div
                  onClick={() => setPage?.("reports-pl")}
                  className={`${kpiP.box5.bg} border ${kpiP.box5.border} p-3 rounded-xl shadow-md flex items-center justify-between cursor-pointer transition-all hover:-translate-y-0.5 group`}
                >
                  <div>
                    <span className={`text-[10px] font-mono ${kpiP.box5.label} uppercase font-bold tracking-wider block`}>NET PROFIT</span>
                    <div className="flex items-baseline gap-1.5">
                      <span className={`text-lg font-bold font-mono ${kpiP.box5.text} block group-hover:scale-105 transition-transform`}>
                        {fmt(profit)}
                      </span>
                      <span className={`text-lg font-mono font-bold px-1.5 py-0.5 rounded ${kpiP.box5.badge}`}>
                        {profitMarginStr}
                      </span>
                    </div>
                    <span className={`text-[10px] font-mono ${kpiP.box5.sub} font-semibold`}>Operating Margin</span>
                  </div>
                  <div className={`p-2.5 ${kpiP.box5.badge} rounded-lg border`}>
                    <PieChartIcon size={22} className={kpiP.box5.icon} />
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Main Dashboard Single-Frame Content Split Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0">
            {/* Left Column: Recharts Bar Chart + Godown Logistics Matrix (7 Cols) */}
            <div className="lg:col-span-7 flex flex-col gap-3 min-h-0">
              {/* Recharts Godown Movement Bar Chart Card */}
              <div className="bg-card border border-border rounded-xl p-3 shadow-sm flex flex-col shrink-0 h-56 min-h-0">
                <div className="flex items-center justify-between mb-1.5 shrink-0">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="text-emerald-500" size={16} />
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground">
                      GODOWN MOVEMENT & INVENTORY COMPARISON (IN vs OUT)
                    </h3>
                  </div>
                  <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                    REAL-TIME BAR GRAPH
                  </span>
                </div>
                
                <div className="w-full flex-1 min-h-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={godownData} barGap={4} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.4} />
                      <XAxis dataKey="godown" tick={{ fontSize: 10, fontFamily: "Outfit", fill: "currentColor" }} />
                      <YAxis tick={{ fontSize: 10, fontFamily: "Outfit", fill: "currentColor" }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--card)",
                          fontFamily: "Outfit",
                          fontSize: 11,
                          borderRadius: 8,
                          border: "1px solid var(--border)",
                          color: "var(--foreground)",
                          boxShadow: "0 4px 12px rgba(0,0,0,0.15)"
                        }}
                      />
                      <Bar dataKey="in" name="Inbound Stock (Qty)" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="out" name="Outbound Sales (Qty)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Live Godown Logistics & Inventory Visualizer */}
              <div className="bg-card border border-border rounded-xl p-3 shadow-sm flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2 shrink-0">
                  <div className="flex items-center gap-2">
                    <Building2 className="text-amber-500" size={16} />
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground">
                      GODOWN STOCK & WAREHOUSE LOGISTICS
                    </h3>
                  </div>
                </div>

                {/* Logistics Visualizer Inner Container */}
                <div className="flex-1 overflow-y-auto custom-scrollbar pr-1">
                  <LogisticsVisualizer products={products} entries={entries} />
                </div>
              </div>
            </div>

            {/* Right Column: Recharts Pie Chart + Search + Live Movement Feed (5 Cols) */}
            <div className="lg:col-span-5 flex flex-col gap-3 min-h-0">
              {/* Recharts Category Pie Chart Card */}
              <div className="bg-card border border-border rounded-xl p-3 shadow-sm flex flex-col shrink-0 h-56 min-h-0">
                <div className="flex items-center justify-between mb-2 shrink-0 border-b border-border/50 pb-1.5">
                  <div className="flex items-center gap-2">
                    <PieChartIcon className="text-blue-500" size={16} />
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground">
                      STOCK DISTRIBUTION BY CATEGORY
                    </h3>
                  </div>
                  <span className="text-[10px] font-mono font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
                    RATIO PIE GRAPH
                  </span>
                </div>

                <div className="w-full flex-1 min-h-0 pt-1 pb-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart margin={{ top: 12, bottom: 6, left: 5, right: 5 }}>
                      <Pie
                        data={categoryData}
                        cx="50%"
                        cy="50%"
                        innerRadius={28}
                        outerRadius={50}
                        paddingAngle={0}
                        dataKey="value"
                        stroke="none"
                      >
                        {categoryData.map((entry, index) => (
                          <Cell key={index} fill={entry.color} stroke="none" />
                        ))}
                      </Pie>
                      <Legend
                        verticalAlign="bottom"
                        align="center"
                        iconSize={8}
                        wrapperStyle={{ paddingTop: "4px", fontSize: "8.5px", maxHeight: "55px", overflowY: "auto" }}
                        formatter={(value) => <span className="text-[8.5px] font-mono font-bold text-foreground">{value}</span>}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--card)",
                          fontFamily: "Outfit",
                          fontSize: 10,
                          borderRadius: 6,
                          border: "1px solid var(--border)",
                          color: "var(--foreground)"
                        }}
                        formatter={(val: any, name: any, item: any) => [
                          item?.payload?.realStock !== undefined
                            ? (item.payload.realStock > 0 ? `${item.payload.realStock.toLocaleString()} units` : "0 units (Empty)")
                            : `${val} units`,
                          name
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Interactive Search Bar Card */}
              <div className="bg-card border border-border rounded-xl p-2.5 shadow-sm shrink-0">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search movement feed by Partner, Invoice, Godown, Item..."
                    className="w-full pl-9 pr-8 py-1.5 bg-secondary/40 border border-border rounded-lg text-xs font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs font-mono font-bold"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              {/* Movement Feed Table / Card Container */}
              <div className="bg-card border border-border rounded-xl p-3 shadow-sm flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="flex items-center justify-between mb-2 shrink-0">
                  <div className="flex items-center gap-2">
                    <Boxes className="text-purple-500" size={16} />
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground">
                      RECENT MOVEMENTS
                    </h3>
                  </div>
                  <span className="text-[10px] font-mono text-muted-foreground bg-secondary px-2 py-0.5 rounded font-bold">
                    {filteredRecentEntries.length} Items
                  </span>
                </div>

                {/* Table Area with scrollable flex-1 */}
                <div className="flex-1 overflow-y-auto custom-scrollbar border border-border/60 rounded-lg">
                  {filteredRecentEntries.length === 0 ? (
                    <div className="p-8 text-center text-muted-foreground font-mono text-xs">
                      No stock movement records found matching criteria.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-muted/80 font-mono text-[10px] uppercase text-muted-foreground sticky top-0 border-b border-border z-10">
                        <tr>
                          <th className="py-2 px-2.5">Voucher</th>
                          <th className="py-2 px-2.5">Party / Item</th>
                          <th className="py-2 px-2.5 text-center">Godown</th>
                          <th className="py-2 px-2.5 text-right">Qty</th>
                          <th className="py-2 px-2.5 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border font-mono text-[11px]">
                        {filteredRecentEntries.map((entry) => {
                          const isImport = entry.type === "in";
                          const totalVal = entry.grandTotal || entry.items?.reduce((s, i) => s + (i.grandTotal || 0), 0) || 0;
                          const godownTag = entry.godownId ? entry.godownId.toUpperCase() : "G1";
                          const entryQty = entry.items?.reduce((s, i) => s + (i.quantity || 0), 0) || 0;
                          const firstItemName = entry.items?.[0]?.productName || "Stock Item";
                          const extraCount = (entry.items?.length || 0) - 1;

                          return (
                            <tr key={entry?.id || idx} className="hover:bg-muted/40 transition-colors">
                              <td className="py-2 px-2.5 whitespace-nowrap">
                                <span className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                                  isImport
                                    ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20"
                                    : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                                }`}>
                                  {isImport ? "PURCHASE" : "SALE"}
                                </span>
                              </td>
                              <td className="py-2 px-2.5 font-sans">
                                <div className="font-semibold text-foreground text-xs truncate max-w-[140px]">
                                  {entry.partner || firstItemName}
                                </div>
                                {entry.partner && (
                                  <div className="text-[10px] text-muted-foreground font-mono truncate max-w-[140px]">
                                    {firstItemName} {extraCount > 0 ? `+${extraCount} more` : ""}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-2.5 text-center whitespace-nowrap">
                                <span className="font-mono text-[9px] text-muted-foreground bg-secondary/80 px-1.5 py-0.5 rounded border border-border">
                                  {godownTag}
                                </span>
                              </td>
                              <td className="py-2 px-2.5 text-right whitespace-nowrap font-mono font-bold">
                                <span className={isImport ? "text-purple-600 dark:text-purple-400" : "text-emerald-600 dark:text-emerald-400"}>
                                  {isImport ? "+" : "-"}{entryQty}
                                </span>
                              </td>
                              <td className="py-2 px-2.5 text-right whitespace-nowrap font-mono font-bold text-foreground">
                                {totalVal > 0 ? fmt(totalVal) : "—"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : dashboardUiMode === "ui_2" ? (
        /* UI 2: EXECUTIVE SINGLE FRAME VIEWPORT (NO SCROLL) */
        <div className="h-[calc(100vh-8.8rem)] flex flex-col overflow-hidden space-y-2 text-foreground">
          {/* KPI 5 Cards Strip */}
          {(() => {
            const profitMarginPct = revenue > 0 ? (profit / revenue) * 100 : 0;
            const profitMarginStr = `${profitMarginPct >= 0 ? "+" : ""}${profitMarginPct.toFixed(2)}%`;
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 flex-shrink-0">
                {/* Box 1: Cash Sales (Lightest) */}
                <div className={`${kpiP.box1.bg} border ${kpiP.box1.border} p-2.5 rounded-xl shadow-xs border-l-4 ${kpiP.box1.borderLeft} flex items-center justify-between`}>
                  <div>
                    <span className={`text-[9px] font-mono ${kpiP.box1.label} uppercase font-bold tracking-wider block`}>CASH SALES</span>
                    <span className={`text-base font-bold font-mono ${kpiP.box1.text} block`}>{fmt(cashSales)}</span>
                    <span className={`text-[9px] font-mono ${kpiP.box1.sub} font-semibold`}>{cashSalesCount} Billed</span>
                  </div>
                  <Coins className={`${kpiP.box1.icon} shrink-0`} size={20} />
                </div>

                {/* Box 2: Credit Sales (Light-Medium) */}
                <div className={`${kpiP.box2.bg} border ${kpiP.box2.border} p-2.5 rounded-xl shadow-xs border-l-4 ${kpiP.box2.borderLeft} flex items-center justify-between`}>
                  <div>
                    <span className={`text-[9px] font-mono ${kpiP.box2.label} uppercase font-bold tracking-wider block`}>CREDIT SALES</span>
                    <span className={`text-base font-bold font-mono ${kpiP.box2.text} block`}>{fmt(creditSales)}</span>
                    <span className={`text-[9px] font-mono ${kpiP.box2.sub} font-semibold`}>{creditSalesCount} Billed</span>
                  </div>
                  <TrendingUp className={`${kpiP.box2.icon} shrink-0`} size={20} />
                </div>

                {/* Box 3: Total Revenue (Medium) */}
                <div className={`${kpiP.box3.bg} border ${kpiP.box3.border} p-2.5 rounded-xl shadow-xs border-l-4 ${kpiP.box3.borderLeft} flex items-center justify-between`}>
                  <div>
                    <span className={`text-[9px] font-mono ${kpiP.box3.label} uppercase font-bold tracking-wider block`}>TOTAL REVENUE</span>
                    <span className={`text-base font-bold font-mono ${kpiP.box3.text} block`}>{fmt(revenue)}</span>
                    <span className={`text-[9px] font-mono ${kpiP.box3.sub} font-semibold`}>Combined Total</span>
                  </div>
                  <ArrowUpRight className={`${kpiP.box3.icon} shrink-0`} size={20} />
                </div>

                {/* Box 4: Purchase Cost / Consumption Formula (Darker) */}
                <div 
                  className={`${kpiP.box4.bg} border ${kpiP.box4.border} p-2.5 rounded-xl shadow-xs border-l-4 ${kpiP.box4.borderLeft} flex items-center justify-between cursor-pointer`}
                  onClick={() => setPage?.("purchase-billing")}
                  title={`[${periodDates.label}] Opening Stock (Day Before Closing): ${fmt(openingStockValuation)} | Closing Stock: ${fmt(closingStockValuation)} | Consumption (COGS): ${fmt(consumption)} | Total Purchases: ${fmt(cost)}`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <span className={`text-[9px] font-mono ${kpiP.box4.label} uppercase font-bold tracking-wider block truncate`}>
                      TOTAL CONSUMPTION
                    </span>
                    <span className={`text-base font-bold font-mono ${kpiP.box4.text} block`}>
                      {fmt(consumption)}
                    </span>
                    <span className={`text-[8.5px] font-mono ${kpiP.box4.sub} font-semibold block truncate`} title={`Opening: ${fmt(openingStockValuation)} | Purchases: ${fmt(cost)}`}>
                      {`Opening: ${fmt(openingStockValuation)} • Purchases: ${fmt(cost)}`}
                    </span>
                  </div>
                  <ArrowDownLeft className={`${kpiP.box4.icon} shrink-0`} size={20} />
                </div>

                {/* Box 5: Net Profit (Darkest) */}
                <div className={`${kpiP.box5.bg} border ${kpiP.box5.border} p-2.5 rounded-xl shadow-md border-l-4 ${kpiP.box5.borderLeft} flex items-center justify-between`}>
                  <div>
                    <span className={`text-[9px] font-mono ${kpiP.box5.label} uppercase font-bold tracking-wider block`}>NET PROFIT</span>
                    <div className="flex items-baseline gap-1">
                      <span className={`text-base font-bold font-mono ${kpiP.box5.text} block`}>{fmt(profit)}</span>
                      <span className={`text-[9px] font-mono font-bold px-1 rounded ${kpiP.box5.badge}`}>
                        ({profitMarginStr})
                      </span>
                    </div>
                    <span className={`text-[9px] font-mono ${kpiP.box5.sub} font-semibold`}>Net Profit Margin</span>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Middle Body: Left Chart + Logistics / Right Live Table (Flex-1 overflow-hidden) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 flex-1 min-h-0">
            {/* Left Column: Analytics Chart + Godown Visualizer */}
            <div className="lg:col-span-7 flex flex-col gap-2 min-h-0">
              {/* Analytics Summary Card */}
              <div className="bg-card border border-border rounded-xl p-2.5 shadow-sm flex flex-col shrink-0">
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="text-primary" size={16} />
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground">
                      REVENUE vs COST TREND & MARGINS
                    </h3>
                  </div>
                  <span className="text-[9px] font-mono text-muted-foreground bg-secondary px-2 py-0.5 rounded">
                    Realtime Metrics
                  </span>
                </div>
                <div className="space-y-1.5 py-1">
                  <div>
                    <div className="flex justify-between text-[10px] font-mono mb-0.5">
                      <span className="text-muted-foreground font-semibold">Total Revenue ({fmt(revenue)})</span>
                      <span className="font-bold text-emerald-500">100%</span>
                    </div>
                    <div className="w-full bg-secondary h-2 rounded-full overflow-hidden">
                      <div className="bg-emerald-500 h-full rounded-full" style={{ width: '100%' }}></div>
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] font-mono mb-0.5">
                      <span className="text-muted-foreground font-semibold">Cost of Goods ({fmt(cost)})</span>
                      <span className="font-bold text-purple-500">
                        {revenue > 0 ? ((cost / revenue) * 100).toFixed(1) : 0}%
                      </span>
                    </div>
                    <div className="w-full bg-secondary h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-purple-500 h-full rounded-full"
                        style={{ width: `${Math.min(100, revenue > 0 ? (cost / revenue) * 100 : 0)}%` }}
                      ></div>
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] font-mono mb-0.5">
                      <span className="text-muted-foreground font-semibold">Net Profit ({fmt(profit)})</span>
                      <span className="font-bold text-blue-500">
                        {revenue > 0 ? ((profit / revenue) * 100).toFixed(1) : 0}%
                      </span>
                    </div>
                    <div className="w-full bg-secondary h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-blue-500 h-full rounded-full"
                        style={{ width: `${Math.min(100, revenue > 0 ? Math.max(0, (profit / revenue) * 100) : 0)}%` }}
                      ></div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Godown Stock Visualizer Container */}
              <div className="bg-card border border-border rounded-xl p-2.5 shadow-sm flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="flex items-center justify-between mb-1 shrink-0">
                  <div className="flex items-center gap-2">
                    <Building2 className="text-amber-500" size={16} />
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground">
                      GODOWN WAREHOUSE LOGISTICS
                    </h3>
                  </div>
                  <span className="text-[9px] font-mono text-muted-foreground">Multi-Godown Overview</span>
                </div>
                <div className="flex-1 overflow-y-auto custom-scrollbar pr-1">
                  <LogisticsVisualizer products={products} entries={entries} />
                </div>
              </div>
            </div>

            {/* Right Column: Live Movement Feed Table */}
            <div className="lg:col-span-5 bg-card border border-border rounded-xl p-2.5 shadow-sm flex flex-col min-h-0 overflow-hidden">
              <div className="flex items-center justify-between mb-2 shrink-0">
                <div className="flex items-center gap-2">
                  <Boxes className="text-purple-500" size={16} />
                  <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground">
                    RECENT STOCK MOVEMENT
                  </h3>
                </div>
                <span className="text-[9px] font-mono text-muted-foreground bg-secondary px-2 py-0.5 rounded font-bold">
                  {filteredRecentEntries.length} Items
                </span>
              </div>

              <div className="flex-1 overflow-y-auto custom-scrollbar border border-border/60 rounded-lg">
                {filteredRecentEntries.length === 0 ? (
                  <div className="p-6 text-center text-muted-foreground font-mono text-xs">
                    No stock movement records found.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-muted/80 font-mono text-[9px] uppercase text-muted-foreground sticky top-0 border-b border-border z-10">
                      <tr>
                        <th className="py-1.5 px-2">Type</th>
                        <th className="py-1.5 px-2">Partner / Item</th>
                        <th className="py-1.5 px-2 text-center">Godown</th>
                        <th className="py-1.5 px-2 text-right">Qty</th>
                        <th className="py-1.5 px-2 text-right">Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border font-mono text-[10px]">
                      {filteredRecentEntries.map((entry) => {
                        const isImport = entry.type === "in";
                        const totalVal = entry.grandTotal || entry.items?.reduce((s, i) => s + (i.grandTotal || 0), 0) || 0;
                        const godownTag = entry.godownId ? entry.godownId.toUpperCase() : "G1";
                        const entryQty = entry.items?.reduce((s, i) => s + (i.quantity || 0), 0) || 0;
                        const firstItemName = entry.items?.[0]?.productName || "Stock Item";

                        return (
                          <tr key={entry?.id || idx} className="hover:bg-muted/40 transition-colors">
                            <td className="py-1.5 px-2 whitespace-nowrap">
                              <span className={`inline-block px-1 py-0.5 rounded text-[8px] font-mono font-bold uppercase ${
                                isImport
                                  ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20"
                                  : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                              }`}>
                                {isImport ? "IN" : "OUT"}
                              </span>
                            </td>
                            <td className="py-1.5 px-2 font-sans">
                              <div className="font-semibold text-foreground text-[11px] truncate max-w-[130px]">
                                {entry.partner || firstItemName}
                              </div>
                            </td>
                            <td className="py-1.5 px-2 text-center whitespace-nowrap">
                              <span className="font-mono text-[8px] text-muted-foreground bg-secondary/80 px-1 py-0.5 rounded border border-border">
                                {godownTag}
                              </span>
                            </td>
                            <td className="py-1.5 px-2 text-right whitespace-nowrap font-mono font-bold">
                              <span className={isImport ? "text-purple-600 dark:text-purple-400" : "text-emerald-600 dark:text-emerald-400"}>
                                {isImport ? "+" : "-"}{entryQty}
                              </span>
                            </td>
                            <td className="py-1.5 px-2 text-right whitespace-nowrap font-mono font-bold text-foreground">
                              {totalVal > 0 ? fmt(totalVal) : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* STANDARD SCROLLABLE FULL PAGE UI */
        <div className="space-y-3">
          {(() => {
            const profitMarginPct = revenue > 0 ? (profit / revenue) * 100 : 0;
            const profitMarginStr = `${profitMarginPct >= 0 ? "+" : ""}${profitMarginPct.toFixed(2)}%`;
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                <StatCard
                  label="Total Sales in Cash"
                  value={fmt(cashSales)}
                  sub={`${cashSalesCount} ${cashSalesCount === 1 ? "Bill Billed" : "Bills Billed"}`}
                  icon={Coins}
                  className={`${kpiP.box1.bg} ${kpiP.box1.text} ${kpiP.box1.border}`}
                />
                <StatCard
                  label="Total Sales in Credit"
                  value={fmt(creditSales)}
                  sub={`${creditSalesCount} ${creditSalesCount === 1 ? "Bill Billed" : "Bills Billed"}`}
                  icon={CreditCard}
                  className={`${kpiP.box2.bg} ${kpiP.box2.text} ${kpiP.box2.border}`}
                />
                <StatCard
                  label="Total Sales Revenue"
                  value={fmt(revenue)}
                  sub="All godowns combined"
                  icon={TrendingUp}
                  className={`${kpiP.box3.bg} ${kpiP.box3.text} ${kpiP.box3.border}`}
                />
                <StatCard
                  label="Total Consumption (COGS)"
                  value={fmt(consumption)}
                  sub={`Opening: ${fmt(openingStockValuation)}`}
                  icon={ArrowDownToLine}
                  className={`${kpiP.box4.bg} ${kpiP.box4.text} ${kpiP.box4.border}`}
                />
                <StatCard
                  label="Net Profit"
                  value={`${fmt(profit)} (${profitMarginStr})`}
                  sub={`${profit >= 0 ? "Operating Profit" : "Below acquisition cost"}`}
                  icon={profit >= 0 ? TrendingUp : TrendingDown}
                  className={`${kpiP.box5.bg} ${kpiP.box5.text} ${kpiP.box5.border} shadow-md`}
                />
              </div>
            );
          })()}

          <LogisticsVisualizer entries={entries} products={products} />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Active Godowns Stock Movement Bar Chart */}
            <div className="lg:col-span-2 bg-card rounded-xl border border-border p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <div className="flex items-center gap-2">
                  <BarChart2 className="text-emerald-600 dark:text-emerald-400" size={18} />
                  <h3 className="text-xs font-mono font-black uppercase tracking-wider text-foreground">
                    STOCK MOVEMENT BY GODOWN (IN VS OUT)
                  </h3>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-emerald-500/10 text-emerald-600 rounded">
                  REAL-TIME FEED
                </span>
              </div>

              <div className="w-full h-[240px] min-h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={godownData} barGap={6} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.5} />
                    <XAxis dataKey="godown" tick={{ fontSize: 10, fontFamily: "Outfit", fill: "currentColor" }} />
                    <YAxis tick={{ fontSize: 10, fontFamily: "Outfit", fill: "currentColor" }} />
                    <Tooltip contentStyle={{ backgroundColor: "var(--card)", fontFamily: "Outfit", fontSize: 11, borderRadius: 8, border: "1px solid var(--border)", color: "var(--foreground)" }} />
                    <Bar dataKey="in" name="Stock Inbound" fill="#10b981" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="out" name="Stock Outbound" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Stock Distribution Donut / Pie Chart */}
            <div className="bg-card rounded-xl border border-border p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <div className="flex items-center gap-2">
                  <Package className="text-blue-600 dark:text-blue-400" size={18} />
                  <h3 className="text-xs font-mono font-black uppercase tracking-wider text-foreground">
                    STOCK BY CATEGORY
                  </h3>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-blue-500/10 text-blue-600 rounded">
                  LIVE RATIO
                </span>
              </div>

              <div className="w-full h-[240px] min-h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={categoryData} cx="50%" cy="45%" innerRadius={50} outerRadius={78} paddingAngle={0} dataKey="value" stroke="none">
                      {categoryData.map((entry, index) => (
                        <Cell key={index} fill={entry.color} stroke="none" />
                      ))}
                    </Pie>
                    <Legend
                      verticalAlign="bottom"
                      align="center"
                      iconSize={8}
                      wrapperStyle={{ paddingTop: "6px", fontSize: "9px" }}
                      formatter={(value) => <span className="text-[9px] font-mono font-bold text-foreground">{value}</span>}
                    />
                    <Tooltip
                      contentStyle={{ backgroundColor: "var(--card)", fontFamily: "Outfit", fontSize: 11, borderRadius: 8, border: "1px solid var(--border)" }}
                      formatter={(val: any, name: any, item: any) => [
                        item?.payload?.realStock !== undefined
                          ? (item.payload.realStock > 0 ? `${item.payload.realStock.toLocaleString()} units` : "0 units (Empty)")
                          : `${val} units`,
                        name
                      ]}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="bg-card rounded-xl border border-border p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-xs font-mono font-black uppercase tracking-wider text-foreground flex items-center gap-2">
                  <History size={16} className="text-primary" /> Recent Activity Feed
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">Chronological inventory transactions and stock billing log</p>
              </div>
              <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20">
                {recentEntries.length} {recentEntries.length === 1 ? "Activity Logged" : "Activities Logged"}
              </span>
            </div>

            {recentEntries.length === 0 ? (
              <div className="text-center py-8 text-xs font-mono text-muted-foreground italic border border-dashed border-border rounded-xl">
                No stock entries recorded for this company branch yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-sans">
                  <thead>
                    <tr className="border-b border-border text-[10px] font-mono font-black uppercase text-muted-foreground tracking-wider bg-secondary/30">
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3">Item / Product</th>
                      <th className="py-2.5 px-3">Partner / Party</th>
                      <th className="py-2.5 px-3">Payment</th>
                      <th className="py-2.5 px-3">Godown</th>
                      <th className="py-2.5 px-3 text-right">Quantity</th>
                      <th className="py-2.5 px-3 text-right">Total Amount</th>
                      <th className="py-2.5 px-3 text-right">Date / Inv #</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 text-xs">
                    {recentEntries.map((entry, idx) => {
                      const isImport = entry.type === "in";
                      let prodName = "Stock Item";
                      let entryQty = entry.quantity || 0;
                      let entryUnit = "units";
                      let godownTag = (entry.godown && entry.godown !== "1") ? `Godown ${entry.godown}` : "Godown A";

                      if (entry.items && entry.items.length > 0) {
                        const firstItem = entry.items[0];
                        const matchedProd = products.find(p => p && p.id === firstItem.productId) || products.find(p => p.name && firstItem.productName && p.name.toLowerCase() === firstItem.productName.toLowerCase());
                        const exactName = matchedProd?.name || firstItem.productName || "Product Item";
                        prodName = entry.items.length === 1 ? exactName : `${exactName} (+${entry.items.length - 1} items)`;
                        entryQty = entry.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
                        entryUnit = (firstItem as any)?.unit || matchedProd?.unit || "kg";
                        if (firstItem.godown) godownTag = `Godown ${firstItem.godown === "1" ? "A" : firstItem.godown}`;
                      } else {
                        const matchedProd = products.find(p => p && p.id === entry.productId) || products.find(p => p.name && entry.productName && p.name.toLowerCase() === entry.productName.toLowerCase());
                        prodName = matchedProd?.name || entry.productName || "Product Item";
                        entryUnit = matchedProd?.unit || "kg";
                        entryQty = entry.quantity || 0;
                      }

                      const totalVal = entry.grandTotal || (entry.items?.reduce((s, i) => s + (i.grandTotal || (i.quantity * i.pricePerUnit)), 0)) || 0;
                      const payType = (entry.paymentType || "cash").toLowerCase();

                      return (
                        <tr key={entry.id || idx} className="hover:bg-secondary/20 transition-colors">
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                              isImport
                                ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/30"
                                : "bg-amber-500/10 text-amber-600 border border-amber-500/30"
                            }`}>
                              {isImport ? <ArrowDownToLine size={12} /> : <ArrowUpFromLine size={12} />}
                              {isImport ? "Import" : "Export"}
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-semibold text-foreground truncate max-w-[200px]">{prodName}</div>
                            {entry.note && <div className="text-[10px] text-muted-foreground truncate max-w-[200px]">{entry.note}</div>}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-mono font-semibold text-foreground">
                            {entry.partner || "Direct Trade"}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                              payType === "credit"
                                ? "bg-amber-500/10 text-amber-600 border border-amber-500/30"
                                : "bg-blue-500/10 text-blue-600 border border-blue-500/30"
                            }`}>
                              {payType}
                            </span>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className="font-mono text-[10px] text-muted-foreground bg-secondary/60 px-2 py-0.5 rounded border border-border">
                              {godownTag}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap font-mono font-bold">
                            <span className={isImport ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>
                              {isImport ? "+" : "-"}{entryQty} {entryUnit}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap font-mono font-bold text-foreground">
                            {totalVal > 0 ? fmt(totalVal) : "—"}
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap font-mono text-muted-foreground text-[11px]">
                            {entry.invoiceNo || formatDDMMYYYY(entry.date)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Inventory Page ──────────────────────────────────────────────────────────


export default DashboardPage;
