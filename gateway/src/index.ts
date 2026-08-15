/**
 * API gateway -- the Cloudflare Worker that replaces Traefik.
 *
 * This is a direct port of proxy/dynamic.yml. The middleware order is the same
 * and it is still deliberate:
 *
 *   1. cors                    answer the preflight and set the ACAO headers
 *   2. strip-identity-headers  drop client-supplied identity headers
 *   3. rate limit              (moved to a WAF rule -- see gateway/README)
 *   4. jwt-auth-gateway        verify ES256, then re-add headers from claims
 *
 * cors still has to come first: a preflight carries no cookie, so if the JWT
 * gate saw it first every cross-origin request would fail before it began.
 *
 * On the free Workers plan the 10 ms CPU budget applies to *CPU*, not to time
 * spent awaiting a subrequest. One ECDSA verify is well under a millisecond,
 * and a 50-second Render cold start costs no CPU at all -- Cloudflare's own
 * 524 timeout at 100 s is the real ceiling, which a cold start fits inside.
 */

export interface Env {
  JWKS_CACHE: KVNamespace;

  /**
   * services/auth, running as its own Worker. A service binding rather than a
   * URL: it costs no extra request, adds no network hop, and leaves auth-service
   * with no public hostname at all -- which is what it had under compose, and
   * what it lost on Render's free tier.
   */
  AUTH: Fetcher;

  CRM_ORIGIN: string;
  INVENTORY_ORIGIN: string;
  FINANCE_ORIGIN: string;
  DOCUMENT_ORIGIN: string;
  JOBS_ORIGIN: string;

  /** Must equal auth-service's JWT_ISSUER byte for byte. */
  JWT_ISSUER: string;
  /** Must equal auth-service's JWT_AUDIENCE. */
  JWT_AUDIENCE: string;

  /** Comma-separated. Mirrors accessControlAllowOriginList. */
  ALLOWED_ORIGINS: string;
  /** Where a browser *navigation* is sent when it has no valid token. */
  LOGIN_URL: string;
  /**
   * Seconds of slack allowed past `exp`. Ported from the Traefik plugin's
   * `freshness: 900`, which is what kept a briefly-suspended laptop from
   * getting a hard 403 against a 10-minute token. Lower it to 60 if you would
   * rather not honour expired tokens for a quarter of an hour.
   */
  LEEWAY_SECONDS?: string;
  /** Set to "false" to disable the parallel origin warm-up. */
  WARM_ORIGINS?: string;
}

// -----------------------------------------------------------------------------
// Routing table -- proxy/dynamic.yml -> http.routers
// -----------------------------------------------------------------------------

type OriginKey =
  | "CRM_ORIGIN"
  | "INVENTORY_ORIGIN"
  | "FINANCE_ORIGIN"
  | "DOCUMENT_ORIGIN"
  | "JOBS_ORIGIN";

/** Where a route's traffic goes: a Render URL, or the auth Worker binding. */
type Target = { kind: "origin"; key: OriginKey } | { kind: "auth" };

interface Route {
  prefix: string;
  target: Target;
  /** false = the auth-router equivalent: public, and no CORS from us. */
  guarded: boolean;
}

const AUTH: Target = { kind: "auth" };
const render = (key: OriginKey): Target => ({ kind: "origin", key });

/**
 * Order matters only in that every prefix here is distinct; the first match
 * wins. Anything not listed 404s at the edge, which is what keeps
 * jobs-service's /internal/queues/:queue/jobs unreachable through the gateway
 * exactly as it was behind Traefik.
 */
const ROUTES: Route[] = [
  // Public: Better-Auth, JWKS, OIDC discovery. No `cors` on purpose --
  // Better-Auth emits its own headers for trusted origins, and a second
  // Access-Control-Allow-Origin makes browsers reject the response outright.
  { prefix: "/api/v1/auth", target: AUTH, guarded: false },
  { prefix: "/.well-known", target: AUTH, guarded: false },
  { prefix: "/healthz", target: AUTH, guarded: false },

  // Protected domain services.
  { prefix: "/api/v1/crm", target: render("CRM_ORIGIN"), guarded: true },
  { prefix: "/api/v1/inventory", target: render("INVENTORY_ORIGIN"), guarded: true },
  { prefix: "/api/v1/finance", target: render("FINANCE_ORIGIN"), guarded: true },
  { prefix: "/api/v1/documents", target: render("DOCUMENT_ORIGIN"), guarded: true },
  { prefix: "/api/v1/jobs", target: render("JOBS_ORIGIN"), guarded: true },
];

