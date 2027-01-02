import type { Customer, Godown, Product, StockEntry } from "../types";
import {
  computeProductGodownBatches,
  expandProductsToPackingSuggestions,
  getBestGodownForProduct,
  getExactPurchaseExpiryDate,
  getProductAllPackingTypes,
  getProductRecordedSellPrice,
} from "./appUtils";

export interface SalesOrderSlipExtractedItem {
  rawName: string;
  godown?: string | null;
  packingType?: string | null;
  unit?: string | null;
  quantity: number;
  rate?: number | null;
  gstPercent?: number | null;
  gstAmount?: number | null;
  expiryDate?: string | null;
  totalRate?: number | null;
}

export interface SalesOrderSlipExtractedData {
  documentKind?: "invoice" | "quotation" | "delivery_note" | null;
  hasStructuredInvoiceRows?: boolean;
  customerName?: string | null;
  customerAddress?: string | null;
  customerPhone?: string | null;
  customerGstin?: string | null;
  invoiceNo?: string | null;
  date?: string | null;
  reference?: string | null;
  poNumber?: string | null;
  salesPerson?: string | null;
  paymentType?: "cash" | "credit" | "transfer" | "card" | null;
  subTotal?: number | null;
  totalGst?: number | null;
  grandTotal?: number | null;
  items: SalesOrderSlipExtractedItem[];
}

export interface ResolvedOrderSlipItem {
  id: string;
  rawName: string;
  productId: string;
  productName: string;
  packingType: string;
  unit: string;
  quantity: number;
  pricePerUnit: number;
  gstPercent: number;
  gstAmount: number;
  subTotal: number;
  grandTotal: number;
  confidence: number;
  godown: string;
  expiryDate: string;
  buyPrice: number;
}

const STANDARD_GST_SLABS = [0, 5, 8, 12, 16, 18, 28];

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

/** Parse numbers with currency prefixes and thousand separators (e.g. "MVR 3,666.67" -> 3666.67). */
export function parseSlipAmount(raw?: string | number | null): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw || "")
    .replace(/(?:mvr|rf|usd|\$|€|£)/gi, "")
    .replace(/,/g, "")
    .trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Normalize DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, or YYYY-MM-DD into ISO YYYY-MM-DD (returns "" for N/A or invalid). */
export function normalizeSlipDateToIso(raw?: string | null): string {
  const s = String(raw || "").trim();
  if (!s || /^(?:n\/?a|none|null|undefined|-+|—)$/i.test(s)) return "";

  const isoMatch = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  const dmyMatch = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    let y = Number(dmyMatch[3]);
    if (y < 100) y += 2000;
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  return "";
}

/** Infer GST % from subTotal and GST amount, snapping cleanly to standard slabs when within 0.35%. */
export function inferGstPercentFromAmounts(subTotal: number, gstAmount: number): number {
  const sub = Number(subTotal) || 0;
  const gst = Number(gstAmount) || 0;
  if (sub <= 0 || gst <= 0) return 0;
  const exact = (gst / sub) * 100;
  for (const slab of STANDARD_GST_SLABS) {
    if (Math.abs(exact - slab) <= 0.35) return slab;
  }
  return round2(exact);
}

export function normalizeSlipPaymentType(
  raw?: string | null
): "cash" | "credit" | "transfer" | "card" | null {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return null;
  if (/\bcredit\b/.test(s)) return "credit";
  if (/\b(?:transfer|bml|bank|online|mib)\b/.test(s)) return "transfer";
  if (/\b(?:card|pos|visa|mastercard)\b/.test(s)) return "card";
  if (/\bcash\b/.test(s)) return "cash";
  return null;
}

/** Own company / invoice chrome lines that must never be parsed as customer names or product line items. */
const OWN_COMPANY_OR_CHROME_RE =
  /^(?:city\s*sales(?:\s*pvt\s*ltd)?|f\s*&\s*b\s*(?:evening|fihara)(?:\s*store)?(?:\s*pvt\.?\s*ltd\.?)?|annlee(?:\s*pvt\s*ltd)?|rj\s*group(?:\s*of\s*companies)?|chaandhanee\s*magu|m\.?\s*moosum\s*bahaaru|ground\s*floor,?\s*male|h\.?\s*coral\s*reef|boduthakurufaanu\s*magu|ameenee\s*magu|hithigas\s*magu|hulhumale|bank\s*details|ac\s*no\.?\s*[\d\-]+|sales\s*invoice|tax\s*invoice|delivery\s*note|sales\s*quotation|quotation|purchase\s*invoice|payment\s*breakdown|payment\s*mode|document\s*summary|amount\s*in\s*words|page\s+\d+\s+of\s+\d+|authorized\s*signatory|customer\s*signature|thank\s*you(?:\s*for\s*your\s*business)?|paid|not\s*paid|delivered|not\s*delivered)\b/i;

/** URLs, Viber section headers, Executive PDF summary labels, and ellipsis summaries that may end on non-word chars. */
const NON_ITEM_URL_OR_HEADER_RE =
  /^(?:https?:\/\/|www\.|items\s*\(\d+\)\s*:?|items\s*:\s*\d+\s*lines?\b|godowns?\s*:|invoice\s*pdf\b|\.{2,3}\s*and\s+\d+\s+more\s+item)/i;

