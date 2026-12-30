import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  computeSalesOrderSlipTotals,
  inferGstPercentFromAmounts,
  matchCustomerInSalesDirectory,
  normalizeSlipDateToIso,
  parseSalesOrderSlipText,
  recalcOrderSlipLine,
  resolveOrderSlipItemToSalesFormat,
} from "../../frontend/src/app/utils/orderSlipUtils";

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

test("parseSalesOrderSlipText parses our exact 7-column Sales Invoice format cleanly while skipping seller chrome & bank details", () => {
  const salesInvoiceText = `
CITY SALES PVT LTD
Chaandhanee Magu, Male', Maldives
Tel: +960 3312233 | TIN: 1000001GST501
Customer Details:
L L CAFE (ABUDULLAA SHAHEED)
Address: Majeedhee Magu, Male'
Phone: +9607778899 | GSTIN: 1024119GST501
Sales Invoice
Bill #: INV-779221
Date: 24/12/2026
Reference: LPO-9912
Product | Packing Type | Quantity | Rate | GST Amt | Expiry Date | Total Rate
NESCAFE-12X200G PKT | 12X200G | 1 | 3,666.67 | 293.33 | 30/11/2027 | 3,666.67
ONION-25X1-BAG | 25KG-BAG | 2 | 500.00 | 0.00 | 26/12/2027 | 1,000.00
PAYMENT MODE
CASH
BANK DETAILS
AC NO. 7730000461303 -BML MVR
Total Rate (MVR): MVR 4,666.67
Total GST: MVR 293.33
Grand Total (MVR): MVR 4,960.00
`;

  const parsed = parseSalesOrderSlipText(salesInvoiceText);
  assert.equal(parsed.customerName, "L L CAFE (ABUDULLAA SHAHEED)");
  assert.equal(parsed.customerAddress, "Majeedhee Magu, Male'");
  assert.equal(parsed.customerPhone, "+9607778899");
  assert.equal(parsed.customerGstin, "1024119GST501");
  assert.equal(parsed.invoiceNo, "INV-779221");
  assert.equal(parsed.date, "2026-12-24");
  assert.equal(parsed.reference, "LPO-9912");
  assert.equal(parsed.paymentType, "cash");
  assert.equal(parsed.subTotal, 4666.67);
  assert.equal(parsed.totalGst, 293.33);
  assert.equal(parsed.grandTotal, 4960);

  assert.equal(parsed.items.length, 2, "Must extract ONLY the 2 real items and skip company/bank/totals lines");
  assert.equal(parsed.items[0].rawName, "NESCAFE-12X200G PKT");
  assert.equal(parsed.items[0].packingType, "12X200G");
  assert.equal(parsed.items[0].quantity, 1);
  assert.equal(parsed.items[0].rate, 3666.67);
  assert.equal(parsed.items[0].gstAmount, 293.33);
  assert.equal(parsed.items[0].gstPercent, 8);
  assert.equal(parsed.items[0].expiryDate, "2027-11-30");
  assert.equal(parsed.items[0].totalRate, 3666.67);

  assert.equal(parsed.items[1].rawName, "ONION-25X1-BAG");
  assert.equal(parsed.items[1].packingType, "25KG-BAG");
  assert.equal(parsed.items[1].quantity, 2);
  assert.equal(parsed.items[1].rate, 500);
  assert.equal(parsed.items[1].gstAmount, 0);
  assert.equal(parsed.items[1].gstPercent, 0);
  assert.equal(parsed.items[1].expiryDate, "2027-12-26");
  assert.equal(parsed.items[1].totalRate, 1000);
});

