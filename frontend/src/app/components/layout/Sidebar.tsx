import { Fragment } from "react";
import { ChevronDown, ChevronRight, FileText, Receipt, Sparkles, X } from "lucide-react";
import { NAV_ITEMS } from "../../utils/appUtils";

interface SidebarProps {
  page: string;
  setPage: (p: string) => void;
  sidebarOpen: boolean;
  setSidebarOpen: (v: boolean) => void;
  isFeaturePermitted: (id: string) => boolean;
  hasAnyFeature: (...ids: string[]) => boolean;
  salesOpen: boolean;
  setSalesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  purchaseSubOpen: boolean;
  setPurchaseSubOpen: React.Dispatch<React.SetStateAction<boolean>>;
  masterOpen: boolean;
  setMasterOpen: React.Dispatch<React.SetStateAction<boolean>>;
  masterAccountsOpen: boolean;
  setMasterAccountsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  masterInventoryOpen: boolean;
  setMasterInventoryOpen: React.Dispatch<React.SetStateAction<boolean>>;
  vouchersOpen: boolean;
  setVouchersOpen: React.Dispatch<React.SetStateAction<boolean>>;
  reportsOpen: boolean;
  setReportsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSalesPaymentType: (t: "cash" | "card" | "transfer" | "credit") => void;
  onPreloadPage?: (id: string) => void;
}

