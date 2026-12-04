import dotenv from "dotenv";
import nodemailer from "nodemailer";
import cron from "node-cron";
import { Database } from "../db/index.js";

dotenv.config();

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD,
  },
});

/** Company and bank details come from .env so nothing business-specific is hardcoded here. */
export function getCompanyName(): string {
  return (process.env.COMPANY_NAME || "RJ Group of Companies").trim();
}
function getCurrencyCode(): string {
  return (process.env.CURRENCY_CODE || "MVR").trim().toUpperCase();
}
export interface BankDetails {
  bankName: string;
  branch: string;
  accountName: string;
  accountNo: string;
  ifsc: string;
}
/** Returns null unless an account number is configured, so no wrong/placeholder bank data is ever sent. */
export function getBankDetails(): BankDetails | null {
  const accountNo = (process.env.BANK_ACCOUNT_NO || "").trim();
  if (!accountNo) return null;
  return {
    bankName: (process.env.BANK_NAME || "").trim(),
    branch: (process.env.BANK_BRANCH || "").trim(),
    accountName: (process.env.BANK_ACCOUNT_NAME || getCompanyName()).trim(),
    accountNo,
    ifsc: (process.env.BANK_IFSC || "").trim(),
  };
}

const escapeHtml = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

/** Today's date (YYYY-MM-DD) in the server's local timezone, not UTC. */
function localToday(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function mailFrom(): string {
  return `"${getCompanyName()}" <${process.env.GMAIL_USER}>`;
}

// Verify SMTP connection at startup
transporter.verify((error) => {
  if (error) {
    console.error("[MAIL] SMTP transporter error:", error.message);
  } else {
    console.log("[MAIL] Gmail SMTP transporter is ready to send emails.");
  }
});

const formatDDMMYYYY = (dStr: string) => {
  if (!dStr) return "N/A";
  const parts = dStr.split("-");
  if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
  return dStr;
};

const fmtMoney = (val: number) =>
  `${getCurrencyCode()} ${(val || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** Build a beautiful HTML email for credit recovery */
export function buildCreditEmailHTML(opts: {
  customerName: string;
  entries: {
    invoiceNo?: string;
    id: string;
    date: string;
    due: string;
    overdueDays: number;
    isOverdue: boolean;
    grandTotal: number;
    remainingPayable?: number;
  }[];
  totalOutstanding: number;
  overdueOutstanding: number;
  isMonthly: boolean;
}) {
  const { customerName, entries, totalOutstanding, overdueOutstanding, isMonthly } = opts;

  const bank = getBankDetails();
  const bankRow = (label: string, value: string, mono = false) =>
    value
      ? `<tr><td style="font-size:12px;color:#15803d;padding:2px 0;width:150px">${label}:</td><td style="font-size:12px;color:#166534;font-weight:${mono ? 700 : 600}${mono ? ";font-family:monospace" : ""}">${escapeHtml(value)}</td></tr>`
      : "";
  const bankBlock = bank
    ? `<tr>
          <td style="padding:24px 32px">
            <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:10px;padding:18px">
              <h4 style="margin:0 0 10px;color:#166534;font-size:12px;text-transform:uppercase;letter-spacing:1px;font-weight:700">Remittance Bank Details</h4>
              <table cellpadding="0" cellspacing="0">
                ${bankRow("Bank Name", [bank.bankName, bank.branch].filter(Boolean).join(" - "))}
                ${bankRow("Account Name", bank.accountName)}
                ${bankRow("Account No", bank.accountNo, true)}
                ${bankRow("IFSC / Code", bank.ifsc, true)}
              </table>
            </div>
          </td>
        </tr>`
    : "";

  const rows = entries
    .map(
      (e, i) => `
      <tr style="background:${i % 2 === 0 ? "#f8fafc" : "#ffffff"}">
        <td style="padding:10px 14px;font-family:monospace;font-size:13px;color:#1e293b;border-bottom:1px solid #e2e8f0">${escapeHtml(e.invoiceNo || e.id.slice(0, 8))}</td>
        <td style="padding:10px 14px;font-size:12px;color:#64748b;border-bottom:1px solid #e2e8f0">${formatDDMMYYYY(e.date)}</td>
        <td style="padding:10px 14px;font-size:12px;color:#1e293b;font-weight:600;border-bottom:1px solid #e2e8f0">${formatDDMMYYYY(e.due)}</td>
        <td style="padding:10px 14px;text-align:center;border-bottom:1px solid #e2e8f0">
          ${
            e.overdueDays > 0
              ? `<span style="background:#fef2f2;color:#dc2626;border:1px solid #fca5a5;padding:3px 8px;border-radius:4px;font-size:11px;font-weight:700">${e.overdueDays} Days Past Due</span>`
              : `<span style="color:#16a34a;font-size:11px;font-weight:600">On Schedule</span>`
          }
        </td>
        <td style="padding:10px 14px;text-align:right;font-weight:700;font-family:monospace;font-size:13px;color:#1e293b;border-bottom:1px solid #e2e8f0">${fmtMoney(e.remainingPayable ?? e.grandTotal)}</td>
      </tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Credit Recovery Notice</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:'Segoe UI',Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 0">
    <tr><td align="center">
      <table width="620" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.10)">
        
        <!-- Header -->
        <tr>
          <td style="background:linear-gradient(135deg,#b91c1c 0%,#7f1d1d 100%);padding:28px 32px">
            <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:800;letter-spacing:-0.5px">${escapeHtml(getCompanyName())}</h1>
            <p style="margin:4px 0 0;color:#fca5a5;font-size:12px;text-transform:uppercase;letter-spacing:1.5px;font-weight:600">
              ${isMonthly ? "Monthly Credit Statement — Automated Notice" : "Overdue Payment Recovery Notice"}
            </p>
            <p style="margin:6px 0 0;color:#fecaca;font-size:11px">Date: ${formatDDMMYYYY(new Date().toISOString().split("T")[0])}</p>
          </td>
        </tr>

        <!-- Greeting -->
        <tr>
          <td style="padding:28px 32px 0">
            <p style="margin:0;font-size:15px;color:#1e293b">Dear <strong>${escapeHtml(customerName)}</strong>,</p>
            <p style="margin:12px 0 0;font-size:13px;color:#475569;line-height:1.6">
              ${
                isMonthly
                  ? `This is your <strong>automated monthly credit statement</strong> from <strong>${escapeHtml(getCompanyName())}</strong> as of <strong>${new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</strong>. Please review your outstanding and overdue balances listed below.`
                  : `This is a <strong>payment recovery notice</strong> from <strong>${escapeHtml(getCompanyName())}</strong>. Our records indicate the following overdue invoices on your account. We kindly request prompt settlement to maintain your credit standing.`
              }
            </p>
          </td>
        </tr>

        <!-- Summary KPIs -->
        <tr>
          <td style="padding:20px 32px">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td width="48%" style="background:#fef2f2;border:1px solid #fca5a5;border-radius:10px;padding:16px;text-align:center">
                  <div style="font-size:11px;color:#dc2626;text-transform:uppercase;letter-spacing:1px;font-weight:700">Overdue Amount</div>
                  <div style="font-size:22px;font-weight:800;color:#b91c1c;font-family:monospace;margin-top:4px">${fmtMoney(overdueOutstanding)}</div>
                </td>
                <td width="4%"></td>
                <td width="48%" style="background:#fff7ed;border:1px solid #fdba74;border-radius:10px;padding:16px;text-align:center">
                  <div style="font-size:11px;color:#ea580c;text-transform:uppercase;letter-spacing:1px;font-weight:700">Total Outstanding</div>
                  <div style="font-size:22px;font-weight:800;color:#c2410c;font-family:monospace;margin-top:4px">${fmtMoney(totalOutstanding)}</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Invoice Table -->
        <tr>
          <td style="padding:0 32px">
            <h3 style="margin:0 0 12px;font-size:13px;text-transform:uppercase;letter-spacing:1.5px;color:#64748b;font-weight:700">Invoice Details</h3>
            <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden">
              <thead>
                <tr style="background:#1e293b">
                  <th style="padding:11px 14px;text-align:left;font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;font-weight:700">Invoice No</th>
                  <th style="padding:11px 14px;text-align:left;font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;font-weight:700">Bill Date</th>
                  <th style="padding:11px 14px;text-align:left;font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;font-weight:700">Due Date</th>
                  <th style="padding:11px 14px;text-align:center;font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;font-weight:700">Status</th>
                  <th style="padding:11px 14px;text-align:right;font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;font-weight:700">Amount</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </td>
        </tr>

        ${bankBlock}

        <!-- Footer -->
        <tr>
          <td style="padding:20px 32px 28px;border-top:1px solid #f1f5f9">
            <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center">
              Kindly process payment at your earliest convenience and reply to this email with your payment reference.<br/>
              <strong style="color:#64748b">${escapeHtml(getCompanyName())}</strong> | This is an automated notice.
            </p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/** Compute credit data from entries + customers (same logic as frontend) */
