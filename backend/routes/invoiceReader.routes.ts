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

function mergeById(dbList: any[], clientList: any[]): any[] {
  const byId = new Map<string, any>();
  for (const item of dbList) {
    if (item && item.id) byId.set(item.id, item);
  }
  for (const item of clientList) {
    if (item && item.id && !byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values());
}

async function safeLoadDbContext(fallback: {
  products?: any[];
  suppliers?: any[];
  entries?: any[];
}) {
  try {
    const [dbProducts, suppliers, entries] = await Promise.all([
      Database.getProducts(),
      Database.getSuppliers(),
      Database.getEntries(),
    ]);
    return { dbProducts, suppliers, entries };
  } catch (err: any) {
    console.warn("[InvoiceReader] PostgreSQL unavailable, using request context:", err?.message || err);
    return {
      dbProducts: fallback.products || [],
      suppliers: fallback.suppliers || [],
      entries: fallback.entries || [],
    };
  }
}

/**
 * POST /api/ai/invoices/extract
 * Upload a supplier invoice PDF or image (JPG/JPEG/PNG), extract text / run OCR fallback,
 * parse structured JSON via Gemini AI, match against catalogue, validate totals & duplicates,
 * and return a prepared Purchase Cart payload.
 */
router.post("/extract", async (req, res) => {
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

    let clientProducts: any[] = [];
    if (typeof req.body?.catalogueProducts === "string" && req.body.catalogueProducts.trim()) {
      try {
        const parsed = JSON.parse(req.body.catalogueProducts);
        if (Array.isArray(parsed)) clientProducts = parsed;
      } catch {
        clientProducts = [];
      }
    }

    let clientSuppliers: any[] = [];
    if (typeof req.body?.suppliersContext === "string" && req.body.suppliersContext.trim()) {
      try {
        const parsed = JSON.parse(req.body.suppliersContext);
        if (Array.isArray(parsed)) clientSuppliers = parsed;
      } catch {
        clientSuppliers = [];
      }
    }

    let clientEntries: any[] = [];
    if (typeof req.body?.entriesContext === "string" && req.body.entriesContext.trim()) {
      try {
        const parsed = JSON.parse(req.body.entriesContext);
        if (Array.isArray(parsed)) clientEntries = parsed;
      } catch {
        clientEntries = [];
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

    const { dbProducts, suppliers, entries } = await safeLoadDbContext({
      products: clientProducts,
      suppliers: clientSuppliers,
      entries: clientEntries,
    });

    const catalogue = mergeById(dbProducts, clientProducts);
    const mergedSuppliers = mergeById(suppliers, clientSuppliers);
    const mergedEntries = mergeById(entries, clientEntries);
    const matchedSupplier = matchSupplierAgainstRegistry(
      extracted.header.supplierName,
      extracted.header.supplierGstin,
      mergedSuppliers
    );
    const matchedItems = matchProductsAgainstCatalogue(extracted.items, catalogue, defaultGodown);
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
    const { header, matchedItems, supplierId, defaultGodown, sourceFileName, suppliersContext, entriesContext } = req.body || {};
    if (!header || !Array.isArray(matchedItems)) {
      return res.status(400).json({ error: "Missing header or matchedItems payload for validation." });
    }

    const { suppliers, entries } = await safeLoadDbContext({
      suppliers: Array.isArray(suppliersContext) ? suppliersContext : [],
      entries: Array.isArray(entriesContext) ? entriesContext : [],
    });

    const mergedSuppliers = mergeById(suppliers, Array.isArray(suppliersContext) ? suppliersContext : []);
    const mergedEntries = mergeById(entries, Array.isArray(entriesContext) ? entriesContext : []);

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
    console.error("[InvoiceReader] Validate error:", err);
    return res.status(500).json({ error: err?.message || "Invoice validation failed." });
  }
});

export default router;
