import { Fragment, memo } from "react";
import { ChevronDown, ChevronRight, Database, FileText, Receipt, X } from "lucide-react";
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

function ShortcutTag({ label, active = false }: { label: string; active?: boolean }) {
  return (
    <kbd
      className={`ml-auto shrink-0 rounded px-1.5 py-1 font-mono text-[11px] font-medium leading-none tracking-tight normal-case border ${
        active
          ? "bg-white/15 border-white/25 text-white"
          : "bg-secondary/85 border-border text-muted-foreground"
      }`}
    >
      {label}
    </kbd>
  );
}

function SubNavItem({
  label,
  shortcut,
  active,
  onClick,
}: {
  label: string;
  shortcut?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`w-full text-left px-3 py-1.5 min-h-[38px] lg:min-h-[34px] rounded-md text-[13px] leading-snug uppercase tracking-[0.03em] transition-colors flex items-center justify-between gap-2.5 cursor-pointer ${
        active
          ? "bg-primary/12 text-primary font-semibold"
          : "text-muted-foreground hover:text-foreground hover:bg-sidebar-accent/70"
      }`}
    >
      <span className="truncate">{label}</span>
      {shortcut ? (
        <kbd className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-medium leading-none tracking-tight normal-case bg-secondary/80 border border-border/80 text-muted-foreground">
          {shortcut}
        </kbd>
      ) : null}
    </button>
  );
}

