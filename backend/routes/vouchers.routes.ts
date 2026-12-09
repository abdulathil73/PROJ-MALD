import { Router } from "express";
import { Database } from "../db/index.js";

const router = Router();

router.get("/", async (_req, res) => {
  try {
    const vouchers = await Database.getVouchers();
    res.json(vouchers);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const { type, date, debitAccount, creditAccount, amount, mode, referenceNo, narration } = req.body;
    if (!type || !debitAccount || !creditAccount || !amount || amount <= 0) {
      return res.status(400).json({ error: "Missing required voucher fields (Type, Debit Account, Credit Account, Amount)." });
    }

    const newVoucher = await Database.addVoucher({
      type,
      date: date || new Date().toISOString().split("T")[0],
      debitAccount,
      creditAccount,
      amount: Number(amount),
      mode: mode || "cash",
      referenceNo: referenceNo || "",
      narration: narration || `Voucher ${type} entry`,
    });

    // If referenceNo matches an invoice/bill, deduct amount from invoice remaining balance in a single targeted query
    if (referenceNo && String(referenceNo).trim()) {
      await Database.applyPaymentToEntryByRef(String(referenceNo).trim(), Number(amount));
    }

    res.status(201).json(newVoucher);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const deleted = await Database.deleteVoucher(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: "Voucher not found." });
    }
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
