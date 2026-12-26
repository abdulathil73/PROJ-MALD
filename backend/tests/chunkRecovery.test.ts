import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildCacheBustedReloadUrl,
  canAutoReloadNow,
  checkForNewAppBuild,
  consumeRecoveryState,
  extractEntryBundleFromHtml,
  isAppUpdateAvailable,
  isChunkLoadError,
  markAutoReloadAttempt,
  onAppUpdateAvailable,
  RECOVERY_STATE_TTL_MS,
  RELOAD_COOLDOWN_MS,
  RELOAD_QUERY_PARAM,
  resetBuildUpdateStateForTests,
  saveRecoveryState,
  setRecoveryNavigationContext,
  triggerChunkRecoveryReload,
} from "../../frontend/src/app/utils/chunkRecovery";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

test("isChunkLoadError accurately classifies stale dynamic import & CSS preload failures across browsers", () => {
  assert.equal(
    isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://rjgoc.com/assets/PurchasePage-OLD.js")),
    true
  );
  assert.equal(isChunkLoadError(new Error("Importing a module script failed.")), true);
  assert.equal(isChunkLoadError(new Error("error loading dynamically imported module")), true);
  assert.equal(isChunkLoadError(new Error("Loading chunk 42 failed.")), true);
  assert.equal(isChunkLoadError(new Error("Unable to preload CSS for assets/index-old.css")), true);
  assert.equal(
    isChunkLoadError(new Error('Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "text/html".')),
    true
  );

  // Ordinary application runtime errors must NOT be misclassified as chunk errors
  assert.equal(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'name')")), false);
  assert.equal(isChunkLoadError(new ReferenceError("foo is not defined")), false);
  assert.equal(isChunkLoadError(null), false);
});

test("extractEntryBundleFromHtml finds Vite production entry bundle and ignores dev scripts", () => {
  const prodHtml = `<!doctype html><html><head><script type="module" crossorigin src="./assets/index-C6D-9zED.js"></script></head></html>`;
  assert.equal(extractEntryBundleFromHtml(prodHtml), "assets/index-C6D-9zED.js");

  const devHtml = `<!doctype html><html><body><script type="module" src="/src/main.tsx"></script></body></html>`;
  assert.equal(extractEntryBundleFromHtml(devHtml), null);
});

test("buildCacheBustedReloadUrl adds __app_reload cleanly while preserving query & hash", () => {
  const url1 = buildCacheBustedReloadUrl("https://rjgoc.com/", 1700000000000);
  assert.equal(url1, `https://rjgoc.com/?${RELOAD_QUERY_PARAM}=1700000000000`);

  const url2 = buildCacheBustedReloadUrl("https://rjgoc.com/?foo=1#sec", 1700000000999);
  assert.equal(url2, `https://rjgoc.com/?foo=1&${RELOAD_QUERY_PARAM}=1700000000999#sec`);
});

test("reload guard prevents infinite reload loops while allowing force reload and recovery after cooldown", () => {
  const storage = createMemoryStorage();
  const baseNow = 1_750_000_000_000;
  setRecoveryNavigationContext({ page: "purchase-billing", appState: "main" });

  assert.equal(canAutoReloadNow(storage, baseNow), true);

  let navigatedTo = "";
  const firstTriggered = triggerChunkRecoveryReload({
    targetPage: "purchase-billing",
    now: baseNow,
    storage,
    currentHref: "https://rjgoc.com/",
    navigate: (url) => {
      navigatedTo = url;
    },
  });
  assert.equal(firstTriggered, true);
  assert.ok(navigatedTo.includes(`${RELOAD_QUERY_PARAM}=${baseNow}`));

  // Recovery state preserves exact page and workspace state for immediate restore
  const restored = consumeRecoveryState(storage, baseNow + 1_500);
  assert.deepEqual(restored, {
    page: "purchase-billing",
    appState: "main",
    savedAt: baseNow,
  });
  // Consumed once only
  assert.equal(consumeRecoveryState(storage, baseNow + 1_600), null);

  // Second automatic reload inside cooldown is blocked (offline loop guard)
  assert.equal(canAutoReloadNow(storage, baseNow + 5_000), false);
  const blocked = triggerChunkRecoveryReload({
    now: baseNow + 5_000,
    storage,
    currentHref: "https://rjgoc.com/",
    navigate: () => {
      throw new Error("Should not navigate while inside cooldown");
    },
  });
  assert.equal(blocked, false);

  // Explicit user-triggered reload (force: true) still works inside cooldown
  let forcedUrl = "";
  const forced = triggerChunkRecoveryReload({
    force: true,
    now: baseNow + 6_000,
    storage,
    currentHref: "https://rjgoc.com/",
    navigate: (url) => {
      forcedUrl = url;
    },
  });
  assert.equal(forced, true);
  assert.ok(forcedUrl.includes(`${RELOAD_QUERY_PARAM}=${baseNow + 6_000}`));

  // After cooldown passes, auto-reload is allowed again
  markAutoReloadAttempt(storage, baseNow);
  assert.equal(canAutoReloadNow(storage, baseNow + RELOAD_COOLDOWN_MS + 1), true);

  // Expired recovery state beyond TTL is discarded safely
  saveRecoveryState({ page: "sales-billing", appState: "main" }, storage, baseNow);
  assert.equal(consumeRecoveryState(storage, baseNow + RECOVERY_STATE_TTL_MS + 1000), null);
});

