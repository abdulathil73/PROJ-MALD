import React, { useEffect, useState, useMemo } from "react";
import { Package, Warehouse, ArrowDownToLine, ArrowUpFromLine, SlidersHorizontal, Search, Plus, Menu, RefreshCw, X, PlusCircle, Building, Trash2, Calculator, Eye, FileText, Download, Filter, CircleCheck, Upload, Truck, ArrowRightLeft, DollarSign } from "lucide-react";
import { toast } from "sonner";
import type { Category, Product, Supplier, StockEntry, Voucher } from "../types";
import {
  setupPdfWorker,
  PRECONFIGURED_COMPANIES,
  fmtAmount,
  getBaseProductName,
  formatDDMMYYYY,
  getCompanyGodowns,
  getGodownDisplayName,
  getPreconfiguredCompanyGodowns,
} from "../utils/appUtils";
import { useDraftRestoredNotice, useDraftState } from "../utils/useDraftState";
import {
  allocateInwardCostToItems,
  buildCostingAccountTransferVouchers,
  buildCostingInventoryEntryPayload,
  computeInwardCostingSummary,
  computeInvoiceValueInUsd,
  findSyncedCostingInventoryEntry,
  getCostingPayableAccountOptions,
  getPayableGroupCandidates,
  getShipmentExpenseLedgers,
  getSupplierAccountOptions,
  matchPdfItemToCreatedProduct,
  matchSupplierNameToAccount,
  resolveCostingPurchaseDebitAccount,
  type CostingLineItem,
} from "../utils/costingUtils";
import { notifyMasterLedgersUpdated, useMasterLedgers } from "../utils/masterLedgers";
import SearchableSelect, { Select, type SelectOptionItem } from "../components/SearchableSelect";

// ─── Costing Engine Cockpit (Costing Inward & Costing Outward) ──────────────────

interface InwardFeeItem {
  id: string;
  name: string;
  amountMvr: number;
  payableAccount?: string;
}

