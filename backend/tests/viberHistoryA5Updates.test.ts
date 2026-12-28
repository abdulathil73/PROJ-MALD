import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as any).React = React;

import uploadsRoutes from "../routes/uploads.routes.ts";
import { rowToEntry, rowToSpoilage, rowToVoucher } from "../db/mappers.ts";
import {
  HISTORY_RANGE_OPTIONS,
  THREE_MONTHS_HISTORY_DAYS,
  filterHistoryByRange,
  sortHistoryNewestFirst,
} from "../../frontend/src/app/utils/historySortUtils.ts";
import {
  buildInvoiceViberMessage,
  uploadPdfForViberLink,
} from "../../frontend/src/app/utils/viberDirect.ts";
import { buildInvoicePdf } from "../../frontend/src/app/utils/invoicePdf.ts";
import InvoiceModal from "../../frontend/src/app/components/InvoiceModal.tsx";
import type { Product, StockEntry } from "../../frontend/src/app/types.ts";

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: "p_1",
    name: "NESCAFE-12X200G",
    category: "Beverages",
    unit: "PKT",
    packingType: "12PKT CASE",
    packingTypes: ["12PKT CASE"],
    buyPrice: 2800,
    sellPrice: 3666.67,
    isPerishable: false,
    expiryDays: 365,
    stock: 20,
    gstPercent: 8,
    godownStocks: { CGD: 20 },
  },
];

const SAMPLE_SALE: StockEntry = {
  id: "inv_a5_1",
  invoiceNo: "INV-900101",
  type: "out",
  subType: "billing",
  date: "2026-12-28",
  partner: "HAFIL INVESTMENT",
  paymentType: "cash",
  productId: "p_1",
  godown: "CGD",
  quantity: 2,
  pricePerUnit: 3666.67,
  note: "Ref: PO-77",
  items: [
    {
      productId: "p_1",
      godown: "CGD",
      quantity: 2,
      unit: "PKT",
      packingType: "12PKT CASE",
      pricePerUnit: 3666.67,
      gstPercent: 8,
      subTotal: 7333.34,
      grandTotal: 7920,
      expiryDate: "2027-11-30",
    },
  ],
  subTotal: 7333.34,
  grandTotal: 7920,
};

