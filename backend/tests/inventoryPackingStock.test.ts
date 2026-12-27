import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildStockIndexFromEntries,
  getServerPackingMultiplier,
} from "../db/mappers.js";
import {
  computeStockByPackingTypes,
  formatPackedStock,
  getPackingMultiplier,
} from "../../frontend/src/app/packingUtils";

(globalThis as any).React = React;
if (typeof (globalThis as any).localStorage === "undefined") {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };
}

test("getPackingMultiplier & getServerPackingMultiplier accurately convert 25KG-BAG, 10KG-BAG, 1KG, 100G, and .100GM/0.100G", () => {
  const cases: Array<[string, string, number]> = [
    ["25KG-BAG", "kg", 25],
    ["10KG-BAG", "kg", 10],
    ["1KG", "kg", 1],
    ["100G", "kg", 0.1],
    ["100GM", "kg", 0.1],
    [".100G", "kg", 0.1],
    [".100GM", "kg", 0.1],
    ["0.100G", "kg", 0.1],
    ["500G", "kg", 0.5],
    ["0.500G", "kg", 0.5],
    ["25G-CASE", "kg", 0.025],
    ["210NOS-CASE", "NOS", 210],
    ["30NOS-TRAY", "NOS", 30],
    ["1NOS", "NOS", 1],
    ["12PKT-CASE", "PKT", 12],
    ["1PKT", "PKT", 1],
    ["500ML", "L", 0.5],
    [".500ML", "L", 0.5],
  ];

  for (const [pack, unit, expected] of cases) {
    assert.equal(getPackingMultiplier(pack, unit), expected, `frontend multiplier for (${pack}, ${unit})`);
    assert.equal(getServerPackingMultiplier(pack, unit), expected, `server multiplier for (${pack}, ${unit})`);
  }
});

test("billing 25KG-BAG deducts 25kg, 1KG deducts 1kg, 100G/.100GM deducts 0.1kg, and stock transfer moves full packing qty to target godown", () => {
  const products: any[] = [
    {
      id: "p_dhal",
      name: "RED DHAL",
      unit: "kg",
      packingTypes: ["1KG", "10KG-BAG", "25KG-BAG", "100G", ".100GM"],
    },
  ];

  const entries: any[] = [
    // Opening physical stock: 75 kg in CGP
    {
      id: "e_phy",
      type: "in",
      subType: "physical_adjustment",
      deliveryStatus: "delivered",
      items: [{ productId: "p_dhal", godown: "CGP", quantity: 75 }],
    },
    // Delivered sale: 1 x 25KG-BAG -> -25 kg (50 kg left)
    {
      id: "e_dn1",
      type: "out",
      subType: "delivery_note",
      deliveryStatus: "delivered",
      items: [{ productId: "p_dhal", godown: "CGP", quantity: 1, packingType: "25KG-BAG", deliveryStatus: "delivered" }],
    },
    // Delivered sale: 1 x 1KG -> -1 kg (49 kg left)
    {
      id: "e_dn2",
      type: "out",
      subType: "delivery_note",
      deliveryStatus: "delivered",
      items: [{ productId: "p_dhal", godown: "CGP", quantity: 1, packingType: "1KG", deliveryStatus: "delivered" }],
    },
    // Delivered sale: 1 x 100G -> -0.1 kg (48.9 kg left)
    {
      id: "e_dn3",
      type: "out",
      subType: "delivery_note",
      deliveryStatus: "delivered",
      items: [{ productId: "p_dhal", godown: "CGP", quantity: 1, packingType: "100G", deliveryStatus: "delivered" }],
    },
    // Delivered sale: 1 x .100GM -> -0.1 kg (48.8 kg left)
    {
      id: "e_dn4",
      type: "out",
      subType: "delivery_note",
      deliveryStatus: "delivered",
      items: [{ productId: "p_dhal", godown: "CGP", quantity: 1, packingType: ".100GM", deliveryStatus: "delivered" }],
    },
    // Stock transfer: 1 x 25KG-BAG from CGP -> CGU (CGP: 23.8 kg, CGU: 25 kg, total: 48.8 kg)
    {
      id: "e_tr1",
      type: "out",
      subType: "stock_transfer",
      fromGodown: "CGP",
      targetGodown: "CGU",
      items: [{ productId: "p_dhal", godown: "CGP", targetGodown: "CGU", quantity: 1, packingType: "25KG-BAG" }],
    },
  ];

  const idx = buildStockIndexFromEntries(entries, products);
  assert.equal(idx.totalByProduct.get("p_dhal"), 48.8);
  assert.equal(idx.byProductGodown.get("p_dhal")?.get("CGP"), 23.8);
  assert.equal(idx.byProductGodown.get("p_dhal")?.get("CGU"), 25);
});

