import React from "react";

export interface RJBrandMarkProps {
  /**
   * "badge": Deep forest-emerald geometric tile with crisp white faceted mark (for light surfaces).
   * "monochrome-light": Pure crisp white faceted mark directly on deep forest emerald surfaces.
   * "monochrome-dark": Deep forest emerald mark directly on light surfaces.
   */
  variant?: "badge" | "monochrome-light" | "monochrome-dark";
  /** Pixel size of the square mark */
  size?: number;
  className?: string;
  /** Optional view-transition-name for shared-element morphing between Opening & Login */
  viewTransitionName?: string;
}

/**
 * Architectural geometric monogram for RJ Group of Companies.
 * Inspired by faceted shipping-container & forward-chevron logistics branding:
 * discrete beveled slabs separated by uniform negative-space channels form both
 * an open isometric cargo container and a directional forward arrow (>).
 *
 * Each polygon carries a data-rj-* hook so GSAP DrawSVG and transform timelines
 * can assemble the mark along its true geometric axes at 60fps.
 */
export function RJBrandMark({
  variant = "badge",
  size = 64,
  className = "",
  viewTransitionName,
}: RJBrandMarkProps) {
  const isBadge = variant === "badge";
  const fg = variant === "monochrome-dark" ? "#065F46" : "#FFFFFF";
  const innerFg =
    variant === "monochrome-dark"
      ? "#0D9488"
      : isBadge
        ? "rgba(255, 255, 255, 0.92)"
        : "rgba(255, 255, 255, 0.9)";
  const tradeGold = "#F59E0B";

  const svgMark = (
    <svg
      viewBox="0 0 88 88"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={
        isBadge
          ? "w-[74%] h-[74%] overflow-visible"
          : "w-full h-full overflow-visible"
      }
      aria-hidden="true"
    >
      {/* Architectural hexagonal guide hairline (draws via GSAP DrawSVGPlugin) */}
      <path
        data-rj-guide
        d="M19 13 H58.5 L79.5 44 L58.5 75 H19 L11 60 V28 Z"
        stroke={fg}
        strokeOpacity={isBadge ? 0.24 : 0.2}
        strokeWidth="1.2"
        strokeLinejoin="miter"
      />

      {/* Facet 1: Top beveled cargo slab */}
      <polygon
        data-rj-facet="top"
        points="19,13 54,13 46.5,23.5 12.5,23.5"
        fill={fg}
      />

      {/* Facet 2: Bottom beveled cargo slab (exact vertical mirror) */}
      <polygon
        data-rj-facet="bottom"
        points="12.5,64.5 46.5,64.5 54,75 19,75"
        fill={fg}
      />

      {/* Facet 3: Primary outer forward-pointing chevron apex (parallel 4.5px bevel gap) */}
      <polygon
        data-rj-facet="chevron"
        points="58.5,13 79.5,44 58.5,75 51,64.5 65,44 51,23.5"
        fill={fg}
      />

      {/* Facet 4: Nested inner forward cargo wedge (parallel bevel slope) */}
      <polygon
        data-rj-facet="inner"
        points="24,27.5 38,27.5 49.5,44 38,60.5 24,60.5 35.5,44"
        fill={innerFg}
      />

      {/* Facet 5: Upper-left folded container corner flap */}
      <polygon
        data-rj-facet="flap"
        points="12.5,27.5 20.5,27.5 14,38.5"
        fill={innerFg}
        fillOpacity="0.85"
      />

      {/* Trade-gold cargo dispatch diamond seated in the lower-left dock */}
      <polygon
        data-rj-seal
        points="15.5,46 20.5,51 15.5,56 10.5,51"
        fill={tradeGold}
      />
    </svg>
  );

  const vtStyle: React.CSSProperties | undefined = viewTransitionName
    ? { viewTransitionName }
    : undefined;

  if (isBadge) {
    return (
      <div
        style={{ width: size, height: size, ...vtStyle }}
        className={`relative shrink-0 rounded-xl bg-gradient-to-br from-[#064E3B] via-[#065F46] to-[#0D9488] flex items-center justify-center ring-1 ring-[#064E3B]/20 shadow-[0_14px_30px_-14px_rgba(6,78,59,0.45)] overflow-hidden ${className}`}
      >
        {/* Subtle internal architectural specular edge */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,rgba(255,255,255,0.16)_0%,transparent_50%,rgba(13,148,136,0.22)_100%)]"
        />
        {svgMark}
      </div>
    );
  }

  return (
    <div
      style={{ width: size, height: size, ...vtStyle }}
      className={`relative shrink-0 flex items-center justify-center ${className}`}
    >
      {svgMark}
    </div>
  );
}

export default RJBrandMark;
