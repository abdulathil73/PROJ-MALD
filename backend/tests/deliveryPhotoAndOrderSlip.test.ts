import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  areEntriesLinkedForDelivery,
  getEntryDeliveryPhotos,
  getResolvedItemDeliveryPhoto,
} from "../../frontend/src/app/utils/deliveryPhotoUtils";
import { parseSalesOrderSlipText } from "../../frontend/src/app/utils/orderSlipUtils";
import DeliveryItemsTable from "../../frontend/src/app/components/DeliveryItemsTable";
import InvoiceModal from "../../frontend/src/app/components/InvoiceModal";
import AIOrderSlipScannerModal from "../../frontend/src/app/components/AIOrderSlipScannerModal";
import type { Product, StockEntry } from "../../frontend/src/app/types";

(globalThis as any).React = React;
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

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: "p_ginger",
    name: "GINGER-10X1-CHINA",
    category: "Vegetables",
    unit: "kg",
    packingType: "10KG-CASE",
    packingTypes: ["10KG-CASE", "1KG"],
    buyPrice: 350,
    sellPrice: 450,
    gstPercent: 0,
    stock: 25,
    godownStocks: { CGD: 25 },
    isPerishable: true,
    expiryDays: 30,
  },
];

test("deliveryPhotoUtils links Sales Bill <-> Delivery Note and Purchase Bill <-> GRN and resolves attached photos everywhere", () => {
  const photoUrl = "/api/uploads/delivery/9cddeeec4bcb80b95679896c995341cd.jpg";

  const salesBill: StockEntry = {
    id: "entry_bill_1",
    invoiceNo: "INV-058624",
    type: "out",
    subType: "billing",
    date: "2026-12-28",
    partner: "V ATOLL FIHARA",
    paymentType: "cash",
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        quantity: 10,
        packingType: "10KG-CASE",
        pricePerUnit: 450,
        gstPercent: 0,
        subTotal: 4500,
        grandTotal: 4500,
      },
    ],
  };

  const deliveryNote: StockEntry = {
    id: "entry_dn_1",
    invoiceNo: "DN-INV-058624",
    billedInvoiceNo: "INV-058624",
    type: "out",
    subType: "delivery_note",
    date: "2026-12-28",
    partner: "V ATOLL FIHARA",
    paymentType: "cash",
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        quantity: 10,
        packingType: "10KG-CASE",
        pricePerUnit: 450,
        gstPercent: 0,
        subTotal: 4500,
        grandTotal: 4500,
        deliveryPhoto: photoUrl,
      },
    ],
  };

  const purchaseGrn: StockEntry = {
    id: "entry_grn_1",
    invoiceNo: "GRN-PUR-991",
    billedInvoiceNo: "PUR-991",
    type: "in",
    subType: "grn",
    date: "2026-12-28",
    partner: "SUPPLIER ONE",
    paymentType: "credit",
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        quantity: 20,
        packingType: "10KG-CASE",
        pricePerUnit: 350,
        gstPercent: 0,
        subTotal: 7000,
        grandTotal: 7000,
        deliveryPhoto: "/api/uploads/delivery/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg",
      },
    ],
  };

  const purchaseBill: StockEntry = {
    id: "entry_pur_1",
    invoiceNo: "PUR-991",
    grnNo: "GRN-PUR-991",
    type: "in",
    subType: "billing",
    date: "2026-12-28",
    partner: "SUPPLIER ONE",
    paymentType: "credit",
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        quantity: 20,
        packingType: "10KG-CASE",
        pricePerUnit: 350,
        gstPercent: 0,
        subTotal: 7000,
        grandTotal: 7000,
      },
    ],
  };

  const allEntries = [salesBill, deliveryNote, purchaseGrn, purchaseBill];

  assert.equal(areEntriesLinkedForDelivery(salesBill, deliveryNote), true);
  assert.equal(areEntriesLinkedForDelivery(purchaseBill, purchaseGrn), true);
  assert.equal(areEntriesLinkedForDelivery(salesBill, purchaseBill), false);

  // Even when the photo is only attached on the Delivery Note, viewing the Sales Bill resolves it
  const billPhotos = getEntryDeliveryPhotos(salesBill, allEntries, SAMPLE_PRODUCTS);
  assert.equal(billPhotos.length, 1);
  assert.equal(billPhotos[0].url, photoUrl);
  assert.equal(billPhotos[0].productName, "GINGER-10X1-CHINA");

  // Item-level resolution falls back to linked Delivery Note photo
  assert.equal(
    getResolvedItemDeliveryPhoto(salesBill, salesBill.items![0], 0, allEntries),
    photoUrl
  );

  // Purchase Bill also surfaces photo attached on its linked GRN
  const purPhotos = getEntryDeliveryPhotos(purchaseBill, allEntries, SAMPLE_PRODUCTS);
  assert.equal(purPhotos.length, 1);
  assert.equal(purPhotos[0].url, "/api/uploads/delivery/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg");

  // InvoiceModal renders toolbar Photos button + no-print attached gallery for linked Sales Bill
  const invHtml = renderToStaticMarkup(
    React.createElement(InvoiceModal, {
      isOpen: true,
      onClose: () => {},
      invoice: salesBill,
      products: SAMPLE_PRODUCTS,
      entries: allEntries,
      activeCompanyId: "city_sales",
    })
  );
  assert.ok(invHtml.includes("Photos (1)"), "InvoiceModal toolbar must show Photos (1)");
  assert.ok(invHtml.includes("Attached Delivery / Receipt Photos (1)"), "InvoiceModal must show attached photos strip");
  assert.ok(invHtml.includes(photoUrl), "InvoiceModal must render the linked photo URL");

  // DeliveryItemsTable renders clickable View photo control for both Delivery Note & GRN
  const tableHtml = renderToStaticMarkup(
    React.createElement(DeliveryItemsTable, {
      entry: salesBill,
      items: salesBill.items!,
      products: SAMPLE_PRODUCTS,
      allEntries,
      verb: "Delivered",
    })
  );
  assert.ok(tableHtml.includes(photoUrl), "DeliveryItemsTable must display linked photo thumbnail");
  assert.ok(tableHtml.includes("View"), "DeliveryItemsTable must render explicit View photo action");
});

