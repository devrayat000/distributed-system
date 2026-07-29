import Redis from "ioredis";

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";
export const redis = new Redis(redisUrl);

export async function publishDealClosedWon(event: {
  dealId: string;
  organizationId: string;
  amount: number;
  title: string;
}) {
  try {
    const streamName = "crm:events";
    await redis.xadd(
      streamName,
      "*",
      "eventType",
      "deal.closed_won",
      "dealId",
      event.dealId,
      "organizationId",
      event.organizationId,
      "amount",
      String(event.amount),
      "title",
      event.title
    );
    console.log(`[crm-service] Published deal.closed_won event for deal ${event.dealId}`);
  } catch (err) {
    console.error("[crm-service] Error publishing deal.closed_won event:", err);
  }
}
