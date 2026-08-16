import type { Route } from "./+types/inventory.warehouses";
import { createResource, loadResourceList } from "~/lib/resource";
import { ResourcePage, type FormField } from "~/components/resource-page";
import { Badge } from "~/components/ui";
import { date } from "~/lib/format";

interface Warehouse {
  id: string;
  code: string;
  name: string;
  address: string | null;
  is_default: boolean;
  created_at: string;
}

const ENDPOINT = "/api/v1/inventory/warehouses";

const CREATE_FIELDS: FormField[] = [
  { name: "code", label: "Code", required: true, placeholder: "MAIN" },
  { name: "name", label: "Name", required: true, placeholder: "Main warehouse" },
  { name: "address", label: "Address", type: "textarea" },
];

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  return loadResourceList<Warehouse>(request, {
    endpoint: ENDPOINT,
    listKey: "warehouses",
  });
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return createResource(request, { endpoint: ENDPOINT, fields: CREATE_FIELDS });
}

export default function Warehouses({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <ResourcePage<Warehouse>
      title="Warehouses"
      description="Stock locations. An order raised by an event lands in the default warehouse."
      domain="inventory"
      rows={loaderData.rows}
      total={loaderData.total}
      error={loaderData.error}
      actionData={actionData}
      searchable={false}
      columns={[
        {
          key: "code",
          header: "Code",
          render: (r) => <span className="font-mono text-xs">{r.code}</span>,
        },
        {
          key: "name",
          header: "Name",
          render: (r) => (
            <span className="font-medium">
              {r.name}
              {r.is_default ? (
                <Badge tone="accent" className="ml-2">
                  Default
                </Badge>
              ) : null}
            </span>
          ),
        },
        { key: "address", header: "Address", render: (r) => r.address ?? "—" },
        {
          key: "created",
          header: "Created",
          align: "right",
          render: (r) => date(r.created_at),
        },
      ]}
      createFields={CREATE_FIELDS}
    />
  );
}
