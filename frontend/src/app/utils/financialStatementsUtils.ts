import type { Product, StockEntry } from "../types";
import { getPackingMultiplier } from "../packingUtils";
import { isFinancialEntry, normalizeToISODate } from "./appUtils";
import {
  normalizeExpiryToISO,
  normalizePhysicalGodownCode,
  type ClosingStockRecordLike,
} from "./physicalStockUtils";

export interface StockValuationItem {
  productId: string;
  name: string;
  qty: number;
  buyPrice: number;
  totalVal: number;
}

export interface StockValuationSnapshot {
  totalValuation: number;
  totalUnits: number;
  itemsList: StockValuationItem[];
}

export interface ComputedProfitAndLoss {
  salesRevenue: number;
  salesCount: number;
  salesQty: number;
  purchasesRevenue: number;
  purchaseCount: number;
  purchaseQty: number;
  openingStockValuation: number;
  openingStockUnits: number;
  openingItemsList: StockValuationItem[];
  closingStockValuation: number;
  closingStockUnits: number;
  closingItemsList: StockValuationItem[];
  physicalStockAdjustmentVal: number;
  cogs: number;
  grossProfit: number;
  grossProfitMarginPct: number;
  operatingExpenses: number;
  otherIncome: number;
  totalIndirectExpenses: number;
  netProfit: number;
  netProfitMarginPct: number;
}

export interface ComputedBalanceSheet {
  stockValuation: number;
  closingUnits: number;
  closingItems: StockValuationItem[];
  cashBalance: number;
  bankBalance: number;
  debtors: number;
  fixedAssets: number;
  currentAssets: number;
  totalAssets: number;
  creditors: number;
  taxesPayable: number;
  currentLiabilities: number;
  hasExplicitOwnerCapital: boolean;
  capitalAccount: number;
  netProfitFromPl: number;
  retainedEarnings: number;
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
  isBalanced: boolean;
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Math.abs(rounded) < 0.005 ? 0 : rounded;
}

function roundQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 10000) / 10000;
  return Math.abs(rounded) < 1e-6 ? 0 : rounded;
}

/**
 * Returns the previous calendar day in YYYY-MM-DD using UTC arithmetic (DST-safe).
 */
export function getPreviousIsoDate(dateStr?: string | null): string {
  const iso = normalizeExpiryToISO(dateStr);
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const prev = new Date(Date.UTC(y, m - 1, d) - 86400000);
  const py = prev.getUTCFullYear();
  const pm = String(prev.getUTCMonth() + 1).padStart(2, "0");
  const pd = String(prev.getUTCDate()).padStart(2, "0");
  return `${py}-${pm}-${pd}`;
}

function getEntryIsoDate(entry: StockEntry): string {
  const raw = String(entry?.date || "").trim();
  if (!raw) return "";
  const norm = normalizeExpiryToISO(raw) || normalizeToISODate(raw);
  return norm && /^\d{4}-\d{2}-\d{2}$/.test(norm) ? norm : "";
}

function isCancelledEntry(entry: StockEntry): boolean {
  const anyE = entry as any;
  return Boolean(
    anyE?.isCancelled ||
      String(anyE?.quotationStatus || "").toLowerCase() === "cancelled"
  );
}

function isPhysicalAdjustmentEntry(entry: StockEntry): boolean {
  const sub = String(entry?.subType || "").toLowerCase().trim();
  return sub === "physical_adjustment" || sub === "physical_stock";
}

function isStockTransferEntry(entry: StockEntry): boolean {
  const sub = String(entry?.subType || "").toLowerCase().trim();
  return sub === "stock_transfer" || sub === "stock-transfer" || sub === "transfer";
}

function getEffectiveItemQty(
  qty: unknown,
  packingType?: string,
  productUnit?: string,
  fallbackUnit?: string
): number {
  const rawQty = Number(qty || 0);
  if (!Number.isFinite(rawQty) || rawQty === 0) return 0;
  const mult = getPackingMultiplier(packingType, productUnit || fallbackUnit);
  return roundQty(rawQty * (mult || 1));
}

function getFinancialEntryAmount(e: StockEntry): number {
  if (typeof e.grandTotal === "number" && e.grandTotal > 0) return e.grandTotal;
  if (e.items && e.items.length > 0) {
    return e.items.reduce(
      (sum, item) =>
        sum +
        (item.grandTotal ||
          item.subTotal ||
          (item.quantity || 0) * (item.pricePerUnit || 0) * (1 + (item.gstPercent || 0) / 100)),
      0
    );
  }
  if (e.subTotal) return e.subTotal * (1 + (e.gstPercent || 12) / 100);
  return (e.quantity || 0) * (e.pricePerUnit || 0) * (1 + (e.gstPercent || 12) / 100);
}

