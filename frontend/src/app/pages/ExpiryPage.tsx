import { useState, useMemo } from "react";
import { Search, Clock, Filter } from "lucide-react";
import { toast } from "sonner";
import type { Godown, Category, Product } from "../types";
import { formatPackedStock } from "../packingUtils";
import {
  getCompanyGodowns, getExactPurchaseExpiryDate, getDaysRemainingFromExpiry, computeProductGodownBatches, formatDDMMYYYY,
  parseExpiryDateToTimestamp
} from "../utils/appUtils";
import { Select } from "../components/SearchableSelect";

// ─── Expiry & Shelf Life Tracker Page ───────────────────────────────────────
function ExpiryPage({
  products = [],
  entries = [],
  activeCompanyId,
  onRefresh,
  onLoadClearancePromo
}: {
  products?: any[];
  entries?: any[];
  activeCompanyId?: string;
  onRefresh?: () => void;
  onLoadClearancePromo?: (item: any) => void;
}) {
  const [filterGodown, setFilterGodown] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const companyGodowns = useMemo(() => {
    return getCompanyGodowns(activeCompanyId || localStorage.getItem("active_company_id") || "fb_evening");
  }, [activeCompanyId]);

  const expiryItems = useMemo(() => {
    const compEntries = (entries || []).filter(e => {
      if (activeCompanyId && activeCompanyId !== "all" && (e as any).companyId) {
        return (e as any).companyId === activeCompanyId;
      }
      return true;
    });

    const activeProducts = (products || []).filter(p => p && (!activeCompanyId || activeCompanyId === "all" || !(p as any).companyId || (p as any).companyId === activeCompanyId));

    const itemsList: any[] = [];

    activeProducts.forEach(prod => {
      // Compute batches for this product across active company godowns
      const batches = computeProductGodownBatches(prod, compEntries, companyGodowns, [], activeCompanyId);
      if (batches && batches.length > 0) {
        batches.forEach((b, idx) => {
          const rawMfg = new Date(Date.now() - (prod.expiryDays || 30) * 86400000).toISOString().split('T')[0];
          const mfgDate = formatDDMMYYYY(rawMfg) || rawMfg;
          const daysLeft = b.daysRemaining;
          const status = daysLeft <= 30 ? "critical" : daysLeft <= 60 ? "warning" : "safe";
          
          // Formatted packed stock display
          const packedQtyStr = formatPackedStock(b.availableQty, prod.unit || "kg", prod.packingQty, prod.packingUnit);
          
          // Clean batch number
          const cleanCode = (prod.name || "PRD").replace(/[^a-zA-Z0-9]/g, '').substring(0, 3).toUpperCase();
          const gdnCode = (b.godown || "G").replace(/[^a-zA-Z0-9]/g, '').substring(0, 1).toUpperCase();
          const batchNo = `BTC-${cleanCode}-${gdnCode}${100 + idx}`;

          itemsList.push({
            id: `exp-${prod.id}-${b.godown}-${idx}`,
            productId: prod.id,
            batchNo,
            item: prod.name,
            category: prod.category || "General",
            godown: b.godown,
            qty: b.availableQty,
            unit: prod.unit || "kg",
            packedQtyStr,
            mfgDate,
            expDate: b.expiryDate,
            rawExpDate: b.rawExpiryDate,
            daysLeft,
            status,
            pricePerUnit: prod.price || prod.sellPrice || 0
          });
        });
      } else if ((prod.stock || 0) > 0) {
        // Fallback if product has stock in prod.stock
        const gdn = companyGodowns[0] || "Godown A";
        const rawExp = getExactPurchaseExpiryDate(prod.id, gdn, compEntries, prod.expiryDays);
        const daysLeft = getDaysRemainingFromExpiry(rawExp);
        const status = daysLeft <= 30 ? "critical" : daysLeft <= 60 ? "warning" : "safe";
        const rawMfg = new Date(Date.now() - (prod.expiryDays || 30) * 86400000).toISOString().split('T')[0];
        const packedQtyStr = formatPackedStock(prod.stock || 0, prod.unit || "kg", prod.packingQty, prod.packingUnit);
        const cleanCode = (prod.name || "PRD").replace(/[^a-zA-Z0-9]/g, '').substring(0, 3).toUpperCase();
        const batchNo = `BTC-${cleanCode}-A101`;

        itemsList.push({
          id: `exp-${prod.id}-${gdn}-fallback`,
          productId: prod.id,
          batchNo,
          item: prod.name,
          category: prod.category || "General",
          godown: gdn,
          qty: prod.stock || 0,
          unit: prod.unit || "kg",
          packedQtyStr,
          mfgDate: formatDDMMYYYY(rawMfg) || rawMfg,
          expDate: formatDDMMYYYY(rawExp) || rawExp,
          rawExpDate: rawExp,
          daysLeft,
          status,
          pricePerUnit: prod.price || prod.sellPrice || 0
        });
      }
    });

    return itemsList
      .filter(b => {
        const matchesGodown = filterGodown === "all" || b.godown === filterGodown;
        const matchesSearch = b.item.toLowerCase().includes(searchQuery.toLowerCase()) || b.batchNo.toLowerCase().includes(searchQuery.toLowerCase());
        const hasStock = (b.qty || 0) > 0;
        return matchesGodown && matchesSearch && hasStock;
      })
      // Earliest expiry first. Batches without a valid expiry date go last; same date → product name A→Z.
      .sort((a, b) => {
        const tA = parseExpiryDateToTimestamp(a.rawExpDate || a.expDate);
        const tB = parseExpiryDateToTimestamp(b.rawExpDate || b.expDate);
        if (tA !== tB) {
          if (tA === Infinity) return 1;
          if (tB === Infinity) return -1;
          return tA - tB;
        }
        return String(a.item || "").localeCompare(String(b.item || ""), undefined, { numeric: true, sensitivity: "base" });
      });
  }, [products, entries, activeCompanyId, companyGodowns, filterGodown, searchQuery]);

  const criticalCount = expiryItems.filter(i => i.status === "critical").length;
  const warningCount = expiryItems.filter(i => i.status === "warning").length;
  const safeCount = expiryItems.filter(i => i.status === "safe").length;

  return (
    <div className="space-y-6 text-foreground font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-card border border-border p-5 rounded-lg shadow-sm">
        <div>
          <h1 className="text-2xl font-bold font-serif flex items-center gap-2.5">
            <Clock className="text-amber-600" size={26} /> Batch Expiry & Shelf Life Tracker
          </h1>
          <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
            Monitor product expiration dates, FIFO batch rotation, near-expiry alerts & clearance discounts
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="px-3 py-1 bg-amber-500/10 border border-amber-500/30 text-amber-600 tabular-nums font-bold text-xs rounded-lg">
            Realtime Expiry Sensor Active
          </span>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-lg space-y-1">
          <div className="text-xs font-semibold text-red-700 dark:text-red-400">Critical (&lt; 30 Days Expiry)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400">{criticalCount} Batches</div>
          <div className="text-xs text-muted-foreground">Action required immediately</div>
        </div>

        <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-lg space-y-1">
          <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">Warning (30-60 Days)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-800 dark:text-amber-300">{warningCount} Batches</div>
          <div className="text-xs text-muted-foreground">Monitor FIFO stock movement</div>
        </div>

        <div className="p-4 bg-primary/10 border border-primary/25 rounded-lg space-y-1">
          <div className="text-xs font-semibold text-primary">Safe Shelf Life (&gt; 60 Days)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-primary">{safeCount} Batches</div>
          <div className="text-xs text-muted-foreground">Optimal quality guaranteed</div>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between bg-card border border-border p-4 rounded-lg">
        <div className="relative w-full sm:w-80">
          <Search size={16} className="absolute left-3 top-3 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search by batch # or product name..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs border border-border rounded-lg bg-input-background tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
          <label className="text-xs tabular-nums text-muted-foreground font-bold whitespace-nowrap shrink-0">Filter Godown:</label>
          <Select
            value={filterGodown}
            onChange={e => setFilterGodown(e.target.value)}
            className="flex-1 sm:flex-initial min-w-0 px-3 py-2 text-xs border border-border rounded-lg bg-card tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
          >
            <option value="all">All Godowns ({companyGodowns.length})</option>
            {companyGodowns.map(g => (
              <option key={g} value={g}>{g}</option>
            ))}
          </Select>
        </div>
      </div>

      {/* Expiry Register Table */}
      <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
        <div className="overflow-x-auto overscroll-x-contain">
        <table className="w-full min-w-[680px] text-left text-xs tabular-nums">
          <thead className="bg-secondary/40 border-b border-border text-[10px] uppercase text-muted-foreground font-bold">
            <tr>
              <th className="p-3">Batch Number</th>
              <th className="p-3">Product Item & Category</th>
              <th className="p-3">Godown Hub</th>
              <th className="p-3 text-right">Available Qty</th>
              <th className="p-3 text-center">Mfg Date</th>
              <th className="p-3 text-center">Expiry Date</th>
              <th className="p-3 text-center">Shelf Life Status</th>
              <th className="p-3 text-center">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {expiryItems.map(b => (
              <tr key={b.id} className="hover:bg-secondary/20 transition-colors">
                <td className="p-3 font-bold text-foreground">{b.batchNo}</td>
                <td className="p-3">
                  <div className="font-bold text-foreground">{b.item}</div>
                  <div className="text-[10px] text-muted-foreground">{b.category}</div>
                </td>
                <td className="p-3">
                  <span className="px-2 py-0.5 bg-secondary rounded border border-border text-[10px] font-bold">
                    {b.godown}
                  </span>
                </td>
                <td className="p-3 text-right font-extrabold text-foreground">
                  {b.packedQtyStr || `${b.qty} ${b.unit}`}
                </td>
                <td className="p-3 text-center text-muted-foreground">{b.mfgDate}</td>
                <td className="p-3 text-center font-bold text-foreground">{b.expDate}</td>
                <td className="p-3 text-center">
                  <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                    b.status === "critical"
                      ? "bg-red-500/10 text-red-600 border-red-500/30"
                      : b.status === "warning"
                      ? "bg-amber-500/10 text-amber-600 border-amber-500/30"
                      : "bg-primary/10 text-primary border-primary/25"
                  }`}>
                    {typeof b.daysLeft !== "number" || Number.isNaN(b.daysLeft)
                      ? "No expiry date"
                      : b.daysLeft < 0
                      ? `Expired ${-b.daysLeft} day${b.daysLeft === -1 ? "" : "s"} ago`
                      : b.daysLeft === 0
                      ? "Expires today"
                      : `${b.daysLeft} Day${b.daysLeft === 1 ? "" : "s"} Left`}
                  </span>
                </td>
                <td className="p-3 text-center">
                  {b.status === "critical" ? (
                    <button
                      type="button"
                      onClick={() => {
                        toast.success(`Discount offer applied to ${b.item} (${b.batchNo})!`);
                        if (onLoadClearancePromo) onLoadClearancePromo(b);
                      }}
                      className="px-3 py-1 bg-red-600 hover:bg-red-700 text-white rounded-lg text-[10px] font-bold shadow-sm transition-all cursor-pointer"
                    >
                      Apply 20% Offer
                    </button>
                  ) : (
                    <span className="text-[10px] text-muted-foreground">Normal FIFO</span>
                  )}
                </td>
              </tr>
            ))}
            {expiryItems.length === 0 && (
              <tr>
                <td colSpan={8} className="p-6 text-center text-muted-foreground tabular-nums text-xs">
                  No active stock batches found for selected filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}


export default ExpiryPage;
