package main

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
)

// -----------------------------------------------------------------------------
// Models
// -----------------------------------------------------------------------------

type Warehouse struct {
	ID             string    `json:"id"`
	OrganizationID string    `json:"organization_id"`
	Code           string    `json:"code"`
	Name           string    `json:"name"`
	Address        *string   `json:"address"`
	IsDefault      bool      `json:"is_default"`
	CreatedAt      time.Time `json:"created_at"`
}

type Product struct {
	ID             string    `json:"id"`
	OrganizationID string    `json:"organization_id"`
	SKU            string    `json:"sku"`
	Name           string    `json:"name"`
	Description    *string   `json:"description"`
	Category       *string   `json:"category"`
	Unit           string    `json:"unit"`
	Price          float64   `json:"price"`
	Cost           float64   `json:"cost"`
	ReorderPoint   int       `json:"reorder_point"`
	IsActive       bool      `json:"is_active"`
	CreatedAt      time.Time `json:"created_at"`
}

type StockRow struct {
	ID               string `json:"id"`
	OrganizationID   string `json:"organization_id"`
	ProductID        string `json:"product_id"`
	SKU              string `json:"sku"`
	ProductName      string `json:"product_name"`
	WarehouseID      string `json:"warehouse_id"`
	WarehouseCode    string `json:"warehouse_code"`
	Quantity         int    `json:"quantity"`
	ReservedQuantity int    `json:"reserved_quantity"`
	Available        int    `json:"available"`
	ReorderPoint     int    `json:"reorder_point"`
}

type Movement struct {
	ID             string    `json:"id"`
	OrganizationID string    `json:"organization_id"`
	ProductID      string    `json:"product_id"`
	WarehouseID    string    `json:"warehouse_id"`
	MovementType   string    `json:"movement_type"`
	Quantity       int       `json:"quantity"`
	ReferenceType  *string   `json:"reference_type"`
	ReferenceID    *string   `json:"reference_id"`
	Note           *string   `json:"note"`
	CreatedAt      time.Time `json:"created_at"`
}

type Supplier struct {
	ID             string    `json:"id"`
	OrganizationID string    `json:"organization_id"`
	Name           string    `json:"name"`
	Email          *string   `json:"email"`
	Phone          *string   `json:"phone"`
	Address        *string   `json:"address"`
	LeadTimeDays   int       `json:"lead_time_days"`
	CreatedAt      time.Time `json:"created_at"`
}

type SalesOrder struct {
	ID             string      `json:"id"`
	OrganizationID string      `json:"organization_id"`
	OrderNumber    string      `json:"order_number"`
	DealID         *string     `json:"deal_id"`
	AccountID      *string     `json:"account_id"`
	WarehouseID    *string     `json:"warehouse_id"`
	Status         string      `json:"status"`
	Currency       string      `json:"currency"`
	TotalAmount    float64     `json:"total_amount"`
	FulfilledAt    *time.Time  `json:"fulfilled_at"`
	CreatedAt      time.Time   `json:"created_at"`
	Lines          []OrderLine `json:"lines,omitempty"`
}

type OrderLine struct {
	ID          string  `json:"id"`
	OrderID     string  `json:"order_id"`
	ProductID   *string `json:"product_id"`
	SKU         *string `json:"sku"`
	Description string  `json:"description"`
	Quantity    int     `json:"quantity"`
	UnitPrice   float64 `json:"unit_price"`
	LineTotal   float64 `json:"line_total"`
}

type PurchaseOrder struct {
	ID             string     `json:"id"`
	OrganizationID string     `json:"organization_id"`
	PONumber       string     `json:"po_number"`
	SupplierID     *string    `json:"supplier_id"`
	WarehouseID    *string    `json:"warehouse_id"`
	Status         string     `json:"status"`
	TotalAmount    float64    `json:"total_amount"`
	ExpectedAt     *time.Time `json:"expected_at"`
	ReceivedAt     *time.Time `json:"received_at"`
	CreatedAt      time.Time  `json:"created_at"`
}

