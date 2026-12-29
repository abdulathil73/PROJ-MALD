import { useState, useEffect, useMemo } from "react";
import { Camera, Search, RefreshCw, Keyboard, Download, Filter, ShieldAlert, MessageSquare, Send, Copy, Activity, Mail } from "lucide-react";
import { toast } from "sonner";
import CreditAutoRemindersPanel from "../components/CreditAutoRemindersPanel";
import DeliveryPhotoViewerModal from "../components/DeliveryPhotoViewerModal";
import { getEntryDeliveryPhotos, type EntryPhotoAttachment } from "../utils/deliveryPhotoUtils";
import type { Customer, StockEntry } from "../types";
import {
  PRECONFIGURED_COMPANIES, fmt, formatDDMMYYYY
} from "../utils/appUtils";
import { getEntryCreditPaidAmount, getNormalizedEntryPayments } from "../utils/splitPaymentUtils";
import { getFirstCreatedLedgerName } from "../utils/masterLedgers";
import {
  buildViberDirectUrl,
  copyTextReliably,
  isMobileSharePreferred,
  openViberProtocol,
  resolveCustomerViberPhone,
  triggerPdfBlobDownload,
  uploadAndTryNativeViberPdf,
  uploadPdfForViberLink,
} from "../utils/viberDirect";

// ─── Credit Recovery & Reminders Cockpit ─────────────────────────────────────

interface BankDetails { bankName: string; branch: string; accountName: string; accountNo: string; ifsc: string }
interface RecoverySettings { companyName?: string; bank: BankDetails | null }

/** Today's date (YYYY-MM-DD) in the user's local timezone, not UTC. */
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const money = (val: number) => `MVR ${(val || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const ddmmyyyy = (dStr: string) => {
  if (!dStr) return "N/A";
  const parts = dStr.split("-");
  return parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : dStr;
};

/** Remittance lines from server settings. Empty when no bank account is configured (nothing is invented). */
function bankLines(bank: BankDetails | null | undefined, companyName: string): string[] {
  if (!bank || !bank.accountNo) return [];
  return [
    `Account Name: ${bank.accountName || companyName}`,
    bank.bankName ? `Bank: ${[bank.bankName, bank.branch].filter(Boolean).join(", ")}` : "",
    `A/C No: ${bank.accountNo}${bank.ifsc ? ` | IFSC: ${bank.ifsc}` : ""}`,
  ].filter(Boolean);
}

type ReminderKind = "plain" | "whatsapp" | "viber";

/** Single source for every reminder text (Gmail, WhatsApp, Viber, clipboard). Uses the REMAINING balance. */
function buildReminderMessage(
  kind: ReminderKind,
  p: { partner: string; totalOutstanding: number; invoicesCount: number; entries: { invoiceNo?: string; id: string; due: string; remainingPayable: number }[] },
  companyName: string,
  bank: BankDetails | null | undefined
): string {
  const invList = p.entries
    .map(e => `• Inv #${e.invoiceNo || e.id.slice(0, 6)}: ${money(e.remainingPayable)} (Due: ${ddmmyyyy(e.due)})`)
    .join("\n");
  const bold = (t: string) => (kind === "plain" ? t : `*${t}*`);
  const bank_ = bankLines(bank, companyName);
  const bankBlock = bank_.length ? `\n\n${bold("Bank Details for Remittance:")}\n${bank_.join("\n")}` : "";
  const title = kind === "viber" ? `${bold("CREDIT RECOVERY NOTICE")}\n\n${bold(companyName)}\n` : kind === "whatsapp" ? `${bold(`${companyName} - Credit Payment Notice`)}\n\n` : "";
  return `${title}Dear ${bold(p.partner)},\n\nThis is a payment statement reminder${kind === "plain" ? ` from ${companyName}` : ""} regarding your outstanding credit balance of ${bold(money(p.totalOutstanding))} across ${p.invoicesCount} active invoice(s):\n\n${invList}${bankBlock}\n\nKindly process payment at your earliest convenience. If you have already paid, please share the payment reference and ignore this reminder.\n\nThank you${kind === "plain" ? `,\n${companyName}` : "!"}`;
}

