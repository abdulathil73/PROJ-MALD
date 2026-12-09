import { GoogleGenAI } from "@google/genai";
import type {
  VoiceAllowedSubType,
  VoiceExtractedSlots,
  VoiceScreenMode,
} from "./voiceBilling.types.js";

const EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    partyMention: { type: ["string", "null"] },
    paymentType: {
      type: "string",
      enum: ["cash", "credit", "card", "transfer", "unknown"],
    },
    supplierInvoiceNo: { type: ["string", "null"] },
    currency: {
      type: "string",
      enum: ["MVR", "USD", "INR", "unknown"],
    },
    notes: { type: ["string", "null"] },
    unsupportedFeature: {
      type: "string",
      enum: ["stock_transfer", "spoilage", "other_module", "none"],
    },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          rawName: { type: "string" },
          quantity: { type: "number" },
          unitOrPacking: { type: ["string", "null"] },
          spokenUnitPrice: { type: ["number", "null"] },
          godownMention: { type: ["string", "null"] },
          discount: { type: ["number", "null"] },
        },
        required: ["rawName", "quantity"],
      },
    },
  },
  required: ["paymentType", "currency", "unsupportedFeature", "items"],
};

const PLACEHOLDER_KEY_RE = /^(your[_-]|replace[_-]|placeholder|changeme|<|sk-xxxx|aiza_?your)/i;

function cleanEnvValue(raw?: string): string {
  let val = String(raw || "").trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

function isUsableApiKey(val: string): boolean {
  return val.length >= 15 && !PLACEHOLDER_KEY_RE.test(val) && !/\s/.test(val);
}

const sharedVoiceClients = new Map<string, GoogleGenAI>();
let preferredWorkingApiKey: string | null = null;

function getSharedVoiceClient(apiKey: string): GoogleGenAI {
  let client = sharedVoiceClients.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({ apiKey });
    sharedVoiceClients.set(apiKey, client);
  }
  return client;
}

