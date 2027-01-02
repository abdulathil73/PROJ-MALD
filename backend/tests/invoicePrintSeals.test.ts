import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import InvoiceModal from "../../frontend/src/app/components/InvoiceModal.tsx";
import DeliveryItemsTable, { deliveryRowTint } from "../../frontend/src/app/components/DeliveryItemsTable.tsx";
import { buildInvoicePdf } from "../../frontend/src/app/utils/invoicePdf.ts";
import { buildStandaloneInvoicePrintDocument } from "../../frontend/src/app/utils/invoicePrint.ts";
import { getInvoiceSealStatus } from "../../frontend/src/app/utils/invoiceSealUtils.ts";
import type { Product, StockEntry } from "../../frontend/src/app/types.ts";

(globalThis as any).React = React;

const PRODUCTS: Product[] = [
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
];

function makeBaseInvoice(overrides: Partial<StockEntry> = {}): StockEntry {
  return {
    id: "inv_test_1",
    invoiceNo: "INV-584096",
    productId: "p_ginger",
    godown: "CGD",
    type: "out",
    subType: "billing",
    quantity: 10,
    pricePerUnit: 450,
    date: "2026-12-28",
    partner: "BANDAHAGE",
    partnerPhone: "+9609950058",
    partnerGST: "1138867GST501",
    note: "",
    paymentType: "cash",
    subTotal: 4500,
    grandTotal: 4500,
    deliveryStatus: "not_delivered",
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        packingType: "10KG-CASE",
        quantity: 10,
        pricePerUnit: 450,
        gstPercent: 0,
        subTotal: 4500,
        grandTotal: 4500,
        expiryDate: "2027-12-28",
        deliveryStatus: "not_delivered",
      },
    ],
    ...overrides,
  };
}

function renderInvoiceHtml(invoice: StockEntry, activeCompanyId = "city_sales"): string {
  return renderToStaticMarkup(
    React.createElement(InvoiceModal, {
      isOpen: true,
      onClose: () => {},
      invoice,
      products: PRODUCTS,
      activeCompanyId,
    })
  );
}

