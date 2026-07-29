import { ResourcePage } from "~/components/resource-page";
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

export default function Warehouses() {
  return (
    <ResourcePage<Warehouse>
      title="Warehouses"
      description="Stock locations. An order raised by an event lands in the default warehouse."
      endpoint="/api/v1/inventory/warehouses"
      listKey="warehouses"
      domain="inventory"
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
      createFields={[
        { name: "code", label: "Code", required: true, placeholder: "MAIN" },
        { name: "name", label: "Name", required: true, placeholder: "Main warehouse" },
        { name: "address", label: "Address", type: "textarea" },
      ]}
    />
  );
}
