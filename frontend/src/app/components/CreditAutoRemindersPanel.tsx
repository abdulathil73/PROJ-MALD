import { useCallback, useEffect, useState } from "react";
import { BellRing, Mail, MessageCircle, Send, RefreshCw, Eye } from "lucide-react";
import { toast } from "sonner";
import { formatDateTimeDDMMYYYY } from "../utils/appUtils";

type Kind = "monthly" | "before_due" | "overdue";
type Channel = "email" | "whatsapp" | "viber";

interface ReminderSettings {
  enabled: boolean;
  beforeDueDays: number[];
  overdueDays: number[];
  monthlyCron: string;
  dailyCron: string;
  channels: Record<Channel, boolean>;
}
interface LogRow {
  id: number;
  customer_name: string;
  kind: Kind;
  channel: Channel;
  status: "sent" | "failed" | "skipped";
  detail: string;
  invoice_nos: string;
  created_at: string;
}

const KIND_LABEL: Record<Kind, string> = { monthly: "Monthly", before_due: "Before due", overdue: "Overdue" };
const CHANNEL_META: Record<Channel, { label: string; hint: string; icon: typeof Mail }> = {
  email: { label: "Email", hint: "Set GMAIL_USER and GMAIL_APP_PASSWORD", icon: Mail },
  whatsapp: { label: "Direct Chat", hint: "Configure messaging token and phone number ID", icon: MessageCircle },
  viber: { label: "Viber", hint: "Set INFOBIP_BASE_URL, INFOBIP_API_KEY and VIBER_SENDER", icon: Send },
};
const STATUS_STYLE: Record<LogRow["status"], string> = {
  sent: "bg-emerald-500/10 text-emerald-600 border-emerald-500/30",
  failed: "bg-red-500/10 text-red-600 border-red-500/30",
  skipped: "bg-amber-500/10 text-amber-600 border-amber-500/30",
};