const TABLE_HEADER_RE =
  /^(?:sr\.?\s*no\.?|sl\.?\s*no\.?|s\/n|#|product(?:\s*description)?|item(?:\s*description)?|description)\b.*(?:qty|quantity|rate|packing|godown|amount|total)/i;

const SUMMARY_LINE_RE =
  /^(?:total\s*rate|sub\s*total|subtotal|total\s*gst(?:\s*tax)?|gst\s*total|tax\s*total|grand\s*total|net\s*total|balance\s*due|exchange\s*rate|1\s*usd\s*=)\b/i;

const stripMarkdownFormatting = (s: string): string =>
  String(s || "")
    .replace(/^\*+/, "")
    .replace(/\*+$/, "")
    .replace(/^_+/, "")
    .replace(/_+$/, "")
    .trim();

/** Parse our own Viber share invoice/quotation/delivery-note bullet lines:
 *  e.g. "• 10 (10KG-CASE) x GINGER-10X1-CHINA — MVR 4,500.00"
 *  e.g. "• 2 x ONION-25X1-BAG — MVR 1,000.00"
 *  e.g. "• 5 (12X200G) x NESCAFE-12X200G PKT"
 */
function parseViberInvoiceBulletRow(line: string): SalesOrderSlipExtractedItem | null {
  const m = line.match(
    /^[•\-*]\s*(\d+(?:\.\d+)?)\s*(?:\(([^)]+)\)\s*)?[x×]\s+(.+?)(?:\s*[—–\-]\s*(?:(?:mvr|rf|usd|\$)\s*)?(\d{1,3}(?:,\d{3})*(?:\.\d{1,4})?|\d+(?:\.\d{1,4})?))?\s*$/i
  );
  if (!m) return null;
  const quantity = Number(m[1]) || 0;
  const packingType = (m[2] || "").trim();
  const rawName = (m[3] || "").trim();
  const totalRate = m[4] ? parseSlipAmount(m[4]) : 0;
  if (quantity <= 0 || rawName.length < 2) return null;
  const rate = totalRate > 0 ? round2(totalRate / quantity) : 0;
  return {
    rawName,
    packingType: packingType || undefined,
    quantity,
    rate,
    totalRate: totalRate > 0 ? totalRate : undefined,
  };
}

/** Build a sample Invoice or Quotation text block matching our exact print/Viber pattern. */
export function getOrderSlipSamplePlaceholder(kind: "invoice" | "quotation" = "invoice"): string {
  const title = kind === "quotation" ? "SALES QUOTATION" : "TAX INVOICE";
  const docNo = kind === "quotation" ? "QTN01" : "SL01";
  return [
    "Paste Tax Invoice, Sales Quotation, Viber message, or WhatsApp order list, e.g.:",
    `${title}`,
    "Customer Details:",
    "BANDAHAGE",
    `Bill #: ${docNo}`,
    "Date: 28/12/2026",
    "Payment: CASH",
    "Product | Packing Type | Quantity | Rate | GST Amt | Expiry Date | Total Rate",
    "GINGER-10X1-CHINA | 10KG-CASE | 10 | 450.00 | 0.00 | 28/12/2027 | 4,500.00",
  ].join("\n");
}

const DATE_OR_NA_TOKEN_RE = /^(?:\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}|\d{4}[-\/.]\d{1,2}[-\/.]\d{1,2}|n\/?a|-+|—)$/i;
const NUM_TOKEN_RE = /^(?:(?:mvr|rf|usd|\$)\s*)?\d{1,3}(?:,\d{3})*(?:\.\d+)?$|^(?:(?:mvr|rf|usd|\$)\s*)?\d+(?:\.\d+)?$/i;

function splitQtyAndUnit(raw: string): { quantity: number; unit: string } {
  const s = String(raw || "").trim();
  const m = s.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z0-9\-/]+)?$/);
  if (m) {
    return { quantity: Number(m[1]) || 1, unit: (m[2] || "").trim() };
  }
  const n = parseSlipAmount(s);
  return { quantity: n > 0 ? n : 1, unit: "" };
}

/**
 * Try parsing a tabular line following our Sales Invoice columns:
 *  7 cols: Product | Packing Type | Quantity | Rate | GST Amt | Expiry Date | Total Rate
 *  6 cols: Product | Quantity [unit] | Rate | GST Amt | Expiry Date | Total Rate
 *  5 cols: Product | Packing Type | Quantity | Rate | Total Rate
 */
