import {
  ArrowLeft, CreditCard, DollarSign, LogOut, Menu, Moon, Sun, User,
} from "lucide-react";
import { toast } from "sonner";
import { NAV_ITEMS, PRECONFIGURED_COMPANIES, ALL_COMPANIES_OBJECT, formatDDMMYYYY } from "../../utils/appUtils";

interface TopHeaderProps {
  page: string;
  previousPage?: string | null;
  onGoBack?: () => void;
  onSignOut?: () => void;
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
    case "dashboard": return "Dashboard";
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
    case "purchase-grn": return "Goods Receipt (GRN)";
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
    case "perishables": return "Perishable Spoilage";
    case "offers": return "Offers & Discounts";
    case "brs": return "Bank Reconciliation (BRS)";
    case "credit-recovery": return "Credit Recovery";
    case "vouchers-receipt": return "Receipt Voucher";
    case "vouchers-payment": return "Payment Voucher";
    case "vouchers-journal": return "Journal Voucher";
    case "vouchers-contra": return "Contra Voucher";
    case "vouchers-usd-contra": return "USD Contra Voucher";
    case "vouchers":
    case "vouchers-all": return "Accounts Vouchers";
    case "payroll-attendance":
    case "attendance": return "Attendance Ledger";
    case "payroll-salary-sheet":
    case "salary-sheet": return "Salary Sheet";
    case "master-accounts-groups": return "Account Groups";
    case "master-accounts-ledger": return "Account Ledgers";
    case "master-accounts-customer": return "Customers";
    case "master-accounts-supplier": return "Suppliers";
    case "master-inventory-items": return "Inventory Items";
    case "master-inventory-categories": return "Item Categories";
    case "master-inventory-unit": return "Units of Measure";
    case "master-inventory-packing": return "Packing Types";
    case "master-godowns":
    case "godowns":
    case "godown-hub":
    case "inventory-godowns": return "Godowns";
    case "master-users": return "Users & Access";
    case "reports-pl": return "Profit & Loss";
    case "reports-bs": return "Balance Sheet";
    case "reports-tb": return "Trial Balance";
    case "reports-ledger": return "Ledger Report";
    case "reports-group": return "Group Report";
    case "reports-payable": return "Accounts Payable";
    case "reports-receivable": return "Accounts Receivable";
    case "reports-outstanding": return "Outstanding Summary";
    case "reports-closing-stock": return "Closing Stock";
    case "reports-day-book": return "Day Book";
    case "reports-spoilage": return "Spoilage Report";
    case "reports-sales-person": return "Salesperson Report";
    case "reports-purchase-person": return "Purchase Person Report";
    case "reports-under-cost": return "Undercost Report";
    case "reports-sales-purchase": return "Sales & Purchase Report";
    case "reports-gst-submission": return "GST Submission";
    default:
      if (page.startsWith("master-")) return page.replace("master-", "").replace(/-/g, " ");
      if (page.startsWith("reports-")) return page.replace("reports-", "").replace(/-/g, " ");
      return NAV_ITEMS.find(n => n && n.id === page)?.label || "Dashboard";
  }
}

