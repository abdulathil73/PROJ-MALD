import type jsPDF from "jspdf";
import type { CompanyBranch } from "../types";
import {
  buildCreditApplicationHtml,
  buildCreditApplicationPdfDoc,
  downloadCreditApplicationPdf,
  resolveCreditFormCompanyProfile,
} from "./creditApplicationForm";

export {
  buildCreditApplicationHtml,
  buildCreditApplicationPdfDoc,
  downloadCreditApplicationPdf,
  resolveCreditFormCompanyProfile,
};

export type MasterFormType = "customer" | "supplier" | "user";
export type CustomerFormVariant = "credit" | "cash";

interface FormFieldSpec {
  label: string;
  hint?: string;
  halfWidth?: boolean;
  tall?: boolean;
}

const CUSTOMER_CASH_FIELDS: FormFieldSpec[] = [
  { label: "Company / Customer Name *", hint: "Full legal or business name" },
  { label: "Contact Number *", hint: "e.g. +960 777 0000", halfWidth: true },
  { label: "WhatsApp Number", hint: "e.g. +960 777 0000", halfWidth: true },
  { label: "Viber Number", hint: "e.g. +960 777 0000", halfWidth: true },
  { label: "Email Address", hint: "For invoices & receipts", halfWidth: true },
  { label: "Full Address *", hint: "Street, Island / City, Postal Code", tall: true },
  { label: "GST / TIN No", hint: "Tax registration number", halfWidth: true },
];

const CUSTOMER_CREDIT_FIELDS: FormFieldSpec[] = [
  { label: "Company / Customer Name *", hint: "Full legal or business name" },
  { label: "Phone / Mobile *", hint: "e.g. +960 777 0000", halfWidth: true },
  { label: "Email Address", hint: "For invoices & credit statements", halfWidth: true },
  { label: "Full Address *", hint: "Street, Island / City, Postal Code", tall: true },
  { label: "GST / TIN No", hint: "Tax registration number", halfWidth: true },
  { label: "Credit Limit Days *", hint: "e.g. 15 / 30 / 45 days", halfWidth: true },
  { label: "Credit Limit Amount (MVR) *", hint: "e.g. 50000", halfWidth: true },
];

const SUPPLIER_FIELDS: FormFieldSpec[] = [
  { label: "Company / Supplier Name *", hint: "Full vendor legal name" },
  { label: "Phone / Mobile *", hint: "e.g. +960 333 0000", halfWidth: true },
  { label: "Email Address", hint: "Accounts / orders email", halfWidth: true },
  { label: "Full Address *", hint: "Street, Island / City, Country", tall: true },
  { label: "GST / TIN No", hint: "Tax registration number", halfWidth: true },
  { label: "Currency (MVR / USD)", hint: "Write MVR or USD", halfWidth: true },
  { label: "Credit Limit Days", hint: "e.g. 30", halfWidth: true },
  { label: "Credit Limit Amount", hint: "e.g. 100000", halfWidth: true },
];

const EMPLOYEE_SECTIONS: { heading: string; fields: FormFieldSpec[] }[] = [
  {
    heading: "1. BASIC & ROLE INFORMATION",
    fields: [
      { label: "Full Name *", halfWidth: true },
      { label: "Employee ID (Optional)", halfWidth: true },
      { label: "Role / Designation", hint: "Staff / Cashier / Accountant / Manager / Worker", halfWidth: true },
      { label: "Responsibility / Department", halfWidth: true },
      { label: "Date of Birth (YYYY-MM-DD)", halfWidth: true },
      { label: "Date of Join (YYYY-MM-DD)", halfWidth: true },
      { label: "Date of Rejoin (YYYY-MM-DD)", halfWidth: true },
      { label: "Preferred Username (Optional)", halfWidth: true },
    ],
  },
  {
    heading: "2. IDENTITY, PERMIT & MEDICAL DOCUMENTS (YYYY-MM-DD)",
    fields: [
      { label: "Passport Number", halfWidth: true },
      { label: "Passport Issue / Expiry Date", hint: "Issue: ____  Expiry: ____", halfWidth: true },
      { label: "Work Permit Number", halfWidth: true },
      { label: "Work Permit Issue / Expiry Date", hint: "Issue: ____  Expiry: ____", halfWidth: true },
      { label: "Visa Number", halfWidth: true },
      { label: "Visa Issue / Expiry Date", hint: "Issue: ____  Expiry: ____", halfWidth: true },
      { label: "Insurance Number", halfWidth: true },
      { label: "Insurance Issue / Expiry Date", hint: "Issue: ____  Expiry: ____", halfWidth: true },
      { label: "Health / Medical Number", halfWidth: true },
      { label: "Health / Medical Issue / Expiry Date", hint: "Issue: ____  Expiry: ____", halfWidth: true },
    ],
  },
  {
    heading: "3. SALARY & PAYROLL (OPTIONAL - FOR HR USE)",
    fields: [
      { label: "Basic Salary", halfWidth: true },
      { label: "Allowances", halfWidth: true },
      { label: "Overtime", halfWidth: true },
    ],
  },
];

