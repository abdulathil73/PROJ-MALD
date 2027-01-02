import React, { useState, useEffect, useMemo, useRef } from "react";
import { Warehouse, Search, Plus, AlertCircle, BoxIcon, RefreshCw, AlertTriangle, X, PlusCircle, Trash2, Lock, Eye, Download, Filter, ShieldAlert, History, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import type { Godown, Product, Voucher, SpoilageRecord } from "../types";
import { getProductRecordedBuyPrice } from "../packingUtils";
import {
  PRECONFIGURED_COMPANIES, getCompanyGodowns, fmt, fmtAmount, formatDDMMYYYY
} from "../utils/appUtils";
import {
  DDMMYYYYDateInput
} from "../components/SharedWidgets";
import { useDraftRestoredNotice, useDraftState } from "../utils/useDraftState";
import { Select } from "../components/SearchableSelect";
import {
  HISTORY_RANGE_OPTIONS,
  filterHistoryByRange,
  formatHistoryTime,
  sortHistoryNewestFirst,
  type HistoryRangeFilter,
} from "../utils/historySortUtils";
import { computeNextSequentialDocNo } from "../utils/invoiceNumberUtils";

interface CartSpoilageItem {
  id: string;
  productId: string;
  productName: string;
  godown: Godown;
  quantity: number;
  unit: string;
  unitCost: number;
  totalLoss: number;
  reason?: string;
}

function PurchaseSpoilagePage({
  products = [],
  spoilages = [],
  onAddSpoilage,
  onRefresh,
  activeCompanyId,
  viewMode: controlledViewMode,
  setViewMode: setControlledViewMode,
}: {
  products: Product[];
  spoilages: SpoilageRecord[];
  onAddSpoilage: (data: Omit<SpoilageRecord, "id">) => Promise<SpoilageRecord | null>;
  onRefresh: () => void;
  activeCompanyId?: string;
  viewMode?: "new" | "history";
  setViewMode?: React.Dispatch<React.SetStateAction<"new" | "history">>;
}) {
  // State preserver: unsaved form fields survive page switches and refreshes (see utils/useDraftState).
  const __draftScope = "spoilage";
  useDraftRestoredNotice(__draftScope, "spoilage entry");
  const safeProducts = products || [];
  const safeSpoilages = spoilages || [];

  // View Mode: controlled from App or fallback to internal state
  const [internalViewMode, setInternalViewMode] = useState<"new" | "history">("new");
  useEffect(() => {
    if (controlledViewMode !== undefined) {
      setInternalViewMode(controlledViewMode);
    }
  }, [controlledViewMode]);
  const viewMode = controlledViewMode !== undefined ? controlledViewMode : internalViewMode;
  const setViewMode = (mode: "new" | "history" | ((prev: "new" | "history") => "new" | "history")) => {
    setInternalViewMode(mode);
    if (setControlledViewMode) setControlledViewMode(mode);
  };

  useEffect(() => {
    const handleOpenHistory = () => { setViewMode("history"); };
    const handleOpenNewEntry = () => {
      if (activeCompanyId === "all") {
        toast.warning("All Companies view is READ-ONLY. Switch to a specific company branch to log spoilage.");
        return;
      }
      setViewMode("new");
    };
    window.addEventListener("open-history", handleOpenHistory);
    window.addEventListener("open-new-entry", handleOpenNewEntry);
    return () => {
      window.removeEventListener("open-history", handleOpenHistory);
      window.removeEventListener("open-new-entry", handleOpenNewEntry);
    };
  }, [activeCompanyId]);

  // Form Meta Header
  const [spoilageNo, setSpoilageNo] = useState(() =>
    computeNextSequentialDocNo((spoilages || []).map((s) => s?.spoilageNo), "SPL")
  );
  useEffect(() => {
    setSpoilageNo(computeNextSequentialDocNo((spoilages || []).map((s) => s?.spoilageNo), "SPL"));
  }, [spoilages]);
  const [date, setDate] = useDraftState<string>(`${__draftScope}.date`, "");
  const [reason, setReason] = useDraftState(`${__draftScope}.reason`, "Moisture Damage & Rot");
  const [loggedBy, setLoggedBy] = useDraftState(`${__draftScope}.loggedBy`, "Warehouse Inspector");
  const [notes, setNotes] = useDraftState(`${__draftScope}.notes`, "");

  // Cart Items State for Multi-Product Entry
  const [cartItems, setCartItems] = useDraftState<CartSpoilageItem[]>(`${__draftScope}.cartItems`, []);

  // Item Input Line State
  const [productId, setProductId] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestionIdx, setSuggestionIdx] = useState(0);

  // Active Godowns for current company
  const availableGodowns = useMemo(() => {
    return getCompanyGodowns(activeCompanyId);
  }, [activeCompanyId]);

  const [godown, setGodown] = useState<Godown>(() => {
    const list = getCompanyGodowns(activeCompanyId);
    return list && list.length > 0 ? list[0] : "";
  });

  useEffect(() => {
    if (availableGodowns.length > 0 && !availableGodowns.includes(godown)) {
      setGodown(availableGodowns[0]);
    }
  }, [availableGodowns, godown]);

  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("kg");
  const [unitCost, setUnitCost] = useState("");

  // Refs for keyboard navigation (Enter -> move to next input)
  const productSearchRef = useRef<HTMLInputElement | null>(null);
  const godownRef = useRef<HTMLSelectElement | null>(null);
  const quantityRef = useRef<HTMLInputElement | null>(null);
  const unitCostRef = useRef<HTMLInputElement | null>(null);
  // Header refs
  const spoilageNoRef = useRef<HTMLInputElement | null>(null);
  const dateRef = useRef<HTMLInputElement | null>(null);
  const reasonRef = useRef<HTMLSelectElement | null>(null);
  const loggedByRef = useRef<HTMLInputElement | null>(null);
  const notesRef = useRef<HTMLInputElement | null>(null);

  const [submitting, setSubmitting] = useState(false);

  // Modal for viewing past voucher slip
  const [selectedVoucher, setSelectedVoucher] = useState<SpoilageRecord | null>(null);

  // History search state
  const [historySearch, setHistorySearch] = useState("");
  const [historyGodownFilter, setHistoryGodownFilter] = useState("all");
  const [historyRange, setHistoryRange] = useState<HistoryRangeFilter>("all");

  // Products available in the selected Godown
  const productsInGodown = useMemo(() => {
    return safeProducts.filter(p => (p && (p.godownStocks?.[godown] || 0) > 0));
  }, [safeProducts, godown]);

  const totalStockInSelectedGodown = useMemo(() => {
    return productsInGodown.reduce((sum, p) => sum + (p.godownStocks?.[godown] || 0), 0);
  }, [productsInGodown, godown]);

  // Filtered Products for Autocomplete inside the selected Godown
  const filteredProducts = useMemo(() => {
    const q = productSearch.toLowerCase().trim();
    if (!q) {
      if (productsInGodown.length > 0) return productsInGodown.slice(0, 15);
      return safeProducts.slice(0, 15);
    }
    // Search within products that are in this godown first
    const inGodownMatches = productsInGodown.filter(p =>
      (p.name || "").toLowerCase().includes(q) ||
      (p.category || "").toLowerCase().includes(q) ||
      (p.id || "").toLowerCase().includes(q)
    );
    if (inGodownMatches.length > 0) return inGodownMatches.slice(0, 15);
    // Fallback: search all products if not found in current godown
    return safeProducts.filter(p =>
      (p.name || "").toLowerCase().includes(q) ||
      (p.category || "").toLowerCase().includes(q) ||
      (p.id || "").toLowerCase().includes(q)
    ).slice(0, 15);
  }, [safeProducts, productsInGodown, productSearch]);

  const handleGodownChange = (newGodown: Godown) => {
    setGodown(newGodown);
    setProductId("");
    setProductSearch("");
    setQuantity("");
    setUnitCost("");
    setShowSuggestions(false);
  };

  // Reset suggestion index when search changes
  useEffect(() => {
    setSuggestionIdx(0);
  }, [productSearch]);

  const highlightMatch = (text: string, q: string) => {
    if (!q) return [{ text, match: false }];
    const lower = text.toLowerCase();
    const qLower = q.toLowerCase();
    const parts: { text: string; match: boolean }[] = [];
    let idx = 0;
    let found = lower.indexOf(qLower, idx);
    if (found === -1) {
      return [{ text, match: false }];
    }
    while (found !== -1) {
      if (found > idx) parts.push({ text: text.slice(idx, found), match: false });
      parts.push({ text: text.slice(found, found + qLower.length), match: true });
      idx = found + qLower.length;
      found = lower.indexOf(qLower, idx);
    }
    if (idx < text.length) parts.push({ text: text.slice(idx), match: false });
    return parts;
  };

  const activeProduct = useMemo(() => {
    return safeProducts.find(p => p && p.id === productId) || null;
  }, [productId, safeProducts]);

  const currentStockInGodown = activeProduct ? (activeProduct.godownStocks?.[godown] || 0) : 0;
  const currentTotalStock = activeProduct ? activeProduct.stock || 0 : 0;

  // Handle product selection
  const handleSelectProduct = (p: Product) => {
    setProductId(p.id);
    setProductSearch(p.name);
    setUnit(p.unit || "kg");
    const spc = getProductRecordedBuyPrice(p, p.packingType);
    setUnitCost((spc || p.buyPrice || 0).toString());
    setShowSuggestions(false);
  };

  // Add Item Row to Cart
  const handleAddItemRow = (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (!productId || !activeProduct) {
      toast.error("Please search and select a valid product first");
      return;
    }

    const qtyNum = parseFloat(quantity);
    if (isNaN(qtyNum) || qtyNum <= 0) {
      toast.error("Please enter a valid spoiled quantity (> 0)");
      return;
    }

    const costNum = parseFloat(unitCost);
    const validCost = isNaN(costNum) || costNum < 0 ? (activeProduct.buyPrice || 0) : costNum;
    const itemTotalLoss = qtyNum * validCost;

    if (qtyNum > currentStockInGodown) {
      toast.warning(`Note: Spoiled quantity (${qtyNum} ${unit}) exceeds Godown ${godown} stock (${currentStockInGodown} ${unit}). Stock will be adjusted.`);
    }

    const newItem: CartSpoilageItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      productId: activeProduct.id,
      productName: activeProduct.name,
      godown,
      quantity: qtyNum,
      unit: unit || activeProduct.unit || "unit",
      unitCost: validCost,
      totalLoss: itemTotalLoss,
      reason
    };

    setCartItems(prev => [...prev, newItem]);
    toast.success(`Added ${activeProduct.name} (${qtyNum} ${unit}) to spoilage entry!`);

    // Reset row input fields
    setProductId("");
    setProductSearch("");
    setQuantity("");
    setUnitCost("");
  };

  const handleRemoveItem = (id: string) => {
    setCartItems(prev => prev.filter(i => i && i.id !== id));
  };

  // Aggregated totals
  const totalItemsCount = cartItems.length;
  const totalSpoiledQty = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const totalFinancialLoss = cartItems.reduce((sum, item) => sum + item.totalLoss, 0);

  const handleSubmitSpoilageBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeCompanyId === "all") {
      toast.warning("All Companies view is READ-ONLY. Switch to a specific company branch to log spoilage.");
      return;
    }
    if (cartItems.length === 0) {
      toast.error("Please add at least one spoiled product row to the table before submitting.");
      return;
    }

    setSubmitting(true);

    const firstItem = cartItems[0];
    const itemsSummaryName = cartItems.length === 1
      ? firstItem.productName
      : `${firstItem.productName} (+${cartItems.length - 1} more items)`;

    const rec = await onAddSpoilage({
      spoilageNo,
      productId: firstItem.productId,
      productName: itemsSummaryName,
      godown: firstItem.godown,
      quantity: totalSpoiledQty,
      unit: firstItem.unit,
      unitCost: totalSpoiledQty > 0 ? totalFinancialLoss / totalSpoiledQty : firstItem.unitCost,
      totalLoss: totalFinancialLoss,
      date,
      reason,
      loggedBy,
      notes,
      items: cartItems.map(ci => ({
        productId: ci.productId,
        productName: ci.productName,
        godown: ci.godown,
        quantity: ci.quantity,
        unit: ci.unit,
        unitCost: ci.unitCost,
        totalLoss: ci.totalLoss,
        reason: ci.reason || reason
      }))
    });

    setSubmitting(false);

    if (rec) {
      setCartItems([]);
      setSpoilageNo(
        computeNextSequentialDocNo(
          [...(spoilages || []).map((s) => s?.spoilageNo), rec.spoilageNo],
          "SPL"
        )
      );
      setNotes("");
      setProductId("");
      setProductSearch("");
      setQuantity("");
      setUnitCost("");
    }
  };

  const fmt = (val: number) => `MVR ${(val || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

  // Filtered History (newest on top)
  const filteredHistory = useMemo(() => {
    const filtered = safeSpoilages.filter(s => {
      if (!s) return false;
      if (historyGodownFilter !== "all" && s.godown !== historyGodownFilter) {
        const hasGodownInItems = s.items && s.items.some(i => i.godown === historyGodownFilter);
        if (!hasGodownInItems) return false;
      }
      if (historySearch.trim()) {
        const q = historySearch.toLowerCase().trim();
        const spNo = (s.spoilageNo || "").toLowerCase();
        const pName = (s.productName || "").toLowerCase();
        const reas = (s.reason || "").toLowerCase();
        const logBy = (s.loggedBy || "").toLowerCase();
        const nots = (s.notes || "").toLowerCase();
        const itemNames = (s.items || []).map(i => i.productName.toLowerCase()).join(" ");

        return spNo.includes(q) || pName.includes(q) || reas.includes(q) || logBy.includes(q) || nots.includes(q) || itemNames.includes(q);
      }
      return true;
    });
    return sortHistoryNewestFirst(filterHistoryByRange(filtered, historyRange));
  }, [safeSpoilages, historySearch, historyGodownFilter, historyRange]);

  const historyTotalLoss = useMemo(() => {
    return filteredHistory.reduce((acc, item) => acc + (item.totalLoss || 0), 0);
  }, [filteredHistory]);

  const exportVoucherPdf = async (v: SpoilageRecord) => {
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF();
      doc.setFillColor(185, 28, 28);
      doc.rect(0, 0, 210, 24, "F");

      doc.setTextColor(255, 255, 255);
      doc.setFont("serif", "bold");
      doc.setFontSize(16);
      const activeCompName = PRECONFIGURED_COMPANIES.find(c => c && c.id === (localStorage.getItem("active_company_id") || "fb_evening"))?.name || "F&B Evening Store Pvt Ltd";
      doc.text(`${activeCompName.toUpperCase()} - SPOILAGE VOUCHER`, 14, 15);

      doc.setTextColor(30, 41, 59);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(`Voucher Ref: ${v.spoilageNo}`, 14, 34);
      doc.text(`Incident Date: ${formatDDMMYYYY(v.date)}`, 14, 40);
      doc.text(`Primary Reason: ${v.reason}`, 14, 46);
      doc.text(`Inspector: ${v.loggedBy || "Warehouse Inspector"}`, 140, 34);
      doc.text(`Total Cost Loss: MVR ${(v.totalLoss || 0).toLocaleString("en-US")}`, 140, 40);

      let y = 56;
      doc.setFillColor(241, 245, 249);
      doc.rect(14, y, 182, 8, "F");
      doc.setFont("helvetica", "bold");
      doc.text("#", 18, y + 5.5);
      doc.text("PRODUCT NAME", 30, y + 5.5);
      doc.text("GODOWN", 100, y + 5.5);
      doc.text("QTY", 130, y + 5.5);
      doc.text("UNIT COST", 155, y + 5.5);
      doc.text("TOTAL LOSS", 190, y + 5.5, { align: "right" });

      y += 8;
      doc.setFont("helvetica", "normal");

      const rowsToPrint = (v.items && v.items.length > 0) ? v.items : [{
        productId: v.productId,
        productName: v.productName,
        godown: v.godown,
        quantity: v.quantity,
        unit: v.unit,
        unitCost: v.unitCost,
        totalLoss: v.totalLoss
      }];

      rowsToPrint.forEach((row, idx) => {
        y += 7;
        if (y > 270) {
          doc.addPage();
          y = 20;
        }
        if (idx % 2 === 0) {
          doc.setFillColor(248, 250, 252);
          doc.rect(14, y - 1, 182, 6, "F");
        }
        doc.text(String(idx + 1), 18, y + 3.5);
        doc.text(row.productName.slice(0, 32), 30, y + 3.5);
        doc.text(`Godown ${row.godown}`, 100, y + 3.5);
        doc.text(`${row.quantity} ${row.unit}`, 130, y + 3.5);
        doc.text(`MVR ${(row.unitCost || 0).toLocaleString("en-US")}`, 155, y + 3.5);
        doc.text(`MVR ${(row.totalLoss || 0).toLocaleString("en-US")}`, 190, y + 3.5, { align: "right" });
      });

      if (v.notes) {
        y += 12;
        doc.setFont("helvetica", "bold");
        doc.text("Audit Remarks / Notes:", 14, y);
        doc.setFont("helvetica", "normal");
        doc.text(v.notes, 14, y + 6);
      }

      doc.save(`spoilage_voucher_${v.spoilageNo}.pdf`);
      toast.success(`Exported Spoilage Voucher PDF #${v.spoilageNo}!`);
    } catch (e: any) {
      toast.error(`Export failed: ${e.message}`);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto font-mono">
      {/* Title & Mode Switcher Bar */}
      <div className="pl-3 py-1 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground font-serif tracking-tight flex items-center gap-2">
            <AlertTriangle className="text-red-500" size={24} /> Cargo Spoilage & Wastage Entry
          </h1>
          <p className="text-muted-foreground text-xs mt-0.5">
            Log damaged, expired, or spoiled products with multi-item billing inputs & automatic stock deduction
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {activeCompanyId === "all" ? (
            <div className="px-3 py-1.5 bg-amber-500/10 border border-amber-500/30 rounded-lg flex items-center gap-1.5 text-amber-700 dark:text-amber-400 tabular-nums text-xs font-bold">
              <Lock size={14} /> READ-ONLY VIEW (ALL COMPANIES)
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setViewMode("new")}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-all shadow-sm ${
                viewMode === "new"
                  ? "bg-red-600 text-white"
                  : "bg-card border border-border text-foreground hover:bg-secondary/40"
              }`}
            >
              <PlusCircle size={14} /> NEW ENTRY <span className="text-[10px] opacity-75">[Alt+K]</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setViewMode("history")}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-all shadow-sm ${
              viewMode === "history" || activeCompanyId === "all"
                ? "bg-red-600 text-white"
                : "bg-card border border-border text-foreground hover:bg-secondary/40"
            }`}
          >
            <History size={14} /> SPOILAGE LOGS ({safeSpoilages.length}) <span className="text-[10px] opacity-75">[Alt+H]</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="p-2 border border-border bg-card hover:bg-secondary/30 rounded-lg text-muted-foreground hover:text-foreground transition-colors"
            title="Refresh Data"
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {/* VIEW MODE: NEW ENTRY */}
      {viewMode === "new" && activeCompanyId !== "all" ? (
        <form onSubmit={handleSubmitSpoilageBill} className="space-y-6">
          {/* Header Metadata Panel (Purchase Billing Header) */}
          <div className="bg-card border border-border p-5 rounded-lg shadow-sm space-y-4">
            <div className="border-b border-border pb-3 flex items-center justify-between">
              <h3 className="font-bold text-foreground text-xs flex items-center gap-2">
                <ShieldAlert className="text-red-500" size={16} /> Spoilage Incident Header & Audit Information
              </h3>
              <span className="text-xs text-red-600 font-bold bg-red-500/10 border border-red-500/20 px-2.5 py-0.5 rounded-full">
                Voucher Ref: {spoilageNo}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
              {/* Voucher Ref # */}
              <div>
                <label className="block text-[10px] text-muted-foreground mb-1 font-bold">
                  Spoilage Ref No <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={spoilageNo}
                  ref={spoilageNoRef}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.stopPropagation();
                      try { (e.nativeEvent as any).stopImmediatePropagation(); } catch (err) {}
                      setTimeout(() => dateRef.current?.focus(), 0);
                    }
                  }}
                  onChange={e => setSpoilageNo(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                />
              </div>

              {/* Date */}
              <div>
                <label className="block text-[10px] text-muted-foreground mb-1 font-bold">
                  Incident Date <span className="text-red-500">*</span>
                </label>
                <DDMMYYYYDateInput
                  value={date}
                  inputRef={dateRef}
                  placeholder="dd/mm/yyyy"
                  onChange={(val: string) => setDate(val)}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.stopPropagation();
                      try { (e.nativeEvent as any).stopImmediatePropagation(); } catch (err) {}
                      setTimeout(() => reasonRef.current?.focus(), 0);
                    }
                  }}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                />
              </div>

              {/* Spoilage Cause Reason */}
              <div>
                <label className="block text-[10px] text-muted-foreground mb-1 font-bold">
                  Primary Spoilage Cause <span className="text-red-500">*</span>
                </label>
                <Select
                  openOnlyOnType
                  value={reason}
                  ref={reasonRef}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.stopPropagation();
                      try { (e.nativeEvent as any).stopImmediatePropagation(); } catch (err) {}
                      setTimeout(() => loggedByRef.current?.focus(), 0);
                    }
                  }}
                  onChange={e => setReason(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold"
                >
                  <option value="Moisture Damage & Rot">Moisture Damage & Rot</option>
                  <option value="Expired / Perished Cargo">Expired / Perished Cargo</option>
                  <option value="Transit & Handling Damage">Transit & Handling Damage</option>
                  <option value="Pest / Insect Contamination">Pest / Insect Contamination</option>
                  <option value="Cold Storage Temperature Breach">Cold Storage Temperature Breach</option>
                  <option value="Packaging Leakage / Breakage">Packaging Leakage / Breakage</option>
                  <option value="Other Damage">Other Damage</option>
                </Select>
              </div>

              {/* Inspector / Logged By */}
              <div>
                <label className="block text-[10px] text-muted-foreground mb-1 font-bold">
                  Inspector / Logged By
                </label>
                <input
                  type="text"
                  placeholder="e.g. Warehouse Manager..."
                  value={loggedBy}
                  ref={loggedByRef}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.stopPropagation();
                      try { (e.nativeEvent as any).stopImmediatePropagation(); } catch (err) {}
                      setTimeout(() => notesRef.current?.focus(), 0);
                    }
                  }}
                  onChange={e => setLoggedBy(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold"
                />
              </div>
            </div>

            {/* Audit Notes */}
            <div>
              <label className="block text-[10px] text-muted-foreground mb-1 font-bold">
                Detailed Audit & Physical Condition Remarks
              </label>
              <input
                type="text"
                value={notes}
                ref={notesRef}
                onKeyDown={e => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    try { (e.nativeEvent as any).stopImmediatePropagation(); } catch (err) {}
                    setTimeout(() => {
                      godownRef.current?.focus();
                    }, 0);
                  }
                }}
                onChange={e => setNotes(e.target.value)}
                placeholder="Enter batch details, damage notes, container # or disposal authorization..."
                className="w-full px-3.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs"
              />
            </div>
          </div>

          {/* ITEM INPUT BAR (Godown-First Spoilage Entry) */}
          <div className="bg-card border border-border p-5 rounded-lg shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-border pb-3 gap-2">
              <div>
                <h3 className="font-bold text-foreground text-xs flex items-center gap-2">
                  <BoxIcon className="text-red-500" size={15} /> Add Products To Spoilage Entry
                </h3>
                <p className="text-[10px] text-muted-foreground mt-0.5">
                  Godown-wise spoilage logging: Select Godown first, then add spoiled items from that godown
                </p>
              </div>
              <span className="text-[10px] font-bold px-2.5 py-1 bg-red-500/10 text-red-600 rounded-full border border-red-500/20">
                Active: Godown {godown} ({productsInGodown.length} products available)
              </span>
            </div>

            {/* STEP 1: PRIMARY GODOWN SELECTION (MAIN INPUT) */}
            <div className="p-3.5 bg-red-500/5 dark:bg-red-950/20 border-2 border-red-500/30 rounded-lg space-y-2.5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-red-500 text-white rounded-lg shadow-sm">
                    <Warehouse size={18} />
                  </div>
                  <div>
                    <label className="block text-xs font-extrabold text-foreground">
                      Step 1: Select Godown Hub <span className="text-red-500 font-bold">(Main Input)</span>
                    </label>
                    <p className="text-[11px] text-muted-foreground">
                      All products & stock counts in Step 2 are filtered to this Godown
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 w-full md:w-auto min-w-0">
                  <Select
                    openOnlyOnType
                    value={godown}
                    ref={godownRef}
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        e.stopPropagation();
                        try { (e.nativeEvent as any).stopImmediatePropagation(); } catch (err) {}
                        setTimeout(() => productSearchRef.current?.focus(), 0);
                      }
                    }}
                    onChange={e => handleGodownChange(e.target.value as Godown)}
                    className="w-full md:w-auto max-w-full min-w-0 px-3 sm:px-4 py-2 border-2 border-red-500/40 focus:border-red-500 rounded-lg bg-input-background text-foreground text-xs font-bold shadow-sm focus:outline-none"
                  >
                    {availableGodowns.map(g => {
                      const count = safeProducts.filter(p => (p && (p.godownStocks?.[g] || 0) > 0)).length;
                      return (
                        <option key={g} value={g}>
                          Godown {g} ({count} items with stock)
                        </option>
                      );
                    })}
                  </Select>
                </div>
              </div>

              {/* Quick Godown Pills */}
              <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-red-500/15">
                <span className="text-[10px] text-muted-foreground uppercase font-bold mr-1">Quick Select:</span>
                {availableGodowns.map(g => {
                  const isSelected = godown === g;
                  const gCount = safeProducts.filter(p => (p && (p.godownStocks?.[g] || 0) > 0)).length;
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => handleGodownChange(g)}
                      className={`px-2.5 py-1 rounded-lg text-xs tabular-nums font-bold transition-all flex items-center gap-1 ${
                        isSelected
                          ? "bg-red-600 text-white shadow-sm ring-2 ring-red-400"
                          : "bg-secondary/60 hover:bg-secondary text-foreground border border-border"
                      }`}
                    >
                      <span>Godown {g}</span>
                      <span className={`text-[10px] px-1 rounded ${isSelected ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"}`}>
                        {gCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* STEP 2: PRODUCT, QUANTITY & COST INPUTS */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end pt-1">
              {/* Product Autocomplete Search inside selected Godown (6 cols) */}
              <div className="md:col-span-6 relative">
                <label className="block text-[11px] text-muted-foreground mb-1 uppercase font-bold flex items-center justify-between">
                  <span>Step 2: Product in Godown {godown}</span>
                  <span className="text-primary font-bold">{productsInGodown.length} available</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    data-first-field
                    placeholder={`Search ${productsInGodown.length} products in Godown ${godown}...`}
                    value={productSearch}
                    onChange={e => {
                      const val = e.target.value;
                      setProductSearch(val);
                      setShowSuggestions(val.trim().length > 0);
                      setSuggestionIdx(0);
                      if (productId) setProductId("");
                    }}
                    ref={productSearchRef}
                    onFocus={e => e.target.select()}
                    onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                    onKeyDown={e => {
                      const key = e.key;
                      if (key === "ArrowDown") {
                        e.preventDefault();
                        if (showSuggestions && productSearch.trim().length > 0) {
                          setSuggestionIdx(prev => Math.min(filteredProducts.length - 1, prev + 1));
                        }
                        return;
                      }
                      if (key === "ArrowUp") {
                        e.preventDefault();
                        if (showSuggestions && productSearch.trim().length > 0) {
                          setSuggestionIdx(prev => Math.max(0, prev - 1));
                        }
                        return;
                      }
                      if (key === "Escape") {
                        e.preventDefault();
                        setShowSuggestions(false);
                        return;
                      }
                      if (key === "Enter") {
                        e.preventDefault();
                        e.stopPropagation();
                        try { (e.nativeEvent as any).stopImmediatePropagation(); } catch (err) {}
                        if (showSuggestions && productSearch.trim().length > 0 && filteredProducts.length > 0) {
                          const sel = filteredProducts[suggestionIdx] || filteredProducts[0];
                          handleSelectProduct(sel);
                          setShowSuggestions(false);
                          setTimeout(() => quantityRef.current?.focus(), 0);
                          return;
                        }
                        setShowSuggestions(false);
                        setTimeout(() => quantityRef.current?.focus(), 0);
                      }
                    }}
                    className="w-full pl-9 pr-3 py-2.5 min-h-[42px] border-2 border-border focus:border-primary rounded-lg bg-input-background text-foreground text-sm font-bold focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                </div>

                {/* Dropdown Suggestions */}
                {showSuggestions && productSearch.trim().length > 0 && filteredProducts.length > 0 && (
                  <div className="absolute z-40 left-0 mt-1.5 w-full sm:min-w-[460px] max-w-[calc(100vw-2rem)] bg-card border-2 border-primary/35 rounded-lg shadow-2xl max-h-[360px] overflow-y-auto divide-y divide-border">
                    <div className="px-4 py-2 bg-secondary/50 text-[11px] font-bold text-muted-foreground flex items-center justify-between">
                      <span>Products in Godown {godown}</span>
                      <span>Stock / Rate</span>
                    </div>
                    {filteredProducts.map((p, idx) => {
                      const parts = highlightMatch(p.name || "", productSearch);
                      const isActive = idx === suggestionIdx;
                      const gStock = p.godownStocks?.[godown] || 0;
                      return (
                        <div
                          key={p.id}
                          onMouseEnter={() => setSuggestionIdx(idx)}
                          onClick={() => {
                            setSuggestionIdx(idx);
                            handleSelectProduct(p);
                            setShowSuggestions(false);
                            setTimeout(() => quantityRef.current?.focus(), 0);
                          }}
                          className={`px-4 py-3 cursor-pointer flex items-center justify-between gap-3 text-sm ${isActive ? 'bg-primary/15 font-bold' : 'hover:bg-secondary/40'}`}
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-foreground text-sm">
                              {parts.map((pt, i) => pt.match ? (
                                <span key={i} className="text-primary font-extrabold">{pt.text}</span>
                              ) : (
                                <span key={i}>{pt.text}</span>
                              ))}
                            </div>
                            <span className="text-[11px] text-muted-foreground">{p.category || "General"}</span>
                          </div>
                          <div className="text-right font-mono shrink-0">
                            <span className={`text-xs font-bold block ${gStock > 0 ? "text-primary" : "text-amber-500"}`}>
                              Godown {godown}: {gStock} {p.unit}
                            </span>
                            <span className="text-[11px] text-muted-foreground">Buy: MVR {fmtAmount(p.buyPrice)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Quantity Spoiled (2 cols) */}
              <div className="md:col-span-2">
                <label className="block text-[10px] text-muted-foreground mb-1 uppercase font-bold flex items-center justify-between">
                  <span>Step 3: Spoiled Qty ({unit || "units"})</span>
                  {activeProduct && (
                    <span className="text-primary font-bold">Max: {currentStockInGodown}</span>
                  )}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  placeholder={activeProduct ? `Max: ${currentStockInGodown} ${unit}` : "Qty..."}
                  value={quantity}
                  ref={quantityRef}
                  onChange={e => setQuantity(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.stopPropagation();
                      try { (e.nativeEvent as any).stopImmediatePropagation(); } catch (err) {}
                      setTimeout(() => unitCostRef.current?.focus(), 0);
                    }
                  }}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                />
              </div>

              {/* Unit Cost Buy Rate (2 cols) */}
              <div className="md:col-span-2">
                <label className="block text-[10px] text-muted-foreground mb-1 uppercase font-bold">
                  Step 4: Buy Rate (MVR)
                </label>
                <input
                  type="number"
                  step="any"
                  placeholder="Cost rate..."
                  value={unitCost}
                  ref={unitCostRef}
                  onChange={e => setUnitCost(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.stopPropagation();
                      try { (e.nativeEvent as any).stopImmediatePropagation(); } catch (err) {}
                      handleAddItemRow();
                      // focus back to product search for next row in the same godown
                      setTimeout(() => {
                        setShowSuggestions(false);
                        productSearchRef.current?.focus();
                      }, 50);
                    }
                  }}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                />
              </div>

              {/* Add Item Button (2 cols) */}
              <div className="md:col-span-2">
                <button
                  type="button"
                  onClick={handleAddItemRow}
                  className="w-full py-2 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 shadow transition-all"
                >
                  <Plus size={14} /> ADD ITEM ROW
                </button>
              </div>
            </div>

            {/* Selected Product Stock Pill Indicator */}
            {activeProduct && (
              <div className="p-2.5 bg-secondary/30 border border-border rounded-lg flex items-center justify-between text-xs tabular-nums">
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <span className="font-bold text-foreground">{activeProduct.name}</span>
                  <span className="px-2 py-0.5 bg-primary/10 border border-primary/20 text-primary rounded-full text-[10px] font-bold">
                    {activeProduct.category}
                  </span>
                </div>
                <div className="flex items-center gap-4 text-[11px]">
                  <span>Total Enterprise Stock: <strong className="text-foreground">{currentTotalStock} {activeProduct.unit}</strong></span>
                  <span className="text-primary font-bold">
                    Godown {godown} Stock: <strong>{currentStockInGodown} {activeProduct.unit}</strong>
                  </span>
                  <span>Buy Price: <strong>MVR {fmtAmount(activeProduct.buyPrice)}</strong></span>
                </div>
              </div>
            )}
          </div>

          {/* MULTI-ITEM BILL TABLE (Purchase Billing Item Cart) */}
          <div className="bg-card border border-border rounded-lg p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-foreground text-xs flex items-center gap-2">
                <FileSpreadsheet className="text-red-500" size={15} /> Spoilage Entry Product Items ({cartItems.length})
              </h3>
              {cartItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCartItems([])}
                  className="text-xs text-red-500 hover:underline flex items-center gap-1"
                >
                  <Trash2 size={12} /> Clear All Rows
                </button>
              )}
            </div>

            {cartItems.length === 0 ? (
              <div className="p-10 text-center border-2 border-dashed border-border rounded-lg text-muted-foreground text-xs space-y-2">
                <AlertCircle className="mx-auto text-muted-foreground" size={28} />
                <p className="font-bold text-foreground">No spoiled products added to this entry yet.</p>
                <p className="text-[11px]">Search and select a product using the bar above and click "ADD ITEM ROW".</p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-border rounded-lg">
                <table className="w-full text-left text-xs border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-secondary/40 border-b border-border text-[10px] uppercase text-muted-foreground font-bold">
                      <th className="p-3 w-10">#</th>
                      <th className="p-3 min-w-[200px]">Product Description</th>
                      <th className="p-3">Godown Hub</th>
                      <th className="p-3 text-right">Spoiled Qty</th>
                      <th className="p-3 text-right">Unit Buy Rate</th>
                      <th className="p-3 text-right">Total Cost Loss (MVR)</th>
                      <th className="p-3 w-12 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {cartItems.map((item, idx) => (
                      <tr key={item.id} className="hover:bg-secondary/20 transition-colors">
                        <td className="p-3 text-muted-foreground text-center font-bold">{idx + 1}</td>
                        <td className="p-3 font-bold text-foreground">
                          {item.productName}
                        </td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 bg-secondary border border-border rounded-md text-[11px] font-bold">
                            Godown {item.godown}
                          </span>
                        </td>
                        <td className="p-3 text-right font-bold text-foreground">
                          {item.quantity} {item.unit}
                        </td>
                        <td className="p-3 text-right text-muted-foreground">
                          {fmt(item.unitCost)}
                        </td>
                        <td className="p-3 text-right font-extrabold text-red-600">
                          {fmt(item.totalLoss)}
                        </td>
                        <td className="p-3 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            className="p-1 text-red-500 hover:bg-red-500/10 rounded transition-colors"
                            title="Remove Product Row"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* BILL SUMMARY & SUBMIT FOOTER */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div className="bg-secondary/30 border border-border p-3.5 rounded-lg space-y-1">
                <span className="text-[10px] text-muted-foreground uppercase font-bold">Total Product Items</span>
                <div className="text-xl font-extrabold text-foreground">{totalItemsCount} Line Items</div>
                <span className="text-[10px] text-muted-foreground">{totalSpoiledQty} total units damaged</span>
              </div>

              <div className="bg-red-500/10 border border-red-500/30 p-3.5 rounded-lg space-y-1">
                <span className="text-xs text-red-700 dark:text-red-400 font-semibold">Total Financial Cost Loss</span>
                <div className="text-xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400">{fmt(totalFinancialLoss)}</div>
                <span className="text-[11px] text-red-700 dark:text-red-300">Acquisition stock loss</span>
              </div>

              <div className="flex items-center">
                <button
                  type="submit"
                  disabled={submitting || cartItems.length === 0}
                  className="w-full py-3.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-2 shadow-lg transition-all"
                >
                  {submitting ? <RefreshCw size={16} className="animate-spin" /> : <AlertTriangle size={16} />}
                  {submitting ? "RECORDING SPOILAGE..." : "RECORD SPOILAGE ENTRY & DEDUCT STOCK"}
                </button>
              </div>
            </div>
          </div>
        </form>
      ) : (
        /* VIEW MODE: SPOILAGE HISTORY & AUDIT LOGS */
        <div className="space-y-5 font-mono">
          {/* History Cockpit Bar */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-card border border-border p-4 rounded-lg space-y-1 shadow-sm">
              <span className="text-[10px] text-muted-foreground uppercase font-bold">Total Spoilage Incidents</span>
              <div className="text-2xl font-extrabold text-foreground">{filteredHistory.length} Voucher Records</div>
              <span className="text-[10px] text-muted-foreground">Historical damaged cargo entries</span>
            </div>

            <div className="bg-card border border-border p-4 rounded-lg space-y-1 shadow-sm">
              <span className="text-[10px] text-red-600 uppercase font-bold">Total Financial Cost Loss</span>
              <div className="text-2xl font-extrabold text-red-600">{fmt(historyTotalLoss)}</div>
              <span className="text-[10px] text-red-600/80">Aggregated inventory cost loss</span>
            </div>

            <div className="bg-card border border-border p-4 rounded-lg space-y-1 shadow-sm flex flex-col justify-between">
              <span className="text-[10px] text-muted-foreground uppercase font-bold">Actions & Filters</span>
              <button
                type="button"
                onClick={() => setViewMode("new")}
                className="py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 shadow"
              >
                <PlusCircle size={14} /> Create New Spoilage Entry
              </button>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="bg-card border border-border p-4 rounded-lg flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[220px]">
              <input
                type="text"
                value={historySearch}
                onChange={e => setHistorySearch(e.target.value)}
                placeholder="Search history by Ref #, product, cause, notes..."
                className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs"
              />
            </div>

            <Select
              openOnlyOnType
              value={historyGodownFilter}
              onChange={e => setHistoryGodownFilter(e.target.value)}
              className="px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
            >
              <option value="all">All Godowns</option>
              {availableGodowns.map(g => (
                <option key={g} value={g}>Godown {g}</option>
              ))}
            </Select>

            <div className="flex items-center gap-1.5">
              {HISTORY_RANGE_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setHistoryRange(opt.value)}
                  className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-all cursor-pointer ${
                    historyRange === opt.value
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-secondary/40 text-muted-foreground border-border hover:bg-secondary"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* History Log Table */}
          <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
            <div className="overflow-x-auto max-h-[70vh] overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 z-10 bg-secondary/95 backdrop-blur">
                <tr className="border-b border-border text-[10px] uppercase text-muted-foreground font-bold">
                  <th className="p-3">Ref No</th>
                  <th className="p-3">Date &amp; Time</th>
                  <th className="p-3">Products Logged</th>
                  <th className="p-3 text-center">Godown Hub</th>
                  <th className="p-3 text-right">Total Qty Spoiled</th>
                  <th className="p-3 text-right">Total Cost Loss (MVR)</th>
                  <th className="p-3">Primary Cause</th>
                  <th className="p-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredHistory.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-10 text-center text-muted-foreground italic">
                      No spoilage voucher logs found matching filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredHistory.map((s, idx) => (
                    <tr key={s.id || idx} className="hover:bg-secondary/20 transition-colors">
                      <td className="p-3 font-bold text-red-600">{s.spoilageNo}</td>
                      <td className="p-3 text-muted-foreground whitespace-nowrap font-mono">
                        <div>{formatDDMMYYYY(s.date)}</div>
                        {formatHistoryTime(s) && (
                          <div className="text-[10.5px] font-semibold text-foreground/75 tabular-nums mt-0.5">
                            {formatHistoryTime(s)}
                          </div>
                        )}
                      </td>
                      <td className="p-3 font-semibold text-foreground">
                        {s.productName}
                        {s.items && s.items.length > 0 && (
                          <div className="text-[10px] text-muted-foreground">
                            {s.items.length} item(s) in this voucher
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-center font-bold text-foreground">
                        Godown {s.godown}
                      </td>
                      <td className="p-3 text-right font-bold text-foreground">
                        {s.quantity} {s.unit}
                      </td>
                      <td className="p-3 text-right font-extrabold text-red-600">
                        {fmt(s.totalLoss)}
                      </td>
                      <td className="p-3 text-muted-foreground text-[11px]">
                        {s.reason}
                      </td>
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => setSelectedVoucher(s)}
                          className="px-2.5 py-1 bg-secondary hover:bg-secondary/80 border border-border rounded-lg text-[11px] font-bold text-foreground flex items-center justify-center gap-1 mx-auto"
                        >
                          <Eye size={12} /> View Slip
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {/* SPOILAGE VOUCHER SLIP MODAL */}
      {selectedVoucher && (
        <div className="fixed inset-0 z-[110] bg-[#0d1410]/60 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-card border border-border rounded-lg shadow-2xl max-w-2xl w-full p-4 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto overscroll-contain font-mono">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <AlertTriangle className="text-red-500" size={20} />
                <h3 className="font-bold text-foreground text-sm font-serif">
                  Cargo Spoilage Voucher #{selectedVoucher.spoilageNo}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVoucher(null)}
                className="p-1 hover:bg-secondary rounded-lg text-muted-foreground hover:text-foreground"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs bg-secondary/30 p-3 rounded-lg border border-border">
              <div>
                <span className="text-[10px] text-muted-foreground uppercase font-bold block">Voucher Reference</span>
                <span className="font-bold text-red-600">{selectedVoucher.spoilageNo}</span>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground uppercase font-bold block">Incident Date</span>
                <span className="font-bold text-foreground">{formatDDMMYYYY(selectedVoucher.date)}</span>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground uppercase font-bold block">Primary Cause</span>
                <span className="font-semibold text-foreground">{selectedVoucher.reason}</span>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground uppercase font-bold block">Logged By</span>
                <span className="font-semibold text-foreground">{selectedVoucher.loggedBy || "Warehouse Inspector"}</span>
              </div>
            </div>

            {/* Items Breakdown */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-foreground">Spoiled Item Breakdown</h4>
              <div className="border border-border rounded-lg overflow-hidden text-xs">
                <table className="w-full text-left border-collapse font-mono">
                  <thead>
                    <tr className="bg-secondary/40 border-b border-border text-[10px] uppercase text-muted-foreground font-bold">
                      <th className="p-2.5">#</th>
                      <th className="p-2.5">Product Name</th>
                      <th className="p-2.5">Godown</th>
                      <th className="p-2.5 text-right">Spoiled Qty</th>
                      <th className="p-2.5 text-right">Unit Rate</th>
                      <th className="p-2.5 text-right">Total Loss</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {((selectedVoucher.items && selectedVoucher.items.length > 0) ? selectedVoucher.items : [{
                      productId: selectedVoucher.productId,
                      productName: selectedVoucher.productName,
                      godown: selectedVoucher.godown,
                      quantity: selectedVoucher.quantity,
                      unit: selectedVoucher.unit,
                      unitCost: selectedVoucher.unitCost,
                      totalLoss: selectedVoucher.totalLoss
                    }]).map((row, idx) => (
                      <tr key={idx}>
                        <td className="p-2.5 text-muted-foreground">{idx + 1}</td>
                        <td className="p-2.5 font-bold text-foreground">{row.productName}</td>
                        <td className="p-2.5 font-bold text-foreground">Godown {row.godown}</td>
                        <td className="p-2.5 text-right font-bold text-foreground">{row.quantity} {row.unit}</td>
                        <td className="p-2.5 text-right text-muted-foreground">{fmt(row.unitCost)}</td>
                        <td className="p-2.5 text-right font-extrabold text-red-600">{fmt(row.totalLoss)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {selectedVoucher.notes && (
              <div className="p-3 bg-secondary/20 border border-border rounded-lg text-xs space-y-1">
                <span className="text-[10px] text-muted-foreground uppercase font-bold block">Audit Remarks & Notes</span>
                <p className="text-foreground italic">{selectedVoucher.notes}</p>
              </div>
            )}

            <div className="pt-2 flex items-center justify-between">
              <div className="text-xs">
                <span className="text-muted-foreground block text-[10px] uppercase font-bold">Total Cost Loss</span>
                <span className="text-lg font-extrabold text-red-600">{fmt(selectedVoucher.totalLoss)}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => exportVoucherPdf(selectedVoucher)}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow"
                >
                  <Download size={14} /> Export Voucher PDF
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedVoucher(null)}
                  className="px-4 py-2 bg-secondary border border-border hover:bg-secondary/80 text-foreground rounded-lg text-xs font-bold"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


export default PurchaseSpoilagePage;
