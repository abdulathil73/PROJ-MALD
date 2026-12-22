// Blank registration forms in the company's own spreadsheet-style layout:
//   • Customer Registration Form (New Customer)      • Supplier Registration Form
//   • Staff Registration Form (New User)             • Credit Application Form (Customer Credit)
// One spec per form drives both the fillable offline HTML (Save & Download Filled Form → upload)
// and the printable A4 PDF, so both always look the same.
//
// Field keys match parseDigitalFormFile() in masterFormUtils.ts, so filled forms upload straight
// into Customers / Suppliers / Users. Logos: put a PNG/JPG at /form-logos/<companyId>.png
// (frontend/public/form-logos/) and it is embedded in every form; otherwise a monogram is drawn.

import type jsPDF from "jspdf";
import type { CompanyBranch } from "../types";
import { resolveCreditFormCompanyProfile } from "./creditApplicationForm";

export type RegFormType = "customer" | "supplier" | "user";
export type RegCustomerVariant = "credit" | "cash";

type FieldType = "text" | "tel" | "email" | "number" | "date" | "select" | "textarea";

export interface RegCell {
  label: string;
  key?: string;
  type?: FieldType;
  options?: string[];
  required?: boolean;
  defaultValue?: string;
  /** Faint text printed inside the empty value box (e.g. "MVR."). */
  hint?: string;
  /** Number of grid columns the cell covers (3-column grids). */
  span?: number;
  /** Label printed in normal weight (sentences rather than headings). */
  plain?: boolean;
}

export type RegBlock =
  | { kind: "grid"; rows: { cells: RegCell[]; height?: "tall" | "xtall" }[] }
  | { kind: "pairs"; rows: RegCell[] }
  | { kind: "heading"; text: string }
  | { kind: "text"; title?: string; paragraphs: string[] }
  | { kind: "dateLine"; label: string; key: string }
  | { kind: "pageBreak" };

export interface RegFormSpec {
  formType: RegFormType;
  /** Stored in the filled form so the upload knows which layout it came from. */
  template: string;
  title: string;
  fileStem: string;
  blocks: RegBlock[];
}

// ─── Company header ────────────────────────────────────────────────────────

export interface RegFormHeader {
  companyId: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  email: string;
  tin: string;
  hex: string;
  rgb: [number, number, number];
  monogram: string;
}

/** Details printed at the top of every form, taken from the company's own form templates where we have them. */
export function resolveRegFormHeader(company?: CompanyBranch | null): RegFormHeader {
  const profile = resolveCreditFormCompanyProfile(company);
  const id = profile.id;
  if (id === "city_sales") {
    return {
      companyId: id,
      code: profile.code,
      name: "CITY SALES PVT LTD",
      address: "M.MOOSUM BAHAARU, GROUND FLOOR, MALE",
      phone: "+960 756-2022/957-1424",
      email: "sales.citysales@gmail.com",
      tin: "1142902GST501",
      hex: "#4f8a2b",
      rgb: [79, 138, 43],
      monogram: "CS",
    };
  }
  const name = profile.upperLegalName.replace(/\.$/, "");
  const initials = name.replace(/&/g, " ").split(/\s+/).filter(w => /^[A-Z]/.test(w) && !/^(PVT|LTD|PRIVATE|LIMITED)\.?$/.test(w));
  return {
    companyId: id,
    code: profile.code,
    name,
    address: profile.headerAddress.toUpperCase(),
    phone: profile.phone,
    email: profile.email || "",
    tin: profile.gstNo || "",
    hex: profile.secondaryHex,
    rgb: profile.secondaryRgb,
    monogram: (initials.slice(0, 2).map(w => w[0]).join("") || profile.code.slice(0, 2)).toUpperCase(),
  };
}

/** Loads /form-logos/<companyId>.png|.jpg as a data URL so it can be embedded offline. Returns null when absent. */
export async function loadRegFormLogo(companyId: string): Promise<string | null> {
  if (typeof fetch === "undefined" || typeof FileReader === "undefined") return null;
  for (const ext of ["png", "jpg", "jpeg"]) {
    try {
      const res = await fetch(`/form-logos/${encodeURIComponent(companyId)}.${ext}`);
      const type = res.headers.get("content-type") || "";
      if (!res.ok || !type.startsWith("image/")) continue;
      const blob = await res.blob();
      return await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = reject;
        r.readAsDataURL(blob);
      });
    } catch {
      /* try the next extension */
    }
  }
  return null;
}

// ─── Form specs ────────────────────────────────────────────────────────────

const ROLE_OPTIONS = ["Staff", "Cashier", "Accountant", "Manager", "Data-Entry", "Worker", "General-Manager", "Owner"];
const D = (label: string, key: string): RegCell => ({ label, key, type: "date" });

export function getRegFormSpec(formType: RegFormType, variant: RegCustomerVariant = "cash"): RegFormSpec {
  if (formType === "customer" && variant === "credit") return CREDIT_APPLICATION_SPEC;
  if (formType === "customer") return CUSTOMER_SPEC;
  if (formType === "supplier") return SUPPLIER_SPEC;
  return STAFF_SPEC;
}

