package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/hibiken/asynq"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

var (
	db          *gorm.DB
	asynqClient *asynq.Client
	servicePort = "3003"
)

type Invoice struct {
	ID             string     `gorm:"primaryKey" json:"id"`
	OrganizationID string     `gorm:"not null;index:idx_finance_invoices_org" json:"organization_id"`
	OrderID        string     `gorm:"not null" json:"order_id"`
	InvoiceNumber  string     `gorm:"not null" json:"invoice_number"`
	Amount         float64    `gorm:"not null;default:0.00" json:"amount"`
	Status         string     `gorm:"not null;default:'issued'" json:"status"`
	DueDate        *time.Time `json:"due_date"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
}

func (Invoice) TableName() string {
	return "finance_domain.invoices"
}

type Payment struct {
	ID             string    `gorm:"primaryKey" json:"id"`
	OrganizationID string    `gorm:"not null;index:idx_finance_payments_org" json:"organization_id"`
	InvoiceID      string    `gorm:"not null" json:"invoice_id"`
	Amount         float64   `gorm:"not null;default:0.00" json:"amount"`
	PaymentMethod  string    `gorm:"default:'bank_transfer'" json:"payment_method"`
	CreatedAt      time.Time `json:"created_at"`
}

func (Payment) TableName() string {
	return "finance_domain.payments"
}

type LedgerEntry struct {
	ID             string    `gorm:"primaryKey" json:"id"`
	OrganizationID string    `gorm:"not null;index:idx_finance_ledger_org" json:"organization_id"`
	InvoiceID      string    `json:"invoice_id"`
	AccountCode    string    `gorm:"not null" json:"account_code"`
	Debit          float64   `gorm:"not null;default:0.00" json:"debit"`
	Credit         float64   `gorm:"not null;default:0.00" json:"credit"`
	Description    string    `json:"description"`
	CreatedAt      time.Time `json:"created_at"`
}

func (LedgerEntry) TableName() string {
	return "finance_domain.ledger_entries"
}

func main() {
	if p := os.Getenv("PORT"); p != "" {
		servicePort = p
	}

	initDB()
	initAsynq()

	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(tenantMiddleware)

	r.Route("/api/v1/finance", func(r chi.Router) {
		r.Get("/invoices", getInvoices)
		r.Post("/invoices", createInvoice)
		r.Get("/payments", getPayments)
		r.Post("/payments", createPayment)
		r.Get("/ledger", getLedgerEntries)
	})

	log.Printf("[finance-service] Running on port :%s", servicePort)
	if err := http.ListenAndServe(":"+servicePort, r); err != nil {
		log.Fatalf("Server failed: %v", err)
	}
}

func initDB() {
	connStr := os.Getenv("DATABASE_URL")
	if connStr == "" {
		connStr = "postgres://postgres:postgrespassword@localhost:5432/erp_crm_db?sslmode=disable"
	}

	var err error
	db, err = gorm.Open(postgres.Open(connStr), &gorm.Config{
		NamingStrategy: schema.NamingStrategy{
			TablePrefix: "",
		},
	})
	if err != nil {
		log.Fatalf("Failed to connect to postgres: %v", err)
	}

	db.Exec("CREATE SCHEMA IF NOT EXISTS finance_domain;")
	db.Exec("SET search_path TO finance_domain, public;")

	if err := db.AutoMigrate(&Invoice{}, &Payment{}, &LedgerEntry{}); err != nil {
		log.Fatalf("GORM AutoMigrate failed for finance_domain: %v", err)
	}

	log.Println("[finance-service] Initialized finance_domain schema & GORM auto-migrations.")
}

func initAsynq() {
	redisAddr := os.Getenv("REDIS_URL")
	if redisAddr == "" {
		redisAddr = "localhost:6379"
	}
	asynqClient = asynq.NewClient(asynq.RedisClientOpt{Addr: redisAddr})
}

func tenantMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		orgID := r.Header.Get("X-Organization-Id")
		if orgID == "" {
			http.Error(w, `{"error": "Missing required header: X-Organization-Id"}`, http.StatusUnauthorized)
			return
		}
		ctx := context.WithValue(r.Context(), "organizationId", orgID)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func getInvoices(w http.ResponseWriter, r *http.Request) {
	orgID := r.Context().Value("organizationId").(string)
	var invoices []Invoice
	if err := db.Where("organization_id = ?", orgID).Order("created_at desc").Find(&invoices).Error; err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	json.NewEncoder(w).Encode(map[string]interface{}{"invoices": invoices})
}

func createInvoice(w http.ResponseWriter, r *http.Request) {
	orgID := r.Context().Value("organizationId").(string)
	var body struct {
		OrderID string  `json:"order_id"`
		Amount  float64 `json:"amount"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid body", 400)
		return
	}

	invID := fmt.Sprintf("inv_%d", time.Now().UnixNano())
	invNum := fmt.Sprintf("INV-%d", time.Now().Unix())

	invoice := Invoice{
		ID:             invID,
		OrganizationID: orgID,
		OrderID:        body.OrderID,
		InvoiceNumber:  invNum,
		Amount:         body.Amount,
		Status:         "issued",
	}

	// Double-entry bookkeeping: Debit Accounts Receivable (1100), Credit Sales Revenue (4000)
	debitEntry := LedgerEntry{
		ID:             fmt.Sprintf("led_%d_1", time.Now().UnixNano()),
		OrganizationID: orgID,
		InvoiceID:      invID,
		AccountCode:    "1100", // Accounts Receivable
		Debit:          body.Amount,
		Credit:         0.00,
		Description:    fmt.Sprintf("Invoice %s Accounts Receivable", invNum),
	}

	creditEntry := LedgerEntry{
		ID:             fmt.Sprintf("led_%d_2", time.Now().UnixNano()),
		OrganizationID: orgID,
		InvoiceID:      invID,
		AccountCode:    "4000", // Sales Revenue
		Debit:          0.00,
		Credit:         body.Amount,
		Description:    fmt.Sprintf("Invoice %s Sales Revenue", invNum),
	}

	tx := db.Begin()
	if err := tx.Create(&invoice).Error; err != nil {
		tx.Rollback()
		http.Error(w, err.Error(), 500)
		return
	}
	if err := tx.Create(&debitEntry).Error; err != nil {
		tx.Rollback()
		http.Error(w, err.Error(), 500)
		return
	}
	if err := tx.Create(&creditEntry).Error; err != nil {
		tx.Rollback()
		http.Error(w, err.Error(), 500)
		return
	}
	tx.Commit()

	// Enqueue pdf:generate task via Asynq
	payload, _ := json.Marshal(map[string]interface{}{
		"invoice_id":      invID,
		"organization_id": orgID,
		"invoice_number":  invNum,
		"amount":          body.Amount,
	})
	task := asynq.NewTask("pdf:generate", payload)
	if _, err := asynqClient.Enqueue(task); err != nil {
		log.Printf("[finance-service] Failed to enqueue pdf:generate task: %v", err)
	} else {
		log.Printf("[finance-service] Enqueued pdf:generate task for invoice %s", invID)
	}

	w.WriteHeader(http.StatusCreated)
	json.NewEncoder(w).Encode(map[string]interface{}{"invoice": invoice})
}

