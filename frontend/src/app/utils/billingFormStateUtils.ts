/**
 * Pure helpers for Sales & Purchase billing form lifecycle:
 * - Unposted bills keep all input boxes & cart items intact across History/page switches and failed saves.
 * - Posted bills reset every input box cleanly to a blank ready state.
 */

export function getLocalTodayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getDefaultCreditDueDateIso(days = 30, now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() + days);
  return getLocalTodayIso(d);
}

/**
 * Display string for top-ribbon Total / Total Rate inputs:
 * - While actively typing (`editingRaw !== null`), show the raw typed string.
 * - When line total is > 0, show formatted 2-decimal number.
 * - Otherwise return "" so the input box is genuinely empty (showing placeholder "0.00").
 */
export function formatTopLineTotalDisplay(editingRaw: string | null, computedTotal: number): string {
  if (editingRaw !== null) return editingRaw;
  const safe = Number(computedTotal);
  if (!Number.isFinite(safe) || safe <= 0) return "";
  return safe.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export interface SalesDraftCheckInput {
  editingEntryId?: string;
  transactionType?: string;
  paymentType?: string;
  cartLength: number;
  customerSearch?: string;
  isAutoDefaultCashCustomer?: boolean;
  customerViberNumber?: string;
  salesPerson?: string;
  note?: string;
  discountVal?: string;
  salesPriceTier?: string;
  selectedPullQuotationId?: string;
  selectedPullDeliveryNoteId?: string;
  productSearch?: string;
  godown?: string;
  quantity?: string;
  rate?: string;
  customPrice?: string;
  itemExpiryDate?: string;
}

export function hasUnpostedSalesDraft(input: SalesDraftCheckInput): boolean {
  if (input.editingEntryId) return false;
  if (input.cartLength > 0) return true;
  const cust = String(input.customerSearch || "").trim();
  const isCashDefaultOnly =
    input.transactionType === "billing" &&
    input.paymentType === "cash" &&
    cust.toUpperCase() === "CASH" &&
    Boolean(input.isAutoDefaultCashCustomer);
  if (cust && !isCashDefaultOnly) return true;
  if (String(input.customerViberNumber || "").trim()) return true;
  if (String(input.salesPerson || "").trim()) return true;
  if (String(input.note || "").trim()) return true;
  if (String(input.discountVal || "").trim()) return true;
  if (input.salesPriceTier && input.salesPriceTier !== "none") return true;
  if (String(input.selectedPullQuotationId || "").trim()) return true;
  if (String(input.selectedPullDeliveryNoteId || "").trim()) return true;
  if (String(input.productSearch || "").trim()) return true;
  if (input.transactionType !== "stock_transfer" && String(input.godown || "").trim()) return true;
  if (String(input.quantity || "").trim()) return true;
  if (String(input.rate || "").trim()) return true;
  if (String(input.customPrice || "").trim()) return true;
  if (String(input.itemExpiryDate || "").trim()) return true;
  return false;
}

export interface PurchaseDraftCheckInput {
  editingEntryId?: string;
  cartLength: number;
  supplierSearch?: string;
  supplierInvoiceNo?: string;
  purchasePerson?: string;
  note?: string;
  selectedPullPoId?: string;
  selectedPullGrnId?: string;
  productSearch?: string;
  godown?: string;
  quantity?: string;
  rate?: string;
  itemExpiryDate?: string;
}

export function hasUnpostedPurchaseDraft(input: PurchaseDraftCheckInput): boolean {
  if (input.editingEntryId) return false;
  if (input.cartLength > 0) return true;
  if (String(input.supplierSearch || "").trim()) return true;
  if (String(input.supplierInvoiceNo || "").trim()) return true;
  if (String(input.purchasePerson || "").trim()) return true;
  if (String(input.note || "").trim()) return true;
  if (String(input.selectedPullPoId || "").trim()) return true;
  if (String(input.selectedPullGrnId || "").trim()) return true;
  if (String(input.productSearch || "").trim()) return true;
  if (String(input.godown || "").trim()) return true;
  if (String(input.quantity || "").trim()) return true;
  if (String(input.rate || "").trim()) return true;
  if (String(input.itemExpiryDate || "").trim()) return true;
  return false;
}