function parseSalesInvoiceTableRow(line: string): SalesOrderSlipExtractedItem | null {
  // 1. Explicit pipe or tab delimited columns
  const delimCells = line.includes("|")
    ? line.split("|").map((c) => c.trim()).filter((c, i, arr) => !(c === "" && (i === 0 || i === arr.length - 1)))
    : line.includes("\t")
    ? line.split("\t").map((c) => c.trim()).filter(Boolean)
    : null;

  if (delimCells && delimCells.length >= 5) {
    const cells =
      /^\d+\.?$/.test(delimCells[0]) && delimCells.length >= 6 ? delimCells.slice(1) : delimCells;

    if (cells.length >= 8) {
      // 8-column Executive PDF / Invoice table row: Product | Godown | Packing | Qty | Rate | GST | Expiry | Total
      const [rawName, col2, col3, qtyCell, rateCell, gstCell, expCell, totalCell] = cells;
      const col2IsGodown = /^(?:godown\s*)?[A-Za-z0-9]{1,6}$/i.test(col2) && !/\d+\s*(?:kg|g|nos|pkt|case|bag|tin|crate|ltr|ml)/i.test(col2);
      const godown = col2IsGodown ? col2.replace(/^godown\s*/i, "").trim().toUpperCase() : undefined;
      const packingType = col2IsGodown ? col3 : col2;
      const { quantity } = splitQtyAndUnit(qtyCell);
      const rate = parseSlipAmount(rateCell);
      const gstAmount = parseSlipAmount(gstCell);
      const totalRate = parseSlipAmount(totalCell);
      const expiryDate = normalizeSlipDateToIso(expCell);
      const effectiveSub = totalRate > 0 ? totalRate : round2(quantity * rate);
      const effectiveRate = rate > 0 ? rate : quantity > 0 && effectiveSub > 0 ? round2(effectiveSub / quantity) : 0;
      const gstPercent =
        gstCell.includes("%")
          ? parseSlipAmount(gstCell.replace("%", ""))
          : effectiveSub > 0
          ? inferGstPercentFromAmounts(effectiveSub, gstAmount)
          : null;
      if (rawName && rawName.length >= 2) {
        return {
          rawName,
          godown,
          packingType: packingType && packingType !== "-" && packingType !== "—" ? packingType : undefined,
          quantity: quantity > 0 ? quantity : 1,
          rate: effectiveRate,
          gstPercent,
          gstAmount: gstCell.includes("%") ? round2((effectiveSub * (gstPercent || 0)) / 100) : gstAmount,
          expiryDate: expiryDate || undefined,
          totalRate: effectiveSub,
        };
      }
    } else if (cells.length >= 7) {
      const [rawName, packingType, qtyCell, rateCell, gstCell, expCell, totalCell] = cells;
      const { quantity } = splitQtyAndUnit(qtyCell);
      const rate = parseSlipAmount(rateCell);
      const gstAmount = parseSlipAmount(gstCell);
      const totalRate = parseSlipAmount(totalCell);
      const expiryDate = normalizeSlipDateToIso(expCell);
      const effectiveSub = totalRate > 0 ? totalRate : round2(quantity * rate);
      const effectiveRate = rate > 0 ? rate : quantity > 0 && effectiveSub > 0 ? round2(effectiveSub / quantity) : 0;
      const gstPercent =
        gstCell.includes("%")
          ? parseSlipAmount(gstCell.replace("%", ""))
          : effectiveSub > 0
          ? inferGstPercentFromAmounts(effectiveSub, gstAmount)
          : null;
      if (rawName && rawName.length >= 2) {
        return {
          rawName,
          packingType: packingType && packingType !== "-" && packingType !== "—" ? packingType : undefined,
          quantity: quantity > 0 ? quantity : 1,
          rate: effectiveRate,
          gstPercent,
          gstAmount: gstCell.includes("%") ? round2((effectiveSub * (gstPercent || 0)) / 100) : gstAmount,
          expiryDate: expiryDate || undefined,
          totalRate: effectiveSub,
        };
      }
    } else if (cells.length === 6) {
      // Legacy Sales Invoice row: Product | Quantity (e.g. "1 PKT") | Rate | GST Amt | Expiry Date | Total Rate
      const [rawName, qtyCell, rateCell, gstCell, expCell, totalCell] = cells;
      if (DATE_OR_NA_TOKEN_RE.test(expCell) && NUM_TOKEN_RE.test(totalCell)) {
        const { quantity, unit } = splitQtyAndUnit(qtyCell);
        const rate = parseSlipAmount(rateCell);
        const gstAmount = parseSlipAmount(gstCell);
        const totalRate = parseSlipAmount(totalCell);
        const expiryDate = normalizeSlipDateToIso(expCell);
        const effectiveSub = totalRate > 0 ? totalRate : round2(quantity * rate);
        const effectiveRate = rate > 0 ? rate : quantity > 0 && effectiveSub > 0 ? round2(effectiveSub / quantity) : 0;
        const gstPercent = effectiveSub > 0 ? inferGstPercentFromAmounts(effectiveSub, gstAmount) : null;
        if (rawName && rawName.length >= 2) {
          return {
            rawName,
            packingType: unit || undefined,
            unit: unit || undefined,
            quantity: quantity > 0 ? quantity : 1,
            rate: effectiveRate,
            gstPercent,
            gstAmount,
            expiryDate: expiryDate || undefined,
            totalRate: effectiveSub,
          };
        }
      }
    } else if (cells.length === 5) {
      // Compact 5-column row: Product | Packing Type | Qty | Rate | Total Rate
      const [rawName, packingType, qtyCell, rateCell, totalCell] = cells;
      if (NUM_TOKEN_RE.test(rateCell) && NUM_TOKEN_RE.test(totalCell)) {
        const { quantity } = splitQtyAndUnit(qtyCell);
        const rate = parseSlipAmount(rateCell);
        const totalRate = parseSlipAmount(totalCell);
        if (rawName && rawName.length >= 2) {
          return {
            rawName,
            packingType: packingType && packingType !== "-" && packingType !== "—" ? packingType : undefined,
            quantity: quantity > 0 ? quantity : 1,
            rate: rate > 0 ? rate : quantity > 0 ? round2(totalRate / quantity) : 0,
            totalRate: totalRate > 0 ? totalRate : round2(quantity * rate),
          };
        }
      }
    }
  } else if (delimCells && delimCells.length >= 2 && delimCells.length <= 4) {
    // Compact 2-, 3-, or 4-column rows copied from Excel / Google Sheets / Viber tables:
    //   [Sr.No] | Product | [Packing] | Qty [Unit] | [Rate]
    const cells =
      /^\d+\.?$/.test(delimCells[0]) && delimCells.length >= 3 ? delimCells.slice(1) : delimCells;
    if (cells.length === 2) {
      const [c0, c1] = cells;
      const c1Qty = splitQtyAndUnit(c1);
      const c0Qty = splitQtyAndUnit(c0);
      if (c0.length >= 2 && /^\d/.test(c1) && c1Qty.quantity > 0) {
        return {
          rawName: c0,
          packingType: c1Qty.unit || undefined,
          unit: c1Qty.unit || undefined,
          quantity: c1Qty.quantity,
          rate: 0,
        };
      }
      if (c1.length >= 2 && /^\d/.test(c0) && c0Qty.quantity > 0) {
        return {
          rawName: c1,
          packingType: c0Qty.unit || undefined,
          unit: c0Qty.unit || undefined,
          quantity: c0Qty.quantity,
          rate: 0,
        };
      }
    } else if (cells.length === 3) {
      const [rawName, col2, col3] = cells;
      if (rawName.length >= 2) {
        if (/^\d/.test(col2) && NUM_TOKEN_RE.test(col3)) {
          // Product | Qty [Unit] | Rate
          const { quantity, unit } = splitQtyAndUnit(col2);
          const rate = parseSlipAmount(col3);
          return {
            rawName,
            packingType: unit || undefined,
            unit: unit || undefined,
            quantity: quantity > 0 ? quantity : 1,
            rate,
            totalRate: rate > 0 ? round2((quantity > 0 ? quantity : 1) * rate) : undefined,
          };
        }
        if (/^\d/.test(col3)) {
          // Product | Packing Type | Qty [Unit]
          const { quantity, unit } = splitQtyAndUnit(col3);
          return {
            rawName,
            packingType: col2 && col2 !== "-" && col2 !== "—" ? col2 : unit || undefined,
            unit: unit || undefined,
            quantity: quantity > 0 ? quantity : 1,
            rate: 0,
          };
        }
      }
    } else if (cells.length === 4) {
      const [rawName, packingType, qtyCell, rateOrTotalCell] = cells;
      if (rawName.length >= 2 && /^\d/.test(qtyCell)) {
        const { quantity, unit } = splitQtyAndUnit(qtyCell);
        const amountVal = NUM_TOKEN_RE.test(rateOrTotalCell) ? parseSlipAmount(rateOrTotalCell) : 0;
        return {
          rawName,
          packingType: packingType && packingType !== "-" && packingType !== "—" ? packingType : unit || undefined,
          unit: unit || undefined,
          quantity: quantity > 0 ? quantity : 1,
          rate: amountVal,
          totalRate: amountVal > 0 ? round2((quantity > 0 ? quantity : 1) * amountVal) : undefined,
        };
      }
    }
  }

  // 2. Space-separated Sales Invoice / Executive PDF OCR row ending with:
  //    [Sr.No] <Product> [Godown] [Packing] <Qty> [Unit] <Rate> <GST Amt> <DD/MM/YYYY|N/A> <Total Rate>
  // Example: "1 EGG WHITE-210X1-CARTON CGP 210NOS-CASE 7 550.00 0.00 29/12/2027 3,850.00"
  // Example: "NESCAFE-12X200G PKT 12X200G 1 3,666.67 293.33 30/11/2027 3,666.67"
  // Example: "ONION-25X1-BAG 2 kg 500.00 0.00 26/12/2027 1,000.00"
  const lineNoSr = line.replace(/^\d{1,3}[\.\)]?\s+(?=[A-Za-z])/, "");
  const ocrInvoiceRow = lineNoSr.match(
    /^(.+?)\s+(\d+(?:\.\d+)?)\s+(?:(kg|kgs|g|gm|pkt|pkts|pcs|pc|bag|bags|ctn|ctns|box|boxes|tin|tins|btl|ltr|l|case|cases|crate|crates|unit|units)\s+)?(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})\s+(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})\s+(\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}|\d{4}[-\/.]\d{1,2}[-\/.]\d{1,2}|n\/?a|—|-)\s+(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})$/i
  );
  if (ocrInvoiceRow) {
    let leftText = ocrInvoiceRow[1].trim();
    const quantity = Number(ocrInvoiceRow[2]) || 1;
    let packingType = (ocrInvoiceRow[3] || "").trim();
    let godown: string | undefined;
    const rate = parseSlipAmount(ocrInvoiceRow[4]);
    const gstAmount = parseSlipAmount(ocrInvoiceRow[5]);
    const expiryDate = normalizeSlipDateToIso(ocrInvoiceRow[6]);
    const totalRate = parseSlipAmount(ocrInvoiceRow[7]);

    // Check if the last whitespace token of leftText is an explicit Packing Type (e.g. "210NOS-CASE", "25KG-BAG", "12X200G", "1TIN", "1KG", "—")
    if (!packingType) {
      const packTail = leftText.match(/^(.+?)\s+((?:\d+(?:\.\d+)?\s*(?:x\s*\d+(?:\.\d+)?)?\s*(?:nos|no|kg|kgs|g|gm|gms|ml|ltr|ltrs|l|pkt|pkts|pcs|pc|bag|bags|ctn|ctns|box|boxes|tin|tins|btl|btls|bottle|bottles|case|cases|crate|crates|tray|trays|sack|sacks|jar|jars|drum|drums|can|cans|bunch|bunches)(?:[-/]?[a-z0-9]+)*)|—|-)$/i);
      if (packTail && packTail[1].trim().length >= 2) {
        leftText = packTail[1].trim();
        const candidatePack = packTail[2].trim();
        if (candidatePack !== "—" && candidatePack !== "-") {
          packingType = candidatePack;
        }
      }
    }

    // Check if the trailing token before Packing Type is a known Godown code (e.g. CGP, CSD, CGD, CGU, FBE, FBF, ANN)
    const godownTail = leftText.match(/^(.+?)\s+(CG[A-Z0-9]{1,2}|CS[A-Z0-9]{1,2}|FB[A-Z0-9]{1,2}|AN[A-Z0-9]{1,2}|GDN\d*|SHOP|WH\d+)$/);
    if (godownTail && godownTail[1].trim().length >= 2) {
      leftText = godownTail[1].trim();
      godown = godownTail[2].trim().toUpperCase();
    }

    const effectiveSub = totalRate > 0 ? totalRate : round2(quantity * rate);
    const effectiveRate = rate > 0 ? rate : quantity > 0 && effectiveSub > 0 ? round2(effectiveSub / quantity) : 0;
    const gstPercent = effectiveSub > 0 ? inferGstPercentFromAmounts(effectiveSub, gstAmount) : 0;

    if (leftText.length >= 2) {
      return {
        rawName: leftText,
        godown,
        packingType: packingType || undefined,
        quantity,
        rate: effectiveRate,
        gstPercent,
        gstAmount,
        expiryDate: expiryDate || undefined,
        totalRate: effectiveSub,
      };
    }
  }

  return null;
}

