import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import InvoiceModal from "../../frontend/src/app/components/InvoiceModal.tsx";
import { buildInvoicePdf } from "../../frontend/src/app/utils/invoicePdf.ts";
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
  assert.ok(pdfText.includes("PAID"));
});
