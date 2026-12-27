import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  getPullableDeliveryNotes,
  getPullableQuotations,
} from "../../frontend/src/app/utils/quotationHoldUtils";
import {
  filterAvailableGrnsForBilling,
  filterAvailablePosForPurchase,
} from "../../frontend/src/app/utils/purchaseGrnUtils";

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

const salesEntries: any[] = [
  // HAFIL INVESTMENT: 1 quotation, 0 delivery notes in city_sales
  {
    id: "q_hafil_1",
    invoiceNo: "QTN-1001",
    type: "out",
    subType: "quotation",
    date: "2026-12-27",
    partner: "HAFIL INVESTMENT",
    companyId: "city_sales",
    holdStock: false,
    quotationStatus: "active",
    grandTotal: 1500,
  },
  // HAFIL INVESTMENT quotation in a DIFFERENT branch (must NEVER show in city_sales)
  {
    id: "q_hafil_other_branch",
    invoiceNo: "QTN-9001",
    type: "out",
    subType: "quotation",
    date: "2026-12-27",
    partner: "HAFIL INVESTMENT",
    companyId: "fb_evening",
    holdStock: false,
    quotationStatus: "active",
    grandTotal: 8000,
  },
  // L L CAFE: 0 quotations, 1 delivery note in city_sales
  {
    id: "dn_llcafe_1",
    invoiceNo: "DN-2001",
    type: "out",
    subType: "delivery_note",
    date: "2026-12-27",
    partner: "L L CAFE",
    companyId: "city_sales",
    note: "Manual dispatch",
    grandTotal: 950,
  },
  // DUAL CUSTOMER: 1 quotation AND 1 delivery note in city_sales
  {
    id: "q_dual_1",
    invoiceNo: "QTN-1002",
    type: "out",
    subType: "quotation",
    date: "2026-12-27",
    partner: "DUAL CUSTOMER",
    companyId: "city_sales",
    holdStock: false,
    quotationStatus: "active",
    grandTotal: 2200,
  },
  {
    id: "dn_dual_1",
    invoiceNo: "DN-2002",
    type: "out",
    subType: "delivery_note",
    date: "2026-12-27",
    partner: "DUAL CUSTOMER",
    companyId: "city_sales",
    note: "Manual dispatch",
    grandTotal: 2200,
  },
];

const purchaseEntries: any[] = [
  // MWI TRADERS: 1 PO, 0 GRNs in city_sales
  {
    id: "po_mwi_1",
    invoiceNo: "PO-3001",
    type: "in",
    subType: "purchase_order",
    date: "2026-12-27",
    partner: "MWI TRADERS",
    companyId: "city_sales",
    grandTotal: 4200,
  },
  // MWI TRADERS PO in a DIFFERENT branch (must NEVER show in city_sales)
  {
    id: "po_mwi_other_branch",
    invoiceNo: "PO-9999",
    type: "in",
    subType: "purchase_order",
    date: "2026-12-27",
    partner: "MWI TRADERS",
    companyId: "fb_evening",
    grandTotal: 9999,
  },
  // FRESH SUPPLIER: 0 POs, 1 GRN in city_sales
  {
    id: "grn_fresh_1",
    invoiceNo: "GRN-4001",
    type: "in",
    subType: "grn",
    date: "2026-12-27",
    partner: "FRESH SUPPLIER",
    companyId: "city_sales",
    note: "GRN Receive",
    grandTotal: 3100,
  },
  // DUAL SUPPLIER: 1 PO AND 1 GRN (independent) in city_sales
  {
    id: "po_dual_1",
    invoiceNo: "PO-3002",
    type: "in",
    subType: "purchase_order",
    date: "2026-12-27",
    partner: "DUAL SUPPLIER",
    companyId: "city_sales",
    grandTotal: 1100,
  },
  {
    id: "grn_dual_1",
    invoiceNo: "GRN-4002",
    type: "in",
    subType: "grn",
    date: "2026-12-27",
    partner: "DUAL SUPPLIER",
    companyId: "city_sales",
    note: "GRN Receive",
    grandTotal: 1500,
  },
];