test("Attached delivery photos are wired across all transaction views and preserved during DB sibling syncs", () => {
  const root = path.resolve(process.cwd(), "frontend/src/app");
  const salesSrc = fs.readFileSync(path.join(root, "pages/SalesPage.tsx"), "utf8");
  const purchaseSrc = fs.readFileSync(path.join(root, "pages/PurchasePage.tsx"), "utf8");
  const reportsSrc = fs.readFileSync(path.join(root, "pages/ReportsPage.tsx"), "utf8");
  const creditSrc = fs.readFileSync(path.join(root, "pages/CreditRecoveryPage.tsx"), "utf8");
  const logisticsSrc = fs.readFileSync(path.join(root, "pages/LogisticsPage.tsx"), "utf8");
  const appSrc = fs.readFileSync(path.join(root, "App.tsx"), "utf8");
  const dbSrc = fs.readFileSync(path.resolve(process.cwd(), "backend/db/database.ts"), "utf8");

  for (const [label, src] of [
    ["SalesPage", salesSrc],
    ["PurchasePage", purchaseSrc],
    ["ReportsPage", reportsSrc],
    ["CreditRecoveryPage", creditSrc],
    ["LogisticsPage", logisticsSrc],
  ]) {
    assert.ok(src.includes("DeliveryPhotoViewerModal"), `${label} must wire DeliveryPhotoViewerModal`);
    assert.ok(src.includes("getEntryDeliveryPhotos"), `${label} must resolve photos via getEntryDeliveryPhotos`);
  }

  // PurchasePage must allow photo viewing & uploading on GRN/Purchase items
  assert.ok(purchaseSrc.includes("allowPhoto={true}"), "PurchasePage DeliveryItemsTable must enable allowPhoto");
  assert.ok(purchaseSrc.includes("onUpdatePhoto={onUpdateDeliveryPhoto}"), "PurchasePage must pass onUpdateDeliveryPhoto");
  assert.ok(appSrc.includes("onUpdateDeliveryPhoto={handleUpdateDeliveryPhoto}"), "App must wire onUpdateDeliveryPhoto");
  assert.ok(dbSrc.includes("deliveryPhoto"), "database.ts sibling sync must preserve deliveryPhoto");
});