function CreditRecoveryPage({
  entries = [],
  customers = [],
  onViewInvoice,
  activeCompanyId,
  onCreditPayment,
}: {
  entries?: StockEntry[];
  customers?: Customer[];
  onViewInvoice?: (inv: StockEntry) => void;
  activeCompanyId?: string;
  onCreditPayment?: (entryId: string, amount: number) => void;
}) {
  const [search, setSearch] = useState("");
  const [copiedPartner, setCopiedPartner] = useState<string | null>(null);
  const [sendingMail, setSendingMail] = useState<string | null>(null);
  const [paymentAmounts, setPaymentAmounts] = useState<Record<string, string>>({});
  const [settings, setSettings] = useState<RecoverySettings | null>(null);
  const [broadcasting, setBroadcasting] = useState(false);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [photoViewerState, setPhotoViewerState] = useState<{ photos: EntryPhotoAttachment[]; title?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/credit-recovery/settings")
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!cancelled && d) setSettings(d); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const currentCompany = useMemo(() => {
    const cId = activeCompanyId || localStorage.getItem("active_company_id") || "fb_evening";
    if (cId === "all") {
      return {
        name: "All Companies Combined Enterprise",
        code: "ALL",
        address: "All Branch Outlets & Godowns",
        phone: "+960 300 0000",
      };
    }
    const found = PRECONFIGURED_COMPANIES.find(c => c && c.id === cId);
    return found || PRECONFIGURED_COMPANIES[0];
  }, [activeCompanyId]);

  const companyName = currentCompany?.name || "F&B Evening Store Pvt Ltd";

  const fmt = money;
  const formatDDMMYYYY = ddmmyyyy;
  const bank = settings?.bank ?? null;

  // Filter credit entries that are sales (type === "out"), paymentType === "credit" (or split with credit), and ONLY Invoice Bills (No Debit Notes)
  const creditEntries = useMemo(() => {
    const today = localToday();
    return entries
      .filter(e => {
        const hasCreditPortion =
          e.paymentType === "credit" ||
          getNormalizedEntryPayments(e).some(p => p.method === "credit" && p.amount > 0);
        if (e.type !== "out" || !hasCreditPortion) return false;
        const invNum = (e.invoiceNo || e.id || "").toUpperCase();
        // Exclude Debit Notes (DN, DN-INV, etc.)
        if (invNum.startsWith("DN") || invNum.includes("DN-") || (e as any).isDebitNote || (e as any).docType === "DN") {
          return false;
        }
        const grandTotal = e.grandTotal || e.subTotal || (e.quantity || 0) * (e.pricePerUnit || 0);
        const paidAmount = getEntryCreditPaidAmount(e);
        const remainingPayable = Math.max(0, grandTotal - paidAmount);
        if (remainingPayable <= 0.01 || (e as any).isPaid) {
          return false;
        }
        return true;
      })
      .map(e => {
        const grandTotal = e.grandTotal || e.subTotal || (e.quantity || 0) * (e.pricePerUnit || 0);
        const paidAmount = getEntryCreditPaidAmount(e);
        const remainingPayable = Math.max(0, grandTotal - paidAmount);
        const due = e.dueDate || e.date;
        const diffMs = new Date(today).getTime() - new Date(due).getTime();
        const overdueDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
        const isOverdue = overdueDays > 0;

        let riskLevel: "high" | "medium" | "low" = "low";
        if (overdueDays > 30) riskLevel = "high";
        else if (overdueDays > 0) riskLevel = "medium";

        return {
          ...e,
          grandTotal,
          paidAmount,
          remainingPayable,
          due,
          overdueDays: Math.max(0, overdueDays),
          isOverdue,
          riskLevel,
        };
      });
  }, [entries]);

  // Aggregate by Customer Partner
  const partnerSummaries = useMemo(() => {
    const map: Record<string, {
      partner: string;
      customer?: Customer;
      totalOutstanding: number;
      overdueOutstanding: number;
      invoicesCount: number;
      oldestDue: string;
      maxOverdueDays: number;
      entries: typeof creditEntries;
    }> = {};

    creditEntries.forEach(e => {
      const pName = e.partner;
      if (!map[pName]) {
        const custObj = customers.find(c => c.name.toLowerCase() === pName.toLowerCase());
        map[pName] = {
          partner: pName,
          customer: custObj,
          totalOutstanding: 0,
          overdueOutstanding: 0,
          invoicesCount: 0,
          oldestDue: e.due,
          maxOverdueDays: e.overdueDays,
          entries: [],
        };
      }
      map[pName].totalOutstanding += e.remainingPayable;
      if (e.isOverdue) {
        map[pName].overdueOutstanding += e.remainingPayable;
      }
      map[pName].invoicesCount += 1;
      map[pName].entries.push(e);
      if (e.overdueDays > map[pName].maxOverdueDays) {
        map[pName].maxOverdueDays = e.overdueDays;
      }
      if (new Date(e.due) < new Date(map[pName].oldestDue)) {
        map[pName].oldestDue = e.due;
      }
    });

    return Object.values(map).sort((a, b) => b.overdueOutstanding - a.overdueOutstanding);
  }, [creditEntries, customers]);

  const handleRecordPayment = async (entry: typeof creditEntries[0], isFull = false) => {
    if (activeCompanyId === "all") {
      toast.error("Read-Only Mode: Credit payments are disabled in All Companies combined view.");
      return;
    }
    const rawVal = isFull ? entry.remainingPayable : parseFloat(paymentAmounts[entry.id] || "0");
    if (!rawVal || isNaN(rawVal) || rawVal <= 0) {
      toast.error("Please enter a valid payment amount greater than 0.");
      return;
    }
    const payAmt = Math.min(rawVal, entry.remainingPayable);
    const ref = entry.invoiceNo || entry.id;

    const debitLedger = getFirstCreatedLedgerName(activeCompanyId, "cash") || getFirstCreatedLedgerName(activeCompanyId, "any");
    if (!debitLedger) {
      toast.error("No Cash or Bank ledger created in Master Data. Create one under Master Data → Accounts → Ledgers first.");
      return;
    }

    // Save on the server first (receipt voucher + invoice paidAmount) so the ledger and reminder emails stay correct.
    setRecordingId(entry.id);
    try {
      const res = await fetch("/api/vouchers", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Company-Id": activeCompanyId },
        body: JSON.stringify({
          type: "receipt",
          date: localToday(),
          debitAccount: debitLedger,
          creditAccount: entry.partner,
          amount: payAmt,
          mode: "cash",
          referenceNo: ref,
          narration: `Credit recovery receipt against Invoice ${ref}`,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        toast.error(`Payment was NOT saved: ${err?.error || res.statusText || "server error"}`);
        return;
      }
    } catch (err: any) {
      toast.error(`Payment was NOT saved (server unreachable): ${err?.message || "network error"}`);
      return;
    } finally {
      setRecordingId(null);
    }

    if (onCreditPayment) {
      onCreditPayment(entry.id, payAmt);
    }
    setPaymentAmounts(prev => ({ ...prev, [entry.id]: "" }));
    const newRemaining = Math.max(0, entry.remainingPayable - payAmt);
    if (newRemaining <= 0.01) {
      toast.success(`Invoice #${entry.invoiceNo || entry.id.slice(0, 8)} fully paid & settled!`);
    } else {
      toast.success(`Recorded payment of ${money(payAmt)} for Invoice #${entry.invoiceNo || entry.id.slice(0, 8)}. Remaining payable: ${money(newRemaining)}`);
    }
  };

  const filteredPartners = partnerSummaries.filter(p => p.partner.toLowerCase().includes(search.toLowerCase()));

  const totalCreditBalance = partnerSummaries.reduce((s, p) => s + p.totalOutstanding, 0);
  const totalOverdueBalance = partnerSummaries.reduce((s, p) => s + p.overdueOutstanding, 0);
  const overdueCustomersCount = partnerSummaries.filter(p => p.overdueOutstanding > 0).length;
  const highRiskCount = partnerSummaries.filter(p => p.maxOverdueDays > 30).length;

  // Make sure the server knows this customer (older browser-only customers), so it can email them.
  const ensureCustomerOnServer = async (c: Customer) => {
    const init = { headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) };
    let res = await fetch(`/api/customers/${encodeURIComponent(c.id)}`, { method: "PUT", ...init });
    if (!res.ok) res = await fetch("/api/customers", { method: "POST", ...init });
    return res.ok;
  };

  // 1-Click email: the server sends it directly (SMTP). Never opens Gmail; errors are shown on screen.
  const sendServerMail = async (p: typeof partnerSummaries[0]): Promise<boolean> => {
    const customer = p.customer;
    const email = (customer as any)?.email?.trim();
    if (!customer?.id) {
      toast.error(`"${p.partner}" is not in the customer list. Add the customer with an email address in Master > Customer.`);
      return false;
    }
    if (!email) {
      toast.error(`No email address on file for ${p.partner}. Please add the email in Master > Customer.`);
      return false;
    }

    const keyId = customer.id;
    setSendingMail(keyId);
    toast.loading(`Sending email to ${email}...`, { id: `mail-${keyId}` });
    try {
      const post = () => fetch(`/api/credit-recovery/send-mail/${encodeURIComponent(keyId)}`, { method: "POST" });
      let res = await post();
      let data = await res.json().catch(() => null);
      // Customer exists only in this browser: save it to the server once, then retry.
      if (!res.ok && /customer not found/i.test(String(data?.message || ""))) {
        if (await ensureCustomerOnServer(customer)) {
          res = await post();
          data = await res.json().catch(() => null);
        }
      }
      if (res.ok && data?.success) {
        toast.success(data.message || `Email sent to ${data.email || email}!`, { id: `mail-${keyId}` });
        return true;
      }
      toast.error(`Email not sent: ${data?.message || res.statusText || "unknown error"}`, { id: `mail-${keyId}`, duration: 8000 });
      return false;
    } catch (err: any) {
      toast.error(`Email not sent: server unreachable (${err?.message || "network error"}).`, { id: `mail-${keyId}`, duration: 8000 });
      return false;
    } finally {
      setSendingMail(null);
    }
  };

  const handleSendMail = async (p: typeof partnerSummaries[0]) => {
    await sendServerMail(p);
  };

  // One customer, one click: WhatsApp + Viber + Gmail tabs (opened inside the click so browsers allow them).
  const handleSendAllReminders = (p: typeof partnerSummaries[0]) => {
    const rawWa = p.customer?.whatsappNumber || p.customer?.phone || "";
    const waDigits = rawWa.replace(/[^0-9]/g, "");
    const viberResolved = resolveCustomerViberPhone(p.customer);
    const phone = viberResolved.phone || (waDigits ? `+${waDigits}` : "");
    const email = p.customer?.email ? p.customer.email.trim() : "";

    if (!phone && !email) {
      toast.error(`Cannot send reminder for "${p.partner}": Both phone number and email address are missing in Customer Master! Please update contact details.`);
      return;
    }

    const msg = buildReminderMessage("whatsapp", p, companyName, bank);
    const viberMsg = buildReminderMessage("viber", p, companyName, bank);
    const dispatched: string[] = [];

    if (waDigits) {
      window.open(`https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`, "_blank");
      dispatched.push("Direct Chat");
    }
    if (viberResolved.phone) {
      const viberUrl = buildViberDirectUrl(viberResolved.phone, viberMsg);
      setTimeout(() => openViberProtocol(viberUrl), 300);
      dispatched.push("Viber");
    }
    if (email) {
      // Sent by the server in the background; no Gmail tab is opened.
      void sendServerMail(p);
      dispatched.push(`Email (${email})`);
    }

    void copyTextReliably(viberMsg);
    setCopiedPartner(p.partner + "_all");

    if (!phone) toast.info(`Phone number missing for ${p.partner}. Reminder opened for email (${email}) only.`);
    else if (!email) toast.info(`Email address missing for ${p.partner}. Reminder opened for phone (${phone}) via Direct Chat & Viber.`);

    toast.success(phone ? `Reminder started for ${p.partner}: [${dispatched.join(" + ")}]. Email is sent automatically; press Enter in the opened chat windows.` : `Reminder started for ${p.partner}: [${dispatched.join(" + ")}].`);
  };

  // Broadcast: send the overdue email through the server for every overdue customer (no popup tabs).
  const handleBroadcast = async () => {
    const targets = partnerSummaries.filter(p => p.overdueOutstanding > 0);
    if (targets.length === 0) {
      toast.info("No overdue customer accounts found to remind.");
      return;
    }
    const withEmail = targets.filter(p => p.customer?.id && (p.customer as any)?.email?.trim());
    const noEmail = targets.length - withEmail.length;
    if (withEmail.length === 0) {
      toast.error("None of the overdue customers has an email address on file.");
      return;
    }
    if (!window.confirm(`Send overdue payment emails to ${withEmail.length} customer(s)?${noEmail ? `\n${noEmail} overdue customer(s) have no email and will be skipped.` : ""}`)) return;

    setBroadcasting(true);
    let sent = 0;
    const failed: string[] = [];
    const stale: string[] = [];
    for (const p of withEmail) {
      try {
        const res = await fetch(`/api/credit-recovery/send-mail/${p.customer!.id}`, { method: "POST" });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.success) sent++;
        else if (/not found|no credit entries/i.test(String(data?.message || ""))) stale.push(p.partner);
        else failed.push(`${p.partner}: ${data?.message || res.statusText}`);
      } catch (err: any) {
        failed.push(`${p.partner}: ${err?.message || "network error"}`);
      }
    }
    setBroadcasting(false);
    const notes = [
      noEmail ? `${noEmail} skipped (no email)` : "",
      stale.length ? `${stale.length} skipped (not on the server - old browser data: ${stale.join(", ")})` : "",
    ].filter(Boolean).join("; ");
    if (failed.length === 0) toast.success(`Emails sent to ${sent} customer(s).${notes ? " " + notes + "." : ""}`);
    else toast.error(`Sent ${sent}, failed ${failed.length}. First error: ${failed[0]}${notes ? " (" + notes + ")" : ""}`);
  };

  const copyReminder = (p: typeof partnerSummaries[0], kind: ReminderKind, key: string, label: string) => {
    navigator.clipboard?.writeText?.(buildReminderMessage(kind, p, companyName, bank)).catch(() => {});
    setCopiedPartner(p.partner + key);
    toast.success(`${label} reminder copied for ${p.partner}!`);
    setTimeout(() => setCopiedPartner(null), 3000);
  };

  const buildDemandNoticePdfDoc = async (p: typeof partnerSummaries[0]) => {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });

    // Header Banner
    const compRgb = currentCompany?.rgb || [16, 185, 129];
    doc.setFillColor(compRgb[0], compRgb[1], compRgb[2]);
    doc.rect(0, 0, 210, 24, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text(companyName.toUpperCase(), 14, 11);

    doc.setFontSize(8.5);
    doc.setFont("helvetica", "normal");
    doc.text("OFFICIAL CREDIT RECOVERY & PAYMENT DEMAND NOTICE", 14, 17);

    doc.setFontSize(7.5);
    doc.text(`Date: ${formatDDMMYYYY(localToday())}`, 196, 11, { align: "right" });

    // Customer info
    let y = 34;
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text(`To: ${p.partner}`, 14, y);
    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    if (p.customer?.address) doc.text(p.customer.address, 14, y + 5);
    if (p.customer?.phone) doc.text(`Phone: ${p.customer.phone}`, 14, y + 9);
    if (p.customer?.gstNo) doc.text(`GSTIN: ${p.customer.gstNo}`, 14, y + 13);

    y += 22;
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.text("SUBJECT: DEMAND FOR PAYMENT OF OVERDUE CREDIT BALANCE", 14, y);

    y += 8;
    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    const textLines = doc.splitTextToSize(
      `This is a formal statement notice from ${companyName} regarding your account ledger. As of ${formatDDMMYYYY(localToday())}, your account reflects an outstanding credit balance of MVR ${p.totalOutstanding.toLocaleString("en-US", { maximumFractionDigits: 2 })}, of which MVR ${p.overdueOutstanding.toLocaleString("en-US", { maximumFractionDigits: 2 })} is past due.`,
      182
    );
    doc.text(textLines, 14, y);

    y += textLines.length * 4 + 6;

    // Table of Overdue Invoices
    doc.setFillColor(15, 23, 42);
    doc.rect(14, y, 182, 7, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.text("Invoice No", 17, y + 4.5);
    doc.text("Billing Date", 50, y + 4.5);
    doc.text("Due Date", 85, y + 4.5);
    doc.text("Overdue Days", 125, y + 4.5);
    doc.text("Amount Due (MVR)", 193, y + 4.5, { align: "right" });

    y += 7;
    doc.setTextColor(30, 41, 59);
    doc.setFont("helvetica", "normal");

    p.entries.forEach((e, idx) => {
      if (idx % 2 === 0) {
        doc.setFillColor(248, 250, 252);
        doc.rect(14, y, 182, 6, "F");
      }
      doc.text(e.invoiceNo || e.id.slice(0, 8), 17, y + 4);
      doc.text(formatDDMMYYYY(e.date), 50, y + 4);
      doc.text(formatDDMMYYYY(e.due), 85, y + 4);
      doc.text(`${e.overdueDays} Days`, 125, y + 4);
      doc.setFont("helvetica", "bold");
      doc.text(`MVR ${e.remainingPayable.toLocaleString("en-US", { maximumFractionDigits: 2 })}`, 193, y + 4, { align: "right" });
      doc.setFont("helvetica", "normal");
      y += 6;
    });

    y += 10;
    doc.setFont("helvetica", "bold");
    doc.text(`TOTAL AMOUNT REMITTABLE: MVR ${p.totalOutstanding.toLocaleString("en-US", { maximumFractionDigits: 2 })}`, 193, y, { align: "right" });

    const pdfBank = bankLines(bank, companyName);
    if (pdfBank.length > 0) {
      y += 12;
      doc.setFontSize(8);
      doc.setFont("helvetica", "bold");
      doc.text("REMITTANCE INSTRUCTIONS:", 14, y);
      doc.setFont("helvetica", "normal");
      pdfBank.forEach((line, i) => doc.text(line, 14, y + 5 + i * 4));
    }

    return doc;
  };

  const handleOpenWhatsApp = (p: typeof partnerSummaries[0]) => {
    const rawWa = p.customer?.whatsappNumber || p.customer?.phone || "";
    const phone = rawWa.replace(/[^0-9]/g, "");
    const msg = buildReminderMessage("whatsapp", p, companyName, bank);
    window.open(phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
  };

  const handleOpenViber = async (p: typeof partnerSummaries[0]) => {
    const { phone } = resolveCustomerViberPhone(p.customer);
    const baseMsg = buildReminderMessage("viber", p, companyName, bank);
    const fileName = `Demand_Notice_${p.partner.replace(/\s+/g, "_")}.pdf`;
    let pdfUrl: string | null = null;
    let pdfBlob: Blob | null = null;
    let sentViaApi = false;
    try {
      const doc = await buildDemandNoticePdfDoc(p);
      const uploaded = await uploadAndTryNativeViberPdf({
        doc,
        fileName,
        phone,
        viberId: (p.customer as any)?.viberId,
        caption: baseMsg,
      });
      pdfUrl = uploaded.pdfUrl || (await uploadPdfForViberLink(doc, fileName));
      pdfBlob = uploaded.blob;
      sentViaApi = uploaded.sentViaApi;
    } catch {
      pdfUrl = null;
    }
    if (sentViaApi) {
      toast.success(`Statement Notice PDF (${fileName}) sent directly to ${p.partner} (${phone}) on Viber!`, { duration: 6000 });
      return;
    }
    const fullMsg = pdfUrl ? `Statement Notice PDF:\n${pdfUrl}\n\n${baseMsg}` : baseMsg;
    await copyTextReliably(fullMsg);
    if (pdfBlob && isMobileSharePreferred() && typeof File !== "undefined") {
      try {
        const pdfFile = new File([pdfBlob], fileName, { type: "application/pdf" });
        if (typeof navigator !== "undefined" && typeof navigator.share === "function" && navigator.canShare?.({ files: [pdfFile] })) {
          await navigator.share({ files: [pdfFile], title: `Statement Notice - ${p.partner}`, text: fullMsg });
          toast.success(`Statement Notice PDF shared for ${p.partner}.`, { duration: 6000 });
          return;
        }
      } catch (err: any) {
        if (err?.name === "AbortError") return;
      }
    }
    const downloaded = pdfBlob ? triggerPdfBlobDownload(pdfBlob, fileName) : false;
    openViberProtocol(buildViberDirectUrl(phone, fullMsg));
    toast.success(
      phone
        ? `${downloaded ? `PDF (${fileName}) downloaded & ` : ""}Viber chat opened for ${p.partner} (${phone}) with statement & PDF link ready — press Enter in Viber to send.`
        : `${downloaded ? `PDF (${fileName}) downloaded & ` : ""}No Viber/phone number on file for ${p.partner}. Opening Viber forward with message & PDF ready.`,
      { duration: 7000 }
    );
  };

  const handleGeneratePDFNotice = async (p: typeof partnerSummaries[0]) => {
    try {
      const doc = await buildDemandNoticePdfDoc(p);
      doc.save(`demand_notice_${p.partner.replace(/\s+/g, "_")}.pdf`);
      toast.success(`Formal AI Settlement Notice PDF created for ${p.partner}!`);
    } catch (err: any) {
      toast.error(`Failed to generate PDF: ${err.message}`);
    }
  };

  // Dedicated Keyboard Shortcuts: Alt + M (Mail), Alt + W (WhatsApp), Alt + V (Viber), Alt + P (PDF Notice)
  useEffect(() => {
    const handleRecoveryHotkeys = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;

      const keyLower = (e.key || "").toLowerCase();
      const isKey = (ch: string, code: string) => keyLower === ch || e.code === code;
      if (!isKey("m", "KeyM") && !isKey("w", "KeyW") && !isKey("v", "KeyV") && !isKey("p", "KeyP")) {
        return;
      }

      e.preventDefault();
      const topPartner = filteredPartners[0];
      if (!topPartner) {
        toast.info("No overdue partner available for recovery shortcut.");
        return;
      }

      if (isKey("m", "KeyM")) {
        handleSendMail(topPartner);
      } else if (isKey("w", "KeyW")) {
        handleOpenWhatsApp(topPartner);
        toast.info(`Shortcut [Alt + W]: Opening Direct Chat for ${topPartner.partner}`);
      } else if (isKey("v", "KeyV")) {
        handleOpenViber(topPartner);
        toast.info(`Shortcut [Alt + V]: Opening Viber for ${topPartner.partner}`);
      } else if (isKey("p", "KeyP")) {
        handleGeneratePDFNotice(topPartner);
        toast.info(`Shortcut [Alt + P]: Generating PDF Notice for ${topPartner.partner}`);
      }
    };

    window.addEventListener("keydown", handleRecoveryHotkeys);
    return () => window.removeEventListener("keydown", handleRecoveryHotkeys);
  }, [filteredPartners]);

  return (
    <div className="space-y-6">
      {/* Title Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-border/80 pb-4">
        <div>
          <h1 className="text-3xl font-semibold text-foreground font-serif flex items-center gap-2.5">
            <ShieldAlert className="text-red-500" size={28} /> AI Credit Recovery & Payment Reminders
          </h1>
          <p className="text-xs text-muted-foreground tabular-nums mt-1">
            Monitor accounts receivable credit exposure, track overdue days, and send automated 1-click reminders.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleBroadcast}
            disabled={broadcasting}
            className="px-4 py-2 disabled:opacity-60 disabled:cursor-not-allowed bg-primary text-white tabular-nums text-xs font-black rounded-lg flex items-center gap-2 transition-all shadow-md"
          >
            <Activity size={15} /> {broadcasting ? "Sending emails…" : `Email All Overdue (${overdueCustomersCount})`}
          </button>
          <div className="relative">
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search debtor..."
              className="pl-8 pr-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Search size={13} className="absolute left-2.5 top-2 text-muted-foreground" />
          </div>
        </div>
      </div>

      {/* Automatic reminders: schedule, channels, send history */}
      <CreditAutoRemindersPanel />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
          <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">Total Overdue Credit</span>
          <span className="text-xl font-bold font-mono text-red-600">{fmt(totalOverdueBalance)}</span>
          <span className="block text-[10px] tabular-nums text-muted-foreground mt-1">{overdueCustomersCount} accounts past due date</span>
        </div>

        <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
          <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">Total Credit Outstanding</span>
          <span className="text-xl font-bold font-mono text-amber-600">{fmt(totalCreditBalance)}</span>
          <span className="block text-[10px] tabular-nums text-muted-foreground mt-1">Across {partnerSummaries.length} credit clients</span>
        </div>

        <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
          <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">High Risk Default (&gt;30 Days)</span>
          <span className="text-xl font-bold font-mono text-rose-700">{highRiskCount} Accounts</span>
          <span className="block text-[10px] tabular-nums text-muted-foreground mt-1">Action required immediately</span>
        </div>

        <div className="bg-card border border-border p-4 rounded-lg shadow-sm">
          <span className="text-[10px] tabular-nums text-muted-foreground block mb-1 font-bold">1-Click Automated Delivery</span>
          <span className="text-xl font-bold font-mono text-primary">Direct Chat + Viber + Email</span>
          <span className="block text-[10px] tabular-nums text-muted-foreground mt-1">Single click delivers across all channels</span>
        </div>
      </div>

      {/* Credit Debtors List */}
      <div className="space-y-4">
        {filteredPartners.length === 0 ? (
          <div className="bg-card border border-border rounded-lg p-12 text-center text-muted-foreground italic tabular-nums text-xs">
            No credit debtor accounts found matching your query.
          </div>
        ) : (
          filteredPartners.map((p, idx) => (
            <div key={idx} className="bg-card border border-border rounded-lg p-5 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-border/60 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-foreground">{p.partner}</h3>
                    {p.maxOverdueDays > 30 ? (
                      <span className="px-2 py-0.5 rounded text-[10px] tabular-nums font-bold bg-rose-500/10 text-rose-600 border border-rose-500/30 uppercase">
                        Severe Risk (&gt;30d Overdue)
                      </span>
                    ) : p.overdueOutstanding > 0 ? (
                      <span className="px-2 py-0.5 rounded text-[10px] tabular-nums font-bold bg-amber-500/10 text-amber-600 border border-amber-500/30 uppercase">
                        Overdue ({p.maxOverdueDays} days)
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] tabular-nums font-bold bg-primary/10 text-primary border border-primary/25 uppercase">
                        Active Credit
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums mt-1 flex items-center gap-4 flex-wrap">
                    <span>GSTIN: <strong>{p.customer?.gstNo || "Not Specified"}</strong></span>
                    <span>Phone: <strong>{p.customer?.phone || "N/A"}</strong></span>
                    {p.customer?.viberNumber && (
                      <span>Viber: <strong>{p.customer.viberNumber}</strong></span>
                    )}
                    <span>Email: <strong>{p.customer?.email || "N/A"}</strong></span>
                    <span>Address: {p.customer?.address || "N/A"}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
                  {/* ── 1-CLICK SEND MAIL BUTTON ── */}
                  <button
                    type="button"
                    id={`send-mail-btn-${p.customer?.id || idx}`}
                    onClick={() => handleSendMail(p)}
                    disabled={sendingMail !== null && sendingMail === p.customer?.id}
                    className="px-4 py-2 bg-primary disabled:opacity-60 disabled:cursor-not-allowed text-white tabular-nums text-xs font-black rounded-lg shadow-lg flex items-center gap-2 transition-all transform hover:scale-[1.02]"
                    title={`Send overdue invoice email directly to ${(p.customer as any)?.email || "customer"} [Shortcut: Alt+M]`}
                  >
                    {sendingMail !== null && sendingMail === p.customer?.id ? (
                      <>
                        <RefreshCw size={14} className="animate-spin" /> Sending…
                      </>
                    ) : (
                      <>
                        <Mail size={15} /> 1-Click Send Mail
                        <span className="bg-white/20 px-1 py-0.5 rounded text-[9px] tabular-nums">[Alt+M]</span>
                      </>
                    )}
                  </button>

                  {/* PROMINENT 1-CLICK ALL REMINDERS BUTTON */}
                  <button
                    type="button"
                    onClick={() => handleSendAllReminders(p)}
                    className="px-4 py-2 bg-primary text-white tabular-nums text-xs font-black rounded-lg shadow-lg flex items-center gap-2 transition-all transform hover:scale-[1.02]"
                    title="Send Direct Chat, Viber, and Email Reminders in 1-Click!"
                  >
                    <Activity size={15} /> 1-Click Send All Reminders
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenWhatsApp(p)}
                    className="px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white tabular-nums text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
                    title="Direct chat reminder [Shortcut: Alt + W]"
                  >
                    <Send size={14} /> Direct Chat <span className="bg-white/20 px-1 py-0.2 rounded text-[9px] tabular-nums">[Alt+W]</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenViber(p)}
                    className="px-3 py-1.5 bg-[#7360f2] hover:bg-[#5e4bd8] text-white tabular-nums text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
                    title="Viber direct chat [Shortcut: Alt + V]"
                  >
                    <MessageSquare size={14} /> Viber <span className="bg-white/20 px-1 py-0.2 rounded text-[9px] tabular-nums">[Alt+V]</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleGeneratePDFNotice(p)}
                    className="px-3 py-1.5 bg-secondary hover:bg-secondary/80 border border-border text-foreground tabular-nums text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
                    title="Shortcut: Alt + P"
                  >
                    <Download size={14} /> Notice PDF <span className="bg-muted px-1 py-0.2 rounded text-[9px] tabular-nums">[Alt+P]</span>
                  </button>
                </div>
              </div>

              {/* Outstanding Invoices Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/15 border-b border-border text-[10px] tabular-nums text-muted-foreground">
                      <th className="px-3 py-2">Invoice No</th>
                      <th className="px-3 py-2">Billing Date</th>
                      <th className="px-3 py-2">Credit Due Date</th>
                      <th className="px-3 py-2 text-center">Overdue Days</th>
                      <th className="px-3 py-2 text-right">Invoice Amount</th>
                      <th className="px-3 py-2 text-right">Paid Amount</th>
                      <th className="px-3 py-2 text-right">Net Payable</th>
                      <th className="px-3 py-2 text-center">Receive Payment</th>
                      <th className="px-3 py-2 text-center w-16">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 font-mono">
                    {p.entries.map((e, i) => (
                      <tr key={i} className="hover:bg-secondary/10">
                        <td className="px-3 py-2 font-bold text-foreground">{e.invoiceNo || e.id.slice(0, 8)}</td>
                        <td className="px-3 py-2 text-muted-foreground">{formatDDMMYYYY(e.date)}</td>
                        <td className="px-3 py-2 font-semibold text-foreground">{formatDDMMYYYY(e.due)}</td>
                        <td className="px-3 py-2 text-center">
                          {e.overdueDays > 0 ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-500/10 text-red-600 border border-red-500/30">
                              {e.overdueDays} Days Past Due
                            </span>
                          ) : (
                            <span className="text-[10px] text-primary font-semibold">On Schedule</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-muted-foreground">{fmt(e.grandTotal)}</td>
                        <td className="px-3 py-2 text-right font-medium text-primary">{fmt(e.paidAmount)}</td>
                        <td className="px-3 py-2 text-right font-bold text-amber-600 dark:text-amber-400">{fmt(e.remainingPayable)}</td>
                        <td className="px-3 py-2 text-center">
                          <div className="flex items-center gap-1.5 justify-center">
                            <input
                              type="number"
                              min="1"
                              max={e.remainingPayable}
                              step="any"
                              placeholder="Amt MVR"
                              value={paymentAmounts[e.id] ?? ""}
                              onChange={ev => setPaymentAmounts(prev => ({ ...prev, [e.id]: ev.target.value }))}
                              onKeyDown={ev => {
                                if (ev.key === "Enter") {
                                  ev.preventDefault();
                                  handleRecordPayment(e);
                                }
                              }}
                              className="w-24 px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs tabular-nums focus:outline-none focus:ring-1 focus:ring-primary/30"
                            />
                            <button
                              type="button"
                              onClick={() => handleRecordPayment(e)}
                              disabled={recordingId === e.id}
                              className="disabled:opacity-60 px-2.5 py-1 bg-primary hover:bg-primary/90 text-white tabular-nums text-[10px] font-bold rounded shadow-xs transition-all"
                              title="Deduct payment from invoice payable"
                            >
                              Pay
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRecordPayment(e, true)}
                              disabled={recordingId === e.id}
                              className="disabled:opacity-60 px-2 py-1 bg-secondary hover:bg-secondary/80 text-foreground tabular-nums text-[10px] font-bold rounded border border-border transition-all uppercase"
                              title="Pay full remaining balance"
                            >
                              Full
                            </button>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <div className="inline-flex items-center justify-center gap-1">
                            {(() => {
                              const entryPhotos = getEntryDeliveryPhotos(e, entries);
                              if (entryPhotos.length === 0) return null;
                              return (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPhotoViewerState({
                                      photos: entryPhotos,
                                      title: `Invoice #${e.invoiceNo || e.id.slice(0, 6)}`,
                                    })
                                  }
                                  className="px-1.5 py-1 bg-sky-600 hover:bg-sky-700 text-white rounded text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  title={`View ${entryPhotos.length} attached delivery photo${entryPhotos.length === 1 ? "" : "s"}`}
                                >
                                  <Camera size={11} /> {entryPhotos.length}
                                </button>
                              );
                            })()}
                            <button
                              type="button"
                              onClick={() => onViewInvoice?.(e)}
                              className="px-2 py-1 bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded text-[10px] font-semibold cursor-pointer"
                            >
                              View
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
      </div>
      {photoViewerState && (
        <DeliveryPhotoViewerModal
          photos={photoViewerState.photos}
          title={photoViewerState.title}
          onClose={() => setPhotoViewerState(null)}
        />
      )}
    </div>
  );
}



export default CreditRecoveryPage;