/**
 * Parse both our structured Sales Invoice text/OCR format AND freeform WhatsApp/Viber order lists
 * into a unified Sales-Invoice-shaped extraction result.
 */
export function parseSalesOrderSlipText(rawText: string): SalesOrderSlipExtractedData {
  const rawLines = String(rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 1);

  const items: SalesOrderSlipExtractedItem[] = [];
  let documentKind: "invoice" | "quotation" | "delivery_note" | null = null;
  let hasStructuredInvoiceRows = false;
  let customerName: string | null = null;
  let customerAddress: string | null = null;
  let customerPhone: string | null = null;
  let customerGstin: string | null = null;
  let invoiceNo: string | null = null;
  let date: string | null = null;
  let reference: string | null = null;
  let poNumber: string | null = null;
  let salesPerson: string | null = null;
  let paymentType: "cash" | "credit" | "transfer" | "card" | null = null;
  let subTotal: number | null = null;
  let totalGst: number | null = null;
  let grandTotal: number | null = null;

  let expectCustomerOnNextLine = false;
  let expectPaymentModeOnNextLine = false;
  let expectBankDetailsOnNextLine = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = stripMarkdownFormatting(rawLines[i]);
    if (!line) continue;

    // Detect document heading pattern (TAX INVOICE vs SALES QUOTATION vs DELIVERY NOTE)
    if (!documentKind) {
      if (/\bsales\s*quotation\b|\bquotation\s*#/i.test(line)) {
        documentKind = "quotation";
      } else if (/\bdelivery\s*note\b/i.test(line)) {
        documentKind = "delivery_note";
      } else if (/\b(?:tax\s*invoice|sales\s*invoice)\b/i.test(line)) {
        documentKind = "invoice";
      }
    }

    // Multi-line label handoffs from Sales Invoice / Quotation print/PDF format
    if (expectBankDetailsOnNextLine) {
      expectBankDetailsOnNextLine = false;
      if (/^(?:ac\s*no|account|bml|mib|\d{8,})/i.test(line)) continue;
    }
    if (expectCustomerOnNextLine) {
      expectCustomerOnNextLine = false;
      if (
        !OWN_COMPANY_OR_CHROME_RE.test(line) &&
        !TABLE_HEADER_RE.test(line) &&
        !/^(?:address|phone|tel|gstin|tin|bill\s*#|quotation\s*#|date|reference|payment)\s*[:#]/i.test(line)
      ) {
        customerName = line.replace(/\s*\(?\s*(?:bill|quotation)\s*#.*$/i, "").trim();
        continue;
      }
    }
    if (expectPaymentModeOnNextLine) {
      expectPaymentModeOnNextLine = false;
      const pMode = normalizeSlipPaymentType(line);
      if (pMode) {
        paymentType = pMode;
        continue;
      }
    }

    // Header labels that continue on next line
    if (/^(?:customer\s*(?:details?|name)?|bill\s*to)\s*:?$/i.test(line)) {
      expectCustomerOnNextLine = true;
      continue;
    }
    if (/^(?:payment\s*(?:mode|method|option|breakdown)|pay\s*mode)\s*:?$/i.test(line)) {
      expectPaymentModeOnNextLine = true;
      continue;
    }
    if (/^bank\s*details?\s*:?$/i.test(line)) {
      expectBankDetailsOnNextLine = true;
      continue;
    }

    // Inline Bill # / Invoice # / Quotation # (including Viber heading "*SALES QUOTATION #QTN01*" or "*TAX INVOICE #SL01*")
    const billMatch = line.match(
      /\b(?:bill|invoice|inv|sl|pur|qtn|dn|sales\s*quotation|quotation|tax\s*invoice|sales\s*invoice|delivery\s*note)\s*#\s*[:\-]?\s*([A-Za-z0-9\-\/]+)/i
    );
    if (
      billMatch &&
      /^(?:bill|invoice|sales\s*invoice|tax\s*invoice|delivery\s*note|sales\s*quotation|quotation)/i.test(line)
    ) {
      invoiceNo = billMatch[1].trim();
      if (!documentKind) {
        if (/^qtn/i.test(invoiceNo) || /quotation/i.test(line)) documentKind = "quotation";
        else if (/^(?:dn|dln)/i.test(invoiceNo) || /delivery\s*note/i.test(line)) documentKind = "delivery_note";
        else documentKind = "invoice";
      }
      const inlineDate = line.match(/\bdate\s*[:\-]\s*(\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}|\d{4}[-\/.]\d{1,2}[-\/.]\d{1,2})/i);
      if (inlineDate) {
        const iso = normalizeSlipDateToIso(inlineDate[1]);
        if (iso) date = iso;
      }
      continue;
    }

    // Inline Customer Name / Customer Details
    const customerMatch = line.match(
      /^(?:customer\s*(?:details?|name)?|client|party|buyer|shop|resort|hotel|bill\s*to|to)\s*[:\-]\s*(.+)$/i
    );
    if (customerMatch && customerMatch[1].trim().length >= 2) {
      customerName = customerMatch[1].trim();
      continue;
    }

    // Customer Address
    const addrMatch = line.match(/^address\s*[:\-]\s*(.+)$/i);
    if (addrMatch && addrMatch[1].trim().length >= 2) {
      customerAddress = addrMatch[1].trim();
      continue;
    }

    // Phone / Viber / GSTIN metadata line (e.g. "Phone: +9607771234 | GSTIN: 1032832GST501")
    if (/^(?:phone|tel|viber|mobile|gstin|gst\s*no|tin)\s*[:\-]/i.test(line)) {
      const phoneMatch = line.match(/(?:phone|tel|viber|mobile)\s*[:\-]\s*([^|]+)/i);
      const gstMatch = line.match(/(?:gstin|gst\s*no|tin)\s*[:\-]\s*([^|]+)/i);
      // Skip company Tel/TIN banner line if customer hasn't appeared yet and it has TIN:
      const isCompanyBanner = /\btin\s*:/i.test(line) && !customerName;
      if (!isCompanyBanner) {
        if (phoneMatch && phoneMatch[1].trim()) customerPhone = phoneMatch[1].trim();
        if (gstMatch && gstMatch[1].trim()) customerGstin = gstMatch[1].trim();
      }
      continue;
    }

    // Date line
    const dateMatch = line.match(/^(?:bill\s*|invoice\s*|order\s*)?date\s*[:\-]\s*(.+)$/i);
    if (dateMatch) {
      const iso = normalizeSlipDateToIso(dateMatch[1]);
      if (iso) date = iso;
      continue;
    }

    // Salesperson / Staff
    const staffMatch = line.match(/^(?:sales\s*(?:person|staff|agent)|staff|agent|rep)\s*[:\-]\s*(.+)$/i);
    if (staffMatch && staffMatch[1].trim().length >= 2) {
      salesPerson = staffMatch[1].trim();
      continue;
    }

    // Reference / PO / LPO
    const refMatch = line.match(/^(?:reference|ref|po|po\s*#|order\s*no|lpo)\s*[:\-]\s*(.+)$/i);
    if (refMatch && refMatch[1].trim().length >= 1) {
      const val = refMatch[1].trim();
      if (/^(?:po|lpo|order)/i.test(line)) poNumber = val;
      if (!reference) reference = val;
      continue;
    }

    // Payment mode / option line
    const payMatch = line.match(/^(?:payment\s*(?:mode|method|type|option)?|pay\s*mode|terms?)\s*[:\-]\s*(.+)$/i);
    if (payMatch) {
      const pMode = normalizeSlipPaymentType(payMatch[1]);
      if (pMode) paymentType = pMode;
      continue;
    }
    if (/^(?:cash\s*sale|cash|credit\s*sale|on\s*credit|credit|bank\s*transfer|transfer|card\s*sale|card)$/i.test(line)) {
      const pMode = normalizeSlipPaymentType(line);
      if (pMode) paymentType = pMode;
      continue;
    }

    // Totals summary lines (Sales Invoice footer pattern)
    const subMatch = line.match(/^(?:total\s*rate(?:\s*\([a-z]+\))?|sub\s*total|subtotal)\s*[:\-]?\s*(.+)$/i);
    if (subMatch) {
      const v = parseSlipAmount(subMatch[1]);
      if (v > 0) subTotal = v;
      continue;
    }
    const gstTotMatch = line.match(/^(?:total\s*gst(?:\s*tax)?|gst\s*total|tax\s*total)\s*[:\-]?\s*(.+)$/i);
    if (gstTotMatch) {
      const v = parseSlipAmount(gstTotMatch[1]);
      if (v >= 0) totalGst = v;
      continue;
    }
    const grandMatch = line.match(/^(?:grand\s*total(?:\s*\([a-z]+\))?|net\s*(?:grand\s*)?total)\s*[:\-]?\s*(.+)$/i);
    if (grandMatch) {
      const v = parseSlipAmount(grandMatch[1]);
      if (v > 0) grandTotal = v;
      continue;
    }

    // Skip company chrome, URLs, table headers, bank lines, and greeting noise
    if (
      OWN_COMPANY_OR_CHROME_RE.test(line) ||
      NON_ITEM_URL_OR_HEADER_RE.test(line) ||
      TABLE_HEADER_RE.test(line) ||
      SUMMARY_LINE_RE.test(line)
    ) {
      continue;
    }
    if (
      /^(?:sl|no|description|product|item|qty|quantity|packing\s*type|rate|gst\s*amt|expiry\s*date|total\s*rate|amount|price|page|fax|hi|hello|dear|thanks|thank\s*you|please\s*send|order\s*list|regards)\b$/i.test(
        line
      )
    ) {
      continue;
    }

    // 1. Try structured Sales Invoice / Quotation table row first
    const tableItem = parseSalesInvoiceTableRow(line);
    if (tableItem) {
      hasStructuredInvoiceRows = true;
      items.push(tableItem);
      continue;
    }

    // 1b. Try our Viber Invoice / Quotation / Delivery Note bullet format
    const viberBulletItem = parseViberInvoiceBulletRow(line);
    if (viberBulletItem) {
      hasStructuredInvoiceRows = true;
      items.push(viberBulletItem);
      continue;
    }

    // 2. Fallback: Freeform order slip line (e.g., "10 kg Cinnamon", "Onion 25KG-BAG x 2 @ 500")
    let cleanLine = line
      .replace(/^\d+[\)\.\-]\s*/, "")
      .replace(/^[=\-*•]\s*/, "")
      .replace(/\s+\d{1,2}:\d{2}\s*(?:am|pm)?$/i, "")
      .trim();

    if (
      cleanLine.length < 2 ||
      /^(?:total|subtotal|grand\s*total|sl|no|description|product|item|qty|rate|amount|price|date|invoice|page|phone|address|tel|fax|hi|hello|dear|thanks|thank\s*you|please\s*send|order\s*list|regards)\b/i.test(
        cleanLine
      )
    ) {
      continue;
    }

    let qty = 1;
    let unit = "";
    let mainText = cleanLine;
    let rate = 0;

    // Extract explicit "@ rate" or trailing comma-formatted decimal rate
    const atRateMatch = cleanLine.match(/(.*?)\s*@\s*(?:mvr|rf|usd|\$)?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,4})?|\d+(?:\.\d{1,4})?)\s*$/i);
    if (atRateMatch && atRateMatch[1].trim().length >= 2) {
      cleanLine = atRateMatch[1].trim();
      rate = parseSlipAmount(atRateMatch[2]);
      mainText = cleanLine;
    } else {
      const rateMatch = cleanLine.match(/(.*?)\s+(\d{1,3}(?:,\d{3})*\.\d{2,4}|\d+\.\d{2,4})$/);
      if (rateMatch && rateMatch[1].trim().length >= 2) {
        cleanLine = rateMatch[1].trim();
        rate = parseSlipAmount(rateMatch[2]);
        mainText = cleanLine;
      }
    }

    const trailingQtyMatch = cleanLine.match(
      /(.*?)(?:\s*[-–:,]\s*|\s+(?:x|\*|qty)?\s*)(\d+(?:\.\d+)?)\s*([a-zA-Z0-9\-]{1,12})?$/i
    );
    const leadingQtyMatch = cleanLine.match(
      /^(\d+(?:\.\d+)?)\s*([a-zA-Z0-9\-]{1,12})?\s*(?:x|\*|-)?\s+(.+)/i
    );

    if (leadingQtyMatch && leadingQtyMatch[3].trim().length >= 2) {
      qty = parseFloat(leadingQtyMatch[1]);
      unit = (leadingQtyMatch[2] || "").trim();
      mainText = leadingQtyMatch[3].trim();
    } else if (trailingQtyMatch && trailingQtyMatch[1].trim().length >= 2) {
      mainText = trailingQtyMatch[1].trim();
      qty = parseFloat(trailingQtyMatch[2]);
      unit = (trailingQtyMatch[3] || "").trim();
    }

    const rawName = mainText
      .replace(/\s+\d+(?:\.\d+)?\s*(?:kg|kgs|g|gm|lb|bags?|crates?|bunches?|tins?|pcs?|pkts?|boxes?|ctn|ctns?|btl|ltr|l)\b/gi, "")
      .replace(/[\s\-_:,]+$/, "")
      .trim();

    if (rawName.length >= 2 && !/^\d+$/.test(rawName)) {
      items.push({
        rawName,
        packingType: unit || undefined,
        unit: unit || undefined,
        quantity: qty > 0 ? qty : 1,
        rate: rate > 0 ? rate : 0,
      });
    }
  }

  return {
    documentKind,
    hasStructuredInvoiceRows,
    customerName,
    customerAddress,
    customerPhone,
    customerGstin,
    invoiceNo,
    date,
    reference: reference || poNumber,
    poNumber: poNumber || reference,
    salesPerson,
    paymentType,
    subTotal,
    totalGst,
    grandTotal,
    items,
  };
}

