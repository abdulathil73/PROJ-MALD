import cron from "node-cron";
import { pool } from "../db/index.js";
import {
  buildCreditEmailHTML,
  computeCreditData,
  fmtMoney,
  formatDDMMYYYY,
  getBankDetails,
  getCompanyName,
  isEmailConfigured,
  sendEmail,
} from "./creditRecoveryMailer.js";
import { isViberConfigured, isWhatsAppConfigured, sendViber, sendWhatsApp } from "./messagingChannels.js";

export type ReminderKind = "monthly" | "before_due" | "overdue";
export type ReminderChannel = "email" | "whatsapp" | "viber";
type CreditPartner = Awaited<ReturnType<typeof computeCreditData>>[number];
type CreditEntry = CreditPartner["entries"][number];

export interface ReminderSettings {
  enabled: boolean;
  beforeDueDays: number[];
  overdueDays: number[];
  monthlyCron: string;
  dailyCron: string;
  channels: Record<ReminderChannel, boolean>;
}

function parseDays(raw: string | undefined, fallback: number[]): number[] {
  if (raw === undefined || raw.trim() === "") return fallback;
  const days = raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 365);
  return days.length ? Array.from(new Set(days)).sort((a, b) => a - b) : fallback;
}

export function getReminderSettings(): ReminderSettings {
  return {
    enabled: (process.env.CREDIT_AUTO_REMINDERS || "on").trim().toLowerCase() !== "off",
    // Days before the due date to remind (0 = on the due date itself).
    beforeDueDays: parseDays(process.env.CREDIT_REMIND_BEFORE_DAYS, [3, 0]),
    // Days after the due date to chase.
    overdueDays: parseDays(process.env.CREDIT_REMIND_OVERDUE_DAYS, [1, 7, 14, 30]),
    monthlyCron: (process.env.CREDIT_MONTHLY_CRON || "0 9 1 * *").trim(),
    dailyCron: (process.env.CREDIT_DAILY_CRON || "0 9 * * *").trim(),
    channels: { email: isEmailConfigured(), whatsapp: isWhatsAppConfigured(), viber: isViberConfigured() },
  };
}

function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Whole days from today until the due date (negative once overdue). */
function daysUntilDue(due: string, today: string): number {
  const ms = Date.parse(String(due).slice(0, 10)) - Date.parse(today);
  return Math.round(ms / 86_400_000);
}

const invLabel = (e: CreditEntry) => String(e.invoiceNo || e.id).slice(0, 24);

/** Plain-text reminder used for WhatsApp and Viber (the email uses the HTML template). */
export function buildReminderText(kind: ReminderKind, p: CreditPartner, entries: CreditEntry[]): string {
  const company = getCompanyName();
  const lines = entries.slice(0, 15).map((e) => {
    const state =
      e.overdueDays > 0
        ? `${e.overdueDays} day(s) overdue`
        : daysUntilDue(e.due, localDate()) === 0
        ? "due today"
        : `due ${formatDDMMYYYY(String(e.due).slice(0, 10))}`;
    return `• ${invLabel(e)} - ${fmtMoney(e.remainingPayable)} (${state})`;
  });
  if (entries.length > 15) lines.push(`• ...and ${entries.length - 15} more invoice(s)`);

  const intro =
    kind === "monthly"
      ? `Monthly credit statement from ${company}.`
      : kind === "before_due"
      ? `Friendly reminder from ${company}: the invoice(s) below fall due soon.`
      : `Payment reminder from ${company}: the invoice(s) below are overdue.`;

  const bank = getBankDetails();
  const bankLines = bank
    ? [
        "",
        "Pay to:",
        [bank.bankName, bank.branch].filter(Boolean).join(" - "),
        `A/C name: ${bank.accountName}`,
        `A/C no: ${bank.accountNo}`,
        bank.ifsc ? `Code: ${bank.ifsc}` : "",
      ]
    : [];

  return [
    `Dear ${p.partner},`,
    intro,
    "",
    ...lines,
    "",
    `Total outstanding: ${fmtMoney(p.totalOutstanding)}`,
    p.overdueOutstanding > 0 ? `Overdue: ${fmtMoney(p.overdueOutstanding)}` : "",
    ...bankLines,
    "",
    "Please ignore this message if payment has already been made. Thank you.",
  ]
    .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
    .join("\n")
    .trim();
}

interface PendingLogEntry {
  customer: string;
  kind: ReminderKind;
  channel: ReminderChannel;
  status: "sent" | "failed" | "skipped";
  detail: string;
  invoiceNos: string;
  key: string;
}

/** Batch-fetch all already-sent dedupe keys in a single query instead of N×C per-channel SELECTs. */
async function fetchAlreadySentKeys(keys: string[]): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const r = await pool.query(
    `SELECT dedupe_key FROM credit_reminder_log WHERE status = 'sent' AND dedupe_key = ANY($1::text[])`,
    [keys]
  );
  return new Set(r.rows.map((row: any) => String(row.dedupe_key)));
}

