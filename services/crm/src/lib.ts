import type { Context, MiddlewareHandler } from "hono";
import { and, asc, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db } from "./db.js";
import { env } from "./env.js";

export type Vars = { organizationId: string; userId: string | null };
export type Ctx = Context<{ Variables: Vars }>;

export function newId(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

// -----------------------------------------------------------------------------
// Tenancy
// -----------------------------------------------------------------------------

/**
 * Every downstream query is scoped by this value (PROJECT_SPEC.md 4.3).
 *
 * In normal traffic the gateway strips whatever X-Organization-Id the client
 * sent and rewrites it from the verified `org_id` JWT claim, so the header is
 * only ever trustworthy because Traefik put it there. Background workers have
 * no user session, so they authenticate with the shared internal token and set
 * the header themselves -- a path that is never routed publicly.
 */
export const requireTenant: MiddlewareHandler<{ Variables: Vars }> = async (
  c,
  next,
) => {
  const orgId = c.req.header("X-Organization-Id");
  if (!orgId) {
    return c.json(
      { error: "missing X-Organization-Id", code: "UNAUTHENTICATED" },
      401,
    );
  }
  c.set("organizationId", orgId);
  c.set("userId", c.req.header("X-User-Id") ?? null);
  await next();
};

/** Write access. Read-only roles get a 403 rather than a silent no-op. */
export function requireWrite(): MiddlewareHandler<{ Variables: Vars }> {
  const allowed = new Set(["admin", "sales_rep"]);
  return async (c, next) => {
    if (c.req.header("X-Internal-Token") === env.internalToken) return next();

    const role = c.req.header("X-Organization-Role");
    if (role && !allowed.has(role)) {
      return c.json(
        { error: `role ${role} cannot modify CRM records`, code: "FORBIDDEN" },
        403,
      );
    }
    await next();
  };
}

// -----------------------------------------------------------------------------
// Query helpers
// -----------------------------------------------------------------------------
export const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  q: z.string().trim().min(1).optional(),
  sort: z.string().optional(),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type ListQuery = z.infer<typeof listQuery>;

export function buildSearch(
  term: string | undefined,
  columns: PgColumn[],
): SQL | undefined {
  if (!term || columns.length === 0) return undefined;
  const pattern = `%${term}%`;
  return or(...columns.map((col) => ilike(col, pattern)));
}

// -----------------------------------------------------------------------------
// Generic CRUD
// -----------------------------------------------------------------------------
/**
 * The three columns every CRM table is guaranteed to have. Kept as a separate
 * view of the same object (`table: accounts, columns: accounts`) because
 * intersecting them onto PgTable collides with Drizzle's own index signature.
 */
export interface BaseColumns {
  id: PgColumn;
  organizationId: PgColumn;
  createdAt: PgColumn;
}

export interface CrudConfig {
  table: PgTable;
  columns: BaseColumns;
  /** Response envelope key, e.g. "accounts". */
  key: string;
  idPrefix: string;
  create: z.ZodType<Record<string, unknown>>;
  update: z.ZodType<Record<string, unknown>>;
  /** Columns matched by the `q` query parameter. */
  searchable?: PgColumn[];
  /** Columns a client may sort by, keyed by the name it passes. */
  sortable?: Record<string, PgColumn>;
  /** Extra filters parsed from the query string, e.g. ?status=new. */
  filters?: Record<string, PgColumn>;
  /**
   * Server-owned columns injected on insert -- values a client must not be
   * able to choose, such as a quote number.
   */
  beforeCreate?: (
    organizationId: string,
  ) => Promise<Record<string, unknown>> | Record<string, unknown>;
}

export async function listRecords(cfg: CrudConfig, c: Ctx) {
  const parsed = listQuery.safeParse(c.req.query());
  if (!parsed.success) {
    return c.json(
      { error: "invalid query", code: "BAD_REQUEST", details: parsed.error.issues },
      400,
    );
  }
  const { limit, offset, q, sort, order } = parsed.data;

  const where: SQL[] = [eq(cfg.columns.organizationId, c.get("organizationId"))];

  const search = buildSearch(q, cfg.searchable ?? []);
  if (search) where.push(search);

  for (const [param, column] of Object.entries(cfg.filters ?? {})) {
    const value = c.req.query(param);
    if (value) where.push(eq(column, value));
  }

  // Only whitelisted names are honoured, so ?sort= cannot reach an arbitrary
  // column; anything unrecognised falls back to created_at.
  const sortColumn =
    (sort ? cfg.sortable?.[sort] : undefined) ?? cfg.columns.createdAt;
  const predicate = and(...where);

  const [rows, [counted]] = await Promise.all([
    db
      .select()
      .from(cfg.table)
      .where(predicate)
      .orderBy(order === "asc" ? asc(sortColumn) : desc(sortColumn))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(cfg.table)
      .where(predicate),
  ]);

  c.header("X-Total-Count", String(counted?.total ?? 0));
  return c.json({ [cfg.key]: rows, total: counted?.total ?? 0, limit, offset });
}

export async function getRecord(cfg: CrudConfig, c: Ctx) {
  const row = await findOne(cfg, c.get("organizationId"), c.req.param("id") ?? "");
  if (!row) return c.json({ error: "not found", code: "NOT_FOUND" }, 404);
  return c.json({ [singular(cfg.key)]: row });
}

export async function createRecord(cfg: CrudConfig, c: Ctx) {
  const parsed = cfg.create.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      { error: "invalid body", code: "BAD_REQUEST", details: parsed.error.issues },
      400,
    );
  }

  const orgId = c.get("organizationId");
  const generated = cfg.beforeCreate ? await cfg.beforeCreate(orgId) : {};

  const [row] = await db
    .insert(cfg.table)
    .values({
      id: newId(cfg.idPrefix),
      organizationId: orgId,
      ...parsed.data,
      ...generated,
    } as never)
    .returning();

  return c.json({ [singular(cfg.key)]: row }, 201);
}

export async function updateRecord(cfg: CrudConfig, c: Ctx) {
  const parsed = cfg.update.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      { error: "invalid body", code: "BAD_REQUEST", details: parsed.error.issues },
      400,
    );
  }

  const [row] = await db
    .update(cfg.table)
    .set({ ...parsed.data, updatedAt: new Date() } as never)
    .where(
      and(
        eq(cfg.columns.id, c.req.param("id") ?? ""),
        eq(cfg.columns.organizationId, c.get("organizationId")),
      ),
    )
    .returning();

  if (!row) return c.json({ error: "not found", code: "NOT_FOUND" }, 404);
  return c.json({ [singular(cfg.key)]: row });
}

export async function deleteRecord(cfg: CrudConfig, c: Ctx) {
  const [row] = await db
    .delete(cfg.table)
    .where(
      and(
        eq(cfg.columns.id, c.req.param("id") ?? ""),
        eq(cfg.columns.organizationId, c.get("organizationId")),
      ),
    )
    .returning();

  if (!row) return c.json({ error: "not found", code: "NOT_FOUND" }, 404);
  return c.json({ ok: true, id: row.id });
}

export async function findOne(
  cfg: CrudConfig,
  organizationId: string,
  id: string,
) {
  const [row] = await db
    .select()
    .from(cfg.table)
    .where(and(eq(cfg.columns.id, id), eq(cfg.columns.organizationId, organizationId)))
    .limit(1);
  return row ?? null;
}

function singular(key: string) {
  if (key.endsWith("ies")) return `${key.slice(0, -3)}y`;
  return key.endsWith("s") ? key.slice(0, -1) : key;
}