export async function downloadBlankMasterFormPdf(
  formType: MasterFormType,
  company?: CompanyBranch | null,
  customerVariant: CustomerFormVariant = "credit"
): Promise<void> {
  if (formType === "customer" && customerVariant === "credit") {
    await downloadCreditApplicationPdf(company);
    return;
  }

  const { default: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 14;
  const contentW = pageW - margin * 2;
  const accentRgb: [number, number, number] =
    company?.rgb && company.rgb.length === 3 ? company.rgb : [16, 128, 86];

  const titleMap: Record<MasterFormType, string> = {
    customer:
      customerVariant === "cash"
        ? "CUSTOMER REGISTRATION FORM (CASH / NO CREDIT)"
        : "CUSTOMER REGISTRATION FORM (CREDIT FACILITY)",
    supplier: "SUPPLIER / VENDOR REGISTRATION FORM",
    user: "EMPLOYEE / USER REGISTRATION FORM",
  };

  // Top Header Banner
  doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  doc.rect(0, 0, pageW, 28, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text((company?.name || "RJ GROUP TRADING").toUpperCase(), margin, 11);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const subLine = [company?.address, company?.phone, company?.gstNo ? `GST: ${company.gstNo}` : ""]
    .filter(Boolean)
    .join("  |  ");
  if (subLine) doc.text(subLine, margin, 17);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(titleMap[formType], margin, 24);

  // Instructions bar
  doc.setFillColor(245, 247, 250);
  doc.setDrawColor(215, 222, 232);
  doc.roundedRect(margin, 32, contentW, 11, 2, 2, "FD");
  doc.setTextColor(60, 72, 88);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text(
    "Instructions: Please fill in CAPITAL LETTERS (digitally or by hand) and return as a PDF or clear photo.",
    margin + 3,
    37
  );
  doc.text(
    "Fields marked with (*) are required. Once returned, upload this form in Master Console to auto-create the record.",
    margin + 3,
    41.2
  );

  let y = 49;

  // Explicit Account Type Stamp for Customer Forms so AI reliably distinguishes Credit vs Cash/No-Credit
  if (formType === "customer") {
    const isCredit = customerVariant === "credit";
    doc.setFillColor(isCredit ? 254 : 239, isCredit ? 243 : 246, isCredit ? 199 : 255);
    doc.setDrawColor(isCredit ? 217 : 59, isCredit ? 119 : 130, isCredit ? 6 : 246);
    doc.roundedRect(margin, y - 2, contentW, 9, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(isCredit ? 146 : 30, isCredit ? 64 : 64, isCredit ? 14 : 175);
    doc.text(
      isCredit
        ? "ACCOUNT TYPE: CREDIT CUSTOMER  |  CREDIT FACILITY: ENABLED (Fill Credit Days & Credit Limit below)"
        : "ACCOUNT TYPE: CASH / NON-CREDIT CUSTOMER  |  CREDIT FACILITY: NOT REQUESTED (NO CREDIT)",
      margin + 3,
      y + 3.8
    );
    y += 13;
  }

  const renderFieldList = (fields: FormFieldSpec[]) => {
    let i = 0;
    while (i < fields.length) {
      const f = fields[i];
      const next = fields[i + 1];
      const boxH = f.tall ? 17 : 10.5;

      if (f.halfWidth && next?.halfWidth) {
        const colW = (contentW - 6) / 2;
        drawFieldBox(doc, margin, y, colW, boxH, f);
        drawFieldBox(doc, margin + colW + 6, y, colW, boxH, next);
        y += boxH + 6.5;
        i += 2;
      } else {
        const w = f.halfWidth ? (contentW - 6) / 2 : contentW;
        drawFieldBox(doc, margin, y, w, boxH, f);
        y += boxH + 6.5;
        i += 1;
      }
    }
  };

  if (formType === "customer") {
    renderFieldList(customerVariant === "cash" ? CUSTOMER_CASH_FIELDS : CUSTOMER_CREDIT_FIELDS);
  } else if (formType === "supplier") {
    renderFieldList(SUPPLIER_FIELDS);
  } else {
    for (const section of EMPLOYEE_SECTIONS) {
      doc.setFillColor(238, 244, 241);
      doc.rect(margin, y - 1, contentW, 6.5, "F");
      doc.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.text(section.heading, margin + 2.5, y + 3.5);
      y += 9;
      renderFieldList(section.fields);
      y += 2;
    }
  }

  // Signature Footer
  const sigY = Math.min(Math.max(y + 8, 255), 272);
  doc.setDrawColor(170, 180, 195);
  doc.line(margin, sigY, margin + 62, sigY);
  doc.line(pageW - margin - 62, sigY, pageW - margin, sigY);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(90, 100, 115);
  doc.text("Applicant / Authorized Signature", margin, sigY + 4.5);
  doc.text("Date & Stamp", pageW - margin - 62, sigY + 4.5);

  const safeCode = (company?.code || "RJGOC").toUpperCase();
  const fileNames: Record<MasterFormType, string> = {
    customer:
      customerVariant === "cash"
        ? `${safeCode}_Customer_Form_Cash_NoCredit.pdf`
        : `${safeCode}_Customer_Form_Credit.pdf`,
    supplier: `${safeCode}_Supplier_Registration_Form.pdf`,
    user: `${safeCode}_Employee_Registration_Form.pdf`,
  };
  doc.save(fileNames[formType]);
}

function drawFieldBox(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  field: FormFieldSpec
) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(35, 45, 60);
  doc.text(field.label, x, y);

  if (field.hint) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(135, 145, 160);
    const labelW = doc.getTextWidth(field.label);
    if (labelW + 5 < w) {
      doc.text(`(${field.hint})`, x + labelW + 2, y);
    }
  }

  doc.setDrawColor(165, 178, 195);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(x, y + 1.8, w, h, 1.5, 1.5, "FD");
}

/** Compress large photos client-side so upload + Gemini AI parsing stays super fast (<2s). */
export async function compressImageToBase64(
  file: File,
  maxDim = 1600,
  quality = 0.82
): Promise<{ base64Data: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error("Canvas unavailable"));
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        URL.revokeObjectURL(url);
        resolve({ base64Data: dataUrl, mimeType: "image/jpeg" });
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to read image file"));
    };
    img.src = url;
  });
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

