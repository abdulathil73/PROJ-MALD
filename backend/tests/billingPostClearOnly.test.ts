import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  formatTopLineTotalDisplay,
  getDefaultCreditDueDateIso,
  getLocalTodayIso,
  hasUnpostedPurchaseDraft,
  hasUnpostedSalesDraft,
} from "../../frontend/src/app/utils/billingFormStateUtils.ts";
import { clearDraft, hasDraft } from "../../frontend/src/app/utils/useDraftState.ts";

function ensureMemoryStorage() {
  if (typeof (globalThis as any).localStorage === "undefined") {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
      setItem: (k: string, v: string) => mem.set(k, String(v)),
      removeItem: (k: string) => mem.delete(k),
      clear: () => mem.clear(),
      get length() {
        return mem.size;
      },
      key: (i: number) => Array.from(mem.keys())[i] ?? null,
    };
    (globalThis as any).localStorage = storage;
    (globalThis as any).sessionStorage = storage;
  }
  (globalThis as any).localStorage.clear();
  (globalThis as any).sessionStorage.clear();
}

test("1. billingFormStateUtils detects unposted drafts accurately and renders empty top Total when 0", () => {
  assert.equal(formatTopLineTotalDisplay(null, 0), "");
  assert.equal(formatTopLineTotalDisplay(null, -5), "");
  assert.equal(formatTopLineTotalDisplay(null, 450), "450.00");
  assert.equal(formatTopLineTotalDisplay("123.", 450), "123.");

  const fixedDate = new Date(2027, 0, 2, 12, 0, 0);
  assert.equal(getLocalTodayIso(fixedDate), "2027-01-02");
  assert.equal(getDefaultCreditDueDateIso(30, fixedDate), "2027-02-01");

  // Fresh Cash Sales Billing with auto-default CASH is NOT considered an unposted draft
  assert.equal(
    hasUnpostedSalesDraft({
      transactionType: "billing",
      paymentType: "cash",
      cartLength: 0,
      customerSearch: "CASH",
      isAutoDefaultCashCustomer: true,
    }),
    false
  );

  // Typing a customer, item, godown, qty, or adding cart items IS an unposted draft
  assert.equal(
    hasUnpostedSalesDraft({
      transactionType: "billing",
      paymentType: "cash",
      cartLength: 0,
      customerSearch: "DINER POINT",
      isAutoDefaultCashCustomer: false,
    }),
    true
  );
  assert.equal(
    hasUnpostedSalesDraft({
      transactionType: "billing",
      paymentType: "cash",
      cartLength: 0,
      customerSearch: "CASH",
      isAutoDefaultCashCustomer: true,
      productSearch: "GINGER",
    }),
    true
  );
  assert.equal(
    hasUnpostedSalesDraft({
      transactionType: "billing",
      paymentType: "credit",
      cartLength: 1,
    }),
    true
  );
  // Active edit of an existing posted bill is edit mode, not a new unposted draft
  assert.equal(
    hasUnpostedSalesDraft({
      editingEntryId: "entry_123",
      transactionType: "billing",
      paymentType: "credit",
      cartLength: 3,
      customerSearch: "Blue Light Kitchen",
    }),
    false
  );

  // Purchase draft checks
  assert.equal(hasUnpostedPurchaseDraft({ cartLength: 0 }), false);
  assert.equal(hasUnpostedPurchaseDraft({ cartLength: 0, supplierSearch: "MWI TRADERS" }), true);
  assert.equal(hasUnpostedPurchaseDraft({ cartLength: 0, godown: "CGD" }), true);
  assert.equal(hasUnpostedPurchaseDraft({ cartLength: 0, supplierInvoiceNo: "SUP-99" }), true);
  assert.equal(hasUnpostedPurchaseDraft({ editingEntryId: "entry_p1", cartLength: 2, supplierSearch: "MWI" }), false);
});

test("2. clearDraft removes all persisted keys under the posted scope without touching other scopes", () => {
  ensureMemoryStorage();
  localStorage.setItem("active_company_id", "city_sales");
  localStorage.setItem("active_user_session", JSON.stringify({ id: "u1", username: "iqbal" }));

  const salesScope = "sales.city_sales.billing";
  const purchaseScope = "purchase.city_sales.billing";
  localStorage.setItem(`rjgoc_draft:city_sales:u1:${salesScope}.customerSearch`, JSON.stringify("DINER POINT"));
  localStorage.setItem(`rjgoc_draft:city_sales:u1:${salesScope}.item.godown`, JSON.stringify("CGD"));
  localStorage.setItem(`rjgoc_draft:city_sales:u1:${purchaseScope}.supplierSearch`, JSON.stringify("MWI TRADERS"));

  assert.equal(hasDraft(salesScope), true);
  assert.equal(hasDraft(purchaseScope), true);

  clearDraft(salesScope);

  assert.equal(hasDraft(salesScope), false, "Posted Sales scope draft must be completely removed");
  assert.equal(hasDraft(purchaseScope), true, "Unposted Purchase scope draft must remain untouched");
});

