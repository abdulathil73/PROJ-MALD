import type { Product, StockEntry } from "../types";
import { getPackingMultiplier } from "../packingUtils";

export const SALES_BILL_HOLD_HOURS = 6;
export const SALES_BILL_HOLD_DURATION_MS = SALES_BILL_HOLD_HOURS * 60 * 60 * 1000;

export interface HoldingQuotationDetail {
  id: string;
  refNo: string;
  partner: string;
  qty: number;
  godown: string;
  expiryDate?: string;
  sourceType?: "quotation" | "sales_bill";
  holdExpiresAt?: string;
  remainingMs?: number;
}

export interface HeldStockSummary {
  /** Base stock units held for a specific (productId, godown). If godown is omitted, returns total across all godowns. */
  getHeldQty: (productId: string, godown?: string) => number;
  /** Detailed list of active quotations holding stock for a product (optionally filtered by godown). */
  getHoldingQuotations: (productId: string, godown?: string) => HoldingQuotationDetail[];
  /** Active holding quotations count (after exclusion). */
  activeHoldingCount: number;
}

export function normalizeHoldGodown(raw?: string, fallbackGodown = "A"): string {
  const s = String(raw || "").trim();
  if (!s || s === "1" || s.toLowerCase() === "godown 1") {
    return fallbackGodown || "A";
  }
  return s.replace(/^Godown\s+/i, "").trim();
}

export function isQuotationEntry(entry?: StockEntry | null): boolean {
  if (!entry || entry.type !== "out") return false;
  const sub = String(entry.subType || "").toLowerCase();
  return (
    sub === "quotation" ||
    sub === "sales-quotation" ||
    Boolean(entry.invoiceNo && entry.invoiceNo.toUpperCase().startsWith("QTN"))
  );
}

export function isQuotationCancelled(entry?: StockEntry | null): boolean {
  if (!entry) return false;
  return Boolean(
    entry.isCancelled ||
      String(entry.quotationStatus || "").toLowerCase() === "cancelled"
  );
}

export function getQuotationRefNo(q: StockEntry): string {
  return q.invoiceNo || `QTN-${(q.id || "").slice(0, 6)}`;
}

export function getUsedQuotationRefs(entries: StockEntry[] = []): Set<string> {
  const used = new Set<string>();
  for (const en of entries || []) {
    if (!en || isQuotationEntry(en) || isQuotationCancelled(en)) continue;
    if (en.quotationNo) {
      const raw = String(en.quotationNo).trim();
      if (raw) {
        used.add(raw);
        used.add(raw.toLowerCase());
      }
    }
    if (en.pulledQuotationId) {
      const pid = String(en.pulledQuotationId).trim();
      if (pid) {
        used.add(pid);
        used.add(pid.toLowerCase());
      }
    }
  }
  return used;
}

export function isQuotationBilled(q: StockEntry, usedRefs: Set<string>): boolean {
  if (!q) return false;
  if (q.isBilled || q.billedInvoiceNo || String(q.quotationStatus || "").toLowerCase() === "billed") {
    return true;
  }
  const qInvoice = String(q.invoiceNo || "").trim();
  const qId = String(q.id || "").trim();
  const qIdShort = `QTN-${qId.slice(0, 6)}`;
  return (
    (Boolean(qInvoice) && (usedRefs.has(qInvoice) || usedRefs.has(qInvoice.toLowerCase()))) ||
    (Boolean(qId) && (usedRefs.has(qId) || usedRefs.has(qId.toLowerCase()))) ||
    usedRefs.has(qIdShort) ||
    usedRefs.has(qIdShort.toLowerCase())
  );
}

export function matchesQuotationIdentifier(q: StockEntry, identifier?: string): boolean {
  const target = String(identifier || "").trim().toLowerCase();
  if (!target || !q) return false;
  const qId = String(q.id || "").trim().toLowerCase();
  const qInv = String(q.invoiceNo || "").trim().toLowerCase();
  const qShort = `qtn-${qId.slice(0, 6)}`;
  return target === qId || (Boolean(qInv) && target === qInv) || target === qShort;
}