function isFinancialPurchaseEntry(e: StockEntry): boolean {
  if (!e || e.type !== "in" || isCancelledEntry(e) || !isFinancialEntry(e)) return false;
  const sub = (e.subType || "").toLowerCase();
  const partner = (e.partner || "").toLowerCase();
  const id = String(e.id || "");
  const inv = String(e.invoiceNo || "").toUpperCase();
  if (
    sub === "initial" ||
    sub === "opening" ||
    sub === "stock-transfer" ||
    sub === "transfer" ||
    sub === "grn"
  ) {
    return false;
  }
  if (partner.includes("initial") || partner.includes("opening") || partner.includes("sample")) {
    return false;
  }
  if (
    id.startsWith("sample") ||
    id.startsWith("init") ||
    ["e1", "e2", "e3", "e4", "1", "2", "3", "4"].includes(id)
  ) {
    return false;
  }
  if (
    inv.startsWith("GRN") ||
    inv.startsWith("DN") ||
    inv.startsWith("DLN") ||
    inv.startsWith("QTN") ||
    inv.startsWith("PO")
  ) {
    return false;
  }
  return true;
}

function allocateEntryLineCosts(e: StockEntry): number[] {
  const items = Array.isArray(e.items) ? e.items : [];
  if (items.length === 0) return [];
  const billTotal = getFinancialEntryAmount(e);
  const rawCosts = items.map((item) => {
    if (!item) return 0;
    if (typeof item.grandTotal === "number" && item.grandTotal > 0) return item.grandTotal;
    if (typeof item.subTotal === "number" && item.subTotal > 0) {
      return item.subTotal * (1 + (Number(item.gstPercent) || 0) / 100);
    }
    return (
      (Number(item.quantity) || 0) *
      (Number(item.pricePerUnit) || 0) *
      (1 + (Number(item.gstPercent) || 0) / 100)
    );
  });
  const rawSum = rawCosts.reduce((s, v) => s + v, 0);
  if (rawSum > 0 && billTotal > 0) {
    const scale = billTotal / rawSum;
    return rawCosts.map((v) => v * scale);
  }
  if (billTotal > 0) {
    const totalQty = items.reduce((s, it) => s + Math.max(0, Number(it?.quantity) || 0), 0);
    if (totalQty > 0) {
      return items.map((it) => (billTotal * Math.max(0, Number(it?.quantity) || 0)) / totalQty);
    }
    return items.map(() => billTotal / items.length);
  }
  return rawCosts;
}

/**
 * Computes net company-wide stock quantity delta per product (in base units) across all stock-mutating entries
 * matching `predicate`. Mirrors `buildStockIndexFromEntries` deduplication (GRN/DN pairs,
 * undelivered docs, non-stock quotations/POs/logistics, and zero-net internal stock transfers)
 * and applies packing multipliers so rolling back from live `product.stock` accurately reconstructs stock.
 */
export function computeStockDeltaByProduct(
  entries: StockEntry[] | null | undefined,
  predicate: (entry: StockEntry, entryIso: string) => boolean,
  products?: Product[] | null
): Map<string, number> {
  const list = Array.isArray(entries) ? entries : [];
  const deltas = new Map<string, number>();
  const prodUnitMap = new Map<string, string>();
  for (const p of products || []) {
    if (p?.id && p.unit) prodUnitMap.set(p.id, p.unit);
  }

  const linkedBases = new Set<string>();
  for (const e of list) {
    if (!e || isCancelledEntry(e)) continue;
    const inv = String(e.invoiceNo || "").trim();
    if (inv.startsWith("DN-")) linkedBases.add(inv.slice(3));
    if (inv.startsWith("GRN-")) linkedBases.add(inv.slice(4));
  }

  const addDelta = (productId: string, delta: number) => {
    if (!productId || !Number.isFinite(delta) || Math.abs(delta) < 1e-9) return;
    deltas.set(productId, roundQty((deltas.get(productId) || 0) + delta));
  };

  for (const e of list) {
    if (!e || isCancelledEntry(e)) continue;
    const entryIso = getEntryIsoDate(e);
    if (!predicate(e, entryIso)) continue;

    const sub = String(e.subType || "").toLowerCase().trim();
    if (
      sub === "quotation" ||
      sub === "sales-quotation" ||
      sub === "purchase_order" ||
      sub === "po" ||
      sub === "logistics" ||
      isStockTransferEntry(e)
    ) {
      continue;
    }

    const isGRN = sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn";
    const isDN = sub === "delivery_note" || sub === "sales-delivery" || sub === "dn";
    const isBilling = sub === "billing" || !sub;
    const anyE = e as any;

    if (isBilling) {
      if (anyE.deliveryNoteNo || anyE.grnNo || anyE.pulledGrnId || anyE.isFromGrn) continue;
      if (e.invoiceNo && linkedBases.has(String(e.invoiceNo).trim())) continue;
      if (e.deliveryStatus && e.deliveryStatus !== "delivered") continue;
    }

    const coeff = e.type === "in" ? 1 : -1;

    if (Array.isArray(e.items) && e.items.length > 0) {
      for (const item of e.items) {
        if (!item || !item.productId) continue;
        if (isGRN || isDN) {
          const itemDelivered =
            item.deliveryStatus === "delivered" ||
            (!item.deliveryStatus && e.deliveryStatus === "delivered");
          if (!itemDelivered) continue;
        }
        const effQty = getEffectiveItemQty(
          item.quantity,
          (item as any).packingType,
          prodUnitMap.get(item.productId),
          (item as any).unit
        );
        addDelta(item.productId, effQty * coeff);
      }
    } else if (e.productId) {
      if ((isGRN || isDN) && e.deliveryStatus !== "delivered") continue;
      const effQty = getEffectiveItemQty(
        e.quantity,
        (e as any).packingType,
        prodUnitMap.get(e.productId),
        (e as any).unit
      );
      addDelta(e.productId, effQty * coeff);
    }
  }

  return deltas;
}

