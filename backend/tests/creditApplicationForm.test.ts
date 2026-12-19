import test from "node:test";
import assert from "node:assert/strict";
import express from "express";

process.env.GEMINI_API_KEY = "";
process.env.GOOGLE_API_KEY = "";

const { PRECONFIGURED_COMPANIES } = await import("../../frontend/src/app/utils/appUtils.ts");
const {
  buildCreditApplicationHtml,
  buildCreditApplicationPdfDoc,
  getCreditApplicationTerms,
  resolveCreditFormCompanyProfile,
} = await import("../../frontend/src/app/utils/creditApplicationForm.ts");
const {
  buildBlankDigitalFormHtml,
  parseCsvMasterForm,
  parseDigitalFormFile,
} = await import("../../frontend/src/app/utils/masterFormUtils.ts");
const { default: masterFormRouter } = await import("../routes/masterForm.routes.ts");

test("Credit Application HTML generates complete 3-page form branded for all 4 companies with zero cross-company leaks", () => {
  assert.equal(PRECONFIGURED_COMPANIES.length, 4);

  for (const company of PRECONFIGURED_COMPANIES) {
    const profile = resolveCreditFormCompanyProfile(company);
    const html = buildCreditApplicationHtml(company);

    // Core structure matching all 3 pages of the F&B reference PDF
    assert.match(html, /Credit Application Form \/ Credit Term Agreement/);
    assert.match(html, /data-page="1"/);
    assert.match(html, /data-page="2"/);
    assert.match(html, /data-page="3"/);

    // Every section from the reference PDF
    assert.match(html, /GENERAL INFORMATION/);
    assert.match(html, /Applicant\/Company&rsquo;s Name:/);
    assert.match(html, /Registration Number:/);
    assert.match(html, /Date Established:/);
    assert.match(html, /Registered Address:/);
    assert.match(html, /Business Address:/);
    assert.match(html, /Billing Address, if different from above:/);
    assert.match(html, /Limited Liability Company/);
    assert.match(html, /Partnership/);
    assert.match(html, /Sole Proprietorship/);
    assert.match(html, /Directors or Proprietors Details:/);
    assert.match(html, /id="field_director4Name"/);
    assert.match(html, /BANK REFERENCE/);
    assert.match(html, /id="field_bankAccountNumber"/);
    assert.match(html, /TRADE REFERENCE/);
    assert.match(html, /id="field_trade3Supplier"/);
    assert.match(html, /CREDIT LIMIT AND TERMS REQUESTED/);
    assert.match(html, /Minimum Monthly Purchase MVR:/);
    assert.match(html, /Expected Annual Purchase MVR:/);
    assert.match(html, /Authorized Persons by your Company to Make Purchases/);
    assert.match(html, /Person to Contact Regarding this Account:/);
    assert.match(html, /Authorized Signature of Applicant/);
    assert.match(html, /Seal \(if Company\)/);
    assert.match(html, /APPROVED CREDIT LIMIT AND PERIOD/);
    assert.match(html, /Terms and Conditions/);

    // Company-specific branding & Terms clauses (all 8)
    assert.ok(html.includes(profile.legalName.replace(/&/g, "&amp;")), `Expected legalName in ${company.id}`);
    assert.ok(
      html.includes(`${profile.upperLegalName.replace(/&/g, "&amp;")}, USE ONLY`),
      `Expected USE ONLY heading for ${company.id}`
    );
    assert.ok(html.includes("2 % per month"), "Expected Clause 2 interest rate");
    assert.ok(html.includes("not less than 60 days"), "Expected Clause 5 renewal notice");
    assert.ok(html.includes("courts of the Republic of Maldives"), "Expected Clause 6 jurisdiction");
    assert.ok(html.includes("express written agreement"), "Expected Clause 8 modification clause");

    // Must never hardcode sample applicant from reference scan
    assert.equal(html.includes("Aura Maldives"), false, "Must not hardcode sample applicant Aura Maldives");

    // Non-F&B-Evening companies must not leak F&B Evening Store details
    if (company.id !== "fb_evening") {
      assert.equal(html.includes("info@fnbeve.com"), false, `${company.id} must not leak fnbeve email`);
      assert.equal(html.includes("H. Coral Reef"), false, `${company.id} must not leak Coral Reef address`);
    }
  }

  // Verify F&B Evening Store matches the uploaded PDF header & terms address
  const fbComp = PRECONFIGURED_COMPANIES.find((c) => c.id === "fb_evening")!;
  const fbProfile = resolveCreditFormCompanyProfile(fbComp);
  const fbTerms = getCreditApplicationTerms(fbProfile);
  assert.equal(fbProfile.legalName, "F&B Evening Store Pvt. Ltd.");
  assert.equal(fbProfile.phone, "330 3750, 330 0436");
  assert.equal(fbProfile.fax, "334 3803");
  assert.equal(fbProfile.email, "info@fnbeve.com");
  assert.match(fbTerms.openingParagraph, /H\. Coral Reef, 6th Floor, Boduthakurufaanu Magu/);
  assert.equal(fbTerms.clauses.length, 8);
});

test("Credit Application PDF builder produces a 3-page A4 PDF for every company", async () => {
  for (const company of PRECONFIGURED_COMPANIES) {
    const doc = await buildCreditApplicationPdfDoc(company);
    assert.equal(doc.getNumberOfPages(), 3, `${company.id} PDF should have exactly 3 pages`);
    const buf = doc.output("arraybuffer");
    assert.ok(buf.byteLength > 4000, `${company.id} PDF should be non-empty (${buf.byteLength} bytes)`);
  }
});

