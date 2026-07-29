import * as React from "react";
import { api } from "~/lib/api";
import { canWrite } from "~/lib/auth-client";
import { useOrg } from "~/components/org-context";
import { CreateModal } from "~/components/resource-page";
import { DataTable, type Column } from "~/components/data-table";
import {
  Button,
  Card,
  CardHeader,
  ErrorNote,
  PageHeader,
  Select,
  Skeleton,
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

export default function Deals() {
  const { role } = useOrg();
  const writable = canWrite("crm", role);

  const [deals, setDeals] = React.useState<Deal[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  const [view, setView] = React.useState<"board" | "table">("board");
  const [creating, setCreating] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ deals: Deal[] }>("/api/v1/crm/deals", {
        limit: 500,
        sort: "amount",
        order: "desc",
      });
      setDeals(data.deals ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  /**
   * Stage changes go through the dedicated endpoint, never a generic PATCH.
   * That is what keeps deal.closed_won firing exactly once, so inventory never
   * opens two sales orders for the same deal.
   */
  async function moveStage(deal: Deal, stage: string) {
    // Optimistic: the board should not flicker back to the old column while
    // the request is in flight.
    setDeals((prev) => prev.map((d) => (d.id === deal.id ? { ...d, stage } : d)));
    try {
      await api.patch(`/api/v1/crm/deals/${deal.id}/stage`, { stage });
      await load();
    } catch (err) {
      setError(err);
      await load();
    }
  }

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
            onChange={(e) => void moveStage(r, e.target.value)}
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
            <Button
              variant={view === "board" ? "secondary" : "ghost"}
              onClick={() => setView("board")}
            >
              Board
            </Button>
            <Button
              variant={view === "table" ? "secondary" : "ghost"}
              onClick={() => setView("table")}
            >
              Table
            </Button>
            {writable ? (
              <Button variant="primary" onClick={() => setCreating(true)}>
                New deal
              </Button>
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

      <ErrorNote error={error} />

      {loading ? (
        <Skeleton className="mt-3 h-64 w-full" />
      ) : view === "board" ? (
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
                            onChange={(e) => void moveStage(deal, e.target.value)}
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

      <CreateModal
        open={creating}
        onClose={() => setCreating(false)}
        title="New deal"
        endpoint="/api/v1/crm/deals"
        onCreated={() => {
          setCreating(false);
          void load();
        }}
        fields={[
          { name: "title", label: "Title", required: true, placeholder: "Enterprise plan renewal" },
          { name: "amount", label: "Amount", type: "number", required: true },
          { name: "accountId", label: "Account ID", hint: "Optional; links the deal to an account." },
          { name: "probability", label: "Probability", type: "number", defaultValue: "10" },
          { name: "expectedCloseDate", label: "Expected close", type: "date" },
        ]}
      />
    </div>
  );
}
