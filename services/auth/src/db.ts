import { Pool } from "pg";

const connectionString =
  process.env.DATABASE_URL ||
  "postgres://postgres:postgrespassword@localhost:5432/erp_crm_db";

export const pool = new Pool({
  connectionString,
  options: "-c search_path=auth_domain,public",
});
