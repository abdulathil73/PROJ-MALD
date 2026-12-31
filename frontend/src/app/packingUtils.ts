// ─── PACKING & UNIT MULTIPLIER UTILITIES ──────────────────────────────────────
// Dynamically calculates Standard Purchase Cost (SPC), packing multipliers,
// and unit conversions across all units: KG, G, PKT, TIN, CAN, BOX, BAG, L, ML, PCS, etc.

// Module-level cache for localStorage("master_packings") to avoid JSON.parse inside render loops
let cachedMasterPackingsRaw: string | null = null;
let cachedMasterPackingsMap: Map<string, { capacityKg: number; capacityUnit: string }> = new Map();

function lookupMasterPacking(nameLower: string): { capacityKg: number; capacityUnit: string } | undefined {
  if (typeof localStorage === "undefined") return undefined;
  const saved = localStorage.getItem("master_packings");
  if (saved !== cachedMasterPackingsRaw) {
    cachedMasterPackingsRaw = saved;
    const nextMap = new Map<string, { capacityKg: number; capacityUnit: string }>();
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && item.name) {
              const cap = Number(item.capacityKg);
              if (Number.isFinite(cap) && cap > 0) {
                nextMap.set(String(item.name).toLowerCase().trim(), {
                  capacityKg: cap,
                  capacityUnit: String(item.capacityUnit || "kg").toLowerCase(),
                });
              }
            }
          }
        }
      } catch {}
    }
    cachedMasterPackingsMap = nextMap;
  }
  return cachedMasterPackingsMap.get(nameLower);
}

export function getPackingMultiplier(packingTypeStr?: string, productUnit?: string): number {
  if (!packingTypeStr || !packingTypeStr.trim()) return 1;
  const str = packingTypeStr.trim();
  const prodUnit = (productUnit || "").trim().toLowerCase();

  // If packing matches base unit exactly (e.g. "KG" with base "KG", or "PKT" with base "PKT"), multiplier is 1
  if (str.toLowerCase() === prodUnit) return 1;
  if (str.toLowerCase() === "standard" || str.toLowerCase() === "default") return 1;

  // 1. Try parsing numeric prefix/embedded with unit:
  // e.g. "10KG BAG", "25KG BAG", "10 KG", "500 G", "500GM", "0.5 KG", ".5 KG", "5 L CAN", "750 ML", "10 PKT", "24 TIN", "12 CAN", "50 PCS", "25 BAG", "10 BOX"
  const match = str.match(/(\d+(?:\.\d+)?|\.\d+)\s*(kg|kilo|kilograms?|g|gram|grams?|gm|l|liter|litres?|ltr|ml|pkt|packets?|pack|packs|tin|tins|can|cans|bottle|bottles|jar|jars|box|boxes|bag|bags|pcs|pc|piece|pieces|ctn|carton|cartons|roll|rolls|sack|sacks|drum|drums)?/i);

  if (match) {
    const numVal = parseFloat(match[1]);
    if (!isNaN(numVal) && numVal > 0) {
      const packingUnit = (match[2] || "").toLowerCase();

      // Unit conversion logic:
      // A. Grams to Kg (when base unit is kg/kilo/kilograms)
      //    Note: "100G" / "500GM" -> 100/1000 = 0.1 kg, 500/1000 = 0.5 kg.
      //    If already written as a fractional kg decimal with a g/gm label (e.g. ".100GM", "0.100G", ".5G"),
      //    keep the fractional kg value directly (0.1 kg = 100g, 0.5 kg = 500g) instead of dividing twice.
      if (["g", "gram", "grams", "gm"].includes(packingUnit) && ["kg", "kilo", "kilograms"].includes(prodUnit)) {
        return numVal < 1 ? numVal : numVal / 1000;
      }
      // B. Kg to Grams (when base unit is g/gram/grams/gm)
      if (["kg", "kilo", "kilograms"].includes(packingUnit) && ["g", "gram", "grams", "gm"].includes(prodUnit)) {
        return numVal * 1000;
      }
      // C. ml to Liters (when base unit is l/liter/litres/ltr)
      if (["ml"].includes(packingUnit) && ["l", "liter", "litres", "ltr"].includes(prodUnit)) {
        return numVal < 1 ? numVal : numVal / 1000;
      }
      // D. Liters to ml (when base unit is ml)
      if (["l", "liter", "litres", "ltr"].includes(packingUnit) && ["ml"].includes(prodUnit)) {
        return numVal * 1000;
      }

      // If no unit mismatch or standard container multiplier (e.g. "10KG BAG" with base "KG" -> 10; "10 TIN" -> 10; "25 BAG" -> 25):
      return numVal;
    }
  }

  // 2. Check cached localStorage master_packings if no explicit number found in str
  try {
    const found = lookupMasterPacking(str.toLowerCase());
    if (found) {
      const cap = found.capacityKg;
      const capUnit = found.capacityUnit;
      if (["g", "gram", "gm"].includes(capUnit) && ["kg", "kilo"].includes(prodUnit)) {
        return cap / 1000;
      }
      if (["kg", "kilo"].includes(capUnit) && ["g", "gram", "gm"].includes(prodUnit)) {
        return cap * 1000;
      }
      return cap;
    }
  } catch (e) {}

  return 1;
}

