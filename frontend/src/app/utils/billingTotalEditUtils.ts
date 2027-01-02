import type { InvoiceItem } from "../types";

function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

function round4(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 10000) / 10000;
}

export function parseEditableAmountInput(raw: string | number | null | undefined): number | null {
  const cleaned = String(raw ?? "").replace(/,/g, "").trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

export function formatEditableRateValue(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return "0";
  return String(round4(rate));
}

/**
 * Given a target pre-GST line subtotal and quantity (used in the top entry/edit ribbon),
 * returns the unit rate so `quantity * rate = targetSubTotal`.
 */
export function deriveUnitRateFromSubTotal(params: {
  quantity: string | number;
  targetSubTotal: number;
}): number | null {
  const qty = Number(params.quantity);
  const sub = Number(params.targetSubTotal);
  if (!Number.isFinite(qty) || qty <= 0) return null;
  if (!Number.isFinite(sub) || sub < 0) return null;
  return round4(sub / qty);
}

/**
 * Updates a single cart line item so its final `grandTotal` (inclusive of its GST %)
 * equals `targetGrandTotal` exactly, back-calculating `subTotal`, `gstAmount`, and `pricePerUnit`.
 */
export function recalculateLineFromGrandTotal(params: {
  item: InvoiceItem;
  targetGrandTotal: number;
}): InvoiceItem {
  const { item } = params;
  const targetGrand = round2(Math.max(0, Number(params.targetGrandTotal) || 0));
  const gstPct = Math.max(0, Number(item.gstPercent || 0));
  const taxFactor = 1 + gstPct / 100;
  const subTotal = gstPct > 0 ? round2(targetGrand / taxFactor) : targetGrand;
  const gstAmount = round2(Math.max(0, targetGrand - subTotal));
  const qty = Number(item.quantity) || 0;
  const discount = Math.max(0, Number((item as any).discount || 0));
  const pricePerUnit = qty > 0 ? round4((subTotal + discount) / qty) : 0;

  return {
    ...item,
    pricePerUnit,
    subTotal,
    gstAmount,
    grandTotal: targetGrand,
  };
}

/**
 * Reconciles all cart line items proportionally so their combined `grandTotal` equals
 * `targetGrandTotal` to the exact cent, preserving each item's GST % and back-calculating
 * every row's `pricePerUnit`, `subTotal`, and `grandTotal` with zero rounding drift.
 */
export function reconcileCartToTargetGrandTotal(params: {
  cartItems: InvoiceItem[];
  targetGrandTotal: number;
}): InvoiceItem[] {
  const items = params.cartItems || [];
  if (items.length === 0) return [];

  const target = round2(Math.max(0, Number(params.targetGrandTotal) || 0));

  if (items.length === 1) {
    return [recalculateLineFromGrandTotal({ item: items[0], targetGrandTotal: target })];
  }

  if (target === 0) {
    return items.map((item) => recalculateLineFromGrandTotal({ item, targetGrandTotal: 0 }));
  }

  const currentTotals = items.map((it) => Math.max(0, Number(it.grandTotal) || 0));
  const currentSum = currentTotals.reduce((s, v) => s + v, 0);

  let weights: number[];
  if (currentSum > 0) {
    weights = currentTotals.map((v) => v / currentSum);
  } else {
    const qtys = items.map((it) => Math.max(0, Number(it.quantity) || 0));
    const qtySum = qtys.reduce((s, v) => s + v, 0);
    weights = qtySum > 0 ? qtys.map((q) => q / qtySum) : items.map(() => 1 / items.length);
  }

  const allocated = weights.map((w) => round2(target * w));
  const allocatedSum = round2(allocated.reduce((s, v) => s + v, 0));
  const residual = round2(target - allocatedSum);

  if (Math.abs(residual) >= 0.005) {
    // Absorb any +-0.01 rounding residual on the largest-weighted row so sum === target exactly
    let pivotIdx = 0;
    let maxWeight = -1;
    for (let i = 0; i < weights.length; i++) {
      if (weights[i] >= maxWeight) {
        maxWeight = weights[i];
        pivotIdx = i;
      }
    }
    allocated[pivotIdx] = round2(Math.max(0, allocated[pivotIdx] + residual));
  }

  return items.map((item, idx) =>
    recalculateLineFromGrandTotal({
      item,
      targetGrandTotal: allocated[idx],
    })
  );
}
