import React, { useState, useEffect, useMemo } from "react";
import {
  Bar
} from "recharts";
import {
  Warehouse, Search, Plus, LayoutGrid, X, PlusCircle, Trash2, Keyboard, Filter, Layers, Boxes
} from "lucide-react";
import { toast } from "sonner";
import type { Godown, Category, Product, Analytics } from "../types";
import {
  PRECONFIGURED_COMPANIES, getCompanyGodowns, CATEGORY_COLORS, getGodownClimateLabel
} from "../utils/appUtils";
import {
  Badge
} from "../components/SharedWidgets";

// ─── Godowns Overview Page ───────────────────────────────────────────────────

function GodownsPage({ products, analytics, activeCompanyId = "fb_evening" }: { products: Product[]; analytics: Analytics | null; activeCompanyId?: string }) {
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
  const [godownCode, setGodownCode] = useState("");
  const [godownName, setGodownName] = useState("");
  const [climateCategory, setClimateCategory] = useState("Ambient Dry Storage (20-25°C)");
  const [maxCapacity, setMaxCapacity] = useState("");
  const [locationAddress, setLocationAddress] = useState("");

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
    toast.success(`Godown "${code}" completely removed from data.`);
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
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        const selection = window.getSelection()?.toString();
        if (!selection) {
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
      toast.error("Please enter a Godown Code or Designation.");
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
    } catch(e){}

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
    toast.success(`New Warehouse Godown "${code}" created for ${activeCompany.name}!`);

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

  return (
    <div className="space-y-6">
      {/* Header Cockpit Title */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-3xl font-semibold text-foreground font-serif flex items-center gap-2.5">
            <Warehouse className="text-primary" size={28} /> {activeCompany.name} — Godowns Hub ({godownsList.length} Dedicated Godowns)
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            Real-time stock location tracking for {activeCompany.name} across Godowns ({godownsList.join(", ")}) • Press <kbd className="font-mono bg-muted px-1.5 py-0.5 rounded border text-xs">Ctrl + C</kbd> to add godown
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* View Mode Switchers */}
          <div className="bg-secondary/40 border border-border p-1 rounded-xl flex items-center gap-1 font-mono text-xs font-bold">
            <button
              type="button"
              onClick={() => setActiveViewMode("grid")}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all ${
                activeViewMode === "grid" ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <LayoutGrid size={14} /> All {godownsList.length} Godowns Grid
            </button>
            <button
              type="button"
              onClick={() => setActiveViewMode("matrix")}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all ${
                activeViewMode === "matrix" ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Boxes size={14} /> Products Matrix Table
            </button>
            <button
              type="button"
              onClick={() => setActiveViewMode("focus")}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all ${
                activeViewMode === "focus" ? "bg-primary text-primary-foreground shadow" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Layers size={14} /> Single Inspector
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsCreateModalOpen(true)}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-mono font-bold text-xs rounded-xl shadow-md transition-all flex items-center gap-2"
            title="Create New Godown [Shortcut: Ctrl + C]"
          >
            <Plus size={16} /> + New Godown <span className="text-[10px] opacity-80 border border-emerald-400/40 px-1.5 py-0.5 rounded">[Ctrl + C]</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Summary Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 font-mono">
        <div className="bg-card border border-border p-4 rounded-xl shadow-sm space-y-1">
          <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Total Warehouses Monitored</span>
          <div className="text-2xl font-extrabold text-foreground">{totalsSummary.totalGodowns} Dedicated Godowns</div>
          <span className="text-[10px] text-emerald-600 font-semibold">{totalsSummary.occupiedGodowns} Occupied • {totalsSummary.emptyGodowns} Empty</span>
        </div>

        <div className="bg-card border border-border p-4 rounded-xl shadow-sm space-y-1">
          <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Total Units Stored</span>
          <div className="text-2xl font-extrabold text-emerald-600">{totalsSummary.grandQty.toLocaleString()} Units</div>
          <span className="text-[10px] text-muted-foreground">Consolidated physical inventory</span>
        </div>

        <div className="bg-card border border-border p-4 rounded-xl shadow-sm space-y-1">
          <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Total Stock Value in Vaults</span>
          <div className="text-2xl font-extrabold text-primary">
            MVR {totalsSummary.grandValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}
          </div>
          <span className="text-[10px] text-muted-foreground">Estimated selling value</span>
        </div>

        <div className="bg-card border border-border p-4 rounded-xl shadow-sm flex flex-col justify-center space-y-2">
          <label className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider flex items-center gap-1">
            <Search size={12} /> Filter Products Across All {godownsList.length} Godowns
          </label>
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search product (e.g. Cardamom, Rice)..."
              className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-bold"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1.5 text-xs text-muted-foreground hover:text-foreground font-bold"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </div>

      {/* GODOWN NAVIGATION RIBBON */}
      <div className="bg-card border border-border p-3 rounded-xl shadow-sm space-y-2">
        <div className="flex justify-between items-center text-[10px] font-mono text-muted-foreground uppercase font-bold tracking-wider">
          <span>Quick Select {godownsList.length} Godowns Layout</span>
          <span>Click any Godown designation below to jump or inspect</span>
        </div>

        <div className="grid grid-cols-6 sm:grid-cols-9 lg:grid-cols-18 gap-2 font-mono">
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
                className={`p-2 rounded-lg border text-center transition-all hover:scale-105 ${
                  isCurrentActive 
                    ? "border-primary bg-primary text-primary-foreground font-bold shadow-md ring-2 ring-primary/30" 
                    : currentQty > 0 
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold" 
                      : "border-border bg-card text-muted-foreground opacity-60 hover:opacity-100"
                }`}
              >
                <div className="text-xs font-bold font-serif">{g}</div>
                <div className="text-[9px] truncate font-mono mt-0.5">
                  {currentQty > 0 ? `${currentQty}` : "0"}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* VIEW MODE 1: ALL GODOWNS GRID OVERVIEW (DEFAULT & PROMINENT) */}
      {activeViewMode === "grid" && (
        <div className="space-y-4">
          <div className="flex justify-between items-center border-b border-border pb-2">
            <h2 className="text-lg font-bold text-foreground font-serif flex items-center gap-2">
              <Boxes size={20} className="text-primary" /> Master Inventory Manifest ({godownsList.length} Dedicated Vaults)
            </h2>
            <span className="text-xs font-mono text-muted-foreground">
              Showing stored products for active company godowns
            </span>
          </div>

          {allGodownsData.length === 0 ? (
            <div className="bg-card border border-dashed border-border rounded-2xl p-12 text-center space-y-4">
              <Warehouse size={48} className="mx-auto text-muted-foreground/40" />
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-foreground">No Godowns Configured</h3>
                <p className="text-xs text-muted-foreground font-mono">
                  All default godowns have been removed. Click below or press Ctrl+C to create your dedicated warehouse godown.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(true)}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-mono font-bold text-xs rounded-xl shadow-md transition-all inline-flex items-center gap-2"
              >
                <PlusCircle size={14} /> + New Godown
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {allGodownsData.map(gData => {
                const { godown: g, climate, items, totalQty, totalValue, uniqueProductsCount } = gData;
                const isSelected = activeGodown === g;

                return (
                  <div
                    key={g}
                    onClick={() => setActiveGodown(g)}
                    className={`bg-card border rounded-2xl p-5 shadow-sm transition-all flex flex-col justify-between space-y-4 cursor-pointer relative overflow-hidden group ${
                      isSelected ? "border-primary ring-2 ring-primary/20 shadow-md" : "border-border hover:border-primary/50"
                    }`}
                  >
                    <div className="space-y-3">
                      {/* Card Top Banner */}
                      <div className="flex justify-between items-start border-b border-border/60 pb-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-serif font-extrabold text-xl text-foreground">Godown {g}</span>
                            <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full uppercase border ${
                              totalQty > 0 ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30" : "bg-muted text-muted-foreground border-border"
                            }`}>
                              {totalQty > 0 ? `${totalQty} Units` : "Empty"}
                            </span>
                          </div>
                          <span className="text-[10.5px] font-mono text-muted-foreground block mt-1">
                            🌡️ {climate}
                          </span>
                        </div>

                        <div className="text-right font-mono">
                          <span className="text-xs font-bold text-primary block">
                            MVR {totalValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {uniqueProductsCount} product{uniqueProductsCount === 1 ? "" : "s"}
                          </span>
                        </div>
                      </div>

                      {/* Products List inside this Godown */}
                      <div className="space-y-2 min-h-[140px] max-h-[220px] overflow-y-auto pr-1">
                        {items.length === 0 ? (
                          <div className="h-32 flex flex-col justify-center items-center text-center text-muted-foreground italic border border-dashed border-border/60 rounded-xl p-4">
                            <Warehouse size={24} className="opacity-30 mb-1.5" />
                            <span className="text-xs font-mono">No products stored in Godown {g}</span>
                            <span className="text-[10px] opacity-75 mt-0.5">Ready to receive cargo stock</span>
                          </div>
                        ) : (
                          items.map(({ product: p, qty }) => (
                            <div
                              key={p.id}
                              className="p-2.5 bg-secondary/20 hover:bg-secondary/40 border border-border/50 rounded-xl flex justify-between items-center transition-colors font-sans text-xs"
                            >
                              <div className="flex items-center gap-2 truncate">
                                <span className="font-semibold text-foreground truncate">{p.name}</span>
                                <Badge label={p.category} color={CATEGORY_COLORS[p.category]} />
                              </div>

                              <div className="text-right font-mono flex-shrink-0 ml-2">
                                <span className="font-extrabold text-foreground text-xs block">
                                  {qty} {p.unit}
                                </span>
                                <span className="text-[9px] text-muted-foreground">
                                  MVR {(qty * (p.sellPrice || 0)).toLocaleString("en-US")}
                                </span>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Card Footer Actions */}
                    <div className="pt-3 border-t border-border/50 flex justify-between items-center text-xs font-mono">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveGodown(g);
                          setActiveViewMode("focus");
                        }}
                        className="text-primary hover:underline font-bold text-[11px] flex items-center gap-1"
                      >
                        <Layers size={13} /> Deep Inspector →
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteGodown(g);
                          }}
                          className="p-1 hover:bg-red-500/10 text-red-500 rounded transition-colors"
                          title={`Delete Godown ${g}`}
                        >
                          <Trash2 size={13} />
                        </button>
                        <span className="text-[10px] text-muted-foreground font-semibold">
                          {totalQty > 0 ? `${uniqueProductsCount} Types Allocated` : "0 Stock"}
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
        <div className="bg-card rounded-2xl border border-border p-6 space-y-6 shadow-sm">
          <div className="flex flex-col sm:flex-row justify-between sm:items-center border-b border-border pb-4 gap-2">
            <div>
              <h3 className="font-semibold text-2xl text-foreground font-serif flex items-center gap-2">
                Detailed Stock Allocations in Godown {activeGodown}
              </h3>
              <p className="text-xs font-mono text-muted-foreground mt-0.5">
                Climate environment: <strong className="text-foreground">{getGodownClimateLabel(activeGodown)}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveViewMode("grid")}
              className="px-3.5 py-1.5 bg-secondary hover:bg-secondary/80 border border-border rounded-lg text-xs font-mono font-bold self-start sm:self-auto"
            >
              ← Back to Godowns Grid
            </button>
          </div>

          {activeProducts.length === 0 ? (
            <div className="text-center py-16 text-muted-foreground text-sm font-mono space-y-2">
              <Warehouse size={36} className="mx-auto opacity-40 mb-2" />
              <p className="font-bold text-foreground">No products stored in Godown {activeGodown} currently.</p>
              <p className="text-xs opacity-75">Use Sales & Purchase Billing or Master Console to allocate stock to Godown {activeGodown}.</p>
            </div>
          ) : (
            <div className="divide-y divide-border/60">
              {activeProducts.map(p => {
                const totalGodownStock = currentActiveStats?.current || 1;
                const pctOfGodown = Math.round((p.current / totalGodownStock) * 100);
                return (
                  <div key={p.id} className="py-4 flex items-center gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="font-semibold text-sm text-foreground">{p.name}</span>
                        <Badge label={p.category} color={CATEGORY_COLORS[p.category]} />
                        {p.isPerishable && (
                          <span className="text-[9px] font-mono text-red-600 bg-red-50 dark:bg-red-950/40 px-1.5 py-0.2 rounded border border-red-200 dark:border-red-800">
                            Perishable
                          </span>
                        )}
                      </div>
                      <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${pctOfGodown}%`, background: CATEGORY_COLORS[p.category] || "#10b981" }}
                        />
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0 font-mono">
                      <div className="text-base font-bold text-foreground">{p.current} {p.unit}</div>
                      <div className="text-[10px] text-muted-foreground">{pctOfGodown}% of Godown space</div>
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
        <div className="bg-card rounded-2xl border border-border overflow-hidden shadow-sm space-y-4 p-5">
          <div className="flex flex-col sm:flex-row justify-between sm:items-center border-b border-border pb-3 gap-2">
            <div>
              <h3 className="font-bold text-base text-foreground font-serif flex items-center gap-2">
                <Boxes size={18} className="text-primary" /> Master Stock Matrix Across All Godowns ({godownsList.length})
              </h3>
              <p className="text-xs font-mono text-muted-foreground mt-0.5">
                Full spreadsheet matrix showing exact inventory levels for every product across active godowns
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveViewMode("grid")}
              className="px-3 py-1.5 bg-secondary hover:bg-secondary/80 border border-border rounded-lg text-xs font-mono font-bold"
            >
              ← Back to Grid View
            </button>
          </div>

          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-left font-mono text-xs border-collapse">
              <thead>
                <tr className="bg-secondary/40 border-b border-border text-[10px] uppercase text-muted-foreground font-bold">
                  <th className="p-3 min-w-[160px] sticky left-0 bg-secondary/80 backdrop-blur z-10 border-r border-border">Product Name</th>
                  <th className="p-3">Category</th>
                  <th className="p-3 text-right">Total Stock</th>
                  {godownsList.map(g => (
                    <th key={g} className="p-2.5 text-center min-w-[50px] border-l border-border/40">
                      Gdn {g}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {products.length === 0 ? (
                  <tr>
                    <td colSpan={3 + godownsList.length} className="p-8 text-center text-muted-foreground italic">
                      No products found in inventory catalog.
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
                      <tr key={p.id || idx} className="hover:bg-secondary/20 transition-colors">
                        <td className="p-3 font-semibold text-foreground sticky left-0 bg-card border-r border-border z-10">
                          {p.name}
                        </td>
                        <td className="p-3">
                          <Badge label={p.category} color={CATEGORY_COLORS[p.category]} />
                        </td>
                        <td className="p-3 text-right font-extrabold text-emerald-600">
                          {totalQty} {p.unit}
                        </td>

                        {godownsList.map(g => {
                          const val = p.godownStocks?.[g as Godown] || 0;
                          return (
                            <td
                              key={g}
                              className={`p-2.5 text-center border-l border-border/30 font-bold ${
                                val > 0 ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "text-muted-foreground/30"
                              }`}
                            >
                              {val > 0 ? val : "-"}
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
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-card border border-border rounded-2xl p-6 shadow-2xl w-full max-w-lg space-y-4 text-left">
            <div className="flex justify-between items-center border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Warehouse className="text-primary" size={20} />
                <h3 className="font-bold text-base text-foreground font-serif">Create New Warehouse Godown</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="text-muted-foreground hover:text-foreground text-sm font-mono p-1"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateGodown} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono text-muted-foreground uppercase mb-1 font-bold">Godown Code / ID *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. S, T, W-1"
                    value={godownCode}
                    onChange={e => setGodownCode(e.target.value)}
                    className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-muted-foreground uppercase mb-1 font-bold">Godown Full Name</label>
                  <input
                    type="text"
                    placeholder="e.g. South Logistics Vault"
                    value={godownName}
                    onChange={e => setGodownName(e.target.value)}
                    className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-mono text-muted-foreground uppercase mb-1 font-bold">Climate Category & Atmosphere</label>
                <select
                  value={climateCategory}
                  onChange={e => setClimateCategory(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="Ambient Dry Storage (20-25°C)">Ambient Dry Storage (20-25°C)</option>
                  <option value="Cold Storage (2-8°C)">Cold Storage (2-8°C)</option>
                  <option value="Dehumidified Spice Vault (<50% RH)">Dehumidified Spice Vault (&lt;50% RH)</option>
                  <option value="Controlled Atmosphere (N2 Purged)">Controlled Atmosphere (N2 Purged)</option>
                  <option value="Freezer Facility (-18°C)">Freezer Facility (-18°C)</option>
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono text-muted-foreground uppercase mb-1 font-bold">Max Storage Capacity (Units/Bags)</label>
                  <input
                    type="number"
                    placeholder="e.g. 5000"
                    value={maxCapacity}
                    onChange={e => setMaxCapacity(e.target.value)}
                    className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono text-muted-foreground uppercase mb-1 font-bold">Warehouse Sector / Address</label>
                  <input
                    type="text"
                    placeholder="e.g. Zone 4, Dock 12"
                    value={locationAddress}
                    onChange={e => setLocationAddress(e.target.value)}
                    className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-border pt-3 mt-4">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 border border-border rounded-lg text-xs font-mono text-muted-foreground hover:bg-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-primary text-primary-foreground font-mono font-bold text-xs rounded-lg shadow uppercase tracking-wider hover:opacity-90 transition-opacity"
                >
                  Register Godown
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
