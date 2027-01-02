import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  AlertCircle,
  AlertTriangle,
  AlignLeft,
  CheckCheck,
  CircleCheck,
  ClipboardPaste,
  FileText,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Product, Customer, Supplier, InvoiceItem, StockEntry } from "../types";
import {
  fmtAmount,
  getCompanyGodowns,
  getGodownDisplayName,
} from "../utils/appUtils";
import {
  getOrderSlipSamplePlaceholder,
  matchCustomerInSalesDirectory,
  matchProductInSalesCatalog,
  normalizeSlipDateToIso,
  normalizeSlipPaymentType,
  parseSalesOrderSlipText,
} from "../utils/orderSlipUtils";
import { DDMMYYYYDateInput } from "./SharedWidgets";
import { preparePdfPageImagesIfScanned } from "../utils/pdfClientHelper";
import { Select } from "./SearchableSelect";

interface ExtractedInvoiceHeader {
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

interface MatchCandidate {
  productId: string;
  name: string;
  score: number;
  method: string;
}

interface MatchedInvoiceItem {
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
  matchedProductId: string | null;
  matchedProductName: string | null;
  confidence: number;
  matchMethod: string;
  isMatched: boolean;
  candidateMatches: MatchCandidate[];
  godown: string;
  /** Packing type chosen for this line (e.g. "25 KG BAG"). */
  packingType?: string | null;
  expiryDate?: string | null;
}

interface MatchedSupplierResult {
  matchedSupplierId: string | null;
  matchedSupplierName: string | null;
  confidence: number;
  matchMethod: string;
}

interface ValidationIssue {
  code: string;
  severity: "error" | "warning";
  field?: string;
  lineId?: string;
  message: string;
}

const GST_RATE_OPTIONS = [0, 5, 8, 12, 16, 18, 28];

const CONTAINERS: [RegExp, string][] = [
  [/\bsacks?\b/i, "SACK"], [/\bbags?\b/i, "BAG"], [/\bcrates?\b/i, "CRATE"], [/\b(boxes|box)\b/i, "BOX"],
  [/\b(cartons?|ctns?)\b/i, "CARTON"], [/\bcases?\b/i, "CASE"], [/\b(tins?|cans?)\b/i, "TIN"],
  [/\bbottles?\b/i, "BOTTLE"], [/\bpouch(es)?\b/i, "POUCH"], [/\b(packets?|pkts?)\b/i, "PACKET"],
  [/\btrays?\b/i, "TRAY"], [/\bjars?\b/i, "JAR"], [/\bdrums?\b/i, "DRUM"], [/\bbunch(es)?\b/i, "BUNCH"],
];

/** Read the pack size and container from the invoice wording, e.g. "SLING - 25 Kg X 20 Bags" -> { size: "25 KG", container: "BAG" }. */
function readPackingFromText(text: string): { size: string; container: string } | null {
  const t = String(text || "");
  const sz = /([0-9]+(?:\.[0-9]+)?)\s*(kgs?|gms?|g|ltrs?|l|ml|lbs?)\b/i.exec(t);
  // Prefer the word right after "X <count>" (e.g. "13 Kg X 18 Crates"); a brand like "J/BAG" must not win.
  const afterCount = /[x×]\s*[0-9]+\s*([A-Za-z]+)/i.exec(t)?.[1] || "";
  const container =
    (afterCount && CONTAINERS.find(([re]) => re.test(afterCount))?.[1]) ||
    CONTAINERS.find(([re]) => re.test(t))?.[1] ||
    "";
  if (!sz && !container) return null;
  let unit = sz ? sz[2].toUpperCase() : "";
  unit = unit.replace(/^KGS$/, "KG").replace(/^GMS?$/, "G").replace(/^LTRS?$/, "LTR").replace(/^LBS$/, "LB");
  return { size: sz ? `${sz[1]} ${unit}` : "", container };
}

const squash = (x: string) => String(x || "").toUpperCase().replace(/[^A-Z0-9.]/g, "");

/** Choose the packing type for a line: the product's own type that fits the invoice wording, else a label built from it. */
function pickPacking(it: { productName?: string | null; unit?: string | null }, options: string[]): { value: string; fromInvoice: boolean } {
  const info = readPackingFromText(`${it.productName || ""} ${it.unit || ""}`);
  if (!info) return { value: "", fromInvoice: false };
  const size = squash(info.size);
  const scored = options
    .map((o) => {
      const n = squash(o);
      const sizeHit = size ? n.includes(size) : false;
      const contHit = info.container ? n.includes(info.container) : false;
      return { o, score: (sizeHit ? 2 : 0) + (contHit ? 1 : 0), ok: size ? sizeHit : contHit };
    })
    .filter((x) => x.ok)
    .sort((a, b) => b.score - a.score);
  if (scored.length > 0) return { value: scored[0].o, fromInvoice: false };
  const label = [info.size, info.container].filter(Boolean).join(" ").trim();
  return { value: label, fromInvoice: true };
}

interface FriendlyError { title: string; items: string[]; help: string }

/** Turn the raw validator errors into short, plain-language problems grouped by type. */
function toFriendlyErrors(errors: ValidationIssue[]): FriendlyError[] {
  const lineOf = (m: string) => {
    const r = /^Line ([0-9]+) \("(.*?)"\)/.exec(m);
    return r ? `${r[2]} (line ${r[1]})` : "";
  };
  const groups = new Map<string, ValidationIssue[]>();
  for (const e of errors) {
    const key = (e as any).code || "OTHER";
    groups.set(key, [...(groups.get(key) || []), e]);
  }
  const out: FriendlyError[] = [];
  for (const [code, list] of groups) {
    const items = list.map((e) => lineOf(e.message)).filter(Boolean);
    const n = list.length;
    if (code === "INVALID_UNIT_PRICE")
      out.push({ title: `${n} ${n === 1 ? "item has" : "items have"} no price`, items, help: "The price was not readable on the invoice. Type the price on those lines in the table below." });
    else if (code === "INVALID_QUANTITY")
      out.push({ title: `${n} ${n === 1 ? "item has" : "items have"} no quantity`, items, help: "The quantity is missing or zero. Enter the quantity on those lines in the table below." });
    else if (code === "DUPLICATE_SUPPLIER_INVOICE")
      out.push({ title: "This supplier invoice was already saved", items: [], help: "Adding it again would count the stock twice. Check the purchase history, or upload a different invoice." });
    else if (code === "GST_STRUCTURE_CONFLICT")
      out.push({ title: "The invoice shows two kinds of GST at once", items: [], help: "It lists both CGST/SGST and IGST. Check the tax lines on the original invoice." });
    else
      for (const e of list) out.push({ title: e.message, items: [], help: "Please check this on the original invoice." });
  }
  return out;
}

interface InvoiceValidationResult {
  isValid: boolean;
  hasDuplicates: boolean;
  duplicateEntryId?: string;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  computed: {
    linesTaxableSum: number;
    linesGstSum: number;
    linesTotalSum: number;
    headerTaxSum: number;
    computedGrandTotal: number;
  };
}

interface ExtractionSourceMeta {
  fileName: string;
  mimeType: string;
  fileSize: number;
  pageCount: number;
  extractionMethod: "digital_pdf" | "ocr_pdf" | "ocr_image" | "multimodal_ai";
  ocrUsed: boolean;
}

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["application/pdf", "image/jpeg", "image/jpg", "image/png"]);

export interface PdfCartApplyPayload {
  customerId?: string;
  supplierId?: string;
  partyName: string;
  supplierGstin?: string | null;
  supplierInvoiceNo?: string | null;
  date: string;
  dueDate?: string;
  paymentType?: "cash" | "card" | "transfer" | "credit";
  currency?: string;
  notes: string;
  transactionType: "sales" | "purchase";
  items: InvoiceItem[];
  extractedTotals?: {
    subtotal: number | null;
    cgst: number | null;
    sgst: number | null;
    igst: number | null;
    discount: number | null;
    additionalCharges: number | null;
    grandTotal: number | null;
  };
}

function resolvePdfReaderDocumentLabel(mode: "purchase" | "sales", transactionType?: string): {
  title: string;
  upper: string;
} {
  const sub = String(transactionType || "").toLowerCase();
  if (mode === "sales") {
    if (sub === "quotation" || sub === "sales-quotation") {
      return { title: "Sales Quotation", upper: "SALES QUOTATION" };
    }
    if (sub === "delivery_note" || sub === "sales-delivery") {
      return { title: "Delivery Note", upper: "DELIVERY NOTE" };
    }
    if (sub === "credit_note" || sub === "sales-credit") {
      return { title: "Credit Note", upper: "CREDIT NOTE" };
    }
    return { title: "Tax Invoice", upper: "TAX INVOICE" };
  }
  if (sub === "purchase_order" || sub === "purchase-order") {
    return { title: "Purchase Order", upper: "PURCHASE ORDER" };
  }
  if (sub === "grn" || sub === "purchase-grn" || sub === "purchase_grn") {
    return { title: "Goods Receipt Note (GRN)", upper: "GOODS RECEIPT NOTE (GRN)" };
  }
  if (sub === "debit_note" || sub === "purchase-debit") {
    return { title: "Debit Note", upper: "DEBIT NOTE" };
  }
  if (sub === "logistics") {
    return { title: "Logistics Shipment", upper: "LOGISTICS SHIPMENT" };
  }
  return { title: "Purchase Invoice", upper: "PURCHASE INVOICE" };
}

function computePdfLineAmounts(it: Pick<MatchedInvoiceItem, "quantity" | "unitPrice" | "discount" | "gstPercent" | "gstAmount">) {
  const qty = Math.max(0, Number(it.quantity ?? 0));
  const rate = Math.max(0, Number(it.unitPrice ?? 0));
  const discount = Math.max(0, Number(it.discount ?? 0));
  const taxable = Number(Math.max(0, qty * rate - discount).toFixed(2));
  const gstPct = Math.max(0, Number(it.gstPercent ?? 0));
  const gstAmt =
    it.gstAmount !== null && it.gstAmount !== undefined && Number.isFinite(Number(it.gstAmount))
      ? Number(Number(it.gstAmount).toFixed(2))
      : Number(((taxable * gstPct) / 100).toFixed(2));
  const grandTotal = Number((taxable + gstAmt).toFixed(2));
  return { taxable, gstAmt, grandTotal };
}

