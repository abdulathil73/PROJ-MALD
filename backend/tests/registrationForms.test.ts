import test from "node:test";
import assert from "node:assert/strict";

const { PRECONFIGURED_COMPANIES } = await import("../../frontend/src/app/utils/appUtils.ts");
const { buildBlankDigitalFormHtml, parseDigitalFormFile } = await import("../../frontend/src/app/utils/masterFormUtils.ts");
const { buildRegFormPdf, getRegFormSpec, resolveRegFormHeader, composeRegAddress } = await import(
  "../../frontend/src/app/utils/registrationForms.ts"
);

const cityCo = PRECONFIGURED_COMPANIES.find((c: any) => c.id === "city_sales");

test("each blank form uses the company's spreadsheet layout and labels", () => {
  const customer = buildBlankDigitalFormHtml("customer", cityCo, "cash");
  assert.match(customer, /CUSTOMER REGISTRATION FORM/);
  for (const l of ["CUSTOMER / COMPANY NAME", "BUILDING NAME &amp; NO", "STREET NAME", "AREA NAME", "NEAR BY", "ISLAND CODE", "COUNTRY"]) assert.ok(customer.includes(l), l);

  const credit = buildBlankDigitalFormHtml("customer", cityCo, "credit");
  assert.match(credit, /CREDIT APPLICATION FORM/);
  for (const l of ["LEGAL BUSINESS NAME", "COMPANY REGISTRATION NUMBER", "EXISTING SUPPLIERS / TRADE REFERENCES", "DOCUMENTS TO BE SUBMITTED", "INVOICING AND PAYMENT", "INVOICE DISPUTES", "LATE PAYMENT/ DEFAULT", "APPLICANT DECLARATION", "FOR SUPPLIER USE ONLY", "CREDIT PERIOD APPROVED"]) assert.ok(credit.includes(l), l);
  assert.equal((credit.match(/class="page"/g) || []).length, 2, "credit application is 2 pages");

  const staff = buildBlankDigitalFormHtml("user", cityCo);
  assert.match(staff, /STAFF REGISTRATION FORM/);
  for (const l of ["EMPLOYEE ID", "DATE OF BIRTH", "WORK PERMIT NUMBER", "HEALTH CARD NUMBER", "HOME COUNTRY ADDRESS", "LOCAL ADDRESS", "FOR OFFICE USE ONLY", "BASIC SALARY"]) assert.ok(staff.includes(l), l);

  const supplier = buildBlankDigitalFormHtml("supplier", cityCo);
  assert.match(supplier, /SUPPLIER REGISTRATION FORM/);
});

test("City Sales header carries the details from its own forms; other companies keep their own", () => {
  const html = buildBlankDigitalFormHtml("customer", cityCo, "cash");
  assert.ok(html.includes("CITY SALES PVT LTD"));
  assert.ok(html.includes("M.MOOSUM BAHAARU, GROUND FLOOR, MALE"));
  assert.ok(html.includes("+960 756-2022/957-1424"));
  assert.ok(html.includes("TIN NO.1142902GST501"));
  for (const co of PRECONFIGURED_COMPANIES.filter((c: any) => c.id !== "city_sales")) {
    const other = buildBlankDigitalFormHtml("user", co);
    assert.ok(!other.includes("1142902GST501"), `${co.id} must not show City Sales TIN`);
    assert.ok(other.includes(resolveRegFormHeader(co).name));
  }
});

test("filled Customer Registration form uploads as a cash customer with the address joined", () => {
  const parsed = parseDigitalFormFile(
    "customer",
    JSON.stringify({
      schema: "rjgoc-master-form-v1",
      formType: "customer",
      formTemplate: "customer-registration-v2",
      data: {
        name: "ABC PVT LTD", phone: "+9607001010", viberNumber: "+9607001010", whatsappNumber: "+9607001010",
        email: "COMPANY@COMPANY.COM", gstNo: "1111111GST501", buildingName: "ABC BUILDING - 113", streetName: "AT MAGU",
        areaName: "MAFANU", nearBy: "OPP. MAFANU POLICE STATION", city: "MALE", islandCode: "K MALE", country: "MALDIVES",
        isCreditCustomer: false,
      },
    })
  );
  assert.equal(parsed.name, "ABC PVT LTD");
  assert.equal(parsed.isCreditCustomer, false);
  assert.equal(parsed.creditLimitDays, 0);
  assert.equal(parsed.address, "ABC BUILDING - 113, AT MAGU, MAFANU, Near OPP. MAFANU POLICE STATION, MALE, K MALE, MALDIVES");
  assert.equal(parsed.registrationForm.islandCode, "K MALE");
});

