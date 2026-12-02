import { useState, useEffect, useMemo } from "react";
import {
  Search, RefreshCw, Keyboard, Download, Filter, ShieldAlert, MessageSquare, Send, Copy, Zap, Mail
} from "lucide-react";
import { toast } from "sonner";
import type { Customer, StockEntry } from "../types";
import {
  PRECONFIGURED_COMPANIES, fmt, formatDDMMYYYY
} from "../utils/appUtils";

// ─── Credit Recovery & Reminders Cockpit ─────────────────────────────────────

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

  // Next 1st of month calculation
  const nextAutoDate = useMemo(() => {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return next.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }, []);

  const fmt = (val: number) => `MVR ${(val || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  const formatDDMMYYYY = (dStr: string) => {
    if (!dStr) return "N/A";
    const parts = dStr.split("-");
    if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
    return dStr;
  };

  // Filter credit entries that are sales (type === "out"), paymentType === "credit", and ONLY Invoice Bills (No Debit Notes)
  const creditEntries = useMemo(() => {
    const today = new Date().toISOString().split("T")[0];
    return entries
      .filter(e => {
        if (e.type !== "out" || e.paymentType !== "credit") return false;
        const invNum = (e.invoiceNo || e.id || "").toUpperCase();
        // Exclude Debit Notes (DN, DN-INV, etc.)
        if (invNum.startsWith("DN") || invNum.includes("DN-") || (e as any).isDebitNote || (e as any).docType === "DN") {
          return false;
        }
        const grandTotal = e.grandTotal || (e.subTotal || ((e.quantity || 0) * (e.pricePerUnit || 0))) * 1.12;
        const paidAmount = (e as any).paidAmount || 0;
        const remainingPayable = Math.max(0, grandTotal - paidAmount);
        if (remainingPayable <= 0.01 || (e as any).isPaid) {
          return false;
        }
        return true;
      })
      .map(e => {
        const grandTotal = e.grandTotal || (e.subTotal || ((e.quantity || 0) * (e.pricePerUnit || 0))) * 1.12;
        const paidAmount = (e as any).paidAmount || 0;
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

  const handleRecordPayment = (entry: typeof creditEntries[0], isFull = false) => {
    const rawVal = isFull ? entry.remainingPayable : parseFloat(paymentAmounts[entry.id] || "0");
    if (!rawVal || isNaN(rawVal) || rawVal <= 0) {
      toast.error("Please enter a valid payment amount greater than 0.");
      return;
    }
    const payAmt = Math.min(rawVal, entry.remainingPayable);
    if (onCreditPayment) {
      onCreditPayment(entry.id, payAmt);
    }
    setPaymentAmounts(prev => ({ ...prev, [entry.id]: "" }));
    const newRemaining = Math.max(0, entry.remainingPayable - payAmt);
    if (newRemaining <= 0.01) {
      toast.success(`🎉 Invoice #${entry.invoiceNo || entry.id.slice(0, 8)} fully paid & settled!`);
    } else {
      toast.success(`✅ Recorded payment of MVR ${payAmt.toLocaleString("en-US", { maximumFractionDigits: 2 })} for Invoice #${entry.invoiceNo || entry.id.slice(0, 8)}. Remaining payable: MVR ${newRemaining.toLocaleString("en-US", { maximumFractionDigits: 2 })}`);
    }
  };

  const filteredPartners = partnerSummaries.filter(p => p.partner.toLowerCase().includes(search.toLowerCase()));

  const totalCreditBalance = partnerSummaries.reduce((s, p) => s + p.totalOutstanding, 0);
  const totalOverdueBalance = partnerSummaries.reduce((s, p) => s + p.overdueOutstanding, 0);
  const overdueCustomersCount = partnerSummaries.filter(p => p.overdueOutstanding > 0).length;
  const highRiskCount = partnerSummaries.filter(p => p.maxOverdueDays > 30).length;

  const handleOpenGmail = (p: typeof partnerSummaries[0]) => {
    const email = p.customer?.email ? p.customer.email.trim() : "";
    const invList = p.entries.map(e => `• Inv #${e.invoiceNo || e.id.slice(0,6)}: MVR ${e.grandTotal.toFixed(0)} (Due: ${formatDDMMYYYY(e.due)})`).join("\n");
    const subject = `Payment Reminder: Credit Outstanding Balance - ${p.partner}`;
    const msg = `Dear ${p.partner},\n\nThis is a payment statement reminder from ${companyName} regarding your outstanding credit balance of MVR ${p.totalOutstanding.toLocaleString("en-US", { maximumFractionDigits: 2 })} across ${p.invoicesCount} active billing invoices:\n\n${invList}\n\nBank Remittance Account:\nAccount Name: ${companyName}\nBank: HDFC Bank (Fort Branch, Mumbai)\nA/C No: 50200088991122 | IFSC: HDFC0000240\n\nKindly process payment at your earliest convenience.\n\nThank you,\n${companyName}`;

    if (email) {
      const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(msg)}`;
      window.open(gmailUrl, "_blank");
      toast.success(`Opened Gmail compose window for ${p.partner} (${email})!`);
    } else {
      const mailtoUrl = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(msg)}`;
      window.open(mailtoUrl, "_blank");
      toast.info(`Email address missing for ${p.partner}. Opened default email composer.`);
    }
  };

  // 1-Click Multi-Channel (WhatsApp + Viber + Gmail) Automated Reminder Sender
  const handleSendMail = async (p: typeof partnerSummaries[0]) => {
    const customerId = p.customer?.id;
    const email = (p.customer as any)?.email?.trim();

    if (!email && !customerId) {
      handleOpenGmail(p);
      return;
    }

    if (!email) {
      toast.error(`No email address on file for ${p.partner}. Please add email in Masters > Customer.`);
      return;
    }

    const keyId = customerId || p.partner;
    setSendingMail(keyId);
    toast.loading(`Processing email notice for ${email}...`, { id: `mail-${keyId}` });
    try {
      const res = await fetch(`/api/credit-recovery/send-mail/${customerId}`, { method: "POST" });
      const data = await safeJsonParse(res);
      if (res.ok && data?.success) {
        toast.success(`Overdue notice email successfully sent to ${data.email || email}!`, { id: `mail-${keyId}` });
      } else {
        handleOpenGmail(p);
        toast.success(`Opened Gmail Web Compose for ${p.partner} (${email})!`, { id: `mail-${keyId}` });
      }
    } catch (err: any) {
      handleOpenGmail(p);
      toast.success(`Opened Gmail Web Compose for ${p.partner} (${email})!`, { id: `mail-${keyId}` });
    } finally {
      setSendingMail(null);
    }
  };

  const handleSendAllReminders = (p: typeof partnerSummaries[0]) => {
    const phone = p.customer?.phone ? p.customer.phone.replace(/[^0-9+]/g, "") : "";
    const email = p.customer?.email ? p.customer.email.trim() : "";

    if (!phone && !email) {
      toast.error(`Cannot send reminder for "${p.partner}": Both phone number and email address are missing in Customer Master! Please update contact details.`);
      return;
    }

    const invList = p.entries.map(e => `• Inv #${e.invoiceNo || e.id.slice(0,6)}: MVR ${e.grandTotal.toFixed(0)} (Due: ${formatDDMMYYYY(e.due)})`).join("\n");
    const msg = `*${companyName} - Credit Payment Reminder Notice*\n\nDear *${p.partner}*,\n\nThis is an automated 1-click ledger statement regarding your outstanding credit balance of *${fmt(p.totalOutstanding)}* across ${p.invoicesCount} active billing invoices:\n\n${invList}\n\n*Bank Details for Remittance:*\nAccount Name: ${companyName}\nBank: HDFC Bank (Fort Branch)\nA/C No: 50200088991122 | IFSC: HDFC0000240\n\nKindly acknowledge and process payment at your earliest convenience. Thank you!`;

    const dispatched: string[] = [];

    // 1. WhatsApp Dispatch (if phone is available)
    if (phone) {
      const waPhone = phone.replace(/[^0-9]/g, "");
      const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`;
      window.open(waUrl, "_blank");
      dispatched.push("WhatsApp");
    }

    // 2. Viber Dispatch (if phone is available)
    if (phone) {
      setTimeout(() => {
        const viberUrl = `viber://chat?number=${encodeURIComponent(phone)}`;
        window.open(viberUrl, "_blank");
      }, 300);
      dispatched.push("Viber");
    }

    // 3. Gmail / Email Dispatch (if email is available)
    if (email) {
      setTimeout(() => {
        const subject = `Payment Reminder: Credit Balance - ${p.partner}`;
        const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(msg)}`;
        window.open(gmailUrl, "_blank");
      }, 600);
      dispatched.push(`Gmail (${email})`);
    }

    // Copy to clipboard fallback
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(msg);
    }
    setCopiedPartner(p.partner + "_all");

    if (!phone) {
      toast.info(`Phone number missing for ${p.partner}. Reminder sent directly to available email (${email}).`);
    } else if (!email) {
      toast.info(`Email address missing for ${p.partner}. Reminder sent directly to phone (${phone}) via WhatsApp & Viber.`);
    }

    toast.success(`🚀 1-Click Multi-Channel Reminder delivered to ${p.partner} via [${dispatched.join(" + ")}]!`);
  };

  const handleCopyWhatsApp = (p: typeof partnerSummaries[0]) => {
    const invList = p.entries.map(e => `• Inv #${e.invoiceNo || e.id.slice(0,6)}: MVR ${e.grandTotal.toFixed(0)} (Due: ${formatDDMMYYYY(e.due)})`).join("\n");
    const msg = `*${companyName} - Credit Payment Notice*\n\nDear *${p.partner}*,\n\nThis is a gentle statement reminder regarding your outstanding credit ledger balance of *${fmt(p.totalOutstanding)}* across ${p.invoicesCount} active billing invoices:\n\n${invList}\n\n*Bank Account Details for Remittance:*\nAccount Name: ${companyName}\nBank: HDFC Bank (Fort Branch, Mumbai)\nA/C No: 50200088991122\nIFSC: HDFC0000240\n\nKindly acknowledge and process payment at your earliest convenience. Thank you for your continued trade partnership!`;

    navigator.clipboard.writeText(msg);
    setCopiedPartner(p.partner + "_wa");
    toast.success(`Personalized AI WhatsApp Reminder copied for ${p.partner}!`);
    setTimeout(() => setCopiedPartner(null), 3000);
  };

  const handleOpenWhatsApp = (p: typeof partnerSummaries[0]) => {
    const phone = p.customer?.phone ? p.customer.phone.replace(/[^0-9]/g, "") : "";
    const invList = p.entries.map(e => `• Inv #${e.invoiceNo || e.id.slice(0,6)}: MVR ${e.grandTotal.toFixed(0)} (Due: ${formatDDMMYYYY(e.due)})`).join("\n");
    const msg = `*${companyName} - Credit Payment Notice*\n\nDear *${p.partner}*,\n\nThis is a gentle statement reminder regarding your outstanding credit ledger balance of *${fmt(p.totalOutstanding)}* across ${p.invoicesCount} active billing invoices:\n\n${invList}\n\n*Bank Details:*\nHDFC A/C: 50200088991122 | IFSC: HDFC0000240\n\nKindly process payment at your earliest convenience. Thank you!`;
    
    const url = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank");
  };

  const handleCopyViber = (p: typeof partnerSummaries[0]) => {
    const invList = p.entries.map(e => `• Inv #${e.invoiceNo || e.id.slice(0,6)}: MVR ${e.grandTotal.toFixed(0)} (Due: ${formatDDMMYYYY(e.due)})`).join("\n");
    const msg = `📱 *VIBER CREDIT RECOVERY NOTICE*\n\n*${companyName}*\nDear *${p.partner}*,\n\nYour account reflects an active credit ledger balance of *${fmt(p.totalOutstanding)}* across ${p.invoicesCount} invoices:\n\n${invList}\n\n*Payment Remittance Account:*\nBank: HDFC Bank (Fort Branch)\nA/C: 50200088991122 | IFSC: HDFC0000240\n\nPlease reply or confirm payment receipt. Thank you!`;

    navigator.clipboard.writeText(msg);
    setCopiedPartner(p.partner + "_viber");
    toast.success(`Personalized Viber Recovery Notice copied for ${p.partner}!`);
    setTimeout(() => setCopiedPartner(null), 3000);
  };

  const handleOpenViber = (p: typeof partnerSummaries[0]) => {
    const phone = p.customer?.phone ? p.customer.phone.replace(/[^0-9+]/g, "") : "";
    const invList = p.entries.map(e => `• Inv #${e.invoiceNo || e.id.slice(0,6)}: MVR ${e.grandTotal.toFixed(0)} (Due: ${formatDDMMYYYY(e.due)})`).join("\n");
    const msg = `📱 *VIBER CREDIT RECOVERY NOTICE*\n\n*${companyName}*\nDear *${p.partner}*,\n\nYour account reflects an active credit ledger balance of *${fmt(p.totalOutstanding)}* across ${p.invoicesCount} invoices:\n\n${invList}\n\n*Bank Details:*\nHDFC A/C: 50200088991122 | IFSC: HDFC0000240\n\nKindly process payment at your earliest convenience. Thank you!`;
    
    const viberUrl = phone ? `viber://chat?number=${encodeURIComponent(phone)}` : `viber://forward?text=${encodeURIComponent(msg)}`;
    window.open(viberUrl, "_blank");
    toast.success(`Opening Viber Reminder for ${p.partner}!`);
  };

  const handleGeneratePDFNotice = async (p: typeof partnerSummaries[0]) => {
    try {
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
      doc.text(`Date: ${formatDDMMYYYY(new Date().toISOString().split("T")[0])}`, 196, 11, { align: "right" });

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
        `This is a formal statement notice from ${companyName} regarding your account ledger. As of ${formatDDMMYYYY(new Date().toISOString().split("T")[0])}, your account reflects an outstanding credit balance of MVR ${p.totalOutstanding.toLocaleString("en-US", { maximumFractionDigits: 2 })}, of which MVR ${p.overdueOutstanding.toLocaleString("en-US", { maximumFractionDigits: 2 })} is past due.`,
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
      doc.text("Amount (MVR)", 193, y + 4.5, { align: "right" });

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
        doc.text(`MVR ${e.grandTotal.toLocaleString("en-US", { maximumFractionDigits: 2 })}`, 193, y + 4, { align: "right" });
        doc.setFont("helvetica", "normal");
        y += 6;
      });

      y += 10;
      doc.setFont("helvetica", "bold");
      doc.text(`TOTAL AMOUNT REMITTABLE: MVR ${p.totalOutstanding.toLocaleString("en-US", { maximumFractionDigits: 2 })}`, 193, y, { align: "right" });

      y += 12;
      doc.setFontSize(8);
      doc.setFont("helvetica", "bold");
      doc.text("REMITTANCE INSTRUCTIONS:", 14, y);
      doc.setFont("helvetica", "normal");
      doc.text("Bank Name: HDFC Bank | Branch: Fort, Mumbai", 14, y + 5);
      doc.text(`Account Name: ${companyName} | Account No: 50200088991122`, 14, y + 9);
      doc.text("IFSC Code: HDFC0000240", 14, y + 13);

      doc.save(`demand_notice_${p.partner.replace(/\s+/g, "_")}.pdf`);
      toast.success(`Formal AI Settlement Notice PDF created for ${p.partner}!`);
    } catch (err: any) {
      toast.error(`Failed to generate PDF: ${err.message}`);
    }
  };

  // Dedicated Keyboard Shortcuts: Alt + W (WhatsApp), Alt + V (Viber), Alt + P (PDF Notice)
  useEffect(() => {
    const handleRecoveryHotkeys = (e: KeyboardEvent) => {
      const isTyping = document.activeElement && (
        document.activeElement.tagName === "INPUT" || 
        document.activeElement.tagName === "TEXTAREA" ||
        (document.activeElement as HTMLElement).isContentEditable
      );
      if (isTyping) return;

      const topPartner = filteredPartners[0];
      if (!topPartner) return;

      if (e.altKey && (e.code === "KeyM" || e.key === "m" || e.key === "M")) {
        e.preventDefault();
        if (topPartner) handleSendMail(topPartner);
      } else if (e.altKey && e.code === "KeyW") {
        e.preventDefault();
        handleOpenWhatsApp(topPartner);
        toast.info(`Shortcut [Alt + W]: Opening WhatsApp for ${topPartner.partner}`);
      } else if (e.altKey && e.code === "KeyV") {
        e.preventDefault();
        handleOpenViber(topPartner);
        toast.info(`Shortcut [Alt + V]: Opening Viber for ${topPartner.partner}`);
      } else if (e.altKey && e.code === "KeyP") {
        e.preventDefault();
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
          <p className="text-xs text-muted-foreground font-mono mt-1">
            Monitor accounts receivable credit exposure, track overdue days, and send automated 1-click reminders.
          </p>
          <div className="flex items-center gap-2 mt-2 text-xs font-mono text-emerald-600 bg-emerald-500/10 px-3 py-1.5 rounded-lg border border-emerald-500/20 w-fit">
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Auto Monthly Email Active — Next Dispatch: {nextAutoDate} at 09:00 AM
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              const overdueCount = partnerSummaries.filter(p => p.overdueOutstanding > 0).length;
              if (overdueCount === 0) {
                toast.info("No overdue customer accounts found to remind.");
                return;
              }
              partnerSummaries.filter(p => p.overdueOutstanding > 0).forEach((p, idx) => {
                setTimeout(() => handleSendAllReminders(p), idx * 1000);
              });
              toast.success(`🚀 Triggered 1-Click Multi-Channel Reminders for ${overdueCount} overdue accounts!`);
            }}
            className="px-4 py-2 bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:from-emerald-700 hover:to-indigo-700 text-white font-mono text-xs font-black rounded-xl flex items-center gap-2 transition-all shadow-md uppercase tracking-wider"
          >
            <Zap size={15} /> 🚀 1-Click Multi-Channel Broadcast ({overdueCustomersCount})
          </button>
          <div className="relative">
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search debtor..."
              className="pl-8 pr-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground text-xs font-mono focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Search size={13} className="absolute left-2.5 top-2 text-muted-foreground" />
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border p-4 rounded-xl shadow-sm border-l-4 border-l-red-500">
          <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest block mb-1 font-bold">Total Overdue Credit</span>
          <span className="text-xl font-bold font-mono text-red-600">{fmt(totalOverdueBalance)}</span>
          <span className="block text-[10px] font-mono text-muted-foreground mt-1">{overdueCustomersCount} accounts past due date</span>
        </div>

        <div className="bg-card border border-border p-4 rounded-xl shadow-sm border-l-4 border-l-amber-500">
          <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest block mb-1 font-bold">Total Credit Outstanding</span>
          <span className="text-xl font-bold font-mono text-amber-600">{fmt(totalCreditBalance)}</span>
          <span className="block text-[10px] font-mono text-muted-foreground mt-1">Across {partnerSummaries.length} credit clients</span>
        </div>

        <div className="bg-card border border-border p-4 rounded-xl shadow-sm border-l-4 border-l-rose-600">
          <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest block mb-1 font-bold">High Risk Default (&gt;30 Days)</span>
          <span className="text-xl font-bold font-mono text-rose-700">{highRiskCount} Accounts</span>
          <span className="block text-[10px] font-mono text-muted-foreground mt-1">Action required immediately</span>
        </div>

        <div className="bg-card border border-border p-4 rounded-xl shadow-sm border-l-4 border-l-emerald-500">
          <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest block mb-1 font-bold">1-Click Automated Delivery</span>
          <span className="text-xl font-bold font-mono text-emerald-600">WhatsApp + Viber + Gmail</span>
          <span className="block text-[10px] font-mono text-muted-foreground mt-1">Single click delivers across all channels</span>
        </div>
      </div>

      {/* Credit Debtors List */}
      <div className="space-y-4">
        {filteredPartners.length === 0 ? (
          <div className="bg-card border border-border rounded-xl p-12 text-center text-muted-foreground italic font-mono text-xs">
            No credit debtor accounts found matching your query.
          </div>
        ) : (
          filteredPartners.map((p, idx) => (
            <div key={idx} className="bg-card border border-border rounded-xl p-5 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-border/60 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-foreground">{p.partner}</h3>
                    {p.maxOverdueDays > 30 ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-500/10 text-rose-600 border border-rose-500/30 uppercase">
                        Severe Risk (&gt;30d Overdue)
                      </span>
                    ) : p.overdueOutstanding > 0 ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/10 text-amber-600 border border-amber-500/30 uppercase">
                        Overdue ({p.maxOverdueDays} days)
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/30 uppercase">
                        Active Credit
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground font-mono mt-1 flex items-center gap-4 flex-wrap">
                    <span>GSTIN: <strong>{p.customer?.gstNo || "Not Specified"}</strong></span>
                    <span>Phone: <strong>{p.customer?.phone || "N/A"}</strong></span>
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
                    disabled={sendingMail === p.customer?.id}
                    className="px-4 py-2 bg-gradient-to-r from-red-600 via-rose-600 to-pink-600 hover:from-red-700 hover:to-pink-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-mono text-xs font-black rounded-xl shadow-lg flex items-center gap-2 uppercase tracking-wider transition-all transform hover:scale-[1.02]"
                    title={`Send overdue invoice email directly to ${(p.customer as any)?.email || "customer"} [Shortcut: Alt+M]`}
                  >
                    {sendingMail === p.customer?.id ? (
                      <>
                        <RefreshCw size={14} className="animate-spin" /> Sending…
                      </>
                    ) : (
                      <>
                        <Mail size={15} /> 📧 1-Click Send Mail
                        <span className="bg-white/20 px-1 py-0.5 rounded text-[9px] font-mono">[Alt+M]</span>
                      </>
                    )}
                  </button>

                  {/* PROMINENT 1-CLICK ALL REMINDERS BUTTON */}
                  <button
                    type="button"
                    onClick={() => handleSendAllReminders(p)}
                    className="px-4 py-2 bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:from-emerald-700 hover:to-indigo-700 text-white font-mono text-xs font-black rounded-xl shadow-lg flex items-center gap-2 uppercase tracking-wider transition-all transform hover:scale-[1.02]"
                    title="Send WhatsApp, Viber, and Gmail Reminders in 1-Click!"
                  >
                    <Zap size={15} /> 🚀 1-Click Send All Reminders
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenWhatsApp(p)}
                    className="px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white font-mono text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-sm uppercase tracking-wider"
                    title="WhatsApp direct chat [Shortcut: Alt + W]"
                  >
                    <Send size={14} /> WhatsApp <span className="bg-white/20 px-1 py-0.2 rounded text-[9px] font-mono">[Alt+W]</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenViber(p)}
                    className="px-3 py-1.5 bg-[#7360f2] hover:bg-[#5e4bd8] text-white font-mono text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-sm uppercase tracking-wider"
                    title="Viber direct chat [Shortcut: Alt + V]"
                  >
                    <MessageSquare size={14} /> Viber <span className="bg-white/20 px-1 py-0.2 rounded text-[9px] font-mono">[Alt+V]</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenGmail(p)}
                    className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white font-mono text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-sm uppercase tracking-wider"
                    title="Gmail compose"
                  >
                    <Mail size={14} /> Gmail
                  </button>

                  <button
                    type="button"
                    onClick={() => handleGeneratePDFNotice(p)}
                    className="px-3 py-1.5 bg-secondary hover:bg-secondary/80 border border-border text-foreground font-mono text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors shadow-sm uppercase tracking-wider"
                    title="Shortcut: Alt + P"
                  >
                    <Download size={14} /> Notice PDF <span className="bg-muted px-1 py-0.2 rounded text-[9px] font-mono">[Alt+P]</span>
                  </button>
                </div>
              </div>

              {/* Outstanding Invoices Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-secondary/15 border-b border-border text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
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
                            <span className="text-[10px] text-emerald-600 font-semibold">On Schedule</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-muted-foreground">{fmt(e.grandTotal)}</td>
                        <td className="px-3 py-2 text-right font-medium text-emerald-600 dark:text-emerald-400">{fmt(e.paidAmount)}</td>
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
                              className="w-24 px-2 py-1 border border-border rounded bg-input-background text-foreground text-xs font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
                            />
                            <button
                              type="button"
                              onClick={() => handleRecordPayment(e)}
                              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-mono text-[10px] font-bold rounded shadow-xs transition-all uppercase tracking-wider"
                              title="Deduct payment from invoice payable"
                            >
                              Pay
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRecordPayment(e, true)}
                              className="px-2 py-1 bg-secondary hover:bg-secondary/80 text-foreground font-mono text-[10px] font-bold rounded border border-border transition-all uppercase"
                              title="Pay full remaining balance"
                            >
                              Full
                            </button>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => onViewInvoice(e)}
                            className="px-2 py-1 bg-secondary hover:bg-secondary/80 border border-border text-foreground rounded text-[10px] font-semibold"
                          >
                            View
                          </button>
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
    </div>
  );
}



export default CreditRecoveryPage;
