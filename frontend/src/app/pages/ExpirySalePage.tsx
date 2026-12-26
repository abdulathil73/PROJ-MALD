import { useState, useMemo } from "react";
import { TrendingDown, Warehouse, SlidersHorizontal, Search, CheckCheck, AlertTriangle, Filter, MessageSquare, Send, ShoppingCart, Percent } from "lucide-react";
import { toast } from "sonner";
import type { Godown, Category, Product, StockEntry } from "../types";
import {
  PRECONFIGURED_COMPANIES, fmt, fmtAmount, formatDDMMYYYY
} from "../utils/appUtils";
import {
  Badge
} from "../components/SharedWidgets";
import { buildViberDirectUrl, copyTextReliably, openViberProtocol } from "../utils/viberDirect";

// ─── Dynamic Expiry Sale & Offers Cockpit ────────────────────────────────────

function ExpirySalePage({
  products = [],
  entries = [],
  setPage,
  onRefresh,
  onLoadClearancePromo
}: {
  products?: Product[];
  entries?: StockEntry[];
  setPage: (p: string) => void;
  onRefresh: () => void;
  onLoadClearancePromo?: (prod: Product, godown: Godown, rate: number, qty: number) => void;
}) {
  const [filterTier, setFilterTier] = useState<"all" | "critical" | "urgent" | "promo">("all");
  const [search, setSearch] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fmt = (val: number) => `MVR ${(val || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  const formatDDMMYYYY = (dStr: string) => {
    if (!dStr) return "N/A";
    const parts = dStr.split("-");
    if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
    return dStr;
  };

  const offerItems = useMemo(() => {
    const today = new Date();
    const items: {
      product: Product;
      entryDate: string;
      expiryDate: string;
      daysRemaining: number;
      godown: Godown;
      stock: number;
      originalPrice: number;
      discountPercent: number;
      offerPrice: number;
      savings: number;
      clearanceValue: number;
      tier: "expired" | "critical" | "urgent" | "promo" | "early";
      badgeText: string;
      badgeColor: string;
    }[] = [];

    (products || []).forEach(p => {
      if (!p || (p.stock || 0) <= 0) return;

      const prodEntries = (entries || []).filter(e => e && e.type === "in" && (e.productId === p.id || e.items?.some(i => i && i.productId === p.id)));
      
      const legacyCodes = new Set("ABCDEFGHIJKLMNOPQR".split(""));
      const godownsWithStock = Object.keys(p.godownStocks || {}).filter(g => !legacyCodes.has(g.toUpperCase()) && (p.godownStocks?.[g] || 0) > 0);
      const targetGodowns = godownsWithStock.length > 0 ? godownsWithStock : (p.godown && !legacyCodes.has(p.godown.toUpperCase()) ? [p.godown] : []);

      targetGodowns.forEach(gdn => {
        const qtyInGodown = p.godownStocks?.[gdn] || Math.ceil((p.stock || 0) / targetGodowns.length);
        if (qtyInGodown <= 0) return;

        const latestEntry = prodEntries.find(e => e && e.godown === gdn) || prodEntries[0];
        const fallbackDate = new Date(Date.now() - 30 * 86400000).toISOString().split("T")[0];
        const entryDateStr = (latestEntry && latestEntry.date) ? latestEntry.date : fallbackDate;

        const expiryDays = p.expiryDays || (p.isPerishable ? 14 : 90);
        const parsedEntryMs = new Date(entryDateStr).getTime();
        const validEntryMs = isNaN(parsedEntryMs) ? (Date.now() - 30 * 86400000) : parsedEntryMs;
        const expDate = new Date(validEntryMs + expiryDays * 86400000);
        const expDateStr = isNaN(expDate.getTime()) ? new Date().toISOString().split("T")[0] : expDate.toISOString().split("T")[0];

        const diffMs = expDate.getTime() - today.getTime();
        const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

        let discountPercent = 0;
        let tier: "expired" | "critical" | "urgent" | "promo" | "early" = "early";
        let badgeText = "STANDARD PRICE";
        let badgeColor = "bg-gray-100 text-gray-700 border-gray-200";

        if (daysRemaining <= 0) {
          tier = "expired";
          discountPercent = 90;
          badgeText = "EXPIRED - DISPOSAL 90%";
          badgeColor = "bg-red-500/10 text-red-600 border-red-500/30 font-bold";
        } else if (daysRemaining <= 7) {
          tier = "critical";
          discountPercent = 50;
          badgeText = "CRITICAL FLASH SALE 50% OFF";
          badgeColor = "bg-red-600 text-white font-bold animate-pulse";
        } else if (daysRemaining <= 15) {
          tier = "urgent";
          discountPercent = 30;
          badgeText = "URGENT CLEARANCE 30% OFF";
          badgeColor = "bg-amber-500 text-white font-bold";
        } else if (daysRemaining <= 30) {
          tier = "promo";
          discountPercent = 20;
          badgeText = "EXPIRY OFFER 20% OFF";
          badgeColor = "bg-indigo-600 text-white font-semibold";
        } else if (daysRemaining <= 60) {
          tier = "early";
          discountPercent = 10;
          badgeText = "FRESHNESS DEAL 10% OFF";
          badgeColor = "bg-emerald-600 text-white font-semibold";
        } else {
          return;
        }

        const offerPrice = Math.max(1, Math.round((p.sellPrice || 0) * (1 - discountPercent / 100)));
        const savings = Math.max(0, (p.sellPrice || 0) - offerPrice);
        const clearanceValue = offerPrice * qtyInGodown;

        items.push({
          product: p,
          entryDate: entryDateStr,
          expiryDate: expDateStr,
          daysRemaining,
          godown: gdn,
          stock: qtyInGodown,
          originalPrice: p.sellPrice || 0,
          discountPercent,
          offerPrice,
          savings,
          clearanceValue,
          tier,
          badgeText,
          badgeColor
        });
      });
    });

    return items.sort((a, b) => a.daysRemaining - b.daysRemaining);
  }, [products, entries]);

  const filteredItems = useMemo(() => {
    return offerItems.filter(item => {
      if (!item || !item.product || (item.stock || 0) <= 0) return false;
      const matchSearch = (item.product.name || "").toLowerCase().includes(search.toLowerCase()) || (item.godown || "").toLowerCase().includes(search.toLowerCase());
      if (!matchSearch) return false;

      if (filterTier === "critical") return item.daysRemaining <= 7;
      if (filterTier === "urgent") return item.daysRemaining <= 15;
      if (filterTier === "promo") return item.daysRemaining <= 30;
      return true;
    });
  }, [offerItems, search, filterTier]);

  const totalDiscountStockVal = filteredItems.reduce((s, i) => s + (i.clearanceValue || 0), 0);
  const totalCustomerSavings = filteredItems.reduce((s, i) => s + (i.savings || 0) * (i.stock || 0), 0);
  const criticalItemsCount = offerItems.filter(i => i.daysRemaining <= 7).length;

  const handleApplyToMasterCatalog = async (item: typeof offerItems[0]) => {
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...item.product,
          sellPrice: item.offerPrice
        })
      });
      if (res.ok) {
        toast.success(`Updated Master Selling Price of ${item.product.name} to MVR ${fmtAmount(item.offerPrice)} (${item.discountPercent}% Expiry Offer)!`);
        onRefresh();
      }
    } catch (e: any) {
      toast.error("Failed to update catalog price");
    }
  };

  const handleCopyWhatsAppNotice = (item: typeof offerItems[0]) => {
    const activeCompName = (PRECONFIGURED_COMPANIES.find(c => c && c.id === (localStorage.getItem("active_company_id") || "fb_evening"))?.name || "F&B Evening Store Pvt Ltd").toUpperCase();
    const msg = `*${activeCompName} - SPECIAL EXPIRY CLEARANCE SALE!* \n\nDear Valued Buyer,\n\nWe are offering a massive *${item.discountPercent}% DISCOUNT* on fresh stock approaching expiry date in Warehouse ${item.godown}:\n\n*Product:* ${item.product.name}\n*Original Price:* MVR ${fmtAmount(item.originalPrice)}/${item.product.unit}\n*SPECIAL OFFER PRICE:* MVR ${fmtAmount(item.offerPrice)}/${item.product.unit} (Save MVR ${fmtAmount(item.savings)}/${item.product.unit}!)\n*Days to Expiry:* ${item.daysRemaining} Days (${formatDDMMYYYY(item.expiryDate)})\n*Available Stock:* ${item.stock} ${item.product.unit}\n\n*Hurry, limited stock remaining! Call or message us to place order now.*`;
    
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(msg);
    }
    setCopiedId(item.product.id + item.godown + "_wa");
    toast.success(`Clearance Offer Notice copied for ${item.product.name}!`);
    setTimeout(() => setCopiedId(null), 3000);
  };

  const handleCopyViberNotice = (item: typeof offerItems[0]) => {
    const activeCompName = (PRECONFIGURED_COMPANIES.find(c => c && c.id === (localStorage.getItem("active_company_id") || "fb_evening"))?.name || "F&B Evening Store Pvt Ltd").toUpperCase();
    const msg = `*VIBER EXPIRY SALE ALERT - ${activeCompName}*\n\n*${item.discountPercent}% OFF CLEARANCE DEAL!*\nProduct: ${item.product.name}\nOffer Price: MVR ${fmtAmount(item.offerPrice)}/${item.product.unit} (Was MVR ${fmtAmount(item.originalPrice)})\nWarehouse: Godown ${item.godown} (${item.stock} ${item.product.unit} in stock)\nExpiry Date: ${formatDDMMYYYY(item.expiryDate)} (${item.daysRemaining} days left)\n\nReply to claim deal!`;

    void copyTextReliably(msg);
    openViberProtocol(buildViberDirectUrl("", msg));
    setCopiedId(item.product.id + item.godown + "_viber");
    toast.success(`Opening Viber with Expiry Offer ready for ${item.product.name} — choose chat & press Enter.`);
    setTimeout(() => setCopiedId(null), 3000);
  };

  return (
    <div className="space-y-6">
      {/* Title Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-border/80 pb-4">
        <div>
          <h1 className="text-3xl font-semibold text-foreground font-serif flex items-center gap-2.5">
            <Percent className="text-amber-500" size={28} /> Dynamic Expiry Sale & Clearance Offers
          </h1>
          <p className="text-xs text-muted-foreground tabular-nums mt-1">
            Automated dynamic discounting engine based on days to expiry date. Prevent inventory waste and boost clearance sales!
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search expiring items..."
              className="pl-9 pr-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>
      </div>

      {/* KPI Cockpit Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border p-4 rounded-lg space-y-1 shadow-sm">
          <div className="text-[10px] tabular-nums uppercase text-muted-foreground font-bold flex items-center justify-between">
            <span>Expiring Stock Items</span>
            <AlertTriangle size={14} className="text-amber-500" />
          </div>
          <div className="text-2xl font-bold font-mono text-foreground">{offerItems.length} Products</div>
          <div className="text-[10px] text-red-500 tabular-nums font-semibold">{criticalItemsCount} Critical (≤7 days)</div>
        </div>

        <div className="bg-card border border-border p-4 rounded-lg space-y-1 shadow-sm">
          <div className="text-[10px] tabular-nums uppercase text-muted-foreground font-bold flex items-center justify-between">
            <span>Clearance Stock Value</span>
            <ShoppingCart size={14} className="text-primary" />
          </div>
          <div className="text-2xl font-bold font-mono text-primary">{fmt(totalDiscountStockVal)}</div>
          <div className="text-[10px] text-muted-foreground tabular-nums">At dynamic offer prices</div>
        </div>

        <div className="bg-card border border-border p-4 rounded-lg space-y-1 shadow-sm">
          <div className="text-[10px] tabular-nums uppercase text-muted-foreground font-bold flex items-center justify-between">
            <span>Total Buyer Savings</span>
            <TrendingDown size={14} className="text-primary" />
          </div>
          <div className="text-2xl font-bold font-mono text-primary">{fmt(totalCustomerSavings)}</div>
          <div className="text-[10px] text-primary tabular-nums">Discount incentives</div>
        </div>

        <div className="bg-card border border-border p-4 rounded-lg space-y-1 shadow-sm">
          <div className="text-[10px] tabular-nums uppercase text-muted-foreground font-bold flex items-center justify-between">
            <span>AI Discount Rule</span>
            <SlidersHorizontal size={14} className="text-primary" />
          </div>
          <div className="text-xs tabular-nums font-bold text-foreground">Dynamic Tiered</div>
          <div className="text-[10px] text-muted-foreground tabular-nums">50% (7d) • 30% (15d) • 20% (30d)</div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-2 border-b border-border pb-2">
        <button
          type="button"
          onClick={() => setFilterTier("all")}
          className={`px-3 py-1.5 rounded-lg text-xs tabular-nums font-bold transition-colors ${filterTier === "all" ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground"}`}
        >
          All Offers ({offerItems.length})
        </button>
        <button
          type="button"
          onClick={() => setFilterTier("critical")}
          className={`px-3 py-1.5 rounded-lg text-xs tabular-nums font-bold transition-colors ${filterTier === "critical" ? "bg-red-600 text-white" : "bg-red-500/10 text-red-600 border border-red-500/20"}`}
        >
          Critical ≤ 7 Days ({offerItems.filter(i => i.daysRemaining <= 7).length})
        </button>
        <button
          type="button"
          onClick={() => setFilterTier("urgent")}
          className={`px-3 py-1.5 rounded-lg text-xs tabular-nums font-bold transition-colors ${filterTier === "urgent" ? "bg-amber-600 text-white" : "bg-amber-500/10 text-amber-600 border border-amber-500/20"}`}
        >
          Urgent ≤ 15 Days ({offerItems.filter(i => i.daysRemaining <= 15).length})
        </button>
        <button
          type="button"
          onClick={() => setFilterTier("promo")}
          className={`px-3 py-1.5 rounded-lg text-xs tabular-nums font-bold transition-colors ${filterTier === "promo" ? "bg-primary text-white" : "bg-primary/10 text-primary border border-border"}`}
        >
          Promo ≤ 30 Days ({offerItems.filter(i => i.daysRemaining <= 30).length})
        </button>
      </div>

      {/* Offers Product Grid */}
      {filteredItems.length === 0 ? (
        <div className="bg-card border border-border p-12 rounded-lg text-center text-muted-foreground space-y-2">
          <SlidersHorizontal size={32} className="mx-auto text-primary opacity-60 animate-pulse" />
          <h3 className="font-semibold text-foreground text-sm">No Expiring Products Match Filter</h3>
          <p className="text-xs tabular-nums">All inventory items are fresh and within standard shelf-life boundaries!</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((item, idx) => (
            <div key={idx} className="bg-card border border-border rounded-lg p-5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-4">
              <div className="space-y-3">
                {/* Header Badge */}
                <div className="flex justify-between items-start gap-2">
                  <span className={`px-2.5 py-1 rounded text-[10px] border tabular-nums ${item.badgeColor}`}>
                    {item.badgeText}
                  </span>
                  <span className="text-xs tabular-nums font-bold px-2 py-0.5 bg-secondary border border-border rounded text-foreground">
                    Godown {item.godown}
                  </span>
                </div>

                {/* Product Title & Stock */}
                <div>
                  <h3 className="font-bold text-foreground text-base font-serif">{item.product.name}</h3>
                  <div className="text-xs text-muted-foreground tabular-nums mt-0.5">
                    Category: <span className="font-semibold text-foreground">{item.product.category}</span> • Stock: <span className="font-bold text-foreground">{item.stock} {item.product.unit}</span>
                  </div>
                </div>

                {/* Expiry Progress Indicator */}
                <div className="p-3 bg-secondary/20 rounded-lg border border-border/50 space-y-1.5 text-xs tabular-nums">
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Expiry Date:</span>
                    <span className="font-bold text-foreground">{formatDDMMYYYY(item.expiryDate)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Days Remaining:</span>
                    <span className={`font-extrabold ${item.daysRemaining <= 7 ? "text-red-600" : item.daysRemaining <= 15 ? "text-amber-600" : "text-primary"}`}>
                      {item.daysRemaining <= 0 ? "EXPIRED TODAY" : `${item.daysRemaining} Days Left`}
                    </span>
                  </div>
                </div>

                {/* Pricing & Discount Calculation */}
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg flex justify-between items-center font-mono">
                  <div>
                    <div className="text-[10px] text-muted-foreground line-through">Standard Price: MVR {fmtAmount(item.originalPrice)}</div>
                    <div className="text-lg font-extrabold text-green-600 dark:text-green-400">
                      MVR {fmtAmount(item.offerPrice)} <span className="text-xs font-normal">/{item.product.unit}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-extrabold text-amber-700 dark:text-amber-400 bg-amber-200 dark:bg-amber-950 px-2 py-0.5 rounded">
                      -{item.discountPercent}% OFF
                    </span>
                    <div className="text-[10px] text-primary font-bold mt-1">Save MVR {fmtAmount(item.savings)}/{item.product.unit}</div>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2 border-t border-border pt-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (onLoadClearancePromo) onLoadClearancePromo(item.product, item.godown, item.offerPrice, item.stock);
                    }}
                    className="py-2 bg-primary hover:bg-primary/90 text-white tabular-nums text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 transition-colors shadow-sm"
                  >
                    <ShoppingCart size={13} /> Push to POS
                  </button>

                  <button
                    type="button"
                    onClick={() => handleApplyToMasterCatalog(item)}
                    className="py-2 bg-primary hover:bg-primary/90 text-white tabular-nums text-[11px] font-bold rounded-lg flex items-center justify-center gap-1 transition-colors shadow-sm"
                  >
                    <Percent size={13} /> Set Catalog Price
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyWhatsAppNotice(item)}
                    className="py-1.5 bg-green-700 hover:bg-green-800 text-white tabular-nums text-[10px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-colors"
                  >
                    {copiedId === item.product.id + item.godown + "_wa" ? <CheckCheck size={12} /> : <Send size={12} />}
                    {copiedId === item.product.id + item.godown + "_wa" ? "Copied!" : "Copy Offer"}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopyViberNotice(item)}
                    className="py-1.5 bg-[#7360f2] hover:bg-[#5e4bd8] text-white tabular-nums text-[10px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-colors"
                  >
                    {copiedId === item.product.id + item.godown + "_viber" ? <CheckCheck size={12} /> : <MessageSquare size={12} />}
                    {copiedId === item.product.id + item.godown + "_viber" ? "Copied!" : "Viber Deal"}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


export default ExpirySalePage;