const CUSTOMER_SPEC: RegFormSpec = {
  formType: "customer",
  template: "customer-registration-v2",
  title: "CUSTOMER REGISTRATION FORM",
  fileStem: "Customer_Registration_Form",
  blocks: [
    {
      kind: "pairs",
      rows: [
        { label: "CUSTOMER / COMPANY NAME", key: "name", required: true },
        { label: "MOBILE NO.", key: "phone", type: "tel", required: true },
        { label: "VIBER NO.", key: "viberNumber", type: "tel" },
        { label: "WHATSAPP NO.", key: "whatsappNumber", type: "tel" },
        { label: "EMAIL ID", key: "email", type: "email" },
        { label: "GST NO.", key: "gstNo" },
        { label: "BUILDING NAME & NO", key: "buildingName" },
        { label: "STREET NAME", key: "streetName" },
        { label: "AREA NAME", key: "areaName" },
        { label: "NEAR BY", key: "nearBy" },
        { label: "CITY", key: "city" },
        { label: "ISLAND CODE", key: "islandCode" },
        { label: "COUNTRY", key: "country", defaultValue: "MALDIVES" },
      ],
    },
  ],
};

const SUPPLIER_SPEC: RegFormSpec = {
  formType: "supplier",
  template: "supplier-registration-v2",
  title: "SUPPLIER REGISTRATION FORM",
  fileStem: "Supplier_Registration_Form",
  blocks: [
    {
      kind: "pairs",
      rows: [
        { label: "SUPPLIER / COMPANY NAME", key: "name", required: true },
        { label: "MOBILE NO.", key: "phone", type: "tel", required: true },
        { label: "VIBER NO.", key: "viberNumber", type: "tel" },
        { label: "WHATSAPP NO.", key: "whatsappNumber", type: "tel" },
        { label: "EMAIL ID", key: "email", type: "email" },
        { label: "GST / TIN NO.", key: "gstNo" },
        { label: "BILLING CURRENCY", key: "currency", type: "select", options: ["MVR", "USD"], defaultValue: "MVR" },
        { label: "BUILDING NAME & NO", key: "buildingName" },
        { label: "STREET NAME", key: "streetName" },
        { label: "AREA NAME", key: "areaName" },
        { label: "CITY", key: "city" },
        { label: "ISLAND CODE", key: "islandCode" },
        { label: "COUNTRY", key: "country" },
        { label: "CREDIT TERMS (DAYS)", key: "creditLimitDays", type: "number" },
        { label: "CREDIT LIMIT AMOUNT", key: "creditLimitAmount", type: "number" },
      ],
    },
  ],
};

const STAFF_SPEC: RegFormSpec = {
  formType: "user",
  template: "staff-registration-v2",
  title: "STAFF REGISTRATION FORM",
  fileStem: "Staff_Registration_Form",
  blocks: [
    {
      kind: "grid",
      rows: [
        { cells: [{ label: "EMPLOYEE ID", key: "employeeId" }, { label: "FULL NAME", key: "employeeName", required: true }, D("DATE OF BIRTH", "dateOfBirth")] },
        { cells: [{ label: "USER NAME", key: "username" }, { label: "PASSWORD", key: "password" }, { label: "ROLE", key: "role", type: "select", options: ROLE_OPTIONS, defaultValue: "Staff" }] },
        { cells: [D("DATE OF JOIN", "dateOfJoin"), D("DATE OF REJOIN", "dateOfRejoin"), { label: "PASSPORT NUMBER", key: "passportNumber" }], height: "tall" },
        { cells: [D("PASSPORT EXPIRY", "passportExpiry"), { label: "WORK PERMIT NUMBER", key: "workPermitNumber" }, D("WORK PERMIT EXPIRY", "workPermitExpiry")] },
        { cells: [{ label: "VISA NUMBER", key: "visaNumber" }, D("VISA EXPIRY", "visaExpiry"), { label: "INSURANCE NUMBER", key: "insuranceNumber" }] },
        { cells: [D("INSURANCE EXPIRY", "insuranceExpiry"), { label: "RESPONSIBILITY / DEPARTMENT", key: "responsibility" }, { label: "NATIONALITY", key: "nationality" }] },
        { cells: [{ label: "HEALTH CARD NUMBER", key: "healthMedicalNumber" }, D("HEALTH CARD EXPIRY", "healthMedicalExpiry"), { label: "CONTACT NUMBER", key: "contactNumber", type: "tel" }] },
        { cells: [{ label: "HOME COUNTRY CONTACT NUMBER", key: "homeCountryContact", type: "tel" }, { label: "HOME COUNTRY ADDRESS", key: "homeCountryAddress" }, { label: "EMAIL", key: "email", type: "email" }] },
        { cells: [{ label: "LOCAL ADDRESS", key: "localAddress", span: 3 }] },
      ],
    },
    { kind: "heading", text: "FOR OFFICE USE ONLY" },
    {
      kind: "grid",
      rows: [
        { cells: [{ label: "BASIC SALARY", key: "basicSalary", type: "number" }, { label: "ALLOWANCES", key: "allowances", type: "number" }, { label: "OVERTIME", key: "overtime", type: "number" }] },
        { cells: [{ label: "REFERRED BY", key: "referredBy" }, { label: "VERIFIED BY", key: "verifiedBy" }, { label: "APPROVED BY", key: "approvedBy" }] },
      ],
    },
  ],
};

