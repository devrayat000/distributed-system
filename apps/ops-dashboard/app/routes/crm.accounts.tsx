import { useNavigate } from "react-router";
import { ResourcePage } from "~/components/resource-page";
import { StatusBadge } from "~/components/ui";
import { date, money } from "~/lib/format";

interface Account {
  id: string;
  name: string;
  industry: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  annualRevenue: string | null;
  createdAt: string;
}

export default function Accounts() {
  const navigate = useNavigate();

  return (
    <ResourcePage<Account>
      title="Accounts"
      description="The companies you sell to."
      endpoint="/api/v1/crm/accounts"
      listKey="accounts"
      domain="crm"
      defaultSort="created_at"
      filters={[
        {
          name: "status",
          label: "Statuses",
          options: [
            { value: "prospect", label: "Prospect" },
            { value: "active", label: "Active" },
            { value: "churned", label: "Churned" },
          ],
        },
      ]}
      columns={[
        { key: "name", header: "Name", sortKey: "name", render: (r) => <span className="font-medium">{r.name}</span> },
        { key: "industry", header: "Industry", render: (r) => r.industry ?? "—" },
        { key: "email", header: "Email", render: (r) => r.email ?? "—" },
        { key: "status", header: "Status", sortKey: "status", render: (r) => <StatusBadge status={r.status} /> },
        { key: "revenue", header: "Annual revenue", align: "right", render: (r) => (r.annualRevenue ? money(r.annualRevenue) : "—") },
        { key: "created", header: "Created", sortKey: "created_at", align: "right", render: (r) => date(r.createdAt) },
      ]}
      createFields={[
        { name: "name", label: "Company name", required: true, placeholder: "Acme Industrial" },
        { name: "industry", label: "Industry", placeholder: "Manufacturing" },
        { name: "email", label: "Email", type: "email" },
        { name: "phone", label: "Phone" },
        { name: "website", label: "Website", placeholder: "https://acme.example" },
        {
          name: "status",
          label: "Status",
          type: "select",
          defaultValue: "prospect",
          options: [
            { value: "prospect", label: "Prospect" },
            { value: "active", label: "Active" },
            { value: "churned", label: "Churned" },
          ],
        },
        { name: "annualRevenue", label: "Annual revenue", type: "number" },
        { name: "employeeCount", label: "Employees", type: "number" },
        { name: "billingAddress", label: "Billing address", type: "textarea" },
      ]}
      onRowClick={(row) => navigate(`/crm/contacts?account_id=${row.id}`)}
    />
  );
}
