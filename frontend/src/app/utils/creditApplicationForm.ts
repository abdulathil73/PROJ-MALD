import type jsPDF from "jspdf";
import type { CompanyBranch } from "../types";
import { getCompanyLogoUrl, loadCompanyLogoDataUrl } from "./companyLogos";

export interface CreditFormCompanyProfile {
  id: string;
  code: string;
  legalName: string;
  upperLegalName: string;
  headerAddress: string;
  termsAddress: string;
  phone: string;
  fax?: string;
  email?: string;
  gstNo?: string;
  emblemMain: string;
  emblemSub: string;
  primaryHex: string;
  secondaryHex: string;
  primaryRgb: [number, number, number];
  secondaryRgb: [number, number, number];
}

export function resolveCreditFormCompanyProfile(
  company?: CompanyBranch | null
): CreditFormCompanyProfile {
  const id = String(company?.id || "").trim().toLowerCase();

  if (id === "fb_evening") {
    return {
      id: "fb_evening",
      code: company?.code || "FBES",
      legalName: "F&B Evening Store Pvt. Ltd.",
      upperLegalName: "F&B EVENING STORE PVT. LTD.",
      headerAddress:
        company?.address || "H. Coral Reef, Boduthakurufaanu Magu, Male, Rep. of Maldives",
      termsAddress: "H. Coral Reef, 6th Floor, Boduthakurufaanu Magu, Male', Republic of Maldives",
      phone: company?.phone || "330 3750, 330 0436",
      fax: company?.fax || "334 3803",
      email: company?.email || "info@fnbeve.com",
      gstNo: company?.gstNo || "GST1001FBES",
      emblemMain: "F&B",
      emblemSub: "Evening Store Pvt.Ltd",
      primaryHex: "#f59e0b",
      secondaryHex: "#65a30d",
      primaryRgb: [234, 138, 12],
      secondaryRgb: [101, 163, 13],
    };
  }

  if (id === "city_sales") {
    return {
      id: "city_sales",
      code: company?.code || "CITY",
      legalName: "City Sales Pvt. Ltd.",
      upperLegalName: "CITY SALES PVT. LTD.",
      headerAddress: company?.address || "M.MOOSUM BAHAARU, GROUND FLOOR, MALE",
      termsAddress: "M.MOOSUM BAHAARU, GROUND FLOOR, MALE, Republic of Maldives",
      phone: company?.phone || "+960 756-2022/957-1424",
      fax: company?.fax || "",
      email: company?.email || "sales.citysales@gmail.com",
      gstNo: company?.gstNo || "1142902GST501",
      emblemMain: "CITY",
      emblemSub: "City Sales Pvt. Ltd.",
      primaryHex: "#d97706",
      secondaryHex: "#0f766e",
      primaryRgb: [217, 119, 6],
      secondaryRgb: [15, 118, 110],
    };
  }

  if (id === "fb_fihara") {
    return {
      id: "fb_fihara",
      code: company?.code || "FBEF",
      legalName: "F&B Evening Store Fihara Pvt. Ltd.",
      upperLegalName: "F&B EVENING STORE FIHARA PVT. LTD.",
      headerAddress: company?.address || "Ameenee Magu, Male', Rep. of Maldives",
      termsAddress: "Ameenee Magu, Male', Republic of Maldives",
      phone: company?.phone || "+960 332 4002",
      fax: company?.fax || "",
      email: company?.email || "",
      gstNo: company?.gstNo || "GST1002FBEF",
      emblemMain: "F&B",
      emblemSub: "Evening Store Fihara",
      primaryHex: "#10b981",
      secondaryHex: "#d97706",
      primaryRgb: [16, 185, 129],
      secondaryRgb: [217, 119, 6],
    };
  }

  if (id === "annlee") {
    return {
      id: "annlee",
      code: company?.code || "ANNL",
      legalName: "Annlee Pvt. Ltd.",
      upperLegalName: "ANNLEE PVT. LTD.",
      headerAddress: company?.address || "Hithigas Magu, Hulhumale', Rep. of Maldives",
      termsAddress: "Hithigas Magu, Hulhumale', Republic of Maldives",
      phone: company?.phone || "+960 333 4003",
      fax: company?.fax || "",
      email: company?.email || "",
      gstNo: company?.gstNo || "GST1003ANNL",
      emblemMain: "ANNLEE",
      emblemSub: "Annlee Pvt. Ltd.",
      primaryHex: "#2563eb",
      secondaryHex: "#0891b2",
      primaryRgb: [37, 99, 235],
      secondaryRgb: [8, 145, 178],
    };
  }

  const fallbackName = String(company?.name || "RJ Group of Companies").trim();
  const fallbackAddr = String(company?.address || "Male', Republic of Maldives").trim();
  return {
    id: id || "rjgoc",
    code: String(company?.code || "RJGOC").toUpperCase(),
    legalName: fallbackName,
    upperLegalName: fallbackName.toUpperCase(),
    headerAddress: fallbackAddr,
    termsAddress: fallbackAddr,
    phone: String(company?.phone || "").trim(),
    fax: String(company?.fax || "").trim(),
    email: String(company?.email || "").trim(),
    gstNo: String(company?.gstNo || "").trim(),
    emblemMain: String(company?.code || "RJ").toUpperCase(),
    emblemSub: fallbackName,
    primaryHex: company?.themeHex || "#108056",
    secondaryHex: "#0f172a",
    primaryRgb:
      company?.rgb && company.rgb.length === 3 ? company.rgb : [16, 128, 86],
    secondaryRgb: [15, 23, 42],
  };
}

export function getCreditApplicationTerms(profile: CreditFormCompanyProfile): {
  declarationParagraph: string;
  authorizedPersonsNotice: string;
  openingParagraph: string;
  clauses: string[];
} {
  const c = profile.legalName;
  const cUpper = profile.upperLegalName;

  const declarationParagraph =
    `By your signature below, you agree that any EXTENSION OF CREDIT FOLLOWING APPROVAL OF THIS APPLICATION SHALL BE SUBJECT TO TERMS AND CONDITIONS BELOW, which are part of this Application. You affirm and represent that you are authorized to execute this Credit Application on behalf of the Applicant and that you have read the Terms and Conditions below and that the payments of all accounts will be made by the Applicant within the stated credit terms. The above information is for the purpose of obtaining credit and is warranted by the Applicant to be true. When you sign this Application, ${cUpper} is authorized to conduct whatever credit investigation it deems necessary now and in the future, including personal credit history, to determine, review, increase or collect credit line, and for any other valid business reason.`;

  const authorizedPersonsNotice =
    `The individuals below mentioned are authorized to charge purchases on this account. It is the Customer's responsibility to advise us in writing of all changes. Failure to alert us of all such changes shall render Customer responsible for all purchases charged to the account.`;

  const openingParagraph =
    `The Applicant (also called the "Customer") whose signature appears above, and ${c}, ${profile.termsAddress} (hereinafter called "${c}") agree that the following Terms and Conditions (the "Agreement") will govern any extension of credit by ${c} to the Applicant. This Agreement shall be effective when signed by the Applicant above and accepted by ${c}.`;

  const clauses = [
    `Upon receipt of the goods, Customer should bear all risk of loss or damage to such goods, subject to the normal return/refund policy of ${c} for purchases of the same or substantially similar goods under similar terms, conditions and circumstances.`,
    `Customer agrees to pay in full each invoice listed on the monthly billing statement to ${c}. Payment shall be due within the credit period days from the invoiced date. If not paid, service charge on the past due balance shall accrue from the past due date at a rate 2 % per month, such balance and service charge being the full amount owed.`,
    `If any event of default shall have occurred and be continuing, all of the Customers' payment obligations hereunder shall, at ${c}'s sole discretion, be deemed immediately due and payable.`,
    `If any event of default shall have occurred and be continuing, ${c} shall have the right to discontinue extending credit, and may declare this Agreement terminated with immediate effect and may exercise all such other rights and remedies as ${c} may have under this Agreement and under all applicable laws. Legal costs of recovery of any overdue amounts shall be recoverable by ${c} as debt by the Customer.`,
    `This Agreement shall be valid for one year commencing from the date the Credit Application is accepted by ${c} unless terminated earlier as per this Agreement. The term of this Agreement shall be deemed automatically renewed for an additional 1-year term, unless either the Customer or ${c} gives notice to terminate this Agreement not less than 60 days before the term of this Agreement expires.`,
    `This Agreement should be construed in accordance with the laws of the Republic of Maldives. Any action or proceeding brought by Customer or ${c} arising out of this Agreement shall be brought solely in the courts of the Republic of Maldives.`,
    `This Agreement, including the Credit Application which is an integral part hereof, constitutes the entire agreement between the Customer and ${c} with respect to the subject matter contemplated herein.`,
    `This Agreement shall not be varied or added to by reference, incorporation or otherwise unless such variation or additions have been made by express written agreement between the Customer and ${c} and signed by both. The signing by the Customer of any of ${c}'s documentation shall not imply any modification of the Terms and Conditions contained in this Agreement.`,
  ];

  return {
    declarationParagraph,
    authorizedPersonsNotice,
    openingParagraph,
    clauses,
  };
}

