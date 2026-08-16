import type { Route } from "./+types/finance.payments";
import { createResource, loadResourceList } from "~/lib/resource";
import { ResourcePage, type FormField } from "~/components/resource-page";
import { Badge } from "~/components/ui";
import { dateTime, humanize, money } from "~/lib/format";

interface Payment {
  id: string;
  invoice_id: string;
  amount: number;
  payment_method: string;
  reference: string | null;
  received_at: string;
}

const ENDPOINT = "/api/v1/finance/payments";

const CREATE_FIELDS: FormField[] = [
  { name: "invoice_id", label: "Invoice ID", required: true },
  { name: "amount", label: "Amount", type: "number", required: true },
  {
    name: "payment_method",
    label: "Method",
    type: "select",
    defaultValue: "bank_transfer",
    options: [
      { value: "bank_transfer", label: "Bank transfer" },
      { value: "card", label: "Card" },
      { value: "cash", label: "Cash" },
      { value: "cheque", label: "Cheque" },
    ],
  },
  { name: "reference", label: "Reference" },
];

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  return loadResourceList<Payment>(request, {
    endpoint: ENDPOINT,
    listKey: "payments",
  });
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return createResource(request, { endpoint: ENDPOINT, fields: CREATE_FIELDS });
}

export default function Payments({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <ResourcePage<Payment>
      title="Payments"
      description="Every receipt posts its matching cash entry in the same transaction, so a payment cannot exist without the ledger line that explains it."
      domain="finance"
      rows={loaderData.rows}
      total={loaderData.total}
      error={loaderData.error}
      actionData={actionData}
      searchable={false}
      columns={[
        {
          key: "invoice",
          header: "Invoice",
          render: (r) => <span className="font-mono text-xs">{r.invoice_id}</span>,
        },
        {
          key: "amount",
          header: "Amount",
          align: "right",
          render: (r) => <span className="font-medium">{money(r.amount)}</span>,
        },
        {
          key: "method",
          header: "Method",
          render: (r) => <Badge>{humanize(r.payment_method)}</Badge>,
        },
        { key: "reference", header: "Reference", render: (r) => r.reference ?? "—" },
        {
          key: "received",
          header: "Received",
          align: "right",
          render: (r) => dateTime(r.received_at),
        },
      ]}
      createFields={CREATE_FIELDS}
    />
  );
}
