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
		log.Fatalf("[finance-service] postgres open failed: %v", err)
	}
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(5)
	db.SetConnMaxLifetime(time.Hour)

	if err := db.Ping(); err != nil {
		log.Fatalf("[finance-service] postgres unreachable: %v", err)
	}
	migrate(db)

	opts, err := redis.ParseURL(cfg.redisURL)
	if err != nil {
		log.Fatalf("[finance-service] invalid REDIS_URL %q: %v", cfg.redisURL, err)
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
		log.Printf("[finance-service] listening on :%s", cfg.port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[finance-service] server failed: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("[finance-service] shutting down")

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

	// Outside the tenant gate: a health probe has no organization.
	r.Get("/healthz", s.health)

	r.Route("/api/v1/finance", func(r chi.Router) {
		r.Use(s.tenantMiddleware)
		r.Use(s.requireWrite)

		r.Get("/summary", s.getSummary)
		r.Get("/accounts", s.listChartOfAccounts)

		r.Get("/invoices", s.listInvoices)
		r.Post("/invoices", s.createInvoice)
		r.Get("/invoices/{id}", s.getInvoice)
		r.Post("/invoices/{id}/issue", s.issueInvoice)
		// The client portal calls this to settle an invoice in one step.
		r.Post("/invoices/{id}/pay", s.payInvoice)
		r.Post("/invoices/{id}/post", s.postInvoice)

		r.Get("/payments", s.listPayments)
		r.Post("/payments", s.createPayment)

		r.Get("/credit-notes", s.listCreditNotes)
		r.Post("/credit-notes", s.createCreditNote)

		r.Get("/ledger", s.listLedger)
		r.Get("/reports/ar-aging", s.arAgingReport)
		r.Get("/reports/revenue", s.revenueReport)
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
		"service":  "finance-service",
		"database": dbOK,
		"redis":    redisOK,
	})
}