/**
 * Calculates the Standard Purchase Cost (SPC) for a given product and packing type.
 * e.g., if base SPC is MVR 100 for KG:
 * - "10KG BAG" -> MVR 1,000
 * - "25KG BAG" -> MVR 2,500
 * - "500 G" -> MVR 50
 * - "10 TIN" -> MVR 1,000
 * - "10 PKT" -> MVR 1,000
 */
export function getProductRecordedBuyPrice(prod: any | null | undefined, packingType?: string): number {
  if (!prod) return 0;
  const baseBuy = Number(prod.buyPrice || 0);
  if (!packingType || !packingType.trim()) return baseBuy;
  const mult = getPackingMultiplier(packingType, prod.unit);
  const calculated = Math.round(baseBuy * mult * 100) / 100;
  return isNaN(calculated) || calculated <= 0 ? (baseBuy || 0) : calculated;
}

/**
 * Returns true when an item's unit is in kg and the packing type mentions a
 * fractional sub-1kg quantity containing `0.` or leading `.` (e.g. "0.5", ".5", "0.6", ".6", ".5kg", "0.25 kg Bag").
 * Excludes >= 1 values like "1.5kg" / "10.5kg" and non-kg units.
 */
export function isKgFractionalPacking(unit?: string, packingType?: string): boolean {
  const normalizedUnit = String(unit || "").trim().toLowerCase();
  if (!["kg", "kgs", "kilo", "kilos", "kilogram", "kilograms"].includes(normalizedUnit)) {
    return false;
  }
  const packing = String(packingType || "").trim();
  if (!packing) return false;
  return /(?:^|[^\d])0?\.\d*[1-9]\d*/.test(packing);
}

/**
 * Returns true when a packing selling price during item creation must be blocked
 * for being lower than the item's Standard Purchase Cost.
 * Allowed ONLY if unit is kg AND the packing type has a fractional `0.` (e.g. 0.5, 0.6).
 */
export function isSellingPriceBlockedBelowCost(params: {
  unit?: string;
  packingType?: string;
  purchaseCost: number;
  sellingPrice: string | number;
}): boolean {
  const str = String(params.sellingPrice ?? "").trim();
  if (!str) return false;
  const sellNum = parseFloat(str);
  const cost = Number(params.purchaseCost) || 0;
  if (isNaN(sellNum) || sellNum >= cost) return false;
  if (isKgFractionalPacking(params.unit, params.packingType)) return false;
  return true;
}

export interface ItemPackingSlotInput {
  slot: 1 | 2 | 3;
  packingType?: string;
  sellingPrice?: string | number;
}

export function isPackingSlotComplete(opt: ItemPackingSlotInput | undefined): boolean {
  if (!opt) return false;
  const hasType = Boolean(String(opt.packingType ?? "").trim());
  const priceStr = String(opt.sellingPrice ?? "").trim();
  const priceNum = parseFloat(priceStr);
  const hasPrice = priceStr !== "" && !isNaN(priceNum) && priceNum > 0;
  return hasType && hasPrice;
}

