import React, { useState, useRef, useEffect, useMemo } from "react";
import { Upload, FileText, X, CircleCheck, AlertTriangle, Loader2, SlidersHorizontal, Download, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import type { CompanyBranch, Customer, Supplier } from "../types";
import { PRECONFIGURED_COMPANIES } from "../utils/appUtils";
import { DDMMYYYYDateInput } from "./SharedWidgets";
import {
  type MasterFormType,
  downloadBlankMasterFormPdf,
  downloadBlankDigitalFormHtml,
  parseDigitalFormFile,
  compressImageToBase64,
  readFileAsBase64,
  parseCsvMasterForm,
} from "../utils/masterFormUtils";
import { sanitizeCreditAmountInput, sanitizeCreditDaysInput } from "../utils/creditLimitUtils";
import {
  DEFAULT_PARTNER_COUNTRY,
  findDuplicateGstMatches,
  normalizePartnerCountry,
} from "../utils/partnerGstUtils";
import { DuplicateGstWarningBanner } from "./DuplicateGstWarningBanner";
import { Select } from "./SearchableSelect";

interface MasterFormUploadModalProps {
  open: boolean;
  formType: MasterFormType;
  company?: CompanyBranch | null;
  existingNames: string[];
  existingCustomers?: Customer[];
  existingSuppliers?: Supplier[];
  onClose: () => void;
  onConfirmCreate: (data: Record<string, any>) => Promise<boolean>;
}

const TITLE_MAP: Record<MasterFormType, string> = {
  customer: "Upload Filled Customer Form",
  supplier: "Upload Filled Supplier Form",
  user: "Upload Filled Employee (User) Form",
};

const CREATE_LABEL_MAP: Record<MasterFormType, string> = {
  customer: "Confirm & Create Customer",
  supplier: "Confirm & Create Supplier",
  user: "Confirm & Create Employee",
};

export function MasterFormUploadModal({
  open,
  formType,
  company,
  existingNames,
  existingCustomers = [],
  existingSuppliers = [],
  onClose,
  onConfirmCreate,
}: MasterFormUploadModalProps) {
  const [stage, setStage] = useState<"upload" | "parsing" | "review">("upload");
  const [statusText, setStatusText] = useState("");
  const [fileName, setFileName] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [modelMeta, setModelMeta] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [fallbackCompanyId, setFallbackCompanyId] = useState<string>(
    company?.id || PRECONFIGURED_COMPANIES[0]?.id || "city_sales"
  );
  const targetCompany =
    company || PRECONFIGURED_COMPANIES.find((c) => c.id === fallbackCompanyId) || PRECONFIGURED_COMPANIES[0];

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setStage("upload");
      setStatusText("");
      setFileName("");
      setErrorMsg("");
      setFormData({});
      setModelMeta("");
      setSaving(false);
    }
  }, [open, formType]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, saving, onClose]);

  if (!open) return null;

  const processFile = async (file: File) => {
    setErrorMsg("");
    setFileName(file.name);
    setStage("parsing");

    // Cancel any previous in-flight request
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const lower = file.name.toLowerCase();

      // 1. Instant local Interactive Digital Form (.html/.htm/.json) parsing (0ms, 100% exact)
      if (
        lower.endsWith(".html") ||
        lower.endsWith(".htm") ||
        lower.endsWith(".json") ||
        file.type === "text/html" ||
        file.type === "application/json"
      ) {
        setStatusText("Reading digital form responses...");
        const text = await file.text();
        const parsed = parseDigitalFormFile(formType, text);
        if ((formType === "customer" || formType === "supplier") && !String(parsed.country || "").trim()) {
          parsed.country = DEFAULT_PARTNER_COUNTRY;
        }
        setFormData(parsed);
        setModelMeta("Digital Form Direct Import");
        setStage("review");
        return;
      }

      // 2. Instant local CSV parsing (0ms)
      if (lower.endsWith(".csv") || file.type === "text/csv") {
        setStatusText("Reading CSV fields...");
        const text = await file.text();
        const parsed = parseCsvMasterForm(formType, text);
        if ((formType === "customer" || formType === "supplier") && !String(parsed.country || "").trim()) {
          parsed.country = DEFAULT_PARTNER_COUNTRY;
        }
        setFormData(parsed);
        setModelMeta("CSV Direct Parser (Instant)");
        setStage("review");
        return;
      }

      let base64Data = "";
      let mimeType = file.type || "application/pdf";

      if (file.type.startsWith("image/") || /\.(jpg|jpeg|png|webp)$/i.test(lower)) {
        setStatusText("Optimizing photo for fast AI reading...");
        const compressed = await compressImageToBase64(file, 1600, 0.82);
        base64Data = compressed.base64Data;
        mimeType = compressed.mimeType;
      } else if (lower.endsWith(".pdf") || file.type === "application/pdf") {
        if (file.size > 12 * 1024 * 1024) {
          throw new Error("PDF file is too large (max 12 MB).");
        }
        setStatusText("Reading PDF document...");
        base64Data = await readFileAsBase64(file);
        mimeType = "application/pdf";
      } else {
        throw new Error("Unsupported file format. Please upload a filled Digital Form (.html/.json), PDF, JPG/PNG photo, or CSV.");
      }

      setStatusText("Extracting form details with AI...");

      // 28s client-side safety timeout so the UI can never hang
      const timeoutId = setTimeout(() => controller.abort(), 28_000);
      let res: Response;
      try {
        res = await fetch("/api/ai/master-form/parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ formType, mimeType, base64Data }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error || "Could not extract form fields. Please try a clearer image or PDF.");
      }

      const extracted = json.data || {};
      if (formType === "user" && !extracted.password) {
        extracted.password = "123";
      }
      if ((formType === "customer" || formType === "supplier") && !String(extracted.country || "").trim()) {
        extracted.country = DEFAULT_PARTNER_COUNTRY;
      }
      setFormData(extracted);
      setModelMeta(
        `${json.modelUsed || "AI"} • ${((json.processingTimeMs || 0) / 1000).toFixed(1)}s`
      );
      setStage("review");
    } catch (err: any) {
      if (err?.name === "AbortError") {
        setErrorMsg("Request timed out or cancelled. Please try again with a clearer image or smaller PDF.");
      } else {
        setErrorMsg(err?.message || "Failed to read the uploaded form.");
      }
      setStage("upload");
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) processFile(f);
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) processFile(f);
  };

  const updateField = (key: string, val: any) => {
    setFormData((prev) => {
      const next = { ...prev, [key]: val };
      if (formType === "user" && ["basicSalary", "allowances", "overtime"].includes(key)) {
        next.totalSalary =
          (Number(next.basicSalary) || 0) +
          (Number(next.allowances) || 0) +
          (Number(next.overtime) || 0);
      }
      return next;
    });
  };

  const primaryName =
    formType === "user"
      ? String(formData.employeeName || "").trim()
      : String(formData.name || "").trim();

  const isDuplicate =
    Boolean(primaryName) &&
    existingNames.some((n) => n.trim().toLowerCase() === primaryName.toLowerCase());

  const duplicateGstMatches = useMemo(() => {
    if (formType !== "customer" && formType !== "supplier") return [];
    return findDuplicateGstMatches({
      gstNo: formData.gstNo,
      customers: existingCustomers,
      suppliers: existingSuppliers,
    });
  }, [formType, formData.gstNo, existingCustomers, existingSuppliers]);

  const handleConfirm = async () => {
    if (!primaryName) {
      toast.error(
        formType === "user"
          ? "Employee Name is required."
          : `${formType === "customer" ? "Customer" : "Supplier"} Name is required.`
      );
      return;
    }
    setSaving(true);
    try {
      const payload =
        formType === "customer" || formType === "supplier"
          ? { ...formData, country: normalizePartnerCountry(formData.country) }
          : formData;
      const ok = await onConfirmCreate(payload);
      if (ok) {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-[#0d1410]/70 flex items-center justify-center p-4"
      onClick={() => { if (!saving) onClose(); }}
    >
      <div
        className="bg-card border border-border rounded-lg shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border bg-muted/30 shrink-0">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="text-primary shrink-0" size={20} />
            <div>
              <h2 className="text-sm sm:text-base font-mono font-bold text-foreground">
                {TITLE_MAP[formType]}
              </h2>
              <p className="text-[11px] tabular-nums text-muted-foreground">
                {company?.name || "Active Company"} • Supports Digital Form (.html/.json), PDF, Photo (JPG/PNG), or CSV
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="p-1.5 rounded-lg bg-muted hover:bg-destructive/15 hover:text-destructive text-foreground transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {stage === "upload" && (
            <div className="space-y-4">
              {errorMsg && (
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs tabular-nums">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-lg p-10 text-center cursor-pointer transition-all ${
                  dragOver
                    ? "border-primary/25 bg-primary/10"
                    : "border-border hover:border-primary/40 hover:bg-muted/20"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".html,.htm,.json,.pdf,image/jpeg,image/png,image/webp,.csv"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <div className="w-12 h-12 rounded-lg bg-primary/15 text-primary flex items-center justify-center mx-auto mb-3">
                  <Upload size={24} />
                </div>
                <p className="text-sm font-mono font-bold text-foreground">
                  Drop filled digital form here or click to browse
                </p>
                <p className="text-xs tabular-nums text-muted-foreground mt-1">
                  Accepts filled Digital Form (.html / .json), PDF, phone photo (JPG/PNG), or CSV
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-muted/25 border border-border/60 text-xs tabular-nums">
                <span className="text-muted-foreground">
                  Download interactive blank digital form (type answers like Google Forms):
                </span>
                {formType === "customer" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {!company && (
                      <Select
                        aria-label="Select company for credit form"
                        value={targetCompany.id}
                        onChange={(e) => setFallbackCompanyId(e.target.value)}
                        className="px-2 py-1.5 rounded-lg bg-background border border-border text-xs font-semibold text-foreground"
                      >
                        {PRECONFIGURED_COMPANIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                    )}
                    <button
                      type="button"
                      onClick={() => downloadBlankDigitalFormHtml("customer", targetCompany, "cash")}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400 hover:bg-blue-500/25 font-bold transition-colors cursor-pointer"
                    >
                      <Download size={14} /> Cash Digital Form
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadBlankDigitalFormHtml("customer", targetCompany, "credit")}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-400 hover:bg-amber-500/25 font-bold transition-colors cursor-pointer"
                    >
                      <Download size={14} /> Credit Application (.html)
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadBlankMasterFormPdf("customer", targetCompany, "credit")}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600/10 hover:bg-amber-600/20 text-amber-800 dark:text-amber-300 border border-amber-600/30 font-semibold transition-colors cursor-pointer"
                      title={`Download printable 3-page Credit Application PDF for ${targetCompany.name}`}
                    >
                      Credit PDF
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => downloadBlankDigitalFormHtml(formType, targetCompany)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/15 text-primary hover:bg-primary/25 font-bold transition-colors cursor-pointer"
                    >
                      <Download size={14} /> Download Digital Form
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadBlankMasterFormPdf(formType, targetCompany)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-muted-foreground font-semibold transition-colors cursor-pointer"
                      title="Download printable blank PDF instead"
                    >
                      PDF
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {stage === "parsing" && (
            <div className="py-16 flex flex-col items-center justify-center text-center gap-3">
              <Loader2 size={36} className="text-primary animate-spin" />
              <div className="text-sm font-mono font-bold text-foreground">{statusText || "Processing..."}</div>
              <div className="text-xs tabular-nums text-muted-foreground flex items-center gap-1.5">
                <FileText size={13} /> {fileName}
              </div>
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort();
                  setStage("upload");
                }}
                className="mt-2 px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-xs tabular-nums font-semibold text-foreground cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          {stage === "review" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-primary/10 border border-primary/25 text-xs tabular-nums">
                <div className="flex items-center gap-2 text-primary font-bold">
                  <CircleCheck size={16} /> Extracted from {fileName}
                </div>
                <div className="flex items-center gap-2">
                  {modelMeta && <span className="text-[10px] text-muted-foreground">{modelMeta}</span>}
                  <button
                    type="button"
                    onClick={() => setStage("upload")}
                    className="flex items-center gap-1 px-2 py-1 rounded bg-card border border-border text-[11px] font-bold hover:bg-muted cursor-pointer"
                  >
                    <RotateCcw size={12} /> Re-upload
                  </button>
                </div>
              </div>

              {isDuplicate && (
                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-400 text-xs tabular-nums font-semibold">
                  <AlertTriangle size={15} className="shrink-0" />
                  Warning: "{primaryName}" already exists in this company's Master list.
                </div>
              )}

              {/* Customer / Supplier Review Fields */}
              {(formType === "customer" || formType === "supplier") && (
                <div className="space-y-3">
                  {/* AI Credit vs Non-Credit Customer Detection Banner */}
                  {formType === "customer" && (() => {
                    const isCredit = Boolean(
                      formData.isCreditCustomer ??
                        ((Number(formData.creditLimitDays) || 0) > 0 || (Number(formData.creditLimitAmount) || 0) > 0)
                    );
                    return (
                      <div
                        className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border text-xs tabular-nums ${
                          isCredit
                            ? "bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-300"
                            : "bg-blue-500/10 border-blue-500/40 text-blue-700 dark:text-blue-300"
                        }`}
                      >
                        <div>
                          <div className="font-bold">
                            {isCredit
                              ? "Detected: CREDIT USABLE CUSTOMER"
                              : "Detected: CASH / NON-CREDIT CUSTOMER"}
                          </div>
                          <div className="text-[11px] opacity-85 mt-0.5">
                            {isCredit
                              ? "Credit limit days and amount will be saved for this customer."
                              : "No credit facility (Credit Days: 0, Credit Limit: 0 MVR)."}
                          </div>
                        </div>
                        <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-card border border-border text-foreground font-bold cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={isCredit}
                            onChange={(e) => {
                              const enabled = e.target.checked;
                              setFormData((prev) => ({
                                ...prev,
                                isCreditCustomer: enabled,
                                creditLimitDays: enabled ? (prev.creditLimitDays ?? "") : "",
                                creditLimitAmount: enabled ? (prev.creditLimitAmount ?? "") : "",
                              }));
                            }}
                            className="accent-amber-600 w-3.5 h-3.5"
                          />
                          Credit Usable
                        </label>
                      </div>
                    );
                  })()}

                  {formType === "customer" && formData.creditApplication && (
                    <div className="p-3 rounded-lg bg-muted/30 border border-border/70 text-[11px] space-y-1">
                      <div className="font-bold text-foreground uppercase tracking-wide">
                        Credit Application Details Attached
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                        {formData.creditApplication.organizationType && (
                          <span>
                            Org: <strong className="text-foreground">{formData.creditApplication.organizationType}</strong>
                          </span>
                        )}
                        {formData.creditApplication.dateEstablished && (
                          <span>
                            Est.: <strong className="text-foreground">{formData.creditApplication.dateEstablished}</strong>
                          </span>
                        )}
                        {formData.creditApplication.bankName && (
                          <span>
                            Bank: <strong className="text-foreground">{formData.creditApplication.bankName}</strong>
                          </span>
                        )}
                        {(formData.creditApplication.authorizedPerson1 || formData.creditApplication.authorizedPerson2) && (
                          <span>
                            Authorized:{" "}
                            <strong className="text-foreground">
                              {[formData.creditApplication.authorizedPerson1, formData.creditApplication.authorizedPerson2]
                                .filter(Boolean)
                                .join(", ")}
                            </strong>
                          </span>
                        )}
                        {formData.creditApplication.approvedBy && (
                          <span>
                            Approved By: <strong className="text-foreground">{formData.creditApplication.approvedBy}</strong>
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      {formType === "customer" ? "Customer Name *" : "Supplier Name *"}
                    </label>
                    <input
                      type="text"
                      value={formData.name || ""}
                      onChange={(e) => updateField("name", e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                  {formType === "customer" ? (
                    <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                          Contact Number
                        </label>
                        <input
                          type="tel"
                          value={formData.phone || ""}
                          onChange={(e) => updateField("phone", e.target.value)}
                          className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                          WhatsApp Number
                        </label>
                        <input
                          type="tel"
                          value={formData.whatsappNumber || ""}
                          onChange={(e) => updateField("whatsappNumber", e.target.value)}
                          className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                          Viber Number
                        </label>
                        <input
                          type="tel"
                          value={formData.viberNumber || ""}
                          onChange={(e) => updateField("viberNumber", e.target.value)}
                          className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                        />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                        Phone / Mobile
                      </label>
                      <input
                        type="text"
                        value={formData.phone || ""}
                        onChange={(e) => updateField("phone", e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Email
                    </label>
                    <input
                      type="email"
                      value={formData.email || ""}
                      onChange={(e) => updateField("email", e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                        Address
                      </label>
                      <input
                        type="text"
                        value={formData.address || ""}
                        onChange={(e) => updateField("address", e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                        Country
                      </label>
                      <input
                        type="text"
                        placeholder="Maldives"
                        value={formData.country ?? DEFAULT_PARTNER_COUNTRY}
                        onChange={(e) => updateField("country", e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                      />
                    </div>
                  </div>
                  <div className={formType === "customer" ? "sm:col-span-2" : ""}>
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      GST / TIN No
                    </label>
                    <input
                      type="text"
                      value={formData.gstNo || ""}
                      onChange={(e) => updateField("gstNo", e.target.value)}
                      className={`w-full px-3 py-2 rounded-lg bg-background border text-sm font-mono text-foreground ${
                        duplicateGstMatches.length > 0 ? "border-amber-500 ring-1 ring-amber-500/30" : "border-border"
                      }`}
                    />
                    <DuplicateGstWarningBanner gstNo={formData.gstNo || ""} matches={duplicateGstMatches} />
                  </div>
                  {formType === "supplier" && (
                    <div>
                      <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                        Currency
                      </label>
                      <Select
                        value={formData.currency || "MVR"}
                        onChange={(e) => updateField("currency", e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                      >
                        <option value="MVR">MVR</option>
                        <option value="USD">USD</option>
                      </Select>
                    </div>
                  )}
                  {(formType === "supplier" ||
                    Boolean(
                      formData.isCreditCustomer ??
                        ((Number(formData.creditLimitDays) || 0) > 0 || (Number(formData.creditLimitAmount) || 0) > 0)
                    )) && (
                    <>
                      <div>
                        <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                          Credit Limit Days
                        </label>
                        <input
                          type="number"
                          min={0}
                          placeholder="e.g. 0 or 30"
                          value={formData.creditLimitDays ?? ""}
                          onChange={(e) => updateField("creditLimitDays", sanitizeCreditDaysInput(e.target.value))}
                          className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                          Credit Limit Amount (MVR)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          placeholder="e.g. 0 or 50000"
                          value={formData.creditLimitAmount ?? ""}
                          onChange={(e) => updateField("creditLimitAmount", sanitizeCreditAmountInput(e.target.value))}
                          className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                        />
                      </div>
                    </>
                  )}
                  </div>
                </div>
              )}

              {/* Employee / User Review Fields */}
              {formType === "user" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Employee Full Name *
                    </label>
                    <input
                      type="text"
                      value={formData.employeeName || ""}
                      onChange={(e) => updateField("employeeName", e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Employee ID
                    </label>
                    <input
                      type="text"
                      placeholder="Auto if blank"
                      value={formData.employeeId || ""}
                      onChange={(e) => updateField("employeeId", e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Role
                    </label>
                    <input
                      type="text"
                      value={formData.role || "Staff"}
                      onChange={(e) => updateField("role", e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Username
                    </label>
                    <input
                      type="text"
                      placeholder="Auto if blank"
                      value={formData.username || ""}
                      onChange={(e) => updateField("username", e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Login Password
                    </label>
                    <input
                      type="text"
                      value={formData.password ?? "123"}
                      onChange={(e) => updateField("password", e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Responsibility / Department
                    </label>
                    <input
                      type="text"
                      value={formData.responsibility || ""}
                      onChange={(e) => updateField("responsibility", e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Date of Birth
                    </label>
                    <DDMMYYYYDateInput
                      allowClear
                      value={formData.dateOfBirth || ""}
                      onChange={(val) => updateField("dateOfBirth", val)}
                      ariaLabel="Date of Birth"
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Date of Join
                    </label>
                    <DDMMYYYYDateInput
                      allowClear
                      value={formData.dateOfJoin || ""}
                      onChange={(val) => updateField("dateOfJoin", val)}
                      ariaLabel="Date of Join"
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Date of Rejoin
                    </label>
                    <DDMMYYYYDateInput
                      allowClear
                      value={formData.dateOfRejoin || ""}
                      onChange={(val) => updateField("dateOfRejoin", val)}
                      ariaLabel="Date of Rejoin"
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>

                  {/* Documents */}
                  {[
                    ["Passport", "passportNumber", "passportIssue", "passportExpiry"],
                    ["Work Permit", "workPermitNumber", "workPermitIssue", "workPermitExpiry"],
                    ["Visa", "visaNumber", "visaIssue", "visaExpiry"],
                    ["Insurance", "insuranceNumber", "insuranceIssue", "insuranceExpiry"],
                    ["Health / Medical", "healthMedicalNumber", "healthMedicalIssue", "healthMedicalExpiry"],
                  ].map(([label, numKey, issKey, expKey]) => (
                    <React.Fragment key={numKey}>
                      <div>
                        <label className="block text-[10px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                          {label} No
                        </label>
                        <input
                          type="text"
                          value={formData[numKey] || ""}
                          onChange={(e) => updateField(numKey, e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs tabular-nums text-foreground"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                          {label} Issue
                        </label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={formData[issKey] || ""}
                          onChange={(val) => updateField(issKey, val)}
                          ariaLabel={`${label} Issue`}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs tabular-nums text-foreground"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                          {label} Expiry
                        </label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={formData[expKey] || ""}
                          onChange={(val) => updateField(expKey, val)}
                          ariaLabel={`${label} Expiry`}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs tabular-nums text-foreground"
                        />
                      </div>
                    </React.Fragment>
                  ))}

                  {/* Payroll */}
                  <div>
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Basic Salary
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={formData.basicSalary ?? 0}
                      onChange={(e) => updateField("basicSalary", Number(e.target.value) || 0)}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Allowances
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={formData.allowances ?? 0}
                      onChange={(e) => updateField("allowances", Number(e.target.value) || 0)}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] tabular-nums font-bold text-muted-foreground uppercase mb-1">
                      Overtime (Total: {((Number(formData.basicSalary) || 0) + (Number(formData.allowances) || 0) + (Number(formData.overtime) || 0)).toLocaleString()})
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={formData.overtime ?? 0}
                      onChange={(e) => updateField("overtime", Number(e.target.value) || 0)}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm font-mono text-foreground"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {stage === "review" && (
          <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border bg-muted/20 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-muted hover:bg-muted/80 text-xs tabular-nums font-bold text-foreground cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleConfirm}
              className="flex items-center gap-2 px-5 py-2 rounded-lg bg-primary hover:bg-primary/90 text-white text-xs tabular-nums font-bold shadow cursor-pointer disabled:opacity-60"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <CircleCheck size={14} />}
              {saving ? "Creating..." : CREATE_LABEL_MAP[formType]}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
