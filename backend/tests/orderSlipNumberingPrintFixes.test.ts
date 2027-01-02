import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";

import {
  computeNextSequentialDocNo,
  computeNextSequentialEntryInvoiceNo,
  resolveEntryNumberPrefix,
} from "../utils/invoiceNumberUtils.ts";
import {
  computeNextSequentialEntryInvoiceNo as feComputeNextSequentialEntryInvoiceNo,
} from "../../frontend/src/app/utils/invoiceNumberUtils.ts";
import { Database } from "../db/database.ts";
import { parseSalesOrderSlipText } from "../../frontend/src/app/utils/orderSlipUtils.ts";
import { convertElementValueToUppercase } from "../../frontend/src/app/utils/uppercaseMode.ts";
import { getInvoiceDocumentFlags, getInvoiceDocumentTitle } from "../../frontend/src/app/utils/invoiceSealUtils.ts";
import { buildInvoicePrintCssRules, printInvoiceElementFromTop } from "../../frontend/src/app/utils/invoicePrint.ts";
import { formatHistoryTime } from "../../frontend/src/app/utils/historySortUtils.ts";
import InvoiceModal from "../../frontend/src/app/components/InvoiceModal.tsx";
import type { Product, StockEntry } from "../../frontend/src/app/types.ts";

(globalThis as any).React = React;

test("1. Sequential 01 document numbering starts from SL01, PUR01, QTN01, DN01, GRN01, PO01, CN01, DBN01, TRF01, LOG01, SPL01", () => {
  // Legacy random hyphenated invoice numbers and linked auto-docs must NOT bump fresh 01 sequences
  const legacyEntries = [
    { invoiceNo: "INV-595167" },
    { invoiceNo: "INV-055206" },
    { invoiceNo: "DN-INV-595167" },
    { invoiceNo: "QTN-689707" },
    { invoiceNo: "PO-758972" },
    { invoiceNo: "GRN-685173" },
    { invoiceNo: "PUR-507184" },
    { invoiceNo: "DN-SL01" },
    { invoiceNo: "GRN-PUR01" },
  ];

  assert.equal(computeNextSequentialEntryInvoiceNo(legacyEntries, { type: "out", subType: "billing" }), "SL01");
  assert.equal(feComputeNextSequentialEntryInvoiceNo(legacyEntries, { type: "out", subType: "billing" }), "SL01");
  assert.equal(computeNextSequentialEntryInvoiceNo(legacyEntries, { type: "in", subType: "billing" }), "PUR01");
  assert.equal(computeNextSequentialEntryInvoiceNo(legacyEntries, { type: "out", subType: "quotation" }), "QTN01");
  assert.equal(computeNextSequentialEntryInvoiceNo(legacyEntries, { type: "out", subType: "delivery_note" }), "DN01");
  assert.equal(computeNextSequentialEntryInvoiceNo(legacyEntries, { type: "in", subType: "grn" }), "GRN01");
  assert.equal(computeNextSequentialEntryInvoiceNo(legacyEntries, { type: "in", subType: "purchase_order" }), "PO01");
  assert.equal(computeNextSequentialEntryInvoiceNo(legacyEntries, { type: "in", subType: "credit_note" }), "CN01");
  assert.equal(computeNextSequentialEntryInvoiceNo(legacyEntries, { type: "out", subType: "debit_note" }), "DBN01");
  assert.equal(computeNextSequentialEntryInvoiceNo(legacyEntries, { type: "out", subType: "stock_transfer" }), "TRF01");
  assert.equal(computeNextSequentialEntryInvoiceNo(legacyEntries, { type: "in", subType: "logistics" }), "LOG01");
  assert.equal(computeNextSequentialDocNo(["SPL-123456"], "SPL"), "SPL01");

  // Increments smoothly 01 -> 02 -> ... -> 99 -> 100 and never reuses deleted middle gaps
  assert.equal(computeNextSequentialDocNo(["SL01"], "SL"), "SL02");
  assert.equal(computeNextSequentialDocNo(["SL01", "SL03"], "SL"), "SL04");
  assert.equal(computeNextSequentialDocNo(["SL99"], "SL"), "SL100");
  assert.equal(computeNextSequentialDocNo(["PUR01", "PUR02", "GRN-PUR02"], "PUR"), "PUR03");
  assert.equal(resolveEntryNumberPrefix({ type: "out" }), "SL");
  assert.equal(resolveEntryNumberPrefix({ type: "in" }), "PUR");
});

