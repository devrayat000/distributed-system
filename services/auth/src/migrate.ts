import { getMigrations } from "better-auth/db/migration";
import { getAuth } from "./auth.js";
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
  // migrations run against the wrong search_path, every Better-Auth table lands
  // in `public` and the running service -- which does connect as auth_service --
  // will not find any of them. Cheaper to refuse than to debug.
  //
  // Note that a search_path naming a schema that does not exist is not an
  // error in Postgres: it silently falls through to the next entry. So
  // "current_schema() is public" has two very different causes, and the
  // difference is worth reporting rather than making the reader guess.
  const { rows } = await pool.query<{
    schema: string | null;
    user: string;
    has_schema: boolean;
    search_path: string;
  }>(
    `SELECT current_schema()  AS schema,
            current_user      AS user,
            current_setting('search_path') AS search_path,
            EXISTS (SELECT 1 FROM information_schema.schemata
                     WHERE schema_name = 'auth_domain') AS has_schema`,
  );

  const state = rows[0];
  if (state?.schema !== "auth_domain") {
    const detail = !state?.has_schema
      ? `the auth_domain schema does not exist in this database -- run ` +
        `scripts/init-schemas.sql against it first (it creates the six schemas ` +
        `and the six service roles, including auth_service and its search_path)`
      : `auth_domain exists, but this connection does not resolve to it. ` +
        `Connect as the auth_service role rather than "${state.user}"; ` +
        `scripts/init-schemas.sql sets that role's default search_path. If you ` +
        `are already auth_service, you are probably on Neon's pooled endpoint ` +
        `("-pooler" in the host) -- use the direct endpoint to migrate.`;

    throw new Error(
      `[auth-service] refusing to migrate.\n` +
        `  current_user   ${state?.user}\n` +
        `  current_schema ${state?.schema}\n` +
        `  search_path    ${state?.search_path}\n` +
        `  auth_domain    ${state?.has_schema ? "exists" : "MISSING"}\n` +
        `  ${detail}`,
    );
  }

  const { toBeAdded, toBeCreated, runMigrations } = await getMigrations(
    getAuth(env).options,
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
