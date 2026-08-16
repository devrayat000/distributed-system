import { useNavigate } from "react-router";
import type { Route } from "./+types/inventory.orders";
import { createResource, loadResourceList } from "~/lib/resource";
import { ResourcePage, type FormField } from "~/components/resource-page";
import { StatusBadge } from "~/components/ui";
import { date, money } from "~/lib/format";

interface SalesOrder {
  id: string;
  order_number: string;
  deal_id: string | null;
  status: string;
  currency: string;
  total_amount: number;
  created_at: string;
}

const ENDPOINT = "/api/v1/inventory/sales-orders";

const CREATE_FIELDS: FormField[] = [
  { name: "account_id", label: "Account ID" },
  { name: "warehouse_id", label: "Warehouse ID" },
  { name: "currency", label: "Currency", defaultValue: "USD" },
];

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  return loadResourceList<SalesOrder>(request, {
    endpoint: ENDPOINT,
    listKey: "sales_orders",
  });
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return createResource(request, { endpoint: ENDPOINT, fields: CREATE_FIELDS });
}

export default function SalesOrders({ loaderData, actionData }: Route.ComponentProps) {
  const navigate = useNavigate();

  return (
    <ResourcePage<SalesOrder>
      title="Sales orders"
      description="Opened automatically when a deal closes won, then fulfilled to draw down stock and trigger invoicing."
      domain="inventory"
      rows={loaderData.rows}
      total={loaderData.total}
      error={loaderData.error}
      actionData={actionData}
      searchable={false}
      filters={[
        {
          name: "status",
          label: "Statuses",
          options: [
            { value: "draft", label: "Draft" },
            { value: "reserved", label: "Reserved" },
            { value: "fulfilled", label: "Fulfilled" },
          ],
        },
      ]}
      columns={[
        {
          key: "number",
          header: "Order",
          render: (r) => <span className="font-medium">{r.order_number}</span>,
        },
        {
          key: "deal",
          header: "Source deal",
          render: (r) =>
            r.deal_id ? (
              <span className="font-mono text-xs">{r.deal_id}</span>
            ) : (
              <span className="text-ink-3">Manual</span>
            ),
        },
        { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
        {
          key: "total",
          header: "Total",
          align: "right",
          render: (r) => money(r.total_amount, r.currency),
        },
        {
          key: "created",
          header: "Created",
          align: "right",
          render: (r) => date(r.created_at),
        },
      ]}
      createFields={CREATE_FIELDS}
      onRowClick={(row) => void navigate(`/inventory/orders/${row.id}`)}
    />
  );
}
