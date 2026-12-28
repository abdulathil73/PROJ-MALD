import type { StockEntry } from "../types";
import { getStockEntryGrandTotal } from "./appUtils";
import {
  PAYMENT_METHOD_LABELS,
  getEntryCreditPaidAmount,
  getNormalizedEntryPayments,
  type PaymentMethod,
} from "./splitPaymentUtils";

export interface InvoiceDocumentFlags {
  isSale: boolean;
  isQuotationDoc: boolean;
  isDeliveryNoteDoc: boolean;
  isGrnDoc: boolean;
  isPoDoc: boolean;
  isLogisticsDoc: boolean;
  isCreditNoteDoc: boolean;
  isBillingDoc: boolean;
}

export interface InvoiceSealStatus {
  /** Payment is fully settled (Cash/Card/Transfer bill or fully paid Credit bill). */
  isPaid: boolean;
  /** All items on this Sales invoice / Delivery Note have been marked delivered. */
  isDelivered: boolean;
  /** Uppercase payment option summary, e.g. "CASH", "CARD", "TRANSFER", "CREDIT", or "CASH + CARD". */
  paymentOptionLabel: string;
  /** Whether payment option should be shown on this document. */
  showPaymentOption: boolean;
}

export function getInvoiceDocumentFlags(invoice: StockEntry): InvoiceDocumentFlags {
  const invNoUpper = String(invoice.invoiceNo || "").trim().toUpperCase();
  const sub = String(invoice.subType || "").trim().toLowerCase();
  const isSale = invoice.type === "out";
  const isCreditNoteDoc = sub === "credit_note";
  const isQuotationDoc =
    sub === "quotation" || (!sub && invNoUpper.startsWith("QTN"));
  const isDeliveryNoteDoc =
    sub === "delivery_note" || (!sub && (invNoUpper.startsWith("DN") || invNoUpper.startsWith("DEL")));
  const isGrnDoc =
    sub === "grn" || sub === "purchase-grn" || (!sub && invNoUpper.startsWith("GRN"));
  const isPoDoc =
    sub === "purchase_order" || (!sub && invNoUpper.startsWith("PO"));
  const isLogisticsDoc =
    sub === "logistics" || (!sub && invNoUpper.startsWith("LOG"));
  const isBillingDoc =
    !isQuotationDoc &&
    !isDeliveryNoteDoc &&
    !isGrnDoc &&
    !isPoDoc &&
    !isLogisticsDoc &&
    !isCreditNoteDoc;

  return {
    isSale,
    isQuotationDoc,
    isDeliveryNoteDoc,
    isGrnDoc,
    isPoDoc,
    isLogisticsDoc,
    isCreditNoteDoc,
    isBillingDoc,
  };
}

export function isEntryFullyDelivered(invoice: StockEntry): boolean {
  const items: any[] =
    invoice.items && invoice.items.length > 0
      ? invoice.items
      : invoice.productId && invoice.quantity
      ? [{ productId: invoice.productId, godown: invoice.godown || "A", deliveryStatus: invoice.deliveryStatus }]
      : [];

  if (items.length === 0) {
    return invoice.deliveryStatus === "delivered";
  }

  const doneCount = items.filter((it, idx) => {
    const st =
      it.deliveryStatus ||
      invoice.productDeliveryStatus?.[`${idx}`] ||
      invoice.productDeliveryStatus?.[`${it.productId}_${idx}`] ||
      invoice.productDeliveryStatus?.[it.productId] ||
      invoice.godownDeliveryStatus?.[it.godown || "A"] ||
      invoice.deliveryStatus;
    return st === "delivered";
  }).length;

  return doneCount === items.length;
}

export function formatPaymentMethodUpper(rawMethod?: string | null): string {
  const normalized = String(rawMethod || "cash").trim().toLowerCase();
  if (normalized === "online" || normalized === "bank" || normalized === "bank_transfer") {
    return "TRANSFER";
  }
  const known = PAYMENT_METHOD_LABELS[normalized as PaymentMethod];
  if (known) return known.toUpperCase();
  return normalized ? normalized.toUpperCase() : "CASH";
}

export function getInvoiceSealStatus(invoice: StockEntry): InvoiceSealStatus {
  const flags = getInvoiceDocumentFlags(invoice);
  const normalizedPayments = getNormalizedEntryPayments(invoice);
  const isMultiPayment = normalizedPayments.length > 1;

  const paymentOptionLabel = isMultiPayment
    ? normalizedPayments.map((p) => formatPaymentMethodUpper(p.method)).join(" + ")
    : formatPaymentMethodUpper(normalizedPayments[0]?.method || invoice.paymentType || "cash");

  const showPaymentOption =
    flags.isBillingDoc ||
    (flags.isQuotationDoc && Boolean(invoice.paymentType || normalizedPayments.length > 0));

  const isCancelled = Boolean(invoice.isCancelled || invoice.quotationStatus === "cancelled");

  // Paid = cash / card / transfer bill, or a credit bill whose balance is settled.
  const hasCredit =
    String(invoice.paymentType || "").trim().toLowerCase() === "credit" ||
    normalizedPayments.some((p) => p.method === "credit" && p.amount > 0);
  const grandTotal = getStockEntryGrandTotal(invoice);
  const paidAmt = flags.isSale
    ? getEntryCreditPaidAmount(invoice)
    : Math.max(Number((invoice as any).paidAmount || 0), getEntryCreditPaidAmount(invoice));
  const dueAmt = hasCredit ? Math.max(0, grandTotal - paidAmt) : 0;

  const isPaid =
    flags.isBillingDoc &&
    !isCancelled &&
    (!hasCredit || Boolean((invoice as any).isPaid) || (grandTotal > 0 && dueAmt <= 0.01));

  // Delivered = all items marked delivered on a Sales invoice or Delivery Note.
  const isDelivered =
    flags.isSale &&
    (flags.isBillingDoc || flags.isDeliveryNoteDoc) &&
    !isCancelled &&
    isEntryFullyDelivered(invoice);

  return {
    isPaid,
    isDelivered,
    paymentOptionLabel,
    showPaymentOption,
  };
}
