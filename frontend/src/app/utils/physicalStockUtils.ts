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

export interface SystemStockIndex {
  byProductTotal: Map<string, number>;
  byProductGodown: Map<string, Map<string, number>>;
  inByProductGodown: Map<string, Map<string, number>>;
  outByProductGodown: Map<string, Map<string, number>>;
}

/**
 * Computes System Stock purely from Purchase & Sales inward/outward stock movements
 * (Purchase Bills, delivered/standalone GRNs, Sales Bills, standalone Delivery Notes,
 * Credit/Debit Note returns, and Stock Transfers) up to `asOfDate`.
 *
 * Strictly EXCLUDES direct Physical Stock entries (`physical_adjustment` / `physical_stock`)
 * as well as non-stock documents (`quotation`, `purchase_order`, `logistics`) and cancelled records,
 * and deduplicates auto-generated GRN/DN pairs against their linked bills.
 */
export function computeSystemStockIndex(
  entries?: StockEntry[] | null,
  asOfDate?: string | null
): SystemStockIndex {
  const byProductTotal = new Map<string, number>();
  const byProductGodown = new Map<string, Map<string, number>>();
  const inByProductGodown = new Map<string, Map<string, number>>();
  const outByProductGodown = new Map<string, Map<string, number>>();

  const list = Array.isArray(entries) ? entries : [];
  const cutoffIso = normalizeExpiryToISO(asOfDate);

  // Collect direct bill invoice numbers and standalone GRN/DN billed invoice references for deduplication
  const billInvoiceNos = new Set<string>();
  const billedByStandaloneDoc = new Set<string>();

  for (const e of list) {
    if (!e) continue;
    const anyE = e as any;
    if (anyE.isCancelled || String(anyE.quotationStatus || "").toLowerCase() === "cancelled") continue;
    const sub = String(e.subType || "").toLowerCase().trim();
    const inv = String(e.invoiceNo || "").trim().toUpperCase();
    const note = String(e.note || "").toLowerCase();
    const idStr = String(e.id || "").toLowerCase();

    const isAutoDoc =
      idStr.startsWith("entry_grn_") ||
      idStr.startsWith("entry_dn_") ||
      note.includes("auto-generated delivery note") ||
      note.includes("auto-generated goods receipt note");

    const isGRN = sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn";
    const isDN = sub === "delivery_note" || sub === "sales-delivery" || sub === "dn";
    const isBilling = sub === "billing" || sub === "purchase" || sub === "sales" || !sub;

    if (isBilling && inv) {
      billInvoiceNos.add(inv);
    }
    if ((isGRN || isDN) && !isAutoDoc && e.billedInvoiceNo) {
      billedByStandaloneDoc.add(String(e.billedInvoiceNo).trim().toUpperCase());
    }
  }

  const applyDelta = (productId: string, rawGodown: string | undefined, delta: number) => {
    if (!productId || !Number.isFinite(delta) || Math.abs(delta) < 1e-9) return;
    byProductTotal.set(productId, roundPhysicalQty((byProductTotal.get(productId) || 0) + delta));

    const gCode = normalizePhysicalGodownCode(rawGodown);
    if (!gCode || gCode === "ALL") return;

    let gMap = byProductGodown.get(productId);
    if (!gMap) {
      gMap = new Map<string, number>();
      byProductGodown.set(productId, gMap);
    }
    gMap.set(gCode, roundPhysicalQty((gMap.get(gCode) || 0) + delta));

    const targetMap = delta > 0 ? inByProductGodown : outByProductGodown;
    let dirMap = targetMap.get(productId);
    if (!dirMap) {
      dirMap = new Map<string, number>();
      targetMap.set(productId, dirMap);
    }
    dirMap.set(gCode, roundPhysicalQty((dirMap.get(gCode) || 0) + Math.abs(delta)));
  };

  for (const e of list) {
    if (!e) continue;
    const anyE = e as any;
    if (anyE.isCancelled || String(anyE.quotationStatus || "").toLowerCase() === "cancelled") continue;

    // Date filter (include entries on or before asOfDate)
    const entryIso = normalizeExpiryToISO(e.date);
    if (cutoffIso && entryIso && entryIso > cutoffIso) continue;

    const sub = String(e.subType || "").toLowerCase().trim();
    const invUpper = String(e.invoiceNo || "").trim().toUpperCase();
    const idStr = String(e.id || "").trim().toLowerCase();
    const note = String(e.note || "").toLowerCase();

    // Strictly exclude direct Physical Stock adjustments and non-stock documents
    if (
      sub === "physical_adjustment" ||
      sub === "physical_stock" ||
      idStr.startsWith("phys_adj_") ||
      invUpper.startsWith("PHY-")
    ) {
      continue;
    }
    if (
      sub === "quotation" ||
      sub === "sales-quotation" ||
      sub === "purchase_order" ||
      sub === "po" ||
      sub === "logistics" ||
      invUpper.startsWith("QTN") ||
      invUpper.startsWith("PO-") ||
      invUpper.startsWith("LOG")
    ) {
      continue;
    }

    const isGRN = sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn";
    const isDN = sub === "delivery_note" || sub === "sales-delivery" || sub === "dn";
    const isBilling = sub === "billing" || sub === "purchase" || sub === "sales" || !sub;

    // Skip auto-generated GRN / DN duplicates when their parent Purchase / Sales Bill exists
    const isAutoDoc =
      idStr.startsWith("entry_grn_") ||
      idStr.startsWith("entry_dn_") ||
      note.includes("auto-generated delivery note") ||
      note.includes("auto-generated goods receipt note");
    if (isAutoDoc) {
      const baseInv = invUpper.startsWith("DN-")
        ? invUpper.slice(3)
        : invUpper.startsWith("GRN-")
        ? invUpper.slice(4)
        : "";
      if (!baseInv || billInvoiceNos.has(baseInv)) {
        continue;
      }
    }

    // Skip Purchase / Sales Bill if it was pulled from a standalone GRN / Delivery Note (already counted by the GRN/DN)
    if (isBilling) {
      if (
        anyE.deliveryNoteNo ||
        anyE.grnNo ||
        anyE.pulledGrnId ||
        anyE.isFromGrn ||
        (invUpper && billedByStandaloneDoc.has(invUpper))
      ) {
        continue;
      }
    }

    const items =
      Array.isArray(e.items) && e.items.length > 0
        ? e.items
        : e.productId
        ? [{ productId: e.productId, godown: e.godown, quantity: e.quantity || 0 }]
        : [];

    if (sub === "stock_transfer" || sub === "transfer") {
      const hasExplicitLegs =
        anyE.sourceDeliveryStatus !== undefined || anyE.destinationReceiveStatus !== undefined;
      const srcDelivered = hasExplicitLegs ? anyE.sourceDeliveryStatus === "delivered" : true;
      const dstReceived = hasExplicitLegs ? anyE.destinationReceiveStatus === "received" : true;
      for (const it of items as any[]) {
        if (!it?.productId) continue;
        const qty = Math.max(0, Number(it.quantity) || 0);
        if (qty <= 0) continue;
        const targetG = it.targetGodown || anyE.targetGodown;
        if (targetG) {
          const fromG = it.godown || anyE.fromGodown || e.godown;
          if (srcDelivered) applyDelta(it.productId, fromG, -qty);
          if (dstReceived) applyDelta(it.productId, targetG, qty);
        } else {
          const coeff = e.type === "in" ? 1 : -1;
          if ((coeff < 0 && srcDelivered) || (coeff > 0 && dstReceived)) {
            applyDelta(it.productId, it.godown || e.godown, qty * coeff);
          }
        }
      }
      continue;
    }

    const coeff = e.type === "in" ? 1 : -1;
    for (const it of items as any[]) {
      if (!it?.productId) continue;
      const qty = Math.max(0, Number(it.quantity) || 0);
      if (qty <= 0) continue;
      applyDelta(it.productId, it.godown || e.godown, qty * coeff);
    }
  }

  return {
    byProductTotal,
    byProductGodown,
    inByProductGodown,
    outByProductGodown,
  };
}

