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

CREATE INDEX IF NOT EXISTS idx_entries_date ON stock_entries(date);
CREATE INDEX IF NOT EXISTS idx_entries_invoice_no ON stock_entries(invoice_no);
CREATE INDEX IF NOT EXISTS idx_entries_sub_type ON stock_entries(sub_type);
CREATE INDEX IF NOT EXISTS idx_entries_partner ON stock_entries(partner);
CREATE INDEX IF NOT EXISTS idx_items_entry_id ON invoice_items(entry_id);
CREATE INDEX IF NOT EXISTS idx_items_prod_godown ON invoice_items(product_id, godown);
CREATE INDEX IF NOT EXISTS idx_payments_entry_id ON entry_payments(entry_id);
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
