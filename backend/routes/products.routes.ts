import { Router } from "express";
import { Database } from "../db/index.js";

const router = Router();

router.get("/", async (_req, res) => {
  try {
    const productsWithStock = await Database.getProductsWithStocks();
    res.json(productsWithStock);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const { id, name, category, unit, packingType, packingTypes, buyPrice, sellPrice, isPerishable, expiryDays } = req.body;
    if (!name) {
      return res.status(400).json({ error: "Missing required product name" });
    }

    const newProduct = await Database.addProduct({
      ...req.body,
      ...(id ? { id } : {}),
      name: String(name).trim(),
      category: category || "Other",
      unit: unit || "kg",
      packingType: packingType || (Array.isArray(packingTypes) ? packingTypes.join(", ") : ""),
      packingTypes: Array.isArray(packingTypes) ? packingTypes : packingType ? [packingType] : [],
      buyPrice: Number(buyPrice !== undefined ? buyPrice : 0),
      sellPrice: Number(sellPrice !== undefined ? sellPrice : 0),
      isPerishable: Boolean(isPerishable),
      expiryDays: Number(expiryDays || 0),
    });

    res.status(201).json(newProduct);
  } catch (error: any) {
    res.status(error?.statusCode || 400).json({ error: error.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const targetId = req.params.id;
    const updatedProduct = await Database.addProduct({
      ...req.body,
      id: targetId,
    });
    res.json(updatedProduct);
  } catch (error: any) {
    res.status(error?.statusCode || 400).json({ error: error.message });
  }
});

router.patch("/:id", async (req, res) => {
  try {
    const targetId = req.params.id;
    const updatedProduct = await Database.addProduct({
      ...req.body,
      id: targetId,
    });
    res.json(updatedProduct);
  } catch (error: any) {
    res.status(error?.statusCode || 400).json({ error: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    await Database.deleteProduct(req.params.id);
    res.json({ message: "Product deleted" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
