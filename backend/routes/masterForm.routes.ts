import { Router } from "express";
import { GoogleGenerativeAI } from "@google/generative-ai";

const router = Router();

type MasterFormType = "customer" | "supplier" | "user";

const geminiApiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
const genAI = geminiApiKey ? new GoogleGenerativeAI(geminiApiKey) : null;

const MODEL_CHAIN = [
  process.env.GEMINI_MODEL || "gemini-2.5-flash",
  "gemini-2.0-flash",
].filter((v, i, a) => Boolean(v) && a.indexOf(v) === i);

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function buildPrompt(formType: MasterFormType): string {
  if (formType === "customer") {
    return `You are an expert ERP data-entry parser. Read the uploaded Customer Registration Form or Credit Application Form / Credit Term Agreement (typed or handwritten) and extract all available fields into a single strict JSON object with these exact keys:
{
  "name": "string (LEGAL BUSINESS NAME / CUSTOMER / COMPANY NAME / Applicant/Company's Name)",
  "phone": "string (MOBILE NO. / Contact Number / primary Telephone / Phone)",
  "whatsappNumber": "string (WhatsApp Number if listed, else empty)",
  "viberNumber": "string (Viber Number if listed, else empty)",
  "email": "string (primary E-Mail / Email Address)",
  "address": "string (REGISTERED ADDRESS or BUSINESS ADDRESS; on a Customer Registration Form join BUILDING NAME & NO, STREET NAME, AREA NAME, NEAR BY, CITY, ISLAND CODE, COUNTRY with commas)",
  "gstNo": "string (GST NO. / TAX REGISTRATION NUMBER / TIN; else Company Registration Number)",
  "isCreditCustomer": boolean,
  "creditLimitDays": number (integer days — prefer CREDIT PERIOD APPROVED / Approved Credit Period in the FOR SUPPLIER USE ONLY section if filled, otherwise Credit Period (No of Days); 0 if cash/non-credit customer or not provided),
  "creditLimitAmount": number (numeric MVR amount — prefer CREDIT AMOUNT APPROVED / Approved Credit Limit in the FOR SUPPLIER USE ONLY section if filled, otherwise Credit Limit MVR; 0 if cash/non-credit customer or not provided)
}
Rules for Credit vs Cash/Non-Credit detection (VERY IMPORTANT):
- Check the form header and account type stamp carefully:
  - A "CUSTOMER REGISTRATION FORM" (no credit section) is a cash customer.
  - If the form says "CASH / NO CREDIT", "NON-CREDIT CUSTOMER", "CREDIT FACILITY: NOT REQUESTED", or has NO credit limit days/amount fields filled in, set "isCreditCustomer": false, "creditLimitDays": 0, and "creditLimitAmount": 0.
  - If the form is a "Credit Application Form" / "Credit Term Agreement" / "CREDIT FACILITY" / "CREDIT CUSTOMER" OR has positive numeric values written for Credit Period / Credit Limit Days or Credit Limit Amount, set "isCreditCustomer": true and extract the exact numbers.
- Return ONLY valid JSON (no markdown fences, no commentary).
- Leave unknown string fields as "" and unknown numbers as 0.
- Do not invent values not present in the form.`;
  }

  if (formType === "supplier") {
    return `You are an expert ERP data-entry parser. Read the uploaded Supplier Registration Form (typed or handwritten) and extract all available fields into a single strict JSON object with these exact keys:
{
  "name": "string (full supplier or vendor company name)",
  "phone": "string",
  "email": "string",
  "address": "string",
  "gstNo": "string (GST / TIN / Tax Registration number)",
  "currency": "MVR or USD (default MVR if unspecified)",
  "creditLimitDays": number (integer days, 0 if not provided),
  "creditLimitAmount": number (numeric amount, 0 if not provided)
}
Rules:
- Return ONLY valid JSON (no markdown fences, no commentary).
- Leave unknown string fields as "" and unknown numbers as 0.
- Do not invent values not present in the form.`;
  }

  return `You are an expert HR/ERP data-entry parser. Read the uploaded Employee / User Registration Form (typed or handwritten) and extract all available fields into a single strict JSON object with these exact keys:
{
  "employeeId": "string",
  "employeeName": "string (full employee name)",
  "username": "string (login username if specified, else empty)",
  "role": "string (e.g. Staff, Cashier, Accountant, Manager, Data-Entry, Worker, General-Manager, Owner)",
  "responsibility": "string",
  "dateOfBirth": "YYYY-MM-DD or empty string",
  "dateOfJoin": "YYYY-MM-DD or empty string",
  "dateOfRejoin": "YYYY-MM-DD or empty string",
  "passportNumber": "string",
  "passportIssue": "YYYY-MM-DD or empty string",
  "passportExpiry": "YYYY-MM-DD or empty string",
  "workPermitNumber": "string",
  "workPermitIssue": "YYYY-MM-DD or empty string",
  "workPermitExpiry": "YYYY-MM-DD or empty string",
  "visaNumber": "string",
  "visaIssue": "YYYY-MM-DD or empty string",
  "visaExpiry": "YYYY-MM-DD or empty string",
  "insuranceNumber": "string",
  "insuranceIssue": "YYYY-MM-DD or empty string",
  "insuranceExpiry": "YYYY-MM-DD or empty string",
  "healthMedicalNumber": "string (Health Card Number)",
  "healthMedicalIssue": "YYYY-MM-DD or empty string",
  "healthMedicalExpiry": "YYYY-MM-DD or empty string (Health Card Expiry)",
  "nationality": "string",
  "contactNumber": "string (Contact Number)",
  "email": "string",
  "homeCountryContact": "string (Home Country Contact Number)",
  "homeCountryAddress": "string",
  "localAddress": "string",
  "basicSalary": number,
  "allowances": number,
  "overtime": number
}
Rules:
- Return ONLY valid JSON (no markdown fences, no commentary).
- Convert all dates (e.g. DD/MM/YYYY or DD-MM-YYYY) into YYYY-MM-DD format.
- Leave unknown string fields as "" and unknown numbers as 0.
- Do not invent values not present in the form.`;
}

