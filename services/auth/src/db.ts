import { Pool } from "pg";
import { env } from "./env.js";

/**
 * Better-Auth drives this pool through its Kysely adapter.
 *
 * search_path is pinned to auth_domain so every table Better-Auth creates and
 * queries lands in this service's own schema. The auth_service role also has
 * its search_path set server-side by scripts/init-schemas.sql -- this is the
 * belt to that role grant's braces, and keeps `bun run dev` against a
 * superuser connection behaving identically to the container.
 */
export const pool = new Pool({
  connectionString: env.databaseUrl,
  options: "-c search_path=auth_domain,public",
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on("error", (err) => {
  console.error("[auth-service] idle postgres client error:", err.message);
});

export async function pingDatabase(): Promise<boolean> {
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
