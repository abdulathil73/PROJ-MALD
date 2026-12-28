import type { Customer, Product, StockEntry, Supplier } from "../types";
import {
  PRECONFIGURED_COMPANIES,
  fmtAmount,
  formatDDMMYYYY,
  formatDocumentReference,
  getStockEntryGrandTotal,
} from "./appUtils";
import { buildInvoicePdf, invoicePdfFileName } from "./invoicePdf";
import {
  PAYMENT_METHOD_LABELS,
  getNormalizedEntryPayments,
} from "./splitPaymentUtils";

/** Known international calling codes ordered longest-first for clean E.164 normalization. */
const KNOWN_COUNTRY_CODES = [
  "960", // Maldives (default)
  "880", // Bangladesh
  "977", // Nepal
  "971", // UAE
  "94",  // Sri Lanka
  "92",  // Pakistan
  "91",  // India
  "65",  // Singapore
  "60",  // Malaysia
  "44",  // UK
  "1",   // USA / Canada
];

/** Keep Viber protocol URLs safely under Windows shell URI length limits (~2,000 chars). */
const MAX_VIBER_DRAFT_CHARS = 1350;

export type ResolvedViberPhoneSource =
  | "invoiceViber"
  | "viberNumber"
  | "phone"
  | "partnerPhone"
  | "whatsappNumber"
  | null;

/**
 * Normalize a raw phone/Viber number into clean international E.164 format (e.g. "+9607776831").
 * Local 7-digit Maldives numbers automatically get "+960". Returns "" for empty/invalid values.
 */
export function normalizeViberPhone(
  raw?: string | null,
  defaultCountryCode = "960"
): string {
  const text = String(raw || "").trim();
  if (!text || /^(n\/?a|none|null|undefined|-+)$/i.test(text)) return "";

  const hasExplicitPlus = text.startsWith("+");
  const hasDoubleZero = text.startsWith("00");
  const digits = text.replace(/\D/g, "");
  if (digits.length < 7) return "";

  if (hasExplicitPlus) {
    return `+${digits}`;
  }
  if (hasDoubleZero) {
    const stripped = digits.replace(/^00/, "");
    return stripped.length >= 7 ? `+${stripped}` : "";
  }

  // Standard 7-digit Maldives local number (e.g. 7776831, 9525987, 3312345)
  if (defaultCountryCode === "960" && digits.length === 7) {
    return `+960${digits}`;
  }
  // 10-digit Maldives number already prefixed with 960 (e.g. 9607776831)
  if (digits.startsWith("960") && digits.length === 10) {
    return `+${digits}`;
  }
  // Other explicit international numbers stored without "+"
  const matchedPrefix = KNOWN_COUNTRY_CODES.find(
    (code) => code !== "1" && digits.startsWith(code) && digits.length >= code.length + 7
  );
  if (matchedPrefix) {
    return `+${digits}`;
  }

  const local = digits.replace(/^0+/, "");
  if (local.length < 7) return "";
  return `+${defaultCountryCode}${local}`;
}

/** Find the matching Customer record for an invoice/sales entry by ID or case-insensitive name. */
export function findCustomerForInvoice(
  invoice: StockEntry | null | undefined,
  customers: Customer[] = []
): Customer | undefined {
  if (!invoice || !Array.isArray(customers) || customers.length === 0) return undefined;
  const anyInv = invoice as any;
  const idMatch = anyInv.customerId || anyInv.partnerId;
  if (idMatch) {
    const byId = customers.find((c) => c && c.id === idMatch);
    if (byId) return byId;
  }
  const partnerKey = String(invoice.partner || "").trim().toLowerCase();
  if (!partnerKey || partnerKey === "walk-in customer" || partnerKey === "n/a") return undefined;
  return customers.find(
    (c) => c && String(c.name || "").trim().toLowerCase() === partnerKey
  );
}

/**
 * Resolve the best Viber number for a customer, prioritizing any explicit Viber number
 * typed directly on the invoice (e.g. walk-in Cash Invoice), then the customer's saved
 * Viber Number, Contact Phone, invoice-level partnerPhone, and WhatsApp Number.
 */