/**
 * Reads System Stock (Purchase/Sales inward minus outward) for a specific product & godown (or "all").
 */
export function getSystemStockForProduct(
  index: SystemStockIndex,
  productId: string,
  selectedGodown: string
): number {
  if (!productId) return 0;
  if (!selectedGodown || selectedGodown.toLowerCase() === "all") {
    return roundPhysicalQty(index.byProductTotal.get(productId) || 0);
  }
  const norm = normalizePhysicalGodownCode(selectedGodown);
  if (!norm || norm === "ALL") {
    return roundPhysicalQty(index.byProductTotal.get(productId) || 0);
  }
  return roundPhysicalQty(index.byProductGodown.get(productId)?.get(norm) || 0);
}

/**
 * Resolves a product row's Opening stock from a same-day closing record item:
 * - Draft items (saved via Enter before Post closing) keep their pre-post `openingStock`.
 * - Posted items reflect the posted quantity (`openingStock` when set, or `physicalClosing`
 *   for legacy posted snapshots created before opening-update was added).
 */
export function resolveSameDayItemOpeningStock(item: {
  openingStock?: number;
  physicalClosing?: number;
  isDraft?: boolean;
}): number {
  if (item.isDraft === true) {
    return typeof item.openingStock === "number" ? item.openingStock : 0;
  }
  if (typeof item.openingStock === "number" && item.openingStock > 0) {
    return item.openingStock;
  }
  if (typeof item.physicalClosing === "number") {
    return item.physicalClosing;
  }
  return typeof item.openingStock === "number" ? item.openingStock : 0;
}

