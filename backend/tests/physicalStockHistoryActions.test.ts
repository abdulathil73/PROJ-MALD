import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Database } from "../db/database.ts";
import { classifyMutationPath } from "../services/liveSync.service.ts";
import {
  buildPhysicalStockHistoryXlsx,
  buildPhysicalStockRecordXlsx,
  isPhysicalStockRecordDraft,
  type PhysicalStockExportRecordLike,
} from "../../frontend/src/app/utils/physicalStockExcel.ts";
import {
  buildEditableRowsForAllProducts,
  buildPhysicalEditSavePayload,
  filterEditablePhysicalRows,
} from "../../frontend/src/app/components/PhysicalStockEditModal.tsx";

/** Tiny ZIP STORE reader to verify real .xlsx structure, CRC-32, and XML entries */
function parseZipEntries(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const files = new Map<string, string>();
  let pos = 0;

  while (pos + 4 <= bytes.length && view.getUint32(pos, true) === 0x04034b50) {
    const method = view.getUint16(pos + 8, true);
    assert.equal(method, 0, "Expected STORE (method 0) ZIP entry");
    const compSize = view.getUint32(pos + 18, true);
    const uncompSize = view.getUint32(pos + 22, true);
    assert.equal(compSize, uncompSize, "STORE compressed size must equal uncompressed size");
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const nameStart = pos + 30;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const dataStart = nameStart + nameLen + extraLen;
    const data = decoder.decode(bytes.subarray(dataStart, dataStart + compSize));
    files.set(name, data);
    pos = dataStart + compSize;
  }

  // Verify End of Central Directory signature exists at tail
  assert.equal(
    view.getUint32(bytes.length - 22, true),
    0x06054b50,
    "Expected valid ZIP EOCD signature"
  );
  return files;
}

