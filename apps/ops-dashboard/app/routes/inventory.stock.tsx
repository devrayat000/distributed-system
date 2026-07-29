import * as React from "react";
import { api } from "~/lib/api";
import { canWrite } from "~/lib/auth-client";
import { useOrg } from "~/components/org-context";
import { DataTable } from "~/components/data-table";
import {
  Badge,
  Button,
  Card,
  ErrorNote,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Stat,
} from "~/components/ui";
import { money, number } from "~/lib/format";

interface StockRow {
  id: string;
  product_id: string;
  sku: string;
  product_name: string;
  warehouse_id: string;
  warehouse_code: string;
  quantity: number;
  reserved_quantity: number;
  available: number;
  reorder_point: number;
}

interface Summary {
  products: number;
  on_hand: number;
  reserved: number;
  available: number;
  low_stock: number;
  stock_value: number;
}

export default function Stock() {
  const { role } = useOrg();
  const writable = canWrite("inventory", role);

  const [rows, setRows] = React.useState<StockRow[]>([]);
  const [summary, setSummary] = React.useState<Summary | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  const [lowOnly, setLowOnly] = React.useState(false);
  const [action, setAction] = React.useState<null | {
    kind: "reserve" | "adjust";
    row: StockRow;
  }>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [stockRes, summaryRes] = await Promise.all([
        api.get<{ stock: StockRow[] }>("/api/v1/inventory/stock", {
          limit: 200,
          below_reorder: lowOnly ? "true" : undefined,
        }),
        api.get<Summary>("/api/v1/inventory/summary"),
      ]);
      setRows(stockRes.stock ?? []);
      setSummary(summaryRes);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [lowOnly]);

  React.useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <PageHeader
        title="Stock"
        description="On-hand and reserved quantities per warehouse. Reservations are serialised by a Postgres advisory lock, so two orders cannot claim the same unit."
        actions={
          <Button
            variant={lowOnly ? "secondary" : "ghost"}
            onClick={() => setLowOnly((v) => !v)}
          >
            {lowOnly ? "Showing low stock" : "Show low stock only"}
          </Button>
        }
      />

      {summary ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="On hand" value={number(summary.on_hand)} />
          <Stat
            label="Reserved"
            value={number(summary.reserved)}
            hint="Held against open orders"
            tone="warning"
          />
          <Stat label="Available" value={number(summary.available)} tone="positive" />
          <Stat
            label="Below reorder point"
            value={number(summary.low_stock)}
            hint={`Stock valued at ${money(summary.stock_value)}`}
            tone={summary.low_stock > 0 ? "danger" : "neutral"}
          />
        </div>
      ) : null}

      <ErrorNote error={error} />

      <Card className="mt-3">
        <DataTable
          loading={loading}
          rows={rows}
          emptyTitle="No stock records"
          emptyDescription="Add a product and a warehouse, then book in some quantity."
          columns={[
            {
              key: "sku",
              header: "Product",
              render: (r) => (
                <div>
                  <div className="font-medium">{r.product_name}</div>
                  <div className="font-mono text-xs text-ink-3">{r.sku}</div>
                </div>
              ),
            },
            { key: "wh", header: "Warehouse", render: (r) => r.warehouse_code },
            { key: "qty", header: "On hand", align: "right", render: (r) => number(r.quantity) },
            {
              key: "reserved",
              header: "Reserved",
              align: "right",
              render: (r) => (
                <span className={r.reserved_quantity > 0 ? "text-warning" : undefined}>
                  {number(r.reserved_quantity)}
                </span>
              ),
            },
            {
              key: "available",
              header: "Available",
              align: "right",
              render: (r) => (
                <span className="font-medium">{number(r.available)}</span>
              ),
            },
            {
              key: "status",
              header: "Status",
              render: (r) =>
                r.available <= r.reorder_point ? (
                  <Badge tone="danger">Reorder</Badge>
                ) : (
                  <Badge tone="positive">In stock</Badge>
                ),
            },
            {
              key: "actions",
              header: "",
              align: "right",
              render: (r) =>
                writable ? (
                  <div className="flex justify-end gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setAction({ kind: "reserve", row: r })}
                    >
                      Reserve
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setAction({ kind: "adjust", row: r })}
                    >
                      Adjust
                    </Button>
                  </div>
                ) : null,
            },
          ]}
        />
      </Card>

      <StockActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={() => {
          setAction(null);
          void load();
        }}
      />

      {writable ? <BookInCard onDone={load} /> : null}
    </div>
  );
}

