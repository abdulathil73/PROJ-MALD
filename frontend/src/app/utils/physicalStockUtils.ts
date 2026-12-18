import type { Product, StockEntry } from "../types";

export interface PhysicalGodownInfo {
  code: string;
  name: string;
  location?: string;
}

export interface ProductGodownStockEntry {
  code: string;
  name: string;
  qty: number;
}

export interface GodownOverviewMetric {
  code: string;
  name: string;
  totalQty: number;
  totalValue: number;
  stockedItemsCount: number;
}

export interface ResolvedExpiryInfo {
  expiryDate: string;
  expiryDates: string[];
  displayExpirySlots: string[];
  batchExpiries: string[];
  source: "manual" | "saved" | "batch" | "carried" | "none";
}

export interface ExpiryBadgeStatus {
  status: "none" | "expired" | "soon" | "ok";
  label: string;
  daysRemaining: number | null;
}

export interface ClosingStockItemLike {
  productId: string;
  physicalClosing?: number;
  enteredPhysicalQty?: number;
  unitQty?: number | null;
  packMultiplier?: number | null;
  packSpec?: string | null;
  expiryDate?: string;
  expiryDates?: string[];
  batchExpiries?: string[];
  godownBreakdown?: Record<string, number>;
}

export interface PackDimensionMultiplier {
  /** Numeric count before 'X' (e.g. 40 in "40X100", 60 in "60X500G") */
  multiplier: number;
  /** Normalized matched packing token (e.g. "40X100", "160X100G") */
  spec: string;
}

export interface PhysicalClosingQtyOverride {
  source: "physical" | "unit";
  value: number;
}

export interface ResolvedPhysicalClosingQty {
  /** Value displayed in the "Physical closing" input box */
  enteredPhysicalQty: number;
  /** Value displayed in the "Unit Qty" input box (null when inactive for non-NxM products) */
  unitQty: number | null;
  /** Effective physical closing quantity in base units used for Consumption, Variance, Closing Value & saving */
  effectivePhysicalClosing: number;
  /** True only when product has an NxM packing pattern (e.g. 60X100, 40X150, 20X200) */
  isUnitQtyActive: boolean;
  /** Value before 'X' when active, else null */
  packMultiplier: number | null;
  /** Normalized packing spec (e.g. "60X100") when active, else null */
  packSpec: string | null;
}

export function roundPhysicalQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10000) / 10000;
}

/**
 * Evaluates simple addition/subtraction expressions typed into Physical closing
 * or Unit Qty boxes (e.g. "20+20" -> 40, "100+50" -> 150, "20+20+10" -> 50,
 * "20+" -> 20 while mid-typing). Returns null for empty or invalid input.
 */
export function evaluatePhysicalQtyExpression(raw: string | number | null | undefined): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? Math.max(0, roundPhysicalQty(raw)) : null;
  }
  const compact = String(raw ?? "").replace(/\s+/g, "");
  if (!compact) return null;
  if (!/^[0-9.+\-]+$/.test(compact)) return null;

  let sum = 0;
  let hasTerm = false;
  let sign = 1;
  let i = 0;

  while (i < compact.length) {
    const ch = compact[i];
    if (ch === "+" || ch === "-") {
      sign = ch === "-" ? -1 : 1;
      i += 1;
      continue;
    }
    let j = i;
    let dotCount = 0;
    while (j < compact.length && compact[j] !== "+" && compact[j] !== "-") {
      if (compact[j] === ".") dotCount += 1;
      j += 1;
    }
    const seg = compact.slice(i, j);
    if (dotCount > 1 || seg === ".") return null;
    const num = parseFloat(seg);
    if (!Number.isFinite(num)) return null;
    sum += sign * num;
    hasTerm = true;
    sign = 1;
    i = j;
  }

  if (!hasTerm) return null;
  return Math.max(0, roundPhysicalQty(sum));
}

export function hasQtyExpressionOperator(raw: string | null | undefined): boolean {
  const s = String(raw ?? "").trim();
  if (!s) return false;
  return /[+\-]/.test(s) && evaluatePhysicalQtyExpression(s) !== null;
}

