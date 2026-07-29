import pkg from "pg";
import { env } from "./env.js";

const { Pool } = pkg;

export const pool = new Pool({
  connectionString: env.databaseUrl,
  options: "-c search_path=jobs_domain,public",
});

pool.on("error", (err) => console.error("[jobs-service] pg error:", err.message));

/**
 * There is no SMTP service in this stack, so "sending" a notification means
 * committing a durable, tenant-scoped row here. Swapping in a real transport
 * later is a change to the worker, not to this table.
 */
export async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS jobs_domain.notifications (
      id              VARCHAR(255) PRIMARY KEY,
      organization_id VARCHAR(255) NOT NULL,
      channel         VARCHAR(32)  NOT NULL DEFAULT 'in_app',
      recipient       VARCHAR(255) NOT NULL,
      subject         VARCHAR(500) NOT NULL,
      body            TEXT         NOT NULL,
      related_type    VARCHAR(64),
      related_id      VARCHAR(255),
      read_at         TIMESTAMPTZ,
      created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_org
      ON jobs_domain.notifications (organization_id, created_at DESC);
  `);
  console.log("[jobs-service] jobs_domain schema ready");
}

export async function insertNotification(n: {
  organizationId: string;
  channel: string;
  recipient: string;
  subject: string;
  body: string;
  relatedType?: string | null;
  relatedId?: string | null;
}) {
  const id = `ntf_${crypto.randomUUID()}`;
  await pool.query(
    `INSERT INTO jobs_domain.notifications
       (id, organization_id, channel, recipient, subject, body, related_type, related_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      id,
      n.organizationId,
      n.channel,
      n.recipient,
      n.subject,
      n.body,
      n.relatedType ?? null,
      n.relatedId ?? null,
    ],
  );
  return id;
}

export async function listNotifications(organizationId: string, limit = 50) {
  const { rows } = await pool.query(
    `SELECT * FROM jobs_domain.notifications
      WHERE organization_id = $1
      ORDER BY created_at DESC
      LIMIT $2`,
    [organizationId, Math.min(limit, 200)],
  );
  return rows;
}

export async function markNotificationRead(organizationId: string, id: string) {
  const { rows } = await pool.query(
    `UPDATE jobs_domain.notifications
        SET read_at = now()
      WHERE id = $1 AND organization_id = $2
      RETURNING *`,
    [id, organizationId],
  );
  return rows[0] ?? null;
}

export async function pingDatabase() {
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
