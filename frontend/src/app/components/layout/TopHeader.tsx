import { memo } from "react";
import {
  ArrowLeft, CreditCard, DollarSign, Lock, LogOut, Menu, Moon, Sun, User,
} from "lucide-react";
import { toast } from "sonner";
import { NAV_ITEMS, PRECONFIGURED_COMPANIES, ALL_COMPANIES_OBJECT, formatDDMMYYYY } from "../../utils/appUtils";
import { getCompanyLogoUrl } from "../../utils/companyLogos";
import type { LiveSyncStatus } from "../../utils/liveSyncClient";
import { Select } from "../SearchableSelect";

interface TopHeaderProps {
  page: string;
  previousPage?: string | null;
  onGoBack?: () => void;
  onSignOut?: () => void;
  setSidebarOpen: (v: boolean) => void;
  salesPaymentType: "cash" | "card" | "transfer" | "credit";
  setSalesPaymentType: (t: "cash" | "card" | "transfer" | "credit") => void;
  salesCashLocked?: boolean;
  salesCashLockMessage?: string;
  purchasePaymentType: "cash" | "card" | "transfer" | "credit";
  setPurchasePaymentType: (t: "cash" | "card" | "transfer" | "credit") => void;
  activeCompanyId: string;
  handleSelectCompany: (id: string) => void;
  setIsLoginModalOpen: (v: boolean) => void;
  currentUser: any;
  darkMode: boolean;
  setDarkMode: (v: boolean) => void;
  uppercaseMode?: boolean;
  onToggleUppercaseMode?: () => void;
  setAppState: (s: "intro" | "login" | "main") => void;
  liveSyncStatus?: LiveSyncStatus;
  lastLiveSyncAt?: string | null;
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
    case "reports-day-end": return "Day End Report";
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

function TopHeader({
  page,
  previousPage,
  onGoBack,
  onSignOut,
  setSidebarOpen,
  salesPaymentType,
  setSalesPaymentType,
  salesCashLocked = false,
  salesCashLockMessage = "",
  purchasePaymentType,
  setPurchasePaymentType,
  activeCompanyId,
  handleSelectCompany,
  setIsLoginModalOpen,
  currentUser,
  darkMode,
  setDarkMode,
  uppercaseMode = false,
  onToggleUppercaseMode,
  setAppState,
  liveSyncStatus = "live",
  lastLiveSyncAt = null,
}: TopHeaderProps) {
  const activeCompObj =
    activeCompanyId === "all"
      ? ALL_COMPANIES_OBJECT
      : PRECONFIGURED_COMPANIES.find(c => c && c.id === activeCompanyId) || PRECONFIGURED_COMPANIES[0];
  const branchDotColor = activeCompObj?.themeHex || "#7c3aed";
  const lastSyncFormatted = lastLiveSyncAt
    ? (() => {
        try {
          return new Date(lastLiveSyncAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        } catch {
          return "";
        }
      })()
    : "";
  const liveSyncTitle =
    liveSyncStatus === "live"
      ? `Live sync active — changes by other users appear automatically without refreshing${lastSyncFormatted ? ` (last synced ${lastSyncFormatted})` : ""}`
      : liveSyncStatus === "reconnecting"
      ? "Reconnecting to live sync..."
      : "Live sync offline";

  const showMobileSalesToggle = page === "sales" || page === "sales-billing";
  const showMobilePurchaseToggle = page === "purchase" || page === "purchase-billing";

  return (
    <header className="border-b border-border bg-card flex flex-col sm:flex-row sm:min-h-[56px] sm:items-center sm:justify-between px-3 sm:px-5 pt-[calc(0.375rem+env(safe-area-inset-top,0px))] pb-1.5 sm:py-1.5 gap-y-1.5 sm:gap-x-3 flex-shrink-0 no-print w-full max-w-full overflow-x-clip">
      {/* Row 1 (Mobile) / Left Section (Tablet & Desktop): Menu, Back, Title, Payment Mode */}
      <div className="flex items-center justify-between gap-2 min-w-0 sm:flex-1">
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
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

          <h1 className="text-[14px] sm:text-base md:text-[17px] font-semibold text-foreground uppercase tracking-[0.03em] truncate min-w-0 flex-1">
            {getPageTitle(page)}
          </h1>

          {(page === "sales" || page === "sales-billing") && (
            <div
              className="hidden xl:flex border border-border bg-secondary p-0.5 rounded-md gap-0.5 ml-2 shrink-0"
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
                disabled={salesCashLocked}
                aria-disabled={salesCashLocked}
                title={salesCashLocked ? (salesCashLockMessage || "Cash invoices only") : "Switch to Credit billing"}
                onClick={() => {
                  if (salesCashLocked) {
                    toast.warning(salesCashLockMessage || "Cash invoices cannot be changed to Credit.", {
                      id: "sales-cash-only-lock",
                    });
                    return;
                  }
                  setSalesPaymentType("credit");
                }}
                aria-pressed={salesPaymentType === "credit"}
                className={`flex items-center gap-1.5 px-2.5 min-h-[30px] rounded text-xs font-medium transition-colors ${
                  salesCashLocked
                    ? "text-muted-foreground/45 cursor-not-allowed opacity-60"
                    : salesPaymentType === "credit"
                    ? "bg-card text-foreground shadow-2xs border border-border/80 cursor-pointer"
                    : "text-muted-foreground hover:text-foreground cursor-pointer"
                }`}
              >
                {salesCashLocked ? (
                  <Lock size={11} aria-hidden="true" />
                ) : (
                  <CreditCard size={12} aria-hidden="true" />
                )}{" "}
                Credit
              </button>
            </div>
          )}

          {page === "purchase" && (
            <div
              className="hidden xl:flex border border-border bg-secondary p-0.5 rounded-md gap-0.5 ml-2 shrink-0"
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

        {/* Mobile-only compact icon actions aligned right on Row 1 */}
        <div className="flex sm:hidden items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setIsLoginModalOpen(true)}
            aria-label={`Switch user account (current: ${currentUser?.employeeName || "System Admin"})`}
            className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] rounded-md bg-card hover:bg-secondary border border-border transition-colors cursor-pointer shrink-0"
            title="Switch employee account"
          >
            <User size={14} className="text-muted-foreground" aria-hidden="true" />
          </button>

          {onToggleUppercaseMode && (
            <button
              type="button"
              onClick={onToggleUppercaseMode}
              aria-label={uppercaseMode ? "Disable Capital Letters (ALL CAPS) mode" : "Enable Capital Letters (ALL CAPS) mode"}
              aria-pressed={uppercaseMode}
              className={`inline-flex items-center justify-center min-w-[34px] min-h-[34px] px-1.5 border rounded-md text-[11px] font-bold tracking-tight transition-colors cursor-pointer shrink-0 ${
                uppercaseMode
                  ? "border-primary bg-primary text-primary-foreground shadow-2xs"
                  : "border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground"
              }`}
              title={
                uppercaseMode
                  ? "Capital Letters (ALL CAPS) ON — click to switch back to normal case"
                  : "Convert small letters to CAPITAL LETTERS (ALL CAPS)"
              }
            >
              {uppercaseMode ? "AA" : "Aa"}
            </button>
          )}

          <button
            type="button"
            onClick={() => setDarkMode(!darkMode)}
            aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
            aria-pressed={darkMode}
            className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] border border-border bg-card hover:bg-secondary rounded-md text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
            title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
          >
            {darkMode ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
          </button>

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
            className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground rounded-md transition-colors cursor-pointer shrink-0"
            title="Sign out"
          >
            <LogOut size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Row 2 (Mobile <640px): Full-width readable Branch Switcher + Right Section (Tablet & Desktop >=640px) */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 w-full sm:w-auto max-w-full pt-1 border-t border-border/60 sm:pt-0 sm:border-t-0">
        {/* Real-time Live Sync Status Pill */}
        <span
          role="status"
          aria-live="polite"
          title={liveSyncTitle}
          className={`inline-flex items-center gap-1.5 px-2 min-h-[30px] sm:min-h-[36px] rounded-md border text-[11px] font-semibold select-none shrink-0 ${
            liveSyncStatus === "live"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : liveSyncStatus === "reconnecting"
              ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              : "border-border bg-secondary text-muted-foreground"
          }`}
        >
          <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
            {liveSyncStatus === "live" && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            )}
            <span
              className={`relative inline-flex rounded-full h-2 w-2 ${
                liveSyncStatus === "live"
                  ? "bg-emerald-500"
                  : liveSyncStatus === "reconnecting"
                  ? "bg-amber-500 animate-pulse"
                  : "bg-muted-foreground/60"
              }`}
            />
          </span>
          <span className="hidden md:inline">
            {liveSyncStatus === "live" ? "Live" : liveSyncStatus === "reconnecting" ? "Syncing" : "Offline"}
          </span>
        </span>

        {/* Active Company Switcher */}
        <div className="flex items-center gap-2 bg-card border border-border hover:border-foreground/25 px-2.5 min-h-[36px] rounded-md transition-colors flex-1 min-w-0 sm:flex-initial sm:max-w-[195px] lg:max-w-[245px]">
          {getCompanyLogoUrl(activeCompanyId) ? (
            <img
              src={getCompanyLogoUrl(activeCompanyId)!}
              alt={`${activeCompObj?.name || "Company"} logo`}
              className="w-7 h-5 rounded-sm bg-white object-contain p-0.5 border border-border/60 shrink-0"
            />
          ) : (
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: branchDotColor }}
              aria-hidden="true"
            />
          )}
          <Select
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
          </Select>
        </div>

        {(showMobileSalesToggle || showMobilePurchaseToggle) && (
          <div
            className="flex sm:hidden border border-border bg-secondary p-0.5 rounded-md gap-0.5 shrink-0"
            role="group"
            aria-label={showMobileSalesToggle ? "Sales payment mode" : "Purchase payment mode"}
          >
            <button
              type="button"
              onClick={() =>
                showMobileSalesToggle ? setSalesPaymentType("cash") : setPurchasePaymentType("cash")
              }
              aria-pressed={
                showMobileSalesToggle ? salesPaymentType !== "credit" : purchasePaymentType === "cash"
              }
              className={`px-2 min-h-[30px] rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                (showMobileSalesToggle ? salesPaymentType !== "credit" : purchasePaymentType === "cash")
                  ? "bg-card text-foreground shadow-2xs border border-border/80"
                  : "text-muted-foreground"
              }`}
            >
              Cash
            </button>
            <button
              type="button"
              disabled={showMobileSalesToggle && salesCashLocked}
              aria-disabled={showMobileSalesToggle && salesCashLocked}
              title={
                showMobileSalesToggle && salesCashLocked
                  ? (salesCashLockMessage || "Cash invoices only")
                  : "Switch to Credit"
              }
              onClick={() => {
                if (showMobileSalesToggle && salesCashLocked) {
                  toast.warning(salesCashLockMessage || "Cash invoices cannot be changed to Credit.", {
                    id: "sales-cash-only-lock",
                  });
                  return;
                }
                if (showMobileSalesToggle) setSalesPaymentType("credit");
                else setPurchasePaymentType("credit");
              }}
              aria-pressed={
                showMobileSalesToggle ? salesPaymentType === "credit" : purchasePaymentType === "credit"
              }
              className={`px-2 min-h-[30px] rounded text-[11px] font-semibold transition-colors inline-flex items-center gap-1 ${
                showMobileSalesToggle && salesCashLocked
                  ? "text-muted-foreground/45 cursor-not-allowed opacity-60"
                  : (showMobileSalesToggle ? salesPaymentType === "credit" : purchasePaymentType === "credit")
                  ? "bg-card text-foreground shadow-2xs border border-border/80 cursor-pointer"
                  : "text-muted-foreground cursor-pointer"
              }`}
            >
              {showMobileSalesToggle && salesCashLocked && <Lock size={10} aria-hidden="true" />}
              Credit
            </button>
          </div>
        )}

        {/* Active User Account Profile (Tablet & Desktop) */}
        <button
          type="button"
          onClick={() => setIsLoginModalOpen(true)}
          aria-label={`Switch user account (current: ${currentUser?.employeeName || "System Admin"})`}
          className="hidden sm:inline-flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] px-2 lg:px-2.5 rounded-md bg-card hover:bg-secondary border border-border transition-colors text-xs cursor-pointer shrink-0"
          title="Switch employee account"
        >
          <User size={14} className="text-muted-foreground shrink-0" aria-hidden="true" />
          <span className="hidden lg:inline font-medium text-foreground truncate max-w-[120px]">
            {currentUser?.employeeName || "System Admin"}
          </span>
          <span className="hidden xl:inline px-1.5 py-0.5 rounded bg-secondary text-muted-foreground text-[10px] font-medium">
            {currentUser?.role || "Admin"}
          </span>
        </button>

        {/* Auto Capital Letters (ALL CAPS) Toggle (Tablet & Desktop) */}
        {onToggleUppercaseMode && (
          <button
            type="button"
            onClick={onToggleUppercaseMode}
            aria-label={uppercaseMode ? "Disable Capital Letters (ALL CAPS) mode" : "Enable Capital Letters (ALL CAPS) mode"}
            aria-pressed={uppercaseMode}
            className={`hidden sm:inline-flex items-center justify-center min-w-[36px] min-h-[36px] px-2 border rounded-md text-xs font-bold tracking-tight transition-colors cursor-pointer shrink-0 ${
              uppercaseMode
                ? "border-primary bg-primary text-primary-foreground shadow-2xs"
                : "border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground"
            }`}
            title={
              uppercaseMode
                ? "Capital Letters (ALL CAPS) ON — typed text automatically converts to CAPITAL LETTERS"
                : "Convert small letters to CAPITAL LETTERS (ALL CAPS)"
            }
          >
            {uppercaseMode ? "AA" : "Aa"}
          </button>
        )}

        {/* Light/Dark Theme Toggle (Tablet & Desktop) */}
        <button
          type="button"
          onClick={() => setDarkMode(!darkMode)}
          aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
          aria-pressed={darkMode}
          className="hidden sm:inline-flex items-center justify-center min-w-[36px] min-h-[36px] border border-border bg-card hover:bg-secondary rounded-md text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
          title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
        >
          {darkMode ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
        </button>

        {/* Sign Out (Tablet & Desktop) */}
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
          className="hidden sm:inline-flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] px-2.5 border border-border bg-card hover:bg-secondary text-muted-foreground hover:text-foreground rounded-md text-xs font-medium transition-colors cursor-pointer shrink-0"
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

export default memo(TopHeader);