test("1. Invoice print CSS anchors printing to the top of page (no vertical modal centering) on A5", () => {
  const html = renderInvoiceHtml(makeBaseInvoice());
  assert.match(html, /@page\s*\{\s*size:\s*A5 portrait;/i);
  assert.match(html, /body\s*>\s*\*:not\(\.invoice-print-modal\)\s*\{\s*display:\s*none\s*!important;/i);
  assert.match(html, /\.invoice-print-modal\s*\{[\s\S]*position:\s*static\s*!important;[\s\S]*display:\s*block\s*!important;[\s\S]*align-items:\s*flex-start\s*!important;/i);
  assert.match(html, /\.print-area\s*\{[\s\S]*position:\s*static\s*!important;[\s\S]*margin:\s*0\s*!important;/i);
  assert.doesNotMatch(html, /\.print-area\s*\{[^}]*position:\s*absolute/i);
});

test("2. Sales bills print TAX INVOICE instead of Sales Invoice while preserving other document titles", () => {
  const salesHtml = renderInvoiceHtml(makeBaseInvoice());
  assert.ok(salesHtml.includes("TAX INVOICE"), "Sales bill must display TAX INVOICE");
  assert.ok(!salesHtml.includes("Sales Invoice"), "Sales bill must not display Sales Invoice");

  const quotationHtml = renderInvoiceHtml(
    makeBaseInvoice({ invoiceNo: "QTN-584096", subType: "quotation" })
  );
  assert.ok(quotationHtml.includes("Sales Quotation"));
  assert.ok(!quotationHtml.includes("Sales Invoice"));

  const dnHtml = renderInvoiceHtml(
    makeBaseInvoice({ invoiceNo: "DN-584096", subType: "delivery_note" })
  );
  assert.ok(dnHtml.includes("Delivery Note"));

  const purchaseHtml = renderInvoiceHtml(
    makeBaseInvoice({ invoiceNo: "PUR-584096", type: "in", subType: "billing" })
  );
  assert.ok(purchaseHtml.includes("Purchase Invoice"));
});

test("3. Invoice displays payment options CASH, CARD, TRANSFER, CREDIT, and split combinations", () => {
  for (const method of ["cash", "card", "transfer", "credit"] as const) {
    const html = renderInvoiceHtml(
      makeBaseInvoice({
        paymentType: method,
        payments: [{ method, amount: 4500 }],
      })
    );
    assert.match(
      html,
      new RegExp(`Payment:[\\s\\S]*?${method.toUpperCase()}`),
      `Invoice must display Payment: ${method.toUpperCase()}`
    );
  }

  const splitHtml = renderInvoiceHtml(
    makeBaseInvoice({
      paymentType: "cash",
      payments: [
        { method: "cash", amount: 2500 },
        { method: "card", amount: 2000 },
      ],
    })
  );
  assert.ok(splitHtml.includes("CASH + CARD"));
  assert.ok(splitHtml.includes("Payment Breakdown"));
  assert.ok(splitHtml.includes("2,500.00"));
  assert.ok(splitHtml.includes("2,000.00"));
});

test("4. Paid seal and Delivered seal appear only once payment is done and delivery is done", () => {
  // Cash bill not yet delivered -> PAID seal only, no DELIVERED seal
  const paidOnlyEntry = makeBaseInvoice({
    paymentType: "cash",
    isPaid: true,
    deliveryStatus: "not_delivered",
  });
  const paidOnlyStatus = getInvoiceSealStatus(paidOnlyEntry);
  assert.equal(paidOnlyStatus.isPaid, true);
  assert.equal(paidOnlyStatus.isDelivered, false);
  const paidOnlyHtml = renderInvoiceHtml(paidOnlyEntry);
  assert.ok(paidOnlyHtml.includes('alt="Paid"'), "Paid cash bill must show PAID seal");
  assert.ok(!paidOnlyHtml.includes('aria-label="Delivered"'), "Undelivered bill must NOT show DELIVERED seal");

  // Unpaid Credit bill not delivered -> NEITHER seal
  const unpaidUndelivered = makeBaseInvoice({
    paymentType: "credit",
    payments: [{ method: "credit", amount: 4500 }],
    isPaid: false,
    paidAmount: 0,
    deliveryStatus: "not_delivered",
  });
  assert.deepEqual(
    { isPaid: getInvoiceSealStatus(unpaidUndelivered).isPaid, isDelivered: getInvoiceSealStatus(unpaidUndelivered).isDelivered },
    { isPaid: false, isDelivered: false }
  );
  const neitherHtml = renderInvoiceHtml(unpaidUndelivered);
  assert.ok(!neitherHtml.includes('data-testid="invoice-seals"'));

  // Unpaid Credit bill delivered -> DELIVERED seal only, no PAID seal
  const creditDelivered = makeBaseInvoice({
    paymentType: "credit",
    payments: [{ method: "credit", amount: 4500 }],
    isPaid: false,
    paidAmount: 0,
    deliveryStatus: "delivered",
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        packingType: "10KG-CASE",
        quantity: 10,
        pricePerUnit: 450,
        gstPercent: 0,
        subTotal: 4500,
        grandTotal: 4500,
        expiryDate: "2027-12-28",
        deliveryStatus: "delivered",
      },
    ],
  });
  const creditDeliveredStatus = getInvoiceSealStatus(creditDelivered);
  assert.equal(creditDeliveredStatus.isPaid, false);
  assert.equal(creditDeliveredStatus.isDelivered, true);
  const creditDeliveredHtml = renderInvoiceHtml(creditDelivered);
  assert.ok(!creditDeliveredHtml.includes('alt="Paid"'));
  assert.ok(creditDeliveredHtml.includes('aria-label="Delivered"'));
  assert.ok(creditDeliveredHtml.includes("DELIVERED"));

  // Settled Credit bill + all items delivered -> BOTH PAID seal and DELIVERED seal
  const bothDone = makeBaseInvoice({
    paymentType: "credit",
    payments: [{ method: "credit", amount: 4500 }],
    paidAmount: 4500,
    isPaid: true,
    deliveryStatus: "delivered",
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        packingType: "10KG-CASE",
        quantity: 10,
        pricePerUnit: 450,
        gstPercent: 0,
        subTotal: 4500,
        grandTotal: 4500,
        expiryDate: "2027-12-28",
        deliveryStatus: "delivered",
      },
    ],
  });
  const bothStatus = getInvoiceSealStatus(bothDone);
  assert.equal(bothStatus.isPaid, true);
  assert.equal(bothStatus.isDelivered, true);
  const bothHtml = renderInvoiceHtml(bothDone);
  assert.ok(bothHtml.includes('alt="Paid"'));
  assert.ok(bothHtml.includes('aria-label="Delivered"'));

  // Partial delivery (1 of 2 items delivered) -> NOT delivered yet
  const partialDelivery = makeBaseInvoice({
    deliveryStatus: "not_delivered",
    items: [
      { productId: "p_ginger", godown: "CGD", quantity: 5, pricePerUnit: 450, gstPercent: 0, subTotal: 2250, grandTotal: 2250, deliveryStatus: "delivered" },
      { productId: "p_ginger", godown: "CGD", quantity: 5, pricePerUnit: 450, gstPercent: 0, subTotal: 2250, grandTotal: 2250, deliveryStatus: "not_delivered" },
    ],
  });
  assert.equal(getInvoiceSealStatus(partialDelivery).isDelivered, false);
});