export function resolveCustomerViberPhone(
  customer?: Partial<Customer> | null,
  fallbackPhone?: string | null,
  invoiceViberNumber?: string | null
): { phone: string; source: ResolvedViberPhoneSource } {
  const candidates: { raw?: string | null; source: Exclude<ResolvedViberPhoneSource, null> }[] = [
    { raw: invoiceViberNumber, source: "invoiceViber" },
    { raw: customer?.viberNumber, source: "viberNumber" },
    { raw: customer?.phone, source: "phone" },
    { raw: fallbackPhone, source: "partnerPhone" },
    { raw: customer?.whatsappNumber, source: "whatsappNumber" },
  ];

  for (const c of candidates) {
    const normalized = normalizeViberPhone(c.raw);
    if (normalized) {
      return { phone: normalized, source: c.source };
    }
  }
  return { phone: "", source: null };
}

/** Safely trim a draft message to fit Viber protocol limits while always preserving any PDF URL at the end. */
function fitViberDraftMessage(message: string): string {
  if (message.length <= MAX_VIBER_DRAFT_CHARS) return message;
  const urlMatch = message.match(/https?:\/\/\S+/);
  const tail = urlMatch ? `\n\nPDF: ${urlMatch[0]}` : "";
  const budget = Math.max(200, MAX_VIBER_DRAFT_CHARS - tail.length - 4);
  return `${message.slice(0, budget).trimEnd()}...${tail}`;
}

/**
 * Build a direct Viber deep-link URI.
 * - With a customer phone: opens that exact customer's 1-on-1 Viber chat with `draft` pre-typed,
 *   so the user only presses Enter to send.
 * - Without a phone: opens Viber's forward picker with `text` pre-filled.
 */
export function buildViberDirectUrl(phone: string, message: string): string {
  const normalized = normalizeViberPhone(phone);
  const safeMsg = fitViberDraftMessage(message);
  if (normalized) {
    const base = `viber://chat?number=${encodeURIComponent(normalized)}`;
    return safeMsg ? `${base}&draft=${encodeURIComponent(safeMsg)}` : base;
  }
  return `viber://forward?text=${encodeURIComponent(safeMsg)}`;
}

