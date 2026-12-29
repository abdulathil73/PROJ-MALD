import { useRef, useState } from "react";
import { Camera, CircleCheck, Eye, ImagePlus, Loader2, Replace, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type { InvoiceItem, Product, StockEntry } from "../types";
import { formatStockQty } from "../packingUtils";
import DeliveryPhotoViewerModal from "./DeliveryPhotoViewerModal";
import {
  getEntryDeliveryPhotos,
  getResolvedItemDeliveryPhoto,
  type EntryPhotoAttachment,
} from "../utils/deliveryPhotoUtils";

type Status = "delivered" | "not_delivered" | "";

interface Props {
  entry: StockEntry;
  items: InvoiceItem[];
  products: Product[];
  /** Optional full entries array so photos saved on linked siblings (Delivery Note <-> Sales Bill, GRN <-> Purchase Bill) are always visible. */
  allEntries?: StockEntry[];
  readOnly?: boolean;
  /** "Received" for goods receipt notes, "Delivered" for sales delivery notes. */
  verb: "Received" | "Delivered";
  /** Show the photo column (delivery notes, GRNs, invoices). */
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
  if (!bitmap) return file;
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
export default function DeliveryItemsTable({
  entry,
  items,
  products,
  allEntries = [],
  readOnly,
  verb,
  allowPhoto = true,
  onUpdateStatus,
  onUpdatePhoto,
}: Props) {
  const [busyIdx, setBusyIdx] = useState<number | null>(null);
  const [viewerState, setViewerState] = useState<{ photos: EntryPhotoAttachment[]; index: number } | null>(null);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingIdx = useRef<number>(0);
  const notVerb = `Not ${verb.toLowerCase()}`;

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

  const openPhotoViewer = (photoUrl: string, item: InvoiceItem, idx: number, name: string, godown: string) => {
    const allEntryPhotos = getEntryDeliveryPhotos(entry, allEntries, products);
    const matchIdx = allEntryPhotos.findIndex((p) => p.url === photoUrl);
    if (matchIdx >= 0) {
      setViewerState({ photos: allEntryPhotos, index: matchIdx });
      return;
    }
    setViewerState({
      photos: [
        {
          url: photoUrl,
          productName: name,
          packingType: item.packingType,
          quantity: item.quantity,
          godown,
          itemIndex: idx,
          sourceEntryId: entry.id,
          sourceInvoiceNo: entry.invoiceNo,
          sourceLabel: verb === "Received" ? "GRN" : "Delivery Note",
        },
      ],
      index: 0,
    });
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
      const old = getResolvedItemDeliveryPhoto(entry, items[idx], idx, allEntries);
      onUpdatePhoto?.(entry.id, idx, data.url);
      if (old && old !== data.url) void fetch(old, { method: "DELETE" }).catch(() => {});
      toast.success("Photo saved.");
    } catch (e: any) {
      toast.error(`Photo not saved: ${e?.message || "unknown error"}`);
    } finally {
      setBusyIdx(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const removePhoto = (idx: number) => {
    const old = getResolvedItemDeliveryPhoto(entry, items[idx], idx, allEntries);
    if (!old || !window.confirm("Remove this photo?")) return;
    onUpdatePhoto?.(entry.id, idx, "");
    void fetch(old, { method: "DELETE" }).catch(() => {});
  };

  const gridCols = readOnly
    ? (allowPhoto ? "36px minmax(150px,2fr) 110px 76px 84px 132px minmax(150px,1.4fr)" : "36px minmax(150px,2fr) 110px 76px 84px 132px")
    : (allowPhoto ? "36px minmax(150px,2fr) 110px 76px 84px 132px 220px minmax(160px,1.4fr)" : "36px minmax(150px,2fr) 110px 76px 84px 132px 220px");

  return (
    <div className="overflow-x-auto" role="table">
      {allowPhoto && !readOnly && (
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
      )}
      <div className="min-w-[840px] text-[13px] font-sans">
        <div
          role="row"
          className="grid items-center gap-3 px-3 py-2 text-xs text-muted-foreground font-medium border-b border-border bg-secondary/60"
          style={{ gridTemplateColumns: gridCols }}
        >
          <div>#</div>
          <div>Product</div>
          <div>Packing Type</div>
          <div className="text-right">Quantity</div>
          <div>Godown</div>
          <div>Status</div>
          {!readOnly && <div>Verification</div>}
          {allowPhoto && <div>{verb} photo</div>}
        </div>

        {items.map((item, idx) => {
          const prod = products.find((p) => p && p.id === item.productId);
          const name = (item as any).productName || prod?.name || "Product";
          const godown = item.godown || entry.godown || "A";
          const done = statusOf(item, idx, godown) === "delivered";
          const photo = getResolvedItemDeliveryPhoto(entry, item, idx, allEntries);
          const thumbBroken = Boolean(photo && brokenThumbs[photo]);
          return (
            <div
              key={`${item.productId}_${idx}`}
              role="row"
              className="grid items-center gap-3 px-3 py-2.5 border-b border-border/70 bg-card hover:bg-secondary/40 transition-colors"
              style={{ gridTemplateColumns: gridCols }}
            >
              <div className="text-muted-foreground tabular-nums">{idx + 1}</div>
              <div className="font-medium text-foreground truncate" title={name}>{name}</div>
              <div className="text-xs font-medium text-muted-foreground truncate" title={item.packingType || ""}>
                {item.packingType || "—"}
              </div>
              <div className="text-right whitespace-nowrap tabular-nums font-semibold text-foreground">
                {formatStockQty(item.quantity, 3)}
              </div>
              <div>
                <span className="px-1.5 py-0.5 bg-secondary rounded border border-border text-[13px] font-mono">
                  {godown}
                </span>
              </div>
              <div className="whitespace-nowrap">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium border ${
                    done
                      ? "bg-primary/10 text-primary border-primary/25"
                      : "bg-destructive/10 text-destructive border-destructive/25"
                  }`}
                >
                  {done ? <CircleCheck size={12} /> : <X size={12} />}
                  <span>{done ? verb : notVerb}</span>
                </span>
              </div>
              {!readOnly && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(ev) => { ev.stopPropagation(); onUpdateStatus?.(entry.id, "delivered", godown, item.productId, idx); }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                      done
                        ? "bg-primary text-primary-foreground"
                        : "bg-card text-foreground hover:bg-secondary border border-border"
                    }`}
                  >
                    <CircleCheck size={12} /> {verb}
                  </button>
                  <button
                    type="button"
                    onClick={(ev) => { ev.stopPropagation(); onUpdateStatus?.(entry.id, "not_delivered", godown, item.productId, idx); }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                      !done
                        ? "bg-destructive text-destructive-foreground"
                        : "bg-card text-foreground hover:bg-secondary border border-border"
                    }`}
                  >
                    <X size={12} /> {notVerb}
                  </button>
                </div>
              )}
              {allowPhoto && (
                <div>
                  {busyIdx === idx ? (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Loader2 size={14} className="animate-spin" /> Uploading...
                    </span>
                  ) : photo ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          openPhotoViewer(photo, item, idx, name, godown);
                        }}
                        title="Click to view full photo"
                        className="group relative inline-flex items-center gap-1.5 pr-2 rounded-md border border-border bg-secondary/40 hover:bg-secondary hover:border-primary/40 transition-colors cursor-pointer overflow-hidden"
                      >
                        {thumbBroken ? (
                          <span className="h-9 w-9 flex items-center justify-center bg-secondary text-primary">
                            <Camera size={15} />
                          </span>
                        ) : (
                          <img
                            src={photo}
                            alt={`${name} ${verb.toLowerCase()} photo`}
                            onError={() => setBrokenThumbs((prev) => ({ ...prev, [photo]: true }))}
                            className="h-9 w-9 object-cover bg-secondary shrink-0"
                          />
                        )}
                        <span className="text-[11px] font-semibold text-foreground inline-flex items-center gap-1">
                          <Eye size={12} className="text-primary" /> View
                        </span>
                      </button>
                      {!readOnly && onUpdatePhoto && (
                        <>
                          <button type="button" onClick={(ev) => { ev.stopPropagation(); chooseFile(idx); }} title="Replace photo" className="p-1.5 rounded-md border border-border bg-card hover:bg-secondary cursor-pointer">
                            <Replace size={13} />
                          </button>
                          <button type="button" onClick={(ev) => { ev.stopPropagation(); removePhoto(idx); }} title="Remove photo" className="p-1.5 rounded-md border border-border text-destructive bg-card hover:bg-destructive/10 cursor-pointer">
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  ) : readOnly || !onUpdatePhoto ? (
                    <span className="text-xs text-muted-foreground">No photo</span>
                  ) : (
                    <button
                      type="button"
                      onClick={(ev) => { ev.stopPropagation(); chooseFile(idx); }}
                      className="px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 border border-dashed border-border bg-card hover:bg-secondary cursor-pointer"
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

      {viewerState && (
        <DeliveryPhotoViewerModal
          photos={viewerState.photos}
          initialIndex={viewerState.index}
          onClose={() => setViewerState(null)}
        />
      )}
    </div>
  );
}