function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildContactLineParts(profile: CreditFormCompanyProfile): {
  plain: string;
  html: string;
} {
  const plainParts: string[] = [];
  const htmlParts: string[] = [];

  if (profile.phone) {
    plainParts.push(`Phone: ${profile.phone}`);
    htmlParts.push(`<span>Phone: ${escapeHtml(profile.phone)}</span>`);
  }
  if (profile.fax) {
    plainParts.push(`Fax: ${profile.fax}`);
    htmlParts.push(`<span>Fax: ${escapeHtml(profile.fax)}</span>`);
  }
  if (profile.email) {
    plainParts.push(`Email: ${profile.email}`);
    htmlParts.push(
      `<span>Email: <a class="contact-email" href="mailto:${escapeHtml(profile.email)}">${escapeHtml(profile.email)}</a></span>`
    );
  } else if (profile.gstNo) {
    plainParts.push(`GST: ${profile.gstNo}`);
    htmlParts.push(`<span>GST: ${escapeHtml(profile.gstNo)}</span>`);
  }

  return {
    plain: plainParts.join("  "),
    html: htmlParts.join(" &nbsp; "),
  };
}

function buildBrandEmblemSvg(profile: CreditFormCompanyProfile): string {
  const mainFontSize = profile.emblemMain.length <= 3 ? 28 : profile.emblemMain.length <= 4 ? 22 : 17;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 78" width="144" height="62" class="brand-emblem" aria-label="${escapeHtml(profile.legalName)} logo">
    <g stroke="#94a3b8" stroke-width="1" fill="none" opacity="0.65">
      <circle cx="90" cy="36" r="28" />
      <ellipse cx="90" cy="36" rx="14" ry="28" />
      <ellipse cx="90" cy="36" rx="28" ry="11" />
      <line x1="62" y1="36" x2="118" y2="36" />
      <line x1="90" y1="8" x2="90" y2="64" />
    </g>
    <text x="90" y="45" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-weight="900" font-size="${mainFontSize}" fill="${escapeHtml(profile.primaryHex)}" stroke="#ffffff" stroke-width="2.5" paint-order="stroke">${escapeHtml(profile.emblemMain)}</text>
    <rect x="26" y="53" width="128" height="17" rx="3" fill="${escapeHtml(profile.secondaryHex)}" />
    <text x="90" y="65" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="9.5" fill="#ffffff">${escapeHtml(profile.emblemSub)}</text>
  </svg>`;
}

/**
 * Generates an official, 3-page A4 interactive Credit Application Form / Credit Term Agreement
 * modeled directly on the F&B Evening Store Pvt. Ltd. credit application reference, dynamically
 * branded for any company in RJ Group (City Sales, F&B Evening Store, F&B Fihara, Annlee).
 */
export function buildCreditApplicationHtml(
  company?: CompanyBranch | null,
  logoDataUrl?: string | null
): string {
  const profile = resolveCreditFormCompanyProfile(company);
  const terms = getCreditApplicationTerms(profile);
  const contact = buildContactLineParts(profile);
  const resolvedLogoSrc = logoDataUrl || getCompanyLogoUrl(profile.id);
  const headerBrandHtml = resolvedLogoSrc
    ? `<img src="${escapeHtml(resolvedLogoSrc)}" alt="${escapeHtml(profile.legalName)} logo" class="brand-logo-img" />`
    : buildBrandEmblemSvg(profile);

  const page2ClausesHtml = terms.clauses
    .slice(0, 4)
    .map((cl, idx) => `<li><span class="clause-num">${idx + 1}.</span><span class="clause-body">${escapeHtml(cl)}</span></li>`)
    .join("\n");

  const page3ClausesHtml = terms.clauses
    .slice(4)
    .map((cl, idx) => `<li><span class="clause-num">${idx + 5}.</span><span class="clause-body">${escapeHtml(cl)}</span></li>`)
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Credit Application Form / Credit Term Agreement — ${escapeHtml(profile.legalName)}</title>
<style>
  :root {
    --accent: ${escapeHtml(profile.primaryHex)};
    --accent2: ${escapeHtml(profile.secondaryHex)};
    --ink: #000000;
    --line: #1f2937;
    --bg: #e2e8f0;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 18px 12px 48px;
    background: var(--bg);
    color: var(--ink);
    font-family: "Times New Roman", Times, Georgia, serif;
    font-size: 13px;
    line-height: 1.42;
  }
  .toolbar {
    max-width: 210mm;
    margin: 0 auto 14px;
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-top: 4px solid var(--accent);
    border-radius: 8px;
    padding: 12px 16px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-family: "Segoe UI", Roboto, Arial, sans-serif;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
  }
  .toolbar-info {
    font-size: 12.5px;
    color: #334155;
  }
  .toolbar-info strong {
    color: #0f172a;
    display: block;
    font-size: 13.5px;
  }
  .toolbar-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .btn-primary {
    background: var(--accent);
    color: #ffffff;
    border: none;
    border-radius: 6px;
    padding: 8px 15px;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    font-family: "Segoe UI", Roboto, Arial, sans-serif;
  }
  .btn-primary:hover { filter: brightness(0.92); }
  .btn-secondary {
    background: #ffffff;
    color: #1e293b;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 8px 13px;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    font-family: "Segoe UI", Roboto, Arial, sans-serif;
  }
  .btn-secondary:hover { background: #f8fafc; }
  .status-banner {
    display: none;
    max-width: 210mm;
    margin: 0 auto 12px;
    padding: 11px 16px;
    border-radius: 7px;
    font-family: "Segoe UI", Roboto, Arial, sans-serif;
    font-size: 13px;
    font-weight: 600;
  }
  .status-banner.success {
    display: block;
    background: #ecfdf5;
    border: 1px solid #10b981;
    color: #065f46;
  }
  .status-banner.error {
    display: block;
    background: #fef2f2;
    border: 1px solid #ef4444;
    color: #991b1b;
  }
  .sheet {
    width: 210mm;
    max-width: 100%;
    min-height: 296mm;
    margin: 0 auto 18px;
    background: #ffffff;
    padding: 11mm 14mm 12mm;
    box-shadow: 0 4px 18px rgba(15, 23, 42, 0.14);
    position: relative;
  }
  .company-header {
    text-align: center;
    margin-bottom: 10px;
  }
  .brand-emblem {
    display: block;
    margin: 0 auto 2px;
  }
  .brand-logo-img {
    display: block;
    margin: 0 auto 4px;
    max-height: 68px;
    max-width: 170px;
    object-fit: contain;
  }
  .company-name {
    margin: 0;
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 0.01em;
    color: #000000;
  }
  .header-rule {
    border: none;
    border-top: 1.2px solid #000000;
    margin: 3px 0 4px;
  }
  .company-address {
    font-size: 13.5px;
    font-weight: 700;
    margin: 0;
  }
  .company-contact {
    font-size: 12px;
    font-weight: 700;
    margin: 2px 0 0;
  }
  .contact-email {
    color: #1d4ed8;
    text-decoration: underline;
  }
  .title-banner-outer {
    border: 2px solid #000000;
    padding: 2px;
    margin: 12px 0 10px;
  }
  .title-banner-inner {
    border: 1px solid #000000;
    text-align: center;
    padding: 5px 10px;
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 0.01em;
  }
  .frame-box {
    border: 2px solid #000000;
    margin-bottom: 10px;
  }
  .section-block {
    padding: 10px 12px 11px;
  }
  .section-block + .section-block {
    border-top: 1.8px solid #000000;
  }
  .section-heading {
    margin: 0 0 8px;
    font-size: 12.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.015em;
  }
  .section-subheading {
    margin: 6px 0 5px;
    font-size: 12.5px;
    font-weight: 400;
  }
  .form-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px 14px;
    margin-bottom: 7px;
  }
  .form-row:last-child {
    margin-bottom: 0;
  }
  .field {
    display: flex;
    align-items: baseline;
    gap: 5px;
    flex: 1 1 0;
    min-width: 140px;
  }
  .field.wide { flex: 1.8 1 0; }
  .field.full { flex: 1 1 100%; }
  .field label {
    white-space: nowrap;
    font-size: 12.5px;
    color: #000000;
  }
  .field input[type="text"],
  .field input[type="tel"],
  .field input[type="email"],
  .field input[type="number"],
  .field input[type="date"] {
    flex: 1 1 auto;
    min-width: 50px;
    width: 100%;
    border: none;
    border-bottom: 1px solid #000000;
    background: transparent;
    font-family: "Times New Roman", Times, Georgia, serif;
    font-size: 12.5px;
    color: #0f172a;
    padding: 1px 4px 2px;
    outline: none;
    transition: background-color 0.15s, border-color 0.15s;
  }
  .field input:focus {
    background: #fefce8;
    border-bottom: 1.5px solid var(--accent);
  }
  .field.invalid input {
    background: #fef2f2;
    border-bottom: 1.8px solid #dc2626;
  }
  .req-mark {
    color: #dc2626;
    font-weight: 700;
  }
  .org-options {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px 18px;
    margin: 4px 0 9px;
  }
  .org-option {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12.5px;
    cursor: pointer;
    user-select: none;
  }
  .org-option input[type="checkbox"] {
    width: 13px;
    height: 13px;
    accent-color: #000000;
    margin: 0;
    cursor: pointer;
  }
  .org-other-wrap {
    display: inline-flex;
    align-items: baseline;
    gap: 5px;
    flex: 1 1 180px;
  }
  .org-other-input {
    flex: 1 1 auto;
    min-width: 90px;
    border: none;
    border-bottom: 1px solid #000000;
    background: transparent;
    font-family: "Times New Roman", Times, Georgia, serif;
    font-size: 12.5px;
    padding: 1px 4px;
    outline: none;
  }
  .org-other-input:focus {
    background: #fefce8;
    border-bottom: 1.5px solid var(--accent);
  }
  .notice-text {
    margin: 2px 0 7px;
    font-size: 11.5px;
    line-height: 1.38;
  }
  .declaration-text {
    margin: 0 0 18px;
    font-size: 12px;
    line-height: 1.42;
    text-align: justify;
  }
  .sig-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 24px;
    margin: 8px 0 10px;
  }
  .sig-col {
    flex: 1 1 200px;
  }
  .sig-input {
    width: 100%;
    border: none;
    border-bottom: 1.2px solid #000000;
    background: transparent;
    font-family: "Times New Roman", Times, Georgia, serif;
    font-size: 13px;
    padding: 2px 4px;
    outline: none;
  }
  .sig-input:focus {
    background: #fefce8;
    border-bottom-color: var(--accent);
  }
  .sig-caption {
    font-size: 12px;
    font-weight: 700;
    margin-top: 3px;
  }
  .seal-label {
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
    padding-left: 12px;
  }
  .office-title {
    margin: 0 0 4px;
    font-size: 12.5px;
    font-weight: 700;
    text-transform: uppercase;
  }
  .office-sub {
    margin: 0 0 8px;
    font-size: 12px;
    font-weight: 400;
    text-transform: uppercase;
  }
  .terms-header {
    text-align: center;
    font-size: 15px;
    font-weight: 700;
    padding: 6px 10px;
    border-bottom: 1.8px solid #000000;
  }
  .terms-body {
    padding: 10px 14px 12px;
    font-size: 12px;
    line-height: 1.44;
    text-align: justify;
  }
  .terms-intro {
    margin: 0 0 9px;
  }
  .terms-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .terms-list li {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    margin-bottom: 7px;
  }
  .terms-list li:last-child {
    margin-bottom: 0;
  }
  .clause-num {
    flex: 0 0 18px;
    text-align: right;
    font-weight: 400;
  }
  .clause-body {
    flex: 1 1 auto;
  }
  .page-tag {
    position: absolute;
    bottom: 6mm;
    right: 14mm;
    font-size: 10px;
    color: #64748b;
    font-family: "Segoe UI", Arial, sans-serif;
  }
  .bottom-actions {
    max-width: 210mm;
    margin: 0 auto;
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    padding: 12px 16px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
  }
  @media (max-width: 720px) {
    body { padding: 8px; }
    .sheet { padding: 14px 12px; min-height: auto; }
    .field { min-width: 100%; }
  }
  @media print {
    @page {
      size: A4 portrait;
      margin: 8mm;
    }
    body {
      background: #ffffff;
      padding: 0;
      margin: 0;
    }
    .toolbar,
    .status-banner,
    .bottom-actions,
    .page-tag,
    .req-mark {
      display: none !important;
    }
    .sheet {
      width: 100%;
      min-height: auto;
      margin: 0;
      padding: 4mm 6mm;
      box-shadow: none;
      page-break-after: always;
      break-after: page;
    }
    .sheet:last-of-type {
      page-break-after: auto;
      break-after: auto;
    }
    .field input:focus,
    .sig-input:focus,
    .org-other-input:focus {
      background: transparent;
      border-bottom-color: #000000;
    }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <div class="toolbar-info">
      <strong>${escapeHtml(profile.legalName)} — Official Credit Application Form</strong>
      Fill directly on the lines below, then click <em>Save &amp; Download Filled Form</em> (for instant ERP import) or <em>Print / Save PDF</em>.
    </div>
    <div class="toolbar-actions">
      <button type="button" class="btn-primary" id="topSaveBtn">Save &amp; Download Filled Form</button>
      <button type="button" class="btn-secondary" id="topPrintBtn">Print / Save PDF</button>
    </div>
  </div>

  <div id="statusBanner" class="status-banner"></div>

  <form id="creditApplicationForm" novalidate>
    <!-- ═══════════════ PAGE 1 ═══════════════ -->
    <section class="sheet" data-page="1">
      <header class="company-header">
        ${headerBrandHtml}
        <h1 class="company-name">${escapeHtml(profile.legalName)}</h1>
        <hr class="header-rule" />
        <p class="company-address">${escapeHtml(profile.headerAddress)}</p>
        ${contact.html ? `<p class="company-contact">${contact.html}</p>` : ""}
      </header>

      <div class="title-banner-outer">
        <div class="title-banner-inner">Credit Application Form / Credit Term Agreement</div>
      </div>

      <div class="frame-box">
        <!-- GENERAL INFORMATION -->
        <div class="section-block">
          <h2 class="section-heading">GENERAL INFORMATION</h2>

          <div class="form-row">
            <div class="field full" id="wrap_name">
              <label for="field_name">Applicant/Company&rsquo;s Name:<span class="req-mark">*</span></label>
              <input id="field_name" data-field="name" type="text" required autocomplete="organization" />
            </div>
          </div>

          <div class="form-row">
            <div class="field wide">
              <label for="field_registrationNumber">Registration Number:</label>
              <input id="field_registrationNumber" data-field="registrationNumber" type="text" />
            </div>
            <div class="field">
              <label for="field_dateEstablished">Date Established:</label>
              <input id="field_dateEstablished" data-field="dateEstablished" type="text" placeholder="DD/MM/YYYY" />
            </div>
          </div>

          <div class="form-row">
            <div class="field full">
              <label for="field_registeredAddress">Registered Address:</label>
              <input id="field_registeredAddress" data-field="registeredAddress" type="text" />
            </div>
          </div>

          <div class="form-row">
            <div class="field full">
              <label for="field_businessAddress">Business Address:</label>
              <input id="field_businessAddress" data-field="businessAddress" type="text" />
            </div>
          </div>

          <div class="form-row">
            <div class="field">
              <label for="field_phone">Telephone:</label>
              <input id="field_phone" data-field="phone" type="tel" />
            </div>
            <div class="field">
              <label for="field_fax">Fax:</label>
              <input id="field_fax" data-field="fax" type="tel" />
            </div>
            <div class="field wide">
              <label for="field_email">E-Mail:</label>
              <input id="field_email" data-field="email" type="email" />
            </div>
          </div>

          <div class="form-row">
            <div class="field full">
              <label for="field_billingAddress">Billing Address, if different from above:</label>
              <input id="field_billingAddress" data-field="billingAddress" type="text" />
            </div>
          </div>

          <div class="form-row">
            <div class="field">
              <label for="field_billingPhone">Telephone:</label>
              <input id="field_billingPhone" data-field="billingPhone" type="tel" />
            </div>
            <div class="field">
              <label for="field_billingFax">Fax:</label>
              <input id="field_billingFax" data-field="billingFax" type="tel" />
            </div>
            <div class="field wide">
              <label for="field_billingEmail">E-Mail:</label>
              <input id="field_billingEmail" data-field="billingEmail" type="email" />
            </div>
          </div>

          <div class="section-subheading">Type of Organization: (Check only one)</div>
          <div class="org-options">
            <label class="org-option">
              <input type="checkbox" name="organizationType" value="Limited Liability Company" />
              <span>Limited Liability Company</span>
            </label>
            <label class="org-option">
              <input type="checkbox" name="organizationType" value="Partnership" />
              <span>Partnership</span>
            </label>
            <label class="org-option">
              <input type="checkbox" name="organizationType" value="Sole Proprietorship" />
              <span>Sole Proprietorship</span>
            </label>
            <span class="org-other-wrap">
              <label class="org-option">
                <input type="checkbox" name="organizationType" value="Other" />
                <span>Other (Please Indicate)</span>
              </label>
              <input id="field_organizationTypeOther" data-field="organizationTypeOther" type="text" class="org-other-input" />
            </span>
          </div>

          <div class="section-subheading">Directors or Proprietors Details:</div>
          ${[1, 2, 3, 4]
            .map(
              (n) => `
          <div class="form-row">
            <div class="field">
              <label for="field_director${n}Name">(${n}) Name:</label>
              <input id="field_director${n}Name" data-field="director${n}Name" type="text" />
            </div>
            <div class="field wide">
              <label for="field_director${n}Address">Address:</label>
              <input id="field_director${n}Address" data-field="director${n}Address" type="text" />
            </div>
          </div>`
            )
            .join("")}
        </div>

        <!-- BANK REFERENCE -->
        <div class="section-block">
          <h2 class="section-heading">BANK REFERENCE</h2>
          <div class="form-row">
            <div class="field">
              <label for="field_bankName">Bank Name:</label>
              <input id="field_bankName" data-field="bankName" type="text" />
            </div>
            <div class="field">
              <label for="field_bankAccountNumber">Account Number:</label>
              <input id="field_bankAccountNumber" data-field="bankAccountNumber" type="text" />
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <label for="field_bankAddress">Address:</label>
              <input id="field_bankAddress" data-field="bankAddress" type="text" />
            </div>
            <div class="field">
              <label for="field_bankContact">Contact:</label>
              <input id="field_bankContact" data-field="bankContact" type="text" />
            </div>
          </div>
          <div class="form-row">
            <div class="field">
              <label for="field_bankPhone">Phone Number:</label>
              <input id="field_bankPhone" data-field="bankPhone" type="tel" />
            </div>
            <div class="field">
              <label for="field_bankEmail">E-Mail:</label>
              <input id="field_bankEmail" data-field="bankEmail" type="email" />
            </div>
          </div>
        </div>

        <!-- TRADE REFERENCE -->
        <div class="section-block">
          <h2 class="section-heading">TRADE REFERENCE</h2>
          ${[1, 2, 3]
            .map(
              (n) => `
          <div class="form-row">
            <div class="field wide">
              <label for="field_trade${n}Supplier">(${n}) Supplier:</label>
              <input id="field_trade${n}Supplier" data-field="trade${n}Supplier" type="text" />
            </div>
            <div class="field">
              <label for="field_trade${n}Contact">Contact Name:</label>
              <input id="field_trade${n}Contact" data-field="trade${n}Contact" type="text" />
            </div>
            <div class="field">
              <label for="field_trade${n}Phone">Phone No:</label>
              <input id="field_trade${n}Phone" data-field="trade${n}Phone" type="tel" />
            </div>
          </div>`
            )
            .join("")}
        </div>
      </div>

      <span class="page-tag">Page 1 of 3</span>
    </section>

    <!-- ═══════════════ PAGE 2 ═══════════════ -->
    <section class="sheet" data-page="2">
      <div class="frame-box">
        <!-- CREDIT LIMIT AND TERMS REQUESTED -->
        <div class="section-block">
          <h2 class="section-heading">CREDIT LIMIT AND TERMS REQUESTED</h2>

          <div class="form-row">
            <div class="field">
              <label for="field_creditLimitDays">Credit Period (No of Days):</label>
              <input id="field_creditLimitDays" data-field="creditLimitDays" type="number" min="0" step="1" />
            </div>
            <div class="field">
              <label for="field_creditLimitAmount">Credit Limit: MVR</label>
              <input id="field_creditLimitAmount" data-field="creditLimitAmount" type="number" min="0" step="any" />
            </div>
          </div>

          <div class="form-row">
            <div class="field">
              <label for="field_minMonthlyPurchase">Minimum Monthly Purchase MVR:</label>
              <input id="field_minMonthlyPurchase" data-field="minMonthlyPurchase" type="number" min="0" step="any" />
            </div>
            <div class="field">
              <label for="field_expectedAnnualPurchase">Expected Annual Purchase MVR:</label>
              <input id="field_expectedAnnualPurchase" data-field="expectedAnnualPurchase" type="number" min="0" step="any" />
            </div>
          </div>

          <div class="section-subheading">Authorized Persons by your Company to Make Purchases</div>
          <p class="notice-text">${escapeHtml(terms.authorizedPersonsNotice)}</p>

          <div class="form-row">
            <div class="field full">
              <label for="field_authorizedPerson1">1.</label>
              <input id="field_authorizedPerson1" data-field="authorizedPerson1" type="text" />
            </div>
          </div>
          <div class="form-row">
            <div class="field full">
              <label for="field_authorizedPerson2">2.</label>
              <input id="field_authorizedPerson2" data-field="authorizedPerson2" type="text" />
            </div>
          </div>

          <div class="form-row">
            <div class="field full">
              <label for="field_accountContactPerson">Person to Contact Regarding this Account:</label>
              <input id="field_accountContactPerson" data-field="accountContactPerson" type="text" />
            </div>
          </div>

          <div class="form-row">
            <div class="field">
              <label for="field_accountContactPhone">Telephone:</label>
              <input id="field_accountContactPhone" data-field="accountContactPhone" type="tel" />
            </div>
            <div class="field">
              <label for="field_accountContactFax">Fax:</label>
              <input id="field_accountContactFax" data-field="accountContactFax" type="tel" />
            </div>
            <div class="field wide">
              <label for="field_accountContactEmail">E-Mail:</label>
              <input id="field_accountContactEmail" data-field="accountContactEmail" type="email" />
            </div>
          </div>
        </div>

        <!-- APPLICANT DECLARATION & SIGNATURE -->
        <div class="section-block">
          <p class="declaration-text">${escapeHtml(terms.declarationParagraph)}</p>

          <div class="sig-grid">
            <div class="sig-col">
              <input id="field_applicantSignature" data-field="applicantSignature" type="text" class="sig-input" />
              <div class="sig-caption">Authorized Signature of Applicant</div>
            </div>
            <div class="sig-col">
              <input id="field_applicantTitle" data-field="applicantTitle" type="text" class="sig-input" />
              <div class="sig-caption">Title</div>
            </div>
          </div>

          <div class="form-row" style="margin-top: 10px;">
            <div class="field">
              <label for="field_applicantName"><strong>Name:</strong></label>
              <input id="field_applicantName" data-field="applicantName" type="text" />
            </div>
            <div class="field">
              <label for="field_applicationDate"><strong>Date:</strong></label>
              <input id="field_applicationDate" data-field="applicationDate" type="text" placeholder="DD/MM/YYYY" />
            </div>
            <span class="seal-label">Seal (if Company)</span>
          </div>
        </div>

        <!-- OFFICE USE ONLY -->
        <div class="section-block">
          <h2 class="office-title">${escapeHtml(profile.upperLegalName)}, USE ONLY</h2>
          <div class="office-sub">APPROVED CREDIT LIMIT AND PERIOD</div>

          <div class="form-row">
            <div class="field">
              <label for="field_approvedBy">Approved By:</label>
              <input id="field_approvedBy" data-field="approvedBy" type="text" />
            </div>
            <div class="field">
              <label for="field_approvedDesignation">Designation:</label>
              <input id="field_approvedDesignation" data-field="approvedDesignation" type="text" />
            </div>
            <div class="field">
              <label for="field_approvedSignature">Signature:</label>
              <input id="field_approvedSignature" data-field="approvedSignature" type="text" />
            </div>
          </div>

          <div class="form-row">
            <div class="field">
              <label for="field_approvedCreditPeriod">Credit Period:</label>
              <input id="field_approvedCreditPeriod" data-field="approvedCreditPeriod" type="number" min="0" step="1" />
            </div>
            <div class="field">
              <label for="field_approvedCreditLimit">Credit Limit:</label>
              <input id="field_approvedCreditLimit" data-field="approvedCreditLimit" type="number" min="0" step="any" />
            </div>
            <div class="field">
              <label for="field_approvedDate">Date:</label>
              <input id="field_approvedDate" data-field="approvedDate" type="text" placeholder="DD/MM/YYYY" />
            </div>
          </div>
        </div>
      </div>

      <!-- TERMS AND CONDITIONS (CLAUSES 1-4) -->
      <div class="frame-box">
        <div class="terms-header">Terms and Conditions</div>
        <div class="terms-body">
          <p class="terms-intro">${escapeHtml(terms.openingParagraph)}</p>
          <ol class="terms-list">
            ${page2ClausesHtml}
          </ol>
        </div>
      </div>

      <span class="page-tag">Page 2 of 3</span>
    </section>

    <!-- ═══════════════ PAGE 3 ═══════════════ -->
    <section class="sheet" data-page="3">
      <div class="frame-box">
        <div class="terms-body" style="padding: 14px 16px 18px;">
          <ol class="terms-list" start="5">
            ${page3ClausesHtml}
          </ol>
        </div>
      </div>

      <span class="page-tag">Page 3 of 3</span>
    </section>

    <div class="bottom-actions">
      <button type="submit" class="btn-primary">Save &amp; Download Filled Form</button>
      <div class="toolbar-actions">
        <button type="button" class="btn-secondary" id="printBtn">Print / Save PDF</button>
        <button type="button" class="btn-secondary" id="clearBtn">Clear Form</button>
      </div>
    </div>
  </form>

  <script type="application/json" id="rjgoc-master-form-data">null</script>
  <script>
    (function () {
      var FORM_TYPE = "customer";
      var FORM_TEMPLATE = "credit-application-v1";
      var COMPANY_ID = ${JSON.stringify(profile.id)};
      var COMPANY_NAME = ${JSON.stringify(profile.legalName)};
      var COMPANY_CODE = ${JSON.stringify(profile.code)};
      var form = document.getElementById("creditApplicationForm");
      var banner = document.getElementById("statusBanner");

      // Single-select behavior for Type of Organization checkboxes
      var orgBoxes = Array.from(document.querySelectorAll('input[name="organizationType"]'));
      orgBoxes.forEach(function (box) {
        box.addEventListener("change", function () {
          if (box.checked) {
            orgBoxes.forEach(function (other) {
              if (other !== box) other.checked = false;
            });
          }
        });
      });

      // Hydrate if reopening a previously saved filled form
      try {
        var dataEl = document.getElementById("rjgoc-master-form-data");
        var saved = dataEl && dataEl.textContent ? JSON.parse(dataEl.textContent) : null;
        if (saved && saved.data) {
          var d = saved.data;
          var flat = Object.assign({}, d, d.creditApplication || {});
          Object.keys(flat).forEach(function (k) {
            var el = document.getElementById("field_" + k);
            if (el && flat[k] !== undefined && flat[k] !== null && typeof flat[k] !== "object") {
              el.value = String(flat[k]);
            }
          });
          if (flat.organizationType) {
            orgBoxes.forEach(function (box) {
              box.checked = box.value === flat.organizationType;
            });
          }
          banner.className = "status-banner success";
          banner.textContent = "Loaded saved Credit Application responses. Review, edit, print, or upload this file in Master Console.";
        }
      } catch (e) {}

      // Enter key jumps to next input field smoothly
      form.addEventListener("keydown", function (e) {
        if (e.key !== "Enter") return;
        var target = e.target;
        if (!target || target.tagName === "BUTTON") return;
        var inputs = Array.from(form.querySelectorAll("input[data-field]"));
        var idx = inputs.indexOf(target);
        if (idx === -1) return;
        e.preventDefault();
        if (idx < inputs.length - 1) {
          inputs[idx + 1].focus();
        }
      });

      function val(key) {
        var el = document.getElementById("field_" + key);
        return el ? String(el.value || "").trim() : "";
      }

      function num(key) {
        var raw = val(key);
        if (!raw) return 0;
        var n = Number(raw.replace(/[^0-9.\\-]/g, ""));
        return Number.isFinite(n) && n > 0 ? n : 0;
      }

      function saveAndDownload(e) {
        if (e) e.preventDefault();
        var nameWrap = document.getElementById("wrap_name");
        if (nameWrap) nameWrap.classList.remove("invalid");

        var applicantName = val("name");
        if (!applicantName) {
          if (nameWrap) nameWrap.classList.add("invalid");
          banner.className = "status-banner error";
          banner.textContent = "Please enter the Applicant/Company's Name before saving.";
          var nameInput = document.getElementById("field_name");
          if (nameInput) {
            nameInput.scrollIntoView({ behavior: "smooth", block: "center" });
            nameInput.focus();
          }
          return;
        }

        var selectedOrg = orgBoxes.find(function (b) { return b.checked; });
        var organizationType = selectedOrg ? selectedOrg.value : "";

        var requestedDays = Math.round(num("creditLimitDays"));
        var requestedAmount = num("creditLimitAmount");
        var approvedDays = Math.round(num("approvedCreditPeriod"));
        var approvedAmount = num("approvedCreditLimit");

        var effectiveDays = approvedDays > 0 ? approvedDays : requestedDays;
        var effectiveAmount = approvedAmount > 0 ? approvedAmount : requestedAmount;
        var primaryAddress = val("registeredAddress") || val("businessAddress") || val("billingAddress");
        var primaryPhone = val("phone") || val("billingPhone") || val("accountContactPhone");
        var primaryEmail = val("email") || val("billingEmail") || val("accountContactEmail");
        var regNo = val("registrationNumber");

        var rawFields = {};
        form.querySelectorAll("input[data-field]").forEach(function (el) {
          var k = el.getAttribute("data-field");
          if (k) rawFields[k] = String(el.value || "").trim();
        });
        rawFields.organizationType = organizationType;

        var data = {
          name: applicantName,
          phone: primaryPhone,
          email: primaryEmail,
          address: primaryAddress,
          gstNo: regNo,
          isCreditCustomer: true,
          creditLimitDays: effectiveDays,
          creditLimitAmount: effectiveAmount,
          creditApplication: rawFields
        };

        var payload = {
          schema: "rjgoc-master-form-v1",
          formType: FORM_TYPE,
          formTemplate: FORM_TEMPLATE,
          companyId: COMPANY_ID,
          companyName: COMPANY_NAME,
          submittedAt: new Date().toISOString(),
          data: data
        };

        // Sync live input values & checkboxes into DOM attributes so the saved HTML stays editable
        form.querySelectorAll("input[data-field]").forEach(function (el) {
          el.setAttribute("value", el.value);
        });
        orgBoxes.forEach(function (box) {
          if (box.checked) box.setAttribute("checked", "checked");
          else box.removeAttribute("checked");
        });

        var dataTag = document.getElementById("rjgoc-master-form-data");
        if (dataTag) {
          dataTag.textContent = JSON.stringify(payload, null, 2).replace(/<\\//g, "<\\\\/");
        }

        var safeApplicant = applicantName.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 32);
        var filename = "FILLED_" + COMPANY_CODE + "_Credit_Application_" + safeApplicant + ".html";

        var htmlOut = "<!DOCTYPE html>\\n" + document.documentElement.outerHTML;
        var blob = new Blob([htmlOut], { type: "text/html;charset=utf-8" });
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);

        banner.className = "status-banner success";
        banner.textContent = 'Saved "' + filename + '". Upload this file in Master Console → Customers to create the credit customer automatically.';
        banner.scrollIntoView({ behavior: "smooth", block: "center" });
      }

      form.addEventListener("submit", saveAndDownload);
      document.getElementById("topSaveBtn").addEventListener("click", saveAndDownload);
      document.getElementById("printBtn").addEventListener("click", function () { window.print(); });
      document.getElementById("topPrintBtn").addEventListener("click", function () { window.print(); });
      document.getElementById("clearBtn").addEventListener("click", function () {
        if (!confirm("Clear all typed entries in this Credit Application Form?")) return;
        form.reset();
        orgBoxes.forEach(function (b) { b.checked = false; });
        banner.className = "status-banner";
        banner.textContent = "";
      });
    })();
  </script>
</body>
</html>`;
}

