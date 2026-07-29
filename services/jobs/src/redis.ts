import { Redis } from "ioredis";
import { env } from "./env.js";

/**
 * BullMQ blocks on BRPOPLPUSH for its whole poll interval, so ioredis must not
 * time a command out from under it. `maxRetriesPerRequest: null` is a hard
 * requirement of the library, not a tuning choice -- BullMQ throws without it.
 */
export function connection() {
  return new Redis(env.redisUrl, { maxRetriesPerRequest: null });
}

export const redis = new Redis(env.redisUrl);

export async function pingRedis() {
  try {
    return (await redis.ping()) === "PONG";
  } catch {
    return false;
  }
}
