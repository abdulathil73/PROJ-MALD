import React, { useState, useEffect, useMemo } from "react";
import {
  RefreshCw
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Product } from "../types";
import {
  getCompanyGodowns
} from "../utils/appUtils";

// ─── Physical Stock Verification Entry Page ─────────────────────────────────
function PhysicalStockPage({ products, onAddEntry, onRefresh }: {
  products: Product[];
  onAddEntry: (e: any) => Promise<any>;
  onRefresh: () => Promise<void>;
}) {
  const companyGodowns = useMemo(() => getCompanyGodowns(), []);
  const [productId, setProductId] = useState("");
  const [godown, setGodown] = useState<Godown>(() => companyGodowns[0] || "");
  const [physicalQty, setPhysicalQty] = useState("");
  const [date, setDate] = useState(new Date().toISOString().split("T")[0]);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (companyGodowns.length > 0 && !companyGodowns.includes(godown)) {
      setGodown(companyGodowns[0]);
    }
  }, [companyGodowns]);

  const selectedProduct = products.find(p => p && p.id === productId);
  const currentStock = selectedProduct ? (selectedProduct.godownStocks?.[godown] || 0) : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId) {
      toast.error("Please select a product.");
      return;
    }
    const phyVal = parseFloat(physicalQty);
    if (isNaN(phyVal) || phyVal < 0) {
      toast.error("Physical Quantity cannot be negative.");
      return;
    }

    const discrepancy = phyVal - currentStock;
    if (discrepancy === 0) {
      toast.info("Stock matches exactly. No adjustment required.");
      return;
    }

    setSubmitting(true);
    try {
      const type = discrepancy > 0 ? "in" : "out";
      const adjustQty = Math.abs(discrepancy);

      const res = await onAddEntry({
        type,
        subType: "physical_adjustment",
        date,
        partner: "Physical Count Discrepancy",
        note: `Physical stock count adjustment (${discrepancy > 0 ? "+" : "-"}${adjustQty} ${selectedProduct?.unit}). ${note}`,
        items: [{
          productId,
          godown,
          quantity: adjustQty,
          pricePerUnit: 0,
          gstPercent: 0,
          subTotal: 0,
          grandTotal: 0
        }]
      });

      if (res) {
        toast.success(`Physical stock adjustment of ${discrepancy > 0 ? "+" : "-"}${adjustQty} posted successfully!`);
        setPhysicalQty("");
        setNote("");
        await onRefresh();
      }
    } catch (err: any) {
      toast.error(`Adjustment failed: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 max-w-xl mx-auto">
      <div className="border-l-4 border-l-indigo-500 pl-3 py-1">
        <h1 className="text-2xl font-bold text-foreground font-serif tracking-tight">Physical Stock Entry</h1>
        <p className="text-muted-foreground text-[11px] mt-0.5">Adjust system stock levels to match physical audit findings</p>
      </div>

      <div className="bg-card border border-border p-5 rounded-xl shadow-sm space-y-4 text-left">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider">Product</label>
            <select
              value={productId}
              onChange={e => setProductId(e.target.value)}
              required
              className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
            >
              <option value="">-- Choose Product --</option>
              {products.map(p => (
                <option key={p.id} value={p.id}>{p.name} (Current Stock: {p.stock} {p.unit})</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider">Godown</label>
              <select
                value={godown}
                onChange={e => setGodown(e.target.value as Godown)}
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {companyGodowns.map(g => (
                  <option key={g} value={g}>Godown {g}</option>
                ))}
              </select>
              {selectedProduct && (
                <span className="text-[10px] text-muted-foreground font-mono mt-1 block">
                  System Book Stock: {currentStock} {selectedProduct.unit}
                </span>
              )}
            </div>

            <div>
              <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider">Physical Counted Quantity</label>
              <input
                type="number"
                step="any"
                required
                placeholder="e.g. 150"
                value={physicalQty}
                onChange={e => setPhysicalQty(e.target.value)}
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider">Verification Date</label>
              <input
                type="date"
                required
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider">Expected Discrepancy</label>
              <div className="w-full px-3 py-2 rounded-lg bg-secondary/30 text-xs font-mono font-semibold flex items-center justify-between">
                <span>Diff:</span>
                {selectedProduct && !isNaN(parseFloat(physicalQty)) ? (
                  <span className={parseFloat(physicalQty) - currentStock >= 0 ? "text-emerald-500" : "text-red-500"}>
                    {parseFloat(physicalQty) - currentStock > 0 ? "+" : ""}
                    {parseFloat(physicalQty) - currentStock} {selectedProduct.unit}
                  </span>
                ) : (
                  <span className="text-muted-foreground">0</span>
                )}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-mono text-muted-foreground mb-1 uppercase tracking-wider">Adjustment Narration</label>
            <input
              type="text"
              placeholder="e.g. Shortage during annual audit or moisture loss..."
              value={note}
              onChange={e => setNote(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-mono font-bold uppercase transition-all shadow-md mt-2 flex items-center justify-center gap-1.5"
          >
            {submitting ? <RefreshCw size={13} className="animate-spin" /> : "Post Physical Adjustment"}
          </button>
        </form>
      </div>
    </div>
  );
}

// ─── Cargo Spoilage & Damaged Stock Entry Console ────────────────────────────

export default PhysicalStockPage;
