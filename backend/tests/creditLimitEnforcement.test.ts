import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PGlite } from "@electric-sql/pglite";

import { Database } from "../db/database.ts";
import {
  computeSalesCartGrandTotal,
  evaluateCustomerCreditLimit,
  getCustomerExistingUnpaidCredit,
} from "../../frontend/src/app/utils/creditLimitUtils.ts";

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

test("evaluateCustomerCreditLimit enforces 5,000 limit and 20,000 limit with 18,000 existing unpaid credit (only 2,000 allowed)", () => {
  // Scenario 1: Credit limit 5,000, zero prior credit
  const cust5k: any = { name: "ALPHA TRADERS", creditLimitAmount: 5000 };
  const exact5k = evaluateCustomerCreditLimit({
    customer: cust5k,
    entries: [],
    proposedCreditAmount: 5000,
  });
  assert.equal(exact5k.exceeded, false);
  assert.equal(exact5k.availableCredit, 5000);

  const over5k = evaluateCustomerCreditLimit({
    customer: cust5k,
    entries: [],
    proposedCreditAmount: 5001,
  });
  assert.equal(over5k.exceeded, true);
  assert.equal(over5k.availableCredit, 5000);
  assert.equal(over5k.exceededBy, 1);
  assert.match(over5k.message, /Credit Amount Limit Exceeded/i);

  // Scenario 2: Credit limit 20,000 with 18,000 already unpaid -> ONLY 2,000 allowed!
  const cust20k: any = { name: "HAFIL INVESTMENT", creditLimitAmount: 20000 };
  const entries: any[] = [
    {
      id: "inv_1",
      invoiceNo: "INV-1001",
      type: "out",
      subType: "billing",
      date: "2026-12-20",
      partner: "HAFIL INVESTMENT",
      paymentType: "credit",
      grandTotal: 18000,
      paidAmount: 0,
      isPaid: false,
      companyId: "city_sales",
    },
    // Fully paid credit invoice -> MUST NOT count
    {
      id: "inv_paid",
      invoiceNo: "INV-1000",
      type: "out",
      subType: "billing",
      date: "2026-12-10",
      partner: "HAFIL INVESTMENT",
      paymentType: "credit",
      grandTotal: 9000,
      paidAmount: 9000,
      isPaid: true,
      companyId: "city_sales",
    },
    // Cash invoice -> MUST NOT count
    {
      id: "inv_cash",
      invoiceNo: "INV-1002",
      type: "out",
      subType: "billing",
      date: "2026-12-21",
      partner: "HAFIL INVESTMENT",
      paymentType: "cash",
      grandTotal: 12000,
      paidAmount: 12000,
      isPaid: true,
      companyId: "city_sales",
    },
    // Quotation -> MUST NOT count
    {
      id: "qtn_1",
      invoiceNo: "QTN-2001",
      type: "out",
      subType: "quotation",
      date: "2026-12-22",
      partner: "HAFIL INVESTMENT",
      paymentType: "credit",
      grandTotal: 15000,
      companyId: "city_sales",
    },
  ];

  assert.equal(
    getCustomerExistingUnpaidCredit({
      partnerName: "hafil investment",
      entries,
      activeCompanyId: "city_sales",
    }),
    18000
  );

  // Exactly 2,000 -> ALLOWED
  const ok2k = evaluateCustomerCreditLimit({
    customer: cust20k,
    entries,
    activeCompanyId: "city_sales",
    proposedCreditAmount: 2000,
  });
  assert.equal(ok2k.exceeded, false);
  assert.equal(ok2k.existingUnpaidCredit, 18000);
  assert.equal(ok2k.availableCredit, 2000);
  assert.equal(ok2k.projectedTotalCredit, 20000);

  // Anything above 2,000 (e.g., 2,001 or 2,500) -> BLOCKED
  const over2k = evaluateCustomerCreditLimit({
    customer: cust20k,
    entries,
    activeCompanyId: "city_sales",
    proposedCreditAmount: 2500,
  });
  assert.equal(over2k.exceeded, true);
  assert.equal(over2k.availableCredit, 2000);
  assert.equal(over2k.exceededBy, 500);

  // Partial payment reduces unpaid balance: 18,000 - 5,000 paid = 13,000 unpaid -> 7,000 available
  const partialEntries = [{ ...entries[0], paidAmount: 5000 }];
  const afterPartial = evaluateCustomerCreditLimit({
    customer: cust20k,
    entries: partialEntries,
    activeCompanyId: "city_sales",
    proposedCreditAmount: 7000,
  });
  assert.equal(afterPartial.existingUnpaidCredit, 13000);
  assert.equal(afterPartial.availableCredit, 7000);
  assert.equal(afterPartial.exceeded, false);

  // Editing existing inv_1 excludes inv_1's old 18,000 so editing to 19,500 is allowed, 20,500 blocked
  assert.equal(
    evaluateCustomerCreditLimit({
      customer: cust20k,
      entries,
      activeCompanyId: "city_sales",
      excludeEntryId: "inv_1",
      proposedCreditAmount: 19500,
    }).exceeded,
    false
  );
  assert.equal(
    evaluateCustomerCreditLimit({
      customer: cust20k,
      entries,
      activeCompanyId: "city_sales",
      excludeEntryId: "inv_1",
      proposedCreditAmount: 20500,
    }).exceeded,
    true
  );

  // Cart grand total with discount calculation
  assert.equal(
    computeSalesCartGrandTotal([{ subTotal: 2500, grandTotal: 2500 }], "500", "flat"),
    2000
  );
});

