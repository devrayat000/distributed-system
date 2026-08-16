import { useNavigate } from "react-router";
import type { Route } from "./+types/crm.quotes";
import { createResource, loadResourceList } from "~/lib/resource";
import { ResourcePage, type FormField } from "~/components/resource-page";
import { StatusBadge } from "~/components/ui";
import { date, money } from "~/lib/format";

interface Quote {
  id: string;
  quoteNumber: string;
  status: string;
  currency: string;
  subtotal: string;
  taxTotal: string;
  total: string;
  validUntil: string | null;
  createdAt: string;
}

const ENDPOINT = "/api/v1/crm/quotes";

// Totals are derived from the line items, so a new quote is created empty and
// priced on its detail page.
const CREATE_FIELDS: FormField[] = [
  { name: "accountId", label: "Account ID", hint: "Optional." },
  { name: "dealId", label: "Deal ID", hint: "Optional; links the quote to a deal." },
  { name: "validUntil", label: "Valid until", type: "date" },
  { name: "notes", label: "Notes", type: "textarea" },
];

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  return loadResourceList<Quote>(request, {
    endpoint: ENDPOINT,
    listKey: "quotes",
    defaultSort: "created_at",
  });
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return createResource(request, { endpoint: ENDPOINT, fields: CREATE_FIELDS });
}

export default function Quotes({ loaderData, actionData }: Route.ComponentProps) {
  const navigate = useNavigate();

  return (
    <ResourcePage<Quote>
      title="Quotes"
      description="Priced proposals. Sending one queues a branded PDF; accepting one flows through to fulfilment."
      domain="crm"
      rows={loaderData.rows}
      total={loaderData.total}
      error={loaderData.error}
      actionData={actionData}
      defaultSort="created_at"
      filters={[
        {
          name: "status",
          label: "Statuses",
          options: [
            { value: "draft", label: "Draft" },
            { value: "sent", label: "Sent" },
            { value: "accepted", label: "Accepted" },
            { value: "rejected", label: "Rejected" },
            { value: "expired", label: "Expired" },
          ],
        },
      ]}
      columns={[
        {
          key: "number",
          header: "Quote",
          sortKey: "quote_number",
          render: (r) => <span className="font-medium">{r.quoteNumber}</span>,
        },
        { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
        { key: "subtotal", header: "Subtotal", align: "right", render: (r) => money(r.subtotal, r.currency) },
        { key: "tax", header: "Tax", align: "right", render: (r) => money(r.taxTotal, r.currency) },
        {
          key: "total",
          header: "Total",
          sortKey: "total",
          align: "right",
          render: (r) => <span className="font-medium">{money(r.total, r.currency)}</span>,
        },
        { key: "valid", header: "Valid until", align: "right", render: (r) => date(r.validUntil) },
      ]}
      createFields={CREATE_FIELDS}
      onRowClick={(row) => void navigate(`/crm/quotes/${row.id}`)}
    />
  );
}
