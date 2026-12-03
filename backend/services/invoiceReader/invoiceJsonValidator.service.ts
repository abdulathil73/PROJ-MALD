import type {
  ExtractedInvoiceData,
  ExtractedInvoiceHeader,
  ExtractedInvoiceProduct,
} from "../../types/invoiceReader.types.js";

function cleanString(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || /^(null|undefined|n\/a|na|none|-)$/i.test(s)) return null;
  return s;
}

function cleanNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  const normalized = String(val).replace(/[₹$,€£,\s]/g, "").trim();
  if (!normalized || /^(null|undefined|n\/a|na|none|-)$/i.test(normalized)) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function normalizeDateToIso(val: unknown): string | null {
  const s = cleanString(val);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  const dmyMatch = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, "0");
    const month = dmyMatch[2].padStart(2, "0");
    const year = dmyMatch[3].length === 2 ? `20${dmyMatch[3]}` : dmyMatch[3];
    return `${year}-${month}-${day}`;
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().split("T")[0];
  }
  return s;
}

/**
 * Normalize and strictly validate raw AI JSON output without inventing missing values.
 * Any missing or unavailable field is returned as null.
 */
export function validateAndNormalizeInvoiceJson(raw: any): ExtractedInvoiceData {
  if (!raw || typeof raw !== "object") {
    throw new Error("AI response did not contain a valid JSON object.");
  }

  const h = raw.header && typeof raw.header === "object" ? raw.header : raw;
  const header: ExtractedInvoiceHeader = {
    invoiceNumber: cleanString(h.invoiceNumber ?? h.invoice_number),
    invoiceDate: normalizeDateToIso(h.invoiceDate ?? h.invoice_date),
    supplierName: cleanString(h.supplierName ?? h.supplier_name),
    supplierGstin: cleanString(h.supplierGstin ?? h.supplier_gstin)?.toUpperCase() || null,
    customerName: cleanString(h.customerName ?? h.customer_name),
    customerGstin: cleanString(h.customerGstin ?? h.customer_gstin)?.toUpperCase() || null,
    billingAddress: cleanString(h.billingAddress ?? h.billing_address),
    shippingAddress: cleanString(h.shippingAddress ?? h.shipping_address),
    currency: cleanString(h.currency)?.toUpperCase() || null,
    subtotal: cleanNumber(h.subtotal ?? h.subTotal ?? h.sub_total),
    cgst: cleanNumber(h.cgst),
    sgst: cleanNumber(h.sgst),
    igst: cleanNumber(h.igst),
    discount: cleanNumber(h.discount),
    additionalCharges: cleanNumber(h.additionalCharges ?? h.additional_charges),
    grandTotal: cleanNumber(h.grandTotal ?? h.grand_total),
  };

  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  if (rawItems.length === 0) {
    throw new Error("No product line items could be extracted from this document.");
  }

  const items: ExtractedInvoiceProduct[] = rawItems.map((item: any, idx: number) => ({
    lineId: `inv-line-${idx + 1}`,
    productName: cleanString(item?.productName ?? item?.product_name ?? item?.name ?? item?.description),
    sku: cleanString(item?.sku ?? item?.productCode ?? item?.product_code),
    hsnCode: cleanString(item?.hsnCode ?? item?.hsn_code ?? item?.hsn),
    quantity: cleanNumber(item?.quantity ?? item?.qty),
    unit: cleanString(item?.unit ?? item?.uom),
    unitPrice: cleanNumber(item?.unitPrice ?? item?.unit_price ?? item?.rate),
    discount: cleanNumber(item?.discount ?? item?.discountAmount ?? item?.discount_amount),
    gstPercent: cleanNumber(item?.gstPercent ?? item?.gst_percent ?? item?.taxRate),
    gstAmount: cleanNumber(item?.gstAmount ?? item?.gst_amount ?? item?.taxAmount),
    lineTotal: cleanNumber(item?.lineTotal ?? item?.line_total ?? item?.total),
  }));

  const hasAnyValidProduct = items.some((it) => it.productName !== null);
  if (!hasAnyValidProduct) {
    throw new Error("Extracted line items did not contain valid product descriptions.");
  }

  return { header, items };
}