function normalizeDate(val: any): string {
  const s = String(val || "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  return s;
}

function toNum(val: any): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  const cleaned = String(val || "").replace(/[^0-9.\-]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function sanitizeParsed(formType: MasterFormType, raw: Record<string, any>): Record<string, any> {
  const str = (k: string) => String(raw?.[k] ?? "").trim();
  if (formType === "customer") {
    const rawDays = Math.max(0, Math.round(toNum(raw?.creditLimitDays)));
    const rawAmt = Math.max(0, toNum(raw?.creditLimitAmount));
    const explicitCredit =
      typeof raw?.isCreditCustomer === "boolean"
        ? raw.isCreditCustomer
        : rawDays > 0 || rawAmt > 0;
    const isCreditCustomer = explicitCredit && (rawDays > 0 || rawAmt > 0 || raw?.isCreditCustomer === true);
    return {
      name: str("name"),
      phone: str("phone"),
      whatsappNumber: str("whatsappNumber"),
      viberNumber: str("viberNumber"),
      email: str("email"),
      address: str("address"),
      gstNo: str("gstNo"),
      isCreditCustomer,
      creditLimitDays: isCreditCustomer ? rawDays : 0,
      creditLimitAmount: isCreditCustomer ? rawAmt : 0,
    };
  }
  if (formType === "supplier") {
    const curr = str("currency").toUpperCase();
    return {
      name: str("name"),
      phone: str("phone"),
      email: str("email"),
      address: str("address"),
      gstNo: str("gstNo"),
      currency: curr === "USD" ? "USD" : "MVR",
      creditLimitDays: Math.max(0, Math.round(toNum(raw?.creditLimitDays))),
      creditLimitAmount: Math.max(0, toNum(raw?.creditLimitAmount)),
    };
  }
  const basicSalary = Math.max(0, toNum(raw?.basicSalary));
  const allowances = Math.max(0, toNum(raw?.allowances));
  const overtime = Math.max(0, toNum(raw?.overtime));
  return {
    employeeId: str("employeeId"),
    employeeName: str("employeeName"),
    username: str("username"),
    role: str("role") || "Staff",
    responsibility: str("responsibility"),
    dateOfBirth: normalizeDate(raw?.dateOfBirth),
    dateOfJoin: normalizeDate(raw?.dateOfJoin),
    dateOfRejoin: normalizeDate(raw?.dateOfRejoin),
    passportNumber: str("passportNumber"),
    passportIssue: normalizeDate(raw?.passportIssue),
    passportExpiry: normalizeDate(raw?.passportExpiry),
    workPermitNumber: str("workPermitNumber"),
    workPermitIssue: normalizeDate(raw?.workPermitIssue),
    workPermitExpiry: normalizeDate(raw?.workPermitExpiry),
    visaNumber: str("visaNumber"),
    visaIssue: normalizeDate(raw?.visaIssue),
    visaExpiry: normalizeDate(raw?.visaExpiry),
    insuranceNumber: str("insuranceNumber"),
    insuranceIssue: normalizeDate(raw?.insuranceIssue),
    insuranceExpiry: normalizeDate(raw?.insuranceExpiry),
    healthMedicalNumber: str("healthMedicalNumber"),
    healthMedicalIssue: normalizeDate(raw?.healthMedicalIssue),
    healthMedicalExpiry: normalizeDate(raw?.healthMedicalExpiry),
    nationality: str("nationality"),
    contactNumber: str("contactNumber"),
    email: str("email"),
    homeCountryContact: str("homeCountryContact"),
    homeCountryAddress: str("homeCountryAddress"),
    localAddress: str("localAddress"),
    basicSalary,
    allowances,
    overtime,
    totalSalary: basicSalary + allowances + overtime,
  };
}

function parseJsonResponse(text: string): Record<string, any> {
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1) {
    throw new Error("AI response did not contain a valid JSON object");
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

function fallbackTextParse(formType: MasterFormType, text: string): Record<string, any> {
  const grab = (labels: string[]): string => {
    for (const label of labels) {
      const rx = new RegExp(`${label}\\s*[:\\-]\\s*([^\\n\\r]+)`, "i");
      const m = text.match(rx);
      if (m && m[1]?.trim()) return m[1].trim();
    }
    return "";
  };

  if (formType === "customer" || formType === "supplier") {
    const isCreditApplication = /credit\s+application\s+fo(?:rm|am)|credit\s+term\s+agreement/i.test(text);
    const approvedDays = grab(["Credit Period Approved", "Approved Credit Period", "Approved Credit Days"]);
    const approvedAmt = grab(["Credit Amount Approved", "Approved Credit Limit"]);
    return sanitizeParsed(formType, {
      name: grab([
        "Legal Business Name",
        "Customer / Company Name",
        "Supplier / Company Name",
        "Applicant/Company's Name",
        "Applicant/Company’s Name",
        "Company / Customer Name",
        "Company / Supplier Name",
        "Customer Name",
        "Supplier Name",
        "Vendor Name",
        "Full Name",
        "Name",
      ]),
      phone: grab(["Mobile No\\.?", "Contact Number", "Telephone", "Phone / Mobile", "Phone Number", "Phone", "Mobile", "Contact"]),
      ...(formType === "customer"
        ? {
            whatsappNumber: grab(["WhatsApp Number", "WhatsApp No", "WhatsApp"]),
            viberNumber: grab(["Viber Number", "Viber No", "Viber"]),
          }
        : {}),
      email: grab(["E-Mail", "Email Address", "Email"]),
      address: grab(["Registered Address", "Business Address", "Billing Address", "Full Address", "Address", "Location"]),
      gstNo: grab(["Tax Registration Number", "GST / TIN No", "GST No", "Registration Number", "GSTIN", "TIN", "Tax ID"]),
      currency: grab(["Currency", "Billing Currency"]) || "MVR",
      ...(formType === "customer" && isCreditApplication ? { isCreditCustomer: true } : {}),
      creditLimitDays:
        approvedDays ||
        grab(["Credit Period \\(No of Days\\)", "Credit Period", "Credit Limit Days", "Credit Days", "Payment Terms"]),
      creditLimitAmount:
        approvedAmt ||
        grab(["Credit Limit\\s*:\\s*MVR", "Credit Limit Amount", "Credit Limit", "Max Credit"]),
    });
  }

  return sanitizeParsed("user", {
    employeeId: grab(["Employee ID", "Emp ID"]),
    employeeName: grab(["Full Name", "Employee Name", "Name"]),
    username: grab(["Username", "Login ID"]),
    role: grab(["Role", "Designation", "Position"]) || "Staff",
    responsibility: grab(["Responsibility", "Department", "Duties"]),
    dateOfBirth: grab(["Date of Birth", "DOB"]),
    dateOfJoin: grab(["Date of Join", "Joining Date", "DOJ"]),
    dateOfRejoin: grab(["Date of Rejoin", "Rejoin Date"]),
    passportNumber: grab(["Passport Number", "Passport No"]),
    passportIssue: grab(["Passport Issue Date", "Passport Issue"]),
    passportExpiry: grab(["Passport Expiry Date", "Passport Expiry"]),
    workPermitNumber: grab(["Work Permit Number", "Work Permit No"]),
    workPermitIssue: grab(["Work Permit Issue Date", "Work Permit Issue"]),
    workPermitExpiry: grab(["Work Permit Expiry Date", "Work Permit Expiry"]),
    visaNumber: grab(["Visa Number", "Visa No"]),
    visaIssue: grab(["Visa Issue Date", "Visa Issue"]),
    visaExpiry: grab(["Visa Expiry Date", "Visa Expiry"]),
    insuranceNumber: grab(["Insurance Number", "Insurance No"]),
    insuranceIssue: grab(["Insurance Issue Date", "Insurance Issue"]),
    insuranceExpiry: grab(["Insurance Expiry Date", "Insurance Expiry"]),
    healthMedicalNumber: grab(["Health Card Number", "Health / Medical Number", "Medical Number", "Health No"]),
    healthMedicalIssue: grab(["Health / Medical Issue Date", "Medical Issue"]),
    healthMedicalExpiry: grab(["Health Card Expiry", "Health / Medical Expiry Date", "Medical Expiry"]),
    basicSalary: grab(["Basic Salary", "Basic"]),
    allowances: grab(["Allowances", "Allowance"]),
    overtime: grab(["Overtime", "OT"]),
  });
}

router.post("/parse", async (req, res) => {
  const startedAt = Date.now();
  try {
    const formType = String(req.body?.formType || "").toLowerCase() as MasterFormType;
    if (!["customer", "supplier", "user"].includes(formType)) {
      return res.status(400).json({ error: "Invalid formType. Expected customer, supplier, or user." });
    }

    const base64Data = typeof req.body?.base64Data === "string" ? req.body.base64Data : "";
    const mimeType = typeof req.body?.mimeType === "string" ? req.body.mimeType : "";
    const textContent = typeof req.body?.textContent === "string" ? req.body.textContent : "";

    if (!base64Data && !textContent.trim()) {
      return res.status(400).json({ error: "No file or text content provided." });
    }

    // Try Gemini AI Vision / Text extraction first
    if (genAI) {
      const prompt = buildPrompt(formType);
      const parts: any[] = [{ text: prompt }];

      if (base64Data && mimeType) {
        const cleanBase64 = base64Data.includes(",") ? base64Data.split(",").pop()! : base64Data;
        parts.push({
          inlineData: {
            mimeType,
            data: cleanBase64,
          },
        });
      }
      if (textContent.trim()) {
        parts.push({ text: `\nExtracted text from document:\n${textContent.slice(0, 12000)}` });
      }

      let lastErr: any = null;
      for (const modelName of MODEL_CHAIN) {
        try {
          const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: {
              temperature: 0.1,
              responseMimeType: "application/json",
            },
          });
          const result = await withTimeout(
            model.generateContent(parts),
            22_000,
            `Gemini ${modelName}`
          );
          const rawText = result.response.text();
          const parsed = parseJsonResponse(rawText);
          const sanitized = sanitizeParsed(formType, parsed);
          return res.json({
            ok: true,
            formType,
            data: sanitized,
            modelUsed: modelName,
            processingTimeMs: Date.now() - startedAt,
          });
        } catch (err: any) {
          lastErr = err;
          console.warn(`[MasterForm AI] ${modelName} failed: ${err?.message || err}`);
        }
      }

      if (textContent.trim()) {
        return res.json({
          ok: true,
          formType,
          data: fallbackTextParse(formType, textContent),
          modelUsed: "local-regex-fallback",
          warning: lastErr?.message || "AI unavailable, used local parser",
          processingTimeMs: Date.now() - startedAt,
        });
      }

      return res.status(502).json({
        error: "Could not read the uploaded form with AI. Please try a clearer image/PDF or retry.",
        details: lastErr?.message || "Unknown AI error",
      });
    }

    // No GEMINI_API_KEY configured — use local fallback if text is available
    if (textContent.trim()) {
      return res.json({
        ok: true,
        formType,
        data: fallbackTextParse(formType, textContent),
        modelUsed: "local-regex-fallback",
        processingTimeMs: Date.now() - startedAt,
      });
    }

    return res.status(503).json({
      error: "AI service is not configured on the server (GEMINI_API_KEY missing).",
    });
  } catch (err: any) {
    console.error("[MasterForm] Unexpected parse error:", err?.message || err);
    return res.status(500).json({ error: err?.message || "Failed to parse master form." });
  }
});

export default router;