export default function TopHeader({
  page,
  previousPage,
  onGoBack,
  onSignOut,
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
  const activeCompObj =
    activeCompanyId === "all"
      ? ALL_COMPANIES_OBJECT
      : PRECONFIGURED_COMPANIES.find(c => c && c.id === activeCompanyId) || PRECONFIGURED_COMPANIES[0];
  const branchDotColor = activeCompObj?.themeHex || "#7c3aed";

  return (
    <header className="min-h-[52px] sm:min-h-[56px] border-b border-border bg-card flex flex-wrap lg:flex-nowrap items-center px-3 sm:px-5 py-1.5 gap-x-2.5 gap-y-1.5 flex-shrink-0 justify-between no-print w-full max-w-full overflow-x-clip">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
        <button
          type="button"
          className="lg:hidden inline-flex items-center justify-center min-w-[38px] min-h-[38px] -ml-1 text-muted-foreground hover:text-foreground hover:bg-secondary rounded-md transition-colors shrink-0 cursor-pointer"
          onClick={() => setSidebarOpen(true)}
          aria-label="Open navigation menu"
          title="Open navigation menu"
        >
          <Menu size={20} aria-hidden="true" />
        </button>

        {onGoBack && (
          <button
            type="button"
            onClick={onGoBack}
            aria-label={
              page === "dashboard"
                ? "Back (Sign out confirmation)"
                : `Back to ${getPageTitle(previousPage || "dashboard")}`
            }
            title={
              page === "dashboard"
                ? "Back (Sign out confirmation)"
                : `Back to ${getPageTitle(previousPage || "dashboard")}`
            }
            className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] sm:min-w-[36px] sm:min-h-[36px] border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground rounded-md transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
        )}

        <h1 className="text-[15px] sm:text-base md:text-[17px] font-semibold text-foreground uppercase tracking-[0.04em] truncate">
          {getPageTitle(page)}
        </h1>

        {(page === "sales" || page === "sales-billing") && (
          <div
            className="hidden md:flex border border-border bg-secondary p-0.5 rounded-md gap-0.5 ml-2 shrink-0"
            role="group"
            aria-label="Sales payment mode"
          >
            <button
              type="button"
              onClick={() => setSalesPaymentType("cash")}
              aria-pressed={salesPaymentType !== "credit"}
              className={`flex items-center gap-1.5 px-2.5 min-h-[30px] rounded text-xs font-medium transition-colors cursor-pointer ${
                salesPaymentType !== "credit"
                  ? "bg-card text-foreground shadow-2xs border border-border/80"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <DollarSign size={12} aria-hidden="true" /> Cash
            </button>
            <button
              type="button"
              onClick={() => setSalesPaymentType("credit")}
              aria-pressed={salesPaymentType === "credit"}
              className={`flex items-center gap-1.5 px-2.5 min-h-[30px] rounded text-xs font-medium transition-colors cursor-pointer ${
                salesPaymentType === "credit"
                  ? "bg-card text-foreground shadow-2xs border border-border/80"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <CreditCard size={12} aria-hidden="true" /> Credit
            </button>
          </div>
        )}

        {page === "purchase" && (
          <div
            className="hidden md:flex border border-border bg-secondary p-0.5 rounded-md gap-0.5 ml-2 shrink-0"
            role="group"
            aria-label="Purchase payment mode"
          >
            <button
              type="button"
              onClick={() => setPurchasePaymentType("cash")}
              aria-pressed={purchasePaymentType === "cash"}
              className={`flex items-center gap-1.5 px-2.5 min-h-[30px] rounded text-xs font-medium transition-colors cursor-pointer ${
                purchasePaymentType === "cash"
                  ? "bg-card text-foreground shadow-2xs border border-border/80"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <DollarSign size={12} aria-hidden="true" /> Cash
            </button>
            <button
              type="button"
              onClick={() => setPurchasePaymentType("credit")}
              aria-pressed={purchasePaymentType === "credit"}
              className={`flex items-center gap-1.5 px-2.5 min-h-[30px] rounded text-xs font-medium transition-colors cursor-pointer ${
                purchasePaymentType === "credit"
                  ? "bg-card text-foreground shadow-2xs border border-border/80"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <CreditCard size={12} aria-hidden="true" /> Credit
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 max-w-full">
        {/* Active Company Switcher */}
        <div className="flex items-center gap-2 bg-card border border-border hover:border-foreground/25 px-2 sm:px-2.5 min-h-[36px] rounded-md transition-colors max-w-[118px] sm:max-w-[235px]">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: branchDotColor }}
            aria-hidden="true"
          />
          <select
            value={activeCompanyId}
            onChange={e => handleSelectCompany(e.target.value)}
            aria-label="Switch active company branch"
            className="bg-transparent text-foreground text-xs font-medium focus:outline-none cursor-pointer w-full min-w-0 truncate"
            title="Switch active company branch"
          >
            <option value="all" className="bg-card text-foreground font-medium">
              All Branches (Read-only)
            </option>
            {PRECONFIGURED_COMPANIES.map(comp => (
              <option key={comp.id} value={comp.id} className="bg-card text-foreground">
                {comp.name} ({comp.godownCount} Godowns)
              </option>
            ))}
          </select>
        </div>

        {/* Active User Account Profile */}
        <button
          type="button"
          onClick={() => setIsLoginModalOpen(true)}
          aria-label={`Switch user account (current: ${currentUser?.employeeName || "System Admin"})`}
          className="inline-flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] px-2 sm:px-2.5 rounded-md bg-card hover:bg-secondary border border-border transition-colors text-xs cursor-pointer shrink-0"
          title="Switch employee account"
        >
          <User size={14} className="text-muted-foreground shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline font-medium text-foreground truncate max-w-[120px]">
            {currentUser?.employeeName || "System Admin"}
          </span>
          <span className="hidden xl:inline px-1.5 py-0.5 rounded bg-secondary text-muted-foreground text-[10px] font-medium">
            {currentUser?.role || "Admin"}
          </span>
        </button>

        {/* Light/Dark Theme Toggle */}
        <button
          type="button"
          onClick={() => setDarkMode(!darkMode)}
          aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
          aria-pressed={darkMode}
          className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] border border-border bg-card hover:bg-secondary rounded-md text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
          title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
        >
          {darkMode ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
        </button>

        {/* Sign Out */}
        <button
          type="button"
          onClick={() => {
            if (onSignOut) {
              onSignOut();
            } else {
              localStorage.removeItem("active_user_session");
              setAppState("intro");
              toast.info("Signed out.");
            }
          }}
          aria-label="Sign out"
          className="inline-flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] px-2 sm:px-2.5 border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground rounded-md text-xs font-medium transition-colors cursor-pointer shrink-0"
          title="Sign out"
        >
          <LogOut size={14} aria-hidden="true" />
          <span className="hidden xl:inline">Sign out</span>
        </button>

        <div className="text-xs font-mono text-muted-foreground hidden 2xl:block shrink-0 tabular-nums pl-1">
          {formatDDMMYYYY(new Date().toISOString().split("T")[0])}
        </div>
      </div>
    </header>
  );
}
