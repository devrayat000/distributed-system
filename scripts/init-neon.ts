/**
 * Create the six domain schemas on a hosted Postgres (Neon).
 *
 *   DATABASE_URL='postgres://neondb_owner:...@ep-xxx.neon.tech/erp_crm_db?sslmode=require' \
 *     bun run db:init
 *
 * That is all it does. compose.yaml gets these from scripts/init-schemas.sql
 * via the postgres-init container; nothing runs that against Neon.
 *
 * Every service then uses the same plain connection string. None of them need a
 * schema in the URL: inventory and finance qualify every statement, crm uses
 * Drizzle's pgSchema, document uses SQLModel's __table_args__, jobs writes
 * qualified raw SQL, and auth sets search_path in its pool config.
 */
import { Pool } from "pg";

const SERVICES = ["auth", "crm", "inventory", "finance", "document", "jobs"] as const;

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("[init-neon] DATABASE_URL is required");
  process.exit(1);
}

const pool = new Pool({ connectionString: url, max: 1 });

for (const svc of SERVICES) {
  await pool.query(`CREATE SCHEMA IF NOT EXISTS ${svc}_domain`);
  console.log(`  ${svc}_domain`);
}

console.log("\nDone. Use this same DATABASE_URL for every service.");
console.log("auth needs the direct endpoint (not -pooler): its search_path");
console.log("comes from a connection startup option, which the pooler drops.");

await pool.end();
