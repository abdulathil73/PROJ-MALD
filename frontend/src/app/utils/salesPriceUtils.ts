import type { InvoiceItem, Product } from "../types";
import { getProductRecordedBuyPrice } from "../packingUtils";

export const SALES_PRICE_DIVISOR = 1.08;

export type SalesPriceTierId =
  | "none"
  | "sister_concern"
  | "super_wholesale"
  | "restaurant"
  | "five_star_hotel";

export interface SalesPriceTierOption {
  id: SalesPriceTierId;
  label: string;
  shortLabel: string;
  markupPercent: number;
}

export const SALES_PRICE_TIER_OPTIONS: readonly SalesPriceTierOption[] = [
  { id: "none", label: "None (Normal Invoice)", shortLabel: "None", markupPercent: 0 },
  { id: "sister_concern", label: "Sister Concern (+5%)", shortLabel: "Sister Concern", markupPercent: 5 },
  { id: "super_wholesale", label: "Super Wholesale (+7%)", shortLabel: "Super Wholesale", markupPercent: 7 },
  { id: "restaurant", label: "Restaurant (+10%)", shortLabel: "Restaurant", markupPercent: 10 },
  { id: "five_star_hotel", label: "5 Star Hotel (+15%)", shortLabel: "5 Star Hotel", markupPercent: 15 },
] as const;

export function normalizeSalesPriceTier(raw?: string | null): SalesPriceTierId {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "sister_concern" || s === "sister concern") return "sister_concern";
  if (s === "super_wholesale" || s === "super wholesale") return "super_wholesale";
  if (s === "restaurant" || s === "restaurent") return "restaurant";
  if (
    s === "five_star_hotel" ||
    s === "5_star_hotel" ||
    s === "5 star hotel" ||
    s === "5 star restaurant" ||
    s === "5 star restaurent"
  ) {
    return "five_star_hotel";
  }
  return "none";
}

export function getSalesPriceTierOption(tier?: string | null): SalesPriceTierOption {
  const norm = normalizeSalesPriceTier(tier);
  return SALES_PRICE_TIER_OPTIONS.find((o) => o.id === norm) || SALES_PRICE_TIER_OPTIONS[0];
}

/**
 * Returns the product's Standard Buy Cost (SPC) adjusted for the selected packing type.
 * Uses `product.buyPrice` (falling back to `product.standardPurchaseCost` if present).
 */
export function getProductStandardBuyCost(
  product: (Pick<Product, "buyPrice" | "unit"> & { standardPurchaseCost?: number }) | null | undefined,
  packingType?: string
): number {
  if (!product) return 0;
  const baseBuy =
    Number(product.buyPrice) > 0
      ? Number(product.buyPrice)
      : Number((product as any).standardPurchaseCost) > 0
      ? Number((product as any).standardPurchaseCost)
      : 0;
  if (baseBuy <= 0) return 0;
  const cost = getProductRecordedBuyPrice({ ...product, buyPrice: baseBuy }, packingType);
  return Number.isFinite(cost) && cost > 0 ? Math.round(cost * 100) / 100 : 0;
}

/**
 * Computes the unit selling rate for a product under the selected invoice-level Sales Price Tier:
 * - "none": returns `normalRate` (standard selling price / packing selling price).
 * - Other tiers: adds the tier's unique markup % onto the product's Standard Buy Cost
 *   (e.g. Sister Concern +5%, Super Wholesale +7%, Restaurant +10%, 5 Star Hotel +15%).
 *   If Standard Buy Cost is 0/missing, safely falls back to `normalRate`.
 */
export function computeSalesTierRate(params: {
  product: (Pick<Product, "buyPrice" | "sellPrice" | "unit"> & { standardPurchaseCost?: number }) | null | undefined;
  packingType?: string;
  tier?: SalesPriceTierId | string | null;
  normalRate?: number;
}): {
  rate: number;
  standardBuyCost: number;
  markupPercent: number;
  usedTierMarkup: boolean;
  missingBuyCost: boolean;
} {
  const tierOpt = getSalesPriceTierOption(params.tier);
  const fallbackNormal =
    typeof params.normalRate === "number" && Number.isFinite(params.normalRate) && params.normalRate >= 0
      ? Math.round(params.normalRate * 100) / 100
      : Math.round((Number(params.product?.sellPrice) || 0) * 100) / 100;

  if (tierOpt.id === "none" || tierOpt.markupPercent <= 0) {
    return {
      rate: fallbackNormal,
      standardBuyCost: getProductStandardBuyCost(params.product, params.packingType),
      markupPercent: 0,
      usedTierMarkup: false,
      missingBuyCost: false,
    };
  }

  const standardBuyCost = getProductStandardBuyCost(params.product, params.packingType);
  if (standardBuyCost <= 0) {
    return {
      rate: fallbackNormal,
      standardBuyCost: 0,
      markupPercent: tierOpt.markupPercent,
      usedTierMarkup: false,
      missingBuyCost: true,
    };
  }

  const markedUp = Math.round(standardBuyCost * (1 + tierOpt.markupPercent / 100) * 100) / 100;
  return {
    rate: markedUp,
    standardBuyCost,
    markupPercent: tierOpt.markupPercent,
    usedTierMarkup: true,
    missingBuyCost: false,
  };
}

/**
 * Reprices all items already in the Sales cart when the invoice-level Sales Price Tier changes.
 */