test("2. Sequential SL01/PUR01/QTN01/CN01/DBN01/TRF01 numbers map to exact document titles and flags", () => {
  const cases: Array<[Partial<StockEntry>, string]> = [
    [{ type: "out", subType: "billing", invoiceNo: "SL01" }, "TAX INVOICE"],
    [{ type: "in", subType: "billing", invoiceNo: "PUR01" }, "Purchase Invoice"],
    [{ type: "out", subType: "quotation", invoiceNo: "QTN01" }, "Sales Quotation"],
    [{ type: "out", subType: "delivery_note", invoiceNo: "DN01" }, "Delivery Note"],
    [{ type: "out", subType: "delivery_note", invoiceNo: "DN-SL01" }, "Delivery Note"],
    [{ type: "in", subType: "grn", invoiceNo: "GRN01" }, "Goods Receipt Note (GRN)"],
    [{ type: "in", subType: "grn", invoiceNo: "GRN-PUR01" }, "Goods Receipt Note (GRN)"],
    [{ type: "in", subType: "purchase_order", invoiceNo: "PO01" }, "Purchase Order"],
    [{ type: "in", subType: "credit_note", invoiceNo: "CN01" }, "Credit Note"],
    [{ type: "out", subType: "debit_note", invoiceNo: "DBN01" }, "Debit Note"],
    [{ type: "out", subType: "stock_transfer", invoiceNo: "TRF01" }, "Stock Transfer"],
    [{ type: "in", subType: "logistics", invoiceNo: "LOG01" }, "Logistics Shipment"],
  ];

  for (const [entry, expectedTitle] of cases) {
    assert.equal(getInvoiceDocumentTitle(entry as StockEntry), expectedTitle, `Expected ${entry.invoiceNo} -> ${expectedTitle}`);
  }
  // Even without subType, CN01 & DBN01 & DN01 must resolve cleanly from prefix alone
  assert.equal(getInvoiceDocumentFlags({ type: "in", invoiceNo: "CN01" } as StockEntry).isCreditNoteDoc, true);
  assert.equal(getInvoiceDocumentFlags({ type: "out", invoiceNo: "DBN01" } as StockEntry).isDebitNoteDoc, true);
  assert.equal(getInvoiceDocumentFlags({ type: "out", invoiceNo: "DN01" } as StockEntry).isDeliveryNoteDoc, true);
  assert.equal(getInvoiceDocumentFlags({ type: "out", invoiceNo: "TRF01" } as StockEntry).isStockTransferDoc, true);
});

