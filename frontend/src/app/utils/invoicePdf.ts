import type { Customer, Product, StockEntry, Supplier } from "../types";
import {
  PRECONFIGURED_COMPANIES, getGodownDisplayName, getStockEntrySubTotal, getStockEntryGrandTotal, formatDDMMYYYY, formatDocumentReference, fmtAmount
} from "./appUtils";
import { formatStockQty } from "../packingUtils";
import { getNormalizedEntryPayments } from "./splitPaymentUtils";
import { loadCompanyLogoDataUrl } from "./companyLogos";
import { loadPaidStampDataUrl } from "../components/PaymentStamp";
import {
  formatPaymentMethodUpper,
  getInvoiceDocumentFlags,
  getInvoiceDocumentTitle,
  getInvoiceSealStatus,
} from "./invoiceSealUtils";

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
  partners?: { customers?: Customer[]; suppliers?: Supplier[]; paperSize?: "a5" | "a4" }
) {
  const {
    isSale,
    isQuotationDoc,
    isDeliveryNoteDoc,
    isGrnDoc,
    isPoDoc,
    isLogisticsDoc,
  } = getInvoiceDocumentFlags(invoice);
  const documentTitle = getInvoiceDocumentTitle(invoice, { uppercase: true });
  const expectedEtaStr = formatDDMMYYYY(invoice.expectedDeliveryDate || invoice.items?.find(i => i.expectedDeliveryDate)?.expectedDeliveryDate);

  const postedCompanyId = (invoice as any)?.companyId || (invoice as any)?.branchId || (activeCompanyId && activeCompanyId !== "all" ? activeCompanyId : "fb_evening");
  const postedCompany = PRECONFIGURED_COMPANIES.find(c => c && c.id === postedCompanyId) || PRECONFIGURED_COMPANIES[0];
  const companyName = postedCompany ? postedCompany.name : "F&B Evening Store Pvt Ltd";

  const effectiveSubTotal = getStockEntrySubTotal(invoice);
  const effectiveGrandTotal = getStockEntryGrandTotal(invoice);
  const effectiveGst = Math.max(0, effectiveGrandTotal - effectiveSubTotal);

  const isUsd = invoice.currency === "USD";
  const invSymbol = isUsd ? "$" : "MVR ";
  const invRate = invoice.currencyRate || 15.42;

  const normalizedPayments = getNormalizedEntryPayments(invoice);
  const isMultiPayment = normalizedPayments.length > 1;
  const sealStatus = getInvoiceSealStatus(invoice);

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
    const isA4 = partners?.paperSize === "a4";
    const pdfFormat = isA4 ? "a4" : "a5";
    // Default A5 portrait (148mm × 210mm), with native top-aligned A4 portrait (210mm × 297mm) option
    const doc = new jsPDF({ orientation: "p", unit: "mm", format: pdfFormat });
    const [companyLogo, paidStampDataUrl] = await Promise.all([
      loadCompanyLogoDataUrl(postedCompanyId),
      sealStatus.isPaid ? loadPaidStampDataUrl(postedCompanyId) : Promise.resolve(null),
    ]);

    const pageW = isA4 ? 210 : 148;
    const pageH = isA4 ? 297 : 210;
    const M = isA4 ? 10 : 5.0;
    const R = pageW - M;
    const W = pageW - M * 2;

    const formatItemGodown = (raw?: string | null) => {
      const cleaned = String(raw || "").trim();
      if (!cleaned) return "";
      return getGodownDisplayName(postedCompanyId, cleaned);
    };
    const itemsList = (invoice.items && invoice.items.length > 0) ? invoice.items : [{
      productId: invoice.productId,
      productName: invoice.productName,
      godown: invoice.godown,
      packingType: invoice.packingType,
      quantity: invoice.quantity || 1,
      pricePerUnit: invoice.pricePerUnit || 0,
      gstPercent: invoice.gstPercent || 0,
      subTotal: invoice.subTotal || ((invoice.quantity || 1) * (invoice.pricePerUnit || 0)),
      expiryDate: invoice.expiryDate
    }];
    const uniqueGodownLabels = Array.from(
      new Set(
        itemsList
          .map((it: any) => formatItemGodown(it?.godown || invoice.godown))
          .filter(Boolean)
      )
    );
    const godownSummaryText =
      uniqueGodownLabels.length > 0
        ? `${uniqueGodownLabels.length > 1 ? "Godowns" : "Godown"}: ${uniqueGodownLabels.join(", ")}`
        : "";

    const compRgb = postedCompany?.rgb || [31, 84, 61];
    doc.setFillColor(compRgb[0], compRgb[1], compRgb[2]);
    doc.rect(0, 0, pageW, 25, "F");

    if (companyLogo) {
      try {
        const fmt = companyLogo.includes("image/png") ? "PNG" : "JPEG";
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(M, 2.4, 16, 12.2, 1.2, 1.2, "F");
        doc.addImage(companyLogo, fmt, M + 0.9, 3.0, 14.2, 10.8);
      } catch {}
    }

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.text(companyName.toUpperCase(), pageW / 2, 7.2, { align: "center" });

    doc.setFontSize(6.4);
    doc.setFont("helvetica", "normal");
    if (postedCompany?.address) {
      const compAddr =
        postedCompany.address.length > 62 ? postedCompany.address.slice(0, 62) + "..." : postedCompany.address;
      doc.text(compAddr, pageW / 2, 10.8, { align: "center" });
    }
    const compContactLine = [
      postedCompany?.phone ? `Tel: ${postedCompany.phone}` : "",
      postedCompany?.gstNo ? `TIN: ${postedCompany.gstNo}` : "",
    ].filter(Boolean).join("  |  ");
    if (compContactLine) {
      doc.setFontSize(5.9);
      doc.text(compContactLine, pageW / 2, 13.8, { align: "center" });
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    const headerPartnerText = (
      isSale ? "CUSTOMER: " + (invoice.partner || "N/A") : "SUPPLIER: " + (invoice.partner || "N/A")
    ).toUpperCase();
    doc.text(
      headerPartnerText.length > 34 ? headerPartnerText.slice(0, 34) + "..." : headerPartnerText,
      M,
      19.5
    );

    const docTypeTitle = documentTitle;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.text(docTypeTitle, R, 15.6, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.6);
    doc.text(`Bill #: ${invoice.invoiceNo || invoice.id.slice(0, 8)}`, R, 19.2, { align: "right" });
    doc.text(
      `Date: ${formatDDMMYYYY(invoice.date)}`,
      R,
      isUsd || expectedEtaStr || (!isSale && resolvedSupplierInvoiceNo) ? 21.8 : 22.4,
      { align: "right" }
    );
    if (!isSale && resolvedSupplierInvoiceNo) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.1);
      doc.text(`Supplier Inv #: ${resolvedSupplierInvoiceNo}`, R, 24.2, { align: "right" });
      doc.setFont("helvetica", "normal");
    } else if (expectedEtaStr) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.1);
      doc.text(`ETA: ${expectedEtaStr}`, R, 24.2, { align: "right" });
      doc.setFont("helvetica", "normal");
    } else if (isUsd) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.1);
      doc.text(`USD ($) | 1 USD = ${invRate} MVR`, R, 24.2, { align: "right" });
      doc.setFont("helvetica", "normal");
    }

    let y = 28.5;
    const hasExtraRefLine = Boolean(resolvedReference || (!isSale && resolvedSupplierInvoiceNo) || godownSummaryText);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.4);
    const partnerDisplay = String(invoice.partner || "N/A");
    const partnerNameMaxW = resolvedPartnerGst || resolvedPartnerPhone ? W * 0.62 : W - 8;
    const partnerNameLines = doc.splitTextToSize(partnerDisplay, partnerNameMaxW) as string[];
    const extraPartnerNameH = Math.max(0, partnerNameLines.length - 1) * 3.6;
    const partnerBoxH = 12.5 + extraPartnerNameH + (resolvedPartnerAddress ? 4.2 : 0) + (hasExtraRefLine ? 4.4 : 0);
    doc.setFillColor(248, 250, 252);
    doc.rect(M, y, W, partnerBoxH, "F");
    doc.setDrawColor(226, 232, 240);
    doc.rect(M, y, W, partnerBoxH, "S");

    doc.setFillColor(isSale ? 31 : 35, isSale ? 84 : 82, isSale ? 61 : 124);
    doc.rect(M, y, 2, partnerBoxH, "F");

    doc.setTextColor(100, 116, 139);
    doc.setFontSize(6.3);
    doc.setFont("helvetica", "bold");
    doc.text((isSale ? "CUSTOMER DETAILS:" : "SUPPLIER DETAILS:").toUpperCase(), M + 4, y + 3.8);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.4);
    partnerNameLines.forEach((line, lineIdx) => {
      doc.text(line, M + 4, y + 8.3 + lineIdx * 3.6);
    });

    let detailY = y + 12.2 + extraPartnerNameH;
    if (resolvedPartnerAddress) {
      doc.setTextColor(71, 85, 105);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.4);
      const addrLine =
        resolvedPartnerAddress.length > 58 ? resolvedPartnerAddress.slice(0, 58) + "..." : resolvedPartnerAddress;
      doc.text(`Address: ${addrLine}`, M + 4, detailY);
      detailY += 4.2;
    }

    if (hasExtraRefLine) {
      doc.setTextColor(30, 41, 59);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.3);
      const refParts = [
        godownSummaryText,
        !isSale && resolvedSupplierInvoiceNo ? `Supplier Inv #: ${resolvedSupplierInvoiceNo}` : "",
        resolvedReference ? `Reference: ${resolvedReference}` : "",
      ].filter(Boolean).join("  |  ");
      const trimmedRef = refParts.length > (isA4 ? 95 : 68) ? refParts.slice(0, isA4 ? 95 : 68) + "..." : refParts;
      doc.text(trimmedRef, M + 4, detailY);
    }

    if (resolvedPartnerGst) {
      doc.setTextColor(100, 116, 139);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.3);
      doc.text(`GSTIN: ${resolvedPartnerGst}`, R - 2, y + 7.2, { align: "right" });
    }
    if (resolvedPartnerPhone) {
      doc.setTextColor(71, 85, 105);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.3);
      doc.text(`Phone: ${resolvedPartnerPhone}`, R - 2, y + 11.2, { align: "right" });
    }

    y += partnerBoxH + 3.5;

    const drawTableHeader = (headerY: number) => {
      doc.setFillColor(15, 23, 42);
      const headerH = isA4 ? 7.6 : 6.6;
      doc.rect(M, headerY, W, headerH, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(isA4 ? 7.2 : 5.6);
      doc.setFont("helvetica", "bold");
      const textY = headerY + (isA4 ? 5.1 : 4.4);
      if (isDeliveryNoteDoc) {
        if (isA4) {
          doc.text("SR.NO", 15, textY, { align: "center" });
          doc.text("PRODUCT", 22, textY);
          doc.text("GODOWN", 121, textY, { align: "center" });
          doc.text("PACKING TYPE", 144.5, textY, { align: "center" });
          doc.text("QTY", 166.5, textY, { align: "center" });
          doc.text("EXPIRY", 188, textY, { align: "center" });
        } else {
          doc.text("SR.NO", 8.5, textY, { align: "center" });
          doc.text("PRODUCT", 13, textY);
          doc.text("GODOWN", 81.5, textY, { align: "center" });
          doc.text("PACKING TYPE", 100, textY, { align: "center" });
          doc.text("QTY", 116.5, textY, { align: "center" });
          doc.text("EXPIRY", 133.5, textY, { align: "center" });
        }
      } else {
        if (isA4) {
          doc.text("SR.NO", 14.5, textY, { align: "center" });
          doc.text("PRODUCT", 20, textY);
          doc.text("GODOWN", 97.5, textY, { align: "center" });
          doc.text("PACKING", 114, textY, { align: "center" });
          doc.text("QTY", 129, textY, { align: "center" });
          doc.text("RATE", 148.5, textY, { align: "right" });
          doc.text("GST AMT", 164, textY, { align: "right" });
          doc.text("EXPIRY", 176.5, textY, { align: "center" });
          doc.text("TOTAL", R - 1.5, textY, { align: "right" });
        } else {
          doc.text("SR.NO", 8.0, textY, { align: "center" });
          doc.text("PRODUCT", 11.5, textY);
          doc.text("GODOWN", 63.5, textY, { align: "center" });
          doc.text("PACKING", 75.5, textY, { align: "center" });
          doc.text("QTY", 86.5, textY, { align: "center" });
          doc.text("RATE", 103.5, textY, { align: "right" });
          doc.text("GST", 115.0, textY, { align: "right" });
          doc.text("EXPIRY", 122.8, textY, { align: "center" });
          doc.text("TOTAL", R - 1.0, textY, { align: "right" });
        }
      }
      return headerY + headerH;
    };

    const ensurePageSpace = (neededMm: number, repeatTableHeader = false) => {
      if (y + neededMm <= pageH - 8) return;
      doc.addPage(pdfFormat, "p");
      y = isA4 ? 10 : 9;
      if (repeatTableHeader) {
        y = drawTableHeader(y);
      }
    };

    y = drawTableHeader(y);
    const baseRowH = isA4 ? 6.6 : 5.6;
    const rowFontSize = isA4 ? 7.8 : 6.2;
    const firstLineBaseline = isA4 ? 4.5 : 3.8;
    const lineStep = isA4 ? 3.5 : 2.85;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(rowFontSize);
    doc.setTextColor(15, 23, 42);

    const productColMaxW = isDeliveryNoteDoc ? (isA4 ? 88 : 60) : (isA4 ? 70 : 47);
    const godownColMaxW = isDeliveryNoteDoc ? (isA4 ? 20 : 15) : (isA4 ? 13 : 9);
    const packingColMaxW = isDeliveryNoteDoc ? (isA4 ? 25 : 20) : (isA4 ? 18 : 14);

    itemsList.forEach((item: any, idx: number) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(rowFontSize);
      doc.setTextColor(15, 23, 42);

      const prod = products.find(p => p && p.id === item.productId);
      const pName = String(prod?.name || item.productName || "Product Line Item").trim();
      const gdnStr = formatItemGodown(item.godown || invoice.godown) || "-";
      const packStr = String(item.packingType || "-").trim() || "-";
      // Show ONLY numeric quantity (no base unit label); Packing Type is in its own column
      const qtyStr = formatStockQty(Number(item.quantity || 0), 3);
      const rateStr = fmtAmount(item.pricePerUnit || 0);
      const itemSub = item.subTotal || (item.quantity * (item.pricePerUnit || 0));
      const itemGstPct = item.gstPercent ?? prod?.gstPercent ?? invoice.gstPercent ?? 0;
      const itemGstAmt = (itemSub * itemGstPct) / 100;
      const gstStr = fmtAmount(itemGstAmt);
      const expStr = formatDDMMYYYY(item.expiryDate || invoice.expiryDate) || "N/A";
      const totStr = fmtAmount(itemSub);

      // Wrap full item name (plus godown & packing) cleanly onto multiple lines — never truncate with "..."
      const pLines = doc.splitTextToSize(pName, productColMaxW) as string[];
      const gLines = doc.splitTextToSize(gdnStr, godownColMaxW) as string[];
      const packLines = doc.splitTextToSize(packStr, packingColMaxW) as string[];
      const maxLines = Math.max(1, pLines.length, gLines.length, packLines.length);
      const actualRowH = Math.max(
        baseRowH,
        firstLineBaseline + (maxLines - 1) * lineStep + (isA4 ? 2.1 : 1.8)
      );

      ensurePageSpace(actualRowH + 0.5, true);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(rowFontSize);
      doc.setTextColor(15, 23, 42);

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(M, y, W, actualRowH, "F");
      }

      const srStr = String(idx + 1);
      const drawLines = (lines: string[], x: number, align?: "left" | "center" | "right") => {
        lines.forEach((line, lIdx) => {
          const ly = y + firstLineBaseline + lIdx * lineStep;
          if (align) doc.text(line, x, ly, { align });
          else doc.text(line, x, ly);
        });
      };

      if (isDeliveryNoteDoc) {
        if (isA4) {
          doc.text(srStr, 15, y + firstLineBaseline, { align: "center" });
          drawLines(pLines, 22);
          drawLines(gLines, 121, "center");
          drawLines(packLines, 144.5, "center");
          doc.text(qtyStr, 166.5, y + firstLineBaseline, { align: "center" });
          doc.text(expStr, 188, y + firstLineBaseline, { align: "center" });
        } else {
          doc.text(srStr, 8.5, y + firstLineBaseline, { align: "center" });
          drawLines(pLines, 13);
          drawLines(gLines, 81.5, "center");
          drawLines(packLines, 100, "center");
          doc.text(qtyStr, 116.5, y + firstLineBaseline, { align: "center" });
          doc.text(expStr, 133.5, y + firstLineBaseline, { align: "center" });
        }
      } else {
        if (isA4) {
          doc.text(srStr, 14.5, y + firstLineBaseline, { align: "center" });
          drawLines(pLines, 20);
          drawLines(gLines, 97.5, "center");
          drawLines(packLines, 114, "center");
          doc.text(qtyStr, 129, y + firstLineBaseline, { align: "center" });
          doc.text(rateStr, 148.5, y + firstLineBaseline, { align: "right" });
          doc.text(gstStr, 164, y + firstLineBaseline, { align: "right" });
          doc.text(expStr, 176.5, y + firstLineBaseline, { align: "center" });
          doc.setFont("helvetica", "bold");
          doc.text(totStr, R - 1.5, y + firstLineBaseline, { align: "right" });
          doc.setFont("helvetica", "normal");
        } else {
          doc.text(srStr, 8.0, y + firstLineBaseline, { align: "center" });
          drawLines(pLines, 11.5);
          drawLines(gLines, 63.5, "center");
          drawLines(packLines, 75.5, "center");
          doc.text(qtyStr, 86.5, y + firstLineBaseline, { align: "center" });
          doc.text(rateStr, 103.5, y + firstLineBaseline, { align: "right" });
          doc.text(gstStr, 115.0, y + firstLineBaseline, { align: "right" });
          doc.text(expStr, 122.8, y + firstLineBaseline, { align: "center" });
          doc.setFont("helvetica", "bold");
          doc.text(totStr, R - 1.0, y + firstLineBaseline, { align: "right" });
          doc.setFont("helvetica", "normal");
        }
      }

      y += actualRowH;
    });

    doc.setDrawColor(203, 213, 225);
    doc.line(M, y + 1.5, R, y + 1.5);

    if (!isDeliveryNoteDoc) {
      ensurePageSpace(24);
      y += 6.2;
      const totalsTopY = y;
      const totalsLabelX = isA4 ? 128 : 79;
      const totalsBoxX = isA4 ? 125 : 76;
      const bankBoxW = isA4 ? 105 : 66;
      doc.setFontSize(isA4 ? 8.2 : 7.1);
      doc.setTextColor(71, 85, 105);
      doc.text("Total Rate:", totalsLabelX, y);
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.text(`${invSymbol}${fmtAmount(effectiveSubTotal)}`, R - 1.5, y, { align: "right" });

      y += isA4 ? 5.2 : 4.5;
      doc.setFont("helvetica", "normal");
      doc.setTextColor(71, 85, 105);
      doc.text("Total GST Tax:", totalsLabelX, y);
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.text(`${invSymbol}${fmtAmount(effectiveGst)}`, R - 1.5, y, { align: "right" });

      y += isA4 ? 7.0 : 6.2;
      doc.setFillColor(15, 23, 42);
      doc.rect(totalsBoxX, y - 3.6, R - totalsBoxX, isA4 ? 8.4 : 7.6, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(isA4 ? 8.8 : 7.6);
      doc.setFont("helvetica", "bold");
      doc.text("GRAND TOTAL:", totalsLabelX, y + (isA4 ? 1.8 : 1.4));
      doc.text(`${invSymbol}${fmtAmount(effectiveGrandTotal)}`, R - 1.5, y + (isA4 ? 1.8 : 1.4), { align: "right" });

      if (isSale && postedCompany?.bankDetails) {
        const bankBoxY = totalsTopY - 2.6;
        const bankBoxH = y + (isA4 ? 4.8 : 4.0) - bankBoxY;
        doc.setFillColor(248, 250, 252);
        doc.rect(M, bankBoxY, bankBoxW, bankBoxH, "F");
        doc.setDrawColor(203, 213, 225);
        doc.rect(M, bankBoxY, bankBoxW, bankBoxH, "S");
        doc.setTextColor(71, 85, 105);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(isA4 ? 7.2 : 6.3);
        doc.text("BANK DETAILS", M + 3, bankBoxY + 4.8);
        doc.setTextColor(15, 23, 42);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(isA4 ? 8.0 : 7.1);
        doc.text(postedCompany.bankDetails, M + 3, bankBoxY + (isA4 ? 11.4 : 10.2));
      }

      if (isUsd) {
        y += 6.5;
        doc.setFontSize(6.3);
        doc.setFont("helvetica", "italic");
        doc.setTextColor(100, 116, 139);
        doc.text(
          `(Exchange Rate: 1 USD = ${invRate} MVR  ≈ MVR ${fmtAmount(effectiveGrandTotal * invRate)})`,
          R - 1.5,
          y + 0.8,
          { align: "right" }
        );
      }
    }

    if (sealStatus.showPaymentOption) {
      const boxHeight = isMultiPayment ? 6.8 + normalizedPayments.length * 4.0 : 6.8;
      ensurePageSpace(boxHeight + 8);
      y += 8;
      doc.setFillColor(248, 250, 252);
      doc.rect(M, y - 2.5, W, boxHeight, "F");
      doc.setDrawColor(226, 232, 240);
      doc.rect(M, y - 2.5, W, boxHeight, "S");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.8);
      doc.setTextColor(15, 23, 42);
      doc.text(
        isMultiPayment
          ? `PAYMENT OPTION: ${sealStatus.paymentOptionLabel}`
          : `PAYMENT: ${sealStatus.paymentOptionLabel}`,
        M + 3,
        y + 1.8
      );
      if (isMultiPayment) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.8);
        let py = y + 5.6;
        normalizedPayments.forEach((p) => {
          doc.setTextColor(71, 85, 105);
          doc.text(`${formatPaymentMethodUpper(p.method)}:`, M + 6, py);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(15, 23, 42);
          doc.text(`${invSymbol}${fmtAmount(p.amount)}`, 68, py, { align: "right" });
          doc.setFont("helvetica", "normal");
          py += 4.0;
        });
      }
      y += boxHeight - 2.5;
    }

    if (sealStatus.isPaid || sealStatus.isDelivered) {
      ensurePageSpace(24);
      y += 5;
      let sealRightX = R - 1;

      if (sealStatus.isDelivered) {
        const boxW = 34;
        const boxH = 14.5;
        const boxX = sealRightX - boxW;
        const boxY = y + 1.5;
        doc.setDrawColor(30, 64, 175);
        doc.setLineWidth(0.75);
        doc.roundedRect(boxX, boxY, boxW, boxH, 1.6, 1.6, "S");
        doc.setLineWidth(0.3);
        doc.roundedRect(boxX + 1.1, boxY + 1.1, boxW - 2.2, boxH - 2.2, 1.0, 1.0, "S");
        doc.line(boxX + 3, boxY + 9.8, boxX + boxW - 3, boxY + 9.8);
        doc.setTextColor(30, 64, 175);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.text("DELIVERED", boxX + boxW / 2, boxY + 7.4, { align: "center" });
        doc.setFontSize(4.7);
        const subLbl = companyName.toUpperCase();
        doc.text(subLbl.length > 26 ? `${subLbl.slice(0, 25)}...` : subLbl, boxX + boxW / 2, boxY + 12.4, { align: "center" });
        sealRightX = boxX - 5;
      }

      if (sealStatus.isPaid) {
        const stampSize = 18;
        const stampX = sealRightX - stampSize;
        const stampY = y;
        let drewImg = false;
        if (paidStampDataUrl) {
          try {
            const fmt = paidStampDataUrl.includes("image/png") ? "PNG" : "JPEG";
            doc.addImage(paidStampDataUrl, fmt, stampX, stampY, stampSize, stampSize);
            drewImg = true;
          } catch {}
        }
        if (!drewImg) {
          const cx = stampX + stampSize / 2;
          const cy = stampY + stampSize / 2;
          const r = stampSize / 2;
          doc.setDrawColor(21, 128, 61);
          doc.setLineWidth(0.75);
          doc.circle(cx, cy, r, "S");
          doc.setLineWidth(0.35);
          doc.circle(cx, cy, r - 1.4, "S");
          doc.setTextColor(21, 128, 61);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(9.2);
          doc.text("PAID", cx, cy + 1.4, { align: "center" });
          doc.setFontSize(4.3);
          doc.text("THANK YOU", cx, cy + 5.2, { align: "center" });
        }
      }
      doc.setLineWidth(0.2);
      doc.setDrawColor(203, 213, 225);
    }

  return doc;
}
