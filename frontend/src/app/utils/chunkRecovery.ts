import { lazy, type ComponentType, type LazyExoticComponent } from "react";

export type RecoveryAppState = "intro" | "login" | "main";

export interface PendingRecoveryState {
  page: string;
  appState: RecoveryAppState;
  savedAt: number;
  pendingEditRecord?: unknown;
}

export const CHUNK_RELOAD_GUARD_KEY = "rjgoc_chunk_reload_guard";
export const PENDING_RECOVERY_STATE_KEY = "rjgoc_chunk_recovery_state";
export const RELOAD_QUERY_PARAM = "__app_reload";
export const RELOAD_COOLDOWN_MS = 20_000;
export const RECOVERY_STATE_TTL_MS = 45_000;

const ENTRY_BUNDLE_REGEX = /assets\/index-[A-Za-z0-9_-]+\.js/;

const CHUNK_ERROR_PATTERNS: RegExp[] = [
  /ChunkLoadError/i,
  /Failed to fetch dynamically imported module/i,
  /Importing a module script failed/i,
  /error loading dynamically imported module/i,
  /Loading chunk [\w-]+ failed/i,
  /Loading CSS chunk [\w-]+ failed/i,
  /Unable to preload CSS for/i,
  /Failed to load module script/i,
  /Expected a JavaScript(?:-or-Wasm)? module script/i,
  /MIME type of ["']?text\/html["']?/i,
];

let updateAvailable = false;
let currentActivePage = "dashboard";
let currentAppState: RecoveryAppState = "intro";
let currentPendingEditRecord: unknown = null;
let buildCheckInFlight: Promise<boolean> | null = null;
const updateListeners = new Set<() => void>();

function getSafeSessionStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function setRecoveryNavigationContext(ctx: {
  page?: string;
  appState?: RecoveryAppState;
  pendingEditRecord?: unknown;
}): void {
  if (typeof ctx.page === "string" && ctx.page.trim()) {
    currentActivePage = ctx.page.trim();
  }
  if (ctx.appState) {
    currentAppState = ctx.appState;
  }
  if ("pendingEditRecord" in ctx) {
    currentPendingEditRecord = ctx.pendingEditRecord ?? null;
  }
}

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const parts: string[] = [];
  if (typeof error === "string") {
    parts.push(error);
  } else if (typeof error === "object") {
    const anyErr = error as { name?: unknown; message?: unknown; cause?: unknown };
    if (typeof anyErr.name === "string") parts.push(anyErr.name);
    if (typeof anyErr.message === "string") parts.push(anyErr.message);
    if (anyErr.cause && typeof anyErr.cause === "object") {
      const causeMsg = (anyErr.cause as { message?: unknown }).message;
      if (typeof causeMsg === "string") parts.push(causeMsg);
    }
  }
  const combined = parts.join(" ");
  if (!combined) return false;
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(combined));
}

export function extractEntryBundleFromHtml(htmlOrSrc: string): string | null {
  if (!htmlOrSrc) return null;
  const match = String(htmlOrSrc).match(ENTRY_BUNDLE_REGEX);
  return match ? match[0] : null;
}

export function getRunningEntryBundle(): string | null {
  if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") {
    return null;
  }
  const scripts = document.querySelectorAll('script[type="module"][src]');
  for (let i = 0; i < scripts.length; i++) {
    const src = scripts[i]?.getAttribute?.("src") || "";
    const found = extractEntryBundleFromHtml(src);
    if (found) return found;
  }
  return null;
}

export function buildCacheBustedReloadUrl(href: string, now = Date.now()): string {
  try {
    const url = new URL(href);
    url.searchParams.set(RELOAD_QUERY_PARAM, String(now));
    return url.toString();
  } catch {
    const sep = href.includes("?") ? "&" : "?";
    return `${href}${sep}${RELOAD_QUERY_PARAM}=${now}`;
  }
}

export function stripRecoveryQueryParam(): void {
  if (typeof window === "undefined" || typeof window.history?.replaceState !== "function") {
    return;
  }
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(RELOAD_QUERY_PARAM)) return;
    url.searchParams.delete(RELOAD_QUERY_PARAM);
    const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, "", cleanUrl || "/");
  } catch {
    /* ignore malformed URLs in non-browser harnesses */
  }
}

export function canAutoReloadNow(
  storage: Pick<Storage, "getItem"> | null = getSafeSessionStorage(),
  now = Date.now()
): boolean {
  if (!storage) return true;
  try {
    const raw = storage.getItem(CHUNK_RELOAD_GUARD_KEY);
    if (!raw) return true;
    const lastTs = Number(raw);
    if (!Number.isFinite(lastTs) || lastTs <= 0) return true;
    return now - lastTs >= RELOAD_COOLDOWN_MS;
  } catch {
    return true;
  }
}

