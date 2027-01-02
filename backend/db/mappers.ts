import type { Product, Customer, Supplier, InvoiceItem, StockEntry, Voucher, SpoilageRecord, Godown, EmployeeUser } from "../types/index.js";

export const ALL_GODOWNS: string[] = ["CGD", "CGP", "CGU", "CSD", "CSU"];

export function getGodownClimate(g: string): string {
  if (!g) return "Standard Storage (22°C)";
  const lower = String(g).toLowerCase();
  if (lower.includes("cold") || lower.includes("chilled") || lower.includes("refrigerat") || lower.includes("fruit") || lower.includes("perish")) {
    return "Refrigerated Cold Room (4°C)";
  }
  if (lower.includes("temp") || lower.includes("dry fruit") || lower.includes("cool")) {
    return "Temperate Storage (12°C)";
  }
  return "Spices & Standard Storage (22°C)";
}

export const PRODUCT_KNOWN_KEYS = new Set([
  "id",
  "name",
  "category",
  "unit",
  "packingType",
  "packingTypes",
  "packingPrices",
  "buyPrice",
  "sellPrice",
  "isPerishable",
  "expiryDays",
  "gstPercent",
  "godownStocks",
  "stock",
]);

export const CUSTOMER_KNOWN_KEYS = new Set([
  "id",
  "name",
  "address",
  "phone",
  "gstNo",
  "email",
  "creditLimitDays",
  "creditLimitAmount",
]);

export const SUPPLIER_KNOWN_KEYS = new Set([
  "id",
  "name",
  "address",
  "phone",
  "gstNo",
  "email",
]);

export const ENTRY_KNOWN_KEYS = new Set([
  "id",
  "productId",
  "godown",
  "type",
  "quantity",
  "pricePerUnit",
  "date",
  "dueDate",
  "expiryDate",
  "partner",
  "note",
  "subType",
  "paymentType",
  "partnerAddress",
  "partnerPhone",
  "partnerGST",
  "gstPercent",
  "subTotal",
  "grandTotal",
  "invoiceNo",
  "deliveryStatus",
  "godownDeliveryStatus",
  "productDeliveryStatus",
  "billedInvoiceNo",
  "isBilled",
  "paidAmount",
  "isPaid",
  "items",
  "payments",
]);

export const ITEM_KNOWN_KEYS = new Set([
  "productId",
  "godown",
  "quantity",
  "pricePerUnit",
  "gstPercent",
  "subTotal",
  "grandTotal",
  "expiryDate",
  "buyPrice",
  "deliveryStatus",
]);

export const VOUCHER_KNOWN_KEYS = new Set([
  "id",
  "voucherNo",
  "type",
  "date",
  "debitAccount",
  "creditAccount",
  "amount",
  "mode",
  "referenceNo",
  "narration",
]);

export const SPOILAGE_KNOWN_KEYS = new Set([
  "id",
  "spoilageNo",
  "productId",
  "productName",
  "godown",
  "quantity",
  "unit",
  "unitCost",
  "totalLoss",
  "date",
  "reason",
  "loggedBy",
  "notes",
]);

export const USER_KNOWN_KEYS = new Set([
  "id",
  "employeeId",
  "employeeName",
  "username",
  "password",
  "role",
  "responsibility",
  "basicSalary",
  "allowances",
  "overtime",
  "totalSalary",
]);

export function pickExtra(obj: Record<string, any>, known: Set<string>): Record<string, any> {
  const extra: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!known.has(k) && v !== undefined) {
      extra[k] = v;
    }
  }
  return extra;
}

export function rowToProduct(r: any): Product {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  const prod: any = {
    ...extra,
    id: r.id,
    name: r.name,
    category: r.category,
    unit: r.unit,
    packingType: r.packing_type || "",
    packingTypes: Array.isArray(r.packing_types) ? r.packing_types : [],
    packingPrices: r.packing_prices && typeof r.packing_prices === "object" ? r.packing_prices : {},
    buyPrice: Number(r.buy_price || 0),
    sellPrice: Number(r.sell_price || 0),
    isPerishable: Boolean(r.is_perishable),
    expiryDays: Number(r.expiry_days || 0),
  };
  if (r.gst_percent !== null && r.gst_percent !== undefined) prod.gstPercent = Number(r.gst_percent);
  if (r.godown_stocks && typeof r.godown_stocks === "object" && Object.keys(r.godown_stocks).length > 0) {
    prod.godownStocks = r.godown_stocks;
  }
  if (r.stock !== null && r.stock !== undefined) prod.stock = Number(r.stock);
  return prod;
}

export function rowToCustomer(r: any): Customer & Record<string, any> {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  return {
    ...extra,
    id: r.id,
    name: r.name,
    address: r.address,
    phone: r.phone,
    gstNo: r.gst_no,
    ...(r.email ? { email: r.email } : {}),
    ...(r.credit_limit_days ? { creditLimitDays: Number(r.credit_limit_days) } : {}),
    ...(r.credit_limit_amount ? { creditLimitAmount: Number(r.credit_limit_amount) } : {}),
  };
}

