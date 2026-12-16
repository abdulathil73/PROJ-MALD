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
  prevSavedExpiryDate: string;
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
  ): { primary: string; allDates: string[] } => {
    const exactMatchDates: string[] = [];
    const allGodownRecordDates: string[] = [];
    const specificGodownDates: string[] = [];

    dateRecords.forEach((r) => {
      const it = r.items?.find((i) => i && i.productId === params.productId);
      if (!it) return;
      const iso = normalizeExpiryToISO(it.expiryDate);
      if (!iso) return;
      const rg = normRecGodown(r.godownId);
      if (rg === targetGodown) {
        exactMatchDates.push(iso);
      }
      if (rg === "all") {
        allGodownRecordDates.push(iso);
      } else {
        specificGodownDates.push(iso);
      }
    });

    const combined = Array.from(
      new Set([...exactMatchDates, ...allGodownRecordDates, ...specificGodownDates])
    ).sort();

    if (exactMatchDates.length > 0) {
      return { primary: exactMatchDates.sort()[0], allDates: combined };
    }
    if (targetGodown === "all" && specificGodownDates.length > 0) {
      return { primary: specificGodownDates.sort()[0], allDates: combined };
    }
    if (targetGodown !== "all" && allGodownRecordDates.length > 0) {
      return { primary: allGodownRecordDates.sort()[0], allDates: combined };
    }
    return { primary: "", allDates: combined };
  };

  const sameDayRecords = records.filter((r) => r.date === params.selectedDate);
  const sameDay = findExpiryInRecordsForDate(sameDayRecords);

  // Carry-forward from the most recent prior date strictly before selectedDate
  const priorDates = Array.from(
    new Set(records.filter((r) => r.date < params.selectedDate).map((r) => r.date))
  ).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));

  let prevSavedExpiryDate = "";
  for (const priorDate of priorDates) {
    const priorRes = findExpiryInRecordsForDate(records.filter((r) => r.date === priorDate));
    if (priorRes.primary) {
      prevSavedExpiryDate = priorRes.primary;
      break;
    }
  }

  return {
    savedExpiryDate: sameDay.primary,
    prevSavedExpiryDate,
    savedCrossGodownExpiries: sameDay.allDates,
  };
}

/**
 * Resolves the real recorded batch expiry dates (earliest-first) for a product
 * and optional godown from inward stock entries, plus manual/saved overrides.
 */
export function resolveProductExpiryInfo(params: {
  productId: string;
  selectedGodown: string;
  entries?: StockEntry[];
  manualExpiryDate?: string;
  hasManualOverride?: boolean;
  savedExpiryDate?: string;
  prevSavedExpiryDate?: string;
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

    if (Array.isArray(e.items) && e.items.length > 0) {
      e.items.forEach((it) => {
        if (!it || it.productId !== params.productId) return;
        const iso = normalizeExpiryToISO(it.expiryDate || e.expiryDate);
        if (!iso) return;
        anyGodownSet.add(iso);
        if (!targetGodown || normalizePhysicalGodownCode(it.godown || e.godown) === targetGodown) {
          godownSpecificSet.add(iso);
        }
      });
    } else if (e.productId === params.productId) {
      const iso = normalizeExpiryToISO(e.expiryDate);
      if (!iso) return;
      anyGodownSet.add(iso);
      if (!targetGodown || normalizePhysicalGodownCode(e.godown) === targetGodown) {
        godownSpecificSet.add(iso);
      }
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
    return {
      expiryDate: normalizeExpiryToISO(params.manualExpiryDate),
      batchExpiries,
      source: "manual",
    };
  }

  const savedNorm = normalizeExpiryToISO(params.savedExpiryDate);
  if (savedNorm) {
    return {
      expiryDate: savedNorm,
      batchExpiries,
      source: "saved",
    };
  }

  if (batchExpiries.length > 0) {
    return {
      expiryDate: batchExpiries[0],
      batchExpiries,
      source: "batch",
    };
  }

  const prevNorm = normalizeExpiryToISO(params.prevSavedExpiryDate);
  if (prevNorm) {
    return {
      expiryDate: prevNorm,
      batchExpiries,
      source: "carried",
    };
  }

  return {
    expiryDate: "",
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
