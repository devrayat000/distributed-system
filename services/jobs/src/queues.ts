import { Queue } from "bullmq";
import { connection } from "./redis.js";

/**
 * Every long-running job in the system, and who drains it.
 *
 * This replaces the old asynq (Go) / arq (Python) pair, which used
 * incompatible wire formats -- finance wrote jobs no worker could ever read.
 *
 * The default "bull" key prefix is kept deliberately: the Python worker in
 * services/document uses the same default, and a mismatched prefix would leave
 * each side draining a queue the other never writes to.
 */
export const QUEUES = {
  /** document-worker (Python BullMQ): renders branded invoice/quote PDFs. */
  PDF_GENERATE: "pdf-generate",
  /** document-worker (Python BullMQ): AR aging and pipeline reports. */
  REPORT_BUILD: "report-build",
  /** this service: writes the notification outbox. */
  NOTIFICATION_SEND: "notification-send",
  /** document-worker (Python BullMQ): drops documents past retention. */
  DOCUMENT_GC: "document-gc",
  /** this service: repeatable housekeeping. */
  MAINTENANCE: "maintenance",
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export const ALL_QUEUES = Object.values(QUEUES) as QueueName[];

const registry = new Map<QueueName, Queue>();

export function queue(name: QueueName): Queue {
  let q = registry.get(name);
  if (!q) {
    q = new Queue(name, {
      connection: connection(),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 2_000 },
        removeOnComplete: { age: 86_400, count: 200 },
        removeOnFail: { age: 604_800, count: 500 },
      },
    });
    registry.set(name, q);
  }
  return q;
}

export async function enqueue(
  name: QueueName,
  data: Record<string, unknown>,
  opts: { jobId?: string; delayMs?: number } = {},
) {
  const job = await queue(name).add(name, data, {
    jobId: opts.jobId,
    delay: opts.delayMs,
  });
  console.log(`[jobs-service] enqueued ${name}#${job.id}`);
  return String(job.id);
}

export async function closeQueues() {
  await Promise.allSettled([...registry.values()].map((q) => q.close()));
}