export type PhysicalStockFocusStep =
  | { kind: "product" }
  | { kind: "physical" }
  | { kind: "unit" }
  | { kind: "expiry"; index: number }
  | { kind: "commit_and_product" };

/**
 * Computes the next keyboard focus target when pressing Enter in the
 * Physical Stock fast-entry loop (matching left-to-right column order):
 * Product -> Unit Qty (if active) -> Physical closing -> Expiry Date(s) -> Save & Product.
 */
export function getNextPhysicalStockFocusStep(params: {
  current: "product" | "physical" | "unit" | "expiry";
  isUnitQtyActive: boolean;
  expiryIndex?: number;
  expirySlotCount?: number;
}): PhysicalStockFocusStep {
  const { current, isUnitQtyActive, expiryIndex = 0, expirySlotCount = 1 } = params;
  if (current === "product") {
    return isUnitQtyActive ? { kind: "unit" } : { kind: "physical" };
  }
  if (current === "unit") {
    return { kind: "physical" };
  }
  if (current === "physical") {
    return { kind: "expiry", index: 0 };
  }
  const totalSlots = Math.max(1, expirySlotCount);
  if (expiryIndex + 1 < totalSlots) {
    return { kind: "expiry", index: expiryIndex + 1 };
  }
  return { kind: "commit_and_product" };
}

/**
 * Extracts the multiplier before 'X' from an NxM packing string such as
 * "60X100", "40X150", "20X200", "160X100G", "60X500G", "4X2.5KG", "6X45CM".
 * Returns null for non-NxM packings like "1KG", "500G", "18 LTR", "PKT".
 */
export function extractPackXMultiplierFromText(raw?: string | null): PackDimensionMultiplier | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const match = text.match(
    /(?:^|[^\d.])((\d+(?:\.\d+)?)\s*[xX×]\s*(\d+(?:\.\d+)?|\.\d+)(?:[a-zA-Z]+)?)/
  );
  if (!match) return null;
  const multiplier = parseFloat(match[2]);
  const secondVal = parseFloat(match[3]);
  if (!Number.isFinite(multiplier) || multiplier <= 0 || !Number.isFinite(secondVal) || secondVal <= 0) {
    return null;
  }
  const spec = match[1].replace(/\s+/g, "").replace(/×/g, "X").toUpperCase();
  return { multiplier, spec };
}

/**
 * Checks a product's packing fields (packing1..3, packingTypes, packingType)
 * and product name for an NxM packing type (e.g. 60X100, 40X150, 160X100G).
 * Returns null for standard single-unit products like 1KG.
 */
export function getProductPackXMultiplier(
  product?: Pick<
    Product,
    "name" | "packingType" | "packingTypes" | "packing1" | "packing2" | "packing3"
  > | null
): PackDimensionMultiplier | null {
  if (!product) return null;

  const candidates: string[] = [];
  const pushText = (val?: string | null) => {
    const s = String(val ?? "").trim();
    if (s) candidates.push(s);
  };

  pushText(product.packing1);
  pushText(product.packing2);
  pushText(product.packing3);
  if (Array.isArray(product.packingTypes)) {
    product.packingTypes.forEach((pt) => pushText(pt));
  }
  if (typeof product.packingType === "string" && product.packingType.trim()) {
    product.packingType.split(",").forEach((pt) => pushText(pt));
  }
  pushText(product.name);

  for (const candidate of candidates) {
    const hit = extractPackXMultiplierFromText(candidate);
    if (hit) return hit;
  }
  return null;
}

/**
 * Resolves the displayed Physical closing input, the Unit Qty input (active only
 * for NxM products), and the effective closing stock used by reconciliation math.
 */
