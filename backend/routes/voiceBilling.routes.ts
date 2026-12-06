import { Router } from "express";
import multer from "multer";
import { getActiveCompanyId } from "../db/index.js";
import {
  getSarvamApiKey,
  getSarvamModel,
  transcribeAudioWithSarvam,
} from "../services/voiceBilling/sarvamStt.service.js";
import {
  extractVoiceSlotsWithGemini,
  getVoiceGeminiApiKey,
  getVoiceGeminiModel,
} from "../services/voiceBilling/voiceExtractor.service.js";
import { resolveVoiceSlotsAgainstDatabase } from "../services/voiceBilling/voiceResolver.service.js";
import type {
  VoiceAllowedSubType,
  VoiceScreenMode,
} from "../services/voiceBilling/voiceBilling.types.js";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const ALLOWED_SALES_SUBTYPES = new Set<VoiceAllowedSubType>([
  "quotation",
  "billing",
  "delivery_note",
  "credit_note",
]);

const ALLOWED_PURCHASE_SUBTYPES = new Set<VoiceAllowedSubType>([
  "purchase_order",
  "grn",
  "billing",
  "debit_note",
]);

router.get("/status", (_req, res) => {
  res.json({
    plan: "N2_SCREEN_LOCKED",
    sttProvider: "Sarvam AI",
    sttModel: getSarvamModel(),
    sttConfigured: Boolean(getSarvamApiKey()),
    llmProvider: "Google Gemini",
    llmModel: getVoiceGeminiModel(),
    llmConfigured: Boolean(getVoiceGeminiApiKey()),
  });
});

router.post("/transcribe", upload.single("file"), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
      return res.status(400).json({ error: "Audio file is required." });
    }

    const companyId = getActiveCompanyId();
    const languageCode =
      typeof req.body?.languageCode === "string" && req.body.languageCode.trim()
        ? req.body.languageCode.trim()
        : "en-IN";
    const result = await transcribeAudioWithSarvam({
      audioBuffer: req.file.buffer,
      mimeType: req.file.mimetype || "audio/wav",
      fileName: req.file.originalname || "voice_order.wav",
      companyId,
      languageCode,
    });

    res.json({
      status: "SUCCESS",
      ...result,
    });
  } catch (error: any) {
    res.status(502).json({
      status: "ERROR",
      error: error?.message || "Failed to transcribe voice audio.",
    });
  }
});

router.post("/extract", async (req, res) => {
  const startTime = Date.now();
  try {
    const {
      transcript,
      mode,
      transactionType,
      fallbackCatalog,
    }: {
      transcript?: string;
      mode?: VoiceScreenMode;
      transactionType?: string;
      fallbackCatalog?: {
        products?: any[];
        customers?: any[];
        suppliers?: any[];
        godowns?: string[];
      };
    } = req.body || {};

    if (!transcript || !String(transcript).trim()) {
      return res.status(400).json({ error: "Spoken transcript cannot be empty." });
    }

    if (mode !== "sales" && mode !== "purchase") {
      return res.status(400).json({
        error: "Voice Billing is restricted to Sales Cockpit and Purchase Management.",
      });
    }

    if (transactionType === "stock_transfer" || transactionType === "spoilage") {
      return res.status(400).json({
        error: "Stock Transfer and Spoilage Entry are excluded from Voice Billing.",
      });
    }

    const validSubType: VoiceAllowedSubType =
      mode === "sales"
        ? ALLOWED_SALES_SUBTYPES.has(transactionType as VoiceAllowedSubType)
          ? (transactionType as VoiceAllowedSubType)
          : "billing"
        : ALLOWED_PURCHASE_SUBTYPES.has(transactionType as VoiceAllowedSubType)
          ? (transactionType as VoiceAllowedSubType)
          : "billing";

    const extracted = await extractVoiceSlotsWithGemini({
      transcript: String(transcript).trim(),
      mode,
      transactionType: validSubType,
    });

    const draft = await resolveVoiceSlotsAgainstDatabase({
      extracted,
      transcript: String(transcript).trim(),
      mode,
      transactionType: validSubType,
      processingStartMs: startTime,
      fallbackCatalog,
    });

    res.json({
      status: "SUCCESS",
      draft,
    });
  } catch (error: any) {
    res.status(502).json({
      status: "ERROR",
      error: error?.message || "Failed to extract voice invoice fields.",
    });
  }
});

export default router;
