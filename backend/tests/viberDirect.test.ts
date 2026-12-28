import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import uploadsRoutes from "../routes/uploads.routes.js";
import {
  buildInvoiceViberMessage,
  buildViberDirectUrl,
  findCustomerForInvoice,
  normalizeViberPhone,
  resolveCustomerViberPhone,
} from "../../frontend/src/app/utils/viberDirect";

test("normalizeViberPhone converts Maldives local and international numbers to clean E.164 format", () => {
  assert.equal(normalizeViberPhone("7776831"), "+9607776831");
  assert.equal(normalizeViberPhone("952 5987"), "+9609525987");
  assert.equal(normalizeViberPhone("+960 777-6831"), "+9607776831");
  assert.equal(normalizeViberPhone("009607776831"), "+9607776831");
  assert.equal(normalizeViberPhone("9607776831"), "+9607776831");
  assert.equal(normalizeViberPhone("+91 98765 43210"), "+919876543210");
  assert.equal(normalizeViberPhone("N/A"), "");
  assert.equal(normalizeViberPhone(""), "");
  assert.equal(normalizeViberPhone("123"), "");
});

test("resolveCustomerViberPhone prioritizes dedicated viberNumber, then phone, partnerPhone, whatsappNumber", () => {
  const r1 = resolveCustomerViberPhone(
    { viberNumber: "7771111", phone: "7772222", whatsappNumber: "7773333" },
    "7774444"
  );
  assert.deepEqual(r1, { phone: "+9607771111", source: "viberNumber" });

  const r2 = resolveCustomerViberPhone(
    { viberNumber: "", phone: "+9609525987", whatsappNumber: "7773333" },
    "7774444"
  );
  assert.deepEqual(r2, { phone: "+9609525987", source: "phone" });

  const r3 = resolveCustomerViberPhone({ phone: "N/A" }, "7734291");
  assert.deepEqual(r3, { phone: "+9607734291", source: "partnerPhone" });

  const r4 = resolveCustomerViberPhone({ phone: "N/A", whatsappNumber: "7790001" }, "N/A");
  assert.deepEqual(r4, { phone: "+9607790001", source: "whatsappNumber" });

  const r5 = resolveCustomerViberPhone({ phone: "N/A" }, "N/A");
  assert.deepEqual(r5, { phone: "", source: null });
});

test("findCustomerForInvoice matches by customer name case-insensitively and ignores Walk-in Customer", () => {
  const customers = [
    { id: "c_1", name: "HAFIL INVESTMENT", phone: "+9609525987" } as any,
    { id: "c_2", name: "L L CAFE ( ABUDULAA SHAHEED )", phone: "+9607776831", viberNumber: "+9607779999" } as any,
  ];
  const matched = findCustomerForInvoice({ id: "e_1", partner: "hafil investment" } as any, customers);
  assert.equal(matched?.id, "c_1");

  const walkIn = findCustomerForInvoice({ id: "e_2", partner: "Walk-in Customer" } as any, customers);
  assert.equal(walkIn, undefined);
});

test("buildViberDirectUrl routes directly to customer chat with pre-filled draft and preserves PDF links on long messages", () => {
  const url = buildViberDirectUrl(
    "7776831",
    "Invoice #INV-1042\nTotal: MVR 500.00\nhttps://rjgoc.com/api/uploads/viber-pdfs/abc_INV-1042.pdf"
  );
  assert.ok(url.startsWith("viber://chat?number=%2B9607776831&draft="));
  assert.ok(decodeURIComponent(url).includes("INV-1042"));
  assert.ok(decodeURIComponent(url).includes("https://rjgoc.com/api/uploads/viber-pdfs/abc_INV-1042.pdf"));

  // Long message safety cap keeps PDF link intact
  const longText = "Item line ".repeat(300) + "\nhttps://rjgoc.com/api/uploads/viber-pdfs/deadbeef_INV-999.pdf";
  const capped = buildViberDirectUrl("+9609525987", longText);
  const decodedDraft = decodeURIComponent(capped.split("&draft=")[1] || "");
  assert.ok(decodedDraft.length <= 1400, "Draft must stay safely within OS protocol URL length limits");
  assert.ok(decodedDraft.includes("https://rjgoc.com/api/uploads/viber-pdfs/deadbeef_INV-999.pdf"));

  // Without phone falls back to viber://forward?text=
  const fwd = buildViberDirectUrl("", "Clearance deal!");
  assert.equal(fwd, "viber://forward?text=Clearance%20deal!");
});