/** Instant 0ms local CSV parser (key,value pairs or 2-row header/value CSV). */
export function parseCsvMasterForm(
  formType: MasterFormType,
  csvText: string
): Record<string, any> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return {};

  const map: Record<string, string> = {};
  const splitRow = (line: string) =>
    line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));

  if (lines.length >= 2 && splitRow(lines[0]).length > 2) {
    // Header row + value row format
    const headers = splitRow(lines[0]);
    const values = splitRow(lines[1]);
    headers.forEach((h, idx) => {
      map[h.toLowerCase().replace(/[^a-z0-9]/g, "")] = values[idx] || "";
    });
  } else {
    // Key,Value format
    lines.forEach((l) => {
      const [k, ...rest] = splitRow(l);
      if (k) map[k.toLowerCase().replace(/[^a-z0-9]/g, "")] = rest.join(", ").trim();
    });
  }

  const pick = (...keys: string[]) => {
    for (const k of keys) {
      if (map[k]) return map[k];
    }
    return "";
  };

  if (formType === "customer" || formType === "supplier") {
    return {
      name: pick("name", "customername", "suppliername", "companyname", "companycustomername", "companysuppliername"),
      phone: pick("contactnumber", "phone", "mobile", "phonemobile", "phonenumber", "contact"),
      ...(formType === "customer"
        ? {
            whatsappNumber: pick("whatsappnumber", "whatsapp", "whatsappno", "wa"),
            viberNumber: pick("vibernumber", "viber", "viberno"),
          }
        : {}),
      email: pick("email", "emailaddress"),
      address: pick("address", "fulladdress"),
      gstNo: pick("gstno", "gst", "tin", "gsttinno", "taxid"),
      currency: (pick("currency") || "MVR").toUpperCase() === "USD" ? "USD" : "MVR",
      creditLimitDays: Number(pick("creditlimitdays", "creditdays") || 0) || 0,
      creditLimitAmount: Number(pick("creditlimitamount", "creditlimit") || 0) || 0,
    };
  }

  const basic = Number(pick("basicsalary", "basic") || 0) || 0;
  const allowances = Number(pick("allowances", "allowance") || 0) || 0;
  const overtime = Number(pick("overtime", "ot") || 0) || 0;
  return {
    employeeId: pick("employeeid", "empid"),
    employeeName: pick("employeename", "fullname", "name"),
    username: pick("username", "loginid"),
    role: pick("role", "designation") || "Staff",
    responsibility: pick("responsibility", "department"),
    dateOfBirth: pick("dateofbirth", "dob"),
    dateOfJoin: pick("dateofjoin", "doj", "joiningdate"),
    dateOfRejoin: pick("dateofrejoin", "rejoindate"),
    passportNumber: pick("passportnumber", "passportno"),
    passportIssue: pick("passportissue", "passportissuedate"),
    passportExpiry: pick("passportexpiry", "passportexpirydate"),
    workPermitNumber: pick("workpermitnumber", "workpermitno"),
    workPermitIssue: pick("workpermitissue"),
    workPermitExpiry: pick("workpermitexpiry"),
    visaNumber: pick("visanumber", "visano"),
    visaIssue: pick("visaissue"),
    visaExpiry: pick("visaexpiry"),
    insuranceNumber: pick("insurancenumber", "insuranceno"),
    insuranceIssue: pick("insuranceissue"),
    insuranceExpiry: pick("insuranceexpiry"),
    healthMedicalNumber: pick("healthmedicalnumber", "medicalnumber"),
    healthMedicalIssue: pick("healthmedicalissue"),
    healthMedicalExpiry: pick("healthmedicalexpiry"),
    basicSalary: basic,
    allowances,
    overtime,
    totalSalary: basic + allowances + overtime,
  };
}

// ─── INTERACTIVE DIGITAL HTML FORM (GOOGLE FORMS STYLE) ─────────────────────

function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface DigitalField {
  key: string;
  question: string;
  helper?: string;
  type: "text" | "tel" | "email" | "number" | "date" | "textarea" | "select";
  placeholder?: string;
  required?: boolean;
  options?: string[];
  defaultValue?: string;
  creditOnly?: boolean;
}

interface DigitalSection {
  title?: string;
  description?: string;
  fields: DigitalField[];
}

