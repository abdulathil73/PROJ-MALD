import { executeReadOnlyQuery, getActiveCompanyId, type CompanyId } from "../../db/index.js";

export interface TableSchemaInfo {
  tableName: string;
  tableType: "BASE TABLE" | "VIEW";
  columns: Array<{ name: string; dataType: string }>;
}

export interface LiveSchemaSnapshot {
  refreshedAt: string;
  tables: Record<string, TableSchemaInfo>;
  employeeTableName: string | null;
  godownMasterTableName: string | null;
  customTables: string[];
}

const INTERNAL_IGNORED_TABLES = new Set([
  "company_documents",
  "ai_audit_logs",
  "deleted_products",
]);

const CORE_KNOWN_TABLES = new Set([
  "products",
  "customers",
  "suppliers",
  "stock_entries",
  "invoice_items",
  "entry_payments",
  "vouchers",
  "spoilages",
  "v_ai_stock_movements",
  "v_ai_product_stock",
  "v_ai_customer_credit",
  "v_ai_supplier_summary",
]);

const SCHEMA_TTL_MS = 300_000;
const cachedSnapshots = new Map<CompanyId, { snapshot: LiveSchemaSnapshot; expiresAt: number }>();

/**
 * Introspects PostgreSQL `information_schema` so when the database team adds new tables
 * (e.g., `employees`, `staff`, `payroll`, `godowns`, `branches`) or new columns,
 * the Agentic RAG discovers and queries them without rewriting orchestrator code.
 */
export async function getLiveSchemaSnapshot(forceRefresh = false): Promise<LiveSchemaSnapshot> {
  const companyId = getActiveCompanyId();
  const cached = cachedSnapshots.get(companyId);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.snapshot;
  }

  const rows = await executeReadOnlyQuery<{
    table_name: string;
    table_type: "BASE TABLE" | "VIEW";
    column_name: string;
    data_type: string;
  }>(`
    SELECT
      t.table_name,
      t.table_type,
      c.column_name,
      c.data_type
    FROM information_schema.tables t
    JOIN information_schema.columns c
      ON c.table_schema = t.table_schema AND c.table_name = t.table_name
    WHERE t.table_schema = 'public'
    ORDER BY t.table_name, c.ordinal_position
  `);

  const tables: Record<string, TableSchemaInfo> = {};
  for (const r of rows) {
    if (INTERNAL_IGNORED_TABLES.has(r.table_name)) continue;
    if (!tables[r.table_name]) {
      tables[r.table_name] = {
        tableName: r.table_name,
        tableType: r.table_type,
        columns: [],
      };
    }
    tables[r.table_name].columns.push({
      name: r.column_name,
      dataType: r.data_type,
    });
  }

  const allTableNames = Object.keys(tables);
  const employeeCandidates = ["v_employees_summary", "employees", "staff", "staffs", "hr_employees"];
  const employeeTableName =
    employeeCandidates.find((cand) => Boolean(tables[cand])) ||
    allTableNames.find((t) => /^(employee|staff)/i.test(t)) ||
    null;

  const godownCandidates = ["v_godown_master", "godowns", "warehouses"];
  const godownMasterTableName = godownCandidates.find((cand) => Boolean(tables[cand])) || null;

  const customTables = allTableNames.filter((t) => !CORE_KNOWN_TABLES.has(t));

  const snapshot: LiveSchemaSnapshot = {
    refreshedAt: new Date().toISOString(),
    tables,
    employeeTableName,
    godownMasterTableName,
    customTables,
  };

  cachedSnapshots.set(companyId, {
    snapshot,
    expiresAt: Date.now() + SCHEMA_TTL_MS,
  });
  return snapshot;
}

export function invalidateSchemaSnapshot(): void {
  cachedSnapshots.clear();
}

const COMPACT_SECONDARY_TABLES = new Set([
  "ai_chat_history",
  "entry_payments",
  "invoice_items",
  "account_groups",
  "account_ledgers",
  "categories",
  "units",
  "packing_types",
  "godowns",
  "credit_reminder_settings",
  "credit_reminder_logs",
  "attendance_records",
  "salary_sheets",
]);

/** Compact schema digest injected into the read-only SQL explorer tool description. */
export function formatCompactSchemaDigest(snapshot: LiveSchemaSnapshot): string {
  const priorityOrder = [
    "v_ai_product_stock",
    "v_ai_customer_credit",
    "v_ai_supplier_summary",
    "v_ai_stock_movements",
    "products",
    "customers",
    "suppliers",
    "stock_entries",
    "vouchers",
    "spoilages",
    "users",
    ...snapshot.customTables.filter((t) => !COMPACT_SECONDARY_TABLES.has(t)),
  ];

  const seen = new Set<string>();
  const lines: string[] = [];

  for (const name of priorityOrder) {
    if (seen.has(name) || !snapshot.tables[name]) continue;
    seen.add(name);
    const info = snapshot.tables[name];
    const cols = info.columns.map((c) => c.name).slice(0, 14).join(", ");
    lines.push(`- ${info.tableName} (${info.tableType === "VIEW" ? "view" : "table"}): [${cols}]`);
  }

  return lines.join("\n");
}
