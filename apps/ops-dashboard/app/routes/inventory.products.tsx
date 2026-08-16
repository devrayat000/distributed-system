import type { Route } from "./+types/inventory.products";
import { createResource, loadResourceList } from "~/lib/resource";
import { ResourcePage, type FormField } from "~/components/resource-page";
import { Badge } from "~/components/ui";
import { money, number } from "~/lib/format";

interface Product {
  id: string;
  sku: string;
  name: string;
  category: string | null;
  unit: string;
  price: number;
  cost: number;
  reorder_point: number;
  is_active: boolean;
}

const ENDPOINT = "/api/v1/inventory/products";

const CREATE_FIELDS: FormField[] = [
  { name: "sku", label: "SKU", required: true, placeholder: "WID-001" },
  { name: "name", label: "Name", required: true },
  { name: "category", label: "Category" },
  { name: "unit", label: "Unit", defaultValue: "each" },
  { name: "price", label: "Sale price", type: "number", required: true },
  { name: "cost", label: "Unit cost", type: "number" },
  {
    name: "reorder_point",
    label: "Reorder point",
    type: "number",
    hint: "Below this, stock is flagged low.",
  },
  { name: "description", label: "Description", type: "textarea" },
];

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  return loadResourceList<Product>(request, {
    endpoint: ENDPOINT,
    listKey: "products",
  });
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return createResource(request, { endpoint: ENDPOINT, fields: CREATE_FIELDS });
}

export default function Products({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <ResourcePage<Product>
      title="Products"
      description="The catalogue. Stock levels are tracked per warehouse."
      domain="inventory"
      rows={loaderData.rows}
      total={loaderData.total}
      error={loaderData.error}
      actionData={actionData}
      columns={[
        {
          key: "sku",
          header: "SKU",
          render: (r) => <span className="font-mono text-xs">{r.sku}</span>,
        },
        {
          key: "name",
          header: "Name",
          render: (r) => <span className="font-medium">{r.name}</span>,
        },
        { key: "category", header: "Category", render: (r) => r.category ?? "—" },
        { key: "price", header: "Price", align: "right", render: (r) => money(r.price) },
        { key: "cost", header: "Cost", align: "right", render: (r) => money(r.cost) },
        {
          key: "margin",
          header: "Margin",
          align: "right",
          render: (r) =>
            r.price > 0
              ? `${Math.round(((r.price - r.cost) / r.price) * 100)}%`
              : "—",
        },
        {
          key: "reorder",
          header: "Reorder at",
          align: "right",
          render: (r) => number(r.reorder_point),
        },
        {
          key: "active",
          header: "",
          align: "right",
          render: (r) => (r.is_active ? null : <Badge>Inactive</Badge>),
        },
      ]}
      createFields={CREATE_FIELDS}
    />
  );
}
