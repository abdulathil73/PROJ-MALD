import { useEffect, useRef } from "react";
import {
  Bar
} from "recharts";
import {
  Sparkles, Printer, X, Download
} from "lucide-react";
import { toast } from "sonner";
import type { Product, Customer, Supplier, StockEntry } from "../types";
import {
  PRECONFIGURED_COMPANIES, getStockEntrySubTotal, getStockEntryGrandTotal, formatDDMMYYYY
} from "../utils/appUtils";

function InvoiceModal({
  isOpen,
  onClose,
  invoice,
  products,
  activeCompanyId,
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
  activeCompanyId?: string;
  onConvertQuotationToBill?: (invoice: StockEntry) => void;
  onConvertDeliveryNoteToBill?: (invoice: StockEntry) => void;
  onConvertGrnToPurchaseBill?: (invoice: StockEntry) => void;
  onConvertPoToPurchaseBill?: (invoice: StockEntry) => void;
  onConvertPoToGrn?: (invoice: StockEntry) => void;
  onConvertLogisticsToPurchaseBill?: (invoice: StockEntry) => void;
}) {
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        nextButtonRef.current?.focus();
      }, 100);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !invoice) return null;

  const isSale = invoice.type === "out";
  const isQuotationDoc = invoice.subType === "quotation" || (invoice.invoiceNo && invoice.invoiceNo.startsWith("QTN"));
  const isDeliveryNoteDoc = invoice.subType === "delivery_note" || (invoice.invoiceNo && invoice.invoiceNo.startsWith("DN"));
  const isGrnDoc = invoice.subType === "grn" || (invoice.invoiceNo && invoice.invoiceNo.startsWith("GRN"));
  const isPoDoc = invoice.subType === "purchase_order" || (invoice.invoiceNo && invoice.invoiceNo.startsWith("PO"));
  const isLogisticsDoc = invoice.subType === "logistics" || (invoice.invoiceNo && invoice.invoiceNo.toUpperCase().startsWith("LOG"));
  const expectedEtaStr = formatDDMMYYYY(invoice.expectedDeliveryDate || invoice.items?.find(i => i.expectedDeliveryDate)?.expectedDeliveryDate);

  // Posted Company Name Resolution
  const postedCompanyId = (invoice as any)?.companyId || (invoice as any)?.branchId || (activeCompanyId && activeCompanyId !== "all" ? activeCompanyId : "fb_evening");
  const postedCompany = PRECONFIGURED_COMPANIES.find(c => c && c.id === postedCompanyId) || PRECONFIGURED_COMPANIES[0];
  const companyName = postedCompany ? postedCompany.name : "F&B Evening Store Pvt Ltd";

  const effectiveSubTotal = getStockEntrySubTotal(invoice);
  const effectiveGrandTotal = getStockEntryGrandTotal(invoice);
  const effectiveGst = Math.max(0, effectiveGrandTotal - effectiveSubTotal);

  const isUsd = invoice.currency === "USD";
  const invCurrency = isUsd ? "USD" : "MVR";
  const invSymbol = isUsd ? "$" : "Rf ";
  const invRate = invoice.currencyRate || 15.42;

  // PDF Generator & Direct File Downloader
  const handleDownloadPdf = async () => {
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });

      // Executive Header Banner
      const compRgb = postedCompany?.rgb || [16, 185, 129];
      doc.setFillColor(compRgb[0], compRgb[1], compRgb[2]);
      doc.rect(0, 0, 210, 32, "F");

      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text(companyName.toUpperCase(), 105, 9, { align: "center" });

      doc.setFontSize(8);
      doc.setFont("helvetica", "normal");
      if (postedCompany?.address) {
        doc.text(postedCompany.address, 105, 14, { align: "center" });
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text((isSale ? "CUSTOMER: " + (invoice.partner || "N/A") : "SUPPLIER: " + (invoice.partner || "N/A")).toUpperCase(), 14, 22);

      const docTypeTitle = isDeliveryNoteDoc ? "DELIVERY NOTE" : isLogisticsDoc ? "LOGISTICS SHIPMENT" : isSale ? "TAX INVOICE" : "PURCHASE INVOICE";
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.text(docTypeTitle, 196, 17, { align: "right" });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.text(`Bill #: ${invoice.invoiceNo || invoice.id.slice(0, 8)}`, 196, 22, { align: "right" });
      doc.text(`Date: ${formatDDMMYYYY(invoice.date)}`, 196, (isUsd || expectedEtaStr) ? 26 : 27, { align: "right" });
      if (expectedEtaStr) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        doc.text(`Expected Delivery: ${expectedEtaStr}`, 196, 30, { align: "right" });
        doc.setFont("helvetica", "normal");
      } else if (isUsd) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        doc.text(`USD ($) | 1 USD = ${invRate} MVR`, 196, 30, { align: "right" });
        doc.setFont("helvetica", "normal");
      }

      // Party Info Card with Accent Bar
      let y = 38;
      doc.setFillColor(248, 250, 252);
      doc.rect(14, y, 182, 16, "F");
      doc.setDrawColor(226, 232, 240);
      doc.rect(14, y, 182, 16, "S");

      // Left Accent Strip
      doc.setFillColor(isSale ? 16 : 37, isSale ? 185 : 99, isSale ? 129 : 235);
      doc.rect(14, y, 2.5, 16, "F");

      doc.setTextColor(100, 116, 139);
      doc.setFontSize(8);
      doc.setFont("helvetica", "bold");
      doc.text((isSale ? "CUSTOMER NAME:" : "SUPPLIER NAME:").toUpperCase(), 20, y + 5);

      doc.setTextColor(15, 23, 42);
      doc.setFontSize(11);
      doc.text(invoice.partner || "N/A", 20, y + 11);

      if (invoice.partnerGST) {
        doc.setTextColor(100, 116, 139);
        doc.setFontSize(8);
        doc.text(`GSTIN: ${invoice.partnerGST}`, 190, y + 10, { align: "right" });
      }

      // Products Table Header
      y += 22;
      doc.setFillColor(15, 23, 42);
      doc.rect(14, y, 182, 8, "F");

      doc.setTextColor(255, 255, 255);
      doc.setFontSize(7.5);
      doc.setFont("helvetica", "bold");
      doc.text("PRODUCT DESCRIPTION", 18, y + 5.5);
      doc.text("QTY", 88, y + 5.5, { align: "center" });
      doc.text("RATE", 112, y + 5.5, { align: "right" });
      doc.text("GST AMT", 138, y + 5.5, { align: "right" });
      doc.text("EXPIRY", 162, y + 5.5, { align: "center" });
      doc.text("TOTAL RATE", 192, y + 5.5, { align: "right" });

      // Table Rows
      y += 8;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);

      const itemsList = (invoice.items && invoice.items.length > 0) ? invoice.items : [{
        productId: invoice.productId,
        quantity: invoice.quantity || 1,
        pricePerUnit: invoice.pricePerUnit || 0,
        gstPercent: invoice.gstPercent || 0,
        subTotal: invoice.subTotal || ((invoice.quantity || 1) * (invoice.pricePerUnit || 0)),
        expiryDate: invoice.expiryDate
      }];

      itemsList.forEach((item: any, idx: number) => {
        const prod = products.find(p => p && p.id === item.productId);
        const pName = prod?.name || "Product Line Item";
        const unit = prod?.unit || "";
        const qtyStr = `${item.quantity} ${unit}`.trim();
        const rateStr = (item.pricePerUnit || 0).toFixed(2);
        const itemSub = item.subTotal || (item.quantity * (item.pricePerUnit || 0));
        const itemGstPct = item.gstPercent ?? prod?.gstPercent ?? invoice.gstPercent ?? 0;
        const itemGstAmt = (itemSub * itemGstPct) / 100;
        const gstStr = itemGstAmt.toFixed(2);
        const expStr = formatDDMMYYYY(item.expiryDate || invoice.expiryDate) || "N/A";
        const totStr = itemSub.toFixed(2);

        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(14, y, 182, 7, "F");
        }

        doc.text(pName.length > 30 ? pName.substring(0, 30) + "..." : pName, 18, y + 5);
        doc.text(qtyStr, 88, y + 5, { align: "center" });
        doc.text(rateStr, 112, y + 5, { align: "right" });
        doc.text(gstStr, 138, y + 5, { align: "right" });
        doc.text(expStr, 162, y + 5, { align: "center" });
        doc.setFont("helvetica", "bold");
        doc.text(totStr, 192, y + 5, { align: "right" });
        doc.setFont("helvetica", "normal");

        y += 7;
      });

      // Divider Line
      doc.setDrawColor(203, 213, 225);
      doc.line(14, y + 2, 196, y + 2);

      // Summary Totals
      y += 8;
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`Total Rate (${invCurrency}):`, 130, y);
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.text(`${invSymbol}${effectiveSubTotal.toFixed(2)}`, 192, y, { align: "right" });

      y += 5.5;
      doc.setFont("helvetica", "normal");
      doc.setTextColor(71, 85, 105);
      doc.text("Total GST Tax:", 130, y);
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.text(`${invSymbol}${effectiveGst.toFixed(2)}`, 192, y, { align: "right" });

      y += 7.5;
      doc.setFillColor(15, 23, 42);
      doc.rect(125, y - 4, 71, 9, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(9.5);
      doc.setFont("helvetica", "bold");
      doc.text(`GRAND TOTAL (${invCurrency}):`, 128, y + 2);
      doc.text(`${invSymbol}${effectiveGrandTotal.toFixed(2)}`, 192, y + 2, { align: "right" });

      if (isUsd) {
        y += 8;
        doc.setFontSize(7.5);
        doc.setFont("helvetica", "italic");
        doc.setTextColor(100, 116, 139);
        doc.text(`(Exchange Rate: 1 USD = ${invRate} MVR  ≈ Rf ${(effectiveGrandTotal * invRate).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`, 192, y + 1, { align: "right" });
      }

      const saveName = `${(invoice.invoiceNo || "Invoice").replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;
      doc.save(saveName);
      toast.success(`Downloaded PDF invoice "${saveName}"!`);
    } catch (err: any) {
      toast.error(`PDF Generation failed: ${err.message}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-center justify-center p-3 overflow-y-auto">
      <style>{`
        @media print {
          @page {
            margin: 0;
            size: auto;
          }
          body * {
            visibility: hidden !important;
          }
          .print-area, .print-area * {
            visibility: visible !important;
          }
          .print-area {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            background: white !important;
            color: black !important;
            box-shadow: none !important;
            border: none !important;
            padding: 10mm 8mm !important;
            box-sizing: border-box !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>
      
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden my-2 animate-in fade-in zoom-in-95 duration-150">
        {/* Top Action Control Bar */}
        <div className="px-4 py-2.5 border-b border-border bg-slate-900 text-white flex justify-between items-center no-print">
          <div className="flex items-center gap-2">
            <Printer size={15} className="text-emerald-400" />
            <h3 className="font-bold text-xs uppercase tracking-tight font-mono">PRINT INVOICE VIEW</h3>
          </div>

          <div className="flex gap-2 items-center">
            {isQuotationDoc && (
              <button
                onClick={() => {
                  onClose();
                  if (onConvertQuotationToBill) onConvertQuotationToBill(invoice);
                }}
                className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-xs font-mono font-bold flex items-center gap-1 shadow-sm transition-all"
              >
                <Sparkles size={12} /> Convert to Sales Bill
              </button>
            )}
            {isDeliveryNoteDoc && (
              <button
                onClick={() => {
                  onClose();
                  if (onConvertDeliveryNoteToBill) onConvertDeliveryNoteToBill(invoice);
                }}
                className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-mono font-bold flex items-center gap-1 shadow-sm transition-all"
              >
                <Sparkles size={12} /> Convert to Sales Bill
              </button>
            )}
            {isGrnDoc && (
              <button
                onClick={() => {
                  onClose();
                  if (onConvertGrnToPurchaseBill) onConvertGrnToPurchaseBill(invoice);
                }}
                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-mono font-bold flex items-center gap-1 shadow-sm transition-all"
              >
                <Sparkles size={12} /> Convert to Purchase Bill
              </button>
            )}
            {isLogisticsDoc && onConvertLogisticsToPurchaseBill && (
              <button
                onClick={() => {
                  onClose();
                  onConvertLogisticsToPurchaseBill(invoice);
                }}
                className="px-2.5 py-1 bg-cyan-600 hover:bg-cyan-700 text-white rounded text-xs font-mono font-bold flex items-center gap-1 shadow-sm transition-all"
              >
                <Sparkles size={12} /> Convert to Purchase Bill
              </button>
            )}
            {isPoDoc && (
              <>
                <button
                  onClick={() => {
                    onClose();
                    if (onConvertPoToGrn) onConvertPoToGrn(invoice);
                  }}
                  className="px-2.5 py-1 bg-teal-600 hover:bg-teal-700 text-white rounded text-xs font-mono font-bold flex items-center gap-1 shadow-sm transition-all"
                  title="Receive Goods (GRN) against this Purchase Order"
                >
                  <Sparkles size={12} /> Convert to GRN
                </button>
                <button
                  onClick={() => {
                    onClose();
                    if (onConvertPoToPurchaseBill) onConvertPoToPurchaseBill(invoice);
                  }}
                  className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded text-xs font-mono font-bold flex items-center gap-1 shadow-sm transition-all"
                >
                  <Sparkles size={12} /> Convert to Purchase Bill
                </button>
              </>
            )}
            <button
              onClick={handleDownloadPdf}
              className="px-3 py-1 bg-red-600 hover:bg-red-700 text-white rounded text-xs font-mono font-bold flex items-center gap-1.5 shadow-sm transition-all"
            >
              <Download size={13} /> PDF
            </button>
            <button
              onClick={() => {
                document.title = companyName;
                window.print();
              }}
              className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-mono font-bold flex items-center gap-1.5 shadow-sm transition-all"
            >
              <Printer size={13} /> Print
            </button>
            <button
              ref={nextButtonRef}
              onClick={onClose}
              className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-mono font-bold flex items-center gap-1 shadow-sm transition-all"
            >
              Next Bill (Enter)
            </button>
            <button onClick={onClose} className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition-all"><X size={15} /></button>
          </div>
        </div>

        {/* High-Density Printable Canvas */}
        <div className="p-4 space-y-2.5 print-area bg-white text-slate-900 font-sans text-xs">
          {/* Main Organization Header: Posted Company Name Bold & Centered */}
          <div className="text-center pb-2 border-b-2 border-slate-900">
            <h1 className="text-lg font-black tracking-wider uppercase text-slate-950 font-serif">
              {companyName}
            </h1>
            {postedCompany?.address && (
              <p className="text-[10px] text-slate-500 font-mono mt-0.5">{postedCompany.address}</p>
            )}
          </div>

          {/* Header Row: Customer/Supplier Name on Left & Invoice Metadata on Right */}
          <div className="flex justify-between items-start border-b border-gray-200 pb-2 pt-0.5">
            <div>
              <div className="text-[10px] font-bold font-mono text-slate-500 uppercase">
                {isSale ? "CUSTOMER NAME:" : "SUPPLIER NAME:"}
              </div>
              <h2 className="text-xs font-bold font-serif text-slate-950 uppercase tracking-tight">{invoice.partner || "N/A"}</h2>
              {invoice.partnerGST && (
                <p className="text-[10px] text-slate-600 font-mono mt-0.5">GSTIN: <span className="font-bold text-slate-900">{invoice.partnerGST}</span></p>
              )}
            </div>
            <div className="text-right font-mono text-[10px]">
              <div className="flex items-center justify-end gap-1 mb-0.5">
                <span className={`inline-block px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                  isDeliveryNoteDoc ? "bg-blue-100 text-blue-900" : isLogisticsDoc ? "bg-cyan-100 text-cyan-900" : isSale ? "bg-emerald-100 text-emerald-900" : "bg-purple-100 text-purple-900"
                }`}>
                  {isDeliveryNoteDoc ? "Delivery Note" : isLogisticsDoc ? "Logistics Shipment" : isSale ? "Sales Invoice" : "Purchase Invoice"}
                </span>
                {isUsd && (
                  <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300">
                    USD ($)
                  </span>
                )}
              </div>
              <div className="text-slate-600">Bill #: <span className="font-bold text-slate-900">{invoice.invoiceNo || invoice.id.slice(0, 8)}</span></div>
              <div className="text-slate-600">Date: {formatDDMMYYYY(invoice.date)}</div>
              {expectedEtaStr && (
                <div className="text-cyan-800 font-bold">Expected Delivery: {expectedEtaStr}</div>
              )}
              {isUsd && (
                <div className="text-[9px] text-emerald-700 font-bold">1 USD = {invRate} MVR</div>
              )}
            </div>
          </div>

          {/* High-Density Products Table */}
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b-2 border-slate-300 bg-slate-100 text-[10px] font-mono uppercase text-slate-700">
                <th className="py-1 px-2 font-bold">Product</th>
                <th className="py-1 px-2 font-bold text-center">Quantity</th>
                <th className="py-1 px-2 font-bold text-right">Rate</th>
                <th className="py-1 px-2 font-bold text-right">GST Amt</th>
                <th className="py-1 px-2 font-bold text-center">Expiry Date</th>
                <th className="py-1 px-2 font-bold text-right">Total Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 font-mono text-[11px]">
              {invoice.items && invoice.items.length > 0 ? (
                invoice.items.map((item, idx) => {
                  const prod = products.find(p => p && p.id === item.productId);
                  const name = prod?.name || "Product Line Item";
                  const unit = prod?.unit || "";
                  const qty = item.quantity;
                  const rate = item.pricePerUnit;
                  const totalRate = item.subTotal || (qty * rate);
                  const gstPct = item.gstPercent ?? prod?.gstPercent ?? invoice.gstPercent ?? 0;
                  const gstAmt = (totalRate * gstPct) / 100;
                  const expiry = formatDDMMYYYY(item.expiryDate || invoice.expiryDate) || "N/A";
                  return (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="py-1 px-2 font-semibold text-slate-900">
                        {name}
                        {item.packingType && <span className="text-[9px] text-slate-500 font-normal ml-1">({item.packingType})</span>}
                      </td>
                      <td className="py-1 px-2 text-center text-slate-800">{qty} {unit}</td>
                      <td className="py-1 px-2 text-right text-slate-800">{rate.toFixed(2)}</td>
                      <td className="py-1 px-2 text-right text-slate-800">{gstAmt.toFixed(2)}</td>
                      <td className="py-1 px-2 text-center text-slate-700">{expiry}</td>
                      <td className="py-1 px-2 text-right font-bold text-slate-900">{totalRate.toFixed(2)}</td>
                    </tr>
                  );
                })
              ) : (
                (() => {
                  const totalRate = invoice.subTotal || (invoice.quantity * (invoice.pricePerUnit || 0));
                  const gstPct = invoice.gstPercent ?? products.find(p => p && p.id === invoice.productId)?.gstPercent ?? 0;
                  const gstAmt = (totalRate * gstPct) / 100;
                  return (
                    <tr>
                      <td className="py-1 px-2 font-semibold text-slate-900">
                        {products.find(p => p && p.id === invoice.productId)?.name || "Product Line Item"}
                      </td>
                      <td className="py-1 px-2 text-center text-slate-800">
                        {invoice.quantity} {products.find(p => p && p.id === invoice.productId)?.unit || ""}
                      </td>
                      <td className="py-1 px-2 text-right text-slate-800">{(invoice.pricePerUnit || 0).toFixed(2)}</td>
                      <td className="py-1 px-2 text-right text-slate-800">{gstAmt.toFixed(2)}</td>
                      <td className="py-1 px-2 text-center text-slate-700">{formatDDMMYYYY(invoice.expiryDate) || "N/A"}</td>
                      <td className="py-1 px-2 text-right font-bold text-slate-900">
                        {totalRate.toFixed(2)}
                      </td>
                    </tr>
                  );
                })()
              )}
            </tbody>
          </table>

          {/* Compact Right Totals Block */}
          <div className="flex justify-end border-t border-slate-300 pt-2">
            <div className="w-64 space-y-0.5 font-mono text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Total Rate ({invCurrency}):</span>
                <span className="font-semibold text-slate-900">{invSymbol}{effectiveSubTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Total GST:</span>
                <span className="font-semibold text-slate-900">{invSymbol}{effectiveGst.toFixed(2)}</span>
              </div>
              <div className="flex justify-between font-bold text-xs text-slate-950 border-t border-slate-300 pt-1">
                <span>Grand Total ({invCurrency}):</span>
                <span className="text-emerald-700 font-extrabold text-sm">{invSymbol}{effectiveGrandTotal.toFixed(2)}</span>
              </div>
              {isUsd && (
                <div className="text-[10px] text-slate-500 font-mono text-right pt-1 border-t border-dashed border-slate-200">
                  <span>Exchange Rate: 1 USD = {invRate} MVR</span><br />
                  <span className="font-bold text-slate-700">≈ MVR {(effectiveGrandTotal * invRate).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}


export default InvoiceModal;
