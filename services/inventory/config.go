package main

import "os"

type config struct {
	port           string
	databaseURL    string
	redisURL       string
	jobsServiceURL string
	internalToken  string
}

func loadConfig() config {
	return config{
		port: env("PORT", "3002"),
		databaseURL: env("DATABASE_URL",
			"postgres://inventory_service:inventory_dev_password@localhost:5432/erp_crm_db?sslmode=disable"),
		// A URL, not a bare host:port. The previous compose file handed Go
		// "redis:6379" while the Node services got a redis:// URL; parsing a
		// single form everywhere removes that trap.
		redisURL:       env("REDIS_URL", "redis://localhost:6379"),
		jobsServiceURL: env("JOBS_SERVICE_URL", "http://localhost:3007"),
		internalToken:  env("INTERNAL_TOKEN", "internal-service-token-dev"),
	}
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