const tradeReference = (n: 1 | 2): RegBlock[] => [
  { kind: "heading", text: "EXISTING SUPPLIERS / TRADE REFERENCES" },
  {
    kind: "grid",
    rows: [
      { cells: [{ label: "COMPANY", key: `ref${n}Company` }, { label: "CONTACT PERSON", key: `ref${n}ContactPerson` }, { label: "CONTACT NO.", key: `ref${n}ContactNo`, type: "tel" }] },
      { cells: [{ label: "EMAIL", key: `ref${n}Email`, type: "email" }, { label: "APPROX. MONTHLY PURCHASE", key: `ref${n}MonthlyPurchase` }, { label: "CREDIT TERMS", key: `ref${n}CreditTerms` }] },
    ],
  },
];

const CREDIT_APPLICATION_SPEC: RegFormSpec = {
  formType: "customer",
  template: "credit-application-v2",
  title: "CREDIT APPLICATION FORM",
  fileStem: "Credit_Application_Form",
  blocks: [
    {
      kind: "grid",
      rows: [
        { cells: [{ label: "LEGAL BUSINESS NAME", key: "name", required: true }, { label: "COMPANY REGISTRATION NUMBER", key: "registrationNumber" }, { label: "BUSINESS TYPE", key: "businessType", type: "select", options: ["", "PRIVATE", "PROPRIETORSHIP", "PARTNERSHIP", "OTHER"], hint: "PRIVATE/PROPRIETORSHIP" }] },
        { cells: [D("DATE ESTABLISHED", "dateEstablished"), { label: "BUSINESS ACTIVITY", key: "businessActivity" }, { label: "TAX REGISTRATION NUMBER", key: "taxRegistrationNumber" }] },
        { cells: [{ label: "REGISTERED ADDRESS", key: "registeredAddress", type: "textarea", required: true }, { label: "BUSINESS ADDRESS", key: "businessAddress", type: "textarea" }, { label: "DELIVERY ADDRESS", key: "deliveryAddress", type: "textarea" }], height: "tall" },
        { cells: [{ label: "MOBILE NO.", key: "phone", type: "tel", required: true }, { label: "VIBER NO.", key: "viberNumber", type: "tel" }, { label: "WHATSAPP NO.", key: "whatsappNumber", type: "tel" }] },
        { cells: [{ label: "CONTACT PERSON", key: "contactPerson" }, { label: "POSITION", key: "contactPosition" }, { label: "EMAIL", key: "email", type: "email" }] },
        { cells: [{ label: "EXPECTED MONTHLY PURCHASE", key: "expectedMonthlyPurchase", hint: "MVR." }, { label: "EXPECTED ANNUAL PURCHASE", key: "expectedAnnualPurchase", hint: "MVR." }, { label: "PURPOSE OF CREDIT", key: "purposeOfCredit" }] },
        { cells: [{ label: "OWNER/DIRECTOR/PARTNER", key: "owner1Name" }, { label: "ID/PASSPORT NO.", key: "owner1IdNo" }, { label: "OWNERSHIP%", key: "owner1Ownership" }] },
        { cells: [{ label: "OWNER/DIRECTOR/PARTNER", key: "owner2Name" }, { label: "ID/PASSPORT NO.", key: "owner2IdNo" }, { label: "OWNERSHIP%", key: "owner2Ownership" }] },
        { cells: [{ label: "AUTHORIZED PERSONNEL FOR PURCHASE", key: "authorizedPerson" }, { label: "MOBILE", key: "authorizedMobile", type: "tel" }, { label: "EMAIL", key: "authorizedEmail", type: "email" }] },
        { cells: [{ label: "Only the above persons are authorised to place orders on behalf of the Applicant:", span: 2, plain: true }, { label: "SIGNATURE" }] },
      ],
    },
    ...tradeReference(1),
    ...tradeReference(2),
    {
      kind: "text",
      title: "DOCUMENTS TO BE SUBMITTED",
      paragraphs: [
        "1. Certificate of Incorporation/Registration",
        "2. Current company registry information",
        "3. Directors' details",
        "4. Shareholders/beneficial ownership details",
        "5. Tax registration documentation",
        "6. Identification of authorised representatives",
      ],
    },
    {
      kind: "text",
      title: "INVOICING AND PAYMENT",
      paragraphs: [
        "1. Invoices shall be payable according to the agreed credit terms.",
        "2. Payment shall be made in the currency specified on the invoice.",
        "3. The Applicant shall promptly notify the Supplier of any genuine invoice dispute.",
        "4. A dispute concerning one invoice shall not automatically entitle the Applicant to withhold undisputed amounts.",
        "5. The Applicant shall maintain accurate records of purchases, invoices and payments.",
        "6. Payments shall be applied against outstanding amounts in accordance with the Supplier's applicable terms.",
      ],
    },
    {
      kind: "text",
      title: "INVOICE DISPUTES",
      paragraphs: [
        "Any dispute regarding an invoice should be notified to the Supplier within [7] days of receipt, unless otherwise agreed in writing.",
        "Failure to notify the Supplier within the applicable period may be treated, subject to applicable law and the Supplier's contractual terms, as acceptance of the invoice.",
      ],
    },
    { kind: "pageBreak" },
    {
      kind: "text",
      title: "LATE PAYMENT/ DEFAULT",
      paragraphs: [
        "The Applicant acknowledges that failure to pay an undisputed amount when due may constitute a default under the applicable trade-credit agreement or terms and conditions.",
        "Upon default, the Supplier may, subject to applicable law and the governing agreement:",
        "# suspend further credit purchases;",
        "# place the account on cash-before-delivery terms;",
        "# reduce or cancel the credit limit;",
        "# require immediate payment of overdue amounts",
        "# require additional security or a guarantee;",
        "# recover reasonable collection costs to the extent legally recoverable;",
        "# take legal action to recover amounts due.",
        "Any interest, late-payment charge or other payment adjustment should be expressly stated in the Supplier's applicable terms and should comply with applicable Maldivian law.",
      ],
    },
    {
      kind: "text",
      title: "APPLICANT DECLARATION",
      paragraphs: [
        "I/We certify that:",
        "The information contained in this Trade Credit Application is true, accurate and complete to the best of my/our knowledge. I/We understand that the Supplier will rely on this information when assessing the Applicant's request for trade credit. I/We authorise the Supplier to verify the information provided and to obtain and use relevant credit, financial and commercial information for lawful credit-assessment, account-management, compliance and debt-recovery purposes.",
      ],
    },
    {
      kind: "grid",
      rows: [
        { cells: [{ label: "LEGAL BUSINESS NAME", key: "declarationBusinessName" }, { label: "NAME OF AUTHORIZED SIGNATORY", key: "applicantName" }, { label: "POSITION", key: "applicantTitle" }] },
        { cells: [{ label: "ID/PASSPORT NUMBER", key: "applicantIdNo" }, { label: "SIGNATURE" }, { label: "COMPANY STAMP" }], height: "xtall" },
      ],
    },
    { kind: "dateLine", label: "DATE", key: "applicationDate" },
    { kind: "heading", text: "FOR SUPPLIER USE ONLY" },
    {
      kind: "grid",
      rows: [
        { cells: [{ label: "CREDIT PERIOD APPROVED", key: "approvedCreditPeriod" }, { label: "CREDIT AMOUNT APPROVED", key: "approvedCreditLimit" }, { label: "SALES PERSON", key: "salesPerson" }] },
        { cells: [{ label: "REFERRED BY", key: "referredBy" }, { label: "VERIFIED BY", key: "verifiedBy" }, { label: "APPROVED BY", key: "approvedBy" }] },
      ],
    },
  ],
};

