import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "../../db/index.js";
import { cohereEmbeddings, type CohereEmbedTelemetry } from "./embeddings.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const KB_FILE = path.join(__dirname, "..", "..", "data", "kb.json");

export type AccessRole = "MD" | "CEO";

const ROLE_CLEARANCE: Record<AccessRole, number> = {
  MD: 1,
  CEO: 2,
};

function normalizeDocAccessRole(rawRole?: string): AccessRole {
  return String(rawRole || "").trim().toUpperCase() === "CEO" ? "CEO" : "MD";
}

export interface CompanyDocumentInput {
  id: string;
  docType?: string;
  title: string;
  department?: string;
  accessRole?: AccessRole;
  tags?: string[];
  content: string;
  metadata?: Record<string, any>;
}

export interface RetrievedKnowledgeChunk {
  id: string;
  docType: string;
  title: string;
  department: string;
  tags: string[];
  content: string;
  denseScore: number;
  lexicalScore: number;
  rrfScore: number;
}

let pgVectorAvailable: boolean | null = null;
let syncPromise: Promise<{ synced: number; skipped: number; total: number }> | null = null;

async function hasPgVectorColumn(): Promise<boolean> {
  if (pgVectorAvailable !== null) return pgVectorAvailable;
  try {
    const { rows } = await pool.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'company_documents' AND column_name = 'embedding_vec'
       LIMIT 1`
    );
    pgVectorAvailable = rows.length > 0;
  } catch {
    pgVectorAvailable = false;
  }
  return pgVectorAvailable;
}

function allowedRolesFor(callerRole: AccessRole): AccessRole[] {
  const level = ROLE_CLEARANCE[callerRole] ?? 1;
  return (Object.keys(ROLE_CLEARANCE) as AccessRole[]).filter((r) => ROLE_CLEARANCE[r] <= level);
}

/**
 * Semantic paragraph/sentence chunker (`rag-engineer` skill best practice).
 * Keeps short SOPs intact while splitting long policy/HR manuals with overlap.
 */
export function chunkDocument(
  doc: CompanyDocumentInput,
  maxChars = 900,
  overlapChars = 120
): CompanyDocumentInput[] {
  const clean = doc.content.trim();
  if (clean.length <= maxChars) {
    return [{ ...doc, content: clean }];
  }

  const sentences = clean.split(/(?<=[.!?])\s+|\n{2,}/).filter(Boolean);
  const chunks: CompanyDocumentInput[] = [];
  let buffer = "";
  let partIdx = 1;

  for (const sent of sentences) {
    if ((buffer + " " + sent).trim().length > maxChars && buffer.length > 0) {
      chunks.push({
        ...doc,
        id: `${doc.id}#part${partIdx}`,
        title: `${doc.title} (Part ${partIdx})`,
        content: buffer.trim(),
        metadata: { ...(doc.metadata || {}), parentId: doc.id, part: partIdx },
      });
      partIdx++;
      const tail = buffer.slice(Math.max(0, buffer.length - overlapChars));
      buffer = `${tail} ${sent}`.trim();
    } else {
      buffer = buffer ? `${buffer} ${sent}` : sent;
    }
  }

  if (buffer.trim().length > 0) {
    chunks.push({
      ...doc,
      id: partIdx === 1 ? doc.id : `${doc.id}#part${partIdx}`,
      title: partIdx === 1 ? doc.title : `${doc.title} (Part ${partIdx})`,
      content: buffer.trim(),
      metadata: { ...(doc.metadata || {}), parentId: doc.id, part: partIdx },
    });
  }

  return chunks;
}

function computeContentHash(doc: CompanyDocumentInput, model: string, dim: number): string {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        title: doc.title,
        content: doc.content,
        tags: doc.tags || [],
        docType: doc.docType || "kb",
        accessRole: normalizeDocAccessRole(doc.accessRole),
        model,
        dim,
      })
    )
    .digest("hex");
}

/**
 * Upsert company documents into PostgreSQL with SHA-256 content-hash deduplication
 * so unchanged articles never consume Cohere embedding tokens on server restarts.
 */