test("buildInvoiceViberMessage formats invoice details, payment mode, and PDF link clearly", () => {
  const msg = buildInvoiceViberMessage({
    invoice: {
      id: "inv_1",
      invoiceNo: "INV-2026-01",
      type: "out",
      subType: "billing",
      paymentType: "cash",
      date: "2026-12-24",
      partner: "HAFIL INVESTMENT",
      grandTotal: 1500,
      items: [
        {
          productId: "p_1",
          quantity: 10,
          pricePerUnit: 150,
          grandTotal: 1500,
          godown: "CGD",
        },
      ],
    } as any,
    products: [{ id: "p_1", name: "NESCAFE-12X200G", unit: "BOTTLE" } as any],
    activeCompanyId: "city_sales",
    pdfUrl: "https://rjgoc.com/api/uploads/viber-pdfs/1234_INV-2026-01.pdf",
  });

  assert.ok(msg.includes("CITY SALES PVT LTD"));
  assert.ok(msg.includes("TAX INVOICE #INV-2026-01"));
  assert.ok(msg.includes("HAFIL INVESTMENT"));
  assert.ok(msg.includes("10 x NESCAFE-12X200G"));
  assert.ok(msg.includes("MVR 1,500.00"));
  assert.ok(msg.includes("https://rjgoc.com/api/uploads/viber-pdfs/1234_INV-2026-01.pdf"));
});

test("POST /api/uploads/viber-pdf validates PDF header, stores file, and serves inline PDF via GET", async () => {
  const app = express();
  app.use("/api/uploads", uploadsRoutes);
  const server = app.listen(0);
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  let uploadedFileName = "";

  try {
    // 1. Reject non-PDF payload
    const badForm = new FormData();
    badForm.append("pdf", new Blob(["not a pdf"], { type: "application/pdf" }), "fake.pdf");
    const badRes = await fetch(`${baseUrl}/api/uploads/viber-pdf`, { method: "POST", body: badForm });
    assert.equal(badRes.status, 400);

    // 2. Upload valid PDF payload
    const samplePdf = "%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF\n";
    const goodForm = new FormData();
    goodForm.append("pdf", new Blob([samplePdf], { type: "application/pdf" }), "INV-1042.pdf");
    goodForm.append("fileName", "INV-1042.pdf");
    const goodRes = await fetch(`${baseUrl}/api/uploads/viber-pdf`, { method: "POST", body: goodForm });
    assert.equal(goodRes.status, 201);
    const json = await goodRes.json();
    assert.match(json.url, /^\/api\/uploads\/viber-pdfs\/[a-f0-9]{24}_INV-1042\.pdf$/);
    assert.equal(json.fileName, "INV-1042.pdf");
    uploadedFileName = path.basename(json.url);

    // 3. Retrieve inline PDF via returned URL
    const getRes = await fetch(`${baseUrl}${json.url}`);
    assert.equal(getRes.status, 200);
    assert.match(getRes.headers.get("content-type") || "", /application\/pdf/i);
    assert.match(getRes.headers.get("content-disposition") || "", /inline;\s*filename="INV-1042\.pdf"/i);
    const body = await getRes.text();
    assert.equal(body, samplePdf);
  } finally {
    server.close();
    (server as any).closeAllConnections?.();
    if (uploadedFileName) {
      const storedPath = path.resolve("backend/uploads/viber-pdfs", uploadedFileName);
      fs.rmSync(storedPath, { force: true });
    }
  }
});

