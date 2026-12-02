import { Router } from "express";
import { Database } from "../db/index.js";

const router = Router();

router.get("/", async (_req, res) => {
  try {
    const spoilages = await Database.getSpoilages();
    res.json(spoilages);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const { productId, productName, godown, quantity, unit, unitCost, totalLoss, date, reason, loggedBy, notes } = req.body;
    if (!productName || !godown || !quantity || quantity <= 0) {
      return res.status(400).json({ error: "Missing required spoilage fields (productName, godown, quantity)" });
    }

    const newRecord = await Database.addSpoilage({
      productId: productId || "",
      productName,
      godown,
      quantity: Number(quantity),
      unit: unit || "kg",
      unitCost: Number(unitCost || 0),
      totalLoss: Number(totalLoss || (Number(quantity) * Number(unitCost || 0))),
      date: date || new Date().toISOString().split("T")[0],
      reason: reason || "General Damage",
      loggedBy: loggedBy || "Warehouse Staff",
      notes: notes || "",
    });

    res.status(201).json(newRecord);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

export default router;
