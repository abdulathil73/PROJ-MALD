import { useMemo } from "react";
import { Package, X, Filter, History } from "lucide-react";
import type { Godown, Product, Customer, Supplier, StockEntry } from "../types";
import {
  fmt, formatDDMMYYYY
} from "../utils/appUtils";
import {
  computeStockByPackingTypes,
  formatStockQty,
  getPackingMultiplier,
  roundStockQty,
} from "../packingUtils";
import { sortHistoryNewestFirst } from "../utils/historySortUtils";

// ─── 360 Product Audit & History Modal ──────────────────────────────────────

function ProductHistoryModal({
  product,
  entries = [],
  isOpen,
  onClose,
}: {
  product: Product | null;
  entries?: StockEntry[];
  isOpen: boolean;
  onClose: () => void;
}) {
  if (!isOpen || !product) return null;

  const fmt = (val: number) => `MVR ${(val || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

  const unifiedMovements = useMemo(() => {
    if (!product) return [];

    // Filter out non-inventory documents (POs, Quotations) & auto-generated duplicate history records
    const validEntries = (entries || []).filter(e => {
      if (!e) return false;
      // Exclude POs and Quotations
      if (e.subType === "purchase_order" || e.subType === "quotation") return false;

      // Exclude auto-generated linked GRNs / Delivery Notes to avoid double counting
      if (e.note && e.note.includes("Auto-generated")) return false;

      // Exclude GRN entry if a Purchase Bill exists that converted/linked this GRN
      if (e.subType === "grn") {
        const hasConvertedBill = (entries || []).some(other => 
          other && other.id !== e.id && other.type === "in" && other.subType === "billing" &&
          (other.grnNo === e.invoiceNo || (e.invoiceNo && other.invoiceNo && other.invoiceNo.endsWith(e.invoiceNo.replace("GRN-", ""))))
        );
        if (hasConvertedBill) return false;
      }

      // Exclude Delivery Note entry if a Sales Bill exists that converted/linked this DN
      if (e.subType === "delivery_note") {
        const hasConvertedBill = (entries || []).some(other => 
          other && other.id !== e.id && other.type === "out" && other.subType === "billing" &&
          (other.deliveryNoteNo === e.invoiceNo || (e.invoiceNo && other.invoiceNo && other.invoiceNo.endsWith(e.invoiceNo.replace("DN-", ""))))
        );
        if (hasConvertedBill) return false;
      }

      return true;
    });

    const list: Array<{
      id: string;
      date: string;
      createdAt?: string;
      postedAt?: string;
      seqOrder?: number;
      invoiceNo: string;
      partner: string;
      godown: Godown;
      type: "in" | "out";
      qty: number;
      billedQty: number;
      packingType?: string;
      isTransfer?: boolean;
      price: number;
      subTotal: number;
    }> = [];

    validEntries.forEach(e => {
      const isTransfer = e.subType === "stock_transfer";
      if (e.items && e.items.length > 0) {
        e.items.forEach(it => {
          if (it.productId === product.id || (it.name && it.name.toLowerCase() === product.name.toLowerCase())) {
            const mult = getPackingMultiplier((it as any).packingType, product.unit);
            const baseQty = roundStockQty((Number(it.quantity) || 0) * mult);
            const tgtG = (it as any).targetGodown || (e as any).targetGodown;
            list.push({
              id: `${e.id}_${it.godown}_${Math.random()}`,
              date: e.date,
              createdAt: e.createdAt,
              postedAt: e.postedAt,
              seqOrder: e.seqOrder,
              invoiceNo: e.invoiceNo || (e.id ? e.id.slice(0, 8) : "N/A"),
              partner: e.partner || (e.type === "in" ? "Supplier" : "Customer"),
              godown: isTransfer && tgtG ? `${it.godown || e.godown || "A"} ➔ ${tgtG}` : (it.godown || e.godown || "A"),
              type: e.type,
              qty: baseQty,
              billedQty: Number(it.quantity) || 0,
              packingType: (it as any).packingType || undefined,
              isTransfer,
              price: it.pricePerUnit || (it as any).rate || 0,
              subTotal: it.subTotal || (it.quantity * (it.pricePerUnit || (it as any).rate || 0)),
            });
          }
        });
      } else if (e.productId === product.id) {
        const mult = getPackingMultiplier((e as any).packingType, product.unit);
        const baseQty = roundStockQty((Number(e.quantity) || 0) * mult);
        const tgtG = (e as any).targetGodown;
        list.push({
          id: e.id,
          date: e.date,
          createdAt: e.createdAt,
          postedAt: e.postedAt,
          seqOrder: e.seqOrder,
          invoiceNo: e.invoiceNo || e.id.slice(0, 8),
          partner: e.partner || (e.type === "in" ? "Supplier" : "Customer"),
          godown: isTransfer && tgtG ? `${e.godown || "A"} ➔ ${tgtG}` : (e.godown || "A"),
          type: e.type,
          qty: baseQty,
          billedQty: Number(e.quantity) || 0,
          packingType: (e as any).packingType || undefined,
          isTransfer,
          price: e.pricePerUnit || 0,
          subTotal: e.subTotal || (e.quantity * (e.pricePerUnit || 0)),
        });
      }
    });

    // Sort chronologically newest first (including same-day creation time & seqOrder tie-breaking)
    const sortedDesc = sortHistoryNewestFirst(list);

    // Backwards running stock starting from product.stock (current ground-truth total stock)
    let currentStock = roundStockQty(product.stock || 0);
    const withRunningStock = sortedDesc.map(item => {
      const rowStock = currentStock;
      if (!item.isTransfer) {
        if (item.type === "in") {
          currentStock = roundStockQty(currentStock - item.qty);
        } else {
          currentStock = roundStockQty(currentStock + item.qty);
        }
      }
      return {
        ...item,
        totalStock: Math.max(0, roundStockQty(rowStock))
      };
    });

    return withRunningStock;
  }, [product, entries]);

  const totalInwardsQty = roundStockQty(unifiedMovements.filter(m => m.type === "in" && !m.isTransfer).reduce((sum, m) => sum + m.qty, 0));
  const totalOutwardsQty = roundStockQty(unifiedMovements.filter(m => m.type === "out" && !m.isTransfer).reduce((sum, m) => sum + m.qty, 0));
  const packingBreakdown = useMemo(() => computeStockByPackingTypes(product.stock || 0, product), [product]);
  const totalInwardsVal = unifiedMovements.filter(m => m.type === "in").reduce((sum, m) => sum + m.subTotal, 0);
  const totalOutwardsVal = unifiedMovements.filter(m => m.type === "out").reduce((sum, m) => sum + m.subTotal, 0);

  return (
    <div className="fixed inset-0 bg-[#0d1410]/70 z-[110] flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto overscroll-contain">
      <div className="bg-card text-card-foreground border border-border rounded-lg shadow-2xl w-full max-w-5xl max-h-[90dvh] overflow-y-auto overscroll-contain p-4 sm:p-6 font-mono space-y-5">
        {/* Modal Header */}
        <div className="border-b border-border pb-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-500/10 border border-blue-500/20 text-blue-600 rounded-lg">
              <Package size={24} />
            </div>
            <div>
              <h2 className="text-xl font-bold font-serif text-foreground">
                Product Stock Movement Ledger: {product.name}
              </h2>
              <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-2 mt-0.5">
                <span className="px-2 py-0.5 bg-secondary rounded text-[10px] uppercase font-bold">{product.category}</span>
                <span>• Unit: <strong className="text-foreground">{product.unit}</strong></span>
                <span>• Buy Rate: <strong className="text-muted-foreground">{fmt(product.buyPrice)}</strong></span>
                <span>• Sell Rate: <strong className="text-primary">{fmt(product.sellPrice)}</strong></span>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-muted-foreground hover:text-foreground hover:bg-secondary/40 rounded-lg transition-colors">
            <X size={20} />
          </button>
        </div>

        {/* Audit Summary Cards */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="p-3 bg-secondary/30 border border-border rounded-lg">
            <span className="text-[10px] text-muted-foreground uppercase font-bold block">Current Total Stock</span>
            <span className="text-lg font-extrabold text-foreground">{formatStockQty(product.stock || 0)} {product.unit}</span>
            <div className="flex flex-wrap gap-1 mt-1">
              {packingBreakdown.map((b) => (
                <span key={b.packingType} className="px-1.5 py-0.5 rounded bg-card border border-border text-[9.5px] font-bold text-primary">
                  {b.packingType}: {b.formattedQty}
                </span>
              ))}
            </div>
          </div>

          <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-lg">
            <span className="text-[10px] text-blue-600 dark:text-blue-400 uppercase font-bold block">Stock Cost Value</span>
            <span className="text-lg font-extrabold text-blue-600 dark:text-blue-400">{fmt(product.stock * product.buyPrice)}</span>
            <span className="text-[10px] text-muted-foreground block">@ {fmt(product.buyPrice)} / {product.unit}</span>
          </div>

          <div className="p-3 bg-primary/10 border border-primary/25 rounded-lg">
            <span className="text-[10px] text-primary uppercase font-bold block">Total Inwards (Purchase)</span>
            <span className="text-lg font-extrabold text-primary">{totalInwardsQty} {product.unit}s</span>
            <span className="text-[10px] text-muted-foreground block">{fmt(totalInwardsVal)}</span>
          </div>

          <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg">
            <span className="text-[10px] text-amber-600 dark:text-amber-400 uppercase font-bold block">Total Outwards (Sales)</span>
            <span className="text-lg font-extrabold text-amber-600 dark:text-amber-400">{totalOutwardsQty} {product.unit}s</span>
            <span className="text-[10px] text-amber-600 block">{fmt(totalOutwardsVal)}</span>
          </div>

          <div className="p-3 bg-primary/10 border border-border rounded-lg">
            <span className="text-[10px] text-primary uppercase font-bold block">Movement Records</span>
            <span className="text-lg font-extrabold text-primary">{unifiedMovements.length} Entries</span>
          </div>
        </div>

        {/* Unified Product Movement Table */}
        <div className="space-y-2">
          <h4 className="font-bold text-xs text-muted-foreground flex items-center justify-between">
            <span className="flex items-center gap-2">
              <History size={14} className="text-primary" />
              <span>Combined Inwards & Outwards Stock Statement</span>
            </span>
            <span className="text-blue-600 font-bold">Cost Value in Separate Column & Footer Row</span>
          </h4>

          {unifiedMovements.length === 0 ? (
            <div className="p-8 border border-dashed border-border rounded-lg text-center text-muted-foreground text-xs tabular-nums">
              No stock movement transactions recorded for this product yet.
            </div>
          ) : (
            <div className="border border-border rounded-lg overflow-hidden text-xs shadow-sm">
              <table className="w-full text-left font-mono border-collapse">
                <thead>
                  <tr className="bg-secondary/40 border-b border-border text-[10px] uppercase text-muted-foreground font-bold">
                    <th className="p-2.5">Date</th>
                    <th className="p-2.5">Bill</th>
                    <th className="p-2.5">Supplier / Customer Name</th>
                    <th className="p-2.5 text-center">Godown</th>
                    <th className="p-2.5 text-right text-primary">Inwards</th>
                    <th className="p-2.5 text-right text-amber-600">Outwards</th>
                    <th className="p-2.5 text-right text-blue-600 font-extrabold">Cost Value (MVR)</th>
                    <th className="p-2.5 text-right text-foreground font-extrabold">Total Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {unifiedMovements.map((item, idx) => (
                    <tr key={idx} className="hover:bg-secondary/20 transition-colors">
                      <td className="p-2.5 text-muted-foreground">{formatDDMMYYYY(item.date)}</td>
                      <td className="p-2.5 font-bold text-foreground">{item.invoiceNo}</td>
                      <td className={`p-2.5 font-bold ${item.type === "in" ? "text-blue-600 dark:text-blue-400" : "text-primary"}`}>
                        {item.partner}
                      </td>
                      <td className="p-2.5 text-center">
                        <span className="px-2 py-0.5 bg-secondary border border-border rounded text-[10px] font-bold">
                          Godown {item.godown}
                        </span>
                      </td>

                      {/* Inwards Column */}
                      <td className="p-2.5 text-right font-bold">
                        {item.type === "in" ? (
                          <div>
                            <span className="text-primary font-extrabold">
                              +{formatStockQty(item.qty)} {product.unit}
                            </span>
                            {item.packingType && Math.abs(item.qty - item.billedQty) > 1e-6 && (
                              <span className="text-[9px] text-primary/80 block font-semibold">
                                ({formatStockQty(item.billedQty)} × {item.packingType})
                              </span>
                            )}
                            <span className="text-[9px] text-muted-foreground block font-normal">
                              @ {fmt(item.price)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted-foreground opacity-40">-</span>
                        )}
                      </td>

                      {/* Outwards Column */}
                      <td className="p-2.5 text-right font-bold">
                        {item.type === "out" ? (
                          <div>
                            <span className="text-amber-600 dark:text-amber-400 font-extrabold">
                              {item.isTransfer ? "⇄ " : "-"}{formatStockQty(item.qty)} {product.unit}
                            </span>
                            {item.packingType && Math.abs(item.qty - item.billedQty) > 1e-6 && (
                              <span className="text-[9px] text-amber-700 dark:text-amber-300 block font-semibold">
                                ({formatStockQty(item.billedQty)} × {item.packingType})
                              </span>
                            )}
                            <span className="text-[9px] text-muted-foreground block font-normal">
                              @ {fmt(item.price)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted-foreground opacity-40">-</span>
                        )}
                      </td>

                      {/* Cost Value Column */}
                      <td className="p-2.5 text-right font-bold font-mono text-blue-600 dark:text-blue-400 bg-blue-500/5">
                        {fmt(item.subTotal)}
                      </td>

                      {/* Total Stock Column */}
                      <td className="p-2.5 text-right font-extrabold text-foreground bg-secondary/10">
                        {item.totalStock} {product.unit}s
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-secondary/40 border-border tabular-nums text-xs font-bold">
                  <tr>
                    <td colSpan={4} className="p-2.5 text-foreground font-bold">
                      Summary & Total Stock Cost Valuation Row
                    </td>
                    <td className="p-2.5 text-right text-primary font-extrabold">
                      +{totalInwardsQty} {product.unit}s
                    </td>
                    <td className="p-2.5 text-right text-amber-600 dark:text-amber-400 font-extrabold">
                      -{totalOutwardsQty} {product.unit}s
                    </td>
                    <td className="p-2.5 text-right text-blue-600 dark:text-blue-400 font-extrabold bg-blue-500/10">
                      {fmt(totalInwardsVal - totalOutwardsVal)}
                    </td>
                    <td className="p-2.5 text-right text-foreground font-extrabold bg-secondary/30">
                      {product.stock} {product.unit}s
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Inventory Page ──────────────────────────────────────────────────────────

export default ProductHistoryModal;
