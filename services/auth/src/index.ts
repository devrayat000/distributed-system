import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { auth } from "./auth.js";
import { ensureAuthSchema } from "./db.js";

const app = new Hono();

// Serve public JWKS key endpoint at standard root path
app.get("/.well-known/jwks.json", (c) => {
  return auth.handler(c.req.raw);
});

// Better-Auth handlers under /api/v1/auth
app.on(["POST", "GET"], "/api/v1/auth/*", (c) => {
  return auth.handler(c.req.raw);
});

const port = Number(process.env.PORT) || 3000;

async function start() {
  await ensureAuthSchema();

  serve(
    {
      fetch: app.fetch,
      port,
    },
    (info) => {
      console.log(`Auth Service running on http://localhost:${info.port}`);
    }
  );
}

start().catch(console.error);