/** Batch-insert reminder log rows in a single multi-row query instead of N×C individual INSERTs. */
async function flushLogAttempts(logs: PendingLogEntry[]): Promise<void> {
  if (logs.length === 0) return;
  try {
    const CHUNK_SIZE = 200;
    for (let start = 0; start < logs.length; start += CHUNK_SIZE) {
      const chunk = logs.slice(start, start + CHUNK_SIZE);
      const values: any[] = [];
      const placeholders = chunk.map((entry, idx) => {
        const base = idx * 7;
        values.push(
          entry.customer,
          entry.kind,
          entry.channel,
          entry.status,
          entry.detail.slice(0, 500),
          entry.invoiceNos.slice(0, 500),
          entry.key
        );
        return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7})`;
      });
      await pool.query(
        `INSERT INTO credit_reminder_log (customer_name, kind, channel, status, detail, invoice_nos, dedupe_key)
         VALUES ${placeholders.join(", ")} ON CONFLICT DO NOTHING`,
        values
      );
    }
  } catch (err: any) {
    console.error("[REMINDER] Could not write reminder log batch:", err.message);
  }
}

export interface ReminderRunResult {
  kind: ReminderKind | "daily";
  dryRun: boolean;
  sent: number;
  failed: number;
  skipped: number;
  planned: { customer: string; kind: ReminderKind; invoices: string[] }[];
}

function configuredChannels(): ReminderChannel[] {
  const out: ReminderChannel[] = [];
  if (isEmailConfigured()) out.push("email");
  if (isWhatsAppConfigured()) out.push("whatsapp");
  if (isViberConfigured()) out.push("viber");
  return out;
}

/** Send one reminder (all configured channels) for one customer using pre-fetched dedupe set & batched log buffer. */
async function deliver(
  p: CreditPartner,
  kind: ReminderKind,
  entries: CreditEntry[],
  periodKey: string,
  tally: { sent: number; failed: number; skipped: number },
  sentKeys: Set<string>,
  pendingLogs: PendingLogEntry[]
) {
  const customer: any = p.customer || {};
  const invoiceNos = entries.map(invLabel).join(", ");
  const idsKey = entries.map((e) => e.id).sort().join(",");
  const text = buildReminderText(kind, p, entries);
  const month = new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  const channels: { channel: ReminderChannel; configured: boolean; run: () => Promise<{ ok: boolean; detail: string }> }[] = [
    {
      channel: "email",
      configured: isEmailConfigured(),
      run: async () => {
        const to = String(customer.email || "").trim();
        if (!to) return { ok: false, detail: "No email address on file." };
        const subject =
          kind === "monthly"
            ? `Monthly Credit Statement - ${month} | ${getCompanyName()}`
            : kind === "before_due"
            ? `Payment Reminder - invoice due soon | ${getCompanyName()}`
            : `Overdue Payment Notice | ${getCompanyName()}`;
        try {
          await sendEmail(
            to,
            subject,
            buildCreditEmailHTML({
              customerName: p.partner,
              entries,
              totalOutstanding: p.totalOutstanding,
              overdueOutstanding: p.overdueOutstanding,
              isMonthly: kind === "monthly",
              kind,
            })
          );
          return { ok: true, detail: `Email sent to ${to}` };
        } catch (err: any) {
          return { ok: false, detail: err.message };
        }
      },
    },
    { channel: "whatsapp", configured: isWhatsAppConfigured(), run: () => sendWhatsApp(customer.phone, p.partner, text) },
    { channel: "viber", configured: isViberConfigured(), run: () => sendViber({ phone: customer.phone, viberId: customer.viberId }, text) },
  ];

  for (const c of channels) {
    if (!c.configured) continue; // channel not set up: not an error, just not used
    const key = `${p.partner}|${kind}|${c.channel}|${periodKey}|${idsKey}`;
    if (sentKeys.has(key)) {
      tally.skipped++;
      continue;
    }
    const r = await c.run();
    // A customer with no address for this channel is "skipped"; a real API/SMTP error is "failed".
    const missingContact = !r.ok && /^No (valid phone|email|Viber)/.test(r.detail);
    const status = r.ok ? "sent" : missingContact ? "skipped" : "failed";
    if (status === "sent") sentKeys.add(key);
    pendingLogs.push({ customer: p.partner, kind, channel: c.channel, status, detail: r.detail, invoiceNos, key });
    tally[status]++;
    console.log(`[REMINDER] ${kind} / ${c.channel} / ${p.partner}: ${status} - ${r.detail}`);
  }
}

/** Monthly statement: every customer with an open balance gets the full list. */
export async function runMonthlyReminders(opts: { dryRun?: boolean } = {}): Promise<ReminderRunResult> {
  const tally = { sent: 0, failed: 0, skipped: 0 };
  const planned: ReminderRunResult["planned"] = [];
  const period = localDate().slice(0, 7); // YYYY-MM
  const partners = (await computeCreditData()).filter((p) => p.entries.length > 0);

  for (const p of partners) {
    planned.push({ customer: p.partner, kind: "monthly", invoices: p.entries.map(invLabel) });
  }

  if (!opts.dryRun && partners.length > 0) {
    const activeChannels = configuredChannels();
    const allKeys: string[] = [];
    for (const p of partners) {
      const idsKey = p.entries.map((e) => e.id).sort().join(",");
      for (const ch of activeChannels) {
        allKeys.push(`${p.partner}|monthly|${ch}|${period}|${idsKey}`);
      }
    }
    const sentKeys = await fetchAlreadySentKeys(allKeys);
    const pendingLogs: PendingLogEntry[] = [];
    try {
      for (const p of partners) {
        await deliver(p, "monthly", p.entries, period, tally, sentKeys, pendingLogs);
      }
    } finally {
      await flushLogAttempts(pendingLogs);
    }
  }
  return { kind: "monthly", dryRun: Boolean(opts.dryRun), ...tally, planned };
}

/** Daily check: invoices hitting a "before due" or "overdue" milestone today get a reminder. */
export async function runDailyReminders(opts: { dryRun?: boolean } = {}): Promise<ReminderRunResult> {
  const settings = getReminderSettings();
  const today = localDate();
  const tally = { sent: 0, failed: 0, skipped: 0 };
  const planned: ReminderRunResult["planned"] = [];
  const tasks: Array<{ partner: CreditPartner; kind: ReminderKind; list: CreditEntry[] }> = [];

  for (const p of await computeCreditData()) {
    const before: CreditEntry[] = [];
    const over: CreditEntry[] = [];
    for (const e of p.entries) {
      const d = daysUntilDue(e.due, today);
      if (d >= 0 && settings.beforeDueDays.includes(d)) before.push(e);
      else if (d < 0 && settings.overdueDays.includes(-d)) over.push(e);
    }
    for (const [kind, list] of [["before_due", before], ["overdue", over]] as const) {
      if (!list.length) continue;
      planned.push({ customer: p.partner, kind, invoices: list.map(invLabel) });
      tasks.push({ partner: p, kind, list });
    }
  }

  if (!opts.dryRun && tasks.length > 0) {
    const activeChannels = configuredChannels();
    const allKeys: string[] = [];
    for (const t of tasks) {
      const idsKey = t.list.map((e) => e.id).sort().join(",");
      for (const ch of activeChannels) {
        allKeys.push(`${t.partner.partner}|${t.kind}|${ch}|${today}|${idsKey}`);
      }
    }
    const sentKeys = await fetchAlreadySentKeys(allKeys);
    const pendingLogs: PendingLogEntry[] = [];
    try {
      for (const t of tasks) {
        await deliver(t.partner, t.kind, t.list, today, tally, sentKeys, pendingLogs);
      }
    } finally {
      await flushLogAttempts(pendingLogs);
    }
  }
  return { kind: "daily", dryRun: Boolean(opts.dryRun), ...tally, planned };
}

export interface ReminderLogRow {
  id: number;
  customer_name: string;
  kind: ReminderKind;
  channel: ReminderChannel;
  status: "sent" | "failed" | "skipped";
  detail: string;
  invoice_nos: string;
  created_at: string;
}

export async function getReminderLog(limit = 100): Promise<ReminderLogRow[]> {
  const r = await pool.query(
    `SELECT id, customer_name, kind, channel, status, detail, invoice_nos, created_at
     FROM credit_reminder_log ORDER BY created_at DESC, id DESC LIMIT $1`,
    [Math.min(Math.max(limit, 1), 500)]
  );
  return r.rows;
}

let started = false;

/** Register the monthly and daily jobs. Safe to call once at startup. */
export function scheduleCreditReminders() {
  if (started) return;
  started = true;
  const s = getReminderSettings();
  if (!s.enabled) {
    console.log("[CRON] Credit auto reminders are OFF (CREDIT_AUTO_REMINDERS=off).");
    return;
  }
  const safe = (label: string, fn: () => Promise<ReminderRunResult>) => async () => {
    try {
      const r = await fn();
      console.log(`[CRON] ${label} done. sent=${r.sent} failed=${r.failed} skipped=${r.skipped}`);
    } catch (err: any) {
      console.error(`[CRON] ${label} crashed:`, err.message);
    }
  };
  if (cron.validate(s.monthlyCron)) cron.schedule(s.monthlyCron, safe("Monthly statement", () => runMonthlyReminders()));
  else console.error(`[CRON] Invalid CREDIT_MONTHLY_CRON "${s.monthlyCron}" - monthly job not scheduled.`);
  if (cron.validate(s.dailyCron)) cron.schedule(s.dailyCron, safe("Daily reminders", () => runDailyReminders()));
  else console.error(`[CRON] Invalid CREDIT_DAILY_CRON "${s.dailyCron}" - daily job not scheduled.`);
  const on = (Object.keys(s.channels) as ReminderChannel[]).filter((c) => s.channels[c]);
  console.log(
    `[CRON] Credit reminders scheduled. Monthly "${s.monthlyCron}", daily "${s.dailyCron}"; before due: ${s.beforeDueDays.join(",")}d, overdue: ${s.overdueDays.join(",")}d; channels: ${on.join(", ") || "none configured"}.`
  );
}
