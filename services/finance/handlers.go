package main

import (
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/lib/pq"
)

// -----------------------------------------------------------------------------
// Models
// -----------------------------------------------------------------------------

type Invoice struct {
	ID             string        `json:"id"`
	OrganizationID string        `json:"organization_id"`
	InvoiceNumber  string        `json:"invoice_number"`
	OrderID        *string       `json:"order_id"`
	AccountID      *string       `json:"account_id"`
	Status         string        `json:"status"`
	Currency       string        `json:"currency"`
	Subtotal       float64       `json:"subtotal"`
	TaxTotal       float64       `json:"tax_total"`
	Total          float64       `json:"total"`
	AmountPaid     float64       `json:"amount_paid"`
	AmountDue      float64       `json:"amount_due"`
	IssueDate      time.Time     `json:"issue_date"`
	DueDate        time.Time     `json:"due_date"`
	PostedAt       *time.Time    `json:"posted_at"`
	PaidAt         *time.Time    `json:"paid_at"`
	DocumentID     *string       `json:"document_id"`
	Notes          *string       `json:"notes"`
	CreatedAt      time.Time     `json:"created_at"`
	Lines          []InvoiceLine `json:"lines,omitempty"`
}

type InvoiceLine struct {
	ID          string  `json:"id"`
	InvoiceID   string  `json:"invoice_id"`
	Description string  `json:"description"`
	Quantity    float64 `json:"quantity"`
	UnitPrice   float64 `json:"unit_price"`
	TaxRate     float64 `json:"tax_rate"`
	LineTotal   float64 `json:"line_total"`
}

type Payment struct {
	ID             string    `json:"id"`
	OrganizationID string    `json:"organization_id"`
	InvoiceID      string    `json:"invoice_id"`
	Amount         float64   `json:"amount"`
	PaymentMethod  string    `json:"payment_method"`
	Reference      *string   `json:"reference"`
	ReceivedAt     time.Time `json:"received_at"`
}

type CreditNote struct {
	ID             string    `json:"id"`
	OrganizationID string    `json:"organization_id"`
	CreditNumber   string    `json:"credit_number"`
	InvoiceID      *string   `json:"invoice_id"`
	Amount         float64   `json:"amount"`
	Reason         *string   `json:"reason"`
	CreatedAt      time.Time `json:"created_at"`
}

type LedgerEntry struct {
	ID             string    `json:"id"`
	OrganizationID string    `json:"organization_id"`
	EntryGroup     string    `json:"entry_group"`
	AccountCode    string    `json:"account_code"`
	Debit          float64   `json:"debit"`
	Credit         float64   `json:"credit"`
	ReferenceType  *string   `json:"reference_type"`
	ReferenceID    *string   `json:"reference_id"`
	Description    *string   `json:"description"`
	CreatedAt      time.Time `json:"created_at"`
}

type Account struct {
	Code          string `json:"code"`
	Name          string `json:"name"`
	AccountType   string `json:"account_type"`
	NormalBalance string `json:"normal_balance"`
}

const invoiceColumns = `id, organization_id, invoice_number, order_id, account_id, status,
	currency, subtotal, tax_total, total, amount_paid, issue_date, due_date,
	posted_at, paid_at, document_id, notes, created_at`

func scanInvoice(sc interface{ Scan(...any) error }) (Invoice, error) {
	var v Invoice
	err := sc.Scan(&v.ID, &v.OrganizationID, &v.InvoiceNumber, &v.OrderID, &v.AccountID,
		&v.Status, &v.Currency, &v.Subtotal, &v.TaxTotal, &v.Total, &v.AmountPaid,
		&v.IssueDate, &v.DueDate, &v.PostedAt, &v.PaidAt, &v.DocumentID, &v.Notes, &v.CreatedAt)
	v.AmountDue = round2(v.Total - v.AmountPaid)
	return v, err
}

// -----------------------------------------------------------------------------
// Chart of accounts
// -----------------------------------------------------------------------------

