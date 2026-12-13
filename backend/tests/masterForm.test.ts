import test from "node:test";
import assert from "node:assert/strict";
import express from "express";

// Ensure deterministic offline fallback testing without external Gemini API calls.
process.env.GEMINI_API_KEY = "";
process.env.GOOGLE_API_KEY = "";

const {
  buildBlankDigitalFormHtml,
  detectDigitalFormType,
  parseDigitalFormFile,
  parseCsvMasterForm,
  matchRegisteredCustomer,
} = await import("../../frontend/src/app/utils/masterFormUtils.ts");

const { default: masterFormRouter } = await import("../routes/masterForm.routes.ts");

const sampleCompany = {
  id: "city_sales",
  name: "City Sales Pvt Ltd",
  code: "CSPL",
  godownCount: 2,
  godowns: ["CGD"],
  address: "Male, Maldives",
  phone: "+960 333 1111",
  gstNo: "1050000GST501",
  themeHex: "#108056",
};

test("Customer Registration Form has NO credit inputs or cash/credit split", () => {
  const html = buildBlankDigitalFormHtml("customer", sampleCompany);
  assert.match(html, /Customer Registration Form/);
  assert.match(html, /id="field_name"/);
  assert.match(html, /id="field_phone"/);
  assert.match(html, /id="field_email"/);
  assert.match(html, /id="field_address"/);
  assert.match(html, /id="field_gstNo"/);
  assert.doesNotMatch(html, /field_creditLimitDays/);
  assert.doesNotMatch(html, /field_creditLimitAmount/);
  assert.doesNotMatch(html, /name="accountType"/);
  assert.doesNotMatch(html, /Cash \/ Non-Credit/i);
});

test("Credit Claim Form contains registered customer verification & credit inputs", () => {
  const html = buildBlankDigitalFormHtml("credit_claim", sampleCompany);
  assert.match(html, /Credit Claim Form/);
  assert.match(html, /Registered Customers Only/);
  assert.match(html, /id="field_name"/);
  assert.match(html, /id="field_phone"/);
  assert.match(html, /id="field_email"/);
  assert.match(html, /id="field_gstNo"/);
  assert.match(html, /id="field_creditLimitDays"/);
  assert.match(html, /id="field_creditLimitAmount"/);
  assert.match(html, /id="field_authorizedPerson"/);
  assert.match(html, /id="field_notes"/);
  assert.match(html, /var FORM_TYPE = "credit_claim"/);
});

test("Digital form parsing & type detection work for customer and credit_claim", () => {
  const filledCustomer = JSON.stringify({
    schema: "rjgoc-master-form-v1",
    formType: "customer",
    data: {
      name: "Ocean Breeze Traders",
      phone: "+960 777 1234",
      email: "accounts@oceanbreeze.mv",
      address: "Orchid Magu, Male",
      gstNo: "1098765GST501",
      creditLimitDays: 30,
      creditLimitAmount: 50000,
    },
  });
  assert.equal(detectDigitalFormType(filledCustomer), "customer");
  const parsedCust = parseDigitalFormFile("customer", filledCustomer);
  assert.deepEqual(parsedCust, {
    name: "Ocean Breeze Traders",
    phone: "+960 777 1234",
    email: "accounts@oceanbreeze.mv",
    address: "Orchid Magu, Male",
    gstNo: "1098765GST501",
  });

  const filledClaimHtml = `<!DOCTYPE html><html><body><script type="application/json" id="rjgoc-master-form-data">${JSON.stringify({
    schema: "rjgoc-master-form-v1",
    formType: "credit_claim",
    data: {
      name: "Ocean Breeze Traders",
      phone: "+960 777 1234",
      email: "accounts@oceanbreeze.mv",
      gstNo: "1098765GST501",
      creditLimitDays: 30,
      creditLimitAmount: 75000,
      authorizedPerson: "Ahmed Rasheed",
      notes: "Monthly wholesale spice supply",
    },
  })}</script></body></html>`;

  assert.equal(detectDigitalFormType(filledClaimHtml), "credit_claim");
  const parsedClaim = parseDigitalFormFile("credit_claim", filledClaimHtml);
  assert.deepEqual(parsedClaim, {
    name: "Ocean Breeze Traders",
    phone: "+960 777 1234",
    email: "accounts@oceanbreeze.mv",
    gstNo: "1098765GST501",
    creditLimitDays: 30,
    creditLimitAmount: 75000,
    authorizedPerson: "Ahmed Rasheed",
    notes: "Monthly wholesale spice supply",
  });

  // Wrong form type throws
  assert.throws(() => parseDigitalFormFile("supplier", filledClaimHtml), /Wrong form type/);
});

