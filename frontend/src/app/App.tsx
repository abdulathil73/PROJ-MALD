import { useState, useEffect, useMemo, useRef, Fragment, lazy, Suspense, useCallback } from "react";
import {
  Lock, RefreshCw, X
} from "lucide-react";
import { Toaster, toast } from "sonner";
import type { Godown, Product, Customer, Supplier, InvoiceItem, StockEntry, Voucher, SpoilageRecord } from "./types";
import { isRemovedProduct } from "./utils/storageBootstrap";
import { getPackingMultiplier } from "./packingUtils";
import {
  PRECONFIGURED_COMPANIES, ALL_COMPANIES_OBJECT, getCompanyGodowns, getStockEntrySubTotal, getStockEntryGrandTotal, isFinancialEntry, CATEGORIES, formatDDMMYYYY, NAV_ITEMS
} from "./utils/appUtils";
import PageErrorBoundary from "./components/PageErrorBoundary";

import "./utils/storageBootstrap";
import Sidebar from "./components/layout/Sidebar";
import TopHeader from "./components/layout/TopHeader";
import IntroSplashScreen from "./pages/IntroSplashScreen";
import LoginPage from "./pages/LoginPage";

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

const MasterConsoleView = lazy(loadMasterConsoleView);
const DashboardPage = lazy(loadDashboardPage);
const InventoryPage = lazy(loadInventoryPage);
const SalesPage = lazy(loadSalesPage);
const PurchasePage = lazy(loadPurchasePage);
const ClosingStockPage = lazy(loadClosingStockPage);
const AttendancePage = lazy(loadAttendancePage);
const SalarySheetPage = lazy(loadSalarySheetPage);
const PurchaseSpoilagePage = lazy(loadPurchaseSpoilagePage);
const ReportsPage = lazy(loadReportsPage);
const PLPage = lazy(loadPLPage);
const GodownsPage = lazy(loadGodownsPage);
const LogisticsPage = lazy(loadLogisticsPage);
const AIPage = lazy(loadAIPage);
const CostingPage = lazy(loadCostingPage);
const CurrencyConvertPage = lazy(() =>
  loadCurrencyPage().then((m) => ({ default: m.CurrencyConvertPage }))
);
const ExpiryPage = lazy(loadExpiryPage);
const OffersPage = lazy(loadOffersPage);
const CreditRecoveryPage = lazy(loadCreditRecoveryPage);
const VouchersPage = lazy(loadVouchersPage);
const InvoiceModal = lazy(() => import("./components/InvoiceModal"));
const ShortcutsModal = lazy(() => import("./components/layout/ShortcutsModal"));

function preloadWorkspaceChunk(pageId: string) {
  if (pageId === "dashboard") void loadDashboardPage();
  else if (pageId === "inventory") void loadInventoryPage();
  else if (pageId.startsWith("sales")) void loadSalesPage();
  else if (pageId === "purchase-spoilage") void loadPurchaseSpoilagePage();
  else if (pageId.startsWith("purchase")) void loadPurchasePage();
  else if (pageId === "closing-stock-entry") void loadClosingStockPage();
  else if (pageId === "logistics") void loadLogisticsPage();
  else if (pageId === "godowns" || pageId === "godown-hub" || pageId === "inventory-godowns") void loadGodownsPage();
  else if (pageId.startsWith("costing")) void loadCostingPage();
  else if (pageId.startsWith("currency")) void loadCurrencyPage();
  else if (pageId.startsWith("expiry") || pageId === "perishables") void loadExpiryPage();
  else if (pageId === "offers") void loadOffersPage();
  else if (pageId === "credit-recovery") void loadCreditRecoveryPage();
  else if (pageId.startsWith("vouchers")) void loadVouchersPage();
  else if (pageId === "attendance" || pageId === "payroll-attendance") void loadAttendancePage();
  else if (pageId === "salary-sheet" || pageId === "payroll-salary-sheet") void loadSalarySheetPage();
  else if (pageId === "reports-pl") void loadPLPage();
  else if (pageId.startsWith("reports")) void loadReportsPage();
  else if (pageId.startsWith("master")) void loadMasterConsoleView();
  else if (pageId === "ai") void loadAIPage();
}

function PageLoadingSkeleton() {
  return (
    <div className="space-y-4 py-4 animate-pulse" role="status" aria-live="polite" aria-label="Loading module">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="h-20 rounded-xl bg-secondary/60 border border-border/50" />
        <div className="h-20 rounded-xl bg-secondary/60 border border-border/50" />
        <div className="h-20 rounded-xl bg-secondary/60 border border-border/50" />
        <div className="h-20 rounded-xl bg-secondary/60 border border-border/50" />
      </div>
      <div className="h-64 rounded-xl bg-secondary/40 border border-border/50" />
      <span className="sr-only">Loading page…</span>
    </div>
  );
}

