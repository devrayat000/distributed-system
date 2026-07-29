import { ResourcePage } from "~/components/resource-page";
import { date } from "~/lib/format";

interface Supplier {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  lead_time_days: number;
  created_at: string;
}

export default function Suppliers() {
  return (
    <ResourcePage<Supplier>
      title="Suppliers"
      description="Who you buy from, and how long they take."
      endpoint="/api/v1/inventory/suppliers"
      listKey="suppliers"
      domain="inventory"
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
      createFields={[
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
      ]}
    />
  );
}
