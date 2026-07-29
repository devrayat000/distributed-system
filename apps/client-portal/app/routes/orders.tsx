import * as React from "react";
import { api } from "~/lib/api";
import { DataTable } from "~/components/data-table";
import {
  Card,
  CardHeader,
  ErrorNote,
  PageHeader,
  StatusBadge,
} from "~/components/ui";
import { date, money } from "~/lib/format";

interface SalesOrder {
  id: string;
  order_number: string;
  status: string;
  currency: string;
  total_amount: number;
  fulfilled_at: string | null;
  created_at: string;
}

const STAGE_COPY: Record<string, string> = {
  draft: "We are preparing your order.",
  reserved: "Stock is reserved and awaiting despatch.",
  fulfilled: "Despatched. An invoice has been raised.",
};

export default function Orders() {
  const [orders, setOrders] = React.useState<SalesOrder[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await api.get<{ sales_orders: SalesOrder[] }>(
          "/api/v1/inventory/sales-orders",
          { limit: 100 },
        );
        setOrders(data.sales_orders ?? []);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div>
      <PageHeader
        title="Orders"
        description="Where each order has got to."
      />

      <ErrorNote error={error} />

      <Card>
        <CardHeader title="All orders" />
        <DataTable
          loading={loading}
          rows={orders}
          emptyTitle="No orders yet"
          emptyDescription="An order is raised when a quote is accepted or a deal closes."
          columns={[
            {
              key: "number",
              header: "Order",
              render: (r) => <span className="font-medium">{r.order_number}</span>,
            },
            {
              key: "status",
              header: "Status",
              render: (r) => (
                <div>
                  <StatusBadge status={r.status} />
                  <p className="mt-0.5 text-xs text-ink-3">
                    {STAGE_COPY[r.status] ?? ""}
                  </p>
                </div>
              ),
            },
            {
              key: "total",
              header: "Total",
              align: "right",
              render: (r) => money(r.total_amount, r.currency),
            },
            {
              key: "placed",
              header: "Placed",
              align: "right",
              render: (r) => date(r.created_at),
            },
            {
              key: "despatched",
              header: "Despatched",
              align: "right",
              render: (r) => date(r.fulfilled_at),
            },
          ]}
        />
      </Card>
    </div>
  );
}
