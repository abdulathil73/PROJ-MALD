import crypto from "node:crypto";
import { Router } from "express";
import { ALL_COMPANY_IDS, Database, getActiveCompanyId, runWithCompany } from "../db/index.js";
import { evaluateAccess, publicUser } from "../services/userAccess.service.js";

const router = Router();

const DEFAULT_ADMIN_USER = {
  id: "usr-admin",
  employeeId: "EMP-001",
  employeeName: "System Administrator / Owner",
  role: "Admin",
  username: "admin",
  allowedFeatures: ["*"],
};

const ADMIN_PASSWORD_SALT = "rjgoc-admin-v1:";
const DEFAULT_ADMIN_PASSWORD_HASH =
  "e646367b2bce18d982f3cd2fb4d10b3d990324939ea80ea2a2d63c7e4a5dcc3d";

export function verifyOwnerAdminPassword(password: string): boolean {
  const candidate = String(password ?? "");
  const envOverride = process.env.ADMIN_PASSWORD;
  if (envOverride && envOverride.length > 0) {
    const a = crypto.createHash("sha256").update(candidate).digest();
    const b = crypto.createHash("sha256").update(envOverride).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const actual = crypto
    .createHash("sha256")
    .update(`${ADMIN_PASSWORD_SALT}${candidate}`)
    .digest();
  const expected = Buffer.from(DEFAULT_ADMIN_PASSWORD_HASH, "hex");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

/** True when another user in this company already has this username (case-insensitive). */
async function usernameTaken(username: unknown, exceptId?: string): Promise<boolean> {
  const name = String(username || "").trim().toLowerCase();
  if (!name) return false;
  const users = (await Database.getUsers()) as any[];
  return users.some((u) => u.id !== exceptId && String(u.username || "").trim().toLowerCase() === name);
}

/**
 * POST /api/users/login  { username, password }
 * Checks the credentials in every company database and refuses accounts whose access period
 * has ended (they are switched to "deactivated" on the spot) or has not started yet.
 */
router.post("/login", async (req, res) => {
  const username = String(req.body?.username || "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  if (!username || !password) return res.status(400).json({ error: "Enter your username and password." });
  try {
    // Built-in owner/admin login verified server-side (never hardcoded in frontend bundle)
    if (username === "admin") {
      if (verifyOwnerAdminPassword(password)) {
        return res.json({ user: DEFAULT_ADMIN_USER, companyId: null });
      }
      return res.status(401).json({ error: "Invalid username or password." });
    }

    // Look in the company the browser is on first, then the others.
    const order = [getActiveCompanyId(), ...ALL_COMPANY_IDS.filter((c) => c !== getActiveCompanyId())];
    for (const companyId of order) {
      const found = await runWithCompany(companyId, async () => {
        const users = (await Database.getUsers()) as any[];
        return users.find((u) => String(u.username || "").trim().toLowerCase() === username) || null;
      });
      if (!found) continue;
      if (String(found.password ?? "") !== password) return res.status(401).json({ error: "Invalid username or password." });
      const check = evaluateAccess(found);
      if (!check.allowed) {
        if (check.state === "expired" && found.accountStatus !== "deactivated") {
          await runWithCompany(companyId, () =>
            Database.updateUser(found.id, { accountStatus: "deactivated", deactivatedAt: new Date().toISOString(), deactivatedReason: "access_period_expired" } as any)
          );
        }
        return res.status(403).json({ error: check.message, state: check.state });
      }
      return res.json({ user: { ...publicUser(found), companyId }, companyId });
    }
    return res.status(401).json({ error: "Invalid username or password." });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/users/:id/session
 * Lets the browser re-check a signed-in user's access (expired, deactivated or deleted users are signed out).
 */
router.get("/:id/session", async (req, res) => {
  try {
    if (req.params.id === DEFAULT_ADMIN_USER.id) {
      return res.json({ allowed: true, state: "active", message: "", accessEnd: null });
    }
    const users = (await Database.getUsers()) as any[];
    const u = users.find((x) => x.id === req.params.id);
    if (!u) return res.json({ allowed: false, state: "deactivated", message: "This account no longer exists. Please contact the administrator.", accessEnd: null });
    res.json(evaluateAccess(u));
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.get("/", async (_req, res) => {
  try {
    const users = await Database.getUsers();
    res.json(users);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const employeeName = String(req.body?.employeeName || req.body?.name || "").trim();
    if (!employeeName) {
      return res.status(400).json({ error: "Employee Name is required." });
    }
    if (await usernameTaken(req.body?.username, req.body?.id)) {
      return res.status(409).json({ error: `Username "${String(req.body.username).trim()}" is already used by another employee. Choose a different username.` });
    }
    const created = await Database.addUser({
      ...req.body,
      employeeName,
    });
    res.status(201).json(created);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    if (req.body?.username !== undefined && (await usernameTaken(req.body.username, req.params.id))) {
      return res.status(409).json({ error: `Username "${String(req.body.username).trim()}" is already used by another employee. Choose a different username.` });
    }
    const updated = await Database.updateUser(req.params.id, req.body);
    res.json(updated);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    await Database.deleteUser(req.params.id);
    res.json({ message: "User deleted" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
