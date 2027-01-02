import React, { useState, useEffect, useMemo, useRef, Fragment } from "react";
import PaymentStamp from "../components/PaymentStamp";
import DeliveryItemsTable, { deliveryRowTint } from "../components/DeliveryItemsTable";
import DeliveryPhotoViewerModal from "../components/DeliveryPhotoViewerModal";
import { getEntryDeliveryPhotos, type EntryPhotoAttachment } from "../utils/deliveryPhotoUtils";
import { Camera, Package, SlidersHorizontal, Search, Plus, CheckCheck, Truck, RefreshCw, Printer, X, Trash2, Keyboard, Lock, User, Edit, Filter, CircleCheck, Receipt, History, PackageCheck, Activity, CreditCard, FileCheck } from "lucide-react";
import { toast } from "sonner";
import type { Godown, Category, Product, Customer, Supplier, InvoiceItem, StockEntry, Voucher, Analytics, ProductSuggestionItem } from "../types";
import { getPackingMultiplier, getProductRecordedBuyPrice, formatPackedStock, formatStockQty } from "../packingUtils";
import {
  getCompanyGodowns, getStockEntryGrandTotal, ALL_GODOWNS, getBestGodownForProduct, fmt, fmtAmount, getAvailableMasterUnits, getAvailableMasterCategories, getProductAllPackingTypes, expandProductsToPackingSuggestions, getAvailablePackingTypesForUnit, formatDDMMYYYY, formatDocumentReference
} from "../utils/appUtils";
import {
  DDMMYYYYDateInput, Badge
} from "../components/SharedWidgets";
import AddPartnerModal from "../components/AddPartnerModal";
import AIPdfInvoiceModal from "../components/AIPdfInvoiceModal";
import FloatingVoiceBillingWidget from "../components/FloatingVoiceBillingWidget";
import { clearDraft, useDraftRestoredNotice, useDraftState } from "../utils/useDraftState";
import {
  formatTopLineTotalDisplay,
  getDefaultCreditDueDateIso,
  getLocalTodayIso,
  hasUnpostedPurchaseDraft,
} from "../utils/billingFormStateUtils";
import { getFirstCreatedLedgerName, getPreferredConnectedLedgerName } from "../utils/masterLedgers";
import {
  collectUsedGrnRefsFromBills,
  filterAvailableGrnsForBilling,
  filterAvailablePosForPurchase,
  isGrnAlreadyUsed,
  normalizeSupplierNameKey,
} from "../utils/purchaseGrnUtils";
import { Select } from "../components/SearchableSelect";
import {
  deriveUnitRateFromSubTotal,
  formatEditableRateValue,
  parseEditableAmountInput,
  recalculateLineFromGrandTotal,
  reconcileCartToTargetGrandTotal,
} from "../utils/billingTotalEditUtils";
import {
  HISTORY_RANGE_OPTIONS,
  filterHistoryByRange,
  formatHistoryTime,
  sortHistoryNewestFirst,
  type HistoryRangeFilter,
} from "../utils/historySortUtils";

// ─── Purchase Billing Dashboard (Split Screen & Popup Details Flow) ────────────

