import React, { useState, useEffect, useMemo, useRef } from "react";
import { Upload, Image as ImageIcon, SlidersHorizontal, X, CircleCheck, AlertCircle, Plus, Trash2, ZoomIn, ZoomOut, RotateCw, RefreshCw, FileText, CheckCheck, HelpCircle, ClipboardPaste, AlignLeft } from "lucide-react";
import { toast } from "sonner";
import { formatPackedStock } from "../packingUtils";
import { fmtAmount, getCompanyGodowns, getGodownDisplayName } from "../utils/appUtils";
import { DDMMYYYYDateInput } from "./SharedWidgets";
import { Select } from "./SearchableSelect";

export interface Product {
  id: string;
  name: string;
  category: string;
  unit: string;
  buyPrice: number;
  sellPrice: number;
  stock: number;
  godownStocks?: Record<string, number>;
}

export interface Customer {
  id: string;
  name: string;
  address?: string;
  phone?: string;
  gstNo?: string;
}

export interface VerifiedItem {
  id: string;
  rawName: string;
  productId: string;
  productName: string;
  quantity: number;
  packingType: string;
  pricePerUnit: number;
  confidence: number; // 0 to 100
  godown?: string;
  expiryDate?: string;
}

interface AIOrderSlipScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: "image" | "text";
  products: Product[];
  customers: Customer[];
  activeCompanyId: string;
  onConfirmAndLoadCart: (data: {
    customer?: Customer;
    customerSearchName?: string;
    salesPerson?: string;
    paymentType?: "cash" | "credit" | "online" | "cheque" | "transfer";
    date?: string;
    poNumber?: string;
    items: Array<{
      productId: string;
      productName: string;
      quantity: number;
      packingType: string;
      pricePerUnit: number;
      gstPercent: number;
      subTotal: number;
      grandTotal: number;
      godown?: string;
      expiryDate?: string;
    }>;
  }) => void;
}