// -----------------------------------------------------------------------------
// Warehouses
// -----------------------------------------------------------------------------

func (s *server) listWarehouses(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(`
		SELECT id, organization_id, code, name, address, is_default, created_at
		  FROM inventory_domain.warehouses
		 WHERE organization_id = $1
		 ORDER BY is_default DESC, code`, orgID(r))
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	out := []Warehouse{}
	for rows.Next() {
		var v Warehouse
		if err := rows.Scan(&v.ID, &v.OrganizationID, &v.Code, &v.Name, &v.Address,
			&v.IsDefault, &v.CreatedAt); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		out = append(out, v)
	}
	writeJSON(w, 200, map[string]any{"warehouses": out})
}

func (s *server) createWarehouse(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Code      string  `json:"code"`
		Name      string  `json:"name"`
		Address   *string `json:"address"`
		IsDefault bool    `json:"is_default"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.Code == "" || body.Name == "" {
		writeError(w, 400, "BAD_REQUEST", "code and name are required")
		return
	}

	var v Warehouse
	err := s.db.QueryRow(`
		INSERT INTO inventory_domain.warehouses (id, organization_id, code, name, address, is_default)
		VALUES ($1,$2,$3,$4,$5,$6)
		RETURNING id, organization_id, code, name, address, is_default, created_at`,
		newID("wh"), orgID(r), body.Code, body.Name, body.Address, body.IsDefault,
	).Scan(&v.ID, &v.OrganizationID, &v.Code, &v.Name, &v.Address, &v.IsDefault, &v.CreatedAt)

	if err != nil {
		writeConflictOr500(w, err, "a warehouse with that code already exists")
		return
	}
	writeJSON(w, 201, map[string]any{"warehouse": v})
}

// -----------------------------------------------------------------------------
// Products
// -----------------------------------------------------------------------------

const productColumns = `id, organization_id, sku, name, description, category, unit,
	price, cost, reorder_point, is_active, created_at`

func scanProduct(sc interface{ Scan(...any) error }) (Product, error) {
	var p Product
	err := sc.Scan(&p.ID, &p.OrganizationID, &p.SKU, &p.Name, &p.Description, &p.Category,
		&p.Unit, &p.Price, &p.Cost, &p.ReorderPoint, &p.IsActive, &p.CreatedAt)
	return p, err
}

func (s *server) listProducts(w http.ResponseWriter, r *http.Request) {
	limit, offset := pagination(r)
	search := "%" + r.URL.Query().Get("q") + "%"

	rows, err := s.db.Query(`
		SELECT `+productColumns+`
		  FROM inventory_domain.products
		 WHERE organization_id = $1
		   AND ($2 = '%%' OR sku ILIKE $2 OR name ILIKE $2)
		 ORDER BY sku
		 LIMIT $3 OFFSET $4`, orgID(r), search, limit, offset)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	out := []Product{}
	for rows.Next() {
		p, err := scanProduct(rows)
		if err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		out = append(out, p)
	}

	var total int
	_ = s.db.QueryRow(`SELECT count(*) FROM inventory_domain.products WHERE organization_id = $1`,
		orgID(r)).Scan(&total)

	// Both keys so the older /skus consumers keep working.
	writeJSON(w, 200, map[string]any{"products": out, "skus": out, "total": total})
}

func (s *server) getProduct(w http.ResponseWriter, r *http.Request) {
	p, err := scanProduct(s.db.QueryRow(
		`SELECT `+productColumns+` FROM inventory_domain.products WHERE id=$1 AND organization_id=$2`,
		chi.URLParam(r, "id"), orgID(r)))

	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, 404, "NOT_FOUND", "product not found")
		return
	}
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"product": p})
}

func (s *server) createProduct(w http.ResponseWriter, r *http.Request) {
	var body struct {
		SKU          string  `json:"sku"`
		Code         string  `json:"code"` // accepted alias from the old /skus shape
		Name         string  `json:"name"`
		Description  *string `json:"description"`
		Category     *string `json:"category"`
		Unit         string  `json:"unit"`
		Price        float64 `json:"price"`
		Cost         float64 `json:"cost"`
		ReorderPoint int     `json:"reorder_point"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}

	sku := body.SKU
	if sku == "" {
		sku = body.Code
	}
	if sku == "" || body.Name == "" {
		writeError(w, 400, "BAD_REQUEST", "sku and name are required")
		return
	}
	if body.Unit == "" {
		body.Unit = "each"
	}

	p, err := scanProduct(s.db.QueryRow(`
		INSERT INTO inventory_domain.products
			(id, organization_id, sku, name, description, category, unit, price, cost, reorder_point)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
		RETURNING `+productColumns,
		newID("prd"), orgID(r), sku, body.Name, body.Description, body.Category,
		body.Unit, body.Price, body.Cost, body.ReorderPoint))

	if err != nil {
		writeConflictOr500(w, err, "a product with that SKU already exists")
		return
	}
	writeJSON(w, 201, map[string]any{"product": p, "sku": p})
}

