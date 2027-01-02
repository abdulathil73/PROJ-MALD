import type { Customer, Product, StockEntry, Supplier } from "../types";
import {
  PRECONFIGURED_COMPANIES,
  getGodownDisplayName,
  getStockEntrySubTotal,
  getStockEntryGrandTotal,
  formatDDMMYYYY,
  formatDocumentReference,
  fmtAmount,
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
 * Builds the clean, ink-saving white PDF matching the exact on-screen Preview & hard-copy Print
 * layout (centered logo, centered company header, Customer Details left + Document pill/Bill#/Date/
 * Payment/Godowns/Reference right, light-gray table header with single-line product fit, Bank Details
 * left + Total Rate/Total GST/Grand Total right, and official Paid & Delivered seals).
 * Used identically for both Download PDF and Viber PDF sharing (A5 default & A4 portrait).
 */
export async function buildInvoicePdf(
  invoice: StockEntry,
  products: Product[],
  activeCompanyId?: string,
  partners?: { customers?: Customer[]; suppliers?: Supplier[]; paperSize?: "a5" | "a4" }
) {
  const { isSale, isDeliveryNoteDoc, isGrnDoc } = getInvoiceDocumentFlags(invoice);
  const hidePricingDoc = isDeliveryNoteDoc || isGrnDoc;
  const documentTitle = getInvoiceDocumentTitle(invoice, { uppercase: true });
  const expectedEtaStr = formatDDMMYYYY(
    invoice.expectedDeliveryDate || invoice.items?.find((i) => i.expectedDeliveryDate)?.expectedDeliveryDate
  );

  const postedCompanyId =
    (invoice as any)?.companyId ||
    (invoice as any)?.branchId ||
    (activeCompanyId && activeCompanyId !== "all" ? activeCompanyId : "fb_evening");
  const postedCompany =
    PRECONFIGURED_COMPANIES.find((c) => c && c.id === postedCompanyId) || PRECONFIGURED_COMPANIES[0];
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
  const resolvedReference = formatDocumentReference(invoice.note)
    .replace(/^ref(?:erence)?\s*[:#-]\s*/i, "")
    .trim();

  const { jsPDF } = await import("jspdf");
  const isA4 = partners?.paperSize === "a4";
  const pdfFormat = isA4 ? "a4" : "a5";
  const doc = new jsPDF({ orientation: "p", unit: "mm", format: pdfFormat });
  const [companyLogo, paidStampDataUrl] = await Promise.all([
    loadCompanyLogoDataUrl(postedCompanyId),
    sealStatus.isPaid ? loadPaidStampDataUrl(postedCompanyId, companyName) : Promise.resolve(null),
  ]);

  const pageW = isA4 ? 210 : 148;
  const pageH = isA4 ? 297 : 210;
  const M = isA4 ? 9 : 5;
  const R = pageW - M;
  const W = pageW - M * 2;

  const formatItemGodown = (raw?: string | null) => {
    const cleaned = String(raw || "").trim();
    if (!cleaned) return "";
    return getGodownDisplayName(postedCompanyId, cleaned);
  };
  const itemsList =
    invoice.items && invoice.items.length > 0
      ? invoice.items
      : [
          {
            productId: invoice.productId,
            productName: invoice.productName,
            godown: invoice.godown,
            packingType: invoice.packingType,
            quantity: invoice.quantity || 1,
            pricePerUnit: invoice.pricePerUnit || 0,
            gstPercent: invoice.gstPercent || 0,
            subTotal: invoice.subTotal || (invoice.quantity || 1) * (invoice.pricePerUnit || 0),
            expiryDate: invoice.expiryDate,
          },
        ];
  const uniqueGodownLabels = Array.from(
    new Set(itemsList.map((it: any) => formatItemGodown(it?.godown || invoice.godown)).filter(Boolean))
  );

  // ── 1. CLEAN WHITE INK-SAVING CENTERED COMPANY HEADER (EXACT PREVIEW POSITIONS) ──
  let y = isA4 ? 7 : 5.5;

  if (companyLogo) {
    try {
      const fmt = companyLogo.includes("image/png") ? "PNG" : "JPEG";
      const maxLogoH = isA4 ? 14 : 11;
      const maxLogoW = isA4 ? 28 : 22;
      let drawW = maxLogoH;
      let drawH = maxLogoH;
      try {
        const props = doc.getImageProperties(companyLogo);
        if (props && props.width > 0 && props.height > 0) {
          const ratio = props.width / props.height;
          drawH = maxLogoH;
          drawW = drawH * ratio;
          if (drawW > maxLogoW) {
            drawW = maxLogoW;
            drawH = drawW / ratio;
          }
        }
      } catch {}
      doc.addImage(companyLogo, fmt, (pageW - drawW) / 2, y, drawW, drawH);
      y += drawH + (isA4 ? 3.8 : 3.0);
    } catch {
      y += 1;
    }
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(isA4 ? 15 : 12.5);
  doc.text(companyName.toUpperCase(), pageW / 2, y, { align: "center" });
  y += isA4 ? 4.8 : 4.0;

  if (postedCompany?.address) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(isA4 ? 8.6 : 7.3);
    doc.setTextColor(51, 65, 85);
    doc.text(postedCompany.address, pageW / 2, y, { align: "center" });
    y += isA4 ? 4.0 : 3.3;
  }

  const contactLine = [
    postedCompany?.phone ? `Tel: ${postedCompany.phone}` : "",
    postedCompany?.email || "",
    postedCompany?.gstNo ? `TIN: ${postedCompany.gstNo}` : "",
  ]
    .filter(Boolean)
    .join("  |  ");
  if (contactLine) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(isA4 ? 8.2 : 6.9);
    doc.setTextColor(71, 85, 105);
    doc.text(contactLine, pageW / 2, y, { align: "center" });
    y += isA4 ? 3.5 : 2.8;
  }

  // Crisp dark horizontal divider under company header (exact preview match)
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(M, y, R, y);
  doc.setLineWidth(0.2);

  // ── 2. TWO-COLUMN CUSTOMER DETAILS (LEFT) & DOCUMENT INFO (RIGHT) ──────────────
  y += isA4 ? 4.8 : 3.8;
  const metaStartY = y;
  const leftMaxW = W * 0.57;

  // Left: Customer / Supplier Details
  let leftY = metaStartY;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(isA4 ? 8.5 : 7.2);
  doc.setTextColor(100, 116, 139);
  doc.text(isSale ? "Customer Details:" : "Supplier Details:", M, leftY);
  leftY += isA4 ? 4.5 : 3.7;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(isA4 ? 10.5 : 8.8);
  doc.setTextColor(15, 23, 42);
  const partnerLines = doc.splitTextToSize(String(invoice.partner || "N/A"), leftMaxW) as string[];
  partnerLines.forEach((line, i) => {
    doc.text(line, M, leftY + i * (isA4 ? 4.3 : 3.5));
  });
  leftY += Math.max(1, partnerLines.length) * (isA4 ? 4.3 : 3.5);

  if (resolvedPartnerAddress) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(isA4 ? 8.4 : 7.1);
    doc.setTextColor(51, 65, 85);
    const addrLines = doc.splitTextToSize(`Address: ${resolvedPartnerAddress}`, leftMaxW) as string[];
    addrLines.slice(0, 2).forEach((line, i) => {
      doc.text(line, M, leftY + i * (isA4 ? 3.8 : 3.1));
    });
    leftY += Math.min(2, addrLines.length) * (isA4 ? 3.8 : 3.1);
  }

  const partnerContact = [
    resolvedPartnerPhone ? `Phone: ${resolvedPartnerPhone}` : "",
    resolvedPartnerGst ? `GSTIN: ${resolvedPartnerGst}` : "",
  ]
    .filter(Boolean)
    .join("  |  ");
  if (partnerContact) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(isA4 ? 8.3 : 7.0);
    doc.setTextColor(71, 85, 105);
    doc.text(partnerContact, M, leftY);
    leftY += isA4 ? 3.8 : 3.1;
  }

  // Right: Document Badge + Bill #, Date, Payment, Godowns, Reference
  let rightY = metaStartY;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(isA4 ? 9.0 : 7.6);
  const pillPadX = isA4 ? 3.8 : 2.8;
  const pillW = doc.getTextWidth(documentTitle) + pillPadX * 2;
  const pillH = isA4 ? 6.0 : 5.0;
  const pillX = R - pillW;
  const pillTopY = rightY - (isA4 ? 4.1 : 3.4);
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(pillX, pillTopY, pillW, pillH, 1.0, 1.0, "FD");
  doc.setTextColor(15, 23, 42);
  doc.text(documentTitle, pillX + pillW / 2, pillTopY + (isA4 ? 4.2 : 3.5), { align: "center" });
  rightY = pillTopY + pillH + (isA4 ? 3.9 : 3.2);

  const metaLineStep = isA4 ? 4.1 : 3.35;
  const drawRightMeta = (label: string, value: string, boldValue = true) => {
    doc.setFontSize(isA4 ? 8.4 : 7.1);
    doc.setFont("helvetica", boldValue ? "bold" : "normal");
    const valW = doc.getTextWidth(value);
    doc.setTextColor(15, 23, 42);
    doc.text(value, R, rightY, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setTextColor(71, 85, 105);
    doc.text(`${label} `, R - valW, rightY, { align: "right" });
    rightY += metaLineStep;
  };

  drawRightMeta("Bill #:", invoice.invoiceNo || invoice.id.slice(0, 8), true);
  if (!isSale && resolvedSupplierInvoiceNo) {
    drawRightMeta("Supplier Inv #:", resolvedSupplierInvoiceNo, true);
  }
  drawRightMeta("Date:", formatDDMMYYYY(invoice.date), false);
  if (sealStatus.showPaymentOption) {
    drawRightMeta("Payment:", sealStatus.paymentOptionLabel, true);
  }
  if (uniqueGodownLabels.length > 0) {
    drawRightMeta(
      uniqueGodownLabels.length > 1 ? "Godowns:" : "Godown:",
      uniqueGodownLabels.join(", "),
      true
    );
  }
  if (resolvedReference) {
    drawRightMeta("Reference:", resolvedReference, true);
  }
  if (expectedEtaStr) {
    drawRightMeta("ETA:", expectedEtaStr, true);
  }
  if (isUsd) {
    drawRightMeta("Currency:", `USD ($) · 1 USD = ${invRate} MVR`, true);
  }

  y = Math.max(leftY, rightY) + (isA4 ? 1.5 : 1.0);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.line(M, y, R, y);
  y += isA4 ? 3.2 : 2.4;

  // ── 3. LIGHT-GRAY HEADER LINE-ITEMS TABLE (SINGLE-LINE PRODUCT WIDTH!) ─────────
  // Column coordinates carefully tuned so Product gets maximum width (~53mm A5 / ~78mm A4)
  // keeping normal product names on 1 crisp single line while still wrapping extra-long names cleanly.
  const drawTableHeader = (headerY: number) => {
    const headerH = isA4 ? 7.2 : 6.0;
    doc.setFillColor(241, 245, 249);
    doc.rect(M, headerY, W, headerH, "F");
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.4);
    doc.line(M, headerY + headerH, R, headerY + headerH);
    doc.setLineWidth(0.2);

    doc.setTextColor(51, 65, 85);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(isA4 ? 8.0 : 6.2);
    const textY = headerY + (isA4 ? 5.0 : 4.1);

    if (hidePricingDoc) {
      if (isA4) {
        doc.text("SR.NO", M + 5, textY, { align: "center" });
        doc.text("PRODUCT", M + 12, textY);
        doc.text("GODOWN", 122, textY, { align: "center" });
        doc.text("PACKING TYPE", 145, textY, { align: "center" });
        doc.text("QUANTITY", 167, textY, { align: "center" });
        doc.text("EXPIRY DATE", 189, textY, { align: "center" });
      } else {
        doc.text("SR.NO", M + 3.5, textY, { align: "center" });
        doc.text("PRODUCT", M + 8.5, textY);
        doc.text("GODOWN", 82, textY, { align: "center" });
        doc.text("PACKING TYPE", 100.5, textY, { align: "center" });
        doc.text("QTY", 117, textY, { align: "center" });
        doc.text("EXPIRY", 134, textY, { align: "center" });
      }
    } else if (isA4) {
      doc.text("SR.NO", M + 4.5, textY, { align: "center" });
      doc.text("PRODUCT", M + 10.5, textY);
      doc.text("GODOWN", 101.5, textY, { align: "center" });
      doc.text("PACKING TYPE", 119.5, textY, { align: "center" });
      doc.text("QTY", 134.5, textY, { align: "center" });
      doc.text("RATE", 151.5, textY, { align: "right" });
      doc.text("GST AMT", 166.5, textY, { align: "right" });
      doc.text("EXPIRY", 179.5, textY, { align: "center" });
      doc.text("TOTAL RATE", R - 1.2, textY, { align: "right" });
    } else {
      doc.text("SR.NO", M + 3.2, textY, { align: "center" });
      doc.text("PRODUCT", M + 8.2, textY);
      doc.text("GODOWN", 68.5, textY, { align: "center" });
      doc.text("PACKING", 81.2, textY, { align: "center" });
      doc.text("QTY", 92.5, textY, { align: "center" });
      doc.text("RATE", 106.0, textY, { align: "right" });
      doc.text("GST", 115.8, textY, { align: "right" });
      doc.text("EXPIRY", 124.2, textY, { align: "center" });
      doc.text("TOTAL", R - 0.8, textY, { align: "right" });
    }
    return headerY + headerH;
  };

  const ensurePageSpace = (neededMm: number, repeatTableHeader = false) => {
    if (y + neededMm <= pageH - 8) return;
    doc.addPage(pdfFormat, "p");
    y = isA4 ? 9 : 7;
    if (repeatTableHeader) {
      y = drawTableHeader(y);
    }
  };

  y = drawTableHeader(y);

  const baseRowH = isA4 ? 6.8 : 5.6;
  const rowFontSize = isA4 ? 8.5 : 6.7;
  const firstLineBaseline = isA4 ? 4.7 : 3.9;
  const lineStep = isA4 ? 3.6 : 2.95;

  const productColMaxW = hidePricingDoc ? (isA4 ? 91 : 63) : isA4 ? 77 : 51.8;
  const godownColMaxW = hidePricingDoc ? (isA4 ? 20 : 15) : isA4 ? 13 : 9.5;
  const packingColMaxW = hidePricingDoc ? (isA4 ? 26 : 21) : isA4 ? 22 : 16.5;

  itemsList.forEach((item: any, idx: number) => {
    const prod = products.find((p) => p && p.id === item.productId);
    const pName = String(prod?.name || item.productName || "Product Line Item").trim();
    const gdnStr = formatItemGodown(item.godown || invoice.godown) || "-";
    const packStr = String(item.packingType || "-").trim() || "-";
    const qtyStr = formatStockQty(Number(item.quantity || 0), 3);
    const rateStr = fmtAmount(item.pricePerUnit || 0);
    const itemSub = item.subTotal || item.quantity * (item.pricePerUnit || 0);
    const itemGstPct = item.gstPercent ?? prod?.gstPercent ?? invoice.gstPercent ?? 0;
    const itemGstAmt = (itemSub * itemGstPct) / 100;
    const gstStr = fmtAmount(itemGstAmt);
    const expStr = formatDDMMYYYY(item.expiryDate || invoice.expiryDate) || "N/A";
    const totStr = fmtAmount(itemSub);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(rowFontSize);
    const pLines = doc.splitTextToSize(pName, productColMaxW) as string[];
    doc.setFont("helvetica", "normal");
    const gLines = doc.splitTextToSize(gdnStr, godownColMaxW) as string[];
    const packLines = doc.splitTextToSize(packStr, packingColMaxW) as string[];
    const maxLines = Math.max(1, pLines.length, gLines.length, packLines.length);
    const actualRowH = Math.max(
      baseRowH,
      firstLineBaseline + (maxLines - 1) * lineStep + (isA4 ? 1.9 : 1.55)
    );

    ensurePageSpace(actualRowH + 0.5, true);

    // Subtle hairline bottom border per row (clean white background — saves ink!)
    doc.setDrawColor(229, 231, 235);
    doc.setLineWidth(0.18);
    doc.line(M, y + actualRowH, R, y + actualRowH);

    const drawLines = (lines: string[], x: number, align?: "left" | "center" | "right") => {
      lines.forEach((line, lIdx) => {
        const ly = y + firstLineBaseline + lIdx * lineStep;
        if (align) doc.text(line, x, ly, { align });
        else doc.text(line, x, ly);
      });
    };

    const srStr = String(idx + 1);
    doc.setFontSize(rowFontSize);

    if (hidePricingDoc) {
      if (isA4) {
        doc.setFont("helvetica", "normal");
        doc.setTextColor(71, 85, 105);
        doc.text(srStr, M + 5, y + firstLineBaseline, { align: "center" });
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        drawLines(pLines, M + 12);
        doc.setFont("helvetica", "bold");
        drawLines(gLines, 122, "center");
        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);
        drawLines(packLines, 145, "center");
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(qtyStr, 167, y + firstLineBaseline, { align: "center" });
        doc.setFont("helvetica", "normal");
        doc.setTextColor(71, 85, 105);
        doc.text(expStr, 189, y + firstLineBaseline, { align: "center" });
      } else {
        doc.setFont("helvetica", "normal");
        doc.setTextColor(71, 85, 105);
        doc.text(srStr, M + 3.5, y + firstLineBaseline, { align: "center" });
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        drawLines(pLines, M + 8.5);
        doc.setFont("helvetica", "bold");
        drawLines(gLines, 82, "center");
        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);
        drawLines(packLines, 100.5, "center");
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(qtyStr, 117, y + firstLineBaseline, { align: "center" });
        doc.setFont("helvetica", "normal");
        doc.setTextColor(71, 85, 105);
        doc.text(expStr, 134, y + firstLineBaseline, { align: "center" });
      }
    } else if (isA4) {
      doc.setFont("helvetica", "normal");
      doc.setTextColor(71, 85, 105);
      doc.text(srStr, M + 4.5, y + firstLineBaseline, { align: "center" });
      doc.setFont("helvetica", "bold");
      doc.setTextColor(15, 23, 42);
      drawLines(pLines, M + 10.5);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(30, 41, 59);
      drawLines(gLines, 101.5, "center");
      doc.setFont("helvetica", "normal");
      doc.setTextColor(51, 65, 85);
      drawLines(packLines, 119.5, "center");
      doc.setFont("helvetica", "bold");
      doc.setTextColor(15, 23, 42);
      doc.text(qtyStr, 134.5, y + firstLineBaseline, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setTextColor(30, 41, 59);
      doc.text(rateStr, 151.5, y + firstLineBaseline, { align: "right" });
      doc.text(gstStr, 166.5, y + firstLineBaseline, { align: "right" });
      doc.setTextColor(71, 85, 105);
      doc.text(expStr, 179.5, y + firstLineBaseline, { align: "center" });
      doc.setFont("helvetica", "bold");
      doc.setTextColor(15, 23, 42);
      doc.text(totStr, R - 1.2, y + firstLineBaseline, { align: "right" });
    } else {
      doc.setFont("helvetica", "normal");
      doc.setTextColor(71, 85, 105);
      doc.text(srStr, M + 3.2, y + firstLineBaseline, { align: "center" });
      doc.setFont("helvetica", "bold");
      doc.setTextColor(15, 23, 42);
      drawLines(pLines, M + 8.2);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(30, 41, 59);
      drawLines(gLines, 68.5, "center");
      doc.setFont("helvetica", "normal");
      doc.setTextColor(51, 65, 85);
      drawLines(packLines, 81.2, "center");
      doc.setFont("helvetica", "bold");
      doc.setTextColor(15, 23, 42);
      doc.text(qtyStr, 92.5, y + firstLineBaseline, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setTextColor(30, 41, 59);
      doc.text(rateStr, 106.0, y + firstLineBaseline, { align: "right" });
      doc.text(gstStr, 115.8, y + firstLineBaseline, { align: "right" });
      doc.setTextColor(71, 85, 105);
      doc.text(expStr, 124.2, y + firstLineBaseline, { align: "center" });
      doc.setFont("helvetica", "bold");
      doc.setTextColor(15, 23, 42);
      doc.text(totStr, R - 0.8, y + firstLineBaseline, { align: "right" });
    }

    y += actualRowH;
  });

  // Top divider above bottom summary (exact preview match)
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(M, y + 1.2, R, y + 1.2);
  doc.setLineWidth(0.2);

  // ── 4. BOTTOM ROW: BANK DETAILS & PAYMENT (LEFT) + TOTALS (RIGHT, INK-SAVING) ──
  const bottomBlockNeeded = hidePricingDoc ? 14 : 26;
  ensurePageSpace(bottomBlockNeeded);
  y += isA4 ? 4.5 : 3.8;
  const bottomStartY = y;
  const leftColW = isA4 ? 102 : 69;
  const totalsLabelX = isA4 ? R - 76 : R - 56;

  // Left: Bank Details Box + Payment Info
  let leftBottomY = bottomStartY;
  if (isSale && !hidePricingDoc && postedCompany?.bankDetails) {
    const bankBoxH = isA4 ? 14 : 12;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(M, leftBottomY, leftColW, bankBoxH, 1.0, 1.0, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(isA4 ? 7.8 : 6.7);
    doc.setTextColor(71, 85, 105);
    doc.text("BANK DETAILS", M + 2.8, leftBottomY + (isA4 ? 4.8 : 4.1));
    doc.setFontSize(isA4 ? 9.2 : 7.8);
    doc.setTextColor(15, 23, 42);
    doc.text(postedCompany.bankDetails, M + 2.8, leftBottomY + (isA4 ? 10.6 : 9.2));
    leftBottomY += bankBoxH + 2.2;
  }

  if (sealStatus.showPaymentOption) {
    const payBoxH = isMultiPayment
      ? (isA4 ? 7.0 : 6.0) + normalizedPayments.length * (isA4 ? 4.2 : 3.6)
      : isA4
      ? 7.2
      : 6.2;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(M, leftBottomY, leftColW, payBoxH, 1.0, 1.0, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(isA4 ? 8.0 : 6.9);
    doc.setTextColor(15, 23, 42);
    doc.text(
      isMultiPayment
        ? `PAYMENT OPTION: ${sealStatus.paymentOptionLabel}`
        : `PAYMENT: ${sealStatus.paymentOptionLabel}`,
      M + 2.8,
      leftBottomY + (isA4 ? 4.8 : 4.2)
    );
    if (isMultiPayment) {
      let py = leftBottomY + (isA4 ? 9.0 : 7.8);
      doc.setFontSize(isA4 ? 7.8 : 6.6);
      normalizedPayments.forEach((p) => {
        doc.setFont("helvetica", "normal");
        doc.setTextColor(71, 85, 105);
        doc.text(`${formatPaymentMethodUpper(p.method)}:`, M + 4.5, py);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(`${invSymbol}${fmtAmount(p.amount)}`, M + leftColW - 2.8, py, { align: "right" });
        py += isA4 ? 4.2 : 3.6;
      });
    }
    leftBottomY += payBoxH;
  }

  // Right: Clean White Totals Summary (Zero heavy black ink box!)
  let rightBottomY = bottomStartY;
  if (!hidePricingDoc) {
    rightBottomY += isA4 ? 4.2 : 3.5;
    doc.setFontSize(isA4 ? 9.2 : 7.8);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(71, 85, 105);
    doc.text("Total Rate:", totalsLabelX, rightBottomY);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(15, 23, 42);
    doc.text(`${invSymbol}${fmtAmount(effectiveSubTotal)}`, R - 0.8, rightBottomY, { align: "right" });

    rightBottomY += isA4 ? 5.2 : 4.4;
    doc.setFont("helvetica", "normal");
    doc.setTextColor(71, 85, 105);
    doc.text("Total GST:", totalsLabelX, rightBottomY);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(15, 23, 42);
    doc.text(`${invSymbol}${fmtAmount(effectiveGst)}`, R - 0.8, rightBottomY, { align: "right" });

    rightBottomY += isA4 ? 2.6 : 2.2;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.line(totalsLabelX, rightBottomY, R, rightBottomY);
    doc.setLineWidth(0.2);

    rightBottomY += isA4 ? 5.4 : 4.7;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(isA4 ? 10.8 : 9.2);
    doc.setTextColor(15, 23, 42);
    doc.text("GRAND TOTAL:", totalsLabelX, rightBottomY);
    doc.text(`${invSymbol}${fmtAmount(effectiveGrandTotal)}`, R - 0.8, rightBottomY, { align: "right" });

    if (isUsd) {
      rightBottomY += isA4 ? 4.5 : 3.8;
      doc.setFont("helvetica", "italic");
      doc.setFontSize(isA4 ? 7.0 : 5.8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `1 USD = ${invRate} MVR ≈ MVR ${fmtAmount(effectiveGrandTotal * invRate)}`,
        R - 0.8,
        rightBottomY,
        { align: "right" }
      );
    }
    rightBottomY += 1.5;
  }

  y = Math.max(leftBottomY, rightBottomY);

  // ── 5. OFFICIAL PAID & DELIVERED SEALS ─────────────────────────────────────────
  if (sealStatus.isPaid || sealStatus.isDelivered) {
    ensurePageSpace(24);
    y += isA4 ? 5 : 4;
    let sealRightX = R - 1;

    if (sealStatus.isDelivered) {
      const boxW = isA4 ? 38 : 33;
      const boxH = isA4 ? 15.5 : 13.8;
      const boxX = sealRightX - boxW;
      const boxY = y + 1.5;
      doc.setDrawColor(30, 64, 175);
      doc.setLineWidth(0.75);
      doc.roundedRect(boxX, boxY, boxW, boxH, 1.5, 1.5, "S");
      doc.setLineWidth(0.3);
      doc.roundedRect(boxX + 1.1, boxY + 1.1, boxW - 2.2, boxH - 2.2, 1.0, 1.0, "S");
      doc.line(boxX + 3, boxY + (isA4 ? 10.2 : 9.2), boxX + boxW - 3, boxY + (isA4 ? 10.2 : 9.2));
      doc.setTextColor(30, 64, 175);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(isA4 ? 10 : 9);
      doc.text("DELIVERED", boxX + boxW / 2, boxY + (isA4 ? 7.8 : 7.0), { align: "center" });
      doc.setFontSize(isA4 ? 5.0 : 4.5);
      const subLbl = companyName.toUpperCase();
      doc.text(subLbl.length > 26 ? `${subLbl.slice(0, 25)}...` : subLbl, boxX + boxW / 2, boxY + (isA4 ? 13.2 : 11.9), {
        align: "center",
      });
      sealRightX = boxX - 5;
    }

    if (sealStatus.isPaid) {
      const stampSize = isA4 ? 20 : 17.5;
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