test("Strict partner filtering helpers return empty when requireCustomer/requireSupplier is true and no partner is entered", () => {
  assert.equal(
    getPullableQuotations(salesEntries, { activeCompanyId: "city_sales", customerName: "", requireCustomer: true }).length,
    0
  );
  assert.equal(
    getPullableDeliveryNotes(salesEntries, { activeCompanyId: "city_sales", customerName: "", requireCustomer: true }).length,
    0
  );
  assert.equal(
    filterAvailablePosForPurchase(purchaseEntries, { activeCompanyId: "city_sales", supplierName: "", requireSupplier: true }).length,
    0
  );
  assert.equal(
    filterAvailableGrnsForBilling(purchaseEntries, { activeCompanyId: "city_sales", supplierName: "", requireSupplier: true }).length,
    0
  );

  // HAFIL INVESTMENT (typed lowercase with extra whitespace) gets ONLY its own city_sales quotation
  assert.deepEqual(
    getPullableQuotations(salesEntries, {
      activeCompanyId: "city_sales",
      customerName: "  hafil   investment ",
      requireCustomer: true,
    }).map((q) => q.id),
    ["q_hafil_1"]
  );
  assert.deepEqual(
    getPullableDeliveryNotes(salesEntries, {
      activeCompanyId: "city_sales",
      customerName: "hafil investment",
      requireCustomer: true,
    }).map((d) => d.id),
    []
  );

  // Once HAFIL's quotation is pulled into a Delivery Note, quotation becomes consumed and DN becomes pullable in Billing
  const afterDn = [
    ...salesEntries,
    {
      id: "dn_hafil_from_qtn",
      invoiceNo: "DN-2099",
      type: "out",
      subType: "delivery_note",
      date: "2026-12-27",
      partner: "HAFIL INVESTMENT",
      companyId: "city_sales",
      quotationNo: "QTN-1001",
      pulledQuotationId: "q_hafil_1",
      note: "Dispatched from Quotation #QTN-1001",
      grandTotal: 1500,
    },
  ];
  assert.deepEqual(
    getPullableQuotations(afterDn, {
      activeCompanyId: "city_sales",
      customerName: "HAFIL INVESTMENT",
      requireCustomer: true,
    }).map((q) => q.id),
    []
  );
  assert.deepEqual(
    getPullableDeliveryNotes(afterDn, {
      activeCompanyId: "city_sales",
      customerName: "HAFIL INVESTMENT",
      requireCustomer: true,
    }).map((d) => d.id),
    ["dn_hafil_from_qtn"]
  );

  // MWI TRADERS gets ONLY its own city_sales PO (excludes fb_evening PO-9999 and other suppliers)
  assert.deepEqual(
    filterAvailablePosForPurchase(purchaseEntries, {
      activeCompanyId: "city_sales",
      supplierName: "mwi traders",
      requireSupplier: true,
    }).map((p) => p.id),
    ["po_mwi_1"]
  );
  assert.deepEqual(
    filterAvailableGrnsForBilling(purchaseEntries, {
      activeCompanyId: "city_sales",
      supplierName: "mwi traders",
      requireSupplier: true,
    }).map((g) => g.id),
    []
  );
});