export function resolvePhysicalClosingQuantities(params: {
  expectedClosing: number;
  packInfo: PackDimensionMultiplier | null;
  override?: PhysicalClosingQtyOverride;
  savedItem?: Pick<ClosingStockItemLike, "physicalClosing" | "enteredPhysicalQty" | "unitQty"> | null;
}): ResolvedPhysicalClosingQty {
  const { expectedClosing, packInfo, override, savedItem } = params;

  if (!packInfo) {
    let qty = expectedClosing;
    if (override !== undefined) {
      qty = Math.max(0, roundPhysicalQty(override.value));
    } else if (savedItem && typeof savedItem.physicalClosing === "number") {
      qty = savedItem.physicalClosing;
    }
    return {
      enteredPhysicalQty: qty,
      unitQty: null,
      effectivePhysicalClosing: qty,
      isUnitQtyActive: false,
      packMultiplier: null,
      packSpec: null,
    };
  }

  const mult = packInfo.multiplier;

  if (override) {
    if (override.source === "physical") {
      const entered = Math.max(0, roundPhysicalQty(override.value));
      const unitQty = roundPhysicalQty(entered * mult);
      return {
        enteredPhysicalQty: entered,
        unitQty,
        effectivePhysicalClosing: unitQty,
        isUnitQtyActive: true,
        packMultiplier: mult,
        packSpec: packInfo.spec,
      };
    }
    const unitQty = Math.max(0, roundPhysicalQty(override.value));
    const entered = unitQty === 0 ? 0 : roundPhysicalQty(unitQty / mult);
    return {
      enteredPhysicalQty: entered,
      unitQty,
      effectivePhysicalClosing: unitQty,
      isUnitQtyActive: true,
      packMultiplier: mult,
      packSpec: packInfo.spec,
    };
  }

  if (savedItem && typeof savedItem.physicalClosing === "number") {
    const effective = savedItem.physicalClosing;
    const unitQty = typeof savedItem.unitQty === "number" ? savedItem.unitQty : effective;
    const entered =
      typeof savedItem.enteredPhysicalQty === "number"
        ? savedItem.enteredPhysicalQty
        : unitQty === 0
        ? 0
        : roundPhysicalQty(unitQty / mult);
    return {
      enteredPhysicalQty: entered,
      unitQty,
      effectivePhysicalClosing: effective,
      isUnitQtyActive: true,
      packMultiplier: mult,
      packSpec: packInfo.spec,
    };
  }

  const unitQty = expectedClosing;
  const entered = unitQty === 0 ? 0 : roundPhysicalQty(unitQty / mult);
  return {
    enteredPhysicalQty: entered,
    unitQty,
    effectivePhysicalClosing: expectedClosing,
    isUnitQtyActive: true,
    packMultiplier: mult,
    packSpec: packInfo.spec,
  };
}

export interface ClosingStockRecordLike {
  date: string;
  companyId?: string;
  godownId?: string;
  items?: ClosingStockItemLike[];
}

const LEGACY_SINGLE_LETTER_GODOWNS = new Set("ABCDEFGHIJKLMNOPQR".split(""));

export function normalizePhysicalGodownCode(raw?: string | null): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  return s.replace(/^Godown\s+/i, "").trim().toUpperCase();
}

export function formatGodownOptionLabel(g: { code: string; name: string }): string {
  const code = normalizePhysicalGodownCode(g.code);
  const name = String(g.name || "").trim();
  if (!name || name.toUpperCase() === code || name.toUpperCase() === `GODOWN ${code}`) {
    return `Godown ${code}`;
  }
  return `${name} (${code})`;
}

export function normalizeExpiryToISO(raw?: string | null): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }
  const dmyMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const dd = dmyMatch[1].padStart(2, "0");
    const mm = dmyMatch[2].padStart(2, "0");
    return `${dmyMatch[3]}-${mm}-${dd}`;
  }
  return "";
}

export function formatISOToDDMMYYYY(iso?: string | null): string {
  const norm = normalizeExpiryToISO(iso);
  if (!norm) return "";
  const [y, m, d] = norm.split("-");
  return `${d}/${m}/${y}`;
}

export function normalizeExpiryDateList(dates?: Array<string | null | undefined> | null): string[] {
  if (!Array.isArray(dates)) return [];
  const set = new Set<string>();
  for (const d of dates) {
    const iso = normalizeExpiryToISO(d);
    if (iso) set.add(iso);
  }
  return Array.from(set).sort();
}

