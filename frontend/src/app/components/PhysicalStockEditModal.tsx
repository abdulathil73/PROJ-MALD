import { useState, useMemo, useEffect, useRef } from "react";
import {
  X,
  Plus,
  Trash2,
  Search,
  Save,
  CircleCheck,
  AlertTriangle,
  Boxes,
  Calendar,
} from "lucide-react";
import { toast } from "sonner";
import type { Product } from "../types";
import { fmt } from "../utils/appUtils";
import { DDMMYYYYDateInput } from "./SharedWidgets";
import {
  evaluatePhysicalQtyExpression,
  formatISOToDDMMYYYY,
  getProductPackXMultiplier,
  hasQtyExpressionOperator,
  normalizeExpiryDateList,
  normalizeExpiryToISO,
  roundPhysicalQty,
  type PhysicalExpiryBatchSaved,
} from "../utils/physicalStockUtils";
import {
  extractEnteredItemsForRecord,
  isPhysicalStockRecordDraft,
  resolveItemAddedQty,
  type PhysicalStockExportRecordLike,
} from "../utils/physicalStockExcel";

export interface EditablePhysicalHistoryItemPayload {
  productId: string;
  productName: string;
  category: string;
  unit: string;
  pricePerUnit: number;
  addedQty: number;
  enteredPhysicalQty: number;
  unitQty?: number;
  packMultiplier?: number;
  packSpec?: string;
  systemStock?: number;
  expiryDate?: string;
  expiryDates?: string[];
  expiryBatches?: PhysicalExpiryBatchSaved[];
}

export interface EditableBatchRow {
  expiryDate: string;
  physicalRaw: string;
  unitRaw: string;
  effectiveQty: number;
  enteredPhysicalQty: number;
  unitQty: number | null;
}

export interface EditableRow {
  productId: string;
  productName: string;
  category: string;
  unit: string;
  pricePerUnit: number;
  isUnitQtyActive: boolean;
  packMultiplier: number | null;
  packSpec: string | null;
  systemStock: number;
  wasInitiallyEntered: boolean;
  batches: EditableBatchRow[];
}

export type PhysicalEditScopeFilter = "all" | "entered" | "unentered";

interface PhysicalStockEditModalProps {
  record: PhysicalStockExportRecordLike | null;
  godownLabel: string;
  products: Product[];
  isSubmitting: boolean;
  onClose: () => void;
  onSaveEdits: (
    items: EditablePhysicalHistoryItemPayload[],
    options: { completeDraft: boolean }
  ) => Promise<void>;
}

function makeEmptyBatch(isUnitQtyActive: boolean): EditableBatchRow {
  return {
    expiryDate: "",
    physicalRaw: "",
    unitRaw: "",
    effectiveQty: 0,
    enteredPhysicalQty: 0,
    unitQty: isUnitQtyActive ? 0 : null,
  };
}

export function getEditableRowTotalQty(row: EditableRow): number {
  return roundPhysicalQty(row.batches.reduce((s, b) => s + b.effectiveQty, 0));
}

export function hasEditableRowData(row: EditableRow): boolean {
  return (
    getEditableRowTotalQty(row) > 0 ||
    row.batches.some((b) => Boolean(String(b.expiryDate || "").trim()))
  );
}

/**
 * Builds the complete list of editable rows for ANY godown history entry:
 * - Includes EVERY item already entered in this godown's record (pinned at top with existing qtys & expiries)
 * - ALSO includes EVERY remaining master product in the company (A->Z) so any product can be
 *   searched, added, or edited in-place regardless of whether it was previously entered or not.
 */