function getDigitalFormSections(
  formType: MasterFormType,
  customerVariant: CustomerFormVariant
): DigitalSection[] {
  if (formType === "customer") {
    return [
      {
        fields: [
          {
            key: "name",
            question: "What is the Company / Customer Name?",
            helper: "Enter the full legal or business name.",
            type: "text",
            placeholder: "Your answer",
            required: true,
          },
          {
            key: "phone",
            question: "Contact Number",
            helper: "Primary phone / mobile number (e.g. +960 777 0000).",
            type: "tel",
            placeholder: "e.g. +960 777 0000",
            required: true,
          },
          {
            key: "whatsappNumber",
            question: "WhatsApp Number",
            helper: "WhatsApp contact number for invoices & updates (e.g. +960 777 0000).",
            type: "tel",
            placeholder: "e.g. +960 777 0000",
          },
          {
            key: "viberNumber",
            question: "Viber Number",
            helper: "Viber contact number for bills & notifications (e.g. +960 777 0000).",
            type: "tel",
            placeholder: "e.g. +960 777 0000",
          },
          {
            key: "email",
            question: "What is the Email Address?",
            helper: "Used for invoices, receipts, and account statements.",
            type: "email",
            placeholder: "name@company.com",
          },
          {
            key: "address",
            question: "What is the Full Address?",
            helper: "Street, Building, Island / City, Postal Code.",
            type: "textarea",
            placeholder: "Your answer",
            required: true,
          },
          {
            key: "gstNo",
            question: "What is the GST / TIN Registration Number?",
            helper: "Optional tax registration number.",
            type: "text",
            placeholder: "e.g. 1059384GST501",
          },
          {
            key: "creditLimitDays",
            question: "What is the requested Credit Limit Days?",
            helper: "Number of credit days (e.g. 15, 30, 45).",
            type: "number",
            placeholder: "e.g. 30",
            required: customerVariant === "credit",
            creditOnly: true,
          },
          {
            key: "creditLimitAmount",
            question: "What is the requested Credit Limit Amount (MVR)?",
            helper: "Maximum credit limit amount in MVR (e.g. 50000).",
            type: "number",
            placeholder: "e.g. 50000",
            required: customerVariant === "credit",
            creditOnly: true,
          },
        ],
      },
    ];
  }

  if (formType === "supplier") {
    return [
      {
        fields: [
          {
            key: "name",
            question: "What is the Company / Supplier Name?",
            helper: "Enter the full vendor legal or trade name.",
            type: "text",
            placeholder: "Your answer",
            required: true,
          },
          {
            key: "phone",
            question: "What is the Phone / Mobile Number?",
            helper: "Primary contact number (e.g. +960 333 0000).",
            type: "tel",
            placeholder: "e.g. +960 333 0000",
            required: true,
          },
          {
            key: "email",
            question: "What is the Accounts / Orders Email Address?",
            type: "email",
            placeholder: "accounts@supplier.com",
          },
          {
            key: "address",
            question: "What is the Full Address?",
            helper: "Street, Island / City, Country.",
            type: "textarea",
            placeholder: "Your answer",
            required: true,
          },
          {
            key: "gstNo",
            question: "What is the GST / TIN Registration Number?",
            type: "text",
            placeholder: "e.g. 1059384757",
          },
          {
            key: "currency",
            question: "What is the Billing Currency?",
            type: "select",
            options: ["MVR", "USD"],
            defaultValue: "MVR",
          },
          {
            key: "creditLimitDays",
            question: "What are the Credit Limit Days? (Optional)",
            helper: "Payment terms in days (e.g. 30). Leave blank or 0 for cash.",
            type: "number",
            placeholder: "e.g. 30",
          },
          {
            key: "creditLimitAmount",
            question: "What is the Credit Limit Amount? (Optional)",
            helper: "Maximum supplier credit limit.",
            type: "number",
            placeholder: "e.g. 100000",
          },
        ],
      },
    ];
  }

  return [
    {
      title: "1. Basic & Role Information",
      description: "Employee personal, role, and login details.",
      fields: [
        {
          key: "employeeName",
          question: "What is the Employee's Full Name?",
          type: "text",
          placeholder: "Full legal name",
          required: true,
        },
        {
          key: "employeeId",
          question: "Employee ID (Optional)",
          helper: "Leave blank to auto-generate (e.g. EMP-003).",
          type: "text",
          placeholder: "e.g. EMP-005",
        },
        {
          key: "role",
          question: "What is the Role / Designation?",
          type: "select",
          options: ["Staff", "Cashier", "Accountant", "Manager", "Data-Entry", "Worker", "General-Manager", "Owner"],
          defaultValue: "Staff",
        },
        {
          key: "responsibility",
          question: "What is the Responsibility / Department?",
          type: "text",
          placeholder: "e.g. Sales Counter, Warehouse, Accounts",
        },
        {
          key: "username",
          question: "Preferred Login Username (Optional)",
          helper: "Leave blank to auto-generate from the employee's name.",
          type: "text",
          placeholder: "e.g. ahmed",
        },
        {
          key: "dateOfBirth",
          question: "Date of Birth",
          type: "date",
        },
        {
          key: "dateOfJoin",
          question: "Date of Join",
          type: "date",
        },
        {
          key: "dateOfRejoin",
          question: "Date of Rejoin (Optional)",
          type: "date",
        },
      ],
    },
    {
      title: "2. Identity, Permit & Medical Documents",
      description: "Optional document numbers and issue/expiry dates.",
      fields: [
        { key: "passportNumber", question: "Passport Number", type: "text", placeholder: "Your answer" },
        { key: "passportIssue", question: "Passport Issue Date", type: "date" },
        { key: "passportExpiry", question: "Passport Expiry Date", type: "date" },
        { key: "workPermitNumber", question: "Work Permit Number", type: "text", placeholder: "Your answer" },
        { key: "workPermitIssue", question: "Work Permit Issue Date", type: "date" },
        { key: "workPermitExpiry", question: "Work Permit Expiry Date", type: "date" },
        { key: "visaNumber", question: "Visa Number", type: "text", placeholder: "Your answer" },
        { key: "visaIssue", question: "Visa Issue Date", type: "date" },
        { key: "visaExpiry", question: "Visa Expiry Date", type: "date" },
        { key: "insuranceNumber", question: "Insurance Number", type: "text", placeholder: "Your answer" },
        { key: "insuranceIssue", question: "Insurance Issue Date", type: "date" },
        { key: "insuranceExpiry", question: "Insurance Expiry Date", type: "date" },
        { key: "healthMedicalNumber", question: "Health / Medical Number", type: "text", placeholder: "Your answer" },
        { key: "healthMedicalIssue", question: "Health / Medical Issue Date", type: "date" },
        { key: "healthMedicalExpiry", question: "Health / Medical Expiry Date", type: "date" },
      ],
    },
    {
      title: "3. Salary & Payroll (Optional — HR Use)",
      description: "Total salary is calculated automatically.",
      fields: [
        { key: "basicSalary", question: "Basic Salary", type: "number", placeholder: "0" },
        { key: "allowances", question: "Allowances", type: "number", placeholder: "0" },
        { key: "overtime", question: "Overtime", type: "number", placeholder: "0" },
      ],
    },
  ];
}

/**
 * Builds the self-contained interactive HTML for any blank Master Form (Customer, Supplier, Employee).
 */
