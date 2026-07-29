/**
 * End-to-end smoke test.
 *
 *     bun run smoke
 *
 * Asserts the whole chain rather than the pieces: that the gateway refuses an
 * unsigned request, that it refuses a forged tenant header, that one
 * organization cannot see another's rows, and that closing a deal really does
 * travel through inventory and finance to a rendered PDF.
 *
 * Exits non-zero on the first failure.
 */

const API = process.env.API_ORIGIN ?? "http://api.kabbo.localhost";

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? ` -- ${detail}` : ""}`);
  }
}

/** Each tenant gets its own cookie jar, which is the whole point of the isolation checks. */
class Session {
  cookies = "";

  private merge(response: Response) {
    for (const raw of response.headers.getSetCookie?.() ?? []) {
      const pair = raw.split(";")[0];
      if (!pair) continue;
      const name = pair.split("=")[0];
      const kept = this.cookies.split("; ").filter((c) => c && c.split("=")[0] !== name);
      kept.push(pair);
      this.cookies = kept.join("; ");
    }
  }

  async fetch(path: string, init: RequestInit & { body?: unknown } = {}) {
    const { body, ...rest } = init;
    const response = await fetch(`${API}${path}`, {
      ...rest,
      headers: {
        "Content-Type": "application/json",
        Cookie: this.cookies,
        ...(rest.headers as Record<string, string> | undefined),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.merge(response);
    return response;
  }

  async json<T>(path: string, init: RequestInit & { body?: unknown } = {}): Promise<T> {
    const response = await this.fetch(path, init);
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`${init.method ?? "GET"} ${path} -> ${response.status} ${text.slice(0, 200)}`);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  post<T>(path: string, body?: unknown) {
    return this.json<T>(path, { method: "POST", body });
  }

  patch<T>(path: string, body?: unknown) {
    return this.json<T>(path, { method: "PATCH", body });
  }

  /** Sign up (or sign in), create an organization, and mint a gateway token. */
  async bootstrap(label: string) {
    const email = `smoke-${label}-${Date.now()}@example.com`;
    const password = "smoke-password-123";

    await this.post("/api/v1/auth/sign-up/email", { name: label, email, password });

    const org = await this.post<{ id: string }>("/api/v1/auth/organization/create", {
      name: `Smoke ${label} ${Date.now()}`,
      slug: `smoke-${label}-${Math.random().toString(36).slice(2, 8)}`,
    });

    await this.post("/api/v1/auth/organization/set-active", { organizationId: org.id });
    await this.post("/api/v1/auth/jwt/refresh");

    return { email, organizationId: org.id };
  }
}

async function main() {
  console.log(`\nSmoke test against ${API}\n`);

  // --- gateway -------------------------------------------------------------
  console.log("Gateway");

  const anonymous = await fetch(`${API}/api/v1/crm/accounts`);
  check(
    "unsigned request is rejected",
    anonymous.status === 401 || anonymous.status === 403 || anonymous.status === 302,
    `got ${anonymous.status}`,
  );

  // The client controls this header; strip-identity-headers must blank it
  // before the JWT gate ever looks at the request.
  const forged = await fetch(`${API}/api/v1/crm/accounts`, {
    headers: { "X-Organization-Id": "org_someone_else" },
  });
  check(
    "forged X-Organization-Id is stripped",
    forged.status === 401 || forged.status === 403 || forged.status === 302,
    `got ${forged.status}`,
  );

  const jwks = await fetch(`${API}/.well-known/jwks.json`);
  const jwksBody = jwks.ok ? ((await jwks.json()) as { keys?: unknown[] }) : null;
  check(
    "JWKS is published with a key",
    jwks.ok && Array.isArray(jwksBody?.keys) && jwksBody!.keys!.length > 0,
    `status ${jwks.status}`,
  );

  // --- tenants -------------------------------------------------------------
  console.log("\nMulti-tenancy");

  const alpha = new Session();
  const beta = new Session();
  const alphaOrg = await alpha.bootstrap("alpha");
  await beta.bootstrap("beta");

  await alpha.post("/api/v1/crm/accounts", {
    name: "Alpha-only account",
    status: "active",
  });

  const alphaAccounts = await alpha.json<{ accounts: { name: string }[] }>(
    "/api/v1/crm/accounts",
  );
  check(
    "an organization sees its own records",
    alphaAccounts.accounts.some((a) => a.name === "Alpha-only account"),
  );

  const betaAccounts = await beta.json<{ accounts: { name: string }[] }>(
    "/api/v1/crm/accounts",
  );
  check(
    "an organization cannot see another's records",
    !betaAccounts.accounts.some((a) => a.name === "Alpha-only account"),
    `beta saw ${betaAccounts.accounts.length} accounts`,
  );

  // --- lead to cash --------------------------------------------------------
  console.log("\nLead to cash");

  const deal = await alpha.post<{ deal: { id: string } }>("/api/v1/crm/deals", {
    title: "Smoke test deal",
    amount: 12345,
  });

  await alpha.post("/api/v1/inventory/warehouses", {
    code: "SMOKE",
    name: "Smoke warehouse",
    is_default: true,
  });

  // Closing the deal publishes deal.closed_won. Nothing below tells inventory
  // to act -- if an order appears, the event bus carried it.
  await alpha.patch(`/api/v1/crm/deals/${deal.deal.id}/stage`, { stage: "closed_won" });
  check("deal closed as won", true);

  const order = await waitFor(
    async () => {
      const res = await alpha.json<{ sales_orders: { id: string; deal_id: string | null }[] }>(
        "/api/v1/inventory/sales-orders",
      );
      return res.sales_orders?.find((o) => o.deal_id === deal.deal.id) ?? null;
    },
    "sales order raised from deal.closed_won",
  );

  if (order) {
    // Fulfilment publishes order.fulfilled, which finance turns into a draft.
    await alpha.post(`/api/v1/inventory/sales-orders/${order.id}/fulfill`);
    check("order fulfilled", true);

    const invoice = await waitFor(
      async () => {
        const res = await alpha.json<{ invoices: { id: string; order_id: string | null; invoice_number: string }[] }>(
          "/api/v1/finance/invoices",
        );
        return res.invoices?.find((i) => i.order_id === order.id) ?? null;
      },
      "invoice drafted from order.fulfilled",
    );

    if (invoice) {
      await alpha.post(`/api/v1/finance/invoices/${invoice.id}/issue`);
      check("invoice issued", true);

      // --- ledger --------------------------------------------------------
      console.log("\nLedger");

      const ledger = await alpha.json<{
        trial_balance: { debit: number; credit: number; balanced: boolean };
      }>("/api/v1/finance/ledger");
      check(
        "trial balance is balanced after issuing",
        ledger.trial_balance.balanced,
        `debits ${ledger.trial_balance.debit}, credits ${ledger.trial_balance.credit}`,
      );

      await alpha.post(`/api/v1/finance/invoices/${invoice.id}/pay`, {
        payment_method: "bank_transfer",
      });

      const paid = await alpha.json<{ invoice: { status: string; amount_due: number } }>(
        `/api/v1/finance/invoices/${invoice.id}`,
      );
      check(
        "paying in full settles the invoice",
        paid.invoice.status === "paid" && paid.invoice.amount_due === 0,
        `status ${paid.invoice.status}, due ${paid.invoice.amount_due}`,
      );

      const afterPayment = await alpha.json<{
        trial_balance: { balanced: boolean };
      }>("/api/v1/finance/ledger");
      check("trial balance still balances after payment", afterPayment.trial_balance.balanced);

      // --- background jobs -------------------------------------------------
      console.log("\nBackground jobs (BullMQ)");

      await waitFor(
        async () => {
          const res = await alpha.json<{ documents: { status: string; entity_id: string }[] }>(
            "/api/v1/documents",
          );
          return (
            res.documents?.find(
              (d) => d.entity_id === invoice.id && d.status === "completed",
            ) ?? null
          );
        },
        "invoice PDF rendered by the Python BullMQ worker",
        20,
      );

      const queues = await alpha.json<{ queues: { name: string; counts: Record<string, number> }[] }>(
        "/api/v1/jobs/queues",
      );
      check(
        "job queues are reachable",
        Array.isArray(queues.queues) && queues.queues.length > 0,
        `${queues.queues?.length ?? 0} queues`,
      );
      check(
        "no jobs have failed",
        queues.queues.every((q) => (q.counts.failed ?? 0) === 0),
        queues.queues
          .filter((q) => (q.counts.failed ?? 0) > 0)
          .map((q) => `${q.name}=${q.counts.failed}`)
          .join(", "),
      );
    }
  }

  // --- validation ----------------------------------------------------------
  console.log("\nValidation");

  const bad = await alpha.fetch("/api/v1/crm/accounts", {
    method: "POST",
    body: { industry: "no name given" },
  });
  check("a request missing a required field is rejected", bad.status === 400, `got ${bad.status}`);

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed === 0 ? 0 : 1);
}

/** Events and jobs are asynchronous; poll rather than guess a sleep duration. */
async function waitFor<T>(
  probe: () => Promise<T | null>,
  name: string,
  attempts = 12,
): Promise<T | null> {
  for (let i = 0; i < attempts; i++) {
    try {
      const result = await probe();
      if (result) {
        check(name, true);
        return result;
      }
    } catch {
      // Keep polling: the service may still be settling.
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  check(name, false, `not observed after ${attempts}s`);
  return null;
}

main().catch((err) => {
  console.error("\nSmoke test crashed:", err instanceof Error ? err.message : err);
  console.error(
    "\nIs the stack up, and does your hosts file map *.kabbo.localhost to 127.0.0.1?",
  );
  process.exit(1);
});
