import {
  TrendingUp, TrendingDown, Warehouse, AlertTriangle, Search, Check, LayoutDashboard, BoxIcon, BarChart2, Bot, X, Coins, Calculator, Tag, Clock, ShieldAlert, Receipt, Boxes, Truck, Scale
} from "lucide-react";
import type { Godown, Category, CompanyBranch, Product, InvoiceItem, StockEntry, GodownBatchOption, ProductSuggestionItem } from "../types";
import type { UserItem } from "../pages/MasterConsoleView";
import { getPackingMultiplier, getProductRecordedBuyPrice } from "../packingUtils";
import { computeHeldStockSummary, isQuotationEntry } from "./quotationHoldUtils";

export const setupPdfWorker = (lib?: any) => {
  if (!lib || !lib.GlobalWorkerOptions) return;
  const ver = lib.version || "6.2.108";
  if (ver.startsWith("6.") || ver.startsWith("5.") || ver.startsWith("4.")) {
    lib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${ver}/build/pdf.worker.min.mjs`;
  } else {
    lib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${ver}/pdf.worker.min.js`;
  }
};

export const PRECONFIGURED_COMPANIES: CompanyBranch[] = [
  {
    id: "city_sales",
    name: "City Sales Pvt Ltd",
    code: "CITY",
    godownCount: 5,
    godowns: ["CGD", "CGP", "CGU", "CSD", "CSU"],
    address: "M.MOOSUM BAHAARU, GROUND FLOOR, MALE",
    phone: "+960 756-2022/957-1424",
    email: "sales.citysales@gmail.com",
    gstNo: "1142902GST501",
    bankDetails: "AC NO. 7730000461303 -BML MVR",
    colorName: "gold",
    rgb: [217, 119, 6],
    themeHex: "#d97706",
    badgeBg: "bg-amber-500/15",
    badgeText: "text-amber-800 dark:text-amber-300",
    borderClass: "border-amber-500/40"
  },
  {
    id: "fb_evening",
    name: "F&B Evening Store Pvt. Ltd.",
    code: "FBES",
    godownCount: 4,
    godowns: ["1", "2", "3", "4"],
    address: "H. Coral Reef, Boduthakurufaanu Magu, Male, Rep. of Maldives",
    phone: "330 3750, 330 0436",
    fax: "334 3803",
    email: "info@fnbeve.com",
    gstNo: "GST1001FBES",
    colorName: "orange",
    rgb: [234, 88, 12],
    themeHex: "#ea580c",
    badgeBg: "bg-orange-500/15",
    badgeText: "text-orange-800 dark:text-orange-300",
    borderClass: "border-orange-500/40"
  },
  {
    id: "fb_fihara",
    name: "F&B Evening Store Fihara Pvt Ltd",
    code: "FBEF",
    godownCount: 3,
    godowns: ["1", "2", "3"],
    address: "Ameenee Magu, Male', Maldives",
    phone: "+960 332 4002",
    gstNo: "GST1002FBEF",
    colorName: "green",
    rgb: [16, 185, 129],
    themeHex: "#10b981",
    badgeBg: "bg-emerald-500/15",
    badgeText: "text-emerald-800 dark:text-emerald-300",
    borderClass: "border-emerald-500/40"
  },
  {
    id: "annlee",
    name: "Annlee Pvt Ltd",
    code: "ANNL",
    godownCount: 4,
    godowns: ["1", "2", "3", "4"],
    address: "Hithigas Magu, Hulhumale', Maldives",
    phone: "+960 333 4003",
    gstNo: "GST1003ANNL",
    colorName: "blue",
    rgb: [37, 99, 235],
    themeHex: "#2563eb",
    badgeBg: "bg-blue-500/15",
    badgeText: "text-blue-800 dark:text-blue-300",
    borderClass: "border-blue-500/40"
  }
];

export const ALL_COMPANIES_OBJECT: CompanyBranch = {
  id: "all",
  name: "All Companies (Combined View)",
  code: "ALL",
  godownCount: 16,
  godowns: ["CGD", "CGP", "CGU", "CSD", "CSU", "1", "2", "3", "4"],
  address: "All 4 Branch Outlets & Godown Hubs",
  phone: "+960 300 0000",
  gstNo: "GST-ENTERPRISE-ALL",
  colorName: "purple",
  rgb: [124, 58, 237],
  themeHex: "#7c3aed",
  badgeBg: "bg-purple-500/15",
  badgeText: "text-purple-800 dark:text-purple-300",
  borderClass: "border-purple-500/40"
};

export const COMPANY_OPTIONS: CompanyBranch[] = [
  ALL_COMPANIES_OBJECT,
  ...PRECONFIGURED_COMPANIES
];

export function getPreconfiguredCompanyGodowns(companyId?: string): string[] {
  const cId = companyId || (typeof localStorage !== "undefined" ? localStorage.getItem("active_company_id") : null) || "city_sales";
  const legacyCodes = new Set("ABCDEFGHIJKLMNOPQR".split(""));
  if (cId === "all") {
    const all = new Set<string>();
    PRECONFIGURED_COMPANIES.forEach((comp) => {
      (comp.godowns || []).forEach((g) => {
        const cleaned = String(g || "").trim();
        if (cleaned && !legacyCodes.has(cleaned.toUpperCase())) all.add(cleaned);
      });
    });
    return Array.from(all);
  }
  const matched = PRECONFIGURED_COMPANIES.find((c) => c.id === cId);
  if (matched && matched.godowns && matched.godowns.length > 0) {
    const filtered = matched.godowns.filter((g) => !legacyCodes.has(g.toUpperCase()));
    if (filtered.length > 0) return filtered;
  }
  return cId === "city_sales" ? ["CGD", "CGP", "CGU", "CSD", "CSU"] : ["1", "2", "3", "4"];
}

export function getCompanyGodowns(companyId?: string): string[] {
  const cId = companyId || localStorage.getItem("active_company_id") || "city_sales";
  try {
    if (cId === "all") {
      const allGodowns = new Set<string>();
      ["city_sales", "fb_evening", "fb_fihara", "annlee"].forEach(compKey => {
        getCompanyGodowns(compKey).forEach(g => allGodowns.add(g));
      });
      return Array.from(allGodowns);
    }

    const legacyCodes = new Set("ABCDEFGHIJKLMNOPQR".split(""));
    const set = new Set<string>();

    // 1. Check company specific master godowns (created in Godown Master)
    const masterKey = `company_${cId}_master_godowns`;
    const savedMaster = localStorage.getItem(masterKey) || (cId === "fb_evening" ? localStorage.getItem("master_godowns") : null);
    if (savedMaster !== null) {
      try {
        const parsedMaster = JSON.parse(savedMaster);
        if (Array.isArray(parsedMaster)) {
          parsedMaster.forEach((g: any) => {
            const val = (g.code || g.name || g.id || "").trim();
            if (val && !legacyCodes.has(val.toUpperCase())) set.add(val);
          });
          if (set.size > 0) return Array.from(set);
        }
      } catch (err) {}
    }

    // 2. Check company godowns list
    const listKey = `company_${cId}_godowns_list`;
    const savedList = localStorage.getItem(listKey);
    if (savedList !== null) {
      try {
        const parsedList = JSON.parse(savedList);
        if (Array.isArray(parsedList)) {
          parsedList.forEach((g: any) => {
            const val = String(g || "").trim();
            if (val && !legacyCodes.has(val.toUpperCase())) set.add(val);
          });
          if (set.size > 0) return Array.from(set);
        }
      } catch (err) {}
    }

    if (set.size > 0) {
      return Array.from(set);
    }

    // Fallback default from PRECONFIGURED_COMPANIES
    const matched = PRECONFIGURED_COMPANIES.find(c => c.id === cId);
    if (matched && matched.godowns && matched.godowns.length > 0) {
      const filtered = matched.godowns.filter(g => !legacyCodes.has(g.toUpperCase()));
      if (filtered.length > 0) return filtered;
    }

    if (cId === "city_sales") {
      return ["CGD", "CGP", "CGU", "CSD", "CSU"];
    }

    return ["1", "2", "3", "4"];
  } catch (e) {
    return cId === "city_sales" ? ["CGD", "CGP", "CGU", "CSD", "CSU"] : ["1", "2", "3", "4"];
  }
}

