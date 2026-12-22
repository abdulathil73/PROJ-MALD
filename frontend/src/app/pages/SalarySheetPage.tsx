import { useState, useEffect, useMemo } from "react";
import { Search, RefreshCw, DollarSign, FileText, Download, Filter, CircleCheck } from "lucide-react";
import { toast } from "sonner";
import type { Voucher } from "../types";
import type { UserItem } from "./MasterConsoleView";
import {
  DEFAULT_EMPLOYEES
} from "../utils/appUtils";
import { classifyMasterLedgers, useMasterLedgers } from "../utils/masterLedgers";
import { Select } from "../components/SearchableSelect";

// ─── Salary Sheet Page ──────────────────────────────────────────────────────
function SalarySheetPage({
  onRefresh,
  activeCompanyId = "fb_evening"
}: {
  onRefresh?: () => Promise<void> | void;
  activeCompanyId?: string;
}) {
  const [date, setDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; // YYYY-MM
  });
  const { ledgers: masterLedgers } = useMasterLedgers(activeCompanyId);
  const classifiedLedgers = useMemo(() => classifyMasterLedgers(masterLedgers), [masterLedgers]);
  const disbursalLedgerOptions = useMemo(
    () => (classifiedLedgers.bankAndCashNames.length > 0 ? classifiedLedgers.bankAndCashNames : classifiedLedgers.allNames),
    [classifiedLedgers]
  );

  const [employees, setEmployees] = useState<UserItem[]>([]);
  const [sheetData, setSheetData] = useState<Record<string, { workedDays: number; overtimeHours: number; deductions: number }>>({});
  const [creditAccount, setCreditAccount] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setCreditAccount((prev) => {
      if (prev && disbursalLedgerOptions.includes(prev)) return prev;
      return disbursalLedgerOptions[0] || "";
    });
  }, [disbursalLedgerOptions]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPaySlipEmp, setSelectedPaySlipEmp] = useState<any | null>(null);

  // Helper to compute actual Worked Days from Attendance Ledger for the selected pay period month
  const getWorkedDaysFromAttendance = (emp: UserItem, monthStr: string): number => {
    try {
      const savedAttendance = localStorage.getItem(`company_${activeCompanyId}_payroll_attendance`) || localStorage.getItem("payroll_attendance");
      if (!savedAttendance) return 30;
      const parsedAttendance = JSON.parse(savedAttendance);
      if (!parsedAttendance || typeof parsedAttendance !== "object") return 30;

      const dateKeys = Object.keys(parsedAttendance).filter(k => k.startsWith(monthStr));
      if (dateKeys.length === 0) return 30; // No attendance recorded for this month yet

      let totalWorked = 0;
      let hasRecord = false;

      dateKeys.forEach(dateKey => {
        const dayData = parsedAttendance[dateKey];
        if (!dayData) return;
        const empData = dayData[emp.id] || (emp.employeeId ? dayData[emp.employeeId] : undefined);
        if (!empData) return;

        hasRecord = true;
        const status = typeof empData === "object" ? empData.status : empData;
        if (status === "Present" || status === "Paid Leave") {
          totalWorked += 1;
        } else if (status === "Half Day") {
          totalWorked += 0.5;
        }
      });

      return hasRecord ? totalWorked : 30;
    } catch (e) {
      return 30;
    }
  };

  useEffect(() => {
    let cancelled = false;
    const loadFromDb = async () => {
      const headers = { "X-Company-Id": activeCompanyId };
      let parsedUsers: UserItem[] = [];
      let monthSheets: Record<string, any> = {};
      let dbAttendance: any[] = [];

      try {
        const [uRes, sRes, aRes] = await Promise.all([
          fetch("/api/users", { headers }).catch(() => null),
          fetch(`/api/features/salary-sheets?month=${encodeURIComponent(date)}`, { headers }).catch(() => null),
          fetch(`/api/features/attendance?month=${encodeURIComponent(date)}`, { headers }).catch(() => null),
        ]);
        if (uRes && uRes.ok) {
          const uRows = await uRes.json().catch(() => []);
          if (Array.isArray(uRows)) parsedUsers = uRows;
        }
        if (sRes && sRes.ok) {
          const sRows = await sRes.json().catch(() => []);
          if (Array.isArray(sRows)) {
            sRows.forEach((r: any) => {
              if (r?.employeeId) {
                monthSheets[r.employeeId] = {
                  workedDays: Number(r.workedDays ?? 30),
                  overtimeHours: Number(r.overtimeHours || 0),
                  deductions: Number(r.deductions || 0),
                };
              }
            });
          }
        }
        if (aRes && aRes.ok) {
          const aRows = await aRes.json().catch(() => []);
          if (Array.isArray(aRows)) dbAttendance = aRows;
        }
      } catch (err) {
        console.warn("Salary sheet DB load error:", err);
      }

      if (cancelled) return;
      if (parsedUsers.length === 0) {
        const savedUsers = localStorage.getItem(`company_${activeCompanyId}_users`) || localStorage.getItem(`company_${activeCompanyId}_master_users`);
        if (savedUsers) {
          try {
            const localU = JSON.parse(savedUsers);
            if (Array.isArray(localU)) parsedUsers = localU;
          } catch {}
        }
      }
      if (parsedUsers.length === 0) parsedUsers = DEFAULT_EMPLOYEES;
      setEmployees(parsedUsers);

      const initial: Record<string, { workedDays: number; overtimeHours: number; deductions: number }> = {};
      parsedUsers.forEach((emp: UserItem) => {
        // Compute worked days from DB attendance if available
        let attDays = getWorkedDaysFromAttendance(emp, date);
        const empAttRows = dbAttendance.filter((r) => r.employeeId === emp.id || (emp.employeeId && r.employeeId === emp.employeeId));
        if (empAttRows.length > 0) {
          attDays = empAttRows.reduce((sum, r) => {
            if (r.status === "Present" || r.status === "Paid Leave") return sum + 1;
            if (r.status === "Half Day") return sum + 0.5;
            return sum;
          }, 0);
        }
        const savedEmp = monthSheets[emp.id] || (emp.employeeId ? monthSheets[emp.employeeId] : undefined);
        initial[emp.id] = {
          workedDays: savedEmp && typeof savedEmp.workedDays === "number" ? savedEmp.workedDays : attDays,
          overtimeHours: savedEmp ? Number(savedEmp.overtimeHours || 0) : 0,
          deductions: savedEmp ? Number(savedEmp.deductions || 0) : 0
        };
      });
      setSheetData(initial);
    };

    void loadFromDb();
    return () => { cancelled = true; };
  }, [date, activeCompanyId]);

  const handleChange = (empId: string, field: "workedDays" | "overtimeHours" | "deductions", val: string) => {
    const num = parseFloat(val) || 0;
    setSheetData(prev => ({
      ...prev,
      [empId]: {
        ...prev[empId],
        [field]: num
      }
    }));
  };

  const calculatedSalaries = useMemo(() => {
    return employees.map(emp => {
      const inputs = sheetData[emp.id] || { workedDays: 30, overtimeHours: 0, deductions: 0 };
      const basic = Number(emp.basicSalary || 0);
      const allowances = Number(emp.allowances || 0);
      const otRate = Number(emp.overtime || 0); // hourly rate

      const earnedBasic = (basic / 30) * Math.min(Number(inputs.workedDays || 0), 30);
      const earnedOt = otRate * Number(inputs.overtimeHours || 0);
      const gross = earnedBasic + allowances + earnedOt;
      const net = Math.max(0, gross - Number(inputs.deductions || 0));

      return {
        ...emp,
        workedDays: inputs.workedDays,
        overtimeHours: inputs.overtimeHours,
        deductions: inputs.deductions,
        earnedBasic,
        earnedOt,
        gross,
        net
      };
    });
  }, [employees, sheetData]);

  const filteredSalaries = useMemo(() => {
    if (!searchQuery.trim()) return calculatedSalaries;
    const q = searchQuery.toLowerCase().trim();
    return calculatedSalaries.filter(emp =>
      (emp.employeeName || "").toLowerCase().includes(q) ||
      (emp.employeeId || "").toLowerCase().includes(q) ||
      (emp.role || "").toLowerCase().includes(q)
    );
  }, [calculatedSalaries, searchQuery]);

  const totalBasic = useMemo(() => calculatedSalaries.reduce((sum, item) => sum + item.earnedBasic, 0), [calculatedSalaries]);
  const totalAllowances = useMemo(() => calculatedSalaries.reduce((sum, item) => sum + (item.allowances || 0), 0), [calculatedSalaries]);
  const totalOt = useMemo(() => calculatedSalaries.reduce((sum, item) => sum + item.earnedOt, 0), [calculatedSalaries]);
  const totalDeductions = useMemo(() => calculatedSalaries.reduce((sum, item) => sum + item.deductions, 0), [calculatedSalaries]);
  const totalNetSalary = useMemo(() => calculatedSalaries.reduce((sum, item) => sum + item.net, 0), [calculatedSalaries]);

  const handlePostSalaryVoucher = async () => {
    if (activeCompanyId === "all") {
      toast.warning("All Companies view is READ-ONLY. Switch to a specific company to post payroll.");
      return;
    }
    if (totalNetSalary <= 0) {
      toast.error("Nothing to disburse.");
      return;
    }
    if (!creditAccount.trim()) {
      toast.error("No disbursal ledger created in Master Data. Create a Bank or Cash ledger under Master Data → Accounts → Ledgers first.");
      return;
    }

    const salaryExpenseLedger =
      classifiedLedgers.nonBankCashNames.find((n) => /salary|wage|payroll/i.test(n)) ||
      classifiedLedgers.nonBankCashNames[0] ||
      creditAccount;

    setSubmitting(true);
    try {
      // 1. Post payment voucher & salary sheet records to PostgreSQL
      const apiHeaders = { "Content-Type": "application/json", "X-Company-Id": activeCompanyId };
      const vRes = await fetch("/api/vouchers", {
        method: "POST",
        headers: apiHeaders,
        body: JSON.stringify({
          type: "payment",
          date: new Date().toISOString().split("T")[0],
          debitAccount: salaryExpenseLedger,
          creditAccount: creditAccount,
          amount: totalNetSalary,
          mode: /cash|petty/i.test(creditAccount) ? "cash" : "bank",
          referenceNo: `SAL-${date.replace("-", "")}`,
          narration: `Consolidated staff salaries disbursal for period ${date}. Total staff: ${employees.length}`
        })
      });
      if (!vRes.ok) {
        const err = await vRes.json().catch(() => ({}));
        throw new Error(err?.error || "Failed to post salary voucher to PostgreSQL");
      }
      const savedVoucher = await vRes.json().catch(() => null);

      const sheetRecords = calculatedSalaries.map(emp => ({
        employeeId: emp.id,
        employeeName: emp.employeeName,
        workedDays: Number(emp.workedDays || 0),
        overtimeHours: Number(emp.overtimeHours || 0),
        deductions: Number(emp.deductions || 0),
        netPayable: Number(emp.net || 0),
      }));
      const sRes = await fetch("/api/features/salary-sheets", {
        method: "POST",
        headers: apiHeaders,
        body: JSON.stringify({ month: date, creditAccount, records: sheetRecords }),
      });
      if (!sRes.ok) {
        const err = await sRes.json().catch(() => ({}));
        throw new Error(err?.error || "Failed to save salary sheet to PostgreSQL");
      }

      // 2. Sync local cache
      const vKey = `company_${activeCompanyId}_vouchers`;
      const existingVouchers = JSON.parse(localStorage.getItem(vKey) || "[]");
      const newVoucher = savedVoucher || {
        id: `vouch_sal_${Date.now()}`,
        voucherNo: `VCH-SAL-${Date.now().toString().slice(-5)}`,
        type: "payment",
        date: new Date().toISOString().split("T")[0],
        debitAccount: salaryExpenseLedger,
        creditAccount: creditAccount,
        amount: totalNetSalary,
        mode: /cash|petty/i.test(creditAccount) ? "cash" : "bank",
        referenceNo: `SAL-${date.replace("-", "")}`,
        narration: `Staff salaries disbursal for month ${date}. Employees: ${employees.length}`
      };
      existingVouchers.unshift(newVoucher);
      localStorage.setItem(vKey, JSON.stringify(existingVouchers));

      const savedSheets = localStorage.getItem(`company_${activeCompanyId}_payroll_salary_sheets`);
      const parsedSheets = savedSheets ? JSON.parse(savedSheets) : {};
      parsedSheets[date] = sheetData;
      localStorage.setItem(`company_${activeCompanyId}_payroll_salary_sheets`, JSON.stringify(parsedSheets));

      toast.success(`Salary Sheet & Voucher ${newVoucher.voucherNo} saved to PostgreSQL for MVR ${totalNetSalary.toLocaleString("en-US")}!`);
      if (onRefresh) await onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Failed to post payroll voucher");
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    const header = "Employee ID,Name,Role,Basic Salary,Earned Basic,Allowances,Worked Days,OT Hours,OT Pay,Deductions,Net Payable\n";
    const rows = calculatedSalaries.map(e =>
      `"${e.employeeId}","${e.employeeName}","${e.role}",${e.basicSalary},${e.earnedBasic.toFixed(2)},${e.allowances},${e.workedDays},${e.overtimeHours},${e.earnedOt.toFixed(2)},${e.deductions},${e.net.toFixed(2)}`
    ).join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `salary_sheet_${date}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(`Salary Sheet exported for ${date}!`);
  };

  return (
    <div className="space-y-5 max-w-6xl mx-auto font-mono">
      {/* Title Header Bar */}
      <div className="pl-3.5 py-1.5 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-card border border-border p-4 rounded-lg shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-foreground font-serif tracking-tight flex items-center gap-2.5">
            <DollarSign className="text-teal-500" size={24} /> Staff Salary Sheet & Wages Register
          </h1>
          <p className="text-muted-foreground text-xs mt-0.5">
            Generate monthly payroll register, calculate overtime & deductions, and post disbursal payment vouchers
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label className="text-xs font-bold text-muted-foreground uppercase">Pay Period:</label>
          <input
            type="month"
            value={date}
            onChange={e => setDate(e.target.value)}
            className="px-3.5 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums font-bold focus:outline-none focus:ring-2 focus:ring-teal-500 shadow-sm"
          />
        </div>
      </div>

      {/* Summary Financial Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-card border border-border p-3.5 rounded-lg shadow-sm">
          <span className="text-[10px] text-muted-foreground uppercase font-bold block">Total Staff</span>
          <div className="text-2xl font-extrabold text-foreground mt-0.5">{employees.length} Staff</div>
          <span className="text-[10px] text-muted-foreground">Enrolled Employees</span>
        </div>

        <div className="bg-card border border-border p-3.5 rounded-lg">
          <span className="text-xs text-muted-foreground font-medium block">Total Gross Salary</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-foreground mt-0.5">
            MVR {(totalBasic + totalAllowances + totalOt).toLocaleString("en-US", { maximumFractionDigits: 0 })}
          </div>
          <span className="text-[11px] text-muted-foreground">Basic + Allowances + OT</span>
        </div>

        <div className="bg-red-500/10 border border-red-500/30 p-3.5 rounded-lg">
          <span className="text-xs text-red-700 dark:text-red-400 font-medium block">Total Deductions</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400 mt-0.5">
            MVR {totalDeductions.toLocaleString("en-US", { maximumFractionDigits: 0 })}
          </div>
          <span className="text-[11px] text-red-700 dark:text-red-300">Leaves &amp; Advances</span>
        </div>

        <div className="bg-primary/10 border border-primary/30 p-3.5 rounded-lg">
          <span className="text-xs text-primary font-semibold block">Net Disbursal Payable</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-primary mt-0.5">
            MVR {totalNetSalary.toLocaleString("en-US", { maximumFractionDigits: 0 })}
          </div>
          <span className="text-[11px] text-primary font-medium">Consolidated Net Wages</span>
        </div>
      </div>

      {/* Disbursal Action & Filter Bar */}
      <div className="bg-card border border-border rounded-lg p-3.5 sm:p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 flex-wrap w-full md:w-auto min-w-0">
          <div className="relative w-full sm:w-60 min-w-0">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search staff in payroll..."
              className="w-full pl-8 pr-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto min-w-0">
            <label className="text-[11px] font-bold text-muted-foreground uppercase shrink-0">Disburse Via:</label>
            <Select
              value={creditAccount}
              onChange={e => setCreditAccount(e.target.value)}
              className="w-full sm:w-auto sm:max-w-[260px] flex-1 min-w-0 px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-bold focus:outline-none focus:ring-1 focus:ring-teal-500 truncate"
            >
              {disbursalLedgerOptions.length === 0 ? (
                <option value="">-- No ledgers in Master Data --</option>
              ) : (
                disbursalLedgerOptions.map((acc) => (
                  <option key={acc} value={acc}>{acc}</option>
                ))
              )}
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex-1 sm:flex-initial justify-center px-3.5 py-2 min-h-[38px] bg-secondary hover:bg-secondary/70 border border-border rounded-lg text-xs font-bold text-foreground transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Download size={14} className="shrink-0" /> Export CSV
          </button>

          <button
            type="button"
            id="btn-post-salary"
            onClick={handlePostSalaryVoucher}
            disabled={submitting}
            className="flex-1 sm:flex-initial justify-center px-4 sm:px-5 py-2 min-h-[38px] bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold uppercase transition-colors shadow-sm flex items-center gap-2 cursor-pointer"
          >
            {submitting ? <RefreshCw size={14} className="animate-spin shrink-0" /> : <CircleCheck size={14} className="shrink-0" />}
            {submitting ? "Posting Voucher..." : "Post Disbursal Voucher"}
          </button>
        </div>
      </div>

      {/* Salary Table */}
      <div className="bg-card border border-border rounded-lg shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums text-left border-collapse">
            <thead>
              <tr className="bg-secondary/40 border-b border-border text-muted-foreground uppercase text-[10px] font-bold">
                <th className="py-3 px-3">Emp ID</th>
                <th className="py-3 px-3">Employee Name</th>
                <th className="py-3 px-3 text-right">Basic Sal</th>
                <th className="py-3 px-3 text-right">Allowances</th>
                <th className="py-3 px-3 text-center">Worked Days (Max 30)</th>
                <th className="py-3 px-3 text-center">OT Hours</th>
                <th className="py-3 px-3 text-right">OT Pay</th>
                <th className="py-3 px-3 text-right font-bold text-red-500">Deductions</th>
                <th className="py-3 px-3 text-right font-extrabold text-primary">Net Payable</th>
                <th className="py-3 px-3 text-center">Slip</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-foreground">
              {filteredSalaries.map(emp => (
                <tr key={emp.id} className="hover:bg-secondary/20 transition-colors">
                  <td className="py-2.5 px-3 font-bold text-teal-600 dark:text-teal-400">{emp.employeeId}</td>
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-foreground font-sans">{emp.employeeName}</div>
                    <div className="text-[10px] text-muted-foreground">{emp.role}</div>
                  </td>
                  <td className="py-2.5 px-3 text-right">MVR {Number(emp.basicSalary || 0).toLocaleString()}</td>
                  <td className="py-2.5 px-3 text-right">MVR {Number(emp.allowances || 0).toLocaleString()}</td>
                  <td className="py-2.5 px-3 text-center">
                    <input
                      type="number"
                      max={30}
                      min={0}
                      value={emp.workedDays}
                      onChange={e => handleChange(emp.id, "workedDays", e.target.value)}
                      className="w-14 text-center border border-border rounded-lg bg-input-background text-foreground py-1 font-bold focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <input
                      type="number"
                      min={0}
                      value={emp.overtimeHours}
                      onChange={e => handleChange(emp.id, "overtimeHours", e.target.value)}
                      className="w-14 text-center border border-border rounded-lg bg-input-background text-foreground py-1 font-bold focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right text-muted-foreground">MVR {Math.round(emp.earnedOt).toLocaleString()}</td>
                  <td className="py-2.5 px-3 text-right font-bold text-red-500">
                    <input
                      type="number"
                      min={0}
                      value={emp.deductions}
                      onChange={e => handleChange(emp.id, "deductions", e.target.value)}
                      className="w-20 text-right border border-border rounded-lg bg-input-background text-foreground py-1 px-1.5 font-bold focus:outline-none focus:ring-1 focus:ring-red-500"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right font-extrabold text-primary text-sm">
                    MVR {Math.round(emp.net).toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <button
                      type="button"
                      onClick={() => setSelectedPaySlipEmp(emp)}
                      className="p-1.5 text-teal-600 hover:bg-teal-500/10 rounded-lg transition-colors"
                      title="View Pay Slip"
                    >
                      <FileText size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pay Slip Modal */}
      {selectedPaySlipEmp && (
        <div className="fixed inset-0 z-[110] bg-[#0d1410]/60 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-lg shadow-2xl max-w-md w-full p-6 space-y-4 text-foreground font-mono">
            <div className="flex justify-between items-center border-b border-border pb-3">
              <div>
                <h3 className="font-bold text-sm text-foreground">Employee Pay Slip Slip</h3>
                <span className="text-xs text-muted-foreground">Month: {date}</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPaySlipEmp(null)}
                className="p-1 text-muted-foreground hover:text-foreground"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 text-xs divide-y divide-border">
              <div className="pt-2 flex justify-between"><span>Employee Name:</span><strong>{selectedPaySlipEmp.employeeName}</strong></div>
              <div className="pt-2 flex justify-between"><span>Employee ID:</span><strong>{selectedPaySlipEmp.employeeId}</strong></div>
              <div className="pt-2 flex justify-between"><span>Role:</span><strong>{selectedPaySlipEmp.role}</strong></div>
              <div className="pt-2 flex justify-between"><span>Basic Salary:</span><span>MVR {selectedPaySlipEmp.basicSalary?.toLocaleString()}</span></div>
              <div className="pt-2 flex justify-between"><span>Worked Days (of 30):</span><span>{selectedPaySlipEmp.workedDays} days</span></div>
              <div className="pt-2 flex justify-between"><span>Earned Basic:</span><span>MVR {Math.round(selectedPaySlipEmp.earnedBasic)?.toLocaleString()}</span></div>
              <div className="pt-2 flex justify-between"><span>Allowances:</span><span>MVR {selectedPaySlipEmp.allowances?.toLocaleString()}</span></div>
              <div className="pt-2 flex justify-between"><span>Overtime Hours:</span><span>{selectedPaySlipEmp.overtimeHours} hrs (MVR {Math.round(selectedPaySlipEmp.earnedOt)})</span></div>
              <div className="pt-2 flex justify-between text-red-500 font-bold"><span>Deductions:</span><span>-MVR {selectedPaySlipEmp.deductions?.toLocaleString()}</span></div>
              <div className="pt-3 flex justify-between text-primary font-extrabold text-sm border-border">
                <span>Net Pay Disbursed:</span>
                <span>MVR {Math.round(selectedPaySlipEmp.net)?.toLocaleString()}</span>
              </div>
            </div>

            <div className="pt-3 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedPaySlipEmp(null)}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-xs font-bold"
              >
                Close Slip
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


export default SalarySheetPage;
