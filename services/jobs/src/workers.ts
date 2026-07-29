import { Worker, type Job } from "bullmq";
import { env } from "./env.js";
import { connection } from "./redis.js";
import { insertNotification } from "./db.js";
import { QUEUES, enqueue, queue } from "./queues.js";

const workers: Worker[] = [];

/** notification:send -- one row in the outbox, one line in the log. */
async function sendNotification(job: Job) {
  const d = job.data as {
    organizationId: string;
    channel?: string;
    recipient: string;
    subject: string;
    body: string;
    relatedType?: string;
    relatedId?: string;
  };

  const id = await insertNotification({
    organizationId: d.organizationId,
    channel: d.channel ?? "in_app",
    recipient: d.recipient,
    subject: d.subject,
    body: d.body,
    relatedType: d.relatedType,
    relatedId: d.relatedId,
  });

  console.log(`[jobs-service] notification -> ${d.recipient}: ${d.subject}`);
  return { notificationId: id };
}

/** maintenance -- fired by the schedulers registered below. */
async function runMaintenance(job: Job) {
  const task = (job.data as { task?: string }).task;

  switch (task) {
    case "ar_aging":
      // The report worker is the Python side; this just asks for the work.
      await enqueue(QUEUES.REPORT_BUILD, { reportType: "ar_aging" });
      return { queued: "ar_aging" };

    case "document_gc":
      // Retention is enforced by whoever owns the bucket, which is the
      // document service.
      await enqueue(QUEUES.DOCUMENT_GC, {});
      return { queued: "document_gc" };

    default:
      throw new Error(`unknown maintenance task: ${task}`);
  }
}

/**
 * upsertJobScheduler is idempotent and keyed on the id, so restarting this
 * service does not stack duplicate schedules.
 */
export async function registerSchedules() {
  await queue(QUEUES.MAINTENANCE).upsertJobScheduler(
    "nightly-ar-aging",
    { pattern: "0 2 * * *" },
    { name: QUEUES.MAINTENANCE, data: { task: "ar_aging" } },
  );
  await queue(QUEUES.MAINTENANCE).upsertJobScheduler(
    "weekly-document-gc",
    { pattern: "30 3 * * 0" },
    { name: QUEUES.MAINTENANCE, data: { task: "document_gc" } },
  );
  console.log("[jobs-service] scheduled nightly-ar-aging and weekly-document-gc");
}

export function startWorkers() {
  const handlers: Record<string, (job: Job) => Promise<unknown>> = {
    [QUEUES.NOTIFICATION_SEND]: sendNotification,
    [QUEUES.MAINTENANCE]: runMaintenance,
  };

  for (const [name, handler] of Object.entries(handlers)) {
    const worker = new Worker(name, handler, {
      connection: connection(),
      concurrency: env.concurrency,
    });
    worker.on("failed", (job, err) =>
      console.error(`[jobs-service] ${name}#${job?.id} failed:`, err.message),
    );
    workers.push(worker);
    console.log(`[jobs-service] worker listening on ${name}`);
  }
}

export async function stopWorkers() {
  await Promise.allSettled(workers.map((w) => w.close()));
}
