import { ResourcePage } from "~/components/resource-page";
import { Badge, StatusBadge } from "~/components/ui";
import { dateTime, humanize } from "~/lib/format";

interface Activity {
  id: string;
  subjectType: string;
  subjectId: string;
  type: string;
  subject: string;
  dueAt: string | null;
  completedAt: string | null;
}

export default function Activities() {
  return (
    <ResourcePage<Activity>
      title="Activities"
      description="Calls, emails, meetings and tasks against any CRM record."
      endpoint="/api/v1/crm/activities"
      listKey="activities"
      domain="crm"
      defaultSort="due_at"
      filters={[
        {
          name: "type",
          label: "Types",
          options: [
            { value: "call", label: "Call" },
            { value: "email", label: "Email" },
            { value: "meeting", label: "Meeting" },
            { value: "task", label: "Task" },
          ],
        },
      ]}
      columns={[
        { key: "subject", header: "Subject", render: (r) => <span className="font-medium">{r.subject}</span> },
        { key: "type", header: "Type", render: (r) => <Badge>{humanize(r.type)}</Badge> },
        { key: "on", header: "Attached to", render: (r) => <span className="text-xs text-ink-2">{humanize(r.subjectType)} · {r.subjectId}</span> },
        { key: "due", header: "Due", sortKey: "due_at", render: (r) => dateTime(r.dueAt) },
        {
          key: "status",
          header: "Status",
          align: "right",
          render: (r) => (
            <StatusBadge status={r.completedAt ? "completed" : "pending"} />
          ),
        },
      ]}
      createFields={[
        { name: "subject", label: "Subject", required: true, placeholder: "Follow-up call" },
        {
          name: "type",
          label: "Type",
          type: "select",
          defaultValue: "task",
          required: true,
          options: [
            { value: "call", label: "Call" },
            { value: "email", label: "Email" },
            { value: "meeting", label: "Meeting" },
            { value: "task", label: "Task" },
          ],
        },
        {
          name: "subjectType",
          label: "Attached to",
          type: "select",
          required: true,
          defaultValue: "deal",
          options: [
            { value: "account", label: "Account" },
            { value: "contact", label: "Contact" },
            { value: "lead", label: "Lead" },
            { value: "deal", label: "Deal" },
            { value: "quote", label: "Quote" },
          ],
        },
        { name: "subjectId", label: "Record ID", required: true },
        { name: "dueAt", label: "Due date", type: "date" },
        { name: "description", label: "Notes", type: "textarea" },
      ]}
    />
  );
}
