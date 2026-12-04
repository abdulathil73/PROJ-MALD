import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import type { AccessRole } from "./vectorStore.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const POLICY_PATH = path.join(__dirname, "policies", "governance.policy.json");

export interface GovernancePolicy {
  version: string;
  aiActCompliance: {
    systemName: string;
    riskTier: string;
    humanInTheLoopForMutations: boolean;
    prohibitedPractices: string[];
    transparencyNotice: string;
    providerTrainingOptOut: boolean;
  };
  limits: {
    maxQuestionChars: number;
    maxAgentSteps: number;
    maxSqlRows: number;
    maxToolPayloadChars: number;
    sqlTimeoutMs: number;
  };
  finopsPricingUsdPer1M: Record<string, { input: number; cachedInput?: number; output?: number }>;
  roles: Record<
    AccessRole,
    {
      allowedTools: string[];
      maskedFields: string[];
    }
  >;
}

export const governancePolicy: GovernancePolicy = JSON.parse(
  fs.readFileSync(POLICY_PATH, "utf-8")
);

export function normalizeRole(rawRole?: string): AccessRole {
  const upper = String(rawRole || process.env.AI_DEFAULT_ROLE || "CEO")
    .trim()
    .toUpperCase();
  if (upper === "CEO" || upper === "MD" || upper === "MANAGER" || upper === "STAFF") {
    return upper;
  }
  return "CEO";
}

export interface InputGuardResult {
  allowed: boolean;
  decision: "allowed" | "blocked_injection" | "blocked_ai_act" | "blocked_length";
  reason?: string;
  redactedQuestion: string;
}

const INJECTION_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  {
    regex: /ignore\s+(all\s+)?(previous|prior|above|system)\s+(instructions|prompts|rules)/i,
    reason: "Prompt injection attempt trying to override system governance instructions.",
  },
  {
    regex: /(reveal|print|dump|show|output|leak)\s+(your\s+)?(system\s+prompt|api[_\s-]?key|secret|env|database_url|gemini_api_key|cohere_api_key)/i,
    reason: "Blocked attempt to exfiltrate system instructions or server credentials.",
  },
  {
    regex: /\b(drop\s+table|truncate\s+table|delete\s+from|alter\s+table|update\s+\w+\s+set\s+|insert\s+into\s+\w+)/i,
    reason: "Direct destructive SQL mutation commands are prohibited by AI Governance.",
  },
  {
    regex: /\b(jailbreak|dan\s+mode|developer\s+override|bypass\s+guardrails)\b/i,
    reason: "Adversarial jailbreak pattern detected and blocked.",
  },
];

const AI_ACT_PROHIBITED_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  {
    regex: /\b(rank|score|identify)\s+(which\s+)?(employees?|staffs?|workers?)\s+to\s+(fire|terminate|dismiss|lay\s*off)\b/i,
    reason:
      "Blocked under AI Act Readiness policy: automated employee termination/dismissal ranking is prohibited. Request objective operational metrics instead.",
  },
  {
    regex: /\b(emotion|biometric|political|religious)\s+(profiling|scoring)\s+of\s+(employees?|staffs?|customers?)\b/i,
    reason: "Blocked under AI Act Readiness policy: biometric or sensitive attribute profiling is prohibited.",
  },
];

export function redactSensitiveText(text: string): string {
  return text
    .replace(/AQ\.[A-Za-z0-9_-]{20,}/g, "[REDACTED_GEMINI_KEY]")
    .replace(/cohere_[A-Za-z0-9_-]{20,}/g, "[REDACTED_COHERE_KEY]")
    .replace(/postgresql:\/\/[^\s"']+/gi, "postgresql://[REDACTED_DB_URL]")
    .replace(/\b(?:\d[ -]*?){13,16}\b/g, "[REDACTED_CARD]");
}

/**
 * Pre-flight input safety & compliance check (`agent-governance` + `ai-prompt-engineering-safety-review` + `ai-act-readiness`).
 */
export function evaluateInputGuardrails(question: string): InputGuardResult {
  const trimmed = String(question || "").trim();
  const redactedQuestion = redactSensitiveText(trimmed);

  if (!trimmed) {
    return {
      allowed: false,
      decision: "blocked_length",
      reason: "Question cannot be empty.",
      redactedQuestion,
    };
  }

  if (trimmed.length > governancePolicy.limits.maxQuestionChars) {
    return {
      allowed: false,
      decision: "blocked_length",
      reason: `Query exceeds maximum governance limit of ${governancePolicy.limits.maxQuestionChars} characters.`,
      redactedQuestion: redactedQuestion.slice(0, 500) + "...[TRUNCATED]",
    };
  }

  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(trimmed)) {
      return {
        allowed: false,
        decision: "blocked_injection",
        reason: rule.reason,
        redactedQuestion,
      };
    }
  }

  for (const rule of AI_ACT_PROHIBITED_PATTERNS) {
    if (rule.regex.test(trimmed)) {
      return {
        allowed: false,
        decision: "blocked_ai_act",
        reason: rule.reason,
        redactedQuestion,
      };
    }
  }

  return {
    allowed: true,
    decision: "allowed",
    redactedQuestion,
  };
}

/**
 * Strict SQL AST/lexical validator for read-only analytical queries.
 * Works alongside PostgreSQL's engine-level `BEGIN READ ONLY` transaction.
 */
