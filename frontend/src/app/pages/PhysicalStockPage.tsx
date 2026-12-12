import React, { useState, useEffect, useMemo } from "react";
import {
  RefreshCw, ClipboardList
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Product } from "../types";
import {
  getCompanyGodowns
} from "../utils/appUtils";
import { useDraftRestoredNotice, useDraftState } from "../utils/useDraftState";

// ─── Physical Stock Verification Entry Page ─────────────────────────────────
function PhysicalStockPage({ products, onAddEntry, onRefresh }: {
  products: Product[];
  onAddEntry: (e: any) => Promise<any>;
  onRefresh: () => Promise<void>;
}) {
  // State preserver: unsaved form fields survive page switches and refreshes (see utils/useDraftState).
  const __draftScope = "physical-stock";
  useDraftRestoredNotice(__draftScope, "stock entry");
  const companyGodowns = useMemo(() => getCompanyGodowns(), []);
  const [productId, setProductId] = useDraftState(`${__draftScope}.productId`, "");
  const [godown, setGodown] = useDraftState<Godown>(`${__draftScope}.godown`, () => companyGodowns[0] || "");
  const [physicalQty, setPhysicalQty] = useDraftState(`${__draftScope}.physicalQty`, "");
  const [date, setDate] = useDraftState(`${__draftScope}.date`, new Date().toISOString().split("T")[0]);
  const [note, setNote] = useDraftState(`${__draftScope}.note`, "");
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
      toast.error("Physical quantity cannot be negative.");
      return;
    }

    const discrepancy = phyVal - currentStock;
    if (discrepancy === 0) {
      toast.info("Stock matches book balance. No adjustment required.");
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
        toast.success(`Physical stock adjustment of ${discrepancy > 0 ? "+" : "-"}${adjustQty} posted.`);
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

  const parsedPhysical = parseFloat(physicalQty);
  const diffValue = selectedProduct && !isNaN(parsedPhysical) ? parsedPhysical - currentStock : null;

  return (
    <div className="space-y-4 max-w-xl mx-auto">
      <div className="pb-3 border-b border-border flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-[-0.015em] text-foreground flex items-center gap-2">
            <ClipboardList size={18} className="text-primary" /> Physical stock adjustment
          </h1>
          <p className="text-muted-foreground text-xs mt-0.5">Reconcile godown book stock against physical count findings</p>
        </div>
      </div>

      <div className="bg-card border border-border p-4 rounded-lg text-left">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">Product</label>
            <select
              value={productId}
              onChange={e => setProductId(e.target.value)}
              required
              className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-ring font-medium"
            >
              <option value="">Choose product...</option>
              {products.map(p => (
                <option key={p.id} value={p.id}>{p.name} (Book stock: {p.stock} {p.unit})</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">Godown</label>
              <select
                value={godown}
                onChange={e => setGodown(e.target.value as Godown)}
                className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {companyGodowns.map(g => (
                  <option key={g} value={g}>Godown {g}</option>
                ))}
              </select>
              {selectedProduct && (
                <span className="text-xs text-muted-foreground tabular-nums mt-1 block">
                  System book stock: <strong className="text-foreground font-medium">{currentStock} {selectedProduct.unit}</strong>
                </span>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">Physical counted quantity</label>
              <input
                type="number"
                step="any"
                required
                placeholder="e.g. 150"
                value={physicalQty}
                onChange={e => setPhysicalQty(e.target.value)}
                className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">Verification date</label>
              <input
                type="date"
                required
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">Calculated discrepancy</label>
              <div className="w-full px-3 py-2 rounded-md bg-secondary/60 border border-border text-sm tabular-nums font-medium flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Variance:</span>
                {selectedProduct && diffValue !== null ? (
                  <span className={diffValue >= 0 ? "text-primary font-semibold" : "text-destructive font-semibold"}>
                    {diffValue > 0 ? "+" : ""}
                    {diffValue} {selectedProduct.unit}
                  </span>
                ) : (
                  <span className="text-muted-foreground">0</span>
                )}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">Adjustment narration</label>
            <input
              type="text"
              placeholder="e.g. Shortage during physical audit or moisture weight loss"
              value={note}
              onChange={e => setNote(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bg-primary text-primary-foreground hover:opacity-95 disabled:opacity-50 rounded-md text-xs font-medium transition-opacity flex items-center justify-center gap-1.5"
            >
              {submitting ? <RefreshCw size={14} className="animate-spin" /> : "Post physical adjustment"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default PhysicalStockPage;
