import { useRef, useState } from "react";
import { Camera, Check, ImagePlus, Loader2, Replace, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type { InvoiceItem, Product, StockEntry } from "../types";

type Status = "delivered" | "not_delivered" | "";

interface Props {
  entry: StockEntry;
  items: InvoiceItem[];
  products: Product[];
  readOnly?: boolean;
  /** "Received" for goods receipt notes, "Delivered" for sales delivery notes. */
  verb: "Received" | "Delivered";
  /** Show the photo column (delivery notes). Goods receipt notes have no photo. */
  allowPhoto?: boolean;
  onUpdateStatus?: (id: string, status: Status, godown?: string, productId?: string, itemIndex?: number) => void;
  onUpdatePhoto?: (id: string, itemIndex: number, url: string) => void;
}

/** How many of an entry's products are received / delivered: "all", "partial" or "none". */
export function deliveryProgress(e: StockEntry): "all" | "partial" | "none" {
  const items: any[] = e.items && e.items.length > 0
    ? e.items
    : e.productId && e.quantity
      ? [{ productId: e.productId, godown: e.godown || "A", deliveryStatus: e.deliveryStatus }]
      : [];
  if (items.length === 0) return "none";
  const done = items.filter((it, idx) => {
    const st = it.deliveryStatus || e.productDeliveryStatus?.[`${idx}`] || e.productDeliveryStatus?.[`${it.productId}_${idx}`] || e.productDeliveryStatus?.[it.productId] || e.godownDeliveryStatus?.[it.godown || "A"] || e.deliveryStatus;
    return st === "delivered";
  }).length;
  return done === items.length ? "all" : done > 0 ? "partial" : "none";
}

/** Row background for the history list: partly done = light red, fully done = light blue, nothing done = unchanged. */
export function deliveryRowTint(e: StockEntry): string {
  const p = deliveryProgress(e);
  return p === "all" ? "bg-sky-100 dark:bg-sky-500/15" : p === "partial" ? "bg-red-100 dark:bg-red-500/15" : "";
}

/** Shrink a phone photo to at most 1600px / JPEG before upload, so uploads stay small and fast. */
async function compressImage(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) throw new Error("Please choose a JPG, PNG or WEBP photo.");
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file; // browser could not decode it: let the server validate the original
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b || file), "image/jpeg", 0.82));
}

