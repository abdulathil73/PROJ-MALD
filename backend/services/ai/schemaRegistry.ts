import { executeReadOnlyQuery, getActiveCompanyId, type CompanyId } from "../../db/index.js";

export interface TableSchemaInfo {
  tableName: string;
  tableType: "BASE TABLE" | "VIEW";
  columns: Array<{ name: string; dataType: string }>;
}

export interface LiveSchemaSnapshot {
  refreshedAt: string;
  activeSchema: string;
  tables: Record<string, TableSchemaInfo>;
  employeeTableName: string | null;
  godownMasterTableName: string | null;
  attendanceTableName: string | null;
  salaryTableName: string | null;
  brsTableName: string | null;
  costingTableName: string | null;
  offersTableName: string | null;
  closingStockTableName: string | null;
  creditReminderTableName: string | null;
  customTables: string[];
}

const INTERNAL_IGNORED_TABLES = new Set([
  "company_documents",
  "ai_audit_logs",
  "ai_chat_history",
  "deleted_products",
]);

const SENSITIVE_COLUMN_RE = /^(password|password_hash|passwd|secret|api_key|access_token|refresh_token)$/i;

const CORE_KNOWN_TABLES = new Set([
  "products",
  "customers",
  "suppliers",
  "stock_entries",
  "invoice_items",
  "entry_payments",
  "vouchers",
  "spoilages",
  "users",
  "account_groups",
  "account_ledgers",
  "categories",
  "units",
  "packing_types",
  "godowns",
  "attendance_records",
  "salary_sheets",
  "closing_stocks",
  "offers",
  "costing_records",
  "credit_reminder_log",
  "brs_reconciliations",
  "v_ai_stock_movements",
  "v_ai_product_stock",
  "v_ai_customer_credit",
  "v_ai_supplier_summary",
  "v_ai_employees_overview",
  "v_ai_brs_summary",
  "v_ai_costing_summary",
]);

const SCHEMA_TTL_MS = 30_000;
const cachedSnapshots = new Map<CompanyId, { snapshot: LiveSchemaSnapshot; expiresAt: number }>();

function pickMatchingTable(
  tables: Record<string, TableSchemaInfo>,
  allTableNames: string[],
  candidates: string[],
  fallbackRegex?: RegExp
): string | null {
  for (const cand of candidates) {
    if (tables[cand]) return cand;
  }
  if (fallbackRegex) {
    const match = allTableNames.find((t) => fallbackRegex.test(t));
    if (match) return match;
  }
  return null;
}

/**
 * Dynamically introspects PostgreSQL `information_schema` using `current_schema()`
 * so whether the app runs on PGlite, `public`, or isolated per-company schemas,
 * any newly added table or column (e.g., BRS, costing, attendance, payroll, custom tables)
 * is discovered and exposed adaptively without manual code changes.
 */
