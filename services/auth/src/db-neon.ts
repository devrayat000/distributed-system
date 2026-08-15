import { Pool, neonConfig } from "@neondatabase/serverless";
import { setPoolFactory, type PoolLike } from "./db.js";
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
      // Keep this low. Every isolate holds its own pool and Neon's free tier
      // has a modest connection ceiling.
      max: 3,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    }) as unknown as PoolLike,
);
