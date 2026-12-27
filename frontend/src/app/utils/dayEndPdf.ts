import {
  FIXED_CASH_IN_DRAWER,
  calculateDayEndSheet,
  formatDayEndAmount,
  formatDayEndDateDash,
  type DayEndCreditCustomerSummary,
  type DayEndInputValues,
} from "./dayEndUtils";
import { PRECONFIGURED_COMPANIES } from "./appUtils";
import { loadCompanyLogoDataUrl } from "./companyLogos";

export async function buildDayEndPdf(
  input: DayEndInputValues,
  activeCompanyId?: string,
  creditCustomerSummary?: DayEndCreditCustomerSummary
) {
  const computed = calculateDayEndSheet(input);
  const company =
    activeCompanyId === "all"
      ? { name: "RJ Group of Companies (All Companies)" }
      : PRECONFIGURED_COMPANIES.find((c) => c && c.id === activeCompanyId) || PRECONFIGURED_COMPANIES[0];

  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });
  const companyLogo = await loadCompanyLogoDataUrl(activeCompanyId);

  // RJ Group Forest Green & Botanical Neutral palette (matches app theme.css)
  const PRIMARY: [number, number, number] = [31, 84, 61];      // #1F543D
  const PRIMARY_TINT: [number, number, number] = [233, 241, 237];
  const SECONDARY: [number, number, number] = [236, 239, 234]; // #ECEFEA
  const SOFT_BG: [number, number, number] = [245, 246, 244];   // #F5F6F4
  const BORDER: [number, number, number] = [198, 207, 201];    // #C6CFC9
  const TEXT_DARK: [number, number, number] = [20, 29, 24];    // #141D18
  const TEXT_MUTED: [number, number, number] = [82, 96, 88];   // #526058
  const DANGER: [number, number, number] = [180, 35, 24];      // #B42318
  const DANGER_TINT: [number, number, number] = [253, 236, 234];
  const WHITE: [number, number, number] = [255, 255, 255];

  const left = 20;
  const totalW = 170;
  const descW = 122;
  const amtW = totalW - descW; // 48mm
  const colDateLabelW = 24;
  const colSheetNoW = descW - colDateLabelW;

  // Sub-columns inside DESCRIPTION for DENOMINATION rows
  const denomNoteW = 54;
  const denomQtyW = 28;
  const denomValW = descW - denomNoteW - denomQtyW; // 40mm

  const rowH = 7.3;
  const pageBottomLimit = 282;
  let y = 14;

  const ensureSpace = (neededH: number) => {
    if (y + neededH > pageBottomLimit) {
      doc.addPage();
      y = 14;
      doc.setDrawColor(BORDER[0], BORDER[1], BORDER[2]);
      doc.setLineWidth(0.28);
    }
  };

  // Forest-green branded top banner
  doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
  doc.rect(left, y, totalW, 15, "F");
  let titleOffsetX = 4;
  if (companyLogo) {
    try {
      const fmt = companyLogo.includes("image/png") ? "PNG" : "JPEG";
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(left + 3, y + 1.8, 15.2, 11.4, 1.2, 1.2, "F");
      doc.addImage(companyLogo, fmt, left + 3.8, y + 2.4, 13.6, 10.2);
      titleOffsetX = 21;
    } catch {}
  }
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text((company?.name || "RJ GROUP OF COMPANIES").toUpperCase(), left + titleOffsetX, y + 6.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text("DAY END CASH & SALES RECONCILIATION REPORT (MVR)", left + titleOffsetX, y + 11.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(`SHEET #: ${input.sheetNo || "-"}`, left + totalW - 4, y + 6.5, { align: "right" });
  doc.text(`DATE: ${formatDayEndDateDash(input.date)}`, left + totalW - 4, y + 11.5, { align: "right" });
  y += 17;

  doc.setDrawColor(BORDER[0], BORDER[1], BORDER[2]);
  doc.setLineWidth(0.28);

  const drawCell = (
    x: number,
    cy: number,
    w: number,
    h: number,
    text: string,
    opts?: {
      align?: "left" | "center" | "right";
      bold?: boolean;
      fill?: [number, number, number];
      textColor?: [number, number, number];
      fontSize?: number;
    }
  ) => {
    if (opts?.fill) {
      doc.setFillColor(opts.fill[0], opts.fill[1], opts.fill[2]);
      doc.rect(x, cy, w, h, "FD");
    } else {
      doc.rect(x, cy, w, h, "S");
    }
    if (text !== "") {
      doc.setFont("helvetica", opts?.bold ? "bold" : "normal");
      doc.setFontSize(opts?.fontSize ?? 8.5);
      const tc = opts?.textColor ?? TEXT_DARK;
      doc.setTextColor(tc[0], tc[1], tc[2]);
      const align = opts?.align ?? "left";
      const textY = cy + h * 0.67;
      if (align === "center") {
        doc.text(text, x + w / 2, textY, { align: "center" });
      } else if (align === "right") {
        doc.text(text, x + w - 2.5, textY, { align: "right" });
      } else {
        doc.text(text, x + 2.5, textY, { align: "left" });
      }
    }
  };

  // Reference Header Row: [Sheet No] | [DATE] | [DD-MM-YYYY]
  drawCell(left, y, colSheetNoW, rowH, String(input.sheetNo || ""), { align: "center", bold: true, fill: SOFT_BG });
  drawCell(left + colSheetNoW, y, colDateLabelW, rowH, "DATE", { align: "right", bold: true, fill: SOFT_BG, textColor: TEXT_MUTED });
  drawCell(left + descW, y, amtW, rowH, formatDayEndDateDash(input.date), { align: "center", bold: true, fill: SOFT_BG });
  y += rowH;

  // Column Header: DESCRIPTION | AMOUNT (MVR)
  drawCell(left, y, descW, rowH, "DESCRIPTION", { align: "left", bold: true, fill: SECONDARY, textColor: TEXT_MUTED, fontSize: 8 });
  drawCell(left + descW, y, amtW, rowH, "AMOUNT (MVR)", { align: "right", bold: true, fill: SECONDARY, textColor: TEXT_MUTED, fontSize: 8 });
  y += rowH;

  const summaryRows: {
    label: string;
    value: number;
    fill?: [number, number, number];
    bold?: boolean;
    textColor?: [number, number, number];
  }[] = [
    { label: "TOTAL SALES", value: input.totalSales },
    { label: "CREDIT SALES", value: input.creditSales },
    { label: "TRANSFER", value: input.transfer },
    { label: "CARD", value: input.card },
    { label: "CASH SALES", value: computed.cashSales, fill: SOFT_BG, bold: true },
    { label: "CREDIT COLLECTION CASH", value: input.creditCollectionCash },
    { label: "CREDIT COLLECTION CHEQUE OR CARD", value: input.creditCollectionChequeOrCard },
    { label: "CREDIT COLLECTION TRANSFER", value: input.creditCollectionTransfer },
    { label: "TOTAL CASH", value: computed.totalCash, fill: PRIMARY_TINT, bold: true, textColor: PRIMARY },
  ];

  for (const row of summaryRows) {
    ensureSpace(rowH);
    drawCell(left, y, descW, rowH, row.label, { align: "left", bold: row.bold, fill: row.fill, textColor: row.textColor });
    drawCell(left + descW, y, amtW, rowH, formatDayEndAmount(row.value), {
      align: "right",
      bold: row.bold,
      fill: row.fill,
      textColor: row.textColor,
    });
    y += rowH;
  }

  // TOTAL CREDIT CUSTOMER LIST (AFTER CREDIT COLLECTION)
  if (creditCustomerSummary) {
    const custNameW = 68;
    const custCreditW = 27;
    const custCollectedW = descW - custNameW - custCreditW; // 27mm
    const custRows = creditCustomerSummary.customers || [];

    ensureSpace(rowH * 2);
    drawCell(
      left,
      y,
      descW,
      rowH,
      "TOTAL CREDIT CUSTOMER LIST (AFTER CREDIT COLLECTION)",
      { align: "left", bold: true, fill: SECONDARY, textColor: TEXT_DARK, fontSize: 8 }
    );
    drawCell(
      left + descW,
      y,
      amtW,
      rowH,
      `${custRows.length} ${custRows.length === 1 ? "CUSTOMER" : "CUSTOMERS"}`,
      { align: "right", bold: true, fill: SECONDARY, textColor: PRIMARY, fontSize: 7.5 }
    );
    y += rowH;

    drawCell(left, y, custNameW, rowH, "CUSTOMER NAME", { align: "left", bold: true, fill: SOFT_BG, textColor: TEXT_MUTED, fontSize: 7.5 });
    drawCell(left + custNameW, y, custCreditW, rowH, "CREDIT SALES", { align: "right", bold: true, fill: SOFT_BG, textColor: TEXT_MUTED, fontSize: 7.5 });
    drawCell(left + custNameW + custCreditW, y, custCollectedW, rowH, "COLLECTED", { align: "right", bold: true, fill: SOFT_BG, textColor: TEXT_MUTED, fontSize: 7.5 });
    drawCell(left + descW, y, amtW, rowH, "NET CREDIT (MVR)", { align: "right", bold: true, fill: SOFT_BG, textColor: TEXT_MUTED, fontSize: 7.5 });
    y += rowH;

    if (custRows.length === 0) {
      ensureSpace(rowH);
      drawCell(
        left,
        y,
        totalW,
        rowH,
        `No pending credit customers after credit collection as of ${formatDayEndDateDash(input.date)}.`,
        { align: "center", textColor: TEXT_MUTED, fontSize: 8 }
      );
      y += rowH;
    } else {
      custRows.forEach((c, idx) => {
        ensureSpace(rowH);
        const rawLabel = `${idx + 1}. ${c.customerName}`;
        const label = rawLabel.length > 36 ? `${rawLabel.slice(0, 35)}…` : rawLabel;
        drawCell(left, y, custNameW, rowH, label, { align: "left", fontSize: 8 });
        drawCell(left + custNameW, y, custCreditW, rowH, formatDayEndAmount(c.creditSales), { align: "right", fontSize: 8 });
        drawCell(left + custNameW + custCreditW, y, custCollectedW, rowH, formatDayEndAmount(c.creditCollected), {
          align: "right",
          textColor: PRIMARY,
          fontSize: 8,
        });
        drawCell(left + descW, y, amtW, rowH, formatDayEndAmount(c.balance), { align: "right", bold: true, fontSize: 8 });
        y += rowH;
      });

      ensureSpace(rowH);
      drawCell(left, y, custNameW, rowH, `TOTAL CREDIT CUSTOMERS (${custRows.length})`, {
        align: "left",
        bold: true,
        fill: PRIMARY_TINT,
        textColor: PRIMARY,
        fontSize: 8,
      });
      drawCell(left + custNameW, y, custCreditW, rowH, formatDayEndAmount(creditCustomerSummary.totalCreditSales), {
        align: "right",
        bold: true,
        fill: PRIMARY_TINT,
        textColor: TEXT_DARK,
        fontSize: 8,
      });
      drawCell(left + custNameW + custCreditW, y, custCollectedW, rowH, formatDayEndAmount(creditCustomerSummary.totalCreditCollected), {
        align: "right",
        bold: true,
        fill: PRIMARY_TINT,
        textColor: PRIMARY,
        fontSize: 8,
      });
      drawCell(left + descW, y, amtW, rowH, `MVR ${formatDayEndAmount(creditCustomerSummary.totalBalance)}`, {
        align: "right",
        bold: true,
        fill: PRIMARY_TINT,
        textColor: PRIMARY,
        fontSize: 8.5,
      });
      y += rowH;
    }
  }

  // DENOMINATION Header
  ensureSpace(rowH * 2);
  drawCell(left, y, denomNoteW, rowH, "DENOMINATION", { align: "right", bold: true, fill: SECONDARY, textColor: TEXT_MUTED, fontSize: 8 });
  drawCell(left + denomNoteW, y, denomQtyW, rowH, "COUNT", { align: "right", bold: true, fill: SECONDARY, textColor: TEXT_MUTED, fontSize: 8 });
  drawCell(left + denomNoteW + denomQtyW, y, denomValW, rowH, "LINE TOTAL", { align: "right", bold: true, fill: SECONDARY, textColor: TEXT_MUTED, fontSize: 8 });
  drawCell(left + descW, y, amtW, rowH, "", { fill: SECONDARY });
  y += rowH;

  // Denomination rows 1000..1
  for (const r of computed.denominationRows) {
    ensureSpace(rowH);
    drawCell(left, y, denomNoteW, rowH, String(r.denomination), { align: "right", bold: true });
    drawCell(left + denomNoteW, y, denomQtyW, rowH, String(r.count), { align: "right", fill: SOFT_BG });
    drawCell(left + denomNoteW + denomQtyW, y, denomValW, rowH, formatDayEndAmount(r.amount), { align: "right" });
    drawCell(left + descW, y, amtW, rowH, "");
    y += rowH;
  }

  // TOTAL Denomination row
  ensureSpace(rowH);
  drawCell(left, y, denomNoteW, rowH, "TOTAL", { align: "right", bold: true, fill: SECONDARY });
  drawCell(left + denomNoteW, y, denomQtyW, rowH, "", { fill: SECONDARY });
  drawCell(left + denomNoteW + denomQtyW, y, denomValW, rowH, formatDayEndAmount(computed.denominationTotal), {
    align: "right",
    bold: true,
    fill: SECONDARY,
  });
  drawCell(left + descW, y, amtW, rowH, formatDayEndAmount(computed.denominationTotal), {
    align: "right",
    bold: true,
    fill: SECONDARY,
  });
  y += rowH;

  // Bottom reconciliation rows
  const isShortage = computed.shortageExcess < -0.005;
  const isExcess = computed.shortageExcess > 0.005;

  const footerRows: {
    label: string;
    value: number;
    bold?: boolean;
    fill?: [number, number, number];
    textColor?: [number, number, number];
    prefix?: string;
  }[] = [
    { label: "LESS CASH IN DRAWER (FIXED)", value: FIXED_CASH_IN_DRAWER },
    { label: "SUB-TOTAL", value: computed.subTotalAfterDrawer, fill: SOFT_BG, bold: true },
    { label: "DEPOSIT CASH", value: computed.depositCash, bold: true },
    {
      label: "SHORTAGE / EXCESS",
      value: computed.shortageExcess,
      bold: true,
      fill: isShortage ? DANGER_TINT : isExcess ? PRIMARY_TINT : SOFT_BG,
      textColor: isShortage ? DANGER : isExcess ? PRIMARY : TEXT_DARK,
      prefix: "MVR ",
    },
  ];

  for (const row of footerRows) {
    ensureSpace(rowH);
    drawCell(left, y, descW, rowH, row.label, {
      align: "left",
      bold: row.bold,
      fill: row.fill,
      textColor: row.textColor,
    });
    drawCell(left + descW, y, amtW, rowH, `${row.prefix || ""}${formatDayEndAmount(row.value)}`, {
      align: "right",
      bold: row.bold,
      fill: row.fill,
      textColor: row.textColor,
    });
    y += rowH;
  }

  return doc;
}

export function dayEndPdfFileName(dateIso: string, sheetNo?: string): string {
  const safeDate = formatDayEndDateDash(dateIso).replace(/[^0-9-]/g, "");
  const safeSheet = String(sheetNo || "").replace(/[^a-zA-Z0-9_-]/g, "");
  return safeSheet ? `Day_End_${safeSheet}_${safeDate}.pdf` : `Day_End_${safeDate}.pdf`;
}