/**
 * Validates the 3 packing boxes during Master Inventory Item creation:
 * - Minimum 1 packing option must have BOTH Packing Type and Selling Price (> 0).
 * - Packing options 2 and 3 are optional, but if partially started, both fields must be filled.
 */
export function validateItemPackingOptions(options: ItemPackingSlotInput[]): {
  hasCompleteBox: boolean;
  completeSlots: Array<1 | 2 | 3>;
  incompleteSlots: Array<1 | 2 | 3>;
  error?: string;
} {
  const completeSlots: Array<1 | 2 | 3> = [];
  const incompleteSlots: Array<1 | 2 | 3> = [];

  for (const opt of options) {
    const hasType = Boolean(String(opt.packingType ?? "").trim());
    const priceStr = String(opt.sellingPrice ?? "").trim();
    const priceNum = parseFloat(priceStr);
    const hasValidPrice = priceStr !== "" && !isNaN(priceNum) && priceNum > 0;
    const hasAnyPriceText = priceStr !== "";

    if (hasType && hasValidPrice) {
      completeSlots.push(opt.slot);
    } else if (hasType || hasAnyPriceText) {
      incompleteSlots.push(opt.slot);
    }
  }

  if (completeSlots.length === 0) {
    return {
      hasCompleteBox: false,
      completeSlots,
      incompleteSlots,
      error: "Please fill at least one Packing Option (both Packing Type and Selling Price) before creating the item.",
    };
  }

  if (incompleteSlots.length > 0) {
    const labels = incompleteSlots.map((s) => `Packing Option ${s}`).join(", ");
    return {
      hasCompleteBox: true,
      completeSlots,
      incompleteSlots,
      error: `Please enter both Packing Type and Selling Price for ${labels} (or leave it empty).`,
    };
  }

  return {
    hasCompleteBox: true,
    completeSlots,
    incompleteSlots,
  };
}

/**
 * Resolves where pressing Enter should move focus among the 3 packing boxes and the Create button:
 * - Stay on empty mandatory box until at least 1 box has both Packing Type and Selling Price.
 * - Once at least 1 box is complete, pressing Enter on optional empty boxes skips smoothly
 *   all the way to the Create Record submit button so pressing Enter there creates the item.
 */
export function resolvePackingEnterTarget(params: {
  currentSlot: 1 | 2 | 3;
  currentField: "type" | "price";
  options: ItemPackingSlotInput[];
}): {
  action: "stay" | "focus_field" | "focus_submit";
  targetSlot?: 1 | 2 | 3;
  targetField?: "type" | "price";
} {
  const { currentSlot, currentField, options } = params;
  const hasAnyComplete = options.some((o) => isPackingSlotComplete(o));
  const cur = options.find((o) => o.slot === currentSlot);
  const curHasType = Boolean(String(cur?.packingType ?? "").trim());
  const curPriceStr = String(cur?.sellingPrice ?? "").trim();
  const curPriceNum = parseFloat(curPriceStr);
  const curHasPrice = curPriceStr !== "" && !isNaN(curPriceNum) && curPriceNum > 0;

  if (currentField === "type") {
    if (curHasType) {
      return { action: "focus_field", targetSlot: currentSlot, targetField: "price" };
    }
    if (!hasAnyComplete) {
      return { action: "stay" };
    }
    if (currentSlot < 3) {
      return { action: "focus_field", targetSlot: (currentSlot + 1) as 1 | 2 | 3, targetField: "type" };
    }
    return { action: "focus_submit" };
  }

  // currentField === "price"
  if (curHasPrice) {
    if (!curHasType) {
      return { action: "focus_field", targetSlot: currentSlot, targetField: "type" };
    }
    if (currentSlot < 3) {
      return { action: "focus_field", targetSlot: (currentSlot + 1) as 1 | 2 | 3, targetField: "type" };
    }
    return { action: "focus_submit" };
  }

  // Empty/invalid price field
  if (curHasType) {
    return { action: "stay" };
  }
  if (hasAnyComplete) {
    if (currentSlot < 3) {
      return { action: "focus_field", targetSlot: (currentSlot + 1) as 1 | 2 | 3, targetField: "type" };
    }
    return { action: "focus_submit" };
  }
  return { action: "stay" };
}