/** One row per product: details, received/delivered approval, and a photo of the delivery in the last column. */
export default function DeliveryItemsTable({ entry, items, products, readOnly, verb, allowPhoto = true, onUpdateStatus, onUpdatePhoto }: Props) {
  const [busyIdx, setBusyIdx] = useState<number | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingIdx = useRef<number>(0);
  const notVerb = `Not ${verb}`;

  const statusOf = (item: InvoiceItem, idx: number, godown: string): Status =>
    (item.deliveryStatus ||
      entry.productDeliveryStatus?.[`${idx}`] ||
      entry.productDeliveryStatus?.[`${item.productId}_${idx}`] ||
      entry.productDeliveryStatus?.[item.productId] ||
      entry.godownDeliveryStatus?.[godown] ||
      entry.deliveryStatus ||
      "not_delivered") as Status;

  const chooseFile = (idx: number) => {
    pendingIdx.current = idx;
    fileRef.current?.click();
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const idx = pendingIdx.current;
    setBusyIdx(idx);
    try {
      const blob = await compressImage(file);
      const form = new FormData();
      form.append("photo", blob, "delivery.jpg");
      const res = await fetch("/api/uploads/delivery", { method: "POST", body: form });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.url) throw new Error(data?.error || `Upload failed (HTTP ${res.status})`);
      const old = (items[idx] as any)?.deliveryPhoto as string | undefined;
      onUpdatePhoto?.(entry.id, idx, data.url);
      if (old) void fetch(old, { method: "DELETE" }).catch(() => {});
      toast.success("Photo saved.");
    } catch (e: any) {
      toast.error(`Photo not saved: ${e?.message || "unknown error"}`);
    } finally {
      setBusyIdx(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const removePhoto = (idx: number) => {
    const old = (items[idx] as any)?.deliveryPhoto as string | undefined;
    if (!old || !window.confirm("Remove this photo?")) return;
    onUpdatePhoto?.(entry.id, idx, "");
    void fetch(old, { method: "DELETE" }).catch(() => {});
  };

  const gridCols = readOnly
    ? (allowPhoto ? "36px minmax(160px,2.2fr) 110px 90px 150px minmax(130px,1.4fr)" : "36px minmax(160px,2.2fr) 110px 90px 150px")
    : (allowPhoto ? "36px minmax(160px,2.2fr) 110px 90px 150px 230px minmax(130px,1.4fr)" : "36px minmax(160px,2.2fr) 110px 90px 150px 230px");

  return (
    <div className="overflow-x-auto" role="table">
      {allowPhoto && (
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
      )}
      <div className="min-w-[760px] text-xs font-mono">
        {/* Column headings: plain text, same columns as the rows below */}
        <div role="row" className="grid items-center gap-3 px-3 py-1.5 text-[10px] uppercase tracking-wider text-muted-foreground font-bold border-b border-border bg-white dark:bg-card" style={{ gridTemplateColumns: gridCols }}>
          <div>#</div>
          <div>Product</div>
          <div className="text-right">Qty</div>
          <div>Godown</div>
          <div>Status</div>
          {!readOnly && <div>Approve</div>}
          {allowPhoto && <div>{verb} Photo</div>}
        </div>

        {items.map((item, idx) => {
          const prod = products.find((p) => p && p.id === item.productId);
          const name = (item as any).productName || prod?.name || "Product";
          const godown = item.godown || entry.godown || "A";
          const done = statusOf(item, idx, godown) === "delivered";
          const photo = (item as any).deliveryPhoto as string | undefined;
          return (
            <div
              key={`${item.productId}_${idx}`}
              role="row"
              className="grid items-center gap-3 px-3 py-2.5 border-b border-border bg-white dark:bg-card"
              style={{ gridTemplateColumns: gridCols }}
            >
              <div className="text-muted-foreground">{idx + 1}</div>
              <div className="font-bold text-foreground truncate" title={name}>{name}</div>
              <div className="text-right whitespace-nowrap">
                {item.quantity} {item.packingType || prod?.unit || "units"}
              </div>
              <div>
                <span className="px-1.5 py-0.5 bg-secondary/40 rounded border border-border text-[10px]">{godown}</span>
              </div>
              <div className="whitespace-nowrap">
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                    done
                      ? "bg-sky-200 text-sky-800 border-sky-300 dark:bg-sky-500/25 dark:text-sky-200 dark:border-sky-500/40"
                      : "bg-red-200 text-red-800 border-red-300 dark:bg-red-500/25 dark:text-red-200 dark:border-red-500/40"
                  }`}
                >
                  {done ? `✓ ${verb}` : `✕ ${notVerb}`}
                </span>
              </div>
              {!readOnly && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(ev) => { ev.stopPropagation(); onUpdateStatus?.(entry.id, "delivered", godown, item.productId, idx); }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                      done ? "bg-sky-600 text-white ring-2 ring-sky-400/60" : "bg-secondary/40 hover:bg-sky-100 border border-border"
                    }`}
                  >
                    <Check size={12} /> {verb}
                  </button>
                  <button
                    type="button"
                    onClick={(ev) => { ev.stopPropagation(); onUpdateStatus?.(entry.id, "not_delivered", godown, item.productId, idx); }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                      !done ? "bg-red-600 text-white ring-2 ring-red-400/60" : "bg-secondary/40 hover:bg-red-100 border border-border"
                    }`}
                  >
                    <X size={12} /> {notVerb}
                  </button>
                </div>
              )}
              {allowPhoto && (
                <div>
                  {busyIdx === idx ? (
                    <span className="flex items-center gap-1.5 text-muted-foreground"><Loader2 size={14} className="animate-spin" /> Uploading…</span>
                  ) : photo ? (
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={(ev) => { ev.stopPropagation(); setPreview(photo); }} title="View photo">
                        <img src={photo} alt={`${name} ${verb.toLowerCase()} photo`} className="h-10 w-10 rounded-md object-cover border border-border" />
                      </button>
                      {!readOnly && (
                        <>
                          <button type="button" onClick={(ev) => { ev.stopPropagation(); chooseFile(idx); }} title="Replace photo" className="p-1.5 rounded-md border border-border bg-secondary/40 hover:bg-secondary cursor-pointer">
                            <Replace size={13} />
                          </button>
                          <button type="button" onClick={(ev) => { ev.stopPropagation(); removePhoto(idx); }} title="Remove photo" className="p-1.5 rounded-md border border-border text-red-600 bg-secondary/40 hover:bg-red-500/10 cursor-pointer">
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  ) : readOnly ? (
                    <span className="text-muted-foreground">No photo</span>
                  ) : (
                    <button
                      type="button"
                      onClick={(ev) => { ev.stopPropagation(); chooseFile(idx); }}
                      className="px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border border-dashed border-border bg-secondary/40 hover:bg-secondary cursor-pointer"
                    >
                      <Camera size={13} /> <ImagePlus size={13} /> Add photo
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {preview && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4"
          onClick={(ev) => { ev.stopPropagation(); setPreview(null); }}
        >
          <img src={preview} alt="Delivery photo" className="max-h-[90vh] max-w-[90vw] rounded-lg shadow-2xl" />
        </div>
      )}
    </div>
  );
}
