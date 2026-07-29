import { useNavigate } from "react-router";
import { ResourcePage } from "~/components/resource-page";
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

export default function SalesOrders() {
  const navigate = useNavigate();

  return (
    <ResourcePage<SalesOrder>
      title="Sales orders"
      description="Opened automatically when a deal closes won, then fulfilled to draw down stock and trigger invoicing."
      endpoint="/api/v1/inventory/sales-orders"
      listKey="sales_orders"
      domain="inventory"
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
      createFields={[
        { name: "account_id", label: "Account ID" },
        { name: "warehouse_id", label: "Warehouse ID" },
        { name: "currency", label: "Currency", defaultValue: "USD" },
      ]}
      onRowClick={(row) => navigate(`/inventory/orders/${row.id}`)}
    />
  );
}
