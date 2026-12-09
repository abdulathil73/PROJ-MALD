import { Router } from "express";
import {
  getAIChatHistory,
  getGovernanceAndMonitoringStatus,
  ingestKnowledgeDocuments,
  parseInvoiceAI,
  queryAI,
  queryAIStream,
  refreshDatabaseSchemaForAI,
  resetAIChatHistory,
  scanOrderSlipAI,
} from "../services/ai.service.js";

const router = Router();

// AI History (Role-isolated CEO & MD conversation cache memory)
router.get("/history", async (req, res) => {
  try {
    const role =
      (typeof req.query.role === "string" ? req.query.role : undefined) ||
      req.header("x-ai-role") ||
      undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    res.json(await getAIChatHistory(role, limit));
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.delete("/history", async (req, res) => {
  try {
    const role =
      (typeof req.query.role === "string" ? req.query.role : undefined) ||
      (typeof req.body?.role === "string" ? req.body.role : undefined) ||
      req.header("x-ai-role") ||
      undefined;
    res.json(await resetAIChatHistory(role));
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/query", async (req, res) => {
  try {
    const { question, role, userId, history } = req.body || {};
    if (!question) {
      return res.status(400).json({ error: "Question parameter is required" });
    }
    const headerRole = req.header("x-ai-role") || undefined;
    const headerUser = req.header("x-user-id") || undefined;

    const aiResponse = await queryAI(question, {
      role: role || headerRole,
      userId: userId || headerUser,
      history,
    });
    res.json(aiResponse);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/query/stream", async (req, res) => {
  try {
    const { question, role, userId, history } = req.body || {};
    if (!question) {
      return res.status(400).json({ error: "Question parameter is required" });
    }
    const headerRole = req.header("x-ai-role") || undefined;
    const headerUser = req.header("x-user-id") || undefined;

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-AI-Disclosure": "Governed-Agentic-RAG",
    });
    res.flushHeaders?.();
    res.write(`: connected\n\n`);

    await queryAIStream(
      question,
      (chunk) => {
        res.write(`data: ${JSON.stringify({ type: "chunk", data: chunk })}\n\n`);
      },
      (telemetry) => {
        res.write(`data: ${JSON.stringify({ type: "telemetry", data: telemetry })}\n\n`);
      },
      {
        role: role || headerRole,
        userId: userId || headerUser,
        history,
      }
    );

    res.write(`data: ${JSON.stringify({ type: "done" })}\n\n`);
    res.end();
  } catch (error: any) {
    res.write(`data: ${JSON.stringify({ type: "error", data: error.message })}\n\n`);
    res.end();
  }
});

router.get("/governance/status", async (req, res) => {
  try {
    const limit = Number(req.query.limit || 20);
    const status = await getGovernanceAndMonitoringStatus(limit);
    res.json(status);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/knowledge/ingest", async (req, res) => {
  try {
    const { documents, forceReembed } = req.body || {};
    if (!Array.isArray(documents) || documents.length === 0) {
      return res.status(400).json({ error: "documents array is required" });
    }
    const result = await ingestKnowledgeDocuments(documents, Boolean(forceReembed));
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/schema/refresh", async (_req, res) => {
  try {
    const refreshed = await refreshDatabaseSchemaForAI();
    res.json(refreshed);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/parse-invoice", async (req, res) => {
  try {
    const { text, fileName } = req.body || {};
    if (!text && !fileName) {
      return res.status(400).json({ error: "Missing invoice text or fileName" });
    }

    const result = await parseInvoiceAI(text || "", fileName || "");
    res.json(result);
  } catch (error: any) {
    console.error("AI Invoice endpoint error:", error);
    res.status(500).json({ error: error.message });
  }
});

router.post("/scan-order-slip", async (req, res) => {
  try {
    const { imageBase64, mimeType, text } = req.body || {};
    const result = await scanOrderSlipAI(imageBase64, mimeType, text);
    res.json(result);
  } catch (error: any) {
    console.error("AI Order Slip Scanner error:", error);
    res.status(500).json({ error: error.message });
  }
});

export default router;
