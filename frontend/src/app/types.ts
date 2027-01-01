export interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

// ─── Types ──────────────────────────────────────────────────────────────────

export type Godown = string;
export type Category = string;
export type VoucherType = "payment" | "receipt" | "contra" | "usd_contra" | "journal";

export interface CompanyBranch {
  id: string;
  name: string;
  code: string;
  godownCount: number;
  godowns: string[];
  address: string;
  phone: string;
  fax?: string;
  email?: string;
  gstNo: string;
  bankDetails?: string;
  colorName?: string;
  rgb?: [number, number, number];
  themeHex?: string;
  badgeBg?: string;
  badgeText?: string;
  borderClass?: string;
}

// Auto-purge hardcoded legacy A to R godowns completely from all browser storage
if (typeof window !== "undefined" && !localStorage.getItem("purge_godowns_ar_complete_v3")) {
  try {
    const compIds = ["fb_evening", "fb_fihara", "annlee", "city_sales"];
    const legacyCodes = new Set("ABCDEFGHIJKLMNOPQR".split(""));

    compIds.forEach(cId => {
      // 1. Purge from company_*_godowns_list
      const listKey = `company_${cId}_godowns_list`;
      const listStr = localStorage.getItem(listKey);
      if (listStr) {
        try {
          const list: string[] = JSON.parse(listStr);
          const filtered = list.filter(g => !legacyCodes.has((g || "").toUpperCase()));
          localStorage.setItem(listKey, JSON.stringify(filtered));
        } catch(e) {}
      }

      // 2. Purge from company_*_master_godowns
      const masterKey = `company_${cId}_master_godowns`;
      const mStr = localStorage.getItem(masterKey);
      if (mStr) {
        try {
          const mList: any[] = JSON.parse(mStr);
          const filtered = mList.filter(g => {
            const code = (g.code || g.name?.replace("Godown ", "") || g.id?.replace("gdn-", "") || "").toUpperCase();
            return !legacyCodes.has(code);
          });
          localStorage.setItem(masterKey, JSON.stringify(filtered));
        } catch(e) {}
      }

      // 3. Purge from company_*_godowns_metadata
      const metaKey = `company_${cId}_godowns_metadata`;
      const metaStr = localStorage.getItem(metaKey);
      if (metaStr) {
        try {
          const meta = JSON.parse(metaStr);
          "ABCDEFGHIJKLMNOPQR".split("").forEach(code => delete meta[code]);
          localStorage.setItem(metaKey, JSON.stringify(meta));
        } catch(e) {}
      }
    });

    // 4. Purge root master_godowns
    const rootMaster = localStorage.getItem("master_godowns");
    if (rootMaster) {
      try {
        const mList: any[] = JSON.parse(rootMaster);
        const filtered = mList.filter(g => {
          const code = (g.code || g.name?.replace("Godown ", "") || g.id?.replace("gdn-", "") || "").toUpperCase();
          return !legacyCodes.has(code);
        });
        localStorage.setItem("master_godowns", JSON.stringify(filtered));
      } catch(e) {}
    }

    localStorage.setItem("purge_godowns_ar_complete_v3", "true");
  } catch(e) {}
}



export interface Product {
  id: string;
  name: string;
  category: Category;
  unit: string;
  packingType?: string;
  packingTypes?: string[];
  packingPrices?: Record<string, number>;
  packing1?: string;
  price1?: number | string;
  packing2?: string;
  price2?: number | string;
  packing3?: string;
  price3?: number | string;
  buyPrice: number;
  sellPrice: number;
  gstPercent?: number;
  isPerishable: boolean;
  expiryDays: number;
  stock: number;
  godownStocks: Record<Godown, number>;
}

export interface Customer {
  id: string;
  name: string;
  address: string;
  country?: string;
  phone: string;
  whatsappNumber?: string;
  viberNumber?: string;
  gstNo: string;
  email?: string;
  creditLimitDays?: number;
  creditLimitAmount?: number;
}

export interface Supplier {
  id: string;
  name: string;
  address: string;
  country?: string;
  phone: string;
  email?: string;
  gstNo: string;
  currency?: "USD" | "MVR" | string;
  creditLimitDays?: number;
  creditLimitAmount?: number;
}

export interface InvoiceItem {
  productId: string;
  productName?: string;
  godown: Godown;
  quantity: number;
  pricePerUnit: number;
  discount?: number;
  gstPercent: number;
  gstAmount?: number;
  subTotal: number;
  grandTotal: number;
  expiryDate?: string;
  expectedDeliveryDate?: string;
  packingType?: string;
  unit?: string;
  sku?: string | null;
  hsnCode?: string | null;
  buyPrice?: number;
  targetGodown?: Godown;
  deliveryStatus?: "delivered" | "not_delivered" | "";
  /** Server URL of the photo taken when this product was received / delivered. */
  deliveryPhoto?: string;
}

