import fs from "fs";
import { Router } from "express";
import { Database } from "../db/index.js";
import {
  cleanupTempFile,
  invoiceUploadMiddleware,
  validateInvoiceFileMagicBytes,
} from "../services/invoiceReader/invoiceUpload.service.js";
import { extractTextFromPdfBuffer } from "../services/invoiceReader/pdfExtractor.service.js";
import { decodeBase64Images, runTesseractOcr } from "../services/invoiceReader/ocr.service.js";
import {
  extractInvoiceWithGemini,
  InvoiceAiExtractionError,
} from "../services/invoiceReader/invoiceAiExtractor.service.js";
import {
  matchProductsAgainstCatalogue,
  matchSupplierAgainstRegistry,
} from "../services/invoiceReader/productMatcher.service.js";
import { validateExtractedInvoice } from "../services/invoiceReader/invoiceValidator.service.js";
import { preparePurchaseCart } from "../services/invoiceReader/purchaseCartPrep.service.js";
import type {
  ExtractedInvoiceData,
  InvoiceExtractionResponse,
  MatchedInvoiceItem,
} from "../types/invoiceReader.types.js";

const router = Router();

function runSingleUpload(req: any, res: any): Promise<void> {
  return new Promise((resolve, reject) => {
    invoiceUploadMiddleware.single("file")(req, res, (err: any) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

class DatabaseUnavailableError extends Error {}

/**
 * Load catalogue, suppliers and purchase history from PostgreSQL only.
 * Browser-supplied lists are never trusted: if the database is down we fail instead of
 * silently validating against empty data (which would hide duplicate invoices).
 */
async function loadDbContext() {
  try {
    const [dbProducts, suppliers, entries] = await Promise.all([
      Database.getProducts(),
      Database.getSuppliers(),
      Database.getEntries(),
    ]);
    return { dbProducts, suppliers, entries };
  } catch (err: any) {
    console.error("[InvoiceReader] PostgreSQL unavailable:", err?.message || err);
    throw new DatabaseUnavailableError(
      "Database is unavailable, so the invoice cannot be validated safely. Please try again shortly."
    );
  }
}

// Simple in-memory rate limit for the expensive extract endpoint (OCR + Gemini).
const EXTRACT_WINDOW_MS = 60_000;
const EXTRACT_MAX_PER_WINDOW = 10;
const extractHits = new Map<string, number[]>();

function extractRateLimit(req: any, res: any, next: any) {
  const key = String(req.ip || req.socket?.remoteAddress || "unknown");
  const now = Date.now();
  const recent = (extractHits.get(key) || []).filter((t) => now - t < EXTRACT_WINDOW_MS);
  if (recent.length >= EXTRACT_MAX_PER_WINDOW) {
    const retryAfter = Math.ceil((EXTRACT_WINDOW_MS - (now - recent[0])) / 1000);
    res.set("Retry-After", String(retryAfter));
    return res.status(429).json({
      error: `Too many invoice uploads. Please wait ${retryAfter}s and try again.`,
      code: "RATE_LIMITED",
    });
  }
  recent.push(now);
  extractHits.set(key, recent);
  if (extractHits.size > 1000) {
    for (const [k, v] of extractHits) {
      if (v.every((t) => now - t >= EXTRACT_WINDOW_MS)) extractHits.delete(k);
    }
  }
  next();
}

/**
 * POST /api/ai/invoices/extract
 * Upload a supplier invoice PDF or image (JPG/JPEG/PNG), extract text / run OCR fallback,
 * parse structured JSON via Gemini AI, match against catalogue, validate totals & duplicates,
 * and return a prepared Purchase Cart payload.
 */
router.post("/extract", extractRateLimit, async (req, res) => {
  let tempFilePath: string | undefined;
  try {
    await runSingleUpload(req, res);
    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: "No invoice file uploaded. Please upload a PDF, JPG, or PNG file." });
    }
    tempFilePath = file.path;

    const fileBuffer = await fs.promises.readFile(tempFilePath);
    const detectedKind = validateInvoiceFileMagicBytes(fileBuffer, file.mimetype, file.originalname);

    let defaultGodown = "CGD";
    if (typeof req.body?.defaultGodown === "string" && req.body.defaultGodown.trim()) {
      defaultGodown = req.body.defaultGodown.trim();
    }

    let clientPageImages: Buffer[] = [];
    if (typeof req.body?.pageImages === "string" && req.body.pageImages.trim()) {
      try {
        clientPageImages = decodeBase64Images(JSON.parse(req.body.pageImages));
      } catch {
        clientPageImages = [];
      }
    }

    let pageCount = 1;
    let extractedText = "";
    let ocrUsed = false;
    let extractionMethod: InvoiceExtractionResponse["source"]["extractionMethod"] = "digital_pdf";
    let inlineMedia: { mimeType: string; dataBuffer: Buffer } | undefined;
    let extraImages: Array<{ mimeType: string; dataBuffer: Buffer }> = [];

    if (detectedKind === "pdf") {
      const pdfResult = await extractTextFromPdfBuffer(fileBuffer);
      pageCount = pdfResult.pageCount;
      extractedText = pdfResult.combinedText;

      if (pdfResult.isScanned) {
        ocrUsed = true;
        if (clientPageImages.length > 0) {
          const ocrRes = await runTesseractOcr(clientPageImages);
          if (ocrRes.text) {
            extractedText = ocrRes.text;
            extractionMethod = "ocr_pdf";
          }
          extraImages = clientPageImages.map((buf) => ({ mimeType: "image/png", dataBuffer: buf }));
        }
        // Always include PDF binary inline for Gemini multimodal vision on scanned PDFs
        inlineMedia = { mimeType: "application/pdf", dataBuffer: fileBuffer };
        if (!extractedText) {
          extractionMethod = "multimodal_ai";
        }
      } else {
        extractionMethod = "digital_pdf";
      }
    } else {
      const mime = detectedKind === "png" ? "image/png" : "image/jpeg";
      ocrUsed = true;
      const ocrRes = await runTesseractOcr([fileBuffer]);
      extractedText = ocrRes.text;
      extractionMethod = "ocr_image";
      inlineMedia = { mimeType: mime, dataBuffer: fileBuffer };
    }

    const extracted: ExtractedInvoiceData = await extractInvoiceWithGemini({
      fileName: file.originalname,
      extractedText,
      inlineMedia,
      extraImages,
    });

    const { dbProducts: catalogue, suppliers: mergedSuppliers, entries: mergedEntries } = await loadDbContext();
    const matchedSupplier = matchSupplierAgainstRegistry(
      extracted.header.supplierName,
      extracted.header.supplierGstin,
      mergedSuppliers
    );
    const matchedItems = matchProductsAgainstCatalogue(extracted.items, catalogue, defaultGodown, extracted.header.invoiceDate);
    const validation = validateExtractedInvoice({
      header: extracted.header,
      matchedItems,
      resolvedSupplierName: matchedSupplier.matchedSupplierName,
      existingEntries: mergedEntries,
    });
    const preparedCart = preparePurchaseCart({
      header: extracted.header,
      matchedSupplier,
      matchedItems,
      defaultGodown,
      sourceFileName: file.originalname,
    });

    const payload: InvoiceExtractionResponse = {
      status: "SUCCESS",
      source: {
        fileName: file.originalname,
        mimeType: file.mimetype,
        fileSize: file.size,
        pageCount,
        extractionMethod,
        ocrUsed,
      },
      extracted,
      matchedSupplier,
      matchedItems,
      validation,
      preparedCart,
    };

    return res.json(payload);
  } catch (err: any) {
    if (err?.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: "Invoice file is too large. Maximum allowed size is 15 MB." });
    }
    if (err instanceof DatabaseUnavailableError) {
      return res.status(503).json({ error: err.message, code: "DATABASE_UNAVAILABLE" });
    }
    if (err instanceof InvoiceAiExtractionError) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    console.error("[InvoiceReader] Extract error:", err);
    return res.status(400).json({ error: err?.message || "Failed to process uploaded invoice." });
  } finally {
    await cleanupTempFile(tempFilePath);
  }
});

