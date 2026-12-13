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

const LEGACY_SINGLE_LETTER_GODOWNS = new Set("ABCDEFGHIJKLMNOPQR".split(""));

export function normalizePhysicalGodownCode(raw?: string | null): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  return s.replace(/^Godown\s+/i, "").trim().toUpperCase();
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
 * products' godownStocks, and stock entries without dropping valid godowns.
 */
export function collectAllPhysicalStockGodowns(params: {
  serverGodowns?: Array<{ id?: string; code?: string; name?: string; location?: string }>;
  companyGodownCodes?: string[];
  products?: Product[];
  entries?: StockEntry[];
  resolveDisplayName?: (code: string) => string;
}): PhysicalGodownInfo[] {
  const map = new Map<string, PhysicalGodownInfo>();

  const addGodown = (rawCode?: string | null, rawName?: string | null, location?: string) => {
    const code = normalizePhysicalGodownCode(rawCode);
    if (!code) return;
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

  // 3. Godown keys present on products
  (params.products || []).forEach((p) => {
    if (!p?.godownStocks || typeof p.godownStocks !== "object") return;
    Object.keys(p.godownStocks).forEach((gKey) => {
      addGodown(gKey);
    });
  });

  // 4. Godown keys present in entries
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

  const batchExpiries = Array.from(
    godownSpecificSet.size > 0 ? godownSpecificSet : anyGodownSet
  ).sort();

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
