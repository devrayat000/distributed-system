import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins/jwt";
import { organization } from "better-auth/plugins/organization";
import { createAccessControl } from "better-auth/plugins/access";
import { getPool } from "./db.js";
import { BASE_PATH, JWT_TTL_SECONDS, type AuthEnv } from "./env.js";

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

/**
 * Build a Better-Auth instance for a given environment.
 *
 * This was module-scope. On Workers it cannot be: configuration arrives as a
 * per-request binding, so there is nothing to read at import time. The instance
 * is still built once per isolate (see `getAuth`), not once per request --
 * constructing it opens a database pool, and doing that on every request would
 * be ruinous.
 */
export function createAuth(env: AuthEnv) {
  // Assigned immediately below. `definePayload` only runs at request time, long
  // after that, which is what makes the self-reference safe.
  //
  // Typed as the narrow slice `lookupMemberRole` actually uses rather than as
  // the instance type: `betterAuth` infers a type parameterised on this very
  // options object, so naming that type here would be circular. `instance`
  // itself stays fully inferred, so callers keep the precise type.
  let self!: AuthContextHolder;

  const instance = betterAuth({
    database: getPool(env),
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
      // Both SPAs live on sibling subdomains of the parent domain and talk to
      // the gateway on a third, so the session cookie has to be set on the
      // parent for any of it to travel.
      crossSubDomainCookies: {
        enabled: true,
        domain: env.cookieDomain,
      },
      defaultCookieAttributes: {
        httpOnly: true,
        // Was hardcoded `false` for local plain HTTP. Deriving it from the
        // scheme means the production deploy cannot forget to flip it.
        secure: env.cookieSecure,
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
          definePayload: (data) => buildJwtPayload(self, data),
        },
      }),

      organization({
        ac,
        roles: ORG_ROLES,
        creatorRole: "admin",
        // No SMTP in this stack, so invitations are created in the database and
        // surfaced in Settings -> Members; the details are logged.
        async sendInvitationEmail(data) {
          console.log(
            `[auth-service] invitation ${data.id} for ${data.email} ` +
              `to org ${data.organization.name} (role: ${data.role})`,
          );
        },
      }),
    ],
  });

  self = instance;
  return instance;
}

export type Auth = ReturnType<typeof createAuth>;
export type Session = Auth["$Infer"]["Session"];

/**
 * One instance per isolate.
 *
 * Bindings are stable for the life of an isolate, so the environment is
 * compared by the two fields that would actually invalidate the instance.
 */
let cached: { key: string; auth: Auth } | null = null;

export function getAuth(env: AuthEnv): Auth {
  const key = `${env.databaseUrl}|${env.baseUrl}|${env.jwtIssuer}`;
  if (cached && cached.key === key) return cached.auth;

  const auth = createAuth(env);
  cached = { key, auth };
  return auth;
}

// -----------------------------------------------------------------------------
// JWT payload
// -----------------------------------------------------------------------------

/**
 * Claims consumed by the gateway's headerMap.
 *
 * `org_role` cannot come from the session: Better-Auth's organization plugin
 * only adds `activeOrganizationId` to it. The role lives on the `member` row,
 * so it is read back through the plugin's own adapter -- which keeps us out of
 * the business of guessing Better-Auth's column naming.
 */
async function buildJwtPayload(auth: AuthContextHolder, { user, session }: JwtPayloadInput) {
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
    org_role: orgId ? await lookupMemberRole(auth, user.id, orgId) : null,
  };
}

/**
 * The slice of a Better-Auth instance this file needs in order to read a
 * member's role back through the plugin's own adapter.
 */
interface AuthContextHolder {
  $context: Promise<{
    adapter: {
      findOne<T>(data: {
        model: string;
        where: { field: string; value: string }[];
      }): Promise<T | null>;
    };
  }>;
}

async function lookupMemberRole(
  auth: AuthContextHolder,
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
