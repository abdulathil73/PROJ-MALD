import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { jsPDF } from "jspdf";
import { validateInvoiceFileMagicBytes } from "../services/invoiceReader/invoiceUpload.service.js";
import { runTesseractOcr } from "../services/invoiceReader/ocr.service.js";
import { extractTextFromPdfBuffer } from "../services/invoiceReader/pdfExtractor.service.js";
import { validateAndNormalizeInvoiceJson } from "../services/invoiceReader/invoiceJsonValidator.service.js";
import {
  matchProductsAgainstCatalogue,
  matchSupplierAgainstRegistry,
} from "../services/invoiceReader/productMatcher.service.js";
import { validateExtractedInvoice } from "../services/invoiceReader/invoiceValidator.service.js";
import { preparePurchaseCart } from "../services/invoiceReader/purchaseCartPrep.service.js";
import { extractInvoiceWithGemini } from "../services/invoiceReader/invoiceAiExtractor.service.js";
import type { Product, StockEntry, Supplier } from "../types/index.js";

const SAMPLE_CATALOGUE: Product[] = [
  {
    id: "SKU-OIL-18L",
    name: "COOKING OIL 18 LTR",
    category: "Other",
    unit: "NOS",
    buyPrice: 280,
    sellPrice: 320,
    isPerishable: false,
    expiryDays: 180,
  },
  {
    id: "PRD-RICE-25",
    name: "Royal Basmati Rice 25kg",
    category: "Other",
    unit: "bag",
    buyPrice: 2100,
    sellPrice: 2450,
    isPerishable: false,
    expiryDays: 365,
  },
  {
    id: "PRD-CARD-1",
    name: "Green Cardamom Grade A",
    category: "Spices",
    unit: "kg",
    buyPrice: 4200,
    sellPrice: 4800,
    isPerishable: true,
    expiryDays: 180,
  },
];

const SAMPLE_SUPPLIERS: Supplier[] = [
  {
    id: "SUP-001",
    name: "Malabar Spice Exports Pvt Ltd",
    address: "Kochi, Kerala",
    phone: "9876543210",
    gstNo: "32AABCM1234A1Z5",
  },
  {
    id: "SUP-002",
    name: "Island Foods Trading LLC",
    address: "Male, Maldives",
    phone: "7771234",
    gstNo: "URP",
  },
];

const SAMPLE_ENTRIES: StockEntry[] = [
  {
    id: "e_existing_1",
    productId: "SKU-OIL-18L",
    godown: "CGD",
    type: "in",
    quantity: 10,
    pricePerUnit: 280,
    date: "2026-11-01",
    partner: "Malabar Spice Exports Pvt Ltd",
    note: "Supplier Inv #INV-2026-0099",
    invoiceNo: "PUR-261101-0001",
    supplierInvoiceNo: "INV-2026-0099",
  } as any,
];

function createDigitalPdfBuffer(pages: string[][]): Buffer {
  const doc = new jsPDF();
  pages.forEach((lines, pageIdx) => {
    if (pageIdx > 0) doc.addPage();
    let y = 20;
    for (const line of lines) {
      doc.text(line, 14, y);
      y += 8;
    }
  });
  return Buffer.from(doc.output("arraybuffer"));
}