export function buildEditableRowsForAllProducts(
  record: PhysicalStockExportRecordLike,
  products: Product[]
): EditableRow[] {
  const prodById = new Map((products || []).filter((p) => p && p.id).map((p) => [p.id, p]));
  const entered = extractEnteredItemsForRecord(record);
  const seenIds = new Set<string>();

  const enteredRows: EditableRow[] = [];

  for (const it of entered) {
    if (!it?.productId || seenIds.has(it.productId)) continue;
    seenIds.add(it.productId);

    const prod = prodById.get(it.productId);
    const packInfo = prod ? getProductPackXMultiplier(prod) : null;
    const mult =
      (typeof it.packMultiplier === "number" && it.packMultiplier > 0
        ? it.packMultiplier
        : packInfo?.multiplier) || null;
    const spec = it.packSpec || packInfo?.spec || null;
    const isUnitQtyActive = Boolean(mult && mult > 0);
    const pricePerUnit =
      typeof it.pricePerUnit === "number" && it.pricePerUnit > 0
        ? it.pricePerUnit
        : Number(prod?.buyPrice) || 0;

    const savedBatches = Array.isArray(it.expiryBatches)
      ? it.expiryBatches.filter(
          (b) => b && (Boolean(b.expiryDate) || (Number(b.effectiveQty) || 0) > 0)
        )
      : [];

    let batches: EditableBatchRow[] = [];

    if (savedBatches.length > 0) {
      batches = savedBatches.map((b) => {
        const eff = Math.max(0, roundPhysicalQty(Number(b.effectiveQty) || 0));
        if (isUnitQtyActive && mult) {
          const uQty =
            typeof b.unitQty === "number" && b.unitQty > 0
              ? roundPhysicalQty(b.unitQty)
              : eff;
          const pQty =
            typeof b.enteredPhysicalQty === "number" && b.enteredPhysicalQty > 0
              ? roundPhysicalQty(b.enteredPhysicalQty)
              : uQty > 0
              ? roundPhysicalQty(uQty / mult)
              : 0;
          return {
            expiryDate: normalizeExpiryToISO(b.expiryDate),
            physicalRaw: pQty > 0 ? String(pQty) : "",
            unitRaw: uQty > 0 ? String(uQty) : "",
            effectiveQty: uQty,
            enteredPhysicalQty: pQty,
            unitQty: uQty,
          };
        }
        const pQty =
          typeof b.enteredPhysicalQty === "number" && b.enteredPhysicalQty > 0
            ? roundPhysicalQty(b.enteredPhysicalQty)
            : eff;
        return {
          expiryDate: normalizeExpiryToISO(b.expiryDate),
          physicalRaw: pQty > 0 ? String(pQty) : "",
          unitRaw: "",
          effectiveQty: pQty,
          enteredPhysicalQty: pQty,
          unitQty: null,
        };
      });
    } else {
      const addedQty = resolveItemAddedQty(it);
      const expiries = normalizeExpiryDateList([
        ...(Array.isArray(it.expiryDates) ? it.expiryDates : []),
        it.expiryDate,
      ]);
      const primaryExp = expiries[0] || "";
      if (isUnitQtyActive && mult) {
        const uQty =
          typeof it.unitQty === "number" && it.unitQty > 0
            ? roundPhysicalQty(it.unitQty)
            : addedQty;
        const pQty =
          typeof it.enteredPhysicalQty === "number" && it.enteredPhysicalQty > 0
            ? roundPhysicalQty(it.enteredPhysicalQty)
            : uQty > 0
            ? roundPhysicalQty(uQty / mult)
            : 0;
        batches.push({
          expiryDate: primaryExp,
          physicalRaw: pQty > 0 ? String(pQty) : "",
          unitRaw: uQty > 0 ? String(uQty) : "",
          effectiveQty: uQty,
          enteredPhysicalQty: pQty,
          unitQty: uQty,
        });
      } else {
        batches.push({
          expiryDate: primaryExp,
          physicalRaw: addedQty > 0 ? String(addedQty) : "",
          unitRaw: "",
          effectiveQty: addedQty,
          enteredPhysicalQty: addedQty,
          unitQty: null,
        });
      }
      for (let i = 1; i < expiries.length; i++) {
        batches.push({
          expiryDate: expiries[i],
          physicalRaw: "",
          unitRaw: "",
          effectiveQty: 0,
          enteredPhysicalQty: 0,
          unitQty: isUnitQtyActive ? 0 : null,
        });
      }
    }

    if (batches.length === 0) {
      batches.push(makeEmptyBatch(isUnitQtyActive));
    }

    enteredRows.push({
      productId: it.productId,
      productName: it.productName || prod?.name || "Product",
      category: it.category || prod?.category || "General",
      unit: it.unit || prod?.unit || "unit",
      pricePerUnit,
      isUnitQtyActive,
      packMultiplier: mult,
      packSpec: spec,
      systemStock: Number(it.systemStock ?? 0),
      wasInitiallyEntered: true,
      batches,
    });
  }

  // Append all remaining master products (sorted A->Z) so EVERY product is editable in every godown
  const unenteredRows: EditableRow[] = (products || [])
    .filter((p) => p && p.id && p.name && !seenIds.has(p.id))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }))
    .map((prod) => {
      seenIds.add(prod.id);
      const packInfo = getProductPackXMultiplier(prod);
      const isUnitQtyActive = Boolean(packInfo);
      return {
        productId: prod.id,
        productName: prod.name,
        category: prod.category || "General",
        unit: prod.unit || "KG",
        pricePerUnit: Number(prod.buyPrice) || 0,
        isUnitQtyActive,
        packMultiplier: packInfo?.multiplier ?? null,
        packSpec: packInfo?.spec ?? null,
        systemStock: 0,
        wasInitiallyEntered: false,
        batches: [makeEmptyBatch(isUnitQtyActive)],
      };
    });

  return [...enteredRows, ...unenteredRows];
}

