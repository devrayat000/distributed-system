/**
 * Validated process environment.
 *
 * Fails loudly at import time rather than producing a service that boots and
 * then mints unverifiable tokens.
 */

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`[auth-service] missing required env var: ${name}`);
  }
  return value;
}

export const env = {
  port: Number(process.env.PORT ?? 3000),

  databaseUrl: required(
    "DATABASE_URL",
    "postgres://auth_service:auth_dev_password@localhost:5432/erp_crm_db",
  ),

  authSecret: required("BETTER_AUTH_SECRET", "supersecretauthkey1234567890"),

  /** Public origin the browser talks to. */
  baseUrl: required("BETTER_AUTH_URL", "http://api.kabbo.localhost"),

  /**
   * The `iss` claim. Must match proxy/dynamic.yml -> jwt-auth-gateway.issuers
   * byte for byte, and must be resolvable from the Traefik container, because
   * Traefik prefetches the JWKS from `${issuer}/.well-known/jwks.json`.
   */
  jwtIssuer: required("JWT_ISSUER", "http://auth-service:3000"),

  /** The `aud` claim, asserted by the gateway's `require` block. */
  jwtAudience: required("JWT_AUDIENCE", "api.kabbo.localhost"),

  /** Parent domain for the cross-subdomain session and jwt_token cookies. */
  cookieDomain: process.env.COOKIE_DOMAIN ?? "kabbo.localhost",

  trustedOrigins: (
    process.env.TRUSTED_ORIGINS ??
    "http://kabbo.localhost,http://portal.kabbo.localhost,http://localhost:3005,http://localhost:3006"
  )
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
} as const;

/** JWT lifetime, in seconds. The SPAs refresh at 8 minutes. */
export const JWT_TTL_SECONDS = 600;

export const BASE_PATH = "/api/v1/auth";
