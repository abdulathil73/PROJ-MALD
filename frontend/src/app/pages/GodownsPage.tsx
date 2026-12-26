import React, { useState, useEffect, useMemo } from "react";
import {
  Warehouse, Search, Plus, LayoutGrid, X, PlusCircle, Trash2, Layers, Boxes
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Product, Analytics } from "../types";
import {
  PRECONFIGURED_COMPANIES, getCompanyGodowns, CATEGORY_COLORS
} from "../utils/appUtils";
import { computeStockByPackingTypes, formatStockQty } from "../packingUtils";
import {
  Badge
} from "../components/SharedWidgets";
import { useDraftRestoredNotice, useDraftState } from "../utils/useDraftState";
import { Select } from "../components/SearchableSelect";

// ─── Godowns Overview Page ───────────────────────────────────────────────────

function GodownsPage({ products, analytics, activeCompanyId = "fb_evening" }: { products: Product[]; analytics: Analytics | null; activeCompanyId?: string }) {
  // State preserver: unsaved form fields survive page switches and refreshes (see utils/useDraftState).
  const __draftScope = "godowns.create";
  useDraftRestoredNotice(__draftScope, "godown form");
  const activeCompany = useMemo(() => {
    return PRECONFIGURED_COMPANIES.find(c => c && c.id === activeCompanyId) || PRECONFIGURED_COMPANIES[0];
  }, [activeCompanyId]);

  const [godownsTick, setGodownsTick] = useState(0);

  useEffect(() => {
    const handleUpdate = () => setGodownsTick(prev => prev + 1);
    window.addEventListener("godowns_updated", handleUpdate);
    window.addEventListener("storage", handleUpdate);
    return () => {
      window.removeEventListener("godowns_updated", handleUpdate);
      window.removeEventListener("storage", handleUpdate);
    };
  }, []);

  const godownsList = useMemo(() => {
    return getCompanyGodowns(activeCompanyId);
  }, [activeCompanyId, activeCompany, godownsTick]);

  const [activeViewMode, setActiveViewMode] = useState<"grid" | "focus" | "matrix">("grid");
  const [activeGodown, setActiveGodown] = useState<string>(() => godownsList[0] || "");

  useEffect(() => {
    if (!godownsList.includes(activeGodown)) {
      setActiveGodown(godownsList[0] || "");
    }
  }, [godownsList, activeGodown]);

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // New Godown Form State
  const [godownCode, setGodownCode] = useDraftState(`${__draftScope}.godownCode`, "");
  const [godownName, setGodownName] = useDraftState(`${__draftScope}.godownName`, "");
  const [climateCategory, setClimateCategory] = useDraftState(`${__draftScope}.climateCategory`, "Ambient Dry Storage (20-25°C)");
  const [maxCapacity, setMaxCapacity] = useDraftState(`${__draftScope}.maxCapacity`, "");
  const [locationAddress, setLocationAddress] = useDraftState(`${__draftScope}.locationAddress`, "");

  // Sync godowns from PostgreSQL (/api/master/godowns) on company switch
  useEffect(() => {
    if (!activeCompanyId || activeCompanyId === "all") return;
    let cancelled = false;
    fetch("/api/master/godowns", { headers: { "X-Company-Id": activeCompanyId } })
      .then((r) => (r.ok ? r.json() : null))
      .then((rows) => {
        if (cancelled || !Array.isArray(rows) || rows.length === 0) return;
        const codes = rows.map((g: any) => String(g.code || "").trim().toUpperCase()).filter(Boolean);
        localStorage.setItem(`company_${activeCompanyId}_godowns_list`, JSON.stringify(codes));
        localStorage.setItem(`company_${activeCompanyId}_master_godowns`, JSON.stringify(rows));
        const meta: Record<string, any> = {};
        rows.forEach((g: any) => {
          const code = String(g.code || "").trim().toUpperCase();
          if (code) {
            meta[code] = {
              name: g.name || `Godown ${code}`,
              code,
              climate: g.temperature || "Ambient Dry Storage (20-25°C)",
              capacity: g.capacityKg ? `${g.capacityKg} Units` : "Standard Storage",
              manager: g.managerName || "Warehouse Staff",
              address: g.location || "",
            };
          }
        });
        localStorage.setItem(`company_${activeCompanyId}_godowns_metadata`, JSON.stringify(meta));
        window.dispatchEvent(new Event("godowns_updated"));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activeCompanyId]);

  const handleDeleteGodown = async (code: string) => {
    if (!window.confirm(`Are you sure you want to permanently delete Godown "${code}"?`)) {
      return;
    }

    await fetch(`/api/master/godowns/${encodeURIComponent(code)}`, {
      method: "DELETE",
      headers: { "X-Company-Id": activeCompanyId },
    }).catch(() => {});

    const newList = godownsList.filter(g => g !== code);
    localStorage.setItem(`company_${activeCompanyId}_godowns_list`, JSON.stringify(newList));

    const metaKey = `company_${activeCompanyId}_godowns_metadata`;
    try {
      const storedDetails = JSON.parse(localStorage.getItem(metaKey) || "{}");
      delete storedDetails[code];
      localStorage.setItem(metaKey, JSON.stringify(storedDetails));
    } catch (e) {}

    const masterKey = `company_${activeCompanyId}_master_godowns`;
    try {
      const s = localStorage.getItem(masterKey);
      if (s) {
        const currentMaster = JSON.parse(s);
        const filteredMaster = currentMaster.filter((g: any) => (g.code || g.name || g.id).toUpperCase() !== code.toUpperCase());
        localStorage.setItem(masterKey, JSON.stringify(filteredMaster));
      }
    } catch (e) {}

    try {
      const rootS = localStorage.getItem("master_godowns");
      if (rootS) {
        const rootMaster = JSON.parse(rootS);
        const filteredRoot = rootMaster.filter((g: any) => (g.code || g.name || g.id).toUpperCase() !== code.toUpperCase());
        localStorage.setItem("master_godowns", JSON.stringify(filteredRoot));
      }
    } catch (e) {}

    if (activeGodown === code) {
      setActiveGodown(newList[0] || "");
    }

    window.dispatchEvent(new Event("godowns_updated"));
    toast.success(`Godown "${code}" removed.`);
  };

  // Helper for climate label
  const getGodownClimateLabel = (g: string) => {
    const stored = localStorage.getItem(`company_${activeCompanyId}_godowns_metadata`);
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (parsed[g]?.climate) return parsed[g].climate;
      } catch (e) {}
    }
    if (["1", "2", "A", "B"].includes(g)) return "Ambient Dry Storage (20-25°C)";
    if (["3", "4", "C", "D"].includes(g)) return "Cold Storage (2-8°C)";
    return "Dehumidified Cargo Vault (<50% RH)";
  };

  // Global Keyboard Shortcut: Ctrl + C (or Cmd + C) to trigger Godown Creation Modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key.toLowerCase() === "c" || e.code === "KeyC")) {
        const activeEl = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
        const hasInputSelection =
          (activeEl?.tagName === "INPUT" || activeEl?.tagName === "TEXTAREA") &&
          typeof activeEl.selectionStart === "number" &&
          typeof activeEl.selectionEnd === "number" &&
          activeEl.selectionStart !== activeEl.selectionEnd;
        const selection = window.getSelection()?.toString();
        if (!selection && !hasInputSelection) {
          e.preventDefault();
          setIsCreateModalOpen(true);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleCreateGodown = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = godownCode.trim().toUpperCase();
    if (!code) {
      toast.error("Please enter a godown code or designation.");
      return;
    }
    if (godownsList.includes(code)) {
      toast.error(`Godown "${code}" already exists in the warehouse layout.`);
      return;
    }

    const payload = {
      id: "gdn_" + Date.now(),
      code,
      name: godownName.trim() || `Godown ${code}`,
      location: locationAddress.trim() || activeCompany.address || "Warehouse Compound",
      temperature: climateCategory,
      capacityKg: Number(maxCapacity || 0),
      managerName: "Warehouse Staff",
      status: "Active",
      notes: "",
    };

    try {
      const res = await fetch("/api/master/godowns", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(`Failed to save godown to database: ${err?.error || res.statusText}`);
        return;
      }
    } catch (err: any) {
      toast.error(`Failed to save godown: ${err?.message || "Network error"}`);
      return;
    }

    const newList = [...godownsList, code];
    localStorage.setItem(`company_${activeCompanyId}_godowns_list`, JSON.stringify(newList));

    const storedDetails = JSON.parse(localStorage.getItem(`company_${activeCompanyId}_godowns_metadata`) || "{}");
    storedDetails[code] = {
      name: godownName.trim() || `Godown ${code}`,
      climate: climateCategory,
      capacity: maxCapacity ? `${maxCapacity} Units` : "Standard Storage",
      address: locationAddress.trim() || activeCompany.address || "Warehouse Compound"
    };
    localStorage.setItem(`company_${activeCompanyId}_godowns_metadata`, JSON.stringify(storedDetails));

    const masterKey = `company_${activeCompanyId}_master_godowns`;
    let currentMaster: any[] = [];
    try {
      const s = localStorage.getItem(masterKey) || localStorage.getItem("master_godowns");
      if (s) currentMaster = JSON.parse(s);
    } catch (e) {}

    if (!currentMaster.some(g => (g.code || "").toUpperCase() === code)) {
      currentMaster.push({
        id: "gdn_" + Date.now(),
        code: code,
        name: godownName.trim() || `Godown ${code}`,
        capacityTons: maxCapacity || 100,
        climateControl: climateCategory,
        address: locationAddress.trim() || activeCompany.address || "Warehouse Compound"
      });
      localStorage.setItem(masterKey, JSON.stringify(currentMaster));
      localStorage.setItem("master_godowns", JSON.stringify(currentMaster));
    }
    window.dispatchEvent(new Event("godowns_updated"));

    setActiveGodown(code);
    toast.success(`Godown "${code}" created for ${activeCompany.name}.`);

    setGodownCode("");
    setGodownName("");
    setMaxCapacity("");
    setLocationAddress("");
    setIsCreateModalOpen(false);
  };

  const godownStats = useMemo(() => {
    if (!analytics) return [];
    return analytics.godownStats;
  }, [analytics]);

  // Comprehensive breakdown for all godowns
  const allGodownsData = useMemo(() => {
    return godownsList.map(g => {
      const storedItems = products.map(p => {
        const qty = p.godownStocks?.[g as Godown] || 0;
        return { product: p, qty };
      }).filter(item => {
        if (item.qty <= 0) return false;
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase().trim();
        return item.product.name.toLowerCase().includes(q) || item.product.category.toLowerCase().includes(q);
      });
      const totalQty = storedItems.reduce((acc, curr) => acc + curr.qty, 0);
      const totalValue = storedItems.reduce((acc, curr) => acc + (curr.qty * (curr.product.sellPrice || 0)), 0);

      return {
        godown: g,
        climate: getGodownClimateLabel(g),
        items: storedItems,
        totalQty,
        totalValue,
        uniqueProductsCount: storedItems.length,
      };
    });
  }, [godownsList, products, searchQuery, activeCompanyId]);

  // Overall totals across all godowns
  const totalsSummary = useMemo(() => {
    let grandQty = 0;
    let grandValue = 0;
    let occupiedGodowns = 0;

    allGodownsData.forEach(gData => {
      grandQty += gData.totalQty;
      grandValue += gData.totalValue;
      if (gData.totalQty > 0) occupiedGodowns++;
    });

    return {
      grandQty,
      grandValue,
      totalGodowns: godownsList.length,
      occupiedGodowns,
      emptyGodowns: godownsList.length - occupiedGodowns
    };
  }, [allGodownsData, godownsList]);

  // Active single godown focus items
  const activeProducts = useMemo(() => {
    return products.map(p => {
      const current = p.godownStocks?.[activeGodown as Godown] || 0;
      return { ...p, current };
    }).filter(p => p.current > 0);
  }, [products, activeGodown]);

  const currentActiveStats = godownStats.find(gs => gs.godown === activeGodown);

  // Compute packing type quantities for a product's base stock in a godown
  const getPackingBreakdownForGodown = (qty: number, product: Product) => {
    const unitLower = String(product.unit || "units").trim().toLowerCase();
    const all = computeStockByPackingTypes(qty, product);
    // Keep all configured packing types; only hide the synthetic fallback when it is literally the same as base unit
    const hasConfiguredPackings =
      (Array.isArray(product.packingTypes) && product.packingTypes.some((pt) => String(pt || "").trim())) ||
      Boolean(product.packingType && String(product.packingType).trim());
    if (!hasConfiguredPackings) {
      return all.filter(
        (b) => Math.abs(b.multiplier - 1) > 1e-6 || b.packingType.trim().toLowerCase() !== unitLower
      );
    }
    return all;
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h1 className="text-lg font-semibold tracking-[-0.015em] text-foreground flex items-center gap-2">
            <Warehouse className="text-primary" size={18} /> Godown locations ({godownsList.length} active)
          </h1>
          <p className="text-muted-foreground text-xs mt-0.5">
            {activeCompany.name} warehouse manifest ({godownsList.join(", ") || "None"}). Press <kbd className="bg-secondary px-1.5 py-0.5 rounded border border-border text-[11px] text-foreground">Ctrl + C</kbd> to register a godown.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Switchers */}
          <div className="bg-secondary p-1 rounded-md border border-border flex items-center gap-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setActiveViewMode("grid")}
              className={`px-2.5 py-1.5 rounded flex items-center gap-1.5 transition-colors ${
                activeViewMode === "grid" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <LayoutGrid size={14} /> Godowns grid ({godownsList.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveViewMode("matrix")}
              className={`px-2.5 py-1.5 rounded flex items-center gap-1.5 transition-colors ${
                activeViewMode === "matrix" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Boxes size={14} /> Stock matrix
            </button>
            <button
              type="button"
              onClick={() => setActiveViewMode("focus")}
              className={`px-2.5 py-1.5 rounded flex items-center gap-1.5 transition-colors ${
                activeViewMode === "focus" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Layers size={14} /> Single inspector
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsCreateModalOpen(true)}
            className="px-3.5 py-2 bg-primary text-primary-foreground hover:opacity-95 font-medium text-xs rounded-md transition-opacity flex items-center gap-1.5"
            title="Create new godown (Shortcut: Ctrl + C)"
          >
            <Plus size={15} /> New godown <kbd className="text-[11px] opacity-85 border border-primary-foreground/30 px-1 py-0.2 rounded">Ctrl+C</kbd>
          </button>
        </div>
      </div>

      {/* KPI Stats Summary Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Warehouses monitored</span>
          <div className="text-[22px] leading-tight font-semibold tabular-nums tracking-[-0.02em] text-foreground">{totalsSummary.totalGodowns} godowns</div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
            <span className="text-primary font-medium">{totalsSummary.occupiedGodowns} occupied</span>
            <span className="border-l border-border pl-2">{totalsSummary.emptyGodowns} empty</span>
          </div>
        </div>

        <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Total units stored</span>
          <div className="text-[22px] leading-tight font-semibold tabular-nums tracking-[-0.02em] text-foreground">{formatStockQty(totalsSummary.grandQty)} units</div>
          <span className="text-xs text-muted-foreground block">Consolidated physical inventory</span>
        </div>

        <div className="bg-card border border-border p-3.5 rounded-lg space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Total stock selling value</span>
          <div className="text-[22px] leading-tight font-semibold tabular-nums tracking-[-0.02em] text-primary">
            MVR {totalsSummary.grandValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}
          </div>
          <span className="text-xs text-muted-foreground block">Estimated catalog selling value</span>
        </div>

        <div className="bg-card border border-border p-3.5 rounded-lg flex flex-col justify-center space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
            <Search size={13} /> Filter across {godownsList.length} godowns
          </label>
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search product or category..."
              className="w-full px-3 py-1.5 pr-7 border border-border rounded-md bg-input-background text-foreground text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* GODOWN NAVIGATION RIBBON */}
      <div className="bg-card border border-border p-3 rounded-lg space-y-2">
        <div className="flex justify-between items-center text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Quick godown selector ({godownsList.length})</span>
          <span>Select a godown code to focus its manifest</span>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 md:grid-cols-9 lg:grid-cols-12 gap-2">
          {godownsList.map(g => {
            const gData = allGodownsData.find(d => d.godown === g);
            const currentQty = gData?.totalQty || 0;
            const isCurrentActive = activeGodown === g;

            return (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setActiveGodown(g);
                  if (activeViewMode === "matrix") setActiveViewMode("grid");
                }}
                className={`p-2 rounded-md border text-center transition-colors ${
                  isCurrentActive
                    ? "border-primary bg-primary text-primary-foreground font-semibold"
                    : currentQty > 0
                      ? "border-primary/30 bg-primary/5 text-foreground font-medium hover:bg-primary/10"
                      : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-secondary/50"
                }`}
              >
                <div className="text-xs font-semibold">{g}</div>
                <div className="text-[11px] truncate tabular-nums mt-0.5 opacity-85">
                  {currentQty > 0 ? `${formatStockQty(currentQty)}` : "0"}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* VIEW MODE 1: ALL GODOWNS GRID OVERVIEW */}
      {activeViewMode === "grid" && (
        <div className="space-y-3">
          <div className="flex justify-between items-center border-b border-border pb-2">
            <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Boxes size={16} className="text-primary" /> Warehouse storage manifest ({godownsList.length} dedicated vaults)
            </h2>
            <span className="text-xs text-muted-foreground">
              Stored balances for active company godowns
            </span>
          </div>

          {allGodownsData.length === 0 ? (
            <div className="bg-card border border-border rounded-lg p-10 text-center space-y-3">
              <Warehouse size={32} className="mx-auto text-muted-foreground/50" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-foreground">No godowns configured for this company</h3>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  Register a warehouse godown code using the button below or press Ctrl+C so inward purchase bills can allocate stock.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(true)}
                className="px-3.5 py-2 bg-primary text-primary-foreground hover:opacity-95 font-medium text-xs rounded-md transition-opacity inline-flex items-center gap-1.5"
              >
                <PlusCircle size={14} /> Register godown
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {allGodownsData.map(gData => {
                const { godown: g, climate, items, totalQty, totalValue, uniqueProductsCount } = gData;
                const isSelected = activeGodown === g;

                return (
                  <div
                    key={g}
                    onClick={() => setActiveGodown(g)}
                    className={`bg-card border rounded-lg p-4 transition-colors flex flex-col justify-between space-y-3 cursor-pointer ${
                      isSelected ? "border-primary ring-1 ring-primary/30" : "border-border hover:border-primary/40"
                    }`}
                  >
                    <div className="space-y-3">
                      {/* Card Top Banner */}
                      <div className="flex justify-between items-start border-b border-border/70 pb-2.5">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-base text-foreground">Godown {g}</span>
                            <span className={`text-[11px] font-medium tabular-nums px-2 py-0.5 rounded border ${
                              totalQty > 0 ? "bg-primary/10 text-primary border-primary/25" : "bg-secondary text-muted-foreground border-border"
                            }`}>
                              {totalQty > 0 ? `${formatStockQty(totalQty)} units` : "Empty"}
                            </span>
                          </div>
                          <span className="text-xs text-muted-foreground block mt-0.5">
                            {climate}
                          </span>
                        </div>

                        <div className="text-right tabular-nums">
                          <span className="text-xs font-semibold text-primary block">
                            MVR {totalValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {uniqueProductsCount} product{uniqueProductsCount === 1 ? "" : "s"}
                          </span>
                        </div>
                      </div>

                      {/* Products List inside this Godown */}
                      <div className="space-y-1.5 min-h-[140px] max-h-[220px] overflow-y-auto pr-1">
                        {items.length === 0 ? (
                          <div className="h-32 flex flex-col justify-center items-center text-center text-muted-foreground border border-dashed border-border rounded-md p-4">
                            <Warehouse size={20} className="opacity-40 mb-1.5" />
                            <span className="text-xs font-medium text-foreground">Godown {g} has no allocated stock</span>
                            <span className="text-[11px] text-muted-foreground mt-0.5">Post a purchase entry or stock transfer to allocate units here</span>
                          </div>
                        ) : (
                          items.map(({ product: p, qty }) => {
                            const packingBreakdown = getPackingBreakdownForGodown(qty, p);
                            return (
                              <div
                                key={p.id}
                                className="p-2 bg-secondary/30 hover:bg-secondary/55 border border-border/60 rounded-md flex justify-between items-start gap-2 transition-colors text-xs"
                              >
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-center gap-1.5 truncate">
                                    <span className="font-medium text-foreground truncate">{p.name}</span>
                                    <Badge label={p.category} color={CATEGORY_COLORS[p.category]} />
                                  </div>
                                  {packingBreakdown.length > 0 && (
                                    <div className="flex flex-wrap gap-1">
                                      {packingBreakdown.map((b) => (
                                        <span
                                          key={b.packingType}
                                          className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-mono bg-primary/10 text-foreground border border-primary/25"
                                          title={`${b.formattedQty} × ${b.packingType} (= ${formatStockQty(qty)} ${p.unit || "units"})`}
                                        >
                                          <span className="text-muted-foreground font-semibold">{b.packingType}:</span>
                                          <span className="font-bold text-primary">{b.formattedQty}</span>
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>

                                <div className="text-right tabular-nums flex-shrink-0">
                                  <span className="font-semibold text-foreground text-xs block">
                                    {formatStockQty(qty)} {p.unit}
                                  </span>
                                  <span className="text-[11px] text-muted-foreground">
                                    MVR {(qty * (p.sellPrice || 0)).toLocaleString("en-US")}
                                  </span>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* Card Footer Actions */}
                    <div className="pt-2.5 border-t border-border/70 flex justify-between items-center text-xs">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveGodown(g);
                          setActiveViewMode("focus");
                        }}
                        className="text-primary hover:underline font-medium text-xs flex items-center gap-1"
                      >
                        <Layers size={13} /> Inspect allocation
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteGodown(g);
                          }}
                          className="p-1 hover:bg-destructive/10 text-destructive rounded transition-colors"
                          title={`Delete Godown ${g}`}
                        >
                          <Trash2 size={13} />
                        </button>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {totalQty > 0 ? `${uniqueProductsCount} SKUs` : "0 stock"}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VIEW MODE 2: SINGLE GODOWN FOCUS INSPECTOR */}
      {activeViewMode === "focus" && (
        <div className="bg-card rounded-lg border border-border p-4 space-y-4">
          <div className="flex flex-col sm:flex-row justify-between sm:items-center border-b border-border pb-3 gap-2">
            <div>
              <h3 className="font-semibold text-base text-foreground">
                Stock allocations in Godown {activeGodown}
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Climate specification: <strong className="text-foreground font-medium">{getGodownClimateLabel(activeGodown)}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveViewMode("grid")}
              className="px-3 py-1.5 bg-card hover:bg-secondary border border-border rounded-md text-xs font-medium text-foreground self-start sm:self-auto"
            >
              Return to godowns grid
            </button>
          </div>

          {activeProducts.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground text-xs space-y-1.5">
              <Warehouse size={28} className="mx-auto opacity-40 mb-1.5" />
              <p className="font-semibold text-foreground text-sm">Godown {activeGodown} currently holds zero units</p>
              <p>Record an inward purchase bill or physical stock adjustment targeting Godown {activeGodown} to populate this view.</p>
            </div>
          ) : (
            <div className="divide-y divide-border/70">
              {activeProducts.map(p => {
                const totalGodownStock = currentActiveStats?.current || 1;
                const pctOfGodown = Math.round((p.current / totalGodownStock) * 100);
                const packingBreakdown = getPackingBreakdownForGodown(p.current, p);
                return (
                  <div key={p.id} className="py-3 flex items-center gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="font-medium text-sm text-foreground">{p.name}</span>
                        <Badge label={p.category} color={CATEGORY_COLORS[p.category]} />
                        {p.isPerishable && (
                          <span className="text-[11px] text-destructive bg-destructive/10 px-1.5 py-0.5 rounded border border-destructive/25 font-medium">
                            Perishable
                          </span>
                        )}
                      </div>
                      <div className="w-full bg-secondary rounded h-1.5 overflow-hidden">
                        <div
                          className="h-full rounded transition-all"
                          style={{ width: `${pctOfGodown}%`, background: CATEGORY_COLORS[p.category] || "#1F543D" }}
                        />
                      </div>
                      {packingBreakdown.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {packingBreakdown.map((b) => (
                            <span
                              key={b.packingType}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono bg-primary/10 text-foreground border border-primary/25"
                            >
                              <span className="text-muted-foreground font-semibold">{b.packingType}:</span>
                              <span className="font-bold text-primary">{b.formattedQty}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="text-right flex-shrink-0 tabular-nums">
                      <div className="text-sm font-semibold text-foreground">{formatStockQty(p.current)} {p.unit}</div>
                      <div className="text-xs text-muted-foreground">{pctOfGodown}% of godown units</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VIEW MODE 3: PRODUCTS X GODOWNS CROSS-TABULATION MATRIX TABLE */}
      {activeViewMode === "matrix" && (
        <div className="bg-card rounded-lg border border-border overflow-hidden space-y-3 p-4">
          <div className="flex flex-col sm:flex-row justify-between sm:items-center border-b border-border pb-3 gap-2">
            <div>
              <h3 className="font-semibold text-sm text-foreground flex items-center gap-2">
                <Boxes size={16} className="text-primary" /> Product by godown stock matrix ({godownsList.length} godowns)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Cross-tabulation of unit balances for each catalog SKU across active godowns
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveViewMode("grid")}
              className="px-3 py-1.5 bg-card hover:bg-secondary border border-border rounded-md text-xs font-medium text-foreground"
            >
              Return to godowns grid
            </button>
          </div>

          <div className="overflow-x-auto border border-border rounded-lg">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-secondary/60 border-b border-border text-xs font-medium text-muted-foreground">
                  <th className="px-3.5 py-2.5 min-w-[160px] sticky left-0 bg-secondary z-10 border-r border-border">Product name</th>
                  <th className="px-3.5 py-2.5">Category</th>
                  <th className="px-3.5 py-2.5 text-right">Total stock</th>
                  {godownsList.map(g => (
                    <th key={g} className="px-2.5 py-2.5 text-center min-w-[56px] border-l border-border/60">
                      Gdn {g}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {products.length === 0 ? (
                  <tr>
                    <td colSpan={3 + godownsList.length} className="p-8 text-center text-muted-foreground">
                      No catalog items registered for this company branch. Open Inventory and click Add product to begin tracking godown balances.
                    </td>
                  </tr>
                ) : (
                  products.filter(p => {
                    if (!searchQuery.trim()) return true;
                    const q = searchQuery.toLowerCase().trim();
                    return p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
                  }).map((p, idx) => {
                    const totalQty = Number(p?.stock || 0);

                    return (
                      <tr key={p.id || idx} className="hover:bg-secondary/40 transition-colors">
                        <td className="px-3.5 py-2.5 font-medium text-foreground sticky left-0 bg-card border-r border-border z-10">
                          {p.name}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <Badge label={p.category} color={CATEGORY_COLORS[p.category]} />
                        </td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums font-semibold text-primary align-top">
                          <div>{formatStockQty(totalQty)} {p.unit}</div>
                          {totalQty > 0 && (() => {
                            const totalPackings = getPackingBreakdownForGodown(totalQty, p);
                            if (totalPackings.length === 0) return null;
                            return (
                              <div className="flex flex-wrap justify-end gap-1 mt-1">
                                {totalPackings.map((b) => (
                                  <span
                                    key={b.packingType}
                                    className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[10px] font-mono bg-primary/10 text-foreground border border-primary/25 font-normal"
                                  >
                                    <span className="text-muted-foreground">{b.packingType}:</span>
                                    <span className="font-bold text-primary">{b.formattedQty}</span>
                                  </span>
                                ))}
                              </div>
                            );
                          })()}
                        </td>

                        {godownsList.map(g => {
                          const val = p.godownStocks?.[g as Godown] || 0;
                          const cellPackings = val > 0 ? getPackingBreakdownForGodown(val, p) : [];
                          return (
                            <td
                              key={g}
                              className={`px-2.5 py-2.5 text-center border-l border-border/50 tabular-nums font-medium align-top ${
                                val > 0 ? "bg-primary/10 text-primary font-semibold" : "text-muted-foreground/40"
                              }`}
                            >
                              {val > 0 ? (
                                <div className="space-y-0.5">
                                  <div>{formatStockQty(val)} {p.unit}</div>
                                  {cellPackings.length > 0 && (
                                    <div className="flex flex-col items-center gap-0.5">
                                      {cellPackings.map((b) => (
                                        <span
                                          key={b.packingType}
                                          className="text-[9.5px] font-mono font-normal text-muted-foreground leading-tight whitespace-nowrap"
                                        >
                                          {b.packingType}: <strong className="text-foreground">{b.formattedQty}</strong>
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ) : "—"}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* GODOWN CREATION MODAL */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-[110] bg-black/55 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-lg p-5 shadow-lg w-full max-w-lg space-y-4 text-left">
            <div className="flex justify-between items-center border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Warehouse className="text-primary" size={18} />
                <h3 className="font-semibold text-sm text-foreground">Register warehouse godown</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="text-muted-foreground hover:text-foreground p-1 rounded"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateGodown} className="space-y-3.5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Godown code *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. S, T, W-1"
                    value={godownCode}
                    onChange={e => setGodownCode(e.target.value)}
                    className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Godown full name</label>
                  <input
                    type="text"
                    placeholder="e.g. South Logistics Vault"
                    value={godownName}
                    onChange={e => setGodownName(e.target.value)}
                    className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Climate category</label>
                <Select
                  value={climateCategory}
                  onChange={e => setClimateCategory(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="Ambient Dry Storage (20-25°C)">Ambient Dry Storage (20-25°C)</option>
                  <option value="Cold Storage (2-8°C)">Cold Storage (2-8°C)</option>
                  <option value="Dehumidified Spice Vault (<50% RH)">Dehumidified Spice Vault (&lt;50% RH)</option>
                  <option value="Controlled Atmosphere (N2 Purged)">Controlled Atmosphere (N2 Purged)</option>
                  <option value="Freezer Facility (-18°C)">Freezer Facility (-18°C)</option>
                </Select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Max storage capacity (units/bags)</label>
                  <input
                    type="number"
                    placeholder="e.g. 5000"
                    value={maxCapacity}
                    onChange={e => setMaxCapacity(e.target.value)}
                    className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Warehouse sector / address</label>
                  <input
                    type="text"
                    placeholder="e.g. Zone 4, Dock 12"
                    value={locationAddress}
                    onChange={e => setLocationAddress(e.target.value)}
                    className="w-full px-3 py-2 border border-border rounded-md bg-input-background text-foreground text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-border pt-3 mt-4">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-3.5 py-2 border border-border bg-card rounded-md text-xs font-medium text-foreground hover:bg-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-primary text-primary-foreground font-medium text-xs rounded-md hover:opacity-95 transition-opacity"
                >
                  Register godown
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default GodownsPage;
