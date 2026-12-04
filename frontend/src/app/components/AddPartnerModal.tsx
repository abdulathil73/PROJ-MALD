import React, { useState, useEffect, useRef } from "react";
import {
  X
} from "lucide-react";
import { toast } from "sonner";
import type { Customer, Supplier } from "../types";

interface AddPartnerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (partner: { name: string; address: string; phone: string; gstNo: string; currency?: "USD" | "MVR" | string; creditLimitDays?: number; creditLimitAmount?: number }) => Promise<boolean>;
  type: "Customer" | "Supplier";
}

function AddPartnerModal({ isOpen, onClose, onSave, type }: AddPartnerModalProps) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [gstNo, setGstNo] = useState("");
  const [currency, setCurrency] = useState<"USD" | "MVR">("MVR");
  const [creditLimitDays, setCreditLimitDays] = useState<number>(0);
  const [creditLimitAmount, setCreditLimitAmount] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);

  const nameRef = useRef<HTMLInputElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const gstNoRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        nameRef.current?.focus();
      }, 100);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener("keydown", handleEsc);
    }
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen, onClose]);

  const handleKeyDown = (e: React.KeyboardEvent, nextRef: React.RefObject<any>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      nextRef.current?.focus();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error(`Please enter ${type} name`);
      nameRef.current?.focus();
      return;
    }
    if (!email.trim()) {
      toast.error(`Please enter ${type} Email Address (Mandatory)!`);
      emailRef.current?.focus();
      return;
    }
    if (!phone.trim()) {
      toast.error(`Please enter ${type} Phone Number (Mandatory)!`);
      phoneRef.current?.focus();
      return;
    }
    if (!gstNo.trim()) {
      toast.error(`Please enter ${type} GST Number (Mandatory)!`);
      gstNoRef.current?.focus();
      return;
    }

    setSubmitting(true);
    const success = await onSave({
      name: name.trim(),
      address: address.trim() || "N/A",
      email: email.trim(),
      phone: phone.trim(),
      gstNo: gstNo.trim().toUpperCase(),
      currency: type === "Supplier" ? currency : undefined,
      creditLimitDays: creditLimitDays > 0 ? creditLimitDays : undefined,
      creditLimitAmount: creditLimitAmount > 0 ? creditLimitAmount : undefined
    });
    setSubmitting(false);

    if (success) {
      setName("");
      setAddress("");
      setEmail("");
      setPhone("");
      setGstNo("");
      setCurrency("MVR");
      setCreditLimitDays(0);
      setCreditLimitAmount(0);
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-55 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="px-5 py-4 border-b border-border bg-secondary/20 flex justify-between items-center">
          <h3 className="font-semibold text-foreground font-serif text-sm">Register New {type}</h3>
          <button type="button" onClick={onClose} className="p-1.5 hover:bg-secondary rounded-lg text-muted-foreground"><X size={16} /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div>
            <label className="block font-mono text-muted-foreground mb-1">{type} Name *</label>
            <input
              ref={nameRef}
              type="text" value={name} onChange={e => setName(e.target.value)}
              onKeyDown={e => handleKeyDown(e, addressRef)}
              placeholder={`e.g. Acme ${type} Ltd`}
              className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none"
            />
          </div>
          <div>
            <label className="block font-mono text-muted-foreground mb-1">Office Address (Optional)</label>
            <input
              ref={addressRef}
              type="text" value={address} onChange={e => setAddress(e.target.value)}
              onKeyDown={e => handleKeyDown(e, emailRef)}
              placeholder="Full mailing address"
              className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none"
            />
          </div>
          <div>
            <label className="block font-mono text-muted-foreground mb-1">Email Address *</label>
            <input
              ref={emailRef}
              type="email" value={email} onChange={e => setEmail(e.target.value)}
              onKeyDown={e => handleKeyDown(e, phoneRef)}
              placeholder="email@company.com"
              required
              className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-mono text-muted-foreground mb-1">Phone Number *</label>
              <input
                ref={phoneRef}
                type="text" value={phone} onChange={e => setPhone(e.target.value)}
                onKeyDown={e => handleKeyDown(e, gstNoRef)}
                placeholder="10-digit mobile or tel"
                required
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-mono text-muted-foreground mb-1">GSTIN Number *</label>
              <input
                ref={gstNoRef}
                type="text" value={gstNo} onChange={e => setGstNo(e.target.value)}
                placeholder="15-digit GSTIN"
                required
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none"
              />
            </div>
          </div>
          {type === "Supplier" && (
            <div className="bg-emerald-500/5 p-2.5 rounded-lg border border-emerald-500/20 space-y-1.5">
              <label className="block font-mono text-[10px] text-emerald-600 dark:text-emerald-400 font-bold uppercase">
                Billing & Purchase Currency *
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCurrency("USD")}
                  className={`py-1.5 px-3 rounded-lg border font-mono text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                    currency === "USD"
                      ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                      : "bg-input-background text-muted-foreground border-border hover:bg-secondary/40"
                  }`}
                >
                  <span>$</span> USD
                </button>
                <button
                  type="button"
                  onClick={() => setCurrency("MVR")}
                  className={`py-1.5 px-3 rounded-lg border font-mono text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                    currency === "MVR"
                      ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                      : "bg-input-background text-muted-foreground border-border hover:bg-secondary/40"
                  }`}
                >
                  <span>Rf</span> MVR
                </button>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 bg-amber-500/5 p-2.5 rounded-lg border border-amber-500/20">
            <div>
              <label className="block font-mono text-[10px] text-amber-600 dark:text-amber-400 font-bold uppercase mb-1">Credit Limit (Days)</label>
              <input
                type="number"
                placeholder="e.g. 15 or 30"
                value={creditLimitDays || ""}
                onChange={e => setCreditLimitDays(e.target.value === "" ? 0 : parseInt(e.target.value, 10) || 0)}
                className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground font-mono focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-mono text-[10px] text-amber-600 dark:text-amber-400 font-bold uppercase mb-1">
                Credit Limit (Amount {type === "Supplier" ? (currency === "USD" ? "$" : "Rf") : "MVR"})
              </label>
              <input
                type="number"
                step="0.01"
                placeholder="e.g. 50000"
                value={creditLimitAmount || ""}
                onChange={e => setCreditLimitAmount(e.target.value === "" ? 0 : parseFloat(e.target.value) || 0)}
                className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground font-mono focus:outline-none"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="w-1/2 py-2 bg-secondary text-secondary-foreground font-semibold rounded-lg hover:opacity-90 transition-opacity"
            >
              Skip / Use Existing
            </button>
            <button
              type="submit" disabled={submitting}
              className="w-1/2 py-2 bg-primary text-primary-foreground font-semibold rounded-lg hover:opacity-90 transition-opacity flex items-center justify-center gap-1.5"
            >
              {submitting ? "Saving..." : `Register ${type}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Printable Invoice Viewer Modal ─────────────────────────────────────────


export default AddPartnerModal;
