import type { InvoiceItem, Product, StockEntry } from "../types";

export interface EntryPhotoAttachment {
  url: string;
  productName: string;
  packingType?: string;
  quantity?: number;
  godown?: string;
  itemIndex: number;
  sourceEntryId: string;
  sourceInvoiceNo?: string;
  sourceLabel: string;
}

const normRef = (val?: string | null): string =>
  String(val || "").replace(/^#/, "").trim().toLowerCase();

const stripDocPrefix = (val?: string | null): string =>
  normRef(val).replace(/^(dn|dln|grn|inv|bill|pur|qtn|po)-/i, "").trim();

const extractNoteDocRef = (note?: string | null): string => {
  const m = String(note || "").match(/(?:sales bill|purchase bill|delivery note|grn)\s*#([a-z0-9\-]+)/i);
  return m ? normRef(m[1]) : "";
};

/**
 * Determine whether two entries are linked siblings (e.g. Sales Bill <-> Delivery Note,
 * Purchase Bill <-> GRN) so delivery / receipt photos stay synced and viewable from either side.
 */
export function areEntriesLinkedForDelivery(a?: StockEntry | null, b?: StockEntry | null): boolean {
  if (!a || !b) return false;
  if (a.id && b.id && a.id === b.id) return true;
  if (a.type && b.type && a.type !== b.type) return false;

  const aInv = normRef(a.invoiceNo);
  const bInv = normRef(b.invoiceNo);
  const aBase = stripDocPrefix(a.invoiceNo);
  const bBase = stripDocPrefix(b.invoiceNo);

  if (aBase && bBase && aBase === bBase && aInv !== bInv) {
    // Same core number across prefix siblings like INV-123 <-> DN-INV-123 or PUR-123 <-> GRN-PUR-123
    const aIsPrefixDoc = /^(dn|dln|grn)-/i.test(aInv);
    const bIsPrefixDoc = /^(dn|dln|grn)-/i.test(bInv);
    if (aIsPrefixDoc !== bIsPrefixDoc) return true;
  }

  const aId = normRef(a.id);
  const bId = normRef(b.id);
  const aBilled = normRef(a.billedInvoiceNo);
  const bBilled = normRef(b.billedInvoiceNo);
  const aDn = normRef(a.deliveryNoteNo);
  const bDn = normRef(b.deliveryNoteNo);
  const aGrn = normRef(a.grnNo);
  const bGrn = normRef(b.grnNo);
  const aPulledGrn = normRef((a as any).pulledGrnId);
  const bPulledGrn = normRef((b as any).pulledGrnId);
  const aNoteRef = extractNoteDocRef(a.note);
  const bNoteRef = extractNoteDocRef(b.note);

  if (aBilled && (bInv === aBilled || bId === aBilled)) return true;
  if (bBilled && (aInv === bBilled || aId === bBilled)) return true;
  if (aDn && (bInv === aDn || bId === aDn)) return true;
  if (bDn && (aInv === bDn || aId === bDn)) return true;
  if (aGrn && (bInv === aGrn || bId === aGrn)) return true;
  if (bGrn && (aInv === bGrn || aId === bGrn)) return true;
  if (aPulledGrn && (bId === aPulledGrn || bInv === aPulledGrn)) return true;
  if (bPulledGrn && (aId === bPulledGrn || aInv === bPulledGrn)) return true;
  if (aNoteRef && (bInv === aNoteRef || bId === aNoteRef)) return true;
  if (bNoteRef && (aInv === bNoteRef || aId === bNoteRef)) return true;

  return false;
}

/** Return the entry plus any linked sibling entries (Delivery Note <-> Sales Bill, GRN <-> Purchase Bill). */
export function getLinkedEntriesForPhotos(
  entry: StockEntry | null | undefined,
  allEntries: StockEntry[] = []
): StockEntry[] {
  if (!entry) return [];
  const out: StockEntry[] = [entry];
  const seenIds = new Set<string>([entry.id]);
  for (const candidate of allEntries || []) {
    if (!candidate || !candidate.id || seenIds.has(candidate.id)) continue;
    if (areEntriesLinkedForDelivery(entry, candidate)) {
      seenIds.add(candidate.id);
      out.push(candidate);
    }
  }
  return out;
}

function getSourceLabel(entry: StockEntry): string {
  const sub = String(entry.subType || "").toLowerCase();
  const inv = String(entry.invoiceNo || "").toUpperCase();
  if (sub === "delivery_note" || sub === "sales-delivery" || inv.startsWith("DN-") || /^DN\d/.test(inv) || inv.startsWith("DLN-")) {
    return "Delivery Note";
  }
  if (sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn" || inv.startsWith("GRN")) {
    return "GRN";
  }
  if (sub === "quotation" || inv.startsWith("QTN")) return "Sales Quotation";
  if (sub === "purchase_order" || inv.startsWith("PO")) return "Purchase Order";
  if (sub === "logistics" || inv.startsWith("LOG")) return "Logistics";
  return entry.type === "in" ? "Purchase Bill" : "Sales Invoice";
}

/**
 * Resolve the delivery / receipt photo URL for one product line item, checking the item first
 * and falling back to the matching item on any linked sibling entry.
 */
export function getResolvedItemDeliveryPhoto(
  entry: StockEntry,
  item: InvoiceItem,
  itemIndex: number,
  allEntries: StockEntry[] = []
): string {
  const direct = String((item as any)?.deliveryPhoto || "").trim();
  if (direct) return direct;

  for (const sibling of getLinkedEntriesForPhotos(entry, allEntries)) {
    if (sibling.id === entry.id) continue;
    const sItems = Array.isArray(sibling.items) ? sibling.items : [];
    const byIdx = sItems[itemIndex];
    if (byIdx && String((byIdx as any)?.deliveryPhoto || "").trim()) {
      const sameProd = !item.productId || !byIdx.productId || byIdx.productId === item.productId;
      if (sameProd) return String((byIdx as any).deliveryPhoto).trim();
    }
    if (item.productId) {
      const byProd = sItems.find(
        (it) => it && it.productId === item.productId && String((it as any)?.deliveryPhoto || "").trim()
      );
      if (byProd) return String((byProd as any).deliveryPhoto).trim();
    }
  }
  return "";
}

/**
 * Collect every unique attached delivery / receipt photo for an entry AND its linked sibling documents
 * (e.g. viewing a Sales Bill also surfaces photos attached on its Delivery Note, and viewing a Purchase Bill
 * surfaces photos attached on its GRN).
 */
export function getEntryDeliveryPhotos(
  entry: StockEntry | null | undefined,
  allEntries: StockEntry[] = [],
  products: Product[] = []
): EntryPhotoAttachment[] {
  if (!entry) return [];
  const linked = getLinkedEntriesForPhotos(entry, allEntries);
  const result: EntryPhotoAttachment[] = [];
  const seenUrls = new Set<string>();

  const pushPhoto = (
    rawUrl: unknown,
    sourceEntry: StockEntry,
    itemIndex: number,
    item?: Partial<InvoiceItem> & { productName?: string }
  ) => {
    const url = String(rawUrl || "").trim();
    if (!url || seenUrls.has(url)) return;
    seenUrls.add(url);

    const prod = item?.productId
      ? products.find((p) => p && p.id === item.productId)
      : sourceEntry.productId
        ? products.find((p) => p && p.id === sourceEntry.productId)
        : undefined;

    result.push({
      url,
      productName:
        (item as any)?.productName ||
        prod?.name ||
        sourceEntry.productName ||
        `Item #${itemIndex + 1}`,
      packingType: item?.packingType || sourceEntry.packingType,
      quantity: item?.quantity ?? sourceEntry.quantity,
      godown: item?.godown || sourceEntry.godown,
      itemIndex,
      sourceEntryId: sourceEntry.id,
      sourceInvoiceNo: sourceEntry.invoiceNo,
      sourceLabel: getSourceLabel(sourceEntry),
    });
  };

  for (const src of linked) {
    const srcItems = Array.isArray(src.items) ? src.items : [];
    srcItems.forEach((it, idx) => {
      if (it) pushPhoto((it as any).deliveryPhoto, src, idx, it);
    });
    if ((src as any).deliveryPhoto) {
      pushPhoto((src as any).deliveryPhoto, src, 0);
    }
  }

  return result;
}