func (s *server) updateProduct(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name         *string  `json:"name"`
		Description  *string  `json:"description"`
		Category     *string  `json:"category"`
		Unit         *string  `json:"unit"`
		Price        *float64 `json:"price"`
		Cost         *float64 `json:"cost"`
		ReorderPoint *int     `json:"reorder_point"`
		IsActive     *bool    `json:"is_active"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}

	// COALESCE keeps this a genuine partial update: an omitted field stays at
	// its current value rather than being nulled.
	p, err := scanProduct(s.db.QueryRow(`
		UPDATE inventory_domain.products SET
			name          = COALESCE($3, name),
			description   = COALESCE($4, description),
			category      = COALESCE($5, category),
			unit          = COALESCE($6, unit),
			price         = COALESCE($7, price),
			cost          = COALESCE($8, cost),
			reorder_point = COALESCE($9, reorder_point),
			is_active     = COALESCE($10, is_active),
			updated_at    = now()
		WHERE id = $1 AND organization_id = $2
		RETURNING `+productColumns,
		chi.URLParam(r, "id"), orgID(r), body.Name, body.Description, body.Category,
		body.Unit, body.Price, body.Cost, body.ReorderPoint, body.IsActive))

	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, 404, "NOT_FOUND", "product not found")
		return
	}
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"product": p})
}

func (s *server) deleteProduct(w http.ResponseWriter, r *http.Request) {
	res, err := s.db.Exec(
		`DELETE FROM inventory_domain.products WHERE id=$1 AND organization_id=$2`,
		chi.URLParam(r, "id"), orgID(r))
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, 404, "NOT_FOUND", "product not found")
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// -----------------------------------------------------------------------------
// Stock
// -----------------------------------------------------------------------------

func (s *server) listStock(w http.ResponseWriter, r *http.Request) {
	limit, offset := pagination(r)
	belowReorder := r.URL.Query().Get("below_reorder") == "true"

	// Joins stay inside inventory_domain, which is the only schema this
	// service's database role can reach (PROJECT_SPEC.md 4.2).
	rows, err := s.db.Query(`
		SELECT st.id, st.organization_id, st.product_id, p.sku, p.name,
		       st.warehouse_id, wh.code, st.quantity, st.reserved_quantity,
		       (st.quantity - st.reserved_quantity) AS available, p.reorder_point
		  FROM inventory_domain.stock st
		  JOIN inventory_domain.products   p  ON p.id  = st.product_id
		  JOIN inventory_domain.warehouses wh ON wh.id = st.warehouse_id
		 WHERE st.organization_id = $1
		   AND ($2 = false OR (st.quantity - st.reserved_quantity) <= p.reorder_point)
		 ORDER BY p.sku
		 LIMIT $3 OFFSET $4`, orgID(r), belowReorder, limit, offset)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	out := []StockRow{}
	for rows.Next() {
		var v StockRow
		if err := rows.Scan(&v.ID, &v.OrganizationID, &v.ProductID, &v.SKU, &v.ProductName,
			&v.WarehouseID, &v.WarehouseCode, &v.Quantity, &v.ReservedQuantity,
			&v.Available, &v.ReorderPoint); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		out = append(out, v)
	}
	writeJSON(w, 200, map[string]any{"stock": out})
}

func (s *server) upsertStock(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ProductID   string `json:"product_id"`
		WarehouseID string `json:"warehouse_id"`
		Quantity    int    `json:"quantity"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.ProductID == "" || body.WarehouseID == "" {
		writeError(w, 400, "BAD_REQUEST", "product_id and warehouse_id are required")
		return
	}

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	var stockID string
	var quantity int
	err = tx.QueryRow(`
		INSERT INTO inventory_domain.stock (id, organization_id, product_id, warehouse_id, quantity)
		VALUES ($1,$2,$3,$4,$5)
		ON CONFLICT (organization_id, product_id, warehouse_id)
		DO UPDATE SET quantity = inventory_domain.stock.quantity + EXCLUDED.quantity,
		              updated_at = now()
		RETURNING id, quantity`,
		newID("stk"), orgID(r), body.ProductID, body.WarehouseID, body.Quantity,
	).Scan(&stockID, &quantity)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if err := recordMovement(tx, orgID(r), body.ProductID, body.WarehouseID,
		"adjustment", body.Quantity, nil, nil, "manual stock adjustment"); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if err := tx.Commit(); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"stock_id": stockID, "quantity": quantity})
}