/**
 * Aggregates posted closing stock records across ALL godowns for a specific date.
 * Never double-counts an `"all"` aggregate alongside individual godown records,
 * and ignores unposted `"draft"` snapshots.
 */
export function computePostedClosingSnapshotOnDate(params: {
  closingRecords?: ClosingStockRecordLike[] | null;
  dateIso: string;
  activeCompanyId?: string;
}): StockValuationSnapshot | null {
  const { closingRecords, dateIso, activeCompanyId } = params;
  const targetIso = normalizeExpiryToISO(dateIso);
  if (!targetIso || !Array.isArray(closingRecords) || closingRecords.length === 0) {
    return null;
  }

  const matching = closingRecords.filter((r) => {
    if (!r) return false;
    if (String((r as any).status || "").toLowerCase() === "draft") return false;
    if (normalizeExpiryToISO(r.date) !== targetIso) return false;
    if (activeCompanyId && activeCompanyId !== "all") {
      if (r.companyId && r.companyId !== "all" && r.companyId !== activeCompanyId) return false;
    }
    return Array.isArray(r.items) && r.items.length > 0;
  });

  if (matching.length === 0) return null;

  const godownRecords = matching.filter((r) => {
    const g = normalizePhysicalGodownCode(r.godownId);
    return Boolean(g && g !== "ALL");
  });
  const selectedPool = godownRecords.length > 0 ? godownRecords : matching;

  // Keep latest posted record per distinct godown
  const latestByGodown = new Map<string, ClosingStockRecordLike>();
  for (const rec of selectedPool) {
    const key = normalizePhysicalGodownCode(rec.godownId) || "ALL";
    const existing = latestByGodown.get(key);
    if (!existing) {
      latestByGodown.set(key, rec);
    } else {
      const recTs = String((rec as any).postedAt || "");
      const exTs = String((existing as any).postedAt || "");
      if (recTs && (!exTs || recTs > exTs)) {
        latestByGodown.set(key, rec);
      }
    }
  }

  const byProduct = new Map<string, StockValuationItem>();
  for (const rec of latestByGodown.values()) {
    for (const item of rec.items || []) {
      if (!item || (item as any).isDraft === true) continue;
      const qty = Math.max(0, Number((item as any).physicalClosing ?? (item as any).expectedClosing ?? 0));
      if (qty <= 0) continue;
      const pid = String(item.productId || item.productName || "").trim();
      if (!pid) continue;
      const buyPrice = Number((item as any).pricePerUnit ?? (item as any).buyPrice ?? 0);
      const val = qty * buyPrice;
      const prev = byProduct.get(pid);
      if (prev) {
        prev.qty = roundQty(prev.qty + qty);
        prev.totalVal = roundCurrency(prev.totalVal + val);
      } else {
        byProduct.set(pid, {
          productId: pid,
          name: String((item as any).productName || (item as any).name || "Item"),
          qty: roundQty(qty),
          buyPrice,
          totalVal: roundCurrency(val),
        });
      }
    }
  }

  const itemsList = Array.from(byProduct.values());
  const totalUnits = roundQty(itemsList.reduce((acc, i) => acc + i.qty, 0));
  const totalValuation = roundCurrency(itemsList.reduce((acc, i) => acc + i.totalVal, 0));
  return { totalValuation, totalUnits, itemsList };
}

/**
 * Reconstructs company-wide inventory valuation as of `asOfDate` (YYYY-MM-DD) using
 * moving weighted-average perpetual inventory costing:
 * - Physical stock entries (`physical_adjustment` / `physical_stock`) enter/exit at product `buyPrice`.
 * - Purchase Bills enter inventory at their ACTUAL billed line cost (matching `purchasesRevenue` in P&L,
 *   accounting for case/pack multipliers, updated purchase rates, discounts, and GST).
 * - Sales Bills exit inventory at the product's current moving weighted-average unit cost,
 *   accounting for case/pack multipliers.
 * - Deduplicates linked GRN/DN documents in favor of their financial Purchase/Sales Bills so stock
 *   and P&L purchases/sales always align on the exact invoice date and amount without double-counting.
 * - Falls back to aggregated posted `closingRecords` across all godowns only when there are no stock entries at all.
 */
