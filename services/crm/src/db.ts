import pkg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema.js";

const { Pool } = pkg;

const connectionString = process.env.DATABASE_URL || "postgres://postgres:postgrespassword@localhost:5432/erp_crm_db";

export const pool = new Pool({
  connectionString,
  options: "-c search_path=crm_domain,public",
});

export const db = drizzle(pool, { schema });

export async function ensureCrmSchema() {
  const client = await pool.connect();
  try {
    await client.query("CREATE SCHEMA IF NOT EXISTS crm_domain;");
    await client.query("SET search_path TO crm_domain, public;");
    console.log("[crm-service] Ensured 'crm_domain' schema exists for Drizzle ORM.");
  } catch (err) {
    console.error("[crm-service] Error ensuring 'crm_domain' schema:", err);
  } finally {
    client.release();
  }
}