export interface ResolvedAdditivePhysicalEntry {
  hasPendingEntry: boolean;
  /** Number to display in the Physical closing input box (null => empty box) */
  inputPhysicalQty: number | null;
  /** Number to display in the Unit Qty input box (null => empty box or inactive) */
  inputUnitQty: number | null;
  /** Base-unit qty entered by user that will be ADDED to stock & physical stock on Post closing */
  pendingAddQty: number;
  /** Already posted/stored physical stock prior to this pending entry */
  storedPhysicalStock: number;
  /** Total physical stock (storedPhysicalStock + pendingAddQty) */
  totalPhysicalStock: number;
  isUnitQtyActive: boolean;
  packMultiplier: number | null;
  packSpec: string | null;
}

/**
 * Resolves additive Physical Stock entry inputs so that:
 * - Unit Qty and Physical closing boxes start EMPTY (null) when no pending entry is typed/drafted.
 * - Entering a value (e.g. 20+20 -> 40, or Unit Qty 100+50 -> 150) adds onto `storedPhysicalStock`.
 * - Once posted (`isDraft: false` & override cleared), both input boxes clear back to EMPTY while
 *   the accumulated value remains stored as `storedPhysicalStock` (Physical stock).
 */
export function resolveAdditivePhysicalEntry(params: {
  storedPhysicalStock: number;
  packInfo: PackDimensionMultiplier | null;
  override?: PhysicalClosingQtyOverride;
  savedItem?: {
    physicalClosing?: number;
    enteredPhysicalQty?: number;
    unitQty?: number | null;
    pendingAddQty?: number;
    basePhysicalStock?: number;
    isDraft?: boolean;
  } | null;
}): ResolvedAdditivePhysicalEntry {
  const { packInfo, override, savedItem } = params;
  const storedPhysicalStock = Math.max(0, roundPhysicalQty(Number(params.storedPhysicalStock) || 0));
  const isUnitQtyActive = Boolean(packInfo);
  const packMultiplier = packInfo ? packInfo.multiplier : null;
  const packSpec = packInfo ? packInfo.spec : null;

  if (override !== undefined) {
    const resolved = resolvePhysicalClosingQuantities({
      expectedClosing: 0,
      packInfo,
      override,
    });
    const pendingAddQty = Math.max(0, roundPhysicalQty(resolved.effectivePhysicalClosing));
    if (pendingAddQty <= 0) {
      return {
        hasPendingEntry: false,
        inputPhysicalQty: null,
        inputUnitQty: null,
        pendingAddQty: 0,
        storedPhysicalStock,
        totalPhysicalStock: storedPhysicalStock,
        isUnitQtyActive,
        packMultiplier,
        packSpec,
      };
    }
    return {
      hasPendingEntry: true,
      inputPhysicalQty: resolved.enteredPhysicalQty,
      inputUnitQty: isUnitQtyActive ? resolved.unitQty : null,
      pendingAddQty,
      storedPhysicalStock,
      totalPhysicalStock: roundPhysicalQty(storedPhysicalStock + pendingAddQty),
      isUnitQtyActive,
      packMultiplier,
      packSpec,
    };
  }

  // Restore unposted draft entry across reloads (before Post closing is clicked)
  if (savedItem?.isDraft === true) {
    const draftBase =
      typeof savedItem.basePhysicalStock === "number"
        ? Math.max(0, roundPhysicalQty(savedItem.basePhysicalStock))
        : storedPhysicalStock;
    const rawDraftAdd =
      typeof savedItem.pendingAddQty === "number"
        ? savedItem.pendingAddQty
        : typeof savedItem.physicalClosing === "number"
        ? savedItem.physicalClosing - draftBase
        : 0;
    const pendingAddQty = Math.max(0, roundPhysicalQty(rawDraftAdd));
    if (pendingAddQty > 0) {
      if (packInfo) {
        const inputUnitQty =
          typeof savedItem.unitQty === "number" && savedItem.unitQty > 0
            ? roundPhysicalQty(savedItem.unitQty)
            : pendingAddQty;
        const inputPhysicalQty =
          typeof savedItem.enteredPhysicalQty === "number" && savedItem.enteredPhysicalQty > 0
            ? roundPhysicalQty(savedItem.enteredPhysicalQty)
            : roundPhysicalQty(inputUnitQty / packInfo.multiplier);
        return {
          hasPendingEntry: true,
          inputPhysicalQty,
          inputUnitQty,
          pendingAddQty,
          storedPhysicalStock,
          totalPhysicalStock: roundPhysicalQty(storedPhysicalStock + pendingAddQty),
          isUnitQtyActive: true,
          packMultiplier: packInfo.multiplier,
          packSpec: packInfo.spec,
        };
      }
      return {
        hasPendingEntry: true,
        inputPhysicalQty: pendingAddQty,
        inputUnitQty: null,
        pendingAddQty,
        storedPhysicalStock,
        totalPhysicalStock: roundPhysicalQty(storedPhysicalStock + pendingAddQty),
        isUnitQtyActive: false,
        packMultiplier: null,
        packSpec: null,
      };
    }
  }

  // Posted or untouched row: inputs stay EMPTY, showing stored Physical stock
  return {
    hasPendingEntry: false,
    inputPhysicalQty: null,
    inputUnitQty: null,
    pendingAddQty: 0,
    storedPhysicalStock,
    totalPhysicalStock: storedPhysicalStock,
    isUnitQtyActive,
    packMultiplier,
    packSpec,
  };
}

