package main

import (
	"database/sql"
	"log"
)

// Idempotent DDL for inventory_domain, applied at boot.
//
// Every business table carries organization_id NOT NULL with an index, and
// every query in this service filters on it (PROJECT_SPEC.md 4.3). Nothing
// here references another domain schema: deals and invoices are reached
// through their owning services, never joined against.
const schemaDDL = `
CREATE TABLE IF NOT EXISTS inventory_domain.warehouses (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  code            VARCHAR(64)  NOT NULL,
  name            VARCHAR(255) NOT NULL,
  address         TEXT,
  is_default      BOOLEAN      NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inv_warehouses_org ON inventory_domain.warehouses (organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_warehouses_code ON inventory_domain.warehouses (organization_id, code);

CREATE TABLE IF NOT EXISTS inventory_domain.products (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  sku             VARCHAR(64)  NOT NULL,
  name            VARCHAR(255) NOT NULL,
  description     TEXT,
  category        VARCHAR(100),
  unit            VARCHAR(32)   NOT NULL DEFAULT 'each',
  price           NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  cost            NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  reorder_point   INTEGER       NOT NULL DEFAULT 0,
  is_active       BOOLEAN       NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inv_products_org ON inventory_domain.products (organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_products_sku ON inventory_domain.products (organization_id, sku);

CREATE TABLE IF NOT EXISTS inventory_domain.stock (
  id                VARCHAR(255) PRIMARY KEY,
  organization_id   VARCHAR(255) NOT NULL,
  product_id        VARCHAR(255) NOT NULL REFERENCES inventory_domain.products(id) ON DELETE CASCADE,
  warehouse_id      VARCHAR(255) NOT NULL REFERENCES inventory_domain.warehouses(id) ON DELETE CASCADE,
  quantity          INTEGER      NOT NULL DEFAULT 0,
  reserved_quantity INTEGER      NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT chk_stock_non_negative CHECK (quantity >= 0 AND reserved_quantity >= 0),
  CONSTRAINT chk_stock_reserved_le_qty CHECK (reserved_quantity <= quantity)
);
CREATE INDEX IF NOT EXISTS idx_inv_stock_org ON inventory_domain.stock (organization_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_stock_product_wh
  ON inventory_domain.stock (organization_id, product_id, warehouse_id);

CREATE TABLE IF NOT EXISTS inventory_domain.stock_movements (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  product_id      VARCHAR(255) NOT NULL,
  warehouse_id    VARCHAR(255) NOT NULL,
  movement_type   VARCHAR(32)  NOT NULL,
  quantity        INTEGER      NOT NULL,
  reference_type  VARCHAR(32),
  reference_id    VARCHAR(255),
  note            TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inv_movements_org ON inventory_domain.stock_movements (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inv_movements_product ON inventory_domain.stock_movements (organization_id, product_id);

CREATE TABLE IF NOT EXISTS inventory_domain.suppliers (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  name            VARCHAR(255) NOT NULL,
  email           VARCHAR(255),
  phone           VARCHAR(50),
  address         TEXT,
  lead_time_days  INTEGER      NOT NULL DEFAULT 7,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inv_suppliers_org ON inventory_domain.suppliers (organization_id);

CREATE TABLE IF NOT EXISTS inventory_domain.sales_orders (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  order_number    VARCHAR(64)  NOT NULL,
  deal_id         VARCHAR(255),
  account_id      VARCHAR(255),
  warehouse_id    VARCHAR(255) REFERENCES inventory_domain.warehouses(id) ON DELETE SET NULL,
  status          VARCHAR(32)   NOT NULL DEFAULT 'draft',
  currency        VARCHAR(3)    NOT NULL DEFAULT 'USD',
  total_amount    NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  fulfilled_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inv_sales_orders_org ON inventory_domain.sales_orders (organization_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_sales_orders_number ON inventory_domain.sales_orders (organization_id, order_number);
-- One order per closed-won deal, which is what makes the event consumer
-- idempotent when a stream entry is redelivered.
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_sales_orders_deal
  ON inventory_domain.sales_orders (organization_id, deal_id) WHERE deal_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS inventory_domain.sales_order_lines (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  order_id        VARCHAR(255) NOT NULL REFERENCES inventory_domain.sales_orders(id) ON DELETE CASCADE,
  product_id      VARCHAR(255),
  sku             VARCHAR(64),
  description     VARCHAR(500) NOT NULL,
  quantity        INTEGER       NOT NULL DEFAULT 1,
  unit_price      NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  line_total      NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inv_so_lines_order ON inventory_domain.sales_order_lines (order_id);

CREATE TABLE IF NOT EXISTS inventory_domain.purchase_orders (
  id              VARCHAR(255) PRIMARY KEY,
  organization_id VARCHAR(255) NOT NULL,
  po_number       VARCHAR(64)  NOT NULL,
  supplier_id     VARCHAR(255) REFERENCES inventory_domain.suppliers(id) ON DELETE SET NULL,
  warehouse_id    VARCHAR(255) REFERENCES inventory_domain.warehouses(id) ON DELETE SET NULL,
  status          VARCHAR(32)   NOT NULL DEFAULT 'draft',
  total_amount    NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  expected_at     DATE,
  received_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inv_po_org ON inventory_domain.purchase_orders (organization_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_po_number ON inventory_domain.purchase_orders (organization_id, po_number);

CREATE TABLE IF NOT EXISTS inventory_domain.purchase_order_lines (
  id                VARCHAR(255) PRIMARY KEY,
  organization_id   VARCHAR(255) NOT NULL,
  purchase_order_id VARCHAR(255) NOT NULL REFERENCES inventory_domain.purchase_orders(id) ON DELETE CASCADE,
  product_id        VARCHAR(255),
  sku               VARCHAR(64),
  description       VARCHAR(500) NOT NULL,
  quantity          INTEGER       NOT NULL DEFAULT 1,
  unit_cost         NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  line_total        NUMERIC(15,2) NOT NULL DEFAULT 0.00,
  received_quantity INTEGER       NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inv_po_lines_po ON inventory_domain.purchase_order_lines (purchase_order_id);
`

func migrate(db *sql.DB) {
	if _, err := db.Exec(schemaDDL); err != nil {
		log.Fatalf("[inventory-service] migration failed: %v", err)
	}
	log.Println("[inventory-service] inventory_domain schema ready")
}