export async function computeCreditData() {
  const [entries, customers] = await Promise.all([
    Database.getEntries(),
    Database.getCustomers(),
  ]);
  const today = localToday();

  const creditEntries = entries
    .filter((e) => {
      if (e.type !== "out" || e.paymentType !== "credit") return false;
      // Debit notes are not customer invoices
      const invNum = String(e.invoiceNo || e.id || "").toUpperCase();
      if (invNum.startsWith("DN") || invNum.includes("DN-") || (e as any).isDebitNote || (e as any).docType === "DN") return false;
      return true;
    })
    .map((e) => {
      // Never invent tax: fall back to subtotal, then quantity x rate.
      const grandTotal = e.grandTotal || e.subTotal || (e.quantity || 0) * (e.pricePerUnit || 0);
      const paidAmount = Number((e as any).paidAmount || 0);
      const remainingPayable = Math.max(0, grandTotal - paidAmount);
      const due = e.dueDate || e.date;
      const diffMs = new Date(today).getTime() - new Date(due).getTime();
      const overdueDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
      const isOverdue = overdueDays > 0;
      return { ...e, grandTotal, paidAmount, remainingPayable, due, overdueDays: Math.max(0, overdueDays), isOverdue };
    })
    // Skip invoices that are already settled
    .filter((e) => e.remainingPayable > 0.01 && !(e as any).isPaid);

  const map: Record<
    string,
    {
      partner: string;
      customer?: (typeof customers)[0];
      totalOutstanding: number;
      overdueOutstanding: number;
      invoicesCount: number;
      entries: typeof creditEntries;
    }
  > = {};

  creditEntries.forEach((e) => {
    const pName = e.partner;
    if (!map[pName]) {
      const custObj = customers.find(
        (c) => c.name.toLowerCase() === pName.toLowerCase()
      );
      map[pName] = {
        partner: pName,
        customer: custObj,
        totalOutstanding: 0,
        overdueOutstanding: 0,
        invoicesCount: 0,
        entries: [],
      };
    }
    map[pName].totalOutstanding += e.remainingPayable;
    if (e.isOverdue) map[pName].overdueOutstanding += e.remainingPayable;
    map[pName].invoicesCount += 1;
    map[pName].entries.push(e);
  });

  return Object.values(map);
}