export const getStockEntrySubTotal = (e: Partial<StockEntry> | null | undefined): number => {
  if (!e) return 0;
  if (typeof e.subTotal === "number" && e.subTotal > 0) {
    return e.subTotal;
  }
  if (e.items && e.items.length > 0) {
    const sum = e.items.reduce((acc, i) => {
      if (typeof i.subTotal === "number" && i.subTotal > 0) return acc + i.subTotal;
      const qty = typeof i.quantity === "number" ? i.quantity : 0;
      const rate = typeof i.pricePerUnit === "number" ? i.pricePerUnit : 0;
      return acc + (qty * rate);
    }, 0);
    if (sum > 0) return sum;
  }
  const qty = typeof e.quantity === "number" ? e.quantity : 0;
  const rate = typeof e.pricePerUnit === "number" ? e.pricePerUnit : 0;
  return qty * rate;
};

export const getStockEntryGrandTotal = (e: Partial<StockEntry> | null | undefined): number => {
  if (!e) return 0;
  if (typeof e.grandTotal === "number" && e.grandTotal > 0) {
    return e.grandTotal;
  }
  if (e.items && e.items.length > 0) {
    const sum = e.items.reduce((acc, i) => {
      if (typeof i.grandTotal === "number" && i.grandTotal > 0) return acc + i.grandTotal;
      if (typeof i.subTotal === "number" && i.subTotal > 0) {
        const gst = typeof i.gstPercent === "number" ? i.gstPercent : 12;
        return acc + (i.subTotal * (1 + gst / 100));
      }
      const qty = typeof i.quantity === "number" ? i.quantity : 0;
      const rate = typeof i.pricePerUnit === "number" ? i.pricePerUnit : 0;
      const gst = typeof i.gstPercent === "number" ? i.gstPercent : 12;
      return acc + (qty * rate * (1 + gst / 100));
    }, 0);
    if (sum > 0) return sum;
  }
  if (typeof e.subTotal === "number" && e.subTotal > 0) {
    const gst = typeof e.gstPercent === "number" ? e.gstPercent : 12;
    return e.subTotal * (1 + gst / 100);
  }
  const qty = typeof e.quantity === "number" ? e.quantity : 0;
  const rate = typeof e.pricePerUnit === "number" ? e.pricePerUnit : 0;
  if (qty > 0 || rate > 0) {
    const gst = typeof e.gstPercent === "number" ? e.gstPercent : 12;
    return qty * rate * (1 + gst / 100);
  }
  return 0;
};

export const isFinancialEntry = (e: Partial<StockEntry> | null | undefined): boolean => {
  if (!e) return false;
  const sub = (e.subType || "").toLowerCase();
  // Exclude non-financial documents: POs, Quotations, GRNs, Delivery Notes, Logistics, Transfers & Audit Adjustments
  if (sub === "quotation" || sub === "sales-quotation" || sub === "purchase_order" || sub === "po" || sub === "logistics") return false;
  if (sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn" || sub === "delivery_note" || sub === "sales-delivery" || sub === "dn") return false;
  if (sub === "stock_transfer" || sub === "transfer" || sub === "physical_stock" || sub === "physical_adjustment" || sub === "costing_inward") return false;
  if (e.invoiceNo && (
    e.invoiceNo.toUpperCase().startsWith("QTN") || 
    e.invoiceNo.toUpperCase().startsWith("PO") || 
    e.invoiceNo.toUpperCase().startsWith("GRN") || 
    e.invoiceNo.toUpperCase().startsWith("DN") || 
    e.invoiceNo.toUpperCase().startsWith("DLN") ||
    e.invoiceNo.toUpperCase().startsWith("LOG") ||
    e.invoiceNo.toUpperCase().startsWith("COST")
  )) return false;
  const note = (e.note || "").toLowerCase();
  if (note.includes("auto-generated delivery note") || note.includes("auto-generated goods receipt note")) return false;
  const id = e.id || "";
  if (id.startsWith("entry_grn_") || id.startsWith("entry_dn_") || ["e1", "e2", "e3", "e4"].includes(id)) return false;
  return true;
};

export const normalizeToISODate = (dStr: string): string => {
  if (!dStr) return "";
  dStr = dStr.trim();
  if (dStr.includes("T")) dStr = dStr.split("T")[0];
  if (/^\d{2}[\/\-]\d{2}[\/\-]\d{4}$/.test(dStr)) {
    const parts = dStr.split(/[\/\-]/);
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  if (/^\d{4}[\/\-]\d{2}[\/\-]\d{2}$/.test(dStr)) {
    const parts = dStr.split(/[\/\-]/);
    return `${parts[0]}-${parts[1]}-${parts[2]}`;
  }
  return dStr;
};

export const getExactPurchaseExpiryDate = (
  productId: string,
  godown?: Godown | string,
  entries?: StockEntry[],
  fallbackExpiryDays: number = 365
): string => {
  if (!productId) return "";

  let rawDate = "";

  // 1. Search for an exact match in IN entries for both productId and godown (latest entries first)
  const inEntries = (entries || []).filter(e => e.type === "in");
  for (let idx = inEntries.length - 1; idx >= 0; idx--) {
    const e = inEntries[idx];
    if (e.items && e.items.length > 0) {
      for (const item of e.items) {
        if (item.productId === productId && (!godown || item.godown === godown)) {
          const exp = item.expiryDate || e.expiryDate;
          if (exp) {
            rawDate = exp;
            break;
          }
        }
      }
    } else if (e.productId === productId && (!godown || e.godown === godown)) {
      if (e.expiryDate) {
        rawDate = e.expiryDate;
        break;
      }
    }
    if (rawDate) break;
  }

  // 2. If no match for specific godown, search IN entries for any godown for this productId
  if (!rawDate) {
    for (let idx = inEntries.length - 1; idx >= 0; idx--) {
      const e = inEntries[idx];
      if (e.items && e.items.length > 0) {
        for (const item of e.items) {
          if (item.productId === productId) {
            const exp = item.expiryDate || e.expiryDate;
            if (exp) {
              rawDate = exp;
              break;
            }
          }
        }
      } else if (e.productId === productId) {
        if (e.expiryDate) {
          rawDate = e.expiryDate;
          break;
        }
      }
      if (rawDate) break;
    }
  }

  if (rawDate) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      return rawDate;
    }
    const match = rawDate.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
    if (match) {
      return `${match[3]}-${match[2]}-${match[1]}`;
    }
    return rawDate;
  }

  return new Date(Date.now() + (fallbackExpiryDays || 365) * 86400000).toISOString().split("T")[0];
};

export function parseExpiryDateToTimestamp(dateStr?: string): number {
  if (!dateStr) return Infinity;
  const s = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const t = new Date(s).getTime();
    if (!isNaN(t)) return t;
  }
  const ddmmyyyy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (ddmmyyyy) {
    const d = parseInt(ddmmyyyy[1], 10);
    const m = parseInt(ddmmyyyy[2], 10) - 1;
    const y = parseInt(ddmmyyyy[3], 10);
    const t = new Date(y, m, d).getTime();
    if (!isNaN(t)) return t;
  }
  const parsed = new Date(s).getTime();
  return isNaN(parsed) ? Infinity : parsed;
}

