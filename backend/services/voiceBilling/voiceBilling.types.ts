export type VoiceScreenMode = "sales" | "purchase";

export type VoiceAllowedSubType =
  | "quotation"
  | "billing"
  | "delivery_note"
  | "credit_note"
  | "purchase_order"
  | "grn"
  | "debit_note";

export type VoiceMatchStatus = "RESOLVED" | "AMBIGUOUS" | "UNRESOLVED";

export interface VoiceExtractedRawItem {
  rawName: string;
  quantity: number;
  unitOrPacking?: string | null;
  spokenUnitPrice?: number | null;
  godownMention?: string | null;
  discount?: number | null;
}

export interface VoiceExtractedSlots {
  partyMention: string | null;
  paymentType: "cash" | "credit" | "card" | "transfer" | "unknown";
  supplierInvoiceNo: string | null;
  currency: "MVR" | "USD" | "INR" | "unknown";
  notes: string | null;
  unsupportedFeature: "stock_transfer" | "spoilage" | "other_module" | "none";
  items: VoiceExtractedRawItem[];
}

export interface VoiceCandidateOption {
  id: string;
  name: string;
  score: number;
}

export interface VoiceResolvedParty {
  status: VoiceMatchStatus | "NONE";
  rawMention: string | null;
  matchedPartyId: string | null;
  matchedPartyName: string | null;
  confidence: number;
  candidates: VoiceCandidateOption[];
}

export interface VoiceResolvedItem {
  rawName: string;
  status: VoiceMatchStatus;
  matchedProductId: string | null;
  matchedProductName: string | null;
  confidence: number;
  candidates: VoiceCandidateOption[];
  quantity: number;
  unit: string;
  packingType: string;
  unitPrice: number;
  discount: number;
  gstPercent: number;
  gstAmount: number;
  subTotal: number;
  grandTotal: number;
  godown: string;
  availableStock: number;
  expiryDate: string | null;
  warnings: string[];
}

export interface VoiceBillingDraftResponse {
  mode: VoiceScreenMode;
  transactionType: VoiceAllowedSubType;
  transcript: string;
  unsupportedFeature: "stock_transfer" | "spoilage" | "other_module" | "none";
  unsupportedReason?: string;
  party: VoiceResolvedParty;
  paymentType: "cash" | "credit" | "card" | "transfer" | null;
  supplierInvoiceNo: string | null;
  currency: "MVR" | "USD" | null;
  notes: string | null;
  items: VoiceResolvedItem[];
  totals: {
    subtotal: number;
    gstTotal: number;
    grandTotal: number;
  };
  processingTimeMs: number;
}
