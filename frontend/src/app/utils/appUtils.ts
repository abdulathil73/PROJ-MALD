import {
  TrendingUp, TrendingDown, Warehouse, Sparkles, Search, Check, LayoutDashboard, BoxIcon, BarChart2, Bot, X, Coins, Calculator, Tag, Clock, ShieldAlert, Receipt, Boxes, Truck
} from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import type { Godown, Category, CompanyBranch, Product, InvoiceItem, StockEntry, GodownBatchOption, ProductSuggestionItem } from "../types";
import type { UserItem } from "../pages/MasterConsoleView";
import { getPackingMultiplier, getProductRecordedBuyPrice } from "../packingUtils";

export const setupPdfWorker = (lib: any = pdfjsLib) => {
  if (!lib || !lib.GlobalWorkerOptions) return;
  const ver = lib.version || "6.2.108";
  if (ver.startsWith("6.") || ver.startsWith("5.") || ver.startsWith("4.")) {
    lib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${ver}/build/pdf.worker.min.mjs`;
  } else {
    lib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${ver}/pdf.worker.min.js`;
  }
};

if (typeof window !== "undefined" && pdfjsLib) {
  setupPdfWorker(pdfjsLib);
}

export const PRECONFIGURED_COMPANIES: CompanyBranch[] = [
  {
    id: "city_sales",
    name: "City Sales Pvt Ltd",
    code: "CITY",
    godownCount: 5,
    godowns: ["CGD", "CGP", "CGU", "CSD", "CSU"],
    address: "Chaandhanee Magu, Male', Maldives",
    phone: "+960 334 4004",
    gstNo: "GST1004CITY",
    colorName: "gold",
    rgb: [217, 119, 6], // Gold / Amber
    themeHex: "#d97706",
    badgeBg: "bg-amber-500/15",
    badgeText: "text-amber-700 dark:text-amber-300",
    borderClass: "border-amber-500/40"
  },
  {
    id: "fb_evening",
    name: "F&B Evening Store Pvt Ltd",
    code: "FBES",
    godownCount: 4,
    godowns: ["1", "2", "3", "4"],
    address: "Bodu Thakurufaanu Magu, Male', Maldives",
    phone: "+960 331 4001",
    gstNo: "GST1001FBES",
    colorName: "orange",
    rgb: [234, 88, 12], // Orange
    themeHex: "#ea580c",
    badgeBg: "bg-orange-500/15",
    badgeText: "text-orange-700 dark:text-orange-300",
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
    rgb: [16, 185, 129], // Green / Emerald
    themeHex: "#10b981",
    badgeBg: "bg-emerald-500/15",
    badgeText: "text-emerald-700 dark:text-emerald-300",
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
    rgb: [37, 99, 235], // Blue
    themeHex: "#2563eb",
    badgeBg: "bg-blue-500/15",
    badgeText: "text-blue-700 dark:text-blue-300",
    borderClass: "border-blue-500/40"
  }
];

export const ALL_COMPANIES_OBJECT: CompanyBranch = {
  id: "all",
  name: "ALL COMPANIES (Combined Enterprise Suite)",
  code: "ALL",
  godownCount: 16,
  godowns: ["CGD", "CGP", "CGU", "CSD", "CSU", "1", "2", "3", "4"],
  address: "All 4 Branch Outlets & Godown Hubs",
  phone: "+960 300 0000",
  gstNo: "GST-ENTERPRISE-ALL",
  colorName: "purple",
  rgb: [147, 51, 234], // Purple
  themeHex: "#9333ea",
  badgeBg: "bg-purple-500/15",
  badgeText: "text-purple-700 dark:text-purple-300",
  borderClass: "border-purple-500/40"
};