export function rowToSupplier(r: any): Supplier & Record<string, any> {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  return {
    ...extra,
    id: r.id,
    name: r.name,
    address: r.address,
    phone: r.phone,
    gstNo: r.gst_no,
    ...(r.email ? { email: r.email } : {}),
  };
}

export function rowToItem(r: any): InvoiceItem {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  return {
    ...extra,
    productId: r.product_id,
    godown: r.godown,
    quantity: Number(r.quantity || 0),
    pricePerUnit: Number(r.price_per_unit || 0),
    gstPercent: Number(r.gst_percent || 0),
    subTotal: Number(r.sub_total || 0),
    grandTotal: Number(r.grand_total || 0),
    ...(r.expiry_date ? { expiryDate: r.expiry_date } : {}),
    ...(r.buy_price !== null && r.buy_price !== undefined ? { buyPrice: Number(r.buy_price) } : {}),
    ...(r.delivery_status ? { deliveryStatus: r.delivery_status } : {}),
  };
}

export function rowToEntry(r: any, items: InvoiceItem[], payments: { method: "cash" | "card" | "transfer" | "credit"; amount: number }[]): StockEntry {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  const entry: any = {
    ...extra,
    id: r.id,
    productId: r.product_id,
    godown: r.godown,
    type: r.type,
    quantity: Number(r.quantity || 0),
    pricePerUnit: Number(r.price_per_unit || 0),
    date: r.date,
    partner: r.partner,
    note: r.note || "",
    paymentType: r.payment_type || "cash",
    partnerAddress: r.partner_address || "",
    partnerPhone: r.partner_phone || "",
    partnerGST: r.partner_gst || "",
    gstPercent: Number(r.gst_percent || 0),
    subTotal: Number(r.sub_total || 0),
    grandTotal: Number(r.grand_total || 0),
    deliveryStatus: r.delivery_status || "not_delivered",
    godownDeliveryStatus: r.godown_delivery_status || {},
    productDeliveryStatus: r.product_delivery_status || {},
    items,
  };
  if (r.due_date) entry.dueDate = r.due_date;
  if (r.expiry_date) entry.expiryDate = r.expiry_date;
  if (r.sub_type) entry.subType = r.sub_type;
  if (r.invoice_no) entry.invoiceNo = r.invoice_no;
  if (r.billed_invoice_no) entry.billedInvoiceNo = r.billed_invoice_no;
  if (r.is_billed !== null && r.is_billed !== undefined) entry.isBilled = Boolean(r.is_billed);
  if (r.paid_amount) entry.paidAmount = Number(r.paid_amount);
  if (r.is_paid) entry.isPaid = Boolean(r.is_paid);
  if (r.created_at && !entry.createdAt) {
    entry.createdAt = r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at);
  }
  if (r.seq_order !== undefined && r.seq_order !== null) {
    entry.seqOrder = Number(r.seq_order);
  }
  if (payments.length > 0) entry.payments = payments;
  return entry;
}

export function rowToVoucher(r: any): Voucher {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  const voucher: any = {
    ...extra,
    id: r.id,
    voucherNo: r.voucher_no,
    type: r.type,
    date: r.date,
    debitAccount: r.debit_account,
    creditAccount: r.credit_account,
    amount: Number(r.amount || 0),
    mode: r.mode,
    referenceNo: r.reference_no || "",
    narration: r.narration || "",
  };
  if (r.created_at && !voucher.createdAt) {
    voucher.createdAt = r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at);
  }
  if (r.seq_order !== undefined && r.seq_order !== null) {
    voucher.seqOrder = Number(r.seq_order);
  }
  return voucher;
}

export function rowToSpoilage(r: any): SpoilageRecord {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  const spoilage: any = {
    ...extra,
    id: r.id,
    spoilageNo: r.spoilage_no,
    productId: r.product_id,
    productName: r.product_name,
    godown: r.godown,
    quantity: Number(r.quantity || 0),
    unit: r.unit,
    unitCost: Number(r.unit_cost || 0),
    totalLoss: Number(r.total_loss || 0),
    date: r.date,
    reason: r.reason,
    ...(r.logged_by ? { loggedBy: r.logged_by } : {}),
    ...(r.notes ? { notes: r.notes } : {}),
  };
  if (r.created_at && !spoilage.createdAt) {
    spoilage.createdAt = r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at);
  }
  if (r.seq_order !== undefined && r.seq_order !== null) {
    spoilage.seqOrder = Number(r.seq_order);
  }
  return spoilage;
}

export function rowToUser(r: any): EmployeeUser & Record<string, any> {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  const basicSalary = Number(r.basic_salary || 0);
  const allowances = Number(r.allowances || 0);
  const overtime = Number(r.overtime || 0);
  return {
    ...extra,
    id: r.id,
    employeeId: r.employee_id || "",
    employeeName: r.employee_name || "",
    username: r.username || "",
    password: r.password || "123",
    role: r.role || "Staff",
    responsibility: r.responsibility || "",
    basicSalary,
    allowances,
    overtime,
    totalSalary: Number(r.total_salary || basicSalary + allowances + overtime),
  };
}

export interface StockIndex {
  entryGodowns: Set<string>;
  totalByProduct: Map<string, number>;
  byProductGodown: Map<string, Map<string, number>>;
  godownTotals: Map<string, { totalIn: number; totalOut: number; uniqueProductIds: Set<string> }>;
}