test("SalesPage (Billing & Delivery Note) shows ONLY the pull control(s) that have records for the selected customer", async () => {
  const SalesPage = (await import("../../frontend/src/app/pages/SalesPage")).default;
  const renderSales = (transactionType: "billing" | "delivery_note", typedCustomer: string) => {
    (globalThis as any).localStorage.clear();
    if (typedCustomer) {
      (globalThis as any).localStorage.setItem(
        `rjgoc_draft:default:anon:sales.city_sales.${transactionType}.customerSearch`,
        JSON.stringify(typedCustomer)
      );
    }
    const html = renderToStaticMarkup(
      React.createElement(SalesPage, {
        products: [],
        customers: [
          { id: "c1", name: "HAFIL INVESTMENT", phone: "+9607771111" } as any,
          { id: "c2", name: "L L CAFE", phone: "+9607772222" } as any,
          { id: "c3", name: "DUAL CUSTOMER", phone: "+9607773333" } as any,
          { id: "c4", name: "EMPTY CUSTOMER", phone: "+9607774444" } as any,
        ],
        suppliers: [],
        entries: salesEntries,
        activeCompanyId: "city_sales",
        transactionType,
        paymentType: "cash",
        setPaymentType: () => {},
        isInvoiceOpen: false,
        onAddEntry: async () => null,
        onAddCustomer: async () => null,
        viewMode: "new",
        setViewMode: () => {},
      })
    );
    (globalThis as any).localStorage.clear();
    return html;
  };

  // 1. Billing with NO customer -> neither Pull Quotation nor Pull Delivery Note shown
  const billingEmpty = renderSales("billing", "");
  assert.equal(billingEmpty.includes("PULL QUOTATION"), false);
  assert.equal(billingEmpty.includes("PULL DELIVERY NOTE"), false);

  // 2. Billing with HAFIL INVESTMENT (1 QTN, 0 DNs) -> ONLY Pull Quotation (1), NO Pull Delivery Note
  const billingHafil = renderSales("billing", "hafil investment");
  assert.ok(billingHafil.includes("PULL QUOTATION"));
  assert.ok(billingHafil.includes("-- Select Quotation (1) --"));
  assert.equal(billingHafil.includes("PULL DELIVERY NOTE"), false);

  // 3. Delivery Note with HAFIL INVESTMENT (1 QTN) -> ONLY Pull Quotation (1) shown
  const dnHafil = renderSales("delivery_note", "hafil investment");
  assert.ok(dnHafil.includes("PULL QUOTATION"));
  assert.ok(dnHafil.includes("-- Select Quotation (1) --"));
  assert.equal(dnHafil.includes("PULL DELIVERY NOTE"), false);

  // 4. Delivery Note with L L CAFE (0 QTNs) or empty customer -> Pull Quotation hidden
  assert.equal(renderSales("delivery_note", "").includes("PULL QUOTATION"), false);
  assert.equal(renderSales("delivery_note", "L L CAFE").includes("PULL QUOTATION"), false);

  // 5. Billing with L L CAFE (0 QTNs, 1 DN) -> ONLY Pull Delivery Note (1), NO Pull Quotation
  const billingLlCafe = renderSales("billing", "L L CAFE");
  assert.equal(billingLlCafe.includes("PULL QUOTATION"), false);
  assert.ok(billingLlCafe.includes("PULL DELIVERY NOTE"));
  assert.ok(billingLlCafe.includes("-- Select Delivery Note (1) --"));

  // 6. Billing with DUAL CUSTOMER (1 QTN, 1 DN) -> BOTH shown with (1) each
  const billingDual = renderSales("billing", "DUAL CUSTOMER");
  assert.ok(billingDual.includes("-- Select Quotation (1) --"));
  assert.ok(billingDual.includes("-- Select Delivery Note (1) --"));

  // 7. Billing with EMPTY CUSTOMER (0 QTNs, 0 DNs) -> NEITHER shown
  const billingNone = renderSales("billing", "EMPTY CUSTOMER");
  assert.equal(billingNone.includes("PULL QUOTATION"), false);
  assert.equal(billingNone.includes("PULL DELIVERY NOTE"), false);
});