/** Send overdue-only email to one customer (1-Click button) */
export async function sendOverdueMailToCustomer(
  customerId: string
): Promise<{ success: boolean; message: string; email?: string }> {
  const customers = await Database.getCustomers();
  const customer = customers.find((c) => c.id === customerId);

  if (!customer) return { success: false, message: "Customer not found." };

  const email = (customer as any).email?.trim();
  if (!email) {
    return {
      success: false,
      message: `No email address on file for "${customer.name}". Please update the customer profile.`,
    };
  }

  const creditData = await computeCreditData();
  const partnerData = creditData.find(
    (p) => p.partner.toLowerCase() === customer.name.toLowerCase()
  );

  if (!partnerData || partnerData.entries.length === 0) {
    return {
      success: false,
      message: `No credit entries found for "${customer.name}".`,
    };
  }

  // Only overdue entries for 1-click button
  const overdueEntries = partnerData.entries.filter((e) => e.isOverdue);
  if (overdueEntries.length === 0) {
    return {
      success: false,
      message: `No overdue invoices found for "${customer.name}". All payments are on schedule.`,
    };
  }

  const html = buildCreditEmailHTML({
    customerName: customer.name,
    entries: overdueEntries,
    totalOutstanding: partnerData.totalOutstanding,
    overdueOutstanding: partnerData.overdueOutstanding,
    isMonthly: false,
  });

  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    return {
      success: false,
      message: "GMAIL_USER / GMAIL_APP_PASSWORD are not set in .env. Falling back to Web Gmail Compose.",
      email,
    };
  }

  try {
    await transporter.sendMail({
      from: mailFrom(),
      to: email,
      subject: `⚠️ Overdue Payment Notice — ${customer.name} | ${getCompanyName()}`,
      html,
    });

    console.log(`[MAIL] Overdue notice sent to ${customer.name} <${email}>`);
    return { success: true, message: `Overdue notice sent to ${email}`, email };
  } catch (err: any) {
    console.error(`[MAIL] SMTP Send Error:`, err.message);
    return {
      success: false,
      message: err.message,
      email,
    };
  }
}

