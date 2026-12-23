import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Provide minimal browser globals for SSR render checks
(globalThis as any).React = React;
if (!(globalThis as any).window) {
  (globalThis as any).window = {
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    innerWidth: 1440,
    innerHeight: 900,
    location: { origin: "https://rjgoc.com", href: "https://rjgoc.com/", pathname: "/" },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {}, clear() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {}, clear() {} },
  };
}
if (!(globalThis as any).localStorage) {
  (globalThis as any).localStorage = (globalThis as any).window.localStorage;
}
if (!(globalThis as any).sessionStorage) {
  (globalThis as any).sessionStorage = (globalThis as any).window.sessionStorage;
}
if (!(globalThis as any).document) {
  (globalThis as any).document = {
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    documentElement: { classList: { add() {}, remove() {}, contains: () => false } },
    body: { style: {} },
  };
}

import SalesPage from "../../frontend/src/app/pages/SalesPage";
import PurchasePage from "../../frontend/src/app/pages/PurchasePage";
import ClosingStockPage from "../../frontend/src/app/pages/ClosingStockPage";
import MasterConsoleView from "../../frontend/src/app/pages/MasterConsoleView";
import VouchersPage from "../../frontend/src/app/pages/VouchersPage";
import ReportsPage from "../../frontend/src/app/pages/ReportsPage";
import DashboardPage from "../../frontend/src/app/pages/DashboardPage";
import InventoryPage from "../../frontend/src/app/pages/InventoryPage";
import LogisticsPage from "../../frontend/src/app/pages/LogisticsPage";
import GodownsPage from "../../frontend/src/app/pages/GodownsPage";
import PurchaseSpoilagePage from "../../frontend/src/app/pages/PurchaseSpoilagePage";
import CostingPage from "../../frontend/src/app/pages/CostingPage";
import CurrencyPage from "../../frontend/src/app/pages/CurrencyPage";
import ExpiryPage from "../../frontend/src/app/pages/ExpiryPage";
import OffersPage from "../../frontend/src/app/pages/OffersPage";
import BrsPage from "../../frontend/src/app/pages/BrsPage";
import CreditRecoveryPage from "../../frontend/src/app/pages/CreditRecoveryPage";
import AttendancePage from "../../frontend/src/app/pages/AttendancePage";
import SalarySheetPage from "../../frontend/src/app/pages/SalarySheetPage";

const sampleProducts: any[] = [
  {
    id: "prod_1",
    name: "NESCAFE-12X200G",
    category: "Food Stuff",
    unit: "BOTTLE",
    packingType: "12X200G",
    buyPrice: 120,
    sellPrice: 150,
    gstPercent: 8,
    godownStocks: { CGD: 24, CGU: 12 },
  },
];

const sampleCustomers: any[] = [
  { id: "cust_1", name: "Sample Customer", phone: "7771234", creditLimitDays: 30, creditLimitAmount: 50000 },
];

const sampleSuppliers: any[] = [
  { id: "supp_1", name: "Sample Supplier", phone: "7775678" },
];

const sampleEntries: any[] = [
  {
    id: "ent_1",
    invoiceNo: "INV-001",
    type: "sale",
    subType: "billing",
    paymentType: "cash",
    date: "2026-12-22",
    customerName: "Sample Customer",
    customerId: "cust_1",
    godown: "CGD",
    items: [
      {
        productId: "prod_1",
        productName: "NESCAFE-12X200G",
        quantity: 2,
        pricePerUnit: 150,
        gstPercent: 8,
        subTotal: 300,
        taxAmount: 24,
        grandTotal: 324,
        godown: "CGD",
      },
    ],
    subTotal: 300,
    tax: 24,
    grandTotal: 324,
  },
];

const noop = () => {};
const asyncNull = async () => null;
const asyncTrue = async () => true;