test("PurchasePage (Billing & GRN) shows ONLY the pull control(s) that have records for the selected supplier", async () => {
  const PurchasePage = (await import("../../frontend/src/app/pages/PurchasePage")).default;
  const renderPurchase = (transactionType: "billing" | "grn", typedSupplier: string) => {
    (globalThis as any).localStorage.clear();
    if (typedSupplier) {
      (globalThis as any).localStorage.setItem(
        `rjgoc_draft:default:anon:purchase.city_sales.${transactionType}.supplierSearch`,
        JSON.stringify(typedSupplier)
      );
    }
    const html = renderToStaticMarkup(
      React.createElement(PurchasePage, {
        products: [],
        suppliers: [
          { id: "s1", name: "MWI TRADERS", phone: "+9607771001" } as any,
          { id: "s2", name: "FRESH SUPPLIER", phone: "+9607771002" } as any,
          { id: "s3", name: "DUAL SUPPLIER", phone: "+9607771003" } as any,
          { id: "s4", name: "EMPTY SUPPLIER", phone: "+9607771004" } as any,
        ],
        customers: [],
        entries: purchaseEntries,
        activeCompanyId: "city_sales",
        transactionType,
        paymentType: "cash",
        setPaymentType: () => {},
        isInvoiceOpen: false,
        onAddEntry: async () => null,
        onAddSupplier: async () => null,
        viewMode: "new",
        setViewMode: () => {},
      })
    );
    (globalThis as any).localStorage.clear();
    return html;
  };

  // 1. Purchase Billing with NO supplier -> neither Pull PO nor Pull GRN shown
  const billEmpty = renderPurchase("billing", "");
  assert.equal(billEmpty.includes("PULL PURCHASE ORDER"), false);
  assert.equal(billEmpty.includes("PULL GRN (RECEIPT NOTE)"), false);

  // 2. Purchase Billing with MWI TRADERS (1 PO, 0 GRNs) -> ONLY Pull PO (1), NO Pull GRN
  const billMwi = renderPurchase("billing", "mwi traders");
  assert.ok(billMwi.includes("PULL PURCHASE ORDER"));
  assert.ok(billMwi.includes("-- Select PO (1) --"));
  assert.equal(billMwi.includes("PULL GRN (RECEIPT NOTE)"), false);

  // 3. Purchase Billing with FRESH SUPPLIER (0 POs, 1 GRN) -> ONLY Pull GRN (1), NO Pull PO
  const billFresh = renderPurchase("billing", "FRESH SUPPLIER");
  assert.equal(billFresh.includes("PULL PURCHASE ORDER"), false);
  assert.ok(billFresh.includes("PULL GRN (RECEIPT NOTE)"));
  assert.ok(billFresh.includes("-- Select GRN (1) --"));

  // 4. Purchase Billing with DUAL SUPPLIER (1 PO, 1 GRN) -> BOTH shown with (1) each
  const billDual = renderPurchase("billing", "DUAL SUPPLIER");
  assert.ok(billDual.includes("-- Select PO (1) --"));
  assert.ok(billDual.includes("-- Select GRN (1) --"));

  // 5. Purchase Billing with EMPTY SUPPLIER (0 POs, 0 GRNs) -> NEITHER shown
  const billNone = renderPurchase("billing", "EMPTY SUPPLIER");
  assert.equal(billNone.includes("PULL PURCHASE ORDER"), false);
  assert.equal(billNone.includes("PULL GRN (RECEIPT NOTE)"), false);

  // 6. Purchase GRN with NO supplier or FRESH SUPPLIER (0 POs) -> Pull PO hidden
  assert.equal(renderPurchase("grn", "").includes("PULL PURCHASE ORDER"), false);
  assert.equal(renderPurchase("grn", "FRESH SUPPLIER").includes("PULL PURCHASE ORDER"), false);

  // 7. Purchase GRN with MWI TRADERS (1 PO) -> ONLY Pull PO (1) shown, NO Pull GRN
  const grnMwi = renderPurchase("grn", "MWI TRADERS");
  assert.ok(grnMwi.includes("PULL PURCHASE ORDER"));
  assert.ok(grnMwi.includes("-- Select PO (1) --"));
  assert.equal(grnMwi.includes("PULL GRN (RECEIPT NOTE)"), false);
});