// reserveStock holds units against an order without shipping them.
//
// Two fixes over the previous implementation:
//
//   - pg_advisory_xact_lock returns void, so scanning it into a bool always
//     errored and the lock's result was silently discarded. It is now issued
//     with Exec and its error is checked.
//   - every failure path returned to the caller without returning from the
//     handler, so a rejected reservation carried on to run the UPDATE anyway.
//
// The advisory lock serialises concurrent reservations of the same product
// across connections; the row lock alone would not stop two transactions from
// both reading "10 available" before either wrote.
func (s *server) reserveStock(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ProductID   string `json:"product_id"`
		SKUID       string `json:"sku_id"` // accepted alias from the old shape
		WarehouseID string `json:"warehouse_id"`
		Quantity    int    `json:"quantity"`
		OrderID     string `json:"order_id"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}

	productID := body.ProductID
	if productID == "" {
		productID = body.SKUID
	}
	if productID == "" || body.Quantity <= 0 {
		writeError(w, 400, "BAD_REQUEST", "product_id and a positive quantity are required")
		return
	}

	org := orgID(r)

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	// Scoped to the tenant so one organization's traffic cannot serialise
	// another's on the same product id.
	if _, err := tx.Exec(`SELECT pg_advisory_xact_lock(hashtext($1))`, org+":"+productID); err != nil {
		writeError(w, 500, "INTERNAL", "could not acquire stock lock: "+err.Error())
		return
	}

	var stockID, warehouseID string
	var available int
	query := `
		SELECT id, warehouse_id, (quantity - reserved_quantity)
		  FROM inventory_domain.stock
		 WHERE organization_id = $1 AND product_id = $2`
	args := []any{org, productID}
	if body.WarehouseID != "" {
		query += ` AND warehouse_id = $3`
		args = append(args, body.WarehouseID)
	}
	query += ` ORDER BY (quantity - reserved_quantity) DESC LIMIT 1 FOR UPDATE`

	err = tx.QueryRow(query, args...).Scan(&stockID, &warehouseID, &available)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, 404, "NOT_FOUND", "no stock record for that product")
		return
	}
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if available < body.Quantity {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error":     "insufficient available stock",
			"code":      "INSUFFICIENT_STOCK",
			"available": available,
			"requested": body.Quantity,
		})
		return
	}

	if _, err := tx.Exec(`
		UPDATE inventory_domain.stock
		   SET reserved_quantity = reserved_quantity + $1, updated_at = now()
		 WHERE id = $2 AND organization_id = $3`, body.Quantity, stockID, org); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	var refType, refID *string
	if body.OrderID != "" {
		t, i := "sales_order", body.OrderID
		refType, refID = &t, &i
	}
	if err := recordMovement(tx, org, productID, warehouseID, "reserve",
		body.Quantity, refType, refID, "stock reserved"); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if err := tx.Commit(); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	remaining := available - body.Quantity

	// Emitted after commit: an alert about a reservation that rolled back
	// would be worse than a slightly late one.
	var reorderPoint int
	_ = s.db.QueryRow(`SELECT reorder_point FROM inventory_domain.products WHERE id=$1`,
		productID).Scan(&reorderPoint)
	if remaining <= reorderPoint {
		s.publish("stock.low", map[string]string{
			"organizationId": org,
			"skuId":          productID,
			"available":      fmt.Sprint(remaining),
		})
	}

	writeJSON(w, 200, map[string]any{
		"status":    "reserved",
		"stock_id":  stockID,
		"reserved":  body.Quantity,
		"available": remaining,
	})
}

func (s *server) releaseStock(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ProductID   string `json:"product_id"`
		WarehouseID string `json:"warehouse_id"`
		Quantity    int    `json:"quantity"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.ProductID == "" || body.Quantity <= 0 {
		writeError(w, 400, "BAD_REQUEST", "product_id and a positive quantity are required")
		return
	}

	// GREATEST(...,0) keeps a double release from driving the counter
	// negative and tripping chk_stock_non_negative.
	res, err := s.db.Exec(`
		UPDATE inventory_domain.stock
		   SET reserved_quantity = GREATEST(reserved_quantity - $1, 0), updated_at = now()
		 WHERE organization_id = $2 AND product_id = $3
		   AND ($4 = '' OR warehouse_id = $4)`,
		body.Quantity, orgID(r), body.ProductID, body.WarehouseID)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeError(w, 404, "NOT_FOUND", "no stock record for that product")
		return
	}
	writeJSON(w, 200, map[string]any{"status": "released", "quantity": body.Quantity})
}

