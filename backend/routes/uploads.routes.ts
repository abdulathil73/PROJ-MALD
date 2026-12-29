import { Router, type Request, type Response } from "express";
import express from "express";
import multer from "multer";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isViberConfigured, sendViberFile } from "../services/messagingChannels.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Delivery / goods-receipt photos live on disk (not in the database). Override with UPLOAD_DIR. */
const UPLOAD_ROOT = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.resolve(__dirname, "..", "uploads");
const DELIVERY_DIR = path.join(UPLOAD_ROOT, "delivery");
const VIBER_PDF_DIR = path.join(UPLOAD_ROOT, "viber-pdfs");
fs.mkdirSync(DELIVERY_DIR, { recursive: true });
fs.mkdirSync(VIBER_PDF_DIR, { recursive: true });

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const VIBER_PDF_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const FILE_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });
const uploadPdf = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PDF_BYTES, files: 1 } });

/** Identify the real image type from the file's first bytes (the client's mime type is not trusted). */
function detectImageExt(b: Buffer): "jpg" | "png" | "webp" | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

/** Verify the uploaded bytes begin with the PDF magic header (%PDF-). */
function isValidPdfBuffer(b: Buffer): boolean {
  return b.length >= 5 && b.subarray(0, 5).equals(Buffer.from("%PDF-", "ascii"));
}

/** Sanitize an optional invoice/notice filename prefix for clean shareable URLs. */
function sanitizePdfBaseName(raw?: string): string {
  const cleaned = String(raw || "Invoice")
    .replace(/\.pdf$/i, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return cleaned || "Invoice";
}

/** Opportunistically prune shared Viber PDFs older than 30 days to keep disk usage bounded. */
function pruneExpiredViberPdfs(): void {
  try {
    const now = Date.now();
    for (const entry of fs.readdirSync(VIBER_PDF_DIR)) {
      const fullPath = path.join(VIBER_PDF_DIR, entry);
      const st = fs.statSync(fullPath);
      if (st.isFile() && now - st.mtimeMs > VIBER_PDF_TTL_MS) {
        fs.rmSync(fullPath, { force: true });
      }
    }
  } catch {
    // Non-fatal background housekeeping
  }
}

const router = Router();

/** Photos are shown inline in the app; nosniff stops a file being treated as anything but an image. */
router.use(
  "/delivery",
  express.static(DELIVERY_DIR, {
    index: false,
    dotfiles: "deny",
    maxAge: "7d",
    setHeaders: (res) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    },
  })
);

/** Shared invoice/notice PDFs opened by customers straight from Viber chat links. */
router.use(
  "/viber-pdfs",
  express.static(VIBER_PDF_DIR, {
    index: false,
    dotfiles: "deny",
    maxAge: "7d",
    setHeaders: (res, filePath) => {
      const base = path.basename(filePath).replace(/^[a-f0-9]{24}_/, "");
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${base}"`);
      res.setHeader("X-Content-Type-Options", "nosniff");
    },
  })
);

/** Helper to validate & persist a Viber PDF buffer to disk and return its shareable metadata. */
function storeViberPdfBuffer(buffer: Buffer, rawFileName?: string): { url: string; fileName: string; size: number } {
  const safeBase = sanitizePdfBaseName(rawFileName);
  const token = crypto.randomBytes(12).toString("hex");
  const storedName = `${token}_${safeBase}.pdf`;
  fs.mkdirSync(VIBER_PDF_DIR, { recursive: true });
  fs.writeFileSync(path.join(VIBER_PDF_DIR, storedName), buffer);
  pruneExpiredViberPdfs();
  return {
    url: `/api/uploads/viber-pdfs/${storedName}`,
    fileName: `${safeBase}.pdf`,
    size: buffer.length,
  };
}

/** Decode a raw or data-URL base64 PDF payload into a validated Buffer. */
function decodeBase64Pdf(raw?: unknown): Buffer | null {
  const str = String(raw || "").trim();
  if (!str) return null;
  const cleaned = str.replace(/^data:application\/pdf(?:;[^,]*)?,/i, "").replace(/\s+/g, "");
  if (!cleaned) return null;
  const buf = Buffer.from(cleaned, "base64");
  if (!buf.length || buf.length > MAX_PDF_BYTES || !isValidPdfBuffer(buf)) return null;
  return buf;
}