test("parseSalesOrderSlipText parses space-separated OCR Sales Invoice rows AND freeform WhatsApp order lists", () => {
  const ocrInvoice = `
CITY SALES PVT LTD
Customer Name: L L CAFE
Bill #: INV-779221
Date: 24/12/2026
Product Quantity Rate GST Amt Expiry Date Total Rate
NESCAFE-12X200G PKT 1 PKT 3,666.67 293.33 30/11/2027 3,666.67
ONION-25X1-BAG 2 kg 500.00 0.00 26/12/2027 1,000.00
Payment Mode: TRANSFER
`;
  const ocrParsed = parseSalesOrderSlipText(ocrInvoice);
  assert.equal(ocrParsed.customerName, "L L CAFE");
  assert.equal(ocrParsed.paymentType, "transfer");
  assert.equal(ocrParsed.items.length, 2);
  assert.equal(ocrParsed.items[0].rawName, "NESCAFE-12X200G PKT");
  assert.equal(ocrParsed.items[0].quantity, 1);
  assert.equal(ocrParsed.items[0].rate, 3666.67);
  assert.equal(ocrParsed.items[0].gstPercent, 8);
  assert.equal(ocrParsed.items[0].expiryDate, "2027-11-30");
  assert.equal(ocrParsed.items[1].totalRate, 1000);

  // Freeform WhatsApp order text still parses cleanly
  const whatsappText = `
Customer: HAFIL INVESTMENT
10 kg Ceylon Cinnamon
2 25KG-BAG ONION @ 500
Payment: Credit
`;
  const waParsed = parseSalesOrderSlipText(whatsappText);
  assert.equal(waParsed.customerName, "HAFIL INVESTMENT");
  assert.equal(waParsed.paymentType, "credit");
  assert.equal(waParsed.items.length, 2);
  assert.equal(waParsed.items[0].quantity, 10);
  assert.equal(waParsed.items[1].quantity, 2);
  assert.equal(waParsed.items[1].rate, 500);
});

test("resolveOrderSlipItemToSalesFormat preserves product GST %, packing rate, and FEFO godown + expiry date", () => {
  const products: any[] = [
    {
      id: "p_nescafe",
      name: "NESCAFE-12X200G PKT",
      category: "Beverages",
      unit: "pkt",
      packingType: "12X200G",
      packingTypes: ["12X200G", "1PKT"],
      packingPrices: { "12X200G": { buyPrice: 3100, sellPrice: 3666.67 } },
      buyPrice: 3100,
      sellPrice: 3666.67,
      gstPercent: 8,
      stock: 10,
      godownStocks: { CGD: 0, CGP: 10 },
      isPerishable: false,
      expiryDays: 0,
    },
    {
      id: "p_onion",
      name: "ONION-25X1-BAG",
      category: "Vegetables",
      unit: "kg",
      packingType: "25KG-BAG",
      packingTypes: ["25KG-BAG", "1KG"],
      packingPrices: { "25KG-BAG": { buyPrice: 400, sellPrice: 500 } },
      buyPrice: 16,
      sellPrice: 20,
      gstPercent: 0,
      stock: 50,
      godownStocks: { CGD: 50 },
      isPerishable: true,
      expiryDays: 30,
    },
  ];

  const entries: any[] = [
    {
      id: "pur_1",
      invoiceNo: "PUR-101",
      type: "in",
      subType: "billing",
      date: "2026-12-20",
      partner: "MWI TRADERS",
      companyId: "city_sales",
      items: [
        {
          productId: "p_nescafe",
          godown: "CGP",
          quantity: 10,
          pricePerUnit: 3100,
          gstPercent: 8,
          expiryDate: "2027-11-30",
        },
      ],
    },
  ];

  // Unstructured order slip item (no rate, no GST, no expiry on slip) -> resolves full Sales Invoice fields!
  const resolved = resolveOrderSlipItemToSalesFormat(
    { rawName: "NESCAFE-12X200G PKT", packingType: "12X200G", quantity: 2 },
    0,
    {
      products,
      entries,
      companyGodowns: ["CGD", "CGP"] as any,
      activeCompanyId: "city_sales",
    }
  );

  assert.equal(resolved.productId, "p_nescafe");
  assert.equal(resolved.packingType, "12X200G");
  assert.equal(resolved.pricePerUnit, 3666.67);
  assert.equal(resolved.gstPercent, 8, "Must use product's master 8% GST instead of 0");
  assert.equal(resolved.subTotal, 7333.34);
  assert.equal(resolved.gstAmount, 586.67);
  assert.equal(resolved.grandTotal, 7920.01);
  assert.equal(resolved.godown, "CGP", "Must pick FEFO in-stock godown CGP instead of empty CGD");
  assert.equal(resolved.expiryDate, "2027-11-30", "Must auto-fill FEFO expiry date from stock batch");

  // Totals match Sales Invoice footer pattern
  const onionLine = recalcOrderSlipLine({ quantity: 2, pricePerUnit: 500, gstPercent: 0 });
  const totals = computeSalesOrderSlipTotals([resolved, onionLine]);
  assert.equal(totals.subTotal, 8333.34);
  assert.equal(totals.totalGst, 586.67);
  assert.equal(totals.grandTotal, 8920.01);

  // Helpers sanity checks
  assert.equal(normalizeSlipDateToIso("24/12/2026"), "2026-12-24");
  assert.equal(normalizeSlipDateToIso("N/A"), "");
  assert.equal(inferGstPercentFromAmounts(3666.67, 293.33), 8);

  const matchedCust = matchCustomerInSalesDirectory(
    { customerName: "L L CAFE (ABUDULLAA SHAHEED)", customerGstin: "1024119GST501" },
    [{ id: "c1", name: "L L CAFE", gstNo: "1024119GST501", phone: "+9607778899" } as any]
  );
  assert.equal(matchedCust?.id, "c1");
});

