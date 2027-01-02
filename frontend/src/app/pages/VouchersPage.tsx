import React, { useState, useEffect, useMemo, useRef } from "react";
import { Warehouse, Search, Lock, FileText, CircleCheck, Receipt, DollarSign } from "lucide-react";
import { toast } from "sonner";
import type { VoucherType, Customer, Supplier, StockEntry, Voucher } from "../types";
import {
  DDMMYYYYDateInput
} from "../components/SharedWidgets";
import { fmtAmount, formatDDMMYYYY } from "../utils/appUtils";
import { useDraftRestoredNotice, useDraftState } from "../utils/useDraftState";
import { getEntryCreditPaidAmount } from "../utils/splitPaymentUtils";
import {
  computeUsdContraAmounts,
  DEFAULT_USD_CONTRA_RATE,
  formatVoucherTypeLabel,
  getVoucherUsdDisplayInfo,
  isUsdCurrencyVoucher,
} from "../utils/voucherUtils";
import { classifyMasterLedgers, findConnectedLedger, useMasterLedgers } from "../utils/masterLedgers";
import { Select } from "../components/SearchableSelect";
import {
  HISTORY_RANGE_OPTIONS,
  filterHistoryByRange,
  formatHistoryTime,
  sortHistoryNewestFirst,
  type HistoryRangeFilter,
} from "../utils/historySortUtils";

function voucherTypeToPage(type: VoucherType): string {
  return type === "usd_contra" ? "vouchers-usd-contra" : `vouchers-${type}`;
}

function pageToVoucherType(page: string): VoucherType {
  if (page === "vouchers-receipt") return "receipt";
  if (page === "vouchers-contra") return "contra";
  if (page === "vouchers-usd-contra") return "usd_contra";
  if (page === "vouchers-journal") return "journal";
  return "payment";
}

// ─── Voucher Management Cockpit ──────────────────────────────────────────────