test("3. Backend Database.addEntryWithClient assigns sequential SL01/SL02 and PUR01/PUR02 and syncs DN-SL01 <-> SL01", async () => {
  const db = new PGlite();
  const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
  await db.exec(schemaSql);

  await db.query(
    `INSERT INTO products (id, name, category, unit, buy_price, sell_price, gst_percent, stock, godown_stocks)
     VALUES ('p1', 'GINGER-10X1-CHINA', 'Produce', 'CASE', 350, 450, 0, 100, '{"CGD": 100}'::jsonb)`
  );

  // Seed a legacy random INV-595167 bill to confirm the new sequential series starts cleanly at SL01
  await db.query(
    `INSERT INTO stock_entries (id, product_id, godown, type, quantity, price_per_unit, date, partner, note, sub_type, payment_type, invoice_no, sub_total, grand_total)
     VALUES ('legacy_1', 'p1', 'CGD', 'out', 1, 450, '2026-12-30', 'CASH', '', 'billing', 'cash', 'INV-595167', 450, 450)`
  );

  const client = { query: (sql: string, params?: any[]) => db.query(sql, params) as any };

  const sl1 = await Database.addEntryWithClient(client, {
    type: "out",
    subType: "billing",
    date: "2027-01-02",
    partner: "CASH",
    paymentType: "cash",
    note: "",
    items: [{ productId: "p1", godown: "CGD" as any, quantity: 2, pricePerUnit: 450, gstPercent: 0, subTotal: 900, grandTotal: 900 }],
  });
  assert.equal(sl1.invoiceNo, "SL01");

  const sl2 = await Database.addEntryWithClient(client, {
    type: "out",
    subType: "billing",
    date: "2027-01-02",
    partner: "CASH",
    paymentType: "cash",
    note: "",
    items: [{ productId: "p1", godown: "CGD" as any, quantity: 1, pricePerUnit: 450, gstPercent: 0, subTotal: 450, grandTotal: 450 }],
  });
  assert.equal(sl2.invoiceNo, "SL02");

  const pur1 = await Database.addEntryWithClient(client, {
    type: "in",
    subType: "billing",
    date: "2027-01-02",
    partner: "MWI TRADERS",
    paymentType: "credit",
    note: "",
    items: [{ productId: "p1", godown: "CGD" as any, quantity: 10, pricePerUnit: 350, gstPercent: 0, subTotal: 3500, grandTotal: 3500 }],
  });
  assert.equal(pur1.invoiceNo, "PUR01");

  const pur2 = await Database.addEntryWithClient(client, {
    type: "in",
    subType: "billing",
    date: "2027-01-02",
    partner: "MWI TRADERS",
    paymentType: "credit",
    note: "",
    items: [{ productId: "p1", godown: "CGD" as any, quantity: 5, pricePerUnit: 350, gstPercent: 0, subTotal: 1750, grandTotal: 1750 }],
  });
  assert.equal(pur2.invoiceNo, "PUR02");

  const qtn1 = await Database.addEntryWithClient(client, {
    type: "out",
    subType: "quotation",
    date: "2027-01-02",
    partner: "BANDAHAGE",
    paymentType: "cash",
    note: "",
    items: [{ productId: "p1", godown: "CGD" as any, quantity: 2, pricePerUnit: 450, gstPercent: 0, subTotal: 900, grandTotal: 900 }],
  });
  assert.equal(qtn1.invoiceNo, "QTN01");

  // Linked DN-SL01 delivery update must sync straight back to SL01
  const dn1 = await Database.addEntryWithClient(client, {
    type: "out",
    subType: "delivery_note",
    invoiceNo: "DN-SL01",
    billedInvoiceNo: "SL01",
    date: "2027-01-02",
    partner: "CASH",
    paymentType: "cash",
    note: "Auto-generated Delivery Note for Sales Bill #SL01",
    items: [{ productId: "p1", godown: "CGD" as any, quantity: 2, pricePerUnit: 450, gstPercent: 0, subTotal: 900, grandTotal: 900, deliveryStatus: "not_delivered" }],
  } as any);
  assert.equal(dn1.invoiceNo, "DN-SL01");

  // Standalone Delivery Note must still start at DN01 (ignoring DN-SL01)
  const standaloneDn = await Database.addEntryWithClient(client, {
    type: "out",
    subType: "delivery_note",
    date: "2027-01-02",
    partner: "BANDAHAGE",
    paymentType: "cash",
    note: "Standalone DN",
    items: [{ productId: "p1", godown: "CGD" as any, quantity: 1, pricePerUnit: 450, gstPercent: 0, subTotal: 450, grandTotal: 450 }],
  });
  assert.equal(standaloneDn.invoiceNo, "DN01");

  await Database.updateEntryWithClient(client, dn1.id, {
    deliveryStatus: "delivered",
    items: [{ productId: "p1", godown: "CGD" as any, quantity: 2, pricePerUnit: 450, gstPercent: 0, subTotal: 900, grandTotal: 900, deliveryStatus: "delivered" }],
  });
  const sl1Row = await db.query(`SELECT delivery_status FROM stock_entries WHERE id = $1`, [sl1.id]);
  assert.equal((sl1Row.rows[0] as any).delivery_status, "delivered", "Updating DN-SL01 must sync delivery_status to SL01");

  await db.close();
});