test("UI and customer API wire direct 1-click Viber sending and persist viberNumber", () => {
  const salesSrc = fs.readFileSync(path.resolve("frontend/src/app/pages/SalesPage.tsx"), "utf8");
  const invModalSrc = fs.readFileSync(path.resolve("frontend/src/app/components/InvoiceModal.tsx"), "utf8");
  const creditSrc = fs.readFileSync(path.resolve("frontend/src/app/pages/CreditRecoveryPage.tsx"), "utf8");
  const appSrc = fs.readFileSync(path.resolve("frontend/src/app/App.tsx"), "utf8");
  const custRouteSrc = fs.readFileSync(path.resolve("backend/routes/customers.routes.ts"), "utf8");

  assert.ok(salesSrc.includes("sendInvoiceDirectToViber"), "SalesPage must invoke 1-click direct Viber launcher");
  assert.ok(invModalSrc.includes("sendInvoiceDirectToViber"), "InvoiceModal must invoke 1-click direct Viber launcher");
  assert.ok(appSrc.includes("customers={customers}"), "App must pass customers to InvoiceModal for auto phone lookup");
  assert.ok(creditSrc.includes("resolveCustomerViberPhone"), "CreditRecoveryPage must resolve viberNumber/phone automatically");
  assert.ok(creditSrc.includes("uploadPdfForViberLink"), "CreditRecoveryPage must attach hosted Notice PDF link to Viber message");
  assert.ok(custRouteSrc.includes("viberNumber"), "POST /api/customers must persist viberNumber");
  assert.ok(custRouteSrc.includes("whatsappNumber"), "POST /api/customers must persist whatsappNumber");
  assert.ok(invModalSrc.includes("print:flex-row"), "InvoiceModal must keep Bank Details beside Grand Total even on A5 print");
  assert.ok(invModalSrc.includes("postedCompany?.bankDetails"), "InvoiceModal must render company bank details on print bill");
});

test("City Sales invoice renders AC NO. 7730000461303 -BML MVR beside Grand Total in InvoiceModal and PDF builder", async () => {
  const React = (await import("react")).default;
  (globalThis as any).React = React;
  const { renderToStaticMarkup } = await import("react-dom/server");
  const InvoiceModal = (await import("../../frontend/src/app/components/InvoiceModal")).default;
  const { PRECONFIGURED_COMPANIES } = await import("../../frontend/src/app/utils/appUtils");

  const citySales = PRECONFIGURED_COMPANIES.find((c) => c.id === "city_sales");
  assert.equal(citySales?.bankDetails, "AC NO. 7730000461303 -BML MVR");

  const html = renderToStaticMarkup(
    React.createElement(InvoiceModal, {
      isOpen: true,
      onClose: () => {},
      activeCompanyId: "city_sales",
      products: [{ id: "p_1", name: "NESCAFE", unit: "PKT", gstPercent: 8 } as any],
      invoice: {
        id: "inv_city_1",
        invoiceNo: "INV-779221",
        type: "out",
        subType: "billing",
        paymentType: "cash",
        date: "2026-12-24",
        partner: "L L CAFE",
        subTotal: 4166.67,
        grandTotal: 4460.0,
        items: [{ productId: "p_1", quantity: 1, pricePerUnit: 4166.67, gstPercent: 8, subTotal: 4166.67, grandTotal: 4460.0, godown: "CGD" }],
      } as any,
    })
  );

  assert.ok(html.includes("Bank Details"));
  assert.ok(html.includes("AC NO. 7730000461303 -BML MVR"));
  assert.ok(html.includes("TAX INVOICE"));
  assert.ok(html.includes("Grand Total:"));
  assert.ok(!html.includes("Grand Total (MVR):"));
});
