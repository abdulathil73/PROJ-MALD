import type { Product } from "../types";
import type { MasterGroupRecord, MasterLedgerRecord } from "./masterLedgers";

export interface CostingLineItem {
  id: string;
  productId?: string;
  name: string;
  pdfSourceName?: string;
  quantity: number;
  unitPriceUsd: number;
  totalUsd: number;
}

export interface CostingFeeRow {
  id: string;
  name: string;
  amountMvr: number;
}

export interface InwardCostingSummary {
  itemsSubtotalForeign: number;
  baseForeignValue: number;
  basePurchaseMvr: number;
  freightChargesUsd: number;
  freightChargesMvr: number;
  totalFeesMvr: number;
  totalAllocatedOverheadsMvr: number;
  grandLandedCostMvr: number;
  feesMarkupPercent: number;
  totalLandedMarkupPercent: number;
}

export interface AllocatedItemCost {
  item: CostingLineItem;
  baseCostMvr: number;
  sharePct: number;
  allocatedOverheadMvr: number;
  totalLandedMvr: number;
  unitLandedCostMvr: number;
}

function normalizeMatchText(raw?: string | null): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeForMatch(raw?: string | null): string[] {
  const stopWords = new Set(["the", "and", "for", "with", "of", "in", "by", "per", "nos", "pcs", "ctn", "box", "case", "bag", "pkt"]);
  return normalizeMatchText(raw)
    .split(" ")
    .filter((t) => t.length >= 2 && !stopWords.has(t));
}

/**
 * Matches a raw item description extracted from a supplier PDF against the company's
 * created Inventory products so Costing uses the created product name instead of raw PDF text.
 */
export function matchPdfItemToCreatedProduct(
  pdfItemName: string,
  createdProducts: Product[]
): { matchedProduct: Product | null; score: number } {
  const rawNorm = normalizeMatchText(pdfItemName);
  if (!rawNorm || !Array.isArray(createdProducts) || createdProducts.length === 0) {
    return { matchedProduct: null, score: 0 };
  }

  const rawTokens = tokenizeForMatch(pdfItemName);
  let bestProduct: Product | null = null;
  let bestScore = 0;

  for (const prod of createdProducts) {
    if (!prod || !prod.name) continue;
    const prodNorm = normalizeMatchText(prod.name);
    if (!prodNorm) continue;

    // 1. Exact normalized match
    if (prodNorm === rawNorm) {
      return { matchedProduct: prod, score: 1 };
    }

    // 2. Exact base name match (before first hyphen/dash packing suffix)
    const prodBase = normalizeMatchText(prod.name.split("-")[0]);
    const rawBase = normalizeMatchText(pdfItemName.split("-")[0]);
    let score = 0;
    if (prodBase && rawBase && prodBase === rawBase && prodBase.length >= 3) {
      score = Math.max(score, 0.92);
    }

    // 3. Direct substring containment
    if (
      (prodNorm.length >= 4 && rawNorm.includes(prodNorm)) ||
      (rawNorm.length >= 4 && prodNorm.includes(rawNorm))
    ) {
      const lenRatio = Math.min(prodNorm.length, rawNorm.length) / Math.max(prodNorm.length, rawNorm.length);
      score = Math.max(score, 0.65 + 0.25 * lenRatio);
    }

    // 4. Token overlap (F1 / Dice similarity over meaningful tokens)
    const prodTokens = tokenizeForMatch(prod.name);
    if (rawTokens.length > 0 && prodTokens.length > 0) {
      const prodSet = new Set(prodTokens);
      let hits = 0;
      for (const rt of rawTokens) {
        if (prodSet.has(rt)) {
          hits += 1;
        } else if (rt.length >= 4 && prodTokens.some((pt) => pt.startsWith(rt) || rt.startsWith(pt))) {
          hits += 0.75;
        }
      }
      const dice = (2 * hits) / (rawTokens.length + prodTokens.length);
      score = Math.max(score, dice);
    }

    if (score > bestScore) {
      bestScore = score;
      bestProduct = prod;
    }
  }

  if (bestProduct && bestScore >= 0.5) {
    return { matchedProduct: bestProduct, score: Number(bestScore.toFixed(3)) };
  }
  return { matchedProduct: null, score: Number(bestScore.toFixed(3)) };
}

/**
 * Returns ONLY the user-created Account Ledgers belonging to the "Shipment Expenses" group.
 * Zero hardcoded / pre-seeded expense categories.
 */
