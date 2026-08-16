import { Pool } from "pg";
import { setPoolFactory } from "./db.js";
import type { AuthEnv } from "./env.js";

/**
 * Plain `pg`, for `bun run dev`, compose, and `bun run migrate`.
 *
 * Importing this module registers the driver.
 */
setPoolFactory(
  (env: AuthEnv) =>
    new Pool({
      connectionString: env.databaseUrl,
      // Better-Auth is the one service that cannot name its own schema -- it
      // generates table names through the Kysely adapter and exposes no schema
      // option -- so unqualified names resolve through search_path instead.
      options: "-c search_path=auth_domain,public",
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    }),
);
