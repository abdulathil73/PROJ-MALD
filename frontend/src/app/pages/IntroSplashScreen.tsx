import { useState, useEffect, useRef, useCallback } from "react";
import { RJBrandMark } from "../components/auth/RJBrandMark";
import {
  gsap,
  useGSAP,
  SplitText,
  RJ_EASE,
  prefersReducedMotion,
} from "../utils/motion";

interface CalibrationPhase {
  key: string;
  label: string;
  status: string;
}

const CALIBRATION_PHASES: CalibrationPhase[] = [
  { key: "spices", label: "Spices", status: "Scanning spices inventory" },
  { key: "nuts", label: "Nuts", status: "Counting nuts & dry fruits" },
  { key: "fruits", label: "Fruits", status: "Verifying fresh fruit cargo" },
  { key: "produce", label: "Produce", status: "Calibrating vegetables ledger" },
];

const BRANCH_CODES = ["CITY", "FBES", "FBEF", "ANNL"] as const;

function IntroSplashScreen({ onFinish }: { onFinish: () => void }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const subTitleRef = useRef<HTMLParagraphElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const percentTextRef = useRef<HTMLSpanElement>(null);
  const progressTrackRef = useRef<HTMLDivElement>(null);

  const masterTlRef = useRef<gsap.core.Timeline | null>(null);
  const finishedRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  // Updates only on the 5 discrete phase thresholds (0..4), avoiding per-frame React re-renders
  const [phaseIndex, setPhaseIndex] = useState(0);
  const phaseIndexRef = useRef(0);

  const commitExit = useCallback((immediate = false) => {
    if (finishedRef.current) return;
    finishedRef.current = true;

    masterTlRef.current?.kill();

    if (immediate || prefersReducedMotion() || !containerRef.current) {
      onFinishRef.current();
      return;
    }

    // Dissolve auxiliary chrome cleanly while leaving the faceted RJ emblem
    // poised for the native View Transition shared-element morph into Login.
    const chromeNodes = containerRef.current.querySelectorAll("[data-intro-chrome]");
    gsap.to(chromeNodes, {
      autoAlpha: 0,
      y: -8,
      duration: 0.22,
      ease: RJ_EASE.exit,
      stagger: 0.025,
      overwrite: "auto",
      onComplete: () => {
        onFinishRef.current();
      },
    });
  }, []);

  // Keyboard shortcut support (Enter / Escape skips immediately)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === "Escape") {
        e.preventDefault();
        commitExit(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [commitExit]);

  useGSAP(
    () => {
      const root = containerRef.current;
      if (!root) return;

      const reduced = prefersReducedMotion();

      const updateProgressDom = (val: number) => {
        const clamped = Math.min(100, Math.max(0, Math.round(val)));
        if (progressBarRef.current) {
          gsap.set(progressBarRef.current, { scaleX: clamped / 100 });
        }
        if (percentTextRef.current) {
          percentTextRef.current.textContent = `${String(clamped).padStart(2, "0")}%`;
        }
        if (progressTrackRef.current) {
          progressTrackRef.current.setAttribute("aria-valuenow", String(clamped));
        }

        const nextPhase =
          clamped >= 100 ? 4 : clamped >= 75 ? 3 : clamped >= 50 ? 2 : clamped >= 25 ? 1 : 0;
        if (nextPhase !== phaseIndexRef.current) {
          phaseIndexRef.current = nextPhase;
          setPhaseIndex(nextPhase);
        }
      };

      if (reduced) {
        updateProgressDom(100);
        const timer = window.setTimeout(() => commitExit(true), 320);
        return () => window.clearTimeout(timer);
      }

      let activeSplits: SplitText[] = [];
      let cancelled = false;

      const buildTimeline = () => {
        if (cancelled || finishedRef.current || !containerRef.current) return;

        const guide = root.querySelector<SVGPathElement>("[data-rj-guide]");
        const topFacet = root.querySelector('[data-rj-facet="top"]');
        const bottomFacet = root.querySelector('[data-rj-facet="bottom"]');
        const chevronFacet = root.querySelector('[data-rj-facet="chevron"]');
        const innerFacet = root.querySelector('[data-rj-facet="inner"]');
        const flapFacet = root.querySelector('[data-rj-facet="flap"]');
        const sealNode = root.querySelector("[data-rj-seal]");
        const accentRule = root.querySelector("[data-rj-rule]");
        const headerRule = root.querySelectorAll("[data-rj-chrome-rule]");
        const chromeFade = root.querySelectorAll("[data-rj-fade]");
        const routeLines = root.querySelectorAll<SVGLineElement>("[data-rj-route-line]");

        // Prepare initial faceted offset states along their true bevel axes
        if (guide) gsap.set(guide, { drawSVG: "0%" });
        if (routeLines.length) gsap.set(routeLines, { drawSVG: "0%" });
        if (topFacet) gsap.set(topFacet, { y: -11, autoAlpha: 0 });
        if (bottomFacet) gsap.set(bottomFacet, { y: 11, autoAlpha: 0 });
        if (chevronFacet) gsap.set(chevronFacet, { x: 16, autoAlpha: 0 });
        if (innerFacet) gsap.set(innerFacet, { x: -14, autoAlpha: 0 });
        if (flapFacet) gsap.set(flapFacet, { x: -8, y: -6, autoAlpha: 0 });
        if (sealNode) {
          gsap.set(sealNode, { scale: 0, autoAlpha: 0, transformOrigin: "50% 50%" });
        }
        if (accentRule) gsap.set(accentRule, { scaleX: 0, transformOrigin: "0% 50%" });
        if (headerRule.length) gsap.set(headerRule, { scaleX: 0, transformOrigin: "0% 50%" });
        if (chromeFade.length) gsap.set(chromeFade, { y: 10, autoAlpha: 0 });

        // Masked line reveal for monumental display typography (SplitText v3.13+ with aria: "auto")
        let titleSplit: SplitText | null = null;
        let subSplit: SplitText | null = null;

        try {
          if (titleRef.current) {
            titleSplit = SplitText.create(titleRef.current, {
              type: "lines",
              mask: "lines",
              aria: "auto",
            });
            activeSplits.push(titleSplit);
          }
          if (subTitleRef.current) {
            subSplit = SplitText.create(subTitleRef.current, {
              type: "lines",
              mask: "lines",
              aria: "auto",
            });
            activeSplits.push(subSplit);
          }
        } catch {
          titleSplit = null;
          subSplit = null;
        }

        const progressState = { value: 0 };

        const tl = gsap.timeline({
          defaults: { overwrite: "auto" },
        });
        masterTlRef.current = tl;

        // 1. Structural guide & perimeter hairlines draw in
        if (guide) {
          tl.to(guide, { drawSVG: "0% 100%", duration: 0.56, ease: RJ_EASE.enter }, 0.02);
        }
        if (routeLines.length) {
          tl.to(
            routeLines,
            { drawSVG: "0% 100%", duration: 0.72, stagger: 0.07, ease: RJ_EASE.enter },
            0.04
          );
        }
        if (headerRule.length) {
          tl.to(
            headerRule,
            { scaleX: 1, duration: 0.58, stagger: 0.06, ease: RJ_EASE.enter },
            0.06
          );
        }

        // 2. Faceted cargo-container segments snap cleanly into architectural lockup
        const facets = [topFacet, bottomFacet, chevronFacet, innerFacet, flapFacet].filter(Boolean);
        if (facets.length) {
          tl.to(
            facets,
            {
              x: 0,
              y: 0,
              autoAlpha: 1,
              duration: 0.62,
              stagger: 0.048,
              ease: RJ_EASE.enter,
            },
            0.08
          );
        }
        if (sealNode) {
          tl.to(
            sealNode,
            {
              scale: 1,
              autoAlpha: 1,
              duration: 0.34,
              ease: "back.out(2)",
            },
            0.38
          );
        }

        // 3. Monumental two-tier horizontal wordmark rises behind line masks
        if (titleSplit?.lines?.length) {
          tl.from(
            titleSplit.lines,
            {
              yPercent: 112,
              duration: 0.64,
              ease: RJ_EASE.enter,
              onComplete: () => {
                titleSplit?.revert();
              },
            },
            0.16
          );
        }
        if (subSplit?.lines?.length) {
          tl.from(
            subSplit.lines,
            {
              yPercent: 112,
              duration: 0.56,
              ease: RJ_EASE.enter,
              onComplete: () => {
                subSplit?.revert();
              },
            },
            0.25
          );
        }

        // 4. Emerald-to-amber precision hairline & calibration rail arrive
        if (accentRule) {
          tl.to(accentRule, { scaleX: 1, duration: 0.58, ease: RJ_EASE.enter }, 0.32);
        }
        if (chromeFade.length) {
          tl.to(
            chromeFade,
            {
              y: 0,
              autoAlpha: 1,
              duration: 0.48,
              stagger: 0.06,
              ease: RJ_EASE.enter,
            },
            0.34
          );
        }

        // 5. Smooth 60fps compositor-driven progress calibration (zero setInterval jitter)
        tl.to(
          progressState,
          {
            value: 100,
            duration: 1.52,
            ease: "power1.inOut",
            onUpdate: () => updateProgressDom(progressState.value),
          },
          0.38
        );

        // 6. Brief settled beat, then clean handoff into Login View Transition
        tl.call(() => commitExit(false), undefined, "+=0.14");
      };

      // Wait briefly for web fonts so SplitText line measurements never shift
      const fontReady =
        typeof document !== "undefined" && document.fonts?.ready
          ? Promise.race([
              document.fonts.ready,
              new Promise<void>((resolve) => window.setTimeout(resolve, 180)),
            ])
          : Promise.resolve();

      void fontReady.then(() => {
        if (!cancelled) buildTimeline();
      });

      return () => {
        cancelled = true;
        masterTlRef.current?.kill();
        activeSplits.forEach((s) => {
          try {
            s.revert();
          } catch {}
        });
      };
    },
    { scope: containerRef }
  );

  const activeStatus =
    phaseIndex >= 4
      ? "Ledger synchronized & ready"
      : CALIBRATION_PHASES[phaseIndex]?.status ?? CALIBRATION_PHASES[0].status;

  return (
    <div
      ref={containerRef}
      className="relative z-10 min-h-[100dvh] w-full flex flex-col justify-between px-5 sm:px-10 py-6 sm:py-8 text-[#141D18] overflow-hidden select-none"
    >
      {/* Subtle animated diagonal shipping-lane trace vectors */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <g transform="rotate(-26 720 450)">
          <line
            data-rj-route-line
            x1="-120"
            y1="450"
            x2="490"
            y2="450"
            stroke="#065F46"
            strokeOpacity="0.16"
            strokeWidth="1.25"
          />
          <line
            data-rj-route-line
            x1="950"
            y1="450"
            x2="1560"
            y2="450"
            stroke="#0D9488"
            strokeOpacity="0.18"
            strokeWidth="1.25"
          />
        </g>
      </svg>

      {/* Top Perimeter Operational Header */}
      <header
        data-intro-chrome
        className="relative z-10 w-full max-w-5xl mx-auto"
      >
        <div
          data-rj-fade
          className="flex items-center justify-between gap-4 pb-3.5 text-xs text-[#466358]"
        >
          <span className="font-medium tracking-[0.02em] text-[#065F46]">
            RJ Group Enterprise Ledger
          </span>
          <div className="flex items-center gap-3 text-[11.5px]">
            <span className="hidden sm:inline">Malé &amp; Hulhumalé</span>
            <span
              aria-hidden="true"
              className="hidden sm:inline-block h-3 w-px bg-[#065F46]/20"
            />
            <span className="font-mono tabular-nums text-[#065F46]/80">
              4 BRANCHES
            </span>
          </div>
        </div>
        <div
          data-rj-chrome-rule
          className="h-px w-full bg-[#065F46]/12"
        />
      </header>

      {/* Center Monumental Brand Lockup (DAZ-inspired horizontal proportion) */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center py-8">
        <div className="w-full max-w-2xl flex flex-col items-center">
          {/* Primary Horizontal Lockup */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-5 sm:gap-7">
            <RJBrandMark
              variant="badge"
              size={84}
              viewTransitionName="rj-brand-mark"
              className="w-[74px] h-[74px] sm:w-[84px] sm:h-[84px]"
            />

            <div
              style={{ viewTransitionName: "rj-intro-copy" }}
              className="flex flex-col items-center sm:items-start text-center sm:text-left"
            >
              <h1
                ref={titleRef}
                className="text-[34px] sm:text-[50px] font-extrabold tracking-[0.09em] leading-[0.98] text-[#064E3B]"
              >
                RJ GROUP
              </h1>
              <p
                ref={subTitleRef}
                className="text-[19px] sm:text-[26px] font-normal tracking-[0.04em] leading-tight text-[#065F46]/85 mt-1"
              >
                Of Companies
              </p>

              {/* Signature emerald-teal-amber trade hairline */}
              <div
                data-rj-rule
                className="h-[2px] w-full max-w-[260px] sm:max-w-[290px] mt-3.5 bg-gradient-to-r from-[#064E3B] via-[#0D9488] to-[#D97706]"
              />

              <p
                data-rj-fade
                className="text-[12.5px] sm:text-[13.5px] font-medium tracking-[0.02em] text-[#466358] mt-2.5"
              >
                Nuts, Spices &amp; Fresh Produce Ledger
              </p>
            </div>
          </div>

          {/* Precision Trade Manifest Calibration Rail */}
          <div
            data-intro-chrome
            data-rj-fade
            className="w-full max-w-[440px] mt-12 sm:mt-14 space-y-3"
          >
            <div className="flex items-center justify-between gap-3 text-xs">
              <span
                className="font-medium text-[#065F46] truncate"
                aria-live="polite"
              >
                {activeStatus}
              </span>
              <span
                ref={percentTextRef}
                className="font-mono text-[12px] font-semibold tabular-nums text-[#064E3B] shrink-0"
              >
                00%
              </span>
            </div>

            {/* GPU-composited scaleX progress bar */}
            <div
              ref={progressTrackRef}
              role="progressbar"
              aria-valuenow={0}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Ledger initialization progress"
              className="h-[3px] w-full rounded-full bg-[#065F46]/12 overflow-hidden"
            >
              <div
                ref={progressBarRef}
                className="h-full w-full origin-left bg-gradient-to-r from-[#065F46] via-[#10B981] to-[#F59E0B] will-change-transform"
                style={{ transform: "scaleX(0)" }}
              />
            </div>

            {/* Four real commodity divisions */}
            <div className="grid grid-cols-4 gap-2 pt-1.5">
              {CALIBRATION_PHASES.map((item, idx) => {
                const isDone = phaseIndex > idx;
                const isActive = phaseIndex === idx;
                return (
                  <div
                    key={item.key}
                    className="flex flex-col gap-1.5"
                  >
                    <div
                      className={`h-[2px] w-full rounded-full transition-colors duration-150 ${
                        isDone
                          ? "bg-[#059669]"
                          : isActive
                            ? "bg-[#D97706]"
                            : "bg-[#065F46]/12"
                      }`}
                    />
                    <span
                      className={`text-[11px] leading-none transition-colors duration-150 ${
                        isDone || isActive
                          ? "text-[#064E3B] font-semibold"
                          : "text-[#526058]/60 font-medium"
                      }`}
                    >
                      {item.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </main>

      {/* Bottom Perimeter Strip & Skip Control */}
      <footer
        data-intro-chrome
        className="relative z-10 w-full max-w-5xl mx-auto"
      >
        <div
          data-rj-chrome-rule
          className="h-px w-full bg-[#065F46]/12 mb-3"
        />
        <div
          data-rj-fade
          className="flex items-center justify-center sm:justify-between gap-4"
        >
          <div className="hidden sm:flex items-center gap-2">
            {BRANCH_CODES.map((code) => (
              <span
                key={code}
                className="px-2 py-0.5 rounded text-[10.5px] font-mono font-medium tracking-tight text-[#065F46]/75 bg-[#065F46]/[0.05] border border-[#065F46]/10"
              >
                {code}
              </span>
            ))}
          </div>

          <button
            type="button"
            onClick={() => commitExit(false)}
            className="group inline-flex items-center gap-2.5 min-h-[44px] px-3.5 py-2 rounded-md text-xs font-medium text-[#065F46] hover:text-[#064E3B] hover:bg-[#065F46]/[0.06] transition-colors cursor-pointer"
          >
            <span className="relative">
              Skip intro
              <span
                aria-hidden="true"
                className="absolute left-0 -bottom-0.5 h-px w-full origin-left scale-x-0 bg-[#064E3B] transition-transform duration-200 ease-out group-hover:scale-x-100"
              />
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] font-mono text-[#526058]">
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#D3E0D9] text-[#065F46]">
                Enter
              </kbd>
              <span>/</span>
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#D3E0D9] text-[#065F46]">
                Esc
              </kbd>
            </span>
          </button>
        </div>
      </footer>
    </div>
  );
}

export default IntroSplashScreen;
