import { Router, type Request, type Response } from "express";
import express from "express";
import multer from "multer";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
const VIBER_PDF_TTL_MS = 30 * 24 * 60 * 60 * 1000;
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
    setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff"),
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

/** POST /api/uploads/viber-pdf  (multipart field "pdf") -> { url, fileName } */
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
    const safeBase = sanitizePdfBaseName((req.body as any)?.fileName || file.originalname);
    const token = crypto.randomBytes(12).toString("hex");
    const storedName = `${token}_${safeBase}.pdf`;
    try {
      fs.writeFileSync(path.join(VIBER_PDF_DIR, storedName), file.buffer);
      pruneExpiredViberPdfs();
    } catch (e: any) {
      console.error("[UPLOAD] viber-pdf write failed:", e.message);
      return res.status(500).json({ error: "Could not save the PDF on the server." });
    }
    res.status(201).json({
      url: `/api/uploads/viber-pdfs/${storedName}`,
      fileName: `${safeBase}.pdf`,
    });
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
