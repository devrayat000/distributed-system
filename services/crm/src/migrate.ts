import { pool } from "./db.js";

/**
 * Idempotent DDL for crm_domain, applied at boot.
 *
 * Run in-process rather than through drizzle-kit so the container needs no
 * extra tooling, no network and no ordering dance with compose -- the service
 * refuses to serve traffic until its own tables exist. src/schema.ts mirrors
 * this for query typing.
 */
const DDL = /* sql */ `
CREATE TABLE IF NOT EXISTS crm_domain.accounts (
  id                VARCHAR(255) PRIMARY KEY,
  organization_id   VARCHAR(255) NOT NULL,
  name              VARCHAR(255) NOT NULL,
  legal_name        VARCHAR(255),
  industry          VARCHAR(100),
  website           VARCHAR(255),
  phone             VARCHAR(50),
  email             VARCHAR(255),
  billing_address   TEXT,
  shipping_address  TEXT,
  owner_user_id     VARCHAR(255),
  status            VARCHAR(32)  NOT NULL DEFAULT 'prospect',
  annual_revenue    NUMERIC(15,2),
  employee_count    INTEGER,
  tags              TEXT[],
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_accounts_org      ON crm_domain.accounts (organization_id);
CREATE INDEX IF NOT EXISTS idx_crm_accounts_org_name ON crm_domain.accounts (organization_id, name);

CREATE TABLE IF NOT EXISTS crm_domain.contacts (
  id               VARCHAR(255) PRIMARY KEY,
  organization_id  VARCHAR(255) NOT NULL,
  account_id       VARCHAR(255) REFERENCES crm_domain.accounts(id) ON DELETE CASCADE,
  first_name       VARCHAR(120) NOT NULL,
  last_name        VARCHAR(120) NOT NULL,
  email            VARCHAR(255),
  phone            VARCHAR(50),
  title            VARCHAR(120),
  is_primary       BOOLEAN      NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_org     ON crm_domain.contacts (organization_id);
CREATE INDEX IF NOT EXISTS idx_crm_contacts_account ON crm_domain.contacts (organization_id, account_id);

CREATE TABLE IF NOT EXISTS crm_domain.leads (
  id                    VARCHAR(255) PRIMARY KEY,
  organization_id       VARCHAR(255) NOT NULL,
  name                  VARCHAR(255) NOT NULL,
  email                 VARCHAR(255) NOT NULL,
  phone                 VARCHAR(50),
  company               VARCHAR(255),
  source                VARCHAR(64)  NOT NULL DEFAULT 'web',
  status                VARCHAR(32)  NOT NULL DEFAULT 'new',
  score                 INTEGER      NOT NULL DEFAULT 0,
  owner_user_id         VARCHAR(255),
  converted_account_id  VARCHAR(255),
  converted_contact_id  VARCHAR(255),
  converted_deal_id     VARCHAR(255),
  converted_at          TIMESTAMPTZ,
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_leads_org        ON crm_domain.leads (organization_id);
CREATE INDEX IF NOT EXISTS idx_crm_leads_org_status ON crm_domain.leads (organization_id, status);

CREATE TABLE IF NOT EXISTS crm_domain.deals (
  id                  VARCHAR(255) PRIMARY KEY,
  organization_id     VARCHAR(255) NOT NULL,
  account_id          VARCHAR(255) REFERENCES crm_domain.accounts(id) ON DELETE SET NULL,
  contact_id          VARCHAR(255) REFERENCES crm_domain.contacts(id) ON DELETE SET NULL,
  title               VARCHAR(255) NOT NULL,
  amount              NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  currency            VARCHAR(3)   NOT NULL DEFAULT 'USD',
  stage               VARCHAR(32)  NOT NULL DEFAULT 'qualification',
  probability         INTEGER      NOT NULL DEFAULT 10,
  expected_close_date DATE,
  owner_user_id       VARCHAR(255),
  lost_reason         TEXT,
  closed_at           TIMESTAMPTZ,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_deals_org       ON crm_domain.deals (organization_id);
CREATE INDEX IF NOT EXISTS idx_crm_deals_org_stage ON crm_domain.deals (organization_id, stage);
CREATE INDEX IF NOT EXISTS idx_crm_deals_account   ON crm_domain.deals (organization_id, account_id);

CREATE TABLE IF NOT EXISTS crm_domain.activities (
  id                VARCHAR(255) PRIMARY KEY,
  organization_id   VARCHAR(255) NOT NULL,
  subject_type      VARCHAR(32)  NOT NULL,
  subject_id        VARCHAR(255) NOT NULL,
  type              VARCHAR(32)  NOT NULL DEFAULT 'task',
  subject           VARCHAR(255) NOT NULL,
  description       TEXT,
  due_at            TIMESTAMPTZ,
  completed_at      TIMESTAMPTZ,
  assignee_user_id  VARCHAR(255),
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_activities_org     ON crm_domain.activities (organization_id);
CREATE INDEX IF NOT EXISTS idx_crm_activities_subject ON crm_domain.activities (organization_id, subject_type, subject_id);
CREATE INDEX IF NOT EXISTS idx_crm_activities_due     ON crm_domain.activities (organization_id, due_at);

CREATE TABLE IF NOT EXISTS crm_domain.notes (
  id               VARCHAR(255) PRIMARY KEY,
  organization_id  VARCHAR(255) NOT NULL,
  subject_type     VARCHAR(32)  NOT NULL,
  subject_id       VARCHAR(255) NOT NULL,
  body             TEXT         NOT NULL,
  author_user_id   VARCHAR(255),
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_notes_org     ON crm_domain.notes (organization_id);
CREATE INDEX IF NOT EXISTS idx_crm_notes_subject ON crm_domain.notes (organization_id, subject_type, subject_id);

CREATE TABLE IF NOT EXISTS crm_domain.quotes (
  id               VARCHAR(255) PRIMARY KEY,
  organization_id  VARCHAR(255) NOT NULL,
  account_id       VARCHAR(255) REFERENCES crm_domain.accounts(id) ON DELETE SET NULL,
  deal_id          VARCHAR(255) REFERENCES crm_domain.deals(id) ON DELETE SET NULL,
  quote_number     VARCHAR(64)  NOT NULL,
  status           VARCHAR(32)  NOT NULL DEFAULT 'draft',
  currency         VARCHAR(3)   NOT NULL DEFAULT 'USD',
  subtotal         NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  discount_total   NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  tax_total        NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  total            NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  valid_until      DATE,
  notes            TEXT,
  document_id      VARCHAR(255),
  accepted_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_quotes_org        ON crm_domain.quotes (organization_id);
CREATE INDEX IF NOT EXISTS idx_crm_quotes_org_status ON crm_domain.quotes (organization_id, status);
CREATE INDEX IF NOT EXISTS idx_crm_quotes_deal       ON crm_domain.quotes (organization_id, deal_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_crm_quotes_number
  ON crm_domain.quotes (organization_id, quote_number);

CREATE TABLE IF NOT EXISTS crm_domain.quote_line_items (
  id               VARCHAR(255) PRIMARY KEY,
  organization_id  VARCHAR(255) NOT NULL,
  quote_id         VARCHAR(255) NOT NULL REFERENCES crm_domain.quotes(id) ON DELETE CASCADE,
  sku_code         VARCHAR(64),
  description      VARCHAR(500) NOT NULL,
  quantity         NUMERIC(15,3) NOT NULL DEFAULT 1,
  unit_price       NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  discount_pct     NUMERIC(5,2)  NOT NULL DEFAULT 0.00,
  tax_rate         NUMERIC(5,2)  NOT NULL DEFAULT 0.00,
  line_total       NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  position         INTEGER       NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_quote_lines_org   ON crm_domain.quote_line_items (organization_id);
CREATE INDEX IF NOT EXISTS idx_crm_quote_lines_quote ON crm_domain.quote_line_items (quote_id, position);
`;

export async function migrate(): Promise<void> {
  await pool.query(DDL);
  console.log("[crm-service] crm_domain schema ready");
}
