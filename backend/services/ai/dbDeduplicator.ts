import { executeReadOnlyQuery } from "../../db/index.js";
import { detectNaturalKeyColumn, type LiveSchemaSnapshot } from "./schemaRegistry.js";

export interface DuplicateGroupInfo {
  entity: string;
  value: string;
  occurrencesInDb: number;
}

export interface DeduplicationResult<T> {
  uniqueRows: T[];
  duplicatesDetectedInDb: boolean;
  duplicateGroups: DuplicateGroupInfo[];
  hiddenDuplicateCount: number;
}

function normalizeBusinessKey(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Deduplicates rows retrieved from PostgreSQL by a natural business key so the AI
 * NEVER outputs duplicate rows or double-counts them, while capturing every duplicate
 * identified in the database so the AI can transparently alert the user.
 */
export function deduplicateRecords<T>(
  rows: T[],
  options: {
    entity: string;
    keyFn: (row: T) => string | null | undefined;
    labelFn: (row: T) => string;
  }
): DeduplicationResult<T> {
  const uniqueRows: T[] = [];
  const counts = new Map<string, { label: string; count: number }>();
  let hiddenDuplicateCount = 0;

  for (const row of rows) {
    const rawKey = options.keyFn(row);
    const norm = normalizeBusinessKey(rawKey);
    if (!norm) {
      uniqueRows.push(row);
      continue;
    }

    const existing = counts.get(norm);
    if (!existing) {
      counts.set(norm, { label: String(options.labelFn(row) || rawKey).trim(), count: 1 });
      uniqueRows.push(row);
    } else {
      existing.count += 1;
      hiddenDuplicateCount += 1;
    }
  }

  const duplicateGroups: DuplicateGroupInfo[] = [];
  for (const info of counts.values()) {
    if (info.count > 1) {
      duplicateGroups.push({
        entity: options.entity,
        value: info.label,
        occurrencesInDb: info.count,
      });
    }
  }

  return {
    uniqueRows,
    duplicatesDetectedInDb: duplicateGroups.length > 0,
    duplicateGroups,
    hiddenDuplicateCount,
  };
}

/**
 * Deduplicates arbitrary read-only SQL query rows (from `run_readonly_erp_sql`)
 * without exposing repeated records, identifying duplicates by canonical row signature
 * (ignoring surrogate IDs/timestamps) or obvious primary entity name when single-entity rows repeat.
 */
export function deduplicateSqlResultRows(rows: Record<string, any>[]): DeduplicationResult<Record<string, any>> {
  if (!Array.isArray(rows) || rows.length <= 1) {
    return {
      uniqueRows: rows || [],
      duplicatesDetectedInDb: false,
      duplicateGroups: [],
      hiddenDuplicateCount: 0,
    };
  }

  const ignoredMetaCols = new Set(["id", "seq_order", "created_at", "updated_at", "product_id", "customer_id", "supplier_id"]);
  const keys = Object.keys(rows[0] || {});
  const entityNameCol = [
    "product_name",
    "customer_name",
    "supplier_name",
    "employee_name",
    "voucher_no",
    "invoice_no",
    "name",
    "code",
    "title",
  ].find((c) => keys.includes(c));

  const hasPerGodownOrLineBreakdown = keys.some((k) =>
    ["godown", "entry_id", "date", "month", "invoice_no", "voucher_no"].includes(k) && k !== entityNameCol
  );

  return deduplicateRecords(rows, {
    entity: entityNameCol ? entityNameCol.replace(/_/g, " ") : "Record",
    keyFn: (row) => {
      if (entityNameCol && !hasPerGodownOrLineBreakdown) {
        const v = row[entityNameCol];
        if (v !== null && v !== undefined && String(v).trim() !== "") {
          return String(v);
        }
      }
      const canonicalParts = keys
        .filter((k) => !ignoredMetaCols.has(k))
        .sort()
        .map((k) => `${k}=${normalizeBusinessKey(typeof row[k] === "object" && row[k] !== null ? JSON.stringify(row[k]) : row[k])}`);
      return canonicalParts.join("|");
    },
    labelFn: (row) => {
      if (entityNameCol && row[entityNameCol]) return String(row[entityNameCol]);
      const firstNonId = keys.find((k) => !ignoredMetaCols.has(k) && row[k] !== null && row[k] !== "");
      return firstNonId ? String(row[firstNonId]) : "Duplicate row";
    },
  });
}

export function buildDuplicateAuditPayload(groups: DuplicateGroupInfo[]): Record<string, any> | undefined {
  if (!groups || groups.length === 0) return undefined;
  return {
    duplicatesDetectedInDb: true,
    duplicateGroupsCount: groups.length,
    duplicateRecords: groups,
    handlingPolicy:
      "Duplicate entries were hidden from the main list so each unique record is shown once. Explicitly inform the user under 'Duplicate Records Identified in Database' which records are identified as duplicates in the database and how many times they appear.",
  };
}

interface DuplicateScanTarget {
  tableName: string;
  entityLabel: string;
  keyColumn: string;
  extraWhere?: string;
}

const KNOWN_DUPLICATE_SCAN_CONFIG: Record<string, { entityLabel: string; keyColumn: string; extraWhere?: string }> = {
  products: { entityLabel: "Product", keyColumn: "name" },
  customers: { entityLabel: "Customer", keyColumn: "name" },
  suppliers: { entityLabel: "Supplier", keyColumn: "name" },
  users: { entityLabel: "Employee / User", keyColumn: "employee_name" },
  godowns: { entityLabel: "Godown", keyColumn: "code" },
  categories: { entityLabel: "Category", keyColumn: "name" },
  units: { entityLabel: "Unit", keyColumn: "short_name" },
  packing_types: { entityLabel: "Packing Type", keyColumn: "name" },
  account_groups: { entityLabel: "Account Group", keyColumn: "name" },
  account_ledgers: { entityLabel: "Account Ledger", keyColumn: "name" },
  offers: { entityLabel: "Offer", keyColumn: "code" },
  vouchers: { entityLabel: "Voucher", keyColumn: "voucher_no", extraWhere: "COALESCE(TRIM(voucher_no), '') <> ''" },
  stock_entries: {
    entityLabel: "Invoice Number",
    keyColumn: "invoice_no",
    extraWhere: "COALESCE(TRIM(invoice_no), '') <> '' AND COALESCE(sub_type, '') NOT IN ('stock_transfer')",
  },
  brs_reconciliations: { entityLabel: "BRS Reconciliation", keyColumn: "title", extraWhere: "COALESCE(TRIM(title), '') <> ''" },
  costing_records: {
    entityLabel: "Costing Record",
    keyColumn: "reference_no",
    extraWhere: "COALESCE(TRIM(reference_no), '') <> ''",
  },
};

function formatHumanEntityLabel(tableName: string): string {
  return tableName
    .replace(/^v_ai_/i, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Adaptively scans ALL live base tables (core + newly added + custom tables discovered via information_schema)
 * to identify any duplicate records currently present in PostgreSQL.
 */
export async function scanDatabaseForDuplicates(schema: LiveSchemaSnapshot): Promise<{
  scannedEntities: string[];
  duplicatesDetectedInDb: boolean;
  totalDuplicateGroups: number;
  duplicateRecords: DuplicateGroupInfo[];
}> {
  const targets: DuplicateScanTarget[] = [];

  for (const [tableName, info] of Object.entries(schema.tables)) {
    if (info.tableType !== "BASE TABLE") continue;
    const known = KNOWN_DUPLICATE_SCAN_CONFIG[tableName];
    if (known) {
      if (info.columns.some((c) => c.name === known.keyColumn)) {
        targets.push({
          tableName,
          entityLabel: known.entityLabel,
          keyColumn: known.keyColumn,
          extraWhere: known.extraWhere,
        });
      }
      continue;
    }

    // Adaptive scan for any newly added custom tables in PostgreSQL!
    const keyCol = detectNaturalKeyColumn(info);
    if (keyCol) {
      targets.push({
        tableName,
        entityLabel: formatHumanEntityLabel(tableName),
        keyColumn: keyCol,
      });
    }
  }

  const results = await Promise.all(
    targets.map(async (t) => {
      try {
        const whereClause = t.extraWhere
          ? `WHERE ${t.extraWhere} AND COALESCE(TRIM("${t.keyColumn}"::text), '') <> ''`
          : `WHERE COALESCE(TRIM("${t.keyColumn}"::text), '') <> ''`;
        const rows = await executeReadOnlyQuery<{ sample_value: string; dup_count: number }>(`
          SELECT
            MIN(TRIM("${t.keyColumn}"::text)) AS sample_value,
            COUNT(*)::int AS dup_count
          FROM "${t.tableName}"
          ${whereClause}
          GROUP BY LOWER(TRIM("${t.keyColumn}"::text))
          HAVING COUNT(*) > 1
          ORDER BY dup_count DESC, sample_value ASC
          LIMIT 25
        `);
        return rows.map((r) => ({
          entity: t.entityLabel,
          value: r.sample_value,
          occurrencesInDb: Number(r.dup_count),
        }));
      } catch {
        return [] as DuplicateGroupInfo[];
      }
    })
  );

  const duplicateRecords = results.flat();
  return {
    scannedEntities: targets.map((t) => t.entityLabel),
    duplicatesDetectedInDb: duplicateRecords.length > 0,
    totalDuplicateGroups: duplicateRecords.length,
    duplicateRecords,
  };
}
