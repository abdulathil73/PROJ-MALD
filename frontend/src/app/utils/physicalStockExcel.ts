import {
  formatISOToDDMMYYYY,
  normalizeExpiryDateList,
  normalizePhysicalGodownCode,
  roundPhysicalQty,
} from "./physicalStockUtils";

// ─── Minimal Standards-Compliant OOXML (.xlsx) Builder (Zero Dependencies) ───
// Generates real Excel OpenXML (.xlsx) workbooks using ZIP Store (method 0)
// with IEEE 802.3 CRC-32 and UTF-8 flags — opens natively in Microsoft Excel,
// Google Sheets, LibreOffice Calc, and Apple Numbers with zero format warnings.

export type ExcelCellValue = string | number | null | undefined;

export interface ExcelStyledCell {
  v: ExcelCellValue;
  /** Style index referencing xl/styles.xml:
   * 0 = default text, 1 = title banner, 2 = subtitle/meta,
   * 3 = table header, 4 = numeric qty (#,##0.##), 5 = currency (#,##0.00),
   * 6 = bold total label, 7 = bold total qty, 8 = bold total currency
   */
  s?: number;
}

export interface ExcelSheetSpec {
  name: string;
  rows: Array<Array<ExcelCellValue | ExcelStyledCell>>;
  colWidths?: number[];
  freezeRow?: number;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    // Strip illegal XML 1.0 control characters
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
}

function colIndexToLetters(colIdx: number): string {
  let n = colIdx + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function sanitizeSheetName(raw: string, fallback: string): string {
  const cleaned = String(raw || "")
    .replace(/[:\\/?*\[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 31);
  return cleaned || fallback;
}

function buildWorksheetXml(sheet: ExcelSheetSpec): string {
  const colWidths = sheet.colWidths || [];
  const maxCols = Math.max(
    colWidths.length,
    ...sheet.rows.map((r) => r.length),
    1
  );

  // Auto-estimate column widths where not explicitly provided
  const computedWidths: number[] = [];
  for (let c = 0; c < maxCols; c++) {
    if (typeof colWidths[c] === "number" && colWidths[c] > 0) {
      computedWidths.push(colWidths[c]);
      continue;
    }
    let maxLen = 10;
    for (let r = 0; r < sheet.rows.length; r++) {
      const cell = sheet.rows[r]?.[c];
      const rawVal = cell && typeof cell === "object" && "v" in cell ? cell.v : cell;
      if (rawVal === null || rawVal === undefined) continue;
      const len = String(rawVal).length;
      if (len > maxLen) maxLen = len;
    }
    computedWidths.push(Math.min(48, Math.max(10, maxLen + 3)));
  }

  const colsXml = `<cols>${computedWidths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w.toFixed(1)}" customWidth="1"/>`
    )
    .join("")}</cols>`;

  const sheetViewsXml =
    sheet.freezeRow && sheet.freezeRow > 0
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${sheet.freezeRow}" topLeftCell="A${
          sheet.freezeRow + 1
        }" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;

  const rowsXml = sheet.rows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const cellsXml = row
        .map((rawCell, cIdx) => {
          const isStyled = rawCell !== null && typeof rawCell === "object" && "v" in rawCell;
          const val: ExcelCellValue = isStyled ? (rawCell as ExcelStyledCell).v : (rawCell as ExcelCellValue);
          const styleIdx = isStyled && typeof (rawCell as ExcelStyledCell).s === "number"
            ? (rawCell as ExcelStyledCell).s!
            : 0;
          const ref = `${colIndexToLetters(cIdx)}${rowNum}`;
          const styleAttr = styleIdx > 0 ? ` s="${styleIdx}"` : "";

          if (val === null || val === undefined || val === "") {
            return styleIdx > 0 ? `<c r="${ref}"${styleAttr}/>` : "";
          }
          if (typeof val === "number" && Number.isFinite(val)) {
            return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
          }
          const strVal = escapeXml(String(val));
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${strVal}</t></is></c>`;
        })
        .filter(Boolean)
        .join("");
      return `<row r="${rowNum}">${cellsXml}</row>`;
    })
    .join("");

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    sheetViewsXml +
    colsXml +
    `<sheetData>${rowsXml}</sheetData>` +
    `</worksheet>`
  );
}

function buildStylesXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<numFmts count="2">` +
    `<numFmt numFmtId="164" formatCode="#,##0.##"/>` +
    `<numFmt numFmtId="165" formatCode="#,##0.00"/>` +
    `</numFmts>` +
    `<fonts count="4">` +
    `<font><sz val="10"/><name val="Calibri"/><color rgb="FF111827"/></font>` +
    `<font><b/><sz val="13"/><name val="Calibri"/><color rgb="FF14532D"/></font>` +
    `<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>` +
    `<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF111827"/></font>` +
    `</fonts>` +
    `<fills count="5">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FF14532D"/><bgColor indexed="64"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/><bgColor indexed="64"/></patternFill></fill>` +
    `<fill><patternFill patternType="solid"><fgColor rgb="FFF3F4F6"/><bgColor indexed="64"/></patternFill></fill>` +
    `</fills>` +
    `<borders count="2">` +
    `<border><left/><right/><top/><bottom/><diagonal/></border>` +
    `<border>` +
    `<left style="thin"><color rgb="FFD1D5DB"/></left>` +
    `<right style="thin"><color rgb="FFD1D5DB"/></right>` +
    `<top style="thin"><color rgb="FFD1D5DB"/></top>` +
    `<bottom style="thin"><color rgb="FFD1D5DB"/></bottom>` +
    `<diagonal/>` +
    `</border>` +
    `</borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="9">` +
    // 0: default text
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"><alignment vertical="center"/></xf>` +
    // 1: title banner
    `<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0"><alignment vertical="center"/></xf>` +
    // 2: subtitle / meta
    `<xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0"><alignment vertical="center"/></xf>` +
    // 3: table header (emerald bg, white bold text)
    `<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` +
    // 4: numeric qty
    `<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"><alignment horizontal="right" vertical="center"/></xf>` +
    // 5: currency amount
    `<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1"><alignment horizontal="right" vertical="center"/></xf>` +
    // 6: bold total label
    `<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0"><alignment vertical="center"/></xf>` +
    // 7: bold total qty
    `<xf numFmtId="164" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1"><alignment horizontal="right" vertical="center"/></xf>` +
    // 8: bold total currency
    `<xf numFmtId="165" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1"><alignment horizontal="right" vertical="center"/></xf>` +
    `</cellXfs>` +
    `</styleSheet>`
  );
}

function buildZipStore(entries: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  // Fixed valid DOS timestamp (2026-12-31 12:00:00)
  const dosTime = (12 << 11) | (0 << 5) | 0;
  const dosDate = ((2026 - 1980) << 9) | (12 << 5) | 31;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);
    const size = data.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Compression method: 0 (STORE)
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // Method: STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralStart = offset;
  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // End of central directory signature
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, centralStart, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

