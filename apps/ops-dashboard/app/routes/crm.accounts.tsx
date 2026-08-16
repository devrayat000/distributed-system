import { useNavigate } from "react-router";
import type { Route } from "./+types/crm.accounts";
import { createResource, loadResourceList } from "~/lib/resource";
import { ResourcePage, type FormField } from "~/components/resource-page";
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

const ENDPOINT = "/api/v1/crm/accounts";

const CREATE_FIELDS: FormField[] = [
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
];

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  return loadResourceList<Account>(request, {
    endpoint: ENDPOINT,
    listKey: "accounts",
    defaultSort: "created_at",
  });
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  return createResource(request, { endpoint: ENDPOINT, fields: CREATE_FIELDS });
}

export default function Accounts({ loaderData, actionData }: Route.ComponentProps) {
  const navigate = useNavigate();

  return (
    <ResourcePage<Account>
      title="Accounts"
      description="The companies you sell to."
      domain="crm"
      rows={loaderData.rows}
      total={loaderData.total}
      error={loaderData.error}
      actionData={actionData}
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
      createFields={CREATE_FIELDS}
      onRowClick={(row) => void navigate(`/crm/contacts?account_id=${row.id}`)}
    />
  );
}