/**
 * Single O(E) pass over entries that computes per-product total stock,
 * per-(product, godown) stock, and per-godown analytics without O(P*G*E) rescans.
 */
export function buildStockIndexFromEntries(
  entries: StockEntry[],
  products?: Product[] | Map<string, Product>
): StockIndex {
  const entryGodowns = new Set<string>(ALL_GODOWNS);
  const totalByProduct = new Map<string, number>();
  const byProductGodown = new Map<string, Map<string, number>>();
  const godownTotals = new Map<string, { totalIn: number; totalOut: number; uniqueProductIds: Set<string> }>();

  const prodUnitMap = new Map<string, string>();
  if (products instanceof Map) {
    for (const [id, p] of products.entries()) {
      if (id && p?.unit) prodUnitMap.set(id, p.unit);
    }
  } else if (Array.isArray(products)) {
    for (const p of products) {
      if (p?.id && p.unit) prodUnitMap.set(p.id, p.unit);
    }
  }

  const getEffQty = (productId: string | undefined, qty: unknown, packingType?: string, fallbackUnit?: string): number => {
    const rawQty = Number(qty || 0);
    if (!Number.isFinite(rawQty) || rawQty === 0) return 0;
    const unit = (productId ? prodUnitMap.get(productId) : "") || fallbackUnit || "";
    const mult = getServerPackingMultiplier(packingType, unit);
    return Math.round((rawQty * mult + Number.EPSILON) * 10000) / 10000;
  };

  const linkedBases = new Set<string>();
  for (const e of entries) {
    const inv = String(e.invoiceNo || "").trim();
    if (inv.startsWith("DN-")) linkedBases.add(inv.slice(3));
    if (inv.startsWith("GRN-")) linkedBases.add(inv.slice(4));
  }

  const recordGodownStat = (g: string, productId: string, qty: number, type: string, subType?: string) => {
    if (!g) return;
    entryGodowns.add(g);
    let stat = godownTotals.get(g);
    if (!stat) {
      stat = { totalIn: 0, totalOut: 0, uniqueProductIds: new Set<string>() };
      godownTotals.set(g, stat);
    }
    if (productId) stat.uniqueProductIds.add(productId);
    const sub = String(subType || "").toLowerCase().trim();
    const isPhysAdj = sub === "physical_adjustment" || sub === "physical_stock";
    if (isPhysAdj) {
      // Physical stock is only for stock-in additions, never reported as outbound dispatches
      stat.totalIn = Math.max(0, stat.totalIn + (type === "in" ? qty : -qty));
      return;
    }
    if (type === "in") stat.totalIn += qty;
    else stat.totalOut += qty;
  };

  const addStockDelta = (productId: string, godown: string, delta: number) => {
    if (!productId || delta === 0) return;
    const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;
    totalByProduct.set(productId, round4((totalByProduct.get(productId) || 0) + delta));
    if (godown) {
      let gMap = byProductGodown.get(productId);
      if (!gMap) {
        gMap = new Map<string, number>();
        byProductGodown.set(productId, gMap);
      }
      gMap.set(godown, round4((gMap.get(godown) || 0) + delta));
    }
  };

  for (const e of entries) {
    if (e.godown) entryGodowns.add(e.godown);
    const isStockTransfer = String(e.subType || "").toLowerCase().trim() === "stock_transfer";
    if (isStockTransfer && (e as any).targetGodown) entryGodowns.add((e as any).targetGodown);
    const transferHasExplicitLegs =
      isStockTransfer &&
      ((e as any).sourceDeliveryStatus !== undefined || (e as any).destinationReceiveStatus !== undefined);
    const transferSrcDelivered = !isStockTransfer
      ? true
      : transferHasExplicitLegs
      ? (e as any).sourceDeliveryStatus === "delivered"
      : true;
    const transferDstReceived = !isStockTransfer
      ? true
      : transferHasExplicitLegs
      ? (e as any).destinationReceiveStatus === "received"
      : true;

    const statSkip =
      e.subType === "quotation" || e.subType === "purchase_order" || e.subType === "logistics";
    if (!statSkip) {
      if (e.items && e.items.length > 0) {
        for (const item of e.items) {
          const effQty = getEffQty(item.productId, item.quantity, (item as any).packingType, (item as any).unit);
          if (item.godown) {
            entryGodowns.add(item.godown);
            if (!isStockTransfer || transferSrcDelivered) {
              recordGodownStat(item.godown, item.productId, effQty, isStockTransfer ? "out" : e.type, e.subType);
            }
          }
          if (isStockTransfer) {
            const tgt = (item as any).targetGodown || (e as any).targetGodown;
            if (tgt) {
              entryGodowns.add(tgt);
              if (transferDstReceived) {
                recordGodownStat(tgt, item.productId, effQty, "in", e.subType);
              }
            }
          }
        }
      } else if (e.godown) {
        const effQty = getEffQty(e.productId, e.quantity, (e as any).packingType, (e as any).unit);
        if (!isStockTransfer || transferSrcDelivered) {
          recordGodownStat(e.godown, e.productId, effQty, isStockTransfer ? "out" : e.type, e.subType);
        }
        if (isStockTransfer && (e as any).targetGodown) {
          entryGodowns.add((e as any).targetGodown);
          if (transferDstReceived) {
            recordGodownStat((e as any).targetGodown, e.productId, effQty, "in", e.subType);
          }
        }
      }
    }

    if (e.subType === "quotation" || e.subType === "purchase_order" || e.subType === "logistics") continue;
    const isGRN = e.subType === "grn" || e.subType === "purchase-grn" || e.subType === "purchase_grn";
    const isDN = e.subType === "delivery_note" || e.subType === "sales-delivery";
    const isBilling = e.subType === "billing" || !e.subType;
    const anyE = e as any;
    if (isBilling) {
      if (anyE.deliveryNoteNo || anyE.grnNo || anyE.pulledGrnId || anyE.isFromGrn) continue;
      if (e.invoiceNo && linkedBases.has(String(e.invoiceNo).trim())) continue;
      if (e.deliveryStatus && e.deliveryStatus !== "delivered") continue;
    }

    if (isStockTransfer) {
      if (e.items && e.items.length > 0) {
        for (const item of e.items) {
          const effQty = getEffQty(item.productId, item.quantity, (item as any).packingType, (item as any).unit);
          const srcG = item.godown || anyE.fromGodown || e.godown || "";
          const tgtG = (item as any).targetGodown || anyE.targetGodown || "";
          if (srcG && transferSrcDelivered) addStockDelta(item.productId, srcG, -effQty);
          if (tgtG && transferDstReceived) addStockDelta(item.productId, tgtG, effQty);
        }
      } else if (e.productId) {
        const effQty = getEffQty(e.productId, e.quantity, anyE.packingType, anyE.unit);
        const srcG = anyE.fromGodown || e.godown || "";
        const tgtG = anyE.targetGodown || "";
        if (srcG && transferSrcDelivered) addStockDelta(e.productId, srcG, -effQty);
        if (tgtG && transferDstReceived) addStockDelta(e.productId, tgtG, effQty);
      }
      continue;
    }

    const coeff = e.type === "in" ? 1 : -1;

    if (e.items && e.items.length > 0) {
      for (const item of e.items) {
        if (isGRN || isDN) {
          const itemDelivered =
            item.deliveryStatus === "delivered" || (!item.deliveryStatus && e.deliveryStatus === "delivered");
          if (!itemDelivered) continue;
        }
        const effQty = getEffQty(item.productId, item.quantity, (item as any).packingType, (item as any).unit);
        addStockDelta(item.productId, item.godown || "", effQty * coeff);
      }
    } else if (e.productId) {
      if ((isGRN || isDN) && e.deliveryStatus !== "delivered") continue;
      const effQty = getEffQty(e.productId, e.quantity, (e as any).packingType, (e as any).unit);
      addStockDelta(e.productId, e.godown || "", effQty * coeff);
    }
  }

  return { entryGodowns, totalByProduct, byProductGodown, godownTotals };
}

