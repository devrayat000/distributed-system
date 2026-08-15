// Registers the Neon driver. Must come before anything touches the pool, and
// keeps `pg` out of the Worker's import graph -- and therefore out of the bundle.
import "./db-neon.js";
import app from "./app.js";

/**
 * Cloudflare entry point.
 *
 * There is no listen, no migration, and no startup work of any kind -- a Worker
 * has nowhere to put it. Schema changes go through `bun run migrate` before the
 * deploy; see src/migrate.ts.
 *
 * This Worker has no `routes` in wrangler.toml on purpose. The gateway reaches
 * it over a service binding, so auth-service is not addressable from the public
 * internet at all -- closer to the compose topology, where it sat behind
 * Traefik on an internal network, than the Render deployment ever was.
 */
export default app;
