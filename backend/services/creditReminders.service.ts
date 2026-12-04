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

async function alreadySent(key: string): Promise<boolean> {
  const r = await pool.query(`SELECT 1 FROM credit_reminder_log WHERE dedupe_key = $1 AND status = 'sent' LIMIT 1`, [key]);
  return (r.rowCount || 0) > 0;
}

async function logAttempt(
  customer: string,
  kind: ReminderKind,
  channel: ReminderChannel,
  status: "sent" | "failed" | "skipped",
  detail: string,
  invoiceNos: string,
  key: string
) {
  try {
    await pool.query(
      `INSERT INTO credit_reminder_log (customer_name, kind, channel, status, detail, invoice_nos, dedupe_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
      [customer, kind, channel, status, detail.slice(0, 500), invoiceNos.slice(0, 500), key]
    );
  } catch (err: any) {
    console.error("[REMINDER] Could not write reminder log:", err.message);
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

/** Send one reminder (all configured channels) for one customer. Returns per-channel outcomes. */
async function deliver(
  p: CreditPartner,
  kind: ReminderKind,
  entries: CreditEntry[],
  periodKey: string,
  tally: { sent: number; failed: number; skipped: number }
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
    { channel: "viber", configured: isViberConfigured(), run: () => sendViber(customer.viberId, text) },
  ];

  for (const c of channels) {
    if (!c.configured) continue; // channel not set up: not an error, just not used
    const key = `${p.partner}|${kind}|${c.channel}|${periodKey}|${idsKey}`;
    if (await alreadySent(key)) {
      tally.skipped++;
      continue;
    }
    const r = await c.run();
    // A customer with no address for this channel is "skipped"; a real API/SMTP error is "failed".
    const missingContact = !r.ok && /^No (valid phone|email|Viber)/.test(r.detail);
    const status = r.ok ? "sent" : missingContact ? "skipped" : "failed";
    await logAttempt(p.partner, kind, c.channel, status, r.detail, invoiceNos, key);
    tally[status]++;
    console.log(`[REMINDER] ${kind} / ${c.channel} / ${p.partner}: ${status} - ${r.detail}`);
  }
}

/** Monthly statement: every customer with an open balance gets the full list. */
export async function runMonthlyReminders(opts: { dryRun?: boolean } = {}): Promise<ReminderRunResult> {
  const tally = { sent: 0, failed: 0, skipped: 0 };
  const planned: ReminderRunResult["planned"] = [];
  const period = localDate().slice(0, 7); // YYYY-MM
  for (const p of await computeCreditData()) {
    if (!p.entries.length) continue;
    planned.push({ customer: p.partner, kind: "monthly", invoices: p.entries.map(invLabel) });
    if (!opts.dryRun) await deliver(p, "monthly", p.entries, period, tally);
  }
  return { kind: "monthly", dryRun: Boolean(opts.dryRun), ...tally, planned };
}

/** Daily check: invoices hitting a "before due" or "overdue" milestone today get a reminder. */
export async function runDailyReminders(opts: { dryRun?: boolean } = {}): Promise<ReminderRunResult> {
  const settings = getReminderSettings();
  const today = localDate();
  const tally = { sent: 0, failed: 0, skipped: 0 };
  const planned: ReminderRunResult["planned"] = [];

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
      if (!opts.dryRun) await deliver(p, kind, list, today, tally);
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
