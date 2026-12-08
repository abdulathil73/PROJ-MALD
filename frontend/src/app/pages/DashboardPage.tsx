import { useState, useMemo, useEffect } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend
} from "recharts";
import {
  TrendingUp, Calendar, Coins, ArrowUpRight, ArrowDownLeft, Layers, PieChart as PieChartIcon, Maximize2, X, Truck
} from "lucide-react";
import { toast } from "sonner";
import type { Product, StockEntry, Analytics } from "../types";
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
  analytics,
  onRefresh,
  activeCompanyId,
  onSelectCompany,
  setPage
}: {
  products: Product[];
  entries: StockEntry[];
  customers?: any[];
  suppliers?: any[];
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
    "#1F543D", // Forest
    "#9A6B16", // Ochre
    "#2E6B8A", // Maritime Blue
    "#5C7A6B", // Sage
    "#8C4A32", // Sienna
    "#475569", // Slate
    "#3B7A57", // Pine
    "#7C6238", // Bronze
    "#3D5A73", // Steel
    "#6B7F6E"  // Moss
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
      {/* Period Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-card border border-border px-3 py-2 rounded-lg">
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1 sm:overflow-x-auto py-0.5 w-full">
          <span className="text-xs font-medium text-muted-foreground mr-1.5 flex items-center gap-1.5 shrink-0">
            <Calendar size={13} className="text-muted-foreground" aria-hidden="true" /> Period
          </span>
          {[
            { id: "today", label: "Today", hint: "Day's activity (Opening Stock = Yesterday's Closing Stock)" },
            { id: "one_week", label: "7 Days", hint: "Past 7 days (Opening Stock = Closing of day before week)" },
            { id: "this_month", label: "This Month", hint: "Current month (Opening Stock = Closing of last month)" },
            { id: "last_30", label: "Last 30 Days", hint: "Past 30 days (Opening Stock = Closing 31 days ago)" },
            { id: "all_time", label: "All Time", hint: "All transactions history" },
          ].map((tab) => {
            const isActive = selectedPeriod === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setSelectedPeriod(tab.id as DashboardPeriod);
                  localStorage.setItem("dashboard_selected_period", tab.id);
                  toast.success(`Period set to ${tab.label}`);
                }}
                title={tab.hint}
                className={`px-2.5 min-h-[32px] py-1 rounded-md text-xs font-medium transition-colors flex items-center shrink-0 cursor-pointer ${
                  isActive
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
          <span className="ml-auto hidden md:inline text-xs text-muted-foreground truncate pl-2">
            {activeCompany.name}
          </span>
        </div>
      </div>

      {/* Executive Overview Layout */}
      <div className="min-h-0 lg:h-[calc(100dvh-8.8rem)] flex flex-col lg:overflow-hidden space-y-3 text-foreground">
        {/* 5-Metric Financial Summary Strip */}
        {(() => {
          const profitMarginPct = revenue > 0 ? (profit / revenue) * 100 : 0;
          const profitMarginStr = `${profitMarginPct >= 0 ? "+" : ""}${profitMarginPct.toFixed(1)}% margin`;
          const cashShareStr = revenue > 0 ? `${Math.round((cashSales / revenue) * 100)}% of gross sales` : "Settled receipts";
          const creditShareStr = revenue > 0 ? `${Math.round((creditSales / revenue) * 100)}% receivable` : "Accounts receivable";
          const isLoss = profit < 0;
          return (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 shrink-0">
              {/* 1. Cash Sales — Calm Mineral Sage */}
              <button
                type="button"
                onClick={() => setPage?.("sales-billing")}
                className="bg-[#EEF6F2] dark:bg-[#14261E] border border-[#C4DFD2] dark:border-[#244737] hover:border-[#8EC2AA] dark:hover:border-[#397057] p-3.5 rounded-lg text-left flex flex-col justify-between gap-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-xs font-semibold text-[#1F543D] dark:text-[#78CCA4]">Cash Sales</span>
                  <Coins size={15} className="text-[#1F543D] dark:text-[#78CCA4] shrink-0" aria-hidden="true" />
                </div>
                <span className="text-lg sm:text-[19px] font-semibold font-mono tabular-nums tracking-tight text-[#123325] dark:text-[#EAF5EF] truncate w-full">
                  {fmt(cashSales)}
                </span>
                <span className="text-[11px] font-medium text-[#375C4B] dark:text-[#96BEA9] truncate w-full">{cashShareStr}</span>
              </button>

              {/* 2. Credit Sales — Warm Institutional Ochre */}
              <button
                type="button"
                onClick={() => setPage?.("reports-receivable")}
                className="bg-amber-500/[0.08] dark:bg-[#241D12] border border-[#E6D1AA] dark:border-[#4A391E] hover:border-[#CFA86A] dark:hover:border-[#6E542B] p-3.5 rounded-lg text-left flex flex-col justify-between gap-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-xs font-semibold text-[#8A5010] dark:text-[#E5B35C]">Credit Sales</span>
                  <TrendingUp size={15} className="text-[#8A5010] dark:text-[#E5B35C] shrink-0" aria-hidden="true" />
                </div>
                <span className="text-lg sm:text-[19px] font-semibold font-mono tabular-nums tracking-tight text-[#452706] dark:text-[#FAF1E1] truncate w-full">
                  {fmt(creditSales)}
                </span>
                <span className="text-[11px] font-medium text-[#734A19] dark:text-[#C7A876] truncate w-full">{creditShareStr}</span>
              </button>

              {/* 3. Total Sales — Maritime Slate Blue */}
              <button
                type="button"
                onClick={() => setPage?.("reports-pl")}
                className="bg-[#EEF4FA] dark:bg-[#13202D] border border-[#C2D6E8] dark:border-[#243E57] hover:border-[#8AB0D4] dark:hover:border-[#3A6288] p-3.5 rounded-lg text-left flex flex-col justify-between gap-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-xs font-semibold text-[#1D4E78] dark:text-[#7CB6E6]">Total Sales</span>
                  <ArrowUpRight size={15} className="text-[#1D4E78] dark:text-[#7CB6E6] shrink-0" aria-hidden="true" />
                </div>
                <span className="text-lg sm:text-[19px] font-semibold font-mono tabular-nums tracking-tight text-[#102B43] dark:text-[#EAF3FB] truncate w-full">
                  {fmt(revenue)}
                </span>
                <span className="text-[11px] font-medium text-[#3A5B78] dark:text-[#93B3CE] truncate w-full">{periodDates.label}</span>
              </button>

              {/* 4. Cost of Consumption — Muted Ledger Crimson-Clay */}
              <button
                type="button"
                onClick={() => setPage?.("purchase-billing")}
                title={`Opening: ${fmt(openingStockValuation)} | Purchases: ${fmt(cost)} | Closing: ${fmt(closingStockValuation)}`}
                className="bg-rose-500/[0.07] dark:bg-[#281615] border border-[#E8C6C3] dark:border-[#4F2A28] hover:border-[#D49792] dark:hover:border-[#753E3B] p-3.5 rounded-lg text-left flex flex-col justify-between gap-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-xs font-semibold text-[#962E24] dark:text-[#EE9188] truncate">Cost of Consumption</span>
                  <ArrowDownLeft size={15} className="text-[#962E24] dark:text-[#EE9188] shrink-0" aria-hidden="true" />
                </div>
                <span className="text-lg sm:text-[19px] font-semibold font-mono tabular-nums tracking-tight text-[#4A1611] dark:text-[#FCECEB] truncate w-full">
                  {fmt(consumption)}
                </span>
                <span className="text-[11px] font-medium text-[#7A3B34] dark:text-[#C9948E] truncate w-full">Purchases: {fmt(cost)}</span>
              </button>

              {/* 5. Net Profit — Authoritative Deep Forest Anchor (or Deep Crimson on Loss) */}
              <button
                type="button"
                onClick={() => setPage?.("reports-pl")}
                className={`p-3.5 rounded-lg text-left flex flex-col justify-between gap-1.5 cursor-pointer transition-colors border ${
                  isLoss
                    ? "bg-[#9E2A22] dark:bg-[#6E1F1A] border-[#7F2019] dark:border-[#9A332B] hover:bg-[#8C241D]"
                    : "bg-[#1F543D] dark:bg-[#1B4A35] border-[#163F2D] dark:border-[#2E7555] hover:bg-[#1A4834]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-xs font-semibold text-white/85">Net Profit</span>
                  <PieChartIcon size={15} className="text-white/85 shrink-0" aria-hidden="true" />
                </div>
                <span className="text-lg sm:text-[19px] font-semibold font-mono tabular-nums tracking-tight text-white truncate w-full">
                  {fmt(profit)}
                </span>
                <span
                  className={`text-[11px] tabular-nums truncate w-full font-medium ${
                    isLoss ? "text-[#FFD2CE]" : "text-[#B8EAD0]"
                  }`}
                >
                  {profitMarginStr}
                </span>
              </button>
            </div>
          );
        })()}

        {/* Charts & Logistics Panels */}
        <div className="flex flex-col gap-3 flex-1 min-h-0">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 shrink-0">
            {/* Stock by Category */}
            <div className="lg:col-span-4 bg-card border border-border rounded-lg p-3.5 flex flex-col h-56 min-h-0">
              <div className="flex items-center justify-between mb-2 shrink-0 border-b border-border pb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <PieChartIcon className="text-muted-foreground shrink-0" size={15} />
                  <h3 className="text-[13px] font-semibold text-foreground truncate">
                    Stock by Category
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedChart("category")}
                  title="Expand Stock by Category chart"
                  aria-label="Expand Stock by Category chart"
                  className="p-1 rounded border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                  <Maximize2 size={12} />
                </button>
              </div>

              <div className="w-full flex-1 min-h-0">
                {categoryData.length === 0 ? (
                  <div className="w-full h-full flex flex-col items-center justify-center text-center px-3">
                    <p className="text-xs font-medium text-muted-foreground">No active stock categories</p>
                    <p className="text-[11px] text-muted-foreground/75 mt-0.5">Record a purchase bill or opening stock entry to populate category ratios.</p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart margin={{ top: 2, bottom: 2, left: 2, right: 2 }}>
                      <Pie
                        data={categoryData}
                        cx="50%"
                        cy="38%"
                        innerRadius={26}
                        outerRadius={46}
                        paddingAngle={1}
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
                        iconSize={7}
                        wrapperStyle={{ paddingTop: "4px", fontSize: "10px", maxHeight: "52px", overflowY: "auto" }}
                        formatter={(val) => <span className="text-[10px] text-muted-foreground font-medium">{val}</span>}
                      />
                      <Tooltip
                        contentStyle={{ backgroundColor: "var(--card)", fontFamily: "var(--font-ui)", fontSize: 11, borderRadius: 6, border: "1px solid var(--border)", color: "var(--foreground)" }}
                        formatter={(val: any, name: any, item: any) => [
                          item?.payload?.realStock !== undefined
                            ? `${item.payload.realStock.toLocaleString()} units`
                            : `${val} units`,
                          name
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Godown Stock Movements */}
            <div className="lg:col-span-8 bg-card border border-border rounded-lg p-3.5 flex flex-col h-56 min-h-0">
              <div className="flex items-center justify-between mb-2 shrink-0 border-b border-border pb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Layers className="text-muted-foreground shrink-0" size={15} />
                  <h3 className="text-[13px] font-semibold text-foreground truncate">
                    Godown Stock Movements (Inbound vs Outbound)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedChart("godown")}
                  title="Expand Godown Stock Movements chart"
                  aria-label="Expand Godown Stock Movements chart"
                  className="p-1 rounded border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                  <Maximize2 size={12} />
                </button>
              </div>

              <div className="w-full flex-1 min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={godownData} barGap={4} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.6} />
                    <XAxis dataKey="godown" tick={{ fontSize: 10, fill: "currentColor" }} />
                    <YAxis tick={{ fontSize: 10, fill: "currentColor" }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--card)",
                        fontFamily: "var(--font-ui)",
                        fontSize: 11,
                        borderRadius: 6,
                        border: "1px solid var(--border)",
                        color: "var(--foreground)"
                      }}
                    />
                    <Bar dataKey="in" name="Inbound (Qty)" fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="out" name="Outbound (Qty)" fill="var(--chart-2)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Upcoming Shipments & Logistics */}
          <div className="bg-card border border-border rounded-lg p-3.5 flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 shrink-0 border-b border-border pb-2">
              <div className="flex items-center gap-2">
                <Truck className="text-muted-foreground" size={16} />
                <h3 className="text-[13px] font-semibold text-foreground">
                  Upcoming Shipments &amp; Logistics
                </h3>
              </div>
              {setPage && (
                <button
                  type="button"
                  onClick={() => setPage("logistics")}
                  className="px-2.5 py-1 rounded-md text-xs font-medium bg-card hover:bg-secondary text-foreground border border-border flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Truck size={13} /> Open Logistics
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto pr-1">
              <LogisticsVisualizer products={products} entries={entries} setPage={setPage} />
            </div>
          </div>
        </div>
      </div>

      {/* Expanded Chart Modal */}
      {expandedChart && (
        <div
          className="fixed inset-0 z-[110] bg-black/55 flex items-center justify-center p-4 sm:p-6"
          onClick={() => setExpandedChart(null)}
        >
          <div
            className="bg-card border border-border rounded-lg shadow-xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-border shrink-0">
              <div className="flex items-center gap-2.5">
                {expandedChart === "category" ? (
                  <>
                    <PieChartIcon className="text-muted-foreground" size={18} />
                    <div>
                      <h2 className="text-sm font-semibold text-foreground">
                        Stock by Category
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {activeCompany.name} — Inventory distribution by category
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <Layers className="text-muted-foreground" size={18} />
                    <div>
                      <h2 className="text-sm font-semibold text-foreground">
                        Godown Stock Movements
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {activeCompany.name} — Inbound vs outbound quantity across godowns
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
                className="p-1.5 rounded-md border border-border hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 flex-1 overflow-y-auto">
              {expandedChart === "category" ? (
                categoryData.length === 0 ? (
                  <div className="h-[420px] flex flex-col items-center justify-center text-center">
                    <p className="text-sm font-medium text-muted-foreground">No active stock categories</p>
                    <p className="text-xs text-muted-foreground/75 mt-1">
                      Categories will appear once stock is inwarded.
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
                            iconSize={10}
                            wrapperStyle={{ paddingTop: "12px", fontSize: "12px" }}
                            formatter={(val) => <span className="text-xs text-foreground font-medium">{val}</span>}
                          />
                          <Tooltip
                            contentStyle={{ backgroundColor: "var(--card)", fontFamily: "var(--font-ui)", fontSize: 12, borderRadius: 6, border: "1px solid var(--border)", color: "var(--foreground)" }}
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
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 pt-3 border-t border-border">
                      {(() => {
                        const totalUnits = categoryData.reduce((s, c) => s + (c.realStock || 0), 0) || 1;
                        return categoryData.map((c, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-secondary/50 border border-border">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                              <span className="text-xs font-medium text-foreground truncate">{c.name}</span>
                            </div>
                            <span className="text-xs tabular-nums text-muted-foreground shrink-0">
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
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.6} />
                        <XAxis dataKey="godown" tick={{ fontSize: 12, fill: "currentColor" }} />
                        <YAxis tick={{ fontSize: 12, fill: "currentColor" }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "var(--card)",
                            fontFamily: "var(--font-ui)",
                            fontSize: 12,
                            borderRadius: 6,
                            border: "1px solid var(--border)",
                            color: "var(--foreground)"
                          }}
                        />
                        <Legend
                          verticalAlign="top"
                          align="right"
                          wrapperStyle={{ paddingBottom: "12px", fontSize: "12px" }}
                        />
                        <Bar dataKey="in" name="Inbound (Qty)" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={52} />
                        <Bar dataKey="out" name="Outbound (Qty)" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={52} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 pt-3 border-t border-border">
                    {godownData.map((g, idx) => (
                      <div key={idx} className="px-3 py-2 rounded-md bg-secondary/50 border border-border">
                        <div className="text-xs font-medium text-foreground truncate">{g.godown}</div>
                        <div className="flex items-center justify-between text-xs tabular-nums mt-1">
                          <span className="text-primary">In: {Number(g.in || 0).toLocaleString()}</span>
                          <span className="text-amber-700 dark:text-amber-400">Out: {Number(g.out || 0).toLocaleString()}</span>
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
