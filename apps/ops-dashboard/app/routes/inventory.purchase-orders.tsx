import { Link, useFetcher, useLocation, useSearchParams } from "react-router";
import type { Route } from "./+types/inventory.purchase-orders";
import { actionError, api, withError } from "~/lib/api";
import { appContext } from "~/lib/session";
import { canWrite } from "~/lib/auth-client";
import { createResource, withoutParam, withParam } from "~/lib/resource";
import { useOrg } from "~/components/org-context";
import { DataTable } from "~/components/data-table";
import { CreateModal, type FormField } from "~/components/resource-page";
import {
  Button,
  buttonClass,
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

const ENDPOINT = "/api/v1/inventory/purchase-orders";

const CREATE_FIELDS: FormField[] = [
  { name: "supplier_id", label: "Supplier ID", required: true },
  {
    name: "warehouse_id",
    label: "Destination warehouse ID",
    required: true,
    hint: "Receiving books the lines into this warehouse.",
  },
  { name: "expected_at", label: "Expected date", type: "date" },
];

export async function clientLoader() {
  await appContext();

  return withError<{ rows: PurchaseOrder[] }>({ rows: [] }, async () => {
    const data = await api.get<{ purchase_orders: PurchaseOrder[] }>(ENDPOINT, {
      limit: 100,
    });
    return { rows: data.purchase_orders ?? [] };
  });
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.clone().formData();

  if (form.get("intent") === "receive") {
    try {
      await api.post(`${ENDPOINT}/${String(form.get("id"))}/receive`);
    } catch (err) {
      return actionError(err);
    }
    return null;
  }

  return createResource(request, { endpoint: ENDPOINT, fields: CREATE_FIELDS });
}

export default function PurchaseOrders({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { rows, error } = loaderData;
  const { role } = useOrg();
  const writable = canWrite("inventory", role);

  const location = useLocation();
  const [searchParams] = useSearchParams();
  const fetcher = useFetcher();

  const creating = searchParams.has("new");

  return (
    <div>
      <PageHeader
        title="Purchase orders"
        description="Incoming goods. Receiving one books its lines into the destination warehouse and writes the movement ledger."
        actions={
          writable ? (
            <Link
              to={`${location.pathname}?${withParam(searchParams, "new", "1")}`}
              className={buttonClass({ variant: "primary" })}
            >
              New purchase order
            </Link>
          ) : null
        }
      />

      <ErrorNote error={error ?? fetcher.data?.error} />

      <Card className="mt-3">
        <DataTable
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
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={fetcher.state !== "idle"}
                    onClick={() =>
                      void fetcher.submit(
                        { intent: "receive", id: r.id },
                        { method: "post" },
                      )
                    }
                  >
                    Receive
                  </Button>
                ) : r.received_at ? (
                  <span className="text-xs text-ink-3">{date(r.received_at)}</span>
                ) : null,
            },
          ]}
        />
      </Card>

      {creating ? (
        <CreateModal
          title="New purchase order"
          fields={CREATE_FIELDS}
          actionData={actionData}
          closeTo={`${location.pathname}?${withoutParam(searchParams, "new")}`}
        />
      ) : null}
    </div>
  );
}
