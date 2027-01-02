import { useEffect, useRef, useState } from "react";
import { Camera, CheckCheck, CircleCheck, Eye, ImagePlus, Loader2, Replace, Trash2, Truck, X } from "lucide-react";
import { toast } from "sonner";
import type { InvoiceItem, Product, StockEntry } from "../types";
import { formatStockQty } from "../packingUtils";
import { formatDDMMYYYY } from "../utils/appUtils";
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
  onUpdateFinalDelivery?: (id: string, status: "delivered" | "not_delivered") => void;
  onUpdatePhoto?: (id: string, itemIndex: number, url: string) => void;
}

function normEntryRef(val?: string | null): string {
  return String(val || "").replace(/^#/, "").trim().toLowerCase();
}

function findLinkedDeliverySibling(e: StockEntry, allEntries?: StockEntry[]): StockEntry | null {
  if (!allEntries || allEntries.length === 0) return null;
  const sub = String(e.subType || "").trim().toLowerCase();
  const isBill = !sub || sub === "billing" || sub === "sales" || sub === "purchase";
  if (!isBill) return null;

  const invNorm = normEntryRef(e.invoiceNo);
  const idNorm = normEntryRef(e.id);

  if (e.type === "out") {
    const dnRef = normEntryRef(e.deliveryNoteNo);
    return (
      allEntries.find((x) => {
        if (!x || x.id === e.id || x.type !== "out") return false;
        const xs = String(x.subType || "").trim().toLowerCase();
        const xInv = normEntryRef(x.invoiceNo);
        const isDn =
          xs === "delivery_note" ||
          xs === "sales-delivery" ||
          xInv.startsWith("dn-") ||
          /^dn\d/.test(xInv) ||
          xInv.startsWith("dln-");
        if (!isDn) return false;
        return (
          (dnRef && (xInv === dnRef || normEntryRef(x.id) === dnRef)) ||
          (invNorm && (xInv === `dn-${invNorm}` || normEntryRef(x.billedInvoiceNo) === invNorm)) ||
          (idNorm && normEntryRef(x.billedInvoiceNo) === idNorm)
        );
      }) || null
    );
  }

  if (e.type === "in") {
    const grnRef = normEntryRef(e.grnNo);
    const pulledGrnId = normEntryRef((e as any).pulledGrnId);
    return (
      allEntries.find((x) => {
        if (!x || x.id === e.id || x.type !== "in") return false;
        const xs = String(x.subType || "").trim().toLowerCase();
        const xInv = normEntryRef(x.invoiceNo);
        const isGrn =
          xs === "grn" ||
          xs === "purchase-grn" ||
          xs === "purchase_grn" ||
          xInv.startsWith("grn-") ||
          /^grn\d/.test(xInv);
        if (!isGrn) return false;
        return (
          (grnRef && (xInv === grnRef || normEntryRef(x.id) === grnRef)) ||
          (pulledGrnId && (normEntryRef(x.id) === pulledGrnId || xInv === pulledGrnId)) ||
          (invNorm && (xInv === `grn-${invNorm}` || normEntryRef(x.billedInvoiceNo) === invNorm)) ||
          (idNorm && normEntryRef(x.billedInvoiceNo) === idNorm)
        );
      }) || null
    );
  }

  return null;
}

function ownDeliveryProgress(e: StockEntry): "all" | "partial" | "none" {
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

/** How many of an entry's products are received / delivered: "all", "partial" or "none". */
export function deliveryProgress(e: StockEntry, allEntries?: StockEntry[]): "all" | "partial" | "none" {
  const sibling = findLinkedDeliverySibling(e, allEntries);
  if (sibling) {
    const sibProg = ownDeliveryProgress(sibling);
    if (sibProg !== "none") return sibProg;
  }
  return ownDeliveryProgress(e);
}

/**
 * Row background + crisp white row border for Delivery Note, GRN, Sales Billing, and Purchase Billing histories:
 * - Partial delivery / receipt = strong Pink with white border
 * - All godowns delivered / all GRN received = strong Blue with white border
 * - Final Delivery confirmed (Sales) = strong Green with white border
 * - Nothing delivered / received yet = unchanged card row
 */
export function deliveryRowTint(e: StockEntry, allEntries?: StockEntry[]): string {
  const sibling = findLinkedDeliverySibling(e, allEntries);
  const p = deliveryProgress(e, allEntries);
  const isFinalDelivered =
    e.type === "out" &&
    (e.finalDeliveryStatus === "delivered" || sibling?.finalDeliveryStatus === "delivered");
  const whiteRowBorder =
    "border-y-2 border-white dark:border-slate-950 [&>td]:border-y-2 [&>td]:border-white dark:[&>td]:border-slate-950";

  if (p === "all") {
    if (isFinalDelivered) {
      return `bg-emerald-300 hover:bg-emerald-400/80 dark:bg-emerald-600/50 dark:hover:bg-emerald-600/60 text-slate-950 dark:text-emerald-50 [&_.text-muted-foreground]:text-slate-800 dark:[&_.text-muted-foreground]:text-emerald-100 ${whiteRowBorder}`;
    }
    return `bg-sky-300 hover:bg-sky-400/80 dark:bg-sky-600/50 dark:hover:bg-sky-600/60 text-slate-950 dark:text-sky-50 [&_.text-muted-foreground]:text-slate-800 dark:[&_.text-muted-foreground]:text-sky-100 ${whiteRowBorder}`;
  }
  if (p === "partial") {
    return `bg-pink-300 hover:bg-pink-400/80 dark:bg-pink-600/50 dark:hover:bg-pink-600/60 text-slate-950 dark:text-pink-50 [&_.text-muted-foreground]:text-slate-800 dark:[&_.text-muted-foreground]:text-pink-100 ${whiteRowBorder}`;
  }
  return "";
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

function isTouchMobileDevice(): boolean {
  if (typeof window === "undefined") return false;
  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  return Boolean(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
}

/** One row per product: details, expiry date, received/delivered approval, and camera/gallery photo attachment. */
export default function DeliveryItemsTable({
  entry,
  items,
  products,
  allEntries = [],
  readOnly,
  verb,
  allowPhoto = true,
  onUpdateStatus,
  onUpdateFinalDelivery,
  onUpdatePhoto,
}: Props) {
  const [busyIdx, setBusyIdx] = useState<number | null>(null);
  const [viewerState, setViewerState] = useState<{ photos: EntryPhotoAttachment[]; index: number } | null>(null);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [webcamOpenIdx, setWebcamOpenIdx] = useState<number | null>(null);
  const [webcamError, setWebcamError] = useState<string | null>(null);
  const [webcamReady, setWebcamReady] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pendingIdx = useRef<number>(0);
  const notVerb = `Not ${verb.toLowerCase()}`;

  const stopWebcamStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      streamRef.current = null;
    }
    setWebcamReady(false);
  };

  useEffect(() => {
    if (webcamOpenIdx === null) {
      stopWebcamStream();
      setWebcamError(null);
      return;
    }
    let cancelled = false;
    setWebcamError(null);
    setWebcamReady(false);
    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setWebcamReady(true);
        }
      } catch (err: any) {
        if (!cancelled) {
          setWebcamError(err?.message || "Camera access was denied or no camera was detected.");
        }
      }
    };
    void startCamera();
    return () => {
      cancelled = true;
      stopWebcamStream();
    };
  }, [webcamOpenIdx]);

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

  const openCamera = (idx: number) => {
    pendingIdx.current = idx;
    // On phones/tablets, native <input capture="environment"> opens the rear camera directly with autofocus & flash.
    // On desktop/laptops with webcam support, open live webcam capture modal (with fallback to file picker).
    if (
      !isTouchMobileDevice() &&
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia)
    ) {
      setWebcamOpenIdx(idx);
      return;
    }
    cameraRef.current?.click();
  };

  const captureFromWebcam = async () => {
    const video = videoRef.current;
    if (!video || webcamOpenIdx === null) return;
    const idx = webcamOpenIdx;
    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 720;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    setWebcamOpenIdx(null);
    stopWebcamStream();
    if (!blob) {
      toast.error("Could not capture camera image.");
      return;
    }
    pendingIdx.current = idx;
    const file = new File([blob], `camera_${Date.now()}.jpg`, { type: "image/jpeg" });
    await handleFile(file);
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
      if (cameraRef.current) cameraRef.current.value = "";
    }
  };

  const removePhoto = (idx: number) => {
    const old = getResolvedItemDeliveryPhoto(entry, items[idx], idx, allEntries);
    if (!old || !window.confirm("Remove this photo?")) return;
    onUpdatePhoto?.(entry.id, idx, "");
    void fetch(old, { method: "DELETE" }).catch(() => {});
  };

  const renderPhotoControls = (item: InvoiceItem, idx: number, name: string, godown: string, photo: string | null) => {
    const thumbBroken = Boolean(photo && brokenThumbs[photo]);
    if (busyIdx === idx) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
          <Loader2 size={13} className="animate-spin" /> Uploading…
        </span>
      );
    }
    if (photo) {
      return (
        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={(ev) => {
              ev.stopPropagation();
              openPhotoViewer(photo, item, idx, name, godown);
            }}
            title="Click to view full photo"
            className="group relative inline-flex items-center gap-1 pr-1.5 rounded-md border border-border bg-secondary/40 hover:bg-secondary hover:border-primary/40 transition-colors cursor-pointer overflow-hidden"
          >
            {thumbBroken ? (
              <span className="h-7 w-7 flex items-center justify-center bg-secondary text-primary">
                <Camera size={13} />
              </span>
            ) : (
              <img
                src={photo}
                alt={`${name} ${verb.toLowerCase()} photo`}
                onError={() => setBrokenThumbs((prev) => ({ ...prev, [photo]: true }))}
                className="h-7 w-7 object-cover bg-secondary shrink-0"
              />
            )}
            <span className="text-[11px] font-semibold text-foreground inline-flex items-center gap-0.5">
              <Eye size={11} className="text-primary" /> View
            </span>
          </button>
          {!readOnly && onUpdatePhoto && (
            <>
              <button
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  openCamera(idx);
                }}
                title="Retake photo with camera"
                className="p-1.5 rounded-md border border-border bg-card hover:bg-secondary text-primary cursor-pointer"
              >
                <Camera size={12} />
              </button>
              <button
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  chooseFile(idx);
                }}
                title="Replace from gallery/files"
                className="p-1.5 rounded-md border border-border bg-card hover:bg-secondary cursor-pointer"
              >
                <Replace size={12} />
              </button>
              <button
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  removePhoto(idx);
                }}
                title="Remove photo"
                className="p-1.5 rounded-md border border-border text-destructive bg-card hover:bg-destructive/10 cursor-pointer"
              >
                <Trash2 size={12} />
              </button>
            </>
          )}
        </div>
      );
    }
    if (readOnly || !onUpdatePhoto) {
      return <span className="text-[11px] text-muted-foreground">No photo</span>;
    }
    return (
      <div className="flex items-center gap-1 flex-wrap">
        <button
          type="button"
          onClick={(ev) => {
            ev.stopPropagation();
            openCamera(idx);
          }}
          title="Capture photo using camera"
          className="px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 border border-primary/40 bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground cursor-pointer transition-colors whitespace-nowrap"
        >
          <Camera size={12} /> Camera
        </button>
        <button
          type="button"
          onClick={(ev) => {
            ev.stopPropagation();
            chooseFile(idx);
          }}
          title="Attach photo from gallery or files"
          className="px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 border border-dashed border-border bg-card hover:bg-secondary text-foreground cursor-pointer transition-colors whitespace-nowrap"
        >
          <ImagePlus size={12} /> Gallery
        </button>
      </div>
    );
  };

  return (
    <div className="sticky left-0 w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] lg:static lg:w-full lg:max-w-none font-sans bg-card">
      {allowPhoto && !readOnly && (
        <>
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            data-testid="delivery-camera-input"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            data-testid="delivery-gallery-input"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
        </>
      )}

      {/* Mobile & Tablet Stacked Cards (100% fits screen width — zero horizontal scroll) */}
      <div className="lg:hidden divide-y divide-border/70">
        {items.map((item, idx) => {
          const prod = products.find((p) => p && p.id === item.productId);
          const name = (item as any).productName || prod?.name || "Product";
          const godown = item.godown || entry.godown || "A";
          const expiryLabel = formatDDMMYYYY(item.expiryDate || entry.expiryDate) || "—";
          const done = statusOf(item, idx, godown) === "delivered";
          const photo = getResolvedItemDeliveryPhoto(entry, item, idx, allEntries);
          return (
            <div key={`m_${item.productId}_${idx}`} className="p-2.5 space-y-2 bg-card">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-mono font-bold text-muted-foreground">#{idx + 1}</span>
                    <span className="font-semibold text-xs text-foreground break-words">{name}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
                    <span>
                      Packing: <strong className="text-foreground">{item.packingType || "—"}</strong>
                    </span>
                    <span>
                      Qty: <strong className="text-foreground tabular-nums">{formatStockQty(item.quantity, 3)}</strong>
                    </span>
                    <span>
                      Godown:{" "}
                      <span className="px-1.5 py-0.2 bg-secondary rounded border border-border font-mono text-foreground font-semibold">
                        {godown}
                      </span>
                    </span>
                    <span>
                      Expiry: <strong className="text-foreground tabular-nums">{expiryLabel}</strong>
                    </span>
                  </div>
                </div>
                <span
                  className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${
                    done
                      ? "bg-primary/10 text-primary border-primary/25"
                      : "bg-destructive/10 text-destructive border-destructive/25"
                  }`}
                >
                  {done ? <CircleCheck size={11} /> : <X size={11} />}
                  <span>{done ? verb : notVerb}</span>
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {!readOnly && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onUpdateStatus?.(entry.id, "delivered", godown, item.productId, idx);
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                        done
                          ? "bg-primary text-primary-foreground"
                          : "bg-card text-foreground hover:bg-secondary border border-border"
                      }`}
                    >
                      <CircleCheck size={12} /> {verb}
                    </button>
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onUpdateStatus?.(entry.id, "not_delivered", godown, item.productId, idx);
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                        !done
                          ? "bg-destructive text-destructive-foreground"
                          : "bg-card text-foreground hover:bg-secondary border border-border"
                      }`}
                    >
                      <X size={12} /> {notVerb}
                    </button>
                  </div>
                )}
                {allowPhoto && renderPhotoControls(item, idx, name, godown, photo)}
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop Screen-Fit Table (w-full compact layout — fits cleanly on screen with Expiry Date & Camera) */}
      <div className="hidden lg:block w-full overflow-x-auto">
        <table className="w-full border-collapse text-xs font-sans">
          <thead>
            <tr className="text-[11px] text-muted-foreground font-semibold border-b border-border bg-secondary/60 text-left">
              <th className="py-2 px-2 text-center w-8">#</th>
              <th className="py-2 px-2">Product</th>
              <th className="py-2 px-2 whitespace-nowrap">Packing Type</th>
              <th className="py-2 px-2 text-right whitespace-nowrap">Quantity</th>
              <th className="py-2 px-2 text-center whitespace-nowrap">Godown</th>
              <th className="py-2 px-2 text-center whitespace-nowrap">Expiry Date</th>
              <th className="py-2 px-2 whitespace-nowrap">Status</th>
              {!readOnly && <th className="py-2 px-2 whitespace-nowrap">Verification</th>}
              {allowPhoto && <th className="py-2 px-2 whitespace-nowrap">{verb} Photo</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {items.map((item, idx) => {
              const prod = products.find((p) => p && p.id === item.productId);
              const name = (item as any).productName || prod?.name || "Product";
              const godown = item.godown || entry.godown || "A";
              const expiryLabel = formatDDMMYYYY(item.expiryDate || entry.expiryDate) || "—";
              const done = statusOf(item, idx, godown) === "delivered";
              const photo = getResolvedItemDeliveryPhoto(entry, item, idx, allEntries);
              return (
                <tr
                  key={`${item.productId}_${idx}`}
                  className="bg-card hover:bg-secondary/40 transition-colors"
                >
                  <td className="py-2 px-2 text-center text-muted-foreground tabular-nums">{idx + 1}</td>
                  <td className="py-2 px-2 font-medium text-foreground break-words max-w-[230px]" title={name}>
                    {name}
                  </td>
                  <td className="py-2 px-2 text-[11px] font-medium text-muted-foreground whitespace-nowrap" title={item.packingType || ""}>
                    {item.packingType || "—"}
                  </td>
                  <td className="py-2 px-2 text-right whitespace-nowrap tabular-nums font-semibold text-foreground">
                    {formatStockQty(item.quantity, 3)}
                  </td>
                  <td className="py-2 px-2 text-center whitespace-nowrap">
                    <span className="px-1.5 py-0.5 bg-secondary rounded border border-border text-[11px] font-mono font-semibold">
                      {godown}
                    </span>
                  </td>
                  <td className="py-2 px-2 text-center whitespace-nowrap tabular-nums font-medium text-foreground">
                    {expiryLabel}
                  </td>
                  <td className="py-2 px-2 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium border ${
                        done
                          ? "bg-primary/10 text-primary border-primary/25"
                          : "bg-destructive/10 text-destructive border-destructive/25"
                      }`}
                    >
                      {done ? <CircleCheck size={11} /> : <X size={11} />}
                      <span>{done ? verb : notVerb}</span>
                    </span>
                  </td>
                  {!readOnly && (
                    <td className="py-2 px-2 whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onUpdateStatus?.(entry.id, "delivered", godown, item.productId, idx);
                          }}
                          className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                            done
                              ? "bg-primary text-primary-foreground"
                              : "bg-card text-foreground hover:bg-secondary border border-border"
                          }`}
                        >
                          <CircleCheck size={11} /> {verb}
                        </button>
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onUpdateStatus?.(entry.id, "not_delivered", godown, item.productId, idx);
                          }}
                          className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                            !done
                              ? "bg-destructive text-destructive-foreground"
                              : "bg-card text-foreground hover:bg-secondary border border-border"
                          }`}
                        >
                          <X size={11} /> {notVerb}
                        </button>
                      </div>
                    </td>
                  )}
                  {allowPhoto && (
                    <td className="py-2 px-2 whitespace-nowrap">
                      {renderPhotoControls(item, idx, name, godown, photo)}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {verb === "Delivered" && (
        <div
          className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 bg-secondary/45 border-t border-border"
          data-testid="final-delivery-bar"
        >
          {(() => {
            const totalCount = items.length;
            const deliveredCount = items.filter((item, idx) => {
              const godown = item.godown || entry.godown || "A";
              return statusOf(item, idx, godown) === "delivered";
            }).length;
            const allItemsDelivered = totalCount > 0 && deliveredCount === totalCount;
            const isFinalDelivered = allItemsDelivered && entry.finalDeliveryStatus === "delivered";

            return (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-bold border ${
                      isFinalDelivered
                        ? "bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-600/35"
                        : allItemsDelivered
                          ? "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/40"
                          : "bg-muted text-muted-foreground border-border"
                    }`}
                  >
                    <Truck size={13} />
                    <span>
                      {isFinalDelivered
                        ? "Final Delivery: CONFIRMED"
                        : allItemsDelivered
                          ? "Final Delivery: READY TO CONFIRM"
                          : `Final Delivery: WAITING ON GODOWNS (${deliveredCount}/${totalCount})`}
                    </span>
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {isFinalDelivered
                      ? `DELIVERED seal is active on invoice print & PDF${entry.finalDeliveredBy ? ` · Confirmed by ${entry.finalDeliveredBy}` : ""}`
                      : allItemsDelivered
                        ? "All godown items delivered — confirm Final Delivery to apply the DELIVERED seal on print & PDF."
                        : "Mark all godown items Delivered first, then confirm Final Delivery."}
                  </span>
                </div>

                {!readOnly && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!allItemsDelivered && onUpdateStatus && (
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onUpdateStatus(entry.id, "delivered");
                        }}
                        className="px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1 border border-primary/35 bg-primary/10 text-primary hover:bg-primary/20 cursor-pointer transition-colors"
                        title="Mark every product row in this delivery note as Delivered from its godown"
                      >
                        <CheckCheck size={13} /> Mark All Items Delivered
                      </button>
                    )}
                    {onUpdateFinalDelivery && (
                      <>
                        <button
                          type="button"
                          disabled={!allItemsDelivered}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onUpdateFinalDelivery(entry.id, "delivered");
                          }}
                          title={
                            allItemsDelivered
                              ? "Confirm Final Delivery to customer (enables DELIVERED seal on invoice)"
                              : "Mark all godown items as Delivered first"
                          }
                          className={`px-3 py-1 rounded-md text-xs font-bold flex items-center gap-1 transition-colors ${
                            !allItemsDelivered
                              ? "bg-muted text-muted-foreground/60 border border-border cursor-not-allowed opacity-70"
                              : isFinalDelivered
                                ? "bg-emerald-600 text-white border border-emerald-600 shadow-xs cursor-pointer"
                                : "bg-card text-emerald-700 dark:text-emerald-300 border border-emerald-600/50 hover:bg-emerald-600 hover:text-white cursor-pointer"
                          }`}
                        >
                          <CheckCheck size={13} /> Final Delivery
                        </button>
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onUpdateFinalDelivery(entry.id, "not_delivered");
                          }}
                          title="Keep Final Delivery as Pending / Not Final Delivered"
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                            !isFinalDelivered
                              ? "bg-amber-600 text-white border border-amber-600"
                              : "bg-card text-foreground border border-border hover:bg-secondary"
                          }`}
                        >
                          <X size={12} /> Not Final Delivered
                        </button>
                      </>
                    )}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* Desktop Live Webcam Capture Modal (falls back cleanly to Gallery/Files if no webcam is found) */}
      {webcamOpenIdx !== null && (
        <div
          className="fixed inset-0 z-[140] bg-black/70 flex items-center justify-center p-4"
          onClick={(ev) => {
            ev.stopPropagation();
            setWebcamOpenIdx(null);
          }}
        >
          <div
            className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
            onClick={(ev) => ev.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-border flex items-center justify-between bg-secondary/40">
              <div className="flex items-center gap-2 font-bold text-sm text-foreground">
                <Camera size={16} className="text-primary" />
                <span>Capture {verb} Photo</span>
              </div>
              <button
                type="button"
                onClick={() => setWebcamOpenIdx(null)}
                className="p-1 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Close camera"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {webcamError ? (
                <div className="p-4 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-foreground space-y-2">
                  <p className="font-semibold text-amber-800 dark:text-amber-300">Camera not available on this device</p>
                  <p className="text-muted-foreground">{webcamError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = webcamOpenIdx;
                      setWebcamOpenIdx(null);
                      chooseFile(idx);
                    }}
                    className="px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ImagePlus size={14} /> Choose Photo from Files
                  </button>
                </div>
              ) : (
                <>
                  <div className="relative rounded-lg overflow-hidden bg-black aspect-[4/3] flex items-center justify-center">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    {!webcamReady && (
                      <div className="absolute inset-0 flex items-center justify-center text-white text-xs gap-2 bg-black/60">
                        <Loader2 size={16} className="animate-spin" /> Starting camera…
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const idx = webcamOpenIdx;
                        setWebcamOpenIdx(null);
                        chooseFile(idx);
                      }}
                      className="px-3 py-2 rounded-lg border border-border bg-secondary/60 hover:bg-secondary text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <ImagePlus size={14} /> Gallery
                    </button>
                    <button
                      type="button"
                      disabled={!webcamReady}
                      onClick={() => void captureFromWebcam()}
                      className="px-4 py-2 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                    >
                      <Camera size={15} /> Capture & Attach
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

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
