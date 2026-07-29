import { Hono } from "hono";
import { and, count, eq, sql, sum } from "drizzle-orm";
import { db } from "./db.js";
import {
  accounts,
  activities,
  contacts,
  deals,
  leads,
  quoteLineItems,
  quotes,
} from "./schema.js";
import {
  createRecord,
  deleteRecord,
  getRecord,
  listRecords,
  newId,
  requireWrite,
  updateRecord,
  type CrudConfig,
  type Vars,
} from "./lib.js";
import {
  accountResource,
  activityResource,
  contactResource,
  dealResource,
  dealStageSchema,
  leadConvertSchema,
  leadResource,
  noteResource,
  quoteLineSchema,
  quoteResource,
  quoteStatusSchema,
} from "./resources.js";
import { publish, queueNotification, queuePdf } from "./events.js";

export const routes = new Hono<{ Variables: Vars }>();

/** Mount the five standard verbs for a resource. */
function mountCrud(path: string, cfg: CrudConfig) {
  const r = new Hono<{ Variables: Vars }>();
  r.get("/", (c) => listRecords(cfg, c));
  r.get("/:id", (c) => getRecord(cfg, c));
  r.post("/", requireWrite(), (c) => createRecord(cfg, c));
  r.patch("/:id", requireWrite(), (c) => updateRecord(cfg, c));
  r.delete("/:id", requireWrite(), (c) => deleteRecord(cfg, c));
  routes.route(path, r);
}

mountCrud("/accounts", accountResource);
mountCrud("/contacts", contactResource);
mountCrud("/leads", leadResource);
mountCrud("/deals", dealResource);
mountCrud("/activities", activityResource);
mountCrud("/notes", noteResource);
mountCrud("/quotes", quoteResource);

// =============================================================================
// Leads -- conversion
// =============================================================================

/**
 * Turn a qualified lead into an account, a contact and (optionally) a deal.
 *
 * All four writes share one transaction: a half-converted lead pointing at an
 * account that does not exist is worse than a failed conversion.
 */
routes.post("/leads/:id/convert", requireWrite(), async (c) => {
  const orgId = c.get("organizationId");
  const parsed = leadConvertSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: "invalid body", code: "BAD_REQUEST", details: parsed.error.issues }, 400);
  }

  const [lead] = await db
    .select()
    .from(leads)
    .where(and(eq(leads.id, c.req.param("id")), eq(leads.organizationId, orgId)))
    .limit(1);

  if (!lead) return c.json({ error: "not found", code: "NOT_FOUND" }, 404);
  if (lead.status === "converted") {
    return c.json({ error: "lead already converted", code: "CONFLICT" }, 409);
  }

  const result = await db.transaction(async (tx) => {
    const [account] = await tx
      .insert(accounts)
      .values({
        id: newId("acc"),
        organizationId: orgId,
        name: lead.company ?? lead.name,
        email: lead.email,
        phone: lead.phone,
        status: "active",
        ownerUserId: lead.ownerUserId,
      })
      .returning();

    const [first = lead.name, ...rest] = lead.name.split(" ");
    const [contact] = await tx
      .insert(contacts)
      .values({
        id: newId("con"),
        organizationId: orgId,
        accountId: account!.id,
        firstName: first,
        lastName: rest.join(" ") || first,
        email: lead.email,
        phone: lead.phone,
        isPrimary: true,
      })
      .returning();

    let deal = null;
    if (parsed.data.createDeal) {
      [deal] = await tx
        .insert(deals)
        .values({
          id: newId("deal"),
          organizationId: orgId,
          accountId: account!.id,
          contactId: contact!.id,
          title: parsed.data.dealTitle ?? `${account!.name} opportunity`,
          amount: parsed.data.dealAmount ?? "0.00",
          stage: "qualification",
          ownerUserId: lead.ownerUserId,
        })
        .returning();
    }

    const [updated] = await tx
      .update(leads)
      .set({
        status: "converted",
        convertedAccountId: account!.id,
        convertedContactId: contact!.id,
        convertedDealId: deal?.id ?? null,
        convertedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(leads.id, lead.id))
      .returning();

    return { lead: updated, account, contact, deal };
  });

  return c.json(result, 201);
});

// =============================================================================
// Deals -- stage transitions
// =============================================================================

/**
 * The one place a deal's stage changes.
 *
 * Routing every transition through here is what makes `deal.closed_won` fire
 * exactly once: a repeat PATCH to the same stage is a no-op, so inventory
 * never sees a duplicate order for one deal.
 */
