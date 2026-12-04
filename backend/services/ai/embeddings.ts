import crypto from "crypto";
import { Embeddings, type EmbeddingsParams } from "@langchain/core/embeddings";

export interface CohereEmbedTelemetry {
  model: string;
  dimension: number;
  billedTokens: number;
  cacheHit: boolean;
  usedFallback: boolean;
}

interface CacheEntry {
  vector: number[];
  expiresAt: number;
}

const QUERY_CACHE_MAX = 256;
const QUERY_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

/**
 * LangChain-compatible Embeddings implementation powered by Cohere v5 Fast (`embed-v5.0-fast`).
 * Uses Matryoshka `output_dimension: 1024` for optimal PostgreSQL `pgvector` HNSW indexing
 * and asymmetric `search_document` / `search_query` input types.
 */
export class CohereV5Embeddings extends Embeddings {
  readonly model: string;
  readonly dimension: number;
  private readonly apiKey: string;
  private readonly queryCache = new Map<string, CacheEntry>();
  private lastTelemetry: CohereEmbedTelemetry;

  constructor(
    params?: EmbeddingsParams & {
      apiKey?: string;
      model?: string;
      dimension?: number;
    }
  ) {
    super(params ?? {});
    this.apiKey = params?.apiKey ?? process.env.COHERE_API_KEY ?? "";
    this.model = params?.model ?? process.env.COHERE_EMBED_MODEL ?? "embed-v5.0-fast";
    this.dimension = Number(params?.dimension ?? process.env.COHERE_EMBED_DIM ?? 1024);
    this.lastTelemetry = {
      model: this.model,
      dimension: this.dimension,
      billedTokens: 0,
      cacheHit: false,
      usedFallback: false,
    };
  }

  get isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 10);
  }

  getLastTelemetry(): CohereEmbedTelemetry {
    return { ...this.lastTelemetry };
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    return this.callCohereBatch(texts, "search_document");
  }

  async embedQuery(text: string): Promise<number[]> {
    const normalized = text.trim().toLowerCase().replace(/\s+/g, " ");
    const cacheKey = crypto
      .createHash("sha256")
      .update(`${this.model}:${this.dimension}:${normalized}`)
      .digest("hex");

    const cached = this.queryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      this.lastTelemetry = {
        model: this.model,
        dimension: this.dimension,
        billedTokens: 0,
        cacheHit: true,
        usedFallback: false,
      };
      return cached.vector;
    }

    const [vec] = await this.callCohereBatch([text], "search_query");
    if (vec) {
      if (this.queryCache.size >= QUERY_CACHE_MAX) {
        const oldestKey = this.queryCache.keys().next().value;
        if (oldestKey) this.queryCache.delete(oldestKey);
      }
      this.queryCache.set(cacheKey, {
        vector: vec,
        expiresAt: Date.now() + QUERY_CACHE_TTL_MS,
      });
    }
    return vec;
  }

  private async callCohereBatch(
    texts: string[],
    inputType: "search_document" | "search_query"
  ): Promise<number[][]> {
    if (!this.isConfigured) {
      this.lastTelemetry = {
        model: "deterministic-hash-fallback",
        dimension: this.dimension,
        billedTokens: 0,
        cacheHit: false,
        usedFallback: true,
      };
      return texts.map((t) => this.deterministicFallbackVector(t));
    }

    // Cohere v2 /embed accepts up to 96 texts per request
    const batchSize = 90;
    const allVectors: number[][] = [];
    let totalTokens = 0;

    try {
      for (let i = 0; i < texts.length; i += batchSize) {
        const slice = texts.slice(i, i + batchSize).map((t) => t.slice(0, 8000));
        const res = await fetch("https://api.cohere.com/v2/embed", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            model: this.model,
            texts: slice,
            input_type: inputType,
            output_dimension: this.dimension,
            embedding_types: ["float"],
            truncate: "END",
          }),
        });

        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`Cohere API ${res.status}: ${errText.slice(0, 200)}`);
        }

        const json: any = await res.json();
        const floats: number[][] | undefined = json?.embeddings?.float;
        if (!floats || !Array.isArray(floats)) {
          throw new Error("Cohere v2 embed response missing embeddings.float array");
        }

        totalTokens += Number(json?.meta?.billed_units?.input_tokens || 0);
        allVectors.push(...floats);
      }

      this.lastTelemetry = {
        model: this.model,
        dimension: this.dimension,
        billedTokens: totalTokens,
        cacheHit: false,
        usedFallback: false,
      };
      return allVectors;
    } catch (err: any) {
      console.warn(`[CohereV5Embeddings] Falling back to local hashed vector: ${err?.message || err}`);
      this.lastTelemetry = {
        model: `${this.model}:fallback`,
        dimension: this.dimension,
        billedTokens: 0,
        cacheHit: false,
        usedFallback: true,
      };
      return texts.map((t) => this.deterministicFallbackVector(t));
    }
  }

  /**
   * Unit-normalized feature-hashing fallback vector so local/offline development
   * never crashes if network or trial quota is temporarily unavailable.
   */
  private deterministicFallbackVector(text: string): number[] {
    const vec = new Float64Array(this.dimension);
    const tokens = text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 2);

    for (const token of tokens) {
      const digest = crypto.createHash("md5").update(token).digest();
      const idx = digest.readUInt16BE(0) % this.dimension;
      const sign = (digest[2] & 1) === 0 ? 1 : -1;
      vec[idx] += sign * (1 + Math.min(token.length, 10) * 0.1);
    }

    let norm = 0;
    for (let i = 0; i < this.dimension; i++) norm += vec[i] * vec[i];
    norm = Math.sqrt(norm) || 1;

    const out = new Array<number>(this.dimension);
    for (let i = 0; i < this.dimension; i++) {
      out[i] = Number((vec[i] / norm).toFixed(6));
    }
    return out;
  }
}

export const cohereEmbeddings = new CohereV5Embeddings();
