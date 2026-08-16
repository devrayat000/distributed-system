import type { Route } from "./+types/finance.credit-notes";
import { createResource, loadResourceList } from "~/lib/resource";
import { ResourcePage, type FormField } from "~/components/resource-page";
import { date, money } from "~/lib/format";

interface CreditNote {
  id: string;
  credit_number: string;
  invoice_id: string | null;
  amount: number;
  reason: string | null;
  created_at: string;
}

const ENDPOINT = "/api/v1/finance/credit-notes";

const CREATE_FIELDS: FormField[] = [
  { name: "invoice_id", label: "Invoice ID" },
  { name: "amount", label: "Amount", type: "number", required: true },
  { name: "reason", label: "Reason", type: "textarea" },
];

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  return loadResourceList<CreditNote>(request, {
    endpoint: ENDPOINT,
    listKey: "credit_notes",
  });
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return createResource(request, { endpoint: ENDPOINT, fields: CREATE_FIELDS });
}

export default function CreditNotes({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <ResourcePage<CreditNote>
      title="Credit notes"
      description="Reduces a receivable, posting the mirror of the original invoice entry."
      domain="finance"
      rows={loaderData.rows}
      total={loaderData.total}
      error={loaderData.error}
      actionData={actionData}
      searchable={false}
      columns={[
        {
          key: "number",
          header: "Credit note",
          render: (r) => <span className="font-medium">{r.credit_number}</span>,
        },
        {
          key: "invoice",
          header: "Against invoice",
          render: (r) => (
            <span className="font-mono text-xs">{r.invoice_id ?? "—"}</span>
          ),
        },
        { key: "amount", header: "Amount", align: "right", render: (r) => money(r.amount) },
        { key: "reason", header: "Reason", render: (r) => r.reason ?? "—" },
        {
          key: "created",
          header: "Issued",
          align: "right",
          render: (r) => date(r.created_at),
        },
      ]}
      createFields={CREATE_FIELDS}
    />
  );
}
