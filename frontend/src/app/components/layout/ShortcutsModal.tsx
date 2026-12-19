import { useEffect } from "react";
import { Compass, Database as DbIcon, FileText, Keyboard, X } from "lucide-react";

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  setPage: (p: string) => void;
}

export default function ShortcutsModal({ isOpen, onClose, setPage }: ShortcutsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const setIsShortcutsModalOpen = (val: boolean) => {
    if (!val) onClose();
  };

  const functionKeys = [
    { key: "F1", desc: "Shortcuts reference modal", action: () => setIsShortcutsModalOpen(false) },
    { key: "F2", desc: "Focus billing date input", action: () => { setIsShortcutsModalOpen(false); document.querySelector<HTMLInputElement>('.ddmmyyyy-date-input, input[placeholder*="dd/mm/yyyy" i], input[placeholder*="DD"]')?.focus(); } },
    { key: "F3", desc: "Sales quotation", action: () => { setPage("sales-quotation"); setIsShortcutsModalOpen(false); } },
    { key: "F4", desc: "Contra voucher console", action: () => { setPage("vouchers-contra"); setIsShortcutsModalOpen(false); } },
    { key: "F5", desc: "Payment voucher console", action: () => { setPage("vouchers-payment"); setIsShortcutsModalOpen(false); } },
    { key: "F6", desc: "Receipt voucher console", action: () => { setPage("vouchers-receipt"); setIsShortcutsModalOpen(false); } },
    { key: "F7", desc: "Journal voucher console", action: () => { setPage("vouchers-journal"); setIsShortcutsModalOpen(false); } },
    { key: "Ctrl + F7", desc: "Stock transfer console", action: () => { setPage("sales-transfer"); setIsShortcutsModalOpen(false); } },
    { key: "Ctrl + Alt + F7", desc: "Physical stock entry / godowns", action: () => { setPage("inventory-godowns"); setIsShortcutsModalOpen(false); } },
    { key: "F8 / Alt + C", desc: "Sales billing (toggle Cash / Credit)", action: () => { setPage("sales-billing"); setIsShortcutsModalOpen(false); } },
    { key: "Ctrl + F8", desc: "Sales billing (Credit mode)", action: () => { setPage("sales-billing"); setIsShortcutsModalOpen(false); } },
    { key: "Ctrl + Alt + F8", desc: "Credit note (sales return)", action: () => { setPage("sales-credit"); setIsShortcutsModalOpen(false); } },
    { key: "F9 / Alt + C", desc: "Purchase billing (toggle Cash / Credit)", action: () => { setPage("purchase-billing"); setIsShortcutsModalOpen(false); } },
    { key: "Ctrl + F9", desc: "Goods receipt note (GRN)", action: () => { setPage("purchase-grn"); setIsShortcutsModalOpen(false); } },
    { key: "Ctrl + Alt + F9", desc: "Debit note (purchase return)", action: () => { setPage("purchase-debit"); setIsShortcutsModalOpen(false); } },
    { key: "F10", desc: "Godown master setup", action: () => { setPage("master-godowns"); setIsShortcutsModalOpen(false); } },
    { key: "F12 / Alt + C", desc: "Toggle Cash / Credit on active page", action: () => { setIsShortcutsModalOpen(false); } },
  ];

  const navKeys = [
    { key: "Alt + D", desc: "Dashboard overview", page: "dashboard" },
    { key: "Alt + I", desc: "Stock inventory console", page: "inventory" },
    { key: "Alt + Shift + I", desc: "Physical stock entry", page: "closing-stock-entry" },
    { key: "Alt + Shift + L", desc: "Logistics & upcoming deliveries", page: "logistics" },
    { key: "Alt + C", desc: "Costing & margins calculator", page: "costing" },
    { key: "Alt + X", desc: "Multi-currency converter", page: "currency-convert" },
    { key: "Alt + E", desc: "Expiry & shelf-life tracker", page: "expiry" },
    { key: "Alt + H", desc: "Offers & discounts", page: "offers" },
    { key: "Alt + R", desc: "Credit recovery console", page: "credit-recovery" },
    { key: "Alt + M", desc: "Perishables monitor", page: "perishables" },
    { key: "Alt + F", desc: "Financial reports console", page: "reports" },
    { key: "Alt + Z / Alt + Shift + Z", desc: "AI assistant workspace", page: "ai" },
    { key: "Alt + V", desc: "All vouchers register", page: "vouchers-all" },
    { key: "Alt + O", desc: "Purchase order", page: "purchase-order" },
    { key: "Alt + Y", desc: "Spoilage entry console", page: "purchase-spoilage" },
    { key: "Alt + J", desc: "Items master", page: "master-inventory-items" },
    { key: "Alt + N", desc: "Delivery note console", page: "sales-delivery" },
    { key: "Alt + Shift + T", desc: "Stock transfer console", page: "sales-transfer" },
  ];

  const reportKeys = [
    { key: "Alt + 1", desc: "Profit & loss statement", page: "reports-pl" },
    { key: "Alt + G", desc: "GST submission & tax return", page: "reports-gst-submission" },
    { key: "Alt + 2", desc: "Balance sheet statement", page: "reports-bs" },
    { key: "Alt + 3", desc: "Trial balance report", page: "reports-tb" },
    { key: "Alt + 4", desc: "Ledger accounts report", page: "reports-ledger" },
    { key: "Alt + 5", desc: "Group summary report", page: "reports-group" },
    { key: "Alt + 6", desc: "Accounts payable (AP)", page: "reports-payable" },
    { key: "Alt + 7", desc: "Accounts receivable (AR)", page: "reports-receivable" },
    { key: "Alt + 8", desc: "Outstanding analysis", page: "reports-outstanding" },
    { key: "Alt + 9", desc: "Closing stock report", page: "reports-closing-stock" },
    { key: "Alt + 0", desc: "Day book register", page: "reports-day-book" },
    { key: "Alt + Shift + B", desc: "Bank Reconciliation Statement (BRS)", page: "brs" },
  ];

  const masterKeys = [
    { key: "Ctrl + 1", desc: "Payment voucher console", page: "vouchers-payment" },
    { key: "Ctrl + 2", desc: "Receipt voucher console", page: "vouchers-receipt" },
    { key: "Ctrl + 3", desc: "Contra voucher console", page: "vouchers-contra" },
    { key: "Ctrl + 6", desc: "USD Contra voucher console", page: "vouchers-usd-contra" },
    { key: "Ctrl + 4", desc: "Journal voucher console", page: "vouchers-journal" },
    { key: "Ctrl + 5", desc: "All vouchers register", page: "vouchers-all" },
    { key: "Ctrl + G", desc: "Groups master", page: "master-accounts-groups" },
    { key: "Ctrl + L", desc: "Ledgers master", page: "master-accounts-ledger" },
    { key: "Ctrl + U", desc: "Customer master", page: "master-accounts-customer" },
    { key: "Ctrl + B", desc: "Supplier master", page: "master-accounts-supplier" },
    { key: "Alt + Q", desc: "Categories master", page: "master-inventory-categories" },
    { key: "Ctrl + M", desc: "Unit master", page: "master-inventory-unit" },
    { key: "Ctrl + P", desc: "Packing type master", page: "master-inventory-packing" },
    { key: "Alt + W", desc: "Godown master setup", page: "master-godowns" },
    { key: "Ctrl + E", desc: "Users & security master", page: "master-users" },
    { key: "Ctrl + A", desc: "Attendance ledger (outside inputs)", page: "payroll-attendance" },
    { key: "Ctrl + S", desc: "Salary sheet (outside inputs)", page: "payroll-salary-sheet" },
    { key: "Ctrl + V", desc: "History view (outside inputs)", page: "sales-billing" },
    { key: "Alt + K", desc: "New billing / entry console", page: "sales-billing" },
    { key: "Alt + Shift + V", desc: "Voice-to-invoice dictation", page: "sales-billing", triggerVoice: true },
    { key: "Ctrl + Enter", desc: "Save / post active bill", page: "" },
    { key: "Enter", desc: "Advance focus to next form input", page: "" },
    { key: "Esc", desc: "Close active modal or cancel", page: "" },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      className="fixed inset-0 z-[150] bg-black/55 flex items-center justify-center p-4"
      onClick={() => setIsShortcutsModalOpen(false)}
    >
      <div
        className="bg-card border border-border rounded-lg shadow-xl w-full max-w-4xl max-h-[90dvh] flex flex-col overflow-hidden overscroll-contain text-foreground font-sans animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-border flex items-center justify-between bg-card">
          <div className="flex items-center gap-2.5">
            <Keyboard size={18} className="text-primary shrink-0" />
            <div>
              <h3 className="font-semibold text-base tracking-tight flex items-center gap-2">
                <span>Keyboard shortcuts</span>
                <kbd className="text-[13px] font-mono font-medium px-1.5 py-0.5 bg-secondary text-muted-foreground rounded border border-border">
                  F1
                </kbd>
              </h3>
              <p className="text-xs text-muted-foreground">
                Press any key combination directly in the workspace or select a row below to jump to a module.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsShortcutsModalOpen(false)}
            className="p-1.5 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            aria-label="Close keyboard shortcuts"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto bg-background">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-card border border-border rounded-lg overflow-hidden">
              <h4 className="px-3.5 py-2.5 bg-secondary/60 border-b border-border text-xs font-semibold text-foreground flex items-center gap-2">
                <Keyboard size={14} className="text-primary" />
                <span>Function keys (F1–F12)</span>
              </h4>
              <div className="divide-y divide-border/60">
                {functionKeys.map((item, idx) => (
                  <button
                    type="button"
                    key={idx}
                    onClick={item.action}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left text-[13px] bg-card hover:bg-secondary/50 cursor-pointer transition-colors"
                  >
                    <span className="text-foreground truncate">{item.desc}</span>
                    <kbd className="px-2 py-0.5 bg-secondary text-foreground border border-border rounded text-[13px] font-mono font-medium shrink-0">
                      {item.key}
                    </kbd>
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg overflow-hidden">
              <h4 className="px-3.5 py-2.5 bg-secondary/60 border-b border-border text-xs font-semibold text-foreground flex items-center gap-2">
                <Compass size={14} className="text-primary" />
                <span>Core navigation (Alt + key)</span>
              </h4>
              <div className="divide-y divide-border/60">
                {navKeys.map((item, idx) => (
                  <button
                    type="button"
                    key={idx}
                    onClick={() => { setPage(item.page); setIsShortcutsModalOpen(false); }}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left text-[13px] bg-card hover:bg-secondary/50 cursor-pointer transition-colors"
                  >
                    <span className="text-foreground truncate">{item.desc}</span>
                    <kbd className="px-2 py-0.5 bg-secondary text-foreground border border-border rounded text-[13px] font-mono font-medium shrink-0">
                      {item.key}
                    </kbd>
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg overflow-hidden">
              <h4 className="px-3.5 py-2.5 bg-secondary/60 border-b border-border text-xs font-semibold text-foreground flex items-center gap-2">
                <FileText size={14} className="text-primary" />
                <span>Financial reports (Alt + 0–9)</span>
              </h4>
              <div className="divide-y divide-border/60">
                {reportKeys.map((item, idx) => (
                  <button
                    type="button"
                    key={idx}
                    onClick={() => { setPage(item.page); setIsShortcutsModalOpen(false); }}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left text-[13px] bg-card hover:bg-secondary/50 cursor-pointer transition-colors"
                  >
                    <span className="text-foreground truncate">{item.desc}</span>
                    <kbd className="px-2 py-0.5 bg-secondary text-foreground border border-border rounded text-[13px] font-mono font-medium shrink-0">
                      {item.key}
                    </kbd>
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-card border border-border rounded-lg overflow-hidden">
              <h4 className="px-3.5 py-2.5 bg-secondary/60 border-b border-border text-xs font-semibold text-foreground flex items-center gap-2">
                <DbIcon size={14} className="text-primary" />
                <span>Master setup & universal actions</span>
              </h4>
              <div className="divide-y divide-border/60">
                {masterKeys.map((item, idx) => (
                  <button
                    type="button"
                    key={idx}
                    onClick={() => {
                      if (item.page) setPage(item.page);
                      setIsShortcutsModalOpen(false);
                      if ((item as any).triggerVoice) {
                        setTimeout(() => {
                          window.dispatchEvent(new CustomEvent("open-voice-billing"));
                        }, 60);
                      }
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left text-[13px] bg-card hover:bg-secondary/50 cursor-pointer transition-colors"
                  >
                    <span className="text-foreground truncate">{item.desc}</span>
                    <kbd className="px-2 py-0.5 bg-secondary text-foreground border border-border rounded text-[13px] font-mono font-medium shrink-0">
                      {item.key}
                    </kbd>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-border bg-card flex justify-between items-center text-xs">
          <span className="text-muted-foreground">Click any row above to open that workspace screen immediately.</span>
          <button
            type="button"
            onClick={() => setIsShortcutsModalOpen(false)}
            className="px-4 py-1.5 bg-primary text-primary-foreground font-medium rounded-md hover:opacity-95 transition-opacity cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
