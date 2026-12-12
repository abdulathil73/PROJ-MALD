import React, { useState, useEffect, useMemo, useRef, Fragment } from "react";
import DeliveryItemsTable, { deliveryRowTint } from "../components/DeliveryItemsTable";
import { Package, Warehouse, SlidersHorizontal, ChevronDown, Search, Plus, Truck, RefreshCw, Printer, X, Trash2, Keyboard, Lock, Unlock, Ban, User, Edit, Filter, CircleCheck, ShoppingCart, History, ArrowLeft, Activity, CreditCard } from "lucide-react";
import { toast } from "sonner";
import type { Godown, Category, Product, Customer, Supplier, InvoiceItem, StockEntry, Analytics, ProductSuggestionItem } from "../types";
import { getPackingMultiplier, formatPackedStock } from "../packingUtils";
import {
  PRECONFIGURED_COMPANIES, getCompanyGodowns, getStockEntryGrandTotal, getExactPurchaseExpiryDate, computeProductGodownBatches, ALL_GODOWNS, getBestGodownForProduct, fmt, getAvailableMasterUnits, getAvailableMasterCategories, getProductAllPackingTypes, getProductRecordedSellPrice, expandProductsToPackingSuggestions, getAvailablePackingTypesForUnit, formatDDMMYYYY, addDaysToDate
} from "../utils/appUtils";
import {
  computeHeldStockSummary,
  getPullableQuotations,
  getQuotationRefNo,
  getUsedQuotationRefs,
  isQuotationBilled,
  isQuotationCancelled,
  normalizeHoldGodown,
} from "../utils/quotationHoldUtils";
import {
  DDMMYYYYDateInput
} from "../components/SharedWidgets";
import CashBillingPaymentPanel from "../components/CashBillingPaymentPanel";
import {
  EMPTY_SPLIT_PAYMENT_INPUTS,
  PAYMENT_METHOD_LABELS,
  computeAutofillSplitAmount,
  getEntryCreditPaidAmount,
  getNormalizedEntryPayments,
  hydrateCashBillingPaymentState,
  isCashSalesBillingMode,
  parseSplitPaymentInputs,
  resolveBillingPayments,
  type PaymentMethod,
  type SplitPaymentInputs,
} from "../utils/splitPaymentUtils";
import AddPartnerModal from "../components/AddPartnerModal";
import AIPdfInvoiceModal from "../components/AIPdfInvoiceModal";
import AIOrderSlipScannerModal from "../components/AIOrderSlipScannerModal";
import FloatingVoiceBillingWidget from "../components/FloatingVoiceBillingWidget";

