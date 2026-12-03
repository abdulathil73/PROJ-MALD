import { Router } from "express";
import { queryAI, queryAIStream, parseInvoiceAI, scanOrderSlipAI } from "../services/ai.service.js";

const router = Router();

router.post("/query", async (req, res) => {
  try {
    const { question } = req.body;
    if (!question) {
      return res.status(400).json({ error: "Question parameter is required" });
    }
    const aiResponse = await queryAI(question);
    res.json(aiResponse);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/query/stream", async (req, res) => {
  try {
    const { question } = req.body;
    if (!question) {
      return res.status(400).json({ error: "Question parameter is required" });
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
    });

    await queryAIStream(
      question,
      (chunk) => {
        res.write(`data: ${JSON.stringify({ type: "chunk", data: chunk })}\n\n`);
      },
      (telemetry) => {
        res.write(`data: ${JSON.stringify({ type: "telemetry", data: telemetry })}\n\n`);
      }
    );

    res.write(`data: ${JSON.stringify({ type: "done" })}\n\n`);
    res.end();
  } catch (error: any) {
    res.write(`data: ${JSON.stringify({ type: "error", data: error.message })}\n\n`);
    res.end();
  }
});

router.post("/parse-invoice", async (req, res) => {
  try {
    const { text, fileName } = req.body;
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
    const { imageBase64, mimeType, text } = req.body;
    const result = await scanOrderSlipAI(imageBase64, mimeType, text);
    res.json(result);
  } catch (error: any) {
    console.error("AI Order Slip Scanner error:", error);
    res.status(500).json({ error: error.message });
  }
});

export default router;
