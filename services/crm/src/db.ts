import pkg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { env } from "./env.js";
import * as schema from "./schema.js";

const { Pool } = pkg;

export const pool = new Pool({
  connectionString: env.databaseUrl,
  options: "-c search_path=crm_domain,public",
  max: 10,
  idleTimeoutMillis: 30_000,
});

pool.on("error", (err) => console.error("[crm-service] pg error:", err.message));

export const db = drizzle(pool, { schema });

export async function pingDatabase() {
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
