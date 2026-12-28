import { Router } from "express";
import multer from "multer";
import { pool, getActiveCompanyId } from "../db/index.js";
import {
  parseCsvStatement,
  parsePlainTextStatement,
  parseUploadedBankStatement,
} from "../services/brsParser.service.js";

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const ensuredCompanies = new Set<string>();

async function ensureBrsTable() {
  const companyId = getActiveCompanyId();
  if (ensuredCompanies.has(companyId)) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS brs_reconciliations (
      id TEXT PRIMARY KEY,
      seq_order BIGSERIAL,
      title TEXT NOT NULL DEFAULT '',
      bank_account TEXT NOT NULL DEFAULT 'All Bank Accounts',
      currency TEXT NOT NULL DEFAULT 'MVR',
      period_from TEXT NOT NULL DEFAULT '',
      period_to TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL DEFAULT '',
      opening_balance DOUBLE PRECISION,
      closing_balance DOUBLE PRECISION,
      bank_total_in DOUBLE PRECISION NOT NULL DEFAULT 0,
      bank_total_out DOUBLE PRECISION NOT NULL DEFAULT 0,
      book_total_in DOUBLE PRECISION NOT NULL DEFAULT 0,
      book_total_out DOUBLE PRECISION NOT NULL DEFAULT 0,
      net_difference DOUBLE PRECISION NOT NULL DEFAULT 0,
      matched_count INTEGER NOT NULL DEFAULT 0,
      mismatch_count INTEGER NOT NULL DEFAULT 0,
      missing_in_books_count INTEGER NOT NULL DEFAULT 0,
      missing_in_bank_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'mismatch',
      statement_rows JSONB NOT NULL DEFAULT '[]'::jsonb,
      reconciliation_result JSONB NOT NULL DEFAULT '{}'::jsonb,
      notes TEXT NOT NULL DEFAULT '',
      extra JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  ensuredCompanies.add(companyId);
}

/**
 * POST /api/brs/parse
 * Upload a bank statement file (CSV, TSV, TXT, PDF, JPG, PNG, WEBP) OR pass raw text in JSON.
 * Returns normalized bank transactions and detected metadata.
 */
router.post("/parse", (req, res, next) => {
  const ct = String(req.headers["content-type"] || "");
  if (ct.includes("multipart/form-data")) {
    upload.single("file")(req, res, (err: any) => {
      if (err) {
        return res.status(400).json({ error: err.message || "File upload failed." });
      }
      next();
    });
  } else {
    next();
  }
}, async (req, res) => {
  try {
    const file = (req as any).file as Express.Multer.File | undefined;
    if (file && file.buffer) {
      const parsed = await parseUploadedBankStatement({
        buffer: file.buffer,
        fileName: file.originalname || "bank-statement",
        mimeType: file.mimetype || "",
      });
      return res.json({
        fileName: file.originalname || "bank-statement",
        ...parsed,
      });
    }

    const rawText = typeof req.body?.text === "string" ? req.body.text : "";
    if (!rawText.trim()) {
      return res.status(400).json({ error: "Please upload a bank statement file (CSV, PDF, or Image) or paste statement text." });
    }

    const csvParsed = parseCsvStatement(rawText);
    const parsed = csvParsed.rows.length > 0 ? csvParsed : parsePlainTextStatement(rawText);
    return res.json({
      fileName: String(req.body?.fileName || "pasted-statement.csv"),
      ...parsed,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Failed to parse bank statement." });
  }
});

/**
 * GET /api/brs/history
 * List saved Bank Reconciliation Statement snapshots for the active company.
 */
router.get("/history", async (_req, res) => {
  try {
    await ensureBrsTable();
    const { rows } = await pool.query(
      `SELECT * FROM brs_reconciliations ORDER BY created_at DESC, seq_order DESC`
    );
    res.json(
      rows.map((r) => ({
        ...(r.extra && typeof r.extra === "object" ? r.extra : {}),
        id: r.id,
        title: r.title || "",
        bankAccount: r.bank_account || "All Bank Accounts",
        currency: r.currency || "MVR",
        periodFrom: r.period_from || "",
        periodTo: r.period_to || "",
        fileName: r.file_name || "",
        openingBalance: r.opening_balance !== null && r.opening_balance !== undefined ? Number(r.opening_balance) : null,
        closingBalance: r.closing_balance !== null && r.closing_balance !== undefined ? Number(r.closing_balance) : null,
        bankTotalIn: Number(r.bank_total_in || 0),
        bankTotalOut: Number(r.bank_total_out || 0),
        bookTotalIn: Number(r.book_total_in || 0),
        bookTotalOut: Number(r.book_total_out || 0),
        netDifference: Number(r.net_difference || 0),
        matchedCount: Number(r.matched_count || 0),
        mismatchCount: Number(r.mismatch_count || 0),
        missingInBooksCount: Number(r.missing_in_books_count || 0),
        missingInBankCount: Number(r.missing_in_bank_count || 0),
        status: r.status || "mismatch",
        statementRows: Array.isArray(r.statement_rows) ? r.statement_rows : [],
        reconciliationResult: r.reconciliation_result && typeof r.reconciliation_result === "object" ? r.reconciliation_result : {},
        notes: r.notes || "",
        createdAt: r.created_at,
      }))
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/brs/history
 * Save a completed BRS comparison snapshot to PostgreSQL.
 */
router.post("/history", async (req, res) => {
  try {
    await ensureBrsTable();
    const b = req.body || {};
    const id =
      b.id && String(b.id).trim()
        ? String(b.id).trim()
        : `brs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const openingBalance =
      b.openingBalance !== null && b.openingBalance !== undefined && b.openingBalance !== ""
        ? Number(b.openingBalance)
        : null;
    const closingBalance =
      b.closingBalance !== null && b.closingBalance !== undefined && b.closingBalance !== ""
        ? Number(b.closingBalance)
        : null;

    await pool.query(
      `INSERT INTO brs_reconciliations (
         id, title, bank_account, currency, period_from, period_to, file_name,
         opening_balance, closing_balance,
         bank_total_in, bank_total_out, book_total_in, book_total_out, net_difference,
         matched_count, mismatch_count, missing_in_books_count, missing_in_bank_count,
         status, statement_rows, reconciliation_result, notes, extra
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23
       )
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title,
         bank_account = EXCLUDED.bank_account,
         currency = EXCLUDED.currency,
         period_from = EXCLUDED.period_from,
         period_to = EXCLUDED.period_to,
         file_name = EXCLUDED.file_name,
         opening_balance = EXCLUDED.opening_balance,
         closing_balance = EXCLUDED.closing_balance,
         bank_total_in = EXCLUDED.bank_total_in,
         bank_total_out = EXCLUDED.bank_total_out,
         book_total_in = EXCLUDED.book_total_in,
         book_total_out = EXCLUDED.book_total_out,
         net_difference = EXCLUDED.net_difference,
         matched_count = EXCLUDED.matched_count,
         mismatch_count = EXCLUDED.mismatch_count,
         missing_in_books_count = EXCLUDED.missing_in_books_count,
         missing_in_bank_count = EXCLUDED.missing_in_bank_count,
         status = EXCLUDED.status,
         statement_rows = EXCLUDED.statement_rows,
         reconciliation_result = EXCLUDED.reconciliation_result,
         notes = EXCLUDED.notes,
         extra = EXCLUDED.extra`,
      [
        id,
        String(b.title || `BRS ${b.periodFrom || ""} - ${b.periodTo || ""}`).trim(),
        String(b.bankAccount || "All Bank Accounts"),
        String(b.currency || "MVR"),
        String(b.periodFrom || ""),
        String(b.periodTo || ""),
        String(b.fileName || ""),
        openingBalance,
        closingBalance,
        Number(b.bankTotalIn || 0),
        Number(b.bankTotalOut || 0),
        Number(b.bookTotalIn || 0),
        Number(b.bookTotalOut || 0),
        Number(b.netDifference || 0),
        Number(b.matchedCount || 0),
        Number(b.mismatchCount || 0),
        Number(b.missingInBooksCount || 0),
        Number(b.missingInBankCount || 0),
        String(b.status || "mismatch"),
        JSON.stringify(Array.isArray(b.statementRows) ? b.statementRows : []),
        JSON.stringify(b.reconciliationResult && typeof b.reconciliationResult === "object" ? b.reconciliationResult : {}),
        String(b.notes || ""),
        JSON.stringify(b.extra && typeof b.extra === "object" ? b.extra : {}),
      ]
    );

    res.status(201).json({ id, ok: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

/**
 * DELETE /api/brs/history/:id
 */
router.delete("/history/:id", async (req, res) => {
  try {
    await ensureBrsTable();
    await pool.query(`DELETE FROM brs_reconciliations WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