test("checkForNewAppBuild detects newer deployed index bundle and notifies listeners once", async () => {
  resetBuildUpdateStateForTests();
  let notified = 0;
  const unsub = onAppUpdateAvailable(() => {
    notified += 1;
  });

  // Dev mode (no running hashed entry bundle) -> safe no-op
  const devResult = await checkForNewAppBuild({
    currentBundle: null,
    fetchImpl: (async () => {
      throw new Error("Should not fetch in dev mode");
    }) as unknown as typeof fetch,
  });
  assert.equal(devResult, false);
  assert.equal(isAppUpdateAvailable(), false);

  // Same bundle -> no update
  const sameResult = await checkForNewAppBuild({
    currentBundle: "assets/index-OLD123.js",
    fetchImpl: (async () => ({
      ok: true,
      text: async () => `<script type="module" src="./assets/index-OLD123.js"></script>`,
    })) as unknown as typeof fetch,
  });
  assert.equal(sameResult, false);
  assert.equal(isAppUpdateAvailable(), false);

  // Newer bundle deployed -> marks update available and notifies once
  const newResult = await checkForNewAppBuild({
    currentBundle: "assets/index-OLD123.js",
    fetchImpl: (async () => ({
      ok: true,
      text: async () => `<script type="module" src="./assets/index-NEW999.js"></script>`,
    })) as unknown as typeof fetch,
  });
  assert.equal(newResult, true);
  assert.equal(isAppUpdateAvailable(), true);
  assert.equal(notified, 1);

  unsub();
  resetBuildUpdateStateForTests();
});

test("App, main, and PageErrorBoundary wire lazyWithRetry, global preload recovery, and actionable retry/reload UI", () => {
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, "frontend/src/app/App.tsx"), "utf8");
  const mainSrc = fs.readFileSync(path.join(root, "frontend/src/main.tsx"), "utf8");
  const boundarySrc = fs.readFileSync(
    path.join(root, "frontend/src/app/components/PageErrorBoundary.tsx"),
    "utf8"
  );

  // Zero bare React.lazy() calls remaining in App.tsx — all 23 lazy modules use lazyWithRetry
  const bareLazyCalls = appSrc.match(/\blazy\s*\(/g) || [];
  assert.equal(bareLazyCalls.length, 0, "All lazy imports in App.tsx should use lazyWithRetry");
  const retryLazyCalls = appSrc.match(/\blazyWithRetry\s*\(/g) || [];
  assert.ok(retryLazyCalls.length >= 23, `Expected >= 23 lazyWithRetry calls, got ${retryLazyCalls.length}`);

  // Global vite:preloadError recovery installed at boot
  assert.match(mainSrc, /installGlobalChunkRecovery\(\)/);
  assert.match(mainSrc, /Reload Application/);

  // PageErrorBoundary auto-recovers chunk errors and offers Try Again + Reload App buttons
  assert.match(boundarySrc, /isChunkLoadError/);
  assert.match(boundarySrc, /triggerChunkRecoveryReload/);
  assert.match(boundarySrc, /Try Again/);
  assert.match(boundarySrc, /Reload App/);
});