export function computeStockValuationAsOfDate(params: {
  products?: Product[] | null;
  entries?: StockEntry[] | null;
  asOfDate?: string | null;
  closingRecords?: ClosingStockRecordLike[] | null;
  activeCompanyId?: string;
}): StockValuationSnapshot {
  const { products, entries, asOfDate, closingRecords, activeCompanyId } = params;
  const productList = Array.isArray(products) ? products : [];
  const entryList = Array.isArray(entries) ? entries : [];
  const asOfIso = normalizeExpiryToISO(asOfDate);

  // If no entries exist at all, honor posted multi-godown closing snapshot for that date if available
  if (asOfIso && entryList.length === 0) {
    const snap = computePostedClosingSnapshotOnDate({
      closingRecords,
      dateIso: asOfIso,
      activeCompanyId,
    });
    if (snap && snap.totalValuation > 0) {
      return snap;
    }
  }

  const prodMap = new Map<string, Product>();
  for (const p of productList) {
    if (p?.id) prodMap.set(p.id, p);
  }

  // Baseline stock that predates all recorded entries (0 when all stock originates from entries)
  const allTimePhysicalDelta = computeStockDeltaByProduct(entryList, () => true, productList);

  type ValuationEvent = {
    dateIso: string;
    priority: number; // 0 = physical_in, 1 = purchase, 2 = out / physical_out
    seq: number;
    kind: "physical_in" | "physical_out" | "purchase" | "out";
    qty: number;
    cost: number; // total line cost (for purchase/physical_in/physical_out)
  };

  const eventsByProduct = new Map<string, ValuationEvent[]>();
  const pushEvent = (productId: string, ev: ValuationEvent) => {
    if (!productId || !Number.isFinite(ev.qty) || ev.qty <= 0) return;
    let arr = eventsByProduct.get(productId);
    if (!arr) {
      arr = [];
      eventsByProduct.set(productId, arr);
    }
    arr.push(ev);
  };

  let seq = 0;
  for (const e of entryList) {
    if (!e || isCancelledEntry(e)) continue;
    const entryIso = getEntryIsoDate(e);
    if (asOfIso && entryIso && entryIso > asOfIso) continue;

    if (isPhysicalAdjustmentEntry(e)) {
      const kind = e.type === "in" ? "physical_in" : "physical_out";
      const priority = e.type === "in" ? 0 : 2;
      if (Array.isArray(e.items) && e.items.length > 0) {
        for (const item of e.items) {
          if (!item?.productId) continue;
          const p = prodMap.get(item.productId);
          const effQty = getEffectiveItemQty(
            item.quantity,
            (item as any).packingType,
            p?.unit,
            (item as any).unit
          );
          const rate = Number(p?.buyPrice || (p as any)?.standardPurchaseCost || item.pricePerUnit || 0);
          pushEvent(item.productId, {
            dateIso: entryIso,
            priority,
            seq: seq++,
            kind,
            qty: effQty,
            cost: effQty * rate,
          });
        }
      } else if (e.productId) {
        const p = prodMap.get(e.productId);
        const effQty = getEffectiveItemQty(
          e.quantity,
          (e as any).packingType,
          p?.unit,
          (e as any).unit
        );
        const rate = Number(p?.buyPrice || (p as any)?.standardPurchaseCost || e.pricePerUnit || 0);
        pushEvent(e.productId, {
          dateIso: entryIso,
          priority,
          seq: seq++,
          kind,
          qty: effQty,
          cost: effQty * rate,
        });
      }
      continue;
    }

    if (String(e.subType || "").toLowerCase().trim() === "costing_inward" && e.type === "in") {
      if (Array.isArray(e.items) && e.items.length > 0) {
        for (const item of e.items) {
          if (!item?.productId) continue;
          const p = prodMap.get(item.productId);
          const effQty = getEffectiveItemQty(
            item.quantity,
            (item as any).packingType,
            p?.unit,
            (item as any).unit
          );
          const lineCost =
            Number(item.subTotal) > 0
              ? Number(item.subTotal)
              : effQty * Number(item.pricePerUnit || item.buyPrice || p?.buyPrice || 0);
          pushEvent(item.productId, {
            dateIso: entryIso,
            priority: 1,
            seq: seq++,
            kind: "purchase",
            qty: effQty,
            cost: lineCost,
          });
        }
      } else if (e.productId) {
        const p = prodMap.get(e.productId);
        const effQty = getEffectiveItemQty(
          e.quantity,
          (e as any).packingType,
          p?.unit,
          (e as any).unit
        );
        const lineCost =
          Number(e.subTotal) > 0
            ? Number(e.subTotal)
            : effQty * Number(e.pricePerUnit || p?.buyPrice || 0);
        pushEvent(e.productId, {
          dateIso: entryIso,
          priority: 1,
          seq: seq++,
          kind: "purchase",
          qty: effQty,
          cost: lineCost,
        });
      }
      continue;
    }

    if (isFinancialPurchaseEntry(e)) {
      if (Array.isArray(e.items) && e.items.length > 0) {
        const lineCosts = allocateEntryLineCosts(e);
        e.items.forEach((item, idx) => {
          if (!item?.productId) return;
          const p = prodMap.get(item.productId);
          const effQty = getEffectiveItemQty(
            item.quantity,
            (item as any).packingType,
            p?.unit,
            (item as any).unit
          );
          const lineCost = Number(lineCosts[idx]) || 0;
          pushEvent(item.productId, {
            dateIso: entryIso,
            priority: 1,
            seq: seq++,
            kind: "purchase",
            qty: effQty,
            cost: lineCost,
          });
        });
      } else if (e.productId) {
        const p = prodMap.get(e.productId);
        const effQty = getEffectiveItemQty(
          e.quantity,
          (e as any).packingType,
          p?.unit,
          (e as any).unit
        );
        pushEvent(e.productId, {
          dateIso: entryIso,
          priority: 1,
          seq: seq++,
          kind: "purchase",
          qty: effQty,
          cost: getFinancialEntryAmount(e),
        });
      }
      continue;
    }

    if (e.type === "out" && isFinancialEntry(e)) {
      if (Array.isArray(e.items) && e.items.length > 0) {
        for (const item of e.items) {
          if (!item?.productId) continue;
          const p = prodMap.get(item.productId);
          const effQty = getEffectiveItemQty(
            item.quantity,
            (item as any).packingType,
            p?.unit,
            (item as any).unit
          );
          pushEvent(item.productId, {
            dateIso: entryIso,
            priority: 2,
            seq: seq++,
            kind: "out",
            qty: effQty,
            cost: 0,
          });
        }
      } else if (e.productId) {
        const p = prodMap.get(e.productId);
        const effQty = getEffectiveItemQty(
          e.quantity,
          (e as any).packingType,
          p?.unit,
          (e as any).unit
        );
        pushEvent(e.productId, {
          dateIso: entryIso,
          priority: 2,
          seq: seq++,
          kind: "out",
          qty: effQty,
          cost: 0,
        });
      }
    }
  }

  let totalValuationRaw = 0;
  let totalUnitsRaw = 0;
  const itemsList: StockValuationItem[] = [];

  for (const p of productList) {
    if (!p) continue;
    const defaultBuyPrice = Number(p.buyPrice || (p as any).standardPurchaseCost || 0);
    const liveQty = Number(p.stock || 0);
    const baselineQty = Math.max(0, roundQty(liveQty - (allTimePhysicalDelta.get(p.id) || 0)));

    let qty = baselineQty;
    let val = baselineQty * defaultBuyPrice;

    const evs = eventsByProduct.get(p.id);
    if (evs && evs.length > 0) {
      evs.sort((a, b) => {
        if (a.dateIso !== b.dateIso) return a.dateIso.localeCompare(b.dateIso);
        if (a.priority !== b.priority) return a.priority - b.priority;
        return a.seq - b.seq;
      });

      for (const ev of evs) {
        if (ev.kind === "physical_in" || ev.kind === "purchase") {
          qty = roundQty(qty + ev.qty);
          val = val + ev.cost;
        } else if (ev.kind === "physical_out") {
          qty = Math.max(0, roundQty(qty - ev.qty));
          val = qty <= 0 ? 0 : Math.max(0, val - ev.cost);
        } else if (ev.kind === "out") {
          if (qty > 0) {
            const avgUnitCost = val / qty;
            const deductQty = Math.min(qty, ev.qty);
            qty = roundQty(qty - deductQty);
            val = qty <= 0 ? 0 : Math.max(0, val - deductQty * avgUnitCost);
          }
        }
      }
    }

    const qtyAsOf = Math.max(0, roundQty(qty));
    const itemVal = qtyAsOf > 0 ? Math.max(0, val) : 0;
    const effectiveUnitCost = qtyAsOf > 0 ? Math.round((itemVal / qtyAsOf) * 10000) / 10000 : defaultBuyPrice;

    totalUnitsRaw += qtyAsOf;
    totalValuationRaw += itemVal;

    if (qtyAsOf > 0) {
      itemsList.push({
        productId: p.id,
        name: p.name,
        qty: qtyAsOf,
        buyPrice: effectiveUnitCost,
        totalVal: roundCurrency(itemVal),
      });
    }
  }

  return {
    totalValuation: roundCurrency(totalValuationRaw),
    totalUnits: roundQty(totalUnitsRaw),
    itemsList,
  };
}

