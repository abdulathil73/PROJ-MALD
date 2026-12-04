import type { Product, Supplier } from "../../types/index.js";
import type {
  ExtractedInvoiceProduct,
  MatchCandidate,
  MatchedInvoiceItem,
  MatchedSupplierResult,
  ProductMatchMethod,
} from "../../types/invoiceReader.types.js";

const FUZZY_AUTO_MATCH_THRESHOLD = 0.72;
const AMBIGUITY_MARGIN = 0.03;

const PACKING_NOISE_RE = /\b(\d+\s*x\s*\d+(?:\.\d+)?\s*(?:kg|kilo|kilos|g|gm|gms|grams?|ltrs?|litres?|liters?|l|ml|oz|pcs|pieces?|pkt|pkts|tin|tins|bag|bags|box|ctn|case|nos|dozen|dz)|(?:\d+(?:\.\d+)?)\s*(?:kg|kilo|kilos|g|gm|gms|grams?|ltrs?|litres?|liters?|l|ml|oz|pcs|pieces?|pkt|tin|bag|box|ctn|case|nos|dozen|dz)|case|bag|bags|ctn|carton|sling|j\/bag|pack|pkt|pkts|tin|tins|bottle|btl|can)\b/gi;

function extractPackSizes(value?: string | null): string[] {
  if (!value) return [];
  const matches = value.toLowerCase().match(/\b\d+(?:\.\d+)?\s*(?:kg|kilo|kilos|g|gm|gms|grams?|ltrs?|litres?|liters?|l|ml|oz)\b/gi) || [];
  return matches.map((m) =>
    m
      .toLowerCase()
      .replace(/\s+/g, "")
      .replace(/litres?|liters?|ltrs?/g, "l")
      .replace(/kilos?/g, "kg")
      .replace(/grams?|gms?/g, "g")
  );
}