function VouchersPage({
  vouchers,
  entries = [],
  currentPage,
  setPage,
  customers,
  suppliers,
  onRefresh,
  onUpdateEntry,
  activeEditRecord,
  setActiveEditRecord,
  activeCompanyId = "fb_evening",
}: {
  vouchers: Voucher[];
  entries?: StockEntry[];
  currentPage: string;
  setPage: (p: string) => void;
  customers: Customer[];
  suppliers: Supplier[];
  onRefresh: () => void;
  onUpdateEntry?: (entryId: string, updates: Partial<StockEntry>) => void;
  activeEditRecord?: any;
  setActiveEditRecord?: (rec: any) => void;
  activeCompanyId?: string;
}) {
  // State preserver: unsaved form fields survive page switches and refreshes (see utils/useDraftState).
  const __draftScope = "vouchers";
  useDraftRestoredNotice(__draftScope, "voucher", ["formAmount", "formUsdAmount", "formNarration", "formRefNo"]);
  const skippedRestoreResetRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const debitAccountInputRef = useRef<any>(null);
  const [registerFilter, setRegisterFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [historyRange, setHistoryRange] = useState<HistoryRangeFilter>("all");

  // Form State
  const [formType, setFormType] = useDraftState<VoucherType>(`${__draftScope}.formType`, () => pageToVoucherType(currentPage));
  const [formDate, setFormDate] = useDraftState(`${__draftScope}.formDate`, new Date().toISOString().split("T")[0]);
  const [formDebit, setFormDebit] = useDraftState(`${__draftScope}.formDebit`, "");
  const [formCredit, setFormCredit] = useDraftState(`${__draftScope}.formCredit`, "");
  const [formAmount, setFormAmount] = useDraftState(`${__draftScope}.formAmount`, "");
  const [formUsdAmount, setFormUsdAmount] = useDraftState(`${__draftScope}.formUsdAmount`, "");
  const [formExchangeRate, setFormExchangeRate] = useDraftState(`${__draftScope}.formExchangeRate`, String(DEFAULT_USD_CONTRA_RATE));
  const [formMode, setFormMode] = useDraftState<Voucher["mode"]>(`${__draftScope}.formMode`, "bank");
  const [formRefNo, setFormRefNo] = useDraftState(`${__draftScope}.formRefNo`, "");
  const [formNarration, setFormNarration] = useDraftState(`${__draftScope}.formNarration`, "");
  const [linkedEntryId, setLinkedEntryId] = useDraftState<string | null>(`${__draftScope}.linkedEntryId`, null);

  const isUsdContraMode = formType === "usd_contra";
  const usdContraCalc = useMemo(
    () => computeUsdContraAmounts({ usdAmount: formUsdAmount, exchangeRate: formExchangeRate }),
    [formUsdAmount, formExchangeRate]
  );

  const isVoucherPrefillRecord = (rec: any) =>
    Boolean(
      rec &&
      (rec.source === "sales-credit-pay" ||
        rec.source === "purchase-credit-pay" ||
        rec.source === "brs-missing" ||
        rec.voucherNo ||
        rec.debitAccount ||
        rec.creditAccount ||
        rec.referenceNo)
    );

  const focusDebitAccount = () => {
    setTimeout(() => {
      debitAccountInputRef.current?.focus();
    }, 100);
  };

  // List of all open/outstanding invoices (both Sales/Receivables and Purchases/Payables)
  const outstandingInvoices = useMemo(() => {
    if (!entries) return [];
    return entries
      .filter(e => {
        if (e.subType === "quotation" || e.subType === "purchase_order") return false;
        const total = e.grandTotal || (e.subTotal || 0) || ((e.quantity || 0) * (e.pricePerUnit || 0));
        const paid = getEntryCreditPaidAmount(e);
        const remaining = Math.max(0, total - paid);
        return remaining > 0.01 && !(e as any).isPaid;
      })
      .map(e => {
        const total = e.grandTotal || (e.subTotal || 0) || ((e.quantity || 0) * (e.pricePerUnit || 0));
        const paid = getEntryCreditPaidAmount(e);
        const remaining = Math.max(0, total - paid);
        const isSales = e.type === "out";
        return {
          entry: e,
          invoiceNo: e.invoiceNo || e.id,
          partner: e.partner || (isSales ? "Customer" : "Supplier"),
          type: isSales ? ("Receivable" as const) : ("Payable" as const),
          total,
          paid,
          remaining,
        };
      });
  }, [entries]);

  // Find matching invoice for the entered reference number (or explicit linkedEntryId)
  const matchedInvoice = useMemo(() => {
    if (!entries || entries.length === 0) return null;
    if (linkedEntryId) {
      const byId = entries.find(e => e.id === linkedEntryId);
      if (byId) return byId;
    }
    if (!formRefNo.trim()) return null;
    const raw = formRefNo.trim().toLowerCase();
    const q = raw.split(" ")[0].trim();
    const cleanQ = q.replace(/^(inv|bill|pur|dn|grn)-/i, "");

    return entries.find(e => {
      const inv = (e.invoiceNo || "").toLowerCase().trim();
      const eid = (e.id || "").toLowerCase().trim();
      const cleanInv = inv.replace(/^(inv|bill|pur|dn|grn)-/i, "");
      return inv === q || eid === q || inv === raw || (cleanQ.length >= 3 && cleanInv === cleanQ);
    }) || null;
  }, [formRefNo, linkedEntryId, entries]);

  // Strictly use ONLY ledgers created in Master Data → Accounts → Ledgers (zero hardcoded defaults)
  const { ledgers: masterLedgers, loading: masterLedgersLoading } = useMasterLedgers(activeCompanyId);
  const classifiedLedgers = useMemo(() => classifyMasterLedgers(masterLedgers), [masterLedgers]);

  // Created Bank and Cash ledgers from Master Data
  const bankAndCashAccounts = classifiedLedgers.bankAndCashNames;

  // Created Bank and Cash ledgers for USD Contra (prioritizing USD-named created ledgers first)
  const usdBankAndCashAccounts = useMemo(() => {
    const usdFirst = bankAndCashAccounts.filter((acc) => /\busd\b/i.test(acc));
    const others = bankAndCashAccounts.filter((acc) => !/\busd\b/i.test(acc));
    return [...usdFirst, ...others];
  }, [bankAndCashAccounts]);

  // Created Non-Bank and Non-Cash ledgers from Master Data (finance, customer, supplier, fees structure, etc.)
  const nonBankCashAccounts = classifiedLedgers.nonBankCashNames;

  // Allowed Debit Account Options based on Voucher Type rules (strictly created Master Ledgers)
  const debitAccountOptions = useMemo(() => {
    let base: string[];
    if (formType === "payment") base = nonBankCashAccounts; // Payment: Debit = created ledgers except Bank/Cash
    else if (formType === "receipt") base = bankAndCashAccounts; // Receipt: Debit = created Bank & Cash ledgers
    else if (formType === "contra") base = bankAndCashAccounts;  // Contra: Debit = created Bank & Cash ledgers
    else if (formType === "usd_contra") base = usdBankAndCashAccounts; // USD Contra: created Bank/Cash ledgers
    else if (formType === "journal") base = nonBankCashAccounts; // Journal: Debit = created ledgers except Bank/Cash
    else base = nonBankCashAccounts;
    if (linkedEntryId && formDebit && !base.includes(formDebit)) {
      return [formDebit, ...base];
    }
    return base;
  }, [formType, formDebit, linkedEntryId, nonBankCashAccounts, bankAndCashAccounts, usdBankAndCashAccounts]);

  // Allowed Credit Account Options based on Voucher Type rules (strictly created Master Ledgers)
  const creditAccountOptions = useMemo(() => {
    let base: string[];
    if (formType === "payment") base = bankAndCashAccounts; // Payment: Credit = created Bank & Cash ledgers
    else if (formType === "receipt") base = nonBankCashAccounts; // Receipt: Credit = created ledgers except Bank/Cash
    else if (formType === "contra") base = bankAndCashAccounts;  // Contra: Credit = created Bank & Cash ledgers
    else if (formType === "usd_contra") base = usdBankAndCashAccounts; // USD Contra: created Bank/Cash ledgers
    else if (formType === "journal") base = nonBankCashAccounts; // Journal: Credit = created ledgers except Bank/Cash
    else base = bankAndCashAccounts;
    if (linkedEntryId && formCredit && !base.includes(formCredit)) {
      return [formCredit, ...base];
    }
    return base;
  }, [formType, formCredit, linkedEntryId, nonBankCashAccounts, bankAndCashAccounts, usdBankAndCashAccounts]);

  // Clear any stale draft Debit/Credit account names that do not exist in Master Data ledgers
  useEffect(() => {
    if (masterLedgersLoading) return;
    if (formDebit && !debitAccountOptions.includes(formDebit)) {
      setFormDebit("");
    }
    if (formCredit && !creditAccountOptions.includes(formCredit)) {
      setFormCredit("");
    }
  }, [masterLedgersLoading, debitAccountOptions, creditAccountOptions, formDebit, formCredit]);

  const selectVoucherType = (type: VoucherType) => {
    setFormType(type);
    setFormDate(new Date().toISOString().split("T")[0]);
    setFormAmount("");
    setFormUsdAmount("");
    setFormRefNo("");
    setFormNarration("");
    setLinkedEntryId(null);

    const pettyCashLedger = findConnectedLedger(masterLedgers, "petty_cash");
    const salesCashLedger = findConnectedLedger(masterLedgers, "sales_cash");

    if (type === "payment") {
      setFormDebit(nonBankCashAccounts[0] || "");
      setFormCredit(pettyCashLedger?.name || bankAndCashAccounts[0] || "");
      setFormMode(pettyCashLedger ? "cash" : "bank");
    } else if (type === "receipt") {
      setFormDebit(salesCashLedger?.name || bankAndCashAccounts[0] || "");
      setFormCredit(nonBankCashAccounts[0] || "");
      setFormMode("cash");
    } else if (type === "contra") {
      setFormDebit(bankAndCashAccounts[0] || "");
      setFormCredit(bankAndCashAccounts[1] || "");
      setFormMode("cash");
    } else if (type === "usd_contra") {
      setFormDebit(usdBankAndCashAccounts[0] || "");
      setFormCredit(usdBankAndCashAccounts[1] || "");
      setFormMode("bank");
    } else {
      setFormDebit(nonBankCashAccounts[0] || "");
      setFormCredit(nonBankCashAccounts[1] || "");
      setFormMode("journal");
    }

    focusDebitAccount();
  };

  useEffect(() => {
    // If navigating with a transferred voucher payload (e.g., from Sales Billing Credit Pay),
    // preserve the transferred fields instead of resetting the form to empty defaults.
    if (isVoucherPrefillRecord(activeEditRecord)) return;

    const targetType: VoucherType = pageToVoucherType(currentPage);

    // State preserver: coming back to a half-filled voucher of the same type keeps what was typed.
    if (!skippedRestoreResetRef.current) {
      skippedRestoreResetRef.current = true;
      if (formType === targetType && (formAmount || formUsdAmount || formNarration || formRefNo)) return;
    }

    if (currentPage !== "vouchers-all") {
      selectVoucherType(targetType);
    }
  }, [currentPage]);

  // Synchronize clicked activeEditRecord (including Credit Pay transfers from Sales Billing) into voucher form fields
  useEffect(() => {
    if (!isVoucherPrefillRecord(activeEditRecord)) return;
    if (activeEditRecord.type) setFormType(activeEditRecord.type);
    if (activeEditRecord.date) setFormDate(activeEditRecord.date);
    if (activeEditRecord.debitAccount) setFormDebit(activeEditRecord.debitAccount);
    if (activeEditRecord.creditAccount) setFormCredit(activeEditRecord.creditAccount);
    if (activeEditRecord.amount !== undefined && activeEditRecord.amount !== null && activeEditRecord.amount !== "") {
      setFormAmount(String(activeEditRecord.amount));
    }
    if (activeEditRecord.usdAmount !== undefined && activeEditRecord.usdAmount !== null && activeEditRecord.usdAmount !== "") {
      setFormUsdAmount(String(activeEditRecord.usdAmount));
    }
    if (activeEditRecord.exchangeRate !== undefined && activeEditRecord.exchangeRate !== null && activeEditRecord.exchangeRate !== "") {
      setFormExchangeRate(String(activeEditRecord.exchangeRate));
    }
    if (activeEditRecord.mode) setFormMode(activeEditRecord.mode);
    if (activeEditRecord.referenceNo || activeEditRecord.voucherNo) {
      setFormRefNo(activeEditRecord.referenceNo || activeEditRecord.voucherNo);
    }
    if (activeEditRecord.narration) setFormNarration(activeEditRecord.narration);
    setLinkedEntryId(activeEditRecord.entryId || null);

    // Clear activeEditRecord after consuming it so navigating away does not leak it to other pages
    if (setActiveEditRecord) {
      setTimeout(() => setActiveEditRecord(null), 0);
    }
  }, [activeEditRecord]);

  const handleSaveVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeCompanyId === "all") {
      toast.error("Read-Only Mode: Posting vouchers is disabled in All Companies combined view. Switch to a specific company branch to post vouchers.");
      return;
    }
    if (!formDebit.trim()) {
      toast.error("Please enter a valid Debit Account.");
      return;
    }
    if (!formCredit.trim()) {
      toast.error("Please enter a valid Credit Account.");
      return;
    }
    if ((formType === "contra" || formType === "usd_contra") && formDebit.trim().toLowerCase() === formCredit.trim().toLowerCase()) {
      toast.error("Debit and Credit accounts must be different for a Contra transfer.");
      return;
    }

    const effectiveMvrAmount = isUsdContraMode ? usdContraCalc.mvrAmount : Number(formAmount);
    if (isUsdContraMode) {
      if (!usdContraCalc.usdAmount || usdContraCalc.usdAmount <= 0) {
        toast.error("Please enter a valid USD Contra amount.");
        return;
      }
      if (!usdContraCalc.exchangeRate || usdContraCalc.exchangeRate <= 0) {
        toast.error("Please enter a valid USD to MVR exchange rate.");
        return;
      }
    } else if (!formAmount || effectiveMvrAmount <= 0) {
      toast.error("Please enter a valid voucher amount.");
      return;
    }

    const typeLabel = formatVoucherTypeLabel(formType).toUpperCase();

    try {
      setSubmitting(true);
      const res = await fetch("/api/vouchers", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify({
          type: formType,
          date: formDate,
          debitAccount: formDebit.trim(),
          creditAccount: formCredit.trim(),
          amount: effectiveMvrAmount,
          mode: formMode,
          referenceNo: formRefNo.trim(),
          narration:
            formNarration.trim() ||
            (isUsdContraMode
              ? `USD Contra transfer ($${fmtAmount(usdContraCalc.usdAmount)} USD @ ${usdContraCalc.exchangeRate} MVR)`
              : `${typeLabel} voucher entry`),
          ...(isUsdContraMode
            ? {
                currency: "USD",
                usdAmount: usdContraCalc.usdAmount,
                exchangeRate: usdContraCalc.exchangeRate,
              }
            : {}),
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to create voucher");
      }

      const created: Voucher = await res.json();

      // If referenceNo matches an invoice/bill, deduct amount from invoice remaining balance
      if (matchedInvoice && !isUsdContraMode) {
        const vAmount = effectiveMvrAmount;
        const prevPaid = getEntryCreditPaidAmount(matchedInvoice);
        const newPaid = prevPaid + vAmount;
        const invTotal = matchedInvoice.grandTotal || (matchedInvoice.subTotal || 0) || ((matchedInvoice.quantity || 0) * (matchedInvoice.pricePerUnit || 0));
        const isFullyPaid = newPaid >= invTotal - 0.01;
        const newRemaining = Math.max(0, invTotal - newPaid);

        if (onUpdateEntry) {
          onUpdateEntry(matchedInvoice.id, {
            paidAmount: newPaid,
            isPaid: isFullyPaid,
          });
        }

        try {
          await fetch(`/api/entries/${encodeURIComponent(matchedInvoice.id)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
            body: JSON.stringify({
              paidAmount: newPaid,
              isPaid: isFullyPaid,
            }),
          });
        } catch (syncErr) {
          console.error("Failed to sync invoice update to server:", syncErr);
        }

        const invTypeStr = matchedInvoice.type === "out" ? "Receivable" : "Payable";
        toast.success(
          `✓ ${typeLabel} Voucher ${created.voucherNo} posted! Deducted MVR ${vAmount.toLocaleString("en-US", { minimumFractionDigits: 2 })} from ${invTypeStr} #${matchedInvoice.invoiceNo || matchedInvoice.id.slice(0, 8)}. Remaining: MVR ${newRemaining.toLocaleString("en-US", { minimumFractionDigits: 2 })}${isFullyPaid ? " (Fully Settled )" : ""}`
        );
      } else if (isUsdContraMode) {
        toast.success(
          `USD Contra Voucher ${created.voucherNo} posted: $${usdContraCalc.usdAmount.toLocaleString("en-US", { minimumFractionDigits: 2 })} USD (MVR ${usdContraCalc.mvrAmount.toLocaleString("en-US", { minimumFractionDigits: 2 })} @ ${usdContraCalc.exchangeRate}).`
        );
      } else {
        toast.success(`${typeLabel} Voucher ${created.voucherNo} successfully created & posted!`);
      }

      setFormAmount("");
      setFormUsdAmount("");
      setFormRefNo("");
      setFormNarration("");
      setLinkedEntryId(null);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const filteredVouchers = useMemo(() => {
    const filtered = (vouchers || []).filter(v => {
      let matchesType = true;
      if (currentPage === "vouchers-receipt") matchesType = v.type === "receipt";
      else if (currentPage === "vouchers-payment") matchesType = v.type === "payment";
      else if (currentPage === "vouchers-contra") matchesType = v.type === "contra";
      else if (currentPage === "vouchers-usd-contra") matchesType = v.type === "usd_contra";
      else if (currentPage === "vouchers-journal") matchesType = v.type === "journal";
      else if (registerFilter !== "all") matchesType = v.type === registerFilter;

      if (!matchesType) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        (v.voucherNo || "").toLowerCase().includes(q) ||
        (v.debitAccount || "").toLowerCase().includes(q) ||
        (v.creditAccount || "").toLowerCase().includes(q) ||
        (v.narration || "").toLowerCase().includes(q) ||
        (v.referenceNo || "").toLowerCase().includes(q)
      );
    });
    return sortHistoryNewestFirst(filterHistoryByRange(filtered, historyRange));
  }, [vouchers, currentPage, registerFilter, searchQuery, historyRange]);

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Title Header & Type Selectors */}
      <div className="bg-card border border-border p-5 rounded-lg shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 border-b border-border/60 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-foreground font-serif tracking-tight flex items-center gap-2.5">
              <Receipt className="text-primary" size={24} /> Accounting Voucher Entry Console
            </h1>
            <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
              Directly fill and post Payment, Receipt, Contra, USD Contra, and Journal Vouchers to General Ledger
            </p>
          </div>

          <div className="flex bg-secondary/50 p-1 rounded-lg gap-1 text-xs tabular-nums font-semibold flex-wrap">
            {[
              { type: "payment", label: "Payment", keyBadge: "F5 / Ctrl+1", color: "bg-red-700 text-white font-semibold" },
              { type: "receipt", label: "Receipt", keyBadge: "F6 / Ctrl+2", color: "bg-primary text-primary-foreground font-semibold" },
              { type: "contra", label: "Contra", keyBadge: "F4 / Ctrl+3", color: "bg-sky-700 text-white font-semibold" },
              { type: "usd_contra", label: "USD Contra", keyBadge: "Ctrl+6", color: "bg-emerald-700 text-white font-semibold" },
              { type: "journal", label: "Journal", keyBadge: "F7 / Ctrl+4", color: "bg-slate-700 text-white font-semibold" },
            ].map(item => {
              const active = formType === item.type && currentPage !== "vouchers-all";
              const activeColor = active ? item.color : "text-muted-foreground hover:text-foreground";

              return (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => { selectVoucherType(item.type as VoucherType); setPage(voucherTypeToPage(item.type as VoucherType)); }}
                  className={`px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 cursor-pointer ${activeColor}`}
                >
                  <span>{item.label}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded tabular-nums font-medium ${active ? "bg-black/20 text-white" : "bg-card border border-border text-muted-foreground"}`}>
                    {item.keyBadge}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setPage("vouchers-all")}
              className={`px-3 py-1.5 rounded-md transition-colors capitalize flex items-center gap-1.5 cursor-pointer ${currentPage === "vouchers-all" ? "bg-primary text-primary-foreground font-semibold" : "text-muted-foreground hover:text-foreground"}`}
            >
              <span>All Vouchers</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded tabular-nums font-medium ${currentPage === "vouchers-all" ? "bg-black/20 text-white" : "bg-card border border-border text-muted-foreground"}`}>
                Alt+V / Ctrl+5
              </span>
            </button>
          </div>
        </div>

        {/* Direct Voucher Entry Form */}
        {activeCompanyId === "all" ? (
          <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs tabular-nums text-amber-700 dark:text-amber-400">
            <div className="flex items-center gap-2 font-bold">
              <Lock size={16} /> READ-ONLY DISPLAY MODE (ALL COMPANIES)
            </div>
            <div className="text-[11px] opacity-90">
              Vouchers cannot be created or posted in All Companies combined view. Switch to a specific company branch to post transactions.
            </div>
          </div>
        ) : (
        <form onSubmit={handleSaveVoucher} className="space-y-4 text-xs font-sans pt-1">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">Voucher Type</label>
              <Select
                value={formType}
                onChange={e => {
                  const nextType = e.target.value as VoucherType;
                  selectVoucherType(nextType);
                  setPage(voucherTypeToPage(nextType));
                }}
                className="w-full px-3.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="payment">PAYMENT VOUCHER (DISBURSAL) [F5 / CTRL+1]</option>
                <option value="receipt">RECEIPT VOUCHER (COLLECTION) [F6 / CTRL+2]</option>
                <option value="contra">CONTRA VOUCHER (INTERNAL TRANSFER) [F4 / CTRL+3]</option>
                <option value="usd_contra">USD CONTRA VOUCHER (USD BANK / CASH TRANSFER) [CTRL+6]</option>
                <option value="journal">JOURNAL VOUCHER (ADJUSTMENT) [F7 / CTRL+4]</option>
              </Select>
            </div>

            <div>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">Voucher Date</label>
              <DDMMYYYYDateInput
                value={formDate}
                onChange={setFormDate}
                className="w-full px-3.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
              />
            </div>

            {isUsdContraMode && (
              <div>
                <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">Transfer Mode</label>
                <Select
                  value={formMode}
                  onChange={e => setFormMode(e.target.value as Voucher["mode"])}
                  className="w-full px-3.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="bank">USD Bank Transfer</option>
                  <option value="cash">USD Cash Deposit / Withdrawal</option>
                  <option value="online">Online / SWIFT FX Transfer</option>
                  <option value="cheque">USD Cheque</option>
                </Select>
              </div>
            )}
          </div>

          {masterLedgers.length === 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs">
              <div>
                <span className="font-bold">No ledgers created in Master Data yet.</span>{" "}
                Only ledgers created in Master Data → Accounts → Ledgers (finance, bank, cash, customer, supplier, fees structure, etc.) appear in voucher dropdowns.
              </div>
              <button
                type="button"
                onClick={() => setPage("master-accounts-ledger")}
                className="shrink-0 px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-[11px] font-bold hover:opacity-90 cursor-pointer"
              >
                Create Ledger in Master Data
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-secondary/15 p-4 rounded-lg border border-border/70">
            {/* Debit Account (Dr) Dropdown */}
            <div>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold flex items-center justify-between">
                <span>Debit Account (Dr)</span>
                <span className="text-primary tabular-nums text-[9px] font-bold bg-primary/10 px-1.5 py-0.5 rounded">
                  {formType === "payment" || formType === "journal"
                    ? "• Master Ledgers (Non-Bank/Cash)"
                    : isUsdContraMode
                    ? "• Master Bank & Cash Ledgers"
                    : "• Master Bank & Cash Ledgers"}
                </span>
              </label>
              <Select
                ref={debitAccountInputRef}
                data-first-field
                value={formDebit}
                onChange={e => {
                  const val = e.target.value;
                  setFormDebit(val);
                  if (formType === "receipt") {
                    setFormMode(/\b(bank|bml|mib|hdfc|sbi|cbm)\b/i.test(val) ? "bank" : "cash");
                  }
                }}
                className="w-full px-3.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-primary/30 shadow-sm"
              >
                <option value="">
                  {debitAccountOptions.length === 0 ? "-- No created ledgers in Master Data --" : "-- Select Debit Account --"}
                </option>
                {debitAccountOptions.map((acc, i) => (
                  <option key={i} value={acc}>{acc}</option>
                ))}
              </Select>
            </div>

            {/* Credit Account (Cr) Dropdown */}
            <div>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold flex items-center justify-between">
                <span>Credit Account (Cr)</span>
                <span className="text-primary tabular-nums text-[9px] font-bold bg-primary/10 px-1.5 py-0.5 rounded">
                  {formType === "payment" || formType === "contra"
                    ? "• Master Bank & Cash Ledgers"
                    : isUsdContraMode
                    ? "• Master Bank & Cash Ledgers"
                    : "• Master Ledgers (Non-Bank/Cash)"}
                </span>
              </label>
              <Select
                value={formCredit}
                onChange={e => {
                  const val = e.target.value;
                  setFormCredit(val);
                  if (formType === "payment") {
                    setFormMode(/\b(bank|bml|mib|hdfc|sbi|cbm)\b/i.test(val) ? "bank" : "cash");
                  }
                }}
                className="w-full px-3.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-primary/30 shadow-sm"
              >
                <option value="">
                  {creditAccountOptions.length === 0 ? "-- No created ledgers in Master Data --" : "-- Select Credit Account --"}
                </option>
                {creditAccountOptions.map((acc, i) => (
                  <option key={i} value={acc}>{acc}</option>
                ))}
              </Select>
            </div>
          </div>

          {isUsdContraMode ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-lg bg-emerald-500/5 border border-emerald-500/25">
              <div>
                <label className="block text-[10px] tabular-nums text-emerald-700 dark:text-emerald-400 mb-1 font-bold flex items-center gap-1">
                  <DollarSign size={12} /> Voucher Amount (USD) <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-emerald-700 dark:text-emerald-400 tabular-nums font-bold text-xs">$</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={formUsdAmount}
                    onChange={e => setFormUsdAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full pl-8 pr-12 py-2 border border-emerald-500/35 rounded-lg bg-card text-foreground text-sm font-mono font-extrabold focus:outline-none focus:ring-2 focus:ring-emerald-500/30 shadow-sm"
                  />
                  <span className="absolute right-3 top-2.5 text-[10px] font-mono font-bold text-muted-foreground">USD</span>
                </div>
              </div>

              <div>
                <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
                  Exchange Rate (1 USD → MVR)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-[10px] font-mono font-bold text-muted-foreground">1 USD =</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={formExchangeRate}
                    onChange={e => setFormExchangeRate(e.target.value)}
                    placeholder="15.42"
                    className="w-full pl-16 pr-12 py-2 border border-border rounded-lg bg-card text-foreground text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-ring shadow-sm"
                  />
                  <span className="absolute right-3 top-2.5 text-[10px] font-mono font-bold text-primary">MVR</span>
                </div>
              </div>

              <div className="flex flex-col justify-between p-2.5 rounded-lg bg-card border border-border">
                <span className="text-[10px] tabular-nums text-muted-foreground font-bold uppercase">
                  Converted Ledger Value (MVR)
                </span>
                <div className="text-base font-mono font-extrabold text-primary tabular-nums mt-0.5">
                  MVR {usdContraCalc.mvrAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {!isUsdContraMode && (
            <div>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
                Voucher Amount (MVR) <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-muted-foreground tabular-nums font-bold text-xs">MVR</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={formAmount}
                  onChange={e => setFormAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full pl-12 pr-3.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-sm font-mono font-extrabold focus:outline-none focus:ring-2 focus:ring-ring shadow-sm"
                />
              </div>
            </div>
            )}

            <div className={isUsdContraMode ? "md:col-span-2" : ""}>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold flex items-center justify-between">
                <span>{isUsdContraMode ? "SWIFT / Bank Slip / Reference No" : "Cheque / UTR / Reference No"}</span>
                {!isUsdContraMode && outstandingInvoices.length > 0 && (
                  <span className="text-[9px] text-primary tabular-nums font-bold">
                    ({outstandingInvoices.length} Outstanding Invoices Available)
                  </span>
                )}
              </label>
              <input
                type="text"
                list="outstanding-invoices-datalist"
                value={formRefNo}
                onChange={e => {
                  const val = e.target.value;
                  setFormRefNo(val);
                  setLinkedEntryId(null);
                  const cleanVal = val.split(" ")[0].trim().toLowerCase();
                  const found = entries?.find(inv => {
                    const invNo = (inv.invoiceNo || "").toLowerCase().trim();
                    const eId = (inv.id || "").toLowerCase().trim();
                    return invNo === cleanVal || eId === cleanVal || invNo === val.toLowerCase().trim();
                  });
                  if (found) {
                    if (found.partner) {
                      if (formType === "payment") {
                        if (nonBankCashAccounts.includes(found.partner)) setFormDebit(found.partner);
                      } else if (formType === "receipt") {
                        if (nonBankCashAccounts.includes(found.partner)) setFormCredit(found.partner);
                      }
                    }
                    const invTot = found.grandTotal || (found.subTotal || 0) || ((found.quantity || 0) * (found.pricePerUnit || 0));
                    const rem = Math.max(0, invTot - getEntryCreditPaidAmount(found));
                    if (!formAmount && rem > 0) {
                      setFormAmount(String(rem));
                    }
                  }
                }}
                placeholder="Enter or select Invoice # (e.g. INV-261008-0001, BILL-001)"
                className="w-full px-3.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-ring shadow-sm"
              />
              <datalist id="outstanding-invoices-datalist">
                {outstandingInvoices.map(inv => (
                  <option 
                    key={inv.invoiceNo} 
                    value={inv.invoiceNo} 
                    label={`${inv.type}: ${inv.partner} | Bal: MVR ${fmtAmount(inv.remaining)}`} 
                  />
                ))}
              </datalist>

              {/* Matched Invoice Live Deduction Preview Card */}
              {!isUsdContraMode && matchedInvoice && (() => {
                const isSales = matchedInvoice.type === "out";
                const invTotal = matchedInvoice.grandTotal || (matchedInvoice.subTotal || 0) || ((matchedInvoice.quantity || 0) * (matchedInvoice.pricePerUnit || 0));
                const prevPaid = getEntryCreditPaidAmount(matchedInvoice);
                const currentBalance = Math.max(0, invTotal - prevPaid);
                const enteredAmt = Number(formAmount) || 0;
                const newBalanceAfter = Math.max(0, currentBalance - enteredAmt);

                return (
                  <div className={`mt-2 p-3 rounded-lg border text-xs tabular-nums shadow-xs transition-all ${
                    isSales 
                      ? "bg-primary/10 border-primary/25 text-primary" 
                      : "bg-blue-500/10 border-blue-500/30 text-blue-950 dark:text-blue-200"
                  }`}>
                    <div className="flex items-center justify-between gap-2 font-bold mb-1.5 border-b border-border/40 pb-1">
                      <span className="flex items-center gap-1.5">
                        <span>{isSales ? "Sales Invoice (Receivable)" : "Purchase Bill (Payable)"}</span>
                        <span className="underline font-bold">#{matchedInvoice.invoiceNo || matchedInvoice.id}</span>
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-background/80 border border-border text-foreground font-semibold">
                        Party: {matchedInvoice.partner || "Walk-in"}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] py-1">
                      <div>
                        <span className="text-muted-foreground block text-[9px] uppercase font-bold">Invoice Total:</span>
                        <span className="font-bold">MVR {invTotal.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground block text-[9px] uppercase font-bold">Already Paid:</span>
                        <span className="font-bold text-muted-foreground">MVR {prevPaid.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground block text-[9px] uppercase font-bold">Outstanding Balance:</span>
                        <span className="font-bold text-amber-600 dark:text-amber-400">MVR {currentBalance.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground block text-[9px] uppercase font-bold">After This Voucher:</span>
                        <span className={`font-bold ${newBalanceAfter <= 0.01 ? "text-primary" : "text-foreground"}`}>
                          {enteredAmt > 0 ? `MVR ${newBalanceAfter.toLocaleString("en-US", { minimumFractionDigits: 2 })}` : "—"}
                          {enteredAmt > 0 && newBalanceAfter <= 0.01 && " (Fully Settled)"}
                        </span>
                      </div>
                    </div>
                    <div className="mt-2 pt-1.5 border-t border-border/30 flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[10px] text-muted-foreground font-sans">
                        Amount MVR {enteredAmt > 0 ? fmtAmount(enteredAmt) : "0.00"} will be subtracted from this invoice's {isSales ? "receivable" : "payable"} balance upon posting.
                      </span>
                      {currentBalance > 0 && (
                        <button
                          type="button"
                          onClick={() => setFormAmount(String(currentBalance))}
                          className="px-2.5 py-1 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[10px] font-bold transition-all cursor-pointer shadow-xs"
                          title="Auto-fill with remaining outstanding balance"
                        >
                          Use Balance MVR {fmtAmount(currentBalance)}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          <div>
            <label className="block text-[10px] tabular-nums text-muted-foreground mb-1 font-bold">
              Narration / Ledger Remarks
            </label>
            <textarea
              rows={3}
              value={formNarration}
              onChange={e => setFormNarration(e.target.value)}
              placeholder="Enter detailed narration note for general ledger..."
              className="w-full px-3.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-ring shadow-sm"
            />
          </div>

          <div className="pt-3 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-border/60">
            <button
              type="button"
              onClick={() => {
                setFormAmount("");
                setFormUsdAmount("");
                setFormRefNo("");
                setFormNarration("");
                setLinkedEntryId(null);
                toast.info("Cleared voucher form.");
              }}
              className="w-full sm:w-auto px-4 py-2 bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded-lg text-xs tabular-nums font-bold"
            >
              Reset Form
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto px-6 py-2.5 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white rounded-lg tabular-nums text-xs font-bold flex items-center justify-center gap-2 shadow-md hover:shadow-lg transition-all"
            >
              <CircleCheck size={16} /> {submitting ? "POSTING VOUCHER..." : `POST ${formatVoucherTypeLabel(formType).toUpperCase()} VOUCHER ENTRY [CTRL + ENTER]`}
            </button>
          </div>
        </form>
        )}
      </div>

      {/* Posted Vouchers Register Table */}
      <div className="bg-card border border-border p-5 rounded-lg shadow-sm space-y-4 tabular-nums text-xs">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 border-b border-border/60 pb-3">
          <div>
            <h3 className="text-base font-bold text-foreground font-serif tracking-tight flex items-center gap-2">
              <FileText size={18} className="text-primary" /> Posted Vouchers Register
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Live general ledger journal entries ({filteredVouchers.length} records)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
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
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-2.5 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search voucher # or account..."
                className="pl-8 pr-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums focus:outline-none focus:ring-1 focus:ring-primary w-48 sm:w-64"
              />
            </div>
          </div>
        </div>

        <div className="flex gap-1.5 text-[11px] font-bold flex-wrap">
          {(["all", "payment", "receipt", "contra", "usd_contra", "journal"] as const).map(t => {
            const targetPage = t === "all" ? "vouchers-all" : voucherTypeToPage(t);
            const isActive = currentPage === targetPage || (currentPage === "vouchers-all" && registerFilter === t);
            return (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setRegisterFilter(t);
                  setPage(targetPage);
                }}
                className={`px-3 py-1 rounded-lg transition-all border ${
                  isActive
                    ? "bg-primary text-primary-foreground border-primary font-bold shadow-sm"
                    : "bg-secondary/40 text-muted-foreground border-border/60 hover:text-foreground"
                }`}
              >
                {t === "all" ? "All Vouchers (Alt+V)" : formatVoucherTypeLabel(t)}
              </button>
            );
          })}
        </div>

        {/* Table of Vouchers */}
        <div className="overflow-x-auto max-h-[70vh] overflow-y-auto border border-border/60 rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-secondary/95 backdrop-blur text-muted-foreground tabular-nums font-bold uppercase text-[10px] border-b border-border/60 sticky top-0 z-10">
              <tr>
                <th className="px-3.5 py-2.5">Date &amp; Time</th>
                <th className="px-3.5 py-2.5">Voucher #</th>
                <th className="px-3.5 py-2.5">Type</th>
                <th className="px-3.5 py-2.5">Debit Account (Dr)</th>
                <th className="px-3.5 py-2.5">Credit Account (Cr)</th>
                <th className="px-3.5 py-2.5 text-right">Amount</th>
                <th className="px-3.5 py-2.5">Mode / Ref</th>
                <th className="px-3.5 py-2.5">Narration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {filteredVouchers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-muted-foreground tabular-nums text-xs">
                    Zero voucher entries match the current register filters.
                  </td>
                </tr>
              ) : (
                filteredVouchers.map((v, i) => {
                  const usdInfo = getVoucherUsdDisplayInfo(v);
                  return (
                    <tr key={v.id || i} className="hover:bg-secondary/30 transition-colors">
                      <td className="px-3.5 py-2 whitespace-nowrap font-mono">
                        <div>{formatDDMMYYYY(v.date)}</div>
                        {formatHistoryTime(v) && (
                          <div className="text-[10.5px] font-semibold text-muted-foreground tabular-nums mt-0.5">
                            {formatHistoryTime(v)}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-2 font-mono font-bold text-primary whitespace-nowrap">{v.voucherNo}</td>
                      <td className="px-3.5 py-2 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-[10px] tabular-nums font-bold uppercase ${
                          v.type === "payment" ? "bg-red-500/10 text-red-600 border border-red-500/30" :
                          v.type === "receipt" ? "bg-primary/10 text-primary border border-primary/25" :
                          v.type === "contra" ? "bg-blue-500/10 text-blue-600 border border-blue-500/30" :
                          v.type === "usd_contra" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30" :
                          "bg-primary/10 text-primary border border-border"
                        }`}>
                          {formatVoucherTypeLabel(v.type)}
                        </span>
                      </td>
                      <td className="px-3.5 py-2 font-medium">{v.debitAccount}</td>
                      <td className="px-3.5 py-2 font-medium">{v.creditAccount}</td>
                      <td className="px-3.5 py-2 text-right font-mono font-bold text-foreground whitespace-nowrap">
                        {isUsdCurrencyVoucher(v) ? (
                          <div>
                            <div className="text-emerald-700 dark:text-emerald-400">
                              ${usdInfo.usdAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                            </div>
                            <div className="text-[10px] font-normal text-muted-foreground">
                              MVR {usdInfo.mvrAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} @ {usdInfo.exchangeRate}
                            </div>
                          </div>
                        ) : (
                          <>MVR {(v.amount || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</>
                        )}
                      </td>
                      <td className="px-3.5 py-2 tabular-nums text-[11px] text-muted-foreground uppercase">{v.mode} {v.referenceNo ? `(${v.referenceNo})` : ""}</td>
                      <td className="px-3.5 py-2 text-muted-foreground truncate max-w-xs">{v.narration || "-"}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default VouchersPage;
