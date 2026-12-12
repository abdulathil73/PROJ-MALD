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

/** Quotations eligible to appear in Sales Billing -> Pull Quotation (excludes billed and cancelled). */
export function getPullableQuotations(entries: StockEntry[] = []): StockEntry[] {
  const usedRefs = getUsedQuotationRefs(entries);
  return (entries || []).filter((q) => {
    if (!isQuotationEntry(q)) return false;
    if (isQuotationCancelled(q)) return false;
    if (isQuotationBilled(q, usedRefs)) return false;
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
