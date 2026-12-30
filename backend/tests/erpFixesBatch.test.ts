import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as any).React = React;

import InvoiceModal from "../../frontend/src/app/components/InvoiceModal.tsx";
import { buildInvoicePdf } from "../../frontend/src/app/utils/invoicePdf.ts";
import { getInvoiceDocumentTitle } from "../../frontend/src/app/utils/invoiceSealUtils.ts";
import {
  buildInvoiceViberMessage,
  sendInvoiceDirectToViber,
} from "../../frontend/src/app/utils/viberDirect.ts";
import {
  getShipmentExpenseLedgers,
  matchPdfItemToCreatedProduct,
} from "../../frontend/src/app/utils/costingUtils.ts";
import {
  convertElementValueToUppercase,
  isUppercaseEligibleElement,
} from "../../frontend/src/app/utils/uppercaseMode.ts";
import type { Product, StockEntry } from "../../frontend/src/app/types.ts";

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: "p_ginger",
    name: "GINGER-10X1-CHINA",
    category: "Produce",
    unit: "CASE",
    packingType: "10KG-CASE",
    buyPrice: 350,
    sellPrice: 450,
    gstPercent: 0,
    isPerishable: true,
    expiryDays: 365,
    stock: 100,
    godownStocks: { CGD: 100 },
  },
  {
    id: "p_nescafe",
    name: "NESCAFE CLASSIC 12X200G",
    category: "Beverages",
    unit: "PKT",
    packingType: "12PKT CASE",
    buyPrice: 2800,
    sellPrice: 3666.67,
    gstPercent: 8,
    isPerishable: false,
    expiryDays: 365,
    stock: 20,
    godownStocks: { CGD: 20 },
  },
];

function makeDoc(overrides: Partial<StockEntry>): StockEntry {
  return {
    id: "doc_1",
    invoiceNo: "INV-1001",
    productId: "p_ginger",
    godown: "CGD",
    type: "out",
    subType: "billing",
    quantity: 2,
    pricePerUnit: 450,
    date: "2026-12-28",
    partner: "BANDAHAGE",
    note: "",
    paymentType: "cash",
    subTotal: 900,
    grandTotal: 900,
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        quantity: 2,
        pricePerUnit: 450,
        gstPercent: 0,
        subTotal: 900,
        grandTotal: 900,
      },
    ],
    ...overrides,
  };
}

test("1. All document types show their exact own heading in InvoiceModal, PDF, and Viber", async () => {
  const cases: Array<{ entry: Partial<StockEntry>; modalHeading: string; upperHeading: string }> = [
    { entry: { invoiceNo: "QTN-584096", subType: "quotation", type: "out" }, modalHeading: "Sales Quotation", upperHeading: "SALES QUOTATION" },
    { entry: { invoiceNo: "QTN-999111", subType: "sales-quotation", type: "out" }, modalHeading: "Sales Quotation", upperHeading: "SALES QUOTATION" },
    { entry: { invoiceNo: "DN-1001", subType: "delivery_note", type: "out" }, modalHeading: "Delivery Note", upperHeading: "DELIVERY NOTE" },
    { entry: { invoiceNo: "GRN-1001", subType: "grn", type: "in" }, modalHeading: "Goods Receipt Note (GRN)", upperHeading: "GOODS RECEIPT NOTE (GRN)" },
    { entry: { invoiceNo: "PO-1001", subType: "purchase_order", type: "in" }, modalHeading: "Purchase Order", upperHeading: "PURCHASE ORDER" },
    { entry: { invoiceNo: "DRN-1001", subType: "debit_note", type: "out" }, modalHeading: "Debit Note", upperHeading: "DEBIT NOTE" },
    { entry: { invoiceNo: "CRN-1001", subType: "credit_note", type: "in" }, modalHeading: "Credit Note", upperHeading: "CREDIT NOTE" },
    { entry: { invoiceNo: "LOG-1001", subType: "logistics", type: "in" }, modalHeading: "Logistics Shipment", upperHeading: "LOGISTICS SHIPMENT" },
    { entry: { invoiceNo: "TRF-1001", subType: "stock_transfer", type: "out" }, modalHeading: "Stock Transfer", upperHeading: "STOCK TRANSFER" },
    { entry: { invoiceNo: "INV-1001", subType: "billing", type: "out" }, modalHeading: "TAX INVOICE", upperHeading: "TAX INVOICE" },
    { entry: { invoiceNo: "PUR-1001", subType: "billing", type: "in" }, modalHeading: "Purchase Invoice", upperHeading: "PURCHASE INVOICE" },
  ];

  for (const c of cases) {
    const doc = makeDoc(c.entry);
    assert.equal(getInvoiceDocumentTitle(doc), c.modalHeading);
    assert.equal(getInvoiceDocumentTitle(doc, { uppercase: true }), c.upperHeading);

    const html = renderToStaticMarkup(
      React.createElement(InvoiceModal, {
        isOpen: true,
        onClose: () => {},
        invoice: doc,
        products: SAMPLE_PRODUCTS,
        activeCompanyId: "city_sales",
      })
    );
    assert.ok(html.includes(c.modalHeading), `InvoiceModal must show "${c.modalHeading}"`);
    assert.ok(!html.includes("Sales Invoice"), `InvoiceModal must never fall back to "Sales Invoice" for ${c.modalHeading}`);

    const pdf = await buildInvoicePdf(doc, SAMPLE_PRODUCTS, "city_sales");
    const pdfText = JSON.stringify((pdf.internal as any).pages)
      .replace(/\\\\\(/g, "(")
      .replace(/\\\\\)/g, ")");
    assert.ok(pdfText.includes(c.upperHeading), `PDF must show "${c.upperHeading}"`);

    const viberMsg = buildInvoiceViberMessage({
      invoice: doc,
      products: SAMPLE_PRODUCTS,
      activeCompanyId: "city_sales",
    });
    assert.ok(viberMsg.includes(c.upperHeading), `Viber message must show "${c.upperHeading}"`);
  }
});

