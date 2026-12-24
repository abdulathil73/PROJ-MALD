import { pool } from "../db/index.js";
import type pg from "pg";

type Queryable = Pick<pg.Pool, "query"> | Pick<pg.PoolClient, "query">;

export const SUNDRY_DEBTORS_GROUP = "SUNDRY DEBTORS";
export const SUNDRY_CREDITORS_GROUP = "SUNDRY CREDITORS";

export function normalizePartyLedgerKey(value: string | undefined | null): string {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function buildPartyLedgerId(partyType: "customer" | "supplier", partyId: string): string {
  const prefix = partyType === "customer" ? "l_cust_" : "l_supp_";
  return `${prefix}${String(partyId || "").trim()}`;
}

/**
 * Finds the existing SUNDRY DEBTORS / SUNDRY CREDITORS group in account_groups
 * (matching case- and punctuation-insensitively), or creates it if not present yet.
 */
export async function ensurePartyAccountGroup(
  client: Queryable,
  partyType: "customer" | "supplier"
): Promise<string> {
  const targetDefault = partyType === "customer" ? SUNDRY_DEBTORS_GROUP : SUNDRY_CREDITORS_GROUP;
  const targetKey = normalizePartyLedgerKey(targetDefault);
  const targetGroupType = partyType === "customer" ? "Asset" : "Liability";
  const targetGroupId = partyType === "customer" ? "g_sundry_debtors" : "g_sundry_creditors";
  const targetDescription =
    partyType === "customer"
      ? "Registered Customer Accounts (Receivables)"
      : "Registered Supplier Accounts (Payables)";

  const { rows } = await client.query(`SELECT id, name FROM account_groups ORDER BY seq_order ASC`);
  const existing = rows.find((r: any) => normalizePartyLedgerKey(r.name) === targetKey);
  if (existing && existing.name) {
    return String(existing.name).trim();
  }

  await client.query(
    `INSERT INTO account_groups (id, code, name, type, description, nature, extra)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (id) DO NOTHING`,
    [
      targetGroupId,
      partyType === "customer" ? "SD" : "SC",
      targetDefault,
      targetGroupType,
      targetDescription,
      targetGroupType,
      JSON.stringify({ autoCreated: true, partyGroup: partyType }),
    ]
  );

  // Re-read in case of concurrent insert
  const after = await client.query(`SELECT name FROM account_groups ORDER BY seq_order ASC`);
  const matched = after.rows.find((r: any) => normalizePartyLedgerKey(r.name) === targetKey);
  return matched?.name ? String(matched.name).trim() : targetDefault;
}

/**
 * Resolves a non-colliding display ledger name for a customer or supplier.
 * If a dual-role party has the exact same name in BOTH customers and suppliers,
 * the second ledger gets a clean "(Supplier)" or "(Customer)" suffix while storing
 * the exact original party name in `extra.partyName` so statements match accurately.
 */
function resolveLedgerDisplayName(
  partyName: string,
  partyType: "customer" | "supplier",
  ledgerId: string,
  existingLedgers: Array<{ id: string; name: string; group_name: string }>
): string {
  const cleanName = String(partyName || "").trim();
  const targetNorm = cleanName.toLowerCase();
  const conflict = existingLedgers.find(
    (l) => l.id !== ledgerId && String(l.name || "").trim().toLowerCase() === targetNorm
  );
  if (!conflict) return cleanName;

  const suffix = partyType === "supplier" ? " (Supplier)" : " (Customer)";
  return `${cleanName}${suffix}`;
}

/**
 * Ensures a Customer or Supplier has a linked persistent ledger row in `account_ledgers`
 * under SUNDRY DEBTORS (customers) or SUNDRY CREDITORS (suppliers).
 */
export async function upsertPartyLedger(
  partyType: "customer" | "supplier",
  party: { id: string; name: string; oldName?: string },
  client: Queryable = pool
): Promise<void> {
  const partyId = String(party?.id || "").trim();
  const partyName = String(party?.name || "").trim();
  if (!partyId || !partyName) return;

  const groupName = await ensurePartyAccountGroup(client, partyType);
  const ledgerId = buildPartyLedgerId(partyType, partyId);
  const { rows: allLedgers } = await client.query(
    `SELECT id, name, group_name, opening_balance, description, extra FROM account_ledgers ORDER BY seq_order ASC`
  );

  // Check if an existing ledger already belongs to this party (by deterministic id or by old/current name in same group)
  const groupKey = normalizePartyLedgerKey(groupName);
  const byId = allLedgers.find((l: any) => l.id === ledgerId);
  const matchNames = new Set(
    [partyName, party.oldName]
      .filter((s): s is string => Boolean(s && s.trim()))
      .map((s) => s.trim().toLowerCase())
  );
  const bySameGroupName =
    byId ||
    allLedgers.find(
      (l: any) =>
        normalizePartyLedgerKey(l.group_name) === groupKey &&
        (matchNames.has(String(l.name || "").trim().toLowerCase()) ||
          matchNames.has(String(l.extra?.partyName || "").trim().toLowerCase()))
    );

  const targetId = bySameGroupName ? String(bySameGroupName.id) : ledgerId;
  const displayName = resolveLedgerDisplayName(partyName, partyType, targetId, allLedgers);
  const existingExtra =
    bySameGroupName?.extra && typeof bySameGroupName.extra === "object" ? bySameGroupName.extra : {};
  const nextExtra = {
    ...existingExtra,
    partyType,
    partyId,
    partyName,
    autoLinked: true,
  };
  const description =
    bySameGroupName?.description ||
    (partyType === "customer"
      ? `Customer Ledger — ${partyName}`
      : `Supplier Ledger — ${partyName}`);

  await client.query(
    `INSERT INTO account_ledgers (id, code, name, group_name, opening_balance, description, extra)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name,
       group_name = EXCLUDED.group_name,
       description = EXCLUDED.description,
       extra = EXCLUDED.extra`,
    [
      targetId,
      partyType === "customer" ? "CUST" : "SUPP",
      displayName,
      groupName,
      Number(bySameGroupName?.opening_balance || 0),
      description,
      JSON.stringify(nextExtra),
    ]
  );
}

/**
 * Deletes the auto-linked ledger when a Customer or Supplier is deleted.
 */
export async function deletePartyLedger(
  partyType: "customer" | "supplier",
  partyId: string,
  client: Queryable = pool
): Promise<void> {
  const cleanId = String(partyId || "").trim();
  if (!cleanId) return;
  const ledgerId = buildPartyLedgerId(partyType, cleanId);
  await client.query(
    `DELETE FROM account_ledgers
     WHERE id = $1
        OR (extra->>'partyType' = $2 AND extra->>'partyId' = $3)`,
    [ledgerId, partyType, cleanId]
  );
}

/**
 * Idempotently ensures every registered Customer in `customers` has a ledger under
 * SUNDRY DEBTORS and every registered Supplier in `suppliers` has a ledger under
 * SUNDRY CREDITORS. Does nothing when a company has 0 customers and 0 suppliers.
 */
export async function syncAllPartyLedgers(client: Queryable = pool): Promise<void> {
  const [custRes, suppRes] = await Promise.all([
    client.query(`SELECT id, name FROM customers ORDER BY seq_order ASC`),
    client.query(`SELECT id, name FROM suppliers ORDER BY seq_order ASC`),
  ]);

  const customers = custRes.rows.filter((r: any) => r?.id && String(r?.name || "").trim());
  const suppliers = suppRes.rows.filter((r: any) => r?.id && String(r?.name || "").trim());
  if (customers.length === 0 && suppliers.length === 0) return;

  for (const c of customers) {
    await upsertPartyLedger("customer", { id: String(c.id), name: String(c.name) }, client);
  }
  for (const s of suppliers) {
    await upsertPartyLedger("supplier", { id: String(s.id), name: String(s.name) }, client);
  }
}
