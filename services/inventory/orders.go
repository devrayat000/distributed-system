package main

import (
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/lib/pq"
)

// -----------------------------------------------------------------------------
// Suppliers
// -----------------------------------------------------------------------------

func (s *server) listSuppliers(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(`
		SELECT id, organization_id, name, email, phone, address, lead_time_days, created_at
		  FROM inventory_domain.suppliers
		 WHERE organization_id = $1
		 ORDER BY name`, orgID(r))
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	out := []Supplier{}
	for rows.Next() {
		var v Supplier
		if err := rows.Scan(&v.ID, &v.OrganizationID, &v.Name, &v.Email, &v.Phone,
			&v.Address, &v.LeadTimeDays, &v.CreatedAt); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		out = append(out, v)
	}
	writeJSON(w, 200, map[string]any{"suppliers": out})
}

func (s *server) createSupplier(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name         string  `json:"name"`
		Email        *string `json:"email"`
		Phone        *string `json:"phone"`
		Address      *string `json:"address"`
		LeadTimeDays int     `json:"lead_time_days"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.Name == "" {
		writeError(w, 400, "BAD_REQUEST", "name is required")
		return
	}
	if body.LeadTimeDays <= 0 {
		body.LeadTimeDays = 7
	}

	var v Supplier
	err := s.db.QueryRow(`
		INSERT INTO inventory_domain.suppliers
			(id, organization_id, name, email, phone, address, lead_time_days)
		VALUES ($1,$2,$3,$4,$5,$6,$7)
		RETURNING id, organization_id, name, email, phone, address, lead_time_days, created_at`,
		newID("sup"), orgID(r), body.Name, body.Email, body.Phone, body.Address, body.LeadTimeDays,
	).Scan(&v.ID, &v.OrganizationID, &v.Name, &v.Email, &v.Phone, &v.Address,
		&v.LeadTimeDays, &v.CreatedAt)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	writeJSON(w, 201, map[string]any{"supplier": v})
}

// -----------------------------------------------------------------------------
// Sales orders
// -----------------------------------------------------------------------------

const salesOrderColumns = `id, organization_id, order_number, deal_id, account_id,
	warehouse_id, status, currency, total_amount, fulfilled_at, created_at`

func scanSalesOrder(sc interface{ Scan(...any) error }) (SalesOrder, error) {
	var o SalesOrder
	err := sc.Scan(&o.ID, &o.OrganizationID, &o.OrderNumber, &o.DealID, &o.AccountID,
		&o.WarehouseID, &o.Status, &o.Currency, &o.TotalAmount, &o.FulfilledAt, &o.CreatedAt)
	return o, err
}

func (s *server) listSalesOrders(w http.ResponseWriter, r *http.Request) {
	limit, offset := pagination(r)
	rows, err := s.db.Query(`
		SELECT `+salesOrderColumns+`
		  FROM inventory_domain.sales_orders
		 WHERE organization_id = $1
		   AND ($2 = '' OR status = $2)
		 ORDER BY created_at DESC
		 LIMIT $3 OFFSET $4`,
		orgID(r), r.URL.Query().Get("status"), limit, offset)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	out := []SalesOrder{}
	for rows.Next() {
		o, err := scanSalesOrder(rows)
		if err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		out = append(out, o)
	}

	var total int
	_ = s.db.QueryRow(`SELECT count(*) FROM inventory_domain.sales_orders WHERE organization_id=$1`,
		orgID(r)).Scan(&total)

	// Both keys: the dashboard's older call site reads "orders".
	writeJSON(w, 200, map[string]any{"sales_orders": out, "orders": out, "total": total})
}

func (s *server) getSalesOrder(w http.ResponseWriter, r *http.Request) {
	o, err := scanSalesOrder(s.db.QueryRow(
		`SELECT `+salesOrderColumns+` FROM inventory_domain.sales_orders
		  WHERE id=$1 AND organization_id=$2`, chi.URLParam(r, "id"), orgID(r)))

	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, 404, "NOT_FOUND", "order not found")
		return
	}
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	lines, err := s.orderLines(o.ID)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	o.Lines = lines
	writeJSON(w, 200, map[string]any{"sales_order": o, "order": o})
}

func (s *server) orderLines(orderID string) ([]OrderLine, error) {
	rows, err := s.db.Query(`
		SELECT id, order_id, product_id, sku, description, quantity, unit_price, line_total
		  FROM inventory_domain.sales_order_lines
		 WHERE order_id = $1
		 ORDER BY created_at`, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []OrderLine{}
	for rows.Next() {
		var l OrderLine
		if err := rows.Scan(&l.ID, &l.OrderID, &l.ProductID, &l.SKU, &l.Description,
			&l.Quantity, &l.UnitPrice, &l.LineTotal); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, nil
}

func (s *server) createSalesOrder(w http.ResponseWriter, r *http.Request) {
	var body struct {
		DealID      *string `json:"deal_id"`
		AccountID   *string `json:"account_id"`
		WarehouseID *string `json:"warehouse_id"`
		Currency    string  `json:"currency"`
		Lines       []struct {
			ProductID   *string `json:"product_id"`
			SKU         *string `json:"sku"`
			Description string  `json:"description"`
			Quantity    int     `json:"quantity"`
			UnitPrice   float64 `json:"unit_price"`
		} `json:"lines"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.Currency == "" {
		body.Currency = "USD"
	}

	org := orgID(r)
	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	orderID := newID("so")
	total := 0.0

	if _, err := tx.Exec(`
		INSERT INTO inventory_domain.sales_orders
			(id, organization_id, order_number, deal_id, account_id, warehouse_id, currency, status)
		VALUES ($1,$2,$3,$4,$5,$6,$7,'draft')`,
		orderID, org, nextNumber(tx, org, "sales_orders", "order_number", "SO"),
		body.DealID, body.AccountID, body.WarehouseID, body.Currency); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	for _, line := range body.Lines {
		lineTotal := float64(line.Quantity) * line.UnitPrice
		total += lineTotal
		if _, err := tx.Exec(`
			INSERT INTO inventory_domain.sales_order_lines
				(id, organization_id, order_id, product_id, sku, description, quantity, unit_price, line_total)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
			newID("sol"), org, orderID, line.ProductID, line.SKU, line.Description,
			line.Quantity, line.UnitPrice, lineTotal); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
	}

	if _, err := tx.Exec(
		`UPDATE inventory_domain.sales_orders SET total_amount=$1 WHERE id=$2`,
		total, orderID); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if err := tx.Commit(); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	o, _ := scanSalesOrder(s.db.QueryRow(
		`SELECT `+salesOrderColumns+` FROM inventory_domain.sales_orders WHERE id=$1`, orderID))
	writeJSON(w, 201, map[string]any{"sales_order": o})
}

// fulfillSalesOrder converts reservations into an actual stock decrement.
func (s *server) fulfillSalesOrder(w http.ResponseWriter, r *http.Request) {
	org := orgID(r)
	orderID := chi.URLParam(r, "id")

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	var status string
	var total float64
	err = tx.QueryRow(`
		SELECT status, total_amount FROM inventory_domain.sales_orders
		 WHERE id=$1 AND organization_id=$2 FOR UPDATE`, orderID, org).Scan(&status, &total)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, 404, "NOT_FOUND", "order not found")
		return
	}
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	if status == "fulfilled" {
		writeError(w, 409, "CONFLICT", "order is already fulfilled")
		return
	}

	lines, err := tx.Query(`
		SELECT product_id, quantity FROM inventory_domain.sales_order_lines
		 WHERE order_id=$1 AND product_id IS NOT NULL`, orderID)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	type shipment struct {
		productID string
		qty       int
	}
	var shipments []shipment
	for lines.Next() {
		var sh shipment
		if err := lines.Scan(&sh.productID, &sh.qty); err != nil {
			lines.Close()
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		shipments = append(shipments, sh)
	}
	lines.Close()

	for _, sh := range shipments {
		// Draws down both the on-hand and the reserved counters: the units are
		// leaving, and they are no longer being held for this order.
		res, err := tx.Exec(`
			UPDATE inventory_domain.stock
			   SET quantity          = quantity - $1,
			       reserved_quantity = GREATEST(reserved_quantity - $1, 0),
			       updated_at        = now()
			 WHERE organization_id = $2 AND product_id = $3 AND quantity >= $1`,
			sh.qty, org, sh.productID)
		if err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		if n, _ := res.RowsAffected(); n == 0 {
			writeError(w, 409, "INSUFFICIENT_STOCK",
				fmt.Sprintf("not enough on-hand stock for product %s", sh.productID))
			return
		}

		refType, refID := "sales_order", orderID
		var warehouseID string
		_ = tx.QueryRow(`SELECT warehouse_id FROM inventory_domain.stock
		                  WHERE organization_id=$1 AND product_id=$2 LIMIT 1`,
			org, sh.productID).Scan(&warehouseID)

		if err := recordMovement(tx, org, sh.productID, warehouseID, "ship",
			-sh.qty, &refType, &refID, "order fulfilled"); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
	}

	if _, err := tx.Exec(`
		UPDATE inventory_domain.sales_orders
		   SET status='fulfilled', fulfilled_at=now(), updated_at=now()
		 WHERE id=$1 AND organization_id=$2`, orderID, org); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if err := tx.Commit(); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	// finance-service listens for this and drafts the invoice.
	s.publish("order.fulfilled", map[string]string{
		"organizationId": org,
		"orderId":        orderID,
		"totalAmount":    fmt.Sprintf("%.2f", total),
	})

	writeJSON(w, 200, map[string]any{"status": "fulfilled", "order_id": orderID})
}

// createOrderFromDeal is the deal.closed_won handler.
//
// uq_inv_sales_orders_deal makes this idempotent: a redelivered stream entry
// hits the unique violation and is dropped rather than opening a second order
// for the same deal.
func (s *server) createOrderFromDeal(org, dealID, accountID, title string, amount float64) {
	tx, err := s.db.Begin()
	if err != nil {
		log.Printf("[inventory-service] could not begin transaction: %v", err)
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	orderID := newID("so")
	var dealPtr, accountPtr *string
	if dealID != "" {
		dealPtr = &dealID
	}
	if accountID != "" {
		accountPtr = &accountID
	}

	// The default warehouse absorbs orders created by an event, which has no
	// human around to choose one.
	var warehouseID *string
	var wh string
	if err := tx.QueryRow(`
		SELECT id FROM inventory_domain.warehouses
		 WHERE organization_id=$1 ORDER BY is_default DESC, created_at LIMIT 1`,
		org).Scan(&wh); err == nil {
		warehouseID = &wh
	}

	if _, err := tx.Exec(`
		INSERT INTO inventory_domain.sales_orders
			(id, organization_id, order_number, deal_id, account_id, warehouse_id, status, total_amount)
		VALUES ($1,$2,$3,$4,$5,$6,'reserved',$7)`,
		orderID, org, nextNumber(tx, org, "sales_orders", "order_number", "SO"),
		dealPtr, accountPtr, warehouseID, amount); err != nil {

		var pgErr *pq.Error
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			log.Printf("[inventory-service] order already exists for deal %s, skipping", dealID)
			return
		}
		log.Printf("[inventory-service] could not create order from deal %s: %v", dealID, err)
		return
	}

	description := title
	if description == "" {
		description = "Order from deal " + dealID
	}
	if _, err := tx.Exec(`
		INSERT INTO inventory_domain.sales_order_lines
			(id, organization_id, order_id, description, quantity, unit_price, line_total)
		VALUES ($1,$2,$3,$4,1,$5,$5)`,
		newID("sol"), org, orderID, description, amount); err != nil {
		log.Printf("[inventory-service] could not create order line: %v", err)
		return
	}

	if err := tx.Commit(); err != nil {
		log.Printf("[inventory-service] could not commit order: %v", err)
		return
	}

	log.Printf("[inventory-service] created order %s from deal %s", orderID, dealID)
	s.publish("order.created", map[string]string{
		"organizationId": org,
		"orderId":        orderID,
		"dealId":         dealID,
		"totalAmount":    fmt.Sprintf("%.2f", amount),
	})
}

// -----------------------------------------------------------------------------
// Purchase orders
// -----------------------------------------------------------------------------

func (s *server) listPurchaseOrders(w http.ResponseWriter, r *http.Request) {
	limit, offset := pagination(r)
	rows, err := s.db.Query(`
		SELECT id, organization_id, po_number, supplier_id, warehouse_id, status,
		       total_amount, expected_at, received_at, created_at
		  FROM inventory_domain.purchase_orders
		 WHERE organization_id = $1
		 ORDER BY created_at DESC
		 LIMIT $2 OFFSET $3`, orgID(r), limit, offset)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	out := []PurchaseOrder{}
	for rows.Next() {
		var p PurchaseOrder
		if err := rows.Scan(&p.ID, &p.OrganizationID, &p.PONumber, &p.SupplierID,
			&p.WarehouseID, &p.Status, &p.TotalAmount, &p.ExpectedAt,
			&p.ReceivedAt, &p.CreatedAt); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		out = append(out, p)
	}
	writeJSON(w, 200, map[string]any{"purchase_orders": out})
}

func (s *server) createPurchaseOrder(w http.ResponseWriter, r *http.Request) {
	var body struct {
		SupplierID  *string `json:"supplier_id"`
		WarehouseID *string `json:"warehouse_id"`
		ExpectedAt  *string `json:"expected_at"`
		Lines       []struct {
			ProductID   *string `json:"product_id"`
			SKU         *string `json:"sku"`
			Description string  `json:"description"`
			Quantity    int     `json:"quantity"`
			UnitCost    float64 `json:"unit_cost"`
		} `json:"lines"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}

	org := orgID(r)
	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	poID := newID("po")
	total := 0.0

	if _, err := tx.Exec(`
		INSERT INTO inventory_domain.purchase_orders
			(id, organization_id, po_number, supplier_id, warehouse_id, expected_at, status)
		VALUES ($1,$2,$3,$4,$5,$6,'draft')`,
		poID, org, nextNumber(tx, org, "purchase_orders", "po_number", "PO"),
		body.SupplierID, body.WarehouseID, body.ExpectedAt); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	for _, line := range body.Lines {
		lineTotal := float64(line.Quantity) * line.UnitCost
		total += lineTotal
		if _, err := tx.Exec(`
			INSERT INTO inventory_domain.purchase_order_lines
				(id, organization_id, purchase_order_id, product_id, sku, description,
				 quantity, unit_cost, line_total)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
			newID("pol"), org, poID, line.ProductID, line.SKU, line.Description,
			line.Quantity, line.UnitCost, lineTotal); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
	}

	if _, err := tx.Exec(
		`UPDATE inventory_domain.purchase_orders SET total_amount=$1 WHERE id=$2`,
		total, poID); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if err := tx.Commit(); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	writeJSON(w, 201, map[string]any{"purchase_order_id": poID, "total_amount": total})
}

// receivePurchaseOrder books incoming goods into stock.
func (s *server) receivePurchaseOrder(w http.ResponseWriter, r *http.Request) {
	org := orgID(r)
	poID := chi.URLParam(r, "id")

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	var status string
	var warehouseID sql.NullString
	err = tx.QueryRow(`
		SELECT status, warehouse_id FROM inventory_domain.purchase_orders
		 WHERE id=$1 AND organization_id=$2 FOR UPDATE`, poID, org).Scan(&status, &warehouseID)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, 404, "NOT_FOUND", "purchase order not found")
		return
	}
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	if status == "received" {
		writeError(w, 409, "CONFLICT", "purchase order is already received")
		return
	}
	if !warehouseID.Valid {
		writeError(w, 400, "BAD_REQUEST", "purchase order has no warehouse to receive into")
		return
	}

	rows, err := tx.Query(`
		SELECT product_id, quantity FROM inventory_domain.purchase_order_lines
		 WHERE purchase_order_id=$1 AND product_id IS NOT NULL`, poID)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	type receipt struct {
		productID string
		qty       int
	}
	var receipts []receipt
	for rows.Next() {
		var rc receipt
		if err := rows.Scan(&rc.productID, &rc.qty); err != nil {
			rows.Close()
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		receipts = append(receipts, rc)
	}
	rows.Close()

	for _, rc := range receipts {
		if _, err := tx.Exec(`
			INSERT INTO inventory_domain.stock (id, organization_id, product_id, warehouse_id, quantity)
			VALUES ($1,$2,$3,$4,$5)
			ON CONFLICT (organization_id, product_id, warehouse_id)
			DO UPDATE SET quantity = inventory_domain.stock.quantity + EXCLUDED.quantity,
			              updated_at = now()`,
			newID("stk"), org, rc.productID, warehouseID.String, rc.qty); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}

		refType, refID := "purchase_order", poID
		if err := recordMovement(tx, org, rc.productID, warehouseID.String, "receive",
			rc.qty, &refType, &refID, "purchase order received"); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
	}

	if _, err := tx.Exec(`
		UPDATE inventory_domain.purchase_orders
		   SET status='received', received_at=now(), updated_at=now()
		 WHERE id=$1 AND organization_id=$2`, poID, org); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if err := tx.Commit(); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"status": "received", "purchase_order_id": poID})
}

// -----------------------------------------------------------------------------
// Summary
// -----------------------------------------------------------------------------

func (s *server) getSummary(w http.ResponseWriter, r *http.Request) {
	org := orgID(r)

	var productCount, warehouseCount, lowStock, openOrders int
	var onHand, reserved int
	var stockValue float64

	_ = s.db.QueryRow(`SELECT count(*) FROM inventory_domain.products WHERE organization_id=$1`,
		org).Scan(&productCount)
	_ = s.db.QueryRow(`SELECT count(*) FROM inventory_domain.warehouses WHERE organization_id=$1`,
		org).Scan(&warehouseCount)
	_ = s.db.QueryRow(`
		SELECT COALESCE(SUM(quantity),0), COALESCE(SUM(reserved_quantity),0)
		  FROM inventory_domain.stock WHERE organization_id=$1`, org).Scan(&onHand, &reserved)
	_ = s.db.QueryRow(`
		SELECT count(*) FROM inventory_domain.stock st
		  JOIN inventory_domain.products p ON p.id = st.product_id
		 WHERE st.organization_id=$1 AND (st.quantity - st.reserved_quantity) <= p.reorder_point`,
		org).Scan(&lowStock)
	_ = s.db.QueryRow(`
		SELECT count(*) FROM inventory_domain.sales_orders
		 WHERE organization_id=$1 AND status <> 'fulfilled'`, org).Scan(&openOrders)
	_ = s.db.QueryRow(`
		SELECT COALESCE(SUM(st.quantity * p.cost),0)
		  FROM inventory_domain.stock st
		  JOIN inventory_domain.products p ON p.id = st.product_id
		 WHERE st.organization_id=$1`, org).Scan(&stockValue)

	writeJSON(w, 200, map[string]any{
		"products":    productCount,
		"warehouses":  warehouseCount,
		"on_hand":     onHand,
		"reserved":    reserved,
		"available":   onHand - reserved,
		"low_stock":   lowStock,
		"open_orders": openOrders,
		"stock_value": stockValue,
	})
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

// nextNumber issues a per-organization document number such as SO-000001.
// The unique index on the column is what actually guarantees correctness; a
// collision under concurrency surfaces as a 409 rather than a duplicate.
func nextNumber(tx *sql.Tx, org, table, column, prefix string) string {
	var n int
	query := fmt.Sprintf(
		`SELECT count(*) FROM inventory_domain.%s WHERE organization_id = $1`, table)
	_ = tx.QueryRow(query, org).Scan(&n)
	return fmt.Sprintf("%s-%06d", prefix, n+1)
}

func writeConflictOr500(w http.ResponseWriter, err error, conflictMessage string) {
	var pgErr *pq.Error
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		writeError(w, http.StatusConflict, "CONFLICT", conflictMessage)
		return
	}
	if strings.Contains(err.Error(), "duplicate key") {
		writeError(w, http.StatusConflict, "CONFLICT", conflictMessage)
		return
	}
	writeError(w, http.StatusInternalServerError, "INTERNAL", err.Error())
}
