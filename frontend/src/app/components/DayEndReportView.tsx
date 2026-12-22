import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  Download,
  History,
  Lock,
  Printer,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import type { StockEntry, Voucher } from "../types";
import { PRECONFIGURED_COMPANIES } from "../utils/appUtils";
import { DDMMYYYYDateInput } from "./SharedWidgets";
import {
  DAY_END_DENOMINATIONS,
  calculateDayEndSheet,
  computeDayEndAutoValues,
  createEmptyDenominations,
  formatDayEndAmount,
  formatDayEndDateDash,
  getNextDayEndSheetNo,
  normalizeDenominations,
  type DayEndDenomination,
  type DayEndInputValues,
  type SavedDayEndReport,
} from "../utils/dayEndUtils";
import { buildDayEndPdf, dayEndPdfFileName } from "../utils/dayEndPdf";

interface DayEndReportViewProps {
  entries: StockEntry[];
  vouchers: Voucher[];
  activeCompanyId?: string;
}

const INPUT_ORDER = [
  "sheetNo",
  "totalSales",
  "creditSales",
  "transfer",
  "card",
  "posCredit",
  "creditCollectionCashPos",
  "creditCollectionCashIfcr",
  "creditCollectionChequeOrCard",
  "creditCollectionTransferIfcr",
  "creditCollectionTransferPos",
  "denom_1000",
  "denom_500",
  "denom_100",
  "denom_50",
  "denom_20",
  "denom_10",
  "denom_5",
  "denom_2",
  "denom_1",
  "addExpenses",
  "lessCashInDrawer",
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

  // Raw string draft map so decimals like "17732." or "" type smoothly without jumping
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

  // Fetch saved Day End reports for active company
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
        setSavedReports(list);
        setLoadingSaved(false);
      }
    };
    void loadSaved();
    return () => {
      cancelled = true;
    };
  }, [activeCompanyId, isReadOnlyAll]);

  // Whenever selectedDate, company, or savedReports loads, populate from saved record or live ERP data
  useEffect(() => {
    const existing = savedReports.find((r) => r && r.date === selectedDate);
    if (existing && existing.payload) {
      const p = existing.payload;
      setValues({
        sheetNo: String(existing.sheetNo || p.sheetNo || "1"),
        date: selectedDate,
        totalSales: Number(p.totalSales) || 0,
        creditSales: Number(p.creditSales) || 0,
        transfer: Number(p.transfer) || 0,
        card: Number(p.card) || 0,
        posCredit: Number(p.posCredit) || 0,
        creditCollectionCashPos: Number(p.creditCollectionCashPos) || 0,
        creditCollectionCashIfcr: Number(p.creditCollectionCashIfcr) || 0,
        creditCollectionChequeOrCard: Number(p.creditCollectionChequeOrCard) || 0,
        creditCollectionTransferIfcr: Number(p.creditCollectionTransferIfcr) || 0,
        creditCollectionTransferPos: Number(p.creditCollectionTransferPos) || 0,
        denominations: normalizeDenominations(p.denominations),
        addExpenses: Number(p.addExpenses) || 0,
        lessCashInDrawer: Number(p.lessCashInDrawer) || 0,
      });
      setLoadedFromSavedId(existing.id);
      setRawInputs({});
      return;
    }

    // Carry forward the most recent saved "LESS CASH IN DRAWER" float if any
    const lastDrawer = savedReports.length > 0 ? Number(savedReports[0]?.payload?.lessCashInDrawer) || 0 : 0;
    const nextSheetNo = getNextDayEndSheetNo(savedReports);
    setValues(
      computeDayEndAutoValues(selectedDate, entries, vouchers, {
        sheetNo: nextSheetNo,
        lessCashInDrawer: lastDrawer,
        denominations: createEmptyDenominations(),
      })
    );
    setLoadedFromSavedId(null);
    setRawInputs({});
  }, [selectedDate, savedReports, activeCompanyId]);

  const handleSyncLiveErp = () => {
    const live = computeDayEndAutoValues(selectedDate, entries, vouchers, {
      sheetNo: values.sheetNo,
      lessCashInDrawer: values.lessCashInDrawer,
      denominations: values.denominations,
    });
    setValues((prev) => ({
      ...live,
      posCredit: prev.posCredit,
      denominations: prev.denominations,
      lessCashInDrawer: prev.lessCashInDrawer,
    }));
    setRawInputs({});
    toast.success(`Synced live ERP sales, credit collections & cash expenses for ${formatDayEndDateDash(selectedDate)}.`);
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
        const next = [savedRecord, ...filtered].sort((a, b) => b.date.localeCompare(a.date));
        localStorage.setItem(getStorageKey(activeCompanyId), JSON.stringify(next));
        return next;
      });
      setLoadedFromSavedId(savedRecord.id);
      toast.success(`Saved Day End #${savedRecord.sheetNo} for ${formatDayEndDateDash(selectedDate)}.`);
    } catch (err: any) {
      // Persist locally if server offline, notify clearly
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
        const next = [fallback, ...filtered].sort((a, b) => b.date.localeCompare(a.date));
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
    toast.info(`Deleted Day End for ${formatDayEndDateDash(rec.date)}.`);
  };

  const handleDownloadPdf = async () => {
    try {
      const doc = await buildDayEndPdf(values, activeCompanyId);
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

  const yellowRows: { key: keyof DayEndInputValues; label: string }[] = [
    { key: "totalSales", label: "TOTAL SALES" },
    { key: "creditSales", label: "CREDIT SALES" },
    { key: "transfer", label: "TRANSFER" },
    { key: "card", label: "CARD" },
    { key: "posCredit", label: "POS CREDIT" },
  ];

  const creditCollectionRows: { key: keyof DayEndInputValues; label: string }[] = [
    { key: "creditCollectionCashPos", label: "CREDIT COLLECTION CASH POS" },
    { key: "creditCollectionCashIfcr", label: "CREDIT COLLECTION CASH IFCR" },
    { key: "creditCollectionChequeOrCard", label: "CREDIT COLLECTION CHEQUE OR CARD" },
    { key: "creditCollectionTransferIfcr", label: "CREDIT COLLECTION TRANSFER IFCR" },
    { key: "creditCollectionTransferPos", label: "CREDIT COLLECTION TRANSFER POS" },
  ];

  return (
    <div className="space-y-4">
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 10mm;
          }
          body * {
            visibility: hidden !important;
          }
          .day-end-print-sheet,
          .day-end-print-sheet * {
            visibility: visible !important;
          }
          .day-end-print-sheet {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            max-width: 175mm !important;
            background: #ffffff !important;
            color: #000000 !important;
            box-shadow: none !important;
            border: none !important;
            padding: 0 !important;
            margin: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .day-end-print-sheet input {
            border: none !important;
            outline: none !important;
            box-shadow: none !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      {/* Top Action & Date Toolbar */}
      <div className="bg-card border border-border rounded-lg p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Calendar size={15} className="text-primary shrink-0" />
            <span className="text-xs font-bold uppercase text-muted-foreground">Day End Date:</span>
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
            className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
              loadedFromSavedId
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
            }`}
          >
            {loadedFromSavedId ? `Saved Sheet #${values.sheetNo}` : "Live ERP Draft (Unsaved)"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncLiveErp}
            className="px-3 py-2 bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Refresh Sales, Credit Collections & Cash Expenses from live ERP entries for this date"
          >
            <RefreshCw size={14} /> Sync Live ERP
          </button>

          {isReadOnlyAll ? (
            <span className="px-3 py-2 bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 rounded-lg text-xs font-bold flex items-center gap-1.5">
              <Lock size={14} /> Read-Only (All Companies)
            </span>
          ) : (
            <button
              type="button"
              onClick={handleSaveDayEnd}
              disabled={saving}
              className="px-3.5 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            >
              <Save size={14} /> {saving ? "Saving..." : "Save Day End"}
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadPdf}
            className="px-3 py-2 bg-card hover:bg-secondary text-foreground border border-border rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download size={14} /> PDF
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="px-3 py-2 bg-card hover:bg-secondary text-foreground border border-border rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Printer size={14} /> Print
          </button>
        </div>
      </div>

      {/* Main Content Grid: Reference Day End Sheet + Saved Register */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Exact Reference Day End Sheet */}
        <div className="xl:col-span-7 bg-white text-slate-950 border border-border rounded-lg shadow-sm p-4 sm:p-6 day-end-print-sheet">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-slate-900">
              {companyName} — Day End Report
            </h3>
            <span className="text-[11px] font-mono font-semibold text-slate-600">
              Currency: MVR
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-900 text-xs font-sans tabular-nums">
              <tbody>
                {/* Top Header Row: [Sheet No] | [DATE] | [DD-MM-YYYY] */}
                <tr className="border-b border-slate-900">
                  <td colSpan={2} className="border-r border-slate-900 p-0 text-center font-bold">
                    <input
                      ref={(el) => {
                        fieldRefs.current.sheetNo = el;
                      }}
                      type="text"
                      value={values.sheetNo}
                      onChange={(e) => setValues((prev) => ({ ...prev, sheetNo: e.target.value }))}
                      onKeyDown={(e) => handleFieldKeyDown("sheetNo", e)}
                      aria-label="Sheet Number"
                      className="w-full px-2 py-1.5 text-center font-bold text-slate-950 bg-transparent focus:outline-none focus:ring-2 focus:ring-inset focus:ring-slate-900"
                    />
                  </td>
                  <td className="border-r border-slate-900 px-2.5 py-1.5 text-right font-bold text-slate-950 whitespace-nowrap">
                    DATE
                  </td>
                  <td className="px-2.5 py-1.5 text-center font-bold text-slate-950 whitespace-nowrap">
                    {formatDayEndDateDash(selectedDate)}
                  </td>
                </tr>

                {/* Column Header Row */}
                <tr className="border-b border-slate-900 bg-slate-50">
                  <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 text-center font-bold text-slate-950">
                    DESCRIPTION
                  </td>
                  <td className="px-2.5 py-1.5 text-center font-bold text-slate-950 w-36 sm:w-40">
                    AMOUNT
                  </td>
                </tr>

                {/* Sales Breakdown Rows */}
                {yellowRows.map((row) => (
                  <tr key={row.key} className="border-b border-slate-900">
                    <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 font-medium text-slate-950">
                      {row.label}
                    </td>
                    <td className="p-0 bg-[#ffff00]">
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
                        className="w-full px-2.5 py-1.5 text-right font-semibold text-slate-950 bg-[#ffff00] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-slate-900"
                      />
                    </td>
                  </tr>
                ))}

                {/* CASH SALES (Formula) */}
                <tr className="border-b border-slate-900 bg-white">
                  <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 font-medium text-slate-950">
                    CASH SALES
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-semibold text-slate-950">
                    {formatDayEndAmount(computed.cashSales)}
                  </td>
                </tr>

                {/* Credit Collection Rows */}
                {creditCollectionRows.map((row) => (
                  <tr key={row.key} className="border-b border-slate-900">
                    <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 font-medium text-slate-950">
                      {row.label}
                    </td>
                    <td className="p-0 bg-[#ffff00]">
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
                        className="w-full px-2.5 py-1.5 text-right font-semibold text-slate-950 bg-[#ffff00] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-slate-900"
                      />
                    </td>
                  </tr>
                ))}

                {/* TOTAL CASH (Bold Formula) */}
                <tr className="border-b border-slate-900 bg-white">
                  <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 font-bold text-slate-950">
                    TOTAL CASH
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-bold text-slate-950">
                    {formatDayEndAmount(computed.totalCash)}
                  </td>
                </tr>

                {/* DENOMINATION Section Header */}
                <tr className="border-b border-slate-900 bg-slate-50">
                  <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 text-center font-bold text-slate-950">
                    DENOMINATION
                  </td>
                  <td className="px-2.5 py-1.5" />
                </tr>

                {/* Denomination Rows: 1000..1 */}
                {DAY_END_DENOMINATIONS.map((denom, idx) => {
                  const row = computed.denominationRows[idx];
                  const fieldKey = `denom_${denom}`;
                  return (
                    <tr key={denom} className="border-b border-slate-900">
                      <td className="border-r border-slate-900 px-2.5 py-1.5 text-right font-medium text-slate-950 w-[44%]">
                        {denom}
                      </td>
                      <td className="border-r border-slate-900 p-0 bg-[#ffff00] w-20">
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
                          className="w-full px-2 py-1.5 text-right font-semibold text-slate-950 bg-[#ffff00] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-slate-900"
                        />
                      </td>
                      <td className="border-r border-slate-900 px-2.5 py-1.5 text-right font-medium text-slate-950 w-28">
                        {formatDayEndAmount(row.amount)}
                      </td>
                      <td className="px-2.5 py-1.5" />
                    </tr>
                  );
                })}

                {/* TOTAL Denominations */}
                <tr className="border-b border-slate-900 bg-white">
                  <td className="border-r border-slate-900 px-2.5 py-1.5 text-right font-bold text-slate-950">
                    TOTAL
                  </td>
                  <td className="border-r border-slate-900 px-2 py-1.5" />
                  <td className="border-r border-slate-900 px-2.5 py-1.5 text-right font-bold text-slate-950">
                    {formatDayEndAmount(computed.denominationTotal)}
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-bold text-slate-950">
                    {formatDayEndAmount(computed.denominationTotal)}
                  </td>
                </tr>

                {/* ADD EXPENSES (Yellow editable) */}
                <tr className="border-b border-slate-900">
                  <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 font-medium text-slate-950">
                    ADD EXPENSES
                  </td>
                  <td className="p-0 bg-[#ffff00]">
                    <input
                      ref={(el) => {
                        fieldRefs.current.addExpenses = el;
                      }}
                      type="text"
                      inputMode="decimal"
                      value={displayAmountInput("addExpenses")}
                      onFocus={(e) => {
                        const cur = Number(values.addExpenses) || 0;
                        setRawInputs((prev) => ({ ...prev, addExpenses: cur === 0 ? "" : String(cur) }));
                        setTimeout(() => e.target.select(), 0);
                      }}
                      onChange={(e) => handleAmountChange("addExpenses", e.target.value)}
                      onBlur={() => handleAmountBlur("addExpenses")}
                      onKeyDown={(e) => handleFieldKeyDown("addExpenses", e)}
                      aria-label="Add Expenses"
                      className="w-full px-2.5 py-1.5 text-right font-semibold text-red-700 bg-[#ffff00] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-slate-900"
                    />
                  </td>
                </tr>

                {/* SUB-TOTAL (Denomination Total + Add Expenses) */}
                <tr className="border-b border-slate-900 bg-white">
                  <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 font-medium text-slate-950">
                    SUB-TOTAL
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-semibold text-slate-950">
                    {formatDayEndAmount(computed.subTotalWithExpenses)}
                  </td>
                </tr>

                {/* LESS CASH IN DRAWER (Editable white cell like reference) */}
                <tr className="border-b border-slate-900 bg-white">
                  <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 font-medium text-slate-950">
                    LESS CASH IN DRAWER
                  </td>
                  <td className="p-0 bg-white">
                    <input
                      ref={(el) => {
                        fieldRefs.current.lessCashInDrawer = el;
                      }}
                      type="text"
                      inputMode="decimal"
                      value={displayAmountInput("lessCashInDrawer")}
                      onFocus={(e) => {
                        const cur = Number(values.lessCashInDrawer) || 0;
                        setRawInputs((prev) => ({ ...prev, lessCashInDrawer: cur === 0 ? "" : String(cur) }));
                        setTimeout(() => e.target.select(), 0);
                      }}
                      onChange={(e) => handleAmountChange("lessCashInDrawer", e.target.value)}
                      onBlur={() => handleAmountBlur("lessCashInDrawer")}
                      onKeyDown={(e) => handleFieldKeyDown("lessCashInDrawer", e)}
                      aria-label="Less Cash in Drawer"
                      className="w-full px-2.5 py-1.5 text-right font-semibold text-slate-950 bg-white hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-slate-900"
                    />
                  </td>
                </tr>

                {/* SUB-TOTAL (After Drawer Float) */}
                <tr className="border-b border-slate-900 bg-white">
                  <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 font-medium text-slate-950">
                    SUB-TOTAL
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-semibold text-slate-950">
                    {formatDayEndAmount(computed.subTotalAfterDrawer)}
                  </td>
                </tr>

                {/* DEPOSIT CASH (= TOTAL CASH) */}
                <tr className="border-b border-slate-900 bg-white">
                  <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 font-medium text-slate-950">
                    DEPOSIT CASH
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-semibold text-slate-950">
                    {formatDayEndAmount(computed.depositCash)}
                  </td>
                </tr>

                {/* SHORTAGE/EXCESS */}
                <tr className="border-b border-slate-900 bg-white">
                  <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 font-medium text-slate-950">
                    SHORTAGE/EXCESS
                  </td>
                  <td
                    className={`px-2.5 py-1.5 text-right font-bold ${
                      computed.shortageExcess < -0.005
                        ? "text-red-700"
                        : computed.shortageExcess > 0.005
                        ? "text-emerald-700"
                        : "text-slate-950"
                    }`}
                  >
                    {formatDayEndAmount(computed.shortageExcess)}
                  </td>
                </tr>

                {/* CASH PAID TO OFFICE */}
                <tr className="bg-white">
                  <td colSpan={3} className="border-r border-slate-900 px-2.5 py-1.5 font-semibold text-slate-950">
                    CASH PAID TO OFFICE
                  </td>
                  <td className="px-2.5 py-1.5 text-right font-bold text-slate-950">
                    {formatDayEndAmount(computed.cashPaidToOffice)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Side Panel: Live Summary & Saved Day End Register */}
        <div className="xl:col-span-5 space-y-4 no-print">
          {/* Quick Reconciliation Status Card */}
          <div className="bg-card border border-border rounded-lg p-4 shadow-sm space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Day End Reconciliation Summary ({formatDayEndDateDash(selectedDate)})
            </h4>
            <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
              <div className="p-2.5 rounded-lg bg-secondary/40 border border-border">
                <div className="text-[10px] uppercase font-bold text-muted-foreground">Total Sales</div>
                <div className="text-sm font-extrabold font-mono text-foreground mt-0.5">
                  MVR {formatDayEndAmount(values.totalSales)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-secondary/40 border border-border">
                <div className="text-[10px] uppercase font-bold text-muted-foreground">Expected Deposit Cash</div>
                <div className="text-sm font-extrabold font-mono text-foreground mt-0.5">
                  MVR {formatDayEndAmount(computed.depositCash)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-secondary/40 border border-border">
                <div className="text-[10px] uppercase font-bold text-muted-foreground">Counted Net Cash</div>
                <div className="text-sm font-extrabold font-mono text-foreground mt-0.5">
                  MVR {formatDayEndAmount(computed.subTotalAfterDrawer)}
                </div>
              </div>
              <div
                className={`p-2.5 rounded-lg border ${
                  computed.shortageExcess < -0.005
                    ? "bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-400"
                    : computed.shortageExcess > 0.005
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
                    : "bg-primary/10 border-primary/25 text-primary"
                }`}
              >
                <div className="text-[10px] uppercase font-bold opacity-80">
                  {computed.shortageExcess < -0.005
                    ? "Shortage"
                    : computed.shortageExcess > 0.005
                    ? "Excess"
                    : "Matched"}
                </div>
                <div className="text-sm font-extrabold font-mono mt-0.5">
                  MVR {formatDayEndAmount(computed.shortageExcess)}
                </div>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Yellow cells are editable inputs (press <kbd className="px-1 py-0.5 rounded bg-secondary border border-border font-mono text-[10px]">Enter</kbd> to move to the next line). Sales, Transfer, Card, Credit Collections &amp; Cash Expenses auto-populate from ERP entries for the chosen date.
            </p>
          </div>

          {/* Saved Day End Register */}
          <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 bg-secondary/30 border-b border-border flex items-center justify-between">
              <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <History size={14} className="text-primary" /> Saved Day End History ({savedReports.length})
              </span>
              {loadingSaved && <span className="text-[10px] text-muted-foreground">Loading...</span>}
            </div>

            {savedReports.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                No saved Day End reports yet for this company. Fill in the denomination counts and click{" "}
                <strong className="text-foreground">Save Day End</strong>.
              </div>
            ) : (
              <div className="max-h-[420px] overflow-y-auto divide-y divide-border/60">
                {savedReports.map((rec) => {
                  const recComputed = calculateDayEndSheet({
                    ...computeDayEndAutoValues(rec.date, [], []),
                    ...(rec.payload || {}),
                    denominations: normalizeDenominations(rec.payload?.denominations),
                  });
                  const isActive = rec.date === selectedDate;
                  return (
                    <div
                      key={rec.id}
                      onClick={() => setSelectedDate(rec.date)}
                      className={`px-4 py-2.5 flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                        isActive ? "bg-primary/10" : "hover:bg-secondary/30"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-bold text-foreground">
                          <span className="px-1.5 py-0.5 rounded bg-secondary border border-border text-[10px] font-mono">
                            #{rec.sheetNo || "-"}
                          </span>
                          <span className="font-mono">{formatDayEndDateDash(rec.date)}</span>
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5 font-mono">
                          Sales: MVR {formatDayEndAmount(Number(rec.payload?.totalSales) || 0)} · Cash: MVR{" "}
                          {formatDayEndAmount(recComputed.totalCash)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[11px] font-mono font-bold ${
                            recComputed.shortageExcess < -0.005
                              ? "text-red-600 dark:text-red-400"
                              : recComputed.shortageExcess > 0.005
                              ? "text-emerald-600 dark:text-emerald-400"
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
                            className="p-1 text-red-500 hover:bg-red-500/10 rounded transition-colors cursor-pointer"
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