describe("AI PDF Invoice Reader & Auto Cart Filler — 10 Scenarios", () => {
  it("1. Normal digital PDF invoice: extracts text & validates magic bytes", async () => {
    const pdfBuf = createDigitalPdfBuffer([
      [
        "MALABAR SPICE EXPORTS PVT LTD",
        "GSTIN: 32AABCM1234A1Z5",
        "Invoice No: INV-2026-1001",
        "Invoice Date: 2026-12-01",
        "1. COOKING OIL 18 LTR   Qty: 5 NOS   Rate: 280   GST 5%   Total: 1470.00",
      ],
    ]);

    const kind = validateInvoiceFileMagicBytes(pdfBuf, "application/pdf", "normal.pdf");
    assert.equal(kind, "pdf");

    const extracted = await extractTextFromPdfBuffer(pdfBuf);
    assert.equal(extracted.pageCount, 1);
    assert.equal(extracted.isScanned, false);
    assert.match(extracted.combinedText, /INV-2026-1001/);
    assert.match(extracted.combinedText, /COOKING OIL 18 LTR/);
  });

  it("2. Scanned PDF invoice: detects low selectable text & flags isScanned=true for OCR fallback", async () => {
    // Blank/image-like PDF with no text layer
    const doc = new jsPDF();
    doc.rect(10, 10, 100, 100, "F");
    const scannedPdfBuf = Buffer.from(doc.output("arraybuffer"));

    const extracted = await extractTextFromPdfBuffer(scannedPdfBuf);
    assert.equal(extracted.pageCount, 1);
    assert.equal(extracted.isScanned, true);
  });

  it("3. Multi-page invoice: extracts text across all pages", async () => {
    const pdfBuf = createDigitalPdfBuffer([
      ["Page 1 Header", "Invoice No: MP-8801", "COOKING OIL 18 LTR 10 NOS 280 2800"],
      ["Page 2 Continuation", "Royal Basmati Rice 25kg 4 bag 2100 8400"],
      ["Page 3 Summary", "Grand Total: 11200"],
    ]);

    const extracted = await extractTextFromPdfBuffer(pdfBuf);
    assert.equal(extracted.pageCount, 3);
    assert.equal(extracted.textByPage.length, 3);
    assert.match(extracted.combinedText, /PAGE 1/);
    assert.match(extracted.combinedText, /PAGE 2/);
    assert.match(extracted.combinedText, /PAGE 3/);
  });

  it("4 & 5 & 6. Catalogue matching: multiple products, unknown products, and duplicate products", () => {
    const normalized = validateAndNormalizeInvoiceJson({
      header: {
        invoiceNumber: "INV-MULTI-01",
        invoiceDate: "01/12/2026",
        supplierName: "Malabar Spice Exports Pvt Ltd",
        supplierGstin: "32AABCM1234A1Z5",
        currency: "INR",
        subtotal: 12000,
        cgst: 300,
        sgst: 300,
        grandTotal: 12600,
      },
      items: [
        // Exact SKU
        { productName: "Oil Can", sku: "SKU-OIL-18L", quantity: 5, unit: "NOS", unitPrice: 280, gstPercent: 5, gstAmount: 70, lineTotal: 1470 },
        // Duplicate product line on same invoice (different batch/price)
        { productName: "Cooking Oil 18 Ltr", sku: null, quantity: 3, unit: "NOS", unitPrice: 285, gstPercent: 5, gstAmount: 42.75, lineTotal: 897.75 },
        // Normalized name
        { productName: "Royal Basmati Rice (25kg bag)", sku: null, quantity: 4, unit: "bag", unitPrice: 2100, gstPercent: 5, gstAmount: 420, lineTotal: 8820 },
        // Unknown product -> must stay unmatched
        { productName: "Exotic Saffron Imported Box 99", sku: "UNKNOWN-999", quantity: 2, unit: "box", unitPrice: 500, gstPercent: 12, gstAmount: 120, lineTotal: 1120 },
      ],
    });

    const matched = matchProductsAgainstCatalogue(normalized.items, SAMPLE_CATALOGUE, "CGD");
    assert.equal(matched.length, 4);
    assert.equal(matched[0].matchedProductId, "SKU-OIL-18L");
    assert.equal(matched[0].matchMethod, "exact_sku");
    assert.equal(matched[1].matchedProductId, "SKU-OIL-18L");
    assert.equal(matched[1].matchMethod, "exact_name");
    assert.equal(matched[2].matchedProductId, "PRD-RICE-25");
    assert.equal(matched[3].matchedProductId, null);
    assert.equal(matched[3].matchMethod, "unmatched");
    assert.equal(matched[3].isMatched, false);
  });

  it("7. GST structures: intra-state CGST+SGST, inter-state IGST, and conflicting CGST+IGST error", () => {
    const matched = matchProductsAgainstCatalogue(
      [{ lineId: "l1", productName: "COOKING OIL 18 LTR", sku: null, hsnCode: "1509", quantity: 10, unit: "NOS", unitPrice: 280, discount: 0, gstPercent: 5, gstAmount: 140, lineTotal: 2940 }],
      SAMPLE_CATALOGUE
    );

    // Intra-state valid
    const intra = validateExtractedInvoice({
      header: {
        invoiceNumber: "INV-INTRA-1",
        invoiceDate: "2026-12-01",
        supplierName: "Malabar Spice Exports Pvt Ltd",
        supplierGstin: "32AABCM1234A1Z5",
        customerName: "Spice Route",
        customerGstin: "32AAACS9999B1Z2",
        billingAddress: null,
        shippingAddress: null,
        currency: "INR",
        subtotal: 2800,
        cgst: 70,
        sgst: 70,
        igst: 0,
        discount: 0,
        additionalCharges: 0,
        grandTotal: 2940,
      },
      matchedItems: matched,
      resolvedSupplierName: "Malabar Spice Exports Pvt Ltd",
      existingEntries: SAMPLE_ENTRIES,
    });
    assert.equal(intra.isValid, true);
    assert.equal(intra.errors.length, 0);

    // Conflicting CGST + IGST -> error
    const conflict = validateExtractedInvoice({
      header: {
        invoiceNumber: "INV-CONFLICT-1",
        invoiceDate: "2026-12-01",
        supplierName: "Malabar Spice Exports Pvt Ltd",
        supplierGstin: "32AABCM1234A1Z5",
        customerName: "Spice Route",
        customerGstin: "27AAACS9999B1Z2",
        billingAddress: null,
        shippingAddress: null,
        currency: "INR",
        subtotal: 2800,
        cgst: 70,
        sgst: 70,
        igst: 140,
        discount: 0,
        additionalCharges: 0,
        grandTotal: 3080,
      },
      matchedItems: matched,
      resolvedSupplierName: "Malabar Spice Exports Pvt Ltd",
      existingEntries: SAMPLE_ENTRIES,
    });
    assert.equal(conflict.isValid, false);
    assert.ok(conflict.errors.some((e) => e.code === "GST_STRUCTURE_CONFLICT"));
  });

  it("8. Invoice with missing information: preserves null fields and never invents values", () => {
    const normalized = validateAndNormalizeInvoiceJson({
      header: {
        invoiceNumber: null,
        invoiceDate: "N/A",
        supplierName: "Island Foods Trading LLC",
        gstin: "",
      },
      items: [
        { productName: "Green Cardamom Grade A", quantity: 2, unitPrice: 4200 },
      ],
    });
    assert.equal(normalized.header.invoiceNumber, null);
    assert.equal(normalized.header.invoiceDate, null);
    assert.equal(normalized.header.supplierGstin, null);
    assert.equal(normalized.header.grandTotal, null);
    assert.equal(normalized.items[0].discount, null);
    assert.equal(normalized.items[0].gstPercent, null);
    assert.equal(normalized.items[0].lineTotal, null);
  });

  it("9. Incorrect or unreadable PDF: rejects spoofed/corrupted files cleanly", async () => {
    assert.throws(
      () => validateInvoiceFileMagicBytes(Buffer.from("MZ_FAKE_EXE_BYTES"), "application/pdf", "evil.pdf"),
      /Invalid or unreadable file content/
    );
    await assert.rejects(
      () => extractTextFromPdfBuffer(Buffer.from("%PDF-1.4\n%%corrupt-garbage")),
      /Unable to parse PDF document/
    );
  });

  it("10. Duplicate supplier invoice number: flags duplicate in validation & prepares cart cleanly", () => {
    const supplierMatch = matchSupplierAgainstRegistry("Malabar Spice Exports Pvt Ltd", "32AABCM1234A1Z5", SAMPLE_SUPPLIERS);
    assert.equal(supplierMatch.matchedSupplierId, "SUP-001");

    const matched = matchProductsAgainstCatalogue(
      [{ lineId: "l1", productName: "COOKING OIL 18 LTR", sku: "SKU-OIL-18L", hsnCode: null, quantity: 10, unit: "NOS", unitPrice: 280, discount: 100, gstPercent: 5, gstAmount: 135, lineTotal: 2835 }],
      SAMPLE_CATALOGUE,
      "CGD"
    );

    const validation = validateExtractedInvoice({
      header: {
        invoiceNumber: "INV-2026-0099",
        invoiceDate: "2026-12-01",
        supplierName: "Malabar Spice Exports Pvt Ltd",
        supplierGstin: "32AABCM1234A1Z5",
        customerName: null,
        customerGstin: null,
        billingAddress: null,
        shippingAddress: null,
        currency: "INR",
        subtotal: 2700,
        cgst: 67.5,
        sgst: 67.5,
        igst: 0,
        discount: 100,
        additionalCharges: 0,
        grandTotal: 2835,
      },
      matchedItems: matched,
      resolvedSupplierName: supplierMatch.matchedSupplierName,
      existingEntries: SAMPLE_ENTRIES,
    });

    assert.equal(validation.hasDuplicates, true);
    assert.equal(validation.isValid, false);
    assert.ok(validation.errors.some((e) => e.code === "DUPLICATE_SUPPLIER_INVOICE"));

    const cart = preparePurchaseCart({
      header: {
        invoiceNumber: "INV-2026-0099",
        invoiceDate: "2026-12-01",
        supplierName: "Malabar Spice Exports Pvt Ltd",
        supplierGstin: "32AABCM1234A1Z5",
        customerName: null,
        customerGstin: null,
        billingAddress: null,
        shippingAddress: null,
        currency: "INR",
        subtotal: 2700,
        cgst: 67.5,
        sgst: 67.5,
        igst: 0,
        discount: 100,
        additionalCharges: 0,
        grandTotal: 2835,
      },
      matchedSupplier: supplierMatch,
      matchedItems: matched,
      defaultGodown: "CGD",
      sourceFileName: "dup.pdf",
    });

    assert.equal(cart.supplierId, "SUP-001");
    assert.equal(cart.invoiceNumber, "INV-2026-0099");
    assert.equal(cart.items.length, 1);
    assert.equal(cart.items[0].productId, "SKU-OIL-18L");
    assert.equal(cart.items[0].subTotal, 2700);
    assert.equal(cart.items[0].grandTotal, 2835);
  });

  it("Live Gemini Extraction smoke test (runs when GEMINI_API_KEY is configured)", async (t) => {
    if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === "your_gemini_api_key_here") {
      t.skip("GEMINI_API_KEY not configured");
      return;
    }
    const pdfBuf = createDigitalPdfBuffer([
      [
        "TAX INVOICE",
        "Supplier: Malabar Spice Exports Pvt Ltd",
        "GSTIN: 32AABCM1234A1Z5",
        "Invoice No: LIVE-TEST-501",
        "Invoice Date: 2026-12-02",
        "Item 1: COOKING OIL 18 LTR | SKU: SKU-OIL-18L | Qty: 5 NOS | Rate: 280 | GST: 5% | Total: 1470.00",
        "Subtotal: 1400.00 | CGST: 35.00 | SGST: 35.00 | Grand Total: 1470.00",
      ],
    ]);
    const pdfText = await extractTextFromPdfBuffer(pdfBuf);
    const extracted = await extractInvoiceWithGemini({
      fileName: "live-test.pdf",
      extractedText: pdfText.combinedText,
    });
    assert.equal(extracted.header.invoiceNumber, "LIVE-TEST-501");
    assert.ok(extracted.items.length >= 1);
    assert.equal(extracted.items[0].quantity, 5);
  });

  it("Disambiguates pack sizes and withholds uncertain tie matches", () => {
    const packCatalogue: Product[] = [
      ...SAMPLE_CATALOGUE,
      {
        id: "SKU-OIL-5L",
        name: "COOKING OIL 5 LTR",
        category: "Other",
        unit: "NOS",
        buyPrice: 95,
        sellPrice: 115,
        isPerishable: false,
        expiryDays: 180,
      },
      {
        id: "SKU-CHILLI-1",
        name: "Fresh Red Chilli Grade A",
        category: "Spices",
        unit: "kg",
        buyPrice: 200,
        sellPrice: 250,
        isPerishable: true,
        expiryDays: 30,
      },
      {
        id: "SKU-CHILLI-2",
        name: "Fresh Red Chilli Grade B",
        category: "Spices",
        unit: "kg",
        buyPrice: 180,
        sellPrice: 220,
        isPerishable: true,
        expiryDays: 30,
      },
    ];

    const matched = matchProductsAgainstCatalogue(
      [
        {
          lineNumber: 1,
          productName: "Cooking Oil 5 Litre",
          sku: null,
          hsnCode: null,
          quantity: 4,
          unit: "NOS",
          unitPrice: 95,
          discount: 0,
          gstPercentage: 5,
          gstAmount: 19,
          lineTotal: 399,
        },
        {
          lineNumber: 2,
          productName: "Cooking Oil 18 Litre",
          sku: null,
          hsnCode: null,
          quantity: 2,
          unit: "NOS",
          unitPrice: 280,
          discount: 0,
          gstPercentage: 5,
          gstAmount: 28,
          lineTotal: 588,
        },
        {
          lineNumber: 3,
          productName: "Fresh Red Chilli Grade C",
          sku: null,
          hsnCode: null,
          quantity: 3,
          unit: "kg",
          unitPrice: 190,
          discount: 0,
          gstPercentage: 0,
          gstAmount: 0,
          lineTotal: 570,
        },
      ],
      packCatalogue
    );

    assert.equal(matched[0].isMatched, true);
    assert.equal(matched[0].matchedProductId, "SKU-OIL-5L");
    assert.equal(matched[1].isMatched, true);
    assert.equal(matched[1].matchedProductId, "SKU-OIL-18L");
    // Ambiguous near-tie (Grade A vs Grade B) must stay unmatched for manual confirmation
    assert.equal(matched[2].isMatched, false);
    assert.equal(matched[2].matchedProductId, null);
  });

  it("Rejects corrupt JPG/PNG uploads and handles corrupt OCR buffers without crashing", async () => {
    const truncatedJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    assert.throws(
      () => validateInvoiceFileMagicBytes(truncatedJpg, "image/jpeg", "tiny.jpg"),
      /corrupted|truncated/i
    );

    const corruptPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x42, 0x41, 0x44, 0x44,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00,
    ]);
    assert.throws(
      () => validateInvoiceFileMagicBytes(corruptPng, "image/png", "bad.png"),
      /corrupted|IHDR|PNG/i
    );

    const fakeValidHeaderPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x10, 0x00, 0x00, 0x00, 0x10,
      0x08, 0x02, 0x00, 0x00, 0x00, 0xff, 0xff, 0xff,
      0xff, 0xff,
    ]);
    await assert.rejects(
      () => runTesseractOcr([fakeValidHeaderPng]),
      /OCR failed|image|worker|read/i
    );
  });

  it("Duplicate check ignores punctuation, spacing and company suffixes", () => {
    const header: any = {
      invoiceNumber: "inv 2026 0099", invoiceDate: "2026-12-01", supplierName: "Malabar Spice Exports",
      supplierGstin: null, customerName: null, customerGstin: null, billingAddress: null, shippingAddress: null,
      currency: "MVR", subtotal: null, cgst: null, sgst: null, igst: null, discount: null, additionalCharges: null, grandTotal: null,
    };
    const v = validateExtractedInvoice({ header, matchedItems: [], resolvedSupplierName: "Malabar Spice Exports", existingEntries: SAMPLE_ENTRIES });
    assert.equal(v.hasDuplicates, true);
    const other = validateExtractedInvoice({ header: { ...header, invoiceNumber: "INV-2026-0100" }, matchedItems: [], resolvedSupplierName: "Malabar Spice Exports", existingEntries: SAMPLE_ENTRIES });
    assert.equal(other.hasDuplicates, false);
  });

  it("Warns when invoice currency differs from the base currency (no silent conversion)", () => {
    const header: any = {
      invoiceNumber: "X-1", invoiceDate: "2026-12-01", supplierName: "Someone", supplierGstin: null, customerName: null, customerGstin: null,
      billingAddress: null, shippingAddress: null, currency: "USD", subtotal: null, cgst: null, sgst: null, igst: null,
      discount: null, additionalCharges: null, grandTotal: null,
    };
    const v = validateExtractedInvoice({ header, matchedItems: [], resolvedSupplierName: null, existingEntries: [] });
    assert.ok(v.warnings.some((w) => w.code === "CURRENCY_MISMATCH"));
    const same = validateExtractedInvoice({ header: { ...header, currency: "MVR" }, matchedItems: [], resolvedSupplierName: null, existingEntries: [] });
    assert.ok(!same.warnings.some((w) => w.code === "CURRENCY_MISMATCH"));
  });

  it("Perishable expiry is counted from the invoice date", () => {
    const perishable: Product[] = [{ id: "P1", name: "Fresh Milk 1L", category: "Other", unit: "NOS", buyPrice: 1, sellPrice: 2, isPerishable: true, expiryDays: 10 }];
    const [m] = matchProductsAgainstCatalogue(
      [{ lineId: "l1", productName: "Fresh Milk 1L", sku: null, hsnCode: null, quantity: 1, unit: "NOS", unitPrice: 1, discount: null, gstPercent: null, gstAmount: null, lineTotal: null }],
      perishable, "CGD", "2026-01-01"
    );
    assert.equal(m.expiryDate, "2026-01-11");
  });

  it("Rejects invoices too large to send to Gemini inline", async () => {
    const prev = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = "test-key";
    try {
      await assert.rejects(
        () => extractInvoiceWithGemini({ fileName: "big.pdf", extractedText: "", inlineMedia: { mimeType: "application/pdf", dataBuffer: Buffer.alloc(14 * 1024 * 1024) } }),
        (err: any) => err.code === "AI_PAYLOAD_TOO_LARGE" && err.statusCode === 413
      );
    } finally {
      if (prev === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prev;
    }
  });
});