/** Build a clean, ready-to-send Viber message for any Sales Invoice, Quotation, Delivery Note, or Credit Note. */
export function buildInvoiceViberMessage({
  invoice,
  products,
  activeCompanyId,
  pdfUrl,
}: {
  invoice: StockEntry;
  products: Product[];
  activeCompanyId?: string;
  pdfUrl?: string | null;
}): string {
  const postedCompanyId =
    (invoice as any)?.companyId ||
    (invoice as any)?.branchId ||
    (activeCompanyId && activeCompanyId !== "all" ? activeCompanyId : "fb_evening");
  const company =
    PRECONFIGURED_COMPANIES.find((c) => c && c.id === postedCompanyId) ||
    PRECONFIGURED_COMPANIES[0];
  const companyName = (company?.name || "RJ Group").toUpperCase();

  const invoiceNo = invoice.invoiceNo || `INV-${invoice.id.slice(0, 6)}`;
  const isQuotation =
    invoice.subType === "quotation" || invoiceNo.toUpperCase().startsWith("QTN");
  const isDeliveryNote =
    invoice.subType === "delivery_note" || invoiceNo.toUpperCase().startsWith("DN");
  const isCreditNote =
    invoice.subType === "credit_note" || invoiceNo.toUpperCase().startsWith("CN");
  const docTitle = isQuotation
    ? "SALES QUOTATION"
    : isDeliveryNote
    ? "DELIVERY NOTE"
    : isCreditNote
    ? "CREDIT NOTE"
    : invoice.paymentType === "credit"
    ? "CREDIT INVOICE"
    : "TAX INVOICE";

  const isUsd = invoice.currency === "USD";
  const sym = isUsd ? "$" : "MVR ";
  const grandTotal = getStockEntryGrandTotal(invoice);

  const itemsList =
    invoice.items && invoice.items.length > 0
      ? invoice.items
      : invoice.productId
      ? [
          {
            productId: invoice.productId,
            productName: invoice.productName,
            quantity: invoice.quantity || 1,
            pricePerUnit: invoice.pricePerUnit || 0,
            grandTotal,
          },
        ]
      : [];

  const maxPreviewLines = 6;
  const itemLines = itemsList.slice(0, maxPreviewLines).map((it: any) => {
    const prod = products.find((p) => p && p.id === it.productId);
    const name = prod?.name || it.productName || "Item";
    const qty = Number(it.quantity || 0);
    const unit = it.unit || prod?.unit || "";
    const lineTotal = Number(it.grandTotal ?? it.subTotal ?? qty * Number(it.pricePerUnit || 0));
    return isDeliveryNote
      ? `• ${qty}${it.packingType ? ` (${it.packingType})` : ""} x ${name}`
      : `• ${qty}${it.packingType ? ` (${it.packingType})` : ""} x ${name} — ${sym}${fmtAmount(lineTotal)}`;
  });
  if (itemsList.length > maxPreviewLines) {
    itemLines.push(`• ...and ${itemsList.length - maxPreviewLines} more item(s)`);
  }

  const normalizedPays = getNormalizedEntryPayments(invoice);
  const paymentSummary =
    normalizedPays.length > 1
      ? normalizedPays
          .map((p) => `${PAYMENT_METHOD_LABELS[p.method]} ${sym}${fmtAmount(p.amount)}`)
          .join(" + ")
      : PAYMENT_METHOD_LABELS[
          (normalizedPays[0]?.method || invoice.paymentType || "cash") as keyof typeof PAYMENT_METHOD_LABELS
        ] || (invoice.paymentType || "Cash").toUpperCase();

  const refText = formatDocumentReference(invoice.note);
  const lines: string[] = [
    `*${companyName}*`,
    `*${docTitle} #${invoiceNo}*`,
    `Date: ${formatDDMMYYYY(invoice.date)}`,
    `Customer: ${invoice.partner || "Walk-in Customer"}`,
    ...(refText ? [`Reference: ${refText}`] : []),
  ];

  if (pdfUrl) {
    lines.push("", `Invoice PDF (Open / Download):`, pdfUrl);
  }

  if (itemLines.length > 0) {
    lines.push("", `Items (${itemsList.length}):`, ...itemLines);
  }

  if (!isDeliveryNote) {
    lines.push("", `*Grand Total: ${sym}${fmtAmount(grandTotal)}*`);
    if (!isQuotation && !isCreditNote) {
      lines.push(`Payment: ${paymentSummary}`);
    }
  }

  lines.push("", "Thank you for your business!");
  return lines.join("\n");
}

/** Convert a Blob to a base64 string (without data URL prefix) for reliable JSON upload fallback. */
async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== "undefined") {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || "");
        const idx = res.indexOf(",");
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = () => reject(reader.error || new Error("FileReader failed"));
      reader.readAsDataURL(blob);
    });
  }
  const arrayBuf = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return typeof btoa === "function" ? btoa(binary) : Buffer.from(bytes).toString("base64");
}

/** Safely resolve an absolute public URL from a server-returned relative upload path. */
function resolveAbsolutePdfUrl(rawUrl: string, originOverride?: string): string {
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  const origin =
    originOverride ||
    (typeof window !== "undefined" && window.location?.origin ? window.location.origin : "");
  return origin ? `${origin}${rawUrl}` : rawUrl;
}

/** Trigger an immediate browser file download for a PDF Blob (so desktop users have the PDF file ready in 1 click). */
export function triggerPdfBlobDownload(blob: Blob, fileName: string): boolean {
  try {
    if (
      typeof document === "undefined" ||
      !document.body ||
      typeof URL === "undefined" ||
      typeof URL.createObjectURL !== "function"
    ) {
      return false;
    }
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = fileName || "Invoice.pdf";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => {
      try {
        URL.revokeObjectURL(objUrl);
      } catch {}
    }, 30_000);
    return true;
  } catch {
    return false;
  }
}

/** Detect mobile/tablet browsers where navigator.share({ files }) hands the raw PDF file directly to Viber. */
export function isMobileSharePreferred(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
}

