import type { Product, Supplier, Voucher } from "../types";
import {
  isBankOrCashLedgerRecord,
  resolveConnectedLedgerRole,
  type MasterGroupRecord,
  type MasterLedgerRecord,
} from "./masterLedgers";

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
  payableAccount?: string;
}

export interface SupplierAccountOption {
  /** Exact Master Ledger name (e.g. "AKJ PLUS GENERAL TRADING LLC" or "F&B EVENING STORE PVT LTD (Supplier)") */
  ledgerName: string;
  /** Underlying Supplier master display name */
  supplierName: string;
  supplierId?: string;
  currency?: string;
  groupName: string;
}

export interface CostingAccountTransferVoucherPayload {
  type: "journal";
  date: string;
  debitAccount: string;
  creditAccount: string;
  amount: number;
  mode: "journal";
  referenceNo: string;
  narration: string;
  currency: "USD" | "MVR";
  usdAmount?: number;
  exchangeRate?: number;
  source: "costing_invoice_usd" | "costing_expense_mvr";
  costingRef: string;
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

function roundCost2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Returns ONLY user-created Payable / Current Liability ledgers from Master Data
 * (e.g., ledgers created under the "PAYABLE" group, Accounts Payable, Expenses Payable,
 * or Liability groups). Excludes Bank/Cash, Sundry Debtors, Sundry Creditors (Suppliers),
 * and Shipment Expenses. Zero hardcoded defaults.
 */
export function getPayableLedgers(
  ledgers: MasterLedgerRecord[],
  groups: MasterGroupRecord[] = []
): MasterLedgerRecord[] {
  const shipmentExpenseNames = new Set(
    getShipmentExpenseLedgers(ledgers, groups).map((l) => l.name.trim().toLowerCase())
  );

  const groupMetaByKey = new Map<string, MasterGroupRecord>();
  for (const g of groups || []) {
    if (!g || !g.name) continue;
    groupMetaByKey.set(g.name.trim().toLowerCase(), g);
    if (g.id) groupMetaByKey.set(String(g.id).trim().toLowerCase(), g);
    if (g.code) groupMetaByKey.set(String(g.code).trim().toLowerCase(), g);
  }

  const seen = new Set<string>();
  const matched: MasterLedgerRecord[] = [];

  for (const l of ledgers || []) {
    if (!l || !l.name) continue;
    const nameTrim = l.name.trim();
    const nameLower = nameTrim.toLowerCase();
    if (!nameTrim || seen.has(nameLower)) continue;
    if (shipmentExpenseNames.has(nameLower)) continue;
    if (isBankOrCashLedgerRecord(l)) continue;

    const role = resolveConnectedLedgerRole(l, groups);
    if (role === "sundry_debtor" || role === "sundry_creditor") continue;
    if (l.partyType === "customer" || l.partyType === "supplier") continue;

    const groupVal = String(l.group ?? l.groupName ?? "").trim();
    const groupLower = groupVal.toLowerCase();
    const matchedGroup = groupMetaByKey.get(groupLower);
    const groupTypeText = `${matchedGroup?.type || ""} ${matchedGroup?.nature || ""}`.toLowerCase();
    const groupNameText = `${matchedGroup?.name || groupVal}`.toLowerCase();

    if (/\b(sundry\s*creditors?|sundry\s*debtors?|receivable|recivable)\b/i.test(groupNameText)) {
      continue;
    }

    const isPayableGroup =
      /\b(payable|payables|liabilit|accrued)\b/i.test(groupNameText) ||
      /\bliabilit/i.test(groupTypeText);
    const isPayableName = /\bpayable\b/i.test(nameLower);

    if (!isPayableGroup && !isPayableName) continue;

    seen.add(nameLower);
    matched.push(l);
  }

  // Sort dedicated expense/general payable accounts first; place GST PAYABLE after them
  return matched.sort((a, b) => {
    const aIsGst = resolveConnectedLedgerRole(a, groups) === "gst_payable" ? 1 : 0;
    const bIsGst = resolveConnectedLedgerRole(b, groups) === "gst_payable" ? 1 : 0;
    if (aIsGst !== bIsGst) return aIsGst - bIsGst;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Returns selectable Supplier Account options backed by created Master Data Supplier
 * ledgers (SUNDRY CREDITORS) and Suppliers master records so USD invoice transfers always
 * land on the exact supplier ledger (including dual-role "(Supplier)" ledgers).
 */
export function getSupplierAccountOptions(
  suppliers: Supplier[] = [],
  ledgers: MasterLedgerRecord[] = [],
  groups: MasterGroupRecord[] = []
): SupplierAccountOption[] {
  const byPartyKey = new Map<string, SupplierAccountOption>();

  const supplierById = new Map<string, Supplier>();
  const supplierByName = new Map<string, Supplier>();
  for (const s of suppliers || []) {
    if (!s || !s.name || !s.name.trim()) continue;
    if (s.id) supplierById.set(s.id, s);
    supplierByName.set(s.name.trim().toLowerCase(), s);
  }

  // 1. Authoritative SUNDRY CREDITORS ledgers created in Master Data
  for (const l of ledgers || []) {
    if (!l || !l.name) continue;
    const role = resolveConnectedLedgerRole(l, groups);
    if (role !== "sundry_creditor") continue;

    const baseName = String(
      l.partyName || l.name.replace(/\s*\((supplier)\)\s*$/i, "")
    ).trim();
    const matchedSupp =
      (l.partyId ? supplierById.get(l.partyId) : undefined) ||
      supplierByName.get(baseName.toLowerCase()) ||
      supplierByName.get(l.name.trim().toLowerCase());

    const key = baseName.toLowerCase();
    if (!byPartyKey.has(key)) {
      byPartyKey.set(key, {
        ledgerName: l.name.trim(),
        supplierName: matchedSupp?.name || baseName,
        supplierId: matchedSupp?.id || l.partyId,
        currency: matchedSupp?.currency || "USD",
        groupName: l.group || l.groupName || "SUNDRY CREDITORS",
      });
    }
  }

  // 2. Any Supplier master records not yet reflected in cached ledgers
  for (const s of suppliers || []) {
    if (!s || !s.name || !s.name.trim()) continue;
    const key = s.name.trim().toLowerCase();
    if (byPartyKey.has(key)) continue;
    byPartyKey.set(key, {
      ledgerName: s.name.trim(),
      supplierName: s.name.trim(),
      supplierId: s.id,
      currency: s.currency || "USD",
      groupName: "SUNDRY CREDITORS",
    });
  }

  return Array.from(byPartyKey.values()).sort((a, b) =>
    a.supplierName.localeCompare(b.supplierName)
  );
}

/**
 * Matches a raw supplier name (e.g., from PDF OCR or Purchase Bill) to a created Supplier Account.
 */
export function matchSupplierNameToAccount(
  rawSupplierName: string,
  options: SupplierAccountOption[]
): SupplierAccountOption | null {
  const rawNorm = normalizeMatchText(rawSupplierName);
  if (!rawNorm || !Array.isArray(options) || options.length === 0) return null;

  for (const opt of options) {
    if (
      normalizeMatchText(opt.ledgerName) === rawNorm ||
      normalizeMatchText(opt.supplierName) === rawNorm
    ) {
      return opt;
    }
  }

  const rawTokens = tokenizeForMatch(rawSupplierName);
  let best: SupplierAccountOption | null = null;
  let bestScore = 0;

  for (const opt of options) {
    const optNorm = normalizeMatchText(opt.supplierName);
    let score = 0;
    if (
      (optNorm.length >= 4 && rawNorm.includes(optNorm)) ||
      (rawNorm.length >= 4 && optNorm.includes(rawNorm))
    ) {
      const lenRatio = Math.min(optNorm.length, rawNorm.length) / Math.max(optNorm.length, rawNorm.length);
      score = Math.max(score, 0.7 + 0.25 * lenRatio);
    }
    const optTokens = tokenizeForMatch(opt.supplierName);
    if (rawTokens.length > 0 && optTokens.length > 0) {
      const optSet = new Set(optTokens);
      let hits = 0;
      for (const rt of rawTokens) {
        if (optSet.has(rt)) hits += 1;
      }
      const dice = (2 * hits) / (rawTokens.length + optTokens.length);
      score = Math.max(score, dice);
    }
    if (score > bestScore) {
      bestScore = score;
      best = opt;
    }
  }

  return best && bestScore >= 0.55 ? best : null;
}

export function resolveCostingPurchaseDebitAccount(
  ledgers: MasterLedgerRecord[] = [],
  groups: MasterGroupRecord[] = []
): string {
  const candidate = (ledgers || []).find((l) => {
    if (!l || !l.name) return false;
    if (isBankOrCashLedgerRecord(l)) return false;
    const role = resolveConnectedLedgerRole(l, groups);
    if (role !== "generic") return false;
    const n = l.name.toLowerCase();
    return /\b(import\s*purchase|purchase\s*a\/c|purchases?)\b/i.test(n) && !/\b(return|payable)\b/i.test(n);
  });
  return candidate?.name?.trim() || "Import Purchase (Costing)";
}

export function computeInvoiceValueInUsd(params: {
  selectedCurrency: "USD" | "EUR" | "INR" | "MVR" | string;
  baseForeignValue: number;
  basePurchaseMvr: number;
  usdToMvrRate: number;
  includeFreightUsd?: boolean;
  freightChargesUsd?: number;
}): {
  invoiceUsd: number;
  freightUsdIncluded: number;
  totalSupplierUsd: number;
  usdExchangeRate: number;
  mvrEquivalent: number;
} {
  const usdRate = Number(params.usdToMvrRate) > 0 ? Number(params.usdToMvrRate) : 15.42;
  const curr = String(params.selectedCurrency || "USD").trim().toUpperCase();
  const baseForeign = Math.max(0, Number(params.baseForeignValue) || 0);
  const baseMvr = Math.max(0, Number(params.basePurchaseMvr) || 0);

  const invoiceUsd =
    curr === "USD"
      ? roundCost2(baseForeign)
      : usdRate > 0
      ? roundCost2(baseMvr / usdRate)
      : 0;

  const freightUsdIncluded = params.includeFreightUsd
    ? roundCost2(Math.max(0, Number(params.freightChargesUsd) || 0))
    : 0;

  const totalSupplierUsd = roundCost2(invoiceUsd + freightUsdIncluded);
  const mvrEquivalent =
    curr === "USD"
      ? roundCost2(totalSupplierUsd * usdRate)
      : roundCost2(baseMvr + freightUsdIncluded * usdRate);

  return {
    invoiceUsd,
    freightUsdIncluded,
    totalSupplierUsd,
    usdExchangeRate: usdRate,
    mvrEquivalent,
  };
}

/**
 * Builds double-entry Journal Voucher payloads for Inward Costing account transfers:
 * 1. Invoice Value -> Supplier Account in USD (currency: "USD", usdAmount, exchangeRate, MVR equivalent)
 * 2. Shipment Expenses -> Created Payable Account in MVR (currency: "MVR", 1 voucher per expense row)
 */
export function buildCostingAccountTransferVouchers(params: {
  date: string;
  costingRef: string;
  billNotes?: string;
  supplierAccount: string;
  selectedCurrency: "USD" | "EUR" | "INR" | "MVR" | string;
  baseForeignValue: number;
  basePurchaseMvr: number;
  usdToMvrRate: number;
  includeFreightUsd?: boolean;
  freightChargesUsd?: number;
  transferInvoiceToSupplier?: boolean;
  transferExpensesToPayable?: boolean;
  feeRows: CostingFeeRow[];
  defaultPayableAccount: string;
  purchaseDebitAccount?: string;
}): {
  vouchers: CostingAccountTransferVoucherPayload[];
  supplierUsdTotal: number;
  supplierMvrTotal: number;
  expensesMvrTotal: number;
  missingSupplier: boolean;
  missingPayableExpenses: string[];
} {
  const date = (params.date || new Date().toISOString().split("T")[0]).trim();
  const costingRef = (params.costingRef || `COST-${Date.now().toString().slice(-6)}`).trim();
  const billNoteClean = String(params.billNotes || "").trim();
  const referenceNo = billNoteClean || costingRef;
  const supplierAcc = String(params.supplierAccount || "").trim();
  const defaultPayable = String(params.defaultPayableAccount || "").trim();
  const purchaseDebit = String(params.purchaseDebitAccount || "Import Purchase (Costing)").trim();

  const shouldTransferInvoice = params.transferInvoiceToSupplier !== false;
  const shouldTransferExpenses = params.transferExpensesToPayable !== false;

  const usdCalc = computeInvoiceValueInUsd({
    selectedCurrency: params.selectedCurrency,
    baseForeignValue: params.baseForeignValue,
    basePurchaseMvr: params.basePurchaseMvr,
    usdToMvrRate: params.usdToMvrRate,
    includeFreightUsd: params.includeFreightUsd,
    freightChargesUsd: params.freightChargesUsd,
  });

  const vouchers: CostingAccountTransferVoucherPayload[] = [];
  let supplierUsdTotal = 0;
  let supplierMvrTotal = 0;
  let expensesMvrTotal = 0;
  let missingSupplier = false;
  const missingPayableExpenses: string[] = [];

  // 1. Invoice value -> Supplier Account in USD
  if (shouldTransferInvoice && usdCalc.totalSupplierUsd > 0) {
    if (!supplierAcc) {
      missingSupplier = true;
    } else {
      supplierUsdTotal = usdCalc.totalSupplierUsd;
      supplierMvrTotal = usdCalc.mvrEquivalent;
      const freightNote =
        usdCalc.freightUsdIncluded > 0
          ? ` (incl. $${usdCalc.freightUsdIncluded.toFixed(2)} USD freight)`
          : "";
      const refSuffix = billNoteClean ? ` | Ref: ${billNoteClean}` : "";
      vouchers.push({
        type: "journal",
        date,
        debitAccount: purchaseDebit,
        creditAccount: supplierAcc,
        amount: usdCalc.mvrEquivalent,
        mode: "journal",
        referenceNo,
        narration: `Costing Invoice Transfer to Supplier in USD — $${usdCalc.totalSupplierUsd.toFixed(2)} USD${freightNote} @ ${usdCalc.usdExchangeRate} MVR = MVR ${usdCalc.mvrEquivalent.toFixed(2)} [${costingRef}${refSuffix}]`,
        currency: "USD",
        usdAmount: usdCalc.totalSupplierUsd,
        exchangeRate: usdCalc.usdExchangeRate,
        source: "costing_invoice_usd",
        costingRef,
      });
    }
  }

  // 2. Shipment Expenses -> Created Payable Account in MVR
  if (shouldTransferExpenses) {
    for (const fee of params.feeRows || []) {
      const feeName = String(fee?.name || "").trim();
      const feeAmt = roundCost2(Math.max(0, Number(fee?.amountMvr) || 0));
      if (!feeName || feeAmt <= 0) continue;

      const payableAcc = String(fee.payableAccount || defaultPayable || "").trim();
      if (!payableAcc) {
        missingPayableExpenses.push(feeName);
        continue;
      }

      expensesMvrTotal = roundCost2(expensesMvrTotal + feeAmt);
      const supplierPart = supplierAcc ? ` | Supplier: ${supplierAcc}` : "";
      const refPart = billNoteClean ? ` | Ref: ${billNoteClean}` : "";
      vouchers.push({
        type: "journal",
        date,
        debitAccount: feeName,
        creditAccount: payableAcc,
        amount: feeAmt,
        mode: "journal",
        referenceNo,
        narration: `Costing Shipment Expense (${feeName}) transferred to Payable Account (${payableAcc}) in MVR — MVR ${feeAmt.toFixed(2)} [${costingRef}${supplierPart}${refPart}]`,
        currency: "MVR",
        source: "costing_expense_mvr",
        costingRef,
      });
    }
  }

  return {
    vouchers,
    supplierUsdTotal,
    supplierMvrTotal,
    expensesMvrTotal,
    missingSupplier,
    missingPayableExpenses,
  };
}