export default function AIOrderSlipScannerModal({
  isOpen,
  onClose,
  initialTab = "image",
  products = [],
  customers = [],
  activeCompanyId,
  onConfirmAndLoadCart,
}: AIOrderSlipScannerModalProps) {
  const [activeTab, setActiveTab] = useState<"image" | "text">(initialTab);
  const [orderText, setOrderText] = useState<string>("");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgressMessage, setScanProgressMessage] = useState("Reading order slip and matching against product stock...");

  // Zoom & Pan state
  const [zoomLevel, setZoomLevel] = useState(1);
  const [rotation, setRotation] = useState(0);

  // Extracted Header Info
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [guestCustomerName, setGuestCustomerName] = useState<string>("");
  const [salesPerson, setSalesPerson] = useState<string>("");
  const [paymentType, setPaymentType] = useState<"cash" | "credit">("cash");
  const [poNumber, setPoNumber] = useState<string>("");
  const [orderDate, setOrderDate] = useState<string>(new Date().toISOString().split("T")[0]);

  // Verified Items Array
  const [items, setItems] = useState<VerifiedItem[]>([]);
  const companyGodowns = useMemo(() => {
    const list = getCompanyGodowns(activeCompanyId);
    return list.length > 0 ? list : ["CGD"];
  }, [activeCompanyId]);
  const [bulkGodown, setBulkGodown] = useState<string>("");
  const [bulkExpiryDate, setBulkExpiryDate] = useState<string>("");

  const applyGodownToAll = (g: string) => {
    setBulkGodown(g);
    if (!g) return;
    setItems(prev => prev.map(it => ({ ...it, godown: g })));
  };

  const applyExpiryToAll = (exp: string) => {
    setBulkExpiryDate(exp);
    setItems(prev => prev.map(it => ({ ...it, expiryDate: exp })));
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);

  // Sync active tab whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    if (initialTab === "text") {
      const t = setTimeout(() => textAreaRef.current?.focus(), 60);
      return () => clearTimeout(t);
    }
  }, [isOpen, initialTab]);

  // Focus and Paste Listener for Ctrl+V (supports both image screenshots and plain text orders)
  useEffect(() => {
    if (!isOpen) return;

    const handlePaste = (e: ClipboardEvent) => {
      const clipboardItems = e.clipboardData?.items;
      if (clipboardItems) {
        for (let i = 0; i < clipboardItems.length; i++) {
          const item = clipboardItems[i];
          if (item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file) {
              setActiveTab("image");
              void processImageFile(file);
              toast.success("Image pasted from clipboard!");
              return;
            }
          }
        }
      }

      // If pasting plain text outside an input/textarea/select, switch to Paste Text tab and extract
      const activeEl = document.activeElement as HTMLElement | null;
      const isTypingInField =
        activeEl &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.tagName === "SELECT" ||
          activeEl.isContentEditable);

      if (!isTypingInField) {
        const plainText = e.clipboardData?.getData("text/plain")?.trim();
        if (plainText) {
          e.preventDefault();
          setActiveTab("text");
          setOrderText(plainText);
          void triggerTextScan(plainText);
        }
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [isOpen, products, customers]);

  // Keyboard shortcuts: Escape to close, Ctrl+Enter to confirm
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        handleConfirm();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, items, selectedCustomerId, guestCustomerName, salesPerson, paymentType, poNumber]);

  if (!isOpen) return null;

  // Helper catalog matcher for finding products in company database
  const matchProductInCatalog = (rawText: string): { product: Product | null; confidence: number } => {
    if (!rawText || products.length === 0) return { product: null, confidence: 0 };

    const cleanRaw = rawText.toLowerCase().trim();

    // 1. Exact Name match
    const exact = products.find(p => p.name.toLowerCase().trim() === cleanRaw);
    if (exact) return { product: exact, confidence: 100 };

    // 2. Substring match
    const substringMatch = products.find(
      p => p.name.length >= 3 && (p.name.toLowerCase().includes(cleanRaw) || cleanRaw.includes(p.name.toLowerCase()))
    );
    if (substringMatch) return { product: substringMatch, confidence: 85 };

    // 3. Word token similarity match
    const rawTokens = cleanRaw.split(/[\s,.\-_/()\[\]]+/).filter(t => t.length >= 3 && !/^\d+$/.test(t));
    if (rawTokens.length === 0) return { product: null, confidence: 0 };

    let bestProduct: Product | null = null;
    let bestScore = 0;

    products.forEach(p => {
      const pTokens = p.name.toLowerCase().split(/[\s,.\-_/()\[\]]+/).filter(t => t.length >= 3 && !/^\d+$/.test(t));
      let matches = 0;
      rawTokens.forEach(rt => {
        if (pTokens.some(pt => pt.includes(rt) || rt.includes(pt))) {
          matches++;
        }
      });
      if (matches > 0) {
        const score = Math.round((matches / Math.max(rawTokens.length, pTokens.length)) * 100);
        if (score > bestScore) {
          bestScore = score;
          bestProduct = p;
        }
      }
    });

    if (bestProduct && bestScore >= 25) {
      return { product: bestProduct, confidence: Math.min(95, Math.max(50, bestScore)) };
    }

    return { product: null, confidence: 0 };
  };

  // Deterministic parser for pasted text orders and OCR lines
  const parseOrderTextLines = (rawText: string) => {
    const rawLines = rawText.split(/\r?\n/).map(l => l.trim()).filter(l => l.length >= 2);
    const parsedItems: Array<{ rawName: string; quantity: number; unit?: string; rate: number }> = [];
    let detectedCustomer = "";
    let detectedSalesPerson = "";
    let detectedPoNumber = "";
    let detectedPaymentType: "cash" | "credit" | null = null;

    rawLines.forEach(line => {
      const customerMatch = line.match(/^(?:customer|client|party|buyer|shop|resort|hotel|to)\s*[:\-]\s*(.+)$/i);
      if (customerMatch && customerMatch[1].trim().length >= 2) {
        detectedCustomer = customerMatch[1].trim();
        return;
      }

      const staffMatch = line.match(/^(?:sales\s*person|staff|agent|rep)\s*[:\-]\s*(.+)$/i);
      if (staffMatch && staffMatch[1].trim().length >= 2) {
        detectedSalesPerson = staffMatch[1].trim();
        return;
      }

      const poMatch = line.match(/^(?:po|po\s*#|order\s*no|lpo)\s*[:\-]\s*(.+)$/i);
      if (poMatch && poMatch[1].trim().length >= 1) {
        detectedPoNumber = poMatch[1].trim();
        return;
      }

      const payMatch = line.match(/^(?:payment|pay\s*mode|terms?)\s*[:\-]\s*(cash|credit)\b/i);
      if (payMatch) {
        detectedPaymentType = payMatch[1].toLowerCase() === "credit" ? "credit" : "cash";
        return;
      }
      if (/^(?:credit\s*sale|on\s*credit|credit)$/i.test(line)) {
        detectedPaymentType = "credit";
        return;
      }
      if (/^(?:cash\s*sale|cash)$/i.test(line)) {
        detectedPaymentType = "cash";
        return;
      }

      // Clean prefixes e.g. "2)" or "-" and trailing timestamps e.g. "4:50 pm"
      let cleanLine = line
        .replace(/^\d+[\)\.\-]\s*/, "")
        .replace(/^[=\-*•]\s*/, "")
        .replace(/\s+\d{1,2}:\d{2}\s*(?:am|pm)?$/i, "")
        .trim();

      // Skip header / summary / greeting noise lines
      if (/^(?:total|subtotal|grand\s*total|sl|no|description|product|item|qty|rate|amount|price|date|invoice|page|phone|address|tel|fax|hi|hello|dear|thanks|thank\s*you|please\s*send|order\s*list|regards)\b/i.test(cleanLine)) {
        return;
      }

      if (cleanLine.length < 2) return;

      let qty = 1;
      let unit = "";
      let mainText = cleanLine;

      // Extract explicit "@ rate" or trailing decimal rate (e.g. "@ 150" or "120.00")
      let rate = 0;
      const atRateMatch = cleanLine.match(/(.*?)\s*@\s*(?:mvr|rf|usd)?\s*(\d+(?:\.\d{1,4})?)\s*$/i);
      if (atRateMatch && atRateMatch[1].trim().length >= 2) {
        cleanLine = atRateMatch[1].trim();
        rate = parseFloat(atRateMatch[2]);
        mainText = cleanLine;
      } else {
        const rateMatch = cleanLine.match(/(.*?)\s+(\d+\.\d{2,4})$/);
        if (rateMatch && rateMatch[1].trim().length >= 2) {
          cleanLine = rateMatch[1].trim();
          rate = parseFloat(rateMatch[2]);
          mainText = cleanLine;
        }
      }

      // Case A: Trailing quantity with or without separator/unit (e.g. "Cinnamon - 10 kg", "banana 12kg", "cashew x 5 tin")
      const trailingQtyMatch = cleanLine.match(/(.*?)(?:\s*[-–:,]\s*|\s+(?:x|\*|qty)?\s*)(\d+(?:\.\d+)?)\s*([a-zA-Z]{1,10})?$/i);
      // Case B: Leading quantity with or without unit (e.g. "12kg banana", "10 kg Ceylon Cinnamon", "5 tin Cashew")
      const leadingQtyMatch = cleanLine.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]{1,10})?\s*(?:x|\*|-)?\s+(.+)/i);

      if (leadingQtyMatch && leadingQtyMatch[3].trim().length >= 2) {
        qty = parseFloat(leadingQtyMatch[1]);
        unit = (leadingQtyMatch[2] || "").toLowerCase();
        mainText = leadingQtyMatch[3].trim();
      } else if (trailingQtyMatch && trailingQtyMatch[1].trim().length >= 2) {
        mainText = trailingQtyMatch[1].trim();
        qty = parseFloat(trailingQtyMatch[2]);
        unit = (trailingQtyMatch[3] || "").toLowerCase();
      }

      const rawName = mainText
        .replace(/\s+\d+(?:\.\d+)?\s*(?:kg|kgs|g|gm|lb|bags?|crates?|bunches?|tins?|pcs?|pkts?|boxes?|ctn|ctns?|btl|ltr|l)\b/gi, "")
        .replace(/[\s\-_:,]+$/, "")
        .trim();

      if (rawName.length >= 2 && !/^\d+$/.test(rawName)) {
        parsedItems.push({
          rawName,
          quantity: qty > 0 ? qty : 1,
          unit: unit || undefined,
          rate: rate > 0 ? rate : 0,
        });
      }
    });

    return {
      items: parsedItems,
      customerName: detectedCustomer,
      salesPerson: detectedSalesPerson,
      poNumber: detectedPoNumber,
      paymentType: detectedPaymentType,
    };
  };

  const applyExtractedOrderData = (
    extractedLines: Array<{ rawName: string; quantity: number; unit?: string; rate?: number }>,
    meta: { customerName?: string; salesPerson?: string; paymentType?: string | null; poNumber?: string }
  ) => {
    if (meta.customerName) {
      const cust = customers.find(
        c =>
          c.name.toLowerCase().includes(meta.customerName!.toLowerCase()) ||
          meta.customerName!.toLowerCase().includes(c.name.toLowerCase())
      );
      if (cust) {
        setSelectedCustomerId(cust.id);
        setGuestCustomerName("");
      } else {
        setSelectedCustomerId("");
        setGuestCustomerName(meta.customerName);
      }
    }

    if (meta.salesPerson) setSalesPerson(meta.salesPerson);
    if (meta.paymentType === "credit" || meta.paymentType === "cash") setPaymentType(meta.paymentType);
    if (meta.poNumber) setPoNumber(meta.poNumber);

    const verifiedList: VerifiedItem[] = extractedLines.map((it, idx) => {
      const raw = it.rawName || `Item #${idx + 1}`;
      const { product, confidence } = matchProductInCatalog(raw);
      const qty = Number(it.quantity) || 1;
      const rate = Number(it.rate) || (product ? product.sellPrice : 0);
      const packing = it.unit || (product ? product.unit : "Unit");

      return {
        id: `vitem_${Date.now()}_${idx}`,
        rawName: raw,
        productId: product ? product.id : "",
        productName: product ? product.name : raw,
        quantity: qty,
        packingType: packing,
        pricePerUnit: rate,
        confidence: product ? confidence : 0,
        godown: bulkGodown || companyGodowns[0] || "CGD",
        expiryDate: bulkExpiryDate || "",
      };
    });

    setItems(verifiedList);
    return verifiedList;
  };

  const runLocalTesseractOCR = async (base64Data: string) => {
    setScanProgressMessage("Reading order slip text...");
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("eng");
      const ret = await worker.recognize(base64Data);
      await worker.terminate();

      const ocrText = ret.data.text || "";
      if (!ocrText.trim()) return [];
      return parseOrderTextLines(ocrText).items;
    } catch (err) {
      console.error("Local OCR error:", err);
      return [];
    }
  };

  const triggerTextScan = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      toast.error("Please paste or type an order message first.");
      return;
    }

    setIsScanning(true);
    setScanProgressMessage("Extracting line items from text order...");

    let extractedLines: Array<{ rawName: string; quantity: number; unit?: string; rate?: number }> = [];
    const localParsed = parseOrderTextLines(trimmed);
    let meta: { customerName?: string; salesPerson?: string; paymentType?: string | null; poNumber?: string } = {
      customerName: localParsed.customerName || undefined,
      salesPerson: localParsed.salesPerson || undefined,
      paymentType: localParsed.paymentType,
      poNumber: localParsed.poNumber || undefined,
    };

    // 1. Try backend AI text order extraction
    try {
      const res = await fetch("/api/ai/scan-order-slip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.customerName) meta.customerName = data.customerName;
        if (data.salesPerson) meta.salesPerson = data.salesPerson;
        if (data.paymentType === "credit" || data.paymentType === "cash") meta.paymentType = data.paymentType;
        if (data.poNumber) meta.poNumber = data.poNumber;
        if (data.items && Array.isArray(data.items) && data.items.length > 0) {
          extractedLines = data.items;
        }
      }
    } catch (err) {
      console.warn("Backend text order extraction fallback:", err);
    }

    // 2. Fallback to local deterministic text parser if backend returned no items
    if (extractedLines.length === 0) {
      extractedLines = localParsed.items;
    }

    if (extractedLines.length > 0) {
      const verifiedList = applyExtractedOrderData(extractedLines, meta);
      toast.success(`Extracted ${verifiedList.length} item${verifiedList.length === 1 ? "" : "s"} from pasted order text.`);
    } else {
      toast.error("Could not find product lines in the text. Format each item on its own line (e.g. '10 kg Cinnamon').");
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
        toast.info("Clipboard is empty. Copy an order message first.");
        return;
      }
      setOrderText(clipText);
      await triggerTextScan(clipText);
    } catch {
      toast.info("Clipboard access blocked by browser. Click the box and press Ctrl+V.");
      textAreaRef.current?.focus();
    }
  };

  const processImageFile = async (file: File) => {
    setImageFile(file);
    setItems([]); // Clear previous items immediately
    const reader = new FileReader();
    reader.onload = async (e) => {
      const base64Data = e.target?.result as string;
      setImagePreview(base64Data);
      setZoomLevel(1);
      setRotation(0);
      await triggerAIScan(base64Data, file.type);
    };
    reader.readAsDataURL(file);
  };

  const triggerAIScan = async (base64Data: string, mimeType: string) => {
    setIsScanning(true);
    setScanProgressMessage("AI Vision Reading Order Slip & Extracting Items...");

    let extractedLines: Array<{ rawName: string; quantity: number; unit?: string; rate?: number }> = [];

    // 1. Try Backend Vision endpoint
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
        
        if (data.customerName) {
          const cust = customers.find(
            c => c.name.toLowerCase().includes(data.customerName.toLowerCase()) || data.customerName.toLowerCase().includes(c.name.toLowerCase())
          );
          if (cust) setSelectedCustomerId(cust.id);
          else setGuestCustomerName(data.customerName);
        }

        if (data.salesPerson) setSalesPerson(data.salesPerson);
        if (data.paymentType === "credit" || data.paymentType === "cash") setPaymentType(data.paymentType);
        if (data.poNumber) setPoNumber(data.poNumber);

        if (data.items && Array.isArray(data.items) && data.items.length > 0) {
          extractedLines = data.items;
        }
      }
    } catch (err) {
      console.warn("Backend AI scan endpoint error, running local OCR fallback:", err);
    }

    // 2. If server AI returned no items, run local OCR on image pixels
    if (extractedLines.length === 0) {
      extractedLines = await runLocalTesseractOCR(base64Data);
    }

    // 3. Map extracted lines strictly against company product catalog (NO dummy defaults!)
    if (extractedLines.length > 0) {
      const verifiedList: VerifiedItem[] = extractedLines.map((it, idx) => {
        const raw = it.rawName || `Item #${idx + 1}`;
        const { product, confidence } = matchProductInCatalog(raw);
        const qty = Number(it.quantity) || 1;
        const rate = Number(it.rate) || (product ? product.sellPrice : 0);
        const packing = it.unit || (product ? product.unit : "Unit");

        return {
          id: `vitem_${Date.now()}_${idx}`,
          rawName: raw,
          productId: product ? product.id : "", // Empty string if no catalog match (Select Product)
          productName: product ? product.name : raw,
          quantity: qty,
          packingType: packing,
          pricePerUnit: rate,
          confidence: product ? confidence : 0,
          godown: bulkGodown || companyGodowns[0] || "CGD",
          expiryDate: bulkExpiryDate || "",
        };
      });

      setItems(verifiedList);
      toast.success(`Extracted ${verifiedList.length} products from order slip image! Please review & verify.`);
    } else {
      toast.error("Could not read text from image. Please ensure image is clear or add items manually.");
      setItems([]);
    }

    setIsScanning(false);
  };

  const handleProductChange = (itemId: string, newProductId: string) => {
    const p = products.find(prod => prod.id === newProductId);

    setItems(prev =>
      prev.map(it => {
        if (it.id === itemId) {
          if (!p) {
            return {
              ...it,
              productId: "",
              productName: it.rawName,
              confidence: 0,
            };
          }
          return {
            ...it,
            productId: p.id,
            productName: p.name,
            pricePerUnit: p.sellPrice || it.pricePerUnit,
            packingType: p.unit || it.packingType,
            confidence: 100, // User verified
          };
        }
        return it;
      })
    );
  };

  const handleItemUpdate = (itemId: string, field: keyof VerifiedItem, value: any) => {
    setItems(prev =>
      prev.map(it => {
        if (it.id === itemId) {
          return { ...it, [field]: value };
        }
        return it;
      })
    );
  };

  const handleRemoveItem = (itemId: string) => {
    setItems(prev => prev.filter(it => it.id !== itemId));
  };

  const handleAddNewItem = () => {
    const newItem: VerifiedItem = {
      id: `vitem_new_${Date.now()}`,
      rawName: "",
      productId: products[0]?.id || "",
      productName: products[0]?.name || "Select Product",
      quantity: 1,
      packingType: products[0]?.unit || "Unit",
      pricePerUnit: products[0]?.sellPrice || 0,
      confidence: 100,
      godown: bulkGodown || companyGodowns[0] || "CGD",
      expiryDate: bulkExpiryDate || "",
    };
    setItems(prev => [...prev, newItem]);
  };

  const handleConfirm = () => {
    if (items.length === 0) {
      toast.error("Please scan an order slip or add at least one item!");
      return;
    }

    // Check if any item has unassigned product
    const unassigned = items.find(it => !it.productId);
    if (unassigned) {
      toast.error(`Please select a registered product in stock for line "${unassigned.rawName || 'Item'}"!`);
      return;
    }

    const matchedCustomer = customers.find(c => c.id === selectedCustomerId);

    const formattedCartItems = items.map(it => {
      const p = products.find(prod => prod.id === it.productId);
      const subTotal = (it.quantity || 1) * (it.pricePerUnit || 0);
      return {
        productId: it.productId,
        productName: p?.name || it.productName || "Product",
        quantity: Number(it.quantity) || 1,
        packingType: it.packingType || p?.unit || "Unit",
        pricePerUnit: Number(it.pricePerUnit) || 0,
        gstPercent: 0,
        subTotal,
        grandTotal: subTotal,
        godown: it.godown || bulkGodown || companyGodowns[0] || "CGD",
        expiryDate: it.expiryDate || undefined,
      };
    });

    onConfirmAndLoadCart({
      customer: matchedCustomer,
      customerSearchName: matchedCustomer ? matchedCustomer.name : guestCustomerName,
      salesPerson: salesPerson.trim() || undefined,
      paymentType,
      date: orderDate,
      poNumber: poNumber.trim() || undefined,
      items: formattedCartItems,
    });

    toast.success(`Loaded ${formattedCartItems.length} product${formattedCartItems.length === 1 ? "" : "s"} into Sales Billing Cart.`);
    onClose();
  };

  const totalAmount = items.reduce((acc, it) => acc + (it.quantity * it.pricePerUnit), 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Order Slip Scanner and Text Importer"
      className="fixed inset-0 z-[110] flex items-center justify-center bg-[#0d1410]/75 p-2.5 sm:p-4 overscroll-contain animate-in fade-in duration-150"
    >
      <div className="bg-card border border-border rounded-lg shadow-2xl w-full max-w-6xl h-[92dvh] flex flex-col overflow-hidden font-sans text-foreground animate-in fade-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 sm:py-3.5 border-b border-border bg-card flex items-center justify-between gap-2 flex-shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <SlidersHorizontal size={18} className="text-primary shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-foreground truncate">
                {activeTab === "text" ? "Text Order Importer" : "Order Slip Scanner"}
              </h2>
              <p className="text-xs text-muted-foreground truncate">
                Upload a slip photo, paste a screenshot (<kbd className="font-mono bg-secondary border border-border px-1 rounded text-[10px]">Ctrl+V</kbd>), or paste order text to populate line items
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Order Slip Scanner"
            className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] text-muted-foreground hover:text-foreground rounded-lg hover:bg-secondary transition-colors shrink-0 cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Main Content: Split 2 Columns */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-0 overflow-y-auto lg:overflow-hidden overscroll-contain bg-background">
          
          {/* LEFT COLUMN: Mode Switcher + Image Viewer OR Text Order Paste (5 Cols) */}
          <div className="lg:col-span-5 border-r border-border bg-secondary/15 flex flex-col overflow-hidden p-4">
            {/* Mode Switcher */}
            <div className="flex items-center gap-1.5 bg-card border border-border rounded-lg p-1 mb-3 flex-shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab("image")}
                className={`flex-1 py-1.5 px-2.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === "image"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                }`}
              >
                <ImageIcon size={13} /> Photo / Screenshot
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("text");
                  setTimeout(() => textAreaRef.current?.focus(), 40);
                }}
                className={`flex-1 py-1.5 px-2.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === "text"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                }`}
              >
                <AlignLeft size={13} /> Paste Text Order
              </button>
            </div>

            {activeTab === "image" ? (
              <>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs tabular-nums font-bold text-muted-foreground uppercase flex items-center gap-1.5">
                    <ImageIcon size={14} className="text-primary" /> ORDER SLIP DOCUMENT / PHOTO
                  </span>
                  {imagePreview && (
                    <div className="flex items-center gap-1 bg-card border border-border rounded-lg p-1 text-xs">
                      <button
                        type="button"
                        onClick={() => setZoomLevel(prev => Math.min(2.5, prev + 0.25))}
                        className="p-1 hover:bg-secondary rounded text-muted-foreground hover:text-foreground"
                        title="Zoom In"
                      >
                        <ZoomIn size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setZoomLevel(prev => Math.max(0.5, prev - 0.25))}
                        className="p-1 hover:bg-secondary rounded text-muted-foreground hover:text-foreground"
                        title="Zoom Out"
                      >
                        <ZoomOut size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRotation(prev => (prev + 90) % 360)}
                        className="p-1 hover:bg-secondary rounded text-muted-foreground hover:text-foreground"
                        title="Rotate Image"
                      >
                        <RotateCw size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => { setImagePreview(null); setImageFile(null); setItems([]); }}
                        className="p-1 hover:bg-destructive/20 text-destructive rounded"
                        title="Clear Image"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Drop / Preview Area */}
                <div
                  className={`flex-1 border-2 border-dashed rounded-lg overflow-hidden relative flex flex-col items-center justify-center transition-all ${
                    imagePreview ? "border-primary/25 bg-[#0d1410]/40" : "border-border hover:border-primary/40 bg-card/50"
                  }`}
                  onDragOver={e => e.preventDefault()}
                  onDrop={e => {
                    e.preventDefault();
                    const file = e.dataTransfer.files?.[0];
                    if (file) processImageFile(file);
                  }}
                >
                  {imagePreview ? (
                    <div className="w-full h-full overflow-auto flex items-center justify-center p-2 relative">
                      <img
                        src={imagePreview}
                        alt="Order Slip"
                        className="max-w-none transition-transform duration-200 object-contain rounded"
                        style={{
                          transform: `scale(${zoomLevel}) rotate(${rotation}deg)`,
                          transformOrigin: "center center",
                        }}
                      />
                      {isScanning && (
                        <div className="absolute inset-0 bg-[#0d1410]/60 flex flex-col items-center justify-center text-white space-y-3 z-20 p-4 text-center">
                          <RefreshCw size={36} className="animate-spin text-primary" />
                          <p className="text-sm font-bold tracking-wide">{scanProgressMessage}</p>
                          <p className="text-xs text-primary tabular-nums">Matching against company stock items</p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-center p-6 space-y-4">
                      <div className="w-16 h-16 rounded-lg bg-primary/10 text-primary flex items-center justify-center mx-auto border border-primary/25 shadow-inner">
                        <Upload size={30} />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-foreground mb-1">
                          Drag & Drop order screenshot or slip photo
                        </p>
                        <p className="text-xs text-muted-foreground">
                          or press <kbd className="bg-muted px-1.5 py-0.5 rounded tabular-nums text-[11px] text-foreground">Ctrl + V</kbd> to paste directly from clipboard
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-4 py-2 bg-primary hover:bg-primary/90 text-white font-bold text-xs rounded-lg shadow transition-all flex items-center gap-2 mx-auto cursor-pointer"
                      >
                        <FileText size={16} /> Select Photo / Image
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={e => {
                          const file = e.target.files?.[0];
                          if (file) processImageFile(file);
                        }}
                      />
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col overflow-hidden gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs tabular-nums font-bold text-muted-foreground uppercase flex items-center gap-1.5">
                    <AlignLeft size={14} className="text-primary" /> ORDER MESSAGE / ITEM LIST
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handlePasteFromClipboard}
                      className="px-2.5 py-1 bg-card hover:bg-secondary border border-border rounded-md text-xs font-semibold text-foreground flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <ClipboardPaste size={13} /> Paste Clipboard
                    </button>
                    {orderText && (
                      <button
                        type="button"
                        onClick={() => { setOrderText(""); setItems([]); }}
                        className="p-1.5 hover:bg-destructive/15 text-destructive rounded-md transition-colors cursor-pointer"
                        title="Clear Text"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  ref={textAreaRef}
                  value={orderText}
                  onChange={e => setOrderText(e.target.value)}
                  placeholder={"Paste client order text here, e.g.:\nCustomer: Male Grand Resort\n10 kg Ceylon Cinnamon Quills\n5 tin Roasted Cashew W240\nPayment: Credit"}
                  className="flex-1 w-full p-3 border border-border rounded-lg bg-card text-foreground text-xs font-mono leading-relaxed resize-none focus:outline-none focus:ring-2 focus:ring-primary/50"
                />

                <button
                  type="button"
                  onClick={() => void triggerTextScan(orderText)}
                  disabled={isScanning || !orderText.trim()}
                  className="w-full py-2.5 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white font-bold text-xs rounded-lg shadow transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isScanning ? (
                    <>
                      <RefreshCw size={15} className="animate-spin" /> Extracting Order Items...
                    </>
                  ) : (
                    <>
                      <SlidersHorizontal size={15} /> Extract Order Items
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: Extracted Header & Verified Items Table (7 Cols) */}
          <div className="lg:col-span-7 flex flex-col overflow-hidden p-4 gap-3 bg-card">
            
            {/* Header Extracted Fields */}
            <div className="bg-secondary/30 border border-border rounded-lg p-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 flex-shrink-0">
              {/* Customer Account */}
              <div className="col-span-2">
                <label className="block text-[10px] tabular-nums font-bold text-muted-foreground uppercase mb-0.5">
                  CUSTOMER ACCOUNT
                </label>
                <Select
                  value={selectedCustomerId}
                  onChange={e => {
                    setSelectedCustomerId(e.target.value);
                    setGuestCustomerName("");
                  }}
                  className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary"
                >
                  <option value="">-- Guest Customer / Cash Sale --</option>
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ""}
                    </option>
                  ))}
                </Select>
              </div>

              {/* Payment Method */}
              <div>
                <label className="block text-[10px] tabular-nums font-bold text-muted-foreground uppercase mb-0.5">
                  PAYMENT TYPE
                </label>
                <Select
                  value={paymentType}
                  onChange={e => setPaymentType(e.target.value as "cash" | "credit")}
                  className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary"
                >
                  <option value="cash">Cash Sale</option>
                  <option value="credit">Credit Sale</option>
                </Select>
              </div>

              {/* Staff / Salesperson */}
              <div>
                <label className="block text-[10px] tabular-nums font-bold text-muted-foreground uppercase mb-0.5">
                  STAFF / AGENT
                </label>
                <input
                  type="text"
                  value={salesPerson}
                  onChange={e => setSalesPerson(e.target.value)}
                  placeholder="Sales staff..."
                  className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            {/* Verification Table Title + Bulk Godown & Expiry Controls */}
            <div className="flex flex-wrap items-end justify-between gap-2 px-1">
              <span className="text-xs tabular-nums font-bold text-foreground flex items-center gap-1.5 uppercase">
                <CircleCheck size={14} className="text-primary" /> VERIFIED PRODUCT ITEMS ({items.length})
              </span>
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[9.5px] uppercase font-bold text-muted-foreground whitespace-nowrap">Godown:</span>
                  <Select
                    value={bulkGodown || companyGodowns[0] || ""}
                    onChange={(e) => applyGodownToAll(e.target.value)}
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
                  <span className="text-[9.5px] uppercase font-bold text-muted-foreground whitespace-nowrap">Expiry:</span>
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
                  className="px-2.5 py-1 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 rounded-lg text-xs font-bold flex items-center gap-1 transition-all"
                >
                  <Plus size={14} /> Add Extra Line
                </button>
              </div>
            </div>

            {/* Items Table Container */}
            <div className="flex-1 overflow-auto border border-border rounded-lg bg-background shadow-inner">
              {items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center p-8 text-center text-muted-foreground space-y-1.5">
                  <HelpCircle size={28} className="text-muted-foreground/50" />
                  <p className="text-xs font-medium text-foreground">
                    {activeTab === "text" ? "Awaiting pasted order text" : "Awaiting order slip image"}
                  </p>
                  <p className="text-[11px]">
                    {activeTab === "text"
                      ? "Paste an order message on the left and click Extract Order Items."
                      : "Upload or paste an order slip photo on the left to extract line items."}
                  </p>
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse font-sans">
                  <thead className="bg-secondary/60 sticky top-0 z-10 text-[10px] tabular-nums uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="p-2 pl-3">Status</th>
                      <th className="p-2 min-w-[180px]">Product in Stock</th>
                      <th className="p-2 min-w-[115px]">Godown</th>
                      <th className="p-2 min-w-[115px]">Expiry Date</th>
                      <th className="p-2 w-16 text-center">Qty</th>
                      <th className="p-2 w-20">Packing</th>
                      <th className="p-2 w-20 text-right">Rate</th>
                      <th className="p-2 w-24 text-right">Total</th>
                      <th className="p-2 w-10 text-center"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {items.map((it, idx) => {
                      const isHighConf = it.productId && it.confidence >= 80;
                      const isMedConf = it.productId && it.confidence >= 40 && it.confidence < 80;

                      return (
                        <tr key={it.id} className="hover:bg-secondary/30 transition-colors">
                          
                          {/* Confidence Status Badge */}
                          <td className="p-2 pl-3 whitespace-nowrap">
                            {isHighConf ? (
                              <span className="text-[9px] tabular-nums font-bold bg-primary/20 text-primary px-1.5 py-0.5 rounded flex items-center gap-1 w-fit">
                                <CheckCheck size={10} /> Matched
                              </span>
                            ) : isMedConf ? (
                              <span className="text-[9px] tabular-nums font-bold bg-amber-500/20 text-amber-600 dark:text-amber-300 px-1.5 py-0.5 rounded flex items-center gap-1 w-fit">
                                <AlertCircle size={10} /> Verify
                              </span>
                            ) : (
                              <span className="text-[9px] tabular-nums font-bold bg-rose-500/20 text-rose-600 dark:text-rose-300 px-1.5 py-0.5 rounded flex items-center gap-1 w-fit">
                                Select
                              </span>
                            )}
                          </td>

                          {/* Product Selection */}
                          <td className="p-2">
                            <Select
                              value={it.productId}
                              onChange={e => handleProductChange(it.id, e.target.value)}
                              className={`w-full px-2 py-1 border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary truncate ${
                                !it.productId ? "border-rose-500/60 bg-rose-500/5 text-rose-600 dark:text-rose-300 font-bold" : "border-border"
                              }`}
                            >
                              <option value="">-- Select Registered Product in Stock --</option>
                              {products.map(p => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({formatPackedStock(p.stock, (p as any).packingType, p.unit)})
                                </option>
                              ))}
                            </Select>
                            {it.rawName && (
                              <span className="block text-[9px] tabular-nums text-muted-foreground truncate mt-0.5">
                                Original slip text: "{it.rawName}"
                              </span>
                            )}
                          </td>

                          {/* Godown */}
                          <td className="p-2 min-w-[115px]">
                            <Select
                              value={it.godown || companyGodowns[0] || "CGD"}
                              onChange={e => handleItemUpdate(it.id, "godown", e.target.value)}
                              className="w-full px-1.5 py-1 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary"
                            >
                              {companyGodowns.map(g => (
                                <option key={g} value={g}>
                                  {getGodownDisplayName(activeCompanyId, g)}
                                </option>
                              ))}
                            </Select>
                          </td>

                          {/* Expiry Date */}
                          <td className="p-2 min-w-[115px]">
                            <DDMMYYYYDateInput
                              allowClear
                              wrapperClassName="w-28"
                              value={it.expiryDate || ""}
                              onChange={val => handleItemUpdate(it.id, "expiryDate", val)}
                              ariaLabel={`Expiry Date for ${it.productName || "item"}`}
                              className="w-full px-1.5 py-1 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-semibold"
                            />
                          </td>

                          {/* Quantity */}
                          <td className="p-2">
                            <input
                              type="number"
                              min="1"
                              value={it.quantity}
                              onChange={e => handleItemUpdate(it.id, "quantity", Math.max(1, Number(e.target.value)))}
                              className="w-full px-2 py-1 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold text-center focus:outline-none focus:border-primary"
                            />
                          </td>

                          {/* Packing Unit */}
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.packingType}
                              onChange={e => handleItemUpdate(it.id, "packingType", e.target.value)}
                              className="w-full px-2 py-1 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:border-primary"
                            />
                          </td>

                          {/* Unit Rate */}
                          <td className="p-2">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={it.pricePerUnit}
                              onChange={e => handleItemUpdate(it.id, "pricePerUnit", Number(e.target.value))}
                              className="w-full px-2 py-1 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold text-right focus:outline-none focus:border-primary tabular-nums"
                            />
                          </td>

                          {/* Total */}
                          <td className="p-2 text-right font-mono font-bold text-foreground">
                            {fmtAmount(it.quantity * it.pricePerUnit)}
                          </td>

                          {/* Delete */}
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(it.id)}
                              className="p-1 text-muted-foreground hover:text-destructive rounded transition-colors"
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

            {/* Footer Summary & Confirm Button */}
            <div className="bg-secondary/20 border border-border rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
              <div>
                <span className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold">TOTAL ESTIMATED BILL</span>
                <span className="text-base font-bold font-mono text-primary">
                  MVR {fmtAmount(totalAmount)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 border border-border bg-secondary hover:bg-secondary/80 text-foreground font-bold text-xs rounded-lg transition-all"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={items.length === 0}
                  className="px-5 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white font-bold text-xs rounded-lg shadow-lg transition-all flex items-center gap-2 cursor-pointer"
                >
                  <CircleCheck size={16} /> CONFIRM & LOAD TO BILLING CART <span className="text-[9px] tabular-nums bg-[#0d1410]/20 px-1.5 py-0.5 rounded text-white">[CTRL+ENTER]</span>
                </button>
              </div>
            </div>

          </div>

        </div>

      </div>
    </div>
  );
}