export function filterEditablePhysicalRows(
  rows: EditableRow[],
  query: string,
  scope: PhysicalEditScopeFilter
): EditableRow[] {
  const q = query.trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  return rows.filter((r) => {
    const active = hasEditableRowData(r);
    if (scope === "entered" && !active) return false;
    if (scope === "unentered" && active) return false;
    if (tokens.length === 0) return true;
    const haystack = `${r.productName} ${r.category} ${r.unit} ${r.packSpec || ""}`.toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  });
}

export function buildPhysicalEditSavePayload(
  rows: EditableRow[]
): EditablePhysicalHistoryItemPayload[] {
  const out: EditablePhysicalHistoryItemPayload[] = [];
  for (const r of rows) {
    const totalAdded = roundPhysicalQty(r.batches.reduce((s, b) => s + b.effectiveQty, 0));
    const totalEnteredPhy = roundPhysicalQty(
      r.batches.reduce((s, b) => s + b.enteredPhysicalQty, 0)
    );
    const totalUnit = r.isUnitQtyActive
      ? roundPhysicalQty(r.batches.reduce((s, b) => s + (b.unitQty ?? 0), 0))
      : undefined;
    const validExpiries = normalizeExpiryDateList(r.batches.map((b) => b.expiryDate));
    if (totalAdded <= 0 && validExpiries.length === 0) continue;

    const savedBatches: PhysicalExpiryBatchSaved[] = r.batches
      .filter((b) => b.effectiveQty > 0 || Boolean(b.expiryDate))
      .map((b) => ({
        expiryDate: b.expiryDate || undefined,
        enteredPhysicalQty: b.enteredPhysicalQty,
        ...(r.isUnitQtyActive ? { unitQty: b.unitQty ?? 0 } : {}),
        effectiveQty: b.effectiveQty,
      }));

    out.push({
      productId: r.productId,
      productName: r.productName,
      category: r.category,
      unit: r.unit,
      pricePerUnit: r.pricePerUnit,
      addedQty: totalAdded,
      enteredPhysicalQty: totalEnteredPhy,
      ...(r.isUnitQtyActive
        ? {
            unitQty: totalUnit,
            packMultiplier: r.packMultiplier ?? undefined,
            packSpec: r.packSpec ?? undefined,
          }
        : {}),
      systemStock: r.systemStock,
      expiryDate: validExpiries[0] || undefined,
      expiryDates: validExpiries.length > 0 ? validExpiries : undefined,
      expiryBatches: savedBatches.length > 0 ? savedBatches : undefined,
    });
  }
  return out;
}

const INITIAL_MODAL_ROW_LIMIT = 80;

