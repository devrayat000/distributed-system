# B2B Lead-to-Cash ERP &amp; CRM

A multi-tenant lead-to-cash platform built as polyglot microservices behind a
Traefik gateway, on one PostgreSQL instance with a schema per service domain.
The full design brief is in [PROJECT_SPEC.md](PROJECT_SPEC.md).

```
                    ┌──────────────────────────────────────────┐
  kabbo.localhost ──▶│                                          │
                     │            Traefik v3 gateway            │
portal.kabbo… ──────▶│  CORS · strip identity · rate limit ·    │
                     │  zero-hop ES256 JWT verification         │
  api.kabbo… ───────▶│                                          │
                     └───┬──────┬──────┬──────┬──────┬──────────┘
                         │      │      │      │      │
                      auth    crm  inventory finance documents
                     (Hono)  (Hono)   (Go)    (Go)  (FastAPI)
                         │      │      │      │      │
        ┌────────────────┴──────┴──────┴──────┴──────┴─────────┐
        │  PostgreSQL — auth_domain · crm_domain ·             │
        │  inventory_domain · finance_domain · document_domain │
        │  · jobs_domain   (one login role per schema)         │
        └──────────────────────────────────────────────────────┘

        Redis ── Streams (domain events) ── BullMQ (long-running jobs)
        MinIO ── rendered PDFs and exports
```

## Running it

Three one-time prerequisites, then one command.

**1. Give the podman machine enough room.** Thirteen containers will not fit in
the 2 GiB default:

```
podman machine stop
podman machine set --memory 4096 --cpus 4
podman machine start
```

**2. Resolve the hostnames.** Windows does not resolve `*.localhost`
automatically. Add to `C:\Windows\System32\drivers\etc\hosts` (as
administrator):

```
127.0.0.1 kabbo.localhost api.kabbo.localhost portal.kabbo.localhost
```

**3. First boot needs network access.** Traefik fetches and compiles the JWT
plugin from GitHub the first time it starts.

```
podman compose up -d --build
```

| | |
|---|---|
| Ops dashboard | http://kabbo.localhost |
| Client portal | http://portal.kabbo.localhost |
| API | http://api.kabbo.localhost |
| Traefik dashboard | http://localhost:8080 |
| MinIO console | http://localhost:9001 (`minioadmin` / `minioadmin`) |

Sign up on the dashboard, create an organization, and you have a working —
empty — system. For something to look at:

```
bun run seed     # demo org, accounts, deals, stock, and a full lead-to-cash run
bun run smoke    # asserts the chain end to end, exits non-zero on failure
```

`seed` is never run automatically. An empty system is the honest default, and
both scripts drive the real HTTP surface rather than writing to Postgres, so
everything they create has been through the same validation and the same events
as a record created by hand.

## How the pieces fit

### Tenancy

Every business table carries `organization_id NOT NULL` with an index, and
every query filters on it. The value is never taken from the client: Traefik
blanks any `X-Organization-Id` on the way in, then rewrites it from the
verified `org_id` claim. A downstream service that does not receive the header
returns 401.

Each service also logs in as its own PostgreSQL role, whose `search_path` is
pinned to its own schema. A cross-schema join is not merely discouraged — the
role has no grant that would allow it.

### Authentication — zero-hop JWT

Better-Auth issues an opaque session cookie; Traefik verifies a signed JWT.
`POST /api/v1/auth/jwt/refresh` bridges the two: it trades a valid session for
a 10-minute ES256 token and parks it in an HttpOnly cookie on the parent
domain. Traefik verifies the signature in memory against a JWKS it prefetched,
so there is no per-request call to the auth service, and maps the claims onto
request headers.

The frontends refresh at 8 minutes, again after switching organizations
(`org_id` and `org_role` are baked into the token), and once more on any 401
before giving up.

### Events and jobs

Two mechanisms, split by what they are for:

- **Events — Redis Streams.** Facts that already happened, fanned out to
  consumer groups. Go, Python and Node can all read a stream, which is what
  makes this work across the polyglot services.
- **Jobs — BullMQ.** Long-running work with one owner, retries, backoff,
  progress and scheduling.

| Queue | Drained by | Work |
|---|---|---|
| `pdf:generate` | document-worker (Python) | Branded invoice and quote PDFs |
| `report:build` | document-worker (Python) | AR aging, pipeline, stock valuation |
| `document:gc` | document-worker (Python) | Retention sweep |
| `notification:send` | jobs-service (Node) | Notification outbox |
| `maintenance` | jobs-service (Node) | Repeatable/cron work |

Node services talk to BullMQ directly. Python uses the official `bullmq` PyPI
client, so both halves share the same queues and the same default key prefix.
Go has no BullMQ client, so the Go services `POST /internal/queues/:queue/jobs`
on jobs-service — an endpoint deliberately not routed through Traefik.

The lead-to-cash chain, end to end:

```
deal closed won ──event──▶ inventory opens a sales order
order fulfilled ──event──▶ finance drafts an invoice
invoice issued  ──job────▶ document worker renders the PDF
```

Both consumers are idempotent through unique indexes, because a consumer group
redelivers.

### Money

The ledger is genuinely double-entry. Entries are append-only, a CHECK keeps
each row one-sided, and the writer refuses to persist an unbalanced group.
Issuing, paying and crediting each post their entries in the same transaction
as the state change, so an invoice cannot be marked paid without the cash entry
that explains it. `/api/v1/finance/ledger` returns a live trial balance.

## Repository layout

```
apps/
  ops-dashboard/     internal operations app  (React Router SPA)
  client-portal/     customer-facing portal   (React Router SPA)
services/
  auth/              Hono + Better-Auth  · auth_domain
  crm/               Hono + Drizzle      · crm_domain
  inventory/         Go + chi            · inventory_domain
  finance/           Go + chi            · finance_domain
  document/          FastAPI + uv        · document_domain
  jobs/              Hono + BullMQ       · jobs_domain
proxy/               Traefik static and dynamic configuration
scripts/
  init-schemas.sql   schemas, roles and grants (runs on first DB boot)
  seed.ts            demo data
  smoke.ts           end-to-end assertions
```

## Working on it

```
bun install
bun run dev          # every Node service and both apps, via turbo
bun run typecheck
bun run build
```

Go and Python are outside the Bun workspace:

```
cd services/inventory && go build ./...
cd services/finance   && go build ./...
cd services/document  && uv sync && uv run python -m app.main
```

Each service applies its own DDL at boot and refuses to serve traffic until its
tables exist, so there is no separate migration step and no ordering dance with
compose. The `*_domain` schemas themselves come from
`scripts/init-schemas.sql`, which PostgreSQL runs once on an empty data volume.

## Local-development compromises

Called out rather than buried:

- Plain HTTP throughout, and development credentials committed in
  `compose.yaml` and `scripts/init-schemas.sql`.
- No mail transport. Notifications are written to `jobs_domain.notifications`
  and logged; organization invitation links are logged by the auth service.
- No payment provider. Settling an invoice records the receipt directly.