export function computeStockFromEntries(entries: StockEntry[], productId: string, godown?: Godown): number {
  const index = buildStockIndexFromEntries(entries);
  if (godown) {
    return index.byProductGodown.get(productId)?.get(godown) || 0;
  }
  return index.totalByProduct.get(productId) || 0;
}

export function getServerPackingMultiplier(packingTypeStr?: string, productUnit?: string): number {
  if (!packingTypeStr || !String(packingTypeStr).trim()) return 1;
  const str = String(packingTypeStr).trim();
  const prodUnit = String(productUnit || "").trim().toLowerCase();
  if (str.toLowerCase() === prodUnit || str.toLowerCase() === "standard" || str.toLowerCase() === "default") {
    return 1;
  }
  const match = str.match(
    /(\d+(?:\.\d+)?|\.\d+)\s*(kg|kilo|kilograms?|g|gram|grams?|gm|l|liter|litres?|ltr|ml|pkt|packets?|pack|packs|tin|tins|can|cans|bottle|bottles|jar|jars|box|boxes|bag|bags|pcs|pc|piece|pieces|ctn|carton|cartons|roll|rolls|sack|sacks|drum|drums)?/i
  );
  if (match) {
    const numVal = parseFloat(match[1]);
    if (!Number.isNaN(numVal) && numVal > 0) {
      const pu = (match[2] || "").toLowerCase();
      if (["g", "gram", "grams", "gm"].includes(pu) && ["kg", "kilo", "kilograms"].includes(prodUnit)) {
        return numVal < 1 ? numVal : numVal / 1000;
      }
      if (["kg", "kilo", "kilograms"].includes(pu) && ["g", "gram", "grams", "gm"].includes(prodUnit)) {
        return numVal * 1000;
      }
      if (["ml"].includes(pu) && ["l", "liter", "litres", "ltr"].includes(prodUnit)) {
        return numVal < 1 ? numVal : numVal / 1000;
      }
      if (["l", "liter", "litres", "ltr"].includes(pu) && ["ml"].includes(prodUnit)) {
        return numVal * 1000;
      }
      return numVal;
    }
  }
  return 1;
}

export function normalizeServerHoldGodown(raw?: string): string {
  const s = String(raw || "").trim();
  if (!s || s === "1" || s.toLowerCase() === "godown 1") return "A";
  return s.replace(/^Godown\s+/i, "").trim().toUpperCase();
}