export function getVoiceGeminiApiKeyCandidates(): string[] {
  const ordered = [
    preferredWorkingApiKey || "",
    cleanEnvValue(process.env.VOICE_GEMINI_API_KEY),
    cleanEnvValue(process.env.GEMINI_API_KEY),
    cleanEnvValue(process.env.GOOGLE_API_KEY),
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const key of ordered) {
    if (key && isUsableApiKey(key) && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

export function getVoiceGeminiApiKey(): string {
  return getVoiceGeminiApiKeyCandidates()[0] || "";
}

export function getVoiceGeminiModel(): string {
  const raw = cleanEnvValue(process.env.VOICE_GEMINI_MODEL) || cleanEnvValue(process.env.GEMINI_MODEL);
  return raw || "gemini-3.5-flash-lite";
}

function getVoiceGeminiModelCandidates(): string[] {
  const ordered = [
    cleanEnvValue(process.env.VOICE_GEMINI_MODEL),
    cleanEnvValue(process.env.GEMINI_MODEL),
    "gemini-3.5-flash-lite",
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of ordered) {
    if (m && !seen.has(m)) {
      seen.add(m);
      out.push(m);
    }
  }
  return out;
}

function extractGeminiErrorDetails(err: any): {
  statusCode: number;
  reason: string;
  message: string;
  isAuthOrKeyError: boolean;
  isModelNotFound: boolean;
} {
  const statusCode = Number(err?.statusCode || err?.status || 0);
  let bodyMessage = "";
  let reason = "";

  const rawBody = typeof err?.body === "string" ? err.body : "";
  if (rawBody) {
    try {
      const parsed = JSON.parse(rawBody);
      const first = Array.isArray(parsed) ? parsed[0] : parsed;
      const errObj = first?.error || first;
      if (typeof errObj?.message === "string") bodyMessage = errObj.message;
      const details = Array.isArray(errObj?.details) ? errObj.details : [];
      for (const d of details) {
        if (typeof d?.reason === "string" && !reason) reason = d.reason;
      }
      if (!reason && typeof errObj?.code === "string") reason = errObj.code;
      if (!reason && typeof errObj?.status === "string") reason = errObj.status;
    } catch {
      bodyMessage = rawBody.slice(0, 220);
    }
  }

  const rawMsg = String(err?.message || "");
  const cleanMessage = bodyMessage || (rawMsg.includes("httpMeta") ? `Upstream AI request failed (HTTP ${statusCode || 400}).` : rawMsg) || "Failed to extract voice invoice fields.";
  const combined = `${reason} ${bodyMessage} ${rawMsg}`.toLowerCase();

  const isAuthOrKeyError =
    statusCode === 401 ||
    statusCode === 403 ||
    combined.includes("api_key_invalid") ||
    combined.includes("api key not valid") ||
    combined.includes("invalid api key") ||
    (statusCode === 400 && (combined.includes("api key") || rawMsg.includes("httpMeta")));

  const isModelNotFound =
    statusCode === 404 ||
    combined.includes("not_found") ||
    combined.includes("model") && combined.includes("not found");

  return { statusCode, reason, message: cleanMessage, isAuthOrKeyError, isModelNotFound };
}

function parseJsonObjectLenient(rawText: string): any {
  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error("Voice extraction returned invalid JSON.");
  }
}

function buildScreenLockedPrompt(
  transcript: string,
  mode: VoiceScreenMode,
  transactionType: VoiceAllowedSubType
): string {
  const partyLabel = mode === "sales" ? "Customer" : "Supplier";
  return `You are a fast, strict ERP Voice-to-Bill Slot Extractor (Plan N2: Active-Screen-Locked).
Active Screen: ${mode.toUpperCase()} (${transactionType}).
Spoken input may mix English with Hindi, Tamil, or Malayalam spice/produce trade words (e.g., elaichi -> cardamom, arisi -> rice, mulaku/mirchi -> chilly, vengayam/pyaz -> onion, urulai/aloo -> potato, manjal/haldi -> turmeric, jeeragam/jeera -> cumin, milagu/kali mirch -> black pepper, sukku -> dry ginger).

RULES:
1. Extract ONLY what was spoken for this ${mode.toUpperCase()} (${transactionType}) form.
2. If the user speaks a regional Hindi/Tamil/Malayalam spice or vegetable word and you know the standard English trade name, normalize rawName to the clear English trade name (keep brand/pack details if spoken). Otherwise keep the spoken product phrase verbatim.
3. Extract ${partyLabel} name into partyMention (null if not spoken).
4. Extract paymentType ("cash", "credit", "card", "transfer", or "unknown" if not mentioned).
5. For each item: rawName (product name without quantity), quantity (positive number, default 1 if unspecified), unitOrPacking (e.g. "kg", "10kg box", "25kg bag", "ctn", "tin", "nos", or null), spokenUnitPrice (only if explicitly spoken like "at 120" or "rate 45", else null), godownMention (only if spoken like "CGP", "CGD", else null), discount (number if spoken, else null).
6. If the user handles mid-sentence self-correction (e.g. "10 kg cardamom, no make it 15 kg"), output ONLY the corrected final quantity (15).
7. EXCLUSION GUARDRAIL: Stock Transfer (godown-to-godown transfer) and Spoilage/Damaged write-off are NOT supported by Voice Billing. Set unsupportedFeature = "stock_transfer" if asking to transfer between godowns, "spoilage" if logging spoilage/rotten waste, "other_module" if asking for unrelated HR/attendance/voucher screens, otherwise "none".
8. Never invent products, prices, or totals.

Transcript: "${transcript.trim()}"`;
}

/**
 * Single-call non-agentic JSON extraction via `@google/genai` Interactions API.
 * Automatically sanitizes env keys, falls back from an invalid/expired VOICE_GEMINI_API_KEY
 * to GEMINI_API_KEY, and falls back gracefully if strict response_format schema is rejected.
 */
export async function extractVoiceSlotsWithGemini(opts: {
  transcript: string;
  mode: VoiceScreenMode;
  transactionType: VoiceAllowedSubType;
}): Promise<VoiceExtractedSlots> {
  const apiKeys = getVoiceGeminiApiKeyCandidates();
  if (apiKeys.length === 0) {
    throw new Error("GEMINI_API_KEY / VOICE_GEMINI_API_KEY is not configured in the server environment.");
  }

  const models = getVoiceGeminiModelCandidates();
  const prompt = buildScreenLockedPrompt(opts.transcript, opts.mode, opts.transactionType);

  const callInteractions = async (apiKey: string, model: string, withSchema: boolean) => {
    const body: any = {
      model,
      store: false,
      input: [
        {
          type: "user_input",
          content: [
            {
              type: "text",
              text: withSchema
                ? prompt
                : `${prompt}\n\nReturn ONLY a strict JSON object with keys: partyMention, paymentType, supplierInvoiceNo, currency, notes, unsupportedFeature, items (array of {rawName, quantity, unitOrPacking, spokenUnitPrice, godownMention, discount}). No markdown fences.`,
            },
          ],
        },
      ],
    };
    if (withSchema) {
      body.response_format = {
        type: "text",
        mime_type: "application/json",
        schema: EXTRACTION_SCHEMA,
      };
    }

    // Fast tail-latency hedge: if the primary keep-alive connection stalls > 3.5s,
    // race a fresh client connection in parallel and abort the loser immediately.
    return await new Promise<any>((resolve, reject) => {
      let settled = false;
      let active = 1;
      let lastErr: any = null;
      const controllers: AbortController[] = [];

      const cleanup = () => {
        clearTimeout(hedgeTimer);
        clearTimeout(hardTimer);
      };

      const finishOk = (winIdx: number, res: any) => {
        if (settled) return;
        settled = true;
        cleanup();
        controllers.forEach((c, idx) => {
          if (idx !== winIdx) {
            try { c.abort(); } catch {}
          }
        });
        resolve(res);
      };

      const finishErr = (err: any) => {
        if (settled) return;
        settled = true;
        cleanup();
        controllers.forEach((c) => {
          try { c.abort(); } catch {}
        });
        reject(err);
      };

      const launch = (idx: number, freshClient: boolean) => {
        const ac = new AbortController();
        controllers[idx] = ac;
        const client = freshClient ? new GoogleGenAI({ apiKey }) : getSharedVoiceClient(apiKey);
        client.interactions
          .create(body, { signal: ac.signal } as any)
          .then((res: any) => {
            if (freshClient) sharedVoiceClients.set(apiKey, client);
            finishOk(idx, res);
          })
          .catch((err: any) => {
            if (settled || err?.name === "AbortError") return;
            const info = extractGeminiErrorDetails(err);
            // Fail fast on 4xx auth/schema/model errors — never wait for hedge timer
            if (info.isAuthOrKeyError || info.isModelNotFound || info.statusCode === 400) {
              finishErr(err);
              return;
            }
            lastErr = err;
            active -= 1;
            if (active <= 0) finishErr(lastErr);
          });
      };

      const hedgeTimer = setTimeout(() => {
        if (settled) return;
        active += 1;
        launch(1, true);
      }, 3500);

      const hardTimer = setTimeout(() => {
        finishErr(lastErr || new Error("Voice extraction timed out."));
      }, 20_000);

      launch(0, false);
    });
  };

  let interaction: any = null;
  let lastErrorMessage = "Failed to extract voice invoice fields.";

  outer: for (let kIdx = 0; kIdx < apiKeys.length; kIdx++) {
    const apiKey = apiKeys[kIdx];
    for (let mIdx = 0; mIdx < models.length; mIdx++) {
      const model = models[mIdx];
      try {
        interaction = await callInteractions(apiKey, model, true);
        preferredWorkingApiKey = apiKey;
        break outer;
      } catch (err: any) {
        const info = extractGeminiErrorDetails(err);
        lastErrorMessage = info.message;

        // If key is rejected (e.g. stale/quoted VOICE_GEMINI_API_KEY), skip straight to next candidate key (GEMINI_API_KEY)
        if (info.isAuthOrKeyError) {
          if (preferredWorkingApiKey === apiKey) preferredWorkingApiKey = null;
          if (kIdx + 1 < apiKeys.length) {
            console.warn(
              `[VoiceBilling] Key candidate #${kIdx + 1} rejected (${info.reason || info.statusCode}); falling back to next configured Gemini key.`
            );
          }
          break;
        }

        // If model is not found, try next candidate model
        if (info.isModelNotFound && mIdx + 1 < models.length) {
          console.warn(`[VoiceBilling] Model "${model}" unavailable; falling back to "${models[mIdx + 1]}".`);
          continue;
        }

        // If a non-auth 400 occurred with response_format schema, retry once without strict schema
        if (info.statusCode === 400) {
          try {
            interaction = await callInteractions(apiKey, model, false);
            preferredWorkingApiKey = apiKey;
            break outer;
          } catch (schemaFallbackErr: any) {
            const fbInfo = extractGeminiErrorDetails(schemaFallbackErr);
            lastErrorMessage = fbInfo.message;
            if (fbInfo.isAuthOrKeyError) {
              if (preferredWorkingApiKey === apiKey) preferredWorkingApiKey = null;
              break;
            }
          }
        }

        // Transient network / 5xx retry once on same key+model
        if (info.statusCode === 0 || info.statusCode >= 500 || info.statusCode === 429) {
          try {
            interaction = await callInteractions(apiKey, model, true);
            preferredWorkingApiKey = apiKey;
            break outer;
          } catch (retryErr: any) {
            lastErrorMessage = extractGeminiErrorDetails(retryErr).message;
          }
        }
      }
    }
  }

  if (!interaction) {
    throw new Error(lastErrorMessage);
  }

  const rawText =
    typeof interaction.output_text === "string" && interaction.output_text.trim()
      ? interaction.output_text.trim()
      : Array.isArray(interaction.steps)
        ? interaction.steps
            .filter((s: any) => s?.type === "model_output")
            .flatMap((s: any) => (Array.isArray(s.content) ? s.content : []))
            .filter((c: any) => c?.type === "text" && typeof c.text === "string")
            .map((c: any) => c.text)
            .join("")
            .trim()
        : "";

  if (!rawText) {
    throw new Error("Voice extraction returned an empty response.");
  }

  const parsed = parseJsonObjectLenient(rawText);
  const rawItems: any[] = Array.isArray(parsed.items) ? parsed.items : [];

  return {
    partyMention: parsed.partyMention ? String(parsed.partyMention).trim() : null,
    paymentType: ["cash", "credit", "card", "transfer"].includes(parsed.paymentType)
      ? parsed.paymentType
      : "unknown",
    supplierInvoiceNo: parsed.supplierInvoiceNo ? String(parsed.supplierInvoiceNo).trim() : null,
    currency: ["MVR", "USD", "INR"].includes(parsed.currency) ? parsed.currency : "unknown",
    notes: parsed.notes ? String(parsed.notes).trim() : null,
    unsupportedFeature: ["stock_transfer", "spoilage", "other_module"].includes(parsed.unsupportedFeature)
      ? parsed.unsupportedFeature
      : "none",
    items: rawItems
      .filter((i) => i && typeof i.rawName === "string" && i.rawName.trim().length > 0)
      .map((i) => ({
        rawName: String(i.rawName).trim(),
        quantity: Math.max(0.01, Number(i.quantity) || 1),
        unitOrPacking: i.unitOrPacking ? String(i.unitOrPacking).trim() : null,
        spokenUnitPrice:
          typeof i.spokenUnitPrice === "number" && i.spokenUnitPrice > 0 ? i.spokenUnitPrice : null,
        godownMention: i.godownMention ? String(i.godownMention).trim() : null,
        discount: typeof i.discount === "number" && i.discount > 0 ? i.discount : 0,
      })),
  };
}