test("AIOrderSlipScannerModal renders Sales Invoice format header & totals, and SalesPage preserves GST on cart load", async () => {
  const AIOrderSlipScannerModal = (
    await import("../../frontend/src/app/components/AIOrderSlipScannerModal")
  ).default;

  const html = renderToStaticMarkup(
    React.createElement(AIOrderSlipScannerModal, {
      isOpen: true,
      onClose: () => {},
      initialTab: "image",
      products: [],
      customers: [{ id: "c1", name: "L L CAFE", phone: "+9607778899", gstNo: "1024119GST501" } as any],
      entries: [],
      activeCompanyId: "city_sales",
      onConfirmAndLoadCart: () => {},
    })
  );

  assert.ok(html.includes("CUSTOMER DETAILS"), "Modal header must show CUSTOMER DETAILS");
  assert.ok(html.includes("PAYMENT MODE"), "Modal header must show PAYMENT MODE");
  assert.ok(html.includes("REFERENCE / BILL #"), "Modal header must show REFERENCE / BILL #");
  assert.ok(html.includes("Total Rate"), "Modal footer must show Total Rate");
  assert.ok(html.includes("Total GST"), "Modal footer must show Total GST");
  assert.ok(html.includes("Grand Total"), "Modal footer must show Grand Total");
  assert.ok(html.includes('accept="image/*,application/pdf,.pdf"'), "Modal must accept both images and PDFs");

  // Quotation mode renders Sales Quotation pattern
  const qtnHtml = renderToStaticMarkup(
    React.createElement(AIOrderSlipScannerModal, {
      isOpen: true,
      onClose: () => {},
      initialTab: "text",
      transactionType: "quotation",
      users: [{ id: "u1", employeeName: "Ali Staff", username: "ali", role: "Sales" }],
      products: [],
      customers: [{ id: "c1", name: "BANDAHAGE", phone: "+9609950058", gstNo: "1138867GST501" } as any],
      entries: [],
      activeCompanyId: "city_sales",
      onConfirmAndLoadCart: () => {},
    })
  );
  assert.ok(qtnHtml.includes("Order Slip Text Paste (Sales Quotation Pattern)"), "Text paste in Quotation mode must match Sales Quotation pattern");
  assert.ok(qtnHtml.includes("QUOTATION DATE"), "Quotation mode must label date as QUOTATION DATE");
  assert.ok(qtnHtml.includes("SALES QUOTATION LINE ITEMS"), "Quotation mode must label line items as SALES QUOTATION LINE ITEMS");
  assert.ok(qtnHtml.includes("CONFIRM &amp; LOAD TO SALES QUOTATION"), "Quotation mode CTA must confirm into Sales Quotation");
  assert.ok(qtnHtml.includes("-- Select Staff --"), "Created users must populate searchable Sales Staff picker");

  // Verify SalesPage handleConfirmOrderSlipScan no longer hardcodes gstPercent: 0
  const salesSrc = fs.readFileSync(
    path.join(process.cwd(), "frontend/src/app/pages/SalesPage.tsx"),
    "utf8"
  );
  const startIdx = salesSrc.indexOf("const handleConfirmOrderSlipScan");
  const endIdx = salesSrc.indexOf("setCartItems(newCartItems);", startIdx);
  assert.ok(startIdx > 0 && endIdx > startIdx);
  const handlerBody = salesSrc.slice(startIdx, endIdx);
  assert.equal(handlerBody.includes("gstPercent: 0,"), false, "handleConfirmOrderSlipScan must NOT hardcode gstPercent: 0");
  assert.ok(handlerBody.includes("gstPercent: gstPct"), "handleConfirmOrderSlipScan must preserve computed gstPercent");
  assert.ok(salesSrc.includes("entries={entries}\n        activeCompanyId={activeCompanyId}\n        onConfirmAndLoadCart={handleConfirmOrderSlipScan}"));
});

