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
  isDebitNoteDoc: boolean;
  isStockTransferDoc: boolean;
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
  const isQuotationDoc =
    sub === "quotation" || sub === "sales-quotation" || invNoUpper.startsWith("QTN");
  const isDeliveryNoteDoc =
    sub === "delivery_note" ||
    sub === "sales-delivery" ||
    invNoUpper.startsWith("DN") ||
    invNoUpper.startsWith("DLN") ||
    invNoUpper.startsWith("DEL");
  const isGrnDoc =
    sub === "grn" || sub === "purchase-grn" || invNoUpper.startsWith("GRN");
  const isPoDoc =
    sub === "purchase_order" || sub === "purchase-order" || invNoUpper.startsWith("PO");
  const isLogisticsDoc =
    sub === "logistics" || invNoUpper.startsWith("LOG");
  const isCreditNoteDoc =
    sub === "credit_note" ||
    sub === "sales_return" ||
    invNoUpper.startsWith("CRN") ||
    invNoUpper.startsWith("CN-") ||
    /^CN\d/.test(invNoUpper);
  const isDebitNoteDoc =
    sub === "debit_note" ||
    sub === "purchase_return" ||
    invNoUpper.startsWith("DRN") ||
    invNoUpper.startsWith("DBN");
  const isStockTransferDoc =
    sub === "stock_transfer" || invNoUpper.startsWith("TRF") || invNoUpper.startsWith("STF");
  const isBillingDoc =
    !isQuotationDoc &&
    !isDeliveryNoteDoc &&
    !isGrnDoc &&
    !isPoDoc &&
    !isLogisticsDoc &&
    !isCreditNoteDoc &&
    !isDebitNoteDoc &&
    !isStockTransferDoc;

  return {
    isSale,
    isQuotationDoc,
    isDeliveryNoteDoc,
    isGrnDoc,
    isPoDoc,
    isLogisticsDoc,
    isCreditNoteDoc,
    isDebitNoteDoc,
    isStockTransferDoc,
    isBillingDoc,
  };
}

/**
 * Canonical display heading for every document type so quotations, delivery notes,
 * GRNs, purchase orders, credit/debit notes, transfers, and tax invoices always carry
 * their exact own name across preview, print, PDF, and Viber.
 */
export function getInvoiceDocumentTitle(
  invoice: StockEntry,
  options?: { uppercase?: boolean }
): string {
  const flags = getInvoiceDocumentFlags(invoice);
  const title = flags.isDeliveryNoteDoc
    ? "Delivery Note"
    : flags.isGrnDoc
    ? "Goods Receipt Note (GRN)"
    : flags.isPoDoc
    ? "Purchase Order"
    : flags.isLogisticsDoc
    ? "Logistics Shipment"
    : flags.isCreditNoteDoc
    ? "Credit Note"
    : flags.isDebitNoteDoc
    ? "Debit Note"
    : flags.isStockTransferDoc
    ? "Stock Transfer"
    : flags.isQuotationDoc
    ? "Sales Quotation"
    : flags.isSale
    ? "TAX INVOICE"
    : "Purchase Invoice";

  return options?.uppercase ? title.toUpperCase() : title;
}

export function areAllItemsDelivered(invoice: StockEntry): boolean {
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

export function isEntryFinalDelivered(invoice: StockEntry): boolean {
  if (!areAllItemsDelivered(invoice)) return false;
  // When Final Delivery is explicitly tracked on the entry, require Final Delivery confirmation
  // before activating the DELIVERED seal. Legacy historical entries without finalDeliveryStatus
  // preserve backward compatibility once all items are delivered.
  if (invoice.finalDeliveryStatus === "not_delivered") return false;
  if (invoice.finalDeliveryStatus === "delivered") return true;
  return true;
}

export function isEntryFullyDelivered(invoice: StockEntry): boolean {
  return isEntryFinalDelivered(invoice);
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
