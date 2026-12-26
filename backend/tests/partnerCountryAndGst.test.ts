import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  combineAddressWithCountry,
  DEFAULT_PARTNER_COUNTRY,
  findDuplicateGstMatches,
  formatDuplicateGstWarningMessage,
  normalizeGstForDuplicateCheck,
  normalizePartnerCountry,
} from "../../frontend/src/app/utils/partnerGstUtils";
import { DuplicateGstWarningBanner } from "../../frontend/src/app/components/DuplicateGstWarningBanner";
import { buildBlankDigitalFormHtml } from "../../frontend/src/app/utils/masterFormUtils";
import { PRECONFIGURED_COMPANIES } from "../../frontend/src/app/utils/appUtils";
import { PGlite } from "@electric-sql/pglite";
import {
  CUSTOMER_KNOWN_KEYS,
  pickExtra,
  rowToCustomer,
  rowToSupplier,
  SUPPLIER_KNOWN_KEYS,
} from "../db/mappers.js";

test("Country defaults to Maldives for blank/empty values and preserves explicit countries", () => {
  assert.equal(DEFAULT_PARTNER_COUNTRY, "Maldives");
  assert.equal(normalizePartnerCountry(""), "Maldives");
  assert.equal(normalizePartnerCountry("   "), "Maldives");
  assert.equal(normalizePartnerCountry(undefined), "Maldives");
  assert.equal(normalizePartnerCountry("India"), "India");
  assert.equal(normalizePartnerCountry(" Sri Lanka "), "Sri Lanka");

  assert.equal(
    combineAddressWithCountry(["M. Moosum Bahaaru", "Malé"], "Maldives"),
    "M. Moosum Bahaaru, Malé, Maldives"
  );
  // Avoids duplicating Maldives if already entered in an address line
  assert.equal(
    combineAddressWithCountry(["M. Moosum Bahaaru", "Malé, Maldives"], "Maldives"),
    "M. Moosum Bahaaru, Malé, Maldives"
  );
  assert.equal(combineAddressWithCountry(["", "   "], "Maldives"), "");
});

test("findDuplicateGstMatches detects duplicate GSTs across customers & suppliers with full details and ignores URP/N/A", () => {
  assert.equal(normalizeGstForDuplicateCheck(""), "");
  assert.equal(normalizeGstForDuplicateCheck("URP"), "");
  assert.equal(normalizeGstForDuplicateCheck("n/a"), "");
  assert.equal(normalizeGstForDuplicateCheck(" 1142902gst501 "), "1142902GST501");

  const customers = [
    {
      id: "c1",
      name: "CITY CAFE",
      gstNo: "1142902GST501",
      phone: "+960 7771111",
      email: "cafe@city.mv",
      address: "Majeedhee Magu, Malé, Maldives",
      country: "Maldives",
    },
    {
      id: "c2",
      name: "WALKIN STORE",
      gstNo: "URP",
      phone: "N/A",
      address: "N/A",
    },
  ];
  const suppliers = [
    {
      id: "s1",
      name: "CITY WHOLESALE SUPPLIER",
      gstNo: "1142902gst501",
      phone: "+960 7772222",
      email: "supply@city.mv",
      address: "Chaandhanee Magu, Malé, Maldives",
      country: "Maldives",
    },
  ];

  // URP and blank never trigger warnings
  assert.deepEqual(findDuplicateGstMatches({ gstNo: "URP", customers, suppliers }), []);
  assert.deepEqual(findDuplicateGstMatches({ gstNo: "N/A", customers, suppliers }), []);

  // Creating a new account matches both existing Customer and Supplier sharing the GST
  const matches = findDuplicateGstMatches({
    gstNo: "1142902GST501",
    customers,
    suppliers,
  });
  assert.equal(matches.length, 2);
  assert.equal(matches[0].role, "Customer");
  assert.equal(matches[0].name, "CITY CAFE");
  assert.equal(matches[0].phone, "+960 7771111");
  assert.equal(matches[1].role, "Supplier");
  assert.equal(matches[1].name, "CITY WHOLESALE SUPPLIER");

  // Editing c1 excludes c1 itself but still surfaces s1
  const editMatches = findDuplicateGstMatches({
    gstNo: "1142902GST501",
    customers,
    suppliers,
    excludeId: "c1",
    excludeRole: "Customer",
  });
  assert.equal(editMatches.length, 1);
  assert.equal(editMatches[0].id, "s1");

  // Warning message includes GST, roles, names, phones, addresses, and notes saving is allowed
  const msg = formatDuplicateGstWarningMessage("1142902GST501", matches);
  assert.match(msg, /1142902GST501/);
  assert.match(msg, /Customer "CITY CAFE"/);
  assert.match(msg, /\+960 7771111/);
  assert.match(msg, /Supplier "CITY WHOLESALE SUPPLIER"/);
  assert.match(msg, /allowed/i);

  // Banner SSR renders full warning details cleanly
  const bannerHtml = renderToStaticMarkup(
    React.createElement(DuplicateGstWarningBanner, { gstNo: "1142902GST501", matches })
  );
  assert.match(bannerHtml, /Duplicate GST/);
  assert.match(bannerHtml, /CITY CAFE/);
  assert.match(bannerHtml, /CITY WHOLESALE SUPPLIER/);
  assert.match(bannerHtml, /\+960 7771111/);
  assert.match(bannerHtml, /saving is allowed/i);
});

