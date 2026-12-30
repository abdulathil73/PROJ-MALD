import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  Calendar,
  Download,
  FileSpreadsheet,
  History,
  Lock,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import type { Customer, StockEntry, Voucher } from "../types";
import { PRECONFIGURED_COMPANIES } from "../utils/appUtils";
import { DDMMYYYYDateInput } from "./SharedWidgets";
import {
  DAY_END_DENOMINATIONS,
  FIXED_CASH_IN_DRAWER,
  calculateDayEndSheet,
  computeDayEndAutoValues,
  computeDayEndCreditCustomerList,
  createEmptyDenominations,
  formatDayEndAmount,
  formatDayEndDateDash,
  getNextDayEndSheetNo,
  normalizeDayEndPayload,
  normalizeDenominations,
  type DayEndDenomination,
  type DayEndInputValues,
  type SavedDayEndReport,
} from "../utils/dayEndUtils";
import { buildDayEndPdf, dayEndPdfFileName } from "../utils/dayEndPdf";
import { getCompanyLogoUrl } from "../utils/companyLogos";
import { LIVE_SYNC_DOM_EVENT, type LiveSyncBatchDetail } from "../utils/liveSyncClient";
import { notifyMasterLedgersUpdated } from "../utils/masterLedgers";
import { sortHistoryNewestFirst } from "../utils/historySortUtils";

interface DayEndReportViewProps {
  entries: StockEntry[];
  vouchers: Voucher[];
  customers?: Customer[];
  activeCompanyId?: string;
}

const INPUT_ORDER = [
  "sheetNo",
  "totalSales",
  "creditSales",
  "transfer",
  "card",
  "creditCollectionCash",
  "creditCollectionChequeOrCard",
  "creditCollectionTransfer",
  "denom_1000",
  "denom_500",
  "denom_100",
  "denom_50",
  "denom_20",
  "denom_10",
  "denom_5",
  "denom_2",
  "denom_1",
] as const;

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getStorageKey(companyId: string): string {
  return `company_${companyId || "fb_evening"}_day_end_reports`;
}

function getActiveUserName(): string {
  try {
    const raw = localStorage.getItem("active_user_session");
    if (!raw) return "";
    const parsed = JSON.parse(raw);
    return String(parsed?.employeeName || parsed?.name || parsed?.username || "").trim();
  } catch {
    return "";
  }
}