export interface StockEntry {
  id: string;
  productId: string; // fallback
  godown: Godown;    // fallback
  type: "in" | "out";
  quantity: number;   // fallback
  pricePerUnit: number; // fallback
  date: string;
  dueDate?: string;
  expiryDate?: string;
  expectedDeliveryDate?: string;
  partner: string;
  note: string;
  
  paymentType?: "cash" | "card" | "transfer" | "credit";
  partnerAddress?: string;
  partnerPhone?: string;
  partnerViberNumber?: string;
  partnerGST?: string;
  gstPercent?: number;
  subTotal?: number;
  grandTotal?: number;
  invoiceNo?: string;
  supplierInvoiceNo?: string;
  subType?: string;

  currency?: "USD" | "MVR" | string;
  currencyRate?: number;

  quotationNo?: string;
  pulledQuotationId?: string;
  holdStock?: boolean;
  quotationStatus?: "active" | "billed" | "cancelled";
  /** Sales-only invoice pricing tier ("none" | "sister_concern" | "super_wholesale" | "restaurant" | "five_star_hotel"). */
  priceTier?: "none" | "sister_concern" | "super_wholesale" | "restaurant" | "five_star_hotel";
  priceTierPercent?: number;
  isCancelled?: boolean;
  cancelledAt?: string;
  billedInvoiceNo?: string;
  isBilled?: boolean;
  createdAt?: string;
  postedAt?: string;
  seqOrder?: number;
  holdExpiresAt?: string;
  deliveryNoteNo?: string;
  poNo?: string;
  grnNo?: string;
  salesPerson?: string;
  purchasePerson?: string;
  
  deliveryStatus?: "delivered" | "not_delivered" | "";
  /** Final customer delivery confirmation (after all godowns deliver items); controls the DELIVERED seal on invoices. */
  finalDeliveryStatus?: "delivered" | "not_delivered";
  finalDeliveredAt?: string;
  finalDeliveredBy?: string;
  /** Stock Transfer dual-leg statuses (Source Godown dispatch & Destination Godown receipt). */
  sourceDeliveryStatus?: "delivered" | "not_delivered";
  destinationReceiveStatus?: "received" | "not_received";
  fromGodown?: Godown;
  targetGodown?: Godown;
  /** Logistics shipment step (see utils/logisticsStages.ts); stored in the entry's extra JSON. */
  logisticsStage?: string;
  godownDeliveryStatus?: Record<string, "delivered" | "not_delivered" | "">;
  productDeliveryStatus?: Record<string, "delivered" | "not_delivered" | "">;
  items?: InvoiceItem[];
  payments?: { method: "cash" | "card" | "transfer" | "credit"; amount: number }[];
  paidAmount?: number;
  isPaid?: boolean;
}

export interface Voucher {
  id: string;
  voucherNo: string;
  type: VoucherType;
  date: string;
  debitAccount: string;
  creditAccount: string;
  amount: number;
  mode: "cash" | "bank" | "online" | "cheque" | "journal";
  referenceNo?: string;
  narration?: string;
  currency?: "MVR" | "USD" | string;
  usdAmount?: number;
  exchangeRate?: number;
  source?: string;
  costingRef?: string;
  createdAt?: string;
  seqOrder?: number;
}


export interface GodownBatchOption {
  godown: Godown;
  expiryDate: string;       // Formatted DD/MM/YYYY
  rawExpiryDate: string;    // Raw or ISO format YYYY-MM-DD
  availableQty: number;     // Qty remaining after deducting held quotation stock & current session cart
  totalBatchQty: number;    // Qty held by this batch in Godown Hub
  heldQty?: number;         // Qty reserved/held by active stock-holding quotations
  daysRemaining?: number;
}



export interface SpoilageItem {
  productId: string;
  productName: string;
  godown: Godown;
  quantity: number;
  unit: string;
  unitCost: number;
  totalLoss: number;
  reason?: string;
}

export interface SpoilageRecord {
  id: string;
  spoilageNo: string;
  productId: string;
  productName: string;
  godown: Godown;
  quantity: number;
  unit: string;
  unitCost: number;
  totalLoss: number;
  date: string;
  reason: string;
  loggedBy?: string;
  notes?: string;
  items?: SpoilageItem[];
  createdAt?: string;
  seqOrder?: number;
}

export interface Analytics {
  revenue: number;
  cost: number;
  profit: number;
  godownStats: {
    godown: Godown;
    totalIn: number;
    totalOut: number;
    current: number;
    uniqueProducts: number;
  }[];
  productPL: Record<string, { revenue: number; cost: number; profit: number; sold: number; stock: number }>;
}

export interface KBArticle {
  id: string;
  title: string;
  content: string;
  tags: string[];
}

export interface AITelemetry {
  intent: string;
  entities: Record<string, any>;
  retrievedDocs: KBArticle[];
  databaseContext: any;
  promptSent: string;
  responseText: string;
  modelUsed: string;
  processingTimeMs: number;
}


export interface ProductSuggestionItem {
  id: string;
  product: Product;
  displayName: string;
  packingType: string;
  rate: number;
}
