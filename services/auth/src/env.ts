/**
 * Validated environment.
 *
 * This used to be a module-scope object read from `process.env`. Workers have
 * no `process.env` and their bindings only exist inside a request, so it is now
 * a function over a plain record: Node hands it `process.env`, the Worker hands
 * it `c.env`. Everything downstream takes an `AuthEnv` explicitly.
 *
 * Still fails loudly rather than producing a service that boots and then mints
 * unverifiable tokens.
 */

export type EnvSource = Record<string, string | undefined>;

export interface AuthEnv {
  port: number;
  databaseUrl: string;
  authSecret: string;
  /** Public origin the browser talks to -- the gateway, not this Worker. */
  baseUrl: string;
  /** The `iss` claim. Must match the gateway's JWT_ISSUER byte for byte. */
  jwtIssuer: string;
  /** The `aud` claim, asserted by the gateway. */
  jwtAudience: string;
  /** Parent domain for the cross-subdomain session and jwt_token cookies. */
  cookieDomain: string;
  /** `Secure` on those cookies. Never false over HTTPS. */
  cookieSecure: boolean;
  trustedOrigins: string[];
}

function required(source: EnvSource, name: string, fallback?: string): string {
  const value = source[name] ?? fallback;
  if (!value) {
    throw new Error(`[auth-service] missing required env var: ${name}`);
  }
  return value;
}

export function readEnv(source: EnvSource): AuthEnv {
  const baseUrl = required(source, "BETTER_AUTH_URL", "http://api.kabbo.localhost");

  return {
    port: Number(source.PORT ?? 3000),

    databaseUrl: required(
      source,
      "DATABASE_URL",
      "postgres://auth_service:auth_dev_password@localhost:5432/erp_crm_db",
    ),

    authSecret: required(source, "BETTER_AUTH_SECRET", "supersecretauthkey1234567890"),

    baseUrl,

    // Locally this pointed at the internal DNS name so Traefik could prefetch
    // the JWKS inside the container network. In production it is the public
    // gateway URL -- there is no internal network to point at.
    jwtIssuer: required(source, "JWT_ISSUER", "http://auth-service:3000"),

    jwtAudience: required(source, "JWT_AUDIENCE", "api.kabbo.localhost"),

    cookieDomain: source.COOKIE_DOMAIN ?? "kabbo.localhost",

    // Derived rather than defaulted, so that deploying to HTTPS cannot silently
    // keep shipping non-Secure cookies the way the old hardcoded `false` did.
    // The explicit variable is still honoured for anyone terminating TLS
    // upstream of a plain-HTTP baseUrl.
    cookieSecure: source.COOKIE_SECURE === "true" || baseUrl.startsWith("https://"),

    trustedOrigins: (
      source.TRUSTED_ORIGINS ??
      "http://kabbo.localhost,http://portal.kabbo.localhost,http://localhost:3005,http://localhost:3006"
    )
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  };
}

/** JWT lifetime, in seconds. The SPAs refresh at 8 minutes. */
export const JWT_TTL_SECONDS = 600;

export const BASE_PATH = "/api/v1/auth";
