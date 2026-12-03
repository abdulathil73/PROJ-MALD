/** Shared types for AI PDF Invoice Reader, Matching, Validation, and Purchase Cart Prep. */

export interface ExtractedInvoiceHeader {
  invoiceNumber: string | null;
  invoiceDate: string | null;
  supplierName: string | null;
  supplierGstin: string | null;
  customerName: string | null;
  customerGstin: string | null;
  billingAddress: string | null;
  shippingAddress: string | null;
  currency: string | null;
  subtotal: number | null;
  cgst: number | null;
  sgst: number | null;
  igst: number | null;
  discount: number | null;
  additionalCharges: number | null;
  grandTotal: number | null;
}

export interface ExtractedInvoiceProduct {
  lineId: string;
  productName: string | null;
  sku: string | null;
  hsnCode: string | null;
  quantity: number | null;
  unit: string | null;
  unitPrice: number | null;
  discount: number | null;
  gstPercent: number | null;
  gstAmount: number | null;
  lineTotal: number | null;
}

export interface ExtractedInvoiceData {
  header: ExtractedInvoiceHeader;
  items: ExtractedInvoiceProduct[];
}

export type ProductMatchMethod =
  | "exact_sku"
  | "exact_name"
  | "normalized_name"
  | "brand_product_name"
  | "fuzzy_name"
  | "unmatched";

export interface MatchCandidate {
  productId: string;
  name: string;
  score: number;
  method: Exclude<ProductMatchMethod, "unmatched">;
}

export interface MatchedInvoiceItem extends ExtractedInvoiceProduct {
  matchedProductId: string | null;
  matchedProductName: string | null;
  confidence: number;
  matchMethod: ProductMatchMethod;
  isMatched: boolean;
  candidateMatches: MatchCandidate[];
  godown: string;
  expiryDate?: string | null;
}

export interface MatchedSupplierResult {
  matchedSupplierId: string | null;
  matchedSupplierName: string | null;
  confidence: number;
  matchMethod: "exact_gstin" | "exact_name" | "normalized_name" | "fuzzy_name" | "unmatched";
}

export interface InvoiceValidationIssue {
  code: string;
  severity: "error" | "warning";
  field?: string;
  lineId?: string;
  message: string;
}

export interface InvoiceValidationResult {
  isValid: boolean;
  hasDuplicates: boolean;
  duplicateEntryId?: string;
  errors: InvoiceValidationIssue[];
  warnings: InvoiceValidationIssue[];
  computed: {
    linesTaxableSum: number;
    linesGstSum: number;
    linesTotalSum: number;
    headerTaxSum: number;
    computedGrandTotal: number;
  };
}

export interface PreparedCartItem {
  productId: string;
  godown: string;
  quantity: number;
  unit: string;
  pricePerUnit: number;
  discount: number;
  gstPercent: number;
  gstAmount: number;
  subTotal: number;
  grandTotal: number;
  sku?: string | null;
  hsnCode?: string | null;
  expiryDate?: string;
}

export interface PreparedPurchaseCart {
  supplierId: string | null;
  supplierName: string;
  supplierGstin: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  currency: string;
  paymentType: "cash" | "credit" | "transfer" | "card";
  notes: string;
  subtotal: number | null;
  cgst: number | null;
  sgst: number | null;
  igst: number | null;
  discount: number | null;
  additionalCharges: number | null;
  grandTotal: number | null;
  items: PreparedCartItem[];
}

export interface InvoiceExtractionResponse {
  status: "SUCCESS";
  source: {
    fileName: string;
    mimeType: string;
    fileSize: number;
    pageCount: number;
    extractionMethod: "digital_pdf" | "ocr_pdf" | "ocr_image" | "multimodal_ai";
    ocrUsed: boolean;
  };
  extracted: ExtractedInvoiceData;
  matchedSupplier: MatchedSupplierResult;
  matchedItems: MatchedInvoiceItem[];
  validation: InvoiceValidationResult;
  preparedCart: PreparedPurchaseCart;
}