/** Turn a simple cron ("0 9 1 * *") into words; unusual schedules are shown as-is. */
function cronToText(cron: string): string {
  const m = cron.trim().split(/\s+/);
  if (m.length !== 5) return cron;
  const [min, hr, dom, mon, dow] = m;
  const isNum = (v: string) => /^[0-9]+$/.test(v);
  if (!isNum(min) || !isNum(hr) || mon !== "*" || dow !== "*") return cron;
  const h = Number(hr), mi = Number(min);
  const time = `${h % 12 || 12}:${String(mi).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  if (dom === "*") return `every day at ${time}`;
  if (isNum(dom)) {
    const n = Number(dom), suf = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
    return `on the ${n}${suf} of every month at ${time}`;
  }
  return cron;
}

const daysText = (days: number[], word: string) => {
  const parts = days.map((d) => (d === 0 ? "on the due date" : `${d} day${d === 1 ? "" : "s"} ${word} the due date`));
  return parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0] || "";
};

const list = (days: number[], zero = "on the due date") =>
  days.map((d) => (d === 0 ? zero : `${d}d`)).join(", ");

/** Shows the automatic reminder schedule, connected channels and recent send history. */
export default function CreditAutoRemindersPanel() {
  const [settings, setSettings] = useState<ReminderSettings | null>(null);
  const [log, setLog] = useState<LogRow[]>([]);
  const [error, setError] = useState("");
  const [showLog, setShowLog] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/credit-recovery/reminders/status");
      const d = await res.json().catch(() => null);
      if (!res.ok || !d) {
        const msg = String(d?.message || `HTTP ${res.status}`);
        throw new Error(/ECONNREFUSED|ENOTFOUND|timeout/i.test(msg) ? "the database is not reachable. Start PostgreSQL and restart the backend" : msg);
      }
      setSettings(d.settings);
      setLog(d.log || []);
      setError("");
    } catch (e: any) {
      setError(e?.message || "Could not load reminder status");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const preview = async (kind: "daily" | "monthly") => {
    setBusy(true);
    try {
      const res = await fetch("/api/credit-recovery/reminders/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, dryRun: true }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok || !d) throw new Error(d?.message || `HTTP ${res.status}`);
      const names = Array.from(new Set((d.planned as { customer: string }[]).map((p) => p.customer)));
      toast.info(
        names.length
          ? `${kind === "daily" ? "Today" : "Monthly run"}: ${names.length} customer(s) would be contacted — ${names.slice(0, 5).join(", ")}${names.length > 5 ? "…" : ""}`
          : kind === "daily"
          ? "No reminders are due today."
          : "No customers with open credit balances."
      );
    } catch (e: any) {
      toast.error(`Preview failed: ${e?.message}`);
    } finally {
      setBusy(false);
    }
  };

  if (error && !settings) {
    return (
      <div className="text-xs tabular-nums text-muted-foreground border border-border rounded-lg px-4 py-3">
        Auto-reminder status unavailable ({error}).
      </div>
    );
  }
  if (!settings) return null;

  const anyChannel = Object.values(settings.channels).some(Boolean);
  const active = settings.enabled && anyChannel;

  return (
    <div className="bg-card border border-border rounded-lg shadow-sm p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BellRing size={18} className={active ? "text-emerald-500" : "text-muted-foreground"} />
          <h2 className="text-sm font-bold font-mono">Automatic Reminders</h2>
          <span
            className={`text-[10px] tabular-nums font-bold px-2 py-0.5 rounded-full border ${
              active ? "bg-primary/10 text-primary border-primary/25" : "bg-red-500/10 text-red-600 border-red-500/30"
            }`}
          >
            {!settings.enabled ? "OFF" : anyChannel ? "ACTIVE" : "NO CHANNEL SET UP"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => preview("daily")}
            className="px-3 py-1.5 text-[11px] tabular-nums font-bold border border-border rounded-lg hover:bg-muted flex items-center gap-1.5 disabled:opacity-60"
          >
            <Eye size={13} /> Preview today
          </button>
          <button
            type="button"
            onClick={load}
            className="px-2.5 py-1.5 text-[11px] tabular-nums border border-border rounded-lg hover:bg-muted"
            aria-label="Refresh reminder status"
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      <div className="grid gap-2 md:grid-cols-3 text-[11px] tabular-nums text-muted-foreground">
        <div className="border border-border rounded-lg px-3 py-2">
          <b className="text-foreground">Start of the month</b>
          <br />Full statement to every customer with a balance, {cronToText(settings.monthlyCron)}.
        </div>
        <div className="border border-border rounded-lg px-3 py-2">
          <b className="text-foreground">Before the due date</b>
          <br />Reminder {daysText(settings.beforeDueDays.filter((d) => d > 0), "before")}{settings.beforeDueDays.includes(0) ? (settings.beforeDueDays.some((d) => d > 0) ? " and on the due date" : "On the due date") : ""}. Checked {cronToText(settings.dailyCron)}.
        </div>
        <div className="border border-border rounded-lg px-3 py-2">
          <b className="text-foreground">After the due date</b>
          <br />Overdue notice {settings.overdueDays.join(", ")} days after the due date.
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {(Object.keys(CHANNEL_META) as Channel[]).map((c) => {
          const Icon = CHANNEL_META[c].icon;
          const on = settings.channels[c];
          return (
            <span
              key={c}
              title={on ? "Connected" : CHANNEL_META[c].hint}
              className={`inline-flex items-center gap-1.5 text-[11px] tabular-nums font-bold px-2.5 py-1 rounded-lg border ${
                on ? "bg-primary/10 text-primary border-primary/25" : "bg-muted text-muted-foreground border-border"
              }`}
            >
              <Icon size={12} /> {CHANNEL_META[c].label}: {on ? "connected" : "not set up"}
            </span>
          );
        })}
      </div>

      <div>
        <button
          type="button"
          onClick={() => setShowLog((v) => !v)}
          className="text-[11px] tabular-nums font-bold text-primary hover:underline"
        >
          {showLog ? "Hide" : "Show"} send history ({log.length})
        </button>
        {showLog && (
          <div className="mt-2 overflow-x-auto border border-border rounded-lg">
            <table className="w-full text-[11px] tabular-nums">
              <thead className="bg-muted/60 text-muted-foreground">
                <tr>
                  {["When", "Customer", "Type", "Channel", "Status", "Detail"].map((h) => (
                    <th key={h} className="text-left px-2.5 py-1.5 font-bold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {log.length === 0 && (
                  <tr><td colSpan={6} className="px-2.5 py-3 text-muted-foreground">Dispatch history is empty. Run a reminder pass or trigger a manual notice to log delivery status.</td></tr>
                )}
                {log.slice(0, 50).map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="px-2.5 py-1.5 whitespace-nowrap">{formatDateTimeDDMMYYYY(r.created_at)}</td>
                    <td className="px-2.5 py-1.5">{r.customer_name}</td>
                    <td className="px-2.5 py-1.5">{KIND_LABEL[r.kind]}</td>
                    <td className="px-2.5 py-1.5 capitalize">{r.channel}</td>
                    <td className="px-2.5 py-1.5">
                      <span className={`px-1.5 py-0.5 rounded border font-bold ${STATUS_STYLE[r.status]}`}>{r.status}</span>
                    </td>
                    <td className="px-2.5 py-1.5 text-muted-foreground max-w-[320px] truncate" title={r.detail}>{r.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