test("Backend PostgreSQL blocks Sales Billing Credit above limit (5,000 cap and 20,000 cap with 18,000 already used)", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    await db.query(
      `INSERT INTO products (id, name, category, unit, buy_price, sell_price, gst_percent, godown_stocks, stock)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      ["p1", "RICE 25KG", "Grains", "kg", 300, 500, 0, JSON.stringify({ CGD: 500 }), 500]
    );
    await db.query(
      `INSERT INTO customers (id, name, address, phone, gst_no, credit_limit_days, credit_limit_amount)
       VALUES ($1,$2,$3,$4,$5,$6,$7), ($8,$9,$10,$11,$12,$13,$14)`,
      [
        "c_5k",
        "ALPHA TRADERS",
        "Male",
        "7771111",
        "URP",
        30,
        5000,
        "c_20k",
        "HAFIL INVESTMENT",
        "Male",
        "7772222",
        "URP",
        30,
        20000,
      ]
    );

    const clientLike: any = { query: (sql: string, params?: any[]) => db.query(sql, params) };
    const makeSale = (id: string, partner: string, paymentType: "credit" | "cash", amount: number) =>
      ({
        id,
        invoiceNo: `INV-${id}`,
        type: "out",
        subType: "billing",
        date: "2026-12-27",
        partner,
        paymentType,
        payments: [{ method: paymentType, amount }],
        subTotal: amount,
        grandTotal: amount,
        items: [
          {
            productId: "p1",
            godown: "CGD",
            quantity: 1,
            pricePerUnit: amount,
            gstPercent: 0,
            subTotal: amount,
            grandTotal: amount,
          },
        ],
      }) as any;

    // 1. Customer with 5,000 limit: 5,001 Credit MUST fail; 5,000 Credit MUST succeed; Cash 10,000 MUST succeed
    await assert.rejects(
      () => Database.addEntryWithClient(clientLike, makeSale("s_over5k", "ALPHA TRADERS", "credit", 5001)),
      /Credit Amount Limit Exceeded/i
    );
    await Database.addEntryWithClient(clientLike, makeSale("s_ok5k", "ALPHA TRADERS", "credit", 5000));
    await assert.rejects(
      () => Database.addEntryWithClient(clientLike, makeSale("s_extra1", "ALPHA TRADERS", "credit", 1)),
      /Credit Amount Limit Exceeded/i
    );
    await Database.addEntryWithClient(clientLike, makeSale("s_cash10k", "ALPHA TRADERS", "cash", 10000));

    // 2. Customer with 20,000 limit + 18,000 existing credit:
    //    - 2,001 Credit MUST fail
    //    - 2,000 Credit MUST succeed (exact remaining)
    //    - Any further credit (10) MUST fail
    await Database.addEntryWithClient(clientLike, makeSale("h_18k", "HAFIL INVESTMENT", "credit", 18000));
    await assert.rejects(
      () => Database.addEntryWithClient(clientLike, makeSale("h_2001", "HAFIL INVESTMENT", "credit", 2001)),
      /only MVR 2,000\.00 is available/i
    );
    await Database.addEntryWithClient(clientLike, makeSale("h_2k", "HAFIL INVESTMENT", "credit", 2000));
    await assert.rejects(
      () => Database.addEntryWithClient(clientLike, makeSale("h_10", "HAFIL INVESTMENT", "credit", 10)),
      /only MVR 0\.00 is available/i
    );

    // 3. Paying down 3,000 on h_18k frees up 3,000 credit; 3,000 succeeds while editing h_2k up to 5,500 fails
    await Database.updateEntryWithClient(clientLike, "h_18k", { paidAmount: 3000 } as any);
    await assert.rejects(
      () =>
        Database.updateEntryWithClient(clientLike, "h_2k", {
          grandTotal: 5500,
          subTotal: 5500,
          payments: [{ method: "credit", amount: 5500 }],
        } as any),
      /Credit Amount Limit Exceeded/i
    );
    await Database.addEntryWithClient(clientLike, makeSale("h_3k", "HAFIL INVESTMENT", "credit", 3000));
  } finally {
    await db.close();
  }
});

test("SalesPage renders live Used & Available credit balance and blocks Credit Limit Exceeded with popup wiring", async () => {
  const SalesPage = (await import("../../frontend/src/app/pages/SalesPage")).default;
  (globalThis as any).localStorage.clear();
  (globalThis as any).localStorage.setItem(
    "rjgoc_draft:default:anon:sales.city_sales.billing.customerSearch",
    JSON.stringify("HAFIL INVESTMENT")
  );
  (globalThis as any).localStorage.setItem(
    "rjgoc_draft:default:anon:sales.city_sales.billing.cartItems",
    JSON.stringify([
      {
        productId: "p1",
        godown: "CGD",
        quantity: 5,
        pricePerUnit: 500,
        gstPercent: 0,
        subTotal: 2500,
        grandTotal: 2500,
      },
    ])
  );

  const html = renderToStaticMarkup(
    React.createElement(SalesPage, {
      products: [
        {
          id: "p1",
          name: "RICE 25KG",
          category: "Grains",
          unit: "kg",
          buyPrice: 300,
          sellPrice: 500,
          stock: 100,
          godownStocks: { CGD: 100 },
          isPerishable: false,
          expiryDays: 0,
        } as any,
      ],
      customers: [
        {
          id: "c1",
          name: "HAFIL INVESTMENT",
          phone: "+9607772222",
          creditLimitAmount: 20000,
          creditLimitDays: 30,
        } as any,
      ],
      suppliers: [],
      entries: [
        {
          id: "inv_18k",
          invoiceNo: "INV-1001",
          type: "out",
          subType: "billing",
          date: "2026-12-20",
          partner: "HAFIL INVESTMENT",
          paymentType: "credit",
          grandTotal: 18000,
          paidAmount: 0,
          isPaid: false,
          companyId: "city_sales",
        } as any,
      ],
      activeCompanyId: "city_sales",
      transactionType: "billing",
      paymentType: "credit",
      setPaymentType: () => {},
      isInvoiceOpen: false,
      onAddEntry: async () => null,
      onAddCustomer: async () => null,
      viewMode: "new",
      setViewMode: () => {},
    })
  );
  (globalThis as any).localStorage.clear();

  assert.ok(html.includes("Limit: MVR 20,000.00"), "Header must show customer's credit limit");
  assert.ok(html.includes("Used: MVR 18,000.00 | Avail: MVR 2,000.00"), "Header must show live used & remaining credit");
  assert.ok(html.includes("CREDIT LIMIT EXCEEDED (BLOCKED)"), "Over-limit credit cart must show blocked banner");
  assert.ok(html.includes("Over by MVR 500.00"), "Blocked banner must show exact excess over remaining 2,000");

  const salesSrc = fs.readFileSync(path.join(process.cwd(), "frontend/src/app/pages/SalesPage.tsx"), "utf8");
  assert.ok(salesSrc.includes('role="alertdialog"'), "SalesPage must render Credit Limit Exceeded popup modal");
  assert.ok(salesSrc.includes("Credit Amount Limit Exceeded"), "Popup modal title must clearly state Credit Amount Limit Exceeded");
});
