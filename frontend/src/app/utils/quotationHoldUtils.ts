import type { Product, StockEntry } from "../types";
import { getPackingMultiplier } from "../packingUtils";

export interface HoldingQuotationDetail {
  id: string;
  refNo: string;
  partner: string;
  qty: number;
  godown: string;
  expiryDate?: string;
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

/**
 * Computes stock quantities currently held by active (unbilled, uncancelled) quotations with holdStock === true.
 * Pass excludeQuotationId / excludeQuotationNo when pulling a quotation into Sales Billing so its own held stock
 * is available to its own bill while all other quotations remain protected.
 */
export function computeHeldStockSummary(
  entries: StockEntry[] = [],
  products: Product[] = [],
  options?: {
    excludeQuotationId?: string;
    excludeQuotationNo?: string;
    fallbackGodown?: string;
    activeCompanyId?: string;
  }
): HeldStockSummary {
  const fallbackGodown = options?.fallbackGodown || "A";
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

  for (const q of scopedEntries) {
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
      });
      detailsByProd.set(it.productId, list);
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