function SalesPage({ products = [], customers = [], suppliers = [], entries = [], activeCompanyId = "fb_evening", onAddEntry, onDeleteEntry, onCancelQuotation, onAddCustomer, isInvoiceOpen, paymentType, setPaymentType, setPage, darkMode, setDarkMode, transactionType = "billing", onViewInvoice, activeEditRecord, setActiveEditRecord, onUpdateDeliveryStatus, onUpdateDeliveryPhoto, viewMode: controlledViewMode, setViewMode: setControlledViewMode }: {
  activeCompanyId?: string;
  onDeleteEntry?: (id: string) => Promise<boolean>;
  onCancelQuotation?: (quotationId: string) => Promise<boolean>;
  onUpdateDeliveryStatus?: (id: string, status: "delivered" | "not_delivered" | "", targetGodown?: string, targetProductId?: string, targetItemIndex?: number) => void;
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
  const activeCompany = useMemo(() => {
    return PRECONFIGURED_COMPANIES.find(c => c && c.id === activeCompanyId) || PRECONFIGURED_COMPANIES[0];
  }, [activeCompanyId]);
  const isReadOnlyAll = activeCompanyId === "all";
  let pageTitle = "Sales Billing";
  let pageSub = "Generate standard sales invoice bills and update inventory/ledgers";
  let headerAccent = "border-l-4 border-l-emerald-500 pl-3";
  if (transactionType === "quotation") {
    pageTitle = "Sales Quotation (Cotation)";
    pageSub = "Create and print customer sales quotations — Hold the Stock reserves quoted qty until billed or cancelled";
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
  const [billingUiMode, setBillingUiMode] = useState<"ui_3" | "standard">(() => {
    const saved = localStorage.getItem("sales_billing_ui_mode");
    if (saved === "standard" || saved === "ui_1") return "standard";
    return "ui_3";
  });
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

  // Auto-focus customer input and open dropdown suggestions when selecting/navigating to Sales feature or returning from history
  useEffect(() => {
    if (viewMode === "new") {
      let notified = false;
      const focusFirstInput = () => {
        if (transactionType === "stock_transfer") {
          if (dateInputRef.current) {
            dateInputRef.current.focus();
          } else if (salesPersonInputRef.current) {
            salesPersonInputRef.current.focus();
          }
        } else {
          if (partnerInputRef.current) {
            partnerInputRef.current.focus();
            partnerInputRef.current.select();
            setShowCustomerSuggestions(false);
            if (!notified) {
              notified = true;
              toast.info(`Please enter or select Customer Name for ${pageTitle}`, {
                id: "sales-partner-prompt",
              });
            }
          } else if (productSearchRef.current) {
            productSearchRef.current.focus();
          }
        }
      };

      focusFirstInput();
      const t1 = setTimeout(focusFirstInput, 50);
      const t2 = setTimeout(focusFirstInput, 150);
      const t3 = setTimeout(focusFirstInput, 300);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
        clearTimeout(t3);
      };
    }
  }, [viewMode, transactionType]);

  const [historySearch, setHistorySearch] = useState("");
  const [historyPaymentFilter, setHistoryPaymentFilter] = useState("all");

  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [salesPerson, setSalesPerson] = useState("");
  const [employeesList, setEmployeesList] = useState<{ id: string; employeeName?: string; username: string; role: string }[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("master_users");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setEmployeesList(parsed);
      }
    } catch (err) {
      console.error("Failed to load employees for sales person datalist", err);
    }
  }, []);

  const availableSalesPersonsList = useMemo(() => {
    const list = employeesList.length > 0 ? employeesList : [
      { id: "usr-admin", employeeName: "System Administrator / Owner", username: "admin", role: "Admin" },
      { id: "usr-cashier", employeeName: "Ibrahim Cashier", username: "cashier", role: "Cashier" }
    ];
    const items = list.map(u => ({
      name: (u.employeeName || u.username).trim(),
      role: u.role || "Staff"
    })).filter(u => u.name.length > 0);

    const seen = new Set<string>();
    const unique: { name: string; role: string }[] = [];
    items.forEach(it => {
      if (!seen.has(it.name.toLowerCase())) {
        seen.add(it.name.toLowerCase());
        unique.push(it);
      }
    });
    return unique;
  }, [employeesList]);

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

  const [date, setDate] = useState(new Date().toISOString().split("T")[0]);
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().split("T")[0];
  });
  const [note, setNote] = useState("");

  // Automatically focus first input field (Customer or Item search) on navigation / transaction type switch
  useEffect(() => {
    const timer = setTimeout(() => {
      if (partnerInputRef.current) {
        partnerInputRef.current.focus();
      } else if (productSearchRef.current) {
        productSearchRef.current.focus();
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [transactionType, billingUiMode]);



  const salesHistoryEntries = useMemo(() => {
    return (entries || [])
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

          // Reject Physical Audit Stock Adjustments
          if (e.subType === "physical_stock" || e.subType === "physical_adjustment") {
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
        const matchesItems = e.items?.some(item => {
          const prodName = item.productName || products.find(p => p && p.id === item.productId)?.name || "";
          return prodName.toLowerCase().includes(q);
        });
        return matchesInv || matchesPartner || matchesNote || matchesItems;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [entries, transactionType, historySearch, historyPaymentFilter, products]);

  const totalHistoryRevenue = useMemo(() => {
    return salesHistoryEntries.reduce((sum, e) => sum + getStockEntryGrandTotal(e), 0);
  }, [salesHistoryEntries]);
  
  // Cart Items State
  const [cartItems, setCartItems] = useState<InvoiceItem[]>([]);
  const [expandedHistoryRows, setExpandedHistoryRows] = useState<Record<string, boolean>>({});
  const toggleExpandRow = (id: string) => setExpandedHistoryRows(prev => ({ ...prev, [id]: !prev[id] }));

  // Pull Quotation, Quotation Hold Stock & Delivery Note State
  const [cashTendered, setCashTendered] = useState("");
  const [selectedPullQuotationId, setSelectedPullQuotationId] = useState("");
  const [holdStock, setHoldStock] = useState<boolean>(true);
  const [cancellingQuotation, setCancellingQuotation] = useState<boolean>(false);
  const [selectedPullDeliveryNoteId, setSelectedPullDeliveryNoteId] = useState("");
  const [selectedPullDeliveryNoteNo, setSelectedPullDeliveryNoteNo] = useState("");

  // Godown-to-Godown Stock Transfer State
  const [transferToGodown, setTransferToGodown] = useState<string>("2");

  // AI Order Slip & Text Order Importer State
  const [isOrderSlipScannerOpen, setIsOrderSlipScannerOpen] = useState<boolean>(false);
  const [orderSlipInitialTab, setOrderSlipInitialTab] = useState<"image" | "text">("image");

  const handleConfirmOrderSlipScan = (data: {
    customer?: Customer;
    customerSearchName?: string;
    salesPerson?: string;
    paymentType?: "cash" | "credit" | "online" | "cheque" | "transfer";
    date?: string;
    poNumber?: string;
    items: Array<{
      productId: string;
      productName: string;
      quantity: number;
      packingType: string;
      pricePerUnit: number;
      gstPercent: number;
      subTotal: number;
      grandTotal: number;
    }>;
  }) => {
    if (data.customer) {
      setSelectedCustomerId(data.customer.id);
      setCustomerSearch(data.customer.name);
    } else if (data.customerSearchName) {
      setCustomerSearch(data.customerSearchName);
      setSelectedCustomerId("");
    }

    if (data.salesPerson) {
      setSalesPerson(data.salesPerson);
    }

    if (data.paymentType === "credit" || data.paymentType === "cash") {
      setPaymentType(data.paymentType as any);
    }

    if (data.date) {
      setDate(data.date);
    }

    if (data.poNumber) {
      setNote(prev => (prev ? `${prev} | PO: ${data.poNumber}` : `PO Ref #${data.poNumber}`));
    }

    const newCartItems: InvoiceItem[] = data.items.map(it => {
      const p = products.find(prod => prod && prod.id === it.productId);
      return {
        productId: it.productId,
        godown: (godown && godown !== "1") ? godown : (companyGodownsList[0] || "A"),
        quantity: it.quantity,
        pricePerUnit: it.pricePerUnit || (p ? p.sellPrice : 0),
        packingType: it.packingType || (p ? p.unit : "Unit"),
        gstPercent: 0,
        subTotal: it.subTotal,
        grandTotal: it.grandTotal,
      };
    });

    setCartItems(newCartItems);
  };

  const usedQuotationRefs = useMemo(() => getUsedQuotationRefs(entries), [entries]);

  const quotationEntries = useMemo(() => getPullableQuotations(entries), [entries]);

  const selectedPulledQuotation = useMemo(
    () =>
      quotationEntries.find(
        (q) => q && (q.id === selectedPullQuotationId || q.invoiceNo === selectedPullQuotationId)
      ) || null,
    [quotationEntries, selectedPullQuotationId]
  );

  const heldQuotationsCount = useMemo(
    () => quotationEntries.filter((q) => Boolean(q.holdStock)).length,
    [quotationEntries]
  );

  const activeExcludeQuotationId =
    transactionType === "billing" ? (selectedPulledQuotation?.id || selectedPullQuotationId || undefined) : undefined;

  const heldStockSummary = useMemo(
    () =>
      computeHeldStockSummary(entries, products, {
        excludeQuotationId: activeExcludeQuotationId,
        fallbackGodown: companyGodownsList[0] || "A",
        activeCompanyId,
      }),
    [entries, products, activeExcludeQuotationId, companyGodownsList, activeCompanyId]
  );

  const deliveryNoteEntries = useMemo(() => {
    const usedDNRefs = new Set<string>();

    (entries || []).forEach(en => {
      if (!en || en.type !== "out") return;
      const isSalesBill = en.subType === "billing" || en.subType === "sales" || !en.subType;
      if (isSalesBill) {
        if (en.deliveryNoteNo) {
          const raw = en.deliveryNoteNo.trim();
          const clean = raw.toLowerCase().replace(/^(dn|inv|dln)-?/, "");
          usedDNRefs.add(raw);
          usedDNRefs.add(raw.toLowerCase());
          if (clean) usedDNRefs.add(clean);
        }
        if (en.note) {
          const matches = en.note.match(/(?:Delivery Note|DN) #?([A-Za-z0-9\/\-\.]+)/gi);
          if (matches) {
            matches.forEach(m => {
              const cleaned = m.replace(/^(?:Delivery Note|DN) #?/i, "").trim();
              if (cleaned) {
                usedDNRefs.add(cleaned);
                usedDNRefs.add(cleaned.toLowerCase());
                usedDNRefs.add(cleaned.toLowerCase().replace(/^(dn|inv|dln)-?/, ""));
              }
            });
          }
          const numMatches = en.note.match(/\d{5,}/g);
          if (numMatches) {
            numMatches.forEach(num => usedDNRefs.add(num));
          }
        }
      }
    });

    return (entries || []).filter(e => {
      if (!e || e.type !== "out") return false;
      if ((e as any).isBilled || (e as any).billedInvoiceNo) return false;

      const isDN = e.subType === "delivery_note" || 
                   e.subType === "sales-delivery" || 
                   (e.invoiceNo && (e.invoiceNo.startsWith("DLN") || e.invoiceNo.startsWith("DN"))) || 
                   (e.note && e.note.toLowerCase().includes("delivery note"));
      if (!isDN) return false;

      // Exclude auto-generated DN entries created when posting direct Sales Bills
      if (e.note && e.note.toLowerCase().includes("auto-generated")) return false;

      const eInv = (e.invoiceNo || "").trim();
      const eInvLower = eInv.toLowerCase();
      const eCleanNum = eInvLower.replace(/^(dn|inv|dln)-?/, "");
      const eId = (e.id || "").toLowerCase();

      if (
        (eInv && usedDNRefs.has(eInv)) ||
        (eInvLower && usedDNRefs.has(eInvLower)) ||
        (eCleanNum && usedDNRefs.has(eCleanNum)) ||
        (eId && usedDNRefs.has(eId))
      ) {
        return false;
      }

      const hasConvertedBill = (entries || []).some(other => {
        if (!other || other.id === e.id || other.type !== "out") return false;
        const isSalesBill = other.subType === "billing" || other.subType === "sales" || !other.subType;
        if (!isSalesBill) return false;

        const oDN = (other.deliveryNoteNo || "").toLowerCase().trim();
        const oDNClean = oDN.replace(/^(dn|inv|dln)-?/, "");
        const oNote = (other.note || "").toLowerCase();

        if (
          (oDN && (oDN === eInvLower || oDN === eId)) ||
          (oDNClean && eCleanNum && oDNClean === eCleanNum) ||
          (oNote && eInv && oNote.includes(eInvLower)) ||
          (oNote && eCleanNum && oNote.includes(eCleanNum)) ||
          (oNote && eId && oNote.includes(eId))
        ) {
          return true;
        }

        if (other.partner && e.partner && other.partner.toLowerCase().trim() === e.partner.toLowerCase().trim()) {
          const otherItems = other.items || [];
          const eItems = e.items || [];
          
          if (otherItems.length > 0 && eItems.length > 0) {
            const otherTotalQty = otherItems.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
            const eTotalQty = eItems.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);

            if (otherItems.length === eItems.length && Math.abs(otherTotalQty - eTotalQty) < 0.01) {
              return true;
            }
          } else if (other.quantity && e.quantity && Number(other.quantity) === Number(e.quantity)) {
            return true;
          }
        }

        return false;
      });

      if (hasConvertedBill) return false;

      return true;
    });
  }, [entries]);

  const handlePullQuotation = (quotationId: string) => {
    setSelectedPullQuotationId(quotationId);
    setSelectedPullDeliveryNoteId("");
    setSelectedPullDeliveryNoteNo("");
    if (!quotationId) return;

    const qtn = quotationEntries.find(q => q && (q.id === quotationId || q.invoiceNo === quotationId));
    if (!qtn) {
      toast.error("Selected quotation not found.");
      return;
    }

    if (qtn.items && qtn.items.length > 0) {
      const updatedItems = qtn.items.map(it => {
        const prod = products.find(p => p && (p.id === it.productId || p.name.toLowerCase().trim() === (it.name || "").toLowerCase().trim()));
        let rateVal = (it.pricePerUnit && Number(it.pricePerUnit) > 0) ? Number(it.pricePerUnit) : 0;
        if (rateVal === 0 && prod) {
          const recRate = getProductRecordedSellPrice(prod, it.packingType);
          rateVal = recRate > 0 ? recRate : Number(prod.sellPrice || 0);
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
    setNote(`Converted from Quotation #${qtnRef}`);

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

    const dNote = (entries || []).find(d => d && (d.id === deliveryNoteId || d.invoiceNo === deliveryNoteId));
    if (!dNote) {
      toast.error("Selected Delivery Note not found.");
      return;
    }

    const dRef = dNote.invoiceNo || `DN-${dNote.id.slice(0, 6)}`;
    setSelectedPullDeliveryNoteNo(dRef);

    if (dNote.items && dNote.items.length > 0) {
      const updatedItems = dNote.items.map(it => {
        const prod = products.find(p => p && (p.id === it.productId || p.name.toLowerCase().trim() === (it.name || "").toLowerCase().trim()));
        
        // 1. Resolve Rate / Unit Price from product sell price or packing variant
        let rateVal = (it.pricePerUnit && Number(it.pricePerUnit) > 0) ? Number(it.pricePerUnit) : 0;
        if (rateVal === 0 && prod) {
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

  // Product Fields state
  const [productId, setProductId] = useState("");
  const [godown, setGodown] = useState<Godown>("");
  const [selectedUnit, setSelectedUnit] = useState("kg");
  const [quantity, setQuantity] = useState("");
  const [rate, setRate] = useState("");
  const [gstPercent, setGstPercent] = useState<number>(12);
  const [itemExpiryDate, setItemExpiryDate] = useState("");
  const [packingType, setPackingType] = useState("");
  const [discountVal, setDiscountVal] = useState("");
  const [discountType, setDiscountType] = useState<"flat" | "percent">("flat");

  // Search autocomplete state
  const [productSearch, setProductSearch] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestionIdx, setSuggestionIdx] = useState(0);

  // Customer autocomplete search state
  const [customerSearch, setCustomerSearch] = useState("");
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);
  const [customerSuggestionIdx, setCustomerSuggestionIdx] = useState(0);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Split / multiple payment state (ONLY active in Sales Billing in Cash mode)
  const [isSplitPayment, setIsSplitPayment] = useState(false);
  const [cashSingleMethod, setCashSingleMethod] = useState<PaymentMethod>("cash");
  const [splitPaymentInputs, setSplitPaymentInputs] = useState<SplitPaymentInputs>({
    ...EMPTY_SPLIT_PAYMENT_INPUTS,
  });
  const splitPayments = useMemo(
    () => parseSplitPaymentInputs(splitPaymentInputs),
    [splitPaymentInputs]
  );
  const isCashSalesBilling = isCashSalesBillingMode(transactionType, paymentType);

  useEffect(() => {
    if (!isCashSalesBilling) {
      setIsSplitPayment(false);
      setCashSingleMethod("cash");
      setSplitPaymentInputs({ ...EMPTY_SPLIT_PAYMENT_INPUTS });
    }
  }, [isCashSalesBilling]);

  const handleCloseModal = () => {
    setIsModalOpen(false);
  };

  // Focus Refs
  const categoryInputRef = useRef<HTMLInputElement>(null);
  const partnerInputRef = useRef<HTMLInputElement>(null);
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
  const gstPercentInputRef = useRef<HTMLInputElement>(null);
  const discountInputRef = useRef<HTMLInputElement>(null);
  const itemExpiryDateInputRef = useRef<HTMLInputElement>(null);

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

  // Clear all Sales form fields to ensure a completely clean form for new entries
  const clearSalesForm = () => {
    if (setActiveEditRecord) setActiveEditRecord(null);
    setCartItems([]);
    setProductId("");
    setProductSearch("");
    setQuantity("");
    setRate("");
    setNote("");
    setSalesPerson("");
    setSelectedCustomerId("");
    setCustomerSearch("");
    setSelectedPullQuotationId("");
    setHoldStock(true);
    setSelectedPullDeliveryNoteId("");
    setSelectedPullDeliveryNoteNo("");
    setSplitPaymentInputs({ ...EMPTY_SPLIT_PAYMENT_INPUTS });
    setIsSplitPayment(false);
    setCashSingleMethod("cash");
  };

  const handleStartNew = () => {
    clearSalesForm();
    setViewMode("new");
  };

  useEffect(() => {
    handleStartNewRef.current = handleStartNew;
  });

  // Synchronize clicked activeEditRecord into input fields & cart items
  useEffect(() => {
    if (!activeEditRecord) return;
    const isMatchingType = activeEditRecord.type === "out" || (transactionType === "credit_note" && activeEditRecord.type === "in");
    if (!isMatchingType) return;

    if (activeEditRecord.items && activeEditRecord.items.length > 0) {
      setCartItems(activeEditRecord.items.map(it => ({
        ...it,
        godown: (!it.godown || it.godown === "1" || it.godown === "Godown 1") ? (companyGodownsList[0] || "A") : it.godown
      })));
    } else if (activeEditRecord.productId && activeEditRecord.quantity) {
      const prod = products.find(p => p && p.id === activeEditRecord.productId);
      const subVal = (activeEditRecord.quantity || 0) * (activeEditRecord.pricePerUnit || prod?.sellPrice || 100);
      setCartItems([{
        productId: activeEditRecord.productId,
        godown: (!activeEditRecord.godown || activeEditRecord.godown === "1" || activeEditRecord.godown === "Godown 1") ? (companyGodownsList[0] || "A") : activeEditRecord.godown,
        quantity: activeEditRecord.quantity,
        pricePerUnit: activeEditRecord.pricePerUnit || prod?.sellPrice || 100,
        gstPercent: activeEditRecord.gstPercent || 12,
        subTotal: subVal,
        grandTotal: activeEditRecord.grandTotal || subVal * 1.12,
      }]);
    }

    const matchedCust = customers.find(c => c.name.toLowerCase().trim() === (activeEditRecord.partner || "").toLowerCase().trim());
    if (matchedCust) {
      setSelectedCustomerId(matchedCust.id);
      setCustomerSearch(matchedCust.name);
    } else if (activeEditRecord.partner) {
      setCustomerSearch(activeEditRecord.partner);
    }

    if (activeEditRecord.salesPerson) setSalesPerson(activeEditRecord.salesPerson);

    const isQtn = activeEditRecord.subType === "quotation" || (activeEditRecord.invoiceNo && activeEditRecord.invoiceNo.startsWith("QTN"));
    const isDn = activeEditRecord.subType === "delivery_note" || (activeEditRecord.invoiceNo && (activeEditRecord.invoiceNo.startsWith("DN") || activeEditRecord.invoiceNo.startsWith("DEL")));

    if (transactionType === "billing" && (isQtn || isDn)) {
      const getLocalToday = () => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      };
      setDate(getLocalToday());
    } else if (activeEditRecord.date) {
      setDate(activeEditRecord.date);
    }

    if (transactionType === "billing" && !isQtn && !isDn) {
      const hydrated = hydrateCashBillingPaymentState(activeEditRecord);
      setPaymentType(hydrated.billingMode);
      setIsSplitPayment(hydrated.isSplitPayment);
      setCashSingleMethod(hydrated.cashSingleMethod);
      setSplitPaymentInputs(hydrated.splitInputs);
    } else if (activeEditRecord.paymentType) {
      setPaymentType(activeEditRecord.paymentType === "credit" ? "credit" : "cash");
    }
    const refStr = activeEditRecord.invoiceNo || (activeEditRecord.id ? `INV-${activeEditRecord.id.slice(0, 6)}` : "");
    if (transactionType === "quotation" && isQtn) {
      setHoldStock(activeEditRecord.holdStock !== false);
    }
    if (transactionType === "billing" && isQtn) {
      setSelectedPullQuotationId(activeEditRecord.id || activeEditRecord.invoiceNo);
      setSelectedPullDeliveryNoteId("");
      setSelectedPullDeliveryNoteNo("");
      setNote(`Converted from Quotation #${refStr}`);
    } else if (transactionType === "billing" && isDn) {
      setSelectedPullDeliveryNoteId(activeEditRecord.id);
      setSelectedPullDeliveryNoteNo(activeEditRecord.invoiceNo || "");
      setSelectedPullQuotationId("");
      setNote(`Converted from Delivery Note #${refStr}`);
    } else {
      setNote(activeEditRecord.note ? `Re-opened: ${activeEditRecord.note}` : `Re-opened Sales Record #${refStr}`);
    }

    setViewMode("new");

    // Immediately clear activeEditRecord so it does not persist to other features or subsequent navigations
    if (setActiveEditRecord) {
      setTimeout(() => {
        setActiveEditRecord(null);
      }, 50);
    }
  }, [activeEditRecord]);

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
      if (ptPrice && !isNaN(ptPrice) && ptPrice > 0) {
        setRate(String(ptPrice));
      }
    }
  };

  const handleGodownKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!showGodownSuggestions) {
        setShowGodownSuggestions(true);
        setGodownSuggestionIdx(0);
      } else {
        setGodownSuggestionIdx(prev => Math.min(availableGodownBatches.length - 1, prev + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showGodownSuggestions) {
        setShowGodownSuggestions(true);
        setGodownSuggestionIdx(Math.max(0, availableGodownBatches.length - 1));
      } else {
        setGodownSuggestionIdx(prev => Math.max(0, prev - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (showGodownSuggestions && availableGodownBatches.length > 0) {
        const selected = availableGodownBatches[godownSuggestionIdx] || availableGodownBatches[0];
        if (selected) {
          setGodown(selected.godown);
          if (selected.rawExpiryDate) setItemExpiryDate(selected.rawExpiryDate);
          else if (selected.expiryDate) setItemExpiryDate(selected.expiryDate);
        }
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
      setShowGodownSuggestions(false);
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
    if (!customerSearch.trim()) return list;
    return list.filter(c => c && c.name && c.name.toLowerCase().includes(customerSearch.toLowerCase()));
  }, [customerSearch, customers]);

  const handleCustomerSearchKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!showCustomerSuggestions) {
        if (customerSearch.trim().length > 0) {
          setShowCustomerSuggestions(true);
          setCustomerSuggestionIdx(0);
        }
      } else {
        setCustomerSuggestionIdx(prev => Math.min(customerSuggestions.length, prev + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showCustomerSuggestions) {
        if (customerSearch.trim().length > 0) {
          setShowCustomerSuggestions(true);
          setCustomerSuggestionIdx(customerSuggestions.length);
        }
      } else {
        setCustomerSuggestionIdx(prev => Math.max(0, prev - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (showCustomerSuggestions) {
        if (customerSuggestionIdx === customerSuggestions.length) {
          setIsModalOpen(true);
        } else if (customerSuggestions.length > 0) {
          const selected = customerSuggestions[customerSuggestionIdx];
          handleSelectCustomer(selected);
        }
      } else {
        dateInputRef.current?.focus();
      }
    } else if (e.key === "Escape") {
      setShowCustomerSuggestions(false);
    }
  };

  const handleSelectCustomer = (cust: Customer) => {
    setSelectedCustomerId(cust.id);
    setCustomerSearch(cust.name);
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

    dateInputRef.current?.focus();
  };

  // Synchronize Credit Due Date automatically when customer, billing date, or credit mode changes
  const hasCreditPayment =
    paymentType === "credit" ||
    (isCashSalesBilling &&
      ((!isSplitPayment && cashSingleMethod === "credit") ||
        (isSplitPayment && splitPayments.credit > 0)));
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

  const availableGodownBatches = useMemo(() => {
    if (!activeProduct) return [];
    return computeProductGodownBatches(activeProduct, entries, companyGodownsList, cartItems, activeCompanyId, activeExcludeQuotationId);
  }, [activeProduct, entries, companyGodownsList, cartItems, activeCompanyId, activeExcludeQuotationId]);

  // Autofill rate, GST and earliest expiring batch on product change
  useEffect(() => {
    if (activeProduct) {
      const recRate = getProductRecordedSellPrice(activeProduct, packingType);
      setRate(prev => {
        if (prev && Number(prev) > 0) return prev;
        return recRate > 0 ? String(recRate) : (activeProduct.sellPrice ? String(activeProduct.sellPrice) : "0");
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
        const bestGdn = getBestGodownForProduct(activeProduct, undefined, activeCompanyId, entries, activeExcludeQuotationId);
        setGodown(bestGdn);
      }
    }
  }, [productId, availableGodownBatches]);

  const suggestions = useMemo(() => {
    let rawList = products || [];
    if (selectedCategory && selectedCategory !== "ALL") {
      rawList = rawList.filter(p => (p.category || "").toLowerCase() === selectedCategory.toLowerCase());
    }
    const expanded = expandProductsToPackingSuggestions(rawList, false);

    const trimmed = productSearch.trim();
    if (!trimmed || (activeProduct && (trimmed.toLowerCase() === activeProduct.name.toLowerCase() || expanded.some(item => item.product.id === activeProduct.id && item.displayName.toLowerCase() === trimmed.toLowerCase())))) {
      return [...expanded].sort((a, b) => (a.displayName || "").localeCompare(b.displayName || ""));
    }
    const q = trimmed.toLowerCase();
    const startsWith = expanded.filter(item => item && item.displayName && item.displayName.toLowerCase().startsWith(q))
                               .sort((a, b) => (a.displayName || "").localeCompare(b.displayName || ""));
    const includes = expanded.filter(item => item && item.displayName && !item.displayName.toLowerCase().startsWith(q) && (
      item.displayName.toLowerCase().includes(q) ||
      item.product.name.toLowerCase().includes(q) ||
      (item.product.category && item.product.category.toLowerCase().includes(q)) ||
      (item.product.itemCode && item.product.itemCode.toLowerCase().includes(q)) ||
      (item.product.unit && item.product.unit.toLowerCase().includes(q)) ||
      (item.packingType && item.packingType.toLowerCase().includes(q))
    )).sort((a, b) => (a.displayName || "").localeCompare(b.displayName || ""));
    return [...startsWith, ...includes];
  }, [productSearch, products, selectedCategory, activeProduct]);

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
    const cartQty = cartItems
      .filter(item => item.productId === productId && item.godown === godown)
      .reduce((sum, item) => sum + item.quantity * getPackingMultiplier(item.packingType, activeProduct.unit), 0);

    const dbQty = activeProduct.godownStocks?.[godown] || 0;
    return Math.max(0, dbQty - activeProductHeldQty - cartQty);
  }, [activeProduct, godown, itemExpiryDate, availableGodownBatches, cartItems, productId, activeProductHeldQty]);

  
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
  }, [cartItems, selectedCustomerId, date, note, activeCustomer, paymentType]);

  const handleProductSearchChange = (val: string) => {
    setProductSearch(val);
    setProductId("");
    setShowSuggestions(val.trim().length > 0);
    setSuggestionIdx(0);
  };

  const handleProductSearchKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!showSuggestions) {
        setShowSuggestions(true);
        setSuggestionIdx(0);
      } else if (suggestions.length > 0) {
        const nextIdx = Math.min(suggestions.length - 1, suggestionIdx + 1);
        setSuggestionIdx(nextIdx);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showSuggestions) {
        setShowSuggestions(true);
        setSuggestionIdx(suggestions.length - 1);
      } else if (suggestions.length > 0) {
        const nextIdx = Math.max(0, suggestionIdx - 1);
        setSuggestionIdx(nextIdx);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (suggestions.length > 0 && showSuggestions) {
        const selected = suggestions[suggestionIdx] || suggestions[0];
        handleSelectSuggestion(selected);
      } else {
        if (godownInputRef.current) godownInputRef.current.focus();
        else if (packingTypeInputRef.current) packingTypeInputRef.current.focus();
        else if (quantityInputRef.current) quantityInputRef.current.focus();
      }
    } else if (e.key === "Escape") {
      setShowSuggestions(false);
    } else if (e.key === "Backspace" || e.key === "Delete") {
      if (!showSuggestions && (e.target as HTMLInputElement).value.length > 1) {
        setShowSuggestions(true);
      }
    }
  };

  const handleSelectSuggestion = (item: ProductSuggestionItem | Product) => {
    const prod = "product" in item ? item.product : item;
    const selPacking = "packingType" in item ? item.packingType : "";
    const recRate = ("rate" in item && item.rate && item.rate > 0)
      ? item.rate
      : getProductRecordedSellPrice(prod, selPacking);
    const dispName = "displayName" in item ? item.displayName : prod.name;

    setProductId(prod.id);
    setProductSearch(dispName);
    setShowSuggestions(false);
    
    // Autofill rate, GST & expiry date
    setRate(String(recRate || 0));
    if (prod.gstPercent !== undefined && prod.gstPercent !== null) {
      setGstPercent(Number(prod.gstPercent));
    } else {
      setGstPercent(0);
    }
    if (prod.unit) {
      setSelectedUnit(prod.unit);
    }
    const prodBatches = computeProductGodownBatches(prod, entries, companyGodownsList, cartItems, activeCompanyId, activeExcludeQuotationId);
    if (prodBatches.length > 0) {
      const firstAvail = prodBatches.find((b) => b.availableQty > 0) || prodBatches[0];
      setGodown(firstAvail.godown);
      setItemExpiryDate(firstAvail.rawExpiryDate || firstAvail.expiryDate);
    } else {
      const bestGdn = getBestGodownForProduct(prod, undefined, activeCompanyId, entries, activeExcludeQuotationId);
      setGodown(bestGdn);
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
      if (godownInputRef.current) godownInputRef.current.focus();
      else if (quantityInputRef.current) quantityInputRef.current.focus();
    }, 50);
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
        partnerInputRef.current.focus();
        setShowCustomerSuggestions(true);
      }
      return;
    }
    if (!productId) {
      toast.error("Please select a product first.");
      productSearchRef.current?.focus();
      return;
    }
    if (!godown) {
      toast.error("Please select a Godown!");
      godownInputRef.current?.focus();
      setShowGodownSuggestions(true);
      return;
    }
    if (!quantity || Number(quantity) <= 0) {
      toast.error("Please enter a valid quantity.");
      quantityInputRef.current?.focus();
      return;
    }
    if (transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (!rate || Number(rate) <= 0)) {
      toast.error("Please enter a valid rate.");
      rateInputRef.current?.focus();
      return;
    }
    const qtyVal = Number(quantity);
    const packingMult = getPackingMultiplier(packingType, activeProduct?.unit);
    const requiredStock = qtyVal * packingMult;

    const shouldEnforceStockCheck =
      transactionType !== "credit_note" &&
      (transactionType !== "quotation" || holdStock);

    if (shouldEnforceStockCheck && (availableStock <= 0 || availableStock + 1e-6 < requiredStock)) {
      if (activeProductHeldQty > 0) {
        const refs = Array.from(new Set(activeProductHoldingQuotations.map((h) => h.refNo))).join(", ");
        const totalInGdn = activeProduct?.godownStocks?.[godown] || 0;
        toast.error(
          `🔒 STOCK HELD BY QUOTATION (${refs}): "${activeProduct?.name}" has ${totalInGdn} ${activeProduct?.unit || "units"} in Godown ${godown}, but ${activeProductHeldQty} ${activeProduct?.unit || "units"} is ON HOLD. Available: ${availableStock} ${activeProduct?.unit || "units"} (Requested: ${requiredStock}). Cancel the quotation in Pull Quotation to release stock.`
        );
      } else {
        toast.error(`CANNOT BILL PRODUCT: "${activeProduct?.name}" only has ${availableStock} ${activeProduct?.unit || "units"} available in Godown ${godown}${itemExpiryDate ? ` for expiry date ${formatDDMMYYYY(itemExpiryDate)}` : ''}! (Requested: ${requiredStock} ${activeProduct?.unit || "units"}). Please update quantity or select another batch.`);
      }
      return;
    }
    const rateVal = (transactionType === "delivery_note" || transactionType === "stock_transfer") ? 0 : Number(rate);
    const gstVal = (transactionType === "delivery_note" || transactionType === "stock_transfer") ? 0 : gstPercent;
    const subTotalVal = qtyVal * rateVal;
    const taxVal = subTotalVal * (gstVal / 100);

    if (activeProduct && transactionType !== "delivery_note" && rateVal > 0 && activeProduct.buyPrice > 0 && rateVal < activeProduct.buyPrice) {
      const lossPerUnit = activeProduct.buyPrice - rateVal;
      toast.warning(`Low Price Alert: "${activeProduct.name}" selling rate (MVR ${rateVal}) is lower than buying cost (MVR ${activeProduct.buyPrice})! Loss: MVR ${lossPerUnit.toFixed(2)}/unit.`);
    }

    const chosenGodown = (!godown || godown === "1" || godown === "Godown 1") ? (companyGodownsList[0] || "A") : godown;
    const newItem: InvoiceItem = {
      productId,
      godown: chosenGodown,
      quantity: qtyVal,
      pricePerUnit: rateVal,
      gstPercent: gstVal,
      subTotal: subTotalVal,
      grandTotal: subTotalVal + taxVal,
      expiryDate: itemExpiryDate || getExactPurchaseExpiryDate(productId, godown, entries, activeProduct?.expiryDays) || undefined,
      packingType: packingType || undefined,
      unit: selectedUnit || activeProduct?.unit || "kg",
      buyPrice: activeProduct?.buyPrice || 0,
    };

    setCartItems(prev => [...prev, newItem]);
    
    // Clear item inputs and loop back to product search
    setProductId("");
    setProductSearch("");
    setGodown("");
    setQuantity("");
    setRate("");
    setItemExpiryDate("");
    setPackingType("");
    setShowSuggestions(false);
    toast.success(`${activeProduct?.name} added to cart.`);
    productSearchRef.current?.focus();
  };

  const handleRemoveItem = (index: number) => {
    setCartItems(prev => prev.filter((_, i) => i !== index));
    toast.info("Item removed from cart.");
  };

  const handleUpdateCartItem = (index: number, updates: Partial<InvoiceItem>) => {
    setCartItems(prev => {
      const copy = [...prev];
      const item = { ...copy[index], ...updates };
      
      if (updates.productId && updates.pricePerUnit === undefined) {
        const prod = products.find(p => p && p.id === updates.productId);
        if (prod) item.pricePerUnit = prod.sellPrice;
      }
      
      const subTotal = item.quantity * item.pricePerUnit;
      const tax = subTotal * (item.gstPercent / 100);
      item.subTotal = subTotal;
      item.grandTotal = subTotal + tax;

      copy[index] = item;
      return copy;
    });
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

  const handleSaveCustomer = async (custData: Omit<Customer, "id">): Promise<boolean> => {
    const newCust = await onAddCustomer(custData);
    if (newCust) {
      setSelectedCustomerId(newCust.id);
      setCustomerSearch(newCust.name);
      return true;
    }
    return false;
  };

  const handleSplitChange = (method: PaymentMethod, val: string) => {
    if (val === "") {
      setSplitPaymentInputs((prev) => ({ ...prev, [method]: "" }));
      return;
    }
    const sanitized = val.replace(/[^0-9.]/g, "");
    setSplitPaymentInputs((prev) => ({ ...prev, [method]: sanitized }));
  };

  const autofillSplit = (method: PaymentMethod) => {
    const remainder = computeAutofillSplitAmount(
      splitPayments,
      method,
      invoiceTotals.grandTotal
    );
    setSplitPaymentInputs((prev) => ({
      ...prev,
      [method]: remainder > 0 ? remainder.toFixed(2) : "",
    }));
  };

  const handleResetSplitPayments = () => {
    setSplitPaymentInputs({ ...EMPTY_SPLIT_PAYMENT_INPUTS });
  };

  const handleToggleSplitPayment = (nextSplit: boolean) => {
    setIsSplitPayment(nextSplit);
    if (!nextSplit) {
      setSplitPaymentInputs({ ...EMPTY_SPLIT_PAYMENT_INPUTS });
    }
  };

  const handleSelectCashSingleMethod = (method: PaymentMethod) => {
    setCashSingleMethod(method);
    setIsSplitPayment(false);
    setSplitPaymentInputs({ ...EMPTY_SPLIT_PAYMENT_INPUTS });
  };

  async function handleGenerateBill() {
    if (cartItems.length === 0) {
      toast.error("Cart is empty! Please add products.");
      productSearchRef.current?.focus();
      return;
    }

    // Validate out of stock & quotation held stock for outbound Sales features (and Quotations with Hold Stock enabled)
    const shouldEnforceBillStock =
      transactionType !== "credit_note" &&
      (transactionType !== "quotation" || holdStock);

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
        const availableUnheld = Math.max(0, gStock - heldQty);

        if (availableUnheld <= 0 || availableUnheld + 1e-6 < reqQty) {
          if (heldQty > 0) {
            const refs = Array.from(
              new Set(heldStockSummary.getHoldingQuotations(prod.id, itemGodown).map((h) => h.refNo))
            ).join(", ");
            toast.error(
              `🔒 CANNOT GENERATE ${transactionType === "quotation" ? "QUOTATION" : "BILL"}: "${prod.name}" has ${gStock} ${prod.unit || "units"} in Godown ${itemGodown}, but ${heldQty} is HELD by quotation(s) [${refs}]. Available: ${availableUnheld} ${prod.unit || "units"} (Required: ${reqQty}). Cancel the quotation in Pull Quotation to release stock.`
            );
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
      };

      const entry = await onAddEntry(payload);
      setSubmitting(false);
      if (entry) {
        toast.success(`Transferred ${cartItems.reduce((s, i) => s + i.quantity, 0)} units from Godown #${godown} to Godown #${transferToGodown}!`);
        setCartItems([]);
        setNote("");
        setSalesPerson("");
        setViewMode("history");
      }
      return;
    }

    if (!activeCustomer && !customerSearch.trim()) {
      toast.error("Please select or enter a Customer.");
      partnerInputRef.current?.focus();
      return;
    }

    const resolvedPayment = resolveBillingPayments({
      transactionType,
      paymentType,
      isSplitPayment,
      cashSingleMethod,
      splitPayments,
      grandTotal: invoiceTotals.grandTotal,
    });

    if (!resolvedPayment.isValid) {
      toast.error(resolvedPayment.error || "Invalid payment allocation.");
      return;
    }

    const { payments, effectivePaymentType, creditAmount, nonCreditPaidAmount, isPaid } = resolvedPayment;

    if (creditAmount > 0 && activeCustomer?.creditLimitAmount && Number(activeCustomer.creditLimitAmount) > 0) {
      if (creditAmount > Number(activeCustomer.creditLimitAmount)) {
        toast.warning(`Notice: Credit amount (MVR ${creditAmount.toFixed(2)}) exceeds customer credit limit (MVR ${Number(activeCustomer.creditLimitAmount).toFixed(2)})`);
      }
    }

    setSubmitting(true);
    const pulledQtn = quotationEntries.find(q => q && (q.id === selectedPullQuotationId || q.invoiceNo === selectedPullQuotationId));
    const pulledDN = (entries || []).find(d => d && (d.id === selectedPullDeliveryNoteId || d.invoiceNo === selectedPullDeliveryNoteId || d.invoiceNo === selectedPullDeliveryNoteNo));

    const quotationNoStr = pulledQtn ? (pulledQtn.invoiceNo || `QTN-${pulledQtn.id.slice(0, 6)}`) : undefined;
    const deliveryNoteNoStr = pulledDN ? (pulledDN.invoiceNo || `DN-${pulledDN.id.slice(0, 6)}`) : (selectedPullDeliveryNoteNo || undefined);

    const payload = {
      type: (transactionType === "credit_note" ? "in" : "out") as const,
      date,
      dueDate: creditAmount > 0 ? (dueDate || undefined) : undefined,
      partner: activeCustomer ? activeCustomer.name : customerSearch.trim(),
      salesPerson: salesPerson.trim() || undefined,
      note: note || (transactionType === "quotation" ? (holdStock ? "Sales Quotation (Stock Held)" : "Sales Quotation") : transactionType === "delivery_note" ? "Delivery Note" : transactionType === "credit_note" ? "Credit Note Return" : "Multi-product Sale"),
      paymentType: effectivePaymentType,
      partnerAddress: activeCustomer ? activeCustomer.address : "N/A",
      partnerPhone: activeCustomer ? activeCustomer.phone : "N/A",
      partnerGST: activeCustomer ? activeCustomer.gstNo : "URP",
      items: cartItems,
      subType: transactionType,
      payments,
      ...(transactionType === "billing"
        ? {
            paidAmount: nonCreditPaidAmount,
            isPaid,
          }
        : {}),
      quotationNo: quotationNoStr,
      pulledQuotationId: pulledQtn?.id || undefined,
      holdStock: transactionType === "quotation" ? holdStock : undefined,
      quotationStatus: transactionType === "quotation" ? ("active" as const) : undefined,
      deliveryNoteNo: deliveryNoteNoStr,
      subTotal: invoiceTotals.subTotal,
      grandTotal: invoiceTotals.grandTotal,
    };

    const entry = await onAddEntry(payload);
    setSubmitting(false);
    if (entry) {
      clearSalesForm();
      setViewMode("history");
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
              <Plus size={16} /> + New {transactionType === "billing" ? "Sales Bill" : transactionType === "quotation" ? "Quotation" : transactionType === "delivery_note" ? "Delivery Note" : transactionType === "stock_transfer" ? "Transfer Entry" : "Credit Note"} <span className="text-[10px] opacity-90 tabular-nums bg-primary/80 px-1.5 py-0.5 rounded border border-primary/25">[Alt + K]</span>
            </button>
          )}
        </div>

        {/* Analytics Visualizer Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
            <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">Total Invoices</span>
            <span className="text-2xl font-bold font-mono text-foreground">{salesHistoryEntries.length} Invoices</span>
          </div>

          <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
            <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">Cumulative Sales Value</span>
            <span className="text-2xl font-bold font-mono text-primary">
              MVR {totalHistoryRevenue.toLocaleString("en-US", { maximumFractionDigits: 2 })}
            </span>
          </div>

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
              placeholder="Search invoice #, customer name, notes..."
              className="w-full pl-9 pr-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Search size={14} className="absolute left-3 top-2.5 text-muted-foreground" />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
            <span className="text-[10px] tabular-nums text-muted-foreground uppercase">Payment Filter:</span>
            {(["all", "cash", "credit", "transfer", "card"] as const).map(mode => (
              <button
                key={mode}
                type="button"
                onClick={() => setHistoryPaymentFilter(mode)}
                className={`px-2.5 py-1 rounded-md text-[10px] tabular-nums font-bold capitalize border transition-all ${
                  historyPaymentFilter === mode
                    ? "bg-primary text-primary-foreground border-primary shadow-sm"
                    : "bg-secondary/40 text-muted-foreground border-border hover:bg-secondary"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        {/* History Table */}
        <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-sans">
              <thead className="bg-secondary/50 text-muted-foreground tabular-nums text-[10px] uppercase border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-semibold">Invoice #</th>
                  <th className="px-4 py-3 font-semibold">Billing Date</th>
                  <th className="px-4 py-3 font-semibold">Customer Account</th>
                  <th className="px-4 py-3 font-semibold text-left">Items / Products</th>
                  {transactionType !== "delivery_note" && (
                    <th className="px-4 py-3 font-semibold text-right">Grand Total (MVR)</th>
                  )}
                  <th className="px-4 py-3 font-semibold text-center">{transactionType === "delivery_note" ? "Delivery Status" : "Payment Mode"}</th>
                  {transactionType === "billing" && (
                    <th className="px-4 py-3 font-semibold text-center">Credit Pay</th>
                  )}
                  <th className="px-4 py-3 font-semibold text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {salesHistoryEntries.length === 0 ? (
                  <tr>
                    <td colSpan={transactionType === "delivery_note" ? 6 : transactionType === "billing" ? 8 : 7} className="px-4 py-8 text-center text-muted-foreground tabular-nums text-xs">
                      No sales history records found. Click "+ New Sales Bill" below to generate a bill.
                    </td>
                  </tr>
                ) : (
                  salesHistoryEntries.map(e => {
                    const amt = getStockEntryGrandTotal(e);
                    const itemsCount = e.items?.length || (e.quantity ? 1 : 0);
                    const dnFormattedNo = e.invoiceNo ? (e.invoiceNo.startsWith("DN") ? e.invoiceNo : `DN-${e.invoiceNo.replace(/^(INV|DLN|QTN)-?/, "")}`) : `DN-${e.id.slice(0, 6)}`;
                    const handleSelectEntryForEdit = () => {
                      if (e.items && e.items.length > 0) {
                        setCartItems(e.items);
                      } else if (e.productId && e.quantity) {
                        const subVal = (e.quantity || 0) * (e.pricePerUnit || 0);
                        setCartItems([{
                          productId: e.productId,
                          godown: e.godown || "A",
                          quantity: e.quantity,
                          pricePerUnit: e.pricePerUnit || 0,
                          gstPercent: 12,
                          subTotal: subVal,
                          grandTotal: subVal * 1.12,
                        }]);
                      }
                      const matchedCust = customers.find(c => c.name.toLowerCase().trim() === (e.partner || "").toLowerCase().trim());
                      if (matchedCust) {
                        setSelectedCustomerId(matchedCust.id);
                        setCustomerSearch(matchedCust.name);
                      } else if (e.partner) {
                        setCustomerSearch(e.partner);
                      }
                      if (e.date) setDate(e.date);
                      if (e.note) setNote(`Editing History Record #${e.invoiceNo || e.id.slice(0, 6)}: ${e.note}`);
                      setViewMode("new");
                      toast.success(`Re-opened Sales Record #${e.invoiceNo || e.id.slice(0, 6)} in Editable Console!`);
                    };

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
                          className={`${isReadOnlyAll ? "hover:bg-slate-500/10 transition-colors cursor-pointer" : "hover:bg-blue-500/10 dark:hover:bg-blue-950/30 transition-colors cursor-pointer group"} ${transactionType === "delivery_note" ? deliveryRowTint(e) : ""}`}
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
                        <td className="px-4 py-3 font-mono text-muted-foreground group-hover:text-foreground">
                          {formatDDMMYYYY(e.date)}
                        </td>
                        <td className="px-4 py-3 font-semibold text-foreground group-hover:text-primary group-hover:underline">
                          {e.partner || "Walk-in Customer"}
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
                        {transactionType !== "delivery_note" && (
                          <td className="px-4 py-3 text-right font-mono font-bold text-primary">
                            MVR {amt.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                          </td>
                        )}
                        {transactionType === "delivery_note" ? (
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
                                        ? `✓ ALL DELIVERED (${deliveredCount}/${totalItems})` 
                                        : isPartial 
                                          ? `PARTIAL (${deliveredCount}/${totalItems})` 
                                          : `✕ NOT DELIVERED (${deliveredCount}/${totalItems})`}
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
                                            {PAYMENT_METHOD_LABELS[p.method]} {p.amount.toFixed(0)}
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
                                    Due MVR {remainingAmt.toFixed(2)}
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
                                  debitAccount: "Petty Cash Account",
                                  creditAccount: e.partner || "Walk-in Customer",
                                  amount: Number(remainingAmt.toFixed(2)),
                                  mode: "cash" as const,
                                  referenceNo: refNo,
                                  narration: `Credit sales payment received from ${e.partner || "Customer"} against Invoice #${displayRef} (Bill Date: ${formatDDMMYYYY(e.date)} | Items: ${itemSummary} | Invoice Total: MVR ${amt.toFixed(2)}${paidAmt > 0 ? ` | Remaining: MVR ${remainingAmt.toFixed(2)}` : ""})`,
                                };
                                if (setActiveEditRecord) setActiveEditRecord(voucherPrefill);
                                if (setPage) setPage("vouchers-receipt");
                                toast.success(`Transferred Credit Invoice #${displayRef} (MVR ${remainingAmt.toFixed(2)}) to Receipt Voucher!`);
                              };

                              return (
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={handlePayCredit}
                                    className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-md text-[11px] tabular-nums font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer transition-all"
                                    title={`Pay Credit Invoice #${e.invoiceNo || e.id.slice(0, 6)} via Receipt Voucher (MVR ${remainingAmt.toFixed(2)})`}
                                  >
                                    <CreditCard size={12} /> Pay
                                  </button>
                                  {paidAmt > 0 && (
                                    <span className="text-[9px] tabular-nums text-amber-700 dark:text-amber-400 font-semibold">
                                      Bal: MVR {remainingAmt.toFixed(2)}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                        )}
                        <td className="px-4 py-3 text-center">
                          <div className="flex items-center justify-center gap-1.5 flex-wrap">
                            {!isReadOnlyAll && transactionType === "quotation" && !isQuotationCancelled(e) && !isQuotationBilled(e, usedQuotationRefs) && (
                              <>
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    if (setActiveEditRecord) setActiveEditRecord(e);
                                    if (setPage) setPage("sales-billing");
                                    toast.success(`Loaded Quotation #${e.invoiceNo || e.id.slice(0, 6)} into Sales Billing`);
                                  }}
                                  className="px-2 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded text-[11px] tabular-nums font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer"
                                  title="Convert Quotation to Sales Bill"
                                >
                                  <SlidersHorizontal size={11} /> To Bill
                                </button>
                                <button
                                  type="button"
                                  disabled={cancellingQuotation}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    handleCancelSelectedQuotation(e);
                                  }}
                                  className="px-2 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded text-[11px] tabular-nums font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer disabled:opacity-50"
                                  title={e.holdStock ? "Cancel quotation and release held stock" : "Cancel quotation"}
                                >
                                  <Ban size={11} /> Cancel QTN
                                </button>
                              </>
                            )}
                            {!isReadOnlyAll && transactionType === "delivery_note" && (
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  if (setActiveEditRecord) setActiveEditRecord(e);
                                  if (setPage) setPage("sales-billing");
                                  toast.success(`Loaded Delivery Note #${dnFormattedNo || e.invoiceNo || e.id.slice(0, 6)} into Sales Billing`);
                                }}
                                className="px-2 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded text-[11px] tabular-nums font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer"
                                title="Convert Delivery Note to Sales Bill"
                              >
                                <SlidersHorizontal size={11} /> To Bill
                              </button>
                            )}
                            {!isReadOnlyAll && (
                              <button
                                type="button"
                                onClick={(ev) => { ev.stopPropagation(); handleSelectEntryForEdit(); }}
                                className="px-2.5 py-1 bg-primary text-primary-foreground hover:bg-primary/90 rounded text-[11px] tabular-nums font-bold inline-flex items-center gap-1 shadow-sm"
                              >
                                Edit & Re-Save
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(ev) => { ev.stopPropagation(); onViewInvoice && onViewInvoice(e); }}
                              className="px-2.5 py-1 bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded text-[11px] tabular-nums font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer size={12} /> {isReadOnlyAll ? "View / Print" : "Print"}
                            </button>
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
                                className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white rounded text-[11px] tabular-nums font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer transition-all"
                                title="Completely remove record from system"
                              >
                                <Trash2 size={12} /> Delete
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
                            <td colSpan={7} className="p-0">
                              <div>
                                <DeliveryItemsTable
                                  entry={e}
                                  items={eItems}
                                  products={products}
                                  readOnly={isReadOnlyAll}
                                  verb="Delivered"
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
              className="px-6 py-3 bg-primary hover:bg-primary/90 text-white rounded-lg font-mono text-sm font-bold flex items-center gap-2 shadow-lg hover:shadow-xl transition-all cursor-pointer"
            >
              <Plus size={18} /> + Create New {transactionType === "billing" ? "Sales Bill" : transactionType === "quotation" ? "Quotation" : transactionType === "delivery_note" ? "Delivery Note" : transactionType === "stock_transfer" ? "Transfer Entry" : "Credit Note"} <span className="text-[11px] opacity-90 tabular-nums bg-primary/80 px-2 py-0.5 rounded border border-primary/25">[Alt + K]</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Navigation Bar with Back to History Button & AI PDF Reader */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border p-3 rounded-lg shadow-sm">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setViewMode("history")}
            className="px-3 py-1.5 bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5"
          >
            <ArrowLeft size={14} /> ← Back to {transactionType === "billing" ? "Sales" : transactionType === "quotation" ? "Quotations" : transactionType === "delivery_note" ? "Delivery Notes" : transactionType === "stock_transfer" ? "Stock Transfers" : "Credit Notes"} History <span className="text-[10px] opacity-80 tabular-nums bg-card px-1.5 py-0.5 rounded border border-border">[Alt + I / Ctrl + V]</span>
          </button>
          <span className="text-xs tabular-nums text-muted-foreground font-semibold hidden sm:inline">
            Active POS Console ({pageTitle})
          </span>
        </div>

          <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border shadow-inner">
            <button
              type="button"
              onClick={() => {
                setBillingUiMode("ui_3");
                localStorage.setItem("sales_billing_ui_mode", "ui_3");
                toast.info("Switched to UI 3: Widescreen POS Ribbon");
              }}
              className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all ${
                billingUiMode === "ui_3" ? "bg-primary text-white shadow-md font-bold" : "text-muted-foreground hover:bg-secondary/70"
              }`}
            >
              UI 3 (WIDESCREEN)
            </button>
            <button
              type="button"
              onClick={() => {
                setBillingUiMode("standard");
                localStorage.setItem("sales_billing_ui_mode", "standard");
                toast.info("Switched to UI 1: Standard Full Page");
              }}
              className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all ${
                billingUiMode === "standard" ? "bg-primary text-primary-foreground shadow-md" : "text-muted-foreground hover:bg-secondary/70"
              }`}
            >
              UI 1 (FULL)
            </button>
          </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              setOrderSlipInitialTab("image");
              setIsOrderSlipScannerOpen(true);
            }}
            className="flex-1 sm:flex-initial justify-center px-3 py-1.5 bg-primary text-white rounded-lg text-xs tabular-nums font-bold flex items-center gap-2 shadow-md hover:shadow-lg transition-all cursor-pointer"
            title="Scan order screenshot or handwritten order slip photo [Alt + S]"
          >
            <SlidersHorizontal size={14} className="shrink-0 text-yellow-300" />
            <span className="truncate">AI Order Slip Scanner</span>
            <span className="hidden sm:inline">[ALT + S]</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPdfModalOpen(true)}
            className="flex-1 sm:flex-initial justify-center px-3 py-1.5 bg-primary text-white rounded-lg text-xs tabular-nums font-bold flex items-center gap-2 shadow-md hover:shadow-lg transition-all cursor-pointer"
          >
            <SlidersHorizontal size={14} className="shrink-0 text-yellow-300" />
            <span className="truncate">AI PDF Invoice Reader</span>
          </button>
        </div>
      </div>

      {billingUiMode === "ui_3" ? (
        <div className="min-h-0 lg:h-[calc(100dvh-6.2rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-sm p-3 gap-2.5 font-sans text-foreground relative">
          
          {/* 1. TOP HEADER RIBBON: Customer Account or Inter-Company Stock Transfer Controls */}
          {transactionType === "stock_transfer" ? (
            <div className="bg-primary/10 border border-border p-3 rounded-lg space-y-2.5 flex-shrink-0 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Sender Company */}
                {/* Active Company Name */}
                <div className="flex-1 min-w-[200px]">
                  <span className="block text-[10px] tabular-nums text-primary font-bold mb-0.5 flex items-center gap-1">
                    COMPANY (ACTIVE LOCATION)
                  </span>
                  <div className="px-3 py-1.5 bg-card border border-border rounded-lg text-xs font-bold text-foreground flex items-center justify-between shadow-sm">
                    <span>{activeCompany.name}</span>
                    <span className="text-[9px] tabular-nums bg-primary/20 text-primary px-1.5 py-0.5 rounded font-bold">ACTIVE COMPANY</span>
                  </div>
                </div>

                {/* Source Godown (FROM) */}
                <div className="flex-1 min-w-[200px]">
                  <span className="block text-[10px] tabular-nums text-primary font-bold mb-0.5 flex items-center gap-1">
                    SOURCE GODOWN (FROM)
                  </span>
                  <select
                    value={godown}
                    onChange={e => setGodown(e.target.value as Godown)}
                    className="w-full px-3 py-1.5 border border-border focus:border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none shadow-sm cursor-pointer"
                  >
                    {getCompanyGodowns(localStorage.getItem("active_company_id") || activeCompanyId || "fb_evening").map(g => (
                      <option key={g} value={g}>
                        Godown #{g} (Source Hub)
                      </option>
                    ))}
                  </select>
                </div>

                {/* Arrow indicator */}
                <div className="hidden md:flex items-center text-primary font-bold text-lg pt-2">
                  ➔
                </div>

                {/* Destination Godown (TO) */}
                <div className="flex-1 min-w-[200px]">
                  <span className="block text-[10px] tabular-nums text-primary font-bold mb-0.5 flex items-center gap-1">
                    DESTINATION GODOWN (TO)
                  </span>
                  <select
                    value={transferToGodown}
                    onChange={e => setTransferToGodown(e.target.value)}
                    className="w-full px-3 py-1.5 border border-border focus:border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold cursor-pointer"
                  >
                    {getCompanyGodowns(localStorage.getItem("active_company_id") || activeCompanyId || "fb_evening").map(g => (
                      <option key={g} value={g} disabled={g === godown}>
                        Godown #{g} {g === godown ? "(Source Hub)" : "(Target Hub)"}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Transfer Date */}
                <div className="w-36">
                  <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-0.5">TRANSFER DATE</span>
                  <DDMMYYYYDateInput
                    inputRef={dateInputRef}
                    value={date}
                    onChange={setDate}
                    className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                  />
                </div>

                {/* Transfer Agent / Staff */}
                <div className="w-40">
                  <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-0.5">STAFF / DRIVER</span>
                  <input
                    ref={salesPersonInputRef}
                    type="text"
                    value={salesPerson}
                    onChange={e => setSalesPerson(e.target.value)}
                    placeholder="Driver / Staff name..."
                    className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-secondary/20 border border-border p-3 rounded-lg space-y-2.5 flex-shrink-0 shadow-sm">
              
              {/* Upper Row: Main Details */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Customer Search Box + Add Customer Button */}
                <div className="w-full sm:flex-1 sm:min-w-[260px] min-w-0">
                <div className="flex items-center justify-between mb-0.5">
                  <span className="text-[10px] tabular-nums text-muted-foreground font-bold flex items-center gap-1">
                    <User size={12} className="text-primary" /> CUSTOMER ACCOUNT [ALT + C]
                  </span>
                  {activeCustomer && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[9px] tabular-nums text-primary font-bold bg-primary/10 px-1.5 py-0.2 rounded border border-primary/25">
                        {activeCustomer.phone || activeCustomer.gstNo || "VERIFIED ACCOUNT"}
                      </span>
                      {activeCustomer.creditLimitDays ? (
                        <span className="text-[9px] tabular-nums font-bold text-amber-600 dark:text-amber-400 bg-amber-500/15 px-1.5 py-0.2 rounded border border-amber-500/30" title={`Credit Term: ${activeCustomer.creditLimitDays} Days`}>
                          {activeCustomer.creditLimitDays}d Credit Term
                        </span>
                      ) : null}
                      {activeCustomer.creditLimitAmount ? (
                        <span className="text-[9px] tabular-nums font-bold text-blue-600 dark:text-blue-400 bg-blue-500/15 px-1.5 py-0.2 rounded border border-blue-500/30" title={`Credit Limit Amount: MVR ${new Intl.NumberFormat("en-US").format(activeCustomer.creditLimitAmount)}`}>
                          Limit: MVR {new Intl.NumberFormat("en-US").format(activeCustomer.creditLimitAmount)}
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      ref={partnerInputRef}
                      value={customerSearch}
                      autoComplete="off"
                      onChange={e => {
                        const val = e.target.value;
                        setCustomerSearch(val);
                        setSelectedCustomerId("");
                        setShowCustomerSuggestions(true);
                      }}
                      onFocus={() => setShowCustomerSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowCustomerSuggestions(false), 200)}
                      onKeyDown={handleCustomerSearchKeyDown}
                      placeholder="Type customer name or phone to select..."
                      className="w-full pl-3 pr-8 py-1.5 border border-border focus:border-primary rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/30 shadow-sm"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => {
                        setShowCustomerSuggestions(!showCustomerSuggestions);
                        if (!showCustomerSuggestions && partnerInputRef.current) partnerInputRef.current.focus();
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                      title="Toggle Customer Options"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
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
                              {(c.creditLimitDays || c.creditLimitAmount) ? (
                                <span className="text-[9px] tabular-nums text-amber-600 dark:text-amber-400 font-medium">
                                  {c.creditLimitDays ? `${c.creditLimitDays} Days Credit` : ""}
                                  {c.creditLimitDays && c.creditLimitAmount ? " • " : ""}
                                  {c.creditLimitAmount ? `Limit: MVR ${new Intl.NumberFormat("en-US").format(c.creditLimitAmount)}` : ""}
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
                    className="px-2.5 py-1.5 bg-secondary border border-border rounded-lg text-xs hover:bg-secondary/80 flex items-center justify-center text-foreground font-bold"
                    title="Register New Customer"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>

              {/* Billing Date */}
              <div className="w-[calc(50%-0.35rem)] sm:w-36">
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
                  className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                />
              </div>

              {/* Credit Due Date (Conditional for Credit Payment) */}
              {paymentType === "credit" && (
                <div className="w-[calc(50%-0.35rem)] sm:w-40">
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
                <div className="relative">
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
                    onBlur={() => setTimeout(() => setShowSalesPersonSuggestions(false), 200)}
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
              {/* Payment Mode Selector (CASH & CREDIT ONLY) */}
              <div className="w-full sm:w-48">
                <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-0.5">PAYMENT MODE</span>
                <div className="h-9 grid grid-cols-2 gap-1 bg-background border border-border p-1 rounded-lg items-center">
                  <button
                    type="button"
                    onClick={() => setPaymentType("cash")}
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
                    onClick={() => {
                      setPaymentType("credit");
                      const creditDays = Number(activeCustomer?.creditLimitDays) || 0;
                      if (creditDays > 0) {
                        const calculated = addDaysToDate(date, creditDays);
                        setDueDate(calculated);
                        toast.info(`Credit Due Date auto-set to ${formatDDMMYYYY(calculated)} (${creditDays} days credit term)`);
                      }
                    }}
                    className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                      paymentType === "credit" 
                        ? "bg-amber-600 text-white border-amber-500 font-bold shadow" 
                        : "bg-card text-muted-foreground border-border hover:bg-secondary"
                    }`}
                  >
                    CREDIT
                  </button>
                </div>
              </div>

              {/* Credit Limit Amount Warning Banner */}
              {paymentType === "credit" && activeCustomer?.creditLimitAmount && invoiceTotals.grandTotal > activeCustomer.creditLimitAmount ? (
                <div className="w-full px-3 py-1.5 bg-amber-500/10 border border-amber-500/30 rounded-lg flex items-center justify-between text-xs tabular-nums text-amber-700 dark:text-amber-400">
                  <span className="font-bold flex items-center gap-1.5">
                    CREDIT LIMIT EXCEEDED: Bill total MVR {invoiceTotals.grandTotal.toFixed(2)} exceeds customer's credit limit of MVR {new Intl.NumberFormat("en-US").format(activeCustomer.creditLimitAmount)}!
                  </span>
                  <span className="font-bold text-[10px] bg-amber-500/20 px-2 py-0.5 rounded">
                    Over by MVR {(invoiceTotals.grandTotal - activeCustomer.creditLimitAmount).toFixed(2)}
                  </span>
                </div>
              ) : null}
            </div>

            {/* Lower Row: Hold Stock (Quotation), Pull Quotation + Cancel, Pull Delivery Note, Ledger Note */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/50 pt-2.5">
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
                    <span>HOLD THE STOCK: {holdStock ? "ON" : "OFF"}</span>
                  </button>
                  <span className="text-[10px] font-mono text-muted-foreground hidden lg:inline">
                    {holdStock
                      ? "Quoted products & qty will be held from other bills until billed or cancelled in Pull Quotation."
                      : "Quote only — stock will remain available for other bills."}
                  </span>
                </div>
              )}

              {transactionType === "billing" && (
                <>
                  {/* Pull Quotation Dropdown + Cancel Quotation Button */}
                  <div className="min-w-[290px]">
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="text-[10px] tabular-nums text-primary font-bold flex items-center gap-1">
                        <SlidersHorizontal size={11} /> PULL QUOTATION
                        {heldQuotationsCount > 0 && (
                          <span className="ml-1 px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[9px]">
                            🔒 {heldQuotationsCount} Held
                          </span>
                        )}
                      </span>
                      {selectedPullQuotationId && (
                        <button
                          type="button"
                          onClick={() => { setSelectedPullQuotationId(""); setCartItems([]); setCustomerSearch(""); setNote(""); toast.info("Cleared quotation."); }}
                          className="text-[9px] text-muted-foreground hover:text-foreground underline tabular-nums cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={selectedPullQuotationId}
                        onChange={e => handlePullQuotation(e.target.value)}
                        className="flex-1 min-w-[200px] px-2 py-1 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                      >
                        <option value="">-- Select Quotation ({quotationEntries.length}) --</option>
                        {quotationEntries.map(q => {
                          const qRef = q.invoiceNo || `QTN-${q.id.slice(0, 6)}`;
                          const amt = q.grandTotal || (q.subTotal ? q.subTotal * 1.12 : 0);
                          return (
                            <option key={q.id} value={q.id}>
                              #{qRef} | {q.partner} | MVR {amt.toFixed(0)}{q.holdStock ? " [🔒 HOLD]" : ""}
                            </option>
                          );
                        })}
                      </select>
                      <button
                        type="button"
                        disabled={cancellingQuotation}
                        onClick={() => handleCancelSelectedQuotation()}
                        className={`px-2.5 py-1 rounded-lg text-[11px] tabular-nums font-bold flex items-center gap-1 transition-all shrink-0 cursor-pointer border ${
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
                        <Ban size={12} /> Cancel Quotation
                      </button>
                    </div>
                    {selectedPulledQuotation?.holdStock && (
                      <div className="mt-1 text-[9.5px] tabular-nums font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1">
                        <Lock size={10} className="shrink-0" />
                        <span>Stock held by #{getQuotationRefNo(selectedPulledQuotation)} — bill now or click Cancel Quotation to release.</span>
                      </div>
                    )}
                  </div>

                  {/* Pull Delivery Note Dropdown */}
                  <div className="w-56">
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-[10px] tabular-nums text-blue-600 dark:text-blue-400 font-bold flex items-center gap-1">
                        <Truck size={11} /> PULL DELIVERY NOTE
                      </span>
                      {selectedPullDeliveryNoteId && (
                        <button
                          type="button"
                          onClick={() => { setSelectedPullDeliveryNoteId(""); setCartItems([]); setCustomerSearch(""); setNote(""); toast.info("Cleared delivery note."); }}
                          className="text-[9px] text-muted-foreground hover:text-foreground underline tabular-nums"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <select
                      value={selectedPullDeliveryNoteId}
                      onChange={e => handlePullDeliveryNote(e.target.value)}
                      className="w-full px-2 py-1 border border-blue-500/30 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                    >
                      <option value="">-- Select Delivery Note ({deliveryNoteEntries.length}) --</option>
                      {deliveryNoteEntries.map(d => {
                        const dRef = d.invoiceNo || `DN-${d.id.slice(0, 6)}`;
                        const amt = d.grandTotal || (d.subTotal ? d.subTotal * 1.12 : 0);
                        return (
                          <option key={d.id} value={d.id}>
                            #{dRef} | {d.partner} | MVR {amt.toFixed(0)}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  {/* AI Order Slip Scanner Button */}
                  <div>
                    <span className="block text-[10px] tabular-nums text-primary font-bold mb-0.5 flex items-center gap-1">
                      <SlidersHorizontal size={11} /> AI SLIP SCANNER
                    </span>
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
                </>
              )}

              {/* Ledger Note / Remarks Input */}
              <div className="w-full sm:flex-1 sm:min-w-[220px] min-w-0">
                <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-0.5">LEDGER NOTE / REMARKS</span>
                <input
                  ref={noteInputRef}
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="e.g. Customs ref, vessel info or remarks..."
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      productSearchRef.current?.focus();
                    }
                  }}
                  className="w-full px-2.5 py-1 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                />
              </div>

            </div>
          </div>
          )}

          {/* 2. HORIZONTAL POS SCANNER RIBBON (Full Width High-Speed Entry Row) */}
          <div className="bg-secondary/30 border border-border p-2 rounded-lg flex flex-wrap md:flex-nowrap items-end gap-1.5 shadow-sm flex-shrink-0 relative z-30">
            
            {/* Barcode & Product Search */}
            <div className="flex-1 min-w-[160px] shrink-1">
              <div className="flex items-center justify-between mb-0.5 gap-1.5 overflow-hidden">
                <span className="text-[10px] tabular-nums font-bold text-foreground flex items-center gap-1 whitespace-nowrap shrink-0">
                  <Activity size={12} className="text-primary shrink-0" /> SEARCH ITEM [CTRL+K]
                </span>
                {activeProduct && (
                  <div className="flex items-center gap-1 overflow-hidden whitespace-nowrap truncate text-[9px] tabular-nums">
                    {activeProduct.category && (
                      <span className="font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1 py-0.2 rounded border border-amber-500/20 shrink-0">
                        {activeProduct.category}
                      </span>
                    )}
                    <span className="text-primary font-bold truncate">
                      STOCK: {formatPackedStock(availableStock, packingType, activeProduct.unit).toUpperCase()}
                    </span>
                    {activeProductHeldQty > 0 && (
                      <span
                        className="font-bold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-1 py-0.2 rounded border border-amber-500/30 shrink-0"
                        title={`Held by quotation(s): ${Array.from(new Set(activeProductHoldingQuotations.map((h) => h.refNo))).join(", ")}`}
                      >
                        🔒 HELD: {activeProductHeldQty} {activeProduct.unit || "kg"}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div className="relative">
                <input
                  ref={productSearchRef}
                  value={productSearch}
                  autoComplete="off"
                  onChange={e => handleProductSearchChange(e.target.value)}
                  onFocus={e => { setShowSuggestions(true); e.target.select(); }}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                  onKeyDown={handleProductSearchKeyDown}
                  placeholder="Scan barcode or type item name..."
                  className="w-full pl-3 pr-8 py-2 border-2 border-primary/40 focus:border-primary rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/30 shadow-inner"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => {
                    setShowSuggestions(!showSuggestions);
                    if (!showSuggestions) productSearchRef.current?.focus();
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                  title="Toggle Dropdown Options"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
                {showSuggestions && suggestions.length > 0 && (
                  <div className="absolute left-0 mt-1 w-full max-h-56 overflow-y-auto bg-card border border-border rounded-lg shadow-2xl z-30 font-sans text-xs divide-y divide-border/40">
                    {suggestions.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => handleSelectSuggestion(item)}
                        className={`w-full text-left px-3.5 py-2 hover:bg-secondary/60 flex items-center justify-between ${idx === suggestionIdx ? 'bg-primary/15 font-bold' : ''}`}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <span className="font-bold text-foreground truncate">{item.displayName}</span>
                          <span className="text-[9px] tabular-nums font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20 flex-shrink-0">
                            GST {item.product.gstPercent ?? 0}%
                          </span>
                        </div>
                        {(() => {
                          const totalSt = item.product?.stock ?? 0;
                          const heldSt = heldStockSummary.getHeldQty(item.product.id);
                          const freeSt = Math.max(0, totalSt - heldSt);
                          return (
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <span className="tabular-nums text-[10px] text-primary font-bold bg-primary/10 px-1.5 py-0.5 rounded border border-primary/25">
                                {formatPackedStock(freeSt, item.packingType, item.product?.unit)}
                              </span>
                              {heldSt > 0 && (
                                <span className="tabular-nums text-[9.5px] text-amber-700 dark:text-amber-300 font-bold bg-amber-500/15 px-1.5 py-0.5 rounded border border-amber-500/30">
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
            <div className="w-44 xl:w-56 shrink-0 relative">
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
              <div className="relative">
                <input
                  ref={godownInputRef}
                  type="text"
                  value={godown ? `Godown ${godown}${itemExpiryDate ? ` [Exp: ${formatDDMMYYYY(itemExpiryDate)}]` : ''}` : ""}
                  onFocus={() => setShowGodownSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowGodownSuggestions(false), 200)}
                  onKeyDown={handleGodownKeyDown}
                  readOnly
                  placeholder="Select the Godown"
                  className="w-full h-9 pl-2.5 pr-7 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/30 shadow-sm"
                />
                <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />

                {showGodownSuggestions && (
                  <div className="absolute left-0 right-0 sm:right-auto mt-1 w-full sm:min-w-[300px] max-w-[calc(100vw-2rem)] max-h-64 overflow-y-auto bg-card border border-border rounded-lg shadow-2xl z-30 font-sans text-xs divide-y divide-border/40">
                    <div className="px-3 py-1.5 bg-secondary/50 text-[10px] tabular-nums font-bold text-muted-foreground flex justify-between items-center">
                      <span>Godown & Expiry (Earliest First)</span>
                      <span>Stock Qty</span>
                    </div>
                    {availableGodownBatches.length === 0 ? (
                      <div className="p-3 text-center text-muted-foreground tabular-nums text-[11px]">
                        No stock available in Godown Hub for this product
                      </div>
                    ) : (
                      availableGodownBatches.map((b, idx) => {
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
                              setShowGodownSuggestions(false);
                              quantityInputRef.current?.focus();
                            }}
                            className={`w-full text-left px-3 py-2 hover:bg-secondary/60 flex items-center justify-between gap-2 transition-colors ${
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
            <div className="w-16 xl:w-20 shrink-0">
              <span className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">QTY</span>
              <input
                ref={quantityInputRef}
                type="number"
                value={quantity}
                onChange={e => setQuantity(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (transactionType === "delivery_note" || transactionType === "stock_transfer") {
                      handleAddItem();
                    } else {
                      rateInputRef.current?.focus();
                    }
                  }
                }}
                placeholder="Qty..."
                className="w-full px-2 py-2 border border-border focus:border-primary rounded-lg bg-input-background text-foreground text-sm font-mono font-bold"
              />
            </div>
            {/* Unit Rate */}
            <div className="w-20 xl:w-24 shrink-0">
              <span className="block text-[10px] tabular-nums text-primary uppercase font-bold mb-0.5 truncate">RATE</span>
              <input
                ref={rateInputRef}
                type="number"
                value={rate}
                onChange={e => setRate(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddItem();
                  }
                }}
                placeholder="Rate..."
                className="w-full px-2 py-2 border border-border focus:border-primary rounded-lg bg-input-background text-foreground text-sm font-mono font-bold"
              />
            </div>

            {/* Total Rate (Qty × Unit Rate) */}
            <div className="w-24 xl:w-28 shrink-0">
              <span className="block text-[10px] tabular-nums text-primary uppercase font-bold mb-0.5 truncate">TOTAL</span>
              <input
                type="text"
                readOnly
                tabIndex={-1}
                value={((Number(quantity) || 0) * (Number(rate) || 0)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                placeholder="0.00"
                className="w-full px-2 py-2 border border-primary/25 rounded-lg bg-primary/10 text-primary text-sm font-mono font-extrabold cursor-default text-right shadow-inner"
                title="Total Rate = Quantity × Unit Rate"
              />
            </div>

          </div>

          {/* 3. CENTERPIECE: Widescreen Live Invoice Sheet Terminal (Full Width Table) */}
          <div className="flex-1 border border-border rounded-lg bg-card overflow-hidden flex flex-col min-h-0 shadow-sm">
            <div className="px-4 py-2 bg-secondary/40 border-b border-border flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-2">
                <ShoppingCart size={16} className="text-primary" />
                <span className="text-xs tabular-nums font-bold text-foreground">
                  WIDESCREEN INVOICE DISPATCH TERMINAL ({cartItems.length} ITEMS ADDED)
                </span>
              </div>
              {cartItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => { setCartItems([]); toast.info("Cleared all invoice items."); }}
                  className="text-[10px] tabular-nums text-red-500 hover:text-red-700 underline font-bold"
                >
                  Clear Sheet
                </button>
              )}
            </div>

            <div className="flex-1 overflow-auto p-1.5">
              <table className="w-full text-left text-xs font-sans">
                <thead className="bg-secondary/40 text-muted-foreground tabular-nums text-[10px] uppercase border-b border-border sticky top-0 z-10">
                  <tr>
                    <th className="px-3 py-2 font-bold text-center">LINE #</th>
                    <th className="px-4 py-2 font-bold">PRODUCT DESCRIPTION</th>
                    <th className="px-3 py-2 text-center font-bold">PACKING</th>
                    <th className="px-3 py-2 text-center font-bold">GODOWN</th>
                    <th className="px-4 py-2 text-right font-bold">QUANTITY</th>
                    <th className="px-4 py-2 text-right font-bold">UNIT RATE (MVR)</th>
                    <th className="px-3 py-2 text-right font-bold">TAX GST %</th>
                    <th className="px-3 py-2 text-center font-bold">EXPIRY</th>
                    <th className="px-4 py-2 text-right font-bold">GRAND TOTAL (MVR)</th>
                    <th className="px-3 py-2 text-center font-bold">ACTIONS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 font-mono">
                  {cartItems.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-16 text-center text-muted-foreground text-xs tabular-nums">
                        <div className="flex flex-col items-center gap-2">
                          <ShoppingCart size={32} className="opacity-30 text-primary" />
                          <span className="font-bold text-foreground text-sm">Widescreen Invoice Sheet Ready</span>
                          <span className="text-[11px] text-muted-foreground">Scan barcode or select product in top scanner ribbon and press Enter to dispatch.</span>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    cartItems.map((item, idx) => {
                      const prod = products.find(p => p && p.id === item.productId);
                      return (
                        <tr key={idx} className="hover:bg-secondary/30 transition-colors">
                          <td className="px-3 py-1.5 font-bold text-muted-foreground text-center">{idx + 1}</td>
                          <td className="px-4 py-1.5 font-bold text-foreground">{prod?.name || (item as any).productName || "Product Item"}</td>
                          <td className="px-3 py-1.5 text-center text-muted-foreground font-semibold">{item.packingType || "Standard"}</td>
                          <td className="px-3 py-1.5 text-center">
                            <select
                              value={item.godown}
                              onChange={e => handleUpdateCartItem(idx, { godown: e.target.value as Godown })}
                              className="tabular-nums font-bold text-xs bg-secondary/50 border border-border/80 rounded px-1.5 py-0.5 cursor-pointer text-foreground"
                            >
                              {Array.from(new Set([item.godown, ...companyGodownsList].filter(Boolean))).map(g => (
                                <option key={g} value={g}>Godown {g}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-bold text-foreground">
                            <div className="flex flex-col items-end">
                              <div className="flex items-center justify-end gap-1">
                                <input
                                  type="number"
                                  min="1"
                                  value={item.quantity}
                                  onChange={e => handleUpdateCartItem(idx, { quantity: Math.max(1, parseInt(e.target.value, 10) || 0) })}
                                  className="w-16 px-1.5 py-0.5 text-right tabular-nums font-bold bg-secondary/40 border border-border focus:bg-background rounded text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                                />
                                <span className="text-[10px] text-muted-foreground tabular-nums">{item.unit || "units"}</span>
                              </div>
                              {getPackingMultiplier(item.packingType, prod?.unit) > 1 && (
                                <span className="text-[9px] tabular-nums text-primary font-bold mt-0.5">
                                  (= {(item.quantity * getPackingMultiplier(item.packingType, prod?.unit)).toFixed(2).replace(/\.00$/, "")} {prod?.unit || "kg"})
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={item.pricePerUnit}
                              onChange={e => handleUpdateCartItem(idx, { pricePerUnit: Math.max(0, parseFloat(e.target.value) || 0) })}
                              className="w-20 px-1.5 py-0.5 text-right tabular-nums font-bold bg-secondary/40 border border-border focus:bg-background rounded text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                            />
                          </td>
                          <td className="px-3 py-1.5 text-center font-mono">
                            <select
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
                            </select>
                          </td>
                          <td className="px-3 py-1.5 text-center font-mono">
                            <DDMMYYYYDateInput
                              value={item.expiryDate || ""}
                              onChange={val => handleUpdateCartItem(idx, { expiryDate: val })}
                              className="w-24 px-1.5 py-0.5 text-center tabular-nums text-xs border border-border rounded bg-secondary/40"
                            />
                          </td>
                          <td className="px-4 py-1.5 text-right font-bold text-primary text-sm">MVR {item.grandTotal.toFixed(2)}</td>
                          <td className="px-3 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              className="text-red-500 hover:text-red-700 p-1 hover:bg-red-500/10 rounded transition-all"
                              title="Delete Line Item"
                            >
                              <Trash2 size={15} />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 3.5 MULTIPLE PAYMENT METHODS (ONLY IN SALES BILLING - CASH) */}
          {isCashSalesBilling && (
            <CashBillingPaymentPanel
              grandTotal={invoiceTotals.grandTotal}
              isSplitPayment={isSplitPayment}
              onToggleSplitPayment={handleToggleSplitPayment}
              cashSingleMethod={cashSingleMethod}
              onSelectSingleMethod={handleSelectCashSingleMethod}
              splitInputs={splitPaymentInputs}
              splitAmounts={splitPayments}
              onSplitInputChange={handleSplitChange}
              onAutofillMethod={autofillSplit}
              onResetSplit={handleResetSplitPayments}
              dueDate={dueDate}
              setDueDate={setDueDate}
              activeCustomer={activeCustomer}
              dueDateInputRef={dueDateInputRef}
              compact
            />
          )}

          {/* 4. FOOTER COMMAND DOCK (Executive Summary & Action Buttons) */}
          <div className="bg-secondary/30 border border-border p-3 rounded-lg flex-shrink-0 flex flex-wrap items-center justify-between gap-3 sm:gap-4 shadow-sm">
            
            {/* Summary Counters */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 sm:gap-8">
              <div>
                <span className="text-[9px] tabular-nums text-muted-foreground uppercase font-bold block">ITEMS DISPATCHED</span>
                <span className="text-base font-bold font-mono text-foreground">{cartItems.length} Line Items</span>
              </div>
              <div>
                <span className="text-[9px] tabular-nums text-muted-foreground uppercase font-bold block">SUB TOTAL</span>
                <span className="text-base font-bold font-mono text-foreground">MVR {invoiceTotals.subTotal.toFixed(2)}</span>
              </div>
              {/* DISCOUNT INPUT */}
              <div className="bg-primary/10 border border-primary/25 p-1 rounded-lg">
                <span className="text-[9px] tabular-nums text-primary uppercase font-bold block">DISCOUNT (-)</span>
                <div className="flex items-center gap-1 mt-0.5">
                  <input
                    type="text"
                    value={discountVal}
                    ref={discountInputRef} onChange={e => handleDiscountChange(e.target.value)} onKeyDown={handleDiscountKeyDown}
                    placeholder="0 or 10%"
                    className="w-20 px-1.5 py-0.5 border border-primary/25 rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => setDiscountType(prev => prev === "flat" ? "percent" : "flat")}
                    className={`px-1.5 py-0.5 text-[9px] tabular-nums font-bold rounded border transition-all ${
                      discountType === "percent" || (discountVal && discountVal.includes("%"))
                        ? "bg-primary text-white border-primary/25"
                        : "bg-card text-muted-foreground border-border"
                    }`}
                  >
                    {discountType === "percent" || (discountVal && discountVal.includes("%")) ? "%" : "FLAT"}
                  </button>
                  {invoiceTotals.discountAmount > 0 && (
                    <span className="text-xs font-bold text-primary tabular-nums">
                      -MVR {invoiceTotals.discountAmount.toFixed(2)}
                    </span>
                  )}
                </div>
              </div>
              <div>
                <span className="text-[9px] tabular-nums text-muted-foreground uppercase font-bold block">TAX GST (8%)</span>
                <span className="text-base font-bold font-mono text-muted-foreground">MVR {invoiceTotals.tax.toFixed(2)}</span>
              </div>
              
              {/* Grand Total / Total Qty Display */}
              <div className="w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 sm:border-l border-border sm:pl-5">
                <span className="text-[10px] tabular-nums text-primary uppercase font-extrabold block">
                  {transactionType === "stock_transfer" ? "TOTAL TRANSFER QTY" : transactionType === "delivery_note" ? "TOTAL DISPATCH QTY" : "NET GRAND TOTAL"}
                </span>
                <span className="text-2xl font-extrabold font-mono text-primary tracking-tight">
                  {transactionType === "stock_transfer" || transactionType === "delivery_note"
                    ? `${cartItems.reduce((s, i) => s + i.quantity, 0)} Units`
                    : `MVR ${invoiceTotals.grandTotal.toFixed(2)}`}
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => { setCartItems([]); toast.info("Cleared transfer sheet."); }}
                className="px-3.5 py-2 bg-secondary border border-border hover:bg-secondary/80 text-foreground rounded-lg text-xs tabular-nums font-bold transition-all"
              >
                CLEAR SHEET
              </button>

              <button
                type="button"
                onClick={handleGenerateBill}
                disabled={submitting}
                className={`flex-1 sm:flex-initial justify-center px-4 sm:px-6 py-2.5 text-white tabular-nums text-xs font-bold rounded-lg shadow-md flex items-center gap-2 transition-all transform active:scale-95 cursor-pointer ${
                  transactionType === "stock_transfer" ? "bg-primary hover:bg-primary/90" : "bg-primary hover:bg-primary/90"
                }`}
              >
                <CircleCheck size={18} className="shrink-0" /> <span>{transactionType === "stock_transfer" ? "EXECUTE STOCK TRANSFER" : "SAVE & EXECUTE INVOICE"}</span> <span className="hidden sm:inline text-[9px] opacity-90 tabular-nums bg-[#0d1410]/30 px-1.5 py-0.5 rounded text-white">[CTRL + ENTER]</span>
              </button>
            </div>

          </div>

        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        
        {/* Table & inputs - Full Width */}
        <div className="xl:col-span-12 space-y-4 min-h-[500px] flex flex-col">
          
          {/* Top Row: Invoice Header (left) & Total Panel (right) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-card border border-border p-4 rounded-lg shadow-sm">

            {/* Invoice Header Details */}
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] tabular-nums text-muted-foreground font-bold">Customer Account</label>
                  {activeCustomer && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {activeCustomer.creditLimitDays ? (
                        <span className="text-[9px] tabular-nums font-bold text-amber-600 dark:text-amber-400 bg-amber-500/15 px-1.5 py-0.2 rounded border border-amber-500/30" title={`Credit Term: ${activeCustomer.creditLimitDays} Days`}>
                          {activeCustomer.creditLimitDays}d Terms
                        </span>
                      ) : null}
                      {activeCustomer.creditLimitAmount ? (
                        <span className="text-[9px] tabular-nums font-bold text-blue-600 dark:text-blue-400 bg-blue-500/15 px-1.5 py-0.2 rounded border border-blue-500/30" title={`Credit Limit Amount: MVR ${new Intl.NumberFormat("en-US").format(activeCustomer.creditLimitAmount)}`}>
                          MVR {new Intl.NumberFormat("en-US").format(activeCustomer.creditLimitAmount)}
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      ref={partnerInputRef}
                      value={customerSearch}
                      autoComplete="off"
                      onChange={e => {
                        const val = e.target.value;
                        setCustomerSearch(val);
                        setSelectedCustomerId("");
                        setShowCustomerSuggestions(true);
                      }}
                      onFocus={() => setShowCustomerSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowCustomerSuggestions(false), 200)}
                      onKeyDown={handleCustomerSearchKeyDown}
                      placeholder="Type customer name..."
                      className="w-full pl-3 pr-8 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => {
                        setShowCustomerSuggestions(!showCustomerSuggestions);
                        if (!showCustomerSuggestions && partnerInputRef.current) partnerInputRef.current.focus();
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                      title="Toggle Customer Options"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                    {showCustomerSuggestions && customerSuggestions.length > 0 && (
                      <div className="absolute left-0 mt-1 min-w-[320px] sm:min-w-[420px] max-w-[500px] max-h-72 overflow-y-auto bg-card border border-border rounded-lg shadow-2xl z-30 font-sans text-xs divide-y divide-border/40">
                        {customerSuggestions.map((c, idx) => (
                          <button
                            key={c.id}
                            type="button"
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => handleSelectCustomer(c)}
                            className={`w-full text-left px-3.5 py-2.5 hover:bg-secondary/60 transition-colors flex flex-col gap-1 ${idx === customerSuggestionIdx ? 'bg-primary/15 font-bold' : ''}`}
                            data-active={idx === customerSuggestionIdx}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-sm text-foreground">{c.name}</span>
                              <span className="tabular-nums text-[10px] text-primary font-bold bg-primary/10 px-2 py-0.5 rounded border border-primary/20">{c.gstNo ? `GST: ${c.gstNo}` : "URP"}</span>
                            </div>
                            <div className="flex items-center gap-3 text-[11px] tabular-nums text-muted-foreground">
                              <span>{c.phone || "No phone"}</span>
                              <span className="truncate">{c.address || "No address"}</span>
                            </div>
                            {(c.creditLimitDays || c.creditLimitAmount) ? (
                              <div className="flex items-center gap-2 text-[10px] tabular-nums text-amber-600 dark:text-amber-400 font-semibold">
                                {c.creditLimitDays ? <span>Credit: {c.creditLimitDays} Days</span> : null}
                                {c.creditLimitAmount ? <span>Limit: MVR {new Intl.NumberFormat("en-US").format(c.creditLimitAmount)}</span> : null}
                              </div>
                            ) : null}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => { setIsModalOpen(true); setShowCustomerSuggestions(false); }}
                          className={`w-full text-left px-3.5 py-2.5 text-primary font-bold hover:bg-secondary/60 flex items-center justify-between ${customerSuggestionIdx === customerSuggestions.length ? 'bg-primary/15' : ''}`}
                          data-active={customerSuggestionIdx === customerSuggestions.length}
                        >
                          <span className="flex items-center gap-1.5"><Plus size={14} /> + Register New Customer</span>
                          <span className="tabular-nums text-[10px] text-muted-foreground">[Ctrl + C]</span>
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(true)}
                    className="px-2 py-1.5 bg-secondary border border-border rounded-lg text-xs hover:bg-secondary/80 flex items-center justify-center"
                    title="Add Customer"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">Billing Date</label>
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
                  className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div>
                <label className="block text-[10px] tabular-nums text-primary mb-1 font-bold flex items-center gap-1 whitespace-nowrap truncate">
                  <User size={12} className="text-primary shrink-0" />
                  <span className="truncate">Sales Person / Agent</span>
                </label>
                <div className="relative">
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
                    onBlur={() => setTimeout(() => setShowSalesPersonSuggestions(false), 200)}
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
                    className="w-full px-3 py-1.5 border border-primary/25 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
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

              {activeCustomer && (
                <div className="sm:col-span-3 p-2 bg-secondary/15 rounded-lg border text-[11px] flex justify-between items-center gap-4">
                  <div><span className="text-muted-foreground font-mono">Address: </span><span className="font-semibold">{activeCustomer.address || "N/A"}</span></div>
                  <div><span className="text-muted-foreground font-mono">GSTIN: </span><span className="font-mono text-primary font-bold">{activeCustomer.gstNo || "N/A"}</span></div>
                </div>
              )}

              {transactionType === "quotation" && (
                <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5">
                  <div className="flex items-center gap-2 text-xs font-mono">
                    {holdStock ? (
                      <Lock size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
                    ) : (
                      <Unlock size={15} className="text-muted-foreground shrink-0" />
                    )}
                    <div>
                      <span className="font-bold text-foreground uppercase tracking-wide">
                        Hold the Stock
                      </span>
                      <span className="text-muted-foreground ml-2 text-[11px]">
                        {holdStock
                          ? "Active — quoted products & qty will be locked from other billing until billed or cancelled in Pull Quotation."
                          : "Off — price quotation only (stock will not be held)."}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setHoldStock((prev) => {
                        const next = !prev;
                        toast.info(
                          next
                            ? "🔒 Hold the Stock ENABLED for this quotation."
                            : "🔓 Hold the Stock DISABLED for this quotation."
                        );
                        return next;
                      });
                    }}
                    className={`px-3 py-1 rounded-lg border text-xs font-mono font-bold transition-all cursor-pointer ${
                      holdStock
                        ? "bg-amber-600 hover:bg-amber-700 text-white border-amber-600 shadow-xs"
                        : "bg-secondary hover:bg-secondary/80 text-foreground border-border"
                    }`}
                  >
                    {holdStock ? "🔒 HOLD STOCK: ON" : "🔓 HOLD STOCK: OFF"}
                  </button>
                </div>
              )}

              {transactionType === "billing" ? (
                <>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold text-primary flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <SlidersHorizontal size={11} /> Pull Quotation
                        {heldQuotationsCount > 0 && (
                          <span className="ml-1 px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[9px]">
                            🔒 {heldQuotationsCount} Held
                          </span>
                        )}
                      </span>
                      {selectedPullQuotationId && (
                        <button
                          type="button"
                          onClick={() => { setSelectedPullQuotationId(""); setCartItems([]); setCustomerSearch(""); setNote(""); toast.info("Cleared quotation."); }}
                          className="text-[9px] text-muted-foreground hover:text-foreground underline tabular-nums font-normal cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </label>
                    <div className="flex items-center gap-2">
                      <select
                        value={selectedPullQuotationId}
                        onChange={e => handlePullQuotation(e.target.value)}
                        className="flex-1 px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                      >
                        <option value="">-- Select Quotation ({quotationEntries.length}) --</option>
                        {quotationEntries.map(q => {
                          const qRef = q.invoiceNo || `QTN-${q.id.slice(0, 6)}`;
                          const amt = q.grandTotal || (q.subTotal ? q.subTotal * 1.12 : 0);
                          return (
                            <option key={q.id} value={q.id}>
                              #{qRef} | {q.partner} | MVR {amt.toFixed(0)}{q.holdStock ? " [🔒 HOLD]" : ""}
                            </option>
                          );
                        })}
                      </select>
                      <button
                        type="button"
                        disabled={cancellingQuotation}
                        onClick={() => handleCancelSelectedQuotation()}
                        className={`px-3 py-1.5 rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5 transition-all shrink-0 cursor-pointer border ${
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
                        <Ban size={13} /> Cancel Quotation
                      </button>
                    </div>
                    {selectedPulledQuotation?.holdStock && (
                      <div className="mt-1 text-[10px] tabular-nums font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1">
                        <Lock size={10} className="shrink-0" />
                        <span>Stock held by #{getQuotationRefNo(selectedPulledQuotation)} — bill now or click Cancel Quotation to release held stock.</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold text-blue-600 flex items-center justify-between">
                      <span className="flex items-center gap-1"><Truck size={11} /> Pull Delivery Note</span>
                      {selectedPullDeliveryNoteId && (
                        <button
                          type="button"
                          onClick={() => { setSelectedPullDeliveryNoteId(""); setCartItems([]); setCustomerSearch(""); setNote(""); toast.info("Cleared delivery note."); }}
                          className="text-[9px] text-muted-foreground hover:text-foreground underline tabular-nums font-normal"
                        >
                          Clear
                        </button>
                      )}
                    </label>
                    <select
                      value={selectedPullDeliveryNoteId}
                      onChange={e => handlePullDeliveryNote(e.target.value)}
                      className="w-full px-3 py-1.5 border border-blue-500/30 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">-- Select Delivery Note ({deliveryNoteEntries.length}) --</option>
                      {deliveryNoteEntries.map(d => {
                        const dRef = d.invoiceNo || `DN-${d.id.slice(0, 6)}`;
                        const amt = d.grandTotal || (d.subTotal ? d.subTotal * 1.12 : 0);
                        return (
                          <option key={d.id} value={d.id}>
                            #{dRef} | {d.partner} | MVR {amt.toFixed(0)}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </>
              ) : null}

              <div>
                <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">Ledger Note</label>
                <input
                  ref={noteInputRef}
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="e.g. Customs ref or remarks"
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (paymentType === "credit" && dueDateInputRef.current) {
                        dueDateInputRef.current.focus();
                      } else {
                        productSearchRef.current?.focus();
                      }
                    }
                  }}
                  className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              {paymentType === "credit" && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] tabular-nums text-red-500 font-bold">Due Date (Credit)</label>
                    {activeCustomer?.creditLimitDays ? (
                      <span className="text-[9px] tabular-nums font-bold text-amber-600 dark:text-amber-400 bg-amber-500/15 px-1.5 py-0.5 rounded border border-amber-500/30" title={`Auto-calculated as Billing Date + ${activeCustomer.creditLimitDays} days`}>
                        +{activeCustomer.creditLimitDays} Days Limit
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
                        productSearchRef.current?.focus();
                      }
                    }}
                    className="w-full px-3 py-1.5 border border-red-200 rounded-lg bg-red-50/10 text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-red-400 font-semibold"
                  />
                </div>
              )}
            </div>

            {/* Live Total Display Panel */}
            <div className="bg-[#0d1410]/95 text-green-400 rounded-lg p-4 flex flex-col justify-between shadow-inner border border-gray-800 h-full min-h-[110px]">
              <div className="text-[10px] tabular-nums text-green-500 font-bold">
                {transactionType === "delivery_note" ? "TOTAL DISPATCH QTY" : "TOTAL AMOUNT"}
              </div>
              <div className="text-2xl md:text-3xl font-mono font-extrabold text-right tracking-tight select-all">
                {transactionType === "delivery_note"
                  ? `${cartItems.reduce((sum, item) => sum + item.quantity, 0)} Units`
                  : fmt(invoiceTotals.grandTotal)
                }
              </div>
              <div className="text-[9px] tabular-nums text-green-600 text-right uppercase">
                {cartItems.length} lines added
              </div>
            </div>
          </div>

          {/* Credit Limit Exceeded Warning in UI 1 */}
          {paymentType === "credit" && activeCustomer?.creditLimitAmount && invoiceTotals.grandTotal > activeCustomer.creditLimitAmount ? (
            <div className="px-4 py-2 bg-amber-500/10 border border-amber-500/30 rounded-lg flex items-center justify-between text-xs tabular-nums text-amber-700 dark:text-amber-400">
              <span className="font-bold flex items-center gap-1.5">
                CREDIT LIMIT EXCEEDED: Bill total MVR {invoiceTotals.grandTotal.toFixed(2)} exceeds customer's credit limit of MVR {new Intl.NumberFormat("en-US").format(activeCustomer.creditLimitAmount)}!
              </span>
              <span className="font-bold text-[10px] bg-amber-500/20 px-2 py-0.5 rounded">
                Over by MVR {(invoiceTotals.grandTotal - activeCustomer.creditLimitAmount).toFixed(2)}
              </span>
            </div>
          ) : null}

          {/* AI Text Order Importer Bar */}
            <div className="bg-secondary/50 border border-primary/25 p-3 rounded-lg shadow-sm flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-foreground">AI Text Order Importer</h4>
                  <p className="text-[11px] text-muted-foreground">Paste client messages or text orders to auto-fill cart &amp; customer</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setOrderSlipInitialTab("text");
                  setIsOrderSlipScannerOpen(true);
                }}
                className="px-3.5 py-1.5 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs tabular-nums font-extrabold shadow flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <SlidersHorizontal size={13} /> Paste Text Order
              </button>
            </div>

            {/* Product Quick-Add Row - NO SCROLLBAR, BIG SPACE */}
          <div className="bg-card border border-border p-4 rounded-lg shadow-sm space-y-3">
            <div className="text-[10px] tabular-nums text-muted-foreground font-bold border-b border-border/50 pb-1.5 flex justify-between items-center">
              <span>Add Line Item</span>
              <span className="text-[9px] text-muted-foreground font-normal">Use [Arrow Keys] + [Enter] to select & jump</span>
            </div>
            
            <form onSubmit={handleAddItem} className="flex flex-wrap md:flex-nowrap items-end gap-1.5 w-full text-xs tabular-nums pb-1 relative z-30">
              {/* Product Search Input */}
              <div className="flex-[3] min-w-[150px] relative">
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold truncate">1. Search Product</label>
                  {activeProduct && (
                    <div className="flex items-center gap-1.5">
                      {activeProduct.category && (
                        <span className="text-[9px] tabular-nums font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20">
                          {activeProduct.category}
                        </span>
                      )}
                      <span className="text-[9px] tabular-nums font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded border border-primary/25">
                        RATE: MVR {getProductRecordedSellPrice(activeProduct, packingType)}
                      </span>
                    </div>
                  )}
                </div>
                <input
                  ref={productSearchRef}
                  type="text"
                  value={productSearch}
                  autoComplete="off"
                  onFocus={e => { setShowSuggestions(true); e.target.select(); }}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                  onChange={e => handleProductSearchChange(e.target.value)}
                  onKeyDown={handleProductSearchKeyDown}
                  placeholder="Type product name (e.g. A)..."
                  className="w-full pl-3 pr-8 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-ring shadow-sm"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => {
                    setShowSuggestions(!showSuggestions);
                    if (!showSuggestions) productSearchRef.current?.focus();
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                  title="Toggle Dropdown Options"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
                {showSuggestions && suggestions.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1 max-h-64 overflow-y-auto bg-card border border-border rounded-lg shadow-2xl z-30 font-sans text-xs divide-y divide-border/40 min-w-[220px]">
                    {suggestions.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => handleSelectSuggestion(item)}
                        className={`w-full text-left px-3.5 py-2.5 hover:bg-secondary/70 transition-colors flex items-center justify-between gap-2 font-bold ${
                          idx === suggestionIdx ? 'bg-primary/20 font-extrabold text-primary' : 'text-foreground'
                        }`}
                        data-active={idx === suggestionIdx}
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="truncate font-bold text-foreground">{item.displayName}</span>
                          <span className="text-[9px] tabular-nums font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20 flex-shrink-0">
                            GST {item.product.gstPercent ?? 0}%
                          </span>
                        </div>
                        {(() => {
                          const totalSt = item.product?.stock ?? 0;
                          const heldSt = heldStockSummary.getHeldQty(item.product.id);
                          const freeSt = Math.max(0, totalSt - heldSt);
                          return (
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <span className="tabular-nums text-[10px] text-primary bg-primary/10 px-1.5 py-0.5 rounded border border-primary/25 font-bold">
                                {formatPackedStock(freeSt, item.packingType, item.product?.unit)}
                              </span>
                              {heldSt > 0 && (
                                <span className="tabular-nums text-[9.5px] text-amber-700 dark:text-amber-300 font-bold bg-amber-500/15 px-1.5 py-0.5 rounded border border-amber-500/30">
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

              {/* Godown & Expiry Batch Classification */}
              <div className="flex-[2] min-w-[130px] relative">
                <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 uppercase font-bold truncate">2. Godown & Expiry Batch</label>
                <div className="relative">
                  <input
                    ref={godownInputRef}
                    value={godown ? `Godown ${godown}${itemExpiryDate ? ` [Exp: ${formatDDMMYYYY(itemExpiryDate)}]` : ''}` : ""}
                    onFocus={() => setShowGodownSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowGodownSuggestions(false), 200)}
                    onKeyDown={handleGodownKeyDown}
                    readOnly
                    className="w-full pl-2.5 pr-7 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer font-semibold"
                  />
                  <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                  {showGodownSuggestions && (
                    <div className="absolute left-0 mt-1 min-w-[280px] max-w-[calc(100vw-2rem)] max-h-56 overflow-y-auto bg-card border border-border rounded-lg shadow-2xl z-30 font-sans text-xs divide-y divide-border/40">
                      <div className="px-3 py-1.5 bg-secondary/50 text-[10px] tabular-nums font-bold text-muted-foreground flex justify-between items-center">
                        <span>Godown & Expiry (Earliest First)</span>
                        <span>Stock Qty</span>
                      </div>
                      {availableGodownBatches.length === 0 ? (
                        <div className="p-3 text-center text-muted-foreground tabular-nums text-[11px]">
                          No stock available in Godown Hub for this product
                        </div>
                      ) : (
                        availableGodownBatches.map((b, idx) => {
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
                                setShowGodownSuggestions(false);
                                quantityInputRef.current?.focus();
                              }}
                              className={`w-full text-left px-3 py-2 hover:bg-secondary/60 flex items-center justify-between gap-2 transition-colors ${isActive ? 'bg-primary/15 font-bold text-primary' : ''}`}
                              data-active={isActive}
                            >
                              <div className="flex flex-col">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-foreground whitespace-nowrap">Godown {b.godown}</span>
                                  {isEarliest && (
                                    <span className="text-[9px] tabular-nums font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 px-1 py-0.2 rounded border border-amber-500/30">
                                      Earliest
                                    </span>
                                  )}
                                </div>
                                {b.expiryDate && (
                                  <span className="text-[10px] tabular-nums text-primary font-bold flex items-center gap-1 mt-0.5">
                                    Exp: {b.expiryDate} {b.daysRemaining !== undefined ? (b.daysRemaining <= 0 ? 'Expired' : `(${b.daysRemaining}d left)`) : ''}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-col items-end gap-0.5">
                                <span className="font-mono text-foreground text-[10.5px] bg-secondary/80 px-2 py-0.5 rounded border border-border font-bold">
                                  {b.availableQty} {activeProduct?.unit || "units"}
                                </span>
                                {(b.heldQty || 0) > 0 && (
                                  <span className="text-[9px] font-mono font-bold text-amber-700 dark:text-amber-300">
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
              <div className="flex-[1] min-w-[65px]">
                <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 uppercase font-bold truncate">3. Qty</label>
                <input
                  ref={quantityInputRef}
                  type="number"
                  min="1"
                  value={quantity}
                  onChange={e => setQuantity(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (transactionType === "delivery_note" || transactionType === "stock_transfer") {
                        handleAddItem();
                      } else {
                        rateInputRef.current?.focus();
                      }
                    }
                  }}
                  placeholder="Qty..."
                  className="w-full px-2 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-bold"
                />
              </div>

              {/* Rate & GST % Hidden on Delivery Note and Stock Transfer */}
              {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && (
                <>
                  {/* Rate */}
                  <div className="flex-[1] min-w-[75px]">
                    <div className="flex justify-between items-center mb-1">
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold truncate">4. Rate</label>
                    </div>
                    <input
                      ref={rateInputRef}
                      type="number"
                      step="0.01"
                      value={rate}
                      onChange={e => setRate(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddItem();
                        }
                      }}
                      placeholder={activeProduct ? `MVR ${activeProduct.sellPrice}` : "Rate"}
                      className="w-full px-2 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-bold"
                    />
                  </div>

                  {/* Total Rate (Qty × Rate) */}
                  <div className="flex-[1] min-w-[85px]">
                    <div className="flex justify-between items-center mb-1">
                      <label className="block text-[10px] tabular-nums text-primary uppercase font-bold truncate">5. Total Rate</label>
                    </div>
                    <input
                      type="text"
                      readOnly
                      tabIndex={-1}
                      value={((Number(quantity) || 0) * (Number(rate) || 0)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      placeholder="0.00"
                      className="w-full px-2 py-2 border border-primary/25 rounded-lg bg-primary/10 text-primary text-xs tabular-nums font-bold text-right cursor-default shadow-inner"
                      title="Total Rate = Quantity × Unit Rate"
                    />
                  </div>
                </>
              )}

              {/* Hidden submit button so pressing Enter still submits form */}
              <button type="submit" className="hidden" />
            </form>
          </div>

          {/* Cart Items Table */}
          <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden flex-1 flex flex-col">
            <div className="px-4 py-3 bg-secondary/20 border-b border-border flex justify-between items-center">
              <span className="text-[10px] tabular-nums text-muted-foreground font-bold">
                {transactionType === "stock_transfer" ? "Inter-Company Stock Transfer Sheet" : "Billing Items Ledger"}
              </span>
              <span className="text-[10px] tabular-nums text-muted-foreground">{cartItems.length} lines added</span>
            </div>
            
            <div className="overflow-x-auto flex-1 max-h-[300px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-secondary/10 border-b border-border text-[10px] tabular-nums text-muted-foreground">
                    <th className="px-4 py-2 text-center w-12">SI No</th>
                    <th className="px-4 py-2">Item Description</th>
                    <th className="px-4 py-2 text-center">Godown</th>
                    <th className="px-4 py-2 text-right">Quantity</th>
                    {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && <th className="px-4 py-2 text-right">Rate</th>}
                    {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && <th className="px-4 py-2 text-center">GST %</th>}
                    <th className="px-4 py-2 text-center">Expiry Date</th>
                    {transactionType !== "delivery_note" && transactionType !== "stock_transfer" && <th className="px-4 py-2 text-right">Total (MVR)</th>}
                    <th className="px-4 py-2 text-center w-16">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {cartItems.length === 0 ? (
                    <tr>
                      <td colSpan={(transactionType === "delivery_note" || transactionType === "stock_transfer") ? 6 : 9} className="px-4 py-8 text-center text-muted-foreground italic bg-secondary/5">
                        No items in the transfer sheet. Select a product and quantity above to transfer stock.
                      </td>
                    </tr>
                  ) : (
                    cartItems.map((item, idx) => {
                      const prod = products.find(p => p && p.id === item.productId);
                      return (
                        <tr key={idx} className="hover:bg-secondary/10 transition-colors">
                          <td className="px-2 py-1.5 text-center font-mono font-bold text-muted-foreground">{idx + 1}</td>
                          <td className="px-2 py-1.5">
                            <div className="flex flex-col gap-0.5">
                              <select
                                value={item.productId}
                                onChange={e => handleUpdateCartItem(idx, { productId: e.target.value })}
                                className="w-full bg-transparent font-semibold text-foreground text-xs focus:bg-background border border-transparent hover:border-border rounded px-1 py-0.5 focus:outline-none focus:ring-1 focus:ring-ring cursor-pointer"
                              >
                                {products.map(p => (
                                  <option key={p.id} value={p.id}>{p.name} ({p.category})</option>
                                ))}
                              </select>
                              {item.packingType && (
                                <span className="text-[9px] tabular-nums font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20 w-fit">
                                  {item.packingType}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <select
                              value={item.godown}
                              onChange={e => handleUpdateCartItem(idx, { godown: e.target.value as Godown })}
                              className="tabular-nums font-bold text-foreground text-xs bg-secondary/60 border border-border/80 hover:border-border rounded px-1.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-ring cursor-pointer"
                            >
                              {Array.from(new Set([item.godown, ...companyGodownsList].filter(Boolean))).map(g => (
                                <option key={g} value={g}>Godown {g}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <input
                                type="number"
                                min="1"
                                value={item.quantity}
                                onChange={e => handleUpdateCartItem(idx, { quantity: Math.max(1, parseInt(e.target.value, 10) || 0) })}
                                className="w-20 min-w-[75px] px-1.5 py-0.5 text-right tabular-nums font-bold bg-transparent border border-transparent hover:border-border focus:bg-background focus:border-border rounded text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                              />
                              <span className="text-[10px] text-muted-foreground tabular-nums">{prod?.unit || "units"}</span>
                            </div>
                          </td>
                          {transactionType !== "delivery_note" && (
                            <td className="px-2 py-1.5 text-right">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={item.pricePerUnit}
                                onChange={e => handleUpdateCartItem(idx, { pricePerUnit: Math.max(0, parseFloat(e.target.value) || 0) })}
                                className="w-20 px-1.5 py-0.5 text-right tabular-nums bg-transparent border border-transparent hover:border-border focus:bg-background focus:border-border rounded text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                              />
                            </td>
                          )}
                          {transactionType !== "delivery_note" && (
                            <td className="px-2 py-1.5 text-center">
                              <select
                                value={item.gstPercent !== undefined && item.gstPercent !== null ? item.gstPercent : (prod?.gstPercent ?? 0)}
                                onChange={e => handleUpdateCartItem(idx, { gstPercent: Number(e.target.value) })}
                                className="bg-transparent tabular-nums text-xs text-muted-foreground border border-transparent hover:border-border focus:bg-background rounded px-1 py-0.5 focus:outline-none focus:ring-1 focus:ring-ring cursor-pointer"
                              >
                                <option value="0">0% GST</option>
                                <option value="5">5% GST</option>
                                <option value="8">8% GST</option>
                                <option value="12">12% GST</option>
                                <option value="18">18% GST</option>
                                <option value="28">28% GST</option>
                              </select>
                            </td>
                          )}
                          {/* Expiry Date Column */}
                          <td className="px-2 py-1.5 text-center font-mono">
                            <DDMMYYYYDateInput
                              value={item.expiryDate || ""}
                              onChange={val => handleUpdateCartItem(idx, { expiryDate: val })}
                              className="w-24 px-1.5 py-0.5 text-center tabular-nums bg-transparent border border-transparent hover:border-border focus:bg-background rounded text-xs"
                            />
                          </td>
                          {/* Total (MVR) Column */}
                          {transactionType !== "delivery_note" && (
                            <td className="px-2 py-1.5 text-right font-mono font-bold text-foreground">
                              {item.grandTotal.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                            </td>
                          )}
                          {/* Action Column */}
                          <td className="px-2 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              className="p-1.5 hover:bg-red-500/10 rounded-lg text-red-500 hover:text-red-600 transition-colors"
                              title="Remove Item"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Multiple Payment Methods (ONLY in Sales Billing - Cash) */}
          {isCashSalesBilling && (
            <CashBillingPaymentPanel
              grandTotal={invoiceTotals.grandTotal}
              isSplitPayment={isSplitPayment}
              onToggleSplitPayment={handleToggleSplitPayment}
              cashSingleMethod={cashSingleMethod}
              onSelectSingleMethod={handleSelectCashSingleMethod}
              splitInputs={splitPaymentInputs}
              splitAmounts={splitPayments}
              onSplitInputChange={handleSplitChange}
              onAutofillMethod={autofillSplit}
              onResetSplit={handleResetSplitPayments}
              dueDate={dueDate}
              setDueDate={setDueDate}
              activeCustomer={activeCustomer}
              dueDateInputRef={dueDateInputRef}
            />
          )}

          {/* Bill Summary and Print Row */}
          <div className="bg-card border border-border p-4 rounded-lg shadow-sm flex flex-col md:flex-row justify-between items-center gap-4">
            {transactionType === "delivery_note" ? (
              <div className="grid grid-cols-2 gap-6 text-xs w-full md:w-auto">
                <div>
                  <span className="text-muted-foreground block text-[9px] tabular-nums mb-0.5">Total Line Items</span>
                  <span className="font-mono font-semibold text-foreground text-sm">
                    {cartItems.length} Items
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[9px] tabular-nums mb-0.5">Total Dispatch Units</span>
                  <span className="font-mono font-bold text-primary text-sm">
                    {cartItems.reduce((sum, item) => sum + item.quantity, 0)} Units
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-4 gap-4 text-xs w-full md:w-auto items-center">
                <div>
                  <span className="text-muted-foreground block text-[9px] tabular-nums mb-0.5">Subtotal</span>
                  <span className="font-mono font-semibold text-foreground text-sm">
                    {fmt(invoiceTotals.subTotal)}
                  </span>
                </div>
                {/* DISCOUNT INPUT */}
                <div className="bg-primary/10 border border-primary/25 p-1 rounded-lg">
                  <span className="text-primary block text-[9px] tabular-nums mb-0.5 font-bold">Discount (-)</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={discountVal}
                      ref={discountInputRef} onChange={e => handleDiscountChange(e.target.value)} onKeyDown={handleDiscountKeyDown}
                      placeholder="0 or 10%"
                      className="w-16 px-1.5 py-0.5 border border-primary/25 rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => setDiscountType(prev => prev === "flat" ? "percent" : "flat")}
                      className={`px-1.5 py-0.5 text-[9px] tabular-nums font-bold rounded border transition-all ${
                        discountType === "percent" || (discountVal && discountVal.includes("%"))
                          ? "bg-primary text-white border-primary/25"
                          : "bg-card text-muted-foreground border-border"
                      }`}
                    >
                      {discountType === "percent" || (discountVal && discountVal.includes("%")) ? "%" : "FLAT"}
                    </button>
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[9px] tabular-nums mb-0.5">Tax (GST)</span>
                  <span className="font-mono font-semibold text-foreground text-sm">
                    {fmt(invoiceTotals.tax)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[9px] tabular-nums mb-0.5">Grand Total</span>
                  <span className="font-mono font-bold text-primary text-sm">
                    {fmt(invoiceTotals.grandTotal)}
                  </span>
                </div>
              </div>
            )}

            <div className="flex gap-3 w-full md:w-auto">
              {cartItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCartItems([])}
                  className="px-4 py-2 border border-border hover:bg-secondary/40 text-muted-foreground hover:text-foreground text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5"
                >
                  <Trash2 size={13} /> Clear
                </button>
              )}
              <button
                type="button"
                onClick={handleGenerateBill}
                disabled={submitting || cartItems.length === 0}
                className="flex-1 md:flex-none px-6 py-2 bg-primary hover:bg-primary/90 disabled:bg-primary/50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg shadow-md flex items-center justify-center gap-1.5 transition-colors"
              >
                {submitting ? (
                  <>
                    <RefreshCw size={13} className="animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <Printer size={13} /> Generate & Print [Ctrl + Enter]
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Keyboard helper bar */}
          <div className="bg-secondary/20 border border-border p-3 rounded-lg flex items-center gap-3 text-xs text-muted-foreground no-print mt-auto">
            <Keyboard className="text-primary" size={16} />
            <div>
              <span className="font-semibold text-foreground">Shortcuts: </span>
              <span className="tabular-nums">
                Ctrl+J Customer | Ctrl+K Search Item | Enter Submit Line | Ctrl+D Remove Last | Ctrl+L Clear Cart | Ctrl+C Add Customer | Ctrl+Enter Post Bill
              </span>
            </div>
          </div>
        </div>

      </div>

      )}
      <AddPartnerModal isOpen={isModalOpen} onClose={handleCloseModal} onSave={handleSaveCustomer} type="Customer" />
      <AIPdfInvoiceModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        products={products}
        customers={customers}
        suppliers={suppliers}
        entries={entries}
        activeCompanyId={activeCompanyId}
        mode="sales"
        onApplyToCart={({ customerId, partyName, date: pdfDate, dueDate: pdfDueDate, paymentType: pdfPaymentType, notes, items }) => {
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
            if (transactionType === "billing" && (pdfPaymentType === "card" || pdfPaymentType === "transfer")) {
              setPaymentType("cash");
              setCashSingleMethod(pdfPaymentType);
            } else {
              setPaymentType(pdfPaymentType);
            }
          }
          if (notes) setNote(notes);
          if (items && items.length > 0) {
            setCartItems(prev => [...prev, ...items]);
          }
          setIsPdfModalOpen(false);
          toast.success(`AI PDF Reader extracted & added ${items.length} item(s) to Sales Cart!`);
        }}
      />
      <AIOrderSlipScannerModal
        isOpen={isOrderSlipScannerOpen}
        onClose={() => setIsOrderSlipScannerOpen(false)}
        initialTab={orderSlipInitialTab}
        products={products}
        customers={customers}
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
              if (transactionType === "billing" && (voicePayType === "card" || voicePayType === "transfer")) {
                setPaymentType("cash");
                setCashSingleMethod(voicePayType);
              } else {
                setPaymentType(voicePayType);
              }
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
      )}
    </div>
  );
}


export default SalesPage;
