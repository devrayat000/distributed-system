/**
 * Demo data.
 *
 * Deliberately NOT run at boot -- an empty system is the honest default. Run
 * it by hand once the stack is up:
 *
 *     bun run seed
 *
 * It drives the real HTTP surface rather than writing to Postgres directly, so
 * every record it creates has been through the same validation, the same
 * tenant checks and the same event publishing as a record created by a human.
 * That also makes it a decent end-to-end exercise of the whole chain.
 */

const API = process.env.API_ORIGIN ?? "http://api.kabbo.localhost";

const DEMO_USER = {
  name: "Ada Lovelace",
  email: process.env.SEED_EMAIL ?? "ada@acme.example",
  password: process.env.SEED_PASSWORD ?? "demo-password-123",
};

const ORG_NAME = process.env.SEED_ORG ?? "Acme Industrial";

// Better-Auth issues an opaque session cookie; the gateway wants a JWT. Both
// are carried here so the script can talk to auth and to the domain services.
let cookies = "";

function mergeCookies(response: Response) {
  const set = response.headers.getSetCookie?.() ?? [];
  for (const raw of set) {
    const pair = raw.split(";")[0];
    if (!pair) continue;
    const name = pair.split("=")[0];
    const kept = cookies
      .split("; ")
      .filter((c) => c && c.split("=")[0] !== name);
    kept.push(pair);
    cookies = kept.join("; ");
  }
}