/**
 * Blanked on the way in, then rewritten from verified claims. An external
 * client can send anything; blanking guarantees the only values a service ever
 * sees are the ones this Worker wrote. dynamic.yml -> strip-identity-headers.
 */
const IDENTITY_HEADERS = [
  "X-User-Id",
  "X-Organization-Id",
  "X-Organization-Role",
  "X-User-Email",
];

/** headerMap: header -> claim. Same direction as the Traefik plugin. */
const HEADER_MAP: Record<string, string> = {
  "X-User-Id": "sub",
  "X-Organization-Id": "org_id",
  "X-Organization-Role": "org_role",
  "X-User-Email": "email",
};

const JWT_COOKIE = "jwt_token";

// -----------------------------------------------------------------------------
// Entry point
// -----------------------------------------------------------------------------

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const route = ROUTES.find((r) => url.pathname.startsWith(r.prefix));

    if (!route) {
      return json({ error: "not_found", code: "NOT_FOUND" }, 404);
    }

    const origin = request.headers.get("Origin");
    const allowed = allowedOrigin(env, origin);

    // Kick every sleeping origin awake in the background before doing anything
    // else, so the cold starts overlap with this request instead of following it.
    warmOrigins(env, ctx);

    // --- 1. CORS ------------------------------------------------------------
    // Preflight never carries a cookie, so it is answered here and never
    // reaches the JWT gate. dynamic.yml -> unauthenticatedMethods: [OPTIONS].
    if (route.guarded && request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(allowed) });
    }

    // --- 2. Strip identity headers ------------------------------------------
    const headers = new Headers(request.headers);
    for (const h of IDENTITY_HEADERS) headers.delete(h);

    // --- 4. JWT gate --------------------------------------------------------
    if (route.guarded) {
      const token = extractToken(request);
      if (!token) return unauthorized(request, env, allowed, "missing_token");

      let claims: Claims;
      try {
        claims = await verify(token, env, ctx);
      } catch (err) {
        console.log(`[gateway] rejected ${url.pathname}: ${(err as Error).message}`);
        return unauthorized(request, env, allowed, "invalid_token");
      }

      // removeMissingHeaders: a claim absent from the token must not leave a
      // stale header behind. We deleted all four above, so simply skipping a
      // null claim is equivalent.
      for (const [header, claim] of Object.entries(HEADER_MAP)) {
        const value = claims[claim];
        if (typeof value === "string" && value.length > 0) {
          headers.set(header, value);
        }
      }

      // forwardToken: true -- services that want the raw JWT still get it.
      headers.set("Authorization", `Bearer ${token}`);
    }

    // --- Proxy --------------------------------------------------------------
    // The auth Worker keeps the original URL: Better-Auth derives cookie and
    // redirect targets from it, and rewriting the host here would send the
    // browser to a hostname that does not exist.
    const target =
      route.target.kind === "auth"
        ? url
        : new URL(url.pathname + url.search, env[route.target.key]);

    const outbound = new Request(target, {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
    });

    const upstream =
      route.target.kind === "auth" ? await env.AUTH.fetch(outbound) : await fetch(outbound);

    // Guarded routes get their CORS headers here; auth routes keep the ones
    // Better-Auth set for itself.
    if (!route.guarded) return upstream;

    const response = new Response(upstream.body, upstream);
    for (const [k, v] of Object.entries(corsHeaders(allowed))) {
      response.headers.set(k, v);
    }
    return response;
  },
} satisfies ExportedHandler<Env>;

// -----------------------------------------------------------------------------
// CORS -- dynamic.yml -> middlewares.cors
// -----------------------------------------------------------------------------

function allowedOrigin(env: Env, origin: string | null): string | null {
  if (!origin) return null;
  const list = env.ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean);
  return list.includes(origin) ? origin : null;
}

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    // Never `*`: credentialed requests are the normal path here, not the
    // exception, and `*` is illegal with Allow-Credentials.
    "Access-Control-Allow-Origin": origin ?? "null",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With",
    "Access-Control-Expose-Headers": "Content-Disposition, X-Total-Count",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