export function getDaysRemainingFromExpiry(expDateStr?: string): number | undefined {
  if (!expDateStr) return undefined;
  const ts = parseExpiryDateToTimestamp(expDateStr);
  if (ts === Infinity) return undefined;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.ceil((ts - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function computeProductGodownBatches(
  product?: Product | null,
  entries?: StockEntry[],
  godownsList: string[] = [],
  cartItems: InvoiceItem[] = [],
  activeCompanyId?: string,
  excludeQuotationId?: string,
  excludeEntryId?: string,
  nowMs?: number
): GodownBatchOption[] {
  if (!product) return [];

  const batches: GodownBatchOption[] = [];

  // Active company godowns list strictly from Godown Hub
  const cList = (godownsList && godownsList.length > 0) 
    ? godownsList 
    : getCompanyGodowns(activeCompanyId || localStorage.getItem("active_company_id") || "fb_evening");

  const companyEntries = (entries || []).filter(e => {
    if (activeCompanyId && activeCompanyId !== "all" && (e as any).companyId) {
      return (e as any).companyId === activeCompanyId;
    }
    return true;
  });

  // 1. Iterate through each Godown in Godown Hub for active company
  cList.forEach(g => {
    // Exact Godown Hub stock is the single ground-truth:
    const hubStock = Number(product.godownStocks?.[g as Godown]) || 0;
    if (hubStock <= 0) return; // Only godowns that currently store stock in Godown Hub are shown

    // Find purchase entries for this product in this godown
    const inBatchesMap: Record<string, number> = {};

    companyEntries.forEach(e => {
      if (e.type === "in" && e.items && e.items.length > 0) {
        e.items.forEach(it => {
          if (it.productId === product.id && (it.godown === g || (!it.godown && g === cList[0]))) {
            const rawExp = it.expiryDate || e.expiryDate || "";
            if (!inBatchesMap[rawExp]) inBatchesMap[rawExp] = 0;
            inBatchesMap[rawExp] += (Number(it.quantity) || 0);
          }
        });
      }
    });

    // Deduct recorded sales (out entries, excluding quotations) for this product in this godown
    companyEntries.forEach(e => {
      if (e.type === "out" && !isQuotationEntry(e) && e.items && e.items.length > 0) {
        e.items.forEach(it => {
          if (it.productId === product.id && (it.godown === g || (!it.godown && g === cList[0]))) {
            const rawExp = it.expiryDate || e.expiryDate || "";
            if (rawExp && inBatchesMap[rawExp] !== undefined) {
              inBatchesMap[rawExp] -= (Number(it.quantity) || 0);
            }
          }
        });
      }
    });

    // Sort recorded batches by earliest expiry date first
    const recordedBatches = Object.entries(inBatchesMap)
      .map(([rawExp, qty]) => ({ rawExp, qty }))
      .filter(b => b.qty > 0)
      .sort((a, b) => parseExpiryDateToTimestamp(a.rawExp) - parseExpiryDateToTimestamp(b.rawExp));

    let remainingHubStock = hubStock;

    if (recordedBatches.length > 0) {
      for (const b of recordedBatches) {
        if (remainingHubStock <= 0) break;
        const allocated = Math.min(b.qty, remainingHubStock);
        if (allocated > 0) {
          batches.push({
            godown: g as Godown,
            rawExpiryDate: b.rawExp,
            expiryDate: formatDDMMYYYY(b.rawExp),
            totalBatchQty: allocated,
            availableQty: allocated,
            heldQty: 0,
            daysRemaining: getDaysRemainingFromExpiry(b.rawExp)
          });
          remainingHubStock -= allocated;
        }
      }
    }

    // If Godown Hub holds more stock than accounted for by recorded purchase entries
    if (remainingHubStock > 0) {
      const fallbackExp = getExactPurchaseExpiryDate(product.id, g, entries, product.expiryDays);
      const existing = batches.find(b => b.godown === g && (b.rawExpiryDate === fallbackExp || b.expiryDate === formatDDMMYYYY(fallbackExp)));
      if (existing) {
        existing.totalBatchQty += remainingHubStock;
        existing.availableQty += remainingHubStock;
      } else {
        batches.push({
          godown: g as Godown,
          rawExpiryDate: fallbackExp,
          expiryDate: formatDDMMYYYY(fallbackExp),
          totalBatchQty: remainingHubStock,
          availableQty: remainingHubStock,
          heldQty: 0,
          daysRemaining: getDaysRemainingFromExpiry(fallbackExp)
        });
      }
    }
  });

  // Fallback: If product has flat stock but godown stocks map was not partitioned yet
  if (batches.length === 0 && (product.stock || 0) > 0) {
    const fallbackGdn = (cList[0] || "A") as Godown;
    const exactExp = getExactPurchaseExpiryDate(product.id, fallbackGdn, entries, product.expiryDays);
    batches.push({
      godown: fallbackGdn,
      rawExpiryDate: exactExp,
      expiryDate: formatDDMMYYYY(exactExp),
      totalBatchQty: product.stock || 0,
      availableQty: product.stock || 0,
      heldQty: 0,
      daysRemaining: getDaysRemainingFromExpiry(exactExp)
    });
  }

  // FIRST EXPIRING PRODUCT MUST LIST FIRST: Ascending order of expiry date
  batches.sort((a, b) => {
    const tA = parseExpiryDateToTimestamp(a.rawExpiryDate || a.expiryDate);
    const tB = parseExpiryDateToTimestamp(b.rawExpiryDate || b.expiryDate);
    if (tA !== tB) return tA - tB;
    return a.godown.localeCompare(b.godown);
  });

  // Deduct stock held by active quotations (holdStock) and posted undelivered Sales Bills (6h hold)
  const holdSummary = computeHeldStockSummary(companyEntries, [product], {
    excludeQuotationId,
    excludeEntryId,
    fallbackGodown: cList[0] || "A",
    activeCompanyId,
    nowMs,
  });
  const holdingDetails = holdSummary.getHoldingQuotations(product.id);
  if (holdingDetails.length > 0) {
    for (const h of holdingDetails) {
      let toHold = h.qty;
      const gBatches = batches.filter(
        (b) => b.godown.toUpperCase() === h.godown.toUpperCase()
      );
      // 1. Prefer batch matching exact expiryDate if specified on the quotation item
      if (h.expiryDate) {
        const expMatch = gBatches.find(
          (b) =>
            b.rawExpiryDate === h.expiryDate ||
            b.expiryDate === formatDDMMYYYY(h.expiryDate)
        );
        if (expMatch && toHold > 0) {
          const cap = Math.max(0, expMatch.totalBatchQty - (expMatch.heldQty || 0));
          const take = Math.min(cap, toHold);
          expMatch.heldQty = (expMatch.heldQty || 0) + take;
          toHold -= take;
        }
      }
      // 2. Otherwise allocate FIFO across earliest-expiring batches in that godown
      for (const b of gBatches) {
        if (toHold <= 0) break;
        const cap = Math.max(0, b.totalBatchQty - (b.heldQty || 0));
        const take = Math.min(cap, toHold);
        b.heldQty = (b.heldQty || 0) + take;
        toHold -= take;
      }
    }
  }

  // Deduct held quotation stock and current session cart items for each specific batch
  batches.forEach(b => {
    const inCart = (cartItems || [])
      .filter(item => 
        item.productId === product.id && 
        item.godown === b.godown && 
        (item.expiryDate ? (item.expiryDate === b.rawExpiryDate || item.expiryDate === b.expiryDate) : true)
      )
      .reduce((sum, item) => sum + (Number(item.quantity) || 0) * getPackingMultiplier(item.packingType, product.unit), 0);
    b.availableQty = Math.max(0, b.totalBatchQty - (b.heldQty || 0) - inCart);
  });

  return batches;
}

export const CATEGORIES: Category[] = ["Spices", "Dry Fruits", "Fruits", "Vegetables", "Other"];

export const ALL_GODOWNS: Godown[] = [];

export const CATEGORY_COLORS: Record<Category, string> = {
  "Spices": "#9A6B16",
  "Dry Fruits": "#1F543D",
  "Fruits": "#8C4A32",
  "Vegetables": "#3E7B5E",
  "Other": "#64746B",
};

export function getGodownClimateLabel(g: string): string {
  try {
    const customMeta = JSON.parse(localStorage.getItem("custom_godowns_metadata") || "{}");
    if (customMeta[g] && customMeta[g].climate) {
      return customMeta[g].climate;
    }
  } catch (e) {}

  if (["A", "B"].includes(g)) return "Spices & Dry Goods (22°C)";
  if (["C", "D"].includes(g)) return "Temperate Storage (12°C)";
  if (["E", "F"].includes(g)) return "Refrigerated Cold Room (4°C)";
  return "Ambient Dry Storage";
}

export function getBestGodownForProduct(
  product?: Product | null,
  preferredGodown?: Godown | string,
  companyId?: string,
  entries?: StockEntry[],
  excludeQuotationId?: string,
  excludeEntryId?: string,
  nowMs?: number
): Godown {
  const companyGodowns = getCompanyGodowns(companyId || localStorage.getItem("active_company_id") || "fb_evening");
  const searchGodowns = companyGodowns.length > 0 ? companyGodowns : ALL_GODOWNS;
  if (preferredGodown && searchGodowns.includes(preferredGodown as Godown)) {
    return preferredGodown as Godown;
  }
  if (product) {
    const batches = computeProductGodownBatches(
      product,
      entries,
      searchGodowns,
      [],
      companyId,
      excludeQuotationId,
      excludeEntryId,
      nowMs
    );
    if (batches.length > 0 && batches[0].availableQty > 0) {
      return batches[0].godown;
    }
    if (product.godownStocks) {
      let maxQty = -1;
      let maxGdn: Godown = "";
      searchGodowns.forEach(g => {
        const qty = product.godownStocks?.[g] || 0;
        if (qty > maxQty && qty > 0) {
          maxQty = qty;
          maxGdn = g;
        }
      });
      if (maxQty > 0) return maxGdn;
    }
  }
  return searchGodowns[0] || "";
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

// Cached Intl.NumberFormat instances (5-15x faster than repeated toLocaleString inside table renders)
const amountFormatters = new Map<number, Intl.NumberFormat>();
function getAmountFormatter(decimals: number): Intl.NumberFormat {
  let nf = amountFormatters.get(decimals);
  if (!nf) {
    nf = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    amountFormatters.set(decimals, nf);
  }
  return nf;
}
const FMT_2 = getAmountFormatter(2);

export function fmt(n: number) {
  const num = typeof n === "number" && !isNaN(n) ? n : 0;
  return `MVR ${FMT_2.format(num)}`;
}

/** Format any numeric amount with 1,000 comma separators and fixed decimals (default 2). */
export function fmtAmount(n: number | string | null | undefined, decimals = 2): string {
  const num = Number(n ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return getAmountFormatter(decimals).format(safe);
}

const GENERIC_DEFAULT_NOTES = new Set([
  "multi-product sale",
  "multi-product purchase",
  "sales quotation",
  "sales quotation (stock held)",
  "delivery note",
  "credit note return",
  "purchase order",
  "grn receive",
  "debit note return",
]);

/** Return a clean user/linked reference string for Print, PDF, and History (hides empty or generic placeholder notes). */
export function formatDocumentReference(note?: string | null): string {
  const text = String(note || "").trim();
  if (!text) return "";
  if (GENERIC_DEFAULT_NOTES.has(text.toLowerCase())) return "";
  return text;
}

export function getAvailableMasterUnits(products: Product[] = []): { shortName: string; fullName: string }[] {
  const unitsList: { shortName: string; fullName: string }[] = [];

  // Read master_units strictly from Unit Master (localStorage)
  try {
    const stored = localStorage.getItem("master_units");
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) {
        parsed.forEach((u: any) => {
          if (u && u.shortName) {
            const shortName = String(u.shortName).trim();
            const fullName = String(u.fullName || shortName).trim();
            if (shortName && !unitsList.some(existing => existing.shortName.toLowerCase() === shortName.toLowerCase())) {
              unitsList.push({ shortName, fullName });
            }
          }
        });
        if (unitsList.length > 0) {
          return unitsList;
        }
      }
    }
  } catch (e) {}

  // Fallback to initial Unit Master entries if master_units is not yet initialized in localStorage
  return [
    { shortName: "kg", fullName: "Kilogram" },
    { shortName: "g", fullName: "Gram" }
  ];
}

export function getAvailableMasterCategories(products: Product[] = []): string[] {
  const map = new Map<string, string>();
  const seededDefaultCatId = /^cat-(?:[1-9]|1[0-2])$/;

  const formatTitleCase = (str: string): string => {
    if (!str) return "";
    return str
      .trim()
      .split(/\s+/)
      .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" ");
  };

  try {
    const activeCompanyId = localStorage.getItem("active_company_id") || "city_sales";
    const scopedKey = `company_${activeCompanyId}_master_categories`;
    const stored = localStorage.getItem(scopedKey);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        parsed.forEach((c: any) => {
          if (c && typeof c === "object" && seededDefaultCatId.test(String(c.id || ""))) return;
          const raw = typeof c === "string" ? c : c?.name;
          if (raw && String(raw).trim()) {
            const str = String(raw).trim();
            const key = str.toLowerCase();
            if (!map.has(key)) {
              map.set(key, formatTitleCase(str));
            }
          }
        });
      }
    }
  } catch (e) {}

  products.forEach(p => {
    if (p && p.category && p.category.trim()) {
      const str = p.category.trim();
      const key = str.toLowerCase();
      if (!map.has(key)) {
        map.set(key, formatTitleCase(str));
      }
    }
  });

  return Array.from(map.values());
}