export const SERVER_SALES_BILL_HOLD_DURATION_MS = 6 * 60 * 60 * 1000;

export function isServerQuotationEntry(e?: StockEntry | null): boolean {
  if (!e || e.type !== "out") return false;
  const sub = String(e.subType || "").toLowerCase();
  return sub === "quotation" || sub === "sales-quotation" || Boolean(e.invoiceNo && e.invoiceNo.toUpperCase().startsWith("QTN"));
}

export function isServerPostedSalesBillEntry(e?: StockEntry | null): boolean {
  if (!e || e.type !== "out") return false;
  if ((e as any).isCancelled || String((e as any).quotationStatus || "").toLowerCase() === "cancelled") return false;
  const sub = String(e.subType || "").trim().toLowerCase();
  if (sub && sub !== "billing" && sub !== "sales") return false;
  const inv = String(e.invoiceNo || "").trim().toUpperCase();
  if (
    inv.startsWith("QTN") ||
    inv.startsWith("DN") ||
    inv.startsWith("DLN") ||
    inv.startsWith("CRN") ||
    inv.startsWith("CN-") ||
    /^CN\d/.test(inv) ||
    inv.startsWith("DBN") ||
    inv.startsWith("DRN") ||
    inv.startsWith("TRN") ||
    inv.startsWith("TRF") ||
    inv.startsWith("LOG")
  ) {
    return false;
  }
  const note = String(e.note || "").toLowerCase();
  if (note.includes("auto-generated delivery note")) return false;
  return true;
}

export function isServerDeliveryNoteEntry(e?: StockEntry | null): boolean {
  if (!e || e.type !== "out") return false;
  const sub = String(e.subType || "").trim().toLowerCase();
  const inv = String(e.invoiceNo || "").trim().toUpperCase();
  return (
    sub === "delivery_note" ||
    sub === "sales-delivery" ||
    inv.startsWith("DN-") ||
    /^DN\d/.test(inv) ||
    inv.startsWith("DLN-") ||
    String(e.id || "").toLowerCase().startsWith("entry_dn_")
  );
}

function getServerSalesBillHoldExpiresAtMs(e?: StockEntry | null): number | null {
  if (!e) return null;
  const anyE = e as any;
  const rawExpires = anyE.holdExpiresAt || anyE.holdUntil;
  if (rawExpires) {
    const t = Date.parse(String(rawExpires));
    if (Number.isFinite(t)) return t;
  }
  const rawPosted = anyE.postedAt || anyE.createdAt || anyE.created_at;
  if (rawPosted) {
    const t = Date.parse(String(rawPosted));
    if (Number.isFinite(t)) return t + SERVER_SALES_BILL_HOLD_DURATION_MS;
  }
  const idMatch = String(e.id || "").match(/^entry_(?:dn_)?(\d{13})(?:_|$)/);
  if (idMatch) {
    const t = Number(idMatch[1]);
    if (Number.isFinite(t) && t > 1_500_000_000_000) return t + SERVER_SALES_BILL_HOLD_DURATION_MS;
  }
  return null;
}

function findServerLinkedDnForBill(bill: StockEntry, entries: StockEntry[]): StockEntry | null {
  const bId = normEntryRef(bill.id);
  const bInv = normEntryRef(bill.invoiceNo);
  const bDnNo = normEntryRef((bill as any).deliveryNoteNo);
  const bDnClean = bDnNo.replace(/^(?:dn|dln|inv)-?/, "");

  for (const e of entries || []) {
    if (!e || e.id === bill.id || !isServerDeliveryNoteEntry(e)) continue;
    const eId = normEntryRef(e.id);
    const eInv = normEntryRef(e.invoiceNo);
    const eInvClean = eInv.replace(/^(?:dn|dln|inv)-?/, "");
    const eBilled = normEntryRef(e.billedInvoiceNo);
    const eNote = String(e.note || "").toLowerCase();
    if (
      (bDnNo && (eInv === bDnNo || eId === bDnNo || (bDnClean && eInvClean === bDnClean))) ||
      (bInv && (eInv === `dn-${bInv}` || eBilled === bInv || eNote.includes(`sales bill #${bInv}`))) ||
      (bId && eBilled === bId)
    ) {
      return e;
    }
  }
  return null;
}

function isServerLineDeliveredOnEntry(
  entry: StockEntry | null | undefined,
  item: any,
  idx: number
): boolean {
  if (!entry) return false;
  if (item?.deliveryStatus) return item.deliveryStatus === "delivered";
  const pds = (entry as any).productDeliveryStatus || {};
  if (pds[`${idx}`]) return pds[`${idx}`] === "delivered";
  if (item?.productId && pds[`${item.productId}_${idx}`]) {
    return pds[`${item.productId}_${idx}`] === "delivered";
  }
  if (item?.productId && pds[item.productId]) return pds[item.productId] === "delivered";
  const gds = (entry as any).godownDeliveryStatus || {};
  const rawG = item?.godown || entry.godown || "A";
  if (rawG && gds[rawG]) return gds[rawG] === "delivered";
  const normG = normalizeServerHoldGodown(rawG);
  if (normG && gds[normG]) return gds[normG] === "delivered";
  return entry.deliveryStatus === "delivered";
}

