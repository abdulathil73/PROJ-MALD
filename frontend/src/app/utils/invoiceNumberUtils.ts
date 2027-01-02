/**
 * Sequential document numbering starting from 01 (e.g. SL01, PUR01, QTN01, DN01, GRN01, PO01, CN01, DBN01, TRF01, LOG01, SPL01).
 */

export function resolveEntryNumberPrefix(entry: {
  type?: string | null;
  subType?: string | null;
}): string {
  const sub = String(entry?.subType || "").trim().toLowerCase();
  if (sub === "quotation" || sub === "sales-quotation") return "QTN";
  if (sub === "delivery_note" || sub === "sales-delivery") return "DN";
  if (sub === "credit_note" || sub === "sales_return") return "CN";
  if (sub === "stock_transfer" || sub === "sales-transfer") return "TRF";
  if (sub === "logistics") return "LOG";
  if (sub === "purchase_order" || sub === "purchase-order") return "PO";
  if (sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn") return "GRN";
  if (sub === "debit_note" || sub === "purchase_return" || sub === "purchase-debit") return "DBN";
  if (String(entry?.type || "").trim().toLowerCase() === "in") return "PUR";
  return "SL";
}

export function formatSequentialDocNo(prefix: string, seq: number, minDigits = 2): string {
  const cleanPrefix = String(prefix || "SL").trim().toUpperCase();
  const safeSeq = Math.max(1, Math.floor(Number(seq) || 1));
  return `${cleanPrefix}${String(safeSeq).padStart(minDigits, "0")}`;
}

export function computeNextSequentialDocNo(
  existingNos: Iterable<string | null | undefined>,
  prefix: string,
  minDigits = 2
): string {
  const cleanPrefix = String(prefix || "SL").trim().toUpperCase();
  const escaped = cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Match sequential codes directly following the prefix (e.g. SL01, SL02, SL100, PUR01, QTN01)
  // while ignoring legacy random hyphenated numbers (INV-595167, PUR-507184) and linked docs (DN-SL01, GRN-PUR01).
  const seqRe = new RegExp(`^${escaped}(\\d+)$`, "i");
  let maxSeq = 0;
  for (const raw of existingNos) {
    const s = String(raw || "").trim();
    if (!s) continue;
    const m = s.match(seqRe);
    if (!m) continue;
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n > maxSeq) {
      maxSeq = n;
    }
  }
  return formatSequentialDocNo(cleanPrefix, maxSeq + 1, minDigits);
}

export function computeNextSequentialEntryInvoiceNo(
  entries: ReadonlyArray<{ invoiceNo?: string | null } | null | undefined>,
  entry: { type?: string | null; subType?: string | null }
): string {
  const prefix = resolveEntryNumberPrefix(entry);
  return computeNextSequentialDocNo(
    (entries || []).map((e) => e?.invoiceNo),
    prefix
  );
}