export const COMPANY_OPTIONS: CompanyBranch[] = [
  ALL_COMPANIES_OBJECT,
  ...PRECONFIGURED_COMPANIES
];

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
  if (sub === "stock_transfer" || sub === "transfer" || sub === "physical_stock" || sub === "physical_adjustment") return false;
  if (e.invoiceNo && (
    e.invoiceNo.toUpperCase().startsWith("QTN") || 
    e.invoiceNo.toUpperCase().startsWith("PO") || 
    e.invoiceNo.toUpperCase().startsWith("GRN") || 
    e.invoiceNo.toUpperCase().startsWith("DN") || 
    e.invoiceNo.toUpperCase().startsWith("DLN") ||
    e.invoiceNo.toUpperCase().startsWith("LOG")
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
  activeCompanyId?: string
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

    // Deduct recorded sales (out entries) for this product in this godown
    companyEntries.forEach(e => {
      if (e.type === "out" && e.items && e.items.length > 0) {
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
      daysRemaining: getDaysRemainingFromExpiry(exactExp)
    });
  }

  // Deduct current session cart items for each specific batch
  batches.forEach(b => {
    const inCart = (cartItems || [])
      .filter(item => 
        item.productId === product.id && 
        item.godown === b.godown && 
        (item.expiryDate ? (item.expiryDate === b.rawExpiryDate || item.expiryDate === b.expiryDate) : true)
      )
      .reduce((sum, item) => sum + (Number(item.quantity) || 0) * getPackingMultiplier(item.packingType, product.unit), 0);
    b.availableQty = Math.max(0, b.totalBatchQty - inCart);
  });

  // FIRST EXPIRING PRODUCT MUST LIST FIRST: Ascending order of expiry date
  batches.sort((a, b) => {
    const tA = parseExpiryDateToTimestamp(a.rawExpiryDate || a.expiryDate);
    const tB = parseExpiryDateToTimestamp(b.rawExpiryDate || b.expiryDate);
    if (tA !== tB) return tA - tB;
    return a.godown.localeCompare(b.godown);
  });

  return batches;
}

export const CATEGORIES: Category[] = ["Spices", "Dry Fruits", "Fruits", "Vegetables", "Other"];

export const ALL_GODOWNS: Godown[] = [];

export const CATEGORY_COLORS: Record<Category, string> = {
  "Spices": "#c8860a",
  "Dry Fruits": "#2d4a1e",
  "Fruits": "#8b3a1a",
  "Vegetables": "#4a7c3f",
  "Other": "#7a6e5f",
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

export function getBestGodownForProduct(product?: Product | null, preferredGodown?: Godown | string, companyId?: string, entries?: StockEntry[]): Godown {
  const companyGodowns = getCompanyGodowns(companyId || localStorage.getItem("active_company_id") || "fb_evening");
  const searchGodowns = companyGodowns.length > 0 ? companyGodowns : ALL_GODOWNS;
  if (preferredGodown && searchGodowns.includes(preferredGodown as Godown)) {
    return preferredGodown as Godown;
  }
  if (product) {
    const batches = computeProductGodownBatches(product, entries, searchGodowns, [], companyId);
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

export function fmt(n: number) {
  const num = typeof n === "number" && !isNaN(n) ? n : 0;
  return `MVR ${num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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

export function getAvailableMasterGodowns(): { id: string; name: string; code: string }[] {
  const list: { id: string; name: string; code: string }[] = [];
  const addedIds = new Set<string>();

  try {
    const stored = localStorage.getItem("master_godowns");
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) {
        parsed.forEach((g: any) => {
          if (g && (g.name || g.code || g.id)) {
            const id = String(g.id || g.code || g.name).trim();
            if (!addedIds.has(id.toLowerCase())) {
              addedIds.add(id.toLowerCase());
              list.push({
                id: id,
                name: String(g.name || `Godown ${g.code || g.id}`).trim(),
                code: String(g.code || g.id || "GW").trim()
              });
            }
          }
        });
      }
    }
  } catch (e) {}

  if (list.length === 0) {
    [
      { id: "1", name: "CGP GODOWN", code: "GW-1" }
    ].forEach(g => list.push(g));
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
    const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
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

  const baseDate = fallbackIso && /^\d{4}-\d{2}-\d{2}$/.test(fallbackIso) ? new Date(fallbackIso) : new Date();
  const defaultYear = (!isNaN(baseDate.getTime()) ? baseDate.getFullYear() : new Date().getFullYear()) || new Date().getFullYear();
  const defaultMonth = (!isNaN(baseDate.getTime()) ? String(baseDate.getMonth() + 1).padStart(2, "0") : String(new Date().getMonth() + 1).padStart(2, "0"));

  // 1. ISO format: YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const [_, yyyy, mm, dd] = isoMatch;
    return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
  }

  // 2. Full DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const ddmmyyyyMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (ddmmyyyyMatch) {
    const [_, dd, mm, yyyy] = ddmmyyyyMatch;
    return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
  }

  // 3. DD/MM/YY or DD-MM-YY or DD.MM.YY (2-digit year)
  const ddmmyyMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/);
  if (ddmmyyMatch) {
    const [_, dd, mm, yy] = ddmmyyMatch;
    const fullYear = parseInt(yy, 10) > 50 ? `19${yy}` : `20${yy}`;
    return `${fullYear}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
  }

  // 4. DD/MM or DD-MM or DD.MM (without year -> takes defaultYear)
  const ddmmMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})$/);
  if (ddmmMatch) {
    const [_, dd, mm] = ddmmMatch;
    return `${defaultYear}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
  }

  // 5. Raw digits without delimiters:
  const digitsOnly = trimmed.replace(/\D/g, "");
  
  // 5a. 8 digits: DDMMYYYY
  if (digitsOnly.length === 8) {
    const dd = digitsOnly.slice(0, 2);
    const mm = digitsOnly.slice(2, 4);
    const yyyy = digitsOnly.slice(4, 8);
    return `${yyyy}-${mm}-${dd}`;
  }

  // 5b. 6 digits: DDMMYY
  if (digitsOnly.length === 6) {
    const dd = digitsOnly.slice(0, 2);
    const mm = digitsOnly.slice(2, 4);
    const yy = digitsOnly.slice(4, 6);
    const fullYear = parseInt(yy, 10) > 50 ? `19${yy}` : `20${yy}`;
    return `${fullYear}-${mm}-${dd}`;
  }

  // 5c. 4 digits: DDMM (takes defaultYear)
  if (digitsOnly.length === 4) {
    const dd = digitsOnly.slice(0, 2);
    const mm = digitsOnly.slice(2, 4);
    return `${defaultYear}-${mm}-${dd}`;
  }

  // 5d. 1 or 2 digits: DD (takes defaultMonth and defaultYear)
  if (digitsOnly.length === 1 || digitsOnly.length === 2) {
    const dd = digitsOnly.padStart(2, "0");
    return `${defaultYear}-${defaultMonth}-${dd}`;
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

  return fallbackIso || trimmed;
}

export const DEFAULT_INITIAL_STOCK_ENTRIES: StockEntry[] = [];

// Helper function to return 5-stage light-to-dark KPI card palettes based on active company branding
export const getCompanyKpiPalette = (company?: CompanyBranch, companyId?: string) => {
  const id = companyId || company?.id || "";
  let color = company?.colorName?.toLowerCase() || "";

  // Explicit company ID matching first to ensure guaranteed assignment:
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

  // Fallback aliases:
  if (color === "yellow" || color === "amber") color = "gold";
  if (color === "emerald") color = "green";
  if (color === "violet" || color === "indigo") color = "purple";

  switch (color) {
    case "gold":
      return {
        box1: {
          bg: "bg-[#fefce8] dark:bg-amber-950/25",
          border: "border-amber-200 dark:border-amber-900/60",
          text: "text-amber-950 dark:text-amber-100",
          label: "text-amber-800 dark:text-amber-300",
          sub: "text-amber-700/80 dark:text-amber-400/80",
          badge: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/25",
          icon: "text-amber-700 dark:text-amber-400",
          borderLeft: "border-l-amber-400"
        },
        box2: {
          bg: "bg-[#fef08a] dark:bg-amber-900/40",
          border: "border-amber-300 dark:border-amber-800/70",
          text: "text-amber-950 dark:text-amber-100",
          label: "text-amber-900 dark:text-amber-200",
          sub: "text-amber-800/85 dark:text-amber-300/80",
          badge: "bg-amber-600/20 text-amber-900 dark:text-amber-200 border-amber-600/30",
          icon: "text-amber-800 dark:text-amber-300",
          borderLeft: "border-l-amber-500"
        },
        box3: {
          bg: "bg-[#facc15] dark:bg-amber-800/70",
          border: "border-amber-500 dark:border-amber-600",
          text: "text-amber-950 dark:text-white",
          label: "text-amber-950 dark:text-amber-100",
          sub: "text-amber-900 dark:text-amber-200/90",
          badge: "bg-amber-700/25 text-amber-950 dark:text-amber-100 border-amber-700/40",
          icon: "text-amber-950 dark:text-amber-100",
          borderLeft: "border-l-amber-600"
        },
        box4: {
          bg: "bg-[#d97706] dark:bg-amber-900",
          border: "border-amber-700 dark:border-amber-700",
          text: "text-white",
          label: "text-amber-100",
          sub: "text-amber-200/90",
          badge: "bg-black/20 text-white border-white/20",
          icon: "text-white",
          borderLeft: "border-l-amber-300"
        },
        box5: {
          bg: "bg-[#78350f] dark:bg-amber-950",
          border: "border-amber-950 dark:border-amber-900",
          text: "text-white",
          label: "text-amber-200",
          sub: "text-amber-300/80",
          badge: "bg-white/20 text-white border-white/30",
          icon: "text-white",
          borderLeft: "border-l-amber-400"
        }
      };

    case "orange":
      return {
        box1: {
          bg: "bg-[#fff7ed] dark:bg-orange-950/25",
          border: "border-orange-200 dark:border-orange-900/60",
          text: "text-orange-950 dark:text-orange-100",
          label: "text-orange-800 dark:text-orange-300",
          sub: "text-orange-700/80 dark:text-orange-400/80",
          badge: "bg-orange-500/15 text-orange-800 dark:text-orange-300 border-orange-500/25",
          icon: "text-orange-700 dark:text-orange-400",
          borderLeft: "border-l-orange-400"
        },
        box2: {
          bg: "bg-[#fed7aa] dark:bg-orange-900/40",
          border: "border-orange-300 dark:border-orange-800/70",
          text: "text-orange-950 dark:text-orange-100",
          label: "text-orange-900 dark:text-orange-200",
          sub: "text-orange-800/85 dark:text-orange-300/80",
          badge: "bg-orange-600/20 text-orange-900 dark:text-orange-200 border-orange-600/30",
          icon: "text-orange-800 dark:text-orange-300",
          borderLeft: "border-l-orange-500"
        },
        box3: {
          bg: "bg-[#fb923c] dark:bg-orange-800/70",
          border: "border-orange-500 dark:border-orange-600",
          text: "text-orange-950 dark:text-white",
          label: "text-orange-950 dark:text-orange-100",
          sub: "text-orange-900 dark:text-orange-200/90",
          badge: "bg-orange-700/25 text-orange-950 dark:text-orange-100 border-orange-700/40",
          icon: "text-orange-950 dark:text-orange-100",
          borderLeft: "border-l-orange-600"
        },
        box4: {
          bg: "bg-[#ea580c] dark:bg-orange-900",
          border: "border-orange-700 dark:border-orange-700",
          text: "text-white",
          label: "text-orange-100",
          sub: "text-orange-200/90",
          badge: "bg-black/20 text-white border-white/20",
          icon: "text-white",
          borderLeft: "border-l-orange-300"
        },
        box5: {
          bg: "bg-[#7c2d12] dark:bg-orange-950",
          border: "border-orange-950 dark:border-orange-900",
          text: "text-white",
          label: "text-orange-200",
          sub: "text-orange-300/80",
          badge: "bg-white/20 text-white border-white/30",
          icon: "text-white",
          borderLeft: "border-l-orange-400"
        }
      };

    case "blue":
      return {
        box1: {
          bg: "bg-[#eff6ff] dark:bg-blue-950/25",
          border: "border-blue-200 dark:border-blue-900/60",
          text: "text-blue-950 dark:text-blue-100",
          label: "text-blue-800 dark:text-blue-300",
          sub: "text-blue-700/80 dark:text-blue-400/80",
          badge: "bg-blue-500/15 text-blue-800 dark:text-blue-300 border-blue-500/25",
          icon: "text-blue-700 dark:text-blue-400",
          borderLeft: "border-l-blue-400"
        },
        box2: {
          bg: "bg-[#bfdbfe] dark:bg-blue-900/40",
          border: "border-blue-300 dark:border-blue-800/70",
          text: "text-blue-950 dark:text-blue-100",
          label: "text-blue-900 dark:text-blue-200",
          sub: "text-blue-800/85 dark:text-blue-300/80",
          badge: "bg-blue-600/20 text-blue-900 dark:text-blue-200 border-blue-600/30",
          icon: "text-blue-800 dark:text-blue-300",
          borderLeft: "border-l-blue-500"
        },
        box3: {
          bg: "bg-[#60a5fa] dark:bg-blue-800/70",
          border: "border-blue-500 dark:border-blue-600",
          text: "text-blue-950 dark:text-white",
          label: "text-blue-950 dark:text-blue-100",
          sub: "text-blue-900 dark:text-blue-200/90",
          badge: "bg-blue-700/25 text-blue-950 dark:text-blue-100 border-blue-700/40",
          icon: "text-blue-950 dark:text-blue-100",
          borderLeft: "border-l-blue-600"
        },
        box4: {
          bg: "bg-[#2563eb] dark:bg-blue-900",
          border: "border-blue-700 dark:border-blue-700",
          text: "text-white",
          label: "text-blue-100",
          sub: "text-blue-200/90",
          badge: "bg-black/20 text-white border-white/20",
          icon: "text-white",
          borderLeft: "border-l-blue-300"
        },
        box5: {
          bg: "bg-[#172554] dark:bg-blue-950",
          border: "border-blue-950 dark:border-blue-900",
          text: "text-white",
          label: "text-blue-200",
          sub: "text-blue-300/80",
          badge: "bg-white/20 text-white border-white/30",
          icon: "text-white",
          borderLeft: "border-l-blue-400"
        }
      };

    case "purple":
      return {
        box1: {
          bg: "bg-[#faf5ff] dark:bg-purple-950/25",
          border: "border-purple-200 dark:border-purple-900/60",
          text: "text-purple-950 dark:text-purple-100",
          label: "text-purple-800 dark:text-purple-300",
          sub: "text-purple-700/80 dark:text-purple-400/80",
          badge: "bg-purple-500/15 text-purple-800 dark:text-purple-300 border-purple-500/25",
          icon: "text-purple-700 dark:text-purple-400",
          borderLeft: "border-l-purple-400"
        },
        box2: {
          bg: "bg-[#e9d5ff] dark:bg-purple-900/40",
          border: "border-purple-300 dark:border-purple-800/70",
          text: "text-purple-950 dark:text-purple-100",
          label: "text-purple-900 dark:text-purple-200",
          sub: "text-purple-800/85 dark:text-purple-300/80",
          badge: "bg-purple-600/20 text-purple-900 dark:text-purple-200 border-purple-600/30",
          icon: "text-purple-800 dark:text-purple-300",
          borderLeft: "border-l-purple-500"
        },
        box3: {
          bg: "bg-[#c084fc] dark:bg-purple-800/70",
          border: "border-purple-500 dark:border-purple-600",
          text: "text-purple-950 dark:text-white",
          label: "text-purple-950 dark:text-purple-100",
          sub: "text-purple-900 dark:text-purple-200/90",
          badge: "bg-purple-700/25 text-purple-950 dark:text-purple-100 border-purple-700/40",
          icon: "text-purple-950 dark:text-purple-100",
          borderLeft: "border-l-purple-600"
        },
        box4: {
          bg: "bg-[#9333ea] dark:bg-purple-900",
          border: "border-purple-700 dark:border-purple-700",
          text: "text-white",
          label: "text-purple-100",
          sub: "text-purple-200/90",
          badge: "bg-black/20 text-white border-white/20",
          icon: "text-white",
          borderLeft: "border-l-purple-300"
        },
        box5: {
          bg: "bg-[#3b0764] dark:bg-purple-950",
          border: "border-purple-950 dark:border-purple-900",
          text: "text-white",
          label: "text-purple-200",
          sub: "text-purple-300/80",
          badge: "bg-white/20 text-white border-white/30",
          icon: "text-white",
          borderLeft: "border-l-purple-400"
        }
      };

    default: // green (fb_fihara)
      return {
        box1: {
          bg: "bg-[#ecfdf5] dark:bg-emerald-950/25",
          border: "border-emerald-200 dark:border-emerald-900/60",
          text: "text-emerald-950 dark:text-emerald-100",
          label: "text-emerald-800 dark:text-emerald-300",
          sub: "text-emerald-700/80 dark:text-emerald-400/80",
          badge: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/25",
          icon: "text-emerald-700 dark:text-emerald-400",
          borderLeft: "border-l-emerald-400"
        },
        box2: {
          bg: "bg-[#a7f3d0] dark:bg-emerald-900/40",
          border: "border-emerald-300 dark:border-emerald-800/70",
          text: "text-emerald-950 dark:text-emerald-100",
          label: "text-emerald-900 dark:text-emerald-200",
          sub: "text-emerald-800/85 dark:text-emerald-300/80",
          badge: "bg-emerald-600/20 text-emerald-900 dark:text-emerald-200 border-emerald-600/30",
          icon: "text-emerald-800 dark:text-emerald-300",
          borderLeft: "border-l-emerald-500"
        },
        box3: {
          bg: "bg-[#34d399] dark:bg-emerald-800/70",
          border: "border-emerald-500 dark:border-emerald-600",
          text: "text-emerald-950 dark:text-white",
          label: "text-emerald-950 dark:text-emerald-100",
          sub: "text-emerald-900 dark:text-emerald-200/90",
          badge: "bg-emerald-700/25 text-emerald-950 dark:text-emerald-100 border-emerald-700/40",
          icon: "text-emerald-950 dark:text-emerald-100",
          borderLeft: "border-l-emerald-600"
        },
        box4: {
          bg: "bg-[#059669] dark:bg-emerald-900",
          border: "border-emerald-700 dark:border-emerald-700",
          text: "text-white",
          label: "text-emerald-100",
          sub: "text-emerald-200/90",
          badge: "bg-black/20 text-white border-white/20",
          icon: "text-white",
          borderLeft: "border-l-emerald-300"
        },
        box5: {
          bg: "bg-[#064e3b] dark:bg-emerald-950",
          border: "border-emerald-950 dark:border-emerald-900",
          text: "text-white",
          label: "text-emerald-200",
          sub: "text-emerald-300/80",
          badge: "bg-white/20 text-white border-white/30",
          icon: "text-white",
          borderLeft: "border-l-emerald-400"
        }
      };
  }
};

// ─── Dashboard Page ──────────────────────────────────────────────────────────

// ─── Default Staff Registry for Payroll ─────────────────────────────────────
export const DEFAULT_EMPLOYEES: UserItem[] = [
  {
    id: "usr-admin",
    employeeId: "EMP-001",
    employeeName: "System Administrator / Owner",
    passportNumber: "P-998877",
    passportIssue: "2022-01-01",
    passportExpiry: "2032-01-01",
    workPermitNumber: "WP-001",
    workPermitIssue: "2022-01-01",
    workPermitExpiry: "2030-01-01",
    visaNumber: "V-001",
    visaIssue: "2022-01-01",
    visaExpiry: "2030-01-01",
    insuranceNumber: "INS-001",
    insuranceIssue: "2022-01-01",
    insuranceExpiry: "2030-01-01",
    healthMedicalNumber: "MED-001",
    healthMedicalIssue: "2022-01-01",
    healthMedicalExpiry: "2030-01-01",
    dateOfBirth: "1988-05-15",
    dateOfJoin: "2020-01-01",
    dateOfRejoin: "2020-01-01",
    basicSalary: 75000,
    allowances: 15000,
    overtime: 0,
    totalSalary: 90000,
    role: "Admin",
    responsibility: "Full System Super Admin Access & Control"
  },
  {
    id: "usr-cashier",
    employeeId: "EMP-002",
    employeeName: "Ibrahim Cashier",
    passportNumber: "P-112233",
    passportIssue: "2023-01-01",
    passportExpiry: "2033-01-01",
    workPermitNumber: "WP-002",
    workPermitIssue: "2023-01-01",
    workPermitExpiry: "2028-01-01",
    visaNumber: "V-002",
    visaIssue: "2023-01-01",
    visaExpiry: "2028-01-01",
    insuranceNumber: "INS-002",
    insuranceIssue: "2023-01-01",
    insuranceExpiry: "2028-01-01",
    healthMedicalNumber: "MED-002",
    healthMedicalIssue: "2023-01-01",
    healthMedicalExpiry: "2028-01-01",
    dateOfBirth: "1994-08-20",
    dateOfJoin: "2022-03-15",
    dateOfRejoin: "",
    basicSalary: 25000,
    allowances: 5000,
    overtime: 250,
    totalSalary: 30000,
    role: "Cashier",
    responsibility: "Sales Billing, Invoices & POS Cashier Duties"
  },
  {
    id: "usr-warehouse",
    employeeId: "EMP-003",
    employeeName: "Ahmed Warehouse Supervisor",
    passportNumber: "P-445566",
    passportIssue: "2021-05-10",
    passportExpiry: "2031-05-10",
    workPermitNumber: "WP-003",
    workPermitIssue: "2021-05-10",
    workPermitExpiry: "2027-05-10",
    visaNumber: "V-003",
    visaIssue: "2021-05-10",
    visaExpiry: "2027-05-10",
    insuranceNumber: "INS-003",
    insuranceIssue: "2021-05-10",
    insuranceExpiry: "2027-05-10",
    healthMedicalNumber: "MED-003",
    healthMedicalIssue: "2021-05-10",
    healthMedicalExpiry: "2027-05-10",
    dateOfBirth: "1990-11-12",
    dateOfJoin: "2021-06-01",
    dateOfRejoin: "",
    basicSalary: 32000,
    allowances: 6000,
    overtime: 300,
    totalSalary: 38000,
    role: "Warehouse Manager",
    responsibility: "Stock Inward, Outward & Godown Hub Management"
  },
  {
    id: "usr-logistics",
    employeeId: "EMP-004",
    employeeName: "Ali Logistics Officer",
    passportNumber: "P-778899",
    passportIssue: "2022-08-14",
    passportExpiry: "2032-08-14",
    workPermitNumber: "WP-004",
    workPermitIssue: "2022-08-14",
    workPermitExpiry: "2027-08-14",
    visaNumber: "V-004",
    visaIssue: "2022-08-14",
    visaExpiry: "2027-08-14",
    insuranceNumber: "INS-004",
    insuranceIssue: "2022-08-14",
    insuranceExpiry: "2027-08-14",
    healthMedicalNumber: "MED-004",
    healthMedicalIssue: "2022-08-14",
    healthMedicalExpiry: "2027-08-14",
    dateOfBirth: "1995-02-18",
    dateOfJoin: "2022-09-01",
    dateOfRejoin: "",
    basicSalary: 28000,
    allowances: 4500,
    overtime: 250,
    totalSalary: 32500,
    role: "Logistics Officer",
    responsibility: "Fleet Delivery, Transfer Slips & Shipping Logistics"
  },
  {
    id: "usr-inspector",
    employeeId: "EMP-005",
    employeeName: "Hassan Quality Inspector",
    passportNumber: "P-332211",
    passportIssue: "2023-04-10",
    passportExpiry: "2033-04-10",
    workPermitNumber: "WP-005",
    workPermitIssue: "2023-04-10",
    workPermitExpiry: "2028-04-10",
    visaNumber: "V-005",
    visaIssue: "2023-04-10",
    visaExpiry: "2028-04-10",
    insuranceNumber: "INS-005",
    insuranceIssue: "2023-04-10",
    insuranceExpiry: "2028-04-10",
    healthMedicalNumber: "MED-005",
    healthMedicalIssue: "2023-04-10",
    healthMedicalExpiry: "2028-04-10",
    dateOfBirth: "1992-06-25",
    dateOfJoin: "2023-05-01",
    dateOfRejoin: "",
    basicSalary: 30000,
    allowances: 5000,
    overtime: 280,
    totalSalary: 35000,
    role: "Inspector",
    responsibility: "Cargo Spoilage, Damage Auditing & Perishables Inspection"
  }
];

export const NAV_ITEMS = [
  { id: "dashboard", label: "DASHBOARD OVERVIEW", shortcut: "Alt+D", icon: LayoutDashboard },
  { id: "sales", label: "SALES COCKPIT", shortcut: "F8", icon: TrendingUp },
  { id: "closing-stock-entry", label: "PHYSICAL STOCK ENTRY", shortcut: "Alt+9", icon: Boxes },
  { id: "purchase", label: "PURCHASE MANAGEMENT", shortcut: "F9", icon: TrendingDown },
  { id: "inventory", label: "STOCK INVENTORY", shortcut: "Alt+I", icon: BoxIcon },
  { id: "logistics", label: "LOGISTICS", shortcut: "Alt+Shift+L", icon: Truck },
  { id: "godowns", label: "GODOWN HUB", shortcut: "Ctrl+Alt+F7", icon: Warehouse },
  { id: "costing", label: "COSTING & MARGINS", shortcut: "Alt+C", icon: Calculator },
  { id: "currency-convert", label: "CURRENCY CONVERTER", shortcut: "Alt+X", icon: Coins },
  { id: "expiry", label: "EXPIRY TRACKER", shortcut: "Alt+E", icon: Clock },
  { id: "offers", label: "OFFERS & DISCOUNTS", shortcut: "Alt+H", icon: Tag },
  { id: "vouchers", label: "ACCOUNTS VOUCHERS", shortcut: "F4-F7", icon: Receipt },
  { id: "credit-recovery", label: "CREDIT RECOVERY", shortcut: "Alt+R", icon: ShieldAlert },
  { id: "perishables", label: "PERISHABLE MONITOR", shortcut: "Alt+M", icon: Sparkles },
  { id: "reports", label: "FINANCIAL REPORTS", shortcut: "Alt+F", icon: BarChart2 },
  { id: "ai", label: "AI EXECUTIVE", shortcut: "Alt+Z", icon: Bot }
];