test("Blank digital registration forms default COUNTRY to MALDIVES for both Customer and Supplier", () => {
  const company = PRECONFIGURED_COMPANIES[0];
  const customerHtml = buildBlankDigitalFormHtml("customer", company, "cash");
  const supplierHtml = buildBlankDigitalFormHtml("supplier", company);

  assert.match(customerHtml, /data-field="country"[^>]*value="MALDIVES"/i);
  assert.match(supplierHtml, /data-field="country"[^>]*value="MALDIVES"/i);
});

test("PostgreSQL schema allows multiple customers and suppliers with the same GST number and persists Maldives country", async () => {
  const db = new PGlite();
  try {
    const schemaSql = fs.readFileSync(path.join(process.cwd(), "backend/db/schema.sql"), "utf8");
    await db.exec(schemaSql);

    const sharedGst = "1142902GST501";
    const c1 = {
      id: "c_dup_1",
      name: "CITY CAFE OUTLET 1",
      address: "Henveiru, Malé, Maldives",
      country: "Maldives",
      phone: "+960 7771111",
      gstNo: sharedGst,
      email: "outlet1@city.mv",
      creditLimitDays: 30,
      creditLimitAmount: 50000,
    };
    const c2 = {
      id: "c_dup_2",
      name: "CITY CAFE OUTLET 2",
      address: "Maafannu, Malé, Maldives",
      country: "Maldives",
      phone: "+960 7772222",
      gstNo: sharedGst,
      email: "outlet2@city.mv",
      creditLimitDays: 15,
      creditLimitAmount: 25000,
    };

    for (const c of [c1, c2]) {
      await db.query(
        `INSERT INTO customers (id, name, address, phone, gst_no, email, credit_limit_days, credit_limit_amount, extra)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          c.id,
          c.name,
          c.address,
          c.phone,
          c.gstNo,
          c.email,
          c.creditLimitDays,
          c.creditLimitAmount,
          JSON.stringify(pickExtra(c, CUSTOMER_KNOWN_KEYS)),
        ]
      );
    }

    const s1 = {
      id: "s_dup_1",
      name: "GROUP SUPPLIER DIVISION A",
      address: "Hulhumalé, Maldives",
      country: "Maldives",
      phone: "+960 7773333",
      gstNo: sharedGst,
      email: "diva@group.mv",
    };
    const s2 = {
      id: "s_dup_2",
      name: "GROUP SUPPLIER DIVISION B",
      address: "Galolhu, Malé, Maldives",
      country: "Maldives",
      phone: "+960 7774444",
      gstNo: sharedGst,
      email: "divb@group.mv",
    };

    for (const s of [s1, s2]) {
      await db.query(
        `INSERT INTO suppliers (id, name, address, phone, gst_no, email, extra)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          s.id,
          s.name,
          s.address,
          s.phone,
          s.gstNo,
          s.email,
          JSON.stringify(pickExtra(s, SUPPLIER_KNOWN_KEYS)),
        ]
      );
    }

    const custRows = (await db.query(`SELECT * FROM customers WHERE gst_no = $1`, [sharedGst])).rows.map(rowToCustomer);
    const suppRows = (await db.query(`SELECT * FROM suppliers WHERE gst_no = $1`, [sharedGst])).rows.map(rowToSupplier);

    assert.equal(custRows.length, 2);
    assert.equal(suppRows.length, 2);
    assert.equal(custRows[0].country, "Maldives");
    assert.equal(custRows[1].country, "Maldives");
    assert.equal(suppRows[0].country, "Maldives");
    assert.equal(suppRows[1].country, "Maldives");
  } finally {
    await db.close();
  }
});

test("App, AddPartnerModal, MasterConsoleView, and MasterFormUploadModal allow duplicate GST with warnings and default Maldives country", () => {
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, "frontend/src/app/App.tsx"), "utf8");
  const modalSrc = fs.readFileSync(path.join(root, "frontend/src/app/components/AddPartnerModal.tsx"), "utf8");
  const masterSrc = fs.readFileSync(path.join(root, "frontend/src/app/pages/MasterConsoleView.tsx"), "utf8");
  const uploadSrc = fs.readFileSync(path.join(root, "frontend/src/app/components/MasterFormUploadModal.tsx"), "utf8");

  // App.tsx no longer hard-blocks duplicate GST with toast.error
  assert.doesNotMatch(appSrc, /toast\.error\(`❌ Duplicate Entry:.*GST Number/);
  // App.tsx warns with detailed matches while allowing save
  assert.match(appSrc, /toast\.warning\(formatDuplicateGstWarningMessage\(/);

  // All creation forms default country to Maldives and render DuplicateGstWarningBanner
  for (const [label, src] of [
    ["AddPartnerModal", modalSrc],
    ["MasterConsoleView", masterSrc],
    ["MasterFormUploadModal", uploadSrc],
  ] as const) {
    assert.match(src, /DEFAULT_PARTNER_COUNTRY/, `${label} should use DEFAULT_PARTNER_COUNTRY`);
    assert.match(src, /DuplicateGstWarningBanner/, `${label} should render DuplicateGstWarningBanner`);
  }
});
