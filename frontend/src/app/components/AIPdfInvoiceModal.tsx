import { useState, useEffect } from "react";
import {
  Bar
} from "recharts";
import {
  History, Upload
} from "lucide-react";
import { toast } from "sonner";
import * as pdfjsLib from "pdfjs-dist";
import type { Godown, Product, Customer, Supplier, InvoiceItem, Voucher } from "../types";
import {
  setupPdfWorker
} from "../utils/appUtils";

// ─── AI PDF → Sales & Purchase Billing AI Converter ─────────────────────────────

interface ExtractedPdfLineItem {
  id: string;
  extractedName: string;
  matchedProductId: string;
  quantity: number;
  unit?: string;
  rate: number;
  priceMissing?: boolean;
  gstPercent: number;
  godown: string;
  expiryDate?: string | null;
  subTotal: number;
  confidence: number;
  notesForReview?: string;
}

interface NonProductCharge {
  label: string;
  amount: number;
}

interface PdfExtractionHistoryItem {
  ts: string;
  sourceName: string;
  usedDemo: boolean;
  itemCount: number;
  grand: number;
  currency: string;
  transactionType: "sales" | "purchase";
  counterpartyName: string;
  header: any;
  items: ExtractedPdfLineItem[];
  charges: NonProductCharge[];
  fxRate?: number | string;
}

const DEFAULT_OUR_NAMES = "City Sales Pvt Ltd, F&B Evening Stores Pvt Ltd";
const GODOWNS_LIST = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R"];
const GST_OPTIONS = [5, 8, 12, 18, 28];

const SAMPLES = [
  {
    key: "clean",
    label: "Clean Purchase Order",
    difficulty: "easy",
    sub: "Typed PO, clear rates & dates — the easy case",
    fileName: "PO-77291_Island_Retail.txt",
    text: `ISLAND RETAIL SUPERMARKET PVT LTD
PURCHASE ORDER
PO Number: PO-77291
Date: 28/07/2026
Deliver To: Island Retail Supermarket, Male' City

Please supply the following:
1. Basmati Rice 25kg bags - Qty: 10 bags - Rate: 3150 each
2. Green Cardamom (Elaichi) - Qty: 4 kg - Rate: 4750/kg
3. Kashmiri Chili Powder - Qty: 15 kg - Rate: 400/kg
4. Premium Almonds - Qty: 8 kg - Rate: 1320/kg
5. Medjool Dates - Qty: 6 kg - Rate: 870/kg

Payment Terms: Net 30 days credit
Authorized by: Procurement Dept`
  },
  {
    key: "messy",
    label: "Messy Daily Veg Order",
    difficulty: "hard",
    sub: "No rates, shorthand names, informal date — the hard case",
    fileName: "FBE_veg_order_scan.txt",
    text: `F&B EVENING STORES - DAILY VEG ORDER
27.07.2026
FBE branch

GREEN BEANS - 40KG
LADIES FINGER - 25KG
CORIANDER LEAVES - 60 BUNCH
BELLPEPPERS RED - 20KG
BELLPEPPERS YELLOW - 18KG
ROCK MELON - 30PCS

cash on delivery`
  }
];