function isServerBillLineDelivered(
  bill: StockEntry,
  linkedDn: StockEntry | null,
  item: any,
  idx: number
): boolean {
  if (isServerLineDeliveredOnEntry(bill, item, idx)) return true;
  if (!linkedDn) return false;
  const dnItems = linkedDn.items || [];
  const normG = normalizeServerHoldGodown(item?.godown || bill.godown);
  const dnItemAtIdx = dnItems[idx];
  if (
    dnItemAtIdx &&
    dnItemAtIdx.productId === item?.productId &&
    normalizeServerHoldGodown(dnItemAtIdx.godown || linkedDn.godown) === normG
  ) {
    if (isServerLineDeliveredOnEntry(linkedDn, dnItemAtIdx, idx)) return true;
  }
  const matchedDnIdx = dnItems.findIndex(
    (di) =>
      di &&
      di.productId === item?.productId &&
      normalizeServerHoldGodown(di.godown || linkedDn.godown) === normG
  );
  if (matchedDnIdx >= 0) {
    if (isServerLineDeliveredOnEntry(linkedDn, dnItems[matchedDnIdx], matchedDnIdx)) return true;
  }
  return linkedDn.deliveryStatus === "delivered";
}

export function computeServerHeldStock(
  entries: StockEntry[],
  products: Product[],
  excludeQuotationId?: string,
  excludeQuotationNo?: string,
  options?: {
    excludeEntryId?: string;
    nowMs?: number;
  }
): {
  heldByKey: Map<string, number>;
  refsByKey: Map<string, string[]>;
  sourcesByKey: Map<string, ("quotation" | "sales_bill")[]>;
} {
  const nowMs = options?.nowMs ?? Date.now();
  const excludeEntryId = String(options?.excludeEntryId || "").trim().toLowerCase();
  const prodMap = new Map<string, Product>();
  for (const p of products || []) {
    if (p?.id) prodMap.set(p.id, p);
  }

  const usedRefs = new Set<string>();
  for (const en of entries || []) {
    if (!en || isServerQuotationEntry(en)) continue;
    if ((en as any).isCancelled || String((en as any).quotationStatus || "").toLowerCase() === "cancelled") continue;
    const qNo = String((en as any).quotationNo || "").trim();
    const qPid = String((en as any).pulledQuotationId || "").trim();
    if (qNo) usedRefs.add(qNo.toLowerCase());
    if (qPid) usedRefs.add(qPid.toLowerCase());
  }

  const exId = String(excludeQuotationId || "").trim().toLowerCase();
  const exNo = String(excludeQuotationNo || "").trim().toLowerCase();

  const heldByKey = new Map<string, number>();
  const refsByKey = new Map<string, string[]>();
  const sourcesByKey = new Map<string, ("quotation" | "sales_bill")[]>();

  const recordHold = (key: string, qty: number, refLabel: string, source: "quotation" | "sales_bill") => {
    heldByKey.set(key, (heldByKey.get(key) || 0) + qty);
    const refs = refsByKey.get(key) || [];
    if (!refs.includes(refLabel)) refs.push(refLabel);
    refsByKey.set(key, refs);
    const srcs = sourcesByKey.get(key) || [];
    if (!srcs.includes(source)) srcs.push(source);
    sourcesByKey.set(key, srcs);
  };

  // 1. Active holding Quotations
  for (const q of entries || []) {
    if (!isServerQuotationEntry(q)) continue;
    if (!(q as any).holdStock) continue;
    if ((q as any).isCancelled || String((q as any).quotationStatus || "").toLowerCase() === "cancelled") continue;
    if (q.isBilled || q.billedInvoiceNo || String((q as any).quotationStatus || "").toLowerCase() === "billed") continue;

    const qId = String(q.id || "").trim().toLowerCase();
    const qInv = String(q.invoiceNo || "").trim().toLowerCase();
    const qShort = `qtn-${qId.slice(0, 6)}`;
    if (excludeEntryId && qId === excludeEntryId) continue;
    if (usedRefs.has(qId) || (qInv && usedRefs.has(qInv)) || usedRefs.has(qShort)) continue;
    if (exId && (exId === qId || (qInv && exId === qInv) || exId === qShort)) continue;
    if (exNo && (exNo === qId || (qInv && exNo === qInv) || exNo === qShort)) continue;

    const refLabel = q.invoiceNo || `QTN-${(q.id || "").slice(0, 6)}`;
    const qItems =
      q.items && q.items.length > 0
        ? q.items
        : q.productId && q.quantity
        ? [{ productId: q.productId, godown: q.godown || "A", quantity: q.quantity, packingType: (q as any).packingType }]
        : [];

    for (const it of qItems as any[]) {
      if (!it?.productId) continue;
      const prod = prodMap.get(it.productId);
      const mult = getServerPackingMultiplier(it.packingType, prod?.unit);
      const qty = Math.max(0, (Number(it.quantity) || 0) * mult);
      if (qty <= 0) continue;
      const g = normalizeServerHoldGodown(it.godown);
      recordHold(`${it.productId}::${g}`, qty, refLabel, "quotation");
    }
  }

  // 2. Posted Sales Bills (Cash OR Credit) holding undelivered quantities for up to 6 hours
  for (const bill of entries || []) {
    if (!isServerPostedSalesBillEntry(bill)) continue;
    const bId = String(bill.id || "").trim().toLowerCase();
    if (excludeEntryId && bId === excludeEntryId) continue;

    const holdExpiresAtMs = getServerSalesBillHoldExpiresAtMs(bill);
    if (holdExpiresAtMs === null) continue;
    if (holdExpiresAtMs - nowMs <= 0) continue; // 6-hour hold expired -> automatically released

    const linkedDn = findServerLinkedDnForBill(bill, entries);
    if ((bill as any).deliveryNoteNo && linkedDn?.deliveryStatus === "delivered") continue;

    const refLabel = bill.invoiceNo || `INV-${(bill.id || "").slice(0, 6)}`;
    const billItems =
      bill.items && bill.items.length > 0
        ? bill.items
        : bill.productId && bill.quantity
        ? [
            {
              productId: bill.productId,
              godown: bill.godown || "A",
              quantity: bill.quantity,
              packingType: (bill as any).packingType,
              deliveryStatus: bill.deliveryStatus,
            },
          ]
        : [];

    for (let idx = 0; idx < billItems.length; idx++) {
      const it = billItems[idx] as any;
      if (!it?.productId) continue;
      if (isServerBillLineDelivered(bill, linkedDn, it, idx)) continue;

      const prod = prodMap.get(it.productId);
      const mult = getServerPackingMultiplier(it.packingType, prod?.unit);
      const qty = Math.max(0, (Number(it.quantity) || 0) * mult);
      if (qty <= 0) continue;
      const g = normalizeServerHoldGodown(it.godown || bill.godown);
      recordHold(`${it.productId}::${g}`, qty, refLabel, "sales_bill");
    }
  }

  return { heldByKey, refsByKey, sourcesByKey };
}