function drawPdfBrandEmblem(
  doc: jsPDF,
  profile: CreditFormCompanyProfile,
  centerX: number,
  topY: number,
  logoDataUrl?: string | null
) {
  if (logoDataUrl) {
    try {
      const fmt = logoDataUrl.includes("image/png") ? "PNG" : "JPEG";
      const logoW = 26;
      const logoH = 19.4;
      doc.addImage(logoDataUrl, fmt, centerX - logoW / 2, topY, logoW, logoH);
      return;
    } catch {
      /* fall back to vector emblem below */
    }
  }
  const cy = topY + 8.5;
  // Subtle globe crest rings
  doc.setDrawColor(165, 178, 195);
  doc.setLineWidth(0.25);
  doc.circle(centerX, cy, 7.5, "S");
  doc.ellipse(centerX, cy, 3.8, 7.5, "S");
  doc.ellipse(centerX, cy, 7.5, 3, "S");
  doc.line(centerX - 7.5, cy, centerX + 7.5, cy);
  doc.line(centerX, cy - 7.5, centerX, cy + 7.5);

  // Stylized brand monogram
  doc.setFont("times", "bold");
  doc.setFontSize(profile.emblemMain.length <= 3 ? 16 : profile.emblemMain.length <= 4 ? 13 : 10.5);
  doc.setTextColor(profile.primaryRgb[0], profile.primaryRgb[1], profile.primaryRgb[2]);
  doc.text(profile.emblemMain, centerX, cy + 1.8, { align: "center" });

  // Secondary ribbon banner
  const ribbonW = 34;
  const ribbonH = 4.6;
  const ribbonY = topY + 13.5;
  doc.setFillColor(profile.secondaryRgb[0], profile.secondaryRgb[1], profile.secondaryRgb[2]);
  doc.roundedRect(centerX - ribbonW / 2, ribbonY, ribbonW, ribbonH, 0.8, 0.8, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.5);
  doc.setTextColor(255, 255, 255);
  doc.text(profile.emblemSub, centerX, ribbonY + 3.3, { align: "center" });
}