export function PhysicalStockEditModal({
  record,
  godownLabel,
  products,
  isSubmitting,
  onClose,
  onSaveEdits,
}: PhysicalStockEditModalProps) {
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [scopeFilter, setScopeFilter] = useState<PhysicalEditScopeFilter>("all");
  const [showDropdown, setShowDropdown] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState<number>(INITIAL_MODAL_ROW_LIMIT);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const qtyInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (!record) return;
    setRows(buildEditableRowsForAllProducts(record, products));
    setSearchQuery("");
    setScopeFilter("all");
    setShowDropdown(false);
    setVisibleLimit(INITIAL_MODAL_ROW_LIMIT);
  }, [record?.id]);

  useEffect(() => {
    setVisibleLimit(INITIAL_MODAL_ROW_LIMIT);
  }, [searchQuery, scopeFilter]);

  useEffect(() => {
    if (!showDropdown) return;
    const onOutside = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [showDropdown]);

  const isDraft = record ? isPhysicalStockRecordDraft(record) : false;

  // Quick-jump dropdown matches ALL products (entered + un-entered) whenever user searches
  const dropdownMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    return rows
      .filter((r) => {
        const hay = `${r.productName} ${r.category} ${r.unit} ${r.packSpec || ""}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .sort((a, b) => {
        // Put startsWith hits first, then entered items, then A->Z
        const aStarts = a.productName.toLowerCase().startsWith(q) ? 0 : 1;
        const bStarts = b.productName.toLowerCase().startsWith(q) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        const aHas = hasEditableRowData(a) ? 0 : 1;
        const bHas = hasEditableRowData(b) ? 0 : 1;
        if (aHas !== bHas) return aHas - bHas;
        return a.productName.localeCompare(b.productName, undefined, { numeric: true, sensitivity: "base" });
      })
      .slice(0, 40);
  }, [rows, searchQuery]);

  const filteredRows = useMemo(
    () => filterEditablePhysicalRows(rows, searchQuery, scopeFilter),
    [rows, searchQuery, scopeFilter]
  );

  const visibleRows = useMemo(
    () => (filteredRows.length > visibleLimit ? filteredRows.slice(0, visibleLimit) : filteredRows),
    [filteredRows, visibleLimit]
  );

  const totals = useMemo(() => {
    let totalQty = 0;
    let totalVal = 0;
    let nonZeroItems = 0;
    let enteredRowsCount = 0;
    for (const r of rows) {
      const rowQty = getEditableRowTotalQty(r);
      if (rowQty > 0) nonZeroItems += 1;
      if (hasEditableRowData(r)) enteredRowsCount += 1;
      totalQty += rowQty;
      totalVal += rowQty * r.pricePerUnit;
    }
    return {
      totalProducts: rows.length,
      enteredRowsCount,
      unenteredRowsCount: Math.max(0, rows.length - enteredRowsCount),
      nonZeroItems,
      totalQty: roundPhysicalQty(totalQty),
      totalVal,
    };
  }, [rows]);

  if (!record) return null;

  const updateRowBatch = (
    productId: string,
    batchIdx: number,
    updater: (b: EditableBatchRow, row: EditableRow) => EditableBatchRow
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.productId !== productId) return row;
        const nextBatches = row.batches.map((b, idx) =>
          idx === batchIdx ? updater(b, row) : b
        );
        return { ...row, batches: nextBatches };
      })
    );
  };

  const handlePhysicalChange = (productId: string, batchIdx: number, raw: string) => {
    updateRowBatch(productId, batchIdx, (b, row) => {
      if (!raw.trim()) {
        return {
          ...b,
          physicalRaw: "",
          unitRaw: "",
          enteredPhysicalQty: 0,
          unitQty: row.isUnitQtyActive ? 0 : null,
          effectiveQty: 0,
        };
      }
      const evaluated = evaluatePhysicalQtyExpression(raw);
      if (evaluated === null) {
        return { ...b, physicalRaw: raw };
      }
      if (row.isUnitQtyActive && row.packMultiplier) {
        const uQty = roundPhysicalQty(evaluated * row.packMultiplier);
        return {
          ...b,
          physicalRaw: raw,
          unitRaw: uQty > 0 ? String(uQty) : "",
          enteredPhysicalQty: evaluated,
          unitQty: uQty,
          effectiveQty: uQty,
        };
      }
      return {
        ...b,
        physicalRaw: raw,
        enteredPhysicalQty: evaluated,
        effectiveQty: evaluated,
      };
    });
  };

  const handlePhysicalBlur = (productId: string, batchIdx: number) => {
    updateRowBatch(productId, batchIdx, (b) => {
      const evaluated = evaluatePhysicalQtyExpression(b.physicalRaw);
      if (evaluated === null || evaluated <= 0) {
        return {
          ...b,
          physicalRaw: "",
          unitRaw: "",
          enteredPhysicalQty: 0,
          unitQty: b.unitQty !== null ? 0 : null,
          effectiveQty: 0,
        };
      }
      return {
        ...b,
        physicalRaw: String(evaluated),
      };
    });
  };

  const handleUnitChange = (productId: string, batchIdx: number, raw: string) => {
    updateRowBatch(productId, batchIdx, (b, row) => {
      if (!row.isUnitQtyActive || !row.packMultiplier) return b;
      if (!raw.trim()) {
        return {
          ...b,
          unitRaw: "",
          physicalRaw: "",
          unitQty: 0,
          enteredPhysicalQty: 0,
          effectiveQty: 0,
        };
      }
      const evaluated = evaluatePhysicalQtyExpression(raw);
      if (evaluated === null) {
        return { ...b, unitRaw: raw };
      }
      const pQty = evaluated > 0 ? roundPhysicalQty(evaluated / row.packMultiplier) : 0;
      return {
        ...b,
        unitRaw: raw,
        physicalRaw: pQty > 0 ? String(pQty) : "",
        unitQty: evaluated,
        enteredPhysicalQty: pQty,
        effectiveQty: evaluated,
      };
    });
  };

  const handleUnitBlur = (productId: string, batchIdx: number) => {
    updateRowBatch(productId, batchIdx, (b) => {
      const evaluated = evaluatePhysicalQtyExpression(b.unitRaw);
      if (evaluated === null || evaluated <= 0) {
        return {
          ...b,
          unitRaw: "",
          physicalRaw: "",
          unitQty: 0,
          enteredPhysicalQty: 0,
          effectiveQty: 0,
        };
      }
      return {
        ...b,
        unitRaw: String(evaluated),
      };
    });
  };

  const handleExpiryChange = (productId: string, batchIdx: number, iso: string) => {
    updateRowBatch(productId, batchIdx, (b) => ({ ...b, expiryDate: iso }));
  };

  const handleAddBatch = (productId: string) => {
    setRows((prev) =>
      prev.map((row) =>
        row.productId !== productId
          ? row
          : {
              ...row,
              batches: [...row.batches, makeEmptyBatch(row.isUnitQtyActive)],
            }
      )
    );
  };

  const handleRemoveBatch = (productId: string, batchIdx: number) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.productId !== productId) return row;
        const next = row.batches.filter((_, i) => i !== batchIdx);
        return {
          ...row,
          batches: next.length > 0 ? next : [makeEmptyBatch(row.isUnitQtyActive)],
        };
      })
    );
  };

  // Clearing a product resets its qty & expiry in this godown entry to 0 while keeping it editable in the list
  const handleClearProductRow = (productId: string) => {
    setRows((prev) =>
      prev.map((row) =>
        row.productId !== productId
          ? row
          : {
              ...row,
              batches: [makeEmptyBatch(row.isUnitQtyActive)],
            }
      )
    );
  };

  const handleJumpToProduct = (target: EditableRow) => {
    setScopeFilter("all");
    setSearchQuery(target.productName);
    setShowDropdown(false);
    setTimeout(() => {
      const el = qtyInputRefs.current[target.productId];
      if (el) {
        el.focus();
        el.select();
      }
    }, 30);
  };

  const handleSubmit = async (completeDraft: boolean) => {
    const payload = buildPhysicalEditSavePayload(rows);
    if (completeDraft && payload.length === 0) {
      toast.error("Add at least one item with a quantity before completing & posting this draft.");
      return;
    }
    await onSaveEdits(payload, { completeDraft });
  };

  const fmtQty = (n: number) =>
    Number.isInteger(n) ? n.toLocaleString("en-US") : Number(n.toFixed(2)).toLocaleString("en-US");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[1px] p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Edit Physical Stock Entry"
    >
      <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-border bg-secondary/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Boxes size={17} className="text-primary" />
            <h2 className="text-sm font-semibold text-foreground">
              Edit Physical Stock Entry
            </h2>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-card border border-border text-foreground tabular-nums">
              <Calendar size={11} className="text-primary" />
              {formatISOToDDMMYYYY(record.date) || record.date}
            </span>
            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-primary/10 text-primary border border-primary/25">
              {godownLabel}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                isDraft
                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35"
                  : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35"
              }`}
            >
              {isDraft ? "Draft (Pending Post)" : "Posted & Synced"}
            </span>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close edit modal"
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer disabled:opacity-50"
          >
            <X size={16} />
          </button>
        </div>

        {/* Context Banner */}
        <div
          className={`px-4 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 ${
            isDraft
              ? "bg-amber-500/10 border-amber-500/25 text-amber-800 dark:text-amber-300"
              : "bg-primary/5 border-border text-muted-foreground"
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {isDraft && <AlertTriangle size={13} className="shrink-0" />}
            {isDraft
              ? `Pending draft — all ${totals.totalProducts} products are shown below so you can edit existing counts or add missing ones, then click "Complete & Post" to add stock to ${godownLabel}.`
              : `All ${totals.totalProducts} products are editable below (entered & not yet entered). Saving automatically adjusts live ${godownLabel} stock and updates this history record.`}
          </span>
          <span className="font-semibold text-foreground tabular-nums shrink-0">
            {totals.nonZeroItems} active items · +{fmtQty(totals.totalQty)} qty · {fmt(totals.totalVal)}
          </span>
        </div>

        {/* Unified All-Products Search & Scope Filter Toolbar */}
        <div className="px-4 py-2.5 border-b border-border bg-card flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div ref={searchWrapRef} className="relative flex-1 min-w-[220px]">
            <Search size={14} className="absolute left-3 top-2.5 text-primary" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                const next = e.target.value;
                setSearchQuery(next);
                setShowDropdown(next.trim().length > 0);
                if (next.trim().length > 0 && scopeFilter !== "all") {
                  setScopeFilter("all");
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && dropdownMatches.length > 0) {
                  e.preventDefault();
                  handleJumpToProduct(dropdownMatches[0]);
                } else if (e.key === "Escape") {
                  setShowDropdown(false);
                }
              }}
              placeholder={`Search all ${totals.totalProducts} products (entered or not entered)...`}
              aria-label="Search all products to edit"
              className="w-full pl-8 pr-8 py-1.5 border border-primary/35 rounded-md bg-input-background text-foreground text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setShowDropdown(false);
                }}
                aria-label="Clear product search"
                className="absolute right-2 top-2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X size={13} />
              </button>
            )}
            {showDropdown && dropdownMatches.length > 0 && (
              <ul className="absolute z-50 mt-1 left-0 right-0 max-h-60 overflow-y-auto bg-card border border-border rounded-lg shadow-xl py-1 text-xs">
                {dropdownMatches.map((row) => {
                  const rowQty = getEditableRowTotalQty(row);
                  const isEntered = hasEditableRowData(row);
                  return (
                    <li
                      key={row.productId}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleJumpToProduct(row)}
                      className="px-3 py-1.5 hover:bg-primary hover:text-primary-foreground cursor-pointer flex items-center justify-between gap-2 group"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="truncate font-medium">{row.productName}</span>
                        <span className="text-[10px] opacity-75 shrink-0">
                          {row.category.toUpperCase()} ({row.unit})
                        </span>
                      </div>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded font-semibold shrink-0 tabular-nums ${
                          isEntered
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 group-hover:bg-white/20 group-hover:text-white"
                            : "bg-secondary text-muted-foreground group-hover:bg-white/15 group-hover:text-white/90"
                        }`}
                      >
                        {isEntered ? `Entered: +${fmtQty(rowQty)} ${row.unit}` : "Not entered"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            {(
              [
                { id: "all" as const, label: `All (${totals.totalProducts})` },
                { id: "entered" as const, label: `Entered (${totals.enteredRowsCount})` },
                { id: "unentered" as const, label: `Not Entered (${totals.unenteredRowsCount})` },
              ]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScopeFilter(tab.id)}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer tabular-nums ${
                  scopeFilter === tab.id
                    ? "bg-primary text-primary-foreground border-primary shadow-xs"
                    : "bg-secondary/40 text-muted-foreground border-border hover:bg-secondary hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Editable Items Table */}
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-secondary/70 border-b border-border text-muted-foreground sticky top-0 z-10">
              <tr>
                <th className="px-3 py-2 w-10">#</th>
                <th className="px-3 py-2 min-w-[200px]">Product</th>
                <th className="px-3 py-2 text-center w-28">Unit Qty</th>
                <th className="px-3 py-2 text-center w-28">Physical Entered</th>
                <th className="px-3 py-2 min-w-[195px]">Expiry Date(s)</th>
                <th className="px-3 py-2 text-right w-32">Total Qty &amp; Amt</th>
                <th className="px-2 py-2 text-center w-12">Clear</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground text-xs">
                    No products match your search.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row, rIdx) => {
                  const rowTotalQty = getEditableRowTotalQty(row);
                  const rowHasData = hasEditableRowData(row);
                  const rowTotalVal = rowTotalQty * row.pricePerUnit;
                  return (
                    <tr
                      key={row.productId}
                      className={`align-top transition-colors ${
                        rowHasData ? "bg-emerald-500/[0.04] hover:bg-emerald-500/[0.08]" : "hover:bg-secondary/30"
                      }`}
                    >
                      <td className="px-3 py-2.5 text-muted-foreground tabular-nums">{rIdx + 1}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-foreground flex items-center gap-1.5 flex-wrap">
                          <span>{row.productName}</span>
                          {rowHasData && (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[9.5px] font-bold">
                              Entered
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground flex items-center gap-1.5 flex-wrap">
                          <span>{row.category.toUpperCase()}</span>
                          <span>·</span>
                          <span>{row.unit}</span>
                          {row.packSpec && (
                            <span className="px-1 py-0.2 rounded bg-primary/10 text-primary font-mono text-[10px]">
                              {row.packSpec} (×{row.packMultiplier})
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Unit Qty */}
                      <td className="px-3 py-2 text-center">
                        <div className="inline-flex flex-col items-center gap-1.5">
                          {row.batches.map((b, bIdx) => {
                            if (!row.isUnitQtyActive) {
                              return (
                                <div key={`u-${bIdx}`} className="h-8 flex items-center">
                                  <input
                                    type="text"
                                    disabled
                                    readOnly
                                    tabIndex={-1}
                                    value="—"
                                    className="w-24 px-2 py-1 bg-secondary/40 border border-border/60 rounded text-center text-xs text-muted-foreground opacity-55 cursor-not-allowed"
                                  />
                                </div>
                              );
                            }
                            const exprPreview = hasQtyExpressionOperator(b.unitRaw)
                              ? evaluatePhysicalQtyExpression(b.unitRaw)
                              : null;
                            return (
                              <div key={`u-${bIdx}`} className="flex flex-col items-center">
                                <input
                                  ref={
                                    bIdx === 0
                                      ? (el) => {
                                          qtyInputRefs.current[row.productId] = el;
                                        }
                                      : undefined
                                  }
                                  type="text"
                                  value={b.unitRaw}
                                  onChange={(e) => handleUnitChange(row.productId, bIdx, e.target.value)}
                                  onBlur={() => handleUnitBlur(row.productId, bIdx)}
                                  aria-label={`Edit Unit Qty for ${row.productName}`}
                                  placeholder="0"
                                  className="w-24 h-8 px-2 py-1 bg-input-background border border-primary/40 rounded text-center tabular-nums font-semibold text-xs text-primary focus:outline-none focus:ring-2 focus:ring-ring"
                                />
                                {exprPreview !== null && (
                                  <span className="text-[10px] font-mono text-primary">= {exprPreview}</span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </td>

                      {/* Physical Entered */}
                      <td className="px-3 py-2 text-center">
                        <div className="inline-flex flex-col items-center gap-1.5">
                          {row.batches.map((b, bIdx) => {
                            const exprPreview = hasQtyExpressionOperator(b.physicalRaw)
                              ? evaluatePhysicalQtyExpression(b.physicalRaw)
                              : null;
                            return (
                              <div key={`p-${bIdx}`} className="flex flex-col items-center">
                                <input
                                  ref={
                                    bIdx === 0 && !row.isUnitQtyActive
                                      ? (el) => {
                                          qtyInputRefs.current[row.productId] = el;
                                        }
                                      : undefined
                                  }
                                  type="text"
                                  value={b.physicalRaw}
                                  onChange={(e) => handlePhysicalChange(row.productId, bIdx, e.target.value)}
                                  onBlur={() => handlePhysicalBlur(row.productId, bIdx)}
                                  aria-label={`Edit Physical Entered for ${row.productName}`}
                                  placeholder="0"
                                  className="w-24 h-8 px-2 py-1 bg-input-background border border-border rounded text-center tabular-nums font-semibold text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                                />
                                {exprPreview !== null && (
                                  <span className="text-[10px] font-mono text-primary">= {exprPreview}</span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </td>

                      {/* Expiry Date(s) */}
                      <td className="px-3 py-2">
                        <div className="space-y-1.5">
                          {row.batches.map((b, bIdx) => {
                            const isLast = bIdx === row.batches.length - 1;
                            return (
                              <div key={`e-${bIdx}`} className="h-8 flex items-center gap-1">
                                <DDMMYYYYDateInput
                                  allowClear
                                  value={b.expiryDate}
                                  onChange={(val) => handleExpiryChange(row.productId, bIdx, val)}
                                  wrapperClassName="w-36"
                                  ariaLabel={`Edit expiry date ${bIdx + 1} for ${row.productName}`}
                                  className="w-full px-2 py-1 bg-input-background border border-border rounded text-xs tabular-nums font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                                />
                                {row.batches.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveBatch(row.productId, bIdx)}
                                    title="Remove expiry batch"
                                    className="w-6 h-6 shrink-0 inline-flex items-center justify-center rounded border border-border bg-card hover:bg-destructive/10 hover:text-destructive text-muted-foreground cursor-pointer"
                                  >
                                    <X size={11} />
                                  </button>
                                )}
                                {isLast && (
                                  <button
                                    type="button"
                                    onClick={() => handleAddBatch(row.productId)}
                                    title="Add another expiry date batch"
                                    className="w-6 h-6 shrink-0 inline-flex items-center justify-center rounded border border-primary/35 bg-primary/10 hover:bg-primary hover:text-primary-foreground text-primary cursor-pointer"
                                  >
                                    <Plus size={11} />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </td>

                      {/* Row Total */}
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        <div className={`font-semibold ${rowTotalQty > 0 ? "text-primary" : "text-muted-foreground"}`}>
                          {rowTotalQty > 0 ? `+${fmtQty(rowTotalQty)} ${row.unit}` : `0 ${row.unit}`}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground">{fmt(rowTotalVal)}</div>
                      </td>

                      {/* Clear Row */}
                      <td className="px-2 py-2.5 text-center">
                        <button
                          type="button"
                          disabled={!rowHasData}
                          onClick={() => handleClearProductRow(row.productId)}
                          title={
                            rowHasData
                              ? `Clear ${row.productName} count (sets qty to 0 in this entry)`
                              : `${row.productName} has no quantity entered`
                          }
                          aria-label={`Clear ${row.productName}`}
                          className="p-1.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>

          {filteredRows.length > visibleRows.length && (
            <div className="px-4 py-2.5 border-t border-border bg-secondary/25 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-muted-foreground tabular-nums">
                Showing <strong className="text-foreground">{visibleRows.length}</strong> of{" "}
                <strong className="text-foreground">{filteredRows.length}</strong> products (type in Search above to jump instantly)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((n) => n + 100)}
                  className="px-2.5 py-1 rounded-md border border-border bg-card hover:bg-secondary text-foreground text-xs font-medium cursor-pointer"
                >
                  Show +100 more
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleLimit(filteredRows.length)}
                  className="px-2.5 py-1 rounded-md border border-primary/35 bg-primary/10 hover:bg-primary hover:text-primary-foreground text-primary text-xs font-semibold cursor-pointer"
                >
                  Show all ({filteredRows.length})
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-border bg-secondary/40 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-muted-foreground">
            Tip: Supports <span className="font-mono text-foreground">20+20</span> math in Qty boxes and multiple expiry dates via <span className="font-semibold text-primary">+</span>.
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-3 py-1.5 rounded-md border border-border bg-card hover:bg-secondary text-foreground text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>

            {isDraft ? (
              <>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleSubmit(false)}
                  className="px-3.5 py-1.5 rounded-md border border-amber-500/45 bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Save size={13} />
                  {isSubmitting ? "Saving..." : "Save Draft Changes"}
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleSubmit(true)}
                  className="px-3.5 py-1.5 rounded-md bg-primary text-primary-foreground hover:opacity-95 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CircleCheck size={14} />
                  {isSubmitting ? "Posting..." : `Complete & Post to ${godownLabel}`}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSubmit(false)}
                className="px-4 py-1.5 rounded-md bg-primary text-primary-foreground hover:opacity-95 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save size={14} />
                {isSubmitting ? "Updating stock..." : `Save & Update ${godownLabel} Stock`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default PhysicalStockEditModal;
