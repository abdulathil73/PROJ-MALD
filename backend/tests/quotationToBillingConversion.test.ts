import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  buildConvertedQuotationNote,
  buildSalesFormHydrationFromRecord,
  resolveFreshDeliveryNoteForConversion,
  resolveFreshQuotationForConversion,
} from "../../frontend/src/app/utils/salesConversionUtils";
import {
  consumeRecoveryState,
  resetBuildUpdateStateForTests,
  setRecoveryNavigationContext,
  triggerChunkRecoveryReload,
} from "../../frontend/src/app/utils/chunkRecovery";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

const sampleProducts: any[] = [
  {
    id: "p_oil",
    name: "COOKING OIL-18LTR",
    category: "Oil",
    unit: "can",
    packingType: "1CAN",
    buyPrice: 600,
    sellPrice: 700,
    gstPercent: 0,
    stock: 20,
    godownStocks: { CGD: 20 },
  },
  {
    id: "p_lime",
    name: "LIME MATE-24X200ML-EDIN",
    category: "Beverages",
    unit: "case",
    packingType: "24BOT-CASE",
    buyPrice: 280,
    sellPrice: 333.33,
    gstPercent: 8,
    stock: 15,
    godownStocks: { CSU: 15 },
  },
];

const sampleCustomers: any[] = [
  {
    id: "c_cafe",
    name: "L L CAFE (ABUDULAA SHAHEED)",
    address: "Male, Maldives",
    phone: "+9607776831",
    viberNumber: "+9607776831",
    gstNo: "1024378GST501",
    creditLimitDays: 30,
    creditLimitAmount: 50000,
  },
];

test("Edited Sales Quotation converted to Sales Billing fills ALL data automatically (items, customer, viber, staff, tier, discount, payment, reference, pulled quotation)", () => {
  const editedQuotation: any = {
    id: "entry_qtn_01",
    invoiceNo: "QTN01",
    type: "out",
    subType: "quotation",
    date: "2027-01-01",
    dueDate: "2027-01-31",
    partner: "L L CAFE (ABUDULAA SHAHEED)",
    partnerPhone: "+9607776831",
    partnerViberNumber: "+9607776831",
    salesPerson: "IQBAL MOHAMED YOUSUF",
    paymentType: "credit",
    priceTier: "restaurant",
    discountVal: "5%",
    discountType: "percent",
    note: "LPO-9988 / Morning Boat",
    holdStock: true,
    items: [
      {
        productId: "p_oil",
        productName: "COOKING OIL-18LTR",
        godown: "CGD",
        quantity: 6,
        pricePerUnit: 660,
        packingType: "1CAN",
        gstPercent: 0,
        expiryDate: "2027-12-29",
        subTotal: 3960,
        grandTotal: 3960,
      },
      {
        productId: "p_lime",
        productName: "LIME MATE-24X200ML-EDIN",
        godown: "CSU",
        quantity: 2,
        pricePerUnit: 308,
        packingType: "24BOT-CASE",
        gstPercent: 8,
        expiryDate: "2028-07-31",
        subTotal: 616,
        grandTotal: 665.28,
      },
    ],
    subTotal: 4576,
    grandTotal: 4394.02,
  };

  const handoff = resolveFreshQuotationForConversion(editedQuotation, [editedQuotation]);
  assert.equal(handoff.__targetTransactionType, "billing");

  // Sales Quotation page must NOT steal or consume a handoff targeted at Sales Billing
  const ignoredOnQuotationPage = buildSalesFormHydrationFromRecord({
    record: handoff,
    transactionType: "quotation",
    products: sampleProducts,
    customers: sampleCustomers,
    companyGodownsList: ["CGD", "CGP", "CGU", "CSD", "CSU"],
    todayIso: "2027-01-02",
  });
  assert.equal(ignoredOnQuotationPage.shouldApply, false);

  // Sales Billing page consumes it and populates every single field
  const hydrated = buildSalesFormHydrationFromRecord({
    record: handoff,
    transactionType: "billing",
    products: sampleProducts,
    customers: sampleCustomers,
    companyGodownsList: ["CGD", "CGP", "CGU", "CSD", "CSU"],
    todayIso: "2027-01-02",
  });

  assert.equal(hydrated.shouldApply, true);
  assert.equal(hydrated.isConversion, true);
  assert.equal(hydrated.selectedCustomerId, "c_cafe");
  assert.equal(hydrated.customerSearch, "L L CAFE (ABUDULAA SHAHEED)");
  assert.equal(hydrated.customerViberNumber, "+9607776831");
  assert.equal(hydrated.salesPerson, "IQBAL MOHAMED YOUSUF");
  assert.equal(hydrated.salesPriceTier, "restaurant");
  assert.equal(hydrated.discountVal, "5%");
  assert.equal(hydrated.discountType, "percent");
  assert.equal(hydrated.paymentType, "credit");
  assert.equal(hydrated.date, "2027-01-02");
  assert.equal(hydrated.dueDate, "2027-01-31");
  assert.equal(hydrated.editingEntryId, "");
  assert.equal(hydrated.editingInvoiceNo, "");
  assert.equal(hydrated.selectedPullQuotationId, "entry_qtn_01");
  assert.equal(hydrated.note, "Converted from Quotation #QTN01 | LPO-9988 / Morning Boat");
  assert.equal(hydrated.cartItems.length, 2);
  assert.equal(hydrated.cartItems[0].quantity, 6);
  assert.equal(hydrated.cartItems[0].pricePerUnit, 660);
  assert.equal(hydrated.cartItems[0].gstPercent, 0);
  assert.equal(hydrated.cartItems[0].godown, "CGD");
  assert.equal(hydrated.cartItems[0].unit, "can");
  assert.equal(hydrated.cartItems[1].quantity, 2);
  assert.equal(hydrated.cartItems[1].godown, "CSU");
  assert.equal(hydrated.cartItems[1].gstPercent, 8);
});

