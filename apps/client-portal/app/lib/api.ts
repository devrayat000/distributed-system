import { API_ORIGIN } from "./auth-client";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Mint a fresh gateway JWT from the current session.
 *
 * Traefik verifies an ES256 `jwt_token` cookie in-memory; the browser never
 * sees the token itself, and never needs to. Called after sign-in, after an
 * organization switch (org_id and org_role are baked into the token), on a
 * timer, and once more on any 401.
 */
export async function refreshGatewayToken(): Promise<boolean> {
  try {
    const res = await fetch(`${API_ORIGIN}/api/v1/auth/jwt/refresh`, {
      method: "POST",
      credentials: "include",
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** The JWT lives 10 minutes; refreshing at 8 leaves room for a slow request. */
export const TOKEN_REFRESH_MS = 8 * 60 * 1000;

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
}

async function request<T>(
  path: string,
  options: RequestOptions = {},
  isRetry = false,
): Promise<T> {
  const { body, query, headers, ...rest } = options;

  const url = new URL(path, API_ORIGIN);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const res = await fetch(url, {
    ...rest,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(headers as Record<string, string> | undefined),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  // A 401 here almost always means the short-lived gateway token expired
  // while the session is still perfectly valid, so mint a new one and try
  // once more before bothering the user with a sign-in screen.
  if (res.status === 401 && !isRetry) {
    if (await refreshGatewayToken()) {
      return request<T>(path, options, true);
    }
  }

  if (res.status === 204) return undefined as T;

  const payload = await res.json().catch(() => ({}) as Record<string, unknown>);

  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(payload.code ?? "UNKNOWN"),
      String(payload.error ?? payload.detail ?? res.statusText),
      payload.details,
    );
  }

  return payload as T;
}

export const api = {
  get: <T>(path: string, query?: RequestOptions["query"]) =>
    request<T>(path, { method: "GET", query }),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};

/**
 * Runs a loader body, turning a failure into an `error` message on an
 * otherwise-empty result rather than an error page.
 *
 * A list that cannot load should still render its page furniture and say why,
 * which is what the old per-page `catch (err) { setError(err) }` did.
 */
export async function withError<T extends object>(
  empty: T,
  body: () => Promise<T>,
): Promise<T & { error: string | null }> {
  try {
    return { ...(await body()), error: null };
  } catch (err) {
    return { ...empty, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface ActionFailure {
  error: string;
  /** Per-field issues, when the service returned them. */
  issues: { path?: (string | number)[]; message: string }[] | null;
}

/** The mirror of `withError` for clientActions, which return their own errors. */
export function actionError(err: unknown): ActionFailure {
  if (err instanceof ApiError && Array.isArray(err.details)) {
    return {
      error: err.message,
      issues: err.details as ActionFailure["issues"],
    };
  }
  return {
    error: err instanceof Error ? err.message : String(err),
    issues: null,
  };
}

/** Downloads stream through the API, so the tenant check covers the bytes. */
export async function downloadFile(path: string, filename: string) {
  const res = await fetch(new URL(path, API_ORIGIN), { credentials: "include" });
  if (!res.ok) {
    if (res.status === 401 && (await refreshGatewayToken())) {
      return downloadFile(path, filename);
    }
    throw new ApiError(res.status, "DOWNLOAD_FAILED", "could not download the file");
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
