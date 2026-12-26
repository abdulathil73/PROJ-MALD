import type { Customer, Product, StockEntry } from "../types";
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

  if (itemLines.length > 0) {
    lines.push("", `Items (${itemsList.length}):`, ...itemLines);
  }

  if (!isDeliveryNote) {
    lines.push("", `*Grand Total: ${sym}${fmtAmount(grandTotal)}*`);
    if (!isQuotation && !isCreditNote) {
      lines.push(`Payment: ${paymentSummary}`);
    }
  }

  if (pdfUrl) {
    lines.push("", `Invoice PDF:`, pdfUrl);
  }

  lines.push("", "Thank you for your business!");
  return lines.join("\n");
}

/** Upload a generated jsPDF document to /api/uploads/viber-pdf and return an absolute viewable PDF URL. */
export async function uploadPdfForViberLink(
  doc: { output: (type: "blob") => Blob },
  fileName: string,
  originOverride?: string
): Promise<string | null> {
  try {
    const blob = doc.output("blob");
    const form = new FormData();
    form.append("pdf", blob, fileName);
    form.append("fileName", fileName);
    const res = await fetch("/api/uploads/viber-pdf", {
      method: "POST",
      body: form,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data?.url) return null;
    if (/^https?:\/\//i.test(data.url)) return data.url;
    const origin =
      originOverride ||
      (typeof window !== "undefined" && window.location?.origin ? window.location.origin : "");
    return origin ? `${origin}${data.url}` : data.url;
  } catch {
    return null;
  }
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
 * 1-click direct Viber launcher for Sales Invoices / Quotations / Delivery Notes / Credit Notes.
 * - Looks up the customer's saved Viber/phone number automatically.
 * - Generates & hosts the official PDF so a direct clickable PDF link is included in the message.
 * - Copies the message to clipboard and opens the customer's Viber chat with the message pre-filled.
 * - Returns `{ status: "needs_phone" }` only when no phone number exists for that customer.
 */
export async function sendInvoiceDirectToViber({
  invoice,
  products,
  customers = [],
  activeCompanyId,
  overridePhone,
}: {
  invoice: StockEntry;
  products: Product[];
  customers?: Customer[];
  activeCompanyId?: string;
  overridePhone?: string;
}): Promise<{
  status: "opened" | "needs_phone";
  phone: string;
  customerName: string;
  pdfUrl: string | null;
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

  let pdfUrl: string | null = null;
  try {
    const doc = await buildInvoicePdf(invoice, products, activeCompanyId, { customers });
    const fileName = invoicePdfFileName(invoice);
    pdfUrl = await uploadPdfForViberLink(doc, fileName);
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
  await copyTextReliably(message);
  openViberProtocol(viberUrl);

  return {
    status: "opened",
    phone: resolved.phone,
    customerName,
    pdfUrl,
    message,
    viberUrl,
  };
}
