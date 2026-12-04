import { useState, useEffect, useMemo, useRef, Fragment } from "react";
import {
  Warehouse, Sparkles, ChevronRight, Bot, Menu, RefreshCw, Moon, Sun, X, CreditCard, DollarSign, Building, Keyboard, Lock, User, Calculator, Mic, FileText, Receipt, History, Zap, Compass, Database as DbIcon
} from "lucide-react";
import { Toaster, toast } from "sonner";
import type { Godown, Product, Customer, Supplier, InvoiceItem, StockEntry, Voucher, SpoilageRecord } from "./types";
import { isRemovedProduct } from "./utils/storageBootstrap";
import { getPackingMultiplier } from "./packingUtils";
import {
  PRECONFIGURED_COMPANIES, ALL_COMPANIES_OBJECT, getCompanyGodowns, getStockEntrySubTotal, getStockEntryGrandTotal, isFinancialEntry, CATEGORIES, formatDDMMYYYY, NAV_ITEMS
} from "./utils/appUtils";
import PageErrorBoundary from "./components/PageErrorBoundary";
import InvoiceModal from "./components/InvoiceModal";
import VoiceBillingAssistant from "./components/VoiceBillingAssistant";
import AIVoiceInvoiceModal from "./components/AIVoiceInvoiceModal";

import "./utils/storageBootstrap";
import MasterConsoleView from "./pages/MasterConsoleView";
import DashboardPage from "./pages/DashboardPage";
import InventoryPage from "./pages/InventoryPage";
import SalesPage from "./pages/SalesPage";
import PurchasePage from "./pages/PurchasePage";
import ClosingStockPage from "./pages/ClosingStockPage";
import AttendancePage from "./pages/AttendancePage";
import Sidebar from "./components/layout/Sidebar";
import TopHeader from "./components/layout/TopHeader";
import ShortcutsModal from "./components/layout/ShortcutsModal";
import SalarySheetPage from "./pages/SalarySheetPage";
import PurchaseSpoilagePage from "./pages/PurchaseSpoilagePage";
import ReportsPage from "./pages/ReportsPage";
import PLPage from "./pages/PLPage";
import GodownsPage from "./pages/GodownsPage";
import AIPage from "./pages/AIPage";
import IntroSplashScreen from "./pages/IntroSplashScreen";
import LoginPage from "./pages/LoginPage";
import CostingPage from "./pages/CostingPage";
import { CurrencyConvertPage } from "./pages/CurrencyPage";
import ExpiryPage from "./pages/ExpiryPage";
import OffersPage from "./pages/OffersPage";
import CreditRecoveryPage from "./pages/CreditRecoveryPage";
import VouchersPage from "./pages/VouchersPage";

export { isRemovedProduct } from "./utils/storageBootstrap";
export { getPackingMultiplier, getProductRecordedBuyPrice, formatPackedStock } from "./packingUtils";