const squashKey = (s: string) => String(s || "").toUpperCase().replace(/[^A-Z0-9.]/g, "");

/** Match a raw item description against our product catalog (including packing variant names). */
export function matchProductInSalesCatalog(
  rawText: string,
  products: Product[]
): { product: Product | null; matchedPackingType: string; confidence: number } {
  if (!rawText || !products || products.length === 0) {
    return { product: null, matchedPackingType: "", confidence: 0 };
  }

  const cleanRaw = rawText.toLowerCase().trim();
  const squashedRaw = squashKey(rawText);

  // 1. Exact product name match
  const exact = products.find((p) => p && p.name.toLowerCase().trim() === cleanRaw);
  if (exact) return { product: exact, matchedPackingType: "", confidence: 100 };

  // 2. Exact match against expanded packing suggestion display names (e.g. "ONION-25X1-BAG (25KG-BAG)")
  const expanded = expandProductsToPackingSuggestions(products, false);
  const exactVariant = expanded.find(
    (s) =>
      s.displayName.toLowerCase().trim() === cleanRaw ||
      squashKey(s.displayName) === squashedRaw
  );
  if (exactVariant) {
    return {
      product: exactVariant.product,
      matchedPackingType: exactVariant.packingType || "",
      confidence: 100,
    };
  }

  // 3. Squashed exact name match (ignores punctuation/spacing differences like "NESCAFE-12X200G PKT" vs "NESCAFE 12X200G PKT")
  const squashedExact = products.find((p) => p && squashKey(p.name) === squashedRaw);
  if (squashedExact) return { product: squashedExact, matchedPackingType: "", confidence: 98 };

  // 4. Substring match
  const substringMatch = products.find(
    (p) =>
      p &&
      p.name.length >= 3 &&
      (p.name.toLowerCase().includes(cleanRaw) || cleanRaw.includes(p.name.toLowerCase()))
  );
  if (substringMatch) return { product: substringMatch, matchedPackingType: "", confidence: 88 };

  // 5. Word token similarity match
  const rawTokens = cleanRaw
    .split(/[\s,.\-_/()\[\]]+/)
    .filter((t) => t.length >= 2 && !/^\d+$/.test(t));
  if (rawTokens.length === 0) return { product: null, matchedPackingType: "", confidence: 0 };

  let bestProduct: Product | null = null;
  let bestScore = 0;

  for (const p of products) {
    if (!p || !p.name) continue;
    const pTokens = p.name
      .toLowerCase()
      .split(/[\s,.\-_/()\[\]]+/)
      .filter((t) => t.length >= 2 && !/^\d+$/.test(t));
    let matches = 0;
    for (const rt of rawTokens) {
      if (pTokens.some((pt) => pt.includes(rt) || rt.includes(pt))) {
        matches++;
      }
    }
    if (matches > 0) {
      const score = Math.round((matches / Math.max(rawTokens.length, pTokens.length)) * 100);
      if (score > bestScore) {
        bestScore = score;
        bestProduct = p;
      }
    }
  }

  if (bestProduct && bestScore >= 25) {
    return {
      product: bestProduct,
      matchedPackingType: "",
      confidence: Math.min(95, Math.max(50, bestScore)),
    };
  }

  return { product: null, matchedPackingType: "", confidence: 0 };
}