test("5. Grand Total and Total Rate show MVR only once in InvoiceModal and buildInvoicePdf", async () => {
  const entry = makeBaseInvoice({
    paymentType: "transfer",
    payments: [{ method: "transfer", amount: 4500 }],
    isPaid: true,
    deliveryStatus: "delivered",
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        packingType: "10KG-CASE",
        quantity: 10,
        pricePerUnit: 450,
        gstPercent: 0,
        subTotal: 4500,
        grandTotal: 4500,
        expiryDate: "2027-12-28",
        deliveryStatus: "delivered",
      },
    ],
  });

  const html = renderInvoiceHtml(entry);
  assert.ok(html.includes("Grand Total:"));
  assert.ok(html.includes("Total Rate:"));
  assert.ok(!html.includes("Grand Total (MVR):"), "Must not duplicate MVR in Grand Total label");
  assert.ok(!html.includes("Total Rate (MVR):"), "Must not duplicate MVR in Total Rate label");
  assert.match(html, /Grand Total:<\/span><span[^>]*>MVR 4,500\.00<\/span>/);

  const doc = await buildInvoicePdf(entry, PRODUCTS, "city_sales");
  const pdfText = JSON.stringify((doc.internal as any).pages);
  assert.ok(pdfText.includes("TAX INVOICE"));
  assert.ok(pdfText.includes("GRAND TOTAL:"));
  assert.ok(!pdfText.includes("GRAND TOTAL (MVR):"), "PDF must not duplicate MVR in GRAND TOTAL label");
  assert.ok(!pdfText.includes("Total Rate (MVR):"), "PDF must not duplicate MVR in Total Rate label");
  assert.ok(pdfText.includes("PAYMENT: TRANSFER"));
  assert.ok(pdfText.includes("DELIVERED"));
  assert.ok(
    pdfText.includes("/I0 Do") || pdfText.includes("PAID"),
    "City Sales PDF must embed the official City Sales Paid seal image (or fallback PAID stamp)"
  );
  assert.ok(
    pdfText.includes("/I0 Do"),
    "City Sales paid PDF must embed the official City Sales Paid seal PNG image XObject"
  );
});

test("6. A4 mode prints strictly from top of A4 page (no A5 centering) and builds native A4 PDF", async () => {
  const entry = makeBaseInvoice({
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        packingType: "10KG-CASE",
        quantity: 10,
        pricePerUnit: 450,
        gstPercent: 0,
        subTotal: 4500,
        grandTotal: 4500,
        expiryDate: "2027-12-28",
      },
      {
        productId: "p_ginger",
        godown: "CGP",
        packingType: "10KG-CASE",
        quantity: 5,
        pricePerUnit: 450,
        gstPercent: 0,
        subTotal: 2250,
        grandTotal: 2250,
        expiryDate: "2027-12-28",
      },
    ],
  });

  const a4Html = renderToStaticMarkup(
    React.createElement(InvoiceModal, {
      isOpen: true,
      onClose: () => {},
      invoice: entry,
      products: PRODUCTS,
      activeCompanyId: "city_sales",
      defaultPaperSize: "a4",
    })
  );
  assert.match(a4Html, /@page\s*\{\s*size:\s*A4 portrait;\s*margin:\s*8mm;/i, "A4 print must set @page size: A4 portrait");
  assert.ok(a4Html.includes("A4 Portrait"), "A4 badge must display A4 Portrait");
  assert.ok(a4Html.includes("Print (A4)"), "Print button must show Print (A4)");
  assert.match(a4Html, /\.print-area\s*\{[\s\S]*top:\s*0\s*!important;[\s\S]*margin:\s*0\s*!important;/i);

  const a4Doc = await buildInvoicePdf(entry, PRODUCTS, "city_sales", { paperSize: "a4" });
  assert.ok(Math.abs(a4Doc.internal.pageSize.getWidth() - 210) < 1, "A4 PDF width must be 210mm");
  assert.ok(Math.abs(a4Doc.internal.pageSize.getHeight() - 297) < 1, "A4 PDF height must be 297mm");

  const a5Doc = await buildInvoicePdf(entry, PRODUCTS, "city_sales");
  assert.ok(Math.abs(a5Doc.internal.pageSize.getWidth() - 148) < 1, "Default PDF width must remain 148mm (A5)");
  assert.ok(Math.abs(a5Doc.internal.pageSize.getHeight() - 210) < 1, "Default PDF height must remain 210mm (A5)");
});

test("7. Printed invoice and PDF include Sr.No and Godown details on every line and in header", async () => {
  const entry = makeBaseInvoice({
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        packingType: "10KG-CASE",
        quantity: 10,
        pricePerUnit: 450,
        gstPercent: 0,
        subTotal: 4500,
        grandTotal: 4500,
        expiryDate: "2027-12-28",
      },
      {
        productId: "p_ginger",
        godown: "CGP",
        packingType: "10KG-CASE",
        quantity: 4,
        pricePerUnit: 450,
        gstPercent: 0,
        subTotal: 1800,
        grandTotal: 1800,
        expiryDate: "2027-12-28",
      },
    ],
  });

  const html = renderInvoiceHtml(entry);
  assert.ok(html.includes(">Sr.No<"), "Invoice table must include Sr.No header");
  assert.ok(html.includes(">Godown<"), "Invoice table must include Godown header");
  assert.ok(html.includes("Godowns:"), "Multi-godown header summary must show Godowns:");
  assert.ok(html.includes("CGD, CGP"), "Header summary must list both godowns");
  assert.ok(html.includes(">1<") && html.includes(">2<"), "Rows must show serial numbers 1 and 2");
  assert.ok(html.includes(">CGD<") && html.includes(">CGP<"), "Rows must show per-item godown codes");

  for (const paperSize of ["a5", "a4"] as const) {
    const doc = await buildInvoicePdf(entry, PRODUCTS, "city_sales", { paperSize });
    const pdfText = JSON.stringify((doc.internal as any).pages);
    assert.ok(pdfText.includes("SR.NO"), `${paperSize.toUpperCase()} PDF must include SR.NO column`);
    assert.ok(pdfText.includes("GODOWN"), `${paperSize.toUpperCase()} PDF must include GODOWN column`);
    assert.ok(pdfText.includes("CGD"), `${paperSize.toUpperCase()} PDF must show CGD godown`);
    assert.ok(pdfText.includes("CGP"), `${paperSize.toUpperCase()} PDF must show CGP godown`);
  }
});

