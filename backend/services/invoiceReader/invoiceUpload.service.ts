import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import multer from "multer";

export const MAX_INVOICE_FILE_SIZE = 15 * 1024 * 1024; // 15 MB
export const ALLOWED_EXTENSIONS = new Set([".pdf", ".jpg", ".jpeg", ".png"]);
export const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
]);

const UPLOAD_TMP_DIR = path.join(os.tmpdir(), "proj-mald-invoice-uploads");

function ensureTempDir() {
  if (!fs.existsSync(UPLOAD_TMP_DIR)) {
    fs.mkdirSync(UPLOAD_TMP_DIR, { recursive: true });
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureTempDir();
    cb(null, UPLOAD_TMP_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : "";
    const token = crypto.randomBytes(12).toString("hex");
    cb(null, `inv-${Date.now()}-${token}${safeExt}`);
  },
});

export const invoiceUploadMiddleware = multer({
  storage,
  limits: {
    fileSize: MAX_INVOICE_FILE_SIZE,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = (file.mimetype || "").toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(mime)) {
      cb(new Error("Unsupported file type. Only PDF, JPG, JPEG, and PNG invoices are allowed."));
      return;
    }
    cb(null, true);
  },
});

export type DetectedInvoiceKind = "pdf" | "jpeg" | "png";

/** Verify file buffer matches PDF, JPEG, or PNG magic bytes to block spoofed uploads. */
export function validateInvoiceFileMagicBytes(
  buffer: Buffer,
  declaredMime: string,
  originalName: string
): DetectedInvoiceKind {
  if (!buffer || buffer.length < 8) {
    throw new Error("Uploaded file is empty or corrupted.");
  }

  const ext = path.extname(originalName || "").toLowerCase();
  const mime = (declaredMime || "").toLowerCase();

  // Check PDF magic header (%PDF- possibly after leading whitespace/BOM)
  const headAscii = buffer.subarray(0, 1024).toString("latin1");
  const isPdfBytes = headAscii.includes("%PDF-");
  const isJpegBytes = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPngBytes =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;

  if ((ext === ".pdf" || mime === "application/pdf") && isPdfBytes) {
    return "pdf";
  }
  if ((ext === ".jpg" || ext === ".jpeg" || mime === "image/jpeg" || mime === "image/jpg") && isJpegBytes) {
    if (buffer.length < 32) {
      throw new Error("JPEG invoice file appears truncated or corrupted.");
    }
    return "jpeg";
  }
  if ((ext === ".png" || mime === "image/png") && isPngBytes) {
    // Valid PNG must contain IHDR chunk right after the 8-byte signature (minimum ~33 bytes)
    const ihdr = buffer.subarray(12, 16).toString("ascii");
    if (buffer.length < 33 || ihdr !== "IHDR") {
      throw new Error("PNG invoice file appears corrupted (invalid PNG header chunk).");
    }
    return "png";
  }

  throw new Error(
    "Invalid or unreadable file content. File signature does not match a valid PDF, JPG, or PNG document."
  );
}

/** Safely remove a temporary uploaded file after processing. */
export async function cleanupTempFile(filePath?: string | null): Promise<void> {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch {
    // Ignore if already removed
  }
}
