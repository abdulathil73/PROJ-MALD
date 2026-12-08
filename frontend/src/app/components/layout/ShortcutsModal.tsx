import { Compass, Database as DbIcon, FileText, Keyboard, X, Zap } from "lucide-react";

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  setPage: (p: string) => void;
}

export default function ShortcutsModal({ isOpen, onClose, setPage }: ShortcutsModalProps) {
  if (!isOpen) return null;
  const setIsShortcutsModalOpen = (val: boolean) => {
    if (!val) onClose();
  };
  return (
        <div className="fixed inset-0 z-[150] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden text-foreground font-sans">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-secondary/30">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-600 flex items-center justify-center font-bold">
                  <Keyboard size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-base font-serif flex items-center gap-2">
                    <span>ERP Keyboard Shortcuts Cheat Sheet</span>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 bg-amber-500/20 text-amber-600 rounded-md border border-amber-500/30 uppercase">
                      ACTIVE (F1)
                    </span>
                  </h3>
                  <p className="text-xs text-muted-foreground font-mono">
                    Press any shortcut key on your keyboard to navigate instantly or trigger actions!
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsShortcutsModalOpen(false)}
                className="w-9 h-9 rounded-full bg-secondary hover:bg-secondary/80 border border-border flex items-center justify-center text-muted-foreground hover:text-foreground transition-all"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 font-mono text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Section 1: Function Keys */}
                <div className="space-y-3 bg-secondary/10 border border-border/60 p-4 rounded-2xl">
                  <h4 className="font-bold text-xs uppercase tracking-wider text-amber-600 border-b border-border pb-2 flex items-center gap-2">
                    <Zap size={14} /> 1. Function Keys (F1 – F12)
                  </h4>
                  <div className="space-y-2">
                    {[
                      { key: "F1", desc: "Shortcuts Guide Modal", action: () => setIsShortcutsModalOpen(false) },
                      { key: "F2", desc: "Focus Billing Date Input", action: () => { setIsShortcutsModalOpen(false); document.querySelector<HTMLInputElement>('input[placeholder*="DD"], input[type="date"]')?.focus(); } },
                      { key: "F3", desc: "Sales Quotation", action: () => { setPage("sales-quotation"); setIsShortcutsModalOpen(false); } },
                      { key: "F4", desc: "Contra Voucher Console", action: () => { setPage("vouchers-contra"); setIsShortcutsModalOpen(false); } },
                      { key: "F5", desc: "Payment Voucher Console", action: () => { setPage("vouchers-payment"); setIsShortcutsModalOpen(false); } },
                      { key: "F6", desc: "Receipt Voucher Console", action: () => { setPage("vouchers-receipt"); setIsShortcutsModalOpen(false); } },
                      { key: "F7", desc: "Journal Voucher Console", action: () => { setPage("vouchers-journal"); setIsShortcutsModalOpen(false); } },
                      { key: "Ctrl + F7", desc: "Stock Transfer Console", action: () => { setPage("sales-transfer"); setIsShortcutsModalOpen(false); } },
                      { key: "Ctrl + Alt + F7", desc: "Physical Stock Entry / Godowns", action: () => { setPage("inventory-godowns"); setIsShortcutsModalOpen(false); } },
                      { key: "F8 / Alt + C", desc: "Sales Billing (Toggle Cash ↔ Credit)", action: () => { setPage("sales-billing"); setIsShortcutsModalOpen(false); } },
                      { key: "Ctrl + Alt + F8", desc: "Credit Note (Sales Return)", action: () => { setPage("sales-credit"); setIsShortcutsModalOpen(false); } },
                      { key: "F9 / Alt + C", desc: "Purchase Billing (Toggle Cash ↔ Credit)", action: () => { setPage("purchase-billing"); setIsShortcutsModalOpen(false); } },
                      { key: "Ctrl + F9", desc: "GRN (Goods Receipt Note)", action: () => { setPage("purchase-grn"); setIsShortcutsModalOpen(false); } },
                      { key: "Ctrl + Alt + F9", desc: "Debit Note (Purchase Return)", action: () => { setPage("purchase-debit"); setIsShortcutsModalOpen(false); } },
                      { key: "F10", desc: "Godown Master Setup", action: () => { setPage("master-godowns"); setIsShortcutsModalOpen(false); } },
                      // F11 (Masters Setup) removed from shortcuts
                      { key: "F12 / Alt + C", desc: "Toggle Cash ↔ Credit on Active Feature Page", action: () => { setIsShortcutsModalOpen(false); } },
                    ].map((item, idx) => (
                      <div
                        key={idx}
                        onClick={item.action}
                        className="flex items-center justify-between p-2 rounded-lg bg-card border border-border/50 hover:border-amber-500/50 cursor-pointer transition-all hover:bg-amber-500/5 group"
                      >
                        <span className="font-bold text-foreground group-hover:text-amber-600">{item.desc}</span>
                        <span className="px-2 py-0.5 bg-amber-500/10 text-amber-600 border border-amber-500/30 rounded font-black text-[11px]">{item.key}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Section 2: Core Navigation Alt Keys */}
                <div className="space-y-3 bg-secondary/10 border border-border/60 p-4 rounded-2xl">
                  <h4 className="font-bold text-xs uppercase tracking-wider text-emerald-600 border-b border-border pb-2 flex items-center gap-2">
                    <Compass size={14} /> 2. Core Navigation (Alt + Key)
                  </h4>
                  <div className="space-y-2">
                    {[
                      { key: "Alt + D", desc: "Dashboard Overview", page: "dashboard" },
                      { key: "Alt + I", desc: "Stock Inventory Console", page: "inventory" },
                      { key: "Alt + Shift + L", desc: "Logistics (Upcoming Deliveries)", page: "logistics" },
                      { key: "Alt + C", desc: "Costing & Margins Calculator", page: "costing" },
                      { key: "Alt + X", desc: "Multi-Currency Converter", page: "currency-convert" },
                      { key: "Alt + E", desc: "Expiry & Shelf Life Tracker", page: "expiry" },
                      { key: "Alt + H", desc: "Offers & Discounts", page: "offers" },
                      { key: "Alt + R", desc: "Credit Recovery Console", page: "credit-recovery" },
                      { key: "Alt + M", desc: "Perishables Monitor", page: "perishables" },
                      { key: "Alt + F", desc: "Financial Reports Console", page: "reports" },
                      // Alt+K (Masters Setup) removed from shortcuts
                      { key: "Alt + Z", desc: "AI Executive", page: "ai" },
                      { key: "Alt + V", desc: "All Vouchers Register", page: "vouchers-all" },
                      { key: "Alt + O", desc: "Purchase Order", page: "purchase-order" },
                      { key: "Alt + Y", desc: "Spoilage Entry (POS Console)", page: "purchase-spoilage" },
                      { key: "Alt + J", desc: "Items Master", page: "master-inventory-items" },
                      { key: "Alt + N", desc: "Delivery Note Console", page: "sales-delivery" },
                      { key: "Alt + Shift + T", desc: "Stock Transfer Console", page: "sales-transfer" },
                    ].map((item, idx) => (
                      <div
                        key={idx}
                        onClick={() => { setPage(item.page); setIsShortcutsModalOpen(false); }}
                        className="flex items-center justify-between p-2 rounded-lg bg-card border border-border/50 hover:border-emerald-500/50 cursor-pointer transition-all hover:bg-emerald-500/5 group"
                      >
                        <span className="font-bold text-foreground group-hover:text-emerald-600">{item.desc}</span>
                        <span className="px-2 py-0.5 bg-emerald-500/10 text-emerald-600 border border-emerald-500/30 rounded font-black text-[11px]">{item.key}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Section 3: Financial Reports */}
                <div className="space-y-3 bg-secondary/10 border border-border/60 p-4 rounded-2xl">
                  <h4 className="font-bold text-xs uppercase tracking-wider text-amber-600 border-b border-border pb-2 flex items-center gap-2">
                    <FileText size={14} /> 3. Financial Reports (Alt + 1 – 0)
                  </h4>
                  <div className="space-y-2">
                    {[
                      { key: "Alt + 1", desc: "Profit & Loss Statement", page: "reports-pl" },
                      { key: "Alt + G", desc: "GST Submission Report & Tax Return", page: "reports-gst-submission" },
                      { key: "Alt + 2", desc: "Balance Sheet Statement", page: "reports-bs" },
                      { key: "Alt + 3", desc: "Trial Balance Report", page: "reports-tb" },
                      { key: "Alt + 4", desc: "Ledger Accounts Reports", page: "reports-ledger" },
                      { key: "Alt + 5", desc: "Group Summary Reports", page: "reports-group" },
                      { key: "Alt + 6", desc: "Accounts Payable (AP)", page: "reports-payable" },
                      { key: "Alt + 7", desc: "Accounts Receivable (AR)", page: "reports-receivable" },
                      { key: "Alt + 8", desc: "Outstanding Analysis", page: "reports-outstanding" },
                      { key: "Alt + 9", desc: "Closing Stock Report", page: "reports-closing-stock" },
                      { key: "Alt + 0", desc: "Day Book Register", page: "reports-day-book" },
                    ].map((item, idx) => (
                      <div
                        key={idx}
                        onClick={() => { setPage(item.page); setIsShortcutsModalOpen(false); }}
                        className="flex items-center justify-between p-2 rounded-lg bg-card border border-border/50 hover:border-amber-500/50 cursor-pointer transition-all hover:bg-amber-500/5 group"
                      >
                        <span className="font-bold text-foreground group-hover:text-amber-600">{item.desc}</span>
                        <span className="px-2 py-0.5 bg-amber-500/10 text-amber-600 border border-amber-500/30 rounded font-black text-[11px]">{item.key}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Section 4: Masters & Actions */}
                <div className="space-y-3 bg-secondary/10 border border-border/60 p-4 rounded-2xl">
                  <h4 className="font-bold text-xs uppercase tracking-wider text-blue-600 border-b border-border pb-2 flex items-center gap-2">
                    <DbIcon size={14} /> 4. Master Setup (Ctrl + Key) & Universal Actions
                  </h4>
                  <div className="space-y-2">
                    {[
                      { key: "Ctrl + 1", desc: "Payment Voucher Console", page: "vouchers-payment" },
                      { key: "Ctrl + 2", desc: "Receipt Voucher Console", page: "vouchers-receipt" },
                      { key: "Ctrl + 3", desc: "Contra Voucher Console", page: "vouchers-contra" },
                      { key: "Ctrl + 4", desc: "Journal Voucher Console", page: "vouchers-journal" },
                      { key: "Ctrl + 5", desc: "All Vouchers Register", page: "vouchers-all" },
                      { key: "Ctrl + G", desc: "Groups Master", page: "master-accounts-groups" },
                      { key: "Ctrl + L", desc: "Ledgers Master", page: "master-accounts-ledger" },
                      { key: "Ctrl + U", desc: "Customer Master", page: "master-accounts-customer" },
                      { key: "Ctrl + B", desc: "Supplier Master", page: "master-accounts-supplier" },
                      { key: "Alt + Q", desc: "Categories Master", page: "master-inventory-categories" },
                      { key: "Ctrl + M", desc: "Unit Master", page: "master-inventory-unit" },
                      { key: "Ctrl + P", desc: "Packing Type Master", page: "master-inventory-packing" },
                      { key: "Alt + W", desc: "Godown Master Setup", page: "master-godowns" },
                      { key: "Ctrl + E", desc: "Users & Security Master", page: "master-users" },
                      { key: "Alt + Shift + V", desc: "Voice to Invoice Dictation (Sales & Purchase)", page: "sales-billing", triggerVoice: true },
                      { key: "Ctrl + Enter", desc: "Save / Submit Bill (All Consoles)", page: "" },
                      { key: "Enter", desc: "Move Focus to Next Input (In Forms)", page: "" },
                      { key: "Esc", desc: "Close Modal / Cancel", page: "" },
                    ].map((item, idx) => (
                      <div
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
                        className="flex items-center justify-between p-2 rounded-lg bg-card border border-border/50 hover:border-blue-500/50 cursor-pointer transition-all hover:bg-blue-500/5 group"
                      >
                        <span className="font-bold text-foreground group-hover:text-blue-600">{item.desc}</span>
                        <span className="px-2 py-0.5 bg-blue-500/10 text-blue-600 border border-blue-500/30 rounded font-black text-[11px]">{item.key}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3 border-t border-border bg-secondary/20 flex justify-between items-center text-xs font-mono">
              <span className="text-muted-foreground">Tip: Click any shortcut row above to navigate to that feature instantly!</span>
              <button
                type="button"
                onClick={() => setIsShortcutsModalOpen(false)}
                className="px-4 py-1.5 bg-primary text-primary-foreground font-bold rounded-lg shadow hover:opacity-90 transition-all"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
  );
}