test("4. Order slip text pasting works with Uppercase Mode ON and parses 2/3/4-column Excel/Viber rows & SL01/QTN01 headers", () => {
  // Verify convertElementValueToUppercase uses the native prototype setter so React's instance setter
  // (_valueTracker) is NOT tripped prematurely during capture-phase input events!
  let instanceSetterCalled = false;
  let nativeSetterCalledWith = "";
  const prevWin = (globalThis as any).window;
  try {
    function FakeTextarea() {}
    Object.defineProperty(FakeTextarea.prototype, "value", {
      configurable: true,
      get() {
        return (this as any)._raw || "";
      },
      set(v: string) {
        nativeSetterCalledWith = v;
        (this as any)._raw = v;
      },
    });
    (globalThis as any).window = { HTMLTextAreaElement: FakeTextarea, HTMLInputElement: FakeTextarea };

    const el: any = Object.create(FakeTextarea.prototype);
    el.tagName = "TEXTAREA";
    el._raw = "10 kg onion\n5 bag potato";
    Object.defineProperty(el, "value", {
      configurable: true,
      get() {
        return this._raw;
      },
      set(v: string) {
        instanceSetterCalled = true;
        this._raw = v;
      },
    });

    const changed = convertElementValueToUppercase(el);
    assert.equal(changed, true);
    assert.equal(nativeSetterCalledWith, "10 KG ONION\n5 BAG POTATO");
    assert.equal(instanceSetterCalled, false, "Must NOT invoke React's overridden instance setter before React onChange");
  } finally {
    (globalThis as any).window = prevWin;
  }

  // Parse 2-column & 3-column tab-separated Excel order text + sequential SL01 header
  const excelOrderText = [
    "TAX INVOICE",
    "Customer: BANDAHAGE",
    "Bill #: SL01",
    "GINGER-10X1-CHINA\t10KG-CASE\t10\t450.00",
    "ONION-25X1-BAG\t5",
    "1\tPOTATO-25X1-BAG\t3\t420.00",
  ].join("\n");
  const parsed = parseSalesOrderSlipText(excelOrderText);
  assert.equal(parsed.invoiceNo, "SL01");
  assert.equal(parsed.customerName, "BANDAHAGE");
  assert.equal(parsed.items.length, 3);
  assert.equal(parsed.items[0].rawName, "GINGER-10X1-CHINA");
  assert.equal(parsed.items[0].packingType, "10KG-CASE");
  assert.equal(parsed.items[0].quantity, 10);
  assert.equal(parsed.items[0].rate, 450);
  assert.equal(parsed.items[1].rawName, "ONION-25X1-BAG");
  assert.equal(parsed.items[1].quantity, 5);
  assert.equal(parsed.items[2].rawName, "POTATO-25X1-BAG");
  assert.equal(parsed.items[2].quantity, 3);
  assert.equal(parsed.items[2].rate, 420);

  // Verify AIOrderSlipScannerModal & AIPdfInvoiceModal attach direct textarea onPaste and prioritize text over image previews
  const slipModalSrc = fs.readFileSync(
    path.join(process.cwd(), "frontend/src/app/components/AIOrderSlipScannerModal.tsx"),
    "utf8"
  );
  assert.ok(slipModalSrc.includes("extractPlainTextFromClipboard"), "Order Slip modal must extract text/plain & HTML fallback");
  assert.ok(slipModalSrc.includes("if (activeTab === \"text\" || isInOrderTextarea)"), "Paste Text tab must prioritize text over Excel/Viber image preview");
  assert.ok(slipModalSrc.includes("onPaste={(e) => {"), "Order Slip textarea must have direct onPaste handler");
});

