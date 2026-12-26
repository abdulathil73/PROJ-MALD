import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Allow TSX components written with automatic JSX runtime to render under tsx in Node
(globalThis as any).React = React;

import { PRECONFIGURED_COMPANIES, fmtAmount, formatDocumentReference } from "../../frontend/src/app/utils/appUtils.ts";
import { resolveCustomerViberPhone, buildInvoiceViberMessage } from "../../frontend/src/app/utils/viberDirect.ts";
import { resolveCreditFormCompanyProfile } from "../../frontend/src/app/utils/creditApplicationForm.ts";
import InvoiceModal from "../../frontend/src/app/components/InvoiceModal.tsx";
import DeliveryItemsTable from "../../frontend/src/app/components/DeliveryItemsTable.tsx";
import type { Customer, Product, StockEntry, Supplier } from "../../frontend/src/app/types.ts";

const CITY_SALES_OFFICIAL_ADDRESS = "M.MOOSUM BAHAARU, GROUND FLOOR, MALE";
const CITY_SALES_OFFICIAL_PHONE = "+960 756-2022/957-1424";
const CITY_SALES_OFFICIAL_TIN = "1142902GST501";

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: "p_nescafe",
    name: "NESCAFE-12X200G",
    category: "Beverages",
    unit: "PKT",
    packingType: "12PKT CASE",
    packingTypes: ["12PKT CASE", "1 PKT"],
    buyPrice: 2800,
    sellPrice: 3666.67,
    stock: 20,
    gstPercent: 8,
    godownStocks: { CGD: 20 },
  },
  {
    id: "p_onion",
    name: "ONION-25KG BAG",
    category: "Vegetables",
    unit: "kg",
    packingType: "25 KG BAG",
    packingTypes: ["25 KG BAG"],
    buyPrice: 400,
    sellPrice: 500,
    stock: 100,
    gstPercent: 0,
    godownStocks: { CGD: 100 },
  },
];

const SAMPLE_CUSTOMERS: Customer[] = [
  {
    id: "c_1",
    name: "L.L CAFE (ABUDULLAA SHAHEED)",
    phone: "+960 7771234",
    address: "M. STARLIGHT HOUSE, ORCHID MAGU, MALE'",
    gstNo: "1004178GST501",
  },
];

const SAMPLE_SUPPLIERS: Supplier[] = [
  {
    id: "s_1",
    name: "MWI TRADERS",
    phone: "+960 7792630",
    address: "BAITHUL MURAGAMUN MAGU, MALE'",
    gstNo: "1032832GST501",
    currency: "MVR",
  },
];

test("City Sales official address, phone, email, and TIN are configured everywhere", () => {
  const citySales = PRECONFIGURED_COMPANIES.find((c) => c.id === "city_sales");
  assert.ok(citySales, "city_sales should exist in PRECONFIGURED_COMPANIES");
  assert.equal(citySales.address, CITY_SALES_OFFICIAL_ADDRESS);
  assert.equal(citySales.phone, CITY_SALES_OFFICIAL_PHONE);
  assert.equal(citySales.gstNo, CITY_SALES_OFFICIAL_TIN);
  assert.equal(citySales.email, "sales.citysales@gmail.com");

  const creditProfile = resolveCreditFormCompanyProfile({ id: "city_sales", name: "City Sales Pvt Ltd" } as any);
  assert.equal(creditProfile.headerAddress, CITY_SALES_OFFICIAL_ADDRESS);
  assert.match(creditProfile.termsAddress, /M\.MOOSUM BAHAARU, GROUND FLOOR, MALE/);
  assert.equal(creditProfile.phone, CITY_SALES_OFFICIAL_PHONE);
  assert.equal(creditProfile.gstNo, CITY_SALES_OFFICIAL_TIN);
  assert.doesNotMatch(creditProfile.headerAddress, /Chaandhanee Magu/);
});

test("fmtAmount formats numbers cleanly with 1,000 comma separators", () => {
  assert.equal(fmtAmount(0), "0.00");
  assert.equal(fmtAmount(500), "500.00");
  assert.equal(fmtAmount(4460), "4,460.00");
  assert.equal(fmtAmount(1234567.8), "1,234,567.80");
  assert.equal(fmtAmount(-12500.5), "-12,500.50");
  assert.equal(fmtAmount("98765.432"), "98,765.43");
  assert.equal(fmtAmount(null), "0.00");
});

