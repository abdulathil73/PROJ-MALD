import {
  Building, CreditCard, DollarSign, Lock, Menu, Mic, Moon, Sun, User,
} from "lucide-react";
import { toast } from "sonner";
import { NAV_ITEMS, PRECONFIGURED_COMPANIES, formatDDMMYYYY } from "../../utils/appUtils";

interface TopHeaderProps {
  page: string;
  setSidebarOpen: (v: boolean) => void;
  salesPaymentType: "cash" | "card" | "transfer" | "credit";
  setSalesPaymentType: (t: "cash" | "card" | "transfer" | "credit") => void;
  purchasePaymentType: "cash" | "card" | "transfer" | "credit";
  setPurchasePaymentType: (t: "cash" | "card" | "transfer" | "credit") => void;
  activeCompanyId: string;
  handleSelectCompany: (id: string) => void;
  setIsVoiceInvoiceModalOpen: (v: boolean) => void;
  setIsLoginModalOpen: (v: boolean) => void;
  currentUser: any;
  darkMode: boolean;
  setDarkMode: (v: boolean) => void;
  setAppState: (s: "intro" | "login" | "main") => void;
}

export default function TopHeader({
  page,
  setSidebarOpen,
  salesPaymentType,
  setSalesPaymentType,
  purchasePaymentType,
  setPurchasePaymentType,
  activeCompanyId,
  handleSelectCompany,
  setIsVoiceInvoiceModalOpen,
  setIsLoginModalOpen,
  currentUser,
  darkMode,
  setDarkMode,
  setAppState,
}: TopHeaderProps) {
  return (
        <header className="h-16 border-b border-border bg-card flex items-center px-6 gap-4 flex-shrink-0 justify-between no-print shadow-sm">
          <div className="flex items-center gap-3 min-w-0">
            <button
              className="lg:hidden text-muted-foreground hover:text-foreground p-1 rounded-lg"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={22} />
            </button>
            {/* Page title heading - Exactly matching side navigation bar label with bold large font */}
            <div className="flex items-center gap-3 shrink-0">
              <h1 className="text-lg md:text-xl font-black text-foreground font-serif tracking-wider uppercase whitespace-nowrap">
                {
                  page === "dashboard" ? "Dashboard Overview" :
                  page === "sales-transfer" ? "Stock Transfer" :
                  page === "closing-stock-entry" ? "Physical Stock Entry" :
                  page === "sales-billing" || page === "sales" ? "Sales Billing" :
                  page === "sales-quotation" ? "Sales Quotation" :
                  page === "sales-delivery" ? "Delivery Note" :
                  page === "sales-credit" ? "Credit Note" :
                  page === "sales-pos" ? "Quick POS Billing" :
                  page === "sales-proforma" ? "Proforma Invoice" :
                  page === "purchase-billing" || page === "purchase" ? "Purchase Billing" :
                  page === "purchase-order" ? "Purchase Order" :
                  page === "purchase-grn" ? "GRN (Goods Receive Note)" :
                  page === "purchase-debit" ? "Debit Note" :
                  page === "purchase-spoilage" ? "Spoilage Entry" :
                  page === "costing-inward" || page === "costing" ? "Costing & Margins" :
                  page === "costing-outward" ? "Costing Outward" :
                  page === "currency" || page === "currency-convert" ? "Currency Converter" :
                  page === "expiry" || page === "expiry-sale" ? "Expiry Tracker" :
                  page === "perishables" ? "Perishable Monitor" :
                  page === "offers" ? "Offers & Discounts" :
                  page === "credit-recovery" ? "Credit Recovery" :
                  page === "vouchers-receipt" ? "Receipt Voucher" :
                  page === "vouchers-payment" ? "Payment Voucher" :
                  page === "vouchers-journal" ? "Journal Voucher" :
                  page === "vouchers-contra" ? "Contra Voucher" :
                  page === "vouchers" || page === "vouchers-all" ? "Accounts Vouchers" :
                  page === "payroll-attendance" || page === "attendance" ? "Attendance Ledger" :
                  page === "payroll-salary-sheet" || page === "salary-sheet" ? "Salary Sheet" :
                  page === "master-accounts-groups" ? "Groups Master" :
                  page === "master-accounts-ledger" ? "Ledger Master" :
                  page === "master-accounts-customer" ? "Customer Master" :
                  page === "master-accounts-supplier" ? "Supplier Master" :
                  page === "master-inventory-items" ? "Items Master" :
                  page === "master-inventory-categories" ? "Categories Master" :
                  page === "master-inventory-unit" ? "Unit Master" :
                  page === "master-inventory-packing" ? "Packing Type Master" :
                  page === "master-godowns" || page === "godowns" || page === "godown-hub" || page === "inventory-godowns" ? "Godown Hub" :
                  page === "master-users" ? "Users Master" :
                  page === "reports-pl" ? "Profit & Loss Report" :
                  page === "reports-bs" ? "Balance Sheet Report" :
                  page === "reports-tb" ? "Trial Balance Report" :
                  page === "reports-ledger" ? "Ledger Report" :
                  page === "reports-group" ? "Group Report" :
                  page === "reports-payable" ? "Accounts Payable" :
                  page === "reports-receivable" ? "Accounts Receivable" :
                  page === "reports-outstanding" ? "Outstanding OS" :
                  page === "reports-closing-stock" ? "Closing Stock Report" :
                  page === "reports-day-book" ? "Day Book Register" :
                  page === "reports-spoilage" ? "Spoilage Report" :
                  page === "reports-sales-person" ? "Sales Person Report" :
                  page === "reports-purchase-person" ? "Purchase Person Report" :
                  page === "reports-under-cost" ? "Undercost Report" :
                  page === "reports-sales-purchase" ? "Sales & Purchase Report" :
                  page.startsWith("master-") ? page.replace("master-", "").replace("-", " ") :
                  page.startsWith("reports-") ? page.replace("reports-", "").replace("-", " ") :
                  (NAV_ITEMS.find(n => n && n.id === page)?.label || "Dashboard Overview")
                }
              </h1>
            </div>

            {/* Sales Page cash/credit toggle */}
            {(page === "sales" || page === "sales-billing") && (
              <div className="flex border border-border bg-secondary/35 p-0.5 rounded-lg gap-0.5 ml-2 md:ml-4">
                <button
                  type="button"
                  onClick={() => setSalesPaymentType("cash")}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-mono font-bold transition-all ${
                    salesPaymentType === "cash" 
                      ? "bg-emerald-600 text-white shadow" 
                      : "text-muted-foreground hover:bg-secondary/40"
                  }`}
                >
                  💵 Cash
                </button>
                <button
                  type="button"
                  onClick={() => setSalesPaymentType("credit")}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-mono font-bold transition-all ${
                    salesPaymentType === "credit" 
                      ? "bg-amber-600 text-white shadow" 
                      : "text-muted-foreground hover:bg-secondary/40"
                  }`}
                >
                  📝 Credit
                </button>
              </div>
            )}

            {/* Purchase Page cash/credit toggle */}
            {page === "purchase" && (
              <div className="flex border border-border bg-secondary/35 p-0.5 rounded-lg gap-0.5 ml-2 md:ml-4">
                <button
                  onClick={() => setPurchasePaymentType("cash")}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-[10px] font-mono font-medium transition-all ${
                    purchasePaymentType === "cash" 
                      ? "bg-primary text-primary-foreground shadow" 
                      : "text-muted-foreground hover:bg-secondary/40"
                  }`}
                >
                  <DollarSign size={11} /> Cash Purchase
                </button>
                <button
                  onClick={() => setPurchasePaymentType("credit")}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-[10px] font-mono font-medium transition-all ${
                    purchasePaymentType === "credit" 
                      ? "bg-accent text-accent-foreground shadow" 
                      : "text-muted-foreground hover:bg-secondary/40"
                  }`}
                >
                  <CreditCard size={11} /> Credit Purchase
                </button>
              </div>
            )}

            
          </div>

          <div className="flex items-center gap-3">
            {/* Active Company Switcher */}
            {(() => {
              const activeCompObj = PRECONFIGURED_COMPANIES.find(c => c && c.id === activeCompanyId);
              const badgeBg = activeCompObj?.badgeBg || "bg-emerald-500/10";
              const borderClass = activeCompObj?.borderClass || "border-emerald-500/30";
              const badgeText = activeCompObj?.badgeText || "text-emerald-700 dark:text-emerald-300";
              const iconClass = activeCompObj?.badgeText?.split(" ")[0] || "text-emerald-600";
              return (
                <div className={`flex items-center gap-1.5 ${badgeBg} border ${borderClass} p-1 rounded-lg transition-all`}>
                  <Building size={14} className={`${iconClass} ml-1`} />
                  <select
                    value={activeCompanyId}
                    onChange={e => handleSelectCompany(e.target.value)}
                    className={`bg-transparent ${badgeText} font-mono text-xs font-bold focus:outline-none cursor-pointer max-w-[200px] truncate`}
                    title="Switch Active Company Branch"
                  >
                    <option value="all" className="bg-card text-emerald-600 dark:text-emerald-400 font-bold">
                      🌐 ALL (Combined Enterprise Suite)
                    </option>
                    {PRECONFIGURED_COMPANIES.map(comp => (
                      <option key={comp.id} value={comp.id} className="bg-card text-foreground font-sans font-normal">
                        🏢 {comp.name} ({comp.godownCount} Godowns)
                      </option>
                    ))}
                  </select>
                </div>
              );
            })()}

            {/* Keyboard Shortcuts Helper Button removed (top header) */}

            {/* AI Order Slip Scanner Launcher Button removed (top header) */}

            {/* AI Voice Invoice Launcher Button */}
            <button
              type="button"
              onClick={() => setIsVoiceInvoiceModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-all text-xs font-mono font-bold shadow-md cursor-pointer"
              title="Open Voice AI Invoice Dictation Modal (Ctrl + Shift + V)"
            >
              <Mic size={14} />
              <span>Voice AI Invoice</span>
            </button>

            {/* Active User Account Profile Pill */}
            <button
              type="button"
              onClick={() => setIsLoginModalOpen(true)}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 border border-primary/30 transition-all text-xs font-mono"
              title="Click to Switch User Account / Re-login"
            >
              <User size={14} className="text-primary" />
              <span className="font-bold text-foreground truncate max-w-[120px]">{currentUser?.employeeName || "System Admin"}</span>
              <span className="px-1.5 py-0.5 rounded bg-primary text-primary-foreground text-[9px] font-bold uppercase">
                {currentUser?.role || "Admin"}
              </span>
            </button>

            <button
              onClick={() => setDarkMode(!darkMode)}
              className="p-2 border border-border bg-card hover:bg-secondary/30 rounded-lg text-muted-foreground hover:text-foreground transition-colors"
              title="Toggle Light/Dark Theme"
            >
              {darkMode ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            <button
              onClick={() => {
                localStorage.removeItem("active_user_session");
                setAppState("intro");
                toast.info("Logged out. Returned to Intro Splash Screen.");
              }}
              className="px-2.5 py-1.5 border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg text-xs font-mono font-bold flex items-center gap-1.5 transition-all cursor-pointer"
              title="Logout & Return to Intro Animation / Login Screen"
            >
              <Lock size={13} />
              <span className="hidden md:inline">Logout / Login Screen</span>
            </button>

            <div className="text-xs font-mono text-muted-foreground hidden sm:block">
              {formatDDMMYYYY(new Date().toISOString().split("T")[0])}
            </div>
          </div>
        </header>
  );
}