test("5. Long bill InvoiceModal pins Print toolbar at top & direct-body synchronous print engine works on Edge/Chrome/Mobile", () => {
  const products: Product[] = Array.from({ length: 45 }, (_, i) => ({
    id: `p_${i + 1}`,
    name: `LONG BILL PRODUCT ITEM ${i + 1}`,
    category: "Produce",
    unit: "CASE",
    packingType: "10KG-CASE",
    buyPrice: 100 + i,
    sellPrice: 150 + i,
    gstPercent: 0,
    isPerishable: false,
    expiryDays: 365,
    stock: 100,
    godownStocks: { CGD: 100 },
  }));

  const longBill: StockEntry = {
    id: "long_sl01",
    invoiceNo: "SL01",
    type: "out",
    subType: "billing",
    date: "2027-01-02",
    partner: "CCS PVT LTD",
    paymentType: "cash",
    subTotal: 50000,
    grandTotal: 50000,
    items: products.map((p) => ({
      productId: p.id,
      godown: "CGD" as any,
      packingType: "10KG-CASE",
      quantity: 2,
      pricePerUnit: p.sellPrice,
      gstPercent: 0,
      subTotal: p.sellPrice * 2,
      grandTotal: p.sellPrice * 2,
    })),
  };

  const html = renderToStaticMarkup(
    React.createElement(InvoiceModal, {
      isOpen: true,
      onClose: () => {},
      invoice: longBill,
      products,
      activeCompanyId: "city_sales",
    })
  );

  // Bounded viewport shell + pinned top toolbar + internal scroll body (never clips Print button above viewport!)
  assert.ok(html.includes('data-testid="invoice-print-toolbar"'));
  assert.ok(html.includes("max-h-[calc(100dvh-1rem)]"), "Invoice modal shell must bound height to viewport");
  assert.ok(html.includes("shrink-0 sticky top-0"), "Print toolbar must stay pinned at top on long bills");
  assert.ok(html.includes("invoice-print-scroll-body flex-1 min-h-0 overflow-y-auto"), "Invoice items must scroll inside bounded body");
  assert.ok(html.includes("Print (A5)") && html.includes("Print (A4)"), "Both Print buttons must remain visible");
  assert.match(html, /\.invoice-print-scroll-body\s*\{[\s\S]*max-height:\s*none\s*!important;[\s\S]*overflow:\s*visible\s*!important;/i);

  // Verify printInvoiceElementFromTop invokes window.print() SYNCHRONOUSLY (no hidden 0x0 iframe / no async setTimeout drop)
  const cssA5 = buildInvoicePrintCssRules("a5");
  const cssA4 = buildInvoicePrintCssRules("a4");
  assert.match(cssA5, /@page\s*\{\s*size:\s*A5 portrait;/i);
  assert.match(cssA4, /@page\s*\{\s*size:\s*A4 portrait;/i);

  const appended: any[] = [];
  const bodyClasses = new Set<string>();
  const listeners = new Map<string, () => void>();
  let printCallCount = 0;

  const prevWindow = (globalThis as any).window;
  const prevDocument = (globalThis as any).document;
  try {
    (globalThis as any).window = {
      location: { href: "https://rjgoc.com/" },
      focus: () => {},
      print: () => {
        printCallCount += 1;
      },
      addEventListener: (ev: string, fn: () => void) => listeners.set(ev, fn),
    };
    const fakeBody = {
      classList: {
        add: (c: string) => bodyClasses.add(c),
        remove: (c: string) => bodyClasses.delete(c),
      },
      appendChild: (node: any) => {
        appended.push(node);
        return node;
      },
    };
    (globalThis as any).document = {
      title: "RJ Group",
      body: fakeBody,
      getElementById: (id: string) => appended.find((n) => n.id === id) || null,
      querySelectorAll: () => [],
      createElement: (tag: string) => {
        const attrs: Record<string, string> = {};
        const node: any = {
          tagName: tag.toUpperCase(),
          id: "",
          textContent: "",
          children: [] as any[],
          setAttribute: (k: string, v: string) => {
            attrs[k] = v;
          },
          getAttribute: (k: string) => attrs[k] ?? null,
          appendChild: (ch: any) => {
            node.children.push(ch);
            return ch;
          },
          remove: () => {
            const idx = appended.indexOf(node);
            if (idx >= 0) appended.splice(idx, 1);
          },
        };
        return node;
      },
    };

    const fakePrintArea: any = {
      cloneNode: () => ({
        querySelectorAll: () => [],
      }),
    };

    printInvoiceElementFromTop(fakePrintArea, { title: "City Sales Pvt Ltd", paperSize: "a4" });
    assert.equal(printCallCount, 1, "window.print() must be called synchronously inside the click handler (Edge/Safari/Mobile safe)");
    assert.equal(bodyClasses.has("rjgoc-direct-printing"), true, "Direct print body class must be active during print");
    assert.ok(appended.some((n) => n.id === "rjgoc-direct-print-root"), "Direct print portal must be mounted directly on body");
    assert.ok(
      appended.some((n) => n.id === "rjgoc-direct-print-style" && String(n.textContent).includes("size: A4 portrait")),
      "Direct print style must enforce A4 portrait @page"
    );

    // afterprint cleans up cleanly and restores document.title
    listeners.get("afterprint")?.();
    assert.equal(bodyClasses.has("rjgoc-direct-printing"), false);
    assert.equal(appended.length, 0);
    assert.equal((globalThis as any).document.title, "RJ Group");
  } finally {
    (globalThis as any).window = prevWindow;
    (globalThis as any).document = prevDocument;
  }

  // Verify App.tsx lands staff users without dashboard permission (like Sujith) on their permitted Sales page
  const appSrc = fs.readFileSync(path.join(process.cwd(), "frontend/src/app/App.tsx"), "utf8");
  assert.ok(appSrc.includes("resolveDefaultPageForUser"), "App must auto-route staff without dashboard access to their permitted page");
});

test("6. History tables display exact billing time alongside date across Sales, Purchase, Logistics, Vouchers, and Spoilage", async () => {
  // Formats ISO createdAt cleanly in 12-hour AM/PM time
  assert.equal(
    formatHistoryTime({ createdAt: "2027-01-02T04:45:00.000Z" }, { timeZone: "Indian/Maldives" }),
    "09:45 AM"
  );
  assert.equal(
    formatHistoryTime({ createdAt: "2027-01-02T14:30:00.000Z" }, { timeZone: "Indian/Maldives" }),
    "07:30 PM"
  );
  // Falls back cleanly to embedded epoch-ms ID when createdAt is absent
  const epochMs = Date.parse("2027-01-02T06:15:00.000Z");
  assert.equal(
    formatHistoryTime({ id: `entry_${epochMs}_abcd` }, { timeZone: "Indian/Maldives" }),
    "11:15 AM"
  );
  assert.equal(formatHistoryTime({ id: "plain_id_no_ts" }), "");

  // Ensure SalesPage history view renders Billing Date & Time + formatted time
  if (typeof (globalThis as any).localStorage === "undefined") {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
      setItem: (k: string, v: string) => mem.set(k, String(v)),
      removeItem: (k: string) => mem.delete(k),
      clear: () => mem.clear(),
      get length() { return mem.size; },
      key: (i: number) => Array.from(mem.keys())[i] ?? null,
    };
    (globalThis as any).localStorage = storage;
    (globalThis as any).sessionStorage = storage;
  }
  const SalesPage = (await import("../../frontend/src/app/pages/SalesPage.tsx")).default;
  const sampleEntry: StockEntry = {
    id: "entry_time_1",
    invoiceNo: "SL01",
    type: "out",
    subType: "billing",
    date: "2027-01-02",
    createdAt: "2027-01-02T04:45:00.000Z",
    partner: "CASH",
    paymentType: "cash",
    subTotal: 450,
    grandTotal: 450,
    items: [],
  };
  const salesHistHtml = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products: [],
      customers: [],
      suppliers: [],
      entries: [sampleEntry],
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
  assert.ok(salesHistHtml.includes("Billing Date &amp; Time"), "Sales history header must say Billing Date & Time");
  assert.ok(salesHistHtml.includes(formatHistoryTime(sampleEntry)), "Sales history row must display billing time");

  // Confirm all 5 history pages wire formatHistoryTime
  for (const rel of [
    "frontend/src/app/pages/SalesPage.tsx",
    "frontend/src/app/pages/PurchasePage.tsx",
    "frontend/src/app/pages/LogisticsPage.tsx",
    "frontend/src/app/pages/VouchersPage.tsx",
    "frontend/src/app/pages/PurchaseSpoilagePage.tsx",
  ]) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
    assert.ok(src.includes("formatHistoryTime("), `${rel} must render formatHistoryTime()`);
  }
});