func (s *server) listChartOfAccounts(w http.ResponseWriter, r *http.Request) {
	if err := s.ensureAccounts(orgID(r)); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	rows, err := s.db.Query(`
		SELECT code, name, account_type, normal_balance
		  FROM finance_domain.chart_of_accounts
		 WHERE organization_id = $1 ORDER BY code`, orgID(r))
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	out := []Account{}
	for rows.Next() {
		var a Account
		if err := rows.Scan(&a.Code, &a.Name, &a.AccountType, &a.NormalBalance); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		out = append(out, a)
	}
	writeJSON(w, 200, map[string]any{"accounts": out})
}

func (s *server) ensureAccounts(org string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	if err := seedChartOfAccounts(tx, org); err != nil {
		return err
	}
	return tx.Commit()
}

// -----------------------------------------------------------------------------
// Invoices
// -----------------------------------------------------------------------------

func (s *server) listInvoices(w http.ResponseWriter, r *http.Request) {
	limit, offset := pagination(r)
	status := r.URL.Query().Get("status")

	// "overdue" is a derived state, not a stored one: an invoice is overdue
	// when it is past its due date and not yet settled. The dunning scan asks
	// for exactly this.
	rows, err := s.db.Query(`
		SELECT `+invoiceColumns+`
		  FROM finance_domain.invoices
		 WHERE organization_id = $1
		   AND ($2 = '' OR ($2 <> 'overdue' AND status = $2))
		   AND ($2 <> 'overdue' OR (status IN ('issued','partially_paid') AND due_date < CURRENT_DATE))
		 ORDER BY created_at DESC
		 LIMIT $3 OFFSET $4`, orgID(r), status, limit, offset)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	out := []Invoice{}
	for rows.Next() {
		v, err := scanInvoice(rows)
		if err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		out = append(out, v)
	}

	var total int
	_ = s.db.QueryRow(`SELECT count(*) FROM finance_domain.invoices WHERE organization_id=$1`,
		orgID(r)).Scan(&total)

	writeJSON(w, 200, map[string]any{"invoices": out, "total": total})
}

func (s *server) getInvoice(w http.ResponseWriter, r *http.Request) {
	v, err := scanInvoice(s.db.QueryRow(
		`SELECT `+invoiceColumns+` FROM finance_domain.invoices WHERE id=$1 AND organization_id=$2`,
		chi.URLParam(r, "id"), orgID(r)))

	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, 404, "NOT_FOUND", "invoice not found")
		return
	}
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	lines, err := s.invoiceLines(v.ID)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	v.Lines = lines
	writeJSON(w, 200, map[string]any{"invoice": v})
}

