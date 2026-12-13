import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

/**
 * State preserver for forms.
 *
 * `useDraftState` works like `useState`, but keeps the value in localStorage so an unsaved form survives
 * switching pages, refreshing and closing the browser. Drafts are stored per company and per signed-in
 * user. A field whose value goes back to its starting value is removed, so when a form is saved or
 * cleared (which resets its fields) the draft disappears by itself.
 */

const PREFIX = "rjgoc_draft:";

function draftOwner(): string {
  try {
    const company = localStorage.getItem("active_company_id") || "default";
    const session = JSON.parse(localStorage.getItem("active_user_session") || "{}");
    return `${company}:${session?.id || session?.username || "anon"}`;
  } catch {
    return "default:anon";
  }
}

const fullKeyFor = (key: string, owner = draftOwner()) => `${PREFIX}${owner}:${key}`;

function read<T>(fullKey: string): { found: boolean; value?: T } {
  try {
    const raw = localStorage.getItem(fullKey);
    return raw === null ? { found: false } : { found: true, value: JSON.parse(raw) as T };
  } catch {
    return { found: false };
  }
}

function strip<T>(value: T, omit?: string[]): T {
  if (!omit?.length || !value || typeof value !== "object" || Array.isArray(value)) return value;
  const copy: any = { ...(value as any) };
  for (const k of omit) delete copy[k];
  return copy;
}

export function useDraftState<T>(
  key: string,
  initial: T | (() => T),
  options?: { omit?: string[]; paused?: boolean }
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const omit = options?.omit;
  // paused: do not save (e.g. while an existing record is being edited, so its data never becomes a "new" draft).
  const paused = Boolean(options?.paused);
  const initialRef = useRef<{ v: T } | null>(null);
  if (initialRef.current === null) {
    initialRef.current = { v: typeof initial === "function" ? (initial as () => T)() : initial };
  }
  const initialValue = initialRef.current.v;
  const owner = draftOwner();
  const fullKey = useMemo(() => fullKeyFor(key, owner), [key, owner]);

  const load = (k: string): T => {
    const r = read<T>(k);
    if (!r.found) return initialValue;
    // Fields left out of the draft (e.g. passwords) keep their starting value.
    if (omit?.length && r.value && typeof r.value === "object" && !Array.isArray(r.value)) {
      return { ...(initialValue as any), ...(r.value as any) };
    }
    return r.value as T;
  };

  const [value, setValue] = useState<T>(() => load(fullKey));
  const loadedKey = useRef(fullKey);

  useEffect(() => {
    // Company or user changed while the form is open: show that owner's draft instead.
    if (loadedKey.current !== fullKey) {
      loadedKey.current = fullKey;
      setValue(load(fullKey));
      return;
    }
    if (paused) return;
    try {
      const saved = JSON.stringify(strip(value, omit));
      if (saved === JSON.stringify(strip(initialValue, omit))) localStorage.removeItem(fullKey);
      else localStorage.setItem(fullKey, saved);
    } catch {
      /* storage full or blocked: the form still works, it just isn't preserved */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, fullKey, paused]);

  return [value, setValue];
}

/** True when any draft field under `scope` (e.g. "sales.billing") exists for the current company/user. */
export function hasDraft(scope: string, exactField = false): boolean {
  const start = exactField ? fullKeyFor(scope) : fullKeyFor(`${scope}.`);
  if (exactField) {
    try { return localStorage.getItem(start) !== null; } catch { return false; }
  }
  try {
    for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i)?.startsWith(start)) return true;
  } catch {}
  return false;
}

/** Remove every draft field under `scope` for the current company/user. */
export function clearDraft(scope: string) {
  const start = fullKeyFor(`${scope}.`);
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(start)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {}
}

/**
 * Tell the user once, when a form opens, that unsaved work was restored.
 * Call it BEFORE the form's useDraftState hooks so it sees the drafts as they were on arrival.
 */
export function useDraftRestoredNotice(scope: string, label: string, fields?: string[]) {
  const had = useRef<boolean | null>(null);
  // With `fields`, only those (typed by the user) count; fields the page fills in by itself do not.
  if (had.current === null) had.current = fields?.length ? fields.some((f) => hasDraft(`${scope}.${f}`.replace(/\.$/, ""), true)) : hasDraft(scope);
  useEffect(() => {
    if (had.current) toast.info(`Unsaved ${label} restored. Save it, or clear the form to discard it.`, { duration: 6000 });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