function normEntryRef(val?: string | null): string {
  return String(val || "").replace(/^#/, "").trim().toLowerCase();
}

export function isServerPurchaseOrderEntry(e?: StockEntry | null): boolean {
  if (!e || e.type !== "in") return false;
  const sub = String(e.subType || "").toLowerCase().trim();
  const inv = String(e.invoiceNo || "").trim().toUpperCase();
  return sub === "purchase_order" || sub === "po" || inv.startsWith("PO-") || inv.startsWith("PO");
}

export function isServerPurchaseGrnEntry(e?: StockEntry | null): boolean {
  if (!e || e.type !== "in") return false;
  const sub = String(e.subType || "").toLowerCase().trim();
  const inv = String(e.invoiceNo || "").trim().toUpperCase();
  const idStr = String(e.id || "").trim().toLowerCase();
  return (
    sub === "grn" ||
    sub === "purchase-grn" ||
    sub === "purchase_grn" ||
    inv.startsWith("GRN-") ||
    inv.startsWith("GRN") ||
    idStr.startsWith("entry_grn_")
  );
}

export function isServerPurchaseBillEntry(e?: StockEntry | null): boolean {
  if (!e || e.type !== "in") return false;
  if (isServerPurchaseOrderEntry(e) || isServerPurchaseGrnEntry(e)) return false;
  const sub = String(e.subType || "").toLowerCase().trim();
  return sub === "billing" || sub === "purchase" || !sub;
}

function buildEntryIdentityRefs(e: StockEntry): Set<string> {
  const refs = new Set<string>();
  const idNorm = normEntryRef(e.id);
  const invNorm = normEntryRef(e.invoiceNo);
  if (idNorm) refs.add(idNorm);
  if (invNorm) refs.add(invNorm);
  if (idNorm && idNorm.length >= 6) {
    const short6 = idNorm.slice(0, 6);
    if (isServerPurchaseOrderEntry(e)) refs.add(`po-${short6}`);
    else if (isServerPurchaseGrnEntry(e)) refs.add(`grn-${short6}`);
    else if (isServerPurchaseBillEntry(e)) {
      refs.add(`bill-${short6}`);
      refs.add(`pur-${short6}`);
    }
  }
  return refs;
}

function setsIntersect(a: Set<string>, b: Set<string>): boolean {
  for (const v of a) {
    if (v && b.has(v)) return true;
  }
  return false;
}

function extractGrnRefsFromEntry(e: StockEntry): Set<string> {
  const refs = new Set<string>();
  const anyE = e as any;
  const add = (raw?: string | null) => {
    const n = normEntryRef(raw);
    if (n) refs.add(n);
  };
  add(anyE.pulledGrnId);
  add(anyE.grnNo);
  const invNorm = normEntryRef(e.invoiceNo);
  if (invNorm) refs.add(`grn-${invNorm}`);
  const note = String(e.note || "");
  const noteMatch = note.match(/(?:Goods Receipt Note|Goods Receive Note|GRN)\s*#?([A-Za-z0-9\/\-\.]+)/i);
  if (noteMatch?.[1]) add(noteMatch[1]);
  return refs;
}

function extractPoRefsFromEntry(e: StockEntry): Set<string> {
  const refs = new Set<string>();
  const anyE = e as any;
  const add = (raw?: string | null) => {
    const n = normEntryRef(raw);
    if (n) refs.add(n);
  };
  add(anyE.pulledPoId);
  add(anyE.poNo);
  const note = String(e.note || "");
  const noteMatch = note.match(/(?:Purchase Order|PO)\s*#?([A-Za-z0-9\/\-\.]+)/i);
  if (noteMatch?.[1]) add(noteMatch[1]);
  return refs;
}

/**
 * Resolves all `stock_entries` rows to delete when removing `idOrInvoiceNo`.
 * When deleting a Purchase Bill (`PUR-...`), cascades cleanly across the entire
 * linked procurement chain: Purchase Bill + linked GRN(s) (pulled or auto-generated)
 * + linked Purchase Order(s) (pulled directly or via the GRN), while never touching
 * unrelated bills, GRNs, or POs.
 */
export function collectPurchaseCascadeDeleteEntries(
  allEntries: StockEntry[],
  idOrInvoiceNo: string
): StockEntry[] {
  const list = Array.isArray(allEntries) ? allEntries : [];
  const targetNorm = normEntryRef(idOrInvoiceNo);
  if (!targetNorm) return [];

  const target = list.find(
    (e) => e && (normEntryRef(e.id) === targetNorm || normEntryRef(e.invoiceNo) === targetNorm)
  );
  if (!target) return [];

  const selected = new Map<string, StockEntry>();
  selected.set(target.id, target);

  if (!isServerPurchaseBillEntry(target)) {
    return Array.from(selected.values());
  }

  const billRefs = buildEntryIdentityRefs(target);
  const billInvNorm = normEntryRef(target.invoiceNo);
  const billGrnRefs = extractGrnRefsFromEntry(target);

  // 1. Collect all GRNs linked to this Purchase Bill (pulled GRN or auto-generated GRN)
  const matchedGrns: StockEntry[] = [];
  for (const e of list) {
    if (!e || selected.has(e.id) || !isServerPurchaseGrnEntry(e)) continue;
    const gRefs = buildEntryIdentityRefs(e);
    const gBilledNorm = normEntryRef(e.billedInvoiceNo);
    const gNoteLower = String(e.note || "").toLowerCase();
    const noteMatchesBill =
      Boolean(billInvNorm) &&
      (gNoteLower.includes(`purchase bill #${billInvNorm}`) ||
        gNoteLower.includes(`purchase bill ${billInvNorm}`));

    if (
      setsIntersect(billGrnRefs, gRefs) ||
      (gBilledNorm && billRefs.has(gBilledNorm)) ||
      noteMatchesBill
    ) {
      selected.set(e.id, e);
      matchedGrns.push(e);
    }
  }

  // 2. Collect all Purchase Orders linked to this Purchase Bill directly OR via any matched GRN
  const sourceDocsForPo = [target, ...matchedGrns];
  const allPoRefsFromChain = new Set<string>();
  const allSourceIdentityRefs = new Set<string>();
  for (const src of sourceDocsForPo) {
    for (const r of extractPoRefsFromEntry(src)) allPoRefsFromChain.add(r);
    for (const r of buildEntryIdentityRefs(src)) allSourceIdentityRefs.add(r);
  }

  const matchedPos: StockEntry[] = [];
  for (const e of list) {
    if (!e || selected.has(e.id) || !isServerPurchaseOrderEntry(e)) continue;
    const poRefs = buildEntryIdentityRefs(e);
    const poBilledNorm = normEntryRef(e.billedInvoiceNo);
    const poFulfilledGrnNorm = normEntryRef((e as any).fulfilledInGRN);

    if (
      setsIntersect(allPoRefsFromChain, poRefs) ||
      (poBilledNorm && allSourceIdentityRefs.has(poBilledNorm)) ||
      (poFulfilledGrnNorm && allSourceIdentityRefs.has(poFulfilledGrnNorm))
    ) {
      selected.set(e.id, e);
      matchedPos.push(e);
    }
  }

  // 3. Closure: if a matched PO also had a GRN created for it (not billed to some other Purchase Bill), remove that GRN too
  if (matchedPos.length > 0) {
    const matchedPoIdentityRefs = new Set<string>();
    const matchedPoFulfilledRefs = new Set<string>();
    for (const po of matchedPos) {
      for (const r of buildEntryIdentityRefs(po)) matchedPoIdentityRefs.add(r);
      const fg = normEntryRef((po as any).fulfilledInGRN);
      if (fg) matchedPoFulfilledRefs.add(fg);
    }

    for (const e of list) {
      if (!e || selected.has(e.id) || !isServerPurchaseGrnEntry(e)) continue;
      const gBilledNorm = normEntryRef(e.billedInvoiceNo);
      // Never delete a GRN explicitly billed to a DIFFERENT Purchase Bill
      if (gBilledNorm && !billRefs.has(gBilledNorm)) continue;

      const gRefs = buildEntryIdentityRefs(e);
      const gPoRefs = extractPoRefsFromEntry(e);
      if (
        setsIntersect(gPoRefs, matchedPoIdentityRefs) ||
        setsIntersect(gRefs, matchedPoFulfilledRefs)
      ) {
        selected.set(e.id, e);
      }
    }
  }

  return Array.from(selected.values());
}