func getPayments(w http.ResponseWriter, r *http.Request) {
	orgID := r.Context().Value("organizationId").(string)
	var payments []Payment
	if err := db.Where("organization_id = ?", orgID).Order("created_at desc").Find(&payments).Error; err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	json.NewEncoder(w).Encode(map[string]interface{}{"payments": payments})
}

func createPayment(w http.ResponseWriter, r *http.Request) {
	orgID := r.Context().Value("organizationId").(string)
	var body struct {
		InvoiceID     string  `json:"invoice_id"`
		Amount        float64 `json:"amount"`
		PaymentMethod string  `json:"payment_method"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid body", 400)
		return
	}

	payID := fmt.Sprintf("pay_%d", time.Now().UnixNano())
	payment := Payment{
		ID:             payID,
		OrganizationID: orgID,
		InvoiceID:      body.InvoiceID,
		Amount:         body.Amount,
		PaymentMethod:  body.PaymentMethod,
	}

	if err := db.Create(&payment).Error; err != nil {
		http.Error(w, err.Error(), 500)
		return
	}

	w.WriteHeader(http.StatusCreated)
	json.NewEncoder(w).Encode(map[string]interface{}{"payment": payment})
}

func getLedgerEntries(w http.ResponseWriter, r *http.Request) {
	orgID := r.Context().Value("organizationId").(string)
	var entries []LedgerEntry
	if err := db.Where("organization_id = ?", orgID).Order("created_at desc").Find(&entries).Error; err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	json.NewEncoder(w).Encode(map[string]interface{}{"ledger_entries": entries})
}
