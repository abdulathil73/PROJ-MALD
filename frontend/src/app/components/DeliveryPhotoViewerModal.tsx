import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  ImageOff,
  Loader2,
  RefreshCw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { EntryPhotoAttachment } from "../utils/deliveryPhotoUtils";
import { formatStockQty } from "../packingUtils";

interface DeliveryPhotoViewerModalProps {
  photos: EntryPhotoAttachment[];
  initialIndex?: number;
  title?: string;
  onClose: () => void;
}

/**
 * Portaled, full-viewport delivery / receipt photo lightbox rendered directly in `document.body`
 * above all modals (z-[260]), with zoom, rotation, prev/next navigation, open-in-tab, download,
 * keyboard shortcuts, and resilient error recovery.
 */
export default function DeliveryPhotoViewerModal({
  photos,
  initialIndex = 0,
  title,
  onClose,
}: DeliveryPhotoViewerModalProps) {
  const safeStart = Math.max(0, Math.min(initialIndex, Math.max(0, photos.length - 1)));
  const [index, setIndex] = useState(safeStart);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    setIndex(Math.max(0, Math.min(initialIndex, Math.max(0, photos.length - 1))));
  }, [initialIndex, photos.length]);

  const current = photos[index];

  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setLoading(true);
    setFailed(false);
  }, [index, current?.url, retryKey]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        onClose();
      } else if (e.key === "ArrowRight" && photos.length > 1) {
        e.preventDefault();
        setIndex((prev) => (prev + 1) % photos.length);
      } else if (e.key === "ArrowLeft" && photos.length > 1) {
        e.preventDefault();
        setIndex((prev) => (prev - 1 + photos.length) % photos.length);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose, photos.length]);

  if (!current) return null;

  const imgSrc = retryKey > 0 ? `${current.url}${current.url.includes("?") ? "&" : "?"}r=${retryKey}` : current.url;
  const headerTitle =
    title ||
    (current.sourceInvoiceNo
      ? `${current.sourceLabel} #${current.sourceInvoiceNo}`
      : `${current.sourceLabel} Photo`);

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Delivery photo viewer — ${current.productName}`}
      className="no-print fixed inset-0 z-[260] bg-black/85 backdrop-blur-xs flex flex-col font-sans text-white select-none"
      onClick={(ev) => {
        ev.stopPropagation();
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      {/* Top Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 bg-black/70 border-b border-white/15 shrink-0"
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs sm:text-sm font-bold text-white truncate">
              {headerTitle}
            </span>
            {photos.length > 1 && (
              <span className="px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-mono font-bold shrink-0">
                {index + 1} / {photos.length}
              </span>
            )}
          </div>
          <div className="text-[11px] text-white/75 truncate">
            {current.productName}
            {current.packingType ? ` · ${current.packingType}` : ""}
            {current.quantity !== undefined ? ` · Qty ${formatStockQty(current.quantity, 3)}` : ""}
            {current.godown ? ` · Godown ${current.godown}` : ""}
          </div>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            title="Zoom out"
            aria-label="Zoom out"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <ZoomOut size={15} />
          </button>
          <span className="text-[11px] font-mono font-bold px-1 min-w-[42px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
            title="Zoom in"
            aria-label="Zoom in"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <ZoomIn size={15} />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            title="Rotate 90°"
            aria-label="Rotate photo"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <RotateCw size={15} />
          </button>
          <a
            href={current.url}
            target="_blank"
            rel="noopener noreferrer"
            title="Open original photo in new tab"
            aria-label="Open original photo in new tab"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors inline-flex items-center justify-center"
          >
            <ExternalLink size={15} />
          </a>
          <a
            href={current.url}
            download
            title="Download photo"
            aria-label="Download photo"
            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors inline-flex items-center justify-center"
          >
            <Download size={15} />
          </a>
          <button
            type="button"
            onClick={onClose}
            title="Close photo viewer (Esc)"
            aria-label="Close photo viewer"
            className="p-2 rounded-lg bg-red-600/85 hover:bg-red-600 text-white transition-colors cursor-pointer ml-1"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Main Viewport */}
      <div
        className="flex-1 relative overflow-auto flex items-center justify-center p-3 sm:p-6"
        onClick={(ev) => {
          ev.stopPropagation();
          if (ev.target === ev.currentTarget) onClose();
        }}
      >
        {photos.length > 1 && (
          <button
            type="button"
            onClick={(ev) => {
              ev.stopPropagation();
              setIndex((prev) => (prev - 1 + photos.length) % photos.length);
            }}
            aria-label="Previous photo"
            className="fixed left-3 top-1/2 -translate-y-1/2 z-10 p-2.5 rounded-full bg-black/65 hover:bg-black/85 border border-white/20 text-white shadow-lg cursor-pointer"
          >
            <ChevronLeft size={20} />
          </button>
        )}

        {loading && !failed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 pointer-events-none">
            <Loader2 size={28} className="animate-spin text-white/80" />
            <span className="text-xs text-white/75">Loading photo...</span>
          </div>
        )}

        {failed ? (
          <div
            className="max-w-sm bg-slate-900/95 border border-white/15 rounded-xl p-6 text-center space-y-3 shadow-2xl"
            onClick={(ev) => ev.stopPropagation()}
          >
            <ImageOff size={34} className="mx-auto text-amber-400" />
            <div className="text-sm font-bold text-white">Unable to display photo</div>
            <p className="text-xs text-white/70 break-all">
              The photo could not be loaded ({current.url}). Try reloading or opening it directly.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRetryKey((k) => k + 1)}
                className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw size={13} /> Retry
              </button>
              <a
                href={current.url}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <ExternalLink size={13} /> Open Direct
              </a>
            </div>
          </div>
        ) : (
          <img
            key={`${current.url}_${retryKey}`}
            src={imgSrc}
            alt={`${current.productName} — ${current.sourceLabel} photo`}
            onLoad={() => setLoading(false)}
            onError={() => {
              setLoading(false);
              setFailed(true);
            }}
            onClick={(ev) => {
              ev.stopPropagation();
              setZoom((z) => (z === 1 ? 1.75 : 1));
            }}
            className={`max-h-[78vh] max-w-[92vw] rounded-lg border border-white/20 shadow-2xl object-contain transition-transform duration-150 cursor-zoom-in ${
              loading ? "opacity-0" : "opacity-100"
            }`}
            style={{
              transform: `scale(${zoom}) rotate(${rotation}deg)`,
              transformOrigin: "center center",
            }}
          />
        )}

        {photos.length > 1 && (
          <button
            type="button"
            onClick={(ev) => {
              ev.stopPropagation();
              setIndex((prev) => (prev + 1) % photos.length);
            }}
            aria-label="Next photo"
            className="fixed right-3 top-1/2 -translate-y-1/2 z-10 p-2.5 rounded-full bg-black/65 hover:bg-black/85 border border-white/20 text-white shadow-lg cursor-pointer"
          >
            <ChevronRight size={20} />
          </button>
        )}
      </div>

      {/* Bottom Thumbnail Strip (when multiple photos exist) */}
      {photos.length > 1 && (
        <div
          className="px-4 py-2.5 bg-black/75 border-t border-white/15 flex items-center justify-center gap-2 overflow-x-auto shrink-0"
          onClick={(ev) => ev.stopPropagation()}
        >
          {photos.map((p, idx) => (
            <button
              key={`${p.url}_${idx}`}
              type="button"
              onClick={() => setIndex(idx)}
              className={`relative rounded-md overflow-hidden border-2 transition-all shrink-0 cursor-pointer ${
                idx === index
                  ? "border-primary ring-2 ring-primary/50 scale-105"
                  : "border-white/20 opacity-70 hover:opacity-100"
              }`}
              title={`${p.productName}${p.godown ? ` (${p.godown})` : ""}`}
            >
              <img
                src={p.url}
                alt={p.productName}
                className="h-12 w-12 object-cover bg-slate-800"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(content, document.body);
  }
  return content;
}
