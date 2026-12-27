import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  getPullableDeliveryNotes,
  getPullableQuotations,
} from "../../frontend/src/app/utils/quotationHoldUtils";

(globalThis as any).React = React;
if (typeof (globalThis as any).localStorage === "undefined") {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => mem.set(k, String(v)),
    removeItem: (k: string) => mem.delete(k),
    clear: () => mem.clear(),
  };
  (globalThis as any).localStorage = storage;
  (globalThis as any).sessionStorage = storage;
}

test("GodownsPage and InventoryPage Godown badges show BOTH base quantity and packing type quantities", async () => {
  const product: any = {
    id: "p_onion",
    name: "ONION-25X1-BAG",
    category: "Vegetables",
    unit: "kg",
    packingTypes: ["1KG", "10KG-BAG", "25KG-BAG", "100G"],
    stock: 50,
    godownStocks: { CGD: 50 },
    buyPrice: 16,
    sellPrice: 20,
    isPerishable: false,
    expiryDays: 0,
  };

  const GodownsPage = (await import("../../frontend/src/app/pages/GodownsPage")).default;
  const godownHtml = renderToStaticMarkup(
    React.createElement(GodownsPage, {
      products: [product],
      analytics: null,
      activeCompanyId: "city_sales",
    })
  );

  // Base quantity + all packing type quantities appear in GodownsPage
  assert.ok(godownHtml.includes("50 kg"), "GodownsPage should display base quantity (50 kg)");
  assert.ok(godownHtml.includes("25KG-BAG:"), "GodownsPage should display 25KG-BAG packing quantity");
  assert.ok(godownHtml.includes("10KG-BAG:"), "GodownsPage should display 10KG-BAG packing quantity");
  assert.ok(godownHtml.includes("1KG:"), "GodownsPage should display 1KG packing quantity");
  assert.ok(godownHtml.includes("100G:"), "GodownsPage should display 100G packing quantity");

  const InventoryPage = (await import("../../frontend/src/app/pages/InventoryPage")).default;
  const invHtml = renderToStaticMarkup(
    React.createElement(InventoryPage, {
      products: [product],
      entries: [],
      onAddProduct: async () => true,
      activeCompanyId: "city_sales",
    })
  );
  // Inventory godown pill includes both base qty (50 kg) and packing qty (25KG-BAG: 2)
  assert.ok(invHtml.includes("(50 kg)"), "InventoryPage godown badge should show base qty");
  assert.ok(invHtml.includes("25KG-BAG: 2"), "InventoryPage godown badge should show packing type qty");
});

test("Quotation Hold Stock defaults to OFF (optional only, not enabled by default)", async () => {
  const SalesPage = (await import("../../frontend/src/app/pages/SalesPage")).default;
  const html = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products: [],
      customers: [],
      suppliers: [],
      entries: [],
      activeCompanyId: "city_sales",
      transactionType: "quotation",
      paymentType: "cash",
      setPaymentType: () => {},
      isInvoiceOpen: false,
      onAddEntry: async () => null,
      onAddCustomer: async () => null,
      viewMode: "new",
      setViewMode: () => {},
    })
  );

  assert.ok(
    html.includes("HOLD THE STOCK (OPTIONAL): OFF"),
    "Quotation Hold Stock button should start OFF (optional) by default"
  );
  assert.equal(
    html.includes("HOLD THE STOCK: ON"),
    false,
    "Quotation Hold Stock must NOT be ON by default"
  );

  const salesSrc = fs.readFileSync(
    path.join(process.cwd(), "frontend/src/app/pages/SalesPage.tsx"),
    "utf8"
  );
  assert.match(salesSrc, /useState<boolean>\(false\)/);
  assert.match(salesSrc, /setHoldStock\(false\)/);
  assert.match(salesSrc, /setHoldStock\(Boolean\(activeEditRecord\.holdStock\)\)/);
});

