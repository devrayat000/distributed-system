package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	_ "github.com/lib/pq"
	"github.com/redis/go-redis/v9"
)

var (
	db          *sql.DB
	rdb         *redis.Client
	ctx         = context.Background()
	servicePort = "3002"
)

type SKU struct {
	ID             string    `json:"id"`
	OrganizationID string    `json:"organization_id"`
	Code           string    `json:"code"`
	Name           string    `json:"name"`
	Price          float64   `json:"price"`
	CreatedAt      time.Time `json:"created_at"`
}

type Stock struct {
	ID               string `json:"id"`
	OrganizationID   string `json:"organization_id"`
	SKUID            string `json:"sku_id"`
	WarehouseID      string `json:"warehouse_id"`
	Quantity         int    `json:"quantity"`
	ReservedQuantity int    `json:"reserved_quantity"`
}

type Order struct {
	ID             string    `json:"id"`
	OrganizationID string    `json:"organization_id"`
	DealID         string    `json:"deal_id"`
	Status         string    `json:"status"`
	TotalAmount    float64   `json:"total_amount"`
	CreatedAt      time.Time `json:"created_at"`
}

func main() {
	if p := os.Getenv("PORT"); p != "" {
		servicePort = p
	}

	initDB()
	initRedis()

	go startRedisConsumer()

	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(tenantMiddleware)

	r.Route("/api/v1/inventory", func(r chi.Router) {
		r.Get("/skus", getSKUs)
		r.Post("/skus", createSKU)
		r.Get("/stock", getStock)
		r.Post("/stock/reserve", reserveStock)
		r.Get("/orders", getOrders)
	})

	log.Printf("[inventory-service] Running on port :%s", servicePort)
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
	db, err = sql.Open("postgres", connStr)
	if err != nil {
		log.Fatalf("Database connection error: %v", err)
	}

	// Self-contained schema & migration
	schemaSQL := `
	CREATE SCHEMA IF NOT EXISTS inventory_domain;
	SET search_path TO inventory_domain, public;

	CREATE TABLE IF NOT EXISTS inventory_domain.skus (
		id VARCHAR(255) PRIMARY KEY,
		organization_id VARCHAR(255) NOT NULL,
		code VARCHAR(100) NOT NULL,
		name VARCHAR(255) NOT NULL,
		price NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
		created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
		CONSTRAINT uq_skus_org_code UNIQUE (organization_id, code)
	);
	CREATE INDEX IF NOT EXISTS idx_inventory_skus_org ON inventory_domain.skus (organization_id);

	CREATE TABLE IF NOT EXISTS inventory_domain.warehouses (
		id VARCHAR(255) PRIMARY KEY,
		organization_id VARCHAR(255) NOT NULL,
		name VARCHAR(255) NOT NULL,
		location VARCHAR(255),
		created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_inventory_warehouses_org ON inventory_domain.warehouses (organization_id);

	CREATE TABLE IF NOT EXISTS inventory_domain.stock (
		id VARCHAR(255) PRIMARY KEY,
		organization_id VARCHAR(255) NOT NULL,
		sku_id VARCHAR(255) REFERENCES inventory_domain.skus(id) ON DELETE CASCADE,
		warehouse_id VARCHAR(255) REFERENCES inventory_domain.warehouses(id) ON DELETE CASCADE,
		quantity INT NOT NULL DEFAULT 0,
		reserved_quantity INT NOT NULL DEFAULT 0,
		updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
		CONSTRAINT uq_stock_sku_warehouse UNIQUE (sku_id, warehouse_id)
	);
	CREATE INDEX IF NOT EXISTS idx_inventory_stock_org ON inventory_domain.stock (organization_id);

	CREATE TABLE IF NOT EXISTS inventory_domain.orders (
		id VARCHAR(255) PRIMARY KEY,
		organization_id VARCHAR(255) NOT NULL,
		deal_id VARCHAR(255) NOT NULL,
		status VARCHAR(50) NOT NULL DEFAULT 'pending',
		total_amount NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
		created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
		updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_inventory_orders_org ON inventory_domain.orders (organization_id);
	`

	if _, err := db.Exec(schemaSQL); err != nil {
		log.Fatalf("Failed to initialize inventory_domain schema: %v", err)
	}
	log.Println("[inventory-service] Initialized inventory_domain schema and tables.")
}

