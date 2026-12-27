import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  isCashBillingEntry,
  isCashOnlyCustomerName,
  isSalesBillingCashLocked,
} from "../../frontend/src/app/utils/splitPaymentUtils";
import { Database } from "../db/database.ts";

test("isCashOnlyCustomerName & isSalesBillingCashLocked enforce Cash-only billing for CASH customer and posted Cash invoices", () => {
  // Cash-only customer names
  for (const name of ["CASH", "cash", "  Cash  ", "Cash Customer", "Walk-in Customer", "Counter Cash"]) {
    assert.equal(isCashOnlyCustomerName(name), true, `${name} should be cash-only`);
  }
  // Regular credit-capable customers remain eligible for both Cash and Credit
  for (const name of ["L L CAFE ( ABUDULAA SHAHEED )", "HAFIL INVESTMENT", "F&B EVENING STORE PVT LTD", "V ATOLL FIHARA"]) {
    assert.equal(isCashOnlyCustomerName(name), false, `${name} should NOT be cash-only`);
  }

  // New sales bill for CASH customer -> locked to Cash
  const lockCashCust = isSalesBillingCashLocked({ transactionType: "billing", partnerName: "CASH" });
  assert.equal(lockCashCust.locked, true);
  assert.equal(lockCashCust.reason, "cash_customer");

  // New sales bill for normal customer -> unlocked
  const lockNormalCust = isSalesBillingCashLocked({ transactionType: "billing", partnerName: "HAFIL INVESTMENT" });
  assert.equal(lockNormalCust.locked, false);

  // Editing a posted Cash invoice -> locked to Cash even if customer field is changed
  const postedCashInvoice = {
    type: "out",
    subType: "billing",
    paymentType: "cash",
    partner: "CASH",
    payments: [{ method: "cash", amount: 500 }],
  };
  assert.equal(isCashBillingEntry(postedCashInvoice), true);
  const lockEditCash = isSalesBillingCashLocked({
    transactionType: "billing",
    partnerName: "HAFIL INVESTMENT",
    editingEntry: postedCashInvoice,
  });
  assert.equal(lockEditCash.locked, true);
  assert.equal(lockEditCash.reason, "cash_invoice_edit");

  // Editing a posted Credit invoice for a credit customer -> remains editable as Credit
  const postedCreditInvoice = {
    type: "out",
    subType: "billing",
    paymentType: "credit",
    partner: "HAFIL INVESTMENT",
    payments: [{ method: "credit", amount: 500 }],
  };
  assert.equal(isCashBillingEntry(postedCreditInvoice), false);
  const lockEditCredit = isSalesBillingCashLocked({
    transactionType: "billing",
    partnerName: "HAFIL INVESTMENT",
    editingEntry: postedCreditInvoice,
  });
  assert.equal(lockEditCredit.locked, false);

  // Editing a posted Credit invoice but switching customer to CASH -> locks to Cash!
  const lockCreditToCashCust = isSalesBillingCashLocked({
    transactionType: "billing",
    partnerName: "CASH",
    editingEntry: postedCreditInvoice,
  });
  assert.equal(lockCreditToCashCust.locked, true);
  assert.equal(lockCreditToCashCust.reason, "cash_customer");
});

