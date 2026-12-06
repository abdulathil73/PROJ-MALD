import { GoogleGenAI } from "@google/genai";
import type {
  VoiceAllowedSubType,
  VoiceExtractedSlots,
  VoiceScreenMode,
} from "./voiceBilling.types.js";

const EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    partyMention: { type: "string", nullable: true },
    paymentType: {
      type: "string",
      enum: ["cash", "credit", "card", "transfer", "unknown"],
    },
    supplierInvoiceNo: { type: "string", nullable: true },
    currency: {
      type: "string",
      enum: ["MVR", "USD", "INR", "unknown"],
    },
    notes: { type: "string", nullable: true },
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
          unitOrPacking: { type: "string", nullable: true },
          spokenUnitPrice: { type: "number", nullable: true },
          godownMention: { type: "string", nullable: true },
          discount: { type: "number", nullable: true },
        },
        required: ["rawName", "quantity"],
      },
    },
  },
  required: ["paymentType", "currency", "unsupportedFeature", "items"],
};

export function getVoiceGeminiApiKey(): string {
  return (process.env.VOICE_GEMINI_API_KEY || process.env.GEMINI_API_KEY || "").trim();
}

export function getVoiceGeminiModel(): string {
  return (process.env.VOICE_GEMINI_MODEL || "gemini-3.5-flash-lite").trim() || "gemini-3.5-flash-lite";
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
 * Single-call non-agentic JSON extraction via `gemini-3.5-flash-lite` (`@google/genai`).
 */
export async function extractVoiceSlotsWithGemini(opts: {
  transcript: string;
  mode: VoiceScreenMode;
  transactionType: VoiceAllowedSubType;
}): Promise<VoiceExtractedSlots> {
  const apiKey = getVoiceGeminiApiKey();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY / VOICE_GEMINI_API_KEY is not configured in .env.");
  }

  const model = getVoiceGeminiModel();
  const prompt = buildScreenLockedPrompt(opts.transcript, opts.mode, opts.transactionType);

  const callOnce = async () => {
    const client = new GoogleGenAI({ apiKey });
    return await client.interactions.create({
      model,
      store: false,
      input: [{ type: "user_input", content: [{ type: "text", text: prompt }] }],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: EXTRACTION_SCHEMA,
      },
    } as any);
  };

  let interaction: any;
  try {
    interaction = await callOnce();
  } catch {
    interaction = await callOnce();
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
    throw new Error("Gemini 3.5 Flash-Lite returned an empty response.");
  }

  const parsed = JSON.parse(rawText);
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