/**
 * Collects ALL godowns across server master records, company godown lists,
 * preconfigured company defaults, products' godownStocks, stock entries, and
 * saved closing stock snapshots without dropping valid godowns.
 */
export function collectAllPhysicalStockGodowns(params: {
  serverGodowns?: Array<{ id?: string; code?: string; name?: string; location?: string }>;
  companyGodownCodes?: string[];
  defaultGodownCodes?: string[];
  products?: Product[];
  entries?: StockEntry[];
  closingRecords?: ClosingStockRecordLike[];
  resolveDisplayName?: (code: string) => string;
}): PhysicalGodownInfo[] {
  const map = new Map<string, PhysicalGodownInfo>();

  const addGodown = (rawCode?: string | null, rawName?: string | null, location?: string) => {
    const code = normalizePhysicalGodownCode(rawCode);
    if (!code || code === "ALL") return;
    if (LEGACY_SINGLE_LETTER_GODOWNS.has(code)) return;

    const existing = map.get(code);
    const cleanedName = String(rawName || "").trim();
    const resolvedName =
      cleanedName ||
      (params.resolveDisplayName ? String(params.resolveDisplayName(code) || "").trim() : "") ||
      (/^\d+$/.test(code) ? `Godown ${code}` : code);

    if (!existing) {
      map.set(code, {
        code,
        name: resolvedName,
        ...(location ? { location } : {}),
      });
    } else if (
      cleanedName &&
      (existing.name === existing.code || existing.name === `Godown ${existing.code}`)
    ) {
      map.set(code, {
        ...existing,
        name: cleanedName,
        ...(location ? { location } : {}),
      });
    }
  };

  // 1. Server / Master Data godowns (authoritative names & order)
  (params.serverGodowns || []).forEach((g) => {
    if (!g) return;
    const code = g.code || g.id || g.name;
    addGodown(code, g.name, g.location);
  });

  // 2. Company configured godowns (localStorage + PRECONFIGURED_COMPANIES)
  (params.companyGodownCodes || []).forEach((code) => {
    addGodown(code);
  });

  // 3. Preconfigured company baseline godowns (never lost even if server/localStorage has only a partial subset)
  (params.defaultGodownCodes || []).forEach((code) => {
    addGodown(code);
  });

  // 4. Godown keys present on products
  (params.products || []).forEach((p) => {
    if (!p?.godownStocks || typeof p.godownStocks !== "object") return;
    Object.keys(p.godownStocks).forEach((gKey) => {
      addGodown(gKey);
    });
  });

  // 5. Godown keys present in entries
  (params.entries || []).forEach((e) => {
    if (!e) return;
    if (Array.isArray(e.items) && e.items.length > 0) {
      e.items.forEach((it) => {
        if (it?.godown) addGodown(it.godown);
      });
    } else if (e.godown) {
      addGodown(e.godown);
    }
  });

  // 6. Godown keys present in saved closing stock records
  (params.closingRecords || []).forEach((rec) => {
    if (!rec) return;
    if (rec.godownId && rec.godownId.toLowerCase() !== "all") {
      addGodown(rec.godownId);
    }
    if (Array.isArray(rec.items)) {
      rec.items.forEach((it) => {
        if (it?.godownBreakdown && typeof it.godownBreakdown === "object") {
          Object.keys(it.godownBreakdown).forEach((gKey) => addGodown(gKey));
        }
      });
    }
  });

  return Array.from(map.values());
}

/**
 * Matches a product's stock in a specific godown (case-insensitive, stripping "Godown " prefix).
 */
export function getProductStockForGodown(
  product: Product | null | undefined,
  selectedGodown: string
): number {
  if (!product) return 0;
  const gStocks = product.godownStocks && typeof product.godownStocks === "object" ? product.godownStocks : {};

  if (!selectedGodown || selectedGodown === "all") {
    if (typeof product.stock === "number" && Number.isFinite(product.stock)) {
      return product.stock;
    }
    return Object.values(gStocks).reduce((sum, v) => sum + (Number(v) || 0), 0);
  }

  const target = normalizePhysicalGodownCode(selectedGodown);
  if (!target) return 0;

  let total = 0;
  let matched = false;
  for (const [k, v] of Object.entries(gStocks)) {
    if (normalizePhysicalGodownCode(k) === target) {
      total += Number(v) || 0;
      matched = true;
    }
  }
  return matched ? total : 0;
}

