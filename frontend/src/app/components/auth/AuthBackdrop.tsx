import React from "react";

/**
 * Persistent architectural backdrop shared across the Opening and Login screens.
 * Uses subtle angled container-bay geometry inspired by maritime logistics decks,
 * strictly within RJ Group's existing off-white, forest-emerald, teal, and
 * muted-amber palette.
 *
 * Isolated with view-transition-name: rj-auth-backdrop so it remains steady
 * with zero flash during the Opening -> Login View Transition.
 */
export function AuthBackdrop() {
  return (
    <div
      aria-hidden="true"
      style={{ viewTransitionName: "rj-auth-backdrop" }}
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#FAF8F5] select-none"
    >
      {/* Subtle mineral-emerald radial illumination (preserves RJ Group's light canvas) */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `
            radial-gradient(ellipse 68% 58% at 50% 42%, rgba(16, 185, 129, 0.08) 0%, rgba(20, 184, 166, 0.03) 45%, transparent 76%),
            radial-gradient(ellipse 46% 42% at 86% 18%, rgba(217, 119, 6, 0.045) 0%, transparent 70%),
            radial-gradient(ellipse 48% 44% at 14% 84%, rgba(6, 95, 70, 0.045) 0%, transparent 72%)
          `,
        }}
      />

      {/* Diagonal container-deck structural geometry (mirrors maritime cargo axis) */}
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <g transform="rotate(-26 720 450)" opacity="0.9">
          {/* Primary maritime transit corridors */}
          <line x1="-220" y1="210" x2="1760" y2="210" stroke="#065F46" strokeOpacity="0.065" strokeWidth="1" />
          <line x1="-220" y1="330" x2="1760" y2="330" stroke="#065F46" strokeOpacity="0.05" strokeWidth="1" />
          <line x1="-220" y1="570" x2="1760" y2="570" stroke="#065F46" strokeOpacity="0.05" strokeWidth="1" />
          <line x1="-220" y1="690" x2="1760" y2="690" stroke="#065F46" strokeOpacity="0.065" strokeWidth="1" />

          {/* Cross-bay structural ribs */}
          <line x1="220" y1="-160" x2="220" y2="1080" stroke="#065F46" strokeOpacity="0.045" strokeWidth="1" />
          <line x1="560" y1="-160" x2="560" y2="1080" stroke="#065F46" strokeOpacity="0.035" strokeWidth="1" />
          <line x1="900" y1="-160" x2="900" y2="1080" stroke="#065F46" strokeOpacity="0.035" strokeWidth="1" />
          <line x1="1240" y1="-160" x2="1240" y2="1080" stroke="#065F46" strokeOpacity="0.045" strokeWidth="1" />

          {/* Quiet container-stack tonal planes in brand emerald, teal & restrained amber */}
          <rect x="64" y="132" width="128" height="44" rx="2" fill="#065F46" fillOpacity="0.032" stroke="#065F46" strokeOpacity="0.07" />
          <rect x="206" y="132" width="84" height="44" rx="2" fill="#0D9488" fillOpacity="0.035" />
          <rect x="1086" y="152" width="136" height="42" rx="2" fill="#065F46" fillOpacity="0.03" stroke="#065F46" strokeOpacity="0.065" />
          <rect x="1238" y="152" width="76" height="42" rx="2" fill="#D97706" fillOpacity="0.04" />

          <rect x="112" y="708" width="142" height="46" rx="2" fill="#0D9488" fillOpacity="0.032" stroke="#065F46" strokeOpacity="0.06" />
          <rect x="270" y="708" width="74" height="46" rx="2" fill="#D97706" fillOpacity="0.036" />
          <rect x="1040" y="708" width="118" height="46" rx="2" fill="#065F46" fillOpacity="0.032" stroke="#065F46" strokeOpacity="0.07" />
          <rect x="1174" y="708" width="96" height="46" rx="2" fill="#10B981" fillOpacity="0.035" />

          {/* Directional chevron corner markers */}
          <path d="M214 210 L226 210 M220 204 L220 216" stroke="#065F46" strokeOpacity="0.16" strokeWidth="1.2" />
          <path d="M1234 690 L1246 690 M1240 684 L1240 696" stroke="#065F46" strokeOpacity="0.16" strokeWidth="1.2" />
        </g>
      </svg>

      {/* Architectural edge vignette for calm focus toward center */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 50%, transparent 56%, rgba(6, 78, 59, 0.035) 100%)",
        }}
      />
    </div>
  );
}

export default AuthBackdrop;
