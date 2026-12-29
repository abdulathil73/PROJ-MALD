import crypto from "crypto";
import { getActiveCompanyId, pool, runWithCompany, type CompanyId } from "../../db/index.js";
import { governancePolicy } from "./guardrails.js";
import { getCacheMetrics } from "./contextManager.js";
import type { AccessRole } from "./vectorStore.js";

export interface TraceSpan {
  name: string;
  startedAt: number;
  durationMs: number;
  status: "ok" | "error";
  meta?: Record<string, any>;
}

export interface CitationItem {
  sourceType: "postgres_table" | "postgres_view" | "knowledge_base";
  sourceId: string;
  label: string;
}

export interface FinalizedTraceRecord {
  traceId: string;
  userId: string;
  userRole: AccessRole;
  questionRedacted: string;
  policyDecision: string;
  intentRoute: string;
  toolsCalled: string[];
  retrievedDocIds: string[];
  citations: CitationItem[];
  groundednessScore: number;
  citationScore: number;
  inputTokens: number;
  outputTokens: number;
  embedTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  modelUsed: string;
  spans: TraceSpan[];
}

export function estimateQueryCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  embedTokens: number,
  cachedInputTokens = 0
): number {
  const llmRates = governancePolicy.finopsPricingUsdPer1M["gemini-3.5-flash-lite"] || {
    input: 0.30,
    cachedInput: 0.03,
    output: 2.50,
  };
  const embedRates = governancePolicy.finopsPricingUsdPer1M["embed-v5.0-fast"] || { input: 0.08 };

  const nonCachedIn = Math.max(0, inputTokens - cachedInputTokens);
  const llmCost =
    model.includes("local") || model.includes("cache")
      ? 0
      : (nonCachedIn / 1_000_000) * llmRates.input +
        (cachedInputTokens / 1_000_000) * (llmRates.cachedInput ?? 0.03) +
        (outputTokens / 1_000_000) * (llmRates.output ?? 2.5);
  const embedCost = (embedTokens / 1_000_000) * embedRates.input;

  return Number((llmCost + embedCost).toFixed(7));
}

/**
 * Unified Tracing, Monitoring & FinOps Session (`langchain-agent-tracing`, `langchain-agent-monitoring`, `langfuse`).
 * Logs spans, writes immutable audit rows to `ai_audit_logs`, and exports traces to Langfuse / LangSmith when configured.
 */
export class AgentTraceSession {
  readonly traceId: string;
  readonly startedAt: number;
  readonly userId: string;
  readonly userRole: AccessRole;
  readonly companyId: CompanyId;
  readonly spans: TraceSpan[] = [];
  inputTokens = 0;
  outputTokens = 0;
  cachedInputTokens = 0;
  embedTokens = 0;

