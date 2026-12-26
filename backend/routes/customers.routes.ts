import { Router } from "express";
import { Database } from "../db/index.js";

const router = Router();

router.get("/", async (_req, res) => {
  try {
    const customers = await Database.getCustomers();
    res.json(customers);
  } catch (error: any) {
    res.status(500).json({ error: error?.message || String(error) });
  }
});

router.post("/", async (req, res) => {
  try {
    const {
      name,
      address,
      country,
      phone,
      whatsappNumber,
      viberNumber,
      gstNo,
      email,
      creditLimitDays,
      creditLimitAmount,
      viberId,
      id,
    } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: "Customer Name is required." });
    }

    const newCustomer = await Database.addCustomer({
      ...req.body,
      // Keep the browser's id when given so both sides refer to the same customer.
      ...(id && String(id).trim() ? { id: String(id).trim() } : {}),
      name: name.trim(),
      address: (address && address.trim()) ? address.trim() : "N/A",
      country: (country && String(country).trim()) ? String(country).trim() : "Maldives",
      phone: (phone && phone.trim()) ? phone.trim() : "N/A",
      ...(whatsappNumber && String(whatsappNumber).trim() ? { whatsappNumber: String(whatsappNumber).trim() } : {}),
      ...(viberNumber && String(viberNumber).trim() ? { viberNumber: String(viberNumber).trim() } : {}),
      gstNo: (gstNo && gstNo.trim()) ? gstNo.trim() : "URP",
      email: email || "",
      creditLimitDays: Number(creditLimitDays || 0),
      creditLimitAmount: Number(creditLimitAmount || 0),
      ...(viberId && String(viberId).trim() ? { viberId: String(viberId).trim() } : {}),
    });
    res.status(201).json(newCustomer);
  } catch (error: any) {
    res.status(400).json({ error: error?.message || String(error) });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    await Database.deleteCustomer(req.params.id);
    res.json({ message: "Customer deleted" });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || String(error) });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const updated = await Database.updateCustomer(req.params.id, req.body);
    res.json(updated);
  } catch (error: any) {
    res.status(400).json({ error: error?.message || String(error) });
  }
});

export default router;
