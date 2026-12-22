import {
  calculateDayEndSheet,
  formatDayEndAmount,
  formatDayEndDateDash,
  type DayEndInputValues,
} from "./dayEndUtils";
import { PRECONFIGURED_COMPANIES } from "./appUtils";

export async function buildDayEndPdf(input: DayEndInputValues, activeCompanyId?: string) {
  const computed = calculateDayEndSheet(input);
  const company =
    activeCompanyId === "all"
      ? { name: "RJ Group of Companies (All Companies)" }
      : PRECONFIGURED_COMPANIES.find((c) => c && c.id === activeCompanyId) || PRECONFIGURED_COMPANIES[0];

  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });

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
  let y = 14;

  // Forest-green branded top banner
  doc.setFillColor(PRIMARY[0], PRIMARY[1], PRIMARY[2]);
  doc.rect(left, y, totalW, 14, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text((company?.name || "RJ GROUP OF COMPANIES").toUpperCase(), left + 4, y + 6);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text("DAY END CASH & SALES RECONCILIATION REPORT (MVR)", left + 4, y + 11);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(`SHEET #: ${input.sheetNo || "-"}`, left + totalW - 4, y + 6, { align: "right" });
  doc.text(`DATE: ${formatDayEndDateDash(input.date)}`, left + totalW - 4, y + 11, { align: "right" });
  y += 16;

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
    { label: "POS CREDIT", value: input.posCredit },
    { label: "CASH SALES", value: computed.cashSales, fill: SOFT_BG, bold: true },
    { label: "CREDIT COLLECTION CASH POS", value: input.creditCollectionCashPos },
    { label: "CREDIT COLLECTION CASH IFCR", value: input.creditCollectionCashIfcr },
    { label: "CREDIT COLLECTION CHEQUE OR CARD", value: input.creditCollectionChequeOrCard },
    { label: "CREDIT COLLECTION TRANSFER IFCR", value: input.creditCollectionTransferIfcr },
    { label: "CREDIT COLLECTION TRANSFER POS", value: input.creditCollectionTransferPos },
    { label: "TOTAL CASH", value: computed.totalCash, fill: PRIMARY_TINT, bold: true, textColor: PRIMARY },
  ];

  for (const row of summaryRows) {
    drawCell(left, y, descW, rowH, row.label, { align: "left", bold: row.bold, fill: row.fill, textColor: row.textColor });
    drawCell(left + descW, y, amtW, rowH, formatDayEndAmount(row.value), {
      align: "right",
      bold: row.bold,
      fill: row.fill,
      textColor: row.textColor,
    });
    y += rowH;
  }

  // DENOMINATION Header
  drawCell(left, y, denomNoteW, rowH, "DENOMINATION", { align: "right", bold: true, fill: SECONDARY, textColor: TEXT_MUTED, fontSize: 8 });
  drawCell(left + denomNoteW, y, denomQtyW, rowH, "COUNT", { align: "right", bold: true, fill: SECONDARY, textColor: TEXT_MUTED, fontSize: 8 });
  drawCell(left + denomNoteW + denomQtyW, y, denomValW, rowH, "LINE TOTAL", { align: "right", bold: true, fill: SECONDARY, textColor: TEXT_MUTED, fontSize: 8 });
  drawCell(left + descW, y, amtW, rowH, "", { fill: SECONDARY });
  y += rowH;

  // Denomination rows 1000..1
  for (const r of computed.denominationRows) {
    drawCell(left, y, denomNoteW, rowH, String(r.denomination), { align: "right", bold: true });
    drawCell(left + denomNoteW, y, denomQtyW, rowH, String(r.count), { align: "right", fill: SOFT_BG });
    drawCell(left + denomNoteW + denomQtyW, y, denomValW, rowH, formatDayEndAmount(r.amount), { align: "right" });
    drawCell(left + descW, y, amtW, rowH, "");
    y += rowH;
  }

  // TOTAL Denomination row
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
    { label: "ADD EXPENSES", value: input.addExpenses, textColor: DANGER },
    { label: "SUB-TOTAL", value: computed.subTotalWithExpenses, fill: SOFT_BG, bold: true },
    { label: "LESS CASH IN DRAWER", value: input.lessCashInDrawer },
    { label: "SUB-TOTAL", value: computed.subTotalAfterDrawer, fill: SOFT_BG, bold: true },
    { label: "DEPOSIT CASH", value: computed.depositCash, bold: true },
    {
      label: "SHORTAGE / EXCESS",
      value: computed.shortageExcess,
      bold: true,
      fill: isShortage ? DANGER_TINT : isExcess ? PRIMARY_TINT : SOFT_BG,
      textColor: isShortage ? DANGER : isExcess ? PRIMARY : TEXT_DARK,
    },
    {
      label: "CASH PAID TO OFFICE",
      value: computed.cashPaidToOffice,
      bold: true,
      fill: PRIMARY,
      textColor: WHITE,
      prefix: "MVR ",
    },
  ];

  for (const row of footerRows) {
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
