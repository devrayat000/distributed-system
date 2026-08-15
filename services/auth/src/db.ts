import type { AuthEnv } from "./env.js";

/**
 * Postgres, with the driver chosen by whoever is starting the service.
 *
 * The two runtimes cannot share one driver. `pg` opens a TCP socket, which a
 * Worker cannot do. Neon's driver speaks its own WebSocket protocol, which the
 * plain Postgres in compose.yaml does not answer. Hardcoding either one breaks
 * the other, so the entry point registers the driver it can actually use:
 *
 *   src/worker.ts -> db-neon.ts  (Cloudflare, Neon over WebSocket)
 *   src/index.ts  -> db-node.ts  (bun run dev, compose, `bun run migrate`)
 *
 * Keeping `pg` out of the Worker's import graph is also what keeps it out of
 * the bundle.
 */

/**
 * The slice of `pg.Pool` this service and Better-Auth's Kysely adapter use.
 * Neon's `Pool` is API-compatible with it, which is what lets Better-Auth carry
 * on unchanged -- same tables, same rows, no Drizzle schema.
 */
export interface PoolLike {
  query<R = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: R[] }>;
  on(event: "error", listener: (err: Error) => void): unknown;
  end(): Promise<void>;
}

export type PoolFactory = (env: AuthEnv) => PoolLike;

let factory: PoolFactory | null = null;

export function setPoolFactory(next: PoolFactory): void {
  factory = next;
}

/**
 * Cached for the life of the process or isolate. Rebuilding per request would
 * open a new connection every time -- slow, and a fast route to Neon's
 * connection ceiling.
 */
let cached: { url: string; pool: PoolLike } | null = null;

export function getPool(env: AuthEnv): PoolLike {
  if (cached && cached.url === env.databaseUrl) return cached.pool;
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

/**
 * A note on `search_path`, which is what puts Better-Auth's tables in
 * auth_domain rather than public.
 *
 * The authoritative mechanism is the role default, set server-side by
 * scripts/init-schemas.sql:
 *
 *   ALTER ROLE auth_service SET search_path = auth_domain, public
 *
 * db-node.ts additionally passes `options: "-c search_path=..."`, as before.
 * db-neon.ts does not, deliberately: that is a connection *startup* parameter
 * and it does not reliably survive Neon's pooled endpoint, so relying on it
 * would mean tables landing in `public` on some connections and not others.
 *
 * Consequence worth knowing: connect as `auth_service`, never as a superuser.
 */
export async function pingDatabase(env: AuthEnv): Promise<boolean> {
  try {
    await getPool(env).query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