/** Round stock quantities cleanly to 4 decimal places to avoid floating-point drift (e.g. 50 - 0.1 = 49.9). */
export function roundStockQty(val: number): number {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 10000) / 10000;
}

const stockQtyFormatters = new Map<number, Intl.NumberFormat>();
function getStockQtyFormatter(maxDecimals: number): Intl.NumberFormat {
  let nf = stockQtyFormatters.get(maxDecimals);
  if (!nf) {
    nf = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxDecimals,
    });
    stockQtyFormatters.set(maxDecimals, nf);
  }
  return nf;
}

/** Format a stock quantity cleanly (up to 3 decimals, no trailing zeros, localized thousands). */
export function formatStockQty(val: number, maxDecimals = 2): string {
  const clean = roundStockQty(val);
  if (Math.abs(clean) < 1e-6) return "0";
  return getStockQtyFormatter(maxDecimals).format(clean);
}

export interface PackingStockBreakdownItem {
  packingType: string;
  multiplier: number;
  qty: number;
  formattedQty: string;
}

/**
 * Compute how much stock a product has expressed across ALL of its configured packing types
 * (sorted largest packing first, e.g. 25KG-BAG: 3, 10KG-BAG: 7.5, 1KG: 75, 100G: 750).
 */
export function computeStockByPackingTypes(
  baseStock: number,
  product?: { unit?: string; packingType?: string; packingTypes?: string[] } | null
): PackingStockBreakdownItem[] {
  const safeStock = roundStockQty(Number(baseStock || 0));
  const unit = (product?.unit || "").trim() || "units";

  const rawList: string[] = [];
  if (Array.isArray(product?.packingTypes) && product.packingTypes.length > 0) {
    for (const pt of product.packingTypes) {
      if (typeof pt === "string" && pt.trim()) rawList.push(pt.trim());
    }
  }
  if (rawList.length === 0 && product?.packingType) {
    for (const pt of String(product.packingType).split(",")) {
      if (pt.trim()) rawList.push(pt.trim());
    }
  }

  const seen = new Set<string>();
  const items: PackingStockBreakdownItem[] = [];
  for (const pt of rawList) {
    if (!pt || pt === "0") continue;
    const key = pt.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const mult = getPackingMultiplier(pt, unit);
    const safeMult = mult > 0 && Number.isFinite(mult) ? mult : 1;
    const qty = roundStockQty(safeStock / safeMult);
    items.push({
      packingType: pt,
      multiplier: safeMult,
      qty,
      formattedQty: formatStockQty(qty, 2),
    });
  }

  if (items.length === 0) {
    return [
      {
        packingType: unit,
        multiplier: 1,
        qty: safeStock,
        formattedQty: formatStockQty(safeStock, 2),
      },
    ];
  }

  // Sort largest packing size first (e.g. 25KG-BAG -> 10KG-BAG -> 1KG -> 100G)
  items.sort((a, b) => b.multiplier - a.multiplier || a.packingType.localeCompare(b.packingType));
  return items;
}

export function formatPackedStock(baseStock: number, packingTypeStr?: string, productUnit?: string, withPrefix: boolean = true): string {
  const mult = getPackingMultiplier(packingTypeStr, productUnit);
  let result = "";
  if (mult && !isNaN(mult) && mult > 0 && packingTypeStr && packingTypeStr.trim()) {
    const hasNumber = /\d/.test(packingTypeStr);
    if (hasNumber || Math.abs(mult - 1) > 1e-6) {
      const packedVal = formatStockQty(baseStock / mult, 2);
      result = `${packedVal} ${packingTypeStr.trim()}`;
    }
  }
  if (!result) {
    const formattedBase = formatStockQty(baseStock, 2);
    const unit = productUnit || packingTypeStr || "kg";
    result = `${formattedBase} ${unit}`;
  }
  return withPrefix ? `Stock: ${result}` : result;
}
