import type { Customer, Godown, InvoiceItem, Product, StockEntry } from "../types";
import { normalizePartnerNameKey } from "./quotationHoldUtils";
import { normalizeSalesPriceTier, type SalesPriceTierId } from "./salesPriceUtils";
import {
  EMPTY_SPLIT_PAYMENT_INPUTS,
  hydrateCashBillingPaymentState,
  isSalesBillingCashLocked,
  type SplitPaymentInputs,
} from "./splitPaymentUtils";

export type SalesTransactionType =
  | "quotation"
  | "billing"
  | "delivery_note"
  | "credit_note"
  | "stock_transfer";

export interface SalesEditRecordHandoff extends Partial<StockEntry> {
  __targetTransactionType?: SalesTransactionType;
  __convertAction?: string;
  discountVal?: string | number;
  discountType?: "flat" | "percent";
  discountAmount?: number;
  priceTier?: string;
  partnerViberNumber?: string;
  pulledQuotationId?: string;
  fromGodown?: string;
  targetGodown?: string;
}

export interface SalesFormHydrationResult {
  shouldApply: boolean;
  isQuotation: boolean;
  isDeliveryNote: boolean;
  isConversion: boolean;
  cartItems: InvoiceItem[];
  selectedCustomerId: string;
  customerSearch: string;
  customerViberNumber: string;
  salesPerson: string;
  salesPriceTier: SalesPriceTierId;
  discountVal: string;
  discountType: "flat" | "percent";
  date?: string;
  dueDate?: string;
  paymentType?: "cash" | "credit";
  splitInputs?: SplitPaymentInputs;
  resetCashManualEdit: boolean;
  holdStock?: boolean;
  editingEntryId: string;
  editingInvoiceNo: string;
  selectedPullQuotationId: string;
  selectedPullDeliveryNoteId: string;
  selectedPullDeliveryNoteNo: string;
  fromGodown?: string;
  targetGodown?: string;
  note: string;
}

const GENERIC_QUOTATION_NOTES = new Set([
  "sales quotation",
  "sales quotation (stock held)",
  "quotation",
]);

function normalizeGodownValue(raw: unknown, companyGodownsList: string[]): Godown {
  const s = String(raw || "").trim();
  if (!s || s === "1" || s.toLowerCase() === "godown 1") {
    return (companyGodownsList[0] || "A") as Godown;
  }
  return s as Godown;
}

function roundMoney2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function buildConvertedQuotationNote(
  refStr: string,
  originalNote?: string | null,
  target: "billing" | "delivery_note" = "billing"
): string {
  const prefix =
    target === "delivery_note"
      ? `Dispatched from Quotation #${refStr}`
      : `Converted from Quotation #${refStr}`;
  const cleanedOrig = String(originalNote || "").trim();
  if (!cleanedOrig) return prefix;
  if (GENERIC_QUOTATION_NOTES.has(cleanedOrig.toLowerCase())) return prefix;
  if (cleanedOrig.toLowerCase().includes(prefix.toLowerCase())) return cleanedOrig;
  return `${prefix} | ${cleanedOrig}`;
}

export function resolveFreshQuotationForConversion(
  qtn: StockEntry,
  entries: StockEntry[] = []
): SalesEditRecordHandoff {
  const latest = qtn?.id
    ? (entries || []).find((e) => e && e.id === qtn.id)
    : undefined;
  const merged: StockEntry = latest
    ? {
        ...latest,
        ...qtn,
        items:
          Array.isArray(qtn.items) && qtn.items.length > 0
            ? qtn.items
            : Array.isArray(latest.items)
              ? latest.items
              : [],
      }
    : { ...qtn };

  return {
    ...merged,
    type: merged.type || "out",
    subType: merged.subType || "quotation",
    __targetTransactionType: "billing",
    __convertAction: "quotation_to_billing",
  };
}

