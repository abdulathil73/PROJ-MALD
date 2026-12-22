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

  // Exact proportions modeled on the user's reference Day End sheet
  const left = 24;
  const totalW = 128;
  const descW = 94;
  const amtW = totalW - descW; // 34mm
  const colDateLabelW = 24;
  const colSheetNoW = descW - colDateLabelW; // 70mm

  // Sub-columns inside DESCRIPTION for DENOMINATION rows:
  // [note label right-aligned] | [yellow count] | [line total] | [AMOUNT column]
  const denomNoteW = 54;
  const denomQtyW = 16;
  const denomValW = descW - denomNoteW - denomQtyW; // 24mm

  const rowH = 7.4;
  let y = 16;

  // Company title above the ledger box
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`${(company?.name || "RJ GROUP").toUpperCase()} — DAY END REPORT`, left, y);
  y += 4;

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.3);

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
      const tc = opts?.textColor ?? [15, 23, 42];
      doc.setTextColor(tc[0], tc[1], tc[2]);
      const align = opts?.align ?? "left";
      const textY = cy + h * 0.68;
      if (align === "center") {
        doc.text(text, x + w / 2, textY, { align: "center" });
      } else if (align === "right") {
        doc.text(text, x + w - 2, textY, { align: "right" });
      } else {
        doc.text(text, x + 2, textY, { align: "left" });
      }
    }
  };

  const YELLOW: [number, number, number] = [255, 255, 0];

  // Row 0: [Sheet No] | [DATE] | [DD-MM-YYYY]
  drawCell(left, y, colSheetNoW, rowH, String(input.sheetNo || ""), { align: "center", bold: true });
  drawCell(left + colSheetNoW, y, colDateLabelW, rowH, "DATE", { align: "right", bold: true });
  drawCell(left + descW, y, amtW, rowH, formatDayEndDateDash(input.date), { align: "center", bold: true });
  y += rowH;

  // Row 1: DESCRIPTION | AMOUNT
  drawCell(left, y, descW, rowH, "DESCRIPTION", { align: "center", bold: true });
  drawCell(left + descW, y, amtW, rowH, "AMOUNT", { align: "center", bold: true });
  y += rowH;

  const summaryRows: { label: string; value: number; yellow?: boolean; bold?: boolean }[] = [
    { label: "TOTAL SALES", value: input.totalSales, yellow: true },
    { label: "CREDIT SALES", value: input.creditSales, yellow: true },
    { label: "TRANSFER", value: input.transfer, yellow: true },
    { label: "CARD", value: input.card, yellow: true },
    { label: "POS CREDIT", value: input.posCredit, yellow: true },
    { label: "CASH SALES", value: computed.cashSales },
    { label: "CREDIT COLLECTION CASH POS", value: input.creditCollectionCashPos, yellow: true },
    { label: "CREDIT COLLECTION CASH IFCR", value: input.creditCollectionCashIfcr, yellow: true },
    { label: "CREDIT COLLECTION CHEQUE OR CARD", value: input.creditCollectionChequeOrCard, yellow: true },
    { label: "CREDIT COLLECTION TRANSFER IFCR", value: input.creditCollectionTransferIfcr, yellow: true },
    { label: "CREDIT COLLECTION TRANSFER POS", value: input.creditCollectionTransferPos, yellow: true },
    { label: "TOTAL CASH", value: computed.totalCash, bold: true },
  ];

  for (const row of summaryRows) {
    drawCell(left, y, descW, rowH, row.label, { align: "left", bold: row.bold });
    drawCell(left + descW, y, amtW, rowH, formatDayEndAmount(row.value), {
      align: "right",
      bold: row.bold,
      fill: row.yellow ? YELLOW : undefined,
    });
    y += rowH;
  }

  // DENOMINATION Header
  drawCell(left, y, descW, rowH, "DENOMINATION", { align: "center", bold: true });
  drawCell(left + descW, y, amtW, rowH, "");
  y += rowH;

  // Denomination rows 1000..1
  for (const r of computed.denominationRows) {
    drawCell(left, y, denomNoteW, rowH, String(r.denomination), { align: "right" });
    drawCell(left + denomNoteW, y, denomQtyW, rowH, String(r.count), { align: "right", fill: YELLOW });
    drawCell(left + denomNoteW + denomQtyW, y, denomValW, rowH, formatDayEndAmount(r.amount), { align: "right" });
    drawCell(left + descW, y, amtW, rowH, "");
    y += rowH;
  }

  // TOTAL Denomination row
  drawCell(left, y, denomNoteW, rowH, "TOTAL", { align: "right", bold: true });
  drawCell(left + denomNoteW, y, denomQtyW, rowH, "");
  drawCell(left + denomNoteW + denomQtyW, y, denomValW, rowH, formatDayEndAmount(computed.denominationTotal), {
    align: "right",
    bold: true,
  });
  drawCell(left + descW, y, amtW, rowH, formatDayEndAmount(computed.denominationTotal), {
    align: "right",
    bold: true,
  });
  y += rowH;

  // Bottom reconciliation rows
  const footerRows: { label: string; value: number; yellow?: boolean; textColor?: [number, number, number] }[] = [
    { label: "ADD EXPENSES", value: input.addExpenses, yellow: true, textColor: [185, 28, 28] },
    { label: "SUB-TOTAL", value: computed.subTotalWithExpenses },
    { label: "LESS CASH IN DRAWER", value: input.lessCashInDrawer },
    { label: "SUB-TOTAL", value: computed.subTotalAfterDrawer },
    { label: "DEPOSIT CASH", value: computed.depositCash },
    {
      label: "SHORTAGE/EXCESS",
      value: computed.shortageExcess,
      textColor: computed.shortageExcess < -0.005 ? [185, 28, 28] : [15, 23, 42],
    },
    { label: "CASH PAID TO OFFICE", value: computed.cashPaidToOffice },
  ];

  for (const row of footerRows) {
    drawCell(left, y, descW, rowH, row.label, { align: "left" });
    drawCell(left + descW, y, amtW, rowH, formatDayEndAmount(row.value), {
      align: "right",
      fill: row.yellow ? YELLOW : undefined,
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
