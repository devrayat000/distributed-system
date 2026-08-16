import type { Route } from "./+types/inventory.suppliers";
import { createResource, loadResourceList } from "~/lib/resource";
import { ResourcePage, type FormField } from "~/components/resource-page";
import { date } from "~/lib/format";

interface Supplier {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  lead_time_days: number;
  created_at: string;
}

const ENDPOINT = "/api/v1/inventory/suppliers";

const CREATE_FIELDS: FormField[] = [
  { name: "name", label: "Name", required: true },
  { name: "email", label: "Email", type: "email" },
  { name: "phone", label: "Phone" },
  {
    name: "lead_time_days",
    label: "Lead time (days)",
    type: "number",
    defaultValue: "7",
  },
  { name: "address", label: "Address", type: "textarea" },
];

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  return loadResourceList<Supplier>(request, {
    endpoint: ENDPOINT,
    listKey: "suppliers",
  });
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return createResource(request, { endpoint: ENDPOINT, fields: CREATE_FIELDS });
}

export default function Suppliers({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <ResourcePage<Supplier>
      title="Suppliers"
      description="Who you buy from, and how long they take."
      domain="inventory"
      rows={loaderData.rows}
      total={loaderData.total}
      error={loaderData.error}
      actionData={actionData}
      searchable={false}
      columns={[
        {
          key: "name",
          header: "Name",
          render: (r) => <span className="font-medium">{r.name}</span>,
        },
        { key: "email", header: "Email", render: (r) => r.email ?? "—" },
        { key: "phone", header: "Phone", render: (r) => r.phone ?? "—" },
        {
          key: "lead",
          header: "Lead time",
          align: "right",
          render: (r) => `${r.lead_time_days} days`,
        },
        {
          key: "created",
          header: "Added",
          align: "right",
          render: (r) => date(r.created_at),
        },
      ]}
      createFields={CREATE_FIELDS}
    />
  );
}