test("computeStockByPackingTypes & InventoryPage display stock across ALL packing types (e.g. 25KG-BAG, 10KG-BAG, 1KG, 100G)", async () => {
  const product: any = {
    id: "p_onion",
    name: "ONION-25X1-BAG",
    category: "Vegetable",
    unit: "kg",
    packingTypes: ["1KG", "10KG-BAG", "25KG-BAG", "100G"],
    stock: 50,
    godownStocks: { CGP: 50 },
    buyPrice: 16.74,
    sellPrice: 20,
  };

  const breakdown = computeStockByPackingTypes(50, product);
  assert.deepEqual(
    breakdown.map((b) => `${b.packingType}: ${b.formattedQty}`),
    ["25KG-BAG: 2", "10KG-BAG: 5", "1KG: 50", "100G: 500"]
  );
  assert.equal(formatPackedStock(50, ".100GM", "kg", false), "500 .100GM");

  const InventoryPage = (await import("../../frontend/src/app/pages/InventoryPage")).default;
  const html = renderToStaticMarkup(
    React.createElement(InventoryPage, {
      products: [product],
      entries: [
        {
          id: "pur_exp_1",
          type: "in",
          subType: "billing",
          date: "2026-12-20",
          partner: "Supplier A",
          items: [
            {
              productId: "p_onion",
              godown: "CGP",
              quantity: 50,
              pricePerUnit: 16.74,
              gstPercent: 0,
              subTotal: 837,
              grandTotal: 837,
              expiryDate: "2027-06-15",
            },
          ],
        } as any,
      ],
      onAddProduct: async () => true,
      activeCompanyId: "city_sales",
    })
  );

  assert.ok(html.includes("25KG-BAG:"), "Inventory must display 25KG-BAG stock in Godown badge");
  assert.ok(html.includes("10KG-BAG:"), "Inventory must display 10KG-BAG stock in Godown badge");
  assert.ok(html.includes("1KG:"), "Inventory must display 1KG stock in Godown badge");
  assert.ok(html.includes("100G:"), "Inventory must display 100G stock in Godown badge");
  assert.ok(html.includes("500"), "Inventory must display 500 for 100G out of 50kg");
  assert.ok(html.includes("Expiry date"), "Inventory table header must show Expiry date column");
  assert.equal(html.includes("Stock (by packing)"), false, "Inventory table header must replace Stock (by packing)");
  assert.ok(html.includes("15/06/2027"), "Inventory Expiry date column must display recorded batch expiry date (DD/MM/YYYY)");
});

test("All 5 Sales screens (Quotation, Billing, Delivery Note, Stock Transfer, Credit Note) render spacious 5+ product row cart", async () => {
  const SalesPage = (await import("../../frontend/src/app/pages/SalesPage")).default;
  const modes = ["quotation", "billing", "delivery_note", "stock_transfer", "credit_note"] as const;

  for (const mode of modes) {
    const html = renderToStaticMarkup(
      React.createElement(SalesPage, {
        products: [
          {
            id: "p_1",
            name: "ONION-25X1-BAG",
            category: "Vegetable",
            unit: "kg",
            packingTypes: ["1KG", "25KG-BAG"],
            stock: 100,
            godownStocks: { CGP: 100 },
            buyPrice: 16,
            sellPrice: 20,
            gstPercent: 0,
          } as any,
        ],
        customers: [{ id: "c_1", name: "L L CAFE", phone: "+9607776831" } as any],
        suppliers: [],
        entries: [],
        activeCompanyId: "city_sales",
        transactionType: mode,
        paymentType: "cash",
        setPaymentType: () => {},
        isInvoiceOpen: false,
        onAddEntry: async () => null,
        onAddCustomer: async () => null,
        viewMode: "new",
        setViewMode: () => {},
      })
    );

    assert.ok(html.includes('data-sales-cart-panel="true"'), `SalesPage(${mode}) must render data-sales-cart-panel`);
    assert.ok(html.includes("min-h-[205px]"), `SalesPage(${mode}) cart panel must reserve at least 5 compact product rows (min-h-[205px]) while fitting in 1 screen`);
  }
});
