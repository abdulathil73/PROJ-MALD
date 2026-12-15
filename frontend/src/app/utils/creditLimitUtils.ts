export type CreditLimitFieldValue = string | number | undefined;

/**
 * Sanitizes a Credit Limit (Days) text/number input while preserving:
 * - blank ("") so the field stays empty and never snaps back to 0
 * - explicit "0" so zero is accepted as a valid value
 * - non-negative integer digits
 */
export function sanitizeCreditDaysInput(raw: string): string {
  const trimmed = String(raw ?? "").trim();
  if (trimmed === "") return "";
  const digitsOnly = trimmed.replace(/[^\d]/g, "");
  if (digitsOnly === "") return "";
  return String(parseInt(digitsOnly, 10));
}

/**
 * Sanitizes a Credit Limit (Amount) text/number input while preserving:
 * - blank ("") so the field stays empty and never snaps back to 0
 * - explicit "0", "0.", "0.5", etc. so zero and decimals are accepted cleanly
 * - non-negative numbers only
 */
export function sanitizeCreditAmountInput(raw: string): string {
  const trimmed = String(raw ?? "").trim();
  if (trimmed === "") return "";
  const cleaned = trimmed.replace(/-/g, "");
  if (/^\d*\.?\d*$/.test(cleaned)) {
    return cleaned.startsWith(".") ? `0${cleaned}` : cleaned;
  }
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? String(parsed) : "";
}

/**
 * Parses an optional Credit Limit (Days) form value into a non-negative integer for persistence.
 * Blank or invalid values normalize to 0; explicit "0" normalizes to 0.
 */
export function parseOptionalCreditDays(value: CreditLimitFieldValue | null): number {
  if (value === "" || value === null || value === undefined) return 0;
  const n = typeof value === "number" ? value : parseInt(String(value).trim(), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

/**
 * Parses an optional Credit Limit (Amount) form value into a non-negative number for persistence.
 * Blank or invalid values normalize to 0; explicit "0" normalizes to 0.
 */
export function parseOptionalCreditAmount(value: CreditLimitFieldValue | null): number {
  if (value === "" || value === null || value === undefined) return 0;
  const n = typeof value === "number" ? value : parseFloat(String(value).trim());
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

/**
 * Formats an existing record's credit limit value when loading it into an edit form:
 * leaves unset/0 fields blank so the user sees a clean blank input (and can still type 0 if desired),
 * while preserving any positive configured value.
 */
export function formatCreditLimitForEdit(value: CreditLimitFieldValue | null): string {
  if (value === "" || value === null || value === undefined) return "";
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "";
  return String(n);
}
