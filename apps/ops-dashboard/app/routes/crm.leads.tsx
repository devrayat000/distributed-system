import {
  Form,
  Link,
  redirect,
  useNavigate,
  useNavigation,
} from "react-router";
import type { Route } from "./+types/crm.leads";
import { actionError, api } from "~/lib/api";
import { canWrite } from "~/lib/auth-client";
import { createResource, loadResourceList } from "~/lib/resource";
import { useOrg } from "~/components/org-context";
import { ResourcePage, type FormField } from "~/components/resource-page";
import {
  Button,
  buttonClass,
  ErrorNote,
  Field,
  Input,
  Modal,
  StatusBadge,
} from "~/components/ui";
import { date, humanize } from "~/lib/format";

interface Lead {
  id: string;
  name: string;
  email: string;
  company: string | null;
  source: string;
  status: string;
  score: number;
  convertedDealId: string | null;
  createdAt: string;
}

const ENDPOINT = "/api/v1/crm/leads";

const SOURCES = [
  { value: "web", label: "Web" },
  { value: "referral", label: "Referral" },
  { value: "event", label: "Event" },
  { value: "outbound", label: "Outbound" },
  { value: "partner", label: "Partner" },
];

const CREATE_FIELDS: FormField[] = [
  { name: "name", label: "Name", required: true },
  { name: "email", label: "Email", type: "email", required: true },
  { name: "company", label: "Company" },
  { name: "phone", label: "Phone" },
  { name: "source", label: "Source", type: "select", defaultValue: "web", options: SOURCES },
  { name: "score", label: "Score", type: "number", hint: "0–100." },
];

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const list = await loadResourceList<Lead>(request, {
    endpoint: ENDPOINT,
    listKey: "leads",
    defaultSort: "created_at",
  });

  const convertId = new URL(request.url).searchParams.get("convert");

  return {
    ...list,
    converting: convertId
      ? (list.rows.find((l) => l.id === convertId) ?? null)
      : null,
  };
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.clone().formData();

  if (form.get("intent") === "convert") {
    const amount = String(form.get("dealAmount") ?? "");
    try {
      await api.post(`/api/v1/crm/leads/${String(form.get("id"))}/convert`, {
        createDeal: true,
        dealTitle: String(form.get("dealTitle")),
        dealAmount: amount ? Number(amount) : undefined,
      });
    } catch (err) {
      return actionError(err);
    }
    // Conversion's whole point is the new deal, so land on it.
    return redirect("/crm/deals");
  }

  return createResource(request, { endpoint: ENDPOINT, fields: CREATE_FIELDS });
}

export default function Leads({ loaderData, actionData }: Route.ComponentProps) {
  const { role } = useOrg();
  const { rows, total, error, converting } = loaderData;

  return (
    <>
      <ResourcePage<Lead>
        title="Leads"
        description="Unqualified interest, before it becomes an account and a deal."
        domain="crm"
        rows={rows}
        total={total}
        error={error}
        actionData={actionData}
        defaultSort="created_at"
        filters={[
          {
            name: "status",
            label: "Statuses",
            options: [
              { value: "new", label: "New" },
              { value: "contacted", label: "Contacted" },
              { value: "qualified", label: "Qualified" },
              { value: "unqualified", label: "Unqualified" },
              { value: "converted", label: "Converted" },
            ],
          },
          { name: "source", label: "Sources", options: SOURCES },
        ]}
        columns={[
          {
            key: "name",
            header: "Name",
            sortKey: "name",
            render: (r) => (
              <div>
                <div className="font-medium">{r.name}</div>
                <div className="text-xs text-ink-3">{r.email}</div>
              </div>
            ),
          },
          { key: "company", header: "Company", render: (r) => r.company ?? "—" },
          { key: "source", header: "Source", render: (r) => humanize(r.source) },
          {
            key: "score",
            header: "Score",
            sortKey: "score",
            align: "right",
            render: (r) => (
              <div className="flex items-center justify-end gap-2">
                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-3">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: `${Math.min(100, Math.max(0, r.score))}%` }}
                  />
                </div>
                <span className="w-7 text-xs text-ink-2">{r.score}</span>
              </div>
            ),
          },
          { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
          { key: "created", header: "Created", sortKey: "created_at", align: "right", render: (r) => date(r.createdAt) },
          {
            key: "convert",
            header: "",
            align: "right",
            render: (r) =>
              r.status !== "converted" && canWrite("crm", role) ? (
                <Link
                  to={`?convert=${r.id}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button size="sm" variant="outline">
                    Convert
                  </Button>
                </Link>
              ) : r.convertedDealId ? (
                <span className="text-xs text-ink-3">Deal created</span>
              ) : null,
          },
        ]}
        createFields={CREATE_FIELDS}
      />

      {converting ? (
        <ConvertLeadModal lead={converting} error={actionData?.error ?? null} />
      ) : null}
    </>
  );
}

/**
 * Conversion is one server-side transaction across four tables, so this form
 * only collects the deal details and lets the service do the rest.
 */
function ConvertLeadModal({
  lead,
  error,
}: {
  lead: Lead;
  error: string | null;
}) {
  const navigate = useNavigate();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";

  return (
    <Modal
      open
      onClose={() => void navigate("/crm/leads")}
      title={`Convert ${lead.name}`}
      footer={
        <>
          <Link to="/crm/leads" className={buttonClass({ variant: "outline" })}>
            Cancel
          </Link>
          <Button
            type="submit"
            form="convert-lead-form"
            variant="primary"
            disabled={busy}
          >
            {busy ? "Converting…" : "Convert"}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-ink-2">
        This creates an account, a primary contact and an open deal, then marks
        the lead converted. All four writes share one transaction.
      </p>

      <Form method="post" id="convert-lead-form" className="space-y-3">
        <input type="hidden" name="intent" value="convert" />
        <input type="hidden" name="id" value={lead.id} />

        <Field label="Deal title">
          <Input
            name="dealTitle"
            defaultValue={`${lead.company ?? lead.name} opportunity`}
          />
        </Field>
        <Field label="Deal amount" hint="Optional; can be set later.">
          <Input name="dealAmount" type="number" step="any" placeholder="50000" />
        </Field>
        <ErrorNote error={error} />
      </Form>
    </Modal>
  );
}
