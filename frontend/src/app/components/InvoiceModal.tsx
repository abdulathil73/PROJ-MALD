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
import {
  amountToWords,
  buildInvoicePdf,
  getExecutivePdfTheme,
  invoicePdfFileName,
} from "../utils/invoicePdf";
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
  const rawReference = formatDocumentReference(invoice.note);
  const resolvedReference = rawReference.replace(/^ref(?:erence)?\s*[:#-]\s*/i, "").trim();

  const theme = getExecutivePdfTheme(postedCompanyId, postedCompany?.primaryColor);
  const toRgb = (rgb: [number, number, number]) => `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
  const cObsidian = toRgb(theme.obsidian);
  const cObsidianSoft = toRgb(theme.obsidianSoft);
  const cAccent = toRgb(theme.accent);
  const cAccentTint = toRgb(theme.accentTint);
  const cAccentBorder = toRgb(theme.accentBorder);
  const cSurfaceSoft = toRgb(theme.surfaceSoft);
  const cRule = toRgb(theme.rule);
  const cInk = toRgb(theme.ink);
  const cInkSecondary = toRgb(theme.inkSecondary);
  const cInkMuted = toRgb(theme.inkMuted);

  const lineItemsCount = invoice.items && invoice.items.length > 0 ? invoice.items.length : 1;
  const wordsText = amountToWords(effectiveGrandTotal, isUsd ? "USD" : "MVR");
  const companyLogoUrl = getCompanyLogoUrl(postedCompanyId);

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

  const modalContent = (
    <div className="invoice-print-modal fixed inset-0 z-[110] bg-black/55 flex items-start justify-center p-3 overflow-y-auto">
      <style
        dangerouslySetInnerHTML={{
          __html: `
        .print-area,
        .print-area * {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
          color-adjust: exact !important;
          box-sizing: border-box;
        }
        @media print {
          @page {
            size: ${isA4Paper ? "A4 portrait" : "A5 portrait"};
            margin: ${isA4Paper ? "8mm" : "5mm"};
          }
          html, body {
            width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            overflow: visible !important;
            display: block !important;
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
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            overflow: visible !important;
            background: #ffffff !important;
          }
          .print-area {
            position: static !important;
            left: auto !important;
            top: 0 !important;
            display: block !important;
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            background: #ffffff !important;
            box-shadow: none !important;
            border: none !important;
            border-radius: 0 !important;
            overflow: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            color-adjust: exact !important;
          }
          .print-area thead {
            display: table-header-group;
          }
          .print-area tr,
          .print-area .invoice-keep-together {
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

      <div
        className={`invoice-print-shell bg-card border border-border rounded-lg shadow-xl w-full ${
          isA4Paper ? "max-w-[794px]" : "max-w-[560px]"
        } overflow-hidden my-2 font-sans`}
      >
        <div className="px-4 py-3 border-b border-border bg-secondary/50 text-foreground flex flex-wrap justify-between items-center gap-2 no-print">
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
              onClick={() => {
                document.title = companyName;
                window.print();
              }}
              className="px-2.5 py-1.5 bg-card border border-border hover:bg-secondary text-foreground rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              title={`Print in ${isA4Paper ? "A4" : "A5"} portrait format starting from the top of the page`}
            >
              <Printer size={13} /> Print ({isA4Paper ? "A4" : "A5"})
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

        {/* WYSIWYG Executive Document Sheet — 100% Identical Across Preview, Browser Print & Downloaded PDF */}
        <div
          className="print-area bg-white font-sans"
          style={{
            color: cInk,
            fontSize: isA4Paper ? "11px" : "9.5px",
            lineHeight: 1.35,
          }}
        >
          {/* 1. EXECUTIVE OBSIDIAN & BRAND-GOLD MASTHEAD */}
          <div
            className="relative overflow-hidden"
            style={{
              backgroundColor: cObsidian,
              borderTop: `${isA4Paper ? "4px" : "3px"} solid ${cAccent}`,
              borderBottom: `${isA4Paper ? "4px" : "3px"} solid ${cAccent}`,
            }}
          >
            <div className="flex flex-row items-stretch">
              {/* Left Masthead: Logo Crest + Company Typography */}
              <div
                className="flex-1 min-w-0 flex flex-row items-center gap-3"
                style={{
                  padding: isA4Paper ? "14px 16px" : "10px 12px",
                }}
              >
                {companyLogoUrl && (
                  <div
                    className="shrink-0 bg-white flex items-center justify-center overflow-hidden"
                    style={{
                      width: isA4Paper ? "66px" : "54px",
                      height: isA4Paper ? "62px" : "50px",
                      padding: "4px",
                      borderRadius: "6px",
                      border: `1.5px solid ${cAccent}`,
                    }}
                  >
                    <img
                      src={companyLogoUrl}
                      alt={`${companyName} logo`}
                      className="company-print-logo max-w-full max-h-full object-contain"
                    />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h1
                    className="font-bold uppercase tracking-wide text-white leading-tight"
                    style={{ fontSize: isA4Paper ? "17px" : "13.5px" }}
                  >
                    {companyName}
                  </h1>
                  <div
                    style={{
                      width: isA4Paper ? "72px" : "54px",
                      height: "2px",
                      backgroundColor: cAccent,
                      marginTop: "4px",
                      marginBottom: "5px",
                    }}
                  />
                  {postedCompany?.address && (
                    <p
                      className="leading-snug"
                      style={{
                        color: "#d6dee8",
                        fontSize: isA4Paper ? "10px" : "8.5px",
                      }}
                    >
                      {postedCompany.address}
                    </p>
                  )}
                  {(postedCompany?.phone || postedCompany?.gstNo) && (
                    <p
                      className="tabular-nums leading-snug mt-0.5"
                      style={{
                        color: "#d6dee8",
                        fontSize: isA4Paper ? "9.5px" : "8px",
                      }}
                    >
                      {[
                        postedCompany.phone ? `Tel: ${postedCompany.phone}` : "",
                        postedCompany.gstNo ? `TIN: ${postedCompany.gstNo}` : "",
                      ]
                        .filter(Boolean)
                        .join("   |   ")}
                    </p>
                  )}
                  {postedCompany?.email && (
                    <p
                      className="leading-snug mt-0.5"
                      style={{
                        color: "#bac6d6",
                        fontSize: isA4Paper ? "9.5px" : "8px",
                      }}
                    >
                      {postedCompany.email}
                    </p>
                  )}
                </div>
              </div>

              {/* Right Architectural Depth Panel: Document Title Pill + Bill # & Date */}
              <div
                className="shrink-0 flex flex-col items-end justify-center text-right tabular-nums"
                style={{
                  width: isA4Paper ? "225px" : "178px",
                  backgroundColor: cObsidianSoft,
                  padding: isA4Paper ? "14px 16px" : "10px 12px",
                }}
              >
                <div className="flex items-center justify-end gap-1.5 mb-2">
                  <span
                    className="inline-block font-bold uppercase tracking-wider text-white"
                    style={{
                      backgroundColor: cAccent,
                      borderRadius: "4px",
                      padding: isA4Paper ? "4px 11px" : "3px 8px",
                      fontSize: isA4Paper ? "10.5px" : "9px",
                    }}
                  >
                    {documentHeading}
                  </span>
                  {isUsd && (
                    <span
                      className="inline-block font-bold uppercase text-white"
                      style={{
                        border: `1px solid ${cAccentBorder}`,
                        borderRadius: "4px",
                        padding: "2px 5px",
                        fontSize: isA4Paper ? "9px" : "8px",
                      }}
                    >
                      USD ($)
                    </span>
                  )}
                </div>
                <div
                  className="font-bold text-white leading-snug"
                  style={{ fontSize: isA4Paper ? "11.5px" : "9.5px" }}
                >
                  Bill #: {invoice.invoiceNo || invoice.id.slice(0, 8)}
                </div>
                <div
                  className="leading-snug mt-0.5"
                  style={{
                    color: "#d6dee8",
                    fontSize: isA4Paper ? "10px" : "8.5px",
                  }}
                >
                  Date: {formatDDMMYYYY(invoice.date)}
                </div>
                {!isSale && resolvedSupplierInvoiceNo && (
                  <div
                    className="font-bold leading-snug mt-0.5"
                    style={{
                      color: cAccentBorder,
                      fontSize: isA4Paper ? "9.5px" : "8px",
                    }}
                  >
                    Supplier Inv #: {resolvedSupplierInvoiceNo}
                  </div>
                )}
                {expectedEtaStr && (
                  <div
                    className="font-bold leading-snug mt-0.5"
                    style={{
                      color: cAccentBorder,
                      fontSize: isA4Paper ? "9.5px" : "8px",
                    }}
                  >
                    ETA: {expectedEtaStr}
                  </div>
                )}
                {isUsd && (
                  <div
                    className="font-bold leading-snug mt-0.5"
                    style={{
                      color: cAccentBorder,
                      fontSize: isA4Paper ? "9px" : "7.5px",
                    }}
                  >
                    1 USD = {invRate} MVR
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Inner Sheet Content (Exact Same Padding in Preview & Print) */}
          <div
            className="space-y-3"
            style={{
              padding: isA4Paper ? "14px 16px 12px" : "10px 12px 10px",
            }}
          >
            {/* 2. TWIN-PANEL EXECUTIVE CUSTOMER / SUPPLIER & DOCUMENT SUMMARY CARD */}
            <div
              className="invoice-keep-together flex flex-row overflow-hidden"
              style={{
                border: `1px solid ${cRule}`,
                borderLeft: `3.5px solid ${cAccent}`,
                borderRadius: "6px",
                backgroundColor: "#ffffff",
              }}
            >
              {/* Left Panel: Customer / Supplier Details */}
              <div
                className="min-w-0"
                style={{
                  width: "57%",
                  padding: isA4Paper ? "10px 13px" : "7px 10px",
                }}
              >
                <div
                  className="font-bold uppercase tracking-wider"
                  style={{
                    color: cAccent,
                    fontSize: isA4Paper ? "9.5px" : "8px",
                  }}
                >
                  {isSale ? "Customer Details:" : "Supplier Details:"}
                </div>
                <h2
                  className="font-bold uppercase leading-snug mt-0.5 break-words"
                  style={{
                    color: cInk,
                    fontSize: isA4Paper ? "13px" : "10.5px",
                  }}
                >
                  {invoice.partner || "N/A"}
                </h2>
                {resolvedPartnerAddress && (
                  <p
                    className="mt-0.5 leading-snug break-words"
                    style={{
                      color: cInkSecondary,
                      fontSize: isA4Paper ? "10px" : "8.5px",
                    }}
                  >
                    Address: <span style={{ color: cInk, fontWeight: 500 }}>{resolvedPartnerAddress}</span>
                  </p>
                )}
                {(resolvedPartnerPhone || resolvedPartnerGst) && (
                  <p
                    className="mt-0.5 tabular-nums leading-snug break-words"
                    style={{
                      color: cInkSecondary,
                      fontSize: isA4Paper ? "10px" : "8.5px",
                    }}
                  >
                    {[
                      resolvedPartnerPhone ? `Phone: ${resolvedPartnerPhone}` : "",
                      resolvedPartnerGst ? `GSTIN: ${resolvedPartnerGst}` : "",
                    ]
                      .filter(Boolean)
                      .join("   |   ")}
                  </p>
                )}
              </div>

              {/* Right Panel: Document Summary */}
              <div
                className="min-w-0 tabular-nums"
                style={{
                  width: "43%",
                  borderLeft: `1px solid ${cRule}`,
                  padding: isA4Paper ? "10px 13px" : "7px 10px",
                }}
              >
                <div
                  className="font-bold uppercase tracking-wider mb-1"
                  style={{
                    color: cAccent,
                    fontSize: isA4Paper ? "9.5px" : "8px",
                  }}
                >
                  Document Summary
                </div>
                <div
                  className="space-y-0.5"
                  style={{ fontSize: isA4Paper ? "10px" : "8.5px" }}
                >
                  {sealStatus.showPaymentOption && (
                    <div className="flex items-baseline justify-between gap-2">
                      <span style={{ color: cInkMuted }}>Payment:</span>
                      <span className="font-bold uppercase text-right" style={{ color: cAccent }}>
                        {sealStatus.paymentOptionLabel}
                      </span>
                    </div>
                  )}
                  {uniqueGodownLabels.length > 0 && (
                    <div className="flex items-baseline justify-between gap-2">
                      <span style={{ color: cInkMuted }}>
                        {uniqueGodownLabels.length > 1 ? "Godowns:" : "Godown:"}
                      </span>
                      <span className="font-bold text-right" style={{ color: cInk }}>
                        {uniqueGodownLabels.join(", ")}
                      </span>
                    </div>
                  )}
                  {resolvedReference && (
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="shrink-0" style={{ color: cInkMuted }}>Reference:</span>
                      <span className="font-bold text-right break-words" style={{ color: cInk }}>
                        {resolvedReference}
                      </span>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between gap-2">
                    <span style={{ color: cInkMuted }}>Items:</span>
                    <span className="font-bold text-right" style={{ color: cInk }}>
                      {lineItemsCount} {lineItemsCount === 1 ? "Line" : "Lines"} ({isUsd ? "USD" : "MVR"})
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* 3. EXECUTIVE FRAMED LINE ITEMS TABLE */}
            <div
              className="overflow-hidden"
              style={{ border: `1px solid ${cRule}`, borderRadius: "4px" }}
            >
              <table
                className="w-full border-collapse text-left tabular-nums"
                style={{ fontSize: isA4Paper ? "10.5px" : "8.75px" }}
              >
                <thead>
                  <tr
                    className="uppercase text-white"
                    style={{
                      backgroundColor: cObsidian,
                      borderBottom: `2px solid ${cAccent}`,
                      fontSize: isA4Paper ? "9px" : "7.5px",
                      letterSpacing: "0.02em",
                    }}
                  >
                    <th className="font-bold text-center whitespace-nowrap" style={{ padding: isA4Paper ? "6px 5px" : "5px 4px", width: "34px" }}>Sr.No</th>
                    <th className="font-bold" style={{ padding: isA4Paper ? "6px 7px" : "5px 5px" }}>Product</th>
                    <th className="font-bold text-center whitespace-nowrap" style={{ padding: isA4Paper ? "6px 5px" : "5px 4px" }}>Godown</th>
                    <th className="font-bold text-center whitespace-nowrap" style={{ padding: isA4Paper ? "6px 5px" : "5px 4px" }}>Packing Type</th>
                    <th className="font-bold text-center whitespace-nowrap" style={{ padding: isA4Paper ? "6px 5px" : "5px 4px" }}>Quantity</th>
                    {!isDeliveryNoteDoc && <th className="font-bold text-right whitespace-nowrap" style={{ padding: isA4Paper ? "6px 5px" : "5px 4px" }}>Rate</th>}
                    {!isDeliveryNoteDoc && <th className="font-bold text-right whitespace-nowrap" style={{ padding: isA4Paper ? "6px 5px" : "5px 4px" }}>GST Amt</th>}
                    <th className="font-bold text-center whitespace-nowrap" style={{ padding: isA4Paper ? "6px 5px" : "5px 4px" }}>Expiry Date</th>
                    {!isDeliveryNoteDoc && <th className="font-bold text-right whitespace-nowrap" style={{ padding: isA4Paper ? "6px 7px" : "5px 5px" }}>Total Rate</th>}
                  </tr>
                </thead>
                <tbody>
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
                      const cellPad = isA4Paper ? "5.5px 5px" : "4px 4px";
                      return (
                        <tr
                          key={idx}
                          style={{
                            backgroundColor: idx % 2 === 1 ? cSurfaceSoft : "#ffffff",
                            borderBottom: `1px solid ${cRule}`,
                          }}
                        >
                          <td className="text-center font-semibold whitespace-nowrap align-top" style={{ padding: cellPad, color: cInkMuted }}>{idx + 1}</td>
                          <td className="font-bold whitespace-normal break-words leading-snug align-top" style={{ padding: isA4Paper ? "5.5px 7px" : "4px 5px", color: cInk }}>{name}</td>
                          <td className="text-center whitespace-nowrap align-top" style={{ padding: cellPad }}>
                            {itemGodown !== "—" ? (
                              <span
                                className="inline-block font-bold"
                                style={{
                                  backgroundColor: cAccentTint,
                                  border: `1px solid ${cAccentBorder}`,
                                  borderRadius: "3px",
                                  color: cInk,
                                  padding: "1px 5px",
                                  fontSize: isA4Paper ? "9px" : "7.5px",
                                }}
                              >
                                {itemGodown}
                              </span>
                            ) : (
                              <span style={{ color: cInkMuted }}>—</span>
                            )}
                          </td>
                          <td className="text-center font-medium whitespace-nowrap align-top" style={{ padding: cellPad, color: cInkSecondary }}>
                            {item.packingType || "—"}
                          </td>
                          <td className="text-center font-bold whitespace-nowrap align-top" style={{ padding: cellPad, color: cInk }}>
                            {formatStockQty(qty, 3)}
                          </td>
                          {!isDeliveryNoteDoc && <td className="text-right whitespace-nowrap align-top" style={{ padding: cellPad, color: cInkSecondary }}>{fmtAmount(rate)}</td>}
                          {!isDeliveryNoteDoc && <td className="text-right whitespace-nowrap align-top" style={{ padding: cellPad, color: cInkSecondary }}>{fmtAmount(gstAmt)}</td>}
                          <td className="text-center whitespace-nowrap align-top" style={{ padding: cellPad, color: cInkMuted }}>{expiry}</td>
                          {!isDeliveryNoteDoc && <td className="text-right font-bold whitespace-nowrap align-top" style={{ padding: isA4Paper ? "5.5px 7px" : "4px 5px", color: cInk }}>{fmtAmount(totalRate)}</td>}
                        </tr>
                      );
                    })
                  ) : (
                    (() => {
                      const totalRate = invoice.subTotal || (invoice.quantity * (invoice.pricePerUnit || 0));
                      const gstPct = invoice.gstPercent ?? products.find(p => p && p.id === invoice.productId)?.gstPercent ?? 0;
                      const gstAmt = (totalRate * gstPct) / 100;
                      const itemGodown = formatItemGodown(invoice.godown) || "—";
                      const cellPad = isA4Paper ? "5.5px 5px" : "4px 4px";
                      return (
                        <tr style={{ backgroundColor: "#ffffff" }}>
                          <td className="text-center font-semibold whitespace-nowrap align-top" style={{ padding: cellPad, color: cInkMuted }}>1</td>
                          <td className="font-bold whitespace-normal break-words leading-snug align-top" style={{ padding: isA4Paper ? "5.5px 7px" : "4px 5px", color: cInk }}>
                            {products.find(p => p && p.id === invoice.productId)?.name || invoice.productName || "Product Line Item"}
                          </td>
                          <td className="text-center whitespace-nowrap align-top" style={{ padding: cellPad }}>
                            {itemGodown !== "—" ? (
                              <span
                                className="inline-block font-bold"
                                style={{
                                  backgroundColor: cAccentTint,
                                  border: `1px solid ${cAccentBorder}`,
                                  borderRadius: "3px",
                                  color: cInk,
                                  padding: "1px 5px",
                                  fontSize: isA4Paper ? "9px" : "7.5px",
                                }}
                              >
                                {itemGodown}
                              </span>
                            ) : (
                              <span style={{ color: cInkMuted }}>—</span>
                            )}
                          </td>
                          <td className="text-center font-medium whitespace-nowrap align-top" style={{ padding: cellPad, color: cInkSecondary }}>
                            {invoice.packingType || "—"}
                          </td>
                          <td className="text-center font-bold whitespace-nowrap align-top" style={{ padding: cellPad, color: cInk }}>
                            {formatStockQty(invoice.quantity, 3)}
                          </td>
                          {!isDeliveryNoteDoc && <td className="text-right whitespace-nowrap align-top" style={{ padding: cellPad, color: cInkSecondary }}>{fmtAmount(invoice.pricePerUnit || 0)}</td>}
                          {!isDeliveryNoteDoc && <td className="text-right whitespace-nowrap align-top" style={{ padding: cellPad, color: cInkSecondary }}>{fmtAmount(gstAmt)}</td>}
                          <td className="text-center whitespace-nowrap align-top" style={{ padding: cellPad, color: cInkMuted }}>{formatDDMMYYYY(invoice.expiryDate) || "N/A"}</td>
                          {!isDeliveryNoteDoc && (
                            <td className="text-right font-bold whitespace-nowrap align-top" style={{ padding: isA4Paper ? "5.5px 7px" : "4px 5px", color: cInk }}>
                              {fmtAmount(totalRate)}
                            </td>
                          )}
                        </tr>
                      );
                    })()
                  )}
                </tbody>
              </table>
            </div>

            {/* 4. EXECUTIVE BOTTOM SECTION: BANK & PAYMENT (LEFT) + FRAMED TOTALS & GRAND TOTAL HERO (RIGHT) */}
            <div className="invoice-keep-together flex flex-row justify-between items-start gap-3">
              {/* Left Column: Champagne Bank Card + Payment Box */}
              <div className="flex-1 min-w-0 space-y-2">
                {isSale && !isDeliveryNoteDoc && postedCompany?.bankDetails && (
                  <div
                    className="overflow-hidden tabular-nums"
                    style={{
                      backgroundColor: cAccentTint,
                      border: `1px solid ${cAccentBorder}`,
                      borderLeft: `3.5px solid ${cAccent}`,
                      borderRadius: "6px",
                      padding: isA4Paper ? "8px 11px" : "6px 9px",
                    }}
                  >
                    <div
                      className="font-bold uppercase tracking-wider"
                      style={{
                        color: cAccent,
                        fontSize: isA4Paper ? "9px" : "7.5px",
                      }}
                    >
                      Bank Details
                    </div>
                    <div
                      className="font-bold mt-0.5 break-words"
                      style={{
                        color: cInk,
                        fontSize: isA4Paper ? "11px" : "9.5px",
                      }}
                    >
                      {postedCompany.bankDetails}
                    </div>
                  </div>
                )}

                {sealStatus.showPaymentOption && (
                  <div
                    className="tabular-nums"
                    style={{
                      backgroundColor: cSurfaceSoft,
                      border: `1px solid ${cRule}`,
                      borderRadius: "5px",
                      padding: isA4Paper ? "7px 11px" : "5.5px 9px",
                    }}
                  >
                    {isMultiPayment ? (
                      <>
                        <div
                          className="font-bold uppercase tracking-wider mb-1"
                          style={{
                            color: cInkMuted,
                            fontSize: isA4Paper ? "9px" : "7.5px",
                          }}
                        >
                          Payment Breakdown
                        </div>
                        <div className="space-y-0.5" style={{ fontSize: isA4Paper ? "10px" : "8.5px" }}>
                          {normalizedPayments.map((p, idx) => (
                            <div key={`${p.method}-${idx}`} className="flex justify-between gap-4">
                              <span className="font-bold uppercase" style={{ color: cInkSecondary }}>
                                {formatPaymentMethodUpper(p.method)}
                              </span>
                              <span className="font-mono font-bold" style={{ color: cInk }}>
                                {invSymbol}{fmtAmount(p.amount)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div
                        className="font-bold uppercase"
                        style={{
                          color: cInk,
                          fontSize: isA4Paper ? "10px" : "8.5px",
                        }}
                      >
                        PAYMENT: {sealStatus.paymentOptionLabel}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Right Column: Framed Totals Summary Card with Obsidian & Gold Grand Total Hero */}
              {!isDeliveryNoteDoc && (
                <div
                  className="shrink-0 overflow-hidden tabular-nums"
                  style={{
                    width: isA4Paper ? "265px" : "215px",
                    border: `1px solid ${cRule}`,
                    borderRadius: "6px",
                    backgroundColor: "#ffffff",
                  }}
                >
                  <div
                    className="space-y-1.5"
                    style={{
                      padding: isA4Paper ? "8px 12px" : "6px 10px",
                      fontSize: isA4Paper ? "10.5px" : "9px",
                    }}
                  >
                    <div className="flex justify-between items-baseline gap-2">
                      <span style={{ color: cInkMuted }}>Total Rate:</span>
                      <span className="font-bold" style={{ color: cInk }}>
                        {invSymbol}{fmtAmount(effectiveSubTotal)}
                      </span>
                    </div>
                    <div className="flex justify-between items-baseline gap-2">
                      <span style={{ color: cInkMuted }}>Total GST:</span>
                      <span className="font-bold" style={{ color: cInk }}>
                        {invSymbol}{fmtAmount(effectiveGst)}
                      </span>
                    </div>
                  </div>
                  <div
                    className="flex justify-between items-center gap-2 font-bold"
                    style={{
                      backgroundColor: cObsidian,
                      borderTop: `2.5px solid ${cAccent}`,
                      padding: isA4Paper ? "8px 12px" : "6.5px 10px",
                    }}
                  >
                    <span
                      className="uppercase tracking-wide"
                      style={{
                        color: cAccentBorder,
                        fontSize: isA4Paper ? "10.5px" : "9px",
                      }}
                    >
                      Grand Total:
                    </span>
                    <span
                      className="font-mono font-bold text-white whitespace-nowrap"
                      style={{ fontSize: isA4Paper ? "13.5px" : "11.5px" }}
                    >
                      {invSymbol}{fmtAmount(effectiveGrandTotal)}
                    </span>
                  </div>
                  {isUsd && (
                    <div
                      className="text-right"
                      style={{
                        backgroundColor: cSurfaceSoft,
                        borderTop: `1px solid ${cRule}`,
                        padding: "4px 10px",
                        fontSize: isA4Paper ? "9.5px" : "8px",
                        color: cInkSecondary,
                      }}
                    >
                      <span>1 USD = {invRate} MVR</span>
                      {" · "}
                      <span className="font-bold" style={{ color: cInk }}>
                        ≈ MVR {fmtAmount(effectiveGrandTotal * invRate)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 5. AMOUNT IN WORDS RIBBON */}
            {!isDeliveryNoteDoc && (
              <div
                className="invoice-keep-together italic"
                style={{
                  backgroundColor: cSurfaceSoft,
                  border: `1px solid ${cRule}`,
                  borderRadius: "4px",
                  color: cInkSecondary,
                  padding: isA4Paper ? "5px 10px" : "4px 8px",
                  fontSize: isA4Paper ? "9.5px" : "8px",
                }}
              >
                Amount in Words: {wordsText}
              </div>
            )}

            {/* 6. OFFICIAL PAID & DELIVERED SEALS */}
            {(sealStatus.isPaid || sealStatus.isDelivered) && (
              <div
                className="invoice-keep-together flex items-center justify-end gap-5 pt-1 invoice-seals-row"
                data-testid="invoice-seals"
              >
                {sealStatus.isPaid && (
                  <PaymentStamp
                    paid
                    companyId={postedCompanyId}
                    size={isA4Paper ? 72 : 60}
                    title="Paid"
                    className="invoice-seal-paid"
                  />
                )}
                {sealStatus.isDelivered && (
                  <DeliveredStamp
                    delivered
                    companyName={companyName}
                    size={isA4Paper ? 60 : 52}
                    title="Delivered"
                    className="invoice-seal-delivered"
                  />
                )}
              </div>
            )}

            {/* 7. AUTHORIZED SIGNATORY & CUSTOMER SIGNATURE LINES */}
            <div
              className="invoice-keep-together flex flex-row justify-between items-end gap-6"
              style={{ paddingTop: isA4Paper ? "24px" : "16px" }}
            >
              <div className="text-center" style={{ width: isA4Paper ? "185px" : "150px" }}>
                <div style={{ borderTop: `1px solid ${cRule}`, paddingTop: "4px" }}>
                  <span
                    className="font-bold uppercase tracking-wider"
                    style={{
                      color: cInkMuted,
                      fontSize: isA4Paper ? "8.5px" : "7.5px",
                    }}
                  >
                    Authorized Signatory
                  </span>
                </div>
              </div>
              <div className="text-center" style={{ width: isA4Paper ? "185px" : "150px" }}>
                <div style={{ borderTop: `1px solid ${cRule}`, paddingTop: "4px" }}>
                  <span
                    className="font-bold uppercase tracking-wider"
                    style={{
                      color: cInkMuted,
                      fontSize: isA4Paper ? "8.5px" : "7.5px",
                    }}
                  >
                    Customer Signature
                  </span>
                </div>
              </div>
            </div>

            {/* 8. CORPORATE GOLD-RULED FOOTER */}
            <div
              className="invoice-keep-together flex flex-row items-center justify-between gap-2"
              style={{
                borderTop: `1.5px solid ${cAccent}`,
                paddingTop: "5px",
                fontSize: isA4Paper ? "9px" : "7.5px",
                color: cInkMuted,
              }}
            >
              <span className="truncate">
                {[companyName, postedCompany?.phone].filter(Boolean).join(" · ")}
              </span>
              <span className="italic shrink-0">Thank you for your business!</span>
            </div>
          </div>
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
