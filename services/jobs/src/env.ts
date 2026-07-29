export const env = {
  port: Number(process.env.PORT ?? 3007),
  databaseUrl:
    process.env.DATABASE_URL ??
    "postgres://jobs_service:jobs_dev_password@localhost:5432/erp_crm_db",
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  /** Shared bearer for /internal -- the Go services' only way onto BullMQ. */
  internalToken: process.env.INTERNAL_TOKEN ?? "internal-service-token-dev",
  concurrency: Number(process.env.WORKER_CONCURRENCY ?? 5),
};
