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
    const {
      type,
      date,
      debitAccount,
      creditAccount,
      amount,
      mode,
      referenceNo,
      narration,
      currency,
      usdAmount,
      exchangeRate,
    } = req.body;

    const isUsdContra = type === "usd_contra";
    const parsedRate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 15.42;
    const parsedUsd = Number(usdAmount) > 0 ? Number(usdAmount) : 0;
    const parsedMvr = Number(amount) > 0 ? Number(amount) : 0;

    const resolvedMvrAmount = isUsdContra
      ? parsedMvr > 0
        ? parseFloat(parsedMvr.toFixed(2))
        : parseFloat((parsedUsd * parsedRate).toFixed(2))
      : parsedMvr;

    const resolvedUsdAmount = isUsdContra
      ? parsedUsd > 0
        ? parseFloat(parsedUsd.toFixed(2))
        : parseFloat((resolvedMvrAmount / parsedRate).toFixed(2))
      : undefined;

    if (!type || !debitAccount || !creditAccount || !resolvedMvrAmount || resolvedMvrAmount <= 0) {
      return res.status(400).json({ error: "Missing required voucher fields (Type, Debit Account, Credit Account, Amount)." });
    }

    const newVoucher = await Database.addVoucher({
      type,
      date: date || new Date().toISOString().split("T")[0],
      debitAccount,
      creditAccount,
      amount: resolvedMvrAmount,
      mode: mode || (isUsdContra ? "bank" : "cash"),
      referenceNo: referenceNo || "",
      narration:
        narration ||
        (isUsdContra
          ? `USD Contra voucher ($${(resolvedUsdAmount || 0).toFixed(2)} USD @ ${parsedRate} MVR)`
          : `Voucher ${type} entry`),
      ...(isUsdContra
        ? {
            currency: currency || "USD",
            usdAmount: resolvedUsdAmount,
            exchangeRate: parsedRate,
          }
        : {}),
    });

    // If referenceNo matches an invoice/bill, deduct amount from invoice remaining balance in a single targeted query
    if (referenceNo && String(referenceNo).trim() && !isUsdContra) {
      await Database.applyPaymentToEntryByRef(String(referenceNo).trim(), resolvedMvrAmount);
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
