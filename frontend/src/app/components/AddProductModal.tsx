import React, { useState, useEffect, useRef } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import type { Category, Product } from "../types";
import {
  getAvailableMasterCategories
} from "../utils/appUtils";
import { Select, InlineTypeaheadSelect } from "./SearchableSelect";

interface AddProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (product: Omit<Product, "id" | "stock" | "godownStocks">) => Promise<boolean>;
}

function AddProductModal({ isOpen, onClose, onSave }: AddProductModalProps) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<Category>("Spices");
  const [unit, setUnit] = useState("kg");
  const [selectedPackingTypes, setSelectedPackingTypes] = useState<string[]>([]);
  const [buyPrice, setBuyPrice] = useState("");
  const [sellPrice, setSellPrice] = useState("");
  const [gstPercent, setGstPercent] = useState("12");
  const [isPerishable, setIsPerishable] = useState(false);
  const [expiryDays, setExpiryDays] = useState("30");
  const [submitting, setSubmitting] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const defaultPackingOptions = [
    "50kg Jute Sack", "25kg Commercial Bag", "10kg Carton Box", "5kg Sack",
    "1kg Vacuum Foil Pouch", "500g Retail Pouch", "250g Retail Pack", "100g Sample Pouch"
  ];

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

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Please enter product name");
      return;
    }
    if (!buyPrice || Number(buyPrice) <= 0) {
      toast.error("Please enter a valid buy price");
      return;
    }
    if (!sellPrice || Number(sellPrice) <= 0) {
      toast.error("Please enter a valid sell price");
      return;
    }

    setSubmitting(true);
    const success = await onSave({
      name: name.trim(),
      category,
      unit: unit.trim(),
      packingType: selectedPackingTypes.join(", "),
      packingTypes: selectedPackingTypes,
      buyPrice: Number(buyPrice),
      sellPrice: Number(sellPrice),
      gstPercent: Number(gstPercent),
      isPerishable,
      expiryDays: isPerishable ? Number(expiryDays) : 0
    });
    setSubmitting(false);

    if (success) {
      setName("");
      setSelectedPackingTypes([]);
      setBuyPrice("");
      setSellPrice("");
      setIsPerishable(false);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-[#0d1410]/55 flex items-center justify-center p-3 sm:p-4 overscroll-contain">
      <div className="bg-card border border-border rounded-lg shadow-xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-border bg-secondary/20 flex justify-between items-center shrink-0">
          <h3 className="font-semibold text-foreground font-serif text-sm">Register New Product</h3>
          <button type="button" onClick={onClose} aria-label="Close dialog" className="inline-flex items-center justify-center min-w-[34px] min-h-[34px] hover:bg-secondary rounded-lg text-muted-foreground cursor-pointer"><X size={16} /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 text-xs overflow-y-auto overscroll-contain">
          <div>
            <label className="block font-mono text-muted-foreground mb-1">Product Name</label>
            <input
              ref={nameRef}
              type="text" value={name} onChange={e => setName(e.target.value)}
              placeholder="e.g. Cardamom Bold"
              className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-mono text-muted-foreground mb-1">Category</label>
              <InlineTypeaheadSelect
                value={category}
                options={getAvailableMasterCategories()}
                onChange={val => setCategory(val as Category)}
                placeholder="Type letter (e.g. D)..."
                ariaLabel="Category"
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none focus:ring-2 focus:ring-ring font-semibold"
              />
            </div>
            <div>
              <label className="block font-mono text-muted-foreground mb-1">Stock Unit</label>
              <input
                type="text" value={unit} onChange={e => setUnit(e.target.value)}
                placeholder="e.g. kg"
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none font-semibold"
              />
            </div>
          </div>

          {/* Multiple Packing Types Selector */}
          <div className="space-y-1.5 border border-border/80 bg-secondary/10 p-3 rounded-lg">
            <label className="block tabular-nums text-xs text-foreground font-bold flex items-center justify-between">
              <span>Multiple Packing Types</span>
              <span className="text-[10px] text-blue-500 font-bold">{selectedPackingTypes.length} Selected</span>
            </label>
            <div className="grid grid-cols-2 gap-1.5 max-h-32 overflow-y-auto pt-1">
              {defaultPackingOptions.map(opt => {
                const isSelected = selectedPackingTypes.includes(opt);
                return (
                  <label key={opt} className={`flex items-center gap-1.5 p-1.5 rounded border text-[11px] tabular-nums cursor-pointer transition-all ${isSelected ? "bg-blue-600/15 border-blue-500 text-blue-900 dark:text-blue-200 font-bold" : "bg-card border-border hover:bg-secondary/40"}`}>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={e => {
                        if (e.target.checked) {
                          setSelectedPackingTypes(prev => [...prev, opt]);
                        } else {
                          setSelectedPackingTypes(prev => prev.filter(t => t !== opt));
                        }
                      }}
                      className="w-3 h-3 text-blue-600 rounded"
                    />
                    <span className="truncate">{opt}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-mono text-muted-foreground mb-1">Buy Price (MVR)</label>
              <input
                type="number" value={buyPrice} onChange={e => setBuyPrice(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none font-semibold"
              />
            </div>
            <div>
              <label className="block font-mono text-muted-foreground mb-1">Sell Price (MVR)</label>
              <input
                type="number" value={sellPrice} onChange={e => setSellPrice(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none font-semibold"
              />
            </div>
            <div>
              <label className="block font-mono text-muted-foreground mb-1">GST Tax (%)</label>
              <Select
                value={gstPercent} onChange={e => setGstPercent(e.target.value)}
                className="w-full px-2 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none font-bold text-primary"
              >
                <option value="0">0% (Exempt)</option>
                <option value="5">5% GST</option>
                <option value="8">8% GST</option>
                <option value="12">12% GST</option>
                <option value="18">18% GST</option>
                <option value="28">28% GST</option>
              </Select>
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-border pt-3">
            <span className="font-mono text-muted-foreground">Is Perishable Cargo?</span>
            <input
              type="checkbox" checked={isPerishable} onChange={e => setIsPerishable(e.target.checked)}
              className="w-4 h-4 text-primary focus:ring-primary border-border rounded"
            />
          </div>
          {isPerishable && (
            <div className="animate-in fade-in duration-100">
              <label className="block font-mono text-muted-foreground mb-1">Expiry Period (Days)</label>
              <input
                type="number" value={expiryDays} onChange={e => setExpiryDays(e.target.value)}
                placeholder="30"
                className="w-full px-3 py-2 border border-border rounded-lg bg-input-background text-foreground focus:outline-none"
              />
            </div>
          )}
          <button
            type="submit" disabled={submitting}
            className="w-full py-2 bg-primary text-primary-foreground font-semibold rounded-lg hover:opacity-90 transition-opacity flex items-center justify-center gap-1.5"
          >
            {submitting ? "Saving..." : "Save Product"}
          </button>
        </form>
      </div>
    </div>
  );
}


export default AddProductModal;
