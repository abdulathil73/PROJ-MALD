import type { Response } from "express";
import { normalizeCompanyId } from "../db/index.js";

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
  | "features";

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

interface SseClient {
  id: string;
  clientId: string;
  companyChannel: string;
  res: Response;
  heartbeat: ReturnType<typeof setInterval>;
}

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Maps an API mutation path to its logical ERP resource and user-friendly label.
 * Returns null for non-data endpoints (auth login, AI inference, file upload helpers, health/events).
 */
export function classifyMutationPath(
  rawUrl: string
): { resource: LiveSyncResource; label: string } | null {
  const pathOnly = String(rawUrl || "")
    .split("?")[0]
    .replace(/^\/api\/company\/[^/]+/, "/api")
    .toLowerCase()
    .trim();

  if (!pathOnly.startsWith("/api/")) return null;
  if (
    pathOnly.startsWith("/api/health") ||
    pathOnly.startsWith("/api/events") ||
    pathOnly.startsWith("/api/ai") ||
    pathOnly.startsWith("/api/voice-billing") ||
    pathOnly.startsWith("/api/uploads") ||
    pathOnly === "/api/users/login" ||
    pathOnly.startsWith("/api/users/login/")
  ) {
    return null;
  }

  if (pathOnly.startsWith("/api/entries")) {
    return { resource: "entries", label: "Sales / Purchase & Stock" };
  }
  if (pathOnly.startsWith("/api/products")) {
    return { resource: "products", label: "Products & Stock" };
  }
  if (pathOnly.startsWith("/api/customers")) {
    return { resource: "customers", label: "Customers" };
  }
  if (pathOnly.startsWith("/api/suppliers")) {
    return { resource: "suppliers", label: "Suppliers" };
  }
  if (pathOnly.startsWith("/api/vouchers")) {
    return { resource: "vouchers", label: "Vouchers" };
  }
  if (pathOnly.startsWith("/api/spoilages")) {
    return { resource: "spoilages", label: "Spoilage Records" };
  }
  if (pathOnly.startsWith("/api/users")) {
    return { resource: "users", label: "Users & Staff" };
  }
  if (pathOnly.startsWith("/api/master")) {
    return { resource: "master", label: "Master Data" };
  }
  if (pathOnly.startsWith("/api/brs")) {
    return { resource: "brs", label: "Bank Reconciliation" };
  }
  if (pathOnly.startsWith("/api/features/day-end")) {
    return { resource: "day_end", label: "Day End Report" };
  }
  if (
    pathOnly.startsWith("/api/features/closing-stock") ||
    pathOnly.startsWith("/api/features/physical-stock")
  ) {
    return { resource: "closing_stock", label: "Physical Stock" };
  }
  if (pathOnly.startsWith("/api/features") || pathOnly.startsWith("/api/credit-recovery")) {
    return { resource: "features", label: "ERP Records" };
  }
  return null;
}

export function isLiveSyncMutationMethod(method: string): boolean {
  return MUTATION_METHODS.has(String(method || "").toUpperCase());
}

export function normalizeChannelId(raw?: string | null): string {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "all") return "all";
  return normalizeCompanyId(s || undefined);
}

class LiveSyncHub {
  private channels = new Map<string, Set<SseClient>>();
  private versions = new Map<string, { seq: number; updatedAt: string }>();
  private globalSeq = 0;
  private connCounter = 0;

  private writeSse(res: Response, eventName: string, data: unknown): boolean {
    if (res.writableEnded || res.destroyed) return false;
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
      const anyRes = res as any;
      if (typeof anyRes.flush === "function") anyRes.flush();
      return true;
    } catch {
      return false;
    }
  }

  getVersion(rawChannel?: string | null): {
    companyId: string;
    seq: number;
    updatedAt: string | null;
    connectedClients: number;
  } {
    const channel = normalizeChannelId(rawChannel);
    const v = this.versions.get(channel);
    return {
      companyId: channel,
      seq: v?.seq ?? 0,
      updatedAt: v?.updatedAt ?? null,
      connectedClients: this.channels.get(channel)?.size ?? 0,
    };
  }

  subscribe(params: {
    res: Response;
    companyChannel: string;
    clientId?: string;
    heartbeatMs?: number;
  }): () => void {
    const channel = normalizeChannelId(params.companyChannel);
    const clientId = String(params.clientId || "").trim();
    const { res } = params;
    const id = `sse_${++this.connCounter}_${Date.now()}`;

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        cleanup();
        return;
      }
      try {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        cleanup();
      }
    }, params.heartbeatMs ?? 25_000);
    if (typeof (heartbeat as any).unref === "function") {
      (heartbeat as any).unref();
    }

    const client: SseClient = { id, clientId, companyChannel: channel, res, heartbeat };
    let set = this.channels.get(channel);
    if (!set) {
      set = new Set();
      this.channels.set(channel, set);
    }
    set.add(client);

    const cleanup = () => {
      clearInterval(heartbeat);
      const curSet = this.channels.get(channel);
      if (curSet) {
        curSet.delete(client);
        if (curSet.size === 0) this.channels.delete(channel);
      }
    };

    res.on("close", cleanup);
    res.on("error", cleanup);

    const ver = this.getVersion(channel);
    this.writeSse(res, "connected", {
      companyId: channel,
      seq: ver.seq,
      updatedAt: ver.updatedAt,
      connectedClients: ver.connectedClients,
    });

    return cleanup;
  }

  broadcastChange(input: {
    companyId: string;
    resource: LiveSyncResource;
    label: string;
    method: string;
    path: string;
    clientId?: string;
    actorName?: string;
  }): LiveSyncEventPayload {
    const companyId = normalizeCompanyId(input.companyId);
    const timestamp = new Date().toISOString();
    const nextSeq = ++this.globalSeq;

    this.versions.set(companyId, { seq: nextSeq, updatedAt: timestamp });
    this.versions.set("all", { seq: nextSeq, updatedAt: timestamp });

    const payload: LiveSyncEventPayload = {
      seq: nextSeq,
      companyId,
      resource: input.resource,
      label: input.label,
      method: String(input.method || "POST").toUpperCase(),
      path: input.path,
      clientId: String(input.clientId || "").trim(),
      actorName: String(input.actorName || "").trim().slice(0, 80),
      timestamp,
    };

    const targetChannels = new Set<string>([companyId, "all"]);
    for (const ch of targetChannels) {
      const clients = this.channels.get(ch);
      if (!clients || clients.size === 0) continue;
      for (const client of Array.from(clients)) {
        // Suppress self-echo back to the exact tab that performed the mutation
        if (payload.clientId && client.clientId && client.clientId === payload.clientId) {
          continue;
        }
        const ok = this.writeSse(client.res, "data-change", payload);
        if (!ok) {
          clearInterval(client.heartbeat);
          clients.delete(client);
        }
      }
    }

    return payload;
  }

  resetForTests(): void {
    for (const set of this.channels.values()) {
      for (const c of set) {
        clearInterval(c.heartbeat);
      }
    }
    this.channels.clear();
    this.versions.clear();
    this.globalSeq = 0;
  }
}

export const liveSyncHub = new LiveSyncHub();