export default function App() {
  const [activeCompanyId, setActiveCompanyId] = useState<string>(() => {
    return localStorage.getItem("active_company_id") || "fb_evening";
  });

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
  const [isVoiceInvoiceModalOpen, setIsVoiceInvoiceModalOpen] = useState(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);

  const [page, setPage] = useState("dashboard");
  const pageRef = useRef(page);
  pageRef.current = page;

  // Centralized viewMode states for Sales, Purchase, and Spoilage features
  const [salesViewMode, setSalesViewMode] = useState<"history" | "new">("new");
  const [purchaseViewMode, setPurchaseViewMode] = useState<"history" | "new">("new");
  const [spoilageViewMode, setSpoilageViewMode] = useState<"new" | "history">("new");
  const skipViewModeResetRef = useRef(false);

  useEffect(() => {
    if (activeCompanyId === "all") {
      setSalesViewMode("history");
      setPurchaseViewMode("history");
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
      setSpoilageViewMode("new");
    }
  }, [page]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(true);

  const [products, setProducts] = useState<Product[]>(() => {
    try {
      const activeCId = localStorage.getItem("active_company_id") || "fb_evening";
      const key = `company_${activeCId}_products`;
      const saved = localStorage.getItem(key) || localStorage.getItem("company_fb_evening_products") || localStorage.getItem("trading_app_products");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((p: any) => ({ ...p, stock: 0, godownStocks: {} }));
        }
      }
    } catch (e) {}
    return [];
  });
  const [entries, setEntries] = useState<StockEntry[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [spoilages, setSpoilages] = useState<SpoilageRecord[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(false);

  const [salesPaymentType, setSalesPaymentType] = useState<"cash" | "card" | "transfer" | "credit">("cash");
  const [purchasePaymentType, setPurchasePaymentType] = useState<"cash" | "card" | "transfer" | "credit">("cash");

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

  const globalVoiceHandlers = useRef<any>(null);

  // Global Auto-Focus on Page Navigation: Auto-focus the first visible input element whenever opening any feature in the side navigation bar
  useEffect(() => {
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
          el.focus();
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

    const t1 = setTimeout(focusFirstInput, 50);
    const t2 = setTimeout(focusFirstInput, 150);
    const t3 = setTimeout(focusFirstInput, 300);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [page]);

  // ⌨️ Global ESC Key Shortcut: Close active modals / drawers or navigate back to Dashboard
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (aiDrawerOpen) {
          setAiDrawerOpen(false);
          return;
        }
        if (isShortcutsModalOpen) {
          setIsShortcutsModalOpen(false);
          return;
        }
        if (isVoiceInvoiceModalOpen) {
          setIsVoiceInvoiceModalOpen(false);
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
    aiDrawerOpen,
    isShortcutsModalOpen,
    isVoiceInvoiceModalOpen,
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
      let serverProds: Product[] = [];
      let serverEntries: StockEntry[] = [];
      let serverVouchers: Voucher[] = [];
      let serverCust: Customer[] = [];
      let serverCustLoaded = false;
      let serverSupp: Supplier[] = [];
      let serverSpoil: SpoilageRecord[] = [];

      try {
        const [pRes, eRes, vRes, cRes, sRes, spRes] = await Promise.all([
          fetch("/api/products").catch(() => null),
          fetch("/api/entries").catch(() => null),
          fetch("/api/vouchers").catch(() => null),
          fetch("/api/customers").catch(() => null),
          fetch("/api/suppliers").catch(() => null),
          fetch("/api/spoilages").catch(() => null),
        ]);

        if (pRes && pRes.ok) { const raw = await pRes.json(); serverProds = Array.isArray(raw) ? raw.filter((p: any) => !isRemovedProduct(p)) : []; }
        if (eRes && eRes.ok) serverEntries = await eRes.json();
        if (vRes && vRes.ok) serverVouchers = await vRes.json();
        if (cRes && cRes.ok) { serverCust = await cRes.json(); serverCustLoaded = true; }
        if (sRes && sRes.ok) serverSupp = await sRes.json();
        if (spRes && spRes.ok) serverSpoil = await spRes.json();
      } catch (err) {
        console.warn("Backend server API fetch error, using local storage fallback", err);
      }

      const normalizeEntryGodowns = (e: StockEntry): StockEntry => {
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
        const companyIds = ["fb_evening", "fb_fihara", "annlee", "city_sales"];
        let allEntries: StockEntry[] = [];
        let allVouchers: Voucher[] = [];
        let allCustomers: Customer[] = [];
        let allSuppliers: Supplier[] = [];
        const prodMap = new Map<string, Product>();

        companyIds.forEach(cId => {
          // Products
          const keyP = `company_${cId}_products`;
          const sP = localStorage.getItem(keyP);
          let pList: Product[] = [];
          if (sP) {
            try { pList = JSON.parse(sP); } catch(e){}
          } else if (cId === "fb_evening") {
            const fb = localStorage.getItem("trading_app_products");
            if (fb) try { pList = JSON.parse(fb); } catch(e){}
          }

          pList.forEach(p => {
            if (!p || !p.name || isRemovedProduct(p)) return;
            if (!prodMap.has(p.id)) {
              prodMap.set(p.id, { ...p, godownStocks: { ...(p.godownStocks || {}) } });
            } else {
              const existing = prodMap.get(p.id)!;
              const mergedStocks: Record<string, number> = { ...(existing.godownStocks || {}) };
              if (p.godownStocks) {
                Object.entries(p.godownStocks).forEach(([gK, gV]) => {
                  mergedStocks[gK] = (mergedStocks[gK] || 0) + gV;
                });
              }
              const totalStock = Object.values(mergedStocks).reduce((s, v) => s + v, 0);
              prodMap.set(p.id, {
                ...existing,
                stock: totalStock > 0 ? totalStock : existing.stock + p.stock,
                godownStocks: mergedStocks
              });
            }
          });

          // Stock Entries
          const keyE = `company_${cId}_stock_entries`;
          const sE = localStorage.getItem(keyE);
          let eList: StockEntry[] = [];
          if (sE) {
            try { eList = JSON.parse(sE); } catch(e){}
          } else if (cId === "fb_evening") {
            const fb = localStorage.getItem("trading_app_stock_entries");
            if (fb) try { eList = JSON.parse(fb); } catch(e){}
          }
          const isMockGRN = (e: StockEntry) => {
            if (!e) return true;
            const inv = e.invoiceNo || "";
            const id = e.id || "";
            return inv.startsWith("GRN-2026-") || id.startsWith("e_user_") || ["e1", "e2", "e3", "e4"].includes(id);
          };

          allEntries.push(...eList.filter(e => !isMockGRN(e)));

          // Vouchers
          const keyV = `company_${cId}_vouchers`;
          const sV = localStorage.getItem(keyV);
          if (sV) {
            try { allVouchers.push(...JSON.parse(sV)); } catch(e){}
          }

          // Customers
          const keyC = `company_${cId}_customers`;
          const sC = localStorage.getItem(keyC);
          let cList: Customer[] = [];
          if (sC) {
            try { cList = JSON.parse(sC); } catch(e){}
          } else if (cId === "fb_evening") {
            const fb = localStorage.getItem("trading_app_customers");
            if (fb) try { cList = JSON.parse(fb); } catch(e){}
          }
          cList.forEach(c => {
            if (!allCustomers.some(x => x.id === c.id)) allCustomers.push(c);
          });

          // Suppliers
          const keySupp = `company_${cId}_suppliers`;
          const sSupp = localStorage.getItem(keySupp);
          let suppList: Supplier[] = [];
          if (sSupp) {
            try { suppList = JSON.parse(sSupp); } catch(e){}
          } else if (cId === "fb_evening") {
            const fb = localStorage.getItem("trading_app_suppliers");
            if (fb) try { suppList = JSON.parse(fb); } catch(e){}
          }
          suppList.forEach(s => {
            if (!allSuppliers.some(x => x.id === s.id)) allSuppliers.push(s);
          });
        });

        const normalizedAllProds = Array.from(prodMap.values())
          .filter(p => p && p.name)
          .map(p => normalizeProductGodowns(p));
        setProducts(normalizedAllProds);
        setEntries(allEntries);
        setVouchers(allVouchers);
        setCustomers(allCustomers);
        setSuppliers(allSuppliers);
        return;
      }

      const keyProd = `company_${activeCompanyId}_products`;
      const savedProd = localStorage.getItem(keyProd);
      let localProds: Product[] = savedProd ? JSON.parse(savedProd) : [];
      if (!savedProd && activeCompanyId === "fb_evening") {
        const fallbackProd = localStorage.getItem("trading_app_products");
        if (fallbackProd) localProds = JSON.parse(fallbackProd);
      }

      // Merge local products (holding user edits) and server products
      const prodMap = new Map<string, Product>();
      (localProds || [])
        .filter(p => p && p.name && !isRemovedProduct(p))
        .forEach(p => { if (p && p.id && !prodMap.has(p.id)) prodMap.set(p.id, p); });

      (serverProds || [])
        .filter(p => p && p.name && !isRemovedProduct(p))
        .forEach(p => {
          if (!p || !p.id) return;
          if (!prodMap.has(p.id)) {
            prodMap.set(p.id, p);
          } else {
            // Keep user edits from localProds, while backfilling any missing fields from server
            const local = prodMap.get(p.id)!;
            prodMap.set(p.id, {
              ...p,
              ...local
            });
          }
        });

      const finalProds = Array.from(prodMap.values()).map(p => normalizeProductGodowns(p));
      setProducts(finalProds);
      if (finalProds.length > 0) localStorage.setItem(keyProd, JSON.stringify(finalProds));

      const keyEntries = `company_${activeCompanyId}_stock_entries`;
      const savedEntries = localStorage.getItem(keyEntries);
      let localEntries: StockEntry[] = savedEntries ? JSON.parse(savedEntries) : [];

      const entryMap = new Map<string, StockEntry>();
      [...serverEntries, ...localEntries].forEach(e => {
        if (e && (e.id || e.invoiceNo)) {
          const key = e.id || e.invoiceNo;
          if (!entryMap.has(key)) {
            entryMap.set(key, normalizeEntryGodowns(e));
          } else {
            const existing = entryMap.get(key)!;
            const merged = {
              ...existing,
              ...e,
              deliveryStatus: e.deliveryStatus || existing.deliveryStatus,
              godownDeliveryStatus: { ...(existing.godownDeliveryStatus || {}), ...(e.godownDeliveryStatus || {}) },
              productDeliveryStatus: { ...(existing.productDeliveryStatus || {}), ...(e.productDeliveryStatus || {}) },
              items: (e.items && e.items.length > 0) ? e.items.map((it, idx) => {
                const exIt = existing.items?.[idx];
                return {
                  ...it,
                  deliveryStatus: it.deliveryStatus || exIt?.deliveryStatus || ""
                };
              }) : existing.items
            };
            entryMap.set(key, normalizeEntryGodowns(merged));
          }
        }
      });
      const finalEntries = Array.from(entryMap.values());
      setEntries(finalEntries);
      if (finalEntries.length > 0) localStorage.setItem(keyEntries, JSON.stringify(finalEntries));

      const keyVouchers = `company_${activeCompanyId}_vouchers`;
      const savedVouchers = localStorage.getItem(keyVouchers);
      let localVouchers: Voucher[] = savedVouchers ? JSON.parse(savedVouchers) : [];

      const voucherMap = new Map<string, Voucher>();
      [...serverVouchers, ...localVouchers].forEach(v => { if (v && v.id && !voucherMap.has(v.id)) voucherMap.set(v.id, v); });
      const finalVouchers = Array.from(voucherMap.values());
      setVouchers(finalVouchers);
      if (finalVouchers.length > 0) localStorage.setItem(keyVouchers, JSON.stringify(finalVouchers));

      const keyCust = `company_${activeCompanyId}_customers`;
      const savedCust = localStorage.getItem(keyCust);
      let localCust: Customer[] = savedCust ? JSON.parse(savedCust) : [];
      if (!savedCust && activeCompanyId === "fb_evening") {
        const fallbackCust = localStorage.getItem("trading_app_customers");
        if (fallbackCust) localCust = JSON.parse(fallbackCust);
      }

      const custMap = new Map<string, Customer>();
      [...serverCust, ...localCust].forEach(c => { if (c && c.id && !custMap.has(c.id)) custMap.set(c.id, c); });
      const finalCust = Array.from(custMap.values());
      setCustomers(finalCust);
      if (finalCust.length > 0) localStorage.setItem(keyCust, JSON.stringify(finalCust));

      // Customers created before server sync existed live only in this browser. Back-fill them so
      // the server (1-click email, automatic reminders) can see their email, phone and Viber ID.
      if (serverCustLoaded) {
        const serverIds = new Set(serverCust.map(c => c.id));
        const serverNames = new Set(serverCust.map(c => (c.name || "").trim().toLowerCase()));
        finalCust
          .filter(c => c && c.id && !serverIds.has(c.id) && !serverNames.has((c.name || "").trim().toLowerCase()))
          .forEach(c => { void pushCustomerToServer(c); });
      }

      const keySupp = `company_${activeCompanyId}_suppliers`;
      const savedSupp = localStorage.getItem(keySupp);
      let localSupp: Supplier[] = savedSupp ? JSON.parse(savedSupp) : [];
      if (!savedSupp && activeCompanyId === "fb_evening") {
        const fallbackSupp = localStorage.getItem("trading_app_suppliers");
        if (fallbackSupp) localSupp = JSON.parse(fallbackSupp);
      }

      const suppMap = new Map<string, Supplier>();
      [...serverSupp, ...localSupp].forEach(s => { if (s && s.id && !suppMap.has(s.id)) suppMap.set(s.id, s); });
      const finalSupp = Array.from(suppMap.values());
      setSuppliers(finalSupp);
      if (finalSupp.length > 0) localStorage.setItem(keySupp, JSON.stringify(finalSupp));

      // Ensure yesterday's closing stock (09/10/2026) is recorded in daily_closing_stocks
      try {
        const rawDaily = localStorage.getItem("daily_closing_stocks");
        let dailyList: any[] = rawDaily ? JSON.parse(rawDaily) : [];
        if (!Array.isArray(dailyList)) dailyList = [];
        const filtered = dailyList.filter(r => r && r.date !== "2026-10-09" && r.date !== "09/10/2026");
        filtered.push({
          date: "2026-10-09",
          companyId: "all",
          notes: "Closing Stock for 09/10/2026 (45kg Banana @ 22, 125kg Cabbage @ 15, 250kg Onion @ 22, 125kg Potato @ 18)",
          items: [
            { productId: "p_user_18", name: "BANANA", physicalClosing: 45, expectedClosing: 45, pricePerUnit: 22, unit: "kg", consumption: 0, consumptionVal: 0, variance: 0, category: "Vegetables" },
            { productId: "p_user_21", name: "CABBAGE", physicalClosing: 125, expectedClosing: 125, pricePerUnit: 15, unit: "kg", consumption: 0, consumptionVal: 0, variance: 0, category: "Vegetables" },
            { productId: "p_user_22", name: "POTATO", physicalClosing: 125, expectedClosing: 125, pricePerUnit: 18, unit: "kg", consumption: 0, consumptionVal: 0, variance: 0, category: "Vegetables" },
            { productId: "p_user_23", name: "ONION", physicalClosing: 250, expectedClosing: 250, pricePerUnit: 22, unit: "kg", consumption: 0, consumptionVal: 0, variance: 0, category: "Vegetables" }
          ]
        });
        localStorage.setItem("daily_closing_stocks", JSON.stringify(filtered));
      } catch(err) {}
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [activeCompanyId]);

  const handleDeleteEntry = async (id: string): Promise<boolean> => {
    try {
      const response = await fetch(`/api/entries/${encodeURIComponent(id)}`, {
        method: "DELETE"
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
        } else {
          toast.info("⚡ [F12] Toggle Cash/Credit (Open Sales or Purchase feature page to use)");
        }
        return;
      }

      if (e.altKey && e.shiftKey) {
        const k = keyLower;
        if (k === "t") { e.preventDefault(); setPage("sales-transfer"); toast.info("⚡ [Alt + Shift + T] Stock Transfer Console"); return; }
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

      // Ctrl + V or Alt + I -> Switch to History View across all Sales and Purchase features
      if (((e.ctrlKey || e.metaKey) && !e.altKey && isV) || (e.altKey && !e.ctrlKey && isI && (isSales || isPurchase))) {
        try { (e as any).stopImmediatePropagation(); } catch (err) {}
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("open-history"));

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

      // Alt + K or (Ctrl + K while in History) -> Open New Entry / Bill Console across all Sales and Purchase features
      if (((e.altKey && !e.ctrlKey) || ((e.ctrlKey || e.metaKey) && (salesViewMode === "history" || purchaseViewMode === "history" || spoilageViewMode === "history"))) && isK) {
        try { (e as any).stopImmediatePropagation(); } catch (err) {}
        e.preventDefault();
        if (activeCompanyId === "all") {
          toast.warning("🔒 All Companies view is READ-ONLY. Please switch to a specific company branch to create or edit records.");
          return;
        }
        window.dispatchEvent(new CustomEvent("open-new-entry"));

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
        if (k === "z") { e.preventDefault(); setPage("ai"); toast.info("⚡ [Alt + Z] AI Operations Insights"); return; }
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
  }, [page, salesViewMode, purchaseViewMode, spoilageViewMode, salesPaymentType, purchasePaymentType, isShortcutsModalOpen, isInvoiceOpen, isLoginModalOpen, activeCompanyId]);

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
        let list: Product[] = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(list)) list = [];
        list = [newProduct, ...list.filter(p => p && p.id !== newProduct.id)];
        localStorage.setItem(k, JSON.stringify(list));
      } catch (e) {}
    });

    try {
      await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newProduct)
      });
    } catch (e) {}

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

    // 1. Persist across all company and global localStorage keys so refresh never loses the edit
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
        let list: Product[] = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(list)) list = [];
        const idx = list.findIndex(p => p && (p.id === targetId || (existingProd && p.id === existingProd.id) || (p.name && mergedProduct.name && p.name.toLowerCase().trim() === mergedProduct.name.toLowerCase().trim())));
        if (idx !== -1) {
          list[idx] = { ...list[idx], ...mergedProduct };
        } else {
          list.push(mergedProduct);
        }
        localStorage.setItem(k, JSON.stringify(list));
      } catch (e) {}
    });

    // 2. Persist to server backend API permanently so server data.json retains the edit
    try {
      await fetch(`/api/products/${encodeURIComponent(targetId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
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

    // 1. Call server API to delete from data.json permanently
    try {
      await fetch(`/api/products/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (targetProduct?.name) {
        await fetch(`/api/products/${encodeURIComponent(targetProduct.name)}`, { method: "DELETE" });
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
  const pushCustomerToServer = async (cust: Customer) => {
    const init = { headers: { "Content-Type": "application/json" }, body: JSON.stringify(cust) };
    try {
      let res = await fetch(`/api/customers/${encodeURIComponent(cust.id)}`, { method: "PUT", ...init });
      if (!res.ok) res = await fetch("/api/customers", { method: "POST", ...init });
      if (!res.ok) console.warn("Customer was not saved to the server:", res.status);
    } catch (err) {
      console.warn("Customer server sync failed (kept locally):", err);
    }
  };

  const handleAddCustomer = async (cust: Omit<Customer, "id">) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Adding customers is not allowed in All Companies combined view. Switch to a specific company branch.");
      return null;
    }

    // Mandatory Fields Validation
    if (!cust.name || !cust.name.trim()) {
      toast.error("Please enter Customer Name (Mandatory)!");
      return null;
    }
    if (!cust.email || !cust.email.trim() || cust.email === "N/A") {
      toast.error("Please enter Customer Email Address (Mandatory)!");
      return null;
    }
    if (!cust.phone || !cust.phone.trim() || cust.phone === "N/A") {
      toast.error("Please enter Customer Phone Number (Mandatory)!");
      return null;
    }
    if (!cust.gstNo || !cust.gstNo.trim() || cust.gstNo === "N/A") {
      toast.error("Please enter Customer GST Number (Mandatory)!");
      return null;
    }

    // Uniqueness Checks
    const normName = cust.name.trim().toLowerCase();
    const normEmail = cust.email.trim().toLowerCase();
    const normPhone = cust.phone.trim().toLowerCase();
    const normGst = cust.gstNo.trim().toLowerCase();

    if (customers.some(c => c.name && c.name.trim().toLowerCase() === normName)) {
      toast.error(`❌ Duplicate Entry: Customer with Name "${cust.name}" already exists!`);
      return null;
    }
    if (customers.some(c => c.email && c.email.trim().toLowerCase() === normEmail && c.email !== "N/A")) {
      toast.error(`❌ Duplicate Entry: Customer with Email "${cust.email}" already exists!`);
      return null;
    }
    if (customers.some(c => c.phone && c.phone.trim().toLowerCase() === normPhone && c.phone !== "N/A")) {
      toast.error(`❌ Duplicate Entry: Customer with Phone Number "${cust.phone}" already exists!`);
      return null;
    }
    if (customers.some(c => c.gstNo && c.gstNo.trim().toLowerCase() === normGst && c.gstNo !== "N/A")) {
      toast.error(`❌ Duplicate Entry: Customer with GST Number "${cust.gstNo}" already exists!`);
      return null;
    }

    const newCust: Customer = {
      ...cust,
      id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    };
    const updated = [newCust, ...customers];
    setCustomers(updated);
    localStorage.setItem(`company_${activeCompanyId}_customers`, JSON.stringify(updated));
    void pushCustomerToServer(newCust);
    toast.success(`Added Customer "${cust.name}"!`);
    return newCust;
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

    if (!merged.name || !merged.name.trim()) {
      toast.error("Please enter Customer Name (Mandatory)!");
      return false;
    }
    if (!merged.email || !merged.email.trim() || merged.email === "N/A") {
      toast.error("Please enter Customer Email Address (Mandatory)!");
      return false;
    }
    if (!merged.phone || !merged.phone.trim() || merged.phone === "N/A") {
      toast.error("Please enter Customer Phone Number (Mandatory)!");
      return false;
    }
    if (!merged.gstNo || !merged.gstNo.trim() || merged.gstNo === "N/A") {
      toast.error("Please enter Customer GST Number (Mandatory)!");
      return false;
    }

    const otherCustomers = customers.filter(c => c.id !== targetId);
    const normName = merged.name.trim().toLowerCase();
    const normEmail = merged.email.trim().toLowerCase();
    const normPhone = merged.phone.trim().toLowerCase();
    const normGst = merged.gstNo.trim().toLowerCase();

    if (otherCustomers.some(c => c.name && c.name.trim().toLowerCase() === normName)) {
      toast.error(`❌ Duplicate Entry: Another customer with Name "${merged.name}" already exists!`);
      return false;
    }
    if (otherCustomers.some(c => c.email && c.email.trim().toLowerCase() === normEmail && c.email !== "N/A")) {
      toast.error(`❌ Duplicate Entry: Another customer with Email "${merged.email}" already exists!`);
      return false;
    }
    if (otherCustomers.some(c => c.phone && c.phone.trim().toLowerCase() === normPhone && c.phone !== "N/A")) {
      toast.error(`❌ Duplicate Entry: Another customer with Phone Number "${merged.phone}" already exists!`);
      return false;
    }
    if (otherCustomers.some(c => c.gstNo && c.gstNo.trim().toLowerCase() === normGst && c.gstNo !== "N/A")) {
      toast.error(`❌ Duplicate Entry: Another customer with GST Number "${merged.gstNo}" already exists!`);
      return false;
    }

    const updated = customers.map(c => c.id === targetId ? { ...c, ...patchData, id: targetId } : c);
    setCustomers(updated);
    localStorage.setItem(`company_${activeCompanyId}_customers`, JSON.stringify(updated));
    const savedCustomer = updated.find(c => c.id === targetId);
    if (savedCustomer) void pushCustomerToServer(savedCustomer);
    toast.success(`Updated Customer "${merged.name || 'Account'}"`);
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
    fetch(`/api/customers/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
    toast.success("Customer removed.");
    return true;
  };

  const handleAddSupplier = async (supp: Omit<Supplier, "id">) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Adding suppliers is not allowed in All Companies combined view. Switch to a specific company branch.");
      return null;
    }

    // Mandatory Fields Validation
    if (!supp.name || !supp.name.trim()) {
      toast.error("Please enter Supplier Name (Mandatory)!");
      return null;
    }
    if (!supp.email || !supp.email.trim() || supp.email === "N/A") {
      toast.error("Please enter Supplier Email Address (Mandatory)!");
      return null;
    }
    if (!supp.phone || !supp.phone.trim() || supp.phone === "N/A") {
      toast.error("Please enter Supplier Phone Number (Mandatory)!");
      return null;
    }
    if (!supp.gstNo || !supp.gstNo.trim() || supp.gstNo === "N/A") {
      toast.error("Please enter Supplier GST Number (Mandatory)!");
      return null;
    }

    // Uniqueness Checks
    const normName = supp.name.trim().toLowerCase();
    const normEmail = supp.email.trim().toLowerCase();
    const normPhone = supp.phone.trim().toLowerCase();
    const normGst = supp.gstNo.trim().toLowerCase();

    if (suppliers.some(s => s.name && s.name.trim().toLowerCase() === normName)) {
      toast.error(`❌ Duplicate Entry: Supplier with Name "${supp.name}" already exists!`);
      return null;
    }
    if (suppliers.some(s => s.email && s.email.trim().toLowerCase() === normEmail && s.email !== "N/A")) {
      toast.error(`❌ Duplicate Entry: Supplier with Email "${supp.email}" already exists!`);
      return null;
    }
    if (suppliers.some(s => s.phone && s.phone.trim().toLowerCase() === normPhone && s.phone !== "N/A")) {
      toast.error(`❌ Duplicate Entry: Supplier with Phone Number "${supp.phone}" already exists!`);
      return null;
    }
    if (suppliers.some(s => s.gstNo && s.gstNo.trim().toLowerCase() === normGst && s.gstNo !== "N/A")) {
      toast.error(`❌ Duplicate Entry: Supplier with GST Number "${supp.gstNo}" already exists!`);
      return null;
    }

    const newSupp: Supplier = {
      ...supp,
      id: `supp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    };
    const updated = [newSupp, ...suppliers];
    setSuppliers(updated);
    localStorage.setItem(`company_${activeCompanyId}_suppliers`, JSON.stringify(updated));
    toast.success(`Added Supplier "${supp.name}"!`);
    return newSupp;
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

    if (!merged.name || !merged.name.trim()) {
      toast.error("Please enter Supplier Name (Mandatory)!");
      return false;
    }
    if (!merged.email || !merged.email.trim() || merged.email === "N/A") {
      toast.error("Please enter Supplier Email Address (Mandatory)!");
      return false;
    }
    if (!merged.phone || !merged.phone.trim() || merged.phone === "N/A") {
      toast.error("Please enter Supplier Phone Number (Mandatory)!");
      return false;
    }
    if (!merged.gstNo || !merged.gstNo.trim() || merged.gstNo === "N/A") {
      toast.error("Please enter Supplier GST Number (Mandatory)!");
      return false;
    }

    const otherSuppliers = suppliers.filter(s => s.id !== targetId);
    const normName = merged.name.trim().toLowerCase();
    const normEmail = merged.email.trim().toLowerCase();
    const normPhone = merged.phone.trim().toLowerCase();
    const normGst = merged.gstNo.trim().toLowerCase();

    if (otherSuppliers.some(s => s.name && s.name.trim().toLowerCase() === normName)) {
      toast.error(`❌ Duplicate Entry: Another supplier with Name "${merged.name}" already exists!`);
      return false;
    }
    if (otherSuppliers.some(s => s.email && s.email.trim().toLowerCase() === normEmail && s.email !== "N/A")) {
      toast.error(`❌ Duplicate Entry: Another supplier with Email "${merged.email}" already exists!`);
      return false;
    }
    if (otherSuppliers.some(s => s.phone && s.phone.trim().toLowerCase() === normPhone && s.phone !== "N/A")) {
      toast.error(`❌ Duplicate Entry: Another supplier with Phone Number "${merged.phone}" already exists!`);
      return false;
    }
    if (otherSuppliers.some(s => s.gstNo && s.gstNo.trim().toLowerCase() === normGst && s.gstNo !== "N/A")) {
      toast.error(`❌ Duplicate Entry: Another supplier with GST Number "${merged.gstNo}" already exists!`);
      return false;
    }

    const updated = suppliers.map(s => s.id === targetId ? { ...s, ...patchData, id: targetId } : s);
    setSuppliers(updated);
    localStorage.setItem(`company_${activeCompanyId}_suppliers`, JSON.stringify(updated));
    toast.success(`Updated Supplier "${merged.name || 'Account'}"`);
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
    toast.success("Supplier removed.");
    return true;
  };

  const handleAddEntry = async (ePayload: any) => {
    if (activeCompanyId === "all") {
      toast.error("🔒 Read-Only Mode: Billing and creating transactions are disabled in All Companies combined view. Please switch to a specific company branch.");
      return null;
    }
    const invNo = ePayload.invoiceNo || (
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
      if (newEntry.subType === "quotation" || newEntry.subType === "purchase_order") return false;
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

    // Also persist new entries to server database API asynchronously so backend data stays in sync
    try {
      for (const ent of newEntriesList) {
        fetch("/api/entries", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(ent)
        }).catch(() => {});
      }
      for (const e of existingEntries) {
        if (e && e.isBilled && e.billedInvoiceNo === newEntry.invoiceNo) {
          fetch(`/api/entries/${encodeURIComponent(e.id)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ isBilled: true, billedInvoiceNo: newEntry.invoiceNo })
          }).catch(() => {});
        }
      }
    } catch (e) {}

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
    }

    const updatedSpoilages = [newRecord, ...spoilages];
    setSpoilages(updatedSpoilages);
    localStorage.setItem(`company_${activeCompanyId}_spoilage`, JSON.stringify(updatedSpoilages));
    toast.success(`Cargo Spoilage record #${newRecord.spoilageNo} created & stock deducted!`);
    return newRecord;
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

    fetch("/api/clear-history", { method: "POST" }).catch(() => {});
    toast.info("All transaction history and vouchers cleared successfully.");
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

    // Stock updates per item
    const prodClone = [...products];
    const isSales = sourceEntry.type === "out";
    const isPurchase = sourceEntry.type === "in";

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
    const syncPayload = {
      deliveryStatus: nextOverallStatus,
      godownDeliveryStatus: nextGodownStatuses,
      productDeliveryStatus: nextProductStatuses,
      items: nextItems,
    };
    fetch(`/api/entries/${encodeURIComponent(targetEntry.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(syncPayload),
    }).catch(err => console.warn("Failed to sync entry status to server:", err));

    if (targetEntry.invoiceNo && targetEntry.invoiceNo !== targetEntry.id) {
      fetch(`/api/entries/${encodeURIComponent(targetEntry.invoiceNo)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(syncPayload),
      }).catch(() => {});
    }

    // Sync products stock to server database
    rawItemsList.forEach(item => {
      const p = prodClone.find(x => x.id === item.productId);
      if (p) {
        fetch(`/api/products/${encodeURIComponent(p.id)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(p),
        }).catch(() => {});
      }
    });

    if (targetItemIndex !== undefined && rawItemsList[targetItemIndex]) {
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

  const handleEditEntryFromHistory = (entry: StockEntry) => {
    setActiveEditRecord(entry);
    if (entry.type === "out") setPage("sales-billing");
    else setPage("purchase-billing");
    toast.info(`Re-opened record #${entry.invoiceNo} for editing.`);
  };

  const handleApplyClearancePromo = (prod: Product, godown: Godown, rate: number, qty: number) => {
    setPage("sales-billing");
    toast.success(`Clearance deal applied for ${prod.name} at ₹${rate}`);
  };

  const handleEnterVoiceBilling = (data: any) => {
    setIsVoiceInvoiceModalOpen(false);
    if (data.type === "in") setPage("purchase-billing");
    else setPage("sales-billing");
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
            activeCompanyId={activeCompanyId}
            page={page}
            products={products}
            customers={customers}
            suppliers={suppliers}
            onAddProduct={handleAddProduct}
            onAddCustomer={handleAddCustomer}
            onAddSupplier={handleAddSupplier}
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
        case "dashboard": return <DashboardPage products={products} entries={entries} analytics={analytics} onRefresh={loadData} activeCompanyId={activeCompanyId} onSelectCompany={handleSelectCompany} />;
        case "inventory": return <InventoryPage products={products} entries={entries} onAddProduct={handleAddProduct} activeCompanyId={activeCompanyId} setPage={setPage} />;
        case "godowns":
        case "godown-hub":
        case "inventory-godowns":
          return <GodownsPage products={products} analytics={analytics} activeCompanyId={activeCompanyId} />;
        case "sales":
        case "sales-billing":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} voiceHandlersRef={globalVoiceHandlers} transactionType="billing" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "sales-quotation":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} voiceHandlersRef={globalVoiceHandlers} transactionType="quotation" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "sales-delivery":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} voiceHandlersRef={globalVoiceHandlers} transactionType="delivery_note" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "sales-transfer":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} voiceHandlersRef={globalVoiceHandlers} transactionType="stock_transfer" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "sales-credit":
          return <SalesPage key={page} products={products} customers={customers} suppliers={suppliers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddCustomer={handleAddCustomer} isInvoiceOpen={isInvoiceOpen} paymentType={salesPaymentType} setPaymentType={setSalesPaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} voiceHandlersRef={globalVoiceHandlers} transactionType="credit_note" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={salesViewMode} setViewMode={setSalesViewMode} />;
        case "closing-stock-entry":
          return <ClosingStockPage products={products} entries={entries} activeCompanyId={activeCompanyId} setPage={setPage} onRefresh={loadData} />;
        
        case "purchase":
        case "purchase-billing":
          return <PurchasePage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={purchasePaymentType} setPaymentType={setPurchasePaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} voiceHandlersRef={globalVoiceHandlers} transactionType="billing" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={purchaseViewMode} setViewMode={setPurchaseViewMode} />;
        case "purchase-order":
          return <PurchasePage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={purchasePaymentType} setPaymentType={setPurchasePaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} voiceHandlersRef={globalVoiceHandlers} transactionType="purchase_order" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={purchaseViewMode} setViewMode={setPurchaseViewMode} />;
        case "purchase-grn":
          return <PurchasePage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={purchasePaymentType} setPaymentType={setPurchasePaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} voiceHandlersRef={globalVoiceHandlers} transactionType="grn" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={purchaseViewMode} setViewMode={setPurchaseViewMode} />;
        case "purchase-debit":
          return <PurchasePage key={page} products={products} suppliers={suppliers} customers={customers} entries={entries} activeCompanyId={activeCompanyId} onAddEntry={handleAddEntry} onDeleteEntry={handleDeleteEntry} onAddSupplier={handleAddSupplier} isInvoiceOpen={isInvoiceOpen} paymentType={purchasePaymentType} setPaymentType={setPurchasePaymentType} setPage={setPage} darkMode={darkMode} setDarkMode={setDarkMode} voiceHandlersRef={globalVoiceHandlers} transactionType="debit_note" onViewInvoice={(inv) => { setActiveInvoice(inv); setIsInvoiceOpen(true); }} activeEditRecord={activeEditRecord} setActiveEditRecord={setActiveEditRecord} onUpdateDeliveryStatus={handleUpdateDeliveryStatus} viewMode={purchaseViewMode} setViewMode={setPurchaseViewMode} />;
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
        default: return <DashboardPage products={products} entries={entries} analytics={analytics} onRefresh={loadData} activeCompanyId={activeCompanyId} onSelectCompany={handleSelectCompany} />;
      }
    };
    return (
      <PageErrorBoundary key={page} pageName={page} onReset={() => setPage("dashboard")}>
        {getPageComponent()}
      </PageErrorBoundary>
    );
  }

  if (appState === "intro") {
    return (
      <div className="w-full min-h-screen flex flex-col bg-[#01140e] overflow-y-auto text-white" style={{ fontFamily: "'Inter', sans-serif" }}>
        <Toaster position="top-right" richColors />
        <IntroSplashScreen onFinish={() => setAppState("login")} />
      </div>
    );
  }

  if (appState === "login") {
    return (
      <div className="w-full min-h-screen flex flex-col bg-[#010906] overflow-y-auto text-white" style={{ fontFamily: "'Inter', sans-serif" }}>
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
    <div className="flex h-screen bg-background overflow-hidden text-foreground select-none" style={{ fontFamily: "'Inter', sans-serif" }}>
      <Toaster position="top-right" richColors />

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
      />
      {/* Overlay */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-black/30 lg:hidden no-print" onClick={() => setSidebarOpen(false)} />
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
          setIsVoiceInvoiceModalOpen={setIsVoiceInvoiceModalOpen}
          setIsLoginModalOpen={setIsLoginModalOpen}
          currentUser={currentUser}
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          setAppState={setAppState}
        />
        {/* Content */}
        {activeCompanyId === "all" && (
          <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 flex flex-wrap items-center justify-between text-amber-800 dark:text-amber-300 font-mono text-xs font-semibold shadow-sm z-30 no-print">
            <div className="flex items-center gap-2">
              <Lock size={15} className="text-amber-600 dark:text-amber-400 flex-shrink-0 animate-pulse" />
              <span>
                <strong>ALL COMPANIES VIEW (READ ONLY):</strong> Viewing combined enterprise data across all 4 branches. Creating new transactions, editing records, or billing is disabled in All Company mode.
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 mt-1 sm:mt-0">
              <span className="text-[10px] opacity-75 font-normal">Switch branch:</span>
              {PRECONFIGURED_COMPANIES.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleSelectCompany(c.id)}
                  className="px-2 py-0.5 bg-amber-500/20 hover:bg-amber-500/40 text-amber-900 dark:text-amber-200 border border-amber-500/40 rounded text-[10px] font-bold transition-all cursor-pointer"
                >
                  {c.code}
                </button>
              ))}
            </div>
          </div>
        )}
        <main className="flex-1 overflow-y-auto px-4 md:px-6 pt-2.5 pb-6 bg-background/50">
          {renderPage()}
        </main>
      </div>

      {/* Floating AI Voice Assistant Drawer */}
      {page !== "sales" && page !== "purchase" && (
        <>
          <div className={`fixed inset-y-0 right-0 z-[100] w-80 bg-background/95 border-l border-border shadow-2xl backdrop-blur-md transform transition-transform duration-300 ${aiDrawerOpen ? "translate-x-0" : "translate-x-full"} no-print`}>
            <div className="h-full flex flex-col p-4 relative">
              <button
                onClick={() => setAiDrawerOpen(false)}
                className="absolute top-4 right-4 p-1.5 hover:bg-secondary rounded text-muted-foreground hover:text-foreground transition-colors z-[110]"
              >
                <X size={16} />
              </button>
              
              <div className="flex-1 overflow-y-auto mt-6">
                <VoiceBillingAssistant
                  type={globalVoiceHandlers.current?.type || "out"}
                  products={products}
                  partners={globalVoiceHandlers.current?.partners || customers}
                  customers={customers}
                  suppliers={suppliers}
                  cartItems={globalVoiceHandlers.current?.cartItems || []}
                  setCartItems={globalVoiceHandlers.current?.setCartItems || (() => {})}
                  setProductId={globalVoiceHandlers.current?.setProductId || (() => {})}
                  setProductSearch={globalVoiceHandlers.current?.setProductSearch || (() => {})}
                  setGodown={globalVoiceHandlers.current?.setGodown || (() => {})}
                  setQuantity={globalVoiceHandlers.current?.setQuantity || (() => {})}
                  setRate={globalVoiceHandlers.current?.setRate || (() => {})}
                  setSelectedPartnerId={globalVoiceHandlers.current?.setSelectedPartnerId || (() => {})}
                  setPartnerSearch={globalVoiceHandlers.current?.setPartnerSearch || (() => {})}
                  setNote={globalVoiceHandlers.current?.setNote || (() => {})}
                  setPaymentType={globalVoiceHandlers.current?.setPaymentType || (() => {})}
                  handleAddItem={globalVoiceHandlers.current?.handleAddItem || (() => {})}
                  handleGenerateBill={globalVoiceHandlers.current?.handleGenerateBill || (() => {})}
                  setPage={setPage}
                  darkMode={darkMode}
                  setDarkMode={setDarkMode}
                  onRegisterPartner={globalVoiceHandlers.current?.onRegisterPartner}
                  isCartActive={!!globalVoiceHandlers.current}
                  onAddEntry={handleAddEntry}
                  onRefresh={loadData}
                />
              </div>
            </div>
          </div>

          {/* Floating Toggle Button */}
          <button
            onClick={() => setAiDrawerOpen(prev => !prev)}
            className="fixed bottom-6 right-6 z-[90] w-14 h-14 bg-primary text-primary-foreground rounded-full flex items-center justify-center shadow-lg hover:scale-105 transition-all duration-200 group no-print"
            title="Toggle AI Voice Coordinator (Ctrl + Space)"
          >
            <Bot size={24} className="group-hover:animate-pulse" />
            <span className="absolute -top-1 -right-1 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
            </span>
          </button>

          {aiDrawerOpen && (
            <div 
              onClick={() => setAiDrawerOpen(false)}
              className="fixed inset-0 z-[80] bg-black/20 backdrop-blur-sm lg:hidden no-print"
            />
          )}
        </>
      )}

      {/* Switch Employee Account Modal */}
      {isLoginModalOpen && (
        <div className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="relative w-full max-w-md">
            <button
              onClick={() => setIsLoginModalOpen(false)}
              className="absolute top-4 right-4 w-8 h-8 bg-card/80 border border-border rounded-full flex items-center justify-center text-foreground hover:bg-secondary transition-all z-20"
              title="Close Modal"
            >
              <X size={16} />
            </button>
            <LoginPage onLogin={(user) => {
              setCurrentUser(user);
              localStorage.setItem("active_user_session", JSON.stringify(user));
              setIsLoginModalOpen(false);
              setAppState("main");
            }} />
          </div>
        </div>
      )}

      {/* Printable Invoice Modal */}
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
      />

      {/* Keyboard Shortcuts Cheat Sheet Modal */}
      <ShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={() => setIsShortcutsModalOpen(false)}
        setPage={setPage}
      />

      {/* Interactive AI Voice Invoice Dictation Modal */}
      <AIVoiceInvoiceModal
        isOpen={isVoiceInvoiceModalOpen}
        onClose={() => setIsVoiceInvoiceModalOpen(false)}
        products={products}
        customers={customers}
        suppliers={suppliers}
        onEnterBilling={handleEnterVoiceBilling}
      />
    </div>
  );
}