/**
 * Friendly name for a godown code (e.g. "1" -> "Cold Room"). The stored value stays the code; this is display only.
 * Looks in the Godown Hub details first, then the Godown Master list, then falls back to "Godown 1" / the code itself.
 */
export function getGodownDisplayName(companyId: string | undefined, value: string): string {
  const v = String(value ?? "").trim();
  if (!v) return v;
  const same = (x: any) => String(x ?? "").trim().toLowerCase() === v.toLowerCase();
  const read = (key: string): any => {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
  };
  try {
    const cId = companyId || localStorage.getItem("active_company_id") || "city_sales";
    // 1) Godown Hub details: { "<code>": { name, ... } }
    const meta = read(`company_${cId}_godowns_metadata`);
    if (meta && typeof meta === "object") {
      const key = Object.keys(meta).find((k) => same(k));
      const name = key && String(meta[key]?.name || "").trim();
      if (name) return name;
    }
    // 2) Godown Master list: [{ id, code, name }]
    for (const k of [`company_${cId}_master_godowns`, "master_godowns"]) {
      const list = read(k);
      if (Array.isArray(list)) {
        const hit = list.find((g: any) => g && (same(g.code) || same(g.id) || same(g.name)));
        const name = hit && String(hit.name || "").trim();
        if (name) return name;
      }
    }
  } catch {}
  return /^[0-9]+$/.test(v) ? `Godown ${v}` : v;
}