/**
 * POST /api/ai/invoices/validate
 * Re-validate edited extracted invoice header & manually matched line items
 * against PostgreSQL suppliers and purchase history (duplicate invoice check).
 */
router.post("/validate", async (req, res) => {
  try {
    const { header, matchedItems, supplierId, defaultGodown, sourceFileName } = req.body || {};
    if (!header || !Array.isArray(matchedItems)) {
      return res.status(400).json({ error: "Missing header or matchedItems payload for validation." });
    }

    const { suppliers: mergedSuppliers, entries: mergedEntries } = await loadDbContext();

    let matchedSupplier = matchSupplierAgainstRegistry(
      header.supplierName || null,
      header.supplierGstin || null,
      mergedSuppliers
    );

    if (supplierId) {
      const explicitSupplier = mergedSuppliers.find((s) => s.id === supplierId);
      if (explicitSupplier) {
        matchedSupplier = {
          matchedSupplierId: explicitSupplier.id,
          matchedSupplierName: explicitSupplier.name,
          confidence: 100,
          matchMethod: "exact_name",
        };
      }
    }

    const typedItems: MatchedInvoiceItem[] = matchedItems;
    const validation = validateExtractedInvoice({
      header,
      matchedItems: typedItems,
      resolvedSupplierName: matchedSupplier.matchedSupplierName,
      existingEntries: mergedEntries,
    });
    const preparedCart = preparePurchaseCart({
      header,
      matchedSupplier,
      matchedItems: typedItems,
      defaultGodown: defaultGodown || "CGD",
      sourceFileName,
    });

    return res.json({
      matchedSupplier,
      validation,
      preparedCart,
    });
  } catch (err: any) {
    if (err instanceof DatabaseUnavailableError) {
      return res.status(503).json({ error: err.message, code: "DATABASE_UNAVAILABLE" });
    }
    console.error("[InvoiceReader] Validate error:", err);
    return res.status(500).json({ error: err?.message || "Invoice validation failed." });
  }
});

export default router;
