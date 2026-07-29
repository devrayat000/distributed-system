import { ResourcePage } from "~/components/resource-page";
import { Badge } from "~/components/ui";
import { date } from "~/lib/format";

interface Contact {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  isPrimary: boolean;
  createdAt: string;
}

export default function Contacts() {
  return (
    <ResourcePage<Contact>
      title="Contacts"
      description="The people at those companies."
      endpoint="/api/v1/crm/contacts"
      listKey="contacts"
      domain="crm"
      defaultSort="created_at"
      columns={[
        {
          key: "name",
          header: "Name",
          sortKey: "last_name",
          render: (r) => (
            <span className="font-medium">
              {r.firstName} {r.lastName}
              {r.isPrimary ? (
                <Badge tone="accent" className="ml-2">Primary</Badge>
              ) : null}
            </span>
          ),
        },
        { key: "title", header: "Title", render: (r) => r.title ?? "—" },
        { key: "email", header: "Email", render: (r) => r.email ?? "—" },
        { key: "phone", header: "Phone", render: (r) => r.phone ?? "—" },
        { key: "created", header: "Created", sortKey: "created_at", align: "right", render: (r) => date(r.createdAt) },
      ]}
      createFields={[
        { name: "firstName", label: "First name", required: true },
        { name: "lastName", label: "Last name", required: true },
        { name: "email", label: "Email", type: "email" },
        { name: "phone", label: "Phone" },
        { name: "title", label: "Job title" },
        { name: "accountId", label: "Account ID", hint: "Paste the account this contact belongs to." },
      ]}
    />
  );
}
