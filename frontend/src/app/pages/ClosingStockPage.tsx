import { useState, useMemo, useEffect, useRef, useCallback, useDeferredValue } from "react";
import {
  Calendar, Lock, CircleCheck, History, Boxes, RefreshCw, Warehouse, AlertTriangle, ChevronDown, ChevronUp, Plus, X, CornerDownLeft, Search, Pencil, FileSpreadsheet, Play, Download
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
  PRECONFIGURED_COMPANIES,
} from "../utils/appUtils";
import { DDMMYYYYDateInput } from "../components/SharedWidgets";
import { LIVE_SYNC_DOM_EVENT, type LiveSyncBatchDetail } from "../utils/liveSyncClient";
import {
  buildPhysicalStockHistoryXlsx,
  buildPhysicalStockRecordXlsx,
  extractEnteredItemsForRecord,
  isPhysicalStockRecordDraft,
  resolveItemAddedQty,
  triggerXlsxDownload,
} from "../utils/physicalStockExcel";
import {
  PhysicalStockEditModal,
  type EditablePhysicalHistoryItemPayload,
} from "../components/PhysicalStockEditModal";
import {
  collectAllPhysicalStockGodowns,
  computeGodownOverviewMetrics,
  computeSystemStockIndex,
  evaluatePhysicalQtyExpression,
  formatGodownOptionLabel,
  formatISOToDDMMYYYY,
  getExpiryBadgeStatus,
  getNextPhysicalBatchFocusStep,
  getProductGodownBreakdown,
  getProductPackXMultiplier,
  getProductStockForGodown,
  getSystemStockForProduct,
  hasQtyExpressionOperator,
  normalizeExpiryDateList,
  normalizeExpiryToISO,
  normalizePhysicalGodownCode,
  resolveAdditivePhysicalBatches,
  resolveClosingSavedExpiries,
  resolveProductExpiryInfo,
  resolveSameDayItemOpeningStock,
  roundPhysicalQty,
  type PhysicalClosingQtyOverride,
  type PhysicalExpiryBatchSaved,
  type PhysicalGodownInfo,
} from "../utils/physicalStockUtils";
import { Select } from "../components/SearchableSelect";
import {
  HISTORY_RANGE_OPTIONS,
  filterHistoryByRange,
  sortHistoryNewestFirst,
  type HistoryRangeFilter,
} from "../utils/historySortUtils";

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
  basePhysicalStock?: number;
  pendingAddQty?: number;
  targetGodownStock?: number;
  systemStock?: number;
  enteredPhysicalQty?: number;
  unitQty?: number | null;
  packMultiplier?: number | null;
  packSpec?: string | null;
  consumption: number;
  consumptionVal: number;
  variance: number;
  varianceVal?: number;
  pricePerUnit: number;
  expiryDate?: string;
  expiryDates?: string[];
  expiryBatches?: PhysicalExpiryBatchSaved[];
  batchExpiries?: string[];
  godownBreakdown?: Record<string, number>;
  isDraft?: boolean;
}

interface PhysicalStockHistoryEntryItem {
  productId: string;
  productName: string;
  category?: string;
  unit: string;
  openingStock: number;
  addedQty: number;
  enteredPhysicalQty?: number;
  unitQty?: number | null;
  packMultiplier?: number | null;
  packSpec?: string | null;
  physicalClosing: number;
  systemStock?: number;
  variance: number;
  varianceVal?: number;
  pricePerUnit: number;
  expiryDate?: string;
  expiryDates?: string[];
  expiryBatches?: PhysicalExpiryBatchSaved[];
  godownBreakdown?: Record<string, number>;
  isDraft?: boolean;
}

interface DailyClosingStockRecord {
  id: string;
  date: string;
  companyId: string;
  godownId: string;
  items: DailyClosingStockItem[];
  entryItems?: PhysicalStockHistoryEntryItem[];
  enteredCount?: number;
  totalAddedQty?: number;
  totalAddedVal?: number;
  postedAt: string;
  postedBy: string;
  editedAt?: string;
  editedBy?: string;
  seqOrder?: number;
  status?: "draft" | "posted";
  sourceType?: "closing_record" | "stock_entry";
  refNo?: string;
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

  const getDefaultGodownForCompany = (companyId: string): string => {
    if (!companyId || companyId === "all") return "all";
    const codes = [
      ...getCompanyGodowns(companyId),
      ...getPreconfiguredCompanyGodowns(companyId),
    ]
      .map((c) => normalizePhysicalGodownCode(c))
      .filter((c) => c && c !== "ALL");
    try {
      const saved = normalizePhysicalGodownCode(
        localStorage.getItem(`physical_stock_godown_${companyId}`)
      );
      if (saved && saved !== "ALL" && codes.includes(saved)) {
        return saved;
      }
    } catch {}
    return codes[0] || "all";
  };

  const [selectedDate, setSelectedDate] = useState<string>(getTodayStr());
  const [selectedGodown, setSelectedGodown] = useState<string>(() =>
    getDefaultGodownForCompany(activeCompanyId)
  );
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [expiryFilter, setExpiryFilter] = useState<"all" | "expired" | "soon" | "with_expiry" | "no_expiry">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [visibleRowLimit, setVisibleRowLimit] = useState<number>(60);
  const [activeTab, setActiveTab] = useState<"reconciliation" | "history">("reconciliation");
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [showAllProductsInLogId, setShowAllProductsInLogId] = useState<Record<string, boolean>>({});
  const [historySearch, setHistorySearch] = useState<string>("");
  const [historyGodownFilter, setHistoryGodownFilter] = useState<string>("all");
  const [historyRange, setHistoryRange] = useState<HistoryRangeFilter>("all");

  const [closingRecords, setClosingRecords] = useState<DailyClosingStockRecord[]>([]);
  const [serverGodowns, setServerGodowns] = useState<Array<{ id?: string; code?: string; name?: string; location?: string }>>([]);
  const [godownsTick, setGodownsTick] = useState(0);

  // Optimistic godown stock overrides (applied ONLY when Post closing is clicked, never during draft Enter)
  const [optimisticGodownStocks, setOptimisticGodownStocks] = useState<Record<string, Record<string, number>>>({});
  const [savingProductIds, setSavingProductIds] = useState<Record<string, boolean>>({});
  const [lastSavedProductId, setLastSavedProductId] = useState<string | null>(null);
  const [isPostingClosing, setIsPostingClosing] = useState(false);
  const [editingHistoryRecord, setEditingHistoryRecord] = useState<DailyClosingStockRecord | null>(null);
  const [isSavingHistoryEdit, setIsSavingHistoryEdit] = useState(false);
  const [completingDraftId, setCompletingDraftId] = useState<string | null>(null);

  const getActorDisplayName = () => {
    try {
      const raw = localStorage.getItem("active_user_session");
      if (raw) {
        const parsed = JSON.parse(raw);
        const label = String(parsed?.employeeName || parsed?.username || "").trim();
        if (label) return label;
      }
    } catch {}
    return "Admin";
  };

  const activeCompanyName = useMemo(() => {
    if (!activeCompanyId || activeCompanyId === "all") return "RJ Group of Companies";
    return (
      PRECONFIGURED_COMPANIES.find((c) => c.id === activeCompanyId)?.name ||
      "RJ Group of Companies"
    );
  }, [activeCompanyId]);

