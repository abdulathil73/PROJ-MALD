/** Time-limited user access: how long a user account may sign in. */
export type AccessMode = "lifetime" | "1d" | "7d" | "1m" | "custom";

export const ACCESS_MODES: { id: AccessMode; label: string }[] = [
  { id: "1d", label: "1 Day" },
  { id: "7d", label: "7 Days" },
  { id: "1m", label: "1 Month" },
  { id: "custom", label: "Custom Range" },
  { id: "lifetime", label: "Lifetime" },
];

/** Local "YYYY-MM-DD" for a date input. */
export function toDateInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Start / end of the access period for a preset, counted from now.
 * Custom range: from the start of the "from" day to the end of the "to" day (local time).
 */
export function computeAccessWindow(
  mode: AccessMode,
  customFrom?: string,
  customTo?: string,
  now: Date = new Date()
): { accessStart: string; accessEnd: string } {
  if (mode === "lifetime") return { accessStart: now.toISOString(), accessEnd: "" };
  if (mode === "custom") {
    const from = customFrom ? new Date(`${customFrom}T00:00:00`) : now;
    const to = customTo ? new Date(`${customTo}T23:59:59`) : null;
    return { accessStart: from.toISOString(), accessEnd: to ? to.toISOString() : "" };
  }
  const end = new Date(now);
  if (mode === "1d") end.setDate(end.getDate() + 1);
  else if (mode === "7d") end.setDate(end.getDate() + 7);
  else if (mode === "1m") end.setMonth(end.getMonth() + 1);
  return { accessStart: now.toISOString(), accessEnd: end.toISOString() };
}

export function formatAccessDate(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export type AccessState = "active" | "scheduled" | "expired" | "deactivated";

/** Current state of a user's access, with a short label for lists and badges. */
export function getAccessState(u: any, now: Date = new Date()): { state: AccessState; label: string } {
  const end = u?.accessEnd ? Date.parse(u.accessEnd) : NaN;
  const start = u?.accessStart ? Date.parse(u.accessStart) : NaN;
  if (!Number.isNaN(end) && end <= now.getTime()) return { state: "expired", label: `Expired ${formatAccessDate(u.accessEnd)}` };
  if (u?.accountStatus === "deactivated") return { state: "deactivated", label: "Deactivated" };
  if (!Number.isNaN(start) && start > now.getTime()) return { state: "scheduled", label: `Starts ${formatAccessDate(u.accessStart)}` };
  if (Number.isNaN(end)) return { state: "active", label: "Lifetime" };
  const days = Math.ceil((end - now.getTime()) / 86_400_000);
  return { state: "active", label: days <= 1 ? `Expires ${formatAccessDate(u.accessEnd)}` : `${days} days left` };
}

/** Built-in owner account; it never expires. */
export function isOwnerAccount(u: any): boolean {
  return !u || u.id === "usr-admin" || (u.username === "admin" && Array.isArray(u.allowedFeatures) && u.allowedFeatures.includes("*"));
}
