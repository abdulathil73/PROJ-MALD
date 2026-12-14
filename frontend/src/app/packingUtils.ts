// ─── PACKING & UNIT MULTIPLIER UTILITIES ──────────────────────────────────────
// Dynamically calculates Standard Purchase Cost (SPC), packing multipliers,
// and unit conversions across all units: KG, G, PKT, TIN, CAN, BOX, BAG, L, ML, PCS, etc.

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
      if (["g", "gram", "grams", "gm"].includes(packingUnit) && ["kg", "kilo", "kilograms"].includes(prodUnit)) {
        return numVal / 1000;
      }
      // B. Kg to Grams (when base unit is g/gram/grams/gm)
      if (["kg", "kilo", "kilograms"].includes(packingUnit) && ["g", "gram", "grams", "gm"].includes(prodUnit)) {
        return numVal * 1000;
      }
      // C. ml to Liters (when base unit is l/liter/litres/ltr)
      if (["ml"].includes(packingUnit) && ["l", "liter", "litres", "ltr"].includes(prodUnit)) {
        return numVal / 1000;
      }
      // D. Liters to ml (when base unit is ml)
      if (["l", "liter", "litres", "ltr"].includes(packingUnit) && ["ml"].includes(prodUnit)) {
        return numVal * 1000;
      }

      // If no unit mismatch or standard container multiplier (e.g. "10KG BAG" with base "KG" -> 10; "10 TIN" -> 10; "25 BAG" -> 25):
      return numVal;
    }
  }

  // 2. Check localStorage master_packings if no explicit number found in str
  try {
    const saved = localStorage.getItem("master_packings");
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const found = parsed.find((item: any) => 
          item && item.name && item.name.toLowerCase().trim() === str.toLowerCase()
        );
        if (found && found.capacityKg && !isNaN(Number(found.capacityKg)) && Number(found.capacityKg) > 0) {
          const cap = Number(found.capacityKg);
          const capUnit = (found.capacityUnit || "kg").toLowerCase();
          if (["g", "gram", "gm"].includes(capUnit) && ["kg", "kilo"].includes(prodUnit)) {
            return cap / 1000;
          }
          if (["kg", "kilo"].includes(capUnit) && ["g", "gram", "gm"].includes(prodUnit)) {
            return cap * 1000;
          }
          return cap;
        }
      }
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

export function formatPackedStock(baseStock: number, packingTypeStr?: string, productUnit?: string, withPrefix: boolean = true): string {
  const mult = getPackingMultiplier(packingTypeStr, productUnit);
  let result = "";
  if (mult && !isNaN(mult) && mult > 0 && packingTypeStr && packingTypeStr.trim()) {
    const hasNumber = /\d/.test(packingTypeStr);
    if (hasNumber || mult !== 1) {
      const packedVal = (baseStock / mult).toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
      result = `${packedVal} ${packingTypeStr.trim()}`;
    }
  }
  if (!result) {
    const formattedBase = (Math.round(baseStock * 100) / 100).toString();
    const unit = productUnit || packingTypeStr || "kg";
    result = `${formattedBase} ${unit}`;
  }
  return withPrefix ? `Stock: ${result}` : result;
}
