export const UPPERCASE_MODE_STORAGE_KEY = "rjgoc_uppercase_mode";

const EXCLUDED_FIELD_HINT_RE =
  /\b(email|e-mail|password|passcode|username|user\s*name|url|website|http|login)\b/i;

export function isUppercaseEligibleElement(
  el: EventTarget | null | undefined
): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el || typeof el !== "object") return false;
  const tag = String((el as any).tagName || "").toUpperCase();
  if (tag !== "INPUT" && tag !== "TEXTAREA") return false;

  const input = el as HTMLInputElement | HTMLTextAreaElement;
  if (input.disabled || input.readOnly) return false;
  if (typeof input.closest === "function" && input.closest('[data-no-uppercase="true"]')) {
    return false;
  }

  if (tag === "INPUT") {
    const type = String((input as HTMLInputElement).type || "text").toLowerCase();
    if (type !== "text" && type !== "search") return false;
  }

  const hints = [
    input.id || "",
    input.name || "",
    input.getAttribute?.("placeholder") || "",
    input.getAttribute?.("aria-label") || "",
    input.getAttribute?.("autocomplete") || "",
  ].join(" ");

  if (EXCLUDED_FIELD_HINT_RE.test(hints)) return false;
  return true;
}

export function convertTextToUppercase(value: string): string {
  return String(value ?? "").toUpperCase();
}

export function convertElementValueToUppercase(
  el: HTMLInputElement | HTMLTextAreaElement
): boolean {
  const current = el.value;
  if (!current) return false;
  const upper = current.toUpperCase();
  if (upper === current) return false;

  let start: number | null = null;
  let end: number | null = null;
  try {
    start = el.selectionStart;
    end = el.selectionEnd;
  } catch {
    // Some input types do not support selectionStart/End
  }

  const proto =
    typeof window !== "undefined"
      ? el.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement?.prototype
        : window.HTMLInputElement?.prototype
      : null;
  const nativeSetter = proto ? Object.getOwnPropertyDescriptor(proto, "value")?.set : null;
  if (nativeSetter) {
    // Use the native prototype setter so React's instance value tracker (_valueTracker)
    // is NOT prematurely updated before React's bubble-phase onChange fires.
    nativeSetter.call(el, upper);
  } else {
    el.value = upper;
  }

  if (start !== null && end !== null && typeof el.setSelectionRange === "function") {
    try {
      el.setSelectionRange(start, end);
    } catch {
      // Ignore selection restoration errors
    }
  }
  return true;
}

/**
 * Installs a window-level capture-phase listener so every eligible text input/textarea
 * automatically converts lowercase typing & pasting to CAPITAL LETTERS before React reads `e.target.value`.
 */
export function installGlobalUppercaseListener(): () => void {
  if (typeof window === "undefined") return () => {};

  const onInputCapture = (e: Event) => {
    const target = e.target;
    if ((e as InputEvent).isComposing) return;
    if (!isUppercaseEligibleElement(target)) return;
    convertElementValueToUppercase(target);
  };

  window.addEventListener("input", onInputCapture, true);
  return () => {
    window.removeEventListener("input", onInputCapture, true);
  };
}

/**
 * Converts existing lowercase values in currently mounted eligible inputs to UPPERCASE
 * and dispatches an input event so React controlled state picks up the uppercase value.
 */
export function convertVisibleInputsToUppercase(): number {
  if (typeof document === "undefined") return 0;
  let converted = 0;
  const nodes = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "input, textarea"
  );
  nodes.forEach((el) => {
    if (!isUppercaseEligibleElement(el)) return;
    if (!el.value || el.value === el.value.toUpperCase()) return;
    const proto =
      el.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement?.prototype
        : window.HTMLInputElement?.prototype;
    const setter = proto ? Object.getOwnPropertyDescriptor(proto, "value")?.set : null;
    const upper = el.value.toUpperCase();
    if (setter) {
      setter.call(el, upper);
    } else {
      el.value = upper;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    converted++;
  });
  return converted;
}

export function readStoredUppercaseMode(): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(UPPERCASE_MODE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeStoredUppercaseMode(enabled: boolean): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(UPPERCASE_MODE_STORAGE_KEY, String(Boolean(enabled)));
  } catch {
    // Ignore storage quota errors
  }
}
