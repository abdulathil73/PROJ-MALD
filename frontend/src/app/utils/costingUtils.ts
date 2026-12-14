export interface CostingLineItem {
  id: string;
  name: string;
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
