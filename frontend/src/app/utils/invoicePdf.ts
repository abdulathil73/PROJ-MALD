import type { Customer, Product, StockEntry, Supplier } from "../types";
import {
  PRECONFIGURED_COMPANIES, getStockEntrySubTotal, getStockEntryGrandTotal, formatDDMMYYYY, formatDocumentReference, fmtAmount
} from "./appUtils";
import { formatStockQty } from "../packingUtils";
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
export async function buildInvoicePdf(
  invoice: StockEntry,
  products: Product[],
  activeCompanyId?: string,
  partners?: { customers?: Customer[]; suppliers?: Supplier[] }
) {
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
        .map((p) => `${PAYMENT_METHOD_LABELS[p.method]}: ${invSymbol}${fmtAmount(p.amount)}`)
        .join(" | ")
    : PAYMENT_METHOD_LABELS[
        (normalizedPayments[0]?.method || invoice.paymentType || "cash") as keyof typeof PAYMENT_METHOD_LABELS
      ] || (invoice.paymentType || "Cash").toUpperCase();

  const cleanInfo = (val?: string | null) => {
    const s = String(val || "").trim();
    return !s || /^(n\/?a|none|null|undefined|-+|urp)$/i.test(s) ? "" : s;
  };
  const partnerNameKey = String(invoice.partner || "").trim().toLowerCase();
  const matchedPartner = isSale
    ? (partners?.customers || []).find((c) => c && String(c.name || "").trim().toLowerCase() === partnerNameKey)
    : (partners?.suppliers || []).find((s) => s && String(s.name || "").trim().toLowerCase() === partnerNameKey);
  const resolvedPartnerAddress = cleanInfo(invoice.partnerAddress) || cleanInfo(matchedPartner?.address);
  const resolvedPartnerPhone =
    cleanInfo(invoice.partnerPhone) ||
    cleanInfo((invoice as any).partnerViberNumber) ||
    cleanInfo(matchedPartner?.phone) ||
    cleanInfo((matchedPartner as any)?.viberNumber);
  const resolvedPartnerGst = cleanInfo(invoice.partnerGST) || cleanInfo(matchedPartner?.gstNo);
  const resolvedSupplierInvoiceNo = cleanInfo((invoice as any).supplierInvoiceNo);
  const resolvedReference = formatDocumentReference(invoice.note);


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

    doc.setFontSize(7.5);
    doc.setFont("helvetica", "normal");
    if (postedCompany?.address) {
      doc.text(postedCompany.address, 105, 13.5, { align: "center" });
    }
    const compContactLine = [
      postedCompany?.phone ? `Tel: ${postedCompany.phone}` : "",
      postedCompany?.gstNo ? `TIN: ${postedCompany.gstNo}` : "",
    ].filter(Boolean).join("  |  ");
    if (compContactLine) {
      doc.setFontSize(7);
      doc.text(compContactLine, 105, 17.5, { align: "center" });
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
    doc.text(`Date: ${formatDDMMYYYY(invoice.date)}`, 196, (isUsd || expectedEtaStr || (!isSale && resolvedSupplierInvoiceNo)) ? 26 : 27, { align: "right" });
    if (!isSale && resolvedSupplierInvoiceNo) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.text(`Supplier Inv #: ${resolvedSupplierInvoiceNo}`, 196, 30, { align: "right" });
      doc.setFont("helvetica", "normal");
    } else if (expectedEtaStr) {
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
    const hasExtraRefLine = Boolean(resolvedReference || (!isSale && resolvedSupplierInvoiceNo));
    const partnerBoxH = 16 + (resolvedPartnerAddress ? 5 : 0) + (hasExtraRefLine ? 5.5 : 0);
    doc.setFillColor(248, 250, 252);
    doc.rect(14, y, 182, partnerBoxH, "F");
    doc.setDrawColor(226, 232, 240);
    doc.rect(14, y, 182, partnerBoxH, "S");

    doc.setFillColor(isSale ? 31 : 35, isSale ? 84 : 82, isSale ? 61 : 124);
    doc.rect(14, y, 2.5, partnerBoxH, "F");

    doc.setTextColor(100, 116, 139);
    doc.setFontSize(7.5);
    doc.setFont("helvetica", "bold");
    doc.text((isSale ? "CUSTOMER DETAILS:" : "SUPPLIER DETAILS:").toUpperCase(), 20, y + 4.8);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(10.5);
    doc.text(invoice.partner || "N/A", 20, y + 10.5);

    let detailY = y + 15.8;
    if (resolvedPartnerAddress) {
      doc.setTextColor(71, 85, 105);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      const addrLine = resolvedPartnerAddress.length > 78 ? resolvedPartnerAddress.slice(0, 78) + "..." : resolvedPartnerAddress;
      doc.text(`Address: ${addrLine}`, 20, detailY);
      detailY += 5;
    }

    if (hasExtraRefLine) {
      doc.setTextColor(30, 41, 59);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      const refParts = [
        !isSale && resolvedSupplierInvoiceNo ? `Supplier Inv #: ${resolvedSupplierInvoiceNo}` : "",
        resolvedReference ? `Reference: ${resolvedReference}` : "",
      ].filter(Boolean).join("   |   ");
      const trimmedRef = refParts.length > 92 ? refParts.slice(0, 92) + "..." : refParts;
      doc.text(trimmedRef, 20, detailY);
    }

    if (resolvedPartnerGst) {
      doc.setTextColor(100, 116, 139);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.text(`GSTIN: ${resolvedPartnerGst}`, 190, y + 9, { align: "right" });
    }
    if (resolvedPartnerPhone) {
      doc.setTextColor(71, 85, 105);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.text(`Phone: ${resolvedPartnerPhone}`, 190, y + 14.5, { align: "right" });
    }

    y += partnerBoxH + 5;
    doc.setFillColor(15, 23, 42);
    doc.rect(14, y, 182, 8, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(7.2);
    doc.setFont("helvetica", "bold");
    doc.text("PRODUCT DESCRIPTION", 17, y + 5.5);
    doc.text("PACKING TYPE", 82, y + 5.5, { align: "center" });
    doc.text("QTY", 104, y + 5.5, { align: "center" });
    if (!isDeliveryNoteDoc) {
      doc.text("RATE", 124, y + 5.5, { align: "right" });
      doc.text("GST AMT", 145, y + 5.5, { align: "right" });
    }
    doc.text("EXPIRY", 164, y + 5.5, { align: "center" });
    if (!isDeliveryNoteDoc) {
      doc.text("TOTAL RATE", 193, y + 5.5, { align: "right" });
    }

    y += 8;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);

    const itemsList = (invoice.items && invoice.items.length > 0) ? invoice.items : [{
      productId: invoice.productId,
      productName: invoice.productName,
      packingType: invoice.packingType,
      quantity: invoice.quantity || 1,
      pricePerUnit: invoice.pricePerUnit || 0,
      gstPercent: invoice.gstPercent || 0,
      subTotal: invoice.subTotal || ((invoice.quantity || 1) * (invoice.pricePerUnit || 0)),
      expiryDate: invoice.expiryDate
    }];

    itemsList.forEach((item: any, idx: number) => {
      const prod = products.find(p => p && p.id === item.productId);
      const pName = prod?.name || item.productName || "Product Line Item";
      const packStr = item.packingType || "-";
      // Show ONLY numeric quantity (no base unit label); Packing Type is in its own column
      const qtyStr = formatStockQty(Number(item.quantity || 0), 3);
      const rateStr = fmtAmount(item.pricePerUnit || 0);
      const itemSub = item.subTotal || (item.quantity * (item.pricePerUnit || 0));
      const itemGstPct = item.gstPercent ?? prod?.gstPercent ?? invoice.gstPercent ?? 0;
      const itemGstAmt = (itemSub * itemGstPct) / 100;
      const gstStr = fmtAmount(itemGstAmt);
      const expStr = formatDDMMYYYY(item.expiryDate || invoice.expiryDate) || "N/A";
      const totStr = fmtAmount(itemSub);

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(14, y, 182, 7, "F");
      }

      doc.text(pName.length > 26 ? pName.substring(0, 26) + "..." : pName, 17, y + 5);
      doc.text(packStr.length > 14 ? packStr.substring(0, 14) : packStr, 82, y + 5, { align: "center" });
      doc.text(qtyStr, 104, y + 5, { align: "center" });
      if (!isDeliveryNoteDoc) {
        doc.text(rateStr, 124, y + 5, { align: "right" });
        doc.text(gstStr, 145, y + 5, { align: "right" });
      }
      doc.text(expStr, 164, y + 5, { align: "center" });
      if (!isDeliveryNoteDoc) {
        doc.setFont("helvetica", "bold");
        doc.text(totStr, 193, y + 5, { align: "right" });
        doc.setFont("helvetica", "normal");
      }

      y += 7;
    });

    doc.setDrawColor(203, 213, 225);
    doc.line(14, y + 2, 196, y + 2);

    if (!isDeliveryNoteDoc) {
      y += 8;
      const totalsTopY = y;
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`Total Rate (${invCurrency}):`, 130, y);
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.text(`${invSymbol}${fmtAmount(effectiveSubTotal)}`, 192, y, { align: "right" });

      y += 5.5;
      doc.setFont("helvetica", "normal");
      doc.setTextColor(71, 85, 105);
      doc.text("Total GST Tax:", 130, y);
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.text(`${invSymbol}${fmtAmount(effectiveGst)}`, 192, y, { align: "right" });

      y += 7.5;
      doc.setFillColor(15, 23, 42);
      doc.rect(125, y - 4, 71, 9, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(9.5);
      doc.setFont("helvetica", "bold");
      doc.text(`GRAND TOTAL (${invCurrency}):`, 128, y + 2);
      doc.text(`${invSymbol}${fmtAmount(effectiveGrandTotal)}`, 192, y + 2, { align: "right" });

      if (isSale && postedCompany?.bankDetails) {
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
        doc.text(`(Exchange Rate: 1 USD = ${invRate} MVR  ≈ MVR ${fmtAmount(effectiveGrandTotal * invRate)})`, 192, y + 1, { align: "right" });
      }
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
          doc.text(`${invSymbol}${fmtAmount(p.amount)}`, 80, py, { align: "right" });
          doc.setFont("helvetica", "normal");
          py += 4.5;
        });
      }
    }

  return doc;
}
