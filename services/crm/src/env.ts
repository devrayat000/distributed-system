export const env = {
  port: Number(process.env.PORT ?? 3001),
  databaseUrl:
    process.env.DATABASE_URL ??
    "postgres://crm_service:crm_dev_password@localhost:5432/erp_crm_db",
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  /**
   * Lets background workers and sibling services call this API without a user
   * session. Requests presenting it may set X-Organization-Id themselves;
   * everyone else gets it written by the gateway from a verified JWT claim.
   */
  internalToken: process.env.INTERNAL_TOKEN ?? "internal-service-token-dev",
};