export function buildBlankDigitalFormHtml(
  formType: MasterFormType,
  company?: CompanyBranch | null,
  customerVariant: CustomerFormVariant = "credit"
): string {
  if (formType === "customer" && customerVariant === "credit") {
    return buildCreditApplicationHtml(company);
  }

  const companyName = company?.name || "RJ GROUP TRADING";
  const companyCode = (company?.code || "RJGOC").toUpperCase();
  const companyId = company?.id || "";
  const accentHex = company?.themeHex || "#108056";
  const subLine = [company?.address, company?.phone, company?.gstNo ? `GST: ${company.gstNo}` : ""]
    .filter(Boolean)
    .join("  •  ");

  const formTitleMap: Record<MasterFormType, string> = {
    customer:
      customerVariant === "cash"
        ? "New Customer Registration Form (Cash / No Credit)"
        : "New Customer Registration Form (Credit Facility)",
    supplier: "New Supplier Registration Form",
    user: "New Employee / User Registration Form",
  };

  const sections = getDigitalFormSections(formType, customerVariant);

  const renderFieldHtml = (f: DigitalField) => {
    const reqStar = f.required ? ` <span class="req">*</span>` : "";
    const helperHtml = f.helper ? `<div class="helper">${escapeHtml(f.helper)}</div>` : "";
    const creditAttr = f.creditOnly ? ` data-credit-only="true"` : "";
    const hiddenStyle = f.creditOnly && customerVariant === "cash" ? ` style="display:none"` : "";

    let inputHtml = "";
    if (f.type === "textarea") {
      inputHtml = `<textarea id="field_${f.key}" data-field="${f.key}" rows="3" placeholder="${escapeHtml(f.placeholder || "Your answer")}"${f.required ? " required" : ""}></textarea>`;
    } else if (f.type === "select") {
      const opts = (f.options || [])
        .map(
          (o) =>
            `<option value="${escapeHtml(o)}"${o === f.defaultValue ? " selected" : ""}>${escapeHtml(o)}</option>`
        )
        .join("");
      inputHtml = `<select id="field_${f.key}" data-field="${f.key}"${f.required ? " required" : ""}>${opts}</select>`;
    } else {
      const extra = f.type === "number" ? ` min="0" step="any"` : "";
      inputHtml = `<input id="field_${f.key}" data-field="${f.key}" type="${f.type}" placeholder="${escapeHtml(f.placeholder || "")}"${extra}${f.required ? " required" : ""} />`;
    }

    return `
      <div class="card question-card"${creditAttr}${hiddenStyle}>
        <label class="question-label" for="field_${f.key}">${escapeHtml(f.question)}${reqStar}</label>
        ${helperHtml}
        ${inputHtml}
        <div class="field-error" data-error-for="${f.key}">This field is required.</div>
      </div>`;
  };

  // Account type is fixed by the button used to download the form (New Customer = cash,
  // Customer Credit = credit), so it is not asked. A hidden radio keeps the save/upload logic unchanged.
  const accountTypeCardHtml =
    formType === "customer"
      ? `
      <div hidden aria-hidden="true">
        <input type="radio" name="accountType" value="${customerVariant}" checked tabindex="-1" />
      </div>`
      : "";

  const sectionsHtml = sections
    .map((sec) => {
      const header = sec.title
        ? `
        <div class="section-banner">
          <div class="section-title">${escapeHtml(sec.title)}</div>
          ${sec.description ? `<div class="section-desc">${escapeHtml(sec.description)}</div>` : ""}
        </div>`
        : "";
      return header + sec.fields.map(renderFieldHtml).join("\n");
    })
    .join("\n");

  const salaryTotalCardHtml =
    formType === "user"
      ? `
      <div class="card total-salary-card">
        <span>Calculated Total Salary</span>
        <strong id="totalSalaryDisplay">0</strong>
      </div>`
      : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(formTitleMap[formType])} — ${escapeHtml(companyName)}</title>