// -----------------------------------------------------------------------------
// Token extraction -- cookie first, then bearer
// -----------------------------------------------------------------------------

/**
 * The SPAs hold an HttpOnly `jwt_token` cookie minted by
 * POST /api/v1/auth/jwt/refresh; service-to-service callers use a bearer
 * header instead. dynamic.yml -> cookieName / headerName.
 */
function extractToken(request: Request): string | null {
  const cookie = request.headers.get("Cookie");
  if (cookie) {
    for (const part of cookie.split(";")) {
      const [name, ...rest] = part.trim().split("=");
      if (name === JWT_COOKIE && rest.length) return rest.join("=");
    }
  }

  const auth = request.headers.get("Authorization");
  if (auth?.startsWith("Bearer ")) return auth.slice(7);

  return null;
}

// -----------------------------------------------------------------------------
// ES256 verification
// -----------------------------------------------------------------------------

type Claims = Record<string, unknown>;

interface Jwk {
  kty: string;
  crv?: string;
  x?: string;
  y?: string;
  kid?: string;
}

interface CachedJwks {
  keys: Jwk[];
  fetchedAt: number;
}

/**
 * How long a fetched JWKS is considered fresh.
 *
 * auth-service serves it with `Cache-Control: max-age=300`, but matching that
 * here would only spend subrequests re-reading keys that did not change:
 * auth.ts rotates every 30 days with a 30-day grace period, so a day-old key
 * set is still correct by a wide margin.
 *
 * This mattered more when auth-service was on Render and could be asleep -- a
 * 5-minute TTL meant a periodic ~50 s stall for whoever's request happened to
 * miss the cache. Now that it is a Worker behind a service binding the refresh
 * is instant, but the stale fallback below is kept as cheap insurance.
 */
const JWKS_FRESH_MS = 24 * 60 * 60 * 1000;

/** In-isolate memo on top of the KV cache; saves a KV read per warm request. */
let memo: CachedJwks | null = null;

async function verify(token: string, env: Env, ctx: ExecutionContext): Promise<Claims> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("malformed token");
  const [rawHeader, rawPayload, rawSignature] = parts;

  const header = JSON.parse(decoder.decode(b64url(rawHeader))) as {
    alg?: string;
    kid?: string;
  };

  // validMethods: [ES256]. Refusing anything else is what closes the `alg: none`
  // and HS256-signed-with-the-public-key families of attack.
  if (header.alg !== "ES256") throw new Error(`unsupported alg: ${header.alg}`);

  const jwks = await loadJwks(env, ctx);
  const candidates = header.kid ? jwks.filter((k) => k.kid === header.kid) : jwks;
  if (!candidates.length) throw new Error(`no key for kid ${header.kid}`);

  const signature = b64url(rawSignature);
  const signed = new TextEncoder().encode(`${rawHeader}.${rawPayload}`);

  let verified = false;
  for (const jwk of candidates) {
    // Import a minimal JWK. Better-Auth's JWKS may carry `use`/`key_ops`/`alg`,
    // and WebCrypto rejects some combinations outright, so only the four
    // fields that define the point are passed through.
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );

    // A JWS ES256 signature is raw r||s, which is exactly the format WebCrypto
    // wants -- no DER unwrapping needed.
    if (await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, signature, signed)) {
      verified = true;
      break;
    }
  }
  if (!verified) throw new Error("signature verification failed");

  const claims = JSON.parse(decoder.decode(b64url(rawPayload))) as Claims;

  if (claims.iss !== env.JWT_ISSUER) {
    throw new Error(`issuer mismatch: ${String(claims.iss)}`);
  }

  // `aud` is either a string or an array, per RFC 7519.
  const aud = claims.aud;
  const audOk = Array.isArray(aud) ? aud.includes(env.JWT_AUDIENCE) : aud === env.JWT_AUDIENCE;
  if (!audOk) throw new Error(`audience mismatch: ${String(aud)}`);

  const now = Math.floor(Date.now() / 1000);
  const leeway = Number(env.LEEWAY_SECONDS ?? "900");

  if (typeof claims.exp === "number" && claims.exp + leeway < now) {
    throw new Error("token expired");
  }
  if (typeof claims.nbf === "number" && claims.nbf - 60 > now) {
    throw new Error("token not yet valid");
  }

  return claims;
}