/**
 * Computes net cost value of direct Physical Stock Adjustment entries (`physical_adjustment` / `physical_stock`)
 * within `[startDate, endDate]`. Used so adding/correcting physical inventory counts does not distort COGS
 * or create false trading profits/losses.
 */
export function computePeriodPhysicalAdjustmentVal(params: {
  entries?: StockEntry[] | null;
  products?: Product[] | null;
  startDate?: string | null;
  endDate?: string | null;
  periodPreset?: string;
}): number {
  const { entries, products, startDate, endDate, periodPreset } = params;
  const list = Array.isArray(entries) ? entries : [];
  const prodMap = new Map((products || []).filter(Boolean).map((p) => [p.id, p]));
  const startIso = periodPreset === "all_time" ? "" : normalizeExpiryToISO(startDate);
  const endIso = periodPreset === "all_time" ? "" : normalizeExpiryToISO(endDate);

  let netVal = 0;
  for (const e of list) {
    if (!e || isCancelledEntry(e) || !isPhysicalAdjustmentEntry(e)) continue;
    const entryIso = getEntryIsoDate(e);
    if (startIso && entryIso && entryIso < startIso) continue;
    if (endIso && entryIso && entryIso > endIso) continue;

    const coeff = e.type === "in" ? 1 : -1;
    if (Array.isArray(e.items) && e.items.length > 0) {
      for (const item of e.items) {
        if (!item) continue;
        const p = prodMap.get(item.productId);
        const effQty = getEffectiveItemQty(
          item.quantity,
          (item as any).packingType,
          p?.unit,
          (item as any).unit
        );
        const rate = Number(p?.buyPrice || (p as any)?.standardPurchaseCost || item.pricePerUnit || 0);
        netVal += effQty * rate * coeff;
      }
    } else if (e.productId) {
      const p = prodMap.get(e.productId);
      const effQty = getEffectiveItemQty(
        e.quantity,
        (e as any).packingType,
        p?.unit,
        (e as any).unit
      );
      const rate = Number(p?.buyPrice || (p as any)?.standardPurchaseCost || e.pricePerUnit || 0);
      netVal += effQty * rate * coeff;
    }
  }

  return roundCurrency(netVal);
}