export function getShipmentExpenseLedgers(
  ledgers: MasterLedgerRecord[],
  groups: MasterGroupRecord[] = []
): MasterLedgerRecord[] {
  const isShipmentExpenseGroupName = (raw?: string | null): boolean => {
    const key = normalizeMatchText(raw);
    return key === "shipment expenses" || key === "shipment expense";
  };

  const shipmentGroupIds = new Set<string>();
  for (const g of groups || []) {
    if (g && isShipmentExpenseGroupName(g.name)) {
      if (g.id) shipmentGroupIds.add(String(g.id).trim().toLowerCase());
      if (g.code) shipmentGroupIds.add(String(g.code).trim().toLowerCase());
    }
  }

  const seen = new Set<string>();
  const matched: MasterLedgerRecord[] = [];
  for (const l of ledgers || []) {
    if (!l || !l.name) continue;
    const groupVal = String(l.group ?? l.groupName ?? "").trim();
    const groupIdKey = groupVal.toLowerCase();
    const isMatch =
      isShipmentExpenseGroupName(groupVal) ||
      (groupIdKey.length > 0 && shipmentGroupIds.has(groupIdKey));
    if (!isMatch) continue;

    const nameKey = l.name.trim().toLowerCase();
    if (seen.has(nameKey)) continue;
    seen.add(nameKey);
    matched.push(l);
  }

  return matched.sort((a, b) => a.name.localeCompare(b.name));
}

export function computeInwardCostingSummary(params: {
  items: CostingLineItem[];
  purchaseBillForeign: string | number;
  activeRate: number;
  freightChargesUsd: string | number;
  usdToMvrRate: number;
  feeRows: CostingFeeRow[];
}): InwardCostingSummary {
  const rate = Number(params.activeRate) > 0 ? Number(params.activeRate) : 15.42;
  const usdRate = Number(params.usdToMvrRate) > 0 ? Number(params.usdToMvrRate) : 15.42;

  const itemsSubtotalForeign = (params.items || []).reduce(
    (acc, i) => acc + (Number(i?.totalUsd) || 0),
    0
  );

  const rawBill =
    typeof params.purchaseBillForeign === "string"
      ? params.purchaseBillForeign.trim()
      : String(params.purchaseBillForeign ?? "");
  const baseForeignValue =
    rawBill !== "" ? Math.max(0, parseFloat(rawBill) || 0) : itemsSubtotalForeign;
  const basePurchaseMvr = baseForeignValue * rate;

  const rawFreight =
    typeof params.freightChargesUsd === "string"
      ? params.freightChargesUsd.trim()
      : String(params.freightChargesUsd ?? "");
  const freightChargesUsd = rawFreight !== "" ? Math.max(0, parseFloat(rawFreight) || 0) : 0;
  const freightChargesMvr = freightChargesUsd * usdRate;

  const totalFeesMvr = (params.feeRows || []).reduce(
    (sum, f) => sum + Math.max(0, Number(f?.amountMvr) || 0),
    0
  );

  const totalAllocatedOverheadsMvr = freightChargesMvr + totalFeesMvr;
  const grandLandedCostMvr = basePurchaseMvr + totalAllocatedOverheadsMvr;
  const feesMarkupPercent = basePurchaseMvr > 0 ? (totalFeesMvr / basePurchaseMvr) * 100 : 0;
  const totalLandedMarkupPercent =
    basePurchaseMvr > 0 ? (totalAllocatedOverheadsMvr / basePurchaseMvr) * 100 : 0;

  return {
    itemsSubtotalForeign,
    baseForeignValue,
    basePurchaseMvr,
    freightChargesUsd,
    freightChargesMvr,
    totalFeesMvr,
    totalAllocatedOverheadsMvr,
    grandLandedCostMvr,
    feesMarkupPercent,
    totalLandedMarkupPercent,
  };
}

export function allocateInwardCostToItems(params: {
  items: CostingLineItem[];
  activeRate: number;
  basePurchaseMvr: number;
  totalAllocatedOverheadsMvr: number;
}): AllocatedItemCost[] {
  const rate = Number(params.activeRate) > 0 ? Number(params.activeRate) : 15.42;
  const count = Math.max(1, (params.items || []).length);

  return (params.items || []).map((item) => {
    const qty = Number(item.quantity) || 0;
    const totalForeign = Number(item.totalUsd) || qty * (Number(item.unitPriceUsd) || 0);
    const baseCostMvr = totalForeign * rate;
    const sharePct = params.basePurchaseMvr > 0 ? baseCostMvr / params.basePurchaseMvr : 1 / count;
    const allocatedOverheadMvr = sharePct * params.totalAllocatedOverheadsMvr;
    const totalLandedMvr = baseCostMvr + allocatedOverheadMvr;
    const unitLandedCostMvr = qty > 0 ? totalLandedMvr / qty : (Number(item.unitPriceUsd) || 0) * rate;

    return {
      item,
      baseCostMvr,
      sharePct,
      allocatedOverheadMvr,
      totalLandedMvr,
      unitLandedCostMvr,
    };
  });
}
