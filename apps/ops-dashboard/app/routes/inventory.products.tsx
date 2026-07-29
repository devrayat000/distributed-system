import { ResourcePage } from "~/components/resource-page";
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

export default function Products() {
  return (
    <ResourcePage<Product>
      title="Products"
      description="The catalogue. Stock levels are tracked per warehouse."
      endpoint="/api/v1/inventory/products"
      listKey="products"
      domain="inventory"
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
      createFields={[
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
      ]}
    />
  );
}
