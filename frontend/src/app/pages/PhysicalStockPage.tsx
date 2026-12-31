import React, { useState, useEffect, useMemo } from "react";
import {
  RefreshCw, ClipboardList, Warehouse
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Product, StockEntry } from "../types";
import {
  getCompanyGodowns,
  getGodownDisplayName,
  getPreconfiguredCompanyGodowns,
} from "../utils/appUtils";
import { DDMMYYYYDateInput } from "../components/SharedWidgets";
import { useDraftRestoredNotice, useDraftState } from "../utils/useDraftState";
import {
  collectAllPhysicalStockGodowns,
  formatGodownOptionLabel,
  formatISOToDDMMYYYY,
  getExpiryBadgeStatus,
  getProductGodownBreakdown,
  getProductStockForGodown,
  resolveProductExpiryInfo,
} from "../utils/physicalStockUtils";
import { Select } from "../components/SearchableSelect";

// ─── Physical Stock Verification Entry Page ─────────────────────────────────
function PhysicalStockPage({
  products,
  entries = [],
  activeCompanyId = localStorage.getItem("active_company_id") || "fb_evening",
  onAddEntry,
  onRefresh,
}: {
  products: Product[];
  entries?: StockEntry[];
  activeCompanyId?: string;
  onAddEntry: (e: any) => Promise<any>;
  onRefresh: () => Promise<void>;
}) {
  const [serverGodowns, setServerGodowns] = useState<Array<{ id?: string; code?: string; name?: string }>>([]);

  useEffect(() => {
    let cancelled = false;
    const loadGodowns = async () => {
      if (!activeCompanyId || activeCompanyId === "all") {
        const companyIds = ["city_sales", "fb_evening", "fb_fihara", "annlee"];
        const allRows: Array<{ id?: string; code?: string; name?: string }> = [];
        await Promise.all(
          companyIds.map(async (cId) => {
            const r = await fetch("/api/master/godowns", { headers: { "X-Company-Id": cId } }).catch(() => null);
            if (r && r.ok) {
              const rows = await r.json().catch(() => []);
              if (Array.isArray(rows)) allRows.push(...rows);
            }
          })
        );
        if (!cancelled) setServerGodowns(allRows);
        return;
      }
      fetch("/api/master/godowns", { headers: { "X-Company-Id": activeCompanyId } })
        .then((r) => (r.ok ? r.json() : null))
        .then((rows) => {
          if (!cancelled && Array.isArray(rows)) setServerGodowns(rows);
        })
        .catch(() => {});
    };
    void loadGodowns();
    return () => {
      cancelled = true;
    };
  }, [activeCompanyId]);

  const allGodowns = useMemo(
    () =>
      collectAllPhysicalStockGodowns({
        serverGodowns,
        companyGodownCodes: getCompanyGodowns(activeCompanyId),
        defaultGodownCodes: getPreconfiguredCompanyGodowns(activeCompanyId),
        products,
        entries,
        resolveDisplayName: (code) => getGodownDisplayName(activeCompanyId === "all" ? undefined : activeCompanyId, code),
      }),
    [serverGodowns, activeCompanyId, products, entries]
  );

  // State preserver: unsaved form fields survive page switches and refreshes (see utils/useDraftState).
  const __draftScope = "physical-stock";
  useDraftRestoredNotice(__draftScope, "stock entry");

  const [productId, setProductId] = useDraftState(`${__draftScope}.productId`, "");
  const [godown, setGodown] = useDraftState<Godown>(`${__draftScope}.godown`, () => allGodowns[0]?.code || "");
  const [physicalQty, setPhysicalQty] = useDraftState(`${__draftScope}.physicalQty`, "");
  const [date, setDate] = useDraftState(`${__draftScope}.date`, new Date().toISOString().split("T")[0]);
  const [expiryDate, setExpiryDate] = useDraftState(`${__draftScope}.expiryDate`, "");
  const [note, setNote] = useDraftState(`${__draftScope}.note`, "");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (allGodowns.length > 0 && !allGodowns.some((g) => g.code === godown)) {
      setGodown(allGodowns[0].code);
    }
  }, [allGodowns, godown]);

  const selectedProduct = useMemo(
    () => products.find((p) => p && p.id === productId),
    [products, productId]
  );
  const productSelectOptions = useMemo(
    () => [
      { value: "", label: "Choose product..." },
      ...products.map((p) => ({
        value: p.id,
        label: `${p.name} (Book stock: ${p.stock} ${p.unit})`,
      })),
    ],
    [products]
  );
  const godownSelectOptions = useMemo(
    () =>
      allGodowns.map((g) => ({
        value: g.code,
        label: formatGodownOptionLabel(g),
      })),
    [allGodowns]
  );
  const currentStock = selectedProduct ? getProductStockForGodown(selectedProduct, godown) : 0;
  const godownBreakdown = useMemo(
    () => getProductGodownBreakdown(selectedProduct, allGodowns),
    [selectedProduct, allGodowns]
  );

  useEffect(() => {
    if (!productId) {
      setExpiryDate("");
      return;
    }
    const resolved = resolveProductExpiryInfo({
      productId,
      selectedGodown: godown || "all",
      entries,
    });
    setExpiryDate(resolved.expiryDate || "");
  }, [productId, godown, entries]);

  const expiryStatus = getExpiryBadgeStatus(expiryDate, date);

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
        expiryDate: expiryDate || undefined,
        partner: "Physical Count Discrepancy",
        note: `Physical stock count adjustment (${discrepancy > 0 ? "+" : "-"}${adjustQty} ${selectedProduct?.unit}${expiryDate ? ` | Exp: ${formatISOToDDMMYYYY(expiryDate)}` : ""}). ${note}`,
        items: [{
          productId,
          godown,
          quantity: adjustQty,
          pricePerUnit: 0,
          gstPercent: 0,
          subTotal: 0,
          grandTotal: 0,
          expiryDate: expiryDate || undefined,
        }],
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
    <div className="space-y-4 max-w-2xl mx-auto">
      <div className="pb-3 border-b border-border flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-[-0.015em] text-foreground flex items-center gap-2">
            <ClipboardList size={18} className="text-primary" /> Physical stock adjustment
          </h1>
          <p className="text-muted-foreground text-xs mt-0.5">
            Reconcile godown book stock and expiry dates against physical count findings across all {allGodowns.length} godowns
          </p>
        </div>
      </div>

      <div className="bg-card border border-border p-4 rounded-lg text-left">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">Product</label>
            <Select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              options={productSelectOptions}
              required
              className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-ring font-medium"
            />
          </div>

          {selectedProduct && godownBreakdown.length > 0 && (
            <div className="p-2.5 rounded-md bg-secondary/40 border border-border space-y-1.5">
              <div className="text-[11px] font-medium text-muted-foreground flex items-center gap-1.5">
                <Warehouse size={12} className="text-primary" />
                <span>Stock across all godowns ({godownBreakdown.length}):</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {godownBreakdown.map((g) => (
                  <button
                    key={g.code}
                    type="button"
                    onClick={() => setGodown(g.code)}
                    className={`px-2 py-1 rounded text-xs tabular-nums border transition-colors cursor-pointer ${
                      godown === g.code
                        ? "bg-primary text-primary-foreground border-primary font-semibold"
                        : g.qty > 0
                        ? "bg-card text-foreground border-primary/30 hover:bg-secondary"
                        : "bg-secondary/60 text-muted-foreground border-border hover:bg-secondary"
                    }`}
                  >
                    {formatGodownOptionLabel(g)}: {g.qty}{" "}
                    {selectedProduct.unit}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                Godown ({allGodowns.length} available)
              </label>
              <Select
                value={godown}
                onChange={(e) => setGodown(e.target.value as Godown)}
                options={godownSelectOptions}
                className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-ring"
              />
              {selectedProduct && (
                <span className="text-xs text-muted-foreground tabular-nums mt-1 block">
                  System book stock:{" "}
                  <strong className="text-foreground font-medium">
                    {currentStock} {selectedProduct.unit}
                  </strong>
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
                onChange={(e) => setPhysicalQty(e.target.value)}
                className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">Verification date</label>
              <DDMMYYYYDateInput
                required
                value={date}
                onChange={setDate}
                ariaLabel="Verification date"
                className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">Expiry Date</label>
              <DDMMYYYYDateInput
                allowClear
                value={expiryDate}
                onChange={setExpiryDate}
                ariaLabel="Expiry Date"
                className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
              />
              {expiryDate && (
                <span
                  className={`text-[11px] tabular-nums mt-1 block font-medium ${
                    expiryStatus.status === "expired"
                      ? "text-destructive"
                      : expiryStatus.status === "soon"
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-primary"
                  }`}
                >
                  {expiryStatus.label}
                </span>
              )}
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
              onChange={(e) => setNote(e.target.value)}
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
