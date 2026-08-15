import { serve } from "@hono/node-server";
// Registers the `pg` driver, which is the one that can talk to the plain
// Postgres in compose.yaml.
import "./db-node.js";
import app from "./app.js";
import { readEnv } from "./env.js";
import { runAuthMigrations } from "./migrate.js";

/**
 * Node entry point, for `bun run dev` and the compose stack.
 *
 * Kept so local development does not have to go through `wrangler dev` and a
 * remote database. Production is src/worker.ts.
 */

const env = readEnv(process.env);

// Locally this stays at boot, where it has always been: there is a startup
// phase here, and `bun run dev` against a fresh database should just work.
await runAuthMigrations(env);

serve(
  {
    // node-server passes its own bindings as the second argument, so
    // process.env is threaded through explicitly to match what the Worker sees.
    fetch: (request: Request) => app.fetch(request, process.env),
    port: env.port,
  },
  (info) => {
    console.log(`[auth-service] listening on :${info.port}`);
    console.log(`[auth-service] issuer   ${env.jwtIssuer}`);
    console.log(`[auth-service] audience ${env.jwtAudience}`);
    console.log(`[auth-service] jwks     ${env.jwtIssuer}/.well-known/jwks.json`);
  },
);
