import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { jwt } from "better-auth/plugins/jwt";
import { admin } from "better-auth/plugins/admin";
import { organization } from "better-auth/plugins/organization";
import { db, pool } from "./db.js";

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
  }),
  plugins: [
    jwt({
      jwks: {
        keyPairConfig: {
          alg: "RS256",
        },
      },
    }),
    admin(),
    organization({
      roles: {
        admin: { permissions: ["*"] },
        accountant: { permissions: ["finance:read", "finance:write"] },
        sales_rep: { permissions: ["crm:read", "crm:write"] },
        inventory_manager: { permissions: ["inventory:read", "inventory:write"] },
      },
    }),
  ],
  emailAndPassword: {
    enabled: true,
  },
});
