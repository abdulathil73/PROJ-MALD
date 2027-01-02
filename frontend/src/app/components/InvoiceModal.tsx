import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Camera, FileCheck, Printer, X, Download, Send, Loader2, Eye
} from "lucide-react";
import { toast } from "sonner";
import type { Customer, Product, StockEntry, Supplier } from "../types";
import {
  PRECONFIGURED_COMPANIES, getGodownDisplayName, getStockEntrySubTotal, getStockEntryGrandTotal, formatDDMMYYYY, formatDocumentReference, fmtAmount
} from "../utils/appUtils";
import { formatStockQty } from "../packingUtils";
import { buildInvoicePdf, invoicePdfFileName } from "../utils/invoicePdf";
import { getCompanyLogoUrl } from "../utils/companyLogos";
import ViberShareInvoiceModal from "./ViberShareInvoiceModal";
import {
  openViberProtocol,
  prepareInvoicePdfForViber,
  sendInvoiceDirectToViber,
} from "../utils/viberDirect";
import PaymentStamp, { DeliveredStamp } from "./PaymentStamp";
import {
  getNormalizedEntryPayments,
} from "../utils/splitPaymentUtils";
import {
  formatPaymentMethodUpper,
  getInvoiceDocumentFlags,
  getInvoiceDocumentTitle,
  getInvoiceSealStatus,
} from "../utils/invoiceSealUtils";
import DeliveryPhotoViewerModal from "./DeliveryPhotoViewerModal";
import { getEntryDeliveryPhotos } from "../utils/deliveryPhotoUtils";
import { printInvoiceElementFromTop } from "../utils/invoicePrint";