test("InvoiceModal Sales print bill shows City Sales address, Customer address, separate Packing Type, numeric-only Qty, and 1,000 separators", () => {
  const salesEntry: StockEntry = {
    id: "inv_1",
    invoiceNo: "INV-779221",
    type: "out",
    subType: "billing",
    date: "2026-12-26",
    partner: "L.L CAFE (ABUDULLAA SHAHEED)",
    paymentType: "cash",
    companyId: "city_sales",
    items: [
      {
        productId: "p_nescafe",
        godown: "CGD",
        quantity: 1,
        unit: "PKT",
        packingType: "12PKT CASE",
        pricePerUnit: 3666.67,
        gstPercent: 8,
        subTotal: 3666.67,
        grandTotal: 3960,
        expiryDate: "2027-11-30",
      },
      {
        productId: "p_onion",
        godown: "CGD",
        quantity: 1000,
        unit: "kg",
        packingType: "25 KG BAG",
        pricePerUnit: 1.5,
        gstPercent: 0,
        subTotal: 1500,
        grandTotal: 1500,
        expiryDate: "2027-12-26",
      },
    ],
    subTotal: 5166.67,
    grandTotal: 5460,
  };

  const html = renderToStaticMarkup(
    React.createElement(InvoiceModal, {
      isOpen: true,
      invoice: salesEntry,
      products: SAMPLE_PRODUCTS,
      customers: SAMPLE_CUSTOMERS,
      suppliers: SAMPLE_SUPPLIERS,
      activeCompanyId: "city_sales",
      onClose: () => {},
    })
  );

  // City Sales official address & BML bank details
  assert.match(html, /M\.MOOSUM BAHAARU, GROUND FLOOR, MALE/);
  assert.match(html, /AC NO\. 7730000461303 -BML MVR/);

  // Customer address resolved from customers master record
  assert.match(html, /M\. STARLIGHT HOUSE, ORCHID MAGU, MALE/);

  // Separate Packing Type column & numeric-only Quantity (no unit suffix like "1 PKT" or "1000 kg")
  assert.match(html, /Packing Type/);
  assert.match(html, /12PKT CASE/);
  assert.match(html, /25 KG BAG/);
  assert.doesNotMatch(html, />1 PKT</);
  assert.doesNotMatch(html, />1000 kg</);
  assert.match(html, />1</);
  assert.match(html, />1,000</);

  // 1,000 comma separators in amounts
  assert.match(html, /3,666\.67/);
  assert.match(html, /5,166\.67/);
  assert.match(html, /5,460\.00/);
});

test("InvoiceModal Purchase print bill shows Supplier address resolved from suppliers master record", () => {
  const purchaseEntry: StockEntry = {
    id: "bill_1",
    invoiceNo: "BILL-121218",
    type: "in",
    subType: "billing",
    date: "2026-12-26",
    partner: "MWI TRADERS",
    paymentType: "credit",
    companyId: "city_sales",
    items: [
      {
        productId: "p_onion",
        godown: "CGD",
        quantity: 20,
        unit: "kg",
        packingType: "25 KG BAG",
        pricePerUnit: 1250,
        gstPercent: 8,
        subTotal: 25000,
        grandTotal: 27000,
      },
    ],
    subTotal: 25000,
    grandTotal: 27000,
  };

  const html = renderToStaticMarkup(
    React.createElement(InvoiceModal, {
      isOpen: true,
      invoice: purchaseEntry,
      products: SAMPLE_PRODUCTS,
      customers: SAMPLE_CUSTOMERS,
      suppliers: SAMPLE_SUPPLIERS,
      activeCompanyId: "city_sales",
      onClose: () => {},
    })
  );

  assert.match(html, /Supplier Details:/);
  assert.match(html, /BAITHUL MURAGAMUN MAGU, MALE/);
  assert.match(html, /25,000\.00/);
  assert.match(html, /27,000\.00/);
  assert.doesNotMatch(html, />20 kg</);
});

test("InvoiceModal Delivery Note hides prices, shows Packing Type separately, and prints numeric-only Qty", () => {
  const dnEntry: StockEntry = {
    id: "dn_1",
    invoiceNo: "DN-779221",
    type: "out",
    subType: "delivery_note",
    date: "2026-12-26",
    partner: "L.L CAFE (ABUDULLAA SHAHEED)",
    paymentType: "cash",
    companyId: "city_sales",
    items: [
      {
        productId: "p_nescafe",
        godown: "CGD",
        quantity: 5,
        unit: "PKT",
        packingType: "12PKT CASE",
        pricePerUnit: 0,
        gstPercent: 0,
        subTotal: 0,
        grandTotal: 0,
        expiryDate: "2027-11-30",
      },
    ],
  };

  const html = renderToStaticMarkup(
    React.createElement(InvoiceModal, {
      isOpen: true,
      invoice: dnEntry,
      products: SAMPLE_PRODUCTS,
      customers: SAMPLE_CUSTOMERS,
      activeCompanyId: "city_sales",
      onClose: () => {},
    })
  );

  assert.match(html, /Delivery Note/);
  assert.match(html, /Packing Type/);
  assert.match(html, /12PKT CASE/);
  assert.match(html, />5</);
  assert.doesNotMatch(html, />5 PKT</);
  assert.doesNotMatch(html, /Grand Total \(MVR\)/);
});