/**
 * Returns the complete stock breakdown across ALL godowns for a product.
 */
export function getProductGodownBreakdown(
  product: Product | null | undefined,
  allGodowns: PhysicalGodownInfo[]
): ProductGodownStockEntry[] {
  if (!product) return [];
  return allGodowns.map((g) => ({
    code: g.code,
    name: g.name,
    qty: getProductStockForGodown(product, g.code),
  }));
}

/**
 * Computes totals (units, stock value, stocked item count) for every godown.
 */
export function computeGodownOverviewMetrics(
  products: Product[],
  allGodowns: PhysicalGodownInfo[]
): GodownOverviewMetric[] {
  return allGodowns.map((g) => {
    let totalQty = 0;
    let totalValue = 0;
    let stockedItemsCount = 0;

    (products || []).forEach((p) => {
      if (!p) return;
      const qty = getProductStockForGodown(p, g.code);
      if (qty > 0) stockedItemsCount += 1;
      totalQty += qty;
      totalValue += qty * (Number(p.buyPrice) || 0);
    });

    return {
      code: g.code,
      name: g.name,
      totalQty,
      totalValue,
      stockedItemsCount,
    };
  });
}

/**
 * Resolves saved expiry dates from posted closing stock snapshots for a given
 * product, date, and godown scope:
 * - Same-date lookup prefers exact godown match; when viewing "all", aggregates
 *   godown-specific expiries (earliest first); when viewing a single godown,
 *   falls back to an "all" snapshot saved on that same date.
 * - Prior-date carry-forward looks at the most recent closing snapshot strictly
 *   before `selectedDate` (so skipping a day/weekend never drops expiry dates).
 */
export function resolveClosingSavedExpiries(params: {
  closingRecords?: ClosingStockRecordLike[];
  productId: string;
  selectedDate: string;
  selectedGodown: string;
  activeCompanyId?: string;
}): {
  savedExpiryDate: string;
  savedExpiryDates: string[];
  prevSavedExpiryDate: string;
  prevSavedExpiryDates: string[];
  savedCrossGodownExpiries: string[];
} {
  const records = (params.closingRecords || []).filter((r) => {
    if (!r || !r.date || !Array.isArray(r.items)) return false;
    if (
      params.activeCompanyId &&
      params.activeCompanyId !== "all" &&
      r.companyId &&
      r.companyId !== "all" &&
      r.companyId !== params.activeCompanyId
    ) {
      return false;
    }
    return true;
  });

  const targetGodown =
    !params.selectedGodown || params.selectedGodown === "all"
      ? "all"
      : normalizePhysicalGodownCode(params.selectedGodown);

  const normRecGodown = (g?: string) =>
    !g || g.toLowerCase() === "all" ? "all" : normalizePhysicalGodownCode(g);

  const findExpiryInRecordsForDate = (
    dateRecords: ClosingStockRecordLike[]
  ): { primary: string; primaryList: string[]; allDates: string[] } => {
    const exactMatchDates: string[] = [];
    const allGodownRecordDates: string[] = [];
    const specificGodownDates: string[] = [];

    dateRecords.forEach((r) => {
      const it = r.items?.find((i) => i && i.productId === params.productId);
      if (!it) return;
      const itemDates = normalizeExpiryDateList([
        ...(Array.isArray(it.expiryDates) ? it.expiryDates : []),
        it.expiryDate,
      ]);
      if (itemDates.length === 0) return;
      const rg = normRecGodown(r.godownId);
      if (rg === targetGodown) {
        exactMatchDates.push(...itemDates);
      }
      if (rg === "all") {
        allGodownRecordDates.push(...itemDates);
      } else {
        specificGodownDates.push(...itemDates);
      }
    });

    const exactSorted = normalizeExpiryDateList(exactMatchDates);
    const allGodownSorted = normalizeExpiryDateList(allGodownRecordDates);
    const specificSorted = normalizeExpiryDateList(specificGodownDates);
    const combined = normalizeExpiryDateList([
      ...exactSorted,
      ...allGodownSorted,
      ...specificSorted,
    ]);

    if (exactSorted.length > 0) {
      return { primary: exactSorted[0], primaryList: exactSorted, allDates: combined };
    }
    if (targetGodown === "all" && specificSorted.length > 0) {
      return { primary: specificSorted[0], primaryList: specificSorted, allDates: combined };
    }
    if (targetGodown !== "all" && allGodownSorted.length > 0) {
      return { primary: allGodownSorted[0], primaryList: allGodownSorted, allDates: combined };
    }
    return { primary: "", primaryList: [], allDates: combined };
  };

  const sameDayRecords = records.filter((r) => r.date === params.selectedDate);
  const sameDay = findExpiryInRecordsForDate(sameDayRecords);

  // Carry-forward from the most recent prior date strictly before selectedDate
  const priorDates = Array.from(
    new Set(records.filter((r) => r.date < params.selectedDate).map((r) => r.date))
  ).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));

  let prevSavedExpiryDate = "";
  let prevSavedExpiryDates: string[] = [];
  for (const priorDate of priorDates) {
    const priorRes = findExpiryInRecordsForDate(records.filter((r) => r.date === priorDate));
    if (priorRes.primary) {
      prevSavedExpiryDate = priorRes.primary;
      prevSavedExpiryDates = priorRes.primaryList;
      break;
    }
  }

  return {
    savedExpiryDate: sameDay.primary,
    savedExpiryDates: sameDay.primaryList,
    prevSavedExpiryDate,
    prevSavedExpiryDates,
    savedCrossGodownExpiries: sameDay.allDates,
  };
}