/** Pick the best matching registered packing type for a matched product. */
export function resolvePackingTypeForSalesItem(
  product: Product | null,
  extractedPacking?: string | null,
  extractedUnit?: string | null,
  matchedVariantPacking?: string
): string {
  const registered = product ? getProductAllPackingTypes(product) : [];
  const candidate = String(extractedPacking || matchedVariantPacking || extractedUnit || "").trim();

  if (candidate && registered.length > 0) {
    const exact = registered.find((pt) => pt.toLowerCase() === candidate.toLowerCase());
    if (exact) return exact;
    const sq = squashKey(candidate);
    const fuzzy = registered.find((pt) => {
      const psq = squashKey(pt);
      return psq === sq || psq.includes(sq) || sq.includes(psq);
    });
    if (fuzzy) return fuzzy;
  }

  if (candidate && candidate !== "-" && candidate !== "—") return candidate;
  if (registered.length > 0) return registered[0];
  return product?.unit || "Unit";
}

/** Match an extracted customer name / phone / GSTIN against the registered customers list. */
export function matchCustomerInSalesDirectory(
  meta: { customerName?: string | null; customerPhone?: string | null; customerGstin?: string | null },
  customers: Customer[]
): Customer | null {
  if (!customers || customers.length === 0) return null;
  const targetGstin = String(meta.customerGstin || "").trim().toLowerCase();
  if (targetGstin && !/^(?:urp|n\/?a|-+)$/i.test(targetGstin)) {
    const byGst = customers.find((c) => c && String(c.gstNo || "").trim().toLowerCase() === targetGstin);
    if (byGst) return byGst;
  }

  const targetName = String(meta.customerName || "").trim().replace(/\s+/g, " ").toLowerCase();
  if (targetName) {
    const exact = customers.find(
      (c) => c && String(c.name || "").trim().replace(/\s+/g, " ").toLowerCase() === targetName
    );
    if (exact) return exact;
    const partial = customers.find((c) => {
      const cn = String(c?.name || "").trim().replace(/\s+/g, " ").toLowerCase();
      return cn.length >= 3 && (cn.includes(targetName) || targetName.includes(cn));
    });
    if (partial) return partial;
  }

  const targetDigits = String(meta.customerPhone || "").replace(/\D/g, "");
  if (targetDigits.length >= 7) {
    const tail = targetDigits.slice(-7);
    const byPhone = customers.find((c) => {
      const pDigits = String(c?.phone || (c as any)?.viberNumber || "").replace(/\D/g, "");
      return pDigits.length >= 7 && pDigits.endsWith(tail);
    });
    if (byPhone) return byPhone;
  }

  return null;
}

