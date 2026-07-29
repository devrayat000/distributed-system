import { Redis } from "ioredis";
import { Queue } from "bullmq";
import { env } from "./env.js";

/**
 * Two mechanisms, split by what they are for.
 *
 *   Events (Redis Streams) -- facts that already happened, fanned out to any
 *   number of consumer groups. Go and Python can both read a stream, so this
 *   is how the polyglot services hear about a deal closing.
 *
 *   Jobs (BullMQ) -- long-running work with one owner, retries and backoff.
 *   This service is Node, so it talks to BullMQ directly; the Go services go
 *   through jobs-service's internal enqueue endpoint instead.
 */

export const EVENT_STREAM = "erp:events";

const redis = new Redis(env.redisUrl);
redis.on("error", (err) => console.error("[crm-service] redis:", err.message));

// The default "bull" prefix is shared with the Python document worker; a
// mismatch would leave each side draining a queue the other never writes to.
const pdfQueue = new Queue("pdf:generate", {
  connection: new Redis(env.redisUrl, { maxRetriesPerRequest: null }),
});
const notifyQueue = new Queue("notification:send", {
  connection: new Redis(env.redisUrl, { maxRetriesPerRequest: null }),
});

/** Stream entries are flat field/value pairs, so every value is a string. */
export async function publish(
  eventType: string,
  organizationId: string,
  fields: Record<string, string | number> = {},
) {
  const args: string[] = ["eventType", eventType, "organizationId", organizationId];
  for (const [k, v] of Object.entries(fields)) args.push(k, String(v));

  try {
    await redis.xadd(EVENT_STREAM, "*", ...args);
    console.log(`[crm-service] published ${eventType}`);
  } catch (err) {
    // A dropped event must not fail the write the user just made.
    console.error(`[crm-service] failed to publish ${eventType}:`, err);
  }
}

export async function queuePdf(data: {
  organizationId: string;
  documentType: "quote";
  entityId: string;
  entityNumber: string;
  amount: number;
}) {
  try {
    await pdfQueue.add("pdf:generate", data);
    console.log(`[crm-service] queued pdf for ${data.entityNumber}`);
  } catch (err) {
    console.error("[crm-service] failed to queue pdf:", err);
  }
}

export async function queueNotification(data: {
  organizationId: string;
  channel: "in_app" | "email";
  recipient: string;
  subject: string;
  body: string;
  relatedType?: string;
  relatedId?: string;
}) {
  try {
    await notifyQueue.add("notification:send", data);
  } catch (err) {
    console.error("[crm-service] failed to queue notification:", err);
  }
}

export async function pingRedis() {
  try {
    return (await redis.ping()) === "PONG";
  } catch {
    return false;
  }
}

export async function closeEvents() {
  await Promise.allSettled([pdfQueue.close(), notifyQueue.close(), redis.quit()]);
}
