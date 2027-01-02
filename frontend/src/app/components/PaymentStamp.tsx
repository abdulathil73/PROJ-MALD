import React, { useId } from "react";
import {
  CITY_SALES_PAID_STAMP_DATA_URL,
  CITY_SALES_PAID_STAMP_PRINT_DATA_URL,
} from "../assets/stamps/citySalesPaidStampDataUrl";

/**
 * Company rubber stamps embedded as synchronous Base64 Data URLs so they render
 * and print reliably across Chrome, Edge, Safari, mobile, PDF, and monochrome laser
 * printers with zero external network fetch or decode race.
 */
const PAID_STAMP_IMAGES: Record<string, string> = {
  city_sales: CITY_SALES_PAID_STAMP_DATA_URL,
};

const PAID_STAMP_PRINT_IMAGES: Record<string, string> = {
  city_sales: CITY_SALES_PAID_STAMP_PRINT_DATA_URL,
};

function resolvePaidStampKey(companyId?: string | null, companyName?: string | null): string | null {
  const id = String(companyId || "").trim().toLowerCase();
  if (id && id !== "all") {
    if (PAID_STAMP_IMAGES[id]) return id;
    if (id.replace(/[\s-]+/g, "_") === "city_sales" || id === "citysales") return "city_sales";
  }
  const nameLower = String(companyName || "").trim().toLowerCase();
  if (nameLower.includes("city sales")) return "city_sales";
  return null;
}

export function getPaidStampImageUrl(
  companyId?: string | null,
  options?: { forPrint?: boolean; companyName?: string | null }
): string | null {
  const key = resolvePaidStampKey(companyId, options?.companyName);
  if (!key) return null;
  if (options?.forPrint && PAID_STAMP_PRINT_IMAGES[key]) {
    return PAID_STAMP_PRINT_IMAGES[key];
  }
  return PAID_STAMP_IMAGES[key] || null;
}

/**
 * Returns the company's official PAID PNG stamp as an embedded Base64 data URL
 * for jsPDF invoice documents (synchronous & offline-safe — never fails on fetch).
 */
export async function loadPaidStampDataUrl(
  companyId?: string | null,
  companyName?: string | null
): Promise<string | null> {
  const key = resolvePaidStampKey(companyId, companyName);
  if (!key) return null;
  return PAID_STAMP_PRINT_IMAGES[key] || PAID_STAMP_IMAGES[key] || null;
}

/**
 * Payment status badge / seal for an invoice row or printed invoice.
 * Paid → the company's own PAID stamp (falls back to a drawn green PAID stamp); not paid → nothing.
 */
export default function PaymentStamp({
  paid,
  size = 56,
  title,
  companyId,
  companyName,
  variant = "default",
  className = "",
}: {
  paid: boolean;
  size?: number;
  title?: string;
  companyId?: string;
  companyName?: string;
  variant?: "default" | "print";
  className?: string;
}) {
  if (!paid) return <span className="sr-only">{title || "Not paid"}</span>;
  const key = resolvePaidStampKey(companyId, companyName);
  const isPrintVariant = variant === "print";
  const image = key
    ? (isPrintVariant ? PAID_STAMP_PRINT_IMAGES[key] || PAID_STAMP_IMAGES[key] : PAID_STAMP_IMAGES[key])
    : undefined;
  if (image) {
    return (
      <img
        src={image}
        width={size}
        height={size}
        loading="eager"
        decoding="sync"
        alt={title || "Paid"}
        title={title || "Paid"}
        draggable={false}
        className={`inline-block align-middle select-none object-contain border-0 outline-none ${className}`.trim()}
        style={
          isPrintVariant
            ? { border: "none", outline: "none", boxShadow: "none" }
            : { transform: "rotate(-8deg)", border: "none", outline: "none" }
        }
      />
    );
  }
  return <DrawnPaidStamp size={size} title={title} className={className} />;
}

/**
 * Delivery completion rubber seal for printed invoices and delivery notes.
 * Double-bordered rectangular royal-blue rubber stamp so it prints crisp and distinct
 * from the circular green PAID seal in both color and monochrome/laser printing.
 */
