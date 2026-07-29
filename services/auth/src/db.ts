import pkg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema.js";

const { Pool } = pkg;

const connectionString = process.env.DATABASE_URL || "postgres://postgres:postgrespassword@localhost:5432/erp_crm_db";

export const pool = new Pool({
  connectionString,
  options: "-c search_path=auth_domain,public",
});

export const db = drizzle(pool, { schema });
