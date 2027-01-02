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

// Active scope-clear listeners so clearDraft(scope) synchronously cancels pending debounced writes
// and resets each hook's baseline after a form is posted/cleared (preventing stale re-writes).
type ScopeClearListener = (clearedScopePrefix: string) => void;
const scopeClearListeners = new Set<ScopeClearListener>();

// Module-level cache for draftOwner so rendering 18+ useDraftState hooks doesn't JSON.parse on every keystroke
let cachedOwnerCompany = "";
let cachedOwnerSessionRaw: string | null = null;
let cachedOwnerValue = "default:anon";

function draftOwner(): string {
  try {
    const company = localStorage.getItem("active_company_id") || "default";
    const sessionRaw = localStorage.getItem("active_user_session");
    if (company === cachedOwnerCompany && sessionRaw === cachedOwnerSessionRaw) {
      return cachedOwnerValue;
    }
    const session = sessionRaw ? JSON.parse(sessionRaw) : {};
    cachedOwnerCompany = company;
    cachedOwnerSessionRaw = sessionRaw;
    cachedOwnerValue = `${company}:${session?.id || session?.username || "anon"}`;
    return cachedOwnerValue;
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

const DRAFT_WRITE_DEBOUNCE_MS = 280;

export function useDraftState<T>(
  key: string,
  initial: T | (() => T),
  options?: { omit?: string[]; paused?: boolean }
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const omit = options?.omit;
  // paused: do not save (e.g. while an existing record is being edited, so its data never becomes a "new" draft).
  const paused = Boolean(options?.paused);
  const initialRef = useRef<{ v: T; json: string } | null>(null);
  if (initialRef.current === null) {
    const initVal = typeof initial === "function" ? (initial as () => T)() : initial;
    let initJson = "";
    try {
      initJson = JSON.stringify(strip(initVal, omit));
    } catch {}
    initialRef.current = { v: initVal, json: initJson };
  }
  const initialValue = initialRef.current.v;
  const initialJson = initialRef.current.json;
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
  const latestWriteRef = useRef<{ key: string; value: T; paused: boolean; omit?: string[]; initialJson: string }>({
    key: fullKey,
    value,
    paused,
    omit,
    initialJson,
  });
  latestWriteRef.current = { key: fullKey, value, paused, omit, initialJson };

  const persistNow = (target: { key: string; value: T; paused: boolean; omit?: string[]; initialJson: string }) => {
    if (target.paused) return;
    try {
      const saved = JSON.stringify(strip(target.value, target.omit));
      if (saved === target.initialJson) localStorage.removeItem(target.key);
      else localStorage.setItem(target.key, saved);
    } catch {
      /* storage full or blocked: the form still works, it just isn't preserved */
    }
  };

  const dirtyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingClearRef = useRef(false);
  const clearResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // Company or user changed while the form is open: show that owner's draft instead.
    if (loadedKey.current !== fullKey) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      loadedKey.current = fullKey;
      dirtyRef.current = false;
      pendingClearRef.current = false;
      setValue(load(fullKey));
      return;
    }
    if (pendingClearRef.current) {
      // This render is the direct result of clearDraft(scope) after posting/clearing a form:
      // adopt the cleared value as the fresh baseline and never re-write stale draft keys.
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      dirtyRef.current = false;
      let nextInitJson = "";
      try {
        nextInitJson = JSON.stringify(strip(value, omit));
      } catch {}
      initialRef.current = { v: value, json: nextInitJson };
      latestWriteRef.current = { key: fullKey, value, paused, omit, initialJson: nextInitJson };
      try {
        localStorage.removeItem(fullKey);
      } catch {}
      return;
    }
    if (paused) return;
    dirtyRef.current = true;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      dirtyRef.current = false;
      persistNow(latestWriteRef.current);
    }, DRAFT_WRITE_DEBOUNCE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, fullKey, paused]);

  // After the commit triggered by clearDraft(scope), re-arm normal draft persistence for the next bill.
  useEffect(() => {
    if (pendingClearRef.current) {
      pendingClearRef.current = false;
      if (clearResetTimerRef.current) {
        clearTimeout(clearResetTimerRef.current);
        clearResetTimerRef.current = null;
      }
    }
  });

  // Subscribe to clearDraft(scope) notifications & flush pending debounced drafts on unmount/unload
  useEffect(() => {
    const onScopeClear: ScopeClearListener = (clearedScopePrefix) => {
      if (!latestWriteRef.current.key.startsWith(clearedScopePrefix)) return;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      dirtyRef.current = false;
      pendingClearRef.current = true;
      if (clearResetTimerRef.current) clearTimeout(clearResetTimerRef.current);
      clearResetTimerRef.current = setTimeout(() => {
        clearResetTimerRef.current = null;
        pendingClearRef.current = false;
      }, 60);
      try {
        localStorage.removeItem(latestWriteRef.current.key);
      } catch {}
    };
    scopeClearListeners.add(onScopeClear);

    const flush = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (dirtyRef.current && !pendingClearRef.current) {
        dirtyRef.current = false;
        persistNow(latestWriteRef.current);
      }
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      scopeClearListeners.delete(onScopeClear);
      if (clearResetTimerRef.current) {
        clearTimeout(clearResetTimerRef.current);
        clearResetTimerRef.current = null;
      }
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      flush();
    };
  }, []);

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

/** Remove every draft field under `scope` for the current company/user and cancel pending writes. */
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
  scopeClearListeners.forEach((fn) => {
    try {
      fn(start);
    } catch {}
  });
}

/**
 * Tell the user once, when a form opens, that unsaved work was restored.
 * Call it BEFORE the form's useDraftState hooks so it sees the drafts as they were on arrival.
 */
export function useDraftRestoredNotice(scope: string, label: string, fields?: string[], suppress = false) {
  const had = useRef<boolean | null>(null);
  // With `fields`, only those (typed by the user) count; fields the page fills in by itself do not.
  if (had.current === null) {
    had.current = suppress
      ? false
      : fields?.length
        ? fields.some((f) => hasDraft(`${scope}.${f}`.replace(/\.$/, ""), true))
        : hasDraft(scope);
  }
  useEffect(() => {
    if (had.current && !suppress) toast.info(`Unsaved ${label} restored. Save it, or clear the form to discard it.`, { duration: 6000 });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