function PurchasePage({ products = [], suppliers = [], customers = [], entries = [], users, activeCompanyId = "fb_evening", onAddEntry, onUpdateEntry, onDeleteEntry, onAddSupplier, isInvoiceOpen, paymentType, setPaymentType, setPage, darkMode, setDarkMode, transactionType = "billing", activeEditRecord, setActiveEditRecord, onViewInvoice, onUpdateDeliveryStatus, onUpdateDeliveryPhoto, viewMode: controlledViewMode, setViewMode: setControlledViewMode }: {
  activeCompanyId?: string;
  users?: { id: string; employeeName?: string; username: string; role: string }[];
  onUpdateEntry?: (id: string, updates: Partial<StockEntry> & Record<string, any>) => Promise<StockEntry | null>;
  onDeleteEntry?: (id: string) => Promise<boolean>;
  onUpdateDeliveryStatus?: (id: string, status: "delivered" | "not_delivered" | "", targetGodown?: string, targetProductId?: string, targetItemIndex?: number) => void;
  onUpdateDeliveryPhoto?: (id: string, itemIndex: number, url: string) => void;
  onViewInvoice?: (invoice: StockEntry) => void;
  products?: Product[];
  suppliers?: Supplier[];
  customers?: Customer[];
  entries?: StockEntry[];
  onAddEntry: (e: Omit<StockEntry, "id" | "invoiceNo" | "productId" | "godown" | "quantity" | "pricePerUnit"> & { productId?: string; godown?: Godown; quantity?: number; pricePerUnit?: number; items: InvoiceItem[]; subType?: string }) => Promise<StockEntry | null>;
  onAddSupplier: (s: Omit<Supplier, "id">) => Promise<Supplier | null>;
  isInvoiceOpen: boolean;
  paymentType: "cash" | "card" | "transfer" | "credit";
  setPaymentType: (t: "cash" | "card" | "transfer" | "credit") => void;
  setPage?: (page: string) => void;
  darkMode?: boolean;
  setDarkMode?: (dark: boolean) => void;
  transactionType?: "purchase_order" | "grn" | "billing" | "debit_note";
  activeEditRecord?: any;
  setActiveEditRecord?: (rec: any) => void;
  viewMode?: "history" | "new";
  setViewMode?: React.Dispatch<React.SetStateAction<"history" | "new">>;
}) {
  let pageTitle = "Purchase Billing";
  let pageSub = "Record standard purchase invoice bills from suppliers and update inventory/ledgers";
  let headerAccent = "border-l-4 border-l-rose-500 pl-3";
  if (transactionType === "purchase_order") {
    pageTitle = "Purchase Order (PO)";
    pageSub = "Draft and send purchase orders to suppliers (does not affect stock/ledger)";
    headerAccent = "border-l-4 border-l-violet-500 pl-3";
  } else if (transactionType === "grn") {
    pageTitle = "Goods Receive Note (GRN)";
    pageSub = "Record receipt of incoming inventory from suppliers (updates stock levels)";
    headerAccent = "border-l-4 border-l-teal-500 pl-3";
  } else if (transactionType === "debit_note") {
    pageTitle = "Purchase Debit Note (Return)";
    pageSub = "Process purchase return and issue debit note (removes stock from warehouse)";
    headerAccent = "border-l-4 border-l-red-500 pl-3";
  }

  // View Mode: controlled from App or fallback to internal state
  // State preserver: unsaved form fields survive page switches and refreshes (see utils/useDraftState).
  const __draftScope = `purchase.${activeCompanyId}.${transactionType}`;
  useDraftRestoredNotice(__draftScope, "bill", undefined, Boolean(activeEditRecord));
  const [internalViewMode, setInternalViewMode] = useState<"history" | "new">("new");
  useEffect(() => {
    if (controlledViewMode !== undefined) {
      setInternalViewMode(controlledViewMode);
    }
  }, [controlledViewMode]);
  const viewMode = controlledViewMode !== undefined ? controlledViewMode : internalViewMode;
  const setViewMode = (mode: "history" | "new" | ((prev: "history" | "new") => "history" | "new")) => {
    setInternalViewMode(mode);
    if (setControlledViewMode) setControlledViewMode(mode);
  };

  const handleStartNewRef = useRef<() => void>(() => {});

  useEffect(() => {
    const handleOpenHistory = () => { setViewMode("history"); };
    const handleOpenNewEntry = () => {
      if (activeCompanyId === "all") {
        toast.warning("All Companies view is READ-ONLY. Please switch to a specific company branch to create or edit records.");
        return;
      }
      if (handleStartNewRef.current) {
        handleStartNewRef.current();
      } else {
        setViewMode("new");
      }
    };
    window.addEventListener("open-history", handleOpenHistory);
    window.addEventListener("open-new-entry", handleOpenNewEntry);
    return () => {
      window.removeEventListener("open-history", handleOpenHistory);
      window.removeEventListener("open-new-entry", handleOpenNewEntry);
    };
  }, [activeCompanyId]);
  const [historySearch, setHistorySearch] = useState("");
  const [historyPaymentFilter, setHistoryPaymentFilter] = useState("all");
  const [historyRange, setHistoryRange] = useState<HistoryRangeFilter>("all");

  const companyGodownsList = useMemo(() => {
    const list = getCompanyGodowns(activeCompanyId || localStorage.getItem("active_company_id") || "fb_evening");
    return (list && list.length > 0) ? list : ALL_GODOWNS;
  }, [activeCompanyId]);

  useEffect(() => {
    if (activeCompanyId === "all") {
      setViewMode("history");
    }
  }, [transactionType, activeCompanyId]);


  const purchaseHistoryEntries = useMemo(() => {
    const filtered = (entries || []).filter(e => {
      if (transactionType === "billing") {
        // Strictly REQUIRE e.type === "in" (ONLY Purchase Bills!)
        if (e.type !== "in") return false;

        // Reject Purchase Orders & Logistics tracking records
        if (e.subType === "purchase_order" || (e.invoiceNo && e.invoiceNo.startsWith("PO"))) return false;
        if (e.subType === "logistics" || (e.invoiceNo && e.invoiceNo.toUpperCase().startsWith("LOG"))) return false;

        // Reject Goods Receive Notes (GRNs)
        if (e.subType === "grn" || e.subType === "purchase-grn" || e.subType === "purchase_grn" || (e.invoiceNo && e.invoiceNo.startsWith("GRN"))) return false;

        // Reject auto-generated GRN notes
        if (e.note && e.note.toLowerCase().includes("auto-generated goods receipt note")) return false;

        // Reject Debit Notes / Returns
        if (e.subType === "debit_note" || e.subType === "purchase_return" || (e.invoiceNo && (e.invoiceNo.startsWith("DN") || e.invoiceNo.startsWith("DRN") || e.invoiceNo.startsWith("DBN")))) return false;

        // Reject Stock Transfers, Physical Adjustments & Inward Costing Stock Syncs
        if (e.subType === "stock_transfer" || e.subType === "physical_stock" || e.subType === "physical_adjustment" || e.subType === "costing_inward") return false;

        return true;
      } else if (transactionType === "purchase_order") {
        if (e.type !== "in") return false;
        return e.subType === "purchase_order" || (!!e.invoiceNo && e.invoiceNo.startsWith("PO"));
      } else if (transactionType === "grn") {
        if (e.type !== "in") return false;
        // Strictly ONLY Goods Receipt Notes — NEVER let Purchase Bills ride in GRN history
        if (e.subType === "billing" || e.subType === "purchase") return false;

        // Prevent duplicate auto-generated GRN if the bill was converted from an existing GRN or if an original GRN already exists for this bill
        if (e.note && e.note.includes("Auto-generated")) {
          const hasManualGRN = (entries || []).some(other => {
            if (!other || other.id === e.id || other.type !== "in") return false;
            const isManualGRN = (other.subType === "grn" || other.subType === "purchase-grn" || other.subType === "purchase_grn" || (other.invoiceNo && other.invoiceNo.startsWith("GRN"))) && !other.note?.includes("Auto-generated");
            if (!isManualGRN) return false;
            if (e.billedInvoiceNo && other.billedInvoiceNo && e.billedInvoiceNo === other.billedInvoiceNo) return true;
            if (e.billedInvoiceNo && (other.invoiceNo === e.billedInvoiceNo || other.grnNo === e.billedInvoiceNo)) return true;
            return false;
          });
          if (hasManualGRN) return false;
        }

        return e.subType === "grn" || e.subType === "purchase-grn" || e.subType === "purchase_grn" || (!!e.invoiceNo && e.invoiceNo.startsWith("GRN"));
      } else if (transactionType === "debit_note") {
        return e.subType === "debit_note" || e.subType === "purchase_return" || (!!e.invoiceNo && (e.invoiceNo.startsWith("DN") || e.invoiceNo.startsWith("DRN") || e.invoiceNo.startsWith("DBN")));
      }
      return e.type === "in";
    }).filter(e => {
      if (historyPaymentFilter !== "all" && e.paymentType !== historyPaymentFilter) {
        return false;
      }

      if (historySearch.trim()) {
        const q = historySearch.toLowerCase().trim();
        const invNo = (e.invoiceNo || e.id || "").toLowerCase();
        const suppInvNo = String((e as any).supplierInvoiceNo || "").toLowerCase();
        const supplier = (e.partner || "").toLowerCase();
        const noteText = (e.note || "").toLowerCase();
        const linkedRefs = `${e.poNo || ""} ${e.grnNo || ""}`.toLowerCase();
        const itemsText = (e.items || []).map(i => {
          const p = products.find(prod => prod && prod.id === i.productId);
          return (p?.name || "").toLowerCase();
        }).join(" ");
        return (
          invNo.includes(q) ||
          suppInvNo.includes(q) ||
          supplier.includes(q) ||
          noteText.includes(q) ||
          linkedRefs.includes(q) ||
          itemsText.includes(q)
        );
      }

      return true;
    });

    // Sort strictly newest on top BEFORE deduplicating so the newest record wins if duplicates exist
    const sorted = sortHistoryNewestFirst(filterHistoryByRange(filtered, historyRange));
    const seen = new Set<string>();
    const deduplicated: StockEntry[] = [];
    for (const item of sorted) {
      const key = (item.invoiceNo || item.id || "").toLowerCase().trim();
      if (!seen.has(key)) {
        seen.add(key);
        deduplicated.push(item);
      }
    }
    return deduplicated;
  }, [entries, transactionType, historyPaymentFilter, historySearch, historyRange, products]);

  const totalHistoryAmount = useMemo(() => {
    return purchaseHistoryEntries.reduce((sum, e) => sum + getStockEntryGrandTotal(e), 0);
  }, [purchaseHistoryEntries]);

  const [selectedSupplierId, setSelectedSupplierId] = useDraftState(`${__draftScope}.selectedSupplierId`, "");
  const [purchaseCurrency, setPurchaseCurrency] = useDraftState<"USD" | "MVR">(`${__draftScope}.purchaseCurrency`, "MVR");
  const [usdToMvrRate, setUsdToMvrRate] = useDraftState<number>(`${__draftScope}.usdToMvrRate`, 15.42);

  const currSymbol = purchaseCurrency === "USD" ? "$" : "MVR ";
  const fmt = (val: number) => `${currSymbol}${(val || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const [purchasePerson, setPurchasePerson] = useDraftState(`${__draftScope}.purchasePerson`, "");
  const [employeesList, setEmployeesList] = useState<{ id: string; employeeName?: string; username: string; role: string }[]>(() => {
    if (Array.isArray(users)) return users;
    try {
      const companyKey = activeCompanyId && activeCompanyId !== "all" ? `company_${activeCompanyId}_users` : "";
      const raw = (companyKey ? localStorage.getItem(companyKey) : null) || localStorage.getItem("master_users");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    if (Array.isArray(users)) {
      setEmployeesList(users);
      return;
    }
    let cancelled = false;
    const loadUsers = async () => {
      try {
        const companyKey = activeCompanyId && activeCompanyId !== "all" ? `company_${activeCompanyId}_users` : "";
        const raw = (companyKey ? localStorage.getItem(companyKey) : null) || localStorage.getItem("master_users");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (!cancelled && Array.isArray(parsed)) setEmployeesList(parsed);
        }
      } catch (err) {
        console.error("Failed to load employees for purchase person datalist", err);
      }
      if (typeof fetch !== "undefined" && activeCompanyId && activeCompanyId !== "all") {
        try {
          const res = await fetch("/api/users", { headers: { "X-Company-Id": activeCompanyId } });
          if (res.ok) {
            const data = await res.json();
            if (!cancelled && Array.isArray(data)) setEmployeesList(data);
          }
        } catch {}
      }
    };
    void loadUsers();
    const onFocus = () => {
      void loadUsers();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
    };
  }, [users, activeCompanyId]);

  const availablePurchasePersonsList = useMemo(() => {
    // Only show real users created in Master Users (never fallback demo accounts like "Ibrahim Cashier").
    const sourceList = Array.isArray(users) ? users : employeesList;
    const items = (sourceList || [])
      .filter((u) => {
        if (!u) return false;
        const idLower = String(u.id || "").trim().toLowerCase();
        const nameLower = String(u.employeeName || u.username || "").trim().toLowerCase();
        if (idLower === "usr-cashier" && nameLower === "ibrahim cashier") return false;
        return nameLower.length > 0;
      })
      .map((u) => ({
        name: (u.employeeName || u.username).trim(),
        role: u.role || "Staff",
      }));

    const seen = new Set<string>();
    const unique: { name: string; role: string }[] = [];
    items.forEach((it) => {
      if (!seen.has(it.name.toLowerCase())) {
        seen.add(it.name.toLowerCase());
        unique.push(it);
      }
    });
    return unique;
  }, [users, employeesList]);

  const availablePurchasePersons = useMemo(() => {
    return availablePurchasePersonsList.map(u => u.name);
  }, [availablePurchasePersonsList]);

  const filteredPurchasePersonsList = useMemo(() => {
    if (!purchasePerson.trim()) return availablePurchasePersonsList;
    const q = purchasePerson.trim().toLowerCase();
    return availablePurchasePersonsList.filter(
      u => u.name.toLowerCase().includes(q) || u.role.toLowerCase().includes(q)
    );
  }, [availablePurchasePersonsList, purchasePerson]);

  const [showPurchasePersonSuggestions, setShowPurchasePersonSuggestions] = useState(false);
  const [purchasePersonSuggestionIdx, setPurchasePersonSuggestionIdx] = useState(0);

  const [date, setDate] = useDraftState(`${__draftScope}.date`, () => getLocalTodayIso());
  const [dueDate, setDueDate] = useDraftState(`${__draftScope}.dueDate`, () => getDefaultCreditDueDateIso(30));
  const [note, setNote] = useDraftState(`${__draftScope}.note`, "");
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useDraftState(`${__draftScope}.supplierInvoiceNo`, "");
  const [deliveryStatus, setDeliveryStatus] = useDraftState<"delivered" | "not_delivered">(`${__draftScope}.deliveryStatus`, "not_delivered");
  const [photoViewerState, setPhotoViewerState] = useState<{ photos: EntryPhotoAttachment[]; title?: string } | null>(null);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  
  // Cart Items State
  const [cartItems, setCartItems] = useDraftState<InvoiceItem[]>(`${__draftScope}.cartItems`, []);
  const [expandedHistoryRows, setExpandedHistoryRows] = useState<Record<string, boolean>>({});
  const toggleExpandRow = (id: string) => setExpandedHistoryRows(prev => ({ ...prev, [id]: !prev[id] }));

  // Pull Purchase Order & GRN State
  const [selectedPullPoId, setSelectedPullPoId] = useDraftState(`${__draftScope}.selectedPullPoId`, "");
  const [selectedPullGrnId, setSelectedPullGrnId] = useDraftState(`${__draftScope}.selectedPullGrnId`, "");
  const [selectedPullGrnNo, setSelectedPullGrnNo] = useDraftState(`${__draftScope}.selectedPullGrnNo`, "");
  // In-place editing state so editing a posted bill updates that exact bill instead of creating a duplicate
  const [editingEntryId, setEditingEntryId] = useDraftState<string>(`${__draftScope}.editingEntryId`, "");
  const [editingInvoiceNo, setEditingInvoiceNo] = useDraftState<string>(`${__draftScope}.editingInvoiceNo`, "");




  const companyPoEntries = useMemo(
    () => filterAvailablePosForPurchase(entries || [], { activeCompanyId }),
    [entries, activeCompanyId]
  );

  const grnUsageContext = useMemo(() => collectUsedGrnRefsFromBills(entries || []), [entries]);

  const companyGrnEntries = useMemo(
    () => filterAvailableGrnsForBilling(entries || [], { activeCompanyId }),
    [entries, activeCompanyId]
  );

  const isPlainEnter = (e: React.KeyboardEvent) =>
    (e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey;

  const handlePullPo = (poId: string) => {
    setSelectedPullPoId(poId);
    setSelectedPullGrnId("");
    setSelectedPullGrnNo("");
    if (!poId) return;

    const po =
      companyPoEntries.find(p => p && (p.id === poId || p.invoiceNo === poId)) ||
      (entries || []).find(p => p && (p.id === poId || p.invoiceNo === poId));
    if (!po) {
      toast.error("Selected Purchase Order not found.");
      return;
    }

    if (po.items && po.items.length > 0) {
      setCartItems(po.items.map(it => {
        const prod = products.find(p => p && p.id === it.productId);
        const itemGst = (prod?.gstPercent !== undefined && prod?.gstPercent !== null && !isNaN(Number(prod.gstPercent)))
          ? Number(prod.gstPercent)
          : (it.gstPercent !== undefined && it.gstPercent !== null ? Number(it.gstPercent) : 0);
        const qtyVal = Number(it.quantity) || 0;
        const rateVal = (it.pricePerUnit && Number(it.pricePerUnit) > 0) ? Number(it.pricePerUnit) : (prod?.buyPrice ? Number(prod.buyPrice) : 0);
        const subVal = qtyVal * rateVal;
        const taxVal = subVal * (itemGst / 100);
        return {
          ...it,
          productName: it.productName || prod?.name,
          godown: (!it.godown || it.godown === "1" || it.godown === "Godown 1") ? (companyGodownsList[0] || "A") : it.godown,
          pricePerUnit: rateVal,
          gstPercent: itemGst,
          subTotal: subVal,
          grandTotal: subVal + taxVal,
          unit: it.unit || prod?.unit || "kg"
        };
      }));
    } else if (po.productId && po.quantity) {
      const prod = products.find(p => p && p.id === po.productId);
      const itemGst = (prod?.gstPercent !== undefined && prod?.gstPercent !== null && !isNaN(Number(prod.gstPercent))) ? Number(prod.gstPercent) : 0;
      const qtyVal = Number(po.quantity) || 0;
      const rateVal = (po.pricePerUnit && Number(po.pricePerUnit) > 0) ? Number(po.pricePerUnit) : (prod?.buyPrice ? Number(prod.buyPrice) : 0);
      const subVal = qtyVal * rateVal;
      const taxVal = subVal * (itemGst / 100);
      const singleItem: InvoiceItem = {
        productId: po.productId,
        productName: prod?.name,
        godown: (!po.godown || po.godown === "1" || po.godown === "Godown 1") ? (companyGodownsList[0] || "A") : po.godown,
        quantity: qtyVal,
        pricePerUnit: rateVal,
        gstPercent: itemGst,
        subTotal: subVal,
        grandTotal: subVal + taxVal,
        expiryDate: po.expiryDate || undefined,
        unit: prod?.unit || "kg"
      };
      setCartItems([singleItem]);
    }

    const matchedSupp = suppliers.find(s => s.name.toLowerCase().trim() === (po.partner || "").toLowerCase().trim());
    if (matchedSupp) {
      setSelectedSupplierId(matchedSupp.id);
      setSupplierSearch(matchedSupp.name);
      if (po.currency === "USD" || matchedSupp.currency === "USD") {
        setPurchaseCurrency("USD");
      } else {
        setPurchaseCurrency("MVR");
      }
    } else if (po.partner) {
      setSupplierSearch(po.partner);
      if (po.currency === "USD") {
        setPurchaseCurrency("USD");
      } else {
        setPurchaseCurrency("MVR");
      }
    }
    if (po.currencyRate) setUsdToMvrRate(po.currencyRate);

    const personName = po.purchasePerson || po.salesPerson || "";
    if (personName) {
      setPurchasePerson(personName);
    }

    const poRef = po.invoiceNo || `PO-${po.id.slice(0, 6)}`;
    setNote(transactionType === "grn" ? `Received against Purchase Order #${poRef}` : `Converted from Purchase Order #${poRef}`);

    toast.success(`Pulled Purchase Order #${poRef}! Loaded ${po.items?.length || 1} item(s), supplier & Purchase Person (${personName || "N/A"}).`);
  };

  const handlePullGrn = (grnId: string) => {
    setSelectedPullGrnId(grnId);
    setSelectedPullPoId("");
    if (!grnId) {
      setSelectedPullGrnNo("");
      return;
    }

    const grn =
      companyGrnEntries.find(g => g && (g.id === grnId || g.invoiceNo === grnId)) ||
      (entries || []).find(g => g && (g.id === grnId || g.invoiceNo === grnId));
    if (!grn) {
      toast.error("Selected GRN not found.");
      return;
    }

    const gRef = grn.invoiceNo || `GRN-${grn.id.slice(0, 6)}`;
    setSelectedPullGrnNo(gRef);

    if (grn.items && grn.items.length > 0) {
      setCartItems(grn.items.map(it => {
        const prod = products.find(p => p && p.id === it.productId);
        const itemGst = (prod?.gstPercent !== undefined && prod?.gstPercent !== null && !isNaN(Number(prod.gstPercent)))
          ? Number(prod.gstPercent)
          : (it.gstPercent !== undefined && it.gstPercent !== null ? Number(it.gstPercent) : 0);
        const qtyVal = Number(it.quantity) || 0;
        const rateVal = (it.pricePerUnit && Number(it.pricePerUnit) > 0) ? Number(it.pricePerUnit) : (prod?.buyPrice ? Number(prod.buyPrice) : 0);
        const subVal = qtyVal * rateVal;
        const taxVal = subVal * (itemGst / 100);
        return {
          ...it,
          productName: it.productName || prod?.name,
          godown: (!it.godown || it.godown === "1" || it.godown === "Godown 1") ? (companyGodownsList[0] || "A") : it.godown,
          pricePerUnit: rateVal,
          gstPercent: itemGst,
          subTotal: subVal,
          grandTotal: subVal + taxVal,
          unit: it.unit || prod?.unit || "kg"
        };
      }));
    } else if (grn.productId && grn.quantity) {
      const prod = products.find(p => p && p.id === grn.productId);
      const itemGst = (prod?.gstPercent !== undefined && prod?.gstPercent !== null && !isNaN(Number(prod.gstPercent))) ? Number(prod.gstPercent) : 0;
      const qtyVal = Number(grn.quantity) || 0;
      const rateVal = (grn.pricePerUnit && Number(grn.pricePerUnit) > 0) ? Number(grn.pricePerUnit) : (prod?.buyPrice ? Number(prod.buyPrice) : 0);
      const subVal = qtyVal * rateVal;
      const taxVal = subVal * (itemGst / 100);
      const singleItem: InvoiceItem = {
        productId: grn.productId,
        productName: prod?.name,
        godown: (!grn.godown || grn.godown === "1" || grn.godown === "Godown 1") ? (companyGodownsList[0] || "A") : grn.godown,
        quantity: qtyVal,
        pricePerUnit: rateVal,
        gstPercent: itemGst,
        subTotal: subVal,
        grandTotal: subVal + taxVal,
        expiryDate: grn.expiryDate || undefined,
        unit: prod?.unit || "kg"
      };
      setCartItems([singleItem]);
    }

    const matchedSupp = suppliers.find(s => s.name.toLowerCase().trim() === (grn.partner || "").toLowerCase().trim());
    if (matchedSupp) {
      setSelectedSupplierId(matchedSupp.id);
      setSupplierSearch(matchedSupp.name);
      if (grn.currency === "USD" || matchedSupp.currency === "USD") {
        setPurchaseCurrency("USD");
      } else {
        setPurchaseCurrency("MVR");
      }
    } else if (grn.partner) {
      setSupplierSearch(grn.partner);
      if (grn.currency === "USD") {
        setPurchaseCurrency("USD");
      } else {
        setPurchaseCurrency("MVR");
      }
    }
    if (grn.currencyRate) setUsdToMvrRate(grn.currencyRate);

    const grnPersonName = grn.purchasePerson || grn.salesPerson || "";
    if (grnPersonName) {
      setPurchasePerson(grnPersonName);
    }
    if (grn.deliveryStatus) {
      setDeliveryStatus(grn.deliveryStatus === "not_delivered" ? "not_delivered" : "delivered");
    }

    const grnRef = grn.invoiceNo || `GRN-${grn.id.slice(0, 6)}`;
    setNote(`Converted from GRN #${grnRef}`);

    toast.success(`Pulled GRN #${grnRef}! Loaded ${grn.items?.length || 1} item(s), supplier & Purchase Person (${grnPersonName || "N/A"}).`);
  };

  // Product Fields state (persisted in draft so unposted inputs survive page switches; cleared ONLY when posted)
  const [productId, setProductId] = useDraftState(`${__draftScope}.item.productId`, "");
  const [godown, setGodown] = useDraftState<Godown>(`${__draftScope}.item.godown`, "");
  const [selectedUnit, setSelectedUnit] = useDraftState(`${__draftScope}.item.selectedUnit`, "kg");
  const [packingType, setPackingType] = useDraftState(`${__draftScope}.item.packingType`, "");
  const [quantity, setQuantity] = useDraftState(`${__draftScope}.item.quantity`, "");
  const [rate, setRate] = useDraftState(`${__draftScope}.item.rate`, "");
  const [gstPercent, setGstPercent] = useDraftState<number>(`${__draftScope}.item.gstPercent`, 12);
  const [itemExpiryDate, setItemExpiryDate] = useDraftState(`${__draftScope}.item.itemExpiryDate`, "");

  // Autocomplete Product Search
  const [productSearch, setProductSearch] = useDraftState(`${__draftScope}.item.productSearch`, "");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestionIdx, setSuggestionIdx] = useState(0);

  // Supplier autocomplete search state
  const [supplierSearch, setSupplierSearch] = useDraftState(`${__draftScope}.supplierSearch`, "");
  const [showSupplierSuggestions, setShowSupplierSuggestions] = useState(false);
  const [supplierSuggestionIdx, setSupplierSuggestionIdx] = useState(0);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Double-click cart row editing state (active across PO, GRN, Purchase Billing, Debit Note)
  const [editingCartIdx, setEditingCartIdx] = useState<number | null>(null);
  const [editingTopTotalRaw, setEditingTopTotalRaw] = useState<string | null>(null);
  const [editingLineTotal, setEditingLineTotal] = useState<{ idx: number; raw: string } | null>(null);
  const [editingGrandTotalRaw, setEditingGrandTotalRaw] = useState<string | null>(null);

  // Split payment state
  const [isSplitPayment, setIsSplitPayment] = useDraftState(`${__draftScope}.isSplitPayment`, false);
  const [splitPayments, setSplitPayments] = useDraftState(`${__draftScope}.splitPayments`, { cash: 0, card: 0, transfer: 0, credit: 0 });

  const handleCloseModal = () => {
    setIsModalOpen(false);
  };

  // Focus Refs
  const categoryInputRef = useRef<HTMLInputElement>(null);
  const partnerInputRef = useRef<HTMLInputElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const purchasePersonInputRef = useRef<HTMLInputElement>(null);
  const supplierInvoiceNoInputRef = useRef<HTMLInputElement>(null);
  const noteInputRef = useRef<HTMLInputElement>(null);
  const dueDateInputRef = useRef<HTMLInputElement>(null);
  const productSearchRef = useRef<HTMLInputElement>(null);
  const godownInputRef = useRef<HTMLInputElement>(null);
  const unitInputRef = useRef<HTMLInputElement>(null);
  const packingTypeInputRef = useRef<any>(null);
  const quantityInputRef = useRef<HTMLInputElement>(null);
  const rateInputRef = useRef<HTMLInputElement>(null);
  const gstPercentInputRef = useRef<HTMLInputElement>(null);
  const itemExpiryDateInputRef = useRef<HTMLInputElement>(null);
  const handleGenerateBillRef = useRef<() => void>(() => {});

  // Category selection / filter state
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [showCategorySuggestions, setShowCategorySuggestions] = useState(false);
  const [categorySuggestionIdx, setCategorySuggestionIdx] = useState(0);

  // Unit suggestions state
  const [showUnitSuggestions, setShowUnitSuggestions] = useState(false);
  const [unitSuggestionIdx, setUnitSuggestionIdx] = useState(0);

  // GST suggestions state
  const [showGstSuggestions, setShowGstSuggestions] = useState(false);
  const [gstSuggestionIdx, setGstSuggestionIdx] = useState(0);

  // Godown autocomplete suggestions state
  const [showGodownSuggestions, setShowGodownSuggestions] = useState(false);
  const [godownSuggestionIdx, setGodownSuggestionIdx] = useState(0);

  // Packing Type suggestions state
  const [showPackingSuggestions, setShowPackingSuggestions] = useState(false);
  const [packingSuggestionIdx, setPackingSuggestionIdx] = useState(0);

  // Clear ALL Purchase form input boxes cleanly — called when a bill is posted (or when explicitly exiting edit mode)
  const clearPurchaseForm = () => {
    clearDraft(__draftScope);
    if (setActiveEditRecord) setActiveEditRecord(null);
    setEditingEntryId("");
    setEditingInvoiceNo("");
    setEditingCartIdx(null);
    setEditingTopTotalRaw(null);
    setEditingLineTotal(null);
    setEditingGrandTotalRaw(null);
    setCartItems([]);
    setProductId("");
    setProductSearch("");
    setGodown("");
    setItemExpiryDate("");
    setPackingType("");
    setSelectedUnit("kg");
    setGstPercent(12);
    setSelectedCategory("ALL");
    setQuantity("");
    setRate("");
    setNote("");
    setDate(getLocalTodayIso());
    setDueDate(getDefaultCreditDueDateIso(30));
    setSupplierInvoiceNo("");
    setPurchasePerson("");
    setSelectedSupplierId("");
    setSupplierSearch("");
    setPurchaseCurrency("MVR");
    setUsdToMvrRate(15.42);
    setSelectedPullPoId("");
    setSelectedPullGrnId("");
    setSelectedPullGrnNo("");
    setDeliveryStatus("not_delivered");
    setSplitPayments({ cash: 0, card: 0, transfer: 0, credit: 0 });
    setIsSplitPayment(false);
    setShowSupplierSuggestions(false);
    setShowPurchasePersonSuggestions(false);
    setShowSuggestions(false);
    setShowGodownSuggestions(false);
    setShowCategorySuggestions(false);
    setShowUnitSuggestions(false);
    setShowGstSuggestions(false);
    setShowPackingSuggestions(false);
  };

  const hasUnpostedDraft = useMemo(
    () =>
      hasUnpostedPurchaseDraft({
        editingEntryId,
        cartLength: cartItems.length,
        supplierSearch,
        supplierInvoiceNo,
        purchasePerson,
        note,
        selectedPullPoId,
        selectedPullGrnId,
        productSearch,
        godown,
        quantity,
        rate,
        itemExpiryDate,
      }),
    [
      editingEntryId,
      cartItems.length,
      supplierSearch,
      supplierInvoiceNo,
      purchasePerson,
      note,
      selectedPullPoId,
      selectedPullGrnId,
      productSearch,
      godown,
      quantity,
      rate,
      itemExpiryDate,
    ]
  );

  // Return to the Purchase entry console without wiping an unposted draft bill.
  // Inputs are cleared ONLY when a bill is posted (or when explicitly exiting edit mode of a posted bill).
  const handleStartNew = () => {
    if (editingEntryId) {
      clearPurchaseForm();
    }
    setViewMode("new");
  };

  useEffect(() => {
    handleStartNewRef.current = handleStartNew;
  });

  // Synchronize clicked activeEditRecord into input fields & purchase cart items
  useEffect(() => {
    if (!activeEditRecord) return;
    const isMatchingType = activeEditRecord.type === "in" || (transactionType === "debit_note" && activeEditRecord.type === "out");
    if (!isMatchingType) return;

    if (activeEditRecord.items && activeEditRecord.items.length > 0) {
      setCartItems(activeEditRecord.items.map(it => {
        const prod = products.find(p => p && p.id === it.productId);
        return {
          ...it,
          productName: it.productName || prod?.name,
          godown: (!it.godown || it.godown === "1" || it.godown === "Godown 1") ? (companyGodownsList[0] || "A") : it.godown
        };
      }));
    } else if (activeEditRecord.productId && activeEditRecord.quantity) {
      const prod = products.find(p => p && p.id === activeEditRecord.productId);
      const subVal = (activeEditRecord.quantity || 0) * (activeEditRecord.pricePerUnit || prod?.buyPrice || 100);
      setCartItems([{
        productId: activeEditRecord.productId,
        productName: prod?.name,
        godown: (!activeEditRecord.godown || activeEditRecord.godown === "1" || activeEditRecord.godown === "Godown 1") ? (companyGodownsList[0] || "A") : activeEditRecord.godown,
        quantity: activeEditRecord.quantity,
        pricePerUnit: activeEditRecord.pricePerUnit || prod?.buyPrice || 100,
        gstPercent: activeEditRecord.gstPercent || 12,
        subTotal: subVal,
        grandTotal: activeEditRecord.grandTotal || subVal * 1.12,
      }]);
    }

    const matchedSupp = suppliers.find(s => s.name.toLowerCase().trim() === (activeEditRecord.partner || "").toLowerCase().trim());
    if (matchedSupp) {
      setSelectedSupplierId(matchedSupp.id);
      setSupplierSearch(matchedSupp.name);
      if (activeEditRecord.currency === "USD" || matchedSupp.currency === "USD") {
        setPurchaseCurrency("USD");
      } else {
        setPurchaseCurrency("MVR");
      }
    } else if (activeEditRecord.partner) {
      setSupplierSearch(activeEditRecord.partner);
      if (activeEditRecord.currency === "USD") {
        setPurchaseCurrency("USD");
      } else {
        setPurchaseCurrency("MVR");
      }
    }
    if (activeEditRecord.currencyRate) {
      setUsdToMvrRate(activeEditRecord.currencyRate);
    }

    if (activeEditRecord.salesPerson) setPurchasePerson(activeEditRecord.salesPerson);
    if (activeEditRecord.purchasePerson) setPurchasePerson(activeEditRecord.purchasePerson);
    if (activeEditRecord.date) setDate(activeEditRecord.date);
    if (activeEditRecord.paymentType) setPaymentType(activeEditRecord.paymentType === "credit" ? "credit" : "cash");
    if (activeEditRecord.deliveryStatus) {
      setDeliveryStatus(activeEditRecord.deliveryStatus === "not_delivered" ? "not_delivered" : "delivered");
    } else {
      setDeliveryStatus("not_delivered");
    }

    const isPo = activeEditRecord.subType === "purchase_order" || (activeEditRecord.invoiceNo && activeEditRecord.invoiceNo.startsWith("PO"));
    const isGrn = activeEditRecord.subType === "grn" || (activeEditRecord.invoiceNo && activeEditRecord.invoiceNo.startsWith("GRN"));
    const refStr = activeEditRecord.invoiceNo || (activeEditRecord.id ? `BILL-${activeEditRecord.id.slice(0, 6)}` : "");
    if (transactionType === "grn" && isPo) {
      setEditingEntryId("");
      setEditingInvoiceNo("");
      setSelectedPullPoId(activeEditRecord.id);
      setSelectedPullGrnId("");
      setSelectedPullGrnNo("");
      setNote(`Received against Purchase Order #${refStr}`);
    } else if (transactionType === "billing" && isPo) {
      setEditingEntryId("");
      setEditingInvoiceNo("");
      setSelectedPullPoId(activeEditRecord.id);
      setSelectedPullGrnId("");
      setSelectedPullGrnNo("");
      setNote(`Converted from Purchase Order #${refStr}`);
    } else if (transactionType === "billing" && isGrn) {
      setEditingEntryId("");
      setEditingInvoiceNo("");
      setSelectedPullGrnId(activeEditRecord.id);
      setSelectedPullGrnNo(activeEditRecord.invoiceNo || "");
      setSelectedPullPoId("");
      setNote(`Invoiced from GRN #${refStr}`);
    } else {
      // Editing an existing record in-place: preserve its exact id, invoiceNo, and linked references
      setEditingEntryId(activeEditRecord.id || "");
      setEditingInvoiceNo(activeEditRecord.invoiceNo || refStr);
      if (activeEditRecord.dueDate) setDueDate(activeEditRecord.dueDate);
      if ((activeEditRecord as any).supplierInvoiceNo) setSupplierInvoiceNo(String((activeEditRecord as any).supplierInvoiceNo));
      else setSupplierInvoiceNo("");
      setSelectedPullPoId((activeEditRecord as any).pulledPoId || "");
      setSelectedPullGrnId((activeEditRecord as any).pulledGrnId || "");
      setSelectedPullGrnNo(activeEditRecord.grnNo || "");
      if (Array.isArray(activeEditRecord.payments) && activeEditRecord.payments.length > 1) {
        const nextSplit = { cash: 0, card: 0, transfer: 0, credit: 0 };
        activeEditRecord.payments.forEach((p: any) => {
          const m = String(p?.method || "").toLowerCase();
          if (m === "cash" || m === "card" || m === "transfer" || m === "credit") {
            nextSplit[m] += Number(p.amount || 0);
          }
        });
        setSplitPayments(nextSplit);
        setIsSplitPayment(true);
      } else {
        setSplitPayments({ cash: 0, card: 0, transfer: 0, credit: 0 });
        setIsSplitPayment(false);
      }
      setNote(activeEditRecord.note || "");
    }

    setViewMode("new");

    // Immediately clear activeEditRecord so it does not persist to other features or subsequent navigations
    if (setActiveEditRecord) {
      setTimeout(() => {
        setActiveEditRecord(null);
      }, 50);
    }
  }, [activeEditRecord]);

  const activeProduct = useMemo(() => {
    return products.find(p => p && p.id === productId) || null;
  }, [productId, products]);

  const masterUnits = useMemo(() => getAvailableMasterUnits(products), [products]);
  const masterCategories = useMemo(() => getAvailableMasterCategories(products), [products]);

  const handleCategoryKeyDown = (e: React.KeyboardEvent) => {
    const list = ["ALL", ...masterCategories];
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (showCategorySuggestions) setCategorySuggestionIdx(prev => Math.min(list.length - 1, prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (showCategorySuggestions) setCategorySuggestionIdx(prev => Math.max(0, prev - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (showCategorySuggestions && list.length > 0) {
        const cat = list[categorySuggestionIdx] || "ALL";
        setSelectedCategory(cat);
        setShowCategorySuggestions(false);
      }
      if (productSearchRef.current) productSearchRef.current.focus();
    } else if (e.key === "Escape") {
      setShowCategorySuggestions(false);
    }
  };

  const handleUnitKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (showUnitSuggestions) setUnitSuggestionIdx(prev => Math.min(masterUnits.length - 1, prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (showUnitSuggestions) setUnitSuggestionIdx(prev => Math.max(0, prev - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (showUnitSuggestions && masterUnits.length > 0) {
        const u = masterUnits[unitSuggestionIdx] || masterUnits[0];
        setSelectedUnit(u.shortName);
        setPackingType("");
        setShowUnitSuggestions(false);
      }
      if (packingTypeInputRef.current) packingTypeInputRef.current.focus();
      else quantityInputRef.current?.focus();
    } else if (e.key === "Escape") {
      setShowUnitSuggestions(false);
    }
  };

  const gstRatesList = [0, 5, 8, 12, 18, 28];
  const handleGstKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (showGstSuggestions) setGstSuggestionIdx(prev => Math.min(gstRatesList.length - 1, prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (showGstSuggestions) setGstSuggestionIdx(prev => Math.max(0, prev - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (showGstSuggestions && gstRatesList.length > 0) {
        const g = gstRatesList[gstSuggestionIdx] ?? 12;
        setGstPercent(g);
        setShowGstSuggestions(false);
        itemExpiryDateInputRef.current?.focus();
      } else {
        itemExpiryDateInputRef.current?.focus();
      }
    } else if (e.key === "Escape") {
      setShowGstSuggestions(false);
    }
  };

  const availableStock = useMemo(() => {
    if (!activeProduct) return 0;
    return activeProduct.godownStocks?.[godown] || 0;
  }, [activeProduct, godown]);

  const availablePackingTypes = useMemo(() => {
    return getAvailablePackingTypesForUnit(selectedUnit, activeProduct, products);
  }, [selectedUnit, activeProduct, products]);

  const filteredPackingTypes = useMemo(() => {
    if (!packingType.trim()) return availablePackingTypes;
    const q = packingType.toLowerCase().trim();
    
    // First match within unit's available packing types
    const startsWithUnit = availablePackingTypes.filter(pt => pt.toLowerCase().startsWith(q));
    const includesUnit = availablePackingTypes.filter(pt => !pt.toLowerCase().startsWith(q) && pt.toLowerCase().includes(q));
    const unitMatches = [...startsWithUnit, ...includesUnit];
    
    if (unitMatches.length > 0) return unitMatches;
    
    // Search all registered master packing types if no unit-specific match found
    try {
      const savedMasterPackings = localStorage.getItem("master_packings");
      if (savedMasterPackings) {
        const parsed = JSON.parse(savedMasterPackings);
        if (Array.isArray(parsed)) {
          const allMaster = parsed.map((item: any) => String(item.name || "").trim()).filter(Boolean);
          const startsWithAll = allMaster.filter(pt => pt.toLowerCase().startsWith(q));
          const includesAll = allMaster.filter(pt => !pt.toLowerCase().startsWith(q) && pt.toLowerCase().includes(q));
          const allMatches = Array.from(new Set([...startsWithAll, ...includesAll]));
          if (allMatches.length > 0) return allMatches;
        }
      }
    } catch (e) {}

    return [];
  }, [availablePackingTypes, packingType]);

  const handlePackingTypeKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (showPackingSuggestions && filteredPackingTypes.length > 0) {
        setPackingSuggestionIdx(prev => Math.min(filteredPackingTypes.length - 1, prev + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (showPackingSuggestions && filteredPackingTypes.length > 0) {
        setPackingSuggestionIdx(prev => Math.max(0, prev - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (showPackingSuggestions && filteredPackingTypes.length > 0) {
        const selectedPt = filteredPackingTypes[packingSuggestionIdx] || filteredPackingTypes[0];
        handleSelectPackingType(selectedPt);
        setShowPackingSuggestions(false);
      }
      quantityInputRef.current?.focus();
    } else if (e.key === "Escape") {
      setShowPackingSuggestions(false);
    }
  };

  const handleSelectPackingType = (pt: string) => {
    setPackingType(pt);
    if (activeProduct) {
      const calcBuy = getProductRecordedBuyPrice(activeProduct, pt);
      if (calcBuy > 0) {
        setRate(String(calcBuy));
      } else if (activeProduct.buyPrice) {
        setRate(String(activeProduct.buyPrice));
      }
    }
  };

  const suppressPartnerOpenOnFocusRef = useRef(false);

  // Auto-focus supplier input cleanly without flashing dropdown suggestions open on mount
  useEffect(() => {
    if (viewMode === "new" && !isInvoiceOpen) {
      let notified = false;
      const focusFirstInput = () => {
        if (partnerInputRef.current) {
          if (document.activeElement !== partnerInputRef.current) {
            suppressPartnerOpenOnFocusRef.current = true;
            partnerInputRef.current.focus();
            partnerInputRef.current.select();
            suppressPartnerOpenOnFocusRef.current = false;
          }
          setShowSupplierSuggestions(false);
          if (!notified) {
            notified = true;
            toast.info(`Please enter or select Supplier Vendor Name for ${pageTitle}`, {
              id: "purchase-partner-prompt",
            });
          }
        } else if (productSearchRef.current && document.activeElement !== productSearchRef.current) {
          productSearchRef.current.focus();
        }
      };

      focusFirstInput();
      const t1 = setTimeout(focusFirstInput, 60);
      return () => {
        clearTimeout(t1);
      };
    }
  }, [viewMode, transactionType, isInvoiceOpen]);

  // Auto-scroll active suggestion into view
  useEffect(() => {
    const activeEl = document.querySelector("[data-active='true']");
    if (activeEl) {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }, [suggestionIdx, supplierSuggestionIdx, godownSuggestionIdx, packingSuggestionIdx]);

  const handleGodownKeyDown = (e: React.KeyboardEvent) => {
    const options = filteredGodowns.length > 0 ? filteredGodowns : availableGodowns;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (showGodownSuggestions && options.length > 0) {
        setGodownSuggestionIdx(prev => Math.min(Math.max(0, options.length - 1), prev + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (showGodownSuggestions && options.length > 0) {
        setGodownSuggestionIdx(prev => Math.max(0, prev - 1));
      }
    } else if (isPlainEnter(e)) {
      e.preventDefault();
      if (showGodownSuggestions && options.length > 0) {
        const selected = options[godownSuggestionIdx] || options[0];
        if (selected) setGodown(selected);
      }
      setShowGodownSuggestions(false);
      if (unitInputRef.current) unitInputRef.current.focus();
      else quantityInputRef.current?.focus();
    } else if (e.key === "Escape") {
      setShowGodownSuggestions(false);
    }
  };

  const supplierSuggestions = useMemo(() => {
    const list = suppliers || [];
    if (!supplierSearch.trim()) return list;
    const q = supplierSearch.trim().toLowerCase();
    const startsWith = list.filter(s => s && s.name && s.name.toLowerCase().startsWith(q));
    const includes = list.filter(s => s && s.name && !s.name.toLowerCase().startsWith(q) && s.name.toLowerCase().includes(q));
    return [...startsWith, ...includes];
  }, [supplierSearch, suppliers]);

  const handleSupplierSearchKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (showSupplierSuggestions && supplierSearch.trim().length > 0) {
        setSupplierSuggestionIdx(prev => Math.min(supplierSuggestions.length, prev + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (showSupplierSuggestions && supplierSearch.trim().length > 0) {
        setSupplierSuggestionIdx(prev => Math.max(0, prev - 1));
      }
    } else if (isPlainEnter(e)) {
      e.preventDefault();
      if (showSupplierSuggestions && supplierSearch.trim().length > 0 && supplierSuggestions.length > 0) {
        if (supplierSuggestionIdx === supplierSuggestions.length) {
          setIsModalOpen(true);
          setShowSupplierSuggestions(false);
        } else {
          const selected = supplierSuggestions[supplierSuggestionIdx] || supplierSuggestions[0];
          if (selected) handleSelectSupplier(selected);
        }
      } else if (activeSupplier) {
        setShowSupplierSuggestions(false);
        dateInputRef.current?.focus();
      } else if (supplierSearch.trim() && supplierSuggestions.length > 0) {
        const selected = supplierSuggestions[supplierSuggestionIdx] || supplierSuggestions[0];
        if (selected) handleSelectSupplier(selected);
      } else if (supplierSearch.trim()) {
        setShowSupplierSuggestions(false);
        dateInputRef.current?.focus();
      }
    } else if (e.key === "Escape") {
      setShowSupplierSuggestions(false);
    }
  };

  const handleSelectSupplier = (supp: Supplier) => {
    setSelectedSupplierId(supp.id);
    setSupplierSearch(supp.name);
    setShowSupplierSuggestions(false);
    if (supp.currency === "USD") {
      setPurchaseCurrency("USD");
      toast.info(`Supplier "${supp.name}" currency is USD ($). Purchase set to USD.`);
    } else {
      setPurchaseCurrency("MVR");
    }
    if (supp.creditLimitDays && supp.creditLimitDays > 0) {
      const baseDate = date ? new Date(date) : new Date();
      if (!isNaN(baseDate.getTime())) {
        baseDate.setDate(baseDate.getDate() + supp.creditLimitDays);
        setDueDate(baseDate.toISOString().split("T")[0]);
      }
    }
    dateInputRef.current?.focus();
  };

  // Details
  const activeSupplier = useMemo(() => {
    if (selectedSupplierId === "NEW_PARTNER") return null;
    if (selectedSupplierId) {
      return suppliers.find(s => s && s.id === selectedSupplierId) || null;
    }
    if (supplierSearch && supplierSearch.trim()) {
      const targetKey = normalizeSupplierNameKey(supplierSearch);
      return suppliers.find(s => s && normalizeSupplierNameKey(s.name) === targetKey) || null;
    }
    return null;
  }, [selectedSupplierId, supplierSearch, suppliers]);

  // Same-company + selected-supplier PO & GRN pull lists (hidden until a supplier with pullable records is selected/entered)
  const purchaseSupplierFilterName = (activeSupplier?.name || supplierSearch || "").trim();
  const purchaseSupplierKey = normalizeSupplierNameKey(purchaseSupplierFilterName);

  const poEntries = useMemo(
    () =>
      transactionType === "billing" || transactionType === "grn"
        ? filterAvailablePosForPurchase(entries || [], {
            activeCompanyId,
            supplierName: purchaseSupplierFilterName,
            requireSupplier: true,
          })
        : [],
    [entries, activeCompanyId, transactionType, purchaseSupplierFilterName]
  );

  const grnEntries = useMemo(
    () =>
      transactionType === "billing"
        ? filterAvailableGrnsForBilling(entries || [], {
            activeCompanyId,
            supplierName: purchaseSupplierFilterName,
            requireSupplier: true,
          })
        : [],
    [entries, activeCompanyId, transactionType, purchaseSupplierFilterName]
  );

  const selectedPulledPo = useMemo(
    () =>
      companyPoEntries.find(
        (p) => p && (p.id === selectedPullPoId || p.invoiceNo === selectedPullPoId)
      ) || null,
    [companyPoEntries, selectedPullPoId]
  );

  const selectedPulledGrn = useMemo(
    () =>
      companyGrnEntries.find(
        (g) => g && (g.id === selectedPullGrnId || g.invoiceNo === selectedPullGrnId)
      ) || null,
    [companyGrnEntries, selectedPullGrnId]
  );

  const showPullPo =
    (transactionType === "billing" || transactionType === "grn") &&
    Boolean(purchaseSupplierKey) &&
    (poEntries.length > 0 ||
      Boolean(selectedPulledPo && normalizeSupplierNameKey(selectedPulledPo.partner) === purchaseSupplierKey));

  const showPullGrn =
    transactionType === "billing" &&
    Boolean(purchaseSupplierKey) &&
    (grnEntries.length > 0 ||
      Boolean(selectedPulledGrn && normalizeSupplierNameKey(selectedPulledGrn.partner) === purchaseSupplierKey));

  // Clear pulled PO/GRN if the user clears the supplier or switches to a different supplier
  useEffect(() => {
    if (transactionType !== "billing" && transactionType !== "grn") return;
    if (!purchaseSupplierKey) {
      if (selectedPullPoId) setSelectedPullPoId("");
      if (selectedPullGrnId) {
        setSelectedPullGrnId("");
        setSelectedPullGrnNo("");
      }
      return;
    }
    if (selectedPullPoId && selectedPulledPo && normalizeSupplierNameKey(selectedPulledPo.partner) !== purchaseSupplierKey) {
      setSelectedPullPoId("");
    }
    if (selectedPullGrnId && selectedPulledGrn && normalizeSupplierNameKey(selectedPulledGrn.partner) !== purchaseSupplierKey) {
      setSelectedPullGrnId("");
      setSelectedPullGrnNo("");
    }
  }, [
    transactionType,
    purchaseSupplierKey,
    selectedPullPoId,
    selectedPullGrnId,
    selectedPulledPo,
    selectedPulledGrn,
  ]);

  const availableGodowns = companyGodownsList;

  const filteredGodowns = useMemo(() => {
    const raw = String(godown || "").trim();
    if (!raw) return availableGodowns;
    const cleaned = raw.replace(/^godown\s*/i, "").trim().toLowerCase();
    if (!cleaned || availableGodowns.some(g => g.toLowerCase() === cleaned)) {
      return availableGodowns;
    }
    const matches = availableGodowns.filter(g => g.toLowerCase().includes(cleaned) || `godown ${g}`.toLowerCase().includes(raw.toLowerCase()));
    return matches.length > 0 ? matches : availableGodowns;
  }, [godown, availableGodowns]);

  // O(1) product lookup maps & memoized Select option arrays (eliminates O(K*P) <option> re-creation on every keystroke)
  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products || []) {
      if (p?.id) map.set(p.id, p);
    }
    return map;
  }, [products]);

  const productByLowerName = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products || []) {
      if (p?.name) map.set(p.name.toLowerCase().trim(), p);
    }
    return map;
  }, [products]);

  const productSelectOptions = useMemo(
    () => (products || []).filter((p) => p && p.id).map((p) => ({ value: p.id, label: `${p.name} (${p.category})` })),
    [products]
  );

  const companyGodownSelectOptions = useMemo(
    () =>
      companyGodownsList.map((g) => ({
        value: g,
        label: g.toLowerCase().startsWith("godown") ? g : `Godown ${g}`,
      })),
    [companyGodownsList]
  );

  // Pre-expand & pre-sort catalog ONCE per catalog/category change (never re-expands on productSearch keystrokes)
  const expandedCatalogSuggestions = useMemo(() => {
    let rawList = products || [];
    if (selectedCategory && selectedCategory !== "ALL") {
      const catLower = selectedCategory.toLowerCase();
      rawList = rawList.filter(p => (p.category || "").toLowerCase() === catLower);
    }
    return expandProductsToPackingSuggestions(rawList, true).sort((a, b) =>
      (a.displayName || "").localeCompare(b.displayName || "")
    );
  }, [products, selectedCategory]);

  // Autocomplete suggestions (fast single-pass filter over already-expanded & sorted catalog)
  const suggestions = useMemo(() => {
    const trimmed = productSearch.trim();
    const trimmedLower = trimmed.toLowerCase();
    if (
      !trimmed ||
      (activeProduct &&
        (trimmedLower === activeProduct.name.toLowerCase() ||
          expandedCatalogSuggestions.some(
            item => item.product.id === activeProduct.id && item.displayName.toLowerCase() === trimmedLower
          )))
    ) {
      return expandedCatalogSuggestions;
    }
    const startsWith: typeof expandedCatalogSuggestions = [];
    const includes: typeof expandedCatalogSuggestions = [];
    for (const item of expandedCatalogSuggestions) {
      if (!item || !item.displayName) continue;
      const dispLower = item.displayName.toLowerCase();
      if (dispLower.startsWith(trimmedLower)) {
        startsWith.push(item);
      } else if (
        dispLower.includes(trimmedLower) ||
        item.product.name.toLowerCase().includes(trimmedLower) ||
        (item.product.category && item.product.category.toLowerCase().includes(trimmedLower)) ||
        (item.product.itemCode && item.product.itemCode.toLowerCase().includes(trimmedLower)) ||
        (item.product.unit && item.product.unit.toLowerCase().includes(trimmedLower)) ||
        (item.packingType && item.packingType.toLowerCase().includes(trimmedLower))
      ) {
        includes.push(item);
      }
    }
    return [...startsWith, ...includes];
  }, [productSearch, expandedCatalogSuggestions, activeProduct]);

  // Autofill rate, GST % and godown ONLY when a product is newly selected (never auto-fill Godown when empty/posted)
  const prevPurchaseProductIdRef = useRef<string>(productId);
  useEffect(() => {
    const productChanged = prevPurchaseProductIdRef.current !== productId;
    prevPurchaseProductIdRef.current = productId;
    if (activeProduct) {
      if (!productChanged && (godown || rate)) {
        return;
      }
      if (editingCartIdx !== null && cartItems[editingCartIdx]?.productId === productId) {
        return;
      }
      const currentPacking = packingType || getProductAllPackingTypes(activeProduct)[0] || "";
      const calcBuy = getProductRecordedBuyPrice(activeProduct, currentPacking);
      setRate(String(calcBuy > 0 ? calcBuy : (activeProduct.buyPrice || 0)));
      if (activeProduct.unit) {
        setSelectedUnit(activeProduct.unit);
      }
      setGstPercent(activeProduct.gstPercent !== undefined && activeProduct.gstPercent !== null ? Number(activeProduct.gstPercent) : 0);
      const best = getBestGodownForProduct(activeProduct);
      setGodown(availableGodowns.includes(best) ? best : (availableGodowns[0] || best));
    }
  }, [productId, availableGodowns]);

  // Global keyboard shortcuts listener
  useEffect(() => {
    const handleGlobalKeys = (e: KeyboardEvent) => {
      if (
        isPdfModalOpen ||
        isModalOpen ||
        isInvoiceOpen ||
        Boolean(document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]'))
      ) {
        return;
      }
      const k = (e.key || "").toLowerCase();
      const c = e.code || "";
      const activeEl = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
      const hasInputSelection =
        activeEl &&
        typeof activeEl.selectionStart === "number" &&
        typeof activeEl.selectionEnd === "number" &&
        activeEl.selectionStart !== activeEl.selectionEnd;
      const hasSelection = Boolean(window.getSelection()?.toString()) || Boolean(hasInputSelection);

      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "Enter" || c === "Enter" || c === "NumpadEnter")) {
        e.preventDefault();
        handleGenerateBillRef.current();
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (k === "c" || c === "KeyC")) {
        if (hasSelection) return;
        e.preventDefault();
        setIsModalOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (k === "k" || c === "KeyK")) {
        e.preventDefault();
        productSearchRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (k === "j" || c === "KeyJ")) {
        e.preventDefault();
        partnerInputRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (k === "d" || c === "KeyD")) {
        e.preventDefault();
        if (cartItems.length > 0) {
          handleRemoveItem(cartItems.length - 1);
        }
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (k === "l" || c === "KeyL")) {
        e.preventDefault();
        if (cartItems.length > 0) {
          setCartItems([]);
          toast.info("Acquisition cart cleared.");
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKeys);
    return () => window.removeEventListener("keydown", handleGlobalKeys);
  }, [cartItems, selectedSupplierId, date, note, activeSupplier, paymentType, isPdfModalOpen, isModalOpen, isInvoiceOpen]);

  const handleProductSearchChange = (val: string) => {
    setProductSearch(val);
    setProductId("");
    setShowSuggestions(val.trim().length > 0);
    setSuggestionIdx(0);
  };

  const handleProductSearchKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (showSuggestions && productSearch.trim().length > 0 && suggestions.length > 0) {
        const nextIdx = Math.min(suggestions.length - 1, suggestionIdx + 1);
        setSuggestionIdx(nextIdx);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (showSuggestions && productSearch.trim().length > 0 && suggestions.length > 0) {
        const nextIdx = Math.max(0, suggestionIdx - 1);
        setSuggestionIdx(nextIdx);
      }
    } else if (isPlainEnter(e)) {
      e.preventDefault();
      if (suggestions.length > 0 && productSearch.trim().length > 0 && (showSuggestions || !productId)) {
        const selected = suggestions[suggestionIdx] || suggestions[0];
        handleSelectSuggestion(selected);
      } else {
        if (godownInputRef.current) godownInputRef.current.focus();
        else if (unitInputRef.current) unitInputRef.current.focus();
        else if (quantityInputRef.current) quantityInputRef.current.focus();
      }
    } else if (e.key === "Escape") {
      setShowSuggestions(false);
    }
  };

  const selectInputValueOnFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    el.select();
    setTimeout(() => {
      if (document.activeElement === el) el.select();
    }, 0);
  };

  const handleSelectSuggestion = (item: ProductSuggestionItem | Product) => {
    const prod = "product" in item ? item.product : item;
    const selPacking = "packingType" in item ? item.packingType : "";
    const calcRate = getProductRecordedBuyPrice(prod, selPacking);
    let selRate = ("rate" in item && item.rate && item.rate > 0)
      ? item.rate
      : (calcRate > 0 ? calcRate : (prod.buyPrice || 0));
    if (!selRate || selRate <= 0) {
      // Fallback to most recent recorded purchase rate for this product if master buyPrice is blank
      for (let i = (entries || []).length - 1; i >= 0; i--) {
        const ent = entries[i];
        if (!ent || ent.type !== "in") continue;
        const matchedIt = (ent.items || []).find(it => it && it.productId === prod.id && Number(it.pricePerUnit || 0) > 0);
        if (matchedIt) {
          selRate = Number(matchedIt.pricePerUnit);
          break;
        }
        if (ent.productId === prod.id && Number(ent.pricePerUnit || 0) > 0) {
          selRate = Number(ent.pricePerUnit);
          break;
        }
      }
    }
    const dispName = "displayName" in item ? item.displayName : prod.name;

    setProductId(prod.id);
    setProductSearch(dispName);
    setShowSuggestions(false);
    
    // Autofill buy rate, GST & expiry date
    setRate(String(selRate || 0));
    if (prod.gstPercent !== undefined && prod.gstPercent !== null) {
      setGstPercent(Number(prod.gstPercent));
    } else {
      setGstPercent(0);
    }
    if (prod.unit) {
      setSelectedUnit(prod.unit);
    }
    const defaultExp = new Date(Date.now() + (prod.expiryDays || 365) * 86400000).toISOString().split("T")[0];
    setItemExpiryDate(defaultExp);

    const bestGodown = getBestGodownForProduct(prod, undefined, activeCompanyId);
    const resolvedGodown = availableGodowns.includes(bestGodown) ? bestGodown : (availableGodowns[0] || bestGodown);
    setGodown(resolvedGodown);

    if (selPacking) {
      setPackingType(selPacking);
    } else {
      const pts = getProductAllPackingTypes(prod);
      const firstPacking = pts[0] || "";
      setPackingType(firstPacking);
      if (firstPacking) {
        const ptCost = getProductRecordedBuyPrice(prod, firstPacking);
        if (ptCost > 0) setRate(String(ptCost));
      }
    }

    // Focus godown selector immediately so rapid Enter entry stays responsive
    if (godownInputRef.current) {
      godownInputRef.current.focus();
    } else if (quantityInputRef.current) {
      quantityInputRef.current.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent, nextRef: React.RefObject<any>) => {
    if (isPlainEnter(e)) {
      e.preventDefault();
      nextRef.current?.focus();
    }
  };

  const handleAddItem = (e?: React.FormEvent, expiryOverride?: string) => {
    if (e) e.preventDefault();
    
    if (!selectedSupplierId && !supplierSearch.trim()) {
      toast.error("Please select or enter Supplier Name first!");
      partnerInputRef.current?.focus();
      return;
    }

    let resolvedProductId = productId;
    let resolvedProduct = activeProduct;
    if (!resolvedProductId && productSearch.trim()) {
      const q = productSearch.trim().toLowerCase();
      const matched =
        products.find(p => p && p.name.toLowerCase().trim() === q) ||
        suggestions[0]?.product ||
        null;
      if (matched) {
        resolvedProductId = matched.id;
        resolvedProduct = matched;
      }
    }
    if (!resolvedProductId) {
      toast.error("Please select a product first.");
      productSearchRef.current?.focus();
      return;
    }

    const rawGodown = String(godown || "").trim();
    const strippedGodown = rawGodown.replace(/^godown\s*/i, "").trim();
    const matchedGodown =
      availableGodowns.find(g => g.toLowerCase() === strippedGodown.toLowerCase()) ||
      availableGodowns.find(g => g.toLowerCase() === rawGodown.toLowerCase()) ||
      strippedGodown ||
      availableGodowns[0] ||
      "A";

    if (!matchedGodown) {
      toast.error("Please select a Godown!");
      godownInputRef.current?.focus();
      return;
    }
    if (!quantity || Number(quantity) <= 0) {
      toast.error("Please enter a valid quantity.");
      quantityInputRef.current?.focus();
      return;
    }
    if (transactionType !== "grn" && (!rate || Number(rate) <= 0)) {
      toast.error("Please enter a valid rate.");
      rateInputRef.current?.focus();
      return;
    }

    const qtyVal = Number(quantity);
    const rateVal = transactionType === "grn" ? Number(rate || resolvedProduct?.buyPrice || 0) : Number(rate);
    const gstVal = transactionType === "grn" ? 0 : (resolvedProduct?.gstPercent ?? gstPercent);
    const subTotalVal = qtyVal * rateVal;
    const taxVal = subTotalVal * (gstVal / 100);
    const effectiveExpiry = expiryOverride !== undefined ? expiryOverride : itemExpiryDate;

    const chosenGodown = (!matchedGodown || matchedGodown === "1" || matchedGodown === "Godown 1") ? (companyGodownsList[0] || "A") : matchedGodown;
    const newItem: InvoiceItem = {
      productId: resolvedProductId,
      productName: resolvedProduct?.name,
      godown: chosenGodown as Godown,
      quantity: qtyVal,
      pricePerUnit: rateVal,
      gstPercent: gstVal,
      subTotal: subTotalVal,
      grandTotal: subTotalVal + taxVal,
      expiryDate: effectiveExpiry || undefined,
      packingType: packingType || undefined,
      unit: selectedUnit || resolvedProduct?.unit || "kg"
    };

    const wasEditingIdx = editingCartIdx;
    if (wasEditingIdx !== null && wasEditingIdx >= 0 && wasEditingIdx < cartItems.length) {
      setCartItems(prev => prev.map((it, i) => (i === wasEditingIdx ? { ...it, ...newItem } : it)));
      setEditingCartIdx(null);
    } else {
      setCartItems(prev => [...prev, newItem]);
    }
    
    // Clear inputs and loop back to product search
    setProductId("");
    setProductSearch("");
    setGodown("");
    setQuantity("");
    setRate("");
    setEditingTopTotalRaw(null);
    setItemExpiryDate("");
    setPackingType("");
    setShowSuggestions(false);
    toast.success(
      wasEditingIdx !== null
        ? `Updated Line #${wasEditingIdx + 1} (${resolvedProduct?.name || "Item"}).`
        : `${resolvedProduct?.name || "Item"} added to cart.`
    );
    productSearchRef.current?.focus();
  };

  const handleEditCartRow = (idx: number) => {
    const item = cartItems[idx];
    if (!item) return;
    const prod = products.find(p => p && p.id === item.productId)
      || (item.productName ? products.find(p => p && p.name.toLowerCase().trim() === item.productName!.toLowerCase().trim()) : undefined);
    const displayLabel = prod
      ? (item.packingType ? `${prod.name} (${item.packingType})` : prod.name)
      : (item.productName || "");
    setEditingCartIdx(idx);
    setEditingTopTotalRaw(null);
    setEditingLineTotal(null);
    setProductId(prod?.id || item.productId || "");
    setProductSearch(displayLabel);
    setPackingType(item.packingType || "");
    setSelectedUnit(item.unit || prod?.unit || "kg");
    setGodown(item.godown || (companyGodownsList[0] || "A"));
    setQuantity(String(item.quantity ?? ""));
    setRate(String(item.pricePerUnit ?? ""));
    setGstPercent(item.gstPercent !== undefined && item.gstPercent !== null ? Number(item.gstPercent) : (prod?.gstPercent ?? 0));
    setItemExpiryDate(item.expiryDate || "");
    setShowSuggestions(false);
    setShowGodownSuggestions(false);
    toast.info(`Editing Line #${idx + 1} (${prod?.name || item.productName || "Item"}) — update fields above and press Enter or click UPDATE LINE.`);
    setTimeout(() => {
      const targetRef = quantityInputRef.current || productSearchRef.current;
      if (targetRef) {
        targetRef.scrollIntoView({ behavior: "smooth", block: "center" });
        targetRef.focus();
        targetRef.select?.();
      }
    }, 30);
  };

  const handleCancelEditCartRow = () => {
    setEditingCartIdx(null);
    setEditingTopTotalRaw(null);
    setProductId("");
    setProductSearch("");
    setGodown("");
    setQuantity("");
    setRate("");
    setEditingTopTotalRaw(null);
    setItemExpiryDate("");
    setPackingType("");
    setShowSuggestions(false);
    setShowGodownSuggestions(false);
  };

  const handleRemoveItem = (index: number) => {
    setCartItems(prev => prev.filter((_, i) => i !== index));
    if (editingCartIdx === index) {
      handleCancelEditCartRow();
    } else if (editingCartIdx !== null && index < editingCartIdx) {
      setEditingCartIdx(editingCartIdx - 1);
    }
    toast.info("Item removed from cart.");
  };

  const handleUpdateCartItem = (index: number, updates: Partial<InvoiceItem>) => {
    setCartItems(prev => {
      const copy = [...prev];
      const item = { ...copy[index], ...updates };
      
      if (updates.productId) {
        const prod = products.find(p => p && p.id === updates.productId);
        if (prod) {
          item.productName = prod.name;
          if (updates.pricePerUnit === undefined) item.pricePerUnit = prod.buyPrice;
          item.gstPercent = prod.gstPercent ?? 0;
        }
      }
      
      const discount = Math.max(0, Number(item.discount || 0));
      const subTotal = Math.max(0, item.quantity * item.pricePerUnit - discount);
      const tax = subTotal * (item.gstPercent / 100);
      item.gstAmount = Number(tax.toFixed(2));
      item.subTotal = subTotal;
      item.grandTotal = subTotal + tax;

      copy[index] = item;
      return copy;
    });
  };

  const handleUpdateCartItemTotal = (index: number, rawTotal: string) => {
    const parsed = parseEditableAmountInput(rawTotal);
    setEditingLineTotal(null);
    if (parsed === null) return;
    setCartItems(prev => {
      if (!prev[index]) return prev;
      const copy = [...prev];
      copy[index] = recalculateLineFromGrandTotal({
        item: copy[index],
        targetGrandTotal: parsed,
      });
      return copy;
    });
  };

  const handleCommitTopLineTotal = (rawTotal: string) => {
    const parsed = parseEditableAmountInput(rawTotal);
    setEditingTopTotalRaw(null);
    if (parsed === null) return;
    const derived = deriveUnitRateFromSubTotal({
      quantity: Number(quantity) > 0 ? quantity : 1,
      targetSubTotal: parsed,
    });
    if (derived === null) return;
    if (!quantity || Number(quantity) <= 0) {
      setQuantity("1");
    }
    setRate(formatEditableRateValue(derived));
  };

  const handleCommitInvoiceGrandTotal = (rawTotal: string) => {
    const parsed = parseEditableAmountInput(rawTotal);
    setEditingGrandTotalRaw(null);
    if (parsed === null || cartItems.length === 0) return;
    setCartItems(prev =>
      reconcileCartToTargetGrandTotal({
        cartItems: prev,
        targetGrandTotal: parsed,
      })
    );
    toast.success(`Total amount updated to ${purchaseCurrency === "USD" ? "$" : "MVR "}${fmtAmount(parsed)}`);
  };

  const invoiceTotals = useMemo(() => {
    const subTotal = cartItems.reduce((sum, item) => sum + item.subTotal, 0);
    const grandTotal = cartItems.reduce((sum, item) => sum + item.grandTotal, 0);
    return { subTotal, grandTotal, tax: grandTotal - subTotal };
  }, [cartItems]);

  const handleSaveSupplier = async (suppData: Omit<Supplier, "id">): Promise<boolean> => {
    const newSupp = await onAddSupplier(suppData);
    if (newSupp) {
      setSelectedSupplierId(newSupp.id);
      setSupplierSearch(newSupp.name);
      if (newSupp.currency === "USD") {
        setPurchaseCurrency("USD");
        toast.info(`New supplier currency is USD ($). Purchase set to USD.`);
      } else {
        setPurchaseCurrency("MVR");
      }
      return true;
    }
    return false;
  };

  const totalAllocated = useMemo(() => {
    return Number(splitPayments.cash || 0) + Number(splitPayments.card || 0) + Number(splitPayments.transfer || 0) + Number(splitPayments.credit || 0);
  }, [splitPayments]);

  const remainingToAllocate = useMemo(() => {
    return Math.max(0, invoiceTotals.grandTotal - totalAllocated);
  }, [totalAllocated, invoiceTotals.grandTotal]);

  const handleSplitChange = (method: "cash" | "card" | "transfer" | "credit", val: string) => {
    const num = parseFloat(val) || 0;
    setSplitPayments(prev => ({ ...prev, [method]: num }));
  };

  const autofillSplit = (method: "cash" | "card" | "transfer" | "credit") => {
    const currentAllocatedWithoutMethod = totalAllocated - Number(splitPayments[method]);
    const remainder = Math.max(0, invoiceTotals.grandTotal - currentAllocatedWithoutMethod);
    setSplitPayments(prev => ({ ...prev, [method]: remainder }));
  };

  async function handleGenerateBill() {
    if (cartItems.length === 0) {
      toast.error("Billing cart is empty! Please add products.");
      productSearchRef.current?.focus();
      return;
    }
    if (!activeSupplier && !supplierSearch.trim()) {
      toast.error("Please select or enter a Supplier.");
      partnerInputRef.current?.focus();
      return;
    }

    const partnerName = activeSupplier ? activeSupplier.name : supplierSearch.trim();
    const cleanSuppInv = supplierInvoiceNo.trim();
    if (cleanSuppInv && transactionType === "billing") {
      const dup = (entries || []).find((e) => {
        if (!e || e.type !== "in") return false;
        if (editingEntryId && e.id === editingEntryId) return false;
        if ((e.partner || "").trim().toLowerCase() !== partnerName.toLowerCase()) return false;
        const eSuppInv = String((e as any).supplierInvoiceNo || "").trim().toLowerCase();
        const eInvNo = String(e.invoiceNo || "").trim().toLowerCase();
        return eSuppInv === cleanSuppInv.toLowerCase() || eInvNo === cleanSuppInv.toLowerCase();
      });
      if (dup) {
        toast.error(`Duplicate supplier invoice "${cleanSuppInv}" already exists for ${partnerName} (${dup.invoiceNo || dup.id}).`);
        return;
      }
    }

    const payments =
      transactionType === "grn"
        ? []
        : isSplitPayment
        ? [
            { method: "cash" as const, amount: Number(splitPayments.cash || 0) },
            { method: "card" as const, amount: Number(splitPayments.card || 0) },
            { method: "transfer" as const, amount: Number(splitPayments.transfer || 0) },
            { method: "credit" as const, amount: Number(splitPayments.credit || 0) },
          ].filter(p => p.amount > 0)
        : [
            { method: paymentType, amount: invoiceTotals.grandTotal }
          ];

    if (transactionType !== "grn" && isSplitPayment) {
      const diff = Math.abs(totalAllocated - invoiceTotals.grandTotal);
      if (diff > 0.05) {
        toast.error(`Payment allocation mismatch! Total allocated: ${fmt(totalAllocated)}, Grand Total: ${fmt(invoiceTotals.grandTotal)}.`);
        return;
      }
    }

    setSubmitting(true);
    const editingEntryRecord = editingEntryId
      ? (entries || []).find((e) => e && e.id === editingEntryId)
      : undefined;
    const pulledPo =
      poEntries.find(p => p && p.id === selectedPullPoId) ||
      (selectedPullPoId ? (entries || []).find(p => p && p.id === selectedPullPoId) : undefined);
    const pulledGrn = (entries || []).find(g => g && (
      (selectedPullGrnId && (g.id === selectedPullGrnId || g.invoiceNo === selectedPullGrnId)) ||
      (selectedPullGrnNo && (g.invoiceNo === selectedPullGrnNo || g.invoiceNo === selectedPullGrnNo.replace(/^#/, "")))
    ));

    const poNoStr = pulledPo
      ? (pulledPo.invoiceNo || `PO-${pulledPo.id.slice(0, 6)}`)
      : (pulledGrn?.poNo || editingEntryRecord?.poNo || undefined);
    const rawGrnNo = pulledGrn
      ? (pulledGrn.invoiceNo || `GRN-${pulledGrn.id.slice(0, 6)}`)
      : (selectedPullGrnNo || editingEntryRecord?.grnNo || undefined);
    const grnNoStr = rawGrnNo ? rawGrnNo.replace(/^#/, "").trim() : undefined;
    const isFromGrn = !!(selectedPullGrnId || selectedPullGrnNo || pulledGrn || (editingEntryRecord as any)?.isFromGrn || (note && note.toLowerCase().includes("grn")));

    const payload = {
      type: (transactionType === "debit_note" ? "out" : "in") as const,
      date,
      dueDate:
        transactionType === "grn"
          ? undefined
          : (isSplitPayment ? (splitPayments.credit > 0) : (paymentType === "credit"))
          ? (dueDate || undefined)
          : undefined,
      partner: activeSupplier ? activeSupplier.name : supplierSearch.trim(),
      ...(activeCompanyId && activeCompanyId !== "all" ? { companyId: activeCompanyId } : {}),
      salesPerson: purchasePerson.trim() || undefined,
      purchasePerson: purchasePerson.trim() || undefined,
      note: note || (transactionType === "purchase_order" ? "Purchase Order" : transactionType === "grn" ? "GRN Receive" : transactionType === "debit_note" ? "Debit Note Return" : "Multi-product Purchase"),
      paymentType:
        transactionType === "grn"
          ? ("cash" as const)
          : isSplitPayment 
          ? (splitPayments.credit > 0 ? "credit" as const : (splitPayments.cash > 0 ? "cash" as const : paymentType))
          : paymentType,
      partnerAddress: activeSupplier ? activeSupplier.address : "N/A",
      partnerPhone: activeSupplier ? activeSupplier.phone : "N/A",
      partnerGST: activeSupplier ? activeSupplier.gstNo : "URP",
      items:
        transactionType === "billing" && !isFromGrn && !editingEntryId
          ? cartItems.map((it) => ({ ...it, deliveryStatus: "not_delivered" as const }))
          : cartItems,
      subType: transactionType,
      payments,
      poNo: poNoStr,
      grnNo: grnNoStr,
      supplierInvoiceNo: cleanSuppInv || undefined,
      currency: purchaseCurrency,
      currencyRate: purchaseCurrency === "USD" ? usdToMvrRate : 1,
      deliveryStatus:
        transactionType === "grn"
          ? deliveryStatus
          : transactionType === "billing"
          ? (pulledGrn?.deliveryStatus || editingEntryRecord?.deliveryStatus || "not_delivered")
          : undefined,
      pulledGrnId: selectedPullGrnId || pulledGrn?.id || undefined,
      pulledPoId: selectedPullPoId || (pulledGrn as any)?.pulledPoId || undefined,
      isFromGrn,
      subTotal: invoiceTotals.subTotal,
      grandTotal: invoiceTotals.grandTotal,
    };

    const entry =
      editingEntryId && onUpdateEntry
        ? await onUpdateEntry(editingEntryId, payload)
        : await onAddEntry(payload);
    setSubmitting(false);
    if (entry) {
      // Stay on the entry form: the invoice popup overlays this page and the form is ready for the next entry.
      clearPurchaseForm();
      partnerInputRef.current?.focus();
    }
  }

  handleGenerateBillRef.current = handleGenerateBill;

  const isReadOnlyAll = activeCompanyId === "all";

  if (viewMode === "history" || isReadOnlyAll) {
    return (
      <div className="space-y-4 font-sans text-foreground">
        {/* Header Bar with New Bill Button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card border border-border p-4 rounded-lg shadow-sm">
          <div>
            <h2 className="text-xl font-bold text-foreground font-serif tracking-tight flex items-center gap-2">
              <History size={20} className="text-rose-600" />
              {transactionType === "billing" ? "Purchase Invoices History" : transactionType === "purchase_order" ? "Purchase Orders History" : transactionType === "grn" ? "Goods Receipt Notes (GRN) History" : "Purchase Debit Notes History"}
            </h2>
            <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
              Visualizing history of recorded {transactionType === "billing" ? "purchase bills and supplier transactions" : transactionType === "grn" ? "goods receipt notes (inward delivery stock)" : transactionType}
            </p>
          </div>
          {isReadOnlyAll ? (
            <div className="px-3 py-1.5 bg-amber-500/10 border border-amber-500/30 rounded-lg flex items-center gap-1.5 text-amber-700 dark:text-amber-400 tabular-nums text-xs font-bold">
              <Lock size={14} /> READ-ONLY VIEW (ALL COMPANIES)
            </div>
          ) : (
            <button
              type="button"
              onClick={handleStartNew}
              className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg tabular-nums text-xs font-bold flex items-center gap-2 shadow-md hover:shadow-lg transition-all shrink-0 cursor-pointer"
            >
              <Plus size={16} />{" "}
              {hasUnpostedDraft
                ? `Resume Draft ${transactionType === "grn" ? "GRN" : transactionType === "purchase_order" ? "PO" : transactionType === "debit_note" ? "Debit Note" : "Purchase Bill"}${cartItems.length > 0 ? ` (${cartItems.length})` : ""}`
                : `+ New ${transactionType === "grn" ? "GRN" : transactionType === "purchase_order" ? "Purchase Order" : transactionType === "debit_note" ? "Debit Note" : "Purchase Bill"}`}{" "}
              <span className="text-[10px] opacity-90 tabular-nums bg-rose-800/80 px-1.5 py-0.5 rounded border border-rose-400/40">[Alt + K]</span>
            </button>
          )}
        </div>

        {/* Analytics Visualizer Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
            <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">Total Records</span>
            <span className="text-2xl font-bold font-mono text-foreground">{purchaseHistoryEntries.length} Records</span>
          </div>

          {transactionType === "grn" ? (
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
              <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">Total Received Items</span>
              <span className="text-2xl font-bold font-mono text-primary">
                {purchaseHistoryEntries.reduce((sum, e) => sum + (e.items && e.items.length > 0 ? e.items.length : (e.quantity ? 1 : 0)), 0)} Items
              </span>
            </div>
          ) : (
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
              <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">Cumulative Purchase Value</span>
              <span className="text-2xl font-bold font-mono text-primary">
                MVR {fmtAmount(totalHistoryAmount)}
              </span>
            </div>
          )}

          <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
            <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">Supplier Accounts</span>
            <span className="text-2xl font-bold font-mono text-foreground">{new Set(purchaseHistoryEntries.map(e => e.partner)).size} Accounts</span>
          </div>
        </div>

        {/* Search & Filter Control Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-card border border-border p-3 rounded-lg shadow-sm">
          <div className="relative w-full sm:w-80">
            <input
              type="text"
              value={historySearch}
              onChange={e => setHistorySearch(e.target.value)}
              placeholder="Search bill #, supplier inv #, reference, supplier..."
              className="w-full pl-9 pr-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Search size={14} className="absolute left-3 top-2.5 text-muted-foreground" />
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              <span className="text-[10px] tabular-nums text-muted-foreground uppercase">Range:</span>
              {HISTORY_RANGE_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setHistoryRange(opt.value)}
                  className={`px-2 py-1 rounded-md text-[10px] tabular-nums font-bold border transition-all cursor-pointer ${
                    historyRange === opt.value
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-secondary/40 text-muted-foreground border-border hover:bg-secondary"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {transactionType !== "grn" && (
              <div className="flex items-center gap-2 overflow-x-auto">
                <span className="text-[10px] tabular-nums text-muted-foreground uppercase">Payment Filter:</span>
                {(["all", "cash", "credit", "card", "transfer"] as const).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setHistoryPaymentFilter(mode)}
                    className={`px-2.5 py-1 rounded-md text-[10px] tabular-nums font-bold capitalize border transition-all cursor-pointer ${
                      historyPaymentFilter === mode
                        ? "bg-primary text-primary-foreground border-primary shadow-sm"
                        : "bg-secondary/40 text-muted-foreground border-border hover:bg-secondary"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* History Table */}
        <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
          {(transactionType === "grn" || transactionType === "billing") && (
            <div className="px-4 py-2 bg-secondary/40 border-b border-border flex flex-wrap items-center gap-3 text-[11px] font-semibold text-foreground">
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground font-bold">Row Status:</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs bg-pink-300 border border-pink-500/60 inline-block" />
                Partial Received
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs bg-sky-300 border border-sky-500/60 inline-block" />
                All Received
              </span>
            </div>
          )}
          <div className="overflow-x-auto max-h-[70vh] overflow-y-auto">
            <table className="w-full text-left text-xs font-sans border-separate border-spacing-0">
              <thead className="bg-secondary/95 backdrop-blur text-muted-foreground tabular-nums text-[10px] uppercase border-b border-border sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-3 font-semibold">Bill / Ref #</th>
                  <th className="px-4 py-3 font-semibold">Date &amp; Time</th>
                  <th className="px-4 py-3 font-semibold">Supplier Account</th>
                  <th className="px-4 py-3 font-semibold">Supp Inv # / Reference</th>
                  <th className="px-4 py-3 font-semibold text-left">Items / Products</th>
                  {transactionType !== "grn" && (
                    <th className="px-4 py-3 font-semibold text-right">Grand Total (MVR / USD)</th>
                  )}
                  <th className="px-4 py-3 font-semibold text-center">{transactionType === "grn" ? "Delivery / Receipt Status" : "Payment Mode"}</th>
                  {transactionType === "billing" && (
                    <th className="px-4 py-3 font-semibold text-center">Credit Pay</th>
                  )}
                  {transactionType === "billing" && (
                    <th className="px-4 py-3 font-semibold text-center">Payment</th>
                  )}
                  <th className="px-4 py-3 font-semibold text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {purchaseHistoryEntries.length === 0 ? (
                  <tr>
                    <td colSpan={transactionType === "grn" ? 7 : transactionType === "billing" ? 10 : 8} className="px-4 py-8 text-center text-muted-foreground tabular-nums text-xs">
                      No purchase history records found. Click "+ New Purchase Bill" below to generate one.
                    </td>
                  </tr>
                ) : (
                  purchaseHistoryEntries.map(e => {
                    const amt = getStockEntryGrandTotal(e);
                    const itemsCount = e.items?.length || (e.quantity ? 1 : 0);
                    const grnFormattedNo = e.invoiceNo ? (e.invoiceNo.startsWith("GRN") ? e.invoiceNo : `GRN-${e.invoiceNo.replace(/^(BILL|INV|PO|GRN)-?/, "")}`) : `GRN-${e.id.slice(0, 6)}`;
                    const handleSelectEntryForEdit = () => {
                      const refStr = e.invoiceNo || `BILL-${e.id.slice(0, 6)}`;
                      setEditingEntryId(e.id || "");
                      setEditingInvoiceNo(refStr);
                      if (e.items && e.items.length > 0) {
                        setCartItems(e.items.map(it => {
                          const prod = products.find(p => p && p.id === it.productId);
                          return {
                            ...it,
                            productName: it.productName || prod?.name,
                            godown: (!it.godown || it.godown === "1" || it.godown === "Godown 1") ? (companyGodownsList[0] || "A") : it.godown
                          };
                        }));
                      } else if (e.productId && e.quantity) {
                        const prod = products.find(p => p && p.id === e.productId);
                        const subVal = (e.quantity || 0) * (e.pricePerUnit || 0);
                        setCartItems([{
                          productId: e.productId,
                          productName: prod?.name,
                          godown: (!e.godown || e.godown === "1" || e.godown === "Godown 1") ? (companyGodownsList[0] || "A") : e.godown,
                          quantity: e.quantity,
                          pricePerUnit: e.pricePerUnit || 0,
                          gstPercent: e.gstPercent || 12,
                          subTotal: subVal,
                          grandTotal: e.grandTotal || subVal * 1.12,
                        }]);
                      }
                      const matchedSupp = suppliers.find(s => s.name.toLowerCase().trim() === (e.partner || "").toLowerCase().trim());
                      if (matchedSupp) {
                        setSelectedSupplierId(matchedSupp.id);
                        setSupplierSearch(matchedSupp.name);
                        if (e.currency === "USD" || matchedSupp.currency === "USD") {
                          setPurchaseCurrency("USD");
                        } else {
                          setPurchaseCurrency("MVR");
                        }
                      } else if (e.partner) {
                        setSelectedSupplierId("");
                        setSupplierSearch(e.partner);
                        if (e.currency === "USD") {
                          setPurchaseCurrency("USD");
                        } else {
                          setPurchaseCurrency("MVR");
                        }
                      }
                      if (e.currencyRate) setUsdToMvrRate(e.currencyRate);
                      if ((e as any).purchasePerson) setPurchasePerson((e as any).purchasePerson);
                      else if (e.salesPerson) setPurchasePerson(e.salesPerson);
                      else setPurchasePerson("");
                      if (e.date) setDate(e.date);
                      if (e.dueDate) setDueDate(e.dueDate);
                      setSupplierInvoiceNo(String((e as any).supplierInvoiceNo || ""));
                      if (e.paymentType) setPaymentType(e.paymentType === "credit" ? "credit" : "cash");
                      if (e.deliveryStatus) {
                        setDeliveryStatus(e.deliveryStatus === "not_delivered" ? "not_delivered" : "delivered");
                      } else {
                        setDeliveryStatus("not_delivered");
                      }
                      setSelectedPullPoId((e as any).pulledPoId || "");
                      setSelectedPullGrnId((e as any).pulledGrnId || "");
                      setSelectedPullGrnNo(e.grnNo || "");
                      if (Array.isArray(e.payments) && e.payments.length > 1) {
                        const nextSplit = { cash: 0, card: 0, transfer: 0, credit: 0 };
                        e.payments.forEach((p: any) => {
                          const m = String(p?.method || "").toLowerCase();
                          if (m === "cash" || m === "card" || m === "transfer" || m === "credit") {
                            nextSplit[m] += Number(p.amount || 0);
                          }
                        });
                        setSplitPayments(nextSplit);
                        setIsSplitPayment(true);
                      } else {
                        setSplitPayments({ cash: 0, card: 0, transfer: 0, credit: 0 });
                        setIsSplitPayment(false);
                      }
                      setNote(e.note || "");
                      setViewMode("new");
                      toast.success(`Editing #${refStr} — saving will update this record in place.`);
                    };

                    const rowTint =
                      transactionType === "grn" || transactionType === "billing"
                        ? deliveryRowTint(e, entries)
                        : "";

                    return (
                      <Fragment key={e.id}>
                        <tr
                          onClick={() => {
                            if (transactionType === "grn") {
                              toggleExpandRow(e.id);
                            } else if (isReadOnlyAll) {
                              onViewInvoice && onViewInvoice(e);
                            } else {
                              handleSelectEntryForEdit();
                            }
                          }}
                          className={`transition-colors cursor-pointer group ${
                            rowTint
                              ? rowTint
                              : "hover:bg-rose-500/10 dark:hover:bg-rose-950/30 [&>td]:border-b [&>td]:border-border/60"
                          }`}
                          title={transactionType === "grn" ? "Click invoice to toggle product delivery status dropdown" : isReadOnlyAll ? "Click to view invoice details" : "Click to re-open bill in Editable Purchase Console"}
                        >
                        <td className="px-4 py-3 font-mono font-bold">
                          <button
                            type="button"
                            onClick={(ev) => {
                              if (transactionType === "grn") {
                                ev.stopPropagation();
                                toggleExpandRow(e.id);
                              }
                            }}
                            className="text-rose-600 dark:text-rose-400 group-hover:underline inline-flex items-center gap-1.5 cursor-pointer text-left"
                            title={transactionType === "grn" ? "Click to toggle product delivery dropdown" : undefined}
                          >
                            {!isReadOnlyAll && transactionType !== "grn" && ""}
                            {transactionType === "grn" && (
                              <span className="text-[10px] text-rose-500/70">{expandedHistoryRows[e.id] ? "▼" : ""}</span>
                            )}
                            #{transactionType === "grn" ? grnFormattedNo : (e.invoiceNo || `BILL-${e.id.slice(0, 6)}`)}
                          </button>
                          {transactionType === "grn" && (e.isBilled || e.billedInvoiceNo || isGrnAlreadyUsed(e, entries, grnUsageContext)) && !e.note?.includes("Auto-generated") && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] tabular-nums font-bold bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30">
                              BILLED ({e.billedInvoiceNo || "PURCHASE"})
                            </span>
                          )}
                          {transactionType === "grn" && e.note?.includes("Auto-generated") && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] tabular-nums font-bold bg-primary/15 text-primary border border-border">
                              AUTO-GRN
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-muted-foreground group-hover:text-foreground whitespace-nowrap">
                          <div>{formatDDMMYYYY(e.date)}</div>
                          {formatHistoryTime(e) && (
                            <div className="text-[10.5px] font-semibold text-foreground/75 tabular-nums mt-0.5">
                              {formatHistoryTime(e)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-foreground group-hover:text-rose-600">
                          <div className="group-hover:underline">{e.partner || "Standard Supplier"}</div>
                          {(() => {
                            const matchedS = suppliers.find(s => s && s.name.toLowerCase().trim() === (e.partner || "").toLowerCase().trim());
                            const addr = (e.partnerAddress && e.partnerAddress !== "N/A" ? e.partnerAddress : "") || (matchedS?.address && matchedS.address !== "N/A" ? matchedS.address : "");
                            return addr ? (
                              <div className="text-[10px] font-normal text-muted-foreground truncate max-w-[220px]" title={addr}>
                                {addr}
                              </div>
                            ) : null;
                          })()}
                        </td>
                        <td className="px-4 py-3 max-w-[210px]">
                          {(() => {
                            const suppInv = String((e as any).supplierInvoiceNo || "").trim();
                            const refText = formatDocumentReference(e.note);
                            const linkedTag = [
                              e.poNo && !refText.includes(e.poNo) ? `PO: ${e.poNo}` : "",
                              e.grnNo && !refText.includes(e.grnNo) ? `GRN: ${e.grnNo}` : "",
                            ].filter(Boolean).join(" • ");
                            if (!suppInv && !refText && !linkedTag) {
                              return <span className="text-muted-foreground/45 text-[11px]">—</span>;
                            }
                            return (
                              <div className="space-y-0.5 min-w-0">
                                {suppInv && (
                                  <div className="inline-flex items-center px-1.5 py-0.2 rounded bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/25 font-mono font-bold text-[10px] max-w-full truncate" title={`Supplier Invoice #: ${suppInv}`}>
                                    Inv: {suppInv}
                                  </div>
                                )}
                                {refText && (
                                  <div className="text-[11px] font-medium text-foreground truncate" title={refText}>
                                    {refText}
                                  </div>
                                )}
                                {linkedTag && (
                                  <div className="text-[9.5px] font-mono font-bold text-primary truncate" title={linkedTag}>
                                    {linkedTag}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-3 text-left font-mono max-w-xs truncate" title={
                          e.items && e.items.length > 0 
                            ? e.items.map(i => `${i.quantity}x ${products.find(p => p && p.id === i.productId)?.name || 'Product'}`).join(", ")
                            : `${e.quantity || 1}x ${products.find(p => p && p.id === e.productId)?.name || 'Product'}`
                        }>
                          <div className="font-bold text-foreground text-xs truncate">
                            {e.items && e.items.length > 0 
                              ? e.items.map(i => `${i.quantity}x ${products.find(p => p && p.id === i.productId)?.name || 'Product'}`).join(", ")
                              : `${e.quantity || 1}x ${products.find(p => p && p.id === e.productId)?.name || 'Product'}`
                            }
                          </div>
                          <div className="text-[10px] text-muted-foreground font-sans">
                            (${itemsCount} ${itemsCount === 1 ? "item" : "items"})
                          </div>
                        </td>
                        {transactionType !== "grn" && (
                          <td className="px-4 py-3 text-right font-mono font-bold text-primary">
                            {e.currency === "USD" 
                              ? `$${amt.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` 
                              : `MVR ${amt.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            }
                            {e.currency === "USD" && (
                              <div className="text-[10px] text-muted-foreground font-normal">
                                (≈ MVR {fmtAmount(amt * (e.currencyRate || 15.42))})
                              </div>
                            )}
                          </td>
                        )}
                        {transactionType === "grn" ? (
                          <td className="px-4 py-3 text-center" onClick={ev => { ev.stopPropagation(); ev.preventDefault(); }}>
                            {(() => {
                              const eItems = (e.items && e.items.length > 0)
                                ? e.items
                                : (e.productId && e.quantity)
                                  ? [{ productId: e.productId, godown: e.godown || "A", quantity: e.quantity, deliveryStatus: e.deliveryStatus }]
                                  : [];
                              const totalItems = eItems.length;
                              const deliveredCount = eItems.filter((it, idx) => {
                                const st = it.deliveryStatus || e.productDeliveryStatus?.[`${idx}`] || e.productDeliveryStatus?.[`${it.productId}_${idx}`] || e.productDeliveryStatus?.[it.productId] || e.godownDeliveryStatus?.[it.godown || "A"] || e.deliveryStatus;
                                return st === "delivered";
                              }).length;

                              const isAllDelivered = totalItems > 0 && deliveredCount === totalItems;
                              const isPartial = deliveredCount > 0 && deliveredCount < totalItems;
                              const isExpanded = !!expandedHistoryRows[e.id];

                              return (
                                <div className="inline-flex flex-col items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      toggleExpandRow(e.id);
                                    }}
                                    className={`px-3 py-1 rounded-lg text-xs tabular-nums font-extrabold border shadow-xs flex items-center gap-1.5 cursor-pointer transition-all ${
                                      isAllDelivered
                                        ? "bg-primary/20 text-primary border-primary/25 hover:bg-primary/30"
                                        : isPartial
                                          ? "bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/30"
                                          : "bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/40 hover:bg-red-500/30"
                                    }`}
                                    title="Click invoice to dropdown product delivery status"
                                  >
                                    <span>
                                      {isAllDelivered 
                                        ? `✓ ALL RECEIVED (${deliveredCount}/${totalItems})` 
                                        : isPartial 
                                          ? `PARTIAL (${deliveredCount}/${totalItems})` 
                                          : `✕ NOT RECEIVED (${deliveredCount}/${totalItems})`}
                                    </span>
                                    <span className="text-[10px]">{isExpanded ? "▲" : "▼"}</span>
                                  </button>
                                  <span className="text-[9px] tabular-nums text-muted-foreground font-semibold">
                                    {isExpanded ? "Click to collapse" : "Click to view products"}
                                  </span>
                                </div>
                              );
                            })()}
                          </td>
                        ) : (
                          <td className="px-4 py-3 text-center">
                            <span className={`px-2 py-0.5 rounded text-[10px] tabular-nums font-bold uppercase ${
                              e.paymentType === "cash" ? "bg-primary/10 text-primary border border-primary/25" :
                              e.paymentType === "credit" ? "bg-amber-500/10 text-amber-600 border border-amber-500/30" :
                              "bg-blue-500/10 text-blue-600 border border-blue-500/30"
                            }`}>
                              {e.paymentType || "Cash"}
                            </span>
                          </td>
                        )}
                        {transactionType === "billing" && (
                          <td className="px-4 py-3 text-center" onClick={ev => ev.stopPropagation()}>
                            {(() => {
                              const isCreditBill = (e.paymentType || "").toLowerCase() === "credit";
                              if (!isCreditBill) {
                                return <span className="text-muted-foreground/40 tabular-nums text-xs">—</span>;
                              }
                              const paidAmt = Number((e as any).paidAmount || 0);
                              const remainingAmt = Math.max(0, amt - paidAmt);
                              const isFullyPaid = Boolean((e as any).isPaid) || (amt > 0 && remainingAmt <= 0.01);

                              if (isFullyPaid) {
                                return (
                                  <span
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] tabular-nums font-bold uppercase bg-primary/15 text-primary border border-primary/25"
                                    title={`Credit purchase bill settled (MVR ${amt.toLocaleString("en-US", { minimumFractionDigits: 2 })})`}
                                  >
                                    <CircleCheck size={11} /> Paid
                                  </span>
                                );
                              }

                              if (isReadOnlyAll) {
                                return (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] tabular-nums font-semibold text-amber-600 bg-amber-500/10 border border-amber-500/20">
                                    Due MVR {fmtAmount(remainingAmt)}
                                  </span>
                                );
                              }

                              const handlePayPurchaseCredit = (ev: React.MouseEvent) => {
                                ev.stopPropagation();
                                ev.preventDefault();
                                const refNo = e.invoiceNo || e.id;
                                const displayRef = e.invoiceNo || `BILL-${e.id.slice(0, 6)}`;
                                const itemSummary = e.items && e.items.length > 0
                                  ? e.items
                                      .map(i => `${i.quantity}x ${products.find(p => p && p.id === i.productId)?.name || "Product"}`)
                                      .join(", ")
                                  : `${e.quantity || 1}x ${products.find(p => p && p.id === e.productId)?.name || "Product"}`;
                                const usdNote = e.currency === "USD"
                                  ? ` | USD $${fmtAmount(amt)} (≈ MVR ${fmtAmount(amt * (e.currencyRate || 15.42))})`
                                  : "";
                                const pettyOrBankCredit =
                                  getPreferredConnectedLedgerName(activeCompanyId, "petty_cash") ||
                                  getFirstCreatedLedgerName(activeCompanyId, "bank");
                                const isPettyCashCredit = /petty|cash/i.test(pettyOrBankCredit);
                                const voucherPrefill = {
                                  source: "purchase-credit-pay",
                                  entryId: e.id,
                                  type: "payment" as const,
                                  date: new Date().toISOString().split("T")[0],
                                  debitAccount: e.partner || "Standard Supplier",
                                  creditAccount: pettyOrBankCredit,
                                  amount: Number(remainingAmt.toFixed(2)),
                                  mode: (isPettyCashCredit ? "cash" : "bank") as "cash" | "bank",
                                  referenceNo: refNo,
                                  narration: `Credit purchase payment to ${e.partner || "Supplier"} against Bill #${displayRef} (Bill Date: ${formatDDMMYYYY(e.date)} | Items: ${itemSummary} | Bill Total: MVR ${fmtAmount(amt)}${paidAmt > 0 ? ` | Remaining: MVR ${fmtAmount(remainingAmt)}` : ""}${usdNote})`,
                                };
                                if (setActiveEditRecord) setActiveEditRecord(voucherPrefill);
                                if (setPage) setPage("vouchers-payment");
                                toast.success(`Transferred Credit Purchase Bill #${displayRef} (MVR ${fmtAmount(remainingAmt)}) to Payment Voucher!`);
                              };

                              return (
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={handlePayPurchaseCredit}
                                    className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-md text-[11px] tabular-nums font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer transition-all"
                                    title={`Pay Credit Purchase Bill #${e.invoiceNo || e.id.slice(0, 6)} via Payment Voucher (MVR ${fmtAmount(remainingAmt)})`}
                                  >
                                    <CreditCard size={12} /> Pay
                                  </button>
                                  {paidAmt > 0 && (
                                    <span className="text-[9px] tabular-nums text-amber-700 dark:text-amber-400 font-semibold">
                                      Bal: MVR {fmtAmount(remainingAmt)}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                        )}
                        {transactionType === "billing" && (
                          <td className="px-2 py-1.5 text-center">
                            {(() => {
                              // Paid = cash / card / transfer bill, or a credit bill whose balance is settled.
                              const hasCredit = (e.paymentType || "").toLowerCase() === "credit";
                              const dueAmt = hasCredit ? Math.max(0, amt - Number((e as any).paidAmount || 0)) : 0;
                              const isPaidBill = !hasCredit || Boolean((e as any).isPaid) || (amt > 0 && dueAmt <= 0.01);
                              return (
                                <PaymentStamp
                                  paid={isPaidBill}
                                  companyId={(e as any).companyId || activeCompanyId}
                                  size={52}
                                  title={isPaidBill ? "Paid" : `Not paid — MVR ${fmtAmount(dueAmt)} due`}
                                />
                              );
                            })()}
                          </td>
                        )}
                        <td className="px-4 py-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            {!isReadOnlyAll && transactionType === "purchase_order" && (
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  if (setActiveEditRecord) setActiveEditRecord(e);
                                  if (setPage) setPage("purchase-grn");
                                  toast.success(`Loaded PO #${e.invoiceNo || e.id.slice(0, 6)} into GRN`);
                                }}
                                className="h-7 w-7 inline-flex items-center justify-center rounded-md shadow-sm cursor-pointer transition-colors bg-teal-600 hover:bg-teal-700 text-white"
                                title="To GRN — Receive Goods (GRN) from this PO"
                                aria-label="To GRN — Receive Goods (GRN) from this PO"
                              >
                                <PackageCheck size={14} />
                              </button>
                            )}
                            {!isReadOnlyAll && transactionType === "grn" && !isGrnAlreadyUsed(e, entries, grnUsageContext) && (
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  if (setActiveEditRecord) setActiveEditRecord(e);
                                  if (setPage) setPage("purchase-billing");
                                  toast.success(`Loaded GRN #${e.invoiceNo || e.id.slice(0, 6)} into Purchase Billing`);
                                }}
                                className="h-7 w-7 inline-flex items-center justify-center rounded-md shadow-sm cursor-pointer transition-colors bg-primary hover:bg-primary/90 text-white"
                                title="To Bill — Convert GRN to Purchase Bill"
                                aria-label="To Bill — Convert GRN to Purchase Bill"
                              >
                                <FileCheck size={14} />
                              </button>
                            )}
                            {!isReadOnlyAll && (
                              <button
                                type="button"
                                onClick={(ev) => { ev.stopPropagation(); handleSelectEntryForEdit(); }}
                                className="h-7 w-7 inline-flex items-center justify-center rounded-md shadow-sm cursor-pointer transition-colors bg-primary text-primary-foreground hover:bg-primary/90"
                                title="Edit & re-save"
                                aria-label="Edit & re-save"
                              >
                                <Edit size={14} />
                              </button>
                            )}
                            {(() => {
                              const entryPhotos = getEntryDeliveryPhotos(e, entries, products);
                              if (entryPhotos.length === 0) return null;
                              return (
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    setPhotoViewerState({
                                      photos: entryPhotos,
                                      title: `${pageTitle} #${e.invoiceNo || e.id.slice(0, 6)}`,
                                    });
                                  }}
                                  className="h-7 px-1.5 inline-flex items-center justify-center gap-1 rounded-md shadow-sm cursor-pointer transition-colors bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-bold"
                                  title={`View ${entryPhotos.length} attached photo${entryPhotos.length === 1 ? "" : "s"}`}
                                  aria-label={`View attached photos for ${e.invoiceNo || e.id.slice(0, 6)}`}
                                >
                                  <Camera size={13} />
                                  <span>{entryPhotos.length}</span>
                                </button>
                              );
                            })()}
                            <button
                              type="button"
                              onClick={(ev) => { ev.stopPropagation(); onViewInvoice && onViewInvoice(e); }}
                              className="h-7 w-7 inline-flex items-center justify-center rounded-md shadow-sm cursor-pointer transition-colors bg-secondary hover:bg-secondary/80 border border-border text-foreground"
                              title={isReadOnlyAll ? "View / print" : "Print"}
                              aria-label={isReadOnlyAll ? "View or print" : "Print"}
                            >
                              <Printer size={14} />
                            </button>
                            {!isReadOnlyAll && (
                              <button
                                type="button"
                                onClick={async (ev) => {
                                  ev.stopPropagation();
                                  ev.preventDefault();
                                  const refNo = e.invoiceNo || `BILL-${e.id.slice(0, 6)}`;
                                  const isLinkedPurchaseBill =
                                    transactionType === "billing" &&
                                    Boolean(e.grnNo || e.poNo || (e as any).pulledGrnId || (e as any).pulledPoId || (e as any).isFromGrn);
                                  const confirmMsg = isLinkedPurchaseBill
                                    ? `Are you sure you want to completely delete Purchase Bill ${refNo} along with its linked GRN and Purchase Order from the system and all reports?`
                                    : transactionType === "billing"
                                    ? `Are you sure you want to completely delete Purchase Bill ${refNo} (and its linked GRN) from the system and all reports?`
                                    : `Are you sure you want to completely delete record ${refNo} from the system?`;
                                  if (window.confirm(confirmMsg)) {
                                    if (onDeleteEntry) {
                                      await onDeleteEntry(e.id);
                                    }
                                  }
                                }}
                                className="h-7 w-7 inline-flex items-center justify-center rounded-md shadow-sm cursor-pointer transition-colors bg-red-600 hover:bg-red-700 text-white"
                                title="Delete — Completely remove record from system"
                                aria-label="Delete — Completely remove record from system"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {expandedHistoryRows[e.id] && (() => {
                        const eItems = (e.items && e.items.length > 0)
                          ? e.items
                          : (e.productId && e.quantity)
                            ? [{
                                productId: e.productId,
                                productName: e.productName,
                                godown: e.godown || "A",
                                quantity: e.quantity,
                                packingType: e.packingType,
                                pricePerUnit: e.pricePerUnit || 0,
                                gstPercent: e.gstPercent || 0,
                                subTotal: (e.quantity || 0) * (e.pricePerUnit || 0),
                                grandTotal: e.grandTotal || 0,
                                deliveryStatus: e.deliveryStatus || "",
                              }]
                            : [];

                        const deliveredCount = eItems.filter((it, idx) => {
                          const st = it.deliveryStatus || e.productDeliveryStatus?.[`${idx}`] || e.productDeliveryStatus?.[`${it.productId}_${idx}`] || e.productDeliveryStatus?.[it.productId] || e.godownDeliveryStatus?.[it.godown || "A"] || e.deliveryStatus;
                          return st === "delivered";
                        }).length;
                        const totalCount = eItems.length;

                        return (
                          <tr key={`${e.id}_expanded`} className="border-b border-rose-500/20 font-mono">
                            <td colSpan={transactionType === "grn" ? 7 : transactionType === "billing" ? 10 : 8} className="p-0">
                              <div>
                                <DeliveryItemsTable
                                  entry={e}
                                  items={eItems}
                                  products={products}
                                  allEntries={entries}
                                  readOnly={isReadOnlyAll}
                                  verb="Received"
                                  allowPhoto={true}
                                  onUpdateStatus={onUpdateDeliveryStatus}
                                  onUpdatePhoto={onUpdateDeliveryPhoto}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })()}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Bottom Prominent New Bill Button */}
        {!isReadOnlyAll && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={handleStartNew}
              className="px-6 py-3 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-mono text-sm font-bold flex items-center gap-2 shadow-lg hover:shadow-xl transition-all cursor-pointer"
            >
              <Plus size={18} />{" "}
              {hasUnpostedDraft
                ? `Resume Draft ${transactionType === "grn" ? "GRN" : transactionType === "purchase_order" ? "PO" : transactionType === "debit_note" ? "Debit Note" : "Purchase Bill"}${cartItems.length > 0 ? ` (${cartItems.length})` : ""}`
                : `+ Create New ${transactionType === "grn" ? "GRN" : transactionType === "purchase_order" ? "Purchase Order" : transactionType === "debit_note" ? "Debit Note" : "Purchase Bill"}`}{" "}
              <span className="text-[11px] opacity-90 tabular-nums bg-rose-800/80 px-2 py-0.5 rounded border border-rose-400/40">[Alt + K]</span>
            </button>
          </div>
        )}
        {photoViewerState && (
          <DeliveryPhotoViewerModal
            photos={photoViewerState.photos}
            title={photoViewerState.title}
            onClose={() => setPhotoViewerState(null)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {/* Top Navigation Bar with UI Mode Toggles & AI PDF Reader */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-card border border-border px-2.5 py-1 rounded-lg shadow-sm">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-xs tabular-nums text-foreground font-bold sm:pl-1 truncate max-w-full">
            Purchase POS Console ({pageTitle})
          </span>
          {editingEntryId && (() => {
            const editingEntry = entries.find((x) => x && x.id === editingEntryId);
            const editPhotos = getEntryDeliveryPhotos(editingEntry, entries, products);
            return (
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-[11px] font-bold">
                <span>Editing #{editingInvoiceNo || editingEntryId.slice(0, 8)}</span>
                {editPhotos.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPhotoViewerState({
                        photos: editPhotos,
                        title: `${pageTitle} #${editingInvoiceNo || editingEntryId.slice(0, 8)}`,
                      })
                    }
                    className="px-1.5 py-0.5 rounded bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    title="View attached photos"
                  >
                    <Camera size={11} /> Photos ({editPhotos.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => { clearPurchaseForm(); toast.info("Exited edit mode — ready for a new bill."); }}
                  className="ml-1 px-1.5 py-0.2 rounded bg-card hover:bg-secondary text-foreground border border-border text-[10px] font-semibold cursor-pointer"
                >
                  Cancel Edit
                </button>
              </div>
            );
          })()}
          <button
            type="button"
            onClick={() => {
              if (viewMode === "history") {
                handleStartNew();
              } else {
                setViewMode("history");
              }
            }}
            className={`px-2.5 py-1 min-h-[30px] rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer ${
              viewMode === "history"
                ? "bg-rose-600 text-white shadow-sm font-bold"
                : "bg-secondary hover:bg-secondary/80 text-foreground border border-border"
            }`}
          >
            <History size={13} className="shrink-0" />
            <span>
              {viewMode === "history" 
                ? (transactionType === "grn" ? "Create New GRN" : transactionType === "purchase_order" ? "Create New PO" : transactionType === "debit_note" ? "Create New Debit Note" : "Create New Bill") 
                : (transactionType === "grn" ? "GRN History" : transactionType === "purchase_order" ? "PO History" : transactionType === "debit_note" ? "Debit Notes History" : "Purchase History")}
            </span>
            <span className="hidden sm:inline text-[10px] opacity-80">{viewMode === "history" ? "[Alt+K]" : "[Ctrl+V]"}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            if (isReadOnlyAll) {
              toast.error("Read-Only Mode: Switch to a specific company branch before uploading an invoice.");
              return;
            }
            setIsPdfModalOpen(true);
          }}
          className="w-full sm:w-auto justify-center shrink-0 px-3 py-1 min-h-[30px] bg-primary hover:bg-primary/90 text-white rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
        >
          <SlidersHorizontal size={13} className="shrink-0 text-yellow-300" />
          <span className="truncate">AI PDF Invoice Reader</span>
        </button>

        {/* Currency Switcher Toggle */}
        <div className="flex flex-wrap items-center gap-1 bg-secondary/50 p-0.5 rounded-lg border border-border shadow-inner">
          <span className="text-[10px] tabular-nums text-muted-foreground uppercase px-1 font-bold">Currency:</span>
          <button
            type="button"
            onClick={() => {
              setPurchaseCurrency("MVR");
              toast.info("Switched purchase currency to MVR");
            }}
            className={`px-2.5 py-0.5 min-h-[26px] rounded-md text-xs tabular-nums font-bold transition-colors cursor-pointer ${
              purchaseCurrency === "MVR"
                ? "bg-primary text-white shadow-sm font-bold"
                : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            MVR
          </button>
          <button
            type="button"
            onClick={() => {
              setPurchaseCurrency("USD");
              toast.info("Switched purchase currency to USD ($)");
            }}
            className={`px-2.5 py-0.5 min-h-[26px] rounded-md text-xs tabular-nums font-bold transition-colors cursor-pointer ${
              purchaseCurrency === "USD"
                ? "bg-blue-600 text-white shadow-sm font-bold"
                : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            $ USD
          </button>
          {purchaseCurrency === "USD" && (
            <span className="text-[10px] tabular-nums font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20">
              1 USD = {usdToMvrRate} MVR
            </span>
          )}
        </div>

      </div>

      <div className="flex flex-col bg-card border border-border rounded-lg shadow-sm p-1.5 sm:p-2 gap-1.5 font-sans text-foreground relative">
          
          {/* 1. TOP HEADER RIBBON: Supplier Vendor Account & Acquisition Controls */}
          <div className="bg-secondary/20 border border-border p-1.5 sm:p-2 rounded-lg space-y-1.5 flex-shrink-0 shadow-sm relative z-40">
            
            {/* Upper Row: Main Details */}
            <div className="flex flex-wrap items-end gap-2">
              {/* Supplier Search Box + Register Button */}
              <div className="w-full sm:flex-1 sm:min-w-[260px] min-w-0">
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="text-[10px] tabular-nums text-muted-foreground font-bold flex items-center gap-1">
                    <User size={12} className="text-rose-500" /> SUPPLIER VENDOR ACCOUNT [ALT + C]
                  </span>
                  {activeSupplier && (
                    <>
                      <span className="text-[9px] tabular-nums text-rose-600 dark:text-rose-400 font-bold bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/30 truncate">
                        {activeSupplier.phone || activeSupplier.gstNo || "VERIFIED VENDOR"}
                      </span>
                      <span className={`text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded border ${
                        activeSupplier.currency === "USD"
                          ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                          : "bg-primary/10 text-primary border-primary/25"
                      }`}>
                        CURRENCY: {activeSupplier.currency === "USD" ? "$ USD" : "MVR"}
                      </span>
                      {activeSupplier.creditLimitDays ? (
                        <span className="text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                          CREDIT: {activeSupplier.creditLimitDays} DAYS {activeSupplier.creditLimitAmount ? `(${activeSupplier.currency === "USD" ? "$" : "MVR"} ${activeSupplier.creditLimitAmount.toLocaleString()})` : ""}
                        </span>
                      ) : null}
                    </>
                  )}
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0 z-20">
                    <input
                      ref={partnerInputRef}
                      value={supplierSearch}
                      autoComplete="new-password"
                      name="supplier_vendor_search_field_no_autofill"
                      spellCheck={false}
                      onChange={e => {
                        const val = e.target.value;
                        setSupplierSearch(val);
                        setShowSupplierSuggestions(val.trim().length > 0);
                        setSupplierSuggestionIdx(0);
                        if (val.trim()) {
                          const q = val.trim().toLowerCase();
                          const match = suppliers.find(s => s && s.name && (s.name.toLowerCase().startsWith(q) || s.name.toLowerCase().includes(q)));
                          if (match) {
                            setSelectedSupplierId(match.id);
                            if (match.currency === "USD") {
                              setPurchaseCurrency("USD");
                            } else if (match.currency === "MVR") {
                              setPurchaseCurrency("MVR");
                            }
                          } else {
                            setSelectedSupplierId("");
                          }
                        } else {
                          setSelectedSupplierId("");
                        }
                      }}
                      onFocus={e => {
                        e.target.select();
                      }}
                      onBlur={() => setTimeout(() => setShowSupplierSuggestions(false), 200)}
                      onKeyDown={handleSupplierSearchKeyDown}
                      placeholder="Search or enter Supplier vendor name..."
                      className="w-full h-9 px-3 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-rose-500 shadow-sm"
                    />
                    {showSupplierSuggestions && supplierSearch.trim().length > 0 && supplierSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 sm:right-auto mt-1.5 w-full sm:min-w-[360px] md:min-w-[440px] max-w-[calc(100vw-2rem)] max-h-72 overflow-y-auto bg-popover dark:bg-secondary border-2 border-rose-500/50 rounded-lg shadow-2xl z-30 font-sans text-xs divide-y divide-border/60">
                        {supplierSuggestions.map((s, idx) => (
                          <button
                            key={s.id}
                            type="button"
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => handleSelectSupplier(s)}
                            className={`w-full text-left px-3.5 py-2.5 hover:bg-rose-500/10 dark:hover:bg-rose-500/20 flex items-center justify-between gap-2 transition-all cursor-pointer ${
                              idx === supplierSuggestionIdx ? 'bg-rose-500/20 font-bold text-rose-700 dark:text-rose-300' : 'text-foreground'
                            }`}
                            data-active={idx === supplierSuggestionIdx}
                          >
                            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-foreground text-xs">{s.name}</span>
                                <span className={`text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                                  s.currency === "USD"
                                    ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                                    : "bg-primary/10 text-primary border-primary/25"
                                }`}>
                                  {s.currency === "USD" ? "$ USD" : "MVR"}
                                </span>
                                {s.creditLimitDays ? (
                                  <span className="text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                                    {s.creditLimitDays}d Limit
                                  </span>
                                ) : null}
                              </div>
                              {(s.address || s.phone) && (
                                <span className="tabular-nums text-muted-foreground text-[10px] truncate">
                                  {[s.address, s.phone].filter(Boolean).join(" • ")}
                                </span>
                              )}
                            </div>
                            {s.gstNo && (
                              <span className="tabular-nums text-rose-600 dark:text-rose-400 text-[10px] font-bold bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/20 shrink-0">
                                {s.gstNo}
                              </span>
                            )}
                          </button>
                        ))}
                        <button
                          type="button"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => { setIsModalOpen(true); setShowSupplierSuggestions(false); }}
                          className={`w-full text-left px-3.5 py-2.5 text-rose-600 dark:text-rose-400 font-bold hover:bg-rose-500/15 flex justify-between items-center bg-rose-500/5 border-t border-border/80 transition-colors cursor-pointer ${
                            supplierSuggestionIdx === supplierSuggestions.length ? 'bg-rose-500/25 ring-2 ring-rose-500' : ''
                          }`}
                          data-active={supplierSuggestionIdx === supplierSuggestions.length}
                        >
                          <span className="flex items-center gap-1.5"><Plus size={14} /> Register New Supplier Vendor</span>
                          <span className="tabular-nums text-[10px] bg-rose-500/20 px-1.5 py-0.5 rounded border border-rose-500/30">[Ctrl + C]</span>
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(true)}
                    className="h-9 px-3 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs tabular-nums font-bold transition-all shadow-sm cursor-pointer shrink-0 flex items-center justify-center"
                    title="Add Supplier Vendor"
                  >
                    + NEW
                  </button>
                </div>
              </div>

              {/* Purchase Date */}
              <div className="w-full min-[360px]:w-[calc(50%-0.375rem)] sm:w-36 min-w-0">
                <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-1">DATE [F2]</span>
                <DDMMYYYYDateInput
                  inputRef={dateInputRef}
                  value={date}
                  onChange={setDate}
                  onEnterCommit={(_iso, e) => {
                    e.preventDefault();
                    if (transactionType !== "grn" && dueDateInputRef.current && paymentType === "credit") {
                      dueDateInputRef.current.focus();
                    } else if (purchasePersonInputRef.current) {
                      purchasePersonInputRef.current.focus();
                    } else if (supplierInvoiceNoInputRef.current) {
                      supplierInvoiceNoInputRef.current.focus();
                    } else if (noteInputRef.current) {
                      noteInputRef.current.focus();
                    } else {
                      productSearchRef.current?.focus();
                    }
                  }}
                  className="w-full h-9 px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold flex items-center"
                />
              </div>

              {/* Credit Due Date (Conditional for Credit Payment — Invoice / PO / Debit Note only, hidden in GRN) */}
              {transactionType !== "grn" && paymentType === "credit" && (
                <div className="w-full min-[360px]:w-[calc(50%-0.375rem)] sm:w-36 min-w-0">
                  <span className="block text-[10px] tabular-nums text-rose-600 dark:text-rose-400 font-bold mb-1">CREDIT DUE DATE</span>
                  <DDMMYYYYDateInput
                    inputRef={dueDateInputRef}
                    value={dueDate}
                    onChange={setDueDate}
                    onEnterCommit={(_iso, e) => {
                      e.preventDefault();
                      if (purchasePersonInputRef.current) purchasePersonInputRef.current.focus();
                      else if (supplierInvoiceNoInputRef.current) supplierInvoiceNoInputRef.current.focus();
                      else if (noteInputRef.current) noteInputRef.current.focus();
                      else productSearchRef.current?.focus();
                    }}
                    className="w-full h-9 px-2.5 border border-rose-500/40 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold flex items-center"
                  />
                </div>
              )}

              {/* Purchaser Staff */}
              <div className="w-full sm:w-52 relative">
                <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-1 whitespace-nowrap truncate">
                  PURCHASER STAFF [ALT + X]
                </span>
                <div className="relative">
                  <input
                    ref={purchasePersonInputRef}
                    type="text"
                    value={purchasePerson}
                    onChange={e => {
                      const val = e.target.value;
                      setPurchasePerson(val);
                      setShowPurchasePersonSuggestions(val.trim().length > 0);
                      setPurchasePersonSuggestionIdx(0);
                    }}
                    onFocus={e => e.target.select()}
                    onBlur={() => setTimeout(() => setShowPurchasePersonSuggestions(false), 200)}
                    onKeyDown={e => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        if (showPurchasePersonSuggestions && purchasePerson.trim().length > 0) {
                          setPurchasePersonSuggestionIdx(prev => Math.min(filteredPurchasePersonsList.length - 1, prev + 1));
                        }
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        if (showPurchasePersonSuggestions && purchasePerson.trim().length > 0) {
                          setPurchasePersonSuggestionIdx(prev => Math.max(0, prev - 1));
                        }
                      } else if (isPlainEnter(e)) {
                        e.preventDefault();
                        if (showPurchasePersonSuggestions && purchasePerson.trim().length > 0 && filteredPurchasePersonsList.length > 0) {
                          const selected = filteredPurchasePersonsList[purchasePersonSuggestionIdx] || filteredPurchasePersonsList[0];
                          if (selected) setPurchasePerson(selected.name);
                          setShowPurchasePersonSuggestions(false);
                        }
                        if (supplierInvoiceNoInputRef.current) supplierInvoiceNoInputRef.current.focus();
                        else if (noteInputRef.current) noteInputRef.current.focus();
                        else productSearchRef.current?.focus();
                      } else if (e.key === "Escape") {
                        setShowPurchasePersonSuggestions(false);
                      }
                    }}
                    placeholder="Search or select staff..."
                    className="w-full h-9 px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-rose-500 shadow-sm"
                  />

                  {/* Dropdown list popup for user selection */}
                  {showPurchasePersonSuggestions && purchasePerson.trim().length > 0 && filteredPurchasePersonsList.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-popover dark:bg-secondary border border-border rounded-lg shadow-xl z-30 font-sans text-xs divide-y divide-border/50">
                      {filteredPurchasePersonsList.map((u, idx) => {
                        const isHighlighted = idx === purchasePersonSuggestionIdx;
                        return (
                          <button
                            key={u.name}
                            type="button"
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => {
                              setPurchasePerson(u.name);
                              setShowPurchasePersonSuggestions(false);
                              if (supplierInvoiceNoInputRef.current) supplierInvoiceNoInputRef.current.focus();
                              else if (noteInputRef.current) noteInputRef.current.focus();
                              else productSearchRef.current?.focus();
                            }}
                            className={`w-full text-left px-3 py-2 hover:bg-secondary/60 flex items-center justify-between transition-colors ${isHighlighted ? 'bg-primary/15 font-bold text-primary' : ''}`}
                          >
                            <span className="font-semibold text-foreground truncate">{u.name}</span>
                            <span className="tabular-nums text-[9px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 font-bold border border-rose-500/20 shrink-0">
                              {u.role}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
              {/* Payment Mode Selector (CASH & CREDIT ONLY — Invoice / PO / Debit Note only, hidden in GRN) */}
              {transactionType !== "grn" && (
                <div className="w-full sm:w-48">
                  <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-0.5">PAYMENT MODE</span>
                  <div className="h-9 grid grid-cols-2 gap-1 bg-background border border-border p-1 rounded-lg items-center">
                    <button
                      type="button"
                      onClick={() => setPaymentType("cash")}
                      className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                        paymentType === "cash" 
                          ? "bg-rose-600 text-white border-rose-500 font-bold shadow" 
                          : "bg-card text-muted-foreground border-border hover:bg-secondary"
                      }`}
                    >
                      CASH
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentType("credit")}
                      className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                        paymentType === "credit" 
                          ? "bg-rose-600 text-white border-rose-500 font-bold shadow" 
                          : "bg-card text-muted-foreground border-border hover:bg-secondary"
                      }`}
                    >
                      CREDIT
                    </button>
                  </div>
                </div>
              )}

              {/* Goods Receipt Status (RECEIVED / NOT RECEIVED) — shown in GRN only; defaults to NOT RECEIVED */}
              {transactionType === "grn" && (
                <div className="w-full sm:w-56">
                  <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-0.5">
                    RECEIPT STATUS
                  </span>
                  <div className="h-9 grid grid-cols-2 gap-1 bg-background border border-border p-1 rounded-lg items-center">
                    <button
                      type="button"
                      onClick={() => setDeliveryStatus("delivered")}
                      className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                        deliveryStatus === "delivered"
                          ? "bg-primary text-white border-primary/25 font-bold shadow"
                          : "bg-card text-muted-foreground border-border hover:bg-secondary"
                      }`}
                    >
                      ✓ RECEIVED
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryStatus("not_delivered")}
                      className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                        deliveryStatus === "not_delivered"
                          ? "bg-red-600 text-white border-red-500 font-bold shadow"
                          : "bg-card text-muted-foreground border-border hover:bg-secondary"
                      }`}
                    >
                      ✕ NOT RECEIVED
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Lower Row: Supplier Invoice # + Reference / Remarks + Pull PO / GRN */}
            <div className="flex flex-wrap items-end justify-between gap-2 border-t border-border/50 pt-1.5 text-xs">
              <div className="w-full sm:w-44">
                <span className="block text-[9.5px] tabular-nums text-rose-600 dark:text-rose-400 font-bold mb-0.5 uppercase">SUPPLIER INV #</span>
                <input
                  ref={supplierInvoiceNoInputRef}
                  value={supplierInvoiceNo}
                  onChange={e => setSupplierInvoiceNo(e.target.value)}
                  onKeyDown={e => {
                    if (isPlainEnter(e)) {
                      e.preventDefault();
                      if (noteInputRef.current) noteInputRef.current.focus();
                      else productSearchRef.current?.focus();
                    }
                  }}
                  placeholder="Supplier Inv #..."
                  title="Supplier Invoice Number (printed on bill & checked for duplicates)"
                  className="w-full h-8 px-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                />
              </div>
              <div className="w-full sm:flex-1 sm:min-w-[200px] min-w-0">
                <span className="block text-[9.5px] tabular-nums text-muted-foreground font-bold mb-0.5 uppercase">PURCHASE REFERENCE / REMARKS</span>
                <input
                  ref={noteInputRef}
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  onKeyDown={e => {
                    if (isPlainEnter(e)) {
                      e.preventDefault();
                      productSearchRef.current?.focus();
                    }
                  }}
                  placeholder="Reference #, customs ref, or remarks..."
                  className="w-full h-8 px-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                />
              </div>
              {activeSupplier && (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums text-[10px] text-muted-foreground bg-secondary/40 border border-border/60 px-2.5 py-1 rounded-lg max-w-full">
                  <span>Address: <strong className="text-foreground">{activeSupplier.address || "N/A"}</strong></span>
                  <span className="text-border">|</span>
                  <span>Phone: <strong className="text-foreground">{activeSupplier.phone || "N/A"}</strong></span>
                  <span className="text-border">|</span>
                  <span>GSTIN: <strong className="text-rose-600 dark:text-rose-400 font-bold">{activeSupplier.gstNo || "URP"}</strong></span>
                </div>
              )}
            </div>

            {/* Pull Purchase Order & Pull GRN Section — shown ONLY when selected supplier has pullable PO(s) or GRN(s) */}
            {(showPullPo || showPullGrn) && (
              <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-1.5 font-sans">
                {/* Pull PO */}
                {showPullPo && (
                  <div className={transactionType === "grn" ? "w-full sm:w-80 min-w-0" : "w-full sm:w-64 min-w-0"}>
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="text-[10px] tabular-nums text-primary font-bold flex items-center gap-1 truncate">
                        <SlidersHorizontal size={11} className="shrink-0" /> PULL PURCHASE ORDER
                        {purchaseSupplierFilterName && (
                          <span className="text-[9px] text-muted-foreground font-semibold truncate max-w-[110px]" title={`Showing purchase orders for ${purchaseSupplierFilterName}`}>
                            ({purchaseSupplierFilterName})
                          </span>
                        )}
                      </span>
                      {selectedPullPoId && (
                        <button
                          type="button"
                          onClick={() => { setSelectedPullPoId(""); setCartItems([]); setNote(""); toast.info("Cleared purchase order."); }}
                          className="text-[9px] text-muted-foreground hover:text-foreground underline tabular-nums cursor-pointer shrink-0"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <Select
                      openOnlyOnType
                      value={selectedPullPoId}
                      onChange={e => handlePullPo(e.target.value)}
                      className="w-full px-2 py-1 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                    >
                      <option value="">-- Select PO ({poEntries.length}) --</option>
                      {poEntries.map(p => {
                        const pRef = p.invoiceNo || `PO-${p.id.slice(0, 6)}`;
                        const amt = p.grandTotal || (p.subTotal ? p.subTotal * 1.12 : 0);
                        return (
                          <option key={p.id} value={p.id}>
                            #{pRef} | {p.partner} | MVR {fmtAmount(amt)}
                          </option>
                        );
                      })}
                    </Select>
                  </div>
                )}

                {/* Pull GRN (Available on Purchase Billing when selected supplier has pullable GRNs) */}
                {showPullGrn && (
                  <div className="w-full sm:w-64 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="text-[10px] tabular-nums text-teal-600 dark:text-teal-400 font-bold flex items-center gap-1 truncate">
                        <Truck size={11} className="shrink-0" /> PULL GRN (RECEIPT NOTE)
                        {purchaseSupplierFilterName && (
                          <span className="text-[9px] text-muted-foreground font-semibold truncate max-w-[110px]" title={`Showing GRNs for ${purchaseSupplierFilterName}`}>
                            ({purchaseSupplierFilterName})
                          </span>
                        )}
                      </span>
                      {selectedPullGrnId && (
                        <button
                          type="button"
                          onClick={() => { setSelectedPullGrnId(""); setSelectedPullGrnNo(""); setCartItems([]); setNote(""); toast.info("Cleared GRN."); }}
                          className="text-[9px] text-muted-foreground hover:text-foreground underline tabular-nums cursor-pointer shrink-0"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <Select
                      openOnlyOnType
                      value={selectedPullGrnId}
                      onChange={e => handlePullGrn(e.target.value)}
                      className="w-full px-2 py-1 border border-teal-500/30 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                    >
                      <option value="">-- Select GRN ({grnEntries.length}) --</option>
                      {grnEntries.map(g => {
                        const gRef = g.invoiceNo || `GRN-${g.id.slice(0, 6)}`;
                        const grnItemCount = g.items && g.items.length > 0 ? g.items.length : (g.quantity ? 1 : 0);
                        return (
                          <option key={g.id} value={g.id}>
                            #{gRef} | {g.partner} | {grnItemCount} {grnItemCount === 1 ? "item" : "items"}
                          </option>
                        );
                      })}
                    </Select>
                  </div>
                )}
              </div>
            )}

          </div>

          {/* 2. HORIZONTAL POS SCANNER RIBBON (Responsive Grid on Mobile/Tablet, Horizontal Row on XL Desktop) */}
          <div className="bg-secondary/30 border border-border p-1.5 rounded-lg grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:flex xl:flex-nowrap items-end gap-1.5 shadow-sm flex-shrink-0 relative z-30">
            
            {/* Barcode & Product Search */}
            <div className="col-span-2 sm:col-span-3 md:col-span-4 xl:flex-[2] xl:min-w-[280px] min-w-0">
              <div className="flex items-center justify-between mb-1 gap-1.5 overflow-hidden">
                <span className="text-[11px] tabular-nums font-bold text-foreground flex items-center gap-1 whitespace-nowrap shrink-0">
                  <Activity size={13} className="text-rose-500 shrink-0" /> SEARCH ITEM [CTRL+K]
                </span>
                {activeProduct && (
                  <div className="flex items-center gap-1 overflow-hidden whitespace-nowrap truncate text-[10px] tabular-nums">
                    {activeProduct.category && (
                      <span className="font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20 shrink-0">
                        {activeProduct.category}
                      </span>
                    )}
                    <span className="text-rose-600 dark:text-rose-400 font-bold truncate">
                      STOCK: {formatPackedStock(availableStock, packingType, activeProduct.unit, false).toUpperCase()}
                    </span>
                  </div>
                )}
              </div>
              <div className="relative">
                <input
                  ref={productSearchRef}
                  value={productSearch}
                  autoComplete="off"
                  onChange={e => handleProductSearchChange(e.target.value)}
                  onFocus={e => e.target.select()}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                  onKeyDown={handleProductSearchKeyDown}
                  placeholder="Scan barcode or type item name..."
                  className="w-full px-3 py-1.5 min-h-[34px] border-2 border-rose-500/35 focus:border-rose-500 rounded-lg bg-input-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-rose-500/30 font-bold shadow-sm"
                />
                {showSuggestions && productSearch.trim().length > 0 && suggestions.length > 0 && (
                  <div className="absolute left-0 mt-1.5 w-full sm:min-w-[480px] md:min-w-[560px] max-w-[calc(100vw-2rem)] max-h-[380px] overflow-y-auto bg-card border-2 border-rose-500/35 rounded-lg shadow-2xl z-40 font-sans text-sm divide-y divide-border/50">
                    {suggestions.slice(0, 60).map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => handleSelectSuggestion(item)}
                        className={`w-full text-left px-4 py-2.5 hover:bg-secondary/60 flex items-center justify-between gap-3 transition-colors ${idx === suggestionIdx ? 'bg-primary/15 font-bold text-primary' : ''}`}
                        data-active={idx === suggestionIdx}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="truncate font-bold text-foreground text-sm">{item.displayName}</span>
                          <span className="text-[11px] tabular-nums font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20 flex-shrink-0">
                            GST {item.product.gstPercent ?? 0}%
                          </span>
                        </div>
                        <span className="tabular-nums text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/20 flex-shrink-0 font-bold">
                          {formatPackedStock(item.product?.stock ?? 0, item.packingType, item.product?.unit)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Godown Custom Navigable Dropdown */}
            <div className="w-full xl:w-28 xl:shrink-0 min-w-0 relative">
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-0.5 uppercase font-bold truncate">Godown</label>
              <div className="relative">
                <input
                  ref={godownInputRef as any}
                  type="text"
                  value={godown ? (godown.toLowerCase().startsWith("godown") ? godown : `Godown ${godown}`) : ""}
                  onChange={e => {
                    const val = e.target.value;
                    setGodown(val as Godown);
                    setShowGodownSuggestions(val.trim().length > 0);
                    setGodownSuggestionIdx(0);
                  }}
                  onFocus={e => {
                    const cleaned = String(godown || "").replace(/^godown\s*/i, "").trim().toLowerCase();
                    const curIdx = availableGodowns.findIndex(g => g.toLowerCase() === cleaned);
                    setGodownSuggestionIdx(curIdx >= 0 ? curIdx : 0);
                    e.target.select();
                  }}
                  onBlur={() => setTimeout(() => setShowGodownSuggestions(false), 200)}
                  onKeyDown={handleGodownKeyDown}
                  placeholder="Type to search Godown..."
                  className="w-full px-2 py-1.5 h-[34px] border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-rose-500 shadow-xs"
                />

                {showGodownSuggestions && String(godown || "").trim().length > 0 && filteredGodowns.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-card border border-border rounded-lg shadow-2xl z-30 tabular-nums text-xs divide-y divide-border/40 min-w-[200px]">
                    {filteredGodowns.map((g, idx) => {
                      const gTitle = g.toLowerCase().startsWith("godown") ? g : `Godown ${g}`;
                      const stockText = activeProduct?.godownStocks?.[g] !== undefined ? `(${activeProduct.godownStocks[g]} ${activeProduct.unit || "u"})` : "";
                      const isHighlighted = idx === godownSuggestionIdx;
                      return (
                        <button
                          key={g}
                          type="button"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => {
                            setGodown(g as Godown);
                            setShowGodownSuggestions(false);
                            if (unitInputRef.current) unitInputRef.current.focus();
                            else quantityInputRef.current?.focus();
                          }}
                          className={`w-full text-left px-3 py-2 hover:bg-secondary/70 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isHighlighted ? 'bg-primary/20 font-extrabold text-primary' : 'text-foreground'
                          }`}
                          data-active={isHighlighted}
                        >
                          <span className="font-bold truncate">{gTitle}</span>
                          {stockText && (
                            <span className="text-[10px] tabular-nums font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/20 shrink-0">
                              {stockText}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Quantity */}
            <div className="w-full xl:w-20 xl:shrink-0 min-w-0">
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-0.5 uppercase font-bold truncate">Qty</label>
              <input
                ref={quantityInputRef}
                type="number"
                inputMode="decimal"
                min="1"
                value={quantity}
                onChange={e => setQuantity(e.target.value)}
                onFocus={selectInputValueOnFocus}
                onKeyDown={e => {
                  if (isPlainEnter(e)) {
                    e.preventDefault();
                    if (transactionType === "grn") {
                      if (itemExpiryDateInputRef.current) itemExpiryDateInputRef.current.focus();
                      else handleAddItem();
                    } else if (rateInputRef.current) {
                      rateInputRef.current.focus();
                      rateInputRef.current.select();
                    } else if (itemExpiryDateInputRef.current) {
                      itemExpiryDateInputRef.current.focus();
                    } else {
                      handleAddItem();
                    }
                  }
                }}
                placeholder="Qty..."
                className="w-full px-2 py-1.5 h-[34px] border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
              />
            </div>

            {/* Buy Rate */}
            {transactionType !== "grn" && (
              <>
                <div className="w-full xl:w-24 xl:shrink-0 min-w-0">
                  <label className="block text-[10px] tabular-nums text-muted-foreground mb-0.5 uppercase font-bold truncate">Buy Rate</label>
                  <input
                    ref={rateInputRef}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    value={rate}
                    onChange={e => setRate(e.target.value)}
                    onFocus={selectInputValueOnFocus}
                    onKeyDown={e => {
                      if (isPlainEnter(e)) {
                        e.preventDefault();
                        if (itemExpiryDateInputRef.current) {
                          itemExpiryDateInputRef.current.focus();
                        } else {
                          handleAddItem();
                        }
                      }
                    }}
                    placeholder={activeProduct ? `MVR ${fmtAmount(activeProduct.buyPrice)}` : "Rate"}
                    className="w-full px-2 py-1.5 h-[34px] border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                  />
                </div>
                {/* Total Rate (editable — typing Total automatically back-calculates Buy Rate) */}
                {(() => {
                  const topLineTotal = (Number(quantity) || 0) * (Number(rate) || 0);
                  return (
                    <div className="w-full xl:w-24 xl:shrink-0 min-w-0">
                      <label className="block text-[10px] tabular-nums text-primary mb-0.5 uppercase font-bold truncate">Total Rate ({purchaseCurrency})</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Line Total Amount (${purchaseCurrency})`}
                        value={formatTopLineTotalDisplay(editingTopTotalRaw, topLineTotal)}
                        onFocus={(e) => {
                          setEditingTopTotalRaw(topLineTotal > 0 ? String(Number(topLineTotal.toFixed(2))) : "");
                          setTimeout(() => e.target.select(), 0);
                        }}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setEditingTopTotalRaw(raw);
                          const parsed = parseEditableAmountInput(raw);
                          if (parsed !== null && Number(quantity) > 0) {
                            const derived = deriveUnitRateFromSubTotal({ quantity, targetSubTotal: parsed });
                            if (derived !== null) {
                              setRate(formatEditableRateValue(derived));
                            }
                          }
                        }}
                        onBlur={() => {
                          if (editingTopTotalRaw !== null) handleCommitTopLineTotal(editingTopTotalRaw);
                        }}
                        onKeyDown={(e) => {
                          if (isPlainEnter(e)) {
                            e.preventDefault();
                            if (editingTopTotalRaw !== null) handleCommitTopLineTotal(editingTopTotalRaw);
                            if (itemExpiryDateInputRef.current) {
                              itemExpiryDateInputRef.current.focus();
                            } else {
                              handleAddItem();
                            }
                          } else if (e.key === "Escape") {
                            setEditingTopTotalRaw(null);
                          }
                        }}
                        placeholder="0.00"
                        className="w-full px-2 py-1.5 h-[34px] border border-primary/35 focus:border-primary rounded-lg bg-primary/10 focus:bg-input-background text-primary text-xs tabular-nums font-bold text-right shadow-inner focus:outline-none focus:ring-2 focus:ring-primary/25"
                        title="Editable Total Amount — type a total to automatically update Buy Rate"
                      />
                    </div>
                  );
                })()}
              </>
            )}

            {/* Fixed GST % Badge */}
            {transactionType !== "grn" && (
              <div className="w-full xl:w-20 xl:shrink-0 min-w-0">
                <label className="block text-[10px] tabular-nums text-primary mb-0.5 uppercase font-bold truncate">GST %</label>
                <div className="w-full px-2 py-1.5 h-[34px] border border-primary/25 rounded-lg bg-primary/10 text-primary text-xs tabular-nums font-bold flex items-center justify-between gap-1 shadow-sm">
                  <span className="shrink-0">{activeProduct ? (activeProduct.gstPercent ?? 0) : gstPercent}%</span>
                  <span className="text-[9px] opacity-75 font-sans uppercase shrink-0">Fixed</span>
                </div>
              </div>
            )}

            {/* Expiry */}
            <div className="w-full xl:w-32 xl:shrink-0 min-w-0">
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-0.5 uppercase font-bold truncate">Expiry</label>
              <DDMMYYYYDateInput
                inputRef={itemExpiryDateInputRef}
                allowClear
                value={itemExpiryDate}
                onChange={setItemExpiryDate}
                onEnterCommit={(committedIso, e) => {
                  e.preventDefault();
                  handleAddItem(undefined, committedIso);
                }}
                className="w-full px-1.5 py-1.5 h-[34px] border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
              />
            </div>

            <div className="col-span-2 sm:col-span-3 md:col-span-1 xl:w-auto flex items-center gap-1.5 xl:shrink-0">
              <button
                type="button"
                onClick={handleAddItem}
                data-purchase-add-item
                className={`flex-1 xl:flex-initial px-3 py-1.5 min-h-[34px] text-white rounded-lg text-xs tabular-nums font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
                  editingCartIdx !== null
                    ? "bg-amber-600 hover:bg-amber-700"
                    : "bg-rose-600 hover:bg-rose-700"
                }`}
              >
                {editingCartIdx !== null ? (
                  <>
                    <Edit size={14} className="shrink-0" />
                    <span>UPDATE #{editingCartIdx + 1}</span>
                  </>
                ) : (
                  "+ ADD LINE"
                )}
              </button>
              {editingCartIdx !== null && (
                <button
                  type="button"
                  onClick={handleCancelEditCartRow}
                  className="px-2.5 py-1.5 min-h-[34px] bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap"
                  title="Cancel editing row"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>

          {/* 3. CART ITEMS TABLE */}
          <div className="bg-card border border-border rounded-lg shadow-sm flex flex-col min-h-[205px]">
            <div className="px-3 py-1 bg-secondary/30 border-b border-border flex justify-between items-center gap-2 shrink-0 rounded-t-lg">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs tabular-nums text-foreground font-bold truncate">Purchase Items Acquisition Ledger</span>
                {cartItems.length > 0 && (
                  <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded bg-secondary text-[10px] font-medium text-muted-foreground border border-border/60 shrink-0">
                    Double-click any row to edit
                  </span>
                )}
              </div>
              <span className="text-xs tabular-nums font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/20 shrink-0">
                {cartItems.length} {cartItems.length === 1 ? "line" : "lines"} added
              </span>
            </div>
            
            <div className="overflow-auto lg:max-h-[calc(100dvh-22.5rem)] overscroll-x-contain">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-secondary/95">
                  <tr className="border-b border-border text-[10px] uppercase font-bold tabular-nums text-muted-foreground">
                    <th className="px-2 py-1.5 text-center w-10">SI No</th>
                    <th className="px-2 py-1.5 min-w-[220px]">Item Description</th>
                    <th className="px-2 py-1.5 text-center whitespace-nowrap">Godown</th>
                    <th className="px-2 py-1.5 text-center whitespace-nowrap">Packing</th>
                    <th className="px-2 py-1.5 text-center whitespace-nowrap">Expiry Date</th>
                    <th className="px-2 py-1.5 text-right whitespace-nowrap">Quantity</th>
                    {transactionType !== "grn" && <th className="px-2 py-1.5 text-right whitespace-nowrap">Rate</th>}
                    {transactionType !== "grn" && <th className="px-2 py-1.5 text-center whitespace-nowrap">GST %</th>}
                    {transactionType !== "grn" && <th className="px-2 py-1.5 text-right whitespace-nowrap">Total ({purchaseCurrency})</th>}
                    <th className="px-2 py-1.5 text-center w-16">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {cartItems.length === 0 ? (
                    <tr>
                      <td colSpan={transactionType === "grn" ? 7 : 10} className="px-4 py-8 text-center text-muted-foreground italic bg-secondary/5">
                        No items in purchase ledger. Use the input row above to add products.
                      </td>
                    </tr>
                  ) : (
                    cartItems.map((item, idx) => {
                      const prod = productById.get(item.productId)
                        || (item.productName ? productByLowerName.get(item.productName.toLowerCase().trim()) : undefined);
                      const effectiveProductId = prod?.id || item.productId || "";
                      const fallbackProductLabel = item.productName || prod?.name || item.productId || "Unknown Product";
                      const isEditingThisRow = editingCartIdx === idx;
                      const rowProductOptions = prod
                        ? productSelectOptions
                        : [{ value: effectiveProductId, label: fallbackProductLabel }, ...productSelectOptions];
                      const rowGodownOptions =
                        item.godown && !companyGodownsList.includes(item.godown)
                          ? [
                              {
                                value: item.godown,
                                label: item.godown.toLowerCase().startsWith("godown") ? item.godown : `Godown ${item.godown}`,
                              },
                              ...companyGodownSelectOptions,
                            ]
                          : companyGodownSelectOptions;
                      return (
                        <tr
                          key={idx}
                          onDoubleClick={(e) => {
                            if ((e.target as HTMLElement)?.closest("button")) return;
                            handleEditCartRow(idx);
                          }}
                          title="Double-click row to edit in top bar"
                          className={`transition-colors cursor-pointer ${
                            isEditingThisRow
                              ? "bg-amber-500/15 ring-1 ring-inset ring-amber-500/40"
                              : "hover:bg-secondary/20"
                          }`}
                        >
                          <td className="px-2 py-1 text-center font-mono font-bold text-muted-foreground">
                            {idx + 1}
                            {isEditingThisRow && (
                              <span className="block text-[8px] font-sans uppercase text-amber-600 dark:text-amber-400 font-extrabold">EDIT</span>
                            )}
                          </td>
                          <td className="px-2 py-1 min-w-[220px]">
                            <Select
                              openOnlyOnType
                              value={effectiveProductId}
                              title={prod ? `${prod.name} (${prod.category})` : fallbackProductLabel}
                              options={rowProductOptions}
                              onChange={e => handleUpdateCartItem(idx, { productId: e.target.value })}
                              className="w-full min-w-[210px] bg-secondary/25 font-bold text-foreground text-xs focus:bg-background border border-border/60 hover:border-border rounded px-2 py-0.5 cursor-pointer"
                            />
                          </td>
                          <td className="px-2 py-1 text-center">
                            <Select
                              openOnlyOnType
                              value={item.godown}
                              options={rowGodownOptions}
                              onChange={e => handleUpdateCartItem(idx, { godown: e.target.value as Godown })}
                              className="tabular-nums font-bold text-foreground text-xs bg-secondary/60 border border-border/80 rounded px-1.5 py-0.5 cursor-pointer"
                            />
                          </td>
                          <td className="px-2 py-1 text-center tabular-nums font-semibold text-muted-foreground text-xs">
                            {item.packingType || "Standard"}
                          </td>
                          <td className="px-2 py-1 text-center">
                            <DDMMYYYYDateInput
                              allowClear
                              wrapperClassName="w-28"
                              value={item.expiryDate || ""}
                              onChange={val => handleUpdateCartItem(idx, { expiryDate: val })}
                              onEnterCommit={(_iso, e) => {
                                e.preventDefault();
                                const nextEl = document.querySelector<HTMLInputElement>(`[data-purchase-cart-qty="${idx}"]`);
                                nextEl?.focus();
                                nextEl?.select?.();
                              }}
                              className="w-full px-1.5 py-0.5 text-center tabular-nums text-xs border border-transparent hover:border-border rounded bg-transparent"
                            />
                          </td>
                          <td className="px-2 py-1 text-right">
                            <div className="flex flex-col items-end">
                              <div className="flex items-center justify-end gap-1">
                                <input
                                  data-purchase-cart-qty={idx}
                                  type="number"
                                  min="0.001"
                                  step="any"
                                  value={item.quantity}
                                  onFocus={selectInputValueOnFocus}
                                  onChange={e => handleUpdateCartItem(idx, { quantity: Math.max(0.001, parseFloat(e.target.value) || 0) })}
                                  onKeyDown={e => {
                                    if (isPlainEnter(e)) {
                                      e.preventDefault();
                                      if (transactionType !== "grn") {
                                        const rateEl = document.querySelector<HTMLInputElement>(`[data-purchase-cart-rate="${idx}"]`);
                                        rateEl?.focus();
                                        rateEl?.select?.();
                                      } else {
                                        const nextQtyEl = document.querySelector<HTMLInputElement>(`[data-purchase-cart-qty="${idx + 1}"]`);
                                        if (nextQtyEl) {
                                          nextQtyEl.focus();
                                          nextQtyEl.select?.();
                                        } else {
                                          productSearchRef.current?.focus();
                                        }
                                      }
                                    }
                                  }}
                                  className="w-16 px-1.5 py-0.5 text-right tabular-nums font-bold bg-transparent border border-transparent hover:border-border rounded text-xs"
                                />
                                <span className="text-[10px] text-muted-foreground tabular-nums">{item.unit || prod?.unit || "units"}</span>
                              </div>
                              {Math.abs(getPackingMultiplier(item.packingType, prod?.unit) - 1) > 1e-6 && (
                                <span className="text-[9px] tabular-nums text-primary font-bold">
                                  (= {formatStockQty(item.quantity * getPackingMultiplier(item.packingType, prod?.unit), 3)} {prod?.unit || "kg"})
                                </span>
                              )}
                            </div>
                          </td>
                          {transactionType !== "grn" && (
                            <td className="px-2 py-1 text-right">
                              <input
                                data-purchase-cart-rate={idx}
                                type="number"
                                step="any"
                                min="0"
                                value={item.pricePerUnit}
                                onFocus={selectInputValueOnFocus}
                                onChange={e => handleUpdateCartItem(idx, { pricePerUnit: Math.max(0, parseFloat(e.target.value) || 0) })}
                                onKeyDown={e => {
                                  if (isPlainEnter(e)) {
                                    e.preventDefault();
                                    const nextQtyEl = document.querySelector<HTMLInputElement>(`[data-purchase-cart-qty="${idx + 1}"]`);
                                    if (nextQtyEl) {
                                      nextQtyEl.focus();
                                      nextQtyEl.select?.();
                                    } else {
                                      productSearchRef.current?.focus();
                                    }
                                  }
                                }}
                                className="w-20 px-1.5 py-0.5 text-right tabular-nums bg-transparent border border-transparent hover:border-border rounded text-xs"
                              />
                            </td>
                          )}
                          {transactionType !== "grn" && (
                            <td className="px-2 py-1 text-center">
                              <Select
                                openOnlyOnType
                                value={item.gstPercent !== undefined && item.gstPercent !== null ? item.gstPercent : (prod?.gstPercent ?? 0)}
                                onChange={e => handleUpdateCartItem(idx, { gstPercent: Number(e.target.value) })}
                                className="bg-transparent tabular-nums font-bold text-xs text-primary border border-transparent hover:border-border rounded px-1 py-0.5 cursor-pointer focus:outline-none"
                              >
                                <option value="0">0% GST</option>
                                <option value="5">5% GST</option>
                                <option value="8">8% GST</option>
                                <option value="12">12% GST</option>
                                <option value="18">18% GST</option>
                                <option value="28">28% GST</option>
                              </Select>
                            </td>
                          )}
                          {transactionType !== "grn" && (
                            <td className="px-2 py-1 text-right font-mono font-bold text-foreground whitespace-nowrap">
                              <input
                                type="text"
                                inputMode="decimal"
                                data-purchase-cart-total={idx}
                                aria-label={`Edit total for ${fallbackProductLabel}`}
                                value={
                                  editingLineTotal?.idx === idx
                                    ? editingLineTotal.raw
                                    : fmtAmount(item.grandTotal)
                                }
                                onDoubleClick={(e) => e.stopPropagation()}
                                onFocus={(e) => {
                                  setEditingLineTotal({ idx, raw: Number(item.grandTotal || 0).toFixed(2) });
                                  setTimeout(() => e.target.select(), 0);
                                }}
                                onChange={(e) => setEditingLineTotal({ idx, raw: e.target.value })}
                                onBlur={() => {
                                  if (editingLineTotal?.idx === idx) {
                                    handleUpdateCartItemTotal(idx, editingLineTotal.raw);
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (isPlainEnter(e)) {
                                    e.preventDefault();
                                    handleUpdateCartItemTotal(idx, editingLineTotal?.idx === idx ? editingLineTotal.raw : String(item.grandTotal || 0));
                                    (e.currentTarget as HTMLInputElement).blur();
                                  } else if (e.key === "Escape") {
                                    setEditingLineTotal(null);
                                  }
                                }}
                                className="w-24 px-1.5 py-0.5 text-right tabular-nums font-bold text-foreground bg-secondary/35 border border-border/70 hover:border-rose-500/50 focus:bg-background focus:border-rose-500 rounded text-xs focus:outline-none focus:ring-1 focus:ring-rose-500/30"
                                title="Click to edit line Total Amount (auto-adjusts Buy Rate)"
                              />
                            </td>
                          )}
                          <td className="px-2 py-1 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => handleEditCartRow(idx)}
                                className="p-1 hover:bg-amber-500/10 rounded text-amber-600 transition-colors cursor-pointer"
                                title="Edit Item (or double-click row)"
                              >
                                <Edit size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(idx)}
                                className="p-1 hover:bg-red-500/10 rounded text-red-500 transition-colors cursor-pointer"
                                title="Remove Item"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 4. BOTTOM ACTION & SUMMARY BAR */}
          {/* Natural document flow below the cart table so cart rows are never overlapped; lg:pr-[188px] clears floating Voice Bill trigger */}
          <div className="border border-border px-2.5 py-1.5 lg:pr-[188px] rounded-lg flex flex-wrap items-center justify-between gap-2 flex-shrink-0 bg-card">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <div>
                <span className="text-[9px] tabular-nums text-muted-foreground uppercase font-bold block">ITEMS</span>
                <span className="text-sm font-bold font-mono text-foreground">{cartItems.length} Lines</span>
              </div>
              {transactionType !== "grn" && (
                <>
                  <div>
                    <span className="text-[9px] tabular-nums text-muted-foreground uppercase font-bold block">SUB TOTAL</span>
                    <span className="text-sm font-bold font-mono text-foreground">{fmt(invoiceTotals.subTotal)}</span>
                  </div>
                  <div>
                    <span className="text-[9px] tabular-nums text-muted-foreground uppercase font-bold block">TAX GST</span>
                    <span className="text-sm font-bold font-mono text-muted-foreground">{fmt(invoiceTotals.tax)}</span>
                  </div>
                </>
              )}
              <div className="w-full sm:w-auto pt-1 sm:pt-0 border-t sm:border-t-0 sm:border-l border-border sm:pl-4">
                <span className="text-[9.5px] tabular-nums text-rose-600 dark:text-rose-400 uppercase font-extrabold block">
                  {transactionType === "grn" ? "TOTAL RECEIVED QTY" : `NET GRAND TOTAL (${purchaseCurrency})`}
                </span>
                <div className="flex items-baseline gap-2">
                  {transactionType === "grn" ? (
                    <span className="text-xl font-extrabold font-mono text-rose-600 dark:text-rose-400 tracking-tight">
                      {`${formatStockQty(cartItems.reduce((s, i) => s + (Number(i.quantity) || 0), 0), 3)} Units`}
                    </span>
                  ) : (
                    <div className="inline-flex items-center gap-1">
                      <span className="text-sm font-extrabold font-mono text-rose-600/80 dark:text-rose-400/80">
                        {purchaseCurrency === "USD" ? "$" : "MVR"}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        data-purchase-grand-total-input
                        disabled={cartItems.length === 0}
                        aria-label={`Edit Net Grand Total (${purchaseCurrency})`}
                        value={
                          editingGrandTotalRaw !== null
                            ? editingGrandTotalRaw
                            : fmtAmount(invoiceTotals.grandTotal)
                        }
                        onFocus={(e) => {
                          setEditingGrandTotalRaw(Number(invoiceTotals.grandTotal || 0).toFixed(2));
                          setTimeout(() => e.target.select(), 0);
                        }}
                        onChange={(e) => setEditingGrandTotalRaw(e.target.value)}
                        onBlur={() => {
                          if (editingGrandTotalRaw !== null) {
                            handleCommitInvoiceGrandTotal(editingGrandTotalRaw);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (isPlainEnter(e)) {
                            e.preventDefault();
                            if (editingGrandTotalRaw !== null) {
                              handleCommitInvoiceGrandTotal(editingGrandTotalRaw);
                            }
                            (e.currentTarget as HTMLInputElement).blur();
                          } else if (e.key === "Escape") {
                            setEditingGrandTotalRaw(null);
                          }
                        }}
                        title={
                          cartItems.length > 0
                            ? "Click to edit Net Grand Total directly (reconciles line amounts automatically)"
                            : "Add items first to edit Net Grand Total"
                        }
                        className="w-32 px-2 py-0.5 text-right text-lg font-extrabold font-mono text-rose-600 dark:text-rose-400 tracking-tight bg-rose-500/5 border border-rose-500/30 hover:border-rose-500/60 focus:bg-input-background focus:border-rose-500 rounded-md focus:outline-none focus:ring-2 focus:ring-rose-500/25 disabled:opacity-70 disabled:border-transparent disabled:bg-transparent disabled:cursor-default"
                      />
                    </div>
                  )}
                  {transactionType !== "grn" && purchaseCurrency === "USD" && (
                    <span className="text-xs tabular-nums font-bold text-muted-foreground">
                      (≈ MVR {(invoiceTotals.grandTotal * usdToMvrRate).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => { setCartItems([]); setEditingCartIdx(null); toast.info("Cleared purchase sheet."); }}
                className="px-3 py-1.5 min-h-[34px] bg-secondary border border-border hover:bg-secondary/80 text-foreground rounded-lg text-xs tabular-nums font-bold transition-colors cursor-pointer"
              >
                CLEAR
              </button>

              <button
                type="button"
                onClick={handleGenerateBill}
                disabled={submitting}
                className="flex-1 sm:flex-initial justify-center px-3.5 sm:px-5 py-1.5 min-h-[34px] bg-rose-600 hover:bg-rose-700 text-white tabular-nums text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <CircleCheck size={16} className="shrink-0" />{" "}
                <span>
                  {editingEntryId
                    ? `UPDATE #${editingInvoiceNo || "RECORD"}`
                    : "SAVE & EXECUTE PURCHASE VOUCHER"}
                </span>{" "}
                <span className="hidden sm:inline text-[9px] opacity-90 tabular-nums bg-[#0d1410]/30 px-1 py-0.5 rounded text-white">[CTRL+ENTER]</span>
              </button>
            </div>
          </div>

        </div>

      <AddPartnerModal isOpen={isModalOpen} onClose={handleCloseModal} onSave={handleSaveSupplier} type="Supplier" existingCustomers={customers} existingSuppliers={suppliers} />
      <AIPdfInvoiceModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        products={products}
        customers={customers}
        suppliers={suppliers}
        entries={entries}
        activeCompanyId={activeCompanyId}
        mode="purchase"
        transactionType={transactionType}
        onApplyToCart={({
          supplierId,
          partyName,
          supplierInvoiceNo: pdfSuppInvNo,
          date: pdfDate,
          dueDate: pdfDueDate,
          paymentType: pdfPaymentType,
          currency: pdfCurrency,
          notes,
          items,
        }) => {
          setViewMode("new");
          if (supplierId) {
            setSelectedSupplierId(supplierId);
            const sObj = suppliers.find(s => s && s.id === supplierId);
            if (sObj) setSupplierSearch(sObj.name);
          } else if (partyName) {
            setSelectedSupplierId("");
            setSupplierSearch(partyName);
          }
          if (pdfSuppInvNo) setSupplierInvoiceNo(pdfSuppInvNo);
          if (pdfDate) setDate(pdfDate);
          if (pdfDueDate) setDueDate(pdfDueDate);
          if (pdfPaymentType === "credit" || pdfPaymentType === "cash") {
            setPaymentType(pdfPaymentType);
          } else if (pdfPaymentType) {
            setPaymentType("credit");
          }
          if (pdfCurrency === "USD" || pdfCurrency === "MVR") {
            setPurchaseCurrency(pdfCurrency);
          }
          if (notes) setNote(notes);
          if (items && items.length > 0) {
            setCartItems(prev => [...prev, ...items]);
          }
          setIsPdfModalOpen(false);
          toast.success(`AI PDF Reader auto-filled ${items.length} item(s) into Purchase Cart. Review and confirm when ready.`);
        }}
      />
      <FloatingVoiceBillingWidget
        mode="purchase"
        transactionType={transactionType}
        screenTitle={pageTitle}
        activeCompanyId={activeCompanyId}
        products={products}
        suppliers={suppliers}
        godowns={companyGodownsList}
        onApplyToCart={({
          partyId,
          partyName,
          paymentType: voicePayType,
          supplierInvoiceNo: voiceSuppInv,
          currency: voiceCurrency,
          notes,
          items,
        }) => {
          setViewMode("new");
          if (partyId) {
            setSelectedSupplierId(partyId);
            const sObj = suppliers.find((s) => s && s.id === partyId);
            if (sObj) setSupplierSearch(sObj.name);
          } else if (partyName) {
            setSelectedSupplierId("");
            setSupplierSearch(partyName);
          }
          if (voiceSuppInv) {
            setSupplierInvoiceNo(voiceSuppInv);
          }
          if (voicePayType) {
            setPaymentType(voicePayType);
          }
          if (voiceCurrency === "USD" || voiceCurrency === "MVR") {
            setPurchaseCurrency(voiceCurrency);
          }
          if (notes) {
            setNote((prev) => (prev ? `${prev} | ${notes}` : notes));
          }
          if (items && items.length > 0) {
            setCartItems((prev) => [...prev, ...items]);
          }
          toast.success(`Added ${items.length} voice item(s) to ${pageTitle} cart!`);
        }}
      />
      {photoViewerState && (
        <DeliveryPhotoViewerModal
          photos={photoViewerState.photos}
          title={photoViewerState.title}
          onClose={() => setPhotoViewerState(null)}
        />
      )}
    </div>
  );
}


export default PurchasePage;
