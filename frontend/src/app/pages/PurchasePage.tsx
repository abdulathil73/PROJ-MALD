import React, { useState, useEffect, useMemo, useRef, Fragment } from "react";
import {
  Bar
} from "recharts";
import {
  Package, Sparkles, ChevronDown, Search, Plus, Check, Truck, RefreshCw, Printer, X, Trash2, Keyboard, Lock, User, Edit, Filter, CheckCircle2, Receipt, History, PackageCheck, Zap
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Category, Product, Customer, Supplier, InvoiceItem, StockEntry, Voucher, Analytics, ProductSuggestionItem } from "../types";
import { getPackingMultiplier, getProductRecordedBuyPrice, formatPackedStock } from "../packingUtils";
import {
  getCompanyGodowns, getStockEntryGrandTotal, ALL_GODOWNS, getBestGodownForProduct, fmt, getAvailableMasterUnits, getAvailableMasterCategories, getProductAllPackingTypes, expandProductsToPackingSuggestions, getAvailablePackingTypesForUnit, formatDDMMYYYY
} from "../utils/appUtils";
import {
  DDMMYYYYDateInput, Badge
} from "../components/SharedWidgets";
import AddPartnerModal from "../components/AddPartnerModal";
import VoiceBillingAssistant from "../components/VoiceBillingAssistant";
import AIPdfInvoiceModal from "../components/AIPdfInvoiceModal";

// ─── Purchase Billing Dashboard (Split Screen & Popup Details Flow) ────────────

