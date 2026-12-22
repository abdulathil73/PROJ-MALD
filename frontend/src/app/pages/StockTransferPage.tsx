import React, { useState, useEffect, useMemo } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import type { Godown, Product, Voucher } from "../types";
import {
  getCompanyGodowns
} from "../utils/appUtils";
import { DDMMYYYYDateInput } from "../components/SharedWidgets";
import { useDraftRestoredNotice, useDraftState } from "../utils/useDraftState";
import { Select } from "../components/SearchableSelect";

// ─── Stock Transfer Voucher Page ───────────────────────────────────────────
function StockTransferPage({ products, onAddEntry, onRefresh }: {
  products: Product[];
  onAddEntry: (e: any) => Promise<any>;
  onRefresh: () => Promise<void>;
}) {
  // State preserver: unsaved form fields survive page switches and refreshes (see utils/useDraftState).
  const __draftScope = "stock-transfer";
  useDraftRestoredNotice(__draftScope, "transfer");
  const companyGodowns = useMemo(() => getCompanyGodowns(), []);
  const [productId, setProductId] = useDraftState(`${__draftScope}.productId`, "");
  const [srcGodown, setSrcGodown] = useDraftState<Godown>(`${__draftScope}.srcGodown`, () => companyGodowns[0] || "");
  const [destGodown, setDestGodown] = useDraftState<Godown>(`${__draftScope}.destGodown`, () => companyGodowns[1] || companyGodowns[0] || "");
  const [quantity, setQuantity] = useDraftState(`${__draftScope}.quantity`, "");
  const [date, setDate] = useDraftState(`${__draftScope}.date`, new Date().toISOString().split("T")[0]);
  const [note, setNote] = useDraftState(`${__draftScope}.note`, "");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (companyGodowns.length > 0) {
      if (!companyGodowns.includes(srcGodown)) setSrcGodown(companyGodowns[0]);
      if (!companyGodowns.includes(destGodown)) setDestGodown(companyGodowns[1] || companyGodowns[0]);
    }
  }, [companyGodowns]);

  const selectedProduct = products.find(p => p && p.id === productId);
  const currentSrcStock = selectedProduct ? (selectedProduct.godownStocks?.[srcGodown] || 0) : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId) {
      toast.error("Please select a product.");
      return;
    }
    const qtyVal = parseFloat(quantity);
    if (isNaN(qtyVal) || qtyVal <= 0) {
      toast.error("Quantity must be a positive number.");
      return;
    }
    if (srcGodown === destGodown) {
      toast.error("Source and Destination godowns must be different.");
      return;
    }
    if (currentSrcStock < qtyVal) {
      toast.error(`Insufficient stock in Godown ${srcGodown}. Available: ${currentSrcStock}, Requested: ${qtyVal}`);
      return;
    }

    setSubmitting(true);
    try {
      // 1. Post OUT entry from Source Godown
      const outRes = await onAddEntry({
        type: "out",
        subType: "stock_transfer",
        date,
        partner: `Godown ${srcGodown} to ${destGodown}`,
        note: `Stock Transfer Out: ${selectedProduct?.name} (${qtyVal} ${selectedProduct?.unit}) to Godown ${destGodown}. ${note}`,
        items: [{
          productId,
          godown: srcGodown,
          quantity: qtyVal,
          pricePerUnit: 0,
          gstPercent: 0,
          subTotal: 0,
          grandTotal: 0
        }]
      });

      if (outRes) {
        // 2. Post IN entry into Destination Godown
        await onAddEntry({
          type: "in",
          subType: "stock_transfer",
          date,
          partner: `Godown ${srcGodown} to ${destGodown}`,
          note: `Stock Transfer In: ${selectedProduct?.name} (${qtyVal} ${selectedProduct?.unit}) from Godown ${srcGodown}. ${note}`,
          items: [{
            productId,
            godown: destGodown,
            quantity: qtyVal,
            pricePerUnit: 0,
            gstPercent: 0,
            subTotal: 0,
            grandTotal: 0
          }]
        });

        toast.success("Stock transfer recorded successfully!");
        setQuantity("");
        setNote("");
        await onRefresh();
      }
    } catch (err: any) {
      toast.error(`Transfer failed: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 max-w-xl mx-auto">
      <div className="pl-3 py-1">
        <h1 className="text-2xl font-bold text-foreground font-serif tracking-tight">Stock Transfer Voucher</h1>
        <p className="text-muted-foreground text-[11px] mt-0.5">Move inventory items internally between active Godowns</p>
      </div>

      <div className="bg-card border border-border p-5 rounded-lg shadow-sm space-y-4 text-left">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-[10px] tabular-nums text-muted-foreground mb-1">Product</label>
            <Select
              value={productId}
              onChange={e => setProductId(e.target.value)}
              required
              className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
            >
              <option value="">-- Choose Product --</option>
              {products.map(p => (
                <option key={p.id} value={p.id}>{p.name} (Current Stock: {p.stock} {p.unit})</option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1">Source Godown</label>
              <Select
                value={srcGodown}
                onChange={e => setSrcGodown(e.target.value as Godown)}
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {companyGodowns.map(g => (
                  <option key={g} value={g}>Godown {g}</option>
                ))}
              </Select>
              {selectedProduct && (
                <span className="text-[10px] text-muted-foreground tabular-nums mt-1 block">
                  Available Stock: {currentSrcStock} {selectedProduct.unit}
                </span>
              )}
            </div>

            <div>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1">Destination Godown</label>
              <Select
                value={destGodown}
                onChange={e => setDestGodown(e.target.value as Godown)}
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {companyGodowns.map(g => (
                  <option key={g} value={g}>Godown {g}</option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1">Quantity</label>
              <input
                type="number"
                step="any"
                required
                placeholder="e.g. 50"
                value={quantity}
                onChange={e => setQuantity(e.target.value)}
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold text-right"
              />
            </div>

            <div>
              <label className="block text-[10px] tabular-nums text-muted-foreground mb-1">Transfer Date</label>
              <DDMMYYYYDateInput
                required
                value={date}
                onChange={setDate}
                ariaLabel="Transfer Date"
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] tabular-nums text-muted-foreground mb-1">Note / Remarks</label>
            <input
              type="text"
              placeholder="Reason for transfer..."
              value={note}
              onChange={e => setNote(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs tabular-nums font-bold uppercase transition-all shadow-md mt-2 flex items-center justify-center gap-1.5"
          >
            {submitting ? <RefreshCw size={13} className="animate-spin" /> : "Post Transfer Voucher"}
          </button>
        </form>
      </div>
    </div>
  );
}


export default StockTransferPage;