export function markAutoReloadAttempt(
  storage: Pick<Storage, "setItem"> | null = getSafeSessionStorage(),
  now = Date.now()
): void {
  if (!storage) return;
  try {
    storage.setItem(CHUNK_RELOAD_GUARD_KEY, String(now));
  } catch {
    /* ignore storage quota errors */
  }
}

function stripOversizedPhotosForStorage(record: unknown): unknown {
  if (!record || typeof record !== "object") return record;
  try {
    const copy: any = { ...(record as any) };
    if (Array.isArray(copy.items)) {
      copy.items = copy.items.map((it: any) => {
        if (!it || typeof it !== "object") return it;
        const { deliveryPhoto: _p, ...rest } = it;
        return rest;
      });
    }
    delete copy.deliveryPhoto;
    delete copy.deliveryPhotos;
    return copy;
  } catch {
    return record;
  }
}

export function saveRecoveryState(
  state: { page: string; appState: RecoveryAppState; pendingEditRecord?: unknown },
  storage: Pick<Storage, "setItem"> | null = getSafeSessionStorage(),
  now = Date.now()
): void {
  if (!storage) return;
  try {
    const payload: PendingRecoveryState = {
      page: state.page || "dashboard",
      appState: state.appState || "intro",
      savedAt: now,
      ...(state.pendingEditRecord ? { pendingEditRecord: stripOversizedPhotosForStorage(state.pendingEditRecord) } : {}),
    };
    storage.setItem(PENDING_RECOVERY_STATE_KEY, JSON.stringify(payload));
  } catch {
    // Fallback without pendingEditRecord if storage quota is tight
    try {
      const minimal: PendingRecoveryState = {
        page: state.page || "dashboard",
        appState: state.appState || "intro",
        savedAt: now,
      };
      storage.setItem(PENDING_RECOVERY_STATE_KEY, JSON.stringify(minimal));
    } catch {
      /* ignore storage quota errors */
    }
  }
}

export function consumeRecoveryState(
  storage: Pick<Storage, "getItem" | "removeItem"> | null = getSafeSessionStorage(),
  now = Date.now()
): PendingRecoveryState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PENDING_RECOVERY_STATE_KEY);
    if (!raw) return null;
    storage.removeItem(PENDING_RECOVERY_STATE_KEY);
    const parsed = JSON.parse(raw) as Partial<PendingRecoveryState> | null;
    if (!parsed || typeof parsed.page !== "string" || !parsed.page.trim()) {
      return null;
    }
    const savedAt = Number(parsed.savedAt);
    if (!Number.isFinite(savedAt) || now - savedAt > RECOVERY_STATE_TTL_MS || savedAt > now + 5_000) {
      return null;
    }
    const validState: RecoveryAppState =
      parsed.appState === "main" || parsed.appState === "login" || parsed.appState === "intro"
        ? parsed.appState
        : "intro";
    return {
      page: parsed.page.trim(),
      appState: validState,
      savedAt,
      ...(parsed.pendingEditRecord !== undefined && parsed.pendingEditRecord !== null
        ? { pendingEditRecord: parsed.pendingEditRecord }
        : {}),
    };
  } catch {
    return null;
  }
}

export function triggerChunkRecoveryReload(options?: {
  targetPage?: string;
  pendingEditRecord?: unknown;
  force?: boolean;
  now?: number;
  storage?: Storage | null;
  navigate?: (url: string) => void;
  currentHref?: string;
}): boolean {
  const now = options?.now ?? Date.now();
  const storage = options?.storage !== undefined ? options.storage : getSafeSessionStorage();
  const force = Boolean(options?.force);

  if (!force && !canAutoReloadNow(storage, now)) {
    return false;
  }

  const targetPage = (options?.targetPage || currentActivePage || "dashboard").trim();
  const pendingEditRecord =
    options?.pendingEditRecord !== undefined ? options.pendingEditRecord : currentPendingEditRecord;
  saveRecoveryState(
    {
      page: targetPage,
      appState: currentAppState,
      ...(pendingEditRecord ? { pendingEditRecord } : {}),
    },
    storage,
    now
  );
  markAutoReloadAttempt(storage, now);

  const href =
    options?.currentHref ??
    (typeof window !== "undefined" && window.location?.href ? window.location.href : "");
  if (!href) return false;

  const nextUrl = buildCacheBustedReloadUrl(href, now);
  if (options?.navigate) {
    options.navigate(nextUrl);
    return true;
  }

  if (typeof window !== "undefined" && window.location) {
    if (typeof window.location.replace === "function") {
      window.location.replace(nextUrl);
    } else {
      window.location.href = nextUrl;
    }
    return true;
  }
  return false;
}

