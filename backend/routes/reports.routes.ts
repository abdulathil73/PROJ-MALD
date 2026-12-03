import { Router } from "express";
import { Database } from "../db/index.js";

const router = Router();

router.get("/analytics", async (_req, res) => {
  try {
    const analytics = await Database.getAnalytics();
    res.json(analytics);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.get("/reports/under-cost", async (_req, res) => {
  try {
    const [entries, products] = await Promise.all([
      Database.getEntries(),
      Database.getProducts(),
    ]);

    const productMap = new Map(products.map((p) => [p.id, p]));

    const undercostItems: any[] = [];
    let totalQuantity = 0;
    let totalRevenue = 0;
    let totalCost = 0;

    const invoiceSet = new Set<string>();

    entries.forEach((e) => {
      if (e.type !== "out" || e.subType === "quotation") return;

      const items = e.items && e.items.length > 0 ? e.items : [{
        productId: e.productId,
        godown: e.godown,
        quantity: e.quantity || 0,
        pricePerUnit: e.pricePerUnit || 0,
        subTotal: e.subTotal || 0,
        grandTotal: e.grandTotal || 0,
        buyPrice: undefined,
      }];

      items.forEach((item) => {
        const prod = productMap.get(item.productId);
        const buyPrice = item.buyPrice !== undefined && item.buyPrice > 0 ? item.buyPrice : (prod?.buyPrice || 0);
        const sellPrice = item.pricePerUnit || 0;

        if (buyPrice > 0 && sellPrice < buyPrice) {
          const qty = item.quantity || 0;
          const unitLoss = buyPrice - sellPrice;
          const itemRevenue = qty * sellPrice;
          const itemCost = qty * buyPrice;
          const totalLoss = itemCost - itemRevenue;

          invoiceSet.add(e.id);
          totalQuantity += qty;
          totalRevenue += itemRevenue;
          totalCost += itemCost;

          undercostItems.push({
            entryId: e.id,
            invoiceNo: e.invoiceNo || `INV-${e.id.slice(0, 6)}`,
            date: e.date,
            partner: e.partner,
            salesPerson: e.salesPerson || "Unassigned",
            productId: item.productId,
            productName: prod?.name || "Unknown Product",
            category: prod?.category || "Other",
            godown: item.godown,
            quantity: qty,
            unit: prod?.unit || "units",
            sellingRate: sellPrice,
            buyingRate: buyPrice,
            unitLoss,
            totalRevenue: itemRevenue,
            totalCost: itemCost,
            totalLoss,
            paymentType: e.paymentType || "cash",
          });
        }
      });
    });

    const netFinancialLoss = totalCost - totalRevenue;

    res.json({
      summary: {
        totalInvoices: invoiceSet.size,
        totalQuantity,
        totalRevenue,
        totalCost,
        netFinancialLoss,
      },
      items: undercostItems,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/clear-history", async (_req, res) => {
  try {
    await Database.clearHistory();
    res.json({ message: "All report and transaction history cleared successfully!" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
