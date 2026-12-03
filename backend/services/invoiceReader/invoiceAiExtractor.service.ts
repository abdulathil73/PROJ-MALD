import dotenv from "dotenv";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { validateAndNormalizeInvoiceJson } from "./invoiceJsonValidator.service.js";
import type { ExtractedInvoiceData } from "../../types/invoiceReader.types.js";

dotenv.config();

const GEMINI_TIMEOUT_MS = 45_000;
/** Hard cap for one extraction across all models and retries. */
const GEMINI_TOTAL_BUDGET_MS = 75_000;
/** Gemini rejects inline request bodies above ~20 MB; base64 adds ~33%, so stay below this raw size. */
const MAX_INLINE_RAW_BYTES = 13 * 1024 * 1024;
/** Models that returned 404 once are skipped for the rest of this process. */
const unavailableModels = new Set<string>();

const EXTRACTION_SYSTEM_PROMPT = `You are a high-precision Supplier Invoice Data Extraction Engine for a wholesale trading ERP.
Extract structured invoice data from the provided supplier invoice document (which may be digital text, OCR text, scanned PDF, or invoice image).

CRITICAL RULES:
1. Support any supplier invoice layout (Indian GST invoices, international import/export invoices, multi-page invoices).
2. Extract EVERY product line item across ALL pages. Do NOT skip lines or summarize.
3. Do NOT invent, guess, or hallucinate missing values. If a field is unavailable or unreadable, return null for that field.
4. Preserve the original extracted numeric and text values verbatim (do NOT alter totals or force numbers to reconcile).
5. Ignore page headers/footers, bank account details, terms & conditions, and signature blocks when extracting line items.
6. Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary):

{
  "header": {
    "invoiceNumber": "string or null",
    "invoiceDate": "YYYY-MM-DD or original date string or null",
    "supplierName": "string or null",
    "supplierGstin": "string or null",
    "customerName": "string or null",
    "customerGstin": "string or null",
    "billingAddress": "string or null",
    "shippingAddress": "string or null",
    "currency": "INR | USD | MVR | EUR | AED or null",
    "subtotal": number or null,
    "cgst": number or null,
    "sgst": number or null,
    "igst": number or null,
    "discount": number or null,
    "additionalCharges": number or null,
    "grandTotal": number or null
  },
  "items": [
    {
      "productName": "string or null",
      "sku": "string or null",
      "hsnCode": "string or null",
      "quantity": number or null,
      "unit": "string or null",
      "unitPrice": number or null,
      "discount": number or null,
      "gstPercent": number or null,
      "gstAmount": number or null,
      "lineTotal": number or null
    }
  ]
}`;

