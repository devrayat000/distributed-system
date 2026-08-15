import { Hono } from "hono";
import { cors } from "hono/cors";
import { deleteCookie, setCookie } from "hono/cookie";
import { getAuth, type Auth } from "./auth.js";
import { pingDatabase } from "./db.js";
import { BASE_PATH, JWT_TTL_SECONDS, readEnv, type AuthEnv, type EnvSource } from "./env.js";

/**
 * The auth service, independent of runtime.
 *
 * src/worker.ts exports this to Cloudflare; src/index.ts serves it under Node
 * for `bun run dev`. The only difference between them is where `c.env` comes
 * from -- bindings in one case, `process.env` in the other.
 */

type Bindings = EnvSource;
type Variables = { env: AuthEnv; auth: Auth };

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

// Resolve configuration and the (isolate-cached) Better-Auth instance once per
// request, before anything else needs them.
app.use("*", async (c, next) => {
  const env = readEnv(c.env);
  c.set("env", env);
  c.set("auth", getAuth(env));
  await next();
});

/**
 * CORS is handled here rather than at the gateway for the auth routes only.
 * Better-Auth emits its own CORS headers for trusted origins, and a second
 * `Access-Control-Allow-Origin` from the proxy would make the browser reject
 * every response. The protected API routers still get CORS at the edge.
 */
app.use("*", async (c, next) =>
  cors({
    origin: (origin) => (c.get("env").trustedOrigins.includes(origin) ? origin : null),
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    exposeHeaders: ["Content-Disposition"],
    credentials: true,
    maxAge: 600,
  })(c, next),
);

// -----------------------------------------------------------------------------
// Health
// -----------------------------------------------------------------------------
app.get("/healthz", async (c) => {
  const db = await pingDatabase(c.get("env"));
  return c.json(
    { service: "auth-service", status: db ? "ok" : "degraded", database: db },
    db ? 200 : 503,
  );
});

// -----------------------------------------------------------------------------
// Public key discovery
// -----------------------------------------------------------------------------
//
// The gateway reads these to verify tokens without calling back per request.
// Better-Auth is mounted at BASE_PATH and 404s anything outside it, so rather
// than forwarding /.well-known/jwks.json into the handler we call the plugin's
// own endpoint with a URL it recognises and re-serve the body.

async function callBetterAuth(
  auth: Auth,
  env: AuthEnv,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const url = new URL(`${BASE_PATH}${path}`, env.baseUrl);
  return auth.handler(new Request(url, { method: "GET", ...init }));
}

app.get("/.well-known/jwks.json", async (c) => {
  const res = await callBetterAuth(c.get("auth"), c.get("env"), "/jwks");
  if (!res.ok) {
    console.error(`[auth-service] JWKS fetch failed with ${res.status}`);
    return c.json({ error: "jwks_unavailable" }, 503);
  }
  const body = await res.json();
  c.header("Cache-Control", "public, max-age=300");
  return c.json(body as Record<string, unknown>);
});

app.get("/.well-known/openid-configuration", (c) => {
  const env = c.get("env");
  c.header("Cache-Control", "public, max-age=300");
  return c.json({
    issuer: env.jwtIssuer,
    jwks_uri: `${env.jwtIssuer}/.well-known/jwks.json`,
    authorization_endpoint: `${env.baseUrl}${BASE_PATH}/sign-in`,
    token_endpoint: `${env.baseUrl}${BASE_PATH}/token`,
    response_types_supported: ["id_token"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["ES256"],
    claims_supported: [
      "sub",
      "email",
      "name",
      "org_id",
      "org_role",
      "aud",
      "iss",
      "exp",
      "iat",
    ],
  });
});

// -----------------------------------------------------------------------------
// jwt_token cookie lifecycle
// -----------------------------------------------------------------------------
//
// The gateway verifies a real ES256 JWT, but Better-Auth's session cookie is an
// opaque token. This endpoint bridges the two: it trades a valid session for a
// freshly minted JWT and parks it in an HttpOnly cookie on the parent domain,
// where both SPAs' credentialed requests will carry it. The SPAs re-hit this at
// 8 minutes against a 10 minute TTL, and again right after switching orgs,
// because org_id / org_role are baked into the token.

const JWT_COOKIE = "jwt_token";

function jwtCookieOptions(env: AuthEnv) {
  return {
    domain: env.cookieDomain,
    path: "/",
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: "Lax" as const,
  };
}

app.post(`${BASE_PATH}/jwt/refresh`, async (c) => {
  const env = c.get("env");
  const res = await callBetterAuth(c.get("auth"), env, "/token", {
    headers: c.req.raw.headers,
  });

  if (!res.ok) {
    deleteCookie(c, JWT_COOKIE, jwtCookieOptions(env));
    return c.json({ error: "no_active_session", code: "UNAUTHENTICATED" }, 401);
  }

  const payload = (await res.json()) as { token?: string };
  if (!payload.token) {
    deleteCookie(c, JWT_COOKIE, jwtCookieOptions(env));
    return c.json({ error: "token_unavailable", code: "UNAUTHENTICATED" }, 401);
  }

  setCookie(c, JWT_COOKIE, payload.token, {
    ...jwtCookieOptions(env),
    maxAge: JWT_TTL_SECONDS,
  });

  return c.json({ ok: true, expiresIn: JWT_TTL_SECONDS });
});

// A stale jwt_token would keep opening doors for its full 10 minutes after
// sign-out, so clear it on the way through. The response is already built by
// the time this runs, so append to it directly rather than going through
// deleteCookie, which writes to the not-yet-created response.
app.on(["POST", "GET"], `${BASE_PATH}/sign-out`, async (c, next) => {
  await next();
  const env = c.get("env");
  c.res.headers.append(
    "Set-Cookie",
    `${JWT_COOKIE}=; Domain=${env.cookieDomain}; Path=/; HttpOnly; ` +
      `SameSite=Lax; Max-Age=0${env.cookieSecure ? "; Secure" : ""}`,
  );
});

// -----------------------------------------------------------------------------
// Better-Auth
// -----------------------------------------------------------------------------
app.on(["POST", "GET"], `${BASE_PATH}/*`, (c) => c.get("auth").handler(c.req.raw));

app.notFound((c) => c.json({ error: "not_found", code: "NOT_FOUND" }, 404));

app.onError((err, c) => {
  console.error("[auth-service] unhandled error:", err);
  return c.json({ error: "internal_error", code: "INTERNAL" }, 500);
});

export default app;
