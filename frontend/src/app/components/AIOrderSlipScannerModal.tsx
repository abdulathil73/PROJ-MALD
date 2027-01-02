import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Upload,
  Image as ImageIcon,
  SlidersHorizontal,
  X,
  CircleCheck,
  AlertCircle,
  Plus,
  Trash2,
  ZoomIn,
  ZoomOut,
  RotateCw,
  RefreshCw,
  FileText,
  CheckCheck,
  HelpCircle,
  ClipboardPaste,
  AlignLeft,
  Lock,
  User,
} from "lucide-react";
import { toast } from "sonner";
import type { Customer, Product, StockEntry } from "../types";
import { formatPackedStock } from "../packingUtils";
import {
  computeProductGodownBatches,
  fmtAmount,
  getBestGodownForProduct,
  getCompanyGodowns,
  getExactPurchaseExpiryDate,
  getGodownDisplayName,
  getProductAllPackingTypes,
  getProductRecordedSellPrice,
} from "../utils/appUtils";
import {
  computeSalesOrderSlipTotals,
  getOrderSlipSamplePlaceholder,
  matchCustomerInSalesDirectory,
  normalizeSlipDateToIso,
  normalizeSlipPaymentType,
  parseSalesOrderSlipText,
  recalcOrderSlipLine,
  resolveOrderSlipItemToSalesFormat,
  type ResolvedOrderSlipItem,
  type SalesOrderSlipExtractedData,
  type SalesOrderSlipExtractedItem,
} from "../utils/orderSlipUtils";
import {
  divideSalesPriceBy108,
  formatDividedSalesPrice,
} from "../utils/salesPriceUtils";
import { isCashOnlyCustomerName } from "../utils/splitPaymentUtils";
import { preparePdfPageImagesIfScanned } from "../utils/pdfClientHelper";
import { DDMMYYYYDateInput } from "./SharedWidgets";
import { Select } from "./SearchableSelect";

export type { Product, Customer };
export type VerifiedItem = ResolvedOrderSlipItem;

export type OrderSlipDocumentMode = "billing" | "quotation";

export interface OrderSlipConfirmPayload {
  targetTransactionType?: OrderSlipDocumentMode;
  customer?: Customer;
  customerSearchName?: string;
  customerPhone?: string;
  salesPerson?: string;
  paymentType?: "cash" | "credit" | "transfer" | "card" | "online" | "cheque";
  date?: string;
  reference?: string;
  poNumber?: string;
  invoiceNo?: string;
  items: Array<{
    productId: string;
    productName: string;
    quantity: number;
    packingType: string;
    unit?: string;
    pricePerUnit: number;
    gstPercent: number;
    gstAmount: number;
    subTotal: number;
    grandTotal: number;
    godown?: string;
    expiryDate?: string;
    buyPrice?: number;
  }>;
}

interface AIOrderSlipScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: "image" | "text";
  transactionType?: "billing" | "quotation" | "delivery_note" | "credit_note" | "stock_transfer";
  users?: { id: string; employeeName?: string; username: string; role: string }[];
  products: Product[];
  customers: Customer[];
  entries?: StockEntry[];
  activeCompanyId: string;
  onConfirmAndLoadCart: (data: OrderSlipConfirmPayload) => void;
}

const GST_RATE_OPTIONS = [0, 5, 8, 12, 16, 18, 28];

