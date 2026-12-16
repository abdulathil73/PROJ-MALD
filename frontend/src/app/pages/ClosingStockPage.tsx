import { useState, useMemo, useEffect } from "react";
import {
  Calendar, Lock, CircleCheck, History, Boxes, RefreshCw, Warehouse, AlertTriangle, ChevronDown, ChevronUp
} from "lucide-react";
import { toast } from "sonner";
import type { Product, StockEntry } from "../types";
import {
  isFinancialEntry,
  fmt,
  formatDateTimeDDMMYYYY,
  getAvailableMasterCategories,
  getCompanyGodowns,
  getGodownDisplayName,
  getPreconfiguredCompanyGodowns,
} from "../utils/appUtils";
import { DDMMYYYYDateInput } from "../components/SharedWidgets";
import {
  collectAllPhysicalStockGodowns,
  computeGodownOverviewMetrics,
  formatGodownOptionLabel,
  formatISOToDDMMYYYY,
  getExpiryBadgeStatus,
  getProductGodownBreakdown,
  getProductPackXMultiplier,
  getProductStockForGodown,
  normalizePhysicalGodownCode,
  resolveClosingSavedExpiries,
  resolvePhysicalClosingQuantities,
  resolveProductExpiryInfo,
  type PhysicalClosingQtyOverride,
  type PhysicalGodownInfo,
} from "../utils/physicalStockUtils";