test("Walk-in / unmatched customer quotation clears stale selectedCustomerId and preserves Card/Transfer split payment", () => {
  const walkinQuotation: any = {
    id: "entry_qtn_02",
    invoiceNo: "QTN02",
    type: "out",
    subType: "quotation",
    date: "2027-01-02",
    partner: "WALK-IN RESORT BUYER",
    partnerPhone: "+9607001122",
    paymentType: "transfer",
    payments: [{ method: "transfer", amount: 700 }],
    note: "Sales Quotation",
    items: [
      {
        productId: "p_oil",
        godown: "CGD",
        quantity: 1,
        pricePerUnit: 700,
        gstPercent: 0,
        subTotal: 700,
        grandTotal: 700,
      },
    ],
    grandTotal: 700,
  };

  const handoff = resolveFreshQuotationForConversion(walkinQuotation, []);
  const hydrated = buildSalesFormHydrationFromRecord({
    record: handoff,
    transactionType: "billing",
    products: sampleProducts,
    customers: sampleCustomers,
    companyGodownsList: ["CGD", "CGP"],
    todayIso: "2027-01-02",
  });

  assert.equal(hydrated.shouldApply, true);
  assert.equal(hydrated.selectedCustomerId, "", "Must clear stale selectedCustomerId for walk-in customer");
  assert.equal(hydrated.customerSearch, "WALK-IN RESORT BUYER");
  assert.equal(hydrated.customerViberNumber, "+9607001122");
  assert.equal(hydrated.paymentType, "cash");
  assert.equal(hydrated.splitInputs?.transfer, "700.00");
  assert.equal(hydrated.note, "Converted from Quotation #QTN02");
  assert.equal(buildConvertedQuotationNote("QTN02", "Sales Quotation (Stock Held)"), "Converted from Quotation #QTN02");
});

