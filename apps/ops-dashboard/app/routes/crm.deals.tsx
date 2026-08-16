import {
  Link,
  useFetcher,
  useLocation,
  useSearchParams,
} from "react-router";
import type { Route } from "./+types/crm.deals";
import { actionError, api, withError } from "~/lib/api";
import { appContext } from "~/lib/session";
import { canWrite } from "~/lib/auth-client";
import { createResource, withoutParam, withParam } from "~/lib/resource";
import { useOrg } from "~/components/org-context";
import { CreateModal, type FormField } from "~/components/resource-page";
import { DataTable, type Column } from "~/components/data-table";
import {
  buttonClass,
  Card,
  CardHeader,
  ErrorNote,
  PageHeader,
  Select,
  StatusBadge,
} from "~/components/ui";
import { date, money, number } from "~/lib/format";

const STAGES = [
  { value: "qualification", label: "Qualification" },
  { value: "proposal", label: "Proposal" },
  { value: "negotiation", label: "Negotiation" },
  { value: "closed_won", label: "Closed won" },
  { value: "closed_lost", label: "Closed lost" },
] as const;

const OPEN_STAGES = STAGES.filter((s) => !s.value.startsWith("closed_"));

interface Deal {
  id: string;
  title: string;
  amount: string;
  currency: string;
  stage: string;
  probability: number;
  accountId: string | null;
  expectedCloseDate: string | null;
  createdAt: string;
}

const ENDPOINT = "/api/v1/crm/deals";

const CREATE_FIELDS: FormField[] = [
  { name: "title", label: "Title", required: true, placeholder: "Enterprise plan renewal" },
  { name: "amount", label: "Amount", type: "number", required: true },
  { name: "accountId", label: "Account ID", hint: "Optional; links the deal to an account." },
  { name: "probability", label: "Probability", type: "number", defaultValue: "10" },
  { name: "expectedCloseDate", label: "Expected close", type: "date" },
];

export async function clientLoader() {
  await appContext();

  return withError<{ deals: Deal[] }>({ deals: [] }, async () => {
    const data = await api.get<{ deals: Deal[] }>(ENDPOINT, {
      limit: 500,
      sort: "amount",
      order: "desc",
    });
    return { deals: data.deals ?? [] };
  });
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.clone().formData();

  /**
   * Stage changes go through the dedicated endpoint, never a generic PATCH.
   * That is what keeps deal.closed_won firing exactly once, so inventory never
   * opens two sales orders for the same deal.
   */
  if (form.get("intent") === "move-stage") {
    try {
      await api.patch(`${ENDPOINT}/${String(form.get("id"))}/stage`, {
        stage: String(form.get("stage")),
      });
    } catch (err) {
      return actionError(err);
    }
    return null;
  }

  return createResource(request, { endpoint: ENDPOINT, fields: CREATE_FIELDS });
}