test("3. App.tsx, SalesPage.tsx, and PurchasePage.tsx only clear inputs when a bill is actually posted", () => {
  const appSrc = fs.readFileSync(path.resolve("frontend/src/app/App.tsx"), "utf8");
  const salesSrc = fs.readFileSync(path.resolve("frontend/src/app/pages/SalesPage.tsx"), "utf8");
  const purchaseSrc = fs.readFileSync(path.resolve("frontend/src/app/pages/PurchasePage.tsx"), "utf8");

  // App.tsx: POST /api/entries must execute BEFORE local stock update and return null on failure
  const postIdx = appSrc.indexOf('const primaryRes = await fetch("/api/entries"');
  const stockMutIdx = appSrc.indexOf("setProducts(updatedProducts);", postIdx > 0 ? 2900 : 0);
  assert.ok(postIdx > 0, "App.tsx must POST /api/entries");
  assert.ok(
    appSrc.includes('toast.error(`Bill was NOT posted:'),
    "App.tsx must report failed POST and return null without clearing form inputs"
  );
  assert.ok(
    stockMutIdx > postIdx,
    "App.tsx must only mutate local product stock AFTER PostgreSQL confirms the bill is posted"
  );

  // SalesPage.tsx: clearSalesForm must clear EVERY input box + call clearDraft(__draftScope)
  const salesClearStart = salesSrc.indexOf("const clearSalesForm = () => {");
  const salesClearEnd = salesSrc.indexOf("const hasUnpostedDraft =", salesClearStart);
  const salesClearBody = salesSrc.slice(salesClearStart, salesClearEnd);
  for (const snippet of [
    "clearDraft(__draftScope)",
    'setGodown("")',
    'setGodownSearch("")',
    'setItemExpiryDate("")',
    'setPackingType("")',
    'setProductSearch("")',
    'setQuantity("")',
    'setRate("")',
    'setCustomPrice("")',
    'setNote("")',
    'setSalesPerson("")',
    'setCustomerViberNumber("")',
    'setDiscountVal("")',
    'setSalesPriceTier("none")',
    'setCashTendered("")',
    "setDate(getLocalTodayIso())",
    "setDueDate(getDefaultCreditDueDateIso(30))",
    "setEditingTopTotalRaw(null)",
    "setEditingLineTotal(null)",
    "setEditingGrandTotalRaw(null)",
  ]) {
    assert.ok(salesClearBody.includes(snippet), `clearSalesForm must include ${snippet}`);
  }

  // SalesPage.tsx: handleStartNew must NOT call clearSalesForm unconditionally (only when editingEntryId is set)
  const salesStartStart = salesSrc.indexOf("const handleStartNew = () => {");
  const salesStartEnd = salesSrc.indexOf("};", salesStartStart) + 2;
  const salesStartBody = salesSrc.slice(salesStartStart, salesStartEnd);
  assert.ok(
    salesStartBody.includes("if (editingEntryId)"),
    "SalesPage handleStartNew must preserve unposted draft bills and only clear when exiting edit mode"
  );

  // SalesPage.tsx: scanner ribbon item inputs must persist in useDraftState
  assert.ok(salesSrc.includes('useDraftState(`${__draftScope}.item.productSearch`'));
  assert.ok(salesSrc.includes('useDraftState<Godown>(`${__draftScope}.item.godown`'));
  assert.ok(salesSrc.includes('useDraftState(`${__draftScope}.item.quantity`'));
  assert.ok(salesSrc.includes('useDraftState(`${__draftScope}.item.rate`'));

  // PurchasePage.tsx: clearPurchaseForm must clear EVERY input box + call clearDraft(__draftScope)
  const purClearStart = purchaseSrc.indexOf("const clearPurchaseForm = () => {");
  const purClearEnd = purchaseSrc.indexOf("const hasUnpostedDraft =", purClearStart);
  const purClearBody = purchaseSrc.slice(purClearStart, purClearEnd);
  for (const snippet of [
    "clearDraft(__draftScope)",
    'setGodown("")',
    'setItemExpiryDate("")',
    'setPackingType("")',
    'setProductSearch("")',
    'setQuantity("")',
    'setRate("")',
    'setNote("")',
    'setSupplierInvoiceNo("")',
    'setPurchasePerson("")',
    'setSupplierSearch("")',
    'setPurchaseCurrency("MVR")',
    "setDate(getLocalTodayIso())",
    "setDueDate(getDefaultCreditDueDateIso(30))",
    "setEditingTopTotalRaw(null)",
    "setEditingLineTotal(null)",
    "setEditingGrandTotalRaw(null)",
  ]) {
    assert.ok(purClearBody.includes(snippet), `clearPurchaseForm must include ${snippet}`);
  }

  // PurchasePage.tsx: handleStartNew must NOT clear unposted draft bills
  const purStartStart = purchaseSrc.indexOf("const handleStartNew = () => {");
  const purStartEnd = purchaseSrc.indexOf("};", purStartStart) + 2;
  const purStartBody = purchaseSrc.slice(purStartStart, purStartEnd);
  assert.ok(
    purStartBody.includes("if (editingEntryId)"),
    "PurchasePage handleStartNew must preserve unposted draft bills and only clear when exiting edit mode"
  );

  // PurchasePage.tsx: must NOT auto-fill Godown when empty or reset paymentType to cash on remount
  assert.equal(
    purchaseSrc.includes("setGodown(availableGodowns[0])"),
    false,
    "PurchasePage must not force-fill Godown when no product is selected"
  );
  assert.equal(
    purchaseSrc.includes('setGodown(companyGodownsList[0] || "")'),
    false,
    "PurchasePage must leave Godown empty after adding/cancelling items"
  );
  assert.ok(purchaseSrc.includes('useDraftState(`${__draftScope}.item.productSearch`'));
  assert.ok(purchaseSrc.includes('useDraftState<Godown>(`${__draftScope}.item.godown`'));
});

