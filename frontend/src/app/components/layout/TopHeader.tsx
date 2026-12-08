import {
  Building, CreditCard, DollarSign, Lock, Menu, Moon, Sun, User,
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
  setIsLoginModalOpen: (v: boolean) => void;
  currentUser: any;
  darkMode: boolean;
  setDarkMode: (v: boolean) => void;
  setAppState: (s: "intro" | "login" | "main") => void;
}

function getPageTitle(page: string): string {
  switch (page) {
    case "dashboard": return "Dashboard Overview";
    case "sales-transfer": return "Stock Transfer";
    case "closing-stock-entry": return "Physical Stock Entry";
    case "sales-billing":
    case "sales": return "Sales Billing";
    case "sales-quotation": return "Sales Quotation";
    case "sales-delivery": return "Delivery Note";
    case "sales-credit": return "Credit Note";
    case "sales-pos": return "Quick POS Billing";
    case "sales-proforma": return "Proforma Invoice";
    case "purchase-billing":
    case "purchase": return "Purchase Billing";
    case "purchase-order": return "Purchase Order";
    case "purchase-grn": return "GRN (Goods Receive Note)";
    case "purchase-debit": return "Debit Note";
    case "purchase-spoilage": return "Spoilage Entry";
    case "logistics": return "Logistics";
    case "costing-inward":
    case "costing": return "Costing & Margins";
    case "costing-outward": return "Costing Outward";
    case "currency":
    case "currency-convert": return "Currency Converter";
    case "expiry":
    case "expiry-sale": return "Expiry Tracker";
    case "perishables": return "Perishable Monitor";
    case "offers": return "Offers & Discounts";
    case "credit-recovery": return "Credit Recovery";
    case "vouchers-receipt": return "Receipt Voucher";
    case "vouchers-payment": return "Payment Voucher";
    case "vouchers-journal": return "Journal Voucher";
    case "vouchers-contra": return "Contra Voucher";
    case "vouchers":
    case "vouchers-all": return "Accounts Vouchers";
    case "payroll-attendance":
    case "attendance": return "Attendance Ledger";
    case "payroll-salary-sheet":
    case "salary-sheet": return "Salary Sheet";
    case "master-accounts-groups": return "Groups Master";
    case "master-accounts-ledger": return "Ledger Master";
    case "master-accounts-customer": return "Customer Master";
    case "master-accounts-supplier": return "Supplier Master";
    case "master-inventory-items": return "Items Master";
    case "master-inventory-categories": return "Categories Master";
    case "master-inventory-unit": return "Unit Master";
    case "master-inventory-packing": return "Packing Type Master";
    case "master-godowns":
    case "godowns":
    case "godown-hub":
    case "inventory-godowns": return "Godown Hub";
    case "master-users": return "Users Master";
    case "reports-pl": return "Profit & Loss Report";
    case "reports-bs": return "Balance Sheet Report";
    case "reports-tb": return "Trial Balance Report";
    case "reports-ledger": return "Ledger Report";
    case "reports-group": return "Group Report";
    case "reports-payable": return "Accounts Payable";
    case "reports-receivable": return "Accounts Receivable";
    case "reports-outstanding": return "Outstanding OS";
    case "reports-closing-stock": return "Closing Stock Report";
    case "reports-day-book": return "Day Book Register";
    case "reports-spoilage": return "Spoilage Report";
    case "reports-sales-person": return "Sales Person Report";
    case "reports-purchase-person": return "Purchase Person Report";
    case "reports-under-cost": return "Undercost Report";
    case "reports-sales-purchase": return "Sales & Purchase Report";
    default:
      if (page.startsWith("master-")) return page.replace("master-", "").replace("-", " ");
      if (page.startsWith("reports-")) return page.replace("reports-", "").replace("-", " ");
      return NAV_ITEMS.find(n => n && n.id === page)?.label || "Dashboard Overview";
  }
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
  setIsLoginModalOpen,
  currentUser,
  darkMode,
  setDarkMode,
  setAppState,
}: TopHeaderProps) {
  const activeCompObj = PRECONFIGURED_COMPANIES.find(c => c && c.id === activeCompanyId);
  const badgeBg = activeCompObj?.badgeBg || "bg-emerald-500/10";
  const borderClass = activeCompObj?.borderClass || "border-emerald-500/30";
  const badgeText = activeCompObj?.badgeText || "text-emerald-700 dark:text-emerald-300";
  const iconClass = activeCompObj?.badgeText?.split(" ")[0] || "text-emerald-600";

  return (
    <header className="min-h-[56px] sm:min-h-[64px] border-b border-border bg-card flex flex-wrap lg:flex-nowrap items-center px-3 sm:px-5 py-2 gap-x-2 sm:gap-x-3 gap-y-2 flex-shrink-0 justify-between no-print shadow-sm w-full max-w-full overflow-x-clip">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
        <button
          type="button"
          className="lg:hidden inline-flex items-center justify-center min-w-[40px] min-h-[40px] -ml-1 text-muted-foreground hover:text-foreground hover:bg-secondary/50 rounded-lg transition-colors shrink-0 cursor-pointer"
          onClick={() => setSidebarOpen(true)}
          aria-label="Open navigation menu"
          title="Open navigation menu"
        >
          <Menu size={22} aria-hidden="true" />
        </button>

        {/* Page title heading */}
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-sm sm:text-lg md:text-xl font-black text-foreground font-serif tracking-wide sm:tracking-wider uppercase truncate">
            {getPageTitle(page)}
          </h1>
        </div>

        {/* Sales Page cash/credit toggle (desktop inline; wrapped cleanly on small screens) */}
        {(page === "sales" || page === "sales-billing") && (
          <div className="hidden md:flex border border-border bg-secondary/35 p-0.5 rounded-lg gap-0.5 ml-2 shrink-0" role="group" aria-label="Sales payment mode">
            <button
              type="button"
              onClick={() => setSalesPaymentType("cash")}
              aria-pressed={salesPaymentType === "cash"}
              className={`flex items-center gap-1.5 px-3 min-h-[36px] rounded-md text-xs font-mono font-bold transition-colors cursor-pointer ${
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
              aria-pressed={salesPaymentType === "credit"}
              className={`flex items-center gap-1.5 px-3 min-h-[36px] rounded-md text-xs font-mono font-bold transition-colors cursor-pointer ${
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
          <div className="hidden md:flex border border-border bg-secondary/35 p-0.5 rounded-lg gap-0.5 ml-2 shrink-0" role="group" aria-label="Purchase payment mode">
            <button
              type="button"
              onClick={() => setPurchasePaymentType("cash")}
              aria-pressed={purchasePaymentType === "cash"}
              className={`flex items-center gap-1.5 px-3 min-h-[36px] rounded-md text-xs font-mono font-medium transition-colors cursor-pointer ${
                purchasePaymentType === "cash"
                  ? "bg-primary text-primary-foreground shadow"
                  : "text-muted-foreground hover:bg-secondary/40"
              }`}
            >
              <DollarSign size={12} aria-hidden="true" /> Cash Purchase
            </button>
            <button
              type="button"
              onClick={() => setPurchasePaymentType("credit")}
              aria-pressed={purchasePaymentType === "credit"}
              className={`flex items-center gap-1.5 px-3 min-h-[36px] rounded-md text-xs font-mono font-medium transition-colors cursor-pointer ${
                purchasePaymentType === "credit"
                  ? "bg-accent text-accent-foreground shadow"
                  : "text-muted-foreground hover:bg-secondary/40"
              }`}
            >
              <CreditCard size={12} aria-hidden="true" /> Credit Purchase
            </button>
          </div>
        )}
      </div>

      {/* Right actions bar — responsive & zero overflow on 360px+ mobile */}
      <div className="flex items-center gap-1 sm:gap-2.5 shrink-0 max-w-full">
        {/* Active Company Switcher */}
        <div className={`flex items-center gap-1 ${badgeBg} border ${borderClass} px-1.5 sm:px-2 min-h-[38px] sm:min-h-[40px] rounded-lg transition-colors max-w-[104px] sm:max-w-[220px]`}>
          <Building size={14} className={`hidden sm:block ${iconClass} shrink-0`} aria-hidden="true" />
          <select
            value={activeCompanyId}
            onChange={e => handleSelectCompany(e.target.value)}
            aria-label="Switch active company branch"
            className={`bg-transparent ${badgeText} font-mono text-xs font-bold focus:outline-none cursor-pointer w-full min-w-0 truncate`}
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

        {/* Active User Account Profile Pill */}
        <button
          type="button"
          onClick={() => setIsLoginModalOpen(true)}
          aria-label={`Switch user account (current: ${currentUser?.employeeName || "System Admin"})`}
          className="inline-flex items-center justify-center gap-1.5 min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] px-1.5 sm:px-2.5 rounded-lg bg-primary/10 hover:bg-primary/20 border border-primary/30 transition-colors text-xs font-mono cursor-pointer shrink-0"
          title="Click to Switch User Account / Re-login"
        >
          <User size={15} className="text-primary shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline font-bold text-foreground truncate max-w-[110px]">
            {currentUser?.employeeName || "System Admin"}
          </span>
          <span className="hidden xl:inline px-1.5 py-0.5 rounded bg-primary text-primary-foreground text-[9px] font-bold uppercase">
            {currentUser?.role || "Admin"}
          </span>
        </button>

        {/* Light/Dark Theme Toggle */}
        <button
          type="button"
          onClick={() => setDarkMode(!darkMode)}
          aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
          aria-pressed={darkMode}
          className="inline-flex items-center justify-center min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] border border-border bg-card hover:bg-secondary/40 rounded-lg text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
          title={darkMode ? "Switch to Light Theme" : "Switch to Dark Theme"}
        >
          {darkMode ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
        </button>

        {/* Logout */}
        <button
          type="button"
          onClick={() => {
            localStorage.removeItem("active_user_session");
            setAppState("intro");
            toast.info("Logged out. Returned to Intro Splash Screen.");
          }}
          aria-label="Logout and return to login screen"
          className="inline-flex items-center justify-center gap-1.5 min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] px-2 sm:px-2.5 border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 rounded-lg text-xs font-mono font-bold transition-colors cursor-pointer shrink-0"
          title="Logout & Return to Intro Animation / Login Screen"
        >
          <Lock size={14} aria-hidden="true" />
          <span className="hidden xl:inline">Logout</span>
        </button>

        <div className="text-xs font-mono text-muted-foreground hidden 2xl:block shrink-0 tabular-nums">
          {formatDDMMYYYY(new Date().toISOString().split("T")[0])}
        </div>
      </div>
    </header>
  );
}