function AIPdfInvoiceModal({
  isOpen,
  onClose,
  products = [],
  customers = [],
  suppliers = [],
  entries = [],
  activeCompanyId = "fb_evening",
  mode = "purchase",
  transactionType,
  onApplyToCart,
}: {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  customers: Customer[];
  suppliers?: Supplier[];
  entries?: StockEntry[];
  activeCompanyId?: string;
  mode?: "purchase" | "sales";
  transactionType?: string;
  onApplyToCart: (data: PdfCartApplyPayload) => void;
}) {
  const isSalesMode = mode === "sales";
  const docLabelInfo = useMemo(
    () => resolvePdfReaderDocumentLabel(mode, transactionType),
    [mode, transactionType]
  );

  const [inputMode, setInputMode] = useState<"file" | "text">("file");
  const [pastedText, setPastedText] = useState("");
  const [pasteBoxCollapsed, setPasteBoxCollapsed] = useState(false);
  const pasteTextAreaRef = useRef<HTMLTextAreaElement>(null);
  const revalidateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [step, setStep] = useState<"upload" | "extracting" | "review" | "error">("upload");
  const [extractStage, setExtractStage] = useState<number>(0);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [isValidating, setIsValidating] = useState(false);

  const [sourceMeta, setSourceMeta] = useState<ExtractionSourceMeta | null>(null);
  const [header, setHeader] = useState<ExtractedInvoiceHeader>({
    invoiceNumber: null,
    invoiceDate: new Date().toISOString().split("T")[0],
    supplierName: null,
    supplierGstin: null,
    customerName: null,
    customerGstin: null,
    billingAddress: null,
    shippingAddress: null,
    currency: "MVR",
    subtotal: null,
    cgst: null,
    sgst: null,
    igst: null,
    discount: null,
    additionalCharges: null,
    grandTotal: null,
  });

  const [matchedSupplier, setMatchedSupplier] = useState<MatchedSupplierResult>({
    matchedSupplierId: null,
    matchedSupplierName: null,
    confidence: 0,
    matchMethod: "unmatched",
  });
  const [selectedPartyId, setSelectedPartyId] = useState<string>("");
  const [paymentType, setPaymentType] = useState<"cash" | "card" | "transfer" | "credit">(
    isSalesMode ? "cash" : "credit"
  );
  const [dueDate, setDueDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().split("T")[0];
  });
  const [items, setItems] = useState<MatchedInvoiceItem[]>([]);
  const [bulkGodown, setBulkGodown] = useState<string>("");
  const [bulkExpiryDate, setBulkExpiryDate] = useState<string>("");
  const [validation, setValidation] = useState<InvoiceValidationResult | null>(null);
  const friendlyErrors = useMemo(() => toFriendlyErrors(validation?.errors || []), [validation]);
  // Only this warning is kept: prices in another currency would be booked unconverted.
  const currencyIssue = validation?.warnings.find((w) => w.code === "CURRENCY_MISMATCH") || null;

  const companyGodowns = useMemo(() => {
    const list = getCompanyGodowns(activeCompanyId);
    return list.length > 0 ? list : ["CGD"];
  }, [activeCompanyId]);

  /** Packing types offered for a line: the matched product's own types, otherwise every type in the catalogue. */
  const catalogueOptionsFor = useCallback(
    (productId: string | null) => {
      const prod = productId ? products.find((p) => p.id === productId) : undefined;
      const own = prod ? Array.from(new Set([...(prod.packingTypes || []), prod.packingType || ""].filter(Boolean))) : [];
      if (own.length > 0) return own as string[];
      return Array.from(new Set(products.flatMap((p) => [...(p.packingTypes || []), p.packingType || ""]).filter(Boolean))).sort() as string[];
    },
    [products]
  );

  /** Options for the dropdown: catalogue types plus the current value if it came from the invoice wording. */
  const packingOptionsFor = useCallback(
    (productId: string | null, current?: string | null) => {
      const base = catalogueOptionsFor(productId);
      return current && !base.includes(current) ? [current, ...base] : base;
    },
    [catalogueOptionsFor]
  );

  /** Default packing for a line: what the invoice says, else the matched product's default type. */
  const defaultPackingFor = useCallback(
    (productId: string | null, it?: { productName?: string | null; unit?: string | null }) => {
      const prod = productId ? products.find((p) => p.id === productId) : undefined;
      if (it) {
        const picked = pickPacking(it, catalogueOptionsFor(productId));
        if (picked.value) return picked.value;
      }
      return prod?.packingType || prod?.packingTypes?.[0] || "";
    },
    [products, catalogueOptionsFor]
  );

  const resetModal = useCallback(() => {
    if (revalidateTimerRef.current) {
      clearTimeout(revalidateTimerRef.current);
      revalidateTimerRef.current = null;
    }
    setInputMode("file");
    setPastedText("");
    setPasteBoxCollapsed(false);
    setStep("upload");
    setExtractStage(0);
    setErrorMsg("");
    setSourceMeta(null);
    setHeader({
      invoiceNumber: null,
      invoiceDate: new Date().toISOString().split("T")[0],
      supplierName: null,
      supplierGstin: null,
      customerName: null,
      customerGstin: null,
      billingAddress: null,
      shippingAddress: null,
      currency: "MVR",
      subtotal: null,
      cgst: null,
      sgst: null,
      igst: null,
      discount: null,
      additionalCharges: null,
      grandTotal: null,
    });
    setMatchedSupplier({
      matchedSupplierId: null,
      matchedSupplierName: null,
      confidence: 0,
      matchMethod: "unmatched",
    });
    setItems([]);
    setBulkGodown("");
    setBulkExpiryDate("");
    setValidation(null);
    setSelectedPartyId("");
    setPaymentType(isSalesMode ? "cash" : "credit");
  }, [isSalesMode]);

  useEffect(() => {
    if (!isOpen) resetModal();
  }, [isOpen, resetModal]);

  const focusPdfCell = (selector: string) => {
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(selector);
      if (el) {
        el.focus();
        if (el instanceof HTMLInputElement) {
          try {
            el.select();
          } catch {}
        }
      }
    }, 30);
  };

  const revalidateOnServer = useCallback(
    async (
      nextHeader: ExtractedInvoiceHeader,
      nextItems: MatchedInvoiceItem[],
      nextPartyId: string
    ) => {
      if (!sourceMeta && nextItems.length === 0) return;
      setIsValidating(true);
      try {
        const res = await fetch("/api/ai/invoices/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            header: nextHeader,
            matchedItems: nextItems,
            supplierId: !isSalesMode ? nextPartyId || undefined : undefined,
            defaultGodown: companyGodowns[0] || "CGD",
            sourceFileName: sourceMeta?.fileName,
            suppliersContext: suppliers.map((s) => ({
              id: s.id,
              name: s.name,
              gstNo: s.gstNo,
              phone: s.phone,
              address: s.address,
              currency: s.currency,
            })),
            entriesContext: entries.map((e) => ({
              id: e.id,
              type: e.type,
              partner: e.partner,
              invoiceNo: e.invoiceNo,
              supplierInvoiceNo: (e as any).supplierInvoiceNo,
              date: e.date,
            })),
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.validation) setValidation(data.validation);
          if (data.matchedSupplier) setMatchedSupplier(data.matchedSupplier);
        }
      } catch {
        // Ignore transient network errors during live revalidation
      } finally {
        setIsValidating(false);
      }
    },
    [companyGodowns, sourceMeta, suppliers, entries, isSalesMode]
  );

  const scheduleServerValidation = useCallback(
    (
      nextHeader: ExtractedInvoiceHeader,
      nextItems: MatchedInvoiceItem[],
      nextPartyId: string
    ) => {
      if (revalidateTimerRef.current) clearTimeout(revalidateTimerRef.current);
      revalidateTimerRef.current = setTimeout(() => {
        void revalidateOnServer(nextHeader, nextItems, nextPartyId);
      }, 550);
    },
    [revalidateOnServer]
  );

  const handleFileProcess = async (file: File) => {
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    const validExt = ["pdf", "jpg", "jpeg", "png"].includes(ext);
    if (!validExt && !ALLOWED_TYPES.has(file.type.toLowerCase())) {
      setStep("error");
      setErrorMsg("Unsupported file format. Please upload a PDF, JPG, JPEG, or PNG invoice.");
      return;
    }

    if (file.size === 0) {
      setStep("error");
      setErrorMsg("The selected file is empty.");
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setStep("error");
      setErrorMsg("File exceeds the 15 MB upload limit.");
      return;
    }

    setStep("extracting");
    setExtractStage(1);
    setErrorMsg("");

    try {
      let pageImages: string[] = [];
      if (ext === "pdf" || file.type === "application/pdf") {
        try {
          const scanPrep = await preparePdfPageImagesIfScanned(file);
          pageImages = scanPrep.pageImages;
        } catch {
          // Backend handles digital extraction & multimodal fallback directly
        }
      }

      setExtractStage(2);
      const formData = new FormData();
      formData.append("file", file);
      formData.append("defaultGodown", companyGodowns[0] || "CGD");
      if (pageImages.length > 0) {
        formData.append("pageImages", JSON.stringify(pageImages));
      }
      if (products.length > 0) {
        formData.append(
          "catalogueProducts",
          JSON.stringify(
            products.map((p) => ({
              id: p.id,
              name: p.name,
              category: p.category,
              unit: p.unit,
              buyPrice: p.buyPrice,
              sellPrice: p.sellPrice,
              gstPercent: p.gstPercent,
              isPerishable: p.isPerishable,
              expiryDays: p.expiryDays,
            }))
          )
        );
      }

      if (suppliers.length > 0) {
        formData.append(
          "suppliersContext",
          JSON.stringify(
            suppliers.map((s) => ({
              id: s.id,
              name: s.name,
              gstNo: s.gstNo,
              phone: s.phone,
              address: s.address,
              currency: s.currency,
            }))
          )
        );
      }
      if (entries.length > 0) {
        formData.append(
          "entriesContext",
          JSON.stringify(
            entries.map((e) => ({
              id: e.id,
              type: e.type,
              partner: e.partner,
              invoiceNo: e.invoiceNo,
              supplierInvoiceNo: (e as any).supplierInvoiceNo,
              date: e.date,
            }))
          )
        );
      }

      setExtractStage(3);
      const res = await fetch("/api/ai/invoices/extract", {
        method: "POST",
        body: formData,
      });

      const rawBody = await res.text().catch(() => "");
      let data: any = {};
      try {
        data = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        data = {};
      }
      if (!res.ok) {
        const proxyHint =
          !data?.error && [500, 502, 503, 504].includes(res.status)
            ? `Backend API server is unreachable or returned no JSON response (HTTP ${res.status}). Confirm the Express server on port 5000 and PostgreSQL are running.`
            : null;
        throw new Error(data?.error || proxyHint || `Extraction failed (HTTP ${res.status})`);
      }

      setExtractStage(4);
      setSourceMeta(data.source);
      const extractedHeader: ExtractedInvoiceHeader = data.extracted.header;
      setHeader(extractedHeader);
      setMatchedSupplier(data.matchedSupplier);

      if (isSalesMode) {
        const extractedCustLower = String(extractedHeader.customerName || "").trim().toLowerCase();
        const extractedGstLower = String(extractedHeader.customerGstin || "").trim().toLowerCase();
        const matchedCustomer =
          customers.find(
            (c) =>
              (extractedGstLower && String(c.gstNo || "").trim().toLowerCase() === extractedGstLower) ||
              (extractedCustLower && String(c.name || "").trim().toLowerCase() === extractedCustLower)
          ) ||
          customers.find(
            (c) =>
              extractedCustLower &&
              extractedCustLower.length >= 3 &&
              (String(c.name || "").toLowerCase().includes(extractedCustLower) ||
                extractedCustLower.includes(String(c.name || "").toLowerCase()))
          );
        setSelectedPartyId(matchedCustomer?.id || "");
      } else {
        setSelectedPartyId(data.matchedSupplier?.matchedSupplierId || "");
      }

      const defaultGdn = companyGodowns[0] || "CGD";
      setBulkGodown(defaultGdn);
      setBulkExpiryDate("");
      setItems(
        (data.matchedItems || []).map((it: MatchedInvoiceItem) => ({
          ...it,
          godown: it.godown || defaultGdn,
          expiryDate: it.expiryDate || null,
          packingType: it.packingType ?? defaultPackingFor(it.matchedProductId, it),
        }))
      );
      setValidation(data.validation || null);
      setStep("review");
      toast.success(`Extracted ${data.matchedItems?.length || 0} item(s) into ${docLabelInfo.title} format.`);
    } catch (err: any) {
      setStep("error");
      setErrorMsg(err?.message || "Failed to read and extract invoice.");
    }
  };

  const updateHeaderField = <K extends keyof ExtractedInvoiceHeader>(
    key: K,
    value: ExtractedInvoiceHeader[K]
  ) => {
    const next = { ...header, [key]: value };
    setHeader(next);
    // Only revalidate duplicate supplier invoice on the server when invoice number changes (debounced — 0ms input lag)
    if (!isSalesMode && key === "invoiceNumber") {
      scheduleServerValidation(next, items, selectedPartyId);
    }
  };

  const updateLineItem = (idx: number, patch: Partial<MatchedInvoiceItem>) => {
    const nextItems = items.map((it, i) => {
      if (i !== idx) return it;
      const updated: MatchedInvoiceItem = { ...it, ...patch };
      if (patch.matchedProductId !== undefined) {
        const prod = products.find((p) => p.id === patch.matchedProductId);
        updated.matchedProductName = prod ? prod.name : null;
        updated.isMatched = Boolean(prod);
        updated.matchMethod = prod ? "exact_name" : "unmatched";
        updated.confidence = prod ? 100 : 0;
        if (prod && !updated.unit) updated.unit = prod.unit;
        if (prod && (updated.gstPercent === null || updated.gstPercent === undefined) && prod.gstPercent !== undefined) {
          updated.gstPercent = Number(prod.gstPercent);
        }
        if (prod && (updated.unitPrice === null || updated.unitPrice === undefined)) {
          updated.unitPrice = isSalesMode ? Number(prod.sellPrice || 0) : Number(prod.buyPrice || 0);
        }
        updated.packingType = defaultPackingFor(prod ? prod.id : null, updated);
      }

      if (
        patch.quantity !== undefined ||
        patch.unitPrice !== undefined ||
        patch.discount !== undefined ||
        patch.gstPercent !== undefined ||
        patch.matchedProductId !== undefined
      ) {
        const qty = Math.max(0, Number(updated.quantity ?? 0));
        const rate = Math.max(0, Number(updated.unitPrice ?? 0));
        const disc = Math.max(0, Number(updated.discount ?? 0));
        const taxable = Math.max(0, qty * rate - disc);
        const gstPct = Math.max(0, Number(updated.gstPercent ?? 0));
        const gstAmt = Number(((taxable * gstPct) / 100).toFixed(2));
        updated.gstAmount = gstAmt;
        updated.lineTotal = Number((taxable + gstAmt).toFixed(2));
      }
      return updated;
    });
    setItems(nextItems);
    // Clear stale line-level server validation errors immediately once user fixes qty/price
    if (validation?.errors?.length) {
      setValidation((prev) =>
        prev
          ? {
              ...prev,
              errors: prev.errors.filter(
                (err) => err.code !== "INVALID_UNIT_PRICE" && err.code !== "INVALID_QUANTITY"
              ),
            }
          : prev
      );
    }
  };

  const addBlankLineItem = () => {
    const firstProd = products[0] || null;
    const defaultGdn = bulkGodown || companyGodowns[0] || "CGD";
    const rate = firstProd ? (isSalesMode ? Number(firstProd.sellPrice || 0) : Number(firstProd.buyPrice || 0)) : 0;
    const gstPct = firstProd?.gstPercent !== undefined ? Number(firstProd.gstPercent) : 0;
    const gstAmt = Number(((rate * gstPct) / 100).toFixed(2));
    const newItem: MatchedInvoiceItem = {
      lineId: `pdf_manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      productName: firstProd?.name || null,
      sku: null,
      hsnCode: null,
      quantity: 1,
      unit: firstProd?.unit || "kg",
      unitPrice: rate,
      discount: 0,
      gstPercent: gstPct,
      gstAmount: gstAmt,
      lineTotal: Number((rate + gstAmt).toFixed(2)),
      matchedProductId: firstProd?.id || null,
      matchedProductName: firstProd?.name || null,
      confidence: firstProd ? 100 : 0,
      matchMethod: firstProd ? "exact_name" : "unmatched",
      isMatched: Boolean(firstProd),
      candidateMatches: [],
      godown: defaultGdn,
      packingType: defaultPackingFor(firstProd?.id || null),
      expiryDate: bulkExpiryDate || null,
    };
    const nextItems = [...items, newItem];
    setItems(nextItems);
    if (step === "upload") setStep("review");
  };

  const removeLineItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleExtractFromPastedText = async (
    rawText: string,
    opts?: { autoLoadIfAllMatched?: boolean }
  ) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      toast.error(`Paste ${docLabelInfo.title} text first.`);
      return;
    }

    const parsed = parseSalesOrderSlipText(trimmed);
    let extractedLines = parsed.items;

    if (extractedLines.length === 0) {
      const controller = new AbortController();
      const tId = setTimeout(() => controller.abort(), 6500);
      try {
        const res = await fetch("/api/ai/scan-order-slip", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: trimmed }),
          signal: controller.signal,
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.items) && data.items.length > 0) {
            extractedLines = data.items;
            if (!parsed.customerName && data.customerName) parsed.customerName = data.customerName;
            if (!parsed.invoiceNo && data.invoiceNo) parsed.invoiceNo = data.invoiceNo;
            if (!parsed.date && data.date) parsed.date = data.date;
            if (!parsed.paymentType && data.paymentType) {
              parsed.paymentType = normalizeSlipPaymentType(data.paymentType);
            }
          }
        }
      } catch {
        // Local fallback already checked
      } finally {
        clearTimeout(tId);
      }
    }

    if (extractedLines.length === 0) {
      toast.error("Could not find product lines in the pasted text. Check the format or put each item on its own line.");
      return;
    }

    const defaultGdn = bulkGodown || companyGodowns[0] || "CGD";
    const nextDate = normalizeSlipDateToIso(parsed.date) || header.invoiceDate || new Date().toISOString().split("T")[0];
    const nextPay = normalizeSlipPaymentType(parsed.paymentType) || paymentType;
    setPaymentType(nextPay);

    let nextPartyId = selectedPartyId;
    if (isSalesMode) {
      const matchedCust = matchCustomerInSalesDirectory(
        {
          customerName: parsed.customerName,
          customerPhone: parsed.customerPhone,
          customerGstin: parsed.customerGstin,
        },
        customers
      );
      if (matchedCust) nextPartyId = matchedCust.id;
    } else if (parsed.customerName) {
      const lower = parsed.customerName.trim().toLowerCase();
      const matchedSup =
        suppliers.find((s) => s && s.name.trim().toLowerCase() === lower) ||
        suppliers.find((s) => s && (s.name.toLowerCase().includes(lower) || lower.includes(s.name.toLowerCase())));
      if (matchedSup) {
        nextPartyId = matchedSup.id;
        setMatchedSupplier({
          matchedSupplierId: matchedSup.id,
          matchedSupplierName: matchedSup.name,
          confidence: 95,
          matchMethod: "text_match",
        });
      }
    }
    setSelectedPartyId(nextPartyId);

    const nextHeader: ExtractedInvoiceHeader = {
      ...header,
      invoiceNumber: parsed.invoiceNo || parsed.reference || header.invoiceNumber,
      invoiceDate: nextDate,
      customerName: isSalesMode ? parsed.customerName || header.customerName : header.customerName,
      customerGstin: isSalesMode ? parsed.customerGstin || header.customerGstin : header.customerGstin,
      supplierName: !isSalesMode ? parsed.customerName || header.supplierName : header.supplierName,
      supplierGstin: !isSalesMode ? parsed.customerGstin || header.supplierGstin : header.supplierGstin,
      billingAddress: parsed.customerAddress || header.billingAddress,
      subtotal: parsed.subTotal ?? header.subtotal,
      grandTotal: parsed.grandTotal ?? header.grandTotal,
    };
    setHeader(nextHeader);

    const mappedRows: MatchedInvoiceItem[] = extractedLines.map((line, i) => {
      const { product, matchedPackingType, confidence } = matchProductInSalesCatalog(
        line.rawName,
        products
      );
      const qty = Math.max(0.001, Number(line.quantity) || 1);
      const rate =
        Number(line.rate) > 0
          ? Number(line.rate)
          : line.totalRate && qty > 0
          ? Number((Number(line.totalRate) / qty).toFixed(2))
          : product
          ? isSalesMode
            ? Number(product.sellPrice || 0)
            : Number(product.buyPrice || 0)
          : 0;
      const gstPct =
        line.gstPercent !== undefined && line.gstPercent !== null
          ? Math.max(0, Number(line.gstPercent))
          : product?.gstPercent !== undefined
          ? Math.max(0, Number(product.gstPercent))
          : 0;
      const taxable = Number((qty * rate).toFixed(2));
      const gstAmt =
        line.gstAmount !== undefined && line.gstAmount !== null
          ? Number(line.gstAmount)
          : Number(((taxable * gstPct) / 100).toFixed(2));
      const lineTotal = Number((taxable + gstAmt).toFixed(2));
      const matchedGodown = line.godown
        ? companyGodowns.find((g) => g.toUpperCase() === String(line.godown).toUpperCase())
        : undefined;

      return {
        lineId: `pdf_txt_${Date.now()}_${i}`,
        productName: line.rawName,
        sku: null,
        hsnCode: null,
        quantity: qty,
        unit: product?.unit || line.unit || "kg",
        unitPrice: rate,
        discount: 0,
        gstPercent: gstPct,
        gstAmount: gstAmt,
        lineTotal,
        matchedProductId: product?.id || null,
        matchedProductName: product?.name || null,
        confidence: product ? confidence : 0,
        matchMethod: product ? "exact_name" : "unmatched",
        isMatched: Boolean(product),
        candidateMatches: [],
        godown: matchedGodown || defaultGdn,
        packingType:
          line.packingType ||
          matchedPackingType ||
          defaultPackingFor(product?.id || null, { productName: line.rawName, unit: line.unit }),
        expiryDate: normalizeSlipDateToIso(line.expiryDate) || bulkExpiryDate || null,
      };
    });

    setItems(mappedRows);
    setValidation(null);
    setStep("review");
    setPasteBoxCollapsed(true);

    const firstUnmatched = mappedRows.findIndex((r) => !r.matchedProductId);
    if (opts?.autoLoadIfAllMatched && firstUnmatched === -1) {
      const readyItems: InvoiceItem[] = mappedRows.map((it) => {
        const prod = products.find((p) => p && p.id === it.matchedProductId);
        const calc = computePdfLineAmounts(it);
        return {
          productId: it.matchedProductId!,
          productName: prod?.name || it.matchedProductName || it.productName || "Product",
          godown: (it.godown || defaultGdn) as Godown,
          quantity: Number(it.quantity || 1),
          unit: it.unit || prod?.unit || "kg",
          packingType: it.packingType || undefined,
          pricePerUnit: Number(it.unitPrice || 0),
          discount: 0,
          gstPercent: Number(it.gstPercent || 0),
          gstAmount: calc.gstAmt,
          subTotal: calc.taxable,
          grandTotal: calc.grandTotal,
          expiryDate: it.expiryDate || undefined,
        };
      });
      const chosenSup = !isSalesMode ? suppliers.find((s) => s.id === nextPartyId) : undefined;
      const chosenCust = isSalesMode ? customers.find((c) => c.id === nextPartyId) : undefined;
      onApplyToCart({
        customerId: isSalesMode ? chosenCust?.id : undefined,
        supplierId: !isSalesMode ? chosenSup?.id : undefined,
        partyName: isSalesMode
          ? chosenCust?.name || nextHeader.customerName || ""
          : chosenSup?.name || nextHeader.supplierName || "",
        supplierGstin: nextHeader.supplierGstin,
        supplierInvoiceNo: nextHeader.invoiceNumber,
        date: nextHeader.invoiceDate || new Date().toISOString().split("T")[0],
        dueDate: nextPay === "credit" ? dueDate : undefined,
        paymentType: nextPay,
        currency: activeCurrency,
        notes: nextHeader.invoiceNumber ? `${isSalesMode ? "Ref Inv" : "Supplier Inv"} #${nextHeader.invoiceNumber}` : "",
        transactionType: mode,
        items: readyItems,
      });
      return;
    }

    if (firstUnmatched >= 0) {
      focusPdfCell(`[data-pdf-product-row="${firstUnmatched}"]`);
    } else {
      focusPdfCell(`[data-pdf-confirm-btn="true"]`);
    }

    toast.success(
      `Extracted ${mappedRows.length} item${mappedRows.length === 1 ? "" : "s"} into ${docLabelInfo.title} format${
        firstUnmatched >= 0 ? " — select highlighted product(s)." : " — press Ctrl+Enter to load."
      }`
    );
  };

  const handlePasteClipboardText = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        toast.info("Press Ctrl+V inside the text box to paste.");
        pasteTextAreaRef.current?.focus();
        return;
      }
      const clip = (await navigator.clipboard.readText())?.trim();
      if (!clip) {
        toast.info("Clipboard is empty.");
        return;
      }
      setPastedText(clip);
      await handleExtractFromPastedText(clip);
    } catch {
      toast.info("Click inside the text box and press Ctrl+V.");
      pasteTextAreaRef.current?.focus();
    }
  };

  const applyGodownToAllLines = (nextGodown: string) => {
    setBulkGodown(nextGodown);
    if (!nextGodown) return;
    const nextItems = items.map((it) => ({ ...it, godown: nextGodown }));
    setItems(nextItems);
    toast.success(`Applied ${getGodownDisplayName(activeCompanyId, nextGodown)} to all ${nextItems.length} item(s).`);
  };

  const applyExpiryToAllLines = (nextExpiry: string) => {
    setBulkExpiryDate(nextExpiry);
    const nextItems = items.map((it) => ({ ...it, expiryDate: nextExpiry || null }));
    setItems(nextItems);
    if (nextExpiry) {
      toast.success(`Applied expiry date to all ${nextItems.length} item(s).`);
    }
  };

  const unmatchedCount = useMemo(() => items.filter((it) => !it.matchedProductId).length, [items]);
  const invalidQtyOrPriceCount = useMemo(
    () =>
      items.filter(
        (it) => it.quantity === null || it.quantity <= 0 || it.unitPrice === null || it.unitPrice < 0
      ).length,
    [items]
  );

  const liveTotals = useMemo(() => {
    let totalRate = 0;
    let totalGst = 0;
    let grandTotal = 0;
    for (const it of items) {
      const calc = computePdfLineAmounts(it);
      totalRate += calc.taxable;
      totalGst += calc.gstAmt;
      grandTotal += calc.grandTotal;
    }
    return {
      totalRate: Number(totalRate.toFixed(2)),
      totalGst: Number(totalGst.toFixed(2)),
      grandTotal: Number(grandTotal.toFixed(2)),
    };
  }, [items]);

  const hasAnyLineDiscount = useMemo(() => items.some((it) => Number(it.discount || 0) > 0), [items]);
  const activeCurrency = String(header.currency || "MVR").trim().toUpperCase() || "MVR";
  const currencyPrefix = activeCurrency === "USD" ? "$" : activeCurrency === "EUR" ? "€" : activeCurrency === "INR" ? "₹" : `${activeCurrency} `;

  const selectedPartyObj = useMemo(() => {
    if (isSalesMode) {
      return customers.find((c) => c && c.id === selectedPartyId) || null;
    }
    return suppliers.find((s) => s && s.id === selectedPartyId) || null;
  }, [isSalesMode, customers, suppliers, selectedPartyId]);

  const handleAutoFillCart = () => {
    if (items.length === 0) {
      toast.error(`No invoice line items available to load into ${docLabelInfo.title}.`);
      return;
    }
    if (unmatchedCount > 0) {
      toast.error(
        `${unmatchedCount} product line(s) are unmatched. Select a product from the catalogue dropdown or remove them first.`
      );
      return;
    }
    if (invalidQtyOrPriceCount > 0) {
      toast.error("Fix invalid quantities or unit prices before loading into the invoice.");
      return;
    }
    if (validation?.hasDuplicates) {
      toast.error(
        `Duplicate supplier invoice "${header.invoiceNumber}" already exists. Resolve before loading into cart.`
      );
      return;
    }

    const mappedItems: InvoiceItem[] = items.map((it) => {
      const qty = Number(it.quantity || 0);
      const rate = Number(it.unitPrice || 0);
      const discount = Math.max(0, Number(it.discount || 0));
      const taxable = Math.max(0, qty * rate - discount);
      const gstPercent = Number(it.gstPercent ?? 0);
      const gstAmount =
        it.gstAmount !== null && it.gstAmount !== undefined
          ? Number(it.gstAmount)
          : Number(((taxable * gstPercent) / 100).toFixed(2));
      const grandTotal =
        it.lineTotal !== null && it.lineTotal !== undefined && it.lineTotal > 0
          ? Number(it.lineTotal)
          : Number((taxable + gstAmount).toFixed(2));

      const matchedProd = products.find((p) => p && p.id === it.matchedProductId);
      return {
        productId: it.matchedProductId!,
        productName: matchedProd?.name || it.matchedProductName || it.productName || "Product",
        godown: (it.godown || companyGodowns[0] || "CGD") as Godown,
        quantity: qty,
        unit: it.unit || matchedProd?.unit || "kg",
        packingType: it.packingType || undefined,
        pricePerUnit: rate,
        discount,
        gstPercent,
        gstAmount,
        subTotal: Number(taxable.toFixed(2)),
        grandTotal,
        sku: it.sku,
        hsnCode: it.hsnCode,
        expiryDate: it.expiryDate || undefined,
      };
    });

    const chosenSupplier = !isSalesMode ? suppliers.find((s) => s.id === selectedPartyId) : undefined;
    const chosenCustomer = isSalesMode
      ? customers.find((c) => c.id === selectedPartyId) ||
        customers.find(
          (c) => header.customerName && c.name.toLowerCase() === header.customerName.toLowerCase()
        )
      : undefined;

    const partyName = isSalesMode
      ? chosenCustomer?.name || header.customerName || ""
      : chosenSupplier?.name || header.supplierName || "";

    const noteParts = [
      header.invoiceNumber ? `${isSalesMode ? "Ref Inv" : "Supplier Inv"} #${header.invoiceNumber}` : "",
      header.supplierGstin && !isSalesMode ? `GSTIN: ${header.supplierGstin}` : "",
      sourceMeta?.fileName ? `PDF: ${sourceMeta.fileName}` : "",
    ].filter(Boolean);

    onApplyToCart({
      customerId: isSalesMode ? chosenCustomer?.id : undefined,
      supplierId: !isSalesMode ? selectedPartyId || undefined : undefined,
      partyName,
      supplierGstin: header.supplierGstin,
      supplierInvoiceNo: header.invoiceNumber,
      date: header.invoiceDate || new Date().toISOString().split("T")[0],
      dueDate: paymentType === "credit" ? dueDate : undefined,
      paymentType,
      currency: activeCurrency,
      notes: noteParts.join(" | "),
      transactionType: mode,
      items: mappedItems,
      extractedTotals: {
        subtotal: header.subtotal ?? liveTotals.totalRate,
        cgst: header.cgst,
        sgst: header.sgst,
        igst: header.igst,
        discount: header.discount,
        additionalCharges: header.additionalCharges,
        grandTotal: header.grandTotal ?? liveTotals.grandTotal,
      },
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "Enter" || e.code === "NumpadEnter")) {
        e.preventDefault();
        if (inputMode === "text" && items.length === 0 && pastedText.trim()) {
          void handleExtractFromPastedText(pastedText);
        } else if (items.length > 0) {
          handleAutoFillCart();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  useEffect(() => {
    if (!isOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      const inPasteTextarea = Boolean(pasteTextAreaRef.current && activeEl === pasteTextAreaRef.current);
      const typingInOtherField =
        !inPasteTextarea &&
        Boolean(
          activeEl &&
            (activeEl.tagName === "INPUT" ||
              activeEl.tagName === "TEXTAREA" ||
              activeEl.tagName === "SELECT" ||
              activeEl.isContentEditable)
        );
      if (typingInOtherField) return;

      const plain = e.clipboardData?.getData("text/plain") || e.clipboardData?.getData("text") || "";

      // Prioritize pasted text when in Paste Text mode or focused in the paste textarea
      // (Excel/Word/Viber copy both text/plain and an image preview).
      if (inputMode === "text" || inPasteTextarea) {
        if (plain.trim()) {
          if (inPasteTextarea) return;
          e.preventDefault();
          setPasteBoxCollapsed(false);
          setPastedText(plain);
          void handleExtractFromPastedText(plain);
          return;
        }
      }

      const clipItems = e.clipboardData?.items;
      if (clipItems) {
        for (let i = 0; i < clipItems.length; i++) {
          const item = clipItems[i];
          if (item.type.startsWith("image/") || item.type === "application/pdf") {
            const file = item.getAsFile();
            if (file) {
              e.preventDefault();
              setInputMode("file");
              void handleFileProcess(file);
              return;
            }
          }
        }
      }

      if (plain.trim()) {
        e.preventDefault();
        setInputMode("text");
        setPasteBoxCollapsed(false);
        setPastedText(plain);
        void handleExtractFromPastedText(plain);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  if (!isOpen) return null;

  const hasIndianTaxBreakdown =
    Number(header.cgst || 0) > 0 ||
    Number(header.sgst || 0) > 0 ||
    Number(header.igst || 0) > 0 ||
    Number(header.additionalCharges || 0) > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`PDF Invoice Reader — ${docLabelInfo.title}`}
      className="fixed inset-0 z-[120] bg-[#0d1410]/75 flex items-center justify-center p-2 sm:p-3 overflow-y-auto overscroll-contain"
    >
      <div className="bg-card text-foreground border border-border rounded-lg w-full max-w-[97vw] xl:max-w-[1620px] h-[95dvh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 font-sans">
        {/* Top Modal Header */}
        <div className="px-4 sm:px-5 py-2 border-b border-border bg-secondary/30 flex flex-wrap items-center justify-between gap-2.5 flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-primary/15 border border-primary/25 flex items-center justify-center text-primary shrink-0">
              <FileText size={16} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold flex items-center gap-2 flex-wrap">
                <span>PDF Invoice Reader ({docLabelInfo.title} Pattern)</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-primary/15 text-primary border border-primary/25 uppercase font-bold">
                  {docLabelInfo.upper}
                </span>
                {sourceMeta && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-secondary text-muted-foreground border border-border uppercase font-mono">
                    {sourceMeta.fileName} · {sourceMeta.pageCount} pg
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-muted-foreground tabular-nums truncate">
                Upload PDF/Image or paste invoice text (press Enter to extract) — matches the exact {docLabelInfo.title} sheet
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Mode Switcher: Upload PDF/Image vs Paste Text */}
            <div className="inline-flex items-center bg-secondary/70 border border-border rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setInputMode("file")}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                  inputMode === "file"
                    ? "bg-card text-foreground shadow-xs border border-border/70"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Upload size={12} /> PDF / Image
              </button>
              <button
                type="button"
                onClick={() => {
                  setInputMode("text");
                  setPasteBoxCollapsed(false);
                  setTimeout(() => pasteTextAreaRef.current?.focus(), 40);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                  inputMode === "text"
                    ? "bg-card text-foreground shadow-xs border border-border/70"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <AlignLeft size={12} /> Paste Text
              </button>
            </div>
            {sourceMeta && (
              <label className="px-2.5 py-1.5 rounded-lg bg-card hover:bg-secondary border border-border text-xs font-bold text-foreground flex items-center gap-1.5 cursor-pointer transition-colors">
                <Upload size={13} className="text-primary" /> Replace PDF / Image
                <input
                  type="file"
                  accept=".pdf,application/pdf,image/jpeg,image/png"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFileProcess(f);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              title="Close (Esc)"
              aria-label="Close PDF Invoice Reader"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Main Workspace Body */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-2.5 sm:p-3 gap-2 bg-background">
          {/* Top Paste Text Ribbon (when Paste Text tab active) */}
          {inputMode === "text" && (step === "upload" || step === "review") && (
            <div className="bg-secondary/20 border border-border rounded-lg p-2.5 flex-shrink-0 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] tabular-nums font-bold text-foreground uppercase flex items-center gap-1.5">
                  <ClipboardPaste size={14} className="text-primary" /> PASTE {docLabelInfo.upper} TEXT
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handlePasteClipboardText()}
                    className="px-2.5 py-1 bg-card hover:bg-secondary border border-border rounded-md text-xs font-semibold text-foreground flex items-center gap-1.5 cursor-pointer"
                  >
                    <ClipboardPaste size={13} /> Paste Clipboard
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExtractFromPastedText(pastedText)}
                    disabled={!pastedText.trim()}
                    className="px-3 py-1 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white font-bold text-xs rounded-md shadow-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <SlidersHorizontal size={13} /> Extract into {docLabelInfo.title}{" "}
                    <span className="text-[9px] bg-[#0d1410]/20 px-1 py-0.2 rounded">[ENTER]</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExtractFromPastedText(pastedText, { autoLoadIfAllMatched: true })}
                    disabled={!pastedText.trim()}
                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-md shadow-xs flex items-center gap-1 cursor-pointer"
                  >
                    <CircleCheck size={13} /> Extract &amp; Load Now
                  </button>
                  {items.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPasteBoxCollapsed((prev) => !prev)}
                      className="px-2.5 py-1 bg-secondary hover:bg-secondary/80 border border-border rounded-md text-xs font-semibold text-foreground cursor-pointer"
                    >
                      {pasteBoxCollapsed ? "Show Pasted Text" : "Hide Paste Box"}
                    </button>
                  )}
                </div>
              </div>
              {!pasteBoxCollapsed && (
                <div className="space-y-1">
                  <textarea
                    ref={pasteTextAreaRef}
                    rows={items.length > 0 ? 3 : 4}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    onPaste={(e) => {
                      const pasted = e.clipboardData?.getData("text/plain") || e.clipboardData?.getData("text") || "";
                      if (!pasted.trim()) return;
                      e.preventDefault();
                      e.stopPropagation();
                      const el = e.currentTarget;
                      const start = typeof el.selectionStart === "number" ? el.selectionStart : pastedText.length;
                      const end = typeof el.selectionEnd === "number" ? el.selectionEnd : pastedText.length;
                      const isUpper =
                        typeof document !== "undefined" &&
                        document.documentElement.getAttribute("data-uppercase-mode") === "true";
                      const normalizedPaste = isUpper ? pasted.toUpperCase() : pasted;
                      const wasEmpty = !pastedText.trim();
                      const nextVal = `${pastedText.slice(0, start)}${normalizedPaste}${pastedText.slice(end)}`;
                      setPastedText(nextVal);
                      if (wasEmpty && nextVal.trim()) {
                        void handleExtractFromPastedText(nextVal);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (
                        (e.key === "Enter" || e.code === "NumpadEnter") &&
                        !e.shiftKey &&
                        !e.altKey
                      ) {
                        if (pastedText.trim()) {
                          e.preventDefault();
                          e.stopPropagation();
                          void handleExtractFromPastedText(pastedText);
                        }
                      }
                    }}
                    placeholder={getOrderSlipSamplePlaceholder(
                      transactionType === "quotation" ? "quotation" : "invoice"
                    )}
                    className="w-full p-2.5 border border-border rounded-lg bg-card text-foreground text-xs font-mono leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                  <div className="text-[10px] text-muted-foreground px-0.5">
                    Press <kbd className="font-mono bg-card border border-border px-1 rounded">Enter</kbd> to extract instantly ·{" "}
                    <kbd className="font-mono bg-card border border-border px-1 rounded">Shift+Enter</kbd> for new line
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Top Upload / Status Strip (when File mode active) */}
          {inputMode === "file" && step === "upload" && (
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFileProcess(f);
              }}
              className={`border-2 border-dashed rounded-lg px-5 py-4 cursor-pointer transition-all flex flex-col sm:flex-row items-center justify-between gap-3 flex-shrink-0 ${
                isDragging
                  ? "border-primary bg-primary/10"
                  : "border-primary/35 hover:border-primary bg-secondary/20 hover:bg-secondary/35"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-lg bg-primary/15 border border-primary/25 flex items-center justify-center text-primary shrink-0">
                  <Upload size={20} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-foreground">
                    Drop {isSalesMode ? "Customer" : "Supplier"} Invoice PDF or Image here, or click to upload
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    Supports Digital Multi-page PDFs, Scanned PDFs (OCR), JPG, JPEG, PNG (max 15 MB)
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-card border border-border text-[11px] font-semibold text-muted-foreground">
                  <FileText size={12} /> PDF
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-card border border-border text-[11px] font-semibold text-muted-foreground">
                  <ImageIcon size={12} /> JPG / PNG
                </span>
                <span className="px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold shadow-sm">
                  Browse File
                </span>
              </div>
              <input
                type="file"
                accept=".pdf,application/pdf,image/jpeg,image/png"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileProcess(f);
                  e.target.value = "";
                }}
              />
            </label>
          )}

          {step === "extracting" && (
            <div className="max-w-xl mx-auto my-8 bg-card border border-border rounded-lg p-6 space-y-4 tabular-nums text-xs shadow-sm">
              <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Loader2 size={18} className="animate-spin text-primary" />
                <span>Reading &amp; Extracting into {docLabelInfo.title} Format...</span>
              </div>
              {[
                { id: 1, label: "Validating file format & PDF pages" },
                { id: 2, label: "Reading document text and scanned pages" },
                { id: 3, label: "Extracting invoice items & matching catalogue products" },
                { id: 4, label: "Checking GST, line totals & duplicate invoices" },
              ].map((s) => {
                const done = extractStage > s.id;
                const active = extractStage === s.id;
                return (
                  <div
                    key={s.id}
                    className={`flex items-center gap-3 p-2.5 rounded-lg border ${
                      done
                        ? "bg-primary/10 border-primary/25 text-primary"
                        : active
                        ? "bg-primary/10 border-border text-primary font-bold"
                        : "bg-background/50 border-border text-muted-foreground"
                    }`}
                  >
                    {done ? (
                      <CircleCheck size={15} />
                    ) : active ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <span className="w-3.5 h-3.5 rounded-full border border-current inline-block" />
                    )}
                    <span>{s.label}</span>
                  </div>
                );
              })}
            </div>
          )}

          {step === "error" && (
            <div className="max-w-xl mx-auto my-6 space-y-4">
              <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs tabular-nums flex items-start gap-2.5">
                <AlertCircle size={18} className="shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold">Invoice Extraction Failed</div>
                  <div>{errorMsg}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={resetModal}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs tabular-nums font-bold flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw size={14} /> Upload Another File
              </button>
            </div>
          )}

          {/* INVOICE PATTERN WORKSPACE (shown immediately below upload bar AND during review!) */}
          {(step === "upload" || step === "review") && (
            <div className="flex flex-col flex-1 min-h-0 overflow-hidden gap-2.5 bg-card border border-border rounded-lg p-3 shadow-xs">
              {/* Validation Alerts (when reviewed) */}
              {step === "review" && validation && (
                <div className="space-y-1.5 flex-shrink-0">
                  {validation.errors.length > 0 && (
                    <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs space-y-1.5">
                      <div className="font-bold flex items-center gap-1.5">
                        <AlertCircle size={14} />
                        <span>
                          Please fix {friendlyErrors.length === 1 ? "this problem" : `these ${friendlyErrors.length} problems`} before loading into {docLabelInfo.title}
                        </span>
                      </div>
                      {friendlyErrors.map((fe, i) => (
                        <div key={i} className="pl-5 space-y-0.5">
                          <div className="font-bold">{fe.title}</div>
                          {fe.items.length > 0 && (
                            <div className="text-foreground/80">
                              {fe.items.slice(0, 6).map((it, k) => (
                                <span key={k} className="inline-block mr-2">• {it}</span>
                              ))}
                              {fe.items.length > 6 && (
                                <span className="text-muted-foreground">…and {fe.items.length - 6} more</span>
                              )}
                            </div>
                          )}
                          <div className="text-muted-foreground text-[11px]">{fe.help}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {currencyIssue && (
                    <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-xs flex items-start gap-2">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                      <span>{currencyIssue.message}</span>
                    </div>
                  )}

                  {validation.errors.length === 0 && !currencyIssue && (
                    <div className="px-3 py-2 rounded-lg bg-primary/10 border border-primary/25 text-primary text-xs tabular-nums flex items-center justify-between">
                      <span className="flex items-center gap-2 font-bold">
                        <ShieldCheck size={14} /> Totals, GST, and duplicate invoice checks passed.
                      </span>
                      {isValidating && <Loader2 size={14} className="animate-spin" />}
                    </div>
                  )}
                </div>
              )}

              {/* 1. COMPACT INVOICE HEADER RIBBON (Matches live Sales / Purchase Invoice 1:1) */}
              <div className="bg-secondary/25 border border-border rounded-lg p-2 space-y-1.5 flex-shrink-0">
                {/* Party Details (Left) + Invoice Metadata (Right) */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-end tabular-nums text-xs">
                  {/* Customer / Supplier Details (5 cols) */}
                  <div className="lg:col-span-5 min-w-0 space-y-0.5">
                    <label className="text-[10px] uppercase text-muted-foreground font-bold flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1">
                        <User size={11} className="text-primary shrink-0" />
                        {isSalesMode ? "CUSTOMER DETAILS" : "SUPPLIER DETAILS"}
                      </span>
                      {!isSalesMode && sourceMeta && (
                        <span className={matchedSupplier.matchedSupplierId ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600"}>
                          {matchedSupplier.matchedSupplierId
                            ? `${matchedSupplier.confidence}% matched`
                            : "Select created supplier"}
                        </span>
                      )}
                    </label>
                    {isSalesMode ? (
                      <Select
                        value={selectedPartyId}
                        onChange={(e) => {
                          setSelectedPartyId(e.target.value);
                          const cObj = customers.find((c) => c.id === e.target.value);
                          if (cObj) {
                            updateHeaderField("customerName", cObj.name);
                          }
                        }}
                        className="w-full h-8 px-2 rounded-lg bg-input-background border border-border text-xs font-bold"
                      >
                        <option value="">
                          {header.customerName ? `-- Extracted: ${header.customerName} --` : "-- Select Customer --"}
                        </option>
                        {customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} {c.phone ? `(${c.phone})` : ""}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Select
                        openOnlyOnType
                        value={selectedPartyId}
                        onChange={(e) => {
                          setSelectedPartyId(e.target.value);
                          scheduleServerValidation(header, items, e.target.value);
                        }}
                        className="w-full h-8 px-2 rounded-lg bg-input-background border border-border text-xs font-bold"
                      >
                        <option value="">
                          {header.supplierName ? `-- Extracted: ${header.supplierName} --` : "-- Select Supplier --"}
                        </option>
                        {suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} {s.gstNo ? `(${s.gstNo})` : ""}
                          </option>
                        ))}
                      </Select>
                    )}
                  </div>

                  {/* Invoice / Supplier Bill # (2 cols) */}
                  <div className="lg:col-span-2 min-w-0 space-y-0.5">
                    <label className="block text-[10px] uppercase text-muted-foreground font-bold">
                      {isSalesMode ? "BILL / REF #" : "SUPPLIER INV #"}
                    </label>
                    <input
                      type="text"
                      value={header.invoiceNumber || ""}
                      placeholder="Bill / Inv #..."
                      onChange={(e) => updateHeaderField("invoiceNumber", e.target.value || null)}
                      className="w-full h-8 px-2 rounded-lg bg-input-background border border-border text-xs font-bold"
                    />
                  </div>

                  {/* Date (2 cols) */}
                  <div className="lg:col-span-2 min-w-0 space-y-0.5">
                    <label className="block text-[10px] uppercase text-muted-foreground font-bold">
                      INVOICE DATE
                    </label>
                    <DDMMYYYYDateInput
                      allowClear
                      value={header.invoiceDate || ""}
                      onChange={(val) => updateHeaderField("invoiceDate", val || null)}
                      ariaLabel="Invoice Date"
                      className="w-full h-8 px-2 rounded-lg bg-input-background border border-border text-xs font-bold"
                    />
                  </div>

                  {/* Payment Mode (2 cols) */}
                  <div className="lg:col-span-2 min-w-0 space-y-0.5">
                    <label className="block text-[10px] uppercase text-muted-foreground font-bold">
                      PAYMENT MODE
                    </label>
                    <Select
                      openOnlyOnType={!isSalesMode}
                      value={paymentType}
                      onChange={(e) => setPaymentType(e.target.value as any)}
                      className="w-full h-8 px-2 rounded-lg bg-input-background border border-border text-xs font-bold"
                    >
                      <option value="cash">CASH</option>
                      <option value="credit">CREDIT</option>
                      <option value="transfer">TRANSFER</option>
                      <option value="card">CARD</option>
                    </Select>
                  </div>

                  {/* Currency (1 col) */}
                  <div className="lg:col-span-1 min-w-0 space-y-0.5">
                    <label className="block text-[10px] uppercase text-muted-foreground font-bold">
                      CURR
                    </label>
                    <Select
                      openOnlyOnType={!isSalesMode}
                      value={activeCurrency}
                      onChange={(e) => updateHeaderField("currency", e.target.value || "MVR")}
                      className="w-full h-8 px-1.5 rounded-lg bg-input-background border border-border text-xs font-bold"
                    >
                      <option value="MVR">MVR</option>
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="INR">INR</option>
                      {!["MVR", "USD", "EUR", "INR"].includes(activeCurrency) && (
                        <option value={activeCurrency}>{activeCurrency}</option>
                      )}
                    </Select>
                  </div>
                </div>

                {/* Partner Secondary Strip (only compact single row for GSTIN / Address / Due Date) */}
                {(paymentType === "credit" || header.customerGstin || header.supplierGstin || header.billingAddress || selectedPartyObj?.gstNo || selectedPartyObj?.address) && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1 border-t border-border/50 text-[11px] tabular-nums items-center">
                    <div className="sm:col-span-4 flex items-center gap-1.5 min-w-0">
                      <span className="text-[10px] uppercase font-bold text-muted-foreground shrink-0">GSTIN:</span>
                      <input
                        type="text"
                        value={
                          isSalesMode
                            ? header.customerGstin || selectedPartyObj?.gstNo || ""
                            : header.supplierGstin || selectedPartyObj?.gstNo || ""
                        }
                        placeholder="GSTIN / TIN (optional)"
                        onChange={(e) =>
                          updateHeaderField(
                            isSalesMode ? "customerGstin" : "supplierGstin",
                            e.target.value || null
                          )
                        }
                        className="flex-1 min-w-0 h-7 px-2 rounded bg-input-background/70 border border-border/70 text-xs font-medium"
                      />
                    </div>
                    <div className="sm:col-span-5 flex items-center gap-1.5 min-w-0">
                      <span className="text-[10px] uppercase font-bold text-muted-foreground shrink-0">Address:</span>
                      <input
                        type="text"
                        value={header.billingAddress || selectedPartyObj?.address || ""}
                        placeholder="Billing address (optional)"
                        onChange={(e) => updateHeaderField("billingAddress", e.target.value || null)}
                        className="flex-1 min-w-0 h-7 px-2 rounded bg-input-background/70 border border-border/70 text-xs font-medium"
                      />
                    </div>
                    {paymentType === "credit" ? (
                      <div className="sm:col-span-3 flex items-center gap-1.5 min-w-0">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground shrink-0">Due:</span>
                        <DDMMYYYYDateInput
                          allowClear
                          value={dueDate}
                          onChange={setDueDate}
                          ariaLabel="Credit Due Date"
                          className="w-full h-7 px-2 rounded bg-input-background/70 border border-border/70 text-xs font-semibold"
                        />
                      </div>
                    ) : (
                      <div className="sm:col-span-3 text-right text-[10px] text-muted-foreground truncate">
                        {selectedPartyObj?.phone ? `Phone: ${selectedPartyObj.phone}` : `${docLabelInfo.title} Sheet`}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 2. LINE ITEMS TOOLBAR (Bulk Godown, Bulk Expiry, Add Line) */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 flex-shrink-0">
                <div className="text-xs tabular-nums font-bold text-foreground flex items-center gap-2">
                  <CircleCheck size={14} className="text-primary" />
                  <span className="uppercase">{docLabelInfo.upper} LINE ITEMS ({items.length})</span>
                  {items.length > 0 && (
                    <span className={`text-[11px] font-semibold ${unmatchedCount > 0 ? "text-amber-600" : "text-emerald-600 dark:text-emerald-400"}`}>
                      · {items.length - unmatchedCount} matched{unmatchedCount > 0 ? `, ${unmatchedCount} select product` : ""}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[9.5px] uppercase font-bold text-muted-foreground whitespace-nowrap">
                      Godown:
                    </span>
                    <Select
                      openOnlyOnType={!isSalesMode}
                      value={bulkGodown || companyGodowns[0] || ""}
                      onChange={(e) => applyGodownToAllLines(e.target.value)}
                      className="px-2 py-1 border border-border rounded-lg bg-input-background text-foreground text-[11px] font-bold min-w-[115px]"
                    >
                      {companyGodowns.map((g) => (
                        <option key={g} value={g}>
                          {getGodownDisplayName(activeCompanyId, g)}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[9.5px] uppercase font-bold text-muted-foreground whitespace-nowrap">
                      Expiry:
                    </span>
                    <DDMMYYYYDateInput
                      allowClear
                      wrapperClassName="w-28"
                      value={bulkExpiryDate}
                      onChange={(val) => applyExpiryToAllLines(val)}
                      ariaLabel="Set Expiry Date for all extracted items"
                      className="w-full px-1.5 py-1 border border-border rounded-lg bg-input-background text-foreground text-[11px] tabular-nums font-bold"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={addBlankLineItem}
                    className="px-2.5 py-1 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer"
                  >
                    <Plus size={14} /> Add Line
                  </button>
                </div>
              </div>

              {/* 3. WIDESCREEN INVOICE LINE ITEMS TABLE (EXACT INVOICE COLUMN ORDER + EXTRA-WIDE PRODUCT SPACE) */}
              <div className="flex-1 min-h-0 overflow-auto border border-border rounded-lg bg-background shadow-inner">
                {items.length === 0 ? (
                  <div className="h-full min-h-[150px] flex flex-col items-center justify-center p-6 text-center text-muted-foreground space-y-1.5">
                    <SlidersHorizontal size={26} className="text-muted-foreground/50" />
                    <p className="text-xs font-semibold text-foreground">
                      {inputMode === "text"
                        ? `Paste ${docLabelInfo.title} text above and press Enter to extract instantly`
                        : `Upload a PDF / Image invoice above or switch to Paste Text`}
                    </p>
                    <p className="text-[11px] max-w-xl">
                      Exact {docLabelInfo.title} columns: # · Product Description · Packing · Godown · Qty · Rate · GST % · Expiry · Total ({activeCurrency}).
                    </p>
                  </div>
                ) : (
                  <table className="w-full text-left tabular-nums text-xs border-collapse font-sans">
                    <thead className="bg-secondary/95 sticky top-0 z-10 text-[10px] uppercase text-muted-foreground border-b border-border">
                      <tr>
                        <th className="px-2 py-2 text-center whitespace-nowrap w-12">#</th>
                        <th className="px-2 py-2 min-w-[340px] lg:min-w-[400px] xl:min-w-[460px] w-[38%]">PRODUCT DESCRIPTION</th>
                        <th className="px-2 py-2 text-center whitespace-nowrap min-w-[116px] w-32">PACKING</th>
                        <th className="px-2 py-2 text-center whitespace-nowrap min-w-[104px] w-28">GODOWN</th>
                        <th className="px-2 py-2 text-right whitespace-nowrap w-20">QTY</th>
                        <th className="px-2 py-2 text-right whitespace-nowrap w-24">RATE ({activeCurrency})</th>
                        {hasAnyLineDiscount && <th className="px-2 py-2 w-20 text-right">DISC</th>}
                        <th className="px-2 py-2 text-center whitespace-nowrap w-24">GST %</th>
                        <th className="px-2 py-2 text-center whitespace-nowrap min-w-[112px] w-28">EXPIRY</th>
                        <th className="px-2 py-2 text-right whitespace-nowrap min-w-[106px] w-28">TOTAL ({activeCurrency})</th>
                        <th className="px-2 py-2 text-center whitespace-nowrap w-10">ACTION</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {items.map((it, idx) => {
                        const rowUnmatched = !it.matchedProductId;
                        const calc = computePdfLineAmounts(it);
                        return (
                          <tr
                            key={it.lineId}
                            className={rowUnmatched ? "bg-amber-500/10" : "hover:bg-secondary/30 transition-colors"}
                          >
                            {/* # + Match Status */}
                            <td className="px-2 py-1.5 text-center align-top whitespace-nowrap">
                              <div className="flex flex-col items-center gap-0.5">
                                <span className="font-mono font-bold text-foreground">{idx + 1}</span>
                                {rowUnmatched ? (
                                  <span className="text-[8.5px] font-bold bg-amber-500/20 text-amber-600 dark:text-amber-300 px-1 rounded">
                                    Pick
                                  </span>
                                ) : (
                                  <span className="text-[8.5px] font-bold bg-primary/15 text-primary px-1 rounded inline-flex items-center gap-0.5" title={`${it.confidence}% matched`}>
                                    <CheckCheck size={9} />
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* PRODUCT DESCRIPTION (Extra-Wide Space!) */}
                            <td className="px-2 py-1.5 min-w-[340px] lg:min-w-[400px] xl:min-w-[460px] align-top">
                              <Select
                                openOnlyOnType={!isSalesMode}
                                data-pdf-product-row={idx}
                                value={it.matchedProductId || ""}
                                onChange={(e) => {
                                  updateLineItem(idx, { matchedProductId: e.target.value || null });
                                  if (e.target.value) {
                                    const nextUnmatched = items.findIndex(
                                      (other, i2) => i2 > idx && !other.matchedProductId
                                    );
                                    if (nextUnmatched >= 0) {
                                      focusPdfCell(`[data-pdf-product-row="${nextUnmatched}"]`);
                                    } else {
                                      focusPdfCell(`[data-pdf-qty-row="${idx}"]`);
                                    }
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if ((e.key === "Enter" || e.code === "NumpadEnter") && it.matchedProductId) {
                                    focusPdfCell(`[data-pdf-qty-row="${idx}"]`);
                                  }
                                }}
                                className={`w-full px-2.5 py-1.5 rounded-lg border text-xs bg-input-background font-bold ${
                                  rowUnmatched ? "border-amber-500 text-amber-600 dark:text-amber-300" : "border-border text-foreground"
                                }`}
                              >
                                <option value="">-- Select Catalogue Product --</option>
                                {it.candidateMatches?.length > 0 && (
                                  <optgroup label="Suggested Matches">
                                    {it.candidateMatches.map((cand) => (
                                      <option key={`cand-${cand.productId}`} value={cand.productId}>
                                        {cand.name} ({Math.round(cand.score * 100)}%)
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                                <optgroup label="All Catalogue Products">
                                  {products.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name} ({p.unit})
                                    </option>
                                  ))}
                                </optgroup>
                              </Select>
                              {it.productName &&
                                it.productName.toLowerCase().trim() !== (it.matchedProductName || "").toLowerCase().trim() && (
                                <div className="text-[10.5px] text-muted-foreground mt-0.5 pl-0.5 whitespace-normal break-words leading-snug">
                                  PDF: <span className="font-semibold text-foreground/85">{it.productName}</span>
                                  {it.sku && <span className="ml-1.5 px-1 py-0.2 rounded bg-secondary text-[9.5px]">SKU: {it.sku}</span>}
                                  {it.hsnCode && <span className="ml-1 px-1 py-0.2 rounded bg-secondary text-[9.5px]">HSN: {it.hsnCode}</span>}
                                </div>
                              )}
                            </td>

                            {/* PACKING (Matches exact Invoice order right after Product!) */}
                            <td className="px-2 py-1.5 align-top">
                              <Select
                                openOnlyOnType={!isSalesMode}
                                value={it.packingType || ""}
                                onChange={(e) => updateLineItem(idx, { packingType: e.target.value })}
                                className="w-full px-1.5 py-1.5 rounded-lg border border-border bg-input-background text-xs font-semibold"
                              >
                                <option value="">-- Packing --</option>
                                {packingOptionsFor(it.matchedProductId, it.packingType).map((pt) => (
                                  <option key={pt} value={pt}>
                                    {pt}
                                  </option>
                                ))}
                              </Select>
                            </td>

                            {/* GODOWN (Matches exact Invoice order right after Packing!) */}
                            <td className="px-2 py-1.5 align-top">
                              <Select
                                openOnlyOnType={!isSalesMode}
                                value={it.godown || companyGodowns[0]}
                                onChange={(e) => updateLineItem(idx, { godown: e.target.value })}
                                className="w-full px-1.5 py-1.5 rounded-lg border border-border bg-secondary/40 text-xs font-bold"
                              >
                                {companyGodowns.map((g) => (
                                  <option key={g} value={g}>
                                    {getGodownDisplayName(activeCompanyId, g)}
                                  </option>
                                ))}
                              </Select>
                            </td>

                            {/* QTY */}
                            <td className="px-2 py-1.5 align-top">
                              <input
                                data-pdf-qty-row={idx}
                                type="number"
                                step="any"
                                value={it.quantity ?? ""}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) =>
                                  updateLineItem(idx, {
                                    quantity: e.target.value === "" ? null : Number(e.target.value),
                                  })
                                }
                                onKeyDown={(e) => {
                                  if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey) {
                                    e.preventDefault();
                                    focusPdfCell(`[data-pdf-rate-row="${idx}"]`);
                                  }
                                }}
                                className="w-full px-1.5 py-1.5 rounded-lg border border-border bg-input-background text-right font-mono text-xs font-bold"
                              />
                            </td>

                            {/* RATE */}
                            <td className="px-2 py-1.5 text-right align-top">
                              <input
                                data-pdf-rate-row={idx}
                                type="number"
                                step="0.01"
                                value={it.unitPrice ?? ""}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) =>
                                  updateLineItem(idx, {
                                    unitPrice: e.target.value === "" ? null : Number(e.target.value),
                                  })
                                }
                                onKeyDown={(e) => {
                                  if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey) {
                                    e.preventDefault();
                                    if (idx + 1 < items.length) {
                                      focusPdfCell(`[data-pdf-qty-row="${idx + 1}"]`);
                                    } else {
                                      focusPdfCell(`[data-pdf-confirm-btn="true"]`);
                                    }
                                  }
                                }}
                                className="w-full px-1.5 py-1.5 rounded-lg border border-border bg-input-background text-right font-mono text-xs font-bold"
                              />
                            </td>

                            {/* Optional Discount column when present on extracted invoice */}
                            {hasAnyLineDiscount && (
                              <td className="px-2 py-1.5 text-right align-top">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={it.discount ?? ""}
                                  placeholder="0"
                                  onChange={(e) =>
                                    updateLineItem(idx, {
                                      discount: e.target.value === "" ? null : Number(e.target.value),
                                    })
                                  }
                                  className="w-16 px-1.5 py-1.5 rounded-lg border border-border bg-input-background text-right text-xs"
                                />
                              </td>
                            )}

                            {/* GST % (Matches exact Invoice GST % selector!) */}
                            <td className="px-2 py-1.5 text-center align-top">
                              <Select
                                openOnlyOnType={!isSalesMode}
                                aria-label={`GST % for ${it.productName || `line ${idx + 1}`}`}
                                value={String(Number(it.gstPercent ?? 0))}
                                onChange={(e) =>
                                  updateLineItem(idx, { gstPercent: Number(e.target.value) || 0 })
                                }
                                className="w-full px-1 py-1.5 rounded-lg border border-border bg-secondary/40 text-xs font-bold"
                              >
                                {Array.from(new Set([...GST_RATE_OPTIONS, Number(it.gstPercent ?? 0)]))
                                  .sort((a, b) => a - b)
                                  .map((r) => (
                                    <option key={r} value={String(r)}>
                                      {r}% GST
                                    </option>
                                  ))}
                              </Select>
                              {calc.gstAmt > 0 && (
                                <span className="block text-[9.5px] font-mono text-muted-foreground mt-0.5">
                                  +{fmtAmount(calc.gstAmt)}
                                </span>
                              )}
                            </td>

                            {/* EXPIRY */}
                            <td className="px-2 py-1.5 align-top">
                              <DDMMYYYYDateInput
                                allowClear
                                wrapperClassName="w-28"
                                value={it.expiryDate || ""}
                                onChange={(val) => updateLineItem(idx, { expiryDate: val || null })}
                                ariaLabel={`Expiry Date for ${it.productName || `line ${idx + 1}`}`}
                                className="w-full px-1.5 py-1.5 rounded-lg border border-border bg-secondary/40 text-xs tabular-nums font-semibold text-center"
                              />
                            </td>

                            {/* TOTAL (incl. GST matching live Invoice sheet!) */}
                            <td
                              className="px-2 py-2 text-right font-mono font-bold text-primary whitespace-nowrap align-top"
                              title={`Sub Total excl. GST: ${currencyPrefix}${fmtAmount(calc.taxable)} | GST: ${currencyPrefix}${fmtAmount(calc.gstAmt)}`}
                            >
                              {currencyPrefix}{fmtAmount(calc.grandTotal)}
                            </td>

                            {/* ACTION */}
                            <td className="px-2 py-1.5 text-center align-top">
                              <button
                                type="button"
                                onClick={() => removeLineItem(idx)}
                                className="p-1 text-red-500 hover:text-red-700 hover:bg-red-500/10 rounded cursor-pointer"
                                title="Remove line"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* 4. INVOICE TOTALS FOOTER (EXACT INVOICE PATTERN) */}
              <div className="bg-secondary/20 border border-border rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 flex-shrink-0 tabular-nums">
                <div className="flex flex-wrap items-center gap-4 sm:gap-6">
                  <div>
                    <span className="block text-[10px] text-muted-foreground uppercase font-bold">
                      Items
                    </span>
                    <span className="text-sm font-bold font-mono text-foreground">
                      {items.length} {items.length === 1 ? "Line" : "Lines"}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-muted-foreground uppercase font-bold">
                      Total Rate
                    </span>
                    <span className="text-sm font-bold font-mono text-foreground">
                      {currencyPrefix}{fmtAmount(liveTotals.totalRate)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-muted-foreground uppercase font-bold">
                      Total GST
                    </span>
                    <span className="text-sm font-bold font-mono text-foreground">
                      {currencyPrefix}{fmtAmount(liveTotals.totalGst)}
                    </span>
                  </div>
                  <div className="border-l border-border pl-4">
                    <span className="block text-[10px] text-muted-foreground uppercase font-bold">
                      Grand Total
                    </span>
                    <span className="text-base font-bold font-mono text-primary">
                      {currencyPrefix}{fmtAmount(liveTotals.grandTotal)}
                    </span>
                  </div>
                  {hasIndianTaxBreakdown && (
                    <div className="text-[10px] text-muted-foreground font-mono flex flex-wrap gap-2 border-l border-border pl-3">
                      {Number(header.cgst || 0) > 0 && <span>CGST: {fmtAmount(Number(header.cgst))}</span>}
                      {Number(header.sgst || 0) > 0 && <span>SGST: {fmtAmount(Number(header.sgst))}</span>}
                      {Number(header.igst || 0) > 0 && <span>IGST: {fmtAmount(Number(header.igst))}</span>}
                      {Number(header.additionalCharges || 0) > 0 && (
                        <span>Charges: {fmtAmount(Number(header.additionalCharges))}</span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg border border-border bg-secondary hover:bg-secondary/80 text-foreground text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-pdf-confirm-btn="true"
                    onClick={handleAutoFillCart}
                    disabled={
                      items.length === 0 ||
                      unmatchedCount > 0 ||
                      invalidQtyOrPriceCount > 0 ||
                      Boolean(validation?.hasDuplicates)
                    }
                    className="px-5 py-2 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold shadow flex items-center gap-2 cursor-pointer"
                  >
                    <CircleCheck size={15} /> CONFIRM &amp; LOAD TO {docLabelInfo.upper}{" "}
                    <span className="text-[9px] tabular-nums bg-[#0d1410]/20 px-1.5 py-0.5 rounded text-white">
                      [CTRL+ENTER]
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default AIPdfInvoiceModal;
