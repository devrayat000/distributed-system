import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  schemaFilter: ["auth_domain"],
  dbCredentials: {
    url: process.env.DATABASE_URL || "postgres://postgres:postgrespassword@localhost:5432/erp_crm_db",
  },
});