/**
 * Computes the complete Profit & Loss statement for a selected date range:
 * - Opening Stock = accurate inventory as of (startDate - 1 day), never double-counted.
 * - Closing Stock = accurate inventory as of endDate (respects historical end dates).
 * - COGS = max(0, Opening Stock + Purchases + Net Physical Stock Adjustments - Closing Stock).
 * - Other Income & Indirect Operating Expenses = actual period voucher ledger balances.
 */
export function computeTradingProfitAndLoss(params: {
  products?: Product[] | null;
  entries?: StockEntry[] | null;
  closingRecords?: ClosingStockRecordLike[] | null;
  activeCompanyId?: string;
  startDate?: string | null;
  endDate?: string | null;
  periodPreset?: string;
  doubleEntryPeriodSales?: number;
  doubleEntryPeriodPurchases?: number;
  doubleEntryPeriodOtherIncome?: number;
  doubleEntryPeriodExpenses?: number;
}): ComputedProfitAndLoss {
  const {
    products,
    entries,
    closingRecords,
    activeCompanyId,
    startDate,
    endDate,
    periodPreset,
    doubleEntryPeriodSales = 0,
    doubleEntryPeriodPurchases = 0,
    doubleEntryPeriodOtherIncome = 0,
    doubleEntryPeriodExpenses = 0,
  } = params;

  const startIso = periodPreset === "all_time" ? "" : normalizeExpiryToISO(startDate);
  const endIso = periodPreset === "all_time" ? "" : normalizeExpiryToISO(endDate);

  const isEntryInPeriod = (entryDate: string) => {
    if (!entryDate || periodPreset === "all_time") return true;
    const iso = normalizeExpiryToISO(entryDate) || normalizeToISODate(entryDate);
    if (startIso && iso < startIso) return false;
    if (endIso && iso > endIso) return false;
    return true;
  };

  let salesRevenue = 0;
  let salesCount = 0;
  let salesQty = 0;
  let purchasesRevenue = 0;
  let purchaseCount = 0;
  let purchaseQty = 0;

  for (const e of entries || []) {
    if (!e || isCancelledEntry(e) || !isFinancialEntry(e)) continue;
    if (!isEntryInPeriod(e.date)) continue;

    const amt = getFinancialEntryAmount(e);
    const qty = e.items ? e.items.reduce((sum, item) => sum + (item.quantity || 0), 0) : e.quantity || 0;

    if (e.type === "out") {
      salesRevenue += amt;
      salesCount += 1;
      salesQty += qty;
    } else if (isFinancialPurchaseEntry(e)) {
      purchasesRevenue += amt;
      purchaseCount += 1;
      purchaseQty += qty;
    }
  }

  if (salesRevenue === 0 && doubleEntryPeriodSales > 0) {
    salesRevenue = doubleEntryPeriodSales;
  }
  if (purchasesRevenue === 0 && doubleEntryPeriodPurchases > 0) {
    purchasesRevenue = doubleEntryPeriodPurchases;
  }

  salesRevenue = roundCurrency(salesRevenue);
  purchasesRevenue = roundCurrency(purchasesRevenue);

  // Closing Stock as of endDate (or live stock for all_time)
  const closingSnap = computeStockValuationAsOfDate({
    products,
    entries,
    asOfDate: periodPreset === "all_time" ? null : endIso,
    closingRecords,
    activeCompanyId,
  });

  // Opening Stock as of day before startDate (or 0 for all_time)
  const dayBeforeStart = periodPreset === "all_time" ? "" : getPreviousIsoDate(startIso);
  const openingSnap: StockValuationSnapshot =
    periodPreset === "all_time" || !dayBeforeStart
      ? { totalValuation: 0, totalUnits: 0, itemsList: [] }
      : computeStockValuationAsOfDate({
          products,
          entries,
          asOfDate: dayBeforeStart,
          closingRecords,
          activeCompanyId,
        });

  const physicalStockAdjustmentVal = computePeriodPhysicalAdjustmentVal({
    entries,
    products,
    startDate: startIso,
    endDate: endIso,
    periodPreset,
  });

  // Periodic COGS adjusted for direct Physical Stock Entries so initial stock loading / count updates
  // never mask real sales COGS and never invent fake losses on zero-sale days.
  const rawCogs =
    openingSnap.totalValuation +
    purchasesRevenue +
    physicalStockAdjustmentVal -
    closingSnap.totalValuation;
  const cogs = roundCurrency(Math.max(0, rawCogs));

  const grossProfit = roundCurrency(salesRevenue - cogs);
  const grossProfitMarginPct = salesRevenue > 0 ? (grossProfit / salesRevenue) * 100 : 0;

  const otherIncome = roundCurrency(Math.max(0, Number(doubleEntryPeriodOtherIncome) || 0));
  const operatingExpenses = roundCurrency(Math.max(0, Number(doubleEntryPeriodExpenses) || 0));
  const totalIndirectExpenses = operatingExpenses;

  const netProfit = roundCurrency(grossProfit + otherIncome - totalIndirectExpenses);
  const netProfitMarginPct = salesRevenue > 0 ? (netProfit / salesRevenue) * 100 : 0;

  return {
    salesRevenue,
    salesCount,
    salesQty: roundQty(salesQty),
    purchasesRevenue,
    purchaseCount,
    purchaseQty: roundQty(purchaseQty),
    openingStockValuation: openingSnap.totalValuation,
    openingStockUnits: openingSnap.totalUnits,
    openingItemsList: openingSnap.itemsList,
    closingStockValuation: closingSnap.totalValuation,
    closingStockUnits: closingSnap.totalUnits,
    closingItemsList: closingSnap.itemsList,
    physicalStockAdjustmentVal,
    cogs,
    grossProfit,
    grossProfitMarginPct,
    operatingExpenses,
    otherIncome,
    totalIndirectExpenses,
    netProfit,
    netProfitMarginPct,
  };
}