export function normalizePartnerNameKey(raw?: string | null): string {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function entryMatchesActiveCompany(
  entry?: StockEntry | null,
  activeCompanyId?: string
): boolean {
  if (!entry) return false;
  if (!activeCompanyId || activeCompanyId === "all") return true;
  const entryCompanyId = String((entry as any).companyId || "").trim().toLowerCase();
  if (!entryCompanyId) return true;
  return entryCompanyId === String(activeCompanyId).trim().toLowerCase();
}

/** Quotations eligible to appear in Pull Quotation (excludes billed, cancelled, other companies, and other customers when a customer is selected). When `requireCustomer` is true, returns empty until a customer is selected/entered. */
export function getPullableQuotations(
  entries: StockEntry[] = [],
  options?: {
    activeCompanyId?: string;
    customerName?: string;
    requireCustomer?: boolean;
  }
): StockEntry[] {
  const targetPartnerKey = normalizePartnerNameKey(options?.customerName);
  if (options?.requireCustomer && !targetPartnerKey) {
    return [];
  }

  const companyScoped = (entries || []).filter((e) =>
    entryMatchesActiveCompany(e, options?.activeCompanyId)
  );
  const usedRefs = getUsedQuotationRefs(companyScoped);

  return companyScoped.filter((q) => {
    if (!isQuotationEntry(q)) return false;
    if (isQuotationCancelled(q)) return false;
    if (isQuotationBilled(q, usedRefs)) return false;
    if (targetPartnerKey) {
      return normalizePartnerNameKey(q.partner) === targetPartnerKey;
    }
    return true;
  });
}

/** Delivery notes eligible to appear in Sales Billing -> Pull Delivery Note (excludes billed, auto-generated, other companies, and other customers when a customer is selected). When `requireCustomer` is true, returns empty until a customer is selected/entered. */
export function getPullableDeliveryNotes(
  entries: StockEntry[] = [],
  options?: {
    activeCompanyId?: string;
    customerName?: string;
    requireCustomer?: boolean;
  }
): StockEntry[] {
  const targetPartnerKey = normalizePartnerNameKey(options?.customerName);
  if (options?.requireCustomer && !targetPartnerKey) {
    return [];
  }

  const companyScoped = (entries || []).filter((e) =>
    entryMatchesActiveCompany(e, options?.activeCompanyId)
  );
  const usedDNRefs = new Set<string>();

  companyScoped.forEach((en) => {
    if (!en || en.type !== "out") return;
    const isSalesBill = en.subType === "billing" || en.subType === "sales" || !en.subType;
    if (!isSalesBill) return;

    if (en.deliveryNoteNo) {
      const raw = en.deliveryNoteNo.trim();
      const clean = raw.toLowerCase().replace(/^(dn|inv|dln)-?/, "");
      usedDNRefs.add(raw);
      usedDNRefs.add(raw.toLowerCase());
      if (clean) usedDNRefs.add(clean);
    }
    if (en.note) {
      const matches = en.note.match(/(?:Delivery Note|DN) #?([A-Za-z0-9\/\-\.]+)/gi);
      if (matches) {
        matches.forEach((m) => {
          const cleaned = m.replace(/^(?:Delivery Note|DN) #?/i, "").trim();
          if (cleaned) {
            usedDNRefs.add(cleaned);
            usedDNRefs.add(cleaned.toLowerCase());
            usedDNRefs.add(cleaned.toLowerCase().replace(/^(dn|inv|dln)-?/, ""));
          }
        });
      }
      const numMatches = en.note.match(/\d{5,}/g);
      if (numMatches) {
        numMatches.forEach((num) => usedDNRefs.add(num));
      }
    }
  });

  return companyScoped.filter((e) => {
    if (!e || e.type !== "out") return false;
    if ((e as any).isBilled || (e as any).billedInvoiceNo) return false;

    const isDN =
      e.subType === "delivery_note" ||
      e.subType === "sales-delivery" ||
      Boolean(e.invoiceNo && (e.invoiceNo.startsWith("DLN") || e.invoiceNo.startsWith("DN"))) ||
      Boolean(e.note && e.note.toLowerCase().includes("delivery note"));
    if (!isDN) return false;

    // Exclude auto-generated DN entries created when posting direct Sales Bills
    if (e.note && e.note.toLowerCase().includes("auto-generated")) return false;

    if (targetPartnerKey && normalizePartnerNameKey(e.partner) !== targetPartnerKey) {
      return false;
    }

    const eInv = (e.invoiceNo || "").trim();
    const eInvLower = eInv.toLowerCase();
    const eCleanNum = eInvLower.replace(/^(dn|inv|dln)-?/, "");
    const eId = (e.id || "").toLowerCase();

    if (
      (eInv && usedDNRefs.has(eInv)) ||
      (eInvLower && usedDNRefs.has(eInvLower)) ||
      (eCleanNum && usedDNRefs.has(eCleanNum)) ||
      (eId && usedDNRefs.has(eId))
    ) {
      return false;
    }

    const hasConvertedBill = companyScoped.some((other) => {
      if (!other || other.id === e.id || other.type !== "out") return false;
      const isSalesBill = other.subType === "billing" || other.subType === "sales" || !other.subType;
      if (!isSalesBill) return false;

      const oDN = (other.deliveryNoteNo || "").toLowerCase().trim();
      const oDNClean = oDN.replace(/^(dn|inv|dln)-?/, "");
      const oNote = (other.note || "").toLowerCase();

      if (
        (oDN && (oDN === eInvLower || oDN === eId)) ||
        (oDNClean && eCleanNum && oDNClean === eCleanNum) ||
        (oNote && eInv && oNote.includes(eInvLower)) ||
        (oNote && eCleanNum && oNote.includes(eCleanNum)) ||
        (oNote && eId && oNote.includes(eId))
      ) {
        return true;
      }

      if (
        other.partner &&
        e.partner &&
        normalizePartnerNameKey(other.partner) === normalizePartnerNameKey(e.partner)
      ) {
        const otherItems = other.items || [];
        const eItems = e.items || [];

        if (otherItems.length > 0 && eItems.length > 0) {
          const otherTotalQty = otherItems.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
          const eTotalQty = eItems.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);

          if (otherItems.length === eItems.length && Math.abs(otherTotalQty - eTotalQty) < 0.01) {
            return true;
          }
        } else if (other.quantity && e.quantity && Number(other.quantity) === Number(e.quantity)) {
          return true;
        }
      }

      return false;
    });

    if (hasConvertedBill) return false;
    return true;
  });
}

/** Returns true if this quotation is currently holding/reserving stock from other bills. */
export function isActiveHoldingQuotation(
  q: StockEntry,
  usedRefs: Set<string>,
  excludeQuotationId?: string,
  excludeQuotationNo?: string
): boolean {
  if (!isQuotationEntry(q)) return false;
  if (!q.holdStock) return false;
  if (isQuotationCancelled(q)) return false;
  if (isQuotationBilled(q, usedRefs)) return false;
  if (excludeQuotationId && matchesQuotationIdentifier(q, excludeQuotationId)) return false;
  if (excludeQuotationNo && matchesQuotationIdentifier(q, excludeQuotationNo)) return false;
  return true;
}

function normHoldRef(raw?: string | null): string {
  return String(raw || "").replace(/^#/, "").trim().toLowerCase();
}

/** True if entry is a posted Sales Billing invoice (Cash or Credit — excludes quotations, DNs, returns, transfers). */
export function isPostedSalesBillEntry(entry?: StockEntry | null): boolean {
  if (!entry || entry.type !== "out") return false;
  if (isQuotationCancelled(entry)) return false;
  const sub = String(entry.subType || "").trim().toLowerCase();
  if (sub && sub !== "billing" && sub !== "sales") return false;
  const inv = String(entry.invoiceNo || "").trim().toUpperCase();
  if (
    inv.startsWith("QTN") ||
    inv.startsWith("DN") ||
    inv.startsWith("DLN") ||
    inv.startsWith("CRN") ||
    inv.startsWith("TRN") ||
    inv.startsWith("LOG")
  ) {
    return false;
  }
  const note = String(entry.note || "").toLowerCase();
  if (note.includes("auto-generated delivery note")) return false;
  return true;
}

function isDeliveryNoteEntry(entry?: StockEntry | null): boolean {
  if (!entry || entry.type !== "out") return false;
  const sub = String(entry.subType || "").trim().toLowerCase();
  const inv = String(entry.invoiceNo || "").trim().toUpperCase();
  return (
    sub === "delivery_note" ||
    sub === "sales-delivery" ||
    inv.startsWith("DN-") ||
    inv.startsWith("DLN-") ||
    String(entry.id || "").toLowerCase().startsWith("entry_dn_")
  );
}

/** Parse posting timestamp (ms) from entry metadata (createdAt, postedAt, holdExpiresAt, or epoch id). */
export function getSalesBillPostedAtMs(entry?: StockEntry | null): number | null {
  if (!entry) return null;
  const anyE = entry as any;
  const rawPosted = anyE.postedAt || anyE.createdAt || anyE.created_at;
  if (rawPosted) {
    const t = Date.parse(String(rawPosted));
    if (Number.isFinite(t)) return t;
  }
  const rawExpires = anyE.holdExpiresAt || anyE.holdUntil;
  if (rawExpires) {
    const t = Date.parse(String(rawExpires));
    if (Number.isFinite(t)) return t - SALES_BILL_HOLD_DURATION_MS;
  }
  const idMatch = String(entry.id || "").match(/^entry_(?:dn_)?(\d{13})(?:_|$)/);
  if (idMatch) {
    const t = Number(idMatch[1]);
    if (Number.isFinite(t) && t > 1_500_000_000_000) return t;
  }
  return null;
}

function getSalesBillHoldExpiresAtMs(entry?: StockEntry | null): number | null {
  if (!entry) return null;
  const anyE = entry as any;
  const rawExpires = anyE.holdExpiresAt || anyE.holdUntil;
  if (rawExpires) {
    const t = Date.parse(String(rawExpires));
    if (Number.isFinite(t)) return t;
  }
  const postedMs = getSalesBillPostedAtMs(entry);
  return postedMs !== null ? postedMs + SALES_BILL_HOLD_DURATION_MS : null;
}

function findLinkedDeliveryNoteForBill(bill: StockEntry, entries: StockEntry[]): StockEntry | null {
  const bId = normHoldRef(bill.id);
  const bInv = normHoldRef(bill.invoiceNo);
  const bDnNo = normHoldRef(bill.deliveryNoteNo);
  const bDnClean = bDnNo.replace(/^(?:dn|dln|inv)-?/, "");

  for (const e of entries || []) {
    if (!e || e.id === bill.id || !isDeliveryNoteEntry(e)) continue;
    const eId = normHoldRef(e.id);
    const eInv = normHoldRef(e.invoiceNo);
    const eInvClean = eInv.replace(/^(?:dn|dln|inv)-?/, "");
    const eBilled = normHoldRef(e.billedInvoiceNo);
    const eNote = String(e.note || "").toLowerCase();

    if (
      (bDnNo && (eInv === bDnNo || eId === bDnNo || (bDnClean && eInvClean === bDnClean))) ||
      (bInv && (eInv === `dn-${bInv}` || eBilled === bInv || eNote.includes(`sales bill #${bInv}`))) ||
      (bId && eBilled === bId)
    ) {
      return e;
    }
  }
  return null;
}

function findLinkedSalesBillForDeliveryNote(dn: StockEntry, entries: StockEntry[]): StockEntry | null {
  const dnInv = normHoldRef(dn.invoiceNo);
  const strippedInv = dnInv.replace(/^dn-/, "");
  const dnBilled = normHoldRef(dn.billedInvoiceNo);
  const noteBillMatch = String(dn.note || "").match(/sales bill #([a-z0-9\-]+)/i);
  const noteBillRef = noteBillMatch ? normHoldRef(noteBillMatch[1]) : "";

  for (const e of entries || []) {
    if (!e || e.id === dn.id || !isPostedSalesBillEntry(e)) continue;
    const eId = normHoldRef(e.id);
    const eInv = normHoldRef(e.invoiceNo);
    const eDnNo = normHoldRef(e.deliveryNoteNo);
    if (
      (dnBilled && (eInv === dnBilled || eId === dnBilled)) ||
      (strippedInv && strippedInv !== dnInv && eInv === strippedInv) ||
      (noteBillRef && eInv === noteBillRef) ||
      (dnInv && eDnNo === dnInv)
    ) {
      return e;
    }
  }
  return null;
}

function isLineItemDeliveredOnEntry(
  entry: StockEntry | null | undefined,
  item: { productId?: string; godown?: string; deliveryStatus?: string },
  idx: number,
  fallbackGodown: string
): boolean {
  if (!entry) return false;
  if (item.deliveryStatus) return item.deliveryStatus === "delivered";
  const pds = entry.productDeliveryStatus || {};
  if (pds[`${idx}`]) return pds[`${idx}`] === "delivered";
  if (item.productId && pds[`${item.productId}_${idx}`]) {
    return pds[`${item.productId}_${idx}`] === "delivered";
  }
  if (item.productId && pds[item.productId]) return pds[item.productId] === "delivered";
  const gds = entry.godownDeliveryStatus || {};
  const rawG = item.godown || entry.godown || fallbackGodown;
  if (rawG && gds[rawG]) return gds[rawG] === "delivered";
  const normG = normalizeHoldGodown(rawG, fallbackGodown);
  if (normG && gds[normG]) return gds[normG] === "delivered";
  return entry.deliveryStatus === "delivered";
}

function isBillLineDelivered(
  bill: StockEntry,
  linkedDn: StockEntry | null,
  item: { productId?: string; godown?: string; deliveryStatus?: string },
  idx: number,
  fallbackGodown: string
): boolean {
  if (isLineItemDeliveredOnEntry(bill, item, idx, fallbackGodown)) return true;
  if (!linkedDn) return false;
  const dnItems = linkedDn.items || [];
  const normG = normalizeHoldGodown(item.godown || bill.godown, fallbackGodown).toUpperCase();
  const dnItemAtIdx = dnItems[idx];
  if (
    dnItemAtIdx &&
    dnItemAtIdx.productId === item.productId &&
    normalizeHoldGodown(dnItemAtIdx.godown || linkedDn.godown, fallbackGodown).toUpperCase() === normG
  ) {
    if (isLineItemDeliveredOnEntry(linkedDn, dnItemAtIdx, idx, fallbackGodown)) return true;
  }
  const matchedDnIdx = dnItems.findIndex(
    (di) =>
      di &&
      di.productId === item.productId &&
      normalizeHoldGodown(di.godown || linkedDn.godown, fallbackGodown).toUpperCase() === normG
  );
  if (matchedDnIdx >= 0) {
    if (isLineItemDeliveredOnEntry(linkedDn, dnItems[matchedDnIdx], matchedDnIdx, fallbackGodown)) {
      return true;
    }
  }
  return linkedDn.deliveryStatus === "delivered";
}

export function formatHoldRemainingLabel(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "Expired";
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  if (totalMinutes <= 1) return "<1m left";
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours <= 0) return `${mins}m left`;
  return mins > 0 ? `${hours}h ${mins}m left` : `${hours}h left`;
}

export interface SalesBillHoldStatus {
  hasHoldTracking: boolean;
  isHolding: boolean;
  isDelivered: boolean;
  isExpired: boolean;
  postedAtMs: number | null;
  holdExpiresAtMs: number | null;
  remainingMs: number;
  remainingLabel: string;
}

/**
 * Computes live 6-hour hold status for either a posted Sales Bill (Cash/Credit) or its linked Delivery Note.
 * - Held immediately when posted, until accepted & marked delivered in Delivery Note.
 * - Automatically released once 6 hours pass from posting time.
 */
export function getSalesBillHoldStatus(
  entry: StockEntry | null | undefined,
  entries: StockEntry[] = [],
  nowMs: number = Date.now(),
  fallbackGodown = "A"
): SalesBillHoldStatus {
  const empty: SalesBillHoldStatus = {
    hasHoldTracking: false,
    isHolding: false,
    isDelivered: false,
    isExpired: false,
    postedAtMs: null,
    holdExpiresAtMs: null,
    remainingMs: 0,
    remainingLabel: "",
  };
  if (!entry) return empty;

  let bill: StockEntry | null = null;
  let linkedDn: StockEntry | null = null;
  if (isPostedSalesBillEntry(entry)) {
    bill = entry;
    linkedDn = findLinkedDeliveryNoteForBill(entry, entries);
  } else if (isDeliveryNoteEntry(entry)) {
    linkedDn = entry;
    bill = findLinkedSalesBillForDeliveryNote(entry, entries);
  }
  if (!bill) return empty;

  const postedAtMs = getSalesBillPostedAtMs(bill) ?? getSalesBillPostedAtMs(linkedDn);
  const holdExpiresAtMs = getSalesBillHoldExpiresAtMs(bill) ?? (postedAtMs !== null ? postedAtMs + SALES_BILL_HOLD_DURATION_MS : null);
  if (holdExpiresAtMs === null) return empty;

  const billItems =
    bill.items && bill.items.length > 0
      ? bill.items
      : bill.productId && bill.quantity
      ? [{ productId: bill.productId, godown: bill.godown || fallbackGodown, deliveryStatus: bill.deliveryStatus }]
      : [];

  const allDelivered =
    billItems.length > 0
      ? billItems.every((it, idx) => isBillLineDelivered(bill!, linkedDn, it, idx, fallbackGodown))
      : bill.deliveryStatus === "delivered" || linkedDn?.deliveryStatus === "delivered";

  const remainingMs = Math.max(0, holdExpiresAtMs - nowMs);
  const isExpired = !allDelivered && remainingMs <= 0;
  const isHolding = !allDelivered && remainingMs > 0;

  return {
    hasHoldTracking: true,
    isHolding,
    isDelivered: allDelivered,
    isExpired,
    postedAtMs,
    holdExpiresAtMs,
    remainingMs,
    remainingLabel: isHolding ? formatHoldRemainingLabel(remainingMs) : "",
  };
}

/**
 * Computes stock quantities currently held by:
 * 1. Active (unbilled, uncancelled) quotations with `holdStock === true`.
 * 2. Posted Sales Bills (Cash OR Credit) awaiting Delivery Note acceptance & delivery,
 *    held for up to 6 hours from posting and automatically released upon delivery or after 6 hours.
 */
export function computeHeldStockSummary(
  entries: StockEntry[] = [],
  products: Product[] = [],
  options?: {
    excludeQuotationId?: string;
    excludeQuotationNo?: string;
    excludeEntryId?: string;
    fallbackGodown?: string;
    activeCompanyId?: string;
    nowMs?: number;
  }
): HeldStockSummary {
  const fallbackGodown = options?.fallbackGodown || "A";
  const nowMs = options?.nowMs ?? Date.now();
  const productMap = new Map<string, Product>();
  for (const p of products || []) {
    if (p && p.id) productMap.set(p.id, p);
  }

  const scopedEntries = (entries || []).filter((e) => {
    if (!e) return false;
    if (
      options?.activeCompanyId &&
      options.activeCompanyId !== "all" &&
      (e as any).companyId
    ) {
      return (e as any).companyId === options.activeCompanyId;
    }
    return true;
  });

  const usedRefs = getUsedQuotationRefs(scopedEntries);
  const byProdGodown = new Map<string, number>();
  const byProdTotal = new Map<string, number>();
  const detailsByProd = new Map<string, HoldingQuotationDetail[]>();
  let activeHoldingCount = 0;

  // 1. Active Quotations with Hold Stock enabled
  for (const q of scopedEntries) {
    if (options?.excludeEntryId && q.id === options.excludeEntryId) continue;
    if (
      !isActiveHoldingQuotation(
        q,
        usedRefs,
        options?.excludeQuotationId,
        options?.excludeQuotationNo
      )
    ) {
      continue;
    }
    activeHoldingCount++;
    const refNo = getQuotationRefNo(q);
    const items =
      q.items && q.items.length > 0
        ? q.items
        : q.productId && q.quantity
        ? [
            {
              productId: q.productId,
              godown: q.godown || fallbackGodown,
              quantity: q.quantity,
              packingType: (q as any).packingType,
              expiryDate: q.expiryDate,
            },
          ]
        : [];

    for (const it of items) {
      if (!it || !it.productId) continue;
      const prod = productMap.get(it.productId);
      const mult = getPackingMultiplier(it.packingType, prod?.unit);
      const baseQty = Math.max(0, (Number(it.quantity) || 0) * mult);
      if (baseQty <= 0) continue;

      const g = normalizeHoldGodown(it.godown, fallbackGodown);
      const key = `${it.productId}::${g.toUpperCase()}`;
      byProdGodown.set(key, (byProdGodown.get(key) || 0) + baseQty);
      byProdTotal.set(it.productId, (byProdTotal.get(it.productId) || 0) + baseQty);

      const list = detailsByProd.get(it.productId) || [];
      list.push({
        id: q.id,
        refNo,
        partner: q.partner || "Customer",
        qty: baseQty,
        godown: g,
        expiryDate: it.expiryDate || q.expiryDate,
        sourceType: "quotation",
      });
      detailsByProd.set(it.productId, list);
    }
  }

  // 2. Posted Sales Bills (Cash or Credit) holding undelivered quantities for up to 6 hours
  for (const bill of scopedEntries) {
    if (!isPostedSalesBillEntry(bill)) continue;
    if (options?.excludeEntryId && bill.id === options.excludeEntryId) continue;

    const holdExpiresAtMs = getSalesBillHoldExpiresAtMs(bill);
    if (holdExpiresAtMs === null) continue;
    const remainingMs = holdExpiresAtMs - nowMs;
    if (remainingMs <= 0) continue; // 6-hour hold expired -> automatically released!

    const linkedDn = findLinkedDeliveryNoteForBill(bill, scopedEntries);
    // If this bill was pulled from an already-delivered Delivery Note, stock is already deducted -> do not double-hold
    if (bill.deliveryNoteNo && linkedDn?.deliveryStatus === "delivered") continue;

    const billItems =
      bill.items && bill.items.length > 0
        ? bill.items
        : bill.productId && bill.quantity
        ? [
            {
              productId: bill.productId,
              godown: bill.godown || fallbackGodown,
              quantity: bill.quantity,
              packingType: (bill as any).packingType,
              expiryDate: bill.expiryDate,
              deliveryStatus: bill.deliveryStatus,
            },
          ]
        : [];

    const refNo = bill.invoiceNo || `INV-${(bill.id || "").slice(0, 6)}`;
    let billHeldAnyLine = false;

    for (let idx = 0; idx < billItems.length; idx++) {
      const it = billItems[idx];
      if (!it || !it.productId) continue;
      if (isBillLineDelivered(bill, linkedDn, it, idx, fallbackGodown)) continue;

      const prod = productMap.get(it.productId);
      const mult = getPackingMultiplier(it.packingType, prod?.unit);
      const baseQty = Math.max(0, (Number(it.quantity) || 0) * mult);
      if (baseQty <= 0) continue;

      billHeldAnyLine = true;
      const g = normalizeHoldGodown(it.godown || bill.godown, fallbackGodown);
      const key = `${it.productId}::${g.toUpperCase()}`;
      byProdGodown.set(key, (byProdGodown.get(key) || 0) + baseQty);
      byProdTotal.set(it.productId, (byProdTotal.get(it.productId) || 0) + baseQty);

      const list = detailsByProd.get(it.productId) || [];
      list.push({
        id: bill.id,
        refNo,
        partner: bill.partner || "Customer",
        qty: baseQty,
        godown: g,
        expiryDate: it.expiryDate || bill.expiryDate,
        sourceType: "sales_bill",
        holdExpiresAt: new Date(holdExpiresAtMs).toISOString(),
        remainingMs,
      });
      detailsByProd.set(it.productId, list);
    }

    if (billHeldAnyLine) {
      activeHoldingCount++;
    }
  }

  return {
    activeHoldingCount,
    getHeldQty(productId: string, godown?: string): number {
      if (!productId) return 0;
      if (godown) {
        const g = normalizeHoldGodown(godown, fallbackGodown);
        return byProdGodown.get(`${productId}::${g.toUpperCase()}`) || 0;
      }
      return byProdTotal.get(productId) || 0;
    },
    getHoldingQuotations(productId: string, godown?: string): HoldingQuotationDetail[] {
      const list = detailsByProd.get(productId) || [];
      if (!godown) return list;
      const targetG = normalizeHoldGodown(godown, fallbackGodown).toUpperCase();
      return list.filter((d) => d.godown.toUpperCase() === targetG);
    },
  };
}
