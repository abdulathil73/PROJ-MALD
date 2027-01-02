import { useState, useEffect, useMemo, useRef, useCallback, memo } from "react";
import { SlidersHorizontal, AlertTriangle, Eye, Edit, Trash2, Plus, PlusCircle, Tag, Lock, User, Globe, ShieldCheck, Heart, DollarSign, Calendar, FileText, Download, Upload, Search, X } from "lucide-react";
import { toast } from "sonner";
import {
  getPackingMultiplier,
  getProductRecordedBuyPrice,
  isKgFractionalPacking,
  isSellingPriceBlockedBelowCost,
  resolvePackingEnterTarget,
  validateItemPackingOptions,
} from "../packingUtils";
import { isRemovedProduct } from "../utils/storageBootstrap";
import { PRECONFIGURED_COMPANIES, fmtAmount, formatDDMMYYYY } from "../utils/appUtils";
import { DDMMYYYYDateInput } from "../components/SharedWidgets";
import { MasterFormUploadModal } from "../components/MasterFormUploadModal";
import {
  downloadBlankDigitalFormHtml,
  downloadBlankMasterFormPdf,
  type MasterFormType,
} from "../utils/masterFormUtils";
import { ACCESS_MODES, computeAccessWindow, formatAccessDate, getAccessState, toDateInput, type AccessMode } from "../utils/userAccess";
import { useDraftRestoredNotice, useDraftState } from "../utils/useDraftState";
import { notifyMasterLedgersUpdated } from "../utils/masterLedgers";
import {
  formatCreditLimitForEdit,
  parseOptionalCreditAmount,
  parseOptionalCreditDays,
  sanitizeCreditAmountInput,
  sanitizeCreditDaysInput,
  type CreditLimitFieldValue,
} from "../utils/creditLimitUtils";
import { Select, InlineTypeaheadSelect } from "../components/SearchableSelect";
import { LIVE_SYNC_DOM_EVENT, type LiveSyncBatchDetail } from "../utils/liveSyncClient";
import {
  DEFAULT_PARTNER_COUNTRY,
  combineAddressWithCountry,
  findDuplicateGstMatches,
  normalizePartnerCountry,
} from "../utils/partnerGstUtils";
import { DuplicateGstWarningBanner } from "../components/DuplicateGstWarningBanner";

// ─── TYPES ───────────────────────────────────────────────────────────────────

interface Product {
  id: string;
  name: string;
  category: string;
  unit: string;
  packingType?: string;
  packingTypes?: string[];
  buyPrice: number;
  sellPrice: number;
  gstPercent?: number;
  godownStocks?: Record<string, number>;
}

interface Customer {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  whatsappNumber?: string;
  viberNumber?: string;
  /** Viber user id, used by automatic credit reminders (customer must subscribe to the company Viber bot). */
  viberId?: string;
  address?: string;
  country?: string;
  gstNo?: string;
  creditLimitDays?: number;
  creditLimitAmount?: number;
}

interface Supplier {
  id: string;
  name: string;
  address: string;
  country?: string;
  phone: string;
  gstNo: string;
  currency?: "USD" | "MVR" | string;
  email?: string;
  creditLimitDays?: number;
  creditLimitAmount?: number;
}

interface GroupItem { id: string; code: string; name: string; type: string; description: string; nature?: string; }
interface LedgerItem { id: string; code: string; name: string; group: string; openingBalance: number; description: string; }
interface CategoryItem { id: string; name: string; hsnCode: string; gstRate: number; description: string; }
interface UnitItem { id: string; shortName: string; fullName: string; decimalPlaces: number; }
interface PackingItem { id: string; name: string; capacityKg: number; capacityUnit?: string; material: string; notes: string; }
interface GodownMasterItem {
  id: string;
  code: string;
  name: string;
  location: string;
  temperature: string;
  capacityKg: number;
  managerName: string;
  status: string;
  notes?: string;
}

export interface UserItem {
  id: string;
  employeeId: string;
  employeeName: string;
  passportNumber: string;
  passportIssue: string;
  passportExpiry: string;
  workPermitNumber: string;
  workPermitIssue: string;
  workPermitExpiry: string;
  visaNumber: string;
  visaIssue: string;
  visaExpiry: string;
  insuranceNumber: string;
  insuranceIssue: string;
  insuranceExpiry: string;
  healthMedicalNumber: string;
  healthMedicalIssue: string;
  healthMedicalExpiry: string;
  dateOfBirth: string;
  dateOfJoin: string;
  dateOfRejoin: string;
  basicSalary: number;
  allowances: number;
  overtime: number;
  totalSalary: number;
  role: string;
  responsibility: string;
  password?: string;
  allowedFeatures?: string[];
  featurePermissions?: Record<string, FeaturePermissionLevel>;
  /** Time-limited access: how long this user may sign in. */
  accessMode?: AccessMode;
  accessStart?: string;
  accessEnd?: string;
  accountStatus?: "active" | "deactivated";
}

export interface FeaturePermissionLevel {
  edit: boolean;
  display: boolean;
  delete: boolean;
}

export interface FeaturePermissionOption {
  id: string;
  name: string;
  category: string;
  icon: string;
  description: string;
}

export const ALL_WEBSITE_FEATURES: FeaturePermissionOption[] = [
  // ── DASHBOARD OVERVIEW ────────────────
  { id: "dashboard", name: "Dashboard & Executive Analytics", category: "DASHBOARD OVERVIEW", icon: "", description: "Multi-company metrics, live revenue & stock KPIs" },
  
  // ── SALES COCKPIT ─────────────────────
  { id: "sales-billing", name: "Sales Billing / Tax Invoice (Cash & Credit)", category: "SALES COCKPIT", icon: "", description: "Create tax invoices & print sales bills" },
  { id: "sales-quotation", name: "Sales Quotation Console", category: "SALES COCKPIT", icon: "", description: "Create price estimates & client quotations" },
  { id: "sales-proforma", name: "Proforma Invoice", category: "SALES COCKPIT", icon: "", description: "Generate proforma billing bills" },
  { id: "sales-delivery", name: "Delivery Note / Chalan", category: "SALES COCKPIT", icon: "", description: "Issue stock dispatch delivery notes" },
  { id: "sales-transfer", name: "Stock Transfer", category: "SALES COCKPIT", icon: "", description: "Inter-company & Godown stock transfers" },
  { id: "sales-credit-note", name: "Credit Note", category: "SALES COCKPIT", icon: "", description: "Issue sales return credit notes" },
  { id: "sales-pos", name: "Quick POS Billing", category: "SALES COCKPIT", icon: "", description: "Rapid point-of-sale cash checkout" },

  // ── PURCHASE MANAGEMENT ────────────────
  { id: "purchase-order", name: "Purchase Order (PO)", category: "PURCHASE MANAGEMENT", icon: "", description: "Create supplier procurement POs" },
  { id: "purchase-grn", name: "GRN (Receipt Note)", category: "PURCHASE MANAGEMENT", icon: "", description: "Inward goods receipt notes" },
  { id: "purchase-bill", name: "Purchase Invoices / Bills", category: "PURCHASE MANAGEMENT", icon: "", description: "Record inward supplier purchase invoices" },
  { id: "sales-debit-note", name: "Debit Note", category: "PURCHASE MANAGEMENT", icon: "", description: "Issue supplier return debit notes" },
  { id: "purchase-spoilage", name: "Spoilage & Damage Entry", category: "PURCHASE MANAGEMENT", icon: "", description: "Log damaged goods & cargo adjustments" },

  // ── STOCK INVENTORY ────────────────────
  { id: "inventory-items", name: "Inventory Catalog & Prices", category: "STOCK INVENTORY", icon: "", description: "Item rates, buying/selling price lists" },
  { id: "logistics", name: "Logistics & Upcoming Deliveries", category: "STOCK INVENTORY", icon: "", description: "Track upcoming purchase deliveries & expected shipment dates" },
  { id: "inventory-godowns", name: "Godown & Warehouse Tracker", category: "STOCK INVENTORY", icon: "", description: "Track stocks across Godowns A through R" },
  { id: "inventory-spoilage", name: "Spoilage & Wastage Entry", category: "STOCK INVENTORY", icon: "", description: "Log damaged goods & inventory adjustments" },

  // ── COSTING & MARGINS ──────────────────
  { id: "costing", name: "Costing & Margins Analysis", category: "COSTING & MARGINS", icon: "", description: "Landed cost breakdown, freight allocation & margin calculator" },
  { id: "currency-convert", name: "Multi-Currency Converter", category: "COSTING & MARGINS", icon: "", description: "Live conversion table (MVR, INR, USD, AED, EUR) & trade pricer" },
  { id: "expiry", name: "Expiry & Shelf Life Tracker", category: "COSTING & MARGINS", icon: "", description: "Batch expiry dates, near-expiry alerts & spoilage prevention" },
  { id: "offers", name: "Offers & Promotional Schemes", category: "COSTING & MARGINS", icon: "", description: "BOGO offers, volume discounts & festive spice deals" },

  // ── VOUCHERS & CASH RECOVERY ──────────
  { id: "vouchers-receipt", name: "Receipt Vouchers", category: "VOUCHERS & CASH", icon: "", description: "Log customer cash/bank payment receipts" },
  { id: "vouchers-payment", name: "Payment Vouchers", category: "VOUCHERS & CASH", icon: "", description: "Log supplier & expense payments" },
  { id: "vouchers-journal", name: "Journal Vouchers", category: "VOUCHERS & CASH", icon: "", description: "Post adjustment & transfer journals" },
  { id: "vouchers-contra", name: "Contra Vouchers", category: "VOUCHERS & CASH", icon: "", description: "Bank deposit & cash withdrawal vouchers" },
  { id: "vouchers-usd-contra", name: "USD Contra Vouchers", category: "VOUCHERS & CASH", icon: "", description: "USD bank/cash internal transfers & FX contra vouchers" },
  { id: "credit-recovery", name: "Credit Recovery & Reminders", category: "VOUCHERS & CASH", icon: "", description: "Debtors ledger & 1-click messaging/email reminders" },

  // ── FINANCIAL REPORTS ──────────────────
  { id: "reports-pnl", name: "Profit & Loss Account", category: "FINANCIAL REPORTS", icon: "", description: "Income, Cost of Sales & Net Margin Report" },
  { id: "reports-bs", name: "Balance Sheet", category: "FINANCIAL REPORTS", icon: "", description: "Assets, Liabilities & Capital Statement" },
  { id: "reports-trial", name: "Trial Balance", category: "FINANCIAL REPORTS", icon: "", description: "Debit & Credit ledger balances verification" },
  { id: "reports-ledger", name: "Ledger Books & Statements", category: "FINANCIAL REPORTS", icon: "", description: "Detailed customer/supplier ledger accounts" },
  { id: "reports-daybook", name: "Daybook & Cash Flow", category: "FINANCIAL REPORTS", icon: "", description: "Daily transactional cash/bank activity" },
  { id: "brs", name: "BRS (Bank Reconciliation Statement)", category: "FINANCIAL REPORTS", icon: "", description: "Upload bank statements, compare against ERP reports, and audit tally & discrepancies" },
  { id: "reports-sales-person", name: "Sales Person Performance Report", category: "FINANCIAL REPORTS", icon: "", description: "Sales representative invoice totals, payments & revenue breakdown" },
  { id: "reports-purchase-person", name: "Purchase Person Procurement Report", category: "FINANCIAL REPORTS", icon: "", description: "Purchasing officer GRN bills count, supplier payments & order totals" },
  { id: "reports-under-cost", name: "Under-Cost Sales Report", category: "FINANCIAL REPORTS", icon: "", description: "Log of products sold below actual buying price (selling rate < buying rate)" },
  { id: "reports-gst-submission", name: "GST Submission Report & Tax Return", category: "FINANCIAL REPORTS", icon: "", description: "Output GST collected, Input Tax Credit (ITC) paid, and net tax payable statement" },

  // ── MASTER CONSOLE ─────────────────────
  { id: "master-accounts-groups", name: "Accounting Groups Master", category: "MASTER CONSOLE", icon: "", description: "Define parent asset, liability & income groups" },
  { id: "master-accounts-ledger", name: "Accounting Ledgers Master", category: "MASTER CONSOLE", icon: "", description: "Create financial ledger chart of accounts" },
  { id: "master-accounts-customer", name: "Customer Master", category: "MASTER CONSOLE", icon: "", description: "Client contact, GST, address & credit limits" },
  { id: "master-accounts-supplier", name: "Supplier Master", category: "MASTER CONSOLE", icon: "", description: "Vendor catalog, payment terms & address" },
  { id: "master-inventory-categories", name: "Categories & HSN Master", category: "MASTER CONSOLE", icon: "", description: "Spice categories, HSN & GST tax rates" },
  { id: "master-inventory-unit", name: "Units of Measure Master", category: "MASTER CONSOLE", icon: "", description: "Measurement units (kg, g, ton, bag)" },
  { id: "master-inventory-packing", name: "Packing Types Master", category: "MASTER CONSOLE", icon: "", description: "Bag sizes, jute, carton & tin packings" },
  { id: "master-godowns", name: "Godown Creation Master", category: "MASTER CONSOLE", icon: "", description: "Create, edit & manage Godowns A to R" },
  { id: "master-users", name: "Employee Creation & User Master", category: "MASTER CONSOLE", icon: "", description: "HR payroll, user ID/password & feature permissions" },
];

const initialGroups: GroupItem[] = [];
const initialLedgers: LedgerItem[] = [];
const initialCategories: CategoryItem[] = [];
const SEEDED_DEFAULT_CATEGORY_ID = /^cat-(?:[1-9]|1[0-2])$/;
const stripSeededDefaultCategories = (list: CategoryItem[]): CategoryItem[] =>
  Array.isArray(list) ? list.filter((c) => !SEEDED_DEFAULT_CATEGORY_ID.test(c?.id || "")) : [];
const initialUnits: UnitItem[] = [];
const initialPackings: PackingItem[] = [];
const initialGodowns: GodownMasterItem[] = [];
const initialUsers: UserItem[] = [];

const getStored = (key: string, initial: any): any => {
  const data = localStorage.getItem(key);
  return data ? JSON.parse(data) : initial;
};

const setStored = (key: string, val: any) => {
  localStorage.setItem(key, JSON.stringify(val));
};

const MASTER_INT_FMT = new Intl.NumberFormat("en-US");

const MasterItemsRegistryTable = memo(function MasterItemsRegistryTable({
  products,
  onEdit,
  onDisplay,
  onDelete,
}: {
  products: Product[];
  onEdit: (id: string) => void;
  onDisplay: (id: string) => void;
  onDelete?: (id: string) => Promise<any>;
}) {
  const [visibleLimit, setVisibleLimit] = useState(60);

  // Precompute godown totals ONCE per product (Schwartzian transform) instead of O(N log N * G) on every keystroke
  const sortedProducts = useMemo(() => {
    const withTotal: Array<{ p: Product; total: number }> = [];
    for (const p of products || []) {
      if (!p || !p.name) continue;
      let total = 0;
      if (p.godownStocks) {
        for (const v of Object.values(p.godownStocks)) total += Number(v) || 0;
      }
      withTotal.push({ p, total });
    }
    withTotal.sort((a, b) => a.total - b.total);
    return withTotal.map((x) => x.p);
  }, [products]);

  const displayed = sortedProducts.length > visibleLimit ? sortedProducts.slice(0, visibleLimit) : sortedProducts;

  return (
    <table className="w-full text-left tabular-nums text-xs border-collapse">
      <thead>
        <tr className="border-b border-border text-[10px] text-muted-foreground">
          <th className="py-2">Item Name</th>
          <th className="py-2">Category</th>
          <th className="py-2">Billing Unit</th>
          <th className="py-2">Packing Type</th>
          <th className="py-2 text-right">Acquisition standard Price</th>
          <th className="py-2 text-right">Standard sales Rate</th>
          <th className="py-2 text-center">Action</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border/40 text-foreground">
        {displayed.map((p) => (
          <tr key={p.id} className="hover:bg-secondary/20">
            <td className="py-2 font-bold">{p.name}</td>
            <td className="py-2 text-primary">{p.category}</td>
            <td className="py-2 text-muted-foreground">{p.unit}</td>
            <td className="py-2 font-semibold">
              {p.packingTypes && p.packingTypes.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {p.packingTypes.map((pt, idx) => {
                    const priceVal = (p as any).packingPrices?.[pt];
                    return (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded text-[10px] tabular-nums font-bold bg-blue-500/10 text-blue-600 border border-blue-500/30 shadow-sm"
                      >
                        {pt} {priceVal ? `(MVR ${fmtAmount(priceVal)})` : ""}
                      </span>
                    );
                  })}
                </div>
              ) : p.packingType ? (
                <div className="flex flex-wrap gap-1">
                  {p.packingType.split(",").map((pt, idx) => {
                    const trimmed = pt.trim();
                    const priceVal = (p as any).packingPrices?.[trimmed];
                    return (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded text-[10px] tabular-nums font-bold bg-blue-500/10 text-blue-600 border border-blue-500/30 shadow-sm"
                      >
                        {trimmed} {priceVal ? `(MVR ${fmtAmount(priceVal)})` : ""}
                      </span>
                    );
                  })}
                </div>
              ) : (
                <span className="text-muted-foreground italic text-[10px]">Standard ({p.unit})</span>
              )}
            </td>
            <td className="py-2 text-right">MVR {fmtAmount(p.buyPrice)}</td>
            <td className="py-2 text-right font-semibold text-green-500">MVR {fmtAmount(p.sellPrice)}</td>
            <td className="py-2 text-center">
              <div className="flex items-center justify-center gap-1">
                <button
                  type="button"
                  onClick={() => onEdit(p.id)}
                  className="p-1 hover:bg-amber-500/10 text-amber-600 rounded transition-all"
                  title="Edit Item"
                >
                  <Edit size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => onDisplay(p.id)}
                  className="p-1 hover:bg-blue-500/10 text-blue-600 rounded transition-all"
                  title="Display Item"
                >
                  <Eye size={14} />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (window.confirm(`Are you sure you want to permanently delete "${p.name}"? This cannot be undone.`)) {
                      if (onDelete) {
                        await onDelete(p.id);
                      }
                    }
                  }}
                  className="p-1 hover:bg-red-500/10 text-red-600 rounded transition-all cursor-pointer"
                  title="Delete Item"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </td>
          </tr>
        ))}
        {sortedProducts.length > displayed.length && (
          <tr className="bg-secondary/20">
            <td colSpan={7} className="py-2.5 px-3 text-center text-xs text-muted-foreground">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <span>
                  Showing <strong className="text-foreground">{displayed.length}</strong> of{" "}
                  <strong className="text-foreground">{sortedProducts.length}</strong> items
                </span>
                <button
                  type="button"
                  onClick={() => setVisibleLimit((n) => n + 100)}
                  className="px-2.5 py-1 rounded border border-border bg-card hover:bg-secondary text-foreground font-medium cursor-pointer"
                >
                  Show 100 more
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleLimit(sortedProducts.length)}
                  className="px-2.5 py-1 rounded border border-border bg-card hover:bg-secondary text-foreground font-medium cursor-pointer"
                >
                  Show all ({sortedProducts.length})
                </button>
              </div>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
});

export default function MasterConsoleView({
  page,
  products,
  customers,
  suppliers = [],
  serverUsers,
  activeCompanyId = "city_sales",
  onAddProduct,
  onAddCustomer,
  onAddSupplier,
  onAddUser,
  onUpdateUser,
  onDeleteUser,
  onDeleteProduct,
  onDeleteCustomer,
  onDeleteSupplier,
  onUpdateCustomer,
  onUpdateSupplier,
  onUpdateProduct
}: {
  page: string;
  products: Product[];
  customers: Customer[];
  suppliers?: Supplier[];
  serverUsers?: UserItem[];
  activeCompanyId?: string;
  onAddProduct: (p: Omit<Product, "id" | "godownStocks">) => Promise<boolean>;
  onAddCustomer: (c: Omit<Customer, "id">) => Promise<any>;
  onAddSupplier?: (s: Omit<Supplier, "id">) => Promise<any>;
  onAddUser?: (u: Record<string, any>) => Promise<any>;
  onUpdateUser?: (id: string, u: Record<string, any>) => Promise<boolean>;
  onDeleteUser?: (id: string) => Promise<boolean>;
  onDeleteProduct?: (id: string) => Promise<boolean>;
  onDeleteCustomer?: (id: string) => Promise<boolean>;
  onDeleteSupplier?: (id: string) => Promise<boolean>;
  onUpdateCustomer?: (id: string, c: Partial<Customer>) => Promise<boolean>;
  onUpdateSupplier?: (id: string, s: Partial<Supplier>) => Promise<boolean>;
  onUpdateProduct?: (id: string, p: Partial<Product>) => Promise<boolean>;
}) {
  // State preserver: unsaved form fields survive page switches and refreshes (see utils/useDraftState).
  const __draftScope = "master";
  useDraftRestoredNotice(__draftScope, "master form");
  const handleFormKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.key === "Enter") {
      const target = e.target as HTMLElement;
      if (!target) return;

      const tagName = target.tagName.toLowerCase();
      if (tagName === "textarea") return;
      if (tagName === "button" || target.getAttribute("type") === "submit") return;

      // In Inventory Items > Create & Edit:
      // - Top fields stay steady if empty, advance on Enter when filled.
      // - Packing boxes (1..3): minimum 1 box (both Packing Type & Selling Price) is mandatory;
      //   once >= 1 box is complete, pressing Enter steps through optional empty boxes all the way to the Create button.
      const isInventoryItemCreateOrEdit =
        effectiveSubPage === "master-inventory-items" && (activeAction === "create" || activeAction === "edit");
      const form = e.currentTarget;

      if (isInventoryItemCreateOrEdit) {
        const packSlotAttr = target.getAttribute("data-pack-slot");
        const packFieldAttr = target.getAttribute("data-pack-field") as "type" | "price" | null;
        if (packSlotAttr && (packFieldAttr === "type" || packFieldAttr === "price")) {
          e.preventDefault();
          const currentSlot = Number(packSlotAttr) as 1 | 2 | 3;
          const resolution = resolvePackingEnterTarget({
            currentSlot,
            currentField: packFieldAttr,
            options: [
              { slot: 1, packingType: itemForm.packing1, sellingPrice: itemForm.price1 },
              { slot: 2, packingType: itemForm.packing2, sellingPrice: itemForm.price2 },
              { slot: 3, packingType: itemForm.packing3, sellingPrice: itemForm.price3 },
            ],
          });

          if (resolution.action === "stay") return;

          if (resolution.action === "focus_field" && resolution.targetSlot && resolution.targetField) {
            const nextPackInput = form.querySelector<HTMLElement>(
              `[data-pack-slot="${resolution.targetSlot}"][data-pack-field="${resolution.targetField}"]`
            );
            if (nextPackInput) {
              nextPackInput.focus();
              if (nextPackInput instanceof HTMLInputElement && typeof nextPackInput.select === "function") {
                nextPackInput.select();
              }
            }
            return;
          }

          if (resolution.action === "focus_submit") {
            const submitBtn = form.querySelector<HTMLButtonElement>("button[type='submit']:not([disabled])");
            if (submitBtn) {
              submitBtn.focus();
            }
            return;
          }
        }

        const currentValue =
          target instanceof HTMLInputElement || target instanceof HTMLSelectElement
            ? String(target.value ?? "").trim()
            : "";
        if (!currentValue) {
          e.preventDefault();
          return;
        }
      }

      const inputFields = Array.from(
        form.querySelectorAll<HTMLElement>(
          "input:not([type='hidden']):not([disabled]), select:not([disabled])"
        )
      ).filter(el => {
        const style = window.getComputedStyle(el);
        return style.display !== "none" && style.visibility !== "hidden" && el.tabIndex !== -1;
      });

      const index = inputFields.indexOf(target);
      if (index > -1 && index < inputFields.length - 1) {
        e.preventDefault();
        const nextEl = inputFields[index + 1];
        if (nextEl) {
          nextEl.focus();
          if (nextEl instanceof HTMLInputElement && typeof nextEl.select === "function") {
            nextEl.select();
          }
        }
      } else if (isInventoryItemCreateOrEdit) {
        e.preventDefault();
        const submitBtn = form.querySelector<HTMLButtonElement>("button[type='submit']:not([disabled])");
        if (submitBtn) submitBtn.focus();
      }
    }
  };

  const getStoredScoped = (key: string, initial: any): any => {
    if (activeCompanyId === "all") {
      const companyIds = ["fb_evening", "fb_fihara", "annlee", "city_sales"];
      const allList: any[] = [];
      const seenKeys = new Set<string>();
      companyIds.forEach(cId => {
        const scopedKey = `company_${cId}_${key}`;
        const data = localStorage.getItem(scopedKey);
        if (data) {
          try {
            const parsed = JSON.parse(data);
            if (Array.isArray(parsed)) {
              parsed.forEach(item => {
                const k = item.id || item.code || item.shortName || item.name;
                if (k && !seenKeys.has(String(k).toLowerCase())) {
                  seenKeys.add(String(k).toLowerCase());
                  allList.push(item);
                }
              });
            }
          } catch (e) {}
        }
      });
      return allList.length > 0 ? allList : initial;
    }
    const scopedKey = `company_${activeCompanyId}_${key}`;
    const data = localStorage.getItem(scopedKey);
    return data ? JSON.parse(data) : initial;
  };

  const setStoredScoped = (key: string, val: any) => {
    if (activeCompanyId === "all") return;
    localStorage.setItem(`company_${activeCompanyId}_${key}`, JSON.stringify(val));
  };

  const [groups, setGroups] = useState<GroupItem[]>(() => getStoredScoped("master_groups", initialGroups));
  const [ledgers, setLedgers] = useState<LedgerItem[]>(() => getStoredScoped("master_ledgers", initialLedgers));
  const [categories, setCategories] = useState<CategoryItem[]>(() => stripSeededDefaultCategories(getStoredScoped("master_categories", initialCategories)));
  const [units, setUnits] = useState<UnitItem[]>(() => getStoredScoped("master_units", initialUnits));
  const [packings, setPackings] = useState<PackingItem[]>(() => getStoredScoped("master_packings", initialPackings));
  const [godowns, setGodowns] = useState<GodownMasterItem[]>(() => {
    const stored = getStoredScoped("master_godowns", initialGodowns);
    if (Array.isArray(stored)) {
      const legacyCodes = new Set("ABCDEFGHIJKLMNOPQR".split(""));
      return stored.filter((x: any) => !legacyCodes.has((x.code || "").toUpperCase()));
    }
    return [];
  });
  const [users, setUsers] = useState<UserItem[]>(() => {
    if (Array.isArray(serverUsers)) return serverUsers;
    return [];
  });

  useEffect(() => {
    if (!Array.isArray(serverUsers)) return;
    setUsers(serverUsers);
  }, [serverUsers]);
  const [isEmployeeCreationOpen, setIsEmployeeCreationOpen] = useState(false);
  const [formUploadModalType, setFormUploadModalType] = useState<MasterFormType | null>(null);
  const [formCompanyOverrideId, setFormCompanyOverrideId] = useState<string>(PRECONFIGURED_COMPANIES[0]?.id || "city_sales");
  const activeCompanyBranch = useMemo(
    () => PRECONFIGURED_COMPANIES.find((c) => c.id === activeCompanyId) || null,
    [activeCompanyId]
  );
  const effectiveFormCompany = useMemo(
    () =>
      activeCompanyBranch ||
      PRECONFIGURED_COMPANIES.find((c) => c.id === formCompanyOverrideId) ||
      PRECONFIGURED_COMPANIES[0],
    [activeCompanyBranch, formCompanyOverrideId]
  );
  const [masterUiMode, setMasterUiMode] = useState<"ui_5" | "ui_4" | "ui_3" | "ui_2" | "standard">("standard");
  const itemsUiMode = "standard";
  const setItemsUiMode = (val: "ui_5" | "ui_4" | "ui_3" | "ui_2" | "standard") => {
    setMasterUiMode("standard");
    localStorage.setItem("master_ui_mode", "standard");
  };
  const [itemSearchQuery, setItemSearchQuery] = useState("");

  const loadedCompanyRef = useRef<string>(activeCompanyId);

  useEffect(() => {
    if (loadedCompanyRef.current !== activeCompanyId) return;
    setStoredScoped("master_groups", groups);
    notifyMasterLedgersUpdated(activeCompanyId);
  }, [groups]);
  useEffect(() => {
    if (loadedCompanyRef.current !== activeCompanyId) return;
    setStoredScoped("master_ledgers", ledgers);
    notifyMasterLedgersUpdated(activeCompanyId);
  }, [ledgers]);
  useEffect(() => {
    if (loadedCompanyRef.current !== activeCompanyId) return;
    setStoredScoped("master_categories", categories);
  }, [categories]);
  useEffect(() => {
    if (loadedCompanyRef.current !== activeCompanyId) return;
    setStoredScoped("master_units", units);
  }, [units]);
  useEffect(() => {
    if (loadedCompanyRef.current !== activeCompanyId) return;
    setStoredScoped("master_packings", packings);
  }, [packings]);
  useEffect(() => {
    if (loadedCompanyRef.current !== activeCompanyId) return;
    setStoredScoped("master_godowns", godowns);
    if (godowns && Array.isArray(godowns)) {
      const codeList = godowns.map(g => (g.code || g.name || g.id).trim().toUpperCase()).filter(Boolean);
      const listKey = `company_${activeCompanyId}_godowns_list`;
      localStorage.setItem(listKey, JSON.stringify(codeList));

      const metaKey = `company_${activeCompanyId}_godowns_metadata`;
      let existingMeta: Record<string, any> = {};
      try {
        const s = localStorage.getItem(metaKey);
        if (s) existingMeta = JSON.parse(s);
      } catch (e) {}

      godowns.forEach(g => {
        const code = (g.code || g.name || g.id).trim().toUpperCase();
        if (code) {
          existingMeta[code] = {
            name: g.name || `Godown ${code}`,
            code: code,
            climate: g.climateControl || "Ambient Dry Storage (20-25°C)",
            capacity: g.capacityTons ? `${g.capacityTons} Tons` : "Standard Storage",
            manager: g.managerName || "Warehouse Staff",
            address: g.address || "Warehouse Compound"
          };
        }
      });

      // Clean up deleted godown codes from metadata
      Object.keys(existingMeta).forEach(code => {
        if (!codeList.includes(code)) {
          delete existingMeta[code];
        }
      });

      localStorage.setItem(metaKey, JSON.stringify(existingMeta));
      window.dispatchEvent(new Event("godowns_updated"));
    }
  }, [godowns]);

  useEffect(() => {
    localStorage.setItem("master_ui_mode", "standard");
    localStorage.setItem("master_items_ui_mode", "standard");
    localStorage.removeItem("master_categories");
    loadedCompanyRef.current = activeCompanyId;

    let cancelled = false;
    const loadMasterFromDb = async () => {
      try {
        if (activeCompanyId === "all") {
          const companyIds = ["city_sales", "fb_evening", "fb_fihara", "annlee"];
          const results = await Promise.all(
            companyIds.map(async (cId) => {
              const r = await fetch("/api/master/all", { headers: { "X-Company-Id": cId } }).catch(() => null);
              return r && r.ok ? await r.json().catch(() => null) : null;
            })
          );
          if (cancelled) return;
          const mergeBy = (key: string) => {
            const seen = new Set<string>();
            const out: any[] = [];
            results.forEach((d) => {
              (Array.isArray(d?.[key]) ? d[key] : []).forEach((item: any) => {
                const k = String(item?.id || item?.code || item?.shortName || item?.name || "").toLowerCase();
                if (k && !seen.has(k)) {
                  seen.add(k);
                  out.push(item);
                }
              });
            });
            return out;
          };
          setGroups(mergeBy("groups"));
          setLedgers(mergeBy("ledgers"));
          setCategories(stripSeededDefaultCategories(mergeBy("categories")));
          setUnits(mergeBy("units"));
          setPackings(mergeBy("packings"));
          setGodowns(mergeBy("godowns"));
          return;
        }

        const res = await fetch("/api/master/all", { headers: { "X-Company-Id": activeCompanyId } });
        if (cancelled) return;
        if (res.ok) {
          const data = await res.json();
          setGroups(Array.isArray(data?.groups) ? data.groups : []);
          setLedgers(Array.isArray(data?.ledgers) ? data.ledgers : []);
          setCategories(stripSeededDefaultCategories(Array.isArray(data?.categories) ? data.categories : []));
          setUnits(Array.isArray(data?.units) ? data.units : []);
          setPackings(Array.isArray(data?.packings) ? data.packings : []);
          setGodowns(Array.isArray(data?.godowns) ? data.godowns : []);
          return;
        }
      } catch (err) {
        console.warn("Failed to load master data from PostgreSQL, using cache:", err);
      }
      if (cancelled) return;
      setGroups(getStoredScoped("master_groups", initialGroups));
      setLedgers(getStoredScoped("master_ledgers", initialLedgers));
      setCategories(stripSeededDefaultCategories(getStoredScoped("master_categories", initialCategories)));
      setUnits(getStoredScoped("master_units", initialUnits));
      setPackings(getStoredScoped("master_packings", initialPackings));
      const storedG = getStoredScoped("master_godowns", initialGodowns);
      setGodowns(Array.isArray(storedG) ? storedG : []);
    };

    void loadMasterFromDb();
    const onLiveSync = (evt: Event) => {
      const detail = (evt as CustomEvent<LiveSyncBatchDetail>)?.detail;
      if (!detail || !Array.isArray(detail.resources)) return;
      if (
        detail.resources.includes("master") ||
        detail.resources.includes("customers") ||
        detail.resources.includes("suppliers") ||
        detail.resources.includes("all")
      ) {
        void loadMasterFromDb();
      }
    };
    window.addEventListener(LIVE_SYNC_DOM_EVENT, onLiveSync);
    return () => {
      cancelled = true;
      window.removeEventListener(LIVE_SYNC_DOM_EVENT, onLiveSync);
    };
  }, [activeCompanyId]);

  // Tab controller state inside parent pages (synchronously synced to `page` so switching tabs never flashes a stale frame)
  const [subTabOverride, setSubTabOverride] = useState<{ forPage: string; tab: string } | null>(null);
  const setActiveSubTab = (tab: string) => setSubTabOverride({ forPage: page, tab });

  const defaultSubTabForPage = useMemo(() => {
    if (page === "master-accounts") return "groups";
    if (page.startsWith("master-accounts-")) return page.replace("master-accounts-", "");
    if (page === "master-inventory") return "items";
    if (page.startsWith("master-inventory-")) return page.replace("master-inventory-", "");
    if (page === "master-users") return "status";
    if (page.startsWith("master-users-")) return page.replace("master-users-", "");
    if (page === "master-godowns" || page.startsWith("master-godowns-")) return "godowns";
    return "";
  }, [page]);

  const activeSubTab =
    subTabOverride && subTabOverride.forPage === page
      ? subTabOverride.tab
      : defaultSubTabForPage;

  const effectiveSubPage = useMemo(() => {
    if (page === "master-accounts") return `master-accounts-${activeSubTab || "groups"}`;
    if (page.startsWith("master-accounts-") && activeSubTab) return `master-accounts-${activeSubTab}`;
    if (page === "master-inventory") return `master-inventory-${activeSubTab || "items"}`;
    if (page.startsWith("master-inventory-") && activeSubTab) return `master-inventory-${activeSubTab}`;
    if (page === "master-users") return `master-users-${activeSubTab || "status"}`;
    if (page.startsWith("master-users-") && activeSubTab) return `master-users-${activeSubTab}`;
    if (page === "master-godowns") return `master-inventory-godowns`;
    return page;
  }, [page, activeSubTab]);

  // Auto-focus first input cleanly in one frame when switching master sub-tabs (desktop fine-pointer only)
  useEffect(() => {
    if (typeof window !== "undefined" && !window.matchMedia("(min-width: 1024px) and (pointer: fine)").matches) {
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      const mainEl = document.querySelector("main") || document.body;
      if (!mainEl) return;
      const scopeEl = mainEl.querySelector("form") || mainEl;

      const pickFirstVisible = (nodes: HTMLElement[]) => {
        for (const el of nodes) {
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          const isVisible =
            rect.width > 0 &&
            rect.height > 0 &&
            style.display !== "none" &&
            style.visibility !== "hidden";
          if (isVisible) return el;
        }
        return null;
      };

      const marked = Array.from(
        scopeEl.querySelectorAll<HTMLElement>('[data-first-field]:not([disabled]):not([readonly])')
      );
      const editable = Array.from(
        scopeEl.querySelectorAll<HTMLElement>(
          'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly])'
        )
      );

      const target = pickFirstVisible(marked) || pickFirstVisible(editable);
      if (target && document.activeElement !== target) {
        target.focus({ preventScroll: true });
        if ("select" in target && typeof (target as any).select === "function" && (target as HTMLInputElement).type === "text" && (target as HTMLInputElement).value) {
          try { (target as HTMLInputElement).select(); } catch (e) {}
        }
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [effectiveSubPage]);

  const [activeAction, setActiveAction] = useState<"create" | "edit" | "delete" | "display">("create");
  const [selectedId, setSelectedId] = useState("");
  const [inventoryLookupQuery, setInventoryLookupQuery] = useState("");

  // Dynamic list of employee roles with LocalStorage persistence
  const [availableRoles, setAvailableRoles] = useState<string[]>(() => {
    const saved = localStorage.getItem("master_employee_roles");
    const defaultRoles = [
      "Sales Person", "Purchase Person", "Data entry", "Cashier", "Accountant", "Manager", "General Manager", "Owner", "Worker", "Staff", "Admin", "Salesman", "Driver", "Supervisor", "Warehouse Staff", "Security"
    ];
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const merged = [...parsed];
          if (!merged.includes("Sales Person")) merged.unshift("Sales Person");
          if (!merged.includes("Purchase Person")) merged.unshift("Purchase Person");
          return merged;
        }
      } catch (e) {}
    }
    return defaultRoles;
  });

  useEffect(() => {
    localStorage.setItem("master_employee_roles", JSON.stringify(availableRoles));
  }, [availableRoles]);

  const [newCustomRole, setNewCustomRole] = useState("");
  const [isAddingRole, setIsAddingRole] = useState(false);

  // CRUD Form states
  const [groupForm, setGroupForm] = useDraftState<Omit<GroupItem, "id">>(`${__draftScope}.groupForm`, { code: "", name: "", type: "Asset", description: "" }, { paused: Boolean(selectedId) });
  const [ledgerForm, setLedgerForm] = useDraftState<Omit<LedgerItem, "id">>(`${__draftScope}.ledgerForm`, { code: "", name: "", group: "", openingBalance: 0, description: "" }, { paused: Boolean(selectedId) });

  // Keep ledgerForm.group synced with actual created Master Groups (never leave a hardcoded uncreated group)
  useEffect(() => {
    if (selectedId) return;
    setLedgerForm(prev => {
      if (groups.length === 0) {
        return prev.group ? { ...prev, group: "" } : prev;
      }
      const exists = groups.some(g => g.name === prev.group);
      return exists ? prev : { ...prev, group: groups[0].name };
    });
  }, [groups, selectedId]);
  const [categoryForm, setCategoryForm] = useDraftState<Omit<CategoryItem, "id">>(`${__draftScope}.categoryForm`, { name: "", hsnCode: "", gstRate: 12, description: "" }, { paused: Boolean(selectedId) });
  const [unitForm, setUnitForm] = useDraftState<Omit<UnitItem, "id">>(`${__draftScope}.unitForm`, { shortName: "", fullName: "", decimalPlaces: 2 }, { paused: Boolean(selectedId) });
  const [packingForm, setPackingForm] = useDraftState<Omit<PackingItem, "id">>(`${__draftScope}.packingForm`, { name: "", capacityKg: 50, capacityUnit: "kg", material: "", notes: "" }, { paused: Boolean(selectedId) });
  const [godownForm, setGodownForm] = useDraftState<Omit<GodownMasterItem, "id">>(`${__draftScope}.godownForm`, {
    code: "",
    name: "",
    location: "",
    temperature: "22°C Spices Ambient",
    capacityKg: 50000,
    managerName: "",
    status: "Active",
    notes: ""
  }, { paused: Boolean(selectedId) });
  const [userForm, setUserForm] = useDraftState<Omit<UserItem, "id">>(`${__draftScope}.userForm`, {
    employeeId: "",
    employeeName: "",
    passportNumber: "",
    passportIssue: "",
    passportExpiry: "",
    workPermitNumber: "",
    workPermitIssue: "",
    workPermitExpiry: "",
    visaNumber: "",
    visaIssue: "",
    visaExpiry: "",
    insuranceNumber: "",
    insuranceIssue: "",
    insuranceExpiry: "",
    healthMedicalNumber: "",
    healthMedicalIssue: "",
    healthMedicalExpiry: "",
    dateOfBirth: "",
    dateOfJoin: "",
    dateOfRejoin: "",
    basicSalary: 0,
    allowances: 0,
    overtime: 0,
    totalSalary: 0,
    role: "Staff",
    responsibility: "",
    username: "",
    password: "",
    allowedFeatures: [],
    featurePermissions: {},
    accessMode: "lifetime",
    accessStart: "",
    accessEnd: ""
  }, { paused: Boolean(selectedId), omit: ["password"] });
  const [openPermissionCategories, setOpenPermissionCategories] = useState<string[]>([]);

  /** Problem with the chosen access period, or "" when it is fine. */
  const accessProblem = (): string => {
    const mode = userForm.accessMode || "lifetime";
    if (mode !== "custom") return "";
    if (!userForm.accessStart || !userForm.accessEnd) return "Choose both the From and To dates for the custom access range.";
    if (Date.parse(userForm.accessEnd) <= Date.parse(userForm.accessStart)) return "The access 'To' date must be after the 'From' date.";
    if (Date.parse(userForm.accessEnd) <= Date.now()) return "The access 'To' date is in the past, so this user could not sign in.";
    return "";
  };
  /** Access fields to save. A user with a valid (or lifetime) period is (re)activated. */
  const accessFieldsForSave = () => {
    const mode = userForm.accessMode || "lifetime";
    const accessEnd = mode === "lifetime" ? "" : userForm.accessEnd || "";
    const expired = accessEnd !== "" && Date.parse(accessEnd) <= Date.now();
    return {
      accessMode: mode,
      accessStart: userForm.accessStart || new Date().toISOString(),
      accessEnd,
      accountStatus: (expired ? "deactivated" : "active") as "active" | "deactivated",
      accessOk: accessProblem() === "",
    };
  };
  /** Pick a preset (counted from now) or switch to a custom range. */
  const chooseAccessMode = (mode: AccessMode) => {
    setUserForm((prev) => {
      if (mode === "custom") {
        const from = toDateInput(prev.accessStart) || toDateInput(new Date().toISOString());
        const to = toDateInput(prev.accessEnd);
        return { ...prev, accessMode: mode, ...computeAccessWindow("custom", from, to || undefined) };
      }
      return { ...prev, accessMode: mode, ...computeAccessWindow(mode) };
    });
  };
  /** "Access Validity" card shared by both employee forms. */
  const renderAccessValidityCard = () => {
                      const mode = userForm.accessMode || "lifetime";
                      const st = getAccessState(userForm);
                      const problem = accessProblem();
                      return (
                        <div className="border border-border/80 bg-card/80 rounded-lg p-3.5 space-y-2.5 mt-4 text-left shadow-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="text-xs font-bold text-foreground">Access Validity</div>
                              <p className="text-[10px] text-muted-foreground mt-0.5">
                                How long this user can sign in. When the period ends the account is deactivated automatically and the user is signed out.
                              </p>
                            </div>
                            {selectedId && userForm.accountStatus === "deactivated" && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500/10 text-red-600 border border-red-500/30">
                                Deactivated — choose a new period and save to reactivate
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {ACCESS_MODES.map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => chooseAccessMode(m.id)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                                  mode === m.id ? "bg-primary text-primary-foreground border-primary" : "bg-secondary/40 text-foreground border-border hover:bg-secondary"
                                }`}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                          {mode === "custom" && (
                            <div className="flex flex-wrap items-end gap-3">
                              <div className="space-y-0.5">
                                <label className="block text-[9px] font-bold text-muted-foreground uppercase">From</label>
                                <DDMMYYYYDateInput
                                  allowClear
                                  wrapperClassName="w-36"
                                  value={toDateInput(userForm.accessStart)}
                                  onChange={(val) => setUserForm((prev) => ({ ...prev, ...computeAccessWindow("custom", val, toDateInput(prev.accessEnd) || undefined) }))}
                                  ariaLabel="Access start date"
                                  className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-semibold"
                                />
                              </div>
                              <div className="space-y-0.5">
                                <label className="block text-[9px] font-bold text-muted-foreground uppercase">To (end of day)</label>
                                <DDMMYYYYDateInput
                                  allowClear
                                  wrapperClassName="w-36"
                                  value={toDateInput(userForm.accessEnd)}
                                  min={toDateInput(userForm.accessStart) || undefined}
                                  onChange={(val) => setUserForm((prev) => ({ ...prev, ...computeAccessWindow("custom", toDateInput(prev.accessStart) || undefined, val) }))}
                                  ariaLabel="Access end date"
                                  className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-semibold"
                                />
                              </div>
                            </div>
                          )}
                          <div className={`text-[11px] font-semibold ${problem ? "text-red-600" : "text-muted-foreground"}`}>
                            {problem
                              ? problem
                              : mode === "lifetime"
                              ? "Lifetime access — this account does not expire."
                              : `Access from ${formatAccessDate(userForm.accessStart)} until ${formatAccessDate(userForm.accessEnd)} (${st.label}).`}
                          </div>
                        </div>
                      );
  };

  const [permissionModalFeature, setPermissionModalFeature] = useState<FeaturePermissionOption | null>(null);

  const getFeaturePermission = (featId: string): FeaturePermissionLevel => {
    if (userForm.featurePermissions && userForm.featurePermissions[featId]) {
      return userForm.featurePermissions[featId];
    }
    const isEnabled = userForm.allowedFeatures?.includes(featId) ?? false;
    return {
      edit: isEnabled,
      display: isEnabled,
      delete: isEnabled
    };
  };

  const updateFeaturePermission = (featId: string, level: Partial<FeaturePermissionLevel>) => {
    setUserForm(prev => {
      const currentMap = prev.featurePermissions || {};
      const existing = currentMap[featId] || {
        edit: prev.allowedFeatures?.includes(featId) ?? false,
        display: prev.allowedFeatures?.includes(featId) ?? false,
        delete: prev.allowedFeatures?.includes(featId) ?? false
      };
      const updatedLevel: FeaturePermissionLevel = { ...existing, ...level };

      const isAnyActive = updatedLevel.edit || updatedLevel.display || updatedLevel.delete;
      const currentAllowed = prev.allowedFeatures || [];
      let updatedAllowed = currentAllowed;

      if (isAnyActive && !currentAllowed.includes(featId)) {
        updatedAllowed = [...currentAllowed, featId];
      } else if (!isAnyActive && currentAllowed.includes(featId)) {
        updatedAllowed = currentAllowed.filter(id => id !== featId);
      }

      return {
        ...prev,
        allowedFeatures: updatedAllowed,
        featurePermissions: {
          ...currentMap,
          [featId]: updatedLevel
        }
      };
    });
  };

  // Custom customer add states (credit limit days & amount start blank and accept 0)
  type CustomerFormState = Omit<Customer, "id" | "creditLimitDays" | "creditLimitAmount"> & {
    creditLimitDays?: CreditLimitFieldValue;
    creditLimitAmount?: CreditLimitFieldValue;
  };
  type SupplierFormState = Omit<Supplier, "id" | "creditLimitDays" | "creditLimitAmount"> & {
    creditLimitDays?: CreditLimitFieldValue;
    creditLimitAmount?: CreditLimitFieldValue;
  };

  const [customerForm, setCustomerForm] = useDraftState<CustomerFormState>(`${__draftScope}.customerForm`, { name: "", email: "", phone: "", whatsappNumber: "", viberNumber: "", address: "", country: DEFAULT_PARTNER_COUNTRY, gstNo: "", creditLimitDays: "", creditLimitAmount: "" }, { paused: Boolean(selectedId) });
  const [addressLine1, setAddressLine1] = useState("");
  const [addressLine2, setAddressLine2] = useState("");
  const [addressLine3, setAddressLine3] = useState("");
  const [addressLine4, setAddressLine4] = useState("");

  // Custom supplier add states (credit limit days & amount start blank and accept 0)
  const [supplierForm, setSupplierForm] = useDraftState<SupplierFormState>(`${__draftScope}.supplierForm`, { name: "", email: "", phone: "", address: "", country: DEFAULT_PARTNER_COUNTRY, gstNo: "", currency: "MVR", creditLimitDays: "", creditLimitAmount: "" }, { paused: Boolean(selectedId) });
  const [supAddressLine1, setSupAddressLine1] = useState("");
  const [supAddressLine2, setSupAddressLine2] = useState("");
  const [supAddressLine3, setSupAddressLine3] = useState("");
  const [supAddressLine4, setSupAddressLine4] = useState("");
  // Custom item add states
  const [itemForm, setItemForm] = useDraftState<{
    name: string;
    category: string;
    unit: string;
    packingType?: string;
    packingTypes?: string[];
    packingPrices?: Record<string, number>;
    buyPrice: number;
    sellPrice: number;
    gstPercent?: number;
    packing1: string;
    price1: string | number;
    packing2: string;
    price2: string | number;
    packing3: string;
    price3: string | number;
  }>(`${__draftScope}.itemForm`, {
    name: "",
    category: "",
    unit: "kg",
    packingType: "",
    packingTypes: [],
    buyPrice: 100,
    sellPrice: 150,
    gstPercent: 0,
    packing1: "",
    price1: "",
    packing2: "",
    price2: "",
    packing3: "",
    price3: ""
  }, { paused: Boolean(selectedId) });
  const [isCreatingNewPacking, setIsCreatingNewPacking] = useState(false);
  const [isPackingDropdownOpen, setIsPackingDropdownOpen] = useState(false);
  const [newPackingName, setNewPackingName] = useState("");

  const filteredPackings = useMemo(() => {
    const selectedUnitRaw = itemForm.unit || "kg";
    const selectedUnitLower = selectedUnitRaw.trim().toLowerCase();

    return packings.filter(p => {
      const capUnitRaw = p.capacityUnit || "kg";
      const capUnitLower = capUnitRaw.trim().toLowerCase();

      // Direct match between item billing unit & packing capacity limit unit
      if (capUnitLower === selectedUnitLower) return true;

      // Handle kg / kilogram equivalence
      const isKgSelected = selectedUnitLower === "kg" || selectedUnitLower.includes("kilo");
      const isKgPacking = capUnitLower === "kg" || capUnitLower.includes("kilo") || p.name.toLowerCase().includes("kg");

      if (isKgSelected && isKgPacking) return true;

      // Handle g / gram equivalence
      const isGramSelected = selectedUnitLower === "g" || selectedUnitLower === "gram";
      const isGramPacking = capUnitLower === "g" || capUnitLower === "gram" || p.name.toLowerCase().includes("gram");

      if (isGramSelected && (isGramPacking || isKgPacking)) return true;

      return false;
    });
  }, [packings, itemForm.unit]);

  const availableCategoryNames = useMemo(() => {
    const masterCategories = categories.map(c => c.name.trim()).filter(Boolean);
    const combinedSet = new Set(masterCategories);
    if (itemForm.category && itemForm.category.trim() && !combinedSet.has(itemForm.category.trim())) {
      combinedSet.add(itemForm.category.trim());
    }
    return Array.from(combinedSet);
  }, [categories, itemForm.category]);

  const activeInventoryProducts = useMemo(
    () => products.filter(p => p && p.name),
    [products]
  );

  // O(1) lookup map for duplicate item checking on every keystroke in itemForm.name
  const productByLowerName = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of activeInventoryProducts) {
      const k = p.name.trim().toLowerCase();
      if (k && !map.has(k)) map.set(k, p);
    }
    return map;
  }, [activeInventoryProducts]);

  const duplicateCatalogProduct = useMemo(() => {
    if (effectiveSubPage !== "master-inventory-items" || (activeAction !== "create" && activeAction !== "edit")) return null;
    const normalized = itemForm.name.trim().toLowerCase();
    if (!normalized) return null;
    const hit = productByLowerName.get(normalized);
    if (!hit) return null;
    if (activeAction === "edit" && hit.id === selectedId) return null;
    return hit;
  }, [effectiveSubPage, activeAction, itemForm.name, productByLowerName, selectedId]);

  const handleRegistryEditItem = useCallback((id: string) => {
    setActiveAction("edit");
    setSelectedId(id);
  }, []);

  const handleRegistryDisplayItem = useCallback((id: string) => {
    setActiveAction("display");
    setSelectedId(id);
  }, []);

  const duplicateCustomerGstMatches = useMemo(() => {
    if (effectiveSubPage !== "master-accounts-customer" || (activeAction !== "create" && activeAction !== "edit")) {
      return [];
    }
    return findDuplicateGstMatches({
      gstNo: customerForm.gstNo,
      customers,
      suppliers,
      excludeId: activeAction === "edit" ? selectedId : undefined,
      excludeRole: "Customer",
    });
  }, [effectiveSubPage, activeAction, customerForm.gstNo, customers, suppliers, selectedId]);

  const duplicateSupplierGstMatches = useMemo(() => {
    if (effectiveSubPage !== "master-accounts-supplier" || (activeAction !== "create" && activeAction !== "edit")) {
      return [];
    }
    return findDuplicateGstMatches({
      gstNo: supplierForm.gstNo,
      customers,
      suppliers,
      excludeId: activeAction === "edit" ? selectedId : undefined,
      excludeRole: "Supplier",
    });
  }, [effectiveSubPage, activeAction, supplierForm.gstNo, customers, suppliers, selectedId]);

  const lowerPackingSellingPrices = useMemo(() => {
    if (effectiveSubPage !== "master-inventory-items" || activeAction !== "create") {
      return { price1: false, price2: false, price3: false, invalidLabels: [] as string[] };
    }
    const purchaseCost = Number(itemForm.buyPrice) || 0;
    const isBlocked = (raw: string | number, packingType?: string) =>
      isSellingPriceBlockedBelowCost({
        unit: itemForm.unit,
        packingType,
        purchaseCost,
        sellingPrice: raw,
      });
    const price1 = isBlocked(itemForm.price1, itemForm.packing1);
    const price2 = isBlocked(itemForm.price2, itemForm.packing2);
    const price3 = isBlocked(itemForm.price3, itemForm.packing3);
    const invalidLabels: string[] = [];
    if (price1) invalidLabels.push("Packing Option 1");
    if (price2) invalidLabels.push("Packing Option 2");
    if (price3) invalidLabels.push("Packing Option 3");
    return { price1, price2, price3, invalidLabels };
  }, [
    effectiveSubPage,
    activeAction,
    itemForm.unit,
    itemForm.buyPrice,
    itemForm.packing1,
    itemForm.packing2,
    itemForm.packing3,
    itemForm.price1,
    itemForm.price2,
    itemForm.price3,
  ]);

  const notifyIfSellingPriceLower = (rawPrice: string | number, optionLabel: string, packingType?: string) => {
    if (effectiveSubPage !== "master-inventory-items" || activeAction !== "create") return;
    const purchaseCost = Number(itemForm.buyPrice) || 0;
    if (
      isSellingPriceBlockedBelowCost({
        unit: itemForm.unit,
        packingType,
        purchaseCost,
        sellingPrice: rawPrice,
      })
    ) {
      toast.error(
        `Selling price is lower than Standard Purchase Cost (MVR ${fmtAmount(purchaseCost)}) in ${optionLabel}.`,
        { id: "low-selling-price-error" }
      );
    }
  };

  const filteredInventoryLookupItems = useMemo(() => {
    const q = inventoryLookupQuery.trim().toLowerCase();
    if (!q) return activeInventoryProducts;
    const startsWith: Product[] = [];
    const includes: Product[] = [];
    for (const p of activeInventoryProducts) {
      const nameL = p.name.toLowerCase();
      if (nameL.startsWith(q)) {
        startsWith.push(p);
      } else if (
        nameL.includes(q) ||
        String(p.category || "").toLowerCase().includes(q) ||
        String(p.unit || "").toLowerCase().includes(q) ||
        String(p.packingType || "").toLowerCase().includes(q)
      ) {
        includes.push(p);
      }
    }
    return [...startsWith, ...includes];
  }, [activeInventoryProducts, inventoryLookupQuery]);

  // Reset selected ID when sub-page changes (focus is handled cleanly in one frame above)
  useEffect(() => {
    setSelectedId("");
    setInventoryLookupQuery("");
    setActiveAction("create");
  }, [effectiveSubPage]);

  // Load details into forms when selected ID changes in Edit mode
  useEffect(() => {
    if (!selectedId) return;
    if (effectiveSubPage === "master-accounts-groups") {
      const found = groups.find(x => x.id === selectedId);
      if (found) setGroupForm({ code: found.code, name: found.name, type: found.type, description: found.description });
    } else if (effectiveSubPage === "master-accounts-ledger") {
      const found = ledgers.find(x => x.id === selectedId);
      if (found) setLedgerForm({ code: found.code, name: found.name, group: found.group, openingBalance: found.openingBalance, description: found.description });
    } else if (effectiveSubPage === "master-accounts-customer") {
      const found = customers.find(x => x.id === selectedId);
      if (found) {
        const foundCountry = normalizePartnerCountry((found as any).country);
        setCustomerForm({
          name: found.name,
          email: found.email || "",
          phone: found.phone || "",
          whatsappNumber: found.whatsappNumber || "",
          viberNumber: found.viberNumber || "",
          address: found.address || "",
          country: foundCountry,
          gstNo: found.gstNo || "",
          viberId: found.viberId || "",
          creditLimitDays: formatCreditLimitForEdit(found.creditLimitDays),
          creditLimitAmount: formatCreditLimitForEdit(found.creditLimitAmount),
        });
        const parts = (found.address || "").split(",").map(s => s.trim()).filter(Boolean);
        if (parts.length > 0 && parts[parts.length - 1].toLowerCase() === foundCountry.toLowerCase()) {
          parts.pop();
        }
        setAddressLine1(parts[0] || "");
        setAddressLine2(parts[1] || "");
        setAddressLine3(parts[2] || "");
        setAddressLine4(parts[3] || "");
      }
    } else if (effectiveSubPage === "master-accounts-supplier") {
      const found = suppliers.find(x => x.id === selectedId);
      if (found) {
        const foundCountry = normalizePartnerCountry((found as any).country);
        setSupplierForm({
          name: found.name,
          email: (found as any).email || "",
          phone: found.phone || "",
          address: found.address || "",
          country: foundCountry,
          gstNo: found.gstNo || "",
          currency: found.currency || "MVR",
          creditLimitDays: formatCreditLimitForEdit(found.creditLimitDays),
          creditLimitAmount: formatCreditLimitForEdit(found.creditLimitAmount),
        });
        const parts = (found.address || "").split(",").map(s => s.trim()).filter(Boolean);
        if (parts.length > 0 && parts[parts.length - 1].toLowerCase() === foundCountry.toLowerCase()) {
          parts.pop();
        }
        setSupAddressLine1(parts[0] || "");
        setSupAddressLine2(parts[1] || "");
        setSupAddressLine3(parts[2] || "");
        setSupAddressLine4(parts[3] || "");
      }
    } else if (effectiveSubPage === "master-inventory-items") {
      const found = products.find(x => x.id === selectedId);
      if (found) {
        const types = found.packingTypes || (found.packingType ? found.packingType.split(",").map(s => s.trim()) : []);
        const prices = (found as any).packingPrices || {};
        const p1 = (found as any).packing1 || types[0] || "";
        const p2 = (found as any).packing2 || types[1] || "";
        const p3 = (found as any).packing3 || types[2] || "";
        const pr1 = (found as any).price1 || prices[p1] || found.sellPrice || "";
        const pr2 = (found as any).price2 || prices[p2] || found.sellPrice || "";
        const pr3 = (found as any).price3 || prices[p3] || found.sellPrice || "";
        setItemForm({
          name: found.name,
          category: found.category,
          unit: found.unit,
          packingType: found.packingType || "",
          packingTypes: types,
          buyPrice: found.buyPrice,
          sellPrice: found.sellPrice,
          gstPercent: found.gstPercent ?? 0,
          packing1: p1,
          price1: pr1,
          packing2: p2,
          price2: pr2,
          packing3: p3,
          price3: pr3,
        });
      }
    } else if (effectiveSubPage === "master-inventory-categories") {
      const found = categories.find(x => x.id === selectedId);
      if (found) setCategoryForm({ name: found.name, hsnCode: found.hsnCode, gstRate: found.gstRate, description: found.description });
    } else if (effectiveSubPage === "master-inventory-unit") {
      const found = units.find(x => x.id === selectedId);
      if (found) setUnitForm({ shortName: found.shortName, fullName: found.fullName, decimalPlaces: found.decimalPlaces });
    } else if (effectiveSubPage === "master-inventory-packing") {
      const found = packings.find(x => x.id === selectedId);
      if (found) setPackingForm({ name: found.name, capacityKg: found.capacityKg, capacityUnit: found.capacityUnit || "kg", material: found.material, notes: found.notes });
    } else if (effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") {
      const found = godowns.find(x => x.id === selectedId);
      if (found) setGodownForm({ code: found.code, name: found.name, location: found.location, temperature: found.temperature, capacityKg: found.capacityKg, managerName: found.managerName, status: found.status, notes: found.notes || "" });
    } else if (effectiveSubPage.startsWith("master-users")) {
      const found = users.find(x => x.id === selectedId);
      if (found) {
        setUserForm({
          employeeId: found.employeeId || "",
          employeeName: found.employeeName || "",
          passportNumber: found.passportNumber || "",
          passportIssue: found.passportIssue || "",
          passportExpiry: found.passportExpiry || "",
          workPermitNumber: found.workPermitNumber || "",
          workPermitIssue: found.workPermitIssue || "",
          workPermitExpiry: found.workPermitExpiry || "",
          visaNumber: found.visaNumber || "",
          visaIssue: found.visaIssue || "",
          visaExpiry: found.visaExpiry || "",
          insuranceNumber: found.insuranceNumber || "",
          insuranceIssue: found.insuranceIssue || "",
          insuranceExpiry: found.insuranceExpiry || "",
          healthMedicalNumber: found.healthMedicalNumber || "",
          healthMedicalIssue: found.healthMedicalIssue || "",
          healthMedicalExpiry: found.healthMedicalExpiry || "",
          dateOfBirth: found.dateOfBirth || "",
          dateOfJoin: found.dateOfJoin || "",
          dateOfRejoin: found.dateOfRejoin || "",
          basicSalary: found.basicSalary || 0,
          allowances: found.allowances || 0,
          overtime: found.overtime || 0,
          totalSalary: found.totalSalary || 0,
          role: found.role || "Staff",
          responsibility: found.responsibility || "",
          username: found.username || "",
          password: found.password || "",
          allowedFeatures: found.allowedFeatures || [],
          featurePermissions: found.featurePermissions || {},
          accessMode: found.accessMode || (found.accessEnd ? "custom" : "lifetime"),
          accessStart: found.accessStart || "",
          accessEnd: found.accessEnd || "",
          accountStatus: found.accountStatus || "active"
        });
      }
    }
  }, [selectedId, effectiveSubPage, users]);

  // Metadata mappings
  let title = "";
  let subtitle = "";
  let currentRole = "";

  if (effectiveSubPage === "master-accounts-groups") {
    title = "Accounting Groups Console";
    subtitle = "Configure structural headers for account balances";
  } else if (effectiveSubPage === "master-accounts-ledger") {
    title = "General Ledger Master";
    subtitle = "Configure transactional ledger accounts and opening books";
  } else if (effectiveSubPage === "master-accounts-customer") {
    title = "Customer Accounts Master";
    subtitle = "Modify profiles and ledger configurations for buyers";
  } else if (effectiveSubPage === "master-accounts-supplier") {
    title = "Supplier Accounts Master";
    subtitle = "Register and manage vendor/supplier profiles and tax details";
  } else if (effectiveSubPage === "master-inventory-items") {
    title = "Inventory Catalog Master";
    subtitle = "Create and modify inventory products database";
  } else if (effectiveSubPage === "master-inventory-categories") {
    title = "Product Categories Console";
    subtitle = "Configure categorizations and standard GST percentages";
  } else if (effectiveSubPage === "master-inventory-unit") {
    title = "Measurement Units Master";
    subtitle = "Define unit labels, shortnames, and decimal structures";
  } else if (effectiveSubPage === "master-inventory-packing") {
    title = "Packing Type Definitions";
    subtitle = "Register standard bag weights and wrapping capacities";
  } else if (effectiveSubPage === "master-users-status") {
    title = "Employee Status Dashboard";
    subtitle = "Monitor active employees, pay scales, credentials, and passport/visa validity";
  } else if (effectiveSubPage === "master-users-creation") {
    title = "Employee Creation Master";
    subtitle = "Register a new employee with comprehensive biographical, document, and payroll specifications";
  } else if (effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") {
    title = "Godown & Warehouse Creation Master";
    subtitle = "Register, configure, and manage Godowns A-R and custom warehouse storage facilities";
  }

  // Active role users
  const filteredUsers = users;

  const getRolePrivileges = (role: string) => {
    switch (role) {
      case "data-entry": return "Stock receipts, dispatch logs, read catalogs, godown assignments.";
      case "cashier": return "Voucher invoicing, cash checkout counters, printing slips, POS access.";
      case "accountant": return "General ledger audits, trial balance checks, tax reports, P&L views.";
      case "manager": return "Inventory resets, category parameters, warehouse allocation rules.";
      case "general-manager": return "Full dashboard metrics, price catalog resets, override restrictions.";
      case "owner": return "Total administration, delete records, clear analytics logs, system resets.";
      case "worker": return "Godown stock inspections, shelf packing logs, dispatch checklist ticks.";
      case "staff": return "Basic inquiries, customer support log writes, draft voucher sheets.";
      default: return "No privileges assigned.";
    }
  };

  const handleActionSubmit = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e && typeof e.preventDefault === "function") {
      e.preventDefault();
    }

    if (activeCompanyId === "all") {
      toast.error("Read-Only Mode: Creating, editing, or deleting master records is disabled in All Companies combined view. Switch to a specific company branch to make changes.");
      return;
    }

    if (effectiveSubPage.startsWith("master-users")) {
      const name = userForm.employeeName.trim();
      if (!name) {
        toast.error("Please enter Employee Name.");
        return;
      }

      if (!selectedId) {
        // CREATE NEW EMPLOYEE (Persisted to PostgreSQL via /api/users)
        const autoEmpId = userForm.employeeId.trim() || `EMP-${String(users.length + 1).padStart(3, '0')}`;
        const autoUsername = userForm.username.trim().toLowerCase() || name.toLowerCase().replace(/\s+/g, "");
        const autoPassword = userForm.password ? userForm.password.trim() : "123";

        const newUserPayload: any = {
          ...userForm,
          id: "usr_" + Date.now(),
          employeeId: autoEmpId,
          employeeName: name,
          username: autoUsername,
          password: autoPassword,
          role: userForm.role || "Staff",
          totalSalary: (userForm.basicSalary || 0) + (userForm.allowances || 0) + (userForm.overtime || 0),
          allowedFeatures: Array.isArray(userForm.allowedFeatures) ? userForm.allowedFeatures : [],
          ...accessFieldsForSave()
        };
        if (!newUserPayload.accessOk) { toast.error(newUserPayload.accessOk === false ? accessProblem() : "Check the access period."); return; }
        delete newUserPayload.accessOk;

        if (onAddUser) {
          const saved = await onAddUser(newUserPayload);
          if (!saved) return;
          setUsers(prev => {
            const nextList = [...prev.filter(x => x.id !== saved.id), saved];
            localStorage.setItem("master_users", JSON.stringify(nextList));
            return nextList;
          });
        } else {
          setUsers(prev => {
            const nextList = [...prev, newUserPayload];
            localStorage.setItem("master_users", JSON.stringify(nextList));
            return nextList;
          });
          toast.success(`Employee "${name}" registered! User ID: "${autoUsername}" | Password: "${autoPassword}"`);
        }

        setUserForm({
          employeeId: "", employeeName: "", passportNumber: "", passportIssue: "", passportExpiry: "", workPermitNumber: "",
          workPermitIssue: "", workPermitExpiry: "", visaNumber: "", visaIssue: "", visaExpiry: "", insuranceNumber: "",
          insuranceIssue: "", insuranceExpiry: "", healthMedicalNumber: "", healthMedicalIssue: "", healthMedicalExpiry: "",
          dateOfBirth: "", dateOfJoin: "", dateOfRejoin: "", basicSalary: 0, allowances: 0, overtime: 0, totalSalary: 0,
          role: "Staff", responsibility: "", username: "", password: "", allowedFeatures: [], accessMode: "lifetime", accessStart: "", accessEnd: ""
        });
        setOpenPermissionCategories([]);
        setSelectedId("");
        return;
      } else {
        // UPDATE EXISTING EMPLOYEE
        const patchPayload: any = {
          ...userForm,
          employeeName: name,
          username: userForm.username ? userForm.username.trim().toLowerCase() : undefined,
          password: userForm.password ? userForm.password.trim() : undefined,
          totalSalary: (userForm.basicSalary || 0) + (userForm.allowances || 0) + (userForm.overtime || 0),
          ...accessFieldsForSave()
        };
        if (!patchPayload.accessOk) { toast.error(accessProblem()); return; }
        delete patchPayload.accessOk;
        if (onUpdateUser) {
          const ok = await onUpdateUser(selectedId, patchPayload);
          if (!ok) return;
        }
        setUsers(prev => {
          const nextList = prev.map(x => x.id === selectedId ? {
            ...x,
            ...userForm,
            employeeName: name,
            username: userForm.username ? userForm.username.trim().toLowerCase() : (x as any).username,
            password: userForm.password ? userForm.password.trim() : (x.password || "123"),
            totalSalary: (userForm.basicSalary || 0) + (userForm.allowances || 0) + (userForm.overtime || 0),
            allowedFeatures: Array.isArray(userForm.allowedFeatures) ? userForm.allowedFeatures : (x.allowedFeatures || []),
            accessMode: patchPayload.accessMode, accessStart: patchPayload.accessStart, accessEnd: patchPayload.accessEnd, accountStatus: patchPayload.accountStatus
          } : x);
          localStorage.setItem("master_users", JSON.stringify(nextList));
          return nextList;
        });

        toast.success(`Employee "${name}" details updated successfully!`);
        setSelectedId("");
        return;
      }
    }

    const masterHeaders = { "Content-Type": "application/json", "X-Company-Id": activeCompanyId };

    if (activeAction === "create") {
      if (effectiveSubPage === "master-accounts-groups") {
        const newGroup = { ...groupForm, id: "g_" + Date.now() };
        const res = await fetch("/api/master/groups", { method: "POST", headers: masterHeaders, body: JSON.stringify(newGroup) });
        if (!res.ok) { const e = await res.json().catch(() => ({})); toast.error(`Failed to save group: ${e?.error || res.statusText}`); return; }
        const saved = await res.json();
        const nextGroups = [...groups, saved];
        setGroups(nextGroups);
        setStoredScoped("master_groups", nextGroups);
        notifyMasterLedgersUpdated(activeCompanyId);
        toast.success(`Group "${saved.name}" saved to PostgreSQL!`);
        setGroupForm({ code: "", name: "", type: "Asset", description: "" });
      } else if (effectiveSubPage === "master-accounts-ledger") {
        const newLedger = { ...ledgerForm, id: "l_" + Date.now() };
        const res = await fetch("/api/master/ledgers", { method: "POST", headers: masterHeaders, body: JSON.stringify(newLedger) });
        if (!res.ok) { const e = await res.json().catch(() => ({})); toast.error(`Failed to save ledger: ${e?.error || res.statusText}`); return; }
        const saved = await res.json();
        const nextLedgers = [...ledgers, saved];
        setLedgers(nextLedgers);
        setStoredScoped("master_ledgers", nextLedgers);
        notifyMasterLedgersUpdated(activeCompanyId);
        toast.success(`Ledger "${saved.name}" saved to PostgreSQL!`);
        setLedgerForm({ code: "", name: "", group: groups[0]?.name || "", openingBalance: 0, description: "" });
      } else if (effectiveSubPage === "master-accounts-customer") {
        const resolvedCountry = normalizePartnerCountry(customerForm.country);
        const combinedAddress =
          combineAddressWithCountry([addressLine1, addressLine2, addressLine3, addressLine4], resolvedCountry) ||
          combineAddressWithCountry([customerForm.address], resolvedCountry);
        const customerPayload: Omit<Customer, "id"> = {
          ...customerForm,
          country: resolvedCountry,
          address: combinedAddress,
          creditLimitDays: parseOptionalCreditDays(customerForm.creditLimitDays),
          creditLimitAmount: parseOptionalCreditAmount(customerForm.creditLimitAmount),
        };
        const ok = await onAddCustomer(customerPayload);
        if (ok) {
          toast.success(`Customer "${customerForm.name}" added to backend!`);
          setCustomerForm({ name: "", email: "", phone: "", whatsappNumber: "", viberNumber: "", address: "", country: DEFAULT_PARTNER_COUNTRY, gstNo: "", viberId: "", creditLimitDays: "", creditLimitAmount: "" });
          setAddressLine1("");
          setAddressLine2("");
          setAddressLine3("");
          setAddressLine4("");
        }
      } else if (effectiveSubPage === "master-accounts-supplier") {
        if (onAddSupplier) {
          const resolvedCountry = normalizePartnerCountry(supplierForm.country);
          const combinedAddress =
            combineAddressWithCountry([supAddressLine1, supAddressLine2, supAddressLine3, supAddressLine4], resolvedCountry) ||
            combineAddressWithCountry([supplierForm.address], resolvedCountry);
          const supplierPayload: Omit<Supplier, "id"> = {
            ...supplierForm,
            country: resolvedCountry,
            address: combinedAddress,
            creditLimitDays: parseOptionalCreditDays(supplierForm.creditLimitDays),
            creditLimitAmount: parseOptionalCreditAmount(supplierForm.creditLimitAmount),
          };
          const ok = await onAddSupplier(supplierPayload);
          if (ok) {
            toast.success(`Supplier "${supplierForm.name}" registered in database!`);
            setSupplierForm({ name: "", email: "", phone: "", address: "", country: DEFAULT_PARTNER_COUNTRY, gstNo: "", currency: "MVR", creditLimitDays: "", creditLimitAmount: "" });
            setSupAddressLine1("");
            setSupAddressLine2("");
            setSupAddressLine3("");
            setSupAddressLine4("");
          }
        }
      } else if (effectiveSubPage === "master-inventory-items") {
        const cleanItemName = itemForm.name.trim();
        if (!cleanItemName) {
          toast.error("Please enter a Product Catalog Name.");
          return;
        }
        const existingDup = activeInventoryProducts.find(
          p => p.name.trim().toLowerCase() === cleanItemName.toLowerCase()
        );
        if (existingDup) {
          toast.error(
            `Duplicate item: "${existingDup.name}" already exists in the database and cannot be entered again.`,
            { id: "duplicate-inventory-item" }
          );
          return;
        }

        const packingCheck = validateItemPackingOptions([
          { slot: 1, packingType: itemForm.packing1, sellingPrice: itemForm.price1 },
          { slot: 2, packingType: itemForm.packing2, sellingPrice: itemForm.price2 },
          { slot: 3, packingType: itemForm.packing3, sellingPrice: itemForm.price3 },
        ]);
        if (packingCheck.error) {
          toast.error(packingCheck.error, { id: "missing-packing-option-error" });
          return;
        }

        const purchaseCost = Number(itemForm.buyPrice) || 0;
        const lowSellingPriceOptions = [
          { label: "Packing Option 1", raw: itemForm.price1, packingType: itemForm.packing1 },
          { label: "Packing Option 2", raw: itemForm.price2, packingType: itemForm.packing2 },
          { label: "Packing Option 3", raw: itemForm.price3, packingType: itemForm.packing3 },
        ].filter(opt =>
          isSellingPriceBlockedBelowCost({
            unit: itemForm.unit,
            packingType: opt.packingType,
            purchaseCost,
            sellingPrice: opt.raw,
          })
        );

        if (lowSellingPriceOptions.length > 0) {
          toast.error(
            `Selling price is lower than Standard Purchase Cost (MVR ${fmtAmount(purchaseCost)}) in ${lowSellingPriceOptions.map(o => o.label).join(", ")}. Cannot create record.`,
            { id: "low-selling-price-error" }
          );
          return;
        }

        const packingsList = [
          { type: itemForm.packing1?.trim(), price: parseFloat(String(itemForm.price1)) },
          { type: itemForm.packing2?.trim(), price: parseFloat(String(itemForm.price2)) },
          { type: itemForm.packing3?.trim(), price: parseFloat(String(itemForm.price3)) },
        ].filter(p => p.type);

        const validTypes = packingsList.map(p => p.type as string);
        const packingPricesMap: Record<string, number> = {};
        packingsList.forEach(p => {
          if (p.type && !isNaN(p.price) && p.price > 0) {
            packingPricesMap[p.type] = p.price;
          }
        });

        const defaultSellPrice = packingsList[0]?.price && !isNaN(packingsList[0].price) && packingsList[0].price > 0
          ? packingsList[0].price
          : (itemForm.sellPrice || 150);

        if (packingsList.length > 0) {
          const payload = {
            name: cleanItemName,
            category: itemForm.category,
            unit: itemForm.unit,
            packingType: validTypes.join(", "),
            packingTypes: validTypes,
            packingPrices: packingPricesMap,
            packing1: itemForm.packing1,
            price1: itemForm.price1,
            packing2: itemForm.packing2,
            price2: itemForm.price2,
            packing3: itemForm.packing3,
            price3: itemForm.price3,
            buyPrice: itemForm.buyPrice || 0,
            sellPrice: defaultSellPrice,
            gstPercent: itemForm.gstPercent ?? 0
          };
          const ok = await onAddProduct(payload as any);
          if (ok) {
            toast.success(`Product "${cleanItemName}" registered with ${validTypes.length} packing types!`);
            setItemForm({
              name: "", category: availableCategoryNames[0] || "", unit: "kg", packingType: "", packingTypes: [], buyPrice: 100, sellPrice: 150, gstPercent: 0,
              packing1: "", price1: "", packing2: "", price2: "", packing3: "", price3: ""
            });
          }
        } else {
          const payload = {
            name: cleanItemName,
            category: itemForm.category,
            unit: itemForm.unit,
            packingType: "Standard",
            packingTypes: ["Standard"],
            buyPrice: itemForm.buyPrice || 0,
            sellPrice: itemForm.sellPrice || 150,
            gstPercent: itemForm.gstPercent ?? 0
          };
          const ok = await onAddProduct(payload as any);
          if (ok) {
            toast.success(`Product "${cleanItemName}" registered in catalog!`);
            setItemForm({
              name: "", category: availableCategoryNames[0] || "", unit: "kg", packingType: "", packingTypes: [], buyPrice: 100, sellPrice: 150, gstPercent: 0,
              packing1: "", price1: "", packing2: "", price2: "", packing3: "", price3: ""
            });
          }
        }
      } else if (effectiveSubPage === "master-inventory-categories") {
        const newCat = { ...categoryForm, id: "cat_" + Date.now() };
        const res = await fetch("/api/master/categories", { method: "POST", headers: masterHeaders, body: JSON.stringify(newCat) });
        if (!res.ok) { const e = await res.json().catch(() => ({})); toast.error(`Failed to save category: ${e?.error || res.statusText}`); return; }
        const saved = await res.json();
        setCategories(prev => [...prev, saved]);
        toast.success(`Category "${saved.name}" saved to PostgreSQL!`);
        setCategoryForm({ name: "", hsnCode: "", gstRate: 12, description: "" });
      } else if (effectiveSubPage === "master-inventory-unit") {
        const newUnit = { ...unitForm, id: "unit_" + Date.now() };
        const res = await fetch("/api/master/units", { method: "POST", headers: masterHeaders, body: JSON.stringify(newUnit) });
        if (!res.ok) { const e = await res.json().catch(() => ({})); toast.error(`Failed to save unit: ${e?.error || res.statusText}`); return; }
        const saved = await res.json();
        setUnits(prev => [...prev, saved]);
        toast.success(`Unit "${saved.fullName || saved.shortName}" saved to PostgreSQL!`);
        setUnitForm({ shortName: "", fullName: "", decimalPlaces: 2 });
      } else if (effectiveSubPage === "master-inventory-packing") {
        const newPack = { ...packingForm, id: "pack_" + Date.now() };
        const res = await fetch("/api/master/packings", { method: "POST", headers: masterHeaders, body: JSON.stringify(newPack) });
        if (!res.ok) { const e = await res.json().catch(() => ({})); toast.error(`Failed to save packing: ${e?.error || res.statusText}`); return; }
        const saved = await res.json();
        setPackings(prev => [...prev, saved]);
        toast.success(`Packing "${saved.name}" saved to PostgreSQL!`);
        setPackingForm({ name: "", capacityKg: 50, capacityUnit: "kg", material: "", notes: "" });
      } else if (effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") {
        const newGdn = { ...godownForm, id: "gdn_" + Date.now() };
        const res = await fetch("/api/master/godowns", { method: "POST", headers: masterHeaders, body: JSON.stringify(newGdn) });
        if (!res.ok) { const e = await res.json().catch(() => ({})); toast.error(`Failed to save godown: ${e?.error || res.statusText}`); return; }
        const saved = await res.json();
        setGodowns(prev => [...prev, saved]);
        toast.success(`Warehouse Godown "${saved.name} (${saved.code})" saved to PostgreSQL!`);
        setGodownForm({ code: "", name: "", location: "", temperature: "22°C Spices Ambient", capacityKg: 50000, managerName: "", status: "Active", notes: "" });
      }
    } else if (activeAction === "edit") {
      if (!selectedId) {
        toast.error("Please select a record to update.");
        return;
      }
      if (effectiveSubPage === "master-accounts-groups") {
        const res = await fetch(`/api/master/groups/${encodeURIComponent(selectedId)}`, { method: "PUT", headers: masterHeaders, body: JSON.stringify({ ...groupForm, id: selectedId }) });
        if (!res.ok) { const e = await res.json().catch(() => ({})); toast.error(`Failed to update group: ${e?.error || res.statusText}`); return; }
        const saved = await res.json();
        const nextGroups = groups.map(x => x.id === selectedId ? saved : x);
        setGroups(nextGroups);
        setStoredScoped("master_groups", nextGroups);
        notifyMasterLedgersUpdated(activeCompanyId);
        toast.success(`Group "${saved.name}" updated in PostgreSQL.`);
        setGroupForm({ code: "", name: "", type: "Asset", description: "" });
      } else if (effectiveSubPage === "master-accounts-ledger") {
        const res = await fetch(`/api/master/ledgers/${encodeURIComponent(selectedId)}`, { method: "PUT", headers: masterHeaders, body: JSON.stringify({ ...ledgerForm, id: selectedId }) });
        if (!res.ok) { const e = await res.json().catch(() => ({})); toast.error(`Failed to update ledger: ${e?.error || res.statusText}`); return; }
        const saved = await res.json();
        const nextLedgers = ledgers.map(x => x.id === selectedId ? saved : x);
        setLedgers(nextLedgers);
        setStoredScoped("master_ledgers", nextLedgers);
        notifyMasterLedgersUpdated(activeCompanyId);
        toast.success(`Ledger "${saved.name}" updated in PostgreSQL.`);
        setLedgerForm({ code: "", name: "", group: groups[0]?.name || "", openingBalance: 0, description: "" });
      } else if (effectiveSubPage === "master-inventory-items") {
        const cleanItemName = itemForm.name.trim();
        if (!cleanItemName) {
          toast.error("Please enter a Product Catalog Name.");
          return;
        }
        const existingDup = activeInventoryProducts.find(
          p => p.id !== selectedId && p.name.trim().toLowerCase() === cleanItemName.toLowerCase()
        );
        if (existingDup) {
          toast.error(
            `Duplicate item: "${existingDup.name}" already exists in the database and cannot be duplicated.`,
            { id: "duplicate-inventory-item" }
          );
          return;
        }

        const packingsList = [
          { type: itemForm.packing1?.trim(), price: parseFloat(String(itemForm.price1)) },
          { type: itemForm.packing2?.trim(), price: parseFloat(String(itemForm.price2)) },
          { type: itemForm.packing3?.trim(), price: parseFloat(String(itemForm.price3)) },
        ].filter(p => p.type);

        const validTypes = packingsList.map(p => p.type as string);
        const packingPricesMap: Record<string, number> = {};
        packingsList.forEach(p => {
          if (p.type && !isNaN(p.price) && p.price > 0) {
            packingPricesMap[p.type] = p.price;
          }
        });

        const defaultSellPrice = packingsList[0]?.price && !isNaN(packingsList[0].price) && packingsList[0].price > 0
          ? packingsList[0].price
          : (itemForm.sellPrice || 150);

        if (selectedId) {
          const found = products.find(x => x.id === selectedId);
          if (found) {
            const payload = {
              name: cleanItemName,
              category: itemForm.category,
              unit: itemForm.unit,
              packingType: validTypes.join(", ") || itemForm.packingType || "Standard",
              packingTypes: validTypes.length > 0 ? validTypes : ["Standard"],
              packingPrices: packingPricesMap,
              packing1: itemForm.packing1,
              price1: itemForm.price1,
              packing2: itemForm.packing2,
              price2: itemForm.price2,
              packing3: itemForm.packing3,
              price3: itemForm.price3,
              buyPrice: itemForm.buyPrice || 0,
              sellPrice: defaultSellPrice,
              gstPercent: itemForm.gstPercent ?? 0
            };
            let ok = true;
            if (onUpdateProduct) {
              ok = await onUpdateProduct(selectedId, payload);
            } else if (onAddProduct) {
              ok = await onAddProduct({ ...found, ...payload } as any);
            }
            if (ok) {
              setSelectedId("");
              setInventoryLookupQuery("");
              setActiveAction("create");
              setItemForm({
                name: "", category: availableCategoryNames[0] || "", unit: "kg", packingType: "", packingTypes: [], buyPrice: 100, sellPrice: 150, gstPercent: 0,
                packing1: "", price1: "", packing2: "", price2: "", packing3: "", price3: ""
              });
            }
          }
        }
      } else if (effectiveSubPage === "master-accounts-customer") {
        if (onUpdateCustomer && selectedId) {
          const resolvedCountry = normalizePartnerCountry(customerForm.country);
          const combinedAddress =
            combineAddressWithCountry([addressLine1, addressLine2, addressLine3, addressLine4], resolvedCountry) ||
            combineAddressWithCountry([customerForm.address], resolvedCountry);
          const ok = await onUpdateCustomer(selectedId, {
            ...customerForm,
            country: resolvedCountry,
            address: combinedAddress,
            creditLimitDays: parseOptionalCreditDays(customerForm.creditLimitDays),
            creditLimitAmount: parseOptionalCreditAmount(customerForm.creditLimitAmount),
          });
          if (ok) {
            toast.success(`Customer "${customerForm.name}" updated!`);
            setCustomerForm({ name: "", email: "", phone: "", whatsappNumber: "", viberNumber: "", address: "", country: DEFAULT_PARTNER_COUNTRY, gstNo: "", viberId: "", creditLimitDays: "", creditLimitAmount: "" });
            setAddressLine1("");
            setAddressLine2("");
            setAddressLine3("");
            setAddressLine4("");
          }
        }
      } else if (effectiveSubPage === "master-accounts-supplier") {
        if (onUpdateSupplier && selectedId) {
          const resolvedCountry = normalizePartnerCountry(supplierForm.country);
          const combinedAddress =
            combineAddressWithCountry([supAddressLine1, supAddressLine2, supAddressLine3, supAddressLine4], resolvedCountry) ||
            combineAddressWithCountry([supplierForm.address], resolvedCountry);
          const ok = await onUpdateSupplier(selectedId, {
            ...supplierForm,
            country: resolvedCountry,
            address: combinedAddress,
            creditLimitDays: parseOptionalCreditDays(supplierForm.creditLimitDays),
            creditLimitAmount: parseOptionalCreditAmount(supplierForm.creditLimitAmount),
          });
          if (ok) {
            toast.success(`Supplier "${supplierForm.name}" updated!`);
            setSupplierForm({ name: "", email: "", phone: "", address: "", country: DEFAULT_PARTNER_COUNTRY, gstNo: "", currency: "MVR", creditLimitDays: "", creditLimitAmount: "" });
            setSupAddressLine1("");
            setSupAddressLine2("");
            setSupAddressLine3("");
            setSupAddressLine4("");
          }
        }
      } else if (effectiveSubPage === "master-inventory-categories") {
        const res = await fetch(`/api/master/categories/${encodeURIComponent(selectedId)}`, { method: "PUT", headers: masterHeaders, body: JSON.stringify({ ...categoryForm, id: selectedId }) });
        if (!res.ok) { const e = await res.json().catch(() => ({})); toast.error(`Failed to update category: ${e?.error || res.statusText}`); return; }
        const saved = await res.json();
        const nextCats = categories.map(x => x.id === selectedId ? saved : x);
        setCategories(nextCats);
        setStoredScoped("master_categories", nextCats);
        toast.success(`Category "${saved.name}" updated in PostgreSQL.`);
        setCategoryForm({ name: "", hsnCode: "", gstRate: 12, description: "" });
      } else if (effectiveSubPage === "master-inventory-unit") {
        const res = await fetch(`/api/master/units/${encodeURIComponent(selectedId)}`, { method: "PUT", headers: masterHeaders, body: JSON.stringify({ ...unitForm, id: selectedId }) });
        if (!res.ok) { const e = await res.json().catch(() => ({})); toast.error(`Failed to update unit: ${e?.error || res.statusText}`); return; }
        const saved = await res.json();
        const nextUnits = units.map(x => x.id === selectedId ? saved : x);
        setUnits(nextUnits);
        setStoredScoped("master_units", nextUnits);
        toast.success(`Measurement unit "${saved.fullName || saved.shortName}" updated in PostgreSQL.`);
        setUnitForm({ shortName: "", fullName: "", decimalPlaces: 2 });
      } else if (effectiveSubPage === "master-inventory-packing") {
        const res = await fetch(`/api/master/packings/${encodeURIComponent(selectedId)}`, { method: "PUT", headers: masterHeaders, body: JSON.stringify({ ...packingForm, id: selectedId }) });
        if (!res.ok) { const e = await res.json().catch(() => ({})); toast.error(`Failed to update packing: ${e?.error || res.statusText}`); return; }
        const saved = await res.json();
        const nextPackings = packings.map(x => x.id === selectedId ? saved : x);
        setPackings(nextPackings);
        setStoredScoped("master_packings", nextPackings);
        toast.success(`Packing profile "${saved.name}" updated in PostgreSQL.`);
        setPackingForm({ name: "", capacityKg: 50, capacityUnit: "kg", material: "", notes: "" });
      } else if (effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") {
        const res = await fetch(`/api/master/godowns/${encodeURIComponent(selectedId)}`, { method: "PUT", headers: masterHeaders, body: JSON.stringify({ ...godownForm, id: selectedId }) });
        if (!res.ok) { const e = await res.json().catch(() => ({})); toast.error(`Failed to update godown: ${e?.error || res.statusText}`); return; }
        const saved = await res.json();
        const nextGodowns = godowns.map(x => x.id === selectedId ? saved : x);
        setGodowns(nextGodowns);
        setStoredScoped("master_godowns", nextGodowns);

        const codeList = nextGodowns.map(g => (g.code || g.name || g.id).trim().toUpperCase()).filter(Boolean);
        const listKey = `company_${activeCompanyId}_godowns_list`;
        localStorage.setItem(listKey, JSON.stringify(codeList));

        const metaKey = `company_${activeCompanyId}_godowns_metadata`;
        let existingMeta: Record<string, any> = {};
        try {
          const s = localStorage.getItem(metaKey);
          if (s) existingMeta = JSON.parse(s);
        } catch (e) {}
        nextGodowns.forEach(g => {
          const code = (g.code || g.name || g.id).trim().toUpperCase();
          if (code) {
            existingMeta[code] = {
              name: g.name || `Godown ${code}`,
              code: code,
              climate: g.climateControl || "Ambient Dry Storage (20-25°C)",
              capacity: g.capacityTons ? `${g.capacityTons} Tons` : "Standard Storage",
              manager: g.managerName || "Warehouse Staff",
              address: g.address || "Warehouse Compound"
            };
          }
        });
        localStorage.setItem(metaKey, JSON.stringify(existingMeta));
        window.dispatchEvent(new Event("godowns_updated"));
        toast.success(`Godown "${godownForm.name}" details updated.`);
        setGodownForm({ code: "", name: "", location: "", temperature: "", capacityKg: 0, managerName: "", status: "active", notes: "" });
      } else if (effectiveSubPage.startsWith("master-users")) {
        const name = userForm.employeeName.trim();
        const updatedUsers = users.map(x => x.id === selectedId ? {
          ...x,
          ...userForm,
          employeeName: name || x.employeeName,
          username: userForm.username ? userForm.username.trim().toLowerCase() : x.username,
          password: userForm.password ? userForm.password.trim() : (x.password || "123"),
          totalSalary: (userForm.basicSalary || 0) + (userForm.allowances || 0) + (userForm.overtime || 0),
          allowedFeatures: Array.isArray(userForm.allowedFeatures) ? userForm.allowedFeatures : (x.allowedFeatures || [])
        } : x);
        setUsers(updatedUsers);
        localStorage.setItem("master_users", JSON.stringify(updatedUsers));
        toast.success(`Employee "${name || userForm.username}" details updated successfully!`);
        setUserForm({
          employeeId: "", employeeName: "", passportNumber: "", passportIssue: "", passportExpiry: "", workPermitNumber: "",
          workPermitIssue: "", workPermitExpiry: "", visaNumber: "", visaIssue: "", visaExpiry: "", insuranceNumber: "",
          insuranceIssue: "", insuranceExpiry: "", healthMedicalNumber: "", healthMedicalIssue: "", healthMedicalExpiry: "",
          dateOfBirth: "", dateOfJoin: "", dateOfRejoin: "", basicSalary: 0, allowances: 0, overtime: 0, totalSalary: 0,
          role: "Staff", responsibility: "", username: "", password: "", allowedFeatures: [], accessMode: "lifetime", accessStart: "", accessEnd: ""
        });
      } else {
        toast.success("Record updated successfully.");
      }

      setSelectedId("");
      setActiveAction("create");
    }
  };

  const handleDeleteRecord = async () => {
    if (activeCompanyId === "all") {
      toast.error("Read-Only Mode: Deleting master records is disabled in All Companies combined view. Switch to a specific company branch to make changes.");
      return;
    }
    if (!selectedId) {
      toast.error("Please select a record to remove.");
      return;
    }
    const delHeaders = { "X-Company-Id": activeCompanyId };
    if (effectiveSubPage === "master-accounts-groups") {
      await fetch(`/api/master/groups/${encodeURIComponent(selectedId)}`, { method: "DELETE", headers: delHeaders }).catch(() => {});
      const nextGroups = groups.filter(x => x.id !== selectedId);
      setGroups(nextGroups);
      setStoredScoped("master_groups", nextGroups);
      notifyMasterLedgersUpdated(activeCompanyId);
      toast.success("Group removed from PostgreSQL.");
    } else if (effectiveSubPage === "master-accounts-ledger") {
      await fetch(`/api/master/ledgers/${encodeURIComponent(selectedId)}`, { method: "DELETE", headers: delHeaders }).catch(() => {});
      const nextLedgers = ledgers.filter(x => x.id !== selectedId);
      setLedgers(nextLedgers);
      setStoredScoped("master_ledgers", nextLedgers);
      notifyMasterLedgersUpdated(activeCompanyId);
      toast.success("Ledger account erased from PostgreSQL.");
    } else if (effectiveSubPage === "master-accounts-customer") {
      if (onDeleteCustomer) {
        await onDeleteCustomer(selectedId);
      }
      toast.success("Customer account removed.");
    } else if (effectiveSubPage === "master-accounts-supplier") {
      if (onDeleteSupplier) {
        await onDeleteSupplier(selectedId);
      }
      toast.success("Supplier account removed.");
    } else if (effectiveSubPage === "master-inventory-items") {
      if (onDeleteProduct) {
        await onDeleteProduct(selectedId);
      }
      toast.success("Item removed from inventory catalog.");
    } else if (effectiveSubPage === "master-inventory-categories") {
      await fetch(`/api/master/categories/${encodeURIComponent(selectedId)}`, { method: "DELETE", headers: delHeaders }).catch(() => {});
      setCategories(prev => prev.filter(x => x.id !== selectedId));
      toast.success("Category removed from PostgreSQL.");
    } else if (effectiveSubPage === "master-inventory-unit") {
      await fetch(`/api/master/units/${encodeURIComponent(selectedId)}`, { method: "DELETE", headers: delHeaders }).catch(() => {});
      setUnits(prev => prev.filter(x => x.id !== selectedId));
      toast.success("Unit removed from PostgreSQL.");
    } else if (effectiveSubPage === "master-inventory-packing") {
      await fetch(`/api/master/packings/${encodeURIComponent(selectedId)}`, { method: "DELETE", headers: delHeaders }).catch(() => {});
      setPackings(prev => prev.filter(x => x.id !== selectedId));
      toast.success("Packing profile removed from PostgreSQL.");
    } else if (effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") {
      const target = godowns.find(x => x.id === selectedId);
      await fetch(`/api/master/godowns/${encodeURIComponent(selectedId)}`, { method: "DELETE", headers: delHeaders }).catch(() => {});
      const updatedGodowns = godowns.filter(x => x.id !== selectedId);
      setGodowns(updatedGodowns);

      if (target) {
        const codeToDelete = (target.code || target.name || target.id).trim().toUpperCase();
        const listKey = `company_${activeCompanyId}_godowns_list`;
        const currentList: string[] = godowns.filter(x => x.id !== selectedId).map(g => (g.code || g.name || g.id).trim().toUpperCase()).filter(Boolean);
        localStorage.setItem(listKey, JSON.stringify(currentList));

        const metaKey = `company_${activeCompanyId}_godowns_metadata`;
        try {
          const meta = JSON.parse(localStorage.getItem(metaKey) || "{}");
          delete meta[codeToDelete];
          localStorage.setItem(metaKey, JSON.stringify(meta));
        } catch (e) {}

        window.dispatchEvent(new Event("godowns_updated"));
      }
      toast.success("Godown removed from Masters registry and Godown Hub.");
    } else if (effectiveSubPage.startsWith("master-users")) {
      if (onDeleteUser) {
        await onDeleteUser(selectedId);
      }
      setUsers(prev => prev.filter(x => x.id !== selectedId));
      toast.success("Employee record deleted.");
    } else {
      toast.success("Record deleted successfully.");
    }
    setSelectedId("");
  };

  const handleConfirmMasterFormCreate = async (
    formType: MasterFormType,
    data: Record<string, any>
  ): Promise<boolean> => {
    if (activeCompanyId === "all") {
      toast.error("Switch to a specific company branch to create records.");
      return false;
    }

    if (formType === "customer") {
      const isCredit = Boolean(
        data.isCreditCustomer ??
          ((Number(data.creditLimitDays) || 0) > 0 || (Number(data.creditLimitAmount) || 0) > 0)
      );
      const ok = await onAddCustomer({
        name: String(data.name || "").trim(),
        phone: String(data.phone || "").trim(),
        whatsappNumber: String(data.whatsappNumber || "").trim() || undefined,
        viberNumber: String(data.viberNumber || "").trim() || undefined,
        email: String(data.email || "").trim(),
        address: String(data.address || "").trim(),
        country: normalizePartnerCountry(data.country || data.registrationForm?.country),
        gstNo: String(data.gstNo || "").trim(),
        creditLimitDays: isCredit ? Number(data.creditLimitDays) || 0 : 0,
        creditLimitAmount: isCredit ? Number(data.creditLimitAmount) || 0 : 0,
        ...(data.creditApplication ? { creditApplication: data.creditApplication } : {}),
        ...(data.registrationForm ? { registrationForm: data.registrationForm } : {}),
      });
      return Boolean(ok);
    }

    if (formType === "supplier") {
      if (!onAddSupplier) {
        toast.error("Supplier creation handler is unavailable.");
        return false;
      }
      const ok = await onAddSupplier({
        name: String(data.name || "").trim(),
        phone: String(data.phone || "").trim(),
        email: String(data.email || "").trim(),
        address: String(data.address || "").trim(),
        country: normalizePartnerCountry(data.country || data.registrationForm?.country),
        gstNo: String(data.gstNo || "").trim(),
        currency: String(data.currency || "MVR").toUpperCase() === "USD" ? "USD" : "MVR",
        creditLimitDays: Number(data.creditLimitDays) || 0,
        creditLimitAmount: Number(data.creditLimitAmount) || 0,
        ...(String(data.whatsappNumber || "").trim() ? { whatsappNumber: String(data.whatsappNumber).trim() } : {}),
        ...(String(data.viberNumber || "").trim() ? { viberNumber: String(data.viberNumber).trim() } : {}),
        ...(data.registrationForm ? { registrationForm: data.registrationForm } : {}),
      });
      return Boolean(ok);
    }

    // Employee / User creation (persisted to PostgreSQL via /api/users)
    const empName = String(data.employeeName || data.name || "").trim();
    if (!empName) {
      toast.error("Employee Name is required.");
      return false;
    }
    const autoEmpId =
      String(data.employeeId || "").trim() || `EMP-${String(users.length + 1).padStart(3, "0")}`;
    const autoUsername =
      String(data.username || "").trim().toLowerCase() || empName.toLowerCase().replace(/\s+/g, "");
    const autoPassword = String(data.password || "").trim() || "123";
    const basicSalary = Number(data.basicSalary) || 0;
    const allowances = Number(data.allowances) || 0;
    const overtime = Number(data.overtime) || 0;

    const newUser: any = {
      id: "usr_" + Date.now(),
      employeeId: autoEmpId,
      employeeName: empName,
      username: autoUsername,
      password: autoPassword,
      role: String(data.role || "Staff").trim() || "Staff",
      responsibility: String(data.responsibility || "").trim(),
      dateOfBirth: String(data.dateOfBirth || "").trim(),
      dateOfJoin: String(data.dateOfJoin || "").trim(),
      dateOfRejoin: String(data.dateOfRejoin || "").trim(),
      passportNumber: String(data.passportNumber || "").trim(),
      passportIssue: String(data.passportIssue || "").trim(),
      passportExpiry: String(data.passportExpiry || "").trim(),
      workPermitNumber: String(data.workPermitNumber || "").trim(),
      workPermitIssue: String(data.workPermitIssue || "").trim(),
      workPermitExpiry: String(data.workPermitExpiry || "").trim(),
      visaNumber: String(data.visaNumber || "").trim(),
      visaIssue: String(data.visaIssue || "").trim(),
      visaExpiry: String(data.visaExpiry || "").trim(),
      insuranceNumber: String(data.insuranceNumber || "").trim(),
      insuranceIssue: String(data.insuranceIssue || "").trim(),
      insuranceExpiry: String(data.insuranceExpiry || "").trim(),
      healthMedicalNumber: String(data.healthMedicalNumber || "").trim(),
      healthMedicalIssue: String(data.healthMedicalIssue || "").trim(),
      healthMedicalExpiry: String(data.healthMedicalExpiry || "").trim(),
      // Extra details from the Staff Registration Form (kept on the user record).
      ...Object.fromEntries(
        ["nationality", "contactNumber", "email", "homeCountryContact", "homeCountryAddress", "localAddress", "referredBy", "verifiedBy", "approvedBy"]
          .map((k) => [k, String(data[k] || "").trim()])
          .filter(([, v]) => v)
      ),
      basicSalary,
      allowances,
      overtime,
      totalSalary: basicSalary + allowances + overtime,
      allowedFeatures: [],
    };

    if (onAddUser) {
      const saved = await onAddUser(newUser);
      if (!saved) return false;
      setUsers((prev) => {
        const nextList = [...prev.filter((u) => u.id !== saved.id), saved];
        localStorage.setItem("master_users", JSON.stringify(nextList));
        return nextList;
      });
      return true;
    }

    setUsers((prev) => {
      const nextList = [...prev, newUser];
      localStorage.setItem("master_users", JSON.stringify(nextList));
      return nextList;
    });
    toast.success(
      `Employee "${empName}" created from digital form! User ID: "${autoUsername}" | Password: "${autoPassword}"`
    );
    return true;
  };

  return (
    <div className="space-y-4 px-2">
      {activeCompanyId === "all" && (
        <div className="bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 p-3 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs tabular-nums shadow-sm">
          <div className="flex items-center gap-2 font-bold">
            <Lock size={16} /> READ-ONLY DISPLAY MODE (ALL COMPANIES COMBINED)
          </div>
          <div className="text-[11px] opacity-90">
            Master records cannot be created, edited, or deleted in combined view. Switch to a specific company branch to make modifications.
          </div>
        </div>
      )}

      {/* Internal Tabs Nav Bar */}
      {page.startsWith("master-accounts") && (
        <div className="flex gap-2 bg-card border border-border rounded-lg p-2 shadow-sm overflow-x-auto">
          {[
            { id: "groups", label: "Groups" },
            { id: "ledger", label: "Ledger" },
            { id: "customer", label: "Customer" },
            { id: "supplier", label: "Supplier" }
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs tabular-nums font-semibold transition-all ${
                activeSubTab === tab.id
                  ? "bg-primary text-primary-foreground shadow"
                  : "text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {(page.startsWith("master-inventory") || page.startsWith("master-godowns")) && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-card border border-border rounded-lg p-2 shadow-sm">
          <div className="flex gap-2 overflow-x-auto">
            {[
              { id: "items", label: "Items Catalog" },
              { id: "categories", label: "Categories" },
              { id: "unit", label: "Unit" },
              { id: "packing", label: "Packing Type" },
              { id: "godowns", label: "Godown / Warehouse Creation Master" }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs tabular-nums font-semibold transition-all ${
                  activeSubTab === tab.id
                    ? "bg-primary text-primary-foreground shadow"
                    : "text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* PERMANENTLY FIXED 5-BUTTON UI MODE SWITCHER */}
          {false && (
            <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border shadow-inner">
              <button
                type="button"
                onClick={() => {
                  setItemsUiMode("ui_5");
                  localStorage.setItem("master_items_ui_mode", "ui_5");
                  toast.success("Switched to UI 5: AI Smart Dispatch & Profit Intelligence!");
                }}
                className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all flex items-center gap-1 ${
                  itemsUiMode === "ui_5"
                    ? "bg-primary text-white shadow-md font-black ring-2 ring-primary/30"
                    : "text-muted-foreground hover:bg-secondary/70"
                }`}
              >
                UI 5 (AI SMART)
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemsUiMode("ui_4");
                  localStorage.setItem("master_items_ui_mode", "ui_4");
                  toast.info("Switched to UI 4: 4-Quadrant Command Center");
                }}
                className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all flex items-center gap-1 ${
                  itemsUiMode === "ui_4"
                    ? "bg-primary text-white shadow-md font-black ring-2 ring-primary/30"
                    : "text-muted-foreground hover:bg-secondary/70"
                }`}
              >
                UI 4 (4-QUAD)
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemsUiMode("ui_3");
                  localStorage.setItem("master_items_ui_mode", "ui_3");
                  toast.info("Switched to UI 3: 3-Column Matrix");
                }}
                className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all flex items-center gap-1 ${
                  itemsUiMode === "ui_3"
                    ? "bg-primary text-white shadow-md font-black ring-2 ring-primary/30"
                    : "text-muted-foreground hover:bg-secondary/70"
                }`}
              >
                UI 3 (3-COL)
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemsUiMode("ui_2");
                  localStorage.setItem("master_items_ui_mode", "ui_2");
                  toast.info("Switched to UI 2: Compact Grid Layout");
                }}
                className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all flex items-center gap-1 ${
                  itemsUiMode === "ui_2"
                    ? "bg-primary text-white shadow-md font-black ring-2 ring-primary/30"
                    : "text-muted-foreground hover:bg-secondary/70"
                }`}
              >
                UI 2 (GRID)
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemsUiMode("standard");
                  localStorage.setItem("master_items_ui_mode", "standard");
                  toast.info("Switched to UI 1: Standard Full Page");
                }}
                className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all flex items-center gap-1 ${
                  itemsUiMode === "standard"
                    ? "bg-primary text-primary-foreground shadow-md font-black ring-2 ring-primary/40"
                    : "text-muted-foreground hover:bg-secondary/70"
                }`}
              >
                UI 1 (FULL)
              </button>
            </div>
          )}
        </div>
      )}

      {page.startsWith("master-users") && (
        <div className="flex gap-2 bg-card border border-border rounded-lg p-2 shadow-sm overflow-x-auto">
          {[
            { id: "status", label: "Employee Status" },
            { id: "creation", label: "Employee Creation" }
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveSubTab(tab.id);
                if (tab.id === "creation") {
                  setActiveAction("create");
                } else {
                  setActiveAction("display");
                }
              }}
              className={`px-3 py-1.5 rounded-lg text-xs tabular-nums font-semibold transition-all ${
                activeSubTab === tab.id
                  ? "bg-primary text-primary-foreground shadow"
                  : "text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Digital Blank Form (Google-Form Style) Download & Upload Toolbar for Customer, Supplier & User */}
      {(effectiveSubPage === "master-accounts-customer" ||
        effectiveSubPage === "master-accounts-supplier" ||
        effectiveSubPage.startsWith("master-users")) && (() => {
        const currentFormType: MasterFormType =
          effectiveSubPage === "master-accounts-customer"
            ? "customer"
            : effectiveSubPage === "master-accounts-supplier"
            ? "supplier"
            : "user";
        const entityLabel =
          currentFormType === "customer"
            ? "Customer"
            : currentFormType === "supplier"
            ? "Supplier"
            : "Employee / User";

        return (
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-card border border-border rounded-lg px-3.5 py-2.5 shadow-sm">
            <div className="flex items-center gap-2 text-xs tabular-nums">
              <FileText size={16} className="text-primary shrink-0" />
              <div>
                <span className="font-bold text-foreground">
                  Blank Forms
                </span>
                <span className="hidden sm:inline text-muted-foreground ml-2">
                  — download, fill in, then upload on the matching tab (this tab: {entityLabel})
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeCompanyId === "all" && (
                <Select
                  aria-label="Select company for blank form"
                  value={effectiveFormCompany.id}
                  onChange={(e) => setFormCompanyOverrideId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-semibold text-foreground"
                >
                  {PRECONFIGURED_COMPANIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              )}

              {([
                { key: "customer-cash", label: "New Customer", type: "customer", variant: "cash", tone: "bg-blue-500/15 text-blue-600 dark:text-blue-400 hover:bg-blue-500/25 border-blue-500/30" },
                { key: "customer-credit", label: "Credit Application", type: "customer", variant: "credit", tone: "bg-amber-500/15 text-amber-700 dark:text-amber-400 hover:bg-amber-500/25 border-amber-500/30" },
                { key: "supplier", label: "New Supplier", type: "supplier", variant: undefined, tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/25 border-emerald-500/30" },
                { key: "user", label: "New User", type: "user", variant: undefined, tone: "bg-violet-500/15 text-violet-700 dark:text-violet-400 hover:bg-violet-500/25 border-violet-500/30" },
              ] as { key: string; label: string; type: MasterFormType; variant?: "cash" | "credit"; tone: string }[]).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  title={`Download a blank ${f.label} form (.html) for ${effectiveFormCompany.name}`}
                  onClick={() => {
                    downloadBlankDigitalFormHtml(f.type, effectiveFormCompany, f.variant).catch((err: any) =>
                      toast.error(`Could not create the ${f.label} form: ${err?.message || "Unknown error"}`)
                    );
                    toast.success(`Downloaded ${effectiveFormCompany.name} — ${f.label} form (.html)`);
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs tabular-nums font-bold transition-colors cursor-pointer ${f.tone}`}
                >
                  <Download size={14} /> {f.label}
                </button>
              ))}

              <button
                type="button"
                title={`Download official 3-page printable Credit Application Form PDF for ${effectiveFormCompany.name}`}
                onClick={async () => {
                  try {
                    await downloadBlankMasterFormPdf("customer", effectiveFormCompany, "credit");
                    toast.success(`Downloaded ${effectiveFormCompany.name} — Credit Application Form (PDF)`);
                  } catch (err: any) {
                    toast.error(`Failed to generate Credit Application PDF: ${err?.message || "Unknown error"}`);
                  }
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-600/35 bg-amber-600/10 text-amber-800 dark:text-amber-300 hover:bg-amber-600/20 text-xs tabular-nums font-bold transition-colors cursor-pointer"
              >
                <FileText size={14} /> Credit PDF
              </button>

              {activeCompanyId !== "all" && (
                <button
                  type="button"
                  onClick={() => setFormUploadModalType(currentFormType)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-white text-xs tabular-nums font-bold shadow-sm transition-colors cursor-pointer"
                >
                  <Upload size={14} /> Upload Filled Form
                </button>
              )}
            </div>
          </div>
        );
      })()}

      
      {/* ───────────────────────────────────────────────────────────────────────────
          100% MASTER CONSOLE MULTI-MODE WORKSTATION SUITE (UI 5, UI 4, UI 3, UI 2)
         ─────────────────────────────────────────────────────────────────────────── */}

      {/* ── 1. CATEGORIES WORKSTATION SUITE (UI 5, UI 4, UI 3, UI 2) ── */}
      {effectiveSubPage === "master-inventory-categories" && masterUiMode !== "standard" && (
        <div className="min-h-0 lg:h-[calc(100dvh-6.5rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-md p-2.5 gap-2 font-sans text-foreground relative">
          <div className="bg-secondary/50 border border-primary/25 p-2 rounded-lg flex flex-wrap items-center justify-between gap-2 flex-shrink-0 shadow-sm">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={16} className="text-primary animate-pulse" />
              <span className="text-xs tabular-nums font-black text-foreground flex items-center gap-1.5">
                <span>CATEGORIES & HSN MASTER WORKSTATION ({masterUiMode.toUpperCase()})</span>
                <span className="text-[9px] tabular-nums px-1.5 py-0.2 bg-primary/20 text-primary rounded font-bold">SINGLE FRAME</span>
              </span>
            </div>
            <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border">
              {[
                { id: "create", label: "CREATE", color: "text-blue-500 bg-blue-500/10 hover:bg-blue-500/20" },
                { id: "edit", label: "EDIT", color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20" },
                { id: "delete", label: "DELETE", color: "text-red-500 bg-red-500/10 hover:bg-red-500/20" },
                { id: "display", label: "DISPLAY", color: "text-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/20" }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActiveAction(opt.id as any);
                    if (opt.id === "create") {
                      setSelectedId("");
                      setCategoryForm({ name: "", hsnCode: "", gstRate: 12, description: "" });
                    }
                  }}
                  className={`py-0.5 px-2 rounded text-xs tabular-nums font-bold border ${opt.color} ${activeAction === opt.id ? "ring-2 ring-primary/30 border-primary/25 shadow font-black" : "border-border/60"}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 flex-1 min-h-0 lg:overflow-hidden">
            <form onSubmit={handleActionSubmit} className="lg:col-span-5 bg-secondary/15 border border-border p-3 rounded-lg flex flex-col justify-between overflow-y-auto space-y-2.5 shadow-sm">
              <div className="space-y-2.5">
                <span className="text-[11px] tabular-nums font-extrabold text-foreground uppercase block border-b border-border pb-1">CATEGORY SPECIFICATIONS</span>

                {activeAction !== "create" && (
                  <div className="bg-card border border-border p-2 rounded-lg space-y-1">
                    <label className="block text-[9px] tabular-nums text-primary uppercase font-black">
                      SELECT CATEGORY TO {activeAction.toUpperCase()}
                    </label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-bold"
                    >
                      <option value="">-- Select Category --</option>
                      {categories.map(c => (
                        <option key={c.id} value={c.id}>{c.name} ({c.gstRate}% GST)</option>
                      ))}
                    </Select>
                  </div>
                )}

                {activeAction === "display" ? (
                  (() => {
                    const cat = categories.find(x => x.id === selectedId);
                    return cat ? (
                      <div className="p-3 bg-card border border-border rounded-lg space-y-2 text-xs tabular-nums">
                        <div className="font-bold text-foreground border-b border-border pb-1 text-sm flex items-center justify-between">
                          <span>{cat.name}</span>
                          <span className="text-[10px] text-primary font-bold">{cat.gstRate}% GST</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div><span className="text-muted-foreground">HSN CODE:</span> <span className="font-bold">{cat.hsnCode || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">GST RATE:</span> <span className="font-bold text-primary">{cat.gstRate}%</span></div>
                          <div className="col-span-2"><span className="text-muted-foreground">DESCRIPTION:</span> <span className="font-semibold">{cat.description || "No notes"}</span></div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 text-center text-muted-foreground text-xs tabular-nums">Select a category to view specifications.</div>
                    );
                  })()
                ) : activeAction === "delete" ? (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg space-y-2 text-xs tabular-nums text-center">
                    <span className="font-bold text-red-600 block">Delete Category Confirmation</span>
                    <span className="text-[11px] text-muted-foreground block">Removing category "{categories.find(x => x.id === selectedId)?.name || 'selected'}" from registry.</span>
                  </div>
                ) : (
                  <>
                    {masterUiMode === "ui_5" && activeAction === "create" && (
                      <div className="bg-primary/10 border border-primary/25 p-2 rounded-lg space-y-1">
                        <span className="text-[9px] tabular-nums text-primary font-black block">AI 1-CLICK CATEGORY PRESETS:</span>
                        <div className="flex items-center gap-1 flex-wrap">
                          {[
                            { name: "Spices & Whole Herbs", hsn: "0910", gst: 5, desc: "Cardamom, Cloves, Pepper" },
                            { name: "Dry Fruits & Nuts", hsn: "0801", gst: 12, desc: "Cashew, Almonds, Pista" },
                            { name: "Grains & Pulses", hsn: "1001", gst: 0, desc: "Rice, Wheat, Dal" }
                          ].map((preset, idx) => (
                            <button key={idx} type="button" onClick={() => setCategoryForm({ name: preset.name, hsnCode: preset.hsn, gstRate: preset.gst, description: preset.desc })} className="text-[9px] tabular-nums font-bold px-2 py-0.5 bg-primary text-white rounded border border-primary/25 shadow-sm">+ {preset.name.split(" ")[0]}</button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Category Name *</label><input type="text" required value={categoryForm.name} onChange={e => setCategoryForm(prev => ({ ...prev, name: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs font-bold" /></div>
                    <div className="grid grid-cols-2 gap-2">
                      <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">HSN Code</label><input type="text" value={categoryForm.hsnCode} onChange={e => setCategoryForm(prev => ({ ...prev, hsnCode: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs tabular-nums font-bold" /></div>
                      <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">GST Rate (%)</label><Select value={categoryForm.gstRate} onChange={e => setCategoryForm(prev => ({ ...prev, gstRate: parseFloat(e.target.value) || 0 }))} className="w-full px-2 py-1 border border-border rounded bg-input-background text-xs font-bold text-primary"><option value={0}>0% GST</option><option value={5}>5% GST</option><option value={12}>12% GST</option><option value={18}>18% GST</option></Select></div>
                    </div>
                  </>
                )}
              </div>

              {activeAction === "delete" ? (
                <button type="button" onClick={handleDeleteRecord} disabled={!selectedId} className="w-full py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white tabular-nums text-xs font-bold rounded-lg transition-all cursor-pointer">
                  CONFIRM DELETE CATEGORY
                </button>
              ) : activeAction !== "display" && (
                <button type="submit" className="w-full py-2 bg-primary text-white tabular-nums text-xs font-black rounded-lg shadow">
                  {activeAction === "edit" ? "SAVE CATEGORY EDITS" : `SAVE CATEGORY (${masterUiMode.toUpperCase()})`} [ENTER]
                </button>
              )}
            </form>

            <div className="lg:col-span-7 border border-border rounded-lg bg-card overflow-hidden flex flex-col min-h-0 shadow-sm">
              <div className="px-3 py-2 bg-secondary/40 border-b border-border flex items-center justify-between"><span className="text-[11px] tabular-nums font-black text-foreground uppercase">REGISTERED CATEGORIES ({categories.length})</span><span className="text-[9px] tabular-nums text-primary font-bold bg-primary/10 px-2 py-0.5 rounded">MODE: {masterUiMode.toUpperCase()}</span></div>
              <div className="flex-1 overflow-auto p-1">
                <table className="w-full text-left tabular-nums text-xs">
                  <thead className="bg-secondary/50 text-[9px] uppercase border-b border-border">
                    <tr>
                      <th className="py-1.5 px-2">CATEGORY</th>
                      <th className="py-1.5 px-2">HSN</th>
                      <th className="py-1.5 px-2 text-right">GST</th>
                      <th className="py-1.5 px-2 text-center">ACT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {categories.map(c => (
                      <tr key={c.id} className={`hover:bg-secondary/20 ${selectedId === c.id ? "bg-primary/10" : ""}`}>
                        <td className="py-1.5 px-2 font-bold">{c.name}</td>
                        <td className="py-1.5 px-2">{c.hsnCode}</td>
                        <td className="py-1.5 px-2 text-right font-bold text-primary">{c.gstRate}%</td>
                        <td className="py-1.5 px-2 text-center flex items-center justify-center gap-1">
                          <button type="button" onClick={() => { setSelectedId(c.id); setActiveAction("edit"); }} className="text-amber-500 hover:text-amber-600 p-0.5 hover:bg-amber-500/10 rounded" title="Edit Category"><Edit size={12} /></button>
                          <button type="button" onClick={() => { setSelectedId(c.id); setActiveAction("display"); }} className="text-primary hover:text-primary p-0.5 hover:bg-primary/10 rounded" title="Display Specs"><Eye size={12} /></button>
                          <button type="button" onClick={() => { setSelectedId(c.id); setActiveAction("delete"); }} className="text-red-500 hover:text-red-700 p-0.5 hover:bg-red-500/10 rounded" title="Delete Category"><Trash2 size={12} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 2. UNIT MASTER WORKSTATION SUITE (UI 5, UI 4, UI 3, UI 2) ── */}
      {effectiveSubPage === "master-inventory-unit" && masterUiMode !== "standard" && (
        <div className="min-h-0 lg:h-[calc(100dvh-6.5rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-md p-2.5 gap-2 font-sans text-foreground relative">
          <div className="bg-secondary/50 border border-primary/25 p-2 rounded-lg flex flex-wrap items-center justify-between gap-2 flex-shrink-0 shadow-sm">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={16} className="text-primary animate-pulse" />
              <span className="text-xs tabular-nums font-black text-foreground flex items-center gap-1.5">
                <span>UNIT MASTER WORKSTATION ({masterUiMode.toUpperCase()})</span>
                <span className="text-[9px] tabular-nums px-1.5 py-0.2 bg-primary/20 text-primary rounded font-bold">SINGLE FRAME</span>
              </span>
            </div>
            <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border">
              {[
                { id: "create", label: "CREATE", color: "text-blue-500 bg-blue-500/10 hover:bg-blue-500/20" },
                { id: "edit", label: "EDIT", color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20" },
                { id: "delete", label: "DELETE", color: "text-red-500 bg-red-500/10 hover:bg-red-500/20" },
                { id: "display", label: "DISPLAY", color: "text-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/20" }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActiveAction(opt.id as any);
                    if (opt.id === "create") {
                      setSelectedId("");
                      setUnitForm({ shortName: "", fullName: "", decimalPlaces: 2 });
                    }
                  }}
                  className={`py-0.5 px-2 rounded text-xs tabular-nums font-bold border ${opt.color} ${activeAction === opt.id ? "ring-2 ring-primary/30 border-primary/25 shadow font-black" : "border-border/60"}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 flex-1 min-h-0 lg:overflow-hidden">
            <form onSubmit={handleActionSubmit} className="lg:col-span-5 bg-secondary/15 border border-border p-3 rounded-lg flex flex-col justify-between overflow-y-auto space-y-2.5 shadow-sm">
              <div className="space-y-2.5">
                <span className="text-[11px] tabular-nums font-extrabold text-foreground uppercase block border-b border-border pb-1">UNIT SPECIFICATIONS & PRECISION</span>
                
                {activeAction !== "create" && (
                  <div className="bg-card border border-border p-2 rounded-lg space-y-1">
                    <label className="block text-[9px] tabular-nums text-primary uppercase font-black">
                      SELECT UNIT TO {activeAction.toUpperCase()}
                    </label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-bold"
                    >
                      <option value="">-- Select Unit --</option>
                      {units.map(u => (
                        <option key={u.id} value={u.id}>{u.fullName} ({u.shortName})</option>
                      ))}
                    </Select>
                  </div>
                )}

                {activeAction === "display" ? (
                  (() => {
                    const u = units.find(x => x.id === selectedId);
                    return u ? (
                      <div className="p-3 bg-card border border-border rounded-lg space-y-2 text-xs tabular-nums">
                        <div className="font-bold text-foreground border-b border-border pb-1 text-sm flex items-center justify-between">
                          <span>{u.fullName}</span>
                          <span className="text-[10px] text-primary font-bold">{u.shortName}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div><span className="text-muted-foreground">SHORT CODE:</span> <span className="font-bold text-primary">{u.shortName}</span></div>
                          <div><span className="text-muted-foreground">DECIMALS:</span> <span className="font-bold">{u.decimalPlaces} Places</span></div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 text-center text-muted-foreground text-xs tabular-nums">Select a unit to view details.</div>
                    );
                  })()
                ) : activeAction === "delete" ? (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg space-y-2 text-xs tabular-nums text-center">
                    <span className="font-bold text-red-600 block">Delete Unit Confirmation</span>
                    <span className="text-[11px] text-muted-foreground block">Removing unit "{units.find(x => x.id === selectedId)?.fullName || 'selected'}" from registry.</span>
                  </div>
                ) : (
                  <>
                    {masterUiMode === "ui_5" && activeAction === "create" && (
                      <div className="bg-primary/10 border border-primary/25 p-2 rounded-lg space-y-1">
                        <span className="text-[9px] tabular-nums text-primary font-black block">1-CLICK UNIT AI PRESETS:</span>
                        <div className="flex items-center gap-1 flex-wrap">
                          {[
                            { short: "kg", full: "Kilogram", decimals: 3 },
                            { short: "g", full: "Gram", decimals: 2 },
                            { short: "MT", full: "Metric Ton", decimals: 3 },
                            { short: "pcs", full: "Pieces", decimals: 0 }
                          ].map((preset, idx) => (
                            <button key={idx} type="button" onClick={() => setUnitForm({ shortName: preset.short, fullName: preset.full, decimalPlaces: preset.decimals })} className="text-[9px] tabular-nums font-bold px-2 py-0.5 bg-primary text-white rounded border border-primary/25 shadow-sm">+ {preset.short}</button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Short Symbol *</label><input type="text" required value={unitForm.shortName} onChange={e => setUnitForm(prev => ({ ...prev, shortName: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs tabular-nums font-bold" /></div>
                      <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Full Name *</label><input type="text" required value={unitForm.fullName} onChange={e => setUnitForm(prev => ({ ...prev, fullName: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs font-bold" /></div>
                    </div>
                    <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Decimal Precision</label><Select value={unitForm.decimalPlaces} onChange={e => setUnitForm(prev => ({ ...prev, decimalPlaces: parseInt(e.target.value) || 0 }))} className="w-full px-2 py-1 border border-border rounded bg-input-background text-xs font-bold text-primary"><option value={0}>0 Decimals (10 pcs)</option><option value={2}>2 Decimals (10.50 kg)</option><option value={3}>3 Decimals (1.250 MT)</option></Select></div>
                  </>
                )}
              </div>

              {activeAction === "delete" ? (
                <button type="button" onClick={handleDeleteRecord} disabled={!selectedId} className="w-full py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white tabular-nums text-xs font-bold rounded-lg transition-all cursor-pointer">
                  CONFIRM DELETE UNIT
                </button>
              ) : activeAction !== "display" && (
                <button type="submit" className="w-full py-2 bg-primary text-white tabular-nums text-xs font-black rounded-lg shadow">
                  {activeAction === "edit" ? "SAVE UNIT EDITS" : `SAVE UNIT (${masterUiMode.toUpperCase()})`} [ENTER]
                </button>
              )}
            </form>

            <div className="lg:col-span-7 border border-border rounded-lg bg-card overflow-hidden flex flex-col min-h-0 shadow-sm">
              <div className="px-3 py-2 bg-secondary/40 border-b border-border flex items-center justify-between"><span className="text-[11px] tabular-nums font-black text-foreground uppercase">REGISTERED UNITS ({units.length})</span><span className="text-[9px] tabular-nums text-primary font-bold bg-primary/10 px-2 py-0.5 rounded">MODE: {masterUiMode.toUpperCase()}</span></div>
              <div className="flex-1 overflow-auto p-1">
                <table className="w-full text-left tabular-nums text-xs">
                  <thead className="bg-secondary/50 text-[9px] uppercase border-b border-border">
                    <tr>
                      <th className="py-1.5 px-3">SYMBOL</th>
                      <th className="py-1.5 px-3">FULL NAME</th>
                      <th className="py-1.5 px-2 text-right">DECIMALS</th>
                      <th className="py-1.5 px-2 text-center">ACT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {units.map(u => (
                      <tr key={u.id} className={`hover:bg-secondary/20 ${selectedId === u.id ? "bg-primary/10" : ""}`}>
                        <td className="py-1.5 px-3 font-bold text-primary">{u.shortName}</td>
                        <td className="py-1.5 px-3 font-bold">{u.fullName}</td>
                        <td className="py-1.5 px-2 text-right">{u.decimalPlaces} Places</td>
                        <td className="py-1.5 px-2 text-center flex items-center justify-center gap-1">
                          <button type="button" onClick={() => { setSelectedId(u.id); setActiveAction("edit"); }} className="text-amber-500 hover:text-amber-600 p-0.5 hover:bg-amber-500/10 rounded" title="Edit Unit"><Edit size={12} /></button>
                          <button type="button" onClick={() => { setSelectedId(u.id); setActiveAction("display"); }} className="text-primary hover:text-primary p-0.5 hover:bg-primary/10 rounded" title="Display Specs"><Eye size={12} /></button>
                          <button type="button" onClick={() => { setSelectedId(u.id); setActiveAction("delete"); }} className="text-red-500 hover:text-red-700 p-0.5 hover:bg-red-500/10 rounded" title="Delete Unit"><Trash2 size={12} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 3. PACKING TYPE WORKSTATION SUITE (UI 5, UI 4, UI 3, UI 2) ── */}
      {effectiveSubPage === "master-inventory-packing" && masterUiMode !== "standard" && (
        <div className="min-h-0 lg:h-[calc(100dvh-6.5rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-md p-2.5 gap-2 font-sans text-foreground relative">
          <div className="bg-secondary/50 border border-primary/25 p-2 rounded-lg flex flex-wrap items-center justify-between gap-2 flex-shrink-0 shadow-sm">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={16} className="text-primary animate-pulse" />
              <span className="text-xs tabular-nums font-black text-foreground flex items-center gap-1.5">
                <span>PACKING TYPE WORKSTATION ({masterUiMode.toUpperCase()})</span>
                <span className="text-[9px] tabular-nums px-1.5 py-0.2 bg-primary/20 text-primary rounded font-bold">SINGLE FRAME</span>
              </span>
            </div>
            <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border">
              {[
                { id: "create", label: "CREATE", color: "text-blue-500 bg-blue-500/10 hover:bg-blue-500/20" },
                { id: "edit", label: "EDIT", color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20" },
                { id: "delete", label: "DELETE", color: "text-red-500 bg-red-500/10 hover:bg-red-500/20" },
                { id: "display", label: "DISPLAY", color: "text-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/20" }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActiveAction(opt.id as any);
                    if (opt.id === "create") {
                      setSelectedId("");
                      setPackingForm({ name: "", capacityKg: 50, capacityUnit: "kg", material: "", notes: "" });
                    }
                  }}
                  className={`py-0.5 px-2 rounded text-xs tabular-nums font-bold border ${opt.color} ${activeAction === opt.id ? "ring-2 ring-primary/30 border-primary/25 shadow font-black" : "border-border/60"}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 flex-1 min-h-0 lg:overflow-hidden">
            <form onSubmit={handleActionSubmit} className="lg:col-span-5 bg-secondary/15 border border-border p-3 rounded-lg flex flex-col justify-between overflow-y-auto space-y-2.5 shadow-sm">
              <div className="space-y-2.5">
                <span className="text-[11px] tabular-nums font-extrabold text-foreground uppercase block border-b border-border pb-1">PACKING PROFILE SPECIFICATIONS</span>

                {activeAction !== "create" && (
                  <div className="bg-card border border-border p-2 rounded-lg space-y-1">
                    <label className="block text-[9px] tabular-nums text-primary uppercase font-black">
                      SELECT PACKING TO {activeAction.toUpperCase()}
                    </label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-bold"
                    >
                      <option value="">-- Select Packing Profile --</option>
                      {packings.map(p => (
                        <option key={p.id} value={p.id}>{p.name} ({p.capacityKg} kg)</option>
                      ))}
                    </Select>
                  </div>
                )}

                {activeAction === "display" ? (
                  (() => {
                    const p = packings.find(x => x.id === selectedId);
                    return p ? (
                      <div className="p-3 bg-card border border-border rounded-lg space-y-2 text-xs tabular-nums">
                        <div className="font-bold text-foreground border-b border-border pb-1 text-sm flex items-center justify-between">
                          <span>{p.name}</span>
                          <span className="text-[10px] text-primary font-bold">{p.capacityKg} kg</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div><span className="text-muted-foreground">CAPACITY:</span> <span className="font-bold text-primary">{p.capacityKg} {p.capacityUnit || "kg"}</span></div>
                          <div><span className="text-muted-foreground">MATERIAL:</span> <span className="font-bold">{p.material || "N/A"}</span></div>
                          <div className="col-span-2"><span className="text-muted-foreground">NOTES:</span> <span className="font-semibold">{p.notes || "Standard packing profile"}</span></div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 text-center text-muted-foreground text-xs tabular-nums">Select a packing profile to view details.</div>
                    );
                  })()
                ) : activeAction === "delete" ? (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg space-y-2 text-xs tabular-nums text-center">
                    <span className="font-bold text-red-600 block">Delete Packing Confirmation</span>
                    <span className="text-[11px] text-muted-foreground block">Removing packing profile "{packings.find(x => x.id === selectedId)?.name || 'selected'}" from registry.</span>
                  </div>
                ) : (
                  <>
                    {masterUiMode === "ui_5" && activeAction === "create" && (
                      <div className="bg-primary/10 border border-primary/25 p-2 rounded-lg space-y-1">
                        <span className="text-[9px] tabular-nums text-primary font-black block">1-CLICK PACKING AI PRESETS:</span>
                        <div className="flex items-center gap-1 flex-wrap">
                          {[
                            { name: "50kg Jute Sack", cap: 50, mat: "Jute" },
                            { name: "25kg HDPE Bag", cap: 25, mat: "HDPE Plastic" },
                            { name: "10kg Carton Box", cap: 10, mat: "Corrugated" }
                          ].map((preset, idx) => (
                            <button key={idx} type="button" onClick={() => setPackingForm({ name: preset.name, capacityKg: preset.cap, capacityUnit: "kg", material: preset.mat, notes: "" })} className="text-[9px] tabular-nums font-bold px-2 py-0.5 bg-primary text-white rounded border border-primary/25 shadow-sm">+ {preset.name}</button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Profile Name *</label><input type="text" required value={packingForm.name} onChange={e => setPackingForm(prev => ({ ...prev, name: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs font-bold" /></div>
                    <div className="grid grid-cols-2 gap-2">
                      <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Capacity (kg)</label><input type="number" value={packingForm.capacityKg} onChange={e => setPackingForm(prev => ({ ...prev, capacityKg: parseFloat(e.target.value) || 0 }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs tabular-nums font-bold" /></div>
                      <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Material</label><input type="text" value={packingForm.material} onChange={e => setPackingForm(prev => ({ ...prev, material: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs font-bold" /></div>
                    </div>
                  </>
                )}
              </div>

              {activeAction === "delete" ? (
                <button type="button" onClick={handleDeleteRecord} disabled={!selectedId} className="w-full py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white tabular-nums text-xs font-bold rounded-lg transition-all cursor-pointer">
                  CONFIRM DELETE PACKING
                </button>
              ) : activeAction !== "display" && (
                <button type="submit" className="w-full py-2 bg-primary text-white tabular-nums text-xs font-black rounded-lg shadow">
                  {activeAction === "edit" ? "SAVE PACKING EDITS" : `SAVE PACKING PROFILE (${masterUiMode.toUpperCase()})`} [ENTER]
                </button>
              )}
            </form>

            <div className="lg:col-span-7 border border-border rounded-lg bg-card overflow-hidden flex flex-col min-h-0 shadow-sm">
              <div className="px-3 py-2 bg-secondary/40 border-b border-border flex items-center justify-between"><span className="text-[11px] tabular-nums font-black text-foreground uppercase">REGISTERED PACKINGS ({packings.length})</span><span className="text-[9px] tabular-nums text-primary font-bold bg-primary/10 px-2 py-0.5 rounded">MODE: {masterUiMode.toUpperCase()}</span></div>
              <div className="flex-1 overflow-auto p-1">
                <table className="w-full text-left tabular-nums text-xs">
                  <thead className="bg-secondary/50 text-[9px] uppercase border-b border-border">
                    <tr>
                      <th className="py-1.5 px-3">NAME</th>
                      <th className="py-1.5 px-2 text-right">CAPACITY</th>
                      <th className="py-1.5 px-3">MATERIAL</th>
                      <th className="py-1.5 px-2 text-center">ACT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {packings.map(p => (
                      <tr key={p.id} className={`hover:bg-secondary/20 ${selectedId === p.id ? "bg-primary/10" : ""}`}>
                        <td className="py-1.5 px-3 font-bold">{p.name}</td>
                        <td className="py-1.5 px-2 text-right font-bold text-primary">{p.capacityKg} kg</td>
                        <td className="py-1.5 px-3 text-muted-foreground">{p.material}</td>
                        <td className="py-1.5 px-2 text-center flex items-center justify-center gap-1">
                          <button type="button" onClick={() => { setSelectedId(p.id); setActiveAction("edit"); }} className="text-amber-500 hover:text-amber-600 p-0.5 hover:bg-amber-500/10 rounded" title="Edit Packing"><Edit size={12} /></button>
                          <button type="button" onClick={() => { setSelectedId(p.id); setActiveAction("display"); }} className="text-primary hover:text-primary p-0.5 hover:bg-primary/10 rounded" title="Display Specs"><Eye size={12} /></button>
                          <button type="button" onClick={() => { setSelectedId(p.id); setActiveAction("delete"); }} className="text-red-500 hover:text-red-700 p-0.5 hover:bg-red-500/10 rounded" title="Delete Packing"><Trash2 size={12} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 4. GODOWN / WAREHOUSE MASTER WORKSTATION SUITE (UI 5, UI 4, UI 3, UI 2) ── */}
      {(effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") && masterUiMode !== "standard" && (
        <div className="min-h-0 lg:h-[calc(100dvh-6.5rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-md p-2.5 gap-2 font-sans text-foreground relative">
          <div className="bg-secondary/50 border border-primary/25 p-2 rounded-lg flex flex-wrap items-center justify-between gap-2 flex-shrink-0 shadow-sm">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={16} className="text-primary animate-pulse" />
              <span className="text-xs tabular-nums font-black text-foreground flex items-center gap-1.5">
                <span>WAREHOUSE MASTER WORKSTATION ({masterUiMode.toUpperCase()})</span>
                <span className="text-[9px] tabular-nums px-1.5 py-0.2 bg-primary/20 text-primary rounded font-bold">SINGLE FRAME</span>
              </span>
            </div>
            <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border">
              {[
                { id: "create", label: "CREATE", color: "text-blue-500 bg-blue-500/10 hover:bg-blue-500/20" },
                { id: "edit", label: "EDIT", color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20" },
                { id: "delete", label: "DELETE", color: "text-red-500 bg-red-500/10 hover:bg-red-500/20" },
                { id: "display", label: "DISPLAY", color: "text-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/20" }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActiveAction(opt.id as any);
                    if (opt.id === "create") {
                      setSelectedId("");
                      setGodownForm({ code: "", name: "", location: "", temperature: "Ambient", capacityKg: 50000, managerName: "", status: "Active", notes: "" });
                    }
                  }}
                  className={`py-0.5 px-2 rounded text-xs tabular-nums font-bold border ${opt.color} ${activeAction === opt.id ? "ring-2 ring-primary/30 border-primary/25 shadow font-black" : "border-border/60"}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 flex-1 min-h-0 lg:overflow-hidden">
            <form onSubmit={handleActionSubmit} className="lg:col-span-5 bg-secondary/15 border border-border p-3 rounded-lg flex flex-col justify-between overflow-y-auto space-y-2.5 shadow-sm">
              <div className="space-y-2.5">
                <span className="text-[11px] tabular-nums font-extrabold text-foreground uppercase block border-b border-border pb-1">WAREHOUSE SPECIFICATIONS</span>
                
                {activeAction !== "create" && (
                  <div className="bg-card border border-border p-2 rounded-lg space-y-1">
                    <label className="block text-[9px] tabular-nums text-primary uppercase font-black">
                      SELECT GODOWN TO {activeAction.toUpperCase()}
                    </label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-bold"
                    >
                      <option value="">-- Select Godown --</option>
                      {godowns.map(g => (
                        <option key={g.id} value={g.id}>{g.name} ({g.code})</option>
                      ))}
                    </Select>
                  </div>
                )}

                {activeAction === "display" ? (
                  (() => {
                    const g = godowns.find(x => x.id === selectedId);
                    return g ? (
                      <div className="p-3 bg-card border border-border rounded-lg space-y-2 text-xs tabular-nums">
                        <div className="font-bold text-foreground border-b border-border pb-1 text-sm flex items-center justify-between">
                          <span>{g.name}</span>
                          <span className="text-[10px] text-primary font-bold">CODE: {g.code}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div><span className="text-muted-foreground">LOCATION:</span> <span className="font-bold">{g.location || "Default Yard"}</span></div>
                          <div><span className="text-muted-foreground">TEMP:</span> <span className="font-bold text-primary">{g.temperature || "Ambient"}</span></div>
                          <div><span className="text-muted-foreground">CAPACITY:</span> <span className="font-bold">{g.capacityKg ? `${g.capacityKg} kg` : "Standard"}</span></div>
                          <div><span className="text-muted-foreground">STATUS:</span> <span className="font-bold text-blue-500">{g.status}</span></div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 text-center text-muted-foreground text-xs tabular-nums">Select a warehouse to inspect details.</div>
                    );
                  })()
                ) : activeAction === "delete" ? (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg space-y-2 text-xs tabular-nums text-center">
                    <span className="font-bold text-red-600 block">Delete Warehouse Confirmation</span>
                    <span className="text-[11px] text-muted-foreground block">Removing godown "{godowns.find(x => x.id === selectedId)?.name || 'selected'}" from registry.</span>
                  </div>
                ) : (
                  <>
                    {masterUiMode === "ui_5" && activeAction === "create" && (
                      <div className="bg-primary/10 border border-primary/25 p-2 rounded-lg space-y-1">
                        <span className="text-[9px] tabular-nums text-primary font-black block">1-CLICK GODOWN AI PRESETS:</span>
                        <div className="flex items-center gap-1 flex-wrap">
                          {[
                            { code: "GW-MAIN", name: "Main Central Depot", loc: "Sector A Zone 1" },
                            { code: "GW-COLD", name: "Cold Storage Hub", loc: "Block C Zone 4" }
                          ].map((preset, idx) => (
                            <button key={idx} type="button" onClick={() => setGodownForm({ code: preset.code, name: preset.name, location: preset.loc, temperature: "Ambient", capacityKg: 50000, managerName: "", status: "Active", notes: "" })} className="text-[9px] tabular-nums font-bold px-2 py-0.5 bg-primary text-white rounded border border-primary/25 shadow-sm">+ {preset.name.split(" ")[0]}</button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Godown Code *</label><input type="text" required value={godownForm.code} onChange={e => setGodownForm(prev => ({ ...prev, code: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs tabular-nums font-bold" /></div>
                      <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Warehouse Name *</label><input type="text" required value={godownForm.name} onChange={e => setGodownForm(prev => ({ ...prev, name: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs font-bold" /></div>
                    </div>
                    <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Location Address</label><input type="text" value={godownForm.location} onChange={e => setGodownForm(prev => ({ ...prev, location: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs font-semibold" /></div>
                  </>
                )}
              </div>

              {activeAction === "delete" ? (
                <button type="button" onClick={handleDeleteRecord} disabled={!selectedId} className="w-full py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white tabular-nums text-xs font-bold rounded-lg transition-all cursor-pointer">
                  CONFIRM DELETE WAREHOUSE
                </button>
              ) : activeAction !== "display" && (
                <button type="submit" className="w-full py-2 bg-primary text-white tabular-nums text-xs font-black rounded-lg shadow">
                  {activeAction === "edit" ? "SAVE WAREHOUSE EDITS" : `SAVE WAREHOUSE HUB (${masterUiMode.toUpperCase()})`} [ENTER]
                </button>
              )}
            </form>

            <div className="lg:col-span-7 border border-border rounded-lg bg-card overflow-hidden flex flex-col min-h-0 shadow-sm">
              <div className="px-3 py-2 bg-secondary/40 border-b border-border flex items-center justify-between"><span className="text-[11px] tabular-nums font-black text-foreground uppercase">REGISTERED WAREHOUSES ({godowns.length})</span><span className="text-[9px] tabular-nums text-primary font-bold bg-primary/10 px-2 py-0.5 rounded">MODE: {masterUiMode.toUpperCase()}</span></div>
              <div className="flex-1 overflow-auto p-1">
                <table className="w-full text-left tabular-nums text-xs">
                  <thead className="bg-secondary/50 text-[9px] uppercase border-b border-border">
                    <tr>
                      <th className="py-1.5 px-3">CODE</th>
                      <th className="py-1.5 px-3">NAME</th>
                      <th className="py-1.5 px-3">LOCATION</th>
                      <th className="py-1.5 px-2 text-center">ACT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {godowns.map(g => (
                      <tr key={g.id} className={`hover:bg-secondary/20 ${selectedId === g.id ? "bg-primary/10" : ""}`}>
                        <td className="py-1.5 px-3 font-bold text-primary">{g.code}</td>
                        <td className="py-1.5 px-3 font-bold">{g.name}</td>
                        <td className="py-1.5 px-3 text-muted-foreground">{g.location}</td>
                        <td className="py-1.5 px-2 text-center flex items-center justify-center gap-1">
                          <button type="button" onClick={() => { setSelectedId(g.id); setActiveAction("edit"); }} className="text-amber-500 hover:text-amber-600 p-0.5 hover:bg-amber-500/10 rounded" title="Edit Warehouse"><Edit size={12} /></button>
                          <button type="button" onClick={() => { setSelectedId(g.id); setActiveAction("display"); }} className="text-primary hover:text-primary p-0.5 hover:bg-primary/10 rounded" title="Display Specs"><Eye size={12} /></button>
                          <button type="button" onClick={() => { setSelectedId(g.id); setActiveAction("delete"); }} className="text-red-500 hover:text-red-700 p-0.5 hover:bg-red-500/10 rounded" title="Delete Warehouse"><Trash2 size={12} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 5. ACCOUNTS MASTER WORKSTATION SUITE (UI 5, UI 4, UI 3, UI 2) ── */}
      {page.startsWith("master-accounts") && masterUiMode !== "standard" && (
        <div className="min-h-0 lg:h-[calc(100dvh-6.5rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-md p-2.5 gap-2 font-sans text-foreground relative">
          <div className="bg-secondary/50 border border-primary/25 p-2 rounded-lg flex flex-wrap items-center justify-between gap-2 flex-shrink-0 shadow-sm">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={16} className="text-primary animate-pulse" />
              <span className="text-xs tabular-nums font-black text-foreground flex items-center gap-1.5">
                <span>ACCOUNTS & LEDGER MASTER WORKSTATION ({masterUiMode.toUpperCase()} - {activeSubTab.toUpperCase()})</span>
                <span className="text-[9px] tabular-nums px-1.5 py-0.2 bg-primary/20 text-primary rounded font-bold">SINGLE FRAME</span>
              </span>
            </div>
            <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border">
              {[
                { id: "create", label: "CREATE", color: "text-blue-500 bg-blue-500/10 hover:bg-blue-500/20" },
                { id: "edit", label: "EDIT", color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20" },
                { id: "delete", label: "DELETE", color: "text-red-500 bg-red-500/10 hover:bg-red-500/20" },
                { id: "display", label: "DISPLAY", color: "text-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/20" }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActiveAction(opt.id as any);
                    if (opt.id === "create") {
                      setSelectedId("");
                      if (activeSubTab === "groups") setGroupForm({ code: "", name: "", type: "Asset", description: "" });
                      else setLedgerForm({ code: "", name: "", group: groups[0]?.name || "", openingBalance: 0, description: "" });
                    }
                  }}
                  className={`py-0.5 px-2 rounded text-xs tabular-nums font-bold border ${opt.color} ${activeAction === opt.id ? "ring-2 ring-primary/30 border-primary/25 shadow font-black" : "border-border/60"}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 flex-1 min-h-0 lg:overflow-hidden">
            <form onSubmit={handleActionSubmit} className="lg:col-span-5 bg-secondary/15 border border-border p-3 rounded-lg flex flex-col justify-between overflow-y-auto space-y-2.5 shadow-sm">
              <div className="space-y-2.5">
                <span className="text-[11px] tabular-nums font-extrabold text-foreground uppercase block border-b border-border pb-1">{activeSubTab.toUpperCase()} SPECIFICATIONS</span>
                
                {activeAction !== "create" && (
                  <div className="bg-card border border-border p-2 rounded-lg space-y-1">
                    <label className="block text-[9px] tabular-nums text-primary uppercase font-black">
                      SELECT RECORD TO {activeAction.toUpperCase()}
                    </label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-bold"
                    >
                      <option value="">-- Select {activeSubTab === "groups" ? "Group" : "Ledger"} --</option>
                      {activeSubTab === "groups"
                        ? groups.map(g => <option key={g.id} value={g.id}>{g.name} ({g.type})</option>)
                        : ledgers.map(l => <option key={l.id} value={l.id}>{l.name} ({l.group})</option>)}
                    </Select>
                  </div>
                )}

                {activeAction === "display" ? (
                  (() => {
                    if (activeSubTab === "groups") {
                      const g = groups.find(x => x.id === selectedId);
                      return g ? (
                        <div className="p-3 bg-card border border-border rounded-lg space-y-2 text-xs tabular-nums">
                          <div className="font-bold text-foreground border-b border-border pb-1 text-sm flex items-center justify-between">
                            <span>{g.name}</span>
                            <span className="text-[10px] text-primary font-bold">{g.type}</span>
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-[11px]">
                            <div><span className="text-muted-foreground">GROUP CODE:</span> <span className="font-bold">{g.code || "N/A"}</span></div>
                            <div><span className="text-muted-foreground">TYPE:</span> <span className="font-bold text-primary">{g.type}</span></div>
                          </div>
                        </div>
                      ) : <div className="p-4 text-center text-muted-foreground text-xs tabular-nums">Select a group to display specs.</div>;
                    } else {
                      const l = ledgers.find(x => x.id === selectedId);
                      return l ? (
                        <div className="p-3 bg-card border border-border rounded-lg space-y-2 text-xs tabular-nums">
                          <div className="font-bold text-foreground border-b border-border pb-1 text-sm flex items-center justify-between">
                            <span>{l.name}</span>
                            <span className="text-[10px] text-primary font-bold">UNDER: {l.group}</span>
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-[11px]">
                            <div><span className="text-muted-foreground">OPENING BAL:</span> <span className="font-bold text-primary">MVR {fmtAmount(l.openingBalance)}</span></div>
                            <div><span className="text-muted-foreground">LEDGER CODE:</span> <span className="font-bold">{l.code || "N/A"}</span></div>
                          </div>
                        </div>
                      ) : <div className="p-4 text-center text-muted-foreground text-xs tabular-nums">Select a ledger to display specs.</div>;
                    }
                  })()
                ) : activeAction === "delete" ? (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg space-y-2 text-xs tabular-nums text-center">
                    <span className="font-bold text-red-600 block">Delete Record Confirmation</span>
                    <span className="text-[11px] text-muted-foreground block">Removing selected record from account ledger registry.</span>
                  </div>
                ) : (
                  <>
                    {masterUiMode === "ui_5" && activeAction === "create" && (
                      <div className="bg-primary/10 border border-primary/25 p-2 rounded-lg space-y-1">
                        <span className="text-[9px] tabular-nums text-primary font-black block">1-CLICK ACCOUNTS AI PRESETS:</span>
                        <div className="flex items-center gap-1 flex-wrap">
                          {[
                            { name: "Sales Account", group: "Sales Accounts" },
                            { name: "Purchase Account", group: "Purchase Accounts" },
                            { name: "City Retailers Corp", group: "Sundry Debtors" },
                            { name: "Global Spice Suppliers", group: "Sundry Creditors" }
                          ].map((preset, idx) => (
                            <button key={idx} type="button" onClick={() => {
                              if (activeSubTab === "groups") setGroupForm(prev => ({ ...prev, name: preset.group }));
                              else setLedgerForm(prev => ({ ...prev, name: preset.name, group: preset.group }));
                            }} className="text-[9px] tabular-nums font-bold px-2 py-0.5 bg-primary text-white rounded border border-primary/25 shadow-sm">+ {preset.name}</button>
                          ))}
                        </div>
                      </div>
                    )}

                    {activeSubTab === "groups" ? (
                      <div className="space-y-2">
                        <div>
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Account Group Name *</label>
                          <input type="text" required value={groupForm.name} onChange={e => setGroupForm(prev => ({ ...prev, name: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs font-bold" />
                        </div>
                        <div>
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Financial Classification / Parent Group</label>
                          <Select
                            value={groupForm.type}
                            onChange={e => setGroupForm(prev => ({ ...prev, type: e.target.value }))}
                            className="w-full px-2 py-1 border border-border rounded bg-input-background text-xs font-bold"
                          >
                            <optgroup label="Primary Financial Classifications">
                              <option value="Asset">Asset</option>
                              <option value="Liability">Liability</option>
                              <option value="Income">Income</option>
                              <option value="Expense">Expense</option>
                              <option value="Equity">Equity</option>
                            </optgroup>
                            {groups.length > 0 && (
                              <optgroup label="Created Master Groups">
                                {groups.map(g => (
                                  <option key={g.id} value={g.name}>
                                    {g.name} ({g.type || "Group"})
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </Select>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Ledger Name *</label>
                          <input type="text" required value={ledgerForm.name} onChange={e => setLedgerForm(prev => ({ ...prev, name: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs font-bold" />
                        </div>
                        <div>
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Under Group</label>
                          <Select value={ledgerForm.group} onChange={e => setLedgerForm(prev => ({ ...prev, group: e.target.value }))} className="w-full px-2 py-1 border border-border rounded bg-input-background text-xs font-bold">
                            {groups.length === 0 ? (
                              <option value="">-- No groups created yet --</option>
                            ) : (
                              groups.map(g => <option key={g.id} value={g.name}>{g.name}</option>)
                            )}
                          </Select>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>

              {activeAction === "delete" ? (
                <button type="button" onClick={handleDeleteRecord} disabled={!selectedId} className="w-full py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white tabular-nums text-xs font-bold rounded-lg transition-all cursor-pointer">
                  CONFIRM DELETE RECORD
                </button>
              ) : activeAction !== "display" && (
                <button type="submit" className="w-full py-2 bg-primary text-white tabular-nums text-xs font-black rounded-lg shadow">
                  {activeAction === "edit" ? "SAVE ACCOUNT EDITS" : `SAVE ACCOUNTS RECORD (${masterUiMode.toUpperCase()})`} [ENTER]
                </button>
              )}
            </form>

            <div className="lg:col-span-7 border border-border rounded-lg bg-card overflow-hidden flex flex-col min-h-0 shadow-sm">
              <div className="px-3 py-2 bg-secondary/40 border-b border-border flex items-center justify-between"><span className="text-[11px] tabular-nums font-black text-foreground uppercase">REGISTERED ACCOUNTS ({activeSubTab === "groups" ? groups.length : ledgers.length})</span><span className="text-[9px] tabular-nums text-primary font-bold bg-primary/10 px-2 py-0.5 rounded">MODE: {masterUiMode.toUpperCase()}</span></div>
              <div className="flex-1 overflow-auto p-1">
                <table className="w-full text-left tabular-nums text-xs">
                  <thead className="bg-secondary/50 text-[9px] uppercase border-b border-border">
                    <tr>
                      <th className="py-1.5 px-3">NAME</th>
                      <th className="py-1.5 px-3">GROUP / NATURE</th>
                      <th className="py-1.5 px-2 text-center">ACT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {activeSubTab === "groups"
                      ? groups.map(g => (
                          <tr key={g.id} className={`hover:bg-secondary/20 ${selectedId === g.id ? "bg-primary/10" : ""}`}>
                            <td className="py-1.5 px-3 font-bold">{g.name}</td>
                            <td className="py-1.5 px-3 text-muted-foreground">{g.type || g.nature}</td>
                            <td className="py-1.5 px-2 text-center flex items-center justify-center gap-1">
                              <button type="button" onClick={() => { setSelectedId(g.id); setActiveAction("edit"); }} className="text-amber-500 hover:text-amber-600 p-0.5 hover:bg-amber-500/10 rounded" title="Edit Group"><Edit size={12} /></button>
                              <button type="button" onClick={() => { setSelectedId(g.id); setActiveAction("display"); }} className="text-primary hover:text-primary p-0.5 hover:bg-primary/10 rounded" title="Display Specs"><Eye size={12} /></button>
                              <button type="button" onClick={() => { setSelectedId(g.id); setActiveAction("delete"); }} className="text-red-500 hover:text-red-700 p-0.5 hover:bg-red-500/10 rounded" title="Delete Group"><Trash2 size={12} /></button>
                            </td>
                          </tr>
                        ))
                      : ledgers.map(l => (
                          <tr key={l.id} className={`hover:bg-secondary/20 ${selectedId === l.id ? "bg-primary/10" : ""}`}>
                            <td className="py-1.5 px-3 font-bold">{l.name}</td>
                            <td className="py-1.5 px-3 font-bold text-primary">{l.group}</td>
                            <td className="py-1.5 px-2 text-center flex items-center justify-center gap-1">
                              <button type="button" onClick={() => { setSelectedId(l.id); setActiveAction("edit"); }} className="text-amber-500 hover:text-amber-600 p-0.5 hover:bg-amber-500/10 rounded" title="Edit Ledger"><Edit size={12} /></button>
                              <button type="button" onClick={() => { setSelectedId(l.id); setActiveAction("display"); }} className="text-primary hover:text-primary p-0.5 hover:bg-primary/10 rounded" title="Display Specs"><Eye size={12} /></button>
                              <button type="button" onClick={() => { setSelectedId(l.id); setActiveAction("delete"); }} className="text-red-500 hover:text-red-700 p-0.5 hover:bg-red-500/10 rounded" title="Delete Ledger"><Trash2 size={12} /></button>
                            </td>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 6. USERS & EMPLOYEES WORKSTATION SUITE (UI 5, UI 4, UI 3, UI 2) ── */}
      {page.startsWith("master-users") && masterUiMode !== "standard" && (
        <div className="min-h-0 lg:h-[calc(100dvh-6.5rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-md p-2.5 gap-2 font-sans text-foreground relative">
          <div className="bg-secondary/50 border border-primary/25 p-2 rounded-lg flex flex-wrap items-center justify-between gap-2 flex-shrink-0 shadow-sm">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={16} className="text-primary animate-pulse" />
              <span className="text-xs tabular-nums font-black text-foreground flex items-center gap-1.5">
                <span>USERS & EMPLOYEE MASTER WORKSTATION ({masterUiMode.toUpperCase()})</span>
                <span className="text-[9px] tabular-nums px-1.5 py-0.2 bg-primary/20 text-primary rounded font-bold">SINGLE FRAME</span>
              </span>
            </div>
            <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border">
              {[
                { id: "create", label: "CREATE", color: "text-blue-500 bg-blue-500/10 hover:bg-blue-500/20" },
                { id: "edit", label: "EDIT", color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20" },
                { id: "delete", label: "DELETE", color: "text-red-500 bg-red-500/10 hover:bg-red-500/20" },
                { id: "display", label: "DISPLAY", color: "text-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/20" }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActiveAction(opt.id as any);
                    if (opt.id === "create") {
                      setSelectedId("");
                      setUserForm({
                        employeeId: "", employeeName: "", passportNumber: "", passportIssue: "", passportExpiry: "",
                        workPermitNumber: "", workPermitIssue: "", workPermitExpiry: "", visaNumber: "", visaIssue: "", visaExpiry: "",
                        insuranceNumber: "", insuranceIssue: "", insuranceExpiry: "", healthMedicalNumber: "", healthMedicalIssue: "",
                        healthMedicalExpiry: "", dateOfBirth: "", dateOfJoin: "", dateOfRejoin: "", basicSalary: 0, allowances: 0,
                        overtime: 0, totalSalary: 0, role: "Staff", responsibility: "", username: "", password: "", allowedFeatures: [], accessMode: "lifetime", accessStart: "", accessEnd: ""
                      });
                    }
                  }}
                  className={`py-0.5 px-2 rounded text-xs tabular-nums font-bold border ${opt.color} ${activeAction === opt.id ? "ring-2 ring-primary/30 border-primary/25 shadow font-black" : "border-border/60"}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 flex-1 min-h-0 lg:overflow-hidden">
            <form onSubmit={handleActionSubmit} className="lg:col-span-5 bg-secondary/15 border border-border p-3 rounded-lg flex flex-col justify-between overflow-y-auto space-y-2.5 shadow-sm">
              <div className="space-y-2.5">
                <span className="text-[11px] tabular-nums font-extrabold text-foreground uppercase block border-b border-border pb-1">EMPLOYEE PROFILE & ROLE</span>
                
                {activeAction !== "create" && (
                  <div className="bg-card border border-border p-2 rounded-lg space-y-1">
                    <label className="block text-[9px] tabular-nums text-primary uppercase font-black">
                      SELECT EMPLOYEE TO {activeAction.toUpperCase()}
                    </label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-bold"
                    >
                      <option value="">-- Select Employee --</option>
                      {users.map(u => (
                        <option key={u.id} value={u.id}>{u.employeeName} ({u.role})</option>
                      ))}
                    </Select>
                  </div>
                )}

                {activeAction === "display" ? (
                  (() => {
                    const u = users.find(x => x.id === selectedId);
                    return u ? (
                      <div className="p-3 bg-card border border-border rounded-lg space-y-2 text-xs tabular-nums">
                        <div className="font-bold text-foreground border-b border-border pb-1 text-sm flex items-center justify-between">
                          <span>{u.employeeName}</span>
                          <span className="text-[10px] text-primary font-bold">{u.role}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div><span className="text-muted-foreground">EMP ID:</span> <span className="font-bold text-primary">{u.employeeId}</span></div>
                          <div><span className="text-muted-foreground">USERNAME:</span> <span className="font-bold">{u.username || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">SALARY:</span> <span className="font-bold">MVR {fmtAmount(u.totalSalary || u.basicSalary || 0)}</span></div>
                          <div><span className="text-muted-foreground">PASSPORT:</span> <span className="font-semibold">{u.passportNumber || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">VISA:</span> <span className="font-semibold">{u.visaNumber || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">JOIN DATE:</span> <span className="font-semibold">{formatDDMMYYYY(u.dateOfJoin) || "N/A"}</span></div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 text-center text-muted-foreground text-xs tabular-nums">Select an employee to view details.</div>
                    );
                  })()
                ) : activeAction === "delete" ? (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg space-y-2 text-xs tabular-nums text-center">
                    <span className="font-bold text-red-600 block">Delete Employee Confirmation</span>
                    <span className="text-[11px] text-muted-foreground block">Removing employee "{users.find(x => x.id === selectedId)?.employeeName || 'selected'}" from system.</span>
                  </div>
                ) : (
                  <>
                    {masterUiMode === "ui_5" && activeAction === "create" && (
                      <div className="bg-primary/10 border border-primary/25 p-2 rounded-lg space-y-1">
                        <span className="text-[9px] tabular-nums text-primary font-black block">1-CLICK EMPLOYEE AI PRESETS:</span>
                        <div className="flex items-center gap-1 flex-wrap">
                          {[
                            { id: "EMP-001", name: "Rahul Sharma", role: "Sales Manager" },
                            { id: "EMP-002", name: "Priya Patel", role: "Cashier" },
                            { id: "EMP-003", name: "Vikram Singh", role: "Store Manager" }
                          ].map((preset, idx) => (
                            <button key={idx} type="button" onClick={() => setUserForm(prev => ({ ...prev, employeeId: preset.id, employeeName: preset.name, role: preset.role, username: preset.name.toLowerCase().replace(/\s+/g, "") }))} className="text-[9px] tabular-nums font-bold px-2 py-0.5 bg-primary text-white rounded border border-primary/25 shadow-sm">+ {preset.name}</button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Emp ID *</label><input type="text" required value={userForm.employeeId} onChange={e => setUserForm(prev => ({ ...prev, employeeId: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs tabular-nums font-bold" /></div>
                      <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Full Name *</label><input type="text" required data-first-field value={userForm.employeeName} onChange={e => setUserForm(prev => ({ ...prev, employeeName: e.target.value }))} className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-xs font-bold" /></div>
                    </div>
                    <div><label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Assigned Role</label><Select value={userForm.role} onChange={e => setUserForm(prev => ({ ...prev, role: e.target.value }))} className="w-full px-2 py-1 border border-border rounded bg-input-background text-xs font-bold text-primary">{availableRoles.map(r => <option key={r} value={r}>{r}</option>)}</Select></div>
                  </>
                )}
              </div>

              {activeAction === "delete" ? (
                <button type="button" onClick={handleDeleteRecord} disabled={!selectedId} className="w-full py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white tabular-nums text-xs font-bold rounded-lg transition-all cursor-pointer">
                  CONFIRM DELETE EMPLOYEE
                </button>
              ) : activeAction !== "display" && (
                <button type="submit" className="w-full py-2 bg-primary text-white tabular-nums text-xs font-black rounded-lg shadow">
                  {activeAction === "edit" ? "SAVE EMPLOYEE EDITS" : `REGISTER EMPLOYEE PROFILE (${masterUiMode.toUpperCase()})`} [ENTER]
                </button>
              )}
            </form>

            <div className="lg:col-span-7 border border-border rounded-lg bg-card overflow-hidden flex flex-col min-h-0 shadow-sm">
              <div className="px-3 py-2 bg-secondary/40 border-b border-border flex items-center justify-between"><span className="text-[11px] tabular-nums font-black text-foreground uppercase">REGISTERED EMPLOYEES ({users.length})</span><span className="text-[9px] tabular-nums text-primary font-bold bg-primary/10 px-2 py-0.5 rounded">MODE: {masterUiMode.toUpperCase()}</span></div>
              <div className="flex-1 overflow-auto p-1">
                <table className="w-full text-left tabular-nums text-xs">
                  <thead className="bg-secondary/50 text-[9px] uppercase border-b border-border">
                    <tr>
                      <th className="py-1.5 px-3">EMP ID</th>
                      <th className="py-1.5 px-3">NAME</th>
                      <th className="py-1.5 px-3">ROLE</th>
                      <th className="py-1.5 px-2 text-center">ACT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {users.map(u => (
                      <tr key={u.id} className={`hover:bg-secondary/20 ${selectedId === u.id ? "bg-primary/10" : ""}`}>
                        <td className="py-1.5 px-3 font-bold text-primary">{u.employeeId}</td>
                        <td className="py-1.5 px-3 font-bold">{u.employeeName}</td>
                        <td className="py-1.5 px-3 text-muted-foreground">{u.role}</td>
                        <td className="py-1.5 px-2 text-center flex items-center justify-center gap-1">
                          <button type="button" onClick={() => { setSelectedId(u.id); setActiveAction("edit"); }} className="text-amber-500 hover:text-amber-600 p-0.5 hover:bg-amber-500/10 rounded" title="Edit Employee"><Edit size={12} /></button>
                          <button type="button" onClick={() => { setSelectedId(u.id); setActiveAction("display"); }} className="text-primary hover:text-primary p-0.5 hover:bg-primary/10 rounded" title="Display Specs"><Eye size={12} /></button>
                          <button type="button" onClick={() => { setSelectedId(u.id); setActiveAction("delete"); }} className="text-red-500 hover:text-red-700 p-0.5 hover:bg-red-500/10 rounded" title="Delete Employee"><Trash2 size={12} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}


      {effectiveSubPage === "master-inventory-items" && itemsUiMode === "ui_5" ? (
        <div className="min-h-0 lg:h-[calc(100dvh-6.5rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-md p-2.5 gap-2 font-sans text-foreground relative">
          
          {/* Header Ribbon with AI Title, Action Modes & Switcher */}
          <div className="bg-secondary/50 border border-primary/25 p-2 rounded-lg flex flex-wrap items-center justify-between gap-2 flex-shrink-0 shadow-sm">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={16} className="text-primary animate-pulse" />
              <span className="text-xs tabular-nums font-black text-foreground flex items-center gap-1.5">
                <span>MASTER INVENTORY AI DISPATCH & PROFIT INTELLIGENCE (UI 5)</span>
                <span className="text-[9px] tabular-nums px-1.5 py-0.2 bg-primary/20 text-primary rounded font-bold">SMART COCKPIT</span>
              </span>
            </div>

            {/* ACTION MODE CONTROLS */}
            <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border">
              {[
                { id: "create", label: "CREATE", color: "text-blue-500 bg-blue-500/10 hover:bg-blue-500/20" },
                { id: "edit", label: "EDIT", color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20" },
                { id: "delete", label: "DELETE", color: "text-red-500 bg-red-500/10 hover:bg-red-500/20" },
                { id: "display", label: "DISPLAY", color: "text-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/20" }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActiveAction(opt.id as any);
                    if (opt.id === "create") {
                      setSelectedId("");
                      setItemForm({ name: "", category: availableCategoryNames[0] || "", unit: "kg", packingType: "", buyPrice: 0, sellPrice: 0 });
                    }
                  }}
                  className={`py-0.5 px-2 rounded text-xs tabular-nums font-bold transition-all border ${opt.color} ${
                    activeAction === opt.id ? "ring-2 ring-primary/30 border-primary/25 shadow font-black" : "border-border/60"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 4-QUADRANT AI MATRIX WORKSTATION */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 flex-1 min-h-0 lg:overflow-hidden">
            
            {/* QUADRANT 1 (Top Left 50% width - 6 cols) */}
            <div className="lg:col-span-6 bg-secondary/15 border border-border p-2.5 rounded-lg flex flex-col justify-between overflow-y-auto space-y-2 shadow-sm">
              <div className="space-y-2">
                <div className="border-b border-border pb-1 flex items-center justify-between">
                  <span className="text-[11px] tabular-nums font-extrabold text-foreground flex items-center gap-1.5">
                    Q1: PRODUCT IDENTITY & FAST AI PRESETS
                  </span>
                  <span className="text-[9px] tabular-nums text-muted-foreground bg-secondary px-1.5 py-0.2 rounded border border-border">[ENTER = NEXT]</span>
                </div>

                {/* HIGH-VISIBILITY AI FAST PRESET FILL BUTTONS */}
                <div className="bg-primary/10 border border-primary/25 p-2 rounded-lg space-y-1.5 shadow-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] tabular-nums text-primary font-black flex items-center gap-1">
                      <SlidersHorizontal size={13} className="animate-spin text-primary" />
                      AI 1-CLICK FAST PRODUCT PRESETS:
                    </span>
                    <span className="text-[8px] tabular-nums bg-primary text-white px-1.5 py-0.2 rounded font-black">AUTO-FILL FORM</span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[
                      { icon: "", label: "Cardamom 8mm", name: "Cardamom Bold 8mm", category: "Spices", unit: "kg", buyPrice: 2800, packing1: "50kg Sack", price1: "3400", packing2: "25kg Bag", price2: "3500", packing3: "10kg Box", price3: "3600" },
                      { icon: "", label: "Cashew W320", name: "Cashew W320 King", category: "Dry Fruits", unit: "kg", buyPrice: 750, packing1: "20kg Box", price1: "920", packing2: "10kg Bag", price2: "950", packing3: "1kg Pouch", price3: "980" },
                      { icon: "", label: "Almond Cali", name: "Almond California Top", category: "Dry Fruits", unit: "kg", buyPrice: 620, packing1: "50kg Bag", price1: "780", packing2: "25kg Bag", price2: "800", packing3: "5kg Box", price3: "820" },
                      { icon: "", label: "Cloves Ceylon", name: "Cloves Ceylon Extra", category: "Spices", unit: "kg", buyPrice: 850, packing1: "25kg Bag", price1: "1100", packing2: "10kg Box", price2: "1150", packing3: "1kg Bag", price3: "1200" }
                    ].map((preset, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setItemForm({
                            name: preset.name,
                            category: preset.category,
                            unit: preset.unit,
                            packingType: preset.packing1,
                            buyPrice: preset.buyPrice,
                            sellPrice: parseFloat(preset.price1) || 0,
                            packing1: preset.packing1,
                            price1: preset.price1,
                            packing2: preset.packing2,
                            price2: preset.price2,
                            packing3: preset.packing3,
                            price3: preset.price3
                          });
                          toast.success(`AI Auto-filled ${preset.name} preset!`);
                        }}
                        className="text-[10px] tabular-nums font-bold px-2.5 py-1 bg-primary text-white rounded-lg border border-primary/25 shadow-sm transition-all transform active:scale-95 cursor-pointer flex items-center gap-1"
                      >
                        <span>{preset.icon}</span> <span>+ {preset.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Dropdown Selector when in Edit, Delete, or Display Mode */}
                {activeAction !== "create" && (
                  <div className="bg-card border border-border p-2 rounded-lg space-y-1">
                    <label className="block text-[9px] tabular-nums text-primary uppercase font-black">
                      SELECT ITEM TO {activeAction.toUpperCase()}
                    </label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-bold"
                    >
                      <option value="">-- Select Product Item --</option>
                      {products.map(p => (
                        <option key={p.id} value={p.id}>{p.name} ({p.category})</option>
                      ))}
                    </Select>
                  </div>
                )}

                {activeAction === "display" ? (
                  (() => {
                    const item = products.find(x => x.id === selectedId);
                    return item ? (
                      <div className="p-2.5 bg-card border border-border rounded-lg space-y-1 text-xs tabular-nums">
                        <div className="font-bold text-foreground border-b border-border pb-1 flex items-center justify-between">
                          <span>{item.name}</span>
                          <span className="text-[10px] text-primary font-bold">{item.category}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div><span className="text-muted-foreground">UNIT:</span> <span className="font-bold">{item.unit}</span></div>
                          <div><span className="text-muted-foreground">BUY COST:</span> <span className="font-bold">MVR {fmtAmount(item.buyPrice)}</span></div>
                          <div><span className="text-muted-foreground">SELL RATE:</span> <span className="font-bold text-primary">MVR {fmtAmount(item.sellPrice)}</span></div>
                          <div><span className="text-muted-foreground">GST TAX:</span> <span className="font-bold text-primary">{item.gstPercent ?? 0}%</span></div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 text-center text-muted-foreground text-xs tabular-nums">Select item to display full specs.</div>
                    );
                  })()
                ) : (
                  <>
                    <div>
                      <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Product Catalog Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Cardamom Bold 8mm"
                        value={itemForm.name}
                        onChange={e => setItemForm(prev => ({ ...prev, name: e.target.value }))}
                        className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-1 focus:ring-primary/30"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Category Group</label>
                        <InlineTypeaheadSelect
                          value={itemForm.category}
                          options={availableCategoryNames}
                          onChange={val => setItemForm(prev => ({ ...prev, category: val }))}
                          placeholder="Type letter (e.g. D)..."
                          emptyPlaceholder="-- No Categories (Create in Categories Master) --"
                          ariaLabel="Category Group"
                          className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-primary/30"
                        />
                      </div>

                      <div>
                        <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Billing Unit</label>
                        <Select
                          value={itemForm.unit}
                          onChange={e => setItemForm(prev => ({ ...prev, unit: e.target.value }))}
                          className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-semibold cursor-pointer"
                        >
                          {units.map(u => (
                            <option key={u.id} value={u.shortName}>{u.shortName} ({u.fullName})</option>
                          ))}
                        </Select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Standard Purchase Cost (Inward Unit Rate)</label>
                        <input
                          type="number"
                          required
                          placeholder="Purchase cost..."
                          value={itemForm.buyPrice || ""}
                          onChange={e => setItemForm(prev => ({ ...prev, buyPrice: parseFloat(e.target.value) || 0 }))}
                          className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-1 focus:ring-primary/30"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">GST Rate (%)</label>
                        <Select
                          value={itemForm.gstPercent ?? 0}
                          onChange={e => setItemForm(prev => ({ ...prev, gstPercent: parseFloat(e.target.value) || 0 }))}
                          className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold cursor-pointer"
                        >
                          <option value="0">0% (GST Free)</option>
                          <option value="5">5% GST</option>
                          <option value="8">8% GST</option>
                          <option value="12">12% GST</option>
                          <option value="18">18% GST</option>
                          <option value="28">28% GST</option>
                        </Select>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="p-1.5 bg-primary/10 border border-primary/25 rounded text-[9px] tabular-nums text-primary text-center font-bold">
                Q1 AI Smart Identity & Fast Preset Desk
              </div>
            </div>

            {/* QUADRANT 2 (Top Right 50% width - 6 cols) */}
            <form onSubmit={handleActionSubmit} onKeyDown={handleFormKeyDown} className="lg:col-span-6 bg-secondary/15 border border-border p-2.5 rounded-lg flex flex-col justify-between overflow-y-auto space-y-2 shadow-sm">
              <div className="space-y-2">
                <div className="border-b border-border pb-1 flex items-center justify-between">
                  <span className="text-[11px] tabular-nums font-extrabold text-foreground flex items-center gap-1.5">
                    Q2: 3 PACKING TYPES & LIVE PROFIT MARGINS
                  </span>
                  <span className="text-[9px] tabular-nums text-muted-foreground bg-secondary px-1.5 py-0.2 rounded border border-border">[ENTER = NEXT]</span>
                </div>

                {activeAction === "delete" ? (
                  <div className="p-2.5 bg-red-500/10 border border-red-500/30 rounded-lg space-y-1.5 text-xs tabular-nums text-center">
                    <span className="font-bold text-red-600 block">Delete Confirmation</span>
                    <span className="text-[10px] text-muted-foreground block">Select item in Q1 and confirm delete below.</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    {/* Pack 1 */}
                    {(() => {
                      const cost = getProductRecordedBuyPrice({ buyPrice: itemForm.buyPrice, unit: itemForm.unit }, itemForm.packing1);
                      const price = parseFloat(itemForm.price1) || 0;
                      const profit = price - cost;
                      const margin = cost > 0 ? ((profit / cost) * 100).toFixed(1) : "0";
                      return (
                        <div className="bg-card p-2 rounded-lg border border-border space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] tabular-nums font-bold text-primary uppercase">Pack 1</span>
                            {price > 0 && (
                              <span className={`text-[8px] tabular-nums font-bold px-1 rounded ${profit > 0 ? "bg-primary/20 text-primary" : "bg-red-500/20 text-red-600"}`}>
                                {profit >= 0 ? `+${margin}%` : `${margin}%`}
                              </span>
                            )}
                          </div>
                          <input
                            type="text"
                            placeholder="e.g. 50kg Sack"
                            value={itemForm.packing1 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, packing1: e.target.value }))}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                          />
                          <div className="flex items-center justify-between text-[10px] tabular-nums px-0.5">
                            <span className="text-muted-foreground">SPC Cost:</span>
                            <span className="font-bold text-foreground">MVR {fmtAmount(cost)}</span>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Price (MVR)"
                            value={itemForm.price1 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, price1: e.target.value }))}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                          />
                        </div>
                      );
                    })()}

                    {/* Pack 2 */}
                    {(() => {
                      const cost = getProductRecordedBuyPrice({ buyPrice: itemForm.buyPrice, unit: itemForm.unit }, itemForm.packing2);
                      const price = parseFloat(itemForm.price2) || 0;
                      const profit = price - cost;
                      const margin = cost > 0 ? ((profit / cost) * 100).toFixed(1) : "0";
                      return (
                        <div className="bg-card p-2 rounded-lg border border-border space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] tabular-nums font-bold text-primary uppercase">Pack 2</span>
                            {price > 0 && (
                              <span className={`text-[8px] tabular-nums font-bold px-1 rounded ${profit > 0 ? "bg-primary/20 text-primary" : "bg-red-500/20 text-red-600"}`}>
                                {profit >= 0 ? `+${margin}%` : `${margin}%`}
                              </span>
                            )}
                          </div>
                          <input
                            type="text"
                            placeholder="e.g. 25kg Bag"
                            value={itemForm.packing2 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, packing2: e.target.value }))}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                          />
                          <div className="flex items-center justify-between text-[10px] tabular-nums px-0.5">
                            <span className="text-muted-foreground">SPC Cost:</span>
                            <span className="font-bold text-foreground">MVR {fmtAmount(cost)}</span>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Price (MVR)"
                            value={itemForm.price2 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, price2: e.target.value }))}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                          />
                        </div>
                      );
                    })()}

                    {/* Pack 3 */}
                    {(() => {
                      const cost = getProductRecordedBuyPrice({ buyPrice: itemForm.buyPrice, unit: itemForm.unit }, itemForm.packing3);
                      const price = parseFloat(itemForm.price3) || 0;
                      const profit = price - cost;
                      const margin = cost > 0 ? ((profit / cost) * 100).toFixed(1) : "0";
                      return (
                        <div className="bg-card p-2 rounded-lg border border-border space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] tabular-nums font-bold text-primary uppercase">Pack 3</span>
                            {price > 0 && (
                              <span className={`text-[8px] tabular-nums font-bold px-1 rounded ${profit > 0 ? "bg-primary/20 text-primary" : "bg-red-500/20 text-red-600"}`}>
                                {profit >= 0 ? `+${margin}%` : `${margin}%`}
                              </span>
                            )}
                          </div>
                          <input
                            type="text"
                            placeholder="e.g. 10kg Box"
                            value={itemForm.packing3 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, packing3: e.target.value }))}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                          />
                          <div className="flex items-center justify-between text-[10px] tabular-nums px-0.5">
                            <span className="text-muted-foreground">SPC Cost:</span>
                            <span className="font-bold text-foreground">MVR {fmtAmount(cost)}</span>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Price (MVR)"
                            value={itemForm.price3 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, price3: e.target.value }))}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                          />
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              {activeAction === "delete" ? (
                <button
                  type="button"
                  onClick={handleDeleteRecord}
                  disabled={!selectedId}
                  className="w-full py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white tabular-nums text-xs font-bold rounded-lg transition-all cursor-pointer"
                >
                  CONFIRM DELETE PRODUCT
                </button>
              ) : activeAction !== "display" && (
                <button
                  type="submit"
                  className="w-full py-2 bg-primary hover:opacity-95 text-white tabular-nums text-xs font-black rounded-lg shadow-md flex items-center justify-center gap-2 transition-all transform active:scale-95 cursor-pointer"
                >
                  <PlusCircle size={15} /> {activeAction === "edit" ? "SAVE PRODUCT EDITS" : "REGISTER INVENTORY ITEM"} <span className="text-[9px] opacity-90 tabular-nums bg-primary/10 px-1.5 py-0.2 rounded text-white">[PRESS ENTER]</span>
                </button>
              )}
            </form>

            {/* QUADRANT 3 (Bottom Left 35% width - 4 cols) */}
            <div className="col-span-4 bg-card border border-border p-2.5 rounded-lg flex flex-col justify-between space-y-2 shadow-sm">
              <div className="space-y-1.5">
                <div className="border-b border-border pb-1 flex items-center justify-between">
                  <span className="text-[11px] tabular-nums font-extrabold text-foreground flex items-center gap-1.5">
                    Q3: AI PROFIT INTELLIGENCE HUD
                  </span>
                  <span className="text-[9px] tabular-nums text-primary font-bold bg-primary/10 px-1.5 py-0.2 rounded">LIVE AI</span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                  <div className="p-2 bg-secondary/30 rounded-lg border border-border">
                    <div className="text-[9px] text-muted-foreground uppercase font-bold">TOTAL ITEMS</div>
                    <div className="text-base font-black text-foreground">{products.length}</div>
                  </div>
                  <div className="p-2 bg-secondary/30 rounded-lg border border-border">
                    <div className="text-[9px] text-muted-foreground uppercase font-bold">CATEGORIES</div>
                    <div className="text-base font-black text-primary">{Array.from(new Set(products.map(p => p.category))).length}</div>
                  </div>
                </div>

                <div className="p-2 bg-primary/10 border border-primary/25 rounded-lg text-xs tabular-nums text-primary font-bold flex items-center justify-between">
                  <span>AVG ITEM COST:</span>
                  <span>MVR {products.length ? fmtAmount(products.reduce((acc, p) => acc + (p.buyPrice || 0), 0) / products.length) : "0.00"}</span>
                </div>
              </div>

              <div className="text-[9px] tabular-nums text-muted-foreground text-center">
                Q3 AI Profit Intelligence & Margins HUD
              </div>
            </div>

            {/* QUADRANT 4 (Bottom Right 65% width - 8 cols) */}
            <div className="col-span-8 border border-border rounded-lg bg-card overflow-hidden flex flex-col min-h-0 shadow-sm">
              <div className="px-3 py-1.5 bg-secondary/40 border-b border-border flex items-center justify-between flex-shrink-0 gap-2">
                <div className="flex items-center gap-1.5 shrink-0">
                  <Tag size={14} className="text-primary" />
                  <span className="text-[10px] tabular-nums font-black text-foreground">
                    Q4: LIVE DATA FEED ({products.length})
                  </span>
                </div>

                <div className="w-44">
                  <input
                    type="text"
                    value={itemSearchQuery}
                    onChange={e => setItemSearchQuery(e.target.value)}
                    placeholder="Search item..."
                    className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-1 focus:ring-primary/30"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-auto p-1">
                <table className="w-full text-left tabular-nums text-xs border-collapse">
                  <thead className="bg-secondary/50 text-muted-foreground text-[9px] uppercase border-b border-border sticky top-0 z-10">
                    <tr>
                      <th className="py-1 px-2 font-black">ITEM NAME</th>
                      <th className="py-1 px-2 font-black">CATEGORY</th>
                      <th className="py-1 px-2 font-black">UNIT</th>
                      <th className="py-1 px-2 font-black text-right">COST</th>
                      <th className="py-1 px-2 font-black text-right">SELL</th>
                      <th className="py-1 px-2 font-black text-right">GST %</th>
                      <th className="py-1 px-1 text-center font-black">ACT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 text-foreground">
                    {products
                      .filter(p => !itemSearchQuery || p.name.toLowerCase().includes(itemSearchQuery.toLowerCase()) || p.category.toLowerCase().includes(itemSearchQuery.toLowerCase()))
                      .map(p => (
                        <tr key={p.id} className="hover:bg-secondary/20 transition-colors">
                          <td className="py-1.5 px-2 font-bold text-foreground">{p.name}</td>
                          <td className="py-1.5 px-2 text-primary font-semibold">{p.category}</td>
                          <td className="py-1.5 px-2 text-muted-foreground">{p.unit}</td>
                          <td className="py-1.5 px-2 text-right text-muted-foreground font-bold">MVR {fmtAmount(p.buyPrice)}</td>
                          <td className="py-1.5 px-2 text-right font-bold text-primary">MVR {fmtAmount(p.sellPrice)}</td>
                          <td className="py-1.5 px-2 text-right font-bold text-primary">{p.gstPercent ?? 0}%</td>
                          <td className="py-1.5 px-1 text-center">
                            {onDeleteProduct && (
                              <button
                                type="button"
                                onClick={() => onDeleteProduct(p.id)}
                                className="text-red-500 hover:text-red-700 p-0.5 hover:bg-red-500/10 rounded transition-all"
                                title="Delete Product"
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>

          </div>

        </div>
      ) : effectiveSubPage === "master-inventory-items" && itemsUiMode === "ui_4" ? (
        <div className="min-h-0 lg:h-[calc(100dvh-6.5rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-md p-2.5 gap-2 font-sans text-foreground relative">
          
          {/* Header Ribbon with Title, Action Modes & Switcher */}
          <div className="bg-secondary/30 border border-border p-2 rounded-lg flex flex-wrap items-center justify-between gap-2 flex-shrink-0 shadow-sm">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={16} className="text-primary animate-pulse" />
              <span className="text-xs tabular-nums font-black text-foreground">
                MASTER INVENTORY 4-QUADRANT COMMAND CENTER (UI 4)
              </span>
            </div>

            {/* ACTION MODE CONTROLS */}
            <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border">
              {[
                { id: "create", label: "CREATE", color: "text-blue-500 bg-blue-500/10 hover:bg-blue-500/20" },
                { id: "edit", label: "EDIT", color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20" },
                { id: "delete", label: "DELETE", color: "text-red-500 bg-red-500/10 hover:bg-red-500/20" },
                { id: "display", label: "DISPLAY", color: "text-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/20" }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActiveAction(opt.id as any);
                    if (opt.id === "create") {
                      setSelectedId("");
                      setItemForm({ name: "", category: availableCategoryNames[0] || "", unit: "kg", packingType: "", buyPrice: 0, sellPrice: 0 });
                    }
                  }}
                  className={`py-0.5 px-2 rounded text-xs tabular-nums font-bold transition-all border ${opt.color} ${
                    activeAction === opt.id ? "ring-2 ring-primary/30 border-border shadow font-black" : "border-border/60"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Switcher Bar */}
            <div className="flex items-center gap-1 bg-secondary/70 p-0.5 rounded-lg border border-border shadow-inner">
              <button
                type="button"
                onClick={() => {
                  setItemsUiMode("ui_5");
                  localStorage.setItem("master_items_ui_mode", "ui_5");
                  toast.success("Switched to UI 5: AI Smart Dispatch & Profit Intelligence!");
                }}
                className={`px-2.5 py-0.5 rounded-lg text-xs tabular-nums font-bold transition-all ${
                  itemsUiMode === "ui_5" ? "bg-primary text-white font-black" : "text-muted-foreground hover:bg-secondary/70"
                }`}
              >
                UI 5 (AI SMART)
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemsUiMode("ui_4");
                  localStorage.setItem("master_items_ui_mode", "ui_4");
                  toast.success("Switched to UI 4: 4-Quadrant Command Center!");
                }}
                className="px-2.5 py-0.5 rounded-lg text-xs tabular-nums font-bold bg-primary text-white shadow-md font-black"
              >
                UI 4 (4-QUAD)
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemsUiMode("ui_3");
                  localStorage.setItem("master_items_ui_mode", "ui_3");
                  toast.info("Switched to UI 3: 3-Column Matrix");
                }}
                className="px-2.5 py-0.5 rounded-lg text-xs tabular-nums font-bold text-muted-foreground hover:bg-secondary/70"
              >
                UI 3 (3-COL)
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemsUiMode("ui_2");
                  localStorage.setItem("master_items_ui_mode", "ui_2");
                  toast.info("Switched to UI 2: Compact Grid Layout");
                }}
                className="px-2.5 py-0.5 rounded-lg text-xs tabular-nums font-bold text-muted-foreground hover:bg-secondary/70"
              >
                UI 2 (GRID)
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemsUiMode("standard");
                  localStorage.setItem("master_items_ui_mode", "standard");
                  toast.info("Switched to UI 1: Standard Full Page");
                }}
                className="px-2.5 py-0.5 rounded-lg text-xs tabular-nums font-bold text-muted-foreground hover:bg-secondary/70"
              >
                UI 1 (FULL)
              </button>
            </div>
          </div>

          {/* 4-QUADRANT GRID WORKSTATION (2x2 Matrix) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 flex-1 min-h-0 lg:overflow-hidden">
            
            {/* QUADRANT 1 (Top Left 50% width, 55% height - 6 cols) */}
            <div className="lg:col-span-6 bg-secondary/15 border border-border p-2.5 rounded-lg flex flex-col justify-between overflow-y-auto space-y-2 shadow-sm">
              <div className="space-y-2">
                <div className="border-b border-border pb-1 flex items-center justify-between">
                  <span className="text-[11px] tabular-nums font-extrabold text-foreground flex items-center gap-1.5">
                    Q1: PRODUCT IDENTITY & PURCHASE COST
                  </span>
                  <span className="text-[9px] tabular-nums text-muted-foreground bg-secondary px-1.5 py-0.2 rounded border border-border">[ENTER = NEXT]</span>
                </div>

                {/* Dropdown Selector when in Edit, Delete, or Display Mode */}
                {activeAction !== "create" && (
                  <div className="bg-card border border-border p-2 rounded-lg space-y-1">
                    <label className="block text-[9px] tabular-nums text-primary uppercase font-black">
                      SELECT ITEM TO {activeAction.toUpperCase()}
                    </label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-bold"
                    >
                      <option value="">-- Select Product Item --</option>
                      {products.map(p => (
                        <option key={p.id} value={p.id}>{p.name} ({p.category})</option>
                      ))}
                    </Select>
                  </div>
                )}

                {activeAction === "display" ? (
                  (() => {
                    const item = products.find(x => x.id === selectedId);
                    return item ? (
                      <div className="p-2.5 bg-card border border-border rounded-lg space-y-1 text-xs tabular-nums">
                        <div className="font-bold text-foreground border-b border-border pb-1 flex items-center justify-between">
                          <span>{item.name}</span>
                          <span className="text-[10px] text-primary font-bold">{item.category}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div><span className="text-muted-foreground">UNIT:</span> <span className="font-bold">{item.unit}</span></div>
                          <div><span className="text-muted-foreground">BUY COST:</span> <span className="font-bold">MVR {fmtAmount(item.buyPrice)}</span></div>
                          <div><span className="text-muted-foreground">SELL RATE:</span> <span className="font-bold text-primary">MVR {fmtAmount(item.sellPrice)}</span></div>
                          <div><span className="text-muted-foreground">GST TAX:</span> <span className="font-bold text-primary">{item.gstPercent ?? 0}%</span></div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 text-center text-muted-foreground text-xs tabular-nums">Select item to display full specs.</div>
                    );
                  })()
                ) : (
                  <>
                    <div>
                      <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Product Catalog Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Cardamom Bold 8mm"
                        value={itemForm.name}
                        onChange={e => setItemForm(prev => ({ ...prev, name: e.target.value }))}
                        className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-1 focus:ring-primary/30"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Category Group</label>
                        <InlineTypeaheadSelect
                          value={itemForm.category}
                          options={availableCategoryNames}
                          onChange={val => setItemForm(prev => ({ ...prev, category: val }))}
                          placeholder="Type letter (e.g. D)..."
                          emptyPlaceholder="-- No Categories (Create in Categories Master) --"
                          ariaLabel="Category Group"
                          className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-primary/30"
                        />
                      </div>

                      <div>
                        <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Billing Unit</label>
                        <Select
                          value={itemForm.unit}
                          onChange={e => setItemForm(prev => ({ ...prev, unit: e.target.value }))}
                          className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-semibold"
                        >
                          {units.map(u => (
                            <option key={u.id} value={u.shortName}>{u.shortName} ({u.fullName})</option>
                          ))}
                        </Select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">Standard Purchase Cost (Inward Unit Rate)</label>
                        <input
                          type="number"
                          required
                          placeholder="Purchase cost..."
                          value={itemForm.buyPrice || ""}
                          onChange={e => setItemForm(prev => ({ ...prev, buyPrice: parseFloat(e.target.value) || 0 }))}
                          className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-1 focus:ring-primary/30"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-0.5">GST Rate (%)</label>
                        <Select
                          value={itemForm.gstPercent ?? 0}
                          onChange={e => setItemForm(prev => ({ ...prev, gstPercent: parseFloat(e.target.value) || 0 }))}
                          className="w-full px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                        >
                          <option value="0">0% (GST Free)</option>
                          <option value="5">5% GST</option>
                          <option value="8">8% GST</option>
                          <option value="12">12% GST</option>
                          <option value="18">18% GST</option>
                          <option value="28">28% GST</option>
                        </Select>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="p-1.5 bg-primary/10 border border-border rounded text-[9px] tabular-nums text-primary text-center font-bold">
                Q1 Identity & Cost Desk
              </div>
            </div>

            {/* QUADRANT 2 (Top Right 50% width, 55% height - 6 cols) */}
            <form onSubmit={handleActionSubmit} onKeyDown={handleFormKeyDown} className="lg:col-span-6 bg-secondary/15 border border-border p-2.5 rounded-lg flex flex-col justify-between overflow-y-auto space-y-2 shadow-sm">
              <div className="space-y-2">
                <div className="border-b border-border pb-1 flex items-center justify-between">
                  <span className="text-[11px] tabular-nums font-extrabold text-foreground flex items-center gap-1.5">
                    Q2: 3 PACKING TYPES & SELLING PRICES
                  </span>
                  <span className="text-[9px] tabular-nums text-muted-foreground bg-secondary px-1.5 py-0.2 rounded border border-border">[ENTER = NEXT]</span>
                </div>

                {activeAction === "delete" ? (
                  <div className="p-2.5 bg-red-500/10 border border-red-500/30 rounded-lg space-y-1.5 text-xs tabular-nums text-center">
                    <span className="font-bold text-red-600 block">Delete Confirmation</span>
                    <span className="text-[10px] text-muted-foreground block">Select item in Q1 and confirm delete below.</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    {/* Pack 1 */}
                    {(() => {
                      const cost = getProductRecordedBuyPrice({ buyPrice: itemForm.buyPrice, unit: itemForm.unit }, itemForm.packing1);
                      return (
                        <div className="bg-card p-2 rounded-lg border border-border space-y-1">
                          <span className="text-[9px] tabular-nums font-bold text-primary uppercase block">Pack 1</span>
                          <input
                            type="text"
                            placeholder="e.g. 50kg Sack"
                            value={itemForm.packing1 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, packing1: e.target.value }))}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                          />
                          <div className="flex items-center justify-between text-[10px] tabular-nums px-0.5">
                            <span className="text-muted-foreground">SPC Cost:</span>
                            <span className="font-bold text-foreground">MVR {fmtAmount(cost)}</span>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Price (MVR)"
                            value={itemForm.price1 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, price1: e.target.value }))}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                          />
                        </div>
                      );
                    })()}

                    {/* Pack 2 */}
                    {(() => {
                      const cost = getProductRecordedBuyPrice({ buyPrice: itemForm.buyPrice, unit: itemForm.unit }, itemForm.packing2);
                      return (
                        <div className="bg-card p-2 rounded-lg border border-border space-y-1">
                          <span className="text-[9px] tabular-nums font-bold text-primary uppercase block">Pack 2</span>
                          <input
                            type="text"
                            placeholder="e.g. 25kg Bag"
                            value={itemForm.packing2 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, packing2: e.target.value }))}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                          />
                          <div className="flex items-center justify-between text-[10px] tabular-nums px-0.5">
                            <span className="text-muted-foreground">SPC Cost:</span>
                            <span className="font-bold text-foreground">MVR {fmtAmount(cost)}</span>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Price (MVR)"
                            value={itemForm.price2 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, price2: e.target.value }))}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                          />
                        </div>
                      );
                    })()}

                    {/* Pack 3 */}
                    {(() => {
                      const cost = getProductRecordedBuyPrice({ buyPrice: itemForm.buyPrice, unit: itemForm.unit }, itemForm.packing3);
                      return (
                        <div className="bg-card p-2 rounded-lg border border-border space-y-1">
                          <span className="text-[9px] tabular-nums font-bold text-primary uppercase block">Pack 3</span>
                          <input
                            type="text"
                            placeholder="e.g. 10kg Box"
                            value={itemForm.packing3 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, packing3: e.target.value }))}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                          />
                          <div className="flex items-center justify-between text-[10px] tabular-nums px-0.5">
                            <span className="text-muted-foreground">SPC Cost:</span>
                            <span className="font-bold text-foreground">MVR {fmtAmount(cost)}</span>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Price (MVR)"
                            value={itemForm.price3 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, price3: e.target.value }))}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                          />
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              {activeAction === "delete" ? (
                <button
                  type="button"
                  onClick={handleDeleteRecord}
                  disabled={!selectedId}
                  className="w-full py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white tabular-nums text-xs font-bold rounded-lg transition-all cursor-pointer"
                >
                  CONFIRM DELETE PRODUCT
                </button>
              ) : activeAction !== "display" && (
                <button
                  type="submit"
                  className="w-full py-2 bg-primary hover:bg-primary/90 text-white tabular-nums text-xs font-black rounded-lg shadow flex items-center justify-center gap-2 transition-all transform active:scale-95 cursor-pointer"
                >
                  <PlusCircle size={15} /> {activeAction === "edit" ? "SAVE PRODUCT EDITS" : "REGISTER INVENTORY ITEM"} <span className="text-[9px] opacity-90 tabular-nums bg-purple-800 px-1.5 py-0.2 rounded text-white">[PRESS ENTER]</span>
                </button>
              )}
            </form>

            {/* QUADRANT 3 (Bottom Left 35% width, 45% height - 4 cols) */}
            <div className="col-span-4 bg-card border border-border p-2.5 rounded-lg flex flex-col justify-between space-y-2 shadow-sm">
              <div className="space-y-1.5">
                <div className="border-b border-border pb-1 flex items-center justify-between">
                  <span className="text-[11px] tabular-nums font-extrabold text-foreground flex items-center gap-1.5">
                    Q3: CATALOG METRICS HUD
                  </span>
                  <span className="text-[9px] tabular-nums text-primary font-bold bg-primary/10 px-1.5 py-0.2 rounded">LIVE</span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                  <div className="p-2 bg-secondary/30 rounded-lg border border-border">
                    <div className="text-[9px] text-muted-foreground uppercase font-bold">TOTAL ITEMS</div>
                    <div className="text-base font-black text-foreground">{products.length}</div>
                  </div>
                  <div className="p-2 bg-secondary/30 rounded-lg border border-border">
                    <div className="text-[9px] text-muted-foreground uppercase font-bold">CATEGORIES</div>
                    <div className="text-base font-black text-primary">{Array.from(new Set(products.map(p => p.category))).length}</div>
                  </div>
                </div>

                <div className="p-2 bg-primary/10 border border-primary/25 rounded-lg text-xs tabular-nums text-primary font-bold flex items-center justify-between">
                  <span>AVG ITEM BUY COST:</span>
                  <span>MVR {products.length ? fmtAmount(products.reduce((acc, p) => acc + (p.buyPrice || 0), 0) / products.length) : "0.00"}</span>
                </div>
              </div>

              <div className="text-[9px] tabular-nums text-muted-foreground text-center">
                Q3 High-Density Inventory Analytics HUD
              </div>
            </div>

            {/* QUADRANT 4 (Bottom Right 65% width, 45% height - 8 cols) */}
            <div className="col-span-8 border border-border rounded-lg bg-card overflow-hidden flex flex-col min-h-0 shadow-sm">
              <div className="px-3 py-1.5 bg-secondary/40 border-b border-border flex items-center justify-between flex-shrink-0 gap-2">
                <div className="flex items-center gap-1.5 shrink-0">
                  <Tag size={14} className="text-primary" />
                  <span className="text-[10px] tabular-nums font-black text-foreground">
                    Q4: LIVE DATA FEED ({products.length})
                  </span>
                </div>

                <div className="w-44">
                  <input
                    type="text"
                    value={itemSearchQuery}
                    onChange={e => setItemSearchQuery(e.target.value)}
                    placeholder="Search item..."
                    className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-1 focus:ring-primary/30"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-auto p-1">
                <table className="w-full text-left tabular-nums text-xs border-collapse">
                  <thead className="bg-secondary/50 text-muted-foreground text-[9px] uppercase border-b border-border sticky top-0 z-10">
                    <tr>
                      <th className="py-1 px-2 font-black">ITEM NAME</th>
                      <th className="py-1 px-2 font-black">CATEGORY</th>
                      <th className="py-1 px-2 font-black">UNIT</th>
                      <th className="py-1 px-2 font-black text-right">COST</th>
                      <th className="py-1 px-2 font-black text-right">SELL</th>
                      <th className="py-1 px-2 font-black text-right">GST %</th>
                      <th className="py-1 px-1 text-center font-black">ACT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 text-foreground">
                    {products
                      .filter(p => !itemSearchQuery || p.name.toLowerCase().includes(itemSearchQuery.toLowerCase()) || p.category.toLowerCase().includes(itemSearchQuery.toLowerCase()))
                      .map(p => (
                        <tr key={p.id} className="hover:bg-secondary/20 transition-colors">
                          <td className="py-1.5 px-2 font-bold text-foreground">{p.name}</td>
                          <td className="py-1.5 px-2 text-primary font-semibold">{p.category}</td>
                          <td className="py-1.5 px-2 text-muted-foreground">{p.unit}</td>
                          <td className="py-1.5 px-2 text-right text-muted-foreground font-bold">MVR {fmtAmount(p.buyPrice)}</td>
                          <td className="py-1.5 px-2 text-right font-bold text-primary">MVR {fmtAmount(p.sellPrice)}</td>
                          <td className="py-1.5 px-2 text-right font-bold text-primary">{p.gstPercent ?? 0}%</td>
                          <td className="py-1.5 px-1 text-center">
                            {onDeleteProduct && (
                              <button
                                type="button"
                                onClick={() => onDeleteProduct(p.id)}
                                className="text-red-500 hover:text-red-700 p-0.5 hover:bg-red-500/10 rounded transition-all"
                                title="Delete Product"
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>

          </div>

        </div>
      ) : effectiveSubPage === "master-inventory-items" && itemsUiMode === "ui_3" ? (
        <div className="min-h-0 lg:h-[calc(100dvh-6.5rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-md p-3 gap-2.5 font-sans text-foreground relative">
          
          {/* Header Bar with Title, Action Modes & UI Switcher */}
          <div className="bg-secondary/30 border border-border p-2 rounded-lg flex flex-wrap items-center justify-between gap-2 flex-shrink-0 shadow-sm">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={16} className="text-primary animate-pulse" />
              <span className="text-xs tabular-nums font-black text-foreground">
                MASTER INVENTORY 3-COLUMN EXECUTIVE COCKPIT (UI 3)
              </span>
            </div>

            {/* ACTION MODE CONTROLS */}
            <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border">
              {[
                { id: "create", label: "CREATE", color: "text-blue-500 bg-blue-500/10 hover:bg-blue-500/20" },
                { id: "edit", label: "EDIT", color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20" },
                { id: "delete", label: "DELETE", color: "text-red-500 bg-red-500/10 hover:bg-red-500/20" },
                { id: "display", label: "DISPLAY", color: "text-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/20" }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setActiveAction(opt.id as any);
                    if (opt.id === "create") {
                      setSelectedId("");
                      setItemForm({ name: "", category: availableCategoryNames[0] || "", unit: "kg", packingType: "", buyPrice: 0, sellPrice: 0 });
                    }
                  }}
                  className={`py-0.5 px-2 rounded text-xs tabular-nums font-bold transition-all border ${opt.color} ${
                    activeAction === opt.id ? "ring-2 ring-primary/30 border-primary/25 shadow font-black" : "border-border/60"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 3-Column Workstation Grid: Col 1 (30%) + Col 2 (35%) + Col 3 (35%) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 flex-1 min-h-0 overflow-hidden">
            
            {/* COL 1: Product Identification & Costing (30% - 4 cols) */}
            <div className="md:col-span-4 bg-secondary/15 border border-border p-3.5 rounded-lg flex flex-col justify-between overflow-y-auto space-y-3 shadow-sm">
              <div className="space-y-3">
                <div className="border-b border-border pb-1.5 flex items-center justify-between">
                  <span className="text-xs tabular-nums font-extrabold text-foreground flex items-center gap-1.5">
                    <User size={14} className="text-primary" /> ITEM SPECIFICATIONS
                  </span>
                  <span className="text-[9px] tabular-nums text-muted-foreground bg-secondary px-1.5 py-0.5 rounded border border-border">[ENTER = NEXT]</span>
                </div>

                {/* Dropdown Selector when in Edit, Delete, or Display Mode */}
                {activeAction !== "create" && (
                  <div className="bg-card border border-border p-2.5 rounded-lg space-y-1">
                    <label className="block text-[10px] tabular-nums text-primary uppercase font-black">
                      SELECT ITEM TO {activeAction.toUpperCase()}
                    </label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                    >
                      <option value="">-- Select Product Item --</option>
                      {products.map(p => (
                        <option key={p.id} value={p.id}>{p.name} ({p.category})</option>
                      ))}
                    </Select>
                  </div>
                )}

                {activeAction === "display" ? (
                  (() => {
                    const item = products.find(x => x.id === selectedId);
                    return item ? (
                      <div className="p-3 bg-card border border-border rounded-lg space-y-2 text-xs tabular-nums">
                        <div className="font-bold text-foreground border-b border-border pb-1 text-sm flex items-center justify-between">
                          <span>{item.name}</span>
                          <span className="text-[10px] text-primary font-bold">{item.category}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div><span className="text-muted-foreground">UNIT:</span> <span className="font-bold">{item.unit}</span></div>
                          <div><span className="text-muted-foreground">BUY COST:</span> <span className="font-bold">MVR {fmtAmount(item.buyPrice)}</span></div>
                          <div><span className="text-muted-foreground">SELL RATE:</span> <span className="font-bold text-primary">MVR {fmtAmount(item.sellPrice)}</span></div>
                          <div><span className="text-muted-foreground">PACKING:</span> <span className="font-bold">{item.packingType || "Standard"}</span></div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 text-center text-muted-foreground text-xs tabular-nums">Select an item above to display full specifications.</div>
                    );
                  })()
                ) : (
                  <>
                    {/* Product Name */}
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Product Catalog Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Cardamom Bold 8mm"
                        value={itemForm.name}
                        onChange={e => setItemForm(prev => ({ ...prev, name: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                      />
                    </div>

                    {/* Category Group */}
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Category Group</label>
                      <InlineTypeaheadSelect
                        value={itemForm.category}
                        options={availableCategoryNames}
                        onChange={val => setItemForm(prev => ({ ...prev, category: val }))}
                        placeholder="Type letter (e.g. D)..."
                        emptyPlaceholder="-- No Categories (Create in Categories Master) --"
                        ariaLabel="Category Group"
                        className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/30"
                      />
                    </div>

                    {/* Billing Unit */}
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Billing Unit</label>
                      <Select
                        value={itemForm.unit}
                        onChange={e => setItemForm(prev => ({ ...prev, unit: e.target.value }))}
                        className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold"
                      >
                        {units.map(u => (
                          <option key={u.id} value={u.shortName}>{u.shortName} ({u.fullName})</option>
                        ))}
                      </Select>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Standard Purchase Cost</label>
                        <input
                          type="number"
                          required
                          placeholder="Purchase cost..."
                          value={itemForm.buyPrice || ""}
                          onChange={e => setItemForm(prev => ({ ...prev, buyPrice: parseFloat(e.target.value) || 0 }))}
                          className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">GST Rate (%)</label>
                        <Select
                          value={itemForm.gstPercent ?? 0}
                          onChange={e => setItemForm(prev => ({ ...prev, gstPercent: parseFloat(e.target.value) || 0 }))}
                          className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                        >
                          <option value="0">0% (GST Free)</option>
                          <option value="5">5% GST</option>
                          <option value="8">8% GST</option>
                          <option value="12">12% GST</option>
                          <option value="18">18% GST</option>
                          <option value="28">28% GST</option>
                        </Select>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="p-2 bg-secondary/40 border border-border rounded-lg text-[10px] tabular-nums text-muted-foreground text-center">
                3-Column Executive Matrix Terminal
              </div>
            </div>

            {/* COL 2: 3 Packing Types & 3 Individual Selling Prices + Action Button (35% - 4 cols) */}
            <form onSubmit={handleActionSubmit} onKeyDown={handleFormKeyDown} className="md:col-span-4 bg-secondary/15 border border-border p-3.5 rounded-lg flex flex-col justify-between overflow-y-auto space-y-3 shadow-sm">
              <div className="space-y-3">
                <div className="border-b border-border pb-1.5 flex items-center justify-between">
                  <span className="text-xs tabular-nums font-extrabold text-foreground flex items-center gap-1.5">
                    <SlidersHorizontal size={14} className="text-primary" /> PACKING & SELLING PRICES
                  </span>
                  <span className="text-[9px] tabular-nums text-muted-foreground bg-secondary px-1.5 py-0.5 rounded border border-border">[ENTER = NEXT]</span>
                </div>

                {activeAction === "delete" ? (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg space-y-2 text-xs tabular-nums text-center">
                    <span className="font-bold text-red-600 block">Delete Item Confirmation</span>
                    <span className="text-[11px] text-muted-foreground block">Select item in left panel and click delete below.</span>
                  </div>
                ) : (
                  <div className="space-y-2 text-xs">
                    {/* Pack 1 */}
                    {(() => {
                      const cost = getProductRecordedBuyPrice({ buyPrice: itemForm.buyPrice, unit: itemForm.unit }, itemForm.packing1);
                      return (
                        <div className="bg-card p-2.5 rounded-lg border border-border space-y-1.5">
                          <span className="text-[10px] tabular-nums font-bold text-primary uppercase block">Packing Option 1</span>
                          <input
                            type="text"
                            placeholder="Pack 1 (e.g. 50kg Sack)"
                            value={itemForm.packing1 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, packing1: e.target.value }))}
                            className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                          />
                          <div className="flex items-center justify-between text-[10px] tabular-nums px-0.5">
                            <span className="text-muted-foreground">SPC Cost:</span>
                            <span className="font-bold text-foreground">MVR {fmtAmount(cost)}</span>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Price 1 (MVR)"
                            value={itemForm.price1 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, price1: e.target.value }))}
                            className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                          />
                        </div>
                      );
                    })()}

                    {/* Pack 2 */}
                    {(() => {
                      const cost = getProductRecordedBuyPrice({ buyPrice: itemForm.buyPrice, unit: itemForm.unit }, itemForm.packing2);
                      return (
                        <div className="bg-card p-2.5 rounded-lg border border-border space-y-1.5">
                          <span className="text-[10px] tabular-nums font-bold text-primary uppercase block">Packing Option 2</span>
                          <input
                            type="text"
                            placeholder="Pack 2 (e.g. 25kg Bag)"
                            value={itemForm.packing2 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, packing2: e.target.value }))}
                            className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                          />
                          <div className="flex items-center justify-between text-[10px] tabular-nums px-0.5">
                            <span className="text-muted-foreground">SPC Cost:</span>
                            <span className="font-bold text-foreground">MVR {fmtAmount(cost)}</span>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Price 2 (MVR)"
                            value={itemForm.price2 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, price2: e.target.value }))}
                            className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                          />
                        </div>
                      );
                    })()}

                    {/* Pack 3 */}
                    {(() => {
                      const cost = getProductRecordedBuyPrice({ buyPrice: itemForm.buyPrice, unit: itemForm.unit }, itemForm.packing3);
                      return (
                        <div className="bg-card p-2.5 rounded-lg border border-border space-y-1.5">
                          <span className="text-[10px] tabular-nums font-bold text-primary uppercase block">Packing Option 3</span>
                          <input
                            type="text"
                            placeholder="Pack 3 (e.g. 10kg Box)"
                            value={itemForm.packing3 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, packing3: e.target.value }))}
                            className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                          />
                          <div className="flex items-center justify-between text-[10px] tabular-nums px-0.5">
                            <span className="text-muted-foreground">SPC Cost:</span>
                            <span className="font-bold text-foreground">MVR {fmtAmount(cost)}</span>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Price 3 (MVR)"
                            value={itemForm.price3 || ""}
                            onChange={e => setItemForm(prev => ({ ...prev, price3: e.target.value }))}
                            className="w-full px-2.5 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                          />
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              {activeAction === "delete" ? (
                <button
                  type="button"
                  onClick={handleDeleteRecord}
                  disabled={!selectedId}
                  className="w-full py-2.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white tabular-nums text-xs font-bold rounded-lg shadow-md transition-all cursor-pointer mt-2"
                >
                  CONFIRM DELETE PRODUCT
                </button>
              ) : activeAction !== "display" && (
                <button
                  type="submit"
                  className="w-full py-2.5 bg-primary hover:bg-primary/90 text-white tabular-nums text-xs font-black rounded-lg shadow-md flex items-center justify-center gap-2 transition-all transform active:scale-95 cursor-pointer mt-2"
                >
                  <PlusCircle size={16} /> {activeAction === "edit" ? "SAVE PRODUCT CHANGES" : "REGISTER INVENTORY ITEM"} <span className="text-[9px] opacity-90 tabular-nums bg-primary/80 px-1.5 py-0.5 rounded text-white">[PRESS ENTER]</span>
                </button>
              )}
            </form>

            {/* COL 3: Live Inventory Catalog Table Panel (35% - 4 cols) */}
            <div className="md:col-span-4 border border-border rounded-lg bg-card overflow-hidden flex flex-col min-h-0 shadow-sm">
              <div className="px-3.5 py-2.5 bg-secondary/40 border-b border-border flex items-center justify-between flex-shrink-0 gap-2">
                <div className="flex items-center gap-1.5 shrink-0">
                  <Tag size={15} className="text-primary" />
                  <span className="text-[11px] tabular-nums font-black text-foreground">
                    CATALOG ({products.length})
                  </span>
                </div>

                <div className="flex-1 max-w-[160px]">
                  <input
                    type="text"
                    value={itemSearchQuery}
                    onChange={e => setItemSearchQuery(e.target.value)}
                    placeholder="Search..."
                    className="w-full px-2 py-1 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-1 focus:ring-primary/30"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-1.5">
                <table className="w-full text-left tabular-nums text-xs border-collapse">
                  <thead className="bg-secondary/50 text-muted-foreground text-[10px] uppercase border-b border-border sticky top-0 z-10">
                    <tr>
                      <th className="py-2 px-2 font-black">ITEM NAME</th>
                      <th className="py-2 px-2 font-black text-right">COST</th>
                      <th className="py-2 px-2 font-black text-right">SELL</th>
                      <th className="py-2 px-2 font-black text-right">GST %</th>
                      <th className="py-2 px-1 text-center font-black">ACT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 text-foreground">
                    {products
                      .filter(p => !itemSearchQuery || p.name.toLowerCase().includes(itemSearchQuery.toLowerCase()) || p.category.toLowerCase().includes(itemSearchQuery.toLowerCase()))
                      .map(p => (
                        <tr key={p.id} className="hover:bg-secondary/20 transition-colors">
                          <td className="py-2 px-2 font-bold text-foreground">
                            <div>{p.name}</div>
                            <div className="text-[9px] text-primary font-semibold">{p.category} ({p.unit})</div>
                          </td>
                          <td className="py-2 px-2 text-right text-muted-foreground font-bold">MVR {fmtAmount(p.buyPrice)}</td>
                          <td className="py-2 px-2 text-right font-bold text-primary">MVR {fmtAmount(p.sellPrice)}</td>
                          <td className="py-2 px-2 text-right font-bold text-primary">{p.gstPercent ?? 0}%</td>
                          <td className="py-2 px-1 text-center">
                            {onDeleteProduct && (
                              <button
                                type="button"
                                onClick={() => onDeleteProduct(p.id)}
                                className="text-red-500 hover:text-red-700 p-1 hover:bg-red-500/10 rounded transition-all"
                                title="Delete Product"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>

          </div>

        </div>
      ) : effectiveSubPage === "master-inventory-items" && itemsUiMode === "ui_2" ? (
        <div className="min-h-0 lg:h-[calc(100dvh-6.5rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-md p-3 gap-2.5 font-sans text-foreground relative">
          
          {/* Header Bar with Title & UI Switcher */}
          <div className="bg-secondary/40 border border-border p-2 rounded-lg flex items-center justify-between gap-3 flex-shrink-0 shadow-sm">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={16} className="text-primary animate-pulse" />
              <span className="text-xs tabular-nums font-black text-foreground">
                MASTER INVENTORY CATALOG & PRICES (UI 2 COMPACT WORKSTATION)
              </span>
            </div>
          </div>

          {/* 2-Column Split Workstation: Left Item Form (40%) + Right Catalog Table (60%) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 flex-1 min-h-0 overflow-hidden">
            
            {/* Left Form Panel (40% - 5 cols) */}
            <form onSubmit={handleActionSubmit} onKeyDown={handleFormKeyDown} className="md:col-span-5 bg-secondary/15 border border-border p-3.5 rounded-lg flex flex-col justify-between overflow-y-auto space-y-3 shadow-sm">
              <div className="space-y-3">
                
                {/* CREATE - EDIT - DELETE - DISPLAY Controls for UI 2 */}
                <div className="space-y-1.5 border-b border-border pb-2.5">
                  <span className="text-[10px] tabular-nums text-muted-foreground font-bold block">ACTION MODE</span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {[
                      { id: "create", label: "CREATE", color: "text-blue-500 bg-blue-500/10 hover:bg-blue-500/20" },
                      { id: "edit", label: "EDIT", color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20" },
                      { id: "delete", label: "DELETE", color: "text-red-500 bg-red-500/10 hover:bg-red-500/20" },
                      { id: "display", label: "DISPLAY", color: "text-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/20" }
                    ].map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setActiveAction(opt.id as any);
                          if (opt.id === "create") {
                            setSelectedId("");
                            setItemForm({ name: "", category: availableCategoryNames[0] || "", unit: "kg", packingType: "", buyPrice: 0, sellPrice: 0 });
                          }
                        }}
                        className={`py-1.5 px-2 rounded-lg text-xs tabular-nums font-bold transition-all border ${opt.color} ${
                          activeAction === opt.id ? "ring-2 ring-primary/30 border-primary/25 shadow font-black" : "border-border/60"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Dropdown Selector when in Edit, Delete, or Display Mode */}
                {activeAction !== "create" && (
                  <div className="bg-card border border-border p-2.5 rounded-lg space-y-1">
                    <label className="block text-[10px] tabular-nums text-primary uppercase font-black">
                      SELECT ITEM TO {activeAction.toUpperCase()}
                    </label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
                    >
                      <option value="">-- Select Product Item --</option>
                      {products.map(p => (
                        <option key={p.id} value={p.id}>{p.name} ({p.category})</option>
                      ))}
                    </Select>
                  </div>
                )}

                {/* DISPLAY MODE 360 SPECS CARD */}
                {activeAction === "display" ? (
                  (() => {
                    const item = products.find(x => x.id === selectedId);
                    return item ? (
                      <div className="p-3 bg-card border border-border rounded-lg space-y-2 text-xs tabular-nums">
                        <div className="font-bold text-foreground border-b border-border pb-1 text-sm flex items-center justify-between">
                          <span>{item.name}</span>
                          <span className="text-[10px] text-primary font-bold">{item.category}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div><span className="text-muted-foreground">UNIT:</span> <span className="font-bold">{item.unit}</span></div>
                          <div><span className="text-muted-foreground">BUY COST:</span> <span className="font-bold">MVR {fmtAmount(item.buyPrice)}</span></div>
                          <div><span className="text-muted-foreground">SELL RATE:</span> <span className="font-bold text-primary">MVR {fmtAmount(item.sellPrice)}</span></div>
                          <div><span className="text-muted-foreground">PACKING:</span> <span className="font-bold">{item.packingType || "Standard"}</span></div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 text-center text-muted-foreground text-xs tabular-nums">Select an item above to display full specifications.</div>
                    );
                  })()
                ) : activeAction === "delete" ? (
                  <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg space-y-2 text-xs tabular-nums text-center">
                    <span className="font-bold text-red-600 block">Delete Item Confirmation</span>
                    <span className="text-[11px] text-muted-foreground block">Select item above and click delete to permanently remove from catalog.</span>
                    <button
                      type="button"
                      onClick={handleDeleteRecord}
                      disabled={!selectedId}
                      className="w-full py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white tabular-nums text-xs font-bold rounded-lg transition-all"
                    >
                      CONFIRM DELETE PRODUCT
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-xs tabular-nums font-extrabold text-foreground flex items-center gap-1.5">
                        <PlusCircle size={14} className="text-primary" /> {activeAction === "edit" ? "EDIT ITEM SPECIFICATIONS" : "REGISTER NEW INVENTORY ITEM"}
                      </span>
                      <span className="text-[9px] tabular-nums text-muted-foreground bg-secondary px-1.5 py-0.5 rounded border border-border">[ENTER = NEXT]</span>
                    </div>

                {/* Product Name */}
                <div>
                  <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Product Catalog Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Cardamom Bold 8mm"
                    value={itemForm.name}
                    onChange={e => setItemForm(prev => ({ ...prev, name: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>

                {/* Category & Billing Unit */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Category Group</label>
                    <InlineTypeaheadSelect
                      value={itemForm.category}
                      options={availableCategoryNames}
                      onChange={val => setItemForm(prev => ({ ...prev, category: val }))}
                      placeholder="Type letter (e.g. D)..."
                      emptyPlaceholder="-- No Categories (Create in Categories Master) --"
                      ariaLabel="Category Group"
                      className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/30"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Billing Unit</label>
                    <Select
                      value={itemForm.unit}
                      onChange={e => setItemForm(prev => ({ ...prev, unit: e.target.value }))}
                      className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold"
                    >
                      {units.map(u => (
                        <option key={u.id} value={u.shortName}>{u.shortName} ({u.fullName})</option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Standard Purchase Cost</label>
                    <input
                      type="number"
                      required
                      placeholder="Purchase cost..."
                      value={itemForm.buyPrice || ""}
                      onChange={e => setItemForm(prev => ({ ...prev, buyPrice: parseFloat(e.target.value) || 0 }))}
                      className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">GST Rate (%)</label>
                    <Select
                      value={itemForm.gstPercent ?? 0}
                      onChange={e => setItemForm(prev => ({ ...prev, gstPercent: parseFloat(e.target.value) || 0 }))}
                      className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                    >
                      <option value="0">0% (GST Free)</option>
                      <option value="5">5% GST</option>
                      <option value="8">8% GST</option>
                      <option value="12">12% GST</option>
                      <option value="18">18% GST</option>
                      <option value="28">28% GST</option>
                    </Select>
                  </div>
                </div>

                {/* 3 Packing Types & 3 Selling Prices */}
                <div className="border border-border bg-card p-3 rounded-lg space-y-2.5">
                  <span className="text-[10px] tabular-nums font-bold text-foreground block border-b border-border pb-1">
                    3 Packing Types & 3 Individual Selling Prices
                  </span>

                  <div className="space-y-2 text-xs">
                    {/* Pack 1 */}
                    <div className="grid grid-cols-2 gap-2 bg-secondary/20 p-2 rounded-lg border border-border">
                      <input
                        type="text"
                        placeholder="Pack 1 (e.g. 50kg Sack)"
                        value={itemForm.packing1 || ""}
                        onChange={e => setItemForm(prev => ({ ...prev, packing1: e.target.value }))}
                        className="px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Price 1 (MVR)"
                        value={itemForm.price1 || ""}
                        onChange={e => setItemForm(prev => ({ ...prev, price1: e.target.value }))}
                        className="px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                      />
                    </div>

                    {/* Pack 2 */}
                    <div className="grid grid-cols-2 gap-2 bg-secondary/20 p-2 rounded-lg border border-border">
                      <input
                        type="text"
                        placeholder="Pack 2 (e.g. 25kg Bag)"
                        value={itemForm.packing2 || ""}
                        onChange={e => setItemForm(prev => ({ ...prev, packing2: e.target.value }))}
                        className="px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Price 2 (MVR)"
                        value={itemForm.price2 || ""}
                        onChange={e => setItemForm(prev => ({ ...prev, price2: e.target.value }))}
                        className="px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                      />
                    </div>

                    {/* Pack 3 */}
                    <div className="grid grid-cols-2 gap-2 bg-secondary/20 p-2 rounded-lg border border-border">
                      <input
                        type="text"
                        placeholder="Pack 3 (e.g. 10kg Box)"
                        value={itemForm.packing3 || ""}
                        onChange={e => setItemForm(prev => ({ ...prev, packing3: e.target.value }))}
                        className="px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Price 3 (MVR)"
                        value={itemForm.price3 || ""}
                        onChange={e => setItemForm(prev => ({ ...prev, price3: e.target.value }))}
                        className="px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                      />
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

              {activeAction !== "display" && activeAction !== "delete" && (
                <button
                  type="submit"
                  className="w-full py-2.5 bg-primary hover:bg-primary/90 text-white tabular-nums text-xs font-black rounded-lg shadow-md flex items-center justify-center gap-2 transition-all transform active:scale-95 cursor-pointer mt-2"
                >
                  <PlusCircle size={16} /> {activeAction === "edit" ? "SAVE PRODUCT CHANGES" : "REGISTER INVENTORY ITEM"} <span className="text-[9px] opacity-90 tabular-nums bg-primary/80 px-1.5 py-0.5 rounded text-white">[PRESS ENTER]</span>
                </button>
              )}
            </form>

            {/* Right Live Catalog Table Panel (60% - 7 cols) */}
            <div className="md:col-span-7 border border-border rounded-lg bg-card overflow-hidden flex flex-col min-h-0 shadow-sm">
              <div className="px-3 sm:px-4 py-2.5 bg-secondary/40 border-b border-border flex flex-wrap items-center justify-between flex-shrink-0 gap-2 sm:gap-3">
                <div className="flex items-center gap-2 shrink-0">
                  <Tag size={16} className="text-primary" />
                  <span className="text-xs tabular-nums font-black text-foreground">
                    LIVE INVENTORY CATALOG ({products.length} ITEMS)
                  </span>
                </div>

                <div className="w-full sm:w-56 min-w-0">
                  <input
                    type="text"
                    value={itemSearchQuery}
                    onChange={e => setItemSearchQuery(e.target.value)}
                    placeholder="Search catalog item..."
                    className="w-full px-2.5 py-1 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-1 focus:ring-primary/30"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-auto overscroll-x-contain p-1.5">
                <table className="w-full text-left tabular-nums text-xs border-collapse">
                  <thead className="bg-secondary/50 text-muted-foreground text-[10px] uppercase border-b border-border sticky top-0 z-10">
                    <tr>
                      <th className="py-2 px-3 font-black">ITEM NAME</th>
                      <th className="py-2 px-2 font-black">CATEGORY</th>
                      <th className="py-2 px-2 font-black">UNIT</th>
                      <th className="py-2 px-2 font-black">PACKING & PRICES</th>
                      <th className="py-2 px-3 text-right font-black">COST (MVR)</th>
                      <th className="py-2 px-3 text-right font-black">SELL RATE (MVR)</th>
                      <th className="py-2 px-3 text-right font-black">GST %</th>
                      <th className="py-2 px-2 text-center font-black">ACTION</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 text-foreground">
                    {products
                      .filter(p => !itemSearchQuery || p.name.toLowerCase().includes(itemSearchQuery.toLowerCase()) || p.category.toLowerCase().includes(itemSearchQuery.toLowerCase()))
                      .map(p => (
                        <tr key={p.id} className="hover:bg-secondary/20 transition-colors">
                          <td className="py-2 px-3 font-bold text-foreground">{p.name}</td>
                          <td className="py-2 px-2 text-primary font-semibold">{p.category}</td>
                          <td className="py-2 px-2 text-muted-foreground">{p.unit}</td>
                          <td className="py-2 px-2 font-semibold">
                            {p.packingTypes && p.packingTypes.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {p.packingTypes.map((pt, idx) => {
                                  const priceVal = (p as any).packingPrices?.[pt];
                                  return (
                                    <span key={idx} className="px-1.5 py-0.5 rounded text-[9px] tabular-nums font-bold bg-primary/10 text-primary border border-primary/25">
                                      {pt} {priceVal ? `(MVR ${fmtAmount(priceVal)})` : ""}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-muted-foreground italic text-[10px]">Standard ({p.unit})</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right text-muted-foreground font-bold">MVR {fmtAmount(p.buyPrice)}</td>
                          <td className="py-2 px-3 text-right font-bold text-primary">MVR {fmtAmount(p.sellPrice)}</td>
                          <td className="py-2 px-3 text-right font-bold text-primary">{p.gstPercent ?? 0}%</td>
                          <td className="py-2 px-2 text-center">
                            {onDeleteProduct && (
                              <button
                                type="button"
                                onClick={() => onDeleteProduct(p.id)}
                                className="text-red-500 hover:text-red-700 p-1 hover:bg-red-500/10 rounded transition-all"
                                title="Delete Product"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>

          </div>

        </div>
      ) : null}

      {effectiveSubPage === "master-users-creation" && (
        <div className="bg-card border border-border rounded-lg shadow-sm p-4 space-y-3">
          {/* Header Banner */}
          <div className="flex items-center justify-between border-b border-border pb-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={16} className="text-primary animate-pulse" />
              <span className="text-[10px] tabular-nums font-bold text-foreground">
                Create Employee Registration Sheet (No Scroll Layout)
              </span>
            </div>
            <span className="text-[9px] tabular-nums font-bold bg-secondary/50 px-2 py-0.5 rounded border border-border text-muted-foreground">
              28 SPECIFICATIONS
            </span>
          </div>

          <form onSubmit={handleActionSubmit} onKeyDown={handleFormKeyDown} className="space-y-3 text-left">
            {/* The Compact Grid Sheet */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-x-3 gap-y-2">
              
              {/* Row 1: Bio & Credentials */}
              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Employee ID</label>
                <input
                  type="text"
                  placeholder="e.g. EMP-001 (Auto)"
                  value={userForm.employeeId}
                  onChange={e => setUserForm(prev => ({ ...prev, employeeId: e.target.value }))}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all tabular-nums font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Employee Name *</label>
                <input
                  type="text"
                  required
                  placeholder="Full Name"
                  data-first-field
                  value={userForm.employeeName}
                  onChange={e => setUserForm(prev => ({ ...prev, employeeName: e.target.value }))}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Date of Birth</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.dateOfBirth}
                  onChange={val => setUserForm(prev => ({ ...prev, dateOfBirth: val }))}
                  ariaLabel="Date of Birth"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Username</label>
                <input
                  type="text"
                  placeholder="Username (Auto)"
                  value={userForm.username}
                  onChange={e => setUserForm(prev => ({ ...prev, username: e.target.value.toLowerCase().replace(/\s+/g, "") }))}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all tabular-nums font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Password</label>
                <input
                  type="password"
                  placeholder="Password (Default 123)"
                  value={userForm.password}
                  onChange={e => setUserForm(prev => ({ ...prev, password: e.target.value }))}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all tabular-nums font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5 relative">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Role Assignment</label>
                <div className="flex gap-1">
                  <Select
                    value={userForm.role}
                    onChange={e => {
                      if (e.target.value === "ADD_NEW") {
                        setIsAddingRole(true);
                      } else {
                        setUserForm(prev => ({ ...prev, role: e.target.value }));
                        setIsAddingRole(false);
                      }
                    }}
                    className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all font-semibold"
                  >
                    <option value="">-- Select Role --</option>
                    {availableRoles.map(r => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                    <option value="ADD_NEW" className="text-blue-500 font-bold">+ Create Custom Role...</option>
                  </Select>
                </div>
                {isAddingRole && (
                  <div className="absolute left-2 top-[32px] right-2 bg-popover border border-border rounded p-1.5 shadow-lg z-30 space-y-1">
                    <div className="text-[8px] font-bold text-muted-foreground uppercase tabular-nums">Create New Role</div>
                    <input
                      type="text"
                      placeholder="e.g. Sales Executive"
                      value={newCustomRole}
                      onChange={e => setNewCustomRole(e.target.value)}
                      className="w-full px-1.5 py-0.5 border border-border rounded bg-input-background text-[10px] text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 font-semibold"
                    />
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const trimmed = newCustomRole.trim();
                          if (trimmed && !availableRoles.includes(trimmed)) {
                            setAvailableRoles(prev => [...prev, trimmed]);
                            setUserForm(prev => ({ ...prev, role: trimmed }));
                            setNewCustomRole("");
                            setIsAddingRole(false);
                          } else {
                            alert("Invalid or duplicate role name.");
                          }
                        }}
                        className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white text-[9px] font-bold rounded"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddingRole(false);
                          setNewCustomRole("");
                        }}
                        className="px-1.5 py-0.5 bg-secondary hover:bg-secondary/80 text-foreground text-[9px] font-semibold rounded"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Row 2: Timeline & Compensation */}
              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Date of Join</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.dateOfJoin}
                  onChange={val => setUserForm(prev => ({ ...prev, dateOfJoin: val }))}
                  ariaLabel="Date of Join"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Date of Rejoin</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.dateOfRejoin}
                  onChange={val => setUserForm(prev => ({ ...prev, dateOfRejoin: val }))}
                  ariaLabel="Date of Rejoin"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Basic Salary</label>
                <input
                  type="number"
                  placeholder="Basic Pay"
                  value={userForm.basicSalary || ""}
                  onChange={e => {
                    const val = parseFloat(e.target.value) || 0;
                    setUserForm(prev => ({ ...prev, basicSalary: val, totalSalary: val + prev.allowances + prev.overtime }));
                  }}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all tabular-nums font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Allowances</label>
                <input
                  type="number"
                  placeholder="Allowances"
                  value={userForm.allowances || ""}
                  onChange={e => {
                    const val = parseFloat(e.target.value) || 0;
                    setUserForm(prev => ({ ...prev, allowances: val, totalSalary: prev.basicSalary + val + prev.overtime }));
                  }}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all tabular-nums font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Overtime Pay</label>
                <input
                  type="number"
                  placeholder="Overtime"
                  value={userForm.overtime || ""}
                  onChange={e => {
                    const val = parseFloat(e.target.value) || 0;
                    setUserForm(prev => ({ ...prev, overtime: val, totalSalary: prev.basicSalary + prev.allowances + val }));
                  }}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all tabular-nums font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5 bg-primary/5 rounded px-1.5 py-0.5 border border-primary/25">
                <label className="block text-[7px] tabular-nums text-primary font-bold">Gross Calculated</label>
                <div className="text-xs tabular-nums font-bold text-primary pt-0.5">
                  MVR {(userForm.basicSalary + userForm.allowances + userForm.overtime).toLocaleString("en-US")}
                </div>
              </div>

              {/* Row 3: Passport & Work Permit */}
              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Passport Number</label>
                <input
                  type="text"
                  placeholder="Passport No."
                  value={userForm.passportNumber}
                  onChange={e => setUserForm(prev => ({ ...prev, passportNumber: e.target.value }))}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all tabular-nums font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Passport Issue</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.passportIssue}
                  onChange={val => setUserForm(prev => ({ ...prev, passportIssue: val }))}
                  ariaLabel="Passport Issue"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Passport Expiry</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.passportExpiry}
                  onChange={val => setUserForm(prev => ({ ...prev, passportExpiry: val }))}
                  ariaLabel="Passport Expiry"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Work Permit Number</label>
                <input
                  type="text"
                  placeholder="WP-XXXXXXXX"
                  value={userForm.workPermitNumber}
                  onChange={e => setUserForm(prev => ({ ...prev, workPermitNumber: e.target.value }))}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all tabular-nums font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Work Permit Issue</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.workPermitIssue}
                  onChange={val => setUserForm(prev => ({ ...prev, workPermitIssue: val }))}
                  ariaLabel="Work Permit Issue"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Work Permit Expiry</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.workPermitExpiry}
                  onChange={val => setUserForm(prev => ({ ...prev, workPermitExpiry: val }))}
                  ariaLabel="Work Permit Expiry"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all font-semibold"
                />
              </div>

              {/* Row 4: Visa & Insurance */}
              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Visa Number</label>
                <input
                  type="text"
                  placeholder="Visa No."
                  value={userForm.visaNumber}
                  onChange={e => setUserForm(prev => ({ ...prev, visaNumber: e.target.value }))}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all tabular-nums font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Visa Issue</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.visaIssue}
                  onChange={val => setUserForm(prev => ({ ...prev, visaIssue: val }))}
                  ariaLabel="Visa Issue"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Visa Expiry</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.visaExpiry}
                  onChange={val => setUserForm(prev => ({ ...prev, visaExpiry: val }))}
                  ariaLabel="Visa Expiry"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Insurance Number</label>
                <input
                  type="text"
                  placeholder="Policy No."
                  value={userForm.insuranceNumber}
                  onChange={e => setUserForm(prev => ({ ...prev, insuranceNumber: e.target.value }))}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all tabular-nums font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Insurance Issue</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.insuranceIssue}
                  onChange={val => setUserForm(prev => ({ ...prev, insuranceIssue: val }))}
                  ariaLabel="Insurance Issue"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Insurance Expiry</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.insuranceExpiry}
                  onChange={val => setUserForm(prev => ({ ...prev, insuranceExpiry: val }))}
                  ariaLabel="Insurance Expiry"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all font-semibold"
                />
              </div>

              {/* Row 5: Health & Scope */}
              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Health Card Number</label>
                <input
                  type="text"
                  placeholder="Medical ID No."
                  value={userForm.healthMedicalNumber}
                  onChange={e => setUserForm(prev => ({ ...prev, healthMedicalNumber: e.target.value }))}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-rose-500 transition-all tabular-nums font-semibold"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Health Card Issue</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.healthMedicalIssue}
                  onChange={val => setUserForm(prev => ({ ...prev, healthMedicalIssue: val }))}
                  ariaLabel="Health Card Issue"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-rose-500 transition-all"
                />
              </div>

              <div className="pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Health Card Expiry</label>
                <DDMMYYYYDateInput
                  allowClear
                  value={userForm.healthMedicalExpiry}
                  onChange={val => setUserForm(prev => ({ ...prev, healthMedicalExpiry: val }))}
                  ariaLabel="Health Card Expiry"
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-rose-500 transition-all font-semibold"
                />
              </div>

              <div className="lg:col-span-3 pl-2 space-y-0.5">
                <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Job Responsibilities & Scope</label>
                <input
                  type="text"
                  placeholder="Describe duties, departments, and specific permissions..."
                  value={userForm.responsibility}
                  onChange={e => setUserForm(prev => ({ ...prev, responsibility: e.target.value }))}
                  className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-rose-500 transition-all font-semibold"
                />
              </div>

            </div>

            {renderAccessValidityCard()}

            {/* Action Buttons */}
            <div className="flex justify-end gap-2 pt-2 border-t border-border/30">
              <button
                type="submit"
                data-entry-save
                onClick={(e) => handleActionSubmit(e)}
                className="px-6 py-2 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs tabular-nums font-bold transition-all shadow hover:scale-[1.01] active:scale-95 duration-200 cursor-pointer flex items-center gap-1.5"
              >
                <span>Create & Register Employee</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {effectiveSubPage === "master-users-status" && (
        <div className="bg-card border border-border rounded-lg shadow-sm p-4 space-y-3">
          <div className="text-[10px] tabular-nums text-muted-foreground font-bold border-b border-border pb-1.5">
            Employee Actions & Inspections
          </div>
          
          {/* Options selectors */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: "edit", label: "EDIT PROFILE", color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20" },
              { id: "delete", label: "DELETE PROFILE", color: "text-red-500 bg-red-500/5 hover:bg-red-500/10" },
              { id: "display", label: "DISPLAY PROFILE", color: "text-primary bg-primary/10 hover:bg-primary/20" }
            ].map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setActiveAction(opt.id as any);
                  setSelectedId("");
                }}
                className={`py-2 px-3 rounded-lg text-xs tabular-nums font-bold transition-all border border-border/60 ${opt.color} ${activeAction === opt.id ? "ring-2 ring-primary border-primary" : ""}`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Dynamic Action Forms Panel */}
          <div className="bg-secondary/10 border border-border/40 p-4 rounded-lg space-y-4">
            {/* Action Header Banner */}
            <div className="text-[10px] tabular-nums font-bold text-muted-foreground uppercase flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-primary" />
              Active Option: {activeAction.toUpperCase()}
            </div>

            {/* DISPLAY MODE PANEL */}
            {activeAction === "display" && (
              <div className="space-y-3 text-left">
                <label className="block text-[10px] tabular-nums text-muted-foreground uppercase">Select Employee to View</label>
                <Select
                  value={selectedId}
                  onChange={e => setSelectedId(e.target.value)}
                  className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                >
                  <option value="">-- Choose Employee to Inspect --</option>
                  {users.map(u => <option key={u.id} value={u.id}>{u.employeeId} - {u.employeeName}</option>)}
                </Select>

                {selectedId ? (
                  (() => {
                    const item = users.find(x => x.id === selectedId);
                    return item ? (
                      <div className="space-y-4 border border-border bg-card/60 p-4 rounded-lg relative overflow-hidden text-xs">
                        <div className="flex justify-between items-center border-b border-border pb-2">
                          <div>
                            <span className="text-[10px] tabular-nums text-muted-foreground uppercase">Employee ID:</span>
                            <div className="text-sm font-bold text-primary font-mono">{item.employeeId}</div>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] tabular-nums text-muted-foreground uppercase">System Role:</span>
                            <div className="font-bold text-foreground font-mono">{item.role}</div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {/* Personal & Info */}
                          <div className="space-y-1 bg-secondary/10 p-2.5 rounded-lg">
                            <div className="font-bold text-primary mb-1 text-[9px] tabular-nums border-b border-border/40">General Info</div>
                            <div><span className="text-muted-foreground">NAME:</span> <span className="font-bold text-foreground">{item.employeeName}</span></div>
                            <div><span className="text-muted-foreground">DATE OF BIRTH:</span> <span className="text-foreground">{formatDDMMYYYY(item.dateOfBirth) || "N/A"}</span></div>
                            <div><span className="text-muted-foreground">DATE OF JOIN:</span> <span className="text-foreground">{formatDDMMYYYY(item.dateOfJoin) || "N/A"}</span></div>
                            <div><span className="text-muted-foreground">DATE OF REJOIN:</span> <span className="text-foreground">{formatDDMMYYYY(item.dateOfRejoin) || "N/A"}</span></div>
                          </div>

                          {/* Credentials */}
                          <div className="space-y-1 bg-secondary/10 p-2.5 rounded-lg">
                            <div className="font-bold text-primary mb-1 text-[9px] tabular-nums border-b border-border/40">System Credentials</div>
                            <div><span className="text-muted-foreground">USER NAME:</span> <span className="font-mono text-foreground">@{item.username}</span></div>
                            <div><span className="text-muted-foreground">PASSWORD:</span> <span className="font-mono text-foreground">{item.password || "••••••••"}</span></div>
                            <div><span className="text-muted-foreground">RESPONSIBILITIES:</span> <span className="text-foreground block mt-0.5 max-h-[40px] overflow-y-auto">{item.responsibility || "None defined"}</span></div>
                          </div>

                          {/* Passport & Visa */}
                          <div className="space-y-1 bg-secondary/10 p-2.5 rounded-lg md:col-span-2">
                            <div className="font-bold text-primary mb-1 text-[9px] tabular-nums border-b border-border/40">Document Status</div>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
                              <div>
                                <div className="text-muted-foreground font-bold uppercase text-[9px]">Passport Details</div>
                                <div>No: <span className="font-mono font-bold text-foreground">{item.passportNumber || "N/A"}</span></div>
                                <div>Issue: <span className="text-foreground">{formatDDMMYYYY(item.passportIssue) || "N/A"}</span></div>
                                <div>Expiry: <span className="text-red-400 font-bold">{formatDDMMYYYY(item.passportExpiry) || "N/A"}</span></div>
                              </div>
                              <div>
                                <div className="text-muted-foreground font-bold uppercase text-[9px]">Work Permit Details</div>
                                <div>No: <span className="font-mono font-bold text-foreground">{item.workPermitNumber || "N/A"}</span></div>
                                <div>Issue: <span className="text-foreground">{formatDDMMYYYY(item.workPermitIssue) || "N/A"}</span></div>
                                <div>Expiry: <span className="text-red-400 font-bold">{formatDDMMYYYY(item.workPermitExpiry) || "N/A"}</span></div>
                              </div>
                              <div>
                                <div className="text-muted-foreground font-bold uppercase text-[9px]">Visa Details</div>
                                <div>No: <span className="font-mono font-bold text-foreground">{item.visaNumber || "N/A"}</span></div>
                                <div>Issue: <span className="text-foreground">{formatDDMMYYYY(item.visaIssue) || "N/A"}</span></div>
                                <div>Expiry: <span className="text-red-400 font-bold">{formatDDMMYYYY(item.visaExpiry) || "N/A"}</span></div>
                              </div>
                            </div>
                          </div>

                          {/* Insurance & Medical */}
                          <div className="space-y-1 bg-secondary/10 p-2.5 rounded-lg md:col-span-2">
                            <div className="font-bold text-primary mb-1 text-[9px] tabular-nums border-b border-border/40">Health & Insurance</div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                              <div>
                                <div className="text-muted-foreground font-bold uppercase text-[9px]">Insurance Details</div>
                                <div>No: <span className="font-mono font-bold text-foreground">{item.insuranceNumber || "N/A"}</span></div>
                                <div>Issue: <span className="text-foreground">{formatDDMMYYYY(item.insuranceIssue) || "N/A"}</span></div>
                                <div>Expiry: <span className="text-red-400 font-bold">{formatDDMMYYYY(item.insuranceExpiry) || "N/A"}</span></div>
                              </div>
                              <div>
                                <div className="text-muted-foreground font-bold uppercase text-[9px]">Health Medical Details</div>
                                <div>No: <span className="font-mono font-bold text-foreground">{item.healthMedicalNumber || "N/A"}</span></div>
                                <div>Issue: <span className="text-foreground">{formatDDMMYYYY(item.healthMedicalIssue) || "N/A"}</span></div>
                                <div>Expiry: <span className="text-red-400 font-bold">{formatDDMMYYYY(item.healthMedicalExpiry) || "N/A"}</span></div>
                              </div>
                            </div>
                          </div>

                          {/* Salary Info */}
                          <div className="space-y-1 bg-primary/5 border border-primary/25 p-2.5 rounded-lg md:col-span-2">
                            <div className="font-bold text-primary mb-1 text-[9px] tabular-nums border-b border-primary/25">Compensation Details</div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs tabular-nums font-semibold">
                              <div className="bg-secondary/20 p-1.5 rounded">
                                <div className="text-[8px] text-muted-foreground uppercase">Basic</div>
                                <div className="text-foreground">MVR {item.basicSalary ? item.basicSalary.toLocaleString("en-US") : "0"}</div>
                              </div>
                              <div className="bg-secondary/20 p-1.5 rounded">
                                <div className="text-[8px] text-muted-foreground uppercase">Allowances</div>
                                <div className="text-foreground">MVR {item.allowances ? item.allowances.toLocaleString("en-US") : "0"}</div>
                              </div>
                              <div className="bg-secondary/20 p-1.5 rounded">
                                <div className="text-[8px] text-muted-foreground uppercase">Overtime</div>
                                <div className="text-foreground">MVR {item.overtime ? item.overtime.toLocaleString("en-US") : "0"}</div>
                              </div>
                              <div className="bg-primary/20 p-1.5 rounded border border-primary/25">
                                <div className="text-[8px] text-primary uppercase font-bold">Total Gross</div>
                                <div className="text-primary font-bold">MVR {item.totalSalary ? item.totalSalary.toLocaleString("en-US") : "0"}</div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : null;
                  })()
                ) : (
                  <div className="text-center py-6 text-muted-foreground italic tabular-nums text-xs bg-card border border-border rounded-lg">
                    Select an employee above to display specifications.
                  </div>
                )}
              </div>
            )}

            {/* DELETE MODE PANEL */}
            {activeAction === "delete" && (
              <div className="space-y-3 text-left tabular-nums text-xs">
                <label className="block text-[10px] tabular-nums text-muted-foreground uppercase">Select Employee to Delete</label>
                <Select
                  value={selectedId}
                  onChange={e => setSelectedId(e.target.value)}
                  className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                >
                  <option value="">-- Choose Employee to Destroy --</option>
                  {users.map(u => <option key={u.id} value={u.id}>{u.employeeId} - {u.employeeName}</option>)}
                </Select>

                {selectedId ? (
                  <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-lg space-y-3 text-xs text-center tabular-nums">
                    <AlertTriangle className="text-red-500 mx-auto" size={32} />
                    <p className="font-bold text-red-600">WARNING: THIS IS AN IRREVERSIBLE OPERATION!</p>
                    <p className="text-muted-foreground">Deleting this employee profile will permanently erase their personal, payroll, and visa records.</p>
                    <button
                      type="button"
                      onClick={handleDeleteRecord}
                      className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 font-bold transition-all"
                    >
                      Confirm Permanent Deletion
                    </button>
                  </div>
                ) : (
                  <div className="text-center py-6 text-muted-foreground italic tabular-nums text-xs bg-card border border-border rounded-lg">
                    Select an employee above to prepare for deletion.
                  </div>
                )}
              </div>
            )}

            {/* CREATE & EDIT MODE PANEL FOR USERS */}
            {(activeAction === "create" || activeAction === "edit") && (
              <form onSubmit={handleActionSubmit} onKeyDown={handleFormKeyDown} className="space-y-4 text-left">
                {activeAction === "edit" && (
                  <div className="space-y-1 mb-3">
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase">Select Employee to Edit</label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                    >
                      <option value="">-- Choose Employee to Load --</option>
                      {users.map(u => <option key={u.id} value={u.id}>{u.employeeId} - {u.employeeName}</option>)}
                    </Select>
                  </div>
                )}

                {(activeAction === "create" || selectedId) && (
                  <>
                    {/* The Compact Grid Sheet */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-x-3 gap-y-2 text-left mt-3">
                      
                      {/* Row 1: Bio & Credentials */}
                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Employee ID</label>
                        <input
                          type="text"
                          placeholder="e.g. EMP-001 (Auto)"
                          value={userForm.employeeId}
                          onChange={e => setUserForm(prev => ({ ...prev, employeeId: e.target.value }))}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all tabular-nums font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Employee Name *</label>
                        <input
                          type="text"
                          required
                          placeholder="Full Name"
                          data-first-field
                          value={userForm.employeeName}
                          onChange={e => setUserForm(prev => ({ ...prev, employeeName: e.target.value }))}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Date of Birth</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.dateOfBirth}
                          onChange={val => setUserForm(prev => ({ ...prev, dateOfBirth: val }))}
                          ariaLabel="Date of Birth"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Username</label>
                        <input
                          type="text"
                          placeholder="Username (Auto)"
                          value={userForm.username}
                          onChange={e => setUserForm(prev => ({ ...prev, username: e.target.value.toLowerCase().replace(/\s+/g, "") }))}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all tabular-nums font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Password</label>
                        <input
                          type="password"
                          placeholder="Password (Default 123)"
                          value={userForm.password}
                          onChange={e => setUserForm(prev => ({ ...prev, password: e.target.value }))}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all tabular-nums font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5 relative">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Role Assignment</label>
                        <div className="flex gap-1">
                          <Select
                            value={userForm.role}
                            onChange={e => {
                              if (e.target.value === "ADD_NEW") {
                                setIsAddingRole(true);
                              } else {
                                setUserForm(prev => ({ ...prev, role: e.target.value }));
                                setIsAddingRole(false);
                              }
                            }}
                            className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all font-semibold"
                          >
                            <option value="">-- Select Role --</option>
                            {availableRoles.map(r => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                            <option value="ADD_NEW" className="text-blue-500 font-bold">+ Create Custom Role...</option>
                          </Select>
                        </div>
                        {isAddingRole && (
                          <div className="absolute left-2 top-[32px] right-2 bg-popover border border-border rounded p-1.5 shadow-lg z-30 space-y-1">
                            <div className="text-[8px] font-bold text-muted-foreground uppercase tabular-nums">Create New Role</div>
                            <input
                              type="text"
                              placeholder="e.g. Sales Executive"
                              value={newCustomRole}
                              onChange={e => setNewCustomRole(e.target.value)}
                              className="w-full px-1.5 py-0.5 border border-border rounded bg-input-background text-[10px] text-foreground focus:outline-none focus:ring-1 focus:ring-blue-500 font-semibold"
                            />
                            <div className="flex justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  const trimmed = newCustomRole.trim();
                                  if (trimmed && !availableRoles.includes(trimmed)) {
                                    setAvailableRoles(prev => [...prev, trimmed]);
                                    setUserForm(prev => ({ ...prev, role: trimmed }));
                                    setNewCustomRole("");
                                    setIsAddingRole(false);
                                  } else {
                                    alert("Invalid or duplicate role name.");
                                  }
                                }}
                                className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white text-[9px] font-bold rounded"
                              >
                                Add
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsAddingRole(false);
                                  setNewCustomRole("");
                                }}
                                className="px-1.5 py-0.5 bg-secondary hover:bg-secondary/80 text-foreground text-[9px] font-semibold rounded"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Row 2: Timeline & Compensation */}
                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Date of Join</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.dateOfJoin}
                          onChange={val => setUserForm(prev => ({ ...prev, dateOfJoin: val }))}
                          ariaLabel="Date of Join"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Date of Rejoin</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.dateOfRejoin}
                          onChange={val => setUserForm(prev => ({ ...prev, dateOfRejoin: val }))}
                          ariaLabel="Date of Rejoin"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Basic Salary</label>
                        <input
                          type="number"
                          placeholder="Basic Pay"
                          value={userForm.basicSalary || ""}
                          onChange={e => {
                            const val = parseFloat(e.target.value) || 0;
                            setUserForm(prev => ({ ...prev, basicSalary: val, totalSalary: val + prev.allowances + prev.overtime }));
                          }}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all tabular-nums font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Allowances</label>
                        <input
                          type="number"
                          placeholder="Allowances"
                          value={userForm.allowances || ""}
                          onChange={e => {
                            const val = parseFloat(e.target.value) || 0;
                            setUserForm(prev => ({ ...prev, allowances: val, totalSalary: prev.basicSalary + val + prev.overtime }));
                          }}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all tabular-nums font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Overtime Pay</label>
                        <input
                          type="number"
                          placeholder="Overtime"
                          value={userForm.overtime || ""}
                          onChange={e => {
                            const val = parseFloat(e.target.value) || 0;
                            setUserForm(prev => ({ ...prev, overtime: val, totalSalary: prev.basicSalary + prev.allowances + val }));
                          }}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all tabular-nums font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5 bg-primary/5 rounded px-1.5 py-0.5 border border-primary/25">
                        <label className="block text-[7px] tabular-nums text-primary font-bold">Gross Calculated</label>
                        <div className="text-xs tabular-nums font-bold text-primary pt-0.5">
                          MVR {(userForm.basicSalary + userForm.allowances + userForm.overtime).toLocaleString("en-US")}
                        </div>
                      </div>

                      {/* Row 3: Passport & Work Permit */}
                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Passport Number</label>
                        <input
                          type="text"
                          placeholder="Passport No."
                          value={userForm.passportNumber}
                          onChange={e => setUserForm(prev => ({ ...prev, passportNumber: e.target.value }))}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all tabular-nums font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Passport Issue</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.passportIssue}
                          onChange={val => setUserForm(prev => ({ ...prev, passportIssue: val }))}
                          ariaLabel="Passport Issue"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Passport Expiry</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.passportExpiry}
                          onChange={val => setUserForm(prev => ({ ...prev, passportExpiry: val }))}
                          ariaLabel="Passport Expiry"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Work Permit Number</label>
                        <input
                          type="text"
                          placeholder="WP-XXXXXXXX"
                          value={userForm.workPermitNumber}
                          onChange={e => setUserForm(prev => ({ ...prev, workPermitNumber: e.target.value }))}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all tabular-nums font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Work Permit Issue</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.workPermitIssue}
                          onChange={val => setUserForm(prev => ({ ...prev, workPermitIssue: val }))}
                          ariaLabel="Work Permit Issue"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Work Permit Expiry</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.workPermitExpiry}
                          onChange={val => setUserForm(prev => ({ ...prev, workPermitExpiry: val }))}
                          ariaLabel="Work Permit Expiry"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 transition-all font-semibold"
                        />
                      </div>

                      {/* Row 4: Visa & Insurance */}
                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Visa Number</label>
                        <input
                          type="text"
                          placeholder="Visa No."
                          value={userForm.visaNumber}
                          onChange={e => setUserForm(prev => ({ ...prev, visaNumber: e.target.value }))}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all tabular-nums font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Visa Issue</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.visaIssue}
                          onChange={val => setUserForm(prev => ({ ...prev, visaIssue: val }))}
                          ariaLabel="Visa Issue"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Visa Expiry</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.visaExpiry}
                          onChange={val => setUserForm(prev => ({ ...prev, visaExpiry: val }))}
                          ariaLabel="Visa Expiry"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Insurance Number</label>
                        <input
                          type="text"
                          placeholder="Policy No."
                          value={userForm.insuranceNumber}
                          onChange={e => setUserForm(prev => ({ ...prev, insuranceNumber: e.target.value }))}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all tabular-nums font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Insurance Issue</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.insuranceIssue}
                          onChange={val => setUserForm(prev => ({ ...prev, insuranceIssue: val }))}
                          ariaLabel="Insurance Issue"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Insurance Expiry</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.insuranceExpiry}
                          onChange={val => setUserForm(prev => ({ ...prev, insuranceExpiry: val }))}
                          ariaLabel="Insurance Expiry"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 transition-all font-semibold"
                        />
                      </div>

                      {/* Row 5: Health & Scope */}
                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Health Card Number</label>
                        <input
                          type="text"
                          placeholder="Medical ID No."
                          value={userForm.healthMedicalNumber}
                          onChange={e => setUserForm(prev => ({ ...prev, healthMedicalNumber: e.target.value }))}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-rose-500 transition-all tabular-nums font-semibold"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Health Card Issue</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.healthMedicalIssue}
                          onChange={val => setUserForm(prev => ({ ...prev, healthMedicalIssue: val }))}
                          ariaLabel="Health Card Issue"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-rose-500 transition-all"
                        />
                      </div>

                      <div className="pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Health Card Expiry</label>
                        <DDMMYYYYDateInput
                          allowClear
                          value={userForm.healthMedicalExpiry}
                          onChange={val => setUserForm(prev => ({ ...prev, healthMedicalExpiry: val }))}
                          ariaLabel="Health Card Expiry"
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-rose-500 transition-all font-semibold"
                        />
                      </div>

                      <div className="lg:col-span-3 pl-2 space-y-0.5">
                        <label className="block text-[8px] tabular-nums text-muted-foreground font-bold">Job Responsibilities Title / Summary</label>
                        <input
                          type="text"
                          placeholder="e.g. Sales Invoicing & Cashier Responsibilities"
                          value={userForm.responsibility}
                          onChange={e => setUserForm(prev => ({ ...prev, responsibility: e.target.value }))}
                          className="w-full px-2 py-0.5 border border-border rounded bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-rose-500 transition-all font-semibold"
                        />
                      </div>

                    </div>

                    {/* ── Access Validity: how long this user may sign in ── */}
                    {renderAccessValidityCard()}

                    {/* ── Feature Responsibilities & Side Navigation Permissions Checkbox Grid ── */}
                    <div className="border border-border/80 bg-card/80 rounded-lg p-3.5 space-y-3 mt-4 text-left shadow-sm">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                        <div>
                          <div className="text-xs tabular-nums font-bold text-foreground flex items-center gap-2">
                            <ShieldCheck size={16} className="text-primary" />
                            <span>Side Navigation Responsibilities & Feature Access Permissions</span>
                            <span className="text-[10px] tabular-nums font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/25">
                              {(userForm.allowedFeatures || []).length} / {ALL_WEBSITE_FEATURES.length} Features Enabled
                            </span>
                          </div>
                          <p className="text-[10px] text-muted-foreground tabular-nums mt-0.5">
                            Click any Side Navigation Title to expand/collapse its feature options. Only checked features will be visible in the side navigation bar when this user logs in.
                          </p>
                        </div>

                        {/* Quick Actions & Presets */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setOpenPermissionCategories(Array.from(new Set(ALL_WEBSITE_FEATURES.map(f => f.category))))}
                            className="px-2 py-1 bg-secondary text-foreground hover:bg-secondary/80 border border-border rounded text-[9px] tabular-nums font-bold transition-all cursor-pointer"
                          >
                            Expand All
                          </button>
                          <button
                            type="button"
                            onClick={() => setOpenPermissionCategories([])}
                            className="px-2 py-1 bg-secondary text-foreground hover:bg-secondary/80 border border-border rounded text-[9px] tabular-nums font-bold transition-all cursor-pointer"
                          >
                            Collapse All
                          </button>
                          <button
                            type="button"
                            onClick={() => setUserForm(prev => ({ ...prev, allowedFeatures: ALL_WEBSITE_FEATURES.map(f => f.id) }))}
                            className="px-2 py-1 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 rounded text-[9px] tabular-nums font-bold transition-all cursor-pointer"
                          >
                            ✓ Select All
                          </button>
                          <button
                            type="button"
                            onClick={() => setUserForm(prev => ({ ...prev, allowedFeatures: [] }))}
                            className="px-2 py-1 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/30 rounded text-[9px] tabular-nums font-bold transition-all cursor-pointer"
                          >
                            ✕ Deselect All
                          </button>
                          <button
                            type="button"
                            onClick={() => setUserForm(prev => ({
                              ...prev,
                              role: "Sales Person",
                              responsibility: "Sales Billing, Quotations, Proforma, Customer Directory & Sales Person Performance Report",
                              allowedFeatures: ["sales-billing", "sales-quotation", "sales-proforma", "sales-delivery", "sales-credit-note", "sales-pos", "inventory-items", "master-accounts-customer", "reports-sales-person"]
                            }))}
                            className="px-2 py-1 bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/30 rounded text-[9px] tabular-nums font-bold transition-all cursor-pointer"
                          >
                            Preset: Sales Person
                          </button>
                          <button
                            type="button"
                            onClick={() => setUserForm(prev => ({
                              ...prev,
                              role: "Purchase Person",
                              responsibility: "Purchase Orders, Inward GRN Bills, Supplier Debit Notes, Supplier Directory & Purchase Person Report",
                              allowedFeatures: ["purchase-order", "purchase-bill", "inventory-items", "inventory-godowns", "inventory-spoilage", "costing", "master-accounts-supplier", "reports-purchase-person"]
                            }))}
                            className="px-2 py-1 bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 rounded text-[9px] tabular-nums font-bold transition-all cursor-pointer"
                          >
                            Preset: Purchase Person
                          </button>
                        </div>
                      </div>

                      {/* Collapsible Dropdown Cards Styled Like Side Navigation Titles */}
                      <div className="space-y-2 pt-1">
                        {Array.from(new Set(ALL_WEBSITE_FEATURES.map(f => f.category))).map(cat => {
                          const catFeatures = ALL_WEBSITE_FEATURES.filter(f => f.category === cat);
                          const selectedCatCount = catFeatures.filter(f => userForm.allowedFeatures?.includes(f.id)).length;
                          const isAllCatSelected = selectedCatCount === catFeatures.length;
                          const isOpen = openPermissionCategories.includes(cat);

                          const catIcon = catFeatures[0]?.icon || "";

                          return (
                            <div key={cat} className="bg-card border border-border/80 rounded-lg overflow-hidden shadow-xs transition-all">
                              {/* Side Navigation Bar Title Header (Click to Drop Down) */}
                              <div
                                onClick={() => {
                                  setOpenPermissionCategories(prev =>
                                    prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]
                                  );
                                }}
                                className="px-3.5 py-2.5 bg-secondary/40 hover:bg-secondary/70 flex items-center justify-between cursor-pointer select-none transition-colors"
                              >
                                <div className="flex items-center gap-2.5">
                                  <span className="text-sm">{catIcon}</span>
                                  <span className="text-xs tabular-nums font-extrabold text-foreground">
                                    {cat}
                                  </span>
                                  <span className={`text-[9px] px-2 py-0.5 rounded-full tabular-nums font-bold border ${
                                    selectedCatCount === catFeatures.length
                                      ? "bg-primary/20 text-primary border-primary/25"
                                      : selectedCatCount > 0
                                      ? "bg-blue-500/20 text-blue-600 border-blue-500/30"
                                      : "bg-muted text-muted-foreground border-border/50"
                                  }`}>
                                    {selectedCatCount} / {catFeatures.length} Features Enabled
                                  </span>
                                </div>

                                <div className="flex items-center gap-2.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setUserForm(prev => {
                                        const current = prev.allowedFeatures || [];
                                        const catIds = catFeatures.map(f => f.id);
                                        let updated: string[];
                                        if (isAllCatSelected) {
                                          updated = current.filter(id => !catIds.includes(id));
                                        } else {
                                          updated = Array.from(new Set([...current, ...catIds]));
                                        }
                                        return { ...prev, allowedFeatures: updated };
                                      });
                                    }}
                                    className="text-[9px] tabular-nums px-2.5 py-1 rounded bg-background border border-border hover:bg-primary/10 text-primary font-bold transition-all cursor-pointer shadow-xs"
                                  >
                                    {isAllCatSelected ? "Uncheck All" : "Check All"}
                                  </button>

                                  <span className="text-xs tabular-nums text-muted-foreground transition-transform">
                                    {isOpen ? "▼" : ""}
                                  </span>
                                </div>
                              </div>

                              {/* Dropdown Feature Checkboxes (Visible When Clicked) */}
                              {isOpen && (
                                <div className="p-3 bg-background/40 border-t border-border/50 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 animate-in fade-in duration-150">
                                  {catFeatures.map(feat => {
                                    const isChecked = userForm.allowedFeatures?.includes(feat.id);
                                    const currentPerm = getFeaturePermission(feat.id);

                                    return (
                                      <div
                                        key={feat.id}
                                        className={`p-2.5 rounded-lg border transition-all select-none ${
                                          isChecked
                                            ? "bg-primary/10 border-primary/25 text-foreground font-semibold shadow-xs"
                                            : "bg-card/40 border-border/40 text-muted-foreground hover:bg-secondary/40"
                                        }`}
                                      >
                                        <div className="flex items-start justify-between gap-2">
                                          <div
                                            onClick={() => {
                                              if (!isChecked) {
                                                updateFeaturePermission(feat.id, { edit: true, display: true, delete: true });
                                                setPermissionModalFeature(feat);
                                              } else {
                                                setPermissionModalFeature(feat);
                                              }
                                            }}
                                            className="flex items-start gap-2 cursor-pointer flex-1"
                                          >
                                            <input
                                              type="checkbox"
                                              checked={isChecked}
                                              onChange={(e) => {
                                                e.stopPropagation();
                                                if (!isChecked) {
                                                  updateFeaturePermission(feat.id, { edit: true, display: true, delete: true });
                                                  setPermissionModalFeature(feat);
                                                } else {
                                                  updateFeaturePermission(feat.id, { edit: false, display: false, delete: false });
                                                }
                                              }}
                                              className="mt-0.5 w-4 h-4 accent-primary rounded cursor-pointer shrink-0"
                                            />
                                            <div className="space-y-0.5 leading-none">
                                              <div className="flex items-center gap-1.5 text-xs tabular-nums font-bold text-foreground">
                                                <span>{feat.icon}</span>
                                                <span>{feat.name}</span>
                                              </div>
                                              <div className="text-[9.5px] font-mono text-muted-foreground leading-tight">
                                                {feat.description}
                                              </div>
                                            </div>
                                          </div>

                                          <button
                                            type="button"
                                            onClick={() => setPermissionModalFeature(feat)}
                                            className="p-1 rounded bg-secondary/80 hover:bg-secondary border border-border text-[10px] tabular-nums font-bold text-primary shrink-0 flex items-center gap-1 transition-all cursor-pointer hover:border-primary/40"
                                            title="Click to open Pop-up Tab for EDIT, DISPLAY & DELETE permissions"
                                          >
                                            Rights
                                          </button>
                                        </div>

                                        {/* Granular Permission Status Badges */}
                                        {isChecked && (
                                          <div className="flex items-center gap-1 mt-2 pt-1.5 border-t border-border/40 flex-wrap">
                                            <button
                                              type="button"
                                              onClick={() => setPermissionModalFeature(feat)}
                                              className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold border transition-all cursor-pointer ${
                                                currentPerm.edit
                                                  ? "bg-primary/20 text-primary border-primary/25 font-extrabold"
                                                  : "bg-muted/40 text-muted-foreground border-border/40 opacity-50"
                                              }`}
                                            >
                                              EDIT: {currentPerm.edit ? "ON" : "OFF"}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setPermissionModalFeature(feat)}
                                              className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold border transition-all cursor-pointer ${
                                                currentPerm.display
                                                  ? "bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/40 font-extrabold"
                                                  : "bg-muted/40 text-muted-foreground border-border/40 opacity-50"
                                              }`}
                                            >
                                              DISPLAY: {currentPerm.display ? "ON" : "OFF"}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setPermissionModalFeature(feat)}
                                              className={`px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold border transition-all cursor-pointer ${
                                                currentPerm.delete
                                                  ? "bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/40 font-extrabold"
                                                  : "bg-muted/40 text-muted-foreground border-border/40 opacity-50"
                                              }`}
                                            >
                                              DELETE: {currentPerm.delete ? "ON" : "OFF"}
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-2 border-t border-border/30 mt-3">
                      <button
                        type="submit"
                        data-entry-save
                        onClick={(e) => handleActionSubmit(e)}
                        className={`px-6 py-2 text-white rounded-lg text-xs tabular-nums font-bold transition-all shadow-sm cursor-pointer flex items-center gap-1.5 ${
                          selectedId ? "bg-amber-600 hover:bg-amber-700" : "bg-primary hover:bg-primary/90"
                        }`}
                      >
                        <span>{selectedId ? "Save Employee Changes" : "Create & Register Employee"}</span>
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}
          </div>
        </div>
      )}

      {effectiveSubPage !== "master-users-status" && effectiveSubPage !== "master-users-creation" && (
        <div className="bg-card border border-border rounded-lg p-4 shadow-sm space-y-3">
          <div className="text-[10px] tabular-nums text-muted-foreground font-bold border-b border-border pb-1.5">
            Master Data Interactive Controls
          </div>
          
          {/* CREATE-EDIT-DELETE-DISPLAY Options selectors */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { id: "create", label: "CREATE", color: "text-blue-500 bg-blue-500/5 hover:bg-blue-500/10" },
              { id: "edit", label: "EDIT", color: "text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20" },
              { id: "delete", label: "DELETE", color: "text-red-500 bg-red-500/5 hover:bg-red-500/10" },
              { id: "display", label: "DISPLAY", color: "text-primary bg-primary/10 hover:bg-primary/20" }
            ].map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setActiveAction(opt.id as any);
                  setInventoryLookupQuery("");
                  setSelectedId("");
                  if (effectiveSubPage === "master-inventory-items") {
                    setItemForm({
                      name: "", category: availableCategoryNames[0] || "", unit: "kg", packingType: "", packingTypes: [], buyPrice: 100, sellPrice: 150, gstPercent: 0,
                      packing1: "", price1: "", packing2: "", price2: "", packing3: "", price3: ""
                    });
                  }
                }}
                className={`py-2 px-3 rounded-lg text-xs tabular-nums font-bold transition-all border border-border/60 ${opt.color} ${activeAction === opt.id ? "ring-2 ring-primary border-primary" : ""}`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Dynamic Action Forms Panel */}
          <div className="bg-secondary/10 border border-border/40 p-4 rounded-lg space-y-4">
            
            {/* Action Header Banner */}
            <div className="text-[10px] tabular-nums font-bold text-muted-foreground uppercase flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-primary" />
              Active Option: {activeAction.toUpperCase()}
            </div>

            {/* DISPLAY MODE PANEL */}
            {activeAction === "display" && (
              <div className="space-y-3 text-left">
                {effectiveSubPage === "master-inventory-items" ? (
                  <div className="space-y-2.5">
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-semibold">
                      Type Item Name to Display
                    </label>
                    <div className="relative">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                      <input
                        type="text"
                        value={inventoryLookupQuery}
                        onChange={e => {
                          setInventoryLookupQuery(e.target.value);
                          if (!e.target.value.trim()) setSelectedId("");
                        }}
                        placeholder="Type item name, category, or unit to find related items..."
                        className="w-full pl-9 pr-8 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      {inventoryLookupQuery && (
                        <button
                          type="button"
                          onClick={() => { setInventoryLookupQuery(""); setSelectedId(""); }}
                          aria-label="Clear search"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>

                    <div className="bg-card border border-border rounded-lg overflow-hidden">
                      <div className="px-3 py-1.5 bg-secondary/30 border-b border-border/60 flex items-center justify-between text-[10px] text-muted-foreground font-semibold">
                        <span>
                          {inventoryLookupQuery.trim()
                            ? `Related Items for "${inventoryLookupQuery.trim()}" (${filteredInventoryLookupItems.length})`
                            : `Inventory Items (${filteredInventoryLookupItems.length}) — start typing above to filter`}
                        </span>
                      </div>
                      {filteredInventoryLookupItems.length > 0 ? (
                        <div className="max-h-52 overflow-y-auto divide-y divide-border/50">
                          {filteredInventoryLookupItems.slice(0, 60).map(p => {
                            const isSelected = selectedId === p.id;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => setSelectedId(p.id)}
                                className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                                  isSelected
                                    ? "bg-primary/15 text-foreground font-bold"
                                    : "hover:bg-secondary/30 text-foreground"
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-semibold truncate">{p.name}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-secondary text-[10px] text-primary font-semibold shrink-0">
                                    {p.category || "General"}
                                  </span>
                                </div>
                                <div className="flex items-center gap-3 text-[11px] tabular-nums text-muted-foreground shrink-0">
                                  <span>{p.unit}</span>
                                  <span className="font-semibold text-foreground">MVR {fmtAmount(p.sellPrice)}</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="px-3 py-4 text-center text-xs text-muted-foreground italic">
                          No related inventory items found for &ldquo;{inventoryLookupQuery}&rdquo;.
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase">Select Record to View</label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                    >
                      <option value="">-- Choose Item to Inspect --</option>
                      {effectiveSubPage === "master-accounts-groups" && groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                      {effectiveSubPage === "master-accounts-ledger" && ledgers.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                      {effectiveSubPage === "master-accounts-customer" && customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                      {effectiveSubPage === "master-accounts-supplier" && suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                      {effectiveSubPage === "master-inventory-categories" && categories.map(c => <option key={c.id} value={c.id}>{c.name} (HSN {c.hsnCode})</option>)}
                      {effectiveSubPage === "master-inventory-unit" && units.map(u => <option key={u.id} value={u.id}>{u.fullName} ({u.shortName})</option>)}
                      {effectiveSubPage === "master-inventory-packing" && packings.map(pk => <option key={pk.id} value={pk.id}>{pk.name}</option>)}
                      {(effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") && godowns.map(g => <option key={g.id} value={g.id}>Godown {g.code}: {g.name}</option>)}
                      {effectiveSubPage.startsWith("master-users") && users.map(u => <option key={u.id} value={u.id}>{u.employeeName} ({u.role})</option>)}
                    </Select>
                  </>
                )}

                {selectedId ? (
                  <div className="bg-card border border-border/80 p-4 rounded-lg space-y-3 tabular-nums text-xs shadow-inner">
                    {effectiveSubPage === "master-accounts-groups" && (() => {
                      const item = groups.find(x => x.id === selectedId);
                      return item ? (
                        <>
                          <div><span className="text-muted-foreground">GROUP ID:</span> <span className="font-bold">{item.id}</span></div>
                          <div><span className="text-muted-foreground">GROUP NAME:</span> <span className="text-foreground font-bold">{item.name}</span></div>
                          <div><span className="text-muted-foreground">FINANCIAL TYPE:</span> <span className="text-green-500 font-bold">{item.type}</span></div>
                          <div><span className="text-muted-foreground">DESCRIPTION:</span> <span className="text-foreground">{item.description}</span></div>
                        </>
                      ) : null;
                    })()}

                    {effectiveSubPage === "master-accounts-ledger" && (() => {
                      const item = ledgers.find(x => x.id === selectedId);
                      return item ? (
                        <>
                          <div><span className="text-muted-foreground">LEDGER ID:</span> <span className="font-bold">{item.id}</span></div>
                          <div><span className="text-muted-foreground">LEDGER NAME:</span> <span className="text-foreground font-bold">{item.name}</span></div>
                          <div><span className="text-muted-foreground">PARENT GROUP:</span> <span className="text-foreground font-bold">{item.group}</span></div>
                          <div><span className="text-muted-foreground">OPENING BALANCE:</span> <span className="text-green-500 font-bold">MVR {fmtAmount(item.openingBalance)}</span></div>
                          <div><span className="text-muted-foreground">DESCRIPTION:</span> <span className="text-foreground">{item.description}</span></div>
                        </>
                      ) : null;
                    })()}

                    {effectiveSubPage === "master-accounts-customer" && (() => {
                      const item = customers.find(x => x.id === selectedId);
                      return item ? (
                        <>
                          <div><span className="text-muted-foreground">CUSTOMER ID:</span> <span className="font-bold">{item.id}</span></div>
                          <div><span className="text-muted-foreground">FULL NAME:</span> <span className="text-foreground font-bold">{item.name}</span></div>
                          <div><span className="text-muted-foreground">EMAIL ADDRESS:</span> <span className="text-foreground">{item.email || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">CONTACT NUMBER:</span> <span className="text-foreground">{item.phone || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">WHATSAPP NUMBER:</span> <span className="text-foreground">{item.whatsappNumber || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">VIBER NUMBER:</span> <span className="text-foreground">{item.viberNumber || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">GST NO:</span> <span className="text-primary font-bold">{item.gstNo || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">CREDIT LIMIT (DAYS):</span> <span className="text-amber-500 font-bold">{item.creditLimitDays ? `${item.creditLimitDays} Days` : "No limit"}</span></div>
                          <div><span className="text-muted-foreground">CREDIT LIMIT (AMOUNT):</span> <span className="text-primary font-bold">{item.creditLimitAmount ? `MVR ${new Intl.NumberFormat("en-US").format(item.creditLimitAmount)}` : "No limit"}</span></div>
                          <div><span className="text-muted-foreground">BILLING ADDRESS:</span> <span className="text-foreground">{item.address || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">COUNTRY:</span> <span className="text-foreground font-semibold">{(item as any).country || DEFAULT_PARTNER_COUNTRY}</span></div>
                        </>
                      ) : null;
                    })()}

                    {effectiveSubPage === "master-accounts-supplier" && (() => {
                      const item = suppliers.find(x => x.id === selectedId);
                      return item ? (
                        <>
                          <div><span className="text-muted-foreground">SUPPLIER ID:</span> <span className="font-bold">{item.id}</span></div>
                          <div><span className="text-muted-foreground">SUPPLIER NAME:</span> <span className="text-foreground font-bold">{item.name}</span></div>
                          <div><span className="text-muted-foreground">BILLING & PURCHASE CURRENCY:</span> <span className="text-primary font-bold">{item.currency === "USD" ? "$ USD (US Dollar)" : "MVR (Maldivian Rufiyaa)"}</span></div>
                          <div><span className="text-muted-foreground">EMAIL ADDRESS:</span> <span className="text-foreground">{(item as any).email || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">CONTACT NUMBER:</span> <span className="text-foreground">{item.phone || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">WHATSAPP NUMBER:</span> <span className="text-foreground">{item.whatsappNumber || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">VIBER NUMBER:</span> <span className="text-foreground">{item.viberNumber || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">GST NO:</span> <span className="text-primary font-bold">{item.gstNo || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">CREDIT LIMIT (DAYS):</span> <span className="font-bold text-amber-500">{item.creditLimitDays ? `${item.creditLimitDays} Days` : "None (0)"}</span></div>
                          <div><span className="text-muted-foreground">CREDIT LIMIT (AMOUNT):</span> <span className="font-bold text-primary">{item.creditLimitAmount ? `${item.currency === "USD" ? "$" : "MVR"} ${item.creditLimitAmount.toLocaleString()}` : "No Limit"}</span></div>
                          <div><span className="text-muted-foreground">PHYSICAL ADDRESS:</span> <span className="text-foreground">{item.address || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">COUNTRY:</span> <span className="text-foreground font-semibold">{(item as any).country || DEFAULT_PARTNER_COUNTRY}</span></div>
                        </>
                      ) : null;
                    })()}

                    {effectiveSubPage === "master-inventory-items-old" ? (
        <div className="min-h-0 lg:h-[calc(100dvh-6.5rem)] flex flex-col lg:overflow-hidden bg-card border border-border rounded-lg shadow-md p-3 gap-2.5 font-sans text-foreground relative">
          
          {/* Top Control Bar with Title & UI Switcher */}
          <div className="bg-secondary/30 border border-border p-2.5 rounded-lg flex items-center justify-between gap-3 flex-shrink-0 shadow-sm">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={16} className="text-primary animate-pulse" />
              <span className="text-xs tabular-nums font-black text-foreground">
                MASTER INVENTORY CATALOG & PRICE SETUP (UI 2)
              </span>
            </div>

            <div className="flex items-center gap-1 bg-secondary/50 p-1 rounded-lg border border-border shadow-inner">
              <button
                type="button"
                onClick={() => {
                  setItemsUiMode("ui_2");
                  localStorage.setItem("master_items_ui_mode", "ui_2");
                  toast.success("Switched to UI 2: Compact Single-Frame Grid!");
                }}
                className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all flex items-center gap-1.5 ${
                  itemsUiMode === "ui_2" ? "bg-primary text-white shadow-md font-black" : "text-muted-foreground hover:bg-secondary/70"
                }`}
              >
                UI 2 (COMPACT FRAME NO SCROLL)
              </button>
              <button
                type="button"
                onClick={() => {
                  setItemsUiMode("standard");
                  localStorage.setItem("master_items_ui_mode", "standard");
                  toast.info("Switched to UI 1: Standard Full Page");
                }}
                className={`px-3 py-1 rounded-lg text-xs tabular-nums font-bold transition-all ${
                  itemsUiMode === "standard" ? "bg-primary text-primary-foreground shadow-md font-bold" : "text-muted-foreground hover:bg-secondary/70"
                }`}
              >
                UI 1 (STANDARD FULL)
              </button>
            </div>
          </div>

          {/* 2-Column Split Workstation: Left Form (40%) + Right Table (60%) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 flex-1 min-h-0 overflow-hidden">
            
            {/* Left Item Creation / Edit Form (40% - 5 cols) */}
            <form onSubmit={handleActionSubmit} onKeyDown={handleFormKeyDown} className="md:col-span-5 bg-secondary/15 border border-border p-3.5 rounded-lg flex flex-col justify-between overflow-y-auto space-y-3 shadow-sm">
              <div className="space-y-3">
                <div className="border-b border-border pb-1.5 flex items-center justify-between">
                  <span className="text-xs tabular-nums font-extrabold text-foreground flex items-center gap-1.5">
                    <PlusCircle size={14} className="text-primary" /> NEW ITEM DISPATCH FORM
                  </span>
                  <span className="text-[9px] tabular-nums text-muted-foreground bg-secondary px-1.5 py-0.5 rounded border border-border">[ENTER = NEXT FIELD]</span>
                </div>

                {/* Product Name */}
                <div>
                  <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Product Catalog Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Cardamom Bold 8mm"
                    value={itemForm.name}
                    onChange={e => setItemForm(prev => ({ ...prev, name: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </div>

                {/* Category & Unit */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Category Group</label>
                    <InlineTypeaheadSelect
                      value={itemForm.category}
                      options={availableCategoryNames}
                      onChange={val => setItemForm(prev => ({ ...prev, category: val }))}
                      placeholder="Type letter (e.g. D)..."
                      emptyPlaceholder="-- No Categories (Create in Categories Master) --"
                      ariaLabel="Category Group"
                      className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-primary/30"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Billing Unit</label>
                    <Select
                      value={itemForm.unit}
                      onChange={e => setItemForm(prev => ({ ...prev, unit: e.target.value }))}
                      className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold"
                    >
                      {units.map(u => (
                        <option key={u.id} value={u.shortName}>{u.shortName} ({u.fullName})</option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Standard Purchase Cost</label>
                    <input
                      type="number"
                      required
                      placeholder="Standard buying cost..."
                      value={itemForm.buyPrice || ""}
                      onChange={e => setItemForm(prev => ({ ...prev, buyPrice: parseFloat(e.target.value) || 0 }))}
                      className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-primary/30"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-bold mb-1">GST Rate (%)</label>
                    <Select
                      value={itemForm.gstPercent ?? 0}
                      onChange={e => setItemForm(prev => ({ ...prev, gstPercent: parseFloat(e.target.value) || 0 }))}
                      className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                    >
                      <option value="0">0% (GST Free)</option>
                      <option value="5">5% GST</option>
                      <option value="8">8% GST</option>
                      <option value="12">12% GST</option>
                      <option value="18">18% GST</option>
                      <option value="28">28% GST</option>
                    </Select>
                  </div>
                </div>

                {/* 3 Packing Types & 3 Selling Prices Box */}
                <div className="border border-border bg-card p-3 rounded-lg space-y-2.5">
                  <span className="text-[10px] tabular-nums font-bold text-foreground block border-b border-border pb-1">
                    3 Packing Types & 3 Individual Selling Prices
                  </span>

                  <div className="space-y-2 text-xs">
                    {/* Pack 1 */}
                    <div className="grid grid-cols-2 gap-2 bg-secondary/20 p-2 rounded-lg border border-border">
                      <input
                        type="text"
                        placeholder="Pack 1 (e.g. 50kg Sack)"
                        value={itemForm.packing1 || ""}
                        onChange={e => setItemForm(prev => ({ ...prev, packing1: e.target.value }))}
                        className="px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Price 1 (MVR)"
                        value={itemForm.price1 || ""}
                        onChange={e => setItemForm(prev => ({ ...prev, price1: e.target.value }))}
                        className="px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                      />
                    </div>

                    {/* Pack 2 */}
                    <div className="grid grid-cols-2 gap-2 bg-secondary/20 p-2 rounded-lg border border-border">
                      <input
                        type="text"
                        placeholder="Pack 2 (e.g. 25kg Bag)"
                        value={itemForm.packing2 || ""}
                        onChange={e => setItemForm(prev => ({ ...prev, packing2: e.target.value }))}
                        className="px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Price 2 (MVR)"
                        value={itemForm.price2 || ""}
                        onChange={e => setItemForm(prev => ({ ...prev, price2: e.target.value }))}
                        className="px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                      />
                    </div>

                    {/* Pack 3 */}
                    <div className="grid grid-cols-2 gap-2 bg-secondary/20 p-2 rounded-lg border border-border">
                      <input
                        type="text"
                        placeholder="Pack 3 (e.g. 10kg Box)"
                        value={itemForm.packing3 || ""}
                        onChange={e => setItemForm(prev => ({ ...prev, packing3: e.target.value }))}
                        className="px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold"
                      />
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Price 3 (MVR)"
                        value={itemForm.price3 || ""}
                        onChange={e => setItemForm(prev => ({ ...prev, price3: e.target.value }))}
                        className="px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums font-bold text-primary"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-primary hover:bg-primary/90 text-white tabular-nums text-xs font-black rounded-lg shadow-md flex items-center justify-center gap-2 transition-all transform active:scale-95 cursor-pointer mt-2"
              >
                <PlusCircle size={16} /> REGISTER / UPDATE INVENTORY ITEM <span className="text-[9px] opacity-90 tabular-nums bg-primary/80 px-1.5 py-0.5 rounded text-white">[PRESS ENTER]</span>
              </button>
            </form>

            {/* Right Live Items Catalog Table (60% - 7 cols) */}
            <div className="md:col-span-7 border border-border rounded-lg bg-card overflow-hidden flex flex-col min-h-0 shadow-sm">
              <div className="px-4 py-2.5 bg-secondary/40 border-b border-border flex items-center justify-between flex-shrink-0 gap-3">
                <div className="flex items-center gap-2 shrink-0">
                  <Tag size={16} className="text-primary" />
                  <span className="text-xs tabular-nums font-black text-foreground">
                    LIVE INVENTORY CATALOG ({products.length} ITEMS)
                  </span>
                </div>

                {/* Quick Item Search Input */}
                <div className="w-full sm:w-56 min-w-0">
                  <input
                    type="text"
                    value={itemSearchQuery}
                    onChange={e => setItemSearchQuery(e.target.value)}
                    placeholder="Search catalog item..."
                    className="w-full px-2.5 py-1 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-1 focus:ring-primary/30"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-auto overscroll-x-contain p-1.5">
                <table className="w-full text-left tabular-nums text-xs border-collapse">
                  <thead className="bg-secondary/50 text-muted-foreground text-[10px] uppercase border-b border-border sticky top-0 z-10">
                    <tr>
                      <th className="py-2 px-3 font-black">ITEM NAME</th>
                      <th className="py-2 px-2 font-black">CATEGORY</th>
                      <th className="py-2 px-2 font-black">UNIT</th>
                      <th className="py-2 px-2 font-black">PACKING & PRICES</th>
                      <th className="py-2 px-3 text-right font-black">COST (MVR)</th>
                      <th className="py-2 px-3 text-right font-black">SELL RATE (MVR)</th>
                      <th className="py-2 px-2 text-center font-black">ACTION</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 text-foreground">
                    {products
                      .filter(p => !itemSearchQuery || p.name.toLowerCase().includes(itemSearchQuery.toLowerCase()) || p.category.toLowerCase().includes(itemSearchQuery.toLowerCase()))
                      .map(p => (
                        <tr key={p.id} className="hover:bg-secondary/20 transition-colors">
                          <td className="py-2 px-3 font-bold text-foreground">{p.name}</td>
                          <td className="py-2 px-2 text-primary font-semibold">{p.category}</td>
                          <td className="py-2 px-2 text-muted-foreground">{p.unit}</td>
                          <td className="py-2 px-2 font-semibold">
                            {p.packingTypes && p.packingTypes.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {p.packingTypes.map((pt, idx) => {
                                  const priceVal = (p as any).packingPrices?.[pt];
                                  return (
                                    <span key={idx} className="px-1.5 py-0.5 rounded text-[9px] tabular-nums font-bold bg-primary/10 text-primary border border-primary/25">
                                      {pt} {priceVal ? `(MVR ${fmtAmount(priceVal)})` : ""}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-muted-foreground italic text-[10px]">Standard ({p.unit})</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right text-muted-foreground font-bold">MVR {fmtAmount(p.buyPrice)}</td>
                          <td className="py-2 px-3 text-right font-bold text-primary">MVR {fmtAmount(p.sellPrice)}</td>
                          <td className="py-2 px-2 text-center">
                            {onDeleteProduct && (
                              <button
                                type="button"
                                onClick={() => onDeleteProduct(p.id)}
                                className="text-red-500 hover:text-red-700 p-1 hover:bg-red-500/10 rounded transition-all"
                                title="Delete Product"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>

          </div>

        </div>
      ) : effectiveSubPage === "master-inventory-items" ? (
        (() => {
          const item = products.find(x => x.id === selectedId);
          return item ? (
            <>
              <div><span className="text-muted-foreground">PRODUCT ID:</span> <span className="font-bold">{item.id}</span></div>
              <div><span className="text-muted-foreground">PRODUCT NAME:</span> <span className="text-foreground font-bold">{item.name}</span></div>
              <div><span className="text-muted-foreground">CATEGORY:</span> <span className="text-primary font-bold">{item.category || "General"}</span></div>
              <div><span className="text-muted-foreground">UNIT MEASURE:</span> <span className="text-foreground">{item.unit}</span></div>
              {item.packingType && (
                <div><span className="text-muted-foreground">PACKING TYPES:</span> <span className="text-foreground font-semibold">{item.packingType}</span></div>
              )}
              <div><span className="text-muted-foreground">STANDARD BUY RATE:</span> <span className="text-foreground">MVR {fmtAmount(item.buyPrice)}</span></div>
              <div><span className="text-muted-foreground">STANDARD SELL RATE:</span> <span className="text-foreground">MVR {fmtAmount(item.sellPrice)}</span></div>
              <div><span className="text-muted-foreground">GST RATE:</span> <span className="text-foreground">{item.gstPercent ?? 0}%</span></div>
            </>
          ) : null;
        })()
      ) : null}

                    {effectiveSubPage === "master-inventory-categories" && (() => {
                      const item = categories.find(x => x.id === selectedId);
                      return item ? (
                        <>
                          <div><span className="text-muted-foreground">CATEGORY ID:</span> <span className="font-bold">{item.id}</span></div>
                          <div><span className="text-muted-foreground">CATEGORY NAME:</span> <span className="text-foreground font-bold">{item.name}</span></div>
                          <div><span className="text-muted-foreground">TAX HSN PREFIX:</span> <span className="text-primary font-bold">{item.hsnCode}</span></div>
                          <div><span className="text-muted-foreground">GST PERCENTAGE:</span> <span className="text-foreground">{item.gstRate}% standard GST</span></div>
                          <div><span className="text-muted-foreground">SCOPE OF CATEGORY:</span> <span className="text-foreground">{item.description}</span></div>
                        </>
                      ) : null;
                    })()}

                    {effectiveSubPage === "master-inventory-unit" && (() => {
                      const item = units.find(x => x.id === selectedId);
                      return item ? (
                        <>
                          <div><span className="text-muted-foreground">UNIT ID:</span> <span className="font-bold">{item.id}</span></div>
                          <div><span className="text-muted-foreground">SHORT LABEL:</span> <span className="text-primary font-bold">{item.shortName}</span></div>
                          <div><span className="text-muted-foreground">FULL LABEL NAME:</span> <span className="text-foreground font-bold">{item.fullName}</span></div>
                          <div><span className="text-muted-foreground">DECIMAL PLACES:</span> <span className="text-foreground font-bold">{item.decimalPlaces} places</span></div>
                        </>
                      ) : null;
                    })()}

                    {effectiveSubPage === "master-inventory-packing" && (() => {
                      const item = packings.find(x => x.id === selectedId);
                      return item ? (
                        <>
                          <div><span className="text-muted-foreground">PACKING ID:</span> <span className="font-bold">{item.id}</span></div>
                          <div><span className="text-muted-foreground">CONFIG NAME:</span> <span className="text-foreground font-bold">{item.name}</span></div>
                          <div><span className="text-muted-foreground">CAPACITY LIMIT:</span> <span className="text-primary font-bold">{item.capacityKg} {item.capacityUnit || "kg"}</span></div>
                          <div><span className="text-muted-foreground">MATERIAL CLASS:</span> <span className="text-foreground">{item.material}</span></div>
                          <div><span className="text-muted-foreground">USAGE NOTES:</span> <span className="text-foreground">{item.notes}</span></div>
                        </>
                      ) : null;
                    })()}

                    {(effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") && (() => {
                      const item = godowns.find(x => x.id === selectedId);
                      return item ? (
                        <>
                          <div><span className="text-muted-foreground">GODOWN ID:</span> <span className="font-bold">{item.id}</span></div>
                          <div><span className="text-muted-foreground">CODE:</span> <span className="text-primary font-bold">{item.code}</span></div>
                          <div><span className="text-muted-foreground">GODOWN NAME:</span> <span className="text-foreground font-bold">{item.name}</span></div>
                          <div><span className="text-muted-foreground">LOCATION ADDRESS:</span> <span className="text-foreground">{item.location}</span></div>
                          <div><span className="text-muted-foreground">CLIMATE ZONE:</span> <span className="text-primary font-bold">{item.temperature}</span></div>
                          <div><span className="text-muted-foreground">MAX CAPACITY:</span> <span className="text-blue-500 font-bold">{item.capacityKg.toLocaleString()} kg</span></div>
                          <div><span className="text-muted-foreground">SUPERVISOR:</span> <span className="text-foreground font-semibold">{item.managerName}</span></div>
                          <div><span className="text-muted-foreground">STATUS:</span> <span className="text-foreground font-bold uppercase">{item.status}</span></div>
                          <div><span className="text-muted-foreground">REMARKS:</span> <span className="text-foreground">{item.notes || "N/A"}</span></div>
                        </>
                      ) : null;
                    })()}

                    {(effectiveSubPage.startsWith("master-users")) && (() => {
                      const item = users.find(x => x.id === selectedId);
                      return item ? (
                        <>
                          <div><span className="text-muted-foreground">EMPLOYEE ID:</span> <span className="font-bold text-primary">{item.employeeId}</span></div>
                          <div><span className="text-muted-foreground">FULL NAME:</span> <span className="text-foreground font-bold">{item.employeeName}</span></div>
                          <div><span className="text-muted-foreground">SYSTEM ROLE:</span> <span className="text-primary font-bold">{item.role}</span></div>
                          <div><span className="text-muted-foreground">RESPONSIBILITIES SCOPE:</span> <span className="text-foreground font-semibold">{item.responsibility || "General Responsibilities"}</span></div>
                          <div><span className="text-muted-foreground">BASIC SALARY:</span> <span className="text-foreground font-mono">MVR {(item.basicSalary || 0).toLocaleString("en-US")}</span></div>
                          <div><span className="text-muted-foreground">GROSS SALARY:</span> <span className="text-primary font-bold font-mono">MVR {(item.totalSalary || 0).toLocaleString("en-US")}</span></div>
                          <div><span className="text-muted-foreground">VISA EXPIRY:</span> <span className="text-foreground font-mono">{formatDDMMYYYY(item.visaExpiry) || "N/A"}</span></div>
                          <div><span className="text-muted-foreground">PASSPORT EXPIRY:</span> <span className="text-foreground font-mono">{formatDDMMYYYY(item.passportExpiry) || "N/A"}</span></div>

                        </>
                      ) : null;
                    })()}

                  </div>
                ) : (
                  <div className="text-center py-6 text-muted-foreground italic tabular-nums text-xs bg-card border border-border rounded-lg">
                    {effectiveSubPage === "master-inventory-items"
                      ? "Type above and click an item to display its specifications."
                      : "Select a record above to display its specifications."}
                  </div>
                )}
              </div>
            )}

            {/* DELETE MODE PANEL */}
            {activeAction === "delete" && (
              <div className="space-y-3 text-left">
                {effectiveSubPage === "master-inventory-items" ? (
                  <div className="space-y-2.5">
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-semibold">
                      Type Item Name to Delete
                    </label>
                    <div className="relative">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                      <input
                        type="text"
                        value={inventoryLookupQuery}
                        onChange={e => {
                          setInventoryLookupQuery(e.target.value);
                          if (!e.target.value.trim()) setSelectedId("");
                        }}
                        placeholder="Type item name, category, or unit to find related items..."
                        className="w-full pl-9 pr-8 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      {inventoryLookupQuery && (
                        <button
                          type="button"
                          onClick={() => { setInventoryLookupQuery(""); setSelectedId(""); }}
                          aria-label="Clear search"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>

                    <div className="bg-card border border-border rounded-lg overflow-hidden">
                      <div className="px-3 py-1.5 bg-secondary/30 border-b border-border/60 flex items-center justify-between text-[10px] text-muted-foreground font-semibold">
                        <span>
                          {inventoryLookupQuery.trim()
                            ? `Related Items for "${inventoryLookupQuery.trim()}" (${filteredInventoryLookupItems.length})`
                            : `Inventory Items (${filteredInventoryLookupItems.length}) — start typing above to filter`}
                        </span>
                      </div>
                      {filteredInventoryLookupItems.length > 0 ? (
                        <div className="max-h-52 overflow-y-auto divide-y divide-border/50">
                          {filteredInventoryLookupItems.slice(0, 60).map(p => {
                            const isSelected = selectedId === p.id;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => setSelectedId(p.id)}
                                className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                                  isSelected
                                    ? "bg-red-500/15 text-red-700 dark:text-red-300 font-bold"
                                    : "hover:bg-secondary/30 text-foreground"
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-semibold truncate">{p.name}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-secondary text-[10px] text-primary font-semibold shrink-0">
                                    {p.category || "General"}
                                  </span>
                                </div>
                                <div className="flex items-center gap-3 text-[11px] tabular-nums text-muted-foreground shrink-0">
                                  <span>{p.unit}</span>
                                  <span className="font-semibold text-foreground">MVR {fmtAmount(p.sellPrice)}</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="px-3 py-4 text-center text-xs text-muted-foreground italic">
                          No related inventory items found for &ldquo;{inventoryLookupQuery}&rdquo;.
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase">Select Record to Delete</label>
                    <Select
                      value={selectedId}
                      onChange={e => setSelectedId(e.target.value)}
                      className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                    >
                      <option value="">-- Choose Item to Destroy --</option>
                      {effectiveSubPage === "master-accounts-groups" && groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                      {effectiveSubPage === "master-accounts-ledger" && ledgers.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                      {effectiveSubPage === "master-accounts-customer" && customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                      {effectiveSubPage === "master-accounts-supplier" && suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                      {effectiveSubPage === "master-inventory-categories" && categories.map(c => <option key={c.id} value={c.id}>{c.name} (HSN {c.hsnCode})</option>)}
                      {effectiveSubPage === "master-inventory-unit" && units.map(u => <option key={u.id} value={u.id}>{u.fullName} ({u.shortName})</option>)}
                      {effectiveSubPage === "master-inventory-packing" && packings.map(pk => <option key={pk.id} value={pk.id}>{pk.name}</option>)}
                      {(effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") && godowns.map(g => <option key={g.id} value={g.id}>Godown {g.code}: {g.name}</option>)}
                      {effectiveSubPage.startsWith("master-users") && users.map(u => <option key={u.id} value={u.id}>{u.employeeName} ({u.role})</option>)}
                    </Select>
                  </>
                )}

                {selectedId ? (
                  <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-lg space-y-3 text-xs text-center tabular-nums">
                    <AlertTriangle className="text-red-500 mx-auto" size={32} />
                    <p className="font-bold text-red-600">WARNING: THIS IS AN IRREVERSIBLE OPERATION!</p>
                    {effectiveSubPage === "master-inventory-items" && (() => {
                      const targetItem = activeInventoryProducts.find(p => p.id === selectedId);
                      return targetItem ? (
                        <p className="font-semibold text-foreground">
                          Selected Item: <span className="text-red-600 font-bold">{targetItem.name}</span> ({targetItem.category || "General"})
                        </p>
                      ) : null;
                    })()}
                    <p className="text-muted-foreground">Deleting this master record will affect accounting ledger hierarchies and transactional references.</p>
                    <button
                      type="button"
                      onClick={handleDeleteRecord}
                      className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 font-bold transition-all cursor-pointer"
                    >
                      Confirm Permanent Deletion
                    </button>
                  </div>
                ) : (
                  <div className="text-center py-6 text-muted-foreground italic tabular-nums text-xs bg-card border border-border rounded-lg">
                    {effectiveSubPage === "master-inventory-items"
                      ? "Type above and click an item to prepare for deletion."
                      : "Select a record above to prepare for deletion."}
                  </div>
                )}
              </div>
            )}

            {/* CREATE & EDIT FORM MODES */}
            {(activeAction === "create" || activeAction === "edit") && (
              <div className="space-y-4 text-left">
                {activeAction === "edit" && effectiveSubPage === "master-inventory-items" && (
                  <div className="space-y-2.5">
                    <label className="block text-[10px] tabular-nums text-muted-foreground uppercase font-semibold">
                      Type Item Name to Edit
                    </label>
                    <div className="relative">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                      <input
                        type="text"
                        value={inventoryLookupQuery}
                        onChange={e => {
                          setInventoryLookupQuery(e.target.value);
                          if (!e.target.value.trim()) {
                            setSelectedId("");
                            setItemForm({
                              name: "", category: availableCategoryNames[0] || "", unit: "kg", packingType: "", packingTypes: [], buyPrice: 100, sellPrice: 150, gstPercent: 0,
                              packing1: "", price1: "", packing2: "", price2: "", packing3: "", price3: ""
                            });
                          }
                        }}
                        placeholder="Type item name, category, or unit to find related items..."
                        className="w-full pl-9 pr-8 py-2 border border-border rounded-lg bg-input-background text-foreground text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      {inventoryLookupQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setInventoryLookupQuery("");
                            setSelectedId("");
                            setItemForm({
                              name: "", category: availableCategoryNames[0] || "", unit: "kg", packingType: "", packingTypes: [], buyPrice: 100, sellPrice: 150, gstPercent: 0,
                              packing1: "", price1: "", packing2: "", price2: "", packing3: "", price3: ""
                            });
                          }}
                          aria-label="Clear search"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>

                    <div className="bg-card border border-border rounded-lg overflow-hidden">
                      <div className="px-3 py-1.5 bg-secondary/30 border-b border-border/60 flex items-center justify-between text-[10px] text-muted-foreground font-semibold">
                        <span>
                          {inventoryLookupQuery.trim()
                            ? `Related Items for "${inventoryLookupQuery.trim()}" (${filteredInventoryLookupItems.length})`
                            : `Inventory Items (${filteredInventoryLookupItems.length}) — start typing above to filter`}
                        </span>
                        {selectedId && (() => {
                          const targetItem = activeInventoryProducts.find(p => p.id === selectedId);
                          return targetItem ? (
                            <span className="text-amber-700 dark:text-amber-300 font-bold">
                              Editing: {targetItem.name}
                            </span>
                          ) : null;
                        })()}
                      </div>
                      {filteredInventoryLookupItems.length > 0 ? (
                        <div className="max-h-52 overflow-y-auto divide-y divide-border/50">
                          {filteredInventoryLookupItems.slice(0, 60).map(p => {
                            const isSelected = selectedId === p.id;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => setSelectedId(p.id)}
                                className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                                  isSelected
                                    ? "bg-amber-500/15 text-amber-800 dark:text-amber-200 font-bold"
                                    : "hover:bg-secondary/30 text-foreground"
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-semibold truncate">{p.name}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-secondary text-[10px] text-primary font-semibold shrink-0">
                                    {p.category || "General"}
                                  </span>
                                </div>
                                <div className="flex items-center gap-3 text-[11px] tabular-nums text-muted-foreground shrink-0">
                                  <span>{p.unit}</span>
                                  <span className="font-semibold text-foreground">MVR {fmtAmount(p.sellPrice)}</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="px-3 py-4 text-center text-xs text-muted-foreground italic">
                          No related inventory items found for &ldquo;{inventoryLookupQuery}&rdquo;.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <form onSubmit={handleActionSubmit} onKeyDown={handleFormKeyDown} className="space-y-4 text-left">
                  
                  {activeAction === "edit" && effectiveSubPage !== "master-inventory-items" && (
                    <div className="space-y-1 mb-3">
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase">Select Record to Edit</label>
                      <Select
                        value={selectedId}
                        onChange={e => setSelectedId(e.target.value)}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      >
                        <option value="">-- Choose Item to Load --</option>
                        {effectiveSubPage === "master-accounts-groups" && groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                        {effectiveSubPage === "master-accounts-ledger" && ledgers.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                        {effectiveSubPage === "master-accounts-customer" && customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        {effectiveSubPage === "master-accounts-supplier" && suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                        {effectiveSubPage === "master-inventory-categories" && categories.map(c => <option key={c.id} value={c.id}>{c.name} (HSN {c.hsnCode})</option>)}
                        {effectiveSubPage === "master-inventory-unit" && units.map(u => <option key={u.id} value={u.id}>{u.fullName} ({u.shortName})</option>)}
                        {effectiveSubPage === "master-inventory-packing" && packings.map(pk => <option key={pk.id} value={pk.id}>{pk.name}</option>)}
                        {(effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") && godowns.map(g => <option key={g.id} value={g.id}>Godown {g.code}: {g.name}</option>)}
                        {effectiveSubPage.startsWith("master-users") && users.map(u => <option key={u.id} value={u.id}>{u.employeeName} ({u.role})</option>)}
                      </Select>
                    </div>
                  )}

                {/* Form Input fields dynamically loaded by page */}
                {effectiveSubPage === "master-accounts-groups" && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Group Name</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Fixed Assets"
                        value={groupForm.name}
                        onChange={e => setGroupForm(prev => ({ ...prev, name: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Financial Classification / Parent Group</label>
                      <Select
                        value={groupForm.type}
                        onChange={e => setGroupForm(prev => ({ ...prev, type: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      >
                        <optgroup label="Primary Financial Classifications">
                          <option value="Asset">Asset</option>
                          <option value="Liability">Liability</option>
                          <option value="Income">Income</option>
                          <option value="Expense">Expense</option>
                          <option value="Equity">Equity</option>
                        </optgroup>
                        {groups.filter(g => activeAction !== "edit" || g.id !== selectedId).length > 0 && (
                          <optgroup label="User Created Master Groups">
                            {groups
                              .filter(g => activeAction !== "edit" || g.id !== selectedId)
                              .map(g => (
                                <option key={g.id} value={g.name}>
                                  {g.name} ({g.type || "Group"})
                                </option>
                              ))}
                          </optgroup>
                        )}
                      </Select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Group Description</label>
                      <input
                        type="text"
                        placeholder="Description details..."
                        value={groupForm.description}
                        onChange={e => setGroupForm(prev => ({ ...prev, description: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                  </div>
                )}

                {effectiveSubPage === "master-accounts-ledger" && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Ledger Account Name</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Office Equipment"
                        value={ledgerForm.name}
                        onChange={e => setLedgerForm(prev => ({ ...prev, name: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Parent Accounting Group</label>
                      <Select
                        value={ledgerForm.group}
                        onChange={e => setLedgerForm(prev => ({ ...prev, group: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      >
                        {groups.length === 0 ? (
                          <option value="">-- No groups created yet --</option>
                        ) : (
                          groups.map(g => <option key={g.id} value={g.name}>{g.name}</option>)
                        )}
                      </Select>
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Opening Balance (MVR)</label>
                      <input
                        type="number"
                        required
                        value={ledgerForm.openingBalance ?? ""}
                        onChange={e => setLedgerForm(prev => ({ ...prev, openingBalance: e.target.value === "" ? 0 : parseFloat(e.target.value) || 0 }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">General Description</label>
                      <input
                        type="text"
                        placeholder="Enter ledger description..."
                        value={ledgerForm.description}
                        onChange={e => setLedgerForm(prev => ({ ...prev, description: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                  </div>
                )}

                {effectiveSubPage === "master-accounts-customer" && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Customer Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="Name..."
                        value={customerForm.name}
                        onChange={e => setCustomerForm(prev => ({ ...prev, name: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Customer Email (Optional)</label>
                      <input
                        type="email"
                        placeholder="email@address.com"
                        value={customerForm.email}
                        onChange={e => setCustomerForm(prev => ({ ...prev, email: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                    <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Contact Number</label>
                        <input
                          type="tel"
                          placeholder="+960-XXX-XXXX"
                          value={customerForm.phone || ""}
                          onChange={e => setCustomerForm(prev => ({ ...prev, phone: e.target.value }))}
                          className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">WhatsApp Number</label>
                        <input
                          type="tel"
                          placeholder="+960-XXX-XXXX"
                          value={customerForm.whatsappNumber || ""}
                          onChange={e => setCustomerForm(prev => ({ ...prev, whatsappNumber: e.target.value }))}
                          className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Viber Number</label>
                        <input
                          type="tel"
                          placeholder="+960-XXX-XXXX"
                          value={customerForm.viberNumber || ""}
                          onChange={e => setCustomerForm(prev => ({ ...prev, viberNumber: e.target.value }))}
                          className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Viber ID (optional, for reminders)</label>
                      <input
                        type="text"
                        placeholder="Viber user id from the company bot"
                        value={customerForm.viberId || ""}
                        onChange={e => setCustomerForm(prev => ({ ...prev, viberId: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted-foreground font-medium mb-1">Tax GST Identification (GSTIN, optional)</label>
                      <input
                        type="text"
                        placeholder="GSTIN / TIN (optional)"
                        value={customerForm.gstNo}
                        onChange={e => setCustomerForm(prev => ({ ...prev, gstNo: e.target.value }))}
                        className={`w-full px-3 py-1.5 border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 tabular-nums font-semibold ${
                          duplicateCustomerGstMatches.length > 0
                            ? "border-amber-500 focus:ring-amber-500/30"
                            : "border-border focus:ring-ring"
                        }`}
                      />
                      <DuplicateGstWarningBanner
                        gstNo={customerForm.gstNo || ""}
                        matches={duplicateCustomerGstMatches}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Credit Limit (Days)</label>
                      <input
                        type="number"
                        min={0}
                        placeholder="e.g. 0 or 30"
                        value={customerForm.creditLimitDays ?? ""}
                        onChange={e => setCustomerForm(prev => ({ ...prev, creditLimitDays: sanitizeCreditDaysInput(e.target.value) }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Credit Limit (Amount)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="e.g. 0 or 100000"
                        value={customerForm.creditLimitAmount ?? ""}
                        onChange={e => setCustomerForm(prev => ({ ...prev, creditLimitAmount: sanitizeCreditAmountInput(e.target.value) }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-semibold text-primary"
                      />
                    </div>
                    <div className="md:col-span-2 space-y-2 border border-border/70 bg-secondary/10 p-3 rounded-lg">
                      <div className="flex items-center justify-between border-b border-border/40 pb-1.5">
                        <span className="text-[10px] tabular-nums text-muted-foreground font-bold flex items-center gap-1.5">
                          <SlidersHorizontal size={12} className="text-primary" />
                          Billing Physical Address (4 Input Lines)
                        </span>
                        <span className="text-[9px] tabular-nums text-muted-foreground">4 Distinct Address Line Inputs</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase mb-0.5 font-bold">Address Line 1 (Street / Building / House No.)</label>
                          <input
                            type="text"
                            placeholder="e.g. Rising Sun, Ground Floor"
                            value={addressLine1}
                            onChange={e => {
                              const val = e.target.value;
                              setAddressLine1(val);
                              const combined = [val, addressLine2, addressLine3, addressLine4].filter(Boolean).join(", ");
                              setCustomerForm(prev => ({ ...prev, address: combined }));
                            }}
                            className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase mb-0.5 font-bold">Address Line 2 (Area / Locality / Road Name)</label>
                          <input
                            type="text"
                            placeholder="e.g. Finifenmaa Goalhi"
                            value={addressLine2}
                            onChange={e => {
                              const val = e.target.value;
                              setAddressLine2(val);
                              const combined = [addressLine1, val, addressLine3, addressLine4].filter(Boolean).join(", ");
                              setCustomerForm(prev => ({ ...prev, address: combined }));
                            }}
                            className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase mb-0.5 font-bold">Address Line 3 (City / District / Region)</label>
                          <input
                            type="text"
                            placeholder="e.g. Malé"
                            value={addressLine3}
                            onChange={e => {
                              const val = e.target.value;
                              setAddressLine3(val);
                              const combined = [addressLine1, addressLine2, val, addressLine4].filter(Boolean).join(", ");
                              setCustomerForm(prev => ({ ...prev, address: combined }));
                            }}
                            className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase mb-0.5 font-bold">Address Line 4 (State / Postal Code)</label>
                          <input
                            type="text"
                            placeholder="e.g. 20014"
                            value={addressLine4}
                            onChange={e => {
                              const val = e.target.value;
                              setAddressLine4(val);
                              const combined = [addressLine1, addressLine2, addressLine3, val].filter(Boolean).join(", ");
                              setCustomerForm(prev => ({ ...prev, address: combined }));
                            }}
                            className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase mb-0.5 font-bold">Country</label>
                          <input
                            type="text"
                            placeholder="Maldives"
                            value={customerForm.country ?? DEFAULT_PARTNER_COUNTRY}
                            onChange={e => setCustomerForm(prev => ({ ...prev, country: e.target.value }))}
                            className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {effectiveSubPage === "master-accounts-supplier" && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Supplier Company Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="Supplier name..."
                        value={supplierForm.name}
                        onChange={e => setSupplierForm(prev => ({ ...prev, name: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Supplier Email (Optional)</label>
                      <input
                        type="email"
                        placeholder="supplier@company.com"
                        value={supplierForm.email}
                        onChange={e => setSupplierForm(prev => ({ ...prev, email: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Supplier Contact Phone</label>
                      <input
                        type="text"
                        placeholder="+960-XXX-XXXX"
                        value={supplierForm.phone}
                        onChange={e => setSupplierForm(prev => ({ ...prev, phone: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted-foreground font-medium mb-1">GST / Tax Registration (GSTIN, optional)</label>
                      <input
                        type="text"
                        placeholder="GSTIN / TIN (optional)"
                        value={supplierForm.gstNo}
                        onChange={e => setSupplierForm(prev => ({ ...prev, gstNo: e.target.value }))}
                        className={`w-full px-3 py-1.5 border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 tabular-nums font-semibold ${
                          duplicateSupplierGstMatches.length > 0
                            ? "border-amber-500 focus:ring-amber-500/30"
                            : "border-border focus:ring-ring"
                        }`}
                      />
                      <DuplicateGstWarningBanner
                        gstNo={supplierForm.gstNo || ""}
                        matches={duplicateSupplierGstMatches}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Currency (USD / MVR) *</label>
                      <div className="flex gap-2">
                        <Select
                          value={supplierForm.currency || "MVR"}
                          onChange={e => setSupplierForm(prev => ({ ...prev, currency: e.target.value as "USD" | "MVR" }))}
                          className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-ring"
                        >
                          <option value="MVR">MVR - Maldivian Rufiyaa</option>
                          <option value="USD">USD - US Dollar ($)</option>
                        </Select>
                        <div className="flex gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setSupplierForm(prev => ({ ...prev, currency: "USD" }))}
                            className={`px-2.5 py-1 rounded-lg border tabular-nums text-xs font-bold transition-all ${
                              supplierForm.currency === "USD"
                                ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                                : "bg-input-background text-muted-foreground border-border hover:bg-secondary/40"
                            }`}
                            title="Set to USD"
                          >
                            $ USD
                          </button>
                          <button
                            type="button"
                            onClick={() => setSupplierForm(prev => ({ ...prev, currency: "MVR" }))}
                            className={`px-2.5 py-1 rounded-lg border tabular-nums text-xs font-bold transition-all ${
                              (supplierForm.currency || "MVR") === "MVR"
                                ? "bg-primary text-white border-primary/25 shadow-sm"
                                : "bg-input-background text-muted-foreground border-border hover:bg-secondary/40"
                            }`}
                            title="Set to MVR"
                          >
                            MVR
                          </button>
                        </div>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Credit Limit (Days)</label>
                      <input
                        type="number"
                        min={0}
                        placeholder="e.g. 0 or 30"
                        value={supplierForm.creditLimitDays ?? ""}
                        onChange={e => setSupplierForm(prev => ({ ...prev, creditLimitDays: sanitizeCreditDaysInput(e.target.value) }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">
                        Credit Limit (Amount {supplierForm.currency === "USD" ? "$" : "MVR"})
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="e.g. 0 or 50000"
                        value={supplierForm.creditLimitAmount ?? ""}
                        onChange={e => setSupplierForm(prev => ({ ...prev, creditLimitAmount: sanitizeCreditAmountInput(e.target.value) }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-semibold text-primary"
                      />
                    </div>
                    <div className="md:col-span-2 space-y-2 border border-border/70 bg-secondary/10 p-3 rounded-lg">
                      <div className="flex items-center justify-between border-b border-border/40 pb-1.5">
                        <span className="text-[10px] tabular-nums text-muted-foreground font-bold flex items-center gap-1.5">
                          <SlidersHorizontal size={12} className="text-primary" />
                          Supplier Physical Address (4 Input Lines)
                        </span>
                        <span className="text-[9px] tabular-nums text-muted-foreground">4 Distinct Address Line Inputs</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase mb-0.5 font-bold">Address Line 1 (Building / Warehouse No.)</label>
                          <input
                            type="text"
                            placeholder="e.g. Warehouse 14, Industrial Area"
                            value={supAddressLine1}
                            onChange={e => {
                              const val = e.target.value;
                              setSupAddressLine1(val);
                              const combined = [val, supAddressLine2, supAddressLine3, supAddressLine4].filter(Boolean).join(", ");
                              setSupplierForm(prev => ({ ...prev, address: combined }));
                            }}
                            className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase mb-0.5 font-bold">Address Line 2 (Street / Locality / Road)</label>
                          <input
                            type="text"
                            placeholder="e.g. Spice Market Road"
                            value={supAddressLine2}
                            onChange={e => {
                              const val = e.target.value;
                              setSupAddressLine2(val);
                              const combined = [supAddressLine1, val, supAddressLine3, supAddressLine4].filter(Boolean).join(", ");
                              setSupplierForm(prev => ({ ...prev, address: combined }));
                            }}
                            className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase mb-0.5 font-bold">Address Line 3 (City / District / Region)</label>
                          <input
                            type="text"
                            placeholder="e.g. Kochi"
                            value={supAddressLine3}
                            onChange={e => {
                              const val = e.target.value;
                              setSupAddressLine3(val);
                              const combined = [supAddressLine1, supAddressLine2, val, supAddressLine4].filter(Boolean).join(", ");
                              setSupplierForm(prev => ({ ...prev, address: combined }));
                            }}
                            className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase mb-0.5 font-bold">Address Line 4 (State / Postal Code)</label>
                          <input
                            type="text"
                            placeholder="e.g. 20014"
                            value={supAddressLine4}
                            onChange={e => {
                              const val = e.target.value;
                              setSupAddressLine4(val);
                              const combined = [supAddressLine1, supAddressLine2, supAddressLine3, val].filter(Boolean).join(", ");
                              setSupplierForm(prev => ({ ...prev, address: combined }));
                            }}
                            className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-[9px] tabular-nums text-muted-foreground uppercase mb-0.5 font-bold">Country</label>
                          <input
                            type="text"
                            placeholder="Maldives"
                            value={supplierForm.country ?? DEFAULT_PARTNER_COUNTRY}
                            onChange={e => setSupplierForm(prev => ({ ...prev, country: e.target.value }))}
                            className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {effectiveSubPage === "master-inventory-items" && (
                  <div className="space-y-4 text-left">
                    <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                      <div>
                        <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Product Catalog Name *</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Cardamom Bold"
                          value={itemForm.name}
                          onChange={e => setItemForm(prev => ({ ...prev, name: e.target.value }))}
                          className={`w-full px-3 py-1.5 border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 font-semibold ${
                            duplicateCatalogProduct
                              ? "border-red-500 focus:ring-red-500/30"
                              : "border-border focus:ring-ring"
                          }`}
                        />
                        {duplicateCatalogProduct && (
                          <p className="mt-1 text-[10px] font-semibold text-red-600 leading-snug">
                            Duplicate item: &ldquo;{duplicateCatalogProduct.name}&rdquo; is already in the database and cannot be entered again.
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Product Category Group</label>
                        <InlineTypeaheadSelect
                          value={itemForm.category}
                          options={availableCategoryNames}
                          onChange={val => setItemForm(prev => ({ ...prev, category: val }))}
                          placeholder="Type letter (e.g. D)..."
                          emptyPlaceholder="-- No Categories (Create in Categories Master) --"
                          ariaLabel="Product Category Group"
                          className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Standard Billing Unit</label>
                        <Select
                          value={itemForm.unit}
                          onChange={e => setItemForm(prev => ({ ...prev, unit: e.target.value }))}
                          className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                        >
                          {units.map(u => (
                            <option key={u.id} value={u.shortName}>{u.shortName} ({u.fullName})</option>
                          ))}
                        </Select>
                      </div>
                      <div>
                        <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Standard Purchase Cost (MVR)</label>
                        <input
                          type="number"
                          step="any"
                          required
                          value={itemForm.buyPrice || ""}
                          onChange={e => setItemForm(prev => ({ ...prev, buyPrice: parseFloat(e.target.value) || 0 }))}
                          className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] tabular-nums text-primary uppercase mb-1 font-bold">GST Rate (%) *</label>
                        <Select
                          value={itemForm.gstPercent ?? 0}
                          onChange={e => setItemForm(prev => ({ ...prev, gstPercent: parseFloat(e.target.value) || 0 }))}
                          className="w-full px-3 py-1.5 border border-primary/25 focus:border-primary rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 tabular-nums font-bold shadow-sm"
                        >
                          <option value="0">0% (GST Free)</option>
                          <option value="5">5% GST</option>
                          <option value="8">8% GST</option>
                          <option value="12">12% GST</option>
                          <option value="18">18% GST</option>
                          <option value="28">28% GST</option>
                        </Select>
                      </div>
                    </div>

                    {/* 3 Packing Type Input Boxes & 3 Selling Price Input Boxes */}
                    <div className="border border-border bg-card/60 p-3.5 rounded-lg space-y-3">
                      <div className="flex items-center justify-between border-b border-border/60 pb-2">
                        <span className="text-xs tabular-nums font-bold text-foreground flex items-center gap-2">
                          <SlidersHorizontal size={14} className="text-primary animate-pulse" />
                          3 Packing Types & 3 Individual Selling Prices
                        </span>
                        <span className="text-[10px] tabular-nums font-bold text-primary bg-primary/10 px-2 py-0.5 rounded border border-primary/25">
                          Min. 1 Box Required • Pack 2 &amp; 3 Optional
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {/* Packing 1 & Selling Price 1 */}
                        <div className="bg-secondary/20 border border-border p-3 rounded-lg space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] tabular-nums font-bold text-primary uppercase">Packing Option 1</span>
                            <span className="text-[9px] tabular-nums text-muted-foreground font-bold">Pack 1</span>
                          </div>
                          <div>
                            <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Packing Type 1 *</label>
                            <input
                              type="text"
                              data-pack-slot="1"
                              data-pack-field="type"
                              placeholder="e.g. 50kg Sack"
                              value={itemForm.packing1 || ""}
                              onChange={e => setItemForm(prev => ({ ...prev, packing1: e.target.value }))}
                              className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                          </div>
                          <div>
                            <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Selling Price 1 (MVR) *</label>
                            <input
                              type="number"
                              step="any"
                              data-pack-slot="1"
                              data-pack-field="price"
                              placeholder="Selling price for Pack 1"
                              value={itemForm.price1 ?? ""}
                              onChange={e => setItemForm(prev => ({ ...prev, price1: e.target.value }))}
                              onBlur={() => notifyIfSellingPriceLower(itemForm.price1, "Packing Option 1", itemForm.packing1)}
                              className={`w-full px-2.5 py-1.5 border rounded-lg bg-input-background text-xs tabular-nums font-bold focus:outline-none focus:ring-2 ${
                                lowerPackingSellingPrices.price1
                                  ? "border-red-500 text-red-600 focus:ring-red-500/30"
                                  : "border-border text-primary focus:ring-ring"
                              }`}
                            />
                            {lowerPackingSellingPrices.price1 ? (
                              <p className="mt-1 text-[10px] font-semibold text-red-600 leading-snug">
                                Selling price is lower than Standard Purchase Cost (MVR {fmtAmount(Number(itemForm.buyPrice) || 0)}).
                              </p>
                            ) : activeAction === "create" &&
                              String(itemForm.price1 ?? "").trim() !== "" &&
                              parseFloat(String(itemForm.price1)) < (Number(itemForm.buyPrice) || 0) &&
                              isKgFractionalPacking(itemForm.unit, itemForm.packing1) ? (
                              <p className="mt-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 leading-snug">
                                Allowed for fractional kg packing ({itemForm.packing1}).
                              </p>
                            ) : null}
                          </div>
                        </div>

                        {/* Packing 2 & Selling Price 2 */}
                        <div className="bg-secondary/20 border border-border p-3 rounded-lg space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] tabular-nums font-bold text-primary uppercase">Packing Option 2</span>
                            <span className="text-[9px] tabular-nums text-muted-foreground font-bold">Pack 2</span>
                          </div>
                          <div>
                            <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Packing Type 2 (Optional)</label>
                            <input
                              type="text"
                              data-pack-slot="2"
                              data-pack-field="type"
                              placeholder="e.g. 25kg Bag"
                              value={itemForm.packing2 || ""}
                              onChange={e => setItemForm(prev => ({ ...prev, packing2: e.target.value }))}
                              className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                          </div>
                          <div>
                            <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Selling Price 2 (MVR)</label>
                            <input
                              type="number"
                              step="any"
                              data-pack-slot="2"
                              data-pack-field="price"
                              placeholder="Selling price for Pack 2"
                              value={itemForm.price2 ?? ""}
                              onChange={e => setItemForm(prev => ({ ...prev, price2: e.target.value }))}
                              onBlur={() => notifyIfSellingPriceLower(itemForm.price2, "Packing Option 2", itemForm.packing2)}
                              className={`w-full px-2.5 py-1.5 border rounded-lg bg-input-background text-xs tabular-nums font-bold focus:outline-none focus:ring-2 ${
                                lowerPackingSellingPrices.price2
                                  ? "border-red-500 text-red-600 focus:ring-red-500/30"
                                  : "border-border text-primary focus:ring-ring"
                              }`}
                            />
                            {lowerPackingSellingPrices.price2 ? (
                              <p className="mt-1 text-[10px] font-semibold text-red-600 leading-snug">
                                Selling price is lower than Standard Purchase Cost (MVR {fmtAmount(Number(itemForm.buyPrice) || 0)}).
                              </p>
                            ) : activeAction === "create" &&
                              String(itemForm.price2 ?? "").trim() !== "" &&
                              parseFloat(String(itemForm.price2)) < (Number(itemForm.buyPrice) || 0) &&
                              isKgFractionalPacking(itemForm.unit, itemForm.packing2) ? (
                              <p className="mt-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 leading-snug">
                                Allowed for fractional kg packing ({itemForm.packing2}).
                              </p>
                            ) : null}
                          </div>
                        </div>

                        {/* Packing 3 & Selling Price 3 */}
                        <div className="bg-secondary/20 border border-border p-3 rounded-lg space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] tabular-nums font-bold text-primary uppercase">Packing Option 3</span>
                            <span className="text-[9px] tabular-nums text-muted-foreground font-bold">Pack 3</span>
                          </div>
                          <div>
                            <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Packing Type 3 (Optional)</label>
                            <input
                              type="text"
                              data-pack-slot="3"
                              data-pack-field="type"
                              placeholder="e.g. 10kg Carton"
                              value={itemForm.packing3 || ""}
                              onChange={e => setItemForm(prev => ({ ...prev, packing3: e.target.value }))}
                              className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-ring"
                            />
                          </div>
                          <div>
                            <label className="block text-[9px] tabular-nums text-muted-foreground uppercase font-bold mb-1">Selling Price 3 (MVR)</label>
                            <input
                              type="number"
                              step="any"
                              data-pack-slot="3"
                              data-pack-field="price"
                              placeholder="Selling price for Pack 3"
                              value={itemForm.price3 ?? ""}
                              onChange={e => setItemForm(prev => ({ ...prev, price3: e.target.value }))}
                              onBlur={() => notifyIfSellingPriceLower(itemForm.price3, "Packing Option 3", itemForm.packing3)}
                              className={`w-full px-2.5 py-1.5 border rounded-lg bg-input-background text-xs tabular-nums font-bold focus:outline-none focus:ring-2 ${
                                lowerPackingSellingPrices.price3
                                  ? "border-red-500 text-red-600 focus:ring-red-500/30"
                                  : "border-border text-primary focus:ring-ring"
                              }`}
                            />
                            {lowerPackingSellingPrices.price3 ? (
                              <p className="mt-1 text-[10px] font-semibold text-red-600 leading-snug">
                                Selling price is lower than Standard Purchase Cost (MVR {fmtAmount(Number(itemForm.buyPrice) || 0)}).
                              </p>
                            ) : activeAction === "create" &&
                              String(itemForm.price3 ?? "").trim() !== "" &&
                              parseFloat(String(itemForm.price3)) < (Number(itemForm.buyPrice) || 0) &&
                              isKgFractionalPacking(itemForm.unit, itemForm.packing3) ? (
                              <p className="mt-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 leading-snug">
                                Allowed for fractional kg packing ({itemForm.packing3}).
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {effectiveSubPage === "master-inventory-categories" && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Category Name</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Fresh Produce"
                        value={categoryForm.name}
                        onChange={e => setCategoryForm(prev => ({ ...prev, name: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">HSN Code Prefix (Optional)</label>
                      <input
                        type="text"
                        placeholder="e.g. 0904"
                        value={categoryForm.hsnCode}
                        onChange={e => setCategoryForm(prev => ({ ...prev, hsnCode: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">GST Tax Rate %</label>
                      <input
                        type="number"
                        required
                        value={categoryForm.gstRate ?? ""}
                        onChange={e => setCategoryForm(prev => ({ ...prev, gstRate: e.target.value === "" ? 0 : parseInt(e.target.value, 10) || 0 }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Category Description</label>
                      <input
                        type="text"
                        placeholder="Scope details..."
                        value={categoryForm.description}
                        onChange={e => setCategoryForm(prev => ({ ...prev, description: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                  </div>
                )}

                {effectiveSubPage === "master-inventory-unit" && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Short Name Label</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. kg, box"
                        value={unitForm.shortName}
                        onChange={e => setUnitForm(prev => ({ ...prev, shortName: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Full Name Label</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Kilograms"
                        value={unitForm.fullName}
                        onChange={e => setUnitForm(prev => ({ ...prev, fullName: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Fraction Decimal Places</label>
                      <input
                        type="number"
                        required
                        value={unitForm.decimalPlaces || ""}
                        onChange={e => setUnitForm(prev => ({ ...prev, decimalPlaces: parseInt(e.target.value, 10) || 0 }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-semibold"
                      />
                    </div>
                  </div>
                )}

                {effectiveSubPage === "master-inventory-packing" && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Config Name</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Vacuum Pack 2kg"
                        value={packingForm.name}
                        onChange={e => setPackingForm(prev => ({ ...prev, name: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Capacity Limit Multiplier</label>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          required
                          value={packingForm.capacityKg || ""}
                          onChange={e => setPackingForm(prev => ({ ...prev, capacityKg: parseFloat(e.target.value) || 0 }))}
                          className="w-2/3 px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-semibold"
                        />
                        <Select
                          value={packingForm.capacityUnit || "kg"}
                          onChange={e => setPackingForm(prev => ({ ...prev, capacityUnit: e.target.value }))}
                          className="w-1/3 px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                        >
                          {units.map(u => (
                            <option key={u.id} value={u.shortName}>{u.shortName} ({u.fullName})</option>
                          ))}
                        </Select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Wrapping Material</label>
                      <input
                        type="text"
                        placeholder="e.g. Polyethylene foil"
                        value={packingForm.material}
                        onChange={e => setPackingForm(prev => ({ ...prev, material: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Usage Notes</label>
                      <input
                        type="text"
                        placeholder="Notes..."
                        value={packingForm.notes}
                        onChange={e => setPackingForm(prev => ({ ...prev, notes: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>

                    {/* Live Multiplier Preview Box for Packing Type Creation */}
                    <div className="md:col-span-2 p-3 bg-secondary/30 rounded-lg border border-border space-y-1.5 tabular-nums text-xs">
                      <div className="text-[10px] font-bold text-muted-foreground flex items-center justify-between">
                        <span>Live Capacity Multiplier & Cost Difference Preview</span>
                        <span className="text-blue-600 dark:text-blue-400 font-bold">{packingForm.capacityKg || 0} {packingForm.capacityUnit || "kg"} Capacity</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center pt-1 font-mono">
                        <div className="bg-card p-2 rounded-lg border border-border">
                          <span className="text-[9px] text-muted-foreground uppercase block font-bold">Standard Purchase Cost</span>
                          <span className="text-xs font-bold text-foreground">MVR {((packingForm.capacityKg || 1) * 100).toLocaleString("en-US")}</span>
                          <span className="text-[9px] text-muted-foreground block">(At MVR 100 base buy)</span>
                        </div>
                        <div className="bg-card p-2 rounded-lg border border-border">
                          <span className="text-[9px] text-primary uppercase block font-bold">Standard Sales Price</span>
                          <span className="text-xs font-bold text-primary">MVR {((packingForm.capacityKg || 1) * 150).toLocaleString("en-US")}</span>
                          <span className="text-[9px] text-primary block">(At MVR 150 base sell)</span>
                        </div>
                        <div className="bg-primary/10 p-2 rounded-lg border border-primary/25">
                          <span className="text-[9px] text-primary uppercase block font-bold">Sales Cost Difference</span>
                          <span className="text-xs font-extrabold text-primary">+MVR {((packingForm.capacityKg || 1) * 50).toLocaleString("en-US")}</span>
                          <span className="text-[9px] text-primary block">(Higher Sales Price)</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {(effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-left">
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Godown Code / Short ID *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. S, T, G1, GDN-19"
                        value={godownForm.code}
                        onChange={e => setGodownForm(prev => ({ ...prev, code: e.target.value.toUpperCase().trim() }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Godown / Warehouse Facility Name *</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Godown S - Spices Extension"
                        value={godownForm.name}
                        onChange={e => setGodownForm(prev => ({ ...prev, name: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Physical Location Address</label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Hulhumale Port Sector 4, Yard Area A"
                        value={godownForm.location}
                        onChange={e => setGodownForm(prev => ({ ...prev, location: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Climate & Temperature Control Zone</label>
                      <Select
                        value={godownForm.temperature}
                        onChange={e => setGodownForm(prev => ({ ...prev, temperature: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      >
                        <option value="22°C Spices Ambient">22°C Spices Ambient</option>
                        <option value="4°C Cold Storage">4°C Refrigerated Cold Vault</option>
                        <option value="12°C Controlled">12°C Controlled Temperate</option>
                        <option value="25°C Ambient Dry Storage">25°C Ambient Dry Storage</option>
                      </Select>
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Storage Capacity Limit (kg)</label>
                      <input
                        type="number"
                        required
                        placeholder="50000"
                        value={godownForm.capacityKg || ""}
                        onChange={e => setGodownForm(prev => ({ ...prev, capacityKg: parseFloat(e.target.value) || 0 }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring tabular-nums font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Warehouse Manager / Supervisor</label>
                      <input
                        type="text"
                        placeholder="e.g. Staff Name"
                        value={godownForm.managerName}
                        onChange={e => setGodownForm(prev => ({ ...prev, managerName: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Warehouse Operational Status</label>
                      <Select
                        value={godownForm.status}
                        onChange={e => setGodownForm(prev => ({ ...prev, status: e.target.value as any }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-bold"
                      >
                        <option value="Active">Active (Receiving & Dispatching)</option>
                        <option value="Maintenance">Maintenance (Audit in Progress)</option>
                        <option value="Full">Full (Maximum Capacity Reached)</option>
                      </Select>
                    </div>
                    <div>
                      <label className="block text-[10px] tabular-nums text-muted-foreground uppercase mb-1">Warehouse Notes & Remarks</label>
                      <input
                        type="text"
                        placeholder="e.g. Equipped with ethylene monitors"
                        value={godownForm.notes}
                        onChange={e => setGodownForm(prev => ({ ...prev, notes: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                  </div>
                )}

                {/* Submit Buttons */}
                <div className="flex justify-end gap-2 pt-2 border-t border-border/30">
                  {activeAction === "edit" ? (
                    <button
                      type="submit"
                      disabled={Boolean(duplicateCatalogProduct)}
                      title={duplicateCatalogProduct ? "Duplicate item already exists in database" : "Save Changes"}
                      className="px-4 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs tabular-nums font-bold transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-amber-500"
                    >
                      Save Changes
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={Boolean(duplicateCatalogProduct)}
                      title={duplicateCatalogProduct ? "Duplicate item already exists in database" : "Create Record"}
                      className="px-4 py-1.5 bg-primary hover:bg-primary/95 text-white rounded-lg text-xs tabular-nums font-bold transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary"
                    >
                      Create Record
                    </button>
                  )}
                </div>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Grid display table (Created Content below Create/Edit/Delete/Display controls) */}
      {effectiveSubPage !== "master-users-creation" && (
        <div className="bg-card border border-border rounded-lg p-4 shadow-sm overflow-hidden">
          <div className="text-[9px] tabular-nums text-muted-foreground font-bold mb-2.5">
            Active Registry Records
          </div>
          <div className="overflow-x-auto">
          {effectiveSubPage === "master-accounts-groups" && (
            <table className="w-full text-left tabular-nums text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-[10px] text-muted-foreground">
                  <th className="py-2">Group Name</th>
                  <th className="py-2">Financial Type</th>
                  <th className="py-2">Description</th>
                  <th className="py-2 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 text-foreground">
                {groups.map(g => (
                  <tr key={g.id} className="hover:bg-secondary/20">
                    <td className="py-2 font-bold">{g.name}</td>
                    <td className="py-2"><span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[10px]">{g.type}</span></td>
                    <td className="py-2 text-muted-foreground text-[11px] truncate max-w-[200px]">{g.description}</td>
                    <td className="py-2 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button type="button" onClick={() => { setActiveAction("edit"); setSelectedId(g.id); }} className="p-1 hover:bg-amber-500/10 text-amber-600 rounded transition-all" title="Edit Group"><Edit size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("display"); setSelectedId(g.id); }} className="p-1 hover:bg-blue-500/10 text-blue-600 rounded transition-all" title="Display Group"><Eye size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("delete"); setSelectedId(g.id); }} className="p-1 hover:bg-red-500/10 text-red-600 rounded transition-all" title="Delete Group"><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {effectiveSubPage === "master-accounts-ledger" && (
            <table className="w-full text-left tabular-nums text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-[10px] text-muted-foreground">
                  <th className="py-2">Ledger Account</th>
                  <th className="py-2">Parent Group</th>
                  <th className="py-2 text-right">Opening Bal (MVR)</th>
                  <th className="py-2 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 text-foreground">
                {ledgers.map(l => (
                  <tr key={l.id} className="hover:bg-secondary/20">
                    <td className="py-2 font-bold">{l.name}</td>
                    <td className="py-2 text-muted-foreground">{l.group}</td>
                    <td className="py-2 text-right font-semibold">{MASTER_INT_FMT.format(l.openingBalance)}</td>
                    <td className="py-2 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button type="button" onClick={() => { setActiveAction("edit"); setSelectedId(l.id); }} className="p-1 hover:bg-amber-500/10 text-amber-600 rounded transition-all" title="Edit Ledger"><Edit size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("display"); setSelectedId(l.id); }} className="p-1 hover:bg-blue-500/10 text-blue-600 rounded transition-all" title="Display Ledger"><Eye size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("delete"); setSelectedId(l.id); }} className="p-1 hover:bg-red-500/10 text-red-600 rounded transition-all" title="Delete Ledger"><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {effectiveSubPage === "master-accounts-customer" && (
            <table className="w-full text-left tabular-nums text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-[10px] text-muted-foreground bg-secondary/20">
                  <th className="py-2.5 px-4 text-left font-bold">Customer Account</th>
                  <th className="py-2.5 px-4 text-left font-bold">Phone</th>
                  <th className="py-2.5 px-4 text-left font-bold">GST Registration</th>
                  <th className="py-2.5 px-4 text-left font-bold">Credit Limit (Days)</th>
                  <th className="py-2.5 px-4 text-left font-bold">Credit Limit (MVR)</th>
                  <th className="py-2.5 px-4 text-left font-bold">Billing Address</th>
                  <th className="py-2.5 px-3 text-center font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 text-foreground">
                {customers.map(c => (
                  <tr key={c.id} className="hover:bg-secondary/30 transition-colors">
                    <td className="py-3 px-4 font-bold text-foreground">{c.name}</td>
                    <td className="py-3 px-4 text-muted-foreground">
                      <div>{c.phone || "N/A"}</div>
                      {(c.whatsappNumber || c.viberNumber) && (
                        <div className="text-[10px] text-muted-foreground/80 space-x-2 mt-0.5">
                          {c.whatsappNumber && <span>WA: {c.whatsappNumber}</span>}
                          {c.viberNumber && <span>Viber: {c.viberNumber}</span>}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-semibold text-muted-foreground">{c.gstNo || "N/A"}</td>
                    <td className="py-3 px-4 text-left font-bold text-amber-500 font-mono">
                      {c.creditLimitDays !== undefined && c.creditLimitDays !== null ? `${c.creditLimitDays} Days` : "0 Days"}
                    </td>
                    <td className="py-3 px-4 text-left font-bold text-primary font-mono">
                      {c.creditLimitAmount !== undefined && c.creditLimitAmount !== null ? `MVR ${MASTER_INT_FMT.format(c.creditLimitAmount)}` : "MVR 0"}
                    </td>
                    <td className="py-3 px-4 text-muted-foreground truncate max-w-[250px]">{c.address || "N/A"}</td>
                    <td className="py-3 px-3 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button type="button" onClick={() => { setActiveAction("edit"); setSelectedId(c.id); }} className="p-1 hover:bg-amber-500/10 text-amber-600 rounded transition-all" title="Edit Customer"><Edit size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("display"); setSelectedId(c.id); }} className="p-1 hover:bg-blue-500/10 text-blue-600 rounded transition-all" title="Display Customer"><Eye size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("delete"); setSelectedId(c.id); }} className="p-1 hover:bg-red-500/10 text-red-600 rounded transition-all" title="Delete Customer"><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {effectiveSubPage === "master-accounts-supplier" && (
            <table className="w-full text-left tabular-nums text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-[10px] text-muted-foreground bg-secondary/20">
                  <th className="py-2.5 px-4 text-left font-bold">Supplier Account</th>
                  <th className="py-2.5 px-3 text-center font-bold">Currency</th>
                  <th className="py-2.5 px-4 text-left font-bold">Phone</th>
                  <th className="py-2.5 px-4 text-left font-bold">Email</th>
                  <th className="py-2.5 px-4 text-left font-bold">GST Registration</th>
                  <th className="py-2.5 px-4 text-left font-bold">Credit Limit (Days)</th>
                  <th className="py-2.5 px-4 text-left font-bold">Credit Limit (Amount)</th>
                  <th className="py-2.5 px-4 text-left font-bold">Physical Address</th>
                  <th className="py-2.5 px-3 text-center font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 text-foreground">
                {suppliers.map(s => (
                  <tr key={s.id} className="hover:bg-secondary/30 transition-colors">
                    <td className="py-3 px-4 font-bold text-foreground">{s.name}</td>
                    <td className="py-3 px-3 text-center">
                      <span className={`px-2 py-0.5 rounded text-[10px] tabular-nums font-bold border ${s.currency === "USD" ? "bg-blue-500/10 text-blue-600 border-blue-500/30" : "bg-primary/10 text-primary border-primary/25"}`}>
                        {s.currency === "USD" ? "$ USD" : "MVR"}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-muted-foreground">{s.phone || "N/A"}</td>
                    <td className="py-3 px-4 text-muted-foreground">{(s as any).email || "N/A"}</td>
                    <td className="py-3 px-4 font-semibold text-muted-foreground">{s.gstNo || "N/A"}</td>
                    <td className="py-3 px-4 text-left font-bold text-amber-500 font-mono">
                      {s.creditLimitDays !== undefined && s.creditLimitDays !== null ? `${s.creditLimitDays} Days` : "0 Days"}
                    </td>
                    <td className="py-3 px-4 text-left font-bold text-primary font-mono">
                      {s.creditLimitAmount !== undefined && s.creditLimitAmount !== null ? `${s.currency === "USD" ? "$" : "MVR"} ${s.creditLimitAmount.toLocaleString()}` : "0"}
                    </td>
                    <td className="py-3 px-4 text-muted-foreground truncate max-w-[280px]">{s.address || "N/A"}</td>
                    <td className="py-3 px-3 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button type="button" onClick={() => { setActiveAction("edit"); setSelectedId(s.id); }} className="p-1 hover:bg-amber-500/10 text-amber-600 rounded transition-all" title="Edit Supplier"><Edit size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("display"); setSelectedId(s.id); }} className="p-1 hover:bg-blue-500/10 text-blue-600 rounded transition-all" title="Display Supplier"><Eye size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("delete"); setSelectedId(s.id); }} className="p-1 hover:bg-red-500/10 text-red-600 rounded transition-all" title="Delete Supplier"><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {effectiveSubPage === "master-inventory-items" && (
            <MasterItemsRegistryTable
              products={products}
              onEdit={handleRegistryEditItem}
              onDisplay={handleRegistryDisplayItem}
              onDelete={onDeleteProduct}
            />
          )}

          {effectiveSubPage === "master-inventory-categories" && (
            <table className="w-full text-left tabular-nums text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-[10px] text-muted-foreground">
                  <th className="py-2">Category Name</th>
                  <th className="py-2">HSN Code prefix</th>
                  <th className="py-2">Standard GST %</th>
                  <th className="py-2">Group Description</th>
                  <th className="py-2 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 text-foreground">
                {categories.map(c => (
                  <tr key={c.id} className="hover:bg-secondary/20">
                    <td className="py-2 font-bold">{c.name}</td>
                    <td className="py-2">{c.hsnCode}</td>
                    <td className="py-2 text-primary font-bold">{c.gstRate}%</td>
                    <td className="py-2 text-muted-foreground truncate max-w-[250px]">{c.description}</td>
                    <td className="py-2 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button type="button" onClick={() => { setActiveAction("edit"); setSelectedId(c.id); }} className="p-1 hover:bg-amber-500/10 text-amber-600 rounded transition-all" title="Edit Category"><Edit size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("display"); setSelectedId(c.id); }} className="p-1 hover:bg-blue-500/10 text-blue-600 rounded transition-all" title="Display Category"><Eye size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("delete"); setSelectedId(c.id); }} className="p-1 hover:bg-red-500/10 text-red-600 rounded transition-all" title="Delete Category"><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {effectiveSubPage === "master-inventory-unit" && (
            <table className="w-full text-left tabular-nums text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-[10px] text-muted-foreground">
                  <th className="py-2">Short Label</th>
                  <th className="py-2">Full Unit Label</th>
                  <th className="py-2">Fraction Decimals Allowed</th>
                  <th className="py-2 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 text-foreground">
                {units.map(u => (
                  <tr key={u.id} className="hover:bg-secondary/20">
                    <td className="py-2 font-bold text-primary">{u.shortName}</td>
                    <td className="py-2">{u.fullName}</td>
                    <td className="py-2 text-muted-foreground">{u.decimalPlaces} places</td>
                    <td className="py-2 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button type="button" onClick={() => { setActiveAction("edit"); setSelectedId(u.id); }} className="p-1 hover:bg-amber-500/10 text-amber-600 rounded transition-all" title="Edit Unit"><Edit size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("display"); setSelectedId(u.id); }} className="p-1 hover:bg-blue-500/10 text-blue-600 rounded transition-all" title="Display Unit"><Eye size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("delete"); setSelectedId(u.id); }} className="p-1 hover:bg-red-500/10 text-red-600 rounded transition-all" title="Delete Unit"><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {effectiveSubPage === "master-inventory-packing" && (
            <table className="w-full text-left tabular-nums text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-[10px] text-muted-foreground">
                  <th className="py-2">Packing Config Name</th>
                  <th className="py-2">Gross Capacity</th>
                  <th className="py-2">Material Compound</th>
                  <th className="py-2">General Usage Notes</th>
                  <th className="py-2 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 text-foreground">
                {packings.map(pk => (
                  <tr key={pk.id} className="hover:bg-secondary/20">
                    <td className="py-2 font-bold">{pk.name}</td>
                    <td className="py-2 font-semibold text-primary">{pk.capacityKg} {pk.capacityUnit || "kg"}</td>
                    <td className="py-2">{pk.material}</td>
                    <td className="py-2 text-muted-foreground truncate max-w-[200px]">{pk.notes}</td>
                    <td className="py-2 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button type="button" onClick={() => { setActiveAction("edit"); setSelectedId(pk.id); }} className="p-1 hover:bg-amber-500/10 text-amber-600 rounded transition-all" title="Edit Packing"><Edit size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("display"); setSelectedId(pk.id); }} className="p-1 hover:bg-blue-500/10 text-blue-600 rounded transition-all" title="Display Packing"><Eye size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("delete"); setSelectedId(pk.id); }} className="p-1 hover:bg-red-500/10 text-red-600 rounded transition-all" title="Delete Packing"><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {(effectiveSubPage === "master-inventory-godowns" || effectiveSubPage === "master-godowns") && (
            <table className="w-full text-left tabular-nums text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-[10px] text-muted-foreground bg-secondary/20">
                  <th className="py-2.5 px-3 text-left font-bold">Godown Code</th>
                  <th className="py-2.5 px-3 text-left font-bold">Facility Name</th>
                  <th className="py-2.5 px-3 text-left font-bold">Location Address</th>
                  <th className="py-2.5 px-3 text-left font-bold">Climate & Temp Zone</th>
                  <th className="py-2.5 px-3 text-right font-bold">Max Capacity</th>
                  <th className="py-2.5 px-3 text-left font-bold">Supervisor</th>
                  <th className="py-2.5 px-3 text-center font-bold">Status</th>
                  <th className="py-2.5 px-3 text-center font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 text-foreground">
                {godowns.map(g => (
                  <tr key={g.id} className="hover:bg-secondary/30 transition-colors">
                    <td className="py-2.5 px-3 font-bold text-primary font-mono">Godown {g.code}</td>
                    <td className="py-2.5 px-3 font-bold text-foreground">{g.name}</td>
                    <td className="py-2.5 px-3 text-muted-foreground truncate max-w-[200px]">{g.location}</td>
                    <td className="py-2.5 px-3 text-primary font-semibold">{g.temperature}</td>
                    <td className="py-2.5 px-3 text-right font-bold text-foreground font-mono">{g.capacityKg.toLocaleString()} kg</td>
                    <td className="py-2.5 px-3 text-muted-foreground font-semibold">{g.managerName || "N/A"}</td>
                    <td className="py-2.5 px-3 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tabular-nums border ${
                        g.status === "Active" ? "bg-primary/10 text-primary border-primary/25" :
                        g.status === "Maintenance" ? "bg-amber-500/10 text-amber-600 border-amber-500/30" :
                        "bg-red-500/10 text-red-600 border-red-500/30"
                      }`}>
                        {g.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button type="button" onClick={() => { setActiveAction("edit"); setSelectedId(g.id); }} className="p-1 hover:bg-amber-500/10 text-amber-600 rounded transition-all" title="Edit Godown"><Edit size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("display"); setSelectedId(g.id); }} className="p-1 hover:bg-blue-500/10 text-blue-600 rounded transition-all" title="Display Godown"><Eye size={14} /></button>
                        <button type="button" onClick={() => { setActiveAction("delete"); setSelectedId(g.id); }} className="p-1 hover:bg-red-500/10 text-red-600 rounded transition-all" title="Delete Godown"><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {effectiveSubPage === "master-users-status" && (
            <table className="w-full text-left tabular-nums text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-[10px] text-muted-foreground bg-secondary/20">
                  <th className="py-2.5 px-3">Emp ID</th>
                  <th className="py-2.5 px-3">Employee Name</th>
                  <th className="py-2.5 px-3">System Role</th>
                  <th className="py-2.5 px-3">Responsibilities Scope</th>
                  <th className="py-2.5 px-3 text-right">Total Salary</th>
                  <th className="py-2.5 px-3 text-center">Visa Expiry</th>
                  <th className="py-2.5 px-3 text-center">Access</th>
                  <th className="py-2.5 px-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 text-foreground">
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-4 text-center text-muted-foreground">Staff directory is empty for this branch. Use the form above to add an employee account.</td>
                  </tr>
                ) : (
                  users.map(u => {
                    return (
                      <tr key={u.id} className="hover:bg-secondary/20">
                        <td className="py-2.5 px-3 font-bold text-primary font-mono">{u.employeeId}</td>
                        <td className="py-2.5 px-3 font-semibold text-foreground">{u.employeeName}</td>
                        <td className="py-2.5 px-3 text-muted-foreground"><span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-bold text-[10px]">{u.role}</span></td>
                        <td className="py-2.5 px-3 text-foreground text-[11px] truncate max-w-[180px]">{u.responsibility || "General Responsibilities"}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-primary font-mono">MVR {u.totalSalary ? u.totalSalary.toLocaleString("en-US") : "0"}</td>
                        <td className="py-2.5 px-3 text-center text-muted-foreground font-mono">{formatDDMMYYYY(u.visaExpiry) || "N/A"}</td>
                        <td className="py-2.5 px-3 text-center">
                          {(() => {
                            const a = getAccessState(u);
                            const tone =
                              a.state === "active" ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/30"
                              : a.state === "scheduled" ? "bg-blue-500/10 text-blue-700 border-blue-500/30"
                              : "bg-red-500/10 text-red-600 border-red-500/30";
                            return <span className={`px-2 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap ${tone}`} title={u.accessEnd ? `Access ends ${formatAccessDate(u.accessEnd)}` : "Lifetime access"}>{a.label}</span>;
                          })()}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button type="button" onClick={() => { setActiveAction("edit"); setSelectedId(u.id); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="p-1 hover:bg-amber-500/10 text-amber-600 rounded transition-all" title="Edit Employee"><Edit size={14} /></button>
                            <button type="button" onClick={() => { setActiveAction("display"); setSelectedId(u.id); }} className="p-1 hover:bg-blue-500/10 text-blue-600 rounded transition-all" title="Display Employee"><Eye size={14} /></button>
                            <button type="button" onClick={() => { setActiveAction("delete"); setSelectedId(u.id); }} className="p-1 hover:bg-red-500/10 text-red-600 rounded transition-all" title="Delete Employee"><Trash2 size={14} /></button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
      )}

      {/* ── Granular Feature Access Permission Pop-up Modal ── */}
      {permissionModalFeature && (
        <div className="fixed inset-0 bg-[#0d1410]/60 flex items-center justify-center p-4 z-[110] animate-in fade-in duration-200">
          <div className="bg-card border border-border rounded-lg max-w-lg w-full p-5 shadow-2xl space-y-4 text-left font-sans relative">
            {/* Close Button */}
            <button
              type="button"
              onClick={() => setPermissionModalFeature(null)}
              className="absolute top-4 right-4 text-muted-foreground hover:text-foreground p-1.5 rounded-lg bg-secondary/50 hover:bg-secondary transition-colors cursor-pointer"
            >
              ✕
            </button>

            {/* Header */}
            <div className="flex items-center gap-3 border-b border-border/60 pb-3">
              <div className="p-2.5 rounded-lg bg-primary/10 border border-primary/20 text-2xl">
                {permissionModalFeature.icon}
              </div>
              <div>
                <span className="text-[10px] tabular-nums font-bold px-2 py-0.5 rounded bg-secondary text-muted-foreground block w-max mb-0.5">
                  {permissionModalFeature.category}
                </span>
                <h3 className="text-sm font-bold text-foreground font-mono">
                  {permissionModalFeature.name}
                </h3>
                <p className="text-[10px] text-muted-foreground tabular-nums">
                  {permissionModalFeature.description}
                </p>
              </div>
            </div>

            {/* Access Control Title */}
            <div>
              <span className="text-xs tabular-nums font-bold text-foreground block mb-1">
                Configure Feature Access Rights & Action Modes
              </span>
              <p className="text-[10px] text-muted-foreground tabular-nums">
                Select which actions this user is permitted to perform in <span className="font-bold text-foreground">{permissionModalFeature.name}</span>:
              </p>
            </div>

            {/* 3 Interactive Action Mode Option Cards */}
            {(() => {
              const featId = permissionModalFeature.id;
              const currentPerm = getFeaturePermission(featId);

              return (
                <div className="space-y-2.5 pt-1">
                  {/* 1. EDIT / CREATE OPTION */}
                  <div
                    onClick={() => updateFeaturePermission(featId, { edit: !currentPerm.edit })}
                    className={`p-3 rounded-lg border transition-all cursor-pointer flex items-center justify-between select-none ${
                      currentPerm.edit
                        ? "bg-primary/15 border-primary/25 shadow-xs"
                        : "bg-secondary/20 border-border/60 opacity-75 hover:opacity-100"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-md ${currentPerm.edit ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}>
                        <Edit size={15} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs tabular-nums font-extrabold uppercase text-foreground">
                            EDIT (CREATE & EDIT DATA)
                          </span>
                          {currentPerm.edit && (
                            <span className="text-[9px] tabular-nums font-bold px-1.5 py-0.2 rounded bg-primary/20 text-primary border border-primary/25">
                              ACTIVE
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-muted-foreground tabular-nums mt-0.5 leading-tight">
                          Make the user able to edit or create entries in this accessed feature.
                        </p>
                      </div>
                    </div>

                    <input
                      type="checkbox"
                      checked={currentPerm.edit}
                      onChange={() => updateFeaturePermission(featId, { edit: !currentPerm.edit })}
                      className="w-4 h-4 accent-primary rounded cursor-pointer shrink-0 ml-2"
                      onClick={e => e.stopPropagation()}
                    />
                  </div>

                  {/* 2. DISPLAY / VIEW ONLY OPTION */}
                  <div
                    onClick={() => updateFeaturePermission(featId, { display: !currentPerm.display })}
                    className={`p-3 rounded-lg border transition-all cursor-pointer flex items-center justify-between select-none ${
                      currentPerm.display
                        ? "bg-blue-500/15 border-blue-500/50 shadow-xs"
                        : "bg-secondary/20 border-border/60 opacity-75 hover:opacity-100"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-md ${currentPerm.display ? "bg-sky-600/15 text-sky-700 dark:text-sky-400" : "bg-muted text-muted-foreground"}`}>
                        <Eye size={15} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs tabular-nums font-extrabold uppercase text-foreground">
                            DISPLAY (READ ONLY VIEW)
                          </span>
                          {currentPerm.display && (
                            <span className="text-[9px] tabular-nums font-bold px-1.5 py-0.2 rounded bg-blue-500/20 text-blue-600 border border-blue-500/30">
                              ACTIVE
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-muted-foreground tabular-nums mt-0.5 leading-tight">
                          Make the user only see the accessed feature; not allowed for any edit or create option.
                        </p>
                      </div>
                    </div>

                    <input
                      type="checkbox"
                      checked={currentPerm.display}
                      onChange={() => updateFeaturePermission(featId, { display: !currentPerm.display })}
                      className="w-4 h-4 accent-blue-600 rounded cursor-pointer shrink-0 ml-2"
                      onClick={e => e.stopPropagation()}
                    />
                  </div>

                  {/* 3. DELETE OPTION */}
                  <div
                    onClick={() => updateFeaturePermission(featId, { delete: !currentPerm.delete })}
                    className={`p-3 rounded-lg border transition-all cursor-pointer flex items-center justify-between select-none ${
                      currentPerm.delete
                        ? "bg-rose-500/15 border-rose-500/50 shadow-xs"
                        : "bg-secondary/20 border-border/60 opacity-75 hover:opacity-100"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-md ${currentPerm.delete ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground"}`}>
                        <Trash2 size={15} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs tabular-nums font-extrabold uppercase text-foreground">
                            DELETE (DELETE SAVED DATA)
                          </span>
                          {currentPerm.delete && (
                            <span className="text-[9px] tabular-nums font-bold px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-600 border border-rose-500/30">
                              ACTIVE
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-muted-foreground tabular-nums mt-0.5 leading-tight">
                          Make the user able to delete any saved data in this accessed feature.
                        </p>
                      </div>
                    </div>

                    <input
                      type="checkbox"
                      checked={currentPerm.delete}
                      onChange={() => updateFeaturePermission(featId, { delete: !currentPerm.delete })}
                      className="w-4 h-4 accent-rose-600 rounded cursor-pointer shrink-0 ml-2"
                      onClick={e => e.stopPropagation()}
                    />
                  </div>

                  {/* Quick Action Presets Bar */}
                  <div className="flex items-center justify-between pt-2 border-t border-border/40">
                    <span className="text-[10px] tabular-nums text-muted-foreground font-bold uppercase">Quick Mode Presets:</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateFeaturePermission(featId, { edit: true, display: true, delete: true })}
                        className="px-2 py-1 bg-primary/10 hover:bg-primary/20 text-primary text-[9px] tabular-nums font-bold rounded border border-primary/25 transition-all cursor-pointer"
                      >
                        Full Access (Edit+Display+Delete)
                      </button>
                      <button
                        type="button"
                        onClick={() => updateFeaturePermission(featId, { edit: false, display: true, delete: false })}
                        className="px-2 py-1 bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 text-[9px] tabular-nums font-bold rounded border border-blue-500/30 transition-all cursor-pointer"
                      >
                        Display Only
                      </button>
                      <button
                        type="button"
                        onClick={() => updateFeaturePermission(featId, { edit: false, display: false, delete: false })}
                        className="px-2 py-1 bg-red-500/10 hover:bg-red-500/20 text-red-600 text-[9px] tabular-nums font-bold rounded border border-red-500/30 transition-all cursor-pointer"
                      >
                        Disable Feature
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Modal Actions */}
            <div className="pt-3 border-t border-border/60 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPermissionModalFeature(null)}
                className="px-4 py-2 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg tabular-nums text-xs font-bold transition-all shadow-md cursor-pointer"
              >
                ✓ Save Permissions & Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Digital Form Upload & Auto-Create Modal */}
      {formUploadModalType && (
        <MasterFormUploadModal
          open={Boolean(formUploadModalType)}
          formType={formUploadModalType}
          company={activeCompanyBranch}
          existingNames={
            formUploadModalType === "customer"
              ? customers.map((c) => c.name)
              : formUploadModalType === "supplier"
              ? suppliers.map((s) => s.name)
              : users.map((u) => u.employeeName)
          }
          existingCustomers={customers}
          existingSuppliers={suppliers}
          onClose={() => setFormUploadModalType(null)}
          onConfirmCreate={(data) => handleConfirmMasterFormCreate(formUploadModalType, data)}
        />
      )}
    </div>
  );
}