// ─── HTML (fillable, offline) ──────────────────────────────────────────────

function esc(s: string): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function monogramSvg(h: RegFormHeader): string {
  return `<svg class="logo-mark" viewBox="0 0 60 60" width="46" height="46" aria-label="${esc(h.name)} logo"><circle cx="30" cy="30" r="27" fill="none" stroke="${esc(h.hex)}" stroke-width="3"/><text x="30" y="37" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="900" font-size="${h.monogram.length > 2 ? 15 : 20}" fill="${esc(h.hex)}">${esc(h.monogram)}</text></svg>`;
}

function fieldHtml(c: RegCell): string {
  if (!c.key) return `<div class="blank"></div>`;
  const req = c.required ? " required" : "";
  const id = `field_${c.key}`;
  const base = `id="${id}" data-field="${c.key}" aria-label="${esc(c.label)}"${req}`;
  if (c.type === "select") {
    const opts = (c.options || [])
      .map(o => `<option value="${esc(o)}"${o === (c.defaultValue ?? "") ? " selected" : ""}>${esc(o || (c.hint ? c.hint : "—"))}</option>`)
      .join("");
    return `<select ${base}>${opts}</select>`;
  }
  if (c.type === "textarea") return `<textarea ${base} rows="3"></textarea>`;
  const type = c.type === "date" ? "text" : c.type === "number" ? "text" : c.type || "text";
  const extra =
    c.type === "date"
      ? ` data-date="1" placeholder="DD/MM/YYYY" inputmode="numeric"`
      : c.type === "number"
      ? ` data-number="1" inputmode="decimal"`
      : "";
  const value = c.defaultValue ? ` value="${esc(c.defaultValue)}"` : "";
  const prefix = c.hint ? `<span class="prefix">${esc(c.hint)}</span>` : "";
  return `${prefix}<input ${base} type="${type}"${extra}${value} />`;
}