/** Upload a generated jsPDF document to /api/uploads/viber-pdf (with automatic base64 JSON fallback) and return an absolute viewable PDF URL. */
export async function uploadPdfForViberLink(
  doc: { output: (type: "blob") => Blob },
  fileName: string,
  originOverride?: string
): Promise<string | null> {
  let blob: Blob;
  try {
    blob = doc.output("blob");
  } catch {
    return null;
  }

  // Primary: multipart/form-data upload
  try {
    const form = new FormData();
    form.append("pdf", blob, fileName);
    form.append("fileName", fileName);
    const res = await fetch("/api/uploads/viber-pdf", {
      method: "POST",
      body: form,
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data?.url) return resolveAbsolutePdfUrl(data.url, originOverride);
    }
  } catch {
    // Fall through to base64 JSON upload fallback
  }

  // Fallback: JSON base64 upload (bypasses any proxy/FormData quirks)
  try {
    const pdfBase64 = await blobToBase64(blob);
    const res = await fetch("/api/uploads/viber-pdf-base64", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pdfBase64, fileName }),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data?.url) return null;
    return resolveAbsolutePdfUrl(data.url, originOverride);
  } catch {
    return null;
  }
}

/**
 * Host a PDF and attempt server-side native Viber PDF file delivery (when Viber Business/Bot API is configured).
 * Always returns the hosted absolute PDF URL when upload succeeds so 1-click Viber sharing never loses the PDF.
 */
export async function uploadAndTryNativeViberPdf({
  doc,
  fileName,
  phone,
  viberId,
  caption,
  originOverride,
}: {
  doc: { output: (type: "blob") => Blob };
  fileName: string;
  phone?: string;
  viberId?: string;
  caption?: string;
  originOverride?: string;
}): Promise<{ pdfUrl: string | null; sentViaApi: boolean; detail: string; blob: Blob | null }> {
  let blob: Blob | null = null;
  try {
    blob = doc.output("blob");
  } catch {
    return { pdfUrl: null, sentViaApi: false, detail: "Could not render PDF blob.", blob: null };
  }

  const origin =
    originOverride ||
    (typeof window !== "undefined" && window.location?.origin ? window.location.origin : "");

  try {
    const pdfBase64 = await blobToBase64(blob);
    const res = await fetch("/api/uploads/viber-send-pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pdfBase64,
        fileName,
        phone: normalizeViberPhone(phone),
        viberId: viberId || "",
        caption: caption || "",
        origin,
      }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data?.url || data?.publicUrl) {
        const resolvedUrl = resolveAbsolutePdfUrl(data.publicUrl || data.url, originOverride);
        return {
          pdfUrl: resolvedUrl,
          sentViaApi: Boolean(data.sentViaApi),
          detail: String(data.detail || ""),
          blob,
        };
      }
    }
  } catch {
    // Fall back to standard PDF upload helper
  }

  const fallbackUrl = await uploadPdfForViberLink(doc, fileName, originOverride);
  return {
    pdfUrl: fallbackUrl,
    sentViaApi: false,
    detail: fallbackUrl ? "PDF hosted for Viber sharing." : "PDF upload failed.",
    blob,
  };
}

