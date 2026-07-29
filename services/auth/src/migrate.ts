import { getMigrations } from "better-auth/db/migration";
import { auth } from "./auth.js";
import { pool } from "./db.js";

/**
 * Create/patch the Better-Auth tables in auth_domain at boot.
 *
 * This is the same code path `@better-auth/cli migrate` drives, called
 * in-process instead. Doing it here rather than shelling out to `bun x
 * @better-auth/cli` means the container needs no network at runtime and cannot
 * drift from the `better-auth` version actually installed.
 *
 * Safe to run on every boot: the migrator diffs against the live schema and
 * emits nothing when the tables already match.
 */
export async function runAuthMigrations(): Promise<void> {
  // scripts/init-schemas.sql owns the schema itself; the migrator only creates
  // tables inside it, and needs the search_path already pointing there.
  await pool.query("SET search_path TO auth_domain, public");

  const { toBeAdded, toBeCreated, runMigrations } = await getMigrations(
    auth.options,
  );

  const created = toBeCreated.map((t: { table: string }) => t.table);
  const altered = toBeAdded.map((t: { table: string }) => t.table);

  if (created.length === 0 && altered.length === 0) {
    console.log("[auth-service] auth_domain schema is up to date");
    return;
  }

  if (created.length) {
    console.log(`[auth-service] creating tables: ${created.join(", ")}`);
  }
  if (altered.length) {
    console.log(`[auth-service] adding columns to: ${altered.join(", ")}`);
  }

  await runMigrations();
  console.log("[auth-service] auth_domain migrations applied");
}
