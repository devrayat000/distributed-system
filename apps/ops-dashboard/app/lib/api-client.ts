/**
 * Centralized HTTP-Only Cookie API Client
 *
 * Uses credentials: "include" to transmit HTTP-only session cookies (.kabbo.localhost)
 * issued by auth-service directly to api.kabbo.localhost microservices.
 *
 * Removes all localStorage access and Bearer headers for security.
 */
export async function apiFetch(url: string, options: RequestInit = {}) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };

  return fetch(url, {
    ...options,
    credentials: "include", // Transmit HTTP-only cookies across subdomains (.kabbo.localhost)
    headers,
  });
}
