import { Database, normalizeCompanyId, runWithCompany } from "../../db/index.js";

const SARVAM_REST_URL = "https://api.sarvam.ai/speech-to-text";
const KEYTERM_CACHE_TTL_MS = 60_000;
const MAX_SARVAM_KEYTERMS = 50;

interface CachedKeyterms {
  terms: string[];
  expiresAt: number;
}

const keytermCache = new Map<string, CachedKeyterms>();

function cleanEnvValue(raw?: string): string {
  let val = String(raw || "").trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

export function getSarvamApiKey(): string {
  return cleanEnvValue(process.env.SARVAM_API_KEY);
}

export function getSarvamModel(): string {
  return cleanEnvValue(process.env.SARVAM_STT_MODEL) || "saaras:v4";
}

/**
 * Dynamically reads up to 50 concise spice/product, party, and godown names from the active
 * company's PostgreSQL tables (cached for 60s). Zero hardcoded spice names—adapts automatically
 * as synthetic data is replaced by live company data.
 */
export async function getCompanyVoiceKeyterms(rawCompanyId?: string): Promise<string[]> {
  const companyId = normalizeCompanyId(rawCompanyId);
  const now = Date.now();
  const hit = keytermCache.get(companyId);
  if (hit && hit.expiresAt > now) {
    return hit.terms;
  }

  try {
    const terms = await runWithCompany(companyId, async () => {
      const [products, customers, suppliers, godowns] = await Promise.all([
        Database.getProducts().catch(() => []),
        Database.getCustomers().catch(() => []),
        Database.getSuppliers().catch(() => []),
        Database.getGodowns().catch(() => []),
      ]);

      const set = new Set<string>();
      const pushClean = (val?: string | null) => {
        if (!val) return;
        const cleaned = String(val)
          .replace(/\([^)]*\)/g, " ")
          .replace(/[^A-Za-z0-9\s&-]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        if (cleaned.length >= 2 && cleaned.length <= 40) {
          set.add(cleaned);
        }
      };

      for (const g of godowns.slice(0, 8)) pushClean(g);
      for (const p of products) {
        if (set.size >= 34) break;
        pushClean(p.name);
      }
      for (const c of customers) {
        if (set.size >= 42) break;
        pushClean(c.name);
      }
      for (const s of suppliers) {
        if (set.size >= MAX_SARVAM_KEYTERMS) break;
        pushClean(s.name);
      }

      return Array.from(set).slice(0, MAX_SARVAM_KEYTERMS);
    });

    keytermCache.set(companyId, { terms, expiresAt: now + KEYTERM_CACHE_TTL_MS });
    return terms;
  } catch {
    return [];
  }
}

export interface SarvamTranscribeResult {
  transcript: string;
  languageCode?: string | null;
  requestId?: string | null;
  model: string;
}

/**
 * Synchronous / flush transcription via Sarvam `saaras:v4` (`mode="codemix"` for English +
 * Hindi / Tamil / Malayalam code-switched trade dictation).
 */
export async function transcribeAudioWithSarvam(opts: {
  audioBuffer: Buffer;
  mimeType?: string;
  fileName?: string;
  companyId?: string;
  languageCode?: string;
}): Promise<SarvamTranscribeResult> {
  const apiKey = getSarvamApiKey();
  if (!apiKey) {
    throw new Error("SARVAM_API_KEY is not configured in .env.");
  }

  const model = getSarvamModel();
  const keyterms = await getCompanyVoiceKeyterms(opts.companyId);

  const mimeType = opts.mimeType || "audio/wav";
  const ext = mimeType.includes("webm")
    ? "webm"
    : mimeType.includes("ogg")
      ? "ogg"
      : mimeType.includes("mp4") || mimeType.includes("m4a")
        ? "m4a"
        : mimeType.includes("mp3") || mimeType.includes("mpeg")
          ? "mp3"
          : "wav";

  const allowedLangs = new Set(["en-IN", "hi-IN", "ta-IN", "ml-IN", "auto"]);
  const requestedLang = (opts.languageCode || "en-IN").trim();
  const safeLang = allowedLangs.has(requestedLang) ? requestedLang : "en-IN";

  const formData = new FormData();
  const uint8 = new Uint8Array(opts.audioBuffer);
  formData.append("file", new Blob([uint8], { type: mimeType }), opts.fileName || `voice_order.${ext}`);
  formData.append("model", model);
  formData.append("language_code", safeLang === "auto" ? "unknown" : safeLang);
  formData.append("mode", safeLang === "en-IN" ? "transcribe" : "codemix");
  if (keyterms.length > 0) {
    formData.append("keyterms", JSON.stringify(keyterms));
  }

  const response = await fetch(SARVAM_REST_URL, {
    method: "POST",
    headers: {
      "api-subscription-key": apiKey,
    },
    body: formData,
  });

  const textBody = await response.text();
  if (!response.ok) {
    throw new Error(`Sarvam STT error (${response.status}): ${textBody.slice(0, 300)}`);
  }

  let data: any = {};
  try {
    data = JSON.parse(textBody);
  } catch {
    throw new Error("Invalid JSON returned from Sarvam STT.");
  }

  return {
    transcript: String(data.transcript || "").trim(),
    languageCode: data.language_code || null,
    requestId: data.request_id || null,
    model,
  };
}