export function getAvailableMasterGodowns(companyId?: string): { id: string; name: string; code: string }[] {
  const cId = companyId || localStorage.getItem("active_company_id") || "city_sales";
  const list: { id: string; name: string; code: string }[] = [];
  const addedCodes = new Set<string>();
  const legacyCodes = new Set("ABCDEFGHIJKLMNOPQR".split(""));

  const addEntry = (rawCode: string, rawName?: string) => {
    const code = String(rawCode || "").replace(/^Godown\s+/i, "").trim().toUpperCase();
    if (!code || legacyCodes.has(code) || addedCodes.has(code)) return;
    addedCodes.add(code);
    const displayName =
      String(rawName || "").trim() ||
      getGodownDisplayName(cId === "all" ? undefined : cId, code);
    list.push({
      id: code,
      name: displayName,
      code,
    });
  };

  const targetCompanies =
    cId === "all" ? ["city_sales", "fb_evening", "fb_fihara", "annlee"] : [cId];

  try {
    targetCompanies.forEach((compId) => {
      const keys = [`company_${compId}_master_godowns`, ...(compId === "fb_evening" ? ["master_godowns"] : [])];
      keys.forEach((k) => {
        const stored = localStorage.getItem(k);
        if (!stored) return;
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            parsed.forEach((g: any) => {
              if (!g) return;
              const code = String(g.code || g.id || g.name || "").trim();
              if (code) addEntry(code, g.name);
            });
          }
        } catch {}
      });

      getCompanyGodowns(compId).forEach((code) => {
        addEntry(code, getGodownDisplayName(compId, code));
      });
    });
  } catch (e) {}

  if (list.length === 0) {
    getCompanyGodowns(cId).forEach((code) => addEntry(code));
  }

  return list;
}

export function getBaseProductName(name: string): string {
  if (!name) return "";
  let base = name.trim();
  // Strip trailing bracketed packing variant (e.g. "(5KG BAG)", "(KG)", "(10 KG BAG)")
  base = base.replace(/\s*\([^)]*\)\s*$/, "").trim();
  // Strip trailing "- <packing>" pattern (e.g. "- 5KG BAG", "- KG")
  base = base.replace(/\s*-\s*(kg|[0-9]+\s*kg|[0-9]+.*bag|[0-9]+.*sack|[0-9]+.*box|standard)\s*$/i, "").trim();
  return base || name;
}

export function getProductAllPackingTypes(prod: Product | null | undefined): string[] {
  if (!prod) return [];
  const list: string[] = [];
  const add = (val: string | undefined | null) => {
    if (!val) return;
    const trimmed = val.trim();
    if (!trimmed) return;
    if (!list.some(item => item.toLowerCase() === trimmed.toLowerCase())) {
      list.push(trimmed);
    }
  };

  if (prod.packing1) add(prod.packing1);
  if (prod.packing2) add(prod.packing2);
  if (prod.packing3) add(prod.packing3);

  if (prod.packingTypes && Array.isArray(prod.packingTypes)) {
    prod.packingTypes.forEach(pt => add(pt));
  }

  if (prod.packingType && typeof prod.packingType === "string") {
    prod.packingType.split(",").forEach(pt => add(pt));
  }

  return list;
}

export function getProductRecordedSellPrice(prod: Product | null | undefined, packingType?: string): number {
  if (!prod) return 0;
  let rate = 0;

  if (packingType) {
    const pt = packingType.trim();
    if (prod.packingPrices && prod.packingPrices[pt] !== undefined && prod.packingPrices[pt] !== null) {
      rate = Number(prod.packingPrices[pt]);
    } else if (pt.toLowerCase() === (prod.packing1 || "").trim().toLowerCase() && prod.price1) {
      rate = Number(prod.price1);
    } else if (pt.toLowerCase() === (prod.packing2 || "").trim().toLowerCase() && prod.price2) {
      rate = Number(prod.price2);
    } else if (pt.toLowerCase() === (prod.packing3 || "").trim().toLowerCase() && prod.price3) {
      rate = Number(prod.price3);
    }
  }

  if (!rate || isNaN(rate) || rate <= 0) {
    if (prod.sellPrice && !isNaN(Number(prod.sellPrice)) && Number(prod.sellPrice) > 0) {
      rate = Number(prod.sellPrice);
    } else if (prod.price1 && !isNaN(Number(prod.price1)) && Number(prod.price1) > 0) {
      rate = Number(prod.price1);
    } else if (prod.price2 && !isNaN(Number(prod.price2)) && Number(prod.price2) > 0) {
      rate = Number(prod.price2);
    } else if (prod.price3 && !isNaN(Number(prod.price3)) && Number(prod.price3) > 0) {
      rate = Number(prod.price3);
    } else if (prod.buyPrice && !isNaN(Number(prod.buyPrice)) && Number(prod.buyPrice) > 0) {
      rate = Number(prod.buyPrice);
    }
  }

  return isNaN(rate) ? 0 : rate;
}

