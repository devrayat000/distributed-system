import type { Pool } from "pg";
import type { AuthEnv } from "./env.js";

/**
 * Postgres, with the driver chosen by whoever is starting the service.
 *
 * The two runtimes cannot share one. `pg` opens a TCP socket, which a Worker
 * cannot do. Neon's driver speaks its own WebSocket protocol, which the plain
 * Postgres in compose.yaml does not answer. So the entry point registers the
 * one it can actually use:
 *
 *   src/worker.ts -> db-neon.ts  (Cloudflare, Neon over WebSocket)
 *   src/index.ts  -> db-node.ts  (bun run dev, compose, bun run migrate)
 *
 * Keeping `pg` out of the Worker's import graph is also what keeps it out of
 * the bundle -- the import above is type-only, so it disappears at build time.
 *
 * `pg.Pool` is the contract because Neon's Pool is a drop-in for it, which is
 * what lets Better-Auth's Kysely adapter carry on unchanged.
 */

let factory: ((env: AuthEnv) => Pool) | null = null;

export function setPoolFactory(next: (env: AuthEnv) => Pool): void {
  factory = next;
}

/** Cached per process or isolate; rebuilding would open a connection per call. */
let cached: { url: string; pool: Pool } | null = null;

export function getPool(env: AuthEnv): Pool {
  if (cached?.url === env.databaseUrl) return cached.pool;
  if (!factory) {
    throw new Error(
      "[auth-service] no Postgres driver registered -- the entry point must " +
        "call setPoolFactory (see src/worker.ts and src/index.ts)",
    );
  }

  const pool = factory(env);
  pool.on("error", (err) => {
    console.error("[auth-service] idle postgres client error:", err.message);
  });

  cached = { url: env.databaseUrl, pool };
  return pool;
}

export async function pingDatabase(env: AuthEnv): Promise<boolean> {
  try {
    await getPool(env).query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
