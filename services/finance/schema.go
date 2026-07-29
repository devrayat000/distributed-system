package main

import (
	"database/sql"
	"log"
)

// Idempotent DDL for finance_domain, applied at boot.
//
// This replaces GORM AutoMigrate, which could not have worked as written: it
// was pointed at "finance_domain.invoices" as a table name while the schema
// itself did not exist yet.
const schemaDDL = `
-- Chart of accounts. Seeded per organization on first use so double-entry
-- postings always have both sides to land on.
CREATE TABLE IF NOT EXISTS finance_domain.chart_of_accounts (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  code            VARCHAR(16)  NOT NULL,
  name            VARCHAR(255) NOT NULL,
  account_type    VARCHAR(32)  NOT NULL,
  normal_balance  VARCHAR(8)   NOT NULL,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fin_coa_org ON finance_domain.chart_of_accounts (organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_coa_code ON finance_domain.chart_of_accounts (organization_id, code);

CREATE TABLE IF NOT EXISTS finance_domain.tax_rates (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  name            VARCHAR(120) NOT NULL,
  rate            NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  is_default      BOOLEAN      NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fin_tax_org ON finance_domain.tax_rates (organization_id);

CREATE TABLE IF NOT EXISTS finance_domain.invoices (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  invoice_number  VARCHAR(64)  NOT NULL,
  order_id        VARCHAR(255),
  account_id      VARCHAR(255),
  status          VARCHAR(32)   NOT NULL DEFAULT 'draft',
  currency        VARCHAR(3)    NOT NULL DEFAULT 'USD',
  subtotal        NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  tax_total       NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  total           NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  amount_paid     NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  issue_date      DATE          NOT NULL DEFAULT CURRENT_DATE,
  due_date        DATE          NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '30 days'),
  posted_at       TIMESTAMPTZ,
  paid_at         TIMESTAMPTZ,
  document_id     VARCHAR(255),
  notes           TEXT,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fin_invoices_org ON finance_domain.invoices (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fin_invoices_status ON finance_domain.invoices (organization_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_invoices_number ON finance_domain.invoices (organization_id, invoice_number);
-- One invoice per fulfilled order, which is what makes the event consumer
-- idempotent when a stream entry is redelivered.
CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_invoices_order
  ON finance_domain.invoices (organization_id, order_id) WHERE order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS finance_domain.invoice_line_items (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  invoice_id      VARCHAR(255) NOT NULL REFERENCES finance_domain.invoices(id) ON DELETE CASCADE,
  description     VARCHAR(500) NOT NULL,
  quantity        NUMERIC(15,3) NOT NULL DEFAULT 1,
  unit_price      NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  tax_rate        NUMERIC(5,2)  NOT NULL DEFAULT 0.00,
  line_total      NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fin_inv_lines_invoice ON finance_domain.invoice_line_items (invoice_id);

CREATE TABLE IF NOT EXISTS finance_domain.payments (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  invoice_id      VARCHAR(255) NOT NULL REFERENCES finance_domain.invoices(id) ON DELETE CASCADE,
  amount          NUMERIC(15,2) NOT NULL,
  payment_method  VARCHAR(32)   NOT NULL DEFAULT 'bank_transfer',
  reference       VARCHAR(255),
  received_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT chk_payment_positive CHECK (amount > 0)
);
CREATE INDEX IF NOT EXISTS idx_fin_payments_org ON finance_domain.payments (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fin_payments_invoice ON finance_domain.payments (invoice_id);

CREATE TABLE IF NOT EXISTS finance_domain.credit_notes (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  credit_number   VARCHAR(64)  NOT NULL,
  invoice_id      VARCHAR(255) REFERENCES finance_domain.invoices(id) ON DELETE SET NULL,
  amount          NUMERIC(15,2) NOT NULL,
  reason          TEXT,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fin_credit_org ON finance_domain.credit_notes (organization_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fin_credit_number ON finance_domain.credit_notes (organization_id, credit_number);

-- The double-entry ledger. Rows are append-only: a correction is another pair
-- of entries, never an UPDATE.
CREATE TABLE IF NOT EXISTS finance_domain.ledger_entries (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  entry_group     VARCHAR(255) NOT NULL,
  account_code    VARCHAR(16)  NOT NULL,
  debit           NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  credit          NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  reference_type  VARCHAR(32),
  reference_id    VARCHAR(255),
  description     TEXT,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  -- An entry is one side or the other, never both and never neither.
  CONSTRAINT chk_ledger_one_sided CHECK (
    (debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)
  )
);
CREATE INDEX IF NOT EXISTS idx_fin_ledger_org ON finance_domain.ledger_entries (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fin_ledger_group ON finance_domain.ledger_entries (entry_group);
CREATE INDEX IF NOT EXISTS idx_fin_ledger_ref ON finance_domain.ledger_entries (organization_id, reference_type, reference_id);
`

func migrate(db *sql.DB) {
	if _, err := db.Exec(schemaDDL); err != nil {
		log.Fatalf("[finance-service] migration failed: %v", err)
	}
	log.Println("[finance-service] finance_domain schema ready")
}

// defaultAccounts is the minimum chart needed for the postings this service
// makes. Seeded per organization the first time one is touched.
var defaultAccounts = []struct {
	Code, Name, Type, Normal string
}{
	{"1100", "Accounts Receivable", "asset", "debit"},
	{"1000", "Cash and Bank", "asset", "debit"},
	{"2100", "Tax Payable", "liability", "credit"},
	{"4000", "Sales Revenue", "revenue", "credit"},
	{"4900", "Sales Returns and Allowances", "revenue", "debit"},
}

func seedChartOfAccounts(tx *sql.Tx, org string) error {
	for _, a := range defaultAccounts {
		if _, err := tx.Exec(`
			INSERT INTO finance_domain.chart_of_accounts
				(id, organization_id, code, name, account_type, normal_balance)
			VALUES ($1,$2,$3,$4,$5,$6)
			ON CONFLICT (organization_id, code) DO NOTHING`,
			newID("coa"), org, a.Code, a.Name, a.Type, a.Normal); err != nil {
			return err
		}
	}
	return nil
}