function StockActionModal({
  action,
  onClose,
  onDone,
}: {
  action: null | { kind: "reserve" | "adjust"; row: StockRow };
  onClose: () => void;
  onDone: () => void;
}) {
  const [quantity, setQuantity] = React.useState("1");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    if (action) {
      setQuantity("1");
      setError(null);
    }
  }, [action]);

  if (!action) return null;
  const { kind, row } = action;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (kind === "reserve") {
        await api.post("/api/v1/inventory/stock/reserve", {
          product_id: row.product_id,
          warehouse_id: row.warehouse_id,
          quantity: Number(quantity),
        });
      } else {
        await api.post("/api/v1/inventory/stock", {
          product_id: row.product_id,
          warehouse_id: row.warehouse_id,
          quantity: Number(quantity),
        });
      }
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={kind === "reserve" ? `Reserve ${row.sku}` : `Adjust ${row.sku}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={busy}>
            {busy ? "Working…" : kind === "reserve" ? "Reserve" : "Apply"}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-ink-2">
        {kind === "reserve"
          ? `${number(row.available)} available in ${row.warehouse_code}. Reserving holds units without shipping them.`
          : `Adds to the on-hand quantity in ${row.warehouse_code}. Use a negative number to remove. Every change is written to the movement ledger.`}
      </p>

      <Field label="Quantity">
        <Input
          type="number"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          min={kind === "reserve" ? 1 : undefined}
        />
      </Field>

      <div className="mt-3">
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}

/** Books stock in for a product/warehouse pair that has no row yet. */
function BookInCard({ onDone }: { onDone: () => void }) {
  const [products, setProducts] = React.useState<{ id: string; sku: string; name: string }[]>([]);
  const [warehouses, setWarehouses] = React.useState<{ id: string; code: string }[]>([]);
  const [form, setForm] = React.useState({ product_id: "", warehouse_id: "", quantity: "" });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    void (async () => {
      try {
        const [p, w] = await Promise.all([
          api.get<{ products: typeof products }>("/api/v1/inventory/products", { limit: 200 }),
          api.get<{ warehouses: typeof warehouses }>("/api/v1/inventory/warehouses"),
        ]);
        setProducts(p.products ?? []);
        setWarehouses(w.warehouses ?? []);
      } catch {
        // Non-fatal: the card just stays empty if the lists cannot load.
      }
    })();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post("/api/v1/inventory/stock", {
        product_id: form.product_id,
        warehouse_id: form.warehouse_id,
        quantity: Number(form.quantity),
      });
      setForm({ product_id: "", warehouse_id: "", quantity: "" });
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (products.length === 0 || warehouses.length === 0) return null;

  return (
    <Card className="mt-4 p-4">
      <h2 className="mb-3 text-sm font-semibold">Book stock in</h2>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-4 sm:items-end">
        <Field label="Product">
          <Select
            required
            value={form.product_id}
            onChange={(e) => setForm((f) => ({ ...f, product_id: e.target.value }))}
          >
            <option value="">Select…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku} · {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Warehouse">
          <Select
            required
            value={form.warehouse_id}
            onChange={(e) => setForm((f) => ({ ...f, warehouse_id: e.target.value }))}
          >
            <option value="">Select…</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Quantity">
          <Input
            type="number"
            required
            value={form.quantity}
            onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
          />
        </Field>
        <Button type="submit" variant="primary" disabled={busy} onClick={submit}>
          {busy ? "Saving…" : "Book in"}
        </Button>
      </form>
      <div className="mt-3">
        <ErrorNote error={error} />
      </div>
    </Card>
  );
}
