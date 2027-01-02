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
  // Preserve any custom group explicitly chosen by the user in Account Ledgers (e.g., SHIPMENT PAYABLE / PAYABLE)
  const existingGroupTrim = String(bySameGroupName?.group_name || "").trim();
  const effectiveGroupName =
    existingExtra.customGroup === true && existingGroupTrim ? existingGroupTrim : groupName;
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
      effectiveGroupName,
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
 * SUNDRY CREDITORS. Batches reads and only writes missing/drifted rows (eliminates N+1 queries).
 */
export async function syncAllPartyLedgers(client: Queryable = pool): Promise<void> {
  const isPool = client === pool;
  let custRows: any[] = [];
  let suppRows: any[] = [];
  let groupRows: any[] = [];
  let ledgerRows: any[] = [];

  if (isPool) {
    const [custRes, suppRes, gRes, lRes] = await Promise.all([
      client.query(`SELECT id, name FROM customers ORDER BY seq_order ASC`),
      client.query(`SELECT id, name FROM suppliers ORDER BY seq_order ASC`),
      client.query(`SELECT id, name FROM account_groups ORDER BY seq_order ASC`),
      client.query(`SELECT id, name, group_name, opening_balance, description, extra FROM account_ledgers ORDER BY seq_order ASC`),
    ]);
    custRows = custRes.rows || [];
    suppRows = suppRes.rows || [];
    groupRows = gRes.rows || [];
    ledgerRows = lRes.rows || [];
  } else {
    custRows = (await client.query(`SELECT id, name FROM customers ORDER BY seq_order ASC`)).rows || [];
    suppRows = (await client.query(`SELECT id, name FROM suppliers ORDER BY seq_order ASC`)).rows || [];
    groupRows = (await client.query(`SELECT id, name FROM account_groups ORDER BY seq_order ASC`)).rows || [];
    ledgerRows =
      (await client.query(`SELECT id, name, group_name, opening_balance, description, extra FROM account_ledgers ORDER BY seq_order ASC`))
        .rows || [];
  }

  const customers = custRows.filter((r: any) => r?.id && String(r?.name || "").trim());
  const suppliers = suppRows.filter((r: any) => r?.id && String(r?.name || "").trim());
  if (customers.length === 0 && suppliers.length === 0) return;

  const ensureGroupFromCache = async (partyType: "customer" | "supplier"): Promise<string> => {
    const targetDefault = partyType === "customer" ? SUNDRY_DEBTORS_GROUP : SUNDRY_CREDITORS_GROUP;
    const targetKey = normalizePartyLedgerKey(targetDefault);
    const existing = groupRows.find((r: any) => normalizePartyLedgerKey(r.name) === targetKey);
    if (existing?.name) return String(existing.name).trim();

    const targetGroupType = partyType === "customer" ? "Asset" : "Liability";
    const targetGroupId = partyType === "customer" ? "g_sundry_debtors" : "g_sundry_creditors";
    const targetDescription =
      partyType === "customer"
        ? "Registered Customer Accounts (Receivables)"
        : "Registered Supplier Accounts (Payables)";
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
    groupRows.push({ id: targetGroupId, name: targetDefault });
    return targetDefault;
  };

  const debtorsGroup = customers.length > 0 ? await ensureGroupFromCache("customer") : SUNDRY_DEBTORS_GROUP;
  const creditorsGroup = suppliers.length > 0 ? await ensureGroupFromCache("supplier") : SUNDRY_CREDITORS_GROUP;

  // Build O(1) lookup indices over existing ledgers and keep them updated as we resolve collisions
  const byId = new Map<string, any>();
  const byGroupAndName = new Map<string, any>();
  const byGroupAndPartyName = new Map<string, any>();
  const nameToIds = new Map<string, Set<string>>();

  const indexLedger = (l: any) => {
    const lid = String(l.id);
    byId.set(lid, l);
    const gKey = normalizePartyLedgerKey(l.group_name);
    const lNameNorm = String(l.name || "").trim().toLowerCase();
    if (lNameNorm) {
      byGroupAndName.set(`${gKey}::${lNameNorm}`, l);
      let set = nameToIds.get(lNameNorm);
      if (!set) {
        set = new Set<string>();
        nameToIds.set(lNameNorm, set);
      }
      set.add(lid);
    }
    const pNameNorm = String(l.extra?.partyName || "").trim().toLowerCase();
    if (pNameNorm) {
      byGroupAndPartyName.set(`${gKey}::${pNameNorm}`, l);
    }
  };

  for (const l of ledgerRows) indexLedger(l);

  const upserts: Array<{
    id: string;
    code: string;
    name: string;
    groupName: string;
    openingBalance: number;
    description: string;
    extraJson: string;
  }> = [];

  const planParty = (partyType: "customer" | "supplier", partyId: string, partyName: string, groupName: string) => {
    const ledgerId = buildPartyLedgerId(partyType, partyId);
    const groupKey = normalizePartyLedgerKey(groupName);
    const nameNorm = partyName.toLowerCase();
    const existing =
      byId.get(ledgerId) ||
      byGroupAndName.get(`${groupKey}::${nameNorm}`) ||
      byGroupAndPartyName.get(`${groupKey}::${nameNorm}`);

    const targetId = existing ? String(existing.id) : ledgerId;
    const conflictingIds = nameToIds.get(nameNorm);
    const hasNameConflict = Boolean(
      conflictingIds && (conflictingIds.size > 1 || (conflictingIds.size === 1 && !conflictingIds.has(targetId)))
    );
    const displayName = hasNameConflict
      ? `${partyName}${partyType === "supplier" ? " (Supplier)" : " (Customer)"}`
      : partyName;

    const existingExtra = existing?.extra && typeof existing.extra === "object" ? existing.extra : {};
    // Preserve custom group assignment if the user manually moved this ledger (e.g., to SHIPMENT PAYABLE / PAYABLE)
    const existingGroupTrim = String(existing?.group_name || "").trim();
    const effectiveGroupName =
      existingExtra.customGroup === true && existingGroupTrim ? existingGroupTrim : groupName;
    const nextExtra = {
      ...existingExtra,
      partyType,
      partyId,
      partyName,
      autoLinked: true,
    };
    const description =
      existing?.description ||
      (partyType === "customer"
        ? `Customer Ledger — ${partyName}`
        : `Supplier Ledger — ${partyName}`);

    // Skip write completely if existing ledger already matches in full
    const unchanged =
      Boolean(existing) &&
      String(existing.name || "") === displayName &&
      String(existing.group_name || "") === effectiveGroupName &&
      String(existing.description || "") === description &&
      existingExtra.partyType === partyType &&
      existingExtra.partyId === partyId &&
      existingExtra.partyName === partyName &&
      existingExtra.autoLinked === true;

    const virtualRow = {
      id: targetId,
      name: displayName,
      group_name: effectiveGroupName,
      opening_balance: Number(existing?.opening_balance || 0),
      description,
      extra: nextExtra,
    };
    indexLedger(virtualRow);

    if (!unchanged) {
      upserts.push({
        id: targetId,
        code: partyType === "customer" ? "CUST" : "SUPP",
        name: displayName,
        groupName: effectiveGroupName,
        openingBalance: Number(existing?.opening_balance || 0),
        description,
        extraJson: JSON.stringify(nextExtra),
      });
    }
  };

  for (const c of customers) {
    planParty("customer", String(c.id).trim(), String(c.name).trim(), debtorsGroup);
  }
  for (const s of suppliers) {
    planParty("supplier", String(s.id).trim(), String(s.name).trim(), creditorsGroup);
  }

  if (upserts.length === 0) return;

  // Use multi-row bulk upsert on the live pool; fall back to single-row statements for lightweight mock clients
  if (isPool && upserts.length > 1) {
    const CHUNK = 150;
    for (let start = 0; start < upserts.length; start += CHUNK) {
      const chunk = upserts.slice(start, start + CHUNK);
      const values: any[] = [];
      const placeholders = chunk.map((u, idx) => {
        const b = idx * 7;
        values.push(u.id, u.code, u.name, u.groupName, u.openingBalance, u.description, u.extraJson);
        return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7})`;
      });
      await client.query(
        `INSERT INTO account_ledgers (id, code, name, group_name, opening_balance, description, extra)
         VALUES ${placeholders.join(", ")}
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           group_name = EXCLUDED.group_name,
           description = EXCLUDED.description,
           extra = EXCLUDED.extra`,
        values
      );
    }
  } else {
    for (const u of upserts) {
      await client.query(
        `INSERT INTO account_ledgers (id, code, name, group_name, opening_balance, description, extra)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           group_name = EXCLUDED.group_name,
           description = EXCLUDED.description,
           extra = EXCLUDED.extra`,
        [u.id, u.code, u.name, u.groupName, u.openingBalance, u.description, u.extraJson]
      );
    }
  }
}