function normalizeText(value?: string | null): string {
  if (!value) return "";
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(PACKING_NOISE_RE, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(value: string): string[] {
  return value
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function levenshteinSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const lenA = a.length;
  const lenB = b.length;
  const dp: number[] = Array.from({ length: lenB + 1 }, (_, j) => j);

  for (let i = 1; i <= lenA; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= lenB; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  const dist = dp[lenB];
  return 1 - dist / Math.max(lenA, lenB);
}

function computeTokenFuzzyScore(queryNorm: string, targetNorm: string): number {
  if (!queryNorm || !targetNorm) return 0;
  if (queryNorm === targetNorm) return 1;

  const qTokens = tokenize(queryNorm);
  const tTokens = tokenize(targetNorm);
  if (qTokens.length === 0 || tTokens.length === 0) {
    return levenshteinSimilarity(queryNorm, targetNorm);
  }

  let matchedWeight = 0;
  for (const qt of qTokens) {
    let bestToken = 0;
    for (const tt of tTokens) {
      if (qt === tt) {
        bestToken = 1;
        break;
      }
      if (tt.includes(qt) || qt.includes(tt)) {
        bestToken = Math.max(bestToken, 0.85);
      } else {
        const sim = levenshteinSimilarity(qt, tt);
        if (sim >= 0.78) bestToken = Math.max(bestToken, sim);
      }
    }
    matchedWeight += bestToken;
  }

  const coverage = matchedWeight / Math.max(qTokens.length, tTokens.length);
  const fullSim = levenshteinSimilarity(queryNorm, targetNorm);
  return Math.max(coverage, fullSim * 0.95);
}

function getProductCodes(product: Product): string[] {
  const p = product as any;
  const codes = [p.sku, p.code, p.productCode, p.itemCode, p.id]
    .filter((v) => typeof v === "string" && v.trim().length > 0)
    .map((v) => String(v).trim().toLowerCase());
  return Array.from(new Set(codes));
}

function getProductBrand(product: Product): string {
  const p = product as any;
  if (typeof p.brand === "string" && p.brand.trim()) return p.brand.trim().toLowerCase();
  const firstToken = (product.name || "").trim().split(/\s+/)[0] || "";
  return firstToken.toLowerCase();
}

function scoreSingleProduct(
  item: ExtractedInvoiceProduct,
  product: Product
): { score: number; method: Exclude<ProductMatchMethod, "unmatched"> } {
  const rawName = (item.productName || "").trim();
  const rawSku = (item.sku || "").trim().toLowerCase();
  const prodName = (product.name || "").trim();

  // Priority 1: Exact SKU / product code
  if (rawSku && getProductCodes(product).includes(rawSku)) {
    return { score: 1.0, method: "exact_sku" };
  }

  // Priority 2: Exact product name (case-insensitive)
  if (rawName && prodName && rawName.toLowerCase() === prodName.toLowerCase()) {
    return { score: 0.98, method: "exact_name" };
  }

  const normQuery = normalizeText(rawName);
  const normProd = normalizeText(prodName);
  const queryPacks = extractPackSizes(rawName);
  const prodPacks = extractPackSizes(prodName);
  const hasPackConflict =
    queryPacks.length > 0 &&
    prodPacks.length > 0 &&
    !queryPacks.some((qp) => prodPacks.includes(qp));
  const hasPackExact =
    queryPacks.length > 0 &&
    prodPacks.length > 0 &&
    queryPacks.some((qp) => prodPacks.includes(qp));

  // Priority 3: Normalized product name (guard against pack-size conflict like 5L vs 18L)
  if (normQuery && normProd && normQuery === normProd && !hasPackConflict) {
    return { score: hasPackExact ? 0.95 : 0.91, method: "normalized_name" };
  }

  // Priority 4: Brand + product name match
  const brand = getProductBrand(product);
  const normBrand = normalizeText(brand);
  if (
    !hasPackConflict &&
    normBrand.length >= 2 &&
    normQuery.includes(normBrand) &&
    normProd.includes(normBrand)
  ) {
    const score = computeTokenFuzzyScore(normQuery, normProd);
    if (score >= 0.78) {
      return { score: Math.min(0.89, Math.max(0.82, score)), method: "brand_product_name" };
    }
  }

  // Priority 5: Fuzzy name matching (penalize pack-size conflict so uncertain variants stay unmatched)
  let fuzzyScore = computeTokenFuzzyScore(normQuery || rawName.toLowerCase(), normProd || prodName.toLowerCase());
  if (hasPackConflict) fuzzyScore = Math.max(0, fuzzyScore - 0.35);
  else if (hasPackExact) fuzzyScore = Math.min(0.9, fuzzyScore + 0.05);

  return { score: Number(fuzzyScore.toFixed(3)), method: "fuzzy_name" };
}

/**
 * Match extracted invoice items against the existing product catalogue.
 * Priority: exact SKU -> exact name -> normalized name -> brand+product -> fuzzy.
 * Leaves ambiguous ties and uncertain matches (< 0.72) unmatched so the user selects manually.
 */
export function matchProductsAgainstCatalogue(
  items: ExtractedInvoiceProduct[],
  catalogue: Product[],
  defaultGodown = "CGD",
  invoiceDate?: string | null
): MatchedInvoiceItem[] {
  // Perishable expiry counts from the invoice date (fallback: today), as addEntry does for purchases.
  const parsedBase = invoiceDate ? new Date(invoiceDate) : null;
  const baseMs = parsedBase && !Number.isNaN(parsedBase.getTime()) ? parsedBase.getTime() : Date.now();
  return items.map((item) => {
    const ranked: MatchCandidate[] = [];

    for (const product of catalogue) {
      if (!product || !product.id || !product.name) continue;
      const { score, method } = scoreSingleProduct(item, product);
      if (score >= 0.35) {
        ranked.push({
          productId: product.id,
          name: product.name,
          score: Number(score.toFixed(3)),
          method,
        });
      }
    }

    ranked.sort((a, b) => b.score - a.score);
    const best = ranked[0];
    const second = ranked[1];
    const isExact = best && (best.method === "exact_sku" || best.method === "exact_name");
    const isAmbiguousTie =
      !isExact &&
      best &&
      second &&
      best.productId !== second.productId &&
      best.score - second.score < AMBIGUITY_MARGIN;

    const isReliable = Boolean(
      best &&
        !isAmbiguousTie &&
        (isExact ||
          best.method === "normalized_name" ||
          best.method === "brand_product_name" ||
          best.score >= FUZZY_AUTO_MATCH_THRESHOLD)
    );

    const matchedProduct = isReliable ? catalogue.find((p) => p.id === best.productId) : undefined;
    const expiryDate =
      matchedProduct?.isPerishable && matchedProduct.expiryDays > 0
        ? new Date(baseMs + matchedProduct.expiryDays * 86_400_000).toISOString().split("T")[0]
        : null;

    return {
      ...item,
      matchedProductId: isReliable ? best.productId : null,
      matchedProductName: isReliable ? best.name : null,
      confidence: best ? Math.round(best.score * 100) : 0,
      matchMethod: isReliable ? best.method : "unmatched",
      isMatched: isReliable,
      candidateMatches: ranked.slice(0, 5),
      godown: defaultGodown,
      expiryDate,
    };
  });
}

/** Match extracted supplier against existing PostgreSQL suppliers by GSTIN first, then name. */
export function matchSupplierAgainstRegistry(
  supplierName: string | null,
  supplierGstin: string | null,
  suppliers: Supplier[]
): MatchedSupplierResult {
  const gstinClean = (supplierGstin || "").trim().toUpperCase();
  if (gstinClean && gstinClean !== "URP") {
    const byGst = suppliers.find((s) => (s.gstNo || "").trim().toUpperCase() === gstinClean);
    if (byGst) {
      return {
        matchedSupplierId: byGst.id,
        matchedSupplierName: byGst.name,
        confidence: 100,
        matchMethod: "exact_gstin",
      };
    }
  }

  const nameClean = (supplierName || "").trim();
  if (!nameClean) {
    return {
      matchedSupplierId: null,
      matchedSupplierName: null,
      confidence: 0,
      matchMethod: "unmatched",
    };
  }

  const exact = suppliers.find((s) => s.name.trim().toLowerCase() === nameClean.toLowerCase());
  if (exact) {
    return {
      matchedSupplierId: exact.id,
      matchedSupplierName: exact.name,
      confidence: 98,
      matchMethod: "exact_name",
    };
  }

  const normTarget = normalizeText(nameClean);
  let bestSupplier: Supplier | null = null;
  let bestScore = 0;

  for (const s of suppliers) {
    const sNorm = normalizeText(s.name);
    if (sNorm && normTarget && sNorm === normTarget) {
      return {
        matchedSupplierId: s.id,
        matchedSupplierName: s.name,
        confidence: 92,
        matchMethod: "normalized_name",
      };
    }
    const score = computeTokenFuzzyScore(normTarget, sNorm);
    if (score > bestScore) {
      bestScore = score;
      bestSupplier = s;
    }
  }

  if (bestSupplier && bestScore >= 0.72) {
    return {
      matchedSupplierId: bestSupplier.id,
      matchedSupplierName: bestSupplier.name,
      confidence: Math.round(bestScore * 100),
      matchMethod: "fuzzy_name",
    };
  }

  return {
    matchedSupplierId: null,
    matchedSupplierName: null,
    confidence: Math.round(bestScore * 100),
    matchMethod: "unmatched",
  };
}
