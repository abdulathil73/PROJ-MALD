import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Search,
  Download,
  Save,
  Trash2,
  Plus,
  Link2,
  Unlink,
  RefreshCw,
  ArrowUpRight,
  ArrowDownLeft,
  History,
  FileText,
  Scale,
  Receipt,
  ClipboardPaste,
  Landmark,
} from "lucide-react";
import { toast } from "sonner";
import type { StockEntry, Voucher } from "../types";
import { DDMMYYYYDateInput } from "../components/SharedWidgets";
import { formatDDMMYYYY, PRECONFIGURED_COMPANIES } from "../utils/appUtils";
import { classifyMasterLedgers, useMasterLedgers } from "../utils/masterLedgers";
import {
  extractBookBankTransactions,
  generateSampleBrsCsv,
  inferBankOnlyCategory,
  parseBankStatementCsvText,
  reconcileBankStatement,
  type BrsStatementRow,
} from "../utils/brsEngine";
import { Select } from "../components/SearchableSelect";
import { sortHistoryNewestFirst } from "../utils/historySortUtils";

interface BrsHistoryItem {
  id: string;
  title: string;
  bankAccount: string;
  currency: "MVR" | "USD";
  periodFrom: string;
  periodTo: string;
  fileName: string;
  openingBalance: number | null;
  closingBalance: number | null;
  bankTotalIn: number;
  bankTotalOut: number;
  bookTotalIn: number;
  bookTotalOut: number;
  netDifference: number;
  matchedCount: number;
  mismatchCount: number;
  missingInBooksCount: number;
  missingInBankCount: number;
  status: string;
  statementRows: BrsStatementRow[];
  notes?: string;
  createdAt?: string;
}

type BrsViewTab = "issues" | "matched" | "statement" | "books" | "history";

function formatMoney(amount: number, currency: "MVR" | "USD", signed = false): string {
  const num = Number(amount) || 0;
  const abs = Math.abs(num).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const prefix = currency === "USD" ? "$" : "MVR ";
  const sign = num < -0.004 ? "-" : signed && num > 0.004 ? "+" : "";
  return `${sign}${prefix}${abs}`;
}