/**
 * Resolves the real recorded batch expiry dates (earliest-first) for a product
 * and optional godown from inward stock entries, plus manual/saved overrides
 * (including multiple expiry date slots per product).
 */
export function resolveProductExpiryInfo(params: {
  productId: string;
  selectedGodown: string;
  entries?: StockEntry[];
  manualExpiryDate?: string;
  manualExpiryDates?: string[];
  hasManualOverride?: boolean;
  savedExpiryDate?: string;
  savedExpiryDates?: string[];
  prevSavedExpiryDate?: string;
  prevSavedExpiryDates?: string[];
  extraBatchExpiries?: string[];
}): ResolvedExpiryInfo {
  const targetGodown =
    params.selectedGodown && params.selectedGodown !== "all"
      ? normalizePhysicalGodownCode(params.selectedGodown)
      : "";

  const godownSpecificSet = new Set<string>();
  const anyGodownSet = new Set<string>();

  (params.entries || []).forEach((e) => {
    if (!e || e.type !== "in") return;
    const sub = String(e.subType || "").toLowerCase();
    if (sub === "purchase_order" || sub === "quotation") return;

    const extraExpiries = Array.isArray((e as any).expiryDates) ? ((e as any).expiryDates as string[]) : [];

    if (Array.isArray(e.items) && e.items.length > 0) {
      e.items.forEach((it) => {
        if (!it || it.productId !== params.productId) return;
        const itemDates = normalizeExpiryDateList([
          it.expiryDate,
          e.expiryDate,
          ...(Array.isArray((it as any).expiryDates) ? (it as any).expiryDates : []),
          ...extraExpiries,
        ]);
        itemDates.forEach((iso) => {
          anyGodownSet.add(iso);
          if (!targetGodown || normalizePhysicalGodownCode(it.godown || e.godown) === targetGodown) {
            godownSpecificSet.add(iso);
          }
        });
      });
    } else if (e.productId === params.productId) {
      const entryDates = normalizeExpiryDateList([e.expiryDate, ...extraExpiries]);
      entryDates.forEach((iso) => {
        anyGodownSet.add(iso);
        if (!targetGodown || normalizePhysicalGodownCode(e.godown) === targetGodown) {
          godownSpecificSet.add(iso);
        }
      });
    }
  });

  const mergedBatchSet = new Set<string>(
    godownSpecificSet.size > 0 ? godownSpecificSet : anyGodownSet
  );
  (params.extraBatchExpiries || []).forEach((d) => {
    const iso = normalizeExpiryToISO(d);
    if (iso) mergedBatchSet.add(iso);
  });
  const batchExpiries = Array.from(mergedBatchSet).sort();

  if (params.hasManualOverride) {
    if (Array.isArray(params.manualExpiryDates)) {
      const rawSlots = params.manualExpiryDates.map((d) => normalizeExpiryToISO(d));
      const displayExpirySlots = rawSlots.length > 0 ? rawSlots : [""];
      const expiryDates = normalizeExpiryDateList(rawSlots);
      const merged = normalizeExpiryDateList([...batchExpiries, ...expiryDates]);
      return {
        expiryDate: expiryDates[0] || "",
        expiryDates,
        displayExpirySlots,
        batchExpiries: merged,
        source: "manual",
      };
    }
    const norm = normalizeExpiryToISO(params.manualExpiryDate);
    const expiryDates = norm ? [norm] : [];
    return {
      expiryDate: norm,
      expiryDates,
      displayExpirySlots: [norm],
      batchExpiries,
      source: "manual",
    };
  }

  const savedList = normalizeExpiryDateList([
    ...(Array.isArray(params.savedExpiryDates) ? params.savedExpiryDates : []),
    params.savedExpiryDate,
  ]);
  if (savedList.length > 0) {
    const merged = normalizeExpiryDateList([...batchExpiries, ...savedList]);
    return {
      expiryDate: savedList[0],
      expiryDates: savedList,
      displayExpirySlots: savedList,
      batchExpiries: merged,
      source: "saved",
    };
  }

  if (batchExpiries.length > 0) {
    return {
      expiryDate: batchExpiries[0],
      expiryDates: batchExpiries,
      displayExpirySlots: batchExpiries,
      batchExpiries,
      source: "batch",
    };
  }

  const prevList = normalizeExpiryDateList([
    ...(Array.isArray(params.prevSavedExpiryDates) ? params.prevSavedExpiryDates : []),
    params.prevSavedExpiryDate,
  ]);
  if (prevList.length > 0) {
    return {
      expiryDate: prevList[0],
      expiryDates: prevList,
      displayExpirySlots: prevList,
      batchExpiries: prevList,
      source: "carried",
    };
  }

  return {
    expiryDate: "",
    expiryDates: [],
    displayExpirySlots: [""],
    batchExpiries: [],
    source: "none",
  };
}