/** Copy text to clipboard with an execCommand fallback so async flows never lose the clipboard backup. */
export async function copyTextReliably(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy
  }
  try {
    if (typeof document === "undefined") return false;
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Trigger a viber:// deep link without opening an orphaned blank browser tab or triggering popup blockers.
 */
export function openViberProtocol(viberUrl: string): void {
  if (typeof document !== "undefined" && document.body) {
    const a = document.createElement("a");
    a.href = viberUrl;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }
  if (typeof window !== "undefined") {
    window.location.href = viberUrl;
  }
}

/**
 * 1-click direct Viber PDF launcher for Sales Invoices / Quotations / Delivery Notes / Credit Notes.
 * - Looks up the customer's saved Viber/phone number automatically.
 * - Builds the official A5 invoice PDF & hosts it on `/api/uploads/viber-pdfs/...` (with base64 retry).
 * - If Viber Business/Bot API is configured on the server, dispatches the native PDF file directly in 1 click.
 * - On mobile browsers supporting Web Share with files, hands the actual `.pdf` File straight to Viber.
 * - On desktop, auto-downloads the A5 `.pdf` file (ready to drag/drop) AND opens the customer's exact Viber
 *   chat with the direct clickable PDF link & summary pre-filled so pressing Enter sends immediately.
 * - Returns `{ status: "needs_phone" }` only when no phone number exists for that customer.
 */
export async function sendInvoiceDirectToViber({
  invoice,
  products,
  customers = [],
  suppliers = [],
  activeCompanyId,
  overridePhone,
}: {
  invoice: StockEntry;
  products: Product[];
  customers?: Customer[];
  suppliers?: Supplier[];
  activeCompanyId?: string;
  overridePhone?: string;
}): Promise<{
  status: "sent_via_api" | "shared_file" | "opened" | "needs_phone";
  phone: string;
  customerName: string;
  pdfUrl: string | null;
  pdfDownloaded?: boolean;
  fileName?: string;
  message: string;
  viberUrl: string;
}> {
  const matchedCustomer = findCustomerForInvoice(invoice, customers);
  const resolved = overridePhone
    ? { phone: normalizeViberPhone(overridePhone), source: "viberNumber" as const }
    : resolveCustomerViberPhone(
        matchedCustomer,
        (invoice as any)?.partnerPhone,
        (invoice as any)?.partnerViberNumber
      );
  const customerName = matchedCustomer?.name || invoice.partner || "Customer";

  if (!resolved.phone) {
    return {
      status: "needs_phone",
      phone: "",
      customerName,
      pdfUrl: null,
      message: "",
      viberUrl: "",
    };
  }

  const fileName = invoicePdfFileName(invoice);
  let pdfUrl: string | null = null;
  let pdfBlob: Blob | null = null;
  let sentViaApi = false;

  const baseCaption = buildInvoiceViberMessage({
    invoice,
    products,
    activeCompanyId,
    pdfUrl: null,
  });

  try {
    const doc = await buildInvoicePdf(invoice, products, activeCompanyId, { customers, suppliers });
    const uploaded = await uploadAndTryNativeViberPdf({
      doc,
      fileName,
      phone: resolved.phone,
      viberId: (matchedCustomer as any)?.viberId,
      caption: baseCaption,
    });
    pdfUrl = uploaded.pdfUrl;
    pdfBlob = uploaded.blob;
    sentViaApi = uploaded.sentViaApi;
  } catch {
    pdfUrl = null;
  }

  const message = buildInvoiceViberMessage({
    invoice,
    products,
    activeCompanyId,
    pdfUrl,
  });
  const viberUrl = buildViberDirectUrl(resolved.phone, message);

  if (sentViaApi) {
    return {
      status: "sent_via_api",
      phone: resolved.phone,
      customerName,
      pdfUrl,
      fileName,
      message,
      viberUrl,
    };
  }

  await copyTextReliably(message);

  // Mobile browsers: try native OS share with the actual PDF File so Viber receives a real PDF attachment
  if (pdfBlob && isMobileSharePreferred() && typeof File !== "undefined") {
    try {
      const pdfFile = new File([pdfBlob], fileName, { type: "application/pdf" });
      if (typeof navigator !== "undefined" && typeof navigator.share === "function" && navigator.canShare?.({ files: [pdfFile] })) {
        await navigator.share({
          files: [pdfFile],
          title: `Invoice ${invoice.invoiceNo || ""}`.trim(),
          text: message,
        });
        return {
          status: "shared_file",
          phone: resolved.phone,
          customerName,
          pdfUrl,
          fileName,
          message,
          viberUrl,
        };
      }
    } catch (err: any) {
      if (err?.name === "AbortError") {
        return {
          status: "shared_file",
          phone: resolved.phone,
          customerName,
          pdfUrl,
          fileName,
          message,
          viberUrl,
        };
      }
      // Fall through to direct Viber protocol if native share wasn't permitted
    }
  }

  // Desktop (and mobile fallback): auto-download the A5 PDF file AND open the customer's exact Viber chat with PDF link pre-filled
  const pdfDownloaded = pdfBlob ? triggerPdfBlobDownload(pdfBlob, fileName) : false;
  openViberProtocol(viberUrl);

  return {
    status: "opened",
    phone: resolved.phone,
    customerName,
    pdfUrl,
    pdfDownloaded,
    fileName,
    message,
    viberUrl,
  };
}