test("parseSalesOrderSlipText parses our printed TAX INVOICE, SALES QUOTATION, and Viber share messages cleanly", () => {
  const printedTaxInvoice = `
CITY SALES PVT LTD
M.MOOSUM BAHAARU, GROUND FLOOR, MALE
Tel: +960 756-2022/957-1424 | sales.citysales@gmail.com | TIN: 1142902GST501
Customer Details:
BANDAHAGE
Phone: +9609950058 | GSTIN: 1138867GST501
TAX INVOICE
Bill #: INV-584096
Date: 28/12/2026
Payment: CASH
Product Packing Type Quantity Rate GST Amt Expiry Date Total Rate
GINGER-10X1-CHINA 10KG-CASE 10 450.00 0.00 28/12/2027 4,500.00
BANK DETAILS
AC NO. 7730000461303 -BML MVR
Total Rate: MVR 4,500.00
Total GST: MVR 0.00
Grand Total: MVR 4,500.00
PAID
DELIVERED
`;

  const inv = parseSalesOrderSlipText(printedTaxInvoice);
  assert.equal(inv.documentKind, "invoice");
  assert.equal(inv.hasStructuredInvoiceRows, true);
  assert.equal(inv.customerName, "BANDAHAGE");
  assert.equal(inv.customerPhone, "+9609950058");
  assert.equal(inv.customerGstin, "1138867GST501");
  assert.equal(inv.invoiceNo, "INV-584096");
  assert.equal(inv.date, "2026-12-28");
  assert.equal(inv.paymentType, "cash");
  assert.equal(inv.grandTotal, 4500);
  assert.equal(inv.items.length, 1, "Must skip company address (M.MOOSUM BAHAARU) and PAID/DELIVERED seals");
  assert.equal(inv.items[0].rawName, "GINGER-10X1-CHINA");
  assert.equal(inv.items[0].packingType, "10KG-CASE");
  assert.equal(inv.items[0].quantity, 10);
  assert.equal(inv.items[0].rate, 450);

  const viberQuotationText = `
*CITY SALES PVT LTD*
*SALES QUOTATION #QTN-584096*
Date: 28/12/2026
Customer: BANDAHAGE
Reference: LPO-441

Invoice PDF (Open / Download):
https://rjgoc.com/api/uploads/viber-pdfs/abc123_QTN-584096.pdf

Items (2):
• 10 (10KG-CASE) x GINGER-10X1-CHINA — MVR 4,500.00
• 2 (25KG-BAG) x ONION-25X1-BAG — MVR 1,000.00

*Grand Total: MVR 5,500.00*
Thank you for your business!
`;

  const qtn = parseSalesOrderSlipText(viberQuotationText);
  assert.equal(qtn.documentKind, "quotation");
  assert.equal(qtn.hasStructuredInvoiceRows, true);
  assert.equal(qtn.invoiceNo, "QTN-584096");
  assert.equal(qtn.customerName, "BANDAHAGE");
  assert.equal(qtn.reference, "LPO-441");
  assert.equal(qtn.grandTotal, 5500);
  assert.equal(qtn.items.length, 2, "Must parse Viber bullet rows and skip URL / Items header");
  assert.equal(qtn.items[0].rawName, "GINGER-10X1-CHINA");
  assert.equal(qtn.items[0].packingType, "10KG-CASE");
  assert.equal(qtn.items[0].quantity, 10);
  assert.equal(qtn.items[0].rate, 450);
  assert.equal(qtn.items[1].rawName, "ONION-25X1-BAG");
  assert.equal(qtn.items[1].packingType, "25KG-BAG");
  assert.equal(qtn.items[1].quantity, 2);
  assert.equal(qtn.items[1].rate, 500);
});

test("SalesPage exposes direct Paste Order Text on both Billing and Quotation, and modal renders Invoice/Quotation toggles", () => {
  const salesSrc = fs.readFileSync(
    path.resolve(process.cwd(), "frontend/src/app/pages/SalesPage.tsx"),
    "utf8"
  );
  assert.ok(salesSrc.includes('setOrderSlipInitialTab("text")'), "SalesPage must provide direct Paste Order Text launcher");
  assert.ok(salesSrc.includes("Paste Order Text"), "SalesPage top bar must show Paste Order Text button");
  assert.ok(salesSrc.includes('transactionType === "billing" || transactionType === "quotation"'), "Order Slip buttons must appear on both Billing and Quotation");
  assert.ok(salesSrc.includes("transactionType={transactionType}"), "SalesPage must pass transactionType into AIOrderSlipScannerModal");

  const modalHtml = renderToStaticMarkup(
    React.createElement(AIOrderSlipScannerModal, {
      isOpen: true,
      onClose: () => {},
      initialTab: "text",
      transactionType: "billing",
      users: [{ id: "u1", employeeName: "Nizam", username: "nizam", role: "Cashier" }],
      products: SAMPLE_PRODUCTS,
      customers: [],
      entries: [],
      activeCompanyId: "city_sales",
      onConfirmAndLoadCart: () => {},
    })
  );
  assert.ok(modalHtml.includes("Tax Invoice"), "Modal must show Tax Invoice mode toggle");
  assert.ok(modalHtml.includes("Sales Quotation"), "Modal must show Sales Quotation mode toggle");
  assert.ok(modalHtml.includes("PASTE ORDER / TAX INVOICE TEXT"), "Paste text tab must render full-width paste ribbon");
  assert.ok(modalHtml.includes("-- Select Staff --"), "Modal must populate searchable staff dropdown from created users");
});
