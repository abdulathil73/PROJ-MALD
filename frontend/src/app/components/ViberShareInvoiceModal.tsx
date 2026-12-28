import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Loader2, Send, Share2, X } from "lucide-react";
import { toast } from "sonner";
import type { Customer, Product, StockEntry } from "../types";
import { buildInvoicePdf, invoicePdfFileName } from "../utils/invoicePdf";
import {
  buildInvoiceViberMessage,
  buildViberDirectUrl,
  copyTextReliably,
  findCustomerForInvoice,
  isMobileSharePreferred,
  openViberProtocol,
  resolveCustomerViberPhone,
  triggerPdfBlobDownload,
  uploadAndTryNativeViberPdf,
  uploadPdfForViberLink,
} from "../utils/viberDirect";
import { Select } from "./SearchableSelect";

/** Country codes offered in the popup; Maldives is the default. */
const COUNTRY_CODES: { code: string; label: string; minLen: number; maxLen: number }[] = [
  { code: "960", label: "Maldives (+960)", minLen: 7, maxLen: 7 },
  { code: "91", label: "India (+91)", minLen: 10, maxLen: 10 },
  { code: "94", label: "Sri Lanka (+94)", minLen: 9, maxLen: 9 },
  { code: "880", label: "Bangladesh (+880)", minLen: 10, maxLen: 10 },
  { code: "92", label: "Pakistan (+92)", minLen: 10, maxLen: 10 },
  { code: "977", label: "Nepal (+977)", minLen: 10, maxLen: 10 },
  { code: "971", label: "UAE (+971)", minLen: 9, maxLen: 9 },
  { code: "65", label: "Singapore (+65)", minLen: 8, maxLen: 8 },
  { code: "60", label: "Malaysia (+60)", minLen: 9, maxLen: 10 },
  { code: "44", label: "United Kingdom (+44)", minLen: 10, maxLen: 10 },
  { code: "1", label: "USA / Canada (+1)", minLen: 10, maxLen: 10 },
];

/** Check the local number for the chosen country. Returns an error message, or "" when valid. */
export function validateMobile(countryCode: string, rawNumber: string): string {
  const digits = rawNumber.replace(/[\s\-().]/g, "");
  if (!digits) return "Enter the customer's mobile number.";
  if (!/^[0-9]+$/.test(digits)) return "Use digits only (spaces and dashes are fine).";
  const c = COUNTRY_CODES.find((x) => x.code === countryCode);
  const local = digits.replace(/^0+/, "");
  if (c && (local.length < c.minLen || local.length > c.maxLen)) {
    return c.minLen === c.maxLen
      ? `${c.label.split(" (")[0]} mobile numbers have ${c.minLen} digits.`
      : `${c.label.split(" (")[0]} mobile numbers have ${c.minLen}–${c.maxLen} digits.`;
  }
  if (countryCode === "960" && !/^[79]/.test(local)) return "Maldives mobile numbers start with 7 or 9.";
  return "";
}

/** Split a resolved E.164 phone number into country code + local number for the form fields. */
function splitInitialPhone(invoice: StockEntry, customers?: Customer[]): { code: string; number: string } {
  const matchedCustomer = findCustomerForInvoice(invoice, customers);
  const resolved = resolveCustomerViberPhone(
    matchedCustomer,
    (invoice as any).partnerPhone,
    (invoice as any).partnerViberNumber
  );
  const raw = resolved.phone || String((invoice as any).partnerViberNumber || (invoice as any).partnerPhone || "").replace(/[^0-9+]/g, "");
  if (!raw || /^(n\/?a|none|-+)$/i.test(raw)) return { code: "960", number: "" };
  const digits = raw.replace(/^\+/, "").replace(/^00/, "");
  const hit = [...COUNTRY_CODES]
    .sort((a, b) => b.code.length - a.code.length)
    .find((c) => (raw.startsWith("+") || raw.startsWith("00") || digits.length > 7) && digits.startsWith(c.code));
  if (hit) return { code: hit.code, number: digits.slice(hit.code.length) };
  return { code: "960", number: digits };
}

/**
 * Fallback modal used when a customer (such as a Walk-in Customer) has no saved Viber/phone number yet.
 * Typing the number and pressing Enter uploads the invoice PDF, copies the ready message + PDF link,
 * and jumps straight into the customer's 1-on-1 Viber chat with the message pre-filled.
 */