export async function getLiveSchemaSnapshot(forceRefresh = false): Promise<LiveSchemaSnapshot> {
  const companyId = getActiveCompanyId();
  const cached = cachedSnapshots.get(companyId);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.snapshot;
  }

  const rows = await executeReadOnlyQuery<{
    table_schema: string;
    table_name: string;
    table_type: "BASE TABLE" | "VIEW";
    column_name: string;
    data_type: string;
  }>(`
    SELECT
      t.table_schema,
      t.table_name,
      t.table_type,
      c.column_name,
      c.data_type
    FROM information_schema.tables t
    JOIN information_schema.columns c
      ON c.table_schema = t.table_schema AND c.table_name = t.table_name
    WHERE t.table_schema = current_schema()
    ORDER BY t.table_name, c.ordinal_position
  `);

  const activeSchema = rows[0]?.table_schema || "public";
  const tables: Record<string, TableSchemaInfo> = {};

  for (const r of rows) {
    if (INTERNAL_IGNORED_TABLES.has(r.table_name)) continue;
    if (SENSITIVE_COLUMN_RE.test(r.column_name)) continue;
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

  const employeeTableName = pickMatchingTable(
    tables,
    allTableNames,
    ["v_ai_employees_overview", "v_employees_summary", "employees", "staff", "staffs", "hr_employees", "users"],
    /^(employee|staff|hr_)/i
  );

  const godownMasterTableName = pickMatchingTable(
    tables,
    allTableNames,
    ["v_godown_master", "godowns", "warehouses"],
    /^(godown|warehouse)/i
  );

  const attendanceTableName = pickMatchingTable(
    tables,
    allTableNames,
    ["attendance_records", "attendance"],
    /attendance/i
  );

  const salaryTableName = pickMatchingTable(
    tables,
    allTableNames,
    ["salary_sheets", "payroll", "salaries"],
    /(salary|payroll)/i
  );

  const brsTableName = pickMatchingTable(
    tables,
    allTableNames,
    ["v_ai_brs_summary", "brs_reconciliations", "bank_reconciliations"],
    /(brs|reconcil)/i
  );

  const costingTableName = pickMatchingTable(
    tables,
    allTableNames,
    ["v_ai_costing_summary", "costing_records", "costings"],
    /costing/i
  );

  const offersTableName = pickMatchingTable(
    tables,
    allTableNames,
    ["offers", "discounts", "promotions"],
    /^(offer|discount|promo)/i
  );

  const closingStockTableName = pickMatchingTable(
    tables,
    allTableNames,
    ["closing_stocks"],
    /closing_stock/i
  );

  const creditReminderTableName = pickMatchingTable(
    tables,
    allTableNames,
    ["credit_reminder_log", "credit_reminder_logs"],
    /credit_reminder/i
  );

  const customTables = allTableNames.filter(
    (t) => !CORE_KNOWN_TABLES.has(t) && tables[t]?.tableType === "BASE TABLE"
  );

  const snapshot: LiveSchemaSnapshot = {
    refreshedAt: new Date().toISOString(),
    activeSchema,
    tables,
    employeeTableName,
    godownMasterTableName,
    attendanceTableName,
    salaryTableName,
    brsTableName,
    costingTableName,
    offersTableName,
    closingStockTableName,
    creditReminderTableName,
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

/** Picks the primary natural key column for duplicate inspection on any live table (including custom tables). */
export function detectNaturalKeyColumn(info: TableSchemaInfo): string | null {
  const colNames = info.columns.map((c) => c.name);
  const preferred = [
    "name",
    "product_name",
    "customer_name",
    "supplier_name",
    "employee_name",
    "short_name",
    "code",
    "voucher_no",
    "invoice_no",
    "reference_no",
    "title",
    "employee_id",
  ];
  for (const cand of preferred) {
    if (colNames.includes(cand)) return cand;
  }
  return null;
}

/** Adaptive schema digest injected into the read-only SQL explorer tool description covering ALL live tables & views. */
export function formatCompactSchemaDigest(snapshot: LiveSchemaSnapshot): string {
  const priorityOrder = [
    "v_ai_product_stock",
    "v_ai_customer_credit",
    "v_ai_supplier_summary",
    "v_ai_stock_movements",
    "v_ai_employees_overview",
    "v_ai_brs_summary",
    "v_ai_costing_summary",
    "products",
    "customers",
    "suppliers",
    "stock_entries",
    "invoice_items",
    "entry_payments",
    "vouchers",
    "spoilages",
    "users",
    "godowns",
    "categories",
    "units",
    "packing_types",
    "account_groups",
    "account_ledgers",
    "attendance_records",
    "salary_sheets",
    "closing_stocks",
    "offers",
    "costing_records",
    "brs_reconciliations",
    "credit_reminder_log",
    ...snapshot.customTables,
    ...Object.keys(snapshot.tables),
  ];

  const seen = new Set<string>();
  const lines: string[] = [];

  for (const name of priorityOrder) {
    if (seen.has(name) || !snapshot.tables[name]) continue;
    seen.add(name);
    const info = snapshot.tables[name];
    const cols = info.columns
      .map((c) => c.name)
      .filter((c) => !SENSITIVE_COLUMN_RE.test(c) && c !== "extra")
      .slice(0, 16)
      .join(", ");
    lines.push(`- ${info.tableName} (${info.tableType === "VIEW" ? "view" : "table"}): [${cols}]`);
  }

  return lines.join("\n");
}
