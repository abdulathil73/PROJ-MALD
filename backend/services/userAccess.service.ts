import { ALL_COMPANY_IDS, Database, runWithCompany } from "../db/index.js";

/**
 * Time-limited user access.
 *
 * Each user may carry (stored in the users.extra JSON column):
 *   accessMode    "lifetime" | "1d" | "7d" | "1m" | "custom"   (missing = lifetime)
 *   accessStart   ISO date-time the access begins             (optional)
 *   accessEnd     ISO date-time the access ends               (missing/empty = never)
 *   accountStatus "active" | "deactivated"                    (missing = active)
 *
 * Once accessEnd has passed the account is switched to "deactivated" and can no longer log in.
 * An admin re-activates it by choosing a new access period on the user form.
 */

export type AccessState = "active" | "scheduled" | "expired" | "deactivated";

export interface AccessCheck {
  state: AccessState;
  allowed: boolean;
  message: string;
  accessEnd: string | null;
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function evaluateAccess(user: Record<string, any>, now: Date = new Date()): AccessCheck {
  const end = user?.accessEnd ? String(user.accessEnd) : "";
  const start = user?.accessStart ? String(user.accessStart) : "";
  const endMs = end ? Date.parse(end) : NaN;
  const startMs = start ? Date.parse(start) : NaN;

  if (!Number.isNaN(endMs) && endMs <= now.getTime()) {
    return { state: "expired", allowed: false, accessEnd: end, message: `Your access expired on ${fmt(end)}. Please contact the administrator.` };
  }
  if (String(user?.accountStatus || "active") === "deactivated") {
    return { state: "deactivated", allowed: false, accessEnd: end || null, message: "This account is deactivated. Please contact the administrator." };
  }
  if (!Number.isNaN(startMs) && startMs > now.getTime()) {
    return { state: "scheduled", allowed: false, accessEnd: end || null, message: `Your access starts on ${fmt(start)}.` };
  }
  return { state: "active", allowed: true, accessEnd: end || null, message: "" };
}

/** Never send passwords to the browser. */
export function publicUser(user: Record<string, any>) {
  const { password: _pw, ...rest } = user || {};
  return rest;
}

/** Mark every user whose access period has ended as deactivated, in all four company databases. */
export async function sweepExpiredUsers(now: Date = new Date()): Promise<number> {
  let count = 0;
  for (const companyId of ALL_COMPANY_IDS) {
    try {
      await runWithCompany(companyId, async () => {
        const users = await Database.getUsers();
        for (const u of users as any[]) {
          if (u.accountStatus === "deactivated") continue;
          if (evaluateAccess(u, now).state !== "expired") continue;
          await Database.updateUser(u.id, { accountStatus: "deactivated", deactivatedAt: now.toISOString(), deactivatedReason: "access_period_expired" } as any);
          count++;
          console.log(`[ACCESS] Deactivated "${u.employeeName}" (${u.username}) in ${companyId}: access period ended ${u.accessEnd}.`);
        }
      });
    } catch (err: any) {
      console.error(`[ACCESS] Sweep failed for ${companyId}:`, err.message);
    }
  }
  return count;
}

let started = false;
/** Run the sweep now and every 5 minutes. */
export function startUserAccessSweep() {
  if (started) return;
  started = true;
  const run = () => sweepExpiredUsers().catch((e) => console.error("[ACCESS] Sweep error:", e.message));
  run();
  setInterval(run, 5 * 60 * 1000).unref?.();
  console.log("[ACCESS] User access-expiry check running every 5 minutes.");
}