export async function upsertCompanyDocuments(
  rawDocs: CompanyDocumentInput[],
  forceReembed = false
): Promise<{ synced: number; skipped: number; total: number; embedTelemetry?: CohereEmbedTelemetry }> {
  const expanded = rawDocs.flatMap((d) => chunkDocument(d));
  if (expanded.length === 0) return { synced: 0, skipped: 0, total: 0 };

  const existingRes = await pool.query(`SELECT id, content_hash FROM company_documents`);
  const existingHashes = new Map<string, string>(
    existingRes.rows.map((r: any) => [String(r.id), String(r.content_hash)])
  );

  const toEmbed: { doc: CompanyDocumentInput; hash: string }[] = [];
  let skipped = 0;

  for (const doc of expanded) {
    const hash = computeContentHash(doc, cohereEmbeddings.model, cohereEmbeddings.dimension);
    if (!forceReembed && existingHashes.get(doc.id) === hash) {
      skipped++;
    } else {
      toEmbed.push({ doc, hash });
    }
  }

  if (toEmbed.length === 0) {
    return { synced: 0, skipped, total: expanded.length };
  }

  const embedInputs = toEmbed.map(
    ({ doc }) => `${doc.title}\nTags: ${(doc.tags || []).join(", ")}\n${doc.content}`
  );
  const vectors = await cohereEmbeddings.embedDocuments(embedInputs);
  const useVecCol = await hasPgVectorColumn();

  // Deduplicate by doc.id (keep last) and batch multi-row upserts instead of N sequential INSERTs
  const dedupedRows = new Map<string, { doc: CompanyDocumentInput; hash: string; vec: number[] }>();
  for (let i = 0; i < toEmbed.length; i++) {
    dedupedRows.set(toEmbed[i].doc.id, { doc: toEmbed[i].doc, hash: toEmbed[i].hash, vec: vectors[i] });
  }
  const rowsToUpsert = Array.from(dedupedRows.values());

  const BATCH_SIZE = 50;
  for (let start = 0; start < rowsToUpsert.length; start += BATCH_SIZE) {
    const batch = rowsToUpsert.slice(start, start + BATCH_SIZE);
    const values: any[] = [];

    if (useVecCol) {
      const placeholders = batch.map(({ doc, hash, vec }, idx) => {
        const base = idx * 13;
        values.push(
          doc.id,
          doc.docType || "kb",
          doc.title,
          doc.department || "operations",
          normalizeDocAccessRole(doc.accessRole),
          JSON.stringify(doc.tags || []),
          doc.content,
          hash,
          cohereEmbeddings.model,
          cohereEmbeddings.dimension,
          JSON.stringify(vec),
          `[${vec.join(",")}]`,
          JSON.stringify(doc.metadata || {})
        );
        return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6}::jsonb,$${base + 7},$${base + 8},$${base + 9},$${base + 10},$${base + 11}::jsonb,$${base + 12}::vector,$${base + 13}::jsonb,NOW())`;
      });

      await pool.query(
        `INSERT INTO company_documents (
          id, doc_type, title, department, access_role, tags, content, content_hash,
          embedding_model, embedding_dim, embedding_json, embedding_vec, metadata, updated_at
        ) VALUES ${placeholders.join(", ")}
        ON CONFLICT (id) DO UPDATE SET
          doc_type = EXCLUDED.doc_type,
          title = EXCLUDED.title,
          department = EXCLUDED.department,
          access_role = EXCLUDED.access_role,
          tags = EXCLUDED.tags,
          content = EXCLUDED.content,
          content_hash = EXCLUDED.content_hash,
          embedding_model = EXCLUDED.embedding_model,
          embedding_dim = EXCLUDED.embedding_dim,
          embedding_json = EXCLUDED.embedding_json,
          embedding_vec = EXCLUDED.embedding_vec,
          metadata = EXCLUDED.metadata,
          updated_at = NOW()`,
        values
      );
    } else {
      const placeholders = batch.map(({ doc, hash, vec }, idx) => {
        const base = idx * 12;
        values.push(
          doc.id,
          doc.docType || "kb",
          doc.title,
          doc.department || "operations",
          normalizeDocAccessRole(doc.accessRole),
          JSON.stringify(doc.tags || []),
          doc.content,
          hash,
          cohereEmbeddings.model,
          cohereEmbeddings.dimension,
          JSON.stringify(vec),
          JSON.stringify(doc.metadata || {})
        );
        return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6}::jsonb,$${base + 7},$${base + 8},$${base + 9},$${base + 10},$${base + 11}::jsonb,$${base + 12}::jsonb,NOW())`;
      });

      await pool.query(
        `INSERT INTO company_documents (
          id, doc_type, title, department, access_role, tags, content, content_hash,
          embedding_model, embedding_dim, embedding_json, metadata, updated_at
        ) VALUES ${placeholders.join(", ")}
        ON CONFLICT (id) DO UPDATE SET
          doc_type = EXCLUDED.doc_type,
          title = EXCLUDED.title,
          department = EXCLUDED.department,
          access_role = EXCLUDED.access_role,
          tags = EXCLUDED.tags,
          content = EXCLUDED.content,
          content_hash = EXCLUDED.content_hash,
          embedding_model = EXCLUDED.embedding_model,
          embedding_dim = EXCLUDED.embedding_dim,
          embedding_json = EXCLUDED.embedding_json,
          metadata = EXCLUDED.metadata,
          updated_at = NOW()`,
        values
      );
    }
  }

  return {
    synced: toEmbed.length,
    skipped,
    total: expanded.length,
    embedTelemetry: cohereEmbeddings.getLastTelemetry(),
  };
}