test("1. Viber PDF upload supports base64 JSON fallback and /api/uploads/viber-send-pdf endpoint", async () => {
  const app = express();
  app.use(express.json({ limit: "25mb" }));
  app.use("/api/uploads", uploadsRoutes);
  const server = app.listen(0);
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const createdFiles: string[] = [];

  try {
    const samplePdf = "%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF\n";
    const sampleBase64 = Buffer.from(samplePdf, "utf8").toString("base64");

    // A. Base64 endpoint rejects non-PDF
    const badRes = await fetch(`${baseUrl}/api/uploads/viber-pdf-base64`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pdfBase64: Buffer.from("hello").toString("base64"), fileName: "bad.pdf" }),
    });
    assert.equal(badRes.status, 400);

    // B. Base64 endpoint stores valid PDF and serves it inline
    const b64Res = await fetch(`${baseUrl}/api/uploads/viber-pdf-base64`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pdfBase64: sampleBase64, fileName: "INV-900101.pdf" }),
    });
    assert.equal(b64Res.status, 201);
    const b64Json = await b64Res.json();
    assert.match(b64Json.url, /^\/api\/uploads\/viber-pdfs\/[a-f0-9]{24}_INV-900101\.pdf$/);
    assert.equal(b64Json.size, samplePdf.length);
    createdFiles.push(path.basename(b64Json.url));

    // C. viber-send-pdf hosts PDF and returns publicUrl cleanly
    const sendRes = await fetch(`${baseUrl}/api/uploads/viber-send-pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pdfBase64: sampleBase64,
        fileName: "INV-900101.pdf",
        phone: "+9607776831",
        caption: "Invoice #INV-900101",
        origin: "https://rjgoc.com",
      }),
    });
    assert.equal(sendRes.status, 201);
    const sendJson = await sendRes.json();
    assert.ok(sendJson.publicUrl.startsWith("https://rjgoc.com/api/uploads/viber-pdfs/"));
    assert.equal(sendJson.fileName, "INV-900101.pdf");
    createdFiles.push(path.basename(sendJson.url));

    // D. Viber message places Invoice PDF link prominently before line items
    const msg = buildInvoiceViberMessage({
      invoice: SAMPLE_SALE,
      products: SAMPLE_PRODUCTS,
      activeCompanyId: "city_sales",
      pdfUrl: sendJson.publicUrl,
    });
    const pdfIdx = msg.indexOf(sendJson.publicUrl);
    const itemsIdx = msg.indexOf("Items (1):");
    assert.ok(pdfIdx > 0, "PDF link must be present in Viber message");
    assert.ok(pdfIdx < itemsIdx, "Invoice PDF link must appear prominently above item list");
  } finally {
    server.close();
    (server as any).closeAllConnections?.();
    for (const f of createdFiles) {
      fs.rmSync(path.resolve("backend/uploads/viber-pdfs", f), { force: true });
    }
  }
});

test("2. sortHistoryNewestFirst puts newest date & newest same-day entry strictly on top across all types", () => {
  const mixed = [
    { id: "entry_1700000001000", date: "2026-10-01", seqOrder: 1, invoiceNo: "INV-001" },
    { id: "entry_1700000002000", date: "2026-12-28", seqOrder: 2, createdAt: "2026-12-28T08:00:00.000Z", invoiceNo: "INV-010" },
    { id: "entry_1700000005000", date: "2026-12-28", seqOrder: 5, createdAt: "2026-12-28T14:30:00.000Z", invoiceNo: "INV-012" },
    { id: "entry_1700000003000", date: "2026-12-28", seqOrder: 3, createdAt: "2026-12-28T11:15:00.000Z", invoiceNo: "INV-011" },
    { id: "entry_1700000004000", date: "2026-11-15", seqOrder: 4, invoiceNo: "INV-005" },
  ];

  const sorted = sortHistoryNewestFirst(mixed);
  assert.deepEqual(
    sorted.map((x) => x.invoiceNo),
    ["INV-012", "INV-011", "INV-010", "INV-005", "INV-001"]
  );

  // Also test DB mappers preserve seqOrder & createdAt for reliable newest-first ordering
  const mappedEntry: any = rowToEntry(
    {
      id: "e_1",
      product_id: "p_1",
      godown: "CGD",
      type: "in",
      quantity: 5,
      price_per_unit: 10,
      date: "2026-12-28",
      partner: "SUPP",
      seq_order: 42,
      created_at: new Date("2026-12-28T10:00:00.000Z"),
    },
    [],
    []
  );
  assert.equal(mappedEntry.seqOrder, 42);
  assert.equal(mappedEntry.createdAt, "2026-12-28T10:00:00.000Z");

  const mappedVoucher: any = rowToVoucher({
    id: "v_1",
    voucher_no: "PAY-1",
    type: "payment",
    date: "2026-12-28",
    debit_account: "A",
    credit_account: "B",
    amount: 100,
    mode: "cash",
    seq_order: 19,
    created_at: new Date("2026-12-28T12:00:00.000Z"),
  });
  assert.equal(mappedVoucher.seqOrder, 19);
  assert.equal(mappedVoucher.createdAt, "2026-12-28T12:00:00.000Z");

  const mappedSpoilage: any = rowToSpoilage({
    id: "s_1",
    spoilage_no: "SPL-1",
    product_id: "p_1",
    product_name: "ONION",
    godown: "CGD",
    quantity: 3,
    unit: "kg",
    unit_cost: 20,
    total_loss: 60,
    date: "2026-12-28",
    reason: "Rot",
    seq_order: 7,
    created_at: new Date("2026-12-28T09:00:00.000Z"),
  });
  assert.equal(mappedSpoilage.seqOrder, 7);
});

test("3. History 3-month window retains >= 3 full months of history while All History keeps everything", () => {
  assert.ok(THREE_MONTHS_HISTORY_DAYS >= 90, "3-month window must cover at least 90 days");
  assert.ok(HISTORY_RANGE_OPTIONS.some((o) => o.value === "3m"));
  assert.ok(HISTORY_RANGE_OPTIONS.some((o) => o.value === "all"));

  const records = [
    { id: "r_today", date: "2026-12-28" },
    { id: "r_45d", date: "2026-11-13" },
    { id: "r_89d", date: "2026-09-30" },
    { id: "r_120d", date: "2026-08-30" },
  ];

  const last3m = filterHistoryByRange(records, "3m", "2026-12-28");
  assert.deepEqual(
    last3m.map((r) => r.id),
    ["r_today", "r_45d", "r_89d"]
  );

  const all = filterHistoryByRange(records, "all", "2026-12-28");
  assert.equal(all.length, 4);
});

test("4. All Sale & Purchase prints default to A5 portrait in both InvoiceModal and buildInvoicePdf", async () => {
  // Check InvoiceModal @page rule for Sales and Purchase
  const saleHtml = renderToStaticMarkup(
    React.createElement(InvoiceModal, {
      isOpen: true,
      invoice: SAMPLE_SALE,
      products: SAMPLE_PRODUCTS,
      activeCompanyId: "city_sales",
      onClose: () => {},
    })
  );
  assert.match(saleHtml, /@page\s*\{\s*size:\s*A5 portrait;/i, "Sales print must set @page size: A5 portrait");
  assert.match(saleHtml, /A5 Default/);

  const purchaseHtml = renderToStaticMarkup(
    React.createElement(InvoiceModal, {
      isOpen: true,
      invoice: { ...SAMPLE_SALE, id: "pur_a5_1", invoiceNo: "BILL-5001", type: "in", partner: "MWI TRADERS" },
      products: SAMPLE_PRODUCTS,
      activeCompanyId: "city_sales",
      onClose: () => {},
    })
  );
  assert.match(purchaseHtml, /@page\s*\{\s*size:\s*A5 portrait;/i, "Purchase print must set @page size: A5 portrait");

  // Check buildInvoicePdf outputs real A5 dimensions (148mm × 210mm) and paginates multi-item bills cleanly
  const saleDoc = await buildInvoicePdf(SAMPLE_SALE, SAMPLE_PRODUCTS, "city_sales");
  const w = Math.round(saleDoc.internal.pageSize.getWidth());
  const h = Math.round(saleDoc.internal.pageSize.getHeight());
  assert.equal(w, 148, "Invoice PDF width must be A5 portrait (148mm)");
  assert.equal(h, 210, "Invoice PDF height must be A5 portrait (210mm)");

  // Multi-item bill (35 rows) should cleanly auto-paginate on A5 without throwing
  const manyItemsSale: StockEntry = {
    ...SAMPLE_SALE,
    items: Array.from({ length: 35 }, (_, i) => ({
      productId: "p_1",
      productName: `PRODUCT ITEM ${i + 1}`,
      godown: "CGD",
      quantity: i + 1,
      packingType: "12PKT CASE",
      pricePerUnit: 100,
      gstPercent: 8,
      subTotal: (i + 1) * 100,
      grandTotal: (i + 1) * 108,
      expiryDate: "2027-12-01",
    })),
  };
  const multiPageDoc = await buildInvoicePdf(manyItemsSale, SAMPLE_PRODUCTS, "city_sales");
  assert.ok(multiPageDoc.getNumberOfPages() >= 2, "35-item A5 invoice must paginate across multiple A5 pages");
});

test("5. All major history pages wire sortHistoryNewestFirst, scrollable containers, and Physical Stock History preservation", () => {
  const root = path.resolve(process.cwd(), "frontend/src/app");
  const pagesToCheck = [
    "pages/SalesPage.tsx",
    "pages/PurchasePage.tsx",
    "pages/VouchersPage.tsx",
    "pages/LogisticsPage.tsx",
    "pages/ClosingStockPage.tsx",
    "pages/PurchaseSpoilagePage.tsx",
    "pages/ReportsPage.tsx",
    "pages/BrsPage.tsx",
    "components/DayEndReportView.tsx",
    "components/ProductHistoryModal.tsx",
  ];
  for (const rel of pagesToCheck) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.ok(src.includes("sortHistoryNewestFirst"), `${rel} must sort history newest-first`);
  }

  const closingSrc = fs.readFileSync(path.join(root, "pages/ClosingStockPage.tsx"), "utf8");
  assert.ok(closingSrc.includes("Physical Stock History"), "ClosingStockPage must label Physical Stock History clearly");
  assert.ok(closingSrc.includes("Recent Physical Stock Entries History"), "ClosingStockPage must show recent physical stock history preview");

  const featuresRouteSrc = fs.readFileSync(path.resolve(process.cwd(), "backend/routes/features.routes.ts"), "utf8");
  assert.match(
    featuresRouteSrc,
    /COALESCE\(extra->>'status', ''\) = 'draft'/,
    "POST /closing-stocks must only clear drafts and preserve previously posted physical stock history"
  );

  const brsRouteSrc = fs.readFileSync(path.resolve(process.cwd(), "backend/routes/brs.routes.ts"), "utf8");
  assert.doesNotMatch(brsRouteSrc, /LIMIT 100/, "GET /api/brs/history must not cap history at 100 rows");
});
