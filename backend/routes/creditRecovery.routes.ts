import { Router } from "express";
import {
  sendOverdueMailToCustomer,
  sendMonthlyStatementToAll,
} from "../services/creditRecoveryMailer.js";

const router = Router();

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
 * POST /api/credit-recovery/send-monthly-all
 * Manually trigger the monthly broadcast (useful for testing / admin use).
 */
router.post("/send-monthly-all", async (_req, res) => {
  try {
    const result = await sendMonthlyStatementToAll();
    res.json({
      success: true,
      message: `Monthly broadcast complete. Sent: ${result.sent}, Skipped: ${result.skipped}, Errors: ${result.errors.length}`,
      ...result,
    });
  } catch (error: any) {
    console.error("[MAIL] Monthly broadcast error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
