import * as React from "react";
import { api } from "~/lib/api";
import { canWrite } from "~/lib/auth-client";
import { useOrg } from "~/components/org-context";
import { DataTable } from "~/components/data-table";
import { CreateModal } from "~/components/resource-page";
import {
  Button,
  Card,
  ErrorNote,
  PageHeader,
  StatusBadge,
} from "~/components/ui";
import { date, money } from "~/lib/format";

interface PurchaseOrder {
  id: string;
  po_number: string;
  supplier_id: string | null;
  warehouse_id: string | null;
  status: string;
  total_amount: number;
  expected_at: string | null;
  received_at: string | null;
  created_at: string;
}

export default function PurchaseOrders() {
  const { role } = useOrg();
  const writable = canWrite("inventory", role);

  const [rows, setRows] = React.useState<PurchaseOrder[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  const [creating, setCreating] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ purchase_orders: PurchaseOrder[] }>(
        "/api/v1/inventory/purchase-orders",
        { limit: 100 },
      );
      setRows(data.purchase_orders ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function receive(po: PurchaseOrder) {
    setError(null);
    try {
      await api.post(`/api/v1/inventory/purchase-orders/${po.id}/receive`);
      await load();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <div>
      <PageHeader
        title="Purchase orders"
        description="Incoming goods. Receiving one books its lines into the destination warehouse and writes the movement ledger."
        actions={
          writable ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              New purchase order
            </Button>
          ) : null
        }
      />

      <ErrorNote error={error} />

      <Card className="mt-3">
        <DataTable
          loading={loading}
          rows={rows}
          emptyTitle="No purchase orders"
          emptyDescription="Raise one against a supplier to bring stock in."
          columns={[
            {
              key: "number",
              header: "PO",
              render: (r) => <span className="font-medium">{r.po_number}</span>,
            },
            {
              key: "supplier",
              header: "Supplier",
              render: (r) => (
                <span className="font-mono text-xs">{r.supplier_id ?? "—"}</span>
              ),
            },
            { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
            {
              key: "total",
              header: "Total",
              align: "right",
              render: (r) => money(r.total_amount),
            },
            { key: "expected", header: "Expected", align: "right", render: (r) => date(r.expected_at) },
            {
              key: "receive",
              header: "",
              align: "right",
              render: (r) =>
                writable && r.status !== "received" ? (
                  <Button size="sm" variant="outline" onClick={() => void receive(r)}>
                    Receive
                  </Button>
                ) : r.received_at ? (
                  <span className="text-xs text-ink-3">{date(r.received_at)}</span>
                ) : null,
            },
          ]}
        />
      </Card>

      <CreateModal
        open={creating}
        onClose={() => setCreating(false)}
        title="New purchase order"
        endpoint="/api/v1/inventory/purchase-orders"
        onCreated={() => {
          setCreating(false);
          void load();
        }}
        fields={[
          { name: "supplier_id", label: "Supplier ID", required: true },
          {
            name: "warehouse_id",
            label: "Destination warehouse ID",
            required: true,
            hint: "Receiving books the lines into this warehouse.",
          },
          { name: "expected_at", label: "Expected date", type: "date" },
        ]}
      />
    </div>
  );
}
