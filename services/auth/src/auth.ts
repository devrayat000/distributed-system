import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins/jwt";
import { organization } from "better-auth/plugins/organization";
import { createAccessControl } from "better-auth/plugins/access";
import { pool } from "./db.js";
import { admin } from "better-auth/plugins";

// Define resources and actions for B2B Lead-to-Cash ERP & CRM
const statement = {
  crm: ["create", "read", "update", "delete"],
  inventory: ["create", "read", "update", "delete"],
  finance: ["create", "read", "update", "delete"],
  document: ["create", "read", "update", "delete"],
} as const;

export const ac = createAccessControl(statement);

// Define organization roles using Better Auth access control statement
export const adminRole = ac.newRole({
  crm: ["create", "read", "update", "delete"],
  inventory: ["create", "read", "update", "delete"],
  finance: ["create", "read", "update", "delete"],
  document: ["create", "read", "update", "delete"],
});

export const accountantRole = ac.newRole({
  finance: ["create", "read", "update", "delete"],
  document: ["read"],
});

export const salesRepRole = ac.newRole({
  crm: ["create", "read", "update", "delete"],
});

export const inventoryManagerRole = ac.newRole({
  inventory: ["create", "read", "update", "delete"],
});

export const memberRole = ac.newRole({
  crm: ["read"],
  inventory: ["read"],
  finance: ["read"],
  document: ["read"],
});

export const auth = betterAuth({
  database: pool,
  baseURL: process.env.BETTER_AUTH_URL || "http://api.kabbo.localhost",
  basePath: "/api/v1/auth",
  trustedOrigins: [
    "http://kabbo.localhost",
    "http://api.kabbo.localhost",
    "http://portal.kabbo.localhost",
    "http://localhost:8080",
  ],

  session: {
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60, // 5 minutes cache to reduce DB reads
    },
  },

  advanced: {
    crossSubDomainCookies: {
      enabled: true,
      domain: "kabbo.localhost",
    },
    defaultCookieAttributes: {
      httpOnly: true,
      secure: false, // HTTP for local development
      sameSite: "lax",
    },
  },

  plugins: [
    jwt({
      jwks: {
        keyPairConfig: { alg: "ES256" },
        rotationInterval: 60 * 60 * 24 * 30, // 30 days
        gracePeriod: 60 * 60 * 24 * 30, // 30 days
      },
      jwt: {
        expirationTime: "10m",
        audience: "api.kabbo.localhost",
        definePayload: ({ user, session }) => ({
          sub: user.id,
          email: user.email,
          org_id: session?.activeOrganizationId || null,
          org_role: session?.activeOrganizationRole || user.role || "member",
        }),
      },
    }),
    // admin(),
    organization({
      ac,
      roles: {
        admin: adminRole,
        accountant: accountantRole,
        sales_rep: salesRepRole,
        inventory_manager: inventoryManagerRole,
        member: memberRole,
      },
    }),
  ],

  emailAndPassword: {
    enabled: true,
  },
});

type DDD = typeof auth.$Infer.Session;