function blocksHtml(spec: RegFormSpec): string {
  const out: string[] = [];
  let page: string[] = [];
  const flush = () => {
    out.push(`<table class="sheet">${page.join("")}</table>`);
    page = [];
  };
  for (const b of spec.blocks) {
    if (b.kind === "pageBreak") {
      flush();
      out.push(`</section><section class="page">`);
      continue;
    }
    if (b.kind === "heading") {
      page.push(`<tr><th colspan="3" class="heading">${esc(b.text)}</th></tr>`);
    } else if (b.kind === "text") {
      const body = b.paragraphs.map(p => `<div>${esc(p)}</div>`).join("");
      page.push(`<tr><td colspan="3" class="text">${b.title ? `<div class="text-title">${esc(b.title)}</div>` : ""}${body}</td></tr>`);
    } else if (b.kind === "dateLine") {
      page.push(`<tr><td colspan="2" class="date-label">${esc(b.label)}</td><td class="val">${fieldHtml({ label: b.label, key: b.key, type: "date" })}</td></tr>`);
    } else if (b.kind === "pairs") {
      for (const r of b.rows) {
        const req = r.required ? `<span class="req">*</span>` : "";
        page.push(`<tr class="pair"><td class="lbl pair-lbl">${esc(r.label)}${req}</td><td class="val pair-val" colspan="2">${fieldHtml(r)}</td></tr>`);
      }
    } else {
      for (const row of b.rows) {
        const labels = row.cells
          .map(c => `<td class="lbl${c.plain ? " plain" : ""}"${c.span ? ` colspan="${c.span}"` : ""}>${esc(c.label)}${c.required ? `<span class="req">*</span>` : ""}</td>`)
          .join("");
        const values = row.cells
          .map(c => `<td class="val${row.height ? ` ${row.height}` : ""}"${c.span ? ` colspan="${c.span}"` : ""}>${fieldHtml(c)}</td>`)
          .join("");
        page.push(`<tr>${labels}</tr><tr>${values}</tr>`);
      }
    }
  }
  flush();
  return out.join("");
}

export function buildRegFormHtml(
  spec: RegFormSpec,
  company?: CompanyBranch | null,
  logoDataUrl?: string | null
): string {
  const h = resolveRegFormHeader(company);
  const logo = logoDataUrl ? `<img class="logo-img" src="${esc(logoDataUrl)}" alt="${esc(h.name)} logo" />` : monogramSvg(h);
  const contact = [h.phone ? `PHONE: ${h.phone}` : "", h.email ? `Email: ${h.email}` : ""].filter(Boolean).join(" ");
  const isCredit = spec.template.startsWith("credit-application");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(spec.title)} — ${esc(h.name)}</title>
