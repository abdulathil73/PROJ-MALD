import { useState, useEffect, useMemo, useRef, Fragment, Suspense, useCallback } from "react";
import {
  Lock, LogOut, RefreshCw, X
} from "lucide-react";
import { Toaster, toast } from "sonner";
import type { Godown, Product, Customer, Supplier, InvoiceItem, StockEntry, Voucher, SpoilageRecord } from "./types";
import { isRemovedProduct, unblacklistProduct, unblacklistProducts } from "./utils/storageBootstrap";
import { getPackingMultiplier, roundStockQty } from "./packingUtils";
import {
  PRECONFIGURED_COMPANIES, ALL_COMPANIES_OBJECT, getCompanyGodowns, getStockEntrySubTotal, getStockEntryGrandTotal, isFinancialEntry, CATEGORIES, fmtAmount, formatDDMMYYYY, NAV_ITEMS
} from "./utils/appUtils";
import {
  SALES_BILL_HOLD_DURATION_MS,
  computeHeldStockSummary,
  getQuotationRefNo,
  isQuotationEntry,
  matchesQuotationIdentifier,
  normalizeHoldGodown,
} from "./utils/quotationHoldUtils";
import {
  evaluateCustomerCreditLimit,
  normalizeCreditPartnerKey,
} from "./utils/creditLimitUtils";
import { getNormalizedEntryPayments } from "./utils/splitPaymentUtils";
import { areEntriesLinkedForDelivery } from "./utils/deliveryPhotoUtils";
import {
  getStockTransferLegStatus,
  type StockTransferDestinationStatus,
  type StockTransferSourceStatus,
} from "./utils/stockTransferStatus";
import PageErrorBoundary from "./components/PageErrorBoundary";

import "./utils/storageBootstrap";
import Sidebar from "./components/layout/Sidebar";
import TopHeader from "./components/layout/TopHeader";
import IntroSplashScreen from "./pages/IntroSplashScreen";
import { formatAccessDate, isOwnerAccount } from "./utils/userAccess";
import { notifyMasterLedgersUpdated } from "./utils/masterLedgers";
import {
  convertVisibleInputsToUppercase,
  installGlobalUppercaseListener,
  readStoredUppercaseMode,
  writeStoredUppercaseMode,
} from "./utils/uppercaseMode";
import {
  findDuplicateGstMatches,
  formatDuplicateGstWarningMessage,
  normalizePartnerCountry,
} from "./utils/partnerGstUtils";
import {
  formatLiveSyncToastMessage,
  installLiveSyncFetchHeaders,
  subscribeLiveSync,
  type LiveSyncResource,
  type LiveSyncStatus,
} from "./utils/liveSyncClient";
import {
  computeNextSequentialDocNo,
  computeNextSequentialEntryInvoiceNo,
} from "./utils/invoiceNumberUtils";
import LoginPage from "./pages/LoginPage";
import {
  resolveFreshDeliveryNoteForConversion,
  resolveFreshQuotationForConversion,
} from "./utils/salesConversionUtils";
import {
  checkForNewAppBuild,
  consumeRecoveryState,
  isAppUpdateAvailable,
  lazyWithRetry,
  onAppUpdateAvailable,
  safePreloadChunk,
  setRecoveryNavigationContext,
  triggerChunkRecoveryReload,
} from "./utils/chunkRecovery";

installLiveSyncFetchHeaders();

// Route-level code splitting for all heavy workspace modules & on-demand modals
const loadMasterConsoleView = () => import("./pages/MasterConsoleView");
const loadDashboardPage = () => import("./pages/DashboardPage");
const loadInventoryPage = () => import("./pages/InventoryPage");
const loadSalesPage = () => import("./pages/SalesPage");
const loadPurchasePage = () => import("./pages/PurchasePage");
const loadClosingStockPage = () => import("./pages/ClosingStockPage");
const loadAttendancePage = () => import("./pages/AttendancePage");
const loadSalarySheetPage = () => import("./pages/SalarySheetPage");
const loadPurchaseSpoilagePage = () => import("./pages/PurchaseSpoilagePage");
const loadReportsPage = () => import("./pages/ReportsPage");
const loadPLPage = () => import("./pages/PLPage");
const loadGodownsPage = () => import("./pages/GodownsPage");
const loadLogisticsPage = () => import("./pages/LogisticsPage");
const loadAIPage = () => import("./pages/AIPage");
const loadCostingPage = () => import("./pages/CostingPage");
const loadCurrencyPage = () => import("./pages/CurrencyPage");
const loadExpiryPage = () => import("./pages/ExpiryPage");
const loadOffersPage = () => import("./pages/OffersPage");
const loadCreditRecoveryPage = () => import("./pages/CreditRecoveryPage");
const loadVouchersPage = () => import("./pages/VouchersPage");
const loadBrsPage = () => import("./pages/BrsPage");

const MasterConsoleView = lazyWithRetry(loadMasterConsoleView);
const DashboardPage = lazyWithRetry(loadDashboardPage);
const InventoryPage = lazyWithRetry(loadInventoryPage);
const SalesPage = lazyWithRetry(loadSalesPage);
const PurchasePage = lazyWithRetry(loadPurchasePage);
const ClosingStockPage = lazyWithRetry(loadClosingStockPage);
const AttendancePage = lazyWithRetry(loadAttendancePage);
const SalarySheetPage = lazyWithRetry(loadSalarySheetPage);
const PurchaseSpoilagePage = lazyWithRetry(loadPurchaseSpoilagePage);
const ReportsPage = lazyWithRetry(loadReportsPage);
const PLPage = lazyWithRetry(loadPLPage);
const GodownsPage = lazyWithRetry(loadGodownsPage);
const LogisticsPage = lazyWithRetry(loadLogisticsPage);
const AIPage = lazyWithRetry(loadAIPage);
const CostingPage = lazyWithRetry(loadCostingPage);
const CurrencyConvertPage = lazyWithRetry(() =>
  loadCurrencyPage().then((m) => ({ default: m.CurrencyConvertPage }))
);
const ExpiryPage = lazyWithRetry(loadExpiryPage);
const OffersPage = lazyWithRetry(loadOffersPage);
const CreditRecoveryPage = lazyWithRetry(loadCreditRecoveryPage);
const VouchersPage = lazyWithRetry(loadVouchersPage);
const BrsPage = lazyWithRetry(loadBrsPage);
const InvoiceModal = lazyWithRetry(() => import("./components/InvoiceModal"));
const ShortcutsModal = lazyWithRetry(() => import("./components/layout/ShortcutsModal"));

function preloadWorkspaceChunk(pageId: string) {
  if (pageId === "dashboard") safePreloadChunk(loadDashboardPage);
  else if (pageId === "inventory") safePreloadChunk(loadInventoryPage);
  else if (pageId.startsWith("sales")) safePreloadChunk(loadSalesPage);
  else if (pageId === "purchase-spoilage") safePreloadChunk(loadPurchaseSpoilagePage);
  else if (pageId.startsWith("purchase")) safePreloadChunk(loadPurchasePage);
  else if (pageId === "closing-stock-entry") safePreloadChunk(loadClosingStockPage);
  else if (pageId === "logistics") safePreloadChunk(loadLogisticsPage);
  else if (pageId === "godowns" || pageId === "godown-hub" || pageId === "inventory-godowns") safePreloadChunk(loadGodownsPage);
  else if (pageId.startsWith("costing")) safePreloadChunk(loadCostingPage);
  else if (pageId.startsWith("currency")) safePreloadChunk(loadCurrencyPage);
  else if (pageId.startsWith("expiry") || pageId === "perishables") safePreloadChunk(loadExpiryPage);
  else if (pageId === "offers") safePreloadChunk(loadOffersPage);
  else if (pageId === "credit-recovery") safePreloadChunk(loadCreditRecoveryPage);
  else if (pageId === "brs") safePreloadChunk(loadBrsPage);
  else if (pageId.startsWith("vouchers")) safePreloadChunk(loadVouchersPage);
  else if (pageId === "attendance" || pageId === "payroll-attendance") safePreloadChunk(loadAttendancePage);
  else if (pageId === "salary-sheet" || pageId === "payroll-salary-sheet") safePreloadChunk(loadSalarySheetPage);
  else if (pageId === "reports-pl") safePreloadChunk(loadPLPage);
  else if (pageId.startsWith("reports")) safePreloadChunk(loadReportsPage);
  else if (pageId.startsWith("master")) safePreloadChunk(loadMasterConsoleView);
  else if (pageId === "ai") safePreloadChunk(loadAIPage);
}

function PageLoadingSkeleton() {
  return (
    <div className="space-y-4 py-3 animate-pulse" role="status" aria-live="polite" aria-label="Loading module">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="h-20 rounded-lg bg-card border border-border" />
        <div className="h-20 rounded-lg bg-card border border-border" />
        <div className="h-20 rounded-lg bg-card border border-border" />
        <div className="h-20 rounded-lg bg-card border border-border" />
      </div>
      <div className="h-64 rounded-lg bg-card border border-border" />
      <span className="sr-only">Loading page…</span>
    </div>
  );
}

export { isRemovedProduct } from "./utils/storageBootstrap";
export { getPackingMultiplier, getProductRecordedBuyPrice, formatPackedStock } from "./packingUtils";

const EMPTY_ANALYTICS = {
  revenue: 0,
  cost: 0,
  profit: 0,
  godownStats: [] as Array<{ godown: Godown; totalIn: number; totalOut: number; current: number; uniqueProducts: number }>,
  productPL: {} as Record<string, { revenue: number; cost: number; profit: number; sold: number; stock: number }>,
};

// Coalesced idle localStorage writer so serializing large arrays (entries/products/vouchers) never blocks UI interactions
const pendingStorageWrites = new Map<string, any>();
let storageFlushTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleIdleStorageWrite(key: string, data: any) {
  pendingStorageWrites.set(key, data);
  if (storageFlushTimer !== null) return;
  storageFlushTimer = setTimeout(() => {
    storageFlushTimer = null;
    const batch = Array.from(pendingStorageWrites.entries());
    pendingStorageWrites.clear();
    for (const [k, v] of batch) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch {}
    }
  }, 60);
}

const ANALYTICS_PAGES = new Set([
  "dashboard",
  "godowns",
  "godown-hub",
  "inventory-godowns",
  "pl",
  "reports",
]);

function pageNeedsAnalytics(p: string): boolean {
  if (!p || ANALYTICS_PAGES.has(p) || p.startsWith("reports-")) return true;
  return false;
}

