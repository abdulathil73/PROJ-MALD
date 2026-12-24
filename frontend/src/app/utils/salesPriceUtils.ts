export const SALES_PRICE_DIVISOR = 1.08;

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