/**
 * Computes the double-entry Balance Sheet directly linked to the audited P&L statement.
 */
export function computeBalanceSheetSummary(params: {
  pl: ComputedProfitAndLoss;
  cashBalance: number;
  bankBalance: number;
  debtors: number;
  creditors: number;
  ownerCapitalLedger: number;
  fixedAssets?: number;
  taxesPayable?: number;
}): ComputedBalanceSheet {
  const {
    pl,
    cashBalance,
    bankBalance,
    debtors,
    creditors,
    ownerCapitalLedger,
    fixedAssets = 0,
    taxesPayable = 0,
  } = params;

  const stockValuation = pl.closingStockValuation;
  const cleanCash = roundCurrency(cashBalance);
  const cleanBank = roundCurrency(bankBalance);
  const cleanDebtors = roundCurrency(debtors);
  const cleanFixed = roundCurrency(fixedAssets);
  const currentAssets = roundCurrency(stockValuation + cleanCash + cleanBank + cleanDebtors);
  const totalAssets = roundCurrency(currentAssets + cleanFixed);

  const cleanCreditors = roundCurrency(creditors);
  const cleanTaxes = roundCurrency(taxesPayable);
  const currentLiabilities = roundCurrency(cleanCreditors + cleanTaxes);

  const netProfitFromPl = pl.netProfit;
  const hasExplicitOwnerCapital = ownerCapitalLedger > 0;
  const capitalAccount = hasExplicitOwnerCapital
    ? roundCurrency(ownerCapitalLedger)
    : Math.max(0, roundCurrency(totalAssets - currentLiabilities - netProfitFromPl));

  const retainedEarnings = roundCurrency(
    totalAssets - currentLiabilities - capitalAccount - netProfitFromPl
  );
  const totalEquity = roundCurrency(capitalAccount + netProfitFromPl + retainedEarnings);
  const totalLiabilitiesAndEquity = roundCurrency(currentLiabilities + totalEquity);

  return {
    stockValuation,
    closingUnits: pl.closingStockUnits,
    closingItems: pl.closingItemsList,
    cashBalance: cleanCash,
    bankBalance: cleanBank,
    debtors: cleanDebtors,
    fixedAssets: cleanFixed,
    currentAssets,
    totalAssets,
    creditors: cleanCreditors,
    taxesPayable: cleanTaxes,
    currentLiabilities,
    hasExplicitOwnerCapital,
    capitalAccount,
    netProfitFromPl,
    retainedEarnings,
    totalEquity,
    totalLiabilitiesAndEquity,
    isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.05,
  };
}

export interface GodownMovementRow {
  godownKey: string;
  godown: string;
  in: number;
  out: number;
  stock: number;
}

/**
 * Computes Inbound vs Outbound quantities per godown for the Dashboard Stock Movements chart:
 * - Physical Stock entries (`physical_adjustment` / `physical_stock`) are strictly treated as
 *   stock-in additions and NEVER counted as Outbound (`out`), even if legacy overwrite entries exist.
 * - Real Sales, Delivery Notes, Debit Notes, and Transfers Out are counted in Outbound (`out`).
 * - Skips cancelled documents, Quotations, POs, Logistics, and deduplicates linked GRN/DN pairs.
 */
