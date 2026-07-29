import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { env } from "./env.js";
import { pingDatabase } from "./db.js";
import { migrate } from "./migrate.js";
import { closeEvents, pingRedis } from "./events.js";
import { requireTenant, type Vars } from "./lib.js";
import { routes } from "./routes.js";

const app = new Hono<{ Variables: Vars }>();

// Outside the tenant gate on purpose: a health probe has no organization, and
// the old global middleware would have 401'd compose's healthcheck.
app.get("/healthz", async (c) => {
  const [database, redis] = await Promise.all([pingDatabase(), pingRedis()]);
  const ok = database && redis;
  return c.json({ service: "crm-service", database, redis }, ok ? 200 : 503);
});

const api = new Hono<{ Variables: Vars }>();
api.use("*", requireTenant);
api.route("/", routes);

app.route("/api/v1/crm", api);

app.notFound((c) => c.json({ error: "not found", code: "NOT_FOUND" }, 404));

app.onError((err, c) => {
  console.error("[crm-service]", err);
  const code = (err as { code?: string }).code;
  // Unique violation -- e.g. two quotes racing for the same number.
  if (code === "23505") {
    return c.json({ error: "duplicate record", code: "CONFLICT" }, 409);
  }
  // Foreign key violation -- e.g. a contact pointing at a missing account.
  if (code === "23503") {
    return c.json({ error: "referenced record does not exist", code: "BAD_REQUEST" }, 400);
  }
  return c.json({ error: "internal error", code: "INTERNAL" }, 500);
});

await migrate();

const server = serve({ fetch: app.fetch, port: env.port }, (info) =>
  console.log(`[crm-service] listening on :${info.port}`),
);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, async () => {
    server.close();
    await closeEvents();
    process.exit(0);
  });
}