/**
 * Evaluates expiry status relative to a YYYY-MM-DD reference date (defaults to local today).
 */
export function getExpiryBadgeStatus(
  expiryDate?: string | null,
  referenceDate?: string | null
): ExpiryBadgeStatus {
  const expIso = normalizeExpiryToISO(expiryDate);
  if (!expIso) {
    return { status: "none", label: "No expiry set", daysRemaining: null };
  }

  const refIso =
    normalizeExpiryToISO(referenceDate) ||
    (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    })();

  const [ey, em, ed] = expIso.split("-").map(Number);
  const [ry, rm, rd] = refIso.split("-").map(Number);
  const expUtc = Date.UTC(ey, em - 1, ed);
  const refUtc = Date.UTC(ry, rm - 1, rd);
  const daysRemaining = Math.round((expUtc - refUtc) / (1000 * 60 * 60 * 24));

  if (daysRemaining < 0) {
    return {
      status: "expired",
      label: `Expired (${Math.abs(daysRemaining)}d ago)`,
      daysRemaining,
    };
  }
  if (daysRemaining === 0) {
    return {
      status: "expired",
      label: "Expires today",
      daysRemaining: 0,
    };
  }
  if (daysRemaining <= 30) {
    return {
      status: "soon",
      label: `Expiring in ${daysRemaining}d`,
      daysRemaining,
    };
  }
  return {
    status: "ok",
    label: `${daysRemaining}d left`,
    daysRemaining,
  };
}
