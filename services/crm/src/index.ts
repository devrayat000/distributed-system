import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { eq, and } from "drizzle-orm";
import { db, ensureCrmSchema } from "./db.js";
import { accounts, leads, deals, activities } from "./schema.js";
import { publishDealClosedWon } from "./events.js";

const app = new Hono().basePath("/api/v1/crm");

// Downstream Tenant Enforcement Middleware
app.use("*", async (c, next) => {
  const orgId = c.req.header("X-Organization-Id");
  if (!orgId) {
    return c.json({ error: "Missing required header: X-Organization-Id" }, 401);
  }
  c.set("organizationId", orgId);
  await next();
});

// Accounts API
app.get("/accounts", async (c) => {
  const orgId = c.get("organizationId");
  const result = await db.select().from(accounts).where(eq(accounts.organizationId, orgId));
  return c.json({ accounts: result });
});

app.post("/accounts", async (c) => {
  const orgId = c.get("organizationId");
  const { name, industry } = await c.req.json();
  const id = `acc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  const inserted = await db.insert(accounts).values({
    id,
    organizationId: orgId,
    name,
    industry: industry || null,
  }).returning();

  return c.json({ account: inserted[0] }, 201);
});

// Leads API
app.get("/leads", async (c) => {
  const orgId = c.get("organizationId");
  const result = await db.select().from(leads).where(eq(leads.organizationId, orgId));
  return c.json({ leads: result });
});

app.post("/leads", async (c) => {
  const orgId = c.get("organizationId");
  const { name, email, status } = await c.req.json();
  const id = `lead_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  const inserted = await db.insert(leads).values({
    id,
    organizationId: orgId,
    name,
    email,
    status: status || "new",
  }).returning();

  return c.json({ lead: inserted[0] }, 201);
});

// Deals API
app.get("/deals", async (c) => {
  const orgId = c.get("organizationId");
  const result = await db.select().from(deals).where(eq(deals.organizationId, orgId));
  return c.json({ deals: result });
});

app.post("/deals", async (c) => {
  const orgId = c.get("organizationId");
  const { accountId, title, amount, status } = await c.req.json();
  const id = `deal_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const dealStatus = status || "qualification";

  const inserted = await db.insert(deals).values({
    id,
    organizationId: orgId,
    accountId: accountId || null,
    title,
    amount: String(amount || 0.00),
    status: dealStatus,
  }).returning();

  const deal = inserted[0];

  if (dealStatus === "closed_won") {
    await publishDealClosedWon({
      dealId: deal.id,
      organizationId: orgId,
      amount: Number(deal.amount),
      title: deal.title,
    });
  }

  return c.json({ deal }, 201);
});

app.patch("/deals/:id/status", async (c) => {
  const orgId = c.get("organizationId");
  const dealId = c.req.param("id");
  const { status } = await c.req.json();

  const updated = await db.update(deals)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(deals.id, dealId), eq(deals.organizationId, orgId)))
    .returning();

  if (updated.length === 0) {
    return c.json({ error: "Deal not found" }, 404);
  }

  const deal = updated[0];
  if (status === "closed_won") {
    await publishDealClosedWon({
      dealId: deal.id,
      organizationId: orgId,
      amount: Number(deal.amount),
      title: deal.title,
    });
  }

  return c.json({ deal });
});

const port = Number(process.env.PORT) || 3001;

async function start() {
  await ensureCrmSchema();
  serve(
    {
      fetch: app.fetch,
      port,
    },
    (info) => {
      console.log(`CRM Service running on http://localhost:${info.port}`);
    }
  );
}

start().catch(console.error);
