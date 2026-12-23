import { Router } from "express";
import { liveSyncHub, normalizeChannelId } from "../services/liveSync.service.js";

const router = Router();

/**
 * GET /api/events?companyId=city_sales&clientId=tab_xxx
 * Opens a Server-Sent Events (SSE) live sync stream scoped to a single company (or "all").
 */
router.get("/", (req, res) => {
  const rawCompany =
    (typeof req.query.companyId === "string" ? req.query.companyId : undefined) ||
    (req.headers["x-company-id"] as string | undefined);
  const clientId =
    (typeof req.query.clientId === "string" ? req.query.clientId : undefined) ||
    (req.headers["x-client-id"] as string | undefined) ||
    "";

  const companyChannel = normalizeChannelId(rawCompany);
  liveSyncHub.subscribe({ res, companyChannel, clientId });
});

/**
 * GET /api/events/version?companyId=city_sales
 * Lightweight check used on reconnect or tab wake to detect missed updates while offline.
 */
router.get("/version", (req, res) => {
  const rawCompany =
    (typeof req.query.companyId === "string" ? req.query.companyId : undefined) ||
    (req.headers["x-company-id"] as string | undefined);
  res.setHeader("Cache-Control", "no-store");
  res.json(liveSyncHub.getVersion(rawCompany));
});

export default router;
