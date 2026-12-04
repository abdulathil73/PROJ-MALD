import type {
  ExtractedInvoiceHeader,
  MatchedInvoiceItem,
  MatchedSupplierResult,
  PreparedCartItem,
  PreparedPurchaseCart,
} from "../../types/invoiceReader.types.js";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Prepare a Purchase Cart payload compatible with PurchasePage.tsx
 * without saving anything to the database.
 */
export function preparePurchaseCart(opts: {
  header: ExtractedInvoiceHeader;
  matchedSupplier: MatchedSupplierResult;
  matchedItems: MatchedInvoiceItem[];
  defaultGodown?: string;
  sourceFileName?: string;
}): PreparedPurchaseCart {
  const { header, matchedSupplier, matchedItems, defaultGodown = "CGD", sourceFileName } = opts;

  const items: PreparedCartItem[] = matchedItems
    .filter((it) => Boolean(it.matchedProductId))
    .map((it) => {
      const qty = Math.max(0, Number(it.quantity || 0));
      const rate = Math.max(0, Number(it.unitPrice || 0));
      const discount = Math.max(0, Number(it.discount || 0));
      const taxable = round2(Math.max(0, qty * rate - discount));
      const gstPercent = Number(it.gstPercent ?? 0);
      const gstAmount =
        it.gstAmount !== null && it.gstAmount !== undefined
          ? round2(Number(it.gstAmount))
          : round2((taxable * gstPercent) / 100);
      const grandTotal =
        it.lineTotal !== null && it.lineTotal !== undefined && it.lineTotal > 0
          ? round2(Number(it.lineTotal))
          : round2(taxable + gstAmount);

      return {
        productId: it.matchedProductId!,
        godown: it.godown || defaultGodown,
        quantity: qty,
        unit: it.unit || "kg",
        pricePerUnit: rate,
        discount,
        gstPercent,
        gstAmount,
        subTotal: taxable,
        grandTotal,
        sku: it.sku,
        hsnCode: it.hsnCode,
        ...(it.expiryDate ? { expiryDate: it.expiryDate } : {}),
      };
    });

  const noteParts = [
    header.invoiceNumber ? `Supplier Inv #${header.invoiceNumber}` : "",
    header.supplierGstin ? `GSTIN: ${header.supplierGstin}` : "",
    sourceFileName ? `Source: ${sourceFileName}` : "",
  ].filter(Boolean);

  return {
    supplierId: matchedSupplier.matchedSupplierId,
    supplierName: matchedSupplier.matchedSupplierName || header.supplierName || "",
    supplierGstin: header.supplierGstin,
    invoiceNumber: header.invoiceNumber,
    invoiceDate: header.invoiceDate,
    currency: header.currency || "MVR",
    paymentType: "credit",
    notes: noteParts.join(" | "),
    subtotal: header.subtotal,
    cgst: header.cgst,
    sgst: header.sgst,
    igst: header.igst,
    discount: header.discount,
    additionalCharges: header.additionalCharges,
    grandTotal: header.grandTotal,
    items,
  };
}
