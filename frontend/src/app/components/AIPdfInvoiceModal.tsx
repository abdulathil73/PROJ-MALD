import { useState, useEffect, useMemo, useCallback } from "react";
import { AlertCircle, AlertTriangle, CircleCheck, FileText, Image as ImageIcon, Loader2, RefreshCw, ShieldCheck, SlidersHorizontal, Upload, X } from "lucide-react";
import { toast } from "sonner";
import type { Godown, Product, Customer, Supplier, InvoiceItem, StockEntry } from "../types";
import { getCompanyGodowns, getGodownDisplayName } from "../utils/appUtils";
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

function AIPdfInvoiceModal({
  isOpen,
  onClose,
  products = [],
  customers = [],
  suppliers = [],
  entries = [],
  activeCompanyId = "fb_evening",
  mode = "purchase",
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
  onApplyToCart: (data: PdfCartApplyPayload) => void;
}) {
  const [step, setStep] = useState<"upload" | "extracting" | "review" | "error">("upload");
  const [extractStage, setExtractStage] = useState<number>(0);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [isValidating, setIsValidating] = useState(false);

  const [sourceMeta, setSourceMeta] = useState<ExtractionSourceMeta | null>(null);
  const [header, setHeader] = useState<ExtractedInvoiceHeader>({
    invoiceNumber: null,
    invoiceDate: null,
    supplierName: null,
    supplierGstin: null,
    customerName: null,
    customerGstin: null,
    billingAddress: null,
    shippingAddress: null,
    currency: null,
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
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>("");
  const [paymentType, setPaymentType] = useState<"cash" | "card" | "transfer" | "credit">("credit");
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
    setStep("upload");
    setExtractStage(0);
    setErrorMsg("");
    setSourceMeta(null);
    setItems([]);
    setBulkGodown("");
    setBulkExpiryDate("");
    setValidation(null);
    setSelectedSupplierId("");
  }, []);

  useEffect(() => {
    if (!isOpen) resetModal();
  }, [isOpen, resetModal]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const revalidateOnServer = useCallback(
    async (
      nextHeader: ExtractedInvoiceHeader,
      nextItems: MatchedInvoiceItem[],
      nextSupplierId: string
    ) => {
      setIsValidating(true);
      try {
        const res = await fetch("/api/ai/invoices/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            header: nextHeader,
            matchedItems: nextItems,
            supplierId: nextSupplierId || undefined,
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
    [companyGodowns, sourceMeta?.fileName, suppliers, entries]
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
      setHeader(data.extracted.header);
      setMatchedSupplier(data.matchedSupplier);
      setSelectedSupplierId(data.matchedSupplier?.matchedSupplierId || "");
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
      toast.success(`Extracted ${data.matchedItems?.length || 0} item(s) from ${file.name}`);
    } catch (err: any) {
      setStep("error");
      setErrorMsg(err?.message || "Failed to read and extract supplier invoice.");
    }
  };

  const updateHeaderField = <K extends keyof ExtractedInvoiceHeader>(
    key: K,
    value: ExtractedInvoiceHeader[K]
  ) => {
    const next = { ...header, [key]: value };
    setHeader(next);
    void revalidateOnServer(next, items, selectedSupplierId);
  };

  const updateLineItem = (idx: number, patch: Partial<MatchedInvoiceItem>) => {
    const nextItems = items.map((it, i) => {
      if (i !== idx) return it;
      const updated = { ...it, ...patch };
      if (patch.matchedProductId !== undefined) {
        const prod = products.find((p) => p.id === patch.matchedProductId);
        updated.matchedProductName = prod ? prod.name : null;
        updated.isMatched = Boolean(prod);
        updated.matchMethod = prod ? "exact_name" : "unmatched";
        updated.confidence = prod ? 100 : 0;
        if (prod && !updated.unit) updated.unit = prod.unit;
        updated.packingType = defaultPackingFor(prod ? prod.id : null, updated);
      }
      return updated;
    });
    setItems(nextItems);
    void revalidateOnServer(header, nextItems, selectedSupplierId);
  };

  const removeLineItem = (idx: number) => {
    const nextItems = items.filter((_, i) => i !== idx);
    setItems(nextItems);
    void revalidateOnServer(header, nextItems, selectedSupplierId);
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

  const handleAutoFillPurchaseCart = () => {
    if (items.length === 0) {
      toast.error("No invoice line items available to add to Purchase Cart.");
      return;
    }
    if (unmatchedCount > 0) {
      toast.error(
        `${unmatchedCount} product line(s) are unmatched. Select a product from the catalogue dropdown or remove them first.`
      );
      return;
    }
    if (invalidQtyOrPriceCount > 0) {
      toast.error("Fix invalid quantities or unit prices before filling the Purchase Cart.");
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

      return {
        productId: it.matchedProductId!,
        godown: (it.godown || companyGodowns[0] || "CGD") as Godown,
        quantity: qty,
        unit: it.unit || "kg",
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

    const chosenSupplier = mode === "purchase" ? suppliers.find((s) => s.id === selectedSupplierId) : undefined;
    const chosenCustomer =
      mode === "sales"
        ? customers.find((c) => c.id === selectedSupplierId) ||
          customers.find(
            (c) => header.customerName && c.name.toLowerCase() === header.customerName.toLowerCase()
          )
        : undefined;
    const partyName =
      mode === "sales"
        ? chosenCustomer?.name || header.customerName || ""
        : chosenSupplier?.name || header.supplierName || "";
    const noteParts = [
      header.invoiceNumber ? `Supplier Inv #${header.invoiceNumber}` : "",
      header.supplierGstin ? `GSTIN: ${header.supplierGstin}` : "",
      sourceMeta?.fileName ? `PDF: ${sourceMeta.fileName}` : "",
    ].filter(Boolean);

    onApplyToCart({
      customerId: mode === "sales" ? chosenCustomer?.id : undefined,
      supplierId: mode === "purchase" ? selectedSupplierId || undefined : undefined,
      partyName,
      supplierGstin: header.supplierGstin,
      supplierInvoiceNo: header.invoiceNumber,
      date: header.invoiceDate || new Date().toISOString().split("T")[0],
      dueDate: paymentType === "credit" ? dueDate : undefined,
      paymentType,
      currency: header.currency || "MVR",
      notes: noteParts.join(" | "),
      transactionType: mode,
      items: mappedItems,
      extractedTotals: {
        subtotal: header.subtotal,
        cgst: header.cgst,
        sgst: header.sgst,
        igst: header.igst,
        discount: header.discount,
        additionalCharges: header.additionalCharges,
        grandTotal: header.grandTotal,
      },
    });
  };

  if (!isOpen) return null;

  const fmtNum = (val: number | null | undefined) =>
    val === null || val === undefined ? "—" : val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="fixed inset-0 z-[120] bg-[#0d1410]/75 flex items-center justify-center p-2.5 sm:p-6 overflow-y-auto overscroll-contain">
      <div className="bg-card text-foreground border border-border rounded-lg w-full max-w-6xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Top Modal Header */}
        <div className="px-5 py-3.5 border-b border-border bg-secondary/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-primary/15 border border-border flex items-center justify-center text-primary">
              <SlidersHorizontal size={18} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold font-mono flex items-center gap-2">
                <span>AI PDF Invoice Reader & Auto-Cart Filler</span>
                {sourceMeta && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/25 uppercase">
                    {sourceMeta.extractionMethod.replace("_", " ")} · {sourceMeta.pageCount} pg
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                Upload a supplier invoice PDF or image to populate line items
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
            title="Close (Esc)"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* STEP 1: UPLOAD */}
          {step === "upload" && (
            <div className="space-y-4">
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
                className={`border-2 border-dashed rounded-lg p-10 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-3 ${
                  isDragging
                    ? "border-border bg-primary/10"
                    : "border-border hover:border-border bg-secondary/20 hover:bg-secondary/35"
                }`}
              >
                <div className="w-14 h-14 rounded-lg bg-primary/15 border border-border flex items-center justify-center text-primary">
                  <Upload size={26} />
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-bold text-foreground">
                    Drop Supplier Invoice PDF or Image here, or click to browse
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    Supports Digital Multi-page PDFs, Scanned PDFs (OCR fallback), JPG, JPEG, PNG (max 15 MB)
                  </div>
                </div>
                <div className="flex items-center gap-3 text-[11px] tabular-nums text-muted-foreground pt-1">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-background border border-border">
                    <FileText size={12} /> PDF (Digital & Scanned)
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-background border border-border">
                    <ImageIcon size={12} /> JPG / JPEG / PNG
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
            </div>
          )}

          {/* STEP 2: PROCESSING */}
          {step === "extracting" && (
            <div className="max-w-xl mx-auto my-8 bg-secondary/20 border border-border rounded-lg p-6 space-y-4 tabular-nums text-xs">
              <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Loader2 size={18} className="animate-spin text-primary" />
                <span>Processing Supplier Invoice...</span>
              </div>
              {[
                { id: 1, label: "Validating file format & PDF pages" },
                { id: 2, label: "Reading document text and scanned pages" },
                { id: 3, label: "Extracting invoice items and matching catalogue" },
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

          {/* ERROR SCREEN */}
          {step === "error" && (
            <div className="max-w-xl mx-auto my-6 space-y-4">
              <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/30 text-red-500 text-xs tabular-nums flex items-start gap-2.5">
                <AlertCircle size={18} className="shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold">Invoice Extraction Failed</div>
                  <div>{errorMsg}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={resetModal}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs tabular-nums font-bold flex items-center gap-2"
              >
                <RefreshCw size={14} /> Upload Another File
              </button>
            </div>
          )}

          {/* STEPS 3–7: REVIEW, MATCH & VALIDATE */}
          {step === "review" && (
            <div className="space-y-4">
              {/* Validation Status Banner */}
              {validation && (
                <div className="space-y-2">
                  {validation.errors.length > 0 && (
                    <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs space-y-2.5">
                      <div className="font-bold flex items-center gap-1.5 text-[13px]">
                        <AlertCircle size={15} />
                        <span>Please fix {friendlyErrors.length === 1 ? "this problem" : `these ${friendlyErrors.length} problems`} before adding to the cart</span>
                      </div>
                      {friendlyErrors.map((fe, i) => (
                        <div key={i} className="pl-6 space-y-0.5">
                          <div className="font-bold">{fe.title}</div>
                          {fe.items.length > 0 && (
                            <div className="text-foreground/80">
                              {fe.items.slice(0, 6).map((it, k) => (
                                <span key={k} className="inline-block mr-2">• {it}</span>
                              ))}
                              {fe.items.length > 6 && <span className="text-muted-foreground">…and {fe.items.length - 6} more</span>}
                            </div>
                          )}
                          <div className="text-muted-foreground">{fe.help}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {currencyIssue && (
                    <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-xs flex items-start gap-2">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                      <span>{currencyIssue.message}</span>
                    </div>
                  )}

                  {validation.errors.length === 0 && !currencyIssue && (
                    <div className="p-3 rounded-lg bg-primary/10 border border-primary/25 text-primary text-xs tabular-nums flex items-center justify-between">
                      <span className="flex items-center gap-2 font-bold">
                        <ShieldCheck size={15} /> Totals, GST and duplicate checks passed.
                      </span>
                      {isValidating && <Loader2 size={14} className="animate-spin" />}
                    </div>
                  )}
                </div>
              )}

              {/* Step 3: Extracted Invoice Header */}
              <div className="bg-secondary/15 border border-border rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] tabular-nums font-bold text-muted-foreground">
                    Invoice Header & Supplier Details (Editable)
                  </span>
                  <button
                    type="button"
                    onClick={resetModal}
                    className="text-xs tabular-nums text-primary hover:underline flex items-center gap-1"
                  >
                    <RefreshCw size={12} /> Upload Different File
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums text-xs">
                  <div className="space-y-1 lg:col-span-2">
                    <label className="text-[10px] uppercase text-muted-foreground font-bold flex items-center justify-between">
                      <span>Matched Supplier</span>
                      <span className={matchedSupplier.matchedSupplierId ? "text-emerald-500" : "text-amber-500"}>
                        {matchedSupplier.matchedSupplierId
                          ? `${matchedSupplier.confidence}% (${matchedSupplier.matchMethod})`
                          : "Unmatched supplier"}
                      </span>
                    </label>
                    <Select
                      value={selectedSupplierId}
                      onChange={(e) => {
                        setSelectedSupplierId(e.target.value);
                        void revalidateOnServer(header, items, e.target.value);
                      }}
                      className="w-full p-2 rounded-lg bg-background border border-border text-xs font-semibold"
                    >
                      <option value="">-- Extracted: {header.supplierName || "Unknown Supplier"} --</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} {s.gstNo ? `(${s.gstNo})` : ""}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-muted-foreground font-bold">Invoice Number</label>
                    <input
                      type="text"
                      value={header.invoiceNumber || ""}
                      placeholder="null"
                      onChange={(e) => updateHeaderField("invoiceNumber", e.target.value || null)}
                      className="w-full p-2 rounded-lg bg-background border border-border text-xs font-bold"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-muted-foreground font-bold">Invoice Date</label>
                    <DDMMYYYYDateInput
                      allowClear
                      value={header.invoiceDate || ""}
                      onChange={(val) => updateHeaderField("invoiceDate", val || null)}
                      ariaLabel="Invoice Date"
                      className="w-full p-2 rounded-lg bg-background border border-border text-xs font-bold"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-muted-foreground font-bold">Supplier GSTIN</label>
                    <input
                      type="text"
                      value={header.supplierGstin || ""}
                      placeholder="null"
                      onChange={(e) => updateHeaderField("supplierGstin", e.target.value || null)}
                      className="w-full p-2 rounded-lg bg-background border border-border text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-muted-foreground font-bold">Customer Name</label>
                    <input
                      type="text"
                      value={header.customerName || ""}
                      placeholder="null"
                      onChange={(e) => updateHeaderField("customerName", e.target.value || null)}
                      className="w-full p-2 rounded-lg bg-background border border-border text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-muted-foreground font-bold">Customer GSTIN</label>
                    <input
                      type="text"
                      value={header.customerGstin || ""}
                      placeholder="null"
                      onChange={(e) => updateHeaderField("customerGstin", e.target.value || null)}
                      className="w-full p-2 rounded-lg bg-background border border-border text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-muted-foreground font-bold">Payment Mode</label>
                    <Select
                      value={paymentType}
                      onChange={(e) => setPaymentType(e.target.value as any)}
                      className="w-full p-2 rounded-lg bg-background border border-border text-xs font-bold"
                    >
                      <option value="credit">Credit</option>
                      <option value="cash">Cash</option>
                      <option value="transfer">Transfer</option>
                      <option value="card">Card</option>
                    </Select>
                  </div>

                  <div className="space-y-1 lg:col-span-2">
                    <label className="text-[10px] uppercase text-muted-foreground font-bold">Billing Address</label>
                    <input
                      type="text"
                      value={header.billingAddress || ""}
                      placeholder="null"
                      onChange={(e) => updateHeaderField("billingAddress", e.target.value || null)}
                      className="w-full p-2 rounded-lg bg-background border border-border text-xs"
                    />
                  </div>

                  <div className="space-y-1 lg:col-span-2">
                    <label className="text-[10px] uppercase text-muted-foreground font-bold">Shipping Address</label>
                    <input
                      type="text"
                      value={header.shippingAddress || ""}
                      placeholder="null"
                      onChange={(e) => updateHeaderField("shippingAddress", e.target.value || null)}
                      className="w-full p-2 rounded-lg bg-background border border-border text-xs"
                    />
                  </div>

                  {paymentType === "credit" && (
                    <div className="space-y-1">
                      <label className="text-[10px] uppercase text-muted-foreground font-bold">Credit Due Date</label>
                      <DDMMYYYYDateInput
                        allowClear
                        value={dueDate}
                        onChange={setDueDate}
                        ariaLabel="Credit Due Date"
                        className="w-full p-2 rounded-lg bg-background border border-border text-xs"
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-muted-foreground font-bold">Currency</label>
                    <input
                      type="text"
                      value={header.currency || ""}
                      placeholder="MVR / USD / EUR"
                      onChange={(e) => updateHeaderField("currency", e.target.value.toUpperCase() || null)}
                      className="w-full p-2 rounded-lg bg-background border border-border text-xs font-bold"
                    />
                  </div>
                </div>
              </div>

              {/* Steps 4 & 5: Extracted Items & Catalogue Matching */}
              <div className="bg-secondary/15 border border-border rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <span className="text-[11px] tabular-nums font-bold text-muted-foreground">
                    Extracted Line Items ({items.length}) ·{" "}
                    <span className={unmatchedCount > 0 ? "text-amber-500" : "text-emerald-500"}>
                      {items.length - unmatchedCount} matched, {unmatchedCount} unmatched
                    </span>
                  </span>

                  {/* Bulk Godown & Expiry Date assignment for all extracted rows */}
                  <div className="flex flex-wrap items-end gap-2.5 bg-background/80 border border-border rounded-lg px-3 py-2">
                    <div className="space-y-0.5">
                      <label className="block text-[9.5px] uppercase font-bold text-muted-foreground">
                        Set Godown (All Items)
                      </label>
                      <Select
                        value={bulkGodown || companyGodowns[0] || ""}
                        onChange={(e) => applyGodownToAllLines(e.target.value)}
                        className="p-1.5 rounded border border-border bg-background text-xs font-bold min-w-[135px]"
                      >
                        {companyGodowns.map((g) => (
                          <option key={g} value={g}>
                            {getGodownDisplayName(activeCompanyId, g)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-0.5">
                      <label className="block text-[9.5px] uppercase font-bold text-muted-foreground">
                        Set Expiry Date (All Items)
                      </label>
                      <DDMMYYYYDateInput
                        allowClear
                        wrapperClassName="w-36"
                        value={bulkExpiryDate}
                        onChange={(val) => applyExpiryToAllLines(val)}
                        ariaLabel="Set Expiry Date for all extracted items"
                        className="w-full p-1.5 rounded border border-border bg-background text-xs tabular-nums font-bold"
                      />
                    </div>
                  </div>
                </div>

                <div className="border border-border rounded-lg overflow-x-auto bg-background">
                  <table className="w-full text-left tabular-nums text-xs border-collapse">
                    <thead>
                      <tr className="bg-secondary/40 text-muted-foreground uppercase text-[10px] border-b border-border">
                        <th className="p-2.5">Extracted Product / SKU / HSN</th>
                        <th className="p-2.5">Catalogue Match</th>
                        <th className="p-2.5">Godown</th>
                        <th className="p-2.5">Expiry Date</th>
                        <th className="p-2.5">Packing Type</th>
                        <th className="p-2.5 text-right">Qty</th>
                        <th className="p-2.5">Unit</th>
                        <th className="p-2.5 text-right">Rate</th>
                        <th className="p-2.5 text-right">Disc</th>
                        <th className="p-2.5 text-right">GST %</th>
                        <th className="p-2.5 text-right">GST Amt</th>
                        <th className="p-2.5 text-right">Line Total</th>
                        <th className="p-2.5 text-center">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {items.map((it, idx) => {
                        const rowUnmatched = !it.matchedProductId;
                        return (
                          <tr
                            key={it.lineId}
                            className={rowUnmatched ? "bg-amber-500/10" : "hover:bg-secondary/15"}
                          >
                            <td className="p-2 min-w-[200px]">
                              <div className="font-bold text-foreground">{it.productName || "Unnamed Item"}</div>
                              <div className="flex flex-wrap gap-1.5 text-[10px] text-muted-foreground mt-0.5">
                                {it.sku && <span className="px-1.5 py-0.2 rounded bg-secondary">SKU: {it.sku}</span>}
                                {it.hsnCode && <span className="px-1.5 py-0.2 rounded bg-secondary">HSN: {it.hsnCode}</span>}
                                <span
                                  className={`px-1.5 py-0.2 rounded font-bold ${
                                    rowUnmatched
                                      ? "bg-amber-500/20 text-amber-500"
                                      : "bg-primary/15 text-primary"
                                  }`}
                                >
                                  {rowUnmatched
                                    ? `Unmatched (${it.confidence}%)`
                                    : `${it.confidence}% (${it.matchMethod})`}
                                </span>
                              </div>
                            </td>

                            <td className="p-2 min-w-[220px]">
                              <Select
                                value={it.matchedProductId || ""}
                                onChange={(e) =>
                                  updateLineItem(idx, { matchedProductId: e.target.value || null })
                                }
                                className={`w-full p-1.5 rounded border text-xs bg-background font-semibold ${
                                  rowUnmatched ? "border-amber-500 text-amber-500" : "border-border"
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
                            </td>

                            <td className="p-2 min-w-[130px]">
                              <Select
                                value={it.godown || companyGodowns[0]}
                                onChange={(e) => updateLineItem(idx, { godown: e.target.value })}
                                className="w-full p-1.5 rounded border border-border bg-background text-xs font-bold min-w-[120px]"
                              >
                                {companyGodowns.map((g) => (
                                  <option key={g} value={g}>
                                    {getGodownDisplayName(activeCompanyId, g)}
                                  </option>
                                ))}
                              </Select>
                            </td>

                            <td className="p-2 min-w-[135px]">
                              <DDMMYYYYDateInput
                                allowClear
                                wrapperClassName="w-32"
                                value={it.expiryDate || ""}
                                onChange={(val) => updateLineItem(idx, { expiryDate: val || null })}
                                ariaLabel={`Expiry Date for ${it.productName || `line ${idx + 1}`}`}
                                className="w-full p-1.5 rounded border border-border bg-background text-xs tabular-nums font-semibold"
                              />
                            </td>

                            <td className="p-2">
                              <Select
                                value={it.packingType || ""}
                                onChange={(e) => updateLineItem(idx, { packingType: e.target.value })}
                                className="p-1.5 rounded border border-border bg-background text-xs font-bold min-w-[110px]"
                              >
                                <option value="">-- Packing --</option>
                                {packingOptionsFor(it.matchedProductId, it.packingType).map((pt) => (
                                  <option key={pt} value={pt}>
                                    {pt}
                                  </option>
                                ))}
                              </Select>
                            </td>

                            <td className="p-2 text-right">
                              <input
                                type="number"
                                step="any"
                                value={it.quantity ?? ""}
                                onChange={(e) =>
                                  updateLineItem(idx, {
                                    quantity: e.target.value === "" ? null : Number(e.target.value),
                                  })
                                }
                                className="w-16 p-1 rounded border border-border bg-background text-right text-xs font-bold"
                              />
                            </td>

                            <td className="p-2">
                              <input
                                type="text"
                                value={it.unit || ""}
                                placeholder="unit"
                                onChange={(e) => updateLineItem(idx, { unit: e.target.value || null })}
                                className="w-16 p-1 rounded border border-border bg-background text-xs"
                              />
                            </td>

                            <td className="p-2 text-right">
                              <input
                                type="number"
                                step="0.01"
                                value={it.unitPrice ?? ""}
                                onChange={(e) =>
                                  updateLineItem(idx, {
                                    unitPrice: e.target.value === "" ? null : Number(e.target.value),
                                  })
                                }
                                className="w-20 p-1 rounded border border-border bg-background text-right text-xs font-bold"
                              />
                            </td>

                            <td className="p-2 text-right">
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
                                className="w-16 p-1 rounded border border-border bg-background text-right text-xs"
                              />
                            </td>

                            <td className="p-2 text-right">
                              <input
                                type="number"
                                step="0.01"
                                value={it.gstPercent ?? ""}
                                placeholder="0"
                                onChange={(e) =>
                                  updateLineItem(idx, {
                                    gstPercent: e.target.value === "" ? null : Number(e.target.value),
                                  })
                                }
                                className="w-16 p-1 rounded border border-border bg-background text-right text-xs"
                              />
                            </td>

                            <td className="p-2 text-right">
                              <input
                                type="number"
                                step="0.01"
                                value={it.gstAmount ?? ""}
                                placeholder="0"
                                onChange={(e) =>
                                  updateLineItem(idx, {
                                    gstAmount: e.target.value === "" ? null : Number(e.target.value),
                                  })
                                }
                                className="w-20 p-1 rounded border border-border bg-background text-right text-xs"
                              />
                            </td>

                            <td className="p-2 text-right">
                              <input
                                type="number"
                                step="0.01"
                                value={it.lineTotal ?? ""}
                                onChange={(e) =>
                                  updateLineItem(idx, {
                                    lineTotal: e.target.value === "" ? null : Number(e.target.value),
                                  })
                                }
                                className="w-24 p-1 rounded border border-border bg-background text-right text-xs font-bold"
                              />
                            </td>

                            <td className="p-2 text-center">
                              <button
                                type="button"
                                onClick={() => removeLineItem(idx)}
                                className="p-1 text-red-500 hover:bg-red-500/10 rounded"
                                title="Remove line"
                              >
                                <X size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Extracted Totals vs Computed Summary */}
              <div className="bg-secondary/20 border border-border rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 tabular-nums text-xs">
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase block">Subtotal</span>
                  <span className="font-bold">{fmtNum(header.subtotal)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase block">CGST</span>
                  <span className="font-bold">{fmtNum(header.cgst)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase block">SGST</span>
                  <span className="font-bold">{fmtNum(header.sgst)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase block">IGST</span>
                  <span className="font-bold">{fmtNum(header.igst)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase block">Discount</span>
                  <span className="font-bold">{fmtNum(header.discount)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase block">Add. Charges</span>
                  <span className="font-bold">{fmtNum(header.additionalCharges)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground uppercase block">Grand Total</span>
                  <span className="font-extrabold text-primary text-sm">
                    {header.currency || ""} {fmtNum(header.grandTotal ?? validation?.computed.computedGrandTotal)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {step === "review" && (
          <div className="px-5 py-3.5 border-t border-border bg-secondary/25 flex flex-wrap items-center justify-between gap-3 tabular-nums text-xs">
            <div className="text-muted-foreground">
              {validation ? (
                <span>
                  Computed Lines: {fmtNum(validation.computed.linesTaxableSum)} + Tax{" "}
                  {fmtNum(validation.computed.headerTaxSum || validation.computed.linesGstSum)} ={" "}
                  <strong className="text-foreground">{fmtNum(validation.computed.computedGrandTotal)}</strong>
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-border hover:bg-secondary text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAutoFillPurchaseCart}
                disabled={unmatchedCount > 0 || invalidQtyOrPriceCount > 0 || Boolean(validation?.hasDuplicates)}
                className="px-5 py-2 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold shadow flex items-center gap-2 cursor-pointer"
              >
                <CircleCheck size={14} /> Auto-Fill {mode === "sales" ? "Sales" : "Purchase"} Cart (Review & Save)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default AIPdfInvoiceModal;