func (s *server) invoiceLines(invoiceID string) ([]InvoiceLine, error) {
	rows, err := s.db.Query(`
		SELECT id, invoice_id, description, quantity, unit_price, tax_rate, line_total
		  FROM finance_domain.invoice_line_items
		 WHERE invoice_id = $1 ORDER BY created_at`, invoiceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []InvoiceLine{}
	for rows.Next() {
		var l InvoiceLine
		if err := rows.Scan(&l.ID, &l.InvoiceID, &l.Description, &l.Quantity,
			&l.UnitPrice, &l.TaxRate, &l.LineTotal); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, nil
}

func (s *server) createInvoice(w http.ResponseWriter, r *http.Request) {
	var body struct {
		OrderID   *string `json:"order_id"`
		AccountID *string `json:"account_id"`
		Currency  string  `json:"currency"`
		DueInDays int     `json:"due_in_days"`
		Notes     *string `json:"notes"`
		// A bare amount is accepted so the older single-figure call site keeps
		// working; it becomes a one-line invoice.
		Amount float64 `json:"amount"`
		Lines  []struct {
			Description string  `json:"description"`
			Quantity    float64 `json:"quantity"`
			UnitPrice   float64 `json:"unit_price"`
			TaxRate     float64 `json:"tax_rate"`
		} `json:"lines"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.Currency == "" {
		body.Currency = "USD"
	}
	if body.DueInDays <= 0 {
		body.DueInDays = 30
	}

	org := orgID(r)
	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	if err := seedChartOfAccounts(tx, org); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	invoiceID := newID("inv")
	subtotal, taxTotal := 0.0, 0.0

	if _, err := tx.Exec(`
		INSERT INTO finance_domain.invoices
			(id, organization_id, invoice_number, order_id, account_id, currency, notes,
			 status, due_date)
		VALUES ($1,$2,$3,$4,$5,$6,$7,'draft', CURRENT_DATE + ($8 || ' days')::interval)`,
		invoiceID, org, nextNumber(tx, org, "invoices", "INV"),
		body.OrderID, body.AccountID, body.Currency, body.Notes, body.DueInDays); err != nil {
		writeConflictOr500(w, err, "an invoice already exists for that order")
		return
	}

	lines := body.Lines
	if len(lines) == 0 && body.Amount > 0 {
		lines = append(lines, struct {
			Description string  `json:"description"`
			Quantity    float64 `json:"quantity"`
			UnitPrice   float64 `json:"unit_price"`
			TaxRate     float64 `json:"tax_rate"`
		}{Description: "Services rendered", Quantity: 1, UnitPrice: body.Amount})
	}

	for _, l := range lines {
		if l.Quantity == 0 {
			l.Quantity = 1
		}
		net := l.Quantity * l.UnitPrice
		tax := net * (l.TaxRate / 100)
		subtotal += net
		taxTotal += tax

		if _, err := tx.Exec(`
			INSERT INTO finance_domain.invoice_line_items
				(id, organization_id, invoice_id, description, quantity, unit_price, tax_rate, line_total)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
			newID("ivl"), org, invoiceID, l.Description, l.Quantity, l.UnitPrice,
			l.TaxRate, round2(net+tax)); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
	}

	if _, err := tx.Exec(`
		UPDATE finance_domain.invoices
		   SET subtotal=$1, tax_total=$2, total=$3, updated_at=now()
		 WHERE id=$4`,
		round2(subtotal), round2(taxTotal), round2(subtotal+taxTotal), invoiceID); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if err := tx.Commit(); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	v, _ := scanInvoice(s.db.QueryRow(
		`SELECT `+invoiceColumns+` FROM finance_domain.invoices WHERE id=$1`, invoiceID))
	writeJSON(w, 201, map[string]any{"invoice": v})
}

// issueInvoice moves a draft to issued: it posts the double entry and queues
// the PDF. Both are idempotent so a repeated call is harmless.
func (s *server) issueInvoice(w http.ResponseWriter, r *http.Request) {
	org := orgID(r)
	invoiceID := chi.URLParam(r, "id")

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	var status, number string
	var subtotal, taxTotal, total float64
	err = tx.QueryRow(`
		SELECT status, invoice_number, subtotal, tax_total, total
		  FROM finance_domain.invoices
		 WHERE id=$1 AND organization_id=$2 FOR UPDATE`,
		invoiceID, org).Scan(&status, &number, &subtotal, &taxTotal, &total)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, 404, "NOT_FOUND", "invoice not found")
		return
	}
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	if status != "draft" {
		writeError(w, 409, "CONFLICT", "only draft invoices can be issued")
		return
	}

	if err := postInvoiceEntries(tx, org, invoiceID, number, subtotal, taxTotal, total); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if _, err := tx.Exec(`
		UPDATE finance_domain.invoices
		   SET status='issued', posted_at=now(), updated_at=now()
		 WHERE id=$1 AND organization_id=$2`, invoiceID, org); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if err := tx.Commit(); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	// Rendering is slow and can fail; BullMQ owns the retries.
	s.enqueueJob("pdf-generate", map[string]any{
		"organizationId": org,
		"documentType":   "invoice",
		"entityId":       invoiceID,
		"entityNumber":   number,
		"amount":         total,
	})
	s.publish("invoice.issued", map[string]string{
		"organizationId": org,
		"invoiceId":      invoiceID,
		"invoiceNumber":  number,
		"amount":         fmt.Sprintf("%.2f", total),
	})

	writeJSON(w, 200, map[string]any{"status": "issued", "invoice_id": invoiceID})
}