test("8. Cash Sales Billing defaults Customer Name to CASH while Credit Billing and Quotation stay empty", async () => {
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

  const SalesPage = (await import("../../frontend/src/app/pages/SalesPage.tsx")).default;

  const cashHtml = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products: PRODUCTS,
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
      viewMode: "new",
    })
  );
  assert.ok(
    cashHtml.includes('value="CASH"'),
    "Cash Sales Billing must default Customer Name input to CASH"
  );
  assert.ok(
    !cashHtml.includes('aria-disabled="true" title="Customer'),
    "Auto-default CASH must keep CREDIT button clickable so users can switch to Credit in 1 click"
  );

  (globalThis as any).localStorage.clear();
  (globalThis as any).sessionStorage.clear();
  const creditHtml = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products: PRODUCTS,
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
  assert.ok(
    !creditHtml.includes('value="CASH"'),
    "Credit Sales Billing must NOT default Customer Name to CASH"
  );

  (globalThis as any).localStorage.clear();
  (globalThis as any).sessionStorage.clear();
  const quotationHtml = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products: PRODUCTS,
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
      transactionType: "quotation",
      viewMode: "new",
    })
  );
  assert.ok(
    !quotationHtml.includes('value="CASH"'),
    "Sales Quotation must NOT default Customer Name to CASH"
  );
});

test("9. Full long item names wrap cleanly and stay 100% visible in both A5 and A4 PDFs (zero truncation)", async () => {
  const longName = "ANCHOR FULL CREAM MILK POWDER 12X900G CARTON NEW ZEALAND";
  const longProducts: Product[] = [
    ...PRODUCTS,
    {
      id: "p_anchor_long",
      name: longName,
      category: "Dairy",
      unit: "CARTON",
      packingType: "12X900G-CTN",
      buyPrice: 1200,
      sellPrice: 1450,
      gstPercent: 8,
      isPerishable: true,
      expiryDays: 365,
      stock: 40,
      godownStocks: { CGD: 40 },
    },
  ];

  const longInvoice = makeBaseInvoice({
    items: [
      {
        productId: "p_anchor_long",
        godown: "CGD",
        packingType: "12X900G-CTN",
        quantity: 2,
        pricePerUnit: 1450,
        gstPercent: 8,
        subTotal: 2900,
        grandTotal: 3132,
        expiryDate: "2027-12-28",
      },
    ],
    subTotal: 2900,
    grandTotal: 3132,
  });

  const requiredTokens = ["ANCHOR", "FULL", "CREAM", "MILK", "POWDER", "12X900G", "CARTON", "NEW", "ZEALAND"];

  for (const paperSize of ["a5", "a4"] as const) {
    // 1. Tax Invoice PDF
    const doc = await buildInvoicePdf(longInvoice, longProducts, "city_sales", { paperSize });
    const rawStream = JSON.stringify((doc.internal as any).pages);
    for (const token of requiredTokens) {
      assert.ok(
        rawStream.includes(token),
        `${paperSize.toUpperCase()} Tax Invoice PDF must include full item name token "${token}" without truncation`
      );
    }
    assert.ok(
      !rawStream.includes("ANCHOR FULL CREAM..."),
      `${paperSize.toUpperCase()} Tax Invoice PDF must never truncate item name with ellipsis`
    );

    // 2. Delivery Note PDF
    const dnDoc = await buildInvoicePdf(
      { ...longInvoice, invoiceNo: "DN-584096", subType: "delivery_note" },
      longProducts,
      "city_sales",
      { paperSize }
    );
    const dnStream = JSON.stringify((dnDoc.internal as any).pages);
    for (const token of requiredTokens) {
      assert.ok(
        dnStream.includes(token),
        `${paperSize.toUpperCase()} Delivery Note PDF must include full item name token "${token}" without truncation`
      );
    }
  }
});