export class InvoiceAiExtractionError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 502, code = "AI_EXTRACTION_FAILED") {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface ExtractInvoiceWithGeminiInput {
  fileName: string;
  extractedText: string;
  inlineMedia?: {
    mimeType: string;
    dataBuffer: Buffer;
  };
  extraImages?: Array<{
    mimeType: string;
    dataBuffer: Buffer;
  }>;
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new InvoiceAiExtractionError("Gemini AI extraction timed out. Please try again.", 504, "AI_TIMEOUT"));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Call Gemini API (text and/or multimodal PDF/image) to extract structured supplier invoice JSON.
 * Never returns fake or hardcoded fallback invoice data.
 */
export async function extractInvoiceWithGemini(
  input: ExtractInvoiceWithGeminiInput
): Promise<ExtractedInvoiceData> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new InvoiceAiExtractionError(
      "GEMINI_API_KEY is not configured in the backend environment (.env).",
      503,
      "GEMINI_API_KEY_MISSING"
    );
  }

  const inlineBytes =
    (input.inlineMedia?.dataBuffer.length || 0) +
    (input.extraImages || []).slice(0, 10).reduce((sum, img) => sum + img.dataBuffer.length, 0);
  if (inlineBytes > MAX_INLINE_RAW_BYTES) {
    throw new InvoiceAiExtractionError(
      `Invoice is too large for AI reading (${(inlineBytes / 1024 / 1024).toFixed(1)} MB of page data, limit ${(MAX_INLINE_RAW_BYTES / 1024 / 1024).toFixed(0)} MB). Please upload a smaller or lower-resolution file.`,
      413,
      "AI_PAYLOAD_TOO_LARGE"
    );
  }

  const startedAt = Date.now();
  const genAI = new GoogleGenerativeAI(apiKey);
  const allModels = [
    process.env.GEMINI_MODEL?.trim(),
    "gemini-3.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-3.5-flash",
    "gemini-flash-latest",
    "gemini-2.5-flash",
  ].filter((m, idx, arr): m is string => Boolean(m) && arr.indexOf(m) === idx);
  // Skip models already known to be unavailable, but never end up with an empty list.
  const usableModels = allModels.filter((m) => !unavailableModels.has(m));
  const candidateModels = usableModels.length > 0 ? usableModels : allModels;

  const parts: any[] = [
    `${EXTRACTION_SYSTEM_PROMPT}\n\nSource File Name: "${input.fileName}"`,
  ];

  if (input.extractedText && input.extractedText.trim().length > 0) {
    parts.push(`EXTRACTED DOCUMENT TEXT:\n"""\n${input.extractedText.slice(0, 60_000)}\n"""`);
  }

  if (input.inlineMedia && input.inlineMedia.dataBuffer.length > 0) {
    parts.push({
      inlineData: {
        mimeType: input.inlineMedia.mimeType,
        data: input.inlineMedia.dataBuffer.toString("base64"),
      },
    });
  }

  if (input.extraImages && input.extraImages.length > 0) {
    for (const img of input.extraImages.slice(0, 10)) {
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: img.dataBuffer.toString("base64"),
        },
      });
    }
  }

  let rawResponseText = "";
  let lastError: any = null;
  let lastTransientMsg: string | null = null;

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
    const modelName = candidateModels[mIdx];
    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const remainingMs = GEMINI_TOTAL_BUDGET_MS - (Date.now() - startedAt);
      if (remainingMs < 5_000) {
        throw new InvoiceAiExtractionError(
          lastTransientMsg
            ? `Gemini AI is busy and did not answer in time. Please retry in a moment. (${lastTransientMsg})`
            : "Gemini AI extraction timed out. Please try again.",
          504,
          "AI_TIMEOUT"
        );
      }
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1,
          },
        });
        const response = await runWithTimeout(
          model.generateContent(parts),
          Math.min(GEMINI_TIMEOUT_MS, remainingMs)
        );
        rawResponseText = response.response.text();
        lastError = null;
        lastTransientMsg = null;
        break;
      } catch (err: any) {
        if (err instanceof InvoiceAiExtractionError) throw err;
        const msg = String(err?.message || err || "Unknown Gemini API error");
        const status = Number(err?.status || err?.statusCode || 0);
        if (status === 429 || /rate limit|quota|resource_exhausted/i.test(msg)) {
          throw new InvoiceAiExtractionError(
            "Gemini API rate limit or quota exceeded. Please wait a moment and retry.",
            429,
            "AI_RATE_LIMITED"
          );
        }
        lastError = err;

        const isNotFound =
          status === 404 || /404 Not Found|no longer available|not found for API version/i.test(msg);
        if (isNotFound) {
          unavailableModels.add(modelName);
          break;
        }

        const isTransient =
          status === 503 ||
          status === 500 ||
          status === 502 ||
          status === 504 ||
          /503|service unavailable|high demand|overloaded|temporarily unavailable|internal error/i.test(msg);

        if (isTransient) {
          lastTransientMsg = msg;
          if (attempt < maxAttempts) {
            await sleep(1200 * attempt);
            continue;
          }
          break;
        }

        throw new InvoiceAiExtractionError(`Gemini AI request failed: ${msg}`, 502, "AI_REQUEST_ERROR");
      }
    }

    if (rawResponseText) {
      break;
    }

    if (mIdx === candidateModels.length - 1 && lastTransientMsg) {
      throw new InvoiceAiExtractionError(
        `Gemini AI service is temporarily experiencing high demand. Please retry in a moment. (${lastTransientMsg})`,
        503,
        "AI_SERVICE_UNAVAILABLE"
      );
    }
  }

  if (lastError) {
    const msg = String(lastError?.message || lastError || "Unknown Gemini API error");
    throw new InvoiceAiExtractionError(`Gemini AI request failed: ${msg}`, 502, "AI_REQUEST_ERROR");
  }

  const jsonMatch = rawResponseText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new InvoiceAiExtractionError(
      "Gemini AI returned an unreadable non-JSON response for this document.",
      422,
      "AI_INVALID_JSON"
    );
  }

  let parsedRaw: any;
  try {
    parsedRaw = JSON.parse(jsonMatch[0]);
  } catch {
    throw new InvoiceAiExtractionError(
      "Gemini AI returned malformed JSON. Please re-upload a clearer invoice.",
      422,
      "AI_MALFORMED_JSON"
    );
  }

  try {
    return validateAndNormalizeInvoiceJson(parsedRaw);
  } catch (valErr: any) {
    throw new InvoiceAiExtractionError(
      valErr?.message || "Extracted invoice JSON failed validation.",
      422,
      "AI_VALIDATION_ERROR"
    );
  }
}
