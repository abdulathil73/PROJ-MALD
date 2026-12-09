import crypto from "crypto";
import { getActiveCompanyId } from "../../db/index.js";
import { governancePolicy } from "./guardrails.js";
import type { AccessRole } from "./vectorStore.js";

/**
 * Context Window Engineering (`context-window-management` + `cost-optimization.md`).
 * Compacts large SQL/tool payloads so `gemini-3.5-flash-lite` receives high-signal
 * pre-aggregated summaries + top rows without token bloat or "lost-in-the-middle" degradation.
 */
export function compactToolOutput(
  toolName: string,
  payload: any,
  maxChars = governancePolicy.limits.maxToolPayloadChars
): string {
  const serialized = JSON.stringify(payload);
  if (serialized.length <= maxChars) {
    return serialized;
  }

  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const compacted: Record<string, any> = { ...payload, _contextTruncated: true };
    for (const [k, v] of Object.entries(compacted)) {
      if (Array.isArray(v) && v.length > 15) {
        compacted[`${k}_totalCount`] = v.length;
        compacted[k] = v.slice(0, 15);
      }
    }
    const retry = JSON.stringify(compacted);
    if (retry.length <= maxChars) return retry;
    return retry.slice(0, maxChars - 80) + `..."_truncatedForContextBudget":"${toolName}"}`;
  }

  if (Array.isArray(payload)) {
    const sliced = {
      totalRows: payload.length,
      shownRows: Math.min(payload.length, 15),
      rows: payload.slice(0, 15),
      _contextTruncated: true,
    };
    const retry = JSON.stringify(sliced);
    if (retry.length <= maxChars) return retry;
    return retry.slice(0, maxChars - 40) + `...}`;
  }

  return serialized.slice(0, maxChars);
}

export interface ChatTurn {
  role: "user" | "ai";
  text: string;
}

/** Sliding-window conversation trimmer to cap multi-turn history tokens. */
export function windowChatHistory(history?: ChatTurn[], maxTurns = 6, maxChars = 3200): ChatTurn[] {
  if (!Array.isArray(history) || history.length === 0) return [];
  const recent = history.slice(-maxTurns);
  const out: ChatTurn[] = [];
  let usedChars = 0;

  for (let i = recent.length - 1; i >= 0; i--) {
    const cleanText = String(recent[i].text || "")
      .replace(/<DIRECTIVE>[\s\S]*?<\/DIRECTIVE>/g, "")
      .trim()
      .slice(0, 900);
    if (!cleanText) continue;
    if (usedChars + cleanText.length > maxChars) break;
    usedChars += cleanText.length;
    out.unshift({ role: recent[i].role === "ai" ? "ai" : "user", text: cleanText });
  }
  // Gemini Interactions API requires conversation history to start with a user turn (no leading prefilled AI greeting)
  while (out.length > 0 && out[0].role !== "user") {
    out.shift();
  }
  return out;
}

interface CachedAgentResult<T> {
  value: T;
  expiresAt: number;
  role: AccessRole;
}

const responseCache = new Map<string, CachedAgentResult<any>>();
const RESPONSE_CACHE_MAX = 100;
let cacheHits = 0;
let cacheMisses = 0;

export function makeResponseCacheKey(question: string, role: AccessRole, companyId = getActiveCompanyId()): string {
  const norm = question.trim().toLowerCase().replace(/\s+/g, " ");
  return crypto.createHash("sha256").update(`${companyId}:${role}:${norm}`).digest("hex");
}

export function getCachedAgentResponse<T>(question: string, role: AccessRole): T | null {
  const ttl = Number(process.env.AI_CACHE_TTL_MS ?? 120_000);
  if (ttl <= 0) return null;
  const key = makeResponseCacheKey(question, role);
  const hit = responseCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    cacheHits++;
    return hit.value as T;
  }
  if (hit) responseCache.delete(key);
  cacheMisses++;
  return null;
}

export function setCachedAgentResponse<T>(question: string, role: AccessRole, value: T): void {
  const ttl = Number(process.env.AI_CACHE_TTL_MS ?? 120_000);
  if (ttl <= 0) return;
  if (responseCache.size >= RESPONSE_CACHE_MAX) {
    const firstKey = responseCache.keys().next().value;
    if (firstKey) responseCache.delete(firstKey);
  }
  const key = makeResponseCacheKey(question, role);
  responseCache.set(key, { value, expiresAt: Date.now() + ttl, role });
}

export function invalidateAIResponseCache(role?: string): void {
  if (!role) {
    responseCache.clear();
    return;
  }
  const upper = role.trim().toUpperCase();
  for (const [key, entry] of responseCache.entries()) {
    if (entry.role === upper) {
      responseCache.delete(key);
    }
  }
}

export function getCacheMetrics() {
  return {
    entries: responseCache.size,
    hits: cacheHits,
    misses: cacheMisses,
    hitRate: cacheHits + cacheMisses > 0 ? Number((cacheHits / (cacheHits + cacheMisses)).toFixed(3)) : 0,
  };
}
