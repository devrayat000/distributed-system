import * as React from "react";
import { Link, useParams } from "react-router";
import { api } from "~/lib/api";
import { canWrite } from "~/lib/auth-client";
import { useOrg } from "~/components/org-context";
import { DataTable } from "~/components/data-table";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorNote,
  Field,
  Input,
  Modal,
  PageHeader,
  Skeleton,
  StatusBadge,
} from "~/components/ui";
import { date, money } from "~/lib/format";

interface Quote {
  id: string;
  quoteNumber: string;
  status: string;
  currency: string;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  total: string;
  validUntil: string | null;
  notes: string | null;
  accountId: string | null;
  dealId: string | null;
}

interface Line {
  id: string;
  skuCode: string | null;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  taxRate: string;
  lineTotal: string;
}

export default function QuoteDetail() {
  const { id } = useParams();
  const { role } = useOrg();
  const writable = canWrite("crm", role);

  const [quote, setQuote] = React.useState<Quote | null>(null);
  const [lines, setLines] = React.useState<Line[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  const [addingLine, setAddingLine] = React.useState(false);

  const load = React.useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [quoteRes, linesRes] = await Promise.all([
        api.get<{ quote: Quote }>(`/api/v1/crm/quotes/${id}`),
        api.get<{ lines: Line[] }>(`/api/v1/crm/quotes/${id}/lines`),
      ]);
      setQuote(quoteRes.quote);
      setLines(linesRes.lines ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(status: string) {
    setError(null);
    try {
      await api.patch(`/api/v1/crm/quotes/${id}/status`, { status });
      await load();
    } catch (err) {
      setError(err);
    }
  }

  async function removeLine(lineId: string) {
    setError(null);
    try {
      await api.delete(`/api/v1/crm/quotes/${id}/lines/${lineId}`);
      await load();
    } catch (err) {
      setError(err);
    }
  }

  if (loading) return <Skeleton className="h-64 w-full" />;
  if (!quote) return <ErrorNote error={error ?? "Quote not found."} />;

  const isDraft = quote.status === "draft";

  return (
    <div>
      <Link to="/crm/quotes" className="text-xs text-accent hover:underline">
        ← All quotes
      </Link>

      <PageHeader
        title={quote.quoteNumber}
        description={
          quote.validUntil ? `Valid until ${date(quote.validUntil)}` : undefined
        }
        actions={
          writable ? (
            <>
              {isDraft ? (
                <Button variant="primary" onClick={() => void setStatus("sent")}>
                  Send quote
                </Button>
              ) : null}
              {quote.status === "sent" ? (
                <>
                  <Button variant="primary" onClick={() => void setStatus("accepted")}>
                    Mark accepted
                  </Button>
                  <Button variant="outline" onClick={() => void setStatus("rejected")}>
                    Mark rejected
                  </Button>
                </>
              ) : null}
            </>
          ) : null
        }
      />

      <ErrorNote error={error} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Line items"
            description={
              isDraft
                ? "Totals are recomputed from these lines on every change."
                : "Locked: only draft quotes can be edited."
            }
            action={
              writable && isDraft ? (
                <Button size="sm" onClick={() => setAddingLine(true)}>
                  Add line
                </Button>
              ) : null
            }
          />
          <DataTable
            rows={lines}
            emptyTitle="No lines yet"
            emptyDescription="A quote with no lines totals zero."
            columns={[
              {
                key: "description",
                header: "Description",
                render: (r) => (
                  <div>
                    <div>{r.description}</div>
                    {r.skuCode ? (
                      <div className="text-xs text-ink-3">{r.skuCode}</div>
                    ) : null}
                  </div>
                ),
              },
              { key: "qty", header: "Qty", align: "right", render: (r) => Number(r.quantity) },
              { key: "unit", header: "Unit", align: "right", render: (r) => money(r.unitPrice, quote.currency) },
              { key: "disc", header: "Disc", align: "right", render: (r) => `${Number(r.discountPct)}%` },
              { key: "tax", header: "Tax", align: "right", render: (r) => `${Number(r.taxRate)}%` },
              {
                key: "total",
                header: "Total",
                align: "right",
                render: (r) => <span className="font-medium">{money(r.lineTotal, quote.currency)}</span>,
              },
              {
                key: "remove",
                header: "",
                align: "right",
                render: (r) =>
                  writable && isDraft ? (
                    <Button size="sm" variant="ghost" onClick={() => void removeLine(r.id)}>
                      Remove
                    </Button>
                  ) : null,
              },
            ]}
          />
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Summary" />
            <CardBody className="space-y-2 text-sm">
              <Row label="Status" value={<StatusBadge status={quote.status} />} />
              <Row label="Subtotal" value={money(quote.subtotal, quote.currency)} />
              <Row label="Discount" value={`−${money(quote.discountTotal, quote.currency)}`} />
              <Row label="Tax" value={money(quote.taxTotal, quote.currency)} />
              <div className="mt-2 border-t border-line pt-2">
                <Row
                  label="Total"
                  value={
                    <span className="text-base font-semibold">
                      {money(quote.total, quote.currency)}
                    </span>
                  }
                />
              </div>
            </CardBody>
          </Card>

          {quote.notes ? (
            <Card>
              <CardHeader title="Notes" />
              <CardBody className="text-sm whitespace-pre-wrap text-ink-2">
                {quote.notes}
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>

      <AddLineModal
        open={addingLine}
        quoteId={id!}
        onClose={() => setAddingLine(false)}
        onAdded={() => {
          setAddingLine(false);
          void load();
        }}
      />
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-ink-2">{label}</span>
      <span>{value}</span>
    </div>
  );
}

function AddLineModal({
  open,
  quoteId,
  onClose,
  onAdded,
}: {
  open: boolean;
  quoteId: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [form, setForm] = React.useState({
    description: "",
    skuCode: "",
    quantity: "1",
    unitPrice: "",
    discountPct: "0",
    taxRate: "0",
  });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    if (open) setError(null);
  }, [open]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/v1/crm/quotes/${quoteId}/lines`, {
        description: form.description,
        skuCode: form.skuCode || undefined,
        quantity: Number(form.quantity || 1),
        unitPrice: Number(form.unitPrice || 0),
        discountPct: Number(form.discountPct || 0),
        taxRate: Number(form.taxRate || 0),
      });
      setForm({
        description: "",
        skuCode: "",
        quantity: "1",
        unitPrice: "",
        discountPct: "0",
        taxRate: "0",
      });
      onAdded();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add line item"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            disabled={busy || !form.description}
          >
            {busy ? "Adding…" : "Add line"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Description">
          <Input value={form.description} onChange={set("description")} required />
        </Field>
        <Field label="SKU" hint="Free text: SKUs live in the inventory service.">
          <Input value={form.skuCode} onChange={set("skuCode")} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Quantity">
            <Input type="number" step="any" value={form.quantity} onChange={set("quantity")} />
          </Field>
          <Field label="Unit price">
            <Input type="number" step="any" value={form.unitPrice} onChange={set("unitPrice")} />
          </Field>
          <Field label="Discount %">
            <Input type="number" step="any" value={form.discountPct} onChange={set("discountPct")} />
          </Field>
          <Field label="Tax %">
            <Input type="number" step="any" value={form.taxRate} onChange={set("taxRate")} />
          </Field>
        </div>
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}