/**
 * JWKS, cached the way Traefik prefetched it -- but with a stale fallback,
 * because unlike Traefik's origin this one is allowed to be asleep.
 *
 * The KV entry is written with no expirationTtl on purpose. If it expired, a
 * failed refresh against a cold auth-service would leave nothing to fall back
 * on and every protected request would 401 until auth woke up. Keeping the old
 * copy means the worst case is serving 30-day-grace-period keys for a few
 * seconds longer, which is not a security event.
 */
async function loadJwks(env: Env, ctx: ExecutionContext): Promise<Jwk[]> {
  const now = Date.now();

  if (memo && now - memo.fetchedAt < JWKS_FRESH_MS) return memo.keys;

  const cached = (await env.JWKS_CACHE.get("jwks", "json")) as CachedJwks | null;
  if (cached?.keys?.length && now - cached.fetchedAt < JWKS_FRESH_MS) {
    memo = cached;
    return cached.keys;
  }

  try {
    // Straight to the auth Worker over the binding rather than back out through
    // our own public hostname, which would loop through this very handler.
    const res = await env.AUTH.fetch(
      new Request(`${env.JWT_ISSUER}/.well-known/jwks.json`),
    );
    if (!res.ok) throw new Error(`jwks fetch failed: ${res.status}`);

    const body = (await res.json()) as { keys?: Jwk[] };
    const keys = body.keys ?? [];
    if (!keys.length) throw new Error("jwks empty");

    const entry: CachedJwks = { keys, fetchedAt: now };
    memo = entry;
    ctx.waitUntil(env.JWKS_CACHE.put("jwks", JSON.stringify(entry)));
    return keys;
  } catch (err) {
    // Refresh failed -- almost always a cold auth-service. Anything we have is
    // better than rejecting live traffic.
    const stale = memo ?? cached;
    if (stale?.keys?.length) {
      console.log(`[gateway] serving stale JWKS: ${(err as Error).message}`);
      return stale.keys;
    }
    throw err;
  }
}

// -----------------------------------------------------------------------------
// Cold-start mitigation
// -----------------------------------------------------------------------------

/** Last warm-up, per isolate. Not shared state -- it does not need to be. */
let lastWarm = 0;

/**
 * Wake every Render origin in parallel, in the background.
 *
 * Free Render services sleep after 15 minutes and take ~50 s to come back.
 * Without this the lead-to-cash chain wakes them one at a time -- crm, then
 * inventory, then finance, then document -- and the user pays each cold start
 * in series. Firing them all at once on the first request turns a serial stack
 * of cold starts into one.
 *
 * This runs in waitUntil, so it never delays the request that triggered it, and
 * it only fires when someone is actually using the app -- it is not a keep-alive
 * pinger, which would burn the 750-hour budget in days.
 */
function warmOrigins(env: Env, ctx: ExecutionContext): void {
  if (env.WARM_ORIGINS === "false") return;

  const now = Date.now();
  if (now - lastWarm < 10 * 60_000) return;
  lastWarm = now;

  // auth is not in this list: it is a Worker now, and never cold.
  const origins = [
    env.CRM_ORIGIN,
    env.INVENTORY_ORIGIN,
    env.FINANCE_ORIGIN,
    env.DOCUMENT_ORIGIN,
    env.JOBS_ORIGIN,
  ];

  ctx.waitUntil(
    Promise.allSettled(
      origins.map((origin) =>
        fetch(`${origin}/healthz`, { method: "GET", cf: { cacheTtl: 0 } }),
      ),
    ),
  );
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

const decoder = new TextDecoder();

function b64url(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extra },
  });
}

/**
 * dynamic.yml had `redirectUnauthorized` pointing at the login page. A 302 to
 * HTML is the right answer for a browser navigating to a URL, and the wrong
 * answer for the SPA's fetch -- which already knows how to refresh once on a
 * 401 before giving up. So: redirect navigations, 401 everything else.
 */
function unauthorized(
  request: Request,
  env: Env,
  allowed: string | null,
  reason: string,
): Response {
  if (request.headers.get("Sec-Fetch-Mode") === "navigate") {
    const next = encodeURIComponent(request.url);
    return Response.redirect(`${env.LOGIN_URL}?next=${next}`, 302);
  }
  return json({ error: reason, code: "UNAUTHENTICATED" }, 401, corsHeaders(allowed));
}
