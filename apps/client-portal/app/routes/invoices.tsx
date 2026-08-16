import { Form, useNavigate, useNavigation, useSubmit } from "react-router";
import type { Route } from "./+types/invoices";
import { api, withError } from "~/lib/api";
import { appContext } from "~/lib/session";
import { DataTable } from "~/components/data-table";
import {
  Badge,
  Card,
  CardHeader,
  ErrorNote,
  PageHeader,
  Select,
  StatusBadge,
} from "~/components/ui";
import { date, money } from "~/lib/format";

interface Invoice {
  id: string;
  invoice_number: string;
  status: string;
  currency: string;
  total: number;
  amount_paid: number;
  amount_due: number;
  issue_date: string;
  due_date: string;
}

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  await appContext();

  // The filter lives in the URL, so it survives a reload and a shared link.
  const status = new URL(request.url).searchParams.get("status") ?? "";

  return withError<{ invoices: Invoice[]; status: string }>(
    { invoices: [], status },
    async () => {
      const data = await api.get<{ invoices: Invoice[] }>(
        "/api/v1/finance/invoices",
        { limit: 100, status: status || undefined },
      );
      return { invoices: data.invoices ?? [], status };
    },
  );
}

export default function Invoices({ loaderData }: Route.ComponentProps) {
  const { invoices, status, error } = loaderData;
  const navigate = useNavigate();
  const navigation = useNavigation();
  const submit = useSubmit();

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div>
      <PageHeader
        title="Invoices"
        description="Open one to see its lines, download the PDF, or pay it."
      />

      <ErrorNote error={error} />

      <Card>
        <CardHeader
          title="All invoices"
          action={
            <Form method="get">
              <Select
                name="status"
                className="h-8 w-auto"
                aria-label="Filter by status"
                defaultValue={status}
                onChange={(e) => void submit(e.currentTarget.form)}
              >
                <option value="">All statuses</option>
                <option value="issued">Issued</option>
                <option value="partially_paid">Partially paid</option>
                <option value="paid">Paid</option>
                <option value="overdue">Overdue</option>
              </Select>
            </Form>
          }
        />
        <DataTable
          loading={navigation.state === "loading"}
          rows={invoices}
          onRowClick={(row) => void navigate(`/invoices/${row.id}`)}
          emptyTitle="No invoices"
          emptyDescription="Invoices appear here once they have been issued to you."
          columns={[
            {
              key: "number",
              header: "Invoice",
              render: (r) => <span className="font-medium">{r.invoice_number}</span>,
            },
            {
              key: "status",
              header: "Status",
              render: (r) => <StatusBadge status={r.status} />,
            },
            {
              key: "total",
              header: "Total",
              align: "right",
              render: (r) => money(r.total, r.currency),
            },
            {
              key: "due",
              header: "Balance",
              align: "right",
              render: (r) =>
                r.amount_due > 0 ? (
                  <span className="font-medium">
                    {money(r.amount_due, r.currency)}
                  </span>
                ) : (
                  <span className="text-positive">Settled</span>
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
        />
      </Card>
    </div>
  );
}