/** Monthly auto-send: send due + overdue list to ALL customers with email */
export async function sendMonthlyStatementToAll(): Promise<{
  sent: number;
  skipped: number;
  errors: string[];
}> {
  console.log("[CRON] Starting monthly credit statement email broadcast...");
  const creditData = await computeCreditData();
  let sent = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const partnerData of creditData) {
    const email = partnerData.customer
      ? (partnerData.customer as any).email?.trim()
      : "";

    if (!email) {
      console.log(`[CRON] Skipping "${partnerData.partner}" — no email on file.`);
      skipped++;
      continue;
    }

    if (partnerData.entries.length === 0) {
      skipped++;
      continue;
    }

    try {
      const html = buildCreditEmailHTML({
        customerName: partnerData.partner,
        entries: partnerData.entries,
        totalOutstanding: partnerData.totalOutstanding,
        overdueOutstanding: partnerData.overdueOutstanding,
        isMonthly: true,
      });

      await transporter.sendMail({
        from: mailFrom(),
        to: email,
        subject: `📋 Monthly Credit Statement — ${new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric" })} | ${getCompanyName()}`,
        html,
      });

      console.log(`[CRON] Monthly statement sent to "${partnerData.partner}" <${email}>`);
      sent++;
    } catch (err: any) {
      console.error(`[CRON] Failed to send to "${partnerData.partner}": ${err.message}`);
      errors.push(`${partnerData.partner}: ${err.message}`);
    }
  }

  console.log(`[CRON] Monthly broadcast complete. Sent: ${sent}, Skipped: ${skipped}, Errors: ${errors.length}`);
  return { sent, skipped, errors };
}

/** Start monthly cron scheduler (fires at 09:00 AM on the 1st of every month). */
export function startCreditRecoveryCron() {
  cron.schedule("0 9 1 * *", async () => {
    console.log(`[CRON] Monthly credit email trigger fired at ${new Date().toISOString()}`);
    await sendMonthlyStatementToAll();
  });
  console.log("[CRON] Monthly credit email scheduler started — will fire on 1st of every month at 09:00 AM.");
}
