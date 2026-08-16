import { useNavigate } from "react-router";
import type { Route } from "./+types/finance.invoices";
import { api } from "~/lib/api";
import { appContext } from "~/lib/session";
import { createResource, loadResourceList } from "~/lib/resource";
import { ResourcePage, type FormField } from "~/components/resource-page";
import { Badge, Stat, StatusBadge } from "~/components/ui";
import { date, money } from "~/lib/format";

interface Invoice {
  id: string;
  invoice_number: string;
  order_id: string | null;
  status: string;
  currency: string;
  total: number;
  amount_paid: number;
  amount_due: number;
  due_date: string;
  created_at: string;
}

interface Summary {
  invoice_count: number;
  invoiced: number;
  collected: number;
  outstanding: number;
  overdue_count: number;
  overdue_amount: number;
}

const ENDPOINT = "/api/v1/finance/invoices";

const CREATE_FIELDS: FormField[] = [
  { name: "account_id", label: "Account ID" },
  { name: "order_id", label: "Sales order ID", hint: "Optional; one invoice per order." },
  { name: "amount", label: "Amount", type: "number", required: true },
  { name: "due_in_days", label: "Payment terms (days)", type: "number", defaultValue: "30" },
  { name: "notes", label: "Notes", type: "textarea" },
];

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  await appContext();

  const [list, summary] = await Promise.all([
    loadResourceList<Invoice>(request, { endpoint: ENDPOINT, listKey: "invoices" }),
    // The tiles are supplementary; the table below still works without them.
    api.get<Summary>("/api/v1/finance/summary").catch(() => null),
  ]);

  return { ...list, summary };
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return createResource(request, { endpoint: ENDPOINT, fields: CREATE_FIELDS });
}

export default function Invoices({ loaderData, actionData }: Route.ComponentProps) {
  const navigate = useNavigate();
  const { rows, total, error, summary } = loaderData;

  const today = new Date().toISOString().slice(0, 10);

  return (
    <ResourcePage<Invoice>
      title="Invoices"
      description="Issuing posts the receivable; paying posts the cash. Both happen in the same transaction as the status change."
      domain="finance"
      rows={rows}
      total={total}
      error={error}
      actionData={actionData}
      searchable={false}
      filters={[
        {
          name: "status",
          label: "Statuses",
          options: [
            { value: "draft", label: "Draft" },
            { value: "issued", label: "Issued" },
            { value: "partially_paid", label: "Partially paid" },
            { value: "paid", label: "Paid" },
            { value: "overdue", label: "Overdue" },
          ],
        },
      ]}
      columns={[
        {
          key: "number",
          header: "Invoice",
          render: (r) => <span className="font-medium">{r.invoice_number}</span>,
        },
        { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
        {
          key: "total",
          header: "Total",
          align: "right",
          render: (r) => money(r.total, r.currency),
        },
        {
          key: "due",
          header: "Outstanding",
          align: "right",
          render: (r) =>
            r.amount_due > 0 ? (
              <span className="font-medium">{money(r.amount_due, r.currency)}</span>
            ) : (
              <span className="text-ink-3">—</span>
            ),
        },
        {
          key: "duedate",
          header: "Due",
          align: "right",
          render: (r) => (
            <span className="inline-flex items-center gap-1.5">
              {date(r.due_date)}
              {r.amount_due > 0 && r.due_date < today ? (
                <Badge tone="danger">Overdue</Badge>
              ) : null}
            </span>
          ),
        },
      ]}
      createFields={CREATE_FIELDS}
      onRowClick={(row) => void navigate(`/finance/invoices/${row.id}`)}
    >
      {summary ? (
        <div className="mb-1 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Invoiced" value={money(summary.invoiced)} />
          <Stat label="Collected" value={money(summary.collected)} tone="positive" />
          <Stat
            label="Outstanding"
            value={money(summary.outstanding)}
            hint={`${summary.invoice_count} invoices issued`}
          />
          <Stat
            label="Overdue"
            value={money(summary.overdue_amount)}
            hint={`${summary.overdue_count} past due`}
            tone={summary.overdue_amount > 0 ? "danger" : "neutral"}
          />
        </div>
      ) : null}
    </ResourcePage>
  );
}
