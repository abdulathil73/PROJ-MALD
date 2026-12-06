import { Database } from "../../db/index.js";
import { matchProductsAgainstCatalogue } from "../invoiceReader/productMatcher.service.js";
import type { ExtractedInvoiceProduct } from "../../types/invoiceReader.types.js";
import type {
  VoiceAllowedSubType,
  VoiceBillingDraftResponse,
  VoiceCandidateOption,
  VoiceExtractedSlots,
  VoiceResolvedItem,
  VoiceResolvedParty,
  VoiceScreenMode,
} from "./voiceBilling.types.js";

function normalizeSimple(val?: string | null): string {
  return String(val || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshteinSim(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return 1 - dp[b.length] / Math.max(a.length, b.length);
}

function tokenSimilarity(query: string, target: string): number {
  const qNorm = normalizeSimple(query);
  const tNorm = normalizeSimple(target);
  if (!qNorm || !tNorm) return 0;
  if (qNorm === tNorm) return 1;
  if (tNorm.includes(qNorm) || qNorm.includes(tNorm)) {
    const ratio = Math.min(qNorm.length, tNorm.length) / Math.max(qNorm.length, tNorm.length);
    return Math.max(0.78, ratio);
  }
  const qTokens = qNorm.split(" ").filter((w) => w.length >= 2);
  const tTokens = tNorm.split(" ").filter((w) => w.length >= 2);
  if (qTokens.length === 0 || tTokens.length === 0) {
    return levenshteinSim(qNorm, tNorm);
  }
  let sum = 0;
  for (const qt of qTokens) {
    let best = 0;
    for (const tt of tTokens) {
      if (qt === tt) {
        best = 1;
        break;
      }
      best = Math.max(best, levenshteinSim(qt, tt));
    }
    sum += best;
  }
  return Math.max(sum / Math.max(qTokens.length, tTokens.length), levenshteinSim(qNorm, tNorm) * 0.92);
}

function resolvePartyAgainstList(
  mention: string | null,
  parties: Array<{ id: string; name: string }>
): VoiceResolvedParty {
  const raw = (mention || "").trim();
  if (!raw) {
    return {
      status: "NONE",
      rawMention: null,
      matchedPartyId: null,
      matchedPartyName: null,
      confidence: 0,
      candidates: [],
    };
  }

  const ranked: VoiceCandidateOption[] = parties
    .filter((p) => p && p.id && p.name)
    .map((p) => ({
      id: p.id,
      name: p.name,
      score: Number(tokenSimilarity(raw, p.name).toFixed(3)),
    }))
    .filter((c) => c.score >= 0.35)
    .sort((a, b) => b.score - a.score);

  const best = ranked[0];
  const second = ranked[1];
  const isCloseTie = best && second && best.score - second.score < 0.05 && best.score < 0.95;

  if (best && best.score >= 0.74 && !isCloseTie) {
    return {
      status: "RESOLVED",
      rawMention: raw,
      matchedPartyId: best.id,
      matchedPartyName: best.name,
      confidence: Math.round(best.score * 100),
      candidates: ranked.slice(0, 4),
    };
  }

  if (best && best.score >= 0.46) {
    return {
      status: "AMBIGUOUS",
      rawMention: raw,
      matchedPartyId: null,
      matchedPartyName: null,
      confidence: Math.round(best.score * 100),
      candidates: ranked.slice(0, 4),
    };
  }

  return {
    status: "UNRESOLVED",
    rawMention: raw,
    matchedPartyId: null,
    matchedPartyName: null,
    confidence: best ? Math.round(best.score * 100) : 0,
    candidates: ranked.slice(0, 4),
  };
}

function resolveGodown(
  godownMention: string | null | undefined,
  godowns: string[],
  product: any,
  mode: VoiceScreenMode
): string {
  const fallbackGodown = godowns[0] || "CGD";
  if (godownMention && godownMention.trim()) {
    const clean = godownMention.replace(/godown|warehouse/gi, "").trim().toLowerCase();
    const exact = godowns.find((g) => g.toLowerCase() === clean || g.toLowerCase().includes(clean));
    if (exact) return exact;
  }

  if (mode === "sales" && product?.godownStocks && typeof product.godownStocks === "object") {
    let bestG = "";
    let bestStock = -1;
    for (const g of godowns) {
      const s = Number(product.godownStocks[g] || 0);
      if (s > bestStock) {
        bestStock = s;
        bestG = g;
      }
    }
    if (bestG && bestStock > 0) return bestG;
  }

  return fallbackGodown;
}

function resolvePackingAndPrice(
  product: any,
  unitOrPacking: string | null | undefined,
  spokenUnitPrice: number | null | undefined,
  mode: VoiceScreenMode
): { unit: string; packingType: string; unitPrice: number; warnings: string[] } {
  const warnings: string[] = [];
  const baseUnit = String(product?.unit || "kg");
  const defaultRate =
    mode === "sales"
      ? Number(product?.sellPrice || product?.buyPrice || 0)
      : Number(product?.buyPrice || product?.sellPrice || 0);

  let chosenPacking = baseUnit;
  let dbPackingRate = defaultRate;

  const packingMap: Record<string, number> =
    product?.packingPrices && typeof product.packingPrices === "object" ? product.packingPrices : {};
  const availablePackings = Object.keys(packingMap);

  if (unitOrPacking && unitOrPacking.trim()) {
    const spokenNorm = normalizeSimple(unitOrPacking);
    const matchedPack = availablePackings.find((pk) => {
      const pkNorm = normalizeSimple(pk);
      return pkNorm === spokenNorm || pkNorm.includes(spokenNorm) || spokenNorm.includes(pkNorm);
    });
    if (matchedPack) {
      chosenPacking = matchedPack;
      if (Number(packingMap[matchedPack]) > 0) {
        dbPackingRate = Number(packingMap[matchedPack]);
      }
    } else {
      chosenPacking = unitOrPacking.toUpperCase();
    }
  } else if (product?.packingType && typeof product.packingType === "string") {
    const firstPack = product.packingType.split(",")[0]?.trim();
    if (firstPack) {
      chosenPacking = firstPack;
      if (Number(packingMap[firstPack]) > 0) {
        dbPackingRate = Number(packingMap[firstPack]);
      }
    }
  }

  const finalPrice =
    typeof spokenUnitPrice === "number" && spokenUnitPrice > 0 ? spokenUnitPrice : dbPackingRate;

  if (
    mode === "sales" &&
    typeof spokenUnitPrice === "number" &&
    spokenUnitPrice > 0 &&
    Number(product?.buyPrice || 0) > 0 &&
    spokenUnitPrice < Number(product.buyPrice)
  ) {
    warnings.push(
      `Spoken rate (${spokenUnitPrice}) is below recorded buy price (${product.buyPrice}).`
    );
  }

  return {
    unit: baseUnit,
    packingType: chosenPacking,
    unitPrice: Number(finalPrice.toFixed(2)),
    warnings,
  };
}

/**
 * Resolves extracted voice slots deterministically against the active company's live PostgreSQL
 * catalog (`products`, `customers`, `suppliers`, `godowns`). Supports optional client fallback
 * lists if running in offline-DB mode.
 */
export async function resolveVoiceSlotsAgainstDatabase(opts: {
  extracted: VoiceExtractedSlots;
  transcript: string;
  mode: VoiceScreenMode;
  transactionType: VoiceAllowedSubType;
  processingStartMs: number;
  fallbackCatalog?: {
    products?: any[];
    customers?: any[];
    suppliers?: any[];
    godowns?: string[];
  };
}): Promise<VoiceBillingDraftResponse> {
  const { extracted, transcript, mode, transactionType, processingStartMs, fallbackCatalog } = opts;

  if (extracted.unsupportedFeature !== "none") {
    const reasonMap: Record<string, string> = {
      stock_transfer:
        "Godown-to-Godown Stock Transfer is excluded from Voice Billing. Please enter stock transfers manually.",
      spoilage:
        "Spoilage Entry is excluded from Voice Billing. Please log spoilage manually in the Spoilage screen.",
      other_module:
        "Voice Billing is strictly scoped to Sales Cockpit and Purchase Management forms.",
    };
    return {
      mode,
      transactionType,
      transcript,
      unsupportedFeature: extracted.unsupportedFeature,
      unsupportedReason: reasonMap[extracted.unsupportedFeature],
      party: {
        status: "NONE",
        rawMention: null,
        matchedPartyId: null,
        matchedPartyName: null,
        confidence: 0,
        candidates: [],
      },
      paymentType: null,
      supplierInvoiceNo: null,
      currency: null,
      notes: null,
      items: [],
      totals: { subtotal: 0, gstTotal: 0, grandTotal: 0 },
      processingTimeMs: Date.now() - processingStartMs,
    };
  }

  const [dbProducts, dbCustomers, dbSuppliers, dbGodowns] = await Promise.all([
    Database.getProductsWithStocks().catch(() => []),
    Database.getCustomers().catch(() => []),
    Database.getSuppliers().catch(() => []),
    Database.getGodowns().catch(() => []),
  ]);

  const products: any[] =
    dbProducts.length > 0 ? dbProducts : fallbackCatalog?.products || [];
  const customers: any[] =
    dbCustomers.length > 0 ? dbCustomers : fallbackCatalog?.customers || [];
  const suppliers: any[] =
    dbSuppliers.length > 0 ? dbSuppliers : fallbackCatalog?.suppliers || [];
  const godowns: string[] =
    dbGodowns.length > 0
      ? dbGodowns
      : fallbackCatalog?.godowns && fallbackCatalog.godowns.length > 0
        ? fallbackCatalog.godowns
        : ["CGD", "CGP", "CGU", "CSD", "CSU"];

  const partyList = mode === "sales" ? customers : suppliers;
  const party = resolvePartyAgainstList(extracted.partyMention, partyList);

  const matcherInputs: ExtractedInvoiceProduct[] = extracted.items.map((it) => ({
    productName: it.rawName,
    sku: null,
    hsnCode: null,
    quantity: it.quantity,
    unit: it.unitOrPacking || null,
    unitPrice: it.spokenUnitPrice ?? null,
    discount: it.discount ?? 0,
    gstPercent: null,
    gstAmount: null,
    lineTotal: null,
  }));

  const matched = matchProductsAgainstCatalogue(matcherInputs, products as any, godowns[0] || "CGD");

  const resolvedItems: VoiceResolvedItem[] = extracted.items.map((rawIt, idx) => {
    const m = matched[idx];
    const candidates: VoiceCandidateOption[] = (m?.candidateMatches || []).slice(0, 4).map((c) => ({
      id: c.productId,
      name: c.name,
      score: c.score,
    }));

    const status = m?.isMatched
      ? "RESOLVED"
      : candidates.length > 0 && candidates[0].score >= 0.45
        ? "AMBIGUOUS"
        : "UNRESOLVED";

    const chosenProduct = m?.matchedProductId
      ? products.find((p) => p && p.id === m.matchedProductId)
      : undefined;

    const godown = resolveGodown(rawIt.godownMention, godowns, chosenProduct, mode);
    const { unit, packingType, unitPrice, warnings } = resolvePackingAndPrice(
      chosenProduct,
      rawIt.unitOrPacking,
      rawIt.spokenUnitPrice,
      mode
    );

    const availableStock = chosenProduct
      ? Number(
          chosenProduct.godownStocks?.[godown] ??
            chosenProduct.stock ??
            0
        )
      : 0;

    if (
      chosenProduct &&
      mode === "sales" &&
      transactionType !== "quotation" &&
      transactionType !== "credit_note" &&
      availableStock < rawIt.quantity
    ) {
      warnings.push(
        `Low stock in ${godown}: available ${availableStock} ${unit}, requested ${rawIt.quantity}.`
      );
    }

    const discount = Math.max(0, Number(rawIt.discount || 0));
    const subTotal = Number(Math.max(0, rawIt.quantity * unitPrice - discount).toFixed(2));
    const gstPercent = Number(chosenProduct?.gstPercent ?? 0);
    const gstAmount = Number(((subTotal * gstPercent) / 100).toFixed(2));
    const grandTotal = Number((subTotal + gstAmount).toFixed(2));

    return {
      rawName: rawIt.rawName,
      status,
      matchedProductId: m?.matchedProductId || null,
      matchedProductName: m?.matchedProductName || null,
      confidence: m?.confidence || 0,
      candidates,
      quantity: rawIt.quantity,
      unit,
      packingType,
      unitPrice,
      discount,
      gstPercent,
      gstAmount,
      subTotal,
      grandTotal,
      godown,
      availableStock,
      expiryDate: m?.expiryDate || null,
      warnings,
    };
  });

  const subtotal = Number(resolvedItems.reduce((s, i) => s + i.subTotal, 0).toFixed(2));
  const gstTotal = Number(resolvedItems.reduce((s, i) => s + i.gstAmount, 0).toFixed(2));
  const grandTotal = Number((subtotal + gstTotal).toFixed(2));

  return {
    mode,
    transactionType,
    transcript,
    unsupportedFeature: "none",
    party,
    paymentType: extracted.paymentType !== "unknown" ? extracted.paymentType : null,
    supplierInvoiceNo: extracted.supplierInvoiceNo,
    currency:
      extracted.currency === "USD" || extracted.currency === "MVR" ? extracted.currency : null,
    notes: extracted.notes,
    items: resolvedItems,
    totals: {
      subtotal,
      gstTotal,
      grandTotal,
    },
    processingTimeMs: Date.now() - processingStartMs,
  };
}