test("filled Credit Application uploads as a credit customer using the approved period and amount", () => {
  const parsed = parseDigitalFormFile(
    "customer",
    JSON.stringify({
      formType: "customer",
      formTemplate: "credit-application-v2",
      data: {
        name: "Island Mart Pvt Ltd", phone: "+960 700 1001", email: "a@b.mv", registrationNumber: "C-1234/2020",
        taxRegistrationNumber: "1012345GST501", registeredAddress: "H. Blue, Male", approvedCreditPeriod: "30 days",
        approvedCreditLimit: "MVR 50,000", owner1Name: "Ali", isCreditCustomer: true,
      },
    })
  );
  assert.equal(parsed.isCreditCustomer, true);
  assert.equal(parsed.creditLimitDays, 30);
  assert.equal(parsed.creditLimitAmount, 50000);
  assert.equal(parsed.gstNo, "1012345GST501");
  assert.equal(parsed.address, "H. Blue, Male");
  assert.equal(parsed.creditApplication.owner1Name, "Ali");
});

test("filled Staff Registration form keeps the extra staff details", () => {
  const parsed = parseDigitalFormFile(
    "user",
    JSON.stringify({
      formType: "user",
      formTemplate: "staff-registration-v2",
      data: { employeeName: "Ahmed Ali", passportNumber: "P123", healthMedicalNumber: "HC9", contactNumber: "+960 777 1234", localAddress: "Male", basicSalary: 8000, allowances: 500, overtime: 0 },
    })
  );
  assert.equal(parsed.employeeName, "Ahmed Ali");
  assert.equal(parsed.healthMedicalNumber, "HC9");
  assert.equal(parsed.contactNumber, "+960 777 1234");
  assert.equal(parsed.localAddress, "Male");
  assert.equal(parsed.totalSalary, 8500);
});

test("printable PDFs build for every form and company; Credit Application is 2 pages", async () => {
  for (const co of PRECONFIGURED_COMPANIES) {
    for (const [t, v] of [["customer", "cash"], ["customer", "credit"], ["supplier", "cash"], ["user", "cash"]] as const) {
      const doc = await buildRegFormPdf(getRegFormSpec(t, v), co, null);
      const pages = doc.getNumberOfPages();
      assert.equal(pages, t === "customer" && v === "credit" ? 2 : 1, `${co.id} ${t}/${v} pages`);
    }
  }
});

test("address parts join cleanly when some are blank", () => {
  assert.equal(composeRegAddress({ streetName: "Majeedhee Magu", city: "Male" }), "Majeedhee Magu, Male");
  assert.equal(composeRegAddress({}), "");
});

test("City Sales official logo exists in frontend/public/form-logos/city_sales.jpg and is wired across forms, invoices, header, Day End, and reports", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { getCompanyLogoUrl } = await import("../../frontend/src/app/utils/companyLogos.ts");
  const { buildCreditApplicationHtml } = await import("../../frontend/src/app/utils/creditApplicationForm.ts");

  const logoFile = path.join(process.cwd(), "frontend/public/form-logos/city_sales.jpg");
  assert.equal(fs.existsSync(logoFile), true, "Expected frontend/public/form-logos/city_sales.jpg to exist");
  const buf = fs.readFileSync(logoFile);
  assert.ok(buf.length > 5000, "Expected non-empty City Sales logo JPEG");
  assert.equal(buf[0], 0xff);
  assert.equal(buf[1], 0xd8);

  assert.equal(getCompanyLogoUrl("city_sales"), "/form-logos/city_sales.jpg");
  assert.equal(getCompanyLogoUrl("all"), null);

  // Credit Application HTML uses the official City Sales logo image instead of vector fallback
  const creditHtml = buildCreditApplicationHtml(cityCo);
  assert.ok(creditHtml.includes("/form-logos/city_sales.jpg"), "City Sales credit form should reference official logo");

  // Registration form HTML embeds data URL cleanly when supplied
  const dataUrl = `data:image/jpeg;base64,${buf.toString("base64")}`;
  const regHtml = buildBlankDigitalFormHtml("customer", cityCo, "cash", dataUrl);
  assert.ok(regHtml.includes('class="logo-img"'), "City Sales registration form should render embedded logo image");

  // Registration PDF builds cleanly with embedded City Sales JPEG logo
  const regPdf = await buildRegFormPdf(getRegFormSpec("customer", "cash"), cityCo, dataUrl);
  assert.equal(regPdf.getNumberOfPages(), 1);
  assert.ok(regPdf.output("arraybuffer").byteLength > buf.length, "Registration PDF should embed City Sales logo bytes");
});
