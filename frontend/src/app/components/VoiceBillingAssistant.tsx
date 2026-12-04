import React, { useState } from "react";
import {
  Bar
} from "recharts";
import {
  Warehouse, Sparkles, Check, Mic, MicOff, Volume2, VolumeX, HelpCircle, Send, Receipt, Activity
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Product, Customer, Supplier, InvoiceItem, Voucher } from "../types";
import {
  getCompanyGodowns, getBestGodownForProduct
} from "../utils/appUtils";

// ─── AI Voice Billing Assistant ──────────────────────────────────────────────

function VoiceBillingAssistant({
  type,
  products,
  partners,
  customers,
  suppliers,
  cartItems,
  setCartItems,
  setProductId,
  setProductSearch,
  setGodown,
  setQuantity,
  setRate,
  setSelectedPartnerId,
  setPartnerSearch,
  setNote,
  setPaymentType,
  handleAddItem,
  handleGenerateBill,
  setPage,
  darkMode,
  setDarkMode,
  onRegisterPartner,
  isCartActive,
  onAddEntry,
  onRefresh,
}: {
  type: "in" | "out";
  products: Product[];
  partners: any[];
  customers?: Customer[];
  suppliers?: Supplier[];
  cartItems: InvoiceItem[];
  setCartItems: React.Dispatch<React.SetStateAction<InvoiceItem[]>>;
  setProductId: (id: string) => void;
  setProductSearch: (name: string) => void;
  setGodown: (g: Godown) => void;
  setQuantity: (q: string) => void;
  setRate: (r: string) => void;
  setSelectedPartnerId: (id: string) => void;
  setPartnerSearch: (name: string) => void;
  setNote: (n: string) => void;
  setPaymentType: (t: "cash" | "credit") => void;
  handleAddItem: (e?: React.FormEvent) => void;
  handleGenerateBill: () => void;
  setPage?: (page: string) => void;
  darkMode?: boolean;
  setDarkMode?: (dark: boolean) => void;
  onRegisterPartner?: (name: string) => Promise<any>;
  isCartActive?: boolean;
  onAddEntry?: (e: any) => Promise<any>;
  onRefresh?: () => void;
}) {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [muteVoice, setMuteVoice] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [logs, setLogs] = useState<{ text: string; success: boolean }[]>([]);

  const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

  const speakFeedback = (text: string) => {
    if (muteVoice) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.05;
    utterance.pitch = 1.05;
    window.speechSynthesis.speak(utterance);
  };

  const handleVoiceCommand = async (rawText: string) => {
    // High-accuracy Spoken Number Word Normalizer (Deepgram Nova-3 + Speech Engine)
    const normalizeSpokenNumbers = (str: string) => {
      const numberWords: Record<string, string> = {
        "zero": "0", "one": "1", "two": "2", "three": "3", "four": "4", "five": "5",
        "six": "6", "seven": "7", "eight": "8", "nine": "9", "ten": "10",
        "eleven": "11", "twelve": "12", "thirteen": "13", "fourteen": "14", "fifteen": "15",
        "sixteen": "16", "seventeen": "17", "eighteen": "18", "nineteen": "19", "twenty": "20",
        "thirty": "30", "forty": "40", "fifty": "50", "hundred": "100"
      };
      return str.replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|hundred)\b/gi, match => numberWords[match.toLowerCase()] || match);
    };

    const text = normalizeSpokenNumbers(rawText.toLowerCase().trim());
    setTranscript(rawText);

    // 0.1 Navigation controls (Run BEFORE cart verb checks)
    const explicitNavMatch = text.match(/(?:go\s+to|show|open|navigate\s+to|switch\s+to|take\s+me\s+to)\s+(.+)/i);
    const navQuery = explicitNavMatch ? explicitNavMatch[1].trim() : text;
    const isExplicitNav = !!explicitNavMatch;
    const isPageKeyword = /^(?:dashboard|inventory(?:\s+catalog)?|sales(?:\s+billing|\s+page)?|purchase(?:\s+billing|\s+page)?|godowns(?:\s+status)?|godown(?:\s+status)?|perishables(?:\s+monitor)?|perishable(?:\s+monitor)?|expiry(?:\s+sale|\s+offers|\s+discounts)?|clearance(?:\s+offers|\s+deals)?|financials|financial\s+p\s*&\s*l|financial\s+p\s+and\s+l|financial\s+p&l|p\s*&\s*l|p\s+and\s+l|p&l|pl|profit\s+(?:&|and)\s+loss|reports|report|transaction\s+reports|rag\s+insights|ai(?:\s+insights)?)$/i.test(navQuery);

    if ((isExplicitNav || isPageKeyword) && setPage) {
      let targetPage = "";
      if (navQuery.includes("dashboard")) targetPage = "dashboard";
      else if (navQuery.includes("inventory")) targetPage = "inventory";
      else if (navQuery.includes("sales") || navQuery.includes("sell")) targetPage = "sales";
      else if (navQuery.includes("purchase") || navQuery.includes("buy")) targetPage = "purchase";
      else if (navQuery.includes("godown")) targetPage = "godowns";
      else if (navQuery.includes("perish")) targetPage = "perishables";
      else if (navQuery.includes("expiry") || navQuery.includes("offer") || navQuery.includes("discount") || navQuery.includes("clearance")) targetPage = "expiry-sale";
      else if (navQuery.includes("financial") || navQuery.includes("p&l") || navQuery.includes("p & l") || navQuery.includes("p and l") || navQuery.includes("pl") || navQuery.includes("profit")) targetPage = "pl";
      else if (navQuery.includes("report")) targetPage = "reports";
      else if (navQuery.includes("rag") || navQuery.includes("ai")) targetPage = "ai";

      if (targetPage) {
        setPage(targetPage);
        const displayNames: Record<string, string> = {
          dashboard: "Dashboard",
          inventory: "Inventory Catalog",
          sales: "Sales Billing",
          purchase: "Purchase Billing",
          godowns: "Godowns Status",
          perishables: "Perishables Monitor",
          "expiry-sale": "Expiry Sale & Offers",
          pl: "Financial P&L",
          reports: "Transaction Reports",
          ai: "RAG Insights"
        };
        const pageName = displayNames[targetPage] || targetPage;
        const logText = `Navigated to ${pageName}.`;
        setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
        speakFeedback(`Navigating to ${pageName}.`);
        return;
      }
    }

    // 1. Instant POS Sales Billing ("Bill 10 bags of Basmati Rice and 5 tins of Sunflower Oil to Customer City Mart on Credit")
    const posBillMatch = text.match(/^(?:bill|instant\s+bill|invoice)\s+(.+)/i);
    if (posBillMatch) {
      const remainder = posBillMatch[1];
      const isCredit = /\b(?:on\s+credit|credit)\b/i.test(remainder);
      const payType = isCredit ? "credit" : "cash";

      let custName = "";
      const custMatch = remainder.match(/(?:to\s+customer|to|for\s+customer|for)\s+([a-zA-Z0-9\s]+?)(?:\s+on\s+credit|\s+via|\s+$)/i);
      if (custMatch) {
        custName = custMatch[1].trim();
      }

      let targetCust = (customers || partners || []).find((c: any) => c.name.toLowerCase().includes(custName.toLowerCase()));
      if (!targetCust && custName && onRegisterPartner) {
        targetCust = await onRegisterPartner(custName);
      }
      const partnerName = targetCust?.name || custName || "Cash Customer";

      const itemsPart = remainder.split(/\b(?:to\s+customer|to|for|on\s+credit)\b/i)[0];
      const itemChunks = itemsPart.split(/\s+(?:and|,|\+)\s+/i);

      const generatedItems: InvoiceItem[] = [];

      itemChunks.forEach(chunk => {
        const qtyMatch = chunk.match(/(\d+)\s*(?:bags?|tins?|kg|packs?|boxes?|units?|sacks?)?\s*(?:of)?\s*(.+)/i);
        if (qtyMatch) {
          const qty = parseInt(qtyMatch[1], 10);
          const pNameQuery = qtyMatch[2].trim();
          const prod = products.find(p => p.name.toLowerCase().includes(pNameQuery) || pNameQuery.includes(p.name.toLowerCase()));
          if (prod) {
            const subVal = qty * prod.sellPrice;
            generatedItems.push({
              productId: prod.id,
              godown: getBestGodownForProduct(prod),
              quantity: qty,
              pricePerUnit: prod.sellPrice,
              gstPercent: 12,
              subTotal: subVal,
              grandTotal: subVal * 1.12,
            });
          }
        }
      });

      if (generatedItems.length > 0 && onAddEntry) {
        const payload = {
          type: "out" as const,
          date: new Date().toISOString().split("T")[0],
          partner: partnerName,
          note: `AI Instant POS Bill (${payType.toUpperCase()})`,
          paymentType: payType as any,
          items: generatedItems,
          subType: "billing",
          payments: [{ method: payType as any, amount: generatedItems.reduce((s, i) => s + i.grandTotal, 0) }]
        };
        const res = await onAddEntry(payload);
        if (res) {
          const tot = generatedItems.reduce((s, i) => s + i.grandTotal, 0);
          const logText = `AI POS Bill #${res.invoiceNo} posted for ${partnerName} (MVR ${tot.toFixed(0)})!`;
          setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
          speakFeedback(`Instant Sales Invoice posted for ${partnerName} totaling MVR ${tot.toFixed(0)}.`);
          if (onRefresh) onRefresh();
          return;
        }
      }
    }

    // 2. Instant Purchase Entry ("Purchase 50 Sugar Sacks from Supplier Global Foods at 1,200 per sack into Godown A")
    const purMatch = text.match(/^(?:purchase|buy|instant\s+purchase)\s+(\d+)\s+(?:sacks?|bags?|units?|tins?)?\s*(?:of)?\s*(.+?)\s+from\s+(?:supplier\s+)?(.+)/i);
    if (purMatch) {
      const qty = parseInt(purMatch[1], 10);
      const restProd = purMatch[2].trim();
      const suppPart = purMatch[3].trim();

      let rateVal = 0;
      const rateMatch = suppPart.match(/\b(?:at|@)\s*(?:MVR|Rf|₹)?\s*([\d,.]+)/i);
      if (rateMatch) rateVal = parseFloat(rateMatch[1].replace(/,/g, ""));

      let gdn: Godown = "A";
      const gdnMatch = suppPart.match(/\b(?:into|in|to)\s+(?:godown|warehouse)\s+([a-r])\b/i);
      if (gdnMatch) gdn = gdnMatch[1].toUpperCase() as Godown;

      const suppNameClean = suppPart.replace(/\b(?:at|@)\s*(?:MVR|Rf|₹)?\s*[\d,.]+.*$/i, "").replace(/\b(?:into|in|to)\s+(?:godown|warehouse)\s+[a-r].*$/i, "").trim();

      const prod = products.find(p => p.name.toLowerCase().includes(restProd.toLowerCase()) || restProd.toLowerCase().includes(p.name.toLowerCase()));
      if (prod && onAddEntry) {
        const unitPrice = rateVal || prod.buyPrice;
        const subTotalVal = qty * unitPrice;
        const singleItem: InvoiceItem = {
          productId: prod.id,
          godown: gdn,
          quantity: qty,
          pricePerUnit: unitPrice,
          gstPercent: 12,
          subTotal: subTotalVal,
          grandTotal: subTotalVal * 1.12,
        };

        const payload = {
          type: "in" as const,
          date: new Date().toISOString().split("T")[0],
          partner: suppNameClean || "Global Supplier",
          note: `AI Instant Purchase Entry (Godown ${gdn})`,
          paymentType: "credit" as const,
          items: [singleItem],
          subType: "billing",
          payments: [{ method: "credit" as const, amount: singleItem.grandTotal }]
        };
        const res = await onAddEntry(payload);
        if (res) {
          const logText = `AI Purchase Entry #${res.invoiceNo} posted for ${payload.partner} in Godown ${gdn}!`;
          setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
          speakFeedback(`Instant Purchase Entry posted for ${payload.partner} into Godown ${gdn}.`);
          if (onRefresh) onRefresh();
          return;
        }
      }
    }

    // 3.1 Expense Payment Voucher ("Paid MVR 15,000 for Shop Rent from Bank")
    const paidMatch = text.match(/^(?:paid|pay)\s+(?:MVR|Rf|₹)?\s*([\d,.]+)\s+for\s+(.+?)\s+(?:from|via|through)\s+(.+)/i);
    if (paidMatch) {
      const amt = parseFloat(paidMatch[1].replace(/,/g, ""));
      const expenseFor = paidMatch[2].trim();
      const bankOrSource = paidMatch[3].trim();

      const debitAcc = expenseFor.toLowerCase().includes("expense") || expenseFor.toLowerCase().includes("rent") || expenseFor.toLowerCase().includes("wage")
        ? `Operating Expenses - ${expenseFor}`
        : `${expenseFor} Expense`;
      const creditAcc = bankOrSource.toLowerCase().includes("hdfc") ? "HDFC Bank A/C 50200088991122" : bankOrSource.toLowerCase().includes("petty") ? "Petty Cash Account" : bankOrSource;

      try {
        const res = await fetch("/api/vouchers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "payment",
            date: new Date().toISOString().split("T")[0],
            debitAccount: debitAcc,
            creditAccount: creditAcc,
            amount: amt,
            mode: creditAcc.includes("Bank") ? "bank" : "cash",
            referenceNo: `PAY-AI-${Date.now().toString().slice(-4)}`,
            narration: `AI Payment Voucher for ${expenseFor}`,
          }),
        });
        if (res.ok) {
          const created = await res.json();
          const logText = `Payment Voucher ${created.voucherNo} posted (MVR ${amt})!`;
          setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
          speakFeedback(`Payment Voucher of MVR ${amt} for ${expenseFor} posted.`);
          if (onRefresh) onRefresh();
          return;
        }
      } catch (e) {}
    }

    // 3.2 Customer Payment Receipt Voucher ("Received MVR 35,000 from Customer Metro Trade into Petty Cash")
    const recMatch = text.match(/^(?:received|receive)\s+(?:MVR|Rf|₹)?\s*([\d,.]+)\s+from\s+(?:customer\s+)?(.+?)\s+(?:into|to)\s+(.+)/i);
    if (recMatch) {
      const amt = parseFloat(recMatch[1].replace(/,/g, ""));
      const custFrom = recMatch[2].trim();
      const destAcc = recMatch[3].trim();

      const debitAcc = destAcc.toLowerCase().includes("petty") ? "Petty Cash Account" : destAcc.toLowerCase().includes("hdfc") ? "HDFC Bank A/C 50200088991122" : destAcc;
      const creditAcc = custFrom;

      try {
        const res = await fetch("/api/vouchers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "receipt",
            date: new Date().toISOString().split("T")[0],
            debitAccount: debitAcc,
            creditAccount: creditAcc,
            amount: amt,
            mode: debitAcc.includes("Bank") ? "bank" : "cash",
            referenceNo: `REC-AI-${Date.now().toString().slice(-4)}`,
            narration: `AI Customer Receipt Voucher from ${custFrom}`,
          }),
        });
        if (res.ok) {
          const created = await res.json();
          const logText = `Receipt Voucher ${created.voucherNo} posted (MVR ${amt})!`;
          setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
          speakFeedback(`Receipt Voucher of MVR ${amt} from ${custFrom} posted.`);
          if (onRefresh) onRefresh();
          return;
        }
      } catch (e) {}
    }

    // 4.1 Stock Transfer Between Godowns ("Transfer 20 Rice bags from Warehouse A to Warehouse B")
    const transferMatch = text.match(/^(?:transfer|move)\s+(\d+)\s+(?:bags?|units?|sacks?|tins?)?\s*(?:of)?\s*(.+?)\s+from\s+(?:warehouse|godown)\s+([a-r])\s+to\s+(?:warehouse|godown)\s+([a-r])/i);
    if (transferMatch) {
      const qty = parseInt(transferMatch[1], 10);
      const prodNameQuery = transferMatch[2].trim();
      const fromGdn = transferMatch[3].toUpperCase() as Godown;
      const toGdn = transferMatch[4].toUpperCase() as Godown;

      const prod = products.find(p => p.name.toLowerCase().includes(prodNameQuery.toLowerCase()) || prodNameQuery.toLowerCase().includes(p.name.toLowerCase()));
      if (prod && onAddEntry) {
        const outItem: InvoiceItem = {
          productId: prod.id, godown: fromGdn, quantity: qty, pricePerUnit: prod.buyPrice, gstPercent: 0, subTotal: qty * prod.buyPrice, grandTotal: qty * prod.buyPrice
        };
        await onAddEntry({
          type: "out", date: new Date().toISOString().split("T")[0], partner: "Internal Transfer", note: `Stock Transfer to Godown ${toGdn}`, paymentType: "cash", items: [outItem], subType: "stock_transfer"
        });

        const inItem: InvoiceItem = {
          productId: prod.id, godown: toGdn, quantity: qty, pricePerUnit: prod.buyPrice, gstPercent: 0, subTotal: qty * prod.buyPrice, grandTotal: qty * prod.buyPrice
        };
        await onAddEntry({
          type: "in", date: new Date().toISOString().split("T")[0], partner: "Internal Transfer", note: `Stock Transfer from Godown ${fromGdn}`, paymentType: "cash", items: [inItem], subType: "stock_transfer"
        });

        const logText = `Stock Transfer: Moved ${qty} ${prod.name} from Godown ${fromGdn} to Godown ${toGdn}.`;
        setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
        speakFeedback(`Transferred ${qty} ${prod.name} from Warehouse ${fromGdn} to Warehouse ${toGdn}.`);
        if (onRefresh) onRefresh();
        return;
      }
    }

    // 4.2 Physical Inventory Adjustment ("Physical count of Sugar in Warehouse B is 85 bags")
    const physMatch = text.match(/^(?:physical\s+count|physical\s+stock|count)\s+of\s+(.+?)\s+in\s+(?:warehouse|godown)\s+([a-r])\s+is\s+(\d+)/i);
    if (physMatch) {
      const prodNameQuery = physMatch[1].trim();
      const gdn = physMatch[2].toUpperCase() as Godown;
      const countVal = parseInt(physMatch[3], 10);

      const prod = products.find(p => p.name.toLowerCase().includes(prodNameQuery.toLowerCase()) || prodNameQuery.toLowerCase().includes(p.name.toLowerCase()));
      if (prod && onAddEntry) {
        const bookStock = prod.godownStocks?.[gdn] || 0;
        const diff = countVal - bookStock;

        if (diff !== 0) {
          const adjType = diff > 0 ? "in" : "out";
          const adjQty = Math.abs(diff);
          const item: InvoiceItem = {
            productId: prod.id, godown: gdn, quantity: adjQty, pricePerUnit: prod.buyPrice, gstPercent: 0, subTotal: adjQty * prod.buyPrice, grandTotal: adjQty * prod.buyPrice
          };
          await onAddEntry({
            type: adjType, date: new Date().toISOString().split("T")[0], partner: "Physical Audit Adjustment", note: `Physical Audit: ${countVal} (Variance: ${diff > 0 ? "+" : ""}${diff})`, paymentType: "cash", items: [item], subType: "physical_stock"
          });
        }

        const logText = `Physical Stock Entry: ${prod.name} in Godown ${gdn} adjusted to ${countVal} (Book: ${bookStock}).`;
        setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
        speakFeedback(`Logged physical count adjustment for ${prod.name} in Warehouse ${gdn}: ${countVal} units.`);
        if (onRefresh) onRefresh();
        return;
      }
    }

    // 5.1 Sales Quotation ("Quote 30 Wheat bags to Customer Al-Madina Traders")
    const qtnMatch = text.match(/^(?:quote|quotation)\s+(\d+)\s+(?:bags?|tins?|units?|sacks?)?\s*(?:of)?\s*(.+?)\s+to\s+(?:customer\s+)?(.+)/i);
    if (qtnMatch) {
      const qty = parseInt(qtnMatch[1], 10);
      const prodNameQuery = qtnMatch[2].trim();
      const custName = qtnMatch[3].trim();

      const prod = products.find(p => p.name.toLowerCase().includes(prodNameQuery.toLowerCase()) || prodNameQuery.toLowerCase().includes(p.name.toLowerCase()));
      if (prod && onAddEntry) {
        const subVal = qty * prod.sellPrice;
        const item: InvoiceItem = {
          productId: prod.id, godown: getBestGodownForProduct(prod), quantity: qty, pricePerUnit: prod.sellPrice, gstPercent: 12, subTotal: subVal, grandTotal: subVal * 1.12
        };
        const res = await onAddEntry({
          type: "out", date: new Date().toISOString().split("T")[0], partner: custName, note: "AI Sales Quotation", paymentType: "credit", items: [item], subType: "quotation"
        });
        if (res) {
          const logText = `Quotation ${res.invoiceNo} issued for ${custName}!`;
          setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
          speakFeedback(`Drafted Sales Quotation for ${qty} ${prod.name} to ${custName}.`);
          if (onRefresh) onRefresh();
          return;
        }
      }
    }

    // 5.2 Delivery Note ("Issue Delivery Note for 15 Oil Tins to Royal Hotel")
    const dlnMatch = text.match(/^(?:issue\s+delivery\s+note|delivery\s+note)\s+(?:for\s+)?(\d+)\s+(?:tins?|bags?|units?|sacks?)?\s*(?:of)?\s*(.+?)\s+to\s+(?:customer\s+)?(.+)/i);
    if (dlnMatch) {
      const qty = parseInt(dlnMatch[1], 10);
      const prodNameQuery = dlnMatch[2].trim();
      const custName = dlnMatch[3].trim();

      const prod = products.find(p => p.name.toLowerCase().includes(prodNameQuery.toLowerCase()) || prodNameQuery.toLowerCase().includes(p.name.toLowerCase()));
      if (prod && onAddEntry) {
        const subVal = qty * prod.sellPrice;
        const item: InvoiceItem = {
          productId: prod.id, godown: getBestGodownForProduct(prod), quantity: qty, pricePerUnit: prod.sellPrice, gstPercent: 12, subTotal: subVal, grandTotal: subVal * 1.12
        };
        const res = await onAddEntry({
          type: "out", date: new Date().toISOString().split("T")[0], partner: custName, note: "AI Delivery Note", paymentType: "credit", items: [item], subType: "delivery_note"
        });
        if (res) {
          const logText = `Delivery Note ${res.invoiceNo} issued for ${custName}!`;
          setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
          speakFeedback(`Issued Delivery Note for ${qty} ${prod.name} to ${custName}.`);
          if (onRefresh) onRefresh();
          return;
        }
      }
    }

    // 6. Sales Return ("Return 3 damaged Rice bags from Customer Apex Trade")
    const retMatch = text.match(/^(?:return|sales\s+return|credit\s+note)\s+(\d+)\s+(?:damaged\s+)?(?:bags?|units?|tins?)?\s*(?:of)?\s*(.+?)\s+from\s+(?:customer\s+)?(.+)/i);
    if (retMatch) {
      const qty = parseInt(retMatch[1], 10);
      const prodNameQuery = retMatch[2].trim();
      const custName = retMatch[3].trim();

      const prod = products.find(p => p.name.toLowerCase().includes(prodNameQuery.toLowerCase()) || prodNameQuery.toLowerCase().includes(p.name.toLowerCase()));
      if (prod && onAddEntry) {
        const subVal = qty * prod.sellPrice;
        const item: InvoiceItem = {
          productId: prod.id, godown: getBestGodownForProduct(prod), quantity: qty, pricePerUnit: prod.sellPrice, gstPercent: 12, subTotal: subVal, grandTotal: subVal * 1.12
        };
        const res = await onAddEntry({
          type: "in", date: new Date().toISOString().split("T")[0], partner: custName, note: "AI Credit Note Return (Damaged Items)", paymentType: "credit", items: [item], subType: "credit_note"
        });
        if (res) {
          const logText = `Credit Note ${res.invoiceNo} issued for ${custName}!`;
          setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
          speakFeedback(`Generated Sales Credit Note for ${qty} ${prod.name} from ${custName}.`);
          if (onRefresh) onRefresh();
          return;
        }
      }
    }

    // 7. Rapid Attendance Marking ("Mark Employee Rahul and Vijay Present today, mark Suresh Absent")
    const attMatch = text.match(/^(?:mark\s+(?:employee\s+)?|attendance\s+)(.+)/i);
    if (attMatch) {
      const phrases = attMatch[1].split(/\s*,\s*|\s+and\s+/i);
      const updatedNames: string[] = [];

      const today = new Date().toISOString().split("T")[0];
      const activeCompanyId = localStorage.getItem("active_company_id") || "fb_evening";
      const existingAtt = JSON.parse(localStorage.getItem(`company_${activeCompanyId}_payroll_attendance`) || localStorage.getItem("payroll_attendance") || "{}");

      phrases.forEach(phrase => {
        const isPresent = phrase.toLowerCase().includes("present");
        const isAbsent = phrase.toLowerCase().includes("absent");
        const status = isPresent ? "Present" : isAbsent ? "Absent" : "Present";

        const namePart = phrase.replace(/\b(?:present|absent|today|employee)\b/gi, "").trim();
        const names = namePart.split(/\s+(?:and|&)\s+/i);
        names.forEach(n => {
          const cleanName = n.trim();
          if (cleanName) {
            if (!existingAtt[today]) existingAtt[today] = {};
            existingAtt[today][cleanName] = status;
            updatedNames.push(`${cleanName} (${status})`);
          }
        });
      });

      localStorage.setItem(`company_${activeCompanyId}_payroll_attendance`,  JSON.stringify(existingAtt));
      const logText = `Attendance marked for today: ${updatedNames.join(", ")}.`;
      setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
      speakFeedback(`Marked staff attendance: ${updatedNames.join(", ")}.`);
      if (onRefresh) onRefresh();
      return;
    }

    // 8. Master Product Price Updates ("Set selling price of Sunflower Oil 1L to MVR 165")
    const priceMatch = text.match(/^(?:set|update)\s+(?:selling\s+price|purchase\s+price|buy\s+price|price)\s+of\s+(.+?)\s+to\s+(?:MVR|Rf|₹)?\s*([\d,.]+)/i);
    if (priceMatch) {
      const prodNameQuery = priceMatch[1].trim();
      const newPrice = parseFloat(priceMatch[2].replace(/,/g, ""));
      const isBuyPrice = text.includes("purchase") || text.includes("buy");

      const prod = products.find(p => p.name.toLowerCase().includes(prodNameQuery.toLowerCase()) || prodNameQuery.toLowerCase().includes(p.name.toLowerCase()));
      if (prod) {
        const updatedProd = {
          ...prod,
          [isBuyPrice ? "buyPrice" : "sellPrice"]: newPrice
        };
        try {
          const res = await fetch("/api/products", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(updatedProd),
          });
          if (res.ok) {
            const logText = `Updated ${isBuyPrice ? "Buy" : "Selling"} Price of ${prod.name} to MVR ${newPrice}.`;
            setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
            speakFeedback(`Updated price of ${prod.name} to MVR ${newPrice}.`);
            if (onRefresh) onRefresh();
            return;
          }
        } catch (e) {}
      }
    }

    // 0.05 Check if cart controls are allowed when using cart verbs
    if (!isCartActive && /(?:add|sell|purchase|insert|get|put|buy|clear|reset|delete|remove|undo|post|generate|save|print)/i.test(text)) {
      const isPurchaseVerb = /(?:purchase|buy|import|supplier)/i.test(text);
      const targetPage = isPurchaseVerb ? "purchase" : "sales";
      const targetName = isPurchaseVerb ? "Purchase Billing" : "Sales Billing";

      setLogs(prev => [{ text: `Cart commands unavailable on this page. Navigating to ${targetName}...`, success: false }, ...prev].slice(0, 10));
      speakFeedback(`Cart commands for ${isPurchaseVerb ? "purchases" : "sales"} are available on ${targetName}. Taking you there now.`);
      if (setPage) setPage(targetPage);
      return;
    }

    // 0.2 Theme controls
    if ((text.includes("dark mode") || text.includes("light mode") || text.includes("switch theme")) && setDarkMode) {
      setDarkMode(!darkMode);
      const logText = `Toggled display theme.`;
      setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
      speakFeedback(`Toggling display theme.`);
      return;
    }

    // 0.3 Register partner (Customer/Supplier)
    const registerMatch = text.match(/(?:register|create|add)\s+(customer|supplier|partner|vendor)\s+([a-zA-Z0-9\s]+)$/);
    if (registerMatch && onRegisterPartner) {
      const partnerName = registerMatch[2].trim().replace(/\b\w/g, c => c.toUpperCase());
      onRegisterPartner(partnerName).then(newPartner => {
        if (newPartner) {
          setSelectedPartnerId(newPartner.id);
          setPartnerSearch(newPartner.name);
          const logText = `Registered and selected: ${newPartner.name}.`;
          setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
          speakFeedback(`Registered and selected ${newPartner.name}.`);
        } else {
          speakFeedback(`Failed to register partner.`);
        }
      });
      return;
    }
    
    // Flexible Cart item addition parser (handles "Add 5 kg Pista", "Pista 5 kg", "5 kg Pista", "Pista 5", "10 Cardamom")
    let flexQty = 0;
    let flexProdQuery = "";
    
    const matchVQP = text.match(/(?:add|sell|purchase|insert|get|put|buy)\s+(\d+)\s*(?:bags?|tins?|kg|pcs|units?|boxes?|sacks?)?\s*(?:of)?\s*([a-zA-Z\s0-9]+)/i);
    const matchPQ = text.match(/^([a-zA-Z\s]+?)\s+(\d+)\s*(?:bags?|tins?|kg|pcs|units?|boxes?|sacks?)?$/i);
    const matchQP = text.match(/^(\d+)\s*(?:bags?|tins?|kg|pcs|units?|boxes?|sacks?)?\s*(?:of)?\s*([a-zA-Z\s0-9]+)$/i);

    if (matchVQP) {
      flexQty = parseInt(matchVQP[1], 10);
      flexProdQuery = matchVQP[2].trim();
    } else if (matchPQ) {
      flexQty = parseInt(matchPQ[2], 10);
      flexProdQuery = matchPQ[1].trim();
    } else if (matchQP) {
      flexQty = parseInt(matchQP[1], 10);
      flexProdQuery = matchQP[2].trim();
    }
    
    if (flexQty > 0 && flexProdQuery) {
      const qty = flexQty;
      let prodNameQuery = flexProdQuery;
      
      const GODOWN_MAPPING: Record<string, Godown> = {
        "a": "A", "eight": "A", "hey": "A", "ay": "A", "1": "A",
        "b": "B", "bee": "B", "be": "B", "2": "B",
        "c": "C", "see": "C", "sea": "C", "3": "C",
        "d": "D", "dee": "D", "4": "D",
        "e": "E", "ee": "E", "5": "E",
        "f": "F", "ef": "F", "6": "F",
        "g": "G", "gee": "G", "7": "G",
        "h": "H", "eighty": "H", "age": "H", "each": "H", "8": "H",
        "i": "I", "eye": "I", "9": "I",
        "j": "J", "jay": "J", "10": "J",
        "k": "K", "kay": "K", "11": "K",
        "l": "L", "el": "L", "12": "L",
        "m": "M", "em": "M", "13": "M",
        "n": "N", "en": "N", "14": "N",
        "o": "O", "oh": "O", "15": "O",
        "p": "P", "pee": "P", "16": "P",
        "q": "Q", "queue": "Q", "cue": "Q", "17": "Q",
        "r": "R", "are": "R", "our": "R", "or": "R", "18": "R"
      };

      const godownMatch = text.match(/(?:from|in|into|to|at)?\s*(?:godown|go\s+down|go-down)\s+(\w+)/);
      let gdnQuery: Godown | null = null;
      
      if (godownMatch) {
        const gdnWord = godownMatch[1].toLowerCase();
        if (GODOWN_MAPPING[gdnWord]) {
          gdnQuery = GODOWN_MAPPING[gdnWord];
        }
        prodNameQuery = prodNameQuery.replace(godownMatch[0], "").replace(/\s+/g, " ").trim();
      }

      const allGodownsMatch = text.match(/(?:from|in|into|to|at)?\s*(?:all\s+godowns|all\s+godown|godowns\s+a\s+to\s+r|godown\s+a\s+to\s+r)/);
      const addFromAll = !!allGodownsMatch;
      if (addFromAll && allGodownsMatch) {
        prodNameQuery = prodNameQuery.replace(allGodownsMatch[0], "").replace(/\s+/g, " ").trim();
      }
      
      const product = products.find(p => p.name.toLowerCase().includes(prodNameQuery) || prodNameQuery.includes(p.name.toLowerCase()));
      if (!product) {
        setLogs(prev => [{ text: `Product "${prodNameQuery}" not found.`, success: false }, ...prev].slice(0, 10));
        speakFeedback(`Sorry, I couldn't find the product ${prodNameQuery}.`);
        return;
      }

      if (addFromAll) {
        const compGodowns = getCompanyGodowns(activeCompanyId);
        const godownsToAdd = type === "in"
          ? compGodowns
          : compGodowns.filter(g => (product.godownStocks?.[g] || 0) > 0);
          
        const targetGodowns = godownsToAdd.length > 0 ? godownsToAdd : (compGodowns.length > 0 ? [compGodowns[0]] : []);
        
        const newItems: InvoiceItem[] = targetGodowns.map(gdn => {
          const rateVal = type === "in" ? product.buyPrice : product.sellPrice;
          const gstVal = 12;
          const subTotalVal = qty * rateVal;
          const taxVal = subTotalVal * (gstVal / 100);
          return {
            productId: product.id,
            godown: gdn,
            quantity: qty,
            pricePerUnit: rateVal,
            gstPercent: gstVal,
            subTotal: subTotalVal,
            grandTotal: subTotalVal + taxVal
          };
        });

        setCartItems(prev => [...prev, ...newItems]);
        const logText = `Added ${qty} ${product.name} from Godowns ${targetGodowns.join(", ")} to cart.`;
        setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
        speakFeedback(`Added ${qty} ${product.name} from all matching godowns.`);
        return;
      }
      
      let finalGdn: Godown;
      if (gdnQuery) {
        finalGdn = gdnQuery;
      } else {
        finalGdn = getBestGodownForProduct(product);
      }
      
      const rateVal = type === "in" ? product.buyPrice : product.sellPrice;
      const gstVal = 12;
      const subTotalVal = qty * rateVal;
      const taxVal = subTotalVal * (gstVal / 100);
      
      const newItem: InvoiceItem = {
        productId: product.id,
        godown: finalGdn,
        quantity: qty,
        pricePerUnit: rateVal,
        gstPercent: gstVal,
        subTotal: subTotalVal,
        grandTotal: subTotalVal + taxVal
      };
      
      setCartItems(prev => [...prev, newItem]);
      
      const logText = `Added ${qty} ${product.name} from Godown ${finalGdn} to cart.`;
      setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
      speakFeedback(`Added ${qty} ${product.name} from Godown ${finalGdn}.`);
      return;
    }
    
    // Set Partner
    const partnerMatch = text.match(/(?:set|select|change)?\s*(?:customer|supplier|partner|vendor)?\s*(?:to|as)?\s*([a-zA-Z0-9\s]+)$/);
    if (partnerMatch) {
      const partnerQuery = partnerMatch[1].trim();
      if (!["clear cart", "clear", "reset", "generate bill", "post bill", "generate invoice", "save bill", "print bill", "delete last", "remove last"].includes(text)) {
        const partner = partners.find(p => p.name.toLowerCase().includes(partnerQuery) || partnerQuery.includes(p.name.toLowerCase()));
        if (partner) {
          setSelectedPartnerId(partner.id);
          setPartnerSearch(partner.name);
          const logText = `Partner set to ${partner.name}.`;
          setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
          speakFeedback(`Partner set to ${partner.name}.`);
          return;
        }
      }
    }
    
    // Clear cart
    if (text.includes("clear") || text === "reset") {
      setCartItems([]);
      const logText = "Cart cleared.";
      setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
      speakFeedback("Billing cart cleared.");
      return;
    }
    
    // Delete last item
    if (text.includes("delete last") || text.includes("remove last") || text === "undo") {
      setCartItems(prev => {
        if (prev.length === 0) {
          speakFeedback("Cart is already empty.");
          return prev;
        }
        const updated = prev.slice(0, prev.length - 1);
        const logText = "Removed last item.";
        setLogs(logsPrev => [{ text: logText, success: true }, ...logsPrev].slice(0, 10));
        speakFeedback("Removed last item.");
        return updated;
      });
      return;
    }
    
    // Generate / Post bill
    if (text.includes("generate bill") || text.includes("post bill") || text.includes("generate invoice") || text.includes("save bill") || text.includes("print bill")) {
      handleGenerateBill();
      const logText = "Billing submission triggered.";
      setLogs(prev => [{ text: logText, success: true }, ...prev].slice(0, 10));
      speakFeedback("Posting bill.");
      return;
    }

    // RAG Q&A general query fallback
    const isQuestion = /^(?:ask\s+ai|question|query|ask)\b/i.test(text) || 
                       /\b(?:how|what|who|where|why|when|is|are|stock|revenue|profit|perishable|margin|cost|total|ledger|price|rate|balance)\b/i.test(text);
    if (isQuestion) {
      const cleanQuery = text.replace(/^(?:ask\s+ai|question|query|ask)\s+/i, "");
      setLogs(prev => [{ text: `Querying AI: "${cleanQuery}"...`, success: true }, ...prev].slice(0, 10));
      speakFeedback("Thinking...");
      fetch("/api/ai/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: cleanQuery })
      })
      .then(res => {
        if (!res.ok) throw new Error("Server error");
        return res.json();
      })
      .then(data => {
        const answer = data.responseText;
        const cleanSpeech = answer.replace(/<DIRECTIVE>.*?<\/DIRECTIVE>/gs, "").replace(/[#*`_~]/g, "").replace(/-\s+/g, "").replace(/\n/g, " ").trim();
        setLogs(prev => [{ text: `AI: ${cleanSpeech.slice(0, 80)}...`, success: true }, ...prev].slice(0, 10));
        speakFeedback(cleanSpeech);
      })
      .catch(err => {
        setLogs(prev => [{ text: `AI Query failed: ${err.message}`, success: false }, ...prev].slice(0, 10));
        speakFeedback("Sorry, I encountered an error querying the database.");
      });
      return;
    }
    
    // Command not recognized
    setLogs(prev => [{ text: `Command not recognized: "${rawText}"`, success: false }, ...prev].slice(0, 10));
    speakFeedback("I didn't catch that command.");
  };

  const startListening = () => {
    if (!SpeechRecognition) {
      toast.error("Speech recognition is not supported in this browser. Please use Chrome.");
      return;
    }
    
    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    
    recognition.onstart = () => {
      setIsListening(true);
    };
    
    recognition.onresult = (event: any) => {
      const resultText = event.results[0][0].transcript;
      handleVoiceCommand(resultText);
    };
    
    recognition.onerror = (event: any) => {
      setIsListening(false);
      if (event.error === "no-speech") {
        toast.warning("No speech detected.");
      } else {
        toast.error(`Voice error: ${event.error}`);
      }
    };
    
    recognition.onend = () => {
      setIsListening(false);
    };
    
    recognition.start();
  };

  return (
    <div className="bg-card border border-border/80 p-4 rounded-2xl flex flex-col justify-between shadow-sm min-h-[460px] h-[calc(100vh-140px)] relative overflow-hidden">
      <div className="space-y-4 flex-1 flex flex-col z-10">
        {/* Sleek Minimal Header */}
        <div className="flex items-center justify-between border-b border-border/60 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <Sparkles size={15} className="animate-pulse" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-foreground font-mono uppercase tracking-wider">AI Assistant</h3>
              <div className="flex items-center gap-1.5 text-[9px] text-muted-foreground font-mono">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span>
                <span className="text-emerald-500 font-semibold">Active</span> · EN
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMuteVoice(prev => !prev)}
            className="p-1.5 text-muted-foreground hover:text-foreground bg-secondary/40 hover:bg-secondary border border-border/60 rounded-lg transition-colors text-xs"
            title={muteVoice ? "Unmute AI Voice Feedback" : "Mute AI Voice Feedback"}
          >
            {muteVoice ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
        </div>

        {/* Hero Mic Visualizer */}
        <div className="flex flex-col items-center justify-center py-5 bg-secondary/10 rounded-2xl border border-border/40 relative overflow-hidden flex-1 min-h-[150px] gap-3">
          {/* Subtle Listening Wave Animations */}
          {isListening && (
            <div className="absolute inset-0 flex items-center justify-center gap-1 opacity-20 pointer-events-none">
              <div className="w-1 h-12 bg-primary rounded-full animate-bounce delay-75"></div>
              <div className="w-1.5 h-16 bg-primary rounded-full animate-bounce delay-150"></div>
              <div className="w-1 h-10 bg-primary rounded-full animate-bounce delay-300"></div>
              <div className="w-1.5 h-20 bg-primary rounded-full animate-bounce delay-200"></div>
              <div className="w-1 h-12 bg-primary rounded-full animate-bounce delay-100"></div>
            </div>
          )}

          {/* Minimal Mic Button */}
          <button
            type="button"
            onClick={startListening}
            className={`w-16 h-16 rounded-full flex items-center justify-center transition-all duration-300 transform active:scale-95 shadow-md ${
              isListening
                ? "bg-red-500 text-white scale-110 animate-pulse ring-4 ring-red-500/20"
                : "bg-primary text-primary-foreground hover:scale-105 hover:shadow-lg"
            }`}
          >
            {isListening ? <MicOff size={26} /> : <Mic size={26} />}
          </button>

          <div className="text-center px-3 z-10 space-y-1">
            <p className="text-xs font-semibold text-foreground">
              {isListening ? "Listening..." : "Speak or Type Command"}
            </p>
            <p className="text-[10px] text-muted-foreground font-mono truncate max-w-[200px]">
              {transcript ? `"${transcript}"` : 'e.g. "Add 10 Sugar Godown A"'}
            </p>
          </div>
        </div>

        {/* Clean Integrated Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (textInput.trim()) {
              handleVoiceCommand(textInput);
              setTextInput("");
            }
          }}
          className="flex items-center gap-1.5 bg-secondary/20 border border-border/70 rounded-xl p-1 focus-within:border-primary/60 transition-colors"
        >
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="Type AI command..."
            className="flex-1 px-2.5 py-1 bg-transparent text-xs font-mono text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
          />
          <button
            type="submit"
            className="p-1.5 bg-primary text-primary-foreground rounded-lg hover:opacity-90 transition-opacity"
          >
            <Send size={12} />
          </button>
        </form>

        {/* Minimal Quick Action Pills */}
        <div className="space-y-1.5">
          <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider font-semibold">Quick Actions</div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: "+ Add 10 Sugar", cmd: "Add 10 Sugar" },
              { label: "📦 Godown A", cmd: "from Godown A" },
              { label: "⚡ Clear Cart", cmd: "Clear cart" },
              { label: "🚀 Post Bill", cmd: "Post bill" },
            ].map((chip, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleVoiceCommand(chip.cmd)}
                className="px-2.5 py-1 bg-secondary/30 hover:bg-secondary text-foreground border border-border/50 rounded-lg text-[10px] font-mono transition-colors"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {/* Clean Minimal Execution Feed */}
        <div className="space-y-1.5">
          <div className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider font-semibold">Recent Activity</div>
          <div className="bg-secondary/10 border border-border/40 rounded-xl p-2.5 min-h-[70px] max-h-[70px] overflow-y-auto space-y-1 font-mono text-[10px]">
            {logs.length === 0 ? (
              <div className="text-muted-foreground/60 italic">Ready for commands...</div>
            ) : (
              logs.slice(0, 3).map((log, idx) => (
                <div key={idx} className={`flex items-center gap-1.5 ${log.success ? "text-emerald-500" : "text-red-400"}`}>
                  <span>{log.success ? "✓" : "✗"}</span>
                  <span className="truncate">{log.text}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Neat Cheatsheet Footer */}
      <div className="border-t border-border/40 pt-2.5 mt-2 space-y-1">
        <div className="flex items-center gap-1 text-[10px] font-mono text-muted-foreground font-semibold uppercase tracking-wider">
          <HelpCircle size={11} />
          <span>Cheatsheet</span>
        </div>
        <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[9px] font-mono text-muted-foreground">
          <div><span className="text-foreground font-medium">Add:</span> "Add 10 Sugar"</div>
          <div><span className="text-foreground font-medium">Godown:</span> "...from Godown A"</div>
          <div><span className="text-foreground font-medium">Customer:</span> "Select John"</div>
          <div><span className="text-foreground font-medium">Post:</span> "Post bill"</div>
        </div>
      </div>
    </div>
  );
}

// ─── AI PDF → Sales & Purchase Billing AI Converter ─────────────────────────────

export default VoiceBillingAssistant;
