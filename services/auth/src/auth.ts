import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins/jwt";
import { organization } from "better-auth/plugins/organization";
import { createAccessControl } from "better-auth/plugins/access";
import { pool } from "./db.js";
import { BASE_PATH, env, JWT_TTL_SECONDS } from "./env.js";

// -----------------------------------------------------------------------------
// RBAC -- resources and actions for the B2B Lead-to-Cash ERP & CRM
// -----------------------------------------------------------------------------
const statement = {
  crm: ["create", "read", "update", "delete"],
  inventory: ["create", "read", "update", "delete"],
  finance: ["create", "read", "update", "delete"],
  document: ["create", "read", "update", "delete"],
} as const;

export const ac = createAccessControl(statement);

export const adminRole = ac.newRole({
  crm: ["create", "read", "update", "delete"],
  inventory: ["create", "read", "update", "delete"],
  finance: ["create", "read", "update", "delete"],
  document: ["create", "read", "update", "delete"],
});

export const accountantRole = ac.newRole({
  crm: ["read"],
  inventory: ["read"],
  finance: ["create", "read", "update", "delete"],
  document: ["read"],
});

export const salesRepRole = ac.newRole({
  crm: ["create", "read", "update", "delete"],
  inventory: ["read"],
  finance: ["read"],
  document: ["read"],
});

export const inventoryManagerRole = ac.newRole({
  crm: ["read"],
  inventory: ["create", "read", "update", "delete"],
  finance: ["read"],
  document: ["read"],
});

export const memberRole = ac.newRole({
  crm: ["read"],
  inventory: ["read"],
  finance: ["read"],
  document: ["read"],
});

export const ORG_ROLES = {
  admin: adminRole,
  accountant: accountantRole,
  sales_rep: salesRepRole,
  inventory_manager: inventoryManagerRole,
  member: memberRole,
} as const;

export type OrgRole = keyof typeof ORG_ROLES;

// -----------------------------------------------------------------------------
// Auth
// -----------------------------------------------------------------------------
export const auth = betterAuth({
  database: pool,
  secret: env.authSecret,
  baseURL: env.baseUrl,
  basePath: BASE_PATH,
  trustedOrigins: env.trustedOrigins,

  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60,
    },
  },

  advanced: {
    // Both SPAs live on sibling subdomains of kabbo.localhost and talk to
    // api.kabbo.localhost, so the session cookie has to be set on the parent.
    crossSubDomainCookies: {
      enabled: true,
      domain: env.cookieDomain,
    },
    defaultCookieAttributes: {
      httpOnly: true,
      secure: false, // plain HTTP for local development
      sameSite: "lax",
    },
  },

  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    minPasswordLength: 8,
  },

  plugins: [
    jwt({
      jwks: {
        keyPairConfig: { alg: "ES256" },
        rotationInterval: 60 * 60 * 24 * 30,
        gracePeriod: 60 * 60 * 24 * 30,
      },
      jwt: {
        issuer: env.jwtIssuer,
        audience: env.jwtAudience,
        expirationTime: `${JWT_TTL_SECONDS}s`,
        definePayload: (data) => buildJwtPayload(data),
      },
    }),

    organization({
      ac,
      roles: ORG_ROLES,
      creatorRole: "admin",
      // No SMTP in this stack, so invitations are created in the database and
      // surfaced in Settings -> Members; the details are logged for local use.
      async sendInvitationEmail(data) {
        console.log(
          `[auth-service] invitation ${data.id} for ${data.email} ` +
            `to org ${data.organization.name} (role: ${data.role})`,
        );
      },
    }),
  ],
});

// -----------------------------------------------------------------------------
// JWT payload
// -----------------------------------------------------------------------------

/**
 * Claims consumed by proxy/dynamic.yml -> jwt-auth-gateway.headerMap.
 *
 * `org_role` cannot come from the session: Better-Auth's organization plugin
 * only adds `activeOrganizationId` to it. The role lives on the `member` row,
 * so it is read back through the plugin's own adapter -- which keeps us out of
 * the business of guessing Better-Auth's column naming.
 */
async function buildJwtPayload({ user, session }: JwtPayloadInput) {
  // activeOrganizationId is contributed by the organization plugin, so it is
  // not on Better-Auth's base session type.
  const orgId =
    (session as { activeOrganizationId?: string | null } | undefined)
      ?.activeOrganizationId ?? null;

  return {
    sub: user.id,
    email: user.email,
    name: user.name ?? null,
    org_id: orgId,
    org_role: orgId ? await lookupMemberRole(user.id, orgId) : null,
  };
}

async function lookupMemberRole(
  userId: string,
  organizationId: string,
): Promise<OrgRole> {
  try {
    const ctx = await auth.$context;
    const member = await ctx.adapter.findOne<{ role?: string }>({
      model: "member",
      where: [
        { field: "userId", value: userId },
        { field: "organizationId", value: organizationId },
      ],
    });

    const role = member?.role;
    if (role && role in ORG_ROLES) {
      return role as OrgRole;
    }
  } catch (err) {
    console.error(
      "[auth-service] could not resolve member role, defaulting to `member`:",
      err instanceof Error ? err.message : err,
    );
  }

  // Least privilege on any doubt.
  return "member";
}

interface JwtPayloadInput {
  user: { id: string; email: string; name?: string | null };
  session?: Record<string, unknown> | null;
}

export type Session = typeof auth.$Infer.Session;
