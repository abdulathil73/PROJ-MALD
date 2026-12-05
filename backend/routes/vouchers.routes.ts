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

    // If referenceNo matches an invoice/bill, deduct amount from invoice remaining balance
    if (referenceNo && String(referenceNo).trim()) {
      const q = String(referenceNo).trim().toLowerCase();
      const dbEntries = await Database.getEntries();
      const matched = dbEntries.find((e) =>
        (e.invoiceNo && e.invoiceNo.toLowerCase().trim() === q) ||
        (e.id && e.id.toLowerCase().trim() === q) ||
        (e.invoiceNo && e.invoiceNo.toLowerCase().replace(/^(inv|bill|pur|dn|grn)-/i, "").trim() === q.replace(/^(inv|bill|pur|dn|grn)-/i, "").trim())
      );
      if (matched) {
        const prevPaid = (matched as any).paidAmount || 0;
        const newPaid = prevPaid + Number(amount);
        const grandTotal = matched.grandTotal || (matched.subTotal || 0);
        const isFullyPaid = newPaid >= grandTotal - 0.01;
        await Database.updateEntry(matched.id, {
          paidAmount: newPaid,
          isPaid: isFullyPaid,
        } as any);
      }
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
