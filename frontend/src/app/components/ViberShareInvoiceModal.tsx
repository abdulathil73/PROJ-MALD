import { useEffect, useMemo, useRef, useState } from "react";
import { Download, ExternalLink, Loader2, Send, X } from "lucide-react";
import { toast } from "sonner";
import type { Product, StockEntry } from "../types";
import { buildInvoicePdf } from "../utils/invoicePdf";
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

/** Customer number already on the invoice, split into country code + local number when possible. */
function prefillFromInvoice(invoice: StockEntry): { code: string; number: string } {
  const raw = String((invoice as any).partnerPhone || "").replace(/[^0-9+]/g, "");
  if (!raw) return { code: "960", number: "" };
  const digits = raw.replace(/^\+/, "").replace(/^00/, "");
  const hit = [...COUNTRY_CODES].sort((a, b) => b.code.length - a.code.length).find((c) => (raw.startsWith("+") || raw.startsWith("00")) && digits.startsWith(c.code));
  if (hit) return { code: hit.code, number: digits.slice(hit.code.length) };
  return { code: "960", number: digits };
}

/**
 * "Send Invoice via Viber": builds the invoice's existing PDF and hands it to the device's share sheet,
 * where the user picks Viber and the customer's chat. Free: no Viber API is used. Nothing about the
 * invoice is changed, and the entered number is not stored.
 */
export default function ViberShareInvoiceModal({
  invoice,
  products,
  activeCompanyId,
  onClose,
}: {
  invoice: StockEntry;
  products: Product[];
  activeCompanyId?: string;
  onClose: () => void;
}) {
  const initial = useMemo(() => prefillFromInvoice(invoice), [invoice]);
  const [countryCode, setCountryCode] = useState(initial.code);
  const [mobile, setMobile] = useState(initial.number);
  const [touched, setTouched] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [pdfError, setPdfError] = useState("");
  const [sharing, setSharing] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [viberHint, setViberHint] = useState("");
  const docRef = useRef<any>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const invoiceNo = invoice.invoiceNo || `INV-${invoice.id.slice(0, 6)}`;
  const fileName = `Invoice_${invoiceNo.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;
  const error = validateMobile(countryCode, mobile);
  const fullNumber = `+${countryCode}${mobile.replace(/[\s\-().]/g, "").replace(/^0+/, "")}`;

  // Build the exact invoice PDF up front, so the share sheet can open straight from the click.
  useEffect(() => {
    let cancelled = false;
    buildInvoicePdf(invoice, products, activeCompanyId)
      .then((doc) => {
        if (cancelled) return;
        docRef.current = doc;
        const blob: Blob = doc.output("blob");
        setFile(new File([blob], fileName, { type: "application/pdf" }));
      })
      .catch((err: any) => !cancelled && setPdfError(err?.message || "Could not prepare the invoice PDF."));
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

  const canShareFile = (f: File) => {
    try {
      return typeof navigator !== "undefined" && typeof navigator.share === "function" && !!navigator.canShare?.({ files: [f] });
    } catch {
      return false;
    }
  };

  const handleShare = async () => {
    setTouched(true);
    if (error || !file) return;
    // Copy the number so it can be pasted into Viber's contact search if the customer isn't saved.
    navigator.clipboard?.writeText?.(fullNumber).catch(() => {});
    if (!canShareFile(file)) {
      setFallback(true);
      return;
    }
    setSharing(true);
    try {
      await navigator.share({ files: [file], title: `Invoice ${invoiceNo}`, text: `Invoice ${invoiceNo}` });
      // The share sheet only reports that an app accepted the file, not that the message was sent.
      toast.success(`Invoice PDF handed to the app you chose. In Viber, open ${fullNumber}'s chat and press Send.`, { duration: 9000 });
      onClose();
    } catch (err: any) {
      if (err?.name === "AbortError") {
        toast.info("Sharing cancelled. Nothing was sent.");
      } else {
        toast.error(`Sharing failed: ${err?.message || "unknown error"}. You can download the PDF and attach it in Viber.`);
        setFallback(true);
      }
    } finally {
      setSharing(false);
    }
  };

  const handleDownload = () => {
    if (!docRef.current) return;
    docRef.current.save(fileName);
    toast.success(`Downloaded ${fileName}. Attach it in the customer's Viber chat.`);
  };

  const handleOpenViber = () => {
    setViberHint("");
    window.location.href = `viber://chat?number=${encodeURIComponent(fullNumber)}`;
    // If the page is still in front after a moment, Viber most likely did not open.
    window.setTimeout(() => {
      if (document.visibilityState === "visible" && document.hasFocus()) {
        setViberHint("If Viber did not open, it may not be installed on this device. Download the PDF and send it from a device that has Viber.");
      }
    }, 1800);
  };

  const showError = touched && !!error;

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
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-secondary text-muted-foreground" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <form
          className="px-5 py-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            handleShare();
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
              <label htmlFor="viber-mobile" className="block text-[11px] font-semibold text-muted-foreground mb-1">Customer mobile number</label>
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
            {showError ? error : error ? "" : `Send to ${fullNumber}. The number is copied for you to search in Viber; it is not saved.`}
          </div>

          <div className="text-[11px] text-muted-foreground bg-secondary/40 border border-border rounded-lg px-3 py-2 leading-relaxed">
            Your device's share menu will open with <strong>{fileName}</strong> attached. Choose <strong>Viber</strong>, pick the
            customer's chat, then press <strong>Send</strong> in Viber. The share menu cannot open a specific Viber chat
            automatically, so you choose the customer there.
          </div>

          {pdfError && <div className="text-xs text-red-600">Could not prepare the invoice PDF: {pdfError}</div>}

          {fallback && (
            <div className="text-xs border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 rounded-lg px-3 py-2.5 space-y-2">
              <div>
                This browser can't share files directly (common on desktop computers). Download the PDF, open Viber, and attach it
                in the customer's chat.
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={handleDownload} className="px-2.5 py-1.5 rounded-md bg-card border border-border text-foreground font-semibold inline-flex items-center gap-1.5 hover:bg-secondary">
                  <Download size={13} /> Download PDF
                </button>
                <button type="button" onClick={handleOpenViber} disabled={!!error} className="px-2.5 py-1.5 rounded-md bg-[#7360f2] text-white font-semibold inline-flex items-center gap-1.5 hover:bg-[#5e4bd8] disabled:opacity-50">
                  <ExternalLink size={13} /> Open Viber chat
                </button>
              </div>
              {viberHint && <div>{viberHint}</div>}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-lg border border-border text-sm font-semibold text-foreground hover:bg-secondary">
              Cancel
            </button>
            <button
              type="submit"
              disabled={!file || sharing}
              className="px-3.5 py-2 rounded-lg bg-[#7360f2] hover:bg-[#5e4bd8] text-white text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {!file || sharing ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              {!file ? "Preparing PDF…" : "Share Invoice"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
