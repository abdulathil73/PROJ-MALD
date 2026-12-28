import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  collectInventoryGodowns,
  computeInventoryGodownSummaries,
  formatInventoryGodownLabel,
  getProductQtyInGodown,
  normalizeInventoryGodownCode,
} from "../../frontend/src/app/utils/inventoryGodownUtils.ts";
import type { Product } from "../../frontend/src/app/types.ts";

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

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: "p_pappadam",
    name: "PAPPADAM-60X100G-RJ",
    category: "Rice&flour",
    unit: "PKT",
    packingTypes: ["1PKT", "60-PKT-BOX"],
    buyPrice: 4.69,
    sellPrice: 5.56,
    isPerishable: false,
    expiryDays: 365,
    stock: 9960,
    godownStocks: { CGU: 9660, CSD: 300 },
  },
  {
    id: "p_egg",
    name: "EGG WHITE-210X1-CASE",
    category: "Dairy Products",
    unit: "NOS",
    packingTypes: ["1NOS", "30NOS-TRAY", "210NOS-CASE"],
    buyPrice: 2.0,
    sellPrice: 2.5,
    isPerishable: true,
    expiryDays: 30,
    stock: 420,
    godownStocks: { "Godown CGD": 420 },
  },
];

test("inventoryGodownUtils collects all active godowns, normalizes prefixes, and computes accurate godown-wise summaries", () => {
  assert.equal(normalizeInventoryGodownCode("Godown cgd "), "CGD");
  assert.equal(normalizeInventoryGodownCode("A"), ""); // legacy A..R excluded

  const godowns = collectInventoryGodowns({
    serverGodowns: [{ code: "CGD", name: "City Dry Store" }],
    defaultGodownCodes: ["CGD", "CGP", "CGU", "CSD", "CSU"],
    products: SAMPLE_PRODUCTS,
  });

  assert.deepEqual(
    godowns.map((g) => g.code),
    ["CGD", "CGP", "CGU", "CSD", "CSU"]
  );
  assert.equal(formatInventoryGodownLabel(godowns[0]), "City Dry Store (CGD)");
  assert.equal(formatInventoryGodownLabel(godowns[2]), "Godown CGU");

  assert.equal(getProductQtyInGodown(SAMPLE_PRODUCTS[0], "CGU"), 9660);
  assert.equal(getProductQtyInGodown(SAMPLE_PRODUCTS[0], "CSD"), 300);
  assert.equal(getProductQtyInGodown(SAMPLE_PRODUCTS[0], "CGD"), 0);
  assert.equal(getProductQtyInGodown(SAMPLE_PRODUCTS[1], "CGD"), 420);
  assert.equal(getProductQtyInGodown(SAMPLE_PRODUCTS[0], "all"), 9960);

  const summaries = computeInventoryGodownSummaries(
    SAMPLE_PRODUCTS,
    godowns,
    (pid, gCode) => (pid === "p_egg" && gCode === "CGD" ? 30 : 0)
  );
  const byCode = new Map(summaries.map((s) => [s.code, s]));

  assert.equal(byCode.get("CGD")?.stockedItemsCount, 1);
  assert.equal(byCode.get("CGD")?.totalQty, 420);
  assert.equal(byCode.get("CGD")?.totalCostValue, 840);
  assert.equal(byCode.get("CGD")?.heldQty, 30);

  assert.equal(byCode.get("CGU")?.stockedItemsCount, 1);
  assert.equal(byCode.get("CGU")?.totalQty, 9660);
  assert.equal(byCode.get("CGU")?.totalCostValue, 45305.4);

  assert.equal(byCode.get("CSD")?.stockedItemsCount, 1);
  assert.equal(byCode.get("CSD")?.totalQty, 300);
  assert.equal(byCode.get("CSD")?.totalCostValue, 1407);

  assert.equal(byCode.get("CGP")?.stockedItemsCount, 0);
  assert.equal(byCode.get("CGP")?.totalQty, 0);
});

test("InventoryPage renders Godown-wise stock visibility cards, per-godown totals, and Godown matrix toggle", async () => {
  const InventoryPage = (await import("../../frontend/src/app/pages/InventoryPage.tsx")).default;
  const html = renderToStaticMarkup(
    React.createElement(InventoryPage, {
      products: SAMPLE_PRODUCTS,
      entries: [],
      onAddProduct: async () => true,
      activeCompanyId: "city_sales",
    })
  );

  assert.ok(html.includes('data-godown-visibility-panel="true"'), "Must render Godown-wise visibility panel");
  assert.ok(html.includes("Godown-wise stock visibility"), "Must show Godown-wise stock visibility heading");
  assert.ok(html.includes("All Godowns"), "Must show All Godowns summary card");
  assert.ok(html.includes("Godown CGD"), "Must show CGD godown card");
  assert.ok(html.includes("Godown CGP"), "Must show CGP godown card");
  assert.ok(html.includes("Godown CGU"), "Must show CGU godown card");
  assert.ok(html.includes("Godown CSD"), "Must show CSD godown card");
  assert.ok(html.includes("Godown CSU"), "Must show CSU godown card");
  assert.ok(html.includes("45,305.40"), "Must display CGU godown stock cost value");
  assert.ok(html.includes("1,407.00"), "Must display CSD godown stock cost value");
  assert.ok(html.includes("840.00"), "Must display CGD godown stock cost value");
  assert.ok(html.includes("Godown matrix"), "Must include Godown matrix side-by-side view toggle");
});