export type PhysicalBatchFocusStep =
  | { kind: "unit"; batchIndex: number }
  | { kind: "physical"; batchIndex: number }
  | { kind: "expiry"; batchIndex: number }
  | { kind: "commit_and_product" };

/**
 * Batch-aware Enter-key focus flow for Physical Stock when a product has 1 or more
 * paired (Unit Qty, Physical closing, Expiry Date) batch rows:
 *   Product -> Batch 0: Unit Qty (if active) -> Physical closing -> Expiry Date
 *           -> Batch 1: Unit Qty (if active) -> Physical closing -> Expiry Date
 *           -> ... -> Save draft & return to Product.
 */
export function getNextPhysicalBatchFocusStep(params: {
  current: "product" | "unit" | "physical" | "expiry";
  isUnitQtyActive: boolean;
  batchIndex?: number;
  batchCount?: number;
}): PhysicalBatchFocusStep {
  const { current, isUnitQtyActive, batchIndex = 0, batchCount = 1 } = params;
  if (current === "product") {
    return isUnitQtyActive
      ? { kind: "unit", batchIndex: 0 }
      : { kind: "physical", batchIndex: 0 };
  }
  if (current === "unit") {
    return { kind: "physical", batchIndex };
  }
  if (current === "physical") {
    return { kind: "expiry", batchIndex };
  }
  const totalBatches = Math.max(1, batchCount);
  if (batchIndex + 1 < totalBatches) {
    return isUnitQtyActive
      ? { kind: "unit", batchIndex: batchIndex + 1 }
      : { kind: "physical", batchIndex: batchIndex + 1 };
  }
  return { kind: "commit_and_product" };
}