export default function Sidebar({
  page,
  setPage,
  sidebarOpen,
  setSidebarOpen,
  isFeaturePermitted,
  hasAnyFeature,
  salesOpen,
  setSalesOpen,
  purchaseSubOpen,
  setPurchaseSubOpen,
  masterOpen,
  setMasterOpen,
  masterAccountsOpen,
  setMasterAccountsOpen,
  masterInventoryOpen,
  setMasterInventoryOpen,
  vouchersOpen,
  setVouchersOpen,
  reportsOpen,
  setReportsOpen,
  setSalesPaymentType,
  onPreloadPage,
}: SidebarProps) {
  return (
      <aside
        aria-label="Primary sidebar"
        className={`
        fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-sidebar border-r border-sidebar-border flex flex-col transition-transform duration-200 overscroll-contain
        lg:static lg:translate-x-0 no-print
        ${sidebarOpen ? "translate-x-0 shadow-2xl lg:shadow-none" : "-translate-x-full"}
      `}>
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-sidebar-border flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-500 via-emerald-600 to-teal-700 flex items-center justify-center text-white shadow font-bold text-xs shrink-0" aria-hidden="true">
              RJ
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-foreground font-serif leading-tight tracking-tight truncate">RJ GROUP</div>
              <div className="text-[9px] text-emerald-600 dark:text-emerald-400 font-mono font-bold uppercase tracking-wider truncate">4 Branches Suite</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden inline-flex items-center justify-center min-w-[40px] min-h-[40px] -mr-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors cursor-pointer shrink-0"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Main navigation" className="flex-1 px-3 py-3 sm:py-4 space-y-0.5 overflow-y-auto overscroll-contain">
          {NAV_ITEMS.map(item => {
            const Icon = item.icon;
            const active = page === item.id;

            // ── Permission gate for top-level nav items ──
            if (item.id === "dashboard" && !isFeaturePermitted("dashboard")) return null;
            if (item.id === "closing-stock-entry" && !isFeaturePermitted("inventory")) return null;
            if (item.id === "inventory" && !isFeaturePermitted("inventory")) return null;
            if (item.id === "logistics" && !isFeaturePermitted("logistics")) return null;
            if (item.id === "godowns" && !isFeaturePermitted("godowns")) return null;
            if (item.id === "costing" && !isFeaturePermitted("costing")) return null;
            if (item.id === "currency-convert" && !isFeaturePermitted("currency-convert")) return null;
            if (item.id === "expiry" && !isFeaturePermitted("expiry")) return null;
            if (item.id === "offers" && !isFeaturePermitted("offers")) return null;
            if (item.id === "credit-recovery" && !isFeaturePermitted("credit-recovery")) return null;
            if (item.id === "perishables" && !isFeaturePermitted("inventory")) return null;
            if (item.id === "ai" && !isFeaturePermitted("dashboard")) return null;
            if (item.id === "sales" && !hasAnyFeature("sales-billing", "sales-quotation", "sales-delivery", "sales-credit-note", "sales-debit-note", "sales-pos", "sales-proforma")) return null;
            if (item.id === "purchase" && !hasAnyFeature("purchase-bill", "purchase-order", "inventory-spoilage")) return null;
            if (item.id === "vouchers" && !hasAnyFeature("vouchers-receipt", "vouchers-payment", "vouchers-journal", "vouchers-contra")) return null;
            if (item.id === "reports" && !hasAnyFeature("reports-pnl", "reports-bs", "reports-trial", "reports-ledger", "reports-daybook", "reports-sales-person", "reports-purchase-person", "reports-under-cost")) return null;
            // master-console removed from NAV_ITEMS

            const itemElement = (
              <button
                key={item.id}
                type="button"
                onClick={() => { setPage(item.id); setSidebarOpen(false); }}
                onMouseEnter={() => onPreloadPage?.(item.id)}
                onFocus={() => onPreloadPage?.(item.id)}
                aria-current={active ? "page" : undefined}
                className={`w-full min-h-[40px] lg:min-h-[36px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-mono transition-colors group cursor-pointer ${
                  active
                    ? "bg-sidebar-primary text-sidebar-primary-foreground font-medium shadow"
                    : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                }`}
              >
                <Icon size={14} className="flex-shrink-0" />
                <span className="whitespace-nowrap truncate">{item.label}</span>
                {item.shortcut ? (
                  <span className={`ml-auto flex-shrink-0 text-[8px] px-1 py-0.5 rounded font-mono font-bold border transition-opacity ${
                    active ? "bg-white/20 border-white/30 text-white" : "bg-muted/40 border-border/50 text-muted-foreground group-hover:text-foreground opacity-80"
                  }`}>
                    {item.shortcut}
                  </span>
                ) : active ? (
                  <ChevronRight size={12} className="ml-auto flex-shrink-0 opacity-60" />
                ) : null}
              </button>
            );

            if (item.id === "sales") {
              const salesActive = page.startsWith("sales");
              return (
                <Fragment key={item.id}>
                  <div className="space-y-0.5 my-1">
                    <button
                      type="button"
                      aria-expanded={salesOpen}
                      onMouseEnter={() => onPreloadPage?.("sales-billing")}
                      onFocus={() => onPreloadPage?.("sales-billing")}
                      onClick={() => {
                        setSalesOpen(prev => !prev);
                        setPage("sales-billing");
                        setSidebarOpen(false);
                      }}
                      className={`w-full min-h-[40px] lg:min-h-[36px] flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-mono transition-colors cursor-pointer ${
                        salesActive
                          ? "bg-sidebar-primary text-sidebar-primary-foreground font-medium shadow"
                          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      }`}
                    >
                      <Icon size={14} className={salesActive ? "text-primary-foreground" : ""} />
                      <span>{item.label}</span>
                      <span className="ml-auto text-[10px]">
                        {salesOpen ? "▼" : "▶"}
                      </span>
                    </button>
                    
                    {salesOpen && (
                      <div className="pl-4 space-y-1.5 border-l border-sidebar-border/60 ml-4 py-1">
                        {isFeaturePermitted("sales-quotation") && <button
                          onClick={() => { setPage("sales-quotation"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "sales-quotation" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">SALES QUOTATION</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">F3</span>
                        </button>}
                        {isFeaturePermitted("sales-billing") && <button
                          onClick={() => { setPage("sales-billing"); setSalesPaymentType("cash"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "sales-billing" || page === "sales" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">BILLING (CASH)</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">F8</span>
                        </button>}
                        {isFeaturePermitted("sales-billing") && <button
                          onClick={() => { setPage("sales-billing"); setSalesPaymentType("credit"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "sales-billing" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">BILLING (CREDIT)</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+F8</span>
                        </button>}
                        {isFeaturePermitted("sales-delivery") && <button
                          onClick={() => { setPage("sales-delivery"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "sales-delivery" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">DELIVERY NOTE</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+N</span>
                        </button>}
                        {isFeaturePermitted("sales-delivery") && <button
                          onClick={() => { setPage("sales-transfer"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "sales-transfer" ? "bg-purple-500/20 text-purple-600 dark:text-purple-400 font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">STOCK TRANSFER</span>
                          <span className="text-[8px] px-1 bg-purple-500/20 text-purple-600 rounded font-mono font-semibold whitespace-nowrap">Alt+Shift+T</span>
                        </button>}
                        {isFeaturePermitted("sales-credit") && <button
                          onClick={() => { setPage("sales-credit"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "sales-credit" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">CREDIT NOTE</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+Alt+F8</span>
                        </button>}
                      </div>
                    )}
                  </div>
                </Fragment>
              );
            }

            if (item.id === "purchase") {
              const purchaseActive = page.startsWith("purchase");
              return (
                <Fragment key={item.id}>
                  <div className="space-y-0.5 my-1">
                    <button
                      type="button"
                      aria-expanded={purchaseSubOpen}
                      onMouseEnter={() => onPreloadPage?.("purchase-billing")}
                      onFocus={() => onPreloadPage?.("purchase-billing")}
                      onClick={() => {
                        setPurchaseSubOpen(prev => !prev);
                        setPage("purchase-billing");
                        setSidebarOpen(false);
                      }}
                      className={`w-full min-h-[40px] lg:min-h-[36px] flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-mono transition-colors cursor-pointer ${
                        purchaseActive
                          ? "bg-sidebar-primary text-sidebar-primary-foreground font-medium shadow"
                          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      }`}
                    >
                      <Icon size={14} className={purchaseActive ? "text-primary-foreground" : ""} />
                      <span>{item.label}</span>
                      <span className="ml-auto text-[10px]">
                        {purchaseSubOpen ? "▼" : "▶"}
                      </span>
                    </button>
                    
                    {purchaseSubOpen && (
                      <div className="pl-4 space-y-1.5 border-l border-sidebar-border/60 ml-4 py-1">
                        {isFeaturePermitted("purchase-order") && <button
                          onClick={() => { setPage("purchase-order"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "purchase-order" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">PURCHASE ORDER</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+O</span>
                        </button>}
                        {isFeaturePermitted("purchase-bill") && <button
                          onClick={() => { setPage("purchase-grn"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "purchase-grn" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">GRN (RECEIPT NOTE)</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+F9</span>
                        </button>}
                        {isFeaturePermitted("purchase-billing") && <button
                          onClick={() => { setPage("purchase-billing"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "purchase-billing" || page === "purchase" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">PURCHASE BILLING</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">F9</span>
                        </button>}
                        {isFeaturePermitted("sales-debit-note") && <button
                          onClick={() => { setPage("purchase-debit"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "purchase-debit" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">DEBIT NOTE</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+Alt+F9</span>
                        </button>}
                        {isFeaturePermitted("purchase-spoilage") && <button
                          onClick={() => { setPage("purchase-spoilage"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "purchase-spoilage" ? "bg-red-500/20 text-red-600 dark:text-red-400 font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">SPOILAGE ENTRY</span>
                          <span className="text-[8px] px-1 bg-red-500/20 text-red-500 rounded font-mono font-semibold">Alt+Y</span>
                        </button>}
                      </div>
                    )}
                  </div>
                  <div className="space-y-0.5 my-1">
                    <button
                      type="button"
                      aria-expanded={masterOpen}
                      onMouseEnter={() => onPreloadPage?.("master-accounts-groups")}
                      onFocus={() => onPreloadPage?.("master-accounts-groups")}
                      onClick={() => setMasterOpen(prev => !prev)}
                      className={`w-full min-h-[40px] lg:min-h-[36px] flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-mono transition-colors cursor-pointer ${
                        page.startsWith("master-")
                          ? "bg-sidebar-primary text-sidebar-primary-foreground font-medium shadow"
                          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      }`}
                    >
                      <Sparkles size={14} className={page.startsWith("master-") ? "animate-pulse" : "text-primary animate-pulse"} />
                      <span className="uppercase tracking-wider font-bold">MASTER</span>
                      <span className="ml-auto text-[10px]">
                        {masterOpen ? "▼" : "▶"}
                      </span>
                    </button>
                    
                    {masterOpen && (
                      <div className="pl-4 space-y-1.5 border-l border-sidebar-border/60 ml-4 py-1">
                        {/* Accounts Sub-accordion */}
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={() => setMasterAccountsOpen(prev => !prev)}
                            className="w-full flex items-center justify-between px-2 py-1 rounded text-[11px] font-mono text-sidebar-foreground/85 hover:bg-sidebar-accent/50"
                          >
                            <span className="font-bold uppercase tracking-wider">ACCOUNTS</span>
                            <span className="text-[9px] text-muted-foreground">{masterAccountsOpen ? "▼" : "▶"}</span>
                          </button>
                          {masterAccountsOpen && (
                            <div className="pl-3 space-y-0.5 border-l border-sidebar-border/30 ml-2 py-0.5">
                              <button
                                onClick={() => { setPage("master-accounts-groups"); setSidebarOpen(false); }}
                                className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                                  page === "master-accounts-groups" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                                }`}
                              >
                                <span className="uppercase tracking-wider font-bold">GROUPS</span>
                                <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+G</span>
                              </button>
                              <button
                                onClick={() => { setPage("master-accounts-ledger"); setSidebarOpen(false); }}
                                className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                                  page === "master-accounts-ledger" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                                }`}
                              >
                                <span className="uppercase tracking-wider font-bold">LEDGER</span>
                                <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+L</span>
                              </button>
                              <button
                                onClick={() => { setPage("master-accounts-customer"); setSidebarOpen(false); }}
                                className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                                  page === "master-accounts-customer" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                                }`}
                              >
                                <span className="uppercase tracking-wider font-bold">CUSTOMER</span>
                                <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+U</span>
                              </button>
                              <button
                                onClick={() => { setPage("master-accounts-supplier"); setSidebarOpen(false); }}
                                className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                                  page === "master-accounts-supplier" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                                }`}
                              >
                                <span className="uppercase tracking-wider font-bold">SUPPLIER</span>
                                <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+B</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Inventory Sub-accordion */}
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={() => setMasterInventoryOpen(prev => !prev)}
                            className="w-full flex items-center justify-between px-2 py-1 rounded text-[11px] font-mono text-sidebar-foreground/85 hover:bg-sidebar-accent/50"
                          >
                            <span className="font-bold uppercase tracking-wider">INVENTORY</span>
                            <span className="text-[9px] text-muted-foreground">{masterInventoryOpen ? "▼" : "▶"}</span>
                          </button>
                          {masterInventoryOpen && (
                            <div className="pl-3 space-y-0.5 border-l border-sidebar-border/30 ml-2 py-0.5">
                              <button
                                onClick={() => { setPage("master-inventory-items"); setSidebarOpen(false); }}
                                className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                                  page === "master-inventory-items" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                                }`}
                              >
                                <span className="uppercase tracking-wider font-bold">ITEMS</span>
                                <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+J</span>
                              </button>
                              <button
                                onClick={() => { setPage("master-inventory-categories"); setSidebarOpen(false); }}
                                className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                                  page === "master-inventory-categories" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                                }`}
                              >
                                <span className="uppercase tracking-wider font-bold">CATEGORIES</span>
                                <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+Q</span>
                              </button>
                              <button
                                onClick={() => { setPage("master-inventory-unit"); setSidebarOpen(false); }}
                                className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                                  page === "master-inventory-unit" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                                }`}
                              >
                                <span className="uppercase tracking-wider font-bold">UNIT</span>
                                <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground font-mono">Ctrl+M</span>
                              </button>
                              <button
                                onClick={() => { setPage("master-inventory-packing"); setSidebarOpen(false); }}
                                className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                                  page === "master-inventory-packing" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                                }`}
                              >
                                <span className="uppercase tracking-wider font-bold">PACKING TYPE</span>
                                <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground font-mono">Ctrl+P</span>
                              </button>
                              <button
                                onClick={() => { setPage("master-inventory-godowns"); setSidebarOpen(false); }}
                                className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                                  page === "master-inventory-godowns" || page === "master-godowns" ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                                }`}
                              >
                                <span className="uppercase tracking-wider font-bold">GODOWN MASTER</span>
                                <span className="text-[8px] px-1 bg-emerald-500/20 text-emerald-600 rounded font-mono font-semibold">Alt+W</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Godown Master Direct Link */}
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={() => { setPage("master-godowns"); setSidebarOpen(false); }}
                            className={`w-full flex items-center justify-between px-2 py-1 rounded text-[11px] font-mono transition-all ${
                              page === "master-godowns" || page === "master-inventory-godowns" ? "bg-primary/20 text-foreground font-bold" : "text-sidebar-foreground/85 hover:bg-sidebar-accent/50"
                            }`}
                          >
                            <span className="uppercase tracking-wider font-bold">GODOWN MASTER</span>
                            <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+W</span>
                          </button>
                        </div>

                        {/* Users Link */}
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={() => { setPage("master-users"); setSidebarOpen(false); }}
                            className={`w-full flex items-center justify-between px-2 py-1 rounded text-[11px] font-mono transition-all ${
                              page === "master-users" ? "bg-primary/20 text-foreground font-bold" : "text-sidebar-foreground/85 hover:bg-sidebar-accent/50"
                            }`}
                          >
                            <span className="uppercase tracking-wider font-bold">USERS</span>
                            <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+E</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </Fragment>
              );
            }

            if (item.id === "vouchers") {
              const vouchersActive = page.startsWith("vouchers") || page === "reports-gst-submission";
              return (
                <Fragment key={item.id}>
                  <div className="space-y-0.5 my-1">
                    <button
                      type="button"
                      onClick={() => setVouchersOpen(prev => !prev)}
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-mono transition-all ${
                        vouchersActive
                          ? "bg-sidebar-primary text-sidebar-primary-foreground font-medium shadow"
                          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      }`}
                    >
                      <Receipt size={14} className={vouchersActive ? "text-primary font-bold" : ""} />
                      <span className="uppercase tracking-wider font-bold">VOUCHERS</span>
                      <span className="ml-auto text-[10px]">
                        {vouchersOpen ? "▼" : "▶"}
                      </span>
                    </button>
                    
                    {vouchersOpen && (
                      <div className="pl-4 space-y-1 border-l border-sidebar-border/60 ml-4 py-1">
                        {isFeaturePermitted("vouchers-payment") && <button
                          onClick={() => { setPage("vouchers-payment"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "vouchers-payment" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">PAYMENT VOUCHER</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+1</span>
                        </button>}
                        {isFeaturePermitted("vouchers-receipt") && <button
                          onClick={() => { setPage("vouchers-receipt"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "vouchers-receipt" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">RECEIPT VOUCHER</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+2</span>
                        </button>}
                        {isFeaturePermitted("vouchers-contra") && <button
                          onClick={() => { setPage("vouchers-contra"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "vouchers-contra" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">CONTRA VOUCHER</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+3</span>
                        </button>}
                        {isFeaturePermitted("vouchers-journal") && <button
                          onClick={() => { setPage("vouchers-journal"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "vouchers-journal" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">JOURNAL VOUCHER</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+4</span>
                        </button>}
                        {hasAnyFeature("vouchers-receipt", "vouchers-payment", "vouchers-journal", "vouchers-contra") && <button
                          onClick={() => { setPage("vouchers-all"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "vouchers-all" || page === "vouchers" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">ALL VOUCHERS REGISTER</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Ctrl+5</span>
                        </button>}
                        <button
                          onClick={() => { setPage("reports-gst-submission"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-gst-submission" ? "bg-purple-500/20 text-purple-600 dark:text-purple-400 font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">🏛️ GST SUBMISSION</span>
                          <span className="text-[8px] px-1 bg-purple-500/20 text-purple-600 dark:text-purple-400 rounded font-mono font-bold">Alt+G</span>
                        </button>
                      </div>
                    )}
                  </div>
                </Fragment>
              );
            }

            if (item.id === "reports") {
              const reportsActive = page.startsWith("reports") && page !== "reports-gst-submission";
              return (
                <Fragment key={item.id}>
                  <div className="space-y-0.5 my-1">
                    <button
                      type="button"
                      onClick={() => setReportsOpen(prev => !prev)}
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-mono transition-all ${
                        reportsActive
                          ? "bg-sidebar-primary text-sidebar-primary-foreground font-medium shadow"
                          : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                      }`}
                    >
                      <FileText size={14} className={reportsActive ? "text-primary font-bold" : ""} />
                      <span className="uppercase tracking-wider font-bold">REPORTS</span>
                      <span className="ml-auto text-[10px]">
                        {reportsOpen ? "▼" : "▶"}
                      </span>
                    </button>
                    
                    {reportsOpen && (
                      <div className="pl-4 space-y-1 border-l border-sidebar-border/60 ml-4 py-1">
                        <button
                          onClick={() => { setPage("reports-pl"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-pl" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">PROFIT & LOSS</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+1</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-bs"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-bs" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">BALANCE SHEET</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+2</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-tb"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-tb" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">TRIAL BALANCE</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+3</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-ledger"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-ledger" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">LEDGER REPORTS</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+4</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-group"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-group" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">GROUP REPORTS</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+5</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-payable"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-payable" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">ACCOUNTS PAYABLE</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+6</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-receivable"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-receivable" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">ACCOUNTS RECEIVABLE</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+7</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-outstanding"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-outstanding" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">OUTSTANDING OS</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+8</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-closing-stock"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-closing-stock" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">CLOSING STOCK</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+9</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-day-book"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-day-book" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">DAY BOOK</span>
                          <span className="text-[8px] px-1 bg-muted/50 rounded font-mono font-semibold text-muted-foreground">Alt+0</span>
                        </button>
                        <button
                          onClick={() => { setPage("payroll-attendance"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "payroll-attendance" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">ATTENDANCE LEDGER</span>
                          <span className="text-[8px] px-1 bg-purple-500/20 text-purple-600 dark:text-purple-400 font-mono font-semibold">Ctrl+A</span>
                        </button>
                        <button
                          onClick={() => { setPage("payroll-salary-sheet"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "payroll-salary-sheet" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">SALARY SHEET</span>
                          <span className="text-[8px] px-1 bg-purple-500/20 text-purple-600 dark:text-purple-400 font-mono font-semibold">Ctrl+S</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-sales-person"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-sales-person" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">SALES PERSON REPORT</span>
                          <span className="text-[9px] text-emerald-500 font-bold">SP</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-purchase-person"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-purchase-person" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">PURCHASE PERSON REPORT</span>
                          <span className="text-[9px] text-amber-500 font-bold">PP</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-under-cost"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-under-cost" ? "bg-red-500/20 text-red-600 dark:text-red-400 font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">UNDERCOST REPORT</span>
                          <span className="text-[9px] text-red-500 font-bold">UC</span>
                        </button>
                        <button
                          onClick={() => { setPage("reports-sales-purchase"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2 py-1 rounded text-[10px] font-mono transition-all ${
                            page === "reports-sales-purchase" || page === "reports-all" || page === "reports" ? "bg-primary/20 text-foreground font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          Sales & Purchase Report
                        </button>
                        <button
                          onClick={() => { setPage("reports-spoilage"); setSidebarOpen(false); }}
                          className={`w-full text-left px-2.5 py-2 lg:py-1.5 min-h-[38px] lg:min-h-0 rounded text-[11px] lg:text-[10px] font-mono transition-colors flex items-center justify-between cursor-pointer ${
                            page === "reports-spoilage" ? "bg-red-500/20 text-red-600 dark:text-red-400 font-bold" : "text-muted-foreground hover:bg-sidebar-accent/30"
                          }`}
                        >
                          <span className="uppercase tracking-wider font-bold">SPOILAGE REPORT</span>
                          <span className="text-[9px] text-red-500 font-bold">SPL</span>
                        </button>
                      </div>
                    )}
                  </div>
                </Fragment>
              );
            }

            return itemElement;
          })}
        </nav>

        <div className="px-5 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] border-t border-sidebar-border space-y-1">
          <div className="text-[10px] text-muted-foreground font-mono">Import · Export · Wholesale</div>
          <div className="text-[10px] text-muted-foreground font-mono">Dedicated Warehouse Hub</div>
        </div>
      </aside>
  );
}
