import { Router } from "express";
import { Database } from "../db/index.js";

const router = Router();

router.get("/", async (_req, res) => {
  try {
    const suppliers = await Database.getSuppliers();
    res.json(suppliers);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const { name, address, country, phone, gstNo, email } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: "Supplier Name is required." });
    }

    const newSupplier = await Database.addSupplier({
      ...req.body,
      name: name.trim(),
      address: (address && address.trim()) ? address.trim() : "N/A",
      country: (country && String(country).trim()) ? String(country).trim() : "Maldives",
      phone: (phone && phone.trim()) ? phone.trim() : "N/A",
      gstNo: (gstNo && gstNo.trim()) ? gstNo.trim() : "URP",
      email: email || "",
    });
    res.status(201).json(newSupplier);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    await Database.deleteSupplier(req.params.id);
    res.json({ message: "Supplier deleted" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const updated = await Database.updateSupplier(req.params.id, req.body);
    res.json(updated);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

export default router;