export function buildXlsxWorkbookBytes(sheets: ExcelSheetSpec[]): Uint8Array {
  const encoder = new TextEncoder();
  const safeSheets = (sheets.length > 0 ? sheets : [{ name: "Sheet1", rows: [[]] }]).map(
    (s, idx) => ({
      ...s,
      name: sanitizeSheetName(s.name, `Sheet${idx + 1}`),
    })
  );

  // Deduplicate sheet names (Excel rejects duplicate worksheet names)
  const usedNames = new Set<string>();
  const uniqueSheets = safeSheets.map((s, idx) => {
    let candidate = s.name;
    let suffix = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      const base = s.name.slice(0, Math.max(1, 31 - String(suffix).length - 1));
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    usedNames.add(candidate.toLowerCase());
    return { ...s, name: candidate, sheetId: idx + 1 };
  });

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    uniqueSheets
      .map(
        (s) =>
          `<Override PartName="/xl/worksheets/sheet${s.sheetId}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join("") +
    `</Types>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>` +
    uniqueSheets
      .map(
        (s) =>
          `<sheet name="${escapeXml(s.name)}" sheetId="${s.sheetId}" r:id="rId${s.sheetId}"/>`
      )
      .join("") +
    `</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    uniqueSheets
      .map(
        (s) =>
          `<Relationship Id="rId${s.sheetId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.sheetId}.xml"/>`
      )
      .join("") +
    `<Relationship Id="rId${uniqueSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const zipEntries: Array<{ name: string; data: Uint8Array }> = [
    { name: "[Content_Types].xml", data: encoder.encode(contentTypesXml) },
    { name: "_rels/.rels", data: encoder.encode(rootRelsXml) },
    { name: "xl/workbook.xml", data: encoder.encode(workbookXml) },
    { name: "xl/_rels/workbook.xml.rels", data: encoder.encode(workbookRelsXml) },
    { name: "xl/styles.xml", data: encoder.encode(buildStylesXml()) },
  ];

  for (const sheet of uniqueSheets) {
    zipEntries.push({
      name: `xl/worksheets/sheet${sheet.sheetId}.xml`,
      data: encoder.encode(buildWorksheetXml(sheet)),
    });
  }

  return buildZipStore(zipEntries);
}

// ─── Physical Stock History Excel Export Builders ────────────────────────────

export interface PhysicalStockExportItemLike {
  productId: string;
  productName: string;
  category?: string;
  unit?: string;
  openingStock?: number;
  addedQty?: number;
  pendingAddQty?: number;
  enteredPhysicalQty?: number;
  unitQty?: number | null;
  packMultiplier?: number | null;
  packSpec?: string | null;
  physicalClosing?: number;
  systemStock?: number;
  expectedClosing?: number;
  variance?: number;
  varianceVal?: number;
  pricePerUnit?: number;
  expiryDate?: string;
  expiryDates?: string[];
  expiryBatches?: Array<{
    expiryDate?: string;
    enteredPhysicalQty?: number;
    unitQty?: number | null;
    effectiveQty?: number;
  }>;
  isDraft?: boolean;
}

export interface PhysicalStockExportRecordLike {
  id: string;
  date: string;
  godownId: string;
  items?: PhysicalStockExportItemLike[];
  entryItems?: PhysicalStockExportItemLike[];
  totalAddedQty?: number;
  totalAddedVal?: number;
  postedAt?: string;
  postedBy?: string;
  status?: "draft" | "posted";
  refNo?: string;
}

export function isPhysicalStockRecordDraft(rec: PhysicalStockExportRecordLike): boolean {
  if (rec.status === "draft") return true;
  if (rec.status === "posted") return false;
  return Array.isArray(rec.items) && rec.items.length > 0 && rec.items.some((i) => i?.isDraft === true);
}

export function extractEnteredItemsForRecord(
  rec: PhysicalStockExportRecordLike
): PhysicalStockExportItemLike[] {
  if (Array.isArray(rec.entryItems) && rec.entryItems.length > 0) {
    return rec.entryItems;
  }
  const filtered = (rec.items || []).filter(
    (i) =>
      i &&
      ((Number(i.addedQty) || 0) > 0 ||
        (Number(i.pendingAddQty) || 0) > 0 ||
        (Number(i.enteredPhysicalQty) || 0) > 0 ||
        (Number(i.unitQty) || 0) > 0)
  );
  return filtered.length > 0 ? filtered : rec.items || [];
}

export function resolveItemAddedQty(it: PhysicalStockExportItemLike): number {
  if (typeof it.addedQty === "number" && it.addedQty > 0) return roundPhysicalQty(it.addedQty);
  if (typeof it.pendingAddQty === "number" && it.pendingAddQty > 0) return roundPhysicalQty(it.pendingAddQty);
  if (typeof it.unitQty === "number" && it.unitQty > 0) return roundPhysicalQty(it.unitQty);
  if (typeof it.enteredPhysicalQty === "number" && it.enteredPhysicalQty > 0) {
    const mult = Number(it.packMultiplier) || 0;
    return roundPhysicalQty(mult > 0 ? it.enteredPhysicalQty * mult : it.enteredPhysicalQty);
  }
  return roundPhysicalQty(Number(it.physicalClosing) || 0);
}

function formatExpiryCell(it: PhysicalStockExportItemLike): string {
  const batches = Array.isArray(it.expiryBatches)
    ? it.expiryBatches.filter((b) => Boolean(b?.expiryDate))
    : [];
  if (batches.length > 0) {
    return batches
      .map((b) => {
        const dStr = formatISOToDDMMYYYY(b.expiryDate) || String(b.expiryDate || "");
        const q = Number(b.effectiveQty) || 0;
        return q > 0 ? `${dStr} (${q})` : dStr;
      })
      .join(", ");
  }
  const list = normalizeExpiryDateList([
    ...(Array.isArray(it.expiryDates) ? it.expiryDates : []),
    it.expiryDate,
  ]);
  return list.map((d) => formatISOToDDMMYYYY(d) || d).join(", ");
}

function buildItemsTableRows(
  items: PhysicalStockExportItemLike[],
  godownCode: string,
  statusLabel: string
): Array<Array<ExcelCellValue | ExcelStyledCell>> {
  const header: ExcelStyledCell[] = [
    { v: "Sr. No", s: 3 },
    { v: "Product Name", s: 3 },
    { v: "Category", s: 3 },
    { v: "Unit", s: 3 },
    { v: "Pack Spec", s: 3 },
    { v: "Godown", s: 3 },
    { v: "Opening Stock", s: 3 },
    { v: "Unit Qty", s: 3 },
    { v: "Physical Entered", s: 3 },
    { v: "Added Stock Qty", s: 3 },
    { v: "Expiry Date(s)", s: 3 },
    { v: "Physical Stock", s: 3 },
    { v: "Rate (MVR)", s: 3 },
    { v: "Added Value (MVR)", s: 3 },
    { v: "Physical Value (MVR)", s: 3 },
    { v: "System Stock", s: 3 },
    { v: "Variance Qty", s: 3 },
    { v: "Variance Amt (MVR)", s: 3 },
    { v: "Status", s: 3 },
  ];

  let sumOpening = 0;
  let sumUnitQty = 0;
  let sumEntered = 0;
  let sumAdded = 0;
  let sumPhysical = 0;
  let sumAddedVal = 0;
  let sumPhysicalVal = 0;
  let sumSystem = 0;
  let sumVarQty = 0;
  let sumVarAmt = 0;

  const dataRows: Array<Array<ExcelCellValue | ExcelStyledCell>> = items.map((it, idx) => {
    const opening = roundPhysicalQty(Number(it.openingStock) || 0);
    const hasPackUnit = typeof it.unitQty === "number" && Boolean(it.packMultiplier);
    const unitQtyVal = hasPackUnit ? roundPhysicalQty(Number(it.unitQty) || 0) : null;
    const addedQty = resolveItemAddedQty(it);
    const enteredPhy =
      typeof it.enteredPhysicalQty === "number"
        ? roundPhysicalQty(it.enteredPhysicalQty)
        : addedQty;
    const physical = roundPhysicalQty(Number(it.physicalClosing) || 0);
    const rate = roundPhysicalQty(Number(it.pricePerUnit) || 0);
    const addedVal = Math.round(addedQty * rate * 100) / 100;
    const physicalVal = Math.round(physical * rate * 100) / 100;
    const sysQty = roundPhysicalQty(
      typeof it.systemStock === "number" ? it.systemStock : Number(it.expectedClosing) || 0
    );
    const varQty = roundPhysicalQty(
      typeof it.variance === "number" ? it.variance : physical - sysQty
    );
    const varAmt =
      Math.round(
        (typeof it.varianceVal === "number" ? it.varianceVal : varQty * rate) * 100
      ) / 100;

    sumOpening += opening;
    if (unitQtyVal !== null) sumUnitQty += unitQtyVal;
    sumEntered += enteredPhy;
    sumAdded += addedQty;
    sumPhysical += physical;
    sumAddedVal += addedVal;
    sumPhysicalVal += physicalVal;
    sumSystem += sysQty;
    sumVarQty += varQty;
    sumVarAmt += varAmt;

    return [
      { v: idx + 1, s: 4 },
      { v: String(it.productName || ""), s: 0 },
      { v: String(it.category || "").toUpperCase(), s: 0 },
      { v: String(it.unit || ""), s: 0 },
      { v: String(it.packSpec || ""), s: 0 },
      { v: godownCode, s: 0 },
      { v: opening, s: 4 },
      { v: unitQtyVal !== null ? unitQtyVal : "", s: unitQtyVal !== null ? 4 : 0 },
      { v: enteredPhy, s: 4 },
      { v: addedQty, s: 4 },
      { v: formatExpiryCell(it), s: 0 },
      { v: physical, s: 4 },
      { v: rate, s: 5 },
      { v: addedVal, s: 5 },
      { v: physicalVal, s: 5 },
      { v: sysQty, s: 4 },
      { v: varQty, s: 4 },
      { v: varAmt, s: 5 },
      { v: statusLabel, s: 0 },
    ];
  });

  const totalsRow: ExcelStyledCell[] = [
    { v: "", s: 6 },
    { v: `GRAND TOTAL (${items.length} items)`, s: 6 },
    { v: "", s: 6 },
    { v: "", s: 6 },
    { v: "", s: 6 },
    { v: godownCode, s: 6 },
    { v: roundPhysicalQty(sumOpening), s: 7 },
    { v: sumUnitQty > 0 ? roundPhysicalQty(sumUnitQty) : "", s: sumUnitQty > 0 ? 7 : 6 },
    { v: roundPhysicalQty(sumEntered), s: 7 },
    { v: roundPhysicalQty(sumAdded), s: 7 },
    { v: "", s: 6 },
    { v: roundPhysicalQty(sumPhysical), s: 7 },
    { v: "", s: 6 },
    { v: Math.round(sumAddedVal * 100) / 100, s: 8 },
    { v: Math.round(sumPhysicalVal * 100) / 100, s: 8 },
    { v: roundPhysicalQty(sumSystem), s: 7 },
    { v: roundPhysicalQty(sumVarQty), s: 7 },
    { v: Math.round(sumVarAmt * 100) / 100, s: 8 },
    { v: statusLabel, s: 6 },
  ];

  return [header, ...dataRows, totalsRow];
}

export function buildPhysicalStockRecordXlsx(
  rec: PhysicalStockExportRecordLike,
  options?: {
    companyName?: string;
    godownLabel?: string;
    postedAtLabel?: string;
  }
): { bytes: Uint8Array; filename: string } {
  const gCode = normalizePhysicalGodownCode(rec.godownId || "ALL") || "ALL";
  const gLabel = options?.godownLabel || (gCode === "ALL" ? "All Godowns" : `Godown ${gCode}`);
  const dateDisplay = formatISOToDDMMYYYY(rec.date) || rec.date;
  const isDraft = isPhysicalStockRecordDraft(rec);
  const statusLabel = isDraft ? "Draft (Pending Post)" : "Posted & Synced";
  const companyTitle = options?.companyName || "RJ Group of Companies";

  const enteredItems = extractEnteredItemsForRecord(rec);
  const allItems = Array.isArray(rec.items) ? rec.items : [];

  const metaRows: Array<Array<ExcelCellValue | ExcelStyledCell>> = [
    [{ v: `${companyTitle} — Physical Stock Entry Report`, s: 1 }],
    [
      { v: `Date: ${dateDisplay}`, s: 2 },
      { v: `Godown: ${gLabel}`, s: 2 },
      { v: `Status: ${statusLabel}`, s: 2 },
      {
        v: `Updated: ${options?.postedAtLabel || rec.postedAt || ""}${
          rec.postedBy ? ` · ${rec.postedBy}` : ""
        }`,
        s: 2,
      },
    ],
    [],
  ];

  const colWidths = [8, 34, 18, 9, 12, 10, 14, 12, 15, 15, 26, 15, 13, 17, 18, 14, 14, 18, 20];

  const sheets: ExcelSheetSpec[] = [
    {
      name: `Entered Items (${gCode})`,
      rows: [...metaRows, ...buildItemsTableRows(enteredItems, gCode, statusLabel)],
      colWidths,
      freezeRow: 4,
    },
  ];

  if (allItems.length > enteredItems.length && allItems.length > 0) {
    sheets.push({
      name: `All Monitored (${gCode})`,
      rows: [...metaRows, ...buildItemsTableRows(allItems, gCode, statusLabel)],
      colWidths,
      freezeRow: 4,
    });
  }

  const safeDate = String(rec.date || "export").replace(/[^0-9A-Za-z_-]/g, "-");
  const suffix = isDraft ? "_DRAFT" : "";
  const filename = `PhysicalStock_${gCode}_${safeDate}${suffix}.xlsx`;

  return {
    bytes: buildXlsxWorkbookBytes(sheets),
    filename,
  };
}

export function buildPhysicalStockHistoryXlsx(
  records: PhysicalStockExportRecordLike[],
  options?: {
    companyName?: string;
    getGodownLabel?: (code: string) => string;
    formatPostedAt?: (iso?: string) => string;
  }
): { bytes: Uint8Array; filename: string } {
  const companyTitle = options?.companyName || "RJ Group of Companies";

  const summaryHeader: ExcelStyledCell[] = [
    { v: "Sr. No", s: 3 },
    { v: "Date", s: 3 },
    { v: "Godown", s: 3 },
    { v: "Status", s: 3 },
    { v: "Entered Items", s: 3 },
    { v: "With Expiry", s: 3 },
    { v: "Total Added Qty", s: 3 },
    { v: "Total Added Value (MVR)", s: 3 },
    { v: "Posted / Saved At", s: 3 },
    { v: "Posted By", s: 3 },
  ];

  let grandEnteredCount = 0;
  let grandAddedQty = 0;
  let grandAddedVal = 0;

  const summaryRows: Array<Array<ExcelCellValue | ExcelStyledCell>> = records.map((rec, idx) => {
    const gCode = normalizePhysicalGodownCode(rec.godownId || "ALL") || "ALL";
    const gLabel = options?.getGodownLabel ? options.getGodownLabel(rec.godownId) : `Godown ${gCode}`;
    const isDraft = isPhysicalStockRecordDraft(rec);
    const statusLabel = isDraft ? "Draft (Pending Post)" : "Posted & Synced";
    const entered = extractEnteredItemsForRecord(rec);
    const withExpiry = (rec.items || []).filter((i) => Boolean(i?.expiryDate)).length;
    const addedQty =
      typeof rec.totalAddedQty === "number" && rec.totalAddedQty > 0
        ? roundPhysicalQty(rec.totalAddedQty)
        : roundPhysicalQty(entered.reduce((s, it) => s + resolveItemAddedQty(it), 0));
    const addedVal =
      typeof rec.totalAddedVal === "number" && rec.totalAddedVal > 0
        ? Math.round(rec.totalAddedVal * 100) / 100
        : Math.round(
            entered.reduce(
              (s, it) => s + resolveItemAddedQty(it) * (Number(it.pricePerUnit) || 0),
              0
            ) * 100
          ) / 100;

    grandEnteredCount += entered.length;
    grandAddedQty += addedQty;
    grandAddedVal += addedVal;

    return [
      { v: idx + 1, s: 4 },
      { v: formatISOToDDMMYYYY(rec.date) || rec.date, s: 0 },
      { v: gLabel, s: 0 },
      { v: statusLabel, s: 0 },
      { v: entered.length, s: 4 },
      { v: withExpiry, s: 4 },
      { v: addedQty, s: 4 },
      { v: addedVal, s: 5 },
      { v: options?.formatPostedAt ? options.formatPostedAt(rec.postedAt) : rec.postedAt || "", s: 0 },
      { v: rec.postedBy || "", s: 0 },
    ];
  });

  const summaryTotal: ExcelStyledCell[] = [
    { v: "", s: 6 },
    { v: `GRAND TOTAL (${records.length} entries)`, s: 6 },
    { v: "", s: 6 },
    { v: "", s: 6 },
    { v: grandEnteredCount, s: 7 },
    { v: "", s: 6 },
    { v: roundPhysicalQty(grandAddedQty), s: 7 },
    { v: Math.round(grandAddedVal * 100) / 100, s: 8 },
    { v: "", s: 6 },
    { v: "", s: 6 },
  ];

  // Sheet 2: Flattened line items across all records
  const detailHeader: ExcelStyledCell[] = [
    { v: "Sr. No", s: 3 },
    { v: "Date", s: 3 },
    { v: "Godown", s: 3 },
    { v: "Status", s: 3 },
    { v: "Product Name", s: 3 },
    { v: "Category", s: 3 },
    { v: "Unit", s: 3 },
    { v: "Unit Qty", s: 3 },
    { v: "Physical Entered", s: 3 },
    { v: "Added Stock Qty", s: 3 },
    { v: "Expiry Date(s)", s: 3 },
    { v: "Physical Stock", s: 3 },
    { v: "Rate (MVR)", s: 3 },
    { v: "Added Value (MVR)", s: 3 },
    { v: "System Stock", s: 3 },
    { v: "Variance Qty", s: 3 },
    { v: "Variance Amt (MVR)", s: 3 },
  ];

  const detailRows: Array<Array<ExcelCellValue | ExcelStyledCell>> = [];
  let lineNo = 0;
  let detailSumAdded = 0;
  let detailSumAddedVal = 0;

  for (const rec of records) {
    const gCode = normalizePhysicalGodownCode(rec.godownId || "ALL") || "ALL";
    const statusLabel = isPhysicalStockRecordDraft(rec) ? "Draft (Pending Post)" : "Posted & Synced";
    const dateStr = formatISOToDDMMYYYY(rec.date) || rec.date;
    const entered = extractEnteredItemsForRecord(rec);

    for (const it of entered) {
      lineNo += 1;
      const hasPackUnit = typeof it.unitQty === "number" && Boolean(it.packMultiplier);
      const unitQtyVal = hasPackUnit ? roundPhysicalQty(Number(it.unitQty) || 0) : null;
      const addedQty = resolveItemAddedQty(it);
      const enteredPhy =
        typeof it.enteredPhysicalQty === "number" ? roundPhysicalQty(it.enteredPhysicalQty) : addedQty;
      const physical = roundPhysicalQty(Number(it.physicalClosing) || 0);
      const rate = roundPhysicalQty(Number(it.pricePerUnit) || 0);
      const addedVal = Math.round(addedQty * rate * 100) / 100;
      const sysQty = roundPhysicalQty(
        typeof it.systemStock === "number" ? it.systemStock : Number(it.expectedClosing) || 0
      );
      const varQty = roundPhysicalQty(
        typeof it.variance === "number" ? it.variance : physical - sysQty
      );
      const varAmt =
        Math.round((typeof it.varianceVal === "number" ? it.varianceVal : varQty * rate) * 100) / 100;

      detailSumAdded += addedQty;
      detailSumAddedVal += addedVal;

      detailRows.push([
        { v: lineNo, s: 4 },
        { v: dateStr, s: 0 },
        { v: gCode, s: 0 },
        { v: statusLabel, s: 0 },
        { v: String(it.productName || ""), s: 0 },
        { v: String(it.category || "").toUpperCase(), s: 0 },
        { v: String(it.unit || ""), s: 0 },
        { v: unitQtyVal !== null ? unitQtyVal : "", s: unitQtyVal !== null ? 4 : 0 },
        { v: enteredPhy, s: 4 },
        { v: addedQty, s: 4 },
        { v: formatExpiryCell(it), s: 0 },
        { v: physical, s: 4 },
        { v: rate, s: 5 },
        { v: addedVal, s: 5 },
        { v: sysQty, s: 4 },
        { v: varQty, s: 4 },
        { v: varAmt, s: 5 },
      ]);
    }
  }

  const detailTotal: ExcelStyledCell[] = [
    { v: "", s: 6 },
    { v: `GRAND TOTAL (${lineNo} items)`, s: 6 },
    { v: "", s: 6 },
    { v: "", s: 6 },
    { v: "", s: 6 },
    { v: "", s: 6 },
    { v: "", s: 6 },
    { v: "", s: 6 },
    { v: "", s: 6 },
    { v: roundPhysicalQty(detailSumAdded), s: 7 },
    { v: "", s: 6 },
    { v: "", s: 6 },
    { v: "", s: 6 },
    { v: Math.round(detailSumAddedVal * 100) / 100, s: 8 },
    { v: "", s: 6 },
    { v: "", s: 6 },
    { v: "", s: 6 },
  ];

  const todayIso = new Date().toISOString().split("T")[0];
  const sheets: ExcelSheetSpec[] = [
    {
      name: "History Summary",
      rows: [
        [{ v: `${companyTitle} — Physical Stock Entries History`, s: 1 }],
        [{ v: `Exported Entries: ${records.length} · Generated: ${formatISOToDDMMYYYY(todayIso)}`, s: 2 }],
        [],
        summaryHeader,
        ...summaryRows,
        summaryTotal,
      ],
      colWidths: [8, 14, 20, 22, 14, 13, 16, 22, 20, 18],
      freezeRow: 4,
    },
    {
      name: "All Entered Items",
      rows: [
        [{ v: `${companyTitle} — All Entered Physical Stock Items`, s: 1 }],
        [{ v: `Total Line Items: ${lineNo} across ${records.length} history entries`, s: 2 }],
        [],
        detailHeader,
        ...detailRows,
        detailTotal,
      ],
      colWidths: [8, 13, 10, 20, 34, 18, 9, 12, 15, 15, 26, 15, 13, 18, 14, 14, 18],
      freezeRow: 4,
    },
  ];

  return {
    bytes: buildXlsxWorkbookBytes(sheets),
    filename: `PhysicalStock_History_${todayIso}.xlsx`,
  };
}

export function triggerXlsxDownload(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
