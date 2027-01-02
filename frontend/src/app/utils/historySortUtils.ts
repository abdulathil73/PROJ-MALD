/**
 * Shared history ordering & 3-month retention window utilities used across all ERP history tables
 * (Sales, Purchase, Quotations, Delivery Notes, Stock Transfers, Credit/Debit Notes, GRNs,
 * Logistics, Vouchers, Physical Stock, Spoilage, Day End, BRS, Day Book, and Product 360 History).
 */

export type HistoryRangeFilter = "all" | "3m" | "30d";

/** Minimum rolling day window for the "Last 3 Months" history option (92 days covers 3 full calendar months). */
export const THREE_MONTHS_HISTORY_DAYS = 92;

export const HISTORY_RANGE_OPTIONS: ReadonlyArray<{
  value: HistoryRangeFilter;
  label: string;
}> = [
  { value: "all", label: "All History" },
  { value: "3m", label: "Last 3 Months" },
  { value: "30d", label: "Last 30 Days" },
];

export interface HistorySortableRecord {
  id?: string | null;
  date?: string | null;
  postedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  seqOrder?: number | null;
  invoiceNo?: string | null;
  voucherNo?: string | null;
  spoilageNo?: string | null;
}

/**
 * Normalize a record's date string (`YYYY-MM-DD`, ISO datetime, or `DD/MM/YYYY`) into a comparable
 * `YYYY-MM-DD` string, or `""` if missing/unparseable.
 */
export function normalizeHistoryDateIso(raw?: string | null): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
  }
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, "0")}-${dmyMatch[1].padStart(2, "0")}`;
  }
  const parsed = Date.parse(s);
  if (Number.isFinite(parsed)) {
    const d = new Date(parsed);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  return "";
}

/** Parse a date/ISO string to epoch ms for date-level sorting (returns 0 if invalid). */
export function extractHistoryDateMs(item: HistorySortableRecord | null | undefined): number {
  if (!item) return 0;
  const iso = normalizeHistoryDateIso(item.date || item.postedAt || item.createdAt || item.updatedAt);
  if (!iso) return 0;
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Extract the finest creation/posting timestamp available for tie-breaking multiple records
 * logged on the exact same business date.
 */
export function extractHistoryTimestampMs(item: HistorySortableRecord | null | undefined): number {
  if (!item) return 0;
  for (const field of [item.postedAt, item.createdAt, item.updatedAt]) {
    if (!field) continue;
    const ms = Date.parse(String(field));
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  // Many ERP IDs embed Date.now() milliseconds (e.g. "entry_1798384802480_ab12" or "closing-2026-12-28-CGD-1798384802480")
  const idStr = String(item.id || "");
  const tsMatch = idStr.match(/(?:^|[^0-9])(1[6-9]\d{11}|2\d{12})(?:[^0-9]|$)/);
  if (tsMatch) {
    const n = Number(tsMatch[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

/**
 * Format the exact billing / posting time (e.g. "09:45 AM") from a history record's
 * `postedAt`, `createdAt`, `updatedAt`, or embedded epoch-ms ID. Returns "" if unavailable.
 */
export function formatHistoryTime(
  item: HistorySortableRecord | null | undefined,
  options?: { timeZone?: string }
): string {
  const ms = extractHistoryTimestampMs(item);
  if (!ms) return "";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      ...(options?.timeZone ? { timeZone: options.timeZone } : {}),
    }).format(d);
  } catch {
    const h = d.getHours();
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 || 12;
    return `${String(h12).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} ${ampm}`;
  }
}

/**
 * Extract a numeric suffix from a document number (e.g. `INV-1042` -> 1042) as a secondary tie-breaker
 * when records share identical date, timestamp, and sequence.
 */
function extractDocNumericSuffix(item: HistorySortableRecord | null | undefined): number {
  if (!item) return 0;
  const raw = String(item.invoiceNo || item.voucherNo || item.spoilageNo || "");
  const m = raw.match(/(\d+)(?!.*\d)/);
  return m ? Number(m[1]) || 0 : 0;
}

/**
 * Pure, immutable sort that ALWAYS puts the newest history entry on top:
 *  1. Business date DESC (newest day first)
 *  2. Creation / posting timestamp DESC (newest entry on the same day first)
 *  3. PostgreSQL monotonic `seqOrder` DESC (guaranteed exact insertion order on the same day)
 *  4. Document number numeric suffix DESC
 *  5. Original array index DESC (DB queries ordered `seq_order ASC` append newer items at the end)
 */
export function sortHistoryNewestFirst<T extends HistorySortableRecord>(
  items: readonly T[] | null | undefined
): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  return items
    .map((item, idx) => ({
      item,
      idx,
      dateMs: extractHistoryDateMs(item),
      tsMs: extractHistoryTimestampMs(item),
      seq: typeof item?.seqOrder === "number" && Number.isFinite(item.seqOrder) ? item.seqOrder : 0,
      docNum: extractDocNumericSuffix(item),
    }))
    .sort((a, b) => {
      if (b.dateMs !== a.dateMs) return b.dateMs - a.dateMs;
      if (b.tsMs !== a.tsMs) return b.tsMs - a.tsMs;
      if (b.seq !== a.seq) return b.seq - a.seq;
      if (b.docNum !== a.docNum) return b.docNum - a.docNum;
      return b.idx - a.idx;
    })
    .map((wrapped) => wrapped.item);
}

/**
 * Filter history records by rolling range window:
 *  - `"all"` returns all records (full scrollable history — always includes ≥3 months & older).
 *  - `"3m"` returns records from the last 92 days (≥3 full calendar months).
 *  - `"30d"` returns records from the last 30 days.
 */
export function filterHistoryByRange<T extends HistorySortableRecord>(
  items: readonly T[] | null | undefined,
  range: HistoryRangeFilter = "all",
  referenceDateIso?: string
): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  if (range === "all") return [...items];

  const days = range === "30d" ? 30 : THREE_MONTHS_HISTORY_DAYS;
  const refMs = referenceDateIso
    ? Date.parse(`${normalizeHistoryDateIso(referenceDateIso)}T23:59:59Z`)
    : Date.now();
  const safeRefMs = Number.isFinite(refMs) ? refMs : Date.now();
  const cutoffMs = safeRefMs - days * 24 * 60 * 60 * 1000;

  return items.filter((item) => {
    const dMs = extractHistoryDateMs(item);
    if (!dMs) return true; // Keep undated entries visible rather than silently hiding them
    return dMs >= cutoffMs;
  });
}

/** Compute an ISO `YYYY-MM-DD` date string N days before today (default 92 days = ≥3 full calendar months). */
export function getIsoDateDaysAgo(daysAgo = THREE_MONTHS_HISTORY_DAYS, baseDate: Date = new Date()): string {
  const d = new Date(baseDate.getTime());
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
