import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins/jwt";
import { organization } from "better-auth/plugins/organization";
import { createAccessControl } from "better-auth/plugins/access";
import { getPool } from "./db.js";
import { BASE_PATH, JWT_TTL_SECONDS, type AuthEnv } from "./env.js";

// -----------------------------------------------------------------------------
// RBAC -- resources and actions for the B2B Lead-to-Cash ERP & CRM
// -----------------------------------------------------------------------------
const FULL = ["create", "read", "update", "delete"] as const;
const READ = ["read"] as const;

const ac = createAccessControl({
  crm: FULL,
  inventory: FULL,
  finance: FULL,
  document: FULL,
});

const ORG_ROLES = {
  admin: ac.newRole({ crm: FULL, inventory: FULL, finance: FULL, document: FULL }),
  accountant: ac.newRole({ crm: READ, inventory: READ, finance: FULL, document: READ }),
  sales_rep: ac.newRole({ crm: FULL, inventory: READ, finance: READ, document: READ }),
  inventory_manager: ac.newRole({
    crm: READ,
    inventory: FULL,
    finance: READ,
    document: READ,
  }),
  member: ac.newRole({ crm: READ, inventory: READ, finance: READ, document: READ }),
} as const;

type OrgRole = keyof typeof ORG_ROLES;

// -----------------------------------------------------------------------------
// Auth
// -----------------------------------------------------------------------------

/**
 * The slice of a Better-Auth instance `lookupMemberRole` needs.
 *
 * Naming the real instance type inside the options object would be circular --
 * `betterAuth` infers a type parameterised on that very object -- so the
 * self-reference goes through this instead.
 */
interface AuthContext {
  $context: Promise<{
    adapter: {
      findOne<T>(data: {
        model: string;
        where: { field: string; value: string }[];
      }): Promise<T | null>;
    };
  }>;
}

/**
 * Deliberately unannotated: `Auth` below is its inferred return type, so
 * spelling one out here would make the pair circular.
 */
function build(env: AuthEnv) {
  // Assigned once `instance` exists. `definePayload` only runs at request time,
  // long after that, which is what makes the self-reference safe.
  let self!: AuthContext;

  const instance = betterAuth({
    database: getPool(env),
    secret: env.authSecret,
    baseURL: env.baseUrl,
    basePath: BASE_PATH,
    trustedOrigins: env.trustedOrigins,

    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },

    advanced: {
      // Both SPAs live on sibling subdomains of the parent domain and talk to
      // the gateway on a third, so the session cookie has to be set on the
      // parent for any of it to travel.
      crossSubDomainCookies: { enabled: true, domain: env.cookieDomain },
      defaultCookieAttributes: {
        httpOnly: true,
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

export type Auth = ReturnType<typeof build>;

let cached: { key: string; auth: Auth } | null = null;

/**
 * One instance per isolate, not per request: constructing it opens a database
 * pool. Bindings are stable for an isolate's lifetime, so the cache key covers
 * only the fields that would genuinely invalidate it.
 */
export function getAuth(env: AuthEnv): Auth {
  const key = `${env.databaseUrl}|${env.baseUrl}|${env.jwtIssuer}`;
  if (cached?.key !== key) cached = { key, auth: build(env) };
  return cached.auth;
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
async function buildJwtPayload(
  auth: AuthContext,
  { user, session }: { user: { id: string; email: string; name?: string | null }; session?: Record<string, unknown> | null },
) {
  // activeOrganizationId is contributed by the organization plugin, so it is
  // not on Better-Auth's base session type.
  const orgId = (session?.activeOrganizationId as string | null | undefined) ?? null;

  return {
    sub: user.id,
    email: user.email,
    name: user.name ?? null,
    org_id: orgId,
    org_role: orgId ? await lookupMemberRole(auth, user.id, orgId) : null,
  };
}

async function lookupMemberRole(
  auth: AuthContext,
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
    if (role && role in ORG_ROLES) return role as OrgRole;
  } catch (err) {
    console.error(
      "[auth-service] could not resolve member role, defaulting to `member`:",
      err instanceof Error ? err.message : err,
    );
  }

  // Least privilege on any doubt.
  return "member";
}
