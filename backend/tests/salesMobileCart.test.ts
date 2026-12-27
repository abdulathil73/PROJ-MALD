import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  divideSalesPriceBy108,
  formatDividedSalesPrice,
  resolveMatchedProductSuggestion,
  resolveSalesLineBilling,
} from "../../frontend/src/app/utils/salesPriceUtils";

(globalThis as any).React = React;
if (!(globalThis as any).window) {
  (globalThis as any).window = {
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    innerWidth: 390,
    innerHeight: 844,
    location: { origin: "https://rjgoc.com", href: "https://rjgoc.com/", pathname: "/" },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {}, clear() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {}, clear() {} },
  };
}
if (!(globalThis as any).localStorage) {
  (globalThis as any).localStorage = (globalThis as any).window.localStorage;
}
if (!(globalThis as any).sessionStorage) {
  (globalThis as any).sessionStorage = (globalThis as any).window.sessionStorage;
}
if (!(globalThis as any).document) {
  (globalThis as any).document = {
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    documentElement: { classList: { add() {}, remove() {}, contains: () => false } },
    body: { style: {} },
  };
}

import SalesPage from "../../frontend/src/app/pages/SalesPage";

test("resolveMatchedProductSuggestion resolves exact name, barcode, itemCode, or unique match without dropdown tap", () => {
  const suggestions = [
    {
      displayName: "NESCAFE-12X200G (12PKT)",
      product: { id: "p1", name: "NESCAFE-12X200G", itemCode: "NES-01", barcode: "890123456" },
    },
    {
      displayName: "NESCAFE-6X100G (6PKT)",
      product: { id: "p2", name: "NESCAFE-6X100G", itemCode: "NES-02", barcode: "890999999" },
    },
  ];

  assert.equal(resolveMatchedProductSuggestion("nescafe-12x200g", suggestions)?.product.id, "p1");
  assert.equal(resolveMatchedProductSuggestion("890999999", suggestions)?.product.id, "p2");
  assert.equal(resolveMatchedProductSuggestion("NES-01", suggestions)?.product.id, "p1");
  // Ambiguous partial query with multiple matches returns null so user picks the right one
  assert.equal(resolveMatchedProductSuggestion("nescafe", suggestions), null);
  // Single narrowed suggestion resolves automatically
  assert.equal(resolveMatchedProductSuggestion("nescafe", [suggestions[0]])?.product.id, "p1");
});

test("Custom PRICE (÷1.08) produces identical grand total whether tapped directly or after onBlur conversion", () => {
  // User enters 108 in PRICE and taps + ADD TO CART directly before blur conversion
  const directTap = resolveSalesLineBilling({
    quantity: "2",
    fixedRate: "150",
    priceInput: "108",
    isPriceConverted: false,
    gstPercent: 8,
  });

  // User enters 108 in PRICE, onBlur divides it to 100.00 and sets converted=true, then taps + ADD TO CART
  const divided = divideSalesPriceBy108("108")!;
  const afterBlurTap = resolveSalesLineBilling({
    quantity: "2",
    fixedRate: "150",
    priceInput: formatDividedSalesPrice(divided),
    isPriceConverted: true,
    gstPercent: 8,
  });

  assert.equal(directTap.effectiveUnitRate, 100);
  assert.equal(afterBlurTap.effectiveUnitRate, 100);
  assert.equal(directTap.grandTotal, 216);
  assert.equal(afterBlurTap.grandTotal, 216);
});

test("All Sales features render an explicit noValidate item-entry form and ADD TO CART submit button", () => {
  const modes: Array<"billing" | "quotation" | "delivery_note" | "stock_transfer" | "credit_note"> = [
    "billing",
    "quotation",
    "delivery_note",
    "stock_transfer",
    "credit_note",
  ];

  for (const txType of modes) {
    const html = renderToStaticMarkup(
      React.createElement(SalesPage, {
        products: [
          {
            id: "prod_1",
            name: "NESCAFE-12X200G",
            category: "Food Stuff",
            unit: "BOTTLE",
            buyPrice: 120,
            sellPrice: 150,
            gstPercent: 8,
            godownStocks: { CGD: 24 },
          } as any,
        ],
        customers: [{ id: "cust_1", name: "Mobile Buyer" } as any],
        suppliers: [],
        entries: [],
        activeCompanyId: "city_sales",
        transactionType: txType,
        paymentType: "cash",
        setPaymentType: () => {},
        isInvoiceOpen: false,
        onAddEntry: async () => null,
        onAddCustomer: async () => null,
        viewMode: "new",
        setViewMode: () => {},
      })
    );

    assert.ok(html.includes('data-sales-add-item="true"'), `SalesPage(${txType}) must render the + ADD TO CART button`);
    assert.ok(html.includes("ADD TO CART"), `SalesPage(${txType}) must display ADD TO CART label for mobile`);
    assert.ok(html.includes('noValidate=""') || html.includes("novalidate"), `SalesPage(${txType}) form must be noValidate so custom validation runs`);
  }

  const salesSrc = fs.readFileSync(path.resolve("frontend/src/app/pages/SalesPage.tsx"), "utf8");
  assert.equal(
    salesSrc.includes("handleOutsidePointerDown"),
    true,
    "SalesPage must use pointerdown outside-click closing so mobile touch scrolling never drops taps"
  );
  assert.equal(
    salesSrc.includes("latestCustomPriceRef"),
    true,
    "SalesPage must synchronize PRICE ref to prevent blur/click double-division races"
  );
  assert.equal(
    salesSrc.includes("lg:h-[calc(100dvh"),
    false,
    "SalesPage console must not clamp to 100dvh, which crushes the cart table on laptop screens"
  );
  assert.equal(
    salesSrc.includes("lg:sticky lg:bottom-0"),
    false,
    "SalesPage payment/totals dock must stay in natural document flow so it never overlaps cart items"
  );
  assert.equal(
    salesSrc.includes("min-h-[200px] lg:min-h-0"),
    false,
    "SalesPage cart card must keep a real minimum height instead of shrinking to 0 on desktop"
  );
  // Sales item selection dropdown must open ONLY after typing and advance on Enter/NumpadEnter
  assert.ok(
    salesSrc.includes("showSuggestions && productSearch.trim().length > 0 && suggestions.length > 0"),
    "Sales item dropdown must only open when the user has typed into the item search box"
  );
  assert.equal(
    salesSrc.includes("onClick={() => setShowSuggestions(true)}"),
    false,
    "Clicking an empty Sales item search input must not open the product dropdown"
  );
  assert.ok(
    salesSrc.includes("hasQuery && suggestions.length > 0 && (showSuggestions || !productId)"),
    "Pressing Enter in Sales item search must select the matched/highlighted product and advance to the next input"
  );
});
