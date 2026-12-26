import type { Customer, Supplier } from "../types";

export const DEFAULT_PARTNER_COUNTRY = "Maldives";

const IGNORED_GST_VALUES = new Set(["", "N/A", "NA", "URP", "-", "NONE", "NIL"]);

export interface DuplicateGstMatch {
  id: string;
  role: "Customer" | "Supplier";
  name: string;
  gstNo: string;
  phone?: string;
  email?: string;
  address?: string;
  country?: string;
}

export function normalizePartnerCountry(raw?: string | null): string {
  const trimmed = String(raw || "").trim();
  return trimmed || DEFAULT_PARTNER_COUNTRY;
}

export function normalizeGstForDuplicateCheck(raw?: string | null): string {
  const cleaned = String(raw || "").trim().toUpperCase();
  if (!cleaned || IGNORED_GST_VALUES.has(cleaned)) return "";
  return cleaned;
}

/**
 * Finds all existing Customers and Suppliers that already use the given GST number.
 * Empty and placeholder values ("URP", "N/A", etc.) are ignored.
 */
export function findDuplicateGstMatches(params: {
  gstNo?: string | null;
  customers?: Array<Partial<Customer> & { id?: string; name?: string; country?: string }>;
  suppliers?: Array<Partial<Supplier> & { id?: string; name?: string; country?: string }>;
  excludeId?: string | null;
  excludeRole?: "Customer" | "Supplier";
}): DuplicateGstMatch[] {
  const targetGst = normalizeGstForDuplicateCheck(params.gstNo);
  if (!targetGst) return [];

  const matches: DuplicateGstMatch[] = [];
  const excludeId = params.excludeId ? String(params.excludeId) : "";

  for (const c of params.customers || []) {
    if (!c) continue;
    if (excludeId && params.excludeRole === "Customer" && String(c.id || "") === excludeId) continue;
    const cGst = normalizeGstForDuplicateCheck(c.gstNo);
    if (cGst && cGst === targetGst) {
      matches.push({
        id: String(c.id || ""),
        role: "Customer",
        name: String(c.name || "Unnamed Customer").trim(),
        gstNo: String(c.gstNo || "").trim(),
        phone: cleanOptionalDetail(c.phone),
        email: cleanOptionalDetail(c.email),
        address: cleanOptionalDetail(c.address),
        country: cleanOptionalDetail((c as any).country),
      });
    }
  }

  for (const s of params.suppliers || []) {
    if (!s) continue;
    if (excludeId && params.excludeRole === "Supplier" && String(s.id || "") === excludeId) continue;
    const sGst = normalizeGstForDuplicateCheck(s.gstNo);
    if (sGst && sGst === targetGst) {
      matches.push({
        id: String(s.id || ""),
        role: "Supplier",
        name: String(s.name || "Unnamed Supplier").trim(),
        gstNo: String(s.gstNo || "").trim(),
        phone: cleanOptionalDetail(s.phone),
        email: cleanOptionalDetail((s as any).email),
        address: cleanOptionalDetail(s.address),
        country: cleanOptionalDetail((s as any).country),
      });
    }
  }

  return matches;
}

function cleanOptionalDetail(raw?: string | null): string | undefined {
  const val = String(raw || "").trim();
  if (!val || val.toLowerCase() === "n/a") return undefined;
  return val;
}

export function formatDuplicateGstMatchDetail(m: DuplicateGstMatch): string {
  const meta: string[] = [];
  if (m.phone) meta.push(`Phone: ${m.phone}`);
  if (m.email) meta.push(`Email: ${m.email}`);
  if (m.address) {
    meta.push(`Address: ${m.address}`);
  } else if (m.country) {
    meta.push(`Country: ${m.country}`);
  }
  const suffix = meta.length > 0 ? ` (${meta.join(", ")})` : "";
  return `${m.role} "${m.name}"${suffix}`;
}

export function formatDuplicateGstWarningMessage(
  gstNo: string,
  matches: DuplicateGstMatch[]
): string {
  if (!matches || matches.length === 0) return "";
  const cleanGst = String(gstNo || "").trim().toUpperCase();
  const shown = matches.slice(0, 3).map(formatDuplicateGstMatchDetail);
  const extraCount = matches.length - shown.length;
  const extraSuffix = extraCount > 0 ? ` + ${extraCount} more` : "";
  return `Duplicate GST "${cleanGst}" is already used by ${shown.join("; ")}${extraSuffix}. Saved with duplicate GST allowed — please verify details.`;
}

/**
 * Joins non-empty address lines and appends country if the address lines are non-empty
 * and don't already mention the country.
 */
export function combineAddressWithCountry(
  lines: Array<string | undefined | null>,
  country?: string | null
): string {
  const cleanedLines = lines
    .map((l) => String(l || "").trim())
    .filter((l) => Boolean(l) && l.toLowerCase() !== "n/a");
  const cleanCountry = normalizePartnerCountry(country);
  if (cleanedLines.length === 0) return "";
  const joined = cleanedLines.join(", ");
  if (joined.toLowerCase().includes(cleanCountry.toLowerCase())) {
    return joined;
  }
  return `${joined}, ${cleanCountry}`;
}