export default function AIOrderSlipScannerModal({
  isOpen,
  onClose,
  initialTab = "image",
  transactionType = "billing",
  users = [],
  products = [],
  customers = [],
  entries = [],
  activeCompanyId,
  onConfirmAndLoadCart,
}: AIOrderSlipScannerModalProps) {
  const defaultDocMode: OrderSlipDocumentMode =
    transactionType === "quotation" ? "quotation" : "billing";

  const [activeTab, setActiveTab] = useState<"image" | "text">(initialTab);
  const [docMode, setDocMode] = useState<OrderSlipDocumentMode>(defaultDocMode);
  const [docModePinnedByUser, setDocModePinnedByUser] = useState(false);
  const [orderText, setOrderText] = useState<string>("");
  const [pasteBoxCollapsed, setPasteBoxCollapsed] = useState<boolean>(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [showSlipPreview, setShowSlipPreview] = useState<boolean>(true);
  const [uploadedFileName, setUploadedFileName] = useState<string>("");
  const [uploadedIsPdf, setUploadedIsPdf] = useState<boolean>(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgressMessage, setScanProgressMessage] = useState(
    "Reading order slip in Invoice / Quotation format..."
  );

  // Zoom & Rotation state (Photo / PDF tab)
  const [zoomLevel, setZoomLevel] = useState(1);
  const [rotation, setRotation] = useState(0);

  // Extracted Header Info (Exact Sales Invoice / Sales Quotation Pattern)
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [guestCustomerName, setGuestCustomerName] = useState<string>("");
  const [extractedCustomerAddress, setExtractedCustomerAddress] = useState<string>("");
  const [extractedCustomerPhone, setExtractedCustomerPhone] = useState<string>("");
  const [extractedCustomerGstin, setExtractedCustomerGstin] = useState<string>("");
  const [salesPerson, setSalesPerson] = useState<string>("");
  const [paymentType, setPaymentType] = useState<"cash" | "credit" | "transfer" | "card">("cash");
  const [reference, setReference] = useState<string>("");
  const [invoiceNo, setInvoiceNo] = useState<string>("");
  const [orderDate, setOrderDate] = useState<string>(new Date().toISOString().split("T")[0]);

  // Verified Items Array (Sales Invoice / Quotation columns)
  const [items, setItems] = useState<ResolvedOrderSlipItem[]>([]);

  const companyGodowns = useMemo(() => {
    const list = getCompanyGodowns(activeCompanyId);
    return list.length > 0 ? list : ["CGD"];
  }, [activeCompanyId]);
  const [bulkGodown, setBulkGodown] = useState<string>("");
  const [bulkExpiryDate, setBulkExpiryDate] = useState<string>("");

  const staffOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ name: string; role?: string }> = [];
    for (const u of users || []) {
      const n = String(u?.employeeName || u?.username || "").trim();
      if (!n || seen.has(n.toLowerCase())) continue;
      seen.add(n.toLowerCase());
      list.push({ name: n, role: u?.role });
    }
    const currentSp = salesPerson.trim();
    if (currentSp && !seen.has(currentSp.toLowerCase())) {
      list.unshift({ name: currentSp });
    }
    return list;
  }, [users, salesPerson]);

  const applyGodownToAll = (g: string) => {
    setBulkGodown(g);
    if (!g) return;
    setItems((prev) => prev.map((it) => ({ ...it, godown: g })));
  };

  const applyExpiryToAll = (exp: string) => {
    setBulkExpiryDate(exp);
    setItems((prev) => prev.map((it) => ({ ...it, expiryDate: exp })));
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const latestPasteHandlerRef = useRef<(e: ClipboardEvent) => void>(() => {});

  const selectedCustomerObj = useMemo(
    () => customers.find((c) => c && c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const resolvedPartnerName = selectedCustomerObj?.name || guestCustomerName.trim();
  const resolvedPartnerAddress = selectedCustomerObj?.address || extractedCustomerAddress;
  const resolvedPartnerPhone =
    selectedCustomerObj?.phone ||
    (selectedCustomerObj as any)?.viberNumber ||
    extractedCustomerPhone;
  const resolvedPartnerGstin = selectedCustomerObj?.gstNo || extractedCustomerGstin;
  const cashOnlyCustomer = isCashOnlyCustomerName(resolvedPartnerName);

  const docLabel = docMode === "quotation" ? "Sales Quotation" : "Tax Invoice";
  const docLabelUpper = docMode === "quotation" ? "SALES QUOTATION" : "TAX INVOICE";

  useEffect(() => {
    if (cashOnlyCustomer && paymentType === "credit") {
      setPaymentType("cash");
    }
  }, [cashOnlyCustomer, paymentType]);

  // Sync active tab & document mode whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setDocMode(transactionType === "quotation" ? "quotation" : "billing");
    setDocModePinnedByUser(false);
    setPasteBoxCollapsed(false);
    if (initialTab === "text") {
      const t = setTimeout(() => textAreaRef.current?.focus(), 60);
      return () => clearTimeout(t);
    }
  }, [isOpen, initialTab, transactionType]);

  const extractPlainTextFromClipboard = (cd: DataTransfer | null | undefined): string => {
    if (!cd) return "";
    const direct = cd.getData("text/plain") || cd.getData("text") || "";
    if (direct.trim()) return direct;
    const html = cd.getData("text/html") || "";
    if (html.trim() && typeof document !== "undefined") {
      try {
        const div = document.createElement("div");
        div.innerHTML = html
          .replace(/<\s*br\s*\/?>/gi, "\n")
          .replace(/<\/\s*(?:p|div|li|tr|h[1-6])\s*>/gi, "\n")
          .replace(/<\/\s*(?:td|th)\s*>/gi, "\t");
        const text = (div.textContent || div.innerText || "").trim();
        if (text) return text;
      } catch {}
    }
    return "";
  };

  // Focus and Paste Listener for Ctrl+V (supports plain text, Excel/Word/Viber rich text, images, and PDFs)
  latestPasteHandlerRef.current = (e: ClipboardEvent) => {
    if (!isOpen) return;
    const activeEl = document.activeElement as HTMLElement | null;
    const isInOrderTextarea = Boolean(textAreaRef.current && activeEl === textAreaRef.current);
    const isTypingInOtherField =
      !isInOrderTextarea &&
      Boolean(
        activeEl &&
          (activeEl.tagName === "INPUT" ||
            activeEl.tagName === "TEXTAREA" ||
            activeEl.tagName === "SELECT" ||
            activeEl.isContentEditable)
      );

    // Let normal editing inside other modal fields (customer search, rate, remarks, etc.) behave naturally
    if (isTypingInOtherField) return;

    const plainText = extractPlainTextFromClipboard(e.clipboardData);

    // When Paste Text tab is active or the order textarea is focused, ALWAYS prioritize text over
    // bitmap previews (Excel, Word, Viber, and WhatsApp attach BOTH text/plain AND image/png!).
    if (activeTab === "text" || isInOrderTextarea) {
      if (plainText.trim()) {
        if (isInOrderTextarea) {
          // Handled cleanly by the textarea's own onPaste handler (or native paste)
          return;
        }
        e.preventDefault();
        setPasteBoxCollapsed(false);
        setOrderText(plainText);
        void triggerTextScan(plainText);
        return;
      }
    }

    const clipboardItems = e.clipboardData?.items;
    if (clipboardItems) {
      for (let i = 0; i < clipboardItems.length; i++) {
        const item = clipboardItems[i];
        if (item.type.startsWith("image/") || item.type === "application/pdf") {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            setActiveTab("image");
            void processDocumentFile(file);
            toast.success("Order slip pasted from clipboard!");
            return;
          }
        }
      }
    }

    if (plainText.trim()) {
      e.preventDefault();
      setActiveTab("text");
      setPasteBoxCollapsed(false);
      setOrderText(plainText);
      void triggerTextScan(plainText);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onWindowPaste = (e: ClipboardEvent) => latestPasteHandlerRef.current(e);
    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
  }, [isOpen]);

  // Keyboard shortcuts: Escape to close, Ctrl+Enter to Extract (when awaiting text) or Confirm & Load to Invoice
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "Enter" || e.code === "NumpadEnter")) {
        e.preventDefault();
        if (activeTab === "text" && items.length === 0 && orderText.trim()) {
          void triggerTextScan(orderText);
        } else {
          handleConfirm();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isOpen,
    activeTab,
    orderText,
    items,
    selectedCustomerId,
    guestCustomerName,
    extractedCustomerPhone,
    salesPerson,
    paymentType,
    reference,
    invoiceNo,
    orderDate,
    docMode,
  ]);

  if (!isOpen) return null;

  const applyExtractedOrderData = (
    extractedLines: SalesOrderSlipExtractedItem[],
    meta: Omit<SalesOrderSlipExtractedData, "items">
  ) => {
    if (!docModePinnedByUser && meta.documentKind) {
      if (meta.documentKind === "quotation") setDocMode("quotation");
      else if (meta.documentKind === "invoice") setDocMode("billing");
    }

    const matchedCust = matchCustomerInSalesDirectory(
      {
        customerName: meta.customerName,
        customerPhone: meta.customerPhone,
        customerGstin: meta.customerGstin,
      },
      customers
    );

    if (matchedCust) {
      setSelectedCustomerId(matchedCust.id);
      setGuestCustomerName("");
    } else if (meta.customerName) {
      setSelectedCustomerId("");
      setGuestCustomerName(meta.customerName);
    }

    if (meta.customerAddress) setExtractedCustomerAddress(meta.customerAddress);
    if (meta.customerPhone) setExtractedCustomerPhone(meta.customerPhone);
    if (meta.customerGstin) setExtractedCustomerGstin(meta.customerGstin);
    if (meta.salesPerson) setSalesPerson(meta.salesPerson);

    const parsedDateIso = normalizeSlipDateToIso(meta.date);
    if (parsedDateIso) setOrderDate(parsedDateIso);

    if (meta.invoiceNo) setInvoiceNo(meta.invoiceNo);
    const refVal = (meta.reference || meta.poNumber || "").trim();
    if (refVal) setReference(refVal);

    const normalizedPay = normalizeSlipPaymentType(meta.paymentType);
    if (normalizedPay) {
      const targetName = matchedCust?.name || meta.customerName || "";
      setPaymentType(
        normalizedPay === "credit" && isCashOnlyCustomerName(targetName) ? "cash" : normalizedPay
      );
    }

    const verifiedList = extractedLines.map((it, idx) =>
      resolveOrderSlipItemToSalesFormat(it, idx, {
        products,
        entries,
        companyGodowns,
        activeCompanyId,
        bulkGodown,
        bulkExpiryDate,
      })
    );

    setItems(verifiedList);
    return verifiedList;
  };

  const runLocalTesseractOCR = async (base64Data: string): Promise<SalesOrderSlipExtractedData | null> => {
    setScanProgressMessage("Reading order slip text via OCR...");
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("eng");
      const ret = await worker.recognize(base64Data);
      await worker.terminate();

      const ocrText = ret.data.text || "";
      if (!ocrText.trim()) return null;
      return parseSalesOrderSlipText(ocrText);
    } catch (err) {
      console.error("Local OCR error:", err);
      return null;
    }
  };

  const focusTableCell = (selector: string) => {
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

  const triggerTextScan = async (
    rawText: string,
    opts?: { forceAI?: boolean; autoLoadIfAllMatched?: boolean }
  ) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      toast.error(`Please paste or type an order slip / ${docLabel} text first.`);
      return;
    }

    setIsScanning(true);
    setScanProgressMessage(`Extracting ${docLabel} fields from pasted text...`);

    const localParsed = parseSalesOrderSlipText(trimmed);
    let extractedLines: SalesOrderSlipExtractedItem[] = [];
    const meta: Omit<SalesOrderSlipExtractedData, "items"> = {
      documentKind: localParsed.documentKind,
      hasStructuredInvoiceRows: localParsed.hasStructuredInvoiceRows,
      customerName: localParsed.customerName,
      customerAddress: localParsed.customerAddress,
      customerPhone: localParsed.customerPhone,
      customerGstin: localParsed.customerGstin,
      invoiceNo: localParsed.invoiceNo,
      date: localParsed.date,
      reference: localParsed.reference,
      poNumber: localParsed.poNumber,
      salesPerson: localParsed.salesPerson,
      paymentType: localParsed.paymentType,
      subTotal: localParsed.subTotal,
      totalGst: localParsed.totalGst,
      grandTotal: localParsed.grandTotal,
    };

    // Instant deterministic path (<10ms): whenever local parsing extracts items cleanly
    // (structured invoice/quotation/Viber rows OR WhatsApp/order lines), apply immediately without waiting on slow AI round-trips!
    if (!opts?.forceAI && localParsed.items.length > 0) {
      extractedLines = localParsed.items;
    } else {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6500);
      try {
        const res = await fetch("/api/ai/scan-order-slip", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: trimmed }),
          signal: controller.signal,
        });

        if (res.ok) {
          const data = await res.json();
          if (data.customerName) meta.customerName = data.customerName;
          if (data.customerAddress) meta.customerAddress = data.customerAddress;
          if (data.customerPhone) meta.customerPhone = data.customerPhone;
          if (data.customerGstin) meta.customerGstin = data.customerGstin;
          if (data.invoiceNo) meta.invoiceNo = data.invoiceNo;
          if (data.date) meta.date = data.date;
          if (data.salesPerson) meta.salesPerson = data.salesPerson;
          if (data.reference) meta.reference = data.reference;
          if (data.poNumber) meta.poNumber = data.poNumber;
          const pMode = normalizeSlipPaymentType(data.paymentType);
          if (pMode) meta.paymentType = pMode;
          if (data.items && Array.isArray(data.items) && data.items.length > 0) {
            extractedLines = data.items;
          }
        }
      } catch (err) {
        console.warn("Backend text order extraction fallback:", err);
      } finally {
        clearTimeout(timeoutId);
      }

      if (extractedLines.length === 0) {
        extractedLines = localParsed.items;
      }
    }

    if (extractedLines.length > 0) {
      const verifiedList = applyExtractedOrderData(extractedLines, meta);
      setPasteBoxCollapsed(true);
      const effectiveMode: OrderSlipDocumentMode =
        !docModePinnedByUser && meta.documentKind === "quotation"
          ? "quotation"
          : !docModePinnedByUser && meta.documentKind === "invoice"
          ? "billing"
          : docMode;
      const effectiveKind = effectiveMode === "quotation" ? "Sales Quotation" : "Tax Invoice";

      const firstUnmatchedIdx = verifiedList.findIndex((it) => !it.productId);
      if (opts?.autoLoadIfAllMatched && firstUnmatchedIdx === -1) {
        const matchedCust = matchCustomerInSalesDirectory(
          {
            customerName: meta.customerName,
            customerPhone: meta.customerPhone,
            customerGstin: meta.customerGstin,
          },
          customers
        );
        const resolvedPay =
          normalizeSlipPaymentType(meta.paymentType) || paymentType;
        const targetPartnerName = matchedCust?.name || meta.customerName || resolvedPartnerName || "";
        const finalPay =
          resolvedPay === "credit" && isCashOnlyCustomerName(targetPartnerName)
            ? "cash"
            : resolvedPay;

        onConfirmAndLoadCart({
          targetTransactionType: effectiveMode,
          customer: matchedCust || selectedCustomerObj || undefined,
          customerSearchName: matchedCust
            ? matchedCust.name
            : (meta.customerName || guestCustomerName || "").trim(),
          customerPhone: matchedCust?.phone || meta.customerPhone || resolvedPartnerPhone || undefined,
          salesPerson: (meta.salesPerson || salesPerson || "").trim() || undefined,
          paymentType: finalPay,
          date: normalizeSlipDateToIso(meta.date) || orderDate,
          reference: (meta.reference || meta.poNumber || reference || "").trim() || undefined,
          poNumber: (meta.poNumber || meta.reference || reference || "").trim() || undefined,
          invoiceNo: (meta.invoiceNo || invoiceNo || "").trim() || undefined,
          items: verifiedList.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            quantity: it.quantity,
            packingType: it.packingType,
            unit: it.unit,
            pricePerUnit: it.pricePerUnit,
            gstPercent: it.gstPercent,
            gstAmount: it.gstAmount,
            subTotal: it.subTotal,
            grandTotal: it.grandTotal,
            godown: it.godown,
            expiryDate: it.expiryDate || undefined,
            buyPrice: it.buyPrice,
          })),
        });
        toast.success(
          `Extracted & loaded ${verifiedList.length} item${verifiedList.length === 1 ? "" : "s"} straight into ${effectiveKind}!`
        );
        setIsScanning(false);
        onClose();
        return;
      }

      if (firstUnmatchedIdx >= 0) {
        focusTableCell(`[data-slip-product-row="${firstUnmatchedIdx}"]`);
      } else {
        focusTableCell(`[data-slip-confirm-btn="true"]`);
      }

      toast.success(
        `Extracted ${verifiedList.length} item${verifiedList.length === 1 ? "" : "s"} in ${effectiveKind} format${
          firstUnmatchedIdx >= 0 ? " — select highlighted product(s) to continue." : " — press Ctrl+Enter to load into invoice."
        }`
      );
    } else {
      toast.error(
        "Could not find product lines in the text. Paste a Tax Invoice, Sales Quotation, or format each item on its own line."
      );
      setItems([]);
    }

    setIsScanning(false);
  };

  const handlePasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        toast.info("Press Ctrl+V inside the text box to paste your order.");
        textAreaRef.current?.focus();
        return;
      }
      const clipText = (await navigator.clipboard.readText())?.trim();
      if (!clipText) {
        toast.info("Clipboard is empty. Copy a Tax Invoice, Sales Quotation, or order text first.");
        return;
      }
      setOrderText(clipText);
      await triggerTextScan(clipText);
    } catch {
      toast.info("Clipboard access blocked by browser. Click the box and press Ctrl+V.");
      textAreaRef.current?.focus();
    }
  };

  const processDocumentFile = async (file: File) => {
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    setUploadedFileName(file.name);
    setUploadedIsPdf(isPdf);
    setItems([]);
    setZoomLevel(1);
    setRotation(0);

    let scannedPdfPageImage: string | null = null;
    if (isPdf) {
      try {
        const prep = await preparePdfPageImagesIfScanned(file);
        if (prep.pageImages.length > 0) {
          scannedPdfPageImage = prep.pageImages[0];
          setImagePreview(scannedPdfPageImage);
        } else {
          setImagePreview(null);
        }
      } catch {
        setImagePreview(null);
      }
    }

    const reader = new FileReader();
    reader.onload = async (e) => {
      const base64Data = e.target?.result as string;
      if (!isPdf) {
        setImagePreview(base64Data);
      }
      await triggerAIScan(
        base64Data,
        isPdf ? "application/pdf" : file.type || "image/jpeg",
        scannedPdfPageImage
      );
    };
    reader.readAsDataURL(file);
  };

  const triggerAIScan = async (
    base64Data: string,
    mimeType: string,
    pdfFallbackImage?: string | null
  ) => {
    setIsScanning(true);
    setScanProgressMessage(`Extracting Order Slip in ${docLabel} format...`);

    let extractedLines: SalesOrderSlipExtractedItem[] = [];
    let meta: Omit<SalesOrderSlipExtractedData, "items"> = {};
    let serverRawText = "";

    // 1. Try Backend Vision / PDF endpoint
    try {
      const res = await fetch("/api/ai/scan-order-slip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: base64Data,
          mimeType: mimeType || "image/jpeg",
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (typeof data.rawText === "string" && data.rawText.trim()) {
          serverRawText = data.rawText.trim();
        }
        meta = {
          customerName: data.customerName || null,
          customerAddress: data.customerAddress || null,
          customerPhone: data.customerPhone || null,
          customerGstin: data.customerGstin || null,
          invoiceNo: data.invoiceNo || null,
          date: data.date || null,
          reference: data.reference || null,
          poNumber: data.poNumber || null,
          salesPerson: data.salesPerson || null,
          paymentType: normalizeSlipPaymentType(data.paymentType),
          subTotal: data.subTotal ?? null,
          totalGst: data.totalGst ?? null,
          grandTotal: data.grandTotal ?? null,
        };

        if (data.items && Array.isArray(data.items) && data.items.length > 0) {
          extractedLines = data.items;
        }
      }
    } catch (err) {
      console.warn("Backend AI scan endpoint error, running deterministic/OCR fallback:", err);
    }

    // 2. If server returned digital PDF text without AI items, parse deterministically in Invoice / Quotation format
    if (extractedLines.length === 0 && serverRawText) {
      const parsedFromPdfText = parseSalesOrderSlipText(serverRawText);
      extractedLines = parsedFromPdfText.items;
      meta = {
        documentKind: parsedFromPdfText.documentKind,
        customerName: meta.customerName || parsedFromPdfText.customerName,
        customerAddress: meta.customerAddress || parsedFromPdfText.customerAddress,
        customerPhone: meta.customerPhone || parsedFromPdfText.customerPhone,
        customerGstin: meta.customerGstin || parsedFromPdfText.customerGstin,
        invoiceNo: meta.invoiceNo || parsedFromPdfText.invoiceNo,
        date: meta.date || parsedFromPdfText.date,
        reference: meta.reference || parsedFromPdfText.reference,
        poNumber: meta.poNumber || parsedFromPdfText.poNumber,
        salesPerson: meta.salesPerson || parsedFromPdfText.salesPerson,
        paymentType: meta.paymentType || parsedFromPdfText.paymentType,
        subTotal: meta.subTotal ?? parsedFromPdfText.subTotal,
        totalGst: meta.totalGst ?? parsedFromPdfText.totalGst,
        grandTotal: meta.grandTotal ?? parsedFromPdfText.grandTotal,
      };
    }

    // 3. If still no items, run local Tesseract OCR on image pixels (or rendered PDF page)
    const ocrSource = mimeType === "application/pdf" ? pdfFallbackImage : base64Data;
    if (extractedLines.length === 0 && ocrSource) {
      const ocrParsed = await runLocalTesseractOCR(ocrSource);
      if (ocrParsed) {
        extractedLines = ocrParsed.items;
        meta = {
          documentKind: meta.documentKind || ocrParsed.documentKind,
          customerName: meta.customerName || ocrParsed.customerName,
          customerAddress: meta.customerAddress || ocrParsed.customerAddress,
          customerPhone: meta.customerPhone || ocrParsed.customerPhone,
          customerGstin: meta.customerGstin || ocrParsed.customerGstin,
          invoiceNo: meta.invoiceNo || ocrParsed.invoiceNo,
          date: meta.date || ocrParsed.date,
          reference: meta.reference || ocrParsed.reference,
          poNumber: meta.poNumber || ocrParsed.poNumber,
          salesPerson: meta.salesPerson || ocrParsed.salesPerson,
          paymentType: meta.paymentType || ocrParsed.paymentType,
          subTotal: meta.subTotal ?? ocrParsed.subTotal,
          totalGst: meta.totalGst ?? ocrParsed.totalGst,
          grandTotal: meta.grandTotal ?? ocrParsed.grandTotal,
        };
      }
    }

    if (extractedLines.length > 0) {
      const verifiedList = applyExtractedOrderData(extractedLines, meta);
      // Give 100% full width to the Invoice / Quotation sheet once extracted (user can reopen preview in 1 click)
      setShowSlipPreview(false);
      toast.success(
        `Extracted ${verifiedList.length} item${verifiedList.length === 1 ? "" : "s"} in ${docLabel} format! Please review & verify.`
      );
    } else {
      toast.error("Could not read items from document. Ensure it is clear or add items manually.");
      setItems([]);
    }

    setIsScanning(false);
  };

  const handleProductChange = (itemId: string, newProductId: string) => {
    const p = products.find((prod) => prod && prod.id === newProductId);

    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        if (!p) {
          return {
            ...it,
            productId: "",
            productName: it.rawName,
            confidence: 0,
          };
        }

        const registeredPackings = getProductAllPackingTypes(p);
        const nextPacking =
          registeredPackings.find(
            (pt) => pt.toLowerCase() === String(it.packingType || "").toLowerCase()
          ) ||
          registeredPackings[0] ||
          p.unit ||
          it.packingType ||
          "Unit";
        const recordedRate = getProductRecordedSellPrice(p, nextPacking);
        const nextRate = recordedRate > 0 ? recordedRate : Number(p.sellPrice || it.pricePerUnit || 0);
        const nextGst =
          p.gstPercent !== undefined && p.gstPercent !== null ? Number(p.gstPercent) : it.gstPercent;

        // Auto-select earliest FEFO batch godown & expiry matching Sales Billing / Quotation
        const batches = computeProductGodownBatches(
          p,
          entries,
          companyGodowns,
          [],
          activeCompanyId
        );
        const firstBatch = batches.find((b) => b.availableQty > 0) || batches[0];
        const nextGodown =
          firstBatch?.godown ||
          getBestGodownForProduct(p, undefined, activeCompanyId, entries) ||
          it.godown ||
          companyGodowns[0] ||
          "CGD";
        const nextExpiry =
          it.expiryDate ||
          normalizeSlipDateToIso(firstBatch?.rawExpiryDate || firstBatch?.expiryDate) ||
          normalizeSlipDateToIso(getExactPurchaseExpiryDate(p.id, nextGodown, entries, p.expiryDays));

        return recalcOrderSlipLine({
          ...it,
          productId: p.id,
          productName: p.name,
          packingType: nextPacking,
          unit: p.unit || it.unit || "kg",
          pricePerUnit: nextRate,
          gstPercent: nextGst,
          godown: nextGodown,
          expiryDate: nextExpiry,
          buyPrice: Number(p.buyPrice || 0),
          confidence: 100,
        });
      })
    );
  };

  const handlePackingChange = (itemId: string, newPacking: string) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const p = products.find((prod) => prod && prod.id === it.productId);
        let nextRate = it.pricePerUnit;
        if (p) {
          const recRate = getProductRecordedSellPrice(p, newPacking);
          if (recRate > 0) nextRate = recRate;
        }
        return recalcOrderSlipLine({
          ...it,
          packingType: newPacking,
          pricePerUnit: nextRate,
        });
      })
    );
  };

  const handleItemUpdate = (itemId: string, field: keyof ResolvedOrderSlipItem, value: any) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const updated = { ...it, [field]: value };
        if (field === "quantity" || field === "pricePerUnit" || field === "gstPercent") {
          return recalcOrderSlipLine(updated);
        }
        return updated;
      })
    );
  };

  const commitInclusivePriceDiv108 = (itemId: string, rawVal: string) => {
    const trimmed = String(rawVal || "").trim();
    if (!trimmed) return;
    const divided = divideSalesPriceBy108(trimmed);
    if (divided === null) return;
    const formatted = formatDividedSalesPrice(divided);
    handleItemUpdate(itemId, "pricePerUnit", Number(formatted) || 0);
  };

  const handleRemoveItem = (itemId: string) => {
    setItems((prev) => prev.filter((it) => it.id !== itemId));
  };

  const handleAddNewItem = () => {
    const firstProd = products[0] || null;
    const defaultPacking = firstProd
      ? getProductAllPackingTypes(firstProd)[0] || firstProd.unit || "Unit"
      : "Unit";
    const recRate = firstProd ? getProductRecordedSellPrice(firstProd, defaultPacking) : 0;
    const rateVal = recRate > 0 ? recRate : Number(firstProd?.sellPrice || 0);
    const gstVal = firstProd && firstProd.gstPercent !== undefined ? Number(firstProd.gstPercent) : 0;

    let defaultGodown = bulkGodown || companyGodowns[0] || "CGD";
    let defaultExpiry = bulkExpiryDate || "";
    if (firstProd) {
      const batches = computeProductGodownBatches(firstProd, entries, companyGodowns, [], activeCompanyId);
      const firstBatch = batches.find((b) => b.availableQty > 0) || batches[0];
      if (!bulkGodown && firstBatch?.godown) defaultGodown = firstBatch.godown;
      if (!defaultExpiry && firstBatch) {
        defaultExpiry = normalizeSlipDateToIso(firstBatch.rawExpiryDate || firstBatch.expiryDate);
      }
    }

    const newItem = recalcOrderSlipLine({
      id: `vitem_new_${Date.now()}`,
      rawName: "",
      productId: firstProd?.id || "",
      productName: firstProd?.name || "Select Product",
      packingType: defaultPacking,
      unit: firstProd?.unit || "kg",
      quantity: 1,
      pricePerUnit: rateVal,
      gstPercent: gstVal,
      gstAmount: 0,
      subTotal: 0,
      grandTotal: 0,
      confidence: firstProd ? 100 : 0,
      godown: defaultGodown,
      expiryDate: defaultExpiry,
      buyPrice: Number(firstProd?.buyPrice || 0),
    });
    setItems((prev) => [...prev, newItem]);
  };

  const handleConfirm = () => {
    if (items.length === 0) {
      toast.error("Please paste order text, scan an order slip, or add at least one item!");
      return;
    }

    const unassigned = items.find((it) => !it.productId);
    if (unassigned) {
      toast.error(
        `Please select a registered product in stock for line "${unassigned.rawName || "Item"}"!`
      );
      return;
    }

    const matchedCustomer = customers.find((c) => c && c.id === selectedCustomerId);
    const finalPayment =
      cashOnlyCustomer && paymentType === "credit" ? "cash" : paymentType;

    const formattedCartItems = items.map((it) => {
      const p = products.find((prod) => prod && prod.id === it.productId);
      const line = recalcOrderSlipLine({
        quantity: Math.max(0.001, Number(it.quantity) || 1),
        pricePerUnit: Math.max(0, Number(it.pricePerUnit) || 0),
        gstPercent: Math.max(0, Number(it.gstPercent) || 0),
      });
      return {
        productId: it.productId,
        productName: p?.name || it.productName || "Product",
        quantity: line.quantity,
        packingType: it.packingType || (p ? getProductAllPackingTypes(p)[0] || p.unit : "Unit"),
        unit: it.unit || p?.unit || "kg",
        pricePerUnit: line.pricePerUnit,
        gstPercent: line.gstPercent,
        gstAmount: line.gstAmount,
        subTotal: line.subTotal,
        grandTotal: line.grandTotal,
        godown: it.godown || bulkGodown || companyGodowns[0] || "CGD",
        expiryDate: it.expiryDate || undefined,
        buyPrice: Number(p?.buyPrice ?? it.buyPrice ?? 0),
      };
    });

    onConfirmAndLoadCart({
      targetTransactionType: docMode,
      customer: matchedCustomer,
      customerSearchName: matchedCustomer ? matchedCustomer.name : guestCustomerName.trim(),
      customerPhone: resolvedPartnerPhone || undefined,
      salesPerson: salesPerson.trim() || undefined,
      paymentType: finalPayment,
      date: orderDate,
      reference: reference.trim() || undefined,
      poNumber: reference.trim() || undefined,
      invoiceNo: invoiceNo.trim() || undefined,
      items: formattedCartItems,
    });

    toast.success(
      `Loaded ${formattedCartItems.length} item${formattedCartItems.length === 1 ? "" : "s"} into ${docLabel}.`
    );
    onClose();
  };

  const totals = computeSalesOrderSlipTotals(items);

  /** Shared Invoice / Quotation Form Sheet (Exact Sales Invoice Header + Widescreen Line Items Table + Totals Footer) */
  const unmatchedCount = useMemo(() => items.filter((it) => !it.productId).length, [items]);

  const invoiceQuotationWorkspace = (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden gap-2 bg-card">
      {/* 1. COMPACT INVOICE / QUOTATION HEADER RIBBON (Matches SalesPage Top Header Ribbon 1:1) */}
      <div className="bg-secondary/25 border border-border rounded-lg p-2 space-y-1.5 flex-shrink-0 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
          {/* Customer Details (4 cols) */}
          <div className="sm:col-span-4 min-w-0">
            <div className="flex items-center justify-between mb-0.5 gap-1">
              <label className="text-[10px] tabular-nums font-bold text-muted-foreground uppercase flex items-center gap-1">
                <User size={11} className="text-primary shrink-0" /> CUSTOMER DETAILS
              </label>
              <div className="flex items-center gap-1">
                <span className="px-1.5 py-0.2 rounded bg-primary/15 text-primary border border-primary/30 text-[9px] font-extrabold uppercase tracking-wide">
                  {docLabelUpper}
                </span>
                {cashOnlyCustomer && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-primary/15 text-primary border border-primary/30 text-[9px] font-bold uppercase">
                    <Lock size={9} /> Cash Only
                  </span>
                )}
              </div>
            </div>
            <div className="flex gap-1.5">
              <Select
                value={selectedCustomerId}
                onChange={(e) => {
                  setSelectedCustomerId(e.target.value);
                  if (e.target.value) setGuestCustomerName("");
                }}
                className="flex-1 min-w-0 h-8 px-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary"
              >
                <option value="">-- Walk-in / Cash Customer --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ""}
                  </option>
                ))}
              </Select>
              {!selectedCustomerId && (
                <input
                  type="text"
                  value={guestCustomerName}
                  onChange={(e) => setGuestCustomerName(e.target.value)}
                  placeholder="Write customer name..."
                  className="w-36 h-8 px-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary"
                />
              )}
            </div>
          </div>

          {/* Billing / Quotation Date (2 cols) */}
          <div className="sm:col-span-2 min-w-0">
            <label className="block text-[10px] tabular-nums font-bold text-muted-foreground uppercase mb-0.5">
              {docMode === "quotation" ? "QUOTATION DATE" : "BILLING DATE"}
            </label>
            <DDMMYYYYDateInput
              value={orderDate}
              onChange={setOrderDate}
              ariaLabel={docMode === "quotation" ? "Quotation Date" : "Billing Date"}
              className="w-full h-8 px-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
            />
          </div>

          {/* Sales Staff / Agent (2 cols — real created users) */}
          <div className="sm:col-span-2 min-w-0">
            <label className="block text-[10px] tabular-nums font-bold text-muted-foreground uppercase mb-0.5">
              SALES STAFF / AGENT
            </label>
            {staffOptions.length > 0 ? (
              <Select
                value={salesPerson}
                onChange={(e) => setSalesPerson(e.target.value)}
                className="w-full h-8 px-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary"
              >
                <option value="">-- Select Staff --</option>
                {staffOptions.map((u) => (
                  <option key={u.name} value={u.name}>
                    {u.name}{u.role ? ` (${u.role})` : ""}
                  </option>
                ))}
              </Select>
            ) : (
              <input
                type="text"
                value={salesPerson}
                onChange={(e) => setSalesPerson(e.target.value)}
                placeholder="Sales staff..."
                className="w-full h-8 px-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary"
              />
            )}
          </div>

          {/* Payment Mode (2 cols — CASH / CREDIT / TRANSFER / CARD) */}
          <div className="sm:col-span-2 min-w-0">
            <label className="block text-[10px] tabular-nums font-bold text-muted-foreground uppercase mb-0.5">
              PAYMENT MODE
            </label>
            <Select
              value={paymentType}
              onChange={(e) => {
                const next = e.target.value as "cash" | "credit" | "transfer" | "card";
                if (next === "credit" && cashOnlyCustomer) {
                  toast.warning("Customer CASH can only be billed as Cash.");
                  setPaymentType("cash");
                  return;
                }
                setPaymentType(next);
              }}
              className="w-full h-8 px-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary"
            >
              <option value="cash">CASH</option>
              {!cashOnlyCustomer && <option value="credit">CREDIT</option>}
              <option value="transfer">TRANSFER</option>
              <option value="card">CARD</option>
            </Select>
          </div>

          {/* Reference / Bill # (2 cols) */}
          <div className="sm:col-span-2 min-w-0">
            <label className="block text-[10px] tabular-nums font-bold text-muted-foreground uppercase mb-0.5">
              REFERENCE / BILL #
            </label>
            <input
              type="text"
              value={reference || invoiceNo}
              onChange={(e) => {
                setReference(e.target.value);
                if (!e.target.value) setInvoiceNo("");
              }}
              placeholder="Ref / LPO #..."
              className="w-full h-8 px-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        {(resolvedPartnerAddress || resolvedPartnerPhone || resolvedPartnerGstin || (invoiceNo && reference && reference !== invoiceNo)) && (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 pt-1 border-t border-border/50 text-[10px] tabular-nums text-muted-foreground">
            {resolvedPartnerAddress && (
              <span>
                Address: <strong className="text-foreground">{resolvedPartnerAddress}</strong>
              </span>
            )}
            {resolvedPartnerPhone && (
              <span>
                Phone: <strong className="text-foreground">{resolvedPartnerPhone}</strong>
              </span>
            )}
            {resolvedPartnerGstin && (
              <span>
                GSTIN: <strong className="text-primary font-bold">{resolvedPartnerGstin}</strong>
              </span>
            )}
            {invoiceNo && reference && reference !== invoiceNo && (
              <span>
                Slip #: <strong className="text-foreground">{invoiceNo}</strong>
              </span>
            )}
          </div>
        )}
      </div>

      {/* 2. LINE ITEMS TOOLBAR + BULK GODOWN & EXPIRY CONTROLS */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 flex-shrink-0">
        <div className="text-xs tabular-nums font-bold text-foreground flex items-center gap-2 uppercase">
          <CircleCheck size={14} className="text-primary" />
          <span>{docLabelUpper} LINE ITEMS ({items.length})</span>
          {items.length > 0 && (
            <span className={`text-[11px] font-semibold normal-case ${unmatchedCount > 0 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>
              · {items.length - unmatchedCount} matched
              {unmatchedCount > 0 ? `, ${unmatchedCount} need product` : " · Ready to load"}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[9.5px] uppercase font-bold text-muted-foreground whitespace-nowrap">
              All Godown:
            </span>
            <Select
              value={bulkGodown || companyGodowns[0] || ""}
              onChange={(e) => applyGodownToAll(e.target.value)}
              className="px-2 py-1 border border-border rounded-lg bg-input-background text-foreground text-[11px] font-bold min-w-[105px]"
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
              All Expiry:
            </span>
            <DDMMYYYYDateInput
              allowClear
              wrapperClassName="w-28"
              value={bulkExpiryDate}
              onChange={(val) => applyExpiryToAll(val)}
              ariaLabel="Default Expiry Date for all items"
              className="w-full px-1.5 py-1 border border-border rounded-lg bg-input-background text-foreground text-[11px] tabular-nums font-bold"
            />
          </div>
          <button
            type="button"
            onClick={handleAddNewItem}
            className="px-2.5 py-1 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer"
          >
            <Plus size={14} /> Add Line
          </button>
        </div>
      </div>

      {/* 3. WIDESCREEN INVOICE SHEET TABLE (EXACT SALES INVOICE COLUMN ORDER & GENEROUS PRODUCT WIDTH) */}
      <div className="flex-1 min-h-0 overflow-auto border border-border rounded-lg bg-background shadow-inner">
        {items.length === 0 ? (
          <div className="h-full min-h-[160px] flex flex-col items-center justify-center p-6 text-center text-muted-foreground space-y-1.5">
            <HelpCircle size={28} className="text-muted-foreground/50" />
            <p className="text-xs font-semibold text-foreground">
              {activeTab === "text"
                ? `Paste ${docLabel} / order text above and press Enter to extract instantly`
                : `Upload or paste ${docLabel} / order slip file above`}
            </p>
            <p className="text-[11px] max-w-xl">
              Exact {docLabel} columns: # · Product Description · Packing · Godown · Qty · Rate (MVR) · GST % · Expiry · Total (MVR).
            </p>
          </div>
        ) : (
          <table className="w-full text-left text-xs border-collapse font-sans">
            <thead className="bg-secondary/95 sticky top-0 z-10 text-[10px] tabular-nums uppercase text-muted-foreground border-b border-border">
              <tr>
                <th className="px-2 py-2 text-center whitespace-nowrap w-12">#</th>
                <th className="px-2 py-2 min-w-[340px] lg:min-w-[400px] xl:min-w-[460px] w-[38%]">PRODUCT DESCRIPTION</th>
                <th className="px-2 py-2 text-center whitespace-nowrap min-w-[116px] w-32">PACKING</th>
                <th className="px-2 py-2 text-center whitespace-nowrap min-w-[104px] w-28">GODOWN</th>
                <th className="px-2 py-2 text-right whitespace-nowrap w-20">QTY</th>
                <th className="px-2 py-2 text-right whitespace-nowrap min-w-[108px] w-28">RATE (MVR)</th>
                <th className="px-2 py-2 text-center whitespace-nowrap w-24">GST %</th>
                <th className="px-2 py-2 text-center whitespace-nowrap min-w-[112px] w-28">EXPIRY</th>
                <th className="px-2 py-2 text-right whitespace-nowrap min-w-[106px] w-28">TOTAL (MVR)</th>
                <th className="px-2 py-2 text-center whitespace-nowrap w-10">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {items.map((it, rowIdx) => {
                const isHighConf = it.productId && it.confidence >= 80;
                const isMedConf = it.productId && it.confidence >= 40 && it.confidence < 80;
                const matchedProd = products.find((p) => p && p.id === it.productId) || null;
                const packOptions = matchedProd ? getProductAllPackingTypes(matchedProd) : [];
                const allPackOptions =
                  it.packingType && !packOptions.includes(it.packingType)
                    ? [it.packingType, ...packOptions]
                    : packOptions;

                return (
                  <tr
                    key={it.id}
                    className={`transition-colors ${
                      !it.productId ? "bg-rose-500/5 hover:bg-rose-500/10" : "hover:bg-secondary/30"
                    }`}
                  >
                    {/* # + compact match badge */}
                    <td className="px-2 py-1.5 text-center whitespace-nowrap align-top">
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="text-xs font-mono font-bold text-foreground">
                          {rowIdx + 1}
                        </span>
                        {isHighConf ? (
                          <span className="text-[8.5px] font-bold bg-primary/15 text-primary px-1 rounded inline-flex items-center gap-0.5" title="Matched to catalogue">
                            <CheckCheck size={9} />
                          </span>
                        ) : isMedConf ? (
                          <span className="text-[8.5px] font-bold bg-amber-500/20 text-amber-600 dark:text-amber-300 px-1 rounded" title="Verify product match">
                            ?
                          </span>
                        ) : (
                          <span className="text-[8.5px] font-bold bg-rose-500/20 text-rose-600 dark:text-rose-300 px-1 rounded">
                            Pick
                          </span>
                        )}
                      </div>
                    </td>

                    {/* PRODUCT DESCRIPTION (Extra-Wide Space!) */}
                    <td className="px-2 py-1.5 min-w-[340px] lg:min-w-[400px] xl:min-w-[460px] align-top">
                      <Select
                        data-slip-product-row={rowIdx}
                        value={it.productId}
                        onChange={(e) => {
                          handleProductChange(it.id, e.target.value);
                          if (e.target.value) {
                            const nextUnmatched = items.findIndex(
                              (other, idx) => idx > rowIdx && !other.productId
                            );
                            if (nextUnmatched >= 0) {
                              focusTableCell(`[data-slip-product-row="${nextUnmatched}"]`);
                            } else {
                              focusTableCell(`[data-slip-qty-row="${rowIdx}"]`);
                            }
                          }
                        }}
                        onKeyDown={(e) => {
                          if ((e.key === "Enter" || e.code === "NumpadEnter") && it.productId) {
                            focusTableCell(`[data-slip-qty-row="${rowIdx}"]`);
                          }
                        }}
                        className={`w-full px-2.5 py-1.5 border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary ${
                          !it.productId
                            ? "border-rose-500/70 bg-rose-500/5 text-rose-600 dark:text-rose-300"
                            : "border-border"
                        }`}
                      >
                        <option value="">-- Select Product --</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({formatPackedStock(p.stock, (p as any).packingType, p.unit)})
                          </option>
                        ))}
                      </Select>
                      {it.rawName && it.rawName.toLowerCase().trim() !== (it.productName || "").toLowerCase().trim() && (
                        <span className="block text-[10.5px] tabular-nums text-muted-foreground whitespace-normal break-words leading-snug mt-0.5 pl-0.5">
                          Slip: <strong className="text-foreground/80">{it.rawName}</strong>
                        </span>
                      )}
                    </td>

                    {/* PACKING */}
                    <td className="px-2 py-1.5 align-top">
                      {allPackOptions.length > 0 ? (
                        <Select
                          value={it.packingType}
                          onChange={(e) => handlePackingChange(it.id, e.target.value)}
                          className="w-full px-1.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:border-primary"
                        >
                          {allPackOptions.map((pt) => (
                            <option key={pt} value={pt}>
                              {pt}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <input
                          type="text"
                          value={it.packingType}
                          onChange={(e) => handlePackingChange(it.id, e.target.value)}
                          className="w-full px-2 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:border-primary"
                        />
                      )}
                    </td>

                    {/* GODOWN (Matches exact Sales Invoice position right after Packing!) */}
                    <td className="px-2 py-1.5 align-top">
                      <Select
                        value={it.godown || companyGodowns[0] || "CGD"}
                        onChange={(e) => handleItemUpdate(it.id, "godown", e.target.value)}
                        className="w-full px-1.5 py-1.5 border border-border rounded-lg bg-secondary/40 text-foreground text-xs font-bold focus:outline-none focus:border-primary"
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
                        data-slip-qty-row={rowIdx}
                        type="number"
                        min="0.001"
                        step="any"
                        value={it.quantity}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) =>
                          handleItemUpdate(
                            it.id,
                            "quantity",
                            Math.max(0.001, Number(e.target.value) || 0)
                          )
                        }
                        onKeyDown={(e) => {
                          if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey) {
                            e.preventDefault();
                            focusTableCell(`[data-slip-rate-row="${rowIdx}"]`);
                          }
                        }}
                        className="w-full px-1.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono font-bold text-right focus:outline-none focus:border-primary tabular-nums"
                      />
                    </td>

                    {/* RATE (MVR) + optional 1-click ÷1.08 button */}
                    <td className="px-2 py-1.5 align-top">
                      <div className="flex items-center gap-1">
                        <input
                          data-slip-rate-row={rowIdx}
                          type="number"
                          min="0"
                          step="any"
                          value={it.pricePerUnit}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) =>
                            handleItemUpdate(
                              it.id,
                              "pricePerUnit",
                              Math.max(0, Number(e.target.value) || 0)
                            )
                          }
                          onKeyDown={(e) => {
                            if ((e.key === "Enter" || e.code === "NumpadEnter") && !e.ctrlKey && !e.metaKey) {
                              e.preventDefault();
                              if (rowIdx + 1 < items.length) {
                                focusTableCell(`[data-slip-qty-row="${rowIdx + 1}"]`);
                              } else {
                                focusTableCell(`[data-slip-confirm-btn="true"]`);
                              }
                            }
                          }}
                          className="w-full px-1.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono font-bold text-right focus:outline-none focus:border-primary tabular-nums"
                        />
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            if (it.pricePerUnit > 0) {
                              commitInclusivePriceDiv108(it.id, String(it.pricePerUnit));
                            }
                          }}
                          title="Divide current Rate by 1.08 (convert GST-inclusive rate to base rate)"
                          className="px-1 py-1 text-[9px] font-bold text-amber-700 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded shrink-0 cursor-pointer"
                        >
                          ÷1.08
                        </button>
                      </div>
                    </td>

                    {/* GST % (Matches exact Sales Invoice GST % dropdown!) */}
                    <td className="px-2 py-1.5 text-center align-top tabular-nums">
                      <Select
                        aria-label={`GST % for ${it.productName || "item"}`}
                        value={String(it.gstPercent)}
                        onChange={(e) =>
                          handleItemUpdate(it.id, "gstPercent", Number(e.target.value) || 0)
                        }
                        className="w-full px-1 py-1.5 border border-border rounded-lg bg-secondary/40 text-foreground text-xs font-bold"
                      >
                        {Array.from(new Set([...GST_RATE_OPTIONS, it.gstPercent]))
                          .sort((a, b) => a - b)
                          .map((rateOpt) => (
                            <option key={rateOpt} value={String(rateOpt)}>
                              {rateOpt}% GST
                            </option>
                          ))}
                      </Select>
                      {it.gstAmount > 0 && (
                        <span className="block text-[9.5px] font-mono text-muted-foreground mt-0.5">
                          +{fmtAmount(it.gstAmount)}
                        </span>
                      )}
                    </td>

                    {/* EXPIRY */}
                    <td className="px-2 py-1.5 align-top">
                      <DDMMYYYYDateInput
                        allowClear
                        wrapperClassName="w-28"
                        value={it.expiryDate || ""}
                        onChange={(val) => handleItemUpdate(it.id, "expiryDate", val)}
                        ariaLabel={`Expiry Date for ${it.productName || "item"}`}
                        className="w-full px-1.5 py-1.5 border border-border rounded-lg bg-secondary/40 text-foreground text-xs tabular-nums font-semibold text-center"
                      />
                    </td>

                    {/* TOTAL (MVR) — Grand Total incl. GST matching Sales Invoice */}
                    <td
                      className="px-2 py-2 text-right font-mono font-bold text-primary tabular-nums whitespace-nowrap align-top"
                      title={`Sub Total excl. GST: MVR ${fmtAmount(it.subTotal)} | GST: MVR ${fmtAmount(it.gstAmount)}`}
                    >
                      MVR {fmtAmount(it.grandTotal)}
                    </td>

                    {/* ACTION */}
                    <td className="px-2 py-1.5 text-center align-top">
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(it.id)}
                        className="p-1 text-red-500 hover:text-red-700 hover:bg-red-500/10 rounded transition-colors cursor-pointer"
                        title="Remove item"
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

      {/* 4. FOOTER TOTALS & CONFIRM DOCK (EXACT INVOICE / QUOTATION PATTERN — SINGLE MVR) */}
      <div className="bg-secondary/25 border border-border rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
        <div className="flex flex-wrap items-center gap-4 sm:gap-6 tabular-nums">
          <div>
            <span className="block text-[9.5px] text-muted-foreground uppercase font-bold">
              Items
            </span>
            <span className="text-sm font-bold font-mono text-foreground">
              {items.length} {items.length === 1 ? "Line" : "Lines"}
            </span>
          </div>
          <div>
            <span className="block text-[9.5px] text-muted-foreground uppercase font-bold">
              Total Rate
            </span>
            <span className="text-sm font-bold font-mono text-foreground">
              MVR {fmtAmount(totals.subTotal)}
            </span>
          </div>
          <div>
            <span className="block text-[9.5px] text-muted-foreground uppercase font-bold">
              Total GST
            </span>
            <span className="text-sm font-bold font-mono text-foreground">
              MVR {fmtAmount(totals.totalGst)}
            </span>
          </div>
          <div className="border-l border-border pl-4">
            <span className="block text-[9.5px] text-primary uppercase font-extrabold">
              Grand Total
            </span>
            <span className="text-lg font-extrabold font-mono text-primary">
              MVR {fmtAmount(totals.grandTotal)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 border border-border bg-secondary hover:bg-secondary/80 text-foreground font-bold text-xs rounded-lg transition-all cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            data-slip-confirm-btn="true"
            onClick={handleConfirm}
            disabled={items.length === 0}
            className="px-5 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white font-bold text-xs rounded-lg shadow-lg transition-all flex items-center gap-2 cursor-pointer"
          >
            <CircleCheck size={16} /> CONFIRM &amp; LOAD TO {docLabelUpper}{" "}
            <span className="text-[9px] tabular-nums bg-[#0d1410]/20 px-1.5 py-0.5 rounded text-white">
              [CTRL+ENTER]
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Order Slip Importer — ${docLabel}`}
      className="fixed inset-0 z-[110] flex items-center justify-center bg-[#0d1410]/75 p-2 sm:p-3 overscroll-contain animate-in fade-in duration-150"
    >
      <div className="bg-card border border-border rounded-lg shadow-2xl w-full max-w-[97vw] xl:max-w-[1620px] h-[95dvh] flex flex-col overflow-hidden font-sans text-foreground animate-in fade-in zoom-in-95 duration-150">
        {/* Top Header Bar: Mode Tabs + Document Type Toggle (Tax Invoice / Sales Quotation) */}
        <div className="px-4 sm:px-5 py-2.5 sm:py-3 border-b border-border bg-card flex flex-wrap items-center justify-between gap-2.5 flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {activeTab === "text" ? (
              <AlignLeft size={18} className="text-primary shrink-0" />
            ) : (
              <SlidersHorizontal size={18} className="text-primary shrink-0" />
            )}
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-foreground truncate">
                {activeTab === "text"
                  ? `Order Slip Text Paste (${docLabel} Pattern)`
                  : `Order Slip Scanner (${docLabel} Pattern)`}
              </h2>
              <p className="text-[11px] text-muted-foreground truncate">
                Paste order text, Tax Invoice, Sales Quotation, or Viber message (
                <kbd className="font-mono bg-secondary border border-border px-1 rounded text-[10px]">
                  Ctrl+V
                </kbd>
                ) — uses the exact {docLabel} layout &amp; cart format
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Document Pattern Toggle: Tax Invoice vs Sales Quotation */}
            <div
              className="inline-flex items-center bg-secondary/70 border border-border rounded-lg p-0.5"
              role="group"
              aria-label="Document pattern"
            >
              <button
                type="button"
                onClick={() => {
                  setDocMode("billing");
                  setDocModePinnedByUser(true);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase transition-colors cursor-pointer ${
                  docMode === "billing"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Tax Invoice
              </button>
              <button
                type="button"
                onClick={() => {
                  setDocMode("quotation");
                  setDocModePinnedByUser(true);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase transition-colors cursor-pointer ${
                  docMode === "quotation"
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Sales Quotation
              </button>
            </div>

            {/* Source Input Mode Toggle: Paste Text vs Photo / PDF */}
            <div className="inline-flex items-center bg-secondary/70 border border-border rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("text");
                  setTimeout(() => textAreaRef.current?.focus(), 40);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                  activeTab === "text"
                    ? "bg-card text-foreground shadow-xs border border-border/70"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <AlignLeft size={12} /> Paste Text
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("image")}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                  activeTab === "image"
                    ? "bg-card text-foreground shadow-xs border border-border/70"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <ImageIcon size={12} /> Photo / PDF
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Order Slip Scanner"
              className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] text-muted-foreground hover:text-foreground rounded-lg hover:bg-secondary transition-colors shrink-0 cursor-pointer"
            >
              <X size={19} />
            </button>
          </div>
        </div>

        {/* Hidden file input always present for accept="image/*,application/pdf,.pdf" */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void processDocumentFile(file);
          }}
        />

        {/* BODY: Full-width Invoice/Quotation layout in Paste Text mode; Side-by-side preview in Photo/PDF mode */}
        {activeTab === "text" ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-3 sm:p-4 gap-2.5 bg-background">
            {/* Collapsible Top Paste Ribbon (gives 100% full width to the Invoice / Quotation sheet below!) */}
            <div className="bg-secondary/20 border border-border rounded-lg p-2.5 flex-shrink-0 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] tabular-nums font-bold text-foreground uppercase flex items-center gap-1.5">
                  <ClipboardPaste size={14} className="text-primary" /> PASTE ORDER / {docLabelUpper} TEXT
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handlePasteFromClipboard}
                    className="px-2.5 py-1 bg-card hover:bg-secondary border border-border rounded-md text-xs font-semibold text-foreground flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ClipboardPaste size={13} /> Paste Clipboard
                  </button>
                  <button
                    type="button"
                    onClick={() => void triggerTextScan(orderText)}
                    disabled={isScanning || !orderText.trim()}
                    className="px-3 py-1 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white font-bold text-xs rounded-md shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    {isScanning ? (
                      <>
                        <RefreshCw size={13} className="animate-spin" /> Extracting...
                      </>
                    ) : (
                      <>
                        <SlidersHorizontal size={13} /> Extract into {docLabel}{" "}
                        <span className="text-[9px] bg-[#0d1410]/20 px-1 py-0.2 rounded">[ENTER]</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void triggerTextScan(orderText, { autoLoadIfAllMatched: true })}
                    disabled={isScanning || !orderText.trim()}
                    title="Extract and immediately load straight into the live Invoice cart if all products match"
                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-md shadow-xs transition-all flex items-center gap-1 cursor-pointer"
                  >
                    <CircleCheck size={13} /> Extract &amp; Load Now
                  </button>
                  {orderText.trim() && items.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void triggerTextScan(orderText, { forceAI: true })}
                      disabled={isScanning}
                      title="Re-read pasted text using AI if items look unstructured"
                      className="px-2 py-1 bg-card hover:bg-secondary border border-border rounded-md text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      AI Re-read
                    </button>
                  )}
                  {items.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPasteBoxCollapsed((prev) => !prev)}
                      className="px-2.5 py-1 bg-secondary hover:bg-secondary/80 border border-border rounded-md text-xs font-semibold text-foreground cursor-pointer"
                    >
                      {pasteBoxCollapsed ? "Show Pasted Text" : "Hide Paste Box"}
                    </button>
                  )}
                  {orderText && (
                    <button
                      type="button"
                      onClick={() => {
                        setOrderText("");
                        setItems([]);
                        setPasteBoxCollapsed(false);
                      }}
                      className="p-1.5 hover:bg-destructive/15 text-destructive rounded-md transition-colors cursor-pointer"
                      title="Clear pasted text & rows"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>

              {!pasteBoxCollapsed && (
                <div className="space-y-1">
                  <textarea
                    ref={textAreaRef}
                    rows={items.length > 0 ? 3 : 5}
                    value={orderText}
                    onChange={(e) => setOrderText(e.target.value)}
                    onPaste={(e) => {
                      const pasted = extractPlainTextFromClipboard(e.clipboardData);
                      if (!pasted.trim()) return;
                      e.preventDefault();
                      e.stopPropagation();
                      const el = e.currentTarget;
                      const start = typeof el.selectionStart === "number" ? el.selectionStart : orderText.length;
                      const end = typeof el.selectionEnd === "number" ? el.selectionEnd : orderText.length;
                      const isUpper =
                        typeof document !== "undefined" &&
                        document.documentElement.getAttribute("data-uppercase-mode") === "true";
                      const normalizedPaste = isUpper ? pasted.toUpperCase() : pasted;
                      const wasEmpty = !orderText.trim();
                      const nextVal = `${orderText.slice(0, start)}${normalizedPaste}${orderText.slice(end)}`;
                      setOrderText(nextVal);
                      if (wasEmpty && nextVal.trim()) {
                        void triggerTextScan(nextVal);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (
                        (e.key === "Enter" || e.code === "NumpadEnter") &&
                        !e.shiftKey &&
                        !e.altKey
                      ) {
                        if (orderText.trim() && !isScanning) {
                          e.preventDefault();
                          e.stopPropagation();
                          void triggerTextScan(orderText);
                        }
                      }
                    }}
                    placeholder={getOrderSlipSamplePlaceholder(
                      docMode === "quotation" ? "quotation" : "invoice"
                    )}
                    className="w-full p-2.5 border border-border rounded-lg bg-card text-foreground text-xs font-mono leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground px-0.5">
                    <span>
                      Press <kbd className="font-mono bg-card border border-border px-1 rounded">Enter</kbd> to extract instantly ·{" "}
                      <kbd className="font-mono bg-card border border-border px-1 rounded">Shift+Enter</kbd> for new line
                    </span>
                    <span>Extracts in exact {docLabel} columns</span>
                  </div>
                </div>
              )}
            </div>

            {/* Full-Width Invoice / Quotation Workspace */}
            {invoiceQuotationWorkspace}
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-3 sm:p-4 gap-2.5 bg-background">
            {/* Compact Top Upload / Preview Ribbon — keeps the Invoice / Quotation Sheet full-width */}
            <div
              className="bg-secondary/20 border border-border rounded-lg p-2.5 flex-shrink-0 space-y-2"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) void processDocumentFile(file);
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ImageIcon size={15} className="text-primary shrink-0" />
                  <span className="text-[11px] tabular-nums font-bold text-foreground uppercase truncate">
                    {uploadedFileName
                      ? `SOURCE FILE: ${uploadedFileName}`
                      : `UPLOAD ${docLabelUpper} / ORDER SLIP (IMAGE OR PDF · CTRL+V)`}
                  </span>
                  {isScanning && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-primary">
                      <RefreshCw size={12} className="animate-spin" /> {scanProgressMessage}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1 bg-primary hover:bg-primary/90 text-white font-bold text-xs rounded-md shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload size={13} /> {uploadedFileName ? "Replace Image / PDF" : "Select Image / PDF"}
                  </button>
                  {(imagePreview || uploadedIsPdf) && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowSlipPreview((prev) => !prev)}
                        className="px-2.5 py-1 bg-card hover:bg-secondary border border-border rounded-md text-xs font-semibold text-foreground cursor-pointer"
                      >
                        {showSlipPreview ? "Hide Original Slip" : "Show Original Slip"}
                      </button>
                      {showSlipPreview && imagePreview && (
                        <div className="flex items-center gap-0.5 bg-card border border-border rounded-md p-0.5 text-xs">
                          <button
                            type="button"
                            onClick={() => setZoomLevel((prev) => Math.min(2.5, prev + 0.25))}
                            className="p-1 hover:bg-secondary rounded text-muted-foreground hover:text-foreground cursor-pointer"
                            title="Zoom In"
                          >
                            <ZoomIn size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setZoomLevel((prev) => Math.max(0.5, prev - 0.25))}
                            className="p-1 hover:bg-secondary rounded text-muted-foreground hover:text-foreground cursor-pointer"
                            title="Zoom Out"
                          >
                            <ZoomOut size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRotation((prev) => (prev + 90) % 360)}
                            className="p-1 hover:bg-secondary rounded text-muted-foreground hover:text-foreground cursor-pointer"
                            title="Rotate Image"
                          >
                            <RotateCw size={13} />
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setImagePreview(null);
                          setUploadedFileName("");
                          setUploadedIsPdf(false);
                          setShowSlipPreview(true);
                          setItems([]);
                        }}
                        className="p-1.5 hover:bg-destructive/15 text-destructive rounded-md cursor-pointer"
                        title="Clear Document"
                      >
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Optional Collapsible Preview Area (or Drop Prompt when no file yet) */}
              {!imagePreview && !uploadedIsPdf ? (
                <div className="border border-dashed border-primary/30 rounded-lg px-4 py-2.5 bg-card/70 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    Drag &amp; drop an image or PDF here, click <strong className="text-foreground">Select Image / PDF</strong>, or press{" "}
                    <kbd className="bg-secondary border border-border px-1.5 py-0.5 rounded font-mono text-[10px] text-foreground">
                      Ctrl + V
                    </kbd>{" "}
                    to paste directly into the {docLabel} sheet below.
                  </span>
                </div>
              ) : showSlipPreview ? (
                <div className="h-44 border border-border rounded-lg overflow-auto bg-[#0d1410]/20 flex items-center justify-center p-2 relative">
                  {imagePreview ? (
                    <img
                      src={imagePreview}
                      alt="Order Slip"
                      className="max-h-full transition-transform duration-200 object-contain rounded"
                      style={{
                        transform: `scale(${zoomLevel}) rotate(${rotation}deg)`,
                        transformOrigin: "center center",
                      }}
                    />
                  ) : (
                    <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                      <FileText size={20} className="text-primary" />
                      <span>{uploadedFileName || `${docLabel} PDF`}</span>
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            {/* Full-Width Invoice / Quotation Workspace */}
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden border border-border rounded-lg p-3 bg-card shadow-xs">
              {invoiceQuotationWorkspace}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