test("2. Auto Capital Letters (AA) utility converts eligible text fields and skips email/password/url", () => {
  const makeFakeInput = (props: Record<string, any>) => ({
    tagName: props.tagName || "INPUT",
    type: props.type ?? "text",
    id: props.id || "",
    name: props.name || "",
    value: props.value || "",
    disabled: Boolean(props.disabled),
    readOnly: Boolean(props.readOnly),
    selectionStart: props.value ? props.value.length : 0,
    selectionEnd: props.value ? props.value.length : 0,
    setSelectionRange(s: number, e: number) {
      this.selectionStart = s;
      this.selectionEnd = e;
    },
    getAttribute(attr: string) {
      return props[attr] || "";
    },
    closest() {
      return props.noUpper ? {} : null;
    },
  });

  const textInput = makeFakeInput({ type: "text", value: "bandahage cafe" });
  assert.equal(isUppercaseEligibleElement(textInput as any), true);
  assert.equal(convertElementValueToUppercase(textInput as any), true);
  assert.equal(textInput.value, "BANDAHAGE CAFE");

  const emailInput = makeFakeInput({ type: "email", value: "sales@citysales.mv" });
  assert.equal(isUppercaseEligibleElement(emailInput as any), false);

  const passInput = makeFakeInput({ type: "password", value: "Secret123" });
  assert.equal(isUppercaseEligibleElement(passInput as any), false);

  const usernameInput = makeFakeInput({ type: "text", name: "username", value: "admin" });
  assert.equal(isUppercaseEligibleElement(usernameInput as any), false);

  const optedOut = makeFakeInput({ type: "text", noUpper: true, value: "keep" });
  assert.equal(isUppercaseEligibleElement(optedOut as any), false);

  const topHeaderSrc = fs.readFileSync(
    path.resolve("frontend/src/app/components/layout/TopHeader.tsx"),
    "utf8"
  );
  assert.ok(topHeaderSrc.includes("onToggleUppercaseMode"), "TopHeader must render AA uppercase toggle");
});