async function call<T>(
  path: string,
  init: RequestInit & { body?: unknown } = {},
): Promise<T> {
  const { body, ...rest } = init;
  const response = await fetch(`${API}${path}`, {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      Cookie: cookies,
      ...(rest.headers as Record<string, string> | undefined),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  mergeCookies(response);

  const text = await response.text();
  if (!response.ok) {
    throw new Error(
      `${init.method ?? "GET"} ${path} -> ${response.status} ${text.slice(0, 300)}`,
    );
  }
  return (text ? JSON.parse(text) : {}) as T;
}

const post = <T>(path: string, body?: unknown) =>
  call<T>(path, { method: "POST", body });
const patch = <T>(path: string, body?: unknown) =>
  call<T>(path, { method: "PATCH", body });
const get = <T>(path: string) => call<T>(path);

function log(step: string, detail = "") {
  console.log(`  ${step.padEnd(34)} ${detail}`);
}

async function main() {
  console.log(`\nSeeding ${API}\n`);

  // --- account -------------------------------------------------------------
  try {
    await post("/api/v1/auth/sign-up/email", DEMO_USER);
    log("created user", DEMO_USER.email);
  } catch {
    await post("/api/v1/auth/sign-in/email", {
      email: DEMO_USER.email,
      password: DEMO_USER.password,
    });
    log("signed in as", DEMO_USER.email);
  }

  // --- organization --------------------------------------------------------
  const orgs = await get<{ id: string; name: string }[]>(
    "/api/v1/auth/organization/list",
  );

  let orgId = orgs.find((o) => o.name === ORG_NAME)?.id;
  if (!orgId) {
    const created = await post<{ id: string }>("/api/v1/auth/organization/create", {
      name: ORG_NAME,
      slug: `${ORG_NAME.toLowerCase().replace(/\W+/g, "-")}-${Math.random()
        .toString(36)
        .slice(2, 6)}`,
    });
    orgId = created.id;
    log("created organization", ORG_NAME);
  } else {
    log("using organization", ORG_NAME);
  }

  await post("/api/v1/auth/organization/set-active", { organizationId: orgId });

  // org_id and org_role are claims inside the token, so it has to be minted
  // after the organization is active or every call below is unscoped.
  await post("/api/v1/auth/jwt/refresh");
  log("minted gateway token", orgId!);

  // --- CRM -----------------------------------------------------------------
  console.log("\nCRM");

  const accounts = await Promise.all(
    [
      { name: "Northwind Traders", industry: "Distribution", status: "active" },
      { name: "Globex Manufacturing", industry: "Manufacturing", status: "active" },
      { name: "Initech Systems", industry: "Software", status: "prospect" },
    ].map((body) =>
      post<{ account: { id: string; name: string } }>("/api/v1/crm/accounts", body),
    ),
  );
  log("accounts", String(accounts.length));

  await Promise.all(
    accounts.map((a, i) =>
      post("/api/v1/crm/contacts", {
        accountId: a.account.id,
        firstName: ["Grace", "Alan", "Katherine"][i],
        lastName: ["Hopper", "Turing", "Johnson"][i],
        email: `contact${i + 1}@example.com`,
        title: "Head of Operations",
        isPrimary: true,
      }),
    ),
  );
  log("contacts", "3");

  const leads = await Promise.all(
    [
      { name: "Rosalind Franklin", email: "rosalind@umbrella.example", company: "Umbrella Logistics", source: "referral", score: 78 },
      { name: "Charles Babbage", email: "charles@stark.example", company: "Stark Components", source: "event", score: 55 },
    ].map((body) => post<{ lead: { id: string } }>("/api/v1/crm/leads", body)),
  );
  log("leads", String(leads.length));

  // One conversion, so the account/contact/deal path is exercised too.
  const converted = await post<{ deal?: { id: string } }>(
    `/api/v1/crm/leads/${leads[0]!.lead.id}/convert`,
    { createDeal: true, dealTitle: "Umbrella Logistics rollout", dealAmount: 64000 },
  );
  log("converted lead", converted.deal?.id ?? "");

  const deals = await Promise.all(
    [
      { title: "Northwind annual renewal", amount: 85000, stage: "negotiation", probability: 70, accountId: accounts[0]!.account.id },
      { title: "Globex line expansion", amount: 142000, stage: "proposal", probability: 45, accountId: accounts[1]!.account.id },
      { title: "Initech pilot", amount: 23500, stage: "qualification", probability: 20, accountId: accounts[2]!.account.id },
    ].map((body) => post<{ deal: { id: string; title: string } }>("/api/v1/crm/deals", body)),
  );
  log("deals", String(deals.length));

  // --- inventory -----------------------------------------------------------
  console.log("\nInventory");

  const warehouse = await post<{ warehouse: { id: string } }>(
    "/api/v1/inventory/warehouses",
    { code: "MAIN", name: "Main warehouse", is_default: true },
  );
  log("warehouse", "MAIN");

  const products = await Promise.all(
    [
      { sku: "WID-100", name: "Widget, standard", category: "Widgets", price: 45, cost: 22, reorder_point: 50 },
      { sku: "WID-200", name: "Widget, heavy duty", category: "Widgets", price: 120, cost: 61, reorder_point: 25 },
      { sku: "SVC-010", name: "Installation service", category: "Services", price: 850, cost: 400, reorder_point: 0 },
    ].map((body) => post<{ product: { id: string; sku: string } }>("/api/v1/inventory/products", body)),
  );
  log("products", String(products.length));

  await Promise.all(
    products.map((p, i) =>
      post("/api/v1/inventory/stock", {
        product_id: p.product.id,
        warehouse_id: warehouse.warehouse.id,
        // The third product lands below its reorder point on purpose, so the
        // low-stock path has something to show.
        quantity: [400, 180, 5][i],
      }),
    ),
  );
  log("stock booked in", "3 products");

  await post("/api/v1/inventory/suppliers", {
    name: "Consolidated Parts",
    email: "orders@consolidated.example",
    lead_time_days: 10,
  });
  log("supplier", "Consolidated Parts");

  // --- the lead-to-cash chain ---------------------------------------------
  console.log("\nLead to cash");

  // Closing this deal publishes deal.closed_won; inventory picks it up and
  // opens a sales order without anything here asking it to.
  await patch(`/api/v1/crm/deals/${deals[0]!.deal.id}/stage`, { stage: "closed_won" });
  log("closed deal as won", deals[0]!.deal.title);

  await new Promise((r) => setTimeout(r, 1500));

  const orders = await get<{ sales_orders: { id: string; order_number: string }[] }>(
    "/api/v1/inventory/sales-orders",
  );
  const order = orders.sales_orders?.[0];

  if (order) {
    log("order raised by event", order.order_number);

    // Fulfilment publishes order.fulfilled; finance drafts the invoice.
    await post(`/api/v1/inventory/sales-orders/${order.id}/fulfill`);
    log("fulfilled order", order.order_number);

    await new Promise((r) => setTimeout(r, 1500));

    const invoices = await get<{ invoices: { id: string; invoice_number: string }[] }>(
      "/api/v1/finance/invoices",
    );
    const invoice = invoices.invoices?.[0];

    if (invoice) {
      log("invoice drafted by event", invoice.invoice_number);

      // Issuing posts the ledger entry and queues the PDF render.
      await post(`/api/v1/finance/invoices/${invoice.id}/issue`);
      log("issued invoice", invoice.invoice_number);
    } else {
      log("invoice", "not drafted yet -- check finance-service logs");
    }
  } else {
    log("order", "not raised yet -- check inventory-service logs");
  }

  // --- a quote to review in the portal -------------------------------------
  const quote = await post<{ quote: { id: string; quoteNumber: string } }>(
    "/api/v1/crm/quotes",
    { accountId: accounts[1]!.account.id, dealId: deals[1]!.deal.id },
  );
  await post(`/api/v1/crm/quotes/${quote.quote.id}/lines`, {
    description: "Widget, heavy duty",
    skuCode: "WID-200",
    quantity: 40,
    unitPrice: 120,
    taxRate: 20,
  });
  await post(`/api/v1/crm/quotes/${quote.quote.id}/lines`, {
    description: "Installation service",
    skuCode: "SVC-010",
    quantity: 1,
    unitPrice: 850,
    taxRate: 20,
  });
  await patch(`/api/v1/crm/quotes/${quote.quote.id}/status`, { status: "sent" });
  log("sent quote", quote.quote.quoteNumber);

  console.log(`
Done.

  Ops dashboard   http://kabbo.localhost
  Client portal   http://portal.kabbo.localhost
  Sign in         ${DEMO_USER.email} / ${DEMO_USER.password}
`);
}

main().catch((err) => {
  console.error("\nSeed failed:", err instanceof Error ? err.message : err);
  console.error(
    "\nIs the stack up, and does your hosts file map *.kabbo.localhost to 127.0.0.1?",
  );
  process.exit(1);
});
