import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createWorker } from "tesseract.js";

const TESSERACT_CACHE_DIR = path.join(os.tmpdir(), "proj-mald-tesseract");

export interface OcrResult {
  text: string;
  confidence: number;
  pagesProcessed: number;
}

/**
 * Run Tesseract OCR on one or more image buffers (JPG/PNG or rendered PDF page PNGs).
 * Registers a safe worker errorHandler so corrupted images never crash the Node process,
 * caches traineddata in the OS temp folder instead of the repo root,
 * and always terminates the worker in a finally block.
 */
export async function runTesseractOcr(imageBuffers: Buffer[]): Promise<OcrResult> {
  const validBuffers = (imageBuffers || []).filter((b) => Buffer.isBuffer(b) && b.length > 0);
  if (validBuffers.length === 0) {
    return { text: "", confidence: 0, pagesProcessed: 0 };
  }

  fs.mkdirSync(TESSERACT_CACHE_DIR, { recursive: true });

  let workerError: string | null = null;
  const worker = await createWorker("eng", 1, {
    cachePath: TESSERACT_CACHE_DIR,
    errorHandler: (err: any) => {
      workerError = String(err?.message || err || "OCR worker error");
    },
  });

  const pageTexts: string[] = [];
  let confidenceSum = 0;

  try {
    for (let i = 0; i < validBuffers.length; i++) {
      try {
        const result = await worker.recognize(validBuffers[i]);
        const text = (result?.data?.text || "").trim();
        const conf = Number(result?.data?.confidence || 0);
        if (text) {
          pageTexts.push(validBuffers.length > 1 ? `--- PAGE ${i + 1} ---\n${text}` : text);
        }
        confidenceSum += conf;
      } catch (err: any) {
        throw new Error(
          `OCR failed to read uploaded image: ${err?.message || workerError || "corrupted or unsupported image data"}`
        );
      }
    }
  } finally {
    await worker.terminate().catch(() => {});
  }

  return {
    text: pageTexts.join("\n\n").trim(),
    confidence: validBuffers.length > 0 ? Math.round(confidenceSum / validBuffers.length) : 0,
    pagesProcessed: validBuffers.length,
  };
}

/** Decode base64/data-URI page images sent by the frontend for scanned PDFs. */
export function decodeBase64Images(pageImages?: unknown): Buffer[] {
  if (!Array.isArray(pageImages)) return [];
  const buffers: Buffer[] = [];
  for (const raw of pageImages.slice(0, 20)) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const cleaned = raw.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
    const buf = Buffer.from(cleaned, "base64");
    if (buf.length > 0 && buf.length <= 10 * 1024 * 1024) {
      buffers.push(buf);
    }
  }
  return buffers;
}
