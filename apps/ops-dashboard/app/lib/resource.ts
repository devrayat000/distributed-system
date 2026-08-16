import { redirect } from "react-router";
import { actionError, api, withError } from "./api";
import { appContext } from "./session";
import type { FormField } from "~/components/resource-page";

export const PAGE_SIZE = 25;

/**
 * Search-param keys the resource page owns for itself. Anything else in the
 * query string is a declared filter and is forwarded to the service as-is.
 */
const RESERVED = new Set(["q", "sort", "order", "offset", "new"]);

export interface ListPage<T> {
  rows: T[];
  total: number;
}

/**
 * The list half of every resource page.
 *
 * Search, filters, sort and paging all live in the URL, so the loader has
 * everything it needs from the request and the page is reloadable, linkable
 * and back-button-correct for free.
 */
export async function loadResourceList<T>(
  request: Request,
  options: { endpoint: string; listKey: string; defaultSort?: string },
) {
  await appContext();

  const params = new URL(request.url).searchParams;

  const query: Record<string, string | number | undefined> = {
    limit: PAGE_SIZE,
    offset: Number(params.get("offset") ?? 0),
    q: params.get("q") || undefined,
    sort: params.get("sort") || options.defaultSort,
    order: params.get("order") || "desc",
  };

  for (const [key, value] of params) {
    if (!RESERVED.has(key) && value) query[key] = value;
  }

  return withError<ListPage<T>>({ rows: [], total: 0 }, async () => {
    const data = await api.get<Record<string, unknown>>(options.endpoint, query);
    const rows = (data[options.listKey] as T[]) ?? [];
    return { rows, total: Number(data.total ?? rows.length) };
  });
}

/**
 * The create half. Returns a redirect on success, which both closes the modal
 * (by dropping ?new) and revalidates the list.
 */
export async function createResource(
  request: Request,
  options: { endpoint: string; fields: FormField[] },
) {
  const form = await request.formData();

  // Numbers must go over the wire as numbers: the services validate types,
  // and "5" is not 5.
  const body: Record<string, unknown> = {};
  for (const field of options.fields) {
    const raw = form.get(field.name);
    if (raw === null || raw === "") continue;
    body[field.name] = field.type === "number" ? Number(raw) : String(raw);
  }

  try {
    await api.post(options.endpoint, body);
  } catch (err) {
    return actionError(err);
  }

  return redirect(withoutParams(request, "new"));
}

/** The current URL with some params dropped -- how a modal closes itself. */
export function withoutParams(request: Request, ...keys: string[]) {
  const url = new URL(request.url);
  for (const key of keys) url.searchParams.delete(key);
  const query = url.searchParams.toString();
  return query ? `${url.pathname}?${query}` : url.pathname;
}

/**
 * The component-side pair: a query string with one key set or dropped, so a
 * link can open or close a modal without discarding the current filters.
 */
export function withParam(params: URLSearchParams, key: string, value: string) {
  const next = new URLSearchParams(params);
  next.set(key, value);
  return next.toString();
}

export function withoutParam(params: URLSearchParams, key: string) {
  const next = new URLSearchParams(params);
  next.delete(key);
  return next.toString();
}