// postInvoice re-posts the ledger entries for an invoice. Called by the
// ledger:post job; the entry_group uniqueness check keeps it idempotent.
func (s *server) postInvoice(w http.ResponseWriter, r *http.Request) {
	org := orgID(r)
	invoiceID := chi.URLParam(r, "id")

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	var number string
	var subtotal, taxTotal, total float64
	err = tx.QueryRow(`
		SELECT invoice_number, subtotal, tax_total, total FROM finance_domain.invoices
		 WHERE id=$1 AND organization_id=$2`, invoiceID, org).
		Scan(&number, &subtotal, &taxTotal, &total)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, 404, "NOT_FOUND", "invoice not found")
		return
	}
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if err := postInvoiceEntries(tx, org, invoiceID, number, subtotal, taxTotal, total); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	if err := tx.Commit(); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"posted": true, "invoice_id": invoiceID})
}

// postInvoiceEntries writes the balanced entry for an issued invoice:
//
//	debit  1100 Accounts Receivable   total
//	credit 4000 Sales Revenue         subtotal
//	credit 2100 Tax Payable           tax
//
// The entry_group is derived from the invoice id, so a second attempt finds
// the group already present and does nothing rather than double-counting.
func postInvoiceEntries(tx *sql.Tx, org, invoiceID, number string,
	subtotal, taxTotal, total float64) error {

	group := "inv:" + invoiceID

	var existing int
	if err := tx.QueryRow(
		`SELECT count(*) FROM finance_domain.ledger_entries WHERE entry_group=$1`,
		group).Scan(&existing); err != nil {
		return err
	}
	if existing > 0 {
		return nil
	}

	entries := []struct {
		code   string
		debit  float64
		credit float64
		desc   string
	}{
		{"1100", round2(total), 0, "Invoice " + number + " receivable"},
		{"4000", 0, round2(subtotal), "Invoice " + number + " revenue"},
	}
	if taxTotal > 0 {
		entries = append(entries, struct {
			code   string
			debit  float64
			credit float64
			desc   string
		}{"2100", 0, round2(taxTotal), "Invoice " + number + " tax"})
	}

	return writeEntries(tx, org, group, "invoice", invoiceID, entries)
}

