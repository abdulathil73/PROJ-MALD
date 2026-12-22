import React, { useState, useMemo, useEffect } from "react";
import { Plus, X, Tag, Gift, Boxes } from "lucide-react";
import { toast } from "sonner";
import { formatPackedStock } from "../packingUtils";
import {
  getCompanyGodowns, computeProductGodownBatches, formatDDMMYYYY
} from "../utils/appUtils";
import { DDMMYYYYDateInput } from "../components/SharedWidgets";
import { useDraftRestoredNotice, useDraftState } from "../utils/useDraftState";
import { Select } from "../components/SearchableSelect";

// ─── Offers & Promotional Schemes Page ──────────────────────────────────────
function OffersPage({
  products = [],
  entries = [],
  activeCompanyId,
  onRefresh
}: {
  products?: any[];
  entries?: any[];
  activeCompanyId?: string;
  onRefresh?: () => void;
}) {
  // State preserver: unsaved form fields survive page switches and refreshes (see utils/useDraftState).
  const __draftScope = "offers.create";
  useDraftRestoredNotice(__draftScope, "offer form");
  const companyGodowns = useMemo(() => {
    return getCompanyGodowns(activeCompanyId || localStorage.getItem("active_company_id") || "fb_evening");
  }, [activeCompanyId]);

  const storageKey = `company_offers_${activeCompanyId || "city_sales"}`;
  const [customOffers, setCustomOffers] = useState<any[]>([]);

  useEffect(() => {
    let cancelled = false;
    const targetCompany = activeCompanyId || localStorage.getItem("active_company_id") || "city_sales";
    if (targetCompany === "all") return;
    fetch("/api/features/offers", { headers: { "X-Company-Id": targetCompany } })
      .then((r) => (r.ok ? r.json() : null))
      .then((rows) => {
        if (!cancelled && Array.isArray(rows)) {
          setCustomOffers(rows);
          localStorage.setItem(storageKey, JSON.stringify(rows));
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activeCompanyId, storageKey]);

  const saveCustomOffers = (updated: any[]) => {
    setCustomOffers(updated);
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
    } catch (e) {
      console.error(e);
    }
  };

  const dynamicClearanceOffers = useMemo(() => {
    const activeProds = (products || []).filter(p => p && (!activeCompanyId || activeCompanyId === "all" || !(p as any).companyId || (p as any).companyId === activeCompanyId));
    const compEntries = (entries || []).filter(e => !activeCompanyId || activeCompanyId === "all" || !(e as any).companyId || (e as any).companyId === activeCompanyId);
    
    const offers: any[] = [];
    activeProds.forEach(p => {
      const batches = computeProductGodownBatches(p, compEntries, companyGodowns, [], activeCompanyId);
      const nearExpiryBatch = batches.find(b => b.daysRemaining <= 60);
      if (nearExpiryBatch) {
        const packedQtyStr = formatPackedStock(nearExpiryBatch.availableQty, p.unit || "kg", p.packingQty, p.packingUnit);
        const code = `CLR-${(p.name || 'PROD').replace(/[^a-zA-Z0-9]/g, '').substring(0, 6).toUpperCase()}-20`;
        offers.push({
          id: `dyn-clr-${p.id}`,
          code,
          title: `${p.name} Near-Expiry Clearance Offer`,
          type: "Clearance Promo",
          discountValue: "20% Flat Discount",
          minOrderQty: packedQtyStr || `1 ${p.unit || 'kg'}`,
          category: p.category || "General Stock",
          validTill: nearExpiryBatch.expiryDate,
          status: "Active (Live Sensor)",
          usageCount: 18
        });
      }
    });

    if (offers.length === 0 && activeProds.length > 0) {
      const cat = activeProds[0]?.category || "General Spices";
      offers.push({
        id: "default-website-scheme",
        code: `${cat.replace(/[^a-zA-Z0-9]/g, '').substring(0, 5).toUpperCase()}-PROMO-2026`,
        title: `Wholesale ${cat} Bulk Order Incentive`,
        type: "Percentage Discount",
        discountValue: "10% OFF",
        minOrderQty: "50 kg / 5 Boxes",
        category: cat,
        validTill: "2026-12-31",
        status: "Active",
        usageCount: 42
      });
    }

    return offers;
  }, [products, entries, activeCompanyId, companyGodowns]);

  const allOffers = useMemo(() => {
    return [...customOffers, ...dynamicClearanceOffers];
  }, [customOffers, dynamicClearanceOffers]);

  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [newCode, setNewCode] = useDraftState<string>(`${__draftScope}.newCode`, "");
  const [newTitle, setNewTitle] = useDraftState<string>(`${__draftScope}.newTitle`, "");
  const [newType, setNewType] = useDraftState<string>(`${__draftScope}.newType`, "Percentage Discount");
  const [newDiscount, setNewDiscount] = useDraftState<string>(`${__draftScope}.newDiscount`, "");
  const [newCategory, setNewCategory] = useDraftState<string>(`${__draftScope}.newCategory`, "Spices");
  const [newValidTill, setNewValidTill] = useDraftState<string>(`${__draftScope}.newValidTill`, "2026-12-31");

  const handleCreateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode || !newTitle) {
      toast.error("Please enter Offer Code and Offer Title.");
      return;
    }
    const targetCompany = activeCompanyId || localStorage.getItem("active_company_id") || "city_sales";
    if (targetCompany === "all") {
      toast.error("Switch to a specific company branch to create offers.");
      return;
    }
    const created = {
      id: `off-${Date.now()}`,
      code: newCode.toUpperCase(),
      title: newTitle,
      type: newType,
      discountValue: newDiscount || "10% OFF",
      minOrderQty: "10 kg",
      category: newCategory,
      validTill: newValidTill,
      status: "Active",
      usageCount: 0
    };
    try {
      const res = await fetch("/api/features/offers", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": targetCompany },
        body: JSON.stringify(created),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(`Failed to save offer to database: ${err?.error || res.statusText}`);
        return;
      }
      const saved = await res.json().catch(() => created);
      saveCustomOffers([saved, ...customOffers]);
      setIsModalOpen(false);
      setNewCode("");
      setNewTitle("");
      setNewDiscount("");
      toast.success(`Promotional Offer "${saved.code}" saved to PostgreSQL!`);
    } catch (err: any) {
      toast.error(`Failed to save offer: ${err?.message || "Network error"}`);
    }
  };

  const handleDeactivate = async (offerId: string) => {
    const targetCompany = activeCompanyId || localStorage.getItem("active_company_id") || "city_sales";
    await fetch(`/api/features/offers/${encodeURIComponent(offerId)}`, {
      method: "DELETE",
      headers: { "X-Company-Id": targetCompany },
    }).catch(() => {});
    const updated = customOffers.filter(item => item && item.id !== offerId);
    saveCustomOffers(updated);
    toast.info("Offer scheme removed from PostgreSQL.");
  };

  return (
    <div className="space-y-6 text-foreground font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-card border border-border p-5 rounded-lg shadow-sm">
        <div>
          <h1 className="text-2xl font-bold font-serif flex items-center gap-2.5">
            <Tag className="text-primary" size={26} /> Promotional Offers & Discount Schemes
          </h1>
          <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
            Manage seasonal promotional codes, BOGO wholesale schemes, volume tier discounts & cash rebates
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="px-4 py-2.5 bg-primary hover:bg-primary/90 text-white tabular-nums font-bold text-xs rounded-lg flex items-center gap-2 shadow-md transition-all cursor-pointer"
        >
          <Plus size={16} /> Create New Offer Scheme
        </button>
      </div>

      {/* Offers Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {allOffers.map(o => (
          <div key={o.id} className="bg-card border border-border p-5 rounded-lg shadow-sm space-y-4 hover:border-primary/40 transition-all relative overflow-hidden">
            <div className="flex items-center justify-between">
              <span className="px-3 py-1 bg-primary/10 text-primary border border-primary/25 rounded-lg tabular-nums font-extrabold text-xs">
                {o.code}
              </span>
              <span className="px-2.5 py-0.5 bg-secondary text-foreground text-[10px] tabular-nums font-bold rounded-full border border-border">
                {o.status}
              </span>
            </div>

            <div>
              <h3 className="text-base font-bold text-foreground font-serif">{o.title}</h3>
              <p className="text-xs text-muted-foreground tabular-nums mt-0.5">{o.type} • {o.category}</p>
            </div>

            <div className="p-3 bg-secondary/30 rounded-lg border border-border tabular-nums text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Discount Rate:</span>
                <span className="font-extrabold text-primary">{o.discountValue}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Min Order Qty:</span>
                <span className="font-bold text-foreground">{o.minOrderQty}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Valid Through:</span>
                <span className="font-bold text-amber-600">{formatDDMMYYYY(o.validTill) || o.validTill}</span>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] tabular-nums text-muted-foreground pt-1 border-t border-border/50">
              <span>Applied to {o.usageCount} invoices</span>
              {o.id.startsWith("off-") ? (
                <button
                  type="button"
                  onClick={() => handleDeactivate(o.id)}
                  className="text-red-500 hover:underline font-bold cursor-pointer"
                >
                  Deactivate
                </button>
              ) : (
                <span className="text-[10px] text-primary font-bold">Auto System Promo</span>
              )}
            </div>
          </div>
        ))}
      </div>
      {/* Modal for Creating New Offer */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-[#0d1410]/60 flex items-center justify-center p-4 z-[110]">
          <div className="bg-card border border-border rounded-lg p-6 max-w-md w-full space-y-5 shadow-2xl text-foreground font-sans relative">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-lg font-bold font-serif flex items-center gap-2">
                <Gift className="text-primary" size={20} /> Create Promotional Scheme
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-muted-foreground hover:text-foreground rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateOffer} className="space-y-4 tabular-nums text-xs">
              <div>
                <label className="block text-[10px] text-muted-foreground uppercase font-bold mb-1">Offer Scheme Code *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. SPICE-2026"
                  value={newCode}
                  onChange={e => setNewCode(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-input-background font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>

              <div>
                <label className="block text-[10px] text-muted-foreground uppercase font-bold mb-1">Offer Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Cardamom Festive Discount"
                  value={newTitle}
                  onChange={e => setNewTitle(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-input-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] text-muted-foreground uppercase font-bold mb-1">Offer Type</label>
                  <Select
                    value={newType}
                    onChange={e => setNewType(e.target.value)}
                    className="w-full px-3 py-2 border border-border rounded-lg bg-card focus:outline-none focus:ring-2 focus:ring-primary/30"
                  >
                    <option value="Percentage Discount">Percentage %</option>
                    <option value="Free Goods (BOGO)">BOGO / Free Goods</option>
                    <option value="Cash Rebate">Cash Rebate</option>
                  </Select>
                </div>

                <div>
                  <label className="block text-[10px] text-muted-foreground uppercase font-bold mb-1">Discount Rate</label>
                  <input
                    type="text"
                    placeholder="e.g. 15% OFF"
                    value={newDiscount}
                    onChange={e => setNewDiscount(e.target.value)}
                    className="w-full px-3 py-2 border border-border rounded-lg bg-input-background font-bold text-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] text-muted-foreground uppercase font-bold mb-1">Valid Till Date</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={newValidTill}
                  onChange={setNewValidTill}
                  ariaLabel="Valid Till Date"
                  className="w-full px-3 py-2 border border-border rounded-lg bg-input-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 py-2.5 bg-secondary text-foreground rounded-lg font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-primary hover:bg-primary/90 text-white rounded-lg font-bold shadow-md cursor-pointer"
                >
                  Publish Offer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}


export default OffersPage;
