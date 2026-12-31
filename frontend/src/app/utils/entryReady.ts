// "Ready for the next entry", app-wide.
// When a form is submitted and the save succeeds (a green success toast appears), the cursor goes back
// to the first field of that form so the user can type the next entry straight away, like Sales Billing
// does after Save & Execute. Works for every form (masters, vouchers, spoilage, godowns, offers, …)
// without touching each save handler.
//
//  • Pick the starting field yourself with  data-first-field  on an input/select/textarea.
//  • Opt a form out with  data-no-entry-ready  on the <form>.
//  • A button that saves without submitting a form can opt in with  data-entry-save  (the nearest
//    <form> or [data-entry-form] around it is used).

const TEXT_LIKE = 'input:not([type]),input[type="text"],input[type="search"],input[type="number"],input[type="email"],input[type="tel"],input[type="url"],textarea';
const ANY_FIELD = `${TEXT_LIKE},select,input[type="date"]`;
const ARM_WINDOW_MS = 8000;

function isUsable(el: Element): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement {
  const f = el as HTMLInputElement;
  if (f.disabled || (f as HTMLInputElement).readOnly) return false;
  if (f.closest("[aria-hidden='true'],[inert]")) return false;
  const r = f.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  const cs = getComputedStyle(f);
  return cs.visibility !== "hidden" && cs.display !== "none";
}

/** The field a new entry starts from: [data-first-field], else the first text box, else the first field. */
export function firstEntryField(root: ParentNode): HTMLElement | null {
  const marked = Array.from(root.querySelectorAll("[data-first-field]")).find(isUsable);
  if (marked) return marked as HTMLElement;
  const text = Array.from(root.querySelectorAll(TEXT_LIKE)).find(isUsable);
  if (text) return text as HTMLElement;
  const any = Array.from(root.querySelectorAll(ANY_FIELD)).find(isUsable);
  return (any as HTMLElement) || null;
}

/** Put the cursor in the form's starting field (and select its text). Returns true when it moved. */
export function focusFirstEntryField(root: ParentNode | null | undefined): boolean {
  if (!root) return false;
  const el = firstEntryField(root);
  if (!el) return false;
  el.focus({ preventScroll: false });
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    try { el.select(); } catch { /* number inputs can't select */ }
  }
  return true;
}

let armed: { root: Element; at: number; sig: string } | null = null;

/** Identifies a form by its starting field, so it can be found again if the page rebuilds it after saving. */
function formSignature(root: ParentNode): string {
  const el = firstEntryField(root) as HTMLInputElement | null;
  if (!el) return "";
  return [el.tagName, el.getAttribute("type") || "", el.getAttribute("placeholder") || "", el.getAttribute("name") || "", el.hasAttribute("data-first-field") ? "1" : ""].join("|");
}

function findFormBySignature(sig: string): Element | null {
  if (!sig) return null;
  const forms = Array.from(document.querySelectorAll("form,[data-entry-form]"));
  return forms.find(f => formSignature(f) === sig) || null;
}
let installed = false;

function arm(root: Element | null) {
  if (!root || root.hasAttribute("data-no-entry-ready")) return;
  armed = { root, at: Date.now(), sig: formSignature(root) };
}

function onSuccessToast() {
  const a = armed;
  if (!a || Date.now() - a.at > ARM_WINDOW_MS) return;
  armed = null;
  // Let React finish clearing the form first. If the page rebuilt the form, find the same form again
  // for a short while; if it's gone for good (e.g. a popup that saved and closed), do nothing.
  let tries = 0;
  const attempt = () => {
    const root = a.root.isConnected ? a.root : findFormBySignature(a.sig);
    if (!root) {
      if (++tries < 20) setTimeout(attempt, 150);
      return;
    }
    // Don't pull focus out of a popup that opened after the save (e.g. an invoice preview).
    const active = document.activeElement as HTMLElement | null;
    const dialog = active?.closest('[role="dialog"],[aria-modal="true"]');
    if (dialog && !dialog.contains(root)) return;
    focusFirstEntryField(root);
  };
  setTimeout(attempt, 60);
}

export function installEntryReady() {
  if (installed || typeof document === "undefined") return;
  installed = true;

  document.addEventListener("submit", e => arm(e.target as Element), true);
  document.addEventListener(
    "click",
    e => {
      const btn = (e.target as Element | null)?.closest?.("[data-entry-save]");
      if (btn) arm(btn.closest("form,[data-entry-form]"));
    },
    true
  );

  // Watch for a success toast (sonner renders [data-sonner-toast][data-type="success"]).
  // Fast-path exit when no form submission is armed to avoid scanning DOM mutations during normal typing.
  new MutationObserver(mutations => {
    if (!armed) return;
    if (Date.now() - armed.at > ARM_WINDOW_MS) {
      armed = null;
      return;
    }
    for (const m of mutations) {
      for (const n of Array.from(m.addedNodes)) {
        if (!(n instanceof HTMLElement)) continue;
        const toast = n.matches?.("[data-sonner-toast]") ? n : n.querySelector?.("[data-sonner-toast]");
        if (toast && toast.getAttribute("data-type") === "success") {
          onSuccessToast();
          return;
        }
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
}