/** Ensure `backend/data/kb.json` is indexed into PostgreSQL once per server boot. */
export async function ensureKnowledgeBaseSynced(
  force = false
): Promise<{ synced: number; skipped: number; total: number }> {
  if (syncPromise && !force) return syncPromise;

  syncPromise = (async () => {
    if (!fs.existsSync(KB_FILE)) return { synced: 0, skipped: 0, total: 0 };
    const raw = JSON.parse(fs.readFileSync(KB_FILE, "utf-8")) as Array<{
      id: string;
      title: string;
      content: string;
      tags?: string[];
      department?: string;
      accessRole?: AccessRole;
    }>;

    const docs: CompanyDocumentInput[] = raw.map((item) => ({
      id: item.id,
      docType: "kb",
      title: item.title,
      department: item.department || "warehouse_ops",
      accessRole: normalizeDocAccessRole(item.accessRole),
      tags: item.tags || [],
      content: item.content,
    }));

    return upsertCompanyDocuments(docs, force);
  })();

  try {
    return await syncPromise;
  } catch (err) {
    syncPromise = null;
    throw err;
  }
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

function computeKeywordTagBoost(query: string, title: string, content: string, tags: string[]): number {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  if (tokens.length === 0) return 0;

  const hay = `${title} ${content}`.toLowerCase();
  const lowerTags = tags.map((t) => t.toLowerCase());
  let hits = 0;
  for (const tok of tokens) {
    if (lowerTags.some((tag) => tag.includes(tok) || tok.includes(tag))) {
      hits += 2;
    } else if (hay.includes(tok)) {
      hits += 1;
    }
  }
  return Math.min(1, hits / (tokens.length * 1.5));
}

/**
 * Hybrid Dense (Cohere `embed-v5.0-fast` + `pgvector`) + Lexical (PostgreSQL FTS + Tag match)
 * retriever fused with Reciprocal Rank Fusion (RRF) and gated by minimum similarity score.
 */
export async function hybridSearchKnowledge(
  query: string,
  options?: {
    callerRole?: AccessRole;
    docType?: string;
    department?: string;
    topK?: number;
    minDenseScore?: number;
  }
): Promise<{ chunks: RetrievedKnowledgeChunk[]; embedTelemetry: CohereEmbedTelemetry }> {
  await ensureKnowledgeBaseSynced(false);

  const callerRole = options?.callerRole || "CEO";
  const allowedRoles = allowedRolesFor(callerRole);
  const topK = Math.max(1, Math.min(10, options?.topK ?? 4));
  const minDenseScore = options?.minDenseScore ?? Number(process.env.AI_MIN_VECTOR_SCORE ?? 0.22);

  const queryVec = await cohereEmbeddings.embedQuery(query);
  const embedTelemetry = cohereEmbeddings.getLastTelemetry();
  const useVecCol = await hasPgVectorColumn();

  const filters: string[] = [`access_role = ANY($1::text[])`];
  const params: any[] = [allowedRoles];

  if (options?.docType) {
    params.push(options.docType);
    filters.push(`doc_type = $${params.length}`);
  }
  if (options?.department) {
    params.push(options.department);
    filters.push(`department = $${params.length}`);
  }

  let candidates: Array<{
    id: string;
    docType: string;
    title: string;
    department: string;
    tags: string[];
    content: string;
    denseScore: number;
    ftsScore: number;
  }> = [];

  if (useVecCol) {
    const vecParamIdx = params.length + 1;
    const queryTextIdx = params.length + 2;
    params.push(`[${queryVec.join(",")}]`, query);

    const sql = `
      SELECT
        id,
        doc_type,
        title,
        department,
        tags,
        content,
        (1 - (embedding_vec <=> $${vecParamIdx}::vector)) AS dense_score,
        ts_rank_cd(
          to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, '')),
          websearch_to_tsquery('english', $${queryTextIdx})
        ) AS fts_score
      FROM company_documents
      WHERE ${filters.join(" AND ")} AND embedding_vec IS NOT NULL
      ORDER BY embedding_vec <=> $${vecParamIdx}::vector ASC
      LIMIT 25
    `;
    const { rows } = await pool.query(sql, params);
    candidates = rows.map((r: any) => ({
      id: r.id,
      docType: r.doc_type,
      title: r.title,
      department: r.department,
      tags: Array.isArray(r.tags) ? r.tags : [],
      content: r.content,
      denseScore: Number(r.dense_score || 0),
      ftsScore: Number(r.fts_score || 0),
    }));
  } else {
    const queryTextIdx = params.length + 1;
    params.push(query);
    const sql = `
      SELECT
        id,
        doc_type,
        title,
        department,
        tags,
        content,
        embedding_json,
        ts_rank_cd(
          to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, '')),
          websearch_to_tsquery('english', $${queryTextIdx})
        ) AS fts_score
      FROM company_documents
      WHERE ${filters.join(" AND ")}
      LIMIT 100
    `;
    const { rows } = await pool.query(sql, params);
    candidates = rows.map((r: any) => {
      const storedVec = Array.isArray(r.embedding_json) ? r.embedding_json : [];
      return {
        id: r.id,
        docType: r.doc_type,
        title: r.title,
        department: r.department,
        tags: Array.isArray(r.tags) ? r.tags : [],
        content: r.content,
        denseScore: cosineSimilarity(queryVec, storedVec),
        ftsScore: Number(r.fts_score || 0),
      };
    });
  }

  if (candidates.length === 0) {
    return { chunks: [], embedTelemetry };
  }

  // Enrich lexical score with tag/entity match, then fuse Dense + Lexical with RRF (k = 60)
  const enriched = candidates.map((c) => ({
    ...c,
    lexicalScore: Number(
      (c.ftsScore + computeKeywordTagBoost(query, c.title, c.content, c.tags)).toFixed(4)
    ),
  }));

  const byDense = [...enriched].sort((a, b) => b.denseScore - a.denseScore);
  const byLexical = [...enriched].sort((a, b) => b.lexicalScore - a.lexicalScore);

  const denseRank = new Map(byDense.map((item, idx) => [item.id, idx + 1]));
  const lexRank = new Map(byLexical.map((item, idx) => [item.id, idx + 1]));
  const RRF_K = 60;

  const fused: RetrievedKnowledgeChunk[] = enriched
    .filter((item) => item.denseScore >= minDenseScore || item.lexicalScore >= 0.35)
    .map((item) => {
      const rDense = denseRank.get(item.id) ?? 999;
      const rLex = lexRank.get(item.id) ?? 999;
      const rrfScore = 1 / (RRF_K + rDense) + (item.lexicalScore > 0 ? 1 / (RRF_K + rLex) : 0);
      return {
        id: item.id,
        docType: item.docType,
        title: item.title,
        department: item.department,
        tags: item.tags,
        content: item.content,
        denseScore: Number(item.denseScore.toFixed(4)),
        lexicalScore: item.lexicalScore,
        rrfScore: Number(rrfScore.toFixed(5)),
      };
    })
    .sort((a, b) => b.rrfScore - a.rrfScore)
    .slice(0, topK);

  return { chunks: fused, embedTelemetry };
}