const salesModes: Array<{
  name: string;
  transactionType: "quotation" | "billing" | "delivery_note" | "credit_note" | "stock_transfer";
  paymentType: "cash" | "credit";
  viewMode: "new" | "history";
}> = [
  { name: "Sales Quotation (new)", transactionType: "quotation", paymentType: "cash", viewMode: "new" },
  { name: "Sales Quotation (history)", transactionType: "quotation", paymentType: "cash", viewMode: "history" },
  { name: "Sales Billing Cash (new)", transactionType: "billing", paymentType: "cash", viewMode: "new" },
  { name: "Sales Billing Credit (new)", transactionType: "billing", paymentType: "credit", viewMode: "new" },
  { name: "Sales Billing (history)", transactionType: "billing", paymentType: "cash", viewMode: "history" },
  { name: "Sales Delivery Note (new)", transactionType: "delivery_note", paymentType: "cash", viewMode: "new" },
  { name: "Sales Stock Transfer (new)", transactionType: "stock_transfer", paymentType: "cash", viewMode: "new" },
  { name: "Sales Credit Note (new)", transactionType: "credit_note", paymentType: "cash", viewMode: "new" },
];

for (const mode of salesModes) {
  test(`SalesPage renders cleanly: ${mode.name}`, () => {
    const html = renderToStaticMarkup(
      React.createElement(SalesPage, {
        products: sampleProducts,
        customers: sampleCustomers,
        suppliers: sampleSuppliers,
        entries: sampleEntries,
        activeCompanyId: "city_sales",
        transactionType: mode.transactionType,
        paymentType: mode.paymentType,
        setPaymentType: noop,
        isInvoiceOpen: false,
        onAddEntry: asyncNull,
        onUpdateEntry: asyncNull,
        onDeleteEntry: asyncTrue,
        onCancelQuotation: asyncTrue,
        onAddCustomer: asyncNull,
        setPage: noop,
        viewMode: mode.viewMode,
        setViewMode: noop,
      })
    );
    assert.ok(html.length > 200, `${mode.name} should render non-empty HTML`);
  });
}

const purchaseModes: Array<"billing" | "purchase_order" | "grn" | "debit_note"> = [
  "billing",
  "purchase_order",
  "grn",
  "debit_note",
];

for (const txType of purchaseModes) {
  test(`PurchasePage renders cleanly: ${txType}`, () => {
    const html = renderToStaticMarkup(
      React.createElement(PurchasePage as any, {
        products: sampleProducts,
        suppliers: sampleSuppliers,
        customers: sampleCustomers,
        entries: sampleEntries,
        activeCompanyId: "city_sales",
        transactionType: txType,
        paymentType: "cash",
        setPaymentType: noop,
        isInvoiceOpen: false,
        onAddEntry: asyncNull,
        onUpdateEntry: asyncNull,
        onDeleteEntry: asyncTrue,
        onAddSupplier: asyncNull,
        setPage: noop,
        viewMode: "new",
        setViewMode: noop,
      })
    );
    assert.ok(html.length > 200, `PurchasePage(${txType}) should render non-empty HTML`);
  });
}

const sampleAnalytics: any = {
  totalRevenue: 0,
  totalCost: 0,
  netProfit: 0,
  totalItems: 1,
  lowStockCount: 0,
  expiringSoonCount: 0,
  godownStats: [],
  categoryStats: [],
};