test("Pending Quotation-to-Billing conversion survives an automatic chunk-update reload without losing quotation data", () => {
  resetBuildUpdateStateForTests();
  const storage = createMemoryStorage();
  const now = 1_760_000_000_000;

  const qtnPayload = resolveFreshQuotationForConversion(
    {
      id: "entry_qtn_reload",
      invoiceNo: "QTN09",
      type: "out",
      subType: "quotation",
      date: "2027-01-02",
      partner: "L L CAFE (ABUDULAA SHAHEED)",
      salesPerson: "SUJITH",
      paymentType: "cash",
      items: [
        {
          productId: "p_oil",
          godown: "CGD",
          quantity: 4,
          pricePerUnit: 700,
          gstPercent: 0,
          subTotal: 2800,
          grandTotal: 2800,
        },
      ],
      grandTotal: 2800,
    } as any,
    []
  );

  setRecoveryNavigationContext({
    page: "sales-billing",
    appState: "main",
    pendingEditRecord: qtnPayload,
  });

  let reloadUrl = "";
  const reloaded = triggerChunkRecoveryReload({
    targetPage: "sales-billing",
    pendingEditRecord: qtnPayload,
    now,
    storage,
    currentHref: "https://rjgoc.com/",
    navigate: (u) => {
      reloadUrl = u;
    },
  });

  assert.equal(reloaded, true);
  assert.ok(reloadUrl.includes("__app_reload="));

  const restored = consumeRecoveryState(storage, now + 1_000);
  assert.ok(restored);
  assert.equal(restored?.page, "sales-billing");
  assert.equal(restored?.appState, "main");
  const restoredRecord: any = restored?.pendingEditRecord;
  assert.equal(restoredRecord?.invoiceNo, "QTN09");
  assert.equal(restoredRecord?.__targetTransactionType, "billing");
  assert.equal(restoredRecord?.items?.length, 1);
  assert.equal(restoredRecord?.items?.[0]?.quantity, 4);
});

test("App.tsx and SalesPage.tsx wire fresh quotation & delivery note conversion safely with timer cleanup", () => {
  const appSrc = fs.readFileSync(path.resolve("frontend/src/app/App.tsx"), "utf8");
  assert.equal(
    appSrc.includes("resolveFreshQuotationForConversion(qtn, entries)"),
    true,
    "App.tsx onConvertQuotationToBill must pass fresh resolved quotation"
  );
  assert.equal(
    appSrc.includes("resolveFreshDeliveryNoteForConversion(dNote, entries)"),
    true,
    "App.tsx onConvertDeliveryNoteToBill must pass fresh resolved delivery note"
  );
  assert.equal(
    appSrc.includes("pendingEditRecord: activeEditRecordRef.current"),
    true,
    "App.tsx setPage must preserve pendingEditRecord across build-update reloads"
  );
  assert.equal(
    appSrc.includes("initialRecoveryRef.current?.pendingEditRecord"),
    true,
    "App.tsx must restore pendingEditRecord after build-update reload"
  );

  const salesSrc = fs.readFileSync(path.resolve("frontend/src/app/pages/SalesPage.tsx"), "utf8");
  assert.equal(
    salesSrc.includes("buildSalesFormHydrationFromRecord("),
    true,
    "SalesPage must hydrate activeEditRecord via buildSalesFormHydrationFromRecord"
  );
  assert.equal(
    salesSrc.includes("return () => clearTimeout(clearTimer);"),
    true,
    "SalesPage must clean up the activeEditRecord clear timeout on unmount/re-run"
  );

  const dnHandoff = resolveFreshDeliveryNoteForConversion(
    {
      id: "entry_dn_1",
      invoiceNo: "DN01",
      type: "out",
      subType: "delivery_note",
      date: "2027-01-02",
      partner: "L L CAFE (ABUDULAA SHAHEED)",
      items: [{ productId: "p_oil", godown: "CGD", quantity: 3, pricePerUnit: 700, gstPercent: 0, subTotal: 2100, grandTotal: 2100 }],
    } as any,
    []
  );
  assert.equal(dnHandoff.__targetTransactionType, "billing");
});