test("10. InvoiceModal Preview, Hard-Copy A5 Print, and PDF all use clean ink-saving white layout with single-line product fit", async () => {
  const html = renderInvoiceHtml(
    makeBaseInvoice({
      isPaid: true,
      deliveryStatus: "delivered",
      items: [
        {
          productId: "p_ginger",
          godown: "CGD",
          packingType: "10KG-CASE",
          quantity: 10,
          pricePerUnit: 450,
          gstPercent: 0,
          subTotal: 4500,
          grandTotal: 4500,
          expiryDate: "2027-12-28",
          deliveryStatus: "delivered",
        },
      ],
    })
  );

  // Clean ink-saving white Preview & Print matching user's preferred layout (zero heavy dark/black banners)
  assert.ok(!html.includes("rgb(17, 24, 39)"), "Preview & Print must stay clean ink-saving white (no heavy black ink blocks)");
  assert.ok(html.includes("invoice-product-col"), "Product column must apply dedicated print width for single-line hard-copy fit");
  assert.match(html, /table-layout:\s*fixed\s*!important/i, "Print table must use fixed 100% column layout so right edge never clips on A5/A4");
  assert.match(html, /\.print-area tbody[\s\S]*font-size:\s*9\.2px\s*!important/i, "A5 Print CSS must use readable preview-matched 9.2px font size while staying single-line");
  assert.ok(html.includes("invoice-bottom-row"), "Bottom Bank Details & Totals row must stay side-by-side on A5 print");
  assert.ok(html.includes("display: table-header-group"), "Multi-page prints must repeat table header cleanly");

  // PDF & Viber use the exact same clean ink-saving layout positions
  const pdfDoc = await buildInvoicePdf(
    makeBaseInvoice({
      invoiceNo: "QTN-943770",
      subType: "quotation",
      note: "Reference: 29-12-26-LL",
    }),
    PRODUCTS,
    "city_sales",
    { paperSize: "a5" }
  );
  const pdfStream = JSON.stringify((pdfDoc.internal as any).pages);
  assert.ok(pdfStream.includes("SALES QUOTATION"));
  assert.ok(pdfStream.includes("Customer Details:"));
  assert.ok(pdfStream.includes("29-12-26-LL"));
  assert.ok(!pdfStream.includes("Reference: Reference:"), "PDF must never duplicate Reference: prefix");
});

test("11. Sales Delivery Note Final Delivery option controls DELIVERED seal and renders confirmation UI", async () => {
  // All godown items delivered, but Final Delivery NOT confirmed yet -> DELIVERED seal must stay OFF
  const godownsDoneFinalPending = makeBaseInvoice({
    deliveryStatus: "delivered",
    finalDeliveryStatus: "not_delivered",
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        packingType: "10KG-CASE",
        quantity: 10,
        pricePerUnit: 450,
        gstPercent: 0,
        subTotal: 4500,
        grandTotal: 4500,
        expiryDate: "2027-12-28",
        deliveryStatus: "delivered",
      },
    ],
  });
  assert.equal(
    getInvoiceSealStatus(godownsDoneFinalPending).isDelivered,
    false,
    "DELIVERED seal must remain OFF until Final Delivery is confirmed"
  );
  const pendingHtml = renderInvoiceHtml(godownsDoneFinalPending);
  assert.ok(!pendingHtml.includes('aria-label="Delivered"'), "Invoice preview must hide DELIVERED seal before Final Delivery");

  // Final Delivery confirmed after godowns done -> DELIVERED seal turns ON in both modal and PDF
  const finalDeliveredEntry = {
    ...godownsDoneFinalPending,
    finalDeliveryStatus: "delivered" as const,
    finalDeliveredBy: "Admin",
  };
  assert.equal(
    getInvoiceSealStatus(finalDeliveredEntry).isDelivered,
    true,
    "DELIVERED seal must turn ON once Final Delivery is confirmed"
  );
  const confirmedHtml = renderInvoiceHtml(finalDeliveredEntry);
  assert.ok(confirmedHtml.includes('aria-label="Delivered"'), "Invoice preview must show DELIVERED seal after Final Delivery");

  const confirmedPdf = await buildInvoicePdf(finalDeliveredEntry, PRODUCTS, "city_sales");
  assert.ok(JSON.stringify((confirmedPdf.internal as any).pages).includes("DELIVERED"));

  // Partial godown delivery cannot show DELIVERED seal even if finalDeliveryStatus is set
  const partialWithFinal = makeBaseInvoice({
    deliveryStatus: "not_delivered",
    finalDeliveryStatus: "delivered",
    items: [
      { productId: "p_ginger", godown: "CGD", quantity: 5, pricePerUnit: 450, gstPercent: 0, subTotal: 2250, grandTotal: 2250, deliveryStatus: "delivered" },
      { productId: "p_ginger", godown: "CGP", quantity: 5, pricePerUnit: 450, gstPercent: 0, subTotal: 2250, grandTotal: 2250, deliveryStatus: "not_delivered" },
    ],
  });
  assert.equal(getInvoiceSealStatus(partialWithFinal).isDelivered, false);

  // DeliveryItemsTable shows Final Delivery bar for Sales Delivery Notes (verb="Delivered") and hides it on GRN (verb="Received")
  const dnReadyHtml = renderToStaticMarkup(
    React.createElement(DeliveryItemsTable, {
      entry: godownsDoneFinalPending,
      items: godownsDoneFinalPending.items!,
      products: PRODUCTS,
      verb: "Delivered",
      onUpdateStatus: () => {},
      onUpdateFinalDelivery: () => {},
    })
  );
  assert.ok(dnReadyHtml.includes("Final Delivery: READY TO CONFIRM"));
  assert.ok(dnReadyHtml.includes("Final Delivery"));
  assert.ok(dnReadyHtml.includes("Not Final Delivered"));

  const dnConfirmedHtml = renderToStaticMarkup(
    React.createElement(DeliveryItemsTable, {
      entry: finalDeliveredEntry,
      items: finalDeliveredEntry.items!,
      products: PRODUCTS,
      verb: "Delivered",
      onUpdateStatus: () => {},
      onUpdateFinalDelivery: () => {},
    })
  );
  assert.ok(dnConfirmedHtml.includes("Final Delivery: CONFIRMED"));
  assert.ok(dnConfirmedHtml.includes("Confirmed by Admin"));

  const grnHtml = renderToStaticMarkup(
    React.createElement(DeliveryItemsTable, {
      entry: godownsDoneFinalPending,
      items: godownsDoneFinalPending.items!,
      products: PRODUCTS,
      verb: "Received",
      onUpdateStatus: () => {},
    })
  );
  assert.ok(!grnHtml.includes("final-delivery-bar"), "Purchase GRN must not display Sales Final Delivery bar");
});