routes.patch("/deals/:id/stage", requireWrite(), async (c) => {
  const orgId = c.get("organizationId");
  const parsed = dealStageSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid body", code: "BAD_REQUEST", details: parsed.error.issues }, 400);
  }

  const { stage, lostReason } = parsed.data;
  const closing = stage === "closed_won" || stage === "closed_lost";

  const [current] = await db
    .select()
    .from(deals)
    .where(and(eq(deals.id, c.req.param("id")), eq(deals.organizationId, orgId)))
    .limit(1);

  if (!current) return c.json({ error: "not found", code: "NOT_FOUND" }, 404);
  if (current.stage === stage) return c.json({ deal: current, unchanged: true });

  const [deal] = await db
    .update(deals)
    .set({
      stage,
      lostReason: stage === "closed_lost" ? (lostReason ?? null) : null,
      probability: stage === "closed_won" ? 100 : stage === "closed_lost" ? 0 : current.probability,
      closedAt: closing ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(and(eq(deals.id, current.id), eq(deals.organizationId, orgId)))
    .returning();

  if (stage === "closed_won") {
    // inventory-service consumes this and opens a sales order.
    await publish("deal.closed_won", orgId, {
      dealId: deal!.id,
      title: deal!.title,
      amount: deal!.amount,
      currency: deal!.currency,
      accountId: deal!.accountId ?? "",
    });
    await queueNotification({
      organizationId: orgId,
      channel: "in_app",
      recipient: deal!.ownerUserId ?? "sales",
      subject: `Deal won: ${deal!.title}`,
      body: `${deal!.title} closed at ${deal!.amount} ${deal!.currency}.`,
      relatedType: "deal",
      relatedId: deal!.id,
    });
  } else if (stage === "closed_lost") {
    await publish("deal.closed_lost", orgId, {
      dealId: deal!.id,
      reason: lostReason ?? "",
    });
  }

  return c.json({ deal });
});

// =============================================================================
// Quotes -- line items, totals, lifecycle
// =============================================================================

routes.get("/quotes/:id/lines", async (c) => {
  const lines = await db
    .select()
    .from(quoteLineItems)
    .where(
      and(
        eq(quoteLineItems.quoteId, c.req.param("id")),
        eq(quoteLineItems.organizationId, c.get("organizationId")),
      ),
    )
    .orderBy(quoteLineItems.position);
  return c.json({ lines });
});

routes.post("/quotes/:id/lines", requireWrite(), async (c) => {
  const orgId = c.get("organizationId");
  const quoteId = c.req.param("id");

  const parsed = quoteLineSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid body", code: "BAD_REQUEST", details: parsed.error.issues }, 400);
  }

  const [quote] = await db
    .select()
    .from(quotes)
    .where(and(eq(quotes.id, quoteId), eq(quotes.organizationId, orgId)))
    .limit(1);

  if (!quote) return c.json({ error: "quote not found", code: "NOT_FOUND" }, 404);
  if (quote.status !== "draft") {
    return c.json({ error: "only draft quotes can be edited", code: "CONFLICT" }, 409);
  }

  const d = parsed.data;
  const line = computeLine(d);

  const [existing] = await db
    .select({ n: count() })
    .from(quoteLineItems)
    .where(eq(quoteLineItems.quoteId, quoteId));

  const [created] = await db
    .insert(quoteLineItems)
    .values({
      id: newId("qln"),
      organizationId: orgId,
      quoteId,
      skuCode: d.skuCode ?? null,
      description: d.description,
      quantity: d.quantity,
      unitPrice: d.unitPrice,
      discountPct: d.discountPct,
      taxRate: d.taxRate,
      lineTotal: line.total.toFixed(2),
      position: existing?.n ?? 0,
    })
    .returning();

  await recalculateQuote(orgId, quoteId);
  return c.json({ line: created }, 201);
});

routes.delete("/quotes/:quoteId/lines/:lineId", requireWrite(), async (c) => {
  const orgId = c.get("organizationId");
  const quoteId = c.req.param("quoteId");

  const [removed] = await db
    .delete(quoteLineItems)
    .where(
      and(
        eq(quoteLineItems.id, c.req.param("lineId")),
        eq(quoteLineItems.quoteId, quoteId),
        eq(quoteLineItems.organizationId, orgId),
      ),
    )
    .returning();

  if (!removed) return c.json({ error: "not found", code: "NOT_FOUND" }, 404);

  await recalculateQuote(orgId, quoteId);
  return c.json({ ok: true });
});

