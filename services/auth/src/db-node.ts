import { Pool } from "pg";
import { setPoolFactory, type PoolLike } from "./db.js";
import type { AuthEnv } from "./env.js";

/**
 * Plain `pg`, for `bun run dev`, compose, and `bun run migrate`.
 *
 * Unchanged from the original service, including the client-side `search_path`
 * belt to the role grant's braces -- it keeps a superuser connection during
 * local development behaving like the container does.
 *
 * Importing this module registers the driver.
 */
setPoolFactory(
  (env: AuthEnv) =>
    new Pool({
      connectionString: env.databaseUrl,
      options: "-c search_path=auth_domain,public",
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    }) as unknown as PoolLike,
);
