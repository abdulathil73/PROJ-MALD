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

export type RgbTuple = [number, number, number];

export interface PdfThemePalette {
  /** Deep executive charcoal-obsidian for masthead, table header & grand total */
  obsidian: RgbTuple;
  /** Slightly lighter obsidian for subtle geometric depth band */
  obsidianSoft: RgbTuple;
  /** Rich company brand accent (metallic gold / burnt terracotta / deep emerald / royal sapphire) */
  accent: RgbTuple;
  /** Light warm/cool tint of the brand accent for callout cards */
  accentTint: RgbTuple;
  /** Subtle border tint for accent callout cards */
  accentBorder: RgbTuple;
  /** Soft alternating zebra surface */
  surfaceSoft: RgbTuple;
  /** Crisp structural hairline border */
  rule: RgbTuple;
  /** Primary body ink */
  ink: RgbTuple;
  /** Secondary body ink */
  inkSecondary: RgbTuple;
  /** Muted caption ink */
  inkMuted: RgbTuple;
}

export function getExecutivePdfTheme(companyId: string, fallbackRgb?: RgbTuple): PdfThemePalette {
  const base: Omit<PdfThemePalette, "accent" | "accentTint" | "accentBorder"> = {
    obsidian: [17, 24, 39],
    obsidianSoft: [30, 41, 59],
    surfaceSoft: [248, 250, 252],
    rule: [218, 224, 232],
    ink: [15, 23, 42],
    inkSecondary: [51, 65, 85],
    inkMuted: [100, 116, 139],
  };

  if (companyId === "city_sales") {
    return {
      ...base,
      accent: [194, 126, 18],      // Regal executive amber-gold
      accentTint: [254, 249, 238], // Warm champagne-ivory tint
      accentBorder: [236, 208, 146],
    };
  }
  if (companyId === "fb_evening") {
    return {
      ...base,
      accent: [194, 65, 12],
      accentTint: [255, 247, 237],
      accentBorder: [246, 198, 162],
    };
  }
  if (companyId === "fb_fihara") {
    return {
      ...base,
      accent: [13, 132, 92],
      accentTint: [238, 251, 246],
      accentBorder: [167, 226, 204],
    };
  }
  if (companyId === "annlee") {
    return {
      ...base,
      accent: [29, 78, 216],
      accentTint: [239, 245, 255],
      accentBorder: [182, 206, 250],
    };
  }

  const acc: RgbTuple = fallbackRgb || [194, 126, 18];
  const mixWhite = (c: RgbTuple, ratio: number): RgbTuple => [
    Math.round(c[0] + (255 - c[0]) * ratio),
    Math.round(c[1] + (255 - c[1]) * ratio),
    Math.round(c[2] + (255 - c[2]) * ratio),
  ];
  return {
    ...base,
    accent: acc,
    accentTint: mixWhite(acc, 0.92),
    accentBorder: mixWhite(acc, 0.65),
  };
}

export function amountToWords(amount: number, currencyCode: "MVR" | "USD"): string {
  const safe = Math.max(0, Number.isFinite(amount) ? amount : 0);
  const whole = Math.floor(safe);
  const cents = Math.round((safe - whole) * 100);

  const ones = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
    "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
    "Seventeen", "Eighteen", "Nineteen",
  ];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  const underThousand = (n: number): string => {
    const parts: string[] = [];
    if (n >= 100) {
      parts.push(`${ones[Math.floor(n / 100)]} Hundred`);
      n %= 100;
    }
    if (n >= 20) {
      const t = tens[Math.floor(n / 10)];
      const o = ones[n % 10];
      parts.push(o ? `${t}-${o}` : t);
    } else if (n > 0) {
      parts.push(ones[n]);
    }
    return parts.join(" ");
  };

  let words = "";
  if (whole === 0) {
    words = "Zero";
  } else {
    const scales = ["", "Thousand", "Million", "Billion"];
    let rem = whole;
    let scaleIdx = 0;
    const chunks: string[] = [];
    while (rem > 0 && scaleIdx < scales.length) {
      const chunk = rem % 1000;
      if (chunk > 0) {
        const chunkWords = underThousand(chunk);
        chunks.unshift(scales[scaleIdx] ? `${chunkWords} ${scales[scaleIdx]}` : chunkWords);
      }
      rem = Math.floor(rem / 1000);
      scaleIdx++;
    }
    words = chunks.join(" ");
  }

  const majorName = currencyCode === "USD" ? "US Dollars" : "Maldivian Rufiyaa";
  const minorPart = cents > 0 ? ` and ${String(cents).padStart(2, "0")}/100` : "";
  return `${majorName} ${words}${minorPart} Only`;
}

/**
 * Builds an executive, print-ready corporate PDF for all sales & purchase documents
 * (Tax Invoice, Sales Quotation, Delivery Note, Purchase Invoice, PO, GRN, Credit/Debit Note).
 * Supports both A5 (default) and A4 portrait with full multi-line wrapped item names.
 */