test("3. Costing PDF matching maps to created products, removes dual datalist, and filters strictly to Shipment Expenses group", () => {
  // 3A. PDF product matching against created catalog
  const match1 = matchPdfItemToCreatedProduct("Fresh Ginger 10x1 China 10KG", SAMPLE_PRODUCTS);
  assert.equal(match1.matchedProduct?.id, "p_ginger");

  const match2 = matchPdfItemToCreatedProduct("Nescafe Classic 12x200g Case", SAMPLE_PRODUCTS);
  assert.equal(match2.matchedProduct?.id, "p_nescafe");

  const unmatched = matchPdfItemToCreatedProduct("Completely Unknown ZZZ Widget 999", SAMPLE_PRODUCTS);
  assert.equal(unmatched.matchedProduct, null);

  // 3B. Shipment Expenses ledger filtering (zero hardcoded expenses)
  const ledgers = [
    { id: "l1", name: "Ocean Freight BML", group: "Shipment Expenses" },
    { id: "l2", name: "Customs Duty Male", group: "shipment expenses" },
    { id: "l3", name: "Office Rent", group: "Indirect Expenses" },
    { id: "l4", name: "Sales Cash", group: "Cash-in-Hand" },
    { id: "l5", name: "Port Clearance Fee", group: "GRP-SHIP" },
  ];
  const groups = [
    { id: "GRP-SHIP", code: "SHP", name: "Shipment Expenses", type: "Expense" },
    { id: "GRP-IND", code: "IND", name: "Indirect Expenses", type: "Expense" },
  ];

  const shipmentOnly = getShipmentExpenseLedgers(ledgers, groups);
  assert.deepEqual(
    shipmentOnly.map((l) => l.name),
    ["Customs Duty Male", "Ocean Freight BML", "Port Clearance Fee"]
  );
  assert.deepEqual(getShipmentExpenseLedgers([], groups), []);

  // 3C. CostingPage has ZERO hardcoded FEE_OPTIONS and ZERO <datalist> dual dropdowns
  const costingSrc = fs.readFileSync(
    path.resolve("frontend/src/app/pages/CostingPage.tsx"),
    "utf8"
  );
  assert.ok(!costingSrc.includes("FEE_OPTIONS"), "Hardcoded FEE_OPTIONS must be removed from CostingPage");
  assert.ok(!costingSrc.includes("<datalist"), "Native <datalist> must be removed from CostingPage to avoid dual dropdowns");
  assert.ok(costingSrc.includes("getShipmentExpenseLedgers"), "CostingPage must load ledgers under Shipment Expenses group");
  assert.ok(costingSrc.includes("matchPdfItemToCreatedProduct"), "CostingPage must match PDF items to created products");
});

