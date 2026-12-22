export type LiveSyncResource =
  | "entries"
  | "products"
  | "customers"
  | "suppliers"
  | "vouchers"
  | "spoilages"
  | "users"
  | "master"
  | "closing_stock"
  | "day_end"
  | "brs"
  | "features"
  | "all";

export type LiveSyncStatus = "live" | "reconnecting" | "offline";

export interface LiveSyncEventPayload {
  seq: number;
  companyId: string;
  resource: LiveSyncResource;
  label: string;
  method: string;
  path: string;
  clientId: string;
  actorName: string;
  timestamp: string;
}

export interface LiveSyncBatchDetail {
  companyId: string;
  resources: LiveSyncResource[];
  events: LiveSyncEventPayload[];
}

export const LIVE_SYNC_DOM_EVENT = "rjgoc:live-sync";

const CLIENT_ID_STORAGE_KEY = "rjgoc_live_sync_client_id";
let fallbackClientId = "";

export function getLiveSyncClientId(): string {
  if (typeof window !== "undefined") {
    try {
      const existing = window.sessionStorage.getItem(CLIENT_ID_STORAGE_KEY);
      if (existing) return existing;
      const created = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
      window.sessionStorage.setItem(CLIENT_ID_STORAGE_KEY, created);
      return created;
    } catch {}
  }
  if (!fallbackClientId) {
    fallbackClientId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  }
  return fallbackClientId;
}

export function sanitizeHeaderAscii(raw: string): string {
  return String(raw || "")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64);
}

export function getActiveActorHeaderValue(): string {
  if (typeof window === "undefined") return "";
  try {
    const raw = window.localStorage.getItem("active_user_session");
    if (!raw) return "";
    const parsed = JSON.parse(raw);
    const name = parsed?.employeeName || parsed?.name || parsed?.username || "";
    return sanitizeHeaderAscii(String(name));
  } catch {
    return "";
  }
}

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Installs a lightweight, idempotent `window.fetch` wrapper that attaches `X-Client-Id`
 * and `X-Actor-Name` to same-origin `/api/` mutation requests so the backend can suppress
 * self-echoes and display who made the update in other users' toast notifications.
 */
export function installLiveSyncFetchHeaders(): void {
  if (typeof window === "undefined" || typeof window.fetch !== "function") return;
  const anyWin = window as any;
  if (anyWin.__rjgocLiveSyncFetchPatched) return;

  const nativeFetch = window.fetch.bind(window);
  const clientId = getLiveSyncClientId();

  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    try {
      const urlStr =
        typeof input === "string"
          ? input
          : input instanceof URL
          ? input.toString()
          : input instanceof Request
          ? input.url
          : "";
      const method = String(
        init?.method || (input instanceof Request ? input.method : "GET")
      ).toUpperCase();

      const isSameOriginApi =
        urlStr.startsWith("/api/") ||
        (typeof window.location?.origin === "string" &&
          urlStr.startsWith(`${window.location.origin}/api/`));

      if (isSameOriginApi && MUTATION_METHODS.has(method)) {
        const mergedHeaders = new Headers(
          init?.headers || (input instanceof Request ? input.headers : undefined)
        );
        if (!mergedHeaders.has("X-Client-Id")) {
          mergedHeaders.set("X-Client-Id", clientId);
        }
        if (!mergedHeaders.has("X-Actor-Name")) {
          const actor = getActiveActorHeaderValue();
          if (actor) mergedHeaders.set("X-Actor-Name", actor);
        }
        return nativeFetch(input, { ...init, headers: mergedHeaders });
      }
    } catch {
      /* never block a network request due to header tagging */
    }
    return nativeFetch(input, init);
  };

  anyWin.__rjgocLiveSyncFetchPatched = true;
}

/**
 * Formats a concise, user-friendly toast notification for a batch of remote live-sync updates.
 */
export function formatLiveSyncToastMessage(events: LiveSyncEventPayload[]): string {
  if (!events || events.length === 0) {
    return "Updated by another user";
  }

  let actor = "";
  for (let i = events.length - 1; i >= 0; i--) {
    const a = String(events[i]?.actorName || "").trim();
    if (a) {
      actor = a;
      break;
    }
  }

  const labelSet = new Set<string>();
  const hasEntries = events.some((e) => e.resource === "entries");
  for (const ev of events) {
    // When a bill/GRN updates entries + products simultaneously, keep the label concise
    if (hasEntries && ev.resource === "products") continue;
    if (ev.label) labelSet.add(ev.label);
  }
  const labels = Array.from(labelSet);
  const summary =
    labels.length === 0
      ? ""
      : labels.length <= 2
      ? labels.join(", ")
      : `${labels.slice(0, 2).join(", ")} +${labels.length - 2} more`;

  const who = actor ? `Updated by ${actor}` : "Updated by another user";
  return summary ? `${who} — ${summary}` : who;
}