func writeEntries(tx *sql.Tx, org, group, refType, refID string, entries []struct {
	code   string
	debit  float64
	credit float64
	desc   string
}) error {
	var debits, credits float64
	for _, e := range entries {
		debits += e.debit
		credits += e.credit
	}
	// The invariant that makes this a ledger rather than a log.
	if round2(debits) != round2(credits) {
		return fmt.Errorf("unbalanced entry %s: debits %.2f, credits %.2f", group, debits, credits)
	}

	for _, e := range entries {
		if e.debit == 0 && e.credit == 0 {
			continue
		}
		if _, err := tx.Exec(`
			INSERT INTO finance_domain.ledger_entries
				(id, organization_id, entry_group, account_code, debit, credit,
				 reference_type, reference_id, description)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
			newID("led"), org, group, e.code, e.debit, e.credit,
			refType, refID, e.desc); err != nil {
			return err
		}
	}
	return nil
}

// createInvoiceFromOrder is the order.fulfilled handler.
func (s *server) createInvoiceFromOrder(org, orderID string, amount float64) {
	tx, err := s.db.Begin()
	if err != nil {
		log.Printf("[finance-service] could not begin transaction: %v", err)
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	if err := seedChartOfAccounts(tx, org); err != nil {
		log.Printf("[finance-service] could not seed chart of accounts: %v", err)
		return
	}

	invoiceID := newID("inv")
	number := nextNumber(tx, org, "invoices", "INV")

	if _, err := tx.Exec(`
		INSERT INTO finance_domain.invoices
			(id, organization_id, invoice_number, order_id, status, subtotal, total)
		VALUES ($1,$2,$3,$4,'draft',$5,$5)`,
		invoiceID, org, number, orderID, round2(amount)); err != nil {

		var pgErr *pq.Error
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			log.Printf("[finance-service] invoice already exists for order %s, skipping", orderID)
			return
		}
		log.Printf("[finance-service] could not create invoice for order %s: %v", orderID, err)
		return
	}

	if _, err := tx.Exec(`
		INSERT INTO finance_domain.invoice_line_items
			(id, organization_id, invoice_id, description, quantity, unit_price, line_total)
		VALUES ($1,$2,$3,$4,1,$5,$5)`,
		newID("ivl"), org, invoiceID, "Sales order "+orderID, round2(amount)); err != nil {
		log.Printf("[finance-service] could not create invoice line: %v", err)
		return
	}

	if err := tx.Commit(); err != nil {
		log.Printf("[finance-service] could not commit invoice: %v", err)
		return
	}
	log.Printf("[finance-service] drafted invoice %s for order %s", number, orderID)
}

// -----------------------------------------------------------------------------
// Payments
// -----------------------------------------------------------------------------

func (s *server) listPayments(w http.ResponseWriter, r *http.Request) {
	limit, offset := pagination(r)
	rows, err := s.db.Query(`
		SELECT id, organization_id, invoice_id, amount, payment_method, reference, received_at
		  FROM finance_domain.payments
		 WHERE organization_id = $1
		   AND ($2 = '' OR invoice_id = $2)
		 ORDER BY received_at DESC
		 LIMIT $3 OFFSET $4`,
		orgID(r), r.URL.Query().Get("invoice_id"), limit, offset)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	out := []Payment{}
	for rows.Next() {
		var p Payment
		if err := rows.Scan(&p.ID, &p.OrganizationID, &p.InvoiceID, &p.Amount,
			&p.PaymentMethod, &p.Reference, &p.ReceivedAt); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		out = append(out, p)
	}
	writeJSON(w, 200, map[string]any{"payments": out})
}

func (s *server) createPayment(w http.ResponseWriter, r *http.Request) {
	var body struct {
		InvoiceID     string  `json:"invoice_id"`
		Amount        float64 `json:"amount"`
		PaymentMethod string  `json:"payment_method"`
		Reference     *string `json:"reference"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.InvoiceID == "" || body.Amount <= 0 {
		writeError(w, 400, "BAD_REQUEST", "invoice_id and a positive amount are required")
		return
	}
	if body.PaymentMethod == "" {
		body.PaymentMethod = "bank_transfer"
	}
	s.applyPayment(w, r, body.InvoiceID, body.Amount, body.PaymentMethod, body.Reference)
}

// payInvoice settles whatever is still outstanding. This is the endpoint the
// client portal has been calling all along, which the service never had.
func (s *server) payInvoice(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Amount        float64 `json:"amount"`
		PaymentMethod string  `json:"payment_method"`
		Reference     *string `json:"reference"`
	}
	// A bare POST with no body means "pay it in full".
	_ = decodeOptionalJSON(r, &body)

	if body.PaymentMethod == "" {
		body.PaymentMethod = "card"
	}

	invoiceID := chi.URLParam(r, "id")
	if body.Amount <= 0 {
		var due float64
		err := s.db.QueryRow(`
			SELECT total - amount_paid FROM finance_domain.invoices
			 WHERE id=$1 AND organization_id=$2`, invoiceID, orgID(r)).Scan(&due)
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, 404, "NOT_FOUND", "invoice not found")
			return
		}
		if err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		if due <= 0 {
			writeError(w, 409, "CONFLICT", "invoice is already settled")
			return
		}
		body.Amount = due
	}

	s.applyPayment(w, r, invoiceID, body.Amount, body.PaymentMethod, body.Reference)
}