// ─── Daily Closing / Physical Stock Reconciliation & Opening Balance Ledger ───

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
  enteredPhysicalQty?: number;
  unitQty?: number | null;
  packMultiplier?: number | null;
  packSpec?: string | null;
  consumption: number;
  consumptionVal: number;
  variance: number;
  pricePerUnit: number;
  expiryDate?: string;
  batchExpiries?: string[];
  godownBreakdown?: Record<string, number>;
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
  const getTodayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const [selectedDate, setSelectedDate] = useState<string>(getTodayStr());
  const [selectedGodown, setSelectedGodown] = useState<string>("all");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [expiryFilter, setExpiryFilter] = useState<"all" | "expired" | "soon" | "with_expiry" | "no_expiry">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"reconciliation" | "history">("reconciliation");
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  const [closingRecords, setClosingRecords] = useState<DailyClosingStockRecord[]>([]);
  const [serverGodowns, setServerGodowns] = useState<Array<{ id?: string; code?: string; name?: string; location?: string }>>([]);
  const [godownsTick, setGodownsTick] = useState(0);

  // Listen to godown master updates across tabs/pages
  useEffect(() => {
    const handleUpdate = () => setGodownsTick((prev) => prev + 1);
    window.addEventListener("godowns_updated", handleUpdate);
    window.addEventListener("storage", handleUpdate);
    return () => {
      window.removeEventListener("godowns_updated", handleUpdate);
      window.removeEventListener("storage", handleUpdate);
    };
  }, []);

  // Load ALL godowns from PostgreSQL (/api/master/godowns) for active company (or all companies)
  useEffect(() => {
    let cancelled = false;
    const loadGodowns = async () => {
      if (!activeCompanyId || activeCompanyId === "all") {
        const companyIds = ["city_sales", "fb_evening", "fb_fihara", "annlee"];
        const allRows: Array<{ id?: string; code?: string; name?: string; location?: string }> = [];
        await Promise.all(
          companyIds.map(async (cId) => {
            const r = await fetch("/api/master/godowns", { headers: { "X-Company-Id": cId } }).catch(() => null);
            if (r && r.ok) {
              const rows = await r.json().catch(() => []);
              if (Array.isArray(rows)) allRows.push(...rows);
            }
          })
        );
        if (!cancelled) setServerGodowns(allRows);
        return;
      }
      try {
        const res = await fetch("/api/master/godowns", { headers: { "X-Company-Id": activeCompanyId } });
        if (!cancelled && res.ok) {
          const rows = await res.json().catch(() => []);
          if (Array.isArray(rows)) {
            setServerGodowns(rows);
            if (rows.length > 0) {
              const serverCodes = rows.map((g: any) => String(g.code || "").trim().toUpperCase()).filter(Boolean);
              const mergedCodes = Array.from(
                new Set([...serverCodes, ...getPreconfiguredCompanyGodowns(activeCompanyId).map((c) => c.toUpperCase())])
              );
              localStorage.setItem(`company_${activeCompanyId}_master_godowns`, JSON.stringify(rows));
              if (mergedCodes.length > 0) {
                localStorage.setItem(`company_${activeCompanyId}_godowns_list`, JSON.stringify(mergedCodes));
              }
            }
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

  // Load saved closing stock logs from PostgreSQL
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
            localStorage.setItem(`company_${activeCompanyId}_daily_closing_stocks`, JSON.stringify(rows));
            localStorage.setItem("daily_closing_stocks", JSON.stringify(rows));
            return;
          }
        }
      } catch {}
    };
    void loadClosing();
    return () => {
      cancelled = true;
    };
  }, [activeCompanyId]);

  // Authoritative list of ALL godowns for the active company (or combined companies)
  const allGodowns: PhysicalGodownInfo[] = useMemo(() => {
    const companyCodes = getCompanyGodowns(activeCompanyId);
    const defaultCodes = getPreconfiguredCompanyGodowns(activeCompanyId);
    return collectAllPhysicalStockGodowns({
      serverGodowns,
      companyGodownCodes: companyCodes,
      defaultGodownCodes: defaultCodes,
      products,
      entries,
      closingRecords,
      resolveDisplayName: (code) => getGodownDisplayName(activeCompanyId === "all" ? undefined : activeCompanyId, code),
    });
  }, [serverGodowns, activeCompanyId, products, entries, closingRecords, godownsTick]);

  // Reset selected godown to "all" if switching company removes that godown code
  useEffect(() => {
    if (
      selectedGodown !== "all" &&
      allGodowns.length > 0 &&
      !allGodowns.some((g) => g.code === normalizePhysicalGodownCode(selectedGodown))
    ) {
      setSelectedGodown("all");
    }
  }, [allGodowns, selectedGodown]);

  const godownOverviewMetrics = useMemo(
    () => computeGodownOverviewMetrics(products, allGodowns),
    [products, allGodowns]
  );

  const totalAllGodownsQty = useMemo(
    () => (products || []).reduce((sum, p) => sum + getProductStockForGodown(p, "all"), 0),
    [products]
  );
  const totalAllGodownsVal = useMemo(
    () => (products || []).reduce((sum, p) => sum + getProductStockForGodown(p, "all") * (Number(p?.buyPrice) || 0), 0),
    [products]
  );

  const getPreviousDateStr = (dateStr: string) => {
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return dateStr;
    d.setDate(d.getDate() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const getGodownLabel = (godownCode: string): string => {
    if (!godownCode || godownCode === "all") return "All godowns";
    const norm = normalizePhysicalGodownCode(godownCode);
    const hit = allGodowns.find((g) => g.code === norm);
    if (!hit) return `Godown ${norm}`;
    return formatGodownOptionLabel(hit);
  };

  const matchesRecordGodown = (recordGodownId: string | undefined, targetGodown: string): boolean => {
    const rNorm = !recordGodownId || recordGodownId === "all" ? "all" : normalizePhysicalGodownCode(recordGodownId);
    const tNorm = !targetGodown || targetGodown === "all" ? "all" : normalizePhysicalGodownCode(targetGodown);
    return rNorm === tNorm;
  };

  const getTodayTransactions = (productId: string, godownId: string, dateStr: string) => {
    let stockIn = 0;
    let stockOut = 0;
    const targetNorm = godownId === "all" ? "" : normalizePhysicalGodownCode(godownId);

    (entries || []).forEach((entry) => {
      if (!entry || !isFinancialEntry(entry)) return;
      const entryDate = entry.date ? entry.date.split("T")[0] : "";
      if (entryDate !== dateStr) return;

      const itemsList =
        entry.items && entry.items.length > 0
          ? entry.items
          : [
              {
                productId: entry.productId,
                quantity: entry.quantity || 0,
                godown: entry.godown,
              },
            ];

      itemsList.forEach((item: any) => {
        if (item.productId !== productId) return;
        if (targetNorm) {
          const itemGodownNorm = normalizePhysicalGodownCode(item.godown || entry.godown);
          if (itemGodownNorm && itemGodownNorm !== targetNorm) return;
        }

        const qty = Number(item.quantity) || 0;
        if (entry.type === "in") {
          stockIn += qty;
        } else if (entry.type === "out") {
          stockOut += qty;
        }
      });
    });

    return { stockIn, stockOut };
  };

  const getOpeningStockForDate = (productId: string, godownId: string, targetDateStr: string): number => {
    const prevDateStr = getPreviousDateStr(targetDateStr);

    // 1. Direct match for yesterday's recorded closing snapshot (T - 1)
    const prevRecord = closingRecords.find(
      (r) =>
        r &&
        r.date === prevDateStr &&
        (r.companyId === activeCompanyId || r.companyId === "all" || !r.companyId) &&
        matchesRecordGodown(r.godownId, godownId)
    );

    if (prevRecord && Array.isArray(prevRecord.items)) {
      const prevItem = prevRecord.items.find((i) => i.productId === productId);
      if (prevItem && typeof prevItem.physicalClosing === "number") {
        return prevItem.physicalClosing;
      }
      if (prevItem && typeof prevItem.expectedClosing === "number") {
        return prevItem.expectedClosing;
      }
    }

    // 2. Accounting Derivation from Live Stock
    const prod = products.find((p) => p && p.id === productId);
    if (!prod) return 0;
    const currentStock = getProductStockForGodown(prod, godownId);

    const { stockIn, stockOut } = getTodayTransactions(productId, godownId, targetDateStr);
    return Math.max(0, currentStock - stockIn + stockOut);
  };

  // Inputs scoped by (companyId, date, godown, productId) so switching godown/date never leaks values
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, PhysicalClosingQtyOverride>>({});
  const [editingCell, setEditingCell] = useState<{ key: string; field: "physical" | "unit"; raw: string } | null>(null);
  const [expiryInputs, setExpiryInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    setEditingCell(null);
  }, [activeCompanyId, selectedDate, selectedGodown]);

  const makeInputKey = (productId: string) => `${activeCompanyId}::${selectedDate}::${selectedGodown}::${productId}`;

  const reconciliationItems = useMemo(() => {
    const prevDateStr = getPreviousDateStr(selectedDate);

    const existingRecord = closingRecords.find(
      (r) =>
        r &&
        r.date === selectedDate &&
        (r.companyId === activeCompanyId || r.companyId === "all" || !r.companyId) &&
        matchesRecordGodown(r.godownId, selectedGodown)
    );

    const prevRecord = closingRecords.find(
      (r) =>
        r &&
        r.date === prevDateStr &&
        (r.companyId === activeCompanyId || r.companyId === "all" || !r.companyId) &&
        matchesRecordGodown(r.godownId, selectedGodown)
    );

    return (products || []).map((prod) => {
      const pId = prod.id;
      const inputKey = `${activeCompanyId}::${selectedDate}::${selectedGodown}::${pId}`;
      const opening = getOpeningStockForDate(pId, selectedGodown, selectedDate);
      const { stockIn, stockOut } = getTodayTransactions(pId, selectedGodown, selectedDate);
      const expected = opening + stockIn - stockOut;

      const savedItem = existingRecord?.items?.find((i) => i.productId === pId);
      const prevItem = prevRecord?.items?.find((i) => i.productId === pId);

      const packInfo = getProductPackXMultiplier(prod);
      const resolvedQty = resolvePhysicalClosingQuantities({
        expectedClosing: expected,
        packInfo,
        override: qtyOverrides[inputKey],
        savedItem,
      });
      const physical = resolvedQty.effectivePhysicalClosing;

      const savedExpiryLookup = resolveClosingSavedExpiries({
        closingRecords,
        productId: pId,
        selectedDate,
        selectedGodown,
        activeCompanyId,
      });

      const hasManualExpiry = Object.prototype.hasOwnProperty.call(expiryInputs, inputKey);
      const expiryInfo = resolveProductExpiryInfo({
        productId: pId,
        selectedGodown,
        entries,
        manualExpiryDate: expiryInputs[inputKey],
        hasManualOverride: hasManualExpiry,
        savedExpiryDate: savedExpiryLookup.savedExpiryDate || savedItem?.expiryDate,
        prevSavedExpiryDate: savedExpiryLookup.prevSavedExpiryDate || prevItem?.expiryDate,
        extraBatchExpiries: savedExpiryLookup.savedCrossGodownExpiries,
      });

      const godownBreakdownList = getProductGodownBreakdown(prod, allGodowns);
      const godownBreakdown: Record<string, number> = {};
      godownBreakdownList.forEach((g) => {
        godownBreakdown[g.code] = g.qty;
      });

      // OPENING STOCK + TOTAL PURCHASES - CLOSING STOCK = CONSUMPTION
      const consumption = Math.max(0, opening + stockIn - physical);
      const pricePerUnit = Number(prod.buyPrice) || 0;
      const consumptionVal = consumption * pricePerUnit;
      const variance = physical - expected;
      const expiryStatus = getExpiryBadgeStatus(expiryInfo.expiryDate, selectedDate);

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
        enteredPhysicalQty: resolvedQty.enteredPhysicalQty,
        unitQty: resolvedQty.unitQty,
        isUnitQtyActive: resolvedQty.isUnitQtyActive,
        packMultiplier: resolvedQty.packMultiplier,
        packSpec: resolvedQty.packSpec,
        consumption,
        consumptionVal,
        variance,
        pricePerUnit,
        expiryDate: expiryInfo.expiryDate,
        batchExpiries: expiryInfo.batchExpiries,
        expiryStatus,
        godownBreakdown,
        godownBreakdownList,
      };
    });
  }, [
    products,
    entries,
    selectedDate,
    selectedGodown,
    closingRecords,
    qtyOverrides,
    expiryInputs,
    activeCompanyId,
    allGodowns,
  ]);

  // Categories are compared and shown in CAPS, so "Spices", "SPICES" and " spices " are the same category.
  const catKey = (c: string | undefined) => String(c || "").trim().toUpperCase();

  const filteredItems = useMemo(() => {
    return reconciliationItems
      .filter((item) => {
        const matchCat = selectedCategory === "all" || catKey(item.category) === selectedCategory;
        const matchSearch =
          !searchQuery || item.productName.toLowerCase().includes(searchQuery.toLowerCase());
        const matchExpiry =
          expiryFilter === "all"
            ? true
            : expiryFilter === "expired"
            ? item.expiryStatus.status === "expired"
            : expiryFilter === "soon"
            ? item.expiryStatus.status === "soon" || item.expiryStatus.status === "expired"
            : expiryFilter === "with_expiry"
            ? Boolean(item.expiryDate)
            : !item.expiryDate;
        return matchCat && matchSearch && matchExpiry;
      })
      // Product items in alphabetical order (A→Z, numbers in natural order, case ignored).
      .sort((a, b) =>
        String(a.productName || "").localeCompare(String(b.productName || ""), undefined, {
          numeric: true,
          sensitivity: "base",
        })
      );
  }, [reconciliationItems, selectedCategory, searchQuery, expiryFilter]);

  const summaryMetrics = useMemo(() => {
    const totalProds = filteredItems.length;
    const totalOpeningQty = filteredItems.reduce((acc, i) => acc + (i.openingStock || 0), 0);
    const totalOpeningVal = filteredItems.reduce((acc, i) => acc + (i.openingStock || 0) * i.pricePerUnit, 0);
    const totalInQty = filteredItems.reduce((acc, i) => acc + (i.stockIn || 0), 0);
    const totalInVal = filteredItems.reduce((acc, i) => acc + (i.stockIn || 0) * i.pricePerUnit, 0);
    const totalOutQty = filteredItems.reduce((acc, i) => acc + (i.stockOut || 0), 0);
    const totalExpectedQty = filteredItems.reduce((acc, i) => acc + (i.expectedClosing || 0), 0);
    const totalPhysicalQty = filteredItems.reduce((acc, i) => acc + (i.physicalClosing || 0), 0);
    const totalEnteredPhysicalQty = filteredItems.reduce((acc, i) => acc + (i.enteredPhysicalQty || 0), 0);
    const totalUnitQty = filteredItems.reduce((acc, i) => acc + (i.isUnitQtyActive ? i.unitQty || 0 : 0), 0);
    const unitQtyActiveCount = filteredItems.filter((i) => i.isUnitQtyActive).length;
    const totalExpectedVal = filteredItems.reduce((acc, i) => acc + i.expectedClosing * i.pricePerUnit, 0);
    const totalPhysicalVal = filteredItems.reduce((acc, i) => acc + i.physicalClosing * i.pricePerUnit, 0);
    const totalConsumptionQty = filteredItems.reduce((acc, i) => acc + (i.consumption || 0), 0);
    const totalConsumptionVal = filteredItems.reduce((acc, i) => acc + (i.consumptionVal || 0), 0);
    const netVarianceVal = totalPhysicalVal - totalExpectedVal;
    const totalDiscrepantCount = filteredItems.filter((i) => Math.abs(i.variance) > 0.001).length;
    const expiredCount = filteredItems.filter((i) => i.expiryStatus.status === "expired").length;
    const expiringSoonCount = filteredItems.filter((i) => i.expiryStatus.status === "soon").length;

    return {
      totalProds,
      totalOpeningQty,
      totalOpeningVal,
      totalInQty,
      totalInVal,
      totalOutQty,
      totalExpectedQty,
      totalPhysicalQty,
      totalEnteredPhysicalQty,
      totalUnitQty,
      unitQtyActiveCount,
      totalExpectedVal,
      totalPhysicalVal,
      totalConsumptionQty,
      totalConsumptionVal,
      netVarianceVal,
      totalDiscrepantCount,
      expiredCount,
      expiringSoonCount,
    };
  }, [filteredItems]);

  const handleAutoFillExpected = () => {
    if (activeCompanyId === "all") {
      toast.warning("All Companies view is read-only. Switch to a specific company branch to auto-fill or reconcile stock.");
      return;
    }
    const newOverrides: Record<string, PhysicalClosingQtyOverride> = {};
    filteredItems.forEach((item) => {
      newOverrides[makeInputKey(item.productId)] = item.isUnitQtyActive
        ? { source: "unit", value: item.expectedClosing }
        : { source: "physical", value: item.expectedClosing };
    });
    setEditingCell(null);
    setQtyOverrides((prev) => ({ ...prev, ...newOverrides }));
    toast.success("Filled physical closing stock to match calculated expected stock.");
  };

  const handlePostClosingStock = async () => {
    if (activeCompanyId === "all") {
      toast.warning("All Companies view is read-only. Switch to a specific company branch to post closing stock.");
      return;
    }
    const recordId = `closing-${selectedDate}-${selectedGodown}-${Date.now()}`;
    const normalizedSelectedGodown =
      selectedGodown && selectedGodown !== "all" ? normalizePhysicalGodownCode(selectedGodown) : "";
    const itemsToSave: DailyClosingStockItem[] = reconciliationItems.map((item) => {
      const updatedBreakdown = { ...item.godownBreakdown };
      if (normalizedSelectedGodown) {
        updatedBreakdown[normalizedSelectedGodown] = item.physicalClosing;
      }
      return {
        productId: item.productId,
        productName: item.productName,
        category: item.category,
        unit: item.unit,
        openingStock: item.openingStock,
        stockIn: item.stockIn,
        stockOut: item.stockOut,
        expectedClosing: item.expectedClosing,
        physicalClosing: item.physicalClosing,
        enteredPhysicalQty: item.enteredPhysicalQty,
        unitQty: item.isUnitQtyActive ? item.unitQty : undefined,
        packMultiplier: item.packMultiplier ?? undefined,
        packSpec: item.packSpec ?? undefined,
        consumption: item.consumption,
        consumptionVal: item.consumptionVal,
        variance: item.variance,
        pricePerUnit: item.pricePerUnit,
        expiryDate: item.expiryDate || undefined,
        batchExpiries: item.batchExpiries.length > 0 ? item.batchExpiries : undefined,
        godownBreakdown: updatedBreakdown,
      };
    });

    const newRecord: DailyClosingStockRecord = {
      id: recordId,
      date: selectedDate,
      companyId: activeCompanyId,
      godownId: selectedGodown,
      items: itemsToSave,
      postedAt: new Date().toISOString(),
      postedBy: "Merchant Admin",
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
      const updatedRecords = [
        saved,
        ...closingRecords.filter(
          (r) => !(r.date === selectedDate && matchesRecordGodown(r.godownId, selectedGodown))
        ),
      ];
      setClosingRecords(updatedRecords);
      localStorage.setItem(`company_${activeCompanyId}_daily_closing_stocks`, JSON.stringify(updatedRecords));
      localStorage.setItem("daily_closing_stocks", JSON.stringify(updatedRecords));
    } catch (err: any) {
      toast.error(`Failed to save closing stock: ${err?.message || "Network error"}`);
      return;
    }

    const nextDate = new Date(`${selectedDate}T00:00:00`);
    nextDate.setDate(nextDate.getDate() + 1);
    const nextDateStr = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, "0")}-${String(nextDate.getDate()).padStart(2, "0")}`;

    toast.success(
      `Closing stock (with expiry dates & ${getGodownLabel(selectedGodown)}) saved for ${formatISOToDDMMYYYY(selectedDate) || selectedDate}. Opening stock for ${formatISOToDDMMYYYY(nextDateStr) || nextDateStr} is now locked.`
    );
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
              <Boxes className="text-primary" size={18} /> Physical Stock & Daily Closing Ledger
            </h1>
            <span className="px-2 py-0.5 bg-secondary text-muted-foreground text-[11px] font-medium rounded border border-border">
              {allGodowns.length} Godowns
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Track physical counts, expiry dates, and stock across all godowns. Formula:{" "}
            <strong className="text-foreground font-medium">Opening + Purchases - Closing = Consumption</strong>.
          </p>
        </div>

        <div className="bg-secondary p-1 rounded-md border border-border flex items-center gap-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveTab("reconciliation")}
            className={`px-3 py-1.5 rounded transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === "reconciliation" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Boxes size={14} /> Physical Stock
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`px-3 py-1.5 rounded transition-colors flex items-center gap-1.5 tabular-nums cursor-pointer ${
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
              <span className="text-xl font-semibold tabular-nums tracking-[-0.02em] text-foreground block">
                {summaryMetrics.totalProds} items
              </span>
              <span className="text-xs text-muted-foreground tabular-nums block">
                Date: {formatISOToDDMMYYYY(selectedDate) || selectedDate}
              </span>
            </div>

            <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">Opening balance</span>
                <span className="px-1.5 py-0.2 rounded text-[11px] bg-secondary text-muted-foreground border border-border font-medium">
                  T-1
                </span>
              </div>
              <span className="text-xl font-semibold tabular-nums tracking-[-0.02em] text-foreground block">
                {fmt(summaryMetrics.totalOpeningVal)}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums block">
                {summaryMetrics.totalOpeningQty.toLocaleString()} units carried
              </span>
            </div>

            <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Physical closing value</span>
              <span className="text-xl font-semibold tabular-nums tracking-[-0.02em] text-primary block">
                {fmt(summaryMetrics.totalPhysicalVal)}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums block">
                {summaryMetrics.totalPhysicalQty.toLocaleString()} units counted
              </span>
            </div>

            <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">Stock consumption</span>
                <span className="px-1.5 py-0.2 rounded text-[11px] bg-secondary text-muted-foreground border border-border font-medium">
                  COGS
                </span>
              </div>
              <span className="text-xl font-semibold tabular-nums tracking-[-0.02em] text-foreground block">
                {fmt(summaryMetrics.totalConsumptionVal)}
              </span>
              <span
                className="text-xs text-muted-foreground tabular-nums block truncate"
                title="Formula: Opening + Total Purchases - Closing Stock = Consumption"
              >
                {summaryMetrics.totalConsumptionQty.toLocaleString()} units consumed
              </span>
            </div>

            <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Discrepancies & Expiry</span>
              <span
                className={`text-xl font-semibold tabular-nums tracking-[-0.02em] block ${
                  summaryMetrics.totalDiscrepantCount > 0 || summaryMetrics.expiredCount > 0
                    ? "text-amber-700 dark:text-amber-400"
                    : "text-primary"
                }`}
              >
                {summaryMetrics.totalDiscrepantCount} variances
              </span>
              <span className="text-xs text-muted-foreground tabular-nums block">
                {summaryMetrics.expiredCount > 0 || summaryMetrics.expiringSoonCount > 0 ? (
                  <span className="text-destructive font-medium">
                    {summaryMetrics.expiredCount} expired · {summaryMetrics.expiringSoonCount} soon
                  </span>
                ) : (
                  `Net variance: ${fmt(summaryMetrics.netVarianceVal)}`
                )}
              </span>
            </div>
          </div>

          {/* All Godowns Overview Bar */}
          <div className="bg-card border border-border p-3.5 rounded-lg space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <Warehouse size={15} className="text-primary" />
                <span>All Godowns ({allGodowns.length})</span>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Click any godown to filter &amp; reconcile its physical stock and expiry dates
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
              <button
                type="button"
                onClick={() => setSelectedGodown("all")}
                className={`text-left p-2.5 rounded-lg border transition-all cursor-pointer ${
                  selectedGodown === "all"
                    ? "bg-primary/10 border-primary text-foreground shadow-xs"
                    : "bg-secondary/30 border-border hover:bg-secondary/60 text-foreground"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold truncate">All Godowns</span>
                  <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-primary/15 text-primary border border-primary/25">
                    {allGodowns.length}
                  </span>
                </div>
                <div className="text-sm font-bold tabular-nums text-primary mt-1">
                  {totalAllGodownsQty.toLocaleString()} units
                </div>
                <div className="text-[10px] text-muted-foreground tabular-nums truncate">
                  {fmt(totalAllGodownsVal)}
                </div>
              </button>

              {godownOverviewMetrics.map((g) => {
                const isSelected = normalizePhysicalGodownCode(selectedGodown) === g.code;
                const labelName =
                  g.name.toUpperCase() === g.code.toUpperCase() ? `Godown ${g.code}` : g.name;
                return (
                  <button
                    key={g.code}
                    type="button"
                    onClick={() => setSelectedGodown(g.code)}
                    className={`text-left p-2.5 rounded-lg border transition-all cursor-pointer ${
                      isSelected
                        ? "bg-primary/10 border-primary text-foreground shadow-xs"
                        : "bg-secondary/30 border-border hover:bg-secondary/60 text-foreground"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold truncate" title={labelName}>
                        {labelName}
                      </span>
                      <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-secondary text-foreground border border-border shrink-0">
                        {g.code}
                      </span>
                    </div>
                    <div
                      className={`text-sm font-bold tabular-nums mt-1 ${
                        g.totalQty > 0 ? "text-foreground" : "text-muted-foreground"
                      }`}
                    >
                      {g.totalQty.toLocaleString()} units
                    </div>
                    <div className="text-[10px] text-muted-foreground tabular-nums truncate">
                      {g.stockedItemsCount} items · {fmt(g.totalValue)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Filters Bar & Post Button */}
          <div className="bg-card border border-border p-3.5 rounded-lg flex flex-col xl:flex-row justify-between items-start xl:items-end gap-3">
            <div className="flex flex-wrap items-end gap-3 w-full xl:w-auto">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Reconciliation date
                </label>
                <DDMMYYYYDateInput
                  value={selectedDate}
                  onChange={setSelectedDate}
                  wrapperClassName="w-40"
                  ariaLabel="Reconciliation date"
                  className="w-full px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs tabular-nums font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Godown ({allGodowns.length})
                </label>
                <select
                  value={selectedGodown}
                  onChange={(e) => setSelectedGodown(e.target.value)}
                  className="px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="all">All godowns ({allGodowns.length})</option>
                  {allGodowns.map((g) => (
                    <option key={g.code} value={g.code}>
                      {formatGodownOptionLabel(g)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Category</label>
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="all">All categories</option>
                  {masterCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Expiry status</label>
                <select
                  value={expiryFilter}
                  onChange={(e) => setExpiryFilter(e.target.value as any)}
                  className="px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="all">All expiry status</option>
                  <option value="expired">Expired only</option>
                  <option value="soon">Expiring soon (≤ 30d)</option>
                  <option value="with_expiry">With expiry date</option>
                  <option value="no_expiry">No expiry set</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Search product</label>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter name..."
                  className="px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring w-40"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 w-full xl:w-auto justify-end flex-wrap">
              {activeCompanyId === "all" ? (
                <div className="px-3 py-1.5 bg-amber-500/10 border border-amber-500/25 rounded-md flex items-center gap-1.5 text-amber-700 dark:text-amber-400 text-xs font-medium">
                  <Lock size={14} /> Read-only view (All companies)
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleAutoFillExpected}
                    className="px-3 py-2 bg-card hover:bg-secondary text-foreground text-xs font-medium rounded-md border border-border transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw size={13} /> Fill expected stock
                  </button>

                  <button
                    type="button"
                    onClick={handlePostClosingStock}
                    className="px-3.5 py-2 bg-primary text-primary-foreground hover:opacity-95 text-xs font-medium rounded-md transition-opacity flex items-center gap-1.5 cursor-pointer"
                  >
                    <CircleCheck size={14} /> Post closing &amp; lock tomorrow's opening
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Daily Closing / Physical Stock Reconciliation Table */}
          <div className="bg-card border border-border rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-border bg-secondary/40 flex flex-wrap justify-between items-center gap-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-foreground flex-wrap">
                <Boxes size={15} className="text-primary" />
                <span>
                  Physical stock reconciliation ({filteredItems.length} products · {getGodownLabel(selectedGodown)})
                </span>
                {summaryMetrics.expiredCount > 0 && (
                  <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-destructive/15 text-destructive border border-destructive/30 inline-flex items-center gap-1">
                    <AlertTriangle size={11} /> {summaryMetrics.expiredCount} Expired
                  </span>
                )}
                {summaryMetrics.expiringSoonCount > 0 && (
                  <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                    {summaryMetrics.expiringSoonCount} Expiring ≤ 30d
                  </span>
                )}
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">
                Opening ({formatISOToDDMMYYYY(selectedDate)}) inherits closing ({formatISOToDDMMYYYY(getPreviousDateStr(selectedDate))})
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-secondary/60 border-b border-border text-xs font-medium text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5">Product item</th>
                    <th className="px-3 py-2.5 min-w-[200px]">All Godowns Stock</th>
                    <th className="px-3 py-2.5 text-right">Opening (T-1)</th>
                    <th className="px-3 py-2.5 text-right">Purchases (+In)</th>
                    <th className="px-3 py-2.5 text-right">Sales (-Out)</th>
                    <th className="px-3 py-2.5 text-right font-semibold text-foreground">Expected</th>
                    <th className="px-3 py-2.5 text-center">Physical closing</th>
                    <th className="px-3 py-2.5 text-center">Unit Qty</th>
                    <th className="px-3 py-2.5 min-w-[155px]">Expiry Date</th>
                    <th className="px-3 py-2.5 text-right">Consumption</th>
                    <th className="px-3 py-2.5 text-center">Variance</th>
                    <th className="px-3 py-2.5 text-right font-semibold text-foreground">Closing value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="py-10 px-4 text-center text-muted-foreground text-xs">
                        No products match the selected filters. Adjust godown, category, expiry status, or search query.
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((item) => {
                      const isMatched = Math.abs(item.variance) < 0.001;
                      const isSurplus = item.variance > 0.001;
                      const inputKey = makeInputKey(item.productId);
                      const visibleGodowns =
                        selectedGodown === "all"
                          ? item.godownBreakdownList
                          : item.godownBreakdownList.filter(
                              (g) => g.code === normalizePhysicalGodownCode(selectedGodown)
                            );

                      return (
                        <tr key={item.productId} className="hover:bg-secondary/40 transition-colors align-top">
                          <td className="px-3 py-2.5 font-medium text-foreground">
                            <div>{item.productName}</div>
                            <span className="text-[11px] text-muted-foreground font-normal">
                              {catKey(item.category)} ({item.unit})
                            </span>
                          </td>

                          {/* All Godowns Breakdown Column */}
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {visibleGodowns.length === 0 ? (
                                <span className="text-[11px] text-muted-foreground">—</span>
                              ) : (
                                visibleGodowns.map((g) => (
                                  <button
                                    key={g.code}
                                    type="button"
                                    onClick={() =>
                                      setSelectedGodown((prev) =>
                                        normalizePhysicalGodownCode(prev) === g.code ? "all" : g.code
                                      )
                                    }
                                    title={`${g.name} (${g.code}): ${g.qty} ${item.unit} — click to filter by this godown`}
                                    className={`px-1.5 py-0.5 rounded text-[10.5px] tabular-nums font-medium border transition-colors cursor-pointer ${
                                      g.qty > 0
                                        ? "bg-primary/10 text-foreground border-primary/30 hover:bg-primary/20"
                                        : "bg-secondary/40 text-muted-foreground border-border/70 hover:bg-secondary"
                                    }`}
                                  >
                                    <span className="font-mono font-bold">{g.code}:</span>{" "}
                                    <span>{g.qty}</span>
                                  </button>
                                ))
                              )}
                            </div>
                          </td>

                          <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                            <div className="font-medium">
                              {item.openingStock} {item.unit}
                            </div>
                            <span className="text-[11px] text-muted-foreground">
                              {fmt(item.openingStock * item.pricePerUnit)}
                            </span>
                          </td>

                          <td className="px-3 py-2.5 text-right tabular-nums text-primary">
                            <div className="font-medium">+{item.stockIn}</div>
                            <span className="text-[11px] text-muted-foreground">
                              +{fmt(item.stockIn * item.pricePerUnit)}
                            </span>
                          </td>

                          <td className="px-3 py-2.5 text-right tabular-nums text-destructive font-medium">
                            -{item.stockOut}
                          </td>

                          <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-foreground">
                            {item.expectedClosing} {item.unit}
                          </td>

                          <td className="px-3 py-2.5 text-center">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              disabled={activeCompanyId === "all"}
                              aria-label={`Physical closing for ${item.productName}`}
                              value={
                                editingCell?.key === inputKey && editingCell.field === "physical"
                                  ? editingCell.raw
                                  : item.enteredPhysicalQty
                              }
                              onFocus={(e) => {
                                setEditingCell({
                                  key: inputKey,
                                  field: "physical",
                                  raw: String(item.enteredPhysicalQty),
                                });
                                e.currentTarget.select();
                              }}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setEditingCell({ key: inputKey, field: "physical", raw });
                                const val = Math.max(0, parseFloat(raw) || 0);
                                setQtyOverrides((prev) => ({
                                  ...prev,
                                  [inputKey]: { source: "physical", value: val },
                                }));
                              }}
                              onBlur={() => {
                                setEditingCell((prev) =>
                                  prev && prev.key === inputKey && prev.field === "physical" ? null : prev
                                );
                              }}
                              className={`w-24 px-2 py-1 bg-input-background border border-border rounded-md text-center tabular-nums font-semibold text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring ${
                                activeCompanyId === "all" ? "opacity-60 cursor-not-allowed bg-secondary/40" : ""
                              }`}
                            />
                          </td>

                          {/* Unit Qty Input (active only for NxM packing types like 60X100, 40X150, 20X200) */}
                          <td className="px-3 py-2.5 text-center">
                            {item.isUnitQtyActive ? (
                              <div className="inline-flex flex-col items-center gap-0.5">
                                <input
                                  type="number"
                                  min={0}
                                  step="any"
                                  disabled={activeCompanyId === "all"}
                                  aria-label={`Unit Qty for ${item.productName}`}
                                  title={`${item.packSpec}: ${item.enteredPhysicalQty} × ${item.packMultiplier} = ${item.unitQty ?? 0} ${item.unit}`}
                                  value={
                                    editingCell?.key === inputKey && editingCell.field === "unit"
                                      ? editingCell.raw
                                      : (item.unitQty ?? 0)
                                  }
                                  onFocus={(e) => {
                                    setEditingCell({
                                      key: inputKey,
                                      field: "unit",
                                      raw: String(item.unitQty ?? 0),
                                    });
                                    e.currentTarget.select();
                                  }}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setEditingCell({ key: inputKey, field: "unit", raw });
                                    const val = Math.max(0, parseFloat(raw) || 0);
                                    setQtyOverrides((prev) => ({
                                      ...prev,
                                      [inputKey]: { source: "unit", value: val },
                                    }));
                                  }}
                                  onBlur={() => {
                                    setEditingCell((prev) =>
                                      prev && prev.key === inputKey && prev.field === "unit" ? null : prev
                                    );
                                  }}
                                  className={`w-24 px-2 py-1 bg-input-background border border-primary/40 rounded-md text-center tabular-nums font-semibold text-base sm:text-xs text-primary focus:outline-none focus:ring-2 focus:ring-ring ${
                                    activeCompanyId === "all" ? "opacity-60 cursor-not-allowed bg-secondary/40" : ""
                                  }`}
                                />
                                <span
                                  className="text-[10px] text-muted-foreground tabular-nums leading-tight"
                                  title={`Multiplies Physical closing by ${item.packMultiplier} (${item.packSpec})`}
                                >
                                  ×{item.packMultiplier} {item.unit}
                                </span>
                              </div>
                            ) : (
                              <input
                                type="text"
                                disabled
                                readOnly
                                tabIndex={-1}
                                value="—"
                                aria-label={`Unit Qty inactive for ${item.productName}`}
                                title="Active only for X-pack products (e.g. 60X100, 40X150). Uses Physical closing qty directly."
                                className="w-24 px-2 py-1 bg-secondary/40 border border-border/60 rounded-md text-center text-xs text-muted-foreground opacity-55 cursor-not-allowed"
                              />
                            )}
                          </td>

                          {/* Expiry Date Input + Status Badge (right next to Physical closing) */}
                          <td className="px-3 py-2.5">
                            <div className="space-y-1">
                              <DDMMYYYYDateInput
                                disabled={activeCompanyId === "all"}
                                allowClear
                                value={item.expiryDate || ""}
                                wrapperClassName="w-36"
                                ariaLabel={`Expiry date for ${item.productName}`}
                                onChange={(val) => {
                                  setExpiryInputs((prev) => ({ ...prev, [inputKey]: val }));
                                }}
                                className={`w-full px-2 py-1 bg-input-background border rounded-md text-xs tabular-nums font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring ${
                                  item.expiryStatus.status === "expired"
                                    ? "border-destructive/60"
                                    : item.expiryStatus.status === "soon"
                                    ? "border-amber-500/60"
                                    : "border-border"
                                } ${activeCompanyId === "all" ? "opacity-60 cursor-not-allowed bg-secondary/40" : ""}`}
                              />
                              <div className="flex flex-wrap items-center gap-1">
                                <span
                                  className={`inline-block px-1.5 py-0.2 rounded text-[10px] tabular-nums font-medium border ${
                                    item.expiryStatus.status === "expired"
                                      ? "bg-destructive/15 text-destructive border-destructive/30"
                                      : item.expiryStatus.status === "soon"
                                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                                      : item.expiryStatus.status === "ok"
                                      ? "bg-primary/10 text-primary border-primary/25"
                                      : "bg-secondary text-muted-foreground border-border"
                                  }`}
                                >
                                  {item.expiryStatus.label}
                                </span>
                                {item.batchExpiries.length > 1 && (
                                  <span
                                    className="text-[10px] text-muted-foreground underline decoration-dotted cursor-help"
                                    title={`Recorded batch expiry dates: ${item.batchExpiries
                                      .map((d) => formatISOToDDMMYYYY(d))
                                      .join(", ")}`}
                                  >
                                    +{item.batchExpiries.length - 1} batch
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                            <div className="font-semibold">
                              {item.consumption} {item.unit}
                            </div>
                            <span className="text-[11px] text-muted-foreground block">
                              {fmt(item.consumptionVal)}
                            </span>
                          </td>

                          <td className="px-3 py-2.5 text-center">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[11px] tabular-nums font-medium border ${
                                isMatched
                                  ? "bg-primary/10 text-primary border-primary/25"
                                  : isSurplus
                                  ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25"
                                  : "bg-destructive/10 text-destructive border-destructive/25"
                              }`}
                            >
                              {isMatched
                                ? "0.00 (Matched)"
                                : isSurplus
                                ? `+${item.variance.toFixed(2)} (Surplus)`
                                : `${item.variance.toFixed(2)} (Deficit)`}
                            </span>
                          </td>

                          <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-primary bg-secondary/20">
                            {fmt(item.physicalClosing * item.pricePerUnit)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot className="bg-secondary border-t border-border font-semibold text-xs sticky bottom-0 z-10">
                  <tr>
                    <td className="px-3 py-3 text-foreground" colSpan={2}>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm">Grand total (Physical closing)</span>
                        <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-primary/10 text-primary border border-primary/25">
                          {getGodownLabel(selectedGodown)}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-foreground">
                      <div>{summaryMetrics.totalOpeningQty.toLocaleString()}</div>
                      <span className="text-[11px] font-normal text-muted-foreground block">
                        {fmt(summaryMetrics.totalOpeningVal)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-primary">
                      <div>+{summaryMetrics.totalInQty.toLocaleString()}</div>
                      <span className="text-[11px] font-normal text-muted-foreground block">
                        +{fmt(summaryMetrics.totalInVal)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-destructive">
                      -{summaryMetrics.totalOutQty.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-foreground">
                      {summaryMetrics.totalExpectedQty.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 text-center tabular-nums text-foreground">
                      {summaryMetrics.totalEnteredPhysicalQty.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 text-center tabular-nums text-primary">
                      <div>{summaryMetrics.totalUnitQty.toLocaleString()}</div>
                      <span className="text-[10px] font-normal text-muted-foreground block">
                        Total: {summaryMetrics.totalPhysicalQty.toLocaleString()}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-left text-[11px] font-medium text-muted-foreground tabular-nums">
                      {filteredItems.filter((i) => Boolean(i.expiryDate)).length} / {filteredItems.length} set
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-foreground">
                      <div>{summaryMetrics.totalConsumptionQty.toLocaleString()}</div>
                      <span className="text-[11px] text-muted-foreground font-medium block">
                        {fmt(summaryMetrics.totalConsumptionVal)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-center tabular-nums">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium border ${
                          Math.abs(summaryMetrics.netVarianceVal) < 0.01
                            ? "bg-primary/10 text-primary border-primary/25"
                            : summaryMetrics.netVarianceVal > 0
                            ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25"
                            : "bg-destructive/10 text-destructive border-destructive/25"
                        }`}
                      >
                        {Math.abs(summaryMetrics.netVarianceVal) < 0.01
                          ? "0.00 (Matched)"
                          : fmt(summaryMetrics.netVarianceVal)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-base font-semibold text-primary border-l border-border">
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
              <p>
                Switch to the Physical Stock tab, verify physical counts and expiry dates, and click Post closing to lock your first daily snapshot.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {closingRecords.map((rec) => {
                const isExpanded = expandedLogId === rec.id;
                const withExpiryCount = (rec.items || []).filter((i) => Boolean(i.expiryDate)).length;
                return (
                  <div key={rec.id} className="p-3.5 bg-secondary/35 border border-border rounded-lg space-y-2 text-xs">
                    <div className="flex flex-wrap justify-between items-center gap-2 border-b border-border/70 pb-2">
                      <div className="flex items-center gap-2 font-semibold text-foreground tabular-nums flex-wrap">
                        <Calendar size={14} className="text-primary" />
                        <span>Date: {formatISOToDDMMYYYY(rec.date) || rec.date}</span>
                        <span className="text-[11px] font-medium px-2 py-0.5 bg-primary/10 text-primary border border-primary/25 rounded">
                          {getGodownLabel(rec.godownId)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground tabular-nums">
                          Posted: {formatDateTimeDDMMYYYY(rec.postedAt)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setExpandedLogId(isExpanded ? null : rec.id)}
                          className="px-2 py-1 rounded border border-border bg-card hover:bg-secondary text-foreground text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          {isExpanded ? "Hide items" : "View items"}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs tabular-nums pt-1">
                      <div>
                        Total items: <strong className="text-foreground">{rec.items?.length || 0}</strong>
                      </div>
                      <div>
                        With expiry: <strong className="text-foreground">{withExpiryCount}</strong>
                      </div>
                      <div>
                        Matched:{" "}
                        <strong className="text-foreground">
                          {rec.items?.filter((i) => Math.abs(i.variance) < 0.001).length || 0}
                        </strong>
                      </div>
                      <div>
                        Variance:{" "}
                        <strong className="text-amber-700 dark:text-amber-400">
                          {rec.items?.filter((i) => Math.abs(i.variance) >= 0.001).length || 0}
                        </strong>
                      </div>
                      <div>
                        Status: <strong className="text-primary">Locked for next day</strong>
                      </div>
                    </div>

                    {isExpanded && Array.isArray(rec.items) && rec.items.length > 0 && (
                      <div className="mt-2 border border-border rounded-md overflow-x-auto bg-card">
                        <table className="w-full text-left text-[11px] border-collapse">
                          <thead className="bg-secondary/60 border-b border-border text-muted-foreground">
                            <tr>
                              <th className="px-2.5 py-2">Product</th>
                              <th className="px-2.5 py-2">Godowns</th>
                              <th className="px-2.5 py-2 text-right">Expected</th>
                              <th className="px-2.5 py-2 text-right">Physical</th>
                              <th className="px-2.5 py-2 text-right">Unit Qty</th>
                              <th className="px-2.5 py-2">Expiry Date</th>
                              <th className="px-2.5 py-2 text-right">Variance</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/60 tabular-nums">
                            {rec.items.map((it) => {
                              const gEntries = it.godownBreakdown ? Object.entries(it.godownBreakdown) : [];
                              const expStatus = getExpiryBadgeStatus(it.expiryDate, rec.date);
                              return (
                                <tr key={it.productId}>
                                  <td className="px-2.5 py-1.5 font-medium text-foreground">
                                    {it.productName} <span className="text-muted-foreground">({it.unit})</span>
                                  </td>
                                  <td className="px-2.5 py-1.5">
                                    {gEntries.length > 0 ? (
                                      <div className="flex flex-wrap gap-1">
                                        {gEntries.map(([code, qty]) => (
                                          <span
                                            key={code}
                                            className={`px-1.5 py-0.2 rounded border text-[10px] ${
                                              qty > 0
                                                ? "bg-primary/10 text-foreground border-primary/25 font-medium"
                                                : "bg-secondary/40 text-muted-foreground border-border/60"
                                            }`}
                                          >
                                            {code}: {qty}
                                          </span>
                                        ))}
                                      </div>
                                    ) : (
                                      <span className="text-muted-foreground">{getGodownLabel(rec.godownId)}</span>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right">{it.expectedClosing}</td>
                                  <td className="px-2.5 py-1.5 text-right font-semibold">
                                    {typeof it.enteredPhysicalQty === "number" ? it.enteredPhysicalQty : it.physicalClosing}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right font-semibold text-primary">
                                    {typeof it.unitQty === "number" && it.packMultiplier ? (
                                      <span title={`×${it.packMultiplier} (${it.packSpec || ""})`}>
                                        {it.unitQty}
                                      </span>
                                    ) : (
                                      <span className="text-muted-foreground font-normal">—</span>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-1.5">
                                    {it.expiryDate ? (
                                      <span
                                        className={`inline-block px-1.5 py-0.2 rounded border text-[10px] font-medium ${
                                          expStatus.status === "expired"
                                            ? "bg-destructive/15 text-destructive border-destructive/30"
                                            : expStatus.status === "soon"
                                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                                            : "bg-primary/10 text-primary border-primary/25"
                                        }`}
                                      >
                                        {formatISOToDDMMYYYY(it.expiryDate)}
                                      </span>
                                    ) : (
                                      <span className="text-muted-foreground">—</span>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right">{it.variance.toFixed(2)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default ClosingStockPage;
