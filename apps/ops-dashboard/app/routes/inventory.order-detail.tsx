import * as React from "react";
import { Link, useParams } from "react-router";
import { api } from "~/lib/api";
import { canWrite } from "~/lib/auth-client";
import { useOrg } from "~/components/org-context";
import { DataTable } from "~/components/data-table";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorNote,
  PageHeader,
  Skeleton,
  StatusBadge,
} from "~/components/ui";
import { dateTime, money, number } from "~/lib/format";

interface OrderLine {
  id: string;
  sku: string | null;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

interface SalesOrder {
  id: string;
  order_number: string;
  deal_id: string | null;
  account_id: string | null;
  status: string;
  currency: string;
  total_amount: number;
  fulfilled_at: string | null;
  created_at: string;
  lines?: OrderLine[];
}

export default function OrderDetail() {
  const { id } = useParams();
  const { role } = useOrg();
  const writable = canWrite("inventory", role);

  const [order, setOrder] = React.useState<SalesOrder | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ sales_order: SalesOrder }>(
        `/api/v1/inventory/sales-orders/${id}`,
      );
      setOrder(data.sales_order);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function fulfill() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/v1/inventory/sales-orders/${id}/fulfill`);
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Skeleton className="h-64 w-full" />;
  if (!order) return <ErrorNote error={error ?? "Order not found."} />;

  return (
    <div>
      <Link to="/inventory/orders" className="text-xs text-accent hover:underline">
        ← All sales orders
      </Link>

      <PageHeader
        title={order.order_number}
        description={
          order.deal_id
            ? `Raised from deal ${order.deal_id}`
            : "Created manually"
        }
        actions={
          writable && order.status !== "fulfilled" ? (
            <Button variant="primary" onClick={fulfill} disabled={busy}>
              {busy ? "Fulfilling…" : "Fulfil order"}
            </Button>
          ) : null
        }
      />

      <ErrorNote error={error} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Lines"
            description="Fulfilling draws these quantities down from on-hand and releases their reservation."
          />
          <DataTable
            rows={order.lines ?? []}
            emptyTitle="No lines"
            columns={[
              {
                key: "description",
                header: "Description",
                render: (r) => (
                  <div>
                    <div>{r.description}</div>
                    {r.sku ? (
                      <div className="font-mono text-xs text-ink-3">{r.sku}</div>
                    ) : null}
                  </div>
                ),
              },
              { key: "qty", header: "Qty", align: "right", render: (r) => number(r.quantity) },
              {
                key: "unit",
                header: "Unit",
                align: "right",
                render: (r) => money(r.unit_price, order.currency),
              },
              {
                key: "total",
                header: "Total",
                align: "right",
                render: (r) => (
                  <span className="font-medium">
                    {money(r.line_total, order.currency)}
                  </span>
                ),
              },
            ]}
          />
        </Card>

        <Card>
          <CardHeader title="Summary" />
          <CardBody className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-ink-2">Status</span>
              <StatusBadge status={order.status} />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-2">Created</span>
              <span>{dateTime(order.created_at)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink-2">Fulfilled</span>
              <span>{order.fulfilled_at ? dateTime(order.fulfilled_at) : "—"}</span>
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
              <span className="text-ink-2">Total</span>
              <span className="text-base font-semibold">
                {money(order.total_amount, order.currency)}
              </span>
            </div>
            {order.status === "fulfilled" ? (
              <p className="pt-2 text-xs text-ink-3">
                Fulfilment published an event; finance has drafted the matching
                invoice.
              </p>
            ) : null}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