const otherPages: Array<[string, () => React.ReactElement]> = [
  ["DashboardPage", () => React.createElement(DashboardPage as any, { products: sampleProducts, entries: sampleEntries, customers: sampleCustomers, suppliers: sampleSuppliers, users: [], analytics: sampleAnalytics, onRefresh: noop, activeCompanyId: "city_sales", onSelectCompany: noop, setPage: noop })],
  ["InventoryPage", () => React.createElement(InventoryPage as any, { products: sampleProducts, entries: sampleEntries, onAddProduct: asyncNull, activeCompanyId: "city_sales", setPage: noop })],
  ["LogisticsPage", () => React.createElement(LogisticsPage as any, { products: sampleProducts, suppliers: sampleSuppliers, customers: sampleCustomers, entries: sampleEntries, activeCompanyId: "city_sales", onAddEntry: asyncNull, onUpdateEntry: asyncNull, onDeleteEntry: asyncTrue, onAddSupplier: asyncNull, isInvoiceOpen: false, paymentType: "cash", setPaymentType: noop, setPage: noop, viewMode: "new", setViewMode: noop })],
  ["GodownsPage", () => React.createElement(GodownsPage as any, { products: sampleProducts, analytics: sampleAnalytics, activeCompanyId: "city_sales" })],
  ["ClosingStockPage", () => React.createElement(ClosingStockPage as any, { products: sampleProducts, entries: sampleEntries, activeCompanyId: "city_sales", setPage: noop, onRefresh: noop })],
  ["MasterConsoleView(item)", () => React.createElement(MasterConsoleView as any, { activeCompanyId: "city_sales", page: "master-items", products: sampleProducts, customers: sampleCustomers, suppliers: sampleSuppliers, serverUsers: [], onAddProduct: asyncNull, onAddCustomer: asyncNull, onAddSupplier: asyncNull, onAddUser: asyncNull, onUpdateUser: asyncNull, onDeleteUser: asyncTrue, onDeleteProduct: asyncTrue, onDeleteCustomer: asyncTrue, onDeleteSupplier: asyncTrue, onUpdateCustomer: asyncNull, onUpdateSupplier: asyncNull, onUpdateProduct: asyncNull })],
  ["MasterConsoleView(customer)", () => React.createElement(MasterConsoleView as any, { activeCompanyId: "city_sales", page: "master-customers", products: sampleProducts, customers: sampleCustomers, suppliers: sampleSuppliers, serverUsers: [], onAddProduct: asyncNull, onAddCustomer: asyncNull, onAddSupplier: asyncNull, onAddUser: asyncNull, onUpdateUser: asyncNull, onDeleteUser: asyncTrue, onDeleteProduct: asyncTrue, onDeleteCustomer: asyncTrue, onDeleteSupplier: asyncTrue, onUpdateCustomer: asyncNull, onUpdateSupplier: asyncNull, onUpdateProduct: asyncNull })],
  ["VouchersPage", () => React.createElement(VouchersPage as any, { vouchers: [], entries: sampleEntries, currentPage: "vouchers-payment", setPage: noop, customers: sampleCustomers, suppliers: sampleSuppliers, onRefresh: noop, onUpdateEntry: noop, activeCompanyId: "city_sales" })],
  ["ReportsPage(pl)", () => React.createElement(ReportsPage as any, { entries: sampleEntries, products: sampleProducts, customers: sampleCustomers, suppliers: sampleSuppliers, vouchers: [], spoilages: [], analytics: sampleAnalytics, currentPage: "reports-pl", setPage: noop, activeCompanyId: "city_sales" })],
  ["ReportsPage(day-end)", () => React.createElement(ReportsPage as any, { entries: sampleEntries, products: sampleProducts, customers: sampleCustomers, suppliers: sampleSuppliers, vouchers: [], spoilages: [], analytics: sampleAnalytics, currentPage: "reports-day-end", setPage: noop, activeCompanyId: "city_sales" })],
  ["PurchaseSpoilagePage", () => React.createElement(PurchaseSpoilagePage as any, { products: sampleProducts, spoilages: [], onAddSpoilage: asyncNull, onRefresh: noop, activeCompanyId: "city_sales", viewMode: "new", setViewMode: noop })],
  ["CostingPage", () => React.createElement(CostingPage as any, { products: sampleProducts, entries: sampleEntries, suppliers: sampleSuppliers, currentPage: "costing-inward", setPage: noop, onRefresh: noop })],
  ["CurrencyPage", () => React.createElement(CurrencyPage as any, { products: sampleProducts, entries: sampleEntries })],
  ["ExpiryPage", () => React.createElement(ExpiryPage as any, { products: sampleProducts, entries: sampleEntries, activeCompanyId: "city_sales", onRefresh: noop, onLoadClearancePromo: noop })],
  ["OffersPage", () => React.createElement(OffersPage as any, { products: sampleProducts, entries: sampleEntries, activeCompanyId: "city_sales", onRefresh: noop })],
  ["BrsPage", () => React.createElement(BrsPage as any, { entries: sampleEntries, vouchers: [], activeCompanyId: "city_sales", setPage: noop, setActiveEditRecord: noop })],
  ["CreditRecoveryPage", () => React.createElement(CreditRecoveryPage as any, { entries: sampleEntries, customers: sampleCustomers, activeCompanyId: "city_sales", onViewInvoice: noop, onCreditPayment: noop })],
  ["AttendancePage", () => React.createElement(AttendancePage as any, { activeCompanyId: "city_sales" })],
  ["SalarySheetPage", () => React.createElement(SalarySheetPage as any, { onRefresh: noop, activeCompanyId: "city_sales" })],
];

for (const [label, renderFn] of otherPages) {
  test(`Workspace page renders cleanly: ${label}`, () => {
    const html = renderToStaticMarkup(renderFn());
    assert.ok(html.length > 50, `${label} should render cleanly`);
  });
}
