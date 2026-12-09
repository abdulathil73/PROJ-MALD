import { pool } from "../../db/pg.js";
import type { AgenticRagResult } from "./agentGraph.js";

/**
 * AI Executive conversation history ("cache memory") persisted in `ai_chat_history`.
 * Separate from the immutable `ai_audit_logs` trail so it can be reset from the UI.
 */

export interface AIChatHistoryItem {
  id: string;
  role: string;
  userId: string | null;
  question: string;
  answer: string;
  modelUsed: string | null;
  processingTimeMs: number;
  groundednessScore: number | null;
  cacheHit: boolean;
  createdAt: string;
}

const HISTORY_ROLES = ["CEO", "MD"] as const;

function normalizeHistoryRole(role?: string): string | undefined {
  if (!role) return undefined;
  const upper = String(role).trim().toUpperCase();
  return (HISTORY_ROLES as readonly string[]).includes(upper) ? upper : undefined;
}

function mapRow(r: any): AIChatHistoryItem {
  return {
    id: String(r.id),
    role: r.role,
    userId: r.user_id ?? null,
    question: r.question,
    answer: r.answer,
    modelUsed: r.model_used ?? null,
    processingTimeMs: Number(r.processing_time_ms || 0),
    groundednessScore: r.groundedness_score === null || r.groundedness_score === undefined ? null : Number(r.groundedness_score),
    cacheHit: Boolean(r.cache_hit),
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  };
}

export async function saveChatHistory(
  question: string,
  result: AgenticRagResult,
  opts: { role?: string; userId?: string } = {}
): Promise<AIChatHistoryItem | null> {
  const answer = (result?.responseText || "").trim();
  if (!question?.trim() || !answer) return null;
  const role = normalizeHistoryRole(result?.role || opts.role) || "CEO";
  const res = await pool.query(
    `INSERT INTO ai_chat_history
       (role, user_id, question, answer, model_used, processing_time_ms, groundedness_score, cache_hit)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      role,
      opts.userId || null,
      question.trim(),
      answer,
      result?.modelUsed || null,
      Math.round(Number(result?.processingTimeMs || 0)),
      result?.governance?.groundednessScore ?? null,
      Boolean(result?.governance?.cacheHit),
    ]
  );
  return res.rows[0] ? mapRow(res.rows[0]) : null;
}

export async function listChatHistory(opts: { role?: string; limit?: number } = {}): Promise<AIChatHistoryItem[]> {
  const role = normalizeHistoryRole(opts.role);
  const limit = Math.max(1, Math.min(500, Math.floor(Number(opts.limit) || 100)));
  const res = role
    ? await pool.query(
        `SELECT * FROM ai_chat_history WHERE role = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
        [role, limit]
      )
    : await pool.query(`SELECT * FROM ai_chat_history ORDER BY created_at DESC, id DESC LIMIT $1`, [limit]);
  return res.rows.map(mapRow);
}

/**
 * Clears chat history scoped to a specific role ('CEO' or 'MD'),
 * or all roles only if no valid role is provided.
 */
export async function clearChatHistory(role?: string): Promise<{ deleted: number; role: string }> {
  const normalizedRole = normalizeHistoryRole(role);
  if (normalizedRole) {
    const res = await pool.query(`DELETE FROM ai_chat_history WHERE role = $1`, [normalizedRole]);
    return { deleted: Number(res.rowCount || 0), role: normalizedRole };
  }
  const res = await pool.query(`DELETE FROM ai_chat_history`);
  return { deleted: Number(res.rowCount || 0), role: "ALL" };
}