// applyPayment records the receipt, posts the cash entry and advances the
// invoice status -- all in one transaction so an invoice can never be marked
// paid without the matching ledger entry.
func (s *server) applyPayment(w http.ResponseWriter, r *http.Request,
	invoiceID string, amount float64, method string, reference *string) {

	org := orgID(r)

	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	var number, status string
	var total, paid float64
	err = tx.QueryRow(`
		SELECT invoice_number, status, total, amount_paid FROM finance_domain.invoices
		 WHERE id=$1 AND organization_id=$2 FOR UPDATE`,
		invoiceID, org).Scan(&number, &status, &total, &paid)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, 404, "NOT_FOUND", "invoice not found")
		return
	}
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	if status == "draft" {
		writeError(w, 409, "CONFLICT", "issue the invoice before recording a payment")
		return
	}
	if round2(paid+amount) > round2(total) {
		writeError(w, 400, "BAD_REQUEST",
			fmt.Sprintf("payment exceeds the outstanding balance of %.2f", total-paid))
		return
	}

	paymentID := newID("pay")
	if _, err := tx.Exec(`
		INSERT INTO finance_domain.payments
			(id, organization_id, invoice_id, amount, payment_method, reference)
		VALUES ($1,$2,$3,$4,$5,$6)`,
		paymentID, org, invoiceID, round2(amount), method, reference); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	// debit 1000 Cash / credit 1100 Accounts Receivable
	if err := writeEntries(tx, org, "pay:"+paymentID, "payment", paymentID, []struct {
		code   string
		debit  float64
		credit float64
		desc   string
	}{
		{"1000", round2(amount), 0, "Payment for " + number},
		{"1100", 0, round2(amount), "Receivable settled for " + number},
	}); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	newPaid := round2(paid + amount)
	newStatus := "partially_paid"
	if newPaid >= round2(total) {
		newStatus = "paid"
	}

	if _, err := tx.Exec(`
		UPDATE finance_domain.invoices
		   SET amount_paid=$1, status=$2,
		       paid_at = CASE WHEN $2 = 'paid' THEN now() ELSE paid_at END,
		       updated_at=now()
		 WHERE id=$3 AND organization_id=$4`,
		newPaid, newStatus, invoiceID, org); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if err := tx.Commit(); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if newStatus == "paid" {
		s.publish("invoice.paid", map[string]string{
			"organizationId": org,
			"invoiceId":      invoiceID,
			"invoiceNumber":  number,
			"amount":         fmt.Sprintf("%.2f", total),
		})
	}

	writeJSON(w, 201, map[string]any{
		"payment_id":  paymentID,
		"amount":      round2(amount),
		"status":      newStatus,
		"amount_paid": newPaid,
		"amount_due":  round2(total - newPaid),
	})
}

// -----------------------------------------------------------------------------
// Credit notes
// -----------------------------------------------------------------------------

func (s *server) listCreditNotes(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(`
		SELECT id, organization_id, credit_number, invoice_id, amount, reason, created_at
		  FROM finance_domain.credit_notes
		 WHERE organization_id=$1 ORDER BY created_at DESC LIMIT 200`, orgID(r))
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	out := []CreditNote{}
	for rows.Next() {
		var c CreditNote
		if err := rows.Scan(&c.ID, &c.OrganizationID, &c.CreditNumber, &c.InvoiceID,
			&c.Amount, &c.Reason, &c.CreatedAt); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		out = append(out, c)
	}
	writeJSON(w, 200, map[string]any{"credit_notes": out})
}