routes.patch("/quotes/:id/status", requireWrite(), async (c) => {
  const orgId = c.get("organizationId");
  const parsed = quoteStatusSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid body", code: "BAD_REQUEST", details: parsed.error.issues }, 400);
  }

  const { status } = parsed.data;

  const [quote] = await db
    .update(quotes)
    .set({
      status,
      acceptedAt: status === "accepted" ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(and(eq(quotes.id, c.req.param("id")), eq(quotes.organizationId, orgId)))
    .returning();

  if (!quote) return c.json({ error: "not found", code: "NOT_FOUND" }, 404);

  if (status === "sent") {
    // Rendering is slow and can fail; hand it to BullMQ rather than blocking
    // the request on ReportLab.
    await queuePdf({
      organizationId: orgId,
      documentType: "quote",
      entityId: quote.id,
      entityNumber: quote.quoteNumber,
      amount: Number(quote.total),
    });
  }

  if (status === "accepted") {
    await publish("quote.accepted", orgId, {
      quoteId: quote.id,
      quoteNumber: quote.quoteNumber,
      total: quote.total,
      currency: quote.currency,
      accountId: quote.accountId ?? "",
      dealId: quote.dealId ?? "",
    });
  }

  return c.json({ quote });
});

function computeLine(d: {
  quantity: string;
  unitPrice: string;
  discountPct: string;
  taxRate: string;
}) {
  const gross = Number(d.quantity) * Number(d.unitPrice);
  const discount = gross * (Number(d.discountPct) / 100);
  const net = gross - discount;
  const tax = net * (Number(d.taxRate) / 100);
  return { gross, discount, net, tax, total: net + tax };
}

/**
 * Recompute a quote's money columns from its lines.
 *
 * Totals are derived, never client-supplied, so the header can never drift
 * from the lines it is a summary of.
 */
async function recalculateQuote(organizationId: string, quoteId: string) {
  const lines = await db
    .select()
    .from(quoteLineItems)
    .where(
      and(
        eq(quoteLineItems.quoteId, quoteId),
        eq(quoteLineItems.organizationId, organizationId),
      ),
    );

  let subtotal = 0;
  let discountTotal = 0;
  let taxTotal = 0;

  for (const line of lines) {
    const c = computeLine(line);
    subtotal += c.gross;
    discountTotal += c.discount;
    taxTotal += c.tax;
  }

  await db
    .update(quotes)
    .set({
      subtotal: subtotal.toFixed(2),
      discountTotal: discountTotal.toFixed(2),
      taxTotal: taxTotal.toFixed(2),
      total: (subtotal - discountTotal + taxTotal).toFixed(2),
      updatedAt: new Date(),
    })
    .where(and(eq(quotes.id, quoteId), eq(quotes.organizationId, organizationId)));
}

// =============================================================================
// Dashboard aggregates
// =============================================================================

/**
 * Backs the ops dashboard's KPI tiles and pipeline chart, replacing the
 * hardcoded figures the page used to render.
 */
routes.get("/summary", async (c) => {
  const orgId = c.get("organizationId");
  const scoped = eq(deals.organizationId, orgId);

  const [byStage, totals, leadCounts, accountCount, openActivities, monthly] =
    await Promise.all([
      db
        .select({
          stage: deals.stage,
          count: count(),
          value: sum(deals.amount).mapWith(Number),
        })
        .from(deals)
        .where(scoped)
        .groupBy(deals.stage),

      db
        .select({
          openValue: sql<number>`COALESCE(SUM(CASE WHEN stage NOT IN ('closed_won','closed_lost') THEN amount ELSE 0 END), 0)::float`,
          wonValue: sql<number>`COALESCE(SUM(CASE WHEN stage = 'closed_won' THEN amount ELSE 0 END), 0)::float`,
          openCount: sql<number>`COUNT(*) FILTER (WHERE stage NOT IN ('closed_won','closed_lost'))::int`,
          wonCount: sql<number>`COUNT(*) FILTER (WHERE stage = 'closed_won')::int`,
        })
        .from(deals)
        .where(scoped),

      db
        .select({ status: leads.status, count: count() })
        .from(leads)
        .where(eq(leads.organizationId, orgId))
        .groupBy(leads.status),

      db
        .select({ total: count() })
        .from(accounts)
        .where(eq(accounts.organizationId, orgId)),

      db
        .select({ total: count() })
        .from(activities)
        .where(
          and(
            eq(activities.organizationId, orgId),
            sql`${activities.completedAt} IS NULL`,
          ),
        ),

      // Six months of won revenue for the dashboard chart.
      db
        .select({
          month: sql<string>`to_char(date_trunc('month', ${deals.closedAt}), 'YYYY-MM')`,
          value: sql<number>`COALESCE(SUM(${deals.amount}), 0)::float`,
        })
        .from(deals)
        .where(
          and(
            scoped,
            eq(deals.stage, "closed_won"),
            sql`${deals.closedAt} > now() - interval '6 months'`,
          ),
        )
        .groupBy(sql`date_trunc('month', ${deals.closedAt})`)
        .orderBy(sql`date_trunc('month', ${deals.closedAt})`),
    ]);

  return c.json({
    pipeline: byStage,
    totals: totals[0] ?? { openValue: 0, wonValue: 0, openCount: 0, wonCount: 0 },
    leads: leadCounts,
    accounts: accountCount[0]?.total ?? 0,
    openActivities: openActivities[0]?.total ?? 0,
    revenueByMonth: monthly,
  });
});