test("4. Ibrahim Cashier dummy user is completely removed from SalesPage and PurchasePage (even with empty mobile storage)", async () => {
  const salesSrc = fs.readFileSync(path.resolve("frontend/src/app/pages/SalesPage.tsx"), "utf8");
  const purchaseSrc = fs.readFileSync(path.resolve("frontend/src/app/pages/PurchasePage.tsx"), "utf8");
  const appSrc = fs.readFileSync(path.resolve("frontend/src/app/App.tsx"), "utf8");

  assert.doesNotMatch(salesSrc, /employeeName:\s*["']Ibrahim Cashier["']/);
  assert.doesNotMatch(purchaseSrc, /employeeName:\s*["']Ibrahim Cashier["']/);
  assert.ok(appSrc.includes("users={users}"), "App.tsx must pass live created users to SalesPage and PurchasePage");

  // Render SalesPage & PurchasePage with empty users (fresh mobile state) and verify no Ibrahim appears
  const emptyStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
  };
  (globalThis as any).localStorage = emptyStorage;
  (globalThis as any).window = globalThis;

  const { default: SalesPage } = await import("../../frontend/src/app/pages/SalesPage.tsx");
  const { default: PurchasePage } = await import("../../frontend/src/app/pages/PurchasePage.tsx");

  const salesHtml = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products: SAMPLE_PRODUCTS,
      customers: [],
      suppliers: [],
      entries: [],
      users: [{ id: "u_real_1", employeeName: "Hassan Ahmed", username: "hassan", role: "Sales" }],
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
  assert.ok(!salesHtml.includes("Ibrahim Cashier"));

  const purchaseHtml = renderToStaticMarkup(
    React.createElement(PurchasePage, {
      products: SAMPLE_PRODUCTS,
      suppliers: [],
      customers: [],
      entries: [],
      users: [{ id: "u_real_2", employeeName: "Aishath Nihad", username: "aishath", role: "Buyer" }],
      activeCompanyId: "city_sales",
      transactionType: "billing",
      paymentType: "cash",
      setPaymentType: () => {},
      isInvoiceOpen: false,
      onAddEntry: async () => null,
      onAddSupplier: async () => null,
      viewMode: "new",
      setViewMode: () => {},
    })
  );
  assert.ok(!purchaseHtml.includes("Ibrahim Cashier"));
});

test("5. 1-click Viber opens direct customer chat URL cleanly without OS share-sheet hijack or download collision", async () => {
  const viberSrc = fs.readFileSync(path.resolve("frontend/src/app/utils/viberDirect.ts"), "utf8");
  const modalSrc = fs.readFileSync(path.resolve("frontend/src/app/components/InvoiceModal.tsx"), "utf8");

  assert.ok(viberSrc.includes("prepareInvoicePdfForViber"), "viberDirect must support PDF pre-warming for instant 1-click Viber launch");
  assert.ok(modalSrc.includes("prepareInvoicePdfForViber"), "InvoiceModal must pre-warm PDF on open so Send via Viber fires synchronously");
  const sendFnBody = viberSrc.slice(viberSrc.indexOf("export async function sendInvoiceDirectToViber"));
  assert.ok(!sendFnBody.includes("navigator.share("), "1-click sendInvoiceDirectToViber must open customer's direct Viber chat instead of generic OS share sheet");

  // Direct call with a saved customer phone returns viber://chat?number=%2B960...&draft=...
  const prevWin = (globalThis as any).window;
  let launchedHref = "";
  (globalThis as any).window = {
    location: {
      origin: "https://rjgoc.com",
      get href() {
        return launchedHref;
      },
      set href(v: string) {
        launchedHref = v;
      },
      assign(v: string) {
        launchedHref = v;
      },
    },
  };
  try {
    const res = await sendInvoiceDirectToViber({
      invoice: makeDoc({ invoiceNo: "INV-777", partner: "BANDAHAGE", partnerPhone: "7776831" }),
      products: SAMPLE_PRODUCTS,
      customers: [{ id: "c1", name: "BANDAHAGE", address: "Male", phone: "7776831", gstNo: "" }],
      activeCompanyId: "city_sales",
    });
    assert.equal(res.status, "opened");
    assert.equal(res.phone, "+9607776831");
    assert.ok(res.viberUrl.startsWith("viber://chat?number=%2B9607776831&draft="));
    assert.equal(launchedHref, res.viberUrl);
  } finally {
    (globalThis as any).window = prevWin;
  }
});

test("6. LoginPage starts with completely blank Merchant ID and Clerk Passkey fields (no prefilled or hardcoded admin password)", async () => {
  const loginSrc = fs.readFileSync(path.resolve("frontend/src/app/pages/LoginPage.tsx"), "utf8");
  assert.doesNotMatch(loginSrc, /useState\(\s*["']admin["']\s*\)/, "LoginPage must never prefill admin credentials");
  assert.doesNotMatch(loginSrc, /password\s*===\s*["']admin["']/, "LoginPage must not hardcode admin/admin bypass on client");
  assert.ok(!loginSrc.includes("abd@11"), "Admin password must never appear in plaintext inside frontend LoginPage");

  const { default: LoginPage } = await import("../../frontend/src/app/pages/LoginPage.tsx");
  const html = renderToStaticMarkup(React.createElement(LoginPage, { onLogin: () => {} }));
  assert.ok(!html.toLowerCase().includes('value="admin"'), "Rendered LoginPage must not contain prefilled admin value");
  assert.match(html, /id="login-username"[^>]*value=""/, "Username input must render blank");
  assert.match(html, /id="login-password"[^>]*value=""/, "Password input must render blank");
  assert.match(html, /autoComplete="off"/i, "Login form/username should disable autoComplete");

  const { verifyOwnerAdminPassword } = await import("../routes/users.routes.ts");
  assert.equal(verifyOwnerAdminPassword("admin"), false, "Old password 'admin' must be rejected");
  assert.equal(verifyOwnerAdminPassword("abd@11"), true, "New admin password must be accepted");
  assert.equal(verifyOwnerAdminPassword("wrong"), false, "Wrong password must be rejected");
});