/**
 * Resolve one extracted Order Slip line into our exact Sales Invoice / Sales Billing item structure:
 * Product, Packing Type, Quantity, Rate, GST %, GST Amt, Expiry Date, Total Rate, Grand Total, and FEFO Godown.
 */
export function resolveOrderSlipItemToSalesFormat(
  item: SalesOrderSlipExtractedItem,
  idx: number,
  context: {
    products: Product[];
    entries: StockEntry[];
    companyGodowns: Godown[];
    activeCompanyId: string;
    bulkGodown?: string;
    bulkExpiryDate?: string;
  }
): ResolvedOrderSlipItem {
  const raw = String(item.rawName || "").trim() || `Item #${idx + 1}`;
  const { product, matchedPackingType, confidence } = matchProductInSalesCatalog(raw, context.products);

  const quantity = Math.max(0.001, Number(item.quantity) || 1);
  const packingType = resolvePackingTypeForSalesItem(
    product,
    item.packingType,
    item.unit,
    matchedPackingType
  );

  // Rate resolution: extracted rate -> derived from totalRate/qty -> product's recorded selling rate for packing -> sellPrice
  let pricePerUnit = Number(item.rate) || 0;
  if (pricePerUnit <= 0 && item.totalRate && Number(item.totalRate) > 0 && quantity > 0) {
    pricePerUnit = round2(Number(item.totalRate) / quantity);
  }
  if (pricePerUnit <= 0 && product) {
    const recRate = getProductRecordedSellPrice(product, packingType);
    pricePerUnit = recRate > 0 ? recRate : Number(product.sellPrice || 0);
  }

  const subTotal = round2(quantity * pricePerUnit);

  // GST % resolution:
  // 1. Explicit extracted gstPercent
  // 2. Explicit extracted gstAmount (from Sales Invoice GST Amt column)
  // 3. Master product's gstPercent (never falsely hardcoded to 0!)
  let gstPercent = 0;
  if (item.gstPercent !== undefined && item.gstPercent !== null && !Number.isNaN(Number(item.gstPercent))) {
    gstPercent = Math.max(0, Number(item.gstPercent));
  } else if (item.gstAmount !== undefined && item.gstAmount !== null && !Number.isNaN(Number(item.gstAmount))) {
    gstPercent = subTotal > 0 ? inferGstPercentFromAmounts(subTotal, Number(item.gstAmount)) : 0;
  } else if (product && product.gstPercent !== undefined && product.gstPercent !== null) {
    gstPercent = Math.max(0, Number(product.gstPercent));
  }

  const gstAmount = round2((subTotal * gstPercent) / 100);
  const grandTotal = round2(subTotal + gstAmount);

  // Godown & Expiry resolution (prefer explicit extracted godown when valid, else same FEFO batch logic as Sales Billing!)
  const extractedExpiryIso = normalizeSlipDateToIso(item.expiryDate);
  const extractedGodownMatch = item.godown
    ? context.companyGodowns.find(
        (g) => String(g || "").trim().toUpperCase() === String(item.godown || "").trim().toUpperCase()
      )
    : undefined;
  let resolvedGodown = context.bulkGodown || extractedGodownMatch || context.companyGodowns[0] || "CGD";
  let resolvedExpiry = context.bulkExpiryDate || extractedExpiryIso || "";

  if (product) {
    const batches = computeProductGodownBatches(
      product,
      context.entries || [],
      context.companyGodowns,
      [],
      context.activeCompanyId
    );

    if (extractedExpiryIso && batches.length > 0) {
      const matchingBatch = batches.find(
        (b) => normalizeSlipDateToIso(b.rawExpiryDate || b.expiryDate) === extractedExpiryIso
      );
      if (matchingBatch) {
        if (!context.bulkGodown && !extractedGodownMatch) resolvedGodown = matchingBatch.godown;
        resolvedExpiry = extractedExpiryIso;
      } else {
        const firstInStock = batches.find((b) => b.availableQty > 0) || batches[0];
        if (!context.bulkGodown && !extractedGodownMatch && firstInStock?.godown) resolvedGodown = firstInStock.godown;
      }
    } else if (batches.length > 0) {
      const firstInStock = batches.find((b) => b.availableQty > 0) || batches[0];
      if (!context.bulkGodown && !extractedGodownMatch && firstInStock?.godown) resolvedGodown = firstInStock.godown;
      if (!resolvedExpiry) {
        resolvedExpiry = normalizeSlipDateToIso(firstInStock?.rawExpiryDate || firstInStock?.expiryDate);
      }
    } else {
      if (!context.bulkGodown && !extractedGodownMatch) {
        resolvedGodown =
          getBestGodownForProduct(product, undefined, context.activeCompanyId, context.entries || []) ||
          resolvedGodown;
      }
      if (!resolvedExpiry) {
        resolvedExpiry = normalizeSlipDateToIso(
          getExactPurchaseExpiryDate(product.id, resolvedGodown, context.entries || [], product.expiryDays)
        );
      }
    }
  }

  return {
    id: `vitem_${Date.now()}_${idx}`,
    rawName: raw,
    productId: product ? product.id : "",
    productName: product ? product.name : raw,
    packingType,
    unit: product?.unit || item.unit || "kg",
    quantity,
    pricePerUnit,
    gstPercent,
    gstAmount,
    subTotal,
    grandTotal,
    confidence: product ? confidence : 0,
    godown: resolvedGodown,
    expiryDate: resolvedExpiry,
    buyPrice: Number(product?.buyPrice || 0),
  };
}

