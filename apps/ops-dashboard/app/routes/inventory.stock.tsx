import {
  Form,
  Link,
  redirect,
  useNavigate,
  useNavigation,
  useSearchParams,
} from "react-router";
import type { Route } from "./+types/inventory.stock";
import { actionError, api, withError } from "~/lib/api";
import { appContext } from "~/lib/session";
import { canWrite } from "~/lib/auth-client";
import { withoutParams } from "~/lib/resource";
import { useOrg } from "~/components/org-context";
import { DataTable } from "~/components/data-table";
import {
  Badge,
  Button,
  buttonClass,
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

interface ProductOption {
  id: string;
  sku: string;
  name: string;
}

interface WarehouseOption {
  id: string;
  code: string;
}

interface StockData {
  rows: StockRow[];
  summary: Summary | null;
  products: ProductOption[];
  warehouses: WarehouseOption[];
}

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  await appContext();

  const params = new URL(request.url).searchParams;
  const lowOnly = params.has("low");

  const data = await withError<StockData>(
    { rows: [], summary: null, products: [], warehouses: [] },
    async () => {
      const [stockRes, summaryRes, productsRes, warehousesRes] = await Promise.all([
        api.get<{ stock: StockRow[] }>("/api/v1/inventory/stock", {
          limit: 200,
          below_reorder: lowOnly ? "true" : undefined,
        }),
        api.get<Summary>("/api/v1/inventory/summary"),
        // The book-in card needs both lists; it just stays hidden if they fail.
        api
          .get<{ products: ProductOption[] }>("/api/v1/inventory/products", {
            limit: 200,
          })
          .catch(() => ({ products: [] as ProductOption[] })),
        api
          .get<{ warehouses: WarehouseOption[] }>("/api/v1/inventory/warehouses")
          .catch(() => ({ warehouses: [] as WarehouseOption[] })),
      ]);

      return {
        rows: stockRes.stock ?? [],
        summary: summaryRes,
        products: productsRes.products ?? [],
        warehouses: warehousesRes.warehouses ?? [],
      };
    },
  );

  const raw = params.get("action");
  const kind: "reserve" | "adjust" | null =
    raw === "reserve" || raw === "adjust" ? raw : null;
  const actionRow = params.get("row");

  return {
    ...data,
    lowOnly,
    action:
      kind && actionRow
        ? { kind, row: data.rows.find((r) => r.id === actionRow) ?? null }
        : null,
  };
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();

  // Reserving holds units without shipping them; adjusting and booking in both
  // move on-hand quantity, which is the same endpoint.
  const endpoint =
    form.get("intent") === "reserve"
      ? "/api/v1/inventory/stock/reserve"
      : "/api/v1/inventory/stock";

  try {
    await api.post(endpoint, {
      product_id: String(form.get("product_id")),
      warehouse_id: String(form.get("warehouse_id")),
      quantity: Number(form.get("quantity")),
    });
  } catch (err) {
    return actionError(err);
  }

  return redirect(withoutParams(request, "action", "row"));
}

export default function Stock({ loaderData, actionData }: Route.ComponentProps) {
  const { rows, summary, products, warehouses, lowOnly, action, error } = loaderData;
  const { role } = useOrg();
  const writable = canWrite("inventory", role);
  const navigation = useNavigation();
  const [searchParams] = useSearchParams();

  const toggleLow = new URLSearchParams(searchParams);
  if (lowOnly) toggleLow.delete("low");
  else toggleLow.set("low", "1");

  return (
    <div>
      <PageHeader
        title="Stock"
        description="On-hand and reserved quantities per warehouse. Reservations are serialised by a Postgres advisory lock, so two orders cannot claim the same unit."
        actions={
          <Link
            to={`?${toggleLow}`}
            className={buttonClass({ variant: lowOnly ? "secondary" : "ghost" })}
          >
            {lowOnly ? "Showing low stock" : "Show low stock only"}
          </Link>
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
          loading={navigation.state === "loading"}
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
              render: (r) => <span className="font-medium">{number(r.available)}</span>,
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
                    <Link
                      to={`?${rowAction(searchParams, "reserve", r.id)}`}
                      className={buttonClass({ size: "sm", variant: "outline" })}
                    >
                      Reserve
                    </Link>
                    <Link
                      to={`?${rowAction(searchParams, "adjust", r.id)}`}
                      className={buttonClass({ size: "sm", variant: "ghost" })}
                    >
                      Adjust
                    </Link>
                  </div>
                ) : null,
            },
          ]}
        />
      </Card>

      {action?.row ? (
        <StockActionModal
          kind={action.kind}
          row={action.row}
          error={actionData?.error ?? null}
          closeTo={`/inventory/stock${lowOnly ? "?low=1" : ""}`}
        />
      ) : null}

      {writable && products.length > 0 && warehouses.length > 0 ? (
        <BookInCard products={products} warehouses={warehouses} />
      ) : null}
    </div>
  );
}

function rowAction(params: URLSearchParams, kind: string, id: string) {
  const next = new URLSearchParams(params);
  next.set("action", kind);
  next.set("row", id);
  return next.toString();
}

function StockActionModal({
  kind,
  row,
  error,
  closeTo,
}: {
  kind: "reserve" | "adjust";
  row: StockRow;
  error: string | null;
  closeTo: string;
}) {
  const navigate = useNavigate();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";

  return (
    <Modal
      open
      onClose={() => void navigate(closeTo)}
      title={kind === "reserve" ? `Reserve ${row.sku}` : `Adjust ${row.sku}`}
      footer={
        <>
          <Link to={closeTo} className={buttonClass({ variant: "outline" })}>
            Cancel
          </Link>
          <Button
            type="submit"
            form="stock-action-form"
            variant="primary"
            disabled={busy}
          >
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

      <Form method="post" id="stock-action-form">
        <input type="hidden" name="intent" value={kind} />
        <input type="hidden" name="product_id" value={row.product_id} />
        <input type="hidden" name="warehouse_id" value={row.warehouse_id} />

        <Field label="Quantity">
          <Input
            name="quantity"
            type="number"
            defaultValue="1"
            min={kind === "reserve" ? 1 : undefined}
          />
        </Field>

        <div className="mt-3">
          <ErrorNote error={error} />
        </div>
      </Form>
    </Modal>
  );
}

/** Books stock in for a product/warehouse pair that has no row yet. */
function BookInCard({
  products,
  warehouses,
}: {
  products: ProductOption[];
  warehouses: WarehouseOption[];
}) {
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";

  return (
    <Card className="mt-4 p-4">
      <h2 className="mb-3 text-sm font-semibold">Book stock in</h2>
      <Form method="post" className="grid gap-3 sm:grid-cols-4 sm:items-end">
        <input type="hidden" name="intent" value="adjust" />

        <Field label="Product">
          <Select name="product_id" required defaultValue="">
            <option value="">Select…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku} · {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Warehouse">
          <Select name="warehouse_id" required defaultValue="">
            <option value="">Select…</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Quantity">
          <Input name="quantity" type="number" required />
        </Field>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Saving…" : "Book in"}
        </Button>
      </Form>
    </Card>
  );
}