function drawLabeledLine(
  doc: jsPDF,
  x: number,
  y: number,
  width: number,
  label: string
) {
  doc.setFont("times", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(0, 0, 0);
  doc.text(label, x, y);
  const labelW = doc.getTextWidth(label);
  const lineStart = x + labelW + 1.5;
  const lineEnd = x + width;
  if (lineEnd > lineStart + 2) {
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.line(lineStart, y + 0.8, lineEnd, y + 0.8);
  }
}

function drawNumberedClauses(
  doc: jsPDF,
  clauses: string[],
  startNumber: number,
  leftX: number,
  startY: number,
  maxWidth: number,
  fontSize: number,
  lineHeight: number,
  clauseGap: number
): number {
  doc.setFont("times", "normal");
  doc.setFontSize(fontSize);
  doc.setTextColor(0, 0, 0);

  let y = startY;
  const numColW = 7;
  const textW = maxWidth - numColW;

  clauses.forEach((clause, idx) => {
    const numLabel = `${startNumber + idx}.`;
    doc.text(numLabel, leftX + numColW - 2, y, { align: "right" });
    const lines: string[] = doc.splitTextToSize(clause, textW);
    lines.forEach((line, lineIdx) => {
      doc.text(line, leftX + numColW, y + lineIdx * lineHeight);
    });
    y += lines.length * lineHeight + clauseGap;
  });

  return y;
}

/**
 * Generates a ready-to-print 3-page A4 jsPDF document matching the official
 * F&B Evening Store Pvt. Ltd. Credit Application Form / Credit Term Agreement
 * reference layout, dynamically branded for any company.
 */
export async function buildCreditApplicationPdfDoc(
  company?: CompanyBranch | null,
  logoDataUrl?: string | null
): Promise<jsPDF> {
  const { default: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "mm", format: "a4" });
  const profile = resolveCreditFormCompanyProfile(company);
  const terms = getCreditApplicationTerms(profile);
  const contact = buildContactLineParts(profile);
  const resolvedLogo =
    logoDataUrl !== undefined ? logoDataUrl : await loadCompanyLogoDataUrl(profile.id);

  const pageW = doc.internal.pageSize.getWidth(); // 210mm
  const margin = 14;
  const contentW = pageW - margin * 2; // 182mm
  const padX = 4;
  const innerX = margin + padX;
  const innerW = contentW - padX * 2; // 174mm

  // ═════════════════════════ PAGE 1 ═════════════════════════
  drawPdfBrandEmblem(doc, profile, pageW / 2, 7, resolvedLogo);

  doc.setFont("times", "bold");
  doc.setFontSize(17);
  doc.setTextColor(0, 0, 0);
  doc.text(profile.legalName, pageW / 2, 31.5, { align: "center" });

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.35);
  doc.line(margin + 4, 33.2, pageW - margin - 4, 33.2);

  doc.setFont("times", "bold");
  doc.setFontSize(10.5);
  doc.text(profile.headerAddress, pageW / 2, 38.2, { align: "center" });

  if (contact.plain) {
    doc.setFont("times", "bold");
    doc.setFontSize(9.2);
    doc.text(contact.plain, pageW / 2, 43, { align: "center" });
  }

  // Double-bordered Title Box
  const titleY = 48;
  const titleH = 9.5;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.65);
  doc.rect(margin, titleY, contentW, titleH);
  doc.setLineWidth(0.25);
  doc.rect(margin + 0.9, titleY + 0.9, contentW - 1.8, titleH - 1.8);
  doc.setFont("times", "bold");
  doc.setFontSize(12);
  doc.text("Credit Application Form / Credit Term Agreement", pageW / 2, titleY + 6.3, {
    align: "center",
  });

  // Main outer frame on Page 1
  const p1BoxTop = 61;
  const p1BoxBottom = 282;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.65);
  doc.rect(margin, p1BoxTop, contentW, p1BoxBottom - p1BoxTop);

  // --- GENERAL INFORMATION ---
  let y = p1BoxTop + 6.5;
  doc.setFont("times", "bold");
  doc.setFontSize(9.5);
  doc.text("GENERAL INFORMATION", innerX, y);

  y += 7.5;
  drawLabeledLine(doc, innerX, y, innerW, "Applicant/Company's Name:");

  y += 8.2;
  drawLabeledLine(doc, innerX, y, 96, "Registration Number:");
  drawLabeledLine(doc, innerX + 100, y, innerW - 100, "Date Established:");

  y += 8.2;
  drawLabeledLine(doc, innerX, y, innerW, "Registered Address:");

  y += 8.2;
  drawLabeledLine(doc, innerX, y, innerW, "Business Address:");

  y += 8.2;
  drawLabeledLine(doc, innerX, y, 50, "Telephone:");
  drawLabeledLine(doc, innerX + 53, y, 44, "Fax:");
  drawLabeledLine(doc, innerX + 100, y, innerW - 100, "E-Mail:");

  y += 8.2;
  drawLabeledLine(doc, innerX, y, innerW, "Billing Address, if different from above:");

  y += 8.2;
  drawLabeledLine(doc, innerX, y, 50, "Telephone:");
  drawLabeledLine(doc, innerX + 53, y, 44, "Fax:");
  drawLabeledLine(doc, innerX + 100, y, innerW - 100, "E-Mail:");

  y += 8.5;
  doc.setFont("times", "normal");
  doc.setFontSize(9.5);
  doc.text("Type of Organization: (Check only one)", innerX, y);

  y += 6.8;
  doc.text("[  ] Limited Liability Company", innerX, y);
  doc.text("[  ] Partnership", innerX + 49, y);
  doc.text("[  ] Sole Proprietorship", innerX + 78, y);
  drawLabeledLine(doc, innerX + 118, y, innerW - 118, "[  ] Other (Please Indicate)");

  y += 8.2;
  doc.setFont("times", "normal");
  doc.setFontSize(9.5);
  doc.text("Directors or Proprietors Details:", innerX, y);

  for (let i = 1; i <= 4; i++) {
    y += 8.2;
    drawLabeledLine(doc, innerX, y, 68, `(${i}) Name:`);
    drawLabeledLine(doc, innerX + 71, y, innerW - 71, "Address:");
  }

  // Divider before BANK REFERENCE
  const bankTop = 197;
  doc.setLineWidth(0.55);
  doc.line(margin, bankTop, margin + contentW, bankTop);

  y = bankTop + 6.5;
  doc.setFont("times", "bold");
  doc.setFontSize(9.5);
  doc.text("BANK REFERENCE", innerX, y);

  y += 8.2;
  drawLabeledLine(doc, innerX, y, 88, "Bank Name:");
  drawLabeledLine(doc, innerX + 92, y, innerW - 92, "Account Number:");

  y += 8.5;
  drawLabeledLine(doc, innerX, y, 82, "Address:");
  drawLabeledLine(doc, innerX + 86, y, innerW - 86, "Contact:");

  y += 8.5;
  drawLabeledLine(doc, innerX, y, 76, "Phone Number:");
  drawLabeledLine(doc, innerX + 80, y, innerW - 80, "E-Mail:");

  // Divider before TRADE REFERENCE
  const tradeTop = 236;
  doc.setLineWidth(0.55);
  doc.line(margin, tradeTop, margin + contentW, tradeTop);

  y = tradeTop + 6.5;
  doc.setFont("times", "bold");
  doc.setFontSize(9.5);
  doc.text("TRADE REFERENCE", innerX, y);

  for (let i = 1; i <= 3; i++) {
    y += 9.5;
    drawLabeledLine(doc, innerX, y, 68, `(${i}) Supplier:`);
    drawLabeledLine(doc, innerX + 71, y, 54, "Contact Name:");
    drawLabeledLine(doc, innerX + 128, y, innerW - 128, "Phone No:");
  }

  // ═════════════════════════ PAGE 2 ═════════════════════════
  doc.addPage();
  const p2TopBoxTop = 11;

  // --- CREDIT LIMIT AND TERMS REQUESTED ---
  y = p2TopBoxTop + 6;
  doc.setFont("times", "bold");
  doc.setFontSize(9.5);
  doc.text("CREDIT LIMIT AND TERMS REQUESTED", innerX, y);

  y += 7.5;
  drawLabeledLine(doc, innerX, y, 92, "Credit Period (No of Days):");
  drawLabeledLine(doc, innerX + 96, y, innerW - 96, "Credit Limit: MVR");

  y += 7.8;
  drawLabeledLine(doc, innerX, y, 86, "Minimum Monthly Purchase MVR:");
  drawLabeledLine(doc, innerX + 90, y, innerW - 90, "Expected Annual Purchase MVR:");

  y += 7.5;
  doc.setFont("times", "normal");
  doc.setFontSize(9.5);
  doc.text("Authorized Persons by your Company to Make Purchases", innerX, y);

  y += 4.5;
  doc.setFontSize(8.2);
  const authNoticeLines: string[] = doc.splitTextToSize(terms.authorizedPersonsNotice, innerW);
  authNoticeLines.forEach((line, idx) => {
    doc.text(line, innerX, y + idx * 3.5);
  });
  y += authNoticeLines.length * 3.5 + 4.5;

  drawLabeledLine(doc, innerX, y, innerW, "1.");
  y += 7.2;
  drawLabeledLine(doc, innerX, y, innerW, "2.");
  y += 7.2;
  drawLabeledLine(doc, innerX, y, innerW, "Person to Contact Regarding this Account:");
  y += 7.2;
  drawLabeledLine(doc, innerX, y, 50, "Telephone:");
  drawLabeledLine(doc, innerX + 53, y, 44, "Fax:");
  drawLabeledLine(doc, innerX + 100, y, innerW - 100, "E-Mail:");

  // Divider before Declaration & Signature
  const declTop = y + 4.5;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.55);
  doc.line(margin, declTop, margin + contentW, declTop);

  y = declTop + 5.2;
  doc.setFont("times", "normal");
  doc.setFontSize(8.6);
  const declLines: string[] = doc.splitTextToSize(terms.declarationParagraph, innerW);
  declLines.forEach((line, idx) => {
    doc.text(line, innerX, y + idx * 3.65);
  });

  const sigLineY = y + declLines.length * 3.65 + 8.5;
  doc.setLineWidth(0.3);
  doc.line(innerX, sigLineY, innerX + 68, sigLineY);
  doc.line(innerX + 78, sigLineY, innerX + 146, sigLineY);
  doc.setFont("times", "bold");
  doc.setFontSize(9.2);
  doc.text("Authorized Signature of Applicant", innerX, sigLineY + 4);
  doc.text("Title", innerX + 78, sigLineY + 4);

  const nameRowY = sigLineY + 10.5;
  drawLabeledLine(doc, innerX, nameRowY, 56, "Name:");
  drawLabeledLine(doc, innerX + 60, nameRowY, 54, "Date:");
  doc.setFont("times", "bold");
  doc.setFontSize(9.2);
  doc.text("Seal (if Company)", innerX + 126, nameRowY);

  // Divider before OFFICE USE ONLY
  const officeTop = nameRowY + 4.8;
  doc.setLineWidth(0.55);
  doc.line(margin, officeTop, margin + contentW, officeTop);

  y = officeTop + 5.5;
  doc.setFont("times", "bold");
  doc.setFontSize(9.5);
  doc.text(`${profile.upperLegalName}, USE ONLY`, innerX, y);

  y += 5.5;
  doc.setFont("times", "normal");
  doc.setFontSize(9);
  doc.text("APPROVED CREDIT LIMIT AND PERIOD", innerX, y);

  y += 7.5;
  drawLabeledLine(doc, innerX, y, 56, "Approved By:");
  drawLabeledLine(doc, innerX + 59, y, 56, "Designation:");
  drawLabeledLine(doc, innerX + 118, y, innerW - 118, "Signature:");

  y += 7.8;
  drawLabeledLine(doc, innerX, y, 56, "Credit Period:");
  drawLabeledLine(doc, innerX + 59, y, 56, "Credit Limit:");
  drawLabeledLine(doc, innerX + 118, y, innerW - 118, "Date:");

  const p2TopBoxBottom = y + 4.5;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.65);
  doc.rect(margin, p2TopBoxTop, contentW, p2TopBoxBottom - p2TopBoxTop);

  // --- TERMS AND CONDITIONS BOX (Page 2 Bottom: Clauses 1-4) ---
  const termsBoxTop = p2TopBoxBottom + 3.5;
  const termsHeaderBottom = termsBoxTop + 8;
  doc.setLineWidth(0.5);
  doc.line(margin, termsHeaderBottom, margin + contentW, termsHeaderBottom);
  doc.setFont("times", "bold");
  doc.setFontSize(11.5);
  doc.text("Terms and Conditions", pageW / 2, termsBoxTop + 5.5, { align: "center" });

  y = termsHeaderBottom + 5;
  doc.setFont("times", "normal");
  doc.setFontSize(8.6);
  const introLines: string[] = doc.splitTextToSize(terms.openingParagraph, innerW);
  introLines.forEach((line, idx) => {
    doc.text(line, innerX, y + idx * 3.65);
  });
  y += introLines.length * 3.65 + 3;

  const termsEndY = drawNumberedClauses(
    doc,
    terms.clauses.slice(0, 4),
    1,
    innerX,
    y,
    innerW,
    8.5,
    3.6,
    2.4
  );
  const termsBoxBottom = Math.min(Math.max(termsEndY + 3, 282), 287);
  doc.setLineWidth(0.65);
  doc.rect(margin, termsBoxTop, contentW, termsBoxBottom - termsBoxTop);

  // ═════════════════════════ PAGE 3 ═════════════════════════
  doc.addPage();
  const p3BoxTop = 14;
  const p3ContentStartY = p3BoxTop + 9;
  const p3EndY = drawNumberedClauses(
    doc,
    terms.clauses.slice(4),
    5,
    innerX,
    p3ContentStartY,
    innerW,
    9.5,
    4.3,
    4
  );
  const p3BoxBottom = Math.max(p3EndY + 8, 102);

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.65);
  doc.rect(margin, p3BoxTop, contentW, p3BoxBottom - p3BoxTop);

  return doc;
}

export async function downloadCreditApplicationPdf(
  company?: CompanyBranch | null
): Promise<void> {
  const profile = resolveCreditFormCompanyProfile(company);
  const doc = await buildCreditApplicationPdfDoc(company);
  doc.save(`${profile.code}_Credit_Application_Form.pdf`);
}