test("12. Standalone iframe print engine anchors both A5 and A4 strictly to the top of page with 1-click Print (A5) and Print (A4)", () => {
  const modalHtml = renderInvoiceHtml(makeBaseInvoice());
  assert.ok(modalHtml.includes("Print (A5)"), "Toolbar must show 1-click Print (A5) button");
  assert.ok(modalHtml.includes("Print (A4)"), "Toolbar must show 1-click Print (A4) button");
  assert.ok(modalHtml.includes("print:static"), "Modal backdrop must include Tailwind print:static override");
  assert.ok(modalHtml.includes("print:items-start"), "Modal backdrop must include Tailwind print:items-start override");

  for (const paperSize of ["a5", "a4"] as const) {
    const doc = buildStandaloneInvoicePrintDocument({
      contentHtml: '<div class="print-area"><h1>CITY SALES PVT LTD</h1></div>',
      title: "City Sales Pvt Ltd",
      paperSize,
      stylesheetHrefs: ["https://rjgoc.com/assets/index.css"],
    });
    assert.match(
      doc,
      new RegExp(`@page\\s*\\{[\\s\\S]*size:\\s*${paperSize.toUpperCase()} portrait;`, "i"),
      `Standalone ${paperSize.toUpperCase()} print doc must declare @page size: ${paperSize.toUpperCase()} portrait`
    );
    assert.match(doc, /html,\s*body\s*\{[\s\S]*height:\s*auto\s*!important;[\s\S]*margin:\s*0\s*!important;[\s\S]*display:\s*block\s*!important;[\s\S]*vertical-align:\s*top\s*!important;/i);
    assert.match(doc, /\.print-area\s*\{[\s\S]*position:\s*static\s*!important;[\s\S]*top:\s*0\s*!important;[\s\S]*margin:\s*0\s*!important;/i);
    assert.ok(!doc.includes("items-center justify-center"), "Standalone print document must never include centered modal backdrop");
  }
});

test("13. Delivery Note, GRN, Sales Billing, and Purchase Billing apply strong Pink/Blue/Green row tints with white borders", () => {
  // 1. Partial Delivery Note -> Strong Pink + white border
  const partialDn = makeBaseInvoice({
    id: "dn_partial",
    invoiceNo: "DN-1001",
    subType: "delivery_note",
    deliveryStatus: "not_delivered",
    finalDeliveryStatus: "not_delivered",
    items: [
      { productId: "p_ginger", godown: "CGD", quantity: 5, pricePerUnit: 450, gstPercent: 0, subTotal: 2250, grandTotal: 2250, deliveryStatus: "delivered" },
      { productId: "p_ginger", godown: "CGP", quantity: 5, pricePerUnit: 450, gstPercent: 0, subTotal: 2250, grandTotal: 2250, deliveryStatus: "not_delivered" },
    ],
  });
  const pinkCls = deliveryRowTint(partialDn);
  assert.ok(pinkCls.includes("bg-pink-300"), "Partial delivery must use strong pink background");
  assert.ok(pinkCls.includes("border-white"), "Partial pink row must include white row border");

  // 2. All godowns delivered, Final Delivery pending -> Strong Blue + white border
  const godownsDoneDn = makeBaseInvoice({
    id: "dn_blue",
    invoiceNo: "DN-1002",
    subType: "delivery_note",
    deliveryStatus: "delivered",
    finalDeliveryStatus: "not_delivered",
    items: [
      { productId: "p_ginger", godown: "CGD", quantity: 10, pricePerUnit: 450, gstPercent: 0, subTotal: 4500, grandTotal: 4500, deliveryStatus: "delivered" },
    ],
  });
  const blueCls = deliveryRowTint(godownsDoneDn);
  assert.ok(blueCls.includes("bg-sky-300"), "All godowns delivered (pending final) must use strong blue background");
  assert.ok(blueCls.includes("border-white"), "Blue row must include white row border");

  // 3. Final Delivery confirmed -> Strong Green + white border
  const finalDeliveredDn = {
    ...godownsDoneDn,
    id: "dn_green",
    invoiceNo: "DN-1003",
    finalDeliveryStatus: "delivered" as const,
  };
  const greenCls = deliveryRowTint(finalDeliveredDn);
  assert.ok(greenCls.includes("bg-emerald-300"), "Final delivered row must use strong green background");
  assert.ok(greenCls.includes("border-white"), "Green row must include white row border");

  // 4. Sales Billing (Accounts) resolves linked Delivery Note status -> Pink / Blue / Green with white border
  const salesBillPartial = makeBaseInvoice({
    id: "bill_1001",
    invoiceNo: "1001",
    subType: "billing",
    deliveryStatus: "not_delivered",
    items: [{ productId: "p_ginger", godown: "CGD", quantity: 10, pricePerUnit: 450, gstPercent: 0, subTotal: 4500, grandTotal: 4500, deliveryStatus: "not_delivered" }],
  });
  assert.ok(deliveryRowTint(salesBillPartial, [salesBillPartial, partialDn]).includes("bg-pink-300"));

  const salesBillFinal = makeBaseInvoice({
    id: "bill_1003",
    invoiceNo: "1003",
    subType: "billing",
    deliveryStatus: "not_delivered",
    items: [{ productId: "p_ginger", godown: "CGD", quantity: 10, pricePerUnit: 450, gstPercent: 0, subTotal: 4500, grandTotal: 4500, deliveryStatus: "not_delivered" }],
  });
  assert.ok(deliveryRowTint(salesBillFinal, [salesBillFinal, finalDeliveredDn]).includes("bg-emerald-300"));

  // 5. Purchase Billing (Accounts) resolves linked GRN status -> Pink (partial) / Blue (all received) with white border
  const partialGrn = makeBaseInvoice({
    id: "grn_2001",
    invoiceNo: "GRN-2001",
    type: "in",
    subType: "grn",
    deliveryStatus: "not_delivered",
    items: [
      { productId: "p_ginger", godown: "CGD", quantity: 5, pricePerUnit: 350, gstPercent: 0, subTotal: 1750, grandTotal: 1750, deliveryStatus: "delivered" },
      { productId: "p_ginger", godown: "CGP", quantity: 5, pricePerUnit: 350, gstPercent: 0, subTotal: 1750, grandTotal: 1750, deliveryStatus: "not_delivered" },
    ],
  });
  const purBillPartial = makeBaseInvoice({
    id: "pur_2001",
    invoiceNo: "2001",
    type: "in",
    subType: "billing",
    deliveryStatus: "not_delivered",
    items: [{ productId: "p_ginger", godown: "CGD", quantity: 10, pricePerUnit: 350, gstPercent: 0, subTotal: 3500, grandTotal: 3500, deliveryStatus: "not_delivered" }],
  });
  const purPink = deliveryRowTint(purBillPartial, [purBillPartial, partialGrn]);
  assert.ok(purPink.includes("bg-pink-300") && purPink.includes("border-white"));

  const receivedGrn = {
    ...partialGrn,
    id: "grn_2002",
    invoiceNo: "GRN-2002",
    deliveryStatus: "delivered" as const,
    items: partialGrn.items!.map((it) => ({ ...it, deliveryStatus: "delivered" as const })),
  };
  const purBillReceived = { ...purBillPartial, id: "pur_2002", invoiceNo: "2002" };
  const purBlue = deliveryRowTint(purBillReceived, [purBillReceived, receivedGrn]);
  assert.ok(purBlue.includes("bg-sky-300") && purBlue.includes("border-white"));
});

test("14. DeliveryItemsTable provides Camera + Gallery attach, Expiry Date, screen-fit layout, and DN/GRN omit Rate & Amount", async () => {
  const dnEntry = makeBaseInvoice({
    id: "dn_cam_exp",
    invoiceNo: "DN-943800",
    type: "out",
    subType: "delivery_note",
    items: [
      {
        productId: "p_ginger",
        godown: "CGD",
        packingType: "10KG-CASE",
        quantity: 10,
        pricePerUnit: 450,
        gstPercent: 8,
        subTotal: 4500,
        grandTotal: 4860,
        expiryDate: "2027-12-28",
        deliveryStatus: "not_delivered",
      },
    ],
  });

  // 1. DeliveryItemsTable shows Camera (capture="environment") + Gallery + Expiry Date and fits screen without min-w-[840px]
  const tableHtml = renderToStaticMarkup(
    React.createElement(DeliveryItemsTable, {
      entry: dnEntry,
      items: dnEntry.items!,
      products: PRODUCTS,
      verb: "Delivered",
      allowPhoto: true,
      onUpdateStatus: () => {},
      onUpdateFinalDelivery: () => {},
      onUpdatePhoto: () => {},
    })
  );
  assert.ok(tableHtml.includes('capture="environment"'), "DeliveryItemsTable must provide a native Camera input with capture=environment");
  assert.ok(tableHtml.includes("Camera"), "DeliveryItemsTable must render Camera attach button");
  assert.ok(tableHtml.includes("Gallery"), "DeliveryItemsTable must render Gallery attach button");
  assert.ok(tableHtml.includes("Expiry Date"), "DeliveryItemsTable must display Expiry Date column");
  assert.ok(tableHtml.includes("28/12/2027"), "DeliveryItemsTable must display formatted item expiry date");
  assert.ok(!tableHtml.includes("min-w-[840px]"), "DeliveryItemsTable must fit screen cleanly without hardcoded 840px overflow");

  // 2. Delivery Note & GRN InvoiceModal Preview/Print hide Rate, GST Amt, Total Rate, and Grand Total
  const grnEntry = makeBaseInvoice({
    id: "grn_no_price",
    invoiceNo: "GRN-943801",
    type: "in",
    subType: "grn",
    items: dnEntry.items,
  });
  for (const [label, docEntry] of [
    ["Delivery Note", dnEntry],
    ["GRN", grnEntry],
  ] as const) {
    const modalHtml = renderInvoiceHtml(docEntry);
    assert.ok(modalHtml.includes("Expiry Date"), `${label} preview must show Expiry Date`);
    assert.ok(modalHtml.includes("28/12/2027"), `${label} preview must display formatted expiry date`);
    assert.ok(!modalHtml.includes(">Rate<"), `${label} preview must NOT show Rate column`);
    assert.ok(!modalHtml.includes(">GST Amt<"), `${label} preview must NOT show GST Amt column`);
    assert.ok(!modalHtml.includes(">Total Rate<"), `${label} preview must NOT show Total Rate column`);
    assert.ok(!modalHtml.includes("Grand Total:"), `${label} preview must NOT show Grand Total amount`);

    const pdf = await buildInvoicePdf(docEntry, PRODUCTS, "city_sales", { paperSize: "a5" });
    const stream = JSON.stringify((pdf.internal as any).pages);
    assert.ok(stream.includes("EXPIRY"), `${label} PDF must include EXPIRY column`);
    assert.ok(stream.includes("28/12/2027"), `${label} PDF must include formatted expiry date`);
    assert.ok(!stream.includes("GRAND TOTAL:"), `${label} PDF must NOT include GRAND TOTAL amount`);
    assert.ok(!stream.includes("(RATE)"), `${label} PDF must NOT include RATE column`);
  }
});

test("14. City Sales Paid seal prints as synchronous opaque base64 PNG (never empty rotated square box)", async () => {
  const { default: PaymentStamp, loadPaidStampDataUrl } = await import(
    "../../frontend/src/app/components/PaymentStamp.tsx"
  );
  const { CITY_SALES_PAID_STAMP_PRINT_DATA_URL } = await import(
    "../../frontend/src/app/assets/stamps/citySalesPaidStampDataUrl.ts"
  );

  // 1. Print seal PNG is a valid opaque RGB PNG (colorType === 2, zero alpha channel)
  assert.ok(CITY_SALES_PAID_STAMP_PRINT_DATA_URL.startsWith("data:image/png;base64,"));
  const pngBuf = Buffer.from(CITY_SALES_PAID_STAMP_PRINT_DATA_URL.replace("data:image/png;base64,", ""), "base64");
  assert.equal(pngBuf.slice(0, 8).toString("hex"), "89504e470d0a1a0a", "Print seal must be a valid PNG");
  assert.equal(pngBuf[25], 2, "Print seal must be opaque RGB (colorType=2) so Windows laser printers never draw an empty alpha square");

  // 2. loadPaidStampDataUrl resolves synchronously for both companyId and companyName fallback
  const byId = await loadPaidStampDataUrl("city_sales");
  const byUpper = await loadPaidStampDataUrl("CITY_SALES");
  const byName = await loadPaidStampDataUrl("", "City Sales Pvt Ltd");
  assert.equal(byId, CITY_SALES_PAID_STAMP_PRINT_DATA_URL);
  assert.equal(byUpper, CITY_SALES_PAID_STAMP_PRINT_DATA_URL);
  assert.equal(byName, CITY_SALES_PAID_STAMP_PRINT_DATA_URL);

  // 3. PaymentStamp variant="print" renders inlined data URL with sync decoding and zero CSS rotation box
  const stampHtml = renderToStaticMarkup(
    React.createElement(PaymentStamp, {
      paid: true,
      companyId: "city_sales",
      companyName: "City Sales Pvt Ltd",
      variant: "print",
      size: 76,
      className: "invoice-seal-paid",
    })
  );
  assert.ok(stampHtml.includes("data:image/png;base64,"), "Paid seal must embed synchronous base64 PNG data URL");
  assert.ok(stampHtml.includes('decoding="sync"'), "Paid seal must decode synchronously before print");
  assert.ok(!stampHtml.includes("rotate(-8deg)"), "Print variant must bake tilt into pixels instead of CSS rotate() to avoid bounding-box borders");

  // 4. InvoiceModal renders the inlined City Sales Paid seal on paid City Sales bills
  const paidBill = makeBaseInvoice({
    id: "sl29_paid_seal",
    invoiceNo: "SL29",
    paymentType: "cash",
    isPaid: true,
    paidAmount: 509.5,
  });
  const modalHtml = renderInvoiceHtml(paidBill);
  assert.ok(
    modalHtml.includes(CITY_SALES_PAID_STAMP_PRINT_DATA_URL.slice(0, 64)),
    "InvoiceModal must render the inlined opaque City Sales Paid seal data URL"
  );

  // 5. invoicePrint.ts must not hide the print portal with display:none on screen (which skips image decoding in Edge)
  const fsMod = await import("node:fs");
  const pathMod = await import("node:path");
  const printEngineSrc = fsMod.readFileSync(
    pathMod.resolve("frontend/src/app/utils/invoicePrint.ts"),
    "utf8"
  );
  assert.ok(!printEngineSrc.includes("#${PORTAL_ID} {\n          display: none"), "Print portal must not use display:none on screen");
  assert.ok(printEngineSrc.includes("canvas.toDataURL(\"image/png\")"), "Print engine must synchronously inline loaded external images via canvas");
});