export { isRemovedProduct } from "./utils/storageBootstrap";
export { getPackingMultiplier, getProductRecordedBuyPrice, formatPackedStock } from "./packingUtils";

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
    setActiveCompanyId(id);
    localStorage.setItem("active_company_id", id);
    if (id === "all") {
      toast.success(`🌐 Company View switched to "ALL" (Combined Enterprise Suite - All 4 Companies Data)`);
    } else {
      const targetComp = PRECONFIGURED_COMPANIES.find(c => c && c.id === id);
      toast.success(`🏢 Active Company switched to "${targetComp?.name}" (${targetComp?.godownCount} Godowns)`);
    }
  };

  const [appState, setAppState] = useState<"intro" | "login" | "main">("intro");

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

  const [page, setPage] = useState("dashboard");
  const pageRef = useRef(page);
  pageRef.current = page;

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
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem("rjgoc_theme") === "dark";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    try {
      localStorage.setItem("rjgoc_theme", darkMode ? "dark" : "light");
    } catch {}
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", darkMode ? "#0b1912" : "#f4f6f0");
    }
  }, [darkMode]);

  // Quietly prefetch Dashboard chunk while user is on Intro or Login so post-login render is instant
  useEffect(() => {
    if (appState === "main") return;
    const timer = window.setTimeout(() => {
      void loadDashboardPage();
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
  const [purchasePaymentType, setPurchasePaymentType] = useState<"cash" | "card" | "transfer" | "credit">("cash");
  const [logisticsPaymentType, setLogisticsPaymentType] = useState<"cash" | "card" | "transfer" | "credit">("cash");

  const [activeInvoice, setActiveInvoice] = useState<any>(null);
  const [isInvoiceOpen, setIsInvoiceOpen] = useState(false);
  const [activeEditRecord, setActiveEditRecord] = useState<any>(null);

  // 5 AI Operations State
  const [isAiHubModalOpen, setIsAiHubModalOpen] = useState(false);
  const [isAiWhatsappModalOpen, setIsAiWhatsappModalOpen] = useState(false);
  const [isAiCfoModalOpen, setIsAiCfoModalOpen] = useState(false);
  const [aiWhatsappText, setAiWhatsappText] = useState("");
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

      // Prefer non-readonly, non-disabled input, select, textarea elements
      let targets = Array.from(mainEl.querySelectorAll<HTMLElement>(
        'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled])'
      ));

      if (targets.length === 0) {
        targets = Array.from(mainEl.querySelectorAll<HTMLElement>(
          'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([disabled]), select:not([disabled]), textarea:not([disabled])'
        ));
      }

      for (const el of targets) {
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        const isVisible = rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden";
        if (isVisible) {
          el.focus({ preventScroll: true });
          if ("select" in el && typeof (el as any).select === "function" && (el as HTMLInputElement).type === "text") {
            try {
              (el as HTMLInputElement).select();
            } catch (e) {}
          }
          return true;
        }
      }
      return false;
    };

    const t1 = setTimeout(focusFirstInput, 80);
    const t2 = setTimeout(focusFirstInput, 220);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [page, appState]);

  // ⌨️ Global ESC Key Shortcut: Close active modals / drawers or navigate back to Dashboard
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isShortcutsModalOpen) {
          setIsShortcutsModalOpen(false);
          return;
        }
        if (isAiHubModalOpen) {
          setIsAiHubModalOpen(false);
          return;
        }
        if (isAiWhatsappModalOpen) {
          setIsAiWhatsappModalOpen(false);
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

        // Navigate back to Dashboard if on a sub-page
        if (page !== "dashboard") {
          setPage("dashboard");
          toast.info("🔙 Navigated back to Dashboard (Esc)");
        }
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [
    isShortcutsModalOpen,
    isAiHubModalOpen,
    isAiWhatsappModalOpen,
    isAiCfoModalOpen,
    aiAnomalyModalData,
    isInvoiceOpen,
    isLoginModalOpen,
    sidebarOpen,
    page,
  ]);

  const loadData = async () => {
    setLoading(true);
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

          if (pRes && pRes.ok) { const raw = await pRes.json(); serverProds = Array.isArray(raw) ? raw.filter((p: any) => !isRemovedProduct(p)) : []; }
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

            (Array.isArray(pList) ? pList : []).forEach((p) => {
              if (!p || !p.name || isRemovedProduct(p)) return;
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
        .filter(p => p && p.name && !isRemovedProduct(p))
        .map(p => normalizeProductGodowns(p));
      setProducts(finalProds);
      localStorage.setItem(keyProd, JSON.stringify(finalProds));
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
        .map(e => normalizeEntryGodowns(e));
      setEntries(finalEntries);
      localStorage.setItem(keyEntries, JSON.stringify(finalEntries));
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
      localStorage.setItem(keyVouchers, JSON.stringify(finalVouchers));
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
      setLoading(false);
    }
  };

  useEffect(() => {
    if (appState !== "main") return;
    loadData();
  }, [activeCompanyId, appState]);

  const handleDeleteEntry = async (id: string): Promise<boolean> => {
    try {
      const response = await fetch(`/api/entries/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "X-Company-Id": activeCompanyId }
      });
      if (response.ok) {
        toast.success("🗑️ Record completely removed from system!");
        setEntries(prev => prev.filter(e => e.id !== id && e.invoiceNo !== id));
        const keyEntries = `company_${activeCompanyId}_stock_entries`;
        const currentLocal = localStorage.getItem(keyEntries);
        if (currentLocal) {
          try {
            const parsed: StockEntry[] = JSON.parse(currentLocal);
            const filtered = parsed.filter(e => e.id !== id && e.invoiceNo !== id);
            localStorage.setItem(keyEntries, JSON.stringify(filtered));
          } catch(err) {}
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

  // Automatically focus the first visible input field whenever user navigates to ANY feature page
  useEffect(() => {
    const timer = setTimeout(() => {
      const mainContainer = document.querySelector("main") || document.body;
      const focusable = mainContainer.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        "input:not([type='hidden']):not([disabled]), select:not([disabled]), textarea:not([disabled])"
      );
      for (let i = 0; i < focusable.length; i++) {
        const el = focusable[i];
        if (el.offsetWidth > 0 && el.offsetHeight > 0 && getComputedStyle(el).visibility !== "hidden") {
          el.focus();
          break;
        }
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [page]);

  // Global Keyboard Shortcuts Listener (Comprehensive Tally & ERP Standard)
  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      const activePg = page;
      const isSales = Boolean(activePg && (activePg === "sales" || activePg.startsWith("sales") || activePg === "billing"));
      const isPurchase = Boolean(activePg && (activePg === "purchase" || activePg.startsWith("purchase")));
      const isLogistics = activePg === "logistics";
      const targetTag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      const isInputFocused = targetTag === "input" || targetTag === "textarea" || targetTag === "select";
      const keyLower = (e.key || "").toLowerCase();
      const codeStr = e.code || "";

      // ── 0. Universal Action Shortcuts (Ctrl + Enter, F1, Esc) ───────────────────
      // F1 or Shift + ? -> Open Keyboard Shortcuts Guide Modal
      if (e.key === "F1" || codeStr === "F1" || (e.shiftKey && (e.key === "?" || codeStr === "Slash"))) {
        e.preventDefault();
        setIsShortcutsModalOpen(prev => !prev);
        toast.info("⚡ [F1] Keyboard Shortcuts Guide Opened");
        return;
      }

      // Ctrl + Enter -> Universal Submit / Save Bill / Save Master Form
      if (e.ctrlKey && (e.key === "Enter" || codeStr === "Enter" || codeStr === "NumpadEnter")) {
        e.preventDefault();
        const saveBtn = document.querySelector<HTMLButtonElement>(
          'button[data-shortcut="save"], form button[type="submit"], button.btn-save-bill, button.btn-submit-form'
        ) || Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(b => {
          const txt = (b.textContent || "").toLowerCase();
          return txt.includes("save bill") || txt.includes("save ledger") || txt.includes("submit") || txt.includes("record entry");
        });
        if (saveBtn) {
          saveBtn.click();
          toast.success("⚡ [Ctrl + Enter] Submit / Save Triggered!");
        }
        return;
      }

      // Esc -> Close Modals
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
      if (e.key === "F2" || codeStr === "F2") {
        e.preventDefault();
        const dateInput = document.querySelector<HTMLInputElement>('input[placeholder*="DD"], input[type="date"], input[name="date"], .ddmmyyyy-date-input');
        if (dateInput) {
          dateInput.focus();
          dateInput.select?.();
        }
        toast.info("📅 [F2] Focused Billing Date Input");
        return;
      }

      // F3 -> Sales Quotation
      if ((e.key === "F3" || codeStr === "F3") && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setPage("sales-quotation");
        toast.info("⚡ [F3] Switched to Sales Quotation");
        return;
      }

      // F4 -> Contra Voucher
      if ((e.key === "F4" || codeStr === "F4") && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setPage("vouchers-contra");
        toast.info("⚡ [F4] Switched to Contra Voucher Console");
        return;
      }

      // F5 -> Payment Voucher
      if ((e.key === "F5" || codeStr === "F5") && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setPage("vouchers-payment");
        toast.info("⚡ [F5] Switched to Payment Voucher Console");
        return;
      }

      // F6 -> Receipt Voucher
      if ((e.key === "F6" || codeStr === "F6") && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setPage("vouchers-receipt");
        toast.info("⚡ [F6] Switched to Receipt Voucher Console");
        return;
      }

      // F7 variations:
      const keyUpper = (e.key || "").toUpperCase();
      const codeUpper = (codeStr || "").toUpperCase();

      if (keyUpper === "F7" || codeUpper === "F7" || keyUpper === "KEYF7") {
        e.preventDefault();
        if (e.ctrlKey && e.altKey) {
          setPage("inventory-godowns");
          toast.info("⚡ [Ctrl + Alt + F7] Physical Stock Entry / Godown Hub");
        } else if (e.ctrlKey) {
          setPage("sales-transfer");
          toast.info("⚡ [Ctrl + F7] Stock Transfer Console");
        } else {
          setPage("vouchers-journal");
          toast.info("⚡ [F7] Switched to Journal Voucher Console");
        }
        return;
      }

      // F8 variations (Sales Billing & Payment Mode Toggle):
      if (keyUpper === "F8" || codeUpper === "F8" || keyUpper === "KEYF8") {
        e.preventDefault();
        if (e.ctrlKey && e.altKey) {
          setPage("sales-credit");
          toast.info("⚡ [Ctrl + Alt + F8] Credit Note (Sales Return)");
        } else if (isSales) {
          setSalesPaymentType(prev => {
            const next = prev === "cash" ? "credit" : "cash";
            toast.success(`⚡ Payment Mode toggled to ${next.toUpperCase()} [F8]`);
            return next;
          });
        } else {
          setPage("sales-billing");
          toast.info("⚡ [F8] Sales Billing Console");
        }
        return;
      }

      // F9 variations (Purchase Billing & Payment Mode Toggle):
      if (keyUpper === "F9" || codeUpper === "F9" || keyUpper === "KEYF9") {
        e.preventDefault();
        if (e.ctrlKey && e.altKey) {
          setPage("purchase-debit");
          toast.info("⚡ [Ctrl + Alt + F9] Debit Note (Purchase Return)");
        } else if (e.ctrlKey) {
          setPage("purchase-grn");
          toast.info("⚡ [Ctrl + F9] GRN (Goods Receipt Note)");
        } else if (isPurchase) {
          setPurchasePaymentType(prev => {
            const next = prev === "cash" ? "credit" : "cash";
            toast.success(`⚡ Payment Mode toggled to ${next.toUpperCase()} [F9]`);
            return next;
          });
        } else {
          setPage("purchase-billing");
          toast.info("⚡ [F9] Purchase Billing Console");
        }
        return;
      }

      // F10 -> Godown Master
      if (keyUpper === "F10" || codeUpper === "F10") {
        e.preventDefault();
        setPage("master-godowns");
        toast.info("⚡ [F10] Switched to Godown / Warehouse Master");
        return;
      }

      // F11 reserved (previously Masters Setup) - no action

      // F12 -> Switch Cash vs Credit on current active feature page
      if (keyUpper === "F12" || codeUpper === "F12") {
        e.preventDefault();
        if (isSales) {
          setSalesPaymentType(prev => {
            const next = prev === "cash" ? "credit" : "cash";
            toast.success(`⚡ Payment Mode toggled to ${next.toUpperCase()} [F12]`);
            return next;
          });
        } else if (isPurchase) {
          setPurchasePaymentType(prev => {
            const next = prev === "cash" ? "credit" : "cash";
            toast.success(`⚡ Payment Mode toggled to ${next.toUpperCase()} [F12]`);
            return next;
          });
        } else if (isLogistics) {
          setLogisticsPaymentType(prev => {
            const next = prev === "cash" ? "credit" : "cash";
            toast.success(`⚡ Payment Mode toggled to ${next.toUpperCase()} [F12]`);
            return next;
          });
        } else {
          toast.info("⚡ [F12] Toggle Cash/Credit (Open Sales or Purchase feature page to use)");
        }
        return;
      }

      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const k = keyLower;
        const isKeyV = k === "v" || codeStr.toLowerCase() === "keyv";
        if (isKeyV) {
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
            toast.info("⚡ [Alt + Shift + V] Voice to Invoice is active on Sales Cockpit & Purchase Management screens.");
            return;
          }
          if (activeCompanyId === "all") {
            toast.warning("🔒 Switch from 'ALL' to a specific company branch to use Voice to Invoice [Alt + Shift + V].");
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
        if (k === "t") { e.preventDefault(); setPage("sales-transfer"); toast.info("⚡ [Alt + Shift + T] Stock Transfer Console"); return; }
        if (k === "l") { e.preventDefault(); setPage("logistics"); toast.info("⚡ [Alt + Shift + L] Logistics Console"); return; }
        if (k === "c") { e.preventDefault(); setPage("master-inventory-categories"); toast.info("⚡ [Alt + Shift + C] Categories Master"); return; }
        if (k === "s") { e.preventDefault(); setPage("reports-sales-person"); toast.info("⚡ [Alt + Shift + S] Sales Person Report"); return; }
        if (k === "p") { e.preventDefault(); setPage("reports-purchase-person"); toast.info("⚡ [Alt + Shift + P] Purchase Person Report"); return; }
        if (k === "u") { e.preventDefault(); setPage("reports-under-cost"); toast.info("⚡ [Alt + Shift + U] Undercost Report"); return; }
      }

      if (e.ctrlKey && e.altKey) {
        const k = keyLower;
        if (k === "t") { e.preventDefault(); setPage("sales-transfer"); toast.info("⚡ [Ctrl + Alt + T] Stock Transfer Console"); return; }
      }

      // ── 2. Navigation & Feature Shortcuts (Ctrl + V / Alt + I for History, Alt + K for New Bill) ────
      const isK = keyLower === "k" || codeStr.toLowerCase() === "keyk";
      const isV = keyLower === "v" || codeStr.toLowerCase() === "keyv";
      const isI = keyLower === "i" || codeStr.toLowerCase() === "keyi";

      // Ctrl + V or Alt + I -> Switch to History View across all Sales, Purchase, and Logistics features
      if (((e.ctrlKey || e.metaKey) && !e.altKey && isV) || (e.altKey && !e.ctrlKey && isI && (isSales || isPurchase || isLogistics))) {
        try { (e as any).stopImmediatePropagation(); } catch (err) {}
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("open-history"));

        if (isLogistics) {
          setLogisticsViewMode("history");
          toast.info("Switched to Logistics History View [Ctrl + V]");
          return;
        }

        if (isSales) {
          setSalesViewMode("history");
          const label = page === "sales-quotation" ? "Sales Quotations" :
                        page === "sales-delivery" ? "Delivery Notes" :
                        page === "sales-transfer" ? "Stock Transfer" :
                        page === "sales-credit" ? "Credit Notes" : "Sales Invoices";
          toast.info(`Switched to ${label} History View [Ctrl + V]`);
          return;
        }

        if (isPurchase) {
          if (page === "purchase-spoilage") {
            setSpoilageViewMode("history");
            toast.info("Switched to Spoilage History [Ctrl + V]");
          } else {
            setPurchaseViewMode("history");
            const label = page === "purchase-order" ? "Purchase Orders" :
                          page === "purchase-grn" ? "Goods Receipt Notes (GRN)" :
                          page === "purchase-debit" ? "Debit Notes" : "Purchase Invoices";
            toast.info(`Switched to ${label} History View [Ctrl + V]`);
          }
          return;
        }

        // Outside Sales & Purchase: navigate to Sales Billing History
        skipViewModeResetRef.current = true;
        setPage("sales-billing");
        setSalesViewMode("history");
        toast.info("Switched to Sales Invoices History View [Ctrl + V]");
        return;
      }

      // Alt + K or (Ctrl + K while in History) -> Open New Entry / Bill Console across all Sales, Purchase, and Logistics features
      if (((e.altKey && !e.ctrlKey) || ((e.ctrlKey || e.metaKey) && (salesViewMode === "history" || purchaseViewMode === "history" || logisticsViewMode === "history" || spoilageViewMode === "history"))) && isK) {
        try { (e as any).stopImmediatePropagation(); } catch (err) {}
        e.preventDefault();
        if (activeCompanyId === "all") {
          toast.warning("🔒 All Companies view is READ-ONLY. Please switch to a specific company branch to create or edit records.");
          return;
        }
        window.dispatchEvent(new CustomEvent("open-new-entry"));

        if (isLogistics) {
          setLogisticsViewMode("new");
          toast.success("Opened New Logistics Console [Alt + K]");
          return;
        }

        if (isSales) {
          setSalesViewMode("new");
          const label = page === "sales-quotation" ? "Sales Quotation" :
                        page === "sales-delivery" ? "Delivery Note" :
                        page === "sales-transfer" ? "Stock Transfer" :
                        page === "sales-credit" ? "Credit Note" : "Sales Billing";
          toast.success(`Opened New ${label} POS Console [Alt + K]`);
          return;
        }

        if (isPurchase) {
          if (page === "purchase-spoilage") {
            setSpoilageViewMode("new");
            toast.success("Switched to New Spoilage Entry [Alt + K]");
          } else {
            setPurchaseViewMode("new");
            const label = page === "purchase-order" ? "Purchase Order" :
                          page === "purchase-grn" ? "Goods Receipt Note (GRN)" :
                          page === "purchase-debit" ? "Debit Note" : "Purchase Billing";
            toast.success(`Opened New ${label} POS Console [Alt + K]`);
          }
          return;
        }

        // Outside Sales & Purchase: navigate to Sales Billing New POS Console
        setPage("sales-billing");
        setSalesViewMode("new");
        toast.success("Opened New Sales Billing POS Console [Alt + K]");
        return;
      }

      if (e.altKey && !e.ctrlKey) {
        const k = keyLower;
        const digit = codeStr.replace("Digit", "").replace("Numpad", "");

        if (k === "d") { e.preventDefault(); setPage("dashboard"); toast.info("⚡ [Alt + D] Dashboard Overview"); return; }
        if (k === "n") { e.preventDefault(); setPage("sales-delivery"); toast.info("⚡ [Alt + N] Delivery Note / Stock Transfer"); return; }
        if (k === "t" || k === "q") { e.preventDefault(); setPage("master-inventory-categories"); toast.info("⚡ [Alt + Q] Categories Master"); return; }
        if (k === "g") { e.preventDefault(); setPage("master-accounts-groups"); toast.info("⚡ [Alt + G] Groups Master"); return; }
        if (k === "l") { e.preventDefault(); setPage("master-accounts-ledger"); toast.info("⚡ [Alt + L] Ledger Master"); return; }
        if (k === "u") { e.preventDefault(); setPage("master-accounts-customer"); toast.info("⚡ [Alt + U] Customer Master"); return; }
        if (k === "b") { e.preventDefault(); setPage("master-accounts-supplier"); toast.info("⚡ [Alt + B] Supplier Master"); return; }
        if (k === "i") { e.preventDefault(); setPage("inventory"); toast.info("⚡ [Alt + I] Stock Inventory"); return; }
        if (k === "c") {
          e.preventDefault();
          if (page && page.startsWith("sales")) {
            setSalesPaymentType(prev => {
              const next = prev === "cash" ? "credit" : "cash";
              toast.success(`⚡ Payment Mode toggled to ${next.toUpperCase()} [Alt + C]`);
              return next;
            });
          } else if (page && page.startsWith("purchase")) {
            setPurchasePaymentType(prev => {
              const next = prev === "cash" ? "credit" : "cash";
              toast.success(`⚡ Payment Mode toggled to ${next.toUpperCase()} [Alt + C]`);
              return next;
            });
          } else if (page === "logistics") {
            setLogisticsPaymentType(prev => {
              const next = prev === "cash" ? "credit" : "cash";
              toast.success(`⚡ Payment Mode toggled to ${next.toUpperCase()} [Alt + C]`);
              return next;
            });
          } else {
            setPage("costing");
            toast.info("⚡ [Alt + C] Costing & Margins");
          }
          return;
        }
        if (k === "x") { e.preventDefault(); setPage("currency-convert"); toast.info("⚡ [Alt + X] Currency Converter"); return; }
        if (k === "e") { e.preventDefault(); setPage("expiry"); toast.info("⚡ [Alt + E] Expiry Tracker"); return; }
        if (k === "h") { e.preventDefault(); setPage("offers"); toast.info("⚡ [Alt + H] Offers & Discounts"); return; }
        if (k === "r") { e.preventDefault(); setPage("credit-recovery"); toast.info("⚡ [Alt + R] Credit Recovery"); return; }
        if (k === "m") { e.preventDefault(); setPage("perishables"); toast.info("⚡ [Alt + M] Perishable Monitor"); return; }
        if (k === "f") { e.preventDefault(); setPage("reports"); toast.info("⚡ [Alt + F] Financial Reports"); return; }
        if (k === "z") { e.preventDefault(); setPage("ai"); toast.info("⚡ [Alt + Z] AI Executive"); return; }
        if (k === "v") { e.preventDefault(); setPage("vouchers-all"); toast.info("⚡ [Alt + V] All Vouchers Register"); return; }
        if (k === "o" || codeStr.toLowerCase() === "keyo") { e.preventDefault(); setPage("purchase-order"); toast.info("⚡ [Alt + O] Purchase Order"); return; }
        if (k === "y" || codeStr.toLowerCase() === "keyy") { e.preventDefault(); setPage("purchase-spoilage"); toast.info("⚡ [Alt + Y] Spoilage Entry"); return; }
        if (k === "j") { e.preventDefault(); setPage("master-inventory-items"); toast.info("⚡ [Alt + J] Items Master"); return; }
        if (k === "w") { e.preventDefault(); setPage("master-godowns"); toast.info("⚡ [Alt + W] Godown Master"); return; }
        if (k === "s") {
          e.preventDefault();
          if (isSales) {
            window.dispatchEvent(new CustomEvent("open-order-slip-scanner"));
            toast.info("⚡ [Alt + S] Opened AI Order Slip Scanner");
            return;
          }
          setPage("sales-billing");
          toast.info("⚡ [Alt + S] Sales Billing");
          return;
        }
        if (k === "g") { e.preventDefault(); setPage("reports-gst-submission"); toast.info("⚡ [Alt + G] GST Submission Report & Tax Return"); return; }
        if (k === "p") { e.preventDefault(); setPage("purchase-billing"); toast.info("⚡ [Alt + P] Purchase Billing"); return; }
        if (k === "a") { e.preventDefault(); setPage("payroll-attendance"); toast.info("⚡ [Alt + A] Attendance Ledger"); return; }

        // Financial Reports Number Shortcuts (Alt + 1-0 or Alt + Numpad 1-0)
        if (k === "1" || digit === "1") { e.preventDefault(); setPage("reports-pl"); toast.info("⚡ [Alt + 1] Profit & Loss"); return; }
        if (k === "2" || digit === "2") { e.preventDefault(); setPage("reports-bs"); toast.info("⚡ [Alt + 2] Balance Sheet"); return; }
        if (k === "3" || digit === "3") { e.preventDefault(); setPage("reports-tb"); toast.info("⚡ [Alt + 3] Trial Balance"); return; }
        if (k === "4" || digit === "4") { e.preventDefault(); setPage("reports-ledger"); toast.info("⚡ [Alt + 4] Ledger Reports"); return; }
        if (k === "5" || digit === "5") { e.preventDefault(); setPage("reports-group"); toast.info("⚡ [Alt + 5] Group Reports"); return; }
        if (k === "6" || digit === "6") { e.preventDefault(); setPage("reports-payable"); toast.info("⚡ [Alt + 6] Accounts Payable"); return; }
        if (k === "7" || digit === "7") { e.preventDefault(); setPage("reports-receivable"); toast.info("⚡ [Alt + 7] Accounts Receivable"); return; }
        if (k === "8" || digit === "8") { e.preventDefault(); setPage("reports-outstanding"); toast.info("⚡ [Alt + 8] Outstanding Analysis"); return; }
        if (k === "9" || digit === "9") { e.preventDefault(); setPage("reports-closing-stock"); toast.info("⚡ [Alt + 9] Closing Stock"); return; }
        if (k === "0" || digit === "0") { e.preventDefault(); setPage("reports-day-book"); toast.info("⚡ [Alt + 0] Day Book Register"); return; }
      }

      // ── 3. Ctrl + Key Master Shortcuts & Voucher Sub-Tabs ──────────────────
      if (e.ctrlKey && !e.altKey) {
        const k = keyLower;
        const digit = codeStr.replace("Digit", "").replace("Numpad", "");

        // Voucher sub-tab shortcuts (Ctrl + 1 to Ctrl + 5)
        if (k === "1" || digit === "1") { e.preventDefault(); setPage("vouchers-payment"); toast.info("⚡ [Ctrl + 1] Switched to Payment Voucher Console"); return; }
        if (k === "2" || digit === "2") { e.preventDefault(); setPage("vouchers-receipt"); toast.info("⚡ [Ctrl + 2] Switched to Receipt Voucher Console"); return; }
        if (k === "3" || digit === "3") { e.preventDefault(); setPage("vouchers-contra"); toast.info("⚡ [Ctrl + 3] Switched to Contra Voucher Console"); return; }
        if (k === "4" || digit === "4") { e.preventDefault(); setPage("vouchers-journal"); toast.info("⚡ [Ctrl + 4] Switched to Journal Voucher Console"); return; }
        if (k === "5" || digit === "5") { e.preventDefault(); setPage("vouchers-all"); toast.info("⚡ [Ctrl + 5] Switched to All Vouchers Register"); return; }

        if (k === "g") { e.preventDefault(); setPage("master-accounts-groups"); toast.info("⚡ [Ctrl + G] Groups Master"); return; }
        if (k === "l") { e.preventDefault(); setPage("master-accounts-ledger"); toast.info("⚡ [Ctrl + L] Ledger Master"); return; }
        if (k === "u") { e.preventDefault(); setPage("master-accounts-customer"); toast.info("⚡ [Ctrl + U] Customer Master"); return; }
        if (k === "b") { e.preventDefault(); setPage("master-accounts-supplier"); toast.info("⚡ [Ctrl + B] Supplier Master"); return; }
        if (k === "t") { e.preventDefault(); setPage("master-inventory-categories"); toast.info("⚡ [Ctrl + T] Categories Master"); return; }
        if (k === "m") { e.preventDefault(); setPage("master-inventory-unit"); toast.info("⚡ [Ctrl + M] Unit Master"); return; }
        if (k === "p") { e.preventDefault(); setPage("master-inventory-packing"); toast.info("⚡ [Ctrl + P] Packing Type Master"); return; }
        if (k === "e") { e.preventDefault(); setPage("master-users"); toast.info("⚡ [Ctrl + E] Users Master"); return; }
        if (k === "a") { e.preventDefault(); setPage("payroll-attendance"); toast.info("⚡ [Ctrl + A] Attendance Ledger"); return; }
        if (k === "s" && !isInputFocused) { e.preventDefault(); setPage("payroll-salary-sheet"); toast.info("⚡ [Ctrl + S] Salary Sheet"); return; }
      }
    };

    window.addEventListener("keydown", handleGlobalShortcuts, { capture: true });
    return () => window.removeEventListener("keydown", handleGlobalShortcuts, { capture: true });
  }, [page, salesViewMode, purchaseViewMode, logisticsViewMode, spoilageViewMode, salesPaymentType, purchasePaymentType, logisticsPaymentType, isShortcutsModalOpen, isInvoiceOpen, isLoginModalOpen, activeCompanyId]);

  const handleAddProduct = async (prod: any) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: You are in All Companies combined view. Creating or editing products is not allowed. Switch to a specific company branch to make changes.");
      return false;
    }
    if (prod && prod.id && products.some(p => p.id === prod.id)) {
      return handleUpdateProduct(prod.id, prod);
    }
    const newProduct: Product = {
      ...prod,
      id: prod.id || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      stock: prod.stock !== undefined ? prod.stock : 0,
      godownStocks: prod.godownStocks || activeCompany.godowns.reduce((acc, g) => ({ ...acc, [g]: 0 }), {})
    };
    const updated = [newProduct, ...products.filter(p => p.id !== newProduct.id)];
    setProducts(updated);

    localStorage.setItem(`company_${activeCompanyId}_products`, JSON.stringify(updated));

    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify(newProduct)
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        toast.error(`Server failed to save product: ${errBody?.error || res.statusText}`);
        return false;
      }
      const savedProd = await res.json().catch(() => newProduct);
      const synced = [savedProd, ...products.filter(p => p.id !== savedProd.id && p.id !== newProduct.id)];
      setProducts(synced);
      localStorage.setItem(`company_${activeCompanyId}_products`, JSON.stringify(synced));
    } catch (e: any) {
      toast.error(`Product saved locally only (server unreachable: ${e?.message || "network error"})`);
    }

    toast.success(`Registered product "${prod.name}" under ${activeCompany.name}!`);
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

    // 1. Persist only to the active company's localStorage key (never spread to other companies)
    localStorage.setItem(`company_${activeCompanyId}_products`, JSON.stringify(updated));

    // 2. Persist to server backend API permanently so PostgreSQL retains the edit
    try {
      await fetch(`/api/products/${encodeURIComponent(targetId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify(mergedProduct)
      });
    } catch (e) {
      console.warn("Server PUT /api/products/:id failed, attempting fallback POST", e);
    }

    try {
      await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mergedProduct)
      });
    } catch (e) {
      console.warn("Server POST /api/products failed", e);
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
    if (normGst && normGst !== "n/a" && normGst !== "urp" && customers.some(c => c.gstNo && c.gstNo.trim().toLowerCase() === normGst)) {
      toast.error(`❌ Duplicate Entry: Customer with GST Number "${cleanGst}" already exists!`);
      return null;
    }

    const newCust: Customer = {
      ...cust,
      id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone || "N/A",
      gstNo: cleanGst || "URP",
      address: cleanAddress || "N/A",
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
    toast.success(`Saved Customer "${finalCust.name}" to PostgreSQL database!`);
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
    if (normGst && normGst !== "n/a" && normGst !== "urp" && otherCustomers.some(c => c.gstNo && c.gstNo.trim().toLowerCase() === normGst)) {
      toast.error(`❌ Duplicate Entry: Another customer with GST Number "${cleanGst}" already exists!`);
      return false;
    }

    const updatedCust: Customer = {
      ...(current || {}),
      ...patchData,
      id: targetId,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone || "N/A",
      gstNo: cleanGst || "URP",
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
    toast.success(`Updated Customer "${finalCust.name || 'Account'}"`);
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
    if (normGst && normGst !== "n/a" && normGst !== "urp" && suppliers.some(s => s.gstNo && s.gstNo.trim().toLowerCase() === normGst)) {
      toast.error(`❌ Duplicate Entry: Supplier with GST Number "${cleanGst}" already exists!`);
      return null;
    }

    const newSupp: Supplier = {
      ...supp,
      id: `supp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone || "N/A",
      gstNo: cleanGst || "URP",
      address: cleanAddress || "N/A",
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
    toast.success(`Saved Supplier "${finalSupp.name}" to PostgreSQL database!`);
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
    if (normGst && normGst !== "n/a" && normGst !== "urp" && otherSuppliers.some(s => s.gstNo && s.gstNo.trim().toLowerCase() === normGst)) {
      toast.error(`❌ Duplicate Entry: Another supplier with GST Number "${cleanGst}" already exists!`);
      return false;
    }

    const updatedSupp: Supplier = {
      ...(current || {}),
      ...patchData,
      id: targetId,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone || "N/A",
      gstNo: cleanGst || "URP",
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
    toast.success(`Updated Supplier "${finalSupp.name || 'Account'}"`);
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
    const invNo = ePayload.invoiceNo || (
      ePayload.subType === "logistics" ? `LOG-${Date.now().toString().slice(-6)}` :
      ePayload.subType === "purchase_order" ? `PO-${Date.now().toString().slice(-6)}` :
      (ePayload.subType === "grn" || ePayload.subType === "purchase-grn") ? `GRN-${Date.now().toString().slice(-6)}` :
      (ePayload.subType === "debit_note" || ePayload.subType === "purchase_return") ? `DRN-${Date.now().toString().slice(-6)}` :
      ePayload.type === "in" ? `PUR-${Date.now().toString().slice(-6)}` : `INV-${Date.now().toString().slice(-6)}`
    );
    const computedSubTotal = getStockEntrySubTotal(ePayload);
    const computedGrandTotal = getStockEntryGrandTotal(ePayload);
    const newEntry: StockEntry = {
      ...ePayload,
      subTotal: computedSubTotal,
      grandTotal: computedGrandTotal,
      id: `entry_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      invoiceNo: invNo
    };

    // Strictly enforce Out of Stock validation ONLY for Sales features (newEntry.type === "out")
    if (newEntry.type === "out" && newEntry.subType !== "quotation" && newEntry.subType !== "credit_note" && newEntry.items && newEntry.items.length > 0) {
      for (const item of newEntry.items) {
        const prod = products.find(p => p && p.id === item.productId);
        if (prod) {
          const itemGodown = (!item.godown || item.godown === "1" || item.godown === "Godown 1") ? "A" : item.godown;
          const gStock = prod.godownStocks?.[itemGodown] ?? (Object.values(prod.godownStocks || {}).length > 0 ? (prod.godownStocks?.[itemGodown] || 0) : (prod.stock || 0));
          const multiplier = getPackingMultiplier(item.packingType, prod.unit);
          const effectiveQty = (item.quantity || 0) * multiplier;

          if (gStock <= 0 || gStock < effectiveQty) {
            toast.error(`❌ SALES BILLING BLOCKED: Product "${prod.name}" is OUT OF STOCK in Godown ${itemGodown}! (Available Stock: ${gStock} ${prod.unit || "units"}, Requested: ${effectiveQty} ${prod.unit || "units"}). Please update stock or select another godown.`);
            return null;
          }
        }
      }
    }

    // Update stock levels:
    // User requirement:
    // Sales: ONLY when the Delivery Note is marked as DELIVERED, then only the stock must minus from the mentioned godown.
    // Purchase: ONLY when the GRN is marked as DELIVERED, then only the stock must add to the mentioned godown.
    // Stock transfers, credit notes, and debit notes update stock directly.
    const updatedProducts = [...products];

    const shouldUpdateStock = (() => {
      if (!newEntry.items || newEntry.items.length === 0) return false;
      if (newEntry.subType === "quotation" || newEntry.subType === "purchase_order" || newEntry.subType === "logistics") return false;
      if (newEntry.subType === "stock_transfer") return true;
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
      newEntry.items.forEach(item => {
        const pIdx = updatedProducts.findIndex(p => p.id === item.productId);
        if (pIdx !== -1) {
          const p = { ...updatedProducts[pIdx] };
          const gStocks = { ...(p.godownStocks || {}) };
          const multiplier = getPackingMultiplier(item.packingType, p.unit);
          const effectiveQty = (item.quantity || 0) * multiplier;
          const targetG = item.targetGodown || newEntry.targetGodown;

          if (newEntry.subType === "stock_transfer" && targetG) {
            let fromG = item.godown || newEntry.fromGodown || "A";
            if (fromG === "1" || fromG === "Godown 1") fromG = "A";
            gStocks[fromG] = Math.max(0, (Number(gStocks[fromG]) || 0) - effectiveQty);
            gStocks[targetG] = (Number(gStocks[targetG]) || 0) + effectiveQty;
          } else {
            const change = newEntry.type === "in" ? effectiveQty : -effectiveQty;
            const rawTgtG = item.godown || (newEntry.type === "in" ? "A" : "A");
            const tgtG = (rawTgtG === "1" || rawTgtG === "Godown 1") ? "A" : rawTgtG;
            gStocks[tgtG] = Math.max(0, (Number(gStocks[tgtG]) || 0) + change);
          }

          p.godownStocks = gStocks;
          p.stock = Object.values(gStocks).reduce((a, b) => Number(a) + Number(b), 0);
          updatedProducts[pIdx] = p;
        }
      });
      setProducts(updatedProducts);
      localStorage.setItem(`company_${activeCompanyId}_products`, JSON.stringify(updatedProducts));
    }

    const newEntriesList = [newEntry];

    // Every Sales Bill MUST store a linked record in Delivery Note History
    if (newEntry.type === "out" && (newEntry.subType === "billing" || !newEntry.subType) && !newEntry.note?.includes("Auto-generated")) {
      if (!newEntry.deliveryNoteNo) {
        const dnEntry: StockEntry = {
          ...newEntry,
          id: `entry_dn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          subType: "delivery_note",
          invoiceNo: `DN-${invNo}`,
          note: `Auto-generated Delivery Note for Sales Bill #${invNo}`,
          deliveryStatus: newEntry.deliveryStatus || undefined,
        };
        newEntriesList.push(dnEntry);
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
        if (grnTarget && (eInv === grnTarget || eId === grnTarget || (grnClean && eClean === grnClean))) return true;
        if (pulledGrnIdTarget && (eId === pulledGrnIdTarget || eInv === pulledGrnIdTarget)) return true;
        if (noteGrnRef && (eInv === noteGrnRef || eId === noteGrnRef || (noteGrnClean && eClean === noteGrnClean))) return true;
        return false;
      });

      if (!hasPriorGRN) {
        // Direct Purchase Bill billed before GRN -> Rise in GRN history with delivered or not delivered
        const dStatus = newEntry.deliveryStatus || "delivered";
        const grnEntry: StockEntry = {
          ...newEntry,
          id: `entry_grn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          subType: "grn",
          invoiceNo: `GRN-${invNo}`,
          note: `Auto-generated Goods Receipt Note for Purchase Bill #${invNo}`,
          deliveryStatus: dStatus,
          billedInvoiceNo: newEntry.invoiceNo,
          isBilled: true,
        };
        newEntriesList.push(grnEntry);
      }
    }

    let existingEntries = [...entries];
    if (newEntry.deliveryNoteNo || newEntry.grnNo || newEntry.poNo || newEntry.pulledGrnId || newEntry.pulledPoId || (newEntry as any).isFromGrn || newEntry.note?.match(/GRN/i)) {
      const dnTarget = (newEntry.deliveryNoteNo || "").toLowerCase().trim();
      const dnClean = dnTarget.replace(/^(dn|inv|dln)-?/, "");
      const rawGrnNo = (newEntry.grnNo || "").replace(/^#/, "").trim();
      const grnTarget = rawGrnNo.toLowerCase();
      const grnClean = grnTarget.replace(/^(grn|bill|po)-?/, "");
      const poTarget = (newEntry.poNo || "").toLowerCase().trim();
      const poClean = poTarget.replace(/^(po|bill|grn)-?/, "");
      const pulledGrnIdTarget = (newEntry.pulledGrnId || "").replace(/^#/, "").toLowerCase().trim();
      const pulledPoIdTarget = (newEntry.pulledPoId || "").replace(/^#/, "").toLowerCase().trim();

      const noteGrnMatch = (newEntry.note || "").match(/(?:Goods Receipt Note|Goods Receive Note|GRN)\s*#?([A-Za-z0-9\/\-\.]+)/i);
      const noteGrnRef = noteGrnMatch ? noteGrnMatch[1].replace(/^#/, "").trim().toLowerCase() : "";
      const noteGrnClean = noteGrnRef ? noteGrnRef.replace(/^(grn|bill|po)-?/, "") : "";

      existingEntries = existingEntries.map(e => {
        if (!e) return e;
        const eInv = (e.invoiceNo || "").toLowerCase().trim();
        const eClean = eInv.replace(/^(dn|inv|dln|grn|bill|po)-?/, "");
        const eId = (e.id || "").toLowerCase().trim();

        const matchesDN = dnTarget && (
          eInv === dnTarget || 
          eId === dnTarget || 
          (dnClean && eClean === dnClean) ||
          (dnClean && eId.includes(dnClean))
        );
        const matchesGRN = (grnTarget && (
          eInv === grnTarget || 
          eId === grnTarget || 
          (grnClean && eClean === grnClean) ||
          (grnClean && eId.includes(grnClean))
        )) || (pulledGrnIdTarget && (eId === pulledGrnIdTarget || eInv === pulledGrnIdTarget))
           || (noteGrnRef && (eInv === noteGrnRef || eId === noteGrnRef || (noteGrnClean && eClean === noteGrnClean)));

        const matchesPO = (poTarget && (
          eInv === poTarget ||
          eId === poTarget ||
          (poClean && eClean === poClean) ||
          (poClean && eId.includes(poClean))
        )) || (pulledPoIdTarget && (eId === pulledPoIdTarget || eInv === pulledPoIdTarget));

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

    // Persist new entries to PostgreSQL database API and verify response
    try {
      const apiHeaders = { "Content-Type": "application/json", "X-Company-Id": activeCompanyId };
      for (const ent of newEntriesList) {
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
            body: JSON.stringify({ isBilled: true, billedInvoiceNo: newEntry.invoiceNo })
          }).catch(() => {});
        }
      }
    } catch (e: any) {
      console.warn("Entry server sync failed:", e);
    }

    setActiveInvoice(newEntry);
    setIsInvoiceOpen(true);
    toast.success(`Transaction Invoice #${invNo} recorded under ${activeCompany.name}!`);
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
      spoilageNo: spoilageData.spoilageNo || `SPL-${Date.now().toString().slice(-6)}`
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
          const effectiveQty = (item.quantity || 0) * multiplier;
          gStocks[targetGodown] = Math.max(0, currentQty - effectiveQty);
          p.godownStocks = gStocks;
          p.stock = Object.values(gStocks).reduce((a: number, b: any) => a + (parseFloat(b) || 0), 0);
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
      const isTarget = e.id === id ||
        (baseInv && e.invoiceNo && (e.invoiceNo === baseInv || e.invoiceNo === `DN-${baseInv}` || e.invoiceNo === `GRN-${baseInv}`)) ||
        (targetEntry.billedInvoiceNo && (e.invoiceNo === targetEntry.billedInvoiceNo || e.id === targetEntry.billedInvoiceNo)) ||
        (e.billedInvoiceNo && (e.billedInvoiceNo === targetEntry.invoiceNo || e.billedInvoiceNo === targetEntry.id));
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
        const effectiveQty = (item.quantity || 0) * multiplier;

        let delta = 0;
        if (isSales) {
          delta = willBecomeDelivered ? -effectiveQty : effectiveQty;
        } else if (isPurchase) {
          delta = willBecomeDelivered ? effectiveQty : -effectiveQty;
        }

        const currentGodownStock = Number(gStocks[itemGodown]) || 0;
        gStocks[itemGodown] = Math.max(0, currentGodownStock + delta);
        p.godownStocks = gStocks;
        p.stock = Object.values(gStocks).reduce((a: number, b: any) => a + (Number(b) || 0), 0);
        prodClone[pIdx] = p;
      });

      setProducts(prodClone);
      localStorage.setItem(`company_${activeCompanyId}_products`, JSON.stringify(prodClone));
    }

    const updatedEntries = entries.map(e => {
      const isTarget = e.id === id || 
        (baseInv && e.invoiceNo && (e.invoiceNo === baseInv || e.invoiceNo === `DN-${baseInv}` || e.invoiceNo === `GRN-${baseInv}`)) ||
        (targetEntry.billedInvoiceNo && (e.invoiceNo === targetEntry.billedInvoiceNo || e.id === targetEntry.billedInvoiceNo)) ||
        (e.billedInvoiceNo && (e.billedInvoiceNo === targetEntry.invoiceNo || e.billedInvoiceNo === targetEntry.id));
      if (isTarget) {
        return {
          ...e,
          deliveryStatus: nextOverallStatus,
          godownDeliveryStatus: nextGodownStatuses,
          productDeliveryStatus: nextProductStatuses,
          items: nextItems,
        };
      }
      return e;
    });

    setEntries(updatedEntries);
    localStorage.setItem(`company_${activeCompanyId}_stock_entries`, JSON.stringify(updatedEntries));

    // Sync delivery status updates directly to server database
    const syncHeaders = { "Content-Type": "application/json", "X-Company-Id": activeCompanyId };
    const syncPayload = {
      deliveryStatus: nextOverallStatus,
      godownDeliveryStatus: nextGodownStatuses,
      productDeliveryStatus: nextProductStatuses,
      items: nextItems,
    };
    fetch(`/api/entries/${encodeURIComponent(targetEntry.id)}`, {
      method: "PUT",
      headers: syncHeaders,
      body: JSON.stringify(syncPayload),
    }).catch(err => console.warn("Failed to sync entry status to server:", err));

    if (targetEntry.invoiceNo && targetEntry.invoiceNo !== targetEntry.id) {
      fetch(`/api/entries/${encodeURIComponent(targetEntry.invoiceNo)}`, {
        method: "PUT",
        headers: syncHeaders,
        body: JSON.stringify(syncPayload),
      }).catch(() => {});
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
        toast.success(`✓ "${pName}" marked as DELIVERED! Stock ${isSales ? "deducted from" : "added to"} Godown ${it.godown || "A"}.`);
      } else if (status === "not_delivered") {
        toast.info(`✕ "${pName}" marked as NOT DELIVERED. Stock adjustment reverted.`);
      } else {
        toast.info(`Delivery status reset for "${pName}".`);
      }
    } else {
      if (status === "delivered") {
        if (targetEntry.type === "out") {
          toast.success(`✓ Delivery Note marked as DELIVERED! Stock deducted.`);
        } else {
          toast.success(`✓ GRN marked as DELIVERED! Stock added.`);
        }
      } else if (status === "not_delivered") {
        toast.info(`✕ Marked as NOT DELIVERED. Stock adjustment reverted.`);
      } else {
        toast.info(`Delivery status reset.`);
      }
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
    if (entry.type === "out") setPage("sales-billing");
    else if (entry.subType === "logistics" || (entry.invoiceNo && entry.invoiceNo.toUpperCase().startsWith("LOG"))) setPage("logistics");
    else setPage("purchase-billing");
    toast.info(`Re-opened record #${entry.invoiceNo} for editing.`);
  };

  const handleApplyClearancePromo = (prod: Product, godown: Godown, rate: number, qty: number) => {
    setPage("sales-billing");
    toast.success(`Clearance deal applied for ${prod.name} at MVR ${rate}`);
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
      const keys = ["vouchers", "vouchers-receipt", "vouchers-payment", "vouchers-journal", "vouchers-contra"];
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

  const analytics = useMemo(() => {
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

    const validOutEntries = entries.filter(e => e.type === "out" && isFinancialEntry(e));
    const validInEntries = entries.filter(e => e.type === "in" && isFinancialEntry(e));

    const totalRev = validOutEntries.reduce((s, e) => s + getEntryAmt(e), 0);
    const totalCost = validInEntries.reduce((s, e) => s + getEntryAmt(e), 0);

    const productPLMap: Record<string, { revenue: number; cost: number; profit: number; sold: number; stock: number }> = {};
    products.forEach(p => {
      productPLMap[p.id] = { revenue: 0, cost: 0, profit: 0, sold: 0, stock: 0 };
    });

    entries.forEach(e => {
      if (!isFinancialEntry(e)) return;
      if (e.items && e.items.length > 0) {
        e.items.forEach(item => {
          const pId = item.productId;
          if (!productPLMap[pId]) {
            productPLMap[pId] = { revenue: 0, cost: 0, profit: 0, sold: 0, stock: 0 };
          }
          const prod = products.find(p => p && p.id === pId);
          const buyRate = prod?.buyPrice || item.pricePerUnit || 0;
          const lineCost = item.quantity * buyRate;
          const lineRev = item.grandTotal || item.subTotal || (item.quantity * item.pricePerUnit);

          if (e.type === "out") {
            productPLMap[pId].revenue += lineRev;
            productPLMap[pId].cost += lineCost;
            productPLMap[pId].sold += item.quantity;
          }
        });
      } else if (e.productId) {
        const pId = e.productId;
        if (!productPLMap[pId]) {
          productPLMap[pId] = { revenue: 0, cost: 0, profit: 0, sold: 0, stock: 0 };
        }
        const prod = products.find(p => p && p.id === pId);
        const buyRate = prod?.buyPrice || e.pricePerUnit || 0;
        const lineCost = (e.quantity || 0) * buyRate;
        const lineRev = e.grandTotal || (e.quantity || 0) * (e.pricePerUnit || 0);

        if (e.type === "out") {
          productPLMap[pId].revenue += lineRev;
          productPLMap[pId].cost += lineCost;
          productPLMap[pId].sold += (e.quantity || 0);
        }
      }
    });

    Object.keys(productPLMap).forEach(pId => {
      productPLMap[pId].profit = productPLMap[pId].revenue - productPLMap[pId].cost;
    });

    const godownStatsMap: Record<string, { totalIn: number; totalOut: number; current: number }> = {};
    activeCompany.godowns.forEach(g => {
      godownStatsMap[g] = { totalIn: 0, totalOut: 0, current: 0 };
    });

    entries.forEach(e => {
      e.items?.forEach(i => {
        if (!godownStatsMap[i.godown]) {
          godownStatsMap[i.godown] = { totalIn: 0, totalOut: 0, current: 0 };
        }
        if (e.type === "in") godownStatsMap[i.godown].totalIn += i.quantity;
        else godownStatsMap[i.godown].totalOut += i.quantity;
      });
    });

    products.forEach(p => {
      activeCompany.godowns.forEach(g => {
        if (godownStatsMap[g]) {
          godownStatsMap[g].current += p.godownStocks?.[g] || 0;
        }
      });
    });

    const godownStats = Object.keys(godownStatsMap).map(g => ({
      godown: g as Godown,
      totalIn: godownStatsMap[g].totalIn,
      totalOut: godownStatsMap[g].totalOut,
      current: godownStatsMap[g].current,
      uniqueProducts: products.filter(p => (p.godownStocks?.[g] || 0) > 0).length
    }));

    return {
      revenue: totalRev,
      cost: totalCost,
      profit: totalRev - totalCost,
      godownStats,
      productPL: productPLMap
    };
  }, [entries, products, activeCompany]);






  function renderPage() {
    if (loading) {
      return (
        <div className="flex flex-col items-center justify-center py-24 text-muted-foreground gap-3">
          <RefreshCw size={24} className="animate-spin text-primary" />
          <span className="text-sm font-mono">Syncing database assets...</span>
        </div>
      );
    }

    if (!isFeaturePermitted(page)) {
      return (
        <div className="p-8 max-w-xl mx-auto my-12 bg-card border border-red-500/30 rounded-2xl shadow-xl text-center space-y-4 font-mono text-foreground">
          <div className="w-16 h-16 bg-red-500/10 text-red-500 rounded-full flex items-center justify-center mx-auto border border-red-500/30">
            <Lock size={32} />
          </div>
          <h2 className="text-lg font-bold">Feature Disabled / Access Restricted</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            The module <b>"{page}"</b> is restricted for employee account <b>{currentUser?.employeeName}</b> ({currentUser?.role}).
            To enable access, request an Administrator to check this responsibility feature box in <b>Master ➔ User Master</b>.
          </p>
          <button
            type="button"
            onClick={() => setPage("dashboard")}
            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-xs font-bold shadow hover:bg-primary/90 transition-all"
          >
            Return to Authorized Dashboard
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
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="billing" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "sales-quotation":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="quotation" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "sales-delivery":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="delivery_note" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "sales-transfer":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="stock_transfer" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "sales-credit":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="credit_note" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "closing-stock-entry":
          return <ClosingStockPage products={products} entries={entries} activeCompanyId={activeCompanyId} setPage={setPage} onRefresh={loadData} />;
        
        case "purchase":
        case "purchase-billing":
          return <PurchasePage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={purchasePaymentType} setPaymentType={setPurchasePaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="billing" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={purchaseViewMode} setViewMode={setPurchaseViewMode} />;
        case "purchase-order":
          return <PurchasePage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={purchasePaymentType} setPaymentType={setPurchasePaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="purchase_order" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={purchaseViewMode} setViewMode={setPurchaseViewMode} />;
        case "purchase-grn":
          return <PurchasePage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={purchasePaymentType} setPaymentType={setPurchasePaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="grn" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={purchaseViewMode} setViewMode={setPurchaseViewMode} />;
        case "purchase-debit":
          return <PurchasePage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={purchasePaymentType} setPaymentType={setPurchasePaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} transactionType="debit_note" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={purchaseViewMode} setViewMode={setPurchaseViewMode} />;
        case "purchase-spoilage":
          return <PurchaseSpoilagePage key={page} products={products} spoilages={spoilages} onAddSpoilage={handleAddSpoilage} onRefresh={loadData} activeCompanyId={activeCompanyId} viewMode={spoilageViewMode} setViewMode={setSpoilageViewMode} />;
        
        case "costing":
        case "costing-inward":
        case "costing-outward":
          return <CostingPage products={products} entries={entries} suppliers={suppliers} currentPage={page} setPage={setPage} onRefresh={loadData} />;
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
        case "ai": return <AIPage products={products} entries={entries} onRefresh={loadData} setPage={setPage} />;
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

  if (appState === "login") {
    return (
      <div className="w-full min-h-[100dvh] flex flex-col bg-[#FAF8F5] overflow-y-auto">
        <Toaster position="top-right" richColors />
        <LoginPage onLogin={(user) => {
          setCurrentUser(user);
          localStorage.setItem("active_user_session", JSON.stringify(user));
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
      <Toaster position="top-right" offset="72px" richColors />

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
          className="fixed inset-0 z-40 bg-black/45 lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Main Container */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Topbar Header */}
        <TopHeader
          page={page}
          setSidebarOpen={setSidebarOpen}
          salesPaymentType={salesPaymentType}
          setSalesPaymentType={setSalesPaymentType}
          purchasePaymentType={purchasePaymentType}
          setPurchasePaymentType={setPurchasePaymentType}
          activeCompanyId={activeCompanyId}
          handleSelectCompany={handleSelectCompany}
          setIsLoginModalOpen={setIsLoginModalOpen}
          currentUser={currentUser}
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          setAppState={setAppState}
        />
        {/* Content */}
        {activeCompanyId === "all" && (
          <div className="bg-amber-500/15 border-b border-amber-500/30 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-amber-800 dark:text-amber-300 font-mono text-xs font-semibold shadow-sm z-30 no-print">
            <div className="flex items-center gap-2 min-w-0">
              <Lock size={15} className="text-amber-600 dark:text-amber-400 flex-shrink-0 animate-pulse" aria-hidden="true" />
              <span>
                <strong>ALL COMPANIES VIEW (READ ONLY):</strong> Viewing combined enterprise data across all 4 branches. Creating new transactions, editing records, or billing is disabled in All Company mode.
              </span>
            </div>
            <div className="flex items-center flex-wrap gap-1.5 shrink-0">
              <span className="text-[10px] opacity-75 font-normal">Switch branch:</span>
              {PRECONFIGURED_COMPANIES.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleSelectCompany(c.id)}
                  className="px-2.5 py-1 min-h-[32px] bg-amber-500/20 hover:bg-amber-500/40 text-amber-900 dark:text-amber-200 border border-amber-500/40 rounded text-[11px] font-bold transition-colors cursor-pointer"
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
          className="flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain px-3 sm:px-4 md:px-6 pt-2.5 pb-24 lg:pb-6 bg-background/50 focus:outline-none"
        >
          {renderPage()}
        </main>
      </div>

      {/* Switch Employee Account Modal */}
      {isLoginModalOpen && (
        <div
          className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overscroll-contain"
          role="dialog"
          aria-modal="true"
          aria-label="Switch employee account"
        >
          <div className="relative w-full max-w-md">
            <button
              type="button"
              onClick={() => setIsLoginModalOpen(false)}
              className="absolute top-3 right-3 w-10 h-10 bg-card/90 border border-border rounded-full flex items-center justify-center text-foreground hover:bg-secondary transition-colors z-20 cursor-pointer"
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
            invoice={activeInvoice}
            products={products}
            activeCompanyId={activeCompanyId}
            onConvertQuotationToBill={(qtn) => {
              setPage("sales-billing");
              try {
                const qRef = qtn.invoiceNo || qtn.id?.slice(0, 6) || "";
                setSelectedPullQuotationId(qtn.id || qtn.invoiceNo || qRef);
                if (qtn.items && qtn.items.length > 0) setCartItems(qtn.items as any);
                if (qtn.partner) {
                  const matched = customers.find(c => c.name.toLowerCase().trim() === (qtn.partner || "").toLowerCase().trim());
                  if (matched) {
                    setSelectedCustomerId(matched.id);
                    setCustomerSearch(matched.name);
                  } else {
                    setSelectedCustomerId("");
                    setCustomerSearch(qtn.partner || "");
                  }
                }
                toast.success(`Loaded Quotation ${qtn.invoiceNo || qRef} into Sales Billing.`);
              } catch (err) {
                toast.success(`Navigated to Sales Billing for Quotation #${qtn.invoiceNo || qtn.id.slice(0, 6)}`);
              }
            }}
            onConvertDeliveryNoteToBill={(dNote) => {
              setPage("sales-billing");
              toast.success(`Navigated to Sales Billing for Delivery Note #${dNote.invoiceNo || dNote.id.slice(0, 6)}`);
            }}
            onConvertGrnToPurchaseBill={(grn) => {
              setPage("purchase-billing");
              toast.success(`Navigated to Purchase Billing for GRN #${grn.invoiceNo || grn.id.slice(0, 6)}`);
            }}
            onConvertPoToPurchaseBill={(po) => {
              setActiveEditRecord(po);
              setPage("purchase-billing");
              toast.success(`Navigated to Purchase Billing for PO #${po.invoiceNo || po.id.slice(0, 6)}`);
            }}
            onConvertPoToGrn={(po) => {
              setActiveEditRecord(po);
              setPage("purchase-grn");
              toast.success(`Navigated to Goods Receive Note (GRN) for PO #${po.invoiceNo || po.id.slice(0, 6)}`);
            }}
            onConvertLogisticsToPurchaseBill={(logInv) => {
              setActiveEditRecord({ ...logInv, subType: "billing" });
              setPage("purchase-billing");
              toast.success(`Loaded Logistics #${logInv.invoiceNo || logInv.id.slice(0, 6)} into Purchase Billing!`);
            }}
          />
        </Suspense>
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
