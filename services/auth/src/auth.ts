import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins/jwt";
import { admin } from "better-auth/plugins/admin";
import { Pool } from "pg";

export const auth = betterAuth({
  plugins: [jwt(), admin()],
  database: new Pool({
    connectionString: process.env.DATABASE_URL,
  }),
  emailAndPassword: {
    enabled: true,
  },
});