  constructor(userId = "employee", userRole: AccessRole = "EMPLOYEE") {
    this.traceId = `tr_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
    this.startedAt = Date.now();
    this.userId = userId;
    this.userRole = userRole;
    this.companyId = getActiveCompanyId();
  }

  async withSpan<T>(name: string, fn: () => Promise<T>, meta?: Record<string, any>): Promise<T> {
    const t0 = Date.now();
    try {
      const res = await fn();
      this.spans.push({
        name,
        startedAt: t0,
        durationMs: Date.now() - t0,
        status: "ok",
        meta,
      });
      return res;
    } catch (err: any) {
      this.spans.push({
        name,
        startedAt: t0,
        durationMs: Date.now() - t0,
        status: "error",
        meta: { ...(meta || {}), error: err?.message || String(err) },
      });
      throw err;
    }
  }

  addLlmUsage(usage?: { inputTokens?: number; outputTokens?: number; cachedTokens?: number }) {
    if (!usage) return;
    this.inputTokens += Number(usage.inputTokens || 0);
    this.outputTokens += Number(usage.outputTokens || 0);
    this.cachedInputTokens += Number(usage.cachedTokens || 0);
  }

  addEmbedTokens(tokens: number) {
    this.embedTokens += Number(tokens || 0);
  }

  async finalize(params: {
    questionRedacted: string;
    policyDecision: string;
    intentRoute: string;
    toolsCalled: string[];
    retrievedDocIds: string[];
    citations: CitationItem[];
    groundednessScore: number;
    citationScore: number;
    modelUsed: string;
    responsePreview?: string;
    extraMeta?: Record<string, any>;
  }): Promise<FinalizedTraceRecord> {
    const latencyMs = Date.now() - this.startedAt;
    const estimatedCostUsd = estimateQueryCostUsd(
      params.modelUsed,
      this.inputTokens,
      this.outputTokens,
      this.embedTokens,
      this.cachedInputTokens
    );

    const record: FinalizedTraceRecord = {
      traceId: this.traceId,
      userId: this.userId,
      userRole: this.userRole,
      questionRedacted: params.questionRedacted,
      policyDecision: params.policyDecision,
      intentRoute: params.intentRoute,
      toolsCalled: params.toolsCalled,
      retrievedDocIds: params.retrievedDocIds,
      citations: params.citations,
      groundednessScore: params.groundednessScore,
      citationScore: params.citationScore,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      embedTokens: this.embedTokens,
      estimatedCostUsd,
      latencyMs,
      modelUsed: params.modelUsed,
      spans: this.spans,
    };

    // Persist append-only audit trail in PostgreSQL asynchronously so it never stalls the user's response
    const companyId = this.companyId;
    void runWithCompany(companyId, () =>
      pool
        .query(
          `INSERT INTO ai_audit_logs (
          trace_id, user_id, user_role, question_redacted, policy_decision, intent_route,
          tools_called, retrieved_doc_ids, citations, groundedness_score, citation_score,
          input_tokens, output_tokens, embed_tokens, estimated_cost_usd, latency_ms, model_used, metadata
        ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb)`,
          [
            record.traceId,
            record.userId,
            record.userRole,
            record.questionRedacted,
            record.policyDecision,
            record.intentRoute,
            JSON.stringify(record.toolsCalled),
            JSON.stringify(record.retrievedDocIds),
            JSON.stringify(record.citations),
            record.groundednessScore,
            record.citationScore,
            record.inputTokens,
            record.outputTokens,
            record.embedTokens,
            record.estimatedCostUsd,
            record.latencyMs,
            record.modelUsed,
            JSON.stringify({
              spans: record.spans,
              ...(params.extraMeta || {}),
            }),
          ]
        )
        .catch((err: any) => {
          console.warn("[Observability] Failed to write ai_audit_logs:", err?.message || err);
        })
    );

    // Optional async export to Langfuse if configured (`skills/langfuse/SKILL.md`)
    void this.exportToLangfuseIfConfigured(record, params.responsePreview);

    return record;
  }

  private async exportToLangfuseIfConfigured(record: FinalizedTraceRecord, responsePreview?: string) {
    const pub = process.env.LANGFUSE_PUBLIC_KEY;
    const sec = process.env.LANGFUSE_SECRET_KEY;
    if (!pub || !sec) return;

    const baseUrl = (process.env.LANGFUSE_BASE_URL || "https://cloud.langfuse.com").replace(/\/$/, "");
    const auth = Buffer.from(`${pub}:${sec}`).toString("base64");
    const nowIso = new Date().toISOString();

    try {
      await fetch(`${baseUrl}/api/public/ingestion`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          batch: [
            {
              id: `${record.traceId}_trace`,
              timestamp: nowIso,
              type: "trace-create",
              body: {
                id: record.traceId,
                name: "erp_agentic_rag_query",
                userId: record.userId,
                input: record.questionRedacted,
                output: (responsePreview || "").slice(0, 1000),
                tags: [record.userRole, record.policyDecision, record.intentRoute],
                metadata: {
                  toolsCalled: record.toolsCalled,
                  citations: record.citations,
                  estimatedCostUsd: record.estimatedCostUsd,
                  latencyMs: record.latencyMs,
                },
              },
            },
            {
              id: `${record.traceId}_score_ground`,
              timestamp: nowIso,
              type: "score-create",
              body: {
                traceId: record.traceId,
                name: "groundedness",
                value: record.groundednessScore,
              },
            },
            {
              id: `${record.traceId}_score_cite`,
              timestamp: nowIso,
              type: "score-create",
              body: {
                traceId: record.traceId,
                name: "citation_coverage",
                value: record.citationScore,
              },
            },
          ],
        }),
      });
    } catch {
      // Non-blocking telemetry export
    }
  }
}

export async function getAIMonitoringDashboard(limit = 20) {
  const safeLimit = Math.max(1, Math.min(100, limit));
  const [aggRes, recentRes, docCountRes] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*)::int AS total_queries,
        COUNT(*) FILTER (WHERE policy_decision <> 'allowed')::int AS blocked_queries,
        ROUND(AVG(latency_ms)::numeric, 1)::double precision AS avg_latency_ms,
        ROUND(AVG(groundedness_score)::numeric, 3)::double precision AS avg_groundedness,
        ROUND(AVG(citation_score)::numeric, 3)::double precision AS avg_citation_score,
        COALESCE(SUM(input_tokens), 0)::int AS total_input_tokens,
        COALESCE(SUM(output_tokens), 0)::int AS total_output_tokens,
        COALESCE(SUM(embed_tokens), 0)::int AS total_embed_tokens,
        ROUND(COALESCE(SUM(estimated_cost_usd), 0)::numeric, 6)::double precision AS total_cost_usd
      FROM ai_audit_logs
    `),
    pool.query(
      `SELECT trace_id, user_role, question_redacted, policy_decision, intent_route,
              tools_called, groundedness_score, latency_ms, estimated_cost_usd, model_used, created_at
       FROM ai_audit_logs
       ORDER BY id DESC
       LIMIT $1`,
      [safeLimit]
    ),
    pool.query(`SELECT COUNT(*)::int AS kb_chunks FROM company_documents`),
  ]);

  return {
    governanceVersion: governancePolicy.version,
    aiActCompliance: governancePolicy.aiActCompliance,
    vectorIndexedChunks: docCountRes.rows[0]?.kb_chunks ?? 0,
    cache: getCacheMetrics(),
    observabilityIntegrations: {
      postgresAuditTrail: true,
      langsmithEnabled: Boolean(process.env.LANGSMITH_API_KEY && process.env.LANGSMITH_TRACING === "true"),
      langfuseEnabled: Boolean(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY),
    },
    metrics: aggRes.rows[0] || {},
    recentTraces: recentRes.rows,
  };
}