export function computeGodownMovementStats(params: {
  godowns: Array<{ key: string; displayName: string }>;
  products?: Product[] | null;
  entries?: StockEntry[] | null;
}): GodownMovementRow[] {
  const { godowns, products, entries } = params;
  const entryList = Array.isArray(entries) ? entries : [];
  const productList = Array.isArray(products) ? products : [];

  const linkedBases = new Set<string>();
  for (const e of entryList) {
    if (!e || isCancelledEntry(e)) continue;
    const inv = String(e.invoiceNo || "").trim();
    if (inv.startsWith("DN-")) linkedBases.add(inv.slice(3));
    if (inv.startsWith("GRN-")) linkedBases.add(inv.slice(4));
  }

  const realInByGodown = new Map<string, number>();
  const realOutByGodown = new Map<string, number>();
  const physNetByGodown = new Map<string, number>();

  const bump = (map: Map<string, number>, rawGodown: string | undefined, delta: number) => {
    const code = normalizePhysicalGodownCode(rawGodown);
    if (!code || code === "ALL" || !Number.isFinite(delta) || Math.abs(delta) < 1e-9) return;
    map.set(code, roundQty((map.get(code) || 0) + delta));
  };

  const prodUnitMap = new Map<string, string>();
  for (const p of productList) {
    if (p?.id && p.unit) prodUnitMap.set(p.id, p.unit);
  }

  for (const e of entryList) {
    if (!e || isCancelledEntry(e)) continue;
    const sub = String(e.subType || "").toLowerCase().trim();
    if (
      sub === "quotation" ||
      sub === "sales-quotation" ||
      sub === "purchase_order" ||
      sub === "po" ||
      sub === "logistics"
    ) {
      continue;
    }

    const isPhysAdj = isPhysicalAdjustmentEntry(e);
    const isTransfer = isStockTransferEntry(e);
    const isGRN = sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn";
    const isDN = sub === "delivery_note" || sub === "sales-delivery" || sub === "dn";
    const isBilling = sub === "billing" || !sub;
    const anyE = e as any;

    if (isBilling) {
      if (anyE.deliveryNoteNo || anyE.grnNo || anyE.pulledGrnId || anyE.isFromGrn) continue;
      if (e.invoiceNo && linkedBases.has(String(e.invoiceNo).trim())) continue;
      if (e.deliveryStatus && e.deliveryStatus !== "delivered") continue;
    }

    const recordLine = (rawGodown: string | undefined, qty: number, targetGodown?: string) => {
      if (!Number.isFinite(qty) || qty <= 0) return;
      if (isPhysAdj) {
        // Physical stock only contributes to net stock-in additions, NEVER Outbound
        bump(physNetByGodown, rawGodown, e.type === "in" ? qty : -qty);
        return;
      }
      if (isTransfer) {
        const hasExplicitLegs =
          anyE.sourceDeliveryStatus !== undefined || anyE.destinationReceiveStatus !== undefined;
        const srcDelivered = hasExplicitLegs ? anyE.sourceDeliveryStatus === "delivered" : true;
        const dstReceived = hasExplicitLegs ? anyE.destinationReceiveStatus === "received" : true;
        if (e.type === "out") {
          if (srcDelivered) bump(realOutByGodown, rawGodown, qty);
          if (targetGodown && dstReceived) bump(realInByGodown, targetGodown, qty);
        } else {
          if (dstReceived) bump(realInByGodown, rawGodown, qty);
        }
        return;
      }
      if (e.type === "in") bump(realInByGodown, rawGodown, qty);
      else bump(realOutByGodown, rawGodown, qty);
    };

    if (Array.isArray(e.items) && e.items.length > 0) {
      for (const item of e.items) {
        if (!item) continue;
        if (isGRN || isDN) {
          const itemDelivered =
            item.deliveryStatus === "delivered" ||
            (!item.deliveryStatus && e.deliveryStatus === "delivered");
          if (!itemDelivered) continue;
        }
        const effQty = getEffectiveItemQty(
          item.quantity,
          (item as any).packingType,
          item.productId ? prodUnitMap.get(item.productId) : undefined,
          (item as any).unit
        );
        recordLine(
          item.godown || e.godown,
          effQty,
          (item as any).targetGodown || anyE.targetGodown
        );
      }
    } else if (e.godown) {
      if ((isGRN || isDN) && e.deliveryStatus !== "delivered") continue;
      const effQty = getEffectiveItemQty(
        e.quantity,
        (e as any).packingType,
        e.productId ? prodUnitMap.get(e.productId) : undefined,
        (e as any).unit
      );
      recordLine(e.godown, effQty, anyE.targetGodown);
    }
  }

  return godowns.map(({ key, displayName }) => {
    const code = normalizePhysicalGodownCode(key);
    const totalIn = roundQty(
      (realInByGodown.get(code) || 0) + Math.max(0, physNetByGodown.get(code) || 0)
    );
    const totalOut = roundQty(realOutByGodown.get(code) || 0);

    let godownStock = 0;
    for (const p of productList) {
      if (!p) continue;
      let matchStock = 0;
      if (p.godownStocks && typeof p.godownStocks === "object") {
        for (const [k, val] of Object.entries(p.godownStocks)) {
          if (normalizePhysicalGodownCode(k) === code) {
            matchStock += Number(val) || 0;
          }
        }
      }
      if (matchStock === 0 && p.godown && normalizePhysicalGodownCode(p.godown) === code) {
        matchStock = Number(p.stock) || 0;
      }
      godownStock += matchStock;
    }
    const cleanStock = roundQty(godownStock);

    return {
      godownKey: key,
      godown: displayName,
      in: totalIn > 0 ? totalIn : cleanStock,
      out: totalOut,
      stock: cleanStock,
    };
  });
}