export function resolveFreshDeliveryNoteForConversion(
  dNote: StockEntry,
  entries: StockEntry[] = []
): SalesEditRecordHandoff {
  const latest = dNote?.id
    ? (entries || []).find((e) => e && e.id === dNote.id)
    : undefined;
  const merged: StockEntry = latest
    ? {
        ...latest,
        ...dNote,
        items:
          Array.isArray(dNote.items) && dNote.items.length > 0
            ? dNote.items
            : Array.isArray(latest.items)
              ? latest.items
              : [],
      }
    : { ...dNote };

  return {
    ...merged,
    type: merged.type || "out",
    subType: merged.subType || "delivery_note",
    __targetTransactionType: "billing",
    __convertAction: "delivery_note_to_billing",
  };
}

function hydrateLineItemsFromRecord(
  record: SalesEditRecordHandoff,
  products: Product[],
  companyGodownsList: string[]
): InvoiceItem[] {
  const findProduct = (productId?: string, productName?: string) => {
    if (productId) {
      const byId = (products || []).find((p) => p && p.id === productId);
      if (byId) return byId;
    }
    const nameKey = String(productName || "").trim().toLowerCase();
    if (nameKey) {
      return (products || []).find((p) => p && String(p.name || "").trim().toLowerCase() === nameKey);
    }
    return undefined;
  };

  if (Array.isArray(record.items) && record.items.length > 0) {
    return record.items.map((it) => {
      const prod = findProduct(it.productId, it.productName || (it as any).name);
      const qtyVal = Number(it.quantity ?? 0);
      const rateVal =
        it.pricePerUnit !== undefined && it.pricePerUnit !== null && Number.isFinite(Number(it.pricePerUnit))
          ? Number(it.pricePerUnit)
          : Number(prod?.sellPrice ?? 0);
      const gstVal =
        it.gstPercent !== undefined && it.gstPercent !== null && Number.isFinite(Number(it.gstPercent))
          ? Number(it.gstPercent)
          : Number(prod?.gstPercent ?? 0);
      const computedSub = roundMoney2(qtyVal * rateVal);
      const subVal =
        it.subTotal !== undefined && it.subTotal !== null && Number.isFinite(Number(it.subTotal)) && Number(it.subTotal) > 0
          ? Number(it.subTotal)
          : computedSub;
      const computedGrand = roundMoney2(subVal + (subVal * gstVal) / 100);
      const grandVal =
        it.grandTotal !== undefined && it.grandTotal !== null && Number.isFinite(Number(it.grandTotal)) && Number(it.grandTotal) > 0
          ? Number(it.grandTotal)
          : computedGrand;

      return {
        ...it,
        productId: it.productId || prod?.id || "",
        productName: it.productName || prod?.name || (it as any).name || undefined,
        godown: normalizeGodownValue(it.godown || record.godown, companyGodownsList),
        quantity: qtyVal,
        pricePerUnit: rateVal,
        gstPercent: gstVal,
        subTotal: subVal,
        grandTotal: grandVal,
        packingType: it.packingType || prod?.packingType || prod?.unit || undefined,
        unit: it.unit || prod?.unit || undefined,
        buyPrice:
          it.buyPrice !== undefined && it.buyPrice !== null && Number.isFinite(Number(it.buyPrice))
            ? Number(it.buyPrice)
            : Number(prod?.buyPrice ?? 0),
        expiryDate: it.expiryDate || record.expiryDate || undefined,
      };
    });
  }

  if (record.productId && record.quantity) {
    const prod = findProduct(record.productId, record.productName);
    const qtyVal = Number(record.quantity || 0);
    const rateVal =
      record.pricePerUnit !== undefined && record.pricePerUnit !== null && Number.isFinite(Number(record.pricePerUnit))
        ? Number(record.pricePerUnit)
        : Number(prod?.sellPrice ?? 0);
    const gstVal =
      record.gstPercent !== undefined && record.gstPercent !== null && Number.isFinite(Number(record.gstPercent))
        ? Number(record.gstPercent)
        : Number(prod?.gstPercent ?? 0);
    const subVal = roundMoney2(qtyVal * rateVal);
    const grandVal =
      record.grandTotal !== undefined && record.grandTotal !== null && Number(record.grandTotal) > 0
        ? Number(record.grandTotal)
        : roundMoney2(subVal + (subVal * gstVal) / 100);

    return [
      {
        productId: record.productId,
        productName: record.productName || prod?.name || undefined,
        godown: normalizeGodownValue(record.godown, companyGodownsList),
        quantity: qtyVal,
        pricePerUnit: rateVal,
        gstPercent: gstVal,
        subTotal: subVal,
        grandTotal: grandVal,
        packingType: (record as any).packingType || prod?.packingType || prod?.unit || undefined,
        unit: (record as any).unit || prod?.unit || undefined,
        buyPrice: Number((record as any).buyPrice ?? prod?.buyPrice ?? 0),
        expiryDate: record.expiryDate || undefined,
      },
    ];
  }

  return [];
}