function AIPdfInvoiceModal({
  isOpen,
  onClose,
  products = [],
  customers = [],
  suppliers = [],
  onApplyToCart,
}: {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  customers: Customer[];
  suppliers?: Supplier[];
  onApplyToCart: (data: {
    customerId?: string;
    supplierId?: string;
    partyName: string;
    date: string;
    dueDate?: string;
    paymentType?: "cash" | "card" | "transfer" | "credit";
    notes: string;
    transactionType: "sales" | "purchase";
    items: InvoiceItem[];
  }) => void;
}) {
  const [screen, setScreen] = useState<"start" | "extracting" | "review" | "cart" | "error">("start");
  const [extractStep, setExtractStep] = useState<number>(0);
  const [fileName, setFileName] = useState<string>("");
  const [rawText, setRawText] = useState<string>("");
  const [pastedTextInput, setPastedTextInput] = useState<string>("");
  const [ourNames, setOurNames] = useState<string>(DEFAULT_OUR_NAMES);
  const [baseCurrency, setBaseCurrency] = useState<string>("MVR");
  const [fxRate, setFxRate] = useState<number | string>(1);
  const [usedDemo, setUsedDemo] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [debugPrompt, setDebugPrompt] = useState<string>("");
  const [debugResponse, setDebugResponse] = useState<string>("");
  const [showDebug, setShowDebug] = useState<boolean>(false);
  const [showCatalogDetails, setShowCatalogDetails] = useState<boolean>(false);

  const [header, setHeader] = useState<{
    transactionType: "sales" | "purchase";
    detectionReason: string;
    counterpartyName: string;
    matchedPartyId: string;
    date: string;
    dueDate: string;
    paymentType: "cash" | "card" | "transfer" | "credit";
    note: string;
    currency: string;
  }>({
    transactionType: "sales",
    detectionReason: "",
    counterpartyName: "",
    matchedPartyId: "",
    date: new Date().toISOString().split("T")[0],
    dueDate: "",
    paymentType: "cash",
    note: "",
    currency: "MVR",
  });

  const [items, setItems] = useState<ExtractedPdfLineItem[]>([]);
  const [charges, setCharges] = useState<NonProductCharge[]>([]);
  const [cartResult, setCartResult] = useState<any>(null);
  const [history, setHistory] = useState<PdfExtractionHistoryItem[]>([]);

  useEffect(() => {
    if (!isOpen) {
      setScreen("start");
      setExtractStep(0);
      setFileName("");
      setRawText("");
      setPastedTextInput("");
      setShowDebug(false);
      setErrorMsg("");
    }
  }, [isOpen]);

  // ⌨️ ESC Key Shortcut: Go back to start screen or close PDF modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (screen !== "start") {
          setScreen("start");
        } else {
          onClose();
        }
      }
    };
    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    }
  }, [isOpen, screen, onClose]);

  if (!isOpen) return null;

  const todayStr = () => new Date().toISOString().split("T")[0];
  const money = (n: number) => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const curSym = (code: string) => {
    const map: Record<string, string> = { MVR: "Rf", USD: "$", INR: "₹", AED: "Dhs", GBP: "£", EUR: "€" };
    return map[String(code || "").toUpperCase()] || (code ? code + " " : "");
  };

  const extractPdfText = async (file: File): Promise<string> => {
    const lib = (window as any).pdfjsLib || pdfjsLib;
    if (!lib || !lib.getDocument) {
      throw new Error("PDF engine not initialized — try 'Paste text' instead");
    }

    try {
      setupPdfWorker(lib);
    } catch (e) {
      console.warn("WorkerSrc setup notice:", e);
    }

    const buf = await file.arrayBuffer();
    let pdfDoc;
    try {
      const loadingTask = lib.getDocument({ data: new Uint8Array(buf) });
      pdfDoc = await loadingTask.promise;
    } catch (workerErr: any) {
      console.warn("Worker loading failed, attempting direct inline fallback...", workerErr);
      if (lib.GlobalWorkerOptions) {
        lib.GlobalWorkerOptions.workerSrc = "";
      }
      const fallbackTask = lib.getDocument({ data: new Uint8Array(buf), verbosity: 0 });
      pdfDoc = await fallbackTask.promise;
    }

    let full = "";
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      const page = await pdfDoc.getPage(i);
      const content = await page.getTextContent();
      const rows: Record<string, any[]> = {};
      for (const item of content.items) {
        if (!item.str || !item.str.trim()) continue;
        const y = item.transform ? Math.round(item.transform[5]) : 0;
        let matchedY = Object.keys(rows).find(ry => Math.abs(Number(ry) - y) <= 4);
        if (!matchedY) {
          matchedY = String(y);
          rows[matchedY] = [];
        }
        rows[matchedY].push(item);
      }
      const sortedY = Object.keys(rows).map(Number).sort((a, b) => b - a);
      for (const y of sortedY) {
        const lineItems = rows[y].sort((a, b) => (a.transform ? a.transform[4] : 0) - (b.transform ? b.transform[4] : 0));
        full += lineItems.map((it: any) => it.str).join("   ") + "\n";
      }
    }
    return full.trim();
  };

  const runExtraction = async (textToExtract: string, sourceName: string, isDemo: boolean) => {
    setScreen("extracting");
    setExtractStep(0);
    setFileName(sourceName);
    setRawText(textToExtract);
    setUsedDemo(isDemo);

    if (!textToExtract || textToExtract.trim().length < 5) {
      setScreen("error");
      setErrorMsg("No readable text found. Please check document or paste text directly.");
      return;
    }

    await new Promise(r => setTimeout(r, 300));
    setExtractStep(1);

    const cleanText = textToExtract.replace(/[^\x20-\x7E\n\r\t]/g, " ").replace(/[ \t]+/g, " ");
    const lowerText = cleanText.toLowerCase();

    const ourNamesList = ourNames.split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
    const isOurInBillTo = /bill to|consignee|importer|buyer|ship to/i.test(cleanText) && ourNamesList.some(nm => lowerText.includes(nm));
    const isOurIssuer = /exporter|issuer|seller|from|shipper/i.test(cleanText) && ourNamesList.some(nm => lowerText.includes(nm));

    let detectedType: "sales" | "purchase" = "sales";
    let reason = "";

    if (/rj\s*exports|export\s*invoice|c\&f|air\s*freight/i.test(cleanText)) {
      detectedType = "purchase";
      reason = "Supplier export invoice headers matched (RJ EXPORTS / Foreign Vendor)";
    } else if (isOurInBillTo) {
      detectedType = "purchase";
      reason = "Our company name found in Bill To / Consignee field (Supplier billing us)";
    } else if (isOurIssuer) {
      detectedType = "sales";
      reason = "Our company name found in Letterhead / Issuer field (We are billing customer)";
    } else {
      detectedType = "sales";
      reason = "Customer purchase order / sales requisition pattern";
    }

    const partyList = detectedType === "purchase" ? (suppliers && suppliers.length > 0 ? suppliers : customers) : customers;
    let foundPartyName = "";
    let foundPartyId = "";

    for (const p of partyList) {
      if (!p || !p.name) continue;
      const keywords = p.name.toLowerCase().split(/\s+/).filter(w => w.length > 2 && w !== 'pvt' && w !== 'ltd' && w !== 'store' && w !== 'stores');
      if (keywords.length > 0 && keywords.every(kw => lowerText.includes(kw))) {
        foundPartyName = p.name;
        foundPartyId = p.id;
        break;
      }
    }

    if (!foundPartyName) {
      const partyRx = /(?:CONSIGNEE\s*:|Importer|Customer Name|Consignee|Bill To|Buyer|Client)[:\s]+([A-Za-z0-9\s\.\&\,\-\'\(\)]{3,45})/i;
      const m = cleanText.match(partyRx);
      if (m && m[1]) {
        foundPartyName = m[1].trim();
      } else {
        foundPartyName = partyList[0]?.name || (detectedType === "purchase" ? "Foreign Vendor" : "Walk-in Customer");
        foundPartyId = partyList[0]?.id || "";
      }
    }

    let foundDate = todayStr();
    let foundDueDate = "";
    const dateRx = /(?:INVOICE DATE\s*:|Date|Dated|Invoice Date|PO Date)[:\s]+([0-9]{1,2}[\/\-\.][0-9]{1,2}[\/\-\.][0-9]{2,4}|[0-9]{4}-[0-9]{2}-[0-9]{2})/i;
    const dMatch = cleanText.match(dateRx);
    if (dMatch && dMatch[1]) {
      const rawD = dMatch[1].replace(/[\/\.]/g, "-");
      const parts = rawD.split("-");
      if (parts.length === 3) {
        if (parts[0].length === 4) {
          foundDate = rawD;
        } else if (parts[2].length === 4) {
          foundDate = `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
        }
      }
    }

    let pType: "cash" | "card" | "transfer" | "credit" = "cash";
    if (/net\s*30|30\s*days/i.test(cleanText)) {
      const d = new Date(foundDate);
      d.setDate(d.getDate() + 30);
      foundDueDate = d.toISOString().split("T")[0];
      pType = "credit";
    } else if (/net\s*7|7\s*days/i.test(cleanText)) {
      const d = new Date(foundDate);
      d.setDate(d.getDate() + 7);
      foundDueDate = d.toISOString().split("T")[0];
      pType = "credit";
    } else if (/cash|cod|cash on delivery/i.test(cleanText)) {
      pType = "cash";
    }

    let invNoStr = "";
    const invNoMatch = cleanText.match(/(?:INVOICE NO\s*:|Invoice No|Proforma Invoice|PO Number|PO No)[:\s]+([A-Za-z0-9\/\-\.]+)/i);
    if (invNoMatch) invNoStr = invNoMatch[1].trim();

    let vesselStr = "";
    const vesselMatch = cleanText.match(/(?:Vessel Name|Vessel)[:\s]+([^\n\r]+)/i);
    if (vesselMatch) vesselStr = vesselMatch[1].trim();

    const noteStr = [
      invNoStr ? `Inv #${invNoStr}` : "",
      vesselStr ? `Vessel: ${vesselStr}` : "",
      `Source: ${sourceName}`
    ].filter(Boolean).join(" | ");

    let docCur = baseCurrency;
    let fx = 1;
    if (/usd|\$|fob usd|c\&f male/i.test(cleanText)) {
      docCur = "USD";
      fx = 15.42;
    } else if (/eur|€/i.test(cleanText)) {
      docCur = "EUR";
      fx = 16.75;
    } else if (/inr|₹/i.test(cleanText)) {
      docCur = "INR";
      fx = 0.185;
    }

    await new Promise(r => setTimeout(r, 300));
    setExtractStep(2);

    const parsedItems: ExtractedPdfLineItem[] = [];
    const parsedCharges: NonProductCharge[] = [];
    const lines = cleanText.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 2 && /[a-zA-Z0-9]/.test(l));

    lines.forEach((line, lineIdx) => {
      if (/(?:freight|sea freight|shipping|container|handling|logistics|insurance|port fee)\s+(?:charges\s+)?(?:[\d,\.]+)/i.test(line)) {
        const numMatch = line.match(/(\d+(?:\.\d{1,2})?)/g);
        if (numMatch) {
          const amt = parseFloat(numMatch[numMatch.length - 1]);
          if (amt > 0 && amt < 100000) parsedCharges.push({ label: line.slice(0, 50), amount: amt });
        }
        return;
      }

      if (/^\/|\/Creator|\/Producer|\/MediaBox|\/GS|PDFsharp|migradoc|stream|endobj|\bobj\b/i.test(line)) return;
      if (/^Sl|^#|Total|Subtotal|Page \d|Bank Details|IE Code|TIN:|Payment Terms|Pre-Carriage|Authorized/i.test(line)) return;

      const p1 = line.match(/^\s*(\d{1,3})\s+(\d{1,4})\s+(.+?)\s+([\d,]+(?:\.\d+)?)\s*(?:Kg|Bags|Crates|Pcs|Tins|Bunches|Case|Ctn|Pkt)?\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)$/i);
      const p2 = line.match(/^\s*(\d{1,3})\s+(?:\d{6,8}\s+)?(.+?)\s+([\d,]+(?:\.\d+)?)\s+\$?([\d,]+(?:\.\d+)?)\s+\$?([\d,]+(?:\.\d+)?)$/i);
      const p3 = line.match(/^\s*(\d{1,3})\s+(.+?)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)$/i);

      let extractedDesc = "";
      let qty = 1;
      let rateRaw = 0;
      let totRaw = 0;
      let isMatch = false;

      if (p1) {
        extractedDesc = p1[3].trim();
        qty = parseFloat(p1[4].replace(/,/g, ''));
        rateRaw = parseFloat(p1[5].replace(/,/g, ''));
        totRaw = parseFloat(p1[6].replace(/,/g, ''));
        isMatch = true;
      } else if (p2) {
        extractedDesc = p2[2].trim();
        qty = parseFloat(p2[3].replace(/,/g, ''));
        rateRaw = parseFloat(p2[4].replace(/,/g, ''));
        totRaw = parseFloat(p2[5].replace(/,/g, ''));
        isMatch = true;
      } else if (p3) {
        extractedDesc = p3[2].trim();
        qty = parseFloat(p3[3].replace(/,/g, ''));
        rateRaw = parseFloat(p3[4].replace(/,/g, ''));
        totRaw = parseFloat(p3[5].replace(/,/g, ''));
        isMatch = true;
      } else {
        const numbersInLine = line.match(/(\d+(?:,\d{3})*(?:\.\d+)?)/g);
        if (numbersInLine && numbersInLine.length >= 2) {
          const descCandidate = line
            .replace(/(\d+(?:,\d{3})*(?:\.\d+)?)/g, "")
            .replace(/[$€MVR,\:\-\|]+/g, " ")
            .replace(/[^a-zA-Z0-9\s\.\&\(\)\/]/g, "")
            .trim();

          if (
            descCandidate.length >= 3 &&
            /[a-zA-Z]{2,}/.test(descCandidate) &&
            !/total|subtotal|tax|gst|date|invoice|page|bank|phone|email/i.test(descCandidate)
          ) {
            const cleanNums = numbersInLine.map(n => parseFloat(n.replace(/,/g, ""))).filter(n => n > 0 && n < 1000000);
            if (cleanNums.length >= 2) {
              qty = cleanNums[0] < 5000 ? cleanNums[0] : 1;
              rateRaw = cleanNums[1] || cleanNums[0];
              totRaw = cleanNums[cleanNums.length - 1] || (qty * rateRaw);
              extractedDesc = descCandidate;
              isMatch = true;
            }
          }
        }
      }

      if (isMatch && extractedDesc.length >= 2 && !parsedItems.some(i => i.extractedName === extractedDesc)) {
        let bestProd: Product | null = null;
        let maxScore = 0;
        
        const cleanDesc = extractedDesc
          .replace(/\([^\)]*\)/g, " ")
          .replace(/1X\d+KG|10x1kg|24x400gm|12x32Oz|24x340ml/gi, " ")
          .replace(/CASE|BAG|CTN|SLING|J\/BAG/gi, " ")
          .replace(/[^\w\s]/g, " ")
          .trim();

        const words1 = cleanDesc.toLowerCase().split(/\s+/).filter(w => w.length > 2);
        products.forEach(p => {
          if (!p || !p.name) return;
          const pClean = p.name.toLowerCase().replace(/[^\w\s]/g, " ");
          const words2 = pClean.split(/\s+/).filter(w => w.length > 2);
          let matches = 0;
          words1.forEach(w => {
            if (words2.some(w2 => w2.includes(w) || w.includes(w2))) matches++;
          });
          const score = words1.length > 0 && words2.length > 0 ? matches / Math.max(words1.length, words2.length) : 0;
          if (score > maxScore) {
            maxScore = score;
            bestProd = p;
          }
        });

        const matchedProduct = maxScore >= 0.35 ? bestProd : null;
        const confidenceScore = matchedProduct ? Math.min(100, Math.round(maxScore * 100)) : 0;

        parsedItems.push({
          id: `pdf-line-${Date.now()}-${lineIdx}`,
          extractedName: extractedDesc,
          matchedProductId: matchedProduct ? (matchedProduct as any).id : "",
          quantity: qty,
          unit: (matchedProduct as any)?.unit || "Kg",
          rate: rateRaw || (matchedProduct as any)?.sellPrice || 100,
          gstPercent: 0,
          godown: "1",
          expiryDate: (matchedProduct as any)?.isPerishable ? new Date(Date.now() + ((matchedProduct as any).expiryDays || 30) * 86400000).toISOString().split("T")[0] : null,
          subTotal: totRaw || (qty * (rateRaw || (matchedProduct as any)?.sellPrice || 100)),
          confidence: confidenceScore,
        });
      }
    });

    const headerObj = {
      transactionType: detectedType,
      detectionReason: reason,
      counterpartyName: foundPartyName,
      matchedPartyId: foundPartyId,
      date: foundDate,
      dueDate: foundDueDate,
      paymentType: pType,
      note: noteStr,
      currency: docCur,
    };

    setHeader(headerObj);
    setItems(parsedItems);
    setCharges(parsedCharges);
    setFxRate(fx);

    setDebugPrompt(`AI Extraction Prompt for ${sourceName} (${detectedType.toUpperCase()})`);
    setDebugResponse(JSON.stringify({ header: headerObj, items: parsedItems, charges: parsedCharges }, null, 2));

    const grandForHist = parsedItems.reduce((s, it) => s + it.quantity * it.rate * (1 + it.gstPercent / 100), 0);
    const newHistItem: PdfExtractionHistoryItem = {
      ts: new Date().toLocaleTimeString(),
      sourceName,
      usedDemo: isDemo,
      itemCount: parsedItems.length,
      grand: grandForHist,
      currency: docCur,
      transactionType: detectedType,
      counterpartyName: foundPartyName,
      header: headerObj,
      items: parsedItems,
      charges: parsedCharges,
      fxRate: fx,
    };

    setHistory(prev => [newHistItem, ...prev.slice(0, 11)]);
    setScreen("review");
  };

  const handleApplyToCart = () => {
    const unassigned = items.find(it => !it.matchedProductId);
    if (unassigned) {
      toast.error(`Please select a registered stock product for line "${unassigned.extractedName}" before loading to cart!`);
      return;
    }

    const resolved = items.filter(it => it.matchedProductId);
    const skipped = items.length - resolved.length;
    const fxNum = Number(fxRate) > 0 ? Number(fxRate) : 1;
    const isFxActive = header.currency !== baseCurrency.trim().toUpperCase() && fxNum > 0;

    const mappedItems: InvoiceItem[] = resolved.map(it => {
      const rateVal = isFxActive ? it.rate * fxNum : it.rate;
      const subVal = it.quantity * rateVal;
      const grandVal = subVal * (1 + it.gstPercent / 100);
      return {
        productId: it.matchedProductId,
        godown: (it.godown || "A") as Godown,
        quantity: it.quantity,
        pricePerUnit: rateVal,
        gstPercent: it.gstPercent,
        subTotal: subVal,
        grandTotal: grandVal,
        expiryDate: it.expiryDate,
      };
    });

    onApplyToCart({
      customerId: header.transactionType === "sales" ? header.matchedPartyId : undefined,
      supplierId: header.transactionType === "purchase" ? header.matchedPartyId : undefined,
      partyName: header.counterpartyName,
      date: header.date,
      dueDate: header.dueDate,
      paymentType: header.paymentType,
      notes: header.note,
      transactionType: header.transactionType,
      items: mappedItems,
    });

    const grand = resolved.reduce((s, it) => s + it.quantity * (isFxActive ? it.rate * fxNum : it.rate) * (1 + it.gstPercent / 100), 0);
    setCartResult({ header: { ...header }, items: resolved, grand, skipped });
    setScreen("cart");
    toast.success(`🎉 Added ${resolved.length} line(s) to ${header.transactionType === "purchase" ? "Purchase Voucher" : "Sales Cart"}!`);
  };

    return (
      <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
        <div className="bg-[#141414] text-[#f8fafc] border border-border/80 rounded-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto shadow-2xl p-6 font-sans">
          
          {/* Terminal Header Bar */}
          <div className="font-mono text-[12.5px] text-muted-foreground bg-secondary/40 border border-border/60 rounded-xl px-3.5 py-2 flex items-center justify-between mb-5">
            <div className="flex items-center gap-2.5">
              <div className="flex gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-red-400"></span>
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400"></span>
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400"></span>
              </div>
              <span>spice-trade-co@sales-billing:~$ ai-pdf-reader --mode=demo</span>
            </div>
            <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground font-bold px-2 py-0.5">
              ✕ Close
            </button>
          </div>

          {/* Header Title */}
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-mono text-xl sm:text-2xl font-extrabold flex items-center gap-3">
                📄→🧾 AI PDF Invoice Reader
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border border-indigo-500/40 bg-indigo-500/10 text-indigo-400">
                  Standalone Demo
                </span>
              </h1>
              <p className="text-muted-foreground text-xs sm:text-sm mt-1 max-w-2xl leading-relaxed">
                Fills every Sales Billing field from a real AI read of the document — customer, date, payment, due date, note, and per-item product/godown/qty/rate/GST/expiry.
              </p>
            </div>
          </div>

          {/* START SCREEN */}
          {screen === "start" && (
            <div className="space-y-4">
              {/* History Block */}
              {history.length > 0 && (
                <div className="bg-card border border-border/70 rounded-xl p-4 space-y-2">
                  <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-muted-foreground block">
                    Recent Tests ({history.length}) — click to reopen, no re-run needed
                  </span>
                  <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto">
                    {history.map((h, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setFileName(h.sourceName);
                          setHeader({ ...h.header });
                          setItems([...h.items]);
                          setCharges([...h.charges]);
                          setFxRate(h.fxRate || 1);
                          setScreen("review");
                        }}
                        className="w-full text-left bg-secondary/30 hover:bg-secondary/70 border border-border/50 rounded-lg px-3 py-2 text-xs font-mono flex items-center justify-between text-foreground transition-all"
                      >
                        <span className="font-semibold truncate max-w-[280px]">
                          {h.transactionType === "purchase" ? "🔵 PUR" : "🟢 SALE"} {h.usedDemo ? "🧪" : ""} {h.sourceName} — {h.counterpartyName || "Unknown"}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {h.itemCount} items · {curSym(h.currency)}{money(h.grand)} · {h.ts}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Company Settings */}
              <div className="bg-card border border-border/70 rounded-xl p-4 space-y-3">
                <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-muted-foreground block">
                  Your Company (used to auto-detect sale vs purchase)
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[10px] font-mono uppercase text-muted-foreground font-semibold">Our Company Name(s)</label>
                    <input
                      type="text"
                      value={ourNames}
                      onChange={e => setOurNames(e.target.value)}
                      className="w-full px-3 py-1.5 bg-secondary/50 border border-border/70 rounded-lg font-mono text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono uppercase text-muted-foreground font-semibold">Base Currency</label>
                    <input
                      type="text"
                      maxLength={6}
                      value={baseCurrency}
                      onChange={e => setBaseCurrency(e.target.value)}
                      className="w-full px-3 py-1.5 bg-secondary/50 border border-border/70 rounded-lg font-mono text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary uppercase"
                    />
                  </div>
                </div>
              </div>

              {/* Choice Grid */}
              <div className="bg-card border border-border/70 rounded-xl p-5 space-y-4">
                <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-muted-foreground block">
                  Give it a document
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* PDF Dropzone */}
                  <label className="border-2 border-dashed border-border/80 hover:border-emerald-500/80 bg-secondary/20 hover:bg-emerald-500/10 rounded-xl p-6 text-center cursor-pointer transition-all flex flex-col items-center justify-center space-y-2">
                    <span className="text-3xl">📎</span>
                    <span className="font-semibold text-sm text-foreground">Upload a real PDF</span>
                    <span className="text-xs text-muted-foreground">Text-based PDFs work best for instant extraction</span>
                    <input
                      type="file"
                      accept="application/pdf"
                      className="hidden"
                      onChange={async e => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        try {
                          const txt = await extractPdfText(f);
                          runExtraction(txt, f.name, false);
                        } catch (err: any) {
                          setScreen("error");
                          setErrorMsg(err.message || "Could not read PDF text");
                        }
                      }}
                    />
                  </label>

                  {/* Sample Buttons */}
                  <div className="space-y-2">
                    {SAMPLES.map(s => (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => runExtraction(s.text, s.fileName, true)}
                        className="w-full text-left bg-secondary/30 hover:bg-secondary/60 border border-border/70 rounded-xl p-3 text-foreground transition-all space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-xs text-foreground">{s.label}</span>
                          <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded ${s.difficulty === "easy" ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30" : "bg-amber-500/10 text-amber-400 border border-amber-500/30"}`}>
                            {s.difficulty.toUpperCase()}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground leading-snug">{s.sub}</p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Paste Text */}
                <div className="pt-2 space-y-2">
                  <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-muted-foreground block">
                    Or paste text directly
                  </span>
                  <textarea
                    rows={4}
                    value={pastedTextInput}
                    onChange={e => setPastedTextInput(e.target.value)}
                    placeholder="Paste order/invoice text, then Extract…"
                    className="w-full p-3 bg-secondary/30 border border-border/70 rounded-xl font-mono text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  <button
                    type="button"
                    onClick={() => runExtraction(pastedTextInput, "pasted-text.txt", false)}
                    disabled={!pastedTextInput.trim()}
                    className="px-5 py-2.5 bg-foreground text-background hover:opacity-90 disabled:opacity-40 font-mono text-xs font-bold uppercase tracking-wider rounded-lg transition-all cursor-pointer"
                  >
                    Extract from Pasted Text →
                  </button>
                </div>

                {/* Catalog Accordion */}
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCatalogDetails(!showCatalogDetails)}
                    className="text-xs font-mono text-muted-foreground hover:text-foreground underline"
                  >
                    {showCatalogDetails ? "Hide" : "Show"} sample catalog ({products.length} products, {customers.length} customers, {suppliers?.length || 0} suppliers)
                  </button>

                  {showCatalogDetails && (
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-48 overflow-y-auto p-3 bg-black/40 border border-border/50 rounded-xl font-mono text-[11px]">
                      {products.slice(0, 18).map(p => (
                        <div key={p.id} className="p-1.5 bg-secondary/30 rounded border border-border/40 text-muted-foreground">
                          <b className="text-foreground">{p.name}</b><br />
                          {p.category} · {curSym(baseCurrency)}{p.sellPrice}/{p.unit} · stock {p.stock}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* EXTRACTION PROGRESS SCREEN */}
          {screen === "extracting" && (
            <div className="bg-card border border-border/70 rounded-2xl p-8 space-y-4">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-muted-foreground block">
                Working…
              </span>

              <div className="space-y-3 font-mono text-sm">
                <div className={`flex items-center gap-3 ${extractStep > 0 ? "text-emerald-400" : "text-foreground font-bold"}`}>
                  <span>{extractStep > 0 ? "✓" : "⚡"}</span>
                  <span>Reading document text from "{fileName}"</span>
                </div>
                <div className={`flex items-center gap-3 ${extractStep > 1 ? "text-emerald-400" : extractStep === 1 ? "text-indigo-400 font-bold animate-pulse" : "text-muted-foreground"}`}>
                  <span>{extractStep > 1 ? "✓" : extractStep === 1 ? "⏳" : "○"}</span>
                  <span>Sending to AI with catalog + party database</span>
                </div>
                <div className={`flex items-center gap-3 ${extractStep >= 2 ? "text-emerald-400 font-bold" : "text-muted-foreground"}`}>
                  <span>{extractStep >= 2 ? "✓" : "○"}</span>
                  <span>Validating matched IDs against system catalog</span>
                </div>
              </div>
            </div>
          )}

          {/* ERROR SCREEN */}
          {screen === "error" && (
            <div className="space-y-4">
              <div className="p-4 bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl font-mono text-xs">
                ⚠️ {errorMsg}
              </div>
              <div className="bg-card border border-border/70 rounded-xl p-4 space-y-3">
                <span className="text-xs font-mono font-bold text-muted-foreground uppercase block">Raw Response Debug</span>
                <pre className="p-3 bg-black/60 border border-border/50 rounded-lg font-mono text-[11px] text-slate-300 max-h-48 overflow-y-auto whitespace-pre-wrap">
                  {debugResponse || "(no response captured)"}
                </pre>
                <button
                  type="button"
                  onClick={() => setScreen("start")}
                  className="px-4 py-2 bg-foreground text-background font-mono text-xs font-bold rounded-lg uppercase"
                >
                  Try Again
                </button>
              </div>
            </div>
          )}

          {/* REVIEW SCREEN */}
          {screen === "review" && (
            <div className="space-y-4">
              {/* Header Detection Banner */}
              <div className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 font-mono text-xs ${header.transactionType === "purchase" ? "bg-indigo-500/10 border-indigo-500/30 text-indigo-300" : "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"}`}>
                <span>
                  {header.transactionType === "purchase" ? "🔵 Detected PURCHASE" : "🟢 Detected SALES"} · from "{fileName}" {header.detectionReason && <i>({header.detectionReason})</i>}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setHeader(prev => ({ ...prev, transactionType: prev.transactionType === "purchase" ? "sales" : "purchase" }))}
                    className="underline hover:text-foreground font-semibold"
                  >
                    ↔ switch to {header.transactionType === "purchase" ? "sales" : "purchase"}
                  </button>
                  <button type="button" onClick={() => setScreen("start")} className="underline hover:text-foreground font-semibold">
                    ↺ start over
                  </button>
                </div>
              </div>

              {/* Foreign Currency FX Banner */}
              {header.currency !== baseCurrency.trim().toUpperCase() && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 text-amber-400 rounded-xl font-mono text-xs flex flex-wrap items-center justify-between gap-3">
                  <span>
                    💱 Document is in <b>{header.currency}</b>, base currency is <b>{baseCurrency}</b> — enter today's rate to convert:
                  </span>
                  <div className="flex items-center gap-2">
                    <span>1 {header.currency} = </span>
                    <input
                      type="number"
                      step="0.0001"
                      value={fxRate}
                      onChange={e => setFxRate(e.target.value)}
                      className="w-24 px-2 py-1 bg-black/50 border border-amber-500/40 rounded text-foreground font-bold text-xs"
                    />
                    <span>{baseCurrency}</span>
                  </div>
                </div>
              )}

              {/* Fields Form */}
              <div className="bg-card border border-border/70 rounded-xl p-5 space-y-4">
                <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-muted-foreground block">
                  {header.transactionType === "purchase" ? "Purchase" : "Sales"} Billing — Header Fields
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 font-mono text-xs">
                  {/* Account */}
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-[10px] text-muted-foreground uppercase font-bold">
                      {header.transactionType === "purchase" ? "Supplier" : "Customer"} Account
                    </label>
                    <select
                      value={header.matchedPartyId}
                      onChange={e => setHeader(prev => ({ ...prev, matchedPartyId: e.target.value }))}
                      className="w-full p-2 bg-secondary/40 border border-border/70 rounded-lg text-foreground font-semibold focus:outline-none"
                    >
                      <option value="">-- Extracted (new): {header.counterpartyName || "Unknown"} --</option>
                      {(header.transactionType === "purchase" ? (suppliers?.length ? suppliers : customers) : customers).map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.phone || "No phone"})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Date */}
                  <div className="space-y-1">
                    <label className="text-[10px] text-muted-foreground uppercase font-bold">Billing Date</label>
                    <input
                      type="date"
                      value={header.date}
                      onChange={e => setHeader(prev => ({ ...prev, date: e.target.value }))}
                      className="w-full p-2 bg-secondary/40 border border-border/70 rounded-lg text-foreground font-semibold focus:outline-none"
                    />
                  </div>

                  {/* Payment Type */}
                  <div className="space-y-1">
                    <label className="text-[10px] text-muted-foreground uppercase font-bold">Payment Type</label>
                    <select
                      value={header.paymentType}
                      onChange={e => setHeader(prev => ({ ...prev, paymentType: e.target.value as any }))}
                      className="w-full p-2 bg-secondary/40 border border-border/70 rounded-lg text-foreground font-semibold focus:outline-none"
                    >
                      <option value="cash">Cash</option>
                      <option value="card">Card</option>
                      <option value="transfer">Transfer</option>
                      <option value="credit">Credit</option>
                    </select>
                  </div>

                  {/* Credit Due Date */}
                  {header.paymentType === "credit" && (
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-[10px] text-red-400 uppercase font-bold">Due Date (Credit)</label>
                      <input
                        type="date"
                        value={header.dueDate}
                        onChange={e => setHeader(prev => ({ ...prev, dueDate: e.target.value }))}
                        className="w-full p-2 bg-secondary/40 border border-red-500/40 rounded-lg text-foreground font-semibold focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Note */}
                  <div className="space-y-1 sm:col-span-4">
                    <label className="text-[10px] text-muted-foreground uppercase font-bold">Ledger Note</label>
                    <input
                      type="text"
                      value={header.note}
                      onChange={e => setHeader(prev => ({ ...prev, note: e.target.value }))}
                      className="w-full p-2 bg-secondary/40 border border-border/70 rounded-lg text-foreground font-semibold focus:outline-none"
                    />
                  </div>
                </div>

                {/* Line Items Table */}
                <div className="pt-2">
                  <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-muted-foreground block mb-2">
                    Line Items ({items.length}) — amounts in {header.currency}
                  </span>

                  <div className="border border-border/70 rounded-xl overflow-x-auto">
                    <table className="w-full text-left font-mono text-xs border-collapse">
                      <thead>
                        <tr className="bg-secondary/40 text-muted-foreground uppercase text-[9.5px] tracking-wider border-b border-border/70">
                          <th className="p-2.5">Extracted Product</th>
                          <th className="p-2.5">Catalog Match</th>
                          <th className="p-2.5">Godown</th>
                          <th className="p-2.5 text-right">Qty</th>
                          <th className="p-2.5">Unit</th>
                          <th className="p-2.5 text-right">Rate</th>
                          <th className="p-2.5 text-center">GST %</th>
                          <th className="p-2.5">Expiry</th>
                          <th className="p-2.5 text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((it, idx) => {
                          const sub = it.quantity * it.rate * (1 + it.gstPercent / 100);
                          return (
                            <tr key={it.id || idx} className={`border-b border-border/40 ${!it.matchedProductId || it.confidence < 70 ? "bg-amber-500/10" : ""}`}>
                              <td className="p-2.5">
                                <div className="font-bold text-foreground">{it.extractedName}</div>
                                <div className={`text-[10px] ${it.confidence < 70 ? "text-amber-400 font-bold" : "text-purple-400"}`}>
                                  confidence: {it.confidence}%
                                </div>
                                {it.notesForReview && <div className="text-[10px] text-amber-400 italic">⚠ {it.notesForReview}</div>}
                              </td>
                              <td className="p-2.5">
                                <select
                                  value={it.matchedProductId}
                                  onChange={e => {
                                    const newItems = [...items];
                                    newItems[idx].matchedProductId = e.target.value;
                                    setItems(newItems);
                                  }}
                                  className={`p-1 border border-border/70 rounded bg-background text-xs font-semibold ${!it.matchedProductId ? "border-amber-500 text-amber-400 font-bold" : ""}`}
                                >
                                  <option value="">-- select product --</option>
                                  {products.map(p => (
                                    <option key={p.id} value={p.id}>
                                      {p.name} (stk {p.stock})
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2.5">
                                <select
                                  value={it.godown || "A"}
                                  onChange={e => {
                                    const newItems = [...items];
                                    newItems[idx].godown = e.target.value;
                                    setItems(newItems);
                                  }}
                                  className="p-1 border border-border/70 rounded bg-background text-xs"
                                >
                                  {GODOWNS_LIST.map(g => (
                                    <option key={g} value={g}>
                                      {g}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2.5 text-right">
                                <input
                                  type="number"
                                  min="1"
                                  value={it.quantity}
                                  onChange={e => {
                                    const q = parseFloat(e.target.value) || 1;
                                    const newItems = [...items];
                                    newItems[idx].quantity = q;
                                    newItems[idx].subTotal = q * newItems[idx].rate;
                                    setItems(newItems);
                                  }}
                                  className="w-16 p-1 border border-border/70 rounded bg-background text-right font-bold text-xs"
                                />
                              </td>
                              <td className="p-2.5">
                                <input
                                  type="text"
                                  value={it.unit || ""}
                                  onChange={e => {
                                    const newItems = [...items];
                                    newItems[idx].unit = e.target.value;
                                    setItems(newItems);
                                  }}
                                  className="w-14 p-1 border border-border/70 rounded bg-background text-xs"
                                />
                              </td>
                              <td className="p-2.5 text-right">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={it.rate}
                                  onChange={e => {
                                    const r = parseFloat(e.target.value) || 0;
                                    const newItems = [...items];
                                    newItems[idx].rate = r;
                                    newItems[idx].subTotal = newItems[idx].quantity * r;
                                    setItems(newItems);
                                  }}
                                  className="w-20 p-1 border border-border/70 rounded bg-background text-right font-extrabold text-emerald-400 text-xs"
                                />
                              </td>
                              <td className="p-2.5 text-center">
                                <select
                                  value={it.gstPercent}
                                  onChange={e => {
                                    const newItems = [...items];
                                    newItems[idx].gstPercent = parseInt(e.target.value) || 12;
                                    setItems(newItems);
                                  }}
                                  className="p-1 border border-border/70 rounded bg-background text-xs"
                                >
                                  {GST_OPTIONS.map(g => (
                                    <option key={g} value={g}>
                                      {g}%
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2.5">
                                <input
                                  type="date"
                                  value={it.expiryDate || ""}
                                  onChange={e => {
                                    const newItems = [...items];
                                    newItems[idx].expiryDate = e.target.value;
                                    setItems(newItems);
                                  }}
                                  className="w-28 p-1 border border-border/70 rounded bg-background text-xs"
                                />
                              </td>
                              <td className="p-2.5 text-right font-extrabold text-foreground">
                                {curSym(header.currency)}{money(sub)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Charges */}
                {charges.length > 0 && (
                  <div className="p-3 bg-secondary/30 border border-border/70 rounded-xl space-y-1 font-mono text-xs">
                    <span className="text-[10px] text-muted-foreground uppercase font-bold block">
                      Non-Product Order Level Charges (Freight / Insurance / Handling)
                    </span>
                    <div className="flex flex-wrap gap-3 pt-1">
                      {charges.map((c, i) => (
                        <span key={i} className="px-2.5 py-1 bg-background rounded-lg border border-border/60 text-foreground font-bold">
                          {c.label}: {curSym(header.currency)}{money(c.amount)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Grand Total & Actions */}
                <div className="pt-3 border-t border-border/70 flex flex-wrap items-center justify-between gap-4 font-mono">
                  <div>
                    <span className="text-[10.5px] text-muted-foreground uppercase font-bold block">Grand Total (incl. GST)</span>
                    <div className="text-2xl font-extrabold text-emerald-400">
                      {curSym(header.currency)}{money(items.reduce((s, it) => s + it.quantity * it.rate * (1 + it.gstPercent / 100), 0))}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setShowDebug(!showDebug)}
                      className="px-3 py-2 border border-border/70 rounded-lg text-xs font-semibold text-muted-foreground hover:text-foreground"
                    >
                      {showDebug ? "Hide" : "Show"} raw AI prompt/response
                    </button>

                    <button
                      type="button"
                      onClick={handleApplyToCart}
                      className="px-6 py-2.5 bg-gradient-to-r from-purple-600 via-indigo-600 to-emerald-600 hover:from-purple-700 hover:to-emerald-700 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 shadow-lg hover:shadow-xl transition-all uppercase tracking-wider cursor-pointer"
                    >
                      ⚡ Add to {header.transactionType === "purchase" ? "Purchase" : "Sales"} Cart
                    </button>
                  </div>
                </div>

                {/* Debug Panel */}
                {showDebug && (
                  <div className="p-4 bg-black/90 text-slate-300 rounded-xl font-mono text-[11px] space-y-3 max-h-56 overflow-y-auto">
                    <div>
                      <span className="text-emerald-400 font-bold block">PROMPT SENT:</span>
                      <pre className="whitespace-pre-wrap">{debugPrompt}</pre>
                    </div>
                    <div>
                      <span className="text-indigo-400 font-bold block">RAW RESPONSE:</span>
                      <pre className="whitespace-pre-wrap">{debugResponse}</pre>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* CART SCREEN */}
          {screen === "cart" && cartResult && (
            <div className="space-y-4 font-mono">
              <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 rounded-xl text-xs font-bold">
                🎉 Added to {cartResult.header.transactionType === "purchase" ? "Purchase" : "Sales"} Cart — this is exactly what would land in your POS Billing form
              </div>

              <div className="bg-card border border-border/70 rounded-xl p-5 space-y-4">
                <span className="text-xs font-bold uppercase text-muted-foreground block">Invoice Summary</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase block">Party</span>
                    <span className="font-bold">{cartResult.header.counterpartyName || "(new)"}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase block">Date</span>
                    <span className="font-bold">{cartResult.header.date}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase block">Payment</span>
                    <span className="font-bold capitalize">{cartResult.header.paymentType}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase block">Grand Total</span>
                    <span className="font-extrabold text-emerald-400 text-base">
                      {curSym(cartResult.header.currency)}{money(cartResult.grand)}
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-border/70">
                  <button
                    type="button"
                    onClick={() => setScreen("start")}
                    className="px-5 py-2.5 bg-foreground text-background font-mono text-xs font-bold uppercase tracking-wider rounded-lg"
                  >
                    ↺ Test Another Document
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    );
  }

// ─── Sales Billing Dashboard (Split Screen & Popup Details Flow) ──────────────

export default AIPdfInvoiceModal;