export function DeliveredStamp({
  delivered,
  size = 56,
  companyName,
  title,
  className = "",
}: {
  delivered: boolean;
  size?: number;
  companyName?: string;
  title?: string;
  className?: string;
}) {
  if (!delivered) return <span className="sr-only">{title || "Not delivered"}</span>;

  const color = "#1e40af";
  const width = Math.round(size * 1.95);
  const height = Math.round(size * 0.88);
  const subLabel = (companyName || "GOODS DELIVERED").toUpperCase();
  const displaySubLabel = subLabel.length > 26 ? `${subLabel.slice(0, 25)}…` : subLabel;

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 195 88"
      role="img"
      aria-label={title || "Delivered"}
      className={`inline-block align-middle select-none ${className}`.trim()}
      style={{ transform: "rotate(5deg)" }}
    >
      <title>{title || "Delivered"}</title>
      <g fill="none" stroke={color}>
        <rect x="3" y="3" width="189" height="82" rx="7" strokeWidth="3.5" />
        <rect x="8.5" y="8.5" width="178" height="71" rx="4" strokeWidth="1.4" />
        <line x1="18" y1="57" x2="177" y2="57" strokeWidth="1.1" />
      </g>
      <text
        x="97.5"
        y="46"
        fill={color}
        fontSize="26"
        fontWeight="900"
        letterSpacing="2.2"
        textAnchor="middle"
        fontFamily="Arial Black, Arial, Helvetica, sans-serif"
      >
        DELIVERED
      </text>
      <text
        x="97.5"
        y="71"
        fill={color}
        fontSize="8.8"
        fontWeight="800"
        letterSpacing="1"
        textAnchor="middle"
        fontFamily="Arial, Helvetica, sans-serif"
      >
        {displaySubLabel}
      </text>
    </svg>
  );
}

function DrawnPaidStamp({ size, title, className = "" }: { size: number; title?: string; className?: string }) {
  const paid = true;
  const uid = useId().replace(/:/g, "");
  const color = paid ? "#15803d" : "#dc2626";
  const ringText = paid ? "THANK YOU" : "PAYMENT DUE";
  const label = paid ? "Paid" : "Not paid";

  // Serrated outer edge: a 36-point star with shallow teeth.
  const teeth = 36;
  const outerR = 49;
  const innerR = 45.5;
  const points = Array.from({ length: teeth * 2 }, (_, i) => {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (Math.PI * i) / teeth - Math.PI / 2;
    return `${(50 + r * Math.cos(a)).toFixed(2)},${(50 + r * Math.sin(a)).toFixed(2)}`;
  });
  // Band = toothed edge minus a centre circle (even-odd), so the middle stays transparent in light and dark themes.
  const bandPath = `M ${points.join(" L ")} Z M 91 50 A 41 41 0 1 0 9 50 A 41 41 0 1 0 91 50 Z`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-label={title || label}
      className={`inline-block align-middle select-none ${className}`.trim()}
      style={{ transform: "rotate(-8deg)" }}
    >
      <title>{title || label}</title>
      <defs>
        {/* Worn-ink texture: speckled holes like a real rubber stamp. */}
        <filter id={`grain-${uid}`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={paid ? 3 : 7} result="noise" />
          <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -9 6.2" in="noise" />
        </filter>
        <mask id={`ink-${uid}`}>
          <rect width="100" height="100" fill="white" />
          <rect width="100" height="100" fill="black" filter={`url(#grain-${uid})`} opacity="0.55" />
        </mask>
        <path id={`top-${uid}`} d="M 20 50 A 30 30 0 0 1 80 50" />
        <path id={`bot-${uid}`} d="M 14.5 50 A 35.5 35.5 0 0 0 85.5 50" />
      </defs>

      <g mask={`url(#ink-${uid})`} fill={color} stroke={color}>
        {/* Serrated badge with a cut-out centre, leaving a thick toothed band */}
        <path d={bandPath} fillRule="evenodd" stroke="none" />
        {/* Inner double ring */}
        <circle cx="50" cy="50" r="38" fill="none" strokeWidth="2" />
        <circle cx="50" cy="50" r="24" fill="none" strokeWidth="1.4" strokeDasharray="44 8" />

        {/* Ring text, top and bottom */}
        <text fontSize="8.5" fontWeight="800" letterSpacing="1" stroke="none" fontFamily="Arial, Helvetica, sans-serif">
          <textPath href={`#top-${uid}`} startOffset="50%" textAnchor="middle">{ringText}</textPath>
        </text>
        <text fontSize="8.5" fontWeight="800" letterSpacing="1" stroke="none" fontFamily="Arial, Helvetica, sans-serif">
          <textPath href={`#bot-${uid}`} startOffset="50%" textAnchor="middle">{ringText}</textPath>
        </text>
        {/* Dots beside the ring text */}
        {[200, 215, 325, 340].map(deg => {
          const a = (deg * Math.PI) / 180;
          return <circle key={deg} cx={50 + 31 * Math.cos(a)} cy={50 + 31 * Math.sin(a)} r="1.3" stroke="none" />;
        })}

        {/* Centre word */}
        {paid ? (
          <text x="50" y="57" fontSize="23" fontWeight="900" textAnchor="middle" stroke="none" fontFamily="Arial Black, Arial, Helvetica, sans-serif" transform="rotate(-14 50 50)">
            PAID
          </text>
        ) : (
          <g transform="rotate(-14 50 50)" stroke="none" fontFamily="Arial Black, Arial, Helvetica, sans-serif" fontWeight="900" textAnchor="middle">
            <text x="50" y="47" fontSize="12">NOT</text>
            <text x="50" y="62" fontSize="17">PAID</text>
          </g>
        )}
      </g>
    </svg>
  );
}
