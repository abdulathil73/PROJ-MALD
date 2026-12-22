import type { CompanyBranch } from "../types";
import {
  buildCreditApplicationHtml,
  buildCreditApplicationPdfDoc,
  downloadCreditApplicationPdf,
  resolveCreditFormCompanyProfile,
} from "./creditApplicationForm";
import {
  buildRegFormHtml,
  buildRegFormPdf,
  composeRegAddress,
  getRegFormSpec,
  loadRegFormLogo,
  regFormFileName,
  resolveRegFormHeader,
} from "./registrationForms";

export {
  buildCreditApplicationHtml,
  buildCreditApplicationPdfDoc,
  downloadCreditApplicationPdf,
  resolveCreditFormCompanyProfile,
};

export type MasterFormType = "customer" | "supplier" | "user";
export type CustomerFormVariant = "credit" | "cash";

/** Downloads the printable A4 PDF of a blank form in the company's spreadsheet-style layout. */
export async function downloadBlankMasterFormPdf(
  formType: MasterFormType,
  company?: CompanyBranch | null,
  customerVariant: CustomerFormVariant = "credit"
): Promise<void> {
  const spec = getRegFormSpec(formType, customerVariant);
  const logo = await loadRegFormLogo(resolveRegFormHeader(company).companyId);
  const doc = await buildRegFormPdf(spec, company, logo);
  doc.save(regFormFileName(spec, company, "pdf"));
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

// ─── FILLABLE HTML FORMS ────────────────────────────────────────────────────
// Layout and fields live in registrationForms.ts (Customer / Supplier / Staff Registration and
// Credit Application, matching the company's own form templates).

/** Builds the self-contained fillable HTML for a blank form (Customer, Credit Application, Supplier, Staff). */
export function buildBlankDigitalFormHtml(
  formType: MasterFormType,
  company?: CompanyBranch | null,
  customerVariant: CustomerFormVariant = "credit",
  logoDataUrl?: string | null
): string {
  return buildRegFormHtml(getRegFormSpec(formType, customerVariant), company, logoDataUrl);
}

/** Downloads the offline fillable HTML form (with the company logo embedded when one is available). */
export async function downloadBlankDigitalFormHtml(
  formType: MasterFormType,
  company?: CompanyBranch | null,
  customerVariant: CustomerFormVariant = "credit"
): Promise<void> {
  const spec = getRegFormSpec(formType, customerVariant);
  const logo = await loadRegFormLogo(resolveRegFormHeader(company).companyId);
  const html = buildRegFormHtml(spec, company, logo);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = regFormFileName(spec, company, "html");
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Every answer on an uploaded form (blank ones dropped), kept on the record for reference. */
function formAnswers(d: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(d || {})) {
    if (k === "isCreditCustomer" || k === "creditApplication" || k === "registrationForm") continue;
    if (v === "" || v === null || v === undefined) continue;
    out[k] = v;
  }
  return out;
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
        const ddmmyyyy = el.hasAttribute("data-date") ? val.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/) : null;
        data[key] =
          el.getAttribute("type") === "number" || el.hasAttribute("data-number")
            ? Number(val.replace(/[^0-9.\-]/g, "")) || 0
            : ddmmyyyy
            ? `${ddmmyyyy[3]}-${ddmmyyyy[2].padStart(2, "0")}-${ddmmyyyy[1].padStart(2, "0")}`
            : val;
      });
      if (foundAny) {
        const template = doc.querySelector("[data-form-template]")?.getAttribute("data-form-template") || "";
        if (expectedFormType === "customer" && template) {
          // Spreadsheet-style forms (registrationForms.ts): mapping happens below, like a saved JSON payload.
          payload = { formType: expectedFormType, formTemplate: template, data };
        } else if (expectedFormType === "customer") {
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
        if (!payload) payload = { formType: expectedFormType, formTemplate: template || undefined, data };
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

    const isCreditApplicationV2 = String(payload?.formTemplate || "") === "credit-application-v2";
    const digits = (k: string) => Math.max(0, Number(String(d?.[k] ?? "").replace(/[^0-9.\-]/g, "")) || 0);
    const approvedDays = Math.round(digits("approvedCreditPeriod") || appNum("approvedCreditPeriod"));
    const approvedAmt = digits("approvedCreditLimit") || appNum("approvedCreditLimit");
    const requestedDays = Math.round(num("creditLimitDays") || appNum("creditLimitDays"));
    const requestedAmt = num("creditLimitAmount") || appNum("creditLimitAmount");
    const days = approvedDays > 0 ? approvedDays : requestedDays;
    const amt = approvedAmt > 0 ? approvedAmt : requestedAmt;
    const isCredit =
      String(payload?.formTemplate || "").startsWith("credit-application")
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
        composeRegAddress(d) ||
        str("registeredAddress") ||
        str("businessAddress") ||
        str("billingAddress") ||
        appStr("registeredAddress") ||
        appStr("businessAddress") ||
        appStr("billingAddress"),
      gstNo: str("gstNo") || str("taxRegistrationNumber") || str("registrationNumber") || appStr("registrationNumber"),
      isCreditCustomer: isCredit,
      creditLimitDays: isCredit ? days : 0,
      creditLimitAmount: isCredit ? amt : 0,
      ...(app ? { creditApplication: app } : isCreditApplicationV2 ? { creditApplication: formAnswers(d) } : {}),
      ...(!isCreditApplicationV2 && payload?.formTemplate ? { registrationForm: formAnswers(d) } : {}),
    };
  }

  if (expectedFormType === "supplier") {
    return {
      name: str("name"),
      phone: str("phone"),
      whatsappNumber: str("whatsappNumber"),
      viberNumber: str("viberNumber"),
      email: str("email"),
      address: str("address") || composeRegAddress(d),
      gstNo: str("gstNo"),
      currency: str("currency").toUpperCase() === "USD" ? "USD" : "MVR",
      creditLimitDays: Math.round(num("creditLimitDays")),
      creditLimitAmount: num("creditLimitAmount"),
      ...(payload?.formTemplate ? { registrationForm: formAnswers(d) } : {}),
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
    nationality: str("nationality"),
    contactNumber: str("contactNumber"),
    email: str("email"),
    homeCountryContact: str("homeCountryContact"),
    homeCountryAddress: str("homeCountryAddress"),
    localAddress: str("localAddress"),
    referredBy: str("referredBy"),
    verifiedBy: str("verifiedBy"),
    approvedBy: str("approvedBy"),
    basicSalary,
    allowances,
    overtime,
    totalSalary: basicSalary + allowances + overtime,
  };
}
