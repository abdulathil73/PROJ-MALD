import React, { useState, useEffect, useRef, useMemo } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import type { Customer, Supplier } from "../types";
import {
  parseOptionalCreditAmount,
  parseOptionalCreditDays,
  sanitizeCreditAmountInput,
  sanitizeCreditDaysInput,
} from "../utils/creditLimitUtils";
import {
  combineAddressWithCountry,
  DEFAULT_PARTNER_COUNTRY,
  findDuplicateGstMatches,
  normalizePartnerCountry,
} from "../utils/partnerGstUtils";
import { DuplicateGstWarningBanner } from "./DuplicateGstWarningBanner";

interface AddPartnerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (partner: {
    name: string;
    address: string;
    country?: string;
    email?: string;
    phone: string;
    whatsappNumber?: string;
    viberNumber?: string;
    gstNo: string;
    currency?: "USD" | "MVR" | string;
    creditLimitDays?: number;
    creditLimitAmount?: number;
  }) => Promise<boolean>;
  type: "Customer" | "Supplier";
  existingCustomers?: Customer[];
  existingSuppliers?: Supplier[];
}

function AddPartnerModal({
  isOpen,
  onClose,
  onSave,
  type,
  existingCustomers = [],
  existingSuppliers = [],
}: AddPartnerModalProps) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [country, setCountry] = useState(DEFAULT_PARTNER_COUNTRY);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [viberNumber, setViberNumber] = useState("");
  const [gstNo, setGstNo] = useState("");
  const [currency, setCurrency] = useState<"USD" | "MVR">("MVR");
  const [creditLimitDays, setCreditLimitDays] = useState<string>("");
  const [creditLimitAmount, setCreditLimitAmount] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  const duplicateGstMatches = useMemo(
    () =>
      findDuplicateGstMatches({
        gstNo,
        customers: existingCustomers,
        suppliers: existingSuppliers,
      }),
    [gstNo, existingCustomers, existingSuppliers]
  );

  const nameRef = useRef<HTMLInputElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);
  const countryRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const whatsappRef = useRef<HTMLInputElement>(null);
  const viberRef = useRef<HTMLInputElement>(null);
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

    const resolvedCountry = normalizePartnerCountry(country);
    const resolvedAddress = address.trim()
      ? combineAddressWithCountry([address], resolvedCountry)
      : "N/A";

    setSubmitting(true);
    const success = await onSave({
      name: name.trim(),
      address: resolvedAddress,
      country: resolvedCountry,
      email: email.trim(),
      phone: phone.trim(),
      ...(type === "Customer"
        ? {
            whatsappNumber: whatsappNumber.trim() || undefined,
            viberNumber: viberNumber.trim() || undefined,
          }
        : {}),
      gstNo: gstNo.trim().toUpperCase(),
      currency: type === "Supplier" ? currency : undefined,
      creditLimitDays: creditLimitDays === "" ? undefined : parseOptionalCreditDays(creditLimitDays),
      creditLimitAmount: creditLimitAmount === "" ? undefined : parseOptionalCreditAmount(creditLimitAmount)
    });
    setSubmitting(false);

    if (success) {
      setName("");
      setAddress("");
      setCountry(DEFAULT_PARTNER_COUNTRY);
      setEmail("");
      setPhone("");
      setWhatsappNumber("");
      setViberNumber("");
      setGstNo("");
      setCurrency("MVR");
      setCreditLimitDays("");
      setCreditLimitAmount("");
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[110] bg-[#0d1410]/55 flex items-center justify-center p-3 sm:p-4 overscroll-contain">
      <div className="bg-card border border-border rounded-lg shadow-xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-border bg-secondary/20 flex justify-between items-center shrink-0">
          <h3 className="font-semibold text-foreground font-serif text-sm">Register New {type}</h3>
          <button type="button" onClick={onClose} aria-label="Close dialog" className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] hover:bg-secondary rounded-lg text-muted-foreground cursor-pointer"><X size={16} /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 text-xs overflow-y-auto overscroll-contain">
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
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block font-mono text-muted-foreground mb-1">Office Address (Optional)</label>
              <input
                ref={addressRef}
                type="text" value={address} onChange={e => setAddress(e.target.value)}
                onKeyDown={e => handleKeyDown(e, countryRef)}
                placeholder="Full mailing address"
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-mono text-muted-foreground mb-1">Country</label>
              <input
                ref={countryRef}
                type="text" value={country} onChange={e => setCountry(e.target.value)}
                onKeyDown={e => handleKeyDown(e, emailRef)}
                placeholder="Maldives"
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none"
              />
            </div>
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
          {type === "Customer" ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-mono text-muted-foreground mb-1">Contact Number *</label>
                  <input
                    ref={phoneRef}
                    type="tel"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    onKeyDown={e => handleKeyDown(e, whatsappRef)}
                    placeholder="+960 777 0000"
                    required
                    className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-mono text-muted-foreground mb-1">WhatsApp Number</label>
                  <input
                    ref={whatsappRef}
                    type="tel"
                    value={whatsappNumber}
                    onChange={e => setWhatsappNumber(e.target.value)}
                    onKeyDown={e => handleKeyDown(e, viberRef)}
                    placeholder="+960 777 0000"
                    className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-mono text-muted-foreground mb-1">Viber Number</label>
                  <input
                    ref={viberRef}
                    type="tel"
                    value={viberNumber}
                    onChange={e => setViberNumber(e.target.value)}
                    onKeyDown={e => handleKeyDown(e, gstNoRef)}
                    placeholder="+960 777 0000"
                    className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block font-mono text-muted-foreground mb-1">GSTIN Number *</label>
                <input
                  ref={gstNoRef}
                  type="text"
                  value={gstNo}
                  onChange={e => setGstNo(e.target.value)}
                  placeholder="15-digit GSTIN"
                  required
                  className={`w-full px-3 py-2 border rounded-lg bg-input-background text-foreground focus:outline-none ${
                    duplicateGstMatches.length > 0 ? "border-amber-500 ring-1 ring-amber-500/30" : "border-border"
                  }`}
                />
                <DuplicateGstWarningBanner gstNo={gstNo} matches={duplicateGstMatches} />
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    className={`w-full px-3 py-2 border rounded-lg bg-input-background text-foreground focus:outline-none ${
                      duplicateGstMatches.length > 0 ? "border-amber-500 ring-1 ring-amber-500/30" : "border-border"
                    }`}
                  />
                </div>
              </div>
              <DuplicateGstWarningBanner gstNo={gstNo} matches={duplicateGstMatches} />
            </>
          )}
          {type === "Supplier" && (
            <div className="bg-primary/5 p-2.5 rounded-lg border border-primary/25 space-y-1.5">
              <label className="block tabular-nums text-[10px] text-primary font-bold uppercase">
                Billing & Purchase Currency *
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCurrency("USD")}
                  className={`py-1.5 px-3 rounded-lg border tabular-nums text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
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
                  className={`py-1.5 px-3 rounded-lg border tabular-nums text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                    currency === "MVR"
                      ? "bg-primary text-white border-primary/25 shadow-sm"
                      : "bg-input-background text-muted-foreground border-border hover:bg-secondary/40"
                  }`}
                >
                  <span>MVR</span>
                </button>
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-amber-500/5 p-2.5 rounded-lg border border-amber-500/20">
            <div>
              <label className="block tabular-nums text-[10px] text-amber-600 dark:text-amber-400 font-bold uppercase mb-1">Credit Limit (Days)</label>
              <input
                type="number"
                min={0}
                placeholder="e.g. 0, 15 or 30"
                value={creditLimitDays}
                onChange={e => setCreditLimitDays(sanitizeCreditDaysInput(e.target.value))}
                className="w-full px-3 py-1.5 border border-border rounded-lg bg-input-background text-foreground font-mono focus:outline-none"
              />
            </div>
            <div>
              <label className="block tabular-nums text-[10px] text-amber-600 dark:text-amber-400 font-bold uppercase mb-1">
                Credit Limit (Amount {type === "Supplier" ? (currency === "USD" ? "$" : "MVR") : "MVR"})
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                placeholder="e.g. 0 or 50000"
                value={creditLimitAmount}
                onChange={e => setCreditLimitAmount(sanitizeCreditAmountInput(e.target.value))}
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