<style>
  :root {
    --accent: ${accentHex};
    --bg: #f1f5f9;
    --card: #ffffff;
    --text: #0f172a;
    --muted: #64748b;
    --border: #e2e8f0;
    --danger: #dc2626;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 24px 14px 64px;
    font-family: "Segoe UI", Roboto, -apple-system, BlinkMacSystemFont, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.5;
  }
  .container {
    max-width: 680px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 20px 24px;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.05);
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  .header-card {
    border-top: 10px solid var(--accent);
    padding-top: 22px;
  }
  .company-badge {
    display: inline-block;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--accent);
    margin-bottom: 4px;
  }
  .header-card h1 {
    margin: 0 0 6px;
    font-size: 24px;
    font-weight: 700;
    color: var(--text);
  }
  .subline {
    font-size: 12px;
    color: var(--muted);
    margin-bottom: 12px;
  }
  .intro-text {
    font-size: 13.5px;
    color: #334155;
    margin: 0 0 12px;
  }
  .req-note {
    font-size: 12px;
    color: var(--danger);
    font-weight: 600;
    border-top: 1px solid var(--border);
    padding-top: 10px;
  }
  .section-banner {
    background: var(--accent);
    color: #ffffff;
    border-radius: 10px;
    padding: 12px 20px;
    margin-top: 6px;
  }
  .section-title {
    font-size: 15px;
    font-weight: 700;
  }
  .section-desc {
    font-size: 12px;
    opacity: 0.9;
    margin-top: 2px;
  }
  .question-card:focus-within {
    border-left: 5px solid var(--accent);
    box-shadow: 0 4px 12px rgba(15, 23, 42, 0.08);
  }
  .question-card.has-error {
    border-color: var(--danger);
    border-left: 5px solid var(--danger);
  }
  .question-label {
    display: block;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
    margin-bottom: 4px;
  }
  .req { color: var(--danger); font-weight: 700; }
  .helper {
    font-size: 12.5px;
    color: var(--muted);
    margin-bottom: 10px;
  }
  input[type="text"],
  input[type="tel"],
  input[type="email"],
  input[type="number"],
  input[type="date"],
  select,
  textarea {
    width: 100%;
    font-family: inherit;
    font-size: 14.5px;
    color: var(--text);
    background: #f8fafc;
    border: none;
    border-bottom: 2px solid #cbd5e1;
    border-radius: 6px 6px 0 0;
    padding: 10px 12px;
    outline: none;
    transition: border-color 0.15s, background 0.15s;
  }
  input:focus, select:focus, textarea:focus {
    border-bottom-color: var(--accent);
    background: #ffffff;
  }
  textarea { resize: vertical; min-height: 74px; }
  .radio-group {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 8px;
  }
  .radio-option {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    cursor: pointer;
    font-size: 14px;
    background: #f8fafc;
  }
  .radio-option:hover { border-color: var(--accent); }
  .radio-option input { accent-color: var(--accent); width: 17px; height: 17px; }
  .field-error {
    display: none;
    margin-top: 6px;
    font-size: 12px;
    color: var(--danger);
    font-weight: 600;
  }
  .question-card.has-error .field-error { display: block; }
  .total-salary-card {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: #ecfdf5;
    border-color: #6ee7b7;
    color: #065f46;
    font-size: 15px;
  }
  .total-salary-card strong { font-size: 20px; }
  .status-banner {
    display: none;
    padding: 14px 18px;
    border-radius: 10px;
    font-size: 13.5px;
    font-weight: 600;
  }
  .status-banner.success {
    display: block;
    background: #ecfdf5;
    border: 1px solid #10b981;
    color: #065f46;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: 6px;
  }
  .btn-primary {
    background: var(--accent);
    color: #ffffff;
    border: none;
    border-radius: 8px;
    padding: 12px 24px;
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.15);
  }
  .btn-primary:hover { filter: brightness(0.92); }
  .btn-secondary {
    background: #ffffff;
    color: #334155;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    padding: 10px 16px;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .btn-secondary:hover { background: #f8fafc; }
  .btn-group { display: flex; gap: 8px; flex-wrap: wrap; }
  @media print {
    body { background: #ffffff; padding: 0; }
    .actions, .status-banner { display: none !important; }
    .card { box-shadow: none; break-inside: avoid; }
  }
</style>
</head>
<body>
  <div class="container">
    <div class="card header-card">
      <div class="company-badge">${escapeHtml(companyName)}</div>
      <h1>${escapeHtml(formTitleMap[formType])}</h1>
      ${subLine ? `<div class="subline">${escapeHtml(subLine)}</div>` : ""}
      <p class="intro-text">
        Please answer the questions below directly in this form. When finished, click
        <strong>Save &amp; Download Filled Form</strong> and return or upload the saved file to create the record automatically.
      </p>
      <div class="req-note">* Indicates required question</div>
    </div>

    <div id="statusBanner" class="status-banner"></div>

    <form id="digitalMasterForm" novalidate>
      <div class="container">
        ${accountTypeCardHtml}
        ${sectionsHtml}
        ${salaryTotalCardHtml}

        <div class="actions">
          <button type="submit" class="btn-primary">Save &amp; Download Filled Form</button>
          <div class="btn-group">
            <button type="button" class="btn-secondary" id="printBtn">Print / Save PDF</button>
            <button type="button" class="btn-secondary" id="clearBtn">Clear Form</button>
          </div>
        </div>
      </div>
    </form>
  </div>

  <script type="application/json" id="rjgoc-master-form-data">null</script>
  <script>
    (function () {
      var FORM_TYPE = ${JSON.stringify(formType)};
      var COMPANY_ID = ${JSON.stringify(companyId)};
      var COMPANY_NAME = ${JSON.stringify(companyName)};
      var COMPANY_CODE = ${JSON.stringify(companyCode)};
      var form = document.getElementById("digitalMasterForm");
      var banner = document.getElementById("statusBanner");

      function updateCreditVisibility() {
        if (FORM_TYPE !== "customer") return;
        var checked = document.querySelector('input[name="accountType"]:checked');
        var isCredit = !checked || checked.value === "credit";
        document.querySelectorAll('[data-credit-only="true"]').forEach(function (card) {
          card.style.display = isCredit ? "" : "none";
          var input = card.querySelector("[data-field]");
          if (input) {
            if (isCredit) input.setAttribute("required", "required");
            else {
              input.removeAttribute("required");
              card.classList.remove("has-error");
            }
          }
        });
      }

      function updateTotalSalary() {
        if (FORM_TYPE !== "user") return;
        var b = Number((document.getElementById("field_basicSalary") || {}).value || 0) || 0;
        var a = Number((document.getElementById("field_allowances") || {}).value || 0) || 0;
        var o = Number((document.getElementById("field_overtime") || {}).value || 0) || 0;
        var el = document.getElementById("totalSalaryDisplay");
        if (el) el.textContent = (b + a + o).toLocaleString();
      }

      document.querySelectorAll('input[name="accountType"]').forEach(function (r) {
        r.addEventListener("change", updateCreditVisibility);
      });

      ["basicSalary", "allowances", "overtime"].forEach(function (k) {
        var el = document.getElementById("field_" + k);
        if (el) el.addEventListener("input", updateTotalSalary);
      });

      // Hydrate if reopening a previously saved filled form
      try {
        var dataEl = document.getElementById("rjgoc-master-form-data");
        var saved = dataEl && dataEl.textContent ? JSON.parse(dataEl.textContent) : null;
        if (saved && saved.data) {
          if (FORM_TYPE === "customer" && typeof saved.data.isCreditCustomer === "boolean") {
            var radio = document.querySelector('input[name="accountType"][value="' + (saved.data.isCreditCustomer ? "credit" : "cash") + '"]');
            if (radio) radio.checked = true;
          }
          Object.keys(saved.data).forEach(function (k) {
            var el = document.getElementById("field_" + k);
            if (el && saved.data[k] !== undefined && saved.data[k] !== null) {
              el.value = String(saved.data[k]);
            }
          });
          banner.className = "status-banner success";
          banner.textContent = "Loaded saved form responses. You can review, edit, and save again or upload this file to the portal.";
        }
      } catch (e) {}

      updateCreditVisibility();
      updateTotalSalary();

      function getVisibleFields() {
        return Array.from(form.querySelectorAll("[data-field]")).filter(function (el) {
          if (el.disabled) return false;
          var card = el.closest(".question-card");
          if (card && card.style.display === "none") return false;
          var style = window.getComputedStyle(el);
          return style.display !== "none" && style.visibility !== "hidden" && el.offsetParent !== null;
        });
      }

      // Auto-focus first visible field on open
      setTimeout(function () {
        var fields = getVisibleFields();
        if (fields.length > 0) fields[0].focus();
      }, 60);

      // Enter moves to next visible input box; only submits on the LAST visible input box
      form.addEventListener("keydown", function (e) {
        if (e.key !== "Enter") return;
        var target = e.target;
        if (!target) return;
        var tag = (target.tagName || "").toUpperCase();
        if (tag === "BUTTON") return;
        if (tag === "TEXTAREA" && e.shiftKey) return; // Allow Shift+Enter for new line in Address

        var fields = getVisibleFields();
        if (fields.length === 0) return;

        // If on account type radio button, jump straight to first text input
        if (target.type === "radio") {
          e.preventDefault();
          fields[0].focus();
          return;
        }

        var idx = fields.indexOf(target);
        if (idx === -1) return;

        e.preventDefault();
        if (idx < fields.length - 1) {
          var nextEl = fields[idx + 1];
          nextEl.focus();
          var nextCard = nextEl.closest(".question-card");
          if (nextCard) {
            nextCard.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        } else {
          // Last visible input box -> submit form
          if (typeof form.requestSubmit === "function") {
            form.requestSubmit();
          } else {
            form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
          }
        }
      });

      function collectData() {
        var data = {};
        form.querySelectorAll("[data-field]").forEach(function (el) {
          var key = el.getAttribute("data-field");
          if (el.type === "number") {
            data[key] = el.value === "" ? 0 : Number(el.value) || 0;
          } else {
            data[key] = (el.value || "").trim();
          }
        });
        if (FORM_TYPE === "customer") {
          var checked = document.querySelector('input[name="accountType"]:checked');
          var isCredit = !checked || checked.value === "credit";
          data.isCreditCustomer = isCredit;
          if (!isCredit) {
            data.creditLimitDays = 0;
            data.creditLimitAmount = 0;
          }
        }
        if (FORM_TYPE === "user") {
          data.totalSalary = (Number(data.basicSalary) || 0) + (Number(data.allowances) || 0) + (Number(data.overtime) || 0);
        }
        return data;
      }

      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var firstInvalid = null;
        form.querySelectorAll(".question-card").forEach(function (card) {
          card.classList.remove("has-error");
          if (card.style.display === "none") return;
          var input = card.querySelector("[data-field]");
          if (input && input.hasAttribute("required") && !String(input.value || "").trim()) {
            card.classList.add("has-error");
            if (!firstInvalid) firstInvalid = card;
          }
        });

        if (firstInvalid) {
          firstInvalid.scrollIntoView({ behavior: "smooth", block: "center" });
          var inp = firstInvalid.querySelector("[data-field]");
          if (inp) inp.focus();
          return;
        }

        var data = collectData();
        var payload = {
          schema: "rjgoc-master-form-v1",
          formType: FORM_TYPE,
          companyId: COMPANY_ID,
          companyName: COMPANY_NAME,
          submittedAt: new Date().toISOString(),
          data: data
        };

        // Sync live input values into DOM attributes so the downloaded HTML preserves all typed answers
        form.querySelectorAll("[data-field]").forEach(function (el) {
          if (el.tagName === "TEXTAREA") {
            el.textContent = el.value;
          } else if (el.tagName === "SELECT") {
            Array.from(el.options).forEach(function (opt) {
              if (opt.selected) opt.setAttribute("selected", "selected");
              else opt.removeAttribute("selected");
            });
          } else {
            el.setAttribute("value", el.value);
          }
        });
        document.querySelectorAll('input[name="accountType"]').forEach(function (r) {
          if (r.checked) r.setAttribute("checked", "checked");
          else r.removeAttribute("checked");
        });

        var dataTag = document.getElementById("rjgoc-master-form-data");
        if (dataTag) {
          dataTag.textContent = JSON.stringify(payload, null, 2).replace(/<\\//g, "<\\\\/");
        }

        var rawName = (data.name || data.employeeName || "Filled").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 32);
        var typeLabel = FORM_TYPE === "user" ? "Employee" : (FORM_TYPE === "supplier" ? "Supplier" : "Customer");
        var filename = "FILLED_" + COMPANY_CODE + "_" + typeLabel + "_" + rawName + ".html";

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
        banner.textContent = 'Saved! Downloaded "' + filename + '". Upload this file in Master Console to create the ' + typeLabel.toLowerCase() + ' automatically.';
        banner.scrollIntoView({ behavior: "smooth", block: "center" });
      });

      document.getElementById("printBtn").addEventListener("click", function () {
        window.print();
      });

      document.getElementById("clearBtn").addEventListener("click", function () {
        if (!confirm("Clear all typed answers in this form?")) return;
        form.reset();
        form.querySelectorAll(".question-card").forEach(function (c) { c.classList.remove("has-error"); });
        banner.className = "status-banner";
        banner.textContent = "";
        updateCreditVisibility();
        updateTotalSalary();
      });
    })();
  </script>
</body>
</html>`;

  return html;
}

/**
 * Downloads a self-contained, offline-ready interactive HTML digital form.
 */
export function downloadBlankDigitalFormHtml(
  formType: MasterFormType,
  company?: CompanyBranch | null,
  customerVariant: CustomerFormVariant = "credit"
): void {
  const html = buildBlankDigitalFormHtml(formType, company, customerVariant);
  const companyCode = (company?.code || "RJGOC").toUpperCase();
  const profile =
    formType === "customer" && customerVariant === "credit"
      ? resolveCreditFormCompanyProfile(company)
      : null;

  const fileNames: Record<MasterFormType, string> = {
    customer:
      customerVariant === "cash"
        ? `${companyCode}_Digital_Customer_Form_Cash.html`
        : `${profile?.code || companyCode}_Credit_Application_Form.html`,
    supplier: `${companyCode}_Digital_Supplier_Form.html`,
    user: `${companyCode}_Digital_Employee_Form.html`,
  };

  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileNames[formType];
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Instant 0ms parser for uploaded Digital HTML Forms (.html/.htm) or JSON (.json).
 * Reads the embedded #rjgoc-master-form-data JSON block, with a DOM fallback if saved via Ctrl+S.
 */
export function parseDigitalFormFile(
  expectedFormType: MasterFormType,
  rawText: string
): Record<string, any> {
  let payload: any = null;
  const trimmed = rawText.trim();

  if (trimmed.startsWith("{")) {
    payload = JSON.parse(trimmed);
  } else {
    const match = rawText.match(
      /<script[^>]*id=["']rjgoc-master-form-data["'][^>]*>([\s\S]*?)<\/script>/i
    );
    if (match && match[1]) {
      const jsonText = match[1].trim();
      if (jsonText && jsonText !== "null") {
        payload = JSON.parse(jsonText);
      }
    }

    // Fallback: extract values from DOM attributes if saved via browser Save Page
    if (!payload && typeof DOMParser !== "undefined") {
      const doc = new DOMParser().parseFromString(rawText, "text/html");
      const data: Record<string, any> = {};
      let foundAny = false;
      doc.querySelectorAll("[data-field]").forEach((el) => {
        const key = el.getAttribute("data-field");
        if (!key) return;
        const val =
          el.tagName === "TEXTAREA"
            ? (el.textContent || "").trim()
            : el.tagName === "SELECT"
            ? (el.querySelector("option[selected]")?.getAttribute("value") ||
                (el as HTMLSelectElement).value ||
                "").trim()
            : (el.getAttribute("value") || "").trim();
        if (val) foundAny = true;
        data[key] = el.getAttribute("type") === "number" ? Number(val) || 0 : val;
      });
      if (foundAny) {
        if (expectedFormType === "customer") {
          const isOfficialCreditApp = Boolean(doc.getElementById("creditApplicationForm"));
          if (isOfficialCreditApp) {
            const orgChecked = doc.querySelector('input[name="organizationType"][checked]');
            const appFields: Record<string, any> = {
              ...data,
              organizationType: orgChecked?.getAttribute("value") || "",
            };
            data.address = data.registeredAddress || data.businessAddress || data.billingAddress || "";
            data.phone = data.phone || data.billingPhone || data.accountContactPhone || "";
            data.email = data.email || data.billingEmail || data.accountContactEmail || "";
            data.gstNo = data.registrationNumber || "";
            data.isCreditCustomer = true;
            data.creditLimitDays = Number(data.approvedCreditPeriod) > 0 ? Number(data.approvedCreditPeriod) : Number(data.creditLimitDays) || 0;
            data.creditLimitAmount = Number(data.approvedCreditLimit) > 0 ? Number(data.approvedCreditLimit) : Number(data.creditLimitAmount) || 0;
            data.creditApplication = appFields;
          } else {
            const cashRadio = doc.querySelector('input[name="accountType"][value="cash"]');
            const isCash = cashRadio?.hasAttribute("checked");
            data.isCreditCustomer = isCash
              ? false
              : (Number(data.creditLimitDays) || 0) > 0 || (Number(data.creditLimitAmount) || 0) > 0;
          }
        }
        payload = { formType: expectedFormType, data };
      }
    }
  }

  if (!payload) {
    throw new Error(
      'This digital form appears to be blank. Open the downloaded .html file in your browser, fill it out, click "Save & Download Filled Form", and upload the saved file.'
    );
  }

  if (payload.formType && payload.formType !== expectedFormType) {
    const labelMap: Record<string, string> = {
      customer: "Customer",
      supplier: "Supplier",
      user: "Employee / User",
    };
    throw new Error(
      `Wrong form type: this is a ${labelMap[payload.formType] || payload.formType} form, not a ${labelMap[expectedFormType]} form.`
    );
  }

  const d = payload.data && typeof payload.data === "object" ? payload.data : payload;
  const str = (k: string) => String(d?.[k] ?? "").trim();
  const num = (k: string) => Math.max(0, Number(d?.[k] || 0) || 0);

  if (expectedFormType === "customer") {
    const app = d?.creditApplication && typeof d.creditApplication === "object" ? d.creditApplication : null;
    const appStr = (k: string) => String(app?.[k] ?? "").trim();
    const appNum = (k: string) => Math.max(0, Number(String(app?.[k] ?? "").replace(/[^0-9.\-]/g, "")) || 0);

    const approvedDays = Math.round(num("approvedCreditPeriod") || appNum("approvedCreditPeriod"));
    const approvedAmt = num("approvedCreditLimit") || appNum("approvedCreditLimit");
    const requestedDays = Math.round(num("creditLimitDays") || appNum("creditLimitDays"));
    const requestedAmt = num("creditLimitAmount") || appNum("creditLimitAmount");
    const days = approvedDays > 0 ? approvedDays : requestedDays;
    const amt = approvedAmt > 0 ? approvedAmt : requestedAmt;
    const isCredit =
      payload?.formTemplate === "credit-application-v1"
        ? true
        : typeof d?.isCreditCustomer === "boolean"
        ? d.isCreditCustomer
        : days > 0 || amt > 0;

    return {
      name: str("name") || appStr("name"),
      phone: str("phone") || appStr("phone") || appStr("billingPhone") || appStr("accountContactPhone"),
      whatsappNumber: str("whatsappNumber") || appStr("whatsappNumber"),
      viberNumber: str("viberNumber") || appStr("viberNumber"),
      email: str("email") || appStr("email") || appStr("billingEmail") || appStr("accountContactEmail"),
      address:
        str("address") ||
        str("registeredAddress") ||
        str("businessAddress") ||
        str("billingAddress") ||
        appStr("registeredAddress") ||
        appStr("businessAddress") ||
        appStr("billingAddress"),
      gstNo: str("gstNo") || str("registrationNumber") || appStr("registrationNumber"),
      isCreditCustomer: isCredit,
      creditLimitDays: isCredit ? days : 0,
      creditLimitAmount: isCredit ? amt : 0,
      ...(app ? { creditApplication: app } : {}),
    };
  }

  if (expectedFormType === "supplier") {
    return {
      name: str("name"),
      phone: str("phone"),
      email: str("email"),
      address: str("address"),
      gstNo: str("gstNo"),
      currency: str("currency").toUpperCase() === "USD" ? "USD" : "MVR",
      creditLimitDays: Math.round(num("creditLimitDays")),
      creditLimitAmount: num("creditLimitAmount"),
    };
  }

  const basicSalary = num("basicSalary");
  const allowances = num("allowances");
  const overtime = num("overtime");
  return {
    employeeId: str("employeeId"),
    employeeName: str("employeeName") || str("name"),
    username: str("username"),
    password: str("password") || "123",
    role: str("role") || "Staff",
    responsibility: str("responsibility"),
    dateOfBirth: str("dateOfBirth"),
    dateOfJoin: str("dateOfJoin"),
    dateOfRejoin: str("dateOfRejoin"),
    passportNumber: str("passportNumber"),
    passportIssue: str("passportIssue"),
    passportExpiry: str("passportExpiry"),
    workPermitNumber: str("workPermitNumber"),
    workPermitIssue: str("workPermitIssue"),
    workPermitExpiry: str("workPermitExpiry"),
    visaNumber: str("visaNumber"),
    visaIssue: str("visaIssue"),
    visaExpiry: str("visaExpiry"),
    insuranceNumber: str("insuranceNumber"),
    insuranceIssue: str("insuranceIssue"),
    insuranceExpiry: str("insuranceExpiry"),
    healthMedicalNumber: str("healthMedicalNumber"),
    healthMedicalIssue: str("healthMedicalIssue"),
    healthMedicalExpiry: str("healthMedicalExpiry"),
    basicSalary,
    allowances,
    overtime,
    totalSalary: basicSalary + allowances + overtime,
  };
}
