package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	_ "github.com/lib/pq"
	"github.com/redis/go-redis/v9"
)

type server struct {
	cfg config
	db  *sql.DB
	rdb *redis.Client
}

func randSuffix() string {
	b := make([]byte, 4)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func main() {
	cfg := loadConfig()

	db, err := sql.Open("postgres", cfg.databaseURL)
	if err != nil {
		log.Fatalf("[inventory-service] postgres open failed: %v", err)
	}
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(5)
	db.SetConnMaxLifetime(time.Hour)

	if err := db.Ping(); err != nil {
		log.Fatalf("[inventory-service] postgres unreachable: %v", err)
	}
	migrate(db)

	opts, err := redis.ParseURL(cfg.redisURL)
	if err != nil {
		log.Fatalf("[inventory-service] invalid REDIS_URL %q: %v", cfg.redisURL, err)
	}

	s := &server{cfg: cfg, db: db, rdb: redis.NewClient(opts)}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	go s.consumeEvents(ctx)

	srv := &http.Server{
		Addr:              ":" + cfg.port,
		Handler:           s.routes(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("[inventory-service] listening on :%s", cfg.port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[inventory-service] server failed: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("[inventory-service] shutting down")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
	_ = db.Close()
	_ = s.rdb.Close()
	os.Exit(0)
}

func (s *server) routes() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)

	// Outside the tenant gate: a health probe has no organization, and the old
	// globally-applied middleware would have 401'd compose's healthcheck.
	r.Get("/healthz", s.health)

	r.Route("/api/v1/inventory", func(r chi.Router) {
		r.Use(s.tenantMiddleware)
		r.Use(s.requireWrite)

		r.Get("/summary", s.getSummary)

		r.Get("/warehouses", s.listWarehouses)
		r.Post("/warehouses", s.createWarehouse)

		r.Get("/products", s.listProducts)
		r.Post("/products", s.createProduct)
		r.Get("/products/{id}", s.getProduct)
		r.Patch("/products/{id}", s.updateProduct)
		r.Delete("/products/{id}", s.deleteProduct)

		// The previous service published /skus; both spellings are served so
		// anything already pointing at the old path keeps working.
		r.Get("/skus", s.listProducts)
		r.Post("/skus", s.createProduct)

		r.Get("/stock", s.listStock)
		r.Post("/stock", s.upsertStock)
		r.Post("/stock/reserve", s.reserveStock)
		// The dashboard's inventory.service.ts calls the short form.
		r.Post("/reserve", s.reserveStock)
		r.Post("/stock/release", s.releaseStock)
		r.Get("/movements", s.listMovements)

		r.Get("/suppliers", s.listSuppliers)
		r.Post("/suppliers", s.createSupplier)

		r.Get("/orders", s.listSalesOrders)
		r.Get("/sales-orders", s.listSalesOrders)
		r.Post("/sales-orders", s.createSalesOrder)
		r.Get("/sales-orders/{id}", s.getSalesOrder)
		r.Post("/sales-orders/{id}/fulfill", s.fulfillSalesOrder)

		r.Get("/purchase-orders", s.listPurchaseOrders)
		r.Post("/purchase-orders", s.createPurchaseOrder)
		r.Post("/purchase-orders/{id}/receive", s.receivePurchaseOrder)
	})

	return r
}

func (s *server) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()

	dbOK := s.db.PingContext(ctx) == nil
	redisOK := s.rdb.Ping(ctx).Err() == nil

	status := http.StatusOK
	if !dbOK || !redisOK {
		status = http.StatusServiceUnavailable
	}
	writeJSON(w, status, map[string]any{
		"service":  "inventory-service",
		"database": dbOK,
		"redis":    redisOK,
	})
}