export interface PhysicalExpiryBatchSaved {
  expiryDate?: string;
  enteredPhysicalQty?: number;
  unitQty?: number | null;
  effectiveQty?: number;
}

export interface ResolvedPhysicalBatchSlot {
  index: number;
  expiryDate: string;
  inputPhysicalQty: number | null;
  inputUnitQty: number | null;
  effectiveQty: number;
  hasQtyEntry: boolean;
}

export interface ResolvedAdditivePhysicalBatches {
  batches: ResolvedPhysicalBatchSlot[];
  hasPendingEntry: boolean;
  totalEnteredPhysicalQty: number;
  totalInputUnitQty: number | null;
  totalPendingAddQty: number;
  storedPhysicalStock: number;
  totalPhysicalStock: number;
  isUnitQtyActive: boolean;
  packMultiplier: number | null;
  packSpec: string | null;
}

/**
 * Resolves paired (Unit Qty, Physical closing, Expiry Date) batch rows for a product.
 * Clicking "+" to add a new expiry date creates a new batch row with its own blank
 * Unit Qty and Physical closing boxes, while summing all batches into `totalPendingAddQty`
 * and `totalPhysicalStock = storedPhysicalStock + totalPendingAddQty`.
 */
export function resolveAdditivePhysicalBatches(params: {
  storedPhysicalStock: number;
  packInfo: PackDimensionMultiplier | null;
  displayExpirySlots: string[];
  hasManualExpiryOverride?: boolean;
  batchQtyOverrides?: Record<number, PhysicalClosingQtyOverride | null>;
  savedItem?: {
    physicalClosing?: number;
    enteredPhysicalQty?: number;
    unitQty?: number | null;
    pendingAddQty?: number;
    basePhysicalStock?: number;
    isDraft?: boolean;
    expiryBatches?: PhysicalExpiryBatchSaved[];
  } | null;
}): ResolvedAdditivePhysicalBatches {
  const { packInfo, batchQtyOverrides, savedItem, hasManualExpiryOverride } = params;
  const storedPhysicalStock = Math.max(0, roundPhysicalQty(Number(params.storedPhysicalStock) || 0));
  const isUnitQtyActive = Boolean(packInfo);
  const packMultiplier = packInfo ? packInfo.multiplier : null;
  const packSpec = packInfo ? packInfo.spec : null;

  const isDraft = savedItem?.isDraft === true;
  const savedDraftBatches =
    isDraft && Array.isArray(savedItem?.expiryBatches) && savedItem.expiryBatches.length > 0
      ? savedItem.expiryBatches
      : null;

  const baseSlots =
    Array.isArray(params.displayExpirySlots) && params.displayExpirySlots.length > 0
      ? params.displayExpirySlots
      : [""];
  const overrideIndices = batchQtyOverrides ? Object.keys(batchQtyOverrides).map(Number).filter(Number.isFinite) : [];
  const maxOverrideLen = overrideIndices.length > 0 ? Math.max(...overrideIndices) + 1 : 0;

  // When the user explicitly added/removed expiry rows in this session, their live slots are authoritative.
  // Otherwise, on reload of an unposted multi-batch draft, preserve savedDraftBatches' exact slot order so
  // each batch's expiry date stays paired 1-to-1 with its saved Unit Qty / Physical closing (even if unsorted).
  const useSavedDraftOrder = !hasManualExpiryOverride && Boolean(savedDraftBatches);
  const slotCount = hasManualExpiryOverride
    ? Math.max(1, baseSlots.length)
    : Math.max(
        1,
        useSavedDraftOrder ? savedDraftBatches!.length : baseSlots.length,
        maxOverrideLen
      );

  // Legacy single-slot draft fallback (pre-multi-batch draft records in DB)
  const legacySlot0 =
    isDraft && !savedDraftBatches
      ? resolveAdditivePhysicalEntry({
          storedPhysicalStock,
          packInfo,
          savedItem,
        })
      : null;

  const batches: ResolvedPhysicalBatchSlot[] = [];

  for (let idx = 0; idx < slotCount; idx++) {
    const expiryDate = useSavedDraftOrder
      ? normalizeExpiryToISO(savedDraftBatches?.[idx]?.expiryDate) || ""
      : idx < baseSlots.length
      ? baseSlots[idx] || ""
      : normalizeExpiryToISO(savedDraftBatches?.[idx]?.expiryDate) || "";

    const hasExplicitOverride =
      Boolean(batchQtyOverrides) && Object.prototype.hasOwnProperty.call(batchQtyOverrides, idx);
    const slotOverride = hasExplicitOverride ? batchQtyOverrides![idx] : undefined;

    if (hasExplicitOverride) {
      if (!slotOverride || slotOverride.value <= 0) {
        batches.push({
          index: idx,
          expiryDate,
          inputPhysicalQty: null,
          inputUnitQty: null,
          effectiveQty: 0,
          hasQtyEntry: false,
        });
      } else {
        const res = resolvePhysicalClosingQuantities({
          expectedClosing: 0,
          packInfo,
          override: slotOverride,
        });
        const eff = Math.max(0, roundPhysicalQty(res.effectivePhysicalClosing));
        batches.push({
          index: idx,
          expiryDate,
          inputPhysicalQty: eff > 0 ? res.enteredPhysicalQty : null,
          inputUnitQty: isUnitQtyActive && eff > 0 ? res.unitQty : null,
          effectiveQty: eff,
          hasQtyEntry: eff > 0,
        });
      }
      continue;
    }

    if (savedDraftBatches && idx < savedDraftBatches.length) {
      const sb = savedDraftBatches[idx];
      const eff = Math.max(0, roundPhysicalQty(Number(sb?.effectiveQty || 0)));
      if (eff > 0) {
        if (packInfo) {
          const uQty =
            typeof sb.unitQty === "number" && sb.unitQty > 0 ? roundPhysicalQty(sb.unitQty) : eff;
          const pQty =
            typeof sb.enteredPhysicalQty === "number" && sb.enteredPhysicalQty > 0
              ? roundPhysicalQty(sb.enteredPhysicalQty)
              : roundPhysicalQty(uQty / packInfo.multiplier);
          batches.push({
            index: idx,
            expiryDate,
            inputPhysicalQty: pQty,
            inputUnitQty: uQty,
            effectiveQty: eff,
            hasQtyEntry: true,
          });
        } else {
          batches.push({
            index: idx,
            expiryDate,
            inputPhysicalQty: eff,
            inputUnitQty: null,
            effectiveQty: eff,
            hasQtyEntry: true,
          });
        }
        continue;
      }
    } else if (legacySlot0 && idx === 0 && legacySlot0.hasPendingEntry) {
      batches.push({
        index: 0,
        expiryDate,
        inputPhysicalQty: legacySlot0.inputPhysicalQty,
        inputUnitQty: legacySlot0.inputUnitQty,
        effectiveQty: legacySlot0.pendingAddQty,
        hasQtyEntry: true,
      });
      continue;
    }

    batches.push({
      index: idx,
      expiryDate,
      inputPhysicalQty: null,
      inputUnitQty: null,
      effectiveQty: 0,
      hasQtyEntry: false,
    });
  }

  const totalPendingAddQty = roundPhysicalQty(
    batches.reduce((sum, b) => sum + b.effectiveQty, 0)
  );
  const totalEnteredPhysicalQty = roundPhysicalQty(
    batches.reduce((sum, b) => sum + (b.inputPhysicalQty ?? 0), 0)
  );
  const totalInputUnitQty = isUnitQtyActive
    ? roundPhysicalQty(batches.reduce((sum, b) => sum + (b.inputUnitQty ?? 0), 0))
    : null;

  return {
    batches,
    hasPendingEntry: totalPendingAddQty > 0,
    totalEnteredPhysicalQty,
    totalInputUnitQty,
    totalPendingAddQty,
    storedPhysicalStock,
    totalPhysicalStock: roundPhysicalQty(storedPhysicalStock + totalPendingAddQty),
    isUnitQtyActive,
    packMultiplier,
    packSpec,
  };
}
