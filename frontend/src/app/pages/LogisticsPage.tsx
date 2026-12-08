import React, { useState, useEffect, useMemo, useRef } from "react";
import { SlidersHorizontal, ChevronDown, Search, Plus, CheckCheck, Truck, RefreshCw, Printer, Trash2, Keyboard, Lock, User, CircleCheck, History, Activity, CalendarClock, Clock, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import type { Product, Customer, Supplier, InvoiceItem, StockEntry } from "../types";
import {
  getStockEntryGrandTotal, formatDDMMYYYY, addDaysToDate, getDaysRemainingFromExpiry, normalizeToISODate
} from "../utils/appUtils";
import {
  DDMMYYYYDateInput
} from "../components/SharedWidgets";
import AddPartnerModal from "../components/AddPartnerModal";
import AIPdfInvoiceModal from "../components/AIPdfInvoiceModal";

// ─── Logistics Console (Upcoming Deliveries & Purchases Tracker) ──────────────

function LogisticsPage({
  products = [],
  suppliers = [],
  customers = [],
  entries = [],
  activeCompanyId = "fb_evening",
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
  onAddSupplier,
  paymentType,
  setPaymentType,
  setPage,
  activeEditRecord,
  setActiveEditRecord,
  onViewInvoice,
  onUpdateDeliveryStatus,
  viewMode: controlledViewMode,
  setViewMode: setControlledViewMode,
}: {
  activeCompanyId?: string;
  onDeleteEntry?: (id: string) => Promise<boolean>;
  onUpdateEntry?: (id: string, updates: Partial<StockEntry>) => void;
  onUpdateDeliveryStatus?: (
    id: string,
    status: "delivered" | "not_delivered" | "",
    targetGodown?: string,
    targetProductId?: string,
    targetItemIndex?: number
  ) => void;
  onViewInvoice?: (invoice: StockEntry) => void;
  products?: Product[];
  suppliers?: Supplier[];
  customers?: Customer[];
  entries?: StockEntry[];
  onAddEntry: (
    e: Omit<StockEntry, "id" | "invoiceNo" | "productId" | "godown" | "quantity" | "pricePerUnit"> & {
      productId?: string;
      godown?: string;
      quantity?: number;
      pricePerUnit?: number;
      items: InvoiceItem[];
      subType?: string;
    }
  ) => Promise<StockEntry | null>;
  onAddSupplier: (s: Omit<Supplier, "id">) => Promise<Supplier | null>;
  isInvoiceOpen?: boolean;
  paymentType: "cash" | "card" | "transfer" | "credit";
  setPaymentType: (t: "cash" | "card" | "transfer" | "credit") => void;
  setPage?: (page: string) => void;
  darkMode?: boolean;
  setDarkMode?: (dark: boolean) => void;
  activeEditRecord?: any;
  setActiveEditRecord?: (rec: any) => void;
  viewMode?: "history" | "new";
  setViewMode?: React.Dispatch<React.SetStateAction<"history" | "new">>;
}) {
  const pageTitle = "Logistics";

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
    const handleOpenHistory = () => {
      setViewMode("history");
    };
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
  const [historyStatusFilter, setHistoryStatusFilter] = useState<"all" | "upcoming" | "delivered" | "overdue">("all");

  useEffect(() => {
    if (activeCompanyId === "all") {
      setViewMode("history");
    }
    setPaymentType("cash");
  }, [activeCompanyId]);

  const todayIso = useMemo(() => new Date().toISOString().split("T")[0], []);

  const getEntryExpectedDate = (e: StockEntry): string => {
    if (e.expectedDeliveryDate) return normalizeToISODate(e.expectedDeliveryDate);
    if (e.items && e.items.length > 0) {
      const firstWithEta = e.items.find(it => it.expectedDeliveryDate);
      if (firstWithEta?.expectedDeliveryDate) return normalizeToISODate(firstWithEta.expectedDeliveryDate);
    }
    return "";
  };

  const allLogisticsEntries = useMemo(() => {
    const raw = (entries || []).filter(e => {
      if (!e || e.type !== "in") return false;
      return e.subType === "logistics" || (!!e.invoiceNo && e.invoiceNo.toUpperCase().startsWith("LOG"));
    });
    const seen = new Set<string>();
    const deduped: StockEntry[] = [];
    for (const item of raw) {
      const key = (item.invoiceNo || item.id || "").toLowerCase().trim();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(item);
      }
    }
    return deduped;
  }, [entries]);

  const logisticsHistoryEntries = useMemo(() => {
    return allLogisticsEntries.filter(e => {
      if (historyPaymentFilter !== "all" && e.paymentType !== historyPaymentFilter) {
        return false;
      }

      const isDelivered = e.deliveryStatus === "delivered";
      const etaIso = getEntryExpectedDate(e);
      const isOverdue = !isDelivered && !!etaIso && etaIso < todayIso;

      if (historyStatusFilter === "upcoming" && isDelivered) return false;
      if (historyStatusFilter === "delivered" && !isDelivered) return false;
      if (historyStatusFilter === "overdue" && !isOverdue) return false;

      if (historySearch.trim()) {
        const q = historySearch.toLowerCase().trim();
        const invNo = (e.invoiceNo || e.id || "").toLowerCase();
        const supplier = (e.partner || "").toLowerCase();
        const noteText = (e.note || "").toLowerCase();
        const etaText = formatDDMMYYYY(etaIso).toLowerCase();
        const itemsText = (e.items || [])
          .map(i => {
            const p = products.find(prod => prod && prod.id === i.productId);
            return (p?.name || "").toLowerCase();
          })
          .join(" ");
        return (
          invNo.includes(q) ||
          supplier.includes(q) ||
          noteText.includes(q) ||
          etaText.includes(q) ||
          itemsText.includes(q)
        );
      }

      return true;
    });
  }, [allLogisticsEntries, historyPaymentFilter, historyStatusFilter, historySearch, products, todayIso]);

  const historyMetrics = useMemo(() => {
    const totalCount = allLogisticsEntries.length;
    const upcomingCount = allLogisticsEntries.filter(e => e.deliveryStatus !== "delivered").length;
    const overdueCount = allLogisticsEntries.filter(e => {
      if (e.deliveryStatus === "delivered") return false;
      const eta = getEntryExpectedDate(e);
      return !!eta && eta < todayIso;
    }).length;
    const totalValue = logisticsHistoryEntries.reduce((sum, e) => sum + getStockEntryGrandTotal(e), 0);
    const supplierCount = new Set(allLogisticsEntries.map(e => e.partner).filter(Boolean)).size;
    return { totalCount, upcomingCount, overdueCount, totalValue, supplierCount };
  }, [allLogisticsEntries, logisticsHistoryEntries, todayIso]);

  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [selectedSupplierId, setSelectedSupplierId] = useState("");
  const [purchaseCurrency, setPurchaseCurrency] = useState<"USD" | "MVR">("MVR");
  const [usdToMvrRate, setUsdToMvrRate] = useState<number>(15.42);

  const currSymbol = purchaseCurrency === "USD" ? "$" : "MVR ";
  const fmt = (val: number) =>
    `${currSymbol}${(val || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
      { id: "usr-logistics", employeeName: "Ali Logistics Officer", username: "logistics", role: "Logistics Officer" },
      { id: "usr-cashier", employeeName: "Ibrahim Cashier", username: "cashier", role: "Cashier" },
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
      } catch (err) {}
    };
    loadUsers();
    window.addEventListener("focus", loadUsers);
    return () => window.removeEventListener("focus", loadUsers);
  }, []);

  const availablePurchasePersonsList = useMemo(() => {
    const items = employeesList
      .map(u => ({
        name: (u.employeeName || u.username).trim(),
        role: u.role || "Staff",
      }))
      .filter(u => u.name.length > 0);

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

  const filteredPurchasePersonsList = useMemo(() => {
    if (!purchasePerson.trim()) return availablePurchasePersonsList;
    const q = purchasePerson.trim().toLowerCase();
    return availablePurchasePersonsList.filter(
      u => u.name.toLowerCase().includes(q) || u.role.toLowerCase().includes(q)
    );
  }, [availablePurchasePersonsList, purchasePerson]);

  const [showPurchasePersonSuggestions, setShowPurchasePersonSuggestions] = useState(false);
  const [purchasePersonSuggestionIdx, setPurchasePersonSuggestionIdx] = useState(0);

  const [date, setDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState(() =>
    addDaysToDate(new Date().toISOString().split("T")[0], 7)
  );
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().split("T")[0];
  });
  const [note, setNote] = useState("");
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState("");
  // Default to "not_delivered" (Upcoming) for tracking upcoming purchases & deliveries
  const [deliveryStatus, setDeliveryStatus] = useState<"delivered" | "not_delivered">("not_delivered");
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [logisticsUiMode, setLogisticsUiMode] = useState<"ui_3" | "standard">((): "ui_3" | "standard" => {
    const saved = localStorage.getItem("logistics_ui_mode");
    if (saved === "standard" || saved === "ui_1") return "standard";
    return "ui_3";
  });

  // Cart Items State (without godown & packing)
  const [cartItems, setCartItems] = useState<InvoiceItem[]>([]);

  // Pull Purchase Order State
  const [selectedPullPoId, setSelectedPullPoId] = useState("");

  const poEntries = useMemo(() => {
    return (entries || []).filter(e => {
      if (!e || e.type !== "in") return false;
      const isPO = e.subType === "purchase_order" || (e.invoiceNo && e.invoiceNo.startsWith("PO"));
      if (!isPO) return false;
      if ((e as any).isBilled || (e as any).isFulfilled) return false;
      return true;
    });
  }, [entries]);

  const handlePullPo = (poId: string) => {
    setSelectedPullPoId(poId);
    if (!poId) return;

    const po = poEntries.find(p => p && (p.id === poId || p.invoiceNo === poId));
    if (!po) {
      toast.error("Selected Purchase Order not found.");
      return;
    }

    const etaDefault = po.expectedDeliveryDate || expectedDeliveryDate;
    if (po.expectedDeliveryDate) {
      setExpectedDeliveryDate(po.expectedDeliveryDate);
      setItemExpectedDeliveryDate(po.expectedDeliveryDate);
    }

    if (po.items && po.items.length > 0) {
      setCartItems(
        po.items.map(it => {
          const prod = products.find(p => p && p.id === it.productId);
          const itemGst =
            prod?.gstPercent !== undefined && prod?.gstPercent !== null && !isNaN(Number(prod.gstPercent))
              ? Number(prod.gstPercent)
              : it.gstPercent !== undefined && it.gstPercent !== null
              ? Number(it.gstPercent)
              : 0;
          const qtyVal = Number(it.quantity) || 0;
          const rateVal =
            it.pricePerUnit && Number(it.pricePerUnit) > 0
              ? Number(it.pricePerUnit)
              : prod?.buyPrice
              ? Number(prod.buyPrice)
              : 0;
          const subVal = qtyVal * rateVal;
          const taxVal = subVal * (itemGst / 100);
          return {
            productId: it.productId,
            godown: "",
            quantity: qtyVal,
            pricePerUnit: rateVal,
            gstPercent: itemGst,
            subTotal: subVal,
            grandTotal: subVal + taxVal,
            expectedDeliveryDate: it.expectedDeliveryDate || etaDefault || undefined,
            expiryDate: it.expiryDate || undefined,
            unit: it.unit || prod?.unit || "kg",
          };
        })
      );
    } else if (po.productId && po.quantity) {
      const prod = products.find(p => p && p.id === po.productId);
      const itemGst =
        prod?.gstPercent !== undefined && prod?.gstPercent !== null && !isNaN(Number(prod.gstPercent))
          ? Number(prod.gstPercent)
          : 0;
      const qtyVal = Number(po.quantity) || 0;
      const rateVal =
        po.pricePerUnit && Number(po.pricePerUnit) > 0
          ? Number(po.pricePerUnit)
          : prod?.buyPrice
          ? Number(prod.buyPrice)
          : 0;
      const subVal = qtyVal * rateVal;
      const taxVal = subVal * (itemGst / 100);
      setCartItems([
        {
          productId: po.productId,
          godown: "",
          quantity: qtyVal,
          pricePerUnit: rateVal,
          gstPercent: itemGst,
          subTotal: subVal,
          grandTotal: subVal + taxVal,
          expectedDeliveryDate: etaDefault || undefined,
          expiryDate: po.expiryDate || undefined,
          unit: prod?.unit || "kg",
        },
      ]);
    }

    const matchedSupp = suppliers.find(s => s.name.toLowerCase().trim() === (po.partner || "").toLowerCase().trim());
    if (matchedSupp) {
      setSelectedSupplierId(matchedSupp.id);
      setSupplierSearch(matchedSupp.name);
      setPurchaseCurrency(po.currency === "USD" || matchedSupp.currency === "USD" ? "USD" : "MVR");
    } else if (po.partner) {
      setSupplierSearch(po.partner);
      setPurchaseCurrency(po.currency === "USD" ? "USD" : "MVR");
    }
    if (po.currencyRate) setUsdToMvrRate(po.currencyRate);

    const personName = po.purchasePerson || po.salesPerson || "";
    if (personName) setPurchasePerson(personName);

    const poRef = po.invoiceNo || `PO-${po.id.slice(0, 6)}`;
    setNote(`Upcoming shipment against Purchase Order #${poRef}`);
    toast.success(`Pulled Purchase Order #${poRef} into Logistics!`);
  };

  // Product Line Input State (NO godown, NO packing, WITH itemExpectedDeliveryDate)
  const [productId, setProductId] = useState("");
  const [itemExpectedDeliveryDate, setItemExpectedDeliveryDate] = useState(() =>
    addDaysToDate(new Date().toISOString().split("T")[0], 7)
  );
  const [quantity, setQuantity] = useState("");
  const [rate, setRate] = useState("");
  const [gstPercent, setGstPercent] = useState<number>(12);
  const [itemExpiryDate, setItemExpiryDate] = useState("");

  // Sync purchase-level expectedDeliveryDate to item-level default & existing matching cart items
  const handleHeaderExpectedDeliveryChange = (newIso: string) => {
    const prevEta = expectedDeliveryDate;
    setExpectedDeliveryDate(newIso);
    setItemExpectedDeliveryDate(newIso);
    setCartItems(prev =>
      prev.map(it =>
        !it.expectedDeliveryDate || it.expectedDeliveryDate === prevEta
          ? { ...it, expectedDeliveryDate: newIso }
          : it
      )
    );
  };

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
  const [showGstSuggestions, setShowGstSuggestions] = useState(false);
  const [gstSuggestionIdx, setGstSuggestionIdx] = useState(0);

  // Focus Refs
  const partnerInputRef = useRef<HTMLInputElement>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const expectedDeliveryInputRef = useRef<HTMLInputElement>(null);
  const dueDateInputRef = useRef<HTMLInputElement>(null);
  const purchasePersonInputRef = useRef<HTMLInputElement>(null);
  const noteInputRef = useRef<HTMLInputElement>(null);
  const productSearchRef = useRef<HTMLInputElement>(null);
  const itemExpectedDeliveryRef = useRef<HTMLInputElement>(null);
  const quantityInputRef = useRef<HTMLInputElement>(null);
  const rateInputRef = useRef<HTMLInputElement>(null);
  const gstPercentInputRef = useRef<HTMLInputElement>(null);
  const itemExpiryDateInputRef = useRef<HTMLInputElement>(null);

  const clearLogisticsForm = () => {
    if (setActiveEditRecord) setActiveEditRecord(null);
    const defaultEta = addDaysToDate(new Date().toISOString().split("T")[0], 7);
    setEditingEntryId(null);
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
    setExpectedDeliveryDate(defaultEta);
    setItemExpectedDeliveryDate(defaultEta);
    setDeliveryStatus("not_delivered");
  };

  const handleStartNew = () => {
    clearLogisticsForm();
    setViewMode("new");
  };

  useEffect(() => {
    handleStartNewRef.current = handleStartNew;
  });

  // Load record for editing if passed via activeEditRecord
  useEffect(() => {
    if (!activeEditRecord) return;
    if (activeEditRecord.type !== "in") return;

    const isLogisticsRec =
      activeEditRecord.subType === "logistics" ||
      (activeEditRecord.invoiceNo && activeEditRecord.invoiceNo.toUpperCase().startsWith("LOG"));

    if (isLogisticsRec) {
      setEditingEntryId(activeEditRecord.id);
    } else {
      setEditingEntryId(null);
    }

    const resolvedEta =
      activeEditRecord.expectedDeliveryDate ||
      activeEditRecord.items?.find((it: any) => it.expectedDeliveryDate)?.expectedDeliveryDate ||
      expectedDeliveryDate;

    setExpectedDeliveryDate(resolvedEta);
    setItemExpectedDeliveryDate(resolvedEta);

    if (activeEditRecord.items && activeEditRecord.items.length > 0) {
      setCartItems(
        activeEditRecord.items.map((it: InvoiceItem) => ({
          ...it,
          godown: "",
          packingType: undefined,
          expectedDeliveryDate: it.expectedDeliveryDate || resolvedEta,
        }))
      );
    } else if (activeEditRecord.productId && activeEditRecord.quantity) {
      const prod = products.find(p => p && p.id === activeEditRecord.productId);
      const subVal = (activeEditRecord.quantity || 0) * (activeEditRecord.pricePerUnit || prod?.buyPrice || 0);
      const gstVal = activeEditRecord.gstPercent ?? prod?.gstPercent ?? 0;
      setCartItems([
        {
          productId: activeEditRecord.productId,
          godown: "",
          quantity: activeEditRecord.quantity,
          pricePerUnit: activeEditRecord.pricePerUnit || prod?.buyPrice || 0,
          gstPercent: gstVal,
          subTotal: subVal,
          grandTotal: activeEditRecord.grandTotal || subVal * (1 + gstVal / 100),
          expectedDeliveryDate: resolvedEta,
        },
      ]);
    }

    const matchedSupp = suppliers.find(
      s => s.name.toLowerCase().trim() === (activeEditRecord.partner || "").toLowerCase().trim()
    );
    if (matchedSupp) {
      setSelectedSupplierId(matchedSupp.id);
      setSupplierSearch(matchedSupp.name);
      setPurchaseCurrency(activeEditRecord.currency === "USD" || matchedSupp.currency === "USD" ? "USD" : "MVR");
    } else if (activeEditRecord.partner) {
      setSupplierSearch(activeEditRecord.partner);
      setPurchaseCurrency(activeEditRecord.currency === "USD" ? "USD" : "MVR");
    }
    if (activeEditRecord.currencyRate) setUsdToMvrRate(activeEditRecord.currencyRate);
    if (activeEditRecord.purchasePerson || activeEditRecord.salesPerson) {
      setPurchasePerson(activeEditRecord.purchasePerson || activeEditRecord.salesPerson);
    }
    if (activeEditRecord.date) setDate(activeEditRecord.date);
    if (activeEditRecord.supplierInvoiceNo) setSupplierInvoiceNo(activeEditRecord.supplierInvoiceNo);
    if (activeEditRecord.paymentType) {
      setPaymentType(activeEditRecord.paymentType === "credit" ? "credit" : "cash");
    }
    setDeliveryStatus(activeEditRecord.deliveryStatus === "delivered" ? "delivered" : "not_delivered");
    setNote(activeEditRecord.note || "");
    setViewMode("new");

    if (setActiveEditRecord) {
      setTimeout(() => setActiveEditRecord(null), 50);
    }
  }, [activeEditRecord]);

  const activeProduct = useMemo(() => {
    return products.find(p => p && p.id === productId) || null;
  }, [productId, products]);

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
      }
      itemExpiryDateInputRef.current?.focus();
    } else if (e.key === "Escape") {
      setShowGstSuggestions(false);
    }
  };

  useEffect(() => {
    if (viewMode === "new") {
      const focusFirstInput = () => {
        if (partnerInputRef.current) {
          partnerInputRef.current.focus();
          partnerInputRef.current.select();
          setShowSupplierSuggestions(false);
        } else if (productSearchRef.current) {
          productSearchRef.current.focus();
        }
      };
      const t1 = setTimeout(focusFirstInput, 60);
      return () => clearTimeout(t1);
    }
  }, [viewMode, logisticsUiMode]);

  useEffect(() => {
    const activeEl = document.querySelector("[data-active='true']");
    if (activeEl) {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }, [suggestionIdx, supplierSuggestionIdx]);

  const supplierSuggestions = useMemo(() => {
    const list = suppliers || [];
    if (!supplierSearch.trim()) return list;
    const q = supplierSearch.trim().toLowerCase();
    const startsWith = list.filter(s => s && s.name && s.name.toLowerCase().startsWith(q));
    const includes = list.filter(
      s => s && s.name && !s.name.toLowerCase().startsWith(q) && s.name.toLowerCase().includes(q)
    );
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
      if (supplierSuggestions.length > 0 && showSupplierSuggestions) {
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
      toast.info(`Supplier "${supp.name}" currency is USD ($). Logistics purchase set to USD.`);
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

  const activeSupplier = useMemo(() => {
    if (selectedSupplierId === "NEW_PARTNER") return null;
    return suppliers.find(s => s && s.id === selectedSupplierId) || null;
  }, [selectedSupplierId, suppliers]);

  // Direct Product Suggestions (without packing variants or godown partitioning)
  const suggestions = useMemo(() => {
    const rawList = (products || []).filter(p => p && p.name);
    const trimmed = productSearch.trim();
    if (!trimmed || (activeProduct && trimmed.toLowerCase() === activeProduct.name.toLowerCase())) {
      return [...rawList].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    }
    const q = trimmed.toLowerCase();
    const startsWith = rawList
      .filter(p => p.name.toLowerCase().startsWith(q))
      .sort((a, b) => a.name.localeCompare(b.name));
    const includes = rawList
      .filter(
        p =>
          !p.name.toLowerCase().startsWith(q) &&
          (p.name.toLowerCase().includes(q) ||
            (p.category && p.category.toLowerCase().includes(q)) ||
            ((p as any).itemCode && String((p as any).itemCode).toLowerCase().includes(q)) ||
            (p.unit && p.unit.toLowerCase().includes(q)))
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    return [...startsWith, ...includes];
  }, [productSearch, products, activeProduct]);

  useEffect(() => {
    if (activeProduct) {
      setRate(String(activeProduct.buyPrice || 0));
      setGstPercent(
        activeProduct.gstPercent !== undefined && activeProduct.gstPercent !== null
          ? Number(activeProduct.gstPercent)
          : 0
      );
    }
  }, [productId]);

  // Global keyboard shortcuts inside Logistics Console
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
        handleSaveLogisticsPurchase();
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
          toast.info("Logistics purchase cart cleared.");
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKeys);
    return () => window.removeEventListener("keydown", handleGlobalKeys);
  }, [cartItems, selectedSupplierId, supplierSearch, date, expectedDeliveryDate, note, activeSupplier, paymentType, deliveryStatus]);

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
        setSuggestionIdx(Math.min(suggestions.length - 1, suggestionIdx + 1));
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!showSuggestions) {
        setShowSuggestions(true);
        setSuggestionIdx(Math.max(0, suggestions.length - 1));
      } else if (suggestions.length > 0) {
        setSuggestionIdx(Math.max(0, suggestionIdx - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (suggestions.length > 0 && showSuggestions) {
        const selected = suggestions[suggestionIdx] || suggestions[0];
        handleSelectSuggestion(selected);
      } else {
        if (itemExpectedDeliveryRef.current) itemExpectedDeliveryRef.current.focus();
        else quantityInputRef.current?.focus();
      }
    } else if (e.key === "Escape") {
      setShowSuggestions(false);
    }
  };

  const handleSelectSuggestion = (prod: Product) => {
    setProductId(prod.id);
    setProductSearch(prod.name);
    setShowSuggestions(false);
    setRate(String(prod.buyPrice || 0));
    setGstPercent(prod.gstPercent !== undefined && prod.gstPercent !== null ? Number(prod.gstPercent) : 0);
    const defaultExp = new Date(Date.now() + (prod.expiryDays || 365) * 86400000).toISOString().split("T")[0];
    setItemExpiryDate(defaultExp);
    if (!itemExpectedDeliveryDate) {
      setItemExpectedDeliveryDate(expectedDeliveryDate || addDaysToDate(date, 7));
    }

    setTimeout(() => {
      if (itemExpectedDeliveryRef.current) itemExpectedDeliveryRef.current.focus();
      else quantityInputRef.current?.focus();
    }, 50);
  };

  const handleAddItem = (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (!selectedSupplierId && !supplierSearch.trim()) {
      toast.error("Please select or enter Supplier Name first!");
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
    const resolvedEta = itemExpectedDeliveryDate || expectedDeliveryDate;
    if (!resolvedEta) {
      toast.error("Please enter an Expected Delivery Date for the purchase!");
      if (itemExpectedDeliveryRef.current) itemExpectedDeliveryRef.current.focus();
      else expectedDeliveryInputRef.current?.focus();
      return;
    }
    if (!quantity || Number(quantity) <= 0) {
      toast.error("Please enter a valid quantity.");
      quantityInputRef.current?.focus();
      return;
    }
    if (!rate || Number(rate) <= 0) {
      toast.error("Please enter a valid buy rate.");
      rateInputRef.current?.focus();
      return;
    }

    const qtyVal = Number(quantity);
    const rateVal = Number(rate);
    const gstVal = gstPercent;
    const subTotalVal = qtyVal * rateVal;
    const taxVal = subTotalVal * (gstVal / 100);

    const newItem: InvoiceItem = {
      productId,
      godown: "",
      quantity: qtyVal,
      pricePerUnit: rateVal,
      gstPercent: gstVal,
      subTotal: subTotalVal,
      grandTotal: subTotalVal + taxVal,
      expectedDeliveryDate: resolvedEta,
      expiryDate: itemExpiryDate || undefined,
      unit: activeProduct?.unit || "kg",
    };

    if (!expectedDeliveryDate && resolvedEta) {
      setExpectedDeliveryDate(resolvedEta);
    }

    setCartItems(prev => [...prev, newItem]);

    setProductId("");
    setProductSearch("");
    setQuantity("");
    setRate("");
    setItemExpiryDate("");
    setShowSuggestions(false);
    toast.success(`${activeProduct?.name} added to logistics purchase ledger.`);
    productSearchRef.current?.focus();
  };

  const handleRemoveItem = (index: number) => {
    setCartItems(prev => prev.filter((_, i) => i !== index));
    toast.info("Item removed from logistics ledger.");
  };

  const handleUpdateCartItem = (index: number, updates: Partial<InvoiceItem>) => {
    setCartItems(prev => {
      const copy = [...prev];
      const item = { ...copy[index], ...updates, godown: "", packingType: undefined };

      if (updates.productId) {
        const prod = products.find(p => p && p.id === updates.productId);
        if (prod) {
          if (updates.pricePerUnit === undefined) item.pricePerUnit = prod.buyPrice;
          item.gstPercent = prod.gstPercent ?? 0;
          item.unit = prod.unit || "kg";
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
      setPurchaseCurrency(newSupp.currency === "USD" ? "USD" : "MVR");
      return true;
    }
    return false;
  };

  const renderEtaStatusBadge = (etaStr?: string, isDelivered?: boolean) => {
    if (isDelivered) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] tabular-nums font-bold bg-primary/15 text-primary border border-primary/25">
          <CircleCheck size={11} /> Delivered
        </span>
      );
    }
    if (!etaStr) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] tabular-nums font-bold bg-secondary text-muted-foreground border border-border">
          ETA Pending
        </span>
      );
    }
    const days = getDaysRemainingFromExpiry(etaStr);
    if (days === undefined) return null;
    if (days < 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] tabular-nums font-bold bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30">
          <AlertTriangle size={11} /> Overdue ({Math.abs(days)}d)
        </span>
      );
    }
    if (days === 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] tabular-nums font-bold bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40 animate-pulse">
          <Truck size={11} /> Arriving Today
        </span>
      );
    }
    if (days <= 3) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] tabular-nums font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
          <Clock size={11} /> In {days}d
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] tabular-nums font-bold bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30">
        <CalendarClock size={11} /> In {days}d
      </span>
    );
  };

  async function handleSaveLogisticsPurchase() {
    if (cartItems.length === 0) {
      toast.error("Logistics cart is empty! Please add products to track.");
      productSearchRef.current?.focus();
      return;
    }
    if (!activeSupplier && !supplierSearch.trim()) {
      toast.error("Please select or enter a Supplier Vendor.");
      partnerInputRef.current?.focus();
      return;
    }
    const primaryEta =
      expectedDeliveryDate ||
      cartItems.find(i => i.expectedDeliveryDate)?.expectedDeliveryDate ||
      "";
    if (!primaryEta) {
      toast.error("Please specify the Expected Delivery Date of the purchase.");
      expectedDeliveryInputRef.current?.focus();
      return;
    }

    const partnerName = activeSupplier ? activeSupplier.name : supplierSearch.trim();
    const cleanSuppInv = supplierInvoiceNo.trim();
    const normalizedItems: InvoiceItem[] = cartItems.map(it => ({
      ...it,
      godown: "",
      packingType: undefined,
      expectedDeliveryDate: it.expectedDeliveryDate || primaryEta,
      deliveryStatus,
    }));

    setSubmitting(true);

    if (editingEntryId && onUpdateEntry) {
      onUpdateEntry(editingEntryId, {
        date,
        expectedDeliveryDate: primaryEta,
        dueDate: paymentType === "credit" ? dueDate || undefined : undefined,
        partner: partnerName,
        salesPerson: purchasePerson.trim() || undefined,
        purchasePerson: purchasePerson.trim() || undefined,
        note: note || `Upcoming Purchase Delivery (ETA: ${formatDDMMYYYY(primaryEta)})`,
        paymentType,
        partnerAddress: activeSupplier ? activeSupplier.address : "N/A",
        partnerPhone: activeSupplier ? activeSupplier.phone : "N/A",
        partnerGST: activeSupplier ? activeSupplier.gstNo : "URP",
        items: normalizedItems,
        subTotal: invoiceTotals.subTotal,
        grandTotal: invoiceTotals.grandTotal,
        supplierInvoiceNo: cleanSuppInv || undefined,
        currency: purchaseCurrency,
        currencyRate: purchaseCurrency === "USD" ? usdToMvrRate : 1,
        deliveryStatus,
      });
      setSubmitting(false);
      toast.success("Logistics shipment record updated!");
      clearLogisticsForm();
      setViewMode("history");
      return;
    }

    const pulledPo = poEntries.find(p => p && p.id === selectedPullPoId);
    const poNoStr = pulledPo ? pulledPo.invoiceNo || `PO-${pulledPo.id.slice(0, 6)}` : undefined;

    const payload = {
      type: "in" as const,
      date,
      expectedDeliveryDate: primaryEta,
      dueDate: paymentType === "credit" ? dueDate || undefined : undefined,
      partner: partnerName,
      salesPerson: purchasePerson.trim() || undefined,
      purchasePerson: purchasePerson.trim() || undefined,
      note: note || `Upcoming Purchase Delivery (ETA: ${formatDDMMYYYY(primaryEta)})`,
      paymentType,
      partnerAddress: activeSupplier ? activeSupplier.address : "N/A",
      partnerPhone: activeSupplier ? activeSupplier.phone : "N/A",
      partnerGST: activeSupplier ? activeSupplier.gstNo : "URP",
      items: normalizedItems,
      subType: "logistics",
      payments: [{ method: paymentType, amount: invoiceTotals.grandTotal }],
      poNo: poNoStr,
      supplierInvoiceNo: cleanSuppInv || undefined,
      currency: purchaseCurrency,
      currencyRate: purchaseCurrency === "USD" ? usdToMvrRate : 1,
      deliveryStatus,
    };

    const entry = await onAddEntry(payload);
    setSubmitting(false);
    if (entry) {
      clearLogisticsForm();
      partnerInputRef.current?.focus();
      setViewMode("history");
    }
  }

  const isReadOnlyAll = activeCompanyId === "all";

  const handleSelectEntryForEdit = (e: StockEntry) => {
    setEditingEntryId(e.id);
    const eta = getEntryExpectedDate(e) || addDaysToDate(e.date || todayIso, 7);
    setExpectedDeliveryDate(eta);
    setItemExpectedDeliveryDate(eta);

    if (e.items && e.items.length > 0) {
      setCartItems(
        e.items.map(it => ({
          ...it,
          godown: "",
          packingType: undefined,
          expectedDeliveryDate: it.expectedDeliveryDate || eta,
        }))
      );
    } else if (e.productId && e.quantity) {
      const subVal = (e.quantity || 0) * (e.pricePerUnit || 0);
      setCartItems([
        {
          productId: e.productId,
          godown: "",
          quantity: e.quantity,
          pricePerUnit: e.pricePerUnit || 0,
          gstPercent: e.gstPercent ?? 12,
          subTotal: subVal,
          grandTotal: e.grandTotal || subVal * 1.12,
          expectedDeliveryDate: eta,
        },
      ]);
    }
    const matchedSupp = suppliers.find(s => s.name.toLowerCase().trim() === (e.partner || "").toLowerCase().trim());
    if (matchedSupp) {
      setSelectedSupplierId(matchedSupp.id);
      setSupplierSearch(matchedSupp.name);
      setPurchaseCurrency(e.currency === "USD" || matchedSupp.currency === "USD" ? "USD" : "MVR");
    } else if (e.partner) {
      setSelectedSupplierId("");
      setSupplierSearch(e.partner);
      setPurchaseCurrency(e.currency === "USD" ? "USD" : "MVR");
    }
    if (e.currencyRate) setUsdToMvrRate(e.currencyRate);
    if (e.date) setDate(e.date);
    if (e.supplierInvoiceNo) setSupplierInvoiceNo(e.supplierInvoiceNo);
    if (e.purchasePerson || e.salesPerson) setPurchasePerson(e.purchasePerson || e.salesPerson || "");
    if (e.paymentType) setPaymentType(e.paymentType === "credit" ? "credit" : "cash");
    setDeliveryStatus(e.deliveryStatus === "delivered" ? "delivered" : "not_delivered");
    setNote(e.note || "");
    setViewMode("new");
    toast.success(`Re-opened Logistics Record #${e.invoiceNo || e.id.slice(0, 6)} for editing!`);
  };

  if (viewMode === "history" || isReadOnlyAll) {
    return (
      <div className="space-y-4 font-sans text-foreground">
        {/* Header Bar with New Logistics Entry Button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card border border-border p-4 rounded-lg shadow-sm">
          <div>
            <h2 className="text-xl font-bold text-foreground font-serif tracking-tight flex items-center gap-2">
              <Truck size={20} className="text-cyan-600" />
              Logistics — Upcoming Deliveries & Purchases History
            </h2>
            <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
              Track upcoming purchase shipments, expected delivery dates, and supplier arrival schedules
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
              <Plus size={16} /> + New Logistics Purchase{" "}
              <span className="text-[10px] opacity-90 tabular-nums bg-rose-800/80 px-1.5 py-0.5 rounded border border-rose-400/40">
                [Alt + K]
              </span>
            </button>
          )}
        </div>

        {/* Analytics Visualizer Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
            <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">
              Total Tracked Purchases
            </span>
            <span className="text-2xl font-bold font-mono text-foreground">{historyMetrics.totalCount} Shipments</span>
          </div>

          <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
            <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">
              Upcoming / Pending Deliveries
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono text-amber-600 dark:text-amber-400">
                {historyMetrics.upcomingCount} Pending
              </span>
              {historyMetrics.overdueCount > 0 && (
                <span className="text-[10px] tabular-nums font-bold px-1.5 py-0.5 rounded bg-red-500/15 text-red-600 border border-red-500/30">
                  {historyMetrics.overdueCount} Overdue
                </span>
              )}
            </div>
          </div>

          <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
            <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">
              Tracked Purchase Value
            </span>
            <span className="text-2xl font-bold font-mono text-primary">
              Rf {historyMetrics.totalValue.toLocaleString("en-US", { maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
            <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">
              Supplier Accounts
            </span>
            <span className="text-2xl font-bold font-mono text-foreground">{historyMetrics.supplierCount} Vendors</span>
          </div>
        </div>

        {/* Search & Filter Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border p-3 rounded-lg shadow-sm">
          <div className="relative w-full sm:w-80">
            <input
              type="text"
              value={historySearch}
              onChange={e => setHistorySearch(e.target.value)}
              placeholder="Search ref #, supplier, item, ETA date..."
              className="w-full pl-9 pr-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Search size={14} className="absolute left-3 top-2.5 text-muted-foreground" />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] tabular-nums text-muted-foreground uppercase">Shipment:</span>
              {(
                [
                  { id: "all", label: "All" },
                  { id: "upcoming", label: "Upcoming" },
                  { id: "overdue", label: "Overdue" },
                  { id: "delivered", label: "Delivered" },
                ] as const
              ).map(st => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setHistoryStatusFilter(st.id)}
                  className={`px-2.5 py-1 rounded-md text-[10px] tabular-nums font-bold border transition-all cursor-pointer ${
                    historyStatusFilter === st.id
                      ? "bg-cyan-600 text-white border-cyan-600 shadow-sm"
                      : "bg-secondary/40 text-muted-foreground border-border hover:bg-secondary"
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[10px] tabular-nums text-muted-foreground uppercase">Payment:</span>
              {(["all", "cash", "credit"] as const).map(mode => (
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
          </div>
        </div>

        {/* History Table */}
        <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-sans">
              <thead className="bg-secondary/50 text-muted-foreground tabular-nums text-[10px] uppercase border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-semibold">Logistics Ref #</th>
                  <th className="px-4 py-3 font-semibold">Purchase Date</th>
                  <th className="px-4 py-3 font-semibold">Expected Delivery</th>
                  <th className="px-4 py-3 font-semibold">Supplier Account</th>
                  <th className="px-4 py-3 font-semibold text-left">Items / Products</th>
                  <th className="px-4 py-3 font-semibold text-right">Grand Total (MVR / USD)</th>
                  <th className="px-4 py-3 font-semibold text-center">Payment</th>
                  <th className="px-4 py-3 font-semibold text-center">Delivery Status</th>
                  <th className="px-4 py-3 font-semibold text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {logisticsHistoryEntries.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground tabular-nums text-xs">
                      Zero shipment entries match the current filter. Select "+ New Logistics Purchase" above to schedule an incoming delivery.
                    </td>
                  </tr>
                ) : (
                  logisticsHistoryEntries.map(e => {
                    const amt = getStockEntryGrandTotal(e);
                    const itemsCount = e.items?.length || (e.quantity ? 1 : 0);
                    const etaIso = getEntryExpectedDate(e);
                    const isDelivered = e.deliveryStatus === "delivered";

                    return (
                      <tr
                        key={e.id}
                        onClick={() => {
                          if (isReadOnlyAll) {
                            onViewInvoice && onViewInvoice(e);
                          } else {
                            handleSelectEntryForEdit(e);
                          }
                        }}
                        className="hover:bg-cyan-500/10 dark:hover:bg-cyan-950/30 transition-colors cursor-pointer group"
                        title={
                          isReadOnlyAll
                            ? "Click to view shipment slip"
                            : "Click to re-open shipment in Logistics Console"
                        }
                      >
                        <td className="px-4 py-3 font-mono font-bold text-rose-600 dark:text-rose-400">
                          {!isReadOnlyAll && ""}#{e.invoiceNo || `LOG-${e.id.slice(0, 6)}`}
                        </td>
                        <td className="px-4 py-3 font-mono text-muted-foreground">{formatDDMMYYYY(e.date)}</td>
                        <td className="px-4 py-3 font-mono">
                          <div className="flex flex-col gap-1">
                            <span className="font-bold text-foreground">
                              {etaIso ? formatDDMMYYYY(etaIso) : "Not Set"}
                            </span>
                            <div>{renderEtaStatusBadge(etaIso, isDelivered)}</div>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-semibold text-foreground group-hover:text-rose-600">
                          {e.partner || "Standard Supplier"}
                        </td>
                        <td
                          className="px-4 py-3 text-left font-mono max-w-xs truncate"
                          title={
                            e.items && e.items.length > 0
                              ? e.items
                                  .map(
                                    i =>
                                      `${i.quantity}x ${
                                        products.find(p => p && p.id === i.productId)?.name || "Product"
                                      }`
                                  )
                                  .join(", ")
                              : `${e.quantity || 1}x ${
                                  products.find(p => p && p.id === e.productId)?.name || "Product"
                                }`
                          }
                        >
                          <div className="font-bold text-foreground text-xs truncate">
                            {e.items && e.items.length > 0
                              ? e.items
                                  .map(
                                    i =>
                                      `${i.quantity}x ${
                                        products.find(p => p && p.id === i.productId)?.name || "Product"
                                      }`
                                  )
                                  .join(", ")
                              : `${e.quantity || 1}x ${
                                  products.find(p => p && p.id === e.productId)?.name || "Product"
                                }`}
                          </div>
                          <div className="text-[10px] text-muted-foreground font-sans">
                            ({itemsCount} {itemsCount === 1 ? "item" : "items"})
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-primary">
                          {e.currency === "USD"
                            ? `$${amt.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : `Rf ${amt.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                          {e.currency === "USD" && (
                            <div className="text-[10px] text-muted-foreground font-normal">
                              (≈ Rf {(amt * (e.currencyRate || 15.42)).toLocaleString("en-US", { maximumFractionDigits: 2 })})
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] tabular-nums font-bold uppercase ${
                              e.paymentType === "credit"
                                ? "bg-amber-500/10 text-amber-600 border border-amber-500/30"
                                : "bg-primary/10 text-primary border border-primary/25"
                            }`}
                          >
                            {e.paymentType || "Cash"}
                          </span>
                        </td>
                        <td
                          className="px-4 py-3 text-center"
                          onClick={ev => {
                            ev.stopPropagation();
                          }}
                        >
                          {isReadOnlyAll ? (
                            <span
                              className={`px-2.5 py-1 rounded-lg text-[10px] tabular-nums font-bold ${
                                isDelivered
                                  ? "bg-primary/20 text-primary border border-primary/25"
                                  : "bg-amber-500/20 text-amber-600 border border-amber-500/40"
                              }`}
                            >
                              {isDelivered ? "✓ DELIVERED" : "UPCOMING"}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (onUpdateDeliveryStatus) {
                                  onUpdateDeliveryStatus(e.id, isDelivered ? "not_delivered" : "delivered");
                                }
                              }}
                              className={`px-3 py-1 rounded-lg text-[11px] tabular-nums font-extrabold border shadow-xs cursor-pointer transition-all ${
                                isDelivered
                                  ? "bg-primary/20 text-primary border-primary/25 hover:bg-primary/30"
                                  : "bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/30"
                              }`}
                              title="Click to toggle shipment delivery status"
                            >
                              {isDelivered ? "✓ DELIVERED" : "UPCOMING"}
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            {!isReadOnlyAll && (
                              <button
                                type="button"
                                onClick={ev => {
                                  ev.stopPropagation();
                                  if (setActiveEditRecord) setActiveEditRecord({ ...e, subType: "billing" });
                                  if (setPage) setPage("purchase-billing");
                                  toast.success(
                                    `Loaded Logistics #${e.invoiceNo || e.id.slice(0, 6)} into Purchase Billing (select Godown to inward stock)`
                                  );
                                }}
                                className="px-2 py-1 bg-primary hover:bg-primary/90 text-white rounded text-[11px] tabular-nums font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer"
                                title="Convert upcoming purchase into Purchase Billing"
                              >
                                <SlidersHorizontal size={11} /> To Bill
                              </button>
                            )}
                            {!isReadOnlyAll && (
                              <button
                                type="button"
                                onClick={ev => {
                                  ev.stopPropagation();
                                  handleSelectEntryForEdit(e);
                                }}
                                className="px-2.5 py-1 bg-primary text-primary-foreground hover:bg-primary/90 rounded text-[11px] tabular-nums font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer"
                              >
                                Edit
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={ev => {
                                ev.stopPropagation();
                                onViewInvoice && onViewInvoice(e);
                              }}
                              className="px-2.5 py-1 bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded text-[11px] tabular-nums font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer size={12} /> Print
                            </button>
                            {!isReadOnlyAll && (
                              <button
                                type="button"
                                onClick={async ev => {
                                  ev.stopPropagation();
                                  ev.preventDefault();
                                  const refNo = e.invoiceNo || `LOG-${e.id.slice(0, 6)}`;
                                  if (
                                    window.confirm(
                                      `Are you sure you want to delete logistics record ${refNo} from the system?`
                                    )
                                  ) {
                                    if (onDeleteEntry) {
                                      await onDeleteEntry(e.id);
                                    }
                                  }
                                }}
                                className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white rounded text-[11px] tabular-nums font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer transition-all"
                                title="Delete logistics record"
                              >
                                <Trash2 size={12} /> Delete
                              </button>
                            )}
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

        {/* Bottom Prominent New Logistics Purchase Button */}
        {!isReadOnlyAll && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={handleStartNew}
              className="px-6 py-3 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-mono text-sm font-bold flex items-center gap-2 shadow-lg hover:shadow-xl transition-all cursor-pointer"
            >
              <Plus size={18} /> + Create New Logistics Purchase{" "}
              <span className="text-[11px] opacity-90 tabular-nums bg-rose-800/80 px-2 py-0.5 rounded border border-rose-400/40">
                [Alt + K]
              </span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Navigation Bar with UI Mode Toggles, Currency & AI PDF Reader */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border p-3 rounded-lg shadow-sm">
        <div className="flex items-center gap-3">
          <span className="text-xs tabular-nums text-foreground font-bold pl-2 flex items-center gap-1.5">
            Logistics Console ({pageTitle} — Upcoming Deliveries & Purchases)
          </span>
          <button
            type="button"
            onClick={() => setViewMode("history")}
            className="px-3 py-1 rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer bg-secondary hover:bg-secondary/80 text-foreground border border-border"
          >
            <History size={14} />
            Logistics History [Ctrl+V]
          </button>
          {editingEntryId && (
            <span className="px-2 py-0.5 rounded-md text-[10px] tabular-nums font-bold bg-amber-500/15 text-amber-600 border border-amber-500/30">
              Editing Existing Shipment
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border shadow-inner">
          <button
            type="button"
            onClick={() => {
              setLogisticsUiMode("ui_3");
              localStorage.setItem("logistics_ui_mode", "ui_3");
              toast.info("Switched to UI 3: Widescreen Logistics Ribbon");
            }}
            className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all cursor-pointer ${
              logisticsUiMode === "ui_3"
                ? "bg-rose-600 text-white shadow-md font-bold"
                : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            UI 3 (WIDESCREEN)
          </button>
          <button
            type="button"
            onClick={() => {
              setLogisticsUiMode("standard");
              localStorage.setItem("logistics_ui_mode", "standard");
              toast.info("Switched to UI 1: Standard Full Page");
            }}
            className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all cursor-pointer ${
              logisticsUiMode === "standard"
                ? "bg-primary text-primary-foreground shadow-md"
                : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            UI 1 (FULL)
          </button>
        </div>

        {/* Currency Switcher Toggle */}
        <div className="flex items-center gap-1.5 bg-secondary/50 p-1 rounded-lg border border-border shadow-inner">
          <span className="text-[10px] tabular-nums text-muted-foreground uppercase px-1 font-bold">Currency:</span>
          <button
            type="button"
            onClick={() => {
              setPurchaseCurrency("MVR");
              toast.info("Switched logistics currency to MVR (Rf)");
            }}
            className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all cursor-pointer ${
              purchaseCurrency === "MVR"
                ? "bg-primary text-white shadow-md font-bold"
                : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            Rf MVR
          </button>
          <button
            type="button"
            onClick={() => {
              setPurchaseCurrency("USD");
              toast.info("Switched logistics currency to USD ($)");
            }}
            className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all cursor-pointer ${
              purchaseCurrency === "USD"
                ? "bg-blue-600 text-white shadow-md font-bold"
                : "text-muted-foreground hover:bg-secondary/70"
            }`}
          >
            $ USD
          </button>
          {purchaseCurrency === "USD" && (
            <span className="text-[10px] tabular-nums font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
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
          className="w-full sm:w-auto justify-center px-3.5 py-1.5 bg-primary text-white rounded-lg text-xs tabular-nums font-bold flex items-center gap-2 shadow-md hover:shadow-lg transition-all cursor-pointer"
        >
          <SlidersHorizontal size={14} className="shrink-0 text-yellow-300" />
          <span className="truncate">AI PDF Invoice Reader & Auto-Cart Filler</span>
        </button>
      </div>

      {logisticsUiMode === "ui_3" ? (
        <div className="min-h-0 lg:h-[calc(100dvh-6.2rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-sm p-3 gap-2.5 font-sans text-foreground relative">
          {/* 1. TOP HEADER RIBBON: Supplier Vendor Account, Expected Delivery Date & Controls */}
          <div className="bg-secondary/20 border border-border p-3 rounded-lg space-y-2.5 flex-shrink-0 shadow-sm relative z-20">
            <div className="flex flex-wrap items-end gap-2.5 sm:gap-3">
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
                      <span
                        className={`text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded border ${
                          activeSupplier.currency === "USD"
                            ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                            : "bg-primary/10 text-primary border-primary/25"
                        }`}
                      >
                        CURRENCY: {activeSupplier.currency === "USD" ? "$ USD" : "Rf MVR"}
                      </span>
                    </>
                  )}
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0 z-20">
                    <input
                      ref={partnerInputRef}
                      value={supplierSearch}
                      autoComplete="new-password"
                      name="logistics_supplier_vendor_search"
                      spellCheck={false}
                      onChange={e => {
                        const val = e.target.value;
                        setSupplierSearch(val);
                        setShowSupplierSuggestions(true);
                        setSupplierSuggestionIdx(0);
                        if (val.trim()) {
                          const q = val.trim().toLowerCase();
                          const match = suppliers.find(
                            s => s && s.name && (s.name.toLowerCase().startsWith(q) || s.name.toLowerCase().includes(q))
                          );
                          if (match) {
                            setSelectedSupplierId(match.id);
                            if (match.currency === "USD") setPurchaseCurrency("USD");
                            else if (match.currency === "MVR") setPurchaseCurrency("MVR");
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
                      <div className="absolute left-0 right-0 sm:right-auto mt-1.5 w-full sm:min-w-[360px] md:min-w-[440px] max-w-[calc(100vw-2rem)] max-h-72 overflow-y-auto bg-popover dark:bg-secondary border-2 border-rose-500/50 rounded-lg shadow-2xl z-30 font-sans text-xs divide-y divide-border/60">
                        {supplierSuggestions.map((s, idx) => (
                          <button
                            key={s.id}
                            type="button"
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => handleSelectSupplier(s)}
                            className={`w-full text-left px-3.5 py-2.5 hover:bg-rose-500/10 dark:hover:bg-rose-500/20 flex items-center justify-between gap-2 transition-all cursor-pointer ${
                              idx === supplierSuggestionIdx
                                ? "bg-rose-500/20 font-bold text-rose-700 dark:text-rose-300"
                                : "text-foreground"
                            }`}
                            data-active={idx === supplierSuggestionIdx}
                          >
                            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-foreground text-xs">{s.name}</span>
                                <span
                                  className={`text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                                    s.currency === "USD"
                                      ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                                      : "bg-primary/10 text-primary border-primary/25"
                                  }`}
                                >
                                  {s.currency === "USD" ? "$ USD" : "Rf MVR"}
                                </span>
                              </div>
                              {s.phone && <span className="tabular-nums text-muted-foreground text-[10px]">{s.phone}</span>}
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
                          onClick={() => {
                            setIsModalOpen(true);
                            setShowSupplierSuggestions(false);
                          }}
                          className={`w-full text-left px-3.5 py-2.5 text-rose-600 dark:text-rose-400 font-bold hover:bg-rose-500/15 flex justify-between items-center bg-rose-500/5 border-t border-border/80 transition-colors cursor-pointer ${
                            supplierSuggestionIdx === supplierSuggestions.length ? "bg-rose-500/25 ring-2 ring-rose-500" : ""
                          }`}
                          data-active={supplierSuggestionIdx === supplierSuggestions.length}
                        >
                          <span className="flex items-center gap-1.5">
                            <Plus size={14} /> Register New Supplier Vendor
                          </span>
                          <span className="tabular-nums text-[10px] bg-rose-500/20 px-1.5 py-0.5 rounded border border-rose-500/30">
                            [Ctrl + C]
                          </span>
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
              <div className="w-[calc(50%-0.35rem)] sm:w-36">
                <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-1">
                  DATE [F2]
                </span>
                <DDMMYYYYDateInput
                  inputRef={dateInputRef}
                  value={date}
                  onChange={setDate}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      setTimeout(() => {
                        if (expectedDeliveryInputRef.current) expectedDeliveryInputRef.current.focus();
                        else if (purchasePersonInputRef.current) purchasePersonInputRef.current.focus();
                      }, 50);
                    }
                  }}
                  className="w-full h-9 px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold flex items-center"
                />
              </div>

              {/* Expected Delivery Date of the Purchase */}
              <div className="w-full sm:w-48">
                <div className="flex items-center justify-between mb-1 gap-1">
                  <span className="text-[10px] tabular-nums text-cyan-600 dark:text-cyan-400 font-extrabold flex items-center gap-1 whitespace-nowrap">
                    <Truck size={12} /> EXPECTED DELIVERY
                  </span>
                  {renderEtaStatusBadge(expectedDeliveryDate, deliveryStatus === "delivered")}
                </div>
                <DDMMYYYYDateInput
                  inputRef={expectedDeliveryInputRef}
                  value={expectedDeliveryDate}
                  onChange={handleHeaderExpectedDeliveryChange}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      setTimeout(() => {
                        if (dueDateInputRef.current && paymentType === "credit") dueDateInputRef.current.focus();
                        else if (purchasePersonInputRef.current) purchasePersonInputRef.current.focus();
                        else productSearchRef.current?.focus();
                      }, 50);
                    }
                  }}
                  className="w-full h-9 px-2.5 border-2 border-cyan-500/50 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold flex items-center focus:ring-2 focus:ring-cyan-500"
                />
              </div>

              {/* Credit Due Date (Conditional for Credit Payment) */}
              {paymentType === "credit" && (
                <div className="w-[calc(50%-0.35rem)] sm:w-36">
                  <span className="block text-[10px] tabular-nums text-rose-600 dark:text-rose-400 font-bold mb-1">
                    CREDIT DUE DATE
                  </span>
                  <DDMMYYYYDateInput
                    inputRef={dueDateInputRef}
                    value={dueDate}
                    onChange={setDueDate}
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (purchasePersonInputRef.current) purchasePersonInputRef.current.focus();
                        else productSearchRef.current?.focus();
                      }
                    }}
                    className="w-full h-9 px-2.5 border border-rose-500/40 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold flex items-center"
                  />
                </div>
              )}

              {/* Purchaser Staff */}
              <div className="w-full sm:w-48 relative">
                <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-1 whitespace-nowrap truncate">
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
                        setShowPurchasePersonSuggestions(true);
                        setPurchasePersonSuggestionIdx(prev =>
                          Math.min(filteredPurchasePersonsList.length - 1, prev + 1)
                        );
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setPurchasePersonSuggestionIdx(prev => Math.max(0, prev - 1));
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        if (showPurchasePersonSuggestions && filteredPurchasePersonsList.length > 0) {
                          const selected =
                            filteredPurchasePersonsList[purchasePersonSuggestionIdx] || filteredPurchasePersonsList[0];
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
                  {showPurchasePersonSuggestions && filteredPurchasePersonsList.length > 0 && (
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
                              if (noteInputRef.current) noteInputRef.current.focus();
                              else productSearchRef.current?.focus();
                            }}
                            className={`w-full text-left px-3 py-2 hover:bg-secondary/60 flex items-center justify-between transition-colors ${
                              isHighlighted ? "bg-primary/15 font-bold text-primary" : ""
                            }`}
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

              {/* Payment Mode Selector */}
              <div className="w-full sm:w-44">
                <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-0.5">
                  PAYMENT MODE
                </span>
                <div className="h-9 grid grid-cols-2 gap-1 bg-background border border-border p-1 rounded-lg items-center">
                  <button
                    type="button"
                    onClick={() => setPaymentType("cash")}
                    className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border cursor-pointer ${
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
                    className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border cursor-pointer ${
                      paymentType === "credit"
                        ? "bg-rose-600 text-white border-rose-500 font-bold shadow"
                        : "bg-card text-muted-foreground border-border hover:bg-secondary"
                    }`}
                  >
                    CREDIT
                  </button>
                </div>
              </div>

              {/* Delivery Status */}
              <div className="w-full sm:w-56">
                <span className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-0.5">
                  DELIVERY STATUS
                </span>
                <div className="h-9 grid grid-cols-2 gap-1 bg-background border border-border p-1 rounded-lg items-center">
                  <button
                    type="button"
                    onClick={() => setDeliveryStatus("not_delivered")}
                    className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border cursor-pointer ${
                      deliveryStatus === "not_delivered"
                        ? "bg-amber-600 text-white border-amber-500 font-bold shadow"
                        : "bg-card text-muted-foreground border-border hover:bg-secondary"
                    }`}
                  >
                    UPCOMING
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryStatus("delivered")}
                    className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border cursor-pointer ${
                      deliveryStatus === "delivered"
                        ? "bg-primary text-white border-primary/25 font-bold shadow"
                        : "bg-card text-muted-foreground border-border hover:bg-secondary"
                    }`}
                  >
                    ✓ DELIVERED
                  </button>
                </div>
              </div>
            </div>

            {/* Lower Row: Supplier Invoice #, Remarks & Pull PO */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 border-t border-border/50 pt-2 text-xs">
              <div className="w-full sm:w-48">
                <input
                  value={supplierInvoiceNo}
                  onChange={e => setSupplierInvoiceNo(e.target.value)}
                  placeholder="Supplier Inv # (optional)"
                  className="w-full h-9 sm:h-8 px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                />
              </div>
              <div className="w-full sm:flex-1 sm:min-w-[240px] min-w-0">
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
                  placeholder="Vessel / AWB / container ref, supplier bill no, or delivery remarks..."
                  className="w-full h-9 sm:h-8 px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                />
              </div>
              <div className="w-full sm:w-60 min-w-0">
                <select
                  value={selectedPullPoId}
                  onChange={e => handlePullPo(e.target.value)}
                  className="w-full h-8 px-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                  title="Pull Purchase Order into Logistics"
                >
                  <option value="">Pull PO ({poEntries.length}) --</option>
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
          </div>

          {/* 2. Horizontal item input bar (expected delivery date instead of godown/packing) */}
          <div className="bg-secondary/30 border border-border p-2 rounded-lg flex flex-wrap md:flex-nowrap items-end gap-2 shadow-sm flex-shrink-0 relative z-20">
            {/* Product Search */}
            <div className="flex-1 min-w-[200px]">
              <div className="flex items-center justify-between mb-0.5 gap-1.5 overflow-hidden">
                <span className="text-[10px] tabular-nums font-bold text-foreground flex items-center gap-1 whitespace-nowrap shrink-0">
                  <Activity size={12} className="text-rose-500 shrink-0" /> SEARCH ITEM [CTRL+K]
                </span>
                {activeProduct && (
                  <div className="flex items-center gap-1 overflow-hidden whitespace-nowrap truncate text-[9px] tabular-nums">
                    {activeProduct.category && (
                      <span className="font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1 py-0.2 rounded border border-amber-500/20 shrink-0">
                        {activeProduct.category}
                      </span>
                    )}
                    <span className="text-muted-foreground font-bold">
                      UNIT: {(activeProduct.unit || "kg").toUpperCase()}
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
                  onFocus={e => {
                    setShowSuggestions(true);
                    e.target.select();
                  }}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                  onKeyDown={handleProductSearchKeyDown}
                  placeholder="Scan barcode or type item name..."
                  className="w-full pl-3 pr-8 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-rose-500 font-bold shadow-sm"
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
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
                {showSuggestions && suggestions.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-card border border-border rounded-lg shadow-2xl z-30 font-sans text-xs divide-y divide-border/40">
                    {suggestions.map((prod, idx) => (
                      <button
                        key={prod.id}
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => handleSelectSuggestion(prod)}
                        className={`w-full text-left px-3 py-2 hover:bg-secondary/60 flex items-center justify-between gap-2 transition-colors ${
                          idx === suggestionIdx ? "bg-primary/15 font-bold text-primary" : ""
                        }`}
                        data-active={idx === suggestionIdx}
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="truncate font-bold text-foreground">{prod.name}</span>
                          <span className="text-[9px] tabular-nums text-muted-foreground">({prod.unit || "kg"})</span>
                          <span className="text-[9px] tabular-nums font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20 flex-shrink-0">
                            GST {prod.gstPercent ?? 0}%
                          </span>
                        </div>
                        <span className="tabular-nums text-[10px] text-primary bg-primary/10 px-1.5 py-0.5 rounded border border-primary/25 flex-shrink-0 font-bold">
                          Buy: MVR {prod.buyPrice || 0}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Expected Delivery Date (replaces Godown & Packing) */}
            <div className="w-36 xl:w-44 shrink-0">
              <label className="block text-[10px] tabular-nums text-cyan-600 dark:text-cyan-400 mb-0.5 uppercase font-bold truncate">
                Expected Delivery Date
              </label>
              <DDMMYYYYDateInput
                inputRef={itemExpectedDeliveryRef}
                value={itemExpectedDeliveryDate}
                onChange={setItemExpectedDeliveryDate}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    quantityInputRef.current?.focus();
                  }
                }}
                className="w-full px-2 py-2 border border-cyan-500/40 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
              />
            </div>

            {/* Quantity */}
            <div className="w-20 xl:w-24 shrink-0">
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-0.5 uppercase font-bold truncate">
                Qty {activeProduct?.unit ? `(${activeProduct.unit})` : ""}
              </label>
              <input
                ref={quantityInputRef}
                type="number"
                min="1"
                value={quantity}
                onChange={e => setQuantity(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    rateInputRef.current?.focus();
                  }
                }}
                placeholder="Qty..."
                className="w-full px-2 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
              />
            </div>

            {/* Buy Rate */}
            <div className="w-24 xl:w-28 shrink-0">
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-0.5 uppercase font-bold truncate">
                Buy Rate
              </label>
              <input
                ref={rateInputRef}
                type="number"
                step="0.01"
                value={rate}
                onChange={e => setRate(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (itemExpiryDateInputRef.current) itemExpiryDateInputRef.current.focus();
                    else handleAddItem();
                  }
                }}
                placeholder={activeProduct ? `MVR ${activeProduct.buyPrice}` : "Rate"}
                className="w-full px-2 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
              />
            </div>

            {/* Total Rate */}
            <div className="w-28 xl:w-32 shrink-0">
              <label className="block text-[10px] tabular-nums text-primary mb-0.5 uppercase font-bold truncate">
                Total Rate ({purchaseCurrency})
              </label>
              <input
                type="text"
                readOnly
                tabIndex={-1}
                value={((Number(quantity) || 0) * (Number(rate) || 0)).toLocaleString("en-US", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
                placeholder="0.00"
                className="w-full px-2 py-2 border border-primary/25 rounded-lg bg-primary/10 text-primary text-xs tabular-nums font-bold text-right cursor-default shadow-inner"
              />
            </div>

            {/* Fixed GST % Badge */}
            <div className="w-20 shrink-0">
              <label className="block text-[10px] tabular-nums text-primary mb-0.5 uppercase font-bold truncate">
                GST %
              </label>
              <div className="w-full px-2 py-2 border border-primary/25 rounded-lg bg-primary/10 text-primary text-xs tabular-nums font-bold flex items-center justify-between shadow-sm">
                <span>{activeProduct ? activeProduct.gstPercent ?? 0 : gstPercent}%</span>
                <span className="text-[9px] opacity-70 font-sans uppercase">Fixed</span>
              </div>
            </div>

            {/* Expiry */}
            <div className="w-28 xl:w-32 shrink-0">
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-0.5 uppercase font-bold truncate">
                Expiry
              </label>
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
                className="w-full px-1.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
              />
            </div>

            <button
              type="button"
              onClick={handleAddItem}
              className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs tabular-nums font-bold shadow transition-all cursor-pointer shrink-0 whitespace-nowrap"
            >
              + ADD LINE
            </button>
          </div>

          {/* 3. Cart items table (expected delivery date column) */}
          <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden flex-1 flex flex-col">
            <div className="px-4 py-2.5 bg-secondary/20 border-b border-border flex justify-between items-center">
              <span className="text-[10px] tabular-nums text-muted-foreground font-bold">
                Logistics Upcoming Purchase & Delivery Ledger
              </span>
              <span className="text-[10px] tabular-nums text-muted-foreground">{cartItems.length} lines added</span>
            </div>

            <div className="overflow-x-auto flex-1 max-h-[300px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-secondary/10 border-b border-border text-[10px] tabular-nums text-muted-foreground">
                    <th className="px-4 py-2 text-center w-12">SI No</th>
                    <th className="px-4 py-2">Item Description</th>
                    <th className="px-4 py-2 text-center">Expected Delivery Date</th>
                    <th className="px-4 py-2 text-center">Expiry Date</th>
                    <th className="px-4 py-2 text-right">Quantity</th>
                    <th className="px-4 py-2 text-right">Rate</th>
                    <th className="px-4 py-2 text-center">GST %</th>
                    <th className="px-4 py-2 text-right">Total ({purchaseCurrency})</th>
                    <th className="px-4 py-2 text-center w-16">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {cartItems.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground italic bg-secondary/5">
                        No items in logistics purchase ledger. Use the input row above to add upcoming purchase items.
                      </td>
                    </tr>
                  ) : (
                    cartItems.map((item, idx) => {
                      const prod = products.find(p => p && p.id === item.productId);
                      return (
                        <tr key={idx} className="hover:bg-secondary/10 transition-colors">
                          <td className="px-2 py-1.5 text-center font-mono font-bold text-muted-foreground">
                            {idx + 1}
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              value={item.productId}
                              onChange={e => handleUpdateCartItem(idx, { productId: e.target.value })}
                              className="w-full bg-transparent font-semibold text-foreground text-xs focus:bg-background border border-transparent hover:border-border rounded px-1 py-0.5 cursor-pointer"
                            >
                              {products.map(p => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({p.category})
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <DDMMYYYYDateInput
                              value={item.expectedDeliveryDate || expectedDeliveryDate || ""}
                              onChange={val => handleUpdateCartItem(idx, { expectedDeliveryDate: val })}
                              className="w-32 px-1.5 py-0.5 text-center tabular-nums font-bold text-xs border border-cyan-500/30 hover:border-cyan-500 rounded bg-cyan-500/5"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <DDMMYYYYDateInput
                              value={item.expiryDate || ""}
                              onChange={val => handleUpdateCartItem(idx, { expiryDate: val })}
                              className="w-28 px-1.5 py-0.5 text-center tabular-nums text-xs border border-transparent hover:border-border rounded bg-transparent"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <input
                                type="number"
                                min="0.001"
                                step="any"
                                value={item.quantity}
                                onChange={e =>
                                  handleUpdateCartItem(idx, {
                                    quantity: Math.max(0.001, parseFloat(e.target.value) || 0),
                                  })
                                }
                                className="w-20 px-1.5 py-0.5 text-right tabular-nums font-bold bg-transparent border border-transparent hover:border-border rounded text-xs"
                              />
                              <span className="text-[10px] text-muted-foreground tabular-nums">
                                {item.unit || prod?.unit || "units"}
                              </span>
                            </div>
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={item.pricePerUnit}
                              onChange={e =>
                                handleUpdateCartItem(idx, {
                                  pricePerUnit: Math.max(0, parseFloat(e.target.value) || 0),
                                })
                              }
                              className="w-20 px-1.5 py-0.5 text-right tabular-nums bg-transparent border border-transparent hover:border-border rounded text-xs"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <select
                              value={
                                item.gstPercent !== undefined && item.gstPercent !== null
                                  ? item.gstPercent
                                  : prod?.gstPercent ?? 0
                              }
                              onChange={e => handleUpdateCartItem(idx, { gstPercent: Number(e.target.value) })}
                              className="bg-transparent tabular-nums font-bold text-xs text-primary border border-transparent hover:border-border rounded px-1 py-0.5 cursor-pointer focus:outline-none"
                            >
                              <option value="0">0% GST</option>
                              <option value="5">5% GST</option>
                              <option value="8">8% GST</option>
                              <option value="12">12% GST</option>
                              <option value="18">18% GST</option>
                              <option value="28">28% GST</option>
                            </select>
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono font-bold text-foreground">
                            {item.grandTotal.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              className="p-1 hover:bg-red-500/10 rounded text-red-500 transition-colors cursor-pointer"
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
          <div className="bg-secondary/40 border border-border p-3 sm:p-2.5 rounded-lg flex flex-wrap items-center justify-between gap-3 sm:gap-4 flex-shrink-0 shadow-sm">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 sm:gap-8">
              <div>
                <span className="text-[9px] tabular-nums text-muted-foreground uppercase font-bold block">
                  ITEMS TRACKED
                </span>
                <span className="text-base font-bold font-mono text-foreground">{cartItems.length} Line Items</span>
              </div>
              <div>
                <span className="text-[9px] tabular-nums text-muted-foreground uppercase font-bold block">SUB TOTAL</span>
                <span className="text-base font-bold font-mono text-foreground">{fmt(invoiceTotals.subTotal)}</span>
              </div>
              <div>
                <span className="text-[9px] tabular-nums text-muted-foreground uppercase font-bold block">TAX GST</span>
                <span className="text-base font-bold font-mono text-muted-foreground">{fmt(invoiceTotals.tax)}</span>
              </div>
              <div className="w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 sm:border-l border-border sm:pl-5">
                <span className="text-[10px] tabular-nums text-rose-600 dark:text-rose-400 uppercase font-extrabold block">
                  NET GRAND TOTAL ({purchaseCurrency})
                </span>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold font-mono text-rose-600 dark:text-rose-400 tracking-tight">
                    {fmt(invoiceTotals.grandTotal)}
                  </span>
                  {purchaseCurrency === "USD" && (
                    <span className="text-xs tabular-nums font-bold text-muted-foreground">
                      (≈ MVR{" "}
                      {(invoiceTotals.grandTotal * usdToMvrRate).toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                      )
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  clearLogisticsForm();
                  toast.info("Cleared logistics sheet.");
                }}
                className="px-3.5 py-2 bg-secondary border border-border hover:bg-secondary/80 text-foreground rounded-lg text-xs tabular-nums font-bold transition-all cursor-pointer"
              >
                CLEAR SHEET
              </button>

              <button
                type="button"
                data-shortcut="save"
                onClick={handleSaveLogisticsPurchase}
                disabled={submitting}
                className="flex-1 sm:flex-initial justify-center px-4 sm:px-6 py-2.5 bg-rose-600 hover:bg-rose-700 text-white tabular-nums text-xs font-bold rounded-lg shadow-md flex items-center gap-2 transition-all transform active:scale-95 cursor-pointer btn-save-bill"
              >
                <CircleCheck size={18} className="shrink-0" />{" "}
                <span>{editingEntryId ? "UPDATE LOGISTICS SHIPMENT" : "SAVE LOGISTICS PURCHASE"}</span>{" "}
                <span className="hidden sm:inline text-[9px] opacity-90 tabular-nums bg-[#0d1410]/30 px-1.5 py-0.5 rounded text-white">
                  [CTRL + ENTER]
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* UI 1: STANDARD FULL PAGE MODE */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-12 space-y-4 min-h-[500px] flex flex-col">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-card border border-border p-4 rounded-lg shadow-sm">
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] tabular-nums text-muted-foreground font-bold mb-1">
                    Supplier Vendor
                  </label>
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
                          const match = suppliers.find(
                            s => s && s.name.toLowerCase().trim() === val.toLowerCase().trim()
                          );
                          if (match) {
                            setSelectedSupplierId(match.id);
                            setPurchaseCurrency(match.currency === "USD" ? "USD" : "MVR");
                          }
                        }}
                        onFocus={() => setShowSupplierSuggestions(true)}
                        onBlur={() => setTimeout(() => setShowSupplierSuggestions(false), 200)}
                        onKeyDown={handleSupplierSearchKeyDown}
                        placeholder="Type supplier name..."
                        className="w-full pl-3 pr-8 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      {showSupplierSuggestions && supplierSuggestions.length > 0 && (
                        <div className="absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-card border border-border rounded-lg shadow-lg z-30 font-sans text-xs">
                          {supplierSuggestions.map((s, idx) => (
                            <button
                              key={s.id}
                              type="button"
                              onMouseDown={e => e.preventDefault()}
                              onClick={() => handleSelectSupplier(s)}
                              className={`w-full text-left px-3 py-2 border-b border-border/50 hover:bg-secondary/40 flex items-center justify-between ${
                                idx === supplierSuggestionIdx ? "bg-primary/10 font-bold" : ""
                              }`}
                            >
                              <span>{s.name}</span>
                              <span className="tabular-nums text-muted-foreground text-[10px]">{s.phone || "No phone"}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsModalOpen(true)}
                      className="px-2.5 py-1.5 bg-secondary border border-border rounded-lg text-xs hover:bg-secondary/80 flex items-center justify-center cursor-pointer"
                      title="Add Supplier"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
                    Purchase Date
                  </label>
                  <DDMMYYYYDateInput
                    inputRef={dateInputRef}
                    value={date}
                    onChange={setDate}
                    className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[10px] tabular-nums text-cyan-600 dark:text-cyan-400 mb-1 font-bold">
                    Expected Delivery Date
                  </label>
                  <DDMMYYYYDateInput
                    inputRef={expectedDeliveryInputRef}
                    value={expectedDeliveryDate}
                    onChange={handleHeaderExpectedDeliveryChange}
                    className="w-full px-3 py-1.5 border-2 border-cyan-500/40 rounded-lg bg-input-background text-foreground text-xs font-bold"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
                    Payment Mode
                  </label>
                  <div className="h-9 grid grid-cols-2 gap-1 bg-background border border-border p-1 rounded-lg items-center">
                    <button
                      type="button"
                      onClick={() => setPaymentType("cash")}
                      className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border cursor-pointer ${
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
                      className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border cursor-pointer ${
                        paymentType === "credit"
                          ? "bg-rose-600 text-white border-rose-500 font-bold shadow"
                          : "bg-card text-muted-foreground border-border hover:bg-secondary"
                      }`}
                    >
                      CREDIT
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
                    Delivery Status
                  </label>
                  <div className="h-9 grid grid-cols-2 gap-1 bg-background border border-border p-1 rounded-lg items-center">
                    <button
                      type="button"
                      onClick={() => setDeliveryStatus("not_delivered")}
                      className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border cursor-pointer ${
                        deliveryStatus === "not_delivered"
                          ? "bg-amber-600 text-white border-amber-500 font-bold shadow"
                          : "bg-card text-muted-foreground border-border hover:bg-secondary"
                      }`}
                    >
                      UPCOMING
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryStatus("delivered")}
                      className={`h-full rounded-md text-[11px] tabular-nums font-bold uppercase transition-all flex items-center justify-center gap-1 border cursor-pointer ${
                        deliveryStatus === "delivered"
                          ? "bg-primary text-white border-primary/25 font-bold shadow"
                          : "bg-card text-muted-foreground border-border hover:bg-secondary"
                      }`}
                    >
                      ✓ DELIVERED
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-[10px] tabular-nums text-muted-foreground mb-1">
                    Logistics / Shipment Notes
                  </label>
                  <input
                    ref={noteInputRef}
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    placeholder="e.g. Sea freight container ETA, airway cargo reference..."
                    className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs"
                  />
                </div>
              </div>

              {/* Live Total Display Panel */}
              <div className="bg-[#0d1410]/95 text-green-400 rounded-lg p-4 flex flex-col justify-between shadow-inner border border-gray-800 h-full min-h-[110px]">
                <div className="flex items-center justify-between">
                  <div className="text-[10px] tabular-nums text-green-500 font-bold">
                    UPCOMING PURCHASE TOTAL
                  </div>
                  <div className="text-[9px] tabular-nums font-bold px-1.5 py-0.5 rounded border bg-primary/20 text-primary border-primary/25">
                    {purchaseCurrency}
                  </div>
                </div>
                <div className="text-2xl md:text-3xl font-mono font-extrabold text-right tracking-tight select-all">
                  {fmt(invoiceTotals.grandTotal)}
                </div>
                <div className="text-[10px] tabular-nums text-cyan-400 text-right">
                  ETA: {expectedDeliveryDate ? formatDDMMYYYY(expectedDeliveryDate) : "Not set"} • {cartItems.length} lines
                </div>
              </div>
            </div>

            {/* Product Quick-Add Row (NO Godown, NO Packing) */}
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm space-y-3">
              <div className="text-[10px] tabular-nums text-muted-foreground font-bold border-b border-border/50 pb-1.5 flex justify-between items-center">
                <span>Add Upcoming Purchase Line</span>
                <span className="text-[9px] text-muted-foreground font-normal">
                  Use [Arrow Keys] + [Enter] to select & jump
                </span>
              </div>

              <form onSubmit={handleAddItem} className="flex flex-wrap md:flex-nowrap items-end gap-2 w-full text-xs tabular-nums pb-1 relative z-30">
                <div className="flex-[3] min-w-[180px] relative">
                  <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">
                    1. Search Product
                  </label>
                  <input
                    ref={productSearchRef}
                    type="text"
                    value={productSearch}
                    autoComplete="off"
                    onFocus={e => {
                      setShowSuggestions(true);
                      e.target.select();
                    }}
                    onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                    onChange={e => handleProductSearchChange(e.target.value)}
                    onKeyDown={handleProductSearchKeyDown}
                    placeholder="Type product name..."
                    className="w-full pl-3 pr-8 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                  />
                  {showSuggestions && suggestions.length > 0 && (
                    <div className="absolute left-0 right-0 mt-1 max-h-64 overflow-y-auto bg-card border border-border rounded-lg shadow-2xl z-30 font-sans text-xs divide-y divide-border/40">
                      {suggestions.map((prod, idx) => (
                        <button
                          key={prod.id}
                          type="button"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => handleSelectSuggestion(prod)}
                          className={`w-full text-left px-3.5 py-2.5 hover:bg-secondary/70 flex items-center justify-between gap-2 font-bold ${
                            idx === suggestionIdx ? "bg-primary/20 text-primary" : "text-foreground"
                          }`}
                        >
                          <span>{prod.name}</span>
                          <span className="tabular-nums text-[10px] text-primary">MVR {prod.buyPrice || 0}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex-[1.5] min-w-[130px]">
                  <label className="block text-[10px] tabular-nums text-cyan-600 dark:text-cyan-400 mb-1 uppercase font-bold truncate">
                    2. Expected Delivery
                  </label>
                  <DDMMYYYYDateInput
                    inputRef={itemExpectedDeliveryRef}
                    value={itemExpectedDeliveryDate}
                    onChange={setItemExpectedDeliveryDate}
                    className="w-full px-2.5 py-2 border border-cyan-500/40 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                  />
                </div>

                <div className="flex-[1] min-w-[70px]">
                  <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 uppercase font-bold">
                    3. Qty
                  </label>
                  <input
                    ref={quantityInputRef}
                    type="number"
                    min="1"
                    value={quantity}
                    onChange={e => setQuantity(e.target.value)}
                    placeholder="Qty..."
                    className="w-full px-2 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                  />
                </div>

                <div className="flex-[1] min-w-[80px]">
                  <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 uppercase font-bold">
                    4. Rate ({currSymbol.trim()})
                  </label>
                  <input
                    ref={rateInputRef}
                    type="number"
                    step="0.01"
                    value={rate}
                    onChange={e => setRate(e.target.value)}
                    placeholder="Rate"
                    className="w-full px-2 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                  />
                </div>

                <div className="flex-[1] min-w-[75px] relative">
                  <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 uppercase font-bold">
                    GST %
                  </label>
                  <input
                    ref={gstPercentInputRef}
                    type="text"
                    value={`${gstPercent}%`}
                    onFocus={() => setShowGstSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowGstSuggestions(false), 200)}
                    onKeyDown={handleGstKeyDown}
                    readOnly
                    className="w-full px-2 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold cursor-pointer"
                  />
                </div>

                <div className="flex-[1.2] min-w-[110px]">
                  <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 uppercase font-bold">
                    Expiry Date
                  </label>
                  <DDMMYYYYDateInput
                    inputRef={itemExpiryDateInputRef}
                    value={itemExpiryDate}
                    onChange={setItemExpiryDate}
                    className="w-full px-2.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                  />
                </div>

                <button
                  type="submit"
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs tabular-nums font-bold shadow cursor-pointer"
                >
                  + Add
                </button>
              </form>
            </div>

            {/* Items Table (Standard Mode) */}
            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden flex-1 flex flex-col">
              <div className="px-4 py-3 bg-secondary/20 border-b border-border flex justify-between items-center">
                <span className="text-[10px] tabular-nums text-muted-foreground font-bold">
                  Logistics Items Ledger
                </span>
                <span className="text-[10px] tabular-nums text-muted-foreground">{cartItems.length} lines added</span>
              </div>
              <div className="overflow-x-auto flex-1 max-h-[300px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/10 border-b border-border text-[10px] tabular-nums text-muted-foreground">
                      <th className="px-4 py-2 text-center w-12">SI No</th>
                      <th className="px-4 py-2">Item Description</th>
                      <th className="px-4 py-2 text-center">Expected Delivery Date</th>
                      <th className="px-4 py-2 text-center">Expiry Date</th>
                      <th className="px-4 py-2 text-right">Quantity</th>
                      <th className="px-4 py-2 text-right">Rate</th>
                      <th className="px-4 py-2 text-center">GST %</th>
                      <th className="px-4 py-2 text-right">Total ({purchaseCurrency})</th>
                      <th className="px-4 py-2 text-center w-16">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {cartItems.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground italic bg-secondary/5">
                          No items in the logistics ledger. Use the input row above to add products.
                        </td>
                      </tr>
                    ) : (
                      cartItems.map((item, idx) => {
                        const prod = products.find(p => p && p.id === item.productId);
                        return (
                          <tr key={idx} className="hover:bg-secondary/10 transition-colors">
                            <td className="px-2 py-1.5 text-center font-mono font-bold text-muted-foreground">
                              {idx + 1}
                            </td>
                            <td className="px-2 py-1.5 font-semibold text-foreground">
                              {prod?.name || "Product"}
                            </td>
                            <td className="px-2 py-1.5 text-center">
                              <DDMMYYYYDateInput
                                value={item.expectedDeliveryDate || expectedDeliveryDate || ""}
                                onChange={val => handleUpdateCartItem(idx, { expectedDeliveryDate: val })}
                                className="w-32 px-1.5 py-0.5 text-center tabular-nums text-xs border border-cyan-500/30 rounded bg-transparent"
                              />
                            </td>
                            <td className="px-2 py-1.5 text-center">
                              <DDMMYYYYDateInput
                                value={item.expiryDate || ""}
                                onChange={val => handleUpdateCartItem(idx, { expiryDate: val })}
                                className="w-28 px-1.5 py-0.5 text-center tabular-nums text-xs border border-transparent hover:border-border rounded bg-transparent"
                              />
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold">
                              {item.quantity} {item.unit || prod?.unit || "kg"}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono">{item.pricePerUnit.toFixed(2)}</td>
                            <td className="px-2 py-1.5 text-center font-mono">{item.gstPercent}%</td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold">
                              {item.grandTotal.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                            </td>
                            <td className="px-2 py-1.5 text-center">
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(idx)}
                                className="p-1 hover:bg-red-500/10 rounded text-red-500 cursor-pointer"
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

            {/* Summary Row */}
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm flex flex-col md:flex-row justify-between items-center gap-4">
              <div className="grid grid-cols-3 gap-6 text-xs w-full md:w-auto items-center">
                <div>
                  <span className="text-muted-foreground block text-[9px] tabular-nums mb-0.5">
                    Subtotal ({purchaseCurrency})
                  </span>
                  <span className="font-mono font-semibold text-foreground text-sm">{fmt(invoiceTotals.subTotal)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[9px] tabular-nums mb-0.5">
                    Tax (GST)
                  </span>
                  <span className="font-mono font-semibold text-foreground text-sm">{fmt(invoiceTotals.tax)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[9px] tabular-nums mb-0.5">
                    Total Value ({purchaseCurrency})
                  </span>
                  <span className="font-mono font-bold text-primary text-sm">
                    {fmt(invoiceTotals.grandTotal)}
                  </span>
                </div>
              </div>

              <div className="flex gap-3 w-full md:w-auto">
                <button
                  type="button"
                  data-shortcut="save"
                  onClick={handleSaveLogisticsPurchase}
                  disabled={submitting || cartItems.length === 0}
                  className="flex-1 md:flex-none px-6 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-md flex items-center justify-center gap-1.5 cursor-pointer btn-save-bill"
                >
                  {submitting ? (
                    <>
                      <RefreshCw size={13} className="animate-spin" /> Saving...
                    </>
                  ) : (
                    <>
                      <CheckCheck size={13} /> Save Logistics Purchase [Ctrl + Enter]
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="bg-secondary/20 border border-border p-3 rounded-lg flex items-center gap-3 text-xs text-muted-foreground no-print mt-auto">
              <Keyboard className="text-primary" size={16} />
              <div>
                <span className="font-semibold text-foreground">Shortcuts: </span>
                <span className="tabular-nums">
                  Ctrl+J Supplier | Ctrl+K Search Item | Ctrl+D Remove Last | Ctrl+L Clear Cart | Ctrl+Enter Save Purchase
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      <AddPartnerModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onSave={handleSaveSupplier} type="Supplier" />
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
          }
          if (pdfCurrency === "USD" || pdfCurrency === "MVR") {
            setPurchaseCurrency(pdfCurrency);
          }
          if (notes) setNote(notes);
          if (items && items.length > 0) {
            const sanitizedItems = items.map(it => ({
              ...it,
              godown: "",
              packingType: undefined,
              expectedDeliveryDate: expectedDeliveryDate,
            }));
            setCartItems(prev => [...prev, ...sanitizedItems]);
          }
          setIsPdfModalOpen(false);
          toast.success(
            `AI PDF Reader auto-filled ${items.length} item(s) into Logistics Cart with Expected Delivery Date.`
          );
        }}
      />
    </div>
  );
}

export default LogisticsPage;
