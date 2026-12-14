import { useState, useEffect, useMemo } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from "recharts";
import { Package, TrendingUp, TrendingDown, Warehouse, ArrowDownToLine, ChevronRight, ChevronDown, Search, BarChart2, AlertTriangle, Printer, CreditCard, Building, Trash2, User, Coins, Edit, FileText, Download, Filter, CircleCheck, ShoppingCart, Receipt, History, ShieldCheck, Building2 } from "lucide-react";
import { toast } from "sonner";
import type { Godown, Category, Product, Customer, Supplier, StockEntry, Voucher, SpoilageRecord, Analytics } from "../types";
import { getPackingMultiplier } from "../packingUtils";
import SearchableSelect from "../components/SearchableSelect";
import {
  PRECONFIGURED_COMPANIES, getCompanyGodowns, getGodownDisplayName, getPreconfiguredCompanyGodowns, isFinancialEntry, normalizeToISODate, fmt, formatDDMMYYYY
} from "../utils/appUtils";
import {
  collectAllPhysicalStockGodowns,
  formatISOToDDMMYYYY,
  getExpiryBadgeStatus,
  getProductGodownBreakdown,
  resolveClosingSavedExpiries,
  resolveProductExpiryInfo,
  type ClosingStockRecordLike,
} from "../utils/physicalStockUtils";
import {
  DDMMYYYYDateInput, StatCard
} from "../components/SharedWidgets";

// ─── Cargo Spoilage Audit Report View ────────────────────────────────────────