test("AIPdfInvoiceModal renders exact Invoice Pattern for both Sales (Tax Invoice/Quotation) and Purchase modes with zero null placeholders", async () => {
  const AIPdfInvoiceModal = (
    await import("../../frontend/src/app/components/AIPdfInvoiceModal")
  ).default;

  const salesPdfHtml = renderToStaticMarkup(
    React.createElement(AIPdfInvoiceModal, {
      isOpen: true,
      onClose: () => {},
      products: [],
      customers: [{ id: "c1", name: "BANDAHAGE", phone: "+9609950058", gstNo: "1138867GST501", address: "Male" } as any],
      suppliers: [{ id: "s1", name: "AKJ PLUS GENERAL TRADING LLC", phone: "", gstNo: "", address: "" } as any],
      entries: [],
      activeCompanyId: "city_sales",
      mode: "sales",
      transactionType: "billing",
      onApplyToCart: () => {},
    })
  );

  assert.ok(salesPdfHtml.includes("PDF Invoice Reader (Tax Invoice Pattern)"));
  assert.ok(salesPdfHtml.includes("CUSTOMER DETAILS"), "Sales mode PDF reader must show CUSTOMER DETAILS");
  assert.ok(salesPdfHtml.includes("-- Select Customer --"), "Sales mode PDF reader must show Customer selector");
  assert.ok(!salesPdfHtml.includes("-- Select Supplier --"), "Sales mode PDF reader must not show Supplier selector");
  assert.ok(salesPdfHtml.includes("PAYMENT MODE"));
  assert.ok(salesPdfHtml.includes("Total Rate"));
  assert.ok(salesPdfHtml.includes("Total GST"));
  assert.ok(salesPdfHtml.includes("Grand Total"));
  assert.ok(!salesPdfHtml.includes('placeholder="null"'), "PDF reader must never show raw placeholder='null'");

  const purchasePdfHtml = renderToStaticMarkup(
    React.createElement(AIPdfInvoiceModal, {
      isOpen: true,
      onClose: () => {},
      products: [],
      customers: [],
      suppliers: [{ id: "s1", name: "AKJ PLUS GENERAL TRADING LLC", phone: "", gstNo: "", address: "" } as any],
      entries: [],
      activeCompanyId: "city_sales",
      mode: "purchase",
      transactionType: "billing",
      onApplyToCart: () => {},
    })
  );

  assert.ok(purchasePdfHtml.includes("PDF Invoice Reader (Purchase Invoice Pattern)"));
  assert.ok(purchasePdfHtml.includes("SUPPLIER DETAILS"), "Purchase mode PDF reader must show SUPPLIER DETAILS");
  assert.ok(purchasePdfHtml.includes("-- Select Supplier --"), "Purchase mode PDF reader must show Supplier selector");
  assert.ok(purchasePdfHtml.includes("SUPPLIER INV #"));
  assert.ok(purchasePdfHtml.includes("CONFIRM &amp; LOAD TO PURCHASE INVOICE"));

  const pdfModalSrc = fs.readFileSync(
    path.join(process.cwd(), "frontend/src/app/components/AIPdfInvoiceModal.tsx"),
    "utf8"
  );
  assert.ok(pdfModalSrc.includes("customers.map((c)"), "Sales mode PDF reader must populate options from customers");
  assert.ok(pdfModalSrc.includes("suppliers.map((s)"), "Purchase mode PDF reader must populate options from suppliers");
});

