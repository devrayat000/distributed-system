import { Pool, neonConfig } from "@neondatabase/serverless";
import type { Pool as PgPool } from "pg";
import { setPoolFactory } from "./db.js";
import type { AuthEnv } from "./env.js";

/**
 * Neon over WebSocket, for the Worker.
 *
 * Session mode rather than the HTTP driver, deliberately: Better-Auth opens
 * interactive transactions and the HTTP driver only does one-shot queries.
 *
 * Importing this module registers the driver. src/worker.ts imports it for that
 * side effect alone, before the app ever handles a request.
 */

// Workers expose a global WebSocket; the driver needs it for session mode.
if (typeof WebSocket !== "undefined") {
  neonConfig.webSocketConstructor = WebSocket;
}

setPoolFactory(
  (env: AuthEnv) =>
    new Pool({
      connectionString: env.databaseUrl,
      // Better-Auth is the one service that cannot name its own schema: it
      // generates table names through the Kysely adapter and exposes no schema
      // option, so unqualified names have to resolve via search_path. Every
      // other service qualifies explicitly (inventory_domain.stock,
      // pgSchema("crm_domain"), __table_args__) and needs none of this.
      //
      // This is a connection *startup* parameter, which means it does not
      // survive Neon's pooled endpoint -- point DATABASE_URL at the direct one.
      options: "-c search_path=auth_domain,public",
      // Keep this low. Every isolate holds its own pool and Neon's free tier
      // has a modest connection ceiling.
      max: 3,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    }) as unknown as PgPool,
);