export function subscribeLiveSync(params: {
  companyId: string;
  enabled: boolean;
  onStatusChange: (status: LiveSyncStatus) => void;
  onRemoteBatch: (batch: LiveSyncBatchDetail) => void;
}): () => void {
  const { companyId, enabled, onStatusChange, onRemoteBatch } = params;
  if (!enabled || typeof window === "undefined" || typeof EventSource === "undefined") {
    onStatusChange("offline");
    return () => {};
  }

  const clientId = getLiveSyncClientId();
  let disposed = false;
  let lastSeq = 0;
  let hadConnectedOnce = false;
  let disconnectedSince = 0;
  let hiddenSince = 0;
  let pendingEvents: LiveSyncEventPayload[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  const flushBatch = () => {
    flushTimer = null;
    if (disposed || pendingEvents.length === 0) return;
    const batchEvents = pendingEvents;
    pendingEvents = [];
    const resources = Array.from(new Set<LiveSyncResource>(batchEvents.map((e) => e.resource)));
    const detail: LiveSyncBatchDetail = {
      companyId,
      resources,
      events: batchEvents,
    };
    onRemoteBatch(detail);
    try {
      window.dispatchEvent(new CustomEvent(LIVE_SYNC_DOM_EVENT, { detail }));
    } catch {}
  };

  const enqueueEvent = (ev: LiveSyncEventPayload) => {
    pendingEvents.push(ev);
    if (!flushTimer) {
      flushTimer = setTimeout(flushBatch, 280);
    }
  };

  const triggerCatchUpIfBehind = async () => {
    if (disposed) return;
    try {
      const res = await fetch(`/api/events/version?companyId=${encodeURIComponent(companyId)}`, {
        headers: { "X-Company-Id": companyId },
        cache: "no-store",
      });
      if (!res.ok || disposed) return;
      const data = await res.json().catch(() => null);
      const serverSeq = Number(data?.seq) || 0;
      if (serverSeq > lastSeq) {
        lastSeq = serverSeq;
        const catchUpDetail: LiveSyncBatchDetail = {
          companyId,
          resources: ["all"],
          events: [
            {
              seq: serverSeq,
              companyId,
              resource: "all",
              label: "Latest ERP Data",
              method: "SYNC",
              path: "/api/events/version",
              clientId: "",
              actorName: "",
              timestamp: data?.updatedAt || new Date().toISOString(),
            },
          ],
        };
        onRemoteBatch(catchUpDetail);
        try {
          window.dispatchEvent(new CustomEvent(LIVE_SYNC_DOM_EVENT, { detail: catchUpDetail }));
        } catch {}
      }
    } catch {}
  };

  onStatusChange("reconnecting");
  const streamUrl = `/api/events?companyId=${encodeURIComponent(companyId)}&clientId=${encodeURIComponent(clientId)}`;
  const es = new EventSource(streamUrl);

  es.addEventListener("connected", (evt: MessageEvent) => {
    if (disposed) return;
    onStatusChange("live");
    try {
      const payload = JSON.parse(String(evt.data || "{}"));
      const serverSeq = Number(payload?.seq) || 0;
      if (!hadConnectedOnce) {
        hadConnectedOnce = true;
        lastSeq = serverSeq;
      } else if (disconnectedSince > 0 && serverSeq > lastSeq) {
        lastSeq = serverSeq;
        enqueueEvent({
          seq: serverSeq,
          companyId,
          resource: "all",
          label: "Latest ERP Data",
          method: "SYNC",
          path: "/api/events",
          clientId: "",
          actorName: "",
          timestamp: payload?.updatedAt || new Date().toISOString(),
        });
      }
      disconnectedSince = 0;
    } catch {}
  });

  es.addEventListener("data-change", (evt: MessageEvent) => {
    if (disposed) return;
    try {
      const payload = JSON.parse(String(evt.data || "{}")) as LiveSyncEventPayload;
      if (!payload || !payload.resource) return;
      if (typeof payload.seq === "number" && payload.seq > lastSeq) {
        lastSeq = payload.seq;
      }
      // Double-guard against self-echo
      if (payload.clientId && payload.clientId === clientId) return;
      enqueueEvent(payload);
    } catch {}
  });

  es.onerror = () => {
    if (disposed) return;
    if (!disconnectedSince) disconnectedSince = Date.now();
    onStatusChange(navigator.onLine === false ? "offline" : "reconnecting");
  };

  const handleVisibility = () => {
    if (disposed) return;
    if (document.visibilityState === "hidden") {
      hiddenSince = Date.now();
    } else if (document.visibilityState === "visible") {
      if (hiddenSince > 0 && Date.now() - hiddenSince > 10_000) {
        void triggerCatchUpIfBehind();
      }
      hiddenSince = 0;
    }
  };

  const handleOnline = () => {
    if (disposed) return;
    onStatusChange("reconnecting");
    void triggerCatchUpIfBehind();
  };

  const handleOffline = () => {
    if (disposed) return;
    onStatusChange("offline");
  };

  document.addEventListener("visibilitychange", handleVisibility);
  window.addEventListener("online", handleOnline);
  window.addEventListener("offline", handleOffline);

  return () => {
    disposed = true;
    if (flushTimer) clearTimeout(flushTimer);
    document.removeEventListener("visibilitychange", handleVisibility);
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("offline", handleOffline);
    es.close();
  };
}