export default function BrsPage({
  entries = [],
  vouchers = [],
  activeCompanyId = "city_sales",
  setPage,
  setActiveEditRecord,
}: {
  entries?: StockEntry[];
  vouchers?: Voucher[];
  activeCompanyId?: string;
  setPage?: (p: string) => void;
  setActiveEditRecord?: (rec: any) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Uploaded statement state
  const [statementRows, setStatementRows] = useState<BrsStatementRow[]>([]);
  const [fileName, setFileName] = useState<string>("");
  const [bankNameDetected, setBankNameDetected] = useState<string>("");
  const [accountNoDetected, setAccountNoDetected] = useState<string>("");
  const [extractionMethod, setExtractionMethod] = useState<string>("");
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [statementOpeningBalance, setStatementOpeningBalance] = useState<string>("");
  const [statementClosingBalance, setStatementClosingBalance] = useState<string>("");
  const [bookOpeningBalance, setBookOpeningBalance] = useState<string>("");

  // Filters & matching controls
  const [selectedBankAccount, setSelectedBankAccount] = useState<string>("all");
  const [currency, setCurrency] = useState<"MVR" | "USD">("MVR");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [dateToleranceDays, setDateToleranceDays] = useState<number>(3);
  const [amountTolerance, setAmountTolerance] = useState<number>(0.01);
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Manual links & UI state
  const [manualLinks, setManualLinks] = useState<Array<{ bankId: string; bookId: string }>>([]);
  const [linkingBankId, setLinkingBankId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<BrsViewTab>("issues");
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Paste & manual row modals/drawers
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [showAddRowForm, setShowAddRowForm] = useState(false);
  const [newRowDate, setNewRowDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [newRowDesc, setNewRowDesc] = useState("");
  const [newRowRef, setNewRowRef] = useState("");
  const [newRowDir, setNewRowDir] = useState<"inflow" | "outflow">("inflow");
  const [newRowAmount, setNewRowAmount] = useState("");

  // Saved BRS history
  const [history, setHistory] = useState<BrsHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [brsNotes, setBrsNotes] = useState("");

  const activeCompany = useMemo(
    () => PRECONFIGURED_COMPANIES.find((c) => c.id === activeCompanyId),
    [activeCompanyId]
  );

  // Strictly list ONLY bank ledgers created in Master Data → Accounts → Ledgers
  const { ledgers: masterLedgers } = useMasterLedgers(activeCompanyId);
  const classifiedLedgers = useMemo(() => classifyMasterLedgers(masterLedgers), [masterLedgers]);
  const bankAccountOptions = useMemo(() => classifiedLedgers.bankOnlyNames, [classifiedLedgers]);

  useEffect(() => {
    if (selectedBankAccount !== "all" && !bankAccountOptions.includes(selectedBankAccount)) {
      setSelectedBankAccount("all");
    }
  }, [bankAccountOptions, selectedBankAccount]);

  // Load saved BRS history for active company
  const fetchHistory = async () => {
    if (activeCompanyId === "all") {
      setHistory([]);
      return;
    }
    try {
      setLoadingHistory(true);
      const res = await fetch("/api/brs/history", {
        headers: { "X-Company-Id": activeCompanyId },
      });
      if (res.ok) {
        const data = await res.json();
        setHistory(Array.isArray(data) ? sortHistoryNewestFirst(data) : []);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, [activeCompanyId]);

  // Extract bank-touching book transactions from ERP reports (Sales, Purchases, Vouchers)
  const bookRows = useMemo(
    () =>
      extractBookBankTransactions({
        entries,
        vouchers,
        bankAccount: selectedBankAccount,
        currency,
        dateFrom,
        dateTo,
      }),
    [entries, vouchers, selectedBankAccount, currency, dateFrom, dateTo]
  );

  // Filter statement rows by selected date range as well
  const filteredStatementRows = useMemo(() => {
    return statementRows.filter((r) => {
      if (dateFrom && r.date && r.date < dateFrom) return false;
      if (dateTo && r.date && r.date > dateTo) return false;
      return true;
    });
  }, [statementRows, dateFrom, dateTo]);

  // Live BRS reconciliation calculation
  const reconciliation = useMemo(() => {
    const parsedOpen = statementOpeningBalance.trim() !== "" && Number.isFinite(Number(statementOpeningBalance))
      ? Number(statementOpeningBalance)
      : null;
    const parsedClose = statementClosingBalance.trim() !== "" && Number.isFinite(Number(statementClosingBalance))
      ? Number(statementClosingBalance)
      : null;
    const parsedBookOpen = bookOpeningBalance.trim() !== "" && Number.isFinite(Number(bookOpeningBalance))
      ? Number(bookOpeningBalance)
      : 0;

    return reconcileBankStatement({
      bankRows: filteredStatementRows,
      bookRows,
      currency,
      dateToleranceDays,
      amountTolerance,
      manualLinks,
      statementOpeningBalance: parsedOpen,
      statementClosingBalance: parsedClose,
      bookOpeningBalance: parsedBookOpen,
    });
  }, [
    filteredStatementRows,
    bookRows,
    currency,
    dateToleranceDays,
    amountTolerance,
    manualLinks,
    statementOpeningBalance,
    statementClosingBalance,
    bookOpeningBalance,
  ]);

  const applyParsedStatement = (data: {
    fileName?: string;
    rows?: BrsStatementRow[];
    metadata?: {
      bankName?: string;
      accountNo?: string;
      currency?: "MVR" | "USD";
      periodFrom?: string;
      periodTo?: string;
      openingBalance?: number | null;
      closingBalance?: number | null;
      extractionMethod?: string;
      warnings?: string[];
    };
  }) => {
    const rows = Array.isArray(data.rows) ? data.rows : [];
    const meta = data.metadata || {};

    setStatementRows(rows);
    setFileName(data.fileName || "bank-statement");
    setBankNameDetected(meta.bankName || "");
    setAccountNoDetected(meta.accountNo || "");
    setExtractionMethod(meta.extractionMethod || "");
    setParseWarnings(Array.isArray(meta.warnings) ? meta.warnings : []);
    setManualLinks([]);
    setLinkingBankId(null);

    if (meta.currency === "USD" || meta.currency === "MVR") {
      setCurrency(meta.currency);
    }
    if (meta.periodFrom) setDateFrom(meta.periodFrom);
    if (meta.periodTo) setDateTo(meta.periodTo);
    setStatementOpeningBalance(
      meta.openingBalance !== null && meta.openingBalance !== undefined ? String(meta.openingBalance) : ""
    );
    setStatementClosingBalance(
      meta.closingBalance !== null && meta.closingBalance !== undefined ? String(meta.closingBalance) : ""
    );

    if (rows.length === 0) {
      toast.error(meta.warnings?.[0] || "No bank transactions could be extracted from this file.");
    } else {
      setActiveTab("issues");
      toast.success(`Imported ${rows.length} bank statement transaction${rows.length === 1 ? "" : "s"} (${meta.currency || "MVR"}).`);
    }
  };

  const handleFileUpload = async (file: File) => {
    if (!file) return;
    setUploading(true);
    try {
      const lower = file.name.toLowerCase();
      // Fast local preview + server parse
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/brs/parse", {
        method: "POST",
        headers: { "X-Company-Id": activeCompanyId },
        body: formData,
      });

      if (res.ok) {
        const data = await res.json();
        applyParsedStatement(data);
        return;
      }

      // If CSV/TXT and backend returned an error or is offline, fall back to client-side CSV parser
      if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt")) {
        const text = await file.text();
        const localParsed = parseBankStatementCsvText(text);
        applyParsedStatement({ fileName: file.name, ...localParsed });
        return;
      }

      const errBody = await res.json().catch(() => ({}));
      toast.error(errBody?.error || "Failed to parse uploaded bank statement.");
    } catch (err: any) {
      // Client-side CSV fallback on network error
      if (/\.(csv|tsv|txt)$/i.test(file.name)) {
        const text = await file.text();
        const localParsed = parseBankStatementCsvText(text);
        applyParsedStatement({ fileName: file.name, ...localParsed });
      } else {
        toast.error(err?.message || "Failed to upload bank statement.");
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleParsePastedText = () => {
    if (!pasteText.trim()) {
      toast.error("Paste bank statement CSV or tabular text first.");
      return;
    }
    const parsed = parseBankStatementCsvText(pasteText);
    applyParsedStatement({ fileName: "pasted-bank-statement.csv", ...parsed });
    if (parsed.rows.length > 0) {
      setShowPasteBox(false);
      setPasteText("");
    }
  };

  const handleDownloadSampleCsv = () => {
    const csv = generateSampleBrsCsv();
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sample-bank-statement-brs.csv";
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Downloaded sample BRS CSV template.");
  };

  const handleAddManualStatementRow = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(newRowAmount);
    if (!newRowDate || !Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a valid date and positive amount.");
      return;
    }
    const desc = newRowDesc.trim() || (newRowDir === "inflow" ? "Manual Bank Credit" : "Manual Bank Debit");
    const row: BrsStatementRow = {
      id: `manual_bank_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      date: newRowDate,
      description: desc,
      reference: newRowRef.trim(),
      debit: newRowDir === "outflow" ? Math.round(amt * 100) / 100 : 0,
      credit: newRowDir === "inflow" ? Math.round(amt * 100) / 100 : 0,
      direction: newRowDir,
      amount: Math.round(amt * 100) / 100,
      balance: null,
      currency,
      inferredCategory: inferBankOnlyCategory(desc, newRowDir),
    };
    setStatementRows((prev) => [...prev, row].sort((a, b) => a.date.localeCompare(b.date)));
    if (!fileName) setFileName("Manual Bank Statement");
    setNewRowDesc("");
    setNewRowRef("");
    setNewRowAmount("");
    setShowAddRowForm(false);
    toast.success("Added row to bank statement.");
  };

  const handleDeleteStatementRow = (id: string) => {
    setStatementRows((prev) => prev.filter((r) => r.id !== id));
    setManualLinks((prev) => prev.filter((l) => l.bankId !== id));
  };

  const handleCreateManualLink = (bankId: string, bookId: string) => {
    setManualLinks((prev) => [...prev.filter((l) => l.bankId !== bankId && l.bookId !== bookId), { bankId, bookId }]);
    setLinkingBankId(null);
    toast.success("Manually linked bank statement entry to report entry.");
  };

  const handleUnlinkPair = (bankId: string, bookId: string) => {
    setManualLinks((prev) => prev.filter((l) => !(l.bankId === bankId && l.bookId === bookId)));
    toast.info("Removed manual link.");
  };

  const handlePostMissingVoucher = (row: BrsStatementRow) => {
    if (!setPage || !setActiveEditRecord) {
      toast.info("Go to Accounts Vouchers to record this transaction.");
      return;
    }
    const isDeposit = row.direction === "inflow";
    const preferredBank =
      selectedBankAccount !== "all"
        ? selectedBankAccount
        : currency === "USD"
        ? bankAccountOptions.find((a) => /\busd\b/i.test(a)) || bankAccountOptions[0] || ""
        : bankAccountOptions.find((a) => !/\busd\b/i.test(a)) || bankAccountOptions[0] || "";

    if (currency === "USD") {
      const usdCounter =
        classifiedLedgers.bankAndCashNames.find((a) => a !== preferredBank && /\busd\b/i.test(a)) ||
        classifiedLedgers.bankAndCashNames.find((a) => a !== preferredBank) ||
        "";
      setActiveEditRecord({
        source: "brs-missing",
        type: "usd_contra",
        date: row.date,
        debitAccount: isDeposit ? preferredBank : usdCounter,
        creditAccount: isDeposit ? usdCounter : preferredBank,
        usdAmount: row.amount,
        mode: "bank",
        referenceNo: row.reference || "",
        narration: `BRS Adjustment: ${row.description}`,
      });
      setPage("vouchers-usd-contra");
      toast.info("Prefilled USD Contra Voucher from BRS missing bank row.");
      return;
    }

    const voucherType = isDeposit ? "receipt" : "payment";
    const nonBank = classifiedLedgers.nonBankCashNames;
    const counterAccount =
      row.inferredCategory === "bank_charges"
        ? nonBank.find((a) => /charge|fee|commission|bank/i.test(a)) || nonBank[0] || ""
        : row.inferredCategory === "bank_interest"
        ? nonBank.find((a) => /interest|income/i.test(a)) || nonBank[0] || ""
        : isDeposit
        ? nonBank.find((a) => /sales|income|customer|debtor/i.test(a)) || nonBank[0] || ""
        : nonBank.find((a) => /expense|maintenance|supplier|creditor|fee/i.test(a)) || nonBank[0] || "";

    setActiveEditRecord({
      source: "brs-missing",
      type: voucherType,
      date: row.date,
      debitAccount: isDeposit ? preferredBank : counterAccount,
      creditAccount: isDeposit ? counterAccount : preferredBank,
      amount: row.amount,
      mode: "bank",
      referenceNo: row.reference || "",
      narration: `BRS Adjustment: ${row.description}`,
    });
    setPage(isDeposit ? "vouchers-receipt" : "vouchers-payment");
    toast.info(`Prefilled ${isDeposit ? "Receipt" : "Payment"} Voucher from BRS missing bank row.`);
  };

  const handleSaveSnapshot = async () => {
    if (activeCompanyId === "all") {
      toast.error("Switch to a specific company branch to save a BRS snapshot.");
      return;
    }
    if (statementRows.length === 0) {
      toast.error("Upload a bank statement before saving a BRS snapshot.");
      return;
    }
    try {
      setSaving(true);
      const { summary } = reconciliation;
      const payload = {
        title: `${bankNameDetected || (selectedBankAccount === "all" ? "Bank Statement" : selectedBankAccount)} (${formatDDMMYYYY(dateFrom || "All")} – ${formatDDMMYYYY(dateTo || "All")})`,
        bankAccount: selectedBankAccount === "all" ? bankNameDetected || "All Bank Accounts" : selectedBankAccount,
        currency,
        periodFrom: dateFrom,
        periodTo: dateTo,
        fileName,
        openingBalance: summary.statementOpeningBalance,
        closingBalance: summary.statementClosingBalance,
        bankTotalIn: summary.bankTotalInflow,
        bankTotalOut: summary.bankTotalOutflow,
        bookTotalIn: summary.bookTotalInflow,
        bookTotalOut: summary.bookTotalOutflow,
        netDifference: summary.netMovementDifference,
        matchedCount: summary.matchedCount,
        mismatchCount: summary.mismatchCount,
        missingInBooksCount: summary.missingInBooksCount,
        missingInBankCount: summary.missingInBankCount,
        status: summary.isTallied ? "tallied" : "mismatch",
        statementRows,
        reconciliationResult: {
          summary: reconciliation.summary,
          functionSummary: reconciliation.functionSummary,
        },
        notes: brsNotes,
      };

      const res = await fetch("/api/brs/history", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || "Failed to save BRS snapshot.");
      }
      toast.success("BRS reconciliation snapshot saved to database.");
      fetchHistory();
    } catch (err: any) {
      toast.error(err?.message || "Could not save BRS snapshot.");
    } finally {
      setSaving(false);
    }
  };

  const handleLoadHistoryItem = (item: BrsHistoryItem) => {
    setStatementRows(Array.isArray(item.statementRows) ? item.statementRows : []);
    setFileName(item.fileName || item.title);
    setBankNameDetected(item.bankAccount || "");
    setCurrency(item.currency === "USD" ? "USD" : "MVR");
    setDateFrom(item.periodFrom || "");
    setDateTo(item.periodTo || "");
    setStatementOpeningBalance(item.openingBalance !== null && item.openingBalance !== undefined ? String(item.openingBalance) : "");
    setStatementClosingBalance(item.closingBalance !== null && item.closingBalance !== undefined ? String(item.closingBalance) : "");
    setBrsNotes(item.notes || "");
    setManualLinks([]);
    setActiveTab("issues");
    toast.success(`Loaded saved BRS: ${item.title}`);
  };

  const handleDeleteHistoryItem = async (id: string) => {
    try {
      const res = await fetch(`/api/brs/history/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "X-Company-Id": activeCompanyId },
      });
      if (res.ok) {
        setHistory((prev) => prev.filter((h) => h.id !== id));
        toast.success("Deleted BRS snapshot.");
      }
    } catch {
      toast.error("Failed to delete BRS snapshot.");
    }
  };

  const handleExportDiscrepanciesCsv = () => {
    const csvEscape = (val: unknown) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const lines: string[] = [
      ["Category", "Date", "Function / Source", "Reference", "Description", "Bank Amount", "Our Report Amount", "Difference (Bank - Report)", "Notes"].join(","),
    ];

    reconciliation.amountMismatches.forEach((mm) => {
      lines.push(
        [
          "AMOUNT MISMATCH",
          formatDDMMYYYY(mm.bankRow.date),
          mm.bookRow.functionLabel,
          mm.bankRow.reference || mm.bookRow.reference,
          `${mm.bankRow.description} | Report: ${mm.bookRow.description}`,
          mm.bankAmount.toFixed(2),
          mm.bookAmount.toFixed(2),
          mm.difference.toFixed(2),
          mm.reason,
        ]
          .map(csvEscape)
          .join(",")
      );
    });

    reconciliation.missingInBooks.forEach((row) => {
      lines.push(
        [
          "MISSING IN OUR REPORTS",
          formatDDMMYYYY(row.date),
          row.direction === "inflow" ? "Bank Deposit (Unrecorded)" : "Bank Withdrawal (Unrecorded)",
          row.reference,
          row.description,
          row.amount.toFixed(2),
          "0.00",
          (row.direction === "inflow" ? row.amount : -row.amount).toFixed(2),
          "Present on Bank Statement, missing from ERP reports/vouchers",
        ]
          .map(csvEscape)
          .join(",")
      );
    });

    reconciliation.missingInBank.forEach((row) => {
      lines.push(
        [
          "MISSING IN BANK STATEMENT",
          formatDDMMYYYY(row.date),
          row.functionLabel,
          row.reference,
          row.description,
          "0.00",
          row.amount.toFixed(2),
          (row.direction === "inflow" ? -row.amount : row.amount).toFixed(2),
          row.direction === "inflow"
            ? "Recorded in our reports, not yet credited in bank statement"
            : "Recorded in our reports, cheque/payment not yet cleared in bank",
        ]
          .map(csvEscape)
          .join(",")
      );
    });

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BRS-Discrepancies-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Exported BRS discrepancies CSV.");
  };

  const handleExportPdf = async () => {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const { summary, functionSummary, amountMismatches, missingInBooks, missingInBank } = reconciliation;
    const companyName = activeCompany?.name || "RJ Group of Companies";
    let y = 14;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text(`${companyName} — Bank Reconciliation Statement (BRS)`, 14, y);
    y += 6;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(
      `Bank: ${selectedBankAccount === "all" ? bankNameDetected || "All Bank Accounts" : selectedBankAccount}  |  Currency: ${currency}  |  Period: ${dateFrom ? formatDDMMYYYY(dateFrom) : "Start"} to ${dateTo ? formatDDMMYYYY(dateTo) : "End"}`,
      14,
      y
    );
    y += 5;
    doc.text(
      `Status: ${summary.isTallied ? "TALLIED" : "MISMATCH DETECTED"}  |  Net Variance (Bank - Books): ${formatMoney(summary.netMovementDifference, currency, true)}  |  Matched: ${summary.matchedCount}  |  Mismatches: ${summary.mismatchCount}  |  Missing in Reports: ${summary.missingInBooksCount}  |  Missing in Bank: ${summary.missingInBankCount}`,
      14,
      y
    );
    y += 8;

    // Function-wise tally table
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text("Function-Wise Tally Summary", 14, y);
    y += 5;
    doc.setFontSize(8);
    doc.text("Function", 14, y);
    doc.text("Our Reports", 102, y, { align: "right" });
    doc.text("Bank Statement", 136, y, { align: "right" });
    doc.text("Difference", 168, y, { align: "right" });
    doc.text("Status", 196, y, { align: "right" });
    y += 2;
    doc.line(14, y, 196, y);
    y += 4;
    doc.setFont("helvetica", "normal");

    for (const fn of functionSummary) {
      if (y > 272) {
        doc.addPage();
        y = 16;
      }
      doc.text(fn.functionLabel.slice(0, 44), 14, y);
      doc.text(formatMoney(fn.bookTotal, currency), 102, y, { align: "right" });
      doc.text(formatMoney(fn.bankMatchedTotal, currency), 136, y, { align: "right" });
      doc.text(formatMoney(fn.netDifference, currency, true), 168, y, { align: "right" });
      doc.text(fn.status.replace(/_/g, " ").toUpperCase(), 196, y, { align: "right" });
      y += 5;
    }

    const addSection = (title: string, rowsToPrint: string[][]) => {
      if (rowsToPrint.length === 0) return;
      y += 5;
      if (y > 265) {
        doc.addPage();
        y = 16;
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text(title, 14, y);
      y += 5;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      for (const cols of rowsToPrint) {
        if (y > 276) {
          doc.addPage();
          y = 16;
        }
        doc.text(cols[0], 14, y);
        doc.text(cols[1].slice(0, 52), 36, y);
        doc.text(cols[2], 196, y, { align: "right" });
        y += 4.8;
      }
    };

    addSection(
      `Amount Mismatches (${amountMismatches.length})`,
      amountMismatches.map((m) => [
        formatDDMMYYYY(m.bankRow.date),
        `${m.bookRow.functionLabel}: ${m.bankRow.description}`,
        `Bank ${formatMoney(m.bankAmount, currency)} vs Rep ${formatMoney(m.bookAmount, currency)} (${formatMoney(m.difference, currency, true)})`,
      ])
    );

    addSection(
      `Missing in Our Reports — On Bank Statement Only (${missingInBooks.length})`,
      missingInBooks.map((r) => [
        formatDDMMYYYY(r.date),
        `${r.direction === "inflow" ? "[+IN]" : "[-OUT]"} ${r.description}${r.reference ? ` (${r.reference})` : ""}`,
        formatMoney(r.amount, currency),
      ])
    );

    addSection(
      `Missing in Bank Statement — In Our Reports Only (${missingInBank.length})`,
      missingInBank.map((r) => [
        formatDDMMYYYY(r.date),
        `${r.functionLabel}: ${r.description}`,
        formatMoney(r.amount, currency),
      ])
    );

    doc.save(`BRS-Tally-Report-${new Date().toISOString().split("T")[0]}.pdf`);
    toast.success("Downloaded BRS Tally PDF Report.");
  };

  // Search filtering for tables
  const q = searchQuery.trim().toLowerCase();
  const matchesSearch = (...fields: Array<string | number | null | undefined>) => {
    if (!q) return true;
    return fields.some((f) => String(f ?? "").toLowerCase().includes(q));
  };

  const filteredMismatches = reconciliation.amountMismatches.filter((m) =>
    matchesSearch(m.bankRow.description, m.bankRow.reference, m.bookRow.description, m.bookRow.reference, m.bookRow.functionLabel, m.bankRow.date)
  );
  const filteredMissingInBooks = reconciliation.missingInBooks.filter((r) =>
    matchesSearch(r.description, r.reference, r.date, r.amount)
  );
  const filteredMissingInBank = reconciliation.missingInBank.filter((r) =>
    matchesSearch(r.description, r.reference, r.party, r.functionLabel, r.date, r.amount)
  );
  const filteredMatched = reconciliation.matched.filter((m) =>
    matchesSearch(m.bankRow.description, m.bankRow.reference, m.bookRow.description, m.bookRow.reference, m.bookRow.functionLabel, m.bankRow.date)
  );
  const filteredStatementTable = filteredStatementRows.filter((r) =>
    matchesSearch(r.description, r.reference, r.date, r.amount)
  );
  const filteredBookTable = bookRows.filter((r) =>
    matchesSearch(r.description, r.reference, r.party, r.functionLabel, r.date, r.amount)
  );

  const totalIssuesCount =
    reconciliation.amountMismatches.length +
    reconciliation.missingInBooks.length +
    reconciliation.missingInBank.length;

  const { summary } = reconciliation;

  return (
    <div className="space-y-5">
      {/* Header & Quick Actions */}
      <div className="bg-card border border-border rounded-xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-border/70">
          <div>
            <h2 className="text-lg font-bold text-foreground font-serif tracking-tight flex items-center gap-2">
              <Scale size={20} className="text-primary" />
              Bank Reconciliation Statement (BRS)
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Upload your bank statement (CSV, PDF, or Image) to compare against our Sales, Purchase, and Voucher reports, inspect function-wise tally totals, and pinpoint every difference or missing entry.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadSampleCsv}
              className="px-3 py-1.5 rounded-lg border border-border bg-secondary/40 hover:bg-secondary text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet size={14} /> Sample CSV
            </button>
            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="px-3 py-1.5 rounded-lg border border-border bg-secondary/40 hover:bg-secondary text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ClipboardPaste size={14} /> Paste Statement
            </button>
            {statementRows.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleExportDiscrepanciesCsv}
                  className="px-3 py-1.5 rounded-lg border border-border bg-secondary/40 hover:bg-secondary text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download size={14} /> Discrepancies CSV
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  className="px-3 py-1.5 rounded-lg border border-border bg-secondary/40 hover:bg-secondary text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText size={14} /> Export PDF
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveSnapshot}
                  className="px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground hover:opacity-95 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Save size={14} /> {saving ? "Saving..." : "Save BRS"}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Upload Dropzone + Configuration Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Upload Dropzone */}
          <div className="xl:col-span-5">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleFileUpload(f);
              }}
              onClick={() => !uploading && fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl p-5 text-center transition-all cursor-pointer h-full flex flex-col items-center justify-center gap-2 ${
                isDragging
                  ? "border-primary bg-primary/10"
                  : statementRows.length > 0
                  ? "border-emerald-500/40 bg-emerald-500/5 hover:border-primary/60"
                  : "border-border hover:border-primary/60 bg-secondary/20"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.tsv,.txt,.pdf,.jpg,.jpeg,.png,.webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileUpload(f);
                }}
              />
              {uploading ? (
                <>
                  <RefreshCw size={24} className="text-primary animate-spin" />
                  <div className="text-xs font-bold text-foreground">Extracting bank statement transactions...</div>
                  <div className="text-[11px] text-muted-foreground">Parsing dates, debits, credits & references</div>
                </>
              ) : (
                <>
                  <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                    <Upload size={20} />
                  </div>
                  <div className="text-xs font-bold text-foreground">
                    {fileName ? `Loaded: ${fileName}` : "Drop Bank Statement Here or Click to Upload"}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Supports <strong>CSV, TSV, PDF, JPG, PNG</strong> (BML, MIB, HDFC, SBI & custom bank statements)
                  </div>
                  {statementRows.length > 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                        {statementRows.length} Bank Rows Loaded
                      </span>
                      {bankNameDetected && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-secondary text-foreground border border-border">
                          {bankNameDetected}
                        </span>
                      )}
                      {accountNoDetected && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-secondary text-muted-foreground border border-border">
                          A/C: {accountNoDetected}
                        </span>
                      )}
                      {extractionMethod && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] uppercase font-mono bg-primary/10 text-primary">
                          {extractionMethod}
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Reconciliation Filters & Balances */}
          <div className="xl:col-span-7 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 bg-secondary/15 border border-border/70 rounded-xl p-4">
            <div>
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                Compare Against Bank Account
              </label>
              <Select
                value={selectedBankAccount}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedBankAccount(val);
                  if (/\busd\b/i.test(val)) setCurrency("USD");
                }}
                className="w-full px-2.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/30"
              >
                <option value="all">All Bank Accounts (Combined Reports)</option>
                {bankAccountOptions.map((acc) => (
                  <option key={acc} value={acc}>
                    {acc}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                Statement Currency
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {(["MVR", "USD"] as const).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => setCurrency(cur)}
                    className={`py-2 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                      currency === cur
                        ? "bg-primary text-primary-foreground border-primary shadow-sm"
                        : "bg-card text-muted-foreground border-border hover:text-foreground"
                    }`}
                  >
                    {cur === "MVR" ? "MVR" : "$ USD"}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                Date Match Window
              </label>
              <Select
                value={dateToleranceDays}
                onChange={(e) => setDateToleranceDays(Number(e.target.value))}
                className="w-full px-2.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/30"
              >
                <option value={0}>Exact Date Only (0 days)</option>
                <option value={1}>± 1 Day Clearance Window</option>
                <option value={3}>± 3 Days Clearance Window</option>
                <option value={7}>± 7 Days Clearance Window</option>
              </Select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                Period From (dd/mm/yyyy)
              </label>
              <DDMMYYYYDateInput
                value={dateFrom}
                onChange={(val) => setDateFrom(val)}
                className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                Period To (dd/mm/yyyy)
              </label>
              <DDMMYYYYDateInput
                value={dateTo}
                onChange={(val) => setDateTo(val)}
                className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                Amount Tolerance
              </label>
              <Select
                value={amountTolerance}
                onChange={(e) => setAmountTolerance(Number(e.target.value))}
                className="w-full px-2.5 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/30"
              >
                <option value={0.01}>Exact Amount (±0.01)</option>
                <option value={0.5}>Rounding (±0.50)</option>
                <option value={1}>Rounding (±1.00)</option>
              </Select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                Statement Opening Bal ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                value={statementOpeningBalance}
                onChange={(e) => setStatementOpeningBalance(e.target.value)}
                placeholder="Auto-detected"
                className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">
                Statement Closing Bal ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                value={statementClosingBalance}
                onChange={(e) => setStatementClosingBalance(e.target.value)}
                placeholder="Auto-detected"
                className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono"
              />
            </div>

            <div className="flex items-end gap-2">
              {(dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom("");
                    setDateTo("");
                  }}
                  className="px-2.5 py-2 rounded-lg border border-border bg-card hover:bg-secondary text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer flex-1"
                >
                  All Dates
                </button>
              )}
              {statementRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setStatementRows([]);
                    setFileName("");
                    setBankNameDetected("");
                    setAccountNoDetected("");
                    setParseWarnings([]);
                    setStatementOpeningBalance("");
                    setStatementClosingBalance("");
                    setManualLinks([]);
                  }}
                  className="px-2.5 py-2 rounded-lg border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-[11px] font-bold text-red-600 dark:text-red-400 cursor-pointer flex-1"
                >
                  Clear BRS
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Paste Statement Drawer */}
        {showPasteBox && (
          <div className="bg-secondary/20 border border-border rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground">
                Paste Bank Statement CSV / Tab-Separated Rows
              </span>
              <button
                type="button"
                onClick={() => setShowPasteBox(false)}
                className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Close
              </button>
            </div>
            <textarea
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={"Date,Description,Reference,Debit,Credit,Balance\n02/12/2026,POS Sales Settlement,INV-1001,,12500.00,62500.00\n03/12/2026,Supplier Transfer,PAY-2026-0001,8400.00,,54100.00"}
              className="w-full p-3 rounded-lg border border-border bg-input-background text-foreground text-xs font-mono focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasteText(generateSampleBrsCsv())}
                className="px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-semibold text-foreground cursor-pointer"
              >
                Load Sample Data
              </button>
              <button
                type="button"
                onClick={handleParsePastedText}
                className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold cursor-pointer"
              >
                Parse & Reconcile
              </button>
            </div>
          </div>
        )}

        {parseWarnings.length > 0 && (
          <div className="bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 rounded-lg px-3.5 py-2 text-xs flex items-start gap-2">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <div>{parseWarnings.join(" ")}</div>
          </div>
        )}
      </div>

      {/* Tally Status Banner */}
      {statementRows.length > 0 ? (
        <div
          className={`rounded-xl p-4 border flex flex-col md:flex-row md:items-center justify-between gap-3 ${
            summary.isTallied
              ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-900 dark:text-emerald-200"
              : "bg-red-500/10 border-red-500/35 text-red-900 dark:text-red-200"
          }`}
        >
          <div className="flex items-start gap-3">
            {summary.isTallied ? (
              <CheckCircle2 size={24} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle size={24} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            )}
            <div>
              <div className="text-sm font-extrabold tracking-tight uppercase">
                {summary.isTallied
                  ? "TALLIED — Bank Statement Matches Our Reports (0.00 Difference)"
                  : `MISMATCH DETECTED — Net Difference: ${formatMoney(summary.netMovementDifference, currency, true)}`}
              </div>
              <div className="text-xs opacity-90 mt-0.5">
                Matched <strong>{summary.matchedCount}</strong> transactions ({summary.matchRatePct}%).{" "}
                {!summary.isTallied && (
                  <>
                    Found <strong>{summary.mismatchCount}</strong> amount mismatch{summary.mismatchCount === 1 ? "" : "es"},{" "}
                    <strong>{summary.missingInBooksCount}</strong> missing in our reports, and{" "}
                    <strong>{summary.missingInBankCount}</strong> missing in bank statement.
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-background/80 border border-current/20">
              Match Rate: {summary.matchRatePct}%
            </span>
          </div>
        </div>
      ) : (
        <div className="rounded-xl p-4 border border-border bg-secondary/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <Landmark size={16} className="text-primary shrink-0" />
            <span>
              Our ERP reports currently hold <strong className="text-foreground">{bookRows.length}</strong> bank transactions
              ({formatMoney(summary.bookTotalInflow, currency)} inflow / {formatMoney(summary.bookTotalOutflow, currency)} outflow) for this filter. Upload a bank statement above to run the BRS tally comparison.
            </span>
          </div>
        </div>
      )}

      {/* 5 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-card border border-border rounded-xl p-4">
          <div className="text-[11px] font-semibold text-muted-foreground">Bank Statement Net</div>
          <div className="text-lg font-mono font-extrabold text-foreground mt-1">
            {formatMoney(summary.bankNetMovement, currency, true)}
          </div>
          <div className="text-[11px] text-muted-foreground mt-1.5 flex items-center justify-between">
            <span className="text-emerald-600 dark:text-emerald-400">+{formatMoney(summary.bankTotalInflow, currency)}</span>
            <span className="text-red-600 dark:text-red-400">-{formatMoney(summary.bankTotalOutflow, currency)}</span>
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl p-4">
          <div className="text-[11px] font-semibold text-muted-foreground">Our Reports Net ({bookRows.length})</div>
          <div className="text-lg font-mono font-extrabold text-foreground mt-1">
            {formatMoney(summary.bookNetMovement, currency, true)}
          </div>
          <div className="text-[11px] text-muted-foreground mt-1.5 flex items-center justify-between">
            <span className="text-emerald-600 dark:text-emerald-400">+{formatMoney(summary.bookTotalInflow, currency)}</span>
            <span className="text-red-600 dark:text-red-400">-{formatMoney(summary.bookTotalOutflow, currency)}</span>
          </div>
        </div>

        <div className={`bg-card border rounded-xl p-4 ${Math.abs(summary.netMovementDifference) > 0.01 && statementRows.length > 0 ? "border-red-500/40 bg-red-500/5" : "border-border"}`}>
          <div className="text-[11px] font-semibold text-muted-foreground">Net Difference (Bank − Reports)</div>
          <div
            className={`text-lg font-mono font-extrabold mt-1 ${
              statementRows.length === 0
                ? "text-muted-foreground"
                : Math.abs(summary.netMovementDifference) <= 0.01
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-red-600 dark:text-red-400"
            }`}
          >
            {statementRows.length > 0 ? formatMoney(summary.netMovementDifference, currency, true) : "—"}
          </div>
          <div className="text-[11px] text-muted-foreground mt-1.5">
            {summary.mismatchCount} amount mismatch{summary.mismatchCount === 1 ? "" : "es"}
          </div>
        </div>

        <div className={`bg-card border rounded-xl p-4 ${summary.missingInBooksCount > 0 ? "border-rose-500/35 bg-rose-500/5" : "border-border"}`}>
          <div className="text-[11px] font-semibold text-muted-foreground">Missing in Our Reports</div>
          <div className="text-lg font-mono font-extrabold text-rose-600 dark:text-rose-400 mt-1">
            {summary.missingInBooksCount} {summary.missingInBooksCount === 1 ? "item" : "items"}
          </div>
          <div className="text-[11px] text-muted-foreground mt-1.5">
            In: {formatMoney(summary.missingInBooksInflow, currency)} • Out: {formatMoney(summary.missingInBooksOutflow, currency)}
          </div>
        </div>

        <div className={`bg-card border rounded-xl p-4 ${summary.missingInBankCount > 0 && statementRows.length > 0 ? "border-amber-500/35 bg-amber-500/5" : "border-border"}`}>
          <div className="text-[11px] font-semibold text-muted-foreground">Missing in Bank Statement</div>
          <div className="text-lg font-mono font-extrabold text-amber-600 dark:text-amber-400 mt-1">
            {statementRows.length > 0 ? `${summary.missingInBankCount} ${summary.missingInBankCount === 1 ? "item" : "items"}` : "—"}
          </div>
          <div className="text-[11px] text-muted-foreground mt-1.5">
            {statementRows.length > 0
              ? `In: ${formatMoney(summary.missingInBankInflow, currency)} • Out: ${formatMoney(summary.missingInBankOutflow, currency)}`
              : "Upload statement to compare"}
          </div>
        </div>
      </div>

      {/* Function-Wise Tally Result Table + Reconciliation Bridge */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Function-Wise Tally Breakdown */}
        <div className="xl:col-span-8 bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                <FileSpreadsheet size={16} className="text-primary" />
                Function-Wise Tally Result (Our Reports vs Bank Statement)
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Exact total per ERP function showing how much tallied in bank, amount differences, and what is missing.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto border border-border/60 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/40 text-muted-foreground uppercase text-[10px] font-bold border-b border-border/60">
                <tr>
                  <th className="px-3 py-2.5">Function / Category</th>
                  <th className="px-3 py-2.5 text-right">Our Reports</th>
                  <th className="px-3 py-2.5 text-right">Bank Statement</th>
                  <th className="px-3 py-2.5 text-right">Missing / Diff</th>
                  <th className="px-3 py-2.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {reconciliation.functionSummary.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center py-8 text-muted-foreground text-xs">
                      No bank transactions found for the selected period/account yet.
                    </td>
                  </tr>
                ) : (
                  reconciliation.functionSummary.map((fn) => (
                    <tr key={fn.functionKey} className="hover:bg-secondary/25 transition-colors">
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-foreground">{fn.functionLabel}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {fn.side === "book" ? (
                            <>
                              {fn.bookCount} in reports • {fn.bankMatchedCount} in bank
                              {fn.mismatchCount > 0 && ` • ${fn.mismatchCount} amount mismatch`}
                              {fn.missingInBankCount > 0 && ` • ${fn.missingInBankCount} missing in bank`}
                            </>
                          ) : (
                            <>
                              {fn.missingInBooksCount} on bank statement — not recorded in our reports
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-foreground whitespace-nowrap">
                        {fn.bookCount > 0 ? formatMoney(fn.bookTotal, currency) : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-foreground whitespace-nowrap">
                        {fn.bankMatchedTotal > 0 ? formatMoney(fn.bankMatchedTotal, currency) : "—"}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono font-bold whitespace-nowrap ${
                          Math.abs(fn.netDifference) <= 0.01
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-red-600 dark:text-red-400"
                        }`}
                      >
                        {formatMoney(fn.netDifference, currency, true)}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        {fn.status === "tallied" && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                            TALLIED
                          </span>
                        )}
                        {fn.status === "mismatch" && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500/15 text-red-700 dark:text-red-400 border border-red-500/30">
                            MISMATCH
                          </span>
                        )}
                        {fn.status === "missing_in_bank" && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                            MISSING IN BANK
                          </span>
                        )}
                        {fn.status === "missing_in_books" && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30">
                            MISSING IN REPORTS
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Classic BRS Reconciliation Bridge */}
        <div className="xl:col-span-4 bg-card border border-border rounded-xl p-4 shadow-sm space-y-3">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
              <Scale size={16} className="text-primary" />
              BRS Reconciliation Bridge
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Accounting proof reconciling Our Reports balance to Bank Statement balance.
            </p>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1.5 border-b border-border/60">
              <span className="text-muted-foreground">Opening Balance (Books)</span>
              <input
                type="number"
                step="0.01"
                value={bookOpeningBalance}
                onChange={(e) => setBookOpeningBalance(e.target.value)}
                placeholder={summary.statementOpeningBalance !== null ? String(summary.statementOpeningBalance) : "0.00"}
                className="w-28 text-right px-2 py-0.5 border border-border rounded bg-input-background font-mono text-xs"
              />
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="font-semibold text-foreground">Closing Balance as per Our Reports</span>
              <span className="font-mono font-bold text-foreground">{formatMoney(summary.bookClosingBalance, currency)}</span>
            </div>
            <div className="flex items-center justify-between py-1 text-emerald-700 dark:text-emerald-400">
              <span>(+) Bank Credits Missing in Reports</span>
              <span className="font-mono font-semibold">+{formatMoney(summary.missingInBooksInflow, currency)}</span>
            </div>
            <div className="flex items-center justify-between py-1 text-rose-700 dark:text-rose-400">
              <span>(−) Bank Debits / Charges Missing in Reports</span>
              <span className="font-mono font-semibold">-{formatMoney(summary.missingInBooksOutflow, currency)}</span>
            </div>
            <div className="flex items-center justify-between py-1 text-amber-700 dark:text-amber-400">
              <span>(−) Book Deposits Missing in Bank (In Transit)</span>
              <span className="font-mono font-semibold">-{formatMoney(summary.missingInBankInflow, currency)}</span>
            </div>
            <div className="flex items-center justify-between py-1 text-amber-700 dark:text-amber-400">
              <span>(+) Book Payments Missing in Bank (Unpresented)</span>
              <span className="font-mono font-semibold">+{formatMoney(summary.missingInBankOutflow, currency)}</span>
            </div>
            <div className="flex items-center justify-between py-1 text-blue-700 dark:text-blue-400">
              <span>(±) Amount Mismatch Variance</span>
              <span className="font-mono font-semibold">{formatMoney(summary.totalAmountMismatchVariance, currency, true)}</span>
            </div>
            <div className="flex items-center justify-between pt-2.5 mt-1 border-t-2 border-border font-bold text-foreground">
              <span>Reconciled Bank Balance</span>
              <span className="font-mono text-sm">{formatMoney(summary.reconciledBankBalanceFromBooks, currency)}</span>
            </div>
            {summary.statementClosingBalance !== null && (
              <div className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-secondary/40 text-[11px]">
                <span className="text-muted-foreground">Bank Statement Closing Balance</span>
                <span className="font-mono font-bold text-foreground">{formatMoney(summary.statementClosingBalance, currency)}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Detailed Discrepancy & Reconciliation Explorer */}
      <div className="bg-card border border-border rounded-xl p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "issues" as const, label: `Mismatches & Missing (${totalIssuesCount})`, alert: totalIssuesCount > 0 },
              { id: "matched" as const, label: `Tallied / Matched (${summary.matchedCount})`, alert: false },
              { id: "statement" as const, label: `Bank Statement (${filteredStatementRows.length})`, alert: false },
              { id: "books" as const, label: `Our Reports (${bookRows.length})`, alert: false },
              { id: "history" as const, label: `Saved History (${history.length})`, alert: false },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-primary text-primary-foreground border-primary shadow-sm"
                    : tab.alert
                    ? "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30 hover:bg-red-500/15"
                    : "bg-secondary/40 text-muted-foreground border-border/60 hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-2.5 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ref, party, narration..."
              className="pl-8 pr-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs w-full md:w-64 focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>

        {/* TAB 1: MISMATCHES & MISSING */}
        {activeTab === "issues" && (
          <div className="space-y-5">
            {statementRows.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground text-xs">
                Upload a bank statement above (or click <strong>Paste Statement</strong> / <strong>Sample CSV</strong>) to see mismatches and missing entries.
              </div>
            ) : totalIssuesCount === 0 ? (
              <div className="text-center py-10 bg-emerald-500/5 border border-emerald-500/25 rounded-xl space-y-2">
                <CheckCircle2 size={32} className="mx-auto text-emerald-600 dark:text-emerald-400" />
                <div className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
                  100% Tallied — Zero Mismatches and Zero Missing Entries!
                </div>
                <div className="text-xs text-muted-foreground">
                  All {summary.matchedCount} bank statement transactions match our ERP reports exactly.
                </div>
              </div>
            ) : (
              <>
                {/* 1A: AMOUNT MISMATCHES */}
                {filteredMismatches.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-red-700 dark:text-red-400 flex items-center gap-1.5">
                      <XCircle size={14} /> Amount Mismatches ({filteredMismatches.length}) — Matched Transaction, Different Value
                    </h4>
                    <div className="overflow-x-auto border border-red-500/30 rounded-lg">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-red-500/10 text-red-800 dark:text-red-300 uppercase text-[10px] font-bold border-b border-red-500/20">
                          <tr>
                            <th className="px-3 py-2">Date</th>
                            <th className="px-3 py-2">Bank Statement Entry</th>
                            <th className="px-3 py-2">Our Report Entry</th>
                            <th className="px-3 py-2 text-right">Bank Amt</th>
                            <th className="px-3 py-2 text-right">Report Amt</th>
                            <th className="px-3 py-2 text-right">Difference</th>
                            <th className="px-3 py-2">Reason</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/50">
                          {filteredMismatches.map((mm) => (
                            <tr key={mm.id} className="hover:bg-red-500/5">
                              <td className="px-3 py-2 font-mono whitespace-nowrap">
                                <div>{formatDDMMYYYY(mm.bankRow.date)}</div>
                                {mm.dateDiffDays > 0 && (
                                  <div className="text-[10px] text-muted-foreground">Book: {formatDDMMYYYY(mm.bookRow.date)}</div>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <div className="font-semibold text-foreground">{mm.bankRow.description}</div>
                                {mm.bankRow.reference && (
                                  <div className="text-[10px] font-mono text-muted-foreground">Ref: {mm.bankRow.reference}</div>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <span className="inline-block px-1.5 py-0.5 rounded bg-secondary text-[10px] font-bold mb-0.5">
                                  {mm.bookRow.functionLabel}
                                </span>
                                <div className="text-foreground">{mm.bookRow.description}</div>
                                <div className="text-[10px] font-mono text-muted-foreground">Ref: {mm.bookRow.reference}</div>
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-bold whitespace-nowrap">
                                {formatMoney(mm.bankAmount, currency)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-bold whitespace-nowrap">
                                {formatMoney(mm.bookAmount, currency)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-extrabold text-red-600 dark:text-red-400 whitespace-nowrap">
                                {formatMoney(mm.difference, currency, true)}
                              </td>
                              <td className="px-3 py-2 text-[11px] text-muted-foreground max-w-xs">{mm.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 1B: MISSING IN OUR REPORTS (PRESENT ON BANK STATEMENT ONLY) */}
                {filteredMissingInBooks.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
                      <AlertTriangle size={14} /> Missing in Our Reports ({filteredMissingInBooks.length}) — Present on Bank Statement, Not Found in ERP
                    </h4>
                    <div className="overflow-x-auto border border-rose-500/30 rounded-lg">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-rose-500/10 text-rose-800 dark:text-rose-300 uppercase text-[10px] font-bold border-b border-rose-500/20">
                          <tr>
                            <th className="px-3 py-2">Date</th>
                            <th className="px-3 py-2">Type</th>
                            <th className="px-3 py-2">Bank Particulars & Ref</th>
                            <th className="px-3 py-2 text-right">Bank Amount</th>
                            <th className="px-3 py-2 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/50">
                          {filteredMissingInBooks.map((row) => (
                            <tr key={row.id} className="hover:bg-rose-500/5">
                              <td className="px-3 py-2 font-mono whitespace-nowrap">{formatDDMMYYYY(row.date)}</td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    row.direction === "inflow"
                                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                      : "bg-red-500/15 text-red-700 dark:text-red-400"
                                  }`}
                                >
                                  {row.direction === "inflow" ? <ArrowDownLeft size={11} /> : <ArrowUpRight size={11} />}
                                  {row.direction === "inflow" ? "Bank Credit (+In)" : "Bank Debit (-Out)"}
                                </span>
                              </td>
                              <td className="px-3 py-2">
                                <div className="font-semibold text-foreground">{row.description}</div>
                                {row.reference && (
                                  <div className="text-[10px] font-mono text-muted-foreground">Ref: {row.reference}</div>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-bold text-foreground whitespace-nowrap">
                                {formatMoney(row.amount, currency)}
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {reconciliation.missingInBank.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => setLinkingBankId(linkingBankId === row.id ? null : row.id)}
                                      className={`px-2 py-1 rounded text-[11px] font-semibold border cursor-pointer inline-flex items-center gap-1 ${
                                        linkingBankId === row.id
                                          ? "bg-primary text-primary-foreground border-primary"
                                          : "bg-secondary/50 text-foreground border-border hover:bg-secondary"
                                      }`}
                                    >
                                      <Link2 size={12} /> {linkingBankId === row.id ? "Pick Book Row..." : "Match Manually"}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handlePostMissingVoucher(row)}
                                    className="px-2.5 py-1 rounded bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                                  >
                                    <Receipt size={12} /> Post Voucher
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 1C: MISSING IN BANK STATEMENT (PRESENT IN OUR REPORTS ONLY) */}
                {filteredMissingInBank.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                      <AlertTriangle size={14} /> Missing in Bank Statement ({filteredMissingInBank.length}) — Present in Our Reports, Not Yet on Bank Statement
                    </h4>
                    <div className="overflow-x-auto border border-amber-500/30 rounded-lg">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-amber-500/10 text-amber-800 dark:text-amber-300 uppercase text-[10px] font-bold border-b border-amber-500/20">
                          <tr>
                            <th className="px-3 py-2">Date</th>
                            <th className="px-3 py-2">Function</th>
                            <th className="px-3 py-2">Ref #</th>
                            <th className="px-3 py-2">Particulars</th>
                            <th className="px-3 py-2 text-right">Report Amount</th>
                            <th className="px-3 py-2">Status / Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/50">
                          {filteredMissingInBank.map((row) => (
                            <tr key={row.id} className="hover:bg-amber-500/5">
                              <td className="px-3 py-2 font-mono whitespace-nowrap">{formatDDMMYYYY(row.date)}</td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span className="px-2 py-0.5 rounded bg-secondary text-foreground text-[10px] font-bold">
                                  {row.functionLabel}
                                </span>
                              </td>
                              <td className="px-3 py-2 font-mono font-semibold text-primary whitespace-nowrap">
                                {row.reference}
                              </td>
                              <td className="px-3 py-2 text-foreground">{row.description}</td>
                              <td className="px-3 py-2 text-right font-mono font-bold whitespace-nowrap">
                                <span className={row.direction === "inflow" ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}>
                                  {row.direction === "inflow" ? "+" : "-"}
                                  {formatMoney(row.amount, currency)}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-[11px] text-muted-foreground whitespace-nowrap">
                                {linkingBankId ? (
                                  <button
                                    type="button"
                                    onClick={() => handleCreateManualLink(linkingBankId, row.id)}
                                    className="px-2.5 py-1 rounded bg-primary text-primary-foreground text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                                  >
                                    <Link2 size={12} /> Link to Selected Bank Row
                                  </button>
                                ) : row.direction === "inflow" ? (
                                  "Deposit not yet reflected in bank"
                                ) : (
                                  "Payment / cheque not yet cleared"
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 2: MATCHED / TALLIED */}
        {activeTab === "matched" && (
          <div className="overflow-x-auto border border-border/60 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/40 text-muted-foreground uppercase text-[10px] font-bold border-b border-border/60">
                <tr>
                  <th className="px-3 py-2.5">Bank Date</th>
                  <th className="px-3 py-2.5">Bank Statement Row</th>
                  <th className="px-3 py-2.5">Our Report Function & Row</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                  <th className="px-3 py-2.5">Match Rule</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {filteredMatched.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-muted-foreground">
                      No tallied pairs yet.
                    </td>
                  </tr>
                ) : (
                  filteredMatched.map((m) => (
                    <tr key={m.id} className="hover:bg-secondary/25">
                      <td className="px-3 py-2 font-mono whitespace-nowrap">
                        <div>{formatDDMMYYYY(m.bankRow.date)}</div>
                        {m.dateDiffDays > 0 && (
                          <div className="text-[10px] text-muted-foreground">Book: {formatDDMMYYYY(m.bookRow.date)}</div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-foreground">{m.bankRow.description}</div>
                        {m.bankRow.reference && (
                          <div className="text-[10px] font-mono text-muted-foreground">Ref: {m.bankRow.reference}</div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold mb-0.5">
                          {m.bookRow.functionLabel}
                        </span>
                        <div className="text-foreground">{m.bookRow.description}</div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatMoney(m.bankRow.amount, currency)}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-muted-foreground">{m.matchReason}</td>
                      <td className="px-3 py-2 text-right">
                        {m.matchType === "manual" && (
                          <button
                            type="button"
                            onClick={() => handleUnlinkPair(m.bankRow.id, m.bookRow.id)}
                            className="px-2 py-1 rounded border border-border text-[11px] text-muted-foreground hover:text-foreground cursor-pointer inline-flex items-center gap-1"
                          >
                            <Unlink size={12} /> Unlink
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 3: UPLOADED BANK STATEMENT ROWS (WITH MANUAL ADD/DELETE) */}
        {activeTab === "statement" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                Showing {filteredStatementTable.length} parsed bank statement rows. You can add or remove rows and BRS recalculates instantly.
              </span>
              <button
                type="button"
                onClick={() => setShowAddRowForm((v) => !v)}
                className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus size={14} /> Add Bank Row
              </button>
            </div>

            {showAddRowForm && (
              <form onSubmit={handleAddManualStatementRow} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 p-3 bg-secondary/20 border border-border rounded-lg items-end">
                <div>
                  <label className="block text-[10px] font-bold text-muted-foreground mb-1">Date (dd/mm/yyyy)</label>
                  <DDMMYYYYDateInput
                    value={newRowDate}
                    onChange={(val) => setNewRowDate(val)}
                    className="w-full px-2 py-1.5 border border-border rounded bg-input-background text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-muted-foreground mb-1">Description / Particulars</label>
                  <input
                    type="text"
                    value={newRowDesc}
                    onChange={(e) => setNewRowDesc(e.target.value)}
                    placeholder="e.g. Customer Bank Transfer"
                    className="w-full px-2.5 py-1.5 border border-border rounded bg-input-background text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-muted-foreground mb-1">Reference</label>
                  <input
                    type="text"
                    value={newRowRef}
                    onChange={(e) => setNewRowRef(e.target.value)}
                    placeholder="INV / CHQ / TT"
                    className="w-full px-2.5 py-1.5 border border-border rounded bg-input-background text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-muted-foreground mb-1">Type & Amount ({currency})</label>
                  <div className="flex gap-1">
                    <Select
                      value={newRowDir}
                      onChange={(e) => setNewRowDir(e.target.value as "inflow" | "outflow")}
                      className="px-1.5 py-1.5 border border-border rounded bg-input-background text-xs font-bold"
                    >
                      <option value="inflow">Cr (+In)</option>
                      <option value="outflow">Dr (-Out)</option>
                    </Select>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={newRowAmount}
                      onChange={(e) => setNewRowAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-2 py-1.5 border border-border rounded bg-input-background text-xs font-mono"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded bg-primary text-primary-foreground text-xs font-bold cursor-pointer"
                >
                  Save Row
                </button>
              </form>
            )}

            <div className="overflow-x-auto border border-border/60 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-secondary/40 text-muted-foreground uppercase text-[10px] font-bold border-b border-border/60">
                  <tr>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Description</th>
                    <th className="px-3 py-2.5">Reference</th>
                    <th className="px-3 py-2.5 text-right">Debit (Out)</th>
                    <th className="px-3 py-2.5 text-right">Credit (In)</th>
                    <th className="px-3 py-2.5 text-right">Balance</th>
                    <th className="px-3 py-2.5 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {filteredStatementTable.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center py-8 text-muted-foreground">
                        No bank statement rows uploaded yet.
                      </td>
                    </tr>
                  ) : (
                    filteredStatementTable.map((r) => (
                      <tr key={r.id} className="hover:bg-secondary/25">
                        <td className="px-3 py-2 font-mono whitespace-nowrap">{formatDDMMYYYY(r.date)}</td>
                        <td className="px-3 py-2 font-medium text-foreground">{r.description}</td>
                        <td className="px-3 py-2 font-mono text-muted-foreground">{r.reference || "—"}</td>
                        <td className="px-3 py-2 text-right font-mono text-red-600 dark:text-red-400">
                          {r.debit > 0 ? formatMoney(r.debit, currency) : "—"}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-600 dark:text-emerald-400">
                          {r.credit > 0 ? formatMoney(r.credit, currency) : "—"}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                          {r.balance !== null && r.balance !== undefined ? formatMoney(r.balance, currency) : "—"}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteStatementRow(r.id)}
                            className="p-1 text-muted-foreground hover:text-red-600 cursor-pointer"
                            title="Delete row"
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: OUR REPORTS BANK ENTRIES */}
        {activeTab === "books" && (
          <div className="overflow-x-auto border border-border/60 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/40 text-muted-foreground uppercase text-[10px] font-bold border-b border-border/60">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Function</th>
                  <th className="px-3 py-2.5">Ref #</th>
                  <th className="px-3 py-2.5">Particulars</th>
                  <th className="px-3 py-2.5">Bank Ledger</th>
                  <th className="px-3 py-2.5 text-right">Inflow (Dr)</th>
                  <th className="px-3 py-2.5 text-right">Outflow (Cr)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {filteredBookTable.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-8 text-muted-foreground">
                      No bank-settled Sales, Purchases, or Vouchers found in our reports for this filter.
                    </td>
                  </tr>
                ) : (
                  filteredBookTable.map((r) => (
                    <tr key={r.id} className="hover:bg-secondary/25">
                      <td className="px-3 py-2 font-mono whitespace-nowrap">{formatDDMMYYYY(r.date)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-secondary text-foreground text-[10px] font-bold">
                          {r.functionLabel}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold text-primary whitespace-nowrap">{r.reference}</td>
                      <td className="px-3 py-2 text-foreground">{r.description}</td>
                      <td className="px-3 py-2 text-muted-foreground text-[11px]">{r.bankAccount}</td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-600 dark:text-emerald-400">
                        {r.direction === "inflow" ? formatMoney(r.amount, currency) : "—"}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-red-600 dark:text-red-400">
                        {r.direction === "outflow" ? formatMoney(r.amount, currency) : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 5: SAVED BRS HISTORY */}
        {activeTab === "history" && (
          <div className="space-y-3">
            {loadingHistory ? (
              <div className="text-center py-8 text-xs text-muted-foreground">Loading saved BRS history...</div>
            ) : history.length === 0 ? (
              <div className="text-center py-8 text-xs text-muted-foreground">
                No saved BRS snapshots yet. Upload a bank statement and click <strong>Save BRS</strong> to archive it.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[65vh] overflow-y-auto border border-border/60 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-secondary/95 backdrop-blur text-muted-foreground uppercase text-[10px] font-bold border-b border-border/60 sticky top-0 z-10">
                    <tr>
                      <th className="px-3 py-2.5">Saved Date</th>
                      <th className="px-3 py-2.5">BRS Title / File</th>
                      <th className="px-3 py-2.5">Period</th>
                      <th className="px-3 py-2.5 text-center">Matched / Issues</th>
                      <th className="px-3 py-2.5 text-right">Net Variance</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {history.map((item) => (
                      <tr key={item.id} className="hover:bg-secondary/25">
                        <td className="px-3 py-2 font-mono whitespace-nowrap">
                          {item.createdAt ? formatDDMMYYYY(item.createdAt) : "—"}
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-semibold text-foreground">{item.title}</div>
                          <div className="text-[10px] text-muted-foreground">{item.fileName}</div>
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">
                          {item.periodFrom ? formatDDMMYYYY(item.periodFrom) : "All"} –{" "}
                          {item.periodTo ? formatDDMMYYYY(item.periodTo) : "All"}
                        </td>
                        <td className="px-3 py-2 text-center font-mono text-[11px]">
                          {item.matchedCount} matched / {item.mismatchCount + item.missingInBooksCount + item.missingInBankCount} issues
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold whitespace-nowrap">
                          {formatMoney(item.netDifference, item.currency === "USD" ? "USD" : "MVR", true)}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              item.status === "tallied"
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                : "bg-red-500/15 text-red-700 dark:text-red-400"
                            }`}
                          >
                            {item.status}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleLoadHistoryItem(item)}
                              className="px-2.5 py-1 rounded bg-primary/10 text-primary text-[11px] font-bold hover:bg-primary/20 cursor-pointer inline-flex items-center gap-1"
                            >
                              <History size={12} /> Open
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteHistoryItem(item.id)}
                              className="p-1 text-muted-foreground hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