test("Backend PostgreSQL rejects Credit invoices for CASH customer and blocks changing posted Cash invoices to Credit while allowing product/qty edits", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      ["p1", "ONION-25X1-BAG", "Vegetables", "kg", 15, 20, JSON.stringify({ CGD: 100 }), 100]
    );
    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      ["p2", "POTATO-25KG", "Vegetables", "kg", 12, 18, JSON.stringify({ CGD: 100 }), 100]
    );

    const clientLike = {
      query: async (sql: string, params?: any[]) => {
        const res = await db.query(sql, params ?? []);
        return { rows: res.rows || [], rowCount: res.affectedRows ?? res.rows?.length ?? 0 };
      },
    };

    // 1. Creating a CREDIT invoice for customer "CASH" MUST fail
    await assert.rejects(
      () =>
        Database.addEntryWithClient(clientLike, {
          type: "out",
          subType: "billing",
          date: "2026-12-27",
          partner: "CASH",
          note: "Cash customer credit attempt",
          paymentType: "credit",
          payments: [{ method: "credit", amount: 200 }],
          items: [
            { productId: "p1", godown: "CGD", quantity: 10, pricePerUnit: 20, gstPercent: 0, subTotal: 200, grandTotal: 200 },
          ],
        } as any),
      /Cash invoices only/i
    );

    // 2. Creating a CASH invoice for customer "CASH" MUST succeed
    const cashBill = await Database.addEntryWithClient(clientLike, {
      type: "out",
      subType: "billing",
      date: "2026-12-27",
      partner: "CASH",
      note: "Walk-in sale",
      paymentType: "cash",
      payments: [{ method: "cash", amount: 200 }],
      items: [
        { productId: "p1", godown: "CGD", quantity: 10, pricePerUnit: 20, gstPercent: 0, subTotal: 200, grandTotal: 200 },
      ],
    } as any);
    assert.equal(cashBill.paymentType, "cash");

    // 3. Editing product & qty on that posted Cash invoice while staying Cash MUST succeed
    const editedBill = await Database.updateEntryWithClient(clientLike, cashBill.id, {
      partner: "CASH",
      paymentType: "cash",
      payments: [{ method: "cash", amount: 360 }],
      items: [
        { productId: "p2", godown: "CGD", quantity: 20, pricePerUnit: 18, gstPercent: 0, subTotal: 360, grandTotal: 360 },
      ],
    });
    assert.ok(editedBill);
    assert.equal(editedBill!.paymentType, "cash");
    assert.equal(editedBill!.grandTotal, 360);
    assert.equal(editedBill!.items?.[0]?.productId, "p2");
    assert.equal(editedBill!.items?.[0]?.quantity, 20);

    // 4. Attempting to change that Cash invoice to CREDIT (same customer) MUST fail
    await assert.rejects(
      () =>
        Database.updateEntryWithClient(clientLike, cashBill.id, {
          partner: "CASH",
          paymentType: "credit",
          payments: [{ method: "credit", amount: 360 }],
        }),
      /Cash invoices only|cannot be changed to Credit/i
    );

    // 5. Attempting to change that Cash invoice to CREDIT by swapping partner to a credit customer MUST ALSO fail
    await assert.rejects(
      () =>
        Database.updateEntryWithClient(clientLike, cashBill.id, {
          partner: "HAFIL INVESTMENT",
          paymentType: "credit",
          payments: [{ method: "credit", amount: 360 }],
        }),
      /cannot be changed to Credit/i
    );

    // 6. Regular credit customer can still create & edit a Credit invoice normally
    const creditBill = await Database.addEntryWithClient(clientLike, {
      type: "out",
      subType: "billing",
      date: "2026-12-27",
      partner: "HAFIL INVESTMENT",
      note: "Credit sale",
      paymentType: "credit",
      payments: [{ method: "credit", amount: 200 }],
      items: [
        { productId: "p1", godown: "CGD", quantity: 10, pricePerUnit: 20, gstPercent: 0, subTotal: 200, grandTotal: 200 },
      ],
    } as any);
    assert.equal(creditBill.paymentType, "credit");
  } finally {
    await db.close();
  }
});

test("SalesPage, TopHeader, and App wire Cash-only lock UI, disabled Credit buttons, and keyboard guards", () => {
  const root = process.cwd();
  const salesSrc = fs.readFileSync(path.join(root, "frontend/src/app/pages/SalesPage.tsx"), "utf8");
  const headerSrc = fs.readFileSync(path.join(root, "frontend/src/app/components/layout/TopHeader.tsx"), "utf8");
  const appSrc = fs.readFileSync(path.join(root, "frontend/src/app/App.tsx"), "utf8");

  assert.match(salesSrc, /isSalesBillingCashLocked/);
  assert.match(salesSrc, /disabled=\{cashOnlyLock\.locked\}/);
  assert.match(salesSrc, /Cash Only/);
  assert.match(headerSrc, /salesCashLocked/);
  assert.match(headerSrc, /disabled=\{salesCashLocked\}/);
  assert.match(appSrc, /salesCashLockRef\.current\.locked/);
  assert.match(appSrc, /onSalesCashLockChange=\{handleSalesCashLockChange\}/);
});
