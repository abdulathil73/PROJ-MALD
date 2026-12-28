import type { Product } from "../types";

export interface InventoryGodownInfo {
  code: string;
  name: string;
}

export interface InventoryGodownSummary {
  code: string;
  name: string;
  stockedItemsCount: number;
  totalQty: number;
  totalCostValue: number;
  totalSellValue: number;
  heldQty: number;
}

const LEGACY_SINGLE_LETTER_GODOWNS = new Set("ABCDEFGHIJKLMNOPQR".split(""));

/** Normalize a godown code (e.g. "Godown CGD" -> "CGD") and reject legacy A..R placeholders. */
export function normalizeInventoryGodownCode(raw?: string | null): string {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/^Godown\s+/i, "")
    .trim()
    .toUpperCase();
  if (!cleaned || cleaned === "ALL" || LEGACY_SINGLE_LETTER_GODOWNS.has(cleaned)) {
    return "";
  }
  return cleaned;
}

/** Collect an ordered, deduplicated list of all active godowns for the Inventory screen. */
export function collectInventoryGodowns(params: {
  serverGodowns?: Array<{ id?: string; code?: string; name?: string }>;
  companyGodownCodes?: string[];
  defaultGodownCodes?: string[];
  products?: Product[];
  resolveDisplayName?: (code: string) => string;
}): InventoryGodownInfo[] {
  const byCode = new Map<string, InventoryGodownInfo>();

  const upsert = (rawCode?: string | null, explicitName?: string | null) => {
    const code = normalizeInventoryGodownCode(rawCode);
    if (!code) return;
    const cleanedName = String(explicitName || "").trim();
    const existing = byCode.get(code);
    if (!existing) {
      const resolved =
        cleanedName ||
        (params.resolveDisplayName ? String(params.resolveDisplayName(code) || "").trim() : "") ||
        code;
      byCode.set(code, { code, name: resolved });
    } else if (
      cleanedName &&
      cleanedName.toUpperCase() !== code &&
      (existing.name.toUpperCase() === code || existing.name.toUpperCase() === `GODOWN ${code}`)
    ) {
      byCode.set(code, { code, name: cleanedName });
    }
  };

  for (const g of params.serverGodowns || []) {
    if (!g) continue;
    upsert(g.code || g.name || g.id, g.name || g.code);
  }
  for (const code of params.companyGodownCodes || []) {
    upsert(code);
  }
  for (const code of params.defaultGodownCodes || []) {
    upsert(code);
  }
  for (const p of params.products || []) {
    if (!p?.godownStocks || typeof p.godownStocks !== "object") continue;
    for (const [gKey, qty] of Object.entries(p.godownStocks)) {
      if ((Number(qty) || 0) > 0) {
        upsert(gKey);
      }
    }
  }

  return Array.from(byCode.values());
}

/** Read a product's exact stock quantity inside a specific godown (or total stock for "all"). */
export function getProductQtyInGodown(product: Product | null | undefined, godownCode: string): number {
  if (!product) return 0;
  if (!godownCode || godownCode === "all") {
    return Math.max(0, Number(product.stock) || 0);
  }
  const target = normalizeInventoryGodownCode(godownCode);
  if (!target || !product.godownStocks || typeof product.godownStocks !== "object") return 0;

  let total = 0;
  for (const [gKey, rawVal] of Object.entries(product.godownStocks)) {
    if (normalizeInventoryGodownCode(gKey) === target) {
      total += Number(rawVal) || 0;
    }
  }
  return Math.max(0, Math.round(total * 10000) / 10000);
}

/** Compute godown-wise stock summaries (items count, total units, cost valuation, sell valuation, held qty). */
export function computeInventoryGodownSummaries(
  products: readonly Product[] | null | undefined,
  godowns: readonly InventoryGodownInfo[],
  getHeldQty?: (productId: string, godownCode: string) => number
): InventoryGodownSummary[] {
  const safeProducts = Array.isArray(products) ? products : [];
  return godowns.map((g) => {
    let stockedItemsCount = 0;
    let totalQty = 0;
    let totalCostValue = 0;
    let totalSellValue = 0;
    let heldQty = 0;

    for (const p of safeProducts) {
      if (!p) continue;
      const qty = getProductQtyInGodown(p, g.code);
      if (qty > 0) {
        stockedItemsCount += 1;
        totalQty += qty;
        totalCostValue += qty * (Number(p.buyPrice) || 0);
        totalSellValue += qty * (Number(p.sellPrice) || 0);
      }
      if (getHeldQty && p.id) {
        const h = Number(getHeldQty(p.id, g.code)) || 0;
        if (h > 0) heldQty += h;
      }
    }

    return {
      code: g.code,
      name: g.name,
      stockedItemsCount,
      totalQty: Math.round(totalQty * 10000) / 10000,
      totalCostValue: Math.round(totalCostValue * 100) / 100,
      totalSellValue: Math.round(totalSellValue * 100) / 100,
      heldQty: Math.round(heldQty * 10000) / 10000,
    };
  });
}

/** Format a clean display label for a godown card or column header. */
export function formatInventoryGodownLabel(g: InventoryGodownInfo): string {
  const code = g.code.toUpperCase();
  const name = (g.name || "").trim();
  if (!name || name.toUpperCase() === code) return `Godown ${code}`;
  if (name.toUpperCase() === `GODOWN ${code}`) return name;
  return name.toUpperCase().includes(code) ? name : `${name} (${code})`;
}