test("CSV parsing separates customer registration and credit_claim cleanly", () => {
  const custCsv = `Company / Customer Name,Phone / Mobile,Email Address,Full Address,GST / TIN No\nIsland Mart,+960 700 1122,info@islandmart.mv,Hulhumale,1011223GST501`;
  const c = parseCsvMasterForm("customer", custCsv);
  assert.equal(c.name, "Island Mart");
  assert.equal("creditLimitDays" in c, false);
  assert.equal("creditLimitAmount" in c, false);

  const claimCsv = `Registered Customer Name,Phone,Requested Credit Limit Days,Requested Credit Limit Amount,Authorized Person\nIsland Mart,+960 700 1122,45,60000,Hassan Ali`;
  const cl = parseCsvMasterForm("credit_claim", claimCsv);
  assert.equal(cl.name, "Island Mart");
  assert.equal(cl.creditLimitDays, 45);
  assert.equal(cl.creditLimitAmount, 60000);
  assert.equal(cl.authorizedPerson, "Hassan Ali");
});

test("matchRegisteredCustomer verifies registered accounts and rejects unknown accounts", () => {
  const registered = [
    { id: "c1", name: "Ocean Breeze Traders", phone: "+960 777-1234", email: "info@ocean.mv", gstNo: "1098765GST501", creditLimitDays: 0, creditLimitAmount: 0 },
    { id: "c2", name: "Coral Mart Pvt Ltd", phone: "7998877", email: "sales@coral.mv", gstNo: "URP", creditLimitDays: 15, creditLimitAmount: 20000 },
  ];

  // Exact name
  const m1 = matchRegisteredCustomer(registered, { name: "  ocean breeze traders " });
  assert.equal(m1.customer?.id, "c1");
  assert.match(m1.matchReason, /Name/);

  // GST fallback when name has typo
  const m2 = matchRegisteredCustomer(registered, { name: "Ocean Breze", gstNo: "1098765GST501" });
  assert.equal(m2.customer?.id, "c1");
  assert.match(m2.matchReason, /GST/);

  // Phone fallback
  const m3 = matchRegisteredCustomer(registered, { name: "Unknown Spelling", phone: "+960 799 8877" });
  assert.equal(m3.customer?.id, "c2");
  assert.match(m3.matchReason, /Phone/);

  // Unregistered customer returns null
  const m4 = matchRegisteredCustomer(registered, { name: "Brand New Unregistered Co", phone: "+960 911 2233", email: "new@co.mv", gstNo: "9999999GST501" });
  assert.equal(m4.customer, null);
});

test("Backend /api/ai/master-form/parse handles customer and credit_claim", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/ai/master-form", masterFormRouter);
  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  try {
    // 1. Customer registration fallback parse (no credit fields)
    const r1 = await fetch(`http://127.0.0.1:${port}/api/ai/master-form/parse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        formType: "customer",
        textContent: "Company / Customer Name: Sunrise Foods\nPhone: +960 777 8899\nEmail: hi@sunrise.mv\nAddress: Male\nGST No: 1055555GST501",
      }),
    });
    assert.equal(r1.status, 200);
    const j1: any = await r1.json();
    assert.equal(j1.ok, true);
    assert.equal(j1.data.name, "Sunrise Foods");
    assert.equal("creditLimitDays" in j1.data, false);
    assert.equal("creditLimitAmount" in j1.data, false);

    // 2. Credit claim parse
    const r2 = await fetch(`http://127.0.0.1:${port}/api/ai/master-form/parse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        formType: "credit_claim",
        textContent:
          "Registered Customer Name: Sunrise Foods\nRegistered Phone: +960 777 8899\nRequested Credit Limit Days: 30\nRequested Credit Limit Amount: 85000\nAuthorized Applicant: Ibrahim\nRemarks: Regular weekly orders",
      }),
    });
    assert.equal(r2.status, 200);
    const j2: any = await r2.json();
    assert.equal(j2.ok, true);
    assert.equal(j2.data.name, "Sunrise Foods");
    assert.equal(j2.data.creditLimitDays, 30);
    assert.equal(j2.data.creditLimitAmount, 85000);
    assert.equal(j2.data.authorizedPerson, "Ibrahim");

    // 3. Invalid formType returns 400
    const r3 = await fetch(`http://127.0.0.1:${port}/api/ai/master-form/parse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ formType: "invalid_type", textContent: "abc" }),
    });
    assert.equal(r3.status, 400);
  } finally {
    server.close();
  }
});
