import { pool } from "../../db/pg.js";
import type { AgenticRagResult } from "./agentGraph.js";

/**
 * AI Assistant conversation history ("cache memory") persisted in `ai_chat_history`.
 * Scoped per logged-in employee (`user_id`) rather than hardcoded CEO/MD roles,
 * since access is managed by administration during user creation.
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

function normalizeUserId(userId?: string): string | undefined {
  if (!userId) return undefined;
  const trimmed = String(userId).trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function mapRow(r: any): AIChatHistoryItem {
  return {
    id: String(r.id),
    role: r.role || "EMPLOYEE",
    userId: r.user_id ?? null,
    question: r.question,
    answer: r.answer,
    modelUsed: r.model_used ?? null,
    processingTimeMs: Number(r.processing_time_ms || 0),
    groundednessScore:
      r.groundedness_score === null || r.groundedness_score === undefined
        ? null
        : Number(r.groundedness_score),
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
  const userId = normalizeUserId(opts.userId) || null;
  const res = await pool.query(
    `INSERT INTO ai_chat_history
       (role, user_id, question, answer, model_used, processing_time_ms, groundedness_score, cache_hit)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      "EMPLOYEE",
      userId,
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

export async function listChatHistory(opts: { userId?: string; limit?: number } = {}): Promise<AIChatHistoryItem[]> {
  const userId = normalizeUserId(opts.userId);
  const limit = Math.max(1, Math.min(500, Math.floor(Number(opts.limit) || 100)));
  const res = userId
    ? await pool.query(
        `SELECT * FROM ai_chat_history WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
        [userId, limit]
      )
    : await pool.query(`SELECT * FROM ai_chat_history ORDER BY created_at DESC, id DESC LIMIT $1`, [limit]);
  return res.rows.map(mapRow);
}

/**
 * Clears chat history scoped to the logged-in employee (`userId`),
 * or all history only if no `userId` is provided.
 */
export async function clearChatHistory(userId?: string): Promise<{ deleted: number; userId: string }> {
  const cleanUserId = normalizeUserId(userId);
  if (cleanUserId) {
    const res = await pool.query(`DELETE FROM ai_chat_history WHERE user_id = $1`, [cleanUserId]);
    return { deleted: Number(res.rowCount || 0), userId: cleanUserId };
  }
  const res = await pool.query(`DELETE FROM ai_chat_history`);
  return { deleted: Number(res.rowCount || 0), userId: "ALL" };
}
