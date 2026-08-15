/**
 * Deploy-time schema step: `bun run migrate`.
 *
 * Run this from a machine that can reach the database, before deploying the
 * Worker. Connect as the `auth_service` role -- src/migrate.ts refuses to run
 * otherwise, because a superuser connection would put every Better-Auth table
 * in `public` where the running service cannot see it.
 *
 *   DATABASE_URL='postgres://auth_service:...@ep-xxx.neon.tech/erp_crm_db?sslmode=require' \
 *     bun run migrate
 */
import "../src/db-node.js";
import { readEnv } from "../src/env.js";
import { runAuthMigrations } from "../src/migrate.js";

const env = readEnv(process.env);

console.log(`[auth-service] migrating ${new URL(env.databaseUrl).host}`);
await runAuthMigrations(env);
process.exit(0);