test("DeliveryItemsTable renders Packing Type separately and numeric-only Quantity without units", () => {
  const dnEntry: StockEntry = {
    id: "dn_table_1",
    invoiceNo: "DN-9001",
    type: "out",
    subType: "delivery_note",
    date: "2026-12-26",
    partner: "L.L CAFE (ABUDULLAA SHAHEED)",
    paymentType: "cash",
    items: [
      {
        productId: "p_nescafe",
        godown: "CGD",
        quantity: 12,
        unit: "PKT",
        packingType: "12PKT CASE",
        pricePerUnit: 0,
        gstPercent: 0,
        subTotal: 0,
        grandTotal: 0,
      },
    ],
  };

  const html = renderToStaticMarkup(
    React.createElement(DeliveryItemsTable, {
      entry: dnEntry,
      items: dnEntry.items!,
      products: SAMPLE_PRODUCTS,
      verb: "Delivered",
    })
  );

  assert.match(html, /Packing Type/);
  assert.match(html, /12PKT CASE/);
  assert.match(html, />12</);
  assert.doesNotMatch(html, />12 PKT</);
});

test("SalesPage and PurchasePage wire double-click row edit and Customer/Supplier addresses", () => {
  const root = path.resolve(process.cwd(), "frontend/src/app");
  const salesSrc = fs.readFileSync(path.join(root, "pages/SalesPage.tsx"), "utf8");
  const purchaseSrc = fs.readFileSync(path.join(root, "pages/PurchasePage.tsx"), "utf8");
  const pdfModalSrc = fs.readFileSync(path.join(root, "components/AIPdfInvoiceModal.tsx"), "utf8");
  const slipModalSrc = fs.readFileSync(path.join(root, "components/AIOrderSlipScannerModal.tsx"), "utf8");

  // Double-click edit in both Sales and Purchase
  assert.match(salesSrc, /onDoubleClick=\{/);
  assert.match(salesSrc, /handleEditCartRow\(idx\)/);
  assert.match(salesSrc, /Double-click any row to edit/);
  assert.match(purchaseSrc, /onDoubleClick=\{/);
  assert.match(purchaseSrc, /handleEditCartRow\(idx\)/);
  assert.match(purchaseSrc, /Double-click any row to edit/);

  // Customer address visible in SalesPage
  assert.match(salesSrc, /activeCustomer\.address/);
  assert.match(salesSrc, /partnerAddress/);

  // Supplier address visible in PurchasePage
  assert.match(purchaseSrc, /activeSupplier\.address/);
  assert.match(purchaseSrc, /partnerAddress/);

  // Godown & Expiry Date options in PDF Reader and Order Slip Scanner
  assert.match(pdfModalSrc, /Set Godown \(All Items\)/);
  assert.match(pdfModalSrc, /Set Expiry Date \(All Items\)/);
  assert.match(pdfModalSrc, /<th className="p-2\.5">Expiry Date<\/th>/);
  assert.match(slipModalSrc, /applyGodownToAll/);
  assert.match(slipModalSrc, /applyExpiryToAll/);
  assert.match(slipModalSrc, /<th className="p-2 min-w-\[115px\]">Godown<\/th>/);
  assert.match(slipModalSrc, /<th className="p-2 min-w-\[115px\]">Expiry Date<\/th>/);

  // Unit rate auto-select on focus and Enter in BOTH Sales and Purchase
  assert.match(salesSrc, /selectInputValueOnFocus/);
  assert.match(salesSrc, /rateInputRef\.current\?\.select\(\)/);
  assert.match(purchaseSrc, /selectInputValueOnFocus/);
  assert.match(purchaseSrc, /rateInputRef\.current\.select\(\)/);

  // Cash Invoice free-text Customer Name writing area + Direct Viber Number box + Save & Viber button
  assert.match(salesSrc, /CUSTOMER NAME \(WRITE OR SELECT\)/);
  assert.match(salesSrc, /VIBER NUMBER \(DIRECT\)/);
  assert.match(salesSrc, /SAVE & VIBER/);
  assert.match(salesSrc, /partnerViberNumber/);

  // Supplier Invoice # & Reference columns in Purchase History and Sales Reference column in Sales History
  assert.match(purchaseSrc, /Supp Inv # \/ Reference/);
  assert.match(purchaseSrc, /SUPPLIER INV #/);
  assert.match(purchaseSrc, /PURCHASE REFERENCE \/ REMARKS/);
  assert.match(salesSrc, /SALES REFERENCE \/ REMARKS/);
  assert.match(salesSrc, /<th className="px-4 py-3 font-semibold">Reference<\/th>/);

  // Compact 1-screen fit (internal table scroll, real min-height, no cart crushing)
  assert.match(salesSrc, /lg:max-h-\[calc\(100dvh-/);
  assert.match(purchaseSrc, /lg:max-h-\[calc\(100dvh-/);
});

test("formatDocumentReference hides generic placeholder notes and preserves real references", () => {
  assert.equal(formatDocumentReference(""), "");
  assert.equal(formatDocumentReference("Multi-product Sale"), "");
  assert.equal(formatDocumentReference("Multi-product Purchase"), "");
  assert.equal(formatDocumentReference("LPO-2026-884"), "LPO-2026-884");
  assert.equal(formatDocumentReference("Converted from GRN #GRN-121218"), "Converted from GRN #GRN-121218");
});

test("InvoiceModal prints Supplier Invoice # and Purchase/Sales References cleanly", () => {
  const purchaseWithRef: StockEntry = {
    id: "bill_ref_1",
    invoiceNo: "BILL-2026-55",
    supplierInvoiceNo: "SUP-INV-9981",
    type: "in",
    subType: "billing",
    date: "2026-12-26",
    partner: "MWI TRADERS",
    note: "Container Ref #MSCU-4421",
    paymentType: "credit",
    companyId: "city_sales",
    items: [
      {
        productId: "p_onion",
        godown: "CGD",
        quantity: 10,
        unit: "kg",
        packingType: "25 KG BAG",
        pricePerUnit: 500,
        gstPercent: 0,
        subTotal: 5000,
        grandTotal: 5000,
      },
    ],
    subTotal: 5000,
    grandTotal: 5000,
  };

  const purchaseHtml = renderToStaticMarkup(
    React.createElement(InvoiceModal, {
      isOpen: true,
      invoice: purchaseWithRef,
      products: SAMPLE_PRODUCTS,
      customers: SAMPLE_CUSTOMERS,
      suppliers: SAMPLE_SUPPLIERS,
      activeCompanyId: "city_sales",
      onClose: () => {},
    })
  );
  assert.match(purchaseHtml, /Supplier Inv #:/);
  assert.match(purchaseHtml, /SUP-INV-9981/);
  assert.match(purchaseHtml, /Reference:/);
  assert.match(purchaseHtml, /Container Ref #MSCU-4421/);

  const salesWithRef: StockEntry = {
    id: "inv_ref_1",
    invoiceNo: "INV-2026-99",
    type: "out",
    subType: "billing",
    date: "2026-12-26",
    partner: "Walk-in Ahmed",
    partnerViberNumber: "7778899",
    note: "LPO-5541 Boat Delivery",
    paymentType: "cash",
    companyId: "city_sales",
    items: [
      {
        productId: "p_nescafe",
        godown: "CGD",
        quantity: 2,
        unit: "PKT",
        packingType: "12PKT CASE",
        pricePerUnit: 1000,
        gstPercent: 8,
        subTotal: 2000,
        grandTotal: 2160,
      },
    ],
    subTotal: 2000,
    grandTotal: 2160,
  };

  const salesHtml = renderToStaticMarkup(
    React.createElement(InvoiceModal, {
      isOpen: true,
      invoice: salesWithRef,
      products: SAMPLE_PRODUCTS,
      customers: SAMPLE_CUSTOMERS,
      activeCompanyId: "city_sales",
      onClose: () => {},
    })
  );
  assert.match(salesHtml, /Reference:/);
  assert.match(salesHtml, /LPO-5541 Boat Delivery/);
  assert.match(salesHtml, /7778899/);

  // Cash invoice direct Viber number takes top priority & includes Sales Reference in Viber message
  const resolvedViber = resolveCustomerViberPhone(undefined, undefined, "7778899");
  assert.deepEqual(resolvedViber, { phone: "+9607778899", source: "invoiceViber" });
  const viberMsg = buildInvoiceViberMessage({
    invoice: salesWithRef,
    products: SAMPLE_PRODUCTS,
    activeCompanyId: "city_sales",
  });
  assert.match(viberMsg, /Reference: LPO-5541 Boat Delivery/);
  assert.match(viberMsg, /2,160\.00/);
});