/** POST /api/uploads/viber-pdf  (multipart field "pdf") -> { url, fileName, size } */
router.post("/viber-pdf", (req: Request, res: Response) => {
  uploadPdf.single("pdf")(req, res, (err: any) => {
    if (err) {
      const tooBig = err?.code === "LIMIT_FILE_SIZE";
      return res.status(tooBig ? 413 : 400).json({ error: tooBig ? "PDF is too large (max 10 MB)." : err.message || "PDF upload failed." });
    }
    const file = req.file;
    if (!file) return res.status(400).json({ error: "No PDF uploaded." });
    if (!isValidPdfBuffer(file.buffer)) {
      return res.status(400).json({ error: "Only valid PDF files are allowed." });
    }
    try {
      const stored = storeViberPdfBuffer(file.buffer, (req.body as any)?.fileName || file.originalname);
      return res.status(201).json(stored);
    } catch (e: any) {
      console.error("[UPLOAD] viber-pdf write failed:", e.message);
      return res.status(500).json({ error: "Could not save the PDF on the server." });
    }
  });
});

/** POST /api/uploads/viber-pdf-base64  ({ pdfBase64, fileName }) -> { url, fileName, size } */
router.post("/viber-pdf-base64", (req: Request, res: Response) => {
  const buf = decodeBase64Pdf(req.body?.pdfBase64);
  if (!buf) {
    return res.status(400).json({ error: "Only valid base64 PDF files (up to 10 MB) are allowed." });
  }
  try {
    const stored = storeViberPdfBuffer(buf, req.body?.fileName);
    return res.status(201).json(stored);
  } catch (e: any) {
    console.error("[UPLOAD] viber-pdf-base64 write failed:", e.message);
    return res.status(500).json({ error: "Could not save the PDF on the server." });
  }
});

/**
 * POST /api/uploads/viber-send-pdf
 * Stores the invoice PDF and, when Viber Business / Bot API credentials are configured on the server,
 * dispatches the actual PDF file attachment directly to the customer's Viber in 1 click.
 */
router.post("/viber-send-pdf", async (req: Request, res: Response) => {
  const buf = decodeBase64Pdf(req.body?.pdfBase64);
  if (!buf) {
    return res.status(400).json({ error: "Only valid PDF payloads (up to 10 MB) are allowed." });
  }
  let stored: { url: string; fileName: string; size: number };
  try {
    stored = storeViberPdfBuffer(buf, req.body?.fileName);
  } catch (e: any) {
    console.error("[UPLOAD] viber-send-pdf write failed:", e.message);
    return res.status(500).json({ error: "Could not save the PDF on the server." });
  }

  const forwardedProto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.get("host") || "").trim();
  const originFromReq = host ? `${forwardedProto}://${host}` : "";
  const explicitOrigin = String(req.body?.origin || "").trim().replace(/\/+$/, "");
  const origin = /^https?:\/\//i.test(explicitOrigin) ? explicitOrigin : originFromReq;
  const publicPdfUrl = origin ? `${origin}${stored.url}` : stored.url;

  if (!isViberConfigured()) {
    return res.status(201).json({
      ...stored,
      publicUrl: publicPdfUrl,
      sentViaApi: false,
      detail: "PDF hosted for direct 1-click Viber sharing.",
    });
  }

  const delivery = await sendViberFile(
    { phone: req.body?.phone, viberId: req.body?.viberId },
    publicPdfUrl,
    stored.fileName,
    stored.size,
    typeof req.body?.caption === "string" ? req.body.caption : undefined
  );
  return res.status(201).json({
    ...stored,
    publicUrl: publicPdfUrl,
    sentViaApi: delivery.ok,
    detail: delivery.detail,
  });
});

/** POST /api/uploads/delivery  (multipart field "photo") -> { url } */
router.post("/delivery", (req: Request, res: Response) => {
  upload.single("photo")(req, res, (err: any) => {
    if (err) {
      const tooBig = err?.code === "LIMIT_FILE_SIZE";
      return res.status(tooBig ? 413 : 400).json({ error: tooBig ? "Photo is too large (max 8 MB)." : err.message || "Upload failed." });
    }
    const file = req.file;
    if (!file) return res.status(400).json({ error: "No photo uploaded." });
    const ext = detectImageExt(file.buffer);
    if (!ext) return res.status(400).json({ error: "Only JPG, PNG or WEBP photos are allowed." });
    const name = `${crypto.randomBytes(16).toString("hex")}.${ext}`;
    try {
      fs.writeFileSync(path.join(DELIVERY_DIR, name), file.buffer);
    } catch (e: any) {
      console.error("[UPLOAD] write failed:", e.message);
      return res.status(500).json({ error: "Could not save the photo on the server." });
    }
    res.status(201).json({ url: `/api/uploads/delivery/${name}` });
  });
});

/** DELETE /api/uploads/delivery/:file  (name is validated, so no path tricks) */
router.delete("/delivery/:file", (req, res) => {
  const file = String(req.params.file || "");
  if (!FILE_RE.test(file)) return res.status(400).json({ error: "Invalid file name." });
  fs.rm(path.join(DELIVERY_DIR, file), { force: true }, (e) => {
    if (e) return res.status(500).json({ error: e.message });
    res.json({ success: true });
  });
});

export default router;