/**
 * Pure state-builder that turns a Sales Quotation, Delivery Note, Order Slip handoff,
 * or History edit record into the complete SalesPage form state so zero fields are dropped
 * and stale draft fields from a previous bill never bleed into a converted quotation.
 */
export function buildSalesFormHydrationFromRecord(params: {
  record: SalesEditRecordHandoff | null | undefined;
  transactionType: SalesTransactionType;
  products: Product[];
  customers: Customer[];
  companyGodownsList: string[];
  todayIso: string;
}): SalesFormHydrationResult {
  const { record, transactionType, products, customers, companyGodownsList, todayIso } = params;
  const noop: SalesFormHydrationResult = {
    shouldApply: false,
    isQuotation: false,
    isDeliveryNote: false,
    isConversion: false,
    cartItems: [],
    selectedCustomerId: "",
    customerSearch: "",
    customerViberNumber: "",
    salesPerson: "",
    salesPriceTier: "none",
    discountVal: "",
    discountType: "flat",
    resetCashManualEdit: false,
    editingEntryId: "",
    editingInvoiceNo: "",
    selectedPullQuotationId: "",
    selectedPullDeliveryNoteId: "",
    selectedPullDeliveryNoteNo: "",
    note: "",
  };

  if (!record) return noop;

  // Strict target guard: if this handoff explicitly targets a specific Sales screen (e.g. "billing"),
  // another Sales screen (e.g. "quotation") must NEVER consume or clear it.
  if (record.__targetTransactionType && record.__targetTransactionType !== transactionType) {
    return noop;
  }

  const isMatchingType =
    record.type === "out" || (transactionType === "credit_note" && record.type === "in");
  if (!isMatchingType) return noop;

  const subLower = String(record.subType || "").trim().toLowerCase();
  const invUpper = String(record.invoiceNo || "").trim().toUpperCase();
  const isQuotation =
    subLower === "quotation" ||
    subLower === "sales-quotation" ||
    invUpper.startsWith("QTN");
  const isDeliveryNote =
    subLower === "delivery_note" ||
    subLower === "sales-delivery" ||
    invUpper.startsWith("DN") ||
    invUpper.startsWith("DEL") ||
    invUpper.startsWith("DLN");

  const isQtnConversion = (transactionType === "billing" || transactionType === "delivery_note") && isQuotation;
  const isDnConversion = transactionType === "billing" && isDeliveryNote;
  const isConversion = isQtnConversion || isDnConversion;

  const cartItems = hydrateLineItemsFromRecord(record, products, companyGodownsList);

  const partnerKey = normalizePartnerNameKey(record.partner);
  const matchedCust = partnerKey
    ? (customers || []).find((c) => c && normalizePartnerNameKey(c.name) === partnerKey)
    : undefined;

  const selectedCustomerId = matchedCust ? matchedCust.id : "";
  const customerSearch = matchedCust ? matchedCust.name : String(record.partner || "").trim();
  const customerViberNumber =
    String(record.partnerViberNumber || "").trim() ||
    (record.partnerPhone && record.partnerPhone !== "N/A" ? String(record.partnerPhone).trim() : "") ||
    String(matchedCust?.viberNumber || matchedCust?.phone || "").trim();

  const salesPerson = String(record.salesPerson || (record as any).purchasePerson || "").trim();
  const salesPriceTier = normalizeSalesPriceTier(record.priceTier);

  const rawDiscountVal =
    record.discountVal !== undefined && record.discountVal !== null
      ? String(record.discountVal).trim()
      : "";
  const discountType: "flat" | "percent" =
    record.discountType === "percent" || rawDiscountVal.includes("%") ? "percent" : "flat";
  const discountVal = rawDiscountVal;

  const date = isConversion ? todayIso : record.date || undefined;
  const dueDate = record.dueDate || undefined;

  let paymentType: "cash" | "credit" | undefined;
  let splitInputs: SplitPaymentInputs | undefined;
  let resetCashManualEdit = false;

  if (transactionType === "billing") {
    const hydratedPay = hydrateCashBillingPaymentState({
      paymentType: record.paymentType,
      payments: record.payments,
      grandTotal: record.grandTotal,
    });
    const cashLocked = isSalesBillingCashLocked({
      transactionType: "billing",
      partnerName: customerSearch,
      editingEntry: isConversion ? null : (record as StockEntry),
    }).locked;
    paymentType = cashLocked ? "cash" : hydratedPay.billingMode;
    splitInputs = paymentType === "cash" ? hydratedPay.splitInputs : { ...EMPTY_SPLIT_PAYMENT_INPUTS };
    resetCashManualEdit = true;
  } else if (record.paymentType) {
    paymentType = record.paymentType === "credit" ? "credit" : "cash";
  }

  const refStr =
    record.invoiceNo || (record.id ? `INV-${String(record.id).slice(0, 6)}` : "");

  if (isQtnConversion) {
    return {
      shouldApply: true,
      isQuotation,
      isDeliveryNote,
      isConversion: true,
      cartItems,
      selectedCustomerId,
      customerSearch,
      customerViberNumber,
      salesPerson,
      salesPriceTier,
      discountVal,
      discountType,
      date,
      dueDate,
      paymentType,
      splitInputs,
      resetCashManualEdit,
      editingEntryId: "",
      editingInvoiceNo: "",
      selectedPullQuotationId: String(record.id || record.invoiceNo || ""),
      selectedPullDeliveryNoteId: "",
      selectedPullDeliveryNoteNo: "",
      note: buildConvertedQuotationNote(
        refStr,
        record.note,
        transactionType === "delivery_note" ? "delivery_note" : "billing"
      ),
    };
  }

  if (isDnConversion) {
    return {
      shouldApply: true,
      isQuotation,
      isDeliveryNote,
      isConversion: true,
      cartItems,
      selectedCustomerId,
      customerSearch,
      customerViberNumber,
      salesPerson,
      salesPriceTier,
      discountVal,
      discountType,
      date,
      dueDate,
      paymentType,
      splitInputs,
      resetCashManualEdit,
      editingEntryId: "",
      editingInvoiceNo: "",
      selectedPullQuotationId: "",
      selectedPullDeliveryNoteId: String(record.id || ""),
      selectedPullDeliveryNoteNo: String(record.invoiceNo || ""),
      note: `Converted from Delivery Note #${refStr}`,
    };
  }

  return {
    shouldApply: true,
    isQuotation,
    isDeliveryNote,
    isConversion: false,
    cartItems,
    selectedCustomerId,
    customerSearch,
    customerViberNumber,
    salesPerson,
    salesPriceTier,
    discountVal,
    discountType,
    date,
    dueDate,
    paymentType,
    splitInputs,
    resetCashManualEdit,
    holdStock: transactionType === "quotation" && isQuotation ? Boolean(record.holdStock) : undefined,
    editingEntryId: String(record.id || ""),
    editingInvoiceNo: String(record.invoiceNo || refStr),
    selectedPullQuotationId: String(record.pulledQuotationId || record.quotationNo || ""),
    selectedPullDeliveryNoteId: "",
    selectedPullDeliveryNoteNo: String(record.deliveryNoteNo || ""),
    fromGodown: transactionType === "stock_transfer" ? record.fromGodown : undefined,
    targetGodown: transactionType === "stock_transfer" ? record.targetGodown : undefined,
    note: String(record.note || ""),
  };
}