export function SpoilageReportView({
  spoilages = [],
  products = [],
  activeCompanyId = localStorage.getItem("active_company_id") || "city_sales",
}: {
  spoilages: SpoilageRecord[];
  products: Product[];
  activeCompanyId?: string;
}) {
  const safeSpoilages = spoilages || [];
  const safeProducts = products || [];
  const [search, setSearch] = useState("");
  const [selectedGodown, setSelectedGodown] = useState<string>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const fmt = (val: number) => `MVR ${(val || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

  const filtered = useMemo(() => {
    return safeSpoilages.filter(s => {
      if (!s) return false;
      const pName = s.productName || "";
      const reason = s.reason || "";
      const spNo = s.spoilageNo || "";
      const matchSearch = pName.toLowerCase().includes(search.toLowerCase()) ||
        reason.toLowerCase().includes(search.toLowerCase()) ||
        spNo.toLowerCase().includes(search.toLowerCase());
      if (!matchSearch) return false;

      if (selectedGodown !== "all" && s.godown !== selectedGodown) return false;
      if (startDate && s.date < startDate) return false;
      if (endDate && s.date > endDate) return false;
      return true;
    });
  }, [safeSpoilages, search, selectedGodown, startDate, endDate]);

  const totalQtyLoss = filtered.reduce((acc, item) => acc + item.quantity, 0);
  const totalFinancialLoss = filtered.reduce((acc, item) => acc + item.totalLoss, 0);

  const exportPdf = async () => {
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF();
      doc.setFillColor(185, 28, 28);
      doc.rect(0, 0, 210, 24, "F");

      doc.setTextColor(255, 255, 255);
      doc.setFont("serif", "bold");
      doc.setFontSize(16);
      const activeCompName = PRECONFIGURED_COMPANIES.find(c => c && c.id === (localStorage.getItem("active_company_id") || "fb_evening"))?.name || "F&B Evening Store Pvt Ltd";
      doc.text(`${activeCompName.toUpperCase()} - CARGO SPOILAGE REPORT`, 14, 15);

      doc.setTextColor(30, 41, 59);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(`Total Incidents: ${filtered.length}`, 14, 34);
      doc.text(`Total Financial Loss: MVR ${totalFinancialLoss.toLocaleString("en-US")}`, 14, 40);
      doc.text(`Date Generated: ${formatDDMMYYYY(new Date())}`, 140, 34);

      let y = 50;
      doc.setFillColor(241, 245, 249);
      doc.rect(14, y, 182, 8, "F");
      doc.setFont("helvetica", "bold");
      doc.text("REF NO", 18, y + 5.5);
      doc.text("DATE", 50, y + 5.5);
      doc.text("PRODUCT", 80, y + 5.5);
      doc.text("GODOWN", 125, y + 5.5);
      doc.text("QTY", 150, y + 5.5);
      doc.text("LOSS (MVR)", 190, y + 5.5, { align: "right" });

      y += 8;
      doc.setFont("helvetica", "normal");
      filtered.forEach((row, idx) => {
        y += 7;
        if (y > 270) {
          doc.addPage();
          y = 20;
        }
        if (idx % 2 === 0) {
          doc.setFillColor(248, 250, 252);
          doc.rect(14, y - 1, 182, 6, "F");
        }
        doc.text(row.spoilageNo, 18, y + 3.5);
        doc.text(formatDDMMYYYY(row.date), 50, y + 3.5);
        doc.text(row.productName.slice(0, 20), 80, y + 3.5);
        doc.text(`Gdn ${row.godown}`, 125, y + 3.5);
        doc.text(`${row.quantity} ${row.unit}`, 150, y + 3.5);
        doc.text(`MVR ${row.totalLoss.toLocaleString("en-US")}`, 190, y + 3.5, { align: "right" });
      });

      doc.save(`spoilage_report_${Date.now()}.pdf`);
      toast.success("Exported Spoilage Report PDF!");
    } catch (e: any) {
      toast.error(`Export failed: ${e.message}`);
    }
  };

  return (
    <div className="space-y-5 font-mono">
      {/* Summary Cockpit */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-card border border-border p-4 rounded-lg space-y-1 shadow-sm">
          <span className="text-[10px] text-muted-foreground uppercase font-bold">Total Spoilage Incidents</span>
          <div className="text-2xl font-extrabold text-foreground">{filtered.length} Entries</div>
          <span className="text-[10px] text-muted-foreground">{totalQtyLoss} total units spoiled</span>
        </div>

        <div className="bg-card border border-border p-4 rounded-lg space-y-1 shadow-sm">
          <span className="text-[10px] text-red-600 uppercase font-bold">Total Financial Cost Loss</span>
          <div className="text-2xl font-extrabold text-red-600">{fmt(totalFinancialLoss)}</div>
          <span className="text-[10px] text-red-600/80">Acquisition cost loss</span>
        </div>

        <div className="bg-card border border-border p-4 rounded-lg space-y-1 shadow-sm">
          <span className="text-[10px] text-muted-foreground uppercase font-bold">Report Actions</span>
          <button
            type="button"
            onClick={exportPdf}
            className="w-full py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 shadow"
          >
            <Download size={14} /> Export Spoilage Report (PDF)
          </button>
        </div>
      </div>

      {/* Filter Controls */}
      <div className="bg-card border border-border p-4 rounded-lg flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[200px]">
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by product name, reason, ref #..."
            className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs"
          />
        </div>

        <select
          value={selectedGodown}
          onChange={e => setSelectedGodown(e.target.value)}
          className="px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold"
        >
          <option value="all">All Godowns</option>
          {getCompanyGodowns(activeCompanyId).map(g => (
            <option key={g} value={g}>Godown {g}</option>
          ))}
        </select>

        <DDMMYYYYDateInput
          allowClear
          wrapperClassName="w-36"
          value={startDate}
          onChange={setStartDate}
          ariaLabel="Spoilage report start date"
          className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs"
        />
        <span className="text-muted-foreground text-xs">to</span>
        <DDMMYYYYDateInput
          allowClear
          wrapperClassName="w-36"
          value={endDate}
          onChange={setEndDate}
          ariaLabel="Spoilage report end date"
          className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs"
        />
      </div>

      {/* Spoilages Table */}
      <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-secondary/40 border-b border-border text-[10px] uppercase text-muted-foreground font-bold">
              <th className="p-3">Ref No</th>
              <th className="p-3">Date</th>
              <th className="p-3">Product Name</th>
              <th className="p-3">Godown</th>
              <th className="p-3 text-right">Spoiled Qty</th>
              <th className="p-3 text-right">Unit Buy Rate</th>
              <th className="p-3 text-right">Total Loss (MVR)</th>
              <th className="p-3">Reason</th>
              <th className="p-3">Inspector</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-8 text-center text-muted-foreground">
                  Zero spoilage entries match the active date and branch filter.
                </td>
              </tr>
            ) : (
              filtered.map((s, i) => (
                <tr key={i} className="hover:bg-secondary/20">
                  <td className="p-3 font-bold text-red-600">{s.spoilageNo}</td>
                  <td className="p-3 text-muted-foreground">{formatDDMMYYYY(s.date)}</td>
                  <td className="p-3 font-semibold text-foreground">{s.productName}</td>
                  <td className="p-3 font-bold text-foreground">Godown {s.godown}</td>
                  <td className="p-3 text-right font-bold text-foreground">{s.quantity} {s.unit}</td>
                  <td className="p-3 text-right text-muted-foreground">{fmt(s.unitCost)}</td>
                  <td className="p-3 text-right font-extrabold text-red-600">{fmt(s.totalLoss)}</td>
                  <td className="p-3 text-muted-foreground text-[11px]">{s.reason}</td>
                  <td className="p-3 text-muted-foreground text-[11px]">{s.loggedBy || "N/A"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Financial Statements & Reports Cockpit ───────────────────────────────

function ReportsPage({
  entries,
  products,
  customers,
  suppliers,
  vouchers,
  spoilages = [],
  analytics,
  currentPage,
  setPage,
  onViewInvoice,
  onEditEntryFromHistory,
  onClearHistory,
  activeCompanyId = localStorage.getItem("active_company_id") || "city_sales",
}: {
  entries: StockEntry[];
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  vouchers: Voucher[];
  spoilages?: SpoilageRecord[];
  analytics: Analytics | null;
  currentPage: string;
  setPage: (p: string) => void;
  onViewInvoice: (inv: StockEntry) => void;
  onEditEntryFromHistory?: (entryOrRef: any) => void;
  onClearHistory?: () => void;
  activeCompanyId?: string;
}) {
  const [activeReportTab, setActiveReportTab] = useState<"sales-purchase" | "pl" | "bs" | "tb" | "ledger" | "group" | "payable" | "receivable" | "outstanding" | "closing-stock" | "day-book" | "spoilage" | "sales-person" | "purchase-person" | "under-cost" | "gst-submission">(() => {
    if (currentPage === "reports-pl") return "pl";
    if (currentPage === "reports-bs") return "bs";
    if (currentPage === "reports-tb") return "tb";
    if (currentPage === "reports-ledger") return "ledger";
    if (currentPage === "reports-group") return "group";
    if (currentPage === "reports-payable") return "payable";
    if (currentPage === "reports-receivable") return "receivable";
    if (currentPage === "reports-outstanding") return "outstanding";
    if (currentPage === "reports-closing-stock") return "closing-stock";
    if (currentPage === "reports-day-book") return "day-book";
    if (currentPage === "reports-spoilage") return "spoilage";
    if (currentPage === "reports-sales-person") return "sales-person";
    if (currentPage === "reports-purchase-person") return "purchase-person";
    if (currentPage === "reports-under-cost") return "under-cost";
    if (currentPage === "reports-gst-submission") return "gst-submission";
    return "sales-purchase";
  });

  useEffect(() => {
    if (currentPage === "reports-pl") setActiveReportTab("pl");
    else if (currentPage === "reports-bs") setActiveReportTab("bs");
    else if (currentPage === "reports-tb") setActiveReportTab("tb");
    else if (currentPage === "reports-ledger") setActiveReportTab("ledger");
    else if (currentPage === "reports-group") setActiveReportTab("group");
    else if (currentPage === "reports-payable") setActiveReportTab("payable");
    else if (currentPage === "reports-receivable") setActiveReportTab("receivable");
    else if (currentPage === "reports-outstanding") setActiveReportTab("outstanding");
    else if (currentPage === "reports-closing-stock") setActiveReportTab("closing-stock");
    else if (currentPage === "reports-day-book") setActiveReportTab("day-book");
    else if (currentPage === "reports-spoilage") setActiveReportTab("spoilage");
    else if (currentPage === "reports-sales-person") setActiveReportTab("sales-person");
    else if (currentPage === "reports-purchase-person") setActiveReportTab("purchase-person");
    else if (currentPage === "reports-under-cost") setActiveReportTab("under-cost");
    else if (currentPage === "reports-gst-submission") setActiveReportTab("gst-submission");
    else if (currentPage === "reports-sales-purchase" || currentPage === "reports-all" || currentPage === "reports") setActiveReportTab("sales-purchase");
  }, [currentPage]);

  const [reportType, setReportType] = useState<"all" | "out" | "in">("all");
  const [periodPreset, setPeriodPreset] = useState<"today" | "yesterday" | "this_week" | "this_month" | "last_30" | "all_time" | "custom">("today");
  
  const todayStr = useMemo(() => new Date().toISOString().split("T")[0], []);
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);

  const [selectedProductId, setSelectedProductId] = useState<string>("all");
  const [selectedGodown, setSelectedGodown] = useState<string>("all");
  const [searchPartner, setSearchPartner] = useState<string>("");

  // New report local states
  // Starts empty: the user types or picks the ledger to audit (no pre-selected default).
  const [selectedLedger, setSelectedLedger] = useState<string>("");
  const [payableSearch, setPayableSearch] = useState<string>("");
  const [receivableSearch, setReceivableSearch] = useState<string>("");
  const [selectedSalesPerson, setSelectedSalesPerson] = useState<string>("all");
  const [selectedPurchasePerson, setSelectedPurchasePerson] = useState<string>("all");
  const [salesPersonSearch, setSalesPersonSearch] = useState<string>("");
  const [purchasePersonSearch, setPurchasePersonSearch] = useState<string>("");
  const [undercostSearch, setUndercostSearch] = useState<string>("");
  const [undercostGodown, setUndercostGodown] = useState<string>("all");
  const [undercostLossFilter, setUndercostLossFilter] = useState<"all" | "high" | "critical">("all");
  const [employeesList, setEmployeesList] = useState<{ id: string; employeeName?: string; username: string; role: string }[]>([]);
  const [reportServerGodowns, setReportServerGodowns] = useState<Array<{ id?: string; code?: string; name?: string; location?: string }>>([]);
  const [reportClosingRecords, setReportClosingRecords] = useState<ClosingStockRecordLike[]>([]);

  useEffect(() => {
    let cancelled = false;
    const loadReportGodownsAndClosing = async () => {
      const targetCompanies =
        !activeCompanyId || activeCompanyId === "all"
          ? ["city_sales", "fb_evening", "fb_fihara", "annlee"]
          : [activeCompanyId];

      const fetchedGodowns: Array<{ id?: string; code?: string; name?: string; location?: string }> = [];
      const fetchedClosing: ClosingStockRecordLike[] = [];

      await Promise.all(
        targetCompanies.map(async (cId) => {
          const [gRes, cRes] = await Promise.all([
            fetch("/api/master/godowns", { headers: { "X-Company-Id": cId } }).catch(() => null),
            fetch("/api/features/closing-stocks", { headers: { "X-Company-Id": cId } }).catch(() => null),
          ]);
          if (gRes && gRes.ok) {
            const gRows = await gRes.json().catch(() => []);
            if (Array.isArray(gRows)) fetchedGodowns.push(...gRows);
          }
          if (cRes && cRes.ok) {
            const cRows = await cRes.json().catch(() => []);
            if (Array.isArray(cRows)) fetchedClosing.push(...cRows);
          }
        })
      );

      if (!cancelled) {
        setReportServerGodowns(fetchedGodowns);
        setReportClosingRecords(fetchedClosing);
      }
    };
    void loadReportGodownsAndClosing();
    return () => {
      cancelled = true;
    };
  }, [activeCompanyId]);
  const [expandedPlSections, setExpandedPlSections] = useState<Record<string, boolean>>({
    "1": true,
    "2": true,
    "3": true,
    "4": true,
  });
  const togglePlSection = (sectionKey: string) => {
    setExpandedPlSections(prev => ({ ...prev, [sectionKey]: !prev[sectionKey] }));
  };

  const [expandedBsSections, setExpandedBsSections] = useState<Record<string, boolean>>({
    assets: true,
    liabilities: true,
    equity: true,
    debtors: false,
    creditors: false,
    stock: false,
  });
  const toggleBsSection = (key: string) => {
    setExpandedBsSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const [expandedGroupSections, setExpandedGroupSections] = useState<Record<string, boolean>>({
    assets: true,
    equity: true,
    liabilities: true,
    income: true,
    expenses: true,
  });
  const toggleGroupSection = (key: string) => {
    setExpandedGroupSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem("master_users");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setEmployeesList(parsed);
      }
    } catch (err) {
      console.error("Failed to load employees for ReportsView", err);
    }
  }, []);

  const allSalesPersons = useMemo(() => {
    const fromUsers = employeesList
      .filter(u => u.role === "Sales Person")
      .map(u => u.employeeName || u.username);
    const fromEntries = (entries || [])
      .map(e => e.salesPerson)
      .filter((sp): sp is string => Boolean(sp && sp.trim()));
    return Array.from(new Set([...fromUsers, ...fromEntries])).filter(Boolean);
  }, [employeesList, entries]);

  const allPurchasePersons = useMemo(() => {
    const fromUsers = employeesList
      .filter(u => u.role === "Purchase Person")
      .map(u => u.employeeName || u.username);
    const fromEntries = (entries || [])
      .map(e => e.purchasePerson || e.salesPerson)
      .filter((pp): pp is string => Boolean(pp && pp.trim()));
    return Array.from(new Set([...fromUsers, ...fromEntries])).filter(Boolean);
  }, [employeesList, entries]);

  const ledgerDetails = useMemo(() => {
    const options = [
      "HDFC Bank A/C",
      "Petty Cash Account",
      "Owner's Capital Account",
      "Sales Account",
      "Purchase Account",
      "Operating Expenses & Wages",
      "Other Income Account",
      "Sundry Debtors (Customers)",
      "Sundry Creditors (Suppliers)",
      ...(customers || []).map(c => `Customer: ${c?.name || ""}`),
      ...(suppliers || []).map(s => `Supplier: ${s?.name || ""}`),
    ];
    // Ledgers created in Master Data → Accounts also appear in the list.
    try {
      const cId = localStorage.getItem("active_company_id") || "1";
      const raw = localStorage.getItem(`company_${cId}_master_ledgers`) || localStorage.getItem("master_ledgers");
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        const seen = new Set(options.map(o => o.toLowerCase().trim()));
        parsed.forEach((l: any) => {
          const name = String(l?.name || "").trim();
          if (name && !seen.has(name.toLowerCase())) { seen.add(name.toLowerCase()); options.push(name); }
        });
      }
    } catch (e) {}

    if (!selectedLedger.trim()) {
      return { options, initialBalance: 0, balanceType: "Dr" as "Dr" | "Cr", finalTxs: [] as { date: string; ref: string; type: string; dr: number; cr: number; balance: number }[] };
    }

    let initialBalance = 0;
    let balanceType: "Dr" | "Cr" = "Dr";

    try {
      const activeCompanyId = localStorage.getItem("active_company_id") || "1";
      const scopedKey = `company_${activeCompanyId}_master_ledgers`;
      const storedLedgers = localStorage.getItem(scopedKey) || localStorage.getItem("master_ledgers");
      if (storedLedgers) {
        const parsed = JSON.parse(storedLedgers);
        if (Array.isArray(parsed)) {
          const selLower = selectedLedger.toLowerCase().trim();
          const foundLedger = parsed.find((l: any) => l && l.name && (
            l.name.toLowerCase().trim() === selLower ||
            (selLower.includes("bank") && l.name.toLowerCase().includes("bank")) ||
            (selLower.includes("cash") && l.name.toLowerCase().includes("cash")) ||
            (selLower.includes("capital") && l.name.toLowerCase().includes("capital"))
          ));
          if (foundLedger && typeof foundLedger.openingBalance === "number") {
            initialBalance = foundLedger.openingBalance;
            if (selLower.includes("capital") || selLower.includes("creditor") || selLower.includes("sales") || selLower.includes("income")) {
              balanceType = "Cr";
            }
          }
        }
      }
    } catch (e) {}

    if (selectedLedger === "Owner's Capital Account" || selectedLedger === "Sundry Creditors (Suppliers)" || selectedLedger === "Sales Account" || selectedLedger === "Other Income Account") {
      balanceType = "Cr";
    }

    const isCustomer = selectedLedger.startsWith("Customer: ");
    const isSupplier = selectedLedger.startsWith("Supplier: ");
    const targetPartner = isCustomer ? selectedLedger.replace("Customer: ", "") : isSupplier ? selectedLedger.replace("Supplier: ", "") : "";

    const txs: { date: string; ref: string; type: string; dr: number; cr: number; balance: number }[] = [];

    const customerNames = new Set((customers || []).map(c => (c?.name || "").toLowerCase().trim()));
    const supplierNames = new Set((suppliers || []).map(s => (s?.name || "").toLowerCase().trim()));

    (entries || []).forEach(e => {
      if (!isFinancialEntry(e)) return;
      const amt = e.grandTotal || 0;
      const pays = e.payments && e.payments.length > 0 ? e.payments : [{ method: e.paymentType || "cash", amount: amt }];
      const partnerMatch = (e.partner || "").toLowerCase().trim() === targetPartner.toLowerCase().trim();

      if (e.type === "out") {
        if (selectedLedger === "Sales Account") {
          txs.push({ date: e.date, ref: e.invoiceNo || e.id, type: "Sales Invoice", dr: 0, cr: amt, balance: 0 });
        }

        pays.forEach(p => {
          const pAmt = p.amount;
          if (selectedLedger === "Petty Cash Account" && p.method === "cash") {
            txs.push({ date: e.date, ref: e.invoiceNo || e.id, type: "Sales Cash Settle", dr: pAmt, cr: 0, balance: 0 });
          } else if (selectedLedger === "HDFC Bank A/C" && (p.method === "card" || p.method === "transfer")) {
            txs.push({ date: e.date, ref: e.invoiceNo || e.id, type: "Sales Bank Settle", dr: pAmt, cr: 0, balance: 0 });
          } else if (selectedLedger === "Sundry Debtors (Customers)" && p.method === "credit") {
            txs.push({ date: e.date, ref: e.invoiceNo || e.id, type: `Sales Credit - ${e.partner}`, dr: pAmt, cr: 0, balance: 0 });
          } else if (isCustomer && partnerMatch && p.method === "credit") {
            txs.push({ date: e.date, ref: e.invoiceNo || e.id, type: "Credit Sale Invoice", dr: pAmt, cr: 0, balance: 0 });
          }
        });
      } else if (e.type === "in") {
        if (selectedLedger === "Purchase Account") {
          txs.push({ date: e.date, ref: e.invoiceNo || e.id, type: "Purchase Invoice", dr: amt, cr: 0, balance: 0 });
        }

        pays.forEach(p => {
          const pAmt = p.amount;
          if (selectedLedger === "Petty Cash Account" && p.method === "cash") {
            txs.push({ date: e.date, ref: e.invoiceNo || e.id, type: "Purchase Cash Settle", dr: 0, cr: pAmt, balance: 0 });
          } else if (selectedLedger === "HDFC Bank A/C" && (p.method === "card" || p.method === "transfer")) {
            txs.push({ date: e.date, ref: e.invoiceNo || e.id, type: "Purchase Bank Settle", dr: 0, cr: pAmt, balance: 0 });
          } else if (selectedLedger === "Sundry Creditors (Suppliers)" && p.method === "credit") {
            txs.push({ date: e.date, ref: e.invoiceNo || e.id, type: `Purchase Credit - ${e.partner}`, dr: 0, cr: pAmt, balance: 0 });
          } else if (isSupplier && partnerMatch && p.method === "credit") {
            txs.push({ date: e.date, ref: e.invoiceNo || e.id, type: "Credit Purchase Invoice", dr: 0, cr: pAmt, balance: 0 });
          }
        });
      }
    });

    (vouchers || []).forEach(v => {
      const amt = v.amount || 0;
      const creditAccLower = (v.creditAccount || "").toLowerCase().trim();
      const debitAccLower = (v.debitAccount || "").toLowerCase().trim();

      if (v.type === "payment") {
        if (selectedLedger === "Petty Cash Account" && v.mode === "cash") {
          txs.push({ date: v.date, ref: v.voucherNo || v.id, type: `Payment - ${v.debitAccount}`, dr: 0, cr: amt, balance: 0 });
        } else if (selectedLedger === "HDFC Bank A/C" && v.mode !== "cash") {
          txs.push({ date: v.date, ref: v.voucherNo || v.id, type: `Payment - ${v.debitAccount}`, dr: 0, cr: amt, balance: 0 });
        }

        const isSupp = supplierNames.has(debitAccLower) || debitAccLower.includes("creditor") || debitAccLower.includes("supplier");
        if (isSupp) {
          if (selectedLedger === "Sundry Creditors (Suppliers)") {
            txs.push({ date: v.date, ref: v.voucherNo || v.id, type: `Supplier Payment - ${v.debitAccount}`, dr: amt, cr: 0, balance: 0 });
          } else if (isSupplier && debitAccLower === targetPartner.toLowerCase().trim()) {
            txs.push({ date: v.date, ref: v.voucherNo || v.id, type: "Cash/Bank Payment Made", dr: amt, cr: 0, balance: 0 });
          }
        } else {
          if (selectedLedger === "Operating Expenses & Wages") {
            txs.push({ date: v.date, ref: v.voucherNo || v.id, type: `Expense - ${v.debitAccount}`, dr: amt, cr: 0, balance: 0 });
          }
        }
      } else if (v.type === "receipt") {
        if (selectedLedger === "Petty Cash Account" && v.mode === "cash") {
          txs.push({ date: v.date, ref: v.voucherNo || v.id, type: `Receipt - ${v.creditAccount}`, dr: amt, cr: 0, balance: 0 });
        } else if (selectedLedger === "HDFC Bank A/C" && v.mode !== "cash") {
          txs.push({ date: v.date, ref: v.voucherNo || v.id, type: `Receipt - ${v.creditAccount}`, dr: amt, cr: 0, balance: 0 });
        }

        const isCust = customerNames.has(creditAccLower) || creditAccLower.includes("debtor") || creditAccLower.includes("customer");
        if (isCust) {
          if (selectedLedger === "Sundry Debtors (Customers)") {
            txs.push({ date: v.date, ref: v.voucherNo || v.id, type: `Customer Payment - ${v.creditAccount}`, dr: 0, cr: amt, balance: 0 });
          } else if (isCustomer && creditAccLower === targetPartner.toLowerCase().trim()) {
            txs.push({ date: v.date, ref: v.voucherNo || v.id, type: "Cash/Bank Receipt Received", dr: 0, cr: amt, balance: 0 });
          }
        } else {
          if (selectedLedger === "Other Income Account") {
            txs.push({ date: v.date, ref: v.voucherNo || v.id, type: `Income - ${v.creditAccount}`, dr: 0, cr: amt, balance: 0 });
          }
        }
      } else if (v.type === "contra" || v.type === "usd_contra") {
        const isUsd = v.type === "usd_contra";
        const depLabel = isUsd ? "USD Contra Deposit" : "Contra Deposit";
        const wdrLabel = isUsd ? "USD Contra Withdrawal" : "Contra Withdrawal";
        if (selectedLedger === "HDFC Bank A/C" || selectedLedger.toLowerCase().includes("bank")) {
          if (debitAccLower.includes("bank")) txs.push({ date: v.date, ref: v.voucherNo || v.id, type: depLabel, dr: amt, cr: 0, balance: 0 });
          else txs.push({ date: v.date, ref: v.voucherNo || v.id, type: wdrLabel, dr: 0, cr: amt, balance: 0 });
        } else if (selectedLedger === "Petty Cash Account" || selectedLedger.toLowerCase().includes("cash")) {
          if (debitAccLower.includes("cash")) txs.push({ date: v.date, ref: v.voucherNo || v.id, type: depLabel, dr: amt, cr: 0, balance: 0 });
          else txs.push({ date: v.date, ref: v.voucherNo || v.id, type: wdrLabel, dr: 0, cr: amt, balance: 0 });
        }
      } else if (v.type === "journal") {
        if (debitAccLower === selectedLedger.toLowerCase() || 
            (selectedLedger === "Operating Expenses & Wages" && (debitAccLower.includes("rent") || debitAccLower.includes("expense") || debitAccLower.includes("salary") || debitAccLower.includes("wage"))) ||
            (selectedLedger === "Sundry Creditors (Suppliers)" && (debitAccLower.includes("creditors") || supplierNames.has(debitAccLower))) ||
            (selectedLedger === "Sundry Debtors (Customers)" && (debitAccLower.includes("debtors") || customerNames.has(debitAccLower))) ||
            (selectedLedger === "HDFC Bank A/C" && debitAccLower.includes("bank")) ||
            (selectedLedger === "Petty Cash Account" && debitAccLower.includes("cash")) ||
            (isSupplier && debitAccLower === targetPartner.toLowerCase().trim()) ||
            (isCustomer && debitAccLower === targetPartner.toLowerCase().trim())) {
          txs.push({ date: v.date, ref: v.voucherNo || v.id, type: `Journal JV (Dr) - ${v.creditAccount}`, dr: amt, cr: 0, balance: 0 });
        }

        if (creditAccLower === selectedLedger.toLowerCase() ||
            (selectedLedger === "Owner's Capital Account" && creditAccLower.includes("capital")) ||
            (selectedLedger === "Sundry Creditors (Suppliers)" && (creditAccLower.includes("creditors") || supplierNames.has(creditAccLower))) ||
            (selectedLedger === "Sundry Debtors (Customers)" && (creditAccLower.includes("debtors") || customerNames.has(creditAccLower))) ||
            (selectedLedger === "Other Income Account" && (creditAccLower.includes("income") || creditAccLower.includes("sales"))) ||
            (selectedLedger === "HDFC Bank A/C" && creditAccLower.includes("bank")) ||
            (selectedLedger === "Petty Cash Account" && creditAccLower.includes("cash")) ||
            (isSupplier && creditAccLower === targetPartner.toLowerCase().trim()) ||
            (isCustomer && creditAccLower === targetPartner.toLowerCase().trim())) {
          txs.push({ date: v.date, ref: v.voucherNo || v.id, type: `Journal JV (Cr) - ${v.debitAccount}`, dr: 0, cr: amt, balance: 0 });
        }
      }
    });

    txs.sort((a, b) => a.date.localeCompare(b.date));

    let currentBal = initialBalance;
    const finalTxs = txs.map(t => {
      if (balanceType === "Dr") {
        currentBal = currentBal + t.dr - t.cr;
      } else {
        currentBal = currentBal + t.cr - t.dr;
      }
      return { ...t, balance: currentBal };
    });

    return { options, initialBalance, balanceType, finalTxs };
  }, [selectedLedger, entries, vouchers, customers, suppliers]);

  const handlePresetChange = (preset: typeof periodPreset) => {
    setPeriodPreset(preset);
    if (preset === "today") {
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === "yesterday") {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      const yStr = y.toISOString().split("T")[0];
      setStartDate(yStr);
      setEndDate(yStr);
    } else if (preset === "this_week") {
      const w = new Date();
      const day = w.getDay() || 7;
      w.setDate(w.getDate() - day + 1);
      setStartDate(w.toISOString().split("T")[0]);
      setEndDate(todayStr);
    } else if (preset === "this_month") {
      const m = new Date();
      m.setDate(1);
      setStartDate(m.toISOString().split("T")[0]);
      setEndDate(todayStr);
    } else if (preset === "last_30") {
      const l = new Date();
      l.setDate(l.getDate() - 30);
      setStartDate(l.toISOString().split("T")[0]);
      setEndDate(todayStr);
    } else if (preset === "all_time") {
      setStartDate("2020-01-01");
      setEndDate(todayStr);
    }
  };

  const normalizeToISODate = (dStr: string): string => {
    if (!dStr) return "";
    dStr = dStr.trim();
    if (/^\d{2}[\/\-]\d{2}[\/\-]\d{4}$/.test(dStr)) {
      const parts = dStr.split(/[\/\-]/);
      return `${parts[2]}-${parts[1]}-${parts[0]}`;
    }
    if (/^\d{4}[\/\-]\d{2}[\/\-]\d{2}$/.test(dStr)) {
      const parts = dStr.split(/[\/\-]/);
      return `${parts[0]}-${parts[1]}-${parts[2]}`;
    }
    return dStr;
  };

  const isDateWithinRange = (dStr: string, startIso?: string, endIso?: string): boolean => {
    if (!dStr) return true;
    const iso = normalizeToISODate(dStr);
    if (startIso) {
      const sIso = normalizeToISODate(startIso);
      if (iso < sIso) return false;
    }
    if (endIso) {
      const eIso = normalizeToISODate(endIso);
      if (iso > eIso) return false;
    }
    return true;
  };

  // Filter entries based on selections
  const filteredEntries = useMemo(() => {
    return entries.filter(e => {
      if (!isFinancialEntry(e)) return false;
      if (reportType !== "all" && e.type !== reportType) return false;
      if (periodPreset !== "all_time" && (startDate || endDate)) {
        if (!isDateWithinRange(e.date, startDate, endDate)) return false;
      }

      if (selectedProductId !== "all") {
        if (e.items && e.items.length > 0) {
          if (!e.items.some(item => item.productId === selectedProductId)) return false;
        } else if (e.productId !== selectedProductId) {
          return false;
        }
      }

      if (selectedGodown !== "all") {
        if (e.items && e.items.length > 0) {
          if (!e.items.some(item => item.godown === selectedGodown)) return false;
        } else if (e.godown !== selectedGodown) {
          return false;
        }
      }

      if (searchPartner.trim()) {
        const q = searchPartner.toLowerCase().trim();
        if (!e.partner.toLowerCase().includes(q)) return false;
      }

      return true;
    });
  }, [entries, reportType, startDate, endDate, periodPreset, selectedProductId, selectedGodown, searchPartner]);

  // Compute Aggregates & KPIs
  const kpis = useMemo(() => {
    let totalSales = 0;
    let totalPurchase = 0;
    let salesCount = 0;
    let purchaseCount = 0;
    let totalQty = 0;

    filteredEntries.forEach(e => {
      const amount = (typeof e.grandTotal === "number" && e.grandTotal > 0)
        ? e.grandTotal
        : (e.items && e.items.length > 0)
          ? e.items.reduce((sum, item) => sum + (item.grandTotal || item.subTotal || ((item.quantity || 0) * (item.pricePerUnit || 0) * 1.12)), 0)
          : (e.subTotal ? e.subTotal * 1.12 : (e.quantity || 0) * (e.pricePerUnit || 0) * 1.12);
      const qty = e.items ? e.items.reduce((sum, item) => sum + item.quantity, 0) : (e.quantity || 0);

      totalQty += qty;
      if (e.type === "out") {
        totalSales += amount;
        salesCount++;
      } else {
        totalPurchase += amount;
        purchaseCount++;
      }
    });

    const netProfit = totalSales - totalPurchase;
    const marginPercent = totalSales > 0 ? ((netProfit / totalSales) * 100).toFixed(1) : "0.0";

    return {
      totalSales,
      totalPurchase,
      salesCount,
      purchaseCount,
      totalCount: filteredEntries.length,
      netProfit,
      marginPercent,
      totalQty
    };
  }, [filteredEntries]);

  // Calculate day difference for manual selection badge
  const daysDifference = useMemo(() => {
    if (!startDate || !endDate) return null;
    const start = new Date(startDate);
    const end = new Date(endDate);
    const diffTime = Math.abs(end.getTime() - start.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
    return diffDays;
  }, [startDate, endDate]);

  // Chart Data: Group by Date
  const chartData = useMemo(() => {
    const map: Record<string, { date: string; sales: number; purchase: number }> = {};

    filteredEntries.forEach(e => {
      const d = e.date;
      if (!map[d]) {
        map[d] = { date: d, sales: 0, purchase: 0 };
      }
      const amount = (typeof e.grandTotal === "number" && e.grandTotal > 0)
        ? e.grandTotal
        : (e.items && e.items.length > 0)
          ? e.items.reduce((sum, item) => sum + (item.grandTotal || item.subTotal || ((item.quantity || 0) * (item.pricePerUnit || 0) * 1.12)), 0)
          : (e.subTotal ? e.subTotal * 1.12 : (e.quantity || 0) * (e.pricePerUnit || 0) * 1.12);
      if (e.type === "out") {
        map[d].sales += amount;
      } else {
        map[d].purchase += amount;
      }
    });

    return Object.values(map).sort((a, b) => a.date.localeCompare(b.date));
  }, [filteredEntries]);

  // ── Financial Calculators (P&L, Balance Sheet, Trial Balance) ──────────────

  const doubleEntryBalances = useMemo(() => {
    const runLedgers = (start?: string, end?: string) => {
      let cashDr = 0, cashCr = 0;
      let bankDr = 0, bankCr = 0;
      let capitalDr = 0, capitalCr = 0;
      let debtorsDr = 0, debtorsCr = 0;
      let creditorsDr = 0, creditorsCr = 0;
      let salesDr = 0, salesCr = 0;
      let purchaseDr = 0, purchaseCr = 0;
      let expenseDr = 0, expenseCr = 0;
      let otherIncomeDr = 0, otherIncomeCr = 0;

      const customerNames = new Set((customers || []).map(c => (c?.name || "").toLowerCase().trim()));
      const supplierNames = new Set((suppliers || []).map(s => (s?.name || "").toLowerCase().trim()));

      const getEntryAmt = (e: StockEntry) => {
        if (typeof e.grandTotal === "number" && e.grandTotal > 0) return e.grandTotal;
        if (e.items && e.items.length > 0) {
          const sumItems = e.items.reduce((acc, i) => acc + (i.grandTotal || i.subTotal || ((i.quantity || 0) * (i.pricePerUnit || 0) * (1 + (i.gstPercent || 0)/100))), 0);
          if (sumItems > 0) return sumItems;
        }
        if (typeof e.subTotal === "number" && e.subTotal > 0) return e.subTotal * (1 + (e.gstPercent || 12)/100);
        return (e.quantity || 0) * (e.pricePerUnit || 0) * (1 + (e.gstPercent || 12)/100);
      };

      (entries || []).forEach(e => {
        if (!isFinancialEntry(e)) return;
        if (periodPreset !== "all_time" && (start || end)) {
          if (!isDateWithinRange(e.date, start, end)) return;
        }

        const amount = getEntryAmt(e);

        if (e.type === "out") {
          salesCr += amount;
          const pays = e.payments && e.payments.length > 0 ? e.payments : [{ method: e.paymentType || "cash", amount }];
          pays.forEach(p => {
            const pAmt = p.amount;
            if (p.method === "cash") cashDr += pAmt;
            else if (p.method === "card" || p.method === "transfer") bankDr += pAmt;
            else if (p.method === "credit") debtorsDr += pAmt;
          });
        } else if (e.type === "in") {
          purchaseDr += amount;
          const pays = e.payments && e.payments.length > 0 ? e.payments : [{ method: e.paymentType || "cash", amount }];
          pays.forEach(p => {
            const pAmt = p.amount;
            if (p.method === "cash") cashCr += pAmt;
            else if (p.method === "card" || p.method === "transfer") bankCr += pAmt;
            else if (p.method === "credit") creditorsCr += pAmt;
          });
        }
      });

      (vouchers || []).forEach(v => {
        if (periodPreset !== "all_time" && (start || end)) {
          if (!isDateWithinRange(v.date, start, end)) return;
        }

        const amount = v.amount || 0;
        const creditAccLower = (v.creditAccount || "").toLowerCase().trim();
        const debitAccLower = (v.debitAccount || "").toLowerCase().trim();

        if (v.type === "payment") {
          if (v.mode === "cash") cashCr += amount;
          else bankCr += amount;

          const isSupplier = supplierNames.has(debitAccLower) || debitAccLower.includes("creditor") || debitAccLower.includes("supplier");
          if (isSupplier) {
            creditorsDr += amount;
          } else {
            expenseDr += amount;
          }
        } else if (v.type === "receipt") {
          if (v.mode === "cash") cashDr += amount;
          else bankDr += amount;

          const isCustomer = customerNames.has(creditAccLower) || creditAccLower.includes("debtor") || creditAccLower.includes("customer");
          if (isCustomer) {
            debtorsCr += amount;
          } else {
            otherIncomeCr += amount;
          }
        } else if (v.type === "contra" || v.type === "usd_contra") {
          if (debitAccLower.includes("bank")) bankDr += amount;
          else cashDr += amount;

          if (creditAccLower.includes("bank")) bankCr += amount;
          else cashCr += amount;
        } else if (v.type === "journal") {
          if (debitAccLower.includes("rent") || debitAccLower.includes("expense") || debitAccLower.includes("salary") || debitAccLower.includes("wage")) {
            expenseDr += amount;
          } else if (debitAccLower.includes("creditors") || supplierNames.has(debitAccLower)) {
            creditorsDr += amount;
          } else if (debitAccLower.includes("debtors") || customerNames.has(debitAccLower)) {
            debtorsDr += amount;
          } else if (debitAccLower.includes("bank")) {
            bankDr += amount;
          } else if (debitAccLower.includes("cash")) {
            cashDr += amount;
          }

          if (creditAccLower.includes("capital")) {
            capitalCr += amount;
          } else if (creditAccLower.includes("creditors") || supplierNames.has(creditAccLower)) {
            creditorsCr += amount;
          } else if (creditAccLower.includes("debtors") || customerNames.has(creditAccLower)) {
            debtorsCr += amount;
          } else if (creditAccLower.includes("income") || creditAccLower.includes("sales")) {
            otherIncomeCr += amount;
          } else if (creditAccLower.includes("bank")) {
            bankCr += amount;
          } else if (creditAccLower.includes("cash")) {
            cashCr += amount;
          }
        }
      });

      return {
        cashDr, cashCr,
        bankDr, bankCr,
        capitalDr, capitalCr,
        debtorsDr, debtorsCr,
        creditorsDr, creditorsCr,
        salesDr, salesCr,
        purchaseDr, purchaseCr,
        expenseDr, expenseCr,
        otherIncomeDr, otherIncomeCr,
      };
    };

    let initCash = 0;
    let initBank = 0;
    let initCapital = 0;

    try {
      const activeCompanyId = localStorage.getItem("active_company_id") || "1";
      const scopedKey = `company_${activeCompanyId}_master_ledgers`;
      const storedLedgers = localStorage.getItem(scopedKey) || localStorage.getItem("master_ledgers");
      if (storedLedgers) {
        const parsed = JSON.parse(storedLedgers);
        if (Array.isArray(parsed)) {
          parsed.forEach((l: any) => {
            if (!l) return;
            const name = (l.name || "").toLowerCase().trim();
            const bal = Number(l.openingBalance) || 0;
            if (name.includes("cash") || name.includes("petty")) initCash += bal;
            else if (name.includes("bank") || name.includes("hdfc") || name.includes("sbi")) initBank += bal;
            else if (name.includes("capital")) initCapital += bal;
          });
        }
      }
    } catch (e) {}

    const cumulative = runLedgers(undefined, endDate || undefined);

    const pettyCash = initCash + cumulative.cashDr - cumulative.cashCr;
    const hdfcBank = initBank + cumulative.bankDr - cumulative.bankCr;
    const ownerCapital = initCapital + cumulative.capitalCr - cumulative.capitalDr;
    const sundryDebtors = cumulative.debtorsDr - cumulative.debtorsCr;
    const sundryCreditors = cumulative.creditorsCr - cumulative.creditorsDr;
    const salesAccount = cumulative.salesCr - cumulative.salesDr;
    const purchaseAccount = cumulative.purchaseDr - cumulative.purchaseCr;
    const operatingExpenses = cumulative.expenseDr - cumulative.expenseCr;
    const otherIncome = cumulative.otherIncomeCr - cumulative.otherIncomeDr;

    const period = runLedgers(startDate || undefined, endDate || undefined);

    const periodSales = period.salesCr - period.salesDr;
    const periodPurchases = period.purchaseDr - period.purchaseCr;
    const periodExpenses = period.expenseDr - period.expenseCr;
    const periodOtherIncome = period.otherIncomeCr - period.otherIncomeDr;

    // Compute customer and supplier specific balances for AP / AR
    const customerBalances: Record<string, { sales: number; receipts: number }> = {};
    const supplierBalances: Record<string, { purchases: number; payments: number }> = {};

    const customerNames = new Set((customers || []).map(c => (c?.name || "").toLowerCase().trim()));
    const supplierNames = new Set((suppliers || []).map(s => (s?.name || "").toLowerCase().trim()));

    (entries || []).forEach(e => {
      if (!isFinancialEntry(e)) return;
      if (periodPreset !== "all_time" && endDate) {
        if (!isDateWithinRange(e.date, undefined, endDate)) return;
      }

      const amount = (typeof e.grandTotal === "number" && e.grandTotal > 0)
        ? e.grandTotal
        : (e.items && e.items.length > 0)
          ? e.items.reduce((sum, item) => sum + (item.grandTotal || item.subTotal || ((item.quantity || 0) * (item.pricePerUnit || 0) * 1.12)), 0)
          : (e.subTotal ? e.subTotal * 1.12 : (e.quantity || 0) * (e.pricePerUnit || 0) * 1.12);
      const partnerKey = e.partner ? e.partner.trim() : "";

      if (e.type === "out") {
        const pays = e.payments && e.payments.length > 0 ? e.payments : [{ method: e.paymentType || "cash", amount }];
        pays.forEach(p => {
          if (p.method === "credit") {
            if (!customerBalances[partnerKey]) customerBalances[partnerKey] = { sales: 0, receipts: 0 };
            customerBalances[partnerKey].sales += p.amount;
          }
        });
      } else if (e.type === "in") {
        const pays = e.payments && e.payments.length > 0 ? e.payments : [{ method: e.paymentType || "cash", amount }];
        pays.forEach(p => {
          if (p.method === "credit") {
            if (!supplierBalances[partnerKey]) supplierBalances[partnerKey] = { purchases: 0, payments: 0 };
            supplierBalances[partnerKey].purchases += p.amount;
          }
        });
      }
    });

    (vouchers || []).forEach(v => {
      if (periodPreset !== "all_time" && endDate) {
        if (!isDateWithinRange(v.date, undefined, endDate)) return;
      }

      const amount = v.amount || 0;
      const creditAccLower = (v.creditAccount || "").toLowerCase().trim();
      const debitAccLower = (v.debitAccount || "").toLowerCase().trim();

      if (v.type === "payment") {
        const isSupplier = supplierNames.has(debitAccLower) || debitAccLower.includes("creditor") || debitAccLower.includes("supplier");
        if (isSupplier) {
          const supplierName = (suppliers || []).find(s => (s?.name || "").toLowerCase().trim() === debitAccLower)?.name || v.debitAccount;
          const partnerKey = supplierName.trim();
          if (!supplierBalances[partnerKey]) supplierBalances[partnerKey] = { purchases: 0, payments: 0 };
          supplierBalances[partnerKey].payments += amount;
        }
      } else if (v.type === "receipt") {
        const isCustomer = customerNames.has(creditAccLower) || creditAccLower.includes("debtor") || creditAccLower.includes("customer");
        if (isCustomer) {
          const customerName = (customers || []).find(c => (c?.name || "").toLowerCase().trim() === creditAccLower)?.name || v.creditAccount;
          const partnerKey = customerName.trim();
          if (!customerBalances[partnerKey]) customerBalances[partnerKey] = { sales: 0, receipts: 0 };
          customerBalances[partnerKey].receipts += amount;
        }
      } else if (v.type === "journal") {
        if (debitAccLower.includes("creditors") || supplierNames.has(debitAccLower)) {
          const supplierName = (suppliers || []).find(s => (s?.name || "").toLowerCase().trim() === debitAccLower)?.name || v.debitAccount;
          const partnerKey = supplierName.trim();
          if (!supplierBalances[partnerKey]) supplierBalances[partnerKey] = { purchases: 0, payments: 0 };
          supplierBalances[partnerKey].payments += amount;
        } else if (debitAccLower.includes("debtors") || customerNames.has(debitAccLower)) {
          const customerName = (customers || []).find(c => (c?.name || "").toLowerCase().trim() === debitAccLower)?.name || v.debitAccount;
          const partnerKey = customerName.trim();
          if (!customerBalances[partnerKey]) customerBalances[partnerKey] = { sales: 0, receipts: 0 };
          customerBalances[partnerKey].sales += amount;
        }

        if (creditAccLower.includes("creditors") || supplierNames.has(creditAccLower)) {
          const supplierName = (suppliers || []).find(s => (s?.name || "").toLowerCase().trim() === creditAccLower)?.name || v.creditAccount;
          const partnerKey = supplierName.trim();
          if (!supplierBalances[partnerKey]) supplierBalances[partnerKey] = { purchases: 0, payments: 0 };
          supplierBalances[partnerKey].purchases += amount;
        } else if (creditAccLower.includes("debtors") || customerNames.has(creditAccLower)) {
          const customerName = (customers || []).find(c => (c?.name || "").toLowerCase().trim() === creditAccLower)?.name || v.creditAccount;
          const partnerKey = customerName.trim();
          if (!customerBalances[partnerKey]) customerBalances[partnerKey] = { sales: 0, receipts: 0 };
          customerBalances[partnerKey].receipts += amount;
        }
      }
    });

    return {
      pettyCash,
      hdfcBank,
      ownerCapital,
      sundryDebtors,
      sundryCreditors,
      salesAccount,
      purchaseAccount,
      operatingExpenses,
      otherIncome,
      periodSales,
      periodPurchases,
      periodExpenses,
      periodOtherIncome,
      customerBalances,
      supplierBalances,
    };
  }, [entries, vouchers, customers, suppliers, startDate, endDate, periodPreset]);

  const plCalculated = useMemo(() => {
    // 1. Gross Sales Billing Total (type === "out", excluding quotation) within date range
    let salesRevenue = 0;
    let salesCount = 0;
    let salesQty = 0;

    // 2. Gross Purchase Billing Total (type === "in", excluding purchase_order) within date range
    let purchasesRevenue = 0;
    let purchaseCount = 0;
    let purchaseQty = 0;

    const isEntryInPeriod = (entryDate: string) => {
      if (!entryDate || periodPreset === "all_time") return true;
      const iso = normalizeToISODate(entryDate);
      if (startDate) {
        const sIso = normalizeToISODate(startDate);
        if (iso < sIso) return false;
      }
      if (endDate) {
        const eIso = normalizeToISODate(endDate);
        if (iso > eIso) return false;
      }
      return true;
    };

    (entries || []).forEach(e => {
      if (!isFinancialEntry(e)) return;
      if (!isEntryInPeriod(e.date)) return;

      const amt = (typeof e.grandTotal === "number" && e.grandTotal > 0)
        ? e.grandTotal
        : (e.items && e.items.length > 0)
          ? e.items.reduce((sum, item) => sum + (item.grandTotal || item.subTotal || ((item.quantity || 0) * (item.pricePerUnit || 0) * (1 + (item.gstPercent || 0)/100))), 0)
          : (e.subTotal ? e.subTotal * (1 + (e.gstPercent || 12)/100) : (e.quantity || 0) * (e.pricePerUnit || 0) * (1 + (e.gstPercent || 12)/100));

      const qty = e.items ? e.items.reduce((sum, item) => sum + (item.quantity || 0), 0) : (e.quantity || 0);

      if (e.type === "out") {
        salesRevenue += amt;
        salesCount++;
        salesQty += qty;
      } else if (e.type === "in") {
        const sub = (e.subType || "").toLowerCase();
        const partner = (e.partner || "").toLowerCase();
        const id = String(e.id || "");
        const inv = String(e.invoiceNo || "").toUpperCase();
        if (sub === "initial" || sub === "opening" || sub === "stock-transfer" || sub === "transfer" || sub === "grn") return;
        if (partner.includes("initial") || partner.includes("opening") || partner.includes("sample")) return;
        if (id.startsWith("sample") || id.startsWith("init") || ["e1", "e2", "e3", "e4", "1", "2", "3", "4"].includes(id)) return;
        if (inv.startsWith("GRN") || inv.startsWith("DN") || inv.startsWith("DLN") || inv.startsWith("QTN") || inv.startsWith("PO")) return;

        purchasesRevenue += amt;
        purchaseCount++;
        purchaseQty += qty;
      }
    });

    if (salesRevenue === 0 && doubleEntryBalances.periodSales > 0) {
      salesRevenue = doubleEntryBalances.periodSales;
    }
    if (purchasesRevenue === 0 && doubleEntryBalances.periodPurchases > 0) {
      purchasesRevenue = doubleEntryBalances.periodPurchases;
    }

    // 3. Stock Movement Map & COGS of Sold Goods (Matches Dashboard Overview)
    const prodQtyMap: Record<string, { purchased: number; sold: number }> = {};
    const prodMap = new Map((products || []).map(p => [p?.id, p]));
    let cogsOfSoldGoods = 0;

    (entries || []).forEach(e => {
      if (!isFinancialEntry(e)) return;
      if (!isEntryInPeriod(e.date)) return;

      if (e.items && e.items.length > 0) {
        e.items.forEach((i: any) => {
          if (!i || !i.productId) return;
          if (!prodQtyMap[i.productId]) prodQtyMap[i.productId] = { purchased: 0, sold: 0 };
          const p = prodMap.get(i.productId);
          const packingMultiplier = getPackingMultiplier(i.packingType, p?.unit);
          const effectiveQty = (Number(i.quantity) || 0) * (packingMultiplier || 1);

          if (e.type === "in") {
            const sub = (e.subType || "").toLowerCase();
            const partner = (e.partner || "").toLowerCase();
            const id = String(e.id || "");
            const inv = String(e.invoiceNo || "").toUpperCase();
            if (sub !== "initial" && sub !== "opening" && sub !== "stock-transfer" && sub !== "transfer" && sub !== "grn" &&
                !partner.includes("initial") && !partner.includes("opening") && !partner.includes("sample") &&
                !id.startsWith("sample") && !id.startsWith("init") && !["e1", "e2", "e3", "e4", "1", "2", "3", "4"].includes(id) &&
                !inv.startsWith("GRN") && !inv.startsWith("DN") && !inv.startsWith("DLN") && !inv.startsWith("QTN") && !inv.startsWith("PO")) {
              prodQtyMap[i.productId].purchased += (Number(i.quantity) || 0);
            }
          } else if (e.type === "out") {
            prodQtyMap[i.productId].sold += (Number(i.quantity) || 0);
            const buyRate = Number(p?.buyPrice || p?.standardPurchaseCost || i.costPrice || i.buyPrice || 0);
            cogsOfSoldGoods += effectiveQty * buyRate;
          }
        });
      } else if (e.productId) {
        if (!prodQtyMap[e.productId]) prodQtyMap[e.productId] = { purchased: 0, sold: 0 };
        const p = prodMap.get(e.productId);
        const packingMultiplier = getPackingMultiplier(e.packingType, p?.unit);
        const effectiveQty = (Number(e.quantity) || 0) * (packingMultiplier || 1);

        if (e.type === "in") {
          const sub = (e.subType || "").toLowerCase();
          const partner = (e.partner || "").toLowerCase();
          const id = String(e.id || "");
          const inv = String(e.invoiceNo || "").toUpperCase();
          if (sub !== "initial" && sub !== "opening" && sub !== "stock-transfer" && sub !== "transfer" && sub !== "grn" &&
              !partner.includes("initial") && !partner.includes("opening") && !partner.includes("sample") &&
              !id.startsWith("sample") && !id.startsWith("init") && !["e1", "e2", "e3", "e4", "1", "2", "3", "4"].includes(id) &&
              !inv.startsWith("GRN") && !inv.startsWith("DN") && !inv.startsWith("DLN") && !inv.startsWith("QTN") && !inv.startsWith("PO")) {
            prodQtyMap[e.productId].purchased += (Number(e.quantity) || 0);
          }
        } else if (e.type === "out") {
          prodQtyMap[e.productId].sold += (Number(e.quantity) || 0);
          const buyRate = Number(p?.buyPrice || p?.standardPurchaseCost || 0);
          cogsOfSoldGoods += effectiveQty * buyRate;
        }
      }
    });

    // 4. Closing Stock Valuation (Matches Stock Inventory Grand Total & Dashboard Overview)
    let closingStockValuation = 0;
    let closingStockUnits = 0;
    const closingItemsList: { name: string; qty: number; buyPrice: number; totalVal: number }[] = [];

    (products || []).forEach(p => {
      if (!p) return;
      const currentQty = Number(p.stock || 0);
      const buyRate = Number(p.buyPrice || p.standardPurchaseCost || 0);
      const cVal = currentQty * buyRate;

      closingStockUnits += currentQty;
      closingStockValuation += cVal;

      if (currentQty > 0) {
        closingItemsList.push({ name: p.name, qty: currentQty, buyPrice: buyRate, totalVal: cVal });
      }
    });

    // 5. Opening Stock Valuation (Identical to Dashboard Overview)
    let openingStockValuation = 0;
    let openingStockUnits = 0;
    const openingItemsList: { name: string; qty: number; buyPrice: number; totalVal: number }[] = [];

    if (periodPreset === "all_time") {
      openingStockValuation = 0;
      openingStockUnits = 0;
    } else {
      let savedPriorRecordVal: number | null = null;
      let savedPriorUnits = 0;
      let dayBeforeIso = "";

      if (startDate) {
        const parts = startDate.split("-");
        if (parts.length === 3) {
          const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
          d.setDate(d.getDate() - 1);
          const y = d.getFullYear();
          const m = String(d.getMonth() + 1).padStart(2, "0");
          const dt = String(d.getDate()).padStart(2, "0");
          dayBeforeIso = `${y}-${m}-${dt}`;
        }
      }

      if (dayBeforeIso) {
        try {
          const rawDaily = localStorage.getItem("daily_closing_stocks");
          if (rawDaily) {
            const parsedDaily = JSON.parse(rawDaily);
            if (Array.isArray(parsedDaily)) {
              const found = parsedDaily.find((r: any) =>
                r && r.date === dayBeforeIso &&
                (r.companyId === activeCompanyId || r.companyId === "all" || !r.companyId)
              );
              if (found && Array.isArray(found.items)) {
                savedPriorRecordVal = found.items.reduce((acc: number, item: any) =>
                  acc + ((Number(item.physicalClosing ?? item.expectedClosing ?? 0)) * (Number(item.pricePerUnit || item.buyPrice || 0))), 0
                );
                savedPriorUnits = found.items.reduce((acc: number, item: any) =>
                  acc + Number(item.physicalClosing ?? item.expectedClosing ?? 0), 0
                );
                found.items.forEach((item: any) => {
                  const qty = Number(item.physicalClosing ?? item.expectedClosing ?? 0);
                  const rate = Number(item.pricePerUnit || item.buyPrice || 0);
                  if (qty > 0) {
                    openingItemsList.push({
                      name: item.productName || item.name || "Item",
                      qty,
                      buyPrice: rate,
                      totalVal: qty * rate
                    });
                  }
                });
              }
            }
          }
        } catch (e) {}
      }

      if (savedPriorRecordVal !== null && savedPriorRecordVal > 0) {
        openingStockValuation = savedPriorRecordVal;
        openingStockUnits = savedPriorUnits;
        // Derive opening units & per-product item list backwards from stock and period transactions
        (products || []).forEach(p => {
          if (!p) return;
          const currentQty = Number(p.stock || 0);
          const buyRate = Number(p.buyPrice || p.standardPurchaseCost || 0);
          const purchasedQty = prodQtyMap[p.id]?.purchased || 0;
          const soldQty = prodQtyMap[p.id]?.sold || 0;
          const openQty = Math.max(0, currentQty - purchasedQty + soldQty);
          const oVal = openQty * buyRate;

          openingStockUnits += openQty;
          if (openQty > 0) {
            openingItemsList.push({ name: p.name, qty: openQty, buyPrice: buyRate, totalVal: oVal });
          }
        });

        const derivedOpeningVal = openingItemsList.reduce((acc, i) => acc + i.totalVal, 0);
        const dynamicOpening = Math.max(0, closingStockValuation - purchasesRevenue + cogsOfSoldGoods);
        openingStockValuation = derivedOpeningVal > 0 ? derivedOpeningVal : dynamicOpening;
      }
    }

    // 6. Cost of Goods Sold (COGS / Consumption)
    // Accounting & User formula: TOTAL CONSUMPTION (COGS) = OPENING STOCK + TOTAL PURCHASES - CLOSING STOCK
    let calculatedConsumption = openingStockValuation + purchasesRevenue - closingStockValuation;
    if (calculatedConsumption < 0) {
      calculatedConsumption = 0;
    }

    const cogs = calculatedConsumption;

    // 7. Gross Trading Profit = Sales Revenue - COGS
    const grossProfit = salesRevenue - cogs;
    const grossProfitMarginPct = salesRevenue > 0 ? (grossProfit / salesRevenue) * 100 : 0;

    // 8. Indirect Operating Expenses
    const operatingExpenses = 0;
    const otherIncome = 0;
    const totalIndirectExpenses = 0;

    // 9. Net Operating Profit = Gross Profit + Other Income - Indirect Expenses
    const netProfit = grossProfit + otherIncome - totalIndirectExpenses;
    const netProfitMarginPct = salesRevenue > 0 ? (netProfit / salesRevenue) * 100 : 0;

    return {
      salesRevenue,
      salesCount,
      salesQty,
      purchasesRevenue,
      purchaseCount,
      purchaseQty,
      openingStockValuation,
      openingStockUnits,
      openingItemsList,
      closingStockValuation,
      closingStockUnits,
      closingItemsList,
      cogs,
      grossProfit,
      grossProfitMarginPct,
      operatingExpenses,
      otherIncome,
      totalIndirectExpenses,
      netProfit,
      netProfitMarginPct
    };
  }, [entries, products, doubleEntryBalances, startDate, endDate, periodPreset, activeCompanyId]);

  const bsCalculated = useMemo(() => {
    // 1. Stock Valuation linked directly with plCalculated!
    const stockValuation = plCalculated.closingStockValuation;
    const closingUnits = plCalculated.closingStockUnits;
    const closingItems = plCalculated.closingItemsList;

    // 2. Liquid Assets (Cash & Bank)
    const cashBalance = doubleEntryBalances.pettyCash;
    const bankBalance = doubleEntryBalances.hdfcBank;

    // 3. Trade Receivables / Debtors (Customer-by-customer breakdown)
    const debtorList = (customers || []).map(c => {
      const key = (c?.name || "").trim();
      const balance = (doubleEntryBalances?.customerBalances || {})[key] || { sales: 0, receipts: 0 };
      const outstanding = Math.max(0, balance.sales - balance.receipts);
      return { name: c?.name || "Customer", outstanding, phone: c?.phone || "", email: c?.email || "" };
    }).filter(c => c.outstanding > 0);

    const debtors = debtorList.length > 0
      ? debtorList.reduce((sum, d) => sum + d.outstanding, 0)
      : Math.max(0, doubleEntryBalances.sundryDebtors);

    // 4. Non-Current Assets (Fixed assets, warehouse fittings)
    const fixedAssets = 0;

    // Total Assets
    const currentAssets = stockValuation + cashBalance + bankBalance + debtors;
    const totalAssets = currentAssets + fixedAssets;

    // 5. Trade Payables / Creditors (Supplier-by-supplier breakdown)
    const creditorList = (suppliers || []).map(s => {
      const key = (s?.name || "").trim();
      const balance = (doubleEntryBalances?.supplierBalances || {})[key] || { purchases: 0, payments: 0 };
      const outstanding = Math.max(0, balance.purchases - balance.payments);
      return { name: s?.name || "Supplier", outstanding, phone: s?.phone || "", email: (s as any)?.email || "" };
    }).filter(s => s.outstanding > 0);

    const creditors = creditorList.length > 0
      ? creditorList.reduce((sum, c) => sum + c.outstanding, 0)
      : Math.max(0, doubleEntryBalances.sundryCreditors);

    const taxesPayable = 0;
    const currentLiabilities = creditors + taxesPayable;

    // 6. Capital & Equity (Direct P&L Link)
    const capitalAccount = doubleEntryBalances.ownerCapital > 0
      ? doubleEntryBalances.ownerCapital
      : Math.max(0, totalAssets - currentLiabilities - plCalculated.netProfit);

    const netProfitFromPl = plCalculated.netProfit; // DIRECT LINK TO P&L

    // Retained Earnings balances out the equity:
    // Total Equity = Owner Capital + Current Period Net Profit (P&L) + Retained Earnings
    // Total Liabilities & Equity = Current Liabilities + Total Equity = Total Assets
    const retainedEarnings = totalAssets - currentLiabilities - capitalAccount - netProfitFromPl;
    const totalEquity = capitalAccount + netProfitFromPl + retainedEarnings;
    const totalLiabilitiesAndEquity = currentLiabilities + totalEquity;

    return {
      stockValuation,
      closingUnits,
      closingItems,
      cashBalance,
      bankBalance,
      debtorList,
      debtors,
      fixedAssets,
      currentAssets,
      totalAssets,
      creditorList,
      creditors,
      taxesPayable,
      currentLiabilities,
      capitalAccount,
      netProfitFromPl,
      retainedEarnings,
      totalEquity,
      totalLiabilitiesAndEquity,
      isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.1,
    };
  }, [products, doubleEntryBalances, plCalculated, customers, suppliers]);

  const trialBalanceRows = useMemo(() => {
    const rawRows = [
      { account: "Sales Account", net: -doubleEntryBalances.salesAccount },
      { account: "Purchase Account", net: doubleEntryBalances.purchaseAccount },
      { account: "HDFC Bank A/C", net: doubleEntryBalances.hdfcBank },
      { account: "Petty Cash Account", net: doubleEntryBalances.pettyCash },
      { account: "Sundry Debtors (Customers)", net: doubleEntryBalances.sundryDebtors },
      { account: "Sundry Creditors (Suppliers)", net: -doubleEntryBalances.sundryCreditors },
      { account: "Operating Expenses & Wages", net: doubleEntryBalances.operatingExpenses },
      { account: "Other Income Account", net: -doubleEntryBalances.otherIncome },
      { account: "Owner's Capital Account", net: -doubleEntryBalances.ownerCapital },
    ];

    const rows = rawRows.map(r => ({
      account: r.account,
      dr: r.net > 0 ? r.net : 0,
      cr: r.net < 0 ? Math.abs(r.net) : 0
    }));

    const totalDr = rows.reduce((s, r) => s + r.dr, 0);
    const totalCr = rows.reduce((s, r) => s + r.cr, 0);
    return { rows, totalDr, totalCr, isBalanced: Math.abs(totalDr - totalCr) < 0.1 };
  }, [doubleEntryBalances]);

  // Export to CSV
  const handleExportCSV = () => {
    const headers = ["Invoice No", "Date", "Transaction Type", "Partner", "Items Summary", "Subtotal (MVR)", "Tax/GST (MVR)", "Grand Total (MVR)", "Payment Type"];
    const rows = filteredEntries.map(e => {
      const itemsSummary = e.items && e.items.length > 0 
        ? e.items.map(i => {
            const p = products.find(prod => prod && prod.id === i.productId);
            return `${i.quantity}x ${p?.name || 'Item'} (Gdn ${i.godown})`;
          }).join(" | ")
        : `${e.quantity || 0}x ${products.find(p => p && p.id === e.productId)?.name || 'Item'} (Gdn ${e.godown})`;

      const subTotal = e.subTotal || (e.quantity || 0) * (e.pricePerUnit || 0);
      const grandTotal = e.grandTotal || subTotal * 1.12;
      const gst = grandTotal - subTotal;

      return [
        `"${e.invoiceNo || e.id}"`,
        `"${formatDDMMYYYY(e.date)}"`,
        `"${e.type === "out" ? "Sales (Export)" : "Purchase (Import)"}"`,
        `"${e.partner}"`,
        `"${itemsSummary}"`,
        subTotal.toFixed(2),
        gst.toFixed(2),
        grandTotal.toFixed(2),
        `"${e.paymentType || "cash"}"`
      ].join(",");
    });

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `trading_report_${reportType}_${formatDDMMYYYY(startDate)}_to_${formatDDMMYYYY(endDate)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("CSV Report downloaded successfully!");
  };

  // Direct PDF Export Generator
  const handleExportPDF = async () => {
    if ((activeReportTab as any) === "ledger" && !selectedLedger.trim()) {
      toast.error("Select an account ledger first.");
      return;
    }
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });
      
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();

      const activeCompanyId = localStorage.getItem("active_company_id") || "city_sales";
      const activeCompObj = PRECONFIGURED_COMPANIES.find(c => c && c.id === activeCompanyId) || PRECONFIGURED_COMPANIES.find(c => c.id === "city_sales") || PRECONFIGURED_COMPANIES[0];
      const activeCompName = activeCompObj.name;
      const compRgb = activeCompObj.rgb || [16, 185, 129];

      const drawHeader = (title: string) => {
        doc.setFillColor(compRgb[0], compRgb[1], compRgb[2]);
        doc.rect(0, 0, pageWidth, 24, "F");

        doc.setFont("helvetica", "bold");
        doc.setFontSize(14);
        doc.setTextColor(255, 255, 255);
        doc.text(activeCompName.toUpperCase(), 14, 11);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.text(title.toUpperCase(), 14, 17);

        doc.setFontSize(7.5);
        doc.setTextColor(255, 255, 255);
        doc.text(`Generated: ${formatDDMMYYYY(new Date().toISOString().split("T")[0])}`, pageWidth - 14, 11, { align: "right" });
        doc.text(`Period: ${formatDDMMYYYY(startDate)} to ${formatDDMMYYYY(endDate)}`, pageWidth - 14, 17, { align: "right" });
      };

      if (activeReportTab === "sales-person") {
        drawHeader(selectedSalesPerson === "all" ? "Sales Person Performance Report" : `Sales Person Report: ${selectedSalesPerson}`);

        const salesInvoices = (entries || []).filter(e => {
          if (e.type !== "out" || !isFinancialEntry(e)) return false;
          if (e.date < startDate || e.date > endDate) return false;
          if (selectedSalesPerson !== "all") {
            const sp = (e.salesPerson || "").trim().toLowerCase();
            if (sp !== selectedSalesPerson.toLowerCase()) return false;
          }
          if (salesPersonSearch.trim()) {
            const term = salesPersonSearch.toLowerCase();
            const invMatch = (e.invoiceNo || "").toLowerCase().includes(term);
            const partnerMatch = (e.partner || "").toLowerCase().includes(term);
            const spMatch = (e.salesPerson || "").toLowerCase().includes(term);
            if (!invMatch && !partnerMatch && !spMatch) return false;
          }
          return true;
        });

        const totalRevenue = salesInvoices.reduce((sum, e) => sum + (e.grandTotal || 0), 0);
        const invoiceCount = salesInvoices.length;
        const avgVal = invoiceCount > 0 ? totalRevenue / invoiceCount : 0;

        const personMap: Record<string, { name: string; count: number; paid: number; credit: number; total: number }> = {};
        allSalesPersons.forEach(name => {
          personMap[name.toLowerCase()] = { name, count: 0, paid: 0, credit: 0, total: 0 };
        });
        personMap["unassigned"] = { name: "Unassigned / Direct Counter", count: 0, paid: 0, credit: 0, total: 0 };

        salesInvoices.forEach(e => {
          const spName = (e.salesPerson || "").trim();
          const key = spName ? spName.toLowerCase() : "unassigned";
          if (!personMap[key]) {
            personMap[key] = { name: spName || "Unassigned / Direct Counter", count: 0, paid: 0, credit: 0, total: 0 };
          }
          const tot = e.grandTotal || 0;
          personMap[key].count += 1;
          personMap[key].total += tot;

          const pays = e.payments && e.payments.length > 0 ? e.payments : [{ method: e.paymentType || "cash", amount: tot }];
          pays.forEach(p => {
            if (p.method === "credit") personMap[key].credit += (p.amount || 0);
            else personMap[key].paid += (p.amount || 0);
          });
        });

        const personList = Object.values(personMap)
          .filter(p => p.count > 0 || (selectedSalesPerson !== "all" && p.name.toLowerCase() === selectedSalesPerson.toLowerCase()) || allSalesPersons.some(sp => sp.toLowerCase() === p.name.toLowerCase()))
          .sort((a, b) => b.total - a.total);

        let y = 30;
        const boxW = (pageWidth - 28 - 9) / 4;

        // Mini Card 1
        doc.setFillColor(240, 253, 244);
        doc.roundedRect(14, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(22, 101, 52);
        doc.text("TOTAL REVENUE", 17, y + 5);
        doc.setFontSize(8.5);
        doc.text(fmt(totalRevenue), 17, y + 12);

        // Mini Card 2
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + boxW + 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("TOTAL INVOICES", 14 + boxW + 6, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(`${invoiceCount} Bills`, 14 + boxW + 6, y + 12);

        // Mini Card 3
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + (boxW + 3) * 2, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("AVG INVOICE VALUE", 14 + (boxW + 3) * 2 + 3, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(fmt(avgVal), 14 + (boxW + 3) * 2 + 3, y + 12);

        // Mini Card 4
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + (boxW + 3) * 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("TOP SALES REP", 14 + (boxW + 3) * 3 + 3, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        const topRepName = personList.length > 0 && personList[0].total > 0 ? personList[0].name : "N/A";
        const topRepLabel = topRepName.length > 16 ? topRepName.slice(0, 14) + "..." : topRepName;
        doc.text(topRepLabel, 14 + (boxW + 3) * 3 + 3, y + 12);

        y += 24;
        doc.setFontSize(9.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text("Sales Representative Performance Breakdown", 14, y);

        y += 4;
        const renderRepHeader = () => {
          doc.setFillColor(16, 185, 129);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(7.5);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("Sales Person Name", 17, y + 4.5);
          doc.text("Bills", 80, y + 4.5, { align: "center" });
          doc.text("Paid Collections", 122, y + 4.5, { align: "right" });
          doc.text("Credit OS", 158, y + 4.5, { align: "right" });
          doc.text("Total Revenue (MVR)", pageWidth - 17, y + 4.5, { align: "right" });
        };

        renderRepHeader();
        y += 7;
        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);

        personList.forEach((p, idx) => {
          if (y > pageHeight - 25) {
            doc.addPage();
            y = 14;
            renderRepHeader();
            y += 7;
          }
          if (idx % 2 === 0) {
            doc.setFillColor(248, 250, 252);
            doc.rect(14, y, pageWidth - 28, 6.5, "F");
          }
          doc.setFontSize(7.5);
          const pName = p.name.length > 26 ? p.name.slice(0, 24) + "..." : p.name;
          doc.text(pName, 17, y + 4.5);
          doc.text(`${p.count}`, 80, y + 4.5, { align: "center" });
          doc.text(fmt(p.paid), 122, y + 4.5, { align: "right" });
          doc.text(fmt(p.credit), 158, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "bold");
          doc.text(fmt(p.total), pageWidth - 17, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "normal");
          y += 6.5;
        });

        // Itemized Invoices
        y += 8;
        if (y > pageHeight - 35) {
          doc.addPage();
          y = 14;
        }

        doc.setFontSize(9.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(`Itemized Sales Invoices (${salesInvoices.length} Invoices)`, 14, y);

        y += 4;
        const renderInvHeader = () => {
          doc.setFillColor(30, 41, 59);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(7.5);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("Invoice No", 17, y + 4.5);
          doc.text("Date", 43, y + 4.5);
          doc.text("Customer Name", 65, y + 4.5);
          doc.text("Sales Person", 118, y + 4.5);
          doc.text("Payment", 152, y + 4.5);
          doc.text("Amount (MVR)", pageWidth - 17, y + 4.5, { align: "right" });
        };

        renderInvHeader();
        y += 7;

        salesInvoices.forEach((e, idx) => {
          if (y > pageHeight - 25) {
            doc.addPage();
            y = 14;
            renderInvHeader();
            y += 7;
          }
          if (idx % 2 === 0) {
            doc.setFillColor(248, 250, 252);
            doc.rect(14, y, pageWidth - 28, 6.5, "F");
          }
          doc.setFontSize(7);
          const invNoStr = e.invoiceNo || `INV-${e.id.slice(0, 6)}`;
          doc.text(invNoStr.length > 15 ? invNoStr.slice(0, 13) + ".." : invNoStr, 17, y + 4.5);
          doc.text(formatDDMMYYYY(e.date), 43, y + 4.5);
          const partnerStr = e.partner.length > 24 ? e.partner.slice(0, 22) + "..." : e.partner;
          doc.text(partnerStr, 65, y + 4.5);
          const spStr = (e.salesPerson || "Unassigned");
          doc.text(spStr.length > 15 ? spStr.slice(0, 13) + ".." : spStr, 118, y + 4.5);
          doc.text((e.paymentType || "cash").toUpperCase(), 152, y + 4.5);
          doc.setFont("helvetica", "bold");
          doc.text(fmt(e.grandTotal || 0), pageWidth - 17, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "normal");
          y += 6.5;
        });

      } else if (activeReportTab === "purchase-person") {
        drawHeader(selectedPurchasePerson === "all" ? "Purchase Person Procurement Report" : `Purchase Person Report: ${selectedPurchasePerson}`);

        const purchaseInvoices = (entries || []).filter(e => {
          if (e.type !== "in" || !isFinancialEntry(e)) return false;
          if (e.date < startDate || e.date > endDate) return false;
          if (selectedPurchasePerson !== "all") {
            const pp = (e.purchasePerson || e.salesPerson || "").trim().toLowerCase();
            if (pp !== selectedPurchasePerson.toLowerCase()) return false;
          }
          if (purchasePersonSearch.trim()) {
            const term = purchasePersonSearch.toLowerCase();
            const invMatch = (e.invoiceNo || "").toLowerCase().includes(term);
            const partnerMatch = (e.partner || "").toLowerCase().includes(term);
            const ppMatch = (e.purchasePerson || e.salesPerson || "").toLowerCase().includes(term);
            if (!invMatch && !partnerMatch && !ppMatch) return false;
          }
          return true;
        });

        const totalSpend = purchaseInvoices.reduce((sum, e) => sum + (e.grandTotal || 0), 0);
        const grnCount = purchaseInvoices.length;
        const avgOrderVal = grnCount > 0 ? totalSpend / grnCount : 0;

        const personMap: Record<string, { name: string; count: number; paid: number; credit: number; total: number }> = {};
        allPurchasePersons.forEach(name => {
          personMap[name.toLowerCase()] = { name, count: 0, paid: 0, credit: 0, total: 0 };
        });
        personMap["unassigned"] = { name: "Unassigned / Store Officer", count: 0, paid: 0, credit: 0, total: 0 };

        purchaseInvoices.forEach(e => {
          const ppName = (e.purchasePerson || e.salesPerson || "").trim();
          const key = ppName ? ppName.toLowerCase() : "unassigned";
          if (!personMap[key]) {
            personMap[key] = { name: ppName || "Unassigned / Store Officer", count: 0, paid: 0, credit: 0, total: 0 };
          }
          const tot = e.grandTotal || 0;
          personMap[key].count += 1;
          personMap[key].total += tot;

          const pays = e.payments && e.payments.length > 0 ? e.payments : [{ method: e.paymentType || "cash", amount: tot }];
          pays.forEach(p => {
            if (p.method === "credit") personMap[key].credit += (p.amount || 0);
            else personMap[key].paid += (p.amount || 0);
          });
        });

        const personList = Object.values(personMap)
          .filter(p => p.count > 0 || (selectedPurchasePerson !== "all" && p.name.toLowerCase() === selectedPurchasePerson.toLowerCase()) || allPurchasePersons.some(pp => pp.toLowerCase() === p.name.toLowerCase()))
          .sort((a, b) => b.total - a.total);

        let y = 30;
        const boxW = (pageWidth - 28 - 9) / 4;

        // Mini Card 1
        doc.setFillColor(254, 243, 199);
        doc.roundedRect(14, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(180, 83, 9);
        doc.text("TOTAL PROCUREMENT", 17, y + 5);
        doc.setFontSize(8.5);
        doc.text(fmt(totalSpend), 17, y + 12);

        // Mini Card 2
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + boxW + 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("INWARD GRN BILLS", 14 + boxW + 6, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(`${grnCount} GRNs`, 14 + boxW + 6, y + 12);

        // Mini Card 3
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + (boxW + 3) * 2, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("AVG ORDER VALUE", 14 + (boxW + 3) * 2 + 3, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(fmt(avgOrderVal), 14 + (boxW + 3) * 2 + 3, y + 12);

        // Mini Card 4
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + (boxW + 3) * 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("TOP OFFICER", 14 + (boxW + 3) * 3 + 3, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        const topOfficerName = personList.length > 0 && personList[0].total > 0 ? personList[0].name : "N/A";
        const topOfficerLabel = topOfficerName.length > 16 ? topOfficerName.slice(0, 14) + "..." : topOfficerName;
        doc.text(topOfficerLabel, 14 + (boxW + 3) * 3 + 3, y + 12);

        y += 24;
        doc.setFontSize(9.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text("Procurement Officer Performance Breakdown", 14, y);

        y += 4;
        const renderPurHeader = () => {
          doc.setFillColor(217, 119, 6);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(7.5);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("Purchase Officer Name", 17, y + 4.5);
          doc.text("GRNs", 80, y + 4.5, { align: "center" });
          doc.text("Paid to Vendors", 122, y + 4.5, { align: "right" });
          doc.text("Supplier Credit", 158, y + 4.5, { align: "right" });
          doc.text("Total Spend (MVR)", pageWidth - 17, y + 4.5, { align: "right" });
        };

        renderPurHeader();
        y += 7;
        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);

        personList.forEach((p, idx) => {
          if (y > pageHeight - 25) {
            doc.addPage();
            y = 14;
            renderPurHeader();
            y += 7;
          }
          if (idx % 2 === 0) {
            doc.setFillColor(248, 250, 252);
            doc.rect(14, y, pageWidth - 28, 6.5, "F");
          }
          doc.setFontSize(7.5);
          const pName = p.name.length > 26 ? p.name.slice(0, 24) + "..." : p.name;
          doc.text(pName, 17, y + 4.5);
          doc.text(`${p.count}`, 80, y + 4.5, { align: "center" });
          doc.text(fmt(p.paid), 122, y + 4.5, { align: "right" });
          doc.text(fmt(p.credit), 158, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "bold");
          doc.text(fmt(p.total), pageWidth - 17, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "normal");
          y += 6.5;
        });

        // Itemized Invoices
        y += 8;
        if (y > pageHeight - 35) {
          doc.addPage();
          y = 14;
        }

        doc.setFontSize(9.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(`Itemized Inward GRN Bills (${purchaseInvoices.length} Bills)`, 14, y);

        y += 4;
        const renderGrnHeader = () => {
          doc.setFillColor(30, 41, 59);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(7.5);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("GRN Bill No", 17, y + 4.5);
          doc.text("Date", 43, y + 4.5);
          doc.text("Supplier Name", 65, y + 4.5);
          doc.text("Purchase Officer", 118, y + 4.5);
          doc.text("Payment", 152, y + 4.5);
          doc.text("Amount (MVR)", pageWidth - 17, y + 4.5, { align: "right" });
        };

        renderGrnHeader();
        y += 7;

        purchaseInvoices.forEach((e, idx) => {
          if (y > pageHeight - 25) {
            doc.addPage();
            y = 14;
            renderGrnHeader();
            y += 7;
          }
          if (idx % 2 === 0) {
            doc.setFillColor(248, 250, 252);
            doc.rect(14, y, pageWidth - 28, 6.5, "F");
          }
          doc.setFontSize(7);
          const grnStr = e.invoiceNo || `GRN-${e.id.slice(0, 6)}`;
          doc.text(grnStr.length > 15 ? grnStr.slice(0, 13) + ".." : grnStr, 17, y + 4.5);
          doc.text(formatDDMMYYYY(e.date), 43, y + 4.5);
          const partnerStr = e.partner.length > 24 ? e.partner.slice(0, 22) + "..." : e.partner;
          doc.text(partnerStr, 65, y + 4.5);
          const ppStr = (e.purchasePerson || e.salesPerson || "Unassigned");
          doc.text(ppStr.length > 15 ? ppStr.slice(0, 13) + ".." : ppStr, 118, y + 4.5);
          doc.text((e.paymentType || "cash").toUpperCase(), 152, y + 4.5);
          doc.setFont("helvetica", "bold");
          doc.text(fmt(e.grandTotal || 0), pageWidth - 17, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "normal");
          y += 6.5;
        });

      } else if (activeReportTab === "under-cost") {
        drawHeader("Undercost Sales & Loss Margin Audit Report");

        const undercostSales = (entries || []).flatMap(e => {
          if (e.type !== "out" || !isFinancialEntry(e)) return [];
          if (e.date < startDate || e.date > endDate) return [];

          const items = e.items && e.items.length > 0 ? e.items : [{
            productId: e.productId,
            godown: e.godown,
            quantity: e.quantity || 0,
            pricePerUnit: e.pricePerUnit || 0,
            subTotal: e.subTotal || 0,
            grandTotal: e.grandTotal || 0,
            buyPrice: (e as any).buyPrice,
          }];

          const matchedItems: any[] = [];
          items.forEach(item => {
            const prod = products.find(p => p && p.id === item.productId);
            const buyPrice = item.buyPrice !== undefined && item.buyPrice > 0 ? item.buyPrice : (prod?.buyPrice || 0);
            const sellPrice = item.pricePerUnit || 0;

            if (buyPrice > 0 && sellPrice < buyPrice) {
              const qty = item.quantity || 0;
              const unitLoss = buyPrice - sellPrice;
              const itemRevenue = qty * sellPrice;
              const itemCost = qty * buyPrice;
              const itemLoss = itemCost - itemRevenue;

              if (undercostGodown !== "all" && item.godown !== undercostGodown) return;
              if (undercostLossFilter === "high" && itemLoss < 100) return;
              if (undercostLossFilter === "critical" && itemLoss < 500) return;

              if (undercostSearch.trim()) {
                const term = undercostSearch.toLowerCase();
                const invMatch = (e.invoiceNo || "").toLowerCase().includes(term);
                const partnerMatch = (e.partner || "").toLowerCase().includes(term);
                const prodMatch = (prod?.name || "").toLowerCase().includes(term);
                const spMatch = (e.salesPerson || "").toLowerCase().includes(term);
                if (!invMatch && !partnerMatch && !prodMatch && !spMatch) return;
              }

              matchedItems.push({
                invoiceNo: e.invoiceNo || `INV-${e.id.slice(0, 6)}`,
                date: e.date,
                partner: e.partner,
                productName: prod?.name || "Product Item",
                godown: item.godown,
                quantity: qty,
                sellingRate: sellPrice,
                buyingRate: buyPrice,
                unitLoss,
                totalLoss: itemLoss,
                salesPerson: e.salesPerson || "Unassigned"
              });
            }
          });
          return matchedItems;
        });

        const totalLoss = undercostSales.reduce((sum, i) => sum + i.totalLoss, 0);

        let y = 30;
        const boxW = (pageWidth - 28 - 6) / 3;

        // Mini Box 1
        doc.setFillColor(254, 242, 242);
        doc.roundedRect(14, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(220, 38, 38);
        doc.text("TOTAL MARGIN FINANCIAL LOSS", 17, y + 5);
        doc.setFontSize(8.5);
        doc.text(fmt(totalLoss), 17, y + 12);

        // Mini Box 2
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + boxW + 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("UNDERCOST ITEMS COUNT", 14 + boxW + 6, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(`${undercostSales.length} Items`, 14 + boxW + 6, y + 12);

        // Mini Box 3
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + (boxW + 3) * 2, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("AUDIT FILTER", 14 + (boxW + 3) * 2 + 3, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(undercostLossFilter.toUpperCase(), 14 + (boxW + 3) * 2 + 3, y + 12);

        y += 24;
        doc.setFontSize(9.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(`Undercost Sales Transactions (${undercostSales.length} Entries)`, 14, y);

        y += 4;
        const renderUcHeader = () => {
          doc.setFillColor(220, 38, 38);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(7.5);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("Inv No", 17, y + 4.5);
          doc.text("Date", 40, y + 4.5);
          doc.text("Customer / Product", 62, y + 4.5);
          doc.text("Qty", 118, y + 4.5, { align: "center" });
          doc.text("Sell Rate", 142, y + 4.5, { align: "right" });
          doc.text("Buy Cost", 168, y + 4.5, { align: "right" });
          doc.text("Loss (MVR)", pageWidth - 17, y + 4.5, { align: "right" });
        };

        renderUcHeader();
        y += 7;
        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);

        undercostSales.forEach((i, idx) => {
          if (y > pageHeight - 25) {
            doc.addPage();
            y = 14;
            renderUcHeader();
            y += 7;
          }
          if (idx % 2 === 0) {
            doc.setFillColor(248, 250, 252);
            doc.rect(14, y, pageWidth - 28, 6.5, "F");
          }
          doc.setFontSize(7);
          doc.text(i.invoiceNo, 17, y + 4.5);
          doc.text(formatDDMMYYYY(i.date), 40, y + 4.5);
          const nameStr = `${i.partner} (${i.productName})`;
          doc.text(nameStr.length > 26 ? nameStr.slice(0, 24) + "..." : nameStr, 62, y + 4.5);
          doc.text(`${i.quantity}`, 118, y + 4.5, { align: "center" });
          doc.text(fmt(i.sellingRate), 142, y + 4.5, { align: "right" });
          doc.text(fmt(i.buyingRate), 168, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "bold");
          doc.setTextColor(220, 38, 38);
          doc.text(fmt(i.totalLoss), pageWidth - 17, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "normal");
          doc.setTextColor(51, 65, 85);
          y += 6.5;
        });

      } else if (activeReportTab === "gst-submission") {
        drawHeader("Official GST Tax Submission & Return Statement");

        const salesEntries = (entries || []).filter(e => e.type === "out" && isFinancialEntry(e) && e.date >= startDate && e.date <= endDate);
        const purchaseEntries = (entries || []).filter(e => e.type === "in" && isFinancialEntry(e) && e.date >= startDate && e.date <= endDate);

        const outwardTaxable = salesEntries.reduce((sum, e) => sum + (e.subTotal || (e.grandTotal ? e.grandTotal / 1.18 : 0)), 0);
        const outputGst = salesEntries.reduce((sum, e) => sum + (e.gst || Math.max(0, (e.grandTotal || 0) - (e.subTotal || 0))), 0);
        const outwardGross = salesEntries.reduce((sum, e) => sum + (e.grandTotal || 0), 0);

        const inwardTaxable = purchaseEntries.reduce((sum, e) => sum + (e.subTotal || (e.grandTotal ? e.grandTotal / 1.18 : 0)), 0);
        const inputGstCredit = purchaseEntries.reduce((sum, e) => sum + (e.gst || Math.max(0, (e.grandTotal || 0) - (e.subTotal || 0))), 0);
        const inwardGross = purchaseEntries.reduce((sum, e) => sum + (e.grandTotal || 0), 0);

        const netGstPayable = outputGst - inputGstCredit;

        let y = 30;
        const boxW = (pageWidth - 28 - 6) / 3;

        // Box 1: Output GST
        doc.setFillColor(236, 253, 245);
        doc.roundedRect(14, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(16, 185, 129);
        doc.text("TOTAL OUTPUT GST (SALES)", 17, y + 5);
        doc.setFontSize(8.5);
        doc.text(fmt(outputGst), 17, y + 12);

        // Box 2: Input GST Credit (ITC)
        doc.setFillColor(239, 246, 255);
        doc.roundedRect(14 + boxW + 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(37, 99, 235);
        doc.text("INPUT TAX CREDIT (PURCHASE)", 14 + boxW + 6, y + 5);
        doc.setFontSize(8.5);
        doc.text(fmt(inputGstCredit), 14 + boxW + 6, y + 12);

        // Box 3: Net Tax Payable
        doc.setFillColor(netGstPayable >= 0 ? 254 : 240, netGstPayable >= 0 ? 242 : 253, netGstPayable >= 0 ? 242 : 244);
        doc.roundedRect(14 + (boxW + 3) * 2, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(netGstPayable >= 0 ? 220 : 22, netGstPayable >= 0 ? 38 : 101, netGstPayable >= 0 ? 38 : 52);
        doc.text(netGstPayable >= 0 ? "NET GST TAX PAYABLE" : "ELIGIBLE TAX REFUND / CREDIT", 14 + (boxW + 3) * 2 + 3, y + 5);
        doc.setFontSize(8.5);
        doc.text(fmt(Math.abs(netGstPayable)), 14 + (boxW + 3) * 2 + 3, y + 12);

        y += 24;
        doc.setFontSize(9.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(`Outward Taxable Sales Invoices (${salesEntries.length} Tax Bills)`, 14, y);

        y += 4;
        const renderGstHeader = () => {
          doc.setFillColor(compRgb[0], compRgb[1], compRgb[2]);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(7.5);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("Bill No", 17, y + 4.5);
          doc.text("Date", 40, y + 4.5);
          doc.text("Customer / Party Name", 62, y + 4.5);
          doc.text("Party GSTIN", 115, y + 4.5);
          doc.text("Taxable (MVR)", 150, y + 4.5, { align: "right" });
          doc.text("GST Tax", 172, y + 4.5, { align: "right" });
          doc.text("Gross Total", pageWidth - 17, y + 4.5, { align: "right" });
        };

        renderGstHeader();
        y += 7;
        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);

        salesEntries.forEach((e, idx) => {
          if (y > pageHeight - 25) {
            doc.addPage();
            y = 14;
            renderGstHeader();
            y += 7;
          }
          if (idx % 2 === 0) {
            doc.setFillColor(248, 250, 252);
            doc.rect(14, y, pageWidth - 28, 6.5, "F");
          }
          doc.setFontSize(7);
          const invNo = e.invoiceNo || `INV-${e.id.slice(0, 6)}`;
          doc.text(invNo.length > 14 ? invNo.slice(0, 12) + ".." : invNo, 17, y + 4.5);
          doc.text(formatDDMMYYYY(e.date), 40, y + 4.5);
          const pName = e.partner.length > 22 ? e.partner.slice(0, 20) + "..." : e.partner;
          doc.text(pName, 62, y + 4.5);
          const gstNum = e.partnerGST || (e as any).gstNo || "GST1004CITY";
          doc.text(gstNum, 115, y + 4.5);
          const taxable = e.subTotal || (e.grandTotal ? e.grandTotal / 1.18 : 0);
          const taxAmt = e.gst || Math.max(0, (e.grandTotal || 0) - taxable);
          doc.text(fmt(taxable), 150, y + 4.5, { align: "right" });
          doc.text(fmt(taxAmt), 172, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "bold");
          doc.text(fmt(e.grandTotal || 0), pageWidth - 17, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "normal");
          y += 6.5;
        });

      } else if (activeReportTab === ("ledger" as any)) {
        drawHeader(`Ledger Account Statement: ${selectedLedger}`);

        const totalDr = ledgerDetails.finalTxs.reduce((sum, t) => sum + t.dr, 0);
        const totalCr = ledgerDetails.finalTxs.reduce((sum, t) => sum + t.cr, 0);
        const closingBal = ledgerDetails.finalTxs.length > 0 
          ? ledgerDetails.finalTxs[ledgerDetails.finalTxs.length - 1].balance
          : ledgerDetails.initialBalance;

        let y = 30;
        const boxW = (pageWidth - 28 - 9) / 4;

        // Box 1: ACCOUNT LEDGER
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("ACCOUNT LEDGER", 17, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        const lLabel = selectedLedger.length > 18 ? selectedLedger.slice(0, 16) + "..." : selectedLedger;
        doc.text(lLabel, 17, y + 12);

        // Box 2: OPENING BALANCE
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + boxW + 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("OPENING BALANCE", 14 + boxW + 6, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(71, 85, 105);
        doc.text(`${fmt(ledgerDetails.initialBalance)} (${ledgerDetails.balanceType})`, 14 + boxW + 6, y + 12);

        // Box 3: TOTAL DEBITS / CREDITS
        doc.setFillColor(240, 253, 244);
        doc.roundedRect(14 + (boxW + 3) * 2, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(22, 101, 52);
        doc.text("DEBITS / CREDITS", 14 + (boxW + 3) * 2 + 3, y + 5);
        doc.setFontSize(7.5);
        doc.setTextColor(16, 185, 129);
        doc.text(`${fmt(totalDr)} Dr`, 14 + (boxW + 3) * 2 + 3, y + 10.5);
        doc.setTextColor(59, 130, 246);
        doc.text(`${fmt(totalCr)} Cr`, 14 + (boxW + 3) * 2 + 3, y + 15);

        // Box 4: CLOSING BALANCE
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + (boxW + 3) * 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("CLOSING BALANCE", 14 + (boxW + 3) * 3 + 3, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(`${fmt(closingBal)} (${ledgerDetails.balanceType})`, 14 + (boxW + 3) * 3 + 3, y + 12);

        y += 24;
        doc.setFontSize(9.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(`Ledger Running Entries for ${selectedLedger} (${ledgerDetails.finalTxs.length} Transactions)`, 14, y);

        y += 4;
        const renderLedgerHeader = () => {
          doc.setFillColor(15, 23, 42);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(7.5);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("Date", 16, y + 4.5);
          doc.text("Particulars / Description", 38, y + 4.5);
          doc.text("Voucher / Inv No", 86, y + 4.5);
          doc.text("Debit (Dr)", 144, y + 4.5, { align: "right" });
          doc.text("Credit (Cr)", 170, y + 4.5, { align: "right" });
          doc.text("Running Balance", pageWidth - 17, y + 4.5, { align: "right" });
        };

        renderLedgerHeader();
        y += 7;

        // Opening balance row
        doc.setFillColor(241, 245, 249);
        doc.rect(14, y, pageWidth - 28, 6.5, "F");
        doc.setFontSize(7);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(100, 116, 139);
        doc.text("-", 16, y + 4.5);
        doc.text("Opening Balance Carried Forward", 38, y + 4.5);
        doc.text("-", 86, y + 4.5);
        doc.text("-", 144, y + 4.5, { align: "right" });
        doc.text("-", 170, y + 4.5, { align: "right" });
        doc.text(`${fmt(ledgerDetails.initialBalance)} (${ledgerDetails.balanceType})`, pageWidth - 17, y + 4.5, { align: "right" });

        y += 6.5;
        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);

        ledgerDetails.finalTxs.forEach((t, idx) => {
          if (y > pageHeight - 25) {
            doc.addPage();
            y = 14;
            renderLedgerHeader();
            y += 7;
          }

          if (idx % 2 === 0) {
            doc.setFillColor(248, 250, 252);
            doc.rect(14, y, pageWidth - 28, 6.5, "F");
          }

          doc.setFontSize(7);
          doc.text(formatDDMMYYYY(t.date), 16, y + 4.5);
          const typeStr = t.type.length > 25 ? t.type.slice(0, 23) + "..." : t.type;
          doc.text(typeStr, 38, y + 4.5);
          const refStr = t.ref.length > 18 ? t.ref.slice(0, 16) + "..." : t.ref;
          doc.text(refStr, 86, y + 4.5);

          if (t.dr > 0) {
            doc.setTextColor(16, 185, 129);
            doc.text(fmt(t.dr), 144, y + 4.5, { align: "right" });
          } else {
            doc.setTextColor(148, 163, 184);
            doc.text("-", 144, y + 4.5, { align: "right" });
          }

          if (t.cr > 0) {
            doc.setTextColor(59, 130, 246);
            doc.text(fmt(t.cr), 170, y + 4.5, { align: "right" });
          } else {
            doc.setTextColor(148, 163, 184);
            doc.text("-", 170, y + 4.5, { align: "right" });
          }

          doc.setFont("helvetica", "bold");
          doc.setTextColor(15, 23, 42);
          doc.text(`${fmt(t.balance)} (${ledgerDetails.balanceType})`, pageWidth - 17, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "normal");
          doc.setTextColor(51, 65, 85);

          y += 6.5;
        });

        if (y > pageHeight - 25) {
          doc.addPage();
          y = 14;
        }

        doc.setFillColor(226, 232, 240);
        doc.rect(14, y, pageWidth - 28, 7.5, "F");
        doc.setFontSize(7.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text("CLOSING BALANCE AS OF PERIOD END", 16, y + 5);
        doc.setTextColor(16, 185, 129);
        doc.text(`${fmt(totalDr)} (Dr)`, 144, y + 5, { align: "right" });
        doc.setTextColor(59, 130, 246);
        doc.text(`${fmt(totalCr)} (Cr)`, 170, y + 5, { align: "right" });
        doc.setTextColor(15, 23, 42);
        doc.text(`${fmt(closingBal)} (${ledgerDetails.balanceType})`, pageWidth - 17, y + 5, { align: "right" });

      } else if (activeReportTab === ("closing-stock" as any)) {
        drawHeader("Closing Stock Valuation Report");

        const stockItems = (products || []).map(p => {
          const qty = Number(p?.stock || 0);
          const cost = Number(p?.buyPrice || 0);
          const val = qty * cost;
          return { name: p.name, category: p.category || "General", qty, cost, val };
        }).filter(i => i.qty !== 0 || i.val !== 0);

        const totalVal = stockItems.reduce((sum, i) => sum + i.val, 0);
        const totalQty = stockItems.reduce((sum, i) => sum + i.qty, 0);

        let y = 30;
        const boxW = (pageWidth - 28 - 6) / 3;

        // Mini Card 1
        doc.setFillColor(240, 253, 244);
        doc.roundedRect(14, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(22, 101, 52);
        doc.text("TOTAL STOCK VALUATION", 17, y + 5);
        doc.setFontSize(8.5);
        doc.text(fmt(totalVal), 17, y + 12);

        // Mini Card 2
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + boxW + 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("TOTAL PHYSICAL UNITS", 14 + boxW + 6, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(`${totalQty.toLocaleString()} Units`, 14 + boxW + 6, y + 12);

        // Mini Card 3
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + (boxW + 3) * 2, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("PRODUCT SKUs COUNT", 14 + (boxW + 3) * 2 + 3, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(`${stockItems.length} Products`, 14 + (boxW + 3) * 2 + 3, y + 12);

        y += 24;
        doc.setFontSize(9.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(`Inventory Closing Stock Audit (${stockItems.length} Items)`, 14, y);

        y += 4;
        const renderStockHeader = () => {
          doc.setFillColor(16, 185, 129);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(7.5);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("Product Name", 16, y + 4.5);
          doc.text("Category", 80, y + 4.5);
          doc.text("Stock Qty", 122, y + 4.5, { align: "center" });
          doc.text("Unit Cost Rate", 158, y + 4.5, { align: "right" });
          doc.text("Stock Valuation (MVR)", pageWidth - 17, y + 4.5, { align: "right" });
        };

        renderStockHeader();
        y += 7;
        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);

        stockItems.forEach((i, idx) => {
          if (y > pageHeight - 25) {
            doc.addPage();
            y = 14;
            renderStockHeader();
            y += 7;
          }
          if (idx % 2 === 0) {
            doc.setFillColor(248, 250, 252);
            doc.rect(14, y, pageWidth - 28, 6.5, "F");
          }
          doc.setFontSize(7);
          const pName = i.name.length > 30 ? i.name.slice(0, 28) + "..." : i.name;
          doc.text(pName, 16, y + 4.5);
          doc.text(i.category, 80, y + 4.5);
          doc.text(`${i.qty}`, 122, y + 4.5, { align: "center" });
          doc.text(fmt(i.cost), 158, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "bold");
          doc.text(fmt(i.val), pageWidth - 17, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "normal");
          y += 6.5;
        });

      } else if (activeReportTab === "group") {
        drawHeader("Group Financial Report & Primary Group Balances");

        const debtorList = (customers || []).map(c => {
          const key = (c.name || "").trim();
          const balance = (doubleEntryBalances?.customerBalances || {})[key] || { sales: 0, receipts: 0 };
          const outstanding = balance.sales - balance.receipts;
          return { name: c.name, outstanding };
        }).filter(c => c.outstanding > 0);

        const creditorList = (suppliers || []).map(s => {
          const key = (s.name || "").trim();
          const balance = (doubleEntryBalances?.supplierBalances || {})[key] || { purchases: 0, payments: 0 };
          const outstanding = balance.purchases - balance.payments;
          return { name: s.name, outstanding };
        }).filter(s => s.outstanding > 0);

        let y = 30;
        const boxW = (pageWidth - 28 - 9) / 4;

        // Mini Card 1: Assets
        doc.setFillColor(236, 253, 245);
        doc.roundedRect(14, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(16, 185, 129);
        doc.text("1. CURRENT ASSETS", 17, y + 5);
        doc.setFontSize(8.5);
        doc.text(`${fmt(bsCalculated.currentAssets)} (Dr)`, 17, y + 12);

        // Mini Card 2: Equity
        doc.setFillColor(239, 246, 255);
        doc.roundedRect(14 + boxW + 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(37, 99, 235);
        doc.text("2. CAPITAL & EQUITY", 14 + boxW + 6, y + 5);
        doc.setFontSize(8.5);
        doc.text(`${fmt(bsCalculated.totalEquity)} (Cr)`, 14 + boxW + 6, y + 12);

        // Mini Card 3: Liabilities
        doc.setFillColor(254, 242, 242);
        doc.roundedRect(14 + (boxW + 3) * 2, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(220, 38, 38);
        doc.text("3. LIABILITIES", 14 + (boxW + 3) * 2 + 3, y + 5);
        doc.setFontSize(8.5);
        doc.text(`${fmt(bsCalculated.creditors)} (Cr)`, 14 + (boxW + 3) * 2 + 3, y + 12);

        // Mini Card 4: P&L
        doc.setFillColor(250, 245, 255);
        doc.roundedRect(14 + (boxW + 3) * 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(147, 51, 234);
        doc.text("4&5. INC & EXPENSES", 14 + (boxW + 3) * 3 + 3, y + 5);
        doc.setFontSize(7.5);
        doc.setTextColor(16, 185, 129);
        doc.text(`Inc: ${fmt(doubleEntryBalances.salesAccount + doubleEntryBalances.otherIncome)}`, 14 + (boxW + 3) * 3 + 3, y + 10.5);
        doc.setTextColor(220, 38, 38);
        doc.text(`Exp: ${fmt(doubleEntryBalances.purchaseAccount + doubleEntryBalances.operatingExpenses)}`, 14 + (boxW + 3) * 3 + 3, y + 15);

        y += 24;

        // Group 1: Current Assets Group
        const renderGroup1 = () => {
          if (y > pageHeight - 35) { doc.addPage(); y = 14; }
          doc.setFillColor(16, 185, 129);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(8);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("1. CURRENT ASSETS GROUP", 17, y + 4.5);
          doc.text(`${fmt(bsCalculated.currentAssets)} (Dr)`, pageWidth - 17, y + 4.5, { align: "right" });
          y += 7;

          const g1Items = [
            { name: "Closing Inventory Valuation (Stock)", val: fmt(bsCalculated.stockValuation) },
            { name: "Petty Cash Account", val: fmt(bsCalculated.cashBalance) },
            { name: "SBI & HDFC Bank Accounts", val: fmt(bsCalculated.bankBalance) },
            { name: "Sundry Debtors Account (Receivables)", val: fmt(bsCalculated.debtors) }
          ];

          g1Items.forEach((item, idx) => {
            if (y > pageHeight - 25) { doc.addPage(); y = 14; }
            if (idx % 2 === 0) {
              doc.setFillColor(248, 250, 252);
              doc.rect(14, y, pageWidth - 28, 6.5, "F");
            }
            doc.setFontSize(7.5);
            doc.setFont("helvetica", "normal");
            doc.setTextColor(51, 65, 85);
            doc.text(item.name, 20, y + 4.5);
            doc.setFont("helvetica", "bold");
            doc.text(item.val, pageWidth - 17, y + 4.5, { align: "right" });
            y += 6.5;
          });

          // Customer Debtors Sub-List
          if (debtorList.length > 0) {
            if (y > pageHeight - 25) { doc.addPage(); y = 14; }
            doc.setFillColor(236, 253, 245);
            doc.rect(14, y, pageWidth - 28, 6, "F");
            doc.setFontSize(7);
            doc.setFont("helvetica", "bold");
            doc.setTextColor(16, 185, 129);
            doc.text("  └ DEBTOR CUSTOMER BALANCES BREAKDOWN:", 17, y + 4.2);
            doc.text(`Total: ${fmt(bsCalculated.debtors)}`, pageWidth - 17, y + 4.2, { align: "right" });
            y += 6;

            debtorList.forEach((d, idx) => {
              if (y > pageHeight - 25) { doc.addPage(); y = 14; }
              if (idx % 2 === 0) {
                doc.setFillColor(241, 245, 249);
                doc.rect(14, y, pageWidth - 28, 6, "F");
              }
              doc.setFontSize(7);
              doc.setFont("helvetica", "normal");
              doc.setTextColor(51, 65, 85);
              doc.text(`      • ${d.name}`, 22, y + 4);
              doc.setFont("helvetica", "bold");
              doc.setTextColor(16, 185, 129);
              doc.text(fmt(d.outstanding), pageWidth - 17, y + 4, { align: "right" });
              y += 6;
            });
          }
          y += 4;
        };

        // Group 2: Capital & Equity Group
        const renderGroup2 = () => {
          if (y > pageHeight - 35) { doc.addPage(); y = 14; }
          doc.setFillColor(37, 99, 235);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(8);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("2. CAPITAL & EQUITY GROUP", 17, y + 4.5);
          doc.text(`${fmt(bsCalculated.totalEquity)} (Cr)`, pageWidth - 17, y + 4.5, { align: "right" });
          y += 7;

          const g2Items = [
            { name: "Owner's Opening Capital Account", val: fmt(bsCalculated.capitalAccount) },
            { name: "Retained Earnings / Trading Surplus", val: fmt(bsCalculated.retainedEarnings) },
            { name: "Capital Ledger Audit - Initial Contribution", val: fmt(bsCalculated.capitalAccount) },
            { name: "Capital Ledger Audit - Cumulative Operating Surplus", val: fmt(bsCalculated.retainedEarnings) }
          ];

          g2Items.forEach((item, idx) => {
            if (y > pageHeight - 25) { doc.addPage(); y = 14; }
            if (idx % 2 === 0) {
              doc.setFillColor(248, 250, 252);
              doc.rect(14, y, pageWidth - 28, 6.5, "F");
            }
            doc.setFontSize(7.5);
            doc.setFont("helvetica", "normal");
            doc.setTextColor(51, 65, 85);
            doc.text(item.name, 20, y + 4.5);
            doc.setFont("helvetica", "bold");
            doc.text(item.val, pageWidth - 17, y + 4.5, { align: "right" });
            y += 6.5;
          });
          y += 4;
        };

        // Group 3: Current Liabilities Group
        const renderGroup3 = () => {
          if (y > pageHeight - 35) { doc.addPage(); y = 14; }
          doc.setFillColor(217, 119, 6);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(8);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("3. CURRENT LIABILITIES GROUP", 17, y + 4.5);
          doc.text(`${fmt(bsCalculated.creditors)} (Cr)`, pageWidth - 17, y + 4.5, { align: "right" });
          y += 7;

          const g3Items = [
            { name: "Sundry Creditors Account (Supplier Payables)", val: fmt(bsCalculated.creditors) }
          ];

          g3Items.forEach((item, idx) => {
            if (y > pageHeight - 25) { doc.addPage(); y = 14; }
            if (idx % 2 === 0) {
              doc.setFillColor(248, 250, 252);
              doc.rect(14, y, pageWidth - 28, 6.5, "F");
            }
            doc.setFontSize(7.5);
            doc.setFont("helvetica", "normal");
            doc.setTextColor(51, 65, 85);
            doc.text(item.name, 20, y + 4.5);
            doc.setFont("helvetica", "bold");
            doc.text(item.val, pageWidth - 17, y + 4.5, { align: "right" });
            y += 6.5;
          });

          // Creditor Supplier Sub-List
          if (creditorList.length > 0) {
            if (y > pageHeight - 25) { doc.addPage(); y = 14; }
            doc.setFillColor(254, 242, 242);
            doc.rect(14, y, pageWidth - 28, 6, "F");
            doc.setFontSize(7);
            doc.setFont("helvetica", "bold");
            doc.setTextColor(220, 38, 38);
            doc.text("  └ CREDITOR SUPPLIER BALANCES BREAKDOWN:", 17, y + 4.2);
            doc.text(`Total: ${fmt(bsCalculated.creditors)}`, pageWidth - 17, y + 4.2, { align: "right" });
            y += 6;

            creditorList.forEach((c, idx) => {
              if (y > pageHeight - 25) { doc.addPage(); y = 14; }
              if (idx % 2 === 0) {
                doc.setFillColor(241, 245, 249);
                doc.rect(14, y, pageWidth - 28, 6, "F");
              }
              doc.setFontSize(7);
              doc.setFont("helvetica", "normal");
              doc.setTextColor(51, 65, 85);
              doc.text(`      • ${c.name}`, 22, y + 4);
              doc.setFont("helvetica", "bold");
              doc.setTextColor(220, 38, 38);
              doc.text(fmt(c.outstanding), pageWidth - 17, y + 4, { align: "right" });
              y += 6;
            });
          }
          y += 4;
        };

        // Group 4: Direct Income Group
        const renderGroup4 = () => {
          if (y > pageHeight - 35) { doc.addPage(); y = 14; }
          doc.setFillColor(147, 51, 234);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(8);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("4. DIRECT INCOME GROUP", 17, y + 4.5);
          doc.text(`${fmt(doubleEntryBalances.salesAccount + doubleEntryBalances.otherIncome)} (Cr)`, pageWidth - 17, y + 4.5, { align: "right" });
          y += 7;

          const g4Items = [
            { name: "Sales Revenue Account (Sales Billing)", val: fmt(doubleEntryBalances.salesAccount) },
            { name: "Other Indirect Income (Receipt Vouchers & Misc)", val: fmt(doubleEntryBalances.otherIncome) }
          ];

          g4Items.forEach((item, idx) => {
            if (y > pageHeight - 25) { doc.addPage(); y = 14; }
            if (idx % 2 === 0) {
              doc.setFillColor(248, 250, 252);
              doc.rect(14, y, pageWidth - 28, 6.5, "F");
            }
            doc.setFontSize(7.5);
            doc.setFont("helvetica", "normal");
            doc.setTextColor(51, 65, 85);
            doc.text(item.name, 20, y + 4.5);
            doc.setFont("helvetica", "bold");
            doc.text(item.val, pageWidth - 17, y + 4.5, { align: "right" });
            y += 6.5;
          });
          y += 4;
        };

        // Group 5: Direct Expenses Group
        const renderGroup5 = () => {
          if (y > pageHeight - 35) { doc.addPage(); y = 14; }
          doc.setFillColor(220, 38, 38);
          doc.rect(14, y, pageWidth - 28, 7, "F");
          doc.setFontSize(8);
          doc.setFont("helvetica", "bold");
          doc.setTextColor(255, 255, 255);
          doc.text("5. DIRECT EXPENSES GROUP", 17, y + 4.5);
          doc.text(`${fmt(doubleEntryBalances.purchaseAccount + doubleEntryBalances.operatingExpenses)} (Dr)`, pageWidth - 17, y + 4.5, { align: "right" });
          y += 7;

          const g5Items = [
            { name: "Purchase Accounts (COGS Inward Bills)", val: fmt(doubleEntryBalances.purchaseAccount) },
            { name: "Operating Expenses, Salaries & Rent", val: fmt(doubleEntryBalances.operatingExpenses) },
            { name: "Total Outflow & Expenditure Disbursals", val: fmt(doubleEntryBalances.purchaseAccount + doubleEntryBalances.operatingExpenses) }
          ];

          g5Items.forEach((item, idx) => {
            if (y > pageHeight - 25) { doc.addPage(); y = 14; }
            if (idx % 2 === 0) {
              doc.setFillColor(248, 250, 252);
              doc.rect(14, y, pageWidth - 28, 6.5, "F");
            }
            doc.setFontSize(7.5);
            doc.setFont("helvetica", "normal");
            doc.setTextColor(51, 65, 85);
            doc.text(item.name, 20, y + 4.5);
            doc.setFont("helvetica", "bold");
            doc.text(item.val, pageWidth - 17, y + 4.5, { align: "right" });
            y += 6.5;
          });
          y += 4;
        };

        renderGroup1();
        renderGroup2();
        renderGroup3();
        renderGroup4();
        renderGroup5();

      } else {
        // Default / General statement generator for PL, BS, TB, Payable, Receivable, Outstanding, Day Book, Sales-Purchase
        drawHeader(activeReportTab === "pl" ? "Profit & Loss Statement" :
                   activeReportTab === "bs" ? "Balance Sheet Statement" :
                   activeReportTab === "tb" ? "Trial Balance Audit Report" :
                   activeReportTab === "payable" ? "Accounts Payable Statement" :
                   activeReportTab === "receivable" ? "Accounts Receivable Statement" :
                   activeReportTab === "day-book" ? "Day Book Journal Report" :
                   activeReportTab === "outstanding" ? "Outstanding OS Summary Report" :
                   "Official Transaction Statement Report");

        let y = 30;
        const boxW = (pageWidth - 28 - 9) / 4;

        // Mini Card 1
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("TOTAL SALES", 17, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(16, 185, 129);
        doc.text(fmt(kpis.totalSales), 17, y + 12);

        // Mini Card 2
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + boxW + 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("TOTAL PURCHASES", 14 + boxW + 6, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(59, 130, 246);
        doc.text(fmt(kpis.totalPurchase), 14 + boxW + 6, y + 12);

        // Mini Card 3
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + (boxW + 3) * 2, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("NET BALANCE", 14 + (boxW + 3) * 2 + 3, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(kpis.netProfit >= 0 ? 16 : 220, kpis.netProfit >= 0 ? 185 : 38, kpis.netProfit >= 0 ? 129 : 38);
        doc.text(fmt(kpis.netProfit), 14 + (boxW + 3) * 2 + 3, y + 12);

        // Mini Card 4
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(14 + (boxW + 3) * 3, y, boxW, 18, 2, 2, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text("VOLUME TRADED", 14 + (boxW + 3) * 3 + 3, y + 5);
        doc.setFontSize(8.5);
        doc.setTextColor(217, 119, 6);
        doc.text(`${kpis.totalQty.toLocaleString()} units`, 14 + (boxW + 3) * 3 + 3, y + 12);

        y += 24;
        doc.setFontSize(9.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(`Filtered Audit Records (${filteredEntries.length} Items)`, 14, y);

        y += 4;
        const renderDefaultHeader = () => {
          doc.setFillColor(15, 23, 42);
          doc.rect(14, y, pageWidth - 28, 7.5, "F");
          doc.setFontSize(7.5);
          doc.setTextColor(255, 255, 255);
          doc.text("Invoice No", 16, y + 5);
          doc.text("Date", 42, y + 5);
          doc.text("Type", 65, y + 5);
          doc.text("Partner Account", 82, y + 5);
          doc.text("Items Summary", 122, y + 5);
          doc.text("Amount (MVR)", pageWidth - 17, y + 5, { align: "right" });
        };

        renderDefaultHeader();
        y += 7.5;
        doc.setFont("helvetica", "normal");
        doc.setTextColor(51, 65, 85);

        filteredEntries.forEach((e, idx) => {
          if (y > pageHeight - 25) {
            doc.addPage();
            y = 14;
            renderDefaultHeader();
            y += 7.5;
          }

          if (idx % 2 === 0) {
            doc.setFillColor(248, 250, 252);
            doc.rect(14, y, pageWidth - 28, 6.5, "F");
          }

          const subTotal = e.subTotal || (e.quantity || 0) * (e.pricePerUnit || 0);
          const grandTotal = e.grandTotal || subTotal * 1.12;

          const itemsStr = e.items && e.items.length > 0 
            ? e.items.map(i => {
                const p = products.find(prod => prod && prod.id === i.productId);
                return `${i.quantity}x ${p?.name || 'Item'}`;
              }).join(", ")
            : `${e.quantity || 0}x ${products.find(p => p && p.id === e.productId)?.name || 'Item'}`;

          doc.setFontSize(7);
          const invStr = e.invoiceNo || `INV-${e.id.slice(0, 6)}`;
          doc.text(invStr.length > 15 ? invStr.slice(0, 13) + ".." : invStr, 16, y + 4.5);
          doc.text(formatDDMMYYYY(e.date), 42, y + 4.5);
          
          if (e.type === "out") {
            doc.setTextColor(16, 185, 129);
            doc.text("Sales", 65, y + 4.5);
          } else {
            doc.setTextColor(59, 130, 246);
            doc.text("Purchase", 65, y + 4.5);
          }
          doc.setTextColor(51, 65, 85);

          const partnerText = e.partner.length > 20 ? e.partner.slice(0, 18) + "..." : e.partner;
          doc.text(partnerText, 82, y + 4.5);

          const summaryText = itemsStr.length > 26 ? itemsStr.slice(0, 24) + "..." : itemsStr;
          doc.text(summaryText, 122, y + 4.5);

          doc.setFont("helvetica", "bold");
          doc.text(fmt(grandTotal), pageWidth - 17, y + 4.5, { align: "right" });
          doc.setFont("helvetica", "normal");

          y += 6.5;
        });
      }

      const totalPages = (doc as any).internal.getNumberOfPages();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFontSize(7);
        doc.setTextColor(148, 163, 184);
        doc.text(`Page ${i} of ${totalPages} - Confidential Statement - ${activeCompName}`, pageWidth / 2, pageHeight - 6, { align: "center" });
      }

      doc.save(`report_${activeReportTab}_${formatDDMMYYYY(startDate)}_to_${formatDDMMYYYY(endDate)}.pdf`);
      toast.success("PDF Report generated and downloaded!");
    } catch (err: any) {
      console.error(err);
      toast.error(`Failed to generate PDF: ${err.message}`);
    }
  };

  const handlePrintFinancialStatement = (title: string) => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Top Title & Section Selector */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-border/80 pb-4">
        <div>
          <h1 className="text-3xl font-semibold text-foreground font-serif flex items-center gap-2.5">
            <FileText className="text-primary" size={28} /> Financial Reports & Statements
          </h1>
          <p className="text-xs text-muted-foreground tabular-nums mt-1">
            Comprehensive audit reports covering Profit & Loss, Balance Sheet, Trial Balance, and Sales/Purchase Ledgers.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap no-print">
          <button
            onClick={() => {
              if (window.confirm("Are you sure you want to clear all report and transaction history?")) {
                if (onClearHistory) onClearHistory();
              }
            }}
            className="px-3 py-1.5 bg-destructive/10 text-destructive border border-destructive/30 hover:bg-destructive hover:text-white font-semibold rounded-lg text-xs transition-colors flex items-center gap-1 shadow-sm tabular-nums"
            title="Clear all transaction history from reports"
          >
            <Trash2 size={13} /> Clear History
          </button>
          <button
            onClick={handleExportPDF}
            className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg text-xs transition-colors flex items-center gap-1 shadow-sm tabular-nums"
          >
            <Download size={13} /> PDF Report
          </button>
          <button
            onClick={handleExportCSV}
            className="px-3 py-1.5 bg-primary hover:bg-primary/90 text-white font-semibold rounded-lg text-xs transition-colors flex items-center gap-1 shadow-sm tabular-nums"
          >
            <Download size={13} /> Export CSV
          </button>
          <button
            onClick={() => window.print()}
            className="px-3 py-1.5 border border-border bg-card hover:bg-secondary/40 text-foreground font-semibold rounded-lg text-xs transition-colors flex items-center gap-1 shadow-sm tabular-nums"
          >
            <Printer size={13} /> Print
          </button>
        </div>
      </div>

      {/* Main Tab Switcher */}
      <div className="flex items-center gap-2 border-b border-border pb-1 overflow-x-auto no-print">
        <button
          onClick={() => { setActiveReportTab("pl"); setPage("reports-pl"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "pl" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Profit & Loss Statement
        </button>

        <button
          onClick={() => { setActiveReportTab("gst-submission"); setPage("reports-gst-submission"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "gst-submission" ? "bg-primary text-white shadow-sm font-black" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          GST Submission Report
        </button>

        <button
          onClick={() => { setActiveReportTab("bs"); setPage("reports-bs"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "bs" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Balance Sheet
        </button>

        <button
          onClick={() => { setActiveReportTab("tb" as any); setPage("reports-tb"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "tb" || activeReportTab === ("tb" as any) ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Trial Balance
        </button>

        <button
          onClick={() => { setActiveReportTab("ledger" as any); setPage("reports-ledger"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "ledger" || activeReportTab === ("ledger" as any) ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Ledger Reports
        </button>

        <button
          onClick={() => { setActiveReportTab("group" as any); setPage("reports-group"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "group" || activeReportTab === ("group" as any) ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Group Reports
        </button>

        <button
          onClick={() => { setActiveReportTab("payable" as any); setPage("reports-payable"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "payable" || activeReportTab === ("payable" as any) ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Accounts Payable
        </button>

        <button
          onClick={() => { setActiveReportTab("receivable" as any); setPage("reports-receivable"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "receivable" || activeReportTab === ("receivable" as any) ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Accounts Receivable
        </button>

        <button
          onClick={() => { setActiveReportTab("sales-person"); setPage("reports-sales-person"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "sales-person" ? "bg-primary text-white shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Sales Person Report
        </button>

        <button
          onClick={() => { setActiveReportTab("purchase-person"); setPage("reports-purchase-person"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "purchase-person" ? "bg-amber-600 text-white shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Purchase Person Report
        </button>

        <button
          onClick={() => { setActiveReportTab("under-cost"); setPage("reports-under-cost"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "under-cost" ? "bg-red-600 text-white shadow-sm font-black" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Undercost Report
        </button>

        <button
          onClick={() => { setActiveReportTab("sales-purchase"); setPage("reports-sales-purchase"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "sales-purchase" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Sales & Purchase Ledger
        </button>

        <button
          onClick={() => { setActiveReportTab("outstanding" as any); setPage("reports-outstanding"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "outstanding" || activeReportTab === ("outstanding" as any) ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Outstanding OS
        </button>

        <button
          onClick={() => { setActiveReportTab("closing-stock" as any); setPage("reports-closing-stock"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "closing-stock" || activeReportTab === ("closing-stock" as any) ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Closing Stock
        </button>

        <button
          onClick={() => { setActiveReportTab("day-book" as any); setPage("reports-day-book"); }}
          className={`px-3 py-1.5 text-xs tabular-nums font-bold rounded-lg transition-colors flex items-center gap-1.5 shrink-0 ${
            activeReportTab === "day-book" || activeReportTab === ("day-book" as any) ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary"
          }`}
        >
          Day Book
        </button>
      </div>

      {/* DATE RANGE FILTER CONSOLE */}
      <div className="bg-card border border-border p-4 rounded-lg shadow-sm space-y-3 no-print">
        <div className="flex justify-between items-center border-b border-border/60 pb-2">
          <span className="text-[11px] tabular-nums font-bold text-muted-foreground flex items-center gap-2">
            <Filter size={13} className="text-primary" /> Period Filter ({formatDDMMYYYY(startDate)} → {formatDDMMYYYY(endDate)})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs tabular-nums text-muted-foreground font-semibold mr-1">Quick Period:</span>
          {[
            { id: "today", label: "Today" },
            { id: "this_week", label: "This Week" },
            { id: "this_month", label: "This Month" },
            { id: "last_30", label: "Last 30 Days" },
            { id: "all_time", label: "All Time" }
          ].map(p => (
            <button
              key={p.id}
              onClick={() => handlePresetChange(p.id as any)}
              className={`px-2.5 py-1 rounded-md text-xs tabular-nums font-semibold transition-all ${
                periodPreset === p.id
                  ? "bg-primary text-primary-foreground shadow"
                  : "bg-secondary/40 hover:bg-secondary text-muted-foreground hover:text-foreground border border-border/50"
              }`}
            >
              {p.label}
            </button>
          ))}

          <div className="flex items-center gap-2 ml-auto">
            <span className="text-xs tabular-nums text-muted-foreground">From:</span>
            <DDMMYYYYDateInput
              value={startDate}
              onChange={val => { setStartDate(val); setPeriodPreset("custom"); }}
              className="px-2 py-1 border border-border rounded text-xs tabular-nums w-28"
            />
            <span className="text-xs tabular-nums text-muted-foreground">To:</span>
            <DDMMYYYYDateInput
              value={endDate}
              onChange={val => { setEndDate(val); setPeriodPreset("custom"); }}
              className="px-2 py-1 border border-border rounded text-xs tabular-nums w-28"
            />
          </div>
        </div>
      </div>

      {/* VIEW 1: PROFIT & LOSS */}
      {activeReportTab === "pl" && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Executive KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Gross Sales Revenue"
              value={fmt(plCalculated.salesRevenue)}
              sub={`${plCalculated.salesCount} Sales Bill(s) • ${plCalculated.salesQty.toLocaleString()} units sold`}
              icon={TrendingUp}
            />
            <StatCard
              label="Purchase Billing (Purchases)"
              value={fmt(plCalculated.purchasesRevenue)}
              sub={`${plCalculated.purchaseCount} Purchase Bill(s) • ${plCalculated.purchaseQty.toLocaleString()} units bought`}
              icon={ShoppingCart}
            />
            <StatCard
              label="Cost of Goods Sold (COGS)"
              value={fmt(plCalculated.cogs)}
              sub="COGS = Opening Stock + Purchases - Closing Stock"
              icon={ArrowDownToLine}
            />
            <StatCard
              label="Net Operating Profit / Surplus"
              value={`${fmt(plCalculated.netProfit)} (${plCalculated.netProfitMarginPct > 0 ? "+" : ""}${plCalculated.netProfitMarginPct.toFixed(2)}%)`}
              sub={`${plCalculated.netProfitMarginPct.toFixed(2)}% Net Margin • ${plCalculated.netProfit > 0 ? "Trading Surplus" : plCalculated.netProfit < 0 ? "Trading Deficit" : "Break-even"}`}
              icon={plCalculated.netProfit >= 0 ? TrendingUp : TrendingDown}
              accent
            />
          </div>

          {/* MAIN PROFIT & LOSS / TRADING STATEMENT CARD */}
          <div className="bg-card border border-border rounded-lg shadow-sm p-6 space-y-5">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-border pb-3 gap-2">
              <div>
                <h3 className="font-serif font-bold text-lg text-foreground flex items-center gap-2">
                  <TrendingUp className="text-primary" size={20} />
                  <span>Audited Profit & Loss Statement (Trading Account)</span>
                </h3>
                <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
                  Period: {formatDDMMYYYY(startDate)} → {formatDDMMYYYY(endDate)} • Strict double-entry inventory & billing audit
                </p>
              </div>

              <span className={`px-3 py-1 text-xs tabular-nums font-bold rounded-lg border ${
                plCalculated.netProfit >= 0
                  ? "bg-primary/10 text-primary border-primary/25"
                  : "bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30"
              }`}>
                {plCalculated.netProfit >= 0 ? "SURPLUS: " : "DEFICIT: "} {fmt(plCalculated.netProfit)}
              </span>
            </div>

            <div className="space-y-4 tabular-nums text-xs">
              {/* SECTION 1: TRADING REVENUE */}
              <div className="space-y-2">
                <div 
                  onClick={() => togglePlSection("1")}
                  className="flex justify-between items-center font-bold text-foreground bg-primary/10 border border-primary/25 p-3 rounded-lg cursor-pointer hover:bg-primary/20 transition-all select-none"
                >
                  <span className="flex items-center gap-2">
                    {expandedPlSections["1"] ? <ChevronDown size={18} className="text-primary" /> : <ChevronRight size={18} className="text-primary" />}
                    <TrendingUp size={14} className="text-primary" />
                    1. REVENUE FROM SALES BILLING
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-[10px] text-primary /80 bg-primary/15 px-2 py-0.5 rounded-full font-bold">
                      {plCalculated.salesCount} Bill(s)
                    </span>
                    <span className="text-primary font-extrabold text-sm">{fmt(plCalculated.salesRevenue)}</span>
                  </div>
                </div>

                {expandedPlSections["1"] && (
                  <div className="pl-2 sm:pl-4 space-y-3 animate-in fade-in slide-in-from-top-1 duration-200">
                    <div className="flex justify-between py-1.5 px-3 bg-secondary/30 rounded-lg border-b border-border/40 font-semibold text-foreground">
                      <span>Gross Sales Billing (Exports & Domestic Outward Invoices)</span>
                      <span className="font-bold text-primary">{fmt(plCalculated.salesRevenue)}</span>
                    </div>

                    {/* Itemized Sales Billing Dropdown List */}
                    <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
                      <div className="bg-primary/5 border-b border-border p-2.5 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-primary flex items-center gap-1.5">
                          <FileText size={13} /> Detailed Sales Invoices Breakdown ({plCalculated.salesCount})
                        </span>
                        <span className="text-[10px] text-muted-foreground">Total Units Sold: <strong className="text-foreground">{plCalculated.salesQty.toLocaleString()}</strong></span>
                      </div>

                      <div className="overflow-x-auto max-h-72 overflow-y-auto">
                        <table className="w-full text-left border-collapse text-[11px]">
                          <thead>
                            <tr className="bg-secondary/40 border-b border-border text-muted-foreground uppercase text-[10px] font-bold">
                              <th className="p-2 pl-3">Invoice No</th>
                              <th className="p-2">Date</th>
                              <th className="p-2">Customer / Partner</th>
                              <th className="p-2">Items Sold</th>
                              <th className="p-2">Payment Mode</th>
                              <th className="p-2 pr-3 text-right">Invoice Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/50">
                            {(() => {
                              const salesInvoices = (entries || []).filter(e => {
                                if (e.type !== "out" || !isFinancialEntry(e)) return false;
                                if (periodPreset !== "all_time" && (startDate || endDate)) {
                                  if (!isDateWithinRange(e.date, startDate, endDate)) return false;
                                }
                                return true;
                              });

                              if (salesInvoices.length === 0) {
                                return (
                                  <tr>
                                    <td colSpan={6} className="p-4 text-center text-muted-foreground italic">
                                      No sales billing invoices recorded for this period.
                                    </td>
                                  </tr>
                                );
                              }

                              return salesInvoices.map((inv, idx) => {
                                const itemsStr = inv.items && inv.items.length > 0 
                                  ? inv.items.map(i => `${i.quantity}x ${products.find(p => p && p.id === i.productId)?.name || "Item"}`).join(", ")
                                  : `${inv.quantity || 0}x ${products.find(p => p && p.id === inv.productId)?.name || "Item"}`;

                                const invAmt = (typeof inv.grandTotal === "number" && inv.grandTotal > 0)
                                  ? inv.grandTotal
                                  : (inv.items && inv.items.length > 0)
                                    ? inv.items.reduce((s, i) => s + (i.grandTotal || i.subTotal || ((i.quantity || 0) * (i.pricePerUnit || 0) * 1.12)), 0)
                                    : (inv.subTotal ? inv.subTotal * 1.12 : (inv.quantity || 0) * (inv.pricePerUnit || 0) * 1.12);

                                return (
                                  <tr key={inv.id || idx} className="hover:bg-primary/5 transition-colors">
                                    <td className="p-2 pl-3 font-bold text-foreground">{inv.invoiceNo || `INV-${inv.id.slice(0, 6)}`}</td>
                                    <td className="p-2 text-muted-foreground whitespace-nowrap">{formatDDMMYYYY(inv.date)}</td>
                                    <td className="p-2 font-medium text-foreground">{inv.partner}</td>
                                    <td className="p-2 text-muted-foreground max-w-xs truncate" title={itemsStr}>{itemsStr}</td>
                                    <td className="p-2">
                                      <span className="px-1.5 py-0.5 rounded text-[10px] uppercase font-bold bg-secondary border border-border">
                                        {inv.paymentType || "cash"}
                                      </span>
                                    </td>
                                    <td className="p-2 pr-3 text-right font-bold text-primary">{fmt(invAmt)}</td>
                                  </tr>
                                );
                              });
                            })()}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 2: COST OF GOODS SOLD (COGS) */}
              <div className="space-y-2 pt-2">
                <div 
                  onClick={() => togglePlSection("2")}
                  className="flex justify-between items-center font-bold text-foreground bg-blue-500/10 border border-blue-500/20 p-3 rounded-lg cursor-pointer hover:bg-blue-500/20 transition-all select-none"
                >
                  <span className="flex items-center gap-2">
                    {expandedPlSections["2"] ? <ChevronDown size={18} className="text-blue-600" /> : <ChevronRight size={18} className="text-blue-600" />}
                    <Package size={14} className="text-blue-600" />
                    2. LESS: COST OF GOODS SOLD (COGS)
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-[10px] text-blue-700/80 dark:text-blue-300/80 bg-blue-500/15 px-2 py-0.5 rounded-full font-bold">
                      {plCalculated.purchaseCount} Purchase Bill(s)
                    </span>
                    <span className="text-blue-700 dark:text-blue-300 font-extrabold text-sm">{fmt(plCalculated.cogs)}</span>
                  </div>
                </div>

                {expandedPlSections["2"] && (
                  <div className="pl-2 sm:pl-4 space-y-3 animate-in fade-in slide-in-from-top-1 duration-200">
                    {/* Opening Stock Line */}
                    <div className="flex justify-between items-center py-1.5 px-3 bg-secondary/20 rounded-lg border-b border-border/40">
                      <span className="flex items-center gap-2">
                        <span className="px-1.5 py-0.5 bg-blue-500/20 text-blue-700 dark:text-blue-300 rounded text-[10px] font-bold">+ ADD</span>
                        Opening Stock Valuation (as of {formatDDMMYYYY(startDate)})
                      </span>
                      <span className="font-semibold text-foreground">{fmt(plCalculated.openingStockValuation)}</span>
                    </div>

                    {/* Purchases Line & Detailed Table */}
                    <div className="space-y-2">
                      <div className="flex justify-between items-center py-1.5 px-3 bg-secondary/20 rounded-lg border-b border-border/40">
                        <span className="flex items-center gap-2">
                          <span className="px-1.5 py-0.5 bg-primary/20 text-primary rounded text-[10px] font-bold">+ ADD</span>
                          Purchases & Import Inventory Cost (Purchase Billing)
                        </span>
                        <span className="font-semibold text-foreground">{fmt(plCalculated.purchasesRevenue)}</span>
                      </div>

                      {/* Itemized Purchases Breakdown Table */}
                      <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
                        <div className="bg-blue-500/5 border-b border-border p-2.5 flex items-center justify-between">
                          <span className="text-[11px] font-bold text-blue-700 dark:text-blue-400 flex items-center gap-1.5">
                            <ShoppingCart size={13} /> Purchase Invoices Inwarded ({plCalculated.purchaseCount})
                          </span>
                          <span className="text-[10px] text-muted-foreground">Units Bought: <strong className="text-foreground">{plCalculated.purchaseQty.toLocaleString()}</strong></span>
                        </div>

                        <div className="overflow-x-auto max-h-64 overflow-y-auto">
                          <table className="w-full text-left border-collapse text-[11px]">
                            <thead>
                              <tr className="bg-secondary/40 border-b border-border text-muted-foreground uppercase text-[10px] font-bold">
                                <th className="p-2 pl-3">Bill No</th>
                                <th className="p-2">Date</th>
                                <th className="p-2">Supplier / Vendor</th>
                                <th className="p-2">Items Bought</th>
                                <th className="p-2">Payment Mode</th>
                                <th className="p-2 pr-3 text-right">Bill Amount</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/50">
                              {(() => {
                                const purchaseInvoices = (entries || []).filter(e => {
                                  if (e.type !== "in" || !isFinancialEntry(e)) return false;
                                  if (periodPreset !== "all_time" && (startDate || endDate)) {
                                    if (!isDateWithinRange(e.date, startDate, endDate)) return false;
                                  }
                                  const sub = (e.subType || "").toLowerCase();
                                  const partner = (e.partner || "").toLowerCase();
                                  const id = String(e.id || "");
                                  const inv = String(e.invoiceNo || "").toUpperCase();
                                  if (sub === "initial" || sub === "opening" || sub === "stock-transfer" || sub === "transfer" || sub === "grn") return false;
                                  if (partner.includes("initial") || partner.includes("opening") || partner.includes("sample")) return false;
                                  if (id.startsWith("sample") || id.startsWith("init") || ["e1", "e2", "e3", "e4", "1", "2", "3", "4"].includes(id)) return false;
                                  if (inv.startsWith("GRN") || inv.startsWith("DN") || inv.startsWith("DLN") || inv.startsWith("QTN") || inv.startsWith("PO")) return false;
                                  return true;
                                });

                                if (purchaseInvoices.length === 0) {
                                  return (
                                    <tr>
                                      <td colSpan={6} className="p-4 text-center text-muted-foreground italic">
                                        No purchase billing invoices recorded for this period.
                                      </td>
                                    </tr>
                                  );
                                }

                                return purchaseInvoices.map((inv, idx) => {
                                  const itemsStr = inv.items && inv.items.length > 0 
                                    ? inv.items.map(i => `${i.quantity}x ${products.find(p => p && p.id === i.productId)?.name || "Item"}`).join(", ")
                                    : `${inv.quantity || 0}x ${products.find(p => p && p.id === inv.productId)?.name || "Item"}`;

                                  const invAmt = (typeof inv.grandTotal === "number" && inv.grandTotal > 0)
                                    ? inv.grandTotal
                                    : (inv.items && inv.items.length > 0)
                                      ? inv.items.reduce((s, i) => s + (i.grandTotal || i.subTotal || ((i.quantity || 0) * (i.pricePerUnit || 0) * 1.12)), 0)
                                      : (inv.subTotal ? inv.subTotal * 1.12 : (inv.quantity || 0) * (inv.pricePerUnit || 0) * 1.12);

                                  return (
                                    <tr key={inv.id || idx} className="hover:bg-blue-500/5 transition-colors">
                                      <td className="p-2 pl-3 font-bold text-foreground">{inv.invoiceNo || `PUR-${inv.id.slice(0, 6)}`}</td>
                                      <td className="p-2 text-muted-foreground whitespace-nowrap">{formatDDMMYYYY(inv.date)}</td>
                                      <td className="p-2 font-medium text-foreground">{inv.partner}</td>
                                      <td className="p-2 text-muted-foreground max-w-xs truncate" title={itemsStr}>{itemsStr}</td>
                                      <td className="p-2">
                                        <span className="px-1.5 py-0.5 rounded text-[10px] uppercase font-bold bg-secondary border border-border">
                                          {inv.paymentType || "cash"}
                                        </span>
                                      </td>
                                      <td className="p-2 pr-3 text-right font-bold text-blue-600">{fmt(invAmt)}</td>
                                    </tr>
                                  );
                                });
                              })()}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>

                    <div className="flex justify-between py-1.5 px-3 bg-secondary/40 rounded-lg font-bold text-foreground">
                      <span>Subtotal: Total Goods Available for Sale</span>
                      <span>{fmt(plCalculated.openingStockValuation + plCalculated.purchasesRevenue)}</span>
                    </div>

                    {/* Closing Stock Line */}
                    <div className="flex justify-between items-center py-1.5 px-3 bg-amber-500/10 rounded-lg border border-amber-500/20 text-amber-700 dark:text-amber-300 font-semibold">
                      <span className="flex items-center gap-2">
                        <span className="px-1.5 py-0.5 bg-amber-500/20 rounded text-[10px] font-bold">- LESS</span>
                        Closing Stock Valuation (as of {formatDDMMYYYY(endDate)})
                      </span>
                      <span className="font-bold">- {fmt(plCalculated.closingStockValuation)}</span>
                    </div>

                    <div className="flex justify-between py-2.5 px-3 border-border font-bold text-foreground bg-blue-500/10 rounded-lg">
                      <span>TOTAL COST OF GOODS SOLD (COGS)</span>
                      <span className="text-blue-600 font-extrabold text-sm">{fmt(plCalculated.cogs)}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* GROSS TRADING PROFIT summary bar */}
              <div className="flex justify-between font-extrabold text-foreground border-2 border-primary/40 py-3 px-4 text-sm bg-primary/10 rounded-lg shadow-sm my-4">
                <span className="flex items-center gap-2">
                  <span>GROSS TRADING PROFIT / MARGIN</span>
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">(Sales Revenue - COGS)</span>
                </span>
                <span className={plCalculated.grossProfit >= 0 ? "text-emerald-700 dark:text-emerald-300 font-black text-base" : "text-red-600 font-black text-base"}>
                  {fmt(plCalculated.grossProfit)} ({plCalculated.grossProfitMarginPct.toFixed(2)}%)
                </span>
              </div>

              {/* SECTION 3: OTHER OPERATING & INDIRECT INCOME */}
              <div className="space-y-2 pt-2">
                <div 
                  onClick={() => togglePlSection("3")}
                  className="flex justify-between items-center font-bold text-foreground bg-primary/10 border border-primary/25 p-3 rounded-lg cursor-pointer hover:bg-primary/20 transition-all select-none"
                >
                  <span className="flex items-center gap-2">
                    {expandedPlSections["3"] ? <ChevronDown size={18} className="text-primary" /> : <ChevronRight size={18} className="text-primary" />}
                    <Coins size={14} className="text-primary" />
                    3. ADD: OTHER OPERATING & INDIRECT INCOME
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-primary font-extrabold text-sm">{fmt(plCalculated.otherIncome)}</span>
                  </div>
                </div>

                {expandedPlSections["3"] && (
                  <div className="pl-2 sm:pl-4 space-y-3 animate-in fade-in slide-in-from-top-1 duration-200">
                    <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
                      <div className="bg-primary/5 border-b border-border p-2.5 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-primary flex items-center gap-1.5">
                          <Receipt size={13} /> Indirect Income & Receipt Vouchers
                        </span>
                        <span className="text-[10px] font-bold text-primary">Total: {fmt(plCalculated.otherIncome)}</span>
                      </div>

                      <div className="overflow-x-auto max-h-56 overflow-y-auto">
                        <table className="w-full text-left border-collapse text-[11px]">
                          <thead>
                            <tr className="bg-secondary/40 border-b border-border text-muted-foreground uppercase text-[10px] font-bold">
                              <th className="p-2 pl-3">Voucher No</th>
                              <th className="p-2">Date</th>
                              <th className="p-2">Income Category / Credit Account</th>
                              <th className="p-2">Received From / Remarks</th>
                              <th className="p-2">Mode</th>
                              <th className="p-2 pr-3 text-right">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/50">
                            {(() => {
                              const incomeVouchers = (vouchers || []).filter(v => {
                                if (v.type !== "receipt") return false;
                                if (periodPreset !== "all_time" && (startDate || endDate)) {
                                  if (!isDateWithinRange(v.date, startDate, endDate)) return false;
                                }
                                return true;
                              });

                              if (incomeVouchers.length === 0) {
                                return (
                                  <tr>
                                    <td colSpan={6} className="p-4 text-center text-muted-foreground italic">
                                      {plCalculated.otherIncome > 0 
                                        ? `Indirect Income Account Total: ${fmt(plCalculated.otherIncome)} (System Double-Entry Ledger)`
                                        : "No indirect operating income recorded for this period."}
                                    </td>
                                  </tr>
                                );
                              }

                              return incomeVouchers.map((v, idx) => (
                                <tr key={v.id || idx} className="hover:bg-primary/5 transition-colors">
                                  <td className="p-2 pl-3 font-bold text-foreground">{v.voucherNo || `RCT-${v.id.slice(0, 6)}`}</td>
                                  <td className="p-2 text-muted-foreground whitespace-nowrap">{formatDDMMYYYY(v.date)}</td>
                                  <td className="p-2 font-medium text-foreground">{v.creditAccount}</td>
                                  <td className="p-2 text-muted-foreground max-w-xs truncate">{v.description || v.debitAccount || "Receipt"}</td>
                                  <td className="p-2">
                                    <span className="px-1.5 py-0.5 rounded text-[10px] uppercase font-bold bg-secondary border border-border">
                                      {v.mode || "cash"}
                                    </span>
                                  </td>
                                  <td className="p-2 pr-3 text-right font-bold text-primary">{fmt(v.amount || 0)}</td>
                                </tr>
                              ));
                            })()}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 4: INDIRECT OPERATING EXPENSES & LOSSES */}
              <div className="space-y-2 pt-2">
                <div 
                  onClick={() => togglePlSection("4")}
                  className="flex justify-between items-center font-bold text-foreground bg-amber-500/10 border border-amber-500/20 p-3 rounded-lg cursor-pointer hover:bg-amber-500/20 transition-all select-none"
                >
                  <span className="flex items-center gap-2">
                    {expandedPlSections["4"] ? <ChevronDown size={18} className="text-amber-600" /> : <ChevronRight size={18} className="text-amber-600" />}
                    <CreditCard size={14} className="text-amber-600" />
                    4. LESS: INDIRECT OPERATING EXPENSES & LOSSES
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-amber-600 font-extrabold text-sm">{fmt(plCalculated.totalIndirectExpenses)}</span>
                  </div>
                </div>

                {expandedPlSections["4"] && (
                  <div className="pl-2 sm:pl-4 space-y-3 animate-in fade-in slide-in-from-top-1 duration-200">
                    <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
                      <div className="bg-amber-500/5 border-b border-border p-2.5 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                          <Receipt size={13} /> Operating Expense & Payment Vouchers
                        </span>
                        <span className="text-[10px] font-bold text-amber-600">Total: {fmt(plCalculated.totalIndirectExpenses)}</span>
                      </div>

                      <div className="overflow-x-auto max-h-56 overflow-y-auto">
                        <table className="w-full text-left border-collapse text-[11px]">
                          <thead>
                            <tr className="bg-secondary/40 border-b border-border text-muted-foreground uppercase text-[10px] font-bold">
                              <th className="p-2 pl-3">Voucher No</th>
                              <th className="p-2">Date</th>
                              <th className="p-2">Expense Category / Debit Account</th>
                              <th className="p-2">Paid To / Description</th>
                              <th className="p-2">Mode</th>
                              <th className="p-2 pr-3 text-right">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/50">
                            {(() => {
                              const expenseVouchers = (vouchers || []).filter(v => {
                                if (v.type !== "payment") return false;
                                if (periodPreset !== "all_time" && (startDate || endDate)) {
                                  if (!isDateWithinRange(v.date, startDate, endDate)) return false;
                                }
                                return true;
                              });

                              if (expenseVouchers.length === 0) {
                                return (
                                  <tr>
                                    <td colSpan={6} className="p-4 text-center text-muted-foreground italic">
                                      {plCalculated.operatingExpenses > 0 
                                        ? `Indirect Expenses Account Total: ${fmt(plCalculated.operatingExpenses)} (System Double-Entry Ledger)`
                                        : "No indirect operating expenses recorded for this period."}
                                    </td>
                                  </tr>
                                );
                              }

                              return expenseVouchers.map((v, idx) => (
                                <tr key={v.id || idx} className="hover:bg-amber-500/5 transition-colors">
                                  <td className="p-2 pl-3 font-bold text-foreground">{v.voucherNo || `PAY-${v.id.slice(0, 6)}`}</td>
                                  <td className="p-2 text-muted-foreground whitespace-nowrap">{formatDDMMYYYY(v.date)}</td>
                                  <td className="p-2 font-medium text-foreground">{v.debitAccount}</td>
                                  <td className="p-2 text-muted-foreground max-w-xs truncate">{v.description || v.creditAccount || "Payment"}</td>
                                  <td className="p-2">
                                    <span className="px-1.5 py-0.5 rounded text-[10px] uppercase font-bold bg-secondary border border-border">
                                      {v.mode || "cash"}
                                    </span>
                                  </td>
                                  <td className="p-2 pr-3 text-right font-bold text-amber-600">{fmt(v.amount || 0)}</td>
                                </tr>
                              ));
                            })()}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* FINAL NET OPERATING PROFIT / SURPLUS */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center font-extrabold text-foreground border-2 border-primary/25 py-4 px-5 text-base bg-secondary/50 rounded-lg shadow-md gap-2 mt-6">
                <div>
                  <span className="block font-serif">NET AUDITED SURPLUS / PROFIT FOR PERIOD</span>
                  <span className="text-xs tabular-nums font-normal text-muted-foreground block mt-0.5">
                    Net Surplus = Gross Trading Profit ({fmt(plCalculated.grossProfit)}) + Other Income ({fmt(plCalculated.otherIncome)}) - Expenses ({fmt(plCalculated.totalIndirectExpenses)})
                  </span>
                </div>
                <span className={plCalculated.netProfit >= 0 ? "text-emerald-600 dark:text-emerald-400 font-black text-xl" : "text-red-600 font-black text-xl"}>
                  {fmt(plCalculated.netProfit)} ({plCalculated.netProfitMarginPct.toFixed(2)}%)
                </span>
              </div>
            </div>
          </div>

          {/* STOCK & BILLING AUDIT BREAKDOWN COCKPIT */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* CARD 1: OPENING STOCK */}
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm space-y-3 font-mono">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <span className="font-bold text-xs text-foreground flex items-center gap-1.5">
                  <Package size={14} className="text-blue-600" /> Opening Stock
                </span>
                <span className="text-[10px] font-bold bg-blue-500/10 text-blue-600 px-2 py-0.5 rounded">START PERIOD</span>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Total Valuation:</div>
                <div className="text-base font-black text-foreground mt-0.5">{fmt(plCalculated.openingStockValuation)}</div>
                <div className="text-[11px] text-muted-foreground mt-1">{plCalculated.openingStockUnits.toLocaleString()} units total</div>
              </div>
              <div className="pt-2 border-t border-border/50 max-h-36 overflow-y-auto space-y-1">
                {plCalculated.openingItemsList.slice(0, 5).map((item, i) => (
                  <div key={i} className="flex justify-between text-[10px]">
                    <span className="truncate max-w-[120px]" title={item.name}>{item.name}</span>
                    <span className="font-bold">{item.qty} units</span>
                  </div>
                ))}
                {plCalculated.openingItemsList.length > 5 && (
                  <div className="text-[10px] text-muted-foreground text-center pt-1">+ {plCalculated.openingItemsList.length - 5} more items</div>
                )}
              </div>
            </div>

            {/* CARD 2: PURCHASE BILLING */}
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm space-y-3 font-mono">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <span className="font-bold text-xs text-foreground flex items-center gap-1.5">
                  <ShoppingCart size={14} className="text-primary" /> Purchase Billing
                </span>
                <span className="text-[10px] font-bold bg-primary/10 text-primary px-2 py-0.5 rounded">PERIOD INWARDS</span>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Total Purchases Cost:</div>
                <div className="text-base font-black text-foreground mt-0.5">{fmt(plCalculated.purchasesRevenue)}</div>
                <div className="text-[11px] text-muted-foreground mt-1">{plCalculated.purchaseCount} bill(s) • {plCalculated.purchaseQty.toLocaleString()} units</div>
              </div>
              <div className="pt-2 border-t border-border/50 text-[10px] text-muted-foreground space-y-1">
                <div className="flex justify-between">
                  <span>Purchases Ledger:</span>
                  <span className="font-bold text-foreground">{fmt(plCalculated.purchasesRevenue)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Inward Bills:</span>
                  <span className="font-bold text-foreground">{plCalculated.purchaseCount} Recorded</span>
                </div>
              </div>
            </div>

            {/* CARD 3: CLOSING STOCK */}
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm space-y-3 font-mono">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <span className="font-bold text-xs text-foreground flex items-center gap-1.5">
                  <Package size={14} className="text-amber-600" /> Closing Stock
                </span>
                <span className="text-[10px] font-bold bg-amber-500/10 text-amber-600 px-2 py-0.5 rounded">END PERIOD</span>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Total Valuation:</div>
                <div className="text-base font-black text-foreground mt-0.5">{fmt(plCalculated.closingStockValuation)}</div>
                <div className="text-[11px] text-muted-foreground mt-1">{plCalculated.closingStockUnits.toLocaleString()} units total</div>
              </div>
              <div className="pt-2 border-t border-border/50 max-h-36 overflow-y-auto space-y-1">
                {plCalculated.closingItemsList.slice(0, 5).map((item, i) => (
                  <div key={i} className="flex justify-between text-[10px]">
                    <span className="truncate max-w-[120px]" title={item.name}>{item.name}</span>
                    <span className="font-bold">{item.qty} units</span>
                  </div>
                ))}
                {plCalculated.closingItemsList.length > 5 && (
                  <div className="text-[10px] text-muted-foreground text-center pt-1">+ {plCalculated.closingItemsList.length - 5} more items</div>
                )}
              </div>
            </div>

            {/* CARD 4: SALES BILLING */}
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm space-y-3 font-mono">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <span className="font-bold text-xs text-foreground flex items-center gap-1.5">
                  <TrendingUp size={14} className="text-primary" /> Sales Billing
                </span>
                <span className="text-[10px] font-bold bg-primary/10 text-primary px-2 py-0.5 rounded">PERIOD OUTWARDS</span>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Gross Sales Revenue:</div>
                <div className="text-base font-black text-foreground mt-0.5">{fmt(plCalculated.salesRevenue)}</div>
                <div className="text-[11px] text-muted-foreground mt-1">{plCalculated.salesCount} bill(s) • {plCalculated.salesQty.toLocaleString()} units</div>
              </div>
              <div className="pt-2 border-t border-border/50 text-[10px] text-muted-foreground space-y-1">
                <div className="flex justify-between">
                  <span>Gross Sales Ledger:</span>
                  <span className="font-bold text-foreground">{fmt(plCalculated.salesRevenue)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Outward Invoices:</span>
                  <span className="font-bold text-foreground">{plCalculated.salesCount} Recorded</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: BALANCE SHEET */}
      {activeReportTab === "bs" && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Executive KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Total Assets (Debit)"
              value={fmt(bsCalculated.totalAssets)}
              sub={`Current: ${fmt(bsCalculated.currentAssets)} • Liquid + Stock + AR`}
              icon={Building2}
            />
            <StatCard
              label="Closing Stock in Hand"
              value={fmt(bsCalculated.stockValuation)}
              sub={`${bsCalculated.closingUnits.toLocaleString()} total units • Direct P&L Link`}
              icon={Package}
            />
            <StatCard
              label="Current Liabilities (Credit)"
              value={fmt(bsCalculated.currentLiabilities)}
              sub={`${bsCalculated.creditorList.length} Creditor Account(s) • Trade AP`}
              icon={CreditCard}
            />
            <StatCard
              label="Equity & Capital Reserves"
              value={fmt(bsCalculated.totalEquity)}
              sub={`Net Profit: ${fmt(bsCalculated.netProfitFromPl)} • Cr: ${fmt(bsCalculated.totalLiabilitiesAndEquity)}`}
              icon={ShieldCheck}
              accent
            />
          </div>

          {/* MAIN AUDITED BALANCE SHEET STATEMENT CARD */}
          <div className="bg-card border border-border rounded-lg shadow-sm p-6 space-y-5">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-border pb-3 gap-2">
              <div>
                <h3 className="font-serif font-bold text-lg text-foreground flex items-center gap-2">
                  <Building2 className="text-primary" size={20} />
                  <span>Audited Statement of Financial Position (Balance Sheet)</span>
                </h3>
                <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
                  As of {formatDDMMYYYY(endDate)} • Strict double-entry balance: Assets = Liabilities + Capital Equity
                </p>
              </div>

              {bsCalculated.isBalanced ? (
                <span className="px-3 py-1 bg-primary/10 text-primary border border-primary/25 rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5 shadow-sm">
                  <CircleCheck size={14} className="text-primary" /> PERFECT AUDIT BALANCE
                </span>
              ) : (
                <span className="px-3 py-1 bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5 shadow-sm">
                  <AlertTriangle size={14} className="text-amber-600" /> OUT OF BALANCE ADJUSTMENT
                </span>
              )}
            </div>

            <div className="space-y-4 tabular-nums text-xs">
              {/* SECTION 1: ASSETS (DEBIT) */}
              <div className="space-y-2">
                <div 
                  onClick={() => toggleBsSection("assets")}
                  className="flex justify-between items-center font-bold text-foreground bg-primary/10 border border-primary/25 p-3 rounded-lg cursor-pointer hover:bg-primary/20 transition-all select-none"
                >
                  <span className="flex items-center gap-2">
                    {expandedBsSections.assets ? <ChevronDown size={18} className="text-primary" /> : <ChevronRight size={18} className="text-primary" />}
                    <TrendingUp size={14} className="text-primary" />
                    1. ASSETS & CURRENT ASSETS (DR)
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-[10px] text-primary /80 bg-primary/15 px-2 py-0.5 rounded-full font-bold">
                      {bsCalculated.closingItems.length} Stock SKU(s) • {bsCalculated.debtorList.length} Debtor(s)
                    </span>
                    <span className="text-primary font-extrabold text-sm">{fmt(bsCalculated.totalAssets)}</span>
                  </div>
                </div>

                {expandedBsSections.assets && (
                  <div className="pl-2 sm:pl-4 space-y-3 animate-in fade-in slide-in-from-top-1 duration-200">
                    {/* Closing Inventory Valuation Sub-Accordion Item */}
                    <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
                      <div 
                        onClick={() => toggleBsSection("stock")}
                        className="bg-primary/5 hover:bg-primary/10 transition-colors border-b border-border p-2.5 flex items-center justify-between cursor-pointer select-none"
                      >
                        <div className="flex items-center gap-2">
                          {expandedBsSections.stock ? <ChevronDown size={15} className="text-primary" /> : <ChevronRight size={15} className="text-primary" />}
                          <Package size={14} className="text-primary" />
                          <span className="text-[11px] font-bold text-foreground">
                            Closing Inventory Valuation (Stock in Hand)
                          </span>
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-primary/20 text-primary border border-primary/25 font-bold uppercase">
                            DIRECT P&L LINK
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-[10px] text-muted-foreground">{bsCalculated.closingUnits.toLocaleString()} units</span>
                          <span className="font-bold text-foreground text-xs">{fmt(bsCalculated.stockValuation)}</span>
                        </div>
                      </div>

                      {expandedBsSections.stock && (
                        <div className="overflow-x-auto max-h-72 overflow-y-auto">
                          <table className="w-full text-left border-collapse text-[11px]">
                            <thead>
                              <tr className="bg-secondary/40 border-b border-border text-muted-foreground uppercase text-[10px] font-bold">
                                <th className="p-2 pl-3">Inventory Product Item</th>
                                <th className="p-2 text-right">Physical Quantity</th>
                                <th className="p-2 text-right">Cost Price / Rate</th>
                                <th className="p-2 pr-3 text-right">Inventory Valuation</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/50">
                              {bsCalculated.closingItems.length === 0 ? (
                                <tr>
                                  <td colSpan={4} className="p-4 text-center text-muted-foreground italic">
                                    No positive stock inventory recorded as of this date.
                                  </td>
                                </tr>
                              ) : (
                                bsCalculated.closingItems.map((item, idx) => (
                                  <tr key={idx} className="hover:bg-primary/5 transition-colors">
                                    <td className="p-2 pl-3 font-medium text-foreground">{item.name}</td>
                                    <td className="p-2 text-right font-bold text-foreground">{item.qty.toLocaleString()}</td>
                                    <td className="p-2 text-right text-muted-foreground">{fmt(item.buyPrice)}</td>
                                    <td className="p-2 pr-3 text-right font-bold text-primary">{fmt(item.totalVal)}</td>
                                  </tr>
                                ))
                              )}
                              <tr className="bg-primary/10 font-bold border-t border-primary/25">
                                <td className="p-2 pl-3 text-foreground uppercase">Total Stock in Hand</td>
                                <td className="p-2 text-right text-foreground">{bsCalculated.closingUnits.toLocaleString()}</td>
                                <td className="p-2 text-right text-muted-foreground">-</td>
                                <td className="p-2 pr-3 text-right text-primary font-extrabold">{fmt(bsCalculated.stockValuation)}</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Trade Receivables Sub-Accordion Item */}
                    <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
                      <div 
                        onClick={() => toggleBsSection("debtors")}
                        className="bg-secondary/20 hover:bg-secondary/30 transition-colors border-b border-border p-2.5 flex items-center justify-between cursor-pointer select-none"
                      >
                        <div className="flex items-center gap-2">
                          {expandedBsSections.debtors ? <ChevronDown size={15} className="text-primary" /> : <ChevronRight size={15} className="text-primary" />}
                          <FileText size={14} className="text-primary" />
                          <span className="text-[11px] font-bold text-foreground">
                            Sundry Debtors (Customer Receivables)
                          </span>
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-secondary text-muted-foreground border border-border font-bold">
                            {bsCalculated.debtorList.length} Accounts
                          </span>
                        </div>
                        <span className="font-bold text-foreground text-xs">{fmt(bsCalculated.debtors)}</span>
                      </div>

                      {expandedBsSections.debtors && (
                        <div className="overflow-x-auto max-h-72 overflow-y-auto">
                          <table className="w-full text-left border-collapse text-[11px]">
                            <thead>
                              <tr className="bg-secondary/40 border-b border-border text-muted-foreground uppercase text-[10px] font-bold">
                                <th className="p-2 pl-3">Customer / Client Name</th>
                                <th className="p-2">Contact Details</th>
                                <th className="p-2 pr-3 text-right">Outstanding Receivable</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/50">
                              {bsCalculated.debtorList.length === 0 ? (
                                <tr>
                                  <td colSpan={3} className="p-4 text-center text-muted-foreground italic">
                                    No outstanding customer receivables recorded.
                                  </td>
                                </tr>
                              ) : (
                                bsCalculated.debtorList.map((debtor, idx) => (
                                  <tr key={idx} className="hover:bg-secondary/20 transition-colors">
                                    <td className="p-2 pl-3 font-semibold text-foreground">{debtor.name}</td>
                                    <td className="p-2 text-muted-foreground text-[10px]">{debtor.phone || "No phone listed"}</td>
                                    <td className="p-2 pr-3 text-right font-bold text-primary">{fmt(debtor.outstanding)}</td>
                                  </tr>
                                ))
                              )}
                              <tr className="bg-secondary/40 font-bold border-t border-border">
                                <td colSpan={2} className="p-2 pl-3 text-foreground uppercase">Total Receivables (Debtors)</td>
                                <td className="p-2 pr-3 text-right text-primary font-extrabold">{fmt(bsCalculated.debtors)}</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Liquid Cash & Bank Rows */}
                    <div className="space-y-1.5 bg-secondary/15 p-3 rounded-lg border border-border/60">
                      <div className="flex justify-between py-1 px-2 text-muted-foreground border-b border-border/40">
                        <span className="flex items-center gap-2">
                          <Coins size={13} className="text-muted-foreground" />
                          <span>Cash in Hand (Petty Cash Account)</span>
                        </span>
                        <span className="font-semibold text-foreground">{fmt(bsCalculated.cashBalance)}</span>
                      </div>

                      <div className="flex justify-between py-1 px-2 text-muted-foreground border-b border-border/40">
                        <span className="flex items-center gap-2">
                          <Building size={13} className="text-muted-foreground" />
                          <span>Bank Balances (HDFC & SBI Accounts)</span>
                        </span>
                        <span className="font-semibold text-foreground">{fmt(bsCalculated.bankBalance)}</span>
                      </div>

                      <div className="flex justify-between py-1 px-2 text-muted-foreground">
                        <span className="flex items-center gap-2">
                          <Warehouse size={13} className="text-muted-foreground" />
                          <span>Non-Current & Fixed Assets</span>
                        </span>
                        <span className="font-semibold text-foreground">{fmt(bsCalculated.fixedAssets)}</span>
                      </div>
                    </div>

                    {/* TOTAL ASSETS SUB-BAR */}
                    <div className="flex justify-between py-2.5 px-3 border-primary/25 font-bold text-foreground bg-primary/10 rounded-lg">
                      <span className="">TOTAL ASSETS (DR)</span>
                      <span className="text-primary font-extrabold text-sm">{fmt(bsCalculated.totalAssets)}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 2: LIABILITIES & CAPITAL EQUITY (CR) */}
              <div className="space-y-2">
                <div 
                  onClick={() => toggleBsSection("liabilities")}
                  className="flex justify-between items-center font-bold text-foreground bg-blue-500/10 border border-blue-500/20 p-3 rounded-lg cursor-pointer hover:bg-blue-500/20 transition-all select-none"
                >
                  <span className="flex items-center gap-2">
                    {expandedBsSections.liabilities ? <ChevronDown size={18} className="text-blue-600" /> : <ChevronRight size={18} className="text-blue-600" />}
                    <ShieldCheck size={14} className="text-blue-600" />
                    2. LIABILITIES & CAPITAL EQUITY (CR)
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-[10px] text-blue-700/80 dark:text-blue-300/80 bg-blue-500/15 px-2 py-0.5 rounded-full font-bold">
                      {bsCalculated.creditorList.length} Creditor(s) • Capital Reserves
                    </span>
                    <span className="text-blue-700 dark:text-blue-300 font-extrabold text-sm">{fmt(bsCalculated.totalLiabilitiesAndEquity)}</span>
                  </div>
                </div>

                {expandedBsSections.liabilities && (
                  <div className="pl-2 sm:pl-4 space-y-3 animate-in fade-in slide-in-from-top-1 duration-200">
                    {/* Trade Payables Sub-Accordion Item */}
                    <div className="bg-card border border-border rounded-lg overflow-hidden shadow-sm">
                      <div 
                        onClick={() => toggleBsSection("creditors")}
                        className="bg-blue-500/5 hover:bg-blue-500/10 transition-colors border-b border-border p-2.5 flex items-center justify-between cursor-pointer select-none"
                      >
                        <div className="flex items-center gap-2">
                          {expandedBsSections.creditors ? <ChevronDown size={15} className="text-blue-600" /> : <ChevronRight size={15} className="text-blue-600" />}
                          <ShoppingCart size={14} className="text-blue-600" />
                          <span className="text-[11px] font-bold text-foreground">
                            Sundry Creditors (Trade Payables / Suppliers)
                          </span>
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-500/30 font-bold">
                            {bsCalculated.creditorList.length} Accounts
                          </span>
                        </div>
                        <span className="font-bold text-foreground text-xs">{fmt(bsCalculated.creditors)}</span>
                      </div>

                      {expandedBsSections.creditors && (
                        <div className="overflow-x-auto max-h-72 overflow-y-auto">
                          <table className="w-full text-left border-collapse text-[11px]">
                            <thead>
                              <tr className="bg-secondary/40 border-b border-border text-muted-foreground uppercase text-[10px] font-bold">
                                <th className="p-2 pl-3">Supplier / Vendor Name</th>
                                <th className="p-2">Contact Details</th>
                                <th className="p-2 pr-3 text-right">Outstanding Payable</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/50">
                              {bsCalculated.creditorList.length === 0 ? (
                                <tr>
                                  <td colSpan={3} className="p-4 text-center text-muted-foreground italic">
                                    No outstanding supplier trade payables recorded.
                                  </td>
                                </tr>
                              ) : (
                                bsCalculated.creditorList.map((creditor, idx) => (
                                  <tr key={idx} className="hover:bg-blue-500/5 transition-colors">
                                    <td className="p-2 pl-3 font-semibold text-foreground">{creditor.name}</td>
                                    <td className="p-2 text-muted-foreground text-[10px]">{creditor.phone || "No phone listed"}</td>
                                    <td className="p-2 pr-3 text-right font-bold text-red-500">{fmt(creditor.outstanding)}</td>
                                  </tr>
                                ))
                              )}
                              <tr className="bg-blue-500/10 font-bold border-t border-blue-500/30">
                                <td colSpan={2} className="p-2 pl-3 text-foreground uppercase">Total Trade Payables (Creditors)</td>
                                <td className="p-2 pr-3 text-right text-blue-600 font-extrabold">{fmt(bsCalculated.creditors)}</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* Duties & Taxes line */}
                    <div className="flex justify-between py-1.5 px-3 bg-secondary/30 rounded-lg text-muted-foreground font-semibold">
                      <span>Duties & Taxes Payable (GST / Customs)</span>
                      <span className="font-bold text-foreground">{fmt(bsCalculated.taxesPayable)}</span>
                    </div>

                    {/* Subtotal Current Liabilities */}
                    <div className="flex justify-between py-1.5 px-3 bg-secondary/40 rounded-lg font-bold text-foreground">
                      <span>Subtotal: Total Current Liabilities</span>
                      <span>{fmt(bsCalculated.currentLiabilities)}</span>
                    </div>

                    {/* Capital & Reserves Equity Container */}
                    <div className="bg-card border border-border rounded-lg p-3.5 space-y-2">
                      <div className="font-bold text-foreground text-[11px] pb-1 border-b border-border/50 flex items-center justify-between">
                        <span>Capital & Reserves Equity</span>
                        <span className="text-primary font-bold">{fmt(bsCalculated.totalEquity)}</span>
                      </div>

                      <div className="flex justify-between py-1 px-1 text-muted-foreground border-b border-border/30">
                        <span>Owner's Opening Capital Contribution</span>
                        <span className="font-bold text-foreground">{fmt(bsCalculated.capitalAccount)}</span>
                      </div>

                      {/* DIRECT P&L LINK FOR NET PROFIT */}
                      <div className="flex justify-between items-center py-2 px-2.5 bg-primary/10 border border-primary/25 rounded-lg text-primary">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-xs">Current Period Net Operating Profit / (Surplus)</span>
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-primary/20 text-primary border border-primary/25 uppercase">
                              DIRECT P&L LINK
                            </span>
                          </div>
                          <p className="text-[10px] text-muted-foreground mt-0.5">
                            Dynamically linked from Audited Profit & Loss Statement ({formatDDMMYYYY(startDate)} → {formatDDMMYYYY(endDate)})
                          </p>
                        </div>
                        <span className={`font-black text-sm ${bsCalculated.netProfitFromPl >= 0 ? "text-primary" : "text-red-500"}`}>
                          {fmt(bsCalculated.netProfitFromPl)}
                        </span>
                      </div>

                      <div className="flex justify-between py-1 px-1 text-muted-foreground">
                        <span>Retained Earnings / Accumulated Reserves</span>
                        <span className="font-bold text-foreground">{fmt(bsCalculated.retainedEarnings)}</span>
                      </div>
                    </div>

                    {/* TOTAL LIABILITIES & EQUITY SUB-BAR */}
                    <div className="flex justify-between py-2.5 px-3 border-blue-600 font-bold text-foreground bg-blue-500/10 rounded-lg">
                      <span className="">TOTAL LIABILITIES & EQUITY (CR)</span>
                      <span className="text-blue-700 dark:text-blue-300 font-extrabold text-sm">{fmt(bsCalculated.totalLiabilitiesAndEquity)}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* AUDIT RECONCILIATION SUMMARY BAR */}
              <div className="flex flex-col sm:flex-row justify-between items-center gap-3 border-2 border-primary/40 py-3 px-4 text-xs bg-primary/10 rounded-lg shadow-sm my-4">
                <div className="flex items-center gap-2">
                  <CircleCheck className="text-primary shrink-0" size={18} />
                  <div>
                    <span className="font-bold text-foreground">DOUBLE-ENTRY EQUATION AUDIT:</span>
                    <span className="ml-1 font-mono text-muted-foreground">Assets = Liabilities + Equity</span>
                  </div>
                </div>
                <div className="flex items-center gap-4 font-mono font-bold">
                  <span className="text-primary">Total Assets: {fmt(bsCalculated.totalAssets)}</span>
                  <span className="text-muted-foreground">=</span>
                  <span className="text-blue-600">Total Cr: {fmt(bsCalculated.totalLiabilitiesAndEquity)}</span>
                  <span className="px-2 py-0.5 bg-primary/20 text-primary border border-primary/25 rounded text-[10px] font-black uppercase">
                    Balanced
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* QUICK FINANCIAL HEALTH METRICS CARDS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
              <span className="text-[10px] tabular-nums text-muted-foreground">Net Working Capital</span>
              <div className="text-lg font-black text-foreground mt-0.5">
                {fmt(bsCalculated.currentAssets - bsCalculated.currentLiabilities)}
              </div>
              <div className="text-[11px] text-muted-foreground mt-1 tabular-nums">Current Assets - Current Liabilities</div>
            </div>

            <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
              <span className="text-[10px] tabular-nums text-muted-foreground">Current Ratio</span>
              <div className="text-lg font-black text-foreground mt-0.5">
                {bsCalculated.currentLiabilities > 0 ? (bsCalculated.currentAssets / bsCalculated.currentLiabilities).toFixed(2) : "∞"} : 1
              </div>
              <div className="text-[11px] text-muted-foreground mt-1 tabular-nums">Benchmark: {">"} 1.5 : 1 (Liquidity Health)</div>
            </div>

            <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
              <span className="text-[10px] tabular-nums text-muted-foreground">Quick Ratio (Acid Test)</span>
              <div className="text-lg font-black text-foreground mt-0.5">
                {bsCalculated.currentLiabilities > 0 ? ((bsCalculated.currentAssets - bsCalculated.stockValuation) / bsCalculated.currentLiabilities).toFixed(2) : "∞"} : 1
              </div>
              <div className="text-[11px] text-muted-foreground mt-1 tabular-nums">(Current Assets - Inventory) / Liabilities</div>
            </div>

            <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
              <span className="text-[10px] tabular-nums text-muted-foreground">Inventory Assets Weight</span>
              <div className="text-lg font-black text-primary mt-0.5">
                {bsCalculated.totalAssets > 0 ? ((bsCalculated.stockValuation / bsCalculated.totalAssets) * 100).toFixed(1) + "%" : "0.0%"}
              </div>
              <div className="text-[11px] text-muted-foreground mt-1 tabular-nums">{fmt(bsCalculated.stockValuation)} / {fmt(bsCalculated.totalAssets)}</div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 3: TRIAL BALANCE */}
      {activeReportTab === ("tb" as any) && (
        <div className="space-y-6 animate-in fade-in duration-200">
          <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden space-y-3">
            <div className="px-5 py-4 border-b border-border bg-secondary/20 flex justify-between items-center">
              <div>
                <h3 className="font-serif font-bold text-base text-foreground">Trial Balance Statement</h3>
                <p className="text-xs text-muted-foreground tabular-nums">Complete ledger account balances verifying double-entry bookkeeping</p>
              </div>
              <span className="text-xs tabular-nums font-bold px-3 py-1 bg-primary/10 text-primary border border-primary/25 rounded-lg">
                Total Dr: {fmt(trialBalanceRows.totalDr)} | Total Cr: {fmt(trialBalanceRows.totalCr)}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-secondary/10 border-b border-border text-[10px] tabular-nums text-muted-foreground">
                    <th className="px-4 py-2.5">Account Head Description</th>
                    <th className="px-4 py-2.5 text-right">Debit Balance (Dr)</th>
                    <th className="px-4 py-2.5 text-right">Credit Balance (Cr)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 font-mono">
                  {trialBalanceRows.rows.map((r, i) => (
                    <tr key={i} className="hover:bg-secondary/10">
                      <td className="px-4 py-2.5 font-bold text-foreground">{r.account}</td>
                      <td className="px-4 py-2.5 text-right font-bold text-foreground">{r.dr > 0 ? fmt(r.dr) : "-"}</td>
                      <td className="px-4 py-2.5 text-right font-bold text-foreground">{r.cr > 0 ? fmt(r.cr) : "-"}</td>
                    </tr>
                  ))}
                  <tr className="bg-primary/10 font-bold border-primary text-sm">
                    <td className="px-4 py-3 uppercase text-foreground">GRAND TOTAL BALANCE</td>
                    <td className="px-4 py-3 text-right text-primary">{fmt(trialBalanceRows.totalDr)}</td>
                    <td className="px-4 py-3 text-right text-blue-600">{fmt(trialBalanceRows.totalCr)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VIEW: OUTSTANDING (RECEIVABLE & PAYABLE COMBINED) */}
      {activeReportTab === ("outstanding" as any) && (() => {
        const payablesList = (suppliers || []).map(s => {
          const key = (s.name || "").trim();
          const balance = (doubleEntryBalances?.supplierBalances || {})[key] || { purchases: 0, payments: 0 };
          const purchasesVal = balance.purchases;
          const paymentsVal = balance.payments;
          const outstanding = purchasesVal - paymentsVal;
          return { name: s.name, phone: s.phone, gstNo: s.gstNo, outstanding };
        }).filter(s => s.outstanding > 0);

        const receivablesList = (customers || []).map(c => {
          const key = (c.name || "").trim();
          const balance = (doubleEntryBalances?.customerBalances || {})[key] || { sales: 0, receipts: 0 };
          const salesVal = balance.sales;
          const receiptsVal = balance.receipts;
          const outstanding = salesVal - receiptsVal;
          return { name: c.name, phone: c.phone, gstNo: c.gstNo, outstanding };
        }).filter(c => c.outstanding > 0);

        const totRec = receivablesList.reduce((sum, c) => sum + c.outstanding, 0);
        const totPay = payablesList.reduce((sum, s) => sum + s.outstanding, 0);

        return (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="bg-card border border-border p-5 rounded-lg shadow-sm space-y-4">
              <h3 className="font-serif font-bold text-lg text-foreground">Outstanding Summary Dashboard</h3>
              <p className="text-xs text-muted-foreground tabular-nums">Consolidated statement of active accounts receivable (customers) and accounts payable (suppliers)</p>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-primary/10 border border-primary/25 p-4 rounded-lg flex justify-between items-center">
                  <div>
                    <span className="text-xs font-medium text-primary">Total Outstanding Receivables</span>
                    <h4 className="text-xl font-semibold font-mono tabular-nums text-primary mt-1">{fmt(totRec)}</h4>
                  </div>
                </div>
                <div className="bg-red-500/10 border border-red-500/20 p-4 rounded-lg flex justify-between items-center">
                  <div>
                    <span className="text-xs font-medium text-red-700 dark:text-red-400">Total Outstanding Payables</span>
                    <h4 className="text-xl font-semibold font-mono tabular-nums text-red-700 dark:text-red-400 mt-1">{fmt(totPay)}</h4>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Customer Receivables */}
              <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-border bg-primary/5">
                  <h4 className="text-xs tabular-nums font-bold text-primary flex items-center justify-between">
                    <span>Outstanding Receivables (Customers)</span>
                    <span className="bg-primary/20 px-2 py-0.5 rounded text-[10px]">{receivablesList.length} Active</span>
                  </h4>
                </div>
                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-secondary/15 border-b border-border text-[9px] tabular-nums text-muted-foreground sticky top-0">
                        <th className="px-4 py-2">Customer Account</th>
                        <th className="px-4 py-2 text-right">Debit Outstanding</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60 font-mono">
                      {receivablesList.length === 0 ? (
                        <tr>
                          <td className="px-4 py-6 text-center text-muted-foreground" colSpan={2}>No pending customer receivables.</td>
                        </tr>
                      ) : (
                        receivablesList.map((r, i) => (
                          <tr key={i} className="hover:bg-secondary/10">
                            <td className="px-4 py-2 font-bold text-foreground">{r.name}</td>
                            <td className="px-4 py-2 text-right text-primary font-bold">{fmt(r.outstanding)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Supplier Payables */}
              <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-border bg-red-500/5">
                  <h4 className="text-xs tabular-nums font-bold text-red-600 flex items-center justify-between">
                    <span>Outstanding Payables (Suppliers)</span>
                    <span className="bg-red-500/20 px-2 py-0.5 rounded text-[10px]">{payablesList.length} Active</span>
                  </h4>
                </div>
                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-secondary/15 border-b border-border text-[9px] tabular-nums text-muted-foreground sticky top-0">
                        <th className="px-4 py-2">Supplier Account</th>
                        <th className="px-4 py-2 text-right">Credit Outstanding</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60 font-mono">
                      {payablesList.length === 0 ? (
                        <tr>
                          <td className="px-4 py-6 text-center text-muted-foreground" colSpan={2}>No pending supplier payables.</td>
                        </tr>
                      ) : (
                        payablesList.map((p, i) => (
                          <tr key={i} className="hover:bg-secondary/10">
                            <td className="px-4 py-2 font-bold text-foreground">{p.name}</td>
                            <td className="px-4 py-2 text-right text-red-500 font-bold">{fmt(p.outstanding)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW: CLOSING STOCK REPORT */}
      {activeReportTab === ("closing-stock" as any) && (() => {
        let localClosingFallback: ClosingStockRecordLike[] = [];
        if (reportClosingRecords.length === 0) {
          try {
            const rawDaily =
              (activeCompanyId && activeCompanyId !== "all"
                ? localStorage.getItem(`company_${activeCompanyId}_daily_closing_stocks`)
                : null) || localStorage.getItem("daily_closing_stocks");
            if (rawDaily) {
              const parsed = JSON.parse(rawDaily);
              if (Array.isArray(parsed)) localClosingFallback = parsed;
            }
          } catch {}
        }
        const effectiveClosingRecords =
          reportClosingRecords.length > 0 ? reportClosingRecords : localClosingFallback;

        const reportGodowns = collectAllPhysicalStockGodowns({
          serverGodowns: reportServerGodowns,
          companyGodownCodes: getCompanyGodowns(activeCompanyId),
          defaultGodownCodes: getPreconfiguredCompanyGodowns(activeCompanyId),
          products,
          entries,
          closingRecords: effectiveClosingRecords,
          resolveDisplayName: (code) =>
            getGodownDisplayName(activeCompanyId === "all" ? undefined : activeCompanyId, code),
        });

        const stockRows = (products || []).map(p => {
          const qty = Number(p?.stock || 0);
          const cost = Number(p?.buyPrice || 0);
          const value = qty * cost;
          const godownsBreakdown = getProductGodownBreakdown(p, reportGodowns);
          const savedExp = resolveClosingSavedExpiries({
            closingRecords: effectiveClosingRecords,
            productId: p.id,
            selectedDate: todayStr,
            selectedGodown: "all",
            activeCompanyId,
          });
          const expInfo = resolveProductExpiryInfo({
            productId: p.id,
            selectedGodown: "all",
            entries,
            savedExpiryDate: savedExp.savedExpiryDate,
            prevSavedExpiryDate: savedExp.prevSavedExpiryDate,
            extraBatchExpiries: savedExp.savedCrossGodownExpiries,
          });
          const expStatus = getExpiryBadgeStatus(expInfo.expiryDate);
          return { ...p, qty, cost, value, godownsBreakdown, expiryDate: expInfo.expiryDate, expStatus };
        });

        const grandValuation = stockRows.reduce((sum, r) => sum + r.value, 0);
        const grandQty = stockRows.reduce((sum, r) => sum + r.qty, 0);

        return (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="bg-card border border-border p-5 rounded-lg shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="font-serif font-bold text-lg text-foreground">Closing Stock Inventory Valuation</h3>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Consolidated statement of on-hand stock valuation across all {reportGodowns.length} godowns with expiry tracking
                </p>
              </div>
              <div className="bg-primary/10 border border-primary/20 px-4 py-2.5 rounded-lg flex flex-col items-end">
                <span className="text-[10px] tabular-nums font-bold text-primary">Total Inventory Value</span>
                <span className="text-lg font-mono font-black text-foreground">{fmt(grandValuation)}</span>
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-border bg-secondary/20 flex flex-wrap justify-between items-center gap-2">
                <span className="text-xs tabular-nums font-bold text-muted-foreground">
                  Product Stock Sheet ({reportGodowns.length} Godowns)
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">Total Quantity: <strong className="text-foreground">{grandQty} units</strong></span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/10 border-b border-border text-[10px] tabular-nums text-muted-foreground">
                      <th className="px-4 py-2.5">Product SKU/ID</th>
                      <th className="px-4 py-2.5">Product Description</th>
                      <th className="px-4 py-2.5">Category</th>
                      <th className="px-4 py-2.5">All Godowns</th>
                      <th className="px-4 py-2.5">Expiry Date</th>
                      <th className="px-4 py-2.5 text-right">Available Stock</th>
                      <th className="px-4 py-2.5 text-right">Unit Buy Cost</th>
                      <th className="px-4 py-2.5 text-right">Total Valuation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 font-mono">
                    {stockRows.length === 0 ? (
                      <tr>
                        <td className="px-4 py-8 text-center text-muted-foreground" colSpan={8}>No products registered in the inventory.</td>
                      </tr>
                    ) : (
                      stockRows.map((r, i) => (
                        <tr key={i} className="hover:bg-secondary/10">
                          <td className="px-4 py-2.5 font-bold text-muted-foreground">{r.id}</td>
                          <td className="px-4 py-2.5 font-bold text-foreground">{r.name}</td>
                          <td className="px-4 py-2.5 text-muted-foreground">{r.category || "General"}</td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {r.godownsBreakdown.map((g) => (
                                <span
                                  key={g.code}
                                  className={`px-1.5 py-0.5 rounded text-[10px] border ${
                                    g.qty > 0
                                      ? "bg-primary/10 text-foreground border-primary/25 font-bold"
                                      : "bg-secondary/40 text-muted-foreground border-border/60"
                                  }`}
                                >
                                  {g.code}: {g.qty}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-2.5">
                            {r.expiryDate ? (
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[10px] border font-semibold ${
                                  r.expStatus.status === "expired"
                                    ? "bg-destructive/15 text-destructive border-destructive/30"
                                    : r.expStatus.status === "soon"
                                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30"
                                    : "bg-primary/10 text-primary border-primary/25"
                                }`}
                              >
                                {formatISOToDDMMYYYY(r.expiryDate)}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-foreground">{r.qty}</td>
                          <td className="px-4 py-2.5 text-right text-muted-foreground">{fmt(r.cost)}</td>
                          <td className="px-4 py-2.5 text-right text-primary font-bold">{fmt(r.value)}</td>
                        </tr>
                      ))
                    )}
                    <tr className="bg-secondary/20 font-bold border-border text-sm">
                      <td className="px-4 py-3 uppercase text-foreground" colSpan={5}>Grand Total Valuation</td>
                      <td className="px-4 py-3 text-right text-foreground">{grandQty}</td>
                      <td className="px-4 py-3 text-right">-</td>
                      <td className="px-4 py-3 text-right text-primary font-black">{fmt(grandValuation)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW: DAY BOOK REPORT */}
      {activeReportTab === ("day-book" as any) && (() => {
        const dbTxs: { date: string; type: string; ref: string; particulars: string; dr: number; cr: number }[] = [];

        (entries || []).forEach(e => {
          if (!isFinancialEntry(e)) return;
          if (startDate && e.date < startDate) return;
          if (endDate && e.date > endDate) return;

          const amount = e.grandTotal || 0;
          if (e.type === "out") {
            dbTxs.push({ date: e.date, type: "Sales Invoice", ref: e.invoiceNo || e.id, particulars: `Customer: ${e.partner}`, dr: 0, cr: amount });
          } else if (e.type === "in") {
            dbTxs.push({ date: e.date, type: "Purchase Invoice", ref: e.invoiceNo || e.id, particulars: `Supplier: ${e.partner}`, dr: amount, cr: 0 });
          }
        });

        (vouchers || []).forEach(v => {
          if (startDate && v.date < startDate) return;
          if (endDate && v.date > endDate) return;

          const amount = v.amount || 0;
          const desc = `${v.debitAccount} (Dr) / ${v.creditAccount} (Cr)`;
          if (v.type === "payment") {
            dbTxs.push({ date: v.date, type: "Payment Voucher", ref: v.voucherNo || v.id, particulars: desc, dr: amount, cr: 0 });
          } else if (v.type === "receipt") {
            dbTxs.push({ date: v.date, type: "Receipt Voucher", ref: v.voucherNo || v.id, particulars: desc, dr: 0, cr: amount });
          } else if (v.type === "contra") {
            dbTxs.push({ date: v.date, type: "Contra Voucher", ref: v.voucherNo || v.id, particulars: desc, dr: amount, cr: amount });
          } else if (v.type === "usd_contra") {
            const usdTag = v.usdAmount ? ` [$${Number(v.usdAmount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD @ ${v.exchangeRate || 15.42}]` : "";
            dbTxs.push({ date: v.date, type: "USD Contra Voucher", ref: v.voucherNo || v.id, particulars: `${desc}${usdTag}`, dr: amount, cr: amount });
          } else if (v.type === "journal") {
            dbTxs.push({ date: v.date, type: "Journal Voucher", ref: v.voucherNo || v.id, particulars: desc, dr: amount, cr: amount });
          }
        });

        dbTxs.sort((a, b) => a.date.localeCompare(b.date));

        const totalDr = dbTxs.reduce((sum, t) => sum + t.dr, 0);
        const totalCr = dbTxs.reduce((sum, t) => sum + t.cr, 0);

        return (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="bg-card border border-border p-5 rounded-lg shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="font-serif font-bold text-lg text-foreground">Day Book Ledger</h3>
                <p className="text-xs text-muted-foreground tabular-nums">Daily chronological log of all accounts transactions and system vouchers</p>
              </div>
              <div className="flex gap-4">
                <div className="bg-primary/10 border border-primary/25 px-3 py-1.5 rounded-lg text-right">
                  <span className="block text-[9px] tabular-nums font-bold text-primary uppercase">Total Debit Entries</span>
                  <span className="text-sm font-mono font-bold text-primary">{fmt(totalDr)}</span>
                </div>
                <div className="bg-blue-500/10 border border-blue-500/20 px-3 py-1.5 rounded-lg text-right">
                  <span className="block text-[9px] tabular-nums font-bold text-blue-600 uppercase">Total Credit Entries</span>
                  <span className="text-sm font-mono font-bold text-blue-600">{fmt(totalCr)}</span>
                </div>
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-border bg-secondary/20 flex justify-between items-center">
                <span className="text-xs tabular-nums font-bold text-muted-foreground">
                  Chronological Daily Ledger Entries
                </span>
                <span className="text-xs tabular-nums font-bold px-2 py-0.5 bg-primary/10 text-primary rounded-lg border border-primary/20">
                  {dbTxs.length} Transactions
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/10 border-b border-border text-[10px] tabular-nums text-muted-foreground">
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Voucher Type</th>
                      <th className="px-4 py-2.5">Voucher / Invoice Ref</th>
                      <th className="px-4 py-2.5">Particulars / Mapped Accounts</th>
                      <th className="px-4 py-2.5 text-right">Debit (Dr)</th>
                      <th className="px-4 py-2.5 text-right">Credit (Cr)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 font-mono">
                    {dbTxs.length === 0 ? (
                      <tr>
                        <td className="px-4 py-8 text-center text-muted-foreground" colSpan={6}>
                          No transactions recorded for the selected period.
                        </td>
                      </tr>
                    ) : (
                      dbTxs.map((t, idx) => (
                        <tr
                          key={idx}
                          onClick={() => onEditEntryFromHistory && onEditEntryFromHistory(t.ref)}
                          className="hover:bg-blue-500/10 dark:hover:bg-blue-950/30 transition-colors cursor-pointer group"
                          title="Click to re-open transaction in Editable Procedure Form"
                        >
                          <td className="px-4 py-2.5 text-muted-foreground group-hover:text-foreground">{formatDDMMYYYY(t.date)}</td>
                          <td className="px-4 py-2.5 font-bold text-foreground group-hover:text-blue-600">{t.type}</td>
                          <td className="px-4 py-2.5 font-bold">
                            <span className="text-blue-600 dark:text-blue-400 group-hover:underline flex items-center gap-1">
                              {t.ref}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground group-hover:text-foreground">{t.particulars}</td>
                          <td className="px-4 py-2.5 text-right text-primary font-semibold">{t.dr > 0 ? fmt(t.dr) : "-"}</td>
                          <td className="px-4 py-2.5 text-right text-blue-600 font-semibold">{t.cr > 0 ? fmt(t.cr) : "-"}</td>
                        </tr>
                      ))
                    )}
                    <tr className="bg-secondary/20 font-bold border-border text-[13px]">
                      <td className="px-4 py-3 uppercase text-foreground" colSpan={4}>GRAND TOTAL BALANCE</td>
                      <td className="px-4 py-3 text-right text-primary">{fmt(totalDr)}</td>
                      <td className="px-4 py-3 text-right text-blue-600">{fmt(totalCr)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW: LEDGER REPORTS */}
      {activeReportTab === ("ledger" as any) && (
        <div className="space-y-6 animate-in fade-in duration-200">
          <div className="bg-card border border-border p-5 rounded-lg shadow-sm space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="font-serif font-bold text-lg text-foreground">General Transaction Ledger Card</h3>
                <p className="text-xs text-muted-foreground tabular-nums">Select any account head to audit chronological debit/credit running entries</p>
              </div>
              <div className="w-full md:w-80">
                <label className="block text-[10px] tabular-nums text-muted-foreground mb-1">Select Account Ledger</label>
                <SearchableSelect
                  value={selectedLedger}
                  onChange={setSelectedLedger}
                  options={ledgerDetails.options}
                  placeholder="Type or pick an account ledger…"
                  ariaLabel="Select Account Ledger"
                  allowCustom
                />
              </div>
            </div>
          </div>

          {!selectedLedger.trim() ? (
            <div className="bg-card border border-dashed border-border rounded-lg px-5 py-10 text-center">
              <p className="text-sm font-semibold text-foreground">No ledger selected</p>
              <p className="text-xs text-muted-foreground mt-1">Type or pick an account ledger above to see its running statement.</p>
            </div>
          ) : (
            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-border bg-secondary/20 flex justify-between items-center flex-wrap gap-2">
                <span className="text-xs tabular-nums font-bold text-muted-foreground">
                  Running Account Statement: {selectedLedger}
                </span>
                <span className="text-xs tabular-nums font-bold px-3 py-1 bg-primary/10 text-primary border border-primary/20 rounded-lg">
                  Opening Balance: {fmt(ledgerDetails.initialBalance)} ({ledgerDetails.balanceType})
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/10 border-b border-border text-[10px] tabular-nums text-muted-foreground">
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Particulars / Description</th>
                      <th className="px-4 py-2.5">Voucher / Invoice No</th>
                      <th className="px-4 py-2.5 text-right">Debit (Dr)</th>
                      <th className="px-4 py-2.5 text-right">Credit (Cr)</th>
                      <th className="px-4 py-2.5 text-right">Running Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 font-mono">
                    <tr className="bg-secondary/5 font-semibold text-muted-foreground">
                      <td className="px-4 py-2.5" colSpan={3}>Opening Balance Carried Forward</td>
                      <td className="px-4 py-2.5 text-right">-</td>
                      <td className="px-4 py-2.5 text-right">-</td>
                      <td className="px-4 py-2.5 text-right text-foreground">{fmt(ledgerDetails.initialBalance)} ({ledgerDetails.balanceType})</td>
                    </tr>
                    {ledgerDetails.finalTxs.length === 0 ? (
                      <tr>
                        <td className="px-4 py-8 text-center text-muted-foreground font-sans text-xs" colSpan={6}>
                          No transactions recorded for this ledger in the selected period.
                        </td>
                      </tr>
                    ) : (
                      ledgerDetails.finalTxs.map((t, idx) => (
                        <tr
                          key={idx}
                          onClick={() => onEditEntryFromHistory && onEditEntryFromHistory(t.ref)}
                          className="hover:bg-blue-500/10 dark:hover:bg-blue-950/30 transition-colors cursor-pointer group"
                          title="Click to re-open transaction in Editable Procedure Form"
                        >
                          <td className="px-4 py-2.5 text-muted-foreground group-hover:text-foreground">{formatDDMMYYYY(t.date)}</td>
                          <td className="px-4 py-2.5 font-bold text-foreground group-hover:text-blue-600">{t.type}</td>
                          <td className="px-4 py-2.5 font-bold">
                            <span className="text-blue-600 dark:text-blue-400 group-hover:underline flex items-center gap-1">
                              {t.ref}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right text-primary font-semibold">{t.dr > 0 ? fmt(t.dr) : "-"}</td>
                          <td className="px-4 py-2.5 text-right text-blue-600 font-semibold">{t.cr > 0 ? fmt(t.cr) : "-"}</td>
                          <td className="px-4 py-2.5 text-right font-bold text-foreground">
                            {fmt(t.balance)} ({ledgerDetails.balanceType})
                          </td>
                        </tr>
                      ))
                    )}
                    <tr className="bg-primary/5 font-bold border-primary/20 text-[13px]">
                      <td className="px-4 py-3" colSpan={3}>CLOSING BALANCE AS OF PERIOD END</td>
                      <td className="px-4 py-3 text-right text-primary font-bold">
                        {fmt(ledgerDetails.finalTxs.reduce((sum, t) => sum + t.dr, 0))} (Dr)
                      </td>
                      <td className="px-4 py-3 text-right text-blue-600 font-bold">
                        {fmt(ledgerDetails.finalTxs.reduce((sum, t) => sum + t.cr, 0))} (Cr)
                      </td>
                      <td className="px-4 py-3 text-right text-foreground font-black">
                        {ledgerDetails.finalTxs.length > 0
                          ? `${fmt(ledgerDetails.finalTxs[ledgerDetails.finalTxs.length - 1].balance)} (${ledgerDetails.balanceType})`
                          : `${fmt(ledgerDetails.initialBalance)} (${ledgerDetails.balanceType})`
                        }
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW: GROUP REPORTS */}
      {activeReportTab === ("group" as any) && (
        <div className="space-y-6 animate-in fade-in duration-200">
          <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
            <h3 className="font-serif font-bold text-lg text-foreground">Summarized Group Balances</h3>
            <p className="text-xs text-muted-foreground tabular-nums">Aggregated list of accounting ledger balances organized by primary balance sheet groups</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Group 1: Current Assets */}
            <div className="bg-card border border-border rounded-lg shadow-sm p-5 space-y-4">
              <div 
                onClick={() => toggleGroupSection("assets")}
                className="tabular-nums font-bold text-xs text-primary border-b border-border pb-2 flex justify-between items-center cursor-pointer hover:text-primary transition-colors select-none"
              >
                <span className="flex items-center gap-2">
                  {expandedGroupSections.assets ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span>1. Current Assets Group</span>
                </span>
                <span className="text-sm font-extrabold">{fmt(bsCalculated.currentAssets)} (Dr)</span>
              </div>

              {expandedGroupSections.assets && (
                <div className="space-y-3 tabular-nums text-xs animate-in fade-in slide-in-from-top-1 duration-200">
                  <div className="space-y-2 text-muted-foreground">
                    <div className="flex justify-between hover:bg-secondary/20 p-1.5 rounded border-b border-border/40">
                      <span>Closing Inventory Valuation (Stock)</span>
                      <span className="text-foreground font-bold">{fmt(bsCalculated.stockValuation)}</span>
                    </div>
                    <div className="flex justify-between hover:bg-secondary/20 p-1.5 rounded border-b border-border/40">
                      <span>Petty Cash Account</span>
                      <span className="text-foreground font-bold">{fmt(bsCalculated.cashBalance)}</span>
                    </div>
                    <div className="flex justify-between hover:bg-secondary/20 p-1.5 rounded border-b border-border/40">
                      <span>SBI & HDFC Bank Accounts</span>
                      <span className="text-foreground font-bold">{fmt(bsCalculated.bankBalance)}</span>
                    </div>
                    <div className="flex justify-between hover:bg-secondary/20 p-1.5 rounded border-b border-border/40">
                      <span>Sundry Debtors Account (Receivables)</span>
                      <span className="text-foreground font-bold">{fmt(bsCalculated.debtors)}</span>
                    </div>
                  </div>

                  {/* Customer Debtors Dropdown Detail */}
                  <div className="bg-secondary/20 p-3 rounded-lg border border-border/50 max-h-48 overflow-y-auto">
                    <div className="text-[10px] font-bold text-primary mb-1.5 flex items-center justify-between">
                      <span>Debtor Customer Balances:</span>
                      <span>Total: {fmt(bsCalculated.debtors)}</span>
                    </div>
                    {(() => {
                      const debtorList = (customers || []).map(c => {
                        const key = (c.name || "").trim();
                        const balance = (doubleEntryBalances?.customerBalances || {})[key] || { sales: 0, receipts: 0 };
                        const outstanding = balance.sales - balance.receipts;
                        return { name: c.name, outstanding };
                      }).filter(c => c.outstanding > 0);

                      if (debtorList.length === 0) {
                        return <div className="text-[11px] text-muted-foreground italic">No active customer receivables.</div>;
                      }

                      return debtorList.map((d, i) => (
                        <div key={i} className="flex justify-between text-[11px] py-1 border-b border-border/30 last:border-0">
                          <span className="font-bold text-foreground">{d.name}</span>
                          <span className="font-bold text-primary">{fmt(d.outstanding)}</span>
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              )}
            </div>

            {/* Group 2: Equity & Capital */}
            <div className="bg-card border border-border rounded-lg shadow-sm p-5 space-y-4">
              <div 
                onClick={() => toggleGroupSection("equity")}
                className="tabular-nums font-bold text-xs text-blue-600 border-b border-border pb-2 flex justify-between items-center cursor-pointer hover:text-blue-500 transition-colors select-none"
              >
                <span className="flex items-center gap-2">
                  {expandedGroupSections.equity ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span>2. Capital & Equity Group</span>
                </span>
                <span className="text-sm font-extrabold">{fmt(bsCalculated.totalEquity)} (Cr)</span>
              </div>

              {expandedGroupSections.equity && (
                <div className="space-y-3 tabular-nums text-xs animate-in fade-in slide-in-from-top-1 duration-200">
                  <div className="space-y-2 text-muted-foreground">
                    <div className="flex justify-between hover:bg-secondary/20 p-1.5 rounded border-b border-border/40">
                      <span>Owner's Opening Capital Account</span>
                      <span className="text-foreground font-bold">{fmt(bsCalculated.capitalAccount)}</span>
                    </div>
                    <div className="flex justify-between hover:bg-secondary/20 p-1.5 rounded border-b border-border/40">
                      <span>Retained Earnings / Trading Surplus</span>
                      <span className="text-foreground font-bold">{fmt(bsCalculated.retainedEarnings)}</span>
                    </div>
                  </div>

                  <div className="bg-secondary/20 p-3 rounded-lg border border-border/50 text-[11px] space-y-1">
                    <div className="text-[10px] font-bold text-blue-600 mb-1">Capital Ledger Audit:</div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Initial Capital Contribution:</span>
                      <span className="font-bold text-foreground">{fmt(bsCalculated.capitalAccount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Cumulative Operating Surplus:</span>
                      <span className="font-bold text-primary">{fmt(bsCalculated.retainedEarnings)}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Group 3: Current Liabilities */}
            <div className="bg-card border border-border rounded-lg shadow-sm p-5 space-y-4">
              <div 
                onClick={() => toggleGroupSection("liabilities")}
                className="tabular-nums font-bold text-xs text-orange-600 border-b border-border pb-2 flex justify-between items-center cursor-pointer hover:text-orange-500 transition-colors select-none"
              >
                <span className="flex items-center gap-2">
                  {expandedGroupSections.liabilities ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span>3. Current Liabilities Group</span>
                </span>
                <span className="text-sm font-extrabold">{fmt(bsCalculated.creditors)} (Cr)</span>
              </div>

              {expandedGroupSections.liabilities && (
                <div className="space-y-3 tabular-nums text-xs animate-in fade-in slide-in-from-top-1 duration-200">
                  <div className="space-y-2 text-muted-foreground">
                    <div className="flex justify-between hover:bg-secondary/20 p-1.5 rounded border-b border-border/40">
                      <span>Sundry Creditors Account (Supplier Payables)</span>
                      <span className="text-foreground font-bold">{fmt(bsCalculated.creditors)}</span>
                    </div>
                  </div>

                  {/* Supplier Creditors Dropdown Detail */}
                  <div className="bg-secondary/20 p-3 rounded-lg border border-border/50 max-h-48 overflow-y-auto">
                    <div className="text-[10px] font-bold text-red-500 mb-1.5 flex items-center justify-between">
                      <span>Creditor Supplier Balances:</span>
                      <span>Total: {fmt(bsCalculated.creditors)}</span>
                    </div>
                    {(() => {
                      const creditorList = (suppliers || []).map(s => {
                        const key = (s.name || "").trim();
                        const balance = (doubleEntryBalances?.supplierBalances || {})[key] || { purchases: 0, payments: 0 };
                        const outstanding = balance.purchases - balance.payments;
                        return { name: s.name, outstanding };
                      }).filter(s => s.outstanding > 0);

                      if (creditorList.length === 0) {
                        return <div className="text-[11px] text-muted-foreground italic">No active supplier payables.</div>;
                      }

                      return creditorList.map((c, i) => (
                        <div key={i} className="flex justify-between text-[11px] py-1 border-b border-border/30 last:border-0">
                          <span className="font-bold text-foreground">{c.name}</span>
                          <span className="font-bold text-red-500">{fmt(c.outstanding)}</span>
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              )}
            </div>

            {/* Group 4: Direct Income */}
            <div className="bg-card border border-border rounded-lg shadow-sm p-5 space-y-4">
              <div 
                onClick={() => toggleGroupSection("income")}
                className="tabular-nums font-bold text-xs text-primary border-b border-border pb-2 flex justify-between items-center cursor-pointer hover:text-primary transition-colors select-none"
              >
                <span className="flex items-center gap-2">
                  {expandedGroupSections.income ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span>4. Direct Income Group</span>
                </span>
                <span className="text-sm font-extrabold">{fmt(doubleEntryBalances.salesAccount + doubleEntryBalances.otherIncome)} (Cr)</span>
              </div>

              {expandedGroupSections.income && (
                <div className="space-y-3 tabular-nums text-xs animate-in fade-in slide-in-from-top-1 duration-200">
                  <div className="space-y-2 text-muted-foreground">
                    <div className="flex justify-between hover:bg-secondary/20 p-1.5 rounded border-b border-border/40">
                      <span>Sales Revenue Account</span>
                      <span className="text-foreground font-bold">{fmt(doubleEntryBalances.salesAccount)}</span>
                    </div>
                    <div className="flex justify-between hover:bg-secondary/20 p-1.5 rounded border-b border-border/40">
                      <span>Other Indirect Income</span>
                      <span className="text-foreground font-bold">{fmt(doubleEntryBalances.otherIncome)}</span>
                    </div>
                  </div>

                  <div className="bg-secondary/20 p-3 rounded-lg border border-border/50 text-[11px] space-y-1">
                    <div className="text-[10px] font-bold text-primary mb-1">Income Breakdown:</div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Sales Billing Revenue:</span>
                      <span className="font-bold text-primary">{fmt(doubleEntryBalances.salesAccount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Receipt Vouchers & Indirect:</span>
                      <span className="font-bold text-primary">{fmt(doubleEntryBalances.otherIncome)}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Group 5: Direct Expenses */}
            <div className="bg-card border border-border rounded-lg shadow-sm p-5 space-y-4 md:col-span-2">
              <div 
                onClick={() => toggleGroupSection("expenses")}
                className="tabular-nums font-bold text-xs text-red-600 border-b border-border pb-2 flex justify-between items-center cursor-pointer hover:text-red-500 transition-colors select-none"
              >
                <span className="flex items-center gap-2">
                  {expandedGroupSections.expenses ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span>5. Direct Expenses Group</span>
                </span>
                <span className="text-sm font-extrabold">{fmt(doubleEntryBalances.purchaseAccount + doubleEntryBalances.operatingExpenses)} (Dr)</span>
              </div>

              {expandedGroupSections.expenses && (
                <div className="space-y-3 tabular-nums text-xs animate-in fade-in slide-in-from-top-1 duration-200">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-muted-foreground">
                    <div className="flex justify-between hover:bg-secondary/20 p-2 rounded border border-border/40">
                      <span>Purchase Accounts (COGS Inward Bills)</span>
                      <span className="text-foreground font-bold">{fmt(doubleEntryBalances.purchaseAccount)}</span>
                    </div>
                    <div className="flex justify-between hover:bg-secondary/20 p-2 rounded border border-border/40">
                      <span>Operating Expenses, Salaries & Rent</span>
                      <span className="text-foreground font-bold">{fmt(doubleEntryBalances.operatingExpenses)}</span>
                    </div>
                  </div>

                  <div className="bg-secondary/20 p-3 rounded-lg border border-border/50 text-[11px] flex justify-between items-center">
                    <span className="text-muted-foreground">Total Outflow & Expenditure Disbursals:</span>
                    <span className="font-extrabold text-red-600">{fmt(doubleEntryBalances.purchaseAccount + doubleEntryBalances.operatingExpenses)}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VIEW: ACCOUNTS PAYABLE REPORT */}
      {activeReportTab === ("payable" as any) && (() => {
        const supplierList = suppliers.map(s => {
          const key = (s.name || "").trim();
          const balance = (doubleEntryBalances?.supplierBalances || {})[key] || { purchases: 0, payments: 0 };
          let purchasesVal = balance.purchases;
          let paymentsVal = balance.payments;
          if (purchasesVal === 0 && paymentsVal === 0) {
            purchasesVal = entries.filter(e => e.type === "in" && e.partner === s.name && e.paymentType === "credit").reduce((tot, e) => tot + (e.grandTotal || 0), 0);
            paymentsVal = vouchers.filter(v => v.type === "payment" && v.debitAccount === s.name).reduce((tot, v) => tot + v.amount, 0);
          }
          const outstanding = purchasesVal - paymentsVal;
          return { ...s, purchases: purchasesVal, payments: paymentsVal, outstanding };
        }).filter(s => {
          if (!payableSearch.trim()) return true;
          const sName = (s.name || "").toLowerCase();
          const sGst = (s.gstNo || "").toLowerCase();
          const query = payableSearch.toLowerCase();
          return sName.includes(query) || sGst.includes(query);
        });

        const grandTotalPayable = supplierList.reduce((tot, s) => tot + s.outstanding, 0);

        return (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="bg-card border border-border p-5 rounded-lg shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="font-serif font-bold text-lg text-foreground">Accounts Payable Outstanding Statement</h3>
                <p className="text-xs text-muted-foreground tabular-nums">Supplier-wise credit outstanding amounts and payment progress logs</p>
              </div>
              <div className="relative w-full md:w-80">
                <input
                  value={payableSearch}
                  onChange={e => setPayableSearch(e.target.value)}
                  placeholder="Search by supplier name or GST..."
                  className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-sans"
                />
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-border bg-secondary/20 flex justify-between items-center flex-wrap gap-2">
                <span className="text-xs tabular-nums font-bold text-muted-foreground">
                  Outstandings List ({supplierList.length} Suppliers)
                </span>
                <span className="text-xs tabular-nums font-bold px-3 py-1 bg-red-500/10 text-red-600 border border-red-500/30 rounded-lg">
                  Total Payable: {fmt(grandTotalPayable)}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/10 border-b border-border text-[10px] tabular-nums text-muted-foreground">
                      <th className="px-4 py-2.5">Supplier Name</th>
                      <th className="px-4 py-2.5">GST Number</th>
                      <th className="px-4 py-2.5">Contact Phone</th>
                      <th className="px-4 py-2.5 text-right">Total Purchases</th>
                      <th className="px-4 py-2.5 text-right">Total Payments</th>
                      <th className="px-4 py-2.5 text-right">Net Outstanding</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 font-mono">
                    {supplierList.length === 0 ? (
                      <tr>
                        <td className="px-4 py-8 text-center text-muted-foreground font-sans text-xs" colSpan={6}>
                          No suppliers matched the search filters.
                        </td>
                      </tr>
                    ) : (
                      supplierList.map((s, idx) => (
                        <tr key={idx} className="hover:bg-secondary/10">
                          <td className="px-4 py-2.5 font-bold text-foreground">{s.name}</td>
                          <td className="px-4 py-2.5 text-muted-foreground">{s.gstNo}</td>
                          <td className="px-4 py-2.5 text-muted-foreground">{s.phone}</td>
                          <td className="px-4 py-2.5 text-right font-bold text-foreground">{fmt(s.purchases)}</td>
                          <td className="px-4 py-2.5 text-right text-primary font-bold">{fmt(s.payments)}</td>
                          <td className="px-4 py-2.5 text-right text-red-500 font-extrabold">{fmt(s.outstanding)}</td>
                        </tr>
                      ))
                    )}
                    <tr className="bg-secondary/20 font-bold border-border text-sm">
                      <td className="px-4 py-3 uppercase text-foreground" colSpan={3}>GRAND TOTAL OUTSTANDING PAYABLE</td>
                      <td className="px-4 py-3 text-right text-foreground">{fmt(supplierList.reduce((sum, s) => sum + s.purchases, 0))}</td>
                      <td className="px-4 py-3 text-right text-primary">{fmt(supplierList.reduce((sum, s) => sum + s.payments, 0))}</td>
                      <td className="px-4 py-3 text-right text-red-600">{fmt(grandTotalPayable)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW: ACCOUNTS RECEIVABLE REPORT */}
      {activeReportTab === ("receivable" as any) && (() => {
        const customerList = customers.map(c => {
          const key = (c.name || "").trim();
          const balance = (doubleEntryBalances?.customerBalances || {})[key] || { sales: 0, receipts: 0 };
          let salesVal = balance.sales;
          let receiptsVal = balance.receipts;
          if (salesVal === 0 && receiptsVal === 0) {
            salesVal = entries.filter(e => e.type === "out" && e.partner === c.name && e.paymentType === "credit").reduce((tot, e) => tot + (e.grandTotal || 0), 0);
            receiptsVal = vouchers.filter(v => v.type === "receipt" && v.creditAccount === c.name).reduce((tot, v) => tot + v.amount, 0);
          }
          const outstanding = salesVal - receiptsVal;
          return { ...c, sales: salesVal, receipts: receiptsVal, outstanding };
        }).filter(c => {
          if (!receivableSearch.trim()) return true;
          const cName = (c.name || "").toLowerCase();
          const cGst = (c.gstNo || "").toLowerCase();
          const query = receivableSearch.toLowerCase();
          return cName.includes(query) || cGst.includes(query);
        });

        const grandTotalReceivable = customerList.reduce((tot, c) => tot + c.outstanding, 0);

        return (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="bg-card border border-border p-5 rounded-lg shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="font-serif font-bold text-lg text-foreground">Accounts Receivable Outstanding Statement</h3>
                <p className="text-xs text-muted-foreground tabular-nums">Customer-wise credit outstanding receivables and settlement progress</p>
              </div>
              <div className="relative w-full md:w-80">
                <input
                  value={receivableSearch}
                  onChange={e => setReceivableSearch(e.target.value)}
                  placeholder="Search by customer name or GST..."
                  className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring font-sans"
                />
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-border bg-secondary/20 flex justify-between items-center flex-wrap gap-2">
                <span className="text-xs tabular-nums font-bold text-muted-foreground">
                  Receivables List ({customerList.length} Customers)
                </span>
                <span className="text-xs tabular-nums font-bold px-3 py-1 bg-primary/10 text-primary border border-primary/25 rounded-lg">
                  Total Receivable: {fmt(grandTotalReceivable)}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/10 border-b border-border text-[10px] tabular-nums text-muted-foreground">
                      <th className="px-4 py-2.5">Customer Name</th>
                      <th className="px-4 py-2.5">GST Number</th>
                      <th className="px-4 py-2.5">Contact Phone</th>
                      <th className="px-4 py-2.5 text-right">Total Credit Sales</th>
                      <th className="px-4 py-2.5 text-right">Total Payments</th>
                      <th className="px-4 py-2.5 text-right">Net Outstanding</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 font-mono">
                    {customerList.length === 0 ? (
                      <tr>
                        <td className="px-4 py-8 text-center text-muted-foreground font-sans text-xs" colSpan={6}>
                          No customers matched the search filters.
                        </td>
                      </tr>
                    ) : (
                      customerList.map((c, idx) => (
                        <tr key={idx} className="hover:bg-secondary/10">
                          <td className="px-4 py-2.5 font-bold text-foreground">{c.name}</td>
                          <td className="px-4 py-2.5 text-muted-foreground">{c.gstNo}</td>
                          <td className="px-4 py-2.5 text-muted-foreground">{c.phone}</td>
                          <td className="px-4 py-2.5 text-right font-bold text-foreground">{fmt(c.sales)}</td>
                          <td className="px-4 py-2.5 text-right text-primary font-bold">{fmt(c.receipts)}</td>
                          <td className="px-4 py-2.5 text-right text-primary font-extrabold">{fmt(c.outstanding)}</td>
                        </tr>
                      ))
                    )}
                    <tr className="bg-secondary/20 font-bold border-border text-sm">
                      <td className="px-4 py-3 uppercase text-foreground" colSpan={3}>GRAND TOTAL OUTSTANDING RECEIVABLE</td>
                      <td className="px-4 py-3 text-right text-foreground">{fmt(customerList.reduce((sum, c) => sum + c.sales, 0))}</td>
                      <td className="px-4 py-3 text-right text-primary">{fmt(customerList.reduce((sum, c) => sum + c.receipts, 0))}</td>
                      <td className="px-4 py-3 text-right text-primary font-black">{fmt(grandTotalReceivable)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW 4: SALES & PURCHASE LEDGER */}
      {activeReportTab === "sales-purchase" && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* Detailed Transaction Report Table */}
          <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
            <div className="px-4 py-3 bg-secondary/20 border-b border-border flex justify-between items-center">
              <span className="text-xs tabular-nums font-bold text-muted-foreground flex items-center gap-2">
                <FileText size={14} className="text-primary" /> Filtered Transaction Ledger ({filteredEntries.length} Records)
              </span>
              <span className="text-[10px] tabular-nums text-muted-foreground">Showing results for {periodPreset.replace("_", " ")} ({formatDDMMYYYY(startDate)} → {formatDDMMYYYY(endDate)})</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-secondary/10 border-b border-border text-[10px] tabular-nums text-muted-foreground">
                    <th className="px-4 py-3 text-center">Invoice No</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-center">Type</th>
                    <th className="px-4 py-3">Partner Account</th>
                    <th className="px-4 py-3">Line Items Summary</th>
                    <th className="px-4 py-3 text-center">Delivery Status</th>
                    <th className="px-4 py-3 text-right">Grand Total (MVR)</th>
                    <th className="px-4 py-3 text-center w-16 no-print">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredEntries.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-12 text-center text-muted-foreground bg-secondary/5">
                        Zero ledger entries match the active report period and filters.
                      </td>
                    </tr>
                  ) : (
                    filteredEntries.map((e, idx) => {
                      const subTotal = e.subTotal || (e.quantity || 0) * (e.pricePerUnit || 0);
                      const grandTotal = e.grandTotal || subTotal * 1.12;

                      const itemsSummary = e.items && e.items.length > 0 
                        ? e.items.map(i => {
                            const p = products.find(prod => prod && prod.id === i.productId);
                            return `${i.quantity}x ${p?.name || 'Item'} (Gdn ${i.godown})`;
                          }).join(", ")
                        : `${e.quantity || 0}x ${products.find(p => p && p.id === e.productId)?.name || 'Item'} (Gdn ${e.godown})`;

                      return (
                        <tr
                          key={e.id || idx}
                          onClick={() => onEditEntryFromHistory && onEditEntryFromHistory(e)}
                          className="hover:bg-blue-500/10 dark:hover:bg-blue-950/30 transition-colors cursor-pointer group"
                          title="Click to re-open transaction in Editable Procedure Form"
                        >
                          <td className="px-4 py-3 text-center font-mono font-bold">
                            <span className="text-blue-600 dark:text-blue-400 group-hover:underline flex items-center gap-1">
                              {e.invoiceNo || `INV-${e.id.slice(0, 6)}`}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-muted-foreground group-hover:text-foreground">{formatDDMMYYYY(e.date)}</td>
                          <td className="px-4 py-3 text-center">
                            <span className={`px-2 py-0.5 rounded text-[10px] tabular-nums font-bold uppercase ${
                              e.type === "out" ? "bg-primary/10 text-primary border border-primary/25" : "bg-blue-500/10 text-blue-600 border border-blue-500/30"
                            }`}>
                              {e.type === "out" ? "Sales" : "Purchase"}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-semibold text-foreground group-hover:text-blue-600 group-hover:underline">{e.partner}</td>
                          <td className="px-4 py-3 text-muted-foreground tabular-nums text-[11px] max-w-xs truncate" title={itemsSummary}>
                            {itemsSummary}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className={`px-2 py-0.5 rounded text-[10px] tabular-nums font-bold uppercase border ${
                              (e.deliveryStatus || "delivered") === "delivered"
                                ? "bg-primary/10 text-primary border-primary/25 font-black"
                                : "bg-red-500/10 text-red-600 border-red-500/30 font-black"
                            }`}>
                              {(e.deliveryStatus || "delivered") === "delivered" ? "✓ DELIVERED" : "✕ NOT DELIVERED"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-foreground">
                            {fmt(grandTotal)}
                          </td>
                          <td className="px-4 py-3 text-center no-print">
                            <button
                              type="button"
                              onClick={(ev) => { ev.stopPropagation(); onEditEntryFromHistory && onEditEntryFromHistory(e); }}
                              className="px-2.5 py-1 bg-primary text-primary-foreground hover:bg-primary/90 border border-border rounded text-[10px] tabular-nums font-bold transition-colors flex items-center justify-center gap-1 mx-auto shadow-sm"
                            >
                              Edit & Re-Save
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 5: SALES PERSON PERFORMANCE REPORT */}
      {activeReportTab === "sales-person" && (() => {
        const salesInvoices = (entries || []).filter(e => {
          if (e.type !== "out" || !isFinancialEntry(e)) return false;
          if (e.date < startDate || e.date > endDate) return false;
          if (selectedSalesPerson !== "all") {
            const sp = (e.salesPerson || "").trim().toLowerCase();
            if (sp !== selectedSalesPerson.toLowerCase()) return false;
          }
          if (salesPersonSearch.trim()) {
            const term = salesPersonSearch.toLowerCase();
            const invMatch = (e.invoiceNo || "").toLowerCase().includes(term);
            const partnerMatch = (e.partner || "").toLowerCase().includes(term);
            const spMatch = (e.salesPerson || "").toLowerCase().includes(term);
            if (!invMatch && !partnerMatch && !spMatch) return false;
          }
          return true;
        });

        const totalRevenue = salesInvoices.reduce((sum, e) => sum + (e.grandTotal || 0), 0);
        const invoiceCount = salesInvoices.length;
        const avgInvoiceVal = invoiceCount > 0 ? totalRevenue / invoiceCount : 0;

        // Grouping by Sales Person
        const personMap: Record<string, { name: string; count: number; paid: number; credit: number; total: number }> = {};
        
        allSalesPersons.forEach(name => {
          personMap[name.toLowerCase()] = { name, count: 0, paid: 0, credit: 0, total: 0 };
        });
        personMap["unassigned"] = { name: "Unassigned / Direct Counter", count: 0, paid: 0, credit: 0, total: 0 };

        salesInvoices.forEach(e => {
          const spName = (e.salesPerson || "").trim();
          const key = spName ? spName.toLowerCase() : "unassigned";
          if (!personMap[key]) {
            personMap[key] = { name: spName || "Unassigned / Direct Counter", count: 0, paid: 0, credit: 0, total: 0 };
          }
          const tot = e.grandTotal || 0;
          personMap[key].count += 1;
          personMap[key].total += tot;

          const pays = e.payments && e.payments.length > 0 ? e.payments : [{ method: e.paymentType || "cash", amount: tot }];
          pays.forEach(p => {
            if (p.method === "credit") personMap[key].credit += (p.amount || 0);
            else personMap[key].paid += (p.amount || 0);
          });
        });

        const personList = Object.values(personMap)
          .filter(p => p.count > 0 || (selectedSalesPerson !== "all" && p.name.toLowerCase() === selectedSalesPerson.toLowerCase()) || allSalesPersons.some(sp => sp.toLowerCase() === p.name.toLowerCase()))
          .sort((a, b) => b.total - a.total);

        const topSalesPerson = personList.length > 0 && personList[0].total > 0 ? personList[0].name : "N/A";

        return (
          <div className="space-y-6 animate-in fade-in duration-200">
            {/* Filter Bar */}
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm flex flex-col md:flex-row gap-3 justify-between items-center no-print">
              <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                <div className="flex items-center gap-2">
                  <span className="text-xs tabular-nums font-bold text-muted-foreground flex items-center gap-1">
                    <User size={14} className="text-primary" /> Sales Rep:
                  </span>
                  <select
                    value={selectedSalesPerson}
                    onChange={e => setSelectedSalesPerson(e.target.value)}
                    className="px-3 py-1.5 border border-primary/25 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:ring-2 focus:ring-primary/30"
                  >
                    <option value="all">All Sales Persons ({allSalesPersons.length})</option>
                    {allSalesPersons.map(sp => (
                      <option key={sp} value={sp}>{sp}</option>
                    ))}
                  </select>
                </div>

                <div className="relative flex-1 min-w-[200px]">
                  <input
                    type="text"
                    placeholder="Search bill no, customer, agent..."
                    value={salesPersonSearch}
                    onChange={e => setSalesPersonSearch(e.target.value)}
                    className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-xs tabular-nums"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs tabular-nums font-bold transition-all shadow flex items-center gap-1.5 cursor-pointer"
                >
                  Print / Export PDF
                </button>
              </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-primary/10 border border-primary/25 p-4 rounded-lg">
                <span className="text-[10px] tabular-nums text-primary font-bold block">Total Sales Revenue</span>
                <span className="text-xl font-mono font-black text-primary mt-1 block">{fmt(totalRevenue)}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums mt-0.5 block">{invoiceCount} invoices processed</span>
              </div>
              <div className="bg-blue-500/10 border border-blue-500/20 p-4 rounded-lg">
                <span className="text-[10px] tabular-nums text-blue-600 font-bold block">Invoices / Bills Count</span>
                <span className="text-xl font-mono font-black text-blue-600 dark:text-blue-400 mt-1 block">{invoiceCount}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums mt-0.5 block">Issued in selected period</span>
              </div>
              <div className="bg-primary/10 border border-border p-4 rounded-lg">
                <span className="text-[10px] tabular-nums text-primary font-bold block">Average Invoice Value</span>
                <span className="text-xl font-mono font-black text-primary mt-1 block">{fmt(avgInvoiceVal)}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums mt-0.5 block">Per sales ticket</span>
              </div>
              <div className="bg-amber-500/10 border border-amber-500/20 p-4 rounded-lg">
                <span className="text-[10px] tabular-nums text-amber-600 font-bold block">Top Sales Representative</span>
                <span className="text-base font-mono font-black text-amber-600 dark:text-amber-400 mt-1 truncate block" title={topSalesPerson}>{topSalesPerson}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums mt-0.5 block">Highest revenue generator</span>
              </div>
            </div>

            {/* Sales Person Performance Summary Table */}
            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-primary/10 border-b border-border flex justify-between items-center">
                <span className="text-xs tabular-nums font-bold text-foreground flex items-center gap-2">
                  <User size={14} className="text-primary" /> Sales Representative Performance Breakdown ({personList.length} Reps)
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/20 border-b border-border text-[10px] tabular-nums text-muted-foreground uppercase">
                      <th className="px-4 py-3">Sales Person Name</th>
                      <th className="px-4 py-3 text-center">Bills Count</th>
                      <th className="px-4 py-3 text-right text-primary">Paid Collections</th>
                      <th className="px-4 py-3 text-right text-amber-600">Credit Outstanding</th>
                      <th className="px-4 py-3 text-right">Total Revenue (MVR)</th>
                      <th className="px-4 py-3 text-center">Contribution %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {personList.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground italic">No sales persons recorded for this period.</td>
                      </tr>
                    ) : (
                      personList.map(p => {
                        const pct = totalRevenue > 0 ? (p.total / totalRevenue) * 100 : 0;
                        return (
                          <tr
                            key={p.name}
                            onClick={() => setSelectedSalesPerson(p.name)}
                            className={`hover:bg-primary/10 transition-colors cursor-pointer ${selectedSalesPerson.toLowerCase() === p.name.toLowerCase() ? "bg-primary/15 font-bold" : ""}`}
                          >
                            <td className="px-4 py-3 font-semibold flex items-center gap-2">
                              <span></span>
                              <span>{p.name}</span>
                            </td>
                            <td className="px-4 py-3 text-center font-mono font-bold">{p.count}</td>
                            <td className="px-4 py-3 text-right font-mono text-primary font-bold">{fmt(p.paid)}</td>
                            <td className="px-4 py-3 text-right font-mono text-amber-600 font-bold">{fmt(p.credit)}</td>
                            <td className="px-4 py-3 text-right font-mono font-black text-foreground">{fmt(p.total)}</td>
                            <td className="px-4 py-3 text-center font-mono">
                              <span className="px-2 py-0.5 rounded bg-secondary font-bold">{pct.toFixed(1)}%</span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Detailed Transaction List */}
            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-secondary/20 border-b border-border flex justify-between items-center">
                <span className="text-xs tabular-nums font-bold text-muted-foreground flex items-center gap-2">
                  <FileText size={14} className="text-primary" /> Itemized Invoices List ({salesInvoices.length} Invoices)
                </span>
                {selectedSalesPerson !== "all" && (
                  <button
                    type="button"
                    onClick={() => setSelectedSalesPerson("all")}
                    className="text-[10px] tabular-nums text-primary underline font-bold"
                  >
                    Reset Filter (Show All Reps)
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/10 border-b border-border text-[10px] tabular-nums text-muted-foreground uppercase">
                      <th className="px-4 py-3 text-center">Invoice No</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Customer Name</th>
                      <th className="px-4 py-3">Sales Person</th>
                      <th className="px-4 py-3 text-center">Payment</th>
                      <th className="px-4 py-3 text-right">Grand Total (MVR)</th>
                      <th className="px-4 py-3 text-center no-print">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {salesInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">Zero sales bills match the active report filters.</td>
                      </tr>
                    ) : (
                      salesInvoices.map(e => (
                        <tr key={e.id} className="hover:bg-secondary/30 transition-colors">
                          <td className="px-4 py-3 text-center font-mono font-bold text-primary">{e.invoiceNo || `INV-${e.id.slice(0, 6)}`}</td>
                          <td className="px-4 py-3 font-mono text-muted-foreground">{formatDDMMYYYY(e.date)}</td>
                          <td className="px-4 py-3 font-semibold text-foreground">{e.partner}</td>
                          <td className="px-4 py-3 font-mono text-primary font-bold">{e.salesPerson || "Unassigned"}</td>
                          <td className="px-4 py-3 text-center">
                            <span className="tabular-nums text-[10px] uppercase px-1.5 py-0.5 bg-secondary rounded border border-border">{e.paymentType || "cash"}</span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-foreground">{fmt(e.grandTotal || 0)}</td>
                          <td className="px-4 py-3 text-center no-print">
                            <button
                              type="button"
                              onClick={() => onEditEntryFromHistory && onEditEntryFromHistory(e)}
                              className="px-2 py-0.5 bg-primary text-primary-foreground rounded text-[10px] tabular-nums font-bold"
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW 6: PURCHASE PERSON PROCUREMENT REPORT */}
      {activeReportTab === "purchase-person" && (() => {
        const purchaseInvoices = (entries || []).filter(e => {
          if (e.type !== "in" || !isFinancialEntry(e)) return false;
          if (e.date < startDate || e.date > endDate) return false;
          if (selectedPurchasePerson !== "all") {
            const pp = (e.purchasePerson || e.salesPerson || "").trim().toLowerCase();
            if (pp !== selectedPurchasePerson.toLowerCase()) return false;
          }
          if (purchasePersonSearch.trim()) {
            const term = purchasePersonSearch.toLowerCase();
            const invMatch = (e.invoiceNo || "").toLowerCase().includes(term);
            const partnerMatch = (e.partner || "").toLowerCase().includes(term);
            const ppMatch = (e.purchasePerson || e.salesPerson || "").toLowerCase().includes(term);
            if (!invMatch && !partnerMatch && !ppMatch) return false;
          }
          return true;
        });

        const totalSpend = purchaseInvoices.reduce((sum, e) => sum + (e.grandTotal || 0), 0);
        const grnCount = purchaseInvoices.length;
        const avgOrderVal = grnCount > 0 ? totalSpend / grnCount : 0;

        // Grouping by Purchase Person
        const personMap: Record<string, { name: string; count: number; paid: number; credit: number; total: number }> = {};
        
        allPurchasePersons.forEach(name => {
          personMap[name.toLowerCase()] = { name, count: 0, paid: 0, credit: 0, total: 0 };
        });
        personMap["unassigned"] = { name: "Unassigned / Store Officer", count: 0, paid: 0, credit: 0, total: 0 };

        purchaseInvoices.forEach(e => {
          const ppName = (e.purchasePerson || e.salesPerson || "").trim();
          const key = ppName ? ppName.toLowerCase() : "unassigned";
          if (!personMap[key]) {
            personMap[key] = { name: ppName || "Unassigned / Store Officer", count: 0, paid: 0, credit: 0, total: 0 };
          }
          const tot = e.grandTotal || 0;
          personMap[key].count += 1;
          personMap[key].total += tot;

          const pays = e.payments && e.payments.length > 0 ? e.payments : [{ method: e.paymentType || "cash", amount: tot }];
          pays.forEach(p => {
            if (p.method === "credit") personMap[key].credit += (p.amount || 0);
            else personMap[key].paid += (p.amount || 0);
          });
        });

        const personList = Object.values(personMap)
          .filter(p => p.count > 0 || (selectedPurchasePerson !== "all" && p.name.toLowerCase() === selectedPurchasePerson.toLowerCase()) || allPurchasePersons.some(pp => pp.toLowerCase() === p.name.toLowerCase()))
          .sort((a, b) => b.total - a.total);

        const topProcurementOfficer = personList.length > 0 && personList[0].total > 0 ? personList[0].name : "N/A";

        return (
          <div className="space-y-6 animate-in fade-in duration-200">
            {/* Filter Bar */}
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm flex flex-col md:flex-row gap-3 justify-between items-center no-print">
              <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                <div className="flex items-center gap-2">
                  <span className="text-xs tabular-nums font-bold text-muted-foreground flex items-center gap-1">
                    <User size={14} className="text-amber-500" /> Purchase Officer:
                  </span>
                  <select
                    value={selectedPurchasePerson}
                    onChange={e => setSelectedPurchasePerson(e.target.value)}
                    className="px-3 py-1.5 border border-amber-500/30 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="all">All Purchase Persons ({allPurchasePersons.length})</option>
                    {allPurchasePersons.map(pp => (
                      <option key={pp} value={pp}>{pp}</option>
                    ))}
                  </select>
                </div>

                <div className="relative flex-1 min-w-[200px]">
                  <input
                    type="text"
                    placeholder="Search GRN bill, supplier, officer..."
                    value={purchasePersonSearch}
                    onChange={e => setPurchasePersonSearch(e.target.value)}
                    className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-xs tabular-nums"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs tabular-nums font-bold transition-all shadow flex items-center gap-1.5 cursor-pointer"
                >
                  Print / Export PDF
                </button>
              </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-amber-500/10 border border-amber-500/20 p-4 rounded-lg">
                <span className="text-[10px] tabular-nums text-amber-600 font-bold block">Total Procurement Volume</span>
                <span className="text-xl font-mono font-black text-amber-600 dark:text-amber-400 mt-1 block">{fmt(totalSpend)}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums mt-0.5 block">{grnCount} inward GRN bills processed</span>
              </div>
              <div className="bg-blue-500/10 border border-blue-500/20 p-4 rounded-lg">
                <span className="text-[10px] tabular-nums text-blue-600 font-bold block">Inward GRN Bills Count</span>
                <span className="text-xl font-mono font-black text-blue-600 dark:text-blue-400 mt-1 block">{grnCount}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums mt-0.5 block">Recorded in selected period</span>
              </div>
              <div className="bg-primary/10 border border-border p-4 rounded-lg">
                <span className="text-[10px] tabular-nums text-primary font-bold block">Average Order Value</span>
                <span className="text-xl font-mono font-black text-primary mt-1 block">{fmt(avgOrderVal)}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums mt-0.5 block">Per GRN procurement ticket</span>
              </div>
              <div className="bg-primary/10 border border-primary/25 p-4 rounded-lg">
                <span className="text-[10px] tabular-nums text-primary font-bold block">Top Procurement Officer</span>
                <span className="text-base font-mono font-black text-primary mt-1 truncate block" title={topProcurementOfficer}>{topProcurementOfficer}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums mt-0.5 block">Highest acquisition manager</span>
              </div>
            </div>

            {/* Purchase Person Breakdown Table */}
            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-amber-500/10 border-b border-border flex justify-between items-center">
                <span className="text-xs tabular-nums font-bold text-foreground flex items-center gap-2">
                  <User size={14} className="text-amber-500" /> Procurement Officer Performance Breakdown ({personList.length} Officers)
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/20 border-b border-border text-[10px] tabular-nums text-muted-foreground uppercase">
                      <th className="px-4 py-3">Purchase Officer Name</th>
                      <th className="px-4 py-3 text-center">GRN Bills</th>
                      <th className="px-4 py-3 text-right text-primary">Paid to Vendors</th>
                      <th className="px-4 py-3 text-right text-red-600">Supplier Credit</th>
                      <th className="px-4 py-3 text-right">Total Procurement Value (MVR)</th>
                      <th className="px-4 py-3 text-center">Share %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {personList.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground italic">No purchase officers recorded for this period.</td>
                      </tr>
                    ) : (
                      personList.map(p => {
                        const pct = totalSpend > 0 ? (p.total / totalSpend) * 100 : 0;
                        return (
                          <tr
                            key={p.name}
                            onClick={() => setSelectedPurchasePerson(p.name)}
                            className={`hover:bg-amber-500/10 transition-colors cursor-pointer ${selectedPurchasePerson.toLowerCase() === p.name.toLowerCase() ? "bg-amber-500/15 font-bold" : ""}`}
                          >
                            <td className="px-4 py-3 font-semibold flex items-center gap-2">
                              <span></span>
                              <span>{p.name}</span>
                            </td>
                            <td className="px-4 py-3 text-center font-mono font-bold">{p.count}</td>
                            <td className="px-4 py-3 text-right font-mono text-primary font-bold">{fmt(p.paid)}</td>
                            <td className="px-4 py-3 text-right font-mono text-red-600 font-bold">{fmt(p.credit)}</td>
                            <td className="px-4 py-3 text-right font-mono font-black text-foreground">{fmt(p.total)}</td>
                            <td className="px-4 py-3 text-center font-mono">
                              <span className="px-2 py-0.5 rounded bg-secondary font-bold">{pct.toFixed(1)}%</span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Detailed Transaction List */}
            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-secondary/20 border-b border-border flex justify-between items-center">
                <span className="text-xs tabular-nums font-bold text-muted-foreground flex items-center gap-2">
                  <FileText size={14} className="text-primary" /> Itemized Inward GRN Bills List ({purchaseInvoices.length} Bills)
                </span>
                {selectedPurchasePerson !== "all" && (
                  <button
                    type="button"
                    onClick={() => setSelectedPurchasePerson("all")}
                    className="text-[10px] tabular-nums text-amber-600 underline font-bold"
                  >
                    Reset Filter (Show All Officers)
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/10 border-b border-border text-[10px] tabular-nums text-muted-foreground uppercase">
                      <th className="px-4 py-3 text-center">GRN Bill No</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Supplier Name</th>
                      <th className="px-4 py-3">Purchase Officer</th>
                      <th className="px-4 py-3 text-center">Payment</th>
                      <th className="px-4 py-3 text-right">Grand Total (MVR)</th>
                      <th className="px-4 py-3 text-center no-print">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {purchaseInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">Zero purchase bills match the active report filters.</td>
                      </tr>
                    ) : (
                      purchaseInvoices.map(e => (
                        <tr key={e.id} className="hover:bg-secondary/30 transition-colors">
                          <td className="px-4 py-3 text-center font-mono font-bold text-amber-600">{e.invoiceNo || `GRN-${e.id.slice(0, 6)}`}</td>
                          <td className="px-4 py-3 font-mono text-muted-foreground">{formatDDMMYYYY(e.date)}</td>
                          <td className="px-4 py-3 font-semibold text-foreground">{e.partner}</td>
                          <td className="px-4 py-3 font-mono text-amber-600 font-bold">{e.purchasePerson || e.salesPerson || "Unassigned"}</td>
                          <td className="px-4 py-3 text-center">
                            <span className="tabular-nums text-[10px] uppercase px-1.5 py-0.5 bg-secondary rounded border border-border">{e.paymentType || "cash"}</span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-foreground">{fmt(e.grandTotal || 0)}</td>
                          <td className="px-4 py-3 text-center no-print">
                            <button
                              type="button"
                              onClick={() => onEditEntryFromHistory && onEditEntryFromHistory(e)}
                              className="px-2 py-0.5 bg-primary text-primary-foreground rounded text-[10px] tabular-nums font-bold"
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW 7: UNDERCOST SALES REPORT */}
      {activeReportTab === "under-cost" && (() => {
        const undercostSales = (entries || []).flatMap(e => {
          if (e.type !== "out" || !isFinancialEntry(e)) return [];
          if (e.date < startDate || e.date > endDate) return [];

          const items = e.items && e.items.length > 0 ? e.items : [{
            productId: e.productId,
            godown: e.godown,
            quantity: e.quantity || 0,
            pricePerUnit: e.pricePerUnit || 0,
            subTotal: e.subTotal || 0,
            grandTotal: e.grandTotal || 0,
            buyPrice: (e as any).buyPrice,
          }];

          const matchedItems: {
            entryId: string;
            invoiceNo: string;
            date: string;
            partner: string;
            salesPerson: string;
            productId: string;
            productName: string;
            category: string;
            godown: Godown;
            quantity: number;
            unit: string;
            sellingRate: number;
            buyingRate: number;
            unitLoss: number;
            totalRevenue: number;
            totalCost: number;
            totalLoss: number;
            paymentType: string;
            originalEntry: StockEntry;
          }[] = [];

          items.forEach(item => {
            const prod = products.find(p => p && p.id === item.productId);
            const buyPrice = item.buyPrice !== undefined && item.buyPrice > 0 ? item.buyPrice : (prod?.buyPrice || 0);
            const sellPrice = item.pricePerUnit || 0;

            if (buyPrice > 0 && sellPrice < buyPrice) {
              const qty = item.quantity || 0;
              const unitLoss = buyPrice - sellPrice;
              const itemRevenue = qty * sellPrice;
              const itemCost = qty * buyPrice;
              const itemLoss = itemCost - itemRevenue;

              if (undercostGodown !== "all" && item.godown !== undercostGodown) return;
              if (undercostLossFilter === "high" && itemLoss < 100) return;
              if (undercostLossFilter === "critical" && itemLoss < 500) return;

              if (undercostSearch.trim()) {
                const term = undercostSearch.toLowerCase();
                const invMatch = (e.invoiceNo || "").toLowerCase().includes(term);
                const partnerMatch = (e.partner || "").toLowerCase().includes(term);
                const prodMatch = (prod?.name || "").toLowerCase().includes(term);
                const spMatch = (e.salesPerson || "").toLowerCase().includes(term);
                if (!invMatch && !partnerMatch && !prodMatch && !spMatch) return;
              }

              matchedItems.push({
                entryId: e.id,
                invoiceNo: e.invoiceNo || `INV-${e.id.slice(0, 6)}`,
                date: e.date,
                partner: e.partner,
                salesPerson: e.salesPerson || "Unassigned",
                productId: item.productId,
                productName: prod?.name || "Product Item",
                category: prod?.category || "Other",
                godown: item.godown,
                quantity: qty,
                unit: prod?.unit || "units",
                sellingRate: sellPrice,
                buyingRate: buyPrice,
                unitLoss,
                totalRevenue: itemRevenue,
                totalCost: itemCost,
                totalLoss: itemLoss,
                paymentType: e.paymentType || "cash",
                originalEntry: e,
              });
            }
          });

          return matchedItems;
        });

        const totalInvoices = new Set(undercostSales.map(i => i.entryId)).size;
        const totalUnitsSold = undercostSales.reduce((sum, i) => sum + i.quantity, 0);
        const totalRevenue = undercostSales.reduce((sum, i) => sum + i.totalRevenue, 0);
        const totalCost = undercostSales.reduce((sum, i) => sum + i.totalCost, 0);
        const totalFinancialLoss = undercostSales.reduce((sum, i) => sum + i.totalLoss, 0);

        // Chart aggregation
        const lossByProductMap: Record<string, { name: string; loss: number; revenue: number }> = {};
        undercostSales.forEach(item => {
          if (!lossByProductMap[item.productName]) {
            lossByProductMap[item.productName] = { name: item.productName, loss: 0, revenue: 0 };
          }
          lossByProductMap[item.productName].loss += item.totalLoss;
          lossByProductMap[item.productName].revenue += item.totalRevenue;
        });

        const topLossProducts = Object.values(lossByProductMap)
          .sort((a, b) => b.loss - a.loss)
          .slice(0, 7);

        const handleExportCSV = () => {
          if (undercostSales.length === 0) {
            toast.info("No undercost sales data to export.");
            return;
          }
          const headers = ["Invoice No", "Date", "Customer", "Product Name", "Category", "Godown", "Qty", "Unit", "Selling Rate", "Buying Rate", "Unit Loss", "Total Revenue", "Total Acquisition Cost", "Net Financial Loss", "Sales Person"];
          const rows = undercostSales.map(i => [
            `"${i.invoiceNo}"`,
            `"${formatDDMMYYYY(i.date)}"`,
            `"${i.partner.replace(/"/g, '""')}"`,
            `"${i.productName.replace(/"/g, '""')}"`,
            `"${i.category}"`,
            `"${i.godown}"`,
            i.quantity,
            `"${i.unit}"`,
            i.sellingRate,
            i.buyingRate,
            i.unitLoss,
            i.totalRevenue,
            i.totalCost,
            i.totalLoss,
            `"${i.salesPerson.replace(/"/g, '""')}"`
          ]);

          const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
          const encodedUri = encodeURI(csvContent);
          const link = document.createElement("a");
          link.setAttribute("href", encodedUri);
          link.setAttribute("download", `Undercost_Sales_Report_${startDate}_to_${endDate}.csv`);
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          toast.success("Undercost Report exported as CSV!");
        };

        const handleSaveAuditRecord = () => {
          if (undercostSales.length === 0) {
            toast.info("No undercost records available to save.");
            return;
          }
          const auditPayload = {
            reportTitle: "Undercost Sales Billing Audit Log",
            generatedAt: new Date().toISOString(),
            dateRange: { startDate, endDate },
            summaryMetrics: {
              totalInvoices,
              totalUnitsSold,
              totalRevenue,
              totalCost,
              totalFinancialLoss
            },
            undercostEntries: undercostSales.map(item => ({
              invoiceNo: item.invoiceNo,
              date: item.date,
              customer: item.partner,
              product: item.productName,
              godown: item.godown,
              quantity: item.quantity,
              sellingRate: item.sellingRate,
              buyingRate: item.buyingRate,
              unitLoss: item.unitLoss,
              netLoss: item.totalLoss,
              salesPerson: item.salesPerson
            }))
          };

          const jsonString = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(auditPayload, null, 2));
          const link = document.createElement("a");
          link.setAttribute("href", jsonString);
          link.setAttribute("download", `Undercost_Audit_Record_${new Date().toISOString().split("T")[0]}.json`);
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          toast.success(`Saved and downloaded Undercost Audit Record JSON (${undercostSales.length} items logged).`);
        };

        return (
          <div className="space-y-6 animate-in fade-in duration-200">
            {/* Top Control Header */}
            <div className="bg-card border border-border p-4 rounded-lg shadow-sm flex flex-col md:flex-row gap-3 justify-between items-center no-print">
              <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                <div className="flex items-center gap-2">
                  <span className="text-xs tabular-nums font-bold text-muted-foreground flex items-center gap-1">
                    <Warehouse size={14} className="text-red-500" /> Godown:
                  </span>
                  <select
                    value={undercostGodown}
                    onChange={e => setUndercostGodown(e.target.value)}
                    className="px-3 py-1.5 border border-red-500/30 rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:ring-2 focus:ring-red-500"
                  >
                    <option value="all">All Godowns</option>
                    {getCompanyGodowns(activeCompanyId).map(g => (
                      <option key={g} value={g}>Godown {g}</option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs tabular-nums font-bold text-muted-foreground flex items-center gap-1">
                    <Filter size={14} className="text-red-500" /> Loss Filter:
                  </span>
                  <select
                    value={undercostLossFilter}
                    onChange={e => setUndercostLossFilter(e.target.value as any)}
                    className="px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold"
                  >
                    <option value="all">All Undercost Sales</option>
                    <option value="high">High Loss (&gt; MVR 100)</option>
                    <option value="critical">Critical Loss (&gt; MVR 500)</option>
                  </select>
                </div>

                <div className="relative flex-1 min-w-[200px]">
                  <input
                    type="text"
                    placeholder="Search invoice #, customer, product..."
                    value={undercostSearch}
                    onChange={e => setUndercostSearch(e.target.value)}
                    className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-xs tabular-nums"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="px-3 py-1.5 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs tabular-nums font-bold transition-all shadow flex items-center gap-1.5 cursor-pointer"
                >
                  <Download size={13} /> Export CSV
                </button>
                <button
                  type="button"
                  onClick={handleSaveAuditRecord}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs tabular-nums font-bold transition-all shadow flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText size={13} /> Save Audit Log
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs tabular-nums font-bold transition-all shadow flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer size={13} /> Print Report
                </button>
              </div>
            </div>

            {/* KPI Metrics Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="bg-red-500/10 border border-red-500/30 p-4 rounded-lg">
                <span className="text-[10px] tabular-nums text-red-600 dark:text-red-400 font-bold block">Undercost Invoices</span>
                <span className="text-2xl font-mono font-black text-red-600 dark:text-red-400 mt-1 block">{totalInvoices}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums mt-0.5 block">Sales bills selling &lt; buy cost</span>
              </div>
              <div className="bg-amber-500/10 border border-amber-500/30 p-4 rounded-lg">
                <span className="text-[10px] tabular-nums text-amber-600 dark:text-amber-400 font-bold block">Loss Units Sold</span>
                <span className="text-2xl font-mono font-black text-amber-600 dark:text-amber-400 mt-1 block">{totalUnitsSold.toLocaleString()}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums mt-0.5 block">Quantity sold below cost</span>
              </div>
              <div className="bg-blue-500/10 border border-blue-500/30 p-4 rounded-lg">
                <span className="text-[10px] tabular-nums text-blue-600 dark:text-blue-400 font-bold block">Undercost Sales Revenue</span>
                <span className="text-xl font-mono font-black text-blue-600 dark:text-blue-400 mt-1 block">{fmt(totalRevenue)}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums mt-0.5 block">Total invoice billing amount</span>
              </div>
              <div className="bg-primary/10 border border-border p-4 rounded-lg">
                <span className="text-[10px] tabular-nums text-primary font-bold block">Total Acquisition Cost</span>
                <span className="text-xl font-mono font-black text-primary mt-1 block">{fmt(totalCost)}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums mt-0.5 block">Total original buy price</span>
              </div>
              <div className="bg-red-600 text-white p-4 rounded-lg shadow-lg border border-red-700">
                <span className="text-[10px] tabular-nums font-bold text-red-100 flex items-center gap-1">
                  <AlertTriangle size={13} /> Net Financial Loss
                </span>
                <span className="text-2xl font-mono font-black mt-1 block">{fmt(totalFinancialLoss)}</span>
                <span className="text-[10px] text-red-100 tabular-nums mt-0.5 block">Direct profit margin loss</span>
              </div>
            </div>

            {/* Recharts Loss Visualization */}
            {topLossProducts.length > 0 && (
              <div className="bg-card border border-border p-4 rounded-lg shadow-sm space-y-3 no-print">
                <div className="flex justify-between items-center border-b border-border/60 pb-2">
                  <span className="text-xs tabular-nums font-bold text-foreground flex items-center gap-2">
                    <BarChart2 size={14} className="text-red-500" /> Top Financial Loss Contributing Products (MVR)
                  </span>
                </div>
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={topLossProducts} margin={{ top: 10, right: 10, left: 0, bottom: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(value: any) => [fmt(Number(value)), "Net Loss"]} />
                      <Bar dataKey="loss" fill="#dc2626" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Detailed Transaction Table */}
            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
              <div className="px-4 py-3 bg-red-500/10 border-b border-border flex justify-between items-center">
                <span className="text-xs tabular-nums font-bold text-foreground flex items-center gap-2">
                  <FileText size={14} className="text-red-500" /> Itemized Undercost Sales Billing Audit Log ({undercostSales.length} Entries)
                </span>
                {undercostSearch && (
                  <button
                    type="button"
                    onClick={() => setUndercostSearch("")}
                    className="text-[10px] tabular-nums text-red-600 underline font-bold"
                  >
                    Clear Search
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/20 border-b border-border text-[10px] tabular-nums text-muted-foreground uppercase">
                      <th className="px-4 py-3 text-center">Invoice No</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Customer Name</th>
                      <th className="px-4 py-3">Product Name</th>
                      <th className="px-4 py-3 text-center">Godown</th>
                      <th className="px-4 py-3 text-center">Qty Sold</th>
                      <th className="px-4 py-3 text-right">Sell Rate</th>
                      <th className="px-4 py-3 text-right">Buy Rate</th>
                      <th className="px-4 py-3 text-right text-red-600">Unit Loss</th>
                      <th className="px-4 py-3 text-right">Total Revenue</th>
                      <th className="px-4 py-3 text-right text-red-600">Net Loss</th>
                      <th className="px-4 py-3">Sales Officer</th>
                      <th className="px-4 py-3 text-center no-print">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {undercostSales.length === 0 ? (
                      <tr>
                        <td colSpan={13} className="px-4 py-12 text-center text-muted-foreground italic">
                          No sales billings with selling rate &lt; buying rate found for the selected criteria.
                        </td>
                      </tr>
                    ) : (
                      undercostSales.map((item, idx) => (
                        <tr key={`${item.entryId}-${idx}`} className="hover:bg-red-500/5 transition-colors">
                          <td className="px-4 py-3 text-center font-mono font-bold text-red-600">{item.invoiceNo}</td>
                          <td className="px-4 py-3 font-mono text-muted-foreground">{formatDDMMYYYY(item.date)}</td>
                          <td className="px-4 py-3 font-semibold text-foreground">{item.partner}</td>
                          <td className="px-4 py-3 font-semibold text-foreground">
                            <div>{item.productName}</div>
                            <span className="text-[9px] tabular-nums text-muted-foreground">{item.category}</span>
                          </td>
                          <td className="px-4 py-3 text-center font-mono font-bold">
                            <span className="px-2 py-0.5 bg-secondary rounded border border-border">Godown {item.godown}</span>
                          </td>
                          <td className="px-4 py-3 text-center font-mono font-bold">
                            {item.quantity} {item.unit}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-blue-600">{fmt(item.sellingRate)}</td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-primary">{fmt(item.buyingRate)}</td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-red-600">-{fmt(item.unitLoss)}</td>
                          <td className="px-4 py-3 text-right font-mono font-semibold">{fmt(item.totalRevenue)}</td>
                          <td className="px-4 py-3 text-right font-mono font-black text-red-600 bg-red-500/10">-{fmt(item.totalLoss)}</td>
                          <td className="px-4 py-3 font-mono text-primary font-bold">{item.salesPerson}</td>
                          <td className="px-4 py-3 text-center no-print">
                            <button
                              type="button"
                              onClick={() => onEditEntryFromHistory && onEditEntryFromHistory(item.originalEntry)}
                              className="px-2.5 py-1 bg-primary hover:opacity-90 text-primary-foreground rounded text-[10px] tabular-nums font-bold transition-all shadow-sm"
                            >
                              View Invoice
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* VIEW 8: GST SUBMISSION REPORT & TAX RETURN */}
      {activeReportTab === "gst-submission" && (() => {
        const activeCompId = localStorage.getItem("active_company_id") || "city_sales";
        const postedCompany = PRECONFIGURED_COMPANIES.find(c => c && c.id === activeCompId) || PRECONFIGURED_COMPANIES[0];
        const companyName = postedCompany ? postedCompany.name : "City Sales Pvt Ltd";

        const salesEntries = (entries || []).filter(e => e.type === "out" && isFinancialEntry(e) && e.date >= startDate && e.date <= endDate);
        const purchaseEntries = (entries || []).filter(e => e.type === "in" && isFinancialEntry(e) && e.date >= startDate && e.date <= endDate);

        const outwardTaxable = salesEntries.reduce((sum, e) => sum + (e.subTotal || (e.grandTotal ? e.grandTotal / 1.18 : 0)), 0);
        const outputGst = salesEntries.reduce((sum, e) => sum + (e.gst || Math.max(0, (e.grandTotal || 0) - (e.subTotal || 0))), 0);
        const outwardGross = salesEntries.reduce((sum, e) => sum + (e.grandTotal || 0), 0);

        const inwardTaxable = purchaseEntries.reduce((sum, e) => sum + (e.subTotal || (e.grandTotal ? e.grandTotal / 1.18 : 0)), 0);
        const inputGstCredit = purchaseEntries.reduce((sum, e) => sum + (e.gst || Math.max(0, (e.grandTotal || 0) - (e.subTotal || 0))), 0);
        const inwardGross = purchaseEntries.reduce((sum, e) => sum + (e.grandTotal || 0), 0);

        const netGstPayable = outputGst - inputGstCredit;

        const handleExportGstCsv = () => {
          let csvContent = "data:text/csv;charset=utf-8,";
          csvContent += "Type,Invoice/GRN No,Date,Party Name,GSTIN,Taxable Base Amount,GST Tax Amount,Gross Total\n";
          
          salesEntries.forEach(e => {
            const invNo = e.invoiceNo || `INV-${e.id.slice(0, 6)}`;
            const taxable = e.subTotal || (e.grandTotal ? e.grandTotal / 1.18 : 0);
            const taxAmt = e.gst || Math.max(0, (e.grandTotal || 0) - taxable);
            const gstNum = e.partnerGST || (e as any).gstNo || "N/A";
            csvContent += `"Outward Sales","${invNo}","${formatDDMMYYYY(e.date)}","${e.partner}","${gstNum}",${taxable.toFixed(2)},${taxAmt.toFixed(2)},${(e.grandTotal || 0).toFixed(2)}\n`;
          });

          purchaseEntries.forEach(e => {
            const grnNo = e.invoiceNo || `GRN-${e.id.slice(0, 6)}`;
            const taxable = e.subTotal || (e.grandTotal ? e.grandTotal / 1.18 : 0);
            const taxAmt = e.gst || Math.max(0, (e.grandTotal || 0) - taxable);
            const gstNum = e.partnerGST || (e as any).gstNo || "N/A";
            csvContent += `"Inward Purchase","${grnNo}","${formatDDMMYYYY(e.date)}","${e.partner}","${gstNum}",${taxable.toFixed(2)},${taxAmt.toFixed(2)},${(e.grandTotal || 0).toFixed(2)}\n`;
          });

          const encodedUri = encodeURI(csvContent);
          const link = document.createElement("a");
          link.setAttribute("href", encodedUri);
          link.setAttribute("download", `GST_Submission_Report_${startDate}_to_${endDate}.csv`);
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          toast.success("GST Tax Submission Report exported as CSV!");
        };

        return (
          <div className="space-y-6 animate-in fade-in duration-200">
            {/* Header Title Card */}
            <div className="bg-card border border-border rounded-lg p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-lg bg-primary/10 text-primary">
                    <Building size={20} />
                  </div>
                  <div>
                    <h3 className="text-base font-bold font-mono text-foreground tracking-tight">
                      OFFICIAL GST TAX SUBMISSION & RETURN STATEMENT
                    </h3>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      Company Branch: <span className="font-bold text-foreground">{companyName}</span> ({postedCompany.gstNo}) • Period: {formatDDMMYYYY(startDate)} to {formatDDMMYYYY(endDate)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportGstCsv}
                  className="px-3 py-1.5 bg-secondary hover:bg-secondary/80 text-foreground rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5 transition-all cursor-pointer border border-border"
                >
                  <Download size={14} /> Export CSV
                </button>
                <button
                  type="button"
                  onClick={handleExportPDF}
                  className="px-3.5 py-1.5 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs tabular-nums font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-md"
                >
                  <FileText size={14} /> Download PDF Submission
                </button>
              </div>
            </div>

            {/* 3 Executive Summary KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Card 1: Output GST Collected */}
              <div className="bg-primary/10 border border-primary/25 rounded-lg p-4 flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs tabular-nums font-bold text-primary">
                    OUTPUT GST COLLECTED (SALES)
                  </span>
                  <span className="px-2 py-0.5 rounded bg-primary/20 text-primary text-[10px] tabular-nums font-bold border border-primary/25">
                    GSTR-1 Outward
                  </span>
                </div>
                <div>
                  <div className="text-2xl font-bold font-mono text-primary">
                    {fmt(outputGst)}
                  </div>
                  <div className="text-xs tabular-nums text-primary /80 mt-1">
                    Taxable Turnover: <strong>{fmt(outwardTaxable)}</strong> ({salesEntries.length} Invoices)
                  </div>
                </div>
              </div>

              {/* Card 2: Input Tax Credit (ITC) */}
              <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4 flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs tabular-nums font-bold text-blue-800 dark:text-blue-300">
                    INPUT TAX CREDIT - ITC (PURCHASE)
                  </span>
                  <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-900 dark:text-blue-200 text-[10px] tabular-nums font-bold border border-blue-500/40">
                    GSTR-3B Inward
                  </span>
                </div>
                <div>
                  <div className="text-2xl font-bold font-mono text-blue-950 dark:text-blue-100">
                    {fmt(inputGstCredit)}
                  </div>
                  <div className="text-xs tabular-nums text-blue-800/80 dark:text-blue-300/80 mt-1">
                    Taxable Purchase Base: <strong>{fmt(inwardTaxable)}</strong> ({purchaseEntries.length} GRNs)
                  </div>
                </div>
              </div>

              {/* Card 3: Net GST Payable / Refundable */}
              <div className={`border rounded-lg p-4 flex flex-col justify-between space-y-3 ${netGstPayable >= 0 ? "bg-primary/10 border-border" : "bg-teal-500/10 border-teal-500/30"}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs tabular-nums font-bold ${netGstPayable >= 0 ? "text-primary" : "text-teal-800 dark:text-teal-300"}`}>
                    NET GST TAX REMITTANCE PAYABLE
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[10px] tabular-nums font-bold border ${netGstPayable >= 0 ? "bg-primary/20 text-primary border-border" : "bg-teal-500/20 text-teal-900 dark:text-teal-200 border-teal-500/40"}`}>
                    {netGstPayable >= 0 ? "TAX DUE" : "REFUND/CREDIT"}
                  </span>
                </div>
                <div>
                  <div className="text-2xl font-bold font-mono text-foreground">
                    {fmt(Math.abs(netGstPayable))}
                  </div>
                  <div className="text-xs tabular-nums text-muted-foreground mt-1">
                    {netGstPayable >= 0 ? "Net Amount Payable to Govt Tax Authority" : "Input Tax Credit Surplus carried forward"}
                  </div>
                </div>
              </div>
            </div>

            {/* Outward Taxable Sales Table Card */}
            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden space-y-4 p-4">
              <div className="flex items-center justify-between border-b border-border/70 pb-3">
                <div className="flex items-center gap-2">
                  <TrendingUp className="text-primary" size={18} />
                  <h4 className="text-sm font-mono font-bold text-foreground">
                    Schedule 1: Outward Taxable Sales Invoices (Output GST)
                  </h4>
                </div>
                <span className="text-xs tabular-nums text-muted-foreground font-semibold">
                  Gross Outward Value: <strong>{fmt(outwardGross)}</strong>
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs tabular-nums">
                  <thead>
                    <tr className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-bold border-y border-border">
                      <th className="px-4 py-3 text-left">Bill No</th>
                      <th className="px-4 py-3 text-left">Date</th>
                      <th className="px-4 py-3 text-left">Customer / Partner Name</th>
                      <th className="px-4 py-3 text-left">Customer GSTIN</th>
                      <th className="px-4 py-3 text-right">Taxable Amount</th>
                      <th className="px-4 py-3 text-right text-primary">Output GST</th>
                      <th className="px-4 py-3 text-right">Invoice Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {salesEntries.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground italic">
                          No outward sales tax invoices recorded for the selected period.
                        </td>
                      </tr>
                    ) : (
                      salesEntries.map((e, idx) => {
                        const invNo = e.invoiceNo || `INV-${e.id.slice(0, 6)}`;
                        const taxable = e.subTotal || (e.grandTotal ? e.grandTotal / 1.18 : 0);
                        const taxAmt = e.gst || Math.max(0, (e.grandTotal || 0) - taxable);
                        const gstNum = e.partnerGST || (e as any).gstNo || "GST1004CITY";
                        return (
                          <tr key={`${e.id}-${idx}`} className="hover:bg-secondary/30 transition-colors">
                            <td className="px-4 py-2.5 font-bold text-primary">{invNo}</td>
                            <td className="px-4 py-2.5 text-muted-foreground">{formatDDMMYYYY(e.date)}</td>
                            <td className="px-4 py-2.5 font-semibold text-foreground">{e.partner}</td>
                            <td className="px-4 py-2.5 font-mono text-muted-foreground">{gstNum}</td>
                            <td className="px-4 py-2.5 text-right font-semibold">{fmt(taxable)}</td>
                            <td className="px-4 py-2.5 text-right font-bold text-primary bg-primary/5">{fmt(taxAmt)}</td>
                            <td className="px-4 py-2.5 text-right font-bold text-foreground">{fmt(e.grandTotal || 0)}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Inward Taxable Purchases Table Card */}
            <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden space-y-4 p-4">
              <div className="flex items-center justify-between border-b border-border/70 pb-3">
                <div className="flex items-center gap-2">
                  <TrendingDown className="text-blue-600" size={18} />
                  <h4 className="text-sm font-mono font-bold text-foreground">
                    Schedule 2: Inward Taxable Purchases & GRNs (Input Tax Credit)
                  </h4>
                </div>
                <span className="text-xs tabular-nums text-muted-foreground font-semibold">
                  Gross Inward Value: <strong>{fmt(inwardGross)}</strong>
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs tabular-nums">
                  <thead>
                    <tr className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-bold border-y border-border">
                      <th className="px-4 py-3 text-left">GRN / Bill No</th>
                      <th className="px-4 py-3 text-left">Date</th>
                      <th className="px-4 py-3 text-left">Supplier Name</th>
                      <th className="px-4 py-3 text-left">Supplier GSTIN</th>
                      <th className="px-4 py-3 text-right">Taxable Base Amount</th>
                      <th className="px-4 py-3 text-right text-blue-600">Input GST Credit</th>
                      <th className="px-4 py-3 text-right">Bill Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {purchaseEntries.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground italic">
                          No inward purchase GRN bills recorded for the selected period.
                        </td>
                      </tr>
                    ) : (
                      purchaseEntries.map((e, idx) => {
                        const grnNo = e.invoiceNo || `GRN-${e.id.slice(0, 6)}`;
                        const taxable = e.subTotal || (e.grandTotal ? e.grandTotal / 1.18 : 0);
                        const taxAmt = e.gst || Math.max(0, (e.grandTotal || 0) - taxable);
                        const gstNum = e.partnerGST || (e as any).gstNo || "GST1001FBES";
                        return (
                          <tr key={`${e.id}-${idx}`} className="hover:bg-secondary/30 transition-colors">
                            <td className="px-4 py-2.5 font-bold text-blue-600">{grnNo}</td>
                            <td className="px-4 py-2.5 text-muted-foreground">{formatDDMMYYYY(e.date)}</td>
                            <td className="px-4 py-2.5 font-semibold text-foreground">{e.partner}</td>
                            <td className="px-4 py-2.5 font-mono text-muted-foreground">{gstNum}</td>
                            <td className="px-4 py-2.5 text-right font-semibold">{fmt(taxable)}</td>
                            <td className="px-4 py-2.5 text-right font-bold text-blue-600 bg-blue-500/5">{fmt(taxAmt)}</td>
                            <td className="px-4 py-2.5 text-right font-bold text-foreground">{fmt(e.grandTotal || 0)}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}


export default ReportsPage;