func (s *server) createCreditNote(w http.ResponseWriter, r *http.Request) {
	var body struct {
		InvoiceID *string `json:"invoice_id"`
		Amount    float64 `json:"amount"`
		Reason    *string `json:"reason"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if body.Amount <= 0 {
		writeError(w, 400, "BAD_REQUEST", "a positive amount is required")
		return
	}

	org := orgID(r)
	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer tx.Rollback() //nolint:errcheck // no-op once Commit succeeds

	creditID := newID("crn")
	number := nextNumber(tx, org, "credit_notes", "CN")

	if _, err := tx.Exec(`
		INSERT INTO finance_domain.credit_notes
			(id, organization_id, credit_number, invoice_id, amount, reason)
		VALUES ($1,$2,$3,$4,$5,$6)`,
		creditID, org, number, body.InvoiceID, round2(body.Amount), body.Reason); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	// debit 4900 Sales Returns / credit 1100 Accounts Receivable -- the mirror
	// of the original invoice posting.
	if err := writeEntries(tx, org, "crn:"+creditID, "credit_note", creditID, []struct {
		code   string
		debit  float64
		credit float64
		desc   string
	}{
		{"4900", round2(body.Amount), 0, "Credit note " + number},
		{"1100", 0, round2(body.Amount), "Receivable reduced by " + number},
	}); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}

	if err := tx.Commit(); err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	writeJSON(w, 201, map[string]any{"credit_note_id": creditID, "credit_number": number})
}

// -----------------------------------------------------------------------------
// Ledger and reports
// -----------------------------------------------------------------------------

func (s *server) listLedger(w http.ResponseWriter, r *http.Request) {
	limit, offset := pagination(r)
	rows, err := s.db.Query(`
		SELECT id, organization_id, entry_group, account_code, debit, credit,
		       reference_type, reference_id, description, created_at
		  FROM finance_domain.ledger_entries
		 WHERE organization_id=$1
		   AND ($2 = '' OR account_code = $2)
		 ORDER BY created_at DESC
		 LIMIT $3 OFFSET $4`,
		orgID(r), r.URL.Query().Get("account_code"), limit, offset)
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	out := []LedgerEntry{}
	var debits, credits float64
	for rows.Next() {
		var e LedgerEntry
		if err := rows.Scan(&e.ID, &e.OrganizationID, &e.EntryGroup, &e.AccountCode,
			&e.Debit, &e.Credit, &e.ReferenceType, &e.ReferenceID,
			&e.Description, &e.CreatedAt); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		debits += e.Debit
		credits += e.Credit
		out = append(out, e)
	}

	// Totals over the whole ledger, not just this page: a trial balance that
	// only balanced within a page would be meaningless.
	var allDebits, allCredits float64
	_ = s.db.QueryRow(`
		SELECT COALESCE(SUM(debit),0), COALESCE(SUM(credit),0)
		  FROM finance_domain.ledger_entries WHERE organization_id=$1`,
		orgID(r)).Scan(&allDebits, &allCredits)

	writeJSON(w, 200, map[string]any{
		"ledger_entries": out,
		"page_totals":    map[string]float64{"debit": round2(debits), "credit": round2(credits)},
		"trial_balance": map[string]any{
			"debit":    round2(allDebits),
			"credit":   round2(allCredits),
			"balanced": round2(allDebits) == round2(allCredits),
		},
	})
}

// arAgingReport buckets outstanding receivables by how late they are.
func (s *server) arAgingReport(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(`
		SELECT
			CASE
				WHEN due_date >= CURRENT_DATE                       THEN 'current'
				WHEN due_date >= CURRENT_DATE - INTERVAL '30 days'  THEN '1_30'
				WHEN due_date >= CURRENT_DATE - INTERVAL '60 days'  THEN '31_60'
				WHEN due_date >= CURRENT_DATE - INTERVAL '90 days'  THEN '61_90'
				ELSE                                                     'over_90'
			END AS bucket,
			count(*)                        AS invoice_count,
			COALESCE(SUM(total - amount_paid), 0) AS outstanding
		  FROM finance_domain.invoices
		 WHERE organization_id = $1
		   AND status IN ('issued','partially_paid')
		 GROUP BY bucket`, orgID(r))
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	buckets := map[string]map[string]any{
		"current": {"invoice_count": 0, "outstanding": 0.0},
		"1_30":    {"invoice_count": 0, "outstanding": 0.0},
		"31_60":   {"invoice_count": 0, "outstanding": 0.0},
		"61_90":   {"invoice_count": 0, "outstanding": 0.0},
		"over_90": {"invoice_count": 0, "outstanding": 0.0},
	}
	totalOutstanding := 0.0

	for rows.Next() {
		var bucket string
		var count int
		var outstanding float64
		if err := rows.Scan(&bucket, &count, &outstanding); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		buckets[bucket] = map[string]any{
			"invoice_count": count,
			"outstanding":   round2(outstanding),
		}
		totalOutstanding += outstanding
	}

	writeJSON(w, 200, map[string]any{
		"buckets":           buckets,
		"total_outstanding": round2(totalOutstanding),
		"generated_at":      time.Now().UTC(),
	})
}

// revenueReport gives the dashboard a real revenue series.
func (s *server) revenueReport(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.Query(`
		SELECT to_char(date_trunc('month', issue_date), 'YYYY-MM') AS month,
		       COALESCE(SUM(total), 0)      AS invoiced,
		       COALESCE(SUM(amount_paid), 0) AS collected,
		       count(*)                      AS invoice_count
		  FROM finance_domain.invoices
		 WHERE organization_id = $1
		   AND status <> 'draft'
		   AND issue_date > CURRENT_DATE - INTERVAL '12 months'
		 GROUP BY date_trunc('month', issue_date)
		 ORDER BY date_trunc('month', issue_date)`, orgID(r))
	if err != nil {
		writeError(w, 500, "INTERNAL", err.Error())
		return
	}
	defer rows.Close()

	type point struct {
		Month        string  `json:"month"`
		Invoiced     float64 `json:"invoiced"`
		Collected    float64 `json:"collected"`
		InvoiceCount int     `json:"invoice_count"`
	}

	out := []point{}
	for rows.Next() {
		var p point
		if err := rows.Scan(&p.Month, &p.Invoiced, &p.Collected, &p.InvoiceCount); err != nil {
			writeError(w, 500, "INTERNAL", err.Error())
			return
		}
		out = append(out, p)
	}
	writeJSON(w, 200, map[string]any{"months": out})
}

func (s *server) getSummary(w http.ResponseWriter, r *http.Request) {
	org := orgID(r)

	var invoiceCount, overdueCount int
	var invoiced, collected, outstanding, overdueAmount float64

	_ = s.db.QueryRow(`
		SELECT count(*),
		       COALESCE(SUM(total),0),
		       COALESCE(SUM(amount_paid),0),
		       COALESCE(SUM(CASE WHEN status IN ('issued','partially_paid')
		                         THEN total - amount_paid ELSE 0 END),0)
		  FROM finance_domain.invoices
		 WHERE organization_id=$1 AND status <> 'draft'`,
		org).Scan(&invoiceCount, &invoiced, &collected, &outstanding)

	_ = s.db.QueryRow(`
		SELECT count(*), COALESCE(SUM(total - amount_paid),0)
		  FROM finance_domain.invoices
		 WHERE organization_id=$1
		   AND status IN ('issued','partially_paid')
		   AND due_date < CURRENT_DATE`,
		org).Scan(&overdueCount, &overdueAmount)

	var debits, credits float64
	_ = s.db.QueryRow(`
		SELECT COALESCE(SUM(debit),0), COALESCE(SUM(credit),0)
		  FROM finance_domain.ledger_entries WHERE organization_id=$1`,
		org).Scan(&debits, &credits)

	writeJSON(w, 200, map[string]any{
		"invoice_count":   invoiceCount,
		"invoiced":        round2(invoiced),
		"collected":       round2(collected),
		"outstanding":     round2(outstanding),
		"overdue_count":   overdueCount,
		"overdue_amount":  round2(overdueAmount),
		"ledger_balanced": round2(debits) == round2(credits),
	})
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

// round2 keeps float arithmetic from leaking cents into the ledger, where the
// balanced-entry check compares sums exactly.
func round2(v float64) float64 {
	return float64(int64(v*100+copysign(0.5, v))) / 100
}

func copysign(magnitude, sign float64) float64 {
	if sign < 0 {
		return -magnitude
	}
	return magnitude
}

func nextNumber(tx *sql.Tx, org, table, prefix string) string {
	var n int
	query := fmt.Sprintf(
		`SELECT count(*) FROM finance_domain.%s WHERE organization_id = $1`, table)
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