test("parseDigitalFormFile extracts Customer & Credit Application details from filled Credit Application HTML", () => {
  const filledHtml = `<!DOCTYPE html><html><body><script type="application/json" id="rjgoc-master-form-data">${JSON.stringify({
    schema: "rjgoc-master-form-v1",
    formType: "customer",
    formTemplate: "credit-application-v1",
    companyId: "city_sales",
    companyName: "City Sales Pvt. Ltd.",
    data: {
      name: "Aura Maldives",
      phone: "+960 330 1234",
      email: "accounts@auramaldives.mv",
      address: "Orchid Magu, Male'",
      gstNo: "C-0456/2021",
      isCreditCustomer: true,
      creditLimitDays: 30,
      creditLimitAmount: 75000,
      creditApplication: {
        name: "Aura Maldives",
        registrationNumber: "C-0456/2021",
        organizationType: "Limited Liability Company",
        bankName: "Bank of Maldives",
        creditLimitDays: "45",
        creditLimitAmount: "100000",
        approvedCreditPeriod: "30",
        approvedCreditLimit: "75000",
        approvedBy: "Managing Director",
      },
    },
  })}</script></body></html>`;

  const parsed = parseDigitalFormFile("customer", filledHtml);
  assert.equal(parsed.name, "Aura Maldives");
  assert.equal(parsed.phone, "+960 330 1234");
  assert.equal(parsed.email, "accounts@auramaldives.mv");
  assert.equal(parsed.address, "Orchid Magu, Male'");
  assert.equal(parsed.gstNo, "C-0456/2021");
  assert.equal(parsed.isCreditCustomer, true);
  // Approved period/limit takes precedence over requested
  assert.equal(parsed.creditLimitDays, 30);
  assert.equal(parsed.creditLimitAmount, 75000);
  assert.equal(parsed.creditApplication?.bankName, "Bank of Maldives");
  assert.equal(parsed.creditApplication?.organizationType, "Limited Liability Company");
});

test("Backend /api/ai/master-form/parse extracts fields from Credit Application Form text", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/ai/master-form", masterFormRouter);
  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/ai/master-form/parse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        formType: "customer",
        textContent: [
          "Credit Application Form / Credit Term Agreement",
          "Applicant/Company's Name: Aura Maldives",
          "Registration Number: C-0456/2021",
          "Registered Address: H. Reef View, Male, Maldives",
          "Telephone: +960 330 9988",
          "E-Mail: finance@auramaldives.mv",
          "Credit Period (No of Days): 30",
          "Credit Limit: MVR: 50000",
        ].join("\n"),
      }),
    });
    assert.equal(res.status, 200);
    const json: any = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.data.name, "Aura Maldives");
    assert.equal(json.data.gstNo, "C-0456/2021");
    assert.equal(json.data.address, "H. Reef View, Male, Maldives");
    assert.equal(json.data.phone, "+960 330 9988");
    assert.equal(json.data.email, "finance@auramaldives.mv");
    assert.equal(json.data.isCreditCustomer, true);
    assert.equal(json.data.creditLimitDays, 30);
    assert.equal(json.data.creditLimitAmount, 50000);

    // Verify New Customer text parse extracts Contact Number, WhatsApp Number, and Viber Number
    const custRes = await fetch(`http://127.0.0.1:${port}/api/ai/master-form/parse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        formType: "customer",
        textContent: [
          "Company / Customer Name: Coral Trading",
          "Contact Number: +960 777 1111",
          "WhatsApp Number: +960 777 2222",
          "Viber Number: +960 777 3333",
          "Email Address: sales@coral.mv",
          "Full Address: Male, Maldives",
        ].join("\n"),
      }),
    });
    assert.equal(custRes.status, 200);
    const custJson: any = await custRes.json();
    assert.equal(custJson.data.phone, "+960 777 1111");
    assert.equal(custJson.data.whatsappNumber, "+960 777 2222");
    assert.equal(custJson.data.viberNumber, "+960 777 3333");
  } finally {
    server.close();
  }
});

test("New Customer digital form & parsers include Contact Number, WhatsApp Number, and Viber Number boxes", () => {
  const company = PRECONFIGURED_COMPANIES[0];
  const html = buildBlankDigitalFormHtml("customer", company, "cash");
  assert.match(html, /id="field_phone"/);
  assert.match(html, /Contact Number/);
  assert.match(html, /id="field_whatsappNumber"/);
  assert.match(html, /WhatsApp Number/);
  assert.match(html, /id="field_viberNumber"/);
  assert.match(html, /Viber Number/);

  // Digital form JSON round-trip preserves all 3 numbers
  const parsedDigital = parseDigitalFormFile(
    "customer",
    JSON.stringify({
      schema: "rjgoc-master-form-v1",
      formType: "customer",
      data: {
        name: "Island Mart",
        phone: "+960 700 1001",
        whatsappNumber: "+960 700 2002",
        viberNumber: "+960 700 3003",
        email: "info@islandmart.mv",
        address: "Male, Maldives",
        gstNo: "1012345GST501",
        isCreditCustomer: false,
      },
    })
  );
  assert.equal(parsedDigital.phone, "+960 700 1001");
  assert.equal(parsedDigital.whatsappNumber, "+960 700 2002");
  assert.equal(parsedDigital.viberNumber, "+960 700 3003");

  // CSV parser supports all 3 numbers
  const csvParsed = parseCsvMasterForm(
    "customer",
    "Company / Customer Name,Contact Number,WhatsApp Number,Viber Number,Email Address,Full Address\nIsland Mart,+960 700 1001,+960 700 2002,+960 700 3003,info@islandmart.mv,Male"
  );
  assert.equal(csvParsed.phone, "+960 700 1001");
  assert.equal(csvParsed.whatsappNumber, "+960 700 2002");
  assert.equal(csvParsed.viberNumber, "+960 700 3003");
});