export function isAppUpdateAvailable(): boolean {
  return updateAvailable;
}

export function onAppUpdateAvailable(listener: () => void): () => void {
  updateListeners.add(listener);
  return () => {
    updateListeners.delete(listener);
  };
}

function markUpdateAvailable(): void {
  if (updateAvailable) return;
  updateAvailable = true;
  updateListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* never break notification chain */
    }
  });
}

/**
 * Checks the server's live index.html (bypassing browser/proxy caches) to see
 * whether a newer Vite entry bundle has been deployed since this tab booted.
 * Returns false safely in dev mode, SSR, or when offline.
 */
export async function checkForNewAppBuild(options?: {
  fetchImpl?: typeof fetch;
  currentBundle?: string | null;
  now?: number;
}): Promise<boolean> {
  const running =
    options?.currentBundle !== undefined ? options.currentBundle : getRunningEntryBundle();
  if (!running) return false;

  const fetchFn = options?.fetchImpl ?? (typeof fetch === "function" ? fetch : null);
  if (!fetchFn) return false;

  if (buildCheckInFlight && !options?.fetchImpl) {
    return buildCheckInFlight;
  }

  const run = (async () => {
    try {
      const ts = options?.now ?? Date.now();
      const res = await fetchFn(`/?__build_check=${ts}`, {
        method: "GET",
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (!res || !res.ok) return false;
      const html = await res.text();
      const latest = extractEntryBundleFromHtml(html);
      if (latest && latest !== running) {
        markUpdateAvailable();
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      if (!options?.fetchImpl) {
        buildCheckInFlight = null;
      }
    }
  })();

  if (!options?.fetchImpl) {
    buildCheckInFlight = run;
  }
  return run;
}

export function resetBuildUpdateStateForTests(): void {
  updateAvailable = false;
  currentActivePage = "dashboard";
  currentAppState = "intro";
  currentPendingEditRecord = null;
  buildCheckInFlight = null;
  updateListeners.clear();
}

export function installGlobalChunkRecovery(): void {
  if (typeof window === "undefined") return;
  const anyWin = window as unknown as Record<string, unknown>;
  if (anyWin.__rjgocChunkRecoveryInstalled) return;
  anyWin.__rjgocChunkRecoveryInstalled = true;

  stripRecoveryQueryParam();

  // Official Vite event emitted whenever a dynamic module or CSS preload fails (e.g. stale hash after deploy)
  window.addEventListener("vite:preloadError", (event: Event) => {
    const anyEv = event as Event & { payload?: unknown };
    event.preventDefault();
    console.warn("[ChunkRecovery] vite:preloadError detected — reloading latest build.", anyEv.payload);
    triggerChunkRecoveryReload();
  });

  // Catch any unhandled dynamic import failure (e.g. on-demand PDF/OCR helper chunks)
  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
    if (isChunkLoadError(event.reason)) {
      event.preventDefault();
      console.warn("[ChunkRecovery] Unhandled chunk import error — reloading latest build.", event.reason);
      triggerChunkRecoveryReload();
    }
  });
}

/**
 * Resilient React.lazy wrapper: retries once after a short delay on transient
 * network blips, and automatically triggers a safe cache-busted reload when a
 * newly deployed build invalidated old hashed chunks.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  options?: { retryDelayMs?: number; onReload?: () => boolean }
): LazyExoticComponent<T> {
  const retryDelayMs = options?.retryDelayMs ?? 250;
  return lazy(async () => {
    try {
      return await importer();
    } catch (firstError) {
      if (!isChunkLoadError(firstError)) {
        throw firstError;
      }
      // Retry once in case of a brief transient Wi-Fi / mobile drop
      if (retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
      try {
        return await importer();
      } catch (secondError) {
        if (isChunkLoadError(secondError)) {
          const reloaded = options?.onReload
            ? options.onReload()
            : triggerChunkRecoveryReload();
          if (reloaded) {
            // Keep Suspense showing the loading skeleton while the browser reloads cleanly
            return new Promise<{ default: T }>(() => {});
          }
        }
        throw secondError;
      }
    }
  });
}

/**
 * Safely prefetches a workspace chunk on sidebar hover without emitting
 * unhandled rejections if a newer deployment has replaced the chunk hash.
 */
export function safePreloadChunk(importer: () => Promise<unknown>): void {
  void Promise.resolve()
    .then(() => importer())
    .catch((err) => {
      if (isChunkLoadError(err)) {
        void checkForNewAppBuild();
      }
    });
}