<style>
  :root { --brand: ${h.hex}; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #e5e7eb; font-family: Calibri, "Segoe UI", Arial, sans-serif; color: #000; }
  .toolbar { position: sticky; top: 0; z-index: 5; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center; padding: 10px; background: #111827; }
  .toolbar button { border: 0; border-radius: 6px; padding: 9px 16px; font-weight: 700; font-size: 14px; cursor: pointer; }
  .toolbar .save { background: var(--brand); color: #fff; }
  .toolbar .ghost { background: #fff; color: #111827; }
  .status { display: none; max-width: 210mm; margin: 10px auto 0; padding: 10px 14px; border-radius: 6px; background: #ecfdf5; border: 1px solid #10b981; color: #065f46; font-weight: 600; font-size: 14px; }
  .status.show { display: block; }
  .status.error { background: #fef2f2; border-color: #ef4444; color: #991b1b; }
  .page { width: 210mm; min-height: 297mm; margin: 12px auto; padding: 10mm 10mm; background: #fff; box-shadow: 0 2px 10px rgba(0,0,0,.15); }
  .frame { border: 2px solid #000; }
  .head { text-align: center; padding: 6px 4px 2px; }
  .logo-img { max-height: 52px; max-width: 160px; object-fit: contain; display: block; margin: 0 auto 2px; }
  .logo-mark { display: block; margin: 0 auto 2px; }
  .co-name, .co-line { color: var(--brand); }
  .co-name { font-size: 22px; line-height: 1.2; }
  .co-addr { font-size: 20px; line-height: 1.2; }
  .co-line { font-size: 15px; line-height: 1.25; }
  table.sheet { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.sheet td, table.sheet th { border: 1px solid #000; padding: 0 4px; vertical-align: top; font-size: 12.5px; }
  .tin { text-align: center; color: var(--brand); font-size: 15px; border-top: 1px solid #000; padding: 2px; }
  .title { text-align: center; font-size: 21px; border-top: 1px solid #000; padding: 2px; letter-spacing: .02em; }
  .lbl { font-weight: 700; text-transform: uppercase; height: 20px; line-height: 19px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lbl.plain { font-weight: 400; text-transform: none; }
  .pair .lbl { white-space: normal; }
  .pair-lbl { width: 50%; }
  .val { height: 20px; padding: 0 !important; position: relative; }
  .val.tall { height: 46px; }
  .val.xtall { height: 84px; }
  .val input, .val select, .val textarea { width: 100%; height: 100%; border: 0; background: transparent; font: inherit; font-size: 13px; padding: 1px 5px; outline: none; color: #0f172a; resize: none; }
  .val input:focus, .val select:focus, .val textarea:focus { background: #fffbe6; box-shadow: inset 0 0 0 2px var(--brand); }
  .pair-val input, .pair-val select { text-align: center; }
  .prefix { position: absolute; left: 5px; top: 2px; font-size: 12px; color: #555; pointer-events: none; }
  .prefix + input { padding-left: 42px; }
  .val.invalid { background: #fee2e2; }
  .req { color: #dc2626; margin-left: 2px; }
  .heading { text-align: center; font-weight: 700; text-transform: uppercase; font-size: 12.5px; }
  .text { padding: 2px 4px 4px !important; font-size: 12.5px; line-height: 1.35; }
  .text-title { font-weight: 700; text-transform: uppercase; }
  .date-label { text-align: right; font-weight: 700; }
  .blank { height: 100%; }
  @media print {
    @page { size: A4; margin: 8mm; }
    body { background: #fff; }
    .toolbar, .status { display: none !important; }
    .page { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none; page-break-after: always; }
    .page:last-child { page-break-after: auto; }
    .val input:focus, .val select:focus, .val textarea:focus { background: transparent; box-shadow: none; }
    select { -webkit-appearance: none; appearance: none; }
    .val.invalid { background: transparent; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <button type="button" class="save" id="saveBtn">Save &amp; Download Filled Form</button>
    <button type="button" class="ghost" id="printBtn">Print / Save PDF</button>
    <button type="button" class="ghost" id="clearBtn">Clear Form</button>
  </div>
  <div id="statusBanner" class="status"></div>
  <form id="regForm" data-form-template="${esc(spec.template)}" novalidate>
    <section class="page">
      <div class="frame">
        <div class="head">
          ${logo}
          <div class="co-name">${esc(h.name)}</div>
          <div class="co-line co-addr">${esc(h.address)}</div>
          ${contact ? `<div class="co-line">${esc(contact)}</div>` : ""}
        </div>
        ${h.tin ? `<div class="tin">TIN NO.${esc(h.tin)}</div>` : ""}
        <div class="title">${esc(spec.title)}</div>
        ${blocksHtml(spec).replace(/<\/section><section class="page">/g, `</div></section><section class="page"><div class="frame">`)}
      </div>
    </section>
  </form>
  ${isCredit || spec.formType === "customer" ? `<div hidden aria-hidden="true"><input type="radio" name="accountType" value="${isCredit ? "credit" : "cash"}" checked tabindex="-1" /></div>` : ""}
  <script type="application/json" id="rjgoc-master-form-data">null</script>
  <script>
    (function () {
      var FORM_TYPE = ${JSON.stringify(spec.formType)};
      var TEMPLATE = ${JSON.stringify(spec.template)};
      var COMPANY_ID = ${JSON.stringify(h.companyId)};
      var COMPANY_NAME = ${JSON.stringify(h.name)};
      var COMPANY_CODE = ${JSON.stringify(h.code)};
      var IS_CREDIT = ${JSON.stringify(isCredit)};
      var form = document.getElementById("regForm");
      var banner = document.getElementById("statusBanner");
      function fields() { return Array.from(form.querySelectorAll("[data-field]")); }
      function show(msg, isError) { banner.textContent = msg; banner.className = "status show" + (isError ? " error" : ""); }
      function toIso(v) { var m = String(v || "").trim().match(/^(\\d{1,2})[\\/\\-.](\\d{1,2})[\\/\\-.](\\d{4})$/); return m ? m[3] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2) : String(v || "").trim(); }
      function fromIso(v) { var m = String(v || "").match(/^(\\d{4})-(\\d{2})-(\\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(v == null ? "" : v); }

      // Reopening a saved filled form: put the answers back.
      try {
        var saved = JSON.parse(document.getElementById("rjgoc-master-form-data").textContent || "null");
        var raw = saved && (saved.fields || saved.data);
        if (raw) {
          fields().forEach(function (el) {
            var k = el.getAttribute("data-field");
            if (raw[k] === undefined || raw[k] === null) return;
            el.value = el.hasAttribute("data-date") ? fromIso(raw[k]) : String(raw[k]);
          });
          show("Loaded the saved answers. You can edit, save again, or upload this file in the portal.");
        }
      } catch (e) {}

      setTimeout(function () { var f = fields()[0]; if (f) f.focus(); }, 60);

      // Enter moves to the next box (Shift+Enter makes a new line in address boxes).
      form.addEventListener("keydown", function (e) {
        if (e.key !== "Enter") return;
        if (e.target.tagName === "TEXTAREA" && e.shiftKey) return;
        var list = fields(); var i = list.indexOf(e.target);
        if (i === -1) return;
        e.preventDefault();
        if (i < list.length - 1) list[i + 1].focus(); else document.getElementById("saveBtn").focus();
      });

      function collect() {
        var data = {};
        fields().forEach(function (el) {
          var k = el.getAttribute("data-field"); var v = (el.value || "").trim();
          if (el.hasAttribute("data-date")) v = toIso(v);
          if (el.hasAttribute("data-number")) v = v === "" ? 0 : (Number(v.replace(/[^0-9.\\-]/g, "")) || 0);
          data[k] = v;
        });
        return data;
      }

      document.getElementById("saveBtn").addEventListener("click", function () {
        var firstBad = null;
        fields().forEach(function (el) {
          var cell = el.closest("td"); if (cell) cell.classList.remove("invalid");
          if (el.hasAttribute("required") && !String(el.value || "").trim()) { if (cell) cell.classList.add("invalid"); if (!firstBad) firstBad = el; }
        });
        if (firstBad) { show("Please fill the boxes marked in red.", true); firstBad.focus(); firstBad.scrollIntoView({ block: "center" }); return; }
        var data = collect();
        var payload = { schema: "rjgoc-master-form-v1", formType: FORM_TYPE, formTemplate: TEMPLATE, companyId: COMPANY_ID, companyName: COMPANY_NAME, submittedAt: new Date().toISOString(), fields: data, data: data };
        if (FORM_TYPE === "customer") data.isCreditCustomer = IS_CREDIT;
        // Keep typed answers inside the saved HTML too.
        fields().forEach(function (el) {
          if (el.tagName === "TEXTAREA") el.textContent = el.value;
          else if (el.tagName === "SELECT") Array.from(el.options).forEach(function (o) { if (o.selected) o.setAttribute("selected", "selected"); else o.removeAttribute("selected"); });
          else el.setAttribute("value", el.value);
        });
        document.getElementById("rjgoc-master-form-data").textContent = JSON.stringify(payload, null, 2).replace(/<\\//g, "<\\\\/");
        var who = String(data.name || data.employeeName || "Filled").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 32);
        var kind = FORM_TYPE === "user" ? "Staff" : FORM_TYPE === "supplier" ? "Supplier" : (IS_CREDIT ? "Credit_Application" : "Customer");
        var filename = "FILLED_" + COMPANY_CODE + "_" + kind + "_" + who + ".html";
        var blob = new Blob(["<!DOCTYPE html>\\n" + document.documentElement.outerHTML], { type: "text/html;charset=utf-8" });
        var url = URL.createObjectURL(blob); var a = document.createElement("a");
        a.href = url; a.download = filename; document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        show('Saved "' + filename + '". Upload this file with "Upload Filled Form" to create the record.');
      });
      document.getElementById("printBtn").addEventListener("click", function () { window.print(); });
      document.getElementById("clearBtn").addEventListener("click", function () {
        if (!confirm("Clear all answers in this form?")) return;
        form.reset(); fields().forEach(function (el) { var c = el.closest("td"); if (c) c.classList.remove("invalid"); });
        banner.className = "status";
      });
    })();
  </script>
</body>
</html>`;
}

// ─── PDF (printable) ───────────────────────────────────────────────────────

export async function buildRegFormPdf(
  spec: RegFormSpec,
  company?: CompanyBranch | null,
  logoDataUrl?: string | null
): Promise<jsPDF> {
  const { default: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "mm", format: "a4" });
  const h = resolveRegFormHeader(company);
  const L = 12;
  const W = 186;
  const BOTTOM = 285;
  const ROW = 4.8;
  const colW = W / 3;
  let y = 12;
  let frameTop = 12;

  const closeFrame = () => {
    doc.setDrawColor(0);
    doc.setLineWidth(0.6);
    doc.rect(L, frameTop, W, y - frameTop);
    doc.setLineWidth(0.2);
  };
  const newPage = () => {
    closeFrame();
    doc.addPage();
    y = 12;
    frameTop = 12;
  };
  const ensure = (need: number) => {
    if (y + need > BOTTOM) newPage();
  };
  const cell = (x: number, w: number, hh: number) => {
    doc.setDrawColor(0);
    doc.setLineWidth(0.2);
    doc.rect(x, y, w, hh);
  };
  const label = (text: string, x: number, w: number, bold = true, align: "left" | "center" | "right" = "left") => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(7.6);
    doc.setTextColor(0);
    let t = text;
    while (doc.getTextWidth(t) > w - 2 && t.length > 4) t = t.slice(0, -2);
    const tx = align === "center" ? x + w / 2 : align === "right" ? x + w - 1.2 : x + 1.2;
    doc.text(t, tx, y + 3.4, { align });
  };
  const hint = (text: string, x: number) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(90);
    doc.text(text, x + 1.2, y + 3.4);
    doc.setTextColor(0);
  };

  // Header
  const [r, g, b] = h.rgb;
  if (logoDataUrl) {
    try {
      const fmt = logoDataUrl.includes("image/png") ? "PNG" : "JPEG";
      doc.addImage(logoDataUrl, fmt, 105 - 8, y + 1, 16, 12);
    } catch {
      /* fall back to monogram below */
      logoDataUrl = null;
    }
  }
  if (!logoDataUrl) {
    doc.setDrawColor(r, g, b);
    doc.setLineWidth(0.7);
    doc.circle(105, y + 7, 5.5);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(h.monogram.length > 2 ? 7 : 9);
    doc.setTextColor(r, g, b);
    doc.text(h.monogram, 105, y + 8.4, { align: "center" });
    doc.setLineWidth(0.2);
  }
  y += 15;
  doc.setTextColor(r, g, b);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(13);
  doc.text(h.name, 105, y + 3.5, { align: "center" });
  y += 6;
  doc.setFontSize(12);
  doc.text(doc.splitTextToSize(h.address, W - 6)[0] || "", 105, y + 3.5, { align: "center" });
  y += 6;
  const contact = [h.phone ? `PHONE: ${h.phone}` : "", h.email ? `Email: ${h.email}` : ""].filter(Boolean).join(" ");
  if (contact) {
    doc.setFontSize(9.5);
    doc.text(contact, 105, y + 3.2, { align: "center" });
    y += 5;
  }
  if (h.tin) {
    doc.setDrawColor(0);
    doc.line(L, y + 0.6, L + W, y + 0.6);
    doc.setFontSize(9.5);
    doc.text(`TIN NO.${h.tin}`, 105, y + 4.4, { align: "center" });
    y += 5.6;
  }
  doc.setDrawColor(0);
  doc.line(L, y + 0.4, L + W, y + 0.4);
  doc.setTextColor(0);
  doc.setFontSize(13);
  doc.text(spec.title, 105, y + 5.4, { align: "center" });
  y += 7.2;
  doc.line(L, y, L + W, y);

  for (const blk of spec.blocks) {
    if (blk.kind === "pageBreak") {
      newPage();
      continue;
    }
    if (blk.kind === "heading") {
      ensure(ROW);
      cell(L, W, ROW);
      label(blk.text, L, W, true, "center");
      y += ROW;
      continue;
    }
    if (blk.kind === "dateLine") {
      ensure(ROW);
      cell(L, colW * 2, ROW);
      cell(L + colW * 2, colW, ROW);
      label(blk.label, L, colW * 2, true, "right");
      label("____/____/_______", L + colW * 2, colW, false);
      y += ROW;
      continue;
    }
    if (blk.kind === "text") {
      doc.setFontSize(7.6);
      const lines: { t: string; bold: boolean }[] = [];
      if (blk.title) lines.push({ t: blk.title, bold: true });
      for (const p of blk.paragraphs) {
        doc.setFont("helvetica", "normal");
        for (const ln of doc.splitTextToSize(p, W - 3)) lines.push({ t: ln, bold: false });
      }
      const lh = 3.4;
      const hh = lines.length * lh + 1.6;
      ensure(hh);
      cell(L, W, hh);
      lines.forEach((ln, i) => {
        doc.setFont("helvetica", ln.bold ? "bold" : "normal");
        doc.setTextColor(0);
        doc.text(ln.t, L + 1.2, y + 3.2 + i * lh);
      });
      y += hh;
      continue;
    }
    if (blk.kind === "pairs") {
      const lw = W * 0.5;
      for (const rrow of blk.rows) {
        ensure(ROW + 0.8);
        const rh = ROW + 0.8;
        doc.setDrawColor(0);
        doc.rect(L, y, lw, rh);
        doc.rect(L + lw, y, W - lw, rh);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.4);
        doc.text(rrow.label, L + 1.2, y + 4.2);
        if (rrow.defaultValue) doc.text(rrow.defaultValue, L + lw + (W - lw) / 2, y + 4.2, { align: "center" });
        y += rh;
      }
      continue;
    }
    for (const row of blk.rows) {
      const vh = row.height === "xtall" ? 18 : row.height === "tall" ? 9 : ROW;
      ensure(ROW + vh);
      let x = L;
      for (const c of row.cells) {
        const w = colW * (c.span || 1);
        cell(x, w, ROW);
        label(c.label, x, w, !c.plain);
        x += w;
      }
      y += ROW;
      x = L;
      for (const c of row.cells) {
        const w = colW * (c.span || 1);
        doc.rect(x, y, w, vh);
        if (c.hint && c.key) hint(c.hint, x);
        x += w;
      }
      y += vh;
    }
  }
  closeFrame();
  return doc;
}

export function regFormFileName(spec: RegFormSpec, company: CompanyBranch | null | undefined, ext: "html" | "pdf"): string {
  const code = resolveRegFormHeader(company).code.toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  return `${code}_${spec.fileStem}.${ext}`;
}

// ─── Upload helpers ────────────────────────────────────────────────────────

/** Joins the address parts of the registration forms into one line, e.g. "ABC BUILDING - 113, AT MAGU, MAFANU, …". */
export function composeRegAddress(d: Record<string, any>): string {
  const parts = ["buildingName", "streetName", "areaName", "nearBy", "city", "islandCode", "country"]
    .map(k => String(d?.[k] ?? "").trim())
    .filter(Boolean);
  if (d?.nearBy) {
    const i = parts.indexOf(String(d.nearBy).trim());
    if (i >= 0 && !/^near\b/i.test(parts[i])) parts[i] = `Near ${parts[i]}`;
  }
  return parts.join(", ");
}