func (s *server) listMovements(w http.ResponseWriter, r *http.Request) {
	limit, offset := pagination(r)
	rows, err := s.db.Query(`
		SELECT id, organization_id, product_id, warehouse_id, movement_type, quantity,
		       reference_type, reference_id, note, created_at
		  FROM inventory_domain.stock_movements
		 WHERE organization_id = $1
		   AND ($2 = '' OR product_id = $2)
		 ORDER BY created_at DESC
		 LIMIT $3 OFFSET $4`,
		orgID(r), r.URL.Query().Get("product_id"), limit, offset)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	out := []Movement{}
	for rows.Next() {
		var m Movement
		if err := rows.Scan(&m.ID, &m.OrganizationID, &m.ProductID, &m.WarehouseID,
			&m.MovementType, &m.Quantity, &m.ReferenceType, &m.ReferenceID,
			&m.Note, &m.CreatedAt); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		out = append(out, m)
	}
	writeJSON(w, 200, map[string]any{"movements": out})
}

// recordMovement appends to the immutable stock ledger. Every quantity change
// goes through here so the movement history always explains the current level.
func recordMovement(tx execer, org, productID, warehouseID, movementType string,
	qty int, refType, refID *string, note string) error {
	_, err := tx.Exec(`
		INSERT INTO inventory_domain.stock_movements
			(id, organization_id, product_id, warehouse_id, movement_type, quantity,
			 reference_type, reference_id, note)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
		newID("mov"), org, productID, warehouseID, movementType, qty, refType, refID, note)
	return err
}

type execer interface {
	Exec(query string, args ...any) (sql.Result, error)
}
