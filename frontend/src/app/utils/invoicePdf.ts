import type { Product, StockEntry } from "../types";
import {
  PRECONFIGURED_COMPANIES, getStockEntrySubTotal, getStockEntryGrandTotal, formatDDMMYYYY
} from "./appUtils";
import { PAYMENT_METHOD_LABELS, getNormalizedEntryPayments } from "./splitPaymentUtils";
import { loadCompanyLogoDataUrl } from "./companyLogos";

/** Download file name used by the existing "PDF" button, e.g. "INV-1001.pdf". */
export function invoicePdfFileName(invoice: StockEntry): string {
  return `${(invoice.invoiceNo || "Invoice").replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;
}

/**
 * Builds the invoice PDF exactly as the invoice view's "PDF" button does (moved here unchanged so the
 * download and the Viber share produce the same document).
 */
export async function buildInvoicePdf(invoice: StockEntry, products: Product[], activeCompanyId?: string) {
  const isSale = invoice.type === "out";
  const isQuotationDoc = invoice.subType === "quotation" || (invoice.invoiceNo && invoice.invoiceNo.startsWith("QTN"));
  const isDeliveryNoteDoc = invoice.subType === "delivery_note" || (invoice.invoiceNo && invoice.invoiceNo.startsWith("DN"));
  const isGrnDoc = invoice.subType === "grn" || (invoice.invoiceNo && invoice.invoiceNo.startsWith("GRN"));
  const isPoDoc = invoice.subType === "purchase_order" || (invoice.invoiceNo && invoice.invoiceNo.startsWith("PO"));
  const isLogisticsDoc = invoice.subType === "logistics" || (invoice.invoiceNo && invoice.invoiceNo.toUpperCase().startsWith("LOG"));
  const expectedEtaStr = formatDDMMYYYY(invoice.expectedDeliveryDate || invoice.items?.find(i => i.expectedDeliveryDate)?.expectedDeliveryDate);

  const postedCompanyId = (invoice as any)?.companyId || (invoice as any)?.branchId || (activeCompanyId && activeCompanyId !== "all" ? activeCompanyId : "fb_evening");
  const postedCompany = PRECONFIGURED_COMPANIES.find(c => c && c.id === postedCompanyId) || PRECONFIGURED_COMPANIES[0];
  const companyName = postedCompany ? postedCompany.name : "F&B Evening Store Pvt Ltd";

  const effectiveSubTotal = getStockEntrySubTotal(invoice);
  const effectiveGrandTotal = getStockEntryGrandTotal(invoice);
  const effectiveGst = Math.max(0, effectiveGrandTotal - effectiveSubTotal);

  const isUsd = invoice.currency === "USD";
  const invCurrency = isUsd ? "USD" : "MVR";
  const invSymbol = isUsd ? "$" : "MVR ";
  const invRate = invoice.currencyRate || 15.42;

  const isBillingDoc =
    !isQuotationDoc && !isDeliveryNoteDoc && !isGrnDoc && !isPoDoc && !isLogisticsDoc;
  const normalizedPayments = getNormalizedEntryPayments(invoice);
  const isMultiPayment = normalizedPayments.length > 1;
  const displayPaymentSummary = isMultiPayment
    ? normalizedPayments
        .map((p) => `${PAYMENT_METHOD_LABELS[p.method]}: ${invSymbol}${p.amount.toFixed(2)}`)
        .join(" | ")
    : PAYMENT_METHOD_LABELS[
        (normalizedPayments[0]?.method || invoice.paymentType || "cash") as keyof typeof PAYMENT_METHOD_LABELS
      ] || (invoice.paymentType || "Cash").toUpperCase();


    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });
    const companyLogo = await loadCompanyLogoDataUrl(postedCompanyId);

    const compRgb = postedCompany?.rgb || [31, 84, 61];
    doc.setFillColor(compRgb[0], compRgb[1], compRgb[2]);
    doc.rect(0, 0, 210, 32, "F");

    if (companyLogo) {
      try {
        const fmt = companyLogo.includes("image/png") ? "PNG" : "JPEG";
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(14, 3, 21, 16, 1.5, 1.5, "F");
        doc.addImage(companyLogo, fmt, 15.2, 3.8, 18.6, 13.9);
      } catch {}
    }

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(companyName.toUpperCase(), 105, 9, { align: "center" });

    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    if (postedCompany?.address) {
      doc.text(postedCompany.address, 105, 14, { align: "center" });
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text((isSale ? "CUSTOMER: " + (invoice.partner || "N/A") : "SUPPLIER: " + (invoice.partner || "N/A")).toUpperCase(), 14, 22);

    const docTypeTitle = isDeliveryNoteDoc ? "DELIVERY NOTE" : isGrnDoc ? "GOODS RECEIPT NOTE (GRN)" : isPoDoc ? "PURCHASE ORDER" : isLogisticsDoc ? "LOGISTICS SHIPMENT" : isSale ? "TAX INVOICE" : "PURCHASE INVOICE";
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(docTypeTitle, 196, 17, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(`Bill #: ${invoice.invoiceNo || invoice.id.slice(0, 8)}`, 196, 22, { align: "right" });
    doc.text(`Date: ${formatDDMMYYYY(invoice.date)}`, 196, (isUsd || expectedEtaStr) ? 26 : 27, { align: "right" });
    if (expectedEtaStr) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.text(`ETA: ${expectedEtaStr}`, 196, 30, { align: "right" });
      doc.setFont("helvetica", "normal");
    } else if (isUsd) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.text(`USD ($) | 1 USD = ${invRate} MVR`, 196, 30, { align: "right" });
      doc.setFont("helvetica", "normal");
    }

    let y = 38;
    doc.setFillColor(248, 250, 252);
    doc.rect(14, y, 182, 16, "F");
    doc.setDrawColor(226, 232, 240);
    doc.rect(14, y, 182, 16, "S");

    doc.setFillColor(isSale ? 31 : 35, isSale ? 84 : 82, isSale ? 61 : 124);
    doc.rect(14, y, 2.5, 16, "F");

    doc.setTextColor(100, 116, 139);
    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.text((isSale ? "CUSTOMER NAME:" : "SUPPLIER NAME:").toUpperCase(), 20, y + 5);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(11);
    doc.text(invoice.partner || "N/A", 20, y + 11);

    if (invoice.partnerGST) {
      doc.setTextColor(100, 116, 139);
      doc.setFontSize(8);
      doc.text(`GSTIN: ${invoice.partnerGST}`, 190, y + 10, { align: "right" });
    }

    y += 22;
    doc.setFillColor(15, 23, 42);
    doc.rect(14, y, 182, 8, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(7.5);
    doc.setFont("helvetica", "bold");
    doc.text("PRODUCT DESCRIPTION", 18, y + 5.5);
    doc.text("QTY", 88, y + 5.5, { align: "center" });
    doc.text("RATE", 112, y + 5.5, { align: "right" });
    doc.text("GST AMT", 138, y + 5.5, { align: "right" });
    doc.text("EXPIRY", 162, y + 5.5, { align: "center" });
    doc.text("TOTAL RATE", 192, y + 5.5, { align: "right" });

    y += 8;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);

    const itemsList = (invoice.items && invoice.items.length > 0) ? invoice.items : [{
      productId: invoice.productId,
      quantity: invoice.quantity || 1,
      pricePerUnit: invoice.pricePerUnit || 0,
      gstPercent: invoice.gstPercent || 0,
      subTotal: invoice.subTotal || ((invoice.quantity || 1) * (invoice.pricePerUnit || 0)),
      expiryDate: invoice.expiryDate
    }];

    itemsList.forEach((item: any, idx: number) => {
      const prod = products.find(p => p && p.id === item.productId);
      const pName = prod?.name || "Product Line Item";
      const unit = prod?.unit || "";
      const qtyStr = `${item.quantity} ${unit}`.trim();
      const rateStr = (item.pricePerUnit || 0).toFixed(2);
      const itemSub = item.subTotal || (item.quantity * (item.pricePerUnit || 0));
      const itemGstPct = item.gstPercent ?? prod?.gstPercent ?? invoice.gstPercent ?? 0;
      const itemGstAmt = (itemSub * itemGstPct) / 100;
      const gstStr = itemGstAmt.toFixed(2);
      const expStr = formatDDMMYYYY(item.expiryDate || invoice.expiryDate) || "N/A";
      const totStr = itemSub.toFixed(2);

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(14, y, 182, 7, "F");
      }

      doc.text(pName.length > 30 ? pName.substring(0, 30) + "..." : pName, 18, y + 5);
      doc.text(qtyStr, 88, y + 5, { align: "center" });
      doc.text(rateStr, 112, y + 5, { align: "right" });
      doc.text(gstStr, 138, y + 5, { align: "right" });
      doc.text(expStr, 162, y + 5, { align: "center" });
      doc.setFont("helvetica", "bold");
      doc.text(totStr, 192, y + 5, { align: "right" });
      doc.setFont("helvetica", "normal");

      y += 7;
    });

    doc.setDrawColor(203, 213, 225);
    doc.line(14, y + 2, 196, y + 2);

    y += 8;
    const totalsTopY = y;
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Total Rate (${invCurrency}):`, 130, y);
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.text(`${invSymbol}${effectiveSubTotal.toFixed(2)}`, 192, y, { align: "right" });

    y += 5.5;
    doc.setFont("helvetica", "normal");
    doc.setTextColor(71, 85, 105);
    doc.text("Total GST Tax:", 130, y);
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.text(`${invSymbol}${effectiveGst.toFixed(2)}`, 192, y, { align: "right" });

    y += 7.5;
    doc.setFillColor(15, 23, 42);
    doc.rect(125, y - 4, 71, 9, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9.5);
    doc.setFont("helvetica", "bold");
    doc.text(`GRAND TOTAL (${invCurrency}):`, 128, y + 2);
    doc.text(`${invSymbol}${effectiveGrandTotal.toFixed(2)}`, 192, y + 2, { align: "right" });

    if (isSale && !isDeliveryNoteDoc && postedCompany?.bankDetails) {
      const bankBoxY = totalsTopY - 3;
      const bankBoxH = y + 5 - bankBoxY;
      doc.setFillColor(248, 250, 252);
      doc.rect(14, bankBoxY, 105, bankBoxH, "F");
      doc.setDrawColor(203, 213, 225);
      doc.rect(14, bankBoxY, 105, bankBoxH, "S");
      doc.setTextColor(71, 85, 105);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.text("BANK DETAILS", 18, bankBoxY + 5.5);
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.text(postedCompany.bankDetails, 18, bankBoxY + 12.5);
    }

    if (isUsd) {
      y += 8;
      doc.setFontSize(7.5);
      doc.setFont("helvetica", "italic");
      doc.setTextColor(100, 116, 139);
      doc.text(`(Exchange Rate: 1 USD = ${invRate} MVR  ≈ MVR ${(effectiveGrandTotal * invRate).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`, 192, y + 1, { align: "right" });
    }

    if (isBillingDoc && (isMultiPayment || invoice.paymentType)) {
      y += 10;
      doc.setFillColor(248, 250, 252);
      const boxHeight = isMultiPayment ? 8 + normalizedPayments.length * 4.5 : 8;
      doc.rect(14, y - 3, 182, boxHeight, "F");
      doc.setDrawColor(226, 232, 240);
      doc.rect(14, y - 3, 182, boxHeight, "S");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(
        isMultiPayment ? "PAYMENT BREAKDOWN (MULTIPLE METHODS):" : `PAYMENT MODE: ${displayPaymentSummary.toUpperCase()}`,
        18,
        y + 2
      );
      if (isMultiPayment) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        let py = y + 6.5;
        normalizedPayments.forEach((p) => {
          doc.setTextColor(71, 85, 105);
          doc.text(`${PAYMENT_METHOD_LABELS[p.method]}:`, 22, py);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(15, 23, 42);
          doc.text(`${invSymbol}${p.amount.toFixed(2)}`, 80, py, { align: "right" });
          doc.setFont("helvetica", "normal");
          py += 4.5;
        });
      }
    }

  return doc;
}
