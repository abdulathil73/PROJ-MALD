-- PostgreSQL Schema for RJ Group of Companies Trading ERP

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Other',
  unit TEXT NOT NULL DEFAULT 'kg',
  packing_type TEXT DEFAULT '',
  packing_types JSONB NOT NULL DEFAULT '[]'::jsonb,
  packing_prices JSONB NOT NULL DEFAULT '{}'::jsonb,
  buy_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  sell_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  is_perishable BOOLEAN NOT NULL DEFAULT FALSE,
  expiry_days INTEGER NOT NULL DEFAULT 0,
  gst_percent DOUBLE PRECISION,
  godown_stocks JSONB NOT NULL DEFAULT '{}'::jsonb,
  stock DOUBLE PRECISION,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT 'N/A',
  phone TEXT NOT NULL DEFAULT 'N/A',
  gst_no TEXT NOT NULL DEFAULT 'URP',
  email TEXT DEFAULT '',
  credit_limit_days INTEGER NOT NULL DEFAULT 0,
  credit_limit_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT 'N/A',
  phone TEXT NOT NULL DEFAULT 'N/A',
  gst_no TEXT NOT NULL DEFAULT 'URP',
  email TEXT DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_entries (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  product_id TEXT NOT NULL DEFAULT '',
  godown TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
  price_per_unit DOUBLE PRECISION NOT NULL DEFAULT 0,
  date TEXT NOT NULL,
  due_date TEXT,
  expiry_date TEXT,
  partner TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  sub_type TEXT,
  payment_type TEXT DEFAULT 'cash',
  partner_address TEXT DEFAULT '',
  partner_phone TEXT DEFAULT '',
  partner_gst TEXT DEFAULT '',
  gst_percent DOUBLE PRECISION DEFAULT 0,
  sub_total DOUBLE PRECISION DEFAULT 0,
  grand_total DOUBLE PRECISION DEFAULT 0,
  invoice_no TEXT,
  delivery_status TEXT DEFAULT 'not_delivered',
  godown_delivery_status JSONB NOT NULL DEFAULT '{}'::jsonb,
  product_delivery_status JSONB NOT NULL DEFAULT '{}'::jsonb,
  billed_invoice_no TEXT,
  is_billed BOOLEAN,
  paid_amount DOUBLE PRECISION DEFAULT 0,
  is_paid BOOLEAN DEFAULT FALSE,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoice_items (
  id BIGSERIAL PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES stock_entries(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  godown TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
  price_per_unit DOUBLE PRECISION NOT NULL DEFAULT 0,
  gst_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
  sub_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  grand_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  expiry_date TEXT,
  buy_price DOUBLE PRECISION,
  delivery_status TEXT DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS entry_payments (
  id BIGSERIAL PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES stock_entries(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS vouchers (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  voucher_no TEXT NOT NULL,
  type TEXT NOT NULL,
  date TEXT NOT NULL,
  debit_account TEXT NOT NULL,
  credit_account TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  mode TEXT NOT NULL DEFAULT 'cash',
  reference_no TEXT DEFAULT '',
  narration TEXT NOT NULL DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS spoilages (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  spoilage_no TEXT NOT NULL,
  product_id TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL,
  godown TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'kg',
  unit_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_loss DOUBLE PRECISION NOT NULL DEFAULT 0,
  date TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  logged_by TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS deleted_products (
  identifier TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  employee_id TEXT NOT NULL DEFAULT '',
  employee_name TEXT NOT NULL,
  username TEXT DEFAULT '',
  password TEXT DEFAULT '123',
  role TEXT NOT NULL DEFAULT 'Staff',
  responsibility TEXT DEFAULT '',
  basic_salary DOUBLE PRECISION NOT NULL DEFAULT 0,
  allowances DOUBLE PRECISION NOT NULL DEFAULT 0,
  overtime DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_salary DOUBLE PRECISION NOT NULL DEFAULT 0,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==============================================================================
-- DEDICATED TABLES FOR ALL MASTER & OPERATIONAL WEBSITE FEATURES
-- ==============================================================================

CREATE TABLE IF NOT EXISTS account_groups (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'Asset',
  description TEXT NOT NULL DEFAULT '',
  nature TEXT DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS account_ledgers (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT '',
  opening_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  name TEXT NOT NULL,
  hsn_code TEXT NOT NULL DEFAULT '',
  gst_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS units (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  short_name TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  decimal_places INTEGER NOT NULL DEFAULT 2,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS packing_types (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  name TEXT NOT NULL,
  capacity_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  capacity_unit TEXT NOT NULL DEFAULT 'kg',
  material TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS godowns (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  temperature TEXT NOT NULL DEFAULT 'Ambient Dry Storage',
  capacity_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  manager_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Active',
  notes TEXT NOT NULL DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS attendance_records (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  employee_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Present',
  remark TEXT NOT NULL DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (date, employee_id)
);

CREATE TABLE IF NOT EXISTS salary_sheets (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  employee_name TEXT NOT NULL DEFAULT '',
  worked_days DOUBLE PRECISION NOT NULL DEFAULT 30,
  overtime_hours DOUBLE PRECISION NOT NULL DEFAULT 0,
  deductions DOUBLE PRECISION NOT NULL DEFAULT 0,
  net_payable DOUBLE PRECISION NOT NULL DEFAULT 0,
  credit_account TEXT NOT NULL DEFAULT 'Petty Cash',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (month, employee_id)
);

CREATE TABLE IF NOT EXISTS closing_stocks (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  date TEXT NOT NULL,
  godown_id TEXT NOT NULL DEFAULT 'all',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  posted_at TEXT NOT NULL DEFAULT '',
  posted_by TEXT NOT NULL DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS day_end_reports (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  sheet_no TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  saved_by TEXT NOT NULL DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_day_end_reports_date ON day_end_reports(date DESC);

CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'Percentage Discount',
  discount_value TEXT NOT NULL DEFAULT '',
  min_order_qty TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  valid_till TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Active',
  usage_count INTEGER NOT NULL DEFAULT 0,
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS costing_records (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  reference_no TEXT NOT NULL DEFAULT '',
  supplier_name TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'MVR',
  exchange_rate DOUBLE PRECISION NOT NULL DEFAULT 1,
  total_freight DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_customs DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_other_costs DOUBLE PRECISION NOT NULL DEFAULT 0,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_closing_stocks_date ON closing_stocks(date);
CREATE INDEX IF NOT EXISTS idx_closing_stocks_date_godown_seq ON closing_stocks(date, LOWER(TRIM(godown_id)), seq_order DESC);
CREATE INDEX IF NOT EXISTS idx_closing_stocks_history_sort ON closing_stocks(date DESC, posted_at DESC, seq_order DESC);
CREATE INDEX IF NOT EXISTS idx_godowns_code ON godowns(code);

CREATE INDEX IF NOT EXISTS idx_products_name_lower ON products(LOWER(TRIM(name)));
CREATE INDEX IF NOT EXISTS idx_products_seq_order ON products(seq_order);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);

CREATE INDEX IF NOT EXISTS idx_customers_name_lower ON customers(LOWER(TRIM(name)));
CREATE INDEX IF NOT EXISTS idx_customers_seq_order ON customers(seq_order);
CREATE INDEX IF NOT EXISTS idx_suppliers_name_lower ON suppliers(LOWER(TRIM(name)));
CREATE INDEX IF NOT EXISTS idx_suppliers_seq_order ON suppliers(seq_order);

CREATE INDEX IF NOT EXISTS idx_categories_name_lower ON categories(LOWER(TRIM(name)));
CREATE INDEX IF NOT EXISTS idx_units_short_name_lower ON units(LOWER(TRIM(short_name)));
CREATE INDEX IF NOT EXISTS idx_deleted_products_id_lower ON deleted_products(LOWER(TRIM(identifier)));

CREATE INDEX IF NOT EXISTS idx_entries_date ON stock_entries(date);
CREATE INDEX IF NOT EXISTS idx_entries_seq_order ON stock_entries(seq_order);
CREATE INDEX IF NOT EXISTS idx_entries_type_subtype_date ON stock_entries(type, sub_type, date);
CREATE INDEX IF NOT EXISTS idx_entries_invoice_no ON stock_entries(invoice_no);
CREATE INDEX IF NOT EXISTS idx_entries_invoice_no_lower ON stock_entries(LOWER(TRIM(invoice_no)));
CREATE INDEX IF NOT EXISTS idx_entries_sub_type ON stock_entries(sub_type);
CREATE INDEX IF NOT EXISTS idx_entries_partner ON stock_entries(partner);
CREATE INDEX IF NOT EXISTS idx_entries_partner_lower ON stock_entries(LOWER(TRIM(partner)));
CREATE INDEX IF NOT EXISTS idx_entries_product_id ON stock_entries(product_id);
CREATE INDEX IF NOT EXISTS idx_entries_billed_invoice_no ON stock_entries(LOWER(TRIM(billed_invoice_no))) WHERE billed_invoice_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_entries_open_credit ON stock_entries(LOWER(TRIM(partner)), seq_order) WHERE type = 'out' AND payment_type = 'credit' AND COALESCE(is_paid, FALSE) = FALSE;
CREATE INDEX IF NOT EXISTS idx_items_entry_id ON invoice_items(entry_id);
CREATE INDEX IF NOT EXISTS idx_vouchers_seq_order ON vouchers(seq_order);
CREATE INDEX IF NOT EXISTS idx_vouchers_type_date_seq ON vouchers(type, date DESC, seq_order DESC);
CREATE INDEX IF NOT EXISTS idx_spoilages_product_id ON spoilages(product_id);
CREATE INDEX IF NOT EXISTS idx_users_username_lower ON users(LOWER(TRIM(username)));
CREATE INDEX IF NOT EXISTS idx_account_ledgers_group ON account_ledgers(group_name);
CREATE INDEX IF NOT EXISTS idx_account_ledgers_party ON account_ledgers((extra->>'partyType'), (extra->>'partyId')) WHERE extra ? 'partyId';
CREATE INDEX IF NOT EXISTS idx_items_prod_godown ON invoice_items(product_id, godown);
CREATE INDEX IF NOT EXISTS idx_payments_entry_id ON entry_payments(entry_id);

-- ==============================================================================
-- AGENTIC RAG, HYBRID PGVECTOR STORE, GOVERNANCE AUDIT & SEMANTIC VIEWS
-- ==============================================================================

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS vector;
EXCEPTION
  WHEN OTHERS THEN
    NULL;
END $$;

CREATE TABLE IF NOT EXISTS company_documents (
  id TEXT PRIMARY KEY,
  doc_type TEXT NOT NULL DEFAULT 'kb',
  title TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'operations',
  access_role TEXT NOT NULL DEFAULT 'MD',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  content TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  embedding_model TEXT NOT NULL DEFAULT 'embed-v5.0-fast',
  embedding_dim INTEGER NOT NULL DEFAULT 1024,
  embedding_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE company_documents ALTER COLUMN access_role SET DEFAULT 'MD';
UPDATE company_documents SET access_role = 'MD' WHERE access_role IN ('STAFF', 'MANAGER');

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
    ALTER TABLE company_documents ADD COLUMN IF NOT EXISTS embedding_vec vector(1024);
    CREATE INDEX IF NOT EXISTS idx_company_docs_hnsw
      ON company_documents USING hnsw (embedding_vec vector_cosine_ops);
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_company_docs_fts
  ON company_documents
  USING GIN (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content, '')));

CREATE INDEX IF NOT EXISTS idx_company_docs_type_role
  ON company_documents(doc_type, access_role);

-- Append-only immutable audit & observability trail (Agent Governance + AI Act + FinOps)
CREATE TABLE IF NOT EXISTS ai_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  trace_id TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT 'executive',
  user_role TEXT NOT NULL DEFAULT 'CEO',
  question_redacted TEXT NOT NULL,
  policy_decision TEXT NOT NULL DEFAULT 'allowed',
  intent_route TEXT NOT NULL DEFAULT 'agentic_rag',
  tools_called JSONB NOT NULL DEFAULT '[]'::jsonb,
  retrieved_doc_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  citations JSONB NOT NULL DEFAULT '[]'::jsonb,
  groundedness_score DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  citation_score DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  embed_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  model_used TEXT NOT NULL DEFAULT 'gemini-3.5-flash-lite',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_audit_created_at ON ai_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_audit_trace_id ON ai_audit_logs(trace_id);

-- AI Executive conversation history (cache memory for CEO / MD chats; resettable from the UI)
CREATE TABLE IF NOT EXISTS ai_chat_history (
  id BIGSERIAL PRIMARY KEY,
  role TEXT NOT NULL DEFAULT 'CEO',
  user_id TEXT,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  model_used TEXT,
  processing_time_ms INTEGER NOT NULL DEFAULT 0,
  groundedness_score DOUBLE PRECISION,
  cache_hit BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_chat_history_created_at ON ai_chat_history(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_chat_history_role ON ai_chat_history(role);
CREATE INDEX IF NOT EXISTS idx_ai_chat_history_user_created ON ai_chat_history(user_id, created_at DESC, id DESC);

-- Semantic Read-Only Views for Governed SQL Exploration & Executive Analytics
CREATE OR REPLACE VIEW v_ai_stock_movements AS
WITH raw_lines AS (
  SELECT
    se.id AS entry_id,
    se.date,
    se.type,
    se.sub_type,
    se.partner,
    se.invoice_no,
    COALESCE(NULLIF(ii.product_id, ''), se.product_id) AS product_id,
    COALESCE(NULLIF(ii.godown, ''), se.godown) AS godown,
    CASE WHEN ii.id IS NOT NULL THEN ii.quantity ELSE se.quantity END AS quantity,
    CASE WHEN ii.id IS NOT NULL THEN ii.price_per_unit ELSE se.price_per_unit END AS price_per_unit,
    CASE WHEN ii.id IS NOT NULL THEN ii.grand_total ELSE se.grand_total END AS line_total,
    COALESCE(NULLIF(ii.expiry_date, ''), se.expiry_date) AS expiry_date,
    COALESCE(NULLIF(ii.delivery_status, ''), se.delivery_status) AS effective_delivery_status
  FROM stock_entries se
  LEFT JOIN invoice_items ii ON ii.entry_id = se.id
  WHERE COALESCE(se.sub_type, '') NOT IN ('quotation', 'purchase_order')
)
SELECT
  entry_id,
  date,
  type,
  sub_type,
  partner,
  invoice_no,
  product_id,
  godown,
  quantity,
  CASE WHEN type = 'in' THEN quantity ELSE -quantity END AS signed_qty,
  price_per_unit,
  line_total,
  expiry_date
FROM raw_lines
WHERE
  COALESCE(sub_type, '') NOT IN ('grn', 'purchase-grn', 'purchase_grn', 'delivery_note', 'sales-delivery')
  OR effective_delivery_status = 'delivered';

CREATE OR REPLACE VIEW v_ai_product_stock AS
SELECT
  p.id AS product_id,
  p.name AS product_name,
  p.category,
  p.unit,
  p.buy_price,
  p.sell_price,
  ROUND((p.sell_price - p.buy_price)::numeric, 2)::double precision AS unit_margin,
  p.is_perishable,
  p.expiry_days,
  COALESCE(p.stock, COALESCE(mv.net_qty, 0)) AS current_stock,
  COALESCE(sp.spoilage_qty, 0) AS total_spoiled_qty,
  COALESCE(sp.spoilage_loss, 0) AS total_spoilage_loss,
  p.godown_stocks,
  p.packing_type,
  p.packing_types,
  p.packing_prices,
  COALESCE(p.gst_percent, 0) AS gst_percent
FROM products p
LEFT JOIN (
  SELECT product_id, SUM(signed_qty) AS net_qty
  FROM v_ai_stock_movements
  GROUP BY product_id
) mv ON mv.product_id = p.id
LEFT JOIN (
  SELECT product_id, SUM(quantity) AS spoilage_qty, SUM(total_loss) AS spoilage_loss
  FROM spoilages
  GROUP BY product_id
) sp ON sp.product_id = p.id;

CREATE OR REPLACE VIEW v_ai_customer_credit AS
SELECT
  c.id AS customer_id,
  c.name AS customer_name,
  c.address,
  c.phone,
  c.gst_no,
  c.email,
  c.credit_limit_days,
  c.credit_limit_amount,
  COALESCE(sales.invoice_count, 0) AS total_invoices,
  COALESCE(sales.total_billed, 0) AS total_sales_amount,
  COALESCE(sales.total_paid, 0) AS total_paid_amount,
  GREATEST(0, COALESCE(sales.total_billed, 0) - COALESCE(sales.total_paid, 0)) AS outstanding_balance,
  sales.earliest_unpaid_due_date,
  sales.last_order_date
FROM customers c
LEFT JOIN (
  SELECT
    se.partner,
    COUNT(*)::int AS invoice_count,
    SUM(CASE WHEN se.grand_total > 0 THEN se.grand_total ELSE se.quantity * se.price_per_unit END) AS total_billed,
    SUM(
      CASE
        WHEN se.is_paid = TRUE THEN (CASE WHEN se.grand_total > 0 THEN se.grand_total ELSE se.quantity * se.price_per_unit END)
        WHEN COALESCE(se.paid_amount, 0) > 0 THEN se.paid_amount
        WHEN COALESCE(ep.paid_sum, 0) > 0 THEN ep.paid_sum
        WHEN COALESCE(se.payment_type, 'cash') IN ('cash', 'card', 'transfer') THEN (CASE WHEN se.grand_total > 0 THEN se.grand_total ELSE se.quantity * se.price_per_unit END)
        ELSE 0
      END
    ) AS total_paid,
    MIN(CASE WHEN COALESCE(se.is_paid, FALSE) = FALSE AND COALESCE(se.payment_type, 'cash') = 'credit' THEN se.due_date ELSE NULL END) AS earliest_unpaid_due_date,
    MAX(se.date) AS last_order_date
  FROM stock_entries se
  LEFT JOIN (
    SELECT entry_id, SUM(amount) AS paid_sum
    FROM entry_payments
    WHERE method <> 'credit'
    GROUP BY entry_id
  ) ep ON ep.entry_id = se.id
  WHERE se.type = 'out' AND COALESCE(se.sub_type, '') NOT IN ('quotation', 'delivery_note', 'sales-delivery')
  GROUP BY se.partner
) sales ON LOWER(TRIM(sales.partner)) = LOWER(TRIM(c.name));

CREATE OR REPLACE VIEW v_ai_supplier_summary AS
SELECT
  s.id AS supplier_id,
  s.name AS supplier_name,
  s.address,
  s.phone,
  s.gst_no,
  s.email,
  COALESCE(pur.shipment_count, 0) AS total_shipments,
  COALESCE(pur.total_purchased, 0) AS total_purchase_amount,
  pur.last_purchase_date
FROM suppliers s
LEFT JOIN (
  SELECT
    partner,
    COUNT(*)::int AS shipment_count,
    SUM(CASE WHEN grand_total > 0 THEN grand_total ELSE quantity * price_per_unit END) AS total_purchased,
    MAX(date) AS last_purchase_date
  FROM stock_entries
  WHERE type = 'in' AND COALESCE(sub_type, '') NOT IN ('purchase_order')
  GROUP BY partner
) pur ON LOWER(TRIM(pur.partner)) = LOWER(TRIM(s.name));

CREATE INDEX IF NOT EXISTS idx_vouchers_type ON vouchers(type);

-- Credit recovery reminders: one row per (customer, kind, channel) attempt; prevents duplicate sends.
CREATE TABLE IF NOT EXISTS credit_reminder_log (
  id SERIAL PRIMARY KEY,
  customer_name TEXT NOT NULL,
  kind TEXT NOT NULL,            -- monthly | before_due | overdue
  channel TEXT NOT NULL,         -- email | whatsapp | viber
  status TEXT NOT NULL,          -- sent | failed | skipped
  detail TEXT NOT NULL DEFAULT '',
  invoice_nos TEXT NOT NULL DEFAULT '',
  dedupe_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS credit_reminder_log_sent_uq ON credit_reminder_log (dedupe_key) WHERE status = 'sent';
CREATE INDEX IF NOT EXISTS credit_reminder_log_created_idx ON credit_reminder_log (created_at DESC);

-- Bank Reconciliation Statements (BRS) history snapshots
CREATE TABLE IF NOT EXISTS brs_reconciliations (
  id TEXT PRIMARY KEY,
  seq_order BIGSERIAL,
  title TEXT NOT NULL DEFAULT '',
  bank_account TEXT NOT NULL DEFAULT 'All Bank Accounts',
  currency TEXT NOT NULL DEFAULT 'MVR',
  period_from TEXT NOT NULL DEFAULT '',
  period_to TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL DEFAULT '',
  opening_balance DOUBLE PRECISION,
  closing_balance DOUBLE PRECISION,
  bank_total_in DOUBLE PRECISION NOT NULL DEFAULT 0,
  bank_total_out DOUBLE PRECISION NOT NULL DEFAULT 0,
  book_total_in DOUBLE PRECISION NOT NULL DEFAULT 0,
  book_total_out DOUBLE PRECISION NOT NULL DEFAULT 0,
  net_difference DOUBLE PRECISION NOT NULL DEFAULT 0,
  matched_count INTEGER NOT NULL DEFAULT 0,
  mismatch_count INTEGER NOT NULL DEFAULT 0,
  missing_in_books_count INTEGER NOT NULL DEFAULT 0,
  missing_in_bank_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'mismatch',
  statement_rows JSONB NOT NULL DEFAULT '[]'::jsonb,
  reconciliation_result JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT NOT NULL DEFAULT '',
  extra JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_brs_created_at ON brs_reconciliations(created_at DESC);

-- Safe AI semantic views for newly added HR, Payroll, BRS, and Landed Costing modules (excludes passwords)
CREATE OR REPLACE VIEW v_ai_employees_overview AS
SELECT
  u.id,
  u.employee_id,
  u.employee_name,
  u.role,
  u.responsibility,
  u.basic_salary,
  u.allowances,
  u.overtime,
  u.total_salary,
  COALESCE(att.days_present, 0) AS days_present,
  COALESCE(att.days_absent, 0) AS days_absent,
  COALESCE(att.days_leave, 0) AS days_leave,
  att.last_attendance_date,
  sal.latest_salary_month,
  COALESCE(sal.latest_net_payable, 0) AS latest_net_payable
FROM users u
LEFT JOIN (
  SELECT
    employee_id,
    COUNT(*) FILTER (WHERE LOWER(status) = 'present')::int AS days_present,
    COUNT(*) FILTER (WHERE LOWER(status) = 'absent')::int AS days_absent,
    COUNT(*) FILTER (WHERE LOWER(status) LIKE '%leave%')::int AS days_leave,
    MAX(date) AS last_attendance_date
  FROM attendance_records
  GROUP BY employee_id
) att ON att.employee_id = u.employee_id OR att.employee_id = u.id
LEFT JOIN (
  SELECT DISTINCT ON (employee_id)
    employee_id,
    month AS latest_salary_month,
    net_payable AS latest_net_payable
  FROM salary_sheets
  ORDER BY employee_id, month DESC
) sal ON sal.employee_id = u.employee_id OR sal.employee_id = u.id;

CREATE OR REPLACE VIEW v_ai_brs_summary AS
SELECT
  id,
  title,
  bank_account,
  currency,
  period_from,
  period_to,
  opening_balance,
  closing_balance,
  bank_total_in,
  bank_total_out,
  book_total_in,
  book_total_out,
  net_difference,
  matched_count,
  mismatch_count,
  missing_in_books_count,
  missing_in_bank_count,
  status,
  created_at
FROM brs_reconciliations;

CREATE OR REPLACE VIEW v_ai_costing_summary AS
SELECT
  id,
  reference_no,
  supplier_name,
  currency,
  exchange_rate,
  total_freight,
  total_customs,
  total_other_costs,
  ROUND((total_freight + total_customs + total_other_costs)::numeric, 2)::double precision AS total_landed_overhead,
  notes,
  created_at
FROM costing_records;