export default function App() {
  const [activeCompanyId, setActiveCompanyId] = useState<string>(() => {
    const saved = localStorage.getItem("active_company_id") || "city_sales";
    localStorage.setItem("active_company_id", saved);
    return saved;
  });

  useEffect(() => {
    localStorage.setItem("active_company_id", activeCompanyId);
  }, [activeCompanyId]);

  const activeCompany = useMemo(() => {
    if (activeCompanyId === "all") return ALL_COMPANIES_OBJECT;
    return PRECONFIGURED_COMPANIES.find(c => c && c.id === activeCompanyId) || PRECONFIGURED_COMPANIES[0];
  }, [activeCompanyId]);

  const handleSelectCompany = (id: string) => {
    if (id !== activeCompanyId) {
      // Immediately clear previous company's entries so quotations & delivery notes never flash across branches
      setEntries([]);
    }
    setActiveCompanyId(id);
    localStorage.setItem("active_company_id", id);
    if (id === "all") {
      toast.success("Switched to All Companies combined read-only view");
    } else {
      const targetComp = PRECONFIGURED_COMPANIES.find(c => c && c.id === id);
      toast.success(`Active branch switched to ${targetComp?.name} (${targetComp?.godownCount} godowns)`);
    }
  };

  const initialRecoveryRef = useRef<{ page: string; appState: "intro" | "login" | "main"; pendingEditRecord?: unknown } | null | undefined>(undefined);
  if (initialRecoveryRef.current === undefined) {
    const recovered = consumeRecoveryState();
    let hasValidSession = false;
    try {
      const rawSession = typeof window !== "undefined" ? localStorage.getItem("active_user_session") : null;
      const parsedSession = rawSession ? JSON.parse(rawSession) : null;
      hasValidSession = Boolean(parsedSession && (parsedSession.id || parsedSession.username));
    } catch {
      hasValidSession = false;
    }
    initialRecoveryRef.current =
      recovered && (recovered.appState !== "main" || hasValidSession) ? recovered : null;
  }
  const initialAppState: "intro" | "login" | "main" = initialRecoveryRef.current?.appState || "intro";
  const initialPage = initialRecoveryRef.current?.page || "dashboard";
  const initialPendingEditRecord = initialRecoveryRef.current?.pendingEditRecord ?? null;

  const [appState, setAppState] = useState<"intro" | "login" | "main">(initialAppState);
  const appStateRef = useRef(appState);
  appStateRef.current = appState;

  useEffect(() => {
    setRecoveryNavigationContext({ appState, page: pageRef.current });
  }, [appState]);

  useEffect(() => {
    if (appState === "main") {
      document.documentElement.dataset.workspace = "true";
    } else {
      delete document.documentElement.dataset.workspace;
    }
    return () => {
      delete document.documentElement.dataset.workspace;
    };
  }, [appState]);

  const [currentUser, setCurrentUser] = useState<any>(() => {
    try {
      const session = localStorage.getItem("active_user_session");
      return session ? JSON.parse(session) : {
        id: "usr-admin",
        employeeId: "EMP-001",
        employeeName: "System Administrator / Owner",
        role: "Admin",
        username: "admin"
      };
    } catch (e) {
      return null;
    }
  });

  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [isSignOutPromptOpen, setIsSignOutPromptOpen] = useState(false);
  const isSignOutPromptOpenRef = useRef(isSignOutPromptOpen);
  isSignOutPromptOpenRef.current = isSignOutPromptOpen;
  const signOutCancelBtnRef = useRef<HTMLButtonElement | null>(null);

  const [activeEditRecord, setActiveEditRecordState] = useState<any>(initialPendingEditRecord);
  const activeEditRecordRef = useRef<any>(activeEditRecord);
  activeEditRecordRef.current = activeEditRecord;
  const setActiveEditRecord = useCallback((next: any) => {
    const resolved = typeof next === "function" ? next(activeEditRecordRef.current) : next;
    activeEditRecordRef.current = resolved ?? null;
    setRecoveryNavigationContext({ pendingEditRecord: resolved ?? null });
    setActiveEditRecordState(resolved ?? null);
  }, []);

  const [page, setPageState] = useState(initialPage);
  const pageRef = useRef(page);
  pageRef.current = page;

  // Navigation history stack & browser back/revert guard (desktop & mobile)
  const navHistoryRef = useRef<string[]>(
    initialPage === "dashboard" ? ["dashboard"] : ["dashboard", initialPage]
  );
  const [previousPage, setPreviousPage] = useState<string | null>(null);
  const historySessionIdRef = useRef<string>("");
  const currentHistoryIdxRef = useRef<number>(0);
  const nextHistoryIdxRef = useRef<number>(1);
  const historyArmedRef = useRef<boolean>(false);

  const syncPreviousPage = useCallback(() => {
    const stack = navHistoryRef.current;
    setPreviousPage(stack.length > 1 ? stack[stack.length - 2] : null);
  }, []);

  const pushHistoryGuardState = useCallback((targetPage: string) => {
    if (typeof window === "undefined") return;
    const url = window.location.pathname + window.location.search;
    const idx = nextHistoryIdxRef.current++;
    try {
      window.history.pushState(
        {
          __maldNav: true,
          kind: "page",
          page: targetPage,
          idx,
          sessionId: historySessionIdRef.current,
        },
        "",
        url
      );
      currentHistoryIdxRef.current = idx;
    } catch {}
  }, []);

  const initializeWorkspaceHistory = useCallback((initialPage = "dashboard") => {
    const sessionId = `mald_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    historySessionIdRef.current = sessionId;
    navHistoryRef.current = initialPage === "dashboard" ? ["dashboard"] : ["dashboard", initialPage];
    syncPreviousPage();
    historyArmedRef.current = true;

    if (typeof window !== "undefined") {
      const url = window.location.pathname + window.location.search;
      try {
        // Bottom sentinel entry so pressing/swiping Back on Dashboard fires popstate instead of leaving the app
        window.history.replaceState(
          { __maldNav: true, kind: "base", idx: 0, sessionId },
          "",
          url
        );
        window.history.pushState(
          { __maldNav: true, kind: "page", page: initialPage, idx: 1, sessionId },
          "",
          url
        );
        currentHistoryIdxRef.current = 1;
        nextHistoryIdxRef.current = 2;
      } catch {}
    }
  }, [syncPreviousPage]);

  const setPage = useCallback((next: string | ((prev: string) => string)) => {
    const prevPage = pageRef.current;
    const resolved = typeof next === "function" ? next(prevPage) : next;
    const target = resolved || "dashboard";
    if (target === prevPage) return;

    setRecoveryNavigationContext({
      page: target,
      appState: appStateRef.current,
      pendingEditRecord: activeEditRecordRef.current,
    });
    if (
      isAppUpdateAvailable() &&
      triggerChunkRecoveryReload({
        targetPage: target,
        pendingEditRecord: activeEditRecordRef.current,
      })
    ) {
      return;
    }

    if (target === "dashboard") {
      navHistoryRef.current = ["dashboard"];
    } else {
      const stack = navHistoryRef.current;
      if (stack[stack.length - 1] !== target) {
        stack.push(target);
        if (stack.length > 50) stack.shift();
      }
    }
    syncPreviousPage();

    if (appStateRef.current === "main" && historyArmedRef.current) {
      pushHistoryGuardState(target);
    }

    pageRef.current = target;
    setPageState(target);
  }, [pushHistoryGuardState, syncPreviousPage]);

  // Centralized viewMode states for Sales, Purchase, Logistics, and Spoilage features
  const [salesViewMode, setSalesViewMode] = useState<"history" | "new">("new");
  const [purchaseViewMode, setPurchaseViewMode] = useState<"history" | "new">("new");
  const [logisticsViewMode, setLogisticsViewMode] = useState<"history" | "new">("new");
  const [spoilageViewMode, setSpoilageViewMode] = useState<"new" | "history">("new");
  const skipViewModeResetRef = useRef(false);

  useEffect(() => {
    if (activeCompanyId === "all") {
      setSalesViewMode("history");
      setPurchaseViewMode("history");
      setLogisticsViewMode("history");
      setSpoilageViewMode("history");
    }
  }, [activeCompanyId]);

  useEffect(() => {
    if (skipViewModeResetRef.current) {
      skipViewModeResetRef.current = false;
      return;
    }
    if (activeCompanyId !== "all") {
      setSalesViewMode("new");
      setPurchaseViewMode("new");
      setLogisticsViewMode("new");
      setSpoilageViewMode("new");
    }
  }, [page]);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Close mobile sidebar drawer automatically when resizing to desktop and prevent background scroll while open
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 1024) setSidebarOpen(false);
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!sidebarOpen || typeof window === "undefined") return;
    if (window.innerWidth >= 1024) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [sidebarOpen]);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem("rjgoc_theme") === "dark";
    } catch {
      return false;
    }
  });

  const [uppercaseMode, setUppercaseMode] = useState<boolean>(() => readStoredUppercaseMode());

  useEffect(() => {
    const active = appState === "main" && uppercaseMode;
    if (active) {
      document.documentElement.setAttribute("data-uppercase-mode", "true");
    } else {
      document.documentElement.removeAttribute("data-uppercase-mode");
    }
    writeStoredUppercaseMode(uppercaseMode);
    if (!active) return;
    return installGlobalUppercaseListener();
  }, [uppercaseMode, appState]);

  const handleToggleUppercaseMode = useCallback(() => {
    setUppercaseMode((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => {
          const count = convertVisibleInputsToUppercase();
          toast.success(
            count > 0
              ? `Capital Letters (ALL CAPS) ON — converted ${count} field${count === 1 ? "" : "s"} & all new typing to CAPITAL LETTERS.`
              : "Capital Letters (ALL CAPS) ON — all typed text will automatically convert to CAPITAL LETTERS."
          );
        }, 0);
      } else {
        toast.info("Capital Letters (ALL CAPS) mode OFF — normal letter case restored.");
      }
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    try {
      localStorage.setItem("rjgoc_theme", darkMode ? "dark" : "light");
    } catch {}
    const themeColor = darkMode ? "#161E1A" : "#FFFFFF";
    document.querySelectorAll('meta[name="theme-color"]').forEach((metaTheme) => {
      metaTheme.setAttribute("content", themeColor);
    });
  }, [darkMode]);

  // Arm browser back/revert guard immediately when returning straight to workspace after an automatic update reload
  useEffect(() => {
    if (initialAppState === "main" && !historyArmedRef.current) {
      initializeWorkspaceHistory(initialPage);
    }
  }, [initialAppState, initialPage, initializeWorkspaceHistory]);

  // Proactively detect newly deployed frontend builds so open tabs never hit stale 404 chunks
  useEffect(() => {
    let lastCheckedAt = 0;
    const runBuildCheck = (forceCheck = false) => {
      const now = Date.now();
      if (!forceCheck && now - lastCheckedAt < 30_000) return;
      lastCheckedAt = now;
      void checkForNewAppBuild();
    };

    const bootTimer = window.setTimeout(() => runBuildCheck(true), 1_500);
    const intervalId = window.setInterval(() => runBuildCheck(false), 120_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") runBuildCheck(false);
    };
    const onWindowFocus = () => runBuildCheck(false);

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onWindowFocus);

    const unsubscribeUpdate = onAppUpdateAvailable(() => {
      if (appStateRef.current !== "main") {
        triggerChunkRecoveryReload({ targetPage: pageRef.current });
        return;
      }
      toast.info("A new update is ready — click Refresh or switch tabs to load it.", {
        id: "rjgoc-app-update",
        duration: 15_000,
        action: {
          label: "Refresh",
          onClick: () => triggerChunkRecoveryReload({ targetPage: pageRef.current, force: true }),
        },
      });
    });

    return () => {
      window.clearTimeout(bootTimer);
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onWindowFocus);
      unsubscribeUpdate();
    };
  }, []);

  // Quietly prefetch Dashboard chunk while user is on Intro or Login so post-login render is instant
  useEffect(() => {
    if (appState === "main") return;
    const timer = window.setTimeout(() => {
      safePreloadChunk(loadDashboardPage);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [appState]);

  const [products, setProducts] = useState<Product[]>([]);
  const [entries, setEntries] = useState<StockEntry[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [spoilages, setSpoilages] = useState<SpoilageRecord[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const [salesPaymentType, setSalesPaymentType] = useState<"cash" | "card" | "transfer" | "credit">("cash");
  const [salesCashLock, setSalesCashLock] = useState<{ locked: boolean; message: string }>({
    locked: false,
    message: "",
  });
  const salesCashLockRef = useRef(salesCashLock);
  salesCashLockRef.current = salesCashLock;
  const handleSalesCashLockChange = useCallback((locked: boolean, message = "") => {
    setSalesCashLock((prev) =>
      prev.locked === locked && prev.message === message ? prev : { locked, message }
    );
  }, []);
  const [purchasePaymentType, setPurchasePaymentType] = useState<"cash" | "card" | "transfer" | "credit">("cash");
  const [logisticsPaymentType, setLogisticsPaymentType] = useState<"cash" | "card" | "transfer" | "credit">("cash");

  const [activeInvoice, setActiveInvoice] = useState<any>(null);
  const [isInvoiceOpen, setIsInvoiceOpen] = useState(false);

  const sidebarOpenRef = useRef(sidebarOpen);
  sidebarOpenRef.current = sidebarOpen;
  const isInvoiceOpenRef = useRef(isInvoiceOpen);
  isInvoiceOpenRef.current = isInvoiceOpen;
  const isShortcutsModalOpenRef = useRef(isShortcutsModalOpen);
  isShortcutsModalOpenRef.current = isShortcutsModalOpen;
  const isLoginModalOpenRef = useRef(isLoginModalOpen);
  isLoginModalOpenRef.current = isLoginModalOpen;

  const handleSignOut = useCallback(() => {
    localStorage.removeItem("active_user_session");
    setIsSignOutPromptOpen(false);
    setIsLoginModalOpen(false);
    setIsInvoiceOpen(false);
    setIsShortcutsModalOpen(false);
    setSidebarOpen(false);
    historyArmedRef.current = false;
    navHistoryRef.current = ["dashboard"];
    syncPreviousPage();
    pageRef.current = "dashboard";
    setPageState("dashboard");
    setAppState("intro");
    toast.info("Signed out.");
  }, [syncPreviousPage]);

  // Time-limited access: sign a staff user out as soon as their access period ends or the
  // administrator deactivates / deletes the account. Checked on load and every minute.
  useEffect(() => {
    if (appState !== "main" || isOwnerAccount(currentUser) || !currentUser?.id) return;
    let stopped = false;
    const endSession = (message: string) => {
      if (stopped) return;
      stopped = true;
      // The login screen shows this message (the app's own toasts disappear with the sign-out).
      try { sessionStorage.setItem("signout_reason", message || "Your access has ended. Please contact the administrator."); } catch {}
      handleSignOut();
    };
    const check = async () => {
      const end = currentUser.accessEnd ? Date.parse(currentUser.accessEnd) : NaN;
      if (!Number.isNaN(end) && end <= Date.now()) {
        endSession(`Your access expired on ${formatAccessDate(currentUser.accessEnd)}. Please contact the administrator.`);
        return;
      }
      try {
        const headers: Record<string, string> = currentUser.companyId ? { "X-Company-Id": currentUser.companyId } : {};
        const res = await fetch(`/api/users/${encodeURIComponent(currentUser.id)}/session`, { headers });
        if (!res.ok) return; // server hiccup: keep the session, the next check retries
        const data = await res.json();
        if (data && data.allowed === false) endSession(data.message);
      } catch {
        /* offline: the local expiry check above still applies */
      }
    };
    check();
    const timer = setInterval(check, 60_000);
    return () => { stopped = true; clearInterval(timer); };
  }, [appState, currentUser, handleSignOut]);

  const handleCancelSignOut = useCallback(() => {
    setIsSignOutPromptOpen(false);
    // Re-arm history guard inside the user's real click/keydown gesture so Chromium keeps it user-activated
    if (appStateRef.current === "main" && historyArmedRef.current) {
      pushHistoryGuardState(pageRef.current || "dashboard");
    }
  }, [pushHistoryGuardState]);

  const handleGoBack = useCallback(() => {
    if (appStateRef.current !== "main") return;
    if (isSignOutPromptOpenRef.current) return;

    if (sidebarOpenRef.current) {
      setSidebarOpen(false);
      return;
    }

    if (pageRef.current === "dashboard") {
      setIsSignOutPromptOpen(true);
      return;
    }

    const stack = navHistoryRef.current;
    if (stack.length > 1) {
      stack.pop();
    }
    const prevPage = stack[stack.length - 1] || "dashboard";
    syncPreviousPage();
    pageRef.current = prevPage;
    setPageState(prevPage);

    if (historyArmedRef.current) {
      pushHistoryGuardState(prevPage);
    }
  }, [pushHistoryGuardState, syncPreviousPage]);

  // Focus the safe "No, Stay" button when the Sign Out confirmation opens to prevent accidental mistouch sign-outs
  useEffect(() => {
    if (!isSignOutPromptOpen) return;
    const timer = window.setTimeout(() => {
      signOutCancelBtnRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isSignOutPromptOpen]);

  // Intercept browser/mobile Back & Revert gestures so users return to the previous section,
  // or receive a Yes/No Sign Out confirmation when on the Dashboard.
  useEffect(() => {
    if (appState !== "main") {
      historyArmedRef.current = false;
      setIsSignOutPromptOpen(false);
      return;
    }

    if (!historyArmedRef.current) {
      initializeWorkspaceHistory(pageRef.current || "dashboard");
    }

    const handlePopState = (event: PopStateEvent) => {
      if (appStateRef.current !== "main") return;

      const st = event.state as {
        __maldNav?: boolean;
        kind?: string;
        page?: string;
        idx?: number;
        sessionId?: string;
      } | null;

      const isSameSession = Boolean(st?.__maldNav && st?.sessionId === historySessionIdRef.current);
      const isForward = Boolean(
        isSameSession &&
        st?.kind === "page" &&
        typeof st?.idx === "number" &&
        st.idx > currentHistoryIdxRef.current
      );

      // Browser Forward button
      if (isForward && st?.page) {
        if (isSignOutPromptOpenRef.current) {
          setIsSignOutPromptOpen(false);
        }
        const target = st.page || "dashboard";
        currentHistoryIdxRef.current = st.idx!;
        if (target === "dashboard") {
          navHistoryRef.current = ["dashboard"];
        } else if (navHistoryRef.current[navHistoryRef.current.length - 1] !== target) {
          navHistoryRef.current.push(target);
          if (navHistoryRef.current.length > 50) navHistoryRef.current.shift();
        }
        syncPreviousPage();
        pageRef.current = target;
        setPageState(target);
        return;
      }

      // Browser Back / Mobile Back / Swipe Back / Mouse Back / Alt+Left
      if (isSignOutPromptOpenRef.current) {
        pushHistoryGuardState("dashboard");
        return;
      }

      if (isShortcutsModalOpenRef.current) {
        setIsShortcutsModalOpen(false);
        pushHistoryGuardState(pageRef.current || "dashboard");
        return;
      }
      if (isInvoiceOpenRef.current) {
        setIsInvoiceOpen(false);
        pushHistoryGuardState(pageRef.current || "dashboard");
        return;
      }
      if (isLoginModalOpenRef.current) {
        setIsLoginModalOpen(false);
        pushHistoryGuardState(pageRef.current || "dashboard");
        return;
      }
      if (sidebarOpenRef.current) {
        setSidebarOpen(false);
        pushHistoryGuardState(pageRef.current || "dashboard");
        return;
      }

      // On Dashboard -> notify and ask whether the user wants to sign out (Yes / No)
      if (pageRef.current === "dashboard") {
        pushHistoryGuardState("dashboard");
        setIsSignOutPromptOpen(true);
        return;
      }

      // On any other section -> go back to the previous section the user visited
      const stack = navHistoryRef.current;
      if (stack.length > 1) {
        stack.pop();
      }
      const prevPage = stack[stack.length - 1] || "dashboard";
      syncPreviousPage();
      pageRef.current = prevPage;
      setPageState(prevPage);

      if (!isSameSession || st?.kind !== "page") {
        pushHistoryGuardState(prevPage);
      } else {
        currentHistoryIdxRef.current = st.idx!;
        try {
          window.history.replaceState(
            { ...st, page: prevPage },
            "",
            window.location.pathname + window.location.search
          );
        } catch {}
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [appState, initializeWorkspaceHistory, pushHistoryGuardState, syncPreviousPage]);

  // AI Operations State
  const [isAiHubModalOpen, setIsAiHubModalOpen] = useState(false);
  const [isAiCfoModalOpen, setIsAiCfoModalOpen] = useState(false);
  const [aiAnomalyModalData, setAiAnomalyModalData] = useState<{ isOpen: boolean; itemErrors: string[]; payload?: any } | null>(null);

  const [salesOpen, setSalesOpen] = useState(true);
  const [purchaseSubOpen, setPurchaseSubOpen] = useState(true);
  const [masterOpen, setMasterOpen] = useState(false);
  const [masterAccountsOpen, setMasterAccountsOpen] = useState(false);
  const [masterInventoryOpen, setMasterInventoryOpen] = useState(false);
  const [masterConsoleOpen, setMasterConsoleOpen] = useState(false);
  const [vouchersOpen, setVouchersOpen] = useState(false);
  const [reportsOpen, setReportsOpen] = useState(false);

  // Global Auto-Focus on Page Navigation (desktop fine-pointer only; avoids popping open mobile virtual keyboard on every tap)
  useEffect(() => {
    if (appState !== "main") return;
    if (typeof window !== "undefined" && !window.matchMedia("(min-width: 1024px) and (pointer: fine)").matches) {
      return;
    }
    const focusFirstInput = () => {
      const mainEl = document.querySelector("main") || document.getElementById("main-content") || document.body;
      if (!mainEl) return false;

      // Never steal focus if the active page or user already focused a field inside <main>
      const currentActive = document.activeElement as HTMLElement | null;
      if (
        currentActive &&
        mainEl.contains(currentActive) &&
        currentActive !== mainEl &&
        currentActive !== document.body
      ) {
        return true;
      }

      const pickFirstVisible = (nodes: HTMLElement[]) => {
        for (const el of nodes) {
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          const isVisible =
            rect.width > 0 &&
            rect.height > 0 &&
            style.display !== "none" &&
            style.visibility !== "hidden";
          if (isVisible) return el;
        }
        return null;
      };

      // Priority: explicit [data-first-field], then non-combobox inputs, then any editable input/textarea/select
      const marked = Array.from(
        mainEl.querySelectorAll<HTMLElement>(
          '[data-first-field]:not([disabled]):not([readonly])'
        )
      );
      const nonCombobox = Array.from(
        mainEl.querySelectorAll<HTMLElement>(
          'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not([readonly]):not([role="combobox"]), textarea:not([disabled]):not([readonly])'
        )
      );
      const fallbackTargets = Array.from(
        mainEl.querySelectorAll<HTMLElement>(
          'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled])'
        )
      );

      const el =
        pickFirstVisible(marked) ||
        pickFirstVisible(nonCombobox) ||
        pickFirstVisible(fallbackTargets);

      if (el) {
        el.focus({ preventScroll: true });
        if ("select" in el && typeof (el as any).select === "function" && (el as HTMLInputElement).type === "text") {
          try {
            (el as HTMLInputElement).select();
          } catch (e) {}
        }
        return true;
      }
      return false;
    };

    const t1 = setTimeout(focusFirstInput, 90);
    const t2 = setTimeout(focusFirstInput, 220);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [page, appState]);

  // Global ESC Key Shortcut: close the open popup / drawer first, otherwise go back to the previous page
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (appState !== "main") return;
      if (e.key === "Escape") {
        if (e.defaultPrevented) return;
        // A popup or picker that handles its own Esc closes first, alone.
        if (document.querySelector("[data-own-escape]")) return;
        if (isShortcutsModalOpen) {
          setIsShortcutsModalOpen(false);
          return;
        }
        if (isAiHubModalOpen) {
          setIsAiHubModalOpen(false);
          return;
        }
        if (isAiCfoModalOpen) {
          setIsAiCfoModalOpen(false);
          return;
        }
        if (aiAnomalyModalData?.isOpen) {
          setAiAnomalyModalData(null);
          return;
        }
        if (isInvoiceOpen) {
          setIsInvoiceOpen(false);
          return;
        }
        if (isLoginModalOpen) {
          setIsLoginModalOpen(false);
          return;
        }
        if (sidebarOpen) {
          setSidebarOpen(false);
          return;
        }
        // Do not jump back to Dashboard if a page-local dialog/modal is currently open
        if (document.querySelector('[role="dialog"], [aria-modal="true"]')) {
          return;
        }

        // Go back to the page the user came from (same as the ← Back button / browser Back)
        if (page !== "dashboard") {
          handleGoBack();
        }
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [
    appState,
    isShortcutsModalOpen,
    isAiHubModalOpen,
    isAiCfoModalOpen,
    aiAnomalyModalData,
    isInvoiceOpen,
    isLoginModalOpen,
    sidebarOpen,
    page,
    handleGoBack,
  ]);

  // Company whose data is on screen. The full-page "Loading…" screen only shows on first load or a company
  // switch; refreshes after a save update in the background so the open form (and its cursor) stays put.
  const loadedCompanyRef = useRef<string | null>(null);
  const [liveSyncStatus, setLiveSyncStatus] = useState<LiveSyncStatus>("reconnecting");
  const [lastLiveSyncAt, setLastLiveSyncAt] = useState<string | null>(null);

  const loadData = async () => {
    const companyAtStart = activeCompanyId;
    if (loadedCompanyRef.current !== companyAtStart) setLoading(true);
    try {
      // 1. Fetch live database state from server API
      let serverProds: Product[] | null = null;
      let serverEntries: StockEntry[] | null = null;
      let serverVouchers: Voucher[] | null = null;
      let serverCust: Customer[] | null = null;
      let serverSupp: Supplier[] | null = null;
      let serverSpoil: SpoilageRecord[] | null = null;
      let serverUsers: any[] | null = null;

      if (activeCompanyId !== "all") {
        try {
          const headers = { "X-Company-Id": activeCompanyId };
          const [pRes, eRes, vRes, cRes, sRes, spRes, uRes, mRes] = await Promise.all([
            fetch("/api/products", { headers }).catch(() => null),
            fetch("/api/entries", { headers }).catch(() => null),
            fetch("/api/vouchers", { headers }).catch(() => null),
            fetch("/api/customers", { headers }).catch(() => null),
            fetch("/api/suppliers", { headers }).catch(() => null),
            fetch("/api/spoilages", { headers }).catch(() => null),
            fetch("/api/users", { headers }).catch(() => null),
            fetch("/api/master/all", { headers }).catch(() => null),
          ]);

          if (pRes && pRes.ok) {
            const raw = await pRes.json();
            const list = Array.isArray(raw) ? raw.filter((p: any) => p && p.name) : [];
            unblacklistProducts(list);
            serverProds = list;
          }
          if (eRes && eRes.ok) { const raw = await eRes.json(); serverEntries = Array.isArray(raw) ? raw : []; }
          if (vRes && vRes.ok) { const raw = await vRes.json(); serverVouchers = Array.isArray(raw) ? raw : []; }
          if (cRes && cRes.ok) { const raw = await cRes.json(); serverCust = Array.isArray(raw) ? raw : []; }
          if (sRes && sRes.ok) { const raw = await sRes.json(); serverSupp = Array.isArray(raw) ? raw : []; }
          if (spRes && spRes.ok) { const raw = await spRes.json(); serverSpoil = Array.isArray(raw) ? raw : []; }
          if (uRes && uRes.ok) { const raw = await uRes.json(); serverUsers = Array.isArray(raw) ? raw : []; }
          if (mRes && mRes.ok) {
            const mData = await mRes.json().catch(() => null);
            if (mData && typeof mData === "object") {
              if (Array.isArray(mData.groups)) localStorage.setItem(`company_${activeCompanyId}_master_groups`, JSON.stringify(mData.groups));
              if (Array.isArray(mData.ledgers)) localStorage.setItem(`company_${activeCompanyId}_master_ledgers`, JSON.stringify(mData.ledgers));
              localStorage.removeItem("master_groups");
              localStorage.removeItem("master_ledgers");
              notifyMasterLedgersUpdated(activeCompanyId);
              if (Array.isArray(mData.categories)) localStorage.setItem(`company_${activeCompanyId}_master_categories`, JSON.stringify(mData.categories));
              if (Array.isArray(mData.units)) localStorage.setItem(`company_${activeCompanyId}_master_units`, JSON.stringify(mData.units));
              if (Array.isArray(mData.packings)) localStorage.setItem(`company_${activeCompanyId}_master_packings`, JSON.stringify(mData.packings));
              if (Array.isArray(mData.godowns)) {
                localStorage.setItem(`company_${activeCompanyId}_master_godowns`, JSON.stringify(mData.godowns));
                if (mData.godowns.length > 0) {
                  const codes = mData.godowns.map((g: any) => String(g.code || "").trim().toUpperCase()).filter(Boolean);
                  localStorage.setItem(`company_${activeCompanyId}_godowns_list`, JSON.stringify(codes));
                }
              }
            }
          }
        } catch (err) {
          console.warn("Backend server API fetch error, using local storage fallback", err);
        }
      }

      const normalizeEntryGodowns = (e: StockEntry): StockEntry => {
        if (e.subType === "logistics" || (e.invoiceNo && e.invoiceNo.toUpperCase().startsWith("LOG"))) {
          return {
            ...e,
            godown: "",
            items: e.items ? e.items.map(it => ({ ...it, godown: "", packingType: undefined })) : undefined,
            subTotal: getStockEntrySubTotal(e),
            grandTotal: getStockEntryGrandTotal(e)
          };
        }
        const defaultG = getCompanyGodowns(activeCompanyId)[0] || "";
        const normalizedGodown = (!e.godown || e.godown === "1" || e.godown === "Godown 1") ? defaultG : e.godown;
        const normalizedItems = e.items ? e.items.map(it => ({
          ...it,
          godown: (!it.godown || it.godown === "1" || it.godown === "Godown 1") ? defaultG : it.godown
        })) : undefined;
        return {
          ...e,
          godown: normalizedGodown,
          items: normalizedItems,
          subTotal: getStockEntrySubTotal(e),
          grandTotal: getStockEntryGrandTotal(e)
        };
      };

      const normalizeProductGodowns = (p: Product): Product => {
        if (!p || !p.name) return p;
        const pNameUpper = p.name.toUpperCase().trim();

        let targetBuyPrice: number | null = null;

        if (pNameUpper === "BANANA" || (pNameUpper.includes("BANANA") && !pNameUpper.includes("BOAT"))) {
          targetBuyPrice = 22;
        } else if (pNameUpper === "CABBAGE" || pNameUpper.includes("CABBAGE")) {
          targetBuyPrice = 15;
        } else if (pNameUpper.includes("CHICKEN FRANKS")) {
          targetBuyPrice = 16.67;
        } else if (pNameUpper.includes("ALU. CONT") || pNameUpper.includes("ALU CONT")) {
          targetBuyPrice = 500;
        } else if (pNameUpper === "SUGAR KG" || pNameUpper === "SUGAR" || (pNameUpper.includes("SUGAR") && !pNameUpper.includes("CANE"))) {
          targetBuyPrice = 22;
        }

        // Preserve user's configured buyPrice - only fallback to targetBuyPrice if p.buyPrice is missing/zero
        const effectiveBuyPrice = (typeof p.buyPrice === "number" && p.buyPrice > 0)
          ? p.buyPrice
          : (targetBuyPrice !== null ? targetBuyPrice : 0);

        const effectiveGodownStocks = (p.godownStocks && Object.keys(p.godownStocks).length > 0)
          ? p.godownStocks
          : { CGD: 0, CGP: 0, CGU: 0, CSD: 0, CSU: 0 };

        return {
          ...p,
          stock: typeof p.stock === "number" ? p.stock : 0,
          buyPrice: effectiveBuyPrice,
          godownStocks: effectiveGodownStocks
        };
      };

      if (activeCompanyId === "all") {
        const companyIds = ["city_sales", "fb_evening", "fb_fihara", "annlee"];
        let allEntries: StockEntry[] = [];
        let allVouchers: Voucher[] = [];
        let allCustomers: Customer[] = [];
        let allSuppliers: Supplier[] = [];
        let allSpoilages: SpoilageRecord[] = [];
        let allUsers: any[] = [];
        const prodMap = new Map<string, Product>();

        await Promise.all(
          companyIds.map(async (cId) => {
            const headers = { "X-Company-Id": cId };
            const [pRes, eRes, vRes, cRes, sRes, spRes, uRes] = await Promise.all([
              fetch("/api/products", { headers }).catch(() => null),
              fetch("/api/entries", { headers }).catch(() => null),
              fetch("/api/vouchers", { headers }).catch(() => null),
              fetch("/api/customers", { headers }).catch(() => null),
              fetch("/api/suppliers", { headers }).catch(() => null),
              fetch("/api/spoilages", { headers }).catch(() => null),
              fetch("/api/users", { headers }).catch(() => null),
            ]);
            const pList: Product[] = pRes && pRes.ok ? await pRes.json().catch(() => []) : [];
            const eList: StockEntry[] = eRes && eRes.ok ? await eRes.json().catch(() => []) : [];
            const vList: Voucher[] = vRes && vRes.ok ? await vRes.json().catch(() => []) : [];
            const cList: Customer[] = cRes && cRes.ok ? await cRes.json().catch(() => []) : [];
            const suppList: Supplier[] = sRes && sRes.ok ? await sRes.json().catch(() => []) : [];
            const spList: SpoilageRecord[] = spRes && spRes.ok ? await spRes.json().catch(() => []) : [];
            const uList: any[] = uRes && uRes.ok ? await uRes.json().catch(() => []) : [];

            const validPList = (Array.isArray(pList) ? pList : []).filter((p) => p && p.name);
            unblacklistProducts(validPList);
            validPList.forEach((p) => {
              if (!prodMap.has(p.id)) {
                prodMap.set(p.id, { ...p, godownStocks: { ...(p.godownStocks || {}) } });
              } else {
                const existing = prodMap.get(p.id)!;
                const mergedStocks: Record<string, number> = { ...(existing.godownStocks || {}) };
                if (p.godownStocks) {
                  Object.entries(p.godownStocks).forEach(([gK, gV]) => {
                    mergedStocks[gK] = (mergedStocks[gK] || 0) + Number(gV || 0);
                  });
                }
                const totalStock = Object.values(mergedStocks).reduce((s, v) => s + v, 0);
                prodMap.set(p.id, {
                  ...existing,
                  stock: totalStock > 0 ? totalStock : existing.stock + p.stock,
                  godownStocks: mergedStocks,
                });
              }
            });
            (Array.isArray(eList) ? eList : []).forEach((e) => {
              if (e) allEntries.push({ ...normalizeEntryGodowns(e), companyId: cId } as any);
            });
            (Array.isArray(vList) ? vList : []).forEach((v) => {
              if (v) allVouchers.push({ ...v, companyId: cId } as any);
            });
            (Array.isArray(cList) ? cList : []).forEach((c) => {
              if (c && !allCustomers.some((x) => x.id === c.id)) allCustomers.push(c);
            });
            (Array.isArray(suppList) ? suppList : []).forEach((s) => {
              if (s && !allSuppliers.some((x) => x.id === s.id)) allSuppliers.push(s);
            });
            (Array.isArray(spList) ? spList : []).forEach((sp) => {
              if (sp) allSpoilages.push(sp);
            });
            (Array.isArray(uList) ? uList : []).forEach((u) => {
              if (u && !allUsers.some((x) => x.id === u.id)) allUsers.push(u);
            });
          })
        );

        const normalizedAllProds = Array.from(prodMap.values())
          .filter((p) => p && p.name)
          .map((p) => normalizeProductGodowns(p));
        setProducts(normalizedAllProds);
        setEntries(allEntries);
        setVouchers(allVouchers);
        setCustomers(allCustomers);
        setSuppliers(allSuppliers);
        setSpoilages(allSpoilages);
        setUsers(allUsers);
        return;
      }

      // PostgreSQL is the authoritative source of truth. Only fall back to localStorage if the API is unreachable.
      const keyProd = `company_${activeCompanyId}_products`;
      const rawProds: Product[] =
        serverProds !== null
          ? serverProds
          : (() => {
              const saved = localStorage.getItem(keyProd);
              return saved ? JSON.parse(saved) : [];
            })();
      const finalProds = (rawProds || [])
        .filter(p => p && p.name && (serverProds !== null || !isRemovedProduct(p)))
        .map(p => normalizeProductGodowns(p));
      setProducts(finalProds);
      scheduleIdleStorageWrite(keyProd, finalProds);
      if (serverProds !== null && finalProds.length === 0) {
        localStorage.removeItem("trading_app_products");
      }

      const keyEntries = `company_${activeCompanyId}_stock_entries`;
      const rawEntries: StockEntry[] =
        serverEntries !== null
          ? serverEntries
          : (() => {
              const saved = localStorage.getItem(keyEntries);
              return saved ? JSON.parse(saved) : [];
            })();
      const finalEntries = (rawEntries || [])
        .filter(e => e && (e.id || e.invoiceNo))
        .map(e => ({
          ...normalizeEntryGodowns(e),
          companyId: (e as any).companyId || activeCompanyId,
        }));
      setEntries(finalEntries);
      scheduleIdleStorageWrite(keyEntries, finalEntries);
      if (serverEntries !== null && finalEntries.length === 0) {
        localStorage.removeItem("trading_app_stock_entries");
      }

      const keyVouchers = `company_${activeCompanyId}_vouchers`;
      const finalVouchers: Voucher[] =
        serverVouchers !== null
          ? serverVouchers
          : (() => {
              const saved = localStorage.getItem(keyVouchers);
              return saved ? JSON.parse(saved) : [];
            })();
      setVouchers(finalVouchers);
      scheduleIdleStorageWrite(keyVouchers, finalVouchers);
      if (serverVouchers !== null && finalVouchers.length === 0) {
        localStorage.removeItem("trading_app_vouchers");
      }

      const keyCust = `company_${activeCompanyId}_customers`;
      const finalCust: Customer[] =
        serverCust !== null
          ? serverCust
          : (() => {
              const saved = localStorage.getItem(keyCust);
              return saved ? JSON.parse(saved) : [];
            })();
      setCustomers(finalCust);
      localStorage.setItem(keyCust, JSON.stringify(finalCust));
      if (serverCust !== null && finalCust.length === 0) {
        localStorage.removeItem("trading_app_customers");
      }

      const keySupp = `company_${activeCompanyId}_suppliers`;
      const finalSupp: Supplier[] =
        serverSupp !== null
          ? serverSupp
          : (() => {
              const saved = localStorage.getItem(keySupp);
              return saved ? JSON.parse(saved) : [];
            })();
      setSuppliers(finalSupp);
      localStorage.setItem(keySupp, JSON.stringify(finalSupp));
      if (serverSupp !== null && finalSupp.length === 0) {
        localStorage.removeItem("trading_app_suppliers");
      }

      if (serverSpoil !== null) {
        setSpoilages(serverSpoil);
      }

      const keyUsers = `company_${activeCompanyId}_users`;
      const finalUsers: any[] =
        serverUsers !== null
          ? serverUsers
          : (() => {
              const saved = localStorage.getItem(keyUsers);
              return saved ? JSON.parse(saved) : [];
            })();
      setUsers(finalUsers);
      localStorage.setItem(keyUsers, JSON.stringify(finalUsers));
      if (serverUsers !== null && finalUsers.length === 0) {
        localStorage.removeItem("master_users");
      }
    } catch (e) {
      console.error(e);
    } finally {
      loadedCompanyRef.current = companyAtStart;
      setLoading(false);
    }
  };

  useEffect(() => {
    if (appState !== "main") {
      loadedCompanyRef.current = null;
      return;
    }
    loadData();
  }, [activeCompanyId, appState]);

  const syncResourcesSilently = useCallback(
    async (resources: LiveSyncResource[]) => {
      const companyAtStart = activeCompanyId;
      if (companyAtStart === "all" || resources.includes("all")) {
        await loadData();
        return;
      }

      const need = new Set<LiveSyncResource>(resources);
      const wantEntries = need.has("entries") || need.has("closing_stock");
      const wantProducts = need.has("products") || wantEntries || need.has("spoilages");
      const wantVouchers = need.has("vouchers");
      const wantCustomers = need.has("customers");
      const wantSuppliers = need.has("suppliers");
      const wantSpoilages = need.has("spoilages");
      const wantUsers = need.has("users");
      const wantMaster = need.has("master") || wantCustomers || wantSuppliers;

      if (
        !wantEntries &&
        !wantProducts &&
        !wantVouchers &&
        !wantCustomers &&
        !wantSuppliers &&
        !wantSpoilages &&
        !wantUsers &&
        !wantMaster
      ) {
        return;
      }

      const headers = { "X-Company-Id": companyAtStart };
      const normalizeEntryGodowns = (e: StockEntry): StockEntry => {
        if (e.subType === "logistics" || (e.invoiceNo && e.invoiceNo.toUpperCase().startsWith("LOG"))) {
          return {
            ...e,
            godown: "",
            items: e.items ? e.items.map(it => ({ ...it, godown: "", packingType: undefined })) : undefined,
            subTotal: getStockEntrySubTotal(e),
            grandTotal: getStockEntryGrandTotal(e),
          };
        }
        const defaultG = getCompanyGodowns(companyAtStart)[0] || "";
        const normalizedGodown = !e.godown || e.godown === "1" || e.godown === "Godown 1" ? defaultG : e.godown;
        const normalizedItems = e.items
          ? e.items.map(it => ({
              ...it,
              godown: !it.godown || it.godown === "1" || it.godown === "Godown 1" ? defaultG : it.godown,
            }))
          : undefined;
        return {
          ...e,
          godown: normalizedGodown,
          items: normalizedItems,
          subTotal: getStockEntrySubTotal(e),
          grandTotal: getStockEntryGrandTotal(e),
        };
      };

      const normalizeProductGodowns = (p: Product): Product => {
        if (!p || !p.name) return p;
        const effectiveBuyPrice = typeof p.buyPrice === "number" && p.buyPrice > 0 ? p.buyPrice : 0;
        const effectiveGodownStocks =
          p.godownStocks && Object.keys(p.godownStocks).length > 0
            ? p.godownStocks
            : { CGD: 0, CGP: 0, CGU: 0, CSD: 0, CSU: 0 };
        return {
          ...p,
          stock: typeof p.stock === "number" ? p.stock : 0,
          buyPrice: effectiveBuyPrice,
          godownStocks: effectiveGodownStocks,
        };
      };

      try {
        const [pRes, eRes, vRes, cRes, sRes, spRes, uRes, mRes] = await Promise.all([
          wantProducts ? fetch("/api/products", { headers }).catch(() => null) : Promise.resolve(null),
          wantEntries ? fetch("/api/entries", { headers }).catch(() => null) : Promise.resolve(null),
          wantVouchers ? fetch("/api/vouchers", { headers }).catch(() => null) : Promise.resolve(null),
          wantCustomers ? fetch("/api/customers", { headers }).catch(() => null) : Promise.resolve(null),
          wantSuppliers ? fetch("/api/suppliers", { headers }).catch(() => null) : Promise.resolve(null),
          wantSpoilages ? fetch("/api/spoilages", { headers }).catch(() => null) : Promise.resolve(null),
          wantUsers ? fetch("/api/users", { headers }).catch(() => null) : Promise.resolve(null),
          wantMaster ? fetch("/api/master/all", { headers }).catch(() => null) : Promise.resolve(null),
        ]);

        if (loadedCompanyRef.current !== companyAtStart) return;

        if (pRes && pRes.ok) {
          const raw = await pRes.json().catch(() => null);
          if (Array.isArray(raw)) {
            const list = raw.filter((p: any) => p && p.name);
            unblacklistProducts(list);
            const normalized = list.map(normalizeProductGodowns);
            setProducts(normalized);
            localStorage.setItem(`company_${companyAtStart}_products`, JSON.stringify(normalized));
          }
        }
        if (eRes && eRes.ok) {
          const raw = await eRes.json().catch(() => null);
          if (Array.isArray(raw)) {
            const normalized = raw.filter((e: any) => e && (e.id || e.invoiceNo)).map(normalizeEntryGodowns);
            setEntries(normalized);
            localStorage.setItem(`company_${companyAtStart}_stock_entries`, JSON.stringify(normalized));
          }
        }
        if (vRes && vRes.ok) {
          const raw = await vRes.json().catch(() => null);
          if (Array.isArray(raw)) {
            setVouchers(raw);
            localStorage.setItem(`company_${companyAtStart}_vouchers`, JSON.stringify(raw));
          }
        }
        if (cRes && cRes.ok) {
          const raw = await cRes.json().catch(() => null);
          if (Array.isArray(raw)) {
            setCustomers(raw);
            localStorage.setItem(`company_${companyAtStart}_customers`, JSON.stringify(raw));
          }
        }
        if (sRes && sRes.ok) {
          const raw = await sRes.json().catch(() => null);
          if (Array.isArray(raw)) {
            setSuppliers(raw);
            localStorage.setItem(`company_${companyAtStart}_suppliers`, JSON.stringify(raw));
          }
        }
        if (spRes && spRes.ok) {
          const raw = await spRes.json().catch(() => null);
          if (Array.isArray(raw)) setSpoilages(raw);
        }
        if (uRes && uRes.ok) {
          const raw = await uRes.json().catch(() => null);
          if (Array.isArray(raw)) {
            setUsers(raw);
            localStorage.setItem(`company_${companyAtStart}_users`, JSON.stringify(raw));
          }
        }
        if (mRes && mRes.ok) {
          const mData = await mRes.json().catch(() => null);
          if (mData && typeof mData === "object") {
            if (Array.isArray(mData.groups)) localStorage.setItem(`company_${companyAtStart}_master_groups`, JSON.stringify(mData.groups));
            if (Array.isArray(mData.ledgers)) localStorage.setItem(`company_${companyAtStart}_master_ledgers`, JSON.stringify(mData.ledgers));
            notifyMasterLedgersUpdated(companyAtStart);
            if (Array.isArray(mData.categories)) localStorage.setItem(`company_${companyAtStart}_master_categories`, JSON.stringify(mData.categories));
            if (Array.isArray(mData.units)) localStorage.setItem(`company_${companyAtStart}_master_units`, JSON.stringify(mData.units));
            if (Array.isArray(mData.packings)) localStorage.setItem(`company_${companyAtStart}_master_packings`, JSON.stringify(mData.packings));
            if (Array.isArray(mData.godowns)) {
              localStorage.setItem(`company_${companyAtStart}_master_godowns`, JSON.stringify(mData.godowns));
              if (mData.godowns.length > 0) {
                const codes = mData.godowns.map((g: any) => String(g.code || "").trim().toUpperCase()).filter(Boolean);
                localStorage.setItem(`company_${companyAtStart}_godowns_list`, JSON.stringify(codes));
              }
            }
          }
        }
      } catch (err) {
        console.warn("Silent live sync error:", err);
      }
    },
    [activeCompanyId]
  );

  const syncResourcesSilentlyRef = useRef(syncResourcesSilently);
  syncResourcesSilentlyRef.current = syncResourcesSilently;

  // Real-time SSE live sync: instantly reflects changes made by other users without page refresh
  useEffect(() => {
    installLiveSyncFetchHeaders();
    if (appState !== "main") {
      setLiveSyncStatus("offline");
      return;
    }
    let previousStatus: LiveSyncStatus | null = null;
    return subscribeLiveSync({
      companyId: activeCompanyId,
      enabled: true,
      onStatusChange: (status) => {
        setLiveSyncStatus(status);
        // When backend restarts during a zero-downtime deploy, SSE reconnects — check for new frontend chunks immediately
        if (
          status === "live" &&
          (previousStatus === "reconnecting" || previousStatus === "offline")
        ) {
          void checkForNewAppBuild();
        }
        previousStatus = status;
      },
      onRemoteBatch: (batch) => {
        void syncResourcesSilentlyRef.current(batch.resources);
        setLastLiveSyncAt(new Date().toISOString());
        const msg = formatLiveSyncToastMessage(batch.events);
        toast.info(msg, { id: "rjgoc-live-sync", duration: 3200 });
      },
    });
  }, [activeCompanyId, appState]);

  const handleDeleteEntry = async (id: string): Promise<boolean> => {
    try {
      const response = await fetch(`/api/entries/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "X-Company-Id": activeCompanyId }
      });
      if (response.ok) {
        const resData = await response.json().catch(() => ({} as any));
        const deletedIds = new Set<string>(
          Array.isArray(resData?.deletedIds) && resData.deletedIds.length > 0 ? resData.deletedIds : [id]
        );
        const deletedInvoiceNos = new Set<string>(
          (Array.isArray(resData?.deletedInvoiceNos) ? resData.deletedInvoiceNos : [])
            .map((x: any) => String(x || "").trim().toLowerCase())
            .filter(Boolean)
        );
        const deletedIdLower = new Set<string>(
          Array.from(deletedIds).map((x) => String(x || "").trim().toLowerCase()).filter(Boolean)
        );
        const isDeletedEntry = (e: StockEntry) => {
          const eId = String(e?.id || "").trim().toLowerCase();
          const eInv = String(e?.invoiceNo || "").trim().toLowerCase();
          return (
            deletedIds.has(e?.id) ||
            deletedIdLower.has(eId) ||
            (eInv && (deletedInvoiceNos.has(eInv) || deletedIdLower.has(eInv)))
          );
        };

        const removedRefsLabel = Array.isArray(resData?.deletedInvoiceNos) && resData.deletedInvoiceNos.length > 1
          ? ` (${resData.deletedInvoiceNos.join(", ")})`
          : "";
        toast.success(`🗑️ Deleted${removedRefsLabel} completely from system & all reports!`);

        setEntries(prev => prev.filter(e => !isDeletedEntry(e)));
        const keyEntries = `company_${activeCompanyId}_stock_entries`;
        const currentLocal = localStorage.getItem(keyEntries);
        if (currentLocal) {
          try {
            const parsed: StockEntry[] = JSON.parse(currentLocal);
            const filtered = parsed.filter(e => !isDeletedEntry(e));
            localStorage.setItem(keyEntries, JSON.stringify(filtered));
          } catch(err) {}
        }
        // Also prune any vouchers referencing the deleted Purchase Bill / GRN / PO
        if (deletedInvoiceNos.size > 0 || deletedIdLower.size > 0) {
          const isDeletedVoucherRef = (v: Voucher) => {
            const ref = String(v?.referenceNo || "").replace(/^#/, "").trim().toLowerCase();
            return Boolean(ref && (deletedInvoiceNos.has(ref) || deletedIdLower.has(ref)));
          };
          setVouchers(prev => prev.filter(v => !isDeletedVoucherRef(v)));
          const keyVouchers = `company_${activeCompanyId}_vouchers`;
          const localVouchers = localStorage.getItem(keyVouchers);
          if (localVouchers) {
            try {
              const parsedV: Voucher[] = JSON.parse(localVouchers);
              localStorage.setItem(keyVouchers, JSON.stringify(parsedV.filter(v => !isDeletedVoucherRef(v))));
            } catch {}
          }
        }
        await loadData();
        return true;
      } else {
        const err = await response.json();
        toast.error(`Delete failed: ${err.error || "Server error"}`);
      }
    } catch (e: any) {
      toast.error(`Delete failed: ${e.message || "Network error"}`);
    }
    return false;
  };

  const handleCancelQuotation = async (quotationId: string): Promise<boolean> => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Cancelling quotations is disabled in All Companies combined view.");
      return false;
    }
    const target = (entries || []).find(
      (e) => isQuotationEntry(e) && matchesQuotationIdentifier(e, quotationId)
    );
    if (!target) {
      toast.error("Selected quotation not found.");
      return false;
    }
    const refNo = getQuotationRefNo(target);
    const wasHolding = Boolean(target.holdStock);
    const cancelPatch: Partial<StockEntry> = {
      isCancelled: true,
      quotationStatus: "cancelled",
      holdStock: false,
      cancelledAt: new Date().toISOString(),
    };

    const updatedEntries = entries.map((e) =>
      e.id === target.id ? { ...e, ...cancelPatch } : e
    );
    setEntries(updatedEntries);
    localStorage.setItem(`company_${activeCompanyId}_stock_entries`, JSON.stringify(updatedEntries));

    try {
      const apiHeaders = { "Content-Type": "application/json", "X-Company-Id": activeCompanyId };
      let res = await fetch(`/api/entries/${encodeURIComponent(target.id)}/cancel-quotation`, {
        method: "POST",
        headers: apiHeaders,
      });
      if (!res.ok) {
        res = await fetch(`/api/entries/${encodeURIComponent(target.id)}`, {
          method: "PUT",
          headers: apiHeaders,
          body: JSON.stringify(cancelPatch),
        });
      }
      if (!res.ok) {
        console.warn("Server cancel quotation sync warning:", res.status);
      }
    } catch (err) {
      console.warn("Cancel quotation server sync failed:", err);
    }

    toast.success(
      wasHolding
        ? `✅ Quotation #${refNo} cancelled! Held stock has been released back for billing.`
        : `✅ Quotation #${refNo} cancelled.`
    );
    return true;
  };

  // Global Keyboard Shortcuts Listener (Comprehensive Tally & ERP Standard)
  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      if (appState !== "main") return;

      const activePg = page;
      const isSales = Boolean(activePg && (activePg === "sales" || activePg.startsWith("sales") || activePg === "billing"));
      const isSalesBilling = activePg === "sales" || activePg === "sales-billing" || activePg === "billing";
      const isPurchase = Boolean(activePg && (activePg === "purchase" || activePg.startsWith("purchase")));
      const isPurchaseBilling = activePg === "purchase" || activePg === "purchase-billing";
      const isLogistics = activePg === "logistics";
      const isCurrentPageHistory =
        (isSales && salesViewMode === "history") ||
        (isPurchase && activePg === "purchase-spoilage" && spoilageViewMode === "history") ||
        (isPurchase && activePg !== "purchase-spoilage" && purchaseViewMode === "history") ||
        (isLogistics && logisticsViewMode === "history");
      const targetEl = e.target as HTMLElement | null;
      const targetTag = targetEl?.tagName?.toLowerCase();
      const isInputFocused =
        targetTag === "input" ||
        targetTag === "textarea" ||
        targetTag === "select" ||
        Boolean(targetEl?.isContentEditable);
      const hasOpenModal =
        isSignOutPromptOpen ||
        isShortcutsModalOpen ||
        isInvoiceOpen ||
        isLoginModalOpen ||
        Boolean(document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]'));

      if (isSignOutPromptOpen) {
        if (e.key === "Escape" || e.code === "Escape") {
          e.preventDefault();
          handleCancelSignOut();
        }
        return;
      }

      const keyLower = (e.key || "").toLowerCase();
      const codeStr = e.code || "";
      const codeKey = codeStr.startsWith("Key") ? codeStr.slice(3).toLowerCase() : "";
      const isKey = (ch: string) => keyLower === ch || codeKey === ch;
      const digit = codeStr.startsWith("Digit")
        ? codeStr.slice(5)
        : codeStr.startsWith("Numpad")
          ? codeStr.slice(6)
          : keyLower;

      // ── 0. Universal Action Shortcuts (F1, Ctrl + Enter, Esc) ───────────────────
      // F1 or Shift + ? (outside text inputs) -> Open Keyboard Shortcuts Guide Modal
      if (
        e.key === "F1" ||
        codeStr === "F1" ||
        (!isInputFocused && !e.ctrlKey && !e.altKey && !e.metaKey && e.shiftKey && (e.key === "?" || codeStr === "Slash"))
      ) {
        e.preventDefault();
        setIsShortcutsModalOpen(prev => {
          const next = !prev;
          if (next) toast.info("[F1] Keyboard shortcuts reference");
          return next;
        });
        return;
      }

      // Ctrl + Enter -> Universal Submit / Save Master Form (pages with native Ctrl+Enter handlers handle their own submit)
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "Enter" || codeStr === "Enter" || codeStr === "NumpadEnter")) {
        if (
          hasOpenModal ||
          (isSales && salesViewMode === "new") ||
          (isPurchase && activePg !== "purchase-spoilage" && purchaseViewMode === "new") ||
          (isLogistics && logisticsViewMode === "new")
        ) {
          return;
        }
        e.preventDefault();
        const saveBtn = document.querySelector<HTMLButtonElement>(
          'button[data-shortcut="save"], form button[type="submit"], button.btn-save-bill, button.btn-submit-form'
        ) || Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(b => {
          const txt = (b.textContent || "").toLowerCase();
          return txt.includes("save bill") || txt.includes("save ledger") || txt.includes("submit") || txt.includes("record entry");
        });
        if (saveBtn) {
          saveBtn.click();
          toast.success("[Ctrl + Enter] Save triggered");
        }
        return;
      }

      // Esc -> Close App-level Modals
      // A popup that handles its own Esc (e.g. "Send Invoice via Viber") closes first, alone.
      if ((e.key === "Escape" || codeStr === "Escape") && document.querySelector("[data-own-escape]")) return;
      if (e.key === "Escape" || codeStr === "Escape") {
        if (isShortcutsModalOpen) {
          e.preventDefault();
          setIsShortcutsModalOpen(false);
          return;
        }
        if (isInvoiceOpen) {
          e.preventDefault();
          setIsInvoiceOpen(false);
          return;
        }
        if (isLoginModalOpen) {
          e.preventDefault();
          setIsLoginModalOpen(false);
          return;
        }
      }

      // ── 1. Function Keys (F2 - F12) ──────────────────────────────────────────
      // F2 -> Focus Date Input
      if ((e.key === "F2" || codeStr === "F2") && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const dateInput = document.querySelector<HTMLInputElement>('.ddmmyyyy-date-input, input[placeholder*="dd/mm/yyyy" i], input[placeholder*="DD"], input[name="date"]');
        if (dateInput) {
          dateInput.focus();
          dateInput.select?.();
          toast.info("[F2] Focused date input");
        }
        return;
      }

      // F3 -> Sales Quotation
      if ((e.key === "F3" || codeStr === "F3") && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setPage("sales-quotation");
        toast.info("[F3] Sales Quotation");
        return;
      }

      // F4 -> Contra Voucher
      if ((e.key === "F4" || codeStr === "F4") && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setPage("vouchers-contra");
        toast.info("[F4] Contra Voucher");
        return;
      }

      // F5 -> Payment Voucher
      if ((e.key === "F5" || codeStr === "F5") && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setPage("vouchers-payment");
        toast.info("[F5] Payment Voucher");
        return;
      }

      // F6 -> Receipt Voucher
      if ((e.key === "F6" || codeStr === "F6") && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setPage("vouchers-receipt");
        toast.info("[F6] Receipt Voucher");
        return;
      }

      // F7 variations:
      const keyUpper = (e.key || "").toUpperCase();
      const codeUpper = (codeStr || "").toUpperCase();

      if (keyUpper === "F7" || codeUpper === "F7" || keyUpper === "KEYF7") {
        e.preventDefault();
        if (e.ctrlKey && e.altKey) {
          setPage("inventory-godowns");
          toast.info("[Ctrl + Alt + F7] Godowns");
        } else if (e.ctrlKey) {
          setPage("sales-transfer");
          toast.info("[Ctrl + F7] Stock Transfer");
        } else {
          setPage("vouchers-journal");
          toast.info("[F7] Journal Voucher");
        }
        return;
      }

      // F8 variations (Sales Billing Cash / Credit / Credit Note):
      if (keyUpper === "F8" || codeUpper === "F8" || keyUpper === "KEYF8") {
        e.preventDefault();
        if (e.ctrlKey && e.altKey) {
          setPage("sales-credit");
          toast.info("[Ctrl + Alt + F8] Credit Note");
        } else if (e.ctrlKey) {
          if (isSalesBilling && salesCashLockRef.current.locked) {
            toast.warning(salesCashLockRef.current.message || "Cash invoices cannot be changed to Credit.", {
              id: "sales-cash-only-lock",
            });
            return;
          }
          setPage("sales-billing");
          setSalesPaymentType("credit");
          toast.info("[Ctrl + F8] Sales Billing (Credit)");
        } else if (isSalesBilling) {
          if (salesCashLockRef.current.locked) {
            setSalesPaymentType("cash");
            toast.warning(salesCashLockRef.current.message || "Cash invoices cannot be changed to Credit.", {
              id: "sales-cash-only-lock",
            });
            return;
          }
          setSalesPaymentType(prev => {
            const next = prev === "cash" ? "credit" : "cash";
            toast.success(`Payment mode switched to ${next.toUpperCase()} [F8]`);
            return next;
          });
        } else {
          setPage("sales-billing");
          toast.info("[F8] Sales Billing");
        }
        return;
      }

      // F9 variations (Purchase Billing / GRN / Debit Note):
      if (keyUpper === "F9" || codeUpper === "F9" || keyUpper === "KEYF9") {
        e.preventDefault();
        if (e.ctrlKey && e.altKey) {
          setPage("purchase-debit");
          toast.info("[Ctrl + Alt + F9] Debit Note");
        } else if (e.ctrlKey) {
          setPage("purchase-grn");
          toast.info("[Ctrl + F9] Goods Receipt (GRN)");
        } else if (isPurchaseBilling) {
          setPurchasePaymentType(prev => {
            const next = prev === "cash" ? "credit" : "cash";
            toast.success(`Payment mode switched to ${next.toUpperCase()} [F9]`);
            return next;
          });
        } else {
          setPage("purchase-billing");
          toast.info("[F9] Purchase Billing");
        }
        return;
      }

      // F10 -> Godown Master
      if (keyUpper === "F10" || codeUpper === "F10") {
        e.preventDefault();
        setPage("master-godowns");
        toast.info("[F10] Godown Master");
        return;
      }

      // F12 -> Toggle Cash vs Credit on active billing page
      if (keyUpper === "F12" || codeUpper === "F12") {
        e.preventDefault();
        if (isSales) {
          if (isSalesBilling && salesCashLockRef.current.locked) {
            setSalesPaymentType("cash");
            toast.warning(salesCashLockRef.current.message || "Cash invoices cannot be changed to Credit.", {
              id: "sales-cash-only-lock",
            });
            return;
          }
          setSalesPaymentType(prev => {
            const next = prev === "cash" ? "credit" : "cash";
            toast.success(`Payment mode switched to ${next.toUpperCase()} [F12]`);
            return next;
          });
        } else if (isPurchase) {
          setPurchasePaymentType(prev => {
            const next = prev === "cash" ? "credit" : "cash";
            toast.success(`Payment mode switched to ${next.toUpperCase()} [F12]`);
            return next;
          });
        } else if (isLogistics) {
          setLogisticsPaymentType(prev => {
            const next = prev === "cash" ? "credit" : "cash";
            toast.success(`Payment mode switched to ${next.toUpperCase()} [F12]`);
            return next;
          });
        } else {
          toast.info("[F12] Open Sales, Purchase, or Logistics to toggle Cash/Credit");
        }
        return;
      }

      // ── 2. Alt + Shift + Key Shortcuts ───────────────────────────────────────
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        if (isKey("v")) {
          e.preventDefault();
          try { (e as any).stopImmediatePropagation(); } catch {}
          const allowedVoicePages = new Set([
            "sales",
            "sales-billing",
            "sales-quotation",
            "sales-delivery",
            "sales-credit",
            "purchase",
            "purchase-billing",
            "purchase-order",
            "purchase-grn",
            "purchase-debit",
          ]);
          if (!allowedVoicePages.has(page)) {
            toast.info("[Alt + Shift + V] Voice billing is available on Sales and Purchase screens.");
            return;
          }
          if (activeCompanyId === "all") {
            toast.warning("Switch from All Branches to a specific branch to use Voice Billing [Alt + Shift + V].");
            return;
          }
          const wasInHistory =
            (page.startsWith("sales") && salesViewMode === "history") ||
            (page.startsWith("purchase") && purchaseViewMode === "history");
          if (wasInHistory) {
            if (page.startsWith("sales")) setSalesViewMode("new");
            else setPurchaseViewMode("new");
            setTimeout(() => {
              window.dispatchEvent(new CustomEvent("open-voice-billing"));
            }, 40);
          } else {
            window.dispatchEvent(new CustomEvent("toggle-voice-billing"));
          }
          return;
        }
        if (isKey("z")) { e.preventDefault(); setPage("ai"); toast.info("[Alt + Shift + Z] AI Assistant"); return; }
      if (isKey("b")) { e.preventDefault(); setPage("brs"); toast.info("[Alt + Shift + B] Bank Reconciliation (BRS)"); return; }
        if (isKey("i")) { e.preventDefault(); setPage("closing-stock-entry"); toast.info("[Alt + Shift + I] Physical Stock Entry"); return; }
        if (isKey("t")) { e.preventDefault(); setPage("sales-transfer"); toast.info("[Alt + Shift + T] Stock Transfer"); return; }
        if (isKey("l")) { e.preventDefault(); setPage("logistics"); toast.info("[Alt + Shift + L] Logistics"); return; }
        if (isKey("c")) { e.preventDefault(); setPage("master-inventory-categories"); toast.info("[Alt + Shift + C] Categories Master"); return; }
        if (isKey("s")) { e.preventDefault(); setPage("reports-sales-person"); toast.info("[Alt + Shift + S] Salesperson Report"); return; }
        if (isKey("p")) { e.preventDefault(); setPage("reports-purchase-person"); toast.info("[Alt + Shift + P] Purchase Person Report"); return; }
        if (isKey("u")) { e.preventDefault(); setPage("reports-under-cost"); toast.info("[Alt + Shift + U] Undercost Report"); return; }
      }

      // ── 3. Ctrl + Shift + Z (OS-conflict-free AI Assistant fallback) ─────────
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && !isInputFocused && isKey("z")) {
        e.preventDefault();
        setPage("ai");
        toast.info("[Ctrl + Shift + Z] AI Assistant");
        return;
      }

      // ── 4. Ctrl + Alt + Key Shortcuts ────────────────────────────────────────
      if (e.ctrlKey && e.altKey) {
        if (isKey("t")) { e.preventDefault(); setPage("sales-transfer"); toast.info("[Ctrl + Alt + T] Stock Transfer"); return; }
        if (isKey("z")) { e.preventDefault(); setPage("ai"); toast.info("[Ctrl + Alt + Z] AI Assistant"); return; }
      }

      // ── 5. View-Mode Shortcuts (Ctrl + V for History outside inputs/modals, Alt + K for New Bill) ──
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && !isInputFocused && !hasOpenModal && isKey("v")) {
        try { (e as any).stopImmediatePropagation(); } catch (err) {}
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("open-history"));

        if (isLogistics) {
          setLogisticsViewMode("history");
          toast.info("Logistics History [Ctrl + V]");
          return;
        }

        if (isSales) {
          setSalesViewMode("history");
          const label = page === "sales-quotation" ? "Sales Quotations" :
                        page === "sales-delivery" ? "Delivery Notes" :
                        page === "sales-transfer" ? "Stock Transfer" :
                        page === "sales-credit" ? "Credit Notes" : "Sales Invoices";
          toast.info(`${label} History [Ctrl + V]`);
          return;
        }

        if (isPurchase) {
          if (page === "purchase-spoilage") {
            setSpoilageViewMode("history");
            toast.info("Spoilage History [Ctrl + V]");
          } else {
            setPurchaseViewMode("history");
            const label = page === "purchase-order" ? "Purchase Orders" :
                          page === "purchase-grn" ? "Goods Receipt Notes (GRN)" :
                          page === "purchase-debit" ? "Debit Notes" : "Purchase Invoices";
            toast.info(`${label} History [Ctrl + V]`);
          }
          return;
        }

        skipViewModeResetRef.current = true;
        setPage("sales-billing");
        setSalesViewMode("history");
        toast.info("Sales Invoices History [Ctrl + V]");
        return;
      }

      // Alt + K or (Ctrl + K while current page is in History) -> Open New Entry / Bill Console
      if (
        ((e.altKey && !e.ctrlKey && !e.shiftKey) ||
          ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && isCurrentPageHistory)) &&
        isKey("k")
      ) {
        try { (e as any).stopImmediatePropagation(); } catch (err) {}
        e.preventDefault();
        if (activeCompanyId === "all") {
          toast.warning("All Branches view is read-only. Select a branch to create or edit records.");
          return;
        }
        window.dispatchEvent(new CustomEvent("open-new-entry"));

        if (isLogistics) {
          setLogisticsViewMode("new");
          toast.success("New Logistics Entry [Alt + K]");
          return;
        }

        if (isSales) {
          setSalesViewMode("new");
          const label = page === "sales-quotation" ? "Sales Quotation" :
                        page === "sales-delivery" ? "Delivery Note" :
                        page === "sales-transfer" ? "Stock Transfer" :
                        page === "sales-credit" ? "Credit Note" : "Sales Billing";
          toast.success(`New ${label} [Alt + K]`);
          return;
        }

        if (isPurchase) {
          if (page === "purchase-spoilage") {
            setSpoilageViewMode("new");
            toast.success("New Spoilage Entry [Alt + K]");
          } else {
            setPurchaseViewMode("new");
            const label = page === "purchase-order" ? "Purchase Order" :
                          page === "purchase-grn" ? "Goods Receipt (GRN)" :
                          page === "purchase-debit" ? "Debit Note" : "Purchase Billing";
            toast.success(`New ${label} [Alt + K]`);
          }
          return;
        }

        setPage("sales-billing");
        setSalesViewMode("new");
        toast.success("New Sales Billing [Alt + K]");
        return;
      }

      // ── 6. Alt + Key Navigation & Report Shortcuts ───────────────────────────
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        // Allow Credit Recovery page's local Alt+M / Alt+W / Alt+V / Alt+P action shortcuts when on Credit Recovery
        if (activePg === "credit-recovery" && (isKey("m") || isKey("w") || isKey("v") || isKey("p"))) {
          return;
        }
        // Allow Spoilage Entry page's Alt+H to switch to Spoilage Logs
        if (activePg === "purchase-spoilage" && isKey("h")) {
          e.preventDefault();
          setSpoilageViewMode("history");
          toast.info("Spoilage Logs [Alt + H]");
          return;
        }

        if (isKey("d")) { e.preventDefault(); setPage("dashboard"); toast.info("[Alt + D] Dashboard"); return; }
        if (isKey("n")) { e.preventDefault(); setPage("sales-delivery"); toast.info("[Alt + N] Delivery Note"); return; }
        if (isKey("t") || isKey("q")) { e.preventDefault(); setPage("master-inventory-categories"); toast.info("[Alt + Q] Categories Master"); return; }
        if (isKey("g")) { e.preventDefault(); setPage("reports-gst-submission"); toast.info("[Alt + G] GST Submission"); return; }
        if (isKey("l")) { e.preventDefault(); setPage("master-accounts-ledger"); toast.info("[Alt + L] Ledgers Master"); return; }
        if (isKey("u")) { e.preventDefault(); setPage("master-accounts-customer"); toast.info("[Alt + U] Customers Master"); return; }
        if (isKey("b")) { e.preventDefault(); setPage("master-accounts-supplier"); toast.info("[Alt + B] Suppliers Master"); return; }
        if (isKey("i")) { e.preventDefault(); setPage("inventory"); toast.info("[Alt + I] Inventory"); return; }
        if (isKey("c")) {
          e.preventDefault();
          if (page && page.startsWith("sales")) {
            setSalesPaymentType(prev => {
              const next = prev === "cash" ? "credit" : "cash";
              toast.success(`Payment mode switched to ${next.toUpperCase()} [Alt + C]`);
              return next;
            });
          } else if (page && page.startsWith("purchase")) {
            setPurchasePaymentType(prev => {
              const next = prev === "cash" ? "credit" : "cash";
              toast.success(`Payment mode switched to ${next.toUpperCase()} [Alt + C]`);
              return next;
            });
          } else if (page === "logistics") {
            setLogisticsPaymentType(prev => {
              const next = prev === "cash" ? "credit" : "cash";
              toast.success(`Payment mode switched to ${next.toUpperCase()} [Alt + C]`);
              return next;
            });
          } else {
            setPage("costing");
            toast.info("[Alt + C] Costing & Margins");
          }
          return;
        }
        if (isKey("x")) { e.preventDefault(); setPage("currency-convert"); toast.info("[Alt + X] Currency Converter"); return; }
        if (isKey("e")) { e.preventDefault(); setPage("expiry"); toast.info("[Alt + E] Expiry Tracker"); return; }
        if (isKey("h")) { e.preventDefault(); setPage("offers"); toast.info("[Alt + H] Offers & Discounts"); return; }
        if (isKey("r")) { e.preventDefault(); setPage("credit-recovery"); toast.info("[Alt + R] Credit Recovery"); return; }
        if (isKey("m")) { e.preventDefault(); setPage("perishables"); toast.info("[Alt + M] Perishable Spoilage"); return; }
        if (isKey("f")) { e.preventDefault(); setPage("reports"); toast.info("[Alt + F] Financial Reports"); return; }
        if (isKey("z")) { e.preventDefault(); setPage("ai"); toast.info("[Alt + Z] AI Assistant"); return; }
        if (isKey("v")) { e.preventDefault(); setPage("vouchers-all"); toast.info("[Alt + V] Voucher Register"); return; }
        if (isKey("o")) { e.preventDefault(); setPage("purchase-order"); toast.info("[Alt + O] Purchase Order"); return; }
        if (isKey("y")) { e.preventDefault(); setPage("purchase-spoilage"); toast.info("[Alt + Y] Spoilage Entry"); return; }
        if (isKey("j")) { e.preventDefault(); setPage("master-inventory-items"); toast.info("[Alt + J] Items Master"); return; }
        if (isKey("w")) { e.preventDefault(); setPage("master-godowns"); toast.info("[Alt + W] Godown Master"); return; }
        if (isKey("s")) {
          e.preventDefault();
          if (isSales) {
            window.dispatchEvent(new CustomEvent("open-order-slip-scanner"));
            toast.info("[Alt + S] Order Slip Scanner");
            return;
          }
          setPage("sales-billing");
          toast.info("[Alt + S] Sales Billing");
          return;
        }
        if (isKey("p")) { e.preventDefault(); setPage("purchase-billing"); toast.info("[Alt + P] Purchase Billing"); return; }
        if (isKey("a")) { e.preventDefault(); setPage("payroll-attendance"); toast.info("[Alt + A] Attendance Ledger"); return; }

        // Financial Reports Number Shortcuts (Alt + 1-0 or Alt + Numpad 1-0)
        if (digit === "1") { e.preventDefault(); setPage("reports-pl"); toast.info("[Alt + 1] Profit & Loss"); return; }
        if (digit === "2") { e.preventDefault(); setPage("reports-bs"); toast.info("[Alt + 2] Balance Sheet"); return; }
        if (digit === "3") { e.preventDefault(); setPage("reports-tb"); toast.info("[Alt + 3] Trial Balance"); return; }
        if (digit === "4") { e.preventDefault(); setPage("reports-ledger"); toast.info("[Alt + 4] Ledger Report"); return; }
        if (digit === "5") { e.preventDefault(); setPage("reports-group"); toast.info("[Alt + 5] Group Report"); return; }
        if (digit === "6") { e.preventDefault(); setPage("reports-payable"); toast.info("[Alt + 6] Accounts Payable"); return; }
        if (digit === "7") { e.preventDefault(); setPage("reports-receivable"); toast.info("[Alt + 7] Accounts Receivable"); return; }
        if (digit === "8") { e.preventDefault(); setPage("reports-outstanding"); toast.info("[Alt + 8] Outstanding Summary"); return; }
        if (digit === "9") { e.preventDefault(); setPage("reports-closing-stock"); toast.info("[Alt + 9] Closing Stock"); return; }
        if (digit === "0") { e.preventDefault(); setPage("reports-day-book"); toast.info("[Alt + 0] Day Book"); return; }
      }

      // ── 7. Ctrl + Key Master Shortcuts & Voucher Sub-Tabs ──────────────────
      if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        // Voucher sub-tab shortcuts (Ctrl + 1 to Ctrl + 5)
        if (digit === "1") { e.preventDefault(); setPage("vouchers-payment"); toast.info("[Ctrl + 1] Payment Voucher"); return; }
        if (digit === "2") { e.preventDefault(); setPage("vouchers-receipt"); toast.info("[Ctrl + 2] Receipt Voucher"); return; }
        if (digit === "3") { e.preventDefault(); setPage("vouchers-contra"); toast.info("[Ctrl + 3] Contra Voucher"); return; }
        if (digit === "4") { e.preventDefault(); setPage("vouchers-journal"); toast.info("[Ctrl + 4] Journal Voucher"); return; }
        if (digit === "5") { e.preventDefault(); setPage("vouchers-all"); toast.info("[Ctrl + 5] Voucher Register"); return; }
        if (digit === "6") { e.preventDefault(); setPage("vouchers-usd-contra"); toast.info("[Ctrl + 6] USD Contra Voucher"); return; }

        if (isKey("g")) { e.preventDefault(); setPage("master-accounts-groups"); toast.info("[Ctrl + G] Account Groups"); return; }
        if (isKey("l")) {
          // Let active POS pages handle Ctrl+L (Clear Cart) without navigating away
          if (
            (isSales && salesViewMode === "new") ||
            (isPurchase && activePg !== "purchase-spoilage" && purchaseViewMode === "new") ||
            (isLogistics && logisticsViewMode === "new")
          ) {
            return;
          }
          e.preventDefault();
          setPage("master-accounts-ledger");
          toast.info("[Ctrl + L] Account Ledgers");
          return;
        }
        if (isKey("u")) { e.preventDefault(); setPage("master-accounts-customer"); toast.info("[Ctrl + U] Customers"); return; }
        if (isKey("b")) { e.preventDefault(); setPage("master-accounts-supplier"); toast.info("[Ctrl + B] Suppliers"); return; }
        if (isKey("t")) { e.preventDefault(); setPage("master-inventory-categories"); toast.info("[Ctrl + T] Categories"); return; }
        if (isKey("m")) { e.preventDefault(); setPage("master-inventory-unit"); toast.info("[Ctrl + M] Units"); return; }
        if (isKey("p")) { e.preventDefault(); setPage("master-inventory-packing"); toast.info("[Ctrl + P] Packing Types"); return; }
        if (isKey("e")) { e.preventDefault(); setPage("master-users"); toast.info("[Ctrl + E] Users & Access"); return; }
        if (isKey("a") && !isInputFocused) { e.preventDefault(); setPage("payroll-attendance"); toast.info("[Ctrl + A] Attendance Ledger"); return; }
        if (isKey("s") && !isInputFocused) { e.preventDefault(); setPage("payroll-salary-sheet"); toast.info("[Ctrl + S] Salary Sheet"); return; }
      }
    };

    window.addEventListener("keydown", handleGlobalShortcuts, { capture: true });
    return () => window.removeEventListener("keydown", handleGlobalShortcuts, { capture: true });
  }, [appState, page, salesViewMode, purchaseViewMode, logisticsViewMode, spoilageViewMode, salesPaymentType, purchasePaymentType, logisticsPaymentType, isShortcutsModalOpen, isInvoiceOpen, isLoginModalOpen, isSignOutPromptOpen, handleCancelSignOut, activeCompanyId]);

  const handleAddProduct = async (prod: any) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: You are in All Companies combined view. Creating or editing products is not allowed. Switch to a specific company branch to make changes.");
      return false;
    }
    if (prod && prod.id && products.some(p => p.id === prod.id)) {
      return handleUpdateProduct(prod.id, prod);
    }
    const cleanName = String(prod?.name || "").trim();
    if (!cleanName) {
      toast.error("Product name is required.");
      return false;
    }
    const existingDuplicate = products.find(
      p => p && p.name && String(p.name).trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (existingDuplicate) {
      toast.error(`Duplicate item: "${existingDuplicate.name}" already exists in the database and cannot be entered again.`, {
        id: "duplicate-product-error",
      });
      return false;
    }
    const prevProducts = products;
    const newProduct: Product = {
      ...prod,
      name: cleanName,
      id: prod.id || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      stock: prod.stock !== undefined ? prod.stock : 0,
      godownStocks: prod.godownStocks || activeCompany.godowns.reduce((acc, g) => ({ ...acc, [g]: 0 }), {})
    };
    unblacklistProduct(newProduct.id, cleanName);
    const updated = [newProduct, ...products.filter(p => p.id !== newProduct.id)];
    setProducts(updated);
    scheduleIdleStorageWrite(`company_${activeCompanyId}_products`, updated);

    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify(newProduct)
      });
      if (!res.ok) {
        setProducts(prevProducts);
        scheduleIdleStorageWrite(`company_${activeCompanyId}_products`, prevProducts);
        const errBody = await res.json().catch(() => ({}));
        toast.error(errBody?.error || `Server failed to save product: ${res.statusText}`, {
          id: "duplicate-product-error",
        });
        return false;
      }
      const savedProd = await res.json().catch(() => newProduct);
      unblacklistProduct(savedProd.id, savedProd.name);
      // Skip redundant second full-state replacement when server echoed the exact same item ID and name
      if (savedProd.id !== newProduct.id || savedProd.name !== newProduct.name) {
        const synced = [savedProd, ...prevProducts.filter(p => p.id !== savedProd.id && p.id !== newProduct.id)];
        setProducts(synced);
        scheduleIdleStorageWrite(`company_${activeCompanyId}_products`, synced);
      }
    } catch (e: any) {
      toast.error(`Product saved locally only (server unreachable: ${e?.message || "network error"})`);
    }

    toast.success(`Registered product "${cleanName}" under ${activeCompany.name}!`);
    return true;
  };

  const handleUpdateProduct = async (idOrProd: string | Product, maybeData?: Partial<Product>) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Updating products is not allowed in All Companies combined view. Switch to a specific company branch.");
      return false;
    }
    const targetId = typeof idOrProd === "string" ? idOrProd : (idOrProd as any)?.id;
    const patchData = typeof idOrProd === "string" ? (maybeData || {}) : idOrProd;
    if (!targetId) return false;

    const existingProd = products.find(p => p.id === targetId) || products.find(p => p.name && (patchData as any).name && p.name.toLowerCase().trim() === (patchData as any).name.toLowerCase().trim());
    const mergedProduct: Product = {
      ...(existingProd || {}),
      ...patchData,
      id: targetId,
      buyPrice: patchData.buyPrice !== undefined ? Number(patchData.buyPrice) : (existingProd?.buyPrice || 0),
      sellPrice: patchData.sellPrice !== undefined ? Number(patchData.sellPrice) : (existingProd?.sellPrice || 0),
      stock: patchData.stock !== undefined ? Number(patchData.stock) : (existingProd?.stock !== undefined ? existingProd.stock : 0),
      godownStocks: patchData.godownStocks || existingProd?.godownStocks || {}
    };

    const updated = products.map(p => (p.id === targetId || (existingProd && p.id === existingProd.id)) ? mergedProduct : p);
    if (!products.some(p => p.id === targetId)) {
      updated.push(mergedProduct);
    }
    setProducts(updated);

    // 1. Persist only to the active company's localStorage key (deferred off main thread)
    scheduleIdleStorageWrite(`company_${activeCompanyId}_products`, updated);

    // 2. Persist to server backend API permanently so PostgreSQL retains the edit (fallback POST only if PUT fails)
    let putOk = false;
    try {
      const putRes = await fetch(`/api/products/${encodeURIComponent(targetId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify(mergedProduct)
      });
      putOk = putRes.ok;
    } catch (e) {
      console.warn("Server PUT /api/products/:id failed, attempting fallback POST", e);
    }

    if (!putOk) {
      try {
        await fetch("/api/products", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
          body: JSON.stringify(mergedProduct)
        });
      } catch (e) {
        console.warn("Server POST /api/products failed", e);
      }
    }

    toast.success(`Updated Product "${mergedProduct.name || 'Item'}"!`);
    return true;
  };

  const handleDeleteProduct = async (id: string) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Deleting products is not allowed in All Companies combined view. Switch to a specific company branch.");
      return false;
    }
    const targetProduct = products.find(p => p.id === id);
    const targetName = targetProduct?.name?.toLowerCase().trim() || "";

    // 1. Call server API to delete from PostgreSQL permanently
    try {
      const delHeaders = { "X-Company-Id": activeCompanyId };
      await fetch(`/api/products/${encodeURIComponent(id)}`, { method: "DELETE", headers: delHeaders });
      if (targetProduct?.name) {
        await fetch(`/api/products/${encodeURIComponent(targetProduct.name)}`, { method: "DELETE", headers: delHeaders });
      }
    } catch (e) {
      console.warn("Failed to delete from server database:", e);
    }

    // 2. Add to persistent blacklist in localStorage so reload never restores it
    try {
      const blRaw = localStorage.getItem("deleted_products_blacklist");
      const blacklist: string[] = blRaw ? JSON.parse(blRaw) : [];
      if (id && !blacklist.includes(id)) blacklist.push(id);
      if (targetName && !blacklist.includes(targetName)) blacklist.push(targetName);
      localStorage.setItem("deleted_products_blacklist", JSON.stringify(blacklist));
    } catch(e){}

    // 3. Remove from React state
    const updated = products.filter(p => p && p.id !== id && (!targetName || p.name.toLowerCase().trim() !== targetName));
    setProducts(updated);

    // 4. Remove from all company and global localStorage product caches
    const prodStorageKeys = [
      `company_${activeCompanyId}_products`,
      "company_fb_evening_products",
      "company_fb_fihara_products",
      "company_annlee_products",
      "company_city_sales_products",
      "company_all_products",
      "trading_app_products",
      "custom_products_v2",
      "master_catalog_products"
    ];
    prodStorageKeys.forEach(k => {
      try {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter((p: any) => p && p.id !== id && (!targetName || p.name?.toLowerCase().trim() !== targetName));
            localStorage.setItem(k, JSON.stringify(filtered));
          }
        }
      } catch(e){}
    });

    toast.success("Product permanently deleted.");
    return true;
  };

  /**
   * Keep the server's customer table in step with the browser copy, so server-side jobs
   * (credit recovery reminders) can see each customer's email, phone and Viber ID.
   * Best effort: the local copy stays the source of truth if the server is unreachable.
   */
  const pushCustomerToServer = async (
    cust: Customer,
    mode: "create" | "update" = "create"
  ): Promise<{ ok: boolean; saved?: Customer; error?: string }> => {
    const headers = { "Content-Type": "application/json", "X-Company-Id": activeCompanyId };
    const init = { headers, body: JSON.stringify(cust) };
    try {
      const res =
        mode === "create"
          ? await fetch("/api/customers", { method: "POST", ...init })
          : await fetch(`/api/customers/${encodeURIComponent(cust.id)}`, { method: "PUT", ...init });
      if (!res.ok) {
        if (mode === "update") {
          const fallbackRes = await fetch("/api/customers", { method: "POST", ...init });
          if (fallbackRes.ok) {
            return { ok: true, saved: await fallbackRes.json().catch(() => cust) };
          }
          const fbErr = await fallbackRes.json().catch(() => ({}));
          return { ok: false, error: fbErr?.error || `HTTP ${fallbackRes.status}` };
        }
        const errBody = await res.json().catch(() => ({}));
        return { ok: false, error: errBody?.error || `HTTP ${res.status}` };
      }
      return { ok: true, saved: await res.json().catch(() => cust) };
    } catch (err: any) {
      console.warn("Customer server sync failed:", err);
      const msg = err?.message || "Network error";
      return {
        ok: false,
        error: /failed to fetch/i.test(msg)
          ? "Backend server unreachable (run 'npm run dev' and open http://localhost:5173)"
          : msg,
      };
    }
  };

  const handleAddCustomer = async (cust: Omit<Customer, "id">) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Adding customers is not allowed in All Companies combined view. Switch to a specific company branch.");
      return null;
    }

    const cleanName = String(cust.name || "").trim();
    const cleanEmail = String(cust.email || "").trim();
    const cleanPhone = String(cust.phone || "").trim();
    const cleanGst = String(cust.gstNo || "").trim();
    const cleanAddress = String(cust.address || "").trim();

    // Name is strictly mandatory; email, phone, and GST are optional (supporting digital forms & walk-in/cash customers)
    if (!cleanName) {
      toast.error("Please enter Customer Name (Mandatory)!");
      return null;
    }

    // Uniqueness Checks (only check email/phone/gst when a real value is provided)
    const normName = cleanName.toLowerCase();
    const normEmail = cleanEmail.toLowerCase();
    const normPhone = cleanPhone.toLowerCase();
    const normGst = cleanGst.toLowerCase();

    if (customers.some(c => c.name && c.name.trim().toLowerCase() === normName)) {
      toast.error(`❌ Duplicate Entry: Customer with Name "${cleanName}" already exists!`);
      return null;
    }
    if (normEmail && normEmail !== "n/a" && customers.some(c => c.email && c.email.trim().toLowerCase() === normEmail)) {
      toast.error(`❌ Duplicate Entry: Customer with Email "${cleanEmail}" already exists!`);
      return null;
    }
    if (normPhone && normPhone !== "n/a" && customers.some(c => c.phone && c.phone.trim().toLowerCase() === normPhone)) {
      toast.error(`❌ Duplicate Entry: Customer with Phone Number "${cleanPhone}" already exists!`);
      return null;
    }

    const duplicateGstMatches = findDuplicateGstMatches({
      gstNo: cleanGst,
      customers,
      suppliers,
      excludeRole: "Customer",
    });

    const newCust: Customer = {
      ...cust,
      id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone || "N/A",
      gstNo: cleanGst || "URP",
      address: cleanAddress || "N/A",
      country: normalizePartnerCountry(cust.country),
      creditLimitDays: Number(cust.creditLimitDays || 0),
      creditLimitAmount: Number(cust.creditLimitAmount || 0),
    };

    const serverResult = await pushCustomerToServer(newCust, "create");
    if (!serverResult.ok) {
      toast.error(`Failed to save customer to database: ${serverResult.error}`);
      return null;
    }

    const finalCust = serverResult.saved || newCust;
    const updated = [finalCust, ...customers.filter(c => c.id !== finalCust.id)];
    setCustomers(updated);
    localStorage.setItem(`company_${activeCompanyId}_customers`, JSON.stringify(updated));
    notifyMasterLedgersUpdated(activeCompanyId);
    toast.success(`Saved Customer "${finalCust.name}" to PostgreSQL database!`);
    if (duplicateGstMatches.length > 0) {
      toast.warning(formatDuplicateGstWarningMessage(cleanGst, duplicateGstMatches), {
        duration: 10_000,
      });
    }
    return finalCust;
  };

  const handleUpdateCustomer = async (idOrCust: string | Customer, maybeData?: Partial<Customer>) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Updating customers is not allowed in All Companies combined view. Switch to a specific company branch.");
      return false;
    }
    const targetId = typeof idOrCust === "string" ? idOrCust : (idOrCust as any)?.id;
    const patchData = typeof idOrCust === "string" ? (maybeData || {}) : idOrCust;
    const current = customers.find(c => c.id === targetId);
    const merged = { ...current, ...patchData };

    const cleanName = String(merged.name || "").trim();
    const cleanEmail = String(merged.email || "").trim();
    const cleanPhone = String(merged.phone || "").trim();
    const cleanGst = String(merged.gstNo || "").trim();

    if (!cleanName) {
      toast.error("Please enter Customer Name (Mandatory)!");
      return false;
    }

    const otherCustomers = customers.filter(c => c.id !== targetId);
    const normName = cleanName.toLowerCase();
    const normEmail = cleanEmail.toLowerCase();
    const normPhone = cleanPhone.toLowerCase();
    const normGst = cleanGst.toLowerCase();

    if (otherCustomers.some(c => c.name && c.name.trim().toLowerCase() === normName)) {
      toast.error(`❌ Duplicate Entry: Another customer with Name "${cleanName}" already exists!`);
      return false;
    }
    if (normEmail && normEmail !== "n/a" && otherCustomers.some(c => c.email && c.email.trim().toLowerCase() === normEmail)) {
      toast.error(`❌ Duplicate Entry: Another customer with Email "${cleanEmail}" already exists!`);
      return false;
    }
    if (normPhone && normPhone !== "n/a" && otherCustomers.some(c => c.phone && c.phone.trim().toLowerCase() === normPhone)) {
      toast.error(`❌ Duplicate Entry: Another customer with Phone Number "${cleanPhone}" already exists!`);
      return false;
    }

    const duplicateGstMatches = findDuplicateGstMatches({
      gstNo: cleanGst,
      customers,
      suppliers,
      excludeId: targetId,
      excludeRole: "Customer",
    });

    const updatedCust: Customer = {
      ...(current || {}),
      ...patchData,
      id: targetId,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone || "N/A",
      gstNo: cleanGst || "URP",
      country: normalizePartnerCountry(merged.country),
    } as Customer;

    const serverResult = await pushCustomerToServer(updatedCust, "update");
    if (!serverResult.ok) {
      toast.error(`Failed to update customer in database: ${serverResult.error}`);
      return false;
    }

    const finalCust = serverResult.saved || updatedCust;
    const updated = customers.map(c => c.id === targetId ? finalCust : c);
    setCustomers(updated);
    localStorage.setItem(`company_${activeCompanyId}_customers`, JSON.stringify(updated));
    notifyMasterLedgersUpdated(activeCompanyId);
    toast.success(`Updated Customer "${finalCust.name || 'Account'}"`);
    if (duplicateGstMatches.length > 0) {
      toast.warning(formatDuplicateGstWarningMessage(cleanGst, duplicateGstMatches), {
        duration: 10_000,
      });
    }
    return true;
  };

  const handleDeleteCustomer = async (id: string) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Deleting customers is not allowed in All Companies combined view. Switch to a specific company branch.");
      return false;
    }
    const updated = customers.filter(c => c && c.id !== id);
    setCustomers(updated);
    localStorage.setItem(`company_${activeCompanyId}_customers`, JSON.stringify(updated));
    await fetch(`/api/customers/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "X-Company-Id": activeCompanyId },
    }).catch(() => {});
    notifyMasterLedgersUpdated(activeCompanyId);
    toast.success("Customer removed.");
    return true;
  };

  const pushSupplierToServer = async (
    supp: Supplier,
    mode: "create" | "update" = "create"
  ): Promise<{ ok: boolean; saved?: Supplier; error?: string }> => {
    const headers = { "Content-Type": "application/json", "X-Company-Id": activeCompanyId };
    const init = { headers, body: JSON.stringify(supp) };
    try {
      const res =
        mode === "create"
          ? await fetch("/api/suppliers", { method: "POST", ...init })
          : await fetch(`/api/suppliers/${encodeURIComponent(supp.id)}`, { method: "PUT", ...init });
      if (!res.ok) {
        if (mode === "update") {
          const fallbackRes = await fetch("/api/suppliers", { method: "POST", ...init });
          if (fallbackRes.ok) {
            return { ok: true, saved: await fallbackRes.json().catch(() => supp) };
          }
          const fbErr = await fallbackRes.json().catch(() => ({}));
          return { ok: false, error: fbErr?.error || `HTTP ${fallbackRes.status}` };
        }
        const errBody = await res.json().catch(() => ({}));
        return { ok: false, error: errBody?.error || `HTTP ${res.status}` };
      }
      return { ok: true, saved: await res.json().catch(() => supp) };
    } catch (err: any) {
      console.warn("Supplier server sync failed:", err);
      const msg = err?.message || "Network error";
      return {
        ok: false,
        error: /failed to fetch/i.test(msg)
          ? "Backend server unreachable (run 'npm run dev' and open http://localhost:5173)"
          : msg,
      };
    }
  };

  const handleAddSupplier = async (supp: Omit<Supplier, "id">) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Adding suppliers is not allowed in All Companies combined view. Switch to a specific company branch.");
      return null;
    }

    const cleanName = String(supp.name || "").trim();
    const cleanEmail = String(supp.email || "").trim();
    const cleanPhone = String(supp.phone || "").trim();
    const cleanGst = String(supp.gstNo || "").trim();
    const cleanAddress = String(supp.address || "").trim();

    if (!cleanName) {
      toast.error("Please enter Supplier Name (Mandatory)!");
      return null;
    }

    // Uniqueness Checks (only check email/phone/gst when non-empty)
    const normName = cleanName.toLowerCase();
    const normEmail = cleanEmail.toLowerCase();
    const normPhone = cleanPhone.toLowerCase();
    const normGst = cleanGst.toLowerCase();

    if (suppliers.some(s => s.name && s.name.trim().toLowerCase() === normName)) {
      toast.error(`❌ Duplicate Entry: Supplier with Name "${cleanName}" already exists!`);
      return null;
    }
    if (normEmail && normEmail !== "n/a" && suppliers.some(s => s.email && s.email.trim().toLowerCase() === normEmail)) {
      toast.error(`❌ Duplicate Entry: Supplier with Email "${cleanEmail}" already exists!`);
      return null;
    }
    if (normPhone && normPhone !== "n/a" && suppliers.some(s => s.phone && s.phone.trim().toLowerCase() === normPhone)) {
      toast.error(`❌ Duplicate Entry: Supplier with Phone Number "${cleanPhone}" already exists!`);
      return null;
    }

    const duplicateGstMatches = findDuplicateGstMatches({
      gstNo: cleanGst,
      customers,
      suppliers,
      excludeRole: "Supplier",
    });

    const newSupp: Supplier = {
      ...supp,
      id: `supp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone || "N/A",
      gstNo: cleanGst || "URP",
      address: cleanAddress || "N/A",
      country: normalizePartnerCountry(supp.country),
      currency: String((supp as any).currency || "MVR").toUpperCase() === "USD" ? "USD" : "MVR",
      creditLimitDays: Number((supp as any).creditLimitDays || 0),
      creditLimitAmount: Number((supp as any).creditLimitAmount || 0),
    };

    const serverResult = await pushSupplierToServer(newSupp, "create");
    if (!serverResult.ok) {
      toast.error(`Failed to save supplier to database: ${serverResult.error}`);
      return null;
    }

    const finalSupp = serverResult.saved || newSupp;
    const updated = [finalSupp, ...suppliers.filter(s => s.id !== finalSupp.id)];
    setSuppliers(updated);
    localStorage.setItem(`company_${activeCompanyId}_suppliers`, JSON.stringify(updated));
    notifyMasterLedgersUpdated(activeCompanyId);
    toast.success(`Saved Supplier "${finalSupp.name}" to PostgreSQL database!`);
    if (duplicateGstMatches.length > 0) {
      toast.warning(formatDuplicateGstWarningMessage(cleanGst, duplicateGstMatches), {
        duration: 10_000,
      });
    }
    return finalSupp;
  };

  const handleUpdateSupplier = async (idOrSupp: string | Supplier, maybeData?: Partial<Supplier>) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Updating suppliers is not allowed in All Companies combined view. Switch to a specific company branch.");
      return false;
    }
    const targetId = typeof idOrSupp === "string" ? idOrSupp : (idOrSupp as any)?.id;
    const patchData = typeof idOrSupp === "string" ? (maybeData || {}) : idOrSupp;
    const current = suppliers.find(s => s.id === targetId);
    const merged = { ...current, ...patchData };

    const cleanName = String(merged.name || "").trim();
    const cleanEmail = String(merged.email || "").trim();
    const cleanPhone = String(merged.phone || "").trim();
    const cleanGst = String(merged.gstNo || "").trim();

    if (!cleanName) {
      toast.error("Please enter Supplier Name (Mandatory)!");
      return false;
    }

    const otherSuppliers = suppliers.filter(s => s.id !== targetId);
    const normName = cleanName.toLowerCase();
    const normEmail = cleanEmail.toLowerCase();
    const normPhone = cleanPhone.toLowerCase();
    const normGst = cleanGst.toLowerCase();

    if (otherSuppliers.some(s => s.name && s.name.trim().toLowerCase() === normName)) {
      toast.error(`❌ Duplicate Entry: Another supplier with Name "${cleanName}" already exists!`);
      return false;
    }
    if (normEmail && normEmail !== "n/a" && otherSuppliers.some(s => s.email && s.email.trim().toLowerCase() === normEmail)) {
      toast.error(`❌ Duplicate Entry: Another supplier with Email "${cleanEmail}" already exists!`);
      return false;
    }
    if (normPhone && normPhone !== "n/a" && otherSuppliers.some(s => s.phone && s.phone.trim().toLowerCase() === normPhone)) {
      toast.error(`❌ Duplicate Entry: Another supplier with Phone Number "${cleanPhone}" already exists!`);
      return false;
    }

    const duplicateGstMatches = findDuplicateGstMatches({
      gstNo: cleanGst,
      customers,
      suppliers,
      excludeId: targetId,
      excludeRole: "Supplier",
    });

    const updatedSupp: Supplier = {
      ...(current || {}),
      ...patchData,
      id: targetId,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone || "N/A",
      gstNo: cleanGst || "URP",
      country: normalizePartnerCountry(merged.country),
    } as Supplier;

    const serverResult = await pushSupplierToServer(updatedSupp, "update");
    if (!serverResult.ok) {
      toast.error(`Failed to update supplier in database: ${serverResult.error}`);
      return false;
    }

    const finalSupp = serverResult.saved || updatedSupp;
    const updated = suppliers.map(s => s.id === targetId ? finalSupp : s);
    setSuppliers(updated);
    localStorage.setItem(`company_${activeCompanyId}_suppliers`, JSON.stringify(updated));
    notifyMasterLedgersUpdated(activeCompanyId);
    toast.success(`Updated Supplier "${finalSupp.name || 'Account'}"`);
    if (duplicateGstMatches.length > 0) {
      toast.warning(formatDuplicateGstWarningMessage(cleanGst, duplicateGstMatches), {
        duration: 10_000,
      });
    }
    return true;
  };

  const handleDeleteSupplier = async (id: string) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Deleting suppliers is not allowed in All Companies combined view. Switch to a specific company branch.");
      return false;
    }
    const updated = suppliers.filter(s => s && s.id !== id);
    setSuppliers(updated);
    localStorage.setItem(`company_${activeCompanyId}_suppliers`, JSON.stringify(updated));
    await fetch(`/api/suppliers/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "X-Company-Id": activeCompanyId },
    }).catch(() => {});
    notifyMasterLedgersUpdated(activeCompanyId);
    toast.success("Supplier removed.");
    return true;
  };

  const handleAddUser = async (userData: Record<string, any>) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Adding employees is not allowed in All Companies combined view.");
      return null;
    }
    const empName = String(userData.employeeName || userData.name || "").trim();
    if (!empName) {
      toast.error("Please enter Employee Name (Mandatory)!");
      return null;
    }
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify({ ...userData, employeeName: empName }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        toast.error(`Failed to save employee to database: ${errBody?.error || res.statusText}`);
        return null;
      }
      const savedUser = await res.json();
      const updated = [...users.filter((u) => u.id !== savedUser.id), savedUser];
      setUsers(updated);
      localStorage.setItem(`company_${activeCompanyId}_users`, JSON.stringify(updated));
      localStorage.setItem("master_users", JSON.stringify(updated));
      toast.success(`Saved Employee "${savedUser.employeeName}" (User ID: "${savedUser.username}") to database!`);
      return savedUser;
    } catch (err: any) {
      toast.error(`Failed to save employee: ${err?.message || "Network error"}`);
      return null;
    }
  };

  const handleUpdateUser = async (id: string, patchData: Record<string, any>) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Updating employees is not allowed in All Companies combined view.");
      return false;
    }
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify(patchData),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        toast.error(`Failed to update employee: ${errBody?.error || res.statusText}`);
        return false;
      }
      const savedUser = await res.json();
      const updated = users.map((u) => (u.id === id ? savedUser : u));
      setUsers(updated);
      localStorage.setItem(`company_${activeCompanyId}_users`, JSON.stringify(updated));
      localStorage.setItem("master_users", JSON.stringify(updated));
      return true;
    } catch (err: any) {
      toast.error(`Failed to update employee: ${err?.message || "Network error"}`);
      return false;
    }
  };

  const handleDeleteUser = async (id: string) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Deleting employees is not allowed in All Companies combined view.");
      return false;
    }
    const updated = users.filter((u) => u && u.id !== id);
    setUsers(updated);
    localStorage.setItem(`company_${activeCompanyId}_users`, JSON.stringify(updated));
    localStorage.setItem("master_users", JSON.stringify(updated));
    await fetch(`/api/users/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "X-Company-Id": activeCompanyId },
    }).catch(() => {});
    return true;
  };

  const handleAddEntry = async (ePayload: any) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Billing and creating transactions are disabled in All Companies combined view. Please switch to a specific company branch.");
      return null;
    }
    const hasExplicitInvoiceNo = Boolean(ePayload.invoiceNo && String(ePayload.invoiceNo).trim());
    let invNo = hasExplicitInvoiceNo
      ? String(ePayload.invoiceNo).trim()
      : computeNextSequentialEntryInvoiceNo(entries, ePayload);
    const computedSubTotal = getStockEntrySubTotal(ePayload);
    const computedGrandTotal = getStockEntryGrandTotal(ePayload);
    const nowIso = new Date().toISOString();
    const newEntry: StockEntry = {
      ...ePayload,
      subTotal: computedSubTotal,
      grandTotal: computedGrandTotal,
      id: `entry_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      invoiceNo: invNo,
      createdAt: ePayload.createdAt || nowIso,
    };

    const isDirectSalesBill =
      newEntry.type === "out" &&
      (!newEntry.subType || newEntry.subType === "billing" || newEntry.subType === "sales") &&
      !newEntry.note?.includes("Auto-generated");

    const matchedDeliveredDn =
      isDirectSalesBill && newEntry.deliveryNoteNo
        ? (entries || []).find(
            (d) =>
              d &&
              d.type === "out" &&
              (d.invoiceNo === newEntry.deliveryNoteNo || d.id === newEntry.deliveryNoteNo) &&
              d.deliveryStatus === "delivered"
          )
        : undefined;

    // Stamp posting time and 6-hour hold window on every posted Sales Bill (Cash or Credit)
    // until its Delivery Note is accepted & marked delivered (auto-releases after 6 hours).
    if (isDirectSalesBill) {
      const postedNowMs = Date.now();
      newEntry.createdAt = newEntry.createdAt || new Date(postedNowMs).toISOString();
      if (matchedDeliveredDn) {
        newEntry.deliveryStatus = "delivered";
        newEntry.finalDeliveryStatus = matchedDeliveredDn.finalDeliveryStatus || "not_delivered";
        if (matchedDeliveredDn.finalDeliveredAt) newEntry.finalDeliveredAt = matchedDeliveredDn.finalDeliveredAt;
        if (matchedDeliveredDn.finalDeliveredBy) newEntry.finalDeliveredBy = matchedDeliveredDn.finalDeliveredBy;
      } else {
        // Billed Sales invoices ALWAYS start as NOT DELIVERED until the user switches them to DELIVERED in Delivery Note History
        newEntry.deliveryStatus = "not_delivered";
        newEntry.finalDeliveryStatus = "not_delivered";
        if (Array.isArray(newEntry.items)) {
          newEntry.items = newEntry.items.map((it) => ({ ...it, deliveryStatus: "not_delivered" as const }));
        }
        newEntry.holdExpiresAt =
          newEntry.holdExpiresAt || new Date(postedNowMs + SALES_BILL_HOLD_DURATION_MS).toISOString();
      }
    }

    // Billed Purchase invoices (not pulled from an already-received GRN) ALWAYS start as NOT RECEIVED
    // in GRN History until the user manually switches them to RECEIVED.
    const isDirectPurchaseBill =
      newEntry.type === "in" &&
      (!newEntry.subType || newEntry.subType === "billing") &&
      !newEntry.note?.includes("Auto-generated");
    if (isDirectPurchaseBill) {
      const hasLinkedGrnRef = Boolean(
        newEntry.grnNo || newEntry.pulledGrnId || (newEntry as any).isFromGrn
      );
      if (!hasLinkedGrnRef) {
        newEntry.deliveryStatus = "not_delivered";
        if (Array.isArray(newEntry.items)) {
          newEntry.items = newEntry.items.map((it) => ({ ...it, deliveryStatus: "not_delivered" as const }));
        }
      }
    }

    // Enforce customer credit amount limit on Sales Billing credit invoices
    if (
      newEntry.type === "out" &&
      (!newEntry.subType || newEntry.subType === "billing" || newEntry.subType === "sales")
    ) {
      const pays = getNormalizedEntryPayments(newEntry);
      const creditPortion =
        pays.length > 0
          ? pays.filter((p) => p.method === "credit").reduce((s, p) => s + p.amount, 0)
          : newEntry.paymentType === "credit"
          ? computedGrandTotal
          : 0;
      if (creditPortion > 0.01) {
        const matchedCust = customers.find(
          (c) => c && normalizeCreditPartnerKey(c.name) === normalizeCreditPartnerKey(newEntry.partner)
        );
        const creditLimitCheck = evaluateCustomerCreditLimit({
          customer: matchedCust,
          partnerName: newEntry.partner,
          entries,
          activeCompanyId,
          proposedCreditAmount: creditPortion,
        });
        if (creditLimitCheck.exceeded) {
          toast.error(creditLimitCheck.message, { id: "sales-credit-limit-exceeded" });
          return null;
        }
      }
    }

    // Strictly enforce Out of Stock & Held Stock validation (Quotations + 6h Posted Sales Bill Delivery Holds)
    // for Billing, Delivery Note, and Stock Transfer.
    // (Sales Quotation explicitly allows quoting out-of-stock items; Credit Note is a return;
    // converting an already-delivered Delivery Note skips duplicate stock check.)
    const shouldValidateOutboundStock =
      !matchedDeliveredDn &&
      newEntry.type === "out" &&
      newEntry.subType !== "credit_note" &&
      newEntry.subType !== "quotation" &&
      newEntry.items &&
      newEntry.items.length > 0;

    if (shouldValidateOutboundStock && newEntry.items) {
      const fallbackGodown = activeCompany.godowns[0] || "A";
      const holdSummary = computeHeldStockSummary(entries, products, {
        excludeQuotationId: newEntry.pulledQuotationId,
        excludeQuotationNo: newEntry.quotationNo,
        fallbackGodown,
        activeCompanyId,
      });

      // Aggregate requested quantity per (productId, godown) so split lines cannot bypass limits
      const requestedMap = new Map<string, { prod: Product; godown: string; reqQty: number }>();
      for (const item of newEntry.items) {
        const prod = products.find(p => p && p.id === item.productId);
        if (!prod) continue;
        const itemGodown = normalizeHoldGodown(item.godown, fallbackGodown);
        const multiplier = getPackingMultiplier(item.packingType, prod.unit);
        const effectiveQty = (item.quantity || 0) * multiplier;
        const key = `${prod.id}::${itemGodown.toUpperCase()}`;
        const prev = requestedMap.get(key);
        requestedMap.set(key, {
          prod,
          godown: itemGodown,
          reqQty: (prev?.reqQty || 0) + effectiveQty,
        });
      }

      for (const { prod, godown: itemGodown, reqQty } of requestedMap.values()) {
        const gStocks = prod.godownStocks || {};
        const matchedKey = Object.keys(gStocks).find(
          (k) => normalizeHoldGodown(k, fallbackGodown).toUpperCase() === itemGodown.toUpperCase()
        );
        const gStock =
          matchedKey !== undefined
            ? Number(gStocks[matchedKey] || 0)
            : Object.keys(gStocks).length > 0
            ? 0
            : Number(prod.stock || 0);
        const heldQty = holdSummary.getHeldQty(prod.id, itemGodown);
        const availableUnheld = Math.max(0, gStock - heldQty);

        if (availableUnheld <= 0 || availableUnheld + 1e-6 < reqQty) {
          if (heldQty > 0) {
            const holdingDetails = holdSummary.getHoldingQuotations(prod.id, itemGodown);
            const holdingRefs = Array.from(new Set(holdingDetails.map((h) => h.refNo))).join(", ");
            const hasBillHold = holdingDetails.some((h) => h.sourceType === "sales_bill");
            const hasQuoteHold = holdingDetails.some((h) => h.sourceType !== "sales_bill");
            if (hasBillHold && !hasQuoteHold) {
              toast.error(
                `🔒 STOCK HELD BY PENDING SALES BILL (${holdingRefs}): "${prod.name}" has ${gStock} ${prod.unit || "units"} in Godown ${itemGodown}, but ${heldQty} is ON HOLD awaiting Delivery Note acceptance (auto-releases after 6 hrs). Available: ${availableUnheld} ${prod.unit || "units"} (Requested: ${reqQty}).`
              );
            } else if (hasBillHold && hasQuoteHold) {
              toast.error(
                `🔒 STOCK ON HOLD (${holdingRefs}): "${prod.name}" has ${gStock} ${prod.unit || "units"} in Godown ${itemGodown}, but ${heldQty} is ON HOLD by pending Sales Bill(s) (6h hold) / Quotation(s). Available: ${availableUnheld} ${prod.unit || "units"} (Requested: ${reqQty}).`
              );
            } else {
              toast.error(
                `🔒 STOCK HELD BY QUOTATION (${holdingRefs}): "${prod.name}" has ${gStock} ${prod.unit || "units"} in Godown ${itemGodown}, but ${heldQty} is ON HOLD. Available: ${availableUnheld} ${prod.unit || "units"} (Requested: ${reqQty}). Cancel the quotation in Pull Quotation to release stock.`
              );
            }
          } else {
            toast.error(
              `❌ SALES BILLING BLOCKED: Product "${prod.name}" is OUT OF STOCK in Godown ${itemGodown}! (Available Stock: ${gStock} ${prod.unit || "units"}, Requested: ${reqQty} ${prod.unit || "units"}). Please update stock or select another godown.`
            );
          }
          return null;
        }
      }
    }

    // Persist primary entry to PostgreSQL FIRST so:
    // 1) Concurrent saves receive race-free sequential document numbers (SL01, PUR01, QTN01, DN01, GRN01, PO01, CN01, DBN01, TRF01, LOG01).
    // 2) If posting fails on the server or network, we return null WITHOUT mutating local stock/entries
    //    and WITHOUT clearing the user's billing form inputs (inputs are cleared ONLY when the bill is actually posted).
    const apiHeaders = { "Content-Type": "application/json", "X-Company-Id": activeCompanyId };
    try {
      const primaryPayload: any = hasExplicitInvoiceNo
        ? newEntry
        : { ...newEntry, invoiceNo: undefined };
      const primaryRes = await fetch("/api/entries", {
        method: "POST",
        headers: apiHeaders,
        body: JSON.stringify(primaryPayload),
      });
      if (!primaryRes.ok) {
        const errBody = await primaryRes.json().catch(() => ({}));
        const errMsg = errBody?.error || primaryRes.statusText || `HTTP ${primaryRes.status}`;
        console.warn("Entry server save failed:", errMsg);
        toast.error(`Bill was NOT posted: ${errMsg}. Your inputs have been kept so you can fix & retry.`);
        return null;
      }
      const savedPrimary = await primaryRes.json().catch(() => null);
      if (savedPrimary?.invoiceNo) {
        invNo = String(savedPrimary.invoiceNo).trim();
        newEntry.invoiceNo = invNo;
      }
      if (savedPrimary?.createdAt) {
        newEntry.createdAt = savedPrimary.createdAt;
      }
    } catch (e: any) {
      console.warn("Entry server sync failed:", e);
      toast.error(`Bill was NOT posted (${e?.message || "Network error"}). Your inputs have been kept so you can retry.`);
      return null;
    }

    // Update stock levels only AFTER PostgreSQL confirms the bill is posted:
    // Sales: ONLY when the Delivery Note is marked as DELIVERED, then only the stock must minus from the mentioned godown.
    // Purchase: ONLY when the GRN is marked as DELIVERED, then only the stock must add to the mentioned godown.
    // Stock transfers, credit notes, and debit notes update stock directly.
    const updatedProducts = [...products];

    const shouldUpdateStock = (() => {
      if (!newEntry.items || newEntry.items.length === 0) return false;
      if (newEntry.subType === "quotation" || newEntry.subType === "purchase_order" || newEntry.subType === "logistics") return false;
      if (newEntry.subType === "stock_transfer") {
        const leg = getStockTransferLegStatus(newEntry);
        return leg.isSourceDelivered || leg.isDestinationReceived;
      }
      if (newEntry.subType === "credit_note" || newEntry.subType === "debit_note") return true;

      // Purchase Billing: If pulled from/linked to a GRN, the GRN already updated stock upon GRN creation/delivery. Skip duplicate stock update.
      if (newEntry.type === "in" && (newEntry.subType === "billing" || !newEntry.subType)) {
        if (newEntry.grnNo || newEntry.pulledGrnId || (newEntry as any).isFromGrn) return false;
        return newEntry.deliveryStatus === "delivered";
      }

      // Sales Billing: If pulled from/linked to a Delivery Note, the Delivery Note already updated stock upon DN creation/delivery. Skip duplicate stock update.
      if (newEntry.type === "out" && (newEntry.subType === "billing" || !newEntry.subType)) {
        if (newEntry.deliveryNoteNo) return false;
        return newEntry.deliveryStatus === "delivered";
      }

      // Standalone GRN updates stock when delivered
      if (newEntry.type === "in" && newEntry.subType === "grn") {
        return newEntry.deliveryStatus === "delivered";
      }

      // Standalone Delivery Note updates stock when delivered
      if (newEntry.type === "out" && (newEntry.subType === "delivery_note" || newEntry.subType === "sales-delivery")) {
        return newEntry.deliveryStatus === "delivered";
      }

      return false;
    })();

    if (shouldUpdateStock) {
      const touchedIds = new Set<string>();
      newEntry.items.forEach(item => {
        const pIdx = updatedProducts.findIndex(p => p.id === item.productId);
        if (pIdx !== -1) {
          const p = { ...updatedProducts[pIdx] };
          const gStocks = { ...(p.godownStocks || {}) };
          const multiplier = getPackingMultiplier(item.packingType, p.unit);
          const effectiveQty = roundStockQty((item.quantity || 0) * multiplier);
          const targetG = item.targetGodown || newEntry.targetGodown;

          if (newEntry.subType === "stock_transfer" && targetG) {
            const leg = getStockTransferLegStatus(newEntry);
            let fromG = item.godown || newEntry.fromGodown || "A";
            if (fromG === "1" || fromG === "Godown 1") fromG = "A";
            if (leg.isSourceDelivered) {
              gStocks[fromG] = Math.max(0, roundStockQty((Number(gStocks[fromG]) || 0) - effectiveQty));
            }
            if (leg.isDestinationReceived) {
              gStocks[targetG] = roundStockQty((Number(gStocks[targetG]) || 0) + effectiveQty);
            }
          } else {
            const change = newEntry.type === "in" ? effectiveQty : -effectiveQty;
            const rawTgtG = item.godown || (newEntry.type === "in" ? "A" : "A");
            const tgtG = (rawTgtG === "1" || rawTgtG === "Godown 1") ? "A" : rawTgtG;
            gStocks[tgtG] = Math.max(0, roundStockQty((Number(gStocks[tgtG]) || 0) + change));
          }

          p.godownStocks = gStocks;
          p.stock = roundStockQty(Object.values(gStocks).reduce((a, b) => Number(a) + Number(b), 0));
          updatedProducts[pIdx] = p;
          touchedIds.add(p.id);
        }
      });
      setProducts(updatedProducts);
      localStorage.setItem(`company_${activeCompanyId}_products`, JSON.stringify(updatedProducts));
      // Persist updated godown/total stocks to PostgreSQL immediately (e.g. Stock Transfers, Credit/Debit Notes)
      const syncHeaders = { "Content-Type": "application/json", "X-Company-Id": activeCompanyId };
      for (const pid of touchedIds) {
        const updatedP = updatedProducts.find(x => x.id === pid);
        if (updatedP) {
          fetch(`/api/products/${encodeURIComponent(updatedP.id)}`, {
            method: "PUT",
            headers: syncHeaders,
            body: JSON.stringify(updatedP),
          }).catch(() => {});
        }
      }
    }

    const newEntriesList = [newEntry];
    const autoLinkedEntries: StockEntry[] = [];

    // Every Sales Bill MUST store a linked record in Delivery Note History starting as NOT DELIVERED
    if (newEntry.type === "out" && (newEntry.subType === "billing" || !newEntry.subType) && !newEntry.note?.includes("Auto-generated")) {
      if (!newEntry.deliveryNoteNo) {
        const dnEntry: StockEntry = {
          ...newEntry,
          id: `entry_dn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          subType: "delivery_note",
          invoiceNo: `DN-${invNo}`,
          billedInvoiceNo: invNo,
          note: `Auto-generated Delivery Note for Sales Bill #${invNo}`,
          deliveryStatus: "not_delivered",
          finalDeliveryStatus: "not_delivered",
          items: Array.isArray(newEntry.items)
            ? newEntry.items.map((it) => ({ ...it, deliveryStatus: "not_delivered" as const }))
            : newEntry.items,
          createdAt: newEntry.createdAt,
          holdExpiresAt: newEntry.holdExpiresAt,
        };
        newEntriesList.push(dnEntry);
        autoLinkedEntries.push(dnEntry);
      }
    }

    // Purchase Bill & Goods Receipt Note (GRN) Linking:
    // User Requirement:
    // 1) If GRN was billed first (pulled into Purchase Bill), the Purchase Bill should NOT create an auto-GRN and NOT save twice in GRN history.
    // 2) If Purchase Bill is billed directly before GRN, it MUST rise in GRN history (auto-generate a GRN) with delivered or not delivered status.
    if (newEntry.type === "in" && (newEntry.subType === "billing" || !newEntry.subType) && !newEntry.note?.includes("Auto-generated")) {
      const rawGrnNo = (newEntry.grnNo || "").replace(/^#/, "").trim();
      const grnTarget = rawGrnNo.toLowerCase();
      const grnClean = grnTarget.replace(/^(grn|bill|po)-?/, "");
      const rawPulledGrnId = (newEntry.pulledGrnId || "").replace(/^#/, "").trim();
      const pulledGrnIdTarget = rawPulledGrnId.toLowerCase();
      const isExplicitFromGrn = !!(newEntry as any).isFromGrn;

      const noteGrnMatch = (newEntry.note || "").match(/(?:Goods Receipt Note|Goods Receive Note|GRN)\s*#?([A-Za-z0-9\/\-\.]+)/i);
      const noteGrnRef = noteGrnMatch ? noteGrnMatch[1].replace(/^#/, "").trim().toLowerCase() : "";
      const noteGrnClean = noteGrnRef ? noteGrnRef.replace(/^(grn|bill|po)-?/, "") : "";

      const hasPriorGRN = isExplicitFromGrn || !!grnTarget || !!pulledGrnIdTarget || !!noteGrnRef || (entries || []).some(e => {
        if (!e || e.type !== "in") return false;
        const isGRN = e.subType === "grn" || e.subType === "purchase-grn" || e.subType === "purchase_grn" || (e.invoiceNo && e.invoiceNo.startsWith("GRN"));
        if (!isGRN) return false;
        const eInv = (e.invoiceNo || "").toLowerCase().trim();
        const eClean = eInv.replace(/^(grn|bill|po)-?/, "");
        const eId = (e.id || "").toLowerCase().trim();

        if (newEntry.poNo && e.poNo && e.poNo.toLowerCase().trim() === newEntry.poNo.toLowerCase().trim()) return true;
        if (grnTarget && (eInv === grnTarget || eId === grnTarget || (grnClean.length >= 4 && eClean === grnClean))) return true;
        if (pulledGrnIdTarget && (eId === pulledGrnIdTarget || eInv === pulledGrnIdTarget)) return true;
        if (noteGrnRef && (eInv === noteGrnRef || eId === noteGrnRef || (noteGrnClean.length >= 4 && eClean === noteGrnClean))) return true;
        return false;
      });

      if (!hasPriorGRN) {
        // Direct Purchase Bill billed before GRN -> ALWAYS starts as NOT RECEIVED in GRN history
        // until the user switches it to RECEIVED in GRN History.
        const grnEntry: StockEntry = {
          ...newEntry,
          id: `entry_grn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          subType: "grn",
          invoiceNo: `GRN-${invNo}`,
          note: `Auto-generated Goods Receipt Note for Purchase Bill #${invNo}`,
          deliveryStatus: "not_delivered",
          items: Array.isArray(newEntry.items)
            ? newEntry.items.map((it) => ({ ...it, deliveryStatus: "not_delivered" as const }))
            : newEntry.items,
          billedInvoiceNo: newEntry.invoiceNo,
          isBilled: true,
        };
        newEntriesList.push(grnEntry);
        autoLinkedEntries.push(grnEntry);
      }
    }

    let existingEntries = [...entries];
    if (newEntry.quotationNo || newEntry.pulledQuotationId || newEntry.deliveryNoteNo || newEntry.grnNo || newEntry.poNo || newEntry.pulledGrnId || newEntry.pulledPoId || (newEntry as any).isFromGrn || newEntry.note?.match(/GRN/i)) {
      const dnTarget = (newEntry.deliveryNoteNo || "").toLowerCase().trim();
      const dnClean = dnTarget.replace(/^(dn|inv|sl|dln)-?/, "");
      const rawGrnNo = (newEntry.grnNo || "").replace(/^#/, "").trim();
      const grnTarget = rawGrnNo.toLowerCase();
      const grnClean = grnTarget.replace(/^(grn|bill|pur|po)-?/, "");
      const poTarget = (newEntry.poNo || "").toLowerCase().trim();
      const poClean = poTarget.replace(/^(po|bill|grn)-?/, "");
      const pulledGrnIdTarget = (newEntry.pulledGrnId || "").replace(/^#/, "").toLowerCase().trim();
      const pulledPoIdTarget = (newEntry.pulledPoId || "").replace(/^#/, "").toLowerCase().trim();

      const noteGrnMatch = (newEntry.note || "").match(/(?:Goods Receipt Note|Goods Receive Note|GRN)\s*#?([A-Za-z0-9\/\-\.]+)/i);
      const noteGrnRef = noteGrnMatch ? noteGrnMatch[1].replace(/^#/, "").trim().toLowerCase() : "";
      const noteGrnClean = noteGrnRef ? noteGrnRef.replace(/^(grn|bill|pur|po)-?/, "") : "";

      existingEntries = existingEntries.map(e => {
        if (!e) return e;
        const eSub = String(e.subType || "").toLowerCase();
        const eInv = (e.invoiceNo || "").toLowerCase().trim();
        const eClean = eInv.replace(/^(dn|inv|sl|dln|grn|bill|pur|po)-?/, "");
        const eId = (e.id || "").toLowerCase().trim();
        const eShortGrn = eId ? `grn-${eId.slice(0, 6)}` : "";
        const eShortPo = eId ? `po-${eId.slice(0, 6)}` : "";

        const eIsDn = e.type === "out" && (eSub === "delivery_note" || eSub === "sales-delivery" || eInv.startsWith("dn"));
        const eIsGrn = e.type === "in" && (eSub === "grn" || eSub === "purchase-grn" || eSub === "purchase_grn" || eInv.startsWith("grn"));
        const eIsPo = e.type === "in" && (eSub === "purchase_order" || eInv.startsWith("po"));

        const matchesQTN =
          newEntry.subType !== "quotation" &&
          isQuotationEntry(e) &&
          (matchesQuotationIdentifier(e, newEntry.pulledQuotationId) ||
            matchesQuotationIdentifier(e, newEntry.quotationNo));

        const matchesDN = eIsDn && Boolean(dnTarget) && (
          eInv === dnTarget ||
          eId === dnTarget ||
          (dnClean.length >= 4 && eClean === dnClean) ||
          (dnClean.length >= 4 && eId.includes(dnClean))
        );
        const matchesGRN = eIsGrn && ((grnTarget && (
          eInv === grnTarget ||
          eId === grnTarget ||
          (eShortGrn && eShortGrn === grnTarget) ||
          (grnClean.length >= 4 && eClean === grnClean) ||
          (grnClean.length >= 4 && eId.includes(grnClean))
        )) || (pulledGrnIdTarget && (eId === pulledGrnIdTarget || eInv === pulledGrnIdTarget || (eShortGrn && eShortGrn === pulledGrnIdTarget)))
           || (noteGrnRef && (eInv === noteGrnRef || eId === noteGrnRef || (eShortGrn && eShortGrn === noteGrnRef) || (noteGrnClean.length >= 4 && eClean === noteGrnClean))));

        const matchesPO = eIsPo && ((poTarget && (
          eInv === poTarget ||
          eId === poTarget ||
          (eShortPo && eShortPo === poTarget) ||
          (poClean.length >= 4 && eClean === poClean) ||
          (poClean.length >= 4 && eId.includes(poClean))
        )) || (pulledPoIdTarget && (eId === pulledPoIdTarget || eInv === pulledPoIdTarget || (eShortPo && eShortPo === pulledPoIdTarget))));

        if (matchesQTN) {
          return { ...e, isBilled: true, billedInvoiceNo: newEntry.invoiceNo, quotationStatus: "billed" as const };
        }
        if (matchesDN || matchesGRN) {
          return { ...e, isBilled: true, billedInvoiceNo: newEntry.invoiceNo };
        }
        if (matchesPO) {
          return { ...e, isBilled: true, isFulfilled: true, fulfilledInGRN: newEntry.invoiceNo, billedInvoiceNo: newEntry.invoiceNo };
        }
        return e;
      });
    }

    const updatedEntries = [...newEntriesList, ...existingEntries];
    setEntries(updatedEntries);
    localStorage.setItem(`company_${activeCompanyId}_stock_entries`, JSON.stringify(updatedEntries));

    // Persist auto-generated DN/GRN and pulled source updates to PostgreSQL
    try {
      for (const ent of autoLinkedEntries) {
        const res = await fetch("/api/entries", {
          method: "POST",
          headers: apiHeaders,
          body: JSON.stringify(ent)
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          console.warn("Entry server save warning:", errBody?.error || res.status);
          toast.error(`Database save warning for #${ent.invoiceNo}: ${errBody?.error || res.statusText}`);
        }
      }
      for (const e of existingEntries) {
        if (e && e.isBilled && e.billedInvoiceNo === newEntry.invoiceNo) {
          await fetch(`/api/entries/${encodeURIComponent(e.id)}`, {
            method: "PUT",
            headers: apiHeaders,
            body: JSON.stringify({
              isBilled: true,
              billedInvoiceNo: newEntry.invoiceNo,
              ...((e as any).isFulfilled ? { isFulfilled: true } : {}),
              ...((e as any).fulfilledInGRN ? { fulfilledInGRN: (e as any).fulfilledInGRN } : {}),
              ...(e.quotationStatus ? { quotationStatus: e.quotationStatus } : {}),
            })
          }).catch(() => {});
        }
      }
    } catch (e: any) {
      console.warn("Entry server sync failed:", e);
    }

    setActiveInvoice(newEntry);
    setIsInvoiceOpen(true);
    if (isDirectSalesBill && newEntry.deliveryStatus !== "delivered") {
      toast.success(
        `Transaction Invoice #${invNo} recorded under ${activeCompany.name} — stock held for up to 6 hrs until accepted & delivered in Delivery Note!`
      );
    } else {
      toast.success(`Transaction Invoice #${invNo} recorded under ${activeCompany.name}!`);
    }
    return newEntry;
  };

  const handleAddSpoilage = async (spoilageData: any) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Logging cargo spoilage is disabled in All Companies combined view.");
      return null;
    }
    const newRecord: SpoilageRecord = {
      ...spoilageData,
      id: `spoil_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      spoilageNo:
        spoilageData.spoilageNo ||
        computeNextSequentialDocNo((spoilages || []).map((s) => s?.spoilageNo), "SPL"),
      createdAt: spoilageData.createdAt || new Date().toISOString(),
    };

    // Deduct spoiled stock from products in state & localStorage
    if (products && products.length > 0) {
      const updatedProducts = [...products];
      const itemsToDeduct = (newRecord.items && newRecord.items.length > 0)
        ? newRecord.items
        : [{
            productId: newRecord.productId,
            godown: newRecord.godown,
            quantity: newRecord.quantity
          }];

      itemsToDeduct.forEach(item => {
        if (!item.productId || !item.quantity) return;
        const pIdx = updatedProducts.findIndex(p => p.id === item.productId);
        if (pIdx !== -1) {
          const p = { ...updatedProducts[pIdx] };
          const gStocks = { ...(p.godownStocks || {}) };
          const targetGodown = item.godown || "A";
          const currentQty = gStocks[targetGodown] || 0;
          const multiplier = getPackingMultiplier(item.packingType, p.unit);
          const effectiveQty = roundStockQty((item.quantity || 0) * multiplier);
          gStocks[targetGodown] = Math.max(0, roundStockQty(currentQty - effectiveQty));
          p.godownStocks = gStocks;
          p.stock = roundStockQty(Object.values(gStocks).reduce((a: number, b: any) => a + (parseFloat(b) || 0), 0));
          updatedProducts[pIdx] = p;
        }
      });

      setProducts(updatedProducts);
      localStorage.setItem(`company_${activeCompanyId}_products`, JSON.stringify(updatedProducts));
      // Persist deducted product stocks to PostgreSQL
      for (const item of itemsToDeduct) {
        if (!item.productId) continue;
        const updatedP = updatedProducts.find(p => p.id === item.productId);
        if (updatedP) {
          await fetch(`/api/products/${encodeURIComponent(updatedP.id)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
            body: JSON.stringify(updatedP),
          }).catch(() => {});
        }
      }
    }

    // Persist spoilage record to PostgreSQL (/api/spoilages)
    let savedRecord = newRecord;
    try {
      const res = await fetch("/api/spoilages", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify(newRecord),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        toast.error(`Failed to save spoilage to database: ${errBody?.error || res.statusText}`);
        return null;
      }
      savedRecord = await res.json().catch(() => newRecord);
    } catch (err: any) {
      toast.error(`Failed to save spoilage: ${err?.message || "Network error"}`);
      return null;
    }

    const updatedSpoilages = [savedRecord, ...spoilages.filter(s => s.id !== savedRecord.id)];
    setSpoilages(updatedSpoilages);
    localStorage.setItem(`company_${activeCompanyId}_spoilage`, JSON.stringify(updatedSpoilages));
    toast.success(`Cargo Spoilage #${savedRecord.spoilageNo} saved to PostgreSQL database!`);
    return savedRecord;
  };

  const handleClearHistory = () => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Clearing history is disabled in All Companies combined view.");
      return;
    }
    setEntries([]);
    setVouchers([]);
    setSpoilages([]);

    const companyIds = [activeCompanyId, "city_sales", "fb_evening", "fb_fihara", "annlee", "1", "2", "3", "4", "all"];
    companyIds.forEach(cId => {
      localStorage.removeItem(`company_${cId}_stock_entries`);
      localStorage.removeItem(`company_${cId}_vouchers`);
      localStorage.removeItem(`company_${cId}_spoilage`);
      localStorage.removeItem(`company_${cId}_spoilages`);
    });
    localStorage.removeItem("trading_app_stock_entries");
    localStorage.removeItem("trading_app_vouchers");
    localStorage.removeItem("stock_entries");
    localStorage.removeItem("vouchers");
    localStorage.removeItem("spoilages");
    localStorage.removeItem("daily_closing_stocks");

    fetch("/api/clear-history", {
      method: "POST",
      headers: { "X-Company-Id": activeCompanyId }
    }).catch(() => {});
    toast.info("All transaction history and vouchers cleared successfully.");
  };

  /** Attach (or remove, with an empty url) the delivery / receipt photo of one product row. */
  const handleUpdateDeliveryPhoto = (id: string, itemIndex: number, url: string) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: switch to a specific company to change delivery photos.");
      return;
    }
    const targetEntry = entries.find(e => e && e.id === id);
    if (!targetEntry) return;
    const baseInv = targetEntry.invoiceNo ? targetEntry.invoiceNo.replace(/^(DN-|GRN-)/, "") : "";

    const itemsOf = (e: StockEntry): InvoiceItem[] =>
      (e.items && e.items.length > 0)
        ? e.items
        : (e.productId && e.quantity)
          ? [{
              productId: e.productId,
              productName: e.productName,
              godown: e.godown || (e.type === "in" ? "A" : "1"),
              quantity: e.quantity,
              packingType: e.packingType,
              pricePerUnit: e.pricePerUnit || 0,
              gstPercent: e.gstPercent || 0,
              subTotal: (e.quantity || 0) * (e.pricePerUnit || 0),
              grandTotal: e.grandTotal || 0,
              deliveryStatus: e.deliveryStatus || "",
            } as InvoiceItem]
          : [];

    const changed: StockEntry[] = [];
    const updatedEntries = entries.map(e => {
      const isTarget = areEntriesLinkedForDelivery(targetEntry, e) ||
        (baseInv && e.invoiceNo && (e.invoiceNo === baseInv || e.invoiceNo === `DN-${baseInv}` || e.invoiceNo === `GRN-${baseInv}`));
      if (!isTarget) return e;
      const list = itemsOf(e);
      if (!list[itemIndex]) return e;
      const nextItems = list.map((it, i) => {
        if (i !== itemIndex) return it;
        const next: any = { ...it };
        if (url) next.deliveryPhoto = url; else delete next.deliveryPhoto;
        return next as InvoiceItem;
      });
      const out = { ...e, items: nextItems };
      changed.push(out);
      return out;
    });

    setEntries(updatedEntries);
    localStorage.setItem(`company_${activeCompanyId}_stock_entries`, JSON.stringify(updatedEntries));
    changed.forEach(e => {
      fetch(`/api/entries/${encodeURIComponent(e.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify({ items: e.items }),
      }).then(r => { if (!r.ok) toast.error("Photo saved locally but the server did not accept the update."); })
        .catch(() => toast.error("Photo saved locally but the server could not be reached."));
    });
  };

  const handleUpdateDeliveryStatus = (
    id: string, 
    status: "delivered" | "not_delivered" | "", 
    targetGodown?: string,
    targetProductId?: string,
    targetItemIndex?: number
  ) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Updating delivery status is disabled in All Companies combined view.");
      return;
    }
    const targetEntry = entries.find(e => e && e.id === id);
    if (!targetEntry) return;

    const baseInv = targetEntry.invoiceNo ? targetEntry.invoiceNo.replace(/^(DN-|GRN-)/, "") : "";

    // Identify source entry to apply stock changes from
    const sourceEntry = (targetEntry.items && targetEntry.items.length > 0)
      ? targetEntry
      : entries.find(e => (
          (baseInv && e.invoiceNo && (e.invoiceNo === baseInv || e.invoiceNo === `DN-${baseInv}` || e.invoiceNo === `GRN-${baseInv}`)) ||
          (targetEntry.billedInvoiceNo && (e.invoiceNo === targetEntry.billedInvoiceNo || e.id === targetEntry.billedInvoiceNo))
        ) && e.items && e.items.length > 0) || targetEntry;

    const rawItemsList = (sourceEntry.items && sourceEntry.items.length > 0)
      ? sourceEntry.items
      : (sourceEntry.productId && sourceEntry.quantity)
        ? [{
            productId: sourceEntry.productId,
            productName: sourceEntry.productName,
            godown: sourceEntry.godown || (sourceEntry.type === "in" ? "A" : "1"),
            quantity: sourceEntry.quantity,
            packingType: sourceEntry.packingType,
            pricePerUnit: sourceEntry.pricePerUnit || 0,
            gstPercent: sourceEntry.gstPercent || 0,
            subTotal: (sourceEntry.quantity || 0) * (sourceEntry.pricePerUnit || 0),
            grandTotal: sourceEntry.grandTotal || 0,
            deliveryStatus: sourceEntry.deliveryStatus || "",
          }]
        : [];

    const getItemPrevStatus = (item: InvoiceItem, idx: number): "delivered" | "not_delivered" | "" => {
      if (item.deliveryStatus) return item.deliveryStatus;
      if (targetEntry.productDeliveryStatus?.[`${idx}`]) return targetEntry.productDeliveryStatus[`${idx}`];
      if (targetEntry.productDeliveryStatus?.[`${item.productId}_${idx}`]) return targetEntry.productDeliveryStatus[`${item.productId}_${idx}`];
      if (targetEntry.productDeliveryStatus?.[item.productId]) return targetEntry.productDeliveryStatus[item.productId];
      if (targetEntry.godownDeliveryStatus && item.godown && targetEntry.godownDeliveryStatus[item.godown]) return targetEntry.godownDeliveryStatus[item.godown];
      return targetEntry.deliveryStatus || "not_delivered";
    };

    const nextItems: InvoiceItem[] = rawItemsList.map((item, idx) => {
      let isMatch = false;
      if (targetItemIndex !== undefined) {
        isMatch = idx === targetItemIndex;
      } else if (targetProductId !== undefined) {
        let itemGodown = item.godown || "A";
        if (itemGodown === "1" || itemGodown === "Godown 1") itemGodown = "A";
        isMatch = item.productId === targetProductId && (!targetGodown || itemGodown === targetGodown);
      } else if (targetGodown !== undefined) {
        let itemGodown = item.godown || "A";
        if (itemGodown === "1" || itemGodown === "Godown 1") itemGodown = "A";
        isMatch = itemGodown === targetGodown;
      } else {
        isMatch = true; // all items bulk
      }

      const currentStatus = getItemPrevStatus(item, idx);
      const newStatus = isMatch ? status : currentStatus;
      return {
        ...item,
        deliveryStatus: newStatus,
      };
    });

    const nextProductStatuses: Record<string, "delivered" | "not_delivered" | ""> = { ...(targetEntry.productDeliveryStatus || {}) };
    nextItems.forEach((item, idx) => {
      const st = item.deliveryStatus || "";
      nextProductStatuses[`${idx}`] = st;
      nextProductStatuses[`${item.productId}_${idx}`] = st;
      nextProductStatuses[item.productId] = st;
    });

    const allGodowns = Array.from(new Set(nextItems.map(i => i.godown || sourceEntry.godown || "A").filter(Boolean)));
    const nextGodownStatuses: Record<string, "delivered" | "not_delivered" | ""> = { ...(targetEntry.godownDeliveryStatus || {}) };
    allGodowns.forEach(g => {
      const gItems = nextItems.filter(i => (i.godown || "A") === g);
      if (gItems.length > 0) {
        const allGDelivered = gItems.every(i => i.deliveryStatus === "delivered");
        const allGNotDelivered = gItems.every(i => i.deliveryStatus === "not_delivered");
        nextGodownStatuses[g] = allGDelivered ? "delivered" : allGNotDelivered ? "not_delivered" : "not_delivered";
      }
    });

    let nextOverallStatus: "delivered" | "not_delivered" | "" = status;
    if (nextItems.length > 0) {
      const allDelivered = nextItems.every(i => i.deliveryStatus === "delivered");
      const allNotDelivered = nextItems.every(i => i.deliveryStatus === "not_delivered");
      if (allDelivered) nextOverallStatus = "delivered";
      else if (allNotDelivered) nextOverallStatus = "not_delivered";
      else nextOverallStatus = "not_delivered";
    }

    // Stock updates per item (skip stock adjustments for Logistics tracking entries since they have no godown)
    const prodClone = [...products];
    const isSales = sourceEntry.type === "out";
    const isLogisticsEntry = sourceEntry.subType === "logistics" || (!!sourceEntry.invoiceNo && sourceEntry.invoiceNo.toUpperCase().startsWith("LOG"));
    const isPurchase = sourceEntry.type === "in" && !isLogisticsEntry;

    if (!isLogisticsEntry) {
      rawItemsList.forEach((item, idx) => {
        const prevStatus = getItemPrevStatus(item, idx);
        const nextStatus = nextItems[idx].deliveryStatus;

        const willBecomeDelivered = prevStatus !== "delivered" && nextStatus === "delivered";
        const willRevertDelivery = prevStatus === "delivered" && nextStatus !== "delivered";

        if (!willBecomeDelivered && !willRevertDelivery) return;

        let itemGodown = item.godown || "A";
        if (itemGodown === "1" || itemGodown === "Godown 1") itemGodown = "A";

        const pIdx = prodClone.findIndex(p => p.id === item.productId);
        if (pIdx === -1) return;
        const p = { ...prodClone[pIdx] };
        const gStocks = { ...(p.godownStocks || {}) };
        const multiplier = getPackingMultiplier(item.packingType, p.unit);
        const effectiveQty = roundStockQty((item.quantity || 0) * multiplier);

        let delta = 0;
        if (isSales) {
          delta = willBecomeDelivered ? -effectiveQty : effectiveQty;
        } else if (isPurchase) {
          delta = willBecomeDelivered ? effectiveQty : -effectiveQty;
        }

        const currentGodownStock = Number(gStocks[itemGodown]) || 0;
        gStocks[itemGodown] = Math.max(0, roundStockQty(currentGodownStock + delta));
        p.godownStocks = gStocks;
        p.stock = roundStockQty(Object.values(gStocks).reduce((a: number, b: any) => a + (Number(b) || 0), 0));
        prodClone[pIdx] = p;
      });

      setProducts(prodClone);
      localStorage.setItem(`company_${activeCompanyId}_products`, JSON.stringify(prodClone));
    }

    const matchedTargetEntries: StockEntry[] = [];
    const updatedEntries = entries.map(e => {
      const isTarget = e.id === id || 
        (baseInv && e.invoiceNo && (e.invoiceNo === baseInv || e.invoiceNo === `DN-${baseInv}` || e.invoiceNo === `GRN-${baseInv}`)) ||
        (targetEntry.billedInvoiceNo && (e.invoiceNo === targetEntry.billedInvoiceNo || e.id === targetEntry.billedInvoiceNo)) ||
        (e.billedInvoiceNo && (e.billedInvoiceNo === targetEntry.invoiceNo || e.billedInvoiceNo === targetEntry.id)) ||
        (targetEntry.invoiceNo && e.deliveryNoteNo && e.deliveryNoteNo === targetEntry.invoiceNo) ||
        (targetEntry.deliveryNoteNo && e.invoiceNo && e.invoiceNo === targetEntry.deliveryNoteNo);
      if (isTarget) {
        const mergedItems = nextItems.map((it, idx) => {
          const prevPhoto = (e.items?.[idx] as any)?.deliveryPhoto || (it as any)?.deliveryPhoto;
          return prevPhoto ? ({ ...it, deliveryPhoto: prevPhoto } as InvoiceItem) : it;
        });
        const nextFinalStatus: "delivered" | "not_delivered" | undefined =
          isSales && !isLogisticsEntry
            ? nextOverallStatus === "delivered" && e.finalDeliveryStatus === "delivered"
              ? "delivered"
              : "not_delivered"
            : e.finalDeliveryStatus;
        const updatedTarget: StockEntry = {
          ...e,
          deliveryStatus: nextOverallStatus,
          ...(nextFinalStatus !== undefined
            ? {
                finalDeliveryStatus: nextFinalStatus,
                ...(nextFinalStatus !== "delivered"
                  ? { finalDeliveredAt: "", finalDeliveredBy: "" }
                  : {}),
              }
            : {}),
          godownDeliveryStatus: nextGodownStatuses,
          productDeliveryStatus: nextProductStatuses,
          items: mergedItems,
        };
        matchedTargetEntries.push(updatedTarget);
        return updatedTarget;
      }
      return e;
    });

    setEntries(updatedEntries);
    localStorage.setItem(`company_${activeCompanyId}_stock_entries`, JSON.stringify(updatedEntries));

    // Sync delivery status updates directly to server database for BOTH the Delivery Note and its linked Sales Bill
    const syncHeaders = { "Content-Type": "application/json", "X-Company-Id": activeCompanyId };
    const syncFinalStatus: "delivered" | "not_delivered" | undefined =
      isSales && !isLogisticsEntry
        ? nextOverallStatus === "delivered" && targetEntry.finalDeliveryStatus === "delivered"
          ? "delivered"
          : "not_delivered"
        : undefined;
    const syncPayload = {
      deliveryStatus: nextOverallStatus,
      ...(syncFinalStatus !== undefined
        ? {
            finalDeliveryStatus: syncFinalStatus,
            ...(syncFinalStatus !== "delivered" ? { finalDeliveredAt: "", finalDeliveredBy: "" } : {}),
          }
        : {}),
      godownDeliveryStatus: nextGodownStatuses,
      productDeliveryStatus: nextProductStatuses,
      items: nextItems,
    };
    const syncedTargetIds = new Set<string>();
    const targetsToSync = matchedTargetEntries.length > 0 ? matchedTargetEntries : [targetEntry];
    for (const t of targetsToSync) {
      if (!t?.id || syncedTargetIds.has(t.id)) continue;
      syncedTargetIds.add(t.id);
      fetch(`/api/entries/${encodeURIComponent(t.id)}`, {
        method: "PUT",
        headers: syncHeaders,
        body: JSON.stringify(syncPayload),
      }).catch(err => console.warn("Failed to sync entry status to server:", err));
    }

    // Sync products stock to server database
    if (!isLogisticsEntry) {
      rawItemsList.forEach(item => {
        const p = prodClone.find(x => x.id === item.productId);
        if (p) {
          fetch(`/api/products/${encodeURIComponent(p.id)}`, {
            method: "PUT",
            headers: syncHeaders,
            body: JSON.stringify(p),
          }).catch(() => {});
        }
      });
    }

    if (isLogisticsEntry) {
      if (status === "delivered") {
        toast.success(`✓ Logistics purchase #${targetEntry.invoiceNo || targetEntry.id.slice(0, 6)} marked as DELIVERED!`);
      } else {
        toast.info(`⏳ Logistics purchase #${targetEntry.invoiceNo || targetEntry.id.slice(0, 6)} marked as UPCOMING.`);
      }
    } else if (targetItemIndex !== undefined && rawItemsList[targetItemIndex]) {
      const it = rawItemsList[targetItemIndex];
      const pName = it.productName || products.find(p => p.id === it.productId)?.name || "Item";
      if (status === "delivered") {
        toast.success(`✓ "${pName}" marked as ${isSales ? "DELIVERED" : "RECEIVED"}! Stock ${isSales ? "deducted from" : "added to"} Godown ${it.godown || "A"}.`);
      } else if (status === "not_delivered") {
        toast.info(`✕ "${pName}" marked as ${isSales ? "NOT DELIVERED" : "NOT RECEIVED"}. Stock adjustment reverted.`);
      } else {
        toast.info(`Delivery status reset for "${pName}".`);
      }
    } else {
      if (status === "delivered") {
        if (targetEntry.type === "out") {
          toast.success(`✓ Delivery Note marked as DELIVERED! Stock deducted.`);
        } else {
          toast.success(`✓ GRN marked as RECEIVED! Stock added.`);
        }
      } else if (status === "not_delivered") {
        if (targetEntry.type === "out") {
          toast.info(`✕ Delivery Note marked as NOT DELIVERED. Stock adjustment reverted.`);
        } else {
          toast.info(`✕ GRN marked as NOT RECEIVED. Stock adjustment reverted.`);
        }
      } else {
        toast.info(`Delivery status reset.`);
      }
    }
  };

  const handleUpdateFinalDeliveryStatus = (
    id: string,
    status: "delivered" | "not_delivered"
  ) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Updating final delivery status is disabled in All Companies combined view.");
      return;
    }
    const targetEntry = entries.find((e) => e && e.id === id);
    if (!targetEntry) return;

    const rawItems =
      targetEntry.items && targetEntry.items.length > 0
        ? targetEntry.items
        : targetEntry.productId && targetEntry.quantity
          ? [{ productId: targetEntry.productId, godown: targetEntry.godown || "A", deliveryStatus: targetEntry.deliveryStatus }]
          : [];
    const allGodownItemsDelivered =
      rawItems.length === 0
        ? targetEntry.deliveryStatus === "delivered"
        : rawItems.every((it, idx) => {
            const st =
              it.deliveryStatus ||
              targetEntry.productDeliveryStatus?.[`${idx}`] ||
              targetEntry.productDeliveryStatus?.[`${it.productId}_${idx}`] ||
              targetEntry.productDeliveryStatus?.[it.productId] ||
              targetEntry.godownDeliveryStatus?.[it.godown || "A"] ||
              targetEntry.deliveryStatus;
            return st === "delivered";
          });

    if (status === "delivered" && !allGodownItemsDelivered) {
      toast.warning("Mark all godown items as Delivered first before confirming Final Delivery.");
      return;
    }

    const baseInv = targetEntry.invoiceNo ? targetEntry.invoiceNo.replace(/^(DN-|GRN-)/, "") : "";
    const nowIso = status === "delivered" ? new Date().toISOString() : "";
    const actorName = status === "delivered" ? (currentUser?.name || currentUser?.username || "") : "";
    const matchedTargetEntries: StockEntry[] = [];

    const updatedEntries = entries.map((e) => {
      const isTarget =
        e.id === id ||
        (baseInv && e.invoiceNo && (e.invoiceNo === baseInv || e.invoiceNo === `DN-${baseInv}`)) ||
        (targetEntry.billedInvoiceNo && (e.invoiceNo === targetEntry.billedInvoiceNo || e.id === targetEntry.billedInvoiceNo)) ||
        (e.billedInvoiceNo && (e.billedInvoiceNo === targetEntry.invoiceNo || e.billedInvoiceNo === targetEntry.id)) ||
        (targetEntry.invoiceNo && e.deliveryNoteNo && e.deliveryNoteNo === targetEntry.invoiceNo) ||
        (targetEntry.deliveryNoteNo && e.invoiceNo && e.invoiceNo === targetEntry.deliveryNoteNo);
      if (isTarget) {
        const updatedTarget: StockEntry = {
          ...e,
          finalDeliveryStatus: status,
          finalDeliveredAt: nowIso,
          finalDeliveredBy: actorName,
        };
        matchedTargetEntries.push(updatedTarget);
        return updatedTarget;
      }
      return e;
    });

    setEntries(updatedEntries);
    localStorage.setItem(`company_${activeCompanyId}_stock_entries`, JSON.stringify(updatedEntries));

    const syncHeaders = { "Content-Type": "application/json", "X-Company-Id": activeCompanyId };
    const syncPayload = {
      finalDeliveryStatus: status,
      finalDeliveredAt: nowIso,
      finalDeliveredBy: actorName,
    };
    const syncedIds = new Set<string>();
    const targetsToSync = matchedTargetEntries.length > 0 ? matchedTargetEntries : [targetEntry];
    for (const t of targetsToSync) {
      if (!t?.id || syncedIds.has(t.id)) continue;
      syncedIds.add(t.id);
      fetch(`/api/entries/${encodeURIComponent(t.id)}`, {
        method: "PUT",
        headers: syncHeaders,
        body: JSON.stringify(syncPayload),
      }).catch((err) => console.warn("Failed to sync final delivery status to server:", err));
    }

    const docRef = targetEntry.invoiceNo || targetEntry.id.slice(0, 8);
    if (status === "delivered") {
      toast.success(`✓ Final Delivery confirmed for #${docRef} — DELIVERED seal is now active on print & PDF.`);
    } else {
      toast.info(`Final Delivery reset to Pending for #${docRef}.`);
    }
  };

  const handleUpdateStockTransferStatus = (
    id: string,
    patch: {
      sourceDeliveryStatus?: StockTransferSourceStatus;
      destinationReceiveStatus?: StockTransferDestinationStatus;
    }
  ) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Updating stock transfer status is disabled in All Companies combined view.");
      return;
    }
    const targetEntry = entries.find((e) => e && e.id === id);
    if (!targetEntry) return;

    const prevLeg = getStockTransferLegStatus(targetEntry);
    const nextSrcStatus: StockTransferSourceStatus = patch.sourceDeliveryStatus ?? prevLeg.sourceStatus;
    const nextDstStatus: StockTransferDestinationStatus = patch.destinationReceiveStatus ?? prevLeg.destinationStatus;
    const nextSrcDelivered = nextSrcStatus === "delivered";
    const nextDstReceived = nextDstStatus === "received";
    const nextOverallStatus: "delivered" | "not_delivered" =
      nextSrcDelivered && nextDstReceived ? "delivered" : "not_delivered";

    if (
      prevLeg.hasExplicitLegStatus &&
      prevLeg.sourceStatus === nextSrcStatus &&
      prevLeg.destinationStatus === nextDstStatus
    ) {
      return;
    }

    const rawItems =
      targetEntry.items && targetEntry.items.length > 0
        ? targetEntry.items
        : targetEntry.productId && targetEntry.quantity
        ? [
            {
              productId: targetEntry.productId,
              godown: targetEntry.fromGodown || targetEntry.godown || prevLeg.fromGodown || "A",
              targetGodown: targetEntry.targetGodown || prevLeg.toGodown,
              quantity: targetEntry.quantity,
              packingType: (targetEntry as any).packingType,
            },
          ]
        : [];

    const srcDeltaSign = nextSrcDelivered === prevLeg.isSourceDelivered ? 0 : nextSrcDelivered ? -1 : 1;
    const dstDeltaSign = nextDstReceived === prevLeg.isDestinationReceived ? 0 : nextDstReceived ? 1 : -1;

    const prodClone = [...products];
    const touchedIds = new Set<string>();

    if (srcDeltaSign !== 0 || dstDeltaSign !== 0) {
      for (const item of rawItems as any[]) {
        if (!item?.productId) continue;
        const pIdx = prodClone.findIndex((p) => p && p.id === item.productId);
        if (pIdx === -1) continue;
        const p = { ...prodClone[pIdx] };
        const gStocks = { ...(p.godownStocks || {}) };
        const mult = getPackingMultiplier(item.packingType, p.unit);
        const effQty = roundStockQty((Number(item.quantity) || 0) * mult);
        if (effQty <= 0) continue;

        let fromG = item.godown || targetEntry.fromGodown || prevLeg.fromGodown || "A";
        if (fromG === "1" || fromG === "Godown 1") fromG = "A";
        const toG = item.targetGodown || targetEntry.targetGodown || prevLeg.toGodown || "";

        if (srcDeltaSign !== 0 && fromG) {
          gStocks[fromG] = Math.max(0, roundStockQty((Number(gStocks[fromG]) || 0) + effQty * srcDeltaSign));
        }
        if (dstDeltaSign !== 0 && toG) {
          gStocks[toG] = Math.max(0, roundStockQty((Number(gStocks[toG]) || 0) + effQty * dstDeltaSign));
        }

        p.godownStocks = gStocks;
        p.stock = roundStockQty(Object.values(gStocks).reduce((a: number, b: any) => a + (Number(b) || 0), 0));
        prodClone[pIdx] = p;
        touchedIds.add(p.id);
      }

      if (touchedIds.size > 0) {
        setProducts(prodClone);
        localStorage.setItem(`company_${activeCompanyId}_products`, JSON.stringify(prodClone));
      }
    }

    const updatedEntries = entries.map((e) =>
      e && e.id === id
        ? {
            ...e,
            sourceDeliveryStatus: nextSrcStatus,
            destinationReceiveStatus: nextDstStatus,
            deliveryStatus: nextOverallStatus,
          }
        : e
    );
    setEntries(updatedEntries);
    localStorage.setItem(`company_${activeCompanyId}_stock_entries`, JSON.stringify(updatedEntries));

    const syncHeaders = { "Content-Type": "application/json", "X-Company-Id": activeCompanyId };
    fetch(`/api/entries/${encodeURIComponent(targetEntry.id)}`, {
      method: "PUT",
      headers: syncHeaders,
      body: JSON.stringify({
        sourceDeliveryStatus: nextSrcStatus,
        destinationReceiveStatus: nextDstStatus,
        deliveryStatus: nextOverallStatus,
      }),
    }).catch((err) => console.warn("Failed to sync stock transfer status to server:", err));

    for (const pid of touchedIds) {
      const updatedP = prodClone.find((x) => x && x.id === pid);
      if (updatedP) {
        fetch(`/api/products/${encodeURIComponent(updatedP.id)}`, {
          method: "PUT",
          headers: syncHeaders,
          body: JSON.stringify(updatedP),
        }).catch(() => {});
      }
    }

    const refNo = targetEntry.invoiceNo || targetEntry.id.slice(0, 6);
    if (patch.sourceDeliveryStatus) {
      if (nextSrcDelivered) {
        toast.success(`✓ Transfer #${refNo} marked DELIVERED from Source Godown #${prevLeg.fromGodown} (stock deducted).`);
      } else {
        toast.info(`✕ Transfer #${refNo} marked NOT DELIVERED from Source Godown #${prevLeg.fromGodown} (source stock restored).`);
      }
    } else if (patch.destinationReceiveStatus) {
      if (nextDstReceived) {
        toast.success(`✓ Transfer #${refNo} marked RECEIVED at Destination Godown #${prevLeg.toGodown || "Target"} (stock added).`);
      } else {
        toast.info(`✕ Transfer #${refNo} marked NOT RECEIVED at Destination Godown #${prevLeg.toGodown || "Target"} (destination stock reversed).`);
      }
    }
  };

  const handleUpdateEntry = async (entryId: string, updates: Partial<StockEntry> & Record<string, any>): Promise<StockEntry | null> => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Editing transactions is disabled in All Companies combined view. Please switch to a specific company branch.");
      return null;
    }
    try {
      const res = await fetch(`/api/entries/${encodeURIComponent(entryId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify(updates),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        toast.error(`Update failed: ${errBody?.error || res.statusText}`);
        return null;
      }
      const saved: StockEntry = await res.json();
      setEntries((prev) => {
        const next = prev.map((e) => (e.id === saved.id || e.id === entryId ? { ...e, ...saved } : e));
        try {
          localStorage.setItem(`company_${activeCompanyId}_stock_entries`, JSON.stringify(next));
        } catch {}
        return next;
      });
      await loadData();
      setActiveInvoice(saved);
      setIsInvoiceOpen(true);
      toast.success(`Updated #${saved.invoiceNo || entryId} in place (no duplicate created)!`);
      return saved;
    } catch (e: any) {
      toast.error(`Update failed: ${e?.message || "Network error"}`);
      return null;
    }
  };

  const handleUpdateLogisticsEntry = (entryId: string, updates: Partial<StockEntry>) => {
    if (activeCompanyId === "all") return;
    const updatedEntries = entries.map(e => {
      if (e.id === entryId || e.invoiceNo === entryId) {
        const merged = { ...e, ...updates };
        fetch(`/api/entries/${encodeURIComponent(e.id)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
          body: JSON.stringify(updates),
        }).catch(() => {});
        return merged;
      }
      return e;
    });
    setEntries(updatedEntries);
    localStorage.setItem(`company_${activeCompanyId}_stock_entries`, JSON.stringify(updatedEntries));
  };

  const handleEditEntryFromHistory = (entry: StockEntry) => {
    setActiveEditRecord(entry);
    const sub = String(entry.subType || "").toLowerCase();
    const invUp = String(entry.invoiceNo || "").toUpperCase();
    if (sub === "logistics" || invUp.startsWith("LOG")) setPage("logistics");
    else if (sub === "quotation" || invUp.startsWith("QTN")) setPage("sales-quotation");
    else if (sub === "delivery_note" || sub === "sales-delivery" || invUp.startsWith("DN")) setPage("sales-delivery");
    else if (sub === "stock_transfer" || invUp.startsWith("TRF")) setPage("sales-transfer");
    else if (sub === "credit_note" || invUp.startsWith("CRN") || invUp.startsWith("CN-") || /^CN\d/.test(invUp)) setPage("sales-credit");
    else if (sub === "purchase_order" || invUp.startsWith("PO")) setPage("purchase-order");
    else if (sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn" || invUp.startsWith("GRN")) setPage("purchase-grn");
    else if (sub === "debit_note" || invUp.startsWith("DBN") || invUp.startsWith("DRN")) setPage("purchase-debit");
    else if (entry.type === "out") setPage("sales-billing");
    else setPage("purchase-billing");
    toast.info(`Re-opened record #${entry.invoiceNo || entry.id.slice(0, 6)} for editing.`);
  };

  const handleApplyClearancePromo = (prod: Product, godown: Godown, rate: number, qty: number) => {
    setPage("sales-billing");
    toast.success(`Clearance deal applied for ${prod.name} at MVR ${fmtAmount(rate)}`);
  };

  const isFeaturePermitted = (featKey: string, action?: 'edit' | 'display' | 'delete') => {
    if (!currentUser) return true;
    if (currentUser.role === "Admin" || currentUser.role === "Owner" || currentUser.username === "admin" || (currentUser.allowedFeatures && currentUser.allowedFeatures.includes("*"))) return true;

    const checkPermObj = (perm?: { edit?: boolean; display?: boolean; delete?: boolean }) => {
      if (!perm) return false;
      if (action === 'edit') return !!perm.edit;
      if (action === 'display') return !!perm.display;
      if (action === 'delete') return !!perm.delete;
      return !!(perm.edit || perm.display || perm.delete);
    };

    const featurePerms = currentUser.featurePermissions;
    if (featurePerms && featurePerms[featKey]) {
      return checkPermObj(featurePerms[featKey]);
    }

    const allowed: string[] = currentUser.allowedFeatures || [];
    if (allowed.includes(featKey)) return true;

    let matchedKey: string | null = null;
    if (featKey === "godowns" || featKey === "godown-hub" || featKey === "inventory-godowns") {
      const keys = ["godowns", "godown-hub", "inventory-godowns", "master-godowns"];
      matchedKey = keys.find(k => (featurePerms && featurePerms[k]) || allowed.includes(k)) || null;
    } else if (featKey === "logistics") {
      const keys = ["logistics", "inventory", "inventory-items", "inventory-godowns", "godowns", "purchase", "purchase-billing", "purchase-bill"];
      matchedKey = keys.find(k => (featurePerms && featurePerms[k]) || allowed.includes(k)) || null;
    } else if (featKey === "purchase" || featKey === "purchase-billing" || featKey === "purchase-bill") {
      const keys = ["purchase", "purchase-billing", "purchase-bill", "purchase-order", "purchase-grn", "purchase-debit", "inventory-spoilage"];
      matchedKey = keys.find(k => (featurePerms && featurePerms[k]) || allowed.includes(k)) || null;
    } else if (featKey === "sales" || featKey === "sales-billing") {
      const keys = ["sales", "sales-billing", "sales-quotation", "sales-proforma", "sales-delivery", "sales-credit", "sales-debit-note", "sales-pos"];
      matchedKey = keys.find(k => (featurePerms && featurePerms[k]) || allowed.includes(k)) || null;
    } else if (featKey === "costing" || featKey.startsWith("costing-")) {
      const keys = ["costing", "costing-inward", "costing-outward", "inventory-items"];
      matchedKey = keys.find(k => (featurePerms && featurePerms[k]) || allowed.includes(k)) || null;
    } else if (featKey === "currency" || featKey === "currency-convert") {
      const keys = ["currency", "currency-convert", "inventory-items"];
      matchedKey = keys.find(k => (featurePerms && featurePerms[k]) || allowed.includes(k)) || null;
    } else if (featKey === "expiry" || featKey === "perishables" || featKey.startsWith("expiry-")) {
      const keys = ["expiry", "perishables", "expiry-sale", "inventory-items"];
      matchedKey = keys.find(k => (featurePerms && featurePerms[k]) || allowed.includes(k)) || null;
    } else if (featKey === "vouchers" || featKey.startsWith("vouchers-")) {
      const keys = ["vouchers", "vouchers-receipt", "vouchers-payment", "vouchers-journal", "vouchers-contra", "vouchers-usd-contra"];
      matchedKey = keys.find(k => (featurePerms && featurePerms[k]) || allowed.includes(k)) || null;
    } else if (featKey === "brs") {
      const keys = ["brs", "reports-ledger", "reports-daybook", "vouchers-contra", "vouchers"];
      matchedKey = keys.find(k => (featurePerms && featurePerms[k]) || allowed.includes(k)) || null;
    } else if (featKey.startsWith("payroll") || featKey.includes("attendance") || featKey.includes("salary")) {
      const keys = ["payroll", "payroll-attendance", "payroll-salary-sheet", "master-users"];
      matchedKey = keys.find(k => (featurePerms && featurePerms[k]) || allowed.includes(k)) || null;
    }

    if (matchedKey) {
      if (featurePerms && featurePerms[matchedKey]) {
        return checkPermObj(featurePerms[matchedKey]);
      }
      return true;
    }

    return false;
  };

  const hasAnyFeature = (...featKeys: string[]) => {
    if (!currentUser) return true;
    if (currentUser.role === "Admin" || currentUser.role === "Owner" || currentUser.username === "admin" || (currentUser.allowedFeatures && currentUser.allowedFeatures.includes("*"))) return true;
    return featKeys.some(k => isFeaturePermitted(k));
  };

  const needsAnalytics = pageNeedsAnalytics(page);
  const analytics = useMemo(() => {
    if (!needsAnalytics) return EMPTY_ANALYTICS;
    const getEntryAmt = (e: StockEntry) => {
      if (!isFinancialEntry(e)) return 0;
      if (typeof e.grandTotal === "number" && e.grandTotal > 0) return e.grandTotal;
      if (e.items && e.items.length > 0) {
        const sumItems = e.items.reduce((acc, i) => acc + (i.grandTotal || i.subTotal || ((i.quantity || 0) * (i.pricePerUnit || 0) * (1 + (i.gstPercent || 0)/100))), 0);
        if (sumItems > 0) return sumItems;
      }
      if (typeof e.subTotal === "number" && e.subTotal > 0) return e.subTotal * 1.12;
      return (e.quantity || 0) * (e.pricePerUnit || 0) * 1.12;
    };

    const productMap = new Map<string, Product>();
    const productPLMap: Record<string, { revenue: number; cost: number; profit: number; sold: number; stock: number }> = {};
    for (const p of products) {
      if (!p) continue;
      productMap.set(p.id, p);
      productPLMap[p.id] = { revenue: 0, cost: 0, profit: 0, sold: 0, stock: 0 };
    }

    const godownStatsMap: Record<string, { totalIn: number; totalOut: number; current: number; uniqueProducts: number }> = {};
    for (const g of activeCompany.godowns) {
      godownStatsMap[g] = { totalIn: 0, totalOut: 0, current: 0, uniqueProducts: 0 };
    }

    let totalRev = 0;
    let totalCost = 0;

    // Single combined pass over entries (replaces 4 separate filter/reduce/forEach passes)
    for (const e of entries) {
      if (!e) continue;
      if (e.items && e.items.length > 0) {
        for (const i of e.items) {
          if (!godownStatsMap[i.godown]) {
            godownStatsMap[i.godown] = { totalIn: 0, totalOut: 0, current: 0, uniqueProducts: 0 };
          }
          if (e.type === "in") godownStatsMap[i.godown].totalIn += i.quantity;
          else godownStatsMap[i.godown].totalOut += i.quantity;
        }
      }
      if (!isFinancialEntry(e)) continue;
      const amt = getEntryAmt(e);
      if (e.type === "out") totalRev += amt;
      else if (e.type === "in") totalCost += amt;

      if (e.type === "out") {
        if (e.items && e.items.length > 0) {
          for (const item of e.items) {
            const pId = item.productId;
            if (!productPLMap[pId]) {
              productPLMap[pId] = { revenue: 0, cost: 0, profit: 0, sold: 0, stock: 0 };
            }
            const prod = productMap.get(pId);
            const buyRate = prod?.buyPrice || item.pricePerUnit || 0;
            productPLMap[pId].revenue += item.grandTotal || item.subTotal || (item.quantity * item.pricePerUnit);
            productPLMap[pId].cost += item.quantity * buyRate;
            productPLMap[pId].sold += item.quantity;
          }
        } else if (e.productId) {
          const pId = e.productId;
          if (!productPLMap[pId]) {
            productPLMap[pId] = { revenue: 0, cost: 0, profit: 0, sold: 0, stock: 0 };
          }
          const prod = productMap.get(pId);
          const buyRate = prod?.buyPrice || e.pricePerUnit || 0;
          productPLMap[pId].revenue += e.grandTotal || (e.quantity || 0) * (e.pricePerUnit || 0);
          productPLMap[pId].cost += (e.quantity || 0) * buyRate;
          productPLMap[pId].sold += (e.quantity || 0);
        }
      }
    }

    for (const pId of Object.keys(productPLMap)) {
      productPLMap[pId].profit = productPLMap[pId].revenue - productPLMap[pId].cost;
    }

    // Count both current stock and uniqueProducts in one pass (eliminates O(G * P) nested .filter)
    for (const p of products) {
      if (!p?.godownStocks) continue;
      for (const g of activeCompany.godowns) {
        const qty = p.godownStocks[g] || 0;
        if (qty !== 0 && godownStatsMap[g]) {
          godownStatsMap[g].current += qty;
          if (qty > 0) godownStatsMap[g].uniqueProducts += 1;
        }
      }
    }

    const godownStats = Object.keys(godownStatsMap).map(g => ({
      godown: g as Godown,
      totalIn: godownStatsMap[g].totalIn,
      totalOut: godownStatsMap[g].totalOut,
      current: godownStatsMap[g].current,
      uniqueProducts: godownStatsMap[g].uniqueProducts,
    }));

    return {
      revenue: totalRev,
      cost: totalCost,
      profit: totalRev - totalCost,
      godownStats,
      productPL: productPLMap
    };
  }, [needsAnalytics, entries, products, activeCompany]);






  function renderPage() {
    if (loading) {
      return (
        <div className="flex flex-col items-center justify-center py-24 text-muted-foreground gap-2.5">
          <RefreshCw size={20} className="animate-spin text-primary" />
          <span className="text-xs font-medium">Loading ledger records…</span>
        </div>
      );
    }

    if (!isFeaturePermitted(page)) {
      return (
        <div className="p-6 max-w-lg mx-auto my-12 bg-card border border-border rounded-lg text-center space-y-3 text-foreground">
          <div className="w-10 h-10 bg-secondary text-muted-foreground rounded-md flex items-center justify-center mx-auto border border-border">
            <Lock size={18} />
          </div>
          <h2 className="text-base font-semibold">Module access restricted</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Access to <span className="font-mono text-foreground">{page}</span> is not enabled for <strong>{currentUser?.employeeName}</strong> ({currentUser?.role}).
            Ask an administrator to grant permission in <strong>Master Data &rsaquo; Users</strong>.
          </p>
          <button
            type="button"
            onClick={() => setPage("dashboard")}
            className="px-3.5 py-2 bg-primary text-primary-foreground rounded-md text-xs font-medium hover:opacity-95 transition-opacity cursor-pointer"
          >
            Return to Dashboard
          </button>
        </div>
      );
    }

    const getPageComponent = () => {
      if (page.startsWith("master-")) {
        return (
          <MasterConsoleView
            key={activeCompanyId}
            activeCompanyId={activeCompanyId}
            page={page}
            products={products}
            customers={customers}
            suppliers={suppliers}
            serverUsers={users}
            onAddProduct={handleAddProduct}
            onAddCustomer={handleAddCustomer}
            onAddSupplier={handleAddSupplier}
            onAddUser={handleAddUser}
            onUpdateUser={handleUpdateUser}
            onDeleteUser={handleDeleteUser}
            onDeleteProduct={handleDeleteProduct}
            onDeleteCustomer={handleDeleteCustomer}
            onDeleteSupplier={handleDeleteSupplier}
            onUpdateCustomer={handleUpdateCustomer}
            onUpdateSupplier={handleUpdateSupplier}
            onUpdateProduct={handleUpdateProduct}
          />
        );
      }
      if (page === "vouchers" || page.startsWith("vouchers-")) {
        return (
          <VouchersPage
            vouchers={vouchers}
            entries={entries}
            currentPage={page}
            setPage={setPage}
            customers={customers}
            suppliers={suppliers}
            onRefresh={loadData}
            onUpdateEntry={(entryId, updates) => {
              if (activeCompanyId === "all") return;
              const updatedEntries = entries.map(e => {
                if (e.id === entryId || e.invoiceNo === entryId) {
                  return { ...e, ...updates };
                }
                return e;
              });
              setEntries(updatedEntries);
              localStorage.setItem(`company_${activeCompanyId}_stock_entries`, JSON.stringify(updatedEntries));
            }}
            activeEditRecord={activeEditRecord}
            setActiveEditRecord={setActiveEditRecord}
            activeCompanyId={activeCompanyId}
          />
        );
      }
      if (page === "reports" || page.startsWith("reports-")) {
        return (
          <ReportsPage
            entries={entries}
            products={products}
            customers={customers}
            suppliers={suppliers}
            vouchers={vouchers}
            spoilages={spoilages}
            analytics={analytics}
            currentPage={page}
            setPage={setPage}
            onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }}
            onEditEntryFromHistory={handleEditEntryFromHistory}
            onClearHistory={handleClearHistory}
            activeCompanyId={activeCompanyId}
          />
        );
      }

      switch (page) {
        case "dashboard": return <DashboardPage products={products} entries={entries} customers={customers} suppliers={suppliers} users={users} analytics={analytics} onRefresh={loadData} activeCompanyId={activeCompanyId} onSelectCompany={handleSelectCompany} setPage={setPage} />;
        case "inventory": return <InventoryPage products={products} entries={entries} onAddProduct={handleAddProduct} activeCompanyId={activeCompanyId} setPage={setPage} />;
        case "logistics":
          return <LogisticsPage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onUpdateEntry={handleUpdateLogisticsEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={logisticsPaymentType} setPaymentType={setLogisticsPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={logisticsViewMode} setViewMode={setLogisticsViewMode} />;
        case "godowns":
        case "godown-hub":
        case "inventory-godowns":
          return <GodownsPage products={products} analytics={analytics} activeCompanyId={activeCompanyId} />;
        case "sales":
        case "sales-billing":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} users={users} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onUpdateEntry={handleUpdateEntry} onDeleteEntry={handleDeleteEntry} onCancelQuotation={handleCancelQuotation} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} onSalesCashLockChange={handleSalesCashLockChange} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="billing" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateFinalDeliveryStatus={handleUpdateFinalDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "sales-quotation":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} users={users} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onUpdateEntry={handleUpdateEntry} onDeleteEntry={handleDeleteEntry} onCancelQuotation={handleCancelQuotation} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="quotation" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateFinalDeliveryStatus={handleUpdateFinalDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "sales-delivery":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} users={users} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onUpdateEntry={handleUpdateEntry} onDeleteEntry={handleDeleteEntry} onCancelQuotation={handleCancelQuotation} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="delivery_note" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateFinalDeliveryStatus={handleUpdateFinalDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "sales-transfer":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} users={users} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onUpdateEntry={handleUpdateEntry} onDeleteEntry={handleDeleteEntry} onCancelQuotation={handleCancelQuotation} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="stock_transfer" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateStockTransferStatus={handleUpdateStockTransferStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "sales-credit":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} users={users} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onUpdateEntry={handleUpdateEntry} onDeleteEntry={handleDeleteEntry} onCancelQuotation={handleCancelQuotation} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="credit_note" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "closing-stock-entry":
          return <ClosingStockPage products={products} entries={entries} activeCompanyId={activeCompanyId} setPage={setPage} onRefresh={loadData} />;
        
        case "purchase":
        case "purchase-billing":
          return <PurchasePage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} users={users} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onUpdateEntry={handleUpdateEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={purchasePaymentType} setPaymentType={setPurchasePaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="billing" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={purchaseViewMode} setViewMode={setPurchaseViewMode} />;
        case "purchase-order":
          return <PurchasePage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} users={users} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onUpdateEntry={handleUpdateEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={purchasePaymentType} setPaymentType={setPurchasePaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="purchase_order" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={purchaseViewMode} setViewMode={setPurchaseViewMode} />;
        case "purchase-grn":
          return <PurchasePage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} users={users} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onUpdateEntry={handleUpdateEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={purchasePaymentType} setPaymentType={setPurchasePaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="grn" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={purchaseViewMode} setViewMode={setPurchaseViewMode} />;
        case "purchase-debit":
          return <PurchasePage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} users={users} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onUpdateEntry={handleUpdateEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={purchasePaymentType} setPaymentType={setPurchasePaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="debit_note" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={purchaseViewMode} setViewMode={setPurchaseViewMode} />;
        case "purchase-spoilage":
          return <PurchaseSpoilagePage key={page} products={products} spoilages={spoilages} onAddSpoilage={handleAddSpoilage} onRefresh={loadData} activeCompanyId={activeCompanyId} viewMode={spoilageViewMode} setViewMode={setSpoilageViewMode} />;
        
        case "costing":
        case "costing-inward":
        case "costing-outward":
          return (
            <CostingPage
              products={products}
              entries={entries}
              suppliers={suppliers}
              vouchers={vouchers}
              activeCompanyId={activeCompanyId}
              currentPage={page}
              setPage={setPage}
              onRefresh={loadData}
              onVouchersCreated={(created) => {
                if (Array.isArray(created) && created.length > 0) {
                  setVouchers((prev) => {
                    const existingIds = new Set(prev.map((v) => v.id));
                    const next = [...prev];
                    for (const v of created) {
                      if (v && !existingIds.has(v.id)) next.push(v);
                    }
                    return next;
                  });
                }
              }}
            />
          );
        case "currency":
        case "currency-convert":
          return <CurrencyConvertPage products={products} entries={entries} />;
        case "expiry":
        case "expiry-sale":
        case "perishables":
          return (
            <ExpiryPage
              products={products}
              entries={entries}
              activeCompanyId={activeCompanyId}
              onRefresh={loadData}
              onLoadClearancePromo={(item) => {
                toast.success(`Discount clearance offer applied to ${item.item || item.name}! Navigating to Sales Billing...`);
                setPage("sales");
              }}
            />
          );
        case "offers":
          return (
            <OffersPage
              products={products}
              entries={entries}
              activeCompanyId={activeCompanyId}
              onRefresh={loadData}
            />
          );
        case "pl": return <PLPage products={products} entries={entries} analytics={analytics} />;
        case "brs":
          return (
            <BrsPage
              entries={entries}
              vouchers={vouchers}
              activeCompanyId={activeCompanyId}
              setPage={setPage}
              setActiveEditRecord={setActiveEditRecord}
            />
          );
        case "credit-recovery":
          return (
            <CreditRecoveryPage
              entries={entries}
              customers={customers}
              activeCompanyId={activeCompanyId}
              onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }}
              onCreditPayment={(entryId, amount) => {
                if (activeCompanyId === "all") {
                  toast.error("🔒 Read-Only Mode: Credit payments are disabled in All Companies combined view.");
                  return;
                }
                const updatedEntries = entries.map(e => {
                  if (e.id === entryId || e.invoiceNo === entryId) {
                    const prevPaid = (e as any).paidAmount || 0;
                    const newPaid = prevPaid + amount;
                    const grandTotal = e.grandTotal || (e.subTotal || 0);
                    const isFullyPaid = newPaid >= grandTotal - 0.01;
                    return {
                      ...e,
                      paidAmount: newPaid,
                      isPaid: isFullyPaid,
                    };
                  }
                  return e;
                });
                setEntries(updatedEntries);
                localStorage.setItem(`company_${activeCompanyId}_stock_entries`, JSON.stringify(updatedEntries));
              }}
            />
          );
        case "ai": return <AIPage products={products} entries={entries} onRefresh={loadData} setPage={setPage} activeCompanyId={activeCompanyId} currentUser={currentUser} />;
        case "payroll-attendance":
        case "attendance-ledger":
        case "attendance":
          return <AttendancePage activeCompanyId={activeCompanyId} />;
        case "payroll-salary-sheet":
        case "payroll-salary":
        case "salary-sheet":
        case "salary":
          return <SalarySheetPage onRefresh={loadData} activeCompanyId={activeCompanyId} />;
        default: return <DashboardPage products={products} entries={entries} customers={customers} suppliers={suppliers} users={users} analytics={analytics} onRefresh={loadData} activeCompanyId={activeCompanyId} onSelectCompany={handleSelectCompany} setPage={setPage} />;
      }
    };
    return (
      <PageErrorBoundary key={page} pageName={page} onReset={() => setPage("dashboard")}>
        <Suspense fallback={<PageLoadingSkeleton />}>
          {getPageComponent()}
        </Suspense>
      </PageErrorBoundary>
    );
  }

  if (appState === "intro") {
    return (
      <div className="w-full min-h-[100dvh] flex flex-col bg-[#FAF8F5] overflow-y-auto">
        <Toaster position="top-right" richColors />
        <IntroSplashScreen onFinish={() => setAppState("login")} />
      </div>
    );
  }

  const resolveDefaultPageForUser = (user: any): string => {
    if (!user) return "dashboard";
    if (
      user.role === "Admin" ||
      user.role === "Owner" ||
      user.username === "admin" ||
      (Array.isArray(user.allowedFeatures) && user.allowedFeatures.includes("*"))
    ) {
      return "dashboard";
    }
    const allowed: string[] = Array.isArray(user.allowedFeatures) ? user.allowedFeatures : [];
    const perms = user.featurePermissions || {};
    const hasKey = (k: string) =>
      allowed.includes(k) || Boolean(perms[k]?.display || perms[k]?.edit || perms[k]?.delete);
    if (hasKey("dashboard")) return "dashboard";
    const candidates: Array<[string, string[]]> = [
      ["sales-quotation", ["sales-quotation"]],
      ["sales-billing", ["sales-billing", "sales", "sales-proforma", "sales-pos"]],
      ["sales-delivery", ["sales-delivery"]],
      ["sales-transfer", ["sales-transfer"]],
      ["sales-credit", ["sales-credit", "sales-credit-note"]],
      ["purchase-billing", ["purchase-billing", "purchase-bill", "purchase"]],
      ["purchase-grn", ["purchase-grn"]],
      ["purchase-order", ["purchase-order"]],
      ["purchase-spoilage", ["purchase-spoilage", "inventory-spoilage"]],
      ["inventory", ["inventory", "inventory-items"]],
      ["closing-stock-entry", ["closing-stock-entry"]],
      ["logistics", ["logistics"]],
    ];
    for (const [targetPage, keys] of candidates) {
      if (keys.some(hasKey)) return targetPage;
    }
    return "dashboard";
  };

  if (appState === "login") {
    return (
      <div className="w-full min-h-[100dvh] flex flex-col bg-[#FAF8F5] overflow-y-auto">
        <Toaster position="top-right" richColors />
        <LoginPage onLogin={(user) => {
          setCurrentUser(user);
          localStorage.setItem("active_user_session", JSON.stringify(user));
          if (user?.companyId) setActiveCompanyId(user.companyId);
          const landingPage = resolveDefaultPageForUser(user);
          pageRef.current = landingPage;
          setPageState(landingPage);
          initializeWorkspaceHistory(landingPage);
          setAppState("main");
        }} />
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] bg-background overflow-hidden text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[200] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-primary focus:text-primary-foreground focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>
      <Toaster
        position="top-right"
        offset={{ top: 64, right: 16 }}
        mobileOffset={{ top: 108, left: 12, right: 12 }}
        richColors
        closeButton
        theme={darkMode ? "dark" : "light"}
      />

      {/* Sidebar */}
      <Sidebar
        page={page}
        setPage={setPage}
        sidebarOpen={sidebarOpen}
        setSidebarOpen={setSidebarOpen}
        isFeaturePermitted={isFeaturePermitted}
        hasAnyFeature={hasAnyFeature}
        salesOpen={salesOpen}
        setSalesOpen={setSalesOpen}
        purchaseSubOpen={purchaseSubOpen}
        setPurchaseSubOpen={setPurchaseSubOpen}
        masterOpen={masterOpen}
        setMasterOpen={setMasterOpen}
        masterAccountsOpen={masterAccountsOpen}
        setMasterAccountsOpen={setMasterAccountsOpen}
        masterInventoryOpen={masterInventoryOpen}
        setMasterInventoryOpen={setMasterInventoryOpen}
        vouchersOpen={vouchersOpen}
        setVouchersOpen={setVouchersOpen}
        reportsOpen={reportsOpen}
        setReportsOpen={setReportsOpen}
        setSalesPaymentType={setSalesPaymentType}
        onPreloadPage={preloadWorkspaceChunk}
      />
      {/* Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/50 lg:hidden no-print touch-none animate-in fade-in duration-150"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Main Container */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Topbar Header */}
        <TopHeader
          page={page}
          previousPage={previousPage}
          onGoBack={handleGoBack}
          onSignOut={handleSignOut}
          setSidebarOpen={setSidebarOpen}
          salesPaymentType={salesPaymentType}
          setSalesPaymentType={setSalesPaymentType}
          salesCashLocked={(page === "sales" || page === "sales-billing") && salesCashLock.locked}
          salesCashLockMessage={salesCashLock.message}
          purchasePaymentType={purchasePaymentType}
          setPurchasePaymentType={setPurchasePaymentType}
          activeCompanyId={activeCompanyId}
          handleSelectCompany={handleSelectCompany}
          setIsLoginModalOpen={setIsLoginModalOpen}
          currentUser={currentUser}
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          uppercaseMode={uppercaseMode}
          onToggleUppercaseMode={handleToggleUppercaseMode}
          setAppState={setAppState}
          liveSyncStatus={liveSyncStatus}
          lastLiveSyncAt={lastLiveSyncAt}
        />
        {/* Content */}
        {activeCompanyId === "all" && (
          <div className="bg-amber-500/10 border-b border-amber-600/25 px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-amber-900 dark:text-amber-200 text-xs z-30 no-print">
            <div className="flex items-center gap-2 min-w-0">
              <Lock size={14} className="text-amber-700 dark:text-amber-400 flex-shrink-0" aria-hidden="true" />
              <span>
                <strong className="font-semibold">Combined read-only view:</strong> Showing aggregated records across all 4 branches. Select a branch to create or edit entries.
              </span>
            </div>
            <div className="flex items-center flex-wrap gap-1.5 shrink-0">
              <span className="text-[11px] text-amber-800/80 dark:text-amber-300/80">Select branch:</span>
              {PRECONFIGURED_COMPANIES.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleSelectCompany(c.id)}
                  className="px-2.5 py-1 min-h-[28px] bg-card hover:bg-secondary text-foreground border border-border rounded text-[11px] font-mono font-medium transition-colors cursor-pointer"
                >
                  {c.code}
                </button>
              ))}
            </div>
          </div>
        )}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain px-3 sm:px-4 pt-2 pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))] lg:pb-2.5 bg-background focus:outline-none"
        >
          {renderPage()}
        </main>
      </div>

      {/* Switch Employee Account Modal */}
      {isLoginModalOpen && (
        <div
          className="fixed inset-0 z-[120] bg-black/55 flex items-center justify-center p-4 overscroll-contain"
          role="dialog"
          aria-modal="true"
          aria-label="Switch employee account"
        >
          <div className="relative w-full max-w-md legacy-auth-scope">
            <button
              type="button"
              onClick={() => setIsLoginModalOpen(false)}
              className="absolute top-3 right-3 w-9 h-9 bg-white/90 border border-gray-200 rounded-full flex items-center justify-center text-gray-700 hover:bg-gray-100 transition-colors z-20 cursor-pointer"
              aria-label="Close switch account dialog"
              title="Close Modal"
            >
              <X size={16} aria-hidden="true" />
            </button>
            <LoginPage
              embedded
              onLogin={(user) => {
                setCurrentUser(user);
                localStorage.setItem("active_user_session", JSON.stringify(user));
                if (user?.companyId) setActiveCompanyId(user.companyId);
                const landingPage = resolveDefaultPageForUser(user);
                pageRef.current = landingPage;
                setPageState(landingPage);
                setIsLoginModalOpen(false);
                setAppState("main");
              }}
            />
          </div>
        </div>
      )}

      {/* Printable Invoice Modal (lazy-loaded on demand) */}
      {isInvoiceOpen && (
        <Suspense fallback={null}>
          <InvoiceModal
            isOpen={isInvoiceOpen}
            onClose={() => setIsInvoiceOpen(false)}
            invoice={(activeInvoice?.id ? entries.find((e) => e && e.id === activeInvoice.id) : null) || activeInvoice}
            products={products}
            customers={customers}
            suppliers={suppliers}
            entries={entries}
            activeCompanyId={activeCompanyId}
            onConvertQuotationToBill={(qtn) => {
              const freshQtn = resolveFreshQuotationForConversion(qtn, entries);
              setActiveEditRecord(freshQtn);
              setSalesViewMode("new");
              setIsInvoiceOpen(false);
              setPage("sales-billing");
              const qRef = freshQtn.invoiceNo || `QTN-${freshQtn.id?.slice(0, 6) || ""}`;
              toast.success(`Loaded Quotation #${qRef} into Sales Billing.`);
            }}
            onConvertDeliveryNoteToBill={(dNote) => {
              const freshDn = resolveFreshDeliveryNoteForConversion(dNote, entries);
              setActiveEditRecord(freshDn);
              setSalesViewMode("new");
              setIsInvoiceOpen(false);
              setPage("sales-billing");
              toast.success(`Loaded Delivery Note #${freshDn.invoiceNo || freshDn.id?.slice(0, 6) || ""} into Sales Billing.`);
            }}
            onConvertGrnToPurchaseBill={(grn) => {
              setActiveEditRecord(grn);
              setPurchaseViewMode("new");
              setIsInvoiceOpen(false);
              setPage("purchase-billing");
              toast.success(`Loaded GRN #${grn.invoiceNo || grn.id?.slice(0, 6) || ""} into Purchase Billing.`);
            }}
            onConvertPoToPurchaseBill={(po) => {
              setActiveEditRecord(po);
              setPurchaseViewMode("new");
              setIsInvoiceOpen(false);
              setPage("purchase-billing");
              toast.success(`Loaded PO #${po.invoiceNo || po.id?.slice(0, 6) || ""} into Purchase Billing.`);
            }}
            onConvertPoToGrn={(po) => {
              setActiveEditRecord(po);
              setPurchaseViewMode("new");
              setIsInvoiceOpen(false);
              setPage("purchase-grn");
              toast.success(`Loaded PO #${po.invoiceNo || po.id?.slice(0, 6) || ""} into Goods Receive Note (GRN).`);
            }}
            onConvertLogisticsToPurchaseBill={(logInv) => {
              setActiveEditRecord({ ...logInv, subType: "billing" });
              setPurchaseViewMode("new");
              setIsInvoiceOpen(false);
              setPage("purchase-billing");
              toast.success(`Loaded Logistics #${logInv.invoiceNo || logInv.id?.slice(0, 6) || ""} into Purchase Billing!`);
            }}
          />
        </Suspense>
      )}

      {/* Dashboard Back / Revert Sign Out Confirmation Dialog */}
      {isSignOutPromptOpen && (
        <div
          className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4 overscroll-contain no-print"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="signout-confirm-title"
          aria-describedby="signout-confirm-desc"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCancelSignOut();
          }}
        >
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-500/10 border border-red-500/25 flex items-center justify-center shrink-0 text-red-600 dark:text-red-400">
                <LogOut size={18} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 id="signout-confirm-title" className="text-base font-bold text-foreground leading-snug">
                  Sign Out?
                </h2>
                <p id="signout-confirm-desc" className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Do you want to sign out{currentUser?.employeeName ? ` of ${currentUser.employeeName}'s session` : ""}?
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                ref={signOutCancelBtnRef}
                type="button"
                onClick={handleCancelSignOut}
                className="w-full min-h-[42px] px-4 py-2 rounded-lg border border-border bg-secondary/60 hover:bg-secondary text-foreground text-xs font-semibold transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-ring"
              >
                No, Stay
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-red-500/40"
              >
                Yes, Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Cheat Sheet Modal (lazy-loaded on demand) */}
      {isShortcutsModalOpen && (
        <Suspense fallback={null}>
          <ShortcutsModal
            isOpen={isShortcutsModalOpen}
            onClose={() => setIsShortcutsModalOpen(false)}
            setPage={setPage}
          />
        </Suspense>
      )}
    </div>
  );
}