/** Recalculate Sales Invoice line totals (`Total Rate`, `GST Amt`, `Grand Total`) after any user edit. */
export function recalcOrderSlipLine<T extends { quantity: number; pricePerUnit: number; gstPercent: number }>(
  item: T
): T & { subTotal: number; gstAmount: number; grandTotal: number } {
  const subTotal = round2((Number(item.quantity) || 0) * (Number(item.pricePerUnit) || 0));
  const gstAmount = round2((subTotal * (Number(item.gstPercent) || 0)) / 100);
  const grandTotal = round2(subTotal + gstAmount);
  return { ...item, subTotal, gstAmount, grandTotal };
}

/** Compute Sales Invoice footer summary (`Total Rate`, `Total GST`, `Grand Total`). */
export function computeSalesOrderSlipTotals(
  items: Array<{ quantity: number; pricePerUnit: number; gstPercent: number }>
): { subTotal: number; totalGst: number; grandTotal: number } {
  let subTotal = 0;
  let totalGst = 0;
  for (const it of items || []) {
    const lineSub = (Number(it.quantity) || 0) * (Number(it.pricePerUnit) || 0);
    const lineGst = (lineSub * (Number(it.gstPercent) || 0)) / 100;
    subTotal += lineSub;
    totalGst += lineGst;
  }
  const s = round2(subTotal);
  const g = round2(totalGst);
  return {
    subTotal: s,
    totalGst: g,
    grandTotal: round2(s + g),
  };
}