function CostingPage({
  products = [],
  entries = [],
  suppliers = [],
  vouchers = [],
  activeCompanyId,
  currentPage,
  setPage,
  onRefresh,
  onVouchersCreated,
}: {
  products?: Product[];
  entries?: StockEntry[];
  suppliers?: Supplier[];
  vouchers?: Voucher[];
  activeCompanyId?: string;
  currentPage?: string;
  setPage: (p: string) => void;
  onRefresh?: () => void;
  onVouchersCreated?: (created: Voucher[]) => void;
}) {
  // State preserver: unsaved form fields survive page switches and refreshes (see utils/useDraftState).
  const __draftScope = "costing";
  useDraftRestoredNotice(__draftScope, "costing sheet");
  const activeSubTab = currentPage === "costing-outward" ? "outward" : "inward";

  // Multi-Currency Converter Exchange Rates (USD/EUR/INR -> MVR)
  const [selectedCurrency, setSelectedCurrency] = useDraftState<"USD" | "EUR" | "INR" | "MVR">(`${__draftScope}.selectedCurrency`, "USD");
  const [exchangeRates, setExchangeRates] = useState<Record<string, number>>({
    USD: 15.42, // 1 USD = 15.42 MVR
    EUR: 16.85, // 1 EUR = 16.85 MVR
    INR: 0.185, // 1 INR = 0.185 MVR
    MVR: 1.00,  // 1 MVR = 1.00 MVR
  });

  const activeRate = exchangeRates[selectedCurrency] || 15.42;

  const setUsdToMvrRate = (r: number) => {
    setExchangeRates(prev => ({ ...prev, [selectedCurrency]: r }));
  };

  // Purchase Bill selection / manual entry
  const [selectedBillId, setSelectedBillId] = useDraftState<string>(`${__draftScope}.selectedBillId`, "");
  const [purchaseBillUsd, setPurchaseBillUsd] = useDraftState<string>(`${__draftScope}.purchaseBillUsd`, "");
  const [freightChargesUsd, setFreightChargesUsd] = useDraftState<string>(`${__draftScope}.freightChargesUsd`, "");
  const [supplierName, setSupplierName] = useDraftState<string>(`${__draftScope}.supplierName`, "");
  const [billNotes, setBillNotes] = useDraftState<string>(`${__draftScope}.billNotes`, "");

  // Shipment Expenses ledgers created in Master Data under the "Shipment Expenses" group (zero hardcoded defaults)
  const {
    ledgers: masterLedgers,
    groups: masterGroups,
    loading: masterLedgersLoading,
  } = useMasterLedgers(activeCompanyId);
  const shipmentExpenseLedgers = useMemo(
    () => getShipmentExpenseLedgers(masterLedgers, masterGroups),
    [masterLedgers, masterGroups]
  );

  // All created Payable Accounts selectable in Costing & Margins
  // (SHIPMENT PAYABLE, PAYABLE, Liability groups, SUNDRY CREDITORS MVR/USD vendors, and GST PAYABLE)
  const costingPayableOptions = useMemo(
    () => getCostingPayableAccountOptions(masterLedgers, masterGroups, suppliers),
    [masterLedgers, masterGroups, suppliers]
  );

  const payableGroupCandidates = useMemo(
    () => getPayableGroupCandidates(masterGroups),
    [masterGroups]
  );

  // Created Supplier Accounts (SUNDRY CREDITORS ledgers & Suppliers master)
  const supplierAccountOptions = useMemo(
    () => getSupplierAccountOptions(suppliers, masterLedgers, masterGroups),
    [suppliers, masterLedgers, masterGroups]
  );

  const supplierSelectOptions = useMemo<SelectOptionItem[]>(
    () =>
      supplierAccountOptions.map((opt) => ({
        value: opt.ledgerName,
        label: opt.supplierName,
        group: `${opt.currency || "USD"} · ${opt.groupName}`,
        keywords: `${opt.ledgerName} ${opt.supplierName} ${opt.currency || ""}`.trim(),
      })),
    [supplierAccountOptions]
  );

  const payableSelectOptions = useMemo<SelectOptionItem[]>(
    () =>
      costingPayableOptions.map((opt) => ({
        value: opt.ledgerName,
        label: opt.ledgerName,
        group:
          opt.category === "creditor" && opt.currency
            ? `${opt.currency} · ${opt.groupName}`
            : opt.groupName,
        keywords: opt.keywords,
      })),
    [costingPayableOptions]
  );

  const purchaseDebitAccount = useMemo(
    () => resolveCostingPurchaseDebitAccount(masterLedgers, masterGroups),
    [masterLedgers, masterGroups]
  );

  // Fee input state — strictly driven by created ledgers under "Shipment Expenses"
  const [selectedFeeName, setSelectedFeeName] = useDraftState<string>(`${__draftScope}.selectedFeeName`, "");
  const [inputFeeAmountMvr, setInputFeeAmountMvr] = useDraftState<string>(`${__draftScope}.inputFeeAmountMvr`, "");
  const [selectedPayableAccount, setSelectedPayableAccount] = useDraftState<string>(`${__draftScope}.selectedPayableAccount`, "");
  const [inputFeePayableAccount, setInputFeePayableAccount] = useState<string>("");

  // Inline Quick-Create Payable Ledger state (lets users create a ledger under SHIPMENT PAYABLE / PAYABLE without leaving Costing)
  const [isQuickCreatePayableOpen, setIsQuickCreatePayableOpen] = useState<boolean>(false);
  const [newPayableLedgerName, setNewPayableLedgerName] = useState<string>("");
  const [newPayableLedgerGroup, setNewPayableLedgerGroup] = useState<string>("");
  const [isSavingPayableLedger, setIsSavingPayableLedger] = useState<boolean>(false);

  // Receiving Godown & Inventory Stock Sync state
  const [serverGodowns, setServerGodowns] = useState<Array<{ id?: string; code?: string; name?: string }>>([]);
  const [receivingGodown, setReceivingGodown] = useDraftState<string>(`${__draftScope}.receivingGodown`, "");
  const [syncItemsToInventory, setSyncItemsToInventory] = useDraftState<boolean>(`${__draftScope}.syncItemsToInventory`, true);
  const [isSyncingInventory, setIsSyncingInventory] = useState<boolean>(false);
  const [lastInventorySyncRecord, setLastInventorySyncRecord] = useState<{
    signature: string;
    costingRef: string;
    godowns: string[];
    totalUnits: number;
    itemCount: number;
  } | null>(null);

  // Saved Costing History (loaded from PostgreSQL /api/features/costing so previously saved sheets like COST-285166 can also sync to Inventory)
  const [savedCostingRecords, setSavedCostingRecords] = useState<any[]>([]);
  const [loadingCostingHistory, setLoadingCostingHistory] = useState<boolean>(false);
  const [historyGodownByRecId, setHistoryGodownByRecId] = useState<Record<string, string>>({});
  const [syncingHistoryRecId, setSyncingHistoryRecId] = useState<string | null>(null);

  // Account Transfer options & posting guard
  const [transferInvoiceToSupplier, setTransferInvoiceToSupplier] = useDraftState<boolean>(`${__draftScope}.transferInvoiceToSupplier`, true);
  const [transferExpensesToPayable, setTransferExpensesToPayable] = useDraftState<boolean>(`${__draftScope}.transferExpensesToPayable`, true);
  const [includeFreightInSupplierUsd, setIncludeFreightInSupplierUsd] = useDraftState<boolean>(`${__draftScope}.includeFreightInSupplierUsd`, false);
  const [pdfRawSupplierName, setPdfRawSupplierName] = useState<string>("");
  const [isTransferringAccounts, setIsTransferringAccounts] = useState<boolean>(false);
  const [lastTransferredRecord, setLastTransferredRecord] = useState<{
    signature: string;
    costingRef: string;
    voucherNos: string[];
    supplierAccount: string;
    supplierUsd: number;
    expensesMvr: number;
  } | null>(null);

  // Load branch godowns & saved costing history
  useEffect(() => {
    let cancelled = false;
    const compId =
      activeCompanyId ||
      (typeof localStorage !== "undefined" ? localStorage.getItem("active_company_id") : null) ||
      "city_sales";
    if (typeof fetch !== "function" || compId === "all") {
      setServerGodowns([]);
      setSavedCostingRecords([]);
      return;
    }

    const loadGodownsAndHistory = async () => {
      setLoadingCostingHistory(true);
      try {
        const [gRes, cRes] = await Promise.all([
          fetch("/api/master/godowns", { headers: { "X-Company-Id": compId }, cache: "no-store" }).catch(() => null),
          fetch("/api/features/costing", { headers: { "X-Company-Id": compId }, cache: "no-store" }).catch(() => null),
        ]);
        if (!cancelled && gRes && gRes.ok) {
          const rows = await gRes.json().catch(() => []);
          if (Array.isArray(rows)) setServerGodowns(rows);
        }
        if (!cancelled && cRes && cRes.ok) {
          const rows = await cRes.json().catch(() => []);
          if (Array.isArray(rows)) setSavedCostingRecords(rows);
        }
      } finally {
        if (!cancelled) setLoadingCostingHistory(false);
      }
    };
    void loadGodownsAndHistory();
    return () => {
      cancelled = true;
    };
  }, [activeCompanyId]);

  const availableGodownOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ code: string; label: string }> = [];
    const compForLabel = activeCompanyId && activeCompanyId !== "all" ? activeCompanyId : undefined;
    const addCode = (rawCode?: string | null, rawName?: string | null) => {
      const code = String(rawCode || "").replace(/^Godown\s+/i, "").trim().toUpperCase();
      if (!code || code === "ALL" || seen.has(code)) return;
      seen.add(code);
      const displayName =
        String(rawName || "").trim() || getGodownDisplayName(compForLabel, code) || `Godown ${code}`;
      const label = displayName.toUpperCase().includes(code)
        ? displayName
        : `${code} — ${displayName}`;
      list.push({ code, label });
    };
    for (const g of serverGodowns || []) addCode(g?.code, g?.name);
    for (const code of getCompanyGodowns(compForLabel) || []) addCode(code);
    for (const code of getPreconfiguredCompanyGodowns(compForLabel) || []) addCode(code);
    return list;
  }, [serverGodowns, activeCompanyId]);

  // Keep receivingGodown defaulted to a valid godown of the active company
  useEffect(() => {
    if (availableGodownOptions.length === 0) return;
    const cur = String(receivingGodown || "").trim().toUpperCase();
    if (!cur || !availableGodownOptions.some((g) => g.code === cur)) {
      setReceivingGodown(availableGodownOptions[0].code);
    } else if (cur !== receivingGodown) {
      setReceivingGodown(cur);
    }
  }, [availableGodownOptions, receivingGodown, setReceivingGodown]);

  // Inward Landed Fee Rows
  const [feeRows, setFeeRows] = useDraftState<InwardFeeItem[]>(`${__draftScope}.feeRows`, []);

  // Keep selectedFeeName aligned strictly to existing Shipment Expenses ledgers (purge stale hardcoded values)
  useEffect(() => {
    if (shipmentExpenseLedgers.length === 0) {
      if (selectedFeeName !== "") setSelectedFeeName("");
      return;
    }
    const stillValid = shipmentExpenseLedgers.some(
      (l) => l.name.toLowerCase() === String(selectedFeeName || "").trim().toLowerCase()
    );
    if (!stillValid) {
      setSelectedFeeName(shipmentExpenseLedgers[0].name);
    }
  }, [shipmentExpenseLedgers, selectedFeeName, setSelectedFeeName]);

  // Keep selectedPayableAccount aligned to valid created Payable Accounts without forcing a wrong default (e.g. GST PAYABLE)
  // and without snapping back when the user clears the selector to pick another account.
  useEffect(() => {
    const currentVal = String(selectedPayableAccount || "").trim();
    if (!currentVal) return;
    if (costingPayableOptions.length === 0) {
      if (!masterLedgersLoading) setSelectedPayableAccount("");
      return;
    }
    const matched = costingPayableOptions.find(
      (opt) => opt.ledgerName.toLowerCase() === currentVal.toLowerCase()
    );
    if (!matched) {
      setSelectedPayableAccount("");
    } else if (matched.ledgerName !== currentVal) {
      setSelectedPayableAccount(matched.ledgerName);
    }
  }, [costingPayableOptions, masterLedgersLoading, selectedPayableAccount, setSelectedPayableAccount]);

  // Default parent group for inline Quick-Create Payable Ledger (SHIPMENT PAYABLE -> PAYABLE)
  useEffect(() => {
    const preferred = payableGroupCandidates[0] || "SHIPMENT PAYABLE";
    if (
      !newPayableLedgerGroup ||
      (payableGroupCandidates.length > 0 &&
        !payableGroupCandidates.some((g) => g.toLowerCase() === newPayableLedgerGroup.toLowerCase()))
    ) {
      setNewPayableLedgerGroup(preferred);
    }
  }, [payableGroupCandidates, newPayableLedgerGroup]);

  // Normalize any existing supplierName text (e.g. from legacy draft) to its exact created Supplier Account ledger name
  useEffect(() => {
    const raw = String(supplierName || "").trim();
    if (!raw || supplierAccountOptions.length === 0) return;
    const exactLedger = supplierAccountOptions.find(
      (o) => o.ledgerName.toLowerCase() === raw.toLowerCase()
    );
    if (exactLedger) {
      if (exactLedger.ledgerName !== raw) setSupplierName(exactLedger.ledgerName);
      return;
    }
    const byParty = supplierAccountOptions.find(
      (o) => o.supplierName.toLowerCase() === raw.toLowerCase()
    );
    if (byParty) {
      setSupplierName(byParty.ledgerName);
    }
  }, [supplierName, supplierAccountOptions, setSupplierName]);

  // Attached PDF & AI Document Inspection State
  const [isAiParsing, setIsAiParsing] = useState<boolean>(false);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string>("");
  const [pdfFileName, setPdfFileName] = useState<string>("");
  const [pdfFileType, setPdfFileType] = useState<string>("");
  const [extractedRawText, setExtractedRawText] = useState<string>("");
  const [isPdfViewerOpen, setIsPdfViewerOpen] = useState<boolean>(false);

  // Products Table State (Supports full Manual Entry & AI extraction mapped to created products)
  const [parsedItems, setParsedItems] = useState<CostingLineItem[]>([]);

  const usdToMvrRate = exchangeRates.USD || 15.42;

  // Consolidated Inward Costing Calculations (Base Foreign + Freight USD + Local MVR Overheads)
  const inwardSummary = useMemo(
    () =>
      computeInwardCostingSummary({
        items: parsedItems,
        purchaseBillForeign: purchaseBillUsd,
        activeRate,
        freightChargesUsd,
        usdToMvrRate,
        feeRows,
      }),
    [parsedItems, purchaseBillUsd, activeRate, freightChargesUsd, usdToMvrRate, feeRows]
  );

  const itemsSubtotalUsd = inwardSummary.itemsSubtotalForeign;
  const basePurchaseMvr = inwardSummary.basePurchaseMvr;
  const freightChargesUsdNum = inwardSummary.freightChargesUsd;
  const freightChargesMvr = inwardSummary.freightChargesMvr;
  const totalFeesMvr = inwardSummary.totalFeesMvr;
  const totalAllocatedOverheadsMvr = inwardSummary.totalAllocatedOverheadsMvr;
  const grandLandedCostMvr = inwardSummary.grandLandedCostMvr;
  const landedOverheadPercent = inwardSummary.feesMarkupPercent;
  const totalLandedMarkupPercent = inwardSummary.totalLandedMarkupPercent;

  // Live preview of Account Transfers (Invoice Value -> Supplier in USD, Expenses -> Created Payable Account in MVR)
  const invoiceUsdTransferPreview = useMemo(
    () =>
      computeInvoiceValueInUsd({
        selectedCurrency,
        baseForeignValue: inwardSummary.baseForeignValue,
        basePurchaseMvr,
        usdToMvrRate,
        includeFreightUsd: includeFreightInSupplierUsd,
        freightChargesUsd: freightChargesUsdNum,
      }),
    [
      selectedCurrency,
      inwardSummary.baseForeignValue,
      basePurchaseMvr,
      usdToMvrRate,
      includeFreightInSupplierUsd,
      freightChargesUsdNum,
    ]
  );

  const accountTransferPreview = useMemo(
    () =>
      buildCostingAccountTransferVouchers({
        date: new Date().toISOString().split("T")[0],
        costingRef: "PREVIEW",
        billNotes,
        supplierAccount: supplierName,
        selectedCurrency,
        baseForeignValue: inwardSummary.baseForeignValue,
        basePurchaseMvr,
        usdToMvrRate,
        includeFreightUsd: includeFreightInSupplierUsd,
        freightChargesUsd: freightChargesUsdNum,
        transferInvoiceToSupplier,
        transferExpensesToPayable,
        feeRows,
        defaultPayableAccount: selectedPayableAccount,
        purchaseDebitAccount,
      }),
    [
      billNotes,
      supplierName,
      selectedCurrency,
      inwardSummary.baseForeignValue,
      basePurchaseMvr,
      usdToMvrRate,
      includeFreightInSupplierUsd,
      freightChargesUsdNum,
      transferInvoiceToSupplier,
      transferExpensesToPayable,
      feeRows,
      selectedPayableAccount,
      purchaseDebitAccount,
    ]
  );

  const currentTransferSignature = useMemo(() => {
    const feeSig = feeRows
      .map((f) => `${f.name}:${Number(f.amountMvr || 0).toFixed(2)}:${f.payableAccount || selectedPayableAccount}`)
      .join("|");
    return [
      supplierName.trim().toLowerCase(),
      billNotes.trim().toLowerCase(),
      selectedCurrency,
      inwardSummary.baseForeignValue.toFixed(2),
      usdToMvrRate.toFixed(4),
      includeFreightInSupplierUsd ? freightChargesUsdNum.toFixed(2) : "0",
      transferInvoiceToSupplier ? "1" : "0",
      transferExpensesToPayable ? "1" : "0",
      feeSig,
    ].join("::");
  }, [
    supplierName,
    billNotes,
    selectedCurrency,
    inwardSummary.baseForeignValue,
    usdToMvrRate,
    includeFreightInSupplierUsd,
    freightChargesUsdNum,
    transferInvoiceToSupplier,
    transferExpensesToPayable,
    feeRows,
    selectedPayableAccount,
  ]);

  const isCurrentTransferPosted =
    Boolean(lastTransferredRecord) && lastTransferredRecord?.signature === currentTransferSignature;

  const currentInventorySyncSignature = useMemo(() => {
    const itemSig = parsedItems
      .map(
        (i) =>
          `${i.productId || i.name.trim().toLowerCase()}:${Number(i.quantity || 0)}:${(i.godown || receivingGodown || "").trim().toUpperCase()}:${Number(i.totalUsd || 0).toFixed(2)}`
      )
      .join("|");
    return [
      supplierName.trim().toLowerCase(),
      billNotes.trim().toLowerCase(),
      receivingGodown.trim().toUpperCase(),
      grandLandedCostMvr.toFixed(2),
      itemSig,
    ].join("::");
  }, [parsedItems, supplierName, billNotes, receivingGodown, grandLandedCostMvr]);

  const isCurrentInventorySynced =
    Boolean(lastInventorySyncRecord) && lastInventorySyncRecord?.signature === currentInventorySyncSignature;

  const totalCostingItemUnits = useMemo(
    () => parsedItems.reduce((acc, i) => acc + Math.max(0, Number(i?.quantity) || 0), 0),
    [parsedItems]
  );

  // Filter Purchase Bills
  const purchaseBills = useMemo(() => {
    return (entries || []).filter(e => e.type === "in");
  }, [entries]);

  const handleSelectBill = (billId: string) => {
    setSelectedBillId(billId);
    if (!billId) return;

    const bill = purchaseBills.find(b => b && b.id === billId || b.invoiceNo === billId);
    if (!bill) return;

    const totalValInr = bill.grandTotal || (bill.subTotal ? bill.subTotal * 1.12 : 0);
    const estimatedForeign = (totalValInr / (activeRate || 15.42)).toFixed(2);
    setPurchaseBillUsd(estimatedForeign);
    const matchedSupp = matchSupplierNameToAccount(bill.partner || "", supplierAccountOptions);
    if (matchedSupp) {
      setSupplierName(matchedSupp.ledgerName);
      setPdfRawSupplierName("");
    } else {
      setSupplierName(bill.partner || "");
    }
    setBillNotes(`Bill #${bill.invoiceNo || bill.id.slice(0, 6)}`);
    toast.success(`Loaded Purchase Bill #${bill.invoiceNo || bill.id.slice(0, 6)}!`);
  };

  // Collect all products created across the system
  const allCreatedProducts = useMemo(() => {
    const prodMap = new Map<string, Product>();

    // 1. From props
    (products || []).forEach(p => {
      if (p && p.name && p.name.trim()) {
        prodMap.set(p.name.trim().toLowerCase(), p);
      }
    });

    // 2. From custom_products_v2
    try {
      const raw = localStorage.getItem("custom_products_v2");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((p: any) => {
            if (p && p.name && p.name.trim() && !prodMap.has(p.name.trim().toLowerCase())) {
              prodMap.set(p.name.trim().toLowerCase(), p);
            }
          });
        }
      }
    } catch (e) {}

    // 3. From company products
    const companyKeys = ["fb_evening", "fb_fihara", "annlee", "city_sales", "all"];
    companyKeys.forEach(cId => {
      try {
        const raw = localStorage.getItem(`company_${cId}_products`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            parsed.forEach((p: any) => {
              if (p && p.name && p.name.trim() && !prodMap.has(p.name.trim().toLowerCase())) {
                prodMap.set(p.name.trim().toLowerCase(), p);
              }
            });
          }
        }
      } catch (e) {}
    });

    // 4. From global fallbacks
    ["trading_app_products", "master_catalog_products"].forEach(key => {
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            parsed.forEach((p: any) => {
              if (p && p.name && p.name.trim() && !prodMap.has(p.name.trim().toLowerCase())) {
                prodMap.set(p.name.trim().toLowerCase(), p);
              }
            });
          }
        }
      } catch (e) {}
    });

    return Array.from(prodMap.values()).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  }, [products]);

  // Quick-Add Product from Catalog State (single portaled SearchableSelect — never dual dropdowns)
  const [quickAddProductId, setQuickAddProductId] = useState<string>("");
  const [quickAddQty, setQuickAddQty] = useState<number>(1);
  const [quickAddRateForeign, setQuickAddRateForeign] = useState<string>("");

  const createdProductOptions = useMemo<SelectOptionItem[]>(() => {
    const currSym = selectedCurrency === "EUR" ? "€" : selectedCurrency === "INR" ? "₹" : "$";
    return allCreatedProducts.map((p) => {
      const costMvr = Number(p.buyPrice) || Number((p as any).standardPurchaseCost) || 0;
      const costForeign = costMvr > 0 && activeRate > 0 ? fmtAmount(costMvr / activeRate) : "0.00";
      return {
        value: p.id,
        label: p.name,
        group: `${currSym}${costForeign} · MVR ${fmtAmount(costMvr)}`,
        keywords: `${p.category || ""} ${p.unit || ""} ${p.packingType || ""}`.trim(),
      };
    });
  }, [allCreatedProducts, activeRate, selectedCurrency]);

  const handleSelectQuickAddProductId = (prodId: string) => {
    setQuickAddProductId(prodId);
    const prod = allCreatedProducts.find((p) => p.id === prodId);
    if (!prod) return;
    // Auto-calculate unit rate in foreign currency if buy price is available
    const costMvr = Number(prod.buyPrice) || Number((prod as any).standardPurchaseCost) || 0;
    if (costMvr > 0 && activeRate > 0) {
      setQuickAddRateForeign((costMvr / activeRate).toFixed(2));
    }
  };

  const handleQuickAddProduct = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const selectedProd = allCreatedProducts.find((p) => p.id === quickAddProductId);
    if (!selectedProd) {
      toast.error("Please select a created product from the catalog.");
      return;
    }

    const qty = quickAddQty > 0 ? quickAddQty : 1;
    const rate =
      parseFloat(quickAddRateForeign) ||
      ((Number(selectedProd.buyPrice) || Number((selectedProd as any).standardPurchaseCost) || 0) /
        (activeRate || 15.42));
    const roundedRate = parseFloat(rate.toFixed(2));
    const total = parseFloat((qty * roundedRate).toFixed(2));

    const newId = `item-manual-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    setParsedItems((prev) => [
      ...prev,
      {
        id: newId,
        productId: selectedProd.id,
        name: selectedProd.name,
        quantity: qty,
        unitPriceUsd: roundedRate,
        totalUsd: total,
        godown: receivingGodown || availableGodownOptions[0]?.code || "",
      },
    ]);
    toast.success(`Added "${selectedProd.name}" to Costing table!`);

    // Reset quick add inputs
    setQuickAddProductId("");
    setQuickAddQty(1);
    setQuickAddRateForeign("");
  };

  const handleSelectProductForRow = (rowId: string, prodId: string) => {
    const prod = allCreatedProducts.find((p) => p.id === prodId);
    if (!prod) {
      setParsedItems((prev) =>
        prev.map((item) =>
          item.id === rowId ? { ...item, productId: undefined, name: "" } : item
        )
      );
      return;
    }
    const costMvr = Number(prod.buyPrice) || Number((prod as any).standardPurchaseCost) || 0;
    const convertedRateForeign =
      costMvr > 0 && activeRate > 0 ? parseFloat((costMvr / activeRate).toFixed(2)) : 0;

    setParsedItems((prev) =>
      prev.map((item) => {
        if (item.id !== rowId) return item;
        const qty = item.quantity > 0 ? item.quantity : 1;
        const newPrice = item.unitPriceUsd > 0 ? item.unitPriceUsd : convertedRateForeign;
        return {
          ...item,
          productId: prod.id,
          name: prod.name,
          unitPriceUsd: newPrice,
          totalUsd: parseFloat((qty * newPrice).toFixed(2)),
        };
      })
    );
    toast.success(`Selected "${prod.name}" from catalog!`);
  };

  // Manual Product Row Handlers
  const handleAddManualItem = () => {
    const newId = `item-manual-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    setParsedItems((prev) => [
      ...prev,
      {
        id: newId,
        productId: undefined,
        name: "",
        quantity: 1,
        unitPriceUsd: 0,
        totalUsd: 0,
        godown: receivingGodown || availableGodownOptions[0]?.code || "",
      },
    ]);
    toast.success("Added new product item row to Costing table!");
  };

  const handleUpdateParsedItem = (id: string, field: string, value: any) => {
    setParsedItems(prev => prev.map(item => {
      if (item.id !== id) return item;
      const updated = { ...item, [field]: value };
      if (field === "quantity" || field === "unitPriceUsd") {
        const q = field === "quantity" ? parseFloat(value) || 0 : item.quantity;
        const p = field === "unitPriceUsd" ? parseFloat(value) || 0 : item.unitPriceUsd;
        updated.totalUsd = parseFloat((q * p).toFixed(2));
      } else if (field === "totalUsd") {
        const t = parseFloat(value) || 0;
        updated.totalUsd = t;
        if (item.quantity > 0) {
          updated.unitPriceUsd = parseFloat((t / item.quantity).toFixed(4));
        }
      }
      return updated;
    }));
  };

  const handleRemoveParsedItem = (id: string) => {
    setParsedItems(prev => prev.filter(i => i && i.id !== id));
    toast.info("Removed product item row.");
  };

  const handleClearAllParsedItems = () => {
    setParsedItems([]);
    toast.info("Cleared all product item rows.");
  };

  // Quick-create a new Payable Ledger in Master Data directly from Costing & Margins
  const handleQuickCreatePayableLedger = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanName = newPayableLedgerName.trim();
    if (!cleanName) {
      toast.error("Please enter a Payable Account ledger name.");
      return;
    }
    const activeComp =
      activeCompanyId ||
      (typeof localStorage !== "undefined" ? localStorage.getItem("active_company_id") : null) ||
      "city_sales";
    if (activeComp === "all") {
      toast.error("Read-Only Mode: Switch to a specific company branch before creating a Payable Account.");
      return;
    }
    const targetGroup = (newPayableLedgerGroup || payableGroupCandidates[0] || "SHIPMENT PAYABLE").trim();
    const headers = { "Content-Type": "application/json", "X-Company-Id": activeComp };

    setIsSavingPayableLedger(true);
    try {
      const groupExists = masterGroups.some(
        (g) => g.name.trim().toLowerCase() === targetGroup.toLowerCase()
      );
      if (!groupExists) {
        const hasPayableParent = masterGroups.some(
          (g) => g.name.trim().toLowerCase() === "payable"
        );
        const groupRes = await fetch("/api/master/groups", {
          method: "POST",
          headers,
          body: JSON.stringify({
            id: `g_${Date.now()}`,
            name: targetGroup,
            type: targetGroup.toLowerCase() === "shipment payable" && hasPayableParent ? "PAYABLE" : "Liability",
            description: "Payable accounts for shipment & operational expenses",
          }),
        });
        if (!groupRes.ok) {
          const err = await groupRes.json().catch(() => ({}));
          throw new Error(err?.error || `Failed to create group ${targetGroup}`);
        }
      }

      const ledgerRes = await fetch("/api/master/ledgers", {
        method: "POST",
        headers,
        body: JSON.stringify({
          id: `l_${Date.now()}`,
          code: "",
          name: cleanName,
          group: targetGroup,
          openingBalance: 0,
          description: "Created from Costing & Margins",
        }),
      });
      if (!ledgerRes.ok) {
        const err = await ledgerRes.json().catch(() => ({}));
        throw new Error(err?.error || "Failed to save payable ledger");
      }
      const saved = await ledgerRes.json();
      const savedName = String(saved?.name || cleanName).trim();

      notifyMasterLedgersUpdated(activeComp);
      setSelectedPayableAccount(savedName);
      setInputFeePayableAccount(savedName);
      setNewPayableLedgerName("");
      setIsQuickCreatePayableOpen(false);
      toast.success(`Created Payable Account "${savedName}" under ${targetGroup} and selected it!`);
    } catch (err: any) {
      toast.error(`Could not create Payable Account: ${err?.message || "Unknown error"}`);
    } finally {
      setIsSavingPayableLedger(false);
    }
  };

  // Landed Fee Row Handlers (strictly from created ledgers under "Shipment Expenses" group)
  const handleAddFeeToLedger = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const matchedLedger = shipmentExpenseLedgers.find(
      (l) => l.name.toLowerCase() === String(selectedFeeName || "").trim().toLowerCase()
    );
    if (!matchedLedger) {
      toast.error('Please select a ledger created under the "Shipment Expenses" group first.');
      return;
    }
    const amt = parseFloat(inputFeeAmountMvr);
    if (isNaN(amt) || amt <= 0) {
      toast.error("Please enter a valid expense amount in MVR.");
      return;
    }

    const newId = `fee-${Date.now()}`;
    const chosenPayable = String(inputFeePayableAccount || selectedPayableAccount || "").trim();
    setFeeRows((prev) => [
      ...prev,
      { id: newId, name: matchedLedger.name, amountMvr: amt, payableAccount: chosenPayable },
    ]);
    toast.success(`Added "${matchedLedger.name}" (MVR ${amt.toLocaleString("en-US")}) to Costing Ledger!`);
    setInputFeeAmountMvr("");
    setInputFeePayableAccount("");
  };

  const handleUpdateFeeRow = (id: string, field: "name" | "amountMvr" | "payableAccount", value: any) => {
    setFeeRows(prev => prev.map(f => f.id === id ? { ...f, [field]: field === "amountMvr" ? parseFloat(value) || 0 : value } : f));
  };

  const handleRemoveFeeRow = (id: string) => {
    setFeeRows(prev => prev.filter(f => f && f.id !== id));
    toast.info("Removed fee entry.");
  };

  // Outward Costing State & Calculation
  const [outwardPricingMode, setOutwardPricingMode] = useState<"margin" | "markup">("margin");
  const [outwardBaseMvr, setOutwardBaseMvr] = useState<string>("120.00");
  const [outwardTargetMargin, setOutwardTargetMargin] = useState<string>("25");
  const [outwardFreightMvr, setOutwardFreightMvr] = useState<string>("15.00");
  const [outwardPackMvr, setOutwardPackMvr] = useState<string>("5.00");

  const outwardTotalCostMvr = useMemo(() => {
    const base = parseFloat(outwardBaseMvr) || 0;
    const freight = parseFloat(outwardFreightMvr) || 0;
    const pack = parseFloat(outwardPackMvr) || 0;
    return base + freight + pack;
  }, [outwardBaseMvr, outwardFreightMvr, outwardPackMvr]);

  const outwardSellingPriceMvr = useMemo(() => {
    const val = parseFloat(outwardTargetMargin) || 0;
    if (outwardPricingMode === "margin") {
      if (val >= 100) return outwardTotalCostMvr;
      return outwardTotalCostMvr / (1 - val / 100);
    } else {
      return outwardTotalCostMvr * (1 + val / 100);
    }
  }, [outwardTotalCostMvr, outwardTargetMargin, outwardPricingMode]);

  const outwardSellingPriceUsd = useMemo(() => {
    return outwardSellingPriceMvr / (activeRate || 15.42);
  }, [outwardSellingPriceMvr, activeRate]);

  const outwardProfitMvr = useMemo(() => {
    return outwardSellingPriceMvr - outwardTotalCostMvr;
  }, [outwardSellingPriceMvr, outwardTotalCostMvr]);

  // Export Landed Cost Sheet PDF
  const handleExportCostSheetPdf = async () => {
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF();

      const activeCompObj = PRECONFIGURED_COMPANIES.find(c => c && c.id === (localStorage.getItem("active_company_id") || "fb_evening")) || PRECONFIGURED_COMPANIES[0];
      const compRgb = activeCompObj?.rgb || [16, 185, 129];
      doc.setFillColor(compRgb[0], compRgb[1], compRgb[2]);
      doc.rect(0, 0, 210, 24, "F");

      doc.setTextColor(255, 255, 255);
      doc.setFont("serif", "bold");
      doc.setFontSize(16);
      const activeCompName = PRECONFIGURED_COMPANIES.find(c => c && c.id === (localStorage.getItem("active_company_id") || "fb_evening"))?.name || "F&B Evening Store Pvt Ltd";
      doc.text(`${activeCompName.toUpperCase()} - INWARD LANDED COST SHEET`, 14, 15);

      doc.setTextColor(30, 41, 59);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(`Supplier Account (USD): ${supplierName || "N/A"}`, 14, 34);
      doc.text(`Bill Ref / Note: ${billNotes || "Manual Entry"}`, 14, 40);
      doc.text(`Exchange Rate: 1 ${selectedCurrency} = ${activeRate} MVR`, 130, 34);
      doc.text(`Date: ${formatDDMMYYYY(new Date())}`, 130, 40);

      let y = 52;
      doc.setFillColor(241, 245, 249);
      doc.rect(14, y, 182, 8, "F");
      doc.setFont("helvetica", "bold");
      doc.text("COST COMPONENT", 18, y + 5.5);
      doc.text(`AMOUNT (USD)`, 110, y + 5.5);
      doc.text("AMOUNT (MVR)", 190, y + 5.5, { align: "right" });

      y += 8;
      doc.setFont("helvetica", "normal");
      doc.text("Base Purchase Invoice (To Supplier A/C)", 18, y + 5);
      doc.text(`$${fmtAmount(invoiceUsdTransferPreview.invoiceUsd)} USD`, 110, y + 5);
      doc.text(`MVR ${fmtAmount(basePurchaseMvr)}`, 190, y + 5, { align: "right" });

      y += 7;
      doc.setFillColor(248, 250, 252);
      doc.rect(14, y, 182, 7, "F");
      doc.text("Freight Charges (USD)", 18, y + 5);
      doc.text(`$${fmtAmount(freightChargesUsdNum)} USD`, 110, y + 5);
      doc.text(`MVR ${fmtAmount(freightChargesMvr)}`, 190, y + 5, { align: "right" });

      y += 12;
      doc.setFont("helvetica", "bold");
      doc.text("SHIPMENT EXPENSES -> PAYABLE ACCOUNT (MVR)", 14, y);
      y += 4;

      feeRows.forEach((f, idx) => {
        y += 6;
        if (idx % 2 === 0) {
          doc.setFillColor(248, 250, 252);
          doc.rect(14, y - 1, 182, 6, "F");
        }
        doc.setFont("helvetica", "normal");
        const payableTarget = f.payableAccount || selectedPayableAccount;
        doc.text(payableTarget ? `${f.name} -> ${payableTarget}` : f.name, 18, y + 3.5);
        doc.text(`MVR ${(Number(f.amountMvr) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 190, y + 3.5, { align: "right" });
      });

      y += 12;
      doc.setFillColor(16, 185, 129);
      doc.rect(14, y, 182, 10, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text("GRAND TOTAL LANDED INWARD COST:", 18, y + 6.5);
      doc.text(`MVR ${grandLandedCostMvr.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 190, y + 6.5, { align: "right" });

      doc.save(`inward_landed_cost_${Date.now()}.pdf`);
      toast.success("Inward Landed Cost Sheet PDF generated!");
    } catch (e: any) {
      toast.error(`PDF Generation failed: ${e.message}`);
    }
  };

  // AI Invoice PDF / Image Document Parser & Viewer Upload Handler
  const handleUploadInvoicePdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const objectUrl = URL.createObjectURL(file);
    setPdfPreviewUrl(objectUrl);
    setPdfFileName(file.name);
    setPdfFileType(file.type);

    setIsAiParsing(true);
    toast.info(`AI Viewing & Parsing "${file.name}"... Detecting Currency & Extracting Items...`);

    try {
      let extractedText = "";

      if (file.type === "application/pdf") {
        try {
          const pdfjsLib = await import("pdfjs-dist");
          setupPdfWorker(pdfjsLib);
          const arrayBuffer = await file.arrayBuffer();
          const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
          const pdfDoc = await loadingTask.promise;
          
          for (let i = 1; i <= pdfDoc.numPages; i++) {
            const page = await pdfDoc.getPage(i);
            const textContent = await page.getTextContent();
            const pageText = textContent.items.map((item: any) => item.str).join(" ");
            extractedText += pageText + "\n";
          }
        } catch (pdfErr: any) {
          console.warn("PDF.js extraction fallback:", pdfErr);
          try {
            const rawText = await file.text();
            extractedText = rawText.replace(/[^\x20-\x7E\n]/g, " ");
          } catch {
            extractedText = file.name;
          }
        }
      } else if (file.type.startsWith("image/")) {
        try {
          const { createWorker } = await import("tesseract.js");
          const worker = await createWorker("eng");
          const ret = await worker.recognize(file);
          extractedText = ret.data.text;
          await worker.terminate();
        } catch (imgErr) {
          console.warn("OCR worker fallback:", imgErr);
        }
      }

      setExtractedRawText(extractedText);

      let detectedCurrency: "USD" | "EUR" | "INR" | "MVR" = "USD";
      if (extractedText.includes("€") || /EUR|EURO|EUROS/i.test(extractedText)) {
        detectedCurrency = "EUR";
      } else if (extractedText.includes("₹") || /INR|RUPEES/i.test(extractedText)) {
        detectedCurrency = "INR";
      } else if (extractedText.includes("Rf") || /MVR|RUFIYAA/i.test(extractedText)) {
        detectedCurrency = "MVR";
      } else {
        detectedCurrency = "USD";
      }

      setSelectedCurrency(detectedCurrency);

      try {
        const res = await fetch("/api/ai/parse-invoice", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: extractedText, fileName: file.name })
        });

        if (res.ok) {
          const aiResult = await res.json();
          if (aiResult.supplierName) {
            const matchedSupp = matchSupplierNameToAccount(aiResult.supplierName, supplierAccountOptions);
            if (matchedSupp) {
              setSupplierName(matchedSupp.ledgerName);
              setPdfRawSupplierName("");
            } else {
              setPdfRawSupplierName(String(aiResult.supplierName).trim());
            }
          }
          if (aiResult.billNotes) setBillNotes(aiResult.billNotes);
          if (aiResult.purchaseBillUsd) setPurchaseBillUsd(String(aiResult.purchaseBillUsd));
          if (aiResult.items && Array.isArray(aiResult.items) && aiResult.items.length > 0) {
            const cleaned = aiResult.items.filter(
              (i: any) => i.name && i.name.trim().length >= 3 && !/^[0-9\s]+$/.test(i.name)
            );
            const rawList = cleaned.length > 0 ? cleaned : aiResult.items;
            let matchedCount = 0;
            const mappedItems: CostingLineItem[] = rawList.map((rawItem: any, idx: number) => {
              const pdfName = String(rawItem.name || "").trim();
              const { matchedProduct } = matchPdfItemToCreatedProduct(pdfName, allCreatedProducts);
              if (matchedProduct) matchedCount++;
              const qty = Number(rawItem.quantity) || 1;
              const unitPrice = Number(rawItem.unitPriceUsd) || 0;
              const total = Number(rawItem.totalUsd) || parseFloat((qty * unitPrice).toFixed(2));
              return {
                id: rawItem.id || `item-pdf-${Date.now()}-${idx}`,
                productId: matchedProduct?.id,
                name: matchedProduct ? matchedProduct.name : "",
                pdfSourceName: pdfName,
                quantity: qty,
                unitPriceUsd: unitPrice,
                totalUsd: total,
              };
            });
            setParsedItems(mappedItems);
            const unmatchedCount = mappedItems.length - matchedCount;
            toast.success(
              unmatchedCount > 0
                ? `Parsed "${file.name}" (${detectedCurrency}): matched ${matchedCount}/${mappedItems.length} item(s) to created products. Select created products for the ${unmatchedCount} remaining row(s).`
                : `Parsed "${file.name}" (${detectedCurrency}): matched all ${matchedItems.length} item(s) to your created Inventory products!`,
              { duration: 6000 }
            );
            return;
          }
        }
      } catch (backendErr) {
        console.warn("AI backend endpoint call fallback:", backendErr);
      }

      toast.error(
        `Could not extract line items from "${file.name}". Please add created products using the selector below or verify the attached PDF.`
      );
    } catch (err: any) {
      toast.error(`Invoice parsed: ${err.message}`);
    } finally {
      setIsAiParsing(false);
    }
  };

  const refreshSavedCostingRecords = async (compId: string) => {
    if (typeof fetch !== "function" || !compId || compId === "all") return;
    try {
      const res = await fetch("/api/features/costing", {
        headers: { "X-Company-Id": compId },
        cache: "no-store",
      });
      if (res.ok) {
        const rows = await res.json().catch(() => []);
        if (Array.isArray(rows)) setSavedCostingRecords(rows);
      }
    } catch {
      // Ignore refresh error
    }
  };

  const syncInwardCostingToMasterCatalog = async (options?: {
    costingRef?: string;
    includeInventoryStock?: boolean;
  }): Promise<{ synced: boolean; costingRef: string; addedUnits: number; godowns: string[] }> => {
    const unmappedRows = parsedItems.filter((i) => !i.name || !i.name.trim());
    if (unmappedRows.length > 0) {
      toast.error(
        `Please select a created product for all ${unmappedRows.length} unmapped row(s) before saving.`
      );
      return { synced: false, costingRef: "", addedUnits: 0, godowns: [] };
    }
    const validItems = parsedItems.filter((i) => i && i.name && i.name.trim().length > 0);
    if (validItems.length === 0) {
      toast.error("No product items available in Costing Bill.");
      return { synced: false, costingRef: "", addedUnits: 0, godowns: [] };
    }

    const activeCompanyForDb =
      activeCompanyId ||
      (typeof localStorage !== "undefined" ? localStorage.getItem("active_company_id") : null) ||
      "city_sales";
    if (activeCompanyForDb === "all") {
      toast.error("Read-Only Mode: Switch to a specific company branch before syncing costing items to Inventory.");
      return { synced: false, costingRef: "", addedUnits: 0, godowns: [] };
    }

    const shouldAddStock = options?.includeInventoryStock ?? syncItemsToInventory;
    const defaultGodown = String(receivingGodown || availableGodownOptions[0]?.code || "").trim();
    if (shouldAddStock && !defaultGodown && validItems.some((i) => !String(i.godown || "").trim())) {
      toast.error("Please select a Receiving Godown so costing items can be added to Inventory stock.");
      return { synced: false, costingRef: "", addedUnits: 0, godowns: [] };
    }

    const costingRef = (options?.costingRef || `COST-${Date.now().toString().slice(-6)}`).trim();
    const todayIso = new Date().toISOString().split("T")[0];

    const isItemMatch = (prodName: string, prodId: string, item: CostingLineItem) => {
      if (item.productId && prodId && prodId === item.productId) return true;
      if (!prodName || !item || !item.name) return false;
      return (
        prodName.toLowerCase().trim() === item.name.toLowerCase().trim() ||
        getBaseProductName(prodName).toLowerCase() === getBaseProductName(item.name).toLowerCase() ||
        (item.id && prodId === item.id)
      );
    };

    const itemCosts = allocateInwardCostToItems({
      items: validItems,
      activeRate,
      basePurchaseMvr,
      totalAllocatedOverheadsMvr,
    }).map(({ item, unitLandedCostMvr }) => ({
      item,
      roundedUnitCost: parseFloat(unitLandedCostMvr.toFixed(2)),
    }));

    const apiHeaders = { "Content-Type": "application/json", "X-Company-Id": activeCompanyForDb };
    let updatedCount = 0;
    let createdCount = 0;
    let addedUnits = 0;
    let syncedGodowns: string[] = [];

    setIsSyncingInventory(true);
    try {
      const resolvedProductsSnapshot: Product[] = [...(products || [])];
      const resolvedItemsForStock: Array<{
        productId: string;
        name: string;
        quantity: number;
        landedUnitCostMvr: number;
        godown: string;
        expiryDate?: string;
        unit?: string;
      }> = [];

      // 1. Persist updated buyPrice / newly created master products to PostgreSQL FIRST
      for (const { item, roundedUnitCost } of itemCosts) {
        const existing = resolvedProductsSnapshot.find(
          (p) => p && p.name && isItemMatch(p.name, p.id, item)
        );
        const itemGodown = String(item.godown || defaultGodown || "").trim();

        if (existing) {
          const putRes = await fetch(`/api/products/${encodeURIComponent(existing.id)}`, {
            method: "PUT",
            headers: apiHeaders,
            body: JSON.stringify({
              ...existing,
              buyPrice: roundedUnitCost,
              standardPurchaseCost: roundedUnitCost,
            }),
          });
          if (!putRes.ok) {
            const err = await putRes.json().catch(() => ({}));
            throw new Error(err?.error || `Failed to update buy cost for ${existing.name}`);
          }
          updatedCount++;
          resolvedItemsForStock.push({
            productId: existing.id,
            name: existing.name,
            quantity: Number(item.quantity) || 0,
            landedUnitCostMvr: roundedUnitCost,
            godown: itemGodown,
            expiryDate: item.expiryDate,
            unit: existing.unit,
          });
        } else {
          const postRes = await fetch("/api/products", {
            method: "POST",
            headers: apiHeaders,
            body: JSON.stringify({
              name: item.name.trim(),
              category: "General",
              unit: "kg",
              buyPrice: roundedUnitCost,
              sellPrice: parseFloat((roundedUnitCost * 1.25).toFixed(2)),
              stock: 0,
              isPerishable: false,
              expiryDays: 365,
              godownStocks: {},
              standardPurchaseCost: roundedUnitCost,
            }),
          });
          if (!postRes.ok) {
            const err = await postRes.json().catch(() => ({}));
            throw new Error(err?.error || `Failed to create product ${item.name.trim()}`);
          }
          const createdProd: Product = await postRes.json();
          resolvedProductsSnapshot.push(createdProd);
          createdCount++;
          resolvedItemsForStock.push({
            productId: createdProd.id,
            name: createdProd.name,
            quantity: Number(item.quantity) || 0,
            landedUnitCostMvr: roundedUnitCost,
            godown: itemGodown,
            expiryDate: item.expiryDate,
            unit: createdProd.unit,
          });
        }
      }

      // 2. Add costing item quantities directly into Inventory / Godown Stock via atomic `costing_inward` entry
      let didAddToInventory = false;
      if (shouldAddStock && !isCurrentInventorySynced) {
        const invPlan = buildCostingInventoryEntryPayload({
          date: todayIso,
          costingRef,
          billNotes,
          supplierAccount: supplierName,
          defaultGodown,
          items: resolvedItemsForStock,
          products: resolvedProductsSnapshot,
        });

        if (invPlan.missingGodown) {
          throw new Error("Please select a Receiving Godown for all items before adding to Inventory.");
        }
        if (invPlan.entryPayload) {
          const entryRes = await fetch("/api/entries", {
            method: "POST",
            headers: apiHeaders,
            body: JSON.stringify(invPlan.entryPayload),
          });
          if (!entryRes.ok) {
            const err = await entryRes.json().catch(() => ({}));
            throw new Error(err?.error || "Failed to add costing items to Inventory stock");
          }
          didAddToInventory = true;
          addedUnits = invPlan.totalUnits;
          syncedGodowns = Array.from(
            new Set(invPlan.entryPayload.items.map((it) => it.godown).filter(Boolean))
          );
          setLastInventorySyncRecord({
            signature: currentInventorySyncSignature,
            costingRef,
            godowns: syncedGodowns,
            totalUnits: invPlan.totalUnits,
            itemCount: invPlan.entryPayload.items.length,
          });
        }
      }

      // 3. Save costing record to PostgreSQL
      await fetch("/api/features/costing", {
        method: "POST",
        headers: apiHeaders,
        body: JSON.stringify({
          referenceNo: costingRef,
          supplierName,
          currency: selectedCurrency,
          exchangeRate: activeRate,
          usdExchangeRate: usdToMvrRate,
          invoiceValueUsd: invoiceUsdTransferPreview.totalSupplierUsd,
          payableAccount: selectedPayableAccount,
          receivingGodown: defaultGodown,
          inventorySynced: didAddToInventory || isCurrentInventorySynced,
          totalFreight: freightChargesMvr,
          freightChargesUsd: freightChargesUsdNum,
          totalOtherCosts: totalFeesMvr,
          feeRows,
          notes: billNotes,
          items: resolvedItemsForStock.map((it) => ({
            productId: it.productId,
            name: it.name,
            quantity: it.quantity,
            godown: it.godown,
            landedUnitCost: it.landedUnitCostMvr,
          })),
        }),
      }).catch(() => {});

      await refreshSavedCostingRecords(activeCompanyForDb);
      if (onRefresh) onRefresh();

      const summaryParts: string[] = [];
      if (didAddToInventory && addedUnits > 0) {
        summaryParts.push(
          `Added ${resolvedItemsForStock.length} item(s) (${addedUnits.toLocaleString("en-US")} units) to Inventory (${syncedGodowns.map((g) => `Godown ${g}`).join(", ")})`
        );
      }
      if (createdCount > 0) {
        summaryParts.push(`Created ${createdCount} new catalog product(s)`);
      }
      if (updatedCount > 0) {
        summaryParts.push(`Updated landed buy cost on ${updatedCount} product(s)`);
      }
      toast.success(
        summaryParts.length > 0
          ? `Costing Synced (${costingRef}): ${summaryParts.join(" • ")}`
          : "Inward Costing Saved & Synced to Inventory!",
        { duration: 6500 }
      );
      return { synced: true, costingRef, addedUnits, godowns: syncedGodowns };
    } catch (err: any) {
      toast.error(`Costing Inventory sync failed: ${err?.message || "Unknown error"}`);
      return { synced: false, costingRef: "", addedUnits: 0, godowns: [] };
    } finally {
      setIsSyncingInventory(false);
    }
  };

  /**
   * Adds items from an already-saved Costing History record (e.g., COST-285166) into Inventory stock
   * for the user's chosen Godown.
   */
  const handleSyncSavedCostingToInventory = async (rec: any) => {
    const compId =
      activeCompanyId ||
      (typeof localStorage !== "undefined" ? localStorage.getItem("active_company_id") : null) ||
      "city_sales";
    if (compId === "all") {
      toast.error("Read-Only Mode: Switch to a specific company branch first.");
      return;
    }
    const recItems: any[] = Array.isArray(rec?.items) ? rec.items : [];
    if (recItems.length === 0) {
      toast.error("This costing record has no product items to add to Inventory.");
      return;
    }
    const targetGodown = String(
      historyGodownByRecId[rec.id] || rec.receivingGodown || receivingGodown || availableGodownOptions[0]?.code || ""
    ).trim();
    if (!targetGodown) {
      toast.error("Please choose a Godown before adding costing items to Inventory.");
      return;
    }

    const refNo = String(rec.referenceNo || rec.id || `COST-${Date.now().toString().slice(-6)}`).trim();
    const existingSync = findSyncedCostingInventoryEntry(refNo, entries);
    if (existingSync) {
      toast.info(`${refNo} is already added to Inventory (Godown ${existingSync.godown || targetGodown}).`);
      return;
    }

    const apiHeaders = { "Content-Type": "application/json", "X-Company-Id": compId };
    setSyncingHistoryRecId(rec.id);
    try {
      const prodSnapshot: Product[] = [...(products || [])];
      const normalizedItems: Array<{
        productId: string;
        name: string;
        quantity: number;
        landedUnitCostMvr: number;
        godown: string;
        unit?: string;
      }> = [];

      for (const rawIt of recItems) {
        const qty = Number(rawIt?.quantity) || 0;
        const name = String(rawIt?.name || "").trim();
        if (!name || qty <= 0) continue;
        const landedRate = Number(rawIt?.landedUnitCost ?? rawIt?.pricePerUnit ?? 0) || 0;

        let matched = prodSnapshot.find(
          (p) =>
            (rawIt?.productId && p.id === rawIt.productId) ||
            p.name.trim().toLowerCase() === name.toLowerCase()
        );
        if (!matched) {
          const createRes = await fetch("/api/products", {
            method: "POST",
            headers: apiHeaders,
            body: JSON.stringify({
              name,
              category: "General",
              unit: "kg",
              buyPrice: landedRate,
              sellPrice: parseFloat((landedRate * 1.25).toFixed(2)),
              stock: 0,
              isPerishable: false,
              expiryDays: 365,
              godownStocks: {},
              standardPurchaseCost: landedRate,
            }),
          });
          if (!createRes.ok) {
            const err = await createRes.json().catch(() => ({}));
            throw new Error(err?.error || `Failed to create missing product "${name}"`);
          }
          matched = await createRes.json();
          if (matched) prodSnapshot.push(matched);
        }

        if (matched) {
          normalizedItems.push({
            productId: matched.id,
            name: matched.name,
            quantity: qty,
            landedUnitCostMvr: landedRate,
            godown: String(rawIt?.godown || targetGodown).trim(),
            unit: matched.unit,
          });
        }
      }

      const dateIso =
        rec?.createdAt && /^\d{4}-\d{2}-\d{2}/.test(String(rec.createdAt))
          ? String(rec.createdAt).slice(0, 10)
          : new Date().toISOString().split("T")[0];

      const plan = buildCostingInventoryEntryPayload({
        date: dateIso,
        costingRef: refNo,
        billNotes: rec?.notes || "",
        supplierAccount: rec?.supplierName || "Inward Costing",
        defaultGodown: targetGodown,
        items: normalizedItems,
        products: prodSnapshot,
      });

      if (!plan.entryPayload) {
        throw new Error("Could not build inventory stock entry for this costing record.");
      }

      const res = await fetch("/api/entries", {
        method: "POST",
        headers: apiHeaders,
        body: JSON.stringify(plan.entryPayload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || "Failed to sync costing items into Inventory");
      }

      if (onRefresh) onRefresh();
      await refreshSavedCostingRecords(compId);
      toast.success(
        `Added ${plan.entryPayload.items.length} item(s) (${plan.totalUnits.toLocaleString("en-US")} units) from ${refNo} into Inventory (Godown ${targetGodown})!`,
        { duration: 6000 }
      );
    } catch (err: any) {
      toast.error(`Failed to add ${refNo} to Inventory: ${err?.message || "Unknown error"}`);
    } finally {
      setSyncingHistoryRecId(null);
    }
  };

  /**
   * Transfers Inward Costing accounting amounts to PostgreSQL Vouchers:
   * 1) Invoice Value -> Selected Supplier Account in USD (currency: "USD", usdAmount, exchangeRate)
   * 2) Shipment Expenses -> Selected Created Payable Account(s) in MVR (currency: "MVR")
   */
  const postCostingAccountTransfers = async (options?: {
    silentIfAlreadyPosted?: boolean;
    saveCostingRecordIfNoItems?: boolean;
    costingRef?: string;
  }) => {
    const activeComp = activeCompanyId || (typeof localStorage !== "undefined" ? localStorage.getItem("active_company_id") : null) || "city_sales";
    if (activeComp === "all") {
      toast.error("Read-Only Mode: Switch to a specific company branch before transferring costing entries to accounts.");
      return { posted: false, voucherNos: [] as string[] };
    }

    if (isCurrentTransferPosted) {
      if (!options?.silentIfAlreadyPosted) {
        toast.info(
          `Already transferred to accounts (${lastTransferredRecord?.voucherNos.join(", ")}). Modify amounts or accounts to post a new transfer.`
        );
      }
      return { posted: true, voucherNos: lastTransferredRecord?.voucherNos || [] };
    }

    const costingRef = (options?.costingRef || `COST-${Date.now().toString().slice(-6)}`).trim();
    const todayIso = new Date().toISOString().split("T")[0];
    const plan = buildCostingAccountTransferVouchers({
      date: todayIso,
      costingRef,
      billNotes,
      supplierAccount: supplierName,
      selectedCurrency,
      baseForeignValue: inwardSummary.baseForeignValue,
      basePurchaseMvr,
      usdToMvrRate,
      includeFreightUsd: includeFreightInSupplierUsd,
      freightChargesUsd: freightChargesUsdNum,
      transferInvoiceToSupplier,
      transferExpensesToPayable,
      feeRows,
      defaultPayableAccount: selectedPayableAccount,
      purchaseDebitAccount,
    });

    if (plan.missingSupplier) {
      toast.error("Please select a created Supplier Account to transfer the Invoice Value in USD.");
      return { posted: false, voucherNos: [] as string[] };
    }

    if (plan.missingPayableExpenses.length > 0) {
      toast.error(
        `Please select a created Payable Account (MVR) for shipment expense(s): ${plan.missingPayableExpenses.join(", ")}.`
      );
      return { posted: false, voucherNos: [] as string[] };
    }

    if (plan.vouchers.length === 0) {
      if (!options?.silentIfAlreadyPosted) {
        toast.error("Enter an Invoice Value (USD) and/or Shipment Expenses (MVR) to transfer to accounts.");
      }
      return { posted: false, voucherNos: [] as string[] };
    }

    const apiHeaders = { "Content-Type": "application/json", "X-Company-Id": activeComp };
    setIsTransferringAccounts(true);
    try {
      const createdVouchers: Voucher[] = [];
      for (const payload of plan.vouchers) {
        const res = await fetch("/api/vouchers", {
          method: "POST",
          headers: apiHeaders,
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `Failed to post voucher for ${payload.creditAccount}`);
        }
        const saved: Voucher = await res.json();
        createdVouchers.push(saved);
      }

      const voucherNos = createdVouchers.map((v) => v.voucherNo || v.id);

      if (options?.saveCostingRecordIfNoItems && parsedItems.length === 0) {
        await fetch("/api/features/costing", {
          method: "POST",
          headers: apiHeaders,
          body: JSON.stringify({
            referenceNo: costingRef,
            supplierName,
            currency: selectedCurrency,
            exchangeRate: activeRate,
            usdExchangeRate: usdToMvrRate,
            invoiceValueUsd: plan.supplierUsdTotal,
            payableAccount: selectedPayableAccount,
            totalFreight: freightChargesMvr,
            freightChargesUsd: freightChargesUsdNum,
            totalOtherCosts: totalFeesMvr,
            feeRows,
            transferredVoucherNos: voucherNos,
            notes: billNotes,
            items: [],
          }),
        }).catch(() => {});
      }

      setLastTransferredRecord({
        signature: currentTransferSignature,
        costingRef,
        voucherNos,
        supplierAccount: supplierName,
        supplierUsd: plan.supplierUsdTotal,
        expensesMvr: plan.expensesMvrTotal,
      });

      if (onVouchersCreated) onVouchersCreated(createdVouchers);
      if (onRefresh) onRefresh();

      const parts: string[] = [];
      if (plan.supplierUsdTotal > 0) {
        parts.push(`Supplier "${supplierName}" credited $${fmtAmount(plan.supplierUsdTotal)} USD (MVR ${fmtAmount(plan.supplierMvrTotal)})`);
      }
      if (plan.expensesMvrTotal > 0) {
        parts.push(`Payable Account credited MVR ${fmtAmount(plan.expensesMvrTotal)} (${plan.vouchers.filter((v) => v.source === "costing_expense_mvr").length} expense voucher(s))`);
      }
      toast.success(`Transferred to Accounts (${voucherNos.join(", ")}): ${parts.join(" • ")}`, { duration: 6500 });
      return { posted: true, voucherNos };
    } catch (err: any) {
      toast.error(`Account transfer failed: ${err?.message || "Unknown error"}`);
      return { posted: false, voucherNos: [] as string[] };
    } finally {
      setIsTransferringAccounts(false);
    }
  };

  const handleTransferToAccountsOnly = async () => {
    await postCostingAccountTransfers({ saveCostingRecordIfNoItems: true });
  };

  const handlePushToMasterCatalog = async () => {
    await syncInwardCostingToMasterCatalog();
  };

  const handleSaveCostingLedger = async () => {
    const hasItems = parsedItems.length > 0;
    const hasTransferToPost =
      !isCurrentTransferPosted &&
      ((transferInvoiceToSupplier && invoiceUsdTransferPreview.totalSupplierUsd > 0) ||
        (transferExpensesToPayable && feeRows.some((f) => Number(f.amountMvr) > 0)));

    if (hasItems) {
      const unmappedRows = parsedItems.filter((i) => !i.name || !i.name.trim());
      if (unmappedRows.length > 0) {
        toast.error(
          `Please select a created product for all ${unmappedRows.length} unmapped row(s) before saving.`
        );
        return;
      }
      if (
        syncItemsToInventory &&
        !String(receivingGodown || availableGodownOptions[0]?.code || "").trim() &&
        parsedItems.some((i) => !String(i.godown || "").trim())
      ) {
        toast.error("Please select a Receiving Godown so costing items can be added to Inventory.");
        return;
      }
    }

    const sharedCostingRef = `COST-${Date.now().toString().slice(-6)}`;

    if (hasTransferToPost) {
      const result = await postCostingAccountTransfers({
        silentIfAlreadyPosted: true,
        saveCostingRecordIfNoItems: !hasItems,
        costingRef: sharedCostingRef,
      });
      if (!result.posted) return;
    }

    if (hasItems) {
      await syncInwardCostingToMasterCatalog({ costingRef: sharedCostingRef });
    } else if (!hasTransferToPost) {
      toast.error("Add product items or enter Invoice Value / Shipment Expenses to save and transfer.");
    }
  };

  return (
    <div className="space-y-6 text-foreground font-sans">
      {/* Executive Workstation Header & Inward / Outward Segmented Switcher */}
      <div className="bg-card border border-border p-4 rounded-lg shadow-sm flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 bg-secondary/50">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Calculator className="text-primary" size={18} />
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {activeSubTab === "inward" ? "Inward Landed Costing (Import USD to MVR)" : "Outward Export Pricing & Margins"}
            </h2>
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            {activeSubTab === "inward"
              ? "Calculate landed import costs, ocean freight, customs tariffs, terminal fees & unit landed prices in MVR."
              : "Calculate export selling quotes, shipping markups, profit margins & FOB rates in foreign currency."}
          </p>
        </div>

        {/* Executive Segmented Control Switcher */}
        <div className="flex bg-secondary p-1 rounded-lg gap-1 border border-border shadow-inner shrink-0 w-full lg:w-auto">
          <button
            type="button"
            onClick={() => setPage("costing-inward")}
            className={`flex-1 lg:flex-none px-4 py-2 rounded-lg text-xs tabular-nums font-bold transition-all flex items-center justify-center gap-2 ${
              activeSubTab === "inward"
                ? "bg-primary text-white shadow-md font-black"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
            }`}
          >
            <ArrowDownToLine size={14} /> COSTING INWARD (IMPORT)
          </button>

          <button
            type="button"
            onClick={() => setPage("costing-outward")}
            className={`flex-1 lg:flex-none px-4 py-2 rounded-lg text-xs tabular-nums font-bold transition-all flex items-center justify-center gap-2 ${
              activeSubTab === "outward"
                ? "bg-blue-600 text-white shadow-md font-black"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
            }`}
          >
            <ArrowUpFromLine size={14} /> COSTING OUTWARD (EXPORT)
          </button>
        </div>
      </div>

      {/* Costing Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-card border border-border p-3.5 rounded-lg flex flex-col justify-between gap-1">
          <span className="text-xs font-medium text-muted-foreground">
            Exchange rate ({selectedCurrency} to MVR)
          </span>
          <div className="text-lg font-semibold text-foreground font-mono tabular-nums">
            1 {selectedCurrency} = {activeRate} MVR
          </div>
          <span className="text-[11px] text-primary font-medium">MMA official standard</span>
        </div>

        <div className="bg-card border border-border p-3.5 rounded-lg flex flex-col justify-between gap-1">
          <span className="text-xs font-medium text-muted-foreground">
            Base foreign invoice
          </span>
          <div className="text-lg font-semibold text-foreground font-mono tabular-nums">
            {selectedCurrency === "EUR" ? "€" : selectedCurrency === "INR" ? "₹" : "$"}{inwardSummary.baseForeignValue.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            Converted: MVR {basePurchaseMvr.toLocaleString("en-US", { maximumFractionDigits: 0 })}
          </span>
        </div>

        <div className="bg-card border border-blue-500/35 p-3.5 rounded-lg flex flex-col justify-between gap-1">
          <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
            <Truck size={13} className="text-blue-600 dark:text-blue-400 shrink-0" />
            Freight charges (USD)
          </span>
          <div className="text-lg font-semibold text-blue-600 dark:text-blue-400 font-mono tabular-nums">
            ${freightChargesUsdNum.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            Converted: MVR {freightChargesMvr.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>

        <div className="bg-card border border-border p-3.5 rounded-lg flex flex-col justify-between gap-1">
          <span className="text-xs font-medium text-muted-foreground">
            Import overheads ({feeRows.length} fees)
          </span>
          <div className="text-lg font-semibold text-amber-700 dark:text-amber-400 font-mono tabular-nums">
            MVR {totalFeesMvr.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-amber-700 dark:text-amber-400 tabular-nums font-medium">
            +{landedOverheadPercent.toFixed(1)}% MVR fees
          </span>
        </div>

        <div className="bg-card border border-primary/40 p-3.5 rounded-lg flex flex-col justify-between gap-1">
          <span className="text-xs font-medium text-muted-foreground">
            Grand landed cost (MVR)
          </span>
          <div className="text-lg font-semibold text-primary font-mono tabular-nums">
            MVR {grandLandedCostMvr.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {totalLandedMarkupPercent > 0
              ? `Base + USD freight + fees (+${totalLandedMarkupPercent.toFixed(1)}%)`
              : "Base MVR + USD freight + fees"}
          </span>
        </div>
      </div>

      {activeSubTab === "inward" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column: Multi-Currency & Invoice Control Panel */}
          <div className="lg:col-span-1 space-y-5">
            {/* Currency & Exchange Rate Controls */}
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm space-y-3.5">
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <div className="flex items-center gap-2 font-bold text-xs tabular-nums text-foreground">
                  <RefreshCw size={15} className="text-primary animate-spin-slow" />
                  <span>CURRENCY & RATE SETTINGS</span>
                </div>
                <span className="text-[9px] tabular-nums font-bold px-2 py-0.5 bg-primary/10 text-primary rounded border border-primary/25">
                  MMA REFERENCE
                </span>
              </div>

              {/* Currency Selector */}
              <div>
                <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
                  Invoice Foreign Currency
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 tabular-nums text-xs font-bold">
                  {(["USD", "EUR", "INR", "MVR"] as const).map(curr => (
                    <button
                      key={curr}
                      type="button"
                      onClick={() => setSelectedCurrency(curr)}
                      className={`py-2 rounded-lg border text-center transition-all ${
                        selectedCurrency === curr
                          ? "bg-primary text-white border-primary/25 shadow-md font-extrabold"
                          : "bg-input-background text-muted-foreground border-border hover:bg-secondary/40"
                      }`}
                    >
                      {curr === "USD" ? "$ USD" : curr === "EUR" ? "€ EUR" : curr === "INR" ? "₹ INR" : "MVR"}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
                  Exchange Rate (1 {selectedCurrency} to MVR)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs tabular-nums text-muted-foreground font-bold">
                    1 {selectedCurrency} =
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    value={activeRate}
                    onChange={e => setUsdToMvrRate(parseFloat(e.target.value) || 15.42)}
                    className="w-full pl-24 pr-12 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                  <span className="absolute right-3 top-2.5 text-xs tabular-nums font-bold text-primary">MVR</span>
                </div>
              </div>

              {/* Select Purchase Bill */}
              <div>
                <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
                  Select Purchase Bill (Optional)
                </label>
                <Select
                  value={selectedBillId}
                  onChange={e => handleSelectBill(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-semibold focus:outline-none focus:ring-2 focus:ring-primary/30"
                >
                  <option value="">-- Manual {selectedCurrency} Invoice Entry --</option>
                  {purchaseBills.map(b => (
                    <option key={b.id} value={b.id}>
                      #{b.invoiceNo || b.id.slice(0, 6)} | {b.partner} | MVR {fmtAmount(b.grandTotal || 0)}
                    </option>
                  ))}
                </Select>
              </div>

              {/* Supplier Account (USD Transfer) & Invoice Ref */}
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] tabular-nums text-muted-foreground font-bold">
                      Supplier Account (Receives Invoice Value in USD)
                    </label>
                    <button
                      type="button"
                      onClick={() => setPage("master-suppliers")}
                      className="text-[10px] font-bold text-primary hover:underline cursor-pointer"
                    >
                      + New Supplier
                    </button>
                  </div>
                  <SearchableSelect
                    value={supplierName}
                    onChange={(val) => {
                      setSupplierName(val);
                      if (val) setPdfRawSupplierName("");
                    }}
                    options={supplierSelectOptions}
                    placeholder={
                      supplierSelectOptions.length === 0
                        ? "No suppliers created in Master Data"
                        : "Select created Supplier Account..."
                    }
                    emptyText="No matching supplier account"
                    ariaLabel="Select Supplier Account for USD Invoice Transfer"
                    allowCustom={false}
                    inputClassName="py-2 text-xs font-bold"
                  />
                  {pdfRawSupplierName && !supplierName && (
                    <p className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-1">
                      PDF Supplier: "{pdfRawSupplierName}" — pick the matching created supplier above.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
                    Invoice / Note Ref
                  </label>
                  <input
                    type="text"
                    value={billNotes}
                    onChange={e => setBillNotes(e.target.value)}
                    placeholder="e.g. Inv #88392"
                    className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums"
                  />
                </div>
              </div>

              {/* Total Foreign Invoice Price Input */}
              <div className="p-4 bg-primary/10 border border-primary/25 rounded-lg space-y-2">
                <div className="flex justify-between items-center">
                  <label className="block text-[10px] tabular-nums text-primary font-bold">
                    Total Invoice Price in {selectedCurrency} ({selectedCurrency === "EUR" ? "€" : selectedCurrency === "INR" ? "₹" : "$"})
                  </label>
                  {parsedItems.length > 0 && (
                    <span className="text-[9px] tabular-nums text-muted-foreground">
                      Items Sum: {fmtAmount(itemsSubtotalUsd)}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <span className="absolute left-3.5 top-2 text-primary font-mono font-bold text-sm">
                    {selectedCurrency === "EUR" ? "€" : selectedCurrency === "INR" ? "₹" : "$"}
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={purchaseBillUsd !== "" ? purchaseBillUsd : itemsSubtotalUsd ? itemsSubtotalUsd.toString() : ""}
                    onChange={e => setPurchaseBillUsd(e.target.value)}
                    placeholder={itemsSubtotalUsd.toFixed(2)}
                    className="w-full pl-8 pr-3 py-2 bg-card border border-primary/25 rounded-lg text-foreground text-base font-mono font-extrabold focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>

                <div className="flex justify-between items-center pt-1 font-mono">
                  <span className="text-xs text-muted-foreground">Supplier Account Value (USD):</span>
                  <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                    ${invoiceUsdTransferPreview.invoiceUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                  </span>
                </div>

                <div className="flex justify-between items-center font-mono">
                  <span className="text-xs text-muted-foreground">Converted MVR Base:</span>
                  <span className="text-xs font-bold text-primary">
                    MVR {basePurchaseMvr.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>

            {/* AI INVOICE PDF UPLOADER CARD */}
            <div className="bg-card border border-dashed border-primary/25 p-5 rounded-lg shadow-sm space-y-3 bg-secondary/50">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-sm text-foreground">
                  <SlidersHorizontal size={18} className="text-primary animate-pulse" />
                  <span>AI Invoice PDF OCR Reader</span>
                </div>
                <span className="text-[9px] tabular-nums font-bold px-2 py-0.5 bg-primary/10 text-primary rounded-md border border-primary/25 uppercase">
                  Auto Extract
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground tabular-nums leading-normal">
                Optional: Upload supplier PDF invoice or photo to automatically extract item rates into the manual table.
              </p>

              <div className="space-y-2">
                <label className="cursor-pointer w-full py-2.5 bg-primary text-white tabular-nums text-xs font-bold rounded-lg shadow-md flex items-center justify-center gap-2 transition-all">
                  {isAiParsing ? (
                    <>
                      <RefreshCw size={15} className="animate-spin" />
                      Extracting Product Prices...
                    </>
                  ) : (
                    <>
                      <Upload size={15} /> Upload PDF / Image Invoice
                    </>
                  )}
                  <input
                    type="file"
                    accept=".pdf,image/*"
                    onChange={handleUploadInvoicePdf}
                    disabled={isAiParsing}
                    className="hidden"
                  />
                </label>

                {pdfPreviewUrl && (
                  <button
                    type="button"
                    onClick={() => setIsPdfViewerOpen(true)}
                    className="w-full py-2 bg-secondary/80 hover:bg-secondary text-foreground border border-border tabular-nums text-xs font-bold rounded-lg flex items-center justify-center gap-2 transition-all"
                  >
                    <Eye size={15} className="text-primary" />
                    <span>View Attached PDF ({pdfFileName || "Invoice.pdf"})</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Product Line Items Table (MANUAL ENTRY + AI) & Landed Fee Ledger */}
          <div className="lg:col-span-2 space-y-6">
            {/* PRODUCT LINE ITEMS TABLE CARD */}
            <div className="bg-card border border-border p-5 rounded-lg shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between border-b border-border pb-2.5 gap-2">
                <div>
                  <h3 className="font-bold text-foreground text-xs tabular-nums flex items-center gap-2">
                    <Package className="text-primary" size={16} />
                    <span>PRODUCT ITEM COSTING TABLE ({parsedItems.length} PRODUCTS)</span>
                  </h3>
                  <p className="text-[10px] text-muted-foreground tabular-nums mt-0.5">
                    Enter product descriptions, quantities & rates manually. Real-time cost allocation.
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleAddManualItem}
                    className="px-3 py-1 bg-primary hover:bg-primary/90 text-white text-xs tabular-nums font-bold rounded-lg shadow-sm flex items-center gap-1 transition-all"
                  >
                    <Plus size={13} /> + ADD ROW
                  </button>

                  <button
                    type="button"
                    disabled={isSyncingInventory}
                    onClick={handlePushToMasterCatalog}
                    className="px-3 py-1 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs tabular-nums font-bold rounded-lg shadow-sm flex items-center gap-1 transition-all cursor-pointer"
                    title="Update Landed Unit Costs and add Costing Items to Inventory stock"
                  >
                    <SlidersHorizontal size={13} /> {isSyncingInventory ? "SYNCING..." : "SYNC INVENTORY"}
                  </button>

                  {parsedItems.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearAllParsedItems}
                      className="px-2.5 py-1 bg-secondary text-red-500 hover:bg-red-500/10 text-xs tabular-nums font-bold rounded-lg border border-border transition-all"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Receiving Godown & Inventory Stock Sync Bar */}
              <div className="p-3 bg-emerald-500/5 border border-emerald-500/25 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Warehouse size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-foreground">
                      Receiving Godown (Inventory Stock Sync)
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Saving Costing updates each product&apos;s landed buy cost <strong>and adds the item quantities to Inventory stock</strong> in this godown.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                  <div className="min-w-[180px]">
                    <Select
                      value={receivingGodown}
                      onChange={(e) => setReceivingGodown(e.target.value)}
                      className="w-full px-3 py-1.5 border border-emerald-500/35 rounded-lg bg-card text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
                      aria-label="Default Receiving Godown for Inventory Stock"
                    >
                      {availableGodownOptions.length === 0 ? (
                        <option value="">-- No Godowns Configured --</option>
                      ) : (
                        availableGodownOptions.map((g) => (
                          <option key={g.code} value={g.code}>
                            {g.label}
                          </option>
                        ))
                      )}
                    </Select>
                  </div>
                  <label className="flex items-center gap-1.5 text-[11px] font-bold text-foreground cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={syncItemsToInventory}
                      onChange={(e) => setSyncItemsToInventory(e.target.checked)}
                      className="rounded border-border text-primary focus:ring-primary"
                    />
                    <span>Add to Inventory</span>
                  </label>
                </div>
              </div>

              {/* Quick Add Product from Catalog Bar */}
              <div className="bg-secondary/30 border border-border/80 p-3 rounded-lg space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] tabular-nums text-primary font-bold flex items-center gap-1.5">
                    <SlidersHorizontal size={13} /> Quick Add Product from Catalog ({allCreatedProducts.length} Available)
                  </span>
                  <span className="text-[9px] tabular-nums text-muted-foreground">
                    Type to search created products
                  </span>
                </div>

                <form onSubmit={handleQuickAddProduct} className="flex flex-wrap md:flex-nowrap items-end gap-2 text-xs tabular-nums">
                  {/* Single Portaled Product Search & Select */}
                  <div className="flex-1 min-w-[220px]">
                    <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-1">
                      Created Product Name
                    </label>
                    <SearchableSelect
                      value={quickAddProductId}
                      onChange={handleSelectQuickAddProductId}
                      options={createdProductOptions}
                      placeholder="Search or pick created product..."
                      emptyText="No created products match"
                      ariaLabel="Select created product to add"
                      inputClassName="py-2 font-bold"
                    />
                  </div>

                  {/* Quantity */}
                  <div className="w-20">
                    <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-1">
                      Qty
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={quickAddQty}
                      onChange={e => setQuickAddQty(parseFloat(e.target.value) || 1)}
                      className="w-full bg-input-background border border-border focus:border-primary px-2 py-2 rounded-lg text-right font-bold text-xs text-foreground focus:outline-none shadow-xs"
                    />
                  </div>

                  {/* Rate in Foreign Currency */}
                  <div className="w-32">
                    <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-1">
                      Rate ({selectedCurrency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={quickAddRateForeign}
                      onChange={e => setQuickAddRateForeign(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-input-background border border-border focus:border-primary px-2 py-2 rounded-lg text-right font-bold text-xs text-foreground focus:outline-none shadow-xs"
                    />
                  </div>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    className="px-4 py-2 bg-primary hover:bg-primary/90 text-white tabular-nums font-bold text-xs rounded-lg shadow-sm flex items-center justify-center gap-1.5 transition-all shrink-0 h-[36px]"
                  >
                    <Plus size={14} /> Add Product
                  </button>
                </form>
              </div>

              {parsedItems.length === 0 ? (
                <div className="p-10 text-center border-2 border-dashed border-border rounded-lg text-muted-foreground font-mono space-y-3 bg-secondary/10">
                  <Package size={36} className="mx-auto text-muted-foreground/40" />
                  <div>
                    <h4 className="font-bold text-foreground text-sm">No Product Line Items Added Yet</h4>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto mt-1">
                      Use the "Quick Add Product" bar above to pick created products, click "+ Add Row" to add a line manually, or upload a supplier PDF invoice!
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddManualItem}
                    className="px-4 py-2 bg-primary text-white font-bold text-xs rounded-lg shadow-md inline-flex items-center gap-2"
                  >
                    <Plus size={15} /> Add First Product Item Row
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto border border-border rounded-lg shadow-sm min-h-[220px]">
                  <table className="w-full text-left tabular-nums text-xs border-collapse">
                    <thead>
                      <tr className="bg-secondary/40 border-b border-border text-[10px] uppercase text-muted-foreground font-bold">
                        <th className="p-3 w-10 text-center">#</th>
                        <th className="p-3 min-w-[220px]">Product Description</th>
                        <th className="p-3 min-w-[110px]">Godown</th>
                        <th className="p-3 text-right w-20">Qty</th>
                        <th className="p-3 text-right min-w-[100px]">Rate ({selectedCurrency})</th>
                        <th className="p-3 text-right min-w-[110px]">Total ({selectedCurrency})</th>
                        <th className="p-3 text-right min-w-[110px] text-primary">Base Cost (MVR)</th>
                        <th className="p-3 text-right min-w-[110px] text-amber-600">Allocated Fee (MVR)</th>
                        <th className="p-3 text-right min-w-[120px] bg-primary/10 text-primary">
                          Landed Unit Cost (MVR)
                        </th>
                        <th className="p-3 w-12 text-center">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-card">
                      {parsedItems.map((item, idx) => {
                        const convertedItemMvr = item.totalUsd * activeRate;
                        const itemSharePct = basePurchaseMvr > 0 ? convertedItemMvr / basePurchaseMvr : (1 / Math.max(1, parsedItems.length));
                        const itemAllocatedFeeMvr = itemSharePct * totalAllocatedOverheadsMvr;
                        const itemTotalLandedMvr = convertedItemMvr + itemAllocatedFeeMvr;
                        const itemUnitLandedMvr = item.quantity > 0 ? itemTotalLandedMvr / item.quantity : 0;

                        return (
                          <tr key={item.id} className="hover:bg-secondary/20 transition-colors">
                            <td className="p-2.5 text-center text-muted-foreground font-bold">{idx + 1}</td>
                            <td className="p-2.5 min-w-[240px]">
                              <div className="space-y-1">
                                <SearchableSelect
                                  value={
                                    item.productId ||
                                    allCreatedProducts.find(
                                      (p) => p.name.trim().toLowerCase() === item.name.trim().toLowerCase()
                                    )?.id ||
                                    ""
                                  }
                                  onChange={(prodId) => handleSelectProductForRow(item.id, prodId)}
                                  options={createdProductOptions}
                                  placeholder="Click to select created product..."
                                  emptyText="No created products match"
                                  ariaLabel={`Select created product for row ${idx + 1}`}
                                  inputClassName={`font-semibold ${
                                    !item.name ? "border-amber-500 ring-1 ring-amber-500/30" : ""
                                  }`}
                                />
                                {item.pdfSourceName &&
                                  item.pdfSourceName.trim().toLowerCase() !== item.name.trim().toLowerCase() && (
                                    <div
                                      className={`text-[10px] leading-snug truncate ${
                                        !item.name
                                          ? "text-amber-600 dark:text-amber-400 font-semibold"
                                          : "text-muted-foreground"
                                      }`}
                                      title={`PDF item: ${item.pdfSourceName}`}
                                    >
                                      PDF: {item.pdfSourceName}
                                      {!item.name ? " (Select created product)" : ""}
                                    </div>
                                  )}
                              </div>
                            </td>
                            <td className="p-2.5 min-w-[110px]">
                              <Select
                                value={item.godown || receivingGodown || ""}
                                onChange={(e) => handleUpdateParsedItem(item.id, "godown", e.target.value)}
                                className="w-full bg-input-background border border-border focus:border-primary focus:bg-card px-2 py-1 rounded-lg font-bold text-xs text-foreground focus:outline-none"
                                aria-label={`Godown for row ${idx + 1}`}
                              >
                                {availableGodownOptions.map((g) => (
                                  <option key={g.code} value={g.code}>
                                    {g.code}
                                  </option>
                                ))}
                              </Select>
                            </td>
                            <td className="p-2.5 text-right">
                              <input
                                type="number"
                                min="1"
                                value={item.quantity}
                                onChange={e => handleUpdateParsedItem(item.id, "quantity", parseFloat(e.target.value) || 0)}
                                className="w-16 bg-input-background border border-border focus:border-primary focus:bg-card px-2 py-1 rounded-lg text-right font-bold text-xs text-foreground focus:outline-none"
                              />
                            </td>
                            <td className="p-2.5 text-right">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={item.unitPriceUsd}
                                onChange={e => handleUpdateParsedItem(item.id, "unitPriceUsd", parseFloat(e.target.value) || 0)}
                                className="w-24 bg-input-background border border-border focus:border-primary focus:bg-card px-2 py-1 rounded-lg text-right font-bold text-xs text-foreground focus:outline-none"
                              />
                            </td>
                            <td className="p-2.5 text-right">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={item.totalUsd}
                                onChange={e => handleUpdateParsedItem(item.id, "totalUsd", parseFloat(e.target.value) || 0)}
                                className="w-24 bg-input-background border border-border focus:border-primary focus:bg-card px-2 py-1 rounded-lg text-right font-extrabold text-xs text-foreground focus:outline-none"
                              />
                            </td>
                            <td className="p-2.5 text-right font-bold text-primary">
                              MVR {convertedItemMvr.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-2.5 text-right font-semibold text-amber-600 dark:text-amber-400">
                              MVR {itemAllocatedFeeMvr.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-2.5 text-right font-black text-primary bg-primary/10">
                              MVR {itemUnitLandedMvr.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-2.5 text-center">
                              <button
                                type="button"
                                onClick={() => handleRemoveParsedItem(item.id)}
                                className="p-1 text-muted-foreground hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-colors"
                                title="Delete product item row"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      <tr className="bg-secondary/40 font-bold border-border text-xs">
                        <td colSpan={3} className="p-3 uppercase font-mono text-muted-foreground">
                          Totals ({parsedItems.length} Products)
                        </td>
                        <td className="p-3 text-right font-black text-foreground">
                          {parsedItems.reduce((acc, i) => acc + i.quantity, 0)} units
                        </td>
                        <td className="p-3 text-right text-muted-foreground">-</td>
                        <td className="p-3 text-right font-black text-foreground">
                          {selectedCurrency === "EUR" ? "€" : selectedCurrency === "INR" ? "₹" : "$"}{itemsSubtotalUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="p-3 text-right font-black text-primary">
                          MVR {basePurchaseMvr.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="p-3 text-right font-black text-amber-600">
                          MVR {totalAllocatedOverheadsMvr.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="p-3 text-right font-black text-primary bg-primary/20">
                          MVR {(grandLandedCostMvr / Math.max(1, parsedItems.reduce((acc, i) => acc + i.quantity, 0))).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / unit
                        </td>
                        <td className="p-3 text-center">-</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              {/* Freight Charges in USD (Directly Below Items Table) */}
              <div className="p-3.5 bg-blue-500/5 border border-blue-500/25 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <label
                    htmlFor="costing-freight-charges-usd"
                    className="text-xs font-bold text-foreground flex items-center gap-1.5"
                  >
                    <Truck size={15} className="text-blue-600 dark:text-blue-400" />
                    <span>Freight Charges (USD)</span>
                  </label>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    Ocean / air freight billed in USD (converted at 1 USD = {usdToMvrRate} MVR &amp; allocated into unit landed costs).
                  </p>
                </div>

                <div className="flex items-center gap-3 flex-wrap sm:flex-nowrap">
                  <div className="relative w-44">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-blue-600 dark:text-blue-400">
                      $
                    </span>
                    <input
                      id="costing-freight-charges-usd"
                      type="number"
                      step="0.01"
                      min="0"
                      value={freightChargesUsd}
                      onChange={e => setFreightChargesUsd(e.target.value)}
                      placeholder="0.00"
                      className="w-full pl-7 pr-12 py-2 bg-card border border-blue-500/35 rounded-lg text-right font-mono font-extrabold text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-mono font-bold text-muted-foreground">
                      USD
                    </span>
                  </div>

                  <div className="px-3 py-1.5 rounded-lg bg-card border border-border text-right min-w-[140px]">
                    <span className="block text-[10px] text-muted-foreground font-medium">Converted (MVR)</span>
                    <span className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                      MVR {freightChargesMvr.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* INWARD LANDED FEES ENTRY & LEDGER CARD */}
            <div className="bg-card border border-border p-5 rounded-lg shadow-sm space-y-4">
              <div className="border-b border-border pb-3 flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h3 className="font-bold text-foreground text-sm flex items-center gap-2 font-mono">
                    <Building size={16} className="text-blue-600" />
                    <span>Shipment Expenses Overheads Ledger</span>
                  </h3>
                  <p className="text-[11px] text-muted-foreground tabular-nums mt-0.5">
                    Add expenses under your Master Accounts "Shipment Expenses" group and transfer to a created Payable Account (in MVR).
                  </p>
                </div>
                <span className="text-xs tabular-nums font-bold px-2.5 py-1 bg-amber-500/10 text-amber-600 rounded-lg border border-amber-500/20">
                  {feeRows.length} Active Expenses
                </span>
              </div>

              {/* Created Payable Account (MVR) Selector for Expenses Transfer */}
              <div className="p-3.5 bg-blue-500/5 border border-blue-500/25 rounded-lg space-y-3">
                {masterLedgersLoading && costingPayableOptions.length === 0 ? (
                  <div className="text-xs text-muted-foreground font-medium">
                    Loading created Payable Accounts from Master Data...
                  </div>
                ) : costingPayableOptions.length === 0 ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-foreground">
                        No Created Payable Account Found in Master Data
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Create a ledger under <strong>SHIPMENT PAYABLE</strong> or <strong>PAYABLE</strong> so shipment expenses can transfer to it in MVR.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setIsQuickCreatePayableOpen((v) => !v)}
                        className="px-3.5 py-2 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs font-bold cursor-pointer transition-colors"
                      >
                        + Create Payable Account
                      </button>
                      <button
                        type="button"
                        onClick={() => setPage("master-accounts-ledger")}
                        className="px-3 py-2 bg-card hover:bg-secondary border border-border text-foreground rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                      >
                        Master Ledgers
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
                    <div className="flex-1 min-w-[240px]">
                      <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
                        <label className="block text-[10px] tabular-nums text-blue-700 dark:text-blue-300 uppercase font-bold">
                          Default Created Payable Account for Expenses (MVR) · {costingPayableOptions.length} Available
                        </label>
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => setIsQuickCreatePayableOpen((v) => !v)}
                            className="text-[10px] font-bold text-primary hover:underline cursor-pointer"
                          >
                            {isQuickCreatePayableOpen ? "Cancel" : "+ Quick Create Payable Ledger"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPage("master-accounts-ledger")}
                            className="text-[10px] font-semibold text-muted-foreground hover:text-foreground hover:underline cursor-pointer"
                          >
                            Master Ledgers
                          </button>
                        </div>
                      </div>
                      <SearchableSelect
                        value={selectedPayableAccount}
                        onChange={setSelectedPayableAccount}
                        options={payableSelectOptions}
                        placeholder={`Choose from ${costingPayableOptions.length} created Payable Accounts (MVR)...`}
                        emptyText="No created payable account matches"
                        ariaLabel="Select Created Payable Account for MVR Expenses"
                        allowCustom={false}
                        inputClassName="py-2 text-xs font-bold bg-card"
                      />
                    </div>
                    <div className="text-[11px] text-muted-foreground md:max-w-xs leading-snug">
                      Choose from created <strong>SHIPMENT PAYABLE</strong>, <strong>PAYABLE</strong>, or <strong>SUNDRY CREDITORS</strong> accounts. You can also assign a different Payable Account per expense row below.
                    </div>
                  </div>
                )}

                {isQuickCreatePayableOpen && (
                  <form
                    onSubmit={handleQuickCreatePayableLedger}
                    className="pt-3 border-t border-blue-500/20 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
                  >
                    <div className="md:col-span-5">
                      <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1">
                        New Payable Ledger Name
                      </label>
                      <input
                        type="text"
                        required
                        value={newPayableLedgerName}
                        onChange={(e) => setNewPayableLedgerName(e.target.value)}
                        placeholder="e.g. PORT CLEARING PAYABLE"
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-card text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                      />
                    </div>
                    <div className="md:col-span-4">
                      <label className="block text-[10px] uppercase font-bold text-muted-foreground mb-1">
                        Parent Payable Group
                      </label>
                      <Select
                        value={newPayableLedgerGroup || payableGroupCandidates[0] || "SHIPMENT PAYABLE"}
                        onChange={(e) => setNewPayableLedgerGroup(e.target.value)}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-card text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                      >
                        {(payableGroupCandidates.length > 0
                          ? payableGroupCandidates
                          : ["SHIPMENT PAYABLE", "PAYABLE"]
                        ).map((grpName) => (
                          <option key={grpName} value={grpName}>
                            {grpName}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="md:col-span-3 flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={isSavingPayableLedger}
                        className="flex-1 py-1.5 px-3 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white rounded-lg text-xs font-bold cursor-pointer transition-colors"
                      >
                        {isSavingPayableLedger ? "Saving..." : "Save Ledger"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsQuickCreatePayableOpen(false)}
                        className="py-1.5 px-2.5 bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Single Master Control Input Row (strictly Shipment Expenses ledgers) */}
              {shipmentExpenseLedgers.length === 0 ? (
                <div className="p-4 bg-amber-500/10 border border-amber-500/25 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-foreground">
                      No ledgers found under "Shipment Expenses" group
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Create expense ledgers under the <strong>Shipment Expenses</strong> account group in Master Data so they appear here.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPage("master-accounts-ledger")}
                    className="px-3.5 py-2 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs font-bold shrink-0 cursor-pointer transition-colors"
                  >
                    + Create Shipment Expense Ledger
                  </button>
                </div>
              ) : (
                <form onSubmit={handleAddFeeToLedger} className="p-4 bg-primary/10 border border-primary/25 rounded-lg space-y-3">
                  <div className="text-xs tabular-nums font-bold text-primary flex items-center gap-2">
                    <PlusCircle size={15} /> Add Shipment Expense ({shipmentExpenseLedgers.length} Created)
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    {/* Select Shipment Expense Ledger Dropdown */}
                    <div className="md:col-span-4">
                      <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 uppercase font-bold">
                        Shipment Expense Ledger
                      </label>
                      <Select
                        value={selectedFeeName}
                        onChange={(e) => setSelectedFeeName(e.target.value)}
                        className="w-full px-3 py-2 border border-border rounded-lg bg-card text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-primary/30 shadow-sm"
                      >
                        {shipmentExpenseLedgers.map((ledger) => (
                          <option key={ledger.id} value={ledger.name}>
                            {ledger.name}
                          </option>
                        ))}
                      </Select>
                    </div>

                    {/* Select Created Payable Account (MVR) for this Expense */}
                    <div className="md:col-span-4">
                      <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 uppercase font-bold">
                        Payable Account (MVR)
                      </label>
                      <SearchableSelect
                        value={inputFeePayableAccount || selectedPayableAccount}
                        onChange={setInputFeePayableAccount}
                        options={payableSelectOptions}
                        placeholder={
                          payableSelectOptions.length === 0
                            ? "Create Payable Account above"
                            : "Choose created Payable Account..."
                        }
                        emptyText="No created payable account matches"
                        ariaLabel="Select Payable Account for Shipment Expense"
                        allowCustom={false}
                        inputClassName="py-2 text-xs font-bold bg-card shadow-sm"
                      />
                    </div>

                    {/* Fee Price in MVR Input */}
                    <div className="md:col-span-2">
                      <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 uppercase font-bold">
                        Amount (MVR)
                      </label>
                      <div className="relative">
                        <span className="absolute left-2.5 top-2.5 text-[11px] tabular-nums text-muted-foreground font-bold">MVR</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={inputFeeAmountMvr}
                          onChange={(e) => setInputFeeAmountMvr(e.target.value)}
                          placeholder="0.00"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              handleAddFeeToLedger(e);
                            }
                          }}
                          className="w-full pl-11 pr-2.5 py-2 border border-border rounded-lg bg-card text-foreground text-xs tabular-nums font-extrabold focus:outline-none focus:ring-2 focus:ring-primary/30 text-right shadow-sm"
                        />
                      </div>
                    </div>

                    {/* Add Expense Button */}
                    <div className="md:col-span-2">
                      <button
                        type="submit"
                        className="w-full py-2 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs tabular-nums font-bold flex items-center justify-center gap-1.5 shadow-md hover:shadow-lg transition-all cursor-pointer"
                      >
                        <Plus size={15} /> Add Expense
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Added Fees Table (With Inline Editing & Deletion) */}
              <div className="space-y-2">
                {feeRows.length === 0 ? (
                  <div className="p-6 text-center border border-dashed border-border rounded-lg text-muted-foreground text-xs tabular-nums space-y-1">
                    <Building size={20} className="mx-auto text-muted-foreground/40 mb-1" />
                    <p className="font-semibold text-foreground">No Import Fees Added Yet</p>
                  </div>
                ) : (
                  <div className="border border-border rounded-lg overflow-x-auto shadow-sm">
                    <table className="w-full text-left text-xs tabular-nums">
                      <thead className="bg-secondary/40 border-b border-border text-[10px] uppercase text-muted-foreground font-bold">
                        <tr>
                          <th className="p-2.5 w-10 text-center">#</th>
                          <th className="p-2.5 min-w-[160px]">Expense Ledger</th>
                          <th className="p-2.5 min-w-[220px]">Payable Account (MVR)</th>
                          <th className="p-2.5 text-right w-36">Amount (MVR)</th>
                          <th className="p-2.5 text-right w-24">% Base</th>
                          <th className="p-2.5 w-12 text-center">Del</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border bg-card">
                        {feeRows.map((fee, idx) => {
                          const feePct = basePurchaseMvr > 0 ? (fee.amountMvr / basePurchaseMvr) * 100 : 0;
                          const rowPayable = fee.payableAccount || selectedPayableAccount || "";
                          return (
                            <tr key={fee.id} className="hover:bg-secondary/20 transition-colors">
                              <td className="p-2.5 text-center text-muted-foreground font-bold">{idx + 1}</td>
                              <td className="p-2.5">
                                <input
                                  type="text"
                                  value={fee.name}
                                  onChange={e => handleUpdateFeeRow(fee.id, "name", e.target.value)}
                                  className="w-full bg-input-background border border-border focus:border-primary focus:bg-card px-2 py-1 rounded-lg font-semibold text-xs text-foreground focus:outline-none"
                                />
                              </td>
                              <td className="p-2.5 min-w-[220px]">
                                {payableSelectOptions.length > 0 ? (
                                  <SearchableSelect
                                    value={rowPayable}
                                    onChange={(val) => handleUpdateFeeRow(fee.id, "payableAccount", val)}
                                    options={payableSelectOptions}
                                    placeholder="Choose created Payable Account..."
                                    emptyText="No payable account matches"
                                    ariaLabel={`Select Payable Account for ${fee.name}`}
                                    allowCustom={false}
                                    inputClassName={`py-1 text-xs font-semibold ${
                                      !rowPayable ? "border-amber-500 ring-1 ring-amber-500/30" : ""
                                    }`}
                                  />
                                ) : (
                                  <span className="text-[11px] text-amber-600 font-semibold">Create Payable Ledger</span>
                                )}
                              </td>
                              <td className="p-2.5 text-right">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={fee.amountMvr}
                                  onChange={e => handleUpdateFeeRow(fee.id, "amountMvr", e.target.value)}
                                  className="w-28 bg-input-background border border-border focus:border-primary focus:bg-card px-2 py-1 rounded-lg text-right font-extrabold text-xs text-primary focus:outline-none"
                                />
                              </td>
                              <td className="p-2.5 text-right font-semibold text-muted-foreground">
                                {feePct.toFixed(1)}%
                              </td>
                              <td className="p-2.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveFeeRow(fee.id)}
                                  className="p-1 text-muted-foreground hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-colors"
                                  title="Delete fee entry"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Account Transfers & Inventory Stock Sync Preview Panel */}
              <div className="p-4 rounded-lg border border-emerald-500/30 bg-emerald-500/5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/20 pb-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                    <ArrowRightLeft size={15} className="text-emerald-600 dark:text-emerald-400" />
                    <span>Account Transfers &amp; Inventory Sync on Save</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {isCurrentInventorySynced && lastInventorySyncRecord && (
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-primary text-white">
                        ✓ In Inventory ({lastInventorySyncRecord.godowns.join(", ")})
                      </span>
                    )}
                    {isCurrentTransferPosted && lastTransferredRecord && (
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-600 text-white">
                        ✓ Transferred ({lastTransferredRecord.voucherNos.join(", ")})
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs tabular-nums">
                  {/* Transfer 1: Invoice Value -> Supplier Account in USD */}
                  <div className="p-3 rounded-lg bg-card border border-border space-y-2">
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="flex items-center gap-2 font-bold text-foreground">
                        <input
                          type="checkbox"
                          checked={transferInvoiceToSupplier}
                          onChange={(e) => setTransferInvoiceToSupplier(e.target.checked)}
                          className="rounded border-border text-primary focus:ring-primary"
                        />
                        <DollarSign size={14} className="text-emerald-600 dark:text-emerald-400" />
                        <span>Invoice Value → Supplier (USD)</span>
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                        USD
                      </span>
                    </label>
                    <div className="pl-6 space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Supplier Account:</span>
                        <span className={`font-bold truncate ${supplierName ? "text-foreground" : "text-amber-600"}`}>
                          {supplierName || "Select Supplier"}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 font-mono">
                        <span className="text-muted-foreground">Transfer Amount:</span>
                        <span className="font-extrabold text-emerald-700 dark:text-emerald-400">
                          ${fmtAmount(invoiceUsdTransferPreview.totalSupplierUsd)} USD
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 text-[11px] font-mono text-muted-foreground">
                        <span>MVR Equivalent (@ {usdToMvrRate}):</span>
                        <span>MVR {fmtAmount(invoiceUsdTransferPreview.mvrEquivalent)}</span>
                      </div>
                      {freightChargesUsdNum > 0 && (
                        <label className="flex items-center gap-1.5 pt-1 text-[11px] text-muted-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeFreightInSupplierUsd}
                            onChange={(e) => setIncludeFreightInSupplierUsd(e.target.checked)}
                            className="rounded border-border text-primary focus:ring-primary"
                          />
                          <span>Include Freight (${fmtAmount(freightChargesUsdNum)} USD)</span>
                        </label>
                      )}
                    </div>
                  </div>

                  {/* Transfer 2: Shipment Expenses -> Created Payable Account in MVR */}
                  <div className="p-3 rounded-lg bg-card border border-border space-y-2">
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="flex items-center gap-2 font-bold text-foreground">
                        <input
                          type="checkbox"
                          checked={transferExpensesToPayable}
                          onChange={(e) => setTransferExpensesToPayable(e.target.checked)}
                          className="rounded border-border text-primary focus:ring-primary"
                        />
                        <Building size={14} className="text-blue-600 dark:text-blue-400" />
                        <span>Expenses → Payable Account (MVR)</span>
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/30">
                        MVR
                      </span>
                    </label>
                    <div className="pl-6 space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Payable Account:</span>
                        {(() => {
                          const uniqueTargets = Array.from(
                            new Set(
                              feeRows
                                .filter((f) => Number(f.amountMvr) > 0)
                                .map((f) => (f.payableAccount || selectedPayableAccount || "").trim())
                                .filter(Boolean)
                            )
                          );
                          const displayLabel =
                            uniqueTargets.length > 1
                              ? `${uniqueTargets.length} Payable Accounts`
                              : uniqueTargets[0] || selectedPayableAccount || "Select Payable Account";
                          const hasTarget = uniqueTargets.length > 0 || Boolean(selectedPayableAccount);
                          return (
                            <span className={`font-bold truncate ${hasTarget ? "text-foreground" : "text-amber-600"}`}>
                              {displayLabel}
                            </span>
                          );
                        })()}
                      </div>
                      <div className="flex justify-between gap-2 font-mono">
                        <span className="text-muted-foreground">Total Expenses:</span>
                        <span className="font-extrabold text-blue-700 dark:text-blue-400">
                          MVR {fmtAmount(totalFeesMvr)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 text-[11px] text-muted-foreground">
                        <span>Expense Vouchers:</span>
                        <span>{feeRows.filter((f) => Number(f.amountMvr) > 0).length} Shipment Expense(s)</span>
                      </div>
                    </div>
                  </div>

                  {/* Transfer 3: Costing Line Items -> Inventory & Godown Stock */}
                  <div className="p-3 rounded-lg bg-card border border-border space-y-2">
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="flex items-center gap-2 font-bold text-foreground">
                        <input
                          type="checkbox"
                          checked={syncItemsToInventory}
                          onChange={(e) => setSyncItemsToInventory(e.target.checked)}
                          className="rounded border-border text-primary focus:ring-primary"
                        />
                        <Warehouse size={14} className="text-primary" />
                        <span>Items → Inventory Stock</span>
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/15 text-primary border border-primary/30">
                        STOCK IN
                      </span>
                    </label>
                    <div className="pl-6 space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">Godown:</span>
                        <span className={`font-bold truncate ${receivingGodown ? "text-foreground" : "text-amber-600"}`}>
                          {(() => {
                            const gSet = Array.from(
                              new Set(
                                parsedItems
                                  .map((it) => String(it.godown || receivingGodown || "").trim().toUpperCase())
                                  .filter(Boolean)
                              )
                            );
                            return gSet.length > 0 ? gSet.join(", ") : receivingGodown || "Select Godown";
                          })()}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 font-mono">
                        <span className="text-muted-foreground">Items / Qty:</span>
                        <span className="font-extrabold text-primary">
                          {parsedItems.length} items · {totalCostingItemUnits.toLocaleString("en-US")} units
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 text-[11px] font-mono text-muted-foreground">
                        <span>Landed Value:</span>
                        <span>MVR {fmtAmount(grandLandedCostMvr)}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {((isCurrentTransferPosted && lastTransferredRecord) || (isCurrentInventorySynced && lastInventorySyncRecord)) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                    <span>
                      {lastInventorySyncRecord && isCurrentInventorySynced && (
                        <>
                          Inventory synced: <strong>{lastInventorySyncRecord.itemCount} item(s) ({lastInventorySyncRecord.totalUnits.toLocaleString("en-US")} units) → Godown {lastInventorySyncRecord.godowns.join(", ")}</strong>
                          {isCurrentTransferPosted && lastTransferredRecord ? " · " : ""}
                        </>
                      )}
                      {isCurrentTransferPosted && lastTransferredRecord && (
                        <>
                          Posted vouchers: <strong>{lastTransferredRecord.voucherNos.join(", ")}</strong>
                        </>
                      )}
                    </span>
                    <div className="flex items-center gap-3 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setPage("inventory-items")}
                        className="font-bold underline hover:opacity-80 cursor-pointer"
                      >
                        Open Inventory
                      </button>
                      <button
                        type="button"
                        onClick={() => setPage("vouchers-journal")}
                        className="font-bold underline hover:opacity-80 cursor-pointer"
                      >
                        View in Journal Vouchers
                      </button>
                      <button
                        type="button"
                        onClick={() => setPage("reports-ledger")}
                        className="font-bold underline hover:opacity-80 cursor-pointer"
                      >
                        Open Ledger Statement
                      </button>
                      <button
                        type="button"
                        onClick={() => setPage("reports-payable")}
                        className="font-bold underline hover:opacity-80 cursor-pointer"
                      >
                        Open Accounts Payable
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Action Buttons Footer */}
              <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-3 border-t border-border">
                <button
                  type="button"
                  disabled={isTransferringAccounts || accountTransferPreview.vouchers.length === 0 && !accountTransferPreview.missingSupplier && accountTransferPreview.missingPayableExpenses.length === 0}
                  onClick={handleTransferToAccountsOnly}
                  className="w-full sm:w-auto px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white tabular-nums text-xs font-bold rounded-lg flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
                >
                  <ArrowRightLeft size={15} />
                  {isTransferringAccounts
                    ? "Transferring..."
                    : isCurrentTransferPosted
                    ? "✓ Transferred to Accounts"
                    : "Transfer to Accounts (USD & MVR)"}
                </button>

                <button
                  type="button"
                  disabled={isTransferringAccounts || isSyncingInventory}
                  onClick={handleSaveCostingLedger}
                  className="w-full sm:w-auto px-5 py-2.5 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 tabular-nums text-xs font-bold rounded-lg flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
                >
                  <CircleCheck size={16} />{" "}
                  {isSyncingInventory
                    ? "Syncing Inventory..."
                    : syncItemsToInventory
                    ? "Save Costing, Sync Inventory & Transfer"
                    : "Save Costing & Transfer Accounts"}
                </button>

                <button
                  type="button"
                  onClick={handleExportCostSheetPdf}
                  className="w-full sm:w-auto px-5 py-2.5 bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-lg tabular-nums text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                >
                  <Download size={15} /> Export Cost Sheet (PDF)
                </button>
              </div>
            </div>

            {/* SAVED COSTING HISTORY & INVENTORY SYNC CARD */}
            {(loadingCostingHistory || savedCostingRecords.length > 0) && (
              <div className="bg-card border border-border p-5 rounded-lg shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b border-border pb-2.5 flex-wrap gap-2">
                  <div>
                    <h3 className="font-bold text-foreground text-xs tabular-nums flex items-center gap-2">
                      <Package className="text-primary" size={16} />
                      <span>SAVED INWARD COSTING HISTORY &amp; INVENTORY SYNC ({savedCostingRecords.length})</span>
                    </h3>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Verify whether saved costing items have been added to Inventory stock, or add pending costing sheets into a Godown in 1 click.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPage("inventory-items")}
                    className="px-3 py-1.5 bg-secondary hover:bg-secondary/80 border border-border rounded-lg text-xs font-bold text-foreground cursor-pointer"
                  >
                    Open Inventory Ledger
                  </button>
                </div>

                {loadingCostingHistory && savedCostingRecords.length === 0 ? (
                  <div className="text-xs text-muted-foreground py-3">Loading saved costing records...</div>
                ) : (
                  <div className="space-y-2.5">
                    {savedCostingRecords.map((rec: any) => {
                      const recItems: any[] = Array.isArray(rec?.items) ? rec.items : [];
                      const totalUnits = recItems.reduce((s, it) => s + (Number(it?.quantity) || 0), 0);
                      const totalLanded = recItems.reduce(
                        (s, it) => s + (Number(it?.quantity) || 0) * (Number(it?.landedUnitCost) || 0),
                        0
                      );
                      const syncedEntry = findSyncedCostingInventoryEntry(rec?.referenceNo, entries);
                      const syncedGodowns = syncedEntry
                        ? Array.from(
                            new Set(
                              (syncedEntry.items || [])
                                .map((it) => String(it?.godown || syncedEntry.godown || "").trim().toUpperCase())
                                .filter(Boolean)
                            )
                          )
                        : [];
                      const chosenGodown =
                        historyGodownByRecId[rec.id] ||
                        rec?.receivingGodown ||
                        receivingGodown ||
                        availableGodownOptions[0]?.code ||
                        "";
                      const isSyncingThis = syncingHistoryRecId === rec.id;

                      return (
                        <div
                          key={rec.id}
                          className="p-3.5 rounded-lg border border-border bg-secondary/20 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-extrabold text-xs text-foreground">
                                {rec.referenceNo || rec.id}
                              </span>
                              <span className="text-xs font-bold text-primary truncate">
                                {rec.supplierName || "Inward Costing"}
                              </span>
                              {rec.createdAt && (
                                <span className="text-[11px] text-muted-foreground">
                                  · {formatDDMMYYYY(String(rec.createdAt).slice(0, 10))}
                                </span>
                              )}
                              {syncedEntry ? (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 text-[10px] font-bold">
                                  ✓ In Inventory ({syncedGodowns.length > 0 ? `Godown ${syncedGodowns.join(", ")}` : "Synced"})
                                </span>
                              ) : recItems.length > 0 ? (
                                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 text-[10px] font-bold">
                                  Not in Inventory yet
                                </span>
                              ) : null}
                            </div>
                            <div className="text-[11px] text-muted-foreground tabular-nums">
                              {recItems.length} item(s) · {totalUnits.toLocaleString("en-US")} total units
                              {totalLanded > 0 ? ` · Landed MVR ${fmtAmount(totalLanded)}` : ""}
                            </div>
                            {recItems.length > 0 && (
                              <div className="text-[10.5px] text-muted-foreground truncate">
                                {recItems.map((it: any) => `${it.name} (${it.quantity})`).join(", ")}
                              </div>
                            )}
                          </div>

                          {!syncedEntry && recItems.length > 0 && (
                            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                              <div className="w-36">
                                <Select
                                  value={chosenGodown}
                                  onChange={(e) =>
                                    setHistoryGodownByRecId((prev) => ({
                                      ...prev,
                                      [rec.id]: e.target.value,
                                    }))
                                  }
                                  className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-card text-foreground text-xs font-bold"
                                  aria-label={`Select godown for ${rec.referenceNo || rec.id}`}
                                >
                                  {availableGodownOptions.map((g) => (
                                    <option key={g.code} value={g.code}>
                                      {g.label}
                                    </option>
                                  ))}
                                </Select>
                              </div>
                              <button
                                type="button"
                                disabled={isSyncingThis}
                                onClick={() => handleSyncSavedCostingToInventory(rec)}
                                className="px-3.5 py-1.5 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
                              >
                                <Warehouse size={14} />
                                {isSyncingThis ? "Adding..." : "+ Add to Inventory"}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Costing Outward Section (Export Pricing & Margins) */
        <div className="max-w-4xl mx-auto bg-card border border-border p-6 rounded-lg shadow-sm space-y-6">
          <div className="border-b border-border pb-4 flex items-center justify-between">
            <div>
              <h2 className="text-xl font-bold text-foreground font-serif flex items-center gap-2">
                <ArrowUpFromLine size={22} className="text-blue-600" />
                <span>Outward Export Pricing & Profit Margin Calculator</span>
              </h2>
              <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
                Calculate export selling quotes in USD/EUR/INR from domestic MVR base costs and logistics overheads
              </p>
            </div>

            {/* Pricing Mode Switcher Toggle */}
            <div className="flex items-center gap-1 p-1 bg-secondary rounded-lg border border-border tabular-nums text-xs font-bold">
              <button
                type="button"
                onClick={() => setOutwardPricingMode("margin")}
                className={`px-3 py-1.5 rounded-lg transition-all ${
                  outwardPricingMode === "margin" ? "bg-primary text-white shadow-sm" : "text-muted-foreground"
                }`}
              >
                Target Margin %
              </button>
              <button
                type="button"
                onClick={() => setOutwardPricingMode("markup")}
                className={`px-3 py-1.5 rounded-lg transition-all ${
                  outwardPricingMode === "markup" ? "bg-blue-600 text-white shadow-sm" : "text-muted-foreground"
                }`}
              >
                Cost Markup %
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[10px] tabular-nums text-muted-foreground font-bold">
                  Base Domestic Cost per Unit (MVR)
                </label>
                {allCreatedProducts.length > 0 && (
                  <span className="text-[9px] tabular-nums text-primary font-semibold">
                    Pick from Created Catalog
                  </span>
                )}
              </div>
              {allCreatedProducts.length > 0 && (
                <Select
                  value=""
                  onChange={e => {
                    const prod = allCreatedProducts.find(p => p.id === e.target.value);
                    if (prod) {
                      const costNum = Number(prod.buyPrice) || Number((prod as any).standardPurchaseCost) || 0;
                      setOutwardBaseMvr(costNum.toFixed(2));
                      toast.success(`Loaded domestic cost for "${prod.name}": MVR ${fmtAmount(costNum)}`);
                    }
                  }}
                  className="w-full mb-2 px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                >
                  <option value="">-- Select Created Product to Load Cost --</option>
                  {allCreatedProducts.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Cost: MVR {fmtAmount(Number(p.buyPrice) || Number((p as any).standardPurchaseCost) || 0)})
                    </option>
                  ))}
                </Select>
              )}
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs tabular-nums font-bold text-muted-foreground">MVR</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={outwardBaseMvr}
                  onChange={e => setOutwardBaseMvr(e.target.value)}
                  placeholder="0.00"
                  className="w-full pl-12 pr-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
                {outwardPricingMode === "margin" ? "Target Profit Margin (%) on Sales" : "Cost Markup (%) on Cost"}
              </label>
              <div className="relative">
                <input
                  type="number"
                  step="0.5"
                  value={outwardTargetMargin}
                  onChange={e => setOutwardTargetMargin(e.target.value)}
                  placeholder="25"
                  className="w-full px-3.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-extrabold text-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                <span className="absolute right-3 top-2.5 text-xs tabular-nums font-bold text-primary">%</span>
              </div>
            </div>

            <div>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
                Outward Air/Ocean Freight (MVR per Unit)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs tabular-nums font-bold text-muted-foreground">MVR</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={outwardFreightMvr}
                  onChange={e => setOutwardFreightMvr(e.target.value)}
                  placeholder="0.00"
                  className="w-full pl-12 pr-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
                Export Packaging & Customs (MVR per Unit)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs tabular-nums font-bold text-muted-foreground">MVR</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={outwardPackMvr}
                  onChange={e => setOutwardPackMvr(e.target.value)}
                  placeholder="0.00"
                  className="w-full pl-12 pr-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="p-6 bg-secondary/30 border border-border rounded-lg space-y-4 font-mono">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-center">
              <div className="p-4 bg-card rounded-lg border border-border shadow-sm">
                <span className="text-[10px] text-muted-foreground uppercase font-bold block">Total Outward Cost</span>
                <span className="text-lg font-extrabold text-foreground mt-1 block">MVR {fmtAmount(outwardTotalCostMvr)}</span>
              </div>

              <div className="p-4 bg-card rounded-lg border border-primary/25 shadow-sm">
                <span className="text-[10px] text-primary uppercase font-bold block">Selling Price (MVR)</span>
                <span className="text-lg font-extrabold text-primary mt-1 block">MVR {fmtAmount(outwardSellingPriceMvr)}</span>
              </div>

              <div className="p-4 bg-card rounded-lg border border-blue-500/30 shadow-sm">
                <span className="text-[10px] text-blue-600 uppercase font-bold block">Export Quote ({selectedCurrency})</span>
                <span className="text-lg font-extrabold text-blue-600 mt-1 block">
                  {selectedCurrency === "EUR" ? "€" : selectedCurrency === "INR" ? "₹" : "$"}{fmtAmount(outwardSellingPriceUsd)} {selectedCurrency}
                </span>
              </div>
            </div>

            <div className="p-4 bg-primary text-white rounded-lg text-center font-bold text-xs flex flex-col sm:flex-row justify-between items-center px-6 gap-2 shadow-md">
              <span className="">NET PROFIT PER UNIT:</span>
              <span className="text-base font-extrabold">
                MVR {fmtAmount(outwardProfitMvr)} ({selectedCurrency === "EUR" ? "€" : selectedCurrency === "INR" ? "₹" : "$"}{fmtAmount(outwardProfitMvr / activeRate)} {selectedCurrency})
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ── AI PDF Document Viewer & Inspector Modal ── */}
      {isPdfViewerOpen && (
        <div className="fixed inset-0 z-[150] bg-[#0d1410]/70 flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-card border border-border rounded-lg shadow-2xl w-full max-w-6xl h-[90dvh] flex flex-col overflow-hidden text-foreground">
            {/* Modal Header */}
            <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-secondary/30">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-primary/20 text-primary flex items-center justify-center font-bold">
                  <FileText size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-base font-serif flex items-center gap-2">
                    <span>AI PDF Invoice Inspector & Formula Verifier</span>
                    <span className="text-[10px] tabular-nums font-bold px-2 py-0.5 bg-primary/20 text-primary rounded-md border border-primary/25 uppercase">
                      {selectedCurrency} → MVR
                    </span>
                  </h3>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Viewing "{pdfFileName || "Invoice.pdf"}" · Auto-calculated Standard Purchase Cost: (Total Landed Cost MVR ÷ Qty)
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handlePushToMasterCatalog}
                  className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs tabular-nums font-bold rounded-lg shadow flex items-center gap-1.5 transition-all"
                >
                  <SlidersHorizontal size={14} /> Sync to Master Catalog
                </button>

                <button
                  type="button"
                  onClick={() => setIsPdfViewerOpen(false)}
                  className="w-9 h-9 rounded-full bg-secondary hover:bg-secondary/80 border border-border flex items-center justify-center text-muted-foreground hover:text-foreground transition-all"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Modal Body: Split Screen */}
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 overflow-hidden">
              {/* Left Column: PDF Document Viewer */}
              <div className="border-r border-border bg-secondary flex flex-col min-h-0 relative">
                <div className="p-2 bg-card border-b border-border text-foreground tabular-nums text-xs flex justify-between items-center px-4">
                  <span className="font-semibold">Attached Document Preview</span>
                  <a
                    href={pdfPreviewUrl}
                    download={pdfFileName || "Invoice.pdf"}
                    className="text-primary hover:underline text-[11px] font-medium flex items-center gap-1"
                  >
                    <Download size={12} /> Download PDF
                  </a>
                </div>

                <div className="flex-1 w-full h-full overflow-auto bg-secondary p-2 flex items-center justify-center">
                  {pdfPreviewUrl ? (
                    pdfFileType.startsWith("image/") ? (
                      <img src={pdfPreviewUrl} alt="Attached Document" className="max-w-full max-h-full object-contain rounded shadow" />
                    ) : (
                      <iframe src={pdfPreviewUrl} title="Attached PDF Viewer" className="w-full h-full border-none rounded bg-white" />
                    )
                  ) : (
                    <div className="text-center p-8 text-slate-400 tabular-nums text-xs space-y-2">
                      <FileText size={48} className="mx-auto opacity-40 mb-2" />
                      <p>No attached PDF document file loaded.</p>
                      <p className="text-[10px] text-slate-500">Upload a PDF invoice using the Document Parser to view here.</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Extracted AI Formula & Line Items Panel */}
              <div className="flex flex-col min-h-0 bg-card overflow-y-auto p-5 space-y-4">
                <div className="p-3 bg-primary/10 border border-primary/25 rounded-lg tabular-nums text-xs space-y-2">
                  <div className="font-bold text-primary flex items-center justify-between">
                    <span>Formula & Currency Parameters</span>
                    <span className="text-[10px] bg-primary text-white px-2 py-0.5 rounded font-bold">ACTIVE</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-muted-foreground block">Invoice Currency:</span>
                      <span className="font-extrabold text-foreground">{selectedCurrency} ({selectedCurrency === "EUR" ? "€" : selectedCurrency === "INR" ? "₹" : "$"})</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block">Exchange Rate:</span>
                      <span className="font-extrabold text-primary">1 {selectedCurrency} = {activeRate} MVR</span>
                    </div>
                    <div className="col-span-2 pt-1 border-t border-primary/25">
                      <span className="text-muted-foreground block">AI Standard Purchase Cost Formula:</span>
                      <code className="font-bold text-amber-600 dark:text-amber-400 block mt-0.5 bg-background p-1.5 rounded border border-amber-500/30">
                        Std Purchase Cost (MVR) = (Item Base Amount MVR + Allocated Overheads MVR) ÷ Quantity
                      </code>
                    </div>
                  </div>
                </div>

                {/* Products Table in Modal */}
                <div className="space-y-2">
                  <h4 className="font-bold text-xs tabular-nums text-foreground">
                    Extracted Product Line Items ({parsedItems.length})
                  </h4>

                  <div className="border border-border rounded-lg overflow-x-auto">
                    <table className="w-full text-left tabular-nums text-xs">
                      <thead className="bg-secondary/50 border-b border-border text-[10px] uppercase text-muted-foreground font-bold">
                        <tr>
                          <th className="p-2">Item</th>
                          <th className="p-2 text-right">Qty</th>
                          <th className="p-2 text-right">Rate ({selectedCurrency})</th>
                          <th className="p-2 text-right">Total (MVR)</th>
                          <th className="p-2 text-right bg-amber-500/10 text-amber-700">Std Purchase Cost (MVR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {parsedItems.map(item => {
                          const amtMvr = (Number(item.totalUsd) || (item.quantity * item.unitPriceUsd)) * activeRate;
                          const itemSharePct = basePurchaseMvr > 0 ? amtMvr / basePurchaseMvr : (1 / Math.max(1, parsedItems.length));
                          const itemAllocatedFeeMvr = itemSharePct * totalAllocatedOverheadsMvr;
                          const landedUnitCostMvr = item.quantity > 0 ? (amtMvr + itemAllocatedFeeMvr) / item.quantity : (item.unitPriceUsd * activeRate);
                          const stdCost = parseFloat(landedUnitCostMvr.toFixed(2));
                          return (
                            <tr key={item.id} className="hover:bg-secondary/20">
                              <td className="p-2 font-semibold text-foreground">{item.name}</td>
                              <td className="p-2 text-right font-bold">{item.quantity}</td>
                              <td className="p-2 text-right">{selectedCurrency === "EUR" ? "€" : selectedCurrency === "INR" ? "₹" : "$"}{fmtAmount(item.unitPriceUsd)}</td>
                              <td className="p-2 text-right font-bold text-primary">MVR {fmtAmount(amtMvr)}</td>
                              <td className="p-2 text-right font-black text-amber-700 bg-amber-500/10">MVR {fmtAmount(stdCost)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Raw OCR Text Collapsible Preview */}
                {extractedRawText && (
                  <details className="border border-border rounded-lg p-3 text-xs tabular-nums space-y-2 bg-secondary/10">
                    <summary className="font-bold text-muted-foreground cursor-pointer hover:text-foreground">
                      Show Extracted Raw Document Text ({extractedRawText.length} characters)
                    </summary>
                    <pre className="p-3 bg-card border border-border rounded-lg text-[10px] overflow-x-auto whitespace-pre-wrap max-h-48 text-muted-foreground">
                      {extractedRawText}
                    </pre>
                  </details>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}



export default CostingPage;