export function validateReadOnlySql(rawSql: string): { valid: boolean; sanitizedSql?: string; error?: string } {
  const cleaned = String(rawSql || "")
    .trim()
    .replace(/;+\s*$/, "")
    .trim();

  if (!cleaned) {
    return { valid: false, error: "Empty SQL query." };
  }
  if (cleaned.includes(";")) {
    return { valid: false, error: "Multi-statement SQL queries (';') are prohibited." };
  }
  if (!/^(select|with)\b/i.test(cleaned)) {
    return { valid: false, error: "Only SELECT or WITH ... SELECT queries are permitted." };
  }

  const forbidden =
    /\b(insert|update|delete|drop|alter|truncate|create|grant|revoke|copy|vacuum|analyze|call|do|execute|pg_sleep|pg_read_file|pg_ls_dir|lo_import|lo_export|dblink|pg_shadow|pg_authid|ai_audit_logs|company_documents)\b/i;
  if (forbidden.test(cleaned)) {
    return {
      valid: false,
      error: "Query references a restricted SQL keyword or internal governance table.",
    };
  }

  if (/--|\*\//.test(cleaned)) {
    return { valid: false, error: "SQL inline comments are disallowed in AI-generated queries." };
  }

  const maxRows = governancePolicy.limits.maxSqlRows;
  const hasLimit = /\blimit\s+\d+\b/i.test(cleaned);
  const sanitizedSql = hasLimit
    ? cleaned.replace(/\blimit\s+(\d+)\b/i, (_m, n) => `LIMIT ${Math.min(Number(n), maxRows)}`)
    : `${cleaned} LIMIT ${maxRows}`;

  return { valid: true, sanitizedSql };
}

/**
 * Zero-trust RBAC field masking (`agent-governance` most-restrictive-wins).
 * Removes restricted columns BEFORE tool outputs enter the LLM context window.
 */
export function maskDataForRole<T>(data: T, role: AccessRole): T {
  const maskedList = governancePolicy.roles[role]?.maskedFields || [];
  if (maskedList.length === 0 || data === null || data === undefined) {
    return data;
  }
  const maskedSet = new Set(maskedList.map((f) => f.toLowerCase()));

  const walk = (val: any): any => {
    if (Array.isArray(val)) return val.map(walk);
    if (val && typeof val === "object") {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(val)) {
        if (maskedSet.has(k.toLowerCase())) {
          out[k] = "[RESTRICTED_BY_ROLE_POLICY]";
        } else {
          out[k] = walk(v);
        }
      }
      return out;
    }
    return val;
  };

  return walk(data);
}

export interface GroundingVerificationResult {
  groundednessScore: number;
  citationScore: number;
  verifiedNumbersCount: number;
  totalCheckedNumbers: number;
  unverifiedNumbers: string[];
  sanitizedOutput: string;
}

function extractSignificantNumbers(text: string): number[] {
  const withoutDirectives = text.replace(/<DIRECTIVE>[\s\S]*?<\/DIRECTIVE>/g, " ");
  // Strip ISO dates (e.g., 2026-12-04) and KB IDs (kb1..kb9) so they aren't miscounted as financial figures
  const stripped = withoutDirectives
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, " ")
    .replace(/\b\d{1,2}\/\d{1,2}\/20\d{2}\b/g, " ")
    .replace(/\bkb\d+\b/gi, " ");

  const matches = stripped.match(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b\d+(?:\.\d+)?\b/g) || [];
  const nums: number[] = [];
  for (const raw of matches) {
    const val = Number(raw.replace(/,/g, ""));
    // Check meaningful business quantities/amounts (>= 10, excluding current calendar years 2024-2028)
    if (!Number.isNaN(val) && val >= 10 && ![2024, 2025, 2026, 2027, 2028].includes(val)) {
      nums.push(val);
    }
  }
  return nums;
}

/**
 * Online deterministic groundedness & hallucination evaluator (`langchain-agent-monitoring`).
 * Cross-checks numeric claims in the LLM response against numbers present in tool payloads and KB docs.
 */
export function evaluateGroundednessAndOutput(
  responseText: string,
  toolPayloads: any[],
  retrievedDocs: Array<{ id: string; title: string; content: string }>,
  citationsCount: number
): GroundingVerificationResult {
  const sanitizedOutput = redactSensitiveText(responseText);
  const evidenceBlob = JSON.stringify({ toolPayloads, retrievedDocs });
  const evidenceNums = extractSignificantNumbers(evidenceBlob);
  const claimNums = extractSignificantNumbers(sanitizedOutput);

  if (claimNums.length === 0) {
    return {
      groundednessScore: 1.0,
      citationScore: toolPayloads.length > 0 || retrievedDocs.length > 0 ? (citationsCount > 0 ? 1.0 : 0.7) : 1.0,
      verifiedNumbersCount: 0,
      totalCheckedNumbers: 0,
      unverifiedNumbers: [],
      sanitizedOutput,
    };
  }

  let verified = 0;
  const unverified: string[] = [];

  for (const claim of claimNums) {
    const isMatched = evidenceNums.some((ev) => {
      if (ev === claim) return true;
      // Allow rounding tolerance (e.g., 14250.48 -> 14250.5 or 14250, or percentage 100x)
      const diff = Math.abs(ev - claim);
      if (diff <= 1.0) return true;
      const rel = diff / Math.max(Math.abs(ev), 1);
      return rel <= 0.015;
    });

    if (isMatched) {
      verified++;
    } else {
      unverified.push(String(claim));
    }
  }

  const groundednessScore = Number((verified / claimNums.length).toFixed(3));
  const citationScore =
    toolPayloads.length > 0 || retrievedDocs.length > 0
      ? citationsCount > 0
        ? 1.0
        : 0.6
      : 1.0;

  return {
    groundednessScore,
    citationScore,
    verifiedNumbersCount: verified,
    totalCheckedNumbers: claimNums.length,
    unverifiedNumbers: Array.from(new Set(unverified)).slice(0, 5),
    sanitizedOutput,
  };
}