export default function Deals({ loaderData, actionData }: Route.ComponentProps) {
  const { role } = useOrg();
  const writable = canWrite("crm", role);

  const location = useLocation();
  const [searchParams] = useSearchParams();
  const fetcher = useFetcher();

  const view = searchParams.get("view") === "table" ? "table" : "board";
  const creating = searchParams.has("new");

  // The board must not flicker back to the old column while the request is in
  // flight, so the in-flight submission is folded into the rendered list.
  const moving = fetcher.formData;
  const deals = moving
    ? loaderData.deals.map((d) =>
        d.id === moving.get("id") ? { ...d, stage: String(moving.get("stage")) } : d,
      )
    : loaderData.deals;

  const moveStage = (id: string, stage: string) =>
    void fetcher.submit({ intent: "move-stage", id, stage }, { method: "post" });

  const columns: Column<Deal>[] = [
    { key: "title", header: "Deal", render: (r) => <span className="font-medium">{r.title}</span> },
    { key: "amount", header: "Amount", align: "right", render: (r) => money(r.amount, r.currency) },
    { key: "stage", header: "Stage", render: (r) => <StatusBadge status={r.stage} /> },
    { key: "probability", header: "Probability", align: "right", render: (r) => `${r.probability}%` },
    { key: "close", header: "Expected close", align: "right", render: (r) => date(r.expectedCloseDate) },
    {
      key: "move",
      header: "Move to",
      align: "right",
      render: (r) =>
        writable ? (
          <Select
            className="h-7 w-auto text-xs"
            aria-label={`Change stage for ${r.title}`}
            value={r.stage}
            onChange={(e) => moveStage(r.id, e.target.value)}
          >
            {STAGES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        ) : null,
    },
  ];

  const openValue = deals
    .filter((d) => !d.stage.startsWith("closed_"))
    .reduce((sum, d) => sum + Number(d.amount), 0);
  const wonValue = deals
    .filter((d) => d.stage === "closed_won")
    .reduce((sum, d) => sum + Number(d.amount), 0);

  return (
    <div>
      <PageHeader
        title="Deals"
        description="The sales pipeline. Closing a deal as won opens a sales order downstream."
        actions={
          <>
            <Link
              to={viewHref(location.pathname, searchParams, "board")}
              className={buttonClass({
                variant: view === "board" ? "secondary" : "ghost",
              })}
            >
              Board
            </Link>
            <Link
              to={viewHref(location.pathname, searchParams, "table")}
              className={buttonClass({
                variant: view === "table" ? "secondary" : "ghost",
              })}
            >
              Table
            </Link>
            {writable ? (
              <Link
                to={`${location.pathname}?${withParam(searchParams, "new", "1")}`}
                className={buttonClass({ variant: "primary" })}
              >
                New deal
              </Link>
            ) : null}
          </>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Card className="p-3">
          <p className="text-xs text-ink-2">Open pipeline</p>
          <p className="mt-1 text-lg font-semibold">{money(openValue)}</p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-ink-2">Closed won</p>
          <p className="mt-1 text-lg font-semibold text-positive">{money(wonValue)}</p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-ink-2">Deals tracked</p>
          <p className="mt-1 text-lg font-semibold">{number(deals.length)}</p>
        </Card>
      </div>

      <ErrorNote error={loaderData.error ?? fetcher.data?.error} />

      {view === "board" ? (
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          {OPEN_STAGES.map((stage) => {
            const inStage = deals.filter((d) => d.stage === stage.value);
            const total = inStage.reduce((sum, d) => sum + Number(d.amount), 0);

            return (
              <Card key={stage.value}>
                <CardHeader
                  title={stage.label}
                  description={`${inStage.length} · ${money(total)}`}
                />
                <div className="space-y-2 p-3">
                  {inStage.length === 0 ? (
                    <p className="py-4 text-center text-xs text-ink-3">
                      Nothing at this stage.
                    </p>
                  ) : (
                    inStage.map((deal) => (
                      <div
                        key={deal.id}
                        className="rounded-md border border-line bg-surface-2 p-2.5"
                      >
                        <p className="text-sm font-medium">{deal.title}</p>
                        <p className="mt-0.5 text-xs text-ink-2">
                          {money(deal.amount, deal.currency)} · {deal.probability}%
                        </p>
                        {writable ? (
                          <Select
                            className="mt-2 h-7 text-xs"
                            aria-label={`Move ${deal.title}`}
                            value={deal.stage}
                            onChange={(e) => moveStage(deal.id, e.target.value)}
                          >
                            {STAGES.map((s) => (
                              <option key={s.value} value={s.value}>
                                {s.label}
                              </option>
                            ))}
                          </Select>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="mt-3">
          <DataTable columns={columns} rows={deals} />
        </Card>
      )}

      {creating ? (
        <CreateModal
          title="New deal"
          fields={CREATE_FIELDS}
          actionData={actionData}
          closeTo={`${location.pathname}?${withoutParam(searchParams, "new")}`}
        />
      ) : null}
    </div>
  );
}

function viewHref(pathname: string, params: URLSearchParams, view: string) {
  return `${pathname}?${withParam(params, "view", view)}`;
}
