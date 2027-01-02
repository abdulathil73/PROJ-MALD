import type { StockEntry } from "../types";

export function normalizeDocRef(raw: unknown): string {
  return String(raw || "")
    .replace(/^#+/, "")
    .trim()
    .toLowerCase();
}

export function normalizeSupplierNameKey(raw?: string | null): string {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function entryMatchesPurchaseCompany(
  entry?: StockEntry | null,
  activeCompanyId?: string
): boolean {
  if (!entry) return false;
  if (!activeCompanyId || activeCompanyId === "all") return true;
  const entryCompanyId = String((entry as any).companyId || "").trim().toLowerCase();
  if (!entryCompanyId) return true;
  return entryCompanyId === String(activeCompanyId).trim().toLowerCase();
}

export function isPurchaseOrderEntry(entry: StockEntry | null | undefined): boolean {
  if (!entry || entry.type !== "in") return false;
  const sub = String(entry.subType || "").toLowerCase();
  const inv = String(entry.invoiceNo || "").trim().toUpperCase();
  return sub === "purchase_order" || inv.startsWith("PO");
}

export function stripDocPrefix(normRef: string): string {
  return normRef.replace(/^(?:grn|bill|pur|inv|po|dn|dln|qtn)-?/, "").trim();
}

export function isGrnEntry(entry: StockEntry | null | undefined): boolean {
  if (!entry || entry.type !== "in") return false;
  const sub = String(entry.subType || "").toLowerCase();
  const inv = String(entry.invoiceNo || "").trim().toUpperCase();
  const note = String(entry.note || "").toLowerCase();
  return (
    sub === "grn" ||
    sub === "purchase-grn" ||
    sub === "purchase_grn" ||
    inv.startsWith("GRN") ||
    note.includes("goods receipt note") ||
    note.includes("goods receive note")
  );
}

export function isPurchaseBillEntry(entry: StockEntry | null | undefined): boolean {
  if (!entry || entry.type !== "in") return false;
  const sub = String(entry.subType || "").toLowerCase();
  const inv = String(entry.invoiceNo || "").trim().toUpperCase();
  const note = String(entry.note || "").toLowerCase();
  if (
    sub === "grn" ||
    sub === "purchase-grn" ||
    sub === "purchase_grn" ||
    sub === "purchase_order" ||
    sub === "debit_note" ||
    sub === "purchase_return" ||
    sub === "logistics" ||
    sub === "stock_transfer" ||
    sub === "physical_stock" ||
    sub === "physical_adjustment" ||
    sub === "costing_inward"
  ) {
    return false;
  }
  if (inv.startsWith("GRN") || inv.startsWith("PO") || inv.startsWith("LOG") || inv.startsWith("DBN") || inv.startsWith("DRN") || inv.startsWith("COST")) {
    return false;
  }
  if (note.includes("auto-generated goods receipt note")) return false;
  return sub === "billing" || sub === "purchase" || !sub;
}

function addRefVariants(target: Set<string>, raw: unknown) {
  const norm = normalizeDocRef(raw);
  if (!norm) return;
  target.add(norm);
  const stripped = stripDocPrefix(norm);
  if (stripped && stripped.length >= 4) {
    target.add(stripped);
  }
}

export function collectUsedGrnRefsFromBills(entries: StockEntry[]): {
  usedGrnRefs: Set<string>;
  usedPoRefs: Set<string>;
  purchaseBills: StockEntry[];
} {
  const usedGrnRefs = new Set<string>();
  const usedPoRefs = new Set<string>();
  const purchaseBills: StockEntry[] = [];

  for (const en of entries || []) {
    if (!isPurchaseBillEntry(en)) continue;
    purchaseBills.push(en);

    const anyEn = en as any;
    addRefVariants(usedGrnRefs, anyEn.pulledGrnId);
    addRefVariants(usedGrnRefs, en.grnNo);
    addRefVariants(usedPoRefs, anyEn.pulledPoId);
    addRefVariants(usedPoRefs, en.poNo);

    if (en.note) {
      const grnMatches = en.note.match(/(?:Goods Receipt Note|Goods Receive Note|GRN)\s*#?([A-Za-z0-9_\/\-\.]+)/gi);
      if (grnMatches) {
        for (const m of grnMatches) {
          const extracted = m.replace(/^(?:Goods Receipt Note|Goods Receive Note|GRN)\s*#?/i, "");
          addRefVariants(usedGrnRefs, extracted);
        }
      }
      const poMatches = en.note.match(/(?:Purchase Order|PO)\s*#?([A-Za-z0-9_\/\-\.]+)/gi);
      if (poMatches) {
        for (const m of poMatches) {
          const extracted = m.replace(/^(?:Purchase Order|PO)\s*#?/i, "");
          addRefVariants(usedPoRefs, extracted);
        }
      }
    }
  }

  return { usedGrnRefs, usedPoRefs, purchaseBills };
}

export function isGrnAlreadyUsed(
  grn: StockEntry,
  entries: StockEntry[],
  precomputed?: ReturnType<typeof collectUsedGrnRefsFromBills>
): boolean {
  if (!grn || !isGrnEntry(grn)) return false;

  const anyGrn = grn as any;
  if (Boolean(anyGrn.isBilled) || Boolean(anyGrn.billedInvoiceNo)) {
    return true;
  }

  // Exclude auto-generated GRNs created when posting direct Purchase Bills
  if (grn.note && grn.note.toLowerCase().includes("auto-generated")) {
    return true;
  }

  const { usedGrnRefs, usedPoRefs, purchaseBills } =
    precomputed || collectUsedGrnRefsFromBills(entries || []);

  const grnRefs = new Set<string>();
  const idNorm = normalizeDocRef(grn.id);
  addRefVariants(grnRefs, grn.id);
  addRefVariants(grnRefs, grn.invoiceNo);
  if (idNorm) {
    const shortId = idNorm.slice(0, 6);
    if (shortId.length >= 4) {
      grnRefs.add(`grn-${shortId}`);
      grnRefs.add(shortId);
    }
  }

  for (const ref of grnRefs) {
    if (usedGrnRefs.has(ref)) return true;
  }

  // If this GRN came from a PO that already has a Purchase Bill, the GRN is also already billed
  const grnPoRefs = new Set<string>();
  addRefVariants(grnPoRefs, anyGrn.pulledPoId);
  addRefVariants(grnPoRefs, grn.poNo);
  if (grn.note) {
    const poMatches = grn.note.match(/(?:Purchase Order|PO)\s*#?([A-Za-z0-9_\/\-\.]+)/gi);
    if (poMatches) {
      for (const m of poMatches) {
        addRefVariants(grnPoRefs, m.replace(/^(?:Purchase Order|PO)\s*#?/i, ""));
      }
    }
  }
  for (const poRef of grnPoRefs) {
    if (usedPoRefs.has(poRef)) return true;
  }

  // Fallback check against each Purchase Bill directly (substring / partner+items heuristic)
  const grnInvNorm = normalizeDocRef(grn.invoiceNo);
  const grnInvClean = stripDocPrefix(grnInvNorm);

  for (const bill of purchaseBills) {
    if (bill.id === grn.id) continue;
    const anyBill = bill as any;
    const billNote = String(bill.note || "").toLowerCase();

    if (
      (grnInvNorm && billNote.includes(grnInvNorm)) ||
      (grnInvClean && grnInvClean.length >= 4 && billNote.includes(grnInvClean)) ||
      (idNorm && idNorm.length >= 6 && billNote.includes(idNorm))
    ) {
      return true;
    }

    const billPulledGrn = normalizeDocRef(anyBill.pulledGrnId);
    if (billPulledGrn && grnRefs.has(billPulledGrn)) {
      return true;
    }

    if (
      bill.partner &&
      grn.partner &&
      bill.partner.toLowerCase().trim() === grn.partner.toLowerCase().trim() &&
      bill.date &&
      grn.date &&
      bill.date >= grn.date
    ) {
      const billItems = bill.items || [];
      const grnItems = grn.items || [];
      if (billItems.length > 0 && grnItems.length > 0 && billItems.length === grnItems.length) {
        const billKey = billItems
          .map((i) => `${i.productId}:${Number(i.quantity) || 0}`)
          .sort()
          .join("|");
        const grnKey = grnItems
          .map((i) => `${i.productId}:${Number(i.quantity) || 0}`)
          .sort()
          .join("|");
        if (billKey === grnKey) {
          return true;
        }
      } else if (
        billItems.length === 0 &&
        grnItems.length === 0 &&
        bill.productId &&
        grn.productId &&
        bill.productId === grn.productId &&
        Number(bill.quantity) > 0 &&
        Number(bill.quantity) === Number(grn.quantity)
      ) {
        return true;
      }
    }
  }

  return false;
}

export interface PurchasePullFilterOptions {
  activeCompanyId?: string;
  supplierName?: string;
  requireSupplier?: boolean;
}

/**
 * Purchase Orders eligible to appear in Purchase Billing or GRN -> Pull Purchase Order.
 * Excludes POs already fulfilled in a GRN or converted into a Purchase Bill, other companies,
 * and other suppliers. When `requireSupplier` is true, returns empty until a supplier is selected/entered.
 */
export function filterAvailablePosForPurchase(
  entries: StockEntry[],
  options?: PurchasePullFilterOptions
): StockEntry[] {
  const targetSupplierKey = normalizeSupplierNameKey(options?.supplierName);
  if (options?.requireSupplier && !targetSupplierKey) {
    return [];
  }

  const companyScoped = (entries || []).filter((e) =>
    entryMatchesPurchaseCompany(e, options?.activeCompanyId)
  );

  const consumedPoKeys = new Set<string>();
  const addPoKey = (raw: unknown) => {
    const str = String(raw || "").trim();
    if (!str) return;
    const lower = str.toLowerCase();
    const clean = lower.replace(/^(po|bill|grn)-?/, "").trim();
    consumedPoKeys.add(str);
    consumedPoKeys.add(lower);
    if (clean) consumedPoKeys.add(clean);
  };

  for (const en of companyScoped) {
    if (!en || en.type !== "in") continue;
    const isGRN = isGrnEntry(en);
    const isBill = isPurchaseBillEntry(en);
    if (!isGRN && !isBill) continue;

    addPoKey((en as any).poNo);
    addPoKey((en as any).pulledPoId);

    if (en.note) {
      const matches = en.note.match(/(?:Purchase Order|PO)\s*#?([A-Za-z0-9_\/\-\.]+)/gi);
      if (matches) {
        for (const m of matches) {
          addPoKey(m.replace(/^(?:Purchase Order|PO)\s*#?/i, ""));
        }
      }
    }
  }

  return companyScoped.filter((e) => {
    if (!isPurchaseOrderEntry(e)) return false;

    if (
      (e as any).isBilled ||
      (e as any).isFulfilled ||
      (e as any).billedInvoiceNo ||
      (e as any).fulfilledInGRN
    ) {
      return false;
    }

    if (targetSupplierKey && normalizeSupplierNameKey(e.partner) !== targetSupplierKey) {
      return false;
    }

    const pInv = String(e.invoiceNo || "").trim();
    const pInvLower = pInv.toLowerCase();
    const pClean = pInvLower.replace(/^(po|bill|grn)-?/, "").trim();
    const pId = String(e.id || "").toLowerCase().trim();

    if (
      (pInv && consumedPoKeys.has(pInv)) ||
      (pInvLower && consumedPoKeys.has(pInvLower)) ||
      (pClean && consumedPoKeys.has(pClean)) ||
      (pId && consumedPoKeys.has(pId))
    ) {
      return false;
    }

    const isUsedByOther = companyScoped.some((other) => {
      if (!other || other.id === e.id || other.type !== "in") return false;
      if (!isGrnEntry(other) && !isPurchaseBillEntry(other)) return false;

      const otherPoNo = String(other.poNo || "").trim().toLowerCase();
      const otherPulledPoId = String((other as any).pulledPoId || "").trim().toLowerCase();
      if (
        (otherPoNo &&
          (otherPoNo === pInvLower || otherPoNo === pId || (pClean && otherPoNo.includes(pClean)))) ||
        (otherPulledPoId && (otherPulledPoId === pId || (pInvLower && otherPulledPoId === pInvLower)))
      ) {
        return true;
      }
      return false;
    });

    return !isUsedByOther;
  });
}

export function filterAvailableGrnsForBilling(
  entries: StockEntry[],
  options?: PurchasePullFilterOptions
): StockEntry[] {
  const targetSupplierKey = normalizeSupplierNameKey(options?.supplierName);
  if (options?.requireSupplier && !targetSupplierKey) {
    return [];
  }

  const companyScoped = (entries || []).filter((e) =>
    entryMatchesPurchaseCompany(e, options?.activeCompanyId)
  );
  const precomputed = collectUsedGrnRefsFromBills(companyScoped);

  return companyScoped.filter((e) => {
    if (!isGrnEntry(e)) return false;
    if (targetSupplierKey && normalizeSupplierNameKey(e.partner) !== targetSupplierKey) {
      return false;
    }
    return !isGrnAlreadyUsed(e, companyScoped, precomputed);
  });
}
