import "dotenv/config";
import express from "express";
import cors from "cors";
import zlib from "node:zlib";
import { Database, pool, normalizeCompanyId, runWithCompany } from "./db/index.js";
import { ensureKnowledgeBaseSynced } from "./services/ai.service.js";
import { startCreditRecoveryCron } from "./services/creditRecoveryMailer.js";
import { startUserAccessSweep } from "./services/userAccess.service.js";
import healthRoutes from "./routes/health.routes.js";
import productsRoutes from "./routes/products.routes.js";
import customersRoutes from "./routes/customers.routes.js";
import suppliersRoutes from "./routes/suppliers.routes.js";
import usersRoutes from "./routes/users.routes.js";
import masterDataRoutes from "./routes/masterData.routes.js";
import featuresRoutes from "./routes/features.routes.js";
import entriesRoutes from "./routes/entries.routes.js";
import vouchersRoutes from "./routes/vouchers.routes.js";
import spoilagesRoutes from "./routes/spoilages.routes.js";
import reportsRoutes from "./routes/reports.routes.js";
import aiRoutes from "./routes/ai.routes.js";
import invoiceReaderRoutes from "./routes/invoiceReader.routes.js";
import masterFormRoutes from "./routes/masterForm.routes.js";
import creditRecoveryRoutes from "./routes/creditRecovery.routes.js";
import uploadsRoutes from "./routes/uploads.routes.js";
import voiceBillingRoutes from "./routes/voiceBilling.routes.js";
import brsRoutes from "./routes/brs.routes.js";
import eventsRoutes from "./routes/events.routes.js";
import { attachVoiceBillingWebSocket } from "./ws/voiceBillingSocket.js";
import {
  classifyMutationPath,
  isLiveSyncMutationMethod,
  liveSyncHub,
} from "./services/liveSync.service.js";

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: "25mb" }));

// Zero-dependency gzip compression for JSON/text API responses >= 1 KB (skips SSE streams)
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  if (
    !acceptEncoding.includes("gzip") ||
    req.path.startsWith("/api/events") ||
    req.path.startsWith("/api/ai/query/stream")
  ) {
    return next();
  }
  const origJson = res.json.bind(res);
  res.json = ((body: any) => {
    if (res.headersSent) return origJson(body);
    try {
      const jsonStr = JSON.stringify(body);
      if (jsonStr && jsonStr.length >= 1024) {
        const compressed = zlib.gzipSync(Buffer.from(jsonStr, "utf8"), { level: zlib.constants.Z_BEST_SPEED });
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Content-Encoding", "gzip");
        res.setHeader("Vary", "Accept-Encoding");
        res.setHeader("Content-Length", String(compressed.length));
        return res.send(compressed);
      }
    } catch {}
    return origJson(body);
  }) as any;
  next();
});

// 4-company isolated database routing + request logger middleware
// Supports explicit per-company routes (/api/company/:companyId/...) as well as X-Company-Id header and ?companyId=...
app.use((req, _res, next) => {
  let rawCompany: string | undefined;
  const companyRouteMatch = req.url.match(/^\/api\/company\/([^/?]+)(\/.*)?$/);
  if (companyRouteMatch) {
    rawCompany = decodeURIComponent(companyRouteMatch[1]);
    const rest = companyRouteMatch[2] || "/";
    req.url = `/api${rest.startsWith("/") ? rest : `/${rest}`}`;
  } else {
    rawCompany =
      (req.headers["x-company-id"] as string | undefined) ||
      (typeof req.query.companyId === "string" ? req.query.companyId : undefined);
  }
  const companyId = normalizeCompanyId(rawCompany);
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path} [${companyId}]`);

  // Broadcast successful API data mutations to all other live-connected clients for this company
  if (isLiveSyncMutationMethod(req.method)) {
    const reqUrlForSync = req.url;
    const reqMethod = req.method;
    const reqPath = req.path;
    const senderClientId = String(req.headers["x-client-id"] || "").trim();
    const actorName = String(req.headers["x-actor-name"] || "").trim();
    _res.on("finish", () => {
      if (_res.statusCode >= 200 && _res.statusCode < 300) {
        const classified = classifyMutationPath(reqUrlForSync);
        if (classified) {
          liveSyncHub.broadcastChange({
            companyId,
            resource: classified.resource,
            label: classified.label,
            method: reqMethod,
            path: reqPath,
            clientId: senderClientId,
            actorName,
          });
        }
      }
    });
  }

  runWithCompany(companyId, () => next());
});

// Mount domain routers
app.use("/", healthRoutes);
app.use("/api/events", eventsRoutes);
app.use("/api/products", productsRoutes);
app.use("/api/customers", customersRoutes);
app.use("/api/suppliers", suppliersRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/master", masterDataRoutes);
app.use("/api/features", featuresRoutes);
app.use("/api/entries", entriesRoutes);
app.use("/api/vouchers", vouchersRoutes);
app.use("/api/spoilages", spoilagesRoutes);
app.use("/api", reportsRoutes);
app.use("/api/ai/invoices", invoiceReaderRoutes);
app.use("/api/ai/master-form", masterFormRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/credit-recovery", creditRecoveryRoutes);
app.use("/api/uploads", uploadsRoutes);
app.use("/api/voice-billing", voiceBillingRoutes);
app.use("/api/brs", brsRoutes);

// Global error handler: log details server-side and never expose stack traces in HTTP error responses
app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) {
    return next(err);
  }
  console.error("[Server Error]", err);
  const status =
    typeof err?.status === "number" && err.status >= 400 && err.status < 600
      ? err.status
      : typeof err?.statusCode === "number" && err.statusCode >= 400 && err.statusCode < 600
        ? err.statusCode
        : 500;
  res.status(status).json({
    error: status >= 500 ? "Internal server error" : err?.message || "Request failed",
  });
});

// Start scheduled background jobs
startCreditRecoveryCron();

const startServer = () => {
  const server = app.listen(PORT, () => {
    console.log(`Backend server running on http://localhost:${PORT}`);
  });
  attachVoiceBillingWebSocket(server);
  const shutdown = async () => {
    server.close();
    await pool.end().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
};

Database.init()
  .then(() => {
    console.log("[DB] PostgreSQL connected and schema verified.");
    startUserAccessSweep();
    ensureKnowledgeBaseSynced()
      .then((kb) =>
        console.log(
          `[RAG] Cohere embed-v5.0-fast KB ready (synced=${kb.synced}, cached=${kb.skipped}, total=${kb.total}).`
        )
      )
      .catch((err) => console.warn("[RAG] Non-fatal KB startup sync warning:", err?.message || err));
    startServer();
  })
  .catch((err) => {
    console.error("[DB] Failed to initialize PostgreSQL:", err?.message || err);
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_OFFLINE_DB !== "true") {
      process.exit(1);
    }
    console.warn(
      "[DB] Starting Express server in offline-DB dev mode (AI PDF Invoice Reader & health routes remain available)."
    );
    startServer();
  });
