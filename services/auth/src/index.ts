import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { deleteCookie, setCookie } from "hono/cookie";
import { auth } from "./auth.js";
import { pingDatabase } from "./db.js";
import { BASE_PATH, env, JWT_TTL_SECONDS } from "./env.js";
import { runAuthMigrations } from "./migrate.js";

const app = new Hono();

/**
 * CORS is handled here rather than at Traefik for the auth routes only.
 * Better-Auth emits its own CORS headers for trusted origins, and a second
 * `Access-Control-Allow-Origin` from the proxy would make the browser reject
 * every response. The protected API routers still get CORS at the edge.
 */
app.use(
  "*",
  cors({
    origin: (origin) => (env.trustedOrigins.includes(origin) ? origin : null),
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    exposeHeaders: ["Content-Disposition"],
    credentials: true,
    maxAge: 600,
  }),
);

// -----------------------------------------------------------------------------
// Health
// -----------------------------------------------------------------------------
app.get("/healthz", async (c) => {
  const db = await pingDatabase();
  return c.json(
    { service: "auth-service", status: db ? "ok" : "degraded", database: db },
    db ? 200 : 503,
  );
});

// -----------------------------------------------------------------------------
// Public key discovery
// -----------------------------------------------------------------------------
//
// Traefik's jwt plugin prefetches these from `${issuer}` at startup. The
// previous implementation forwarded /.well-known/jwks.json into auth.handler,
// which can never match: Better-Auth is mounted at BASE_PATH, so the handler
// 404s anything outside it. Instead we call the plugin's own endpoint through
// the handler with a URL it does recognise, and re-serve the body.

async function callBetterAuth(path: string, init?: RequestInit) {
  const url = new URL(`${BASE_PATH}${path}`, env.baseUrl);
  return auth.handler(new Request(url, { method: "GET", ...init }));
}

app.get("/.well-known/jwks.json", async (c) => {
  const res = await callBetterAuth("/jwks");
  if (!res.ok) {
    console.error(`[auth-service] JWKS fetch failed with ${res.status}`);
    return c.json({ error: "jwks_unavailable" }, 503);
  }
  const body = await res.json();
  // Traefik re-reads this on its refresh interval; a short TTL keeps key
  // rotation propagating without making every boot hammer the service.
  c.header("Cache-Control", "public, max-age=300");
  return c.json(body);
});

app.get("/.well-known/openid-configuration", (c) => {
  c.header("Cache-Control", "public, max-age=300");
  return c.json({
    issuer: env.jwtIssuer,
    jwks_uri: `${env.jwtIssuer}/.well-known/jwks.json`,
    authorization_endpoint: `${env.baseUrl}${BASE_PATH}/sign-in`,
    token_endpoint: `${env.baseUrl}${BASE_PATH}/token`,
    response_types_supported: ["id_token"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["ES256"],
    claims_supported: ["sub", "email", "name", "org_id", "org_role", "aud", "iss", "exp", "iat"],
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

function jwtCookieOptions() {
  return {
    domain: env.cookieDomain,
    path: "/",
    httpOnly: true,
    secure: false, // plain HTTP for local development
    sameSite: "Lax" as const,
  };
}

app.post(`${BASE_PATH}/jwt/refresh`, async (c) => {
  const res = await callBetterAuth("/token", { headers: c.req.raw.headers });

  if (!res.ok) {
    deleteCookie(c, JWT_COOKIE, jwtCookieOptions());
    return c.json({ error: "no_active_session", code: "UNAUTHENTICATED" }, 401);
  }

  const payload = (await res.json()) as { token?: string };
  if (!payload.token) {
    deleteCookie(c, JWT_COOKIE, jwtCookieOptions());
    return c.json({ error: "token_unavailable", code: "UNAUTHENTICATED" }, 401);
  }

  setCookie(c, JWT_COOKIE, payload.token, {
    ...jwtCookieOptions(),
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
  c.res.headers.append(
    "Set-Cookie",
    `${JWT_COOKIE}=; Domain=${env.cookieDomain}; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
  );
});

// -----------------------------------------------------------------------------
// Better-Auth
// -----------------------------------------------------------------------------
app.on(["POST", "GET"], `${BASE_PATH}/*`, (c) => auth.handler(c.req.raw));

app.notFound((c) => c.json({ error: "not_found", code: "NOT_FOUND" }, 404));

app.onError((err, c) => {
  console.error("[auth-service] unhandled error:", err);
  return c.json({ error: "internal_error", code: "INTERNAL" }, 500);
});

// Tables first: the gateway prefetches the JWKS the moment this port opens,
// and generating the first key pair writes to auth_domain.
await runAuthMigrations();

serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`[auth-service] listening on :${info.port}`);
  console.log(`[auth-service] issuer   ${env.jwtIssuer}`);
  console.log(`[auth-service] audience ${env.jwtAudience}`);
  console.log(`[auth-service] jwks     ${env.jwtIssuer}/.well-known/jwks.json`);
});
