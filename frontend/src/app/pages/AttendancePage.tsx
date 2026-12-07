import { useState, useEffect, useMemo } from "react";
import {
  Bar
} from "recharts";
import {
  Search, Check, Calendar, User, Download, Filter, CheckCircle2
} from "lucide-react";
import { toast } from "sonner";
import type { UserItem } from "./MasterConsoleView";
import {
  DEFAULT_EMPLOYEES
} from "../utils/appUtils";

// ─── Attendance Page ────────────────────────────────────────────────────────
function AttendancePage({ activeCompanyId = "fb_evening" }: { activeCompanyId?: string }) {
  const [date, setDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [employees, setEmployees] = useState<UserItem[]>([]);
  const [attendance, setAttendance] = useState<Record<string, "Present" | "Absent" | "Half Day" | "Paid Leave">>({});
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [searchFilter, setSearchFilter] = useState("");

  // Load employees from PostgreSQL (/api/users) and attendance from PostgreSQL (/api/features/attendance)
  useEffect(() => {
    let cancelled = false;
    const loadFromDb = async () => {
      const headers = { "X-Company-Id": activeCompanyId };
      let parsedUsers: UserItem[] = [];
      let dayAttendance: Record<string, any> = {};

      try {
        const [uRes, aRes] = await Promise.all([
          fetch("/api/users", { headers }).catch(() => null),
          fetch(`/api/features/attendance?date=${encodeURIComponent(date)}`, { headers }).catch(() => null),
        ]);
        if (uRes && uRes.ok) {
          const uRows = await uRes.json().catch(() => []);
          if (Array.isArray(uRows)) parsedUsers = uRows;
        }
        if (aRes && aRes.ok) {
          const aRows = await aRes.json().catch(() => []);
          if (Array.isArray(aRows)) {
            aRows.forEach((r: any) => {
              if (r?.employeeId) dayAttendance[r.employeeId] = { status: r.status || "Present", remark: r.remark || "" };
            });
          }
        }
      } catch (err) {
        console.warn("Attendance DB load error:", err);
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

      if (Object.keys(dayAttendance).length === 0) {
        const savedAttendance = localStorage.getItem(`company_${activeCompanyId}_payroll_attendance`);
        const parsedAttendance = savedAttendance ? JSON.parse(savedAttendance) : {};
        dayAttendance = parsedAttendance[date] || {};
      }

      const initialAtt: Record<string, "Present" | "Absent" | "Half Day" | "Paid Leave"> = {};
      const initialRem: Record<string, string> = {};

      parsedUsers.forEach((emp: UserItem) => {
        const rec = dayAttendance[emp.id] || (emp.employeeId ? dayAttendance[emp.employeeId] : undefined);
        if (typeof rec === "object" && rec) {
          initialAtt[emp.id] = (rec.status || "Present") as any;
          initialRem[emp.id] = rec.remark || "";
        } else {
          initialAtt[emp.id] = (rec || "Present") as any;
          initialRem[emp.id] = "";
        }
      });
      setAttendance(initialAtt);
      setRemarks(initialRem);
    };

    void loadFromDb();
    return () => { cancelled = true; };
  }, [date, activeCompanyId]);

  const handleStatusChange = (empId: string, status: "Present" | "Absent" | "Half Day" | "Paid Leave") => {
    setAttendance(prev => ({
      ...prev,
      [empId]: status
    }));
  };

  const handleRemarkChange = (empId: string, text: string) => {
    setRemarks(prev => ({
      ...prev,
      [empId]: text
    }));
  };

  const handleMarkAllPresent = () => {
    const updated: Record<string, "Present" | "Absent" | "Half Day" | "Paid Leave"> = {};
    employees.forEach(e => { updated[e.id] = "Present"; });
    setAttendance(updated);
    toast.success("All employees marked as Present for today!");
  };

  const handleSave = async () => {
    if (activeCompanyId === "all") {
      toast.error("Switch to a specific company branch to save attendance.");
      return;
    }
    const records = employees.map(emp => ({
      employeeId: emp.id,
      employeeName: emp.employeeName,
      status: attendance[emp.id] || "Present",
      remark: remarks[emp.id] || "",
    }));

    try {
      const res = await fetch("/api/features/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify({ date, records }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(`Failed to save attendance to database: ${err?.error || res.statusText}`);
        return;
      }
    } catch (err: any) {
      toast.error(`Failed to save attendance: ${err?.message || "Network error"}`);
      return;
    }

    const savedAttendance = localStorage.getItem(`company_${activeCompanyId}_payroll_attendance`);
    const parsedAttendance = savedAttendance ? JSON.parse(savedAttendance) : {};
    const dayRecord: Record<string, { status: string; remark: string }> = {};
    employees.forEach(emp => {
      dayRecord[emp.id] = {
        status: attendance[emp.id] || "Present",
        remark: remarks[emp.id] || ""
      };
    });
    parsedAttendance[date] = dayRecord;
    localStorage.setItem(`company_${activeCompanyId}_payroll_attendance`, JSON.stringify(parsedAttendance));
    toast.success(`Attendance Ledger for ${new Date(date).toLocaleDateString("en-GB", { dateStyle: "long" })} saved to PostgreSQL!`);
  };

  const handleExportCsv = () => {
    const header = "Employee ID,Employee Name,Role,Attendance Status,Remarks\n";
    const rows = employees.map(e => {
      const status = attendance[e.id] || "Present";
      const rem = (remarks[e.id] || "").replace(/,/g, " ");
      return `"${e.employeeId}","${e.employeeName}","${e.role}","${status}","${rem}"`;
    }).join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `attendance_ledger_${date}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(`Attendance Ledger exported for ${date}!`);
  };

  const stats = useMemo(() => {
    let present = 0, absent = 0, half = 0, leave = 0;
    Object.values(attendance).forEach(status => {
      if (status === "Present") present++;
      else if (status === "Absent") absent++;
      else if (status === "Half Day") half++;
      else if (status === "Paid Leave") leave++;
    });
    const total = employees.length;
    const rate = total > 0 ? Math.round(((present + half * 0.5) / total) * 100) : 100;
    return { total, present, absent, half, leave, rate };
  }, [attendance, employees]);

  const filteredEmployees = useMemo(() => {
    if (!searchFilter.trim()) return employees;
    const q = searchFilter.toLowerCase().trim();
    return employees.filter(e =>
      (e.employeeName || "").toLowerCase().includes(q) ||
      (e.employeeId || "").toLowerCase().includes(q) ||
      (e.role || "").toLowerCase().includes(q)
    );
  }, [employees, searchFilter]);

  const todayStr = useMemo(() => new Date().toISOString().split("T")[0], []);
  const yesterdayStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toISOString().split("T")[0];
  }, []);

  return (
    <div className="space-y-5 max-w-6xl mx-auto font-mono">
      {/* Title Header Bar */}
      <div className="border-l-4 border-l-emerald-500 pl-3.5 py-1.5 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-card border border-border p-4 rounded-2xl shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-foreground font-serif tracking-tight flex items-center gap-2.5">
            <Calendar className="text-emerald-500" size={24} /> Staff Attendance Register & Ledger
          </h1>
          <p className="text-muted-foreground text-xs mt-0.5">
            Daily employee attendance logging, duty presence, half-day leaves, and staff muster ledger
          </p>
        </div>

        {/* Date Selector & Quick Buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setDate(todayStr)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
              date === todayStr ? "bg-emerald-600 text-white shadow" : "bg-secondary text-foreground hover:bg-secondary/70 border border-border"
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setDate(yesterdayStr)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
              date === yesterdayStr ? "bg-emerald-600 text-white shadow" : "bg-secondary text-foreground hover:bg-secondary/70 border border-border"
            }`}
          >
            Yesterday
          </button>
          <input
            type="date"
            value={date}
            onChange={e => setDate(e.target.value)}
            className="px-3 py-1.5 border border-border rounded-xl bg-input-background text-foreground text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
      </div>

      {/* Stats Cockpit Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-card border border-border p-3.5 rounded-xl text-center shadow-sm">
          <span className="text-[10px] text-muted-foreground block uppercase font-mono font-bold tracking-wider">Total Staff</span>
          <span className="text-2xl font-extrabold font-mono text-foreground mt-0.5 block">{stats.total}</span>
          <span className="text-[10px] text-muted-foreground">Active Employees</span>
        </div>

        <div className="bg-emerald-500/10 border border-emerald-500/30 p-3.5 rounded-xl text-center shadow-sm">
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 block uppercase font-mono font-bold tracking-wider">Present</span>
          <span className="text-2xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 block">{stats.present}</span>
          <span className="text-[10px] text-emerald-600/80">Full Day On-Duty</span>
        </div>

        <div className="bg-red-500/10 border border-red-500/30 p-3.5 rounded-xl text-center shadow-sm">
          <span className="text-[10px] text-red-600 dark:text-red-400 block uppercase font-mono font-bold tracking-wider">Absent</span>
          <span className="text-2xl font-extrabold font-mono text-red-600 dark:text-red-400 mt-0.5 block">{stats.absent}</span>
          <span className="text-[10px] text-red-600/80">Unapproved Leave</span>
        </div>

        <div className="bg-blue-500/10 border border-blue-500/30 p-3.5 rounded-xl text-center shadow-sm">
          <span className="text-[10px] text-blue-600 dark:text-blue-400 block uppercase font-mono font-bold tracking-wider">Half Day</span>
          <span className="text-2xl font-extrabold font-mono text-blue-600 dark:text-blue-400 mt-0.5 block">{stats.half}</span>
          <span className="text-[10px] text-blue-600/80">0.5 Day Duty</span>
        </div>

        <div className="bg-amber-500/10 border border-amber-500/30 p-3.5 rounded-xl text-center shadow-sm">
          <span className="text-[10px] text-amber-600 dark:text-amber-400 block uppercase font-mono font-bold tracking-wider">Paid Leave</span>
          <span className="text-2xl font-extrabold font-mono text-amber-600 dark:text-amber-400 mt-0.5 block">{stats.leave}</span>
          <span className="text-[10px] text-amber-600/80">Approved Off</span>
        </div>

        <div className="bg-purple-500/10 border border-purple-500/30 p-3.5 rounded-xl text-center shadow-sm">
          <span className="text-[10px] text-purple-600 dark:text-purple-400 block uppercase font-mono font-bold tracking-wider">Attendance Rate</span>
          <span className="text-2xl font-extrabold font-mono text-purple-600 dark:text-purple-400 mt-0.5 block">{stats.rate}%</span>
          <span className="text-[10px] text-purple-600/80">Daily Muster Rate</span>
        </div>
      </div>

      {/* Main Ledger Table Card */}
      <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden space-y-3 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-foreground text-xs uppercase tracking-wider flex items-center gap-2">
              <User size={15} className="text-emerald-500" /> Employee Daily Attendance Roster
            </h3>
            <span className="text-xs text-muted-foreground">({filteredEmployees.length} of {employees.length} Staff)</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-2.5 text-muted-foreground" />
              <input
                type="text"
                value={searchFilter}
                onChange={e => setSearchFilter(e.target.value)}
                placeholder="Filter staff by name or role..."
                className="pl-8 pr-3 py-1.5 border border-border rounded-xl bg-input-background text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500 w-52 sm:w-64"
              />
            </div>
            <button
              type="button"
              onClick={handleMarkAllPresent}
              className="px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5"
            >
              <Check size={14} /> Mark All Present
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-1.5 bg-secondary hover:bg-secondary/70 border border-border rounded-xl text-xs font-bold text-foreground transition-all flex items-center gap-1.5"
            >
              <Download size={14} /> Export CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-border rounded-xl">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-secondary/40 border-b border-border text-muted-foreground uppercase text-[10px] font-bold">
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-3">Emp ID</th>
                <th className="py-3 px-3">Employee Name</th>
                <th className="py-3 px-3">Designation / Role</th>
                <th className="py-3 px-3 text-center">Duty Status</th>
                <th className="py-3 px-3">Audit Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-foreground">
              {filteredEmployees.map((emp, idx) => (
                <tr key={emp.id} className="hover:bg-secondary/20 transition-colors">
                  <td className="py-3 px-4 text-center font-bold text-muted-foreground">{idx + 1}</td>
                  <td className="py-3 px-3 font-mono font-bold text-emerald-600 dark:text-emerald-400">{emp.employeeId}</td>
                  <td className="py-3 px-3 font-bold text-foreground">
                    <div>{emp.employeeName}</div>
                    <div className="text-[10px] text-muted-foreground font-normal">{emp.responsibility || "Staff"}</div>
                  </td>
                  <td className="py-3 px-3">
                    <span className="px-2 py-0.5 bg-secondary border border-border rounded text-[11px] font-bold">
                      {emp.role}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-center">
                    <div className="flex justify-center gap-1">
                      {(["Present", "Absent", "Half Day", "Paid Leave"] as const).map(status => {
                        const active = attendance[emp.id] === status;
                        let btnClass = "px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all ";
                        if (active) {
                          if (status === "Present") btnClass += "bg-emerald-600 text-white shadow ring-2 ring-emerald-400";
                          else if (status === "Absent") btnClass += "bg-red-600 text-white shadow ring-2 ring-red-400";
                          else if (status === "Half Day") btnClass += "bg-blue-600 text-white shadow ring-2 ring-blue-400";
                          else btnClass += "bg-amber-500 text-white shadow ring-2 ring-amber-300";
                        } else {
                          btnClass += "bg-secondary/40 hover:bg-secondary text-muted-foreground hover:text-foreground";
                        }
                        return (
                          <button
                            key={status}
                            type="button"
                            onClick={() => handleStatusChange(emp.id, status)}
                            className={btnClass}
                          >
                            {status}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <input
                      type="text"
                      placeholder="e.g. On-site audit, sick leave..."
                      value={remarks[emp.id] || ""}
                      onChange={e => handleRemarkChange(emp.id, e.target.value)}
                      className="w-full px-2.5 py-1 border border-border rounded-lg bg-input-background text-foreground text-[11px] focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Footer with Save Action */}
        <div className="bg-secondary/20 border border-border p-4 rounded-xl flex flex-col sm:flex-row items-center justify-between gap-3 pt-3">
          <div className="text-xs text-muted-foreground">
            Current Date: <strong className="text-foreground">{date}</strong> • Present: <strong className="text-emerald-600">{stats.present}</strong> • Absent: <strong className="text-red-500">{stats.absent}</strong>
          </div>
          <button
            type="button"
            id="btn-save-attendance"
            onClick={handleSave}
            className="w-full sm:w-auto px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-md uppercase tracking-wider transition-all flex items-center justify-center gap-2"
          >
            <CheckCircle2 size={16} /> Save Attendance Ledger [Ctrl + S]
          </button>
        </div>
      </div>
    </div>
  );
}


export default AttendancePage;