test("buildPhysicalStockRecordXlsx & buildPhysicalStockHistoryXlsx generate valid multi-sheet .xlsx workbooks", () => {
  const postedRecord: PhysicalStockExportRecordLike = {
    id: "closing-2026-12-31-CGU-1",
    date: "2026-12-31",
    godownId: "CGU",
    status: "posted",
    postedAt: "2026-12-31T07:13:07.642Z",
    postedBy: "Merchant Admin",
    totalAddedQty: 240,
    totalAddedVal: 7660.8,
    entryItems: [
      {
        productId: "p1",
        productName: "YELLOW MOONG DHAL 15X1 & IND",
        category: "DHAL",
        unit: "kg",
        openingStock: 0,
        addedQty: 240,
        enteredPhysicalQty: 16,
        unitQty: 240,
        packMultiplier: 15,
        packSpec: "15X1",
        physicalClosing: 240,
        systemStock: 0,
        variance: 240,
        varianceVal: 7660.8,
        pricePerUnit: 31.92,
        expiryDate: "2027-09-26",
        expiryDates: ["2027-09-26"],
        expiryBatches: [{ expiryDate: "2027-09-26", enteredPhysicalQty: 16, unitQty: 240, effectiveQty: 240 }],
        isDraft: false,
      },
    ],
    items: [
      {
        productId: "p1",
        productName: "YELLOW MOONG DHAL 15X1 & IND",
        category: "DHAL",
        unit: "kg",
        openingStock: 240,
        addedQty: 240,
        enteredPhysicalQty: 16,
        unitQty: 240,
        packMultiplier: 15,
        packSpec: "15X1",
        physicalClosing: 240,
        systemStock: 0,
        variance: 240,
        varianceVal: 7660.8,
        pricePerUnit: 31.92,
        expiryDate: "2027-09-26",
        isDraft: false,
      },
      {
        productId: "p2",
        productName: "UNTOUCHED PRODUCT",
        category: "SPICES",
        unit: "kg",
        openingStock: 0,
        physicalClosing: 0,
        systemStock: 0,
        variance: 0,
        pricePerUnit: 10,
        isDraft: false,
      },
    ],
  };

  const draftRecord: PhysicalStockExportRecordLike = {
    id: "closing-2026-12-31-CSD-2",
    date: "2026-12-31",
    godownId: "CSD",
    status: "draft",
    postedAt: "2026-12-31T12:32:01.408Z",
    postedBy: "Merchant Admin",
    items: [
      {
        productId: "p3",
        productName: "BAKING POWDER-12X10X10-BAKERS",
        category: "FOOD COLOR&FLAVOR",
        unit: "PKT",
        pendingAddQty: 140,
        enteredPhysicalQty: 11.6667,
        unitQty: 140,
        packMultiplier: 12,
        packSpec: "12X10X",
        physicalClosing: 140,
        systemStock: 0,
        variance: 140,
        varianceVal: 2140.6,
        pricePerUnit: 15.29,
        expiryDate: "2028-09-18",
        isDraft: true,
      },
    ],
  };

  assert.equal(isPhysicalStockRecordDraft(postedRecord), false);
  assert.equal(isPhysicalStockRecordDraft(draftRecord), true);

  // 1. Single Posted record -> 2 sheets (Entered Items + All Monitored)
  const singleRes = buildPhysicalStockRecordXlsx(postedRecord, {
    companyName: "City Sales Pvt Ltd",
    godownLabel: "Godown CGU",
  });
  assert.equal(singleRes.filename, "PhysicalStock_CGU_2026-12-31.xlsx");
  const singleFiles = parseZipEntries(singleRes.bytes);
  assert.ok(singleFiles.has("[Content_Types].xml"));
  assert.ok(singleFiles.has("xl/workbook.xml"));
  assert.ok(singleFiles.has("xl/styles.xml"));
  assert.ok(singleFiles.has("xl/worksheets/sheet1.xml"));
  assert.ok(singleFiles.has("xl/worksheets/sheet2.xml"));

  const sheet1Xml = singleFiles.get("xl/worksheets/sheet1.xml")!;
  assert.ok(sheet1Xml.includes("City Sales Pvt Ltd"), "Sheet 1 must contain company title");
  assert.ok(
    sheet1Xml.includes("YELLOW MOONG DHAL 15X1 &amp; IND"),
    "Sheet 1 must properly XML-escape ampersands in product names"
  );
  assert.ok(sheet1Xml.includes("26/09/2027 (240)"), "Sheet 1 must include formatted expiry date batch");
  assert.ok(sheet1Xml.includes("<v>7660.8</v>"), "Sheet 1 must include numeric total value");
  assert.ok(sheet1Xml.includes("GRAND TOTAL (1 items)"), "Sheet 1 must include Grand Total row");

  // 2. Single Draft record -> _DRAFT.xlsx filename & Draft status
  const draftRes = buildPhysicalStockRecordXlsx(draftRecord, {
    companyName: "City Sales Pvt Ltd",
    godownLabel: "Godown CSD",
  });
  assert.equal(draftRes.filename, "PhysicalStock_CSD_2026-12-31_DRAFT.xlsx");
  const draftFiles = parseZipEntries(draftRes.bytes);
  assert.ok(draftFiles.get("xl/worksheets/sheet1.xml")!.includes("Draft (Pending Post)"));

  // 3. Multi-entry History export -> 2 sheets (History Summary + All Entered Items)
  const historyRes = buildPhysicalStockHistoryXlsx([draftRecord, postedRecord], {
    companyName: "City Sales Pvt Ltd",
  });
  assert.match(historyRes.filename, /^PhysicalStock_History_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const histFiles = parseZipEntries(historyRes.bytes);
  assert.ok(histFiles.has("xl/worksheets/sheet1.xml"));
  assert.ok(histFiles.has("xl/worksheets/sheet2.xml"));
  const summaryXml = histFiles.get("xl/worksheets/sheet1.xml")!;
  const detailXml = histFiles.get("xl/worksheets/sheet2.xml")!;
  assert.ok(summaryXml.includes("GRAND TOTAL (2 entries)"));
  assert.ok(detailXml.includes("BAKING POWDER-12X10X10-BAKERS"));
  assert.ok(detailXml.includes("YELLOW MOONG DHAL 15X1 &amp; IND"));
  assert.ok(detailXml.includes("GRAND TOTAL (2 items)"));
});

test("Database.applyPhysicalStockHistoryEdits atomically reconciles increases, decreases, removals, additions, and expiry updates without creating outward adjustments", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    // Seed 3 products: pA (has 50 in CGD + 50 purchased in CGU), pB (0), pC (0)
    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, godown_stocks, stock)
       VALUES
         ('pA', 'MOONG DHAL 15X1', 'DHAL', 'kg', 30, 40, $1, 100),
         ('pB', 'SUGAR 1KG', 'GROCERY', 'kg', 20, 25, $2, 0),
         ('pC', 'PEPPER 1KG', 'SPICES', 'kg', 100, 120, $3, 0)`,
      [
        JSON.stringify({ CGU: 50, CGD: 50 }),
        JSON.stringify({ CGU: 0 }),
        JSON.stringify({ CGU: 0 }),
      ]
    );
    await db.query(
      `INSERT INTO stock_entries (id, product_id, godown, type, quantity, price_per_unit, date, partner, note, sub_type, delivery_status)
       VALUES
         ('e_pur_a_cgu', 'pA', 'CGU', 'in', 50, 30, '2026-12-30', 'Supplier', 'Purchase', 'billing', 'delivered'),
         ('e_pur_a_cgd', 'pA', 'CGD', 'in', 50, 30, '2026-12-30', 'Supplier', 'Purchase', 'billing', 'delivered')`
    );

    const clientLike: any = {
      query: (sql: string, params?: any[]) => db.query(sql, params),
    };

    // Initial physical post on 2026-12-31 in CGU: pA +240 (CGU=290), pB +100 (CGU=100)
    await db.exec("BEGIN");
    await Database.syncPhysicalStockItemsToGodown(clientLike, {
      date: "2026-12-31",
      godownId: "CGU",
      items: [
        {
          productId: "pA",
          productName: "MOONG DHAL 15X1",
          unit: "kg",
          physicalClosing: 240,
          targetGodownStock: 290,
          pricePerUnit: 30,
          expiryDate: "2027-06-01",
          expiryDates: ["2027-06-01"],
        } as any,
        {
          productId: "pB",
          productName: "SUGAR 1KG",
          unit: "kg",
          physicalClosing: 100,
          targetGodownStock: 100,
          pricePerUnit: 20,
          expiryDate: "2027-05-01",
          expiryDates: ["2027-05-01"],
        } as any,
      ],
    });
    await db.exec("COMMIT");

    // Edit posted history entry:
    // - pA decreased from 240 -> 120 (delta = -120) & expiry updated to 2027-12-31
    // - pB removed completely (100 -> 0, delta = -100)
    // - pC newly added (+75, expiry 2027-08-15)
    await db.exec("BEGIN");
    const synced = await Database.applyPhysicalStockHistoryEdits(clientLike, {
      date: "2026-12-31",
      godownId: "CGU",
      changes: [
        {
          productId: "pA",
          productName: "MOONG DHAL 15X1",
          unit: "kg",
          qtyDelta: -120,
          pricePerUnit: 30,
          expiryDate: "2027-12-31",
          expiryDates: ["2027-12-31"],
          hasExpiryChange: true,
        },
        {
          productId: "pB",
          productName: "SUGAR 1KG",
          unit: "kg",
          qtyDelta: -100,
          pricePerUnit: 20,
          expiryDates: [],
          hasExpiryChange: true,
        },
        {
          productId: "pC",
          productName: "PEPPER 1KG",
          unit: "kg",
          qtyDelta: 75,
          pricePerUnit: 100,
          expiryDate: "2027-08-15",
          expiryDates: ["2027-08-15"],
          hasExpiryChange: true,
        },
      ],
    });
    await db.exec("COMMIT");

    assert.equal(synced.length, 3);
    const byId = new Map(synced.map((s) => [s.productId, s]));

    // pA: CGU = 50 (purchase) + 120 (edited physical) = 170; CGD = 50 preserved -> total stock = 220
    assert.equal(byId.get("pA")?.godownStocks.CGU, 170);
    assert.equal(byId.get("pA")?.godownStocks.CGD, 50);
    assert.equal(byId.get("pA")?.stock, 220);

    // pB: CGU reverted cleanly to 0
    assert.equal(byId.get("pB")?.godownStocks.CGU, 0);
    assert.equal(byId.get("pB")?.stock, 0);

    // pC: CGU increased to 75
    assert.equal(byId.get("pC")?.godownStocks.CGU, 75);
    assert.equal(byId.get("pC")?.stock, 75);

    // Verify physical_adjustment rows in stock_entries:
    // ONLY type = 'in' (NEVER 'out'), pB removed, pA = 120 (exp 2027-12-31), pC = 75 (exp 2027-08-15)
    const { rows: adjRows } = await db.query(
      `SELECT id, product_id, type, quantity, expiry_date
       FROM stock_entries
       WHERE sub_type = 'physical_adjustment'
       ORDER BY product_id`
    );
    assert.equal(adjRows.length, 2, "Removed product pB must have its physical_adjustment deleted");
    assert.equal(adjRows[0].product_id, "pA");
    assert.equal(adjRows[0].type, "in");
    assert.equal(Number(adjRows[0].quantity), 120);
    assert.equal(adjRows[0].expiry_date, "2027-12-31");

    assert.equal(adjRows[1].product_id, "pC");
    assert.equal(adjRows[1].type, "in");
    assert.equal(Number(adjRows[1].quantity), 75);
    assert.equal(adjRows[1].expiry_date, "2027-08-15");

    // Expiry-only edit (qtyDelta = 0) on pC preserves stock = 75 and updates expiry_date
    await db.exec("BEGIN");
    const expOnly = await Database.applyPhysicalStockHistoryEdits(clientLike, {
      date: "2026-12-31",
      godownId: "CGU",
      changes: [
        {
          productId: "pC",
          qtyDelta: 0,
          expiryDate: "2028-01-20",
          expiryDates: ["2028-01-20"],
          hasExpiryChange: true,
        },
      ],
    });
    await db.exec("COMMIT");
    assert.equal(expOnly[0].godownStocks.CGU, 75);
    const { rows: pCRow } = await db.query(
      `SELECT quantity, expiry_date FROM stock_entries WHERE id = 'phys_adj_2026-12-31_CGU_pC'`
    );
    assert.equal(Number(pCRow[0].quantity), 75);
    assert.equal(pCRow[0].expiry_date, "2028-01-20");
  } finally {
    await db.close();
  }
});

test("Physical Stock History UI, backend PUT route, and Live Sync classification are wired cleanly", () => {
  const routesSrc = fs.readFileSync(
    path.join(process.cwd(), "backend/routes/features.routes.ts"),
    "utf8"
  );
  const pageSrc = fs.readFileSync(
    path.join(process.cwd(), "frontend/src/app/pages/ClosingStockPage.tsx"),
    "utf8"
  );
  const modalSrc = fs.readFileSync(
    path.join(process.cwd(), "frontend/src/app/components/PhysicalStockEditModal.tsx"),
    "utf8"
  );

  // Route ordering invariant (existing tests depend on DELETE being immediately after /closing-stocks/item)
  const deleteIdx = routesSrc.indexOf('router.delete("/closing-stocks/:id"');
  const putIdx = routesSrc.indexOf('router.put("/closing-stocks/:id"');
  assert.ok(deleteIdx > 0 && putIdx > deleteIdx, "PUT /closing-stocks/:id must appear after DELETE route");
  assert.ok(
    routesSrc.includes("Database.applyPhysicalStockHistoryEdits"),
    "PUT /closing-stocks/:id must atomically reconcile posted stock deltas"
  );

  // Live Sync classifies PUT /api/features/closing-stocks/:id as closing_stock
  assert.deepEqual(classifyMutationPath("/api/features/closing-stocks/closing-2026-12-31-CSU-1"), {
    resource: "closing_stock",
    label: "Physical Stock",
  });

  // UI exposes Edit, Excel download (single + all history), Complete & Post, and Resume for pending drafts
  assert.ok(pageSrc.includes("Complete & Post"), "Must show Complete & Post button for pending drafts");
  assert.ok(pageSrc.includes("Resume"), "Must show Resume button for pending drafts");
  assert.ok(pageSrc.includes("Download Excel"), "Must show Download Excel button in history header");
  assert.ok(pageSrc.includes("handleDownloadRecordExcel"), "Must allow per-entry Excel download");
  assert.ok(pageSrc.includes("PhysicalStockEditModal"), "Must render PhysicalStockEditModal for editing entries");
  assert.ok(modalSrc.includes("Save & Update"), "Edit modal must save posted entries & update godown stock");
  assert.ok(modalSrc.includes("Save Draft Changes"), "Edit modal must allow saving draft edits");

  // Must record real logged-in user (no hardcoded "Merchant Admin") and guard against empty 0-item posts
  assert.equal(pageSrc.includes('"Merchant Admin"'), false, "ClosingStockPage must not hardcode Merchant Admin");
  assert.ok(
    pageSrc.includes("if (entryItems.length === 0)"),
    "handlePostClosingStock must prevent empty 0-item closing posts"
  );

  // POST /closing-stocks must update the SAME (date, godown) posted entry in place instead of creating duplicates
  const postIdx = routesSrc.indexOf('router.post("/closing-stocks",');
  const itemIdx = routesSrc.indexOf('router.post("/closing-stocks/item"');
  const postSlice = routesSrc.slice(postIdx, itemIdx);
  assert.ok(
    postSlice.includes("existingPostedRes") &&
      postSlice.includes("UPDATE closing_stocks") &&
      postSlice.includes("updatedInPlace = true"),
    "POST /closing-stocks must merge & update an existing posted entry for the same (date, godown) in place"
  );
  assert.ok(
    pageSrc.includes("saved?.updatedInPlace"),
    "ClosingStockPage must confirm when an existing entry is updated in place"
  );
});

test("PhysicalStockEditModal includes ALL products (both already entered and not yet entered) for any godown without duplicating or writing 0-qty rows", () => {
  const allProducts: any[] = [
    { id: "p_fried", name: "FRIED GRAM DHAL-30X1KG", category: "DHAL", unit: "kg", buyPrice: 35.38 },
    { id: "p_chana", name: "CHANA DHAL-30X1-IND", category: "DHAL", unit: "kg", buyPrice: 28 },
    { id: "p_oil", name: "COOKING OIL-18LTR", category: "OIL", unit: "NOS", buyPrice: 620 },
  ];

  // Record for CSD where FRIED GRAM DHAL was ALREADY entered (9.7 kg), CHANA DHAL & COOKING OIL were NOT entered
  const csdRecord: PhysicalStockExportRecordLike = {
    id: "closing-2026-12-31-CSD-1",
    date: "2026-12-31",
    godownId: "CSD",
    status: "posted",
    entryItems: [
      {
        productId: "p_fried",
        productName: "FRIED GRAM DHAL-30X1KG",
        category: "DHAL",
        unit: "kg",
        addedQty: 9.7,
        enteredPhysicalQty: 0.3233,
        unitQty: 9.7,
        packMultiplier: 30,
        packSpec: "30X1KG",
        pricePerUnit: 35.38,
        expiryDate: "2027-03-27",
        expiryBatches: [{ expiryDate: "2027-03-27", enteredPhysicalQty: 0.3233, unitQty: 9.7, effectiveQty: 9.7 }],
      },
    ],
  };

  const rows = buildEditableRowsForAllProducts(csdRecord, allProducts);
  assert.equal(rows.length, 3, "All 3 products must appear in Edit modal (entered + unentered)");
  assert.equal(rows[0].productId, "p_fried", "Already-entered item must appear first with its saved qty");
  assert.equal(rows[0].batches[0].effectiveQty, 9.7);
  assert.equal(rows[0].batches[0].expiryDate, "2027-03-27");

  // Searching "dh" or "fried gram" returns BOTH entered (FRIED GRAM DHAL) AND un-entered (CHANA DHAL)
  const dhMatches = filterEditablePhysicalRows(rows, "dh", "all");
  assert.deepEqual(
    dhMatches.map((r) => r.productId),
    ["p_fried", "p_chana"],
    'Searching "dh" must include FRIED GRAM DHAL even though it is already entered'
  );

  // Scope filters separate entered vs unentered cleanly
  assert.deepEqual(
    filterEditablePhysicalRows(rows, "", "entered").map((r) => r.productId),
    ["p_fried"]
  );
  assert.deepEqual(
    filterEditablePhysicalRows(rows, "", "unentered").map((r) => r.productId),
    ["p_chana", "p_oil"]
  );

  // Save payload skips untouched 0-qty products so only entered/edited items are saved
  const savePayload = buildPhysicalEditSavePayload(rows);
  assert.equal(savePayload.length, 1);
  assert.equal(savePayload[0].productId, "p_fried");
  assert.equal(savePayload[0].addedQty, 9.7);

  // Record for CGD where FRIED GRAM DHAL was NOT entered yet -> still appears and can be edited/added
  const cgdRecord: PhysicalStockExportRecordLike = {
    id: "closing-2026-12-31-CGD-1",
    date: "2026-12-31",
    godownId: "CGD",
    status: "posted",
    entryItems: [
      {
        productId: "p_oil",
        productName: "COOKING OIL-18LTR",
        category: "OIL",
        unit: "NOS",
        addedQty: 5,
        enteredPhysicalQty: 5,
        pricePerUnit: 620,
      },
    ],
  };
  const cgdRows = buildEditableRowsForAllProducts(cgdRecord, allProducts);
  assert.equal(cgdRows.length, 3);
  assert.equal(
    filterEditablePhysicalRows(cgdRows, "fried gram", "all").length,
    1,
    "FRIED GRAM DHAL must appear in CGD edit modal even when not previously entered"
  );
});