export default function ViberShareInvoiceModal({
  invoice,
  products,
  customers = [],
  activeCompanyId,
  onClose,
}: {
  invoice: StockEntry;
  products: Product[];
  customers?: Customer[];
  activeCompanyId?: string;
  onClose: () => void;
}) {
  const initial = useMemo(() => splitInitialPhone(invoice, customers), [invoice, customers]);
  const [countryCode, setCountryCode] = useState(initial.code);
  const [mobile, setMobile] = useState(initial.number);
  const [touched, setTouched] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(true);
  const [pdfError, setPdfError] = useState("");
  const [sending, setSending] = useState(false);
  const [sharingFile, setSharingFile] = useState(false);
  const docRef = useRef<any>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const invoiceNo = invoice.invoiceNo || `INV-${invoice.id.slice(0, 6)}`;
  const fileName = invoicePdfFileName(invoice);
  const error = validateMobile(countryCode, mobile);
  const fullNumber = `+${countryCode}${mobile.replace(/[\s\-().]/g, "").replace(/^0+/, "")}`;

  // Build and host the exact invoice PDF up front so clicking Open in Viber / Enter is instant.
  useEffect(() => {
    let cancelled = false;
    setPreparing(true);
    buildInvoicePdf(invoice, products, activeCompanyId, { customers })
      .then(async (doc) => {
        if (cancelled) return;
        docRef.current = doc;
        const blob: Blob = doc.output("blob");
        setFile(new File([blob], fileName, { type: "application/pdf" }));
        const hostedUrl = await uploadPdfForViberLink(doc, fileName);
        if (!cancelled) {
          setPdfUrl(hostedUrl);
        }
      })
      .catch((err: any) => !cancelled && setPdfError(err?.message || "Could not prepare the invoice PDF."))
      .finally(() => {
        if (!cancelled) setPreparing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [invoice, products, activeCompanyId, fileName]);

  useEffect(() => {
    setTimeout(() => inputRef.current?.focus(), 60);
    // Capture phase: Esc closes only this popup, not the invoice preview or page underneath.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const canShareFile = (f: File | null) => {
    if (!f) return false;
    try {
      return typeof navigator !== "undefined" && typeof navigator.share === "function" && !!navigator.canShare?.({ files: [f] });
    } catch {
      return false;
    }
  };

  /** Primary action: open customer's exact Viber chat in 1 click with invoice text & hosted PDF link (synchronously when PDF is pre-warmed). */
  const handleDirectViber = async () => {
    setTouched(true);
    if (error) return;
    setSending(true);
    try {
      let resolvedPdfUrl = pdfUrl;
      const pdfBlob: Blob | null = file ? file : docRef.current ? docRef.current.output("blob") : null;

      // Fast synchronous launch when PDF URL is already prepared on mount (keeps browser user-gesture activation intact!)
      if (resolvedPdfUrl) {
        const message = buildInvoiceViberMessage({
          invoice,
          products,
          activeCompanyId,
          pdfUrl: resolvedPdfUrl,
        });
        const viberUrl = buildViberDirectUrl(fullNumber, message);
        void copyTextReliably(message);
        openViberProtocol(viberUrl);
        toast.success(
          `Viber chat opened for ${fullNumber} with invoice text & PDF link ready — press Enter (or Paste) to send.`,
          {
            duration: 7000,
            action: {
              label: "Open Viber",
              onClick: () => openViberProtocol(viberUrl),
            },
          }
        );
        onClose();
        return;
      }

      let sentViaApi = false;
      if (docRef.current) {
        const baseMsg = buildInvoiceViberMessage({
          invoice,
          products,
          activeCompanyId,
          pdfUrl: null,
        });
        const uploaded = await uploadAndTryNativeViberPdf({
          doc: docRef.current,
          fileName,
          phone: fullNumber,
          caption: baseMsg,
        });
        if (uploaded.pdfUrl) {
          resolvedPdfUrl = uploaded.pdfUrl;
          setPdfUrl(uploaded.pdfUrl);
        }
        sentViaApi = uploaded.sentViaApi;
      }

      if (sentViaApi) {
        toast.success(`Invoice PDF (${fileName}) sent directly to ${fullNumber} on Viber!`, { duration: 6000 });
        onClose();
        return;
      }

      const message = buildInvoiceViberMessage({
        invoice,
        products,
        activeCompanyId,
        pdfUrl: resolvedPdfUrl,
      });
      const viberUrl = buildViberDirectUrl(fullNumber, message);
      void copyTextReliably(message);
      openViberProtocol(viberUrl);

      if (!isMobileSharePreferred() && !resolvedPdfUrl && pdfBlob) {
        setTimeout(() => {
          triggerPdfBlobDownload(pdfBlob, fileName);
        }, 900);
      }

      toast.success(
        resolvedPdfUrl
          ? `Viber chat opened for ${fullNumber} with invoice text & PDF link ready — press Enter (or Paste) to send.`
          : `Viber chat opened for ${fullNumber} with invoice text ready (copied to clipboard).`,
        {
          duration: 7000,
          action: {
            label: "Open Viber",
            onClick: () => openViberProtocol(viberUrl),
          },
        }
      );
      onClose();
    } finally {
      setSending(false);
    }
  };

  const handleShareNativeFile = async () => {
    if (!file || !canShareFile(file)) return;
    setSharingFile(true);
    try {
      await navigator.share({ files: [file], title: `Invoice ${invoiceNo}`, text: `Invoice ${invoiceNo}` });
      toast.success(`Invoice PDF handed to share sheet for ${fullNumber}.`);
      onClose();
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        toast.error(`File sharing failed: ${err?.message || "unknown error"}.`);
      }
    } finally {
      setSharingFile(false);
    }
  };

  const handleDownload = () => {
    if (!docRef.current) return;
    docRef.current.save(fileName);
    toast.success(`Downloaded ${fileName}.`);
  };

  const showError = touched && !!error;
  const supportsFileShare = canShareFile(file);

  return (
    <div data-own-escape className="fixed inset-0 z-[120] bg-black/55 flex items-center justify-center p-3" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="viber-share-title">
      <div className="w-full max-w-md bg-card border border-border rounded-xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-border">
          <div>
            <h2 id="viber-share-title" className="text-base font-bold text-foreground">Send Invoice via Viber</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {invoiceNo} · {invoice.partner || "Walk-in Customer"}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-secondary text-muted-foreground cursor-pointer" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <form
          className="px-5 py-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            handleDirectViber();
          }}
        >
          <div className="grid grid-cols-[150px_1fr] gap-2">
            <div>
              <label htmlFor="viber-cc" className="block text-[11px] font-semibold text-muted-foreground mb-1">Country code</label>
              <Select
                id="viber-cc"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="w-full px-2 py-2 border border-border rounded-lg bg-input-background text-foreground text-sm"
              >
                {COUNTRY_CODES.map((c) => (
                  <option key={c.code} value={c.code}>{c.label}</option>
                ))}
              </Select>
            </div>
            <div>
              <label htmlFor="viber-mobile" className="block text-[11px] font-semibold text-muted-foreground mb-1">Customer Viber / Mobile Number</label>
              <input
                id="viber-mobile"
                ref={inputRef}
                type="tel"
                inputMode="tel"
                autoComplete="off"
                placeholder={countryCode === "960" ? "e.g. 7771234" : "Mobile number"}
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                onBlur={() => setTouched(true)}
                aria-invalid={showError}
                aria-describedby="viber-mobile-msg"
                className={`w-full px-3 py-2 border rounded-lg bg-input-background text-foreground text-sm ${showError ? "border-red-500" : "border-border"}`}
              />
            </div>
          </div>
          <div id="viber-mobile-msg" className={`text-xs ${showError ? "text-red-600" : "text-muted-foreground"}`}>
            {showError
              ? error
              : error
              ? "No Viber/mobile number saved on this customer. Enter it once and press Enter."
              : `Opens Viber chat directly to ${fullNumber} with the invoice details & PDF link pre-typed — just press Enter in Viber to send.`}
          </div>

          <div className="text-[11px] text-muted-foreground bg-secondary/40 border border-border rounded-lg px-3 py-2 leading-relaxed">
            {preparing
              ? `Preparing invoice PDF link (${fileName})…`
              : pdfUrl
              ? `Invoice PDF link ready (${fileName}). Pressing Enter opens Viber directly to ${!error ? fullNumber : "the customer"} with the message pre-filled (also copied to clipboard).`
              : `Invoice summary ready. Pressing Enter opens Viber directly to ${!error ? fullNumber : "the customer"} with the message pre-filled.`}
          </div>

          {pdfError && <div className="text-xs text-red-600">Could not prepare the invoice PDF: {pdfError}</div>}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleDownload}
                disabled={!docRef.current}
                className="px-2.5 py-2 rounded-lg border border-border bg-secondary/40 hover:bg-secondary text-foreground text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                title="Download raw PDF file"
              >
                <Download size={13} /> PDF
              </button>
              {supportsFileShare && (
                <button
                  type="button"
                  onClick={handleShareNativeFile}
                  disabled={!file || sharingFile}
                  className="px-2.5 py-2 rounded-lg border border-border bg-secondary/40 hover:bg-secondary text-foreground text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  title="Attach raw PDF file via device share menu"
                >
                  <Share2 size={13} /> Share File
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg border border-border text-xs font-semibold text-foreground hover:bg-secondary cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                disabled={preparing || sending}
                className="px-4 py-2 rounded-lg bg-[#7360f2] hover:bg-[#5e4bd8] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                {preparing || sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                {preparing ? "Preparing PDF…" : "Open in Viber"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