function PurchasePage({ products = [], suppliers = [], customers = [], entries = [], activeCompanyId = "fb_evening", onAddEntry, onDeleteEntry, onAddSupplier, isInvoiceOpen, paymentType, setPaymentType, setPage, darkMode, setDarkMode, voiceHandlersRef, transactionType = "billing", activeEditRecord, setActiveEditRecord, onViewInvoice, onUpdateDeliveryStatus, viewMode: controlledViewMode, setViewMode: setControlledViewMode }: {
  activeCompanyId?: string;
  onDeleteEntry?: (id: string) => Promise<boolean>;
  onUpdateDeliveryStatus?: (id: string, status: "delivered" | "not_delivered" | "", targetGodown?: string, targetProductId?: string, targetItemIndex?: number) => void;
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
  voiceHandlersRef?: React.MutableRefObject<any>;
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
        toast.warning("🔒 All Companies view is READ-ONLY. Please switch to a specific company branch to create or edit records.");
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

  const companyGodownsList = useMemo(() => {
    const list = getCompanyGodowns(activeCompanyId || localStorage.getItem("active_company_id") || "fb_evening");
    return (list && list.length > 0) ? list : ALL_GODOWNS;
  }, [activeCompanyId]);

  useEffect(() => {
    if (activeCompanyId === "all") {
      setViewMode("history");
    }
    setPaymentType("cash");
  }, [transactionType, activeCompanyId]);


  const purchaseHistoryEntries = useMemo(() => {
    const filtered = (entries || []).filter(e => {
      if (transactionType === "billing") {
        // Strictly REQUIRE e.type === "in" (ONLY Purchase Bills!)
        if (e.type !== "in") return false;

        // Reject Purchase Orders
        if (e.subType === "purchase_order" || (e.invoiceNo && e.invoiceNo.startsWith("PO"))) return false;

        // Reject Goods Receive Notes (GRNs)
        if (e.subType === "grn" || e.subType === "purchase-grn" || e.subType === "purchase_grn" || (e.invoiceNo && e.invoiceNo.startsWith("GRN"))) return false;

        // Reject auto-generated GRN notes
        if (e.note && e.note.toLowerCase().includes("auto-generated goods receipt note")) return false;

        // Reject Debit Notes / Returns
        if (e.subType === "debit_note" || e.subType === "purchase_return" || (e.invoiceNo && (e.invoiceNo.startsWith("DN") || e.invoiceNo.startsWith("DRN")))) return false;

        // Reject Stock Transfers & Physical Adjustments
        if (e.subType === "stock_transfer" || e.subType === "physical_stock" || e.subType === "physical_adjustment") return false;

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
        return e.subType === "debit_note" || e.subType === "purchase_return" || (!!e.invoiceNo && (e.invoiceNo.startsWith("DN") || e.invoiceNo.startsWith("DRN")));
      }
      return e.type === "in";
    }).filter(e => {
      if (historyPaymentFilter !== "all" && e.paymentType !== historyPaymentFilter) {
        return false;
      }

      if (historySearch.trim()) {
        const q = historySearch.toLowerCase().trim();
        const invNo = (e.invoiceNo || e.id || "").toLowerCase();
        const supplier = (e.partner || "").toLowerCase();
        const noteText = (e.note || "").toLowerCase();
        const itemsText = (e.items || []).map(i => {
          const p = products.find(prod => prod && prod.id === i.productId);
          return (p?.name || "").toLowerCase();
        }).join(" ");
        return invNo.includes(q) || supplier.includes(q) || noteText.includes(q) || itemsText.includes(q);
      }

      return true;
    });

    // Deduplicate history records by invoiceNo / id so NO duplicates ever appear
    const seen = new Set<string>();
    const deduplicated: StockEntry[] = [];
    for (const item of filtered) {
      const key = (item.invoiceNo || item.id || "").toLowerCase().trim();
      if (!seen.has(key)) {
        seen.add(key);
        deduplicated.push(item);
      }
    }
    return deduplicated;
  }, [entries, transactionType, historyPaymentFilter, historySearch, products]);

  const totalHistoryAmount = useMemo(() => {
    return purchaseHistoryEntries.reduce((sum, e) => sum + getStockEntryGrandTotal(e), 0);
  }, [purchaseHistoryEntries]);

  const [selectedSupplierId, setSelectedSupplierId] = useState("");
  const [purchaseCurrency, setPurchaseCurrency] = useState<"USD" | "MVR">("MVR");
  const [usdToMvrRate, setUsdToMvrRate] = useState<number>(15.42);

  const currSymbol = purchaseCurrency === "USD" ? "$" : "MVR ";
  const fmt = (val: number) => `${currSymbol}${(val || 0).toLocaleString(purchaseCurrency === "USD" ? "en-US" : "en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const [purchasePerson, setPurchasePerson] = useState("");
  const [employeesList, setEmployeesList] = useState<{ id: string; employeeName?: string; username: string; role: string }[]>(() => {
    try {
      const raw = localStorage.getItem("master_users");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (err) {}
    return [
      { id: "usr-admin", employeeName: "System Administrator / Owner", username: "admin", role: "Admin" },
      { id: "usr-cashier", employeeName: "Ibrahim Cashier", username: "cashier", role: "Cashier" }
    ];
  });

  useEffect(() => {
    const loadUsers = () => {
      try {
        const raw = localStorage.getItem("master_users");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) setEmployeesList(parsed);
        }
      } catch (err) {
        console.error("Failed to load employees for purchase person datalist", err);
      }
    };
    loadUsers();
    window.addEventListener("focus", loadUsers);
    return () => window.removeEventListener("focus", loadUsers);
  }, []);

  const availablePurchasePersonsList = useMemo(() => {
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

  const [date, setDate] = useState(new Date().toISOString().split("T")[0]);
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().split("T")[0];
  });
  const [note, setNote] = useState("");
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState("");
  const [deliveryStatus, setDeliveryStatus] = useState<"delivered" | "not_delivered">("delivered");
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [purchaseUiMode, setPurchaseUiMode] = useState<"ui_3" | "standard">((): "ui_3" | "standard" => {
    const saved = localStorage.getItem("purchase_billing_ui_mode");
    if (saved === "standard" || saved === "ui_1") return "standard";
    return "ui_3";
  });
  
  // Cart Items State
  const [cartItems, setCartItems] = useState<InvoiceItem[]>([]);
  const [expandedHistoryRows, setExpandedHistoryRows] = useState<Record<string, boolean>>({});
  const toggleExpandRow = (id: string) => setExpandedHistoryRows(prev => ({ ...prev, [id]: !prev[id] }));

  // Pull Purchase Order & GRN State
  const [selectedPullPoId, setSelectedPullPoId] = useState("");
  const [selectedPullGrnId, setSelectedPullGrnId] = useState("");
  const [selectedPullGrnNo, setSelectedPullGrnNo] = useState("");




  const poEntries = useMemo(() => {
    // Collect all consumed/fulfilled PO keys from GRNs and Purchase Bills
    const consumedPoKeys = new Set<string>();

    (entries || []).forEach(en => {
      if (!en || en.type !== "in") return;
      const isGRN = en.subType === "grn" || en.subType === "purchase-grn" || en.subType === "purchase_grn" || (en.invoiceNo && en.invoiceNo.startsWith("GRN"));
      const isBill = en.subType === "billing" || en.subType === "purchase" || !en.subType;

      if (isGRN || isBill) {
        if ((en as any).poNo) {
          const raw = String((en as any).poNo).trim();
          const clean = raw.toLowerCase().replace(/^(po|bill|grn)-?/, "");
          consumedPoKeys.add(raw);
          consumedPoKeys.add(raw.toLowerCase());
          if (clean) consumedPoKeys.add(clean);
        }
        if (en.note) {
          const matches = en.note.match(/(?:Purchase Order|PO) #?([A-Za-z0-9\/\-\.]+)/gi);
          if (matches) {
            matches.forEach(m => {
              const cleaned = m.replace(/^(?:Purchase Order|PO) #?/i, "").trim();
              if (cleaned) {
                consumedPoKeys.add(cleaned);
                consumedPoKeys.add(cleaned.toLowerCase());
                consumedPoKeys.add(cleaned.toLowerCase().replace(/^(po|bill|grn)-?/, ""));
              }
            });
          }
        }
      }
    });

    return (entries || []).filter(e => {
      if (!e || e.type !== "in") return false;
      const isPO = e.subType === "purchase_order" || (e.invoiceNo && e.invoiceNo.startsWith("PO"));
      if (!isPO) return false;

      // If already marked fulfilled or billed
      if ((e as any).isBilled || (e as any).isFulfilled || (e as any).billedInvoiceNo || (e as any).fulfilledInGRN) {
        return false;
      }

      const pInv = (e.invoiceNo || "").trim();
      const pInvLower = pInv.toLowerCase();
      const pClean = pInvLower.replace(/^(po|bill|grn)-?/, "");
      const pId = (e.id || "").toLowerCase().trim();

      if (
        (pInv && consumedPoKeys.has(pInv)) ||
        (pInvLower && consumedPoKeys.has(pInvLower)) ||
        (pClean && consumedPoKeys.has(pClean)) ||
        (pId && consumedPoKeys.has(pId))
      ) {
        return false;
      }

      const isUsedByOther = (entries || []).some(other => {
        if (!other || other.id === e.id || other.type !== "in") return false;
        const otherIsGRN = other.subType === "grn" || other.subType === "purchase-grn" || other.subType === "purchase_grn" || (other.invoiceNo && other.invoiceNo.startsWith("GRN"));
        const otherIsBill = other.subType === "billing" || other.subType === "purchase" || !other.subType;
        if (!otherIsGRN && !otherIsBill) return false;

        const otherPoNo = (other.poNo || "").trim().toLowerCase();
        if (otherPoNo && (otherPoNo === pInvLower || otherPoNo === pId || (pClean && otherPoNo.includes(pClean)))) {
          return true;
        }
        return false;
      });

      return !isUsedByOther;
    });
  }, [entries]);

  const grnEntries = useMemo(() => {
    const usedGRNRefs = new Set<string>();

    (entries || []).forEach(en => {
      if (!en || en.type !== "in") return;
      const isPurchaseBill = en.subType === "billing" || en.subType === "purchase" || !en.subType;
      if (isPurchaseBill) {
        if (en.grnNo) {
          const raw = en.grnNo.trim();
          const clean = raw.toLowerCase().replace(/^(grn|bill|po)-?/, "");
          usedGRNRefs.add(raw);
          usedGRNRefs.add(raw.toLowerCase());
          if (clean) usedGRNRefs.add(clean);
        }
        if (en.note) {
          const matches = en.note.match(/(?:Goods Receipt Note|Goods Receive Note|GRN) #?([A-Za-z0-9\/\-\.]+)/gi);
          if (matches) {
            matches.forEach(m => {
              const cleaned = m.replace(/^(?:Goods Receipt Note|Goods Receive Note|GRN) #?/i, "").trim();
              if (cleaned) {
                usedGRNRefs.add(cleaned);
                usedGRNRefs.add(cleaned.toLowerCase());
                usedGRNRefs.add(cleaned.toLowerCase().replace(/^(grn|bill|po)-?/, ""));
              }
            });
          }
          const numMatches = en.note.match(/\d{5,}/g);
          if (numMatches) {
            numMatches.forEach(num => usedGRNRefs.add(num));
          }
        }
      }
    });

    return (entries || []).filter(e => {
      if (!e || e.type !== "in") return false;
      if ((e as any).isBilled || (e as any).billedInvoiceNo) return false;

      const isGRN = e.subType === "grn" || 
                    e.subType === "purchase-grn" || 
                    e.subType === "purchase_grn" || 
                    (e.invoiceNo && e.invoiceNo.startsWith("GRN")) || 
                    (e.note && (e.note.toLowerCase().includes("goods receipt note") || e.note.toLowerCase().includes("goods receive note")));
      if (!isGRN) return false;

      // Exclude auto-generated GRN entries created when posting direct Purchase Bills
      if (e.note && e.note.toLowerCase().includes("auto-generated")) return false;

      const eInv = (e.invoiceNo || "").trim();
      const eInvLower = eInv.toLowerCase();
      const eCleanNum = eInvLower.replace(/^(grn|bill|po)-?/, "");
      const eId = (e.id || "").toLowerCase();

      if (
        (eInv && usedGRNRefs.has(eInv)) ||
        (eInvLower && usedGRNRefs.has(eInvLower)) ||
        (eCleanNum && usedGRNRefs.has(eCleanNum)) ||
        (eId && usedGRNRefs.has(eId))
      ) {
        return false;
      }

      const hasConvertedBill = (entries || []).some(other => {
        if (!other || other.id === e.id || other.type !== "in") return false;
        const isPurchaseBill = other.subType === "billing" || other.subType === "purchase" || !other.subType;
        if (!isPurchaseBill) return false;

        const oGRN = (other.grnNo || "").toLowerCase().trim();
        const oGRNClean = oGRN.replace(/^(grn|bill|po)-?/, "");
        const oNote = (other.note || "").toLowerCase();

        if (
          (oGRN && (oGRN === eInvLower || oGRN === eId)) ||
          (oGRNClean && eCleanNum && oGRNClean === eCleanNum) ||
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

  const handlePullPo = (poId: string) => {
    setSelectedPullPoId(poId);
    setSelectedPullGrnId("");
    if (!poId) return;

    const po = poEntries.find(p => p && p.id === poId || p.invoiceNo === poId);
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

    const grn = (entries || []).find(g => g && (g.id === grnId || g.invoiceNo === grnId));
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

  // Product Fields state
  const [productId, setProductId] = useState("");
  const [godown, setGodown] = useState<Godown>("");
  const [selectedUnit, setSelectedUnit] = useState("kg");
  const [packingType, setPackingType] = useState("");
  const [quantity, setQuantity] = useState("");
  const [rate, setRate] = useState("");
  const [gstPercent, setGstPercent] = useState<number>(12);
  const [itemExpiryDate, setItemExpiryDate] = useState("");

  // Autocomplete Product Search
  const [productSearch, setProductSearch] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestionIdx, setSuggestionIdx] = useState(0);

  // Supplier autocomplete search state
  const [supplierSearch, setSupplierSearch] = useState("");
  const [showSupplierSuggestions, setShowSupplierSuggestions] = useState(false);
  const [supplierSuggestionIdx, setSupplierSuggestionIdx] = useState(0);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Split payment state
  const [isSplitPayment, setIsSplitPayment] = useState(false);
  const [splitPayments, setSplitPayments] = useState({ cash: 0, card: 0, transfer: 0, credit: 0 });

  const handleCloseModal = () => {
    setIsModalOpen(false);
  };

  // Focus Refs
  const categoryInputRef = useRef<HTMLInputElement>(null);
  const partnerInputRef = useRef<HTMLInputElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const purchasePersonInputRef = useRef<HTMLInputElement>(null);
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

  // Clear all Purchase form fields to ensure a completely clean form for new entries
  const clearPurchaseForm = () => {
    if (setActiveEditRecord) setActiveEditRecord(null);
    setCartItems([]);
    setProductId("");
    setProductSearch("");
    setQuantity("");
    setRate("");
    setNote("");
    setSupplierInvoiceNo("");
    setPurchasePerson("");
    setSelectedSupplierId("");
    setSupplierSearch("");
    setSelectedPullPoId("");
    setSelectedPullGrnId("");
    setSelectedPullGrnNo("");
    setDeliveryStatus("delivered");
    setSplitPayments({ cash: 0, card: 0, transfer: 0, credit: 0 });
    setIsSplitPayment(false);
  };

  const handleStartNew = () => {
    clearPurchaseForm();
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
      setCartItems(activeEditRecord.items.map(it => ({
        ...it,
        godown: (!it.godown || it.godown === "1" || it.godown === "Godown 1") ? (companyGodownsList[0] || "A") : it.godown
      })));
    } else if (activeEditRecord.productId && activeEditRecord.quantity) {
      const prod = products.find(p => p && p.id === activeEditRecord.productId);
      const subVal = (activeEditRecord.quantity || 0) * (activeEditRecord.pricePerUnit || prod?.buyPrice || 100);
      setCartItems([{
        productId: activeEditRecord.productId,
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
      setDeliveryStatus("delivered");
    }

    const isPo = activeEditRecord.subType === "purchase_order" || (activeEditRecord.invoiceNo && activeEditRecord.invoiceNo.startsWith("PO"));
    const isGrn = activeEditRecord.subType === "grn" || (activeEditRecord.invoiceNo && activeEditRecord.invoiceNo.startsWith("GRN"));
    const refStr = activeEditRecord.invoiceNo || (activeEditRecord.id ? `BILL-${activeEditRecord.id.slice(0, 6)}` : "");
    if (transactionType === "grn" && isPo) {
      setSelectedPullPoId(activeEditRecord.id);
      setSelectedPullGrnId("");
      setSelectedPullGrnNo("");
      setNote(`Received against Purchase Order #${refStr}`);
    } else if (transactionType === "billing" && isPo) {
      setSelectedPullPoId(activeEditRecord.id);
      setSelectedPullGrnId("");
      setSelectedPullGrnNo("");
      setNote(`Converted from Purchase Order #${refStr}`);
    } else if (transactionType === "billing" && isGrn) {
      setSelectedPullGrnId(activeEditRecord.id);
      setSelectedPullGrnNo(activeEditRecord.invoiceNo || "");
      setSelectedPullPoId("");
      setNote(`Invoiced from GRN #${refStr}`);
    } else {
      setNote(activeEditRecord.note ? `Re-opened: ${activeEditRecord.note}` : `Re-opened Purchase Record #${refStr}`);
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
      const calcBuy = getProductRecordedBuyPrice(activeProduct, pt);
      if (calcBuy > 0) {
        setRate(String(calcBuy));
      } else if (activeProduct.buyPrice) {
        setRate(String(activeProduct.buyPrice));
      }
    }
  };

  // Auto-focus supplier input and open dropdown suggestions when selecting/navigating to Purchase feature or returning from history
  useEffect(() => {
    if (viewMode === "new") {
      const focusFirstInput = () => {
        if (partnerInputRef.current) {
          partnerInputRef.current.focus();
          partnerInputRef.current.select();
          setShowSupplierSuggestions(false);
          toast.info(`👉 Please enter or select Supplier Vendor Name for ${pageTitle}`);
        } else if (productSearchRef.current) {
          productSearchRef.current.focus();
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
  }, [viewMode, transactionType, purchaseUiMode]);

  // Auto-scroll active suggestion into view
  useEffect(() => {
    const activeEl = document.querySelector("[data-active='true']");
    if (activeEl) {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }, [suggestionIdx, supplierSuggestionIdx, godownSuggestionIdx, packingSuggestionIdx]);

  const handleGodownKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!showGodownSuggestions) {
        setShowGodownSuggestions(true);
        setGodownSuggestionIdx(0);
      } else {
        setGodownSuggestionIdx(prev => Math.min(availableGodowns.length - 1, prev + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showGodownSuggestions) {
        setShowGodownSuggestions(true);
        setGodownSuggestionIdx(availableGodowns.length - 1);
      } else {
        setGodownSuggestionIdx(prev => Math.max(0, prev - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (showGodownSuggestions && availableGodowns.length > 0) {
        const selected = availableGodowns[godownSuggestionIdx];
        setGodown(selected);
        setShowGodownSuggestions(false);
        if (unitInputRef.current) unitInputRef.current.focus();
        else if (packingTypeInputRef.current) packingTypeInputRef.current.focus();
        else quantityInputRef.current?.focus();
      } else {
        if (unitInputRef.current) unitInputRef.current.focus();
        else if (packingTypeInputRef.current) packingTypeInputRef.current.focus();
        else quantityInputRef.current?.focus();
      }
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
      if (!showSupplierSuggestions) {
        setShowSupplierSuggestions(true);
        setSupplierSuggestionIdx(0);
      } else {
        setSupplierSuggestionIdx(prev => Math.min(supplierSuggestions.length, prev + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showSupplierSuggestions) {
        setShowSupplierSuggestions(true);
        setSupplierSuggestionIdx(Math.max(0, supplierSuggestions.length - 1));
      } else {
        setSupplierSuggestionIdx(prev => Math.max(0, prev - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (supplierSuggestions.length > 0) {
        if (supplierSuggestionIdx === supplierSuggestions.length) {
          setIsModalOpen(true);
          setShowSupplierSuggestions(false);
        } else {
          const selected = supplierSuggestions[supplierSuggestionIdx] || supplierSuggestions[0];
          if (selected) handleSelectSupplier(selected);
        }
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
    return suppliers.find(s => s && s.id === selectedSupplierId) || null;
  }, [selectedSupplierId, suppliers]);

  const availableGodowns = companyGodownsList;

  // Autocomplete suggestions (Shows all products on focus/blank, or matches starting/containing string)
  const suggestions = useMemo(() => {
    let rawList = products || [];
    if (selectedCategory && selectedCategory !== "ALL") {
      rawList = rawList.filter(p => (p.category || "").toLowerCase() === selectedCategory.toLowerCase());
    }
    const expanded = expandProductsToPackingSuggestions(rawList, true);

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

  // Autofill rate, GST % and godown on product change
  useEffect(() => {
    if (activeProduct) {
      const currentPacking = packingType || getProductAllPackingTypes(activeProduct)[0] || "";
      const calcBuy = getProductRecordedBuyPrice(activeProduct, currentPacking);
      setRate(String(calcBuy > 0 ? calcBuy : (activeProduct.buyPrice || 0)));
      if (activeProduct.unit) {
        setSelectedUnit(activeProduct.unit);
      }
      setGstPercent(activeProduct.gstPercent !== undefined && activeProduct.gstPercent !== null ? Number(activeProduct.gstPercent) : 0);
      const best = getBestGodownForProduct(activeProduct);
      setGodown(availableGodowns.includes(best) ? best : (availableGodowns[0] || best));
    } else if (availableGodowns.length > 0 && (!godown || !availableGodowns.includes(godown))) {
      setGodown(availableGodowns[0]);
    }
  }, [productId, availableGodowns]);

  // Global keyboard shortcuts listener
  useEffect(() => {
    const handleGlobalKeys = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "Enter") {
        e.preventDefault();
        handleGenerateBill();
      } else if (e.ctrlKey && (e.key === "c" || e.key === "C")) {
        e.preventDefault();
        setIsModalOpen(true);
      } else if (e.ctrlKey && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        productSearchRef.current?.focus();
      } else if (e.ctrlKey && (e.key === "j" || e.key === "J")) {
        e.preventDefault();
        partnerInputRef.current?.focus();
      } else if (e.ctrlKey && (e.key === "d" || e.key === "D")) {
        e.preventDefault();
        if (cartItems.length > 0) {
          handleRemoveItem(cartItems.length - 1);
        }
      } else if (e.ctrlKey && (e.key === "l" || e.key === "L")) {
        e.preventDefault();
        if (cartItems.length > 0) {
          setCartItems([]);
          toast.info("Acquisition cart cleared.");
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKeys);
    return () => window.removeEventListener("keydown", handleGlobalKeys);
  }, [cartItems, selectedSupplierId, date, note, activeSupplier, paymentType]);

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
        else if (unitInputRef.current) unitInputRef.current.focus();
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
    const calcRate = getProductRecordedBuyPrice(prod, selPacking);
    const selRate = ("rate" in item && item.rate && item.rate > 0)
      ? item.rate
      : (calcRate > 0 ? calcRate : (prod.buyPrice || 0));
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

    setGodown(getBestGodownForProduct(prod));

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

    // Focus godown selector next
    setTimeout(() => {
      if (godownInputRef.current) godownInputRef.current.focus();
      else if (packingTypeInputRef.current) packingTypeInputRef.current.focus();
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
    
    if (!selectedSupplierId && !supplierSearch.trim()) {
      toast.error("⚠️ Please select or enter Supplier Name first!");
      if (partnerInputRef.current) {
        partnerInputRef.current.focus();
        setShowSupplierSuggestions(true);
      }
      return;
    }
    if (!productId) {
      toast.error("Please select a product first.");
      productSearchRef.current?.focus();
      return;
    }
    if (!godown) {
      toast.error("⚠️ Please select a Godown!");
      godownInputRef.current?.focus();
      setShowGodownSuggestions(true);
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
    const rateVal = transactionType === "grn" ? Number(rate || activeProduct?.buyPrice || 0) : Number(rate);
    const gstVal = transactionType === "grn" ? 0 : gstPercent;
    const subTotalVal = qtyVal * rateVal;
    const taxVal = subTotalVal * (gstVal / 100);

    const chosenGodown = (!godown || godown === "1" || godown === "Godown 1") ? (companyGodownsList[0] || "A") : godown;
    const newItem: InvoiceItem = {
      productId,
      godown: chosenGodown,
      quantity: qtyVal,
      pricePerUnit: rateVal,
      gstPercent: gstVal,
      subTotal: subTotalVal,
      grandTotal: subTotalVal + taxVal,
      expiryDate: itemExpiryDate || undefined,
      packingType: packingType || undefined,
      unit: selectedUnit || activeProduct?.unit || "kg"
    };

    setCartItems(prev => [...prev, newItem]);
    
    // Clear inputs and loop back to product search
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
      
      if (updates.productId) {
        const prod = products.find(p => p && p.id === updates.productId);
        if (prod) {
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

    const payments = isSplitPayment
      ? [
          { method: "cash" as const, amount: Number(splitPayments.cash || 0) },
          { method: "card" as const, amount: Number(splitPayments.card || 0) },
          { method: "transfer" as const, amount: Number(splitPayments.transfer || 0) },
          { method: "credit" as const, amount: Number(splitPayments.credit || 0) },
        ].filter(p => p.amount > 0)
      : [
          { method: paymentType, amount: invoiceTotals.grandTotal }
        ];

    if (isSplitPayment) {
      const diff = Math.abs(totalAllocated - invoiceTotals.grandTotal);
      if (diff > 0.05) {
        toast.error(`Payment allocation mismatch! Total allocated: ${fmt(totalAllocated)}, Grand Total: ${fmt(invoiceTotals.grandTotal)}.`);
        return;
      }
    }

    setSubmitting(true);
    const pulledPo = poEntries.find(p => p && p.id === selectedPullPoId);
    const pulledGrn = (entries || []).find(g => g && (
      (selectedPullGrnId && (g.id === selectedPullGrnId || g.invoiceNo === selectedPullGrnId)) ||
      (selectedPullGrnNo && (g.invoiceNo === selectedPullGrnNo || g.invoiceNo === selectedPullGrnNo.replace(/^#/, "")))
    ));

    const poNoStr = pulledPo ? (pulledPo.invoiceNo || `PO-${pulledPo.id.slice(0, 6)}`) : (pulledGrn?.poNo || undefined);
    const rawGrnNo = pulledGrn ? (pulledGrn.invoiceNo || `GRN-${pulledGrn.id.slice(0, 6)}`) : (selectedPullGrnNo || undefined);
    const grnNoStr = rawGrnNo ? rawGrnNo.replace(/^#/, "").trim() : undefined;
    const isFromGrn = !!(selectedPullGrnId || selectedPullGrnNo || pulledGrn || (note && note.toLowerCase().includes("grn")));

    const payload = {
      type: (transactionType === "debit_note" ? "out" : "in") as const,
      date,
      dueDate: (isSplitPayment ? (splitPayments.credit > 0) : (paymentType === "credit")) ? (dueDate || undefined) : undefined,
      partner: activeSupplier ? activeSupplier.name : supplierSearch.trim(),
      salesPerson: purchasePerson.trim() || undefined,
      purchasePerson: purchasePerson.trim() || undefined,
      note: note || (transactionType === "purchase_order" ? "Purchase Order" : transactionType === "grn" ? "GRN Receive" : transactionType === "debit_note" ? "Debit Note Return" : "Multi-product Purchase"),
      paymentType: isSplitPayment 
        ? (splitPayments.credit > 0 ? "credit" as const : (splitPayments.cash > 0 ? "cash" as const : paymentType))
        : paymentType,
      partnerAddress: activeSupplier ? activeSupplier.address : "N/A",
      partnerPhone: activeSupplier ? activeSupplier.phone : "N/A",
      partnerGST: activeSupplier ? activeSupplier.gstNo : "URP",
      items: cartItems,
      subType: transactionType,
      payments,
      poNo: poNoStr,
      grnNo: grnNoStr,
      supplierInvoiceNo: cleanSuppInv || undefined,
      currency: purchaseCurrency,
      currencyRate: purchaseCurrency === "USD" ? usdToMvrRate : 1,
      deliveryStatus: (transactionType === "billing" || transactionType === "grn") ? deliveryStatus : undefined,
      pulledGrnId: selectedPullGrnId || pulledGrn?.id || undefined,
      pulledPoId: selectedPullPoId || undefined,
      isFromGrn,
    };

    const entry = await onAddEntry(payload);
    setSubmitting(false);
    if (entry) {
      clearPurchaseForm();
      partnerInputRef.current?.focus();
      setViewMode("history");
    }
  }

  // Sync voice assistant handlers globally
  useEffect(() => {
    if (voiceHandlersRef) {
      voiceHandlersRef.current = {
        type: "in",
        partners: suppliers,
        cartItems,
        setCartItems,
        setProductId,
        setProductSearch,
        setGodown,
        setQuantity,
        setRate,
        setSelectedPartnerId: setSelectedSupplierId,
        setPartnerSearch: setSupplierSearch,
        handleAddItem,
        handleGenerateBill,
        onRegisterPartner: async (name: string) => {
          return await onAddSupplier({ name, email: "auto@spiceroute.co", phone: "0000000000", address: "Registered via AI Voice", gstNo: "URP" });
        }
      };
    }
    return () => {
      if (voiceHandlersRef) {
        voiceHandlersRef.current = null;
      }
    };
  }, [cartItems, suppliers, productId, godown, quantity, rate, voiceHandlersRef]);

  const isReadOnlyAll = activeCompanyId === "all";

  if (viewMode === "history" || isReadOnlyAll) {
    return (
      <div className="space-y-4 font-sans text-foreground">
        {/* Header Bar with New Bill Button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card border border-border p-4 rounded-xl shadow-sm">
          <div>
            <h2 className="text-xl font-bold text-foreground font-serif tracking-tight flex items-center gap-2">
              <History size={20} className="text-rose-600" />
              {transactionType === "billing" ? "Purchase Invoices History" : transactionType === "purchase_order" ? "Purchase Orders History" : transactionType === "grn" ? "Goods Receipt Notes (GRN) History" : "Purchase Debit Notes History"}
            </h2>
            <p className="text-xs text-muted-foreground font-mono mt-0.5">
              Visualizing history of recorded {transactionType === "billing" ? "purchase bills and supplier transactions" : transactionType === "grn" ? "goods receipt notes (inward delivery stock)" : transactionType}
            </p>
          </div>
          {isReadOnlyAll ? (
            <div className="px-3 py-1.5 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-mono text-xs font-bold">
              <Lock size={14} /> READ-ONLY VIEW (ALL COMPANIES)
            </div>
          ) : (
            <button
              type="button"
              onClick={handleStartNew}
              className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-mono text-xs font-bold flex items-center gap-2 shadow-md hover:shadow-lg transition-all shrink-0 cursor-pointer"
            >
              <Plus size={16} /> + New {transactionType === "grn" ? "GRN" : transactionType === "purchase_order" ? "Purchase Order" : transactionType === "debit_note" ? "Debit Note" : "Purchase Bill"} <span className="text-[10px] opacity-90 font-mono bg-rose-800/80 px-1.5 py-0.5 rounded border border-rose-400/40">[Alt + K]</span>
            </button>
          )}
        </div>

        {/* Analytics Visualizer Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-card border border-border p-4 rounded-xl shadow-sm border-l-4 border-l-rose-500">
            <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest block mb-1 font-bold">Total Records</span>
            <span className="text-2xl font-bold font-mono text-foreground">{purchaseHistoryEntries.length} Records</span>
          </div>

          <div className="bg-card border border-border p-4 rounded-xl shadow-sm border-l-4 border-l-emerald-500">
            <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest block mb-1 font-bold">Cumulative Purchase Value</span>
            <span className="text-2xl font-bold font-mono text-emerald-600">
              Rf {totalHistoryAmount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="bg-card border border-border p-4 rounded-xl shadow-sm border-l-4 border-l-purple-500">
            <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest block mb-1 font-bold">Supplier Accounts</span>
            <span className="text-2xl font-bold font-mono text-foreground">{new Set(purchaseHistoryEntries.map(e => e.partner)).size} Accounts</span>
          </div>
        </div>

        {/* Search & Filter Control Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-card border border-border p-3 rounded-xl shadow-sm">
          <div className="relative w-full sm:w-80">
            <input
              type="text"
              value={historySearch}
              onChange={e => setHistorySearch(e.target.value)}
              placeholder="Search bill #, supplier name, notes..."
              className="w-full pl-9 pr-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Search size={14} className="absolute left-3 top-2.5 text-muted-foreground" />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
            <span className="text-[10px] font-mono text-muted-foreground uppercase">Payment Filter:</span>
            {(["all", "cash", "credit", "card", "transfer"] as const).map(mode => (
              <button
                key={mode}
                type="button"
                onClick={() => setHistoryPaymentFilter(mode)}
                className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold capitalize border transition-all cursor-pointer ${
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
        <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-sans">
              <thead className="bg-secondary/50 text-muted-foreground font-mono text-[10px] uppercase border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-semibold">Bill / Ref #</th>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Supplier Account</th>
                  <th className="px-4 py-3 font-semibold text-left">Items / Products</th>
                  {transactionType !== "grn" && (
                    <th className="px-4 py-3 font-semibold text-right">Grand Total (MVR / USD)</th>
                  )}
                  <th className="px-4 py-3 font-semibold text-center">{transactionType === "grn" ? "Delivery / Receipt Status" : "Payment Mode"}</th>
                  <th className="px-4 py-3 font-semibold text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {purchaseHistoryEntries.length === 0 ? (
                  <tr>
                    <td colSpan={transactionType === "grn" ? 6 : 7} className="px-4 py-8 text-center text-muted-foreground font-mono text-xs">
                      No purchase history records found. Click "+ New Purchase Bill" below to generate one.
                    </td>
                  </tr>
                ) : (
                  purchaseHistoryEntries.map(e => {
                    const amt = getStockEntryGrandTotal(e);
                    const itemsCount = e.items?.length || (e.quantity ? 1 : 0);
                    const grnFormattedNo = e.invoiceNo ? (e.invoiceNo.startsWith("GRN") ? e.invoiceNo : `GRN-${e.invoiceNo.replace(/^(BILL|INV|PO|GRN)-?/, "")}`) : `GRN-${e.id.slice(0, 6)}`;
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
                        setSupplierSearch(e.partner);
                        if (e.currency === "USD") {
                          setPurchaseCurrency("USD");
                        } else {
                          setPurchaseCurrency("MVR");
                        }
                      }
                      if (e.currencyRate) setUsdToMvrRate(e.currencyRate);
                      if (e.date) setDate(e.date);
                      if (e.note) setNote(`Editing History Record #${e.invoiceNo || e.id.slice(0, 6)}: ${e.note}`);
                      setViewMode("new");
                      toast.success(`✏️ Re-opened Purchase Record #${e.invoiceNo || e.id.slice(0, 6)} in 100% Mutable & Editable Console!`);
                    };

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
                          className="hover:bg-rose-500/10 dark:hover:bg-rose-950/30 transition-colors cursor-pointer group"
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
                            {!isReadOnlyAll && transactionType !== "grn" && "✏️ "}
                            {transactionType === "grn" && (
                              <span className="text-[10px] text-rose-500/70">{expandedHistoryRows[e.id] ? "▼" : "▶"}</span>
                            )}
                            #{transactionType === "grn" ? grnFormattedNo : (e.invoiceNo || `BILL-${e.id.slice(0, 6)}`)}
                          </button>
                          {transactionType === "grn" && (e.isBilled || e.billedInvoiceNo) && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30">
                              BILLED ({e.billedInvoiceNo || "PURCHASE"})
                            </span>
                          )}
                          {transactionType === "grn" && !e.isBilled && !e.billedInvoiceNo && e.note?.includes("Auto-generated") && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/30">
                              AUTO-GRN
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-muted-foreground group-hover:text-foreground">
                          {formatDDMMYYYY(e.date)}
                        </td>
                        <td className="px-4 py-3 font-semibold text-foreground group-hover:text-rose-600 group-hover:underline">
                          {e.partner || "Standard Supplier"}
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
                          <td className="px-4 py-3 text-right font-mono font-bold text-emerald-600">
                            {e.currency === "USD" 
                              ? `$${amt.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` 
                              : `Rf ${amt.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            }
                            {e.currency === "USD" && (
                              <div className="text-[10px] text-muted-foreground font-normal">
                                (≈ Rf {(amt * (e.currencyRate || 15.42)).toLocaleString("en-IN", { maximumFractionDigits: 2 })})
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
                                    className={`px-3 py-1 rounded-xl text-xs font-mono font-extrabold border shadow-xs flex items-center gap-1.5 cursor-pointer transition-all ${
                                      isAllDelivered
                                        ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30"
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
                                          ? `⚠️ PARTIAL (${deliveredCount}/${totalItems})` 
                                          : `✕ NOT DELIVERED (${deliveredCount}/${totalItems})`}
                                    </span>
                                    <span className="text-[10px]">{isExpanded ? "▲" : "▼"}</span>
                                  </button>
                                  <span className="text-[9px] font-mono text-muted-foreground font-semibold">
                                    {isExpanded ? "Click to collapse" : "Click to view products"}
                                  </span>
                                </div>
                              );
                            })()}
                          </td>
                        ) : (
                          <td className="px-4 py-3 text-center">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                              e.paymentType === "cash" ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/30" :
                              e.paymentType === "credit" ? "bg-amber-500/10 text-amber-600 border border-amber-500/30" :
                              "bg-blue-500/10 text-blue-600 border border-blue-500/30"
                            }`}>
                              {e.paymentType || "Cash"}
                            </span>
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
                                className="px-2 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded text-[11px] font-mono font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer"
                                title="Receive Goods (GRN) from this PO"
                              >
                                <Sparkles size={11} /> To GRN
                              </button>
                            )}
                            {!isReadOnlyAll && transactionType === "grn" && (
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  if (setActiveEditRecord) setActiveEditRecord(e);
                                  if (setPage) setPage("purchase-billing");
                                  toast.success(`Loaded GRN #${e.invoiceNo || e.id.slice(0, 6)} into Purchase Billing`);
                                }}
                                className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-mono font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer"
                                title="Convert GRN to Purchase Bill"
                              >
                                <Sparkles size={11} /> To Bill
                              </button>
                            )}
                            {!isReadOnlyAll && (
                              <button
                                type="button"
                                onClick={(ev) => { ev.stopPropagation(); handleSelectEntryForEdit(); }}
                                className="px-2.5 py-1 bg-primary text-primary-foreground hover:bg-primary/90 rounded text-[11px] font-mono font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer"
                              >
                                ✏️ Edit & Re-Save
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(ev) => { ev.stopPropagation(); onViewInvoice && onViewInvoice(e); }}
                              className="px-2.5 py-1 bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded text-[11px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer size={12} /> {isReadOnlyAll ? "View / Print" : "Print"}
                            </button>
                            {!isReadOnlyAll && (
                              <button
                                type="button"
                                onClick={async (ev) => {
                                  ev.stopPropagation();
                                  ev.preventDefault();
                                  const refNo = e.invoiceNo || `BILL-${e.id.slice(0, 6)}`;
                                  if (window.confirm(`Are you sure you want to completely delete record ${refNo} from the system?`)) {
                                    if (onDeleteEntry) {
                                      await onDeleteEntry(e.id);
                                    }
                                  }
                                }}
                                className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white rounded text-[11px] font-mono font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer transition-all"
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
                          <tr key={`${e.id}_expanded`} className="bg-rose-500/5 border-b border-rose-500/20 font-mono">
                            <td colSpan={7} className="p-3">
                              <div className="bg-card border border-border/80 p-3.5 rounded-xl shadow-md space-y-3">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                                  <div>
                                    <div className="text-xs font-bold text-foreground flex items-center gap-2">
                                      <Package size={15} className="text-rose-500" />
                                      <span>Product-Wise Goods Receipt Status (#{grnFormattedNo})</span>
                                      <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-rose-500/10 text-rose-500">
                                        {deliveredCount} of {totalCount} Received / Delivered
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-muted-foreground font-sans mt-0.5">
                                      Set delivery/receipt status individually for each product in this GRN. Stock will update automatically.
                                    </p>
                                  </div>
                                  {!isReadOnlyAll && totalCount > 1 && (
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={(ev) => {
                                          ev.stopPropagation();
                                          if (onUpdateDeliveryStatus) onUpdateDeliveryStatus(e.id, "delivered");
                                        }}
                                        className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer transition-all"
                                        title="Mark all items delivered"
                                      >
                                        ✓ Mark All Delivered
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(ev) => {
                                          ev.stopPropagation();
                                          if (onUpdateDeliveryStatus) onUpdateDeliveryStatus(e.id, "not_delivered");
                                        }}
                                        className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-red-600 hover:bg-red-700 text-white shadow-xs cursor-pointer transition-all"
                                        title="Mark all items not delivered"
                                      >
                                        ✕ Mark All Not Delivered
                                      </button>
                                    </div>
                                  )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                  {eItems.map((item, idx) => {
                                    const prodObj = products.find(p => p && p.id === item.productId);
                                    const prodName = item.productName || prodObj?.name || "Product";
                                    const itemGdn = item.godown || e.godown || "A";
                                    const itemSt = item.deliveryStatus || e.productDeliveryStatus?.[`${idx}`] || e.productDeliveryStatus?.[`${item.productId}_${idx}`] || e.productDeliveryStatus?.[item.productId] || e.godownDeliveryStatus?.[itemGdn] || e.deliveryStatus || "not_delivered";
                                    const isDelivered = itemSt === "delivered";

                                    return (
                                      <div 
                                        key={`${item.productId}_${idx}`} 
                                        className={`p-3 rounded-lg border transition-all ${
                                          isDelivered 
                                            ? "bg-emerald-500/5 border-emerald-500/30" 
                                            : "bg-secondary/40 border-border"
                                        }`}
                                      >
                                        <div className="flex items-start justify-between gap-2 mb-2">
                                          <div className="min-w-0">
                                            <div className="font-bold text-xs text-foreground truncate" title={prodName}>
                                              {prodName}
                                            </div>
                                            <div className="text-[10px] text-muted-foreground flex items-center gap-1.5 mt-0.5">
                                              <span className="font-bold text-foreground">
                                                Qty: {item.quantity} {item.packingType || prodObj?.unit || "units"}
                                              </span>
                                              <span>•</span>
                                              <span className="px-1.5 py-0.2 bg-secondary rounded border border-border font-mono text-[9px]">
                                                Godown: {itemGdn}
                                              </span>
                                            </div>
                                          </div>
                                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                            isDelivered 
                                              ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40" 
                                              : "bg-red-500/20 text-red-700 dark:text-red-300 border border-red-500/40"
                                          }`}>
                                            {isDelivered ? "✓ Delivered" : "✕ Not Delivered"}
                                          </span>
                                        </div>

                                        {!isReadOnlyAll && (
                                          <div className="flex items-center gap-2 pt-2 border-t border-border/40">
                                            <button
                                              type="button"
                                              onClick={(ev) => {
                                                ev.stopPropagation();
                                                if (onUpdateDeliveryStatus) {
                                                  onUpdateDeliveryStatus(e.id, "delivered", itemGdn, item.productId, idx);
                                                }
                                              }}
                                              className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer shadow-xs ${
                                                isDelivered
                                                  ? "bg-emerald-600 text-white ring-2 ring-emerald-500/50"
                                                  : "bg-secondary hover:bg-emerald-600/20 text-foreground border border-border hover:border-emerald-500/40"
                                              }`}
                                            >
                                              ✓ Delivered
                                            </button>
                                            <button
                                              type="button"
                                              onClick={(ev) => {
                                                ev.stopPropagation();
                                                if (onUpdateDeliveryStatus) {
                                                  onUpdateDeliveryStatus(e.id, "not_delivered", itemGdn, item.productId, idx);
                                                }
                                              }}
                                              className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer shadow-xs ${
                                                !isDelivered
                                                  ? "bg-red-600 text-white ring-2 ring-red-500/50"
                                                  : "bg-secondary hover:bg-red-600/20 text-foreground border border-border hover:border-red-500/40"
                                              }`}
                                            >
                                              ✕ Not Delivered
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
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
              className="px-6 py-3 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-mono text-sm font-bold flex items-center gap-2 shadow-lg hover:shadow-xl transition-all cursor-pointer"
            >
              <Plus size={18} /> + Create New {transactionType === "grn" ? "GRN" : transactionType === "purchase_order" ? "Purchase Order" : transactionType === "debit_note" ? "Debit Note" : "Purchase Bill"} <span className="text-[11px] opacity-90 font-mono bg-rose-800/80 px-2 py-0.5 rounded border border-rose-400/40">[Alt + K]</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Navigation Bar with UI Mode Toggles & AI PDF Reader */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border p-3 rounded-xl shadow-sm">
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono text-foreground font-bold pl-2">
            📦 Purchase POS Console ({pageTitle})
          </span>
          <button
            type="button"
            onClick={() => {
              if (viewMode === "history") {
                handleStartNew();
              } else {
                setViewMode("history");
              }
            }}
            className={`px-3 py-1 rounded-lg text-xs font-mono font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer ${
              viewMode === "history"
                ? "bg-rose-600 text-white shadow-md font-bold"
                : "bg-secondary hover:bg-secondary/80 text-foreground border border-border"
            }`}
          >
            <History size={14} />
            {viewMode === "history" 
              ? (transactionType === "grn" ? "← Create New GRN [Alt+K]" : transactionType === "purchase_order" ? "← Create New PO [Alt+K]" : transactionType === "debit_note" ? "← Create New Debit Note [Alt+K]" : "← Create New Bill [Alt+K]") 
              : (transactionType === "grn" ? "📜 GRN History [Ctrl+V]" : transactionType === "purchase_order" ? "📜 PO History [Ctrl+V]" : transactionType === "debit_note" ? "📜 Debit Notes History [Ctrl+V]" : "📜 Purchase Billing History [Ctrl+V]")}
          </button>
        </div>

        <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-xl border border-border shadow-inner">
          <button
            type="button"
            onClick={() => {
              setPurchaseUiMode("ui_3");
              localStorage.setItem("purchase_billing_ui_mode", "ui_3");
              toast.info("Switched to UI 3: Widescreen POS Ribbon");
            }}
            className={`px-3 py-1 rounded-lg text-xs font-mono font-bold transition-all ${
              purchaseUiMode === "ui_3" ? "bg-rose-600 text-white shadow-md font-bold" : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            ⚡ UI 3 (WIDESCREEN)
          </button>
          <button
            type="button"
            onClick={() => {
              setPurchaseUiMode("standard");
              localStorage.setItem("purchase_billing_ui_mode", "standard");
              toast.info("Switched to UI 1: Standard Full Page");
            }}
            className={`px-3 py-1 rounded-lg text-xs font-mono font-bold transition-all ${
              purchaseUiMode === "standard" ? "bg-primary text-primary-foreground shadow-md" : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            📋 UI 1 (FULL)
          </button>
        </div>

        {/* Currency Switcher Toggle */}
        <div className="flex items-center gap-1.5 bg-secondary/50 p-1 rounded-xl border border-border shadow-inner">
          <span className="text-[10px] font-mono text-muted-foreground uppercase px-1 font-bold">Currency:</span>
          <button
            type="button"
            onClick={() => {
              setPurchaseCurrency("MVR");
              toast.info("Switched purchase currency to MVR (Rf)");
            }}
            className={`px-3 py-1 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
              purchaseCurrency === "MVR"
                ? "bg-emerald-600 text-white shadow-md font-bold"
                : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            Rf MVR
          </button>
          <button
            type="button"
            onClick={() => {
              setPurchaseCurrency("USD");
              toast.info("Switched purchase currency to USD ($)");
            }}
            className={`px-3 py-1 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
              purchaseCurrency === "USD"
                ? "bg-blue-600 text-white shadow-md font-bold"
                : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            $ USD
          </button>
          {purchaseCurrency === "USD" && (
            <span className="text-[10px] font-mono font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
              1 USD = {usdToMvrRate} MVR
            </span>
          )}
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
          className="px-3.5 py-1.5 bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 hover:from-purple-700 hover:to-blue-700 text-white rounded-lg text-xs font-mono font-bold flex items-center gap-2 shadow-md hover:shadow-lg transition-all cursor-pointer"
        >
          <Sparkles size={14} className="animate-pulse text-yellow-300" />
          <span>📄 AI PDF Invoice Reader & Auto-Cart Filler</span>
        </button>
      </div>

      {purchaseUiMode === "ui_3" ? (
        <div className="h-[calc(100vh-6.2rem)] flex flex-col overflow-hidden bg-card border border-border rounded-xl shadow-sm p-3 gap-2.5 font-sans text-foreground relative">
          
          {/* 1. TOP HEADER RIBBON: Supplier Vendor Account & Acquisition Controls */}
          <div className="bg-secondary/20 border border-border p-3 rounded-xl space-y-2.5 flex-shrink-0 shadow-sm relative z-50">
            
            {/* Upper Row: Main Details */}
            <div className="flex flex-wrap items-end gap-3">
              {/* Supplier Search Box + Register Button */}
              <div className="flex-1 min-w-[280px]">
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="text-[10px] font-mono text-muted-foreground uppercase font-bold tracking-wider flex items-center gap-1">
                    <User size={12} className="text-rose-500" /> SUPPLIER VENDOR ACCOUNT [ALT + C]
                  </span>
                  {activeSupplier && (
                    <>
                      <span className="text-[9px] font-mono text-rose-600 dark:text-rose-400 font-bold bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/30 truncate">
                        📍 {activeSupplier.phone || activeSupplier.gstNo || "VERIFIED VENDOR"}
                      </span>
                      <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                        activeSupplier.currency === "USD"
                          ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                          : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                      }`}>
                        CURRENCY: {activeSupplier.currency === "USD" ? "$ USD" : "Rf MVR"}
                      </span>
                      {activeSupplier.creditLimitDays ? (
                        <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                          CREDIT: {activeSupplier.creditLimitDays} DAYS {activeSupplier.creditLimitAmount ? `(${activeSupplier.currency === "USD" ? "$" : "Rf"} ${activeSupplier.creditLimitAmount.toLocaleString()})` : ""}
                        </span>
                      ) : null}
                    </>
                  )}
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1 z-50">
                    <input
                      ref={partnerInputRef}
                      value={supplierSearch}
                      autoComplete="new-password"
                      name="supplier_vendor_search_field_no_autofill"
                      spellCheck={false}
                      onChange={e => {
                        const val = e.target.value;
                        setSupplierSearch(val);
                        setShowSupplierSuggestions(true);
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
                      onFocus={() => setShowSupplierSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowSupplierSuggestions(false), 200)}
                      onKeyDown={handleSupplierSearchKeyDown}
                      placeholder="Search or enter Supplier vendor name..."
                      className="w-full h-9 pl-3 pr-8 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-rose-500 shadow-sm"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => {
                        setShowSupplierSuggestions(!showSupplierSuggestions);
                        if (!showSupplierSuggestions && partnerInputRef.current) partnerInputRef.current.focus();
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-muted-foreground hover:text-rose-500 transition-colors cursor-pointer"
                      title="Toggle Supplier Options"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                    {showSupplierSuggestions && supplierSuggestions.length > 0 && (
                      <div className="absolute left-0 mt-1.5 min-w-[360px] md:min-w-[440px] max-h-72 overflow-y-auto bg-popover dark:bg-slate-900 border-2 border-rose-500/50 rounded-xl shadow-2xl z-[9999] font-sans text-xs divide-y divide-border/60 backdrop-blur-md">
                        {supplierSuggestions.map((s, idx) => (
                          <button
                            key={s.id}
                            type="button"
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => handleSelectSupplier(s)}
                            className={`w-full text-left px-3.5 py-2.5 hover:bg-rose-500/10 dark:hover:bg-rose-500/20 flex items-center justify-between gap-2 transition-all cursor-pointer ${
                              idx === supplierSuggestionIdx ? 'bg-rose-500/20 font-bold text-rose-700 dark:text-rose-300 border-l-4 border-l-rose-600' : 'text-foreground'
                            }`}
                            data-active={idx === supplierSuggestionIdx}
                          >
                            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-foreground text-xs">{s.name}</span>
                                <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                                  s.currency === "USD"
                                    ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                                    : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                                }`}>
                                  {s.currency === "USD" ? "$ USD" : "Rf MVR"}
                                </span>
                                {s.creditLimitDays ? (
                                  <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                                    {s.creditLimitDays}d Limit
                                  </span>
                                ) : null}
                              </div>
                              {s.phone && (
                                <span className="font-mono text-muted-foreground text-[10px]">📞 {s.phone}</span>
                              )}
                            </div>
                            {s.gstNo && (
                              <span className="font-mono text-rose-600 dark:text-rose-400 text-[10px] font-bold bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/20 shrink-0">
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
                          <span className="font-mono text-[10px] bg-rose-500/20 px-1.5 py-0.5 rounded border border-rose-500/30">[Ctrl + C]</span>
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(true)}
                    className="h-9 px-3 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-mono font-bold transition-all shadow-sm cursor-pointer shrink-0 flex items-center justify-center"
                    title="Add Supplier Vendor"
                  >
                    + NEW
                  </button>
                </div>
              </div>

              {/* Purchase Date */}
              <div className="w-36">
                <span className="block text-[10px] font-mono text-muted-foreground uppercase font-bold tracking-wider mb-1">DATE [F2]</span>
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
                        } else if (purchasePersonInputRef.current) {
                          purchasePersonInputRef.current.focus();
                        } else if (noteInputRef.current) {
                          noteInputRef.current.focus();
                        } else {
                          productSearchRef.current?.focus();
                        }
                      }, 50);
                    }
                  }}
                  className="w-full h-9 px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono font-bold flex items-center"
                />
              </div>

              {/* Credit Due Date (Conditional for Credit Payment) */}
              {paymentType === "credit" && (
                <div className="w-36">
                  <span className="block text-[10px] font-mono text-rose-600 dark:text-rose-400 uppercase font-bold tracking-wider mb-1">CREDIT DUE DATE</span>
                  <DDMMYYYYDateInput
                    inputRef={dueDateInputRef}
                    value={dueDate}
                    onChange={setDueDate}
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (purchasePersonInputRef.current) purchasePersonInputRef.current.focus();
                        else if (noteInputRef.current) noteInputRef.current.focus();
                        else productSearchRef.current?.focus();
                      }
                    }}
                    className="w-full h-9 px-2.5 border border-rose-500/40 rounded-lg bg-input-background text-foreground text-xs font-mono font-bold flex items-center"
                  />
                </div>
              )}

              {/* Purchaser Staff */}
              <div className="w-52 relative">
                <span className="block text-[10px] font-mono text-muted-foreground uppercase font-bold tracking-wider mb-1 whitespace-nowrap truncate">
                  PURCHASER STAFF [ALT + X]
                </span>
                <div className="relative">
                  <input
                    ref={purchasePersonInputRef}
                    type="text"
                    value={purchasePerson}
                    onChange={e => {
                      setPurchasePerson(e.target.value);
                      setShowPurchasePersonSuggestions(true);
                      setPurchasePersonSuggestionIdx(0);
                    }}
                    onFocus={() => setShowPurchasePersonSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowPurchasePersonSuggestions(false), 200)}
                    onKeyDown={e => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        if (!showPurchasePersonSuggestions) {
                          setShowPurchasePersonSuggestions(true);
                          setPurchasePersonSuggestionIdx(0);
                        } else {
                          setPurchasePersonSuggestionIdx(prev => Math.min(filteredPurchasePersonsList.length - 1, prev + 1));
                        }
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        if (showPurchasePersonSuggestions) {
                          setPurchasePersonSuggestionIdx(prev => Math.max(0, prev - 1));
                        }
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        if (showPurchasePersonSuggestions && filteredPurchasePersonsList.length > 0) {
                          const selected = filteredPurchasePersonsList[purchasePersonSuggestionIdx] || filteredPurchasePersonsList[0];
                          if (selected) setPurchasePerson(selected.name);
                          setShowPurchasePersonSuggestions(false);
                        }
                        if (noteInputRef.current) noteInputRef.current.focus();
                        else productSearchRef.current?.focus();
                      } else if (e.key === "Escape") {
                        setShowPurchasePersonSuggestions(false);
                      }
                    }}
                    placeholder="Search or select staff..."
                    className="w-full h-9 px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-rose-500 shadow-sm"
                  />

                  {/* Dropdown list popup for user selection */}
                  {showPurchasePersonSuggestions && filteredPurchasePersonsList.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-popover dark:bg-slate-900 border border-border rounded-lg shadow-xl z-[9999] font-sans text-xs divide-y divide-border/50">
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
                              if (noteInputRef.current) noteInputRef.current.focus();
                              else productSearchRef.current?.focus();
                            }}
                            className={`w-full text-left px-3 py-2 hover:bg-secondary/60 flex items-center justify-between transition-colors ${isHighlighted ? 'bg-primary/15 font-bold text-primary border-l-4 border-l-primary' : ''}`}
                          >
                            <span className="font-semibold text-foreground truncate">{u.name}</span>
                            <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 font-bold border border-rose-500/20 shrink-0">
                              👤 {u.role}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
              {/* Payment Mode Selector (CASH & CREDIT ONLY) */}
              <div className="w-48">
                <span className="block text-[10px] font-mono text-muted-foreground uppercase font-bold tracking-wider mb-0.5">PAYMENT MODE</span>
                <div className="h-9 grid grid-cols-2 gap-1 bg-background border border-border p-1 rounded-lg items-center">
                  <button
                    type="button"
                    onClick={() => setPaymentType("cash")}
                    className={`h-full rounded-md text-[11px] font-mono font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                      paymentType === "cash" 
                        ? "bg-rose-600 text-white border-rose-500 font-bold shadow" 
                        : "bg-card text-muted-foreground border-border hover:bg-secondary"
                    }`}
                  >
                    💵 CASH
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentType("credit")}
                    className={`h-full rounded-md text-[11px] font-mono font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                      paymentType === "credit" 
                        ? "bg-rose-600 text-white border-rose-500 font-bold shadow" 
                        : "bg-card text-muted-foreground border-border hover:bg-secondary"
                    }`}
                  >
                    📝 CREDIT
                  </button>
                </div>
              </div>

              {/* Goods Delivery Status (DELIVERED / NOT DELIVERED) */}
              {(transactionType === "billing" || transactionType === "grn") && (
                <div className="w-56">
                  <span className="block text-[10px] font-mono text-muted-foreground uppercase font-bold tracking-wider mb-0.5">
                    DELIVERY STATUS
                  </span>
                  <div className="h-9 grid grid-cols-2 gap-1 bg-background border border-border p-1 rounded-lg items-center">
                    <button
                      type="button"
                      onClick={() => setDeliveryStatus("delivered")}
                      className={`h-full rounded-md text-[11px] font-mono font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                        deliveryStatus === "delivered"
                          ? "bg-emerald-600 text-white border-emerald-500 font-bold shadow"
                          : "bg-card text-muted-foreground border-border hover:bg-secondary"
                      }`}
                    >
                      ✓ DELIVERED
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryStatus("not_delivered")}
                      className={`h-full rounded-md text-[11px] font-mono font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                        deliveryStatus === "not_delivered"
                          ? "bg-red-600 text-white border-red-500 font-bold shadow"
                          : "bg-card text-muted-foreground border-border hover:bg-secondary"
                      }`}
                    >
                      ✕ NOT DELIVERED
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Lower Row: Supplier Invoice # + Notes / Remarks */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/50 pt-2 text-xs">
              <div className="w-52">
                <input
                  value={supplierInvoiceNo}
                  onChange={e => setSupplierInvoiceNo(e.target.value)}
                  placeholder="Supplier Inv # (optional)"
                  title="Supplier Invoice Number (checked for duplicates)"
                  className="w-full h-8 px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono font-bold"
                />
              </div>
              <div className="flex-1 min-w-[260px]">
                <input
                  ref={noteInputRef}
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      productSearchRef.current?.focus();
                    }
                  }}
                  placeholder="Supplier bill no, invoice reference or remarks..."
                  className="w-full h-8 px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                />
              </div>
              {activeSupplier && (
                <div className="flex items-center gap-3 font-mono text-[10px] text-muted-foreground bg-secondary/40 border border-border/60 px-3 py-1 rounded-lg">
                  <span>Address: <strong className="text-foreground">{activeSupplier.address || "N/A"}</strong></span>
                  <span className="text-border">|</span>
                  <span>Phone: <strong className="text-foreground">{activeSupplier.phone || "N/A"}</strong></span>
                  <span className="text-border">|</span>
                  <span>GSTIN: <strong className="text-rose-600 dark:text-rose-400 font-bold">{activeSupplier.gstNo || "URP"}</strong></span>
                </div>
              )}
            </div>

            {/* Pull Purchase Order & Pull GRN Section for Purchase Billing & GRN */}
            {(transactionType === "billing" || transactionType === "grn") && (
              <div className="flex flex-wrap items-center gap-3 border-t border-border/50 pt-2 font-sans">
                {/* Pull PO */}
                <div className={transactionType === "grn" ? "w-80" : "w-60"}>
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-[10px] font-mono text-violet-600 dark:text-violet-400 font-bold uppercase tracking-wider flex items-center gap-1">
                      <Sparkles size={11} /> PULL PURCHASE ORDER
                    </span>
                    {selectedPullPoId && (
                      <button
                        type="button"
                        onClick={() => { setSelectedPullPoId(""); setCartItems([]); setSupplierSearch(""); setNote(""); toast.info("Cleared purchase order."); }}
                        className="text-[9px] text-muted-foreground hover:text-foreground underline font-mono cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <select
                    value={selectedPullPoId}
                    onChange={e => handlePullPo(e.target.value)}
                    className="w-full px-2 py-1 border border-violet-500/30 rounded-lg bg-input-background text-foreground text-xs font-mono font-bold"
                  >
                    <option value="">-- Select PO ({poEntries.length}) --</option>
                    {poEntries.map(p => {
                      const pRef = p.invoiceNo || `PO-${p.id.slice(0, 6)}`;
                      const amt = p.grandTotal || (p.subTotal ? p.subTotal * 1.12 : 0);
                      return (
                        <option key={p.id} value={p.id}>
                          #{pRef} | {p.partner} | MVR {amt.toFixed(0)}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Pull GRN (Available on Purchase Billing) */}
                {transactionType === "billing" && (
                  <div className="w-60">
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-[10px] font-mono text-teal-600 dark:text-teal-400 font-bold uppercase tracking-wider flex items-center gap-1">
                        <Truck size={11} /> PULL GRN (RECEIPT NOTE)
                      </span>
                      {selectedPullGrnId && (
                        <button
                          type="button"
                          onClick={() => { setSelectedPullGrnId(""); setCartItems([]); setSupplierSearch(""); setNote(""); toast.info("Cleared GRN."); }}
                          className="text-[9px] text-muted-foreground hover:text-foreground underline font-mono cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <select
                      value={selectedPullGrnId}
                      onChange={e => handlePullGrn(e.target.value)}
                      className="w-full px-2 py-1 border border-teal-500/30 rounded-lg bg-input-background text-foreground text-xs font-mono font-bold"
                    >
                      <option value="">-- Select GRN ({grnEntries.length}) --</option>
                      {grnEntries.map(g => {
                        const gRef = g.invoiceNo || `GRN-${g.id.slice(0, 6)}`;
                        const amt = g.grandTotal || (g.items && g.items.length > 0
                          ? g.items.reduce((acc, it) => {
                              const p = products.find(prod => prod && prod.id === it.productId);
                              const gst = (p?.gstPercent !== undefined && p?.gstPercent !== null) ? Number(p.gstPercent) : 0;
                              const sub = (it.quantity || 0) * (it.pricePerUnit || p?.buyPrice || 0);
                              return acc + sub + sub * (gst / 100);
                            }, 0)
                          : (g.subTotal || 0));
                        return (
                          <option key={g.id} value={g.id}>
                            #{gRef} | {g.partner} | {g.currency || "MVR"} {amt.toFixed(0)}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}
              </div>
            )}

          </div>

          {/* 2. HORIZONTAL POS SCANNER RIBBON */}
          <div className="bg-secondary/30 border border-border p-2 rounded-xl flex flex-wrap md:flex-nowrap items-end gap-1.5 shadow-sm flex-shrink-0 relative z-20">
            
            {/* Barcode & Product Search */}
            <div className="flex-1 min-w-[160px] shrink-1">
              <div className="flex items-center justify-between mb-0.5 gap-1.5 overflow-hidden">
                <span className="text-[10px] font-mono font-bold text-foreground uppercase tracking-wider flex items-center gap-1 whitespace-nowrap shrink-0">
                  <Zap size={12} className="text-rose-500 shrink-0" /> SEARCH ITEM [ALT+I]
                </span>
                {activeProduct && (
                  <div className="flex items-center gap-1 overflow-hidden whitespace-nowrap truncate text-[9px] font-mono">
                    {activeProduct.category && (
                      <span className="font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1 py-0.2 rounded border border-amber-500/20 shrink-0">
                        🏷️ {activeProduct.category}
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
                  onFocus={e => { setShowSuggestions(true); e.target.select(); }}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                  onKeyDown={handleProductSearchKeyDown}
                  placeholder="Scan barcode or type item name..."
                  className="w-full pl-3 pr-8 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-rose-500 font-bold shadow-sm"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => {
                    setShowSuggestions(!showSuggestions);
                    if (!showSuggestions) productSearchRef.current?.focus();
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-muted-foreground hover:text-rose-500 transition-colors cursor-pointer"
                  title="Toggle Dropdown Options"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
                {showSuggestions && suggestions.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-card border border-border rounded-xl shadow-2xl z-40 font-sans text-xs divide-y divide-border/40">
                    {suggestions.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => handleSelectSuggestion(item)}
                        className={`w-full text-left px-3 py-2 hover:bg-secondary/60 flex items-center justify-between gap-2 transition-colors ${idx === suggestionIdx ? 'bg-primary/15 font-bold text-primary border-l-4 border-l-primary' : ''}`}
                        data-active={idx === suggestionIdx}
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="truncate font-bold text-foreground">{item.displayName}</span>
                          <span className="text-[9px] font-mono font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20 flex-shrink-0">
                            GST {item.product.gstPercent ?? 0}%
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-rose-600 dark:text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/20 flex-shrink-0 font-bold">
                          {formatPackedStock(item.product?.stock ?? 0, item.packingType, item.product?.unit)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Godown Custom Navigable Dropdown */}
            <div className="w-28 xl:w-36 shrink-0 relative">
              <label className="block text-[10px] font-mono text-muted-foreground mb-0.5 uppercase font-bold truncate">Godown</label>
              <div className="relative">
                <input
                  ref={godownInputRef as any}
                  type="text"
                  value={godown ? (godown.toLowerCase().startsWith("godown") ? godown : `Godown ${godown}`) : ""}
                  onChange={e => {
                    const val = e.target.value;
                    setGodown(val as Godown);
                    setShowGodownSuggestions(true);
                    setGodownSuggestionIdx(0);
                  }}
                  onFocus={() => setShowGodownSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowGodownSuggestions(false), 200)}
                  onKeyDown={handleGodownKeyDown}
                  placeholder="Select Godown..."
                  className="w-full pl-2.5 pr-7 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold cursor-pointer focus:outline-none focus:ring-2 focus:ring-rose-500 shadow-xs"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => {
                    setShowGodownSuggestions(!showGodownSuggestions);
                    if (!showGodownSuggestions && godownInputRef.current) godownInputRef.current.focus();
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-muted-foreground hover:text-rose-500 transition-colors cursor-pointer"
                  title="Toggle Godown Dropdown Options"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>

                {showGodownSuggestions && availableGodowns.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-card border border-border rounded-xl shadow-2xl z-50 font-mono text-xs divide-y divide-border/40 min-w-[200px]">
                    {availableGodowns.map((g, idx) => {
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
                            if (packingTypeInputRef.current) packingTypeInputRef.current.focus();
                            else if (unitInputRef.current) unitInputRef.current.focus();
                            else quantityInputRef.current?.focus();
                          }}
                          className={`w-full text-left px-3 py-2 hover:bg-secondary/70 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isHighlighted ? 'bg-primary/20 font-extrabold text-primary border-l-4 border-l-primary' : 'text-foreground'
                          }`}
                          data-active={isHighlighted}
                        >
                          <span className="font-bold truncate">{gTitle}</span>
                          {stockText && (
                            <span className="text-[10px] font-mono font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/20 shrink-0">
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

            {/* Packing Type Navigable Dropdown */}
            <div className="w-24 xl:w-28 shrink-0 relative">
              <div className="flex items-center justify-between mb-0.5">
                <label className="block text-[10px] font-mono text-muted-foreground uppercase font-bold truncate">Packing</label>
                {packingType && activeProduct && (
                  <span className="text-[9px] font-mono text-rose-600 dark:text-rose-400 font-bold">
                    ₹{getProductRecordedBuyPrice(activeProduct, packingType)}
                  </span>
                )}
              </div>
              <div className="relative">
                <input
                  ref={packingTypeInputRef}
                  type="text"
                  value={packingType}
                  onChange={e => {
                    const val = e.target.value;
                    setPackingType(val);
                    setShowPackingSuggestions(true);
                    if (activeProduct) {
                      const newBuy = getProductRecordedBuyPrice(activeProduct, val);
                      if (newBuy > 0) setRate(String(newBuy));
                    }
                  }}
                  onFocus={() => setShowPackingSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowPackingSuggestions(false), 200)}
                  onKeyDown={handlePackingTypeKeyDown}
                  placeholder={activeProduct?.unit ? `Unit: ${activeProduct.unit}` : "Packing..."}
                  className="w-full pl-2.5 pr-7 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-rose-500 shadow-xs"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => {
                    setShowPackingSuggestions(!showPackingSuggestions);
                    if (!showPackingSuggestions && packingTypeInputRef.current) packingTypeInputRef.current.focus();
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-muted-foreground hover:text-rose-500 transition-colors cursor-pointer"
                  title="Toggle Packing Options"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
                {showPackingSuggestions && filteredPackingTypes.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-card border border-border rounded-xl shadow-2xl z-50 font-mono text-xs divide-y divide-border/40 min-w-[170px]">
                    {filteredPackingTypes.map((pt, idx) => {
                      const isHighlighted = idx === packingSuggestionIdx;
                      const ptCost = activeProduct ? getProductRecordedBuyPrice(activeProduct, pt) : 0;
                      return (
                        <button
                          key={pt}
                          type="button"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => {
                            handleSelectPackingType(pt);
                            setShowPackingSuggestions(false);
                            quantityInputRef.current?.focus();
                          }}
                          className={`w-full text-left px-3 py-2 hover:bg-secondary/70 flex items-center justify-between gap-1 transition-colors cursor-pointer ${
                            isHighlighted ? 'bg-primary/20 font-extrabold text-primary border-l-4 border-l-primary' : 'text-foreground'
                          }`}
                          data-active={isHighlighted}
                        >
                          <span className="font-bold truncate">{pt}</span>
                          {ptCost > 0 && (
                            <span className="text-[10px] font-mono font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/20 shrink-0">
                              ₹{ptCost}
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
            <div className="w-16 xl:w-20 shrink-0">
              <label className="block text-[10px] font-mono text-muted-foreground mb-0.5 uppercase font-bold truncate">Qty</label>
              <input
                ref={quantityInputRef}
                type="number"
                min="1"
                value={quantity}
                onChange={e => setQuantity(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (transactionType === "grn") {
                      if (itemExpiryDateInputRef.current) itemExpiryDateInputRef.current.focus();
                      else handleAddItem();
                    } else rateInputRef.current?.focus();
                  }
                }}
                placeholder="Qty..."
                className="w-full px-2 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold"
              />
            </div>

            {/* Buy Rate */}
            {transactionType !== "grn" && (
              <>
                <div className="w-20 xl:w-24 shrink-0">
                  <label className="block text-[10px] font-mono text-muted-foreground mb-0.5 uppercase font-bold truncate">Buy Rate</label>
                  <input
                    ref={rateInputRef}
                    type="number"
                    step="0.01"
                    value={rate}
                    onChange={e => setRate(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (itemExpiryDateInputRef.current) {
                          itemExpiryDateInputRef.current.focus();
                        } else {
                          handleAddItem();
                        }
                      }
                    }}
                    placeholder={activeProduct ? `₹${activeProduct.buyPrice}` : "Rate"}
                    className="w-full px-2 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold"
                  />
                </div>
                {/* Total Rate */}
                <div className="w-24 xl:w-28 shrink-0">
                  <label className="block text-[10px] font-mono text-emerald-600 dark:text-emerald-400 mb-0.5 uppercase font-bold truncate">Total Rate ({purchaseCurrency})</label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={((Number(quantity) || 0) * (Number(rate) || 0)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    placeholder="0.00"
                    className="w-full px-2 py-2 border border-emerald-500/40 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-mono font-bold text-right cursor-default shadow-inner"
                    title="Total Rate = Quantity × Buy Rate"
                  />
                </div>
              </>
            )}

            {/* Fixed GST % Badge */}
            {transactionType !== "grn" && (
              <div className="w-16 shrink-0">
                <label className="block text-[10px] font-mono text-emerald-600 dark:text-emerald-400 mb-0.5 uppercase font-bold truncate">📊 GST %</label>
                <div className="w-full px-2 py-2 border border-emerald-500/30 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-mono font-bold flex items-center justify-between shadow-sm">
                  <span>{activeProduct ? (activeProduct.gstPercent ?? 0) : gstPercent}%</span>
                  <span className="text-[9px] opacity-70 font-sans uppercase">Fixed</span>
                </div>
              </div>
            )}

            {/* Expiry */}
            <div className="w-24 xl:w-28 shrink-0">
              <label className="block text-[10px] font-mono text-muted-foreground mb-0.5 uppercase font-bold truncate">Expiry</label>
              <DDMMYYYYDateInput
                inputRef={itemExpiryDateInputRef}
                value={itemExpiryDate}
                onChange={setItemExpiryDate}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddItem();
                  }
                }}
                className="w-full px-1.5 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold"
              />
            </div>

            <button type="button" onClick={handleAddItem} className="px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-mono font-bold shadow transition-all cursor-pointer shrink-0 whitespace-nowrap">
              + ADD LINE
            </button>
          </div>

          {/* 3. CART ITEMS TABLE */}
          <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden flex-1 flex flex-col">
            <div className="px-4 py-2.5 bg-secondary/20 border-b border-border flex justify-between items-center">
              <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest font-bold">Purchase Items Acquisition Ledger</span>
              <span className="text-[10px] font-mono text-muted-foreground">{cartItems.length} lines added</span>
            </div>
            
            <div className="overflow-x-auto flex-1 max-h-[300px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-secondary/10 border-b border-border text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
                    <th className="px-4 py-2 text-center w-12">SI No</th>
                    <th className="px-4 py-2">Item Description</th>
                    <th className="px-4 py-2 text-center">Godown</th>
                    <th className="px-4 py-2 text-center">Packing</th>
                    <th className="px-4 py-2 text-center">Expiry Date</th>
                    <th className="px-4 py-2 text-right">Quantity</th>
                    {transactionType !== "grn" && <th className="px-4 py-2 text-right">Rate</th>}
                    {transactionType !== "grn" && <th className="px-4 py-2 text-center">GST %</th>}
                    {transactionType !== "grn" && <th className="px-4 py-2 text-right">Total ({purchaseCurrency})</th>}
                    <th className="px-4 py-2 text-center w-16">Action</th>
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
                      const prod = products.find(p => p && p.id === item.productId);
                      return (
                        <tr key={idx} className="hover:bg-secondary/10 transition-colors">
                          <td className="px-2 py-1.5 text-center font-mono font-bold text-muted-foreground">{idx + 1}</td>
                          <td className="px-2 py-1.5">
                            <select
                              value={item.productId}
                              onChange={e => handleUpdateCartItem(idx, { productId: e.target.value })}
                              className="w-full bg-transparent font-semibold text-foreground text-xs focus:bg-background border border-transparent hover:border-border rounded px-1 py-0.5 cursor-pointer"
                            >
                              {products.map(p => (
                                <option key={p.id} value={p.id}>{p.name} ({p.category})</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <select
                              value={item.godown}
                              onChange={e => handleUpdateCartItem(idx, { godown: e.target.value as Godown })}
                              className="font-mono font-bold text-foreground text-xs bg-secondary/60 border border-border/80 rounded px-1.5 py-0.5 cursor-pointer"
                            >
                              {Array.from(new Set([item.godown, ...companyGodownsList].filter(Boolean))).map(g => {
                                const gTitle = g.toLowerCase().startsWith("godown") ? g : `Godown ${g}`;
                                return (
                                  <option key={g} value={g}>{gTitle}</option>
                                );
                              })}
                            </select>
                          </td>
                          <td className="px-2 py-1.5 text-center font-mono font-semibold text-muted-foreground text-xs">
                            {item.packingType || "Standard"}
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <DDMMYYYYDateInput
                              value={item.expiryDate || ""}
                              onChange={val => handleUpdateCartItem(idx, { expiryDate: val })}
                              className="w-28 px-1.5 py-0.5 text-center font-mono text-xs border border-transparent hover:border-border rounded bg-transparent"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <div className="flex flex-col items-end">
                              <div className="flex items-center justify-end gap-1">
                                <input
                                  type="number"
                                  min="0.001"
                                  step="any"
                                  value={item.quantity}
                                  onChange={e => handleUpdateCartItem(idx, { quantity: Math.max(0.001, parseFloat(e.target.value) || 0) })}
                                  className="w-20 px-1.5 py-0.5 text-right font-mono font-bold bg-transparent border border-transparent hover:border-border rounded text-xs"
                                />
                                <span className="text-[10px] text-muted-foreground font-mono">{item.unit || prod?.unit || "units"}</span>
                              </div>
                              {getPackingMultiplier(item.packingType, prod?.unit) > 1 && (
                                <span className="text-[9px] font-mono text-emerald-600 dark:text-emerald-400 font-bold mt-0.5">
                                  (= {(item.quantity * getPackingMultiplier(item.packingType, prod?.unit)).toFixed(2).replace(/\.00$/, "")} {prod?.unit || "kg"})
                                </span>
                              )}
                            </div>
                          </td>
                          {transactionType !== "grn" && (
                            <td className="px-2 py-1.5 text-right">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={item.pricePerUnit}
                                onChange={e => handleUpdateCartItem(idx, { pricePerUnit: Math.max(0, parseFloat(e.target.value) || 0) })}
                                className="w-20 px-1.5 py-0.5 text-right font-mono bg-transparent border border-transparent hover:border-border rounded text-xs"
                              />
                            </td>
                          )}
                          {transactionType !== "grn" && (
                            <td className="px-2 py-1.5 text-center">
                              <select
                                value={item.gstPercent !== undefined && item.gstPercent !== null ? item.gstPercent : (prod?.gstPercent ?? 0)}
                                onChange={e => handleUpdateCartItem(idx, { gstPercent: Number(e.target.value) })}
                                className="bg-transparent font-mono font-bold text-xs text-emerald-600 dark:text-emerald-400 border border-transparent hover:border-border rounded px-1 py-0.5 cursor-pointer focus:outline-none"
                              >
                                <option value="0">0%</option>
                                <option value="5">5%</option>
                                <option value="8">8%</option>
                                <option value="12">12%</option>
                                <option value="18">18%</option>
                                <option value="28">28%</option>
                              </select>
                            </td>
                          )}
                          {transactionType !== "grn" && (
                            <td className="px-2 py-1.5 text-right font-mono font-bold text-foreground">
                              {item.grandTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                            </td>
                          )}
                          <td className="px-2 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              className="p-1 hover:bg-red-500/10 rounded text-red-500 transition-colors"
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

          {/* 4. BOTTOM ACTION & SUMMARY BAR */}
          <div className="bg-secondary/40 border border-border p-2.5 rounded-xl flex flex-wrap items-center justify-between gap-4 flex-shrink-0 shadow-sm">
            <div className="flex items-center gap-8">
              <div>
                <span className="text-[9px] font-mono text-muted-foreground uppercase font-bold block">ITEMS ACQUIRED</span>
                <span className="text-base font-bold font-mono text-foreground">{cartItems.length} Line Items</span>
              </div>
              <div>
                <span className="text-[9px] font-mono text-muted-foreground uppercase font-bold block">SUB TOTAL</span>
                <span className="text-base font-bold font-mono text-foreground">{fmt(invoiceTotals.subTotal)}</span>
              </div>
              <div>
                <span className="text-[9px] font-mono text-muted-foreground uppercase font-bold block">TAX GST</span>
                <span className="text-base font-bold font-mono text-muted-foreground">{fmt(invoiceTotals.tax)}</span>
              </div>
              <div className="border-l border-border pl-5">
                <span className="text-[10px] font-mono text-rose-600 dark:text-rose-400 uppercase font-extrabold block">
                  NET GRAND TOTAL ({purchaseCurrency})
                </span>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold font-mono text-rose-600 dark:text-rose-400 tracking-tight">
                    {fmt(invoiceTotals.grandTotal)}
                  </span>
                  {purchaseCurrency === "USD" && (
                    <span className="text-xs font-mono font-bold text-muted-foreground">
                      (≈ MVR {(invoiceTotals.grandTotal * usdToMvrRate).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => { setCartItems([]); toast.info("Cleared purchase sheet."); }}
                className="px-3.5 py-2 bg-secondary border border-border hover:bg-secondary/80 text-foreground rounded-xl text-xs font-mono font-bold transition-all"
              >
                CLEAR SHEET
              </button>

              <button
                type="button"
                onClick={handleGenerateBill}
                disabled={submitting}
                className="px-6 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-mono text-xs font-bold rounded-xl shadow-md flex items-center gap-2 transition-all transform active:scale-95 cursor-pointer"
              >
                <CheckCircle2 size={18} /> SAVE & EXECUTE PURCHASE VOUCHER <span className="text-[9px] opacity-90 font-mono bg-black/30 px-1.5 py-0.5 rounded text-white">[CTRL + ENTER]</span>
              </button>
            </div>
          </div>

        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          
          {/* Left Side: Table & inputs - Expanded Big Space */}
        <div className="xl:col-span-10 space-y-4 min-h-[500px] flex flex-col">
          
          {/* Top Row: Invoice Header (left) & Total Panel (right) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-card border border-border p-4 rounded-xl shadow-sm">

            {/* Invoice Header Details */}
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] font-mono text-muted-foreground uppercase tracking-wider font-bold">Supplier Vendor</label>
                  {activeSupplier && (
                    <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                      activeSupplier.currency === "USD"
                        ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                        : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                    }`}>
                      {activeSupplier.currency === "USD" ? "$ USD" : "Rf MVR"}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      ref={partnerInputRef}
                      value={supplierSearch}
                      autoComplete="off"
                      onChange={e => {
                        const val = e.target.value;
                        setSupplierSearch(val);
                        setSelectedSupplierId("");
                        setShowSupplierSuggestions(true);
                        const match = suppliers.find(s => s && s.name.toLowerCase().trim() === val.toLowerCase().trim());
                        if (match) {
                          setSelectedSupplierId(match.id);
                          if (match.currency === "USD") {
                            setPurchaseCurrency("USD");
                          } else if (match.currency === "MVR") {
                            setPurchaseCurrency("MVR");
                          }
                        }
                      }}
                      onFocus={() => setShowSupplierSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowSupplierSuggestions(false), 200)}
                      onKeyDown={handleSupplierSearchKeyDown}
                      placeholder="Type supplier name..."
                      className="w-full pl-3 pr-8 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => {
                        setShowSupplierSuggestions(!showSupplierSuggestions);
                        if (!showSupplierSuggestions && partnerInputRef.current) partnerInputRef.current.focus();
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                      title="Toggle Supplier Options"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                    {showSupplierSuggestions && supplierSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-card border border-border rounded-lg shadow-lg z-30 font-sans text-xs">
                        {supplierSuggestions.map((s, idx) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => handleSelectSupplier(s)}
                            className={`w-full text-left px-3 py-2 border-b border-border/50 hover:bg-secondary/40 flex items-center justify-between ${idx === supplierSuggestionIdx ? 'bg-primary/10 font-bold' : ''}`}
                            data-active={idx === supplierSuggestionIdx}
                          >
                            <div className="flex items-center gap-1.5">
                              <span>{s.name}</span>
                              <span className={`text-[9px] font-mono font-bold px-1.5 py-0.2 rounded border ${
                                s.currency === "USD" 
                                  ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30" 
                                  : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                              }`}>
                                {s.currency === "USD" ? "$ USD" : "Rf MVR"}
                              </span>
                              {s.creditLimitDays ? (
                                <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                                  {s.creditLimitDays}d Limit
                                </span>
                              ) : null}
                            </div>
                            <span className="font-mono text-muted-foreground text-[10px]">{s.phone || "No phone"}</span>
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => { setIsModalOpen(true); setShowSupplierSuggestions(false); }}
                          className={`w-full text-left px-3 py-2 text-primary font-semibold hover:bg-secondary/40 flex justify-between ${supplierSuggestionIdx === supplierSuggestions.length ? 'bg-primary/10 font-bold' : ''}`}
                          data-active={supplierSuggestionIdx === supplierSuggestions.length}
                        >
                          <span>+ Register New Supplier</span>
                          <span>[Ctrl + C]</span>
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(true)}
                    className="px-2 py-1.5 bg-secondary border border-border rounded-lg text-xs hover:bg-secondary/80 flex items-center justify-center"
                    title="Add Supplier"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider font-bold">Purchase Date</label>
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
                        } else if (purchasePersonInputRef.current) {
                          purchasePersonInputRef.current.focus();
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
                <label className="block text-[10px] font-mono text-emerald-600 dark:text-emerald-400 mb-1 uppercase tracking-wider font-bold flex items-center gap-1 whitespace-nowrap truncate">
                  <User size={12} className="text-emerald-500 shrink-0" />
                  <span className="truncate">Purchase Person / Agent</span>
                </label>
                <div className="relative">
                  <input
                    ref={purchasePersonInputRef}
                    type="text"
                    value={purchasePerson}
                    onChange={e => {
                      setPurchasePerson(e.target.value);
                      setShowPurchasePersonSuggestions(true);
                      setPurchasePersonSuggestionIdx(0);
                    }}
                    onFocus={() => setShowPurchasePersonSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowPurchasePersonSuggestions(false), 200)}
                    onKeyDown={e => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        if (!showPurchasePersonSuggestions) {
                          setShowPurchasePersonSuggestions(true);
                          setPurchasePersonSuggestionIdx(0);
                        } else {
                          setPurchasePersonSuggestionIdx(prev => Math.min(filteredPurchasePersonsList.length - 1, prev + 1));
                        }
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        if (showPurchasePersonSuggestions) {
                          setPurchasePersonSuggestionIdx(prev => Math.max(0, prev - 1));
                        }
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        if (showPurchasePersonSuggestions && filteredPurchasePersonsList.length > 0) {
                          const selected = filteredPurchasePersonsList[purchasePersonSuggestionIdx] || filteredPurchasePersonsList[0];
                          if (selected) setPurchasePerson(selected.name);
                          setShowPurchasePersonSuggestions(false);
                        }
                        if (noteInputRef.current) noteInputRef.current.focus();
                        else productSearchRef.current?.focus();
                      } else if (e.key === "Escape") {
                        setShowPurchasePersonSuggestions(false);
                      }
                    }}
                    placeholder="Search or enter purchase rep..."
                    className="w-full px-3 py-1.5 border border-emerald-500/30 rounded-lg bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />

                  {/* Dropdown list popup for user selection */}
                  {showPurchasePersonSuggestions && filteredPurchasePersonsList.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-card border border-border rounded-lg shadow-xl z-50 font-sans text-xs divide-y divide-border/50">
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
                              if (noteInputRef.current) noteInputRef.current.focus();
                              else productSearchRef.current?.focus();
                            }}
                            className={`w-full text-left px-3 py-2 hover:bg-secondary/60 flex items-center justify-between transition-colors ${isHighlighted ? 'bg-primary/15 font-bold text-primary border-l-4 border-l-primary' : ''}`}
                          >
                            <span className="font-semibold text-foreground truncate">{u.name}</span>
                            <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 font-bold border border-rose-500/20 shrink-0">
                              👤 {u.role}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {activeSupplier && (
                <div className="col-span-1 sm:col-span-3 p-2 bg-secondary/15 rounded-lg border text-[11px] flex justify-between items-center gap-4">
                  <div><span className="text-muted-foreground font-mono">Office Address: </span><span className="font-semibold">{activeSupplier.address || "N/A"}</span></div>
                  <div><span className="text-muted-foreground font-mono">GSTIN: </span><span className="font-mono text-primary font-bold">{activeSupplier.gstNo || "N/A"}</span></div>
                </div>
              )}

              {/* Payment Mode & Delivery Status in Standard Mode */}
              <div className="col-span-1 sm:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider font-bold">
                    Payment Mode
                  </label>
                  <div className="h-9 grid grid-cols-2 gap-1 bg-background border border-border p-1 rounded-lg items-center">
                    <button
                      type="button"
                      onClick={() => setPaymentType("cash")}
                      className={`h-full rounded-md text-[11px] font-mono font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                        paymentType === "cash"
                          ? "bg-rose-600 text-white border-rose-500 font-bold shadow"
                          : "bg-card text-muted-foreground border-border hover:bg-secondary"
                      }`}
                    >
                      💵 CASH
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentType("credit")}
                      className={`h-full rounded-md text-[11px] font-mono font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                        paymentType === "credit"
                          ? "bg-rose-600 text-white border-rose-500 font-bold shadow"
                          : "bg-card text-muted-foreground border-border hover:bg-secondary"
                      }`}
                    >
                      📝 CREDIT
                    </button>
                  </div>
                </div>

                {(transactionType === "billing" || transactionType === "grn") && (
                  <div>
                    <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider font-bold">
                      Goods Delivery Status
                    </label>
                    <div className="h-9 grid grid-cols-2 gap-1 bg-background border border-border p-1 rounded-lg items-center">
                      <button
                        type="button"
                        onClick={() => setDeliveryStatus("delivered")}
                        className={`h-full rounded-md text-[11px] font-mono font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                          deliveryStatus === "delivered"
                            ? "bg-emerald-600 text-white border-emerald-500 font-bold shadow"
                            : "bg-card text-muted-foreground border-border hover:bg-secondary"
                        }`}
                      >
                        ✓ DELIVERED
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeliveryStatus("not_delivered")}
                        className={`h-full rounded-md text-[11px] font-mono font-bold uppercase transition-all flex items-center justify-center gap-1 border ${
                          deliveryStatus === "not_delivered"
                            ? "bg-red-600 text-white border-red-500 font-bold shadow"
                            : "bg-card text-muted-foreground border-border hover:bg-secondary"
                        }`}
                      >
                        ✕ NOT DELIVERED
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {transactionType === "billing" ? (
                <div className="col-span-1 sm:col-span-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider font-bold text-violet-600 flex items-center justify-between">
                      <span className="flex items-center gap-1"><Sparkles size={11} /> Pull Purchase Order</span>
                      {selectedPullPoId && (
                        <button
                          type="button"
                          onClick={() => { setSelectedPullPoId(""); setCartItems([]); setSupplierSearch(""); setNote(""); toast.info("Cleared PO."); }}
                          className="text-[9px] text-muted-foreground hover:text-foreground underline font-mono font-normal"
                        >
                          Clear
                        </button>
                      )}
                    </label>
                    <select
                      value={selectedPullPoId}
                      onChange={e => handlePullPo(e.target.value)}
                      className="w-full px-3 py-1.5 border border-violet-500/30 rounded-lg bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-violet-500"
                    >
                      <option value="">-- Select PO ({poEntries.length}) --</option>
                      {poEntries.map(p => {
                        const pRef = p.invoiceNo || `PO-${p.id.slice(0, 6)}`;
                        const amt = p.grandTotal || (p.subTotal ? p.subTotal * 1.12 : 0);
                        return (
                          <option key={p.id} value={p.id}>
                            #{pRef} | {p.partner} | MVR {amt.toFixed(0)}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider font-bold text-emerald-600 flex items-center justify-between">
                      <span className="flex items-center gap-1"><PackageCheck size={11} /> Pull GRN</span>
                      {selectedPullGrnId && (
                        <button
                          type="button"
                          onClick={() => { setSelectedPullGrnId(""); setCartItems([]); setSupplierSearch(""); setNote(""); toast.info("Cleared GRN."); }}
                          className="text-[9px] text-muted-foreground hover:text-foreground underline font-mono font-normal"
                        >
                          Clear
                        </button>
                      )}
                    </label>
                    <select
                      value={selectedPullGrnId}
                      onChange={e => handlePullGrn(e.target.value)}
                      className="w-full px-3 py-1.5 border border-emerald-500/30 rounded-lg bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="">-- Select GRN ({grnEntries.length}) --</option>
                      {grnEntries.map(g => {
                        const gRef = g.invoiceNo || `GRN-${g.id.slice(0, 6)}`;
                        const amt = g.grandTotal || (g.items && g.items.length > 0
                          ? g.items.reduce((acc, it) => {
                              const p = products.find(prod => prod && prod.id === it.productId);
                              const gst = (p?.gstPercent !== undefined && p?.gstPercent !== null) ? Number(p.gstPercent) : 0;
                              const sub = (it.quantity || 0) * (it.pricePerUnit || p?.buyPrice || 0);
                              return acc + sub + sub * (gst / 100);
                            }, 0)
                          : (g.subTotal || 0));
                        return (
                          <option key={g.id} value={g.id}>
                            #{gRef} | {g.partner} | {g.currency || "MVR"} {amt.toFixed(0)}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>
              ) : transactionType === "grn" ? (
                <div className="col-span-1 sm:col-span-3">
                  <div>
                    <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider font-bold text-violet-600 flex items-center justify-between">
                      <span className="flex items-center gap-1"><Sparkles size={11} /> Pull Purchase Order</span>
                      {selectedPullPoId && (
                        <button
                          type="button"
                          onClick={() => { setSelectedPullPoId(""); setCartItems([]); setSupplierSearch(""); setNote(""); toast.info("Cleared PO."); }}
                          className="text-[9px] text-muted-foreground hover:text-foreground underline font-mono font-normal"
                        >
                          Clear
                        </button>
                      )}
                    </label>
                    <select
                      value={selectedPullPoId}
                      onChange={e => handlePullPo(e.target.value)}
                      className="w-full px-3 py-1.5 border border-violet-500/30 rounded-lg bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-violet-500"
                    >
                      <option value="">-- Select PO ({poEntries.length}) --</option>
                      {poEntries.map(p => {
                        const pRef = p.invoiceNo || `PO-${p.id.slice(0, 6)}`;
                        const amt = p.grandTotal || (p.subTotal ? p.subTotal * 1.12 : 0);
                        return (
                          <option key={p.id} value={p.id}>
                            #{pRef} | {p.partner} | MVR {amt.toFixed(0)}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>
              ) : null}

              <div className="col-span-1 sm:col-span-3">
                <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider">Acquisition Notes</label>
                <input
                  ref={noteInputRef}
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="e.g. Airway cargo receipt, cargo ref"
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      productSearchRef.current?.focus();
                    }
                  }}
                  className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>

            {/* Live Total Display Panel */}
            <div className="bg-black/95 text-green-400 rounded-xl p-4 flex flex-col justify-between shadow-inner border border-gray-800 h-full min-h-[110px]">
              <div className="flex items-center justify-between">
                <div className="text-[10px] font-mono tracking-widest text-green-500 uppercase font-bold">TOTAL ACQUISITION</div>
                <div className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                  purchaseCurrency === "USD" 
                    ? "bg-blue-500/20 text-blue-400 border-blue-500/40" 
                    : "bg-emerald-500/20 text-emerald-400 border-emerald-500/40"
                }`}>
                  {purchaseCurrency}
                </div>
              </div>
              <div className="text-2xl md:text-3xl font-mono font-extrabold text-right tracking-tight select-all">
                {fmt(invoiceTotals.grandTotal)}
              </div>
              {purchaseCurrency === "USD" ? (
                <div className="text-[10px] font-mono text-green-500 text-right">
                  ≈ MVR {(invoiceTotals.grandTotal * usdToMvrRate).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (@ {usdToMvrRate})
                </div>
              ) : (
                <div className="text-[9px] font-mono text-green-600 text-right uppercase">
                  {cartItems.length} lines added
                </div>
              )}
            </div>
          </div>

          {/* Product Quick-Add Row - NO SCROLLBAR, BIG SPACE */}
          <div className="bg-card border border-border p-4 rounded-xl shadow-sm space-y-3">
            <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest font-bold border-b border-border/50 pb-1.5 flex justify-between items-center">
              <span>Add Acquisition Line</span>
              <span className="text-[9px] text-muted-foreground font-normal">Use [Arrow Keys] + [Enter] to select & jump</span>
            </div>
            
            <form onSubmit={handleAddItem} className="flex flex-wrap md:flex-nowrap items-end gap-1.5 w-full text-xs font-mono pb-1 relative z-30">
              {/* Product Search Input */}
              <div className="flex-[3] min-w-[150px] relative">
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] font-mono text-muted-foreground uppercase font-bold truncate">1. Search Product</label>
                  {activeProduct?.category && (
                    <span className="text-[9px] font-mono font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20">
                      🏷️ {activeProduct.category}
                    </span>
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
                  className="w-full pl-3 pr-8 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-ring shadow-sm"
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
                  <div className="absolute left-0 right-0 mt-1 max-h-64 overflow-y-auto bg-card border border-border rounded-xl shadow-2xl z-50 font-sans text-xs divide-y divide-border/40 min-w-[220px]">
                    {suggestions.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => handleSelectSuggestion(item)}
                        className={`w-full text-left px-3.5 py-2.5 hover:bg-secondary/70 transition-colors flex items-center justify-between gap-2 font-bold ${
                          idx === suggestionIdx ? 'bg-primary/20 font-extrabold text-primary border-l-4 border-l-primary' : 'text-foreground'
                        }`}
                        data-active={idx === suggestionIdx}
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="truncate font-bold text-foreground">{item.displayName}</span>
                          <span className="text-[9px] font-mono font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20 flex-shrink-0">
                            GST {item.product.gstPercent ?? 0}%
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-blue-600 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20 flex-shrink-0 font-bold">
                          {formatPackedStock(item.product?.stock ?? 0, item.packingType, item.product?.unit)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Godown Custom Navigable Dropdown */}
              <div className="flex-[2] min-w-[120px] relative">
                <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase font-bold truncate">2. Godown</label>
                <div className="relative">
                  <input
                    ref={godownInputRef as any}
                    type="text"
                    value={godown ? (godown.toLowerCase().startsWith("godown") ? godown : `Godown ${godown}`) : ""}
                    onChange={e => {
                      const val = e.target.value;
                      setGodown(val as Godown);
                      setShowGodownSuggestions(true);
                      setGodownSuggestionIdx(0);
                    }}
                    onFocus={() => setShowGodownSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowGodownSuggestions(false), 200)}
                    onKeyDown={handleGodownKeyDown}
                    placeholder="Select Godown..."
                    className="w-full pl-2.5 pr-7 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold cursor-pointer focus:outline-none focus:ring-2 focus:ring-ring shadow-xs"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => {
                      setShowGodownSuggestions(!showGodownSuggestions);
                      if (!showGodownSuggestions && godownInputRef.current) godownInputRef.current.focus();
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                    title="Toggle Godown Dropdown Options"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>

                  {showGodownSuggestions && availableGodowns.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-card border border-border rounded-xl shadow-2xl z-50 font-mono text-xs divide-y divide-border/40 min-w-[200px]">
                      {availableGodowns.map((g, idx) => {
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
                              else if (packingTypeInputRef.current) packingTypeInputRef.current.focus();
                              else quantityInputRef.current?.focus();
                            }}
                            className={`w-full text-left px-3 py-2 hover:bg-secondary/70 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              isHighlighted ? 'bg-primary/20 font-extrabold text-primary border-l-4 border-l-primary' : 'text-foreground'
                            }`}
                            data-active={isHighlighted}
                          >
                            <span className="font-bold truncate">{gTitle}</span>
                            {stockText && (
                              <span className="text-[10px] font-mono font-bold text-blue-600 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20 shrink-0">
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

              {/* Packing Type Navigable Dropdown */}
              <div className="flex-[1] min-w-[85px] relative">
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[10px] font-mono text-muted-foreground uppercase font-bold truncate">Packing</label>
                  {packingType && activeProduct && (
                    <span className="text-[9px] font-mono text-rose-600 dark:text-rose-400 font-bold">
                      ₹{getProductRecordedBuyPrice(activeProduct, packingType)}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="text"
                    value={packingType}
                    onChange={e => {
                      const val = e.target.value;
                      setPackingType(val);
                      setShowPackingSuggestions(true);
                      if (activeProduct) {
                        const newBuy = getProductRecordedBuyPrice(activeProduct, val);
                        if (newBuy > 0) setRate(String(newBuy));
                      }
                    }}
                    onFocus={() => setShowPackingSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowPackingSuggestions(false), 200)}
                    onKeyDown={handlePackingTypeKeyDown}
                    placeholder={activeProduct?.unit ? `Unit: ${activeProduct.unit}` : "Packing..."}
                    className="w-full px-2 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  {showPackingSuggestions && filteredPackingTypes.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-card border border-border rounded-xl shadow-2xl z-50 font-mono text-xs divide-y divide-border/40 min-w-[170px]">
                      {filteredPackingTypes.map((pt, idx) => {
                        const isHighlighted = idx === packingSuggestionIdx;
                        const ptCost = activeProduct ? getProductRecordedBuyPrice(activeProduct, pt) : 0;
                        return (
                          <button
                            key={pt}
                            type="button"
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => {
                              handleSelectPackingType(pt);
                              setShowPackingSuggestions(false);
                              quantityInputRef.current?.focus();
                            }}
                            className={`w-full text-left px-3 py-2 hover:bg-secondary/70 flex items-center justify-between gap-1 transition-colors cursor-pointer ${
                              isHighlighted ? 'bg-primary/20 font-extrabold text-primary border-l-4 border-l-primary' : 'text-foreground'
                            }`}
                            data-active={isHighlighted}
                          >
                            <span className="font-bold truncate">{pt}</span>
                            {ptCost > 0 && (
                              <span className="text-[10px] font-mono font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/20 shrink-0">
                                ₹{ptCost}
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
              <div className="flex-[1] min-w-[55px]">
                <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase font-bold truncate">3. Qty</label>
                <input
                  ref={quantityInputRef}
                  type="number"
                  min="1"
                  value={quantity}
                  onChange={e => setQuantity(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (transactionType === "grn") {
                        if (itemExpiryDateInputRef.current) itemExpiryDateInputRef.current.focus();
                        else handleAddItem();
                      } else rateInputRef.current?.focus();
                    }
                  }}
                  placeholder="Qty..."
                  className="w-full px-2 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              {/* Rate */}
              {transactionType !== "grn" && (
                <>
                  <div className="flex-[1] min-w-[65px]">
                    <div className="flex justify-between items-center mb-1">
                      <label className="block text-[10px] font-mono text-muted-foreground uppercase font-bold truncate">4. Rate ({currSymbol.trim()})</label>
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
                          gstPercentInputRef.current?.focus();
                        }
                      }}
                      placeholder={activeProduct ? `${currSymbol.trim()}${activeProduct.buyPrice}` : "Rate"}
                      className="w-full px-2 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  {/* Total Rate */}
                  <div className="flex-[1] min-w-[75px]">
                    <div className="flex justify-between items-center mb-1">
                      <label className="block text-[10px] font-mono text-emerald-600 dark:text-emerald-400 uppercase font-bold truncate">5. Total ({purchaseCurrency})</label>
                    </div>
                    <input
                      type="text"
                      readOnly
                      tabIndex={-1}
                      value={((Number(quantity) || 0) * (Number(rate) || 0)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      placeholder="0.00"
                      className="w-full px-2 py-2 border border-emerald-500/40 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-mono font-bold text-right cursor-default shadow-inner"
                      title="Total Rate = Quantity × Buy Rate"
                    />
                  </div>
                </>
              )}

              {/* GST % Dropdown Overlay */}
              {transactionType !== "grn" && (
                <div className="flex-[1] min-w-[65px] relative">
                  <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase font-bold truncate">GST %</label>
                  <input
                    ref={gstPercentInputRef}
                    type="text"
                    value={`${gstPercent}%`}
                    onFocus={() => setShowGstSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowGstSuggestions(false), 200)}
                    onKeyDown={handleGstKeyDown}
                    readOnly
                    placeholder="Select GST%..."
                    className="w-full px-2 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer shadow-sm"
                  />
                  {showGstSuggestions && (
                    <div className="absolute left-0 mt-1 min-w-[160px] max-h-56 overflow-y-auto bg-card border border-border rounded-xl shadow-2xl z-50 font-sans text-xs divide-y divide-border/40">
                      {[
                        { val: 0, label: "0% (Exempt / Nil)" },
                        { val: 5, label: "5% GST" },
                        { val: 8, label: "8% TGST" },
                        { val: 12, label: "12% GST" },
                        { val: 18, label: "18% GST" },
                        { val: 28, label: "28% Luxury" },
                      ].map((g, idx) => (
                        <button
                          key={g.val}
                          type="button"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => {
                            setGstPercent(g.val);
                            setShowGstSuggestions(false);
                            itemExpiryDateInputRef.current?.focus();
                          }}
                          className={`w-full text-left px-3 py-2 hover:bg-secondary/60 flex items-center justify-between font-bold ${
                            idx === gstSuggestionIdx ? "bg-emerald-500/20 text-emerald-600 font-extrabold border-l-4 border-l-emerald-500" : "text-foreground"
                          }`}
                        >
                          <span>📊 {g.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Expiry Date */}
              <div className="min-w-[100px] flex-[1.2]">
                <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase font-bold truncate">Expiry Date</label>
                <DDMMYYYYDateInput
                  inputRef={itemExpiryDateInputRef}
                  value={itemExpiryDate}
                  onChange={setItemExpiryDate}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddItem();
                    }
                  }}
                  className="w-full px-2.5 py-2 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold"
                />
              </div>

              {/* Hidden submit button so pressing Enter still submits form */}
              <button type="submit" className="hidden" />
            </form>
          </div>

          {/* Cart Items Table */}
          <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden flex-1 flex flex-col">
            <div className="px-4 py-3 bg-secondary/20 border-b border-border flex justify-between items-center">
              <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest font-bold">Billing Items Ledger</span>
              <span className="text-[10px] font-mono text-muted-foreground">{cartItems.length} lines added</span>
            </div>
            
            <div className="overflow-x-auto flex-1 max-h-[300px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-secondary/10 border-b border-border text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
                    <th className="px-4 py-2 text-center w-12">SI No</th>
                    <th className="px-4 py-2">Item Description</th>
                    <th className="px-4 py-2 text-center">Godown</th>
                    <th className="px-4 py-2 text-center">Expiry Date</th>
                    <th className="px-4 py-2 text-right">Quantity</th>
                    {transactionType !== "grn" && <th className="px-4 py-2 text-right">Rate</th>}
                    {transactionType !== "grn" && <th className="px-4 py-2 text-center">GST %</th>}
                    {transactionType !== "grn" && <th className="px-4 py-2 text-right">Total ({purchaseCurrency})</th>}
                    <th className="px-4 py-2 text-center w-16">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {cartItems.length === 0 ? (
                    <tr>
                      <td colSpan={transactionType === "grn" ? 6 : 9} className="px-4 py-8 text-center text-muted-foreground italic bg-secondary/5">
                        No items in the billing ledger. Use the input row above to add products.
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
                                <span className="text-[9px] font-mono font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20 w-fit">
                                  📦 {item.packingType}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <select
                              value={item.godown}
                              onChange={e => handleUpdateCartItem(idx, { godown: e.target.value as Godown })}
                              className="font-mono font-bold text-foreground text-xs bg-secondary/60 border border-border/80 hover:border-border rounded px-1.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-ring cursor-pointer"
                            >
                              {Array.from(new Set([item.godown, ...companyGodownsList].filter(Boolean))).map(g => (
                                <option key={g} value={g}>Godown {g}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <DDMMYYYYDateInput
                              value={item.expiryDate || ""}
                              onChange={val => handleUpdateCartItem(idx, { expiryDate: val })}
                              className="w-28 px-1.5 py-0.5 text-center font-mono text-xs border border-transparent hover:border-border rounded bg-transparent focus:bg-background"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <div className="flex flex-col items-end">
                              <div className="flex items-center justify-end gap-1">
                                <input
                                  type="number"
                                  min="0.001"
                                  step="any"
                                  value={item.quantity}
                                  onChange={e => handleUpdateCartItem(idx, { quantity: Math.max(0.001, parseFloat(e.target.value) || 0) })}
                                  className="w-20 min-w-[75px] px-1.5 py-0.5 text-right font-mono font-bold bg-transparent border border-transparent hover:border-border focus:bg-background focus:border-border rounded text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                                />
                                <span className="text-[10px] text-muted-foreground font-mono">{item.unit || prod?.unit || "units"}</span>
                              </div>
                              {getPackingMultiplier(item.packingType, prod?.unit) > 1 && (
                                <span className="text-[9px] font-mono text-emerald-600 dark:text-emerald-400 font-bold mt-0.5">
                                  (= {(item.quantity * getPackingMultiplier(item.packingType, prod?.unit)).toFixed(2).replace(/\.00$/, "")} {prod?.unit || "kg"})
                                </span>
                              )}
                            </div>
                          </td>
                          {transactionType !== "grn" && (
                            <td className="px-2 py-1.5 text-right">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={item.pricePerUnit}
                                onChange={e => handleUpdateCartItem(idx, { pricePerUnit: Math.max(0, parseFloat(e.target.value) || 0) })}
                                className="w-20 px-1.5 py-0.5 text-right font-mono bg-transparent border border-transparent hover:border-border focus:bg-background focus:border-border rounded text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                              />
                            </td>
                          )}
                          {transactionType !== "grn" && (
                            <td className="px-2 py-1.5 text-center">
                              <select
                                value={item.gstPercent !== undefined && item.gstPercent !== null ? item.gstPercent : (prod?.gstPercent ?? 0)}
                                onChange={e => handleUpdateCartItem(idx, { gstPercent: Number(e.target.value) })}
                                className="bg-transparent font-mono text-xs text-muted-foreground border border-transparent hover:border-border focus:bg-background rounded px-1 py-0.5 focus:outline-none focus:ring-1 focus:ring-ring cursor-pointer"
                              >
                                <option value="0">0%</option>
                                <option value="5">5%</option>
                                <option value="8">8%</option>
                                <option value="12">12%</option>
                                <option value="18">18%</option>
                                <option value="28">28%</option>
                              </select>
                            </td>
                          )}
                          {transactionType !== "grn" && (
                            <td className="px-2 py-1.5 text-right font-mono font-bold text-foreground">
                              {item.grandTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                            </td>
                          )}
                          <td className="px-2 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              className="p-1 hover:bg-red-500/10 rounded text-red-500 hover:text-red-600 transition-colors"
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

          {/* Bill Summary and Record Row */}
          <div className="bg-card border border-border p-4 rounded-xl shadow-sm flex flex-col md:flex-row justify-between items-center gap-4">
            <div className="grid grid-cols-3 gap-6 text-xs w-full md:w-auto items-center">
              <div>
                <span className="text-muted-foreground block text-[9px] font-mono uppercase tracking-wider mb-0.5">Subtotal ({purchaseCurrency})</span>
                <span className="font-mono font-semibold text-foreground text-sm">
                  {fmt(invoiceTotals.subTotal)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[9px] font-mono uppercase tracking-wider mb-0.5">Tax (GST)</span>
                <span className="font-mono font-semibold text-foreground text-sm">
                  {fmt(invoiceTotals.tax)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[9px] font-mono uppercase tracking-wider mb-0.5">Consolidated Cost ({purchaseCurrency})</span>
                <div className="flex items-baseline gap-1.5 flex-wrap">
                  <span className="font-mono font-bold text-emerald-800 dark:text-emerald-400 text-sm">
                    {fmt(invoiceTotals.grandTotal)}
                  </span>
                  {purchaseCurrency === "USD" && (
                    <span className="text-[10px] font-mono font-semibold text-muted-foreground">
                      (≈ MVR {(invoiceTotals.grandTotal * usdToMvrRate).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex gap-3 w-full md:w-auto">
              {cartItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCartItems([])}
                  className="px-4 py-2 border border-border hover:bg-secondary/40 text-muted-foreground hover:text-foreground text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 uppercase tracking-wider"
                >
                  <Trash2 size={13} /> Clear
                </button>
              )}
              <button
                type="button"
                onClick={handleGenerateBill}
                disabled={submitting || cartItems.length === 0}
                className="flex-1 md:flex-none px-6 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-700/50 disabled:cursor-not-allowed text-white text-xs font-bold rounded-lg shadow-md shadow-emerald-700/10 flex items-center justify-center gap-1.5 uppercase tracking-wider transition-colors"
              >
                {submitting ? (
                  <>
                    <RefreshCw size={13} className="animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <Check size={13} /> Record Purchase [Ctrl + Enter]
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Keyboard helper bar */}
          <div className="bg-secondary/20 border border-border p-3 rounded-lg flex items-center gap-3 text-xs text-muted-foreground no-print mt-auto">
            <Keyboard className="text-primary" size={16} />
            <div>
              <span className="font-semibold text-foreground">Keyboard POS Cockpit: </span>
              <span className="font-mono">
                [Ctrl + J] Supplier · [Ctrl + K] Search Item · [Enter] submit line (on Rate) · [Ctrl + D] remove last · [Ctrl + L] clear cart · [Ctrl + C] add supplier · [Ctrl + Enter] post bill
              </span>
            </div>
          </div>
        </div>

        {/* Right Side: Voice Billing Assistant - Compact Decreased Size */}
        <div className="xl:col-span-2 no-print">
          <VoiceBillingAssistant
            type="in"
            products={products}
            partners={suppliers}
            customers={customers}
            suppliers={suppliers}
            cartItems={cartItems}
            setCartItems={setCartItems}
            setProductId={setProductId}
            setProductSearch={setProductSearch}
            setGodown={setGodown}
            setQuantity={setQuantity}
            setRate={setRate}
            setSelectedPartnerId={setSelectedSupplierId}
            setPartnerSearch={setSupplierSearch}
            setNote={setNote}
            setPaymentType={setPaymentType}
            handleAddItem={handleAddItem}
            handleGenerateBill={handleGenerateBill}
            setPage={setPage}
            darkMode={darkMode}
            setDarkMode={setDarkMode}
            onRegisterPartner={async (name) => {
              return await onAddSupplier({ name, address: "Registered via AI Voice", phone: "0000000000", gstNo: "URP" });
            }}
            isCartActive={true}
            onAddEntry={onAddEntry}
          />
        </div>

      </div>
      )}

      <AddPartnerModal isOpen={isModalOpen} onClose={handleCloseModal} onSave={handleSaveSupplier} type="Supplier" />
      <AIPdfInvoiceModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        products={products}
        customers={customers}
        suppliers={suppliers}
        entries={entries}
        activeCompanyId={activeCompanyId}
        mode="purchase"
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
    </div>
  );
}


export default PurchasePage;
