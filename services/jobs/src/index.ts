import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { env } from "./env.js";
import {
  listNotifications,
  markNotificationRead,
  migrate,
  pingDatabase,
} from "./db.js";
import { pingRedis } from "./redis.js";
import { ALL_QUEUES, QUEUES, closeQueues, enqueue, queue } from "./queues.js";
import { registerSchedules, startWorkers, stopWorkers } from "./workers.js";

const app = new Hono<{ Variables: { organizationId: string } }>();

app.get("/healthz", async (c) => {
  const [database, redis] = await Promise.all([pingDatabase(), pingRedis()]);
  const ok = database && redis;
  return c.json({ service: "jobs-service", database, redis }, ok ? 200 : 503);
});

// -----------------------------------------------------------------------------
// /internal -- how the Go services reach BullMQ. Never routed through Traefik.
// -----------------------------------------------------------------------------
app.post("/internal/queues/:queue/jobs", async (c) => {
  if (c.req.header("X-Internal-Token") !== env.internalToken) {
    return c.json({ error: "forbidden" }, 403);
  }

  const name = c.req.param("queue");
  if (!ALL_QUEUES.includes(name as never)) {
    return c.json({ error: `unknown queue: ${name}` }, 400);
  }

  const body = (await c.req.json().catch(() => null)) as {
    payload?: Record<string, unknown>;
    jobId?: string;
    delayMs?: number;
  } | null;

  if (!body?.payload) return c.json({ error: "payload is required" }, 400);

  const jobId = await enqueue(name as never, body.payload, {
    jobId: body.jobId,
    delayMs: body.delayMs,
  });
  return c.json({ queue: name, jobId }, 202);
});

// -----------------------------------------------------------------------------
// /api/v1/jobs -- queue visibility for the ops dashboard
// -----------------------------------------------------------------------------
const api = new Hono<{ Variables: { organizationId: string } }>();

// In normal traffic the gateway has already verified a JWT and written this
// header from the org_id claim; strip-identity-headers blanks whatever the
// client sent, so an unauthenticated request cannot arrive with it set.
api.use("*", async (c, next) => {
  const orgId = c.req.header("X-Organization-Id");
  if (!orgId) return c.json({ error: "missing X-Organization-Id" }, 401);
  c.set("organizationId", orgId);
  await next();
});

api.get("/queues", async (c) => {
  const queues = await Promise.all(
    ALL_QUEUES.map(async (name) => ({
      name,
      owner:
        name === QUEUES.PDF_GENERATE || name === QUEUES.REPORT_BUILD
          ? "document-worker (python)"
          : "jobs-service (node)",
      counts: await queue(name).getJobCounts(
        "waiting",
        "active",
        "completed",
        "failed",
        "delayed",
      ),
    })),
  );
  return c.json({ queues });
});

api.get("/runs", async (c) => {
  const orgId = c.get("organizationId");
  const runs = await Promise.all(
    ALL_QUEUES.map(async (name) => {
      const jobs = await queue(name).getJobs(
        ["active", "waiting", "delayed", "completed", "failed"],
        0,
        30,
      );
      return jobs
        // BullMQ has no notion of a tenant, so scope by payload.
        .filter((j) => j.data?.organizationId === orgId)
        .map((j) => ({
          id: j.id,
          queue: name,
          name: j.name,
          data: j.data,
          attempts: j.attemptsMade,
          progress: j.progress,
          failedReason: j.failedReason ?? null,
          finishedOn: j.finishedOn ?? null,
          processedOn: j.processedOn ?? null,
          timestamp: j.timestamp,
        }));
    }),
  );

  return c.json({
    runs: runs.flat().sort((a, b) => b.timestamp - a.timestamp).slice(0, 100),
  });
});

api.post("/queues/:queue/jobs/:jobId/retry", async (c) => {
  const name = c.req.param("queue");
  if (!ALL_QUEUES.includes(name as never)) {
    return c.json({ error: `unknown queue: ${name}` }, 400);
  }

  const job = await queue(name as never).getJob(c.req.param("jobId"));
  // A tenant must not be able to poke at another tenant's jobs.
  if (!job || job.data?.organizationId !== c.get("organizationId")) {
    return c.json({ error: "job not found" }, 404);
  }

  await job.retry();
  return c.json({ ok: true, jobId: job.id });
});

/**
 * Ask for a report.
 *
 * Rendering is slow and can fail, so this hands the work to the Python worker
 * through BullMQ rather than blocking the request on ReportLab.
 */
api.post("/reports", async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    reportType?: string;
    params?: Record<string, unknown>;
  } | null;

  const allowed = ["ar_aging", "sales_pipeline", "stock_valuation"];
  const reportType = body?.reportType ?? "";
  if (!allowed.includes(reportType)) {
    return c.json({ error: `unknown report: ${reportType}` }, 400);
  }

  const jobId = await enqueue(QUEUES.REPORT_BUILD, {
    organizationId: c.get("organizationId"),
    reportType,
    params: body?.params ?? {},
    requestedBy: c.req.header("X-User-Email") ?? undefined,
  });

  return c.json({ queued: true, jobId }, 202);
});

api.get("/notifications", async (c) =>
  c.json({
    notifications: await listNotifications(
      c.get("organizationId"),
      Number(c.req.query("limit") ?? 50),
    ),
  }),
);

api.post("/notifications/:id/read", async (c) => {
  const updated = await markNotificationRead(
    c.get("organizationId"),
    c.req.param("id"),
  );
  if (!updated) return c.json({ error: "not found" }, 404);
  return c.json({ notification: updated });
});

app.route("/api/v1/jobs", api);

app.notFound((c) => c.json({ error: "not found" }, 404));
app.onError((err, c) => {
  console.error("[jobs-service]", err);
  return c.json({ error: "internal error" }, 500);
});

// -----------------------------------------------------------------------------
await migrate();
startWorkers();
await registerSchedules();

const server = serve({ fetch: app.fetch, port: env.port }, (info) =>
  console.log(`[jobs-service] listening on :${info.port}`),
);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, async () => {
    server.close();
    // Let in-flight jobs finish before the connections go away.
    await stopWorkers();
    await closeQueues();
    process.exit(0);
  });
}