export default function DayEndReportView({
  entries,
  vouchers,
  customers = [],
  activeCompanyId = "fb_evening",
}: DayEndReportViewProps) {
  const isReadOnlyAll = activeCompanyId === "all";
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalTodayIso());
  const [savedReports, setSavedReports] = useState<SavedDayEndReport[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadedFromSavedId, setLoadedFromSavedId] = useState<string | null>(null);

  const [values, setValues] = useState<DayEndInputValues>(() =>
    computeDayEndAutoValues(getLocalTodayIso(), entries, vouchers, { sheetNo: "1" })
  );

  const [rawInputs, setRawInputs] = useState<Record<string, string>>({});
  const fieldRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const companyName = useMemo(() => {
    if (activeCompanyId === "all") return "RJ Group of Companies (All Companies)";
    return (
      PRECONFIGURED_COMPANIES.find((c) => c && c.id === activeCompanyId)?.name ||
      "F&B Evening Store Pvt Ltd"
    );
  }, [activeCompanyId]);

  const computed = useMemo(() => calculateDayEndSheet(values), [values]);
  const creditCustomerSummary = useMemo(
    () => computeDayEndCreditCustomerList(selectedDate, entries, vouchers, customers),
    [selectedDate, entries, vouchers, customers]
  );

  useEffect(() => {
    let cancelled = false;
    const loadSaved = async () => {
      if (isReadOnlyAll) {
        setSavedReports([]);
        return;
      }
      setLoadingSaved(true);
      let list: SavedDayEndReport[] = [];
      try {
        const res = await fetch("/api/features/day-end", {
          headers: { "X-Company-Id": activeCompanyId },
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            list = data;
            localStorage.setItem(getStorageKey(activeCompanyId), JSON.stringify(list));
          }
        }
      } catch {
        // Fallback to localStorage below
      }
      if (list.length === 0) {
        try {
          const cached = localStorage.getItem(getStorageKey(activeCompanyId));
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) list = parsed;
          }
        } catch {}
      }
      if (!cancelled) {
        setSavedReports(sortHistoryNewestFirst(list));
        setLoadingSaved(false);
      }
    };
    void loadSaved();
    const onLiveSync = (evt: Event) => {
      const detail = (evt as CustomEvent<LiveSyncBatchDetail>)?.detail;
      if (!detail || !Array.isArray(detail.resources)) return;
      if (detail.resources.includes("day_end") || detail.resources.includes("all")) {
        void loadSaved();
      }
    };
    window.addEventListener(LIVE_SYNC_DOM_EVENT, onLiveSync);
    return () => {
      cancelled = true;
      window.removeEventListener(LIVE_SYNC_DOM_EVENT, onLiveSync);
    };
  }, [activeCompanyId, isReadOnlyAll]);

  useEffect(() => {
    const existing = savedReports.find((r) => r && r.date === selectedDate);
    if (existing && existing.payload) {
      setValues(normalizeDayEndPayload(existing.payload as any, selectedDate, existing.sheetNo || "1"));
      setLoadedFromSavedId(existing.id);
      setRawInputs({});
      return;
    }

    const nextSheetNo = getNextDayEndSheetNo(savedReports);
    setValues(
      computeDayEndAutoValues(selectedDate, entries, vouchers, {
        sheetNo: nextSheetNo,
        denominations: createEmptyDenominations(),
      })
    );
    setLoadedFromSavedId(null);
    setRawInputs({});
  }, [selectedDate, savedReports, activeCompanyId]);

  const handleSyncLiveErp = () => {
    const live = computeDayEndAutoValues(selectedDate, entries, vouchers, {
      sheetNo: values.sheetNo,
      denominations: values.denominations,
    });
    setValues((prev) => ({
      ...live,
      denominations: prev.denominations,
      lessCashInDrawer: FIXED_CASH_IN_DRAWER,
    }));
    setRawInputs({});
    toast.success(`Synced live ERP sales & credit collections for ${formatDayEndDateDash(selectedDate)}.`);
  };

  const handleAmountChange = (field: keyof DayEndInputValues, raw: string) => {
    setRawInputs((prev) => ({ ...prev, [field]: raw }));
    const cleaned = raw.replace(/,/g, "").trim();
    const num = cleaned === "" || cleaned === "-" ? 0 : parseFloat(cleaned);
    if (Number.isFinite(num)) {
      setValues((prev) => ({ ...prev, [field]: num }));
    }
  };

  const handleAmountBlur = (field: keyof DayEndInputValues) => {
    setRawInputs((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleDenomChange = (denom: DayEndDenomination, raw: string) => {
    const key = `denom_${denom}`;
    setRawInputs((prev) => ({ ...prev, [key]: raw }));
    const digits = raw.replace(/[^0-9]/g, "");
    const count = digits === "" ? 0 : parseInt(digits, 10);
    setValues((prev) => ({
      ...prev,
      denominations: {
        ...prev.denominations,
        [denom]: Number.isFinite(count) ? count : 0,
      },
    }));
  };

  const handleDenomBlur = (denom: DayEndDenomination) => {
    const key = `denom_${denom}`;
    setRawInputs((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const focusNextField = (currentKey: string) => {
    const idx = INPUT_ORDER.indexOf(currentKey as any);
    if (idx >= 0 && idx + 1 < INPUT_ORDER.length) {
      const nextKey = INPUT_ORDER[idx + 1];
      const nextEl = fieldRefs.current[nextKey];
      if (nextEl) {
        nextEl.focus();
        nextEl.select();
      }
    }
  };

  const handleFieldKeyDown = (key: string, e: React.KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      focusNextField(key);
    }
  };

  const handleSaveDayEnd = async () => {
    if (isReadOnlyAll) {
      toast.warning("Switch to a specific company branch to save a Day End report.");
      return;
    }
    setSaving(true);
    const savedBy = getActiveUserName();
    const payloadToSave: DayEndInputValues = {
      ...values,
      date: selectedDate,
      sheetNo: String(values.sheetNo || "").trim() || getNextDayEndSheetNo(savedReports),
      denominations: normalizeDenominations(values.denominations),
      lessCashInDrawer: FIXED_CASH_IN_DRAWER,
    };

    try {
      const res = await fetch("/api/features/day-end", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Company-Id": activeCompanyId,
        },
        body: JSON.stringify({
          id: loadedFromSavedId || `dayend_${selectedDate}`,
          sheetNo: payloadToSave.sheetNo,
          date: selectedDate,
          payload: payloadToSave,
          savedBy,
        }),
      });

      let savedRecord: SavedDayEndReport;
      if (res.ok) {
        savedRecord = await res.json();
      } else {
        const err = await res.json().catch(() => null);
        throw new Error(err?.error || `HTTP ${res.status}`);
      }

      setSavedReports((prev) => {
        const filtered = prev.filter((r) => r.date !== savedRecord.date && r.id !== savedRecord.id);
        const next = sortHistoryNewestFirst([savedRecord, ...filtered]);
        localStorage.setItem(getStorageKey(activeCompanyId), JSON.stringify(next));
        return next;
      });
      setLoadedFromSavedId(savedRecord.id);
      notifyMasterLedgersUpdated(activeCompanyId);
      toast.success(`Saved Day End #${savedRecord.sheetNo} for ${formatDayEndDateDash(selectedDate)}.`);
    } catch (err: any) {
      const fallback: SavedDayEndReport = {
        id: loadedFromSavedId || `dayend_${selectedDate}`,
        sheetNo: payloadToSave.sheetNo,
        date: selectedDate,
        payload: payloadToSave,
        savedBy,
        updatedAt: new Date().toISOString(),
      };
      setSavedReports((prev) => {
        const filtered = prev.filter((r) => r.date !== fallback.date && r.id !== fallback.id);
        const next = sortHistoryNewestFirst([fallback, ...filtered]);
        localStorage.setItem(getStorageKey(activeCompanyId), JSON.stringify(next));
        return next;
      });
      toast.error(`Server save failed (${err?.message || "network error"}) — kept draft locally.`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSaved = async (rec: SavedDayEndReport) => {
    if (isReadOnlyAll) return;
    if (!window.confirm(`Delete saved Day End #${rec.sheetNo || rec.date} (${formatDayEndDateDash(rec.date)})?`)) {
      return;
    }
    try {
      await fetch(`/api/features/day-end/${encodeURIComponent(rec.id)}`, {
        method: "DELETE",
        headers: { "X-Company-Id": activeCompanyId },
      });
    } catch {}
    setSavedReports((prev) => {
      const next = prev.filter((r) => r.id !== rec.id);
      localStorage.setItem(getStorageKey(activeCompanyId), JSON.stringify(next));
      return next;
    });
    if (loadedFromSavedId === rec.id) {
      setLoadedFromSavedId(null);
    }
    notifyMasterLedgersUpdated(activeCompanyId);
    toast.info(`Deleted Day End for ${formatDayEndDateDash(rec.date)}.`);
  };

  const handleDownloadPdf = async () => {
    try {
      const doc = await buildDayEndPdf(values, activeCompanyId, creditCustomerSummary);
      const name = dayEndPdfFileName(selectedDate, values.sheetNo);
      doc.save(name);
      toast.success(`Downloaded ${name}`);
    } catch (err: any) {
      toast.error(`PDF export failed: ${err?.message || "unknown error"}`);
    }
  };

  const handlePrint = () => {
    document.title = `${companyName} - Day End ${formatDayEndDateDash(selectedDate)}`;
    window.print();
  };

  const displayAmountInput = (field: keyof DayEndInputValues): string => {
    if (rawInputs[field] !== undefined) return rawInputs[field];
    return formatDayEndAmount(Number(values[field]) || 0);
  };

  const displayDenomInput = (denom: DayEndDenomination): string => {
    const key = `denom_${denom}`;
    if (rawInputs[key] !== undefined) return rawInputs[key];
    return String(values.denominations[denom] ?? 0);
  };

  const salesRows: { key: keyof DayEndInputValues; label: string }[] = [
    { key: "totalSales", label: "TOTAL SALES" },
    { key: "creditSales", label: "CREDIT SALES" },
    { key: "transfer", label: "TRANSFER" },
    { key: "card", label: "CARD" },
  ];

  const creditCollectionRows: { key: keyof DayEndInputValues; label: string }[] = [
    { key: "creditCollectionCash", label: "CREDIT COLLECTION CASH" },
    { key: "creditCollectionChequeOrCard", label: "CREDIT COLLECTION CHEQUE OR CARD" },
    { key: "creditCollectionTransfer", label: "CREDIT COLLECTION TRANSFER" },
  ];

  const amountInputCls =
    "w-full max-w-[148px] ml-auto block px-2.5 py-1.5 text-right text-xs font-semibold tabular-nums text-foreground bg-input-background border border-border hover:border-primary/50 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 rounded-md transition-colors";

  return (
    <div className="space-y-4">
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm;
          }
          html, body {
            width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            overflow: visible !important;
            display: block !important;
          }
          body * {
            visibility: hidden !important;
          }
          .day-end-print-sheet,
          .day-end-print-sheet * {
            visibility: visible !important;
          }
          .day-end-print-sheet {
            position: fixed !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            max-width: 190mm !important;
            background: #ffffff !important;
            color: #141d18 !important;
            box-shadow: none !important;
            border: 1px solid #c6cfc9 !important;
            border-radius: 6px !important;
            margin: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .day-end-print-sheet input {
            border-color: transparent !important;
            background: transparent !important;
            color: #141d18 !important;
            padding-left: 0 !important;
            padding-right: 0 !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      {/* Top Control & Action Toolbar */}
      <div className="bg-card border border-border rounded-lg p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Calendar size={15} className="text-primary shrink-0" />
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Day End Date:</span>
            <DDMMYYYYDateInput
              value={selectedDate}
              onChange={(iso) => {
                if (iso) setSelectedDate(iso);
              }}
              wrapperClassName="w-36"
              className="w-full h-9 px-2.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold tabular-nums"
              ariaLabel="Day End Date"
            />
          </div>

          <span
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
              loadedFromSavedId
                ? "bg-primary/10 text-primary border-primary/25"
                : "bg-secondary text-muted-foreground border-border"
            }`}
          >
            {loadedFromSavedId ? `Saved Sheet #${values.sheetNo}` : "Live ERP Draft (Unsaved)"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncLiveErp}
            className="px-3 py-2 bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Refresh Sales & Credit Collections from live ERP entries for this date"
          >
            <RefreshCw size={14} className="text-primary" /> Sync Live ERP
          </button>

          {isReadOnlyAll ? (
            <span className="px-3 py-2 bg-secondary border border-border text-muted-foreground rounded-lg text-xs font-semibold flex items-center gap-1.5">
              <Lock size={14} /> Read-Only (All Companies)
            </span>
          ) : (
            <button
              type="button"
              onClick={handleSaveDayEnd}
              disabled={saving}
              className="px-3.5 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            >
              <Save size={14} /> {saving ? "Saving..." : "Save Day End"}
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadPdf}
            className="px-3 py-2 bg-card hover:bg-secondary text-foreground border border-border rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download size={14} className="text-primary" /> PDF
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="px-3 py-2 bg-card hover:bg-secondary text-foreground border border-border rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Printer size={14} className="text-primary" /> Print
          </button>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Main Day End Ledger Sheet (RJ Group Theme) */}
        <div className="xl:col-span-7 bg-card text-foreground border border-border rounded-lg shadow-sm overflow-hidden day-end-print-sheet">
          {/* Forest Green Brand Header */}
          <div className="bg-primary text-primary-foreground px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {getCompanyLogoUrl(activeCompanyId) ? (
                <div className="w-11 h-9 rounded-md bg-white border border-white/30 p-0.5 flex items-center justify-center shrink-0 shadow-2xs">
                  <img
                    src={getCompanyLogoUrl(activeCompanyId)!}
                    alt={`${companyName} logo`}
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div className="w-8 h-8 rounded-md bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                  <FileSpreadsheet size={16} />
                </div>
              )}
              <div className="min-w-0">
                <h3 className="text-sm font-bold uppercase tracking-wide truncate">
                  {companyName}
                </h3>
                <p className="text-[11px] text-primary-foreground/80">
                  Day End Cash &amp; Sales Reconciliation Sheet (MVR)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1.5 bg-white/10 border border-white/20 rounded-md px-2 py-1">
                <span className="text-[10px] font-bold uppercase text-primary-foreground/75">Sheet #</span>
                <input
                  ref={(el) => {
                    fieldRefs.current.sheetNo = el;
                  }}
                  type="text"
                  value={values.sheetNo}
                  onChange={(e) => setValues((prev) => ({ ...prev, sheetNo: e.target.value }))}
                  onKeyDown={(e) => handleFieldKeyDown("sheetNo", e)}
                  aria-label="Sheet Number"
                  className="w-12 text-center text-xs font-bold text-primary-foreground bg-transparent border-b border-white/40 focus:border-white focus:outline-none tabular-nums"
                />
              </div>

              <div className="bg-white/10 border border-white/20 rounded-md px-2.5 py-1 text-xs font-bold tabular-nums">
                <span className="text-[10px] font-semibold uppercase text-primary-foreground/75 mr-1.5">Date</span>
                {formatDayEndDateDash(selectedDate)}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs tabular-nums">
              <thead>
                <tr className="bg-secondary/70 border-b border-border text-[10px] uppercase tracking-wider text-muted-foreground font-bold">
                  <th colSpan={3} className="px-4 py-2.5 text-left">
                    Description
                  </th>
                  <th className="px-4 py-2.5 text-right w-44">
                    Amount (MVR)
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border/70">
                {/* Sales Breakdown Inputs */}
                {salesRows.map((row) => (
                  <tr key={row.key} className="hover:bg-secondary/25 transition-colors">
                    <td colSpan={3} className="px-4 py-2 font-medium text-foreground">
                      {row.label}
                    </td>
                    <td className="px-4 py-1.5 text-right">
                      <input
                        ref={(el) => {
                          fieldRefs.current[row.key] = el;
                        }}
                        type="text"
                        inputMode="decimal"
                        value={displayAmountInput(row.key)}
                        onFocus={(e) => {
                          const cur = Number(values[row.key]) || 0;
                          setRawInputs((prev) => ({ ...prev, [row.key]: cur === 0 ? "" : String(cur) }));
                          setTimeout(() => e.target.select(), 0);
                        }}
                        onChange={(e) => handleAmountChange(row.key, e.target.value)}
                        onBlur={() => handleAmountBlur(row.key)}
                        onKeyDown={(e) => handleFieldKeyDown(row.key, e)}
                        aria-label={row.label}
                        className={amountInputCls}
                      />
                    </td>
                  </tr>
                ))}

                {/* CASH SALES (Formula) */}
                <tr className="bg-secondary/40">
                  <td colSpan={3} className="px-4 py-2.5 font-bold text-foreground">
                    CASH SALES
                  </td>
                  <td className="px-4 py-2.5 text-right font-bold text-foreground">
                    {formatDayEndAmount(computed.cashSales)}
                  </td>
                </tr>

                {/* Credit Collection Inputs */}
                {creditCollectionRows.map((row) => (
                  <tr key={row.key} className="hover:bg-secondary/25 transition-colors">
                    <td colSpan={3} className="px-4 py-2 font-medium text-foreground">
                      {row.label}
                    </td>
                    <td className="px-4 py-1.5 text-right">
                      <input
                        ref={(el) => {
                          fieldRefs.current[row.key] = el;
                        }}
                        type="text"
                        inputMode="decimal"
                        value={displayAmountInput(row.key)}
                        onFocus={(e) => {
                          const cur = Number(values[row.key]) || 0;
                          setRawInputs((prev) => ({ ...prev, [row.key]: cur === 0 ? "" : String(cur) }));
                          setTimeout(() => e.target.select(), 0);
                        }}
                        onChange={(e) => handleAmountChange(row.key, e.target.value)}
                        onBlur={() => handleAmountBlur(row.key)}
                        onKeyDown={(e) => handleFieldKeyDown(row.key, e)}
                        aria-label={row.label}
                        className={amountInputCls}
                      />
                    </td>
                  </tr>
                ))}

                {/* TOTAL CASH (Primary Highlighted Total) */}
                <tr className="bg-primary/10 border-y border-primary/25">
                  <td colSpan={3} className="px-4 py-2.5 font-extrabold text-primary">
                    TOTAL CASH
                  </td>
                  <td className="px-4 py-2.5 text-right font-extrabold text-primary text-[13px]">
                    {formatDayEndAmount(computed.totalCash)}
                  </td>
                </tr>

                {/* TOTAL CREDIT CUSTOMER LIST (AFTER CREDIT COLLECTION) */}
                <tr className="bg-secondary/70 border-y border-border">
                  <td colSpan={3} className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <Users size={14} className="text-primary shrink-0" /> Total Credit Customer List (After Credit Collection)
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right text-[10px] font-bold uppercase tracking-wide text-primary">
                    {creditCustomerSummary.customers.length}{" "}
                    {creditCustomerSummary.customers.length === 1 ? "Customer" : "Customers"}
                  </td>
                </tr>

                {/* Credit Customer Column Sub-Header */}
                <tr className="bg-secondary/30 text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                  <td className="px-4 py-1.5 text-left">Customer Name</td>
                  <td className="px-3 py-1.5 text-right">Credit Sales</td>
                  <td className="px-4 py-1.5 text-right">Collected</td>
                  <td className="px-4 py-1.5 text-right">Net Credit (MVR)</td>
                </tr>

                {creditCustomerSummary.customers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-3 text-center text-[11px] text-muted-foreground italic">
                      No outstanding credit customers after credit collection as of {formatDayEndDateDash(selectedDate)}.
                    </td>
                  </tr>
                ) : (
                  <>
                    {creditCustomerSummary.customers.map((cust, cIdx) => (
                      <tr key={`${cust.customerName}-${cIdx}`} className="hover:bg-secondary/25 transition-colors">
                        <td className="px-4 py-1.5 text-left">
                          <div className="flex items-start gap-1.5">
                            <span className="text-[10px] font-bold text-muted-foreground shrink-0 mt-0.5">
                              {cIdx + 1}.
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-foreground leading-tight break-words">
                                {cust.customerName}
                              </div>
                              {(cust.todayCreditSales > 0.005 || cust.todayCreditCollected > 0.005) && (
                                <div className="text-[10px] text-muted-foreground mt-0.5 flex flex-wrap gap-x-2">
                                  {cust.todayCreditSales > 0.005 && (
                                    <span>Today Credit: +{formatDayEndAmount(cust.todayCreditSales)}</span>
                                  )}
                                  {cust.todayCreditCollected > 0.005 && (
                                    <span className="text-primary font-medium">
                                      Today Collected: -{formatDayEndAmount(cust.todayCreditCollected)}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-1.5 text-right font-medium text-foreground">
                          {formatDayEndAmount(cust.creditSales)}
                        </td>
                        <td className="px-4 py-1.5 text-right font-medium text-primary">
                          {formatDayEndAmount(cust.creditCollected)}
                        </td>
                        <td className="px-4 py-1.5 text-right font-bold text-foreground">
                          {formatDayEndAmount(cust.balance)}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-primary/10 border-y border-primary/25 font-extrabold text-primary">
                      <td className="px-4 py-2 text-left uppercase tracking-wide text-[11px]">
                        TOTAL CREDIT CUSTOMERS ({creditCustomerSummary.customers.length})
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-foreground">
                        {formatDayEndAmount(creditCustomerSummary.totalCreditSales)}
                      </td>
                      <td className="px-4 py-2 text-right font-bold text-primary">
                        {formatDayEndAmount(creditCustomerSummary.totalCreditCollected)}
                      </td>
                      <td className="px-4 py-2 text-right text-[13px]">
                        MVR {formatDayEndAmount(creditCustomerSummary.totalBalance)}
                      </td>
                    </tr>
                  </>
                )}

                {/* DENOMINATION Section Header */}
                <tr className="bg-secondary/70 border-y border-border">
                  <td colSpan={4} className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <Banknote size={14} className="text-primary" /> Denomination Breakdown
                    </span>
                  </td>
                </tr>

                {/* Denomination Column Sub-Header */}
                <tr className="bg-secondary/30 text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                  <td className="px-4 py-1.5 text-right w-[34%]">Note / Coin</td>
                  <td className="px-3 py-1.5 text-right w-28">Count</td>
                  <td className="px-4 py-1.5 text-right w-32">Line Total</td>
                  <td className="px-4 py-1.5 text-right">Amount (MVR)</td>
                </tr>

                {/* Denomination Rows: 1000..1 */}
                {DAY_END_DENOMINATIONS.map((denom, idx) => {
                  const row = computed.denominationRows[idx];
                  const fieldKey = `denom_${denom}`;
                  return (
                    <tr key={denom} className="hover:bg-secondary/25 transition-colors">
                      <td className="px-4 py-1.5 text-right">
                        <span className="inline-flex items-center justify-end px-2 py-0.5 rounded bg-secondary/70 border border-border text-foreground font-semibold min-w-[60px]">
                          {denom.toLocaleString("en-US")}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <input
                          ref={(el) => {
                            fieldRefs.current[fieldKey] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          value={displayDenomInput(denom)}
                          onFocus={(e) => {
                            const cur = values.denominations[denom] || 0;
                            setRawInputs((prev) => ({ ...prev, [fieldKey]: cur === 0 ? "" : String(cur) }));
                            setTimeout(() => e.target.select(), 0);
                          }}
                          onChange={(e) => handleDenomChange(denom, e.target.value)}
                          onBlur={() => handleDenomBlur(denom)}
                          onKeyDown={(e) => handleFieldKeyDown(fieldKey, e)}
                          aria-label={`Denomination ${denom} count`}
                          className="w-24 ml-auto block px-2.5 py-1 text-right text-xs font-semibold tabular-nums text-foreground bg-input-background border border-border hover:border-primary/50 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 rounded-md transition-colors"
                        />
                      </td>
                      <td className="px-4 py-1.5 text-right font-medium text-foreground">
                        {formatDayEndAmount(row.amount)}
                      </td>
                      <td className="px-4 py-1.5 text-right text-muted-foreground/40" />
                    </tr>
                  );
                })}

                {/* TOTAL Denominations */}
                <tr className="bg-secondary/55 border-y border-border font-bold text-foreground">
                  <td colSpan={2} className="px-4 py-2.5 text-right uppercase tracking-wide text-[11px]">
                    TOTAL
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {formatDayEndAmount(computed.denominationTotal)}
                  </td>
                  <td className="px-4 py-2.5 text-right text-[13px]">
                    {formatDayEndAmount(computed.denominationTotal)}
                  </td>
                </tr>

                {/* LESS CASH IN DRAWER (FIXED 9,000.00) */}
                <tr className="bg-secondary/20">
                  <td colSpan={3} className="px-4 py-2 font-medium text-foreground">
                    <span className="inline-flex items-center gap-2">
                      LESS CASH IN DRAWER
                      <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-secondary border border-border text-muted-foreground">
                        Fixed
                      </span>
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right font-semibold text-foreground">
                    {formatDayEndAmount(FIXED_CASH_IN_DRAWER)}
                  </td>
                </tr>

                {/* SUB-TOTAL (After Drawer) */}
                <tr className="bg-secondary/35">
                  <td colSpan={3} className="px-4 py-2 font-semibold text-foreground">
                    SUB-TOTAL
                  </td>
                  <td className="px-4 py-2 text-right font-semibold text-foreground">
                    {formatDayEndAmount(computed.subTotalAfterDrawer)}
                  </td>
                </tr>

                {/* DEPOSIT CASH */}
                <tr className="bg-secondary/20">
                  <td colSpan={3} className="px-4 py-2 font-semibold text-foreground">
                    DEPOSIT CASH
                  </td>
                  <td className="px-4 py-2 text-right font-semibold text-foreground">
                    {formatDayEndAmount(computed.depositCash)}
                  </td>
                </tr>

                {/* SHORTAGE/EXCESS */}
                <tr
                  className={
                    computed.shortageExcess < -0.005
                      ? "bg-destructive/10 border-t border-destructive/25"
                      : computed.shortageExcess > 0.005
                      ? "bg-primary/10 border-t border-primary/25"
                      : "bg-primary/10 border-t border-primary/25"
                  }
                >
                  <td colSpan={3} className="px-4 py-3 font-bold uppercase tracking-wide text-foreground">
                    SHORTAGE / EXCESS
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-extrabold text-sm ${
                      computed.shortageExcess < -0.005
                        ? "text-destructive"
                        : computed.shortageExcess > 0.005
                        ? "text-primary"
                        : "text-primary"
                    }`}
                  >
                    MVR {formatDayEndAmount(computed.shortageExcess)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Side Panel: Live Reconciliation KPIs & Saved Day End Register */}
        <div className="xl:col-span-5 space-y-4 no-print">
          <div className="bg-card border border-border rounded-lg p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between border-b border-border/70 pb-2">
              <h4 className="text-xs font-bold uppercase tracking-wide text-foreground">
                Reconciliation Summary
              </h4>
              <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                {formatDayEndDateDash(selectedDate)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
              <div className="p-3 rounded-lg bg-secondary/45 border border-border">
                <div className="text-[10px] uppercase font-bold text-muted-foreground">Total Sales</div>
                <div className="text-base font-bold text-foreground mt-0.5">
                  MVR {formatDayEndAmount(values.totalSales)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-secondary/45 border border-border">
                <div className="text-[10px] uppercase font-bold text-muted-foreground">Expected Deposit Cash</div>
                <div className="text-base font-bold text-foreground mt-0.5">
                  MVR {formatDayEndAmount(computed.depositCash)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-secondary/45 border border-border">
                <div className="text-[10px] uppercase font-bold text-muted-foreground">Counted Net Cash</div>
                <div className="text-base font-bold text-foreground mt-0.5">
                  MVR {formatDayEndAmount(computed.subTotalAfterDrawer)}
                </div>
              </div>
              <div
                className={`p-3 rounded-lg border ${
                  computed.shortageExcess < -0.005
                    ? "bg-destructive/10 border-destructive/30 text-destructive"
                    : computed.shortageExcess > 0.005
                    ? "bg-primary/10 border-primary/30 text-primary"
                    : "bg-primary/10 border-primary/25 text-primary"
                }`}
              >
                <div className="text-[10px] uppercase font-bold opacity-85">
                  {computed.shortageExcess < -0.005
                    ? "Shortage"
                    : computed.shortageExcess > 0.005
                    ? "Excess"
                    : "Balanced"}
                </div>
                <div className="text-base font-bold mt-0.5">
                  MVR {formatDayEndAmount(computed.shortageExcess)}
                </div>
              </div>
              <div className="col-span-2 p-3 rounded-lg bg-secondary/45 border border-border flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] uppercase font-bold text-muted-foreground">
                    Total Credit Customers (After Collection)
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {creditCustomerSummary.customers.length}{" "}
                    {creditCustomerSummary.customers.length === 1 ? "customer" : "customers"} with pending credit balance
                  </div>
                </div>
                <div className="text-base font-bold text-primary shrink-0">
                  MVR {formatDayEndAmount(creditCustomerSummary.totalBalance)}
                </div>
              </div>
            </div>

            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Press <kbd className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[10px] font-semibold text-foreground">Enter</kbd> in any field to move to the next line. Sales, Transfer, Card &amp; Credit Collections auto-populate from live ERP records for the selected date (Cash in Drawer is fixed at MVR 9,000.00).
            </p>
          </div>

          <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 bg-secondary/50 border-b border-border flex items-center justify-between">
              <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <History size={14} className="text-primary" /> Saved Day End History ({savedReports.length})
              </span>
              {loadingSaved && <span className="text-[10px] text-muted-foreground">Loading...</span>}
            </div>

            {savedReports.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                No saved Day End reports yet for this company. Enter the denomination counts and click{" "}
                <strong className="text-foreground">Save Day End</strong>.
              </div>
            ) : (
              <div className="max-h-[60vh] overflow-y-auto divide-y divide-border/60">
                {savedReports.map((rec) => {
                  const recComputed = calculateDayEndSheet(
                    normalizeDayEndPayload(rec.payload as any, rec.date, rec.sheetNo || "1")
                  );
                  const isActive = rec.date === selectedDate;
                  return (
                    <div
                      key={rec.id}
                      onClick={() => setSelectedDate(rec.date)}
                      className={`px-4 py-2.5 flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                        isActive ? "bg-primary/10 border-l-2 border-l-primary" : "hover:bg-secondary/35"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-bold text-foreground">
                          <span className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[10px] tabular-nums">
                            #{rec.sheetNo || "-"}
                          </span>
                          <span className="tabular-nums">{formatDayEndDateDash(rec.date)}</span>
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                          Sales: MVR {formatDayEndAmount(Number(rec.payload?.totalSales) || 0)} · Cash: MVR{" "}
                          {formatDayEndAmount(recComputed.totalCash)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[11px] tabular-nums font-bold ${
                            recComputed.shortageExcess < -0.005
                              ? "text-destructive"
                              : recComputed.shortageExcess > 0.005
                              ? "text-primary"
                              : "text-muted-foreground"
                          }`}
                        >
                          {formatDayEndAmount(recComputed.shortageExcess)}
                        </span>
                        {!isReadOnlyAll && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteSaved(rec);
                            }}
                            className="p-1 text-destructive hover:bg-destructive/10 rounded transition-colors cursor-pointer"
                            title="Delete saved Day End"
                            aria-label="Delete saved Day End"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
