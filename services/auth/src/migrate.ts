import { getMigrations } from "better-auth/db/migration";
import { createAuth } from "./auth.js";
import { getPool } from "./db.js";
import type { AuthEnv } from "./env.js";

/**
 * Create/patch the Better-Auth tables in auth_domain.
 *
 * This used to run at boot, inside the container, before the port opened --
 * the property the README describes as "each service applies its own DDL at
 * boot, so there is no separate migration step". A Worker has no boot phase,
 * so for this service that property is gone: it is now a deploy step, run by
 * `bun run migrate` from a machine that can reach the database.
 *
 * It is still the same code path `@better-auth/cli migrate` drives, called
 * in-process, so it cannot drift from the `better-auth` version installed here.
 *
 * Safe to run repeatedly: the migrator diffs against the live schema and emits
 * nothing when the tables already match.
 */
export async function runAuthMigrations(env: AuthEnv): Promise<void> {
  const pool = getPool(env);

  // scripts/init-schemas.sql pins `search_path` on the auth_service role, and
  // that is now the only thing putting these tables in the right schema. If
  // migrations are run as a superuser instead, every Better-Auth table lands in
  // `public` and the running service -- which does connect as auth_service --
  // will not find any of them. Cheaper to refuse than to debug.
  const { rows } = await pool.query<{ schema: string }>("SELECT current_schema() AS schema");
  const schema = rows[0]?.schema;
  if (schema !== "auth_domain") {
    throw new Error(
      `[auth-service] refusing to migrate: current_schema() is "${schema}", ` +
        `expected "auth_domain". Connect as the auth_service role, whose ` +
        `search_path is set by scripts/init-schemas.sql.`,
    );
  }

  const { toBeAdded, toBeCreated, runMigrations } = await getMigrations(
    createAuth(env).options,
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