export function expandProductsToPackingSuggestions(productsList: Product[], isPurchase = false): ProductSuggestionItem[] {
  const result: ProductSuggestionItem[] = [];
  const seenKeys = new Set<string>();

  (productsList || []).forEach(prod => {
    if (!prod || !prod.name) return;
    const baseName = getBaseProductName(prod.name);
    const pts = getProductAllPackingTypes(prod);

    if (pts.length > 0) {
      pts.forEach((pt, index) => {
        const ptTrim = (pt || "").trim();
        if (!ptTrim) return;
        const ptLower = ptTrim.toLowerCase();

        const key = `${baseName.toLowerCase()}___${ptLower}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);

        let ptRate: number | undefined;
        if (isPurchase) {
          ptRate = getProductRecordedBuyPrice(prod, ptTrim);
        } else {
          if (prod.packingPrices && prod.packingPrices[ptTrim] !== undefined) {
            ptRate = Number(prod.packingPrices[ptTrim]);
          } else if (prod.packingPrices && prod.packingPrices[pt] !== undefined) {
            ptRate = Number(prod.packingPrices[pt]);
          } else if (index === 0 && prod.price1 !== undefined && prod.price1 !== null && prod.price1 !== "") {
            ptRate = Number(prod.price1);
          } else if (index === 1 && prod.price2 !== undefined && prod.price2 !== null && prod.price2 !== "") {
            ptRate = Number(prod.price2);
          } else if (index === 2 && prod.price3 !== undefined && prod.price3 !== null && prod.price3 !== "") {
            ptRate = Number(prod.price3);
          } else if (ptTrim.toLowerCase() === (prod.packing1 || "").trim().toLowerCase() && prod.price1 !== undefined && prod.price1 !== null && prod.price1 !== "") {
            ptRate = Number(prod.price1);
          } else if (ptTrim.toLowerCase() === (prod.packing2 || "").trim().toLowerCase() && prod.price2 !== undefined && prod.price2 !== null && prod.price2 !== "") {
            ptRate = Number(prod.price2);
          } else if (ptTrim.toLowerCase() === (prod.packing3 || "").trim().toLowerCase() && prod.price3 !== undefined && prod.price3 !== null && prod.price3 !== "") {
            ptRate = Number(prod.price3);
          }
          if (ptRate === undefined || isNaN(ptRate) || ptRate <= 0) {
            ptRate = getProductRecordedSellPrice(prod, ptTrim);
          }
        }

        let displayName = baseName;
        if (ptLower === "standard" || ptLower === "default") {
          displayName = baseName;
        } else if (ptLower === "kg") {
          displayName = `${baseName} (KG)`;
        } else {
          displayName = `${baseName} (${ptTrim})`;
        }

        result.push({
          id: `${prod.id}__pt_${ptTrim}_${index}`,
          product: prod,
          displayName,
          packingType: ptTrim,
          rate: ptRate || 0
        });
      });
    } else {
      const key = `${baseName.toLowerCase()}___standard`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);

      const defaultRate = isPurchase ? getProductRecordedBuyPrice(prod, prod.packingType) : getProductRecordedSellPrice(prod);
      const displayName = prod.unit ? `${baseName} (${prod.unit})` : baseName;
      result.push({
        id: prod.id,
        product: prod,
        displayName,
        packingType: prod.packingType || "",
        rate: defaultRate || 0
      });
    }
  });

  return result;
}

export function getAvailablePackingTypesForUnit(selectedUnit: string, activeProduct: Product | null, products: Product[] = []): string[] {
  const list: string[] = [];

  // 1. ALWAYS include all packing types configured on the active product (packing1, packing2, packing3, etc.) first!
  if (activeProduct) {
    const prodPackings = getProductAllPackingTypes(activeProduct);
    prodPackings.forEach(pt => {
      if (!list.includes(pt)) list.push(pt);
    });
  }

  // 2. Read registered packing types from Master Packing Type Creation ("master_packings")
  const unitLower = (selectedUnit || "").trim().toLowerCase();
  try {
    const savedMasterPackings = localStorage.getItem("master_packings");
    if (savedMasterPackings) {
      const parsed = JSON.parse(savedMasterPackings);
      if (Array.isArray(parsed)) {
        parsed.forEach((item: any) => {
          if (item && item.name) {
            const nameStr = String(item.name).trim();
            const capUnit = String(item.capacityUnit || "kg").trim().toLowerCase();

            const isMatch =
              !unitLower ||
              capUnit === unitLower ||
              (unitLower.startsWith("kg") && capUnit.startsWith("kg")) ||
              (unitLower === "g" && capUnit === "g");

            if (isMatch && nameStr && !list.includes(nameStr)) {
              list.push(nameStr);
            }
          }
        });
      }
    }
  } catch (e) {}

  // 3. Fallback: Include packing types from all products
  products.forEach(p => {
    const pPackings = getProductAllPackingTypes(p);
    pPackings.forEach(pt => {
      if (!list.includes(pt)) list.push(pt);
    });
  });

  return list;
}


export function formatDDMMYYYY(dateInput?: string | Date | null): string {
  if (!dateInput) return "";
  if (typeof dateInput === "string") {
    const trimmed = dateInput.trim();
    const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:T00:00:00(?:\.000)?Z?)?$/);
    if (isoMatch) {
      const [_, yyyy, mm, dd] = isoMatch;
      return `${dd.padStart(2, "0")}/${mm.padStart(2, "0")}/${yyyy}`;
    }
    const ddmmyyyyMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
    if (ddmmyyyyMatch) {
      const [_, dd, mm, yy] = ddmmyyyyMatch;
      const fullYear = yy.length === 2 ? (parseInt(yy, 10) > 50 ? `19${yy}` : `20${yy}`) : yy;
      return `${dd.padStart(2, "0")}/${mm.padStart(2, "0")}/${fullYear}`;
    }
    const raw8Match = trimmed.match(/^(\d{2})(\d{2})(\d{4})$/);
    if (raw8Match) {
      const [_, dd, mm, yyyy] = raw8Match;
      return `${dd}/${mm}/${yyyy}`;
    }
    const raw6Match = trimmed.match(/^(\d{2})(\d{2})(\d{2})$/);
    if (raw6Match) {
      const [_, dd, mm, yy] = raw6Match;
      const fullYear = parseInt(yy, 10) > 50 ? `19${yy}` : `20${yy}`;
      return `${dd}/${mm}/${fullYear}`;
    }
  }
  try {
    const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
    if (d && !isNaN(d.getTime())) {
      const day = String(d.getDate()).padStart(2, "0");
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const year = d.getFullYear();
      return `${day}/${month}/${year}`;
    }
  } catch {
    // fallback
  }
  return String(dateInput || "");
}

export function formatDateTimeDDMMYYYY(dateInput?: string | Date | null): string {
  if (!dateInput) return "";
  try {
    const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
    if (d && !isNaN(d.getTime())) {
      const day = String(d.getDate()).padStart(2, "0");
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const year = d.getFullYear();
      const hours = String(d.getHours()).padStart(2, "0");
      const mins = String(d.getMinutes()).padStart(2, "0");
      return `${day}/${month}/${year} ${hours}:${mins}`;
    }
  } catch {
    // fallback
  }
  return formatDDMMYYYY(dateInput);
}

export function addDaysToDate(dateStr: string, days: number): string {
  if (!dateStr || isNaN(days)) return dateStr;
  const parts = dateStr.split("-").map(p => parseInt(p, 10));
  if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    d.setDate(d.getDate() + days);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }
  return dateStr;
}

export function parseCustomDateString(text?: string | null, fallbackIso: string = ""): string {
  if (!text) return fallbackIso;
  const trimmed = text.trim();
  if (!trimmed) return fallbackIso;

  const isValidYMD = (yStr: string, mStr: string, dStr: string): string | null => {
    const y = parseInt(yStr, 10);
    const m = parseInt(mStr, 10);
    const d = parseInt(dStr, 10);
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
    if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    const probe = new Date(y, m - 1, d);
    if (probe.getFullYear() !== y || probe.getMonth() !== m - 1 || probe.getDate() !== d) return null;
    return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  };

  const baseDate = fallbackIso && /^\d{4}-\d{2}-\d{2}$/.test(fallbackIso) ? new Date(`${fallbackIso}T00:00:00`) : new Date();
  const defaultYear = String((!isNaN(baseDate.getTime()) ? baseDate.getFullYear() : new Date().getFullYear()) || new Date().getFullYear());
  const defaultMonth = (!isNaN(baseDate.getTime()) ? String(baseDate.getMonth() + 1).padStart(2, "0") : String(new Date().getMonth() + 1).padStart(2, "0"));

  // 1. ISO format: YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const valid = isValidYMD(isoMatch[1], isoMatch[2], isoMatch[3]);
    if (valid) return valid;
  }

  // 2. Full DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const ddmmyyyyMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (ddmmyyyyMatch) {
    const valid = isValidYMD(ddmmyyyyMatch[3], ddmmyyyyMatch[2], ddmmyyyyMatch[1]);
    if (valid) return valid;
  }

  // 3. DD/MM/YY or DD-MM-YY or DD.MM.YY (2-digit year)
  const ddmmyyMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/);
  if (ddmmyyMatch) {
    const [_, dd, mm, yy] = ddmmyyMatch;
    const fullYear = parseInt(yy, 10) > 50 ? `19${yy}` : `20${yy}`;
    const valid = isValidYMD(fullYear, mm, dd);
    if (valid) return valid;
  }

  // 4. DD/MM or DD-MM or DD.MM (without year -> takes defaultYear)
  const ddmmMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})$/);
  if (ddmmMatch) {
    const valid = isValidYMD(defaultYear, ddmmMatch[2], ddmmMatch[1]);
    if (valid) return valid;
  }

  // 5. Raw digits without delimiters:
  const digitsOnly = trimmed.replace(/\D/g, "");
  
  // 5a. 8 digits: DDMMYYYY
  if (digitsOnly.length === 8) {
    const valid = isValidYMD(digitsOnly.slice(4, 8), digitsOnly.slice(2, 4), digitsOnly.slice(0, 2));
    if (valid) return valid;
  }

  // 5b. 6 digits: DDMMYY
  if (digitsOnly.length === 6) {
    const dd = digitsOnly.slice(0, 2);
    const mm = digitsOnly.slice(2, 4);
    const yy = digitsOnly.slice(4, 6);
    const fullYear = parseInt(yy, 10) > 50 ? `19${yy}` : `20${yy}`;
    const valid = isValidYMD(fullYear, mm, dd);
    if (valid) return valid;
  }

  // 5c. 4 digits: DDMM (takes defaultYear)
  if (digitsOnly.length === 4) {
    const valid = isValidYMD(defaultYear, digitsOnly.slice(2, 4), digitsOnly.slice(0, 2));
    if (valid) return valid;
  }

  // 5d. 1 or 2 digits: DD (takes defaultMonth and defaultYear)
  if (digitsOnly.length === 1 || digitsOnly.length === 2) {
    const valid = isValidYMD(defaultYear, defaultMonth, digitsOnly);
    if (valid) return valid;
  }

  // Fallback: try parsing with native Date
  try {
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      return `${yyyy}-${mm}-${dd}`;
    }
  } catch {}

  return fallbackIso;
}

export const DEFAULT_INITIAL_STOCK_ENTRIES: StockEntry[] = [];

// 5-stage low-fade to vibrant KPI card palettes matching each active company's production branding
export const getCompanyKpiPalette = (company?: CompanyBranch, companyId?: string) => {
  const id = companyId || company?.id || "";
  let color = company?.colorName?.toLowerCase() || "";

  if (id === "city_sales") {
    color = "gold";
  } else if (id === "fb_evening") {
    color = "orange";
  } else if (id === "fb_fihara") {
    color = "green";
  } else if (id === "annlee") {
    color = "blue";
  } else if (id === "all") {
    color = "purple";
  }

  if (color === "yellow" || color === "amber") color = "gold";
  if (color === "emerald") color = "green";
  if (color === "violet" || color === "indigo") color = "purple";

  switch (color) {
    case "gold":
      return {
        box1: {
          bg: "bg-[#fefce8] dark:bg-amber-950/35",
          border: "border-amber-200 dark:border-amber-900/70 hover:border-amber-400",
          text: "text-amber-950 dark:text-amber-100",
          label: "text-amber-800 dark:text-amber-300",
          sub: "text-amber-700/90 dark:text-amber-300/80",
          badge: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/25",
          icon: "text-amber-700 dark:text-amber-400",
          borderLeft: "border-l-amber-400"
        },
        box2: {
          bg: "bg-[#fef08a] dark:bg-amber-900/50",
          border: "border-amber-300 dark:border-amber-800 hover:border-amber-500",
          text: "text-amber-950 dark:text-amber-50",
          label: "text-amber-900 dark:text-amber-200",
          sub: "text-amber-900/80 dark:text-amber-200/80",
          badge: "bg-amber-600/20 text-amber-900 dark:text-amber-200 border-amber-600/30",
          icon: "text-amber-800 dark:text-amber-300",
          borderLeft: "border-l-amber-500"
        },
        box3: {
          bg: "bg-[#facc15] dark:bg-amber-700/80",
          border: "border-amber-500 dark:border-amber-600 hover:border-amber-600",
          text: "text-amber-950 dark:text-white",
          label: "text-amber-950 dark:text-amber-100",
          sub: "text-amber-950/80 dark:text-amber-100/85",
          badge: "bg-amber-700/25 text-amber-950 dark:text-amber-100 border-amber-700/40",
          icon: "text-amber-950 dark:text-amber-100",
          borderLeft: "border-l-amber-600"
        },
        box4: {
          bg: "bg-[#d97706] dark:bg-amber-700",
          border: "border-amber-700 dark:border-amber-500 hover:border-amber-800",
          text: "text-white",
          label: "text-amber-100",
          sub: "text-amber-100/90",
          badge: "bg-black/20 text-white border-white/20",
          icon: "text-white",
          borderLeft: "border-l-amber-300"
        },
        box5: {
          bg: "bg-[#78350f] dark:bg-amber-950",
          border: "border-amber-950 dark:border-amber-700 hover:border-amber-900",
          text: "text-white",
          label: "text-amber-200",
          sub: "text-amber-200/90",
          badge: "bg-white/20 text-white border-white/30",
          icon: "text-white",
          borderLeft: "border-l-amber-400"
        }
      };

    case "orange":
      return {
        box1: {
          bg: "bg-[#fff7ed] dark:bg-orange-950/35",
          border: "border-orange-200 dark:border-orange-900/70 hover:border-orange-400",
          text: "text-orange-950 dark:text-orange-100",
          label: "text-orange-800 dark:text-orange-300",
          sub: "text-orange-700/90 dark:text-orange-300/80",
          badge: "bg-orange-500/15 text-orange-800 dark:text-orange-300 border-orange-500/25",
          icon: "text-orange-700 dark:text-orange-400",
          borderLeft: "border-l-orange-400"
        },
        box2: {
          bg: "bg-[#fed7aa] dark:bg-orange-900/50",
          border: "border-orange-300 dark:border-orange-800 hover:border-orange-500",
          text: "text-orange-950 dark:text-orange-50",
          label: "text-orange-900 dark:text-orange-200",
          sub: "text-orange-900/80 dark:text-orange-200/80",
          badge: "bg-orange-600/20 text-orange-900 dark:text-orange-200 border-orange-600/30",
          icon: "text-orange-800 dark:text-orange-300",
          borderLeft: "border-l-orange-500"
        },
        box3: {
          bg: "bg-[#fb923c] dark:bg-orange-700/80",
          border: "border-orange-500 dark:border-orange-600 hover:border-orange-600",
          text: "text-orange-950 dark:text-white",
          label: "text-orange-950 dark:text-orange-100",
          sub: "text-orange-950/80 dark:text-orange-100/85",
          badge: "bg-orange-700/25 text-orange-950 dark:text-orange-100 border-orange-700/40",
          icon: "text-orange-950 dark:text-orange-100",
          borderLeft: "border-l-orange-600"
        },
        box4: {
          bg: "bg-[#ea580c] dark:bg-orange-700",
          border: "border-orange-700 dark:border-orange-500 hover:border-orange-800",
          text: "text-white",
          label: "text-orange-100",
          sub: "text-orange-100/90",
          badge: "bg-black/20 text-white border-white/20",
          icon: "text-white",
          borderLeft: "border-l-orange-300"
        },
        box5: {
          bg: "bg-[#7c2d12] dark:bg-orange-950",
          border: "border-orange-950 dark:border-orange-700 hover:border-orange-900",
          text: "text-white",
          label: "text-orange-200",
          sub: "text-orange-200/90",
          badge: "bg-white/20 text-white border-white/30",
          icon: "text-white",
          borderLeft: "border-l-orange-400"
        }
      };

    case "blue":
      return {
        box1: {
          bg: "bg-[#eff6ff] dark:bg-blue-950/35",
          border: "border-blue-200 dark:border-blue-900/70 hover:border-blue-400",
          text: "text-blue-950 dark:text-blue-100",
          label: "text-blue-800 dark:text-blue-300",
          sub: "text-blue-700/90 dark:text-blue-300/80",
          badge: "bg-blue-500/15 text-blue-800 dark:text-blue-300 border-blue-500/25",
          icon: "text-blue-700 dark:text-blue-400",
          borderLeft: "border-l-blue-400"
        },
        box2: {
          bg: "bg-[#bfdbfe] dark:bg-blue-900/50",
          border: "border-blue-300 dark:border-blue-800 hover:border-blue-500",
          text: "text-blue-950 dark:text-blue-50",
          label: "text-blue-900 dark:text-blue-200",
          sub: "text-blue-900/80 dark:text-blue-200/80",
          badge: "bg-blue-600/20 text-blue-900 dark:text-blue-200 border-blue-600/30",
          icon: "text-blue-800 dark:text-blue-300",
          borderLeft: "border-l-blue-500"
        },
        box3: {
          bg: "bg-[#60a5fa] dark:bg-blue-700/80",
          border: "border-blue-500 dark:border-blue-600 hover:border-blue-600",
          text: "text-blue-950 dark:text-white",
          label: "text-blue-950 dark:text-blue-100",
          sub: "text-blue-950/80 dark:text-blue-100/85",
          badge: "bg-blue-700/25 text-blue-950 dark:text-blue-100 border-blue-700/40",
          icon: "text-blue-950 dark:text-blue-100",
          borderLeft: "border-l-blue-600"
        },
        box4: {
          bg: "bg-[#2563eb] dark:bg-blue-700",
          border: "border-blue-700 dark:border-blue-500 hover:border-blue-800",
          text: "text-white",
          label: "text-blue-100",
          sub: "text-blue-100/90",
          badge: "bg-black/20 text-white border-white/20",
          icon: "text-white",
          borderLeft: "border-l-blue-300"
        },
        box5: {
          bg: "bg-[#172554] dark:bg-blue-950",
          border: "border-blue-950 dark:border-blue-700 hover:border-blue-900",
          text: "text-white",
          label: "text-blue-200",
          sub: "text-blue-200/90",
          badge: "bg-white/20 text-white border-white/30",
          icon: "text-white",
          borderLeft: "border-l-blue-400"
        }
      };

    case "purple":
      return {
        box1: {
          bg: "bg-[#faf5ff] dark:bg-purple-950/35",
          border: "border-purple-200 dark:border-purple-900/70 hover:border-purple-400",
          text: "text-purple-950 dark:text-purple-100",
          label: "text-purple-800 dark:text-purple-300",
          sub: "text-purple-700/90 dark:text-purple-300/80",
          badge: "bg-purple-500/15 text-purple-800 dark:text-purple-300 border-purple-500/25",
          icon: "text-purple-700 dark:text-purple-400",
          borderLeft: "border-l-purple-400"
        },
        box2: {
          bg: "bg-[#e9d5ff] dark:bg-purple-900/50",
          border: "border-purple-300 dark:border-purple-800 hover:border-purple-500",
          text: "text-purple-950 dark:text-purple-50",
          label: "text-purple-900 dark:text-purple-200",
          sub: "text-purple-900/80 dark:text-purple-200/80",
          badge: "bg-purple-600/20 text-purple-900 dark:text-purple-200 border-purple-600/30",
          icon: "text-purple-800 dark:text-purple-300",
          borderLeft: "border-l-purple-500"
        },
        box3: {
          bg: "bg-[#c084fc] dark:bg-purple-700/80",
          border: "border-purple-500 dark:border-purple-600 hover:border-purple-600",
          text: "text-purple-950 dark:text-white",
          label: "text-purple-950 dark:text-purple-100",
          sub: "text-purple-950/80 dark:text-purple-100/85",
          badge: "bg-purple-700/25 text-purple-950 dark:text-purple-100 border-purple-700/40",
          icon: "text-purple-950 dark:text-purple-100",
          borderLeft: "border-l-purple-600"
        },
        box4: {
          bg: "bg-[#9333ea] dark:bg-purple-700",
          border: "border-purple-700 dark:border-purple-500 hover:border-purple-800",
          text: "text-white",
          label: "text-purple-100",
          sub: "text-purple-100/90",
          badge: "bg-black/20 text-white border-white/20",
          icon: "text-white",
          borderLeft: "border-l-purple-300"
        },
        box5: {
          bg: "bg-[#3b0764] dark:bg-purple-950",
          border: "border-purple-950 dark:border-purple-700 hover:border-purple-900",
          text: "text-white",
          label: "text-purple-200",
          sub: "text-purple-200/90",
          badge: "bg-white/20 text-white border-white/30",
          icon: "text-white",
          borderLeft: "border-l-purple-400"
        }
      };

    default: // green (fb_fihara)
      return {
        box1: {
          bg: "bg-[#ecfdf5] dark:bg-emerald-950/35",
          border: "border-emerald-200 dark:border-emerald-900/70 hover:border-emerald-400",
          text: "text-emerald-950 dark:text-emerald-100",
          label: "text-emerald-800 dark:text-emerald-300",
          sub: "text-emerald-700/90 dark:text-emerald-300/80",
          badge: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/25",
          icon: "text-emerald-700 dark:text-emerald-400",
          borderLeft: "border-l-emerald-400"
        },
        box2: {
          bg: "bg-[#a7f3d0] dark:bg-emerald-900/50",
          border: "border-emerald-300 dark:border-emerald-800 hover:border-emerald-500",
          text: "text-emerald-950 dark:text-emerald-50",
          label: "text-emerald-900 dark:text-emerald-200",
          sub: "text-emerald-900/80 dark:text-emerald-200/80",
          badge: "bg-emerald-600/20 text-emerald-900 dark:text-emerald-200 border-emerald-600/30",
          icon: "text-emerald-800 dark:text-emerald-300",
          borderLeft: "border-l-emerald-500"
        },
        box3: {
          bg: "bg-[#34d399] dark:bg-emerald-700/80",
          border: "border-emerald-500 dark:border-emerald-600 hover:border-emerald-600",
          text: "text-emerald-950 dark:text-white",
          label: "text-emerald-950 dark:text-emerald-100",
          sub: "text-emerald-950/80 dark:text-emerald-100/85",
          badge: "bg-emerald-700/25 text-emerald-950 dark:text-emerald-100 border-emerald-700/40",
          icon: "text-emerald-950 dark:text-emerald-100",
          borderLeft: "border-l-emerald-600"
        },
        box4: {
          bg: "bg-[#059669] dark:bg-emerald-700",
          border: "border-emerald-700 dark:border-emerald-500 hover:border-emerald-800",
          text: "text-white",
          label: "text-emerald-100",
          sub: "text-emerald-100/90",
          badge: "bg-black/20 text-white border-white/20",
          icon: "text-white",
          borderLeft: "border-l-emerald-300"
        },
        box5: {
          bg: "bg-[#064e3b] dark:bg-emerald-950",
          border: "border-emerald-950 dark:border-emerald-700 hover:border-emerald-900",
          text: "text-white",
          label: "text-emerald-200",
          sub: "text-emerald-200/90",
          badge: "bg-white/20 text-white border-white/30",
          icon: "text-white",
          borderLeft: "border-l-emerald-400"
        }
      };
  }
};

// ─── Dashboard Page ──────────────────────────────────────────────────────────

// ─── Default Staff Registry for Payroll ─────────────────────────────────────
// Legacy demo employees removed; real employees are loaded from PostgreSQL (/api/users).
export const DEFAULT_EMPLOYEES: UserItem[] = [];

export const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", shortcut: "Alt+D", icon: LayoutDashboard },
  { id: "sales", label: "Sales", shortcut: "F8", icon: TrendingUp },
  { id: "closing-stock-entry", label: "Physical Stock", shortcut: "Alt+Shift+I", icon: Boxes },
  { id: "purchase", label: "Purchase", shortcut: "F9", icon: TrendingDown },
  { id: "inventory", label: "Inventory", shortcut: "Alt+I", icon: BoxIcon },
  { id: "logistics", label: "Logistics", shortcut: "Alt+Shift+L", icon: Truck },
  { id: "godowns", label: "Godowns", shortcut: "Ctrl+Alt+F7", icon: Warehouse },
  { id: "costing", label: "Costing & Margins", shortcut: "Alt+C", icon: Calculator },
  { id: "currency-convert", label: "Currency Converter", shortcut: "Alt+X", icon: Coins },
  { id: "expiry", label: "Expiry Tracker", shortcut: "Alt+E", icon: Clock },
  { id: "offers", label: "Offers & Discounts", shortcut: "Alt+H", icon: Tag },
  { id: "vouchers", label: "Accounts Vouchers", shortcut: "F4-F7", icon: Receipt },
  { id: "brs", label: "BRS (Bank Recon)", shortcut: "Alt+Shift+B", icon: Scale },
  { id: "credit-recovery", label: "Credit Recovery", shortcut: "Alt+R", icon: ShieldAlert },
  { id: "perishables", label: "Perishable Spoilage", shortcut: "Alt+M", icon: AlertTriangle },
  { id: "reports", label: "Financial Reports", shortcut: "Alt+F", icon: BarChart2 },
  { id: "ai", label: "AI Assistant", shortcut: "Alt+Z", icon: Bot }
];
