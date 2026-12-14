import { useState, useEffect } from "react";
import { flushSync } from "react-dom";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { CustomEase } from "gsap/CustomEase";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { SplitText } from "gsap/SplitText";

// Register GSAP plugins once at module scope (free since GSAP 3.13)
gsap.registerPlugin(useGSAP, CustomEase, DrawSVGPlugin, SplitText);

// Signature motion curves tailored to architectural logistics precision
if (typeof window !== "undefined") {
  CustomEase.create("rj-expo", "M0,0 C0.19,1 0.22,1 1,1");
  CustomEase.create("rj-snap", "M0,0 C0.76,0 0.24,1 1,1");
}

export const RJ_EASE = {
  enter: "rj-expo",
  transition: "rj-snap",
  exit: "power2.in",
  ui: "power3.out",
} as const;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  const override = document.documentElement.dataset.motion;
  if (override === "reduced") return true;
  if (override === "full") return false;
  return window.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false;
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => prefersReducedMotion());

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(REDUCED_MOTION_QUERY);
    const sync = () => setReduced(prefersReducedMotion());
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  return reduced;
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (
    updateCallback: () => void | Promise<void>
  ) => {
    ready: Promise<void>;
    finished: Promise<void>;
    updateCallbackDone: Promise<void>;
  };
};

export type AuthTransitionType = "intro-to-login" | "login-to-app";

/**
 * Runs a DOM state update inside the browser's native View Transitions API
 * using React 18's flushSync so shared elements (view-transition-name) morph
 * smoothly on the compositor. Falls back cleanly on unsupported browsers or
 * when the user prefers reduced motion.
 */
export function runViewTransition(
  update: () => void,
  type?: AuthTransitionType
): Promise<void> {
  if (typeof document === "undefined") {
    update();
    return Promise.resolve();
  }

  const doc = document as ViewTransitionDocument;
  const reduced = prefersReducedMotion();

  if (!doc.startViewTransition || reduced) {
    update();
    return Promise.resolve();
  }

  const root = document.documentElement;
  if (type) {
    root.dataset.vt = type;
  }

  try {
    const transition = doc.startViewTransition(() => {
      flushSync(() => {
        update();
      });
    });

    return transition.finished
      .catch(() => {})
      .finally(() => {
        if (type && root.dataset.vt === type) {
          delete root.dataset.vt;
        }
      });
  } catch {
    if (type && root.dataset.vt === type) {
      delete root.dataset.vt;
    }
    update();
    return Promise.resolve();
  }
}

const SHAKE_SWINGS = [1, -0.8, 0.55, -0.3, 0.12, 0];

/**
 * Damped horizontal shake accent for invalid input / refused login.
 * Restores the element's inline transform cleanly when finished or interrupted.
 */
export function shakeElement(
  target: HTMLElement | null,
  distance = 9,
  duration = 0.38
): gsap.core.Timeline | null {
  if (!target || prefersReducedMotion()) return null;

  const savedValue = target.style.getPropertyValue("transform");
  const savedPriority = target.style.getPropertyPriority("transform");

  const restore = () => {
    gsap.set(target, { clearProps: "transform,translate" });
    if (savedValue) {
      target.style.setProperty("transform", savedValue, savedPriority);
    }
  };

  const tl = gsap.timeline({
    defaults: { overwrite: "auto" },
    onComplete: restore,
    onInterrupt: restore,
  });

  const step = duration / SHAKE_SWINGS.length;
  for (const swing of SHAKE_SWINGS) {
    tl.to(target, { x: swing * distance, duration: step, ease: "sine.inOut" });
  }

  return tl;
}

export { gsap, useGSAP, DrawSVGPlugin, SplitText };