function InvoiceModal({
  isOpen,
  onClose,
  invoice,
  products,
  customers = [],
  suppliers = [],
  entries = [],
  activeCompanyId,
  defaultPaperSize,
  onConvertQuotationToBill,
  onConvertDeliveryNoteToBill,
  onConvertGrnToPurchaseBill,
  onConvertPoToPurchaseBill,
  onConvertPoToGrn,
  onConvertLogisticsToPurchaseBill
}: {
  isOpen: boolean;
  onClose: () => void;
  invoice: StockEntry | null;
  products: Product[];
  customers?: Customer[];
  suppliers?: Supplier[];
  entries?: StockEntry[];
  activeCompanyId?: string;
  defaultPaperSize?: "a5" | "a4";
  onConvertQuotationToBill?: (invoice: StockEntry) => void;
  onConvertDeliveryNoteToBill?: (invoice: StockEntry) => void;
  onConvertGrnToPurchaseBill?: (invoice: StockEntry) => void;
  onConvertPoToPurchaseBill?: (invoice: StockEntry) => void;
  onConvertPoToGrn?: (invoice: StockEntry) => void;
  onConvertLogisticsToPurchaseBill?: (invoice: StockEntry) => void;
}) {
  const nextButtonRef = useRef<HTMLButtonElement>(null);
  const printAreaRef = useRef<HTMLDivElement>(null);
  // Fallback "Send via Viber" popup (only shown if this customer has no saved Viber/phone number).
  const [viberOpen, setViberOpen] = useState(false);
  const [viberLaunching, setViberLaunching] = useState(false);
  const [photoViewerIndex, setPhotoViewerIndex] = useState<number | null>(null);
  const [paperSize, setPaperSize] = useState<"a5" | "a4">(() => {
    if (defaultPaperSize === "a4" || defaultPaperSize === "a5") return defaultPaperSize;
    try {
      const saved = typeof localStorage !== "undefined" ? localStorage.getItem("invoice_print_paper_size") : null;
      if (saved === "a4" || saved === "a5") return saved;
    } catch {}
    return "a5";
  });
  const handleSelectPaperSize = (next: "a5" | "a4") => {
    setPaperSize(next);
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("invoice_print_paper_size", next);
      }
    } catch {}
  };
  const isA4Paper = paperSize === "a4";
  useEffect(() => {
    if (!isOpen) {
      setViberOpen(false);
      setViberLaunching(false);
      setPhotoViewerIndex(null);
      return;
    }
    if (invoice && invoice.type === "out" && invoice.subType !== "logistics") {
      void prepareInvoicePdfForViber({
        invoice,
        products,
        customers,
        suppliers,
        activeCompanyId,
      });
    }
  }, [isOpen, invoice, products, customers, suppliers, activeCompanyId]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        nextButtonRef.current?.focus();
      }, 100);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (viberOpen || photoViewerIndex !== null) return; // keys belong to the Viber popup or Photo Lightbox
      if (e.key === "Enter" || e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose, viberOpen, photoViewerIndex]);

  if (!isOpen || !invoice) return null;

  const {
    isSale,
    isQuotationDoc,
    isDeliveryNoteDoc,
    isGrnDoc,
    isPoDoc,
    isLogisticsDoc,
  } = getInvoiceDocumentFlags(invoice);
  const hidePricingDoc = isDeliveryNoteDoc || isGrnDoc;
  const documentHeading = getInvoiceDocumentTitle(invoice);
  // Direct 1-click Viber sending is available on all customer-facing Sales documents (invoices, quotations, delivery notes, credit notes).
  const canSendViaViber = isSale && !isLogisticsDoc;
  const expectedEtaStr = formatDDMMYYYY(invoice.expectedDeliveryDate || invoice.items?.find(i => i.expectedDeliveryDate)?.expectedDeliveryDate);

  const postedCompanyId = (invoice as any)?.companyId || (invoice as any)?.branchId || (activeCompanyId && activeCompanyId !== "all" ? activeCompanyId : "fb_evening");
  const postedCompany = PRECONFIGURED_COMPANIES.find(c => c && c.id === postedCompanyId) || PRECONFIGURED_COMPANIES[0];
  const companyName = postedCompany ? postedCompany.name : "F&B Evening Store Pvt Ltd";

  const effectiveSubTotal = getStockEntrySubTotal(invoice);
  const effectiveGrandTotal = getStockEntryGrandTotal(invoice);
  const effectiveGst = Math.max(0, effectiveGrandTotal - effectiveSubTotal);

  const isUsd = invoice.currency === "USD";
  const invSymbol = isUsd ? "$" : "MVR ";
  const invRate = invoice.currencyRate || 15.42;

  const normalizedPayments = getNormalizedEntryPayments(invoice);
  const isMultiPayment = normalizedPayments.length > 1;
  const sealStatus = getInvoiceSealStatus(invoice);
  const attachedPhotos = getEntryDeliveryPhotos(invoice, entries, products);

  // Resolve Customer / Supplier address, phone & GSTIN cleanly from invoice or master directory
  const cleanInfo = (val?: string | null) => {
    const s = String(val || "").trim();
    return !s || /^(n\/?a|none|null|undefined|-+|urp)$/i.test(s) ? "" : s;
  };
  const partnerNameKey = String(invoice.partner || "").trim().toLowerCase();
  const matchedPartner = isSale
    ? customers.find((c) => c && String(c.name || "").trim().toLowerCase() === partnerNameKey)
    : suppliers.find((s) => s && String(s.name || "").trim().toLowerCase() === partnerNameKey);
  const resolvedPartnerAddress = cleanInfo(invoice.partnerAddress) || cleanInfo(matchedPartner?.address);
  const resolvedPartnerPhone =
    cleanInfo(invoice.partnerPhone) ||
    cleanInfo((invoice as any).partnerViberNumber) ||
    cleanInfo(matchedPartner?.phone) ||
    cleanInfo((matchedPartner as any)?.viberNumber);
  const resolvedPartnerGst = cleanInfo(invoice.partnerGST) || cleanInfo(matchedPartner?.gstNo);
  const resolvedSupplierInvoiceNo = cleanInfo((invoice as any).supplierInvoiceNo);
  const resolvedReference = formatDocumentReference(invoice.note)
    .replace(/^ref(?:erence)?\s*[:#-]\s*/i, "")
    .trim();

  const formatItemGodown = (raw?: string | null) => {
    const cleaned = String(raw || "").trim();
    if (!cleaned) return "";
    return getGodownDisplayName(postedCompanyId, cleaned);
  };
  const uniqueGodownLabels = Array.from(
    new Set(
      (invoice.items && invoice.items.length > 0
        ? invoice.items.map((it) => formatItemGodown(it.godown || invoice.godown))
        : [formatItemGodown(invoice.godown)]
      ).filter(Boolean)
    )
  );

  const handleSendViaViber = async () => {
    if (viberLaunching) return;
    setViberLaunching(true);
    try {
      const result = await sendInvoiceDirectToViber({
        invoice,
        products,
        customers,
        suppliers,
        activeCompanyId,
      });
      if (result.status === "needs_phone") {
        setViberOpen(true);
        return;
      }
      if (result.status === "sent_via_api") {
        toast.success(
          `Invoice PDF (${result.fileName || "PDF"}) sent directly to ${result.customerName} (${result.phone}) on Viber!`,
          { duration: 6000 }
        );
        return;
      }
      if (result.status === "shared_file") {
        toast.success(
          `Invoice PDF (${result.fileName || "PDF"}) handed to Viber share for ${result.customerName} (${result.phone}).`,
          { duration: 6000 }
        );
        return;
      }
      toast.success(
        result.pdfUrl
          ? `Viber opened for ${result.customerName} (${result.phone}) with invoice text & PDF link ready — press Enter (or Paste) to send.`
          : `Viber opened for ${result.customerName} (${result.phone}) with invoice text ready (copied to clipboard).`,
        {
          duration: 7000,
          action: result.viberUrl
            ? {
                label: "Open Viber",
                onClick: () => openViberProtocol(result.viberUrl),
              }
            : undefined,
        }
      );
    } finally {
      setViberLaunching(false);
    }
  };

  const handleDownloadPdf = async () => {
    try {
      const doc = await buildInvoicePdf(invoice, products, activeCompanyId, {
        customers,
        suppliers,
        paperSize,
      });
      const saveName = invoicePdfFileName(invoice);
      doc.save(saveName);
      toast.success(`Downloaded ${paperSize.toUpperCase()} PDF invoice "${saveName}".`);
    } catch (err: any) {
      toast.error(`PDF generation failed: ${err.message}`);
    }
  };

  const handlePrintPaper = (targetSize: "a5" | "a4") => {
    handleSelectPaperSize(targetSize);
    printInvoiceElementFromTop(printAreaRef.current, {
      title: companyName,
      paperSize: targetSize,
    });
  };

  const modalContent = (
    <div className="invoice-print-modal fixed inset-0 z-[110] bg-black/55 flex items-center justify-center p-2 sm:p-3 overflow-hidden overscroll-contain print:static print:inset-auto print:block print:items-start print:justify-start print:h-auto print:min-h-0 print:m-0 print:p-0 print:bg-white print:overflow-visible">
      <style
        dangerouslySetInnerHTML={{
          __html: `
        @media print {
          @page {
            size: ${isA4Paper ? "A4 portrait" : "A5 portrait"};
            margin: ${isA4Paper ? "8mm" : "5mm"};
          }
          html, body {
            width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            overflow: visible !important;
            overflow-x: visible !important;
            overflow-y: visible !important;
            display: block !important;
            vertical-align: top !important;
          }
          body > *:not(.invoice-print-modal) {
            display: none !important;
          }
          .invoice-print-modal {
            position: static !important;
            inset: auto !important;
            top: 0 !important;
            left: 0 !important;
            display: block !important;
            align-items: flex-start !important;
            justify-content: flex-start !important;
            width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            overflow: visible !important;
          }
          .invoice-print-shell {
            position: static !important;
            display: block !important;
            width: 100% !important;
            max-width: none !important;
            height: auto !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            overflow: visible !important;
            background: #ffffff !important;
          }
          .invoice-print-scroll-body {
            position: static !important;
            display: block !important;
            flex: none !important;
            height: auto !important;
            max-height: none !important;
            overflow: visible !important;
          }
          .print-area {
            position: static !important;
            left: auto !important;
            top: 0 !important;
            display: block !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            box-shadow: none !important;
            border: none !important;
            padding: 0 !important;
            font-size: ${isA4Paper ? "12px" : "10px"} !important;
            line-height: ${isA4Paper ? "1.38" : "1.3"} !important;
            box-sizing: border-box !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .print-area > :first-child {
            margin-top: 0 !important;
            padding-top: 0 !important;
          }
          .print-area h1 {
            font-size: ${isA4Paper ? "19px" : "16.5px"} !important;
          }
          .print-area h2 {
            font-size: ${isA4Paper ? "13.5px" : "11.5px"} !important;
          }
          .print-area .invoice-company-sub {
            font-size: ${isA4Paper ? "11px" : "9.5px"} !important;
          }
          .print-area .invoice-meta-row {
            display: flex !important;
            justify-content: space-between !important;
            align-items: flex-start !important;
            gap: ${isA4Paper ? "12px" : "8px"} !important;
            width: 100% !important;
          }
          .print-area .invoice-meta-left {
            flex: 1 1 54% !important;
            min-width: 0 !important;
            font-size: ${isA4Paper ? "11px" : "9.5px"} !important;
          }
          .print-area .invoice-meta-right {
            flex: 0 0 44% !important;
            max-width: 44% !important;
            min-width: 0 !important;
            text-align: right !important;
            font-size: ${isA4Paper ? "11px" : "9.5px"} !important;
            overflow-wrap: break-word !important;
          }
          .print-area img.company-print-logo {
            max-height: ${isA4Paper ? "54px" : "42px"} !important;
          }
          .print-area .invoice-seal-paid {
            width: ${isA4Paper ? "88px" : "74px"} !important;
            height: ${isA4Paper ? "88px" : "74px"} !important;
            max-height: ${isA4Paper ? "88px" : "74px"} !important;
            border: none !important;
            outline: none !important;
            box-shadow: none !important;
            transform: none !important;
          }
          .print-area .invoice-seal-delivered {
            width: ${isA4Paper ? "138px" : "116px"} !important;
            height: ${isA4Paper ? "60px" : "52px"} !important;
            max-height: ${isA4Paper ? "60px" : "52px"} !important;
          }
          .print-area table {
            width: 100% !important;
            max-width: 100% !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
          }
          .print-area table,
          .print-area thead,
          .print-area thead tr,
          .print-area tbody,
          .print-area tbody tr,
          .print-area td {
            font-size: ${isA4Paper ? "11px" : "9.2px"} !important;
            line-height: ${isA4Paper ? "1.32" : "1.24"} !important;
          }
          .print-area th {
            font-size: ${isA4Paper ? "10px" : "7.8px"} !important;
            line-height: 1.15 !important;
            padding: ${isA4Paper ? "5px 4px" : "3.5px 1px"} !important;
            white-space: nowrap !important;
          }
          .print-area td {
            padding: ${isA4Paper ? "4.5px 4px" : "3px 1.5px"} !important;
          }
          .print-area .col-sr { width: 4.5% !important; }
          .print-area .invoice-product-col {
            width: ${isA4Paper ? "30%" : "27.8%"} !important;
            padding-left: ${isA4Paper ? "5px" : "2.5px"} !important;
            padding-right: ${isA4Paper ? "5px" : "2.5px"} !important;
          }
          .print-area .col-gdn { width: ${isA4Paper ? "6.5%" : "7.8%"} !important; }
          .print-area .col-pack { width: ${isA4Paper ? "12.5%" : "12.8%"} !important; }
          .print-area .col-qty { width: ${isA4Paper ? "6.5%" : "7.8%"} !important; }
          .print-area .col-rate { width: ${isA4Paper ? "9.5%" : "8.7%"} !important; }
          .print-area .col-gst { width: ${isA4Paper ? "8%" : "7.4%"} !important; }
          .print-area .col-exp { width: ${isA4Paper ? "11.5%" : "11.7%"} !important; }
          .print-area .col-total { width: ${isA4Paper ? "11%" : "11.5%"} !important; }
          .print-area table.invoice-table-dn .col-sr { width: 6% !important; }
          .print-area table.invoice-table-dn .invoice-product-col { width: 44% !important; }
          .print-area table.invoice-table-dn .col-gdn { width: 10% !important; }
          .print-area table.invoice-table-dn .col-pack { width: 16% !important; }
          .print-area table.invoice-table-dn .col-qty { width: 10% !important; }
          .print-area table.invoice-table-dn .col-exp { width: 14% !important; }
          .print-area .invoice-bottom-row {
            display: flex !important;
            flex-direction: row !important;
            align-items: flex-start !important;
            justify-content: space-between !important;
            gap: ${isA4Paper ? "14px" : "8px"} !important;
            width: 100% !important;
          }
          .print-area .invoice-bank-col {
            flex: 1 1 54% !important;
            min-width: 0 !important;
            font-size: ${isA4Paper ? "11.5px" : "9.8px"} !important;
          }
          .print-area .invoice-totals-col {
            flex: 0 0 43% !important;
            width: 43% !important;
            max-width: 43% !important;
            min-width: 0 !important;
            font-size: ${isA4Paper ? "11.5px" : "10px"} !important;
          }
          .print-area .invoice-grand-total-row,
          .print-area .invoice-grand-total-row span {
            font-size: ${isA4Paper ? "14px" : "12px"} !important;
          }
          .print-area thead {
            display: table-header-group;
          }
          .print-area tr {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .no-print {
            display: none !important;
          }
        }
      `,
        }}
      />

      <div className="invoice-print-shell bg-card border border-border rounded-lg shadow-xl w-full max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-1.5rem)] flex flex-col overflow-hidden font-sans print:block print:m-0 print:p-0 print:border-0 print:rounded-none print:shadow-none print:max-w-none print:max-h-none print:h-auto print:w-full print:overflow-visible">
        <div
          data-testid="invoice-print-toolbar"
          className="shrink-0 sticky top-0 z-20 px-4 py-3 border-b border-border bg-secondary/95 backdrop-blur-sm text-foreground flex flex-wrap justify-between items-center gap-2 no-print"
        >
          <div className="flex items-center gap-2">
            <Printer size={16} className="text-primary" />
            <h3 className="font-semibold text-sm text-foreground">{documentHeading} Preview</h3>
            <span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/25 text-[10px] font-semibold">
              {isA4Paper ? "A4 Portrait" : "A5 Default"}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5 items-center">
            {isQuotationDoc && (invoice.isCancelled || invoice.quotationStatus === "cancelled") && (
              <span className="px-2 py-0.5 bg-red-600/90 text-white rounded text-[10px] font-mono font-bold uppercase">
                ✕ CANCELLED
              </span>
            )}
            {isQuotationDoc && !invoice.isCancelled && invoice.quotationStatus !== "cancelled" && invoice.holdStock && !invoice.isBilled && (
              <span className="px-2 py-0.5 bg-amber-500 text-slate-950 rounded text-[10px] font-mono font-bold uppercase">
                🔒 STOCK HELD
              </span>
            )}
            {isQuotationDoc && !invoice.isCancelled && invoice.quotationStatus !== "cancelled" && !invoice.isBilled && invoice.quotationStatus !== "billed" && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onConvertQuotationToBill) onConvertQuotationToBill(invoice);
                }}
                className="px-2.5 py-1.5 bg-card border border-border hover:bg-secondary text-foreground rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileCheck size={13} className="text-primary" /> Convert to sales bill
              </button>
            )}
            {isDeliveryNoteDoc && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onConvertDeliveryNoteToBill) onConvertDeliveryNoteToBill(invoice);
                }}
                className="px-2.5 py-1.5 bg-card border border-border hover:bg-secondary text-foreground rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileCheck size={13} className="text-primary" /> Convert to sales bill
              </button>
            )}
            {isGrnDoc && !invoice.isBilled && !invoice.billedInvoiceNo && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onConvertGrnToPurchaseBill) onConvertGrnToPurchaseBill(invoice);
                }}
                className="px-2.5 py-1.5 bg-card border border-border hover:bg-secondary text-foreground rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileCheck size={13} className="text-primary" /> Convert to purchase bill
              </button>
            )}
            {isLogisticsDoc && onConvertLogisticsToPurchaseBill && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onConvertLogisticsToPurchaseBill(invoice);
                }}
                className="px-2.5 py-1.5 bg-card border border-border hover:bg-secondary text-foreground rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileCheck size={13} className="text-primary" /> Convert to purchase bill
              </button>
            )}
            {isPoDoc && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onConvertPoToGrn) onConvertPoToGrn(invoice);
                  }}
                  className="px-2.5 py-1.5 bg-card border border-border hover:bg-secondary text-foreground rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Receive goods (GRN) against this purchase order"
                >
                  <FileCheck size={13} className="text-primary" /> Convert to GRN
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onConvertPoToPurchaseBill) onConvertPoToPurchaseBill(invoice);
                  }}
                  className="px-2.5 py-1.5 bg-card border border-border hover:bg-secondary text-foreground rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileCheck size={13} className="text-primary" /> Convert to purchase bill
                </button>
              </>
            )}
            {attachedPhotos.length > 0 && (
              <button
                type="button"
                onClick={() => setPhotoViewerIndex(0)}
                className="px-2.5 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                title={`View ${attachedPhotos.length} attached delivery / receipt photo${attachedPhotos.length === 1 ? "" : "s"}`}
              >
                <Camera size={13} /> Photos ({attachedPhotos.length})
              </button>
            )}
            {canSendViaViber && (
              <button
                type="button"
                onClick={handleSendViaViber}
                disabled={viberLaunching}
                className="px-2.5 py-1.5 bg-[#7360f2] hover:bg-[#5e4bd8] text-white rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                title="Open customer's Viber chat directly with invoice message & PDF link ready to send"
              >
                {viberLaunching ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                {viberLaunching ? "Opening Viber…" : "Send via Viber"}
              </button>
            )}
            <div
              className="inline-flex items-center rounded-md border border-border bg-card p-0.5"
              role="group"
              aria-label="Paper size"
            >
              <button
                type="button"
                aria-pressed={!isA4Paper}
                onClick={() => handleSelectPaperSize("a5")}
                className={`px-2 py-1 rounded text-[11px] font-bold transition-colors cursor-pointer ${
                  !isA4Paper
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                title="Print and download in A5 portrait (top-aligned)"
              >
                A5
              </button>
              <button
                type="button"
                aria-pressed={isA4Paper}
                onClick={() => handleSelectPaperSize("a4")}
                className={`px-2 py-1 rounded text-[11px] font-bold transition-colors cursor-pointer ${
                  isA4Paper
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                title="Print and download in A4 portrait (top-aligned from top of page)"
              >
                A4
              </button>
            </div>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="px-2.5 py-1.5 bg-card border border-border hover:bg-secondary text-foreground rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download size={13} /> PDF
            </button>
            <button
              type="button"
              onClick={() => handlePrintPaper("a5")}
              className={`px-2.5 py-1.5 border rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                !isA4Paper
                  ? "bg-card border-primary/50 text-foreground hover:bg-secondary font-semibold"
                  : "bg-card border-border text-foreground hover:bg-secondary"
              }`}
              title="Print in A5 portrait starting strictly from the top of the page"
            >
              <Printer size={13} /> Print (A5)
            </button>
            <button
              type="button"
              onClick={() => handlePrintPaper("a4")}
              className={`px-2.5 py-1.5 border rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                isA4Paper
                  ? "bg-card border-primary/50 text-foreground hover:bg-secondary font-semibold"
                  : "bg-card border-border text-foreground hover:bg-secondary"
              }`}
              title="Print in A4 portrait starting strictly from the top of the page"
            >
              <Printer size={13} /> Print (A4)
            </button>
            <button
              ref={nextButtonRef}
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 bg-primary text-primary-foreground hover:opacity-95 rounded-md text-xs font-medium flex items-center gap-1 transition-opacity cursor-pointer"
            >
              Next bill (Enter)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 hover:bg-secondary rounded-md text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              aria-label="Close invoice preview"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable Preview Body — keeps the Print toolbar permanently pinned at top even on long 50+ item bills */}
        <div className="invoice-print-scroll-body flex-1 min-h-0 overflow-y-auto overscroll-contain bg-white print:flex-none print:overflow-visible print:h-auto print:max-h-none">
        {/* Printable A5 Default Invoice Canvas */}
        <div ref={printAreaRef} className="p-4 space-y-2.5 print-area bg-white text-slate-900 font-sans text-xs">
          <div className="text-center pb-2 border-b-2 border-slate-900">
            {getCompanyLogoUrl(postedCompanyId) && (
              <img
                src={getCompanyLogoUrl(postedCompanyId)!}
                alt={`${companyName} logo`}
                className="company-print-logo h-14 w-auto mx-auto mb-1 object-contain"
              />
            )}
            <h1 className="text-lg font-bold uppercase text-slate-950">
              {companyName}
            </h1>
            {postedCompany?.address && (
              <p className="invoice-company-sub text-[10px] text-slate-700 font-medium mt-0.5">{postedCompany.address}</p>
            )}
            {(postedCompany?.phone || postedCompany?.gstNo || postedCompany?.email) && (
              <p className="invoice-company-sub text-[9.5px] text-slate-600 mt-0.5 tabular-nums">
                {[
                  postedCompany.phone ? `Tel: ${postedCompany.phone}` : "",
                  postedCompany.email ? postedCompany.email : "",
                  postedCompany.gstNo ? `TIN: ${postedCompany.gstNo}` : "",
                ].filter(Boolean).join("  |  ")}
              </p>
            )}
          </div>

          <div className="invoice-meta-row flex justify-between items-start gap-4 border-b border-gray-200 pb-2 pt-0.5">
            <div className="invoice-meta-left min-w-0 flex-1">
              <div className="text-[10px] font-semibold text-slate-500">
                {isSale ? "Customer Details:" : "Supplier Details:"}
              </div>
              <h2 className="text-xs font-bold text-slate-950">{invoice.partner || "N/A"}</h2>
              {resolvedPartnerAddress && (
                <p className="text-[10px] text-slate-700 mt-0.5 leading-snug">
                  Address: <span className="font-medium text-slate-900">{resolvedPartnerAddress}</span>
                </p>
              )}
              {(resolvedPartnerPhone || resolvedPartnerGst) && (
                <p className="text-[10px] text-slate-600 mt-0.5 tabular-nums">
                  {[
                    resolvedPartnerPhone ? `Phone: ${resolvedPartnerPhone}` : "",
                    resolvedPartnerGst ? `GSTIN: ${resolvedPartnerGst}` : "",
                  ].filter(Boolean).join("  |  ")}
                </p>
              )}
            </div>
            <div className="invoice-meta-right text-right text-[10px] tabular-nums">
              <div className="flex items-center justify-end gap-1 mb-0.5">
                <span className="invoice-doc-badge inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-slate-100 text-slate-900 border border-slate-300">
                  {documentHeading}
                </span>
                {isUsd && (
                  <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-800 border border-slate-300">
                    USD ($)
                  </span>
                )}
              </div>
              <div className="text-slate-600">
                Bill #: <span className="font-bold text-slate-900">{invoice.invoiceNo || invoice.id.slice(0, 8)}</span>
              </div>
              {!isSale && resolvedSupplierInvoiceNo && (
                <div className="text-slate-700">
                  Supplier Inv #: <span className="font-bold text-slate-950">{resolvedSupplierInvoiceNo}</span>
                </div>
              )}
              <div className="text-slate-600">Date: {formatDDMMYYYY(invoice.date)}</div>
              {sealStatus.showPaymentOption && (
                <div className="text-slate-700">
                  Payment:{" "}
                  <span className="font-bold uppercase text-slate-950">
                    {sealStatus.paymentOptionLabel}
                  </span>
                </div>
              )}
              {uniqueGodownLabels.length > 0 && (
                <div className="text-slate-700">
                  {uniqueGodownLabels.length > 1 ? "Godowns:" : "Godown:"}{" "}
                  <span className="font-bold text-slate-950">
                    {uniqueGodownLabels.join(", ")}
                  </span>
                </div>
              )}
              {resolvedReference && (
                <div className="text-slate-700 max-w-[260px] ml-auto break-words">
                  Reference: <span className="font-semibold text-slate-900">{resolvedReference}</span>
                </div>
              )}
              {expectedEtaStr && (
                <div className="text-slate-800 font-semibold">ETA: {expectedEtaStr}</div>
              )}
              {isUsd && (
                <div className="text-[10px] text-slate-700 font-semibold">1 USD = {invRate} MVR</div>
              )}
            </div>
          </div>

          <table className={`w-full border-collapse text-left text-xs ${hidePricingDoc ? "invoice-table-dn" : ""}`}>
            <thead>
              <tr className="border-b-2 border-slate-300 bg-slate-100 text-[10px] text-slate-700">
                <th className="col-sr py-1 px-1.5 font-semibold text-center whitespace-nowrap">Sr.No</th>
                <th className="invoice-product-col py-1 px-2 font-semibold">Product</th>
                <th className="col-gdn py-1 px-1.5 font-semibold text-center whitespace-nowrap">Godown</th>
                <th className="col-pack py-1 px-1.5 font-semibold text-center whitespace-nowrap">Packing Type</th>
                <th className="col-qty py-1 px-1.5 font-semibold text-center whitespace-nowrap">Quantity</th>
                {!hidePricingDoc && <th className="col-rate py-1 px-1.5 font-semibold text-right whitespace-nowrap">Rate</th>}
                {!hidePricingDoc && <th className="col-gst py-1 px-1.5 font-semibold text-right whitespace-nowrap">GST Amt</th>}
                <th className="col-exp py-1 px-1.5 font-semibold text-center whitespace-nowrap">Expiry Date</th>
                {!hidePricingDoc && <th className="col-total py-1 px-1.5 font-semibold text-right whitespace-nowrap">Total Rate</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 text-[11px] tabular-nums">
              {invoice.items && invoice.items.length > 0 ? (
                invoice.items.map((item, idx) => {
                  const prod = products.find(p => p && p.id === item.productId);
                  const name = prod?.name || (item as any).productName || "Product Line Item";
                  const itemGodown = formatItemGodown(item.godown || invoice.godown) || "—";
                  const qty = item.quantity;
                  const rate = item.pricePerUnit;
                  const totalRate = item.subTotal || (qty * rate);
                  const gstPct = item.gstPercent ?? prod?.gstPercent ?? invoice.gstPercent ?? 0;
                  const gstAmt = (totalRate * gstPct) / 100;
                  const expiry = formatDDMMYYYY(item.expiryDate || invoice.expiryDate) || "N/A";
                  return (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="col-sr py-1 px-1.5 text-center font-semibold text-slate-600 whitespace-nowrap align-top">{idx + 1}</td>
                      <td className="invoice-product-col py-1 px-2 font-semibold text-slate-900 whitespace-normal break-words leading-snug align-top">{name}</td>
                      <td className="col-gdn py-1 px-1.5 text-center text-slate-800 font-semibold whitespace-nowrap">
                        {itemGodown}
                      </td>
                      <td className="col-pack py-1 px-1.5 text-center text-slate-700 font-medium whitespace-nowrap">
                        {item.packingType || "—"}
                      </td>
                      <td className="col-qty py-1 px-1.5 text-center font-semibold text-slate-900 whitespace-nowrap">
                        {formatStockQty(qty, 3)}
                      </td>
                      {!hidePricingDoc && <td className="col-rate py-1 px-1.5 text-right text-slate-800 whitespace-nowrap">{fmtAmount(rate)}</td>}
                      {!hidePricingDoc && <td className="col-gst py-1 px-1.5 text-right text-slate-800 whitespace-nowrap">{fmtAmount(gstAmt)}</td>}
                      <td className="col-exp py-1 px-1.5 text-center text-slate-700 whitespace-nowrap">{expiry}</td>
                      {!hidePricingDoc && <td className="col-total py-1 px-1.5 text-right font-bold text-slate-900 whitespace-nowrap">{fmtAmount(totalRate)}</td>}
                    </tr>
                  );
                })
              ) : (
                (() => {
                  const totalRate = invoice.subTotal || (invoice.quantity * (invoice.pricePerUnit || 0));
                  const gstPct = invoice.gstPercent ?? products.find(p => p && p.id === invoice.productId)?.gstPercent ?? 0;
                  const gstAmt = (totalRate * gstPct) / 100;
                  const itemGodown = formatItemGodown(invoice.godown) || "—";
                  return (
                    <tr>
                      <td className="col-sr py-1 px-1.5 text-center font-semibold text-slate-600 whitespace-nowrap align-top">1</td>
                      <td className="invoice-product-col py-1 px-2 font-semibold text-slate-900 whitespace-normal break-words leading-snug align-top">
                        {products.find(p => p && p.id === invoice.productId)?.name || invoice.productName || "Product Line Item"}
                      </td>
                      <td className="col-gdn py-1 px-1.5 text-center text-slate-800 font-semibold whitespace-nowrap">
                        {itemGodown}
                      </td>
                      <td className="col-pack py-1 px-1.5 text-center text-slate-700 font-medium whitespace-nowrap">
                        {invoice.packingType || "—"}
                      </td>
                      <td className="col-qty py-1 px-1.5 text-center font-semibold text-slate-900 whitespace-nowrap">
                        {formatStockQty(invoice.quantity, 3)}
                      </td>
                      {!hidePricingDoc && <td className="col-rate py-1 px-1.5 text-right text-slate-800 whitespace-nowrap">{fmtAmount(invoice.pricePerUnit || 0)}</td>}
                      {!hidePricingDoc && <td className="col-gst py-1 px-1.5 text-right text-slate-800 whitespace-nowrap">{fmtAmount(gstAmt)}</td>}
                      <td className="col-exp py-1 px-1.5 text-center text-slate-700 whitespace-nowrap">{formatDDMMYYYY(invoice.expiryDate) || "N/A"}</td>
                      {!hidePricingDoc && (
                        <td className="col-total py-1 px-1.5 text-right font-bold text-slate-900 whitespace-nowrap">
                          {fmtAmount(totalRate)}
                        </td>
                      )}
                    </tr>
                  );
                })()
              )}
            </tbody>
          </table>

          <div className="invoice-bottom-row flex flex-row print:flex-row justify-between items-start gap-3 border-t border-slate-300 pt-2">
            <div className="invoice-bank-col flex-1 min-w-0 space-y-1.5">
              {sealStatus.showPaymentOption && isMultiPayment && (
                <div className="bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 text-[11px] tabular-nums">
                  <div className="text-[10px] font-bold uppercase text-slate-600 mb-0.5">
                    Payment Breakdown
                  </div>
                  <div className="space-y-0.5">
                    {normalizedPayments.map((p, idx) => (
                      <div key={`${p.method}-${idx}`} className="flex justify-between gap-4 text-slate-800">
                        <span className="font-semibold uppercase">{formatPaymentMethodUpper(p.method)}</span>
                        <span className="font-mono font-bold text-slate-950">
                          {invSymbol}{fmtAmount(p.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {isSale && !hidePricingDoc && postedCompany?.bankDetails && (
                <div className="bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 text-[11px] tabular-nums">
                  <div className="text-[10px] font-bold uppercase text-slate-600">
                    Bank Details
                  </div>
                  <div className="font-mono font-bold text-slate-950 text-[11px] mt-0.5">
                    {postedCompany.bankDetails}
                  </div>
                </div>
              )}
            </div>
            {!hidePricingDoc && (
              <div className="invoice-totals-col w-full sm:w-60 print:w-48 shrink-0 space-y-0.5 text-xs print:text-[10px] tabular-nums">
                <div className="flex justify-between text-slate-600">
                  <span>Total Rate:</span>
                  <span className="font-semibold text-slate-900">{invSymbol}{fmtAmount(effectiveSubTotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Total GST:</span>
                  <span className="font-semibold text-slate-900">{invSymbol}{fmtAmount(effectiveGst)}</span>
                </div>
                <div className="invoice-grand-total-row flex justify-between font-bold text-xs text-slate-950 border-t border-slate-300 pt-1">
                  <span>Grand Total:</span>
                  <span className="text-slate-950 font-mono text-[13px] font-bold">{invSymbol}{fmtAmount(effectiveGrandTotal)}</span>
                </div>
                {isUsd && (
                  <div className="text-[10px] text-slate-500 text-right pt-1 border-t border-dashed border-slate-200">
                    <span>Exchange Rate: 1 USD = {invRate} MVR</span><br />
                    <span className="font-semibold text-slate-700">
                      ≈ MVR {fmtAmount(effectiveGrandTotal * invRate)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {(sealStatus.isPaid || sealStatus.isDelivered) && (
            <div
              className="flex items-center justify-end gap-5 pt-2 print:pt-1.5 invoice-seals-row"
              data-testid="invoice-seals"
            >
              {sealStatus.isPaid && (
                <PaymentStamp
                  paid
                  companyId={postedCompanyId}
                  companyName={companyName}
                  variant="print"
                  size={76}
                  title="Paid"
                  className="invoice-seal-paid"
                />
              )}
              {sealStatus.isDelivered && (
                <DeliveredStamp
                  delivered
                  companyName={companyName}
                  size={58}
                  title="Delivered"
                  className="invoice-seal-delivered"
                />
              )}
            </div>
          )}
        </div>
        {attachedPhotos.length > 0 && (
          <div
            className="no-print px-4 py-3 border-t border-border bg-secondary/35 space-y-2"
            data-testid="invoice-attached-photos"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Camera size={14} className="text-primary" />
                Attached Delivery / Receipt Photos ({attachedPhotos.length})
              </span>
              <span className="text-[11px] text-muted-foreground">
                Click any photo to view full screen
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {attachedPhotos.map((photo, idx) => (
                <button
                  key={`${photo.url}_${idx}`}
                  type="button"
                  onClick={() => setPhotoViewerIndex(idx)}
                  className="group flex items-center gap-2 p-1.5 pr-2.5 rounded-lg border border-border bg-card hover:border-primary/50 hover:bg-secondary/60 transition-colors cursor-pointer max-w-[230px]"
                  title={`View ${photo.productName} photo`}
                >
                  <img
                    src={photo.url}
                    alt={`${photo.productName} photo`}
                    className="h-11 w-11 rounded object-cover border border-border bg-secondary shrink-0"
                  />
                  <div className="min-w-0 text-left">
                    <div className="text-[11px] font-bold text-foreground truncate">
                      {photo.productName}
                    </div>
                    <div className="text-[10px] text-muted-foreground flex items-center gap-1">
                      <Eye size={10} className="text-primary shrink-0" />
                      <span className="truncate">
                        {photo.sourceLabel}{photo.godown ? ` · ${photo.godown}` : ""}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
        </div>
      </div>
      {photoViewerIndex !== null && attachedPhotos.length > 0 && (
        <DeliveryPhotoViewerModal
          photos={attachedPhotos}
          initialIndex={photoViewerIndex}
          title={`${documentHeading} #${invoice.invoiceNo || invoice.id.slice(0, 8)}`}
          onClose={() => setPhotoViewerIndex(null)}
        />
      )}
      {viberOpen && (
        <div className="no-print">
          <ViberShareInvoiceModal
            invoice={invoice}
            products={products}
            customers={customers}
            activeCompanyId={activeCompanyId}
            onClose={() => setViberOpen(false)}
          />
        </div>
      )}
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}

export default InvoiceModal;
