import { useState, useMemo, useEffect } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend
} from "recharts";
import {
  TrendingUp, Calendar, Coins, ArrowUpRight, ArrowDownLeft, BarChart3, PieChart as PieChartIcon, Maximize2, X, Truck, Users, Building2, Package, UserCheck
} from "lucide-react";
import { toast } from "sonner";
import type { Product, StockEntry, Analytics, Customer, Supplier } from "../types";
import { getPackingMultiplier } from "../packingUtils";
import {
  PRECONFIGURED_COMPANIES, ALL_COMPANIES_OBJECT, getCompanyGodowns, isFinancialEntry, normalizeToISODate, fmt, getAvailableMasterCategories, getCompanyKpiPalette
} from "../utils/appUtils";
import {
  LogisticsVisualizer
} from "../components/SharedWidgets";

// ─── Dashboard Page ──────────────────────────────────────────────────────────

function DashboardPage({
  products,
  entries,
  customers = [],
  suppliers = [],
  users = [],
  analytics,
  onRefresh,
  activeCompanyId,
  onSelectCompany,
  setPage
}: {
  products: Product[];
  entries: StockEntry[];
  customers?: Customer[];
  suppliers?: Supplier[];
  users?: any[];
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

  const [expandedChart, setExpandedChart] = useState<"category" | "godown" | null>(null);

  useEffect(() => {
    if (!expandedChart) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpandedChart(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expandedChart]);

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

    // Show only categories that currently have stock in the warehouse (empty when no stock).
    return allMapped.filter(c => c.realStock > 0);
  }, [products, activeCompanyId, DYNAMIC_CATEGORY_COLORS]);

  return (
    <div className="space-y-3 font-sans">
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

      </div>

      {/* UI 4: CYBER COMMAND CENTER (EXECUTIVE TELEMETRY) */}
      <div className="min-h-[calc(100vh-8.8rem)] flex flex-col space-y-2.5 text-foreground">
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

          {/* Live Master Registry Strip (PostgreSQL-Synced Customers, Suppliers, Products, Employees) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPage?.("master-accounts-customer")}
              className="bg-card border border-border hover:border-blue-500/50 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-left transition-all hover:shadow-sm cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[9px] font-mono font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Users size={11} className="text-blue-500 shrink-0" /> CUSTOMERS
                </div>
                <div className="text-sm font-mono font-extrabold text-foreground">
                  {customers.length}
                </div>
                <div className="text-[10px] font-mono text-muted-foreground truncate">
                  {customers[0]?.name ? `Latest: ${customers[0].name}` : "No customers yet"}
                </div>
              </div>
              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 shrink-0">
                DB LIVE
              </span>
            </button>

            <button
              type="button"
              onClick={() => setPage?.("master-accounts-supplier")}
              className="bg-card border border-border hover:border-amber-500/50 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-left transition-all hover:shadow-sm cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[9px] font-mono font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Building2 size={11} className="text-amber-500 shrink-0" /> SUPPLIERS
                </div>
                <div className="text-sm font-mono font-extrabold text-foreground">
                  {suppliers.length}
                </div>
                <div className="text-[10px] font-mono text-muted-foreground truncate">
                  {suppliers[0]?.name ? `Latest: ${suppliers[0].name}` : "No suppliers yet"}
                </div>
              </div>
              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
                DB LIVE
              </span>
            </button>

            <button
              type="button"
              onClick={() => setPage?.("master-inventory-items")}
              className="bg-card border border-border hover:border-emerald-500/50 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-left transition-all hover:shadow-sm cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[9px] font-mono font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <Package size={11} className="text-emerald-500 shrink-0" /> PRODUCTS
                </div>
                <div className="text-sm font-mono font-extrabold text-foreground">
                  {products.length}
                </div>
                <div className="text-[10px] font-mono text-muted-foreground truncate">
                  {products[0]?.name ? `Latest: ${products[0].name}` : "No products yet"}
                </div>
              </div>
              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                DB LIVE
              </span>
            </button>

            <button
              type="button"
              onClick={() => setPage?.("master-users")}
              className="bg-card border border-border hover:border-purple-500/50 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-left transition-all hover:shadow-sm cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[9px] font-mono font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                  <UserCheck size={11} className="text-purple-500 shrink-0" /> EMPLOYEES / USERS
                </div>
                <div className="text-sm font-mono font-extrabold text-foreground">
                  {users.length}
                </div>
                <div className="text-[10px] font-mono text-muted-foreground truncate">
                  {users[users.length - 1]?.employeeName
                    ? `Latest: ${users[users.length - 1].employeeName}`
                    : "No employees yet"}
                </div>
              </div>
              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 shrink-0">
                DB LIVE
              </span>
            </button>
          </div>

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
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20 whitespace-nowrap">
                      RATIO
                    </span>
                    <button
                      type="button"
                      onClick={() => setExpandedChart("category")}
                      title="Expand Stock by Category chart"
                      aria-label="Expand Stock by Category chart"
                      className="p-1 rounded-md border border-border/70 bg-background/60 hover:bg-blue-500/10 hover:border-blue-500/40 text-muted-foreground hover:text-blue-600 transition-colors cursor-pointer"
                    >
                      <Maximize2 size={12} />
                    </button>
                  </div>
                </div>

                <div className="w-full flex-1 min-h-0 pt-0.5 pb-0.5">
                  {categoryData.length === 0 ? (
                    <div className="w-full h-full flex flex-col items-center justify-center text-center px-3">
                      <PieChartIcon className="text-muted-foreground/30 mb-1.5" size={28} />
                      <p className="text-[11px] font-semibold text-muted-foreground">No Stock by Category</p>
                      <p className="text-[10px] text-muted-foreground/70 mt-0.5">Categories will appear once stock is inwarded.</p>
                    </div>
                  ) : (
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
                  )}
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
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono font-bold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                      TELEMETRY BAR GRAPH
                    </span>
                    <button
                      type="button"
                      onClick={() => setExpandedChart("godown")}
                      title="Expand Warehouse Stock Movements chart"
                      aria-label="Expand Warehouse Stock Movements chart"
                      className="p-1 rounded-md border border-border/70 bg-background/60 hover:bg-emerald-500/10 hover:border-emerald-500/40 text-muted-foreground hover:text-emerald-600 transition-colors cursor-pointer"
                    >
                      <Maximize2 size={12} />
                    </button>
                  </div>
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

            {/* Bottom Section: UPCOMING SHIPMENTS & LOGISTICS STATUS */}
            <div className="bg-card border border-border rounded-xl p-3 shadow-sm flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2 shrink-0 border-b border-border/50 pb-2">
                <div className="flex items-center gap-2">
                  <Truck className="text-cyan-500" size={18} />
                  <div>
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-foreground flex items-center gap-2">
                      UPCOMING SHIPMENTS & LOGISTICS STATUS
                      <span className="text-[9px] font-mono bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 px-1.5 py-0.5 rounded font-bold border border-cyan-500/30">
                        LOGISTICS INSIGHTS
                      </span>
                    </h3>
                  </div>
                </div>
                {setPage && (
                  <button
                    type="button"
                    onClick={() => setPage("logistics")}
                    className="px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Truck size={13} /> Open Logistics Console →
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto custom-scrollbar pr-1">
                <LogisticsVisualizer products={products} entries={entries} setPage={setPage} />
              </div>
            </div>

          </div>
      </div>

      {/* Expanded Chart Pop-up Modal */}
      {expandedChart && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
          onClick={() => setExpandedChart(null)}
        >
          <div
            className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-border bg-muted/30 shrink-0">
              <div className="flex items-center gap-2.5">
                {expandedChart === "category" ? (
                  <>
                    <PieChartIcon className="text-blue-500" size={20} />
                    <div>
                      <h2 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">
                        STOCK BY CATEGORY
                      </h2>
                      <p className="text-[11px] text-muted-foreground">
                        {activeCompany.name} — Inventory distribution by category
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <BarChart3 className="text-emerald-500" size={20} />
                    <div>
                      <h2 className="text-sm font-mono font-bold uppercase tracking-wider text-foreground">
                        WAREHOUSE STOCK MOVEMENTS (IN vs OUT BY GODOWN)
                      </h2>
                      <p className="text-[11px] text-muted-foreground">
                        {activeCompany.name} — Inbound vs outbound stock quantity across godowns
                      </p>
                    </div>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setExpandedChart(null)}
                title="Close (Esc)"
                aria-label="Close expanded chart"
                className="p-1.5 rounded-lg border border-border hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Chart Body */}
            <div className="p-5 flex-1 overflow-y-auto">
              {expandedChart === "category" ? (
                categoryData.length === 0 ? (
                  <div className="h-[420px] flex flex-col items-center justify-center text-center">
                    <PieChartIcon className="text-muted-foreground/30 mb-2" size={44} />
                    <p className="text-sm font-semibold text-muted-foreground">No Stock by Category</p>
                    <p className="text-xs text-muted-foreground/70 mt-1">
                      Categories will appear here once stock is inwarded.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="w-full h-[380px] sm:h-[440px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart margin={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                          <Pie
                            data={categoryData}
                            cx="50%"
                            cy="45%"
                            innerRadius={80}
                            outerRadius={150}
                            paddingAngle={categoryData.length > 1 ? 2 : 0}
                            dataKey="value"
                            stroke="none"
                            label={({ name, percent }) => `${name} (${(percent * 100).toFixed(1)}%)`}
                          >
                            {categoryData.map((entry, index) => (
                              <Cell key={index} fill={entry.color} stroke="none" />
                            ))}
                          </Pie>
                          <Legend
                            verticalAlign="bottom"
                            align="center"
                            iconSize={11}
                            wrapperStyle={{ paddingTop: "12px", fontSize: "12px" }}
                            formatter={(val) => <span className="text-xs font-mono text-foreground font-semibold">{val}</span>}
                          />
                          <Tooltip
                            contentStyle={{ backgroundColor: "var(--card)", fontFamily: "Outfit", fontSize: 12, borderRadius: 8, border: "1px solid var(--border)", color: "var(--foreground)" }}
                            formatter={(val: any, name: any, item: any) => [
                              item?.payload?.realStock !== undefined
                                ? `${item.payload.realStock.toLocaleString()} units`
                                : `${val} units`,
                              name
                            ]}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 pt-2 border-t border-border/60">
                      {(() => {
                        const totalUnits = categoryData.reduce((s, c) => s + (c.realStock || 0), 0) || 1;
                        return categoryData.map((c, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-muted/40 border border-border/60">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                              <span className="text-xs font-semibold text-foreground truncate">{c.name}</span>
                            </div>
                            <span className="text-xs font-mono text-muted-foreground shrink-0">
                              {c.realStock.toLocaleString()} ({((c.realStock / totalUnits) * 100).toFixed(0)}%)
                            </span>
                          </div>
                        ));
                      })()}
                    </div>
                  </div>
                )
              ) : (
                <div className="space-y-4">
                  <div className="w-full h-[380px] sm:h-[460px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={godownData} barGap={8} margin={{ top: 15, right: 20, left: 0, bottom: 15 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.4} />
                        <XAxis dataKey="godown" tick={{ fontSize: 12, fontFamily: "Outfit", fill: "currentColor" }} />
                        <YAxis tick={{ fontSize: 12, fontFamily: "Outfit", fill: "currentColor" }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "var(--card)",
                            fontFamily: "Outfit",
                            fontSize: 12,
                            borderRadius: 8,
                            border: "1px solid var(--border)",
                            color: "var(--foreground)"
                          }}
                        />
                        <Legend
                          verticalAlign="top"
                          align="right"
                          wrapperStyle={{ paddingBottom: "12px", fontSize: "12px" }}
                        />
                        <Bar dataKey="in" name="Inbound Stock (Qty)" fill="#10b981" radius={[5, 5, 0, 0]} maxBarSize={56} />
                        <Bar dataKey="out" name="Outbound Sales (Qty)" fill="#f59e0b" radius={[5, 5, 0, 0]} maxBarSize={56} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 pt-2 border-t border-border/60">
                    {godownData.map((g, idx) => (
                      <div key={idx} className="px-3 py-2 rounded-lg bg-muted/40 border border-border/60">
                        <div className="text-[11px] font-mono font-bold text-foreground truncate">{g.godown}</div>
                        <div className="flex items-center justify-between text-xs mt-1">
                          <span className="text-emerald-600 font-semibold">IN: {Number(g.in || 0).toLocaleString()}</span>
                          <span className="text-amber-600 font-semibold">OUT: {Number(g.out || 0).toLocaleString()}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Inventory Page ──────────────────────────────────────────────────────────


export default DashboardPage;
