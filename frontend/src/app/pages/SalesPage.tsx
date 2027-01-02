import React, { useState, useEffect, useMemo, useRef, Fragment } from "react";
import PaymentStamp from "../components/PaymentStamp";
import DeliveryItemsTable, { deliveryRowTint } from "../components/DeliveryItemsTable";
import DeliveryPhotoViewerModal from "../components/DeliveryPhotoViewerModal";
import { getEntryDeliveryPhotos, type EntryPhotoAttachment } from "../utils/deliveryPhotoUtils";
import { AlignLeft, Camera, Package, Warehouse, SlidersHorizontal, Search, Plus, Truck, RefreshCw, Printer, X, Trash2, Keyboard, Lock, Unlock, Ban, User, Edit, Filter, CircleCheck, ShoppingCart, History, ArrowLeft, Activity, CreditCard, Send, FileCheck, Loader2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import type { Godown, Category, Product, Customer, Supplier, InvoiceItem, StockEntry, Analytics, ProductSuggestionItem } from "../types";
import { getPackingMultiplier, formatPackedStock, formatStockQty } from "../packingUtils";
import {
  PRECONFIGURED_COMPANIES, getCompanyGodowns, getStockEntryGrandTotal, getExactPurchaseExpiryDate, computeProductGodownBatches, ALL_GODOWNS, getBestGodownForProduct, fmt, fmtAmount, getAvailableMasterUnits, getAvailableMasterCategories, getProductAllPackingTypes, getProductRecordedSellPrice, expandProductsToPackingSuggestions, getAvailablePackingTypesForUnit, formatDDMMYYYY, formatDocumentReference, addDaysToDate
} from "../utils/appUtils";
import {
  computeHeldStockSummary,
  getPullableDeliveryNotes,
  getPullableQuotations,
  getQuotationRefNo,
  getSalesBillHoldStatus,
  getUsedQuotationRefs,
  isQuotationBilled,
  isQuotationCancelled,
  normalizeHoldGodown,
  normalizePartnerNameKey,
} from "../utils/quotationHoldUtils";
import {
  DDMMYYYYDateInput
} from "../components/SharedWidgets";
import { getFirstCreatedLedgerName } from "../utils/masterLedgers";
import {
  SALES_PRICE_TIER_OPTIONS,
  computeSalesTierRate,
  divideSalesPriceBy108,
  formatDividedSalesPrice,
  getSalesPriceTierOption,
  normalizeSalesPriceTier,
  repriceSalesCartForTier,
  resolveMatchedProductSuggestion,
  resolveSalesLineBilling,
  type SalesPriceTierId,
} from "../utils/salesPriceUtils";
import {
  computeSalesCartGrandTotal,
  evaluateCustomerCreditLimit,
  type CustomerCreditLimitEvaluation,
} from "../utils/creditLimitUtils";
import CashBillingPaymentPanel from "../components/CashBillingPaymentPanel";
import {
  EMPTY_SPLIT_PAYMENT_INPUTS,
  PAYMENT_METHOD_LABELS,
  applyCashBillingAutofill,
  applyCashBillingSplitChange,
  getEntryCreditPaidAmount,
  getNormalizedEntryPayments,
  hydrateCashBillingPaymentState,
  isCashOnlyCustomerName,
  isCashSalesBillingMode,
  isSalesBillingCashLocked,
  parseSplitPaymentInputs,
  reconcileCashAutoTally,
  resolveBillingPayments,
  type CashBillingSplitMethod,
  type PaymentMethod,
  type SplitPaymentInputs,
} from "../utils/splitPaymentUtils";
import AddPartnerModal from "../components/AddPartnerModal";
import AIPdfInvoiceModal from "../components/AIPdfInvoiceModal";
import AIOrderSlipScannerModal from "../components/AIOrderSlipScannerModal";
import FloatingVoiceBillingWidget from "../components/FloatingVoiceBillingWidget";
import ViberShareInvoiceModal from "../components/ViberShareInvoiceModal";
import { openViberProtocol, sendInvoiceDirectToViber } from "../utils/viberDirect";
import {
  getStockTransferLegStatus,
  type StockTransferDestinationStatus,
  type StockTransferSourceStatus,
} from "../utils/stockTransferStatus";
import { clearDraft, useDraftRestoredNotice, useDraftState } from "../utils/useDraftState";
import { Select } from "../components/SearchableSelect";
import {
  formatTopLineTotalDisplay,
  getDefaultCreditDueDateIso,
  getLocalTodayIso,
  hasUnpostedSalesDraft,
} from "../utils/billingFormStateUtils";
import {
  HISTORY_RANGE_OPTIONS,
  filterHistoryByRange,
  formatHistoryTime,
  sortHistoryNewestFirst,
  type HistoryRangeFilter,
} from "../utils/historySortUtils";
import {
  buildSalesFormHydrationFromRecord,
  resolveFreshDeliveryNoteForConversion,
  resolveFreshQuotationForConversion,
} from "../utils/salesConversionUtils";
import {
  deriveUnitRateFromSubTotal,
  formatEditableRateValue,
  parseEditableAmountInput,
  recalculateLineFromGrandTotal,
  reconcileCartToTargetGrandTotal,
} from "../utils/billingTotalEditUtils";

function SalesPage({ products = [], customers = [], suppliers = [], entries = [], users, activeCompanyId = "fb_evening", onAddEntry, onUpdateEntry, onDeleteEntry, onCancelQuotation, onAddCustomer, isInvoiceOpen, paymentType, setPaymentType, onSalesCashLockChange, setPage, darkMode, setDarkMode, transactionType = "billing", onViewInvoice, activeEditRecord, setActiveEditRecord, onUpdateDeliveryStatus, onUpdateFinalDeliveryStatus, onUpdateStockTransferStatus, onUpdateDeliveryPhoto, viewMode: controlledViewMode, setViewMode: setControlledViewMode }: {
  activeCompanyId?: string;
  users?: { id: string; employeeName?: string; username: string; role: string }[];
  onUpdateEntry?: (id: string, updates: Partial<StockEntry> & Record<string, any>) => Promise<StockEntry | null>;
  onDeleteEntry?: (id: string) => Promise<boolean>;
  onCancelQuotation?: (quotationId: string) => Promise<boolean>;
  onUpdateDeliveryStatus?: (id: string, status: "delivered" | "not_delivered" | "", targetGodown?: string, targetProductId?: string, targetItemIndex?: number) => void;
  onUpdateFinalDeliveryStatus?: (id: string, status: "delivered" | "not_delivered") => void;
  onUpdateStockTransferStatus?: (id: string, patch: { sourceDeliveryStatus?: StockTransferSourceStatus; destinationReceiveStatus?: StockTransferDestinationStatus }) => void;
  onUpdateDeliveryPhoto?: (id: string, itemIndex: number, url: string) => void;
  products?: Product[];
  customers?: Customer[];
  suppliers?: Supplier[];
  entries?: StockEntry[];
  onAddEntry: (e: Omit<StockEntry, "id" | "invoiceNo" | "productId" | "godown" | "quantity" | "pricePerUnit"> & { productId?: string; godown?: Godown; quantity?: number; pricePerUnit?: number; items: InvoiceItem[]; subType?: string }) => Promise<StockEntry | null>;
  onAddCustomer: (c: Omit<Customer, "id">) => Promise<Customer | null>;
  isInvoiceOpen: boolean;
  paymentType: "cash" | "card" | "transfer" | "credit";
  setPaymentType: (t: "cash" | "card" | "transfer" | "credit") => void;
  onSalesCashLockChange?: (locked: boolean, message?: string) => void;
  setPage?: (page: string) => void;
  darkMode?: boolean;
  setDarkMode?: (dark: boolean) => void;
  transactionType?: "quotation" | "billing" | "delivery_note" | "credit_note" | "stock_transfer";
  onViewInvoice?: (invoice: StockEntry) => void;
  activeEditRecord?: any;
  setActiveEditRecord?: (rec: any) => void;
  viewMode?: "history" | "new";
  setViewMode?: React.Dispatch<React.SetStateAction<"history" | "new">>;
}) {
  // State preserver: unsaved form fields survive page switches and refreshes (see utils/useDraftState).
  const __draftScope = `sales.${activeCompanyId}.${transactionType}`;
  useDraftRestoredNotice(__draftScope, "bill", undefined, Boolean(activeEditRecord));
  const activeCompany = useMemo(() => {
    return PRECONFIGURED_COMPANIES.find(c => c && c.id === activeCompanyId) || PRECONFIGURED_COMPANIES[0];
  }, [activeCompanyId]);
  const isReadOnlyAll = activeCompanyId === "all";
  let pageTitle = "Sales Billing";
  let pageSub = "Generate standard sales invoice bills and update inventory/ledgers";
  let headerAccent = "border-l-4 border-l-emerald-500 pl-3";
  if (transactionType === "quotation") {
    pageTitle = "Sales Quotation";
    pageSub = "Create and print customer sales quotations — optional Hold Stock toggle lets you reserve qty when needed";
    headerAccent = "border-l-4 border-l-indigo-500 pl-3";
  } else if (transactionType === "delivery_note") {
    pageTitle = "Sales Delivery Note";
    pageSub = "Record dispatch of goods to customers (updates inventory stock only)";
    headerAccent = "border-l-4 border-l-cyan-500 pl-3";
  } else if (transactionType === "stock_transfer") {
    pageTitle = "Godown-to-Godown Stock Transfer";
    pageSub = "Transfer inventory stock directly from one Godown hub to another within your company";
    headerAccent = "border-l-4 border-l-purple-500 pl-3";
  } else if (transactionType === "credit_note") {
    pageTitle = "Sales Credit Note (Return)";
    pageSub = "Process sales return and issue credit note (returns stock to warehouse)";
    headerAccent = "border-l-4 border-l-orange-500 pl-3";
  }

  // View Mode: controlled from App or fallback to internal state
  // "Send via Viber": direct 1-click Viber launcher; modal opens only if customer has no saved number.
  const [viberShareInvoice, setViberShareInvoice] = useState<StockEntry | null>(null);
  const [viberLaunchingId, setViberLaunchingId] = useState<string | null>(null);
  const handleDirectViberSend = async (entry: StockEntry) => {
    if (viberLaunchingId) return;
    setViberLaunchingId(entry.id);
    try {
      const result = await sendInvoiceDirectToViber({
        invoice: entry,
        products,
        customers,
        activeCompanyId,
      });
      if (result.status === "needs_phone") {
        setViberShareInvoice(entry);
        return;
      }
      if (result.status === "sent_via_api") {
        toast.success(
          `Invoice PDF (${result.fileName || "PDF"}) sent directly to ${result.customerName} (${result.phone}) on Viber!`,
          { duration: 6000 }
        );
        return;
      }
      if (result.status === "shared_file") {
        toast.success(
          `Invoice PDF (${result.fileName || "PDF"}) handed to Viber share for ${result.customerName} (${result.phone}).`,
          { duration: 6000 }
        );
        return;
      }
      toast.success(
        result.pdfUrl
          ? `Viber opened for ${result.customerName} (${result.phone}) with invoice text & PDF link ready — press Enter (or Paste) to send.`
          : `Viber opened for ${result.customerName} (${result.phone}) with invoice text ready (copied to clipboard).`,
        {
          duration: 7000,
          action: result.viberUrl
            ? {
                label: "Open Viber",
                onClick: () => openViberProtocol(result.viberUrl),
              }
            : undefined,
        }
      );
    } finally {
      setViberLaunchingId(null);
    }
  };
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
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);

  const [godownsTick, setGodownsTick] = useState(0);

  useEffect(() => {
    const handleUpdate = () => setGodownsTick(prev => prev + 1);
    window.addEventListener("godowns_updated", handleUpdate);
    window.addEventListener("storage", handleUpdate);
    return () => {
      window.removeEventListener("godowns_updated", handleUpdate);
      window.removeEventListener("storage", handleUpdate);
    };
  }, []);

  const companyGodownsList = useMemo(() => {
    const list = getCompanyGodowns(activeCompanyId || localStorage.getItem("active_company_id") || "fb_evening");
    return (list && list.length > 0) ? list : ALL_GODOWNS;
  }, [activeCompanyId, godownsTick]);

  useEffect(() => {
    if (activeCompanyId === "all") {
      setViewMode("history");
    }
  }, [activeCompanyId]);

  const suppressPartnerOpenOnFocusRef = useRef(false);

  // Auto-focus first input cleanly without flashing dropdown suggestions open on mount
  useEffect(() => {
    if (viewMode === "new" && !isInvoiceOpen) {
      let notified = false;
      const focusFirstInput = () => {
        if (transactionType === "stock_transfer") {
          const target = sourceGodownInputRef.current || dateInputRef.current || salesPersonInputRef.current;
          if (target && document.activeElement !== target) {
            target.focus({ preventScroll: true });
          }
        } else {
          if (partnerInputRef.current) {
            if (document.activeElement !== partnerInputRef.current) {
              suppressPartnerOpenOnFocusRef.current = true;
              partnerInputRef.current.focus({ preventScroll: true });
              partnerInputRef.current.select();
              suppressPartnerOpenOnFocusRef.current = false;
            }
            setShowCustomerSuggestions(false);
            if (!notified) {
              notified = true;
              toast.info(`Please enter or select Customer Name for ${pageTitle}`, {
                id: "sales-partner-prompt",
              });
            }
          } else if (productSearchRef.current && document.activeElement !== productSearchRef.current) {
            productSearchRef.current.focus({ preventScroll: true });
          }
        }
      };

      const rafId = typeof window !== "undefined" ? window.requestAnimationFrame(focusFirstInput) : 0;
      return () => {
        if (typeof window !== "undefined") window.cancelAnimationFrame(rafId);
      };
    }
  }, [viewMode, transactionType, isInvoiceOpen]);

  const [historySearch, setHistorySearch] = useState("");
  const [historyPaymentFilter, setHistoryPaymentFilter] = useState("all");
  const [historyRange, setHistoryRange] = useState<HistoryRangeFilter>("all");

  const [selectedCustomerId, setSelectedCustomerId] = useDraftState(`${__draftScope}.selectedCustomerId`, "");
  const [salesPerson, setSalesPerson] = useDraftState(`${__draftScope}.salesPerson`, "");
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
      } catch {}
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
    return () => {
      cancelled = true;
    };
  }, [users, activeCompanyId]);

  const availableSalesPersonsList = useMemo(() => {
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

  const availableSalesPersons = useMemo(() => {
    return availableSalesPersonsList.map(u => u.name);
  }, [availableSalesPersonsList]);

  const filteredSalesPersonsList = useMemo(() => {
    if (!salesPerson.trim()) return availableSalesPersonsList;
    const q = salesPerson.trim().toLowerCase();
    return availableSalesPersonsList.filter(
      u => u.name.toLowerCase().includes(q) || u.role.toLowerCase().includes(q)
    );
  }, [availableSalesPersonsList, salesPerson]);

  const [showSalesPersonSuggestions, setShowSalesPersonSuggestions] = useState(false);
  const [salesPersonSuggestionIdx, setSalesPersonSuggestionIdx] = useState(0);

  const [date, setDate] = useDraftState(`${__draftScope}.date`, () => getLocalTodayIso());
  const [dueDate, setDueDate] = useDraftState(`${__draftScope}.dueDate`, () => getDefaultCreditDueDateIso(30));
  const [note, setNote] = useDraftState(`${__draftScope}.note`, "");
  // Sales-only invoice-level pricing tier (adds unique % onto Standard Buy Cost across all items in the invoice)
  const supportsSalesPriceTier = transactionType === "billing" || transactionType === "quotation";
  const [salesPriceTier, setSalesPriceTier] = useDraftState<SalesPriceTierId>(`${__draftScope}.salesPriceTier`, "none");
  const activePriceTier: SalesPriceTierId = supportsSalesPriceTier ? normalizeSalesPriceTier(salesPriceTier) : "none";
  const activePriceTierOption = useMemo(() => getSalesPriceTierOption(activePriceTier), [activePriceTier]);

  const resolveNormalSalesRate = (prod: Product, selPacking?: string, fallbackRate?: number): number => {
    const recRate = getProductRecordedSellPrice(prod, selPacking);
    if (recRate > 0) return recRate;
    if (typeof fallbackRate === "number" && fallbackRate > 0) return fallbackRate;
    return Number(prod.sellPrice || 0);
  };

  const resolveRateForSalesProduct = (
    prod: Product | null | undefined,
    selPacking?: string,
    fallbackNormalRate?: number,
    tierOverride?: SalesPriceTierId
  ) => {
    const tier = tierOverride ?? activePriceTier;
    const normalRate = prod ? resolveNormalSalesRate(prod, selPacking, fallbackNormalRate) : (fallbackNormalRate || 0);
    return computeSalesTierRate({
      product: prod,
      packingType: selPacking,
      tier,
      normalRate,
    });
  };

  const salesHistoryEntries = useMemo(() => {
    const filtered = (entries || [])
      .filter(e => {
        if (transactionType === "credit_note") {
          return (
            e.subType === "credit_note" ||
            e.subType === "sales_return" ||
            (e.invoiceNo && (e.invoiceNo.startsWith("CN") || e.invoiceNo.startsWith("CRN")))
          );
        }

        if (transactionType === "billing") {
          // Strictly REQUIRE e.type === "out" (ONLY Sales Bills!)
          if (e.type !== "out") return false;

          // Reject Quotations
          if (e.subType === "quotation" || e.subType === "sales-quotation" || (e.invoiceNo && e.invoiceNo.startsWith("QTN"))) {
            return false;
          }

          // Reject Standalone & Auto-generated Delivery Notes
          if (
            e.subType === "delivery_note" || 
            e.subType === "sales-delivery" || 
            (e.invoiceNo && (e.invoiceNo.startsWith("DN") || e.invoiceNo.startsWith("DLN"))) ||
            (e.note && e.note.includes("Auto-generated Delivery Note"))
          ) {
            return false;
          }

          // Reject Inter-Company Stock Transfers
          if (e.subType === "stock_transfer") {
            return false;
          }

          // Reject Physical Audit Stock Adjustments & Costing Inward Stock Syncs
          if (e.subType === "physical_stock" || e.subType === "physical_adjustment" || e.subType === "costing_inward") {
            return false;
          }

          // Include ALL remaining outbound sales invoices!
          return true;
        }

        if (transactionType === "delivery_note") {
          if (e.type !== "out") return false;
          if (e.subType === "billing" || e.subType === "sales") return false;
          return e.subType === "delivery_note" || e.subType === "sales-delivery" || (!!e.invoiceNo && (e.invoiceNo.startsWith("DN") || e.invoiceNo.startsWith("DLN")));
        }

        if (transactionType === "quotation") {
          if (e.type !== "out") return false;
          return e.subType === "quotation" || e.subType === "sales-quotation" || (e.invoiceNo && e.invoiceNo.startsWith("QTN"));
        }

        if (transactionType === "stock_transfer") {
          return e.subType === "stock_transfer";
        }

        return (e.subType === transactionType || e.subType === "billing") && e.type === "out";
      })
      .filter(e => {
        if (historyPaymentFilter !== "all") {
          const matchesDirect = (e.paymentType || "cash") === historyPaymentFilter;
          const matchesSplit = e.payments && e.payments.some(p => p.method === historyPaymentFilter && p.amount > 0);
          if (!matchesDirect && !matchesSplit) return false;
        }

        if (!historySearch.trim()) return true;
        const q = historySearch.toLowerCase();
        const matchesInv = e.invoiceNo?.toLowerCase().includes(q);
        const matchesPartner = e.partner?.toLowerCase().includes(q);
        const matchesNote = e.note?.toLowerCase().includes(q);
        const matchesRef =
          e.quotationNo?.toLowerCase().includes(q) ||
          e.deliveryNoteNo?.toLowerCase().includes(q) ||
          (e as any).partnerViberNumber?.toLowerCase().includes(q);
        const matchesItems = e.items?.some(item => {
          const prodName = item.productName || products.find(p => p && p.id === item.productId)?.name || "";
          return prodName.toLowerCase().includes(q);
        });
        return matchesInv || matchesPartner || matchesNote || matchesRef || matchesItems;
      });

    return sortHistoryNewestFirst(filterHistoryByRange(filtered, historyRange));
  }, [entries, transactionType, historySearch, historyPaymentFilter, historyRange, products]);

  const totalHistoryRevenue = useMemo(() => {
    return salesHistoryEntries.reduce((sum, e) => sum + getStockEntryGrandTotal(e), 0);
  }, [salesHistoryEntries]);
  
  // Cart Items State
  const [cartItems, setCartItems] = useDraftState<InvoiceItem[]>(`${__draftScope}.cartItems`, []);
  const [expandedHistoryRows, setExpandedHistoryRows] = useState<Record<string, boolean>>({});
  const toggleExpandRow = (id: string) => setExpandedHistoryRows(prev => ({ ...prev, [id]: !prev[id] }));

  // Pull Quotation, Quotation Hold Stock & Delivery Note State
  const [cashTendered, setCashTendered] = useDraftState(`${__draftScope}.cashTendered`, "");
  const [selectedPullQuotationId, setSelectedPullQuotationId] = useDraftState(`${__draftScope}.selectedPullQuotationId`, "");
  const [holdStock, setHoldStock] = useState<boolean>(false);
  const [cancellingQuotation, setCancellingQuotation] = useState<boolean>(false);
  const [selectedPullDeliveryNoteId, setSelectedPullDeliveryNoteId] = useDraftState(`${__draftScope}.selectedPullDeliveryNoteId`, "");
  const [selectedPullDeliveryNoteNo, setSelectedPullDeliveryNoteNo] = useDraftState(`${__draftScope}.selectedPullDeliveryNoteNo`, "");

  // Godown-to-Godown Stock Transfer State
  const [transferToGodown, setTransferToGodown] = useDraftState<string>(`${__draftScope}.transferToGodown`, "2");

  // AI Order Slip & Text Order Importer State
  const [isOrderSlipScannerOpen, setIsOrderSlipScannerOpen] = useState<boolean>(false);
  const [orderSlipInitialTab, setOrderSlipInitialTab] = useState<"image" | "text">("image");
  const [photoViewerState, setPhotoViewerState] = useState<{ photos: EntryPhotoAttachment[]; title?: string } | null>(null);
  // Strict Credit Limit Exceeded popup modal state
  const [creditLimitPopup, setCreditLimitPopup] = useState<CustomerCreditLimitEvaluation | null>(null);
  const lastAutoCreditPopupKeyRef = useRef<string>("");

  const handleConfirmOrderSlipScan = (data: {
    targetTransactionType?: "billing" | "quotation";
    customer?: Customer;
    customerSearchName?: string;
    customerPhone?: string;
    salesPerson?: string;
    paymentType?: "cash" | "credit" | "transfer" | "card" | "online" | "cheque";
    date?: string;
    reference?: string;
    poNumber?: string;
    invoiceNo?: string;
    items: Array<{
      productId: string;
      productName: string;
      quantity: number;
      packingType: string;
      unit?: string;
      pricePerUnit: number;
      gstPercent: number;
      gstAmount?: number;
      subTotal: number;
      grandTotal: number;
      godown?: string;
      expiryDate?: string;
      buyPrice?: number;
    }>;
  }) => {
    const resolvedPartnerName = data.customer?.name || data.customerSearchName || "";
    const targetMode = data.targetTransactionType;
    const shouldSwitchPage =
      Boolean(targetMode) &&
      ((targetMode === "quotation" && transactionType !== "quotation") ||
        (targetMode === "billing" && transactionType === "quotation"));

    if (shouldSwitchPage && setActiveEditRecord && setPage) {
      const handoffItems: InvoiceItem[] = data.items.map((it) => {
        const p = products.find((prod) => prod && prod.id === it.productId);
        const chosenGodown =
          it.godown && it.godown !== "1"
            ? (it.godown as Godown)
            : godown && godown !== "1"
            ? godown
            : companyGodownsList[0] || "A";
        const qtyVal = Math.max(0.001, Number(it.quantity) || 1);
        const rateVal = Math.max(0, Number(it.pricePerUnit) || (p ? Number(p.sellPrice || 0) : 0));
        const gstPct =
          it.gstPercent !== undefined && it.gstPercent !== null && !Number.isNaN(Number(it.gstPercent))
            ? Math.max(0, Number(it.gstPercent))
            : p && p.gstPercent !== undefined && p.gstPercent !== null
            ? Math.max(0, Number(p.gstPercent))
            : 0;
        const subVal =
          it.subTotal !== undefined && it.subTotal !== null && Number(it.subTotal) > 0
            ? Number(it.subTotal)
            : Math.round(qtyVal * rateVal * 100) / 100;
        const taxVal = Math.round(((subVal * gstPct) / 100) * 100) / 100;
        const grandVal =
          it.grandTotal !== undefined && it.grandTotal !== null && Number(it.grandTotal) > 0
            ? Number(it.grandTotal)
            : Math.round((subVal + taxVal) * 100) / 100;
        return {
          productId: it.productId,
          godown: chosenGodown,
          quantity: qtyVal,
          pricePerUnit: rateVal,
          packingType: it.packingType || (p ? p.unit : "Unit"),
          unit: it.unit || p?.unit || "kg",
          expiryDate: it.expiryDate || undefined,
          gstPercent: gstPct,
          subTotal: subVal,
          grandTotal: grandVal,
          buyPrice: Number(it.buyPrice ?? p?.buyPrice ?? 0),
        };
      });
      const slipRef = (data.reference || data.poNumber || "").trim();
      const handoffTotal = handoffItems.reduce((s, it) => s + Number(it.grandTotal || 0), 0);
      const normSwitchPay = data.paymentType === "online" ? "transfer" : data.paymentType;
      setActiveEditRecord({
        id: "",
        type: "out",
        subType: targetMode,
        __targetTransactionType: targetMode,
        date: data.date || date,
        partner: resolvedPartnerName,
        partnerPhone: data.customer?.phone || data.customerPhone || "",
        partnerViberNumber: data.customer?.viberNumber || data.customer?.phone || data.customerPhone || "",
        salesPerson: data.salesPerson || "",
        paymentType: normSwitchPay === "credit" ? "credit" : normSwitchPay === "card" ? "card" : normSwitchPay === "transfer" ? "transfer" : "cash",
        ...(targetMode === "billing" && (normSwitchPay === "card" || normSwitchPay === "transfer") && handoffTotal > 0
          ? { payments: [{ method: normSwitchPay, amount: Number(handoffTotal.toFixed(2)) }] }
          : {}),
        note: slipRef || (data.invoiceNo ? `Order Slip #${data.invoiceNo}` : ""),
        items: handoffItems,
      });
      setPage(targetMode === "quotation" ? "sales-quotation" : "sales-billing");
      return;
    }
    setViewMode("new");
    setIsAutoDefaultCashCustomer(false);
    userClearedCustomerRef.current = false;
    if (data.customer) {
      setSelectedCustomerId(data.customer.id);
      setCustomerSearch(data.customer.name);
      const custPhone =
        data.customer.viberNumber || data.customer.phone || data.customerPhone || "";
      if (custPhone) setCustomerViberNumber(custPhone);
    } else if (data.customerSearchName) {
      setCustomerSearch(data.customerSearchName);
      setSelectedCustomerId("");
      if (data.customerPhone) setCustomerViberNumber(data.customerPhone);
    }

    if (data.salesPerson) {
      setSalesPerson(data.salesPerson);
    }

    const newCartItems: InvoiceItem[] = data.items.map(it => {
      const p = products.find(prod => prod && prod.id === it.productId);
      const chosenGodown = (it.godown && it.godown !== "1")
        ? (it.godown as Godown)
        : (godown && godown !== "1")
        ? godown
        : (companyGodownsList[0] || "A");
      const qtyVal = Math.max(0.001, Number(it.quantity) || 1);
      const baseRateVal = Math.max(0, Number(it.pricePerUnit) || (p ? Number(p.sellPrice || 0) : 0));
      const itemPacking = it.packingType || (p ? p.unit : "Unit");
      const tierResolved =
        activePriceTier !== "none" && p
          ? resolveRateForSalesProduct(p, itemPacking, baseRateVal)
          : null;
      const rateVal = tierResolved ? tierResolved.rate : baseRateVal;
      const gstPct =
        it.gstPercent !== undefined && it.gstPercent !== null && !Number.isNaN(Number(it.gstPercent))
          ? Math.max(0, Number(it.gstPercent))
          : p && p.gstPercent !== undefined && p.gstPercent !== null
          ? Math.max(0, Number(p.gstPercent))
          : 0;
      const subVal =
        !tierResolved && it.subTotal !== undefined && it.subTotal !== null && Number(it.subTotal) > 0
          ? Number(it.subTotal)
          : Math.round(qtyVal * rateVal * 100) / 100;
      const taxVal = Math.round(((subVal * gstPct) / 100) * 100) / 100;
      const grandVal =
        !tierResolved && it.grandTotal !== undefined && it.grandTotal !== null && Number(it.grandTotal) > 0
          ? Number(it.grandTotal)
          : Math.round((subVal + taxVal) * 100) / 100;

      return {
        productId: it.productId,
        godown: chosenGodown,
        quantity: qtyVal,
        pricePerUnit: rateVal,
        packingType: itemPacking,
        unit: it.unit || p?.unit || "kg",
        expiryDate: it.expiryDate || undefined,
        gstPercent: gstPct,
        subTotal: subVal,
        grandTotal: grandVal,
        buyPrice: Number(it.buyPrice ?? p?.buyPrice ?? 0),
      };
    });

    if (data.paymentType) {
      const slipCashLocked = isSalesBillingCashLocked({
        transactionType,
        partnerName: resolvedPartnerName,
        editingEntry: currentEditingEntryRecord,
      }).locked;
      const normalizedPay =
        data.paymentType === "online" ? "transfer" : data.paymentType;
      if (transactionType === "billing" && (normalizedPay === "card" || normalizedPay === "transfer")) {
        setPaymentType("cash");
        const slipGrandTotal = newCartItems.reduce((s, it) => s + Number(it.grandTotal || 0), 0);
        setSplitPaymentInputs({
          ...EMPTY_SPLIT_PAYMENT_INPUTS,
          [normalizedPay]: slipGrandTotal > 0 ? slipGrandTotal.toFixed(2) : "",
        });
      } else if (normalizedPay === "credit" && slipCashLocked) {
        setPaymentType("cash");
        setSplitPaymentInputs({ ...EMPTY_SPLIT_PAYMENT_INPUTS });
      } else if (normalizedPay === "cash" || normalizedPay === "credit") {
        setPaymentType(normalizedPay);
        if (normalizedPay === "cash") {
          setSplitPaymentInputs({ ...EMPTY_SPLIT_PAYMENT_INPUTS });
        }
      }
    }

    if (data.date) {
      setDate(data.date);
    }

    const slipRef = (data.reference || data.poNumber || "").trim();
    if (slipRef) {
      setNote(prev => (prev ? `${prev} | Ref: ${slipRef}` : slipRef));
    } else if (data.invoiceNo) {
      setNote(prev => (prev ? `${prev} | Slip #${data.invoiceNo}` : `Order Slip #${data.invoiceNo}`));
    }

    setCartItems(newCartItems);
    setEditingCartIdx(null);
  };

  const usedQuotationRefs = useMemo(() => getUsedQuotationRefs(entries), [entries]);

  const companyQuotationEntries = useMemo(
    () => getPullableQuotations(entries, { activeCompanyId }),
    [entries, activeCompanyId]
  );

  const selectedPulledQuotation = useMemo(
    () =>
      companyQuotationEntries.find(
        (q) => q && (q.id === selectedPullQuotationId || q.invoiceNo === selectedPullQuotationId)
      ) || null,
    [companyQuotationEntries, selectedPullQuotationId]
  );

  const activeExcludeQuotationId =
    transactionType === "billing" || transactionType === "delivery_note"
      ? (selectedPulledQuotation?.id || selectedPullQuotationId || undefined)
      : undefined;

  const companyDeliveryNoteEntries = useMemo(
    () => getPullableDeliveryNotes(entries, { activeCompanyId }),
    [entries, activeCompanyId]
  );

  const handlePullQuotation = (quotationId: string) => {
    setSelectedPullQuotationId(quotationId);
    setSelectedPullDeliveryNoteId("");
    setSelectedPullDeliveryNoteNo("");
    if (!quotationId) return;

    const qtn = companyQuotationEntries.find(q => q && (q.id === quotationId || q.invoiceNo === quotationId));
    if (!qtn) {
      toast.error("Selected quotation not found.");
      return;
    }

    const qtnTier = normalizeSalesPriceTier((qtn as any).priceTier);
    const effectivePullTier: SalesPriceTierId = qtnTier !== "none" ? qtnTier : activePriceTier;
    if (supportsSalesPriceTier && qtnTier !== "none") {
      setSalesPriceTier(qtnTier);
    }

    if (qtn.items && qtn.items.length > 0) {
      const updatedItems = qtn.items.map(it => {
        const prod = products.find(p => p && (p.id === it.productId || p.name.toLowerCase().trim() === (it.name || "").toLowerCase().trim()));
        let rateVal = (it.pricePerUnit && Number(it.pricePerUnit) > 0) ? Number(it.pricePerUnit) : 0;
        if (effectivePullTier !== "none" && qtnTier === "none" && prod) {
          rateVal = resolveRateForSalesProduct(prod, it.packingType, rateVal, effectivePullTier).rate;
        } else if (rateVal === 0 && prod) {
          rateVal = resolveRateForSalesProduct(prod, it.packingType, undefined, effectivePullTier).rate;
        }

        let gstVal = 0;
        if (prod && prod.gstPercent !== undefined && prod.gstPercent !== null) {
          gstVal = Number(prod.gstPercent);
        } else if (it.gstPercent !== undefined && it.gstPercent !== null && Number(it.gstPercent) > 0) {
          gstVal = Number(it.gstPercent);
        }

        const qtyVal = Number(it.quantity) || 1;
        const subTotalVal = qtyVal * rateVal;
        const taxVal = subTotalVal * (gstVal / 100);
        const grandTotalVal = subTotalVal + taxVal;
        const chosenGodown = (!it.godown || it.godown === "1" || it.godown === "Godown 1") ? (companyGodownsList[0] || "A") : it.godown;

        return {
          ...it,
          godown: chosenGodown,
          pricePerUnit: rateVal,
          gstPercent: gstVal,
          subTotal: subTotalVal,
          grandTotal: grandTotalVal,
          unit: it.unit || prod?.unit || "kg",
          buyPrice: prod?.buyPrice || it.buyPrice || 0
        };
      });

      setCartItems(updatedItems);
    } else if (qtn.productId && qtn.quantity) {
      const prod = products.find(p => p && p.id === qtn.productId);
      let rateVal = (qtn.pricePerUnit && Number(qtn.pricePerUnit) > 0) ? Number(qtn.pricePerUnit) : 0;
      if (rateVal === 0 && prod) {
        const recRate = getProductRecordedSellPrice(prod, qtn.packingType);
        rateVal = recRate > 0 ? recRate : Number(prod.sellPrice || 0);
      }

      let gstVal = 0;
      if (prod && prod.gstPercent !== undefined && prod.gstPercent !== null) {
        gstVal = Number(prod.gstPercent);
      } else if (qtn.gstPercent !== undefined && qtn.gstPercent !== null && Number(qtn.gstPercent) > 0) {
        gstVal = Number(qtn.gstPercent);
      }

      const qtyVal = Number(qtn.quantity) || 1;
      const subVal = qtyVal * rateVal;
      const taxVal = subVal * (gstVal / 100);

      const singleItem: InvoiceItem = {
        productId: qtn.productId,
        godown: (!qtn.godown || qtn.godown === "1" || qtn.godown === "Godown 1") ? (companyGodownsList[0] || "A") : qtn.godown,
        quantity: qtyVal,
        pricePerUnit: rateVal,
        gstPercent: gstVal,
        subTotal: subVal,
        grandTotal: subVal + taxVal,
        unit: qtn.unit || prod?.unit || "kg",
        buyPrice: prod?.buyPrice || qtn.buyPrice || 0
      };
      setCartItems([singleItem]);
    }

    const matchedCust = customers.find(c => c.name.toLowerCase().trim() === (qtn.partner || "").toLowerCase().trim());
    if (matchedCust) {
      setSelectedCustomerId(matchedCust.id);
      setCustomerSearch(matchedCust.name);
    } else if (qtn.partner) {
      setCustomerSearch(qtn.partner);
    }

    const personName = qtn.salesPerson || qtn.purchasePerson || "";
    if (personName) {
      setSalesPerson(personName);
    }

    const qtnRef = qtn.invoiceNo || `QTN-${qtn.id.slice(0, 6)}`;
    setNote(
      transactionType === "delivery_note"
        ? `Dispatched from Quotation #${qtnRef}`
        : `Converted from Quotation #${qtnRef}`
    );

    toast.success(`Pulled Quotation #${qtnRef}! Loaded ${qtn.items?.length || 1} item(s), customer & Sales Person (${personName || "N/A"}).`);
  };

  const handleCancelSelectedQuotation = async (targetQtn?: StockEntry | null) => {
    const qtn = targetQtn || selectedPulledQuotation;
    if (!qtn) {
      toast.info("Select a quotation in Pull Quotation first to cancel it.");
      return;
    }
    const qRef = getQuotationRefNo(qtn);
    const holdWarning = qtn.holdStock
      ? "\n\nAll held product quantities from this quotation will be immediately released back for other billing."
      : "";
    if (!window.confirm(`Cancel Quotation #${qRef} (${qtn.partner || "Customer"})?${holdWarning}`)) {
      return;
    }
    if (!onCancelQuotation) {
      toast.error("Quotation cancellation handler is unavailable.");
      return;
    }
    setCancellingQuotation(true);
    try {
      const ok = await onCancelQuotation(qtn.id);
      if (
        ok &&
        selectedPullQuotationId &&
        (selectedPullQuotationId === qtn.id || selectedPullQuotationId === qtn.invoiceNo)
      ) {
        setSelectedPullQuotationId("");
        setCartItems([]);
        setSelectedCustomerId("");
        setCustomerSearch("");
        setNote("");
      }
    } finally {
      setCancellingQuotation(false);
    }
  };

  const handlePullDeliveryNote = (deliveryNoteId: string) => {
    setSelectedPullDeliveryNoteId(deliveryNoteId);
    setSelectedPullQuotationId("");
    if (!deliveryNoteId) {
      setSelectedPullDeliveryNoteNo("");
      return;
    }

    const dNote =
      companyDeliveryNoteEntries.find(d => d && (d.id === deliveryNoteId || d.invoiceNo === deliveryNoteId)) ||
      (entries || []).find(d => d && (d.id === deliveryNoteId || d.invoiceNo === deliveryNoteId));
    if (!dNote) {
      toast.error("Selected Delivery Note not found.");
      return;
    }

    const dRef = dNote.invoiceNo || `DN-${dNote.id.slice(0, 6)}`;
    setSelectedPullDeliveryNoteNo(dRef);

    if (dNote.items && dNote.items.length > 0) {
      const updatedItems = dNote.items.map(it => {
        const prod = products.find(p => p && (p.id === it.productId || p.name.toLowerCase().trim() === (it.name || "").toLowerCase().trim()));
        
        // 1. Resolve Rate / Unit Price from active Sales Price Tier or normal product sell price
        let rateVal = (it.pricePerUnit && Number(it.pricePerUnit) > 0) ? Number(it.pricePerUnit) : 0;
        if (activePriceTier !== "none" && prod) {
          rateVal = resolveRateForSalesProduct(prod, it.packingType, rateVal).rate;
        } else if (rateVal === 0 && prod) {
          const recRate = getProductRecordedSellPrice(prod, it.packingType);
          rateVal = recRate > 0 ? recRate : Number(prod.sellPrice || 0);
        }

        // 2. Resolve GST % from Item Creation / Master Product
        let gstVal = 0;
        if (prod && prod.gstPercent !== undefined && prod.gstPercent !== null) {
          gstVal = Number(prod.gstPercent);
        } else if (it.gstPercent !== undefined && it.gstPercent !== null && Number(it.gstPercent) > 0) {
          gstVal = Number(it.gstPercent);
        }

        const qtyVal = Number(it.quantity) || 1;
        const subTotalVal = qtyVal * rateVal;
        const taxVal = subTotalVal * (gstVal / 100);
        const grandTotalVal = subTotalVal + taxVal;
        const chosenGodown = (!it.godown || it.godown === "1" || it.godown === "Godown 1") ? (companyGodownsList[0] || "A") : it.godown;

        return {
          ...it,
          godown: chosenGodown,
          pricePerUnit: rateVal,
          gstPercent: gstVal,
          subTotal: subTotalVal,
          grandTotal: grandTotalVal,
          unit: it.unit || prod?.unit || "kg",
          buyPrice: prod?.buyPrice || it.buyPrice || 0
        };
      });

      setCartItems(updatedItems);
    } else if (dNote.productId && dNote.quantity) {
      const prod = products.find(p => p && p.id === dNote.productId);
      
      let rateVal = (dNote.pricePerUnit && Number(dNote.pricePerUnit) > 0) ? Number(dNote.pricePerUnit) : 0;
      if (rateVal === 0 && prod) {
        const recRate = getProductRecordedSellPrice(prod, dNote.packingType);
        rateVal = recRate > 0 ? recRate : Number(prod.sellPrice || 0);
      }

      let gstVal = 0;
      if (prod && prod.gstPercent !== undefined && prod.gstPercent !== null) {
        gstVal = Number(prod.gstPercent);
      } else if (dNote.gstPercent !== undefined && dNote.gstPercent !== null && Number(dNote.gstPercent) > 0) {
        gstVal = Number(dNote.gstPercent);
      }

      const qtyVal = Number(dNote.quantity) || 1;
      const subVal = qtyVal * rateVal;
      const taxVal = subVal * (gstVal / 100);

      const singleItem: InvoiceItem = {
        productId: dNote.productId,
        godown: (!dNote.godown || dNote.godown === "1" || dNote.godown === "Godown 1") ? (companyGodownsList[0] || "A") : dNote.godown,
        quantity: qtyVal,
        pricePerUnit: rateVal,
        gstPercent: gstVal,
        subTotal: subVal,
        grandTotal: subVal + taxVal,
        unit: dNote.unit || prod?.unit || "kg",
        buyPrice: prod?.buyPrice || dNote.buyPrice || 0
      };
      setCartItems([singleItem]);
    }

    const matchedCust = customers.find(c => c.name.toLowerCase().trim() === (dNote.partner || "").toLowerCase().trim());
    if (matchedCust) {
      setSelectedCustomerId(matchedCust.id);
      setCustomerSearch(matchedCust.name);
    } else if (dNote.partner) {
      setCustomerSearch(dNote.partner);
    }

    const dPersonName = dNote.salesPerson || dNote.purchasePerson || "";
    if (dPersonName) {
      setSalesPerson(dPersonName);
    }

    setNote(`Converted from Delivery Note #${dRef}`);

    toast.success(`Pulled Delivery Note #${dRef}! Loaded ${dNote.items?.length || 1} item(s), customer & Sales Person (${dPersonName || "N/A"}).`);
  };

  // Product Fields state (persisted in draft so unposted inputs survive page switches; cleared ONLY when posted)
  const [productId, setProductId] = useDraftState(`${__draftScope}.item.productId`, "");
  const [godown, setGodown] = useDraftState<Godown>(`${__draftScope}.item.godown`, "");
  const [selectedUnit, setSelectedUnit] = useDraftState(`${__draftScope}.item.selectedUnit`, "kg");
  const [quantity, setQuantity] = useDraftState(`${__draftScope}.item.quantity`, "");
  const [rate, setRate] = useDraftState(`${__draftScope}.item.rate`, "");
  const [customPrice, setCustomPrice] = useDraftState(`${__draftScope}.item.customPrice`, "");
  const [isCustomPriceConverted, setIsCustomPriceConverted] = useState(false);
  const isCustomPriceConvertedRef = useRef(false);
  const latestCustomPriceRef = useRef<{ value: string; converted: boolean }>({ value: customPrice, converted: false });
  const [gstPercent, setGstPercent] = useDraftState<number>(`${__draftScope}.item.gstPercent`, 12);
  const [itemExpiryDate, setItemExpiryDate] = useDraftState(`${__draftScope}.item.itemExpiryDate`, "");
  const [packingType, setPackingType] = useDraftState(`${__draftScope}.item.packingType`, "");
  const [discountVal, setDiscountVal] = useDraftState(`${__draftScope}.discountVal`, "");
  const [discountType, setDiscountType] = useDraftState<"flat" | "percent">(`${__draftScope}.discountType`, "flat");

  // Search autocomplete state
  const [productSearch, setProductSearch] = useDraftState(`${__draftScope}.item.productSearch`, "");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestionIdx, setSuggestionIdx] = useState(0);

  // Customer autocomplete search state & direct Viber number (especially for Cash walk-in invoices)
  // In Cash Sales Billing, default Customer Name to "CASH" for fast counter checkout.
  const isFreshCashBilling = transactionType === "billing" && paymentType === "cash";
  const [customerSearch, setCustomerSearch] = useDraftState(
    `${__draftScope}.customerSearch`,
    isFreshCashBilling ? "CASH" : ""
  );
  const [isAutoDefaultCashCustomer, setIsAutoDefaultCashCustomer] = useState<boolean>(
    () => isFreshCashBilling && (!customerSearch || customerSearch.trim().toUpperCase() === "CASH")
  );
  const userClearedCustomerRef = useRef<boolean>(false);
  const [customerViberNumber, setCustomerViberNumber] = useDraftState(`${__draftScope}.customerViberNumber`, "");
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);
  const [customerSuggestionIdx, setCustomerSuggestionIdx] = useState(0);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Direct 3-method split payment state (ONLY active in Sales Billing in Cash mode)
  const [splitPaymentInputs, setSplitPaymentInputs] = useDraftState<SplitPaymentInputs>(`${__draftScope}.splitPaymentInputs`, {
    ...EMPTY_SPLIT_PAYMENT_INPUTS,
  });
  const [cashManuallyEdited, setCashManuallyEdited] = useState(false);
  // In-place editing state so editing a posted bill updates that exact bill instead of creating a duplicate
  const [editingEntryId, setEditingEntryId] = useDraftState<string>(`${__draftScope}.editingEntryId`, "");
  const [editingInvoiceNo, setEditingInvoiceNo] = useDraftState<string>(`${__draftScope}.editingInvoiceNo`, "");
  // Auto-refresh 6-hour Sales Bill stock holds every 60s so expired holds release live without reload
  const [holdClockTick, setHoldClockTick] = useState<number>(() => Date.now());
  useEffect(() => {
    const intervalId = window.setInterval(() => setHoldClockTick(Date.now()), 60_000);
    return () => window.clearInterval(intervalId);
  }, []);
  const heldStockSummary = useMemo(
    () =>
      computeHeldStockSummary(entries, products, {
        excludeQuotationId: activeExcludeQuotationId,
        excludeEntryId: editingEntryId || undefined,
        fallbackGodown: companyGodownsList[0] || "A",
        activeCompanyId,
        nowMs: holdClockTick,
      }),
    [entries, products, activeExcludeQuotationId, editingEntryId, companyGodownsList, activeCompanyId, holdClockTick]
  );
  // Double-click cart row editing state (active across Quotation, Billing, Delivery Note, Stock Transfer, Credit Note)
  const [editingCartIdx, setEditingCartIdx] = useState<number | null>(null);
  const [editingTopTotalRaw, setEditingTopTotalRaw] = useState<string | null>(null);
  const [editingLineTotal, setEditingLineTotal] = useState<{ idx: number; raw: string } | null>(null);
  const [editingGrandTotalRaw, setEditingGrandTotalRaw] = useState<string | null>(null);
  const skipAutoBatchResetRef = useRef(false);
  const isCashSalesBilling = isCashSalesBillingMode(transactionType, paymentType);

  useEffect(() => {
    if (!isCashSalesBilling) {
      setCashManuallyEdited(false);
      setSplitPaymentInputs({ ...EMPTY_SPLIT_PAYMENT_INPUTS });
    }
  }, [isCashSalesBilling]);

  const handleCloseModal = () => {
    setIsModalOpen(false);
  };

  // Focus Refs
  const categoryInputRef = useRef<HTMLInputElement>(null);
  const sourceGodownInputRef = useRef<HTMLInputElement>(null);
  const destGodownInputRef = useRef<HTMLInputElement>(null);
  const partnerInputRef = useRef<HTMLInputElement>(null);
  const viberNumberInputRef = useRef<HTMLInputElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const salesPersonInputRef = useRef<HTMLInputElement>(null);
  const noteInputRef = useRef<HTMLInputElement>(null);
  const dueDateInputRef = useRef<HTMLInputElement>(null);
  const productSearchRef = useRef<HTMLInputElement>(null);
  const godownInputRef = useRef<HTMLInputElement>(null);
  const unitInputRef = useRef<HTMLInputElement>(null);
  const packingTypeInputRef = useRef<any>(null);
  const quantityInputRef = useRef<HTMLInputElement>(null);
  const rateInputRef = useRef<HTMLInputElement>(null);
  const customPriceInputRef = useRef<HTMLInputElement>(null);
  const gstPercentInputRef = useRef<HTMLInputElement>(null);
  const discountInputRef = useRef<HTMLInputElement>(null);
  const itemExpiryDateInputRef = useRef<HTMLInputElement>(null);

  // Dropdown container refs & programmatic-focus guards so mobile touch scrolling/taps never drop selections
  const customerDropdownWrapRef = useRef<HTMLDivElement>(null);
  const salesPersonDropdownWrapRef = useRef<HTMLDivElement>(null);
  const productDropdownWrapRef = useRef<HTMLDivElement>(null);
  const godownDropdownWrapRef = useRef<HTMLDivElement>(null);
  const suppressProductOpenOnFocusRef = useRef(false);

  const isCoarseTouchPointer = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches;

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
  const [godownSearch, setGodownSearch] = useState("");

  // Packing Type suggestions state
  const [showPackingSuggestions, setShowPackingSuggestions] = useState(false);
  const [packingSuggestionIdx, setPackingSuggestionIdx] = useState(0);

  // Reliable outside-tap closing for all custom autocomplete dropdowns (works smoothly on iOS/Android touch scroll)
  useEffect(() => {
    if (!showCustomerSuggestions && !showSalesPersonSuggestions && !showSuggestions && !showGodownSuggestions) {
      return;
    }
    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (showCustomerSuggestions && !customerDropdownWrapRef.current?.contains(target)) {
        setShowCustomerSuggestions(false);
      }
      if (showSalesPersonSuggestions && !salesPersonDropdownWrapRef.current?.contains(target)) {
        setShowSalesPersonSuggestions(false);
      }
      if (showSuggestions && !productDropdownWrapRef.current?.contains(target)) {
        setShowSuggestions(false);
      }
      if (showGodownSuggestions && !godownDropdownWrapRef.current?.contains(target)) {
        setShowGodownSuggestions(false);
        setGodownSearch("");
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () => document.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, [showCustomerSuggestions, showSalesPersonSuggestions, showSuggestions, showGodownSuggestions]);

  // Ensure Stock Transfer always starts with a valid Source Godown (FROM) and a distinct Destination Godown (TO)
  useEffect(() => {
    if (transactionType !== "stock_transfer") return;
    if (!companyGodownsList || companyGodownsList.length === 0) return;
    const validSource = godown && companyGodownsList.includes(godown) ? godown : companyGodownsList[0];
    if (validSource !== godown) {
      setGodown(validSource);
    }
    if (!transferToGodown || !companyGodownsList.includes(transferToGodown) || transferToGodown === validSource) {
      const nextTarget = companyGodownsList.find(g => g !== validSource) || validSource;
      if (nextTarget !== transferToGodown) {
        setTransferToGodown(nextTarget);
      }
    }
  }, [transactionType, companyGodownsList, godown, transferToGodown]);

  // Clear ALL Sales form input boxes cleanly — called when a bill is posted (or when explicitly exiting edit mode)
  const clearSalesForm = () => {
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
    if (transactionType !== "stock_transfer") {
      setGodown("");
    }
    setGodownSearch("");
    setItemExpiryDate("");
    setPackingType("");
    setSelectedUnit("kg");
    setGstPercent(12);
    setSelectedCategory("ALL");
    setQuantity("");
    setRate("");
    setCustomPrice("");
    setIsCustomPriceConverted(false);
    isCustomPriceConvertedRef.current = false;
    latestCustomPriceRef.current = { value: "", converted: false };
    setNote("");
    setDate(getLocalTodayIso());
    setDueDate(getDefaultCreditDueDateIso(30));
    setDiscountVal("");
    setDiscountType("flat");
    setSalesPriceTier("none");
    setSalesPerson("");
    setSelectedCustomerId("");
    const resetToCashDefault = transactionType === "billing" && paymentType === "cash";
    setCustomerSearch(resetToCashDefault ? "CASH" : "");
    setIsAutoDefaultCashCustomer(resetToCashDefault);
    userClearedCustomerRef.current = false;
    setCustomerViberNumber("");
    setSelectedPullQuotationId("");
    setHoldStock(false);
    setSelectedPullDeliveryNoteId("");
    setSelectedPullDeliveryNoteNo("");
    setSplitPaymentInputs({ ...EMPTY_SPLIT_PAYMENT_INPUTS });
    setCashManuallyEdited(false);
    setCashTendered("");
    setShowCustomerSuggestions(false);
    setShowSalesPersonSuggestions(false);
    setShowSuggestions(false);
    setShowGodownSuggestions(false);
    setShowCategorySuggestions(false);
    setShowUnitSuggestions(false);
    setShowGstSuggestions(false);
    setShowPackingSuggestions(false);
  };

  const hasUnpostedDraft = useMemo(
    () =>
      hasUnpostedSalesDraft({
        editingEntryId,
        transactionType,
        paymentType,
        cartLength: cartItems.length,
        customerSearch,
        isAutoDefaultCashCustomer,
        customerViberNumber,
        salesPerson,
        note,
        discountVal,
        salesPriceTier,
        selectedPullQuotationId,
        selectedPullDeliveryNoteId,
        productSearch,
        godown,
        quantity,
        rate,
        customPrice,
        itemExpiryDate,
      }),
    [
      editingEntryId,
      transactionType,
      paymentType,
      cartItems.length,
      customerSearch,
      isAutoDefaultCashCustomer,
      customerViberNumber,
      salesPerson,
      note,
      discountVal,
      salesPriceTier,
      selectedPullQuotationId,
      selectedPullDeliveryNoteId,
      productSearch,
      godown,
      quantity,
      rate,
      customPrice,
      itemExpiryDate,
    ]
  );

  // Return to the Sales entry console without wiping an unposted draft bill.
  // Inputs are cleared ONLY when a bill is posted (or when explicitly exiting edit mode of a posted bill).
  const handleStartNew = () => {
    if (editingEntryId) {
      clearSalesForm();
    }
    setViewMode("new");
  };

  useEffect(() => {
    handleStartNewRef.current = handleStartNew;
  });

  // Synchronize clicked activeEditRecord (edit-in-place or Quotation/DN/Order-Slip conversion) into input fields & cart items
  useEffect(() => {
    if (!activeEditRecord) return;
    const getLocalToday = () => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };

    const hydrated = buildSalesFormHydrationFromRecord({
      record: activeEditRecord,
      transactionType,
      products,
      customers,
      companyGodownsList,
      todayIso: getLocalToday(),
    });
    if (!hydrated.shouldApply) return;

    if (hydrated.cartItems.length > 0) {
      setCartItems(hydrated.cartItems);
    }

    // Clear any leftover half-typed line item or row-edit state from a previous draft
    setEditingCartIdx(null);
    setProductId("");
    setProductSearch("");
    setQuantity("");
    setRate("");
    setEditingTopTotalRaw(null);
    setCustomPrice("");
    setIsCustomPriceConverted(false);
    isCustomPriceConvertedRef.current = false;
    latestCustomPriceRef.current = { value: "", converted: false };

    setIsAutoDefaultCashCustomer(false);
    userClearedCustomerRef.current = false;
    setSelectedCustomerId(hydrated.selectedCustomerId);
    setCustomerSearch(hydrated.customerSearch);
    setCustomerViberNumber(hydrated.customerViberNumber);
    setSalesPerson(hydrated.salesPerson);
    if (supportsSalesPriceTier) {
      setSalesPriceTier(hydrated.salesPriceTier);
    }
    setDiscountVal(hydrated.discountVal);
    setDiscountType(hydrated.discountType);

    if (hydrated.date) setDate(hydrated.date);
    if (hydrated.dueDate) setDueDate(hydrated.dueDate);

    if (hydrated.paymentType) {
      setPaymentType(hydrated.paymentType);
    }
    if (hydrated.resetCashManualEdit) {
      setCashManuallyEdited(false);
    }
    if (hydrated.splitInputs) {
      setSplitPaymentInputs(hydrated.splitInputs);
    }

    if (transactionType === "quotation" && hydrated.isQuotation) {
      setHoldStock(Boolean(activeEditRecord.holdStock));
    }

    setEditingEntryId(hydrated.editingEntryId);
    setEditingInvoiceNo(hydrated.editingInvoiceNo);
    setSelectedPullQuotationId(hydrated.selectedPullQuotationId);
    setSelectedPullDeliveryNoteId(hydrated.selectedPullDeliveryNoteId);
    setSelectedPullDeliveryNoteNo(hydrated.selectedPullDeliveryNoteNo);
    if (transactionType === "stock_transfer") {
      if (hydrated.fromGodown) setGodown(hydrated.fromGodown as Godown);
      if (hydrated.targetGodown) setTransferToGodown(hydrated.targetGodown);
    }
    setNote(hydrated.note);
    setViewMode("new");

    // Clear activeEditRecord after applying so it does not persist to unrelated future navigations.
    // Always clean up the timer on unmount/re-run so a previous page can never wipe a fresh handoff.
    if (setActiveEditRecord) {
      const clearTimer = setTimeout(() => {
        setActiveEditRecord(null);
      }, 50);
      return () => clearTimeout(clearTimer);
    }
  }, [activeEditRecord, transactionType]);

  // Active details
  const activeCustomer = useMemo(() => {
    if (selectedCustomerId === "NEW_PARTNER") return null;
    if (selectedCustomerId) {
      return customers.find(c => c && c.id === selectedCustomerId) || null;
    }
    if (customerSearch && customerSearch.trim()) {
      return customers.find(c => c && c.name.toLowerCase().trim() === customerSearch.toLowerCase().trim()) || null;
    }
    return null;
  }, [selectedCustomerId, customerSearch, customers]);

  // Same company (active branch + selected customer/company) quotations and delivery notes only in Billing
  const billingCustomerFilterName = (activeCustomer?.name || customerSearch || "").trim();

  const currentEditingEntryRecord = useMemo(
    () => (editingEntryId ? (entries || []).find((e) => e && e.id === editingEntryId) || null : null),
    [editingEntryId, entries]
  );

  // Keep Cash Sales Billing defaulted to "CASH" when customer is empty (new bill),
  // and auto-clear the auto-default "CASH" if the user switches to Credit billing.
  useEffect(() => {
    if (transactionType !== "billing" || editingEntryId || activeEditRecord) return;
    if (paymentType === "cash") {
      if (!selectedCustomerId && !customerSearch.trim() && !userClearedCustomerRef.current) {
        setCustomerSearch("CASH");
        setIsAutoDefaultCashCustomer(true);
      }
    } else if (paymentType === "credit") {
      if (isAutoDefaultCashCustomer && customerSearch.trim().toUpperCase() === "CASH") {
        setCustomerSearch("");
        setSelectedCustomerId("");
        setIsAutoDefaultCashCustomer(false);
        userClearedCustomerRef.current = false;
      }
    }
  }, [transactionType, paymentType, editingEntryId, activeEditRecord, selectedCustomerId, customerSearch, isAutoDefaultCashCustomer]);

  // Cash-only lock: Customer "CASH" (and walk-in cash customers) can only be billed as Cash,
  // and posted Cash invoices can edit products/qty/rates/splits but can NEVER be switched to Credit.
  // Note: While "CASH" is only the auto-default on a fresh new bill, allow 1-click switching to Credit
  // (which automatically clears the auto-default "CASH" so a credit customer can be chosen).
  const cashOnlyLock = useMemo(
    () =>
      isAutoDefaultCashCustomer && !currentEditingEntryRecord
        ? { locked: false, reason: null, message: "" }
        : isSalesBillingCashLocked({
            transactionType,
            partnerName: billingCustomerFilterName,
            editingEntry: currentEditingEntryRecord,
          }),
    [isAutoDefaultCashCustomer, transactionType, billingCustomerFilterName, currentEditingEntryRecord]
  );

  useEffect(() => {
    if (cashOnlyLock.locked && paymentType === "credit") {
      setPaymentType("cash");
      toast.info(cashOnlyLock.message, { id: "sales-cash-only-lock" });
    }
  }, [cashOnlyLock.locked, cashOnlyLock.message, paymentType, setPaymentType]);

  useEffect(() => {
    onSalesCashLockChange?.(cashOnlyLock.locked, cashOnlyLock.message);
    return () => {
      onSalesCashLockChange?.(false, "");
    };
  }, [cashOnlyLock.locked, cashOnlyLock.message, onSalesCashLockChange]);

  const billingCustomerKey = normalizePartnerNameKey(billingCustomerFilterName);

  const quotationEntries = useMemo(
    () =>
      transactionType === "billing" || transactionType === "delivery_note"
        ? getPullableQuotations(entries, {
            activeCompanyId,
            customerName: billingCustomerFilterName,
            requireCustomer: true,
          })
        : [],
    [entries, activeCompanyId, transactionType, billingCustomerFilterName]
  );

  const heldQuotationsCount = useMemo(
    () => quotationEntries.filter((q) => Boolean(q.holdStock)).length,
    [quotationEntries]
  );

  const deliveryNoteEntries = useMemo(
    () =>
      transactionType === "billing"
        ? getPullableDeliveryNotes(entries, {
            activeCompanyId,
            customerName: billingCustomerFilterName,
            requireCustomer: true,
          })
        : [],
    [entries, activeCompanyId, transactionType, billingCustomerFilterName]
  );

  const selectedPulledDeliveryNote = useMemo(
    () =>
      companyDeliveryNoteEntries.find(
        (d) => d && (d.id === selectedPullDeliveryNoteId || d.invoiceNo === selectedPullDeliveryNoteId)
      ) || null,
    [companyDeliveryNoteEntries, selectedPullDeliveryNoteId]
  );

  const showPullQuotation =
    (transactionType === "billing" || transactionType === "delivery_note") &&
    Boolean(billingCustomerKey) &&
    (quotationEntries.length > 0 ||
      Boolean(
        selectedPulledQuotation &&
          normalizePartnerNameKey(selectedPulledQuotation.partner) === billingCustomerKey
      ));

  const showPullDeliveryNote =
    transactionType === "billing" &&
    Boolean(billingCustomerKey) &&
    (deliveryNoteEntries.length > 0 ||
      Boolean(
        selectedPulledDeliveryNote &&
          normalizePartnerNameKey(selectedPulledDeliveryNote.partner) === billingCustomerKey
      ));

  // If the user clears or switches to a different customer in Billing or Delivery Note, clear any pulled quotation/DN belonging to another customer
  useEffect(() => {
    if (activeEditRecord) return;
    if (transactionType !== "billing" && transactionType !== "delivery_note") return;
    if (!billingCustomerKey) {
      if (selectedPullQuotationId) setSelectedPullQuotationId("");
      if (selectedPullDeliveryNoteId) {
        setSelectedPullDeliveryNoteId("");
        setSelectedPullDeliveryNoteNo("");
      }
      return;
    }
    if (selectedPullQuotationId && selectedPulledQuotation && normalizePartnerNameKey(selectedPulledQuotation.partner) !== billingCustomerKey) {
      setSelectedPullQuotationId("");
    }
    if (selectedPullDeliveryNoteId && selectedPulledDeliveryNote && normalizePartnerNameKey(selectedPulledDeliveryNote.partner) !== billingCustomerKey) {
      setSelectedPullDeliveryNoteId("");
      setSelectedPullDeliveryNoteNo("");
    }
  }, [
    transactionType,
    billingCustomerKey,
    selectedPullQuotationId,
    selectedPullDeliveryNoteId,
    selectedPulledQuotation,
    selectedPulledDeliveryNote,
  ]);

  const activeProduct = useMemo(() => {
    return products.find(p => p && p.id === productId) || null;
  }, [productId, products]);

  const masterUnits = useMemo(() => getAvailableMasterUnits(products), [products]);
  const masterCategories = useMemo(() => getAvailableMasterCategories(products), [products]);

  const handleCategoryKeyDown = (e: React.KeyboardEvent) => {
    const list = ["ALL", ...masterCategories];
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!showCategorySuggestions) setShowCategorySuggestions(true);
      else setCategorySuggestionIdx(prev => Math.min(list.length - 1, prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showCategorySuggestions) setShowCategorySuggestions(true);
      else setCategorySuggestionIdx(prev => Math.max(0, prev - 1));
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
      if (!showUnitSuggestions) setShowUnitSuggestions(true);
      else setUnitSuggestionIdx(prev => Math.min(masterUnits.length - 1, prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showUnitSuggestions) setShowUnitSuggestions(true);
      else setUnitSuggestionIdx(prev => Math.max(0, prev - 1));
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
      if (!showGstSuggestions) setShowGstSuggestions(true);
      else setGstSuggestionIdx(prev => Math.min(gstRatesList.length - 1, prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showGstSuggestions) setShowGstSuggestions(true);
      else setGstSuggestionIdx(prev => Math.max(0, prev - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (showGstSuggestions && gstRatesList.length > 0) {
        const g = gstRatesList[gstSuggestionIdx] ?? 12;
        setGstPercent(g);
        setShowGstSuggestions(false);
        handleAddItem();
      } else {
        handleAddItem();
      }
    } else if (e.key === "Escape") {
      setShowGstSuggestions(false);
    }
  };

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
      if (!showPackingSuggestions) {
        setShowPackingSuggestions(true);
        setPackingSuggestionIdx(0);
      } else if (filteredPackingTypes.length > 0) {
        setPackingSuggestionIdx(prev => Math.min(filteredPackingTypes.length - 1, prev + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showPackingSuggestions) {
        setShowPackingSuggestions(true);
        setPackingSuggestionIdx(Math.max(0, filteredPackingTypes.length - 1));
      } else if (filteredPackingTypes.length > 0) {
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

  const handleChangeSalesPriceTier = (nextRaw: string) => {
    const nextTier = normalizeSalesPriceTier(nextRaw);
    const nextOpt = getSalesPriceTierOption(nextTier);
    setSalesPriceTier(nextTier);

    // Immediately update Rate box if a product is currently selected in the top scanner ribbon
    if (activeProduct) {
      const resolved = resolveRateForSalesProduct(activeProduct, packingType, undefined, nextTier);
      setRate(String(resolved.rate));
    }

    // Immediately recalculate all items already in the cart for the entire invoice
    if (cartItems.length > 0) {
      const repriced = repriceSalesCartForTier({
        cartItems,
        products,
        tier: nextTier,
        getNormalRate: (prod, pt) => resolveNormalSalesRate(prod, pt),
      });
      setCartItems(repriced.items);
      if (nextTier === "none") {
        toast.info(`Pricing reset to Normal Sales Invoice — updated ${cartItems.length} item${cartItems.length === 1 ? "" : "s"}.`);
      } else if (repriced.missingCostNames.length > 0) {
        toast.warning(
          `Applied ${nextOpt.label} on Standard Buy Cost (${cartItems.length} items). Note: ${repriced.missingCostNames.length} item(s) had no Standard Buy Cost so normal sell rate was kept.`
        );
      } else {
        toast.success(
          `Applied ${nextOpt.label} on Standard Buy Cost across all ${cartItems.length} invoice item${cartItems.length === 1 ? "" : "s"}.`
        );
      }
    } else if (nextTier !== "none") {
      toast.info(`Invoice pricing set to ${nextOpt.label} — all added items will use Standard Buy Cost + ${nextOpt.markupPercent}%.`);
    }
  };

  const handleSelectPackingType = (pt: string) => {
    setPackingType(pt);
    if (activeProduct) {
      let ptPrice: number | undefined;
      if (activeProduct.packingPrices && activeProduct.packingPrices[pt] !== undefined) {
        ptPrice = Number(activeProduct.packingPrices[pt]);
      } else if (pt === activeProduct.packing1 && activeProduct.price1) {
        ptPrice = Number(activeProduct.price1);
      } else if (pt === activeProduct.packing2 && activeProduct.price2) {
        ptPrice = Number(activeProduct.price2);
      } else if (pt === activeProduct.packing3 && activeProduct.price3) {
        ptPrice = Number(activeProduct.price3);
      }
      if (activePriceTier !== "none") {
        const tierRes = resolveRateForSalesProduct(activeProduct, pt, ptPrice);
        if (tierRes.rate > 0) setRate(String(tierRes.rate));
      } else if (ptPrice && !isNaN(ptPrice) && ptPrice > 0) {
        setRate(String(ptPrice));
      }
    }
  };

  // Auto-scroll active suggestion into view
  useEffect(() => {
    const activeEl = document.querySelector("[data-active='true']");
    if (activeEl) {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }, [suggestionIdx, customerSuggestionIdx, godownSuggestionIdx, packingSuggestionIdx]);



  const customerSuggestions = useMemo(() => {
    const list = customers || [];
    const q = customerSearch.trim().toLowerCase();
    if (!q || (isAutoDefaultCashCustomer && q === "cash")) {
      const cashCusts = list.filter((c) => c && c.name.trim().toLowerCase() === "cash");
      const otherCusts = list.filter((c) => c && c.name.trim().toLowerCase() !== "cash");
      return [...cashCusts, ...otherCusts];
    }
    return list.filter(
      c =>
        c &&
        ((c.name && c.name.toLowerCase().includes(q)) ||
          (c.phone && c.phone.toLowerCase().includes(q)) ||
          (c.address && c.address.toLowerCase().includes(q)))
    );
  }, [customerSearch, customers, isAutoDefaultCashCustomer]);

  const handleCustomerSearchKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!showCustomerSuggestions) {
        if (customerSuggestions.length > 0 || customerSearch.trim().length > 0) {
          setShowCustomerSuggestions(true);
          setCustomerSuggestionIdx(0);
        }
      } else {
        setCustomerSuggestionIdx(prev => Math.min(customerSuggestions.length, prev + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showCustomerSuggestions) {
        if (customerSuggestions.length > 0 || customerSearch.trim().length > 0) {
          setShowCustomerSuggestions(true);
          setCustomerSuggestionIdx(customerSuggestions.length);
        }
      } else {
        setCustomerSuggestionIdx(prev => Math.max(0, prev - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (showCustomerSuggestions && customerSuggestions.length > 0 && customerSuggestionIdx < customerSuggestions.length) {
        const selected = customerSuggestions[customerSuggestionIdx];
        handleSelectCustomer(selected);
      } else if (paymentType === "cash" && customerSearch.trim()) {
        // Free-text walk-in Cash customer name: accept as typed and move directly to Viber Number input
        setShowCustomerSuggestions(false);
        if (viberNumberInputRef.current) {
          viberNumberInputRef.current.focus();
          viberNumberInputRef.current.select();
        } else {
          dateInputRef.current?.focus();
        }
      } else if (showCustomerSuggestions && customerSuggestionIdx === customerSuggestions.length) {
        setIsModalOpen(true);
      } else if (paymentType === "cash" && viberNumberInputRef.current) {
        viberNumberInputRef.current.focus();
      } else {
        dateInputRef.current?.focus();
      }
    } else if (e.key === "Escape") {
      setShowCustomerSuggestions(false);
    }
  };

  const handleSelectCustomer = (cust: Customer) => {
    setIsAutoDefaultCashCustomer(false);
    userClearedCustomerRef.current = false;
    setSelectedCustomerId(cust.id);
    setCustomerSearch(cust.name);
    setCustomerViberNumber(cust.viberNumber || cust.phone || "");
    setShowCustomerSuggestions(false);

    // Automatically calculate Credit Due Date from Billing Date + Customer's Credit Terms
    const creditDays = Number(cust.creditLimitDays) || 0;
    if (creditDays > 0) {
      const targetDueDate = addDaysToDate(date, creditDays);
      setDueDate(targetDueDate);
      if (paymentType === "credit") {
        toast.info(`Credit Due Date auto-set to ${formatDDMMYYYY(targetDueDate)} (${creditDays} days credit term)`);
      }
    } else if (paymentType === "credit") {
      setDueDate(addDaysToDate(date, 30));
    }

    if (!isCoarseTouchPointer()) {
      dateInputRef.current?.focus();
    }
  };

  // Synchronize Credit Due Date automatically when customer, billing date, or credit mode changes
  const hasCreditPayment = paymentType === "credit";
  const prevCreditSyncRef = useRef<{ custId?: string; date?: string; hasCredit?: boolean }>({});

  useEffect(() => {
    const custId = activeCustomer?.id;
    const prev = prevCreditSyncRef.current;
    const custChanged = custId !== prev.custId;
    const dateChanged = date !== prev.date;
    const switchedToCredit = hasCreditPayment && !prev.hasCredit;

    prevCreditSyncRef.current = { custId, date, hasCredit: hasCreditPayment };

    if (hasCreditPayment && (custChanged || dateChanged || switchedToCredit)) {
      const creditDays = Number(activeCustomer?.creditLimitDays) || 0;
      if (creditDays > 0) {
        const calculated = addDaysToDate(date, creditDays);
        setDueDate(calculated);
        if (switchedToCredit) {
          toast.info(`Credit Due Date auto-set to ${formatDDMMYYYY(calculated)} (${creditDays} days credit term for ${activeCustomer?.name})`);
        }
      } else if (custChanged || switchedToCredit) {
        setDueDate(addDaysToDate(date, 30));
      }
    }
  }, [activeCustomer, date, hasCreditPayment]);

  const availableGodowns = useMemo(() => {
    if (!activeProduct) return companyGodownsList;
    const filtered = companyGodownsList.filter(g => (activeProduct.godownStocks?.[g] || 0) > 0);
    if (filtered.length > 0) return filtered;
    return companyGodownsList;
  }, [activeProduct, companyGodownsList]);

  // Exclude the cart row currently being edited from in-cart stock deduction so updating a row is never falsely blocked
  const cartItemsForStockCalc = useMemo(
    () => (editingCartIdx !== null ? cartItems.filter((_, i) => i !== editingCartIdx) : cartItems),
    [cartItems, editingCartIdx]
  );

  const availableGodownBatches = useMemo(() => {
    if (!activeProduct) return [];
    const batches = computeProductGodownBatches(
      activeProduct,
      entries,
      companyGodownsList,
      cartItemsForStockCalc,
      activeCompanyId,
      activeExcludeQuotationId,
      editingEntryId || undefined,
      holdClockTick
    );
    if (batches.length === 0 && transactionType === "quotation") {
      // Only Sales Quotation permits quoting items with zero stock — expose all company godowns smoothly
      return companyGodownsList.map((g) => ({
        godown: g,
        expiryDate: "",
        rawExpiryDate: "",
        availableQty: 0,
        heldQty: heldStockSummary.getHeldQty(activeProduct.id, g),
      }));
    }
    return batches;
  }, [activeProduct, entries, companyGodownsList, cartItemsForStockCalc, activeCompanyId, activeExcludeQuotationId, editingEntryId, holdClockTick, transactionType, heldStockSummary]);

  const filteredGodownBatches = useMemo(() => {
    const q = godownSearch.trim().toLowerCase();
    if (!q) return availableGodownBatches;
    return availableGodownBatches.filter(b => {
      const gLabel = `godown ${b.godown}`.toLowerCase();
      const exp = String(b.expiryDate || b.rawExpiryDate || "").toLowerCase();
      return b.godown.toLowerCase().includes(q) || gLabel.includes(q) || exp.includes(q);
    });
  }, [availableGodownBatches, godownSearch]);

  const handleGodownKeyDown = (e: React.KeyboardEvent) => {
    const list = filteredGodownBatches;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!showGodownSuggestions) {
        setShowGodownSuggestions(true);
        setGodownSuggestionIdx(0);
      } else {
        setGodownSuggestionIdx(prev => Math.min(Math.max(0, list.length - 1), prev + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showGodownSuggestions) {
        setShowGodownSuggestions(true);
        setGodownSuggestionIdx(Math.max(0, list.length - 1));
      } else {
        setGodownSuggestionIdx(prev => Math.max(0, prev - 1));
      }
    } else if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (list.length > 0) {
        const selected = list[godownSuggestionIdx] || list[0];
        if (selected) {
          setGodown(selected.godown);
          if (selected.rawExpiryDate) setItemExpiryDate(selected.rawExpiryDate);
          else if (selected.expiryDate) setItemExpiryDate(selected.expiryDate);
        }
        setGodownSearch("");
        setShowGodownSuggestions(false);
      }
      if (unitInputRef.current) {
        unitInputRef.current.focus();
      } else if (packingTypeInputRef.current) {
        packingTypeInputRef.current.focus();
      } else {
        quantityInputRef.current?.focus();
      }
    } else if (e.key === "Escape") {
      setGodownSearch("");
      setShowGodownSuggestions(false);
    }
  };

  // Autofill rate, GST and earliest expiring batch on product change
  // Track previously seen productId so restoring an unposted draft on mount does not overwrite user-edited fields
  const prevSalesProductIdRef = useRef<string>(productId);
  useEffect(() => {
    const productChanged = prevSalesProductIdRef.current !== productId;
    prevSalesProductIdRef.current = productId;
    if (activeProduct) {
      if (skipAutoBatchResetRef.current) {
        skipAutoBatchResetRef.current = false;
        return;
      }
      if (!productChanged && (godown || rate || itemExpiryDate)) {
        return;
      }
      if (editingCartIdx !== null && cartItems[editingCartIdx]?.productId === productId) {
        return;
      }
      const tierAutoRes = resolveRateForSalesProduct(activeProduct, packingType);
      setRate(prev => {
        if (prev && Number(prev) > 0) return prev;
        return tierAutoRes.rate > 0 ? String(tierAutoRes.rate) : "0";
      });
      if (activeProduct.gstPercent !== undefined && activeProduct.gstPercent !== null) {
        setGstPercent(Number(activeProduct.gstPercent));
      }
      if (availableGodownBatches.length > 0) {
        // First expiring product is always selected first
        const firstBatch = availableGodownBatches[0];
        setGodown(firstBatch.godown);
        setItemExpiryDate(firstBatch.rawExpiryDate || firstBatch.expiryDate);
      } else {
        const bestGdn = getBestGodownForProduct(activeProduct, undefined, activeCompanyId, entries, activeExcludeQuotationId, editingEntryId || undefined, holdClockTick);
        setGodown(bestGdn);
      }
    }
  }, [productId, availableGodownBatches]);

  // Pre-expand & pre-sort catalog ONCE per catalog/category change (never re-expands on productSearch keystrokes)
  const expandedCatalogSuggestions = useMemo(() => {
    let rawList = products || [];
    if (selectedCategory && selectedCategory !== "ALL") {
      const catLower = selectedCategory.toLowerCase();
      rawList = rawList.filter(p => (p.category || "").toLowerCase() === catLower);
    }
    return expandProductsToPackingSuggestions(rawList, false).sort((a, b) =>
      (a.displayName || "").localeCompare(b.displayName || "")
    );
  }, [products, selectedCategory]);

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

  const activeProductHeldQty = useMemo(() => {
    if (!activeProduct || !godown) return 0;
    return heldStockSummary.getHeldQty(activeProduct.id, godown);
  }, [activeProduct, godown, heldStockSummary]);

  const activeProductHoldingQuotations = useMemo(() => {
    if (!activeProduct || !godown) return [];
    return heldStockSummary.getHoldingQuotations(activeProduct.id, godown);
  }, [activeProduct, godown, heldStockSummary]);

  // Available stock in selected godown & specific expiry batch from Godown Hub (after deducting active quotation holds & cart)
  const availableStock = useMemo(() => {
    if (!activeProduct || !godown) return 0;
    
    // If a specific expiry date is chosen, find its exact batch available quantity (already deducts heldQty & cart)
    if (itemExpiryDate && availableGodownBatches.length > 0) {
      const matchedBatch = availableGodownBatches.find(b => 
        b.godown === godown && 
        (b.rawExpiryDate === itemExpiryDate || b.expiryDate === formatDDMMYYYY(itemExpiryDate))
      );
      if (matchedBatch) {
        return matchedBatch.availableQty;
      }
    }

    // Deduct held quotation stock + stock already added in the current session cart (in base stock units)
    const cartQty = cartItemsForStockCalc
      .filter(item => item.productId === productId && item.godown === godown)
      .reduce((sum, item) => sum + item.quantity * getPackingMultiplier(item.packingType, activeProduct.unit), 0);

    const dbQty = activeProduct.godownStocks?.[godown] || 0;
    return Math.max(0, dbQty - activeProductHeldQty - cartQty);
  }, [activeProduct, godown, itemExpiryDate, availableGodownBatches, cartItemsForStockCalc, productId, activeProductHeldQty]);

  
  const handleDiscountChange = (val: string) => {
    // If user typed % or 'p' at the end, switch type to percent automatically
    if (val.includes("%") || val.toLowerCase().endsWith("p")) {
      setDiscountType("percent");
      setDiscountVal(val.replace(/p/i, "%"));
    } else if (val.toLowerCase().endsWith("f")) {
      setDiscountType("flat");
      setDiscountVal(val.replace(/f/i, ""));
    } else {
      setDiscountVal(val);
    }
  };

  const handleDiscountKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "%") {
      setDiscountType("percent");
    } else if (e.key === "F" || e.key === "f" || e.key === "$") {
      if (!discountVal || isNaN(Number(discountVal))) {
        setDiscountType("flat");
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      handleGenerateBill();
    }
  };

  // Global keyboard shortcuts listener
  useEffect(() => {
    const handleGlobalKeys = (e: KeyboardEvent) => {
      if (
        isOrderSlipScannerOpen ||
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
        handleGenerateBill();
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
      } else if ((e.ctrlKey || e.altKey) && e.shiftKey && (k === "d" || c === "KeyD")) {
        e.preventDefault();
        discountInputRef.current?.focus();
        discountInputRef.current?.select();
        toast.info("Keyboard Focus: Discount Input. Type number or %.");
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (k === "l" || c === "KeyL")) {
        e.preventDefault();
        if (cartItems.length > 0) {
          setCartItems([]);
          toast.info("Billing cart cleared.");
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKeys);
    return () => window.removeEventListener("keydown", handleGlobalKeys);
  }, [cartItems, selectedCustomerId, date, note, activeCustomer, paymentType, isOrderSlipScannerOpen, isPdfModalOpen, isModalOpen, isInvoiceOpen]);

  const handleProductSearchChange = (val: string) => {
    setProductSearch(val);
    setProductId("");
    setShowSuggestions(val.trim().length > 0);
    setSuggestionIdx(0);
  };

  const handleProductSearchKeyDown = (e: React.KeyboardEvent) => {
    const hasQuery = productSearch.trim().length > 0;
    const isPlainEnter =
      (e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!hasQuery) return;
      if (!showSuggestions) {
        setShowSuggestions(true);
        setSuggestionIdx(0);
      } else if (suggestions.length > 0) {
        const nextIdx = Math.min(suggestions.length - 1, suggestionIdx + 1);
        setSuggestionIdx(nextIdx);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!hasQuery) return;
      if (!showSuggestions) {
        setShowSuggestions(true);
        setSuggestionIdx(Math.max(0, suggestions.length - 1));
      } else if (suggestions.length > 0) {
        const nextIdx = Math.max(0, suggestionIdx - 1);
        setSuggestionIdx(nextIdx);
      }
    } else if (isPlainEnter) {
      e.preventDefault();
      if (hasQuery && suggestions.length > 0 && (showSuggestions || !productId)) {
        const selected = suggestions[suggestionIdx] || suggestions[0];
        handleSelectSuggestion(selected);
      } else if (productId) {
        if (godownInputRef.current) godownInputRef.current.focus();
        else if (packingTypeInputRef.current) packingTypeInputRef.current.focus();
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
    const calcSellRate = getProductRecordedSellPrice(prod, selPacking);
    const normalRate = ("rate" in item && item.rate && item.rate > 0)
      ? item.rate
      : (calcSellRate > 0 ? calcSellRate : (prod.sellPrice || 0));
    const tierResolved = resolveRateForSalesProduct(prod, selPacking, normalRate);
    const recRate = tierResolved.rate;
    const dispName = "displayName" in item ? item.displayName : prod.name;

    setProductId(prod.id);
    setProductSearch(dispName);
    setShowSuggestions(false);
    
    // Autofill rate, GST & expiry date (reset optional custom price for new product)
    setRate(String(recRate || 0));
    setCustomPrice("");
    setIsCustomPriceConverted(false);
    isCustomPriceConvertedRef.current = false;
    latestCustomPriceRef.current = { value: "", converted: false };
    if (prod.gstPercent !== undefined && prod.gstPercent !== null) {
      setGstPercent(Number(prod.gstPercent));
    } else {
      setGstPercent(0);
    }
    if (prod.unit) {
      setSelectedUnit(prod.unit);
    }
    const prodBatches = computeProductGodownBatches(prod, entries, companyGodownsList, cartItems, activeCompanyId, activeExcludeQuotationId, editingEntryId || undefined, holdClockTick);
    if (prodBatches.length > 0) {
      const preferredTransferBatch =
        transactionType === "stock_transfer" && godown
          ? prodBatches.find((b) => b.godown === godown && b.availableQty > 0) ||
            prodBatches.find((b) => b.godown === godown)
          : undefined;
      const firstAvail = preferredTransferBatch || prodBatches.find((b) => b.availableQty > 0) || prodBatches[0];
      if (transactionType !== "stock_transfer" || !godown) {
        setGodown(firstAvail.godown);
      }
      setItemExpiryDate(firstAvail.rawExpiryDate || firstAvail.expiryDate);
    } else {
      const bestGdn =
        transactionType === "stock_transfer" && godown
          ? godown
          : getBestGodownForProduct(prod, undefined, activeCompanyId, entries, activeExcludeQuotationId, editingEntryId || undefined, holdClockTick);
      if (transactionType !== "stock_transfer" || !godown) {
        setGodown(bestGdn);
      }
      const purchaseExp = getExactPurchaseExpiryDate(prod.id, bestGdn, entries, prod.expiryDays);
      setItemExpiryDate(purchaseExp);
    }

    if (selPacking) {
      setPackingType(selPacking);
    } else {
      const pts = getProductAllPackingTypes(prod);
      setPackingType(pts[0] || "");
    }

    setTimeout(() => {
      if (isCoarseTouchPointer()) {
        // On touch devices, Godown & Expiry are already auto-filled — jump straight to QTY so user enters qty & taps + Add
        quantityInputRef.current?.focus();
      } else if (godownInputRef.current) {
        godownInputRef.current.focus();
      } else if (packingTypeInputRef.current) {
        packingTypeInputRef.current.focus();
      } else if (quantityInputRef.current) {
        quantityInputRef.current.focus();
      }
    }, 40);
  };

  const handleKeyDown = (e: React.KeyboardEvent, nextRef: React.RefObject<any>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      nextRef.current?.focus();
    }
  };

  const handleAddItem = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    
    if (transactionType !== "stock_transfer" && !selectedCustomerId && !customerSearch.trim()) {
      toast.error("Please select or enter Customer Name first!");
      if (partnerInputRef.current) {
        partnerInputRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
        partnerInputRef.current.focus();
        setShowCustomerSuggestions(true);
      }
      return;
    }

    // Auto-resolve exact product match (or unique suggestion) if user typed product name/barcode without tapping the list
    let resolvedProductId = productId;
    let resolvedProduct = activeProduct;
    let resolvedGodown: Godown = godown;
    let resolvedRateStr = rate;
    let resolvedGst = gstPercent;
    let resolvedPacking = packingType;
    let resolvedUnit = selectedUnit;
    let resolvedExpiry = itemExpiryDate;
    let resolvedAvailableStock = availableStock;

    if (!resolvedProductId && productSearch.trim()) {
      const matched = resolveMatchedProductSuggestion(productSearch, suggestions);
      if (matched) {
        resolvedProduct = matched.product;
        resolvedProductId = matched.product.id;
        resolvedPacking = matched.packingType || getProductAllPackingTypes(matched.product)[0] || "";
        resolvedUnit = matched.product.unit || resolvedUnit;
        resolvedGst =
          matched.product.gstPercent !== undefined && matched.product.gstPercent !== null
            ? Number(matched.product.gstPercent)
            : 0;
        const normalMatchedRate =
          matched.rate && matched.rate > 0
            ? matched.rate
            : getProductRecordedSellPrice(matched.product, resolvedPacking);
        const recRate = resolveRateForSalesProduct(
          matched.product,
          resolvedPacking,
          normalMatchedRate
        ).rate;
        if (!resolvedRateStr || Number(resolvedRateStr) <= 0) {
          resolvedRateStr = String(recRate || 0);
        }
        const matchedBatches = computeProductGodownBatches(
          matched.product,
          entries,
          companyGodownsList,
          cartItemsForStockCalc,
          activeCompanyId,
          activeExcludeQuotationId,
          editingEntryId || undefined,
          holdClockTick
        );
        if (!resolvedGodown) {
          if (matchedBatches.length > 0) {
            const firstAvail = matchedBatches.find((b) => b.availableQty > 0) || matchedBatches[0];
            resolvedGodown = firstAvail.godown;
            if (!resolvedExpiry) resolvedExpiry = firstAvail.rawExpiryDate || firstAvail.expiryDate;
          } else {
            resolvedGodown = getBestGodownForProduct(
              matched.product,
              undefined,
              activeCompanyId,
              entries,
              activeExcludeQuotationId,
              editingEntryId || undefined,
              holdClockTick
            );
            if (!resolvedExpiry) {
              resolvedExpiry = getExactPurchaseExpiryDate(
                matched.product.id,
                resolvedGodown,
                entries,
                matched.product.expiryDays
              );
            }
          }
        }
        const matchedBatch =
          resolvedExpiry && matchedBatches.length > 0
            ? matchedBatches.find(
                (b) => b.godown === resolvedGodown && (b.rawExpiryDate === resolvedExpiry || b.expiryDate === resolvedExpiry)
              )
            : undefined;
        if (matchedBatch) {
          resolvedAvailableStock = matchedBatch.availableQty;
        } else {
          const gdnTotal = matched.product.godownStocks?.[resolvedGodown] || 0;
          const inCartQty = cartItemsForStockCalc
            .filter((it) => it.productId === resolvedProductId && it.godown === resolvedGodown)
            .reduce((s, it) => s + it.quantity * getPackingMultiplier(it.packingType, matched.product.unit), 0);
          const heldInGdn = heldStockSummary.getHeldQty(resolvedProductId, resolvedGodown);
          resolvedAvailableStock = Math.max(0, gdnTotal - heldInGdn - inCartQty);
        }
      }
    }

    if (!resolvedProductId || !resolvedProduct) {
      toast.error("Please select a product from the list first.");
      if (productSearchRef.current) {
        productSearchRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
        productSearchRef.current.focus();
      }
      setShowSuggestions(productSearch.trim().length > 0);
      return;
    }
    if (!resolvedGodown && transactionType === "quotation") {
      resolvedGodown = companyGodownsList[0] || "A";
    }
    if (!resolvedGodown) {
      toast.error("Please select a Godown!");
      if (godownInputRef.current) {
        godownInputRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
        godownInputRef.current.focus();
      }
      setShowGodownSuggestions(true);
      return;
    }
    if (!quantity || Number(quantity) <= 0) {
      toast.error("Please enter a valid quantity.");
      if (quantityInputRef.current) {
        quantityInputRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
        quantityInputRef.current.focus();
      }
      return;
    }
    const isZeroRateDoc = transactionType === "delivery_note" || transactionType === "stock_transfer";
    // Read synchronized ref so tapping "+ Add to Cart" directly from PRICE never races with onBlur's ÷1.08 conversion
    const liveCustomPrice = latestCustomPriceRef.current.value;
    const liveIsPriceConverted = latestCustomPriceRef.current.converted;
    const resolvedBilling = resolveSalesLineBilling({
      quantity,
      fixedRate: resolvedRateStr,
      priceInput: liveCustomPrice,
      isPriceConverted: liveIsPriceConverted,
      gstPercent: isZeroRateDoc ? 0 : resolvedGst,
    });
    if (!isZeroRateDoc && resolvedBilling.effectiveUnitRate <= 0) {
      toast.error("Please enter a valid rate or price.");
      if (rateInputRef.current) {
        rateInputRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
        rateInputRef.current.focus();
      }
      return;
    }
    const qtyVal = Number(quantity);
    const packingMult = getPackingMultiplier(resolvedPacking, resolvedProduct?.unit);
    const requiredStock = qtyVal * packingMult;

    // Only Sales Quotation (and Credit Note returns) allow adding zero-stock / out-of-stock items;
    // Billing, Delivery Note, and Stock Transfer strictly block out-of-stock dispatches.
    const shouldEnforceStockCheck =
      transactionType !== "credit_note" &&
      transactionType !== "quotation";

    if (shouldEnforceStockCheck && (resolvedAvailableStock <= 0 || resolvedAvailableStock + 1e-6 < requiredStock)) {
      const heldQtyForItem = resolvedProductId === productId ? activeProductHeldQty : heldStockSummary.getHeldQty(resolvedProductId, resolvedGodown);
      if (heldQtyForItem > 0) {
        const holdingList =
          resolvedProductId === productId
            ? activeProductHoldingQuotations
            : heldStockSummary.getHoldingQuotations(resolvedProductId, resolvedGodown);
        const refs = Array.from(new Set(holdingList.map((h) => h.refNo))).join(", ");
        const hasBillHold = holdingList.some((h) => h.sourceType === "sales_bill");
        const hasQuoteHold = holdingList.some((h) => h.sourceType !== "sales_bill");
        const totalInGdn = resolvedProduct?.godownStocks?.[resolvedGodown] || 0;
        if (hasBillHold && !hasQuoteHold) {
          toast.error(
            `🔒 STOCK HELD BY PENDING SALES BILL (${refs || "Posted Bill"}): "${resolvedProduct?.name}" has ${totalInGdn} ${resolvedProduct?.unit || "units"} in Godown ${resolvedGodown}, but ${heldQtyForItem} ${resolvedProduct?.unit || "units"} is ON HOLD awaiting Delivery Note acceptance (auto-releases after 6 hrs). Available: ${resolvedAvailableStock} ${resolvedProduct?.unit || "units"} (Requested: ${requiredStock}).`
          );
        } else if (hasBillHold && hasQuoteHold) {
          toast.error(
            `🔒 STOCK ON HOLD (${refs}): "${resolvedProduct?.name}" has ${totalInGdn} ${resolvedProduct?.unit || "units"} in Godown ${resolvedGodown}, but ${heldQtyForItem} ${resolvedProduct?.unit || "units"} is ON HOLD by pending Sales Bill(s) (6h hold) / Quotation(s). Available: ${resolvedAvailableStock} ${resolvedProduct?.unit || "units"} (Requested: ${requiredStock}).`
          );
        } else {
          toast.error(
            `🔒 STOCK HELD BY QUOTATION (${refs || "Active Quotation"}): "${resolvedProduct?.name}" has ${totalInGdn} ${resolvedProduct?.unit || "units"} in Godown ${resolvedGodown}, but ${heldQtyForItem} ${resolvedProduct?.unit || "units"} is ON HOLD. Available: ${resolvedAvailableStock} ${resolvedProduct?.unit || "units"} (Requested: ${requiredStock}). Cancel the quotation in Pull Quotation to release stock.`
          );
        }
      } else {
        toast.error(`CANNOT BILL PRODUCT: "${resolvedProduct?.name}" only has ${resolvedAvailableStock} ${resolvedProduct?.unit || "units"} available in Godown ${resolvedGodown}${resolvedExpiry ? ` for expiry date ${formatDDMMYYYY(resolvedExpiry)}` : ''}! (Requested: ${requiredStock} ${resolvedProduct?.unit || "units"}). Please update quantity or select another batch.`);
      }
      return;
    }
    const rateVal = isZeroRateDoc ? 0 : resolvedBilling.effectiveUnitRate;
    const gstVal = isZeroRateDoc ? 0 : resolvedGst;
    const subTotalVal = isZeroRateDoc ? 0 : resolvedBilling.subTotal;
    const taxVal = isZeroRateDoc ? 0 : resolvedBilling.gstAmount;

    if (resolvedProduct && transactionType !== "delivery_note" && rateVal > 0 && resolvedProduct.buyPrice > 0 && rateVal < resolvedProduct.buyPrice) {
      const lossPerUnit = resolvedProduct.buyPrice - rateVal;
      toast.warning(`Low Price Alert: "${resolvedProduct.name}" selling rate (MVR ${fmtAmount(rateVal)}) is lower than buying cost (MVR ${fmtAmount(resolvedProduct.buyPrice)})! Loss: MVR ${fmtAmount(lossPerUnit)}/unit.`);
    }

    const chosenGodown = (!resolvedGodown || resolvedGodown === "1" || resolvedGodown === "Godown 1") ? (companyGodownsList[0] || "A") : resolvedGodown;
    const newItem: InvoiceItem = {
      productId: resolvedProductId,
      godown: chosenGodown,
      quantity: qtyVal,
      pricePerUnit: rateVal,
      gstPercent: gstVal,
      subTotal: subTotalVal,
      grandTotal: subTotalVal + taxVal,
      expiryDate: resolvedExpiry || getExactPurchaseExpiryDate(resolvedProductId, resolvedGodown, entries, resolvedProduct?.expiryDays) || undefined,
      packingType: resolvedPacking || undefined,
      unit: resolvedUnit || resolvedProduct?.unit || "kg",
      buyPrice: resolvedProduct?.buyPrice || 0,
    };

    const wasEditingIdx = editingCartIdx;
    const projectedCartItems =
      wasEditingIdx !== null && wasEditingIdx >= 0 && wasEditingIdx < cartItems.length
        ? cartItems.map((it, i) => (i === wasEditingIdx ? { ...it, ...newItem } : it))
        : [...cartItems, newItem];

    // Strict Credit Amount Limit check in Sales Billing (Credit): block adding any amount above remaining credit
    if (transactionType === "billing" && paymentType === "credit") {
      const projectedGrandTotal = computeSalesCartGrandTotal(
        projectedCartItems,
        discountVal,
        discountType
      );
      const creditCheck = evaluateCustomerCreditLimit({
        customer: activeCustomer,
        partnerName: billingCustomerFilterName,
        entries,
        activeCompanyId,
        excludeEntryId: editingEntryId || undefined,
        proposedCreditAmount: projectedGrandTotal,
      });
      if (creditCheck.exceeded) {
        setCreditLimitPopup(creditCheck);
        toast.error(creditCheck.message, { id: "sales-credit-limit-exceeded" });
        return;
      }
    }

    if (wasEditingIdx !== null && wasEditingIdx >= 0 && wasEditingIdx < cartItems.length) {
      setCartItems(projectedCartItems);
      setEditingCartIdx(null);
    } else {
      setCartItems(projectedCartItems);
    }
    
    // Clear item inputs and loop cleanly without slamming suggestion dropdowns open over the cart
    setProductId("");
    setProductSearch("");
    if (transactionType !== "stock_transfer") {
      setGodown("");
    }
    setQuantity("");
    setRate("");
    setEditingTopTotalRaw(null);
    setCustomPrice("");
    setIsCustomPriceConverted(false);
    isCustomPriceConvertedRef.current = false;
    latestCustomPriceRef.current = { value: "", converted: false };
    setItemExpiryDate("");
    setPackingType("");
    setShowSuggestions(false);
    setShowGodownSuggestions(false);
    toast.success(
      wasEditingIdx !== null
        ? `Updated Line #${wasEditingIdx + 1} (${resolvedProduct?.name || "Item"}).`
        : `${resolvedProduct?.name} added to cart.`
    );
    if (isCoarseTouchPointer()) {
      // On phones/tablets, dismiss the virtual keyboard so the added cart item is immediately visible
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    } else if (productSearchRef.current) {
      suppressProductOpenOnFocusRef.current = true;
      productSearchRef.current.focus();
      suppressProductOpenOnFocusRef.current = false;
    }
  };

  const handleEditCartRow = (idx: number) => {
    const item = cartItems[idx];
    if (!item) return;
    const prod = products.find(p => p && p.id === item.productId);
    const displayLabel = prod
      ? (item.packingType ? `${prod.name} (${item.packingType})` : prod.name)
      : ((item as any).productName || "");
    skipAutoBatchResetRef.current = true;
    setEditingCartIdx(idx);
    setEditingTopTotalRaw(null);
    setEditingLineTotal(null);
    setProductId(item.productId || "");
    setProductSearch(displayLabel);
    setPackingType(item.packingType || "");
    setSelectedUnit(item.unit || prod?.unit || "kg");
    setGodown(item.godown || (companyGodownsList[0] || "A"));
    setGodownSearch("");
    setItemExpiryDate(item.expiryDate || "");
    setQuantity(String(item.quantity ?? ""));
    setRate(String(item.pricePerUnit ?? ""));
    setGstPercent(item.gstPercent !== undefined && item.gstPercent !== null ? Number(item.gstPercent) : (prod?.gstPercent ?? 0));
    setCustomPrice("");
    setIsCustomPriceConverted(false);
    isCustomPriceConvertedRef.current = false;
    latestCustomPriceRef.current = { value: "", converted: false };
    setShowSuggestions(false);
    setShowGodownSuggestions(false);
    toast.info(`Editing Line #${idx + 1} (${prod?.name || (item as any).productName || "Item"}) — update fields above and press Enter or click UPDATE LINE.`);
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
    if (transactionType !== "stock_transfer") setGodown("");
    setGodownSearch("");
    setQuantity("");
    setRate("");
    setEditingTopTotalRaw(null);
    setCustomPrice("");
    setIsCustomPriceConverted(false);
    isCustomPriceConvertedRef.current = false;
    latestCustomPriceRef.current = { value: "", converted: false };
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
    const copy = [...cartItems];
    if (!copy[index]) return;
    const item = { ...copy[index], ...updates };

    if (updates.productId && updates.pricePerUnit === undefined) {
      const prod = products.find(p => p && p.id === updates.productId);
      if (prod) item.pricePerUnit = resolveRateForSalesProduct(prod, item.packingType).rate;
    }

    const subTotal = item.quantity * item.pricePerUnit;
    const tax = subTotal * (item.gstPercent / 100);
    item.subTotal = subTotal;
    item.grandTotal = subTotal + tax;
    copy[index] = item;

    if (transactionType === "billing" && paymentType === "credit") {
      const projectedGrandTotal = computeSalesCartGrandTotal(copy, discountVal, discountType);
      const creditCheck = evaluateCustomerCreditLimit({
        customer: activeCustomer,
        partnerName: billingCustomerFilterName,
        entries,
        activeCompanyId,
        excludeEntryId: editingEntryId || undefined,
        proposedCreditAmount: projectedGrandTotal,
      });
      if (creditCheck.exceeded) {
        setCreditLimitPopup(creditCheck);
        toast.error(creditCheck.message, { id: "sales-credit-limit-exceeded" });
        return;
      }
    }

    setCartItems(copy);
  };

  const handleUpdateCartItemTotal = (index: number, rawTotal: string) => {
    const parsed = parseEditableAmountInput(rawTotal);
    setEditingLineTotal(null);
    if (parsed === null || !cartItems[index]) return;
    const copy = [...cartItems];
    copy[index] = recalculateLineFromGrandTotal({
      item: copy[index],
      targetGrandTotal: parsed,
    });

    if (transactionType === "billing" && paymentType === "credit") {
      const projectedGrandTotal = computeSalesCartGrandTotal(copy, discountVal, discountType);
      const creditCheck = evaluateCustomerCreditLimit({
        customer: activeCustomer,
        partnerName: billingCustomerFilterName,
        entries,
        activeCompanyId,
        excludeEntryId: editingEntryId || undefined,
        proposedCreditAmount: projectedGrandTotal,
      });
      if (creditCheck.exceeded) {
        setCreditLimitPopup(creditCheck);
        toast.error(creditCheck.message, { id: "sales-credit-limit-exceeded" });
        return;
      }
    }

    setCartItems(copy);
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
    setCustomPrice("");
    setIsCustomPriceConverted(false);
    isCustomPriceConvertedRef.current = false;
    latestCustomPriceRef.current = { value: "", converted: false };
  };

  const handleCommitInvoiceGrandTotal = (rawTotal: string) => {
    const parsed = parseEditableAmountInput(rawTotal);
    setEditingGrandTotalRaw(null);
    if (parsed === null || cartItems.length === 0) return;

    const reconciled = reconcileCartToTargetGrandTotal({
      cartItems,
      targetGrandTotal: parsed,
    });

    if (transactionType === "billing" && paymentType === "credit") {
      const projectedGrandTotal = reconciled.reduce((s, it) => s + Number(it.grandTotal || 0), 0);
      const creditCheck = evaluateCustomerCreditLimit({
        customer: activeCustomer,
        partnerName: billingCustomerFilterName,
        entries,
        activeCompanyId,
        excludeEntryId: editingEntryId || undefined,
        proposedCreditAmount: projectedGrandTotal,
      });
      if (creditCheck.exceeded) {
        setCreditLimitPopup(creditCheck);
        toast.error(creditCheck.message, { id: "sales-credit-limit-exceeded" });
        return;
      }
    }

    setDiscountVal("");
    setDiscountType("flat");
    setCartItems(reconciled);
    toast.success(`Total amount updated to MVR ${fmtAmount(parsed)}`);
  };

  const invoiceTotals = useMemo(() => {
    const rawSubtotal = cartItems.reduce((sum, item) => sum + item.subTotal, 0);
    const rawTax = cartItems.reduce((sum, item) => sum + (item.grandTotal - item.subTotal), 0);
    
    let discountAmount = 0;
    const trimmed = (discountVal || "").toString().trim();
    if (trimmed.endsWith("%") || discountType === "percent") {
      const pct = parseFloat(trimmed.replace("%", "")) || 0;
      discountAmount = (rawSubtotal * pct) / 100;
    } else {
      discountAmount = parseFloat(trimmed) || 0;
    }
    
    discountAmount = Math.max(0, Math.min(rawSubtotal, discountAmount));
    const taxableSubtotal = Math.max(0, rawSubtotal - discountAmount);
    const effectiveTax = rawSubtotal > 0 ? (taxableSubtotal / rawSubtotal) * rawTax : rawTax;
    const grandTotal = Math.max(0, taxableSubtotal + effectiveTax);

    return {
      subTotal: rawSubtotal,
      discountAmount,
      taxableSubtotal,
      tax: effectiveTax,
      grandTotal
    };
  }, [cartItems, discountVal, discountType]);

  // Live Customer Credit Limit evaluation (counts ALL existing unpaid credit balances + current Sales Billing credit total)
  const creditLimitStatus = useMemo(
    () =>
      evaluateCustomerCreditLimit({
        customer: activeCustomer,
        partnerName: billingCustomerFilterName,
        entries,
        activeCompanyId,
        excludeEntryId: editingEntryId || undefined,
        proposedCreditAmount:
          transactionType === "billing" && paymentType === "credit"
            ? invoiceTotals.grandTotal
            : 0,
      }),
    [
      activeCustomer,
      billingCustomerFilterName,
      entries,
      activeCompanyId,
      editingEntryId,
      transactionType,
      paymentType,
      invoiceTotals.grandTotal,
    ]
  );

  // Immediately pop up the Credit Limit Exceeded modal whenever a Sales Billing Credit cart crosses remaining credit
  // (e.g. pulling a quotation/DN/order slip, switching customer, or switching from Cash to Credit)
  useEffect(() => {
    if (transactionType === "billing" && paymentType === "credit" && creditLimitStatus.exceeded) {
      const sig = `${creditLimitStatus.customerName}|${creditLimitStatus.proposedCreditAmount}|${creditLimitStatus.availableCredit}`;
      if (lastAutoCreditPopupKeyRef.current !== sig) {
        lastAutoCreditPopupKeyRef.current = sig;
        setCreditLimitPopup(creditLimitStatus);
      }
    } else if (!creditLimitStatus.exceeded) {
      lastAutoCreditPopupKeyRef.current = "";
    }
  }, [transactionType, paymentType, creditLimitStatus]);

  useEffect(() => {
    if (!creditLimitPopup) return;
    const onPopupKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        setCreditLimitPopup(null);
      }
    };
    window.addEventListener("keydown", onPopupKeyDown, true);
    return () => window.removeEventListener("keydown", onPopupKeyDown, true);
  }, [creditLimitPopup]);

  const handleSaveCustomer = async (custData: Omit<Customer, "id">): Promise<boolean> => {
    const newCust = await onAddCustomer(custData);
    if (newCust) {
      setSelectedCustomerId(newCust.id);
      setCustomerSearch(newCust.name);
      return true;
    }
    return false;
  };

  // Automatically put the full bill total into Cash and tally Cash = grandTotal - Transfer - Card
  // whenever items, discount, or billing mode change (unless user explicitly typed a manual Cash override).
  useEffect(() => {
    if (!isCashSalesBilling) return;
    const total = invoiceTotals.grandTotal;
    if (total <= 0) {
      setCashManuallyEdited(false);
      setSplitPaymentInputs((prev) =>
        prev.cash || prev.transfer || prev.card ? { ...EMPTY_SPLIT_PAYMENT_INPUTS } : prev
      );
      return;
    }
    if (cashManuallyEdited) return;
    setSplitPaymentInputs((prev) => {
      const reconciled = reconcileCashAutoTally(prev, total);
      if (
        reconciled.cash === prev.cash &&
        reconciled.transfer === prev.transfer &&
        reconciled.card === prev.card
      ) {
        return prev;
      }
      return reconciled;
    });
  }, [isCashSalesBilling, invoiceTotals.grandTotal, cashManuallyEdited]);

  const effectiveSplitInputs = useMemo(() => {
    if (!isCashSalesBilling) return splitPaymentInputs;
    if (invoiceTotals.grandTotal <= 0) return EMPTY_SPLIT_PAYMENT_INPUTS;
    if (cashManuallyEdited) return splitPaymentInputs;
    return reconcileCashAutoTally(splitPaymentInputs, invoiceTotals.grandTotal);
  }, [isCashSalesBilling, invoiceTotals.grandTotal, cashManuallyEdited, splitPaymentInputs]);

  const splitPayments = useMemo(
    () => parseSplitPaymentInputs(effectiveSplitInputs),
    [effectiveSplitInputs]
  );

  const handleSplitChange = (method: CashBillingSplitMethod, val: string) => {
    if (method === "cash") {
      setCashManuallyEdited(true);
    } else {
      setCashManuallyEdited(false);
    }
    setSplitPaymentInputs((prev) =>
      applyCashBillingSplitChange(prev, method, val, invoiceTotals.grandTotal)
    );
  };

  const autofillSplit = (method: CashBillingSplitMethod) => {
    if (method === "cash") {
      setCashManuallyEdited(false);
    }
    setSplitPaymentInputs((prev) =>
      applyCashBillingAutofill(prev, method, invoiceTotals.grandTotal, cashManuallyEdited)
    );
  };

  const handleResetSplitPayments = () => {
    setCashManuallyEdited(false);
    setSplitPaymentInputs(
      reconcileCashAutoTally(EMPTY_SPLIT_PAYMENT_INPUTS, invoiceTotals.grandTotal)
    );
  };

  async function handleGenerateBill(options?: { sendViberAfterSave?: boolean }) {
    if (cartItems.length === 0) {
      toast.error("Cart is empty! Please add products.");
      productSearchRef.current?.focus();
      return;
    }

    const editingEntryRecord = editingEntryId
      ? (entries || []).find((e) => e && e.id === editingEntryId)
      : undefined;

    const pulledDnForValidation =
      transactionType === "billing" && (selectedPullDeliveryNoteId || selectedPullDeliveryNoteNo)
        ? (entries || []).find(
            (d) =>
              d &&
              (d.id === selectedPullDeliveryNoteId ||
                d.invoiceNo === selectedPullDeliveryNoteId ||
                (selectedPullDeliveryNoteNo && d.invoiceNo === selectedPullDeliveryNoteNo))
          )
        : undefined;
    const isConvertingDeliveredDn = pulledDnForValidation?.deliveryStatus === "delivered";

    // Validate out of stock & held stock (Quotations + 6h Posted Sales Bill Delivery Holds)
    // for Billing, Delivery Note, and Stock Transfer.
    // (Sales Quotation explicitly allows quoting zero-stock items; Credit Note is a return)
    const shouldEnforceBillStock =
      !isConvertingDeliveredDn &&
      transactionType !== "credit_note" &&
      transactionType !== "quotation";

    if (shouldEnforceBillStock) {
      const fallbackGdn = companyGodownsList[0] || "A";
      const aggregatedReq = new Map<string, { prod: Product; godown: string; reqQty: number }>();
      for (const item of cartItems) {
        const prod = products.find(p => p && p.id === item.productId);
        if (!prod) continue;
        const itemGodown = normalizeHoldGodown(item.godown, fallbackGdn);
        const packingMult = getPackingMultiplier(item.packingType, prod.unit);
        const reqQty = (item.quantity || 0) * packingMult;
        const key = `${prod.id}::${itemGodown.toUpperCase()}`;
        const prev = aggregatedReq.get(key);
        aggregatedReq.set(key, { prod, godown: itemGodown, reqQty: (prev?.reqQty || 0) + reqQty });
      }

      // If editing an existing record that already deducted or held stock, credit back its own prior qty
      // so editing price/customer/qty on an existing invoice is not falsely blocked by its own deduction
      const ownPriorCreditByKey = new Map<string, number>();
      if (editingEntryRecord) {
        const isEditQuotationHeld =
          transactionType === "quotation" && Boolean((editingEntryRecord as any).holdStock);
        const linkedAutoDnDelivered =
          transactionType === "billing" &&
          Boolean(editingEntryRecord.invoiceNo) &&
          (entries || []).some((d) => {
            if (!d || d.id === editingEntryRecord.id || d.type !== "out") return false;
            const dInv = String(d.invoiceNo || "").trim().toLowerCase();
            const bInv = String(editingEntryRecord.invoiceNo || "").trim().toLowerCase();
            return (dInv === `dn-${bInv}` || String(d.billedInvoiceNo || "").trim().toLowerCase() === bInv) &&
              d.deliveryStatus === "delivered";
          });
        const alreadyDeductedStock =
          isEditQuotationHeld ||
          editingEntryRecord.deliveryStatus === "delivered" ||
          (transactionType === "stock_transfer" && getStockTransferLegStatus(editingEntryRecord).isSourceDelivered) ||
          linkedAutoDnDelivered;
        if (alreadyDeductedStock) {
          const priorItems =
            editingEntryRecord.items && editingEntryRecord.items.length > 0
              ? editingEntryRecord.items
              : editingEntryRecord.productId
              ? [editingEntryRecord as any]
              : [];
          for (const pit of priorItems) {
            if (!pit?.productId) continue;
            const p = products.find((x) => x && x.id === pit.productId);
            const gKey = normalizeHoldGodown(pit.godown, fallbackGdn).toUpperCase();
            const mult = getPackingMultiplier(pit.packingType, p?.unit);
            const pq = (Number(pit.quantity) || 0) * mult;
            const k = `${pit.productId}::${gKey}`;
            ownPriorCreditByKey.set(k, (ownPriorCreditByKey.get(k) || 0) + pq);
          }
        }
      }

      for (const { prod, godown: itemGodown, reqQty } of aggregatedReq.values()) {
        const gStocks = prod.godownStocks || {};
        const matchedKey = Object.keys(gStocks).find(
          (k) => normalizeHoldGodown(k, fallbackGdn).toUpperCase() === itemGodown.toUpperCase()
        );
        const gStock =
          matchedKey !== undefined
            ? Number(gStocks[matchedKey] || 0)
            : Object.keys(gStocks).length > 0
            ? 0
            : Number(prod.stock || 0);
        const heldQty = heldStockSummary.getHeldQty(prod.id, itemGodown);
        const ownCredit = ownPriorCreditByKey.get(`${prod.id}::${itemGodown.toUpperCase()}`) || 0;
        const availableUnheld = Math.max(0, gStock - heldQty + ownCredit);

        if (availableUnheld <= 0 || availableUnheld + 1e-6 < reqQty) {
          if (heldQty > 0) {
            const holdingList = heldStockSummary.getHoldingQuotations(prod.id, itemGodown);
            const refs = Array.from(new Set(holdingList.map((h) => h.refNo))).join(", ");
            const hasBillHold = holdingList.some((h) => h.sourceType === "sales_bill");
            const hasQuoteHold = holdingList.some((h) => h.sourceType !== "sales_bill");
            if (hasBillHold && !hasQuoteHold) {
              toast.error(
                `🔒 CANNOT GENERATE ${transactionType === "quotation" ? "QUOTATION" : "BILL"}: "${prod.name}" has ${gStock} ${prod.unit || "units"} in Godown ${itemGodown}, but ${heldQty} is HELD by pending Sales Bill(s) [${refs}] awaiting Delivery Note acceptance (auto-releases after 6 hrs). Available: ${availableUnheld} ${prod.unit || "units"} (Required: ${reqQty}).`
              );
            } else if (hasBillHold && hasQuoteHold) {
              toast.error(
                `🔒 CANNOT GENERATE ${transactionType === "quotation" ? "QUOTATION" : "BILL"}: "${prod.name}" has ${gStock} ${prod.unit || "units"} in Godown ${itemGodown}, but ${heldQty} is HELD by pending Sales Bill(s) (6h hold) / Quotation(s) [${refs}]. Available: ${availableUnheld} ${prod.unit || "units"} (Required: ${reqQty}).`
              );
            } else {
              toast.error(
                `🔒 CANNOT GENERATE ${transactionType === "quotation" ? "QUOTATION" : "BILL"}: "${prod.name}" has ${gStock} ${prod.unit || "units"} in Godown ${itemGodown}, but ${heldQty} is HELD by quotation(s) [${refs}]. Available: ${availableUnheld} ${prod.unit || "units"} (Required: ${reqQty}). Cancel the quotation in Pull Quotation to release stock.`
              );
            }
          } else {
            toast.error(`CANNOT GENERATE ${transactionType === "quotation" ? "QUOTATION" : "BILL"}: "${prod.name}" is OUT OF STOCK in Godown ${itemGodown}! (Available Stock: ${gStock} ${prod.unit || "units"}, Required: ${reqQty} ${prod.unit || "units"}). Please update stock or remove item.`);
          }
          return;
        }
      }
    }

    if (transactionType === "stock_transfer") {
      if (godown === transferToGodown) {
        toast.error("Source Godown (FROM) and Destination Godown (TO) cannot be the same!");
        return;
      }
      setSubmitting(true);
      const existingTransferLeg = editingEntryRecord ? getStockTransferLegStatus(editingEntryRecord) : null;
      const payload = {
        type: "out" as const,
        date,
        partner: `[GODOWN TRANSFER] Godown #${godown} ➔ Godown #${transferToGodown}`,
        salesPerson: salesPerson.trim() || undefined,
        note: note || `Godown Stock Transfer from Godown #${godown} to Godown #${transferToGodown}`,
        paymentType: "transfer" as const,
        partnerAddress: activeCompany.address || "N/A",
        partnerPhone: activeCompany.phone || "N/A",
        partnerGST: activeCompany.gstNo || "URP",
        items: cartItems.map(it => ({ ...it, godown: godown, targetGodown: transferToGodown })),
        subType: "stock_transfer",
        fromGodown: godown,
        targetGodown: transferToGodown,
        sourceDeliveryStatus: existingTransferLeg ? existingTransferLeg.sourceStatus : ("not_delivered" as const),
        destinationReceiveStatus: existingTransferLeg ? existingTransferLeg.destinationStatus : ("not_received" as const),
        deliveryStatus: existingTransferLeg ? existingTransferLeg.overallDeliveryStatus : ("not_delivered" as const),
      };

      const entry =
        editingEntryId && onUpdateEntry
          ? await onUpdateEntry(editingEntryId, payload)
          : await onAddEntry(payload);
      setSubmitting(false);
      if (entry) {
        if (!editingEntryId) {
          toast.success(`Stock Transfer (${cartItems.reduce((s, i) => s + i.quantity, 0)} units: Godown #${godown} ➔ Godown #${transferToGodown}) created — mark Delivered (Source) & Received (Destination) in History!`);
        }
        clearSalesForm();
        setTimeout(() => sourceGodownInputRef.current?.focus({ preventScroll: true }), 0);
      }
      return;
    }

    const fallbackCashPartner =
      transactionType === "billing" && paymentType === "cash" ? "CASH" : "";
    if (!activeCustomer && !customerSearch.trim() && !fallbackCashPartner) {
      toast.error("Please select or enter a Customer.");
      partnerInputRef.current?.focus();
      return;
    }

    const submitPartnerName = activeCustomer ? activeCustomer.name : (customerSearch.trim() || fallbackCashPartner);
    const submitCashLock = isSalesBillingCashLocked({
      transactionType,
      partnerName: submitPartnerName,
      editingEntry: editingEntryRecord || null,
    });
    if (submitCashLock.locked && paymentType === "credit") {
      setPaymentType("cash");
      toast.error(submitCashLock.message);
      return;
    }

    const resolvedPayment = resolveBillingPayments({
      transactionType,
      paymentType: submitCashLock.locked ? "cash" : paymentType,
      splitPayments,
      grandTotal: invoiceTotals.grandTotal,
    });

    if (!resolvedPayment.isValid) {
      toast.error(resolvedPayment.error || "Invalid payment allocation.");
      return;
    }

    if (
      submitCashLock.locked &&
      (resolvedPayment.effectivePaymentType === "credit" || resolvedPayment.creditAmount > 0.01)
    ) {
      setPaymentType("cash");
      toast.error(submitCashLock.message);
      return;
    }

    const { payments, effectivePaymentType, creditAmount, nonCreditPaidAmount, isPaid } = resolvedPayment;

    // Hard-block saving any Sales Billing Credit invoice that crosses the customer's remaining credit limit
    if (transactionType === "billing" && creditAmount > 0.01) {
      const submitCreditCheck = evaluateCustomerCreditLimit({
        customer: activeCustomer,
        partnerName: activeCustomer ? activeCustomer.name : customerSearch.trim(),
        entries,
        activeCompanyId,
        excludeEntryId: editingEntryId || undefined,
        proposedCreditAmount: creditAmount,
      });
      if (submitCreditCheck.exceeded) {
        setCreditLimitPopup(submitCreditCheck);
        toast.error(submitCreditCheck.message, { id: "sales-credit-limit-exceeded" });
        return;
      }
    }

    setSubmitting(true);
    const pulledQtn =
      quotationEntries.find(q => q && (q.id === selectedPullQuotationId || q.invoiceNo === selectedPullQuotationId)) ||
      (selectedPullQuotationId ? (entries || []).find(q => q && (q.id === selectedPullQuotationId || q.invoiceNo === selectedPullQuotationId)) : undefined);
    const pulledDN = (entries || []).find(d => d && (d.id === selectedPullDeliveryNoteId || d.invoiceNo === selectedPullDeliveryNoteId || d.invoiceNo === selectedPullDeliveryNoteNo));

    const quotationNoStr = pulledQtn
      ? (pulledQtn.invoiceNo || `QTN-${pulledQtn.id.slice(0, 6)}`)
      : (editingEntryRecord?.quotationNo || undefined);
    const deliveryNoteNoStr = pulledDN
      ? (pulledDN.invoiceNo || `DN-${pulledDN.id.slice(0, 6)}`)
      : (selectedPullDeliveryNoteNo || editingEntryRecord?.deliveryNoteNo || undefined);

    const cleanViber = customerViberNumber.trim();
    const resolvedPartnerPhone =
      (activeCustomer?.phone && activeCustomer.phone !== "N/A" ? activeCustomer.phone : "") ||
      cleanViber ||
      "N/A";
    const resolvedPartnerViber = cleanViber || activeCustomer?.viberNumber || undefined;

    const payload = {
      type: (transactionType === "credit_note" ? "in" : "out") as const,
      date,
      dueDate: creditAmount > 0 ? (dueDate || undefined) : undefined,
      partner: submitPartnerName,
      ...(activeCompanyId && activeCompanyId !== "all" ? { companyId: activeCompanyId } : {}),
      salesPerson: salesPerson.trim() || undefined,
      note: note || (transactionType === "quotation" ? (holdStock ? "Sales Quotation (Stock Held)" : "Sales Quotation") : transactionType === "delivery_note" ? "Delivery Note" : transactionType === "credit_note" ? "Credit Note Return" : "Multi-product Sale"),
      paymentType: effectivePaymentType,
      partnerAddress: activeCustomer ? activeCustomer.address : "N/A",
      partnerPhone: resolvedPartnerPhone,
      partnerViberNumber: resolvedPartnerViber,
      partnerGST: activeCustomer ? activeCustomer.gstNo : "URP",
      items:
        transactionType === "billing" && !pulledDN && !editingEntryId
          ? cartItems.map((it) => ({ ...it, deliveryStatus: "not_delivered" as const }))
          : cartItems,
      subType: transactionType,
      payments,
      ...(transactionType === "billing"
        ? {
            paidAmount: nonCreditPaidAmount,
            isPaid,
            deliveryStatus:
              pulledDN?.deliveryStatus === "delivered"
                ? ("delivered" as const)
                : editingEntryRecord?.deliveryStatus || ("not_delivered" as const),
            finalDeliveryStatus:
              pulledDN?.finalDeliveryStatus ||
              editingEntryRecord?.finalDeliveryStatus ||
              ("not_delivered" as const),
          }
        : transactionType === "delivery_note"
        ? {
            deliveryStatus: editingEntryRecord?.deliveryStatus || ("not_delivered" as const),
            finalDeliveryStatus: editingEntryRecord?.finalDeliveryStatus || ("not_delivered" as const),
          }
        : {}),
      quotationNo: quotationNoStr,
      pulledQuotationId: pulledQtn?.id || undefined,
      holdStock: transactionType === "quotation" ? holdStock : undefined,
      quotationStatus: transactionType === "quotation" ? ("active" as const) : undefined,
      ...(supportsSalesPriceTier && activePriceTier !== "none"
        ? {
            priceTier: activePriceTier,
            priceTierPercent: activePriceTierOption.markupPercent,
          }
        : {
            priceTier: undefined,
            priceTierPercent: undefined,
          }),
      deliveryNoteNo: deliveryNoteNoStr,
      ...(invoiceTotals.discountAmount > 0 && discountVal.trim()
        ? {
            discountVal: discountVal.trim(),
            discountType: discountType === "percent" || discountVal.includes("%") ? ("percent" as const) : ("flat" as const),
            discountAmount: invoiceTotals.discountAmount,
          }
        : {
            discountVal: undefined,
            discountType: undefined,
            discountAmount: undefined,
          }),
      subTotal: invoiceTotals.subTotal,
      grandTotal: invoiceTotals.grandTotal,
    };

    const entry =
      editingEntryId && onUpdateEntry
        ? await onUpdateEntry(editingEntryId, payload)
        : await onAddEntry(payload);
    setSubmitting(false);
    if (entry) {
      const savedEntryWithViber: StockEntry = {
        ...entry,
        partnerViberNumber: (entry as any).partnerViberNumber || resolvedPartnerViber,
        partnerPhone: entry.partnerPhone || resolvedPartnerPhone,
      };
      // Stay on the entry form: the invoice popup overlays this page and the form is ready for the next entry.
      clearSalesForm();
      if (options?.sendViberAfterSave) {
        const res = await sendInvoiceDirectToViber({
          invoice: savedEntryWithViber,
          products,
          customers,
          activeCompanyId,
          overridePhone: cleanViber || undefined,
        });
        if (res.status === "needs_phone") {
          setViberShareInvoice(savedEntryWithViber);
        } else {
          toast.success(
            res.pdfUrl
              ? `Viber chat opened for ${res.customerName} (${res.phone}) with invoice text & PDF link ready — press Enter (or Paste) to send.`
              : `Viber chat opened for ${res.customerName} (${res.phone}) with invoice text ready (copied to clipboard).`,
            {
              duration: 7000,
              action: res.viberUrl
                ? {
                    label: "Open Viber",
                    onClick: () => openViberProtocol(res.viberUrl),
                  }
                : undefined,
            }
          );
        }
      }
    }
  }

  // AI Order Slip Scanner Listener
  useEffect(() => {
    const handleOpenScanner = () => {
      setOrderSlipInitialTab("image");
      setIsOrderSlipScannerOpen(true);
    };
    window.addEventListener("open-order-slip-scanner", handleOpenScanner);
    return () => {
      window.removeEventListener("open-order-slip-scanner", handleOpenScanner);
    };
  }, []);

  if (viewMode === "history" || activeCompanyId === "all") {
    return (
      <div className="space-y-4">
        {/* Header Bar with New Bill Button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card border border-border p-4 rounded-lg shadow-sm">
          <div>
            <h2 className="text-xl font-bold text-foreground font-serif tracking-tight flex items-center gap-2">
              <History size={20} className="text-primary" />
              {transactionType === "billing" ? "Sales Invoices History" : transactionType === "quotation" ? "Sales Quotations History" : transactionType === "delivery_note" ? "Delivery Notes History" : transactionType === "stock_transfer" ? "Stock Transfers History" : "Credit Notes History"}
            </h2>
            <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
              Visualizing history of recorded {transactionType === "billing" ? "sales bills and customer transactions" : transactionType === "stock_transfer" ? "inter-godown stock transfers" : transactionType}
            </p>
          </div>
          {activeCompanyId === "all" ? (
            <div className="px-3.5 py-2 bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 rounded-lg tabular-nums text-xs font-bold flex items-center gap-2 shrink-0">
              <Lock size={14} className="text-amber-600 dark:text-amber-400" />
              <span>READ-ONLY VIEW (ALL COMPANIES)</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleStartNew}
              className="px-4 py-2.5 bg-primary hover:bg-primary/90 text-white rounded-lg tabular-nums text-xs font-bold flex items-center gap-2 shadow-md hover:shadow-lg transition-all shrink-0"
            >
              <Plus size={16} />{" "}
              {hasUnpostedDraft
                ? `Resume Draft ${transactionType === "billing" ? "Sales Bill" : transactionType === "quotation" ? "Quotation" : transactionType === "delivery_note" ? "Delivery Note" : transactionType === "stock_transfer" ? "Transfer" : "Credit Note"}${cartItems.length > 0 ? ` (${cartItems.length})` : ""}`
                : `+ New ${transactionType === "billing" ? "Sales Bill" : transactionType === "quotation" ? "Quotation" : transactionType === "delivery_note" ? "Delivery Note" : transactionType === "stock_transfer" ? "Transfer Entry" : "Credit Note"}`}{" "}
              <span className="text-[10px] opacity-90 tabular-nums bg-primary/80 px-1.5 py-0.5 rounded border border-primary/25">[Alt + K]</span>
            </button>
          )}
        </div>

        {/* Analytics Visualizer Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
            <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">
              {transactionType === "delivery_note" ? "Total Delivery Notes" : transactionType === "stock_transfer" ? "Total Stock Transfers" : "Total Invoices"}
            </span>
            <span className="text-2xl font-bold font-mono text-foreground">
              {salesHistoryEntries.length} {transactionType === "delivery_note" ? "Notes" : transactionType === "stock_transfer" ? "Transfers" : "Invoices"}
            </span>
          </div>

          {transactionType === "delivery_note" || transactionType === "stock_transfer" ? (
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
              <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">
                {transactionType === "delivery_note" ? "Total Dispatch Items" : "Total Transfer Items"}
              </span>
              <span className="text-2xl font-bold font-mono text-primary">
                {salesHistoryEntries.reduce((sum, e) => sum + (e.items && e.items.length > 0 ? e.items.length : (e.quantity ? 1 : 0)), 0)} Items
              </span>
            </div>
          ) : (
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
              <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">Cumulative Sales Value</span>
              <span className="text-2xl font-bold font-mono text-primary">
                MVR {fmtAmount(totalHistoryRevenue)}
              </span>
            </div>
          )}

          <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
            <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">Customer Accounts</span>
            <span className="text-2xl font-bold font-mono text-foreground">{new Set(salesHistoryEntries.map(e => e.partner)).size} Accounts</span>
          </div>
        </div>

        {/* Search & Filter Control Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-card border border-border p-3 rounded-lg shadow-sm">
          <div className="relative w-full sm:w-80">
            <input
              type="text"
              value={historySearch}
              onChange={e => setHistorySearch(e.target.value)}
              placeholder="Search invoice #, reference, customer, notes..."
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
            {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (
              <div className="flex items-center gap-2 overflow-x-auto">
                <span className="text-[10px] tabular-nums text-muted-foreground uppercase">Payment Filter:</span>
                {(["all", "cash", "credit", "transfer", "card"] as const).map(mode => (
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
          {(transactionType === "delivery_note" || transactionType === "billing") && (
            <div className="px-4 py-2 bg-secondary/40 border-b border-border flex flex-wrap items-center gap-3 text-[11px] font-semibold text-foreground">
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground font-bold">Row Status:</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs bg-pink-300 border border-pink-500/60 inline-block" />
                Partial Delivery
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs bg-sky-300 border border-sky-500/60 inline-block" />
                All Godowns Delivered
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-xs bg-emerald-300 border border-emerald-500/60 inline-block" />
                Final Delivered
              </span>
            </div>
          )}
          <div className="overflow-x-auto max-h-[70vh] overflow-y-auto">
            <table className="w-full text-left text-xs font-sans border-separate border-spacing-0">
              <thead className="bg-secondary/95 backdrop-blur text-muted-foreground tabular-nums text-[10px] uppercase border-b border-border sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-3 font-semibold">{transactionType === "stock_transfer" ? "Transfer #" : "Invoice #"}</th>
                  <th className="px-4 py-3 font-semibold">{transactionType === "stock_transfer" ? "Transfer Date & Time" : "Billing Date & Time"}</th>
                  <th className="px-4 py-3 font-semibold">{transactionType === "stock_transfer" ? "Transfer Route" : "Customer Account"}</th>
                  <th className="px-4 py-3 font-semibold">Reference</th>
                  <th className="px-4 py-3 font-semibold text-left">Items / Products</th>
                  {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (
                    <th className="px-4 py-3 font-semibold text-right">Grand Total (MVR)</th>
                  )}
                  {transactionType === "stock_transfer" ? (
                    <>
                      <th className="px-3 py-3 font-semibold text-center">Source Godown</th>
                      <th className="px-3 py-3 font-semibold text-center">Destination Godown</th>
                    </>
                  ) : (
                    <th className="px-4 py-3 font-semibold text-center">{transactionType === "delivery_note" ? "Delivery Status" : "Payment Mode"}</th>
                  )}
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
                {salesHistoryEntries.length === 0 ? (
                  <tr>
                    <td colSpan={transactionType === "delivery_note" ? 7 : transactionType === "stock_transfer" ? 8 : transactionType === "billing" ? 10 : 8} className="px-4 py-8 text-center text-muted-foreground tabular-nums text-xs">
                      No {transactionType === "stock_transfer" ? "stock transfer" : "sales"} history records found. Click "+ New {transactionType === "stock_transfer" ? "Transfer Entry" : "Sales Bill"}" above to create one.
                    </td>
                  </tr>
                ) : (
                  salesHistoryEntries.map(e => {
                    const amt = getStockEntryGrandTotal(e);
                    const itemsCount = e.items?.length || (e.quantity ? 1 : 0);
                    const dnFormattedNo = e.invoiceNo ? (e.invoiceNo.startsWith("DN") ? e.invoiceNo : `DN-${e.invoiceNo.replace(/^(INV|DLN|QTN)-?/, "")}`) : `DN-${e.id.slice(0, 6)}`;
                    const handleSelectEntryForEdit = () => {
                      const refStr = e.invoiceNo || `INV-${e.id.slice(0, 6)}`;
                      setEditingEntryId(e.id || "");
                      setEditingInvoiceNo(refStr);
                      if (e.items && e.items.length > 0) {
                        setCartItems(e.items.map(it => ({
                          ...it,
                          godown: (!it.godown || it.godown === "1" || it.godown === "Godown 1") ? (companyGodownsList[0] || "A") : it.godown
                        })));
                      } else if (e.productId && e.quantity) {
                        const subVal = (e.quantity || 0) * (e.pricePerUnit || 0);
                        setCartItems([{
                          productId: e.productId,
                          godown: (!e.godown || e.godown === "1" || e.godown === "Godown 1") ? (companyGodownsList[0] || "A") : e.godown,
                          quantity: e.quantity,
                          pricePerUnit: e.pricePerUnit || 0,
                          gstPercent: e.gstPercent || 12,
                          subTotal: subVal,
                          grandTotal: e.grandTotal || subVal * 1.12,
                        }]);
                      }
                      setIsAutoDefaultCashCustomer(false);
                      userClearedCustomerRef.current = false;
                      const matchedCust = customers.find(c => c.name.toLowerCase().trim() === (e.partner || "").toLowerCase().trim());
                      if (matchedCust) {
                        setSelectedCustomerId(matchedCust.id);
                        setCustomerSearch(matchedCust.name);
                      } else if (e.partner) {
                        setSelectedCustomerId("");
                        setCustomerSearch(e.partner);
                      }
                      setCustomerViberNumber(
                        (e as any).partnerViberNumber ||
                          (e.partnerPhone && e.partnerPhone !== "N/A" ? e.partnerPhone : "") ||
                          matchedCust?.viberNumber ||
                          matchedCust?.phone ||
                          ""
                      );
                      setSalesPerson(e.salesPerson || "");
                      if (supportsSalesPriceTier) {
                        setSalesPriceTier(normalizeSalesPriceTier((e as any).priceTier));
                      }
                      const rawEditDiscount =
                        (e as any).discountVal !== undefined && (e as any).discountVal !== null
                          ? String((e as any).discountVal).trim()
                          : "";
                      setDiscountVal(rawEditDiscount);
                      setDiscountType(
                        (e as any).discountType === "percent" || rawEditDiscount.includes("%") ? "percent" : "flat"
                      );
                      if (e.date) setDate(e.date);
                      if (e.dueDate) setDueDate(e.dueDate);
                      if (transactionType === "billing") {
                        const hydrated = hydrateCashBillingPaymentState(e);
                        setPaymentType(hydrated.billingMode);
                        setCashManuallyEdited(false);
                        setSplitPaymentInputs(hydrated.splitInputs);
                      } else if (e.paymentType) {
                        setPaymentType(e.paymentType === "credit" ? "credit" : "cash");
                      }
                      if (transactionType === "quotation") {
                        setHoldStock(Boolean((e as any).holdStock));
                      }
                      if (transactionType === "stock_transfer") {
                        if ((e as any).fromGodown) setGodown((e as any).fromGodown);
                        if ((e as any).targetGodown) setTransferToGodown((e as any).targetGodown);
                      }
                      setSelectedPullQuotationId((e as any).pulledQuotationId || e.quotationNo || "");
                      setSelectedPullDeliveryNoteId("");
                      setSelectedPullDeliveryNoteNo(e.deliveryNoteNo || "");
                      setNote(e.note || "");
                      setViewMode("new");
                      toast.success(`Editing #${refStr} — saving will update this record in place.`);
                    };

                    const rowTint =
                      transactionType === "delivery_note" || transactionType === "billing"
                        ? deliveryRowTint(e, entries)
                        : "";

                    return (
                      <Fragment key={e.id}>
                        <tr
                          onClick={() => {
                            if (transactionType === "delivery_note") {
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
                              : isReadOnlyAll
                                ? "hover:bg-slate-500/10 [&>td]:border-b [&>td]:border-border/60"
                                : "hover:bg-blue-500/10 dark:hover:bg-blue-950/30 [&>td]:border-b [&>td]:border-border/60"
                          }`}
                          title={transactionType === "delivery_note" ? "Click invoice to toggle product delivery status dropdown" : isReadOnlyAll ? "Click to view and print invoice details" : "Click to re-open invoice in Editable Sales Console"}
                        >
                        <td className="px-4 py-3 font-mono font-bold">
                          <button
                            type="button"
                            onClick={(ev) => {
                              if (transactionType === "delivery_note") {
                                ev.stopPropagation();
                                toggleExpandRow(e.id);
                              }
                            }}
                            className="text-primary hover:underline inline-flex items-center gap-1.5 cursor-pointer text-left"
                            title={transactionType === "delivery_note" ? "Click to toggle product delivery dropdown" : undefined}
                          >
                            {!isReadOnlyAll && transactionType !== "delivery_note" && ""}
                            {transactionType === "delivery_note" && (
                              <span className="text-[10px] text-primary/70">{expandedHistoryRows[e.id] ? "▼" : ""}</span>
                            )}
                            #{transactionType === "delivery_note" ? dnFormattedNo : (e.invoiceNo || `INV-${e.id.slice(0, 6)}`)}
                          </button>
                        </td>
                        <td className="px-4 py-3 font-mono text-muted-foreground group-hover:text-foreground whitespace-nowrap">
                          <div>{formatDDMMYYYY(e.date)}</div>
                          {formatHistoryTime(e) && (
                            <div className="text-[10.5px] font-semibold text-foreground/75 tabular-nums mt-0.5">
                              {formatHistoryTime(e)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-foreground group-hover:text-primary">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="group-hover:underline">{e.partner || "Walk-in Customer"}</span>
                            {e.priceTier && e.priceTier !== "none" && (() => {
                              const tOpt = getSalesPriceTierOption(e.priceTier);
                              return (
                                <span
                                  className="px-1.5 py-0.2 rounded text-[9.5px] font-bold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 shrink-0"
                                  title={`Invoice Price Tier: ${tOpt.label} on Standard Buy Cost`}
                                >
                                  {tOpt.shortLabel} +{tOpt.markupPercent}%
                                </span>
                              );
                            })()}
                          </div>
                          {(() => {
                            const matchedC = customers.find(c => c && c.name.toLowerCase().trim() === (e.partner || "").toLowerCase().trim());
                            const addr = (e.partnerAddress && e.partnerAddress !== "N/A" ? e.partnerAddress : "") || (matchedC?.address && matchedC.address !== "N/A" ? matchedC.address : "");
                            return addr ? (
                              <div className="text-[10px] font-normal text-muted-foreground truncate max-w-[220px]" title={addr}>
                                {addr}
                              </div>
                            ) : null;
                          })()}
                        </td>
                        <td className="px-4 py-3 max-w-[190px]">
                          {(() => {
                            const refText = formatDocumentReference(e.note);
                            const linkedTag = [
                              e.quotationNo && !refText.includes(e.quotationNo) ? `QTN: ${e.quotationNo}` : "",
                              e.deliveryNoteNo && !refText.includes(e.deliveryNoteNo) ? `DN: ${e.deliveryNoteNo}` : "",
                            ].filter(Boolean).join(" • ");
                            if (!refText && !linkedTag) {
                              return <span className="text-muted-foreground/45 text-[11px]">—</span>;
                            }
                            return (
                              <div className="space-y-0.5 min-w-0">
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
                        {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (
                          <td className="px-4 py-3 text-right font-mono font-bold text-primary">
                            MVR {amt.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                          </td>
                        )}
                        {transactionType === "stock_transfer" ? (() => {
                          const leg = getStockTransferLegStatus(e);
                          return (
                            <>
                              {/* Source Godown: Delivered / Not Delivered */}
                              <td
                                className="px-3 py-2.5 text-center"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  ev.preventDefault();
                                }}
                              >
                                <div className="inline-flex flex-col items-center gap-1">
                                  <span className="text-[9.5px] font-bold uppercase tracking-wide text-muted-foreground">
                                    From: Godown {leg.fromGodown}
                                  </span>
                                  <div className="inline-flex items-center gap-1" role="group" aria-label={`Source Godown ${leg.fromGodown} delivery status`}>
                                    <button
                                      type="button"
                                      disabled={isReadOnlyAll}
                                      aria-pressed={leg.isSourceDelivered}
                                      onClick={(ev) => {
                                        ev.stopPropagation();
                                        ev.preventDefault();
                                        onUpdateStockTransferStatus?.(e.id, { sourceDeliveryStatus: "delivered" });
                                      }}
                                      className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap ${
                                        leg.isSourceDelivered
                                          ? "bg-primary text-primary-foreground border-primary shadow-xs"
                                          : "bg-card text-muted-foreground border-border hover:border-primary/50 hover:text-primary"
                                      }`}
                                      title={`Mark Delivered from Source Godown ${leg.fromGodown} (deducts stock from ${leg.fromGodown})`}
                                    >
                                      ✓ Delivered
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isReadOnlyAll}
                                      aria-pressed={!leg.isSourceDelivered}
                                      onClick={(ev) => {
                                        ev.stopPropagation();
                                        ev.preventDefault();
                                        onUpdateStockTransferStatus?.(e.id, { sourceDeliveryStatus: "not_delivered" });
                                      }}
                                      className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap ${
                                        !leg.isSourceDelivered
                                          ? "bg-red-600 text-white border-red-600 shadow-xs"
                                          : "bg-card text-muted-foreground border-border hover:border-red-500/50 hover:text-red-600"
                                      }`}
                                      title={`Mark Not Delivered from Source Godown ${leg.fromGodown}`}
                                    >
                                      ✕ Not Delivered
                                    </button>
                                  </div>
                                </div>
                              </td>

                              {/* Destination Godown: Received / Not Received */}
                              <td
                                className="px-3 py-2.5 text-center"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  ev.preventDefault();
                                }}
                              >
                                <div className="inline-flex flex-col items-center gap-1">
                                  <span className="text-[9.5px] font-bold uppercase tracking-wide text-muted-foreground">
                                    To: Godown {leg.toGodown || "—"}
                                  </span>
                                  <div className="inline-flex items-center gap-1" role="group" aria-label={`Destination Godown ${leg.toGodown || ""} receipt status`}>
                                    <button
                                      type="button"
                                      disabled={isReadOnlyAll}
                                      aria-pressed={leg.isDestinationReceived}
                                      onClick={(ev) => {
                                        ev.stopPropagation();
                                        ev.preventDefault();
                                        onUpdateStockTransferStatus?.(e.id, { destinationReceiveStatus: "received" });
                                      }}
                                      className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap ${
                                        leg.isDestinationReceived
                                          ? "bg-primary text-primary-foreground border-primary shadow-xs"
                                          : "bg-card text-muted-foreground border-border hover:border-primary/50 hover:text-primary"
                                      }`}
                                      title={`Mark Received at Destination Godown ${leg.toGodown || "Target"} (adds stock to ${leg.toGodown || "Target"})`}
                                    >
                                      ✓ Received
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isReadOnlyAll}
                                      aria-pressed={!leg.isDestinationReceived}
                                      onClick={(ev) => {
                                        ev.stopPropagation();
                                        ev.preventDefault();
                                        onUpdateStockTransferStatus?.(e.id, { destinationReceiveStatus: "not_received" });
                                      }}
                                      className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap ${
                                        !leg.isDestinationReceived
                                          ? "bg-amber-600 text-white border-amber-600 shadow-xs"
                                          : "bg-card text-muted-foreground border-border hover:border-amber-500/50 hover:text-amber-700"
                                      }`}
                                      title={`Mark Not Received at Destination Godown ${leg.toGodown || "Target"}`}
                                    >
                                      ✕ Not Received
                                    </button>
                                  </div>
                                </div>
                              </td>
                            </>
                          );
                        })() : transactionType === "delivery_note" ? (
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
                              const isFinalDelivered = isAllDelivered && e.finalDeliveryStatus === "delivered";
                              const isPartial = deliveredCount > 0 && deliveredCount < totalItems;
                              const isExpanded = !!expandedHistoryRows[e.id];
                              const billHoldStatus = getSalesBillHoldStatus(e, entries, holdClockTick);

                              return (
                                <div className="inline-flex flex-col items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      toggleExpandRow(e.id);
                                    }}
                                    className={`px-3 py-1 rounded-lg text-xs tabular-nums font-extrabold border shadow-xs flex items-center gap-1.5 cursor-pointer transition-all ${
                                      isFinalDelivered
                                        ? "bg-emerald-600/20 text-emerald-700 dark:text-emerald-300 border-emerald-600/35 hover:bg-emerald-600/30"
                                        : isAllDelivered
                                          ? "bg-sky-500/20 text-sky-800 dark:text-sky-300 border-sky-500/35 hover:bg-sky-500/30"
                                          : isPartial
                                            ? "bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/30"
                                            : "bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/40 hover:bg-red-500/30"
                                    }`}
                                    title="Click invoice to dropdown product delivery & final delivery status"
                                  >
                                    <span>
                                      {isFinalDelivered
                                        ? `✓ FINAL DELIVERED (${deliveredCount}/${totalItems})`
                                        : isAllDelivered
                                          ? `GODOWNS DONE (${deliveredCount}/${totalItems}) · FINAL PENDING`
                                          : isPartial
                                            ? `PARTIAL (${deliveredCount}/${totalItems})`
                                            : `✕ NOT DELIVERED (${deliveredCount}/${totalItems})`}
                                    </span>
                                    <span className="text-[10px]">{isExpanded ? "▲" : "▼"}</span>
                                  </button>
                                  {isAllDelivered && !isFinalDelivered && !isReadOnlyAll && onUpdateFinalDeliveryStatus && (
                                    <button
                                      type="button"
                                      onClick={(ev) => {
                                        ev.stopPropagation();
                                        onUpdateFinalDeliveryStatus(e.id, "delivered");
                                      }}
                                      className="px-2.5 py-0.5 rounded-md text-[10.5px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer"
                                      title="Confirm Final Delivery to customer and activate DELIVERED seal on invoice"
                                    >
                                      ✓ Confirm Final Delivery
                                    </button>
                                  )}
                                  {!isAllDelivered && billHoldStatus.isHolding && (
                                    <span
                                      className="px-2 py-0.5 rounded text-[9.5px] tabular-nums font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40"
                                      title="Posted Sales Bill stock is held until accepted & delivered in Delivery Note (auto-releases after 6 hours)"
                                    >
                                      🔒 Stock Held · {billHoldStatus.remainingLabel} left
                                    </span>
                                  )}
                                  {!isAllDelivered && billHoldStatus.isExpired && (
                                    <span
                                      className="px-2 py-0.5 rounded text-[9.5px] tabular-nums font-semibold bg-muted text-muted-foreground border border-border"
                                      title="6-hour stock hold window has elapsed — held qty has been released automatically"
                                    >
                                      ⏱ 6h Hold Released
                                    </span>
                                  )}
                                  <span className="text-[9px] tabular-nums text-muted-foreground font-semibold">
                                    {isExpanded ? "Click to collapse" : "Click to view products"}
                                  </span>
                                </div>
                              );
                            })()}
                          </td>
                        ) : (
                          <td className="px-4 py-3 text-center">
                            <div className="flex flex-col items-center gap-1">
                              {(() => {
                                const normalizedPays = getNormalizedEntryPayments(e);
                                if (normalizedPays.length > 1) {
                                  return (
                                    <>
                                      <span className="px-2 py-0.5 rounded text-[10px] tabular-nums font-bold uppercase bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                                        MULTI ({normalizedPays.length})
                                      </span>
                                      <div className="flex flex-wrap items-center justify-center gap-1 max-w-[190px]">
                                        {normalizedPays.map((p, pIdx) => (
                                          <span
                                            key={`${p.method}-${pIdx}`}
                                            className={`px-1.5 py-0.2 rounded text-[9px] tabular-nums font-bold uppercase border ${
                                              p.method === "cash"
                                                ? "bg-primary/10 text-primary border-primary/25"
                                                : p.method === "credit"
                                                ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30"
                                                : p.method === "transfer"
                                                ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                                                : "bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/30"
                                            }`}
                                          >
                                            {PAYMENT_METHOD_LABELS[p.method]} {fmtAmount(p.amount)}
                                          </span>
                                        ))}
                                      </div>
                                    </>
                                  );
                                }
                                const singleMode = (normalizedPays[0]?.method || e.paymentType || "cash").toLowerCase();
                                return (
                                  <span className={`px-2 py-0.5 rounded text-[10px] tabular-nums font-bold uppercase ${
                                    singleMode === "cash"
                                      ? "bg-primary/10 text-primary border border-primary/25"
                                      : singleMode === "credit"
                                      ? "bg-amber-500/10 text-amber-600 border border-amber-500/30"
                                      : singleMode === "card"
                                      ? "bg-violet-500/10 text-violet-600 dark:text-violet-400 border border-violet-500/30"
                                      : "bg-blue-500/10 text-blue-600 border border-blue-500/30"
                                  }`}>
                                    {singleMode}
                                  </span>
                                );
                              })()}
                              {transactionType === "billing" && (() => {
                                const billHoldStatus = getSalesBillHoldStatus(e, entries, holdClockTick);
                                if (billHoldStatus.isHolding) {
                                  return (
                                    <span
                                      className="px-2 py-0.5 rounded text-[9px] tabular-nums font-bold uppercase bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40"
                                      title="Stock held until accepted & delivered in Delivery Note (auto-releases after 6 hrs)"
                                    >
                                      🔒 HELD · {billHoldStatus.remainingLabel}
                                    </span>
                                  );
                                }
                                if (billHoldStatus.isExpired) {
                                  return (
                                    <span
                                      className="px-2 py-0.5 rounded text-[9px] tabular-nums font-semibold uppercase bg-muted text-muted-foreground border border-border"
                                      title="6-hour stock hold expired — held quantity released automatically"
                                    >
                                      ⏱ 6h Hold Released
                                    </span>
                                  );
                                }
                                return null;
                              })()}
                              {transactionType === "quotation" && (() => {
                                const qCancelled = isQuotationCancelled(e);
                                const qBilled = isQuotationBilled(e, usedQuotationRefs);
                                if (qCancelled) {
                                  return (
                                    <span className="px-2 py-0.5 rounded text-[9px] tabular-nums font-bold uppercase bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30">
                                      ✕ CANCELLED
                                    </span>
                                  );
                                }
                                if (qBilled) {
                                  return (
                                    <span className="px-2 py-0.5 rounded text-[9px] tabular-nums font-bold uppercase bg-primary/15 text-primary border border-primary/30">
                                      ✓ BILLED{e.billedInvoiceNo ? ` (#${e.billedInvoiceNo})` : ""}
                                    </span>
                                  );
                                }
                                if (e.holdStock) {
                                  return (
                                    <span className="px-2 py-0.5 rounded text-[9px] tabular-nums font-bold uppercase bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40">
                                      🔒 STOCK HELD
                                    </span>
                                  );
                                }
                                return (
                                  <span className="px-2 py-0.5 rounded text-[9px] tabular-nums font-bold uppercase bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                                    OPEN QUOTE
                                  </span>
                                );
                              })()}
                            </div>
                          </td>
                        )}
                        {transactionType === "billing" && (
                          <td className="px-4 py-3 text-center" onClick={ev => ev.stopPropagation()}>
                            {(() => {
                              const normalizedPays = getNormalizedEntryPayments(e);
                              const isCreditInvoice =
                                (e.paymentType || "").toLowerCase() === "credit" ||
                                normalizedPays.some((p) => p.method === "credit" && p.amount > 0);
                              if (!isCreditInvoice) {
                                return <span className="text-muted-foreground/40 tabular-nums text-xs">—</span>;
                              }
                              const paidAmt = getEntryCreditPaidAmount(e);
                              const remainingAmt = Math.max(0, amt - paidAmt);
                              const isFullyPaid = Boolean((e as any).isPaid) || (amt > 0 && remainingAmt <= 0.01);

                              if (isFullyPaid) {
                                return (
                                  <span
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] tabular-nums font-bold uppercase bg-primary/15 text-primary border border-primary/25"
                                    title={`Credit invoice settled (MVR ${amt.toLocaleString("en-US", { minimumFractionDigits: 2 })})`}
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

                              const handlePayCredit = (ev: React.MouseEvent) => {
                                ev.stopPropagation();
                                ev.preventDefault();
                                const refNo = e.invoiceNo || e.id;
                                const displayRef = e.invoiceNo || `INV-${e.id.slice(0, 6)}`;
                                const itemSummary = e.items && e.items.length > 0
                                  ? e.items
                                      .map(i => `${i.quantity}x ${products.find(p => p && p.id === i.productId)?.name || "Product"}`)
                                      .join(", ")
                                  : `${e.quantity || 1}x ${products.find(p => p && p.id === e.productId)?.name || "Product"}`;
                                const voucherPrefill = {
                                  source: "sales-credit-pay",
                                  entryId: e.id,
                                  type: "receipt" as const,
                                  date: new Date().toISOString().split("T")[0],
                                  debitAccount: getFirstCreatedLedgerName(activeCompanyId, "cash"),
                                  creditAccount: e.partner || "Walk-in Customer",
                                  amount: Number(remainingAmt.toFixed(2)),
                                  mode: "cash" as const,
                                  referenceNo: refNo,
                                  narration: `Credit sales payment received from ${e.partner || "Customer"} against Invoice #${displayRef} (Bill Date: ${formatDDMMYYYY(e.date)} | Items: ${itemSummary} | Invoice Total: MVR ${fmtAmount(amt)}${paidAmt > 0 ? ` | Remaining: MVR ${fmtAmount(remainingAmt)}` : ""})`,
                                };
                                if (setActiveEditRecord) setActiveEditRecord(voucherPrefill);
                                if (setPage) setPage("vouchers-receipt");
                                toast.success(`Transferred Credit Invoice #${displayRef} (MVR ${fmtAmount(remainingAmt)}) to Receipt Voucher!`);
                              };

                              return (
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={handlePayCredit}
                                    className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-md text-[11px] tabular-nums font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer transition-all"
                                    title={`Pay Credit Invoice #${e.invoiceNo || e.id.slice(0, 6)} via Receipt Voucher (MVR ${fmtAmount(remainingAmt)})`}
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
                              const pays = getNormalizedEntryPayments(e);
                              const hasCredit =
                                (e.paymentType || "").toLowerCase() === "credit" ||
                                pays.some((p) => p.method === "credit" && p.amount > 0);
                              const dueAmt = hasCredit ? Math.max(0, amt - getEntryCreditPaidAmount(e)) : 0;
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
                            {!isReadOnlyAll && transactionType === "quotation" && !isQuotationCancelled(e) && !isQuotationBilled(e, usedQuotationRefs) && (
                              <>
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    if (setActiveEditRecord) setActiveEditRecord(resolveFreshQuotationForConversion(e, entries));
                                    if (setPage) setPage("sales-billing");
                                    toast.success(`Loaded Quotation #${e.invoiceNo || e.id.slice(0, 6)} into Sales Billing`);
                                  }}
                                  className="h-7 w-7 inline-flex items-center justify-center rounded-md shadow-sm cursor-pointer transition-colors bg-teal-600 hover:bg-teal-700 text-white"
                                  title="To Bill — Convert Quotation to Sales Bill"
                                  aria-label="To Bill — Convert Quotation to Sales Bill"
                                >
                                  <FileCheck size={14} />
                                </button>
                                <button
                                  type="button"
                                  disabled={cancellingQuotation}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    handleCancelSelectedQuotation(e);
                                  }}
                                  className="h-7 w-7 inline-flex items-center justify-center rounded-md shadow-sm cursor-pointer transition-colors bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50"
                                  title={e.holdStock ? "Cancel Quotation — release held stock" : "Cancel Quotation"}
                                  aria-label={e.holdStock ? "Cancel Quotation — release held stock" : "Cancel Quotation"}
                                >
                                  <Ban size={14} />
                                </button>
                              </>
                            )}
                            {!isReadOnlyAll && transactionType === "delivery_note" && (
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  if (setActiveEditRecord) setActiveEditRecord(resolveFreshDeliveryNoteForConversion(e, entries));
                                  if (setPage) setPage("sales-billing");
                                  toast.success(`Loaded Delivery Note #${dnFormattedNo || e.invoiceNo || e.id.slice(0, 6)} into Sales Billing`);
                                }}
                                className="h-7 w-7 inline-flex items-center justify-center rounded-md shadow-sm cursor-pointer transition-colors bg-teal-600 hover:bg-teal-700 text-white"
                                title="To Bill — Convert Delivery Note to Sales Bill"
                                aria-label="To Bill — Convert Delivery Note to Sales Bill"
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
                                aria-label={`Edit and re-save ${e.invoiceNo || "invoice"}`}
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
                                      title: `${pageTitle} #${transactionType === "delivery_note" ? dnFormattedNo : (e.invoiceNo || e.id.slice(0, 6))}`,
                                    });
                                  }}
                                  className="h-7 px-1.5 inline-flex items-center justify-center gap-1 rounded-md shadow-sm cursor-pointer transition-colors bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-bold"
                                  title={`View ${entryPhotos.length} attached delivery photo${entryPhotos.length === 1 ? "" : "s"}`}
                                  aria-label={`View attached delivery photos for ${e.invoiceNo || e.id.slice(0, 6)}`}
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
                              aria-label={`${isReadOnlyAll ? "View or print" : "Print"} ${e.invoiceNo || "invoice"}`}
                            >
                              <Printer size={14} />
                            </button>
                            {transactionType !== "stock_transfer" && (
                              <button
                                type="button"
                                disabled={viberLaunchingId === e.id}
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  void handleDirectViberSend(e);
                                }}
                                className="h-7 w-7 inline-flex items-center justify-center rounded-md shadow-sm cursor-pointer transition-colors bg-[#7360f2] hover:bg-[#5e4bd8] text-white disabled:opacity-60"
                                title="Send directly via Viber (auto-opens customer's chat with invoice & PDF link ready)"
                                aria-label={`Send ${e.invoiceNo || "invoice"} via Viber`}
                              >
                                {viberLaunchingId === e.id ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                              </button>
                            )}
                            {!isReadOnlyAll && (
                              <button
                                type="button"
                                onClick={async (ev) => {
                                  ev.stopPropagation();
                                  ev.preventDefault();
                                  const refNo = e.invoiceNo || `INV-${e.id.slice(0, 6)}`;
                                  if (window.confirm(`Are you sure you want to completely delete sales record ${refNo} from the system?`)) {
                                    if (onDeleteEntry) {
                                      await onDeleteEntry(e.id);
                                    }
                                  }
                                }}
                                className="h-7 w-7 inline-flex items-center justify-center rounded-md shadow-sm cursor-pointer transition-colors bg-red-600 hover:bg-red-700 text-white"
                                title="Delete"
                                aria-label={`Delete ${e.invoiceNo || "invoice"}`}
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
                          <tr key={`${e.id}_expanded`} className="border-b border-primary/20 font-mono">
                            <td colSpan={transactionType === "delivery_note" ? 7 : transactionType === "billing" ? 10 : 8} className="p-0">
                              <div>
                                <DeliveryItemsTable
                                  entry={e}
                                  items={eItems}
                                  products={products}
                                  allEntries={entries}
                                  readOnly={isReadOnlyAll}
                                  verb="Delivered"
                                  onUpdateStatus={onUpdateDeliveryStatus}
                                  onUpdateFinalDelivery={onUpdateFinalDeliveryStatus}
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
              className="px-6 py-3 bg-primary hover:bg-primary/90 text-white rounded-lg font-mono text-sm font-bold flex items-center gap-2 shadow-lg hover:shadow-xl transition-all cursor-pointer"
            >
              <Plus size={18} />{" "}
              {hasUnpostedDraft
                ? `Resume Draft ${transactionType === "billing" ? "Sales Bill" : transactionType === "quotation" ? "Quotation" : transactionType === "delivery_note" ? "Delivery Note" : transactionType === "stock_transfer" ? "Transfer" : "Credit Note"}${cartItems.length > 0 ? ` (${cartItems.length})` : ""}`
                : `+ Create New ${transactionType === "billing" ? "Sales Bill" : transactionType === "quotation" ? "Quotation" : transactionType === "delivery_note" ? "Delivery Note" : transactionType === "stock_transfer" ? "Transfer Entry" : "Credit Note"}`}{" "}
              <span className="text-[11px] opacity-90 tabular-nums bg-primary/80 px-2 py-0.5 rounded border border-primary/25">[Alt + K]</span>
            </button>
          </div>
        )}
        {viberShareInvoice && (
          <ViberShareInvoiceModal
            invoice={viberShareInvoice}
            products={products}
            customers={customers}
            activeCompanyId={activeCompanyId}
            onClose={() => setViberShareInvoice(null)}
          />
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
      {/* Top Navigation Bar with Back to History Button & AI PDF Reader */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-card border border-border px-2.5 py-1 rounded-lg shadow-sm">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setViewMode("history")}
            className="px-2.5 py-1 min-h-[30px] bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5 cursor-pointer max-w-full"
          >
            <ArrowLeft size={13} className="shrink-0" />
            <span className="truncate">Back to {transactionType === "billing" ? "Sales" : transactionType === "quotation" ? "Quotations" : transactionType === "delivery_note" ? "Delivery Notes" : transactionType === "stock_transfer" ? "Stock Transfers" : "Credit Notes"} History</span>
            <span className="hidden sm:inline text-[10px] opacity-80 tabular-nums bg-card px-1.5 py-0.2 rounded border border-border shrink-0">[Alt + I / Ctrl + V]</span>
          </button>
          <span className="text-[11px] tabular-nums text-muted-foreground font-semibold hidden md:inline">
            Active POS Console ({pageTitle})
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
                    title="View attached delivery photos"
                  >
                    <Camera size={11} /> Photos ({editPhotos.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => { clearSalesForm(); toast.info("Exited edit mode — ready for a new invoice."); }}
                  className="ml-1 px-1.5 py-0.2 rounded bg-card hover:bg-secondary text-foreground border border-border text-[10px] font-semibold cursor-pointer"
                >
                  Cancel Edit
                </button>
              </div>
            );
          })()}
        </div>


        <div className="grid grid-cols-1 min-[380px]:grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              setOrderSlipInitialTab("text");
              setIsOrderSlipScannerOpen(true);
            }}
            className="w-full sm:w-auto justify-center px-2.5 py-1 min-h-[30px] bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            title="Paste order slip, Tax Invoice, Sales Quotation, or WhatsApp/Viber order text"
          >
            <AlignLeft size={13} className="shrink-0" />
            <span className="truncate">Paste Order Text</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setOrderSlipInitialTab("image");
              setIsOrderSlipScannerOpen(true);
            }}
            className="w-full sm:w-auto justify-center px-2.5 py-1 min-h-[30px] bg-primary hover:bg-primary/90 text-white rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            title="Scan order screenshot or handwritten order slip photo [Alt + S]"
          >
            <SlidersHorizontal size={13} className="shrink-0 text-yellow-300" />
            <span className="truncate">AI Order Slip Scanner</span>
            <span className="hidden sm:inline shrink-0 text-[10px]">[ALT + S]</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPdfModalOpen(true)}
            className="w-full sm:w-auto justify-center px-2.5 py-1 min-h-[30px] bg-primary hover:bg-primary/90 text-white rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
          >
            <SlidersHorizontal size={13} className="shrink-0 text-yellow-300" />
            <span className="truncate">AI PDF Invoice Reader</span>
          </button>
        </div>
      </div>

      <div className="flex flex-col bg-card border border-border rounded-lg shadow-sm p-1.5 sm:p-2 gap-1.5 font-sans text-foreground relative">
          
          {/* 1. TOP HEADER RIBBON: Customer Account or Inter-Company Stock Transfer Controls */}
          {transactionType === "stock_transfer" ? (
            <div className="bg-primary/10 border border-border p-2.5 rounded-lg space-y-2 flex-shrink-0 shadow-sm relative z-40">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Sender Company */}
                {/* Active Company Name */}
                <div className="w-full sm:flex-1 sm:min-w-[180px] min-w-0">
                  <span className="block text-[10px] tabular-nums text-primary font-bold mb-0.5 flex items-center gap-1">
                    COMPANY (ACTIVE LOCATION)
                  </span>
                  <div className="px-3 py-1.5 bg-card border border-border rounded-lg text-xs font-bold text-foreground flex items-center justify-between gap-2 shadow-sm">
                    <span className="truncate">{activeCompany.name}</span>
                    <span className="text-[9px] tabular-nums bg-primary/20 text-primary px-1.5 py-0.5 rounded font-bold shrink-0">ACTIVE</span>
                  </div>
                </div>

                {/* Source Godown (FROM) */}
                <div className="w-full sm:flex-1 sm:min-w-[180px] min-w-0">
                  <span className="block text-[10px] tabular-nums text-primary font-bold mb-0.5 flex items-center gap-1">
                    SOURCE GODOWN (FROM)
                  </span>
                  <Select
                    ref={sourceGodownInputRef}
                    data-first-field
                    value={godown}
                    onChange={e => setGodown(e.target.value as Godown)}
                    onKeyDown={e => {
                      if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey) {
                        destGodownInputRef.current?.focus();
                      }
                    }}
                    className="w-full px-3 py-1.5 border border-border focus:border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none shadow-sm cursor-pointer"
                  >
                    {getCompanyGodowns(localStorage.getItem("active_company_id") || activeCompanyId || "fb_evening").map(g => (
                      <option key={g} value={g}>
                        Godown #{g} (Source Hub)
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Arrow indicator */}
                <div className="hidden md:flex items-center text-primary font-bold text-lg pt-2">
                  ➔
                </div>

                {/* Destination Godown (TO) */}
                <div className="w-full sm:flex-1 sm:min-w-[180px] min-w-0">
                  <span className="block text-[10px] tabular-nums text-primary font-bold mb-0.5 flex items-center gap-1">
                    DESTINATION GODOWN (TO)
                  </span>
                  <Select
                    ref={destGodownInputRef}
                    value={transferToGodown}
                    onChange={e => setTransferToGodown(e.target.value)}
                    onKeyDown={e => {
                      if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey) {
                        dateInputRef.current?.focus();
                      }
                    }}
                    className="w-full px-3 py-1.5 border border-border focus:border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold cursor-pointer"
                  >
                    {getCompanyGodowns(localStorage.getItem("active_company_id") || activeCompanyId || "fb_evening").map(g => (
                      <option key={g} value={g} disabled={g === godown}>
                        Godown #{g} {g === godown ? "(Source Hub)" : "(Target Hub)"}
                      </option>
                    ))}
                  </Select>
                </div>

                {/* Transfer Date */}
                <div className="w-full min-[360px]:w-[calc(50%-0.375rem)] sm:w-36 min-w-0">
                  <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-0.5">TRANSFER DATE</span>
                  <DDMMYYYYDateInput
                    inputRef={dateInputRef}
                    value={date}
                    onChange={setDate}
                    onEnterCommit={(_, e) => {
                      e.preventDefault();
                      salesPersonInputRef.current?.focus();
                    }}
                    className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                  />
                </div>

                {/* Transfer Agent / Staff */}
                <div className="w-full min-[360px]:w-[calc(50%-0.375rem)] sm:w-40 min-w-0">
                  <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-0.5">STAFF / DRIVER</span>
                  <input
                    ref={salesPersonInputRef}
                    type="text"
                    value={salesPerson}
                    onChange={e => setSalesPerson(e.target.value)}
                    onKeyDown={e => {
                      if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey) {
                        e.preventDefault();
                        productSearchRef.current?.focus();
                      }
                    }}
                    placeholder="Driver / Staff name..."
                    className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-secondary/20 border border-border p-1.5 rounded-lg space-y-1.5 flex-shrink-0 shadow-sm relative z-40">
              
              {/* Upper Row: Main Details */}
              <div className="flex flex-wrap items-start justify-between gap-2">
                {/* Customer Search / Free-Text Writing Box + Add Customer Button */}
                <div className="w-full sm:flex-1 sm:min-w-[220px] min-w-0">
                <div className="flex items-center justify-between mb-0.5">
                  <span className="text-[10px] tabular-nums text-muted-foreground font-bold flex items-center gap-1">
                    <User size={11} className="text-primary" />{" "}
                    {paymentType === "cash"
                      ? "CUSTOMER NAME (WRITE OR SELECT) [ALT + C]"
                      : "CUSTOMER ACCOUNT [ALT + C]"}
                  </span>
                  {activeCustomer && (
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-[9px] tabular-nums text-primary font-bold bg-primary/10 px-1.5 py-0.2 rounded border border-primary/25">
                        {activeCustomer.phone || activeCustomer.gstNo || "VERIFIED ACCOUNT"}
                      </span>
                      {activeCustomer.creditLimitDays ? (
                        <span className="text-[9px] tabular-nums font-bold text-amber-600 dark:text-amber-400 bg-amber-500/15 px-1.5 py-0.2 rounded border border-amber-500/30" title={`Credit Term: ${activeCustomer.creditLimitDays} Days`}>
                          {activeCustomer.creditLimitDays}d Credit
                        </span>
                      ) : null}
                      {activeCustomer.creditLimitAmount ? (
                        <>
                          <span className="text-[9px] tabular-nums font-bold text-blue-600 dark:text-blue-400 bg-blue-500/15 px-1.5 py-0.2 rounded border border-blue-500/30" title={`Credit Limit Amount: MVR ${fmtAmount(activeCustomer.creditLimitAmount)}`}>
                            Limit: MVR {fmtAmount(activeCustomer.creditLimitAmount)}
                          </span>
                          {transactionType === "billing" && creditLimitStatus.hasLimit && (
                            <span
                              className={`text-[9px] tabular-nums font-bold px-1.5 py-0.2 rounded border ${
                                creditLimitStatus.availableCredit <= 0 || creditLimitStatus.exceeded
                                  ? "text-red-600 dark:text-red-400 bg-red-500/15 border-red-500/30"
                                  : "text-emerald-700 dark:text-emerald-400 bg-emerald-500/15 border-emerald-500/30"
                              }`}
                              title={`Already Used Credit: MVR ${fmtAmount(creditLimitStatus.existingUnpaidCredit)} | Available Credit Remaining: MVR ${fmtAmount(creditLimitStatus.availableCredit)}`}
                            >
                              Used: MVR {fmtAmount(creditLimitStatus.existingUnpaidCredit)} | Avail: MVR {fmtAmount(creditLimitStatus.availableCredit)}
                            </span>
                          )}
                        </>
                      ) : null}
                    </div>
                  )}
                </div>
                <div className="flex gap-1.5">
                  <div ref={customerDropdownWrapRef} className="relative flex-1">
                    <input
                      ref={partnerInputRef}
                      value={customerSearch}
                      autoComplete="off"
                      enterKeyHint="search"
                      onChange={e => {
                        const val = e.target.value;
                        setIsAutoDefaultCashCustomer(false);
                        userClearedCustomerRef.current = val.trim() === "";
                        setCustomerSearch(val);
                        setSelectedCustomerId("");
                        setShowCustomerSuggestions(true);
                      }}
                      onFocus={e => {
                        if (isAutoDefaultCashCustomer) {
                          e.currentTarget.select();
                        }
                        if (!suppressPartnerOpenOnFocusRef.current) {
                          setShowCustomerSuggestions(true);
                        }
                      }}
                      onClick={() => setShowCustomerSuggestions(true)}
                      onBlur={e => {
                        const next = e.relatedTarget as Node | null;
                        if (next && !customerDropdownWrapRef.current?.contains(next)) {
                          setShowCustomerSuggestions(false);
                        }
                      }}
                      onKeyDown={handleCustomerSearchKeyDown}
                      placeholder={
                        paymentType === "cash"
                          ? "Write customer name or search..."
                          : "Type customer name or phone to select..."
                      }
                      className="w-full h-8 px-2.5 border border-border focus:border-primary rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/30 shadow-sm"
                    />
                    {showCustomerSuggestions && customerSuggestions.length > 0 && (
                      <div className="absolute left-0 mt-1 w-full max-h-52 overflow-y-auto bg-card border border-border rounded-lg shadow-2xl z-30 font-sans text-xs divide-y divide-border/40">
                        {customerSuggestions.map((c, idx) => (
                          <button
                            key={c.id}
                            type="button"
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => handleSelectCustomer(c)}
                            className={`w-full text-left px-3.5 py-2 hover:bg-secondary/60 flex items-center justify-between ${idx === customerSuggestionIdx ? 'bg-primary/15 font-bold' : ''}`}
                          >
                            <div className="flex flex-col min-w-0 pr-2">
                              <span className="font-bold text-foreground truncate">{c.name}</span>
                              {(c.address || c.phone) && (
                                <span className="text-[10px] text-muted-foreground truncate">
                                  {[c.address, c.phone].filter(Boolean).join(" • ")}
                                </span>
                              )}
                              {(c.creditLimitDays || c.creditLimitAmount) ? (
                                <span className="text-[9px] tabular-nums text-amber-600 dark:text-amber-400 font-medium">
                                  {c.creditLimitDays ? `${c.creditLimitDays} Days Credit` : ""}
                                  {c.creditLimitDays && c.creditLimitAmount ? " • " : ""}
                                  {c.creditLimitAmount ? `Limit: MVR ${fmtAmount(c.creditLimitAmount)}` : ""}
                                </span>
                              ) : null}
                            </div>
                            <span className="tabular-nums text-[9px] text-primary font-bold shrink-0">{c.gstNo ? `GST:${c.gstNo}` : "URP"}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(true)}
                    className="h-8 px-2 bg-secondary border border-border rounded-lg text-xs hover:bg-secondary/80 flex items-center justify-center text-foreground font-bold"
                    title="Register New Customer"
                  >
                    <Plus size={14} />
                  </button>
                </div>
                {activeCustomer && (
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums text-[10px] text-muted-foreground bg-secondary/40 border border-border/60 px-2 py-0.5 rounded max-w-full">
                    <span>Address: <strong className="text-foreground">{activeCustomer.address || "N/A"}</strong></span>
                    <span className="text-border">|</span>
                    <span>Phone: <strong className="text-foreground">{activeCustomer.phone || activeCustomer.viberNumber || "N/A"}</strong></span>
                    <span className="text-border">|</span>
                    <span>GSTIN: <strong className="text-primary font-bold">{activeCustomer.gstNo || "URP"}</strong></span>
                  </div>
                )}
              </div>

              {/* Direct Customer Viber Number (Cash Invoice direct send) */}
              {paymentType === "cash" && (
                <div className="w-full min-[360px]:w-[calc(50%-0.25rem)] sm:w-44 min-w-0">
                  <span className="text-[10px] tabular-nums text-[#7360f2] font-bold mb-0.5 flex items-center gap-1 whitespace-nowrap">
                    <Send size={10} className="shrink-0" /> VIBER NUMBER (DIRECT)
                  </span>
                  <input
                    ref={viberNumberInputRef}
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    value={customerViberNumber}
                    onChange={e => setCustomerViberNumber(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (dateInputRef.current) dateInputRef.current.focus();
                        else productSearchRef.current?.focus();
                      }
                    }}
                    placeholder="e.g. 7771234"
                    title="Enter customer's Viber number to send this Cash Invoice directly via Viber"
                    className="w-full h-8 px-2.5 border border-[#7360f2]/45 focus:border-[#7360f2] rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-[#7360f2]/25 shadow-sm"
                  />
                </div>
              )}

              {/* Billing Date */}
              <div className="w-full min-[360px]:w-[calc(50%-0.25rem)] sm:w-32 min-w-0">
                <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-0.5">BILLING DATE</span>
                <DDMMYYYYDateInput
                  inputRef={dateInputRef}
                  value={date}
                  onChange={setDate}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      setTimeout(() => {
                        if (dueDateInputRef.current && paymentType === "credit") {
                          dueDateInputRef.current.focus();
                        } else if (salesPersonInputRef.current) {
                          salesPersonInputRef.current.focus();
                        } else if (noteInputRef.current) {
                          noteInputRef.current.focus();
                        } else {
                          productSearchRef.current?.focus();
                        }
                      }, 50);
                    }
                  }}
                  className="w-full h-8 px-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                />
              </div>

              {/* Credit Due Date (Conditional for Credit Payment) */}
              {paymentType === "credit" && (
                <div className="w-full min-[360px]:w-[calc(50%-0.375rem)] sm:w-40 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-[10px] tabular-nums text-amber-600 dark:text-amber-400 font-bold">CREDIT DUE DATE</span>
                    {activeCustomer?.creditLimitDays ? (
                      <span className="text-[9px] tabular-nums font-bold text-amber-600 dark:text-amber-400 bg-amber-500/15 px-1 py-0.2 rounded border border-amber-500/30" title={`Auto-calculated as Billing Date + ${activeCustomer.creditLimitDays} days`}>
                        +{activeCustomer.creditLimitDays}d
                      </span>
                    ) : null}
                  </div>
                  <DDMMYYYYDateInput
                    inputRef={dueDateInputRef}
                    value={dueDate}
                    onChange={setDueDate}
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (salesPersonInputRef.current) salesPersonInputRef.current.focus();
                        else if (noteInputRef.current) noteInputRef.current.focus();
                        else productSearchRef.current?.focus();
                      }
                    }}
                    className="w-full px-2.5 py-1.5 border border-amber-500/40 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                  />
                </div>
              )}

              {/* Sales Staff / Agent */}
              <div className="w-full sm:w-52 relative">
                <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-1 whitespace-nowrap truncate">
                  SALES STAFF / AGENT [ALT + X]
                </span>
                <div ref={salesPersonDropdownWrapRef} className="relative">
                  <input
                    ref={salesPersonInputRef}
                    type="text"
                    value={salesPerson}
                    onChange={e => {
                      setSalesPerson(e.target.value);
                      setShowSalesPersonSuggestions(true);
                      setSalesPersonSuggestionIdx(0);
                    }}
                    onFocus={() => setShowSalesPersonSuggestions(true)}
                    onClick={() => setShowSalesPersonSuggestions(true)}
                    onBlur={e => {
                      const next = e.relatedTarget as Node | null;
                      if (next && !salesPersonDropdownWrapRef.current?.contains(next)) {
                        setShowSalesPersonSuggestions(false);
                      }
                    }}
                    onKeyDown={e => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        if (!showSalesPersonSuggestions) {
                          setShowSalesPersonSuggestions(true);
                          setSalesPersonSuggestionIdx(0);
                        } else {
                          setSalesPersonSuggestionIdx(prev => Math.min(filteredSalesPersonsList.length - 1, prev + 1));
                        }
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        if (showSalesPersonSuggestions) {
                          setSalesPersonSuggestionIdx(prev => Math.max(0, prev - 1));
                        }
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        if (showSalesPersonSuggestions && filteredSalesPersonsList.length > 0) {
                          const selected = filteredSalesPersonsList[salesPersonSuggestionIdx] || filteredSalesPersonsList[0];
                          if (selected) setSalesPerson(selected.name);
                          setShowSalesPersonSuggestions(false);
                        }
                        if (noteInputRef.current) noteInputRef.current.focus();
                        else productSearchRef.current?.focus();
                      } else if (e.key === "Escape") {
                        setShowSalesPersonSuggestions(false);
                      }
                    }}
                    placeholder="Search or select staff..."
                    className="w-full h-9 px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/30 shadow-sm"
                  />

                  {/* Dropdown list popup for user selection */}
                  {showSalesPersonSuggestions && filteredSalesPersonsList.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-card border border-border rounded-lg shadow-xl z-30 font-sans text-xs divide-y divide-border/50">
                      {filteredSalesPersonsList.map((u, idx) => {
                        const isHighlighted = idx === salesPersonSuggestionIdx;
                        return (
                          <button
                            key={u.name}
                            type="button"
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => {
                              setSalesPerson(u.name);
                              setShowSalesPersonSuggestions(false);
                              if (noteInputRef.current) noteInputRef.current.focus();
                              else productSearchRef.current?.focus();
                            }}
                            className={`w-full text-left px-3 py-2 flex items-center justify-between transition-colors ${
                              isHighlighted
                                ? 'bg-primary/25 dark:bg-primary/35 font-bold text-primary shadow-inner'
                                : 'hover:bg-secondary/60 text-foreground'
                            }`}
                          >
                            <span className="font-semibold text-foreground truncate">{u.name}</span>
                            <span className="tabular-nums text-[9px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-bold border border-primary/25 shrink-0">
                              {u.role}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
              {/* Payment Mode Selector (CASH & CREDIT ONLY — Credit locked when Cash customer or editing Cash invoice) */}
              <div className="w-full sm:w-48">
                <div className="flex items-center justify-between gap-1 mb-0.5">
                  <span className="block text-[10px] tabular-nums text-muted-foreground font-bold">PAYMENT MODE</span>
                  {cashOnlyLock.locked && (
                    <span
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-primary/15 text-primary border border-primary/30 text-[9px] font-bold uppercase tracking-wide"
                      title={cashOnlyLock.message}
                    >
                      <Lock size={9} aria-hidden="true" /> Cash Only
                    </span>
                  )}
                </div>
                <div className="h-9 grid grid-cols-2 gap-1 bg-background border border-border p-1 rounded-lg items-center">
                  <button
                    type="button"
                    onClick={() => {
                      userClearedCustomerRef.current = false;
                      setPaymentType("cash");
                    }}
                    className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                      paymentType === "cash" 
                        ? "bg-primary text-white border-primary/25 font-bold shadow" 
                        : "bg-card text-muted-foreground border-border hover:bg-secondary"
                    }`}
                  >
                    CASH
                  </button>
                  <button
                    type="button"
                    disabled={cashOnlyLock.locked}
                    aria-disabled={cashOnlyLock.locked}
                    title={cashOnlyLock.locked ? cashOnlyLock.message : "Switch to Credit billing"}
                    onClick={() => {
                      if (cashOnlyLock.locked) {
                        toast.warning(cashOnlyLock.message, { id: "sales-cash-only-lock" });
                        return;
                      }
                      setPaymentType("credit");
                      if (isAutoDefaultCashCustomer && customerSearch.trim().toUpperCase() === "CASH") {
                        setCustomerSearch("");
                        setSelectedCustomerId("");
                        setIsAutoDefaultCashCustomer(false);
                        userClearedCustomerRef.current = false;
                      }
                      const creditDays = Number(activeCustomer?.creditLimitDays) || 0;
                      if (creditDays > 0) {
                        const calculated = addDaysToDate(date, creditDays);
                        setDueDate(calculated);
                        toast.info(`Credit Due Date auto-set to ${formatDDMMYYYY(calculated)} (${creditDays} days credit term)`);
                      }
                    }}
                    className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                      cashOnlyLock.locked
                        ? "bg-secondary/60 text-muted-foreground/50 border-border/60 cursor-not-allowed opacity-60"
                        : paymentType === "credit" 
                        ? "bg-amber-600 text-white border-amber-500 font-bold shadow" 
                        : "bg-card text-muted-foreground border-border hover:bg-secondary"
                    }`}
                  >
                    {cashOnlyLock.locked && <Lock size={10} aria-hidden="true" />}
                    CREDIT
                  </button>
                </div>
              </div>

              {/* Strict Credit Limit Exceeded Blocked Banner */}
              {transactionType === "billing" && paymentType === "credit" && creditLimitStatus.exceeded ? (
                <div className="w-full px-3 py-1.5 bg-red-500/10 border border-red-500/40 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums text-red-700 dark:text-red-400">
                  <span className="font-bold flex items-center gap-1.5">
                    <AlertTriangle size={14} className="shrink-0" />
                    CREDIT LIMIT EXCEEDED (BLOCKED): Limit MVR {fmtAmount(creditLimitStatus.creditLimit)} | Used MVR {fmtAmount(creditLimitStatus.existingUnpaidCredit)} | Available MVR {fmtAmount(creditLimitStatus.availableCredit)} — Bill MVR {fmtAmount(creditLimitStatus.proposedCreditAmount)} cannot be saved on Credit!
                  </span>
                  <button
                    type="button"
                    onClick={() => setCreditLimitPopup(creditLimitStatus)}
                    className="font-bold text-[10px] bg-red-600 hover:bg-red-700 text-white px-2 py-0.5 rounded cursor-pointer shrink-0"
                  >
                    Over by MVR {fmtAmount(creditLimitStatus.exceededBy)}
                  </button>
                </div>
              ) : null}
            </div>

            {/* Lower Row: Hold Stock (Quotation), Pull Quotation + Cancel, Pull Delivery Note, Ledger Note */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border/50 pt-2">
              {transactionType === "quotation" && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setHoldStock((prev) => {
                        const next = !prev;
                        toast.info(
                          next
                            ? "🔒 Hold the Stock ENABLED: Quoted items & quantities will be reserved until billed or cancelled."
                            : "🔓 Hold the Stock DISABLED: Price quotation only (stock will not be locked)."
                        );
                        return next;
                      });
                    }}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold flex items-center gap-2 transition-all cursor-pointer shadow-xs ${
                      holdStock
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/50 hover:bg-amber-500/25"
                        : "bg-secondary/60 text-muted-foreground border-border hover:bg-secondary"
                    }`}
                    title="Reserve quoted product quantities so they cannot be used for other billing unless this quotation is cancelled"
                  >
                    {holdStock ? <Lock size={13} className="text-amber-600 dark:text-amber-400" /> : <Unlock size={13} />}
                    <span>{holdStock ? "HOLD THE STOCK: ON" : "HOLD THE STOCK (OPTIONAL): OFF"}</span>
                  </button>
                  <span className="text-[10px] font-mono text-muted-foreground hidden lg:inline">
                    {holdStock
                      ? "Quoted products & qty will be held from other bills until billed or cancelled in Pull Quotation."
                      : "Quote only — stock will remain available for other bills."}
                  </span>
                </div>
              )}

              {/* Pull Quotation Dropdown + Cancel Quotation Button (Billing & Delivery Note — ONLY when selected customer has pullable quotations) */}
              {showPullQuotation && (
                <div className="w-full sm:flex-1 sm:min-w-[260px] min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="text-[10px] tabular-nums text-primary font-bold flex items-center gap-1 truncate">
                      <SlidersHorizontal size={11} className="shrink-0" /> PULL QUOTATION
                      {billingCustomerFilterName && (
                        <span className="text-[9px] text-muted-foreground font-semibold truncate max-w-[120px]" title={`Showing quotations for ${billingCustomerFilterName}`}>
                          ({billingCustomerFilterName})
                        </span>
                      )}
                      {heldQuotationsCount > 0 && (
                        <span className="ml-1 px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[9px] shrink-0">
                          🔒 {heldQuotationsCount} Held
                        </span>
                      )}
                    </span>
                    {selectedPullQuotationId && (
                      <button
                        type="button"
                        onClick={() => { setSelectedPullQuotationId(""); setCartItems([]); setNote(""); toast.info("Cleared quotation."); }}
                        className="text-[9px] text-muted-foreground hover:text-foreground underline tabular-nums cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 min-w-0">
                    <Select
                      value={selectedPullQuotationId}
                      onChange={e => handlePullQuotation(e.target.value)}
                      className="w-full sm:flex-1 min-w-0 px-2 py-1.5 sm:py-1 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                    >
                      <option value="">-- Select Quotation ({quotationEntries.length}) --</option>
                      {quotationEntries.map(q => {
                        const qRef = q.invoiceNo || `QTN-${q.id.slice(0, 6)}`;
                        const amt = q.grandTotal || (q.subTotal ? q.subTotal * 1.12 : 0);
                        return (
                          <option key={q.id} value={q.id}>
                            #{qRef} | {q.partner} | MVR {fmtAmount(amt)}{q.holdStock ? " [🔒 HOLD]" : ""}
                          </option>
                        );
                      })}
                    </Select>
                    <button
                      type="button"
                      disabled={cancellingQuotation}
                      onClick={() => handleCancelSelectedQuotation()}
                      className={`w-full sm:w-auto justify-center px-2.5 py-1.5 sm:py-1 min-h-[34px] sm:min-h-0 rounded-lg text-[11px] tabular-nums font-bold flex items-center gap-1 transition-colors shrink-0 cursor-pointer border ${
                        selectedPulledQuotation
                          ? "bg-red-600 hover:bg-red-700 text-white border-red-600 shadow-sm"
                          : "bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border-red-500/30"
                      } disabled:opacity-50`}
                      title={
                        selectedPulledQuotation
                          ? "Cancel this quotation and release any held stock back for other billing"
                          : "Select a quotation from the dropdown to cancel it and release held stock"
                      }
                    >
                      <Ban size={12} className="shrink-0" /> Cancel Quotation
                    </button>
                  </div>
                  {selectedPulledQuotation?.holdStock && (
                    <div className="mt-1 text-[9.5px] tabular-nums font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1">
                      <Lock size={10} className="shrink-0" />
                      <span>Stock held by #{getQuotationRefNo(selectedPulledQuotation)} — bill now or click Cancel Quotation to release.</span>
                    </div>
                  )}
                </div>
              )}

              {/* Pull Delivery Note Dropdown (Sales Billing ONLY — ONLY when selected customer has pullable delivery notes) */}
              {showPullDeliveryNote && (
                <div className="w-full sm:w-56 min-w-0">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-[10px] tabular-nums text-blue-600 dark:text-blue-400 font-bold flex items-center gap-1 truncate">
                      <Truck size={11} className="shrink-0" /> PULL DELIVERY NOTE
                      {billingCustomerFilterName && (
                        <span className="text-[9px] text-muted-foreground font-semibold truncate max-w-[95px]" title={`Showing delivery notes for ${billingCustomerFilterName}`}>
                          ({billingCustomerFilterName})
                        </span>
                      )}
                    </span>
                    {selectedPullDeliveryNoteId && (
                      <button
                        type="button"
                        onClick={() => { setSelectedPullDeliveryNoteId(""); setSelectedPullDeliveryNoteNo(""); setCartItems([]); setNote(""); toast.info("Cleared delivery note."); }}
                        className="text-[9px] text-muted-foreground hover:text-foreground underline tabular-nums"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <Select
                    value={selectedPullDeliveryNoteId}
                    onChange={e => handlePullDeliveryNote(e.target.value)}
                    className="w-full px-2 py-1 border border-blue-500/30 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                  >
                    <option value="">-- Select Delivery Note ({deliveryNoteEntries.length}) --</option>
                    {deliveryNoteEntries.map(d => {
                      const dRef = d.invoiceNo || `DN-${d.id.slice(0, 6)}`;
                      const dnCount = d.items && d.items.length > 0 ? d.items.length : (d.quantity ? 1 : 0);
                      return (
                        <option key={d.id} value={d.id}>
                          #{dRef} | {d.partner} | {dnCount} {dnCount === 1 ? "item" : "items"}
                        </option>
                      );
                    })}
                  </Select>
                </div>
              )}

              {(transactionType === "billing" || transactionType === "quotation") && (
                /* Order Slip Text Paste & Photo Scanner Buttons (Invoice & Quotation Pattern) */
                <div>
                  <span className="block text-[10px] tabular-nums text-primary font-bold mb-0.5 flex items-center gap-1">
                    <SlidersHorizontal size={11} /> ORDER SLIP ({transactionType === "quotation" ? "QUOTATION" : "INVOICE"})
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setOrderSlipInitialTab("text");
                        setIsOrderSlipScannerOpen(true);
                      }}
                      className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-lg shadow transition-all flex items-center gap-1.5 cursor-pointer"
                      title="Paste Order Slip text in Tax Invoice / Sales Quotation format"
                    >
                      <AlignLeft size={14} /> PASTE ORDER TEXT
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOrderSlipInitialTab("image");
                        setIsOrderSlipScannerOpen(true);
                      }}
                      className="px-3 py-1 bg-primary hover:bg-primary/90 text-white font-bold text-xs rounded-lg shadow transition-all flex items-center gap-1.5 cursor-pointer"
                      title="Scan order screenshot or slip photo [Alt + S]"
                    >
                      <SlidersHorizontal size={14} className="animate-pulse" /> SCAN ORDER SLIP <span className="text-[9px] tabular-nums bg-[#0d1410]/20 px-1 py-0.5 rounded text-white">[ALT + S]</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Invoice-level Sales Price Tier Dropdown (Sales ONLY: applies % markup onto Standard Buy Cost for all items in invoice) */}
              {supportsSalesPriceTier && (
                <div className="w-full sm:w-56 min-w-0">
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span className="text-[10px] tabular-nums text-indigo-700 dark:text-indigo-300 font-bold truncate">
                      PRICE TIER (INVOICE)
                    </span>
                    {activePriceTier !== "none" && (
                      <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/35 tabular-nums shrink-0">
                        +{activePriceTierOption.markupPercent}% ON COST
                      </span>
                    )}
                  </div>
                  <Select
                    aria-label="Invoice Price Tier"
                    value={activePriceTier}
                    onChange={(e) => handleChangeSalesPriceTier(e.target.value)}
                    className={`w-full h-8 px-2.5 rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-2 transition-colors ${
                      activePriceTier !== "none"
                        ? "border-2 border-indigo-500/60 focus:ring-indigo-500/30 text-indigo-800 dark:text-indigo-200"
                        : "border border-border focus:ring-primary/30"
                    }`}
                  >
                    {SALES_PRICE_TIER_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              {/* Sales Reference / Remarks Input */}
              <div className="w-full sm:flex-1 sm:min-w-[200px] min-w-0">
                <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-0.5">SALES REFERENCE / REMARKS</span>
                <input
                  ref={noteInputRef}
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="Sales reference #, LPO, vessel or remarks..."
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      productSearchRef.current?.focus();
                    }
                  }}
                  className="w-full h-8 px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                />
              </div>

            </div>
          </div>
          )}

          {/* 2. HORIZONTAL POS SCANNER RIBBON (Responsive Grid on Mobile/Tablet, Full-Width High-Speed Entry Row on XL Desktop) */}
          <form
            onSubmit={handleAddItem}
            noValidate
            data-no-entry-ready
            className="bg-secondary/30 border border-border p-1.5 rounded-lg grid grid-cols-2 sm:grid-cols-4 xl:flex xl:flex-nowrap items-end gap-1.5 shadow-sm flex-shrink-0 relative z-30"
          >
            
            {/* Barcode & Product Search */}
            <div className="col-span-2 sm:col-span-4 xl:flex-[2] xl:min-w-[260px] min-w-0">
              <div className="flex items-center justify-between mb-1 gap-1.5 overflow-hidden">
                <span className="text-[11px] tabular-nums font-bold text-foreground flex items-center gap-1 whitespace-nowrap shrink-0">
                  <Activity size={13} className="text-primary shrink-0" /> SEARCH ITEM [CTRL+K]
                </span>
                {activeProduct && (
                  <div className="flex items-center gap-1 overflow-hidden whitespace-nowrap truncate text-[10px] tabular-nums">
                    {activeProduct.category && (
                      <span className="font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20 shrink-0">
                        {activeProduct.category}
                      </span>
                    )}
                    <span className="text-primary font-bold truncate">
                      STOCK: {formatPackedStock(availableStock, packingType, activeProduct.unit).toUpperCase()}
                    </span>
                    {activeProductHeldQty > 0 && (
                      <span
                        className="font-bold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-1.5 py-0.5 rounded border border-amber-500/30 shrink-0"
                        title={`Held by ${
                          activeProductHoldingQuotations.some((h) => h.sourceType === "sales_bill") &&
                          activeProductHoldingQuotations.some((h) => h.sourceType !== "sales_bill")
                            ? "pending Sales Bill(s) (6h) / Quotation(s)"
                            : activeProductHoldingQuotations.some((h) => h.sourceType === "sales_bill")
                            ? "pending Sales Bill(s) awaiting Delivery Note (6h hold)"
                            : "quotation(s)"
                        }: ${Array.from(new Set(activeProductHoldingQuotations.map((h) => h.refNo))).join(", ")}`}
                      >
                        🔒 HELD: {activeProductHeldQty} {activeProduct.unit || "kg"}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div ref={productDropdownWrapRef} className="relative">
                <input
                  ref={productSearchRef}
                  value={productSearch}
                  autoComplete="off"
                  enterKeyHint="search"
                  onChange={e => handleProductSearchChange(e.target.value)}
                  onFocus={e => {
                    e.target.select();
                  }}
                  onBlur={e => {
                    const next = e.relatedTarget as Node | null;
                    if (next && !productDropdownWrapRef.current?.contains(next)) {
                      setShowSuggestions(false);
                    }
                  }}
                  onKeyDown={handleProductSearchKeyDown}
                  placeholder="Scan barcode or type item name..."
                  className={`w-full pl-3 ${productSearch ? "pr-8" : "pr-3"} py-1.5 min-h-[34px] border-2 border-primary/40 focus:border-primary rounded-lg bg-input-background text-foreground text-sm font-bold focus:outline-none focus:ring-2 focus:ring-primary/30 shadow-inner`}
                />
                {productSearch && (
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => {
                      setProductId("");
                      setProductSearch("");
                      setShowSuggestions(false);
                      productSearchRef.current?.focus();
                    }}
                    aria-label="Clear item search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer"
                  >
                    <X size={15} />
                  </button>
                )}
                {showSuggestions && productSearch.trim().length > 0 && suggestions.length > 0 && (
                  <div className="absolute left-0 mt-1.5 w-full sm:min-w-[480px] md:min-w-[560px] max-w-[calc(100vw-2rem)] max-h-[55dvh] sm:max-h-[420px] overflow-y-auto overscroll-contain bg-card border-2 border-primary/35 rounded-lg shadow-2xl z-50 font-sans text-sm divide-y divide-border/50">
                    {suggestions.slice(0, 60).map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        data-active={idx === suggestionIdx}
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => handleSelectSuggestion(item)}
                        className={`w-full text-left px-4 py-3 sm:py-2.5 hover:bg-secondary/60 active:bg-primary/15 flex items-center justify-between gap-3 transition-colors ${idx === suggestionIdx ? 'bg-primary/15 font-bold' : ''}`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="font-bold text-foreground text-sm truncate">{item.displayName}</span>
                          <span className="text-[11px] tabular-nums font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20 flex-shrink-0">
                            GST {item.product.gstPercent ?? 0}%
                          </span>
                        </div>
                        {(() => {
                          const totalSt = item.product?.stock ?? 0;
                          const heldSt = heldStockSummary.getHeldQty(item.product.id);
                          const freeSt = Math.max(0, totalSt - heldSt);
                          return (
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              <span className="tabular-nums text-xs text-primary font-bold bg-primary/10 px-2 py-0.5 rounded border border-primary/25">
                                {formatPackedStock(freeSt, item.packingType, item.product?.unit)}
                              </span>
                              {heldSt > 0 && (
                                <span className="tabular-nums text-[11px] text-amber-700 dark:text-amber-300 font-bold bg-amber-500/15 px-2 py-0.5 rounded border border-amber-500/30">
                                  🔒 {heldSt} held
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Warehouse Godown & Expiry Batch Classification */}
            <div className="col-span-2 sm:col-span-4 xl:w-48 2xl:w-56 xl:shrink-0 min-w-0 relative">
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-[10px] tabular-nums text-muted-foreground font-bold">
                  GODOWN & BATCH EXPIRY
                </span>
                {itemExpiryDate && (
                  <span className="text-[9px] tabular-nums text-primary font-bold bg-primary/10 px-1 rounded border border-primary/25">
                    {formatDDMMYYYY(itemExpiryDate)}
                  </span>
                )}
              </div>
              <div ref={godownDropdownWrapRef} className="relative">
                <input
                  ref={godownInputRef}
                  type="text"
                  autoComplete="off"
                  enterKeyHint="next"
                  value={showGodownSuggestions && godownSearch !== "" ? godownSearch : (godown ? `Godown ${godown}${itemExpiryDate ? ` [Exp: ${formatDDMMYYYY(itemExpiryDate)}]` : ''}` : "")}
                  onChange={e => {
                    setGodownSearch(e.target.value);
                    setShowGodownSuggestions(true);
                    setGodownSuggestionIdx(0);
                  }}
                  onFocus={e => {
                    if (!isCoarseTouchPointer()) {
                      setShowGodownSuggestions(true);
                    }
                    setGodownSearch("");
                    e.currentTarget.select();
                  }}
                  onClick={() => setShowGodownSuggestions(true)}
                  onBlur={e => {
                    const next = e.relatedTarget as Node | null;
                    if (next && !godownDropdownWrapRef.current?.contains(next)) {
                      setShowGodownSuggestions(false);
                      setGodownSearch("");
                    }
                  }}
                  onKeyDown={handleGodownKeyDown}
                  placeholder="Type to search Godown..."
                  className="w-full h-[34px] px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-primary/30 shadow-sm"
                />

                {showGodownSuggestions && (
                  <div className="absolute left-0 right-0 sm:right-auto mt-1 w-full sm:min-w-[300px] max-w-[calc(100vw-2rem)] max-h-64 overflow-y-auto overscroll-contain bg-card border border-border rounded-lg shadow-2xl z-30 font-sans text-xs divide-y divide-border/40">
                    <div className="px-3 py-1.5 bg-secondary/50 text-[10px] tabular-nums font-bold text-muted-foreground flex justify-between items-center">
                      <span>Godown & Expiry (Earliest First)</span>
                      <span>Stock Qty</span>
                    </div>
                    {filteredGodownBatches.length === 0 ? (
                      <div className="p-3 text-center text-muted-foreground tabular-nums text-[11px]">
                        No matching stock available in Godown Hub
                      </div>
                    ) : (
                      filteredGodownBatches.map((b, idx) => {
                        const isActive = idx === godownSuggestionIdx;
                        const isEarliest = idx === 0;
                        return (
                          <button
                            key={`${b.godown}_${b.expiryDate}_${idx}`}
                            type="button"
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => {
                              setGodown(b.godown);
                              if (b.rawExpiryDate) setItemExpiryDate(b.rawExpiryDate);
                              else if (b.expiryDate) setItemExpiryDate(b.expiryDate);
                              setGodownSearch("");
                              setShowGodownSuggestions(false);
                              quantityInputRef.current?.focus();
                            }}
                            className={`w-full text-left px-3 py-2.5 sm:py-2 hover:bg-secondary/60 active:bg-primary/15 flex items-center justify-between gap-2 transition-colors ${
                              isActive ? 'bg-primary/15 font-bold text-primary' : ''
                            }`}
                            data-active={isActive}
                          >
                            <div className="flex flex-col">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-foreground">Godown {b.godown}</span>
                                {isEarliest && (
                                  <span className="text-[9px] tabular-nums font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 px-1 py-0.2 rounded border border-amber-500/30">
                                    Earliest
                                  </span>
                                )}
                              </div>
                              {b.expiryDate && (
                                <span className="text-[10px] tabular-nums text-primary font-semibold flex items-center gap-1 mt-0.5">
                                  Exp: {b.expiryDate} {b.daysRemaining !== undefined ? (b.daysRemaining <= 0 ? 'Expired' : `(${b.daysRemaining}d left)`) : ''}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-col items-end gap-0.5">
                              <span className="tabular-nums text-foreground text-[11px] bg-secondary/80 px-2 py-0.5 rounded border border-border font-bold">
                                {b.availableQty} {activeProduct?.unit || "kg"}
                              </span>
                              {(b.heldQty || 0) > 0 && (
                                <span className="text-[9px] tabular-nums font-bold text-amber-700 dark:text-amber-300">
                                  🔒 {b.heldQty} held
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Quantity */}
            <div className="w-full xl:w-20 xl:shrink-0 min-w-0">
              <span className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">QTY</span>
              <input
                ref={quantityInputRef}
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                enterKeyHint={transactionType === "delivery_note" || transactionType === "stock_transfer" ? "done" : "next"}
                value={quantity}
                onChange={e => setQuantity(e.target.value)}
                onFocus={selectInputValueOnFocus}
                onKeyDown={e => {
                  if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    e.preventDefault();
                    if (transactionType === "delivery_note" || transactionType === "stock_transfer") {
                      handleAddItem();
                    } else {
                      rateInputRef.current?.focus();
                      rateInputRef.current?.select();
                    }
                  }
                }}
                placeholder="Qty..."
                className="w-full px-2 py-1.5 h-[34px] border border-border focus:border-primary rounded-lg bg-input-background text-foreground text-sm font-mono font-bold"
              />
            </div>
            {/* Unit Rate, Optional Price & Total Rate (hidden on Delivery Note & Stock Transfer — quantity/expiry only) */}
            {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (
              <>
                <div className="w-full xl:w-24 xl:shrink-0 min-w-0">
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span className="text-[10px] tabular-nums text-primary uppercase font-bold truncate">RATE</span>
                    {activePriceTier !== "none" && (
                      <span
                        className="text-[8.5px] tabular-nums font-bold px-1 rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 shrink-0"
                        title={`${activePriceTierOption.label} added onto Standard Buy Cost`}
                      >
                        +{activePriceTierOption.markupPercent}%
                      </span>
                    )}
                  </div>
                  <input
                    ref={rateInputRef}
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    enterKeyHint="next"
                    value={rate}
                    onChange={e => setRate(e.target.value)}
                    onFocus={selectInputValueOnFocus}
                    onKeyDown={e => {
                      if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey) {
                        e.preventDefault();
                        customPriceInputRef.current?.focus();
                        customPriceInputRef.current?.select();
                      }
                    }}
                    placeholder="Rate..."
                    className="w-full px-2 py-1.5 h-[34px] border border-border focus:border-primary rounded-lg bg-input-background text-foreground text-sm font-mono font-bold"
                  />
                </div>

                {/* Optional Price Input (divides entered value by 1.08 in-place; if blank, fixed Rate is used) */}
                <div className="w-full xl:w-28 xl:shrink-0 min-w-0">
                  <div className="flex items-center justify-between mb-0.5 gap-1">
                    <span className="text-[10px] tabular-nums text-amber-600 dark:text-amber-400 uppercase font-bold truncate">
                      PRICE
                    </span>
                    <span className={`text-[9px] tabular-nums font-bold px-1 rounded shrink-0 ${
                      isCustomPriceConverted && customPrice.trim()
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                        : "text-muted-foreground"
                    }`}>
                      {isCustomPriceConverted && customPrice.trim() ? "÷1.08 ✓" : "÷1.08"}
                    </span>
                  </div>
                  <input
                    ref={customPriceInputRef}
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    enterKeyHint="done"
                    value={customPrice}
                    onChange={e => {
                      const val = e.target.value;
                      setCustomPrice(val);
                      setIsCustomPriceConverted(false);
                      isCustomPriceConvertedRef.current = false;
                      latestCustomPriceRef.current = { value: val, converted: false };
                    }}
                    onBlur={() => {
                      const curVal = latestCustomPriceRef.current.value;
                      if (curVal.trim() && !latestCustomPriceRef.current.converted) {
                        const divided = divideSalesPriceBy108(curVal);
                        if (divided !== null) {
                          const formatted = formatDividedSalesPrice(divided);
                          latestCustomPriceRef.current = { value: formatted, converted: true };
                          setCustomPrice(formatted);
                          setIsCustomPriceConverted(true);
                          isCustomPriceConvertedRef.current = true;
                        }
                      }
                    }}
                    onKeyDown={e => {
                      if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey) {
                        e.preventDefault();
                        const curVal = latestCustomPriceRef.current.value;
                        if (curVal.trim() && !latestCustomPriceRef.current.converted) {
                          const divided = divideSalesPriceBy108(curVal);
                          if (divided !== null) {
                            const formatted = formatDividedSalesPrice(divided);
                            latestCustomPriceRef.current = { value: formatted, converted: true };
                            setCustomPrice(formatted);
                            setIsCustomPriceConverted(true);
                            isCustomPriceConvertedRef.current = true;
                            return;
                          }
                        }
                        handleAddItem();
                      }
                    }}
                    placeholder="Optional..."
                    title="Optional: enter price and press Enter/Tab to divide by 1.08 in-place. Leave blank to use fixed Rate."
                    onFocus={selectInputValueOnFocus}
                    className="w-full px-2 py-1.5 h-[34px] border border-amber-500/40 focus:border-amber-500 rounded-lg bg-input-background text-foreground text-sm font-mono font-bold"
                  />
                </div>

                {/* Total Rate (editable — typing Total automatically back-calculates Rate) */}
                {(() => {
                  const linePreview = resolveSalesLineBilling({
                    quantity,
                    fixedRate: rate,
                    priceInput: customPrice,
                    isPriceConverted: isCustomPriceConverted,
                    gstPercent,
                  });
                  return (
                    <div className="w-full xl:w-24 2xl:w-28 xl:shrink-0 min-w-0">
                      <span className="block text-[10px] tabular-nums text-primary uppercase font-bold mb-0.5 truncate">TOTAL</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label="Line Total Amount"
                        value={formatTopLineTotalDisplay(editingTopTotalRaw, linePreview.subTotal)}
                        onFocus={(e) => {
                          setEditingTopTotalRaw(linePreview.subTotal > 0 ? String(Number(linePreview.subTotal.toFixed(2))) : "");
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
                              setCustomPrice("");
                              setIsCustomPriceConverted(false);
                              isCustomPriceConvertedRef.current = false;
                              latestCustomPriceRef.current = { value: "", converted: false };
                            }
                          }
                        }}
                        onBlur={() => {
                          if (editingTopTotalRaw !== null) handleCommitTopLineTotal(editingTopTotalRaw);
                        }}
                        onKeyDown={(e) => {
                          if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey) {
                            e.preventDefault();
                            if (editingTopTotalRaw !== null) handleCommitTopLineTotal(editingTopTotalRaw);
                            handleAddItem();
                          } else if (e.key === "Escape") {
                            setEditingTopTotalRaw(null);
                          }
                        }}
                        placeholder="0.00"
                        className="w-full px-2 py-1.5 h-[34px] border border-primary/35 focus:border-primary rounded-lg bg-primary/10 focus:bg-input-background text-primary text-sm font-mono font-extrabold text-right shadow-inner focus:outline-none focus:ring-2 focus:ring-primary/25"
                        title="Editable Total Amount — type a total to automatically update Unit Rate"
                      />
                    </div>
                  );
                })()}
              </>
            )}

            {/* Explicit Add/Update-to-Cart Button (essential for mobile touch keyboards & double-click line edits) */}
            <div className="col-span-2 sm:col-span-4 xl:w-auto flex items-center gap-1.5 xl:shrink-0">
              <button
                type="submit"
                data-sales-add-item
                className={`flex-1 xl:flex-initial px-3 py-1.5 min-h-[40px] xl:min-h-[34px] text-white rounded-lg text-xs tabular-nums font-bold shadow-sm flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  editingCartIdx !== null
                    ? "bg-amber-600 hover:bg-amber-700"
                    : "bg-primary hover:bg-primary/90"
                }`}
              >
                {editingCartIdx !== null ? (
                  <>
                    <Edit size={14} className="shrink-0" />
                    <span>UPDATE #{editingCartIdx + 1}</span>
                  </>
                ) : (
                  <>
                    <Plus size={15} className="shrink-0" />
                    <span className="xl:hidden">ADD TO CART</span>
                    <span className="hidden xl:inline">ADD</span>
                  </>
                )}
              </button>
              {editingCartIdx !== null && (
                <button
                  type="button"
                  onClick={handleCancelEditCartRow}
                  className="px-2.5 py-1.5 min-h-[40px] xl:min-h-[34px] bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap"
                  title="Cancel editing row"
                >
                  Cancel
                </button>
              )}
            </div>

          </form>

          {/* 3. CENTERPIECE: Widescreen Live Invoice Sheet Terminal (compact 1-screen fit with 5+ product rows clearly visible across all Sales screens) */}
          <div data-sales-cart-panel className="border border-border rounded-lg bg-card flex flex-col min-h-[205px] shadow-sm">
            <div className="px-3 py-1 bg-secondary/40 border-b border-border flex items-center justify-between gap-2 flex-shrink-0 rounded-t-lg">
              <div className="flex items-center gap-2 min-w-0">
                <ShoppingCart size={16} className="text-primary shrink-0" />
                <span className="text-xs tabular-nums font-bold text-foreground truncate">
                  WIDESCREEN INVOICE DISPATCH TERMINAL ({cartItems.length} ITEMS ADDED)
                </span>
                {cartItems.length > 0 && (
                  <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded bg-secondary text-[10px] font-medium text-muted-foreground border border-border/60 shrink-0">
                    Double-click any row to edit
                  </span>
                )}
              </div>
              {cartItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => { setCartItems([]); setEditingCartIdx(null); toast.info("Cleared all invoice items."); }}
                  className="text-[10px] tabular-nums text-red-500 hover:text-red-700 underline font-bold shrink-0 cursor-pointer"
                >
                  Clear Sheet
                </button>
              )}
            </div>

            {/* Mobile-friendly Cart Cards (zero horizontal scrolling on phones) */}
            <div className="md:hidden divide-y divide-border/60">
              {cartItems.length === 0 ? (
                <div className="py-10 px-4 text-center text-muted-foreground text-xs tabular-nums">
                  <div className="flex flex-col items-center gap-2">
                    <ShoppingCart size={28} className="opacity-30 text-primary" />
                    <span className="font-bold text-foreground text-sm">Cart Ready</span>
                    <span className="text-[11px] text-muted-foreground">Select a product above, enter quantity, and tap <strong>+ ADD TO CART</strong>.</span>
                  </div>
                </div>
              ) : (
                cartItems.map((item, idx) => {
                  const prod = products.find(p => p && p.id === item.productId);
                  const isEditingThisRow = editingCartIdx === idx;
                  return (
                    <div
                      key={idx}
                      onDoubleClick={(e) => {
                        if ((e.target as HTMLElement)?.closest("button")) return;
                        handleEditCartRow(idx);
                      }}
                      title="Double-click row to edit"
                      className={`p-3 space-y-2.5 transition-colors ${isEditingThisRow ? "bg-amber-500/10 ring-1 ring-inset ring-amber-500/40" : "bg-card"}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-mono font-bold text-muted-foreground bg-secondary px-1.5 py-0.5 rounded">#{idx + 1}</span>
                            <span className="font-bold text-foreground text-xs truncate">{prod?.name || (item as any).productName || "Product Item"}</span>
                            {isEditingThisRow && (
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40 shrink-0">
                                Editing
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] text-muted-foreground font-semibold">
                            <span>{item.packingType || "Standard"}</span>
                            <span>•</span>
                            <span>Godown {item.godown}</span>
                            {item.expiryDate && (
                              <>
                                <span>•</span>
                                <span className="text-primary">Exp {formatDDMMYYYY(item.expiryDate)}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditCartRow(idx)}
                            className="text-amber-600 hover:text-amber-700 p-2 -m-1 hover:bg-amber-500/10 rounded-lg"
                            title="Edit Line Item (or double-click row)"
                            aria-label="Edit Line Item"
                          >
                            <Edit size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(idx)}
                            className="text-red-500 hover:text-red-700 p-2 -m-1 hover:bg-red-500/10 rounded-lg"
                            title="Delete Line Item"
                            aria-label="Delete Line Item"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>

                      <div className={`grid gap-2 items-end ${transactionType === "delivery_note" || transactionType === "stock_transfer" ? "grid-cols-2" : "grid-cols-3"}`}>
                        <div>
                          <span className="block text-[9px] uppercase font-bold text-muted-foreground mb-0.5">Qty ({item.unit || "units"})</span>
                          <input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min="0.01"
                            value={item.quantity}
                            onFocus={selectInputValueOnFocus}
                            onChange={e => handleUpdateCartItem(idx, { quantity: Math.max(0.01, parseFloat(e.target.value) || 0) })}
                            className="w-full px-2 py-1.5 text-right tabular-nums font-bold bg-secondary/40 border border-border focus:bg-background rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                          />
                        </div>
                        {transactionType === "delivery_note" || transactionType === "stock_transfer" ? (
                          <div>
                            <span className="block text-[9px] uppercase font-bold text-muted-foreground mb-0.5">Expiry Date</span>
                            <DDMMYYYYDateInput
                              allowClear
                              value={item.expiryDate || ""}
                              onChange={val => handleUpdateCartItem(idx, { expiryDate: val })}
                              className="w-full px-2 py-1.5 text-center tabular-nums text-xs border border-border rounded-md bg-secondary/40"
                            />
                          </div>
                        ) : (
                          <>
                            <div>
                              <span className="block text-[9px] uppercase font-bold text-muted-foreground mb-0.5">Rate (MVR)</span>
                              <input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min="0"
                                value={item.pricePerUnit}
                                onFocus={selectInputValueOnFocus}
                                onChange={e => handleUpdateCartItem(idx, { pricePerUnit: Math.max(0, parseFloat(e.target.value) || 0) })}
                                className="w-full px-2 py-1.5 text-right tabular-nums font-bold bg-secondary/40 border border-border focus:bg-background rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                              />
                            </div>
                            <div className="text-right">
                              <span className="block text-[9px] uppercase font-bold text-muted-foreground mb-0.5">
                                Total ({item.gstPercent ?? prod?.gstPercent ?? 0}% GST)
                              </span>
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Edit total for ${prod?.name || (item as any).productName || `line ${idx + 1}`}`}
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
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    handleUpdateCartItemTotal(idx, editingLineTotal?.idx === idx ? editingLineTotal.raw : String(item.grandTotal || 0));
                                    (e.currentTarget as HTMLInputElement).blur();
                                  } else if (e.key === "Escape") {
                                    setEditingLineTotal(null);
                                  }
                                }}
                                className="w-full px-2 py-1.5 text-right font-mono font-extrabold text-primary bg-primary/5 border border-primary/30 focus:bg-background focus:border-primary rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                                title="Edit line total amount (automatically recalculates Rate)"
                              />
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="hidden md:block overflow-auto lg:max-h-[calc(100dvh-23.5rem)] overscroll-x-contain">
              <table className="w-full text-left text-xs font-sans border-collapse">
                <thead className="bg-secondary/95 sticky top-0 z-10 text-muted-foreground tabular-nums text-[10px] uppercase border-b border-border">
                  <tr>
                    <th className="px-2 py-1.5 font-bold text-center whitespace-nowrap w-10">#</th>
                    <th className="px-2 py-1.5 font-bold min-w-[180px]">PRODUCT DESCRIPTION</th>
                    <th className="px-2 py-1.5 text-center font-bold whitespace-nowrap">PACKING</th>
                    <th className="px-2 py-1.5 text-center font-bold whitespace-nowrap">GODOWN</th>
                    <th className="px-2 py-1.5 text-right font-bold whitespace-nowrap">QTY</th>
                    {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (
                      <th className="px-2 py-1.5 text-right font-bold whitespace-nowrap">RATE (MVR)</th>
                    )}
                    {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (
                      <th className="px-2 py-1.5 text-center font-bold whitespace-nowrap">GST %</th>
                    )}
                    <th className="px-2 py-1.5 text-center font-bold whitespace-nowrap">EXPIRY</th>
                    {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (
                      <th className="px-2 py-1.5 text-right font-bold whitespace-nowrap">TOTAL (MVR)</th>
                    )}
                    <th className="px-2 py-1.5 text-center font-bold whitespace-nowrap w-16">ACTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 font-mono">
                  {cartItems.length === 0 ? (
                    <tr>
                      <td colSpan={transactionType === "delivery_note" || transactionType === "stock_transfer" ? 7 : 10} className="py-8 text-center text-muted-foreground text-xs tabular-nums">
                        <div className="flex flex-col items-center gap-2">
                          <ShoppingCart size={32} className="opacity-30 text-primary" />
                          <span className="font-bold text-foreground text-sm">Widescreen Invoice Sheet Ready</span>
                          <span className="text-[11px] text-muted-foreground">Scan barcode or select product in top scanner ribbon and press Enter or click + ADD to dispatch.</span>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    cartItems.map((item, idx) => {
                      const prod = products.find(p => p && p.id === item.productId);
                      const packMult = getPackingMultiplier(item.packingType, prod?.unit);
                      const isEditingThisRow = editingCartIdx === idx;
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
                              : "hover:bg-secondary/30"
                          }`}
                        >
                          <td className="px-2 py-1 font-bold text-muted-foreground text-center">
                            {idx + 1}
                            {isEditingThisRow && (
                              <span className="block text-[8px] font-sans uppercase text-amber-600 dark:text-amber-400 font-extrabold">EDIT</span>
                            )}
                          </td>
                          <td className="px-2 py-1 font-bold text-foreground min-w-[190px] text-xs">{prod?.name || (item as any).productName || "Product Item"}</td>
                          <td className="px-2 py-1 text-center text-muted-foreground font-semibold whitespace-nowrap">{item.packingType || "Standard"}</td>
                          <td className="px-2 py-1 text-center whitespace-nowrap">
                            <Select
                              value={item.godown}
                              onChange={e => handleUpdateCartItem(idx, { godown: e.target.value as Godown })}
                              className="tabular-nums font-bold text-xs bg-secondary/50 border border-border/80 rounded px-1.5 py-0.5 cursor-pointer text-foreground"
                            >
                              {Array.from(new Set([item.godown, ...companyGodownsList].filter(Boolean))).map(g => (
                                <option key={g} value={g}>Godown {g}</option>
                              ))}
                            </Select>
                          </td>
                          <td className="px-2 py-1 text-right font-mono font-bold text-foreground whitespace-nowrap">
                            <div className="flex flex-col items-end">
                              <div className="flex items-center justify-end gap-1">
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  step="any"
                                  min="0.01"
                                  value={item.quantity}
                                  onFocus={selectInputValueOnFocus}
                                  onChange={e => handleUpdateCartItem(idx, { quantity: Math.max(0.01, parseFloat(e.target.value) || 0) })}
                                  className="w-16 px-1.5 py-0.5 text-right tabular-nums font-bold bg-secondary/40 border border-border focus:bg-background rounded text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                                />
                                <span className="text-[10px] text-muted-foreground tabular-nums">{item.unit || "units"}</span>
                              </div>
                              {Math.abs(packMult - 1) > 1e-6 && (
                                <span className="text-[9px] tabular-nums text-primary font-bold">
                                  (= {formatStockQty(item.quantity * packMult, 3)} {prod?.unit || "kg"})
                                </span>
                              )}
                            </div>
                          </td>
                          {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (
                            <td className="px-2 py-1 text-right font-mono whitespace-nowrap">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={item.pricePerUnit}
                                onFocus={selectInputValueOnFocus}
                                onChange={e => handleUpdateCartItem(idx, { pricePerUnit: Math.max(0, parseFloat(e.target.value) || 0) })}
                                className="w-[4.5rem] px-1.5 py-0.5 text-right tabular-nums font-bold bg-secondary/40 border border-border focus:bg-background rounded text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                              />
                            </td>
                          )}
                          {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (
                            <td className="px-2 py-1 text-center font-mono whitespace-nowrap">
                              <Select
                                value={item.gstPercent !== undefined && item.gstPercent !== null ? item.gstPercent : (prod?.gstPercent ?? 0)}
                                onChange={e => handleUpdateCartItem(idx, { gstPercent: Number(e.target.value) })}
                                className="bg-secondary/40 tabular-nums text-xs font-bold text-foreground border border-border rounded px-1 py-0.5 focus:outline-none focus:ring-1 focus:ring-ring cursor-pointer"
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
                          <td className="px-2 py-1 text-center font-mono whitespace-nowrap">
                            <DDMMYYYYDateInput
                              allowClear
                              wrapperClassName="w-28"
                              value={item.expiryDate || ""}
                              onChange={val => handleUpdateCartItem(idx, { expiryDate: val })}
                              className="w-full px-1.5 py-0.5 text-center tabular-nums text-xs border border-border rounded bg-secondary/40"
                            />
                          </td>
                          {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (
                            <td className="px-2 py-1 text-right font-bold text-primary text-xs whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1">
                                <span className="text-[10px] text-primary/70 font-semibold">MVR</span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  data-sales-cart-total={idx}
                                  aria-label={`Edit total for ${prod?.name || (item as any).productName || `line ${idx + 1}`}`}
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
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      handleUpdateCartItemTotal(idx, editingLineTotal?.idx === idx ? editingLineTotal.raw : String(item.grandTotal || 0));
                                      (e.currentTarget as HTMLInputElement).blur();
                                    } else if (e.key === "Escape") {
                                      setEditingLineTotal(null);
                                    }
                                  }}
                                  className="w-24 px-1.5 py-0.5 text-right tabular-nums font-extrabold text-primary bg-primary/5 border border-primary/25 hover:border-primary/50 focus:bg-background focus:border-primary rounded text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                                  title="Click to edit line Total Amount (auto-adjusts Unit Rate)"
                                />
                              </div>
                            </td>
                          )}
                          <td className="px-2 py-1 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => handleEditCartRow(idx)}
                                className="text-amber-600 hover:text-amber-700 p-1 hover:bg-amber-500/10 rounded transition-all cursor-pointer"
                                title="Edit Line Item (or double-click row)"
                              >
                                <Edit size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(idx)}
                                className="text-red-500 hover:text-red-700 p-1 hover:bg-red-500/10 rounded transition-all cursor-pointer"
                                title="Delete Line Item"
                              >
                                <Trash2 size={15} />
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

          {/* 3.5 + 4. Payment panel and totals dock: natural document flow below the cart so cart rows are never overlapped */}
          <div className="flex-shrink-0 flex flex-col gap-1.5 bg-card">
          {/* 3.5 MULTIPLE PAYMENT METHODS (ONLY IN SALES BILLING - CASH) */}
          {isCashSalesBilling && (
            <div className="flex-shrink-0">
            <CashBillingPaymentPanel
              grandTotal={invoiceTotals.grandTotal}
              splitInputs={effectiveSplitInputs}
              splitAmounts={splitPayments}
              onSplitInputChange={handleSplitChange}
              onAutofillMethod={autofillSplit}
              onResetSplit={handleResetSplitPayments}
              cashManuallyEdited={cashManuallyEdited}
              compact
            />
            </div>
          )}

          {/* 4. FOOTER COMMAND DOCK (Executive Summary & Action Buttons) */}
          {/* Natural flow below cart & split payment; lg:pr-[188px] keeps Save button clear of the floating Voice Bill pill */}
          <div className="border border-border px-2.5 py-1.5 lg:pr-[188px] rounded-lg flex-shrink-0 flex flex-wrap items-center justify-between gap-2 bg-card">
            
            {/* Summary Counters */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <div>
                <span className="text-[9px] tabular-nums text-muted-foreground uppercase font-bold block">ITEMS</span>
                <span className="text-sm font-bold font-mono text-foreground">{cartItems.length} Lines</span>
              </div>
              {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (
                <>
                  <div>
                    <span className="text-[9px] tabular-nums text-muted-foreground uppercase font-bold block">SUB TOTAL</span>
                    <span className="text-sm font-bold font-mono text-foreground">MVR {fmtAmount(invoiceTotals.subTotal)}</span>
                  </div>
                  {/* DISCOUNT INPUT */}
                  <div className="bg-primary/10 border border-primary/25 px-1.5 py-0.5 rounded-lg">
                    <span className="text-[8.5px] tabular-nums text-primary uppercase font-bold block">DISCOUNT (-)</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={discountVal}
                        ref={discountInputRef} onChange={e => handleDiscountChange(e.target.value)} onKeyDown={handleDiscountKeyDown}
                        placeholder="0 or 10%"
                        className="w-16 px-1 py-0.5 border border-primary/25 rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => setDiscountType(prev => prev === "flat" ? "percent" : "flat")}
                        className={`px-1 py-0.5 text-[9px] tabular-nums font-bold rounded border transition-all ${
                          discountType === "percent" || (discountVal && discountVal.includes("%"))
                            ? "bg-primary text-white border-primary/25"
                            : "bg-card text-muted-foreground border-border"
                        }`}
                      >
                        {discountType === "percent" || (discountVal && discountVal.includes("%")) ? "%" : "FLAT"}
                      </button>
                      {invoiceTotals.discountAmount > 0 && (
                        <span className="text-[11px] font-bold text-primary tabular-nums">
                          -MVR {fmtAmount(invoiceTotals.discountAmount)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <span className="text-[9px] tabular-nums text-muted-foreground uppercase font-bold block">TAX GST</span>
                    <span className="text-sm font-bold font-mono text-muted-foreground">MVR {fmtAmount(invoiceTotals.tax)}</span>
                  </div>
                </>
              )}
              
              {/* Grand Total / Total Qty Display (editable Total Amount in billing) */}
              <div className="w-full sm:w-auto pt-1 sm:pt-0 border-t sm:border-t-0 sm:border-l border-border sm:pl-4">
                <span className="text-[9.5px] tabular-nums text-primary uppercase font-extrabold block">
                  {transactionType === "stock_transfer" ? "TOTAL TRANSFER QTY" : transactionType === "delivery_note" ? "TOTAL DISPATCH QTY" : "NET GRAND TOTAL"}
                </span>
                {transactionType === "stock_transfer" || transactionType === "delivery_note" ? (
                  <span className="text-xl font-extrabold font-mono text-primary tracking-tight">
                    {`${cartItems.reduce((s, i) => s + i.quantity, 0)} Units`}
                  </span>
                ) : (
                  <div className="inline-flex items-center gap-1">
                    <span className="text-sm font-extrabold font-mono text-primary/80">MVR</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      data-sales-grand-total-input
                      disabled={cartItems.length === 0}
                      aria-label="Edit Net Grand Total"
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
                        if (e.key === "Enter") {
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
                      className="w-32 px-2 py-0.5 text-right text-lg font-extrabold font-mono text-primary tracking-tight bg-primary/5 border border-primary/30 hover:border-primary/60 focus:bg-input-background focus:border-primary rounded-md focus:outline-none focus:ring-2 focus:ring-primary/25 disabled:opacity-70 disabled:border-transparent disabled:bg-transparent disabled:cursor-default"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => { setCartItems([]); setEditingCartIdx(null); setSplitPaymentInputs({ ...EMPTY_SPLIT_PAYMENT_INPUTS }); toast.info("Cleared transfer sheet."); }}
                className="px-3 py-1.5 min-h-[34px] bg-secondary border border-border hover:bg-secondary/80 text-foreground rounded-lg text-xs tabular-nums font-bold transition-colors cursor-pointer"
              >
                CLEAR
              </button>

              {paymentType === "cash" && transactionType !== "stock_transfer" && (
                <button
                  type="button"
                  onClick={() => void handleGenerateBill({ sendViberAfterSave: true })}
                  disabled={submitting}
                  className="px-3 py-1.5 min-h-[34px] bg-[#7360f2] hover:bg-[#5e4bd8] text-white tabular-nums text-xs font-bold rounded-lg shadow-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  title="Save Cash Invoice and open Viber directly to the entered customer number"
                >
                  <Send size={14} className="shrink-0" />
                  <span>SAVE & VIBER</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleGenerateBill()}
                disabled={submitting}
                className="flex-1 sm:flex-initial justify-center px-3.5 sm:px-4 py-1.5 min-h-[34px] bg-primary hover:bg-primary/90 text-white tabular-nums text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <CircleCheck size={16} className="shrink-0" />{" "}
                <span>
                  {editingEntryId
                    ? `UPDATE #${editingInvoiceNo || "INVOICE"}`
                    : transactionType === "stock_transfer"
                    ? "EXECUTE STOCK TRANSFER"
                    : "SAVE & EXECUTE INVOICE"}
                </span>{" "}
                <span className="hidden sm:inline text-[9px] opacity-90 tabular-nums bg-[#0d1410]/30 px-1 py-0.5 rounded text-white">[CTRL+ENTER]</span>
              </button>
            </div>

          </div>
          </div>

        </div>
      <AddPartnerModal isOpen={isModalOpen} onClose={handleCloseModal} onSave={handleSaveCustomer} type="Customer" existingCustomers={customers} existingSuppliers={suppliers} />
      <AIPdfInvoiceModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        products={products}
        customers={customers}
        suppliers={suppliers}
        entries={entries}
        activeCompanyId={activeCompanyId}
        mode="sales"
        transactionType={transactionType}
        onApplyToCart={({ customerId, partyName, date: pdfDate, dueDate: pdfDueDate, paymentType: pdfPaymentType, notes, items }) => {
          setViewMode("new");
          if (customerId) {
            setSelectedCustomerId(customerId);
            const cObj = customers.find(c => c && c.id === customerId);
            if (cObj) setCustomerSearch(cObj.name);
          } else if (partyName) {
            setCustomerSearch(partyName);
          }
          if (pdfDate) setDate(pdfDate);
          if (pdfDueDate) setDueDate(pdfDueDate);
          if (pdfPaymentType) {
            const pdfPartnerName =
              (customerId ? customers.find(c => c && c.id === customerId)?.name : "") || partyName || "";
            const pdfCashLocked = isSalesBillingCashLocked({
              transactionType,
              partnerName: pdfPartnerName,
              editingEntry: currentEditingEntryRecord,
            }).locked;
            if (transactionType === "billing" && (pdfPaymentType === "card" || pdfPaymentType === "transfer")) {
              setPaymentType("cash");
              const extractedTotal = (items || []).reduce((s: number, it: any) => s + Number(it?.grandTotal || 0), 0);
              setSplitPaymentInputs({
                ...EMPTY_SPLIT_PAYMENT_INPUTS,
                [pdfPaymentType]: extractedTotal > 0 ? extractedTotal.toFixed(2) : "",
              });
            } else if (pdfPaymentType === "credit" && pdfCashLocked) {
              setPaymentType("cash");
            } else {
              setPaymentType(pdfPaymentType);
            }
          }
          if (notes) setNote(notes);
          if (items && items.length > 0) {
            const finalIncoming =
              activePriceTier !== "none"
                ? repriceSalesCartForTier({
                    cartItems: items,
                    products,
                    tier: activePriceTier,
                    getNormalRate: (prod, pt) => resolveNormalSalesRate(prod, pt),
                  }).items
                : items;
            setCartItems(prev => [...prev, ...finalIncoming]);
          }
          setIsPdfModalOpen(false);
          toast.success(`AI PDF Reader extracted & added ${items.length} item(s) to Sales Cart!`);
        }}
      />
      <AIOrderSlipScannerModal
        isOpen={isOrderSlipScannerOpen}
        onClose={() => setIsOrderSlipScannerOpen(false)}
        initialTab={orderSlipInitialTab}
        transactionType={transactionType}
        users={users}
        products={products}
        customers={customers}
        entries={entries}
        activeCompanyId={activeCompanyId}
        onConfirmAndLoadCart={handleConfirmOrderSlipScan}
      />
      {transactionType !== "stock_transfer" && (
        <FloatingVoiceBillingWidget
          mode="sales"
          transactionType={transactionType}
          screenTitle={pageTitle}
          activeCompanyId={activeCompanyId}
          products={products}
          customers={customers}
          godowns={companyGodownsList}
          onApplyToCart={({ partyId, partyName, paymentType: voicePayType, notes, items }) => {
            setViewMode("new");
            if (partyId) {
              setSelectedCustomerId(partyId);
              const cObj = customers.find((c) => c && c.id === partyId);
              if (cObj) setCustomerSearch(cObj.name);
            } else if (partyName) {
              setSelectedCustomerId("");
              setCustomerSearch(partyName);
            }
            if (voicePayType) {
              const voicePartnerName =
                (partyId ? customers.find(c => c && c.id === partyId)?.name : "") || partyName || "";
              const voiceCashLocked = isSalesBillingCashLocked({
                transactionType,
                partnerName: voicePartnerName,
                editingEntry: currentEditingEntryRecord,
              }).locked;
              if (transactionType === "billing" && (voicePayType === "card" || voicePayType === "transfer")) {
                setPaymentType("cash");
                const voiceTotal = (items || []).reduce((s: number, it: any) => s + Number(it?.grandTotal || 0), 0);
                setSplitPaymentInputs({
                  ...EMPTY_SPLIT_PAYMENT_INPUTS,
                  [voicePayType]: voiceTotal > 0 ? voiceTotal.toFixed(2) : "",
                });
              } else if (voicePayType === "credit" && voiceCashLocked) {
                setPaymentType("cash");
              } else {
                setPaymentType(voicePayType);
              }
            }
            if (notes) {
              setNote((prev) => (prev ? `${prev} | ${notes}` : notes));
            }
            if (items && items.length > 0) {
              const finalVoiceItems =
                activePriceTier !== "none"
                  ? repriceSalesCartForTier({
                      cartItems: items,
                      products,
                      tier: activePriceTier,
                      getNormalRate: (prod, pt) => resolveNormalSalesRate(prod, pt),
                    }).items
                  : items;
              setCartItems((prev) => [...prev, ...finalVoiceItems]);
            }
            toast.success(`Added ${items.length} voice item(s) to ${pageTitle} cart!`);
          }}
        />
      )}

      {viberShareInvoice && (
        <ViberShareInvoiceModal
          invoice={viberShareInvoice}
          products={products}
          customers={customers}
          activeCompanyId={activeCompanyId}
          onClose={() => setViberShareInvoice(null)}
        />
      )}
      {photoViewerState && (
        <DeliveryPhotoViewerModal
          photos={photoViewerState.photos}
          title={photoViewerState.title}
          onClose={() => setPhotoViewerState(null)}
        />
      )}

      {/* Credit Amount Limit Exceeded Popup Modal */}
      {creditLimitPopup && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="credit-limit-popup-title"
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/65 p-4 animate-in fade-in duration-150"
          onClick={() => setCreditLimitPopup(null)}
        >
          <div
            className="w-full max-w-md bg-card border-2 border-red-500/60 rounded-xl shadow-2xl overflow-hidden font-sans text-foreground animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-red-600 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle size={18} className="shrink-0" />
                <h3 id="credit-limit-popup-title" className="text-sm font-bold uppercase tracking-wide">
                  Credit Amount Limit Exceeded
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCreditLimitPopup(null)}
                aria-label="Close credit limit warning"
                className="p-1 rounded hover:bg-white/20 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <p className="text-foreground font-semibold leading-relaxed">
                <strong>{creditLimitPopup.customerName || "This customer"}</strong> is crossing their credit amount limit.
                {creditLimitPopup.availableCredit > 0 ? (
                  <>
                    {" "}The system can only accept up to{" "}
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      MVR {fmtAmount(creditLimitPopup.availableCredit)}
                    </strong>{" "}
                    in credit — anything above this amount is not allowed.
                  </>
                ) : (
                  <>
                    {" "}This customer has{" "}
                    <strong className="text-red-600 dark:text-red-400">MVR 0.00</strong> available credit remaining.
                    Please collect existing credit or bill in Cash.
                  </>
                )}
              </p>

              <div className="bg-secondary/40 border border-border rounded-lg p-3 space-y-1.5 tabular-nums">
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground font-medium">Customer Credit Limit:</span>
                  <span className="font-mono font-bold text-foreground">
                    MVR {fmtAmount(creditLimitPopup.creditLimit)}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground font-medium">Already Used Credit (Unpaid):</span>
                  <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                    MVR {fmtAmount(creditLimitPopup.existingUnpaidCredit)}
                  </span>
                </div>
                <div className="flex justify-between items-center border-t border-border/60 pt-1.5">
                  <span className="text-foreground font-bold">Available Credit Remaining:</span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    MVR {fmtAmount(creditLimitPopup.availableCredit)}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground font-medium">Entered Credit Bill Amount:</span>
                  <span className="font-mono font-bold text-red-600 dark:text-red-400">
                    MVR {fmtAmount(creditLimitPopup.proposedCreditAmount)}
                  </span>
                </div>
                <div className="flex justify-between items-center border-t border-red-500/30 pt-1.5 text-red-600 dark:text-red-400">
                  <span className="font-bold">Crossing Limit By:</span>
                  <span className="font-mono font-bold">
                    MVR {fmtAmount(creditLimitPopup.exceededBy)}
                  </span>
                </div>
              </div>
            </div>

            <div className="px-4 py-3 bg-secondary/20 border-t border-border flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPaymentType("cash");
                  setCreditLimitPopup(null);
                  toast.info("Switched to Cash Billing mode.");
                }}
                className="px-3 py-1.5 bg-card hover:bg-secondary border border-border text-foreground rounded-lg text-xs font-bold transition-colors cursor-pointer"
              >
                Switch to Cash
              </button>
              <button
                type="button"
                onClick={() => setCreditLimitPopup(null)}
                className="px-4 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold shadow-sm transition-colors cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


export default SalesPage;
