import { Router } from "express";
import { Database } from "../db/index.js";

const router = Router();

router.get("/", async (_req, res) => {
  try {
    const entries = await Database.getEntries();
    res.json(entries);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const result = await Database.deleteEntryCascade(req.params.id);
    if (result.deleted) {
      res.json({
        success: true,
        message: "Entry deleted successfully",
        deletedIds: result.deletedIds,
        deletedInvoiceNos: result.deletedInvoiceNos,
        deletedVouchersCount: result.deletedVouchersCount,
        updatedProductIds: result.updatedProductIds,
      });
    } else {
      res.status(404).json({ error: "Entry not found" });
    }
  } catch (e: any) {
    res.status(500).json({ error: e.message || "Failed to delete entry" });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const updated = await Database.updateEntry(req.params.id, req.body);
    if (updated) {
      res.json(updated);
    } else {
      res.status(404).json({ error: "Entry not found" });
    }
  } catch (e: any) {
    const msg = String(e?.message || "Failed to update entry");
    const isValidation = /credit amount limit exceeded|accepts cash invoices only|cannot be changed to credit|held by quotation|duplicate supplier invoice/i.test(msg);
    res.status(isValidation ? 400 : 500).json({ error: msg });
  }
});

router.post("/:id/cancel-quotation", async (req, res) => {
  try {
    const cancelled = await Database.cancelQuotation(req.params.id);
    if (cancelled) {
      res.json(cancelled);
    } else {
      res.status(404).json({ error: "Quotation not found" });
    }
  } catch (e: any) {
    res.status(500).json({ error: e.message || "Failed to cancel quotation" });
  }
});

router.post("/", async (req, res) => {
  try {
    const {
      productId, godown, type, quantity, pricePerUnit, date, partner, note,
      paymentType, partnerAddress, partnerPhone, partnerGST, gstPercent, subTotal, grandTotal, items,
      subType, payments, quotationNo, deliveryNoteNo, dueDate, expiryDate,
    } = req.body;

    if (!date || !partner || !type) {
      return res.status(400).json({ error: "Missing required fields: date, partner, type" });
    }

    const newEntry = await Database.addEntry({
      ...req.body,
      productId,
      godown,
      type,
      quantity: quantity !== undefined ? Number(quantity) : undefined,
      pricePerUnit: pricePerUnit !== undefined ? Number(pricePerUnit) : undefined,
      date,
      dueDate,
      expiryDate,
      partner,
      note: note || "",
      subType,
      paymentType,
      partnerAddress,
      partnerPhone,
      partnerGST,
      gstPercent: gstPercent !== undefined ? Number(gstPercent) : undefined,
      subTotal: subTotal !== undefined ? Number(subTotal) : undefined,
      grandTotal: grandTotal !== undefined ? Number(grandTotal) : undefined,
      items,
      payments,
      quotationNo,
      deliveryNoteNo,
    } as any);

    res.status(201).json(newEntry);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

export default router;