export function repriceSalesCartForTier(params: {
  cartItems: InvoiceItem[];
  products: Product[];
  tier: SalesPriceTierId;
  getNormalRate: (product: Product, packingType?: string) => number;
}): {
  items: InvoiceItem[];
  updatedCount: number;
  missingCostNames: string[];
} {
  const prodById = new Map((params.products || []).filter(Boolean).map((p) => [p.id, p]));
  const missingCostNames: string[] = [];
  let updatedCount = 0;

  const items = (params.cartItems || []).map((item) => {
    const prod = prodById.get(item.productId);
    if (!prod) return item;
    const normalRate = params.getNormalRate(prod, item.packingType);
    const resolved = computeSalesTierRate({
      product: prod,
      packingType: item.packingType,
      tier: params.tier,
      normalRate: normalRate > 0 ? normalRate : Number(prod.sellPrice || item.pricePerUnit || 0),
    });
    if (resolved.missingBuyCost) {
      missingCostNames.push(prod.name);
    }
    const qty = Number(item.quantity) || 0;
    const gstPct = Number(item.gstPercent) || 0;
    const subTotal = parseFloat((qty * resolved.rate).toFixed(4));
    const tax = parseFloat((subTotal * (gstPct / 100)).toFixed(4));
    const grandTotal = parseFloat((subTotal + tax).toFixed(4));
    if (Math.abs((Number(item.pricePerUnit) || 0) - resolved.rate) > 1e-6) {
      updatedCount += 1;
    }
    return {
      ...item,
      pricePerUnit: resolved.rate,
      subTotal,
      grandTotal,
    };
  });

  return { items, updatedCount, missingCostNames };
}

/**
 * Divides an entered value in the optional Sales Billing "Price" input box by 1.08.
 * Returns null if the input is blank or not a positive finite number.
 */
export function divideSalesPriceBy108(raw: string | number | null | undefined): number | null {
  const str = String(raw ?? "").trim();
  if (!str) return null;
  const num = typeof raw === "number" ? raw : parseFloat(str);
  if (!Number.isFinite(num) || num <= 0) return null;
  return parseFloat((num / SALES_PRICE_DIVISOR).toFixed(2));
}

/**
 * Formats a divided price value to display inside the same "Price" input box.
 */
export function formatDividedSalesPrice(value: number): string {
  return value.toFixed(2);
}

/**
 * Resolves the effective unit rate and line amounts (SubTotal, GST, Grand Total)
 * for a Sales Billing line item:
 * - When the optional Price input box is used (non-empty positive value):
 *     uses the divided Price value (dividing once by 1.08 if not yet converted)
 *     and adds the product's respective GST % in the Grand Total.
 * - When the optional Price input box is blank (not used):
 *     uses the fixed Rate input and adds the product's respective GST % in the Grand Total.
 */
export function resolveSalesLineBilling(params: {
  quantity: string | number;
  fixedRate: string | number;
  priceInput: string;
  isPriceConverted: boolean;
  gstPercent: number;
}): {
  usedCustomPrice: boolean;
  effectiveUnitRate: number;
  subTotal: number;
  gstAmount: number;
  grandTotal: number;
} {
  const qty = Math.max(0, Number(params.quantity) || 0);
  const gst = Math.max(0, Number(params.gstPercent) || 0);
  const trimmedPrice = String(params.priceInput ?? "").trim();

  let usedCustomPrice = false;
  let effectiveUnitRate = Math.max(0, Number(params.fixedRate) || 0);

  if (trimmedPrice !== "") {
    const parsedPrice = parseFloat(trimmedPrice);
    if (Number.isFinite(parsedPrice) && parsedPrice > 0) {
      usedCustomPrice = true;
      effectiveUnitRate = params.isPriceConverted
        ? parseFloat(parsedPrice.toFixed(2))
        : (divideSalesPriceBy108(parsedPrice) ?? 0);
    }
  }

  const subTotal = parseFloat((qty * effectiveUnitRate).toFixed(4));
  const gstAmount = parseFloat((subTotal * (gst / 100)).toFixed(4));
  const grandTotal = parseFloat((subTotal + gstAmount).toFixed(4));

  return {
    usedCustomPrice,
    effectiveUnitRate,
    subTotal,
    gstAmount,
    grandTotal,
  };
}

/**
 * Resolves a product suggestion when a user types an exact product name/code/barcode
 * (or narrows suggestions to a single match) and taps "+ Add to Cart" without first
 * tapping an item in the dropdown.
 */
export function resolveMatchedProductSuggestion<
  T extends {
    displayName: string;
    product: { id: string; name: string; itemCode?: string; barcode?: string };
  }
>(searchText: string, suggestions: T[]): T | null {
  const q = String(searchText ?? "").trim().toLowerCase();
  if (!q || !Array.isArray(suggestions) || suggestions.length === 0) return null;

  const exact = suggestions.find((item) => {
    const disp = String(item.displayName || "").trim().toLowerCase();
    const name = String(item.product?.name || "").trim().toLowerCase();
    const code = String(item.product?.itemCode || "").trim().toLowerCase();
    const barcode = String(item.product?.barcode || "").trim().toLowerCase();
    return disp === q || name === q || (code !== "" && code === q) || (barcode !== "" && barcode === q);
  });
  if (exact) return exact;

  if (suggestions.length === 1) {
    return suggestions[0];
  }
  return null;
}