test("Billing Pull Quotation and Pull Delivery Note show ONLY same-company (branch + selected customer) records", async () => {
  const entries: any[] = [
    {
      id: "q_city_hafil",
      invoiceNo: "QTN-1001",
      type: "out",
      subType: "quotation",
      date: "2026-12-26",
      partner: "HAFIL INVESTMENT",
      companyId: "city_sales",
      holdStock: false,
      quotationStatus: "active",
      grandTotal: 1500,
    },
    {
      id: "q_city_vatoll",
      invoiceNo: "QTN-1002",
      type: "out",
      subType: "quotation",
      date: "2026-12-26",
      partner: "V ATOLL FIHARA",
      companyId: "city_sales",
      holdStock: false,
      quotationStatus: "active",
      grandTotal: 2500,
    },
    {
      id: "q_other_branch",
      invoiceNo: "QTN-9999",
      type: "out",
      subType: "quotation",
      date: "2026-12-26",
      partner: "HAFIL INVESTMENT",
      companyId: "fb_evening",
      holdStock: false,
      quotationStatus: "active",
      grandTotal: 9900,
    },
    {
      id: "dn_city_hafil",
      invoiceNo: "DN-2001",
      type: "out",
      subType: "delivery_note",
      date: "2026-12-26",
      partner: "HAFIL INVESTMENT",
      companyId: "city_sales",
      note: "Manual dispatch",
      grandTotal: 1200,
    },
    {
      id: "dn_city_llcafe",
      invoiceNo: "DN-2002",
      type: "out",
      subType: "delivery_note",
      date: "2026-12-26",
      partner: "L L CAFE",
      companyId: "city_sales",
      note: "Manual dispatch",
      grandTotal: 800,
    },
    {
      id: "dn_other_branch",
      invoiceNo: "DN-9999",
      type: "out",
      subType: "delivery_note",
      date: "2026-12-26",
      partner: "HAFIL INVESTMENT",
      companyId: "fb_evening",
      note: "Manual dispatch",
      grandTotal: 5000,
    },
  ];

  // Branch filtering: city_sales never sees fb_evening's QTN-9999 or DN-9999
  const cityQtns = getPullableQuotations(entries, { activeCompanyId: "city_sales" });
  assert.deepEqual(
    cityQtns.map((q) => q.id),
    ["q_city_hafil", "q_city_vatoll"]
  );
  const cityDns = getPullableDeliveryNotes(entries, { activeCompanyId: "city_sales" });
  assert.deepEqual(
    cityDns.map((d) => d.id),
    ["dn_city_hafil", "dn_city_llcafe"]
  );

  // Customer/company filtering inside Billing: selecting HAFIL INVESTMENT shows ONLY HAFIL's QTN & DN
  const hafilQtns = getPullableQuotations(entries, {
    activeCompanyId: "city_sales",
    customerName: "  hafil   investment ",
  });
  assert.deepEqual(hafilQtns.map((q) => q.id), ["q_city_hafil"]);

  const hafilDns = getPullableDeliveryNotes(entries, {
    activeCompanyId: "city_sales",
    customerName: "HAFIL INVESTMENT",
  });
  assert.deepEqual(hafilDns.map((d) => d.id), ["dn_city_hafil"]);

  // Selecting a customer with no active quotations/DNs shows 0
  assert.equal(
    getPullableQuotations(entries, { activeCompanyId: "city_sales", customerName: "L L CAFE" }).length,
    0
  );

  // SSR Billing render with NO customer selected hides Pull Quotation & Pull Delivery Note completely
  const SalesPage = (await import("../../frontend/src/app/pages/SalesPage")).default;
  (globalThis as any).localStorage.clear();
  const billingNoCustomerHtml = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products: [],
      customers: [{ id: "c1", name: "HAFIL INVESTMENT", phone: "+9607771111" } as any],
      suppliers: [],
      entries,
      activeCompanyId: "city_sales",
      transactionType: "billing",
      paymentType: "cash",
      setPaymentType: () => {},
      isInvoiceOpen: false,
      onAddEntry: async () => null,
      onAddCustomer: async () => null,
      viewMode: "new",
      setViewMode: () => {},
    })
  );
  assert.equal(
    billingNoCustomerHtml.includes("PULL QUOTATION"),
    false,
    "Billing Pull Quotation must stay hidden until a customer with quotations is selected"
  );
  assert.equal(
    billingNoCustomerHtml.includes("PULL DELIVERY NOTE"),
    false,
    "Billing Pull Delivery Note must stay hidden until a customer with delivery notes is selected"
  );

  // SSR Billing render with HAFIL INVESTMENT selected shows ONLY HAFIL's 1 city_sales quotation & 1 city_sales DN (excluding fb_evening's QTN-9999 & DN-9999 and other customers)
  (globalThis as any).localStorage.setItem(
    "rjgoc_draft:default:anon:sales.city_sales.billing.customerSearch",
    JSON.stringify("HAFIL INVESTMENT")
  );
  const billingHafilHtml = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products: [],
      customers: [{ id: "c1", name: "HAFIL INVESTMENT", phone: "+9607771111" } as any],
      suppliers: [],
      entries,
      activeCompanyId: "city_sales",
      transactionType: "billing",
      paymentType: "cash",
      setPaymentType: () => {},
      isInvoiceOpen: false,
      onAddEntry: async () => null,
      onAddCustomer: async () => null,
      viewMode: "new",
      setViewMode: () => {},
    })
  );
  (globalThis as any).localStorage.clear();
  assert.ok(
    billingHafilHtml.includes("-- Select Quotation (1) --"),
    "Billing Pull Quotation should count only HAFIL INVESTMENT's 1 active-company quotation"
  );
  assert.ok(
    billingHafilHtml.includes("-- Select Delivery Note (1) --"),
    "Billing Pull Delivery Note should count only HAFIL INVESTMENT's 1 active-company delivery note"
  );
  assert.equal(billingHafilHtml.includes("QTN-9999"), false, "Other company quotation must NOT appear in Billing");
  assert.equal(billingHafilHtml.includes("DN-9999"), false, "Other company delivery note must NOT appear in Billing");
});