test("Executive PDF text paste parses SR.NO + Godown + NOS packing cleanly, and both readers support Enter-to-Extract, wide Product column, exact Invoice columns & zero-lag edits", () => {
  const execPdfText = `
CITY SALES PVT LTD
SALES QUOTATION
Bill #: QTN-294934
Date: 28/12/2026
CUSTOMER DETAILS
DUMINDA BUILDERS PVT LTD
Address: BONTHI, MALE, Maldives
Phone: +9607777772 | GSTIN: 1021163GST501
DOCUMENT SUMMARY
Payment: CASH
Godowns: CGP, CSD, CGD, CGU
Reference: MODU-CONSTRUCTION
Items: 17 Lines (MVR)
SR.NO PRODUCT GODOWN PACKING QTY RATE GST EXPIRY TOTAL
1 EGG WHITE-210X1-CARTON CGP 210NOS-CASE 7 550.00 0.00 29/12/2027 3,850.00
12 COCONUT-50X1-BAG CSD 50NOS-BAG 2 650.00 0.00 29/12/2027 1,300.00
17 SPECIAL CRACKER-1TIN-CREAM CGD 1TIN 5 351.85 140.74 29/12/2027 1,759.25
Amount in Words: Maldivian Rufiyaa Six Thousand Nine Hundred Nine and 25/100 Only
AUTHORIZED SIGNATORY
CUSTOMER SIGNATURE
Page 1 of 1
`;
  const parsed = parseSalesOrderSlipText(execPdfText);
  assert.equal(parsed.documentKind, "quotation");
  assert.equal(parsed.customerName, "DUMINDA BUILDERS PVT LTD");
  assert.equal(parsed.items.length, 3, "Must skip DOCUMENT SUMMARY, Amount in Words, Page 1 of 1, and parse all 3 rows");
  assert.equal(parsed.items[0].rawName, "EGG WHITE-210X1-CARTON");
  assert.equal(parsed.items[0].godown, "CGP");
  assert.equal(parsed.items[0].packingType, "210NOS-CASE");
  assert.equal(parsed.items[0].quantity, 7);
  assert.equal(parsed.items[0].rate, 550);
  assert.equal(parsed.items[1].rawName, "COCONUT-50X1-BAG");
  assert.equal(parsed.items[1].godown, "CSD");
  assert.equal(parsed.items[1].packingType, "50NOS-BAG");
  assert.equal(parsed.items[2].rawName, "SPECIAL CRACKER-1TIN-CREAM");
  assert.equal(parsed.items[2].godown, "CGD");
  assert.equal(parsed.items[2].packingType, "1TIN");

  const orderSlipSrc = fs.readFileSync(
    path.join(process.cwd(), "frontend/src/app/components/AIOrderSlipScannerModal.tsx"),
    "utf8"
  );
  const pdfReaderSrc = fs.readFileSync(
    path.join(process.cwd(), "frontend/src/app/components/AIPdfInvoiceModal.tsx"),
    "utf8"
  );

  // Both readers wire Enter key directly on the Paste Text textarea to extract immediately
  assert.ok(orderSlipSrc.includes("void triggerTextScan(orderText)"), "Order Slip textarea Enter must trigger extract");
  assert.ok(orderSlipSrc.includes("Extract &amp; Load Now"), "Order Slip must provide 1-click Extract & Load Now");
  assert.ok(pdfReaderSrc.includes("void handleExtractFromPastedText(pastedText)"), "PDF Reader Paste Text Enter must trigger extract");
  assert.ok(pdfReaderSrc.includes("Extract &amp; Load Now"), "PDF Reader must provide 1-click Extract & Load Now");

  // Both readers use exact Invoice column order with extra-wide Product Description space
  for (const [name, src] of [
    ["AIOrderSlipScannerModal", orderSlipSrc],
    ["AIPdfInvoiceModal", pdfReaderSrc],
  ] as const) {
    assert.ok(src.includes("min-w-[340px] lg:min-w-[400px] xl:min-w-[460px]"), `${name} must give Product extra wide space`);
    const pIdx = src.indexOf(">PRODUCT DESCRIPTION<");
    const pkIdx = src.indexOf(">PACKING<");
    const gdIdx = src.indexOf(">GODOWN<");
    const qIdx = src.indexOf(">QTY<");
    const gIdx = src.indexOf(">GST %<");
    const eIdx = src.indexOf(">EXPIRY<");
    assert.ok(
      pIdx > 0 && pkIdx > pIdx && gdIdx > pkIdx && qIdx > gdIdx && gIdx > qIdx && eIdx > gIdx,
      `${name} columns must follow exact Invoice order: PRODUCT DESCRIPTION -> PACKING -> GODOWN -> QTY -> RATE -> GST % -> EXPIRY -> TOTAL`
    );
  }

  // AIPdfInvoiceModal updateLineItem must NOT fire slow revalidateOnServer on every keystroke
  const updStart = pdfReaderSrc.indexOf("const updateLineItem =");
  const updEnd = pdfReaderSrc.indexOf("const addBlankLineItem =", updStart);
  assert.ok(updStart > 0 && updEnd > updStart);
  assert.equal(
    pdfReaderSrc.slice(updStart, updEnd).includes("revalidateOnServer("),
    false,
    "AIPdfInvoiceModal updateLineItem must not block editing with per-keystroke server validation"
  );
});
