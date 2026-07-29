import * as React from "react";
import { useNavigate } from "react-router";
import { api } from "~/lib/api";
import { canWrite } from "~/lib/auth-client";
import { useOrg } from "~/components/org-context";
import { ResourcePage } from "~/components/resource-page";
import { Button, ErrorNote, Field, Input, Modal, StatusBadge } from "~/components/ui";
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

export default function Leads() {
  const { role } = useOrg();
  const [converting, setConverting] = React.useState<Lead | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  return (
    <>
      <ResourcePage<Lead>
        key={reloadKey}
        title="Leads"
        description="Unqualified interest, before it becomes an account and a deal."
        endpoint="/api/v1/crm/leads"
        listKey="leads"
        domain="crm"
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
          {
            name: "source",
            label: "Sources",
            options: [
              { value: "web", label: "Web" },
              { value: "referral", label: "Referral" },
              { value: "event", label: "Event" },
              { value: "outbound", label: "Outbound" },
              { value: "partner", label: "Partner" },
            ],
          },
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
                <Button
                  size="sm"
                  variant="outline"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConverting(r);
                  }}
                >
                  Convert
                </Button>
              ) : r.convertedDealId ? (
                <span className="text-xs text-ink-3">Deal created</span>
              ) : null,
          },
        ]}
        createFields={[
          { name: "name", label: "Name", required: true },
          { name: "email", label: "Email", type: "email", required: true },
          { name: "company", label: "Company" },
          { name: "phone", label: "Phone" },
          {
            name: "source",
            label: "Source",
            type: "select",
            defaultValue: "web",
            options: [
              { value: "web", label: "Web" },
              { value: "referral", label: "Referral" },
              { value: "event", label: "Event" },
              { value: "outbound", label: "Outbound" },
              { value: "partner", label: "Partner" },
            ],
          },
          { name: "score", label: "Score", type: "number", hint: "0–100." },
        ]}
      />

      <ConvertLeadModal
        lead={converting}
        onClose={() => setConverting(null)}
        onDone={() => {
          setConverting(null);
          setReloadKey((k) => k + 1);
        }}
      />
    </>
  );
}

/**
 * Conversion is one server-side transaction across four tables, so this form
 * only collects the deal details and lets the service do the rest.
 */
function ConvertLeadModal({
  lead,
  onClose,
  onDone,
}: {
  lead: Lead | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const navigate = useNavigate();
  const [amount, setAmount] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    if (!lead) return;
    setTitle(`${lead.company ?? lead.name} opportunity`);
    setAmount("");
    setError(null);
  }, [lead]);

  if (!lead) return null;

  async function convert() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ deal?: { id: string } }>(
        `/api/v1/crm/leads/${lead!.id}/convert`,
        {
          createDeal: true,
          dealTitle: title,
          dealAmount: amount ? Number(amount) : undefined,
        },
      );
      onDone();
      if (result.deal?.id) navigate("/crm/deals");
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Convert ${lead.name}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={convert} disabled={busy}>
            {busy ? "Converting…" : "Convert"}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-ink-2">
        This creates an account, a primary contact and an open deal, then marks
        the lead converted. All four writes share one transaction.
      </p>

      <div className="space-y-3">
        <Field label="Deal title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Deal amount" hint="Optional; can be set later.">
          <Input
            type="number"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="50000"
          />
        </Field>
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}