  // Fast keyboard-entry state & refs (Product -> Unit Qty -> Physical closing -> Expiry Date(s) -> Draft save & back to Product)
  const [showProductSuggestions, setShowProductSuggestions] = useState(false);
  const [productSuggestionIdx, setProductSuggestionIdx] = useState(0);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);

  const productSearchRef = useRef<HTMLInputElement | null>(null);
  const productSearchWrapRef = useRef<HTMLDivElement | null>(null);
  const productDropdownListRef = useRef<HTMLUListElement | null>(null);
  const physicalInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const unitInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const expiryInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const lastPersistedSigRef = useRef<Record<string, string>>({});

  useEffect(() => {
    setOptimisticGodownStocks({});
    lastPersistedSigRef.current = {};
    setSelectedGodown(getDefaultGodownForCompany(activeCompanyId));
  }, [activeCompanyId]);

  useEffect(() => {
    if (!activeCompanyId || activeCompanyId === "all") return;
    if (selectedGodown && selectedGodown !== "all") {
      try {
        localStorage.setItem(
          `physical_stock_godown_${activeCompanyId}`,
          normalizePhysicalGodownCode(selectedGodown)
        );
      } catch {}
    }
  }, [activeCompanyId, selectedGodown]);

  useEffect(() => {
    if (!showProductSuggestions) return;
    const handleOutside = (e: MouseEvent) => {
      if (productSearchWrapRef.current && !productSearchWrapRef.current.contains(e.target as Node)) {
        setShowProductSuggestions(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [showProductSuggestions]);

  useEffect(() => {
    if (!showProductSuggestions) return;
    const el = productDropdownListRef.current?.children[productSuggestionIdx] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [productSuggestionIdx, showProductSuggestions]);

  const effectiveProducts = useMemo(() => {
    if (Object.keys(optimisticGodownStocks).length === 0) return products || [];
    return (products || []).map((p) => {
      const patch = optimisticGodownStocks[p.id];
      if (!patch) return p;
      const mergedG: Record<string, number> = { ...(p.godownStocks || {}) };
      for (const [gCode, qty] of Object.entries(patch)) {
        const norm = normalizePhysicalGodownCode(gCode);
        for (const existingKey of Object.keys(mergedG)) {
          if (normalizePhysicalGodownCode(existingKey) === norm && existingKey !== norm) {
            delete mergedG[existingKey];
          }
        }
        mergedG[norm] = qty;
      }
      const totalStock = Object.values(mergedG).reduce((sum, v) => sum + (Number(v) || 0), 0);
      return {
        ...p,
        godownStocks: mergedG,
        stock: totalStock,
      };
    });
  }, [products, optimisticGodownStocks]);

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
        if (!cancelled) setClosingRecords(sortHistoryNewestFirst(all));
        return;
      }
      try {
        const res = await fetch("/api/features/closing-stocks", { headers: { "X-Company-Id": activeCompanyId } });
        if (!cancelled && res.ok) {
          const rows = await res.json().catch(() => []);
          if (Array.isArray(rows)) {
            const sortedRows = sortHistoryNewestFirst(rows);
            setClosingRecords(sortedRows);
            localStorage.setItem(`company_${activeCompanyId}_daily_closing_stocks`, JSON.stringify(sortedRows));
            localStorage.setItem("daily_closing_stocks", JSON.stringify(sortedRows));
            return;
          }
        }
      } catch {}
    };
    void loadClosing();
    const onLiveSync = (evt: Event) => {
      const detail = (evt as CustomEvent<LiveSyncBatchDetail>)?.detail;
      if (!detail || !Array.isArray(detail.resources)) return;
      if (
        detail.resources.includes("closing_stock") ||
        detail.resources.includes("entries") ||
        detail.resources.includes("all")
      ) {
        void loadClosing();
      }
    };
    window.addEventListener(LIVE_SYNC_DOM_EVENT, onLiveSync);
    return () => {
      cancelled = true;
      window.removeEventListener(LIVE_SYNC_DOM_EVENT, onLiveSync);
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

  // Ensure selected godown stays valid when company godowns change
  useEffect(() => {
    if (
      selectedGodown !== "all" &&
      allGodowns.length > 0 &&
      !allGodowns.some((g) => g.code === normalizePhysicalGodownCode(selectedGodown))
    ) {
      setSelectedGodown(activeCompanyId === "all" ? "all" : allGodowns[0].code);
    }
  }, [allGodowns, selectedGodown, activeCompanyId]);

  const isGodownEntryDisabled = activeCompanyId === "all" || selectedGodown === "all";

  const godownOverviewMetrics = useMemo(
    () => computeGodownOverviewMetrics(effectiveProducts, allGodowns),
    [effectiveProducts, allGodowns]
  );

  const totalAllGodownsQty = useMemo(
    () => (effectiveProducts || []).reduce((sum, p) => sum + getProductStockForGodown(p, "all"), 0),
    [effectiveProducts]
  );
  const totalAllGodownsVal = useMemo(
    () => (effectiveProducts || []).reduce((sum, p) => sum + getProductStockForGodown(p, "all") * (Number(p?.buyPrice) || 0), 0),
    [effectiveProducts]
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

  // Reset incremental row limit when filters/godown/search change
  useEffect(() => {
    setVisibleRowLimit(60);
  }, [activeCompanyId, selectedDate, selectedGodown, selectedCategory, expiryFilter, deferredSearchQuery]);

  // Single-pass O(E) index for selectedDate's financial inward/outward transactions per product & godown
  const todayTxnIndex = useMemo(() => {
    const map = new Map<string, { allIn: number; allOut: number; byGodown: Map<string, { in: number; out: number }> }>();
    for (const entry of entries || []) {
      if (!entry || !isFinancialEntry(entry)) continue;
      const entryDate = entry.date ? entry.date.split("T")[0] : "";
      if (entryDate !== selectedDate) continue;
      const isIn = entry.type === "in";
      const isOut = entry.type === "out";
      if (!isIn && !isOut) continue;

      const itemsList =
        entry.items && entry.items.length > 0
          ? entry.items
          : [{ productId: entry.productId, quantity: entry.quantity || 0, godown: entry.godown }];

      for (const item of itemsList as any[]) {
        const pid = item?.productId;
        if (!pid) continue;
        const qty = Number(item.quantity) || 0;
        if (qty === 0) continue;
        let rec = map.get(pid);
        if (!rec) {
          rec = { allIn: 0, allOut: 0, byGodown: new Map() };
          map.set(pid, rec);
        }
        if (isIn) rec.allIn += qty;
        else rec.allOut += qty;

        const gNorm = normalizePhysicalGodownCode(item.godown || entry.godown);
        const gKey = gNorm || "";
        let gRec = rec.byGodown.get(gKey);
        if (!gRec) {
          gRec = { in: 0, out: 0 };
          rec.byGodown.set(gKey, gRec);
        }
        if (isIn) gRec.in += qty;
        else gRec.out += qty;
      }
    }
    return map;
  }, [entries, selectedDate]);

  const getTodayTransactions = useCallback(
    (productId: string, godownId: string) => {
      const rec = todayTxnIndex.get(productId);
      if (!rec) return { stockIn: 0, stockOut: 0 };
      if (!godownId || godownId === "all") {
        return { stockIn: rec.allIn, stockOut: rec.allOut };
      }
      const targetNorm = normalizePhysicalGodownCode(godownId);
      const exact = rec.byGodown.get(targetNorm);
      const unassigned = rec.byGodown.get("");
      return {
        stockIn: (exact?.in || 0) + (unassigned?.in || 0),
        stockOut: (exact?.out || 0) + (unassigned?.out || 0),
      };
    },
    [todayTxnIndex]
  );

  // Single-pass O(E) index for cumulative physical_adjustment entries up to selectedDate
  const physAdjIndex = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    for (const e of entries || []) {
      if (!e) continue;
      const sub = String(e.subType || "").toLowerCase();
      const idStr = String(e.id || "").toLowerCase();
      if (sub !== "physical_adjustment" && sub !== "physical_stock" && !idStr.startsWith("phys_adj_")) continue;
      const eDate = e.date ? e.date.split("T")[0] : "";
      if (selectedDate && eDate && eDate > selectedDate) continue;
      const coeff = e.type === "in" ? 1 : -1;
      const list =
        Array.isArray(e.items) && e.items.length > 0
          ? e.items
          : e.productId
          ? [{ productId: e.productId, godown: e.godown, quantity: e.quantity || 0 }]
          : [];
      for (const it of list as any[]) {
        const pid = it?.productId;
        if (!pid) continue;
        const gNorm = normalizePhysicalGodownCode(it.godown || e.godown);
        let prodMap = map.get(pid);
        if (!prodMap) {
          prodMap = new Map();
          map.set(pid, prodMap);
        }
        prodMap.set(gNorm, (prodMap.get(gNorm) || 0) + (Number(it.quantity) || 0) * coeff);
      }
    }
    return map;
  }, [entries, selectedDate]);

  // Single-pass O(E) index of recorded inward batch expiry dates per product & godown
  const inwardBatchExpiryIndex = useMemo(() => {
    const map = new Map<string, { any: Set<string>; byGodown: Map<string, Set<string>> }>();
    const addDate = (pid: string, gNorm: string, iso: string) => {
      if (!iso) return;
      let rec = map.get(pid);
      if (!rec) {
        rec = { any: new Set(), byGodown: new Map() };
        map.set(pid, rec);
      }
      rec.any.add(iso);
      if (gNorm) {
        let gSet = rec.byGodown.get(gNorm);
        if (!gSet) {
          gSet = new Set();
          rec.byGodown.set(gNorm, gSet);
        }
        gSet.add(iso);
      }
    };

    for (const e of entries || []) {
      if (!e || e.type !== "in") continue;
      const sub = String(e.subType || "").toLowerCase();
      if (sub === "purchase_order" || sub === "quotation") continue;
      const extraExpiries = Array.isArray((e as any).expiryDates) ? ((e as any).expiryDates as string[]) : [];

      if (Array.isArray(e.items) && e.items.length > 0) {
        for (const it of e.items) {
          if (!it || !it.productId) continue;
          const gNorm = normalizePhysicalGodownCode(it.godown || e.godown);
          const itemDates = normalizeExpiryDateList([
            it.expiryDate,
            e.expiryDate,
            ...(Array.isArray((it as any).expiryDates) ? (it as any).expiryDates : []),
            ...extraExpiries,
          ]);
          for (const iso of itemDates) addDate(it.productId, gNorm, iso);
        }
      } else if (e.productId) {
        const gNorm = normalizePhysicalGodownCode(e.godown);
        const entryDates = normalizeExpiryDateList([e.expiryDate, ...extraExpiries]);
        for (const iso of entryDates) addDate(e.productId, gNorm, iso);
      }
    }
    return map;
  }, [entries]);

  // System Stock index: strictly Purchase & Sales inward/outward movements up to selectedDate
  // (excludes direct Physical Stock adjustments so Physical stock vs System stock stays accurate)
  const systemStockIndex = useMemo(
    () => computeSystemStockIndex(entries, selectedDate),
    [entries, selectedDate]
  );

  // Single-pass O(R) index over closingRecords for O(1) opening stock, stored physical stock & saved expiry lookups
  const closingRecordsIndex = useMemo(() => {
    const prevDateStr = getPreviousDateStr(selectedDate);
    const normRecGodown = (g?: string) =>
      !g || g.toLowerCase() === "all" ? "all" : normalizePhysicalGodownCode(g);

    const sameDayByGodown = new Map<string, Map<string, DailyClosingStockItem>>();
    const prevDayByGodown = new Map<string, Map<string, DailyClosingStockItem>>();
    const latestPriorPostedByGodown = new Map<string, Map<string, number>>();
    // Saved expiries on selectedDate per product
    const sameDayExpiryByProd = new Map<
      string,
      { exactByGodown: Map<string, Set<string>>; allGodown: Set<string>; specific: Set<string> }
    >();
    // Prior date records grouped by date descending for carry-forward expiries
    const priorRecordsDesc: DailyClosingStockRecord[] = [];
    let hasSameDayPerGodown = false;

    for (const r of closingRecords || []) {
      if (!r || !r.date || !Array.isArray(r.items)) continue;
      if (
        activeCompanyId &&
        activeCompanyId !== "all" &&
        r.companyId &&
        r.companyId !== "all" &&
        r.companyId !== activeCompanyId
      ) {
        continue;
      }
      const rg = normRecGodown(r.godownId);

      if (r.date === selectedDate) {
        if (rg !== "all") hasSameDayPerGodown = true;
        let prodMap = sameDayByGodown.get(rg);
        if (!prodMap) {
          prodMap = new Map();
          sameDayByGodown.set(rg, prodMap);
        }
        for (const it of r.items) {
          if (!it?.productId) continue;
          if (!prodMap.has(it.productId)) prodMap.set(it.productId, it);
          const itemDates = normalizeExpiryDateList([
            ...(Array.isArray(it.expiryDates) ? it.expiryDates : []),
            it.expiryDate,
          ]);
          if (itemDates.length > 0) {
            let expRec = sameDayExpiryByProd.get(it.productId);
            if (!expRec) {
              expRec = { exactByGodown: new Map(), allGodown: new Set(), specific: new Set() };
              sameDayExpiryByProd.set(it.productId, expRec);
            }
            let gSet = expRec.exactByGodown.get(rg);
            if (!gSet) {
              gSet = new Set();
              expRec.exactByGodown.set(rg, gSet);
            }
            for (const d of itemDates) {
              gSet.add(d);
              if (rg === "all") expRec.allGodown.add(d);
              else expRec.specific.add(d);
            }
          }
        }
      } else if (r.date < selectedDate) {
        priorRecordsDesc.push(r);
        if (r.date === prevDateStr) {
          let prodMap = prevDayByGodown.get(rg);
          if (!prodMap) {
            prodMap = new Map();
            prevDayByGodown.set(rg, prodMap);
          }
          for (const it of r.items) {
            if (it?.productId && !prodMap.has(it.productId)) {
              prodMap.set(it.productId, it);
            }
          }
        }
      }
    }

    // Sort prior records newest-first once for O(1) lookup of most recent posted stock & carry-forward expiries
    priorRecordsDesc.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

    // Precompute prior carry-forward expiries per (godownScope, productId) by date
    const priorByDate = new Map<string, DailyClosingStockRecord[]>();
    const priorDatesOrdered: string[] = [];
    for (const r of priorRecordsDesc) {
      let arr = priorByDate.get(r.date);
      if (!arr) {
        arr = [];
        priorByDate.set(r.date, arr);
        priorDatesOrdered.push(r.date);
      }
      arr.push(r);

      const rg = normRecGodown(r.godownId);
      let prodMap = latestPriorPostedByGodown.get(rg);
      if (!prodMap) {
        prodMap = new Map();
        latestPriorPostedByGodown.set(rg, prodMap);
      }
      for (const it of r.items) {
        if (
          it?.productId &&
          !prodMap.has(it.productId) &&
          it.isDraft !== true &&
          typeof it.physicalClosing === "number"
        ) {
          prodMap.set(it.productId, Math.max(0, roundPhysicalQty(it.physicalClosing)));
        }
      }
    }

    const targetGodownNorm =
      !selectedGodown || selectedGodown === "all" ? "all" : normalizePhysicalGodownCode(selectedGodown);
    const priorSavedExpiryByProd = new Map<string, string[]>();
    for (const pDate of priorDatesOrdered) {
      const dateRecs = priorByDate.get(pDate)!;
      const perProd = new Map<string, { exact: string[]; allG: string[]; spec: string[] }>();
      for (const r of dateRecs) {
        const rg = normRecGodown(r.godownId);
        for (const it of r.items) {
          if (!it?.productId || priorSavedExpiryByProd.has(it.productId)) continue;
          const itemDates = normalizeExpiryDateList([
            ...(Array.isArray(it.expiryDates) ? it.expiryDates : []),
            it.expiryDate,
          ]);
          if (itemDates.length === 0) continue;
          let bucket = perProd.get(it.productId);
          if (!bucket) {
            bucket = { exact: [], allG: [], spec: [] };
            perProd.set(it.productId, bucket);
          }
          if (rg === targetGodownNorm) bucket.exact.push(...itemDates);
          if (rg === "all") bucket.allG.push(...itemDates);
          else bucket.spec.push(...itemDates);
        }
      }
      perProd.forEach((b, pid) => {
        if (priorSavedExpiryByProd.has(pid)) return;
        const exactSorted = normalizeExpiryDateList(b.exact);
        const allGSorted = normalizeExpiryDateList(b.allG);
        const specSorted = normalizeExpiryDateList(b.spec);
        if (exactSorted.length > 0) priorSavedExpiryByProd.set(pid, exactSorted);
        else if (targetGodownNorm === "all" && specSorted.length > 0) priorSavedExpiryByProd.set(pid, specSorted);
        else if (targetGodownNorm !== "all" && allGSorted.length > 0) priorSavedExpiryByProd.set(pid, allGSorted);
      });
    }

    return {
      sameDayByGodown,
      prevDayByGodown,
      latestPriorPostedByGodown,
      hasSameDayPerGodown,
      sameDayExpiryByProd,
      priorSavedExpiryByProd,
    };
  }, [closingRecords, activeCompanyId, selectedDate, selectedGodown]);

  const effectiveProductsById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of effectiveProducts || []) {
      if (p?.id) map.set(p.id, p);
    }
    return map;
  }, [effectiveProducts]);

  const getOpeningStockForDate = useCallback(
    (productId: string, godownId: string): number => {
      if (!godownId || godownId === "all") {
        if (closingRecordsIndex.hasSameDayPerGodown && allGodowns.length > 0) {
          return roundPhysicalQty(
            allGodowns.reduce((sum, g) => sum + getOpeningStockForDate(productId, g.code), 0)
          );
        }
      }
      const gKey = !godownId || godownId === "all" ? "all" : normalizePhysicalGodownCode(godownId);

      // 1. Today's saved/posted records (O(1) map lookup)
      const sameDayItem = closingRecordsIndex.sameDayByGodown.get(gKey)?.get(productId);
      if (sameDayItem) {
        return resolveSameDayItemOpeningStock(sameDayItem);
      }

      // 2. Direct match for yesterday's posted closing snapshot (T - 1)
      const prevItem = closingRecordsIndex.prevDayByGodown.get(gKey)?.get(productId);
      if (prevItem && !prevItem.isDraft && typeof prevItem.physicalClosing === "number") {
        return prevItem.physicalClosing;
      }
      if (prevItem && !prevItem.isDraft && typeof prevItem.expectedClosing === "number") {
        return prevItem.expectedClosing;
      }

      // 3. Accounting Derivation from Live Stock
      const prod = effectiveProductsById.get(productId);
      if (!prod) return 0;
      const currentStock = getProductStockForGodown(prod, godownId);
      const { stockIn, stockOut } = getTodayTransactions(productId, godownId);
      return Math.max(0, currentStock - stockIn + stockOut);
    },
    [closingRecordsIndex, allGodowns, effectiveProductsById, getTodayTransactions]
  );

  const getStoredPhysicalStockForDate = useCallback(
    (productId: string, godownId: string): number => {
      if (!godownId || godownId === "all") {
        if (allGodowns.length > 0) {
          return roundPhysicalQty(
            allGodowns.reduce((sum, g) => sum + getStoredPhysicalStockForDate(productId, g.code), 0)
          );
        }
        return 0;
      }
      const gKey = normalizePhysicalGodownCode(godownId);

      // 1. Same-day closing records for this godown
      const sameDayItem = closingRecordsIndex.sameDayByGodown.get(gKey)?.get(productId);
      if (sameDayItem) {
        if (sameDayItem.isDraft === true) {
          if (typeof sameDayItem.basePhysicalStock === "number") {
            return Math.max(0, roundPhysicalQty(sameDayItem.basePhysicalStock));
          }
          if (typeof sameDayItem.openingStock === "number") {
            return Math.max(0, roundPhysicalQty(sameDayItem.openingStock));
          }
        } else if (typeof sameDayItem.physicalClosing === "number") {
          return Math.max(0, roundPhysicalQty(sameDayItem.physicalClosing));
        }
      }

      // 2. Most recent posted record prior to selectedDate
      const priorVal = closingRecordsIndex.latestPriorPostedByGodown.get(gKey)?.get(productId);
      if (typeof priorVal === "number") {
        return priorVal;
      }

      // 3. Fallback: cumulative physical_adjustment stock entries for this product & godown up to selectedDate
      const physAdjNet = physAdjIndex.get(productId)?.get(gKey) || 0;
      return Math.max(0, roundPhysicalQty(physAdjNet));
    },
    [closingRecordsIndex, allGodowns, physAdjIndex]
  );

  // Inputs scoped by (companyId, date, godown, productId) and per-expiry batch index
  const [qtyOverrides, setQtyOverrides] = useState<
    Record<string, Record<number, PhysicalClosingQtyOverride | null>>
  >({});
  const [editingCell, setEditingCell] = useState<{
    key: string;
    batchIdx: number;
    field: "physical" | "unit";
    raw: string;
    dirty?: boolean;
  } | null>(null);
  const [expiryInputs, setExpiryInputs] = useState<Record<string, string[]>>({});

  useEffect(() => {
    setEditingCell(null);
  }, [activeCompanyId, selectedDate, selectedGodown]);

  const makeInputKey = (productId: string) => `${activeCompanyId}::${selectedDate}::${selectedGodown}::${productId}`;

  const fmtSigned = (n: number) =>
    Math.abs(n) < 0.005 ? fmt(0) : n > 0 ? `+${fmt(n)}` : `-${fmt(Math.abs(n))}`;
  const fmtQty = (n: number) =>
    Number.isInteger(n) ? n.toLocaleString("en-US") : Number(n.toFixed(2)).toLocaleString("en-US");
  const fmtSignedQty = (n: number) =>
    Math.abs(n) < 0.001 ? "0" : n > 0 ? `+${fmtQty(n)}` : `-${fmtQty(Math.abs(n))}`;

  // Split base reconciliation items (independent of per-keystroke qtyOverrides / expiryInputs)
  // so typing into one product row NEVER recalculates or re-sorts the other N-1 products.
  const baseReconciliationEntries = useMemo(() => {
    const gKey = !selectedGodown || selectedGodown === "all" ? "all" : normalizePhysicalGodownCode(selectedGodown);
    const sameDayMap = closingRecordsIndex.sameDayByGodown.get(gKey);
    const prevDayMap = closingRecordsIndex.prevDayByGodown.get(gKey);

    const rows = (effectiveProducts || []).map((prod) => {
      const pId = prod.id;
      const inputKey = `${activeCompanyId}::${selectedDate}::${selectedGodown}::${pId}`;
      const opening = getOpeningStockForDate(pId, selectedGodown);
      const { stockIn, stockOut } = getTodayTransactions(pId, selectedGodown);
      const expected = opening + stockIn - stockOut;
      const systemStock = getSystemStockForProduct(systemStockIndex, pId, selectedGodown);

      const savedItem = sameDayMap?.get(pId);
      const prevItem = prevDayMap?.get(pId);

      const packInfo = getProductPackXMultiplier(prod);
      const currentGodownStock = getProductStockForGodown(prod, selectedGodown);
      const storedPhysicalStock = getStoredPhysicalStockForDate(pId, selectedGodown);

      // O(1) lookup for saved & carry-forward expiries
      const sameDayExp = closingRecordsIndex.sameDayExpiryByProd.get(pId);
      let savedExpiryDates: string[] = [];
      let savedCrossGodownExpiries: string[] = [];
      if (sameDayExp) {
        const exactSorted = normalizeExpiryDateList(Array.from(sameDayExp.exactByGodown.get(gKey) || []));
        const allGSorted = normalizeExpiryDateList(Array.from(sameDayExp.allGodown));
        const specSorted = normalizeExpiryDateList(Array.from(sameDayExp.specific));
        savedCrossGodownExpiries = normalizeExpiryDateList([...exactSorted, ...allGSorted, ...specSorted]);
        if (exactSorted.length > 0) savedExpiryDates = exactSorted;
        else if (gKey === "all" && specSorted.length > 0) savedExpiryDates = specSorted;
        else if (gKey !== "all" && allGSorted.length > 0) savedExpiryDates = allGSorted;
      }
      const prevSavedExpiryDates = closingRecordsIndex.priorSavedExpiryByProd.get(pId) || [];

      // O(1) lookup for recorded inward batch expiries
      const entryExpRec = inwardBatchExpiryIndex.get(pId);
      const gSpecificSet = gKey !== "all" ? entryExpRec?.byGodown.get(gKey) : undefined;
      const baseEntryBatchSet = new Set<string>(
        gSpecificSet && gSpecificSet.size > 0
          ? gSpecificSet
          : entryExpRec
          ? entryExpRec.any
          : []
      );
      for (const d of savedCrossGodownExpiries) {
        const iso = normalizeExpiryToISO(d);
        if (iso) baseEntryBatchSet.add(iso);
      }
      const baseBatchExpiries = Array.from(baseEntryBatchSet).sort();

      const savedList = normalizeExpiryDateList([
        ...(savedExpiryDates.length > 0 ? savedExpiryDates : Array.isArray(savedItem?.expiryDates) ? savedItem.expiryDates : []),
        savedExpiryDates[0] || savedItem?.expiryDate,
      ]);
      const prevList = normalizeExpiryDateList([
        ...(prevSavedExpiryDates.length > 0 ? prevSavedExpiryDates : Array.isArray(prevItem?.expiryDates) ? prevItem.expiryDates : []),
        prevSavedExpiryDates[0] || prevItem?.expiryDate,
      ]);

      let baseExpiryDate = "";
      let baseExpiryDates: string[] = [];
      let baseDisplaySlots: string[] = [""];
      let baseMergedBatchExpiries = baseBatchExpiries;
      if (savedList.length > 0) {
        baseExpiryDate = savedList[0];
        baseExpiryDates = savedList;
        baseDisplaySlots = savedList;
        baseMergedBatchExpiries = normalizeExpiryDateList([...baseBatchExpiries, ...savedList]);
      } else if (baseBatchExpiries.length > 0) {
        baseExpiryDate = baseBatchExpiries[0];
        baseExpiryDates = baseBatchExpiries;
        baseDisplaySlots = baseBatchExpiries;
      } else if (prevList.length > 0) {
        baseExpiryDate = prevList[0];
        baseExpiryDates = prevList;
        baseDisplaySlots = prevList;
        baseMergedBatchExpiries = normalizeExpiryDateList([...baseBatchExpiries, ...prevList]);
      }

      const godownBreakdownList = getProductGodownBreakdown(prod, allGodowns);
      const godownBreakdown: Record<string, number> = {};
      godownBreakdownList.forEach((g) => {
        godownBreakdown[g.code] = g.qty;
      });

      const pricePerUnit = Number(prod.buyPrice) || 0;
      const systemVal = systemStock * pricePerUnit;

      const defaultBatches = resolveAdditivePhysicalBatches({
        storedPhysicalStock,
        packInfo,
        displayExpirySlots: baseDisplaySlots,
        hasManualExpiryOverride: false,
        batchQtyOverrides: undefined,
        savedItem,
      });
      const physical = defaultBatches.totalPhysicalStock;
      const defaultConsumption = Math.max(0, opening + stockIn - physical);
      const variance = roundPhysicalQty(physical - systemStock);
      const varianceVal = variance * pricePerUnit;
      const defaultIsPendingPost = Boolean(
        defaultBatches.hasPendingEntry || (savedItem?.isDraft && (Number(savedItem.pendingAddQty) || 0) > 0)
      );
      const defaultExpiryStatus = getExpiryBadgeStatus(baseExpiryDate, selectedDate);

      const defaultItem = {
        productId: pId,
        productName: prod.name,
        category: prod.category || "General",
        unit: prod.unit || "KG",
        openingStock: opening,
        stockIn,
        stockOut,
        expectedClosing: expected,
        storedPhysicalStock: defaultBatches.storedPhysicalStock,
        pendingAddQty: defaultBatches.totalPendingAddQty,
        hasPendingQtyEntry: defaultBatches.hasPendingEntry,
        currentGodownStock,
        physicalClosing: physical,
        physicalVal: physical * pricePerUnit,
        systemStock,
        systemVal,
        batches: defaultBatches.batches,
        enteredPhysicalQty: defaultBatches.totalEnteredPhysicalQty,
        inputPhysicalQty: defaultBatches.hasPendingEntry ? defaultBatches.totalEnteredPhysicalQty : null,
        unitQty: defaultBatches.totalInputUnitQty,
        inputUnitQty: defaultBatches.hasPendingEntry ? defaultBatches.totalInputUnitQty : null,
        isUnitQtyActive: defaultBatches.isUnitQtyActive,
        packMultiplier: defaultBatches.packMultiplier,
        packSpec: defaultBatches.packSpec,
        consumption: defaultConsumption,
        consumptionVal: defaultConsumption * pricePerUnit,
        variance,
        varianceVal,
        pricePerUnit,
        isPendingPost: defaultIsPendingPost,
        expiryDate: baseExpiryDate,
        expiryDates: baseExpiryDates,
        displayExpirySlots: defaultBatches.batches.map((b) => b.expiryDate),
        batchExpiries: baseMergedBatchExpiries,
        expiryStatus: defaultExpiryStatus,
        godownBreakdown,
        godownBreakdownList,
      };

      return {
        inputKey,
        packInfo,
        savedItem,
        storedPhysicalStock,
        baseDisplaySlots,
        baseBatchExpiries,
        baseExpiryDate,
        baseExpiryDates,
        baseMergedBatchExpiries,
        defaultExpiryStatus,
        defaultItem,
        productNameLower: String(prod.name || "").toLowerCase(),
      };
    });

    // Sort alphabetically ONCE here instead of re-sorting on every search/qty keystroke
    rows.sort((a, b) =>
      String(a.defaultItem.productName || "").localeCompare(String(b.defaultItem.productName || ""), undefined, {
        numeric: true,
        sensitivity: "base",
      })
    );
    return rows;
  }, [
    effectiveProducts,
    selectedDate,
    selectedGodown,
    activeCompanyId,
    allGodowns,
    systemStockIndex,
    closingRecordsIndex,
    inwardBatchExpiryIndex,
    getOpeningStockForDate,
    getTodayTransactions,
    getStoredPhysicalStockForDate,
  ]);

  const reconciliationItems = useMemo(() => {
    const hasAnyQtyOverride = Object.keys(qtyOverrides).length > 0;
    const hasAnyExpiryInput = Object.keys(expiryInputs).length > 0;
    if (!hasAnyQtyOverride && !hasAnyExpiryInput) {
      return baseReconciliationEntries.map((entry) => entry.defaultItem);
    }

    return baseReconciliationEntries.map((entry) => {
      const batchOverride = qtyOverrides[entry.inputKey];
      const hasManualExpiry = Object.prototype.hasOwnProperty.call(expiryInputs, entry.inputKey);
      if (batchOverride === undefined && !hasManualExpiry) {
        return entry.defaultItem;
      }

      const d = entry.defaultItem;
      let expiryDate = entry.baseExpiryDate;
      let expiryDates = entry.baseExpiryDates;
      let displaySlots = entry.baseDisplaySlots;
      let batchExpiries = entry.baseMergedBatchExpiries;
      let expiryStatus = entry.defaultExpiryStatus;

      if (hasManualExpiry) {
        const manualArr = expiryInputs[entry.inputKey];
        const rawSlots = Array.isArray(manualArr) ? manualArr.map((x) => normalizeExpiryToISO(x)) : [""];
        displaySlots = rawSlots.length > 0 ? rawSlots : [""];
        expiryDates = normalizeExpiryDateList(rawSlots);
        expiryDate = expiryDates[0] || "";
        batchExpiries = normalizeExpiryDateList([...entry.baseBatchExpiries, ...expiryDates]);
        expiryStatus = getExpiryBadgeStatus(expiryDate, selectedDate);
      }

      const resolvedBatches = resolveAdditivePhysicalBatches({
        storedPhysicalStock: entry.storedPhysicalStock,
        packInfo: entry.packInfo,
        displayExpirySlots: displaySlots,
        hasManualExpiryOverride: hasManualExpiry,
        batchQtyOverrides: batchOverride,
        savedItem: entry.savedItem,
      });
      const physical = resolvedBatches.totalPhysicalStock;
      const consumption = Math.max(0, d.openingStock + d.stockIn - physical);
      const variance = roundPhysicalQty(physical - d.systemStock);
      const isPendingPost = Boolean(
        resolvedBatches.hasPendingEntry ||
          (entry.savedItem?.isDraft && (Number(entry.savedItem.pendingAddQty) || 0) > 0) ||
          hasManualExpiry
      );

      return {
        ...d,
        storedPhysicalStock: resolvedBatches.storedPhysicalStock,
        pendingAddQty: resolvedBatches.totalPendingAddQty,
        hasPendingQtyEntry: resolvedBatches.hasPendingEntry,
        physicalClosing: physical,
        physicalVal: physical * d.pricePerUnit,
        batches: resolvedBatches.batches,
        enteredPhysicalQty: resolvedBatches.totalEnteredPhysicalQty,
        inputPhysicalQty: resolvedBatches.hasPendingEntry ? resolvedBatches.totalEnteredPhysicalQty : null,
        unitQty: resolvedBatches.totalInputUnitQty,
        inputUnitQty: resolvedBatches.hasPendingEntry ? resolvedBatches.totalInputUnitQty : null,
        isUnitQtyActive: resolvedBatches.isUnitQtyActive,
        packMultiplier: resolvedBatches.packMultiplier,
        packSpec: resolvedBatches.packSpec,
        consumption,
        consumptionVal: consumption * d.pricePerUnit,
        variance,
        varianceVal: variance * d.pricePerUnit,
        isPendingPost,
        expiryDate,
        expiryDates,
        displayExpirySlots: resolvedBatches.batches.map((b) => b.expiryDate),
        batchExpiries,
        expiryStatus,
      };
    });
  }, [baseReconciliationEntries, qtyOverrides, expiryInputs, selectedDate]);

  // Categories are compared and shown in CAPS, so "Spices", "SPICES" and " spices " are the same category.
  const catKey = (c: string | undefined) => String(c || "").trim().toUpperCase();

  // Instant suggestions list for the fast-entry search dropdown (keeps Enter-selection instant)
  const searchFilteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reconciliationItems.filter((item) => {
      if (selectedCategory !== "all" && catKey(item.category) !== selectedCategory) return false;
      if (q && !item.productName.toLowerCase().includes(q)) return false;
      if (expiryFilter === "expired") return item.expiryStatus.status === "expired";
      if (expiryFilter === "soon") return item.expiryStatus.status === "soon" || item.expiryStatus.status === "expired";
      if (expiryFilter === "with_expiry") return Boolean(item.expiryDate);
      if (expiryFilter === "no_expiry") return !item.expiryDate;
      return true;
    });
  }, [reconciliationItems, selectedCategory, searchQuery, expiryFilter]);

  // Deferred filtered list for the large reconciliation table (already pre-sorted A→Z in baseReconciliationEntries)
  const filteredItems = useMemo(() => {
    if (deferredSearchQuery === searchQuery) return searchFilteredItems;
    const q = deferredSearchQuery.trim().toLowerCase();
    return reconciliationItems.filter((item) => {
      if (selectedCategory !== "all" && catKey(item.category) !== selectedCategory) return false;
      if (q && !item.productName.toLowerCase().includes(q)) return false;
      if (expiryFilter === "expired") return item.expiryStatus.status === "expired";
      if (expiryFilter === "soon") return item.expiryStatus.status === "soon" || item.expiryStatus.status === "expired";
      if (expiryFilter === "with_expiry") return Boolean(item.expiryDate);
      if (expiryFilter === "no_expiry") return !item.expiryDate;
      return true;
    });
  }, [reconciliationItems, selectedCategory, deferredSearchQuery, searchQuery, searchFilteredItems, expiryFilter]);

  const visibleTableItems = useMemo(
    () => (filteredItems.length > visibleRowLimit ? filteredItems.slice(0, visibleRowLimit) : filteredItems),
    [filteredItems, visibleRowLimit]
  );

  // Single-pass summary aggregation (replaces 16 separate .reduce/.filter loops)
  const summaryMetrics = useMemo(() => {
    let totalOpeningQty = 0;
    let totalOpeningVal = 0;
    let totalInQty = 0;
    let totalInVal = 0;
    let totalOutQty = 0;
    let totalExpectedQty = 0;
    let totalPhysicalQty = 0;
    let totalSystemQty = 0;
    let totalEnteredPhysicalQty = 0;
    let totalUnitQty = 0;
    let totalPhysicalVal = 0;
    let totalSystemVal = 0;
    let totalDiscrepantCount = 0;
    let expiredCount = 0;
    let expiringSoonCount = 0;
    let expirySetCount = 0;

    for (const i of filteredItems) {
      const opening = i.openingStock || 0;
      const inQty = i.stockIn || 0;
      totalOpeningQty += opening;
      totalOpeningVal += opening * i.pricePerUnit;
      totalInQty += inQty;
      totalInVal += inQty * i.pricePerUnit;
      totalOutQty += i.stockOut || 0;
      totalExpectedQty += i.expectedClosing || 0;
      totalPhysicalQty += i.physicalClosing || 0;
      totalSystemQty += i.systemStock || 0;
      totalEnteredPhysicalQty += i.enteredPhysicalQty || 0;
      if (i.isUnitQtyActive) totalUnitQty += i.unitQty || 0;
      totalPhysicalVal += i.physicalVal;
      totalSystemVal += i.systemVal;
      if (Math.abs(i.variance) > 0.001) totalDiscrepantCount += 1;
      if (i.expiryStatus.status === "expired") expiredCount += 1;
      else if (i.expiryStatus.status === "soon") expiringSoonCount += 1;
      if (i.expiryDate) expirySetCount += 1;
    }

    let pendingPostCount = 0;
    for (const i of reconciliationItems) {
      if (i.isPendingPost) pendingPostCount += 1;
    }

    return {
      totalProds: filteredItems.length,
      totalOpeningQty,
      totalOpeningVal,
      totalInQty,
      totalInVal,
      totalOutQty,
      totalExpectedQty,
      totalPhysicalQty,
      totalSystemQty,
      totalEnteredPhysicalQty,
      totalUnitQty,
      totalPhysicalVal,
      totalSystemVal,
      netVarianceQty: roundPhysicalQty(totalPhysicalQty - totalSystemQty),
      netVarianceVal: totalPhysicalVal - totalSystemVal,
      totalDiscrepantCount,
      pendingPostCount,
      expiredCount,
      expiringSoonCount,
      expirySetCount,
    };
  }, [filteredItems, reconciliationItems]);

  const focusElementAndSelect = useCallback((el: HTMLInputElement | null | undefined) => {
    if (!el || el.disabled) return;
    el.focus();
    try {
      el.select();
    } catch {}
  }, []);

  const focusProductSearch = useCallback(() => {
    setSearchQuery("");
    setProductSuggestionIdx(0);
    setShowProductSuggestions(false);
    setActiveProductId(null);
    requestAnimationFrame(() => {
      const input = productSearchRef.current;
      if (input) {
        input.focus();
        try {
          input.select();
        } catch {}
      }
    });
  }, []);

  const selectProductForEntry = useCallback(
    (target: (typeof reconciliationItems)[number]) => {
      if (!target) return;
      setSearchQuery(target.productName);
      setShowProductSuggestions(false);
      setProductSuggestionIdx(0);
      setActiveProductId(target.productId);

      if (activeCompanyId === "all") {
        toast.warning("All Companies view is read-only. Switch to a specific company branch to update physical stock.");
        return;
      }

      if (selectedGodown === "all") {
        toast.warning("Select a specific godown (e.g. CGD, CGP, CGU, CSD, CSU) first so stock can be stored in that godown.");
        return;
      }

      requestAnimationFrame(() => {
        rowRefs.current[target.productId]?.scrollIntoView({ block: "nearest" });
        const firstStep = getNextPhysicalBatchFocusStep({
          current: "product",
          isUnitQtyActive: target.isUnitQtyActive,
          batchCount: target.batches.length,
        });
        const firstEl =
          firstStep.kind === "unit"
            ? unitInputRefs.current[`${target.productId}::${firstStep.batchIndex}`]
            : firstStep.kind === "physical"
            ? physicalInputRefs.current[`${target.productId}::${firstStep.batchIndex}`]
            : null;
        if (firstEl) {
          focusElementAndSelect(firstEl);
        }
      });
    },
    [activeCompanyId, selectedGodown, focusElementAndSelect]
  );

  const handleProductSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const visibleCount = Math.min(searchFilteredItems.length, 40);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!showProductSuggestions) {
        setShowProductSuggestions(true);
        setProductSuggestionIdx(0);
      } else if (visibleCount > 0) {
        setProductSuggestionIdx((prev) => Math.min(visibleCount - 1, prev + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showProductSuggestions) {
        setShowProductSuggestions(true);
        setProductSuggestionIdx(Math.max(0, visibleCount - 1));
      } else if (visibleCount > 0) {
        setProductSuggestionIdx((prev) => Math.max(0, prev - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (searchFilteredItems.length === 0) {
        toast.error("No matching product found.");
        return;
      }
      const exactHit =
        !showProductSuggestions && searchQuery.trim()
          ? searchFilteredItems.find(
              (it) => it.productName.toLowerCase() === searchQuery.trim().toLowerCase()
            )
          : undefined;
      const safeIdx = Math.min(productSuggestionIdx, Math.max(0, visibleCount - 1));
      const chosen = exactHit || searchFilteredItems[safeIdx] || searchFilteredItems[0];
      if (chosen) {
        selectProductForEntry(chosen);
      }
    } else if (e.key === "Escape") {
      if (showProductSuggestions) {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        setShowProductSuggestions(false);
      }
    }
  };

  const handleAddExpirySlot = useCallback(
    (item: (typeof reconciliationItems)[number], baseSlotsOverride?: string[]) => {
      if (activeCompanyId === "all" || selectedGodown === "all") return;
      const inputKey = makeInputKey(item.productId);
      const currentSlots = baseSlotsOverride ? [...baseSlotsOverride] : item.batches.map((b) => b.expiryDate);
      const nextSlots = [...currentSlots, ""];
      const newIdx = nextSlots.length - 1;
      setExpiryInputs((prev) => ({ ...prev, [inputKey]: nextSlots }));
      setActiveProductId(item.productId);
      // Focus the new batch's Unit Qty (if active) or Physical closing so the user can enter qty & expiry for the new batch
      requestAnimationFrame(() => {
        const nextEl = item.isUnitQtyActive
          ? unitInputRefs.current[`${item.productId}::${newIdx}`]
          : physicalInputRefs.current[`${item.productId}::${newIdx}`];
        focusElementAndSelect(nextEl || expiryInputRefs.current[`${item.productId}::${newIdx}`]);
      });
    },
    [activeCompanyId, selectedDate, selectedGodown, focusElementAndSelect]
  );

  const handleCommitProductEntry = useCallback(
    (
      item: (typeof reconciliationItems)[number],
      validExpiries: string[],
      options?: {
        batchOverridesOverride?: Record<number, PhysicalClosingQtyOverride | null>;
        expirySlotsOverride?: string[];
        silent?: boolean;
        force?: boolean;
      }
    ) => {
      if (activeCompanyId === "all") {
        if (!options?.silent) {
          toast.warning("All Companies view is read-only. Switch to a specific company branch to update stock.");
        }
        return;
      }

      const targetDate = selectedDate;
      const targetGodown = selectedGodown;
      const normalizedTargetGodown =
        targetGodown && targetGodown !== "all" ? normalizePhysicalGodownCode(targetGodown) : "";

      if (!normalizedTargetGodown) {
        if (!options?.silent) {
          toast.warning("Select a specific godown first so physical stock can be stored in that godown.");
        }
        return;
      }

      const inputKey = `${activeCompanyId}::${targetDate}::${targetGodown}::${item.productId}`;
      const packInfo = item.packMultiplier
        ? { multiplier: item.packMultiplier, spec: item.packSpec || "" }
        : null;
      const activeSlots = options?.expirySlotsOverride ?? item.displayExpirySlots;
      const existingBatchMap: Record<number, PhysicalClosingQtyOverride | null> = {};
      item.batches.forEach((b) => {
        if (b.hasQtyEntry) {
          existingBatchMap[b.index] =
            item.isUnitQtyActive && b.inputUnitQty !== null
              ? { source: "unit", value: b.inputUnitQty }
              : { source: "physical", value: b.inputPhysicalQty ?? 0 };
        }
      });
      const effectiveBatchOverrides =
        options?.batchOverridesOverride ??
        (Object.prototype.hasOwnProperty.call(qtyOverrides, inputKey)
          ? { ...existingBatchMap, ...qtyOverrides[inputKey] }
          : existingBatchMap);

      const resolvedBatches = resolveAdditivePhysicalBatches({
        storedPhysicalStock: item.storedPhysicalStock,
        packInfo,
        displayExpirySlots: activeSlots,
        hasManualExpiryOverride: true,
        batchQtyOverrides: effectiveBatchOverrides,
      });

      const pendingAddQty = resolvedBatches.totalPendingAddQty;
      const physicalClosing = resolvedBatches.totalPhysicalStock;
      const consumption = Math.max(0, item.openingStock + item.stockIn - physicalClosing);
      const consumptionVal = consumption * item.pricePerUnit;
      const variance = roundPhysicalQty(physicalClosing - item.systemStock);
      const varianceVal = variance * item.pricePerUnit;
      const primaryExpiry = validExpiries[0] || undefined;
      const mergedBatchExpiries = normalizeExpiryDateList([...item.batchExpiries, ...validExpiries]);
      const savedExpiryBatches: PhysicalExpiryBatchSaved[] = resolvedBatches.batches.map((b) => ({
        expiryDate: b.expiryDate || undefined,
        enteredPhysicalQty: b.inputPhysicalQty ?? 0,
        unitQty: resolvedBatches.isUnitQtyActive ? (b.inputUnitQty ?? 0) : undefined,
        effectiveQty: b.effectiveQty,
      }));

      const sigKey = `${activeCompanyId}::${targetDate}::${normalizedTargetGodown}::${item.productId}`;
      const batchSig = savedExpiryBatches
        .map((b) => `${b.expiryDate || ""}:${b.enteredPhysicalQty ?? 0}:${b.unitQty ?? ""}:${b.effectiveQty ?? 0}`)
        .join(";");
      const sig = `${pendingAddQty}|${physicalClosing}|${validExpiries.join(",")}|${batchSig}`;
      if (!options?.force && lastPersistedSigRef.current[sigKey] === sig) {
        if (!options?.silent) {
          toast.success(
            pendingAddQty > 0
              ? `Saved +${fmtQty(pendingAddQty)} ${item.unit} for ${item.productName} — click Post closing to add to ${getGodownLabel(normalizedTargetGodown)}.`
              : `Saved entry for ${item.productName} — click Post closing to update ${getGodownLabel(normalizedTargetGodown)}.`
          );
        }
        return;
      }
      lastPersistedSigRef.current[sigKey] = sig;

      const itemPayload: DailyClosingStockItem = {
        productId: item.productId,
        productName: item.productName,
        category: item.category,
        unit: item.unit,
        openingStock: item.openingStock,
        stockIn: item.stockIn,
        stockOut: item.stockOut,
        expectedClosing: item.expectedClosing,
        basePhysicalStock: resolvedBatches.storedPhysicalStock,
        pendingAddQty,
        physicalClosing,
        systemStock: item.systemStock,
        enteredPhysicalQty: resolvedBatches.totalEnteredPhysicalQty,
        unitQty: resolvedBatches.isUnitQtyActive ? (resolvedBatches.totalInputUnitQty ?? 0) : undefined,
        packMultiplier: resolvedBatches.packMultiplier ?? undefined,
        packSpec: resolvedBatches.packSpec ?? undefined,
        consumption,
        consumptionVal,
        variance,
        varianceVal,
        pricePerUnit: item.pricePerUnit,
        expiryDate: primaryExpiry,
        expiryDates: validExpiries.length > 0 ? validExpiries : undefined,
        expiryBatches: savedExpiryBatches,
        batchExpiries: mergedBatchExpiries.length > 0 ? mergedBatchExpiries : undefined,
        godownBreakdown: { ...item.godownBreakdown },
        isDraft: true,
      };

      setSavingProductIds((prev) => ({ ...prev, [item.productId]: true }));

      const runSave = async () => {
        try {
          const res = await fetch("/api/features/closing-stocks/item", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
            body: JSON.stringify({
              date: targetDate,
              godownId: normalizedTargetGodown,
              item: itemPayload,
              postedBy: getActorDisplayName(),
              syncGodownStock: false,
            }),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err?.error || res.statusText || "Save failed");
          }
          const data = await res.json();
          if (data?.record) {
            setClosingRecords((prev) => {
              // Replace only matching draft record or same ID — never delete previously posted physical stock history!
              const nextRecords = sortHistoryNewestFirst([
                data.record,
                ...prev.filter(
                  (r) =>
                    r.id !== data.record.id &&
                    !(
                      r.status === "draft" &&
                      r.date === targetDate &&
                      matchesRecordGodown(r.godownId, normalizedTargetGodown)
                    )
                ),
              ]);
              setTimeout(() => {
                try {
                  localStorage.setItem(`company_${activeCompanyId}_daily_closing_stocks`, JSON.stringify(nextRecords));
                  localStorage.setItem("daily_closing_stocks", JSON.stringify(nextRecords));
                } catch {}
              }, 0);
              return nextRecords;
            });
          }

          setLastSavedProductId(item.productId);
          setTimeout(() => {
            setLastSavedProductId((curr) => (curr === item.productId ? null : curr));
          }, 2500);

          if (!options?.silent) {
            toast.success(
              pendingAddQty > 0
                ? `Saved +${fmtQty(pendingAddQty)} ${item.unit} for ${item.productName} (New physical stock: ${fmtQty(physicalClosing)} ${item.unit})${
                    validExpiries.length > 0
                      ? ` · ${validExpiries.length} expiry date${validExpiries.length > 1 ? "s" : ""}`
                      : ""
                  } — click Post closing to add to ${getGodownLabel(normalizedTargetGodown)}.`
                : `Saved entry for ${item.productName}${
                    validExpiries.length > 0
                      ? ` · ${validExpiries.length} expiry date${validExpiries.length > 1 ? "s" : ""}`
                      : ""
                  } — click Post closing to update ${getGodownLabel(normalizedTargetGodown)}.`
            );
          }
        } catch (err: any) {
          delete lastPersistedSigRef.current[sigKey];
          toast.error(`Failed to save entry for ${item.productName}: ${err?.message || "Network error"}`);
        } finally {
          setSavingProductIds((prev) => {
            const next = { ...prev };
            delete next[item.productId];
            return next;
          });
        }
      };

      saveChainRef.current = saveChainRef.current.then(runSave, runSave);
    },
    [activeCompanyId, selectedDate, selectedGodown, qtyOverrides]
  );

  const handleRemoveExpirySlot = useCallback(
    (item: (typeof reconciliationItems)[number], slotIdx: number) => {
      if (activeCompanyId === "all" || selectedGodown === "all") return;
      const inputKey = makeInputKey(item.productId);
      const nextSlots = item.batches.map((b) => b.expiryDate);
      nextSlots.splice(slotIdx, 1);
      const cleanedSlots = nextSlots.length > 0 ? nextSlots : [""];

      // Rebuild per-batch overrides after removing slotIdx so remaining batches keep their exact paired qty
      const nextBatchOverrides: Record<number, PhysicalClosingQtyOverride | null> = {};
      let targetIdx = 0;
      item.batches.forEach((b, oldIdx) => {
        if (oldIdx === slotIdx) return;
        if (b.hasQtyEntry) {
          nextBatchOverrides[targetIdx] =
            item.isUnitQtyActive && b.inputUnitQty !== null
              ? { source: "unit", value: b.inputUnitQty }
              : { source: "physical", value: b.inputPhysicalQty ?? 0 };
        } else {
          nextBatchOverrides[targetIdx] = null;
        }
        targetIdx += 1;
      });
      if (targetIdx === 0) {
        nextBatchOverrides[0] = null;
      }

      setEditingCell((prev) => (prev && prev.key === inputKey ? null : prev));
      setExpiryInputs((prev) => ({
        ...prev,
        [inputKey]: cleanedSlots,
      }));
      setQtyOverrides((prev) => ({
        ...prev,
        [inputKey]: nextBatchOverrides,
      }));
      const validExpiries = normalizeExpiryDateList(cleanedSlots);
      handleCommitProductEntry(item, validExpiries, {
        batchOverridesOverride: nextBatchOverrides,
        expirySlotsOverride: cleanedSlots,
        silent: true,
      });
    },
    [activeCompanyId, selectedDate, selectedGodown, handleCommitProductEntry]
  );

  const handleAutoFillExpected = () => {
    if (activeCompanyId === "all") {
      toast.warning("All Companies view is read-only. Switch to a specific company branch to auto-fill or reconcile stock.");
      return;
    }
    const newOverrides: Record<string, Record<number, PhysicalClosingQtyOverride | null>> = {};
    let filledCount = 0;
    filteredItems.forEach((item) => {
      const remainingToMatchExpected = roundPhysicalQty(item.expectedClosing - item.storedPhysicalStock);
      if (remainingToMatchExpected > 0) {
        filledCount += 1;
        newOverrides[makeInputKey(item.productId)] = {
          0: item.isUnitQtyActive
            ? { source: "unit", value: remainingToMatchExpected }
            : { source: "physical", value: remainingToMatchExpected },
        };
      }
    });
    setEditingCell(null);
    if (filledCount === 0) {
      toast.info("All visible products already meet or exceed expected stock.");
      return;
    }
    setQtyOverrides((prev) => ({ ...prev, ...newOverrides }));
    toast.success(`Filled remaining expected stock difference for ${filledCount} product${filledCount > 1 ? "s" : ""}.`);
  };

  const handlePostClosingStock = async () => {
    if (activeCompanyId === "all") {
      toast.warning("All Companies view is read-only. Switch to a specific company branch to post closing stock.");
      return;
    }
    const normalizedSelectedGodown =
      selectedGodown && selectedGodown !== "all" ? normalizePhysicalGodownCode(selectedGodown) : "";
    if (!normalizedSelectedGodown) {
      toast.warning("Select a specific godown first so entered stock can be stored in that godown.");
      return;
    }
    if (isPostingClosing) return;

    setEditingCell(null);
    setIsPostingClosing(true);

    try {
      // Wait for any in-flight draft item save before posting the final snapshot
      await saveChainRef.current;

      const recordId = `closing-${selectedDate}-${normalizedSelectedGodown}-${Date.now()}`;
      const itemsToSave: DailyClosingStockItem[] = reconciliationItems.map((item) => {
        // Physical stock is strictly add-only (never deducts/reduces godown stock)
        const addedQty = Math.max(0, item.pendingAddQty);
        const nextPhysicalStock = roundPhysicalQty(item.storedPhysicalStock + addedQty);
        const nextGodownStock = roundPhysicalQty(item.currentGodownStock + addedQty);
        const updatedBreakdown = { ...item.godownBreakdown };
        updatedBreakdown[normalizedSelectedGodown] = nextGodownStock;
        // After clicking Post closing, stored physical stock updates into that product row's Opening stock
        const postedOpening = nextPhysicalStock;
        return {
          productId: item.productId,
          productName: item.productName,
          category: item.category,
          unit: item.unit,
          openingStock: postedOpening,
          stockIn: item.stockIn,
          stockOut: item.stockOut,
          expectedClosing: postedOpening + item.stockIn - item.stockOut,
          basePhysicalStock: nextPhysicalStock,
          pendingAddQty: 0,
          physicalClosing: nextPhysicalStock,
          targetGodownStock: nextGodownStock,
          // Preserve systemStock (Purchase/Sales only) so Physical - System = Variance in Closing Logs
          systemStock: item.systemStock,
          enteredPhysicalQty: item.inputPhysicalQty ?? 0,
          unitQty: item.isUnitQtyActive ? (item.inputUnitQty ?? undefined) : undefined,
          packMultiplier: item.packMultiplier ?? undefined,
          packSpec: item.packSpec ?? undefined,
          consumption: item.consumption,
          consumptionVal: item.consumptionVal,
          variance: item.variance,
          varianceVal: item.varianceVal,
          pricePerUnit: item.pricePerUnit,
          expiryDate: item.expiryDate || undefined,
          expiryDates: item.expiryDates.length > 0 ? item.expiryDates : undefined,
          expiryBatches:
            item.batches.some((b) => b.effectiveQty > 0 || Boolean(b.expiryDate))
              ? item.batches
                  .filter((b) => b.effectiveQty > 0 || Boolean(b.expiryDate))
                  .map((b) => ({
                    expiryDate: b.expiryDate || undefined,
                    enteredPhysicalQty: b.inputPhysicalQty ?? 0,
                    unitQty: item.isUnitQtyActive ? (b.inputUnitQty ?? 0) : undefined,
                    effectiveQty: b.effectiveQty,
                  }))
              : undefined,
          batchExpiries: item.batchExpiries.length > 0 ? item.batchExpiries : undefined,
          godownBreakdown: updatedBreakdown,
          isDraft: false,
        };
      });

      const entryItems: PhysicalStockHistoryEntryItem[] = reconciliationItems
        .filter((item) => item.pendingAddQty > 0 || item.hasPendingQtyEntry)
        .map((item) => {
          const addedQty = Math.max(0, item.pendingAddQty);
          const nextPhysicalStock = roundPhysicalQty(item.storedPhysicalStock + addedQty);
          const nextGodownStock = roundPhysicalQty(item.currentGodownStock + addedQty);
          const updatedBreakdown = { ...item.godownBreakdown };
          updatedBreakdown[normalizedSelectedGodown] = nextGodownStock;
          return {
            productId: item.productId,
            productName: item.productName,
            category: item.category,
            unit: item.unit,
            openingStock: item.openingStock,
            addedQty,
            enteredPhysicalQty: item.inputPhysicalQty ?? 0,
            unitQty: item.isUnitQtyActive ? (item.inputUnitQty ?? undefined) : undefined,
            packMultiplier: item.packMultiplier ?? undefined,
            packSpec: item.packSpec ?? undefined,
            physicalClosing: nextPhysicalStock,
            systemStock: item.systemStock,
            variance: item.variance,
            varianceVal: item.varianceVal,
            pricePerUnit: item.pricePerUnit,
            expiryDate: item.expiryDate || undefined,
            expiryDates: item.expiryDates.length > 0 ? item.expiryDates : undefined,
            expiryBatches:
              item.batches.some((b) => b.effectiveQty > 0 || Boolean(b.expiryDate))
                ? item.batches
                    .filter((b) => b.effectiveQty > 0 || Boolean(b.expiryDate))
                    .map((b) => ({
                      expiryDate: b.expiryDate || undefined,
                      enteredPhysicalQty: b.inputPhysicalQty ?? 0,
                      unitQty: item.isUnitQtyActive ? (b.inputUnitQty ?? 0) : undefined,
                      effectiveQty: b.effectiveQty,
                    }))
                : undefined,
            godownBreakdown: updatedBreakdown,
            isDraft: false,
          };
        });
      const totalAddedQty = roundPhysicalQty(entryItems.reduce((sum, it) => sum + (it.addedQty || 0), 0));
      const totalAddedVal = roundPhysicalQty(
        entryItems.reduce((sum, it) => sum + (it.addedQty || 0) * (Number(it.pricePerUnit) || 0), 0)
      );

      if (entryItems.length === 0) {
        toast.info("No pending physical stock items to post. Enter quantities first before clicking Post closing.");
        return;
      }

      const newRecord: DailyClosingStockRecord = {
        id: recordId,
        date: selectedDate,
        companyId: activeCompanyId,
        godownId: normalizedSelectedGodown,
        items: itemsToSave,
        entryItems,
        enteredCount: entryItems.length,
        totalAddedQty,
        totalAddedVal,
        postedAt: new Date().toISOString(),
        postedBy: getActorDisplayName(),
        status: "posted",
      };

      const res = await fetch("/api/features/closing-stocks", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify({
          ...newRecord,
          syncGodownStock: true,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(`Failed to post closing stock to database: ${err?.error || res.statusText}`);
        return;
      }
      const saved = await res.json().catch(() => newRecord);
      setClosingRecords((prev) => {
        // Keep all previously posted entries in Physical Stock History; remove only drafts replaced by this posting
        const updatedRecords = sortHistoryNewestFirst([
          saved,
          ...prev.filter(
            (r) =>
              r.id !== saved.id &&
              !(
                (r.status === "draft" || (Array.isArray(r.items) && r.items.length > 0 && r.items.every((it) => it.isDraft))) &&
                r.date === selectedDate &&
                matchesRecordGodown(r.godownId, normalizedSelectedGodown)
              )
          ),
        ]);
        localStorage.setItem(`company_${activeCompanyId}_daily_closing_stocks`, JSON.stringify(updatedRecords));
        localStorage.setItem("daily_closing_stocks", JSON.stringify(updatedRecords));
        return updatedRecords;
      });

      // Clear local draft overrides for this (company, date, godown) now that everything is posted
      const scopePrefix = `${activeCompanyId}::${selectedDate}::${selectedGodown}::`;
      setQtyOverrides((prev) => {
        const next: Record<string, Record<number, PhysicalClosingQtyOverride | null>> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (!k.startsWith(scopePrefix)) next[k] = v;
        }
        return next;
      });
      setExpiryInputs((prev) => {
        const next: Record<string, string[]> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (!k.startsWith(scopePrefix)) next[k] = v;
        }
        return next;
      });
      lastPersistedSigRef.current = {};

      // Optimistically reflect posted godown stocks while fresh server products refresh
      const nextOptimistic: Record<string, Record<string, number>> = {};
      itemsToSave.forEach((it) => {
        nextOptimistic[it.productId] = {
          [normalizedSelectedGodown]:
            typeof it.targetGodownStock === "number" ? it.targetGodownStock : it.physicalClosing,
        };
      });
      setOptimisticGodownStocks(nextOptimistic);

      await Promise.resolve(onRefresh?.());
      setOptimisticGodownStocks({});

      toast.success(
        saved?.updatedInPlace
          ? `Updated existing ${getGodownLabel(normalizedSelectedGodown)} entry (${formatISOToDDMMYYYY(selectedDate) || selectedDate}) with the updated stock — inputs cleared & ready.`
          : `Posted to ${getGodownLabel(normalizedSelectedGodown)} for ${formatISOToDDMMYYYY(selectedDate) || selectedDate}. Entered qty added to stock & stored as Physical stock; inputs cleared & ready for next entry.`
      );
      focusProductSearch();
    } catch (err: any) {
      setOptimisticGodownStocks({});
      toast.error(`Failed to post closing stock: ${err?.message || "Network error"}`);
    } finally {
      setIsPostingClosing(false);
    }
  };

  // Switch back to Physical Stock tab pre-selected to a pending draft's exact (date, godown)
  const handleResumeDraftRecord = (rec: DailyClosingStockRecord) => {
    if (activeCompanyId === "all") {
      toast.warning("Switch to a specific company branch to continue editing a draft.");
      return;
    }
    const targetGodown = normalizePhysicalGodownCode(rec.godownId);
    if (rec.date) setSelectedDate(rec.date);
    if (targetGodown && targetGodown !== "ALL") setSelectedGodown(targetGodown);
    setSelectedCategory("all");
    setExpiryFilter("all");
    setSearchQuery("");
    setActiveTab("reconciliation");
    toast.info(
      `Resumed draft for ${getGodownLabel(targetGodown || rec.godownId)} (${
        formatISOToDDMMYYYY(rec.date) || rec.date
      }). Continue adding items or click Post closing to complete.`
    );
    requestAnimationFrame(() => {
      productSearchRef.current?.focus();
    });
  };

  // Complete & post a pending Draft directly from History (or after editing it in the Edit modal)
  const handleCompleteDraftRecord = async (
    rec: DailyClosingStockRecord,
    overrideEnteredItems?: EditablePhysicalHistoryItemPayload[]
  ): Promise<boolean> => {
    if (activeCompanyId === "all") {
      toast.warning("All Companies view is read-only. Switch to a specific company branch to complete this draft.");
      return false;
    }
    const targetGodown = normalizePhysicalGodownCode(rec.godownId);
    if (!targetGodown || targetGodown === "ALL") {
      toast.warning("Cannot post a draft without a specific godown.");
      return false;
    }
    if (completingDraftId) return false;

    const targetDate = rec.date || selectedDate;
    setCompletingDraftId(rec.id);

    try {
      await saveChainRef.current;

      const sourceEntered = overrideEnteredItems ?? extractEnteredItemsForRecord(rec);
      const draftByPid = new Map<string, any>();
      for (const it of sourceEntered) {
        if (it?.productId) draftByPid.set(it.productId, it);
      }

      if (draftByPid.size === 0) {
        toast.warning("This draft has no items to post. Use Edit or Resume to add items first.");
        return false;
      }

      const sysIndex = computeSystemStockIndex(entries, targetDate);
      const actorName = getActorDisplayName();

      const itemsToSave: DailyClosingStockItem[] = [];
      const entryItems: PhysicalStockHistoryEntryItem[] = [];

      for (const prod of effectiveProducts || []) {
        if (!prod || !prod.id) continue;
        const pId = prod.id;
        const draftIt = draftByPid.get(pId);
        const addedQty = draftIt ? Math.max(0, resolveItemAddedQty(draftIt)) : 0;
        const storedPhysicalStock = getStoredPhysicalStockForDate(pId, targetGodown, targetDate);
        const currentGodownStock = getProductStockForGodown(prod, targetGodown);
        const nextPhysicalStock = roundPhysicalQty(storedPhysicalStock + addedQty);
        const nextGodownStock = roundPhysicalQty(currentGodownStock + addedQty);
        const { stockIn, stockOut } = getTodayTransactions(pId, targetGodown, targetDate);
        const systemStock = getSystemStockForProduct(sysIndex, pId, targetGodown);
        const pricePerUnit = Number(prod.buyPrice) || Number(draftIt?.pricePerUnit) || 0;
        const variance = roundPhysicalQty(nextPhysicalStock - systemStock);
        const varianceVal = roundPhysicalQty(variance * pricePerUnit);
        const consumption = Math.max(0, storedPhysicalStock + stockIn - nextPhysicalStock);
        const consumptionVal = consumption * pricePerUnit;

        const breakdownList = getProductGodownBreakdown(prod, allGodowns);
        const updatedBreakdown: Record<string, number> = {};
        breakdownList.forEach((g) => {
          updatedBreakdown[g.code] = g.qty;
        });
        updatedBreakdown[targetGodown] = nextGodownStock;

        const packInfo = getProductPackXMultiplier(prod);
        const mult =
          (typeof draftIt?.packMultiplier === "number" && draftIt.packMultiplier > 0
            ? draftIt.packMultiplier
            : packInfo?.multiplier) ?? undefined;
        const spec = draftIt?.packSpec || packInfo?.spec || undefined;

        const savedExpiryLookup = resolveClosingSavedExpiries({
          closingRecords,
          productId: pId,
          selectedDate: targetDate,
          selectedGodown: targetGodown,
          activeCompanyId,
        });
        const draftExpiries = draftIt
          ? normalizeExpiryDateList([
              ...(Array.isArray(draftIt.expiryDates) ? draftIt.expiryDates : []),
              draftIt.expiryDate,
              ...(Array.isArray(draftIt.expiryBatches)
                ? draftIt.expiryBatches.map((b: any) => b?.expiryDate)
                : []),
            ])
          : [];
        const expiryInfo = resolveProductExpiryInfo({
          productId: pId,
          selectedGodown: targetGodown,
          entries,
          manualExpiryDates: draftExpiries.length > 0 ? draftExpiries : undefined,
          hasManualOverride: draftExpiries.length > 0,
          savedExpiryDate: savedExpiryLookup.savedExpiryDate,
          savedExpiryDates: savedExpiryLookup.savedExpiryDates,
          prevSavedExpiryDate: savedExpiryLookup.prevSavedExpiryDate,
          prevSavedExpiryDates: savedExpiryLookup.prevSavedExpiryDates,
          extraBatchExpiries: savedExpiryLookup.savedCrossGodownExpiries,
        });

        const enteredPhyQty = draftIt
          ? typeof draftIt.enteredPhysicalQty === "number"
            ? roundPhysicalQty(draftIt.enteredPhysicalQty)
            : mult
            ? roundPhysicalQty(addedQty / mult)
            : addedQty
          : 0;
        const unitQtyVal =
          draftIt && mult
            ? typeof draftIt.unitQty === "number"
              ? roundPhysicalQty(draftIt.unitQty)
              : addedQty
            : undefined;
        const expiryBatches =
          draftIt && Array.isArray(draftIt.expiryBatches) && draftIt.expiryBatches.length > 0
            ? draftIt.expiryBatches
            : undefined;

        itemsToSave.push({
          productId: pId,
          productName: prod.name,
          category: prod.category || "General",
          unit: prod.unit || "KG",
          openingStock: nextPhysicalStock,
          stockIn,
          stockOut,
          expectedClosing: nextPhysicalStock + stockIn - stockOut,
          basePhysicalStock: nextPhysicalStock,
          pendingAddQty: 0,
          physicalClosing: nextPhysicalStock,
          targetGodownStock: nextGodownStock,
          systemStock,
          enteredPhysicalQty: enteredPhyQty,
          unitQty: unitQtyVal,
          packMultiplier: mult,
          packSpec: spec,
          consumption,
          consumptionVal,
          variance,
          varianceVal,
          pricePerUnit,
          expiryDate: expiryInfo.expiryDate || undefined,
          expiryDates: expiryInfo.expiryDates.length > 0 ? expiryInfo.expiryDates : undefined,
          expiryBatches,
          batchExpiries: expiryInfo.batchExpiries.length > 0 ? expiryInfo.batchExpiries : undefined,
          godownBreakdown: updatedBreakdown,
          isDraft: false,
        });

        if (draftIt && (addedQty > 0 || draftExpiries.length > 0)) {
          entryItems.push({
            productId: pId,
            productName: prod.name,
            category: prod.category || "General",
            unit: prod.unit || "KG",
            openingStock: storedPhysicalStock,
            addedQty,
            enteredPhysicalQty: enteredPhyQty,
            unitQty: unitQtyVal,
            packMultiplier: mult,
            packSpec: spec,
            physicalClosing: nextPhysicalStock,
            systemStock,
            variance,
            varianceVal,
            pricePerUnit,
            expiryDate: expiryInfo.expiryDate || undefined,
            expiryDates: expiryInfo.expiryDates.length > 0 ? expiryInfo.expiryDates : undefined,
            expiryBatches,
            godownBreakdown: updatedBreakdown,
            isDraft: false,
          });
        }
      }

      const totalAddedQty = roundPhysicalQty(
        entryItems.reduce((sum, it) => sum + (it.addedQty || 0), 0)
      );
      const totalAddedVal = roundPhysicalQty(
        entryItems.reduce((sum, it) => sum + (it.addedQty || 0) * (Number(it.pricePerUnit) || 0), 0)
      );

      const newRecord: DailyClosingStockRecord = {
        id: `closing-${targetDate}-${targetGodown}-${Date.now()}`,
        date: targetDate,
        companyId: activeCompanyId,
        godownId: targetGodown,
        items: itemsToSave,
        entryItems,
        enteredCount: entryItems.length,
        totalAddedQty,
        totalAddedVal,
        postedAt: new Date().toISOString(),
        postedBy: actorName,
        status: "posted",
      };

      const res = await fetch("/api/features/closing-stocks", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify({
          ...newRecord,
          syncGodownStock: true,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(`Failed to complete & post draft: ${err?.error || res.statusText}`);
        return false;
      }
      const saved = await res.json().catch(() => newRecord);

      setClosingRecords((prev) => {
        const updatedRecords = sortHistoryNewestFirst([
          saved,
          ...prev.filter(
            (r) =>
              r.id !== saved.id &&
              r.id !== rec.id &&
              !(
                isPhysicalStockRecordDraft(r) &&
                r.date === targetDate &&
                matchesRecordGodown(r.godownId, targetGodown)
              )
          ),
        ]);
        localStorage.setItem(`company_${activeCompanyId}_daily_closing_stocks`, JSON.stringify(updatedRecords));
        localStorage.setItem("daily_closing_stocks", JSON.stringify(updatedRecords));
        return updatedRecords;
      });

      // Clear local draft overrides for this (company, date, godown)
      const scopePrefix = `${activeCompanyId}::${targetDate}::${targetGodown}::`;
      setQtyOverrides((prev) => {
        const next: Record<string, Record<number, PhysicalClosingQtyOverride | null>> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (!k.startsWith(scopePrefix)) next[k] = v;
        }
        return next;
      });
      setExpiryInputs((prev) => {
        const next: Record<string, string[]> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (!k.startsWith(scopePrefix)) next[k] = v;
        }
        return next;
      });
      lastPersistedSigRef.current = {};

      await Promise.resolve(onRefresh?.());
      toast.success(
        saved?.updatedInPlace
          ? `Merged draft into existing ${getGodownLabel(targetGodown)} entry (${formatISOToDDMMYYYY(targetDate) || targetDate}) & synced stock to ${getGodownLabel(targetGodown)}.`
          : `Completed & posted ${getGodownLabel(targetGodown)} (${entryItems.length} items, +${fmtQty(
              totalAddedQty
            )} qty) — stock synced to ${getGodownLabel(targetGodown)}.`
      );
      return true;
    } catch (err: any) {
      toast.error(`Failed to complete draft: ${err?.message || "Network error"}`);
      return false;
    } finally {
      setCompletingDraftId(null);
    }
  };

  // Save edits from the Physical Stock History Edit Modal (Draft OR Posted)
  const handleSaveEditedHistoryRecord = async (
    editedItems: EditablePhysicalHistoryItemPayload[],
    options: { completeDraft: boolean }
  ) => {
    const rec = editingHistoryRecord;
    if (!rec) return;
    if (activeCompanyId === "all") {
      toast.warning("All Companies view is read-only.");
      return;
    }

    setIsSavingHistoryEdit(true);
    try {
      const recIsDraft = isPhysicalStockRecordDraft(rec);
      if (recIsDraft && options.completeDraft) {
        const ok = await handleCompleteDraftRecord(rec, editedItems);
        if (ok) setEditingHistoryRecord(null);
        return;
      }

      const actorName = getActorDisplayName();
      const res = await fetch(`/api/features/closing-stocks/${encodeURIComponent(rec.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify({
          entryItems: editedItems,
          editedBy: actorName,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(`Failed to update entry: ${err?.error || res.statusText}`);
        return;
      }
      const data = await res.json();
      if (data?.record) {
        setClosingRecords((prev) => {
          const updatedRecords = sortHistoryNewestFirst([
            data.record,
            ...prev.filter((r) => r.id !== data.record.id),
          ]);
          localStorage.setItem(`company_${activeCompanyId}_daily_closing_stocks`, JSON.stringify(updatedRecords));
          localStorage.setItem("daily_closing_stocks", JSON.stringify(updatedRecords));
          return updatedRecords;
        });
      }

      // Clear local draft input cache for that (date, godown) so edits reflect immediately
      const targetGodown = normalizePhysicalGodownCode(rec.godownId);
      const scopePrefix = `${activeCompanyId}::${rec.date}::${targetGodown}::`;
      setQtyOverrides((prev) => {
        const next: Record<string, Record<number, PhysicalClosingQtyOverride | null>> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (!k.startsWith(scopePrefix)) next[k] = v;
        }
        return next;
      });
      setExpiryInputs((prev) => {
        const next: Record<string, string[]> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (!k.startsWith(scopePrefix)) next[k] = v;
        }
        return next;
      });
      lastPersistedSigRef.current = {};

      if (!recIsDraft) {
        await Promise.resolve(onRefresh?.());
      }
      setEditingHistoryRecord(null);
      toast.success(
        recIsDraft
          ? `Saved draft edits for ${getGodownLabel(rec.godownId)} (${editedItems.length} items).`
          : `Updated ${getGodownLabel(rec.godownId)} (${formatISOToDDMMYYYY(rec.date) || rec.date}) & synced live godown stock.`
      );
    } catch (err: any) {
      toast.error(`Failed to save edits: ${err?.message || "Network error"}`);
    } finally {
      setIsSavingHistoryEdit(false);
    }
  };

  // Download a single Physical Stock History record as a real Excel (.xlsx) workbook
  const handleDownloadRecordExcel = (rec: DailyClosingStockRecord) => {
    try {
      const { bytes, filename } = buildPhysicalStockRecordXlsx(rec, {
        companyName: activeCompanyName,
        godownLabel: getGodownLabel(rec.godownId),
        postedAtLabel: formatDateTimeDDMMYYYY(rec.postedAt),
      });
      triggerXlsxDownload(bytes, filename);
      toast.success(`Downloaded Excel sheet: ${filename}`);
    } catch (err: any) {
      toast.error(`Excel export failed: ${err?.message || "Unknown error"}`);
    }
  };

  // Download all currently filtered Physical Stock History entries as a multi-sheet Excel (.xlsx) workbook
  const handleDownloadAllHistoryExcel = () => {
    if (filteredPhysicalHistory.length === 0) {
      toast.info("No physical stock history entries to export.");
      return;
    }
    try {
      const { bytes, filename } = buildPhysicalStockHistoryXlsx(filteredPhysicalHistory, {
        companyName: activeCompanyName,
        getGodownLabel,
        formatPostedAt: (iso) => (iso ? formatDateTimeDDMMYYYY(iso) : ""),
      });
      triggerXlsxDownload(bytes, filename);
      toast.success(`Downloaded Excel history (${filteredPhysicalHistory.length} entries): ${filename}`);
    } catch (err: any) {
      toast.error(`Excel export failed: ${err?.message || "Unknown error"}`);
    }
  };

  // Unified Physical Stock Entries History: combines all closing_stocks postings/drafts + any legacy
  // standalone physical_adjustment / physical_stock entries from stock_entries, strictly newest on top.
  const unifiedPhysicalHistory = useMemo<DailyClosingStockRecord[]>(() => {
    const existingKeys = new Set<string>();
    const combined: DailyClosingStockRecord[] = (closingRecords || []).map((rec) => {
      const gNorm = normalizePhysicalGodownCode(rec.godownId || "all");
      existingKeys.add(`${rec.date || ""}::${gNorm}`);
      return {
        ...rec,
        sourceType: "closing_record",
      };
    });

    // Group legacy standalone physical_adjustment stock entries by (date, godown) when no closing_stocks record covers them
    const legacyGroups = new Map<string, StockEntry[]>();
    (entries || []).forEach((e) => {
      if (!e) return;
      const sub = String(e.subType || "").toLowerCase();
      const idStr = String(e.id || "").toLowerCase();
      if (sub !== "physical_adjustment" && sub !== "physical_stock" && !idStr.startsWith("phys_adj_")) return;
      const eDate = (e.date || "").split("T")[0];
      const gNorm = normalizePhysicalGodownCode(e.godown || e.items?.[0]?.godown || "all");
      const groupKey = `${eDate}::${gNorm}`;
      if (existingKeys.has(groupKey)) return;
      const arr = legacyGroups.get(groupKey) || [];
      arr.push(e);
      legacyGroups.set(groupKey, arr);
    });

    legacyGroups.forEach((groupEntries, key) => {
      const [eDate, gNorm] = key.split("::");
      const items: DailyClosingStockItem[] = [];
      const entryItems: PhysicalStockHistoryEntryItem[] = [];
      let totalAddedQty = 0;
      let totalAddedVal = 0;
      let latestPostedAt = "";
      let maxSeq = 0;

      groupEntries.forEach((e) => {
        if (e.createdAt && e.createdAt > latestPostedAt) latestPostedAt = e.createdAt;
        if (typeof e.seqOrder === "number" && e.seqOrder > maxSeq) maxSeq = e.seqOrder;
        const lineItems =
          Array.isArray(e.items) && e.items.length > 0
            ? e.items
            : e.productId
            ? [{ productId: e.productId, godown: e.godown, quantity: e.quantity || 0, pricePerUnit: e.pricePerUnit || 0, expiryDate: e.expiryDate }]
            : [];
        lineItems.forEach((it: any) => {
          const prod = (products || []).find((p) => p && p.id === it.productId);
          const qty = Math.max(0, Number(it.quantity) || 0);
          const price = Number(it.pricePerUnit ?? prod?.buyPrice ?? 0);
          const unit = it.unit || prod?.unit || "unit";
          const prodName = prod?.name || it.productName || "Product";
          totalAddedQty += qty;
          totalAddedVal += qty * price;
          const mappedItem: DailyClosingStockItem = {
            productId: it.productId,
            productName: prodName,
            category: prod?.category || "",
            unit,
            openingStock: 0,
            stockIn: 0,
            stockOut: 0,
            expectedClosing: qty,
            physicalClosing: qty,
            enteredPhysicalQty: qty,
            consumption: 0,
            consumptionVal: 0,
            variance: 0,
            varianceVal: 0,
            pricePerUnit: price,
            expiryDate: it.expiryDate || e.expiryDate || undefined,
            expiryDates: Array.isArray(it.expiryDates) ? it.expiryDates : undefined,
            godownBreakdown: gNorm ? { [gNorm]: qty } : undefined,
            isDraft: false,
          };
          items.push(mappedItem);
          entryItems.push({
            productId: it.productId,
            productName: prodName,
            category: prod?.category || "",
            unit,
            openingStock: 0,
            addedQty: qty,
            enteredPhysicalQty: qty,
            physicalClosing: qty,
            variance: 0,
            varianceVal: 0,
            pricePerUnit: price,
            expiryDate: it.expiryDate || e.expiryDate || undefined,
            expiryDates: Array.isArray(it.expiryDates) ? it.expiryDates : undefined,
            godownBreakdown: gNorm ? { [gNorm]: qty } : undefined,
            isDraft: false,
          });
        });
      });

      combined.push({
        id: `legacy_phys_${eDate}_${gNorm}`,
        date: eDate,
        companyId: activeCompanyId,
        godownId: gNorm || "all",
        items,
        entryItems,
        enteredCount: entryItems.length,
        totalAddedQty: roundPhysicalQty(totalAddedQty),
        totalAddedVal: roundPhysicalQty(totalAddedVal),
        postedAt: latestPostedAt || `${eDate}T00:00:00.000Z`,
        postedBy: "Physical Stock Adjustment",
        seqOrder: maxSeq,
        status: "posted",
        sourceType: "stock_entry",
        refNo: groupEntries[0]?.invoiceNo || `PHY-${eDate.replace(/-/g, "").slice(2)}-${gNorm}`,
      });
    });

    return sortHistoryNewestFirst(combined);
  }, [closingRecords, entries, products, activeCompanyId]);

  const filteredPhysicalHistory = useMemo(() => {
    const ranged = filterHistoryByRange(unifiedPhysicalHistory, historyRange);
    return ranged.filter((rec) => {
      if (historyGodownFilter !== "all" && !matchesRecordGodown(rec.godownId, historyGodownFilter)) {
        return false;
      }
      if (historySearch.trim()) {
        const q = historySearch.toLowerCase().trim();
        const dateStr = `${rec.date || ""} ${formatISOToDDMMYYYY(rec.date || "")}`.toLowerCase();
        const gLabel = getGodownLabel(rec.godownId).toLowerCase();
        const postedBy = String(rec.postedBy || "").toLowerCase();
        const refStr = String(rec.refNo || rec.id || "").toLowerCase();
        const itemsPool = Array.isArray(rec.entryItems) && rec.entryItems.length > 0 ? rec.entryItems : rec.items || [];
        const hasItemMatch = itemsPool.some((it: any) =>
          String(it?.productName || "").toLowerCase().includes(q)
        );
        return dateStr.includes(q) || gLabel.includes(q) || postedBy.includes(q) || refStr.includes(q) || hasItemMatch;
      }
      return true;
    });
  }, [unifiedPhysicalHistory, historyRange, historyGodownFilter, historySearch]);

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
            Enter physical counts and multiple expiry dates, compare{" "}
            <strong className="text-foreground font-medium">Physical stock vs System stock</strong>, and click{" "}
            <strong className="text-foreground font-medium">Post closing</strong> to store stock in the selected godown &amp; log in Physical Stock History.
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
            <History size={14} /> Physical Stock History ({unifiedPhysicalHistory.length})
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
              <span className="text-xs font-medium text-muted-foreground">Physical stock value</span>
              <span className="text-xl font-semibold tabular-nums tracking-[-0.02em] text-primary block">
                {fmt(summaryMetrics.totalPhysicalVal)}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums block">
                {summaryMetrics.totalPhysicalQty.toLocaleString()} units counted
              </span>
            </div>

            <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">System stock value</span>
                <span className="px-1.5 py-0.2 rounded text-[11px] bg-secondary text-muted-foreground border border-border font-medium">
                  IN / OUT
                </span>
              </div>
              <span className="text-xl font-semibold tabular-nums tracking-[-0.02em] text-foreground block">
                {fmt(summaryMetrics.totalSystemVal)}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums block truncate">
                {summaryMetrics.totalSystemQty.toLocaleString()} units (Purchase / Sales)
              </span>
            </div>

            <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Variance &amp; Expiry</span>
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
                  `Qty: ${fmtSignedQty(summaryMetrics.netVarianceQty)} · ${fmtSigned(summaryMetrics.netVarianceVal)}`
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
          <div className="bg-card border border-border p-3.5 rounded-lg flex flex-col xl:flex-row justify-between items-stretch xl:items-end gap-3">
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:flex sm:flex-wrap items-end gap-2.5 sm:gap-3 w-full xl:w-auto min-w-0">
              <div className="min-w-0">
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Reconciliation date
                </label>
                <DDMMYYYYDateInput
                  value={selectedDate}
                  onChange={setSelectedDate}
                  wrapperClassName="w-full sm:w-40"
                  ariaLabel="Reconciliation date"
                  className="w-full px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs tabular-nums font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Godown ({allGodowns.length})
                </label>
                <Select
                  value={selectedGodown}
                  onChange={(e) => setSelectedGodown(e.target.value)}
                  className="w-full sm:w-auto px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="all">All godowns ({allGodowns.length})</option>
                  {allGodowns.map((g) => (
                    <option key={g.code} value={g.code}>
                      {formatGodownOptionLabel(g)}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-medium text-muted-foreground mb-1">Category</label>
                <Select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="w-full sm:w-auto px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="all">All categories</option>
                  {masterCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-medium text-muted-foreground mb-1">Expiry status</label>
                <Select
                  value={expiryFilter}
                  onChange={(e) => setExpiryFilter(e.target.value as any)}
                  className="w-full sm:w-auto px-3 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="all">All expiry status</option>
                  <option value="expired">Expired only</option>
                  <option value="soon">Expiring soon (≤ 30d)</option>
                  <option value="with_expiry">With expiry date</option>
                  <option value="no_expiry">No expiry set</option>
                </Select>
              </div>

              <div
                ref={productSearchWrapRef}
                className="relative col-span-1 min-[360px]:col-span-2 sm:col-span-1 min-w-0"
                {...(showProductSuggestions ? { "data-own-escape": "" } : {})}
              >
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground mb-1">
                  <span>Search / select product</span>
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-primary">
                    <CornerDownLeft size={10} /> Enter
                  </span>
                </label>
                <div className="relative">
                  <input
                    ref={productSearchRef}
                    type="text"
                    autoComplete="off"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setProductSuggestionIdx(0);
                      setShowProductSuggestions(true);
                    }}
                    onFocus={(e) => {
                      setShowProductSuggestions(true);
                      e.currentTarget.select();
                    }}
                    onKeyDown={handleProductSearchKeyDown}
                    placeholder="Type product name & press Enter..."
                    aria-label="Search and select product"
                    className="pl-3 pr-7 py-1.5 bg-input-background border border-border rounded-md text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring w-full sm:w-64"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setSearchQuery("");
                        setProductSuggestionIdx(0);
                        setActiveProductId(null);
                        setShowProductSuggestions(true);
                        productSearchRef.current?.focus();
                      }}
                      title="Clear search"
                      aria-label="Clear product search"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
                {showProductSuggestions && searchFilteredItems.length > 0 && (
                  <ul
                    ref={productDropdownListRef}
                    role="listbox"
                    className="absolute z-40 mt-1 left-0 right-0 sm:right-auto w-full sm:w-80 max-w-[calc(100vw-2rem)] max-h-64 overflow-y-auto overscroll-contain bg-card border border-border rounded-lg shadow-lg py-1 text-xs"
                  >
                    {searchFilteredItems.slice(0, 40).map((it, idx) => {
                      const isHighlighted = idx === Math.min(productSuggestionIdx, Math.min(searchFilteredItems.length, 40) - 1);
                      const godownStock =
                        selectedGodown === "all"
                          ? it.godownBreakdownList.reduce((s, g) => s + g.qty, 0)
                          : it.godownBreakdown[normalizePhysicalGodownCode(selectedGodown)] ?? 0;
                      return (
                        <li
                          key={it.productId}
                          role="option"
                          aria-selected={isHighlighted}
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => setProductSuggestionIdx(idx)}
                          onClick={() => selectProductForEntry(it)}
                          className={`px-3 py-1.5 cursor-pointer flex items-center justify-between gap-2 ${
                            isHighlighted
                              ? "bg-primary text-primary-foreground font-medium"
                              : "text-foreground hover:bg-secondary"
                          }`}
                        >
                          <span className="truncate">{it.productName}</span>
                          <span
                            className={`shrink-0 text-[10px] tabular-nums font-mono ${
                              isHighlighted ? "text-primary-foreground/90" : "text-muted-foreground"
                            }`}
                          >
                            {selectedGodown === "all" ? "All" : normalizePhysicalGodownCode(selectedGodown)}: {godownStock} {it.unit}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 w-full xl:w-auto justify-end flex-wrap">
              {activeCompanyId === "all" ? (
                <div className="px-3 py-1.5 bg-amber-500/10 border border-amber-500/25 rounded-md flex items-center gap-1.5 text-amber-700 dark:text-amber-400 text-xs font-medium">
                  <Lock size={14} /> Read-only view (All companies)
                </div>
              ) : selectedGodown === "all" ? (
                <div className="px-3 py-1.5 bg-amber-500/10 border border-amber-500/25 rounded-md flex items-center gap-1.5 text-amber-700 dark:text-amber-400 text-xs font-medium">
                  <Warehouse size={14} /> Select a godown to store stock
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
                    disabled={isPostingClosing}
                    onClick={handlePostClosingStock}
                    className="px-3.5 py-2 bg-primary text-primary-foreground hover:opacity-95 disabled:opacity-60 text-xs font-medium rounded-md transition-opacity flex items-center gap-1.5 cursor-pointer"
                  >
                    <CircleCheck size={14} />
                    <span>
                      {isPostingClosing
                        ? `Posting to ${getGodownLabel(selectedGodown)}...`
                        : `Post closing & update ${getGodownLabel(selectedGodown)}`}
                    </span>
                    {!isPostingClosing && summaryMetrics.pendingPostCount > 0 && (
                      <span className="px-1.5 py-0.2 rounded bg-primary-foreground/20 text-primary-foreground text-[10px] font-bold tabular-nums">
                        {summaryMetrics.pendingPostCount} pending
                      </span>
                    )}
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
                Opening ({formatISOToDDMMYYYY(selectedDate)}) updates on Post closing · inherits closing ({formatISOToDDMMYYYY(getPreviousDateStr(selectedDate))})
              </span>
            </div>

            {activeCompanyId !== "all" && selectedGodown === "all" && (
              <div className="px-4 py-2 border-b border-amber-500/25 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-amber-800 dark:text-amber-300">
                  All Godowns is a combined summary view. Pick a godown to enter and store stock directly into it:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {allGodowns.map((g) => (
                    <button
                      key={g.code}
                      type="button"
                      onClick={() => setSelectedGodown(g.code)}
                      className="px-2 py-0.5 rounded bg-card hover:bg-primary hover:text-primary-foreground text-foreground border border-amber-500/40 text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      {formatGodownOptionLabel(g)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeCompanyId !== "all" && selectedGodown !== "all" && (
              <div className="px-4 py-1.5 border-b border-border/70 bg-secondary/20 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-foreground">Fast entry:</span>
                  <span>Product</span>
                  <span className="text-primary font-mono">↵</span>
                  <span>Unit Qty <span className="font-mono text-foreground/80">(supports 100+50)</span></span>
                  <span className="text-primary font-mono">↵</span>
                  <span>Physical closing <span className="font-mono text-foreground/80">(supports 20+20)</span></span>
                  <span className="text-primary font-mono">↵</span>
                  <span>Expiry Date(s)</span>
                  <span className="text-primary font-mono">↵</span>
                  <span className="text-primary font-semibold">
                    Saves entry (pending Post closing) &amp; returns to Product — click Post closing to store in {getGodownLabel(selectedGodown)}
                  </span>
                </div>
                <span className="text-[10.5px] text-muted-foreground">
                  Tip: Click <strong className="text-foreground">+</strong> or press <kbd className="px-1 py-0.2 rounded bg-secondary border border-border font-mono text-[10px]">Shift+Enter</kbd> in Expiry Date to add a new expiry date with its own Unit Qty &amp; Physical closing
                </span>
              </div>
            )}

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
                    <th className="px-3 py-2.5 text-center">Unit Qty</th>
                    <th className="px-3 py-2.5 text-center">Physical closing</th>
                    <th className="px-3 py-2.5 min-w-[210px]">Expiry Date(s)</th>
                    <th
                      className="px-3 py-2.5 text-right font-semibold text-foreground"
                      title="Direct physical stock count entered in Physical Stock Entry"
                    >
                      Physical stock
                    </th>
                    <th
                      className="px-3 py-2.5 text-right font-semibold text-foreground"
                      title="Net inward/outward stock from Purchases & Sales (excludes direct physical stock entries)"
                    >
                      System stock
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold text-foreground min-w-[165px]">Variance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {visibleTableItems.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="py-10 px-4 text-center text-muted-foreground text-xs">
                        No products match the selected filters. Adjust godown, category, expiry status, or search query.
                      </td>
                    </tr>
                  ) : (
                    visibleTableItems.map((item) => {
                      const isMatched = Math.abs(item.variance) < 0.001;
                      const isSurplus = item.variance > 0.001;
                      const inputKey = makeInputKey(item.productId);
                      const isActiveRow = activeProductId === item.productId;
                      const isSavingRow = Boolean(savingProductIds[item.productId]);
                      const isJustSaved = lastSavedProductId === item.productId;
                      const isEditingPhysical =
                        editingCell?.key === inputKey && editingCell.field === "physical";
                      const isEditingUnit =
                        editingCell?.key === inputKey && editingCell.field === "unit";
                      const physicalFormulaPreview =
                        isEditingPhysical && hasQtyExpressionOperator(editingCell.raw)
                          ? evaluatePhysicalQtyExpression(editingCell.raw)
                          : null;
                      const unitFormulaPreview =
                        isEditingUnit && hasQtyExpressionOperator(editingCell.raw)
                          ? evaluatePhysicalQtyExpression(editingCell.raw)
                          : null;
                      const buildCurrentBatchOverrides = (): Record<number, PhysicalClosingQtyOverride | null> => {
                        const map: Record<number, PhysicalClosingQtyOverride | null> = {};
                        item.batches.forEach((b) => {
                          if (b.hasQtyEntry) {
                            map[b.index] =
                              item.isUnitQtyActive && b.inputUnitQty !== null
                                ? { source: "unit", value: b.inputUnitQty }
                                : { source: "physical", value: b.inputPhysicalQty ?? 0 };
                          } else {
                            map[b.index] = null;
                          }
                        });
                        return map;
                      };
                      const visibleGodowns =
                        selectedGodown === "all"
                          ? item.godownBreakdownList
                          : item.godownBreakdownList.filter(
                              (g) => g.code === normalizePhysicalGodownCode(selectedGodown)
                            );

                      return (
                        <tr
                          key={item.productId}
                          ref={(el) => {
                            rowRefs.current[item.productId] = el;
                          }}
                          className={`transition-colors align-top ${
                            isActiveRow
                              ? "bg-primary/5 ring-1 ring-inset ring-primary/30"
                              : isJustSaved
                              ? "bg-emerald-500/5"
                              : "hover:bg-secondary/40"
                          }`}
                        >
                          <td className="px-3 py-2.5 font-medium text-foreground">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span>{item.productName}</span>
                              {isSavingRow && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] bg-secondary text-muted-foreground border border-border">
                                  Saving…
                                </span>
                              )}
                              {!isSavingRow && item.isPendingPost && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-medium">
                                  Pending post
                                </span>
                              )}
                              {!isSavingRow && !item.isPendingPost && isJustSaved && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] bg-primary/15 text-primary border border-primary/30 font-medium">
                                  Saved
                                </span>
                              )}
                            </div>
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
                              {fmtQty(item.openingStock)} {item.unit}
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

                          {/* Unit Qty Inputs (paired 1-to-1 with each Expiry Date batch row; active for NxM packs) */}
                          <td className="px-3 py-2.5 text-center">
                            <div className="inline-flex flex-col items-center gap-1.5">
                              {item.batches.map((batch) => {
                                const bIdx = batch.index;
                                const isEditingThisUnit = isEditingUnit && editingCell?.batchIdx === bIdx;
                                if (!item.isUnitQtyActive) {
                                  return (
                                    <div key={`${item.productId}-unit-dis-${bIdx}`} className="h-8 flex items-center justify-center">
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
                                    </div>
                                  );
                                }
                                return (
                                  <div key={`${item.productId}-unit-${bIdx}`} className="h-8 flex items-center justify-center">
                                    <input
                                      ref={(el) => {
                                        unitInputRefs.current[`${item.productId}::${bIdx}`] = el;
                                      }}
                                      type="text"
                                      autoComplete="off"
                                      disabled={isGodownEntryDisabled}
                                      aria-label={`Unit Qty batch ${bIdx + 1} for ${item.productName}`}
                                      placeholder=""
                                      title={
                                        selectedGodown === "all"
                                          ? "Select a specific godown above to enter and store stock"
                                          : `${item.packSpec} (Expiry #${bIdx + 1}): enter Unit Qty to add (e.g. 100+50). Adds into stock & Physical stock on Post closing, then clears.`
                                      }
                                      value={
                                        isEditingThisUnit
                                          ? editingCell.raw
                                          : batch.inputUnitQty !== null
                                          ? String(batch.inputUnitQty)
                                          : ""
                                      }
                                      onFocus={(e) => {
                                        setActiveProductId(item.productId);
                                        setEditingCell({
                                          key: inputKey,
                                          batchIdx: bIdx,
                                          field: "unit",
                                          raw: batch.inputUnitQty !== null ? String(batch.inputUnitQty) : "",
                                          dirty: false,
                                        });
                                        e.currentTarget.select();
                                      }}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        setEditingCell({ key: inputKey, batchIdx: bIdx, field: "unit", raw, dirty: true });
                                        if (!raw.trim()) {
                                          setQtyOverrides((prev) => ({
                                            ...prev,
                                            [inputKey]: { ...(prev[inputKey] || {}), [bIdx]: null },
                                          }));
                                          return;
                                        }
                                        const evaluated = evaluatePhysicalQtyExpression(raw);
                                        if (evaluated !== null) {
                                          setQtyOverrides((prev) => ({
                                            ...prev,
                                            [inputKey]: {
                                              ...(prev[inputKey] || {}),
                                              [bIdx]: { source: "unit", value: evaluated },
                                            },
                                          }));
                                        }
                                      }}
                                      onBlur={() => {
                                        const wasDirty = Boolean(isEditingThisUnit && editingCell?.dirty);
                                        const rawVal = isEditingThisUnit ? editingCell.raw : "";
                                        setEditingCell((prev) =>
                                          prev && prev.key === inputKey && prev.batchIdx === bIdx && prev.field === "unit"
                                            ? null
                                            : prev
                                        );
                                        if (wasDirty) {
                                          const trimmed = rawVal.trim();
                                          const nextMap = buildCurrentBatchOverrides();
                                          if (!trimmed) {
                                            nextMap[bIdx] = null;
                                            setQtyOverrides((prev) => ({
                                              ...prev,
                                              [inputKey]: nextMap,
                                            }));
                                            if (item.hasPendingQtyEntry || item.isPendingPost) {
                                              handleCommitProductEntry(item, item.expiryDates, {
                                                batchOverridesOverride: nextMap,
                                                silent: true,
                                              });
                                            }
                                            return;
                                          }
                                          const evaluated = evaluatePhysicalQtyExpression(rawVal);
                                          const finalVal = evaluated !== null ? evaluated : 0;
                                          nextMap[bIdx] = finalVal > 0 ? { source: "unit", value: finalVal } : null;
                                          setQtyOverrides((prev) => ({ ...prev, [inputKey]: nextMap }));
                                          handleCommitProductEntry(item, item.expiryDates, {
                                            batchOverridesOverride: nextMap,
                                            silent: finalVal <= 0,
                                          });
                                        }
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          e.preventDefault();
                                          if (isEditingThisUnit && editingCell?.dirty) {
                                            const trimmed = editingCell.raw.trim();
                                            const nextMap = buildCurrentBatchOverrides();
                                            if (!trimmed) {
                                              nextMap[bIdx] = null;
                                              setQtyOverrides((prev) => ({ ...prev, [inputKey]: nextMap }));
                                              if (item.hasPendingQtyEntry || item.isPendingPost) {
                                                handleCommitProductEntry(item, item.expiryDates, {
                                                  batchOverridesOverride: nextMap,
                                                  silent: true,
                                                });
                                              }
                                            } else {
                                              const evaluated = evaluatePhysicalQtyExpression(editingCell.raw);
                                              const finalVal = evaluated !== null ? evaluated : 0;
                                              nextMap[bIdx] = finalVal > 0 ? { source: "unit", value: finalVal } : null;
                                              setQtyOverrides((prev) => ({ ...prev, [inputKey]: nextMap }));
                                              handleCommitProductEntry(item, item.expiryDates, {
                                                batchOverridesOverride: nextMap,
                                                silent: true,
                                              });
                                            }
                                          }
                                          setEditingCell(null);
                                          const nextStep = getNextPhysicalBatchFocusStep({
                                            current: "unit",
                                            isUnitQtyActive: item.isUnitQtyActive,
                                            batchIndex: bIdx,
                                            batchCount: item.batches.length,
                                          });
                                          requestAnimationFrame(() => {
                                            if (nextStep.kind === "physical") {
                                              focusElementAndSelect(
                                                physicalInputRefs.current[`${item.productId}::${nextStep.batchIndex}`]
                                              );
                                            } else if (nextStep.kind === "expiry") {
                                              focusElementAndSelect(
                                                expiryInputRefs.current[`${item.productId}::${nextStep.batchIndex}`]
                                              );
                                            }
                                          });
                                        }
                                      }}
                                      className={`w-24 px-2 py-1 bg-input-background border border-primary/40 rounded-md text-center tabular-nums font-semibold text-base sm:text-xs text-primary focus:outline-none focus:ring-2 focus:ring-ring ${
                                        isGodownEntryDisabled ? "opacity-60 cursor-not-allowed bg-secondary/40" : ""
                                      }`}
                                    />
                                  </div>
                                );
                              })}
                              {item.isUnitQtyActive && (
                                unitFormulaPreview !== null ? (
                                  <span className="text-[10px] font-mono font-semibold text-primary tabular-nums leading-tight">
                                    = {unitFormulaPreview}
                                  </span>
                                ) : (
                                  <span
                                    className="text-[10px] text-muted-foreground tabular-nums leading-tight"
                                    title={`Multiplies Physical closing by ${item.packMultiplier} (${item.packSpec})`}
                                  >
                                    {item.batches.length > 1 && item.pendingAddQty > 0
                                      ? `Total: +${fmtQty(item.pendingAddQty)} ${item.unit}`
                                      : `×${item.packMultiplier} ${item.unit}`}
                                  </span>
                                )
                              )}
                            </div>
                          </td>

                          {/* Physical closing Inputs (paired 1-to-1 with each Expiry Date batch row) */}
                          <td className="px-3 py-2.5 text-center">
                            <div className="inline-flex flex-col items-center gap-1.5">
                              {item.batches.map((batch) => {
                                const bIdx = batch.index;
                                const isEditingThisPhysical = isEditingPhysical && editingCell?.batchIdx === bIdx;
                                return (
                                  <div key={`${item.productId}-phy-${bIdx}`} className="h-8 flex items-center justify-center">
                                    <input
                                      ref={(el) => {
                                        physicalInputRefs.current[`${item.productId}::${bIdx}`] = el;
                                      }}
                                      type="text"
                                      autoComplete="off"
                                      disabled={isGodownEntryDisabled}
                                      aria-label={`Physical closing batch ${bIdx + 1} for ${item.productName}`}
                                      placeholder=""
                                      title={
                                        selectedGodown === "all"
                                          ? "Select a specific godown above to enter and store stock"
                                          : `Expiry #${bIdx + 1}: enter qty to add or use + (e.g. 20+20 → 40). Adds into ${getGodownLabel(selectedGodown)} & Physical stock on Post closing, then clears.`
                                      }
                                      value={
                                        isEditingThisPhysical
                                          ? editingCell.raw
                                          : batch.inputPhysicalQty !== null
                                          ? String(batch.inputPhysicalQty)
                                          : ""
                                      }
                                      onFocus={(e) => {
                                        setActiveProductId(item.productId);
                                        setEditingCell({
                                          key: inputKey,
                                          batchIdx: bIdx,
                                          field: "physical",
                                          raw: batch.inputPhysicalQty !== null ? String(batch.inputPhysicalQty) : "",
                                          dirty: false,
                                        });
                                        e.currentTarget.select();
                                      }}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        setEditingCell({ key: inputKey, batchIdx: bIdx, field: "physical", raw, dirty: true });
                                        if (!raw.trim()) {
                                          setQtyOverrides((prev) => ({
                                            ...prev,
                                            [inputKey]: { ...(prev[inputKey] || {}), [bIdx]: null },
                                          }));
                                          return;
                                        }
                                        const evaluated = evaluatePhysicalQtyExpression(raw);
                                        if (evaluated !== null) {
                                          setQtyOverrides((prev) => ({
                                            ...prev,
                                            [inputKey]: {
                                              ...(prev[inputKey] || {}),
                                              [bIdx]: { source: "physical", value: evaluated },
                                            },
                                          }));
                                        }
                                      }}
                                      onBlur={() => {
                                        const wasDirty = Boolean(isEditingThisPhysical && editingCell?.dirty);
                                        const rawVal = isEditingThisPhysical ? editingCell.raw : "";
                                        setEditingCell((prev) =>
                                          prev && prev.key === inputKey && prev.batchIdx === bIdx && prev.field === "physical"
                                            ? null
                                            : prev
                                        );
                                        if (wasDirty) {
                                          const trimmed = rawVal.trim();
                                          const nextMap = buildCurrentBatchOverrides();
                                          if (!trimmed) {
                                            nextMap[bIdx] = null;
                                            setQtyOverrides((prev) => ({ ...prev, [inputKey]: nextMap }));
                                            if (item.hasPendingQtyEntry || item.isPendingPost) {
                                              handleCommitProductEntry(item, item.expiryDates, {
                                                batchOverridesOverride: nextMap,
                                                silent: true,
                                              });
                                            }
                                            return;
                                          }
                                          const evaluated = evaluatePhysicalQtyExpression(rawVal);
                                          const finalVal = evaluated !== null ? evaluated : 0;
                                          nextMap[bIdx] = finalVal > 0 ? { source: "physical", value: finalVal } : null;
                                          setQtyOverrides((prev) => ({ ...prev, [inputKey]: nextMap }));
                                          handleCommitProductEntry(item, item.expiryDates, {
                                            batchOverridesOverride: nextMap,
                                            silent: finalVal <= 0,
                                          });
                                        }
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          e.preventDefault();
                                          if (isEditingThisPhysical && editingCell?.dirty) {
                                            const trimmed = editingCell.raw.trim();
                                            const nextMap = buildCurrentBatchOverrides();
                                            if (!trimmed) {
                                              nextMap[bIdx] = null;
                                              setQtyOverrides((prev) => ({ ...prev, [inputKey]: nextMap }));
                                              if (item.hasPendingQtyEntry || item.isPendingPost) {
                                                handleCommitProductEntry(item, item.expiryDates, {
                                                  batchOverridesOverride: nextMap,
                                                  silent: true,
                                                });
                                              }
                                            } else {
                                              const evaluated = evaluatePhysicalQtyExpression(editingCell.raw);
                                              const finalVal = evaluated !== null ? evaluated : 0;
                                              nextMap[bIdx] = finalVal > 0 ? { source: "physical", value: finalVal } : null;
                                              setQtyOverrides((prev) => ({ ...prev, [inputKey]: nextMap }));
                                              handleCommitProductEntry(item, item.expiryDates, {
                                                batchOverridesOverride: nextMap,
                                                silent: true,
                                              });
                                            }
                                          }
                                          setEditingCell(null);
                                          const nextStep = getNextPhysicalBatchFocusStep({
                                            current: "physical",
                                            isUnitQtyActive: item.isUnitQtyActive,
                                            batchIndex: bIdx,
                                            batchCount: item.batches.length,
                                          });
                                          requestAnimationFrame(() => {
                                            if (nextStep.kind === "unit") {
                                              focusElementAndSelect(
                                                unitInputRefs.current[`${item.productId}::${nextStep.batchIndex}`]
                                              );
                                            } else if (nextStep.kind === "expiry") {
                                              focusElementAndSelect(
                                                expiryInputRefs.current[`${item.productId}::${nextStep.batchIndex}`]
                                              );
                                            }
                                          });
                                        }
                                      }}
                                      className={`w-24 px-2 py-1 bg-input-background border border-border rounded-md text-center tabular-nums font-semibold text-base sm:text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring ${
                                        isGodownEntryDisabled ? "opacity-60 cursor-not-allowed bg-secondary/40" : ""
                                      }`}
                                    />
                                  </div>
                                );
                              })}
                              {physicalFormulaPreview !== null ? (
                                <span className="text-[10px] font-mono font-semibold text-primary tabular-nums leading-tight">
                                  = {physicalFormulaPreview}
                                </span>
                              ) : (
                                item.batches.length > 1 &&
                                item.enteredPhysicalQty > 0 && (
                                  <span className="text-[10px] text-muted-foreground tabular-nums leading-tight">
                                    Total: +{fmtQty(item.enteredPhysicalQty)}
                                  </span>
                                )
                              )}
                            </div>
                          </td>

                          {/* Multiple Expiry Date Inputs (paired 1-to-1 with Unit Qty & Physical closing) + Status Badge */}
                          <td className="px-3 py-2.5">
                            <div className="space-y-1.5">
                              <div className="space-y-1.5">
                                {item.batches.map((batch) => {
                                  const slotIdx = batch.index;
                                  const slotVal = batch.expiryDate;
                                  const slotStatus = getExpiryBadgeStatus(slotVal, selectedDate);
                                  const isLastSlot = slotIdx === item.batches.length - 1;
                                  return (
                                    <div key={`${item.productId}-exp-${slotIdx}`} className="h-8 flex items-center gap-1">
                                      <DDMMYYYYDateInput
                                        inputRef={(el: HTMLInputElement | null) => {
                                          expiryInputRefs.current[`${item.productId}::${slotIdx}`] = el;
                                        }}
                                        disabled={isGodownEntryDisabled}
                                        allowClear
                                        value={slotVal || ""}
                                        wrapperClassName="w-36"
                                        ariaLabel={`Expiry date ${slotIdx + 1} for ${item.productName}`}
                                        onFocus={() => setActiveProductId(item.productId)}
                                        onChange={(val) => {
                                          const nextSlots = item.batches.map((b) => b.expiryDate);
                                          nextSlots[slotIdx] = val;
                                          setExpiryInputs((prev) => ({ ...prev, [inputKey]: nextSlots }));
                                          if (!isGodownEntryDisabled && val !== (slotVal || "")) {
                                            handleCommitProductEntry(item, normalizeExpiryDateList(nextSlots), {
                                              expirySlotsOverride: nextSlots,
                                              silent: true,
                                            });
                                          }
                                        }}
                                        onEnterCommit={(committedIso, e) => {
                                          e.preventDefault();
                                          const nextSlots = item.batches.map((b) => b.expiryDate);
                                          nextSlots[slotIdx] = committedIso;
                                          setExpiryInputs((prev) => ({ ...prev, [inputKey]: nextSlots }));

                                          if (e.shiftKey) {
                                            handleAddExpirySlot(item, nextSlots);
                                            return;
                                          }

                                          const nextStep = getNextPhysicalBatchFocusStep({
                                            current: "expiry",
                                            isUnitQtyActive: item.isUnitQtyActive,
                                            batchIndex: slotIdx,
                                            batchCount: nextSlots.length,
                                          });

                                          if (nextStep.kind === "unit" || nextStep.kind === "physical") {
                                            requestAnimationFrame(() => {
                                              const nextEl =
                                                nextStep.kind === "unit"
                                                  ? unitInputRefs.current[`${item.productId}::${nextStep.batchIndex}`]
                                                  : physicalInputRefs.current[`${item.productId}::${nextStep.batchIndex}`];
                                              focusElementAndSelect(nextEl);
                                            });
                                            return;
                                          }

                                          const validExpiries = normalizeExpiryDateList(nextSlots);
                                          handleCommitProductEntry(item, validExpiries, {
                                            expirySlotsOverride: nextSlots,
                                            silent: false,
                                          });
                                          focusProductSearch();
                                        }}
                                        className={`w-full px-2 py-1 bg-input-background border rounded-md text-xs tabular-nums font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring ${
                                          slotStatus.status === "expired"
                                            ? "border-destructive/60"
                                            : slotStatus.status === "soon"
                                            ? "border-amber-500/60"
                                            : "border-border"
                                        } ${isGodownEntryDisabled ? "opacity-60 cursor-not-allowed bg-secondary/40" : ""}`}
                                      />
                                      {item.batches.length > 1 && !isGodownEntryDisabled && (
                                        <button
                                          type="button"
                                          tabIndex={-1}
                                          onClick={() => handleRemoveExpirySlot(item, slotIdx)}
                                          title="Remove this expiry date & its Unit Qty / Physical closing row"
                                          aria-label={`Remove expiry batch ${slotIdx + 1} for ${item.productName}`}
                                          className="w-6 h-6 shrink-0 inline-flex items-center justify-center rounded border border-border bg-card hover:bg-destructive/10 hover:text-destructive hover:border-destructive/40 text-muted-foreground transition-colors cursor-pointer"
                                        >
                                          <X size={12} />
                                        </button>
                                      )}
                                      {isLastSlot && !isGodownEntryDisabled && (
                                        <button
                                          type="button"
                                          tabIndex={-1}
                                          onClick={() => handleAddExpirySlot(item)}
                                          title="Add new expiry date with its own Unit Qty & Physical closing (Shift+Enter)"
                                          aria-label={`Add another expiry date for ${item.productName}`}
                                          className="w-6 h-6 shrink-0 inline-flex items-center justify-center rounded border border-primary/35 bg-primary/10 hover:bg-primary hover:text-primary-foreground text-primary transition-colors cursor-pointer"
                                        >
                                          <Plus size={12} />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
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
                                {item.expiryDates.length > 1 && (
                                  <span
                                    className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-secondary text-foreground border border-border tabular-nums"
                                    title={`Expiry dates: ${item.expiryDates
                                      .map((d) => formatISOToDDMMYYYY(d))
                                      .join(", ")}`}
                                  >
                                    {item.expiryDates.length} dates
                                  </span>
                                )}
                                {item.batchExpiries.length > Math.max(1, item.expiryDates.length) && (
                                  <span
                                    className="text-[10px] text-muted-foreground underline decoration-dotted cursor-help"
                                    title={`Recorded batch expiry dates: ${item.batchExpiries
                                      .map((d) => formatISOToDDMMYYYY(d))
                                      .join(", ")}`}
                                  >
                                    +{item.batchExpiries.length - Math.max(1, item.expiryDates.length)} batch
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>

                          {/* Physical stock column (stored cumulative physical stock + pending add preview) */}
                          <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                            <div className="font-semibold text-primary">
                              {fmtQty(item.physicalClosing)} {item.unit}
                            </div>
                            <span className="text-[11px] text-muted-foreground block">
                              {fmt(item.physicalVal)}
                            </span>
                            {item.pendingAddQty > 0 && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                +{fmtQty(item.pendingAddQty)} pending
                              </span>
                            )}
                          </td>

                          {/* System stock column (current live godown stock qty + value) */}
                          <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                            <div className="font-semibold">
                              {fmtQty(item.systemStock)} {item.unit}
                            </div>
                            <span className="text-[11px] text-muted-foreground block">
                              {fmt(item.systemVal)}
                            </span>
                          </td>

                          {/* Variance column (LAST): Qty variance + Amount variance */}
                          <td className="px-3 py-2.5 text-right tabular-nums bg-secondary/20">
                            <div className="inline-flex flex-col items-end gap-0.5">
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                  isMatched
                                    ? "bg-primary/10 text-primary border-primary/25"
                                    : isSurplus
                                    ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25"
                                    : "bg-destructive/10 text-destructive border-destructive/25"
                                }`}
                              >
                                {isMatched
                                  ? `0 ${item.unit} (Matched)`
                                  : isSurplus
                                  ? `${fmtSignedQty(item.variance)} ${item.unit} (Surplus)`
                                  : `${fmtSignedQty(item.variance)} ${item.unit} (Deficit)`}
                              </span>
                              <span
                                className={`text-[11px] font-semibold ${
                                  isMatched
                                    ? "text-muted-foreground"
                                    : isSurplus
                                    ? "text-amber-700 dark:text-amber-400"
                                    : "text-destructive"
                                }`}
                              >
                                {fmtSigned(item.varianceVal)}
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                  {filteredItems.length > visibleTableItems.length && (
                    <tr className="bg-secondary/30">
                      <td colSpan={12} className="px-4 py-2.5 text-center text-xs text-muted-foreground">
                        <div className="flex flex-wrap items-center justify-center gap-2.5">
                          <span className="tabular-nums">
                            Showing <strong className="text-foreground">{visibleTableItems.length}</strong> of{" "}
                            <strong className="text-foreground">{filteredItems.length}</strong> products (use Search above for instant entry)
                          </span>
                          <button
                            type="button"
                            onClick={() => setVisibleRowLimit((n) => n + 100)}
                            className="px-2.5 py-1 rounded-md border border-border bg-card hover:bg-secondary text-foreground font-medium cursor-pointer"
                          >
                            Show 100 more
                          </button>
                          <button
                            type="button"
                            onClick={() => setVisibleRowLimit(filteredItems.length)}
                            className="px-2.5 py-1 rounded-md border border-border bg-card hover:bg-secondary text-foreground font-medium cursor-pointer"
                          >
                            Show all ({filteredItems.length})
                          </button>
                        </div>
                      </td>
                    </tr>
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
                    <td className="px-3 py-3 text-center tabular-nums text-primary">
                      <div>
                        {summaryMetrics.totalUnitQty > 0
                          ? `+${summaryMetrics.totalUnitQty.toLocaleString()}`
                          : "—"}
                      </div>
                      <span className="text-[10px] font-normal text-muted-foreground block">
                        Pending add
                      </span>
                    </td>
                    <td className="px-3 py-3 text-center tabular-nums text-foreground">
                      {summaryMetrics.totalEnteredPhysicalQty > 0
                        ? `+${summaryMetrics.totalEnteredPhysicalQty.toLocaleString()}`
                        : "—"}
                    </td>
                    <td className="px-3 py-3 text-left text-[11px] font-medium text-muted-foreground tabular-nums">
                      {summaryMetrics.expirySetCount} / {filteredItems.length} set
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-primary">
                      <div>{summaryMetrics.totalPhysicalQty.toLocaleString()}</div>
                      <span className="text-[11px] font-medium text-muted-foreground block">
                        {fmt(summaryMetrics.totalPhysicalVal)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-foreground">
                      <div>{summaryMetrics.totalSystemQty.toLocaleString()}</div>
                      <span className="text-[11px] font-medium text-muted-foreground block">
                        {fmt(summaryMetrics.totalSystemVal)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums border-l border-border">
                      <div className="inline-flex flex-col items-end gap-0.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold border ${
                            Math.abs(summaryMetrics.netVarianceQty) < 0.001 && Math.abs(summaryMetrics.netVarianceVal) < 0.01
                              ? "bg-primary/10 text-primary border-primary/25"
                              : summaryMetrics.netVarianceVal >= 0
                              ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25"
                              : "bg-destructive/10 text-destructive border-destructive/25"
                          }`}
                        >
                          {Math.abs(summaryMetrics.netVarianceQty) < 0.001
                            ? "0 (Matched)"
                            : `${fmtSignedQty(summaryMetrics.netVarianceQty)} qty`}
                        </span>
                        <span className="text-xs font-semibold text-foreground">
                          {fmtSigned(summaryMetrics.netVarianceVal)}
                        </span>
                      </div>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Quick Recent Physical Stock History Preview (Newest on Top) */}
          <div className="bg-card border border-border rounded-lg p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <History size={15} className="text-primary" />
                <span>Recent Physical Stock Entries History ({unifiedPhysicalHistory.length})</span>
                <span className="text-[10px] font-normal text-muted-foreground">Newest on top</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("history")}
                className="px-2.5 py-1 rounded-md border border-border bg-secondary hover:bg-secondary/80 text-foreground text-[11px] font-semibold cursor-pointer"
              >
                Open Full History ({unifiedPhysicalHistory.length})
              </button>
            </div>
            {unifiedPhysicalHistory.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2">
                No physical stock entries posted yet. Enter counts above and click <strong className="text-foreground">Post closing</strong> to save your first entry to history.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-border/60 border border-border/60 rounded-md">
                {unifiedPhysicalHistory.slice(0, 10).map((rec) => {
                  const enteredList =
                    Array.isArray(rec.entryItems) && rec.entryItems.length > 0
                      ? rec.entryItems
                      : (rec.items || []).filter(
                          (it) =>
                            (Number(it.enteredPhysicalQty) || 0) > 0 ||
                            (Number(it.unitQty) || 0) > 0 ||
                            (Number(it.pendingAddQty) || 0) > 0
                        );
                  const addedQtyTotal =
                    typeof rec.totalAddedQty === "number" && rec.totalAddedQty > 0
                      ? rec.totalAddedQty
                      : enteredList.reduce(
                          (s, it: any) =>
                            s + (Number(it.addedQty ?? it.unitQty ?? it.enteredPhysicalQty ?? 0) || 0),
                          0
                        );
                  const isDraftRec = rec.status === "draft" || (rec.items || []).some((i) => i.isDraft);
                  return (
                    <div
                      key={rec.id}
                      onClick={() => {
                        setActiveTab("history");
                        setExpandedLogId(rec.id);
                      }}
                      className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-secondary/40 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-2 flex-wrap tabular-nums">
                        <span className="font-semibold text-foreground">{formatISOToDDMMYYYY(rec.date) || rec.date}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-primary/10 text-primary border border-primary/25">
                          {getGodownLabel(rec.godownId)}
                        </span>
                        <span className="text-muted-foreground">
                          {enteredList.length > 0
                            ? `${enteredList.length} entered item${enteredList.length === 1 ? "" : "s"}`
                            : `${rec.items?.length || 0} monitored items`}
                        </span>
                        {addedQtyTotal > 0 && (
                          <span className="font-semibold text-primary">+{fmtQty(addedQtyTotal)} qty</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap tabular-nums">
                        <span className="text-[11px] text-muted-foreground">{formatDateTimeDDMMYYYY(rec.postedAt)}</span>
                        {isDraftRec && activeCompanyId !== "all" && (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleResumeDraftRecord(rec);
                              }}
                              className="px-2 py-0.5 rounded text-[10px] font-semibold border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Play size={10} /> Resume
                            </button>
                            <button
                              type="button"
                              disabled={completingDraftId === rec.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleCompleteDraftRecord(rec);
                              }}
                              className="px-2 py-0.5 rounded text-[10px] font-semibold bg-primary text-primary-foreground hover:opacity-95 disabled:opacity-60 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CircleCheck size={10} />
                              {completingDraftId === rec.id ? "Posting..." : "Complete & Post"}
                            </button>
                          </>
                        )}
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                            isDraftRec
                              ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25"
                              : "bg-primary/10 text-primary border-primary/25"
                          }`}
                        >
                          {isDraftRec ? "Draft" : "Posted"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === "history" && (
        <div className="bg-card border border-border rounded-lg p-4 space-y-4">
          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 border-b border-border pb-3">
            <div>
              <h3 className="font-semibold text-sm text-foreground flex items-center gap-2">
                <History size={16} className="text-primary" /> Physical Stock Entries History ({filteredPhysicalHistory.length})
              </h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Every physical stock entry &amp; daily closing log — newest on top, scrollable across 3+ months of history.
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {HISTORY_RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setHistoryRange(opt.value)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                    historyRange === opt.value
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-secondary/40 text-muted-foreground border-border hover:bg-secondary"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              <button
                type="button"
                disabled={filteredPhysicalHistory.length === 0}
                onClick={handleDownloadAllHistoryExcel}
                title="Download all visible physical stock history entries as an Excel (.xlsx) workbook"
                className="px-2.5 py-1 rounded-md text-[11px] font-semibold border border-emerald-600/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 disabled:opacity-45 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileSpreadsheet size={13} />
                <Download size={11} />
                <span>Download Excel</span>
              </button>
            </div>
          </div>

          {/* Pending Drafts Action Banner */}
          {(() => {
            const pendingDrafts = filteredPhysicalHistory.filter((r) => isPhysicalStockRecordDraft(r));
            if (pendingDrafts.length === 0) return null;
            return (
              <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                  <AlertTriangle size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    <strong className="font-semibold">
                      {pendingDrafts.length} draft {pendingDrafts.length === 1 ? "entry is" : "entries are"} pending post
                    </strong>{" "}
                    ({pendingDrafts.map((d) => getGodownLabel(d.godownId)).join(", ")}). Click{" "}
                    <strong className="font-semibold">Complete &amp; Post</strong> to sync stock to the godown, or{" "}
                    <strong className="font-semibold">Resume Entry</strong> / <strong className="font-semibold">Edit</strong> to add or adjust items first.
                  </span>
                </div>
              </div>
            );
          })()}

          {/* Search & Godown Filter Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={14} className="absolute left-3 top-2.5 text-muted-foreground" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search physical stock history by product, godown, date, posted by..."
                className="w-full pl-9 pr-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <Select
              value={historyGodownFilter}
              onChange={(e) => setHistoryGodownFilter(e.target.value)}
              className="px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold sm:w-52"
            >
              <option value="all">All Godowns</option>
              {allGodowns.map((g) => (
                <option key={g.code} value={g.code}>
                  {formatGodownOptionLabel(g)}
                </option>
              ))}
            </Select>
          </div>

          {filteredPhysicalHistory.length === 0 ? (
            <div className="py-12 px-4 text-center text-muted-foreground text-xs space-y-1.5">
              <Boxes size={28} className="mx-auto opacity-35 mb-1.5" />
              <p className="font-semibold text-foreground text-sm">
                {unifiedPhysicalHistory.length === 0
                  ? "No physical stock entries posted yet"
                  : "No physical stock entries match the active search or date filter"}
              </p>
              <p>
                Switch to the Physical Stock tab, enter physical counts and expiry dates, and click Post closing to log your physical stock entry.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[70vh] overflow-y-auto pr-1">
              {filteredPhysicalHistory.map((rec) => {
                const isExpanded = expandedLogId === rec.id;
                const enteredOnlyItems: any[] =
                  Array.isArray(rec.entryItems) && rec.entryItems.length > 0
                    ? rec.entryItems
                    : (rec.items || []).filter(
                        (i) =>
                          (Number(i.enteredPhysicalQty) || 0) > 0 ||
                          (Number(i.unitQty) || 0) > 0 ||
                          (Number(i.pendingAddQty) || 0) > 0
                      );
                const hasFilteredEntered = enteredOnlyItems.length > 0 && enteredOnlyItems.length < (rec.items?.length || 0);
                const showAllProducts = Boolean(showAllProductsInLogId[rec.id]) || enteredOnlyItems.length === 0;
                const displayItems = showAllProducts ? rec.items || [] : enteredOnlyItems;
                const withExpiryCount = (rec.items || []).filter((i) => Boolean(i.expiryDate)).length;
                const totalAddedQty =
                  typeof rec.totalAddedQty === "number" && rec.totalAddedQty > 0
                    ? rec.totalAddedQty
                    : enteredOnlyItems.reduce(
                        (sum, it: any) => sum + (Number(it.addedQty ?? it.unitQty ?? it.enteredPhysicalQty ?? 0) || 0),
                        0
                      );
                const totalAddedVal =
                  typeof rec.totalAddedVal === "number" && rec.totalAddedVal > 0
                    ? rec.totalAddedVal
                    : enteredOnlyItems.reduce(
                        (sum, it: any) =>
                          sum +
                          (Number(it.addedQty ?? it.unitQty ?? it.enteredPhysicalQty ?? 0) || 0) *
                            (Number(it.pricePerUnit) || 0),
                        0
                      );
                const isDraftRec = isPhysicalStockRecordDraft(rec);
                const canEditRec = activeCompanyId !== "all" && rec.sourceType !== "stock_entry";
                return (
                  <div
                    key={rec.id}
                    className={`p-3.5 border rounded-lg space-y-2 text-xs ${
                      isDraftRec
                        ? "bg-amber-500/[0.04] border-amber-500/45"
                        : "bg-secondary/35 border-border"
                    }`}
                  >
                    <div className="flex flex-wrap justify-between items-center gap-2 border-b border-border/70 pb-2">
                      <div className="flex items-center gap-2 font-semibold text-foreground tabular-nums flex-wrap">
                        <Calendar size={14} className="text-primary" />
                        <span>Date: {formatISOToDDMMYYYY(rec.date) || rec.date}</span>
                        <span className="text-[11px] font-medium px-2 py-0.5 bg-primary/10 text-primary border border-primary/25 rounded">
                          {getGodownLabel(rec.godownId)}
                        </span>
                        {rec.refNo && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 bg-card border border-border rounded text-muted-foreground">
                            {rec.refNo}
                          </span>
                        )}
                        {totalAddedQty > 0 && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 rounded">
                            +{fmtQty(totalAddedQty)} added{totalAddedVal > 0 ? ` (${fmt(totalAddedVal)})` : ""}
                          </span>
                        )}
                        {rec.editedAt && (
                          <span
                            className="text-[10px] font-medium px-1.5 py-0.5 bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/25 rounded"
                            title={`Edited: ${formatDateTimeDDMMYYYY(rec.editedAt)}${rec.editedBy ? ` by ${rec.editedBy}` : ""}`}
                          >
                            Edited
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs text-muted-foreground tabular-nums mr-1">
                          {isDraftRec ? "Saved" : "Posted"}: {formatDateTimeDDMMYYYY(rec.postedAt)}{rec.postedBy ? ` · ${rec.postedBy}` : ""}
                        </span>

                        {isDraftRec && activeCompanyId !== "all" && (
                          <>
                            <button
                              type="button"
                              disabled={completingDraftId === rec.id}
                              onClick={() => void handleCompleteDraftRecord(rec)}
                              title={`Complete this draft and add its stock to ${getGodownLabel(rec.godownId)}`}
                              className="px-2.5 py-1 rounded bg-primary text-primary-foreground hover:opacity-95 disabled:opacity-60 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CircleCheck size={12} />
                              {completingDraftId === rec.id ? "Posting..." : "Complete & Post"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResumeDraftRecord(rec)}
                              title={`Open ${getGodownLabel(rec.godownId)} (${formatISOToDDMMYYYY(rec.date) || rec.date}) in Physical Stock tab to continue entering items`}
                              className="px-2 py-1 rounded border border-amber-500/45 bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Play size={11} />
                              Resume
                            </button>
                          </>
                        )}

                        {canEditRec && (
                          <button
                            type="button"
                            onClick={() => setEditingHistoryRecord(rec)}
                            title={
                              isDraftRec
                                ? "Edit items, quantities, or expiry dates in this draft"
                                : "Edit items, quantities, or expiry dates and update godown stock"
                            }
                            className="px-2 py-1 rounded border border-border bg-card hover:bg-secondary text-foreground text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil size={11} className="text-primary" />
                            Edit
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDownloadRecordExcel(rec)}
                          title={`Download ${getGodownLabel(rec.godownId)} (${formatISOToDDMMYYYY(rec.date) || rec.date}) as an Excel (.xlsx) sheet`}
                          className="px-2 py-1 rounded border border-emerald-600/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileSpreadsheet size={12} />
                          Excel
                        </button>

                        <button
                          type="button"
                          onClick={() => setExpandedLogId(isExpanded ? null : rec.id)}
                          className="px-2 py-1 rounded border border-border bg-card hover:bg-secondary text-foreground text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          {isExpanded
                            ? "Hide items"
                            : enteredOnlyItems.length > 0
                            ? `View ${enteredOnlyItems.length} entered item${enteredOnlyItems.length === 1 ? "" : "s"}`
                            : `View items (${rec.items?.length || 0})`}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs tabular-nums pt-1">
                      <div>
                        Entered items:{" "}
                        <strong className="text-foreground">
                          {Array.isArray(rec.entryItems)
                            ? rec.entryItems.length
                            : enteredOnlyItems.length > 0
                            ? enteredOnlyItems.length
                            : rec.items?.length || 0}
                        </strong>
                        {hasFilteredEntered && (
                          <span className="text-muted-foreground"> / {rec.items?.length || 0}</span>
                        )}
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
                        Status:{" "}
                        {rec.status === "draft" || (rec.items || []).some((i) => i.isDraft) ? (
                          <strong className="text-amber-700 dark:text-amber-400">Draft (Pending Post)</strong>
                        ) : (
                          <strong className="text-primary">Posted &amp; synced to godown</strong>
                        )}
                      </div>
                    </div>

                    {isExpanded && displayItems.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        {hasFilteredEntered && (
                          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                            <span>
                              Showing {showAllProducts ? `all ${rec.items.length} monitored products` : `${enteredOnlyItems.length} physical stock entries recorded in this post`}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setShowAllProductsInLogId((prev) => ({ ...prev, [rec.id]: !showAllProducts }))
                              }
                              className="text-primary hover:underline font-semibold cursor-pointer"
                            >
                              {showAllProducts
                                ? `Show entered items only (${enteredOnlyItems.length})`
                                : `Show all monitored products (${rec.items.length})`}
                            </button>
                          </div>
                        )}
                        <div className="border border-border rounded-md overflow-x-auto max-h-96 overflow-y-auto bg-card">
                        <table className="w-full text-left text-[11px] border-collapse">
                          <thead className="bg-secondary/60 border-b border-border text-muted-foreground sticky top-0 z-10">
                            <tr>
                              <th className="px-2.5 py-2">Product</th>
                              <th className="px-2.5 py-2">Godowns</th>
                              <th className="px-2.5 py-2 text-right">Opening</th>
                              <th className="px-2.5 py-2 text-right">Unit Qty</th>
                              <th className="px-2.5 py-2 text-right">Physical Entered</th>
                              <th className="px-2.5 py-2">Expiry Date</th>
                              <th className="px-2.5 py-2 text-right">Physical stock</th>
                              <th className="px-2.5 py-2 text-right">System stock</th>
                              <th className="px-2.5 py-2 text-right">Variance (Qty &amp; Amt)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/60 tabular-nums">
                            {displayItems.map((it: any) => {
                              const gEntries = it.godownBreakdown ? Object.entries(it.godownBreakdown) : [];
                              const sysQty =
                                typeof it.systemStock === "number" ? it.systemStock : it.expectedClosing;
                              const varAmt =
                                typeof it.varianceVal === "number"
                                  ? it.varianceVal
                                  : (it.variance || 0) * (Number(it.pricePerUnit) || 0);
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
                                              Number(qty) > 0
                                                ? "bg-primary/10 text-foreground border-primary/25 font-medium"
                                                : "bg-secondary/40 text-muted-foreground border-border/60"
                                            }`}
                                          >
                                            {code}: {String(qty)}
                                          </span>
                                        ))}
                                      </div>
                                    ) : (
                                      <span className="text-muted-foreground">{getGodownLabel(rec.godownId)}</span>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right">{it.openingStock}</td>
                                  <td className="px-2.5 py-1.5 text-right font-semibold text-primary">
                                    {typeof it.unitQty === "number" && it.packMultiplier ? (
                                      <span title={`×${it.packMultiplier} (${it.packSpec || ""})`}>
                                        {it.unitQty}
                                      </span>
                                    ) : (
                                      <span className="text-muted-foreground font-normal">—</span>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right font-semibold">
                                    {typeof it.addedQty === "number" && it.addedQty > 0
                                      ? `+${fmtQty(it.addedQty)}`
                                      : typeof it.enteredPhysicalQty === "number"
                                      ? it.enteredPhysicalQty
                                      : it.physicalClosing}
                                  </td>
                                  <td className="px-2.5 py-1.5">
                                    {(() => {
                                      const batchesWithData = Array.isArray(it.expiryBatches)
                                        ? it.expiryBatches.filter((b: any) => Boolean(b?.expiryDate) || (b?.effectiveQty || 0) > 0)
                                        : [];
                                      if (batchesWithData.length > 0 && batchesWithData.some((b: any) => Boolean(b.expiryDate))) {
                                        return (
                                          <div className="flex flex-wrap gap-1">
                                            {batchesWithData.map((b: any, bIdx: number) => {
                                              if (!b.expiryDate) return null;
                                              const st = getExpiryBadgeStatus(b.expiryDate, rec.date);
                                              return (
                                                <span
                                                  key={`${b.expiryDate}-${bIdx}`}
                                                  className={`inline-block px-1.5 py-0.2 rounded border text-[10px] font-medium ${
                                                    st.status === "expired"
                                                      ? "bg-destructive/15 text-destructive border-destructive/30"
                                                      : st.status === "soon"
                                                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                                                      : "bg-primary/10 text-primary border-primary/25"
                                                  }`}
                                                >
                                                  {formatISOToDDMMYYYY(b.expiryDate)}
                                                  {(b.effectiveQty || 0) > 0 ? ` (${fmtQty(b.effectiveQty!)})` : ""}
                                                </span>
                                              );
                                            })}
                                          </div>
                                        );
                                      }
                                      const logExpiries = normalizeExpiryDateList([
                                        ...(Array.isArray(it.expiryDates) ? it.expiryDates : []),
                                        it.expiryDate,
                                      ]);
                                      if (logExpiries.length === 0) {
                                        return <span className="text-muted-foreground">—</span>;
                                      }
                                      return (
                                        <div className="flex flex-wrap gap-1">
                                          {logExpiries.map((expIso) => {
                                            const st = getExpiryBadgeStatus(expIso, rec.date);
                                            return (
                                              <span
                                                key={expIso}
                                                className={`inline-block px-1.5 py-0.2 rounded border text-[10px] font-medium ${
                                                  st.status === "expired"
                                                    ? "bg-destructive/15 text-destructive border-destructive/30"
                                                    : st.status === "soon"
                                                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                                                    : "bg-primary/10 text-primary border-primary/25"
                                                }`}
                                              >
                                                {formatISOToDDMMYYYY(expIso)}
                                              </span>
                                            );
                                          })}
                                        </div>
                                      );
                                    })()}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right font-semibold text-primary">
                                    <div>{fmtQty(it.physicalClosing)} {it.unit}</div>
                                    <span className="text-[10px] text-muted-foreground font-normal">
                                      {fmt(it.physicalClosing * (Number(it.pricePerUnit) || 0))}
                                    </span>
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right font-semibold">
                                    <div>{fmtQty(sysQty)} {it.unit}</div>
                                    <span className="text-[10px] text-muted-foreground font-normal">
                                      {fmt(sysQty * (Number(it.pricePerUnit) || 0))}
                                    </span>
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right">
                                    <div className="font-semibold">{fmtSignedQty(it.variance)} {it.unit}</div>
                                    <span className="text-[10px] text-muted-foreground">
                                      {fmtSigned(varAmt)}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {editingHistoryRecord && (
        <PhysicalStockEditModal
          record={editingHistoryRecord}
          godownLabel={getGodownLabel(editingHistoryRecord.godownId)}
          products={effectiveProducts}
          isSubmitting={isSavingHistoryEdit || completingDraftId === editingHistoryRecord.id}
          onClose={() => {
            if (!isSavingHistoryEdit && !completingDraftId) {
              setEditingHistoryRecord(null);
            }
          }}
          onSaveEdits={handleSaveEditedHistoryRecord}
        />
      )}
    </div>
  );
}

export default ClosingStockPage;