function Sidebar({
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
  const navBtnClass = (active: boolean) =>
    `w-full min-h-[42px] lg:min-h-[38px] flex items-center gap-3 px-3 py-2 rounded-md text-[13.5px] leading-snug uppercase tracking-[0.04em] transition-colors group cursor-pointer ${
      active
        ? "bg-sidebar-primary text-sidebar-primary-foreground font-semibold"
        : "text-sidebar-foreground font-medium hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
    }`;

  return (
    <aside
      aria-label="Primary sidebar"
      className={`
        fixed inset-y-0 left-0 z-[80] w-[276px] xl:w-[288px] max-w-[88vw] bg-sidebar border-r border-sidebar-border flex flex-col transition-transform duration-[260ms] [transition-timing-function:var(--ease-drawer)] overscroll-contain
        lg:static lg:z-auto lg:translate-x-0 no-print shrink-0
        ${sidebarOpen ? "translate-x-0 shadow-2xl will-change-transform lg:shadow-none lg:will-change-auto" : "-translate-x-full pointer-events-none lg:pointer-events-auto"}
      `}
    >
      <div className="min-h-[52px] sm:min-h-[56px] pt-[env(safe-area-inset-top,0px)] px-4 border-b border-sidebar-border flex items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-8 h-8 rounded-md bg-primary flex items-center justify-center text-primary-foreground font-bold text-[13px] tracking-tight shrink-0"
            aria-hidden="true"
          >
            RJ
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-bold text-foreground leading-tight uppercase tracking-[0.04em] truncate">
              RJ Group
            </div>
            <div className="text-[11px] font-medium text-muted-foreground leading-tight uppercase tracking-[0.05em] mt-0.5 truncate">
              Operations Ledger
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden inline-flex items-center justify-center min-w-[38px] min-h-[38px] -mr-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors cursor-pointer shrink-0"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <nav
        aria-label="Main navigation"
        className="flex-1 px-3 py-3.5 space-y-1 overflow-y-auto overscroll-contain"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = page === item.id;

          if (item.id === "dashboard" && !isFeaturePermitted("dashboard")) return null;
          if (item.id === "closing-stock-entry" && !isFeaturePermitted("inventory")) return null;
          if (item.id === "inventory" && !isFeaturePermitted("inventory")) return null;
          if (item.id === "logistics" && !isFeaturePermitted("logistics")) return null;
          if (item.id === "godowns" && !isFeaturePermitted("godowns")) return null;
          if (item.id === "costing" && !isFeaturePermitted("costing")) return null;
          if (item.id === "currency-convert" && !isFeaturePermitted("currency-convert")) return null;
          if (item.id === "expiry" && !isFeaturePermitted("expiry")) return null;
          if (item.id === "offers" && !isFeaturePermitted("offers")) return null;
          if (item.id === "brs" && !isFeaturePermitted("brs")) return null;
          if (item.id === "credit-recovery" && !isFeaturePermitted("credit-recovery")) return null;
          if (item.id === "perishables" && !isFeaturePermitted("inventory")) return null;
          if (item.id === "ai" && !isFeaturePermitted("dashboard")) return null;
          if (
            item.id === "sales" &&
            !hasAnyFeature(
              "sales-billing",
              "sales-quotation",
              "sales-delivery",
              "sales-credit-note",
              "sales-debit-note",
              "sales-pos",
              "sales-proforma"
            )
          )
            return null;
          if (
            item.id === "purchase" &&
            !hasAnyFeature("purchase-bill", "purchase-order", "inventory-spoilage")
          )
            return null;
          if (
            item.id === "vouchers" &&
            !hasAnyFeature("vouchers-receipt", "vouchers-payment", "vouchers-journal", "vouchers-contra", "vouchers-usd-contra")
          )
            return null;
          if (
            item.id === "reports" &&
            !hasAnyFeature(
              "reports-pnl",
              "reports-bs",
              "reports-trial",
              "reports-ledger",
              "reports-daybook",
              "reports-day-end",
              "reports-sales-person",
              "reports-purchase-person",
              "reports-under-cost"
            )
          )
            return null;

          if (item.id === "sales") {
            const salesActive = page.startsWith("sales");
            return (
              <Fragment key={item.id}>
                <div className="space-y-1">
                  <button
                    type="button"
                    aria-expanded={salesOpen}
                    onMouseEnter={() => onPreloadPage?.("sales-billing")}
                    onFocus={() => onPreloadPage?.("sales-billing")}
                    onClick={() => {
                      setSalesOpen((prev) => !prev);
                      if (typeof window !== "undefined" && window.innerWidth >= 1024) {
                        setPage("sales-billing");
                      }
                    }}
                    className={navBtnClass(salesActive)}
                  >
                    <Icon size={18} className="shrink-0" />
                    <span className="truncate">{item.label}</span>
                    <span className="ml-auto shrink-0 opacity-75">
                      {salesOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </span>
                  </button>

                  {salesOpen && (
                    <div className="pl-3 ml-4 border-l border-sidebar-border space-y-1 py-1.5">
                      {isFeaturePermitted("sales-quotation") && (
                        <SubNavItem
                          label="Sales Quotation"
                          shortcut="F3"
                          active={page === "sales-quotation"}
                          onClick={() => {
                            setPage("sales-quotation");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {isFeaturePermitted("sales-billing") && (
                        <SubNavItem
                          label="Billing (Cash)"
                          shortcut="F8"
                          active={page === "sales-billing" || page === "sales"}
                          onClick={() => {
                            setPage("sales-billing");
                            setSalesPaymentType("cash");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {isFeaturePermitted("sales-billing") && (
                        <SubNavItem
                          label="Billing (Credit)"
                          shortcut="Ctrl+F8"
                          active={false}
                          onClick={() => {
                            setPage("sales-billing");
                            setSalesPaymentType("credit");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {isFeaturePermitted("sales-delivery") && (
                        <SubNavItem
                          label="Delivery Note"
                          shortcut="Alt+N"
                          active={page === "sales-delivery"}
                          onClick={() => {
                            setPage("sales-delivery");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {isFeaturePermitted("sales-delivery") && (
                        <SubNavItem
                          label="Stock Transfer"
                          shortcut="Alt+Shift+T"
                          active={page === "sales-transfer"}
                          onClick={() => {
                            setPage("sales-transfer");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {isFeaturePermitted("sales-credit") && (
                        <SubNavItem
                          label="Credit Note"
                          shortcut="Ctrl+Alt+F8"
                          active={page === "sales-credit"}
                          onClick={() => {
                            setPage("sales-credit");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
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
                <div className="space-y-1">
                  <button
                    type="button"
                    aria-expanded={purchaseSubOpen}
                    onMouseEnter={() => onPreloadPage?.("purchase-billing")}
                    onFocus={() => onPreloadPage?.("purchase-billing")}
                    onClick={() => {
                      setPurchaseSubOpen((prev) => !prev);
                      if (typeof window !== "undefined" && window.innerWidth >= 1024) {
                        setPage("purchase-billing");
                      }
                    }}
                    className={navBtnClass(purchaseActive)}
                  >
                    <Icon size={18} className="shrink-0" />
                    <span className="truncate">{item.label}</span>
                    <span className="ml-auto shrink-0 opacity-75">
                      {purchaseSubOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </span>
                  </button>

                  {purchaseSubOpen && (
                    <div className="pl-3 ml-4 border-l border-sidebar-border space-y-1 py-1.5">
                      {isFeaturePermitted("purchase-order") && (
                        <SubNavItem
                          label="Purchase Order"
                          shortcut="Alt+O"
                          active={page === "purchase-order"}
                          onClick={() => {
                            setPage("purchase-order");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {isFeaturePermitted("purchase-bill") && (
                        <SubNavItem
                          label="Goods Receipt (GRN)"
                          shortcut="Ctrl+F9"
                          active={page === "purchase-grn"}
                          onClick={() => {
                            setPage("purchase-grn");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {isFeaturePermitted("purchase-billing") && (
                        <SubNavItem
                          label="Purchase Billing"
                          shortcut="F9"
                          active={page === "purchase-billing" || page === "purchase"}
                          onClick={() => {
                            setPage("purchase-billing");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {isFeaturePermitted("sales-debit-note") && (
                        <SubNavItem
                          label="Debit Note"
                          shortcut="Ctrl+Alt+F9"
                          active={page === "purchase-debit"}
                          onClick={() => {
                            setPage("purchase-debit");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {isFeaturePermitted("purchase-spoilage") && (
                        <SubNavItem
                          label="Spoilage Entry"
                          shortcut="Alt+Y"
                          active={page === "purchase-spoilage"}
                          onClick={() => {
                            setPage("purchase-spoilage");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                    </div>
                  )}
                </div>

                {/* Master Data Accordion */}
                <div className="space-y-1">
                  <button
                    type="button"
                    aria-expanded={masterOpen}
                    onMouseEnter={() => onPreloadPage?.("master-accounts-groups")}
                    onFocus={() => onPreloadPage?.("master-accounts-groups")}
                    onClick={() => setMasterOpen((prev) => !prev)}
                    className={navBtnClass(page.startsWith("master-"))}
                  >
                    <Database size={18} className="shrink-0" />
                    <span className="truncate">Master Data</span>
                    <span className="ml-auto shrink-0 opacity-75">
                      {masterOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </span>
                  </button>

                  {masterOpen && (
                    <div className="pl-3 ml-4 border-l border-sidebar-border space-y-1.5 py-1.5">
                      <div className="space-y-1">
                        <button
                          type="button"
                          aria-expanded={masterAccountsOpen}
                          onClick={() => setMasterAccountsOpen((prev) => !prev)}
                          className="w-full flex items-center justify-between px-3 py-1.5 min-h-[38px] lg:min-h-[34px] rounded-md text-[13px] font-semibold uppercase tracking-[0.03em] text-foreground/90 hover:bg-sidebar-accent/70 cursor-pointer"
                        >
                          <span>Accounts</span>
                          {masterAccountsOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </button>
                        {masterAccountsOpen && (
                          <div className="pl-3 ml-2.5 border-l border-sidebar-border/70 space-y-1 py-1">
                            <SubNavItem
                              label="Groups"
                              shortcut="Ctrl+G"
                              active={page === "master-accounts-groups"}
                              onClick={() => {
                                setPage("master-accounts-groups");
                                setSidebarOpen(false);
                              }}
                            />
                            <SubNavItem
                              label="Ledgers"
                              shortcut="Ctrl+L"
                              active={page === "master-accounts-ledger"}
                              onClick={() => {
                                setPage("master-accounts-ledger");
                                setSidebarOpen(false);
                              }}
                            />
                            <SubNavItem
                              label="Customers"
                              shortcut="Ctrl+U"
                              active={page === "master-accounts-customer"}
                              onClick={() => {
                                setPage("master-accounts-customer");
                                setSidebarOpen(false);
                              }}
                            />
                            <SubNavItem
                              label="Suppliers"
                              shortcut="Ctrl+B"
                              active={page === "master-accounts-supplier"}
                              onClick={() => {
                                setPage("master-accounts-supplier");
                                setSidebarOpen(false);
                              }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="space-y-1">
                        <button
                          type="button"
                          aria-expanded={masterInventoryOpen}
                          onClick={() => setMasterInventoryOpen((prev) => !prev)}
                          className="w-full flex items-center justify-between px-3 py-1.5 min-h-[38px] lg:min-h-[34px] rounded-md text-[13px] font-semibold uppercase tracking-[0.03em] text-foreground/90 hover:bg-sidebar-accent/70 cursor-pointer"
                        >
                          <span>Inventory</span>
                          {masterInventoryOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </button>
                        {masterInventoryOpen && (
                          <div className="pl-3 ml-2.5 border-l border-sidebar-border/70 space-y-1 py-1">
                            <SubNavItem
                              label="Items"
                              shortcut="Alt+J"
                              active={page === "master-inventory-items"}
                              onClick={() => {
                                setPage("master-inventory-items");
                                setSidebarOpen(false);
                              }}
                            />
                            <SubNavItem
                              label="Categories"
                              shortcut="Alt+Q"
                              active={page === "master-inventory-categories"}
                              onClick={() => {
                                setPage("master-inventory-categories");
                                setSidebarOpen(false);
                              }}
                            />
                            <SubNavItem
                              label="Units"
                              shortcut="Ctrl+M"
                              active={page === "master-inventory-unit"}
                              onClick={() => {
                                setPage("master-inventory-unit");
                                setSidebarOpen(false);
                              }}
                            />
                            <SubNavItem
                              label="Packing Types"
                              shortcut="Ctrl+P"
                              active={page === "master-inventory-packing"}
                              onClick={() => {
                                setPage("master-inventory-packing");
                                setSidebarOpen(false);
                              }}
                            />
                            <SubNavItem
                              label="Godown Master"
                              shortcut="Alt+W"
                              active={page === "master-inventory-godowns" || page === "master-godowns"}
                              onClick={() => {
                                setPage("master-inventory-godowns");
                                setSidebarOpen(false);
                              }}
                            />
                          </div>
                        )}
                      </div>

                      <SubNavItem
                        label="Godowns"
                        shortcut="Alt+W"
                        active={page === "master-godowns" || page === "master-inventory-godowns"}
                        onClick={() => {
                          setPage("master-godowns");
                          setSidebarOpen(false);
                        }}
                      />

                      <SubNavItem
                        label="Users & Access"
                        shortcut="Ctrl+E"
                        active={page === "master-users"}
                        onClick={() => {
                          setPage("master-users");
                          setSidebarOpen(false);
                        }}
                      />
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
                <div className="space-y-1">
                  <button
                    type="button"
                    aria-expanded={vouchersOpen}
                    onMouseEnter={() => onPreloadPage?.("vouchers")}
                    onFocus={() => onPreloadPage?.("vouchers")}
                    onClick={() => setVouchersOpen((prev) => !prev)}
                    className={navBtnClass(vouchersActive)}
                  >
                    <Receipt size={18} className="shrink-0" />
                    <span className="truncate">Vouchers</span>
                    <span className="ml-auto shrink-0 opacity-75">
                      {vouchersOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </span>
                  </button>

                  {vouchersOpen && (
                    <div className="pl-3 ml-4 border-l border-sidebar-border space-y-1 py-1.5">
                      {isFeaturePermitted("vouchers-payment") && (
                        <SubNavItem
                          label="Payment Voucher"
                          shortcut="Ctrl+1"
                          active={page === "vouchers-payment"}
                          onClick={() => {
                            setPage("vouchers-payment");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {isFeaturePermitted("vouchers-receipt") && (
                        <SubNavItem
                          label="Receipt Voucher"
                          shortcut="Ctrl+2"
                          active={page === "vouchers-receipt"}
                          onClick={() => {
                            setPage("vouchers-receipt");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {isFeaturePermitted("vouchers-contra") && (
                        <SubNavItem
                          label="Contra Voucher"
                          shortcut="Ctrl+3"
                          active={page === "vouchers-contra"}
                          onClick={() => {
                            setPage("vouchers-contra");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {(isFeaturePermitted("vouchers-usd-contra") || isFeaturePermitted("vouchers-contra")) && (
                        <SubNavItem
                          label="USD Contra Voucher"
                          shortcut="Ctrl+6"
                          active={page === "vouchers-usd-contra"}
                          onClick={() => {
                            setPage("vouchers-usd-contra");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {isFeaturePermitted("vouchers-journal") && (
                        <SubNavItem
                          label="Journal Voucher"
                          shortcut="Ctrl+4"
                          active={page === "vouchers-journal"}
                          onClick={() => {
                            setPage("vouchers-journal");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      {hasAnyFeature(
                        "vouchers-receipt",
                        "vouchers-payment",
                        "vouchers-journal",
                        "vouchers-contra",
                        "vouchers-usd-contra"
                      ) && (
                        <SubNavItem
                          label="Voucher Register"
                          shortcut="Ctrl+5"
                          active={page === "vouchers-all" || page === "vouchers"}
                          onClick={() => {
                            setPage("vouchers-all");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      <SubNavItem
                        label="GST Submission"
                        shortcut="Alt+G"
                        active={page === "reports-gst-submission"}
                        onClick={() => {
                          setPage("reports-gst-submission");
                          setSidebarOpen(false);
                        }}
                      />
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
                <div className="space-y-1">
                  <button
                    type="button"
                    aria-expanded={reportsOpen}
                    onMouseEnter={() => onPreloadPage?.("reports")}
                    onFocus={() => onPreloadPage?.("reports")}
                    onClick={() => setReportsOpen((prev) => !prev)}
                    className={navBtnClass(reportsActive)}
                  >
                    <FileText size={18} className="shrink-0" />
                    <span className="truncate">Reports</span>
                    <span className="ml-auto shrink-0 opacity-75">
                      {reportsOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </span>
                  </button>

                  {reportsOpen && (
                    <div className="pl-3 ml-4 border-l border-sidebar-border space-y-1 py-1.5">
                      <SubNavItem
                        label="Profit & Loss"
                        shortcut="Alt+1"
                        active={page === "reports-pl"}
                        onClick={() => {
                          setPage("reports-pl");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Balance Sheet"
                        shortcut="Alt+2"
                        active={page === "reports-bs"}
                        onClick={() => {
                          setPage("reports-bs");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Trial Balance"
                        shortcut="Alt+3"
                        active={page === "reports-tb"}
                        onClick={() => {
                          setPage("reports-tb");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Ledger Report"
                        shortcut="Alt+4"
                        active={page === "reports-ledger"}
                        onClick={() => {
                          setPage("reports-ledger");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Group Report"
                        shortcut="Alt+5"
                        active={page === "reports-group"}
                        onClick={() => {
                          setPage("reports-group");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Accounts Payable"
                        shortcut="Alt+6"
                        active={page === "reports-payable"}
                        onClick={() => {
                          setPage("reports-payable");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Accounts Receivable"
                        shortcut="Alt+7"
                        active={page === "reports-receivable"}
                        onClick={() => {
                          setPage("reports-receivable");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Outstanding Summary"
                        shortcut="Alt+8"
                        active={page === "reports-outstanding"}
                        onClick={() => {
                          setPage("reports-outstanding");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Closing Stock"
                        shortcut="Alt+9"
                        active={page === "reports-closing-stock"}
                        onClick={() => {
                          setPage("reports-closing-stock");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Day Book"
                        shortcut="Alt+0"
                        active={page === "reports-day-book"}
                        onClick={() => {
                          setPage("reports-day-book");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Day End"
                        active={page === "reports-day-end"}
                        onClick={() => {
                          setPage("reports-day-end");
                          setSidebarOpen(false);
                        }}
                      />
                      {isFeaturePermitted("brs") && (
                        <SubNavItem
                          label="BRS (Bank Recon)"
                          shortcut="Alt+Shift+B"
                          active={page === "brs"}
                          onClick={() => {
                            setPage("brs");
                            setSidebarOpen(false);
                          }}
                        />
                      )}
                      <SubNavItem
                        label="Attendance Ledger"
                        shortcut="Ctrl+A"
                        active={page === "payroll-attendance"}
                        onClick={() => {
                          setPage("payroll-attendance");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Salary Sheet"
                        shortcut="Ctrl+S"
                        active={page === "payroll-salary-sheet"}
                        onClick={() => {
                          setPage("payroll-salary-sheet");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Salesperson Report"
                        active={page === "reports-sales-person"}
                        onClick={() => {
                          setPage("reports-sales-person");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Purchase Person Report"
                        active={page === "reports-purchase-person"}
                        onClick={() => {
                          setPage("reports-purchase-person");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Undercost Report"
                        active={page === "reports-under-cost"}
                        onClick={() => {
                          setPage("reports-under-cost");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Sales & Purchase"
                        active={
                          page === "reports-sales-purchase" ||
                          page === "reports-all" ||
                          page === "reports"
                        }
                        onClick={() => {
                          setPage("reports-sales-purchase");
                          setSidebarOpen(false);
                        }}
                      />
                      <SubNavItem
                        label="Spoilage Report"
                        active={page === "reports-spoilage"}
                        onClick={() => {
                          setPage("reports-spoilage");
                          setSidebarOpen(false);
                        }}
                      />
                    </div>
                  )}
                </div>
              </Fragment>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setPage(item.id);
                setSidebarOpen(false);
              }}
              onMouseEnter={() => onPreloadPage?.(item.id)}
              onFocus={() => onPreloadPage?.(item.id)}
              aria-current={active ? "page" : undefined}
              className={navBtnClass(active)}
            >
              <Icon size={18} className="shrink-0" />
              <span className="truncate">{item.label}</span>
              {item.shortcut ? <ShortcutTag label={item.shortcut} active={active} /> : null}
            </button>
          );
        })}
      </nav>

      <div className="px-4 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] border-t border-sidebar-border">
        <div className="text-[12.5px] font-semibold uppercase tracking-[0.04em] text-foreground/85 leading-snug">RJ Group of Companies</div>
        <div className="text-[11px] font-medium uppercase tracking-[0.04em] text-muted-foreground leading-snug mt-0.5">4 Branches, 16 Godowns</div>
      </div>
    </aside>
  );
}

export default memo(Sidebar);