func initRedis() {
	redisAddr := os.Getenv("REDIS_URL")
	if redisAddr == "" {
		redisAddr = "localhost:6379"
	}
	rdb = redis.NewClient(&redis.Options{
		Addr: redisAddr,
	})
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

func startRedisConsumer() {
	stream := "crm:events"
	group := "inventory_group"
	consumer := "inventory_worker_1"

	rdb.XGroupCreateMkStream(ctx, stream, group, "0")

	for {
		entries, err := rdb.XReadGroup(ctx, &redis.XReadGroupArgs{
			Group:    group,
			Consumer: consumer,
			Streams:  []string{stream, ">"},
			Count:    1,
			Block:    2 * time.Second,
		}).Result()

		if err != nil && err != redis.Nil {
			time.Sleep(1 * time.Second)
			continue
		}

		for _, streamEntry := range entries {
			for _, message := range streamEntry.Messages {
				values := message.Values
				eventType, _ := values["eventType"].(string)
				if eventType == "deal.closed_won" {
					dealID, _ := values["dealId"].(string)
					orgID, _ := values["organizationId"].(string)
					amountStr, _ := values["amount"].(string)
					amount, _ := strconv.ParseFloat(amountStr, 64)

					log.Printf("[inventory-service] Received deal.closed_won event for deal %s", dealID)
					createOrderFromDeal(orgID, dealID, amount)
				}
				rdb.XAck(ctx, stream, group, message.ID)
			}
		}
	}
}

func createOrderFromDeal(orgID, dealID string, amount float64) {
	orderID := fmt.Sprintf("ord_%d", time.Now().UnixNano())
	_, err := db.Exec(
		"INSERT INTO inventory_domain.orders (id, organization_id, deal_id, status, total_amount) VALUES ($1, $2, $3, $4, $5)",
		orderID, orgID, dealID, "reserved", amount,
	)
	if err != nil {
		log.Printf("[inventory-service] Failed to create order from deal: %v", err)
	} else {
		log.Printf("[inventory-service] Created order %s for deal %s", orderID, dealID)
	}
}

func getSKUs(w http.ResponseWriter, r *http.Request) {
	orgID := r.Context().Value("organizationId").(string)
	rows, err := db.Query("SELECT id, organization_id, code, name, price, created_at FROM inventory_domain.skus WHERE organization_id = $1 ORDER BY created_at DESC", orgID)
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	defer rows.Close()

	skus := []SKU{}
	for rows.Next() {
		var s SKU
		rows.Scan(&s.ID, &s.OrganizationID, &s.Code, &s.Name, &s.Price, &s.CreatedAt)
		skus = append(skus, s)
	}
	json.NewEncoder(w).Encode(map[string]interface{}{"skus": skus})
}

func createSKU(w http.ResponseWriter, r *http.Request) {
	orgID := r.Context().Value("organizationId").(string)
	var body struct {
		Code  string  `json:"code"`
		Name  string  `json:"name"`
		Price float64 `json:"price"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid body", 400)
		return
	}

	skuID := fmt.Sprintf("sku_%d", time.Now().UnixNano())
	var s SKU
	err := db.QueryRow(
		"INSERT INTO inventory_domain.skus (id, organization_id, code, name, price) VALUES ($1, $2, $3, $4, $5) RETURNING id, organization_id, code, name, price, created_at",
		skuID, orgID, body.Code, body.Name, body.Price,
	).Scan(&s.ID, &s.OrganizationID, &s.Code, &s.Name, &s.Price, &s.CreatedAt)

	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	w.WriteHeader(http.StatusCreated)
	json.NewEncoder(w).Encode(map[string]interface{}{"sku": s})
}

func getStock(w http.ResponseWriter, r *http.Request) {
	orgID := r.Context().Value("organizationId").(string)
	rows, err := db.Query("SELECT id, organization_id, sku_id, warehouse_id, quantity, reserved_quantity FROM inventory_domain.stock WHERE organization_id = $1", orgID)
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	defer rows.Close()

	stocks := []Stock{}
	for rows.Next() {
		var s Stock
		rows.Scan(&s.ID, &s.OrganizationID, &s.SKUID, &s.WarehouseID, &s.Quantity, &s.ReservedQuantity)
		stocks = append(stocks, s)
	}
	json.NewEncoder(w).Encode(map[string]interface{}{"stock": stocks})
}

func reserveStock(w http.ResponseWriter, r *http.Request) {
	orgID := r.Context().Value("organizationId").(string)
	var body struct {
		SKUID    string `json:"sku_id"`
		Quantity int    `json:"quantity"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid body", 400)
		return
	}

	// High concurrency stock reservation with Postgres Advisory Lock
	tx, err := db.Begin()
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	defer tx.Rollback()

	// Acquire advisory lock using hashtext on SKU ID
	var lockAcquired bool
	err = tx.QueryRow("SELECT pg_advisory_xact_lock(hashtext($1))", body.SKUID).Scan(&lockAcquired)
	_ = lockAcquired

	var available int
	err = tx.QueryRow("SELECT (quantity - reserved_quantity) FROM inventory_domain.stock WHERE sku_id = $1 AND organization_id = $2 FOR UPDATE", body.SKUID, orgID).Scan(&available)

	if err != nil || available < body.Quantity {
		http.Error(w, `{"error": "Insufficient available stock"}`, http.StatusConflict)
		return
	}

	_, err = tx.Exec("UPDATE inventory_domain.stock SET reserved_quantity = reserved_quantity + $1, updated_at = CURRENT_TIMESTAMP WHERE sku_id = $2 AND organization_id = $3", body.Quantity, body.SKUID, orgID)
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}

	if err := tx.Commit(); err != nil {
		http.Error(w, err.Error(), 500)
		return
	}

	json.NewEncoder(w).Encode(map[string]interface{}{"status": "reserved", "sku_id": body.SKUID, "reserved_quantity": body.Quantity})
}

func getOrders(w http.ResponseWriter, r *http.Request) {
	orgID := r.Context().Value("organizationId").(string)
	rows, err := db.Query("SELECT id, organization_id, deal_id, status, total_amount, created_at FROM inventory_domain.orders WHERE organization_id = $1 ORDER BY created_at DESC", orgID)
	if err != nil {
		http.Error(w, err.Error(), 500)
		return
	}
	defer rows.Close()

	orders := []Order{}
	for rows.Next() {
		var o Order
		rows.Scan(&o.ID, &o.OrganizationID, &o.DealID, &o.Status, &o.TotalAmount, &o.CreatedAt)
		orders = append(orders, o)
	}
	json.NewEncoder(w).Encode(map[string]interface{}{"orders": orders})
}
