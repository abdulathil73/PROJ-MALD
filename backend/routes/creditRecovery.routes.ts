import { Router } from "express";
import {
  sendOverdueMailToCustomer,
  getBankDetails,
  getCompanyName,
} from "../services/creditRecoveryMailer.js";
import {
  getReminderLog,
  getReminderSettings,
  runDailyReminders,
  runMonthlyReminders,
} from "../services/creditReminders.service.js";

const router = Router();

/**
 * GET /api/credit-recovery/settings
 * Company name and remittance bank details for reminder messages (configured in .env).
 * `bank` is null when BANK_ACCOUNT_NO is not set, so the UI omits the section.
 */
router.get("/settings", (_req, res) => {
  res.json({ companyName: getCompanyName(), bank: getBankDetails() });
});

/**
 * POST /api/credit-recovery/send-mail/:customerId
 * 1-Click: Immediately sends overdue-only email to one specific customer.
 */
router.post("/send-mail/:customerId", async (req, res) => {
  try {
    const { customerId } = req.params;
    const result = await sendOverdueMailToCustomer(customerId);
    if (result.success) {
      res.json({ success: true, message: result.message, email: result.email });
    } else {
      res.status(400).json({ success: false, message: result.message });
    }
  } catch (error: any) {
    console.error("[MAIL] Error sending overdue mail:", error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/credit-recovery/reminders/status
 * Auto-reminder schedule, which channels are configured, and the recent send log.
 */
router.get("/reminders/status", async (_req, res) => {
  try {
    res.json({ settings: getReminderSettings(), log: await getReminderLog(100) });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/credit-recovery/reminders/run
 * Body: { "kind": "monthly" | "daily", "dryRun"?: boolean, "confirm"?: true }
 * dryRun lists who would be contacted without sending. A real run needs confirm: true.
 */
router.post("/reminders/run", async (req, res) => {
  const kind = req.body?.kind === "monthly" ? "monthly" : req.body?.kind === "daily" ? "daily" : null;
  if (!kind) return res.status(400).json({ success: false, message: 'kind must be "monthly" or "daily".' });
  const dryRun = req.body?.dryRun === true;
  if (!dryRun && req.body?.confirm !== true) {
    return res.status(400).json({
      success: false,
      message: 'This sends real messages to customers. Send {"confirm": true} (or {"dryRun": true} to preview).',
    });
  }
  try {
    const result = kind === "monthly" ? await runMonthlyReminders({ dryRun }) : await runDailyReminders({ dryRun });
    res.json({ success: true, ...result });
  } catch (error: any) {
    console.error("[REMINDER] Manual run error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/credit-recovery/send-monthly-all
 * Kept for compatibility: same as reminders/run with kind "monthly" (requires confirm).
 */
router.post("/send-monthly-all", async (req, res) => {
  if (req.body?.confirm !== true) {
    return res.status(400).json({
      success: false,
      message: 'This contacts ALL customers with balances. Send {"confirm": true} to proceed.',
    });
  }
  try {
    const result = await runMonthlyReminders();
    res.json({
      success: true,
      message: `Monthly broadcast complete. Sent: ${result.sent}, Skipped: ${result.skipped}, Failed: ${result.failed}`,
      ...result,
    });
  } catch (error: any) {
    console.error("[MAIL] Monthly broadcast error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