export async function buildInvoicePdf(
  invoice: StockEntry,
  products: Product[],
  activeCompanyId?: string,
  partners?: { customers?: Customer[]; suppliers?: Supplier[]; paperSize?: "a5" | "a4" }
) {
  const {
    isSale,
    isDeliveryNoteDoc,
  } = getInvoiceDocumentFlags(invoice);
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
  const theme = getExecutivePdfTheme(postedCompanyId, postedCompany?.rgb);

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
  const resolvedReference = formatDocumentReference(invoice.note).replace(/^ref(?:erence)?\s*[:#-]\s*/i, "").trim();

  const { jsPDF } = await import("jspdf");
  const isA4 = partners?.paperSize === "a4";
  const pdfFormat = isA4 ? "a4" : "a5";
  const doc = new jsPDF({ orientation: "p", unit: "mm", format: pdfFormat });
  const [companyLogo, paidStampDataUrl] = await Promise.all([
    loadCompanyLogoDataUrl(postedCompanyId),
    sealStatus.isPaid ? loadPaidStampDataUrl(postedCompanyId) : Promise.resolve(null),
  ]);

  const pageW = isA4 ? 210 : 148;
  const pageH = isA4 ? 297 : 210;
  const M = isA4 ? 10 : 5.5;
  const R = pageW - M;
  const W = pageW - M * 2;
  const footerReserve = isA4 ? 13 : 10.5;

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
    new Set(
      itemsList
        .map((it: any) => formatItemGodown(it?.godown || invoice.godown))
        .filter(Boolean)
    )
  );
  const godownSummaryValue = uniqueGodownLabels.join(", ");

  // ── 1. EXECUTIVE OBSIDIAN & BRAND-GOLD MASTHEAD ──────────────────────────────
  const mastheadH = isA4 ? 31 : 25.5;
  // Deep charcoal-obsidian header canvas
  doc.setFillColor(...theme.obsidian);
  doc.rect(0, 0, pageW, mastheadH, "F");

  // Subtle architectural right-side depth panel on masthead
  const rightAccentBandW = isA4 ? 68 : 49;
  doc.setFillColor(...theme.obsidianSoft);
  doc.rect(pageW - rightAccentBandW, 0, rightAccentBandW, mastheadH, "F");

  // Gleaming brand-gold top hairline & bottom signature bar
  doc.setFillColor(...theme.accent);
  doc.rect(0, 0, pageW, isA4 ? 1.4 : 1.1, "F");
  doc.rect(0, mastheadH - (isA4 ? 1.4 : 1.1), pageW, isA4 ? 1.4 : 1.1, "F");

  // Framed Company Logo Crest (left)
  const logoBoxW = isA4 ? 21 : 16.5;
  const logoBoxH = isA4 ? 19.5 : 15.5;
  const logoBoxY = (mastheadH - logoBoxH) / 2;
  let companyTextX = M;
  if (companyLogo) {
    try {
      const fmt = companyLogo.includes("image/png") ? "PNG" : "JPEG";
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...theme.accent);
      doc.setLineWidth(0.35);
      doc.roundedRect(M, logoBoxY, logoBoxW, logoBoxH, 1.8, 1.8, "FD");
      const innerW = logoBoxW - 2.4;
      const innerH = logoBoxH - 2.2;
      let drawW = innerW;
      let drawH = innerH;
      try {
        const props = doc.getImageProperties(companyLogo);
        if (props && props.width > 0 && props.height > 0) {
          const ratio = props.width / props.height;
          if (innerW / innerH > ratio) {
            drawH = innerH;
            drawW = innerH * ratio;
          } else {
            drawW = innerW;
            drawH = innerW / ratio;
          }
        }
      } catch {
        // Fallback to full inner crest bounds
      }
      const imgX = M + (logoBoxW - drawW) / 2;
      const imgY = logoBoxY + (logoBoxH - drawH) / 2;
      doc.addImage(companyLogo, fmt, imgX, imgY, drawW, drawH);
      companyTextX = M + logoBoxW + (isA4 ? 4.2 : 3.2);
    } catch {
      companyTextX = M;
    }
  }

  // Company Wordmark & Contact Details (clean left-aligned editorial typography)
  const companyBlockMaxW = pageW - rightAccentBandW - companyTextX - 4;
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(isA4 ? 14 : 11);
  doc.text(companyName.toUpperCase(), companyTextX, isA4 ? 10.6 : 8.8);

  // Fine gold accent rule right under company name
  doc.setFillColor(...theme.accent);
  doc.rect(companyTextX, isA4 ? 12.2 : 10.1, isA4 ? 22 : 16, 0.55, "F");

  doc.setFont("helvetica", "normal");
  doc.setTextColor(214, 222, 232);
  doc.setFontSize(isA4 ? 7.6 : 6.0);
  if (postedCompany?.address) {
    const addrLines = doc.splitTextToSize(postedCompany.address, companyBlockMaxW) as string[];
    doc.text(addrLines[0] || "", companyTextX, isA4 ? 16.5 : 13.7);
  }

  const contactLine1 = [
    postedCompany?.phone ? `Tel: ${postedCompany.phone}` : "",
    postedCompany?.gstNo ? `TIN: ${postedCompany.gstNo}` : "",
  ]
    .filter(Boolean)
    .join("   |   ");
  if (contactLine1) {
    doc.setFontSize(isA4 ? 7.2 : 5.7);
    doc.text(contactLine1, companyTextX, isA4 ? 20.6 : 17.0);
  }
  if (postedCompany?.email) {
    doc.setFontSize(isA4 ? 7.0 : 5.6);
    doc.setTextColor(186, 198, 214);
    doc.text(postedCompany.email, companyTextX, isA4 ? 24.4 : 20.1);
  }

  // Right Masthead Panel: Executive Gold Document Badge + Bill # & Date
  const badgeFontSize = isA4 ? 8.6 : 6.9;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(badgeFontSize);
  const badgePadX = isA4 ? 4.2 : 3.0;
  const badgeTextW = doc.getTextWidth(documentTitle);
  const badgeW = Math.min(rightAccentBandW - (isA4 ? 8 : 5), badgeTextW + badgePadX * 2);
  const badgeH = isA4 ? 6.8 : 5.5;
  const badgeX = R - badgeW;
  const badgeY = isA4 ? 4.8 : 3.8;

  doc.setFillColor(...theme.accent);
  doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 1.2, 1.2, "F");
  doc.setTextColor(255, 255, 255);
  doc.text(documentTitle, badgeX + badgeW / 2, badgeY + (isA4 ? 4.65 : 3.8), { align: "center" });

  // Bill # & Date cleanly stacked right-aligned under badge
  const billNoStr = invoice.invoiceNo || invoice.id.slice(0, 8);
  const dateStr = formatDDMMYYYY(invoice.date);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(isA4 ? 8.4 : 6.8);
  doc.setTextColor(255, 255, 255);
  doc.text(`Bill #: ${billNoStr}`, R, badgeY + badgeH + (isA4 ? 5.2 : 4.2), { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(isA4 ? 7.6 : 6.2);
  doc.setTextColor(214, 222, 232);
  doc.text(`Date: ${dateStr}`, R, badgeY + badgeH + (isA4 ? 9.4 : 7.6), { align: "right" });

  const extraMetaLine =
    !isSale && resolvedSupplierInvoiceNo
      ? `Supplier Inv #: ${resolvedSupplierInvoiceNo}`
      : expectedEtaStr
      ? `ETA: ${expectedEtaStr}`
      : isUsd
      ? `USD ($) · 1 USD = ${invRate} MVR`
      : "";
  if (extraMetaLine) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(isA4 ? 6.8 : 5.5);
    doc.setTextColor(...theme.accentBorder);
    doc.text(extraMetaLine, R, badgeY + badgeH + (isA4 ? 13.2 : 10.6), { align: "right" });
  }

  // ── 2. TWIN-PANEL EXECUTIVE CUSTOMER / DOCUMENT METADATA CARD ────────────────
  let y = mastheadH + (isA4 ? 4.5 : 3.4);
  const leftPanelW = W * 0.58;
  const rightPanelX = M + leftPanelW;
  const rightPanelW = W - leftPanelW;
  const cardPadX = isA4 ? 4.2 : 3.2;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(isA4 ? 9.8 : 8.2);
  const partnerDisplay = String(invoice.partner || "N/A").trim();
  const partnerNameLines = doc.splitTextToSize(partnerDisplay, leftPanelW - cardPadX * 2 - 2) as string[];
  const partnerLineStep = isA4 ? 4.2 : 3.5;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(isA4 ? 7.5 : 6.1);
  const addressLines = resolvedPartnerAddress
    ? (doc.splitTextToSize(`Address: ${resolvedPartnerAddress}`, leftPanelW - cardPadX * 2 - 2) as string[])
    : [];
  const addressStep = isA4 ? 3.5 : 2.9;

  const partnerContactLine = [
    resolvedPartnerPhone ? `Phone: ${resolvedPartnerPhone}` : "",
    resolvedPartnerGst ? `GSTIN: ${resolvedPartnerGst}` : "",
  ]
    .filter(Boolean)
    .join("   |   ");

  const leftContentH =
    (isA4 ? 6.8 : 5.5) +
    partnerNameLines.length * partnerLineStep +
    (addressLines.length > 0 ? addressLines.length * addressStep + 1.0 : 0) +
    (partnerContactLine ? (isA4 ? 4.0 : 3.3) : 0) +
    (isA4 ? 2.6 : 2.0);

  // Build clean right-side key-value metadata rows
  const metaRows: Array<{ label: string; value: string; accent?: boolean }> = [];
  if (sealStatus.showPaymentOption) {
    metaRows.push({ label: "Payment:", value: sealStatus.paymentOptionLabel, accent: true });
  }
  if (godownSummaryValue) {
    metaRows.push({
      label: uniqueGodownLabels.length > 1 ? "Godowns:" : "Godown:",
      value: godownSummaryValue,
    });
  }
  if (resolvedReference) {
    metaRows.push({ label: "Reference:", value: resolvedReference });
  }
  if (!isSale && resolvedSupplierInvoiceNo) {
    metaRows.push({ label: "Supplier Inv:", value: resolvedSupplierInvoiceNo });
  }
  metaRows.push({
    label: "Items:",
    value: `${itemsList.length} ${itemsList.length === 1 ? "Line" : "Lines"}  (${isUsd ? "USD" : "MVR"})`,
  });

  const metaRowStep = isA4 ? 4.4 : 3.55;
  const rightContentH = (isA4 ? 7.2 : 5.8) + metaRows.length * metaRowStep + (isA4 ? 2.2 : 1.6);
  const infoCardH = Math.max(leftContentH, rightContentH, isA4 ? 21 : 16.5);

  // Card surface + crisp frame + brand-gold left accent bar
  doc.setFillColor(...theme.surfaceSoft);
  doc.setDrawColor(...theme.rule);
  doc.setLineWidth(0.25);
  doc.roundedRect(M, y, W, infoCardH, 1.6, 1.6, "FD");

  // Brand-gold vertical signature strip on the left edge
  doc.setFillColor(...theme.accent);
  doc.rect(M, y + 0.5, isA4 ? 1.8 : 1.4, infoCardH - 1.0, "F");

  // Vertical hairline separating Left (Partner) and Right (Summary) panels
  doc.setDrawColor(...theme.rule);
  doc.setLineWidth(0.2);
  doc.line(rightPanelX, y + 2.5, rightPanelX, y + infoCardH - 2.5);

  // Render Left Panel: CUSTOMER DETAILS / SUPPLIER DETAILS
  let ly = y + (isA4 ? 4.8 : 3.9);
  doc.setTextColor(...theme.accent);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(isA4 ? 6.8 : 5.7);
  doc.text(isSale ? "CUSTOMER DETAILS" : "SUPPLIER DETAILS", M + cardPadX + 1.2, ly);

  ly += isA4 ? 4.6 : 3.8;
  doc.setTextColor(...theme.ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(isA4 ? 9.8 : 8.2);
  partnerNameLines.forEach((line, idx) => {
    doc.text(line, M + cardPadX + 1.2, ly + idx * partnerLineStep);
  });
  ly += partnerNameLines.length * partnerLineStep;

  if (addressLines.length > 0) {
    ly += 0.6;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(isA4 ? 7.5 : 6.1);
    doc.setTextColor(...theme.inkSecondary);
    addressLines.forEach((line, idx) => {
      doc.text(line, M + cardPadX + 1.2, ly + idx * addressStep);
    });
    ly += addressLines.length * addressStep;
  }

  if (partnerContactLine) {
    ly += isA4 ? 1.2 : 0.9;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(isA4 ? 7.2 : 5.9);
    doc.setTextColor(...theme.inkMuted);
    doc.text(partnerContactLine, M + cardPadX + 1.2, ly);
  }

  // Render Right Panel: DOCUMENT DETAILS
  let ry = y + (isA4 ? 4.8 : 3.9);
  doc.setTextColor(...theme.accent);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(isA4 ? 6.8 : 5.7);
  doc.text("DOCUMENT SUMMARY", rightPanelX + cardPadX, ry);

  ry += isA4 ? 4.6 : 3.7;
  const metaValMaxW = rightPanelW - cardPadX * 2 - (isA4 ? 19 : 14);
  metaRows.forEach((row) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(isA4 ? 7.3 : 6.0);
    doc.setTextColor(...theme.inkMuted);
    doc.text(row.label, rightPanelX + cardPadX, ry);

    doc.setFont("helvetica", "bold");
    doc.setTextColor(...(row.accent ? theme.accent : theme.ink));
    const valLines = doc.splitTextToSize(row.value, Math.max(18, metaValMaxW)) as string[];
    doc.text(valLines[0] || row.value, R - cardPadX, ry, { align: "right" });
    ry += metaRowStep;
  });

  y += infoCardH + (isA4 ? 4.5 : 3.4);

  // ── 3. EXECUTIVE FRAMED LINE-ITEMS TABLE (100% FULL WRAPPED ITEM NAMES) ──────
  const drawTableHeader = (headerY: number) => {
    const headerH = isA4 ? 8.2 : 6.9;
    doc.setFillColor(...theme.obsidian);
    doc.rect(M, headerY, W, headerH, "F");
    // Gold signature underline along bottom of table header
    doc.setFillColor(...theme.accent);
    doc.rect(M, headerY + headerH - 0.65, W, 0.65, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(isA4 ? 7.1 : 5.6);
    doc.setFont("helvetica", "bold");
    const textY = headerY + (isA4 ? 5.2 : 4.4);

    if (isDeliveryNoteDoc) {
      if (isA4) {
        doc.text("SR.NO", 15, textY, { align: "center" });
        doc.text("PRODUCT", 22, textY);
        doc.text("GODOWN", 121, textY, { align: "center" });
        doc.text("PACKING TYPE", 144.5, textY, { align: "center" });
        doc.text("QTY", 166.5, textY, { align: "center" });
        doc.text("EXPIRY", 188, textY, { align: "center" });
      } else {
        doc.text("SR.NO", 9.0, textY, { align: "center" });
        doc.text("PRODUCT", 13.5, textY);
        doc.text("GODOWN", 81.5, textY, { align: "center" });
        doc.text("PACKING TYPE", 100, textY, { align: "center" });
        doc.text("QTY", 116.5, textY, { align: "center" });
        doc.text("EXPIRY", 133.5, textY, { align: "center" });
      }
    } else {
      if (isA4) {
        doc.text("SR.NO", 14.5, textY, { align: "center" });
        doc.text("PRODUCT", 20.5, textY);
        doc.text("GODOWN", 95.5, textY, { align: "center" });
        doc.text("PACKING", 113.5, textY, { align: "center" });
        doc.text("QTY", 129.5, textY, { align: "center" });
        doc.text("RATE", 148.5, textY, { align: "right" });
        doc.text("GST AMT", 164, textY, { align: "right" });
        doc.text("EXPIRY", 176.5, textY, { align: "center" });
        doc.text("TOTAL", R - 1.8, textY, { align: "right" });
      } else {
        doc.text("SR.NO", 9.4, textY, { align: "center" });
        doc.text("PRODUCT", 14.0, textY);
        doc.text("GODOWN", 62.5, textY, { align: "center" });
        doc.text("PACKING", 75.5, textY, { align: "center" });
        doc.text("QTY", 87.5, textY, { align: "center" });
        doc.text("RATE", 103.5, textY, { align: "right" });
        doc.text("GST", 114.5, textY, { align: "right" });
        doc.text("EXPIRY", 122.6, textY, { align: "center" });
        doc.text("TOTAL", R - 1.2, textY, { align: "right" });
      }
    }
    return headerY + headerH;
  };

  let tableSegmentTopY = y;
  const closeTableSegmentBorder = (bottomY: number) => {
    if (bottomY <= tableSegmentTopY) return;
    doc.setDrawColor(...theme.rule);
    doc.setLineWidth(0.25);
    doc.rect(M, tableSegmentTopY, W, bottomY - tableSegmentTopY, "S");
  };

  const ensurePageSpace = (neededMm: number, repeatTableHeader = false) => {
    if (y + neededMm <= pageH - footerReserve) return;
    if (repeatTableHeader) {
      closeTableSegmentBorder(y);
    }
    doc.addPage(pdfFormat, "p");
    // Slim obsidian-gold continuation bar at top of continuation pages
    doc.setFillColor(...theme.obsidian);
    doc.rect(0, 0, pageW, isA4 ? 5.5 : 4.5, "F");
    doc.setFillColor(...theme.accent);
    doc.rect(0, isA4 ? 5.5 : 4.5, pageW, 0.7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(isA4 ? 6.8 : 5.6);
    doc.setTextColor(255, 255, 255);
    doc.text(`${companyName.toUpperCase()}  ·  ${documentTitle}  #${billNoStr}`, M, isA4 ? 3.8 : 3.1);
    doc.text("CONTINUED", R, isA4 ? 3.8 : 3.1, { align: "right" });

    y = isA4 ? 10 : 8.2;
    if (repeatTableHeader) {
      tableSegmentTopY = y;
      y = drawTableHeader(y);
    }
  };

  tableSegmentTopY = y;
  y = drawTableHeader(y);

  const baseRowH = isA4 ? 6.8 : 5.7;
  const rowFontSize = isA4 ? 7.8 : 6.15;
  const firstLineBaseline = isA4 ? 4.6 : 3.85;
  const lineStep = isA4 ? 3.55 : 2.85;

  const productColMaxW = isDeliveryNoteDoc ? (isA4 ? 88 : 59) : isA4 ? 68 : 43;
  const godownColMaxW = isDeliveryNoteDoc ? (isA4 ? 20 : 15) : isA4 ? 13 : 9;
  const packingColMaxW = isDeliveryNoteDoc ? (isA4 ? 25 : 20) : isA4 ? 22 : 16.5;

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

    // Measure wrapped product name in BOLD (since we render product names bold for executive legibility)
    doc.setFont("helvetica", "bold");
    doc.setFontSize(rowFontSize);
    const pLines = doc.splitTextToSize(pName, productColMaxW) as string[];

    doc.setFont("helvetica", "normal");
    doc.setFontSize(rowFontSize);
    const gLines = doc.splitTextToSize(gdnStr, godownColMaxW) as string[];
    const packLines = doc.splitTextToSize(packStr, packingColMaxW) as string[];
    const maxLines = Math.max(1, pLines.length, gLines.length, packLines.length);
    const actualRowH = Math.max(
      baseRowH,
      firstLineBaseline + (maxLines - 1) * lineStep + (isA4 ? 2.2 : 1.85)
    );

    ensurePageSpace(actualRowH + 0.5, true);

    // Subtle zebra fill
    if (idx % 2 === 1) {
      doc.setFillColor(...theme.surfaceSoft);
      doc.rect(M, y, W, actualRowH, "F");
    }

    // Crisp hairline divider beneath each row
    doc.setDrawColor(232, 237, 243);
    doc.setLineWidth(0.15);
    doc.line(M, y + actualRowH, R, y + actualRowH);

    const srStr = String(idx + 1);
    const drawLines = (lines: string[], x: number, align?: "left" | "center" | "right") => {
      lines.forEach((line, lIdx) => {
        const ly = y + firstLineBaseline + lIdx * lineStep;
        if (align) doc.text(line, x, ly, { align });
        else doc.text(line, x, ly);
      });
    };

    const drawGodownBadge = (cx: number, cy: number) => {
      if (gLines.length === 1 && gdnStr !== "-") {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(isA4 ? 6.6 : 5.3);
        const pillW = Math.min(godownColMaxW + 1, doc.getTextWidth(gdnStr) + (isA4 ? 3.2 : 2.2));
        const pillH = isA4 ? 3.8 : 3.2;
        doc.setFillColor(...theme.accentTint);
        doc.setDrawColor(...theme.accentBorder);
        doc.setLineWidth(0.16);
        doc.roundedRect(cx - pillW / 2, cy - (isA4 ? 2.8 : 2.3), pillW, pillH, 0.8, 0.8, "FD");
        doc.setTextColor(...theme.ink);
        doc.text(gdnStr, cx, cy - 0.1, { align: "center" });
        doc.setFontSize(rowFontSize);
      } else {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(rowFontSize);
        doc.setTextColor(...theme.inkSecondary);
        drawLines(gLines, cx, "center");
      }
    };

    if (isDeliveryNoteDoc) {
      if (isA4) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(rowFontSize);
        doc.setTextColor(...theme.inkMuted);
        doc.text(srStr, 15, y + firstLineBaseline, { align: "center" });

        doc.setTextColor(...theme.ink);
        drawLines(pLines, 22);

        drawGodownBadge(121, y + firstLineBaseline);

        doc.setFont("helvetica", "normal");
        doc.setTextColor(...theme.inkSecondary);
        drawLines(packLines, 144.5, "center");

        doc.setFont("helvetica", "bold");
        doc.setTextColor(...theme.ink);
        doc.text(qtyStr, 166.5, y + firstLineBaseline, { align: "center" });

        doc.setFont("helvetica", "normal");
        doc.setTextColor(...theme.inkMuted);
        doc.text(expStr, 188, y + firstLineBaseline, { align: "center" });
      } else {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(rowFontSize);
        doc.setTextColor(...theme.inkMuted);
        doc.text(srStr, 9.0, y + firstLineBaseline, { align: "center" });

        doc.setTextColor(...theme.ink);
        drawLines(pLines, 13.5);

        drawGodownBadge(81.5, y + firstLineBaseline);

        doc.setFont("helvetica", "normal");
        doc.setTextColor(...theme.inkSecondary);
        drawLines(packLines, 100, "center");

        doc.setFont("helvetica", "bold");
        doc.setTextColor(...theme.ink);
        doc.text(qtyStr, 116.5, y + firstLineBaseline, { align: "center" });

        doc.setFont("helvetica", "normal");
        doc.setTextColor(...theme.inkMuted);
        doc.text(expStr, 133.5, y + firstLineBaseline, { align: "center" });
      }
    } else {
      if (isA4) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(rowFontSize);
        doc.setTextColor(...theme.inkMuted);
        doc.text(srStr, 14.5, y + firstLineBaseline, { align: "center" });

        doc.setTextColor(...theme.ink);
        drawLines(pLines, 20.5);

        drawGodownBadge(95.5, y + firstLineBaseline);

        doc.setFont("helvetica", "normal");
        doc.setTextColor(...theme.inkSecondary);
        drawLines(packLines, 113.5, "center");

        doc.setFont("helvetica", "bold");
        doc.setTextColor(...theme.ink);
        doc.text(qtyStr, 129.5, y + firstLineBaseline, { align: "center" });

        doc.setFont("helvetica", "normal");
        doc.setTextColor(...theme.inkSecondary);
        doc.text(rateStr, 148.5, y + firstLineBaseline, { align: "right" });
        doc.text(gstStr, 164, y + firstLineBaseline, { align: "right" });

        doc.setTextColor(...theme.inkMuted);
        doc.text(expStr, 176.5, y + firstLineBaseline, { align: "center" });

        doc.setFont("helvetica", "bold");
        doc.setTextColor(...theme.ink);
        doc.text(totStr, R - 1.8, y + firstLineBaseline, { align: "right" });
      } else {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(rowFontSize);
        doc.setTextColor(...theme.inkMuted);
        doc.text(srStr, 9.4, y + firstLineBaseline, { align: "center" });

        doc.setTextColor(...theme.ink);
        drawLines(pLines, 14.0);

        drawGodownBadge(62.5, y + firstLineBaseline);

        doc.setFont("helvetica", "normal");
        doc.setTextColor(...theme.inkSecondary);
        drawLines(packLines, 75.5, "center");

        doc.setFont("helvetica", "bold");
        doc.setTextColor(...theme.ink);
        doc.text(qtyStr, 87.5, y + firstLineBaseline, { align: "center" });

        doc.setFont("helvetica", "normal");
        doc.setTextColor(...theme.inkSecondary);
        doc.text(rateStr, 103.5, y + firstLineBaseline, { align: "right" });
        doc.text(gstStr, 114.5, y + firstLineBaseline, { align: "right" });

        doc.setTextColor(...theme.inkMuted);
        doc.text(expStr, 122.6, y + firstLineBaseline, { align: "center" });

        doc.setFont("helvetica", "bold");
        doc.setTextColor(...theme.ink);
        doc.text(totStr, R - 1.2, y + firstLineBaseline, { align: "right" });
      }
    }

    y += actualRowH;
  });

  // Close outer architectural frame around the line-items table
  closeTableSegmentBorder(y);

  // ── 4. EXECUTIVE SUMMARY SECTION (BANK + PAYMENT LEFT | TOTALS CARD RIGHT) ───
  if (!isDeliveryNoteDoc) {
    const leftBlockW = isA4 ? 104 : 71;
    const rightBlockW = W - leftBlockW - (isA4 ? 6 : 4);
    const rightBlockX = R - rightBlockW;

    const paymentCardH = sealStatus.showPaymentOption
      ? isMultiPayment
        ? (isA4 ? 7.5 : 6.2) + normalizedPayments.length * (isA4 ? 4.2 : 3.5)
        : isA4
        ? 8.0
        : 6.6
      : 0;
    const bankCardH = isSale && postedCompany?.bankDetails ? (isA4 ? 14.5 : 12.2) : 0;
    const leftStackH = bankCardH + (bankCardH > 0 && paymentCardH > 0 ? 2.8 : 0) + paymentCardH;
    const totalsCardH = (isA4 ? 23.5 : 19.8) + (isUsd ? (isA4 ? 5.2 : 4.4) : 0);
    const wordsText = `Amount in Words: ${amountToWords(effectiveGrandTotal, isUsd ? "USD" : "MVR")}`;
    doc.setFont("helvetica", "italic");
    doc.setFontSize(isA4 ? 7.2 : 5.9);
    const wordsLines = doc.splitTextToSize(wordsText, W - 6) as string[];
    const wordsBarH = (isA4 ? 5.0 : 4.2) + Math.max(0, wordsLines.length - 1) * (isA4 ? 3.2 : 2.6);

    const summaryTotalNeeded = Math.max(leftStackH, totalsCardH) + wordsBarH + (isA4 ? 9 : 7);
    ensurePageSpace(summaryTotalNeeded);

    y += isA4 ? 5.2 : 4.0;
    const sectionTopY = y;

    // LEFT COLUMN: Warm-Tinted Bank Details Card + Payment Option Card
    let leftY = sectionTopY;
    if (isSale && postedCompany?.bankDetails) {
      doc.setFillColor(...theme.accentTint);
      doc.setDrawColor(...theme.accentBorder);
      doc.setLineWidth(0.25);
      doc.roundedRect(M, leftY, leftBlockW, bankCardH, 1.4, 1.4, "FD");
      doc.setFillColor(...theme.accent);
      doc.rect(M, leftY + 0.5, 1.4, bankCardH - 1.0, "F");

      doc.setTextColor(...theme.accent);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(isA4 ? 6.8 : 5.7);
      doc.text("BANK DETAILS", M + 3.8, leftY + (isA4 ? 4.6 : 3.9));

      doc.setTextColor(...theme.ink);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(isA4 ? 8.3 : 7.0);
      doc.text(postedCompany.bankDetails, M + 3.8, leftY + (isA4 ? 10.6 : 8.9));

      leftY += bankCardH + 2.8;
    }

    if (sealStatus.showPaymentOption) {
      doc.setFillColor(...theme.surfaceSoft);
      doc.setDrawColor(...theme.rule);
      doc.setLineWidth(0.22);
      doc.roundedRect(M, leftY, leftBlockW, paymentCardH, 1.4, 1.4, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(isA4 ? 7.3 : 6.1);
      doc.setTextColor(...theme.ink);
      doc.text(
        isMultiPayment
          ? `PAYMENT OPTION: ${sealStatus.paymentOptionLabel}`
          : `PAYMENT: ${sealStatus.paymentOptionLabel}`,
        M + 3.4,
        leftY + (isA4 ? 5.2 : 4.3)
      );

      if (isMultiPayment) {
        let py = leftY + (isA4 ? 9.4 : 7.8);
        doc.setFontSize(isA4 ? 7.0 : 5.9);
        normalizedPayments.forEach((p) => {
          doc.setFont("helvetica", "normal");
          doc.setTextColor(...theme.inkMuted);
          doc.text(`${formatPaymentMethodUpper(p.method)}:`, M + 5.0, py);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(...theme.ink);
          doc.text(`${invSymbol}${fmtAmount(p.amount)}`, M + leftBlockW - 3.4, py, { align: "right" });
          py += isA4 ? 4.2 : 3.5;
        });
      }
      leftY += paymentCardH;
    }

    // RIGHT COLUMN: Luxury Framed Totals Summary Card
    const cardTopH = isA4 ? 14.2 : 11.8;
    const grandBandH = isA4 ? 9.3 : 8.0;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...theme.rule);
    doc.setLineWidth(0.28);
    doc.rect(rightBlockX, sectionTopY, rightBlockW, cardTopH + grandBandH, "FD");

    // Subtotal row
    doc.setFont("helvetica", "normal");
    doc.setFontSize(isA4 ? 8.2 : 6.9);
    doc.setTextColor(...theme.inkMuted);
    doc.text("Total Rate:", rightBlockX + 3.5, sectionTopY + (isA4 ? 5.4 : 4.5));
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...theme.ink);
    doc.text(`${invSymbol}${fmtAmount(effectiveSubTotal)}`, R - 3.2, sectionTopY + (isA4 ? 5.4 : 4.5), {
      align: "right",
    });

    // Subtle divider between Subtotal and GST
    doc.setDrawColor(236, 240, 245);
    doc.setLineWidth(0.15);
    doc.line(rightBlockX + 2.5, sectionTopY + (isA4 ? 7.4 : 6.1), R - 2.5, sectionTopY + (isA4 ? 7.4 : 6.1));

    // GST row
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...theme.inkMuted);
    doc.text("Total GST Tax:", rightBlockX + 3.5, sectionTopY + (isA4 ? 11.4 : 9.5));
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...theme.ink);
    doc.text(`${invSymbol}${fmtAmount(effectiveGst)}`, R - 3.2, sectionTopY + (isA4 ? 11.4 : 9.5), {
      align: "right",
    });

    // Obsidian + Gold Hero GRAND TOTAL Band
    const grandBandY = sectionTopY + cardTopH;
    doc.setFillColor(...theme.obsidian);
    doc.rect(rightBlockX, grandBandY, rightBlockW, grandBandH, "F");
    doc.setFillColor(...theme.accent);
    doc.rect(rightBlockX, grandBandY, rightBlockW, 0.75, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(isA4 ? 8.8 : 7.4);
    doc.setTextColor(...theme.accentBorder);
    doc.text("GRAND TOTAL:", rightBlockX + 3.5, grandBandY + (isA4 ? 6.1 : 5.2));
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(isA4 ? 9.6 : 8.0);
    doc.text(`${invSymbol}${fmtAmount(effectiveGrandTotal)}`, R - 3.2, grandBandY + (isA4 ? 6.1 : 5.2), {
      align: "right",
    });

    let rightY = grandBandY + grandBandH;
    if (isUsd) {
      rightY += isA4 ? 4.4 : 3.8;
      doc.setFontSize(isA4 ? 6.8 : 5.8);
      doc.setFont("helvetica", "italic");
      doc.setTextColor(...theme.inkMuted);
      doc.text(
        `(Exchange Rate: 1 USD = ${invRate} MVR  ≈ MVR ${fmtAmount(effectiveGrandTotal * invRate)})`,
        R - 1.5,
        rightY,
        { align: "right" }
      );
    }

    y = Math.max(leftY, rightY) + (isA4 ? 3.5 : 2.8);

    // Amount in Words Executive Ribbon
    doc.setFillColor(...theme.surfaceSoft);
    doc.setDrawColor(...theme.rule);
    doc.setLineWidth(0.18);
    doc.roundedRect(M, y, W, wordsBarH, 1.0, 1.0, "FD");
    doc.setFont("helvetica", "italic");
    doc.setFontSize(isA4 ? 7.2 : 5.9);
    doc.setTextColor(...theme.inkSecondary);
    wordsLines.forEach((wl, idx) => {
      doc.text(wl, M + 3, y + (isA4 ? 3.5 : 2.9) + idx * (isA4 ? 3.2 : 2.6));
    });
    y += wordsBarH;
  } else if (sealStatus.showPaymentOption) {
    ensurePageSpace(12);
    y += 4;
    doc.setFillColor(...theme.surfaceSoft);
    doc.setDrawColor(...theme.rule);
    doc.setLineWidth(0.2);
    doc.roundedRect(M, y, W, 7, 1.2, 1.2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(isA4 ? 7.4 : 6.2);
    doc.setTextColor(...theme.ink);
    doc.text(`PAYMENT: ${sealStatus.paymentOptionLabel}`, M + 3.5, y + 4.5);
    y += 7;
  }

  // ── 5. OFFICIAL SEALS (PAID & DELIVERED) ────────────────────────────────────
  if (sealStatus.isPaid || sealStatus.isDelivered) {
    ensurePageSpace(23);
    y += isA4 ? 5 : 4;
    let sealRightX = R - 1;

    if (sealStatus.isDelivered) {
      const boxW = isA4 ? 38 : 33;
      const boxH = isA4 ? 15.5 : 14;
      const boxX = sealRightX - boxW;
      const boxY = y + 1.2;
      doc.setDrawColor(30, 64, 175);
      doc.setLineWidth(0.75);
      doc.roundedRect(boxX, boxY, boxW, boxH, 1.6, 1.6, "S");
      doc.setLineWidth(0.3);
      doc.roundedRect(boxX + 1.1, boxY + 1.1, boxW - 2.2, boxH - 2.2, 1.0, 1.0, "S");
      doc.line(boxX + 3, boxY + boxH * 0.67, boxX + boxW - 3, boxY + boxH * 0.67);
      doc.setTextColor(30, 64, 175);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(isA4 ? 10 : 9);
      doc.text("DELIVERED", boxX + boxW / 2, boxY + boxH * 0.5, { align: "center" });
      doc.setFontSize(isA4 ? 5.0 : 4.5);
      const subLbl = companyName.toUpperCase();
      doc.text(subLbl.length > 26 ? `${subLbl.slice(0, 25)}...` : subLbl, boxX + boxW / 2, boxY + boxH * 0.86, {
        align: "center",
      });
      sealRightX = boxX - 5;
    }

    if (sealStatus.isPaid) {
      const stampSize = isA4 ? 19.5 : 17.5;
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
    doc.setDrawColor(...theme.rule);
    y += isA4 ? 20 : 18;
  }

  // ── 6. EXECUTIVE AUTHORIZED SIGNATURE & ACCEPTANCE LINE (WHEN SPACE PERMITS) ─
  const sigBlockH = isA4 ? 14 : 11;
  if (y + sigBlockH <= pageH - footerReserve) {
    const sigY = Math.max(y + (isA4 ? 9 : 7), pageH - footerReserve - 4);
    const sigW = isA4 ? 54 : 40;
    doc.setDrawColor(...theme.rule);
    doc.setLineWidth(0.25);
    doc.line(M, sigY, M + sigW, sigY);
    doc.line(R - sigW, sigY, R, sigY);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(isA4 ? 6.8 : 5.6);
    doc.setTextColor(...theme.inkMuted);
    doc.text("AUTHORIZED SIGNATORY", M + sigW / 2, sigY + (isA4 ? 3.4 : 2.8), { align: "center" });
    doc.text(isSale ? "CUSTOMER SIGNATURE" : "SUPPLIER SIGNATURE", R - sigW / 2, sigY + (isA4 ? 3.4 : 2.8), {
      align: "center",
    });
  }

  // ── 7. REFINED CORPORATE PAGE FOOTER ON EVERY PAGE ───────────────────────────
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const footY = pageH - (isA4 ? 6.5 : 5.2);
    doc.setDrawColor(...theme.accent);
    doc.setLineWidth(0.35);
    doc.line(M, footY - (isA4 ? 2.6 : 2.1), R, footY - (isA4 ? 2.6 : 2.1));

    doc.setFont("helvetica", "normal");
    doc.setFontSize(isA4 ? 6.8 : 5.6);
    doc.setTextColor(...theme.inkMuted);
    const footLeft = [companyName, postedCompany?.phone || postedCompany?.email || ""].filter(Boolean).join("  ·  ");
    doc.text(footLeft, M, footY);

    doc.setFont("helvetica", "italic");
    doc.text("Thank you for your business!", pageW / 2, footY, { align: "center" });

    doc.setFont("helvetica", "bold");
    doc.text(`Page ${p} of ${totalPages}`, R, footY, { align: "right" });
  }

  return doc;
}