test("4. SSR render: fresh Sales & Purchase billing forms have empty item/total/godown inputs, and History shows Resume Draft when unposted draft exists", async () => {
  ensureMemoryStorage();
  localStorage.setItem("active_company_id", "city_sales");
  localStorage.setItem("active_user_session", JSON.stringify({ id: "u1", username: "iqbal" }));

  const SalesPage = (await import("../../frontend/src/app/pages/SalesPage.tsx")).default;
  const PurchasePage = (await import("../../frontend/src/app/pages/PurchasePage.tsx")).default;

  // Fresh Purchase Billing: Top Total Rate, Godown, Supplier, Remarks, Staff, Supplier Inv # must all be empty
  const freshPurchaseHtml = renderToStaticMarkup(
    React.createElement(PurchasePage, {
      products: [],
      suppliers: [],
      customers: [],
      entries: [],
      users: [],
      activeCompanyId: "city_sales",
      onAddEntry: async () => null,
      onAddSupplier: async () => null,
      isInvoiceOpen: false,
      paymentType: "cash",
      setPaymentType: () => {},
      transactionType: "billing",
      viewMode: "new",
    })
  );
  assert.match(
    freshPurchaseHtml,
    /aria-label="Line Total Amount \(MVR\)"[^>]*value=""/,
    "Fresh Purchase Billing top Total Rate input must be empty"
  );
  assert.match(
    freshPurchaseHtml,
    /placeholder="Type to search Godown\.\.\."[^>]*value=""|value=""[^>]*placeholder="Type to search Godown\.\.\."/,
    "Fresh Purchase Billing Godown input must be empty"
  );

  // Fresh Sales Billing (Credit): Top Total input and Customer input must both be empty
  const freshSalesHtml = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products: [],
      customers: [],
      suppliers: [],
      entries: [],
      users: [],
      activeCompanyId: "city_sales",
      onAddEntry: async () => null,
      onAddCustomer: async () => null,
      isInvoiceOpen: false,
      paymentType: "credit",
      setPaymentType: () => {},
      transactionType: "billing",
      viewMode: "new",
    })
  );
  assert.match(
    freshSalesHtml,
    /aria-label="Line Total Amount"[^>]*value=""/,
    "Fresh Sales Billing top Total input must be empty"
  );

  // Seed unposted draft in localStorage -> History button must offer Resume Draft instead of wiping it
  localStorage.setItem(
    "rjgoc_draft:city_sales:u1:sales.city_sales.billing.cartItems",
    JSON.stringify([{ productId: "p1", godown: "CGD", quantity: 2, pricePerUnit: 100, gstPercent: 0, subTotal: 200, grandTotal: 200 }])
  );
  localStorage.setItem(
    "rjgoc_draft:city_sales:u1:purchase.city_sales.billing.cartItems",
    JSON.stringify([{ productId: "p1", godown: "CGD", quantity: 5, pricePerUnit: 50, gstPercent: 0, subTotal: 250, grandTotal: 250 }])
  );

  const salesHistoryWithDraft = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products: [],
      customers: [],
      suppliers: [],
      entries: [],
      users: [],
      activeCompanyId: "city_sales",
      onAddEntry: async () => null,
      onAddCustomer: async () => null,
      isInvoiceOpen: false,
      paymentType: "cash",
      setPaymentType: () => {},
      transactionType: "billing",
      viewMode: "history",
    })
  );
  assert.ok(
    salesHistoryWithDraft.includes("Resume Draft Sales Bill (1)"),
    "Sales History must show Resume Draft Sales Bill (1) when an unposted draft exists"
  );

  const purchaseHistoryWithDraft = renderToStaticMarkup(
    React.createElement(PurchasePage, {
      products: [],
      suppliers: [],
      customers: [],
      entries: [],
      users: [],
      activeCompanyId: "city_sales",
      onAddEntry: async () => null,
      onAddSupplier: async () => null,
      isInvoiceOpen: false,
      paymentType: "cash",
      setPaymentType: () => {},
      transactionType: "billing",
      viewMode: "history",
    })
  );
  assert.ok(
    purchaseHistoryWithDraft.includes("Resume Draft Purchase Bill (1)"),
    "Purchase History must show Resume Draft Purchase Bill (1) when an unposted draft exists"
  );
});
