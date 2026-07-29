import * as React from "react";
import { Link, useParams } from "react-router";
import { api, downloadFile } from "~/lib/api";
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
import { date, dateTime, money } from "~/lib/format";

interface InvoiceLine {
  id: string;
  description: string;
  quantity: number;
  unit_price: number;
  tax_rate: number;
  line_total: number;
}

interface Invoice {
  id: string;
  invoice_number: string;
  order_id: string | null;
  status: string;
  currency: string;
  subtotal: number;
  tax_total: number;
  total: number;
  amount_paid: number;
  amount_due: number;
  issue_date: string;
  due_date: string;
  posted_at: string | null;
  paid_at: string | null;
  notes: string | null;
  lines?: InvoiceLine[];
}

interface Payment {
  id: string;
  amount: number;
  payment_method: string;
  reference: string | null;
  received_at: string;
}

interface RenderedDoc {
  id: string;
  entity_id: string;
  status: string;
  entity_number: string | null;
  created_at: string;
}

export default function InvoiceDetail() {
  const { id } = useParams();
  const { role } = useOrg();
  const writable = canWrite("finance", role);

  const [invoice, setInvoice] = React.useState<Invoice | null>(null);
  const [payments, setPayments] = React.useState<Payment[]>([]);
  const [documents, setDocuments] = React.useState<RenderedDoc[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  const [busy, setBusy] = React.useState(false);
  const [paying, setPaying] = React.useState(false);

  const load = React.useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [invoiceRes, paymentsRes] = await Promise.all([
        api.get<{ invoice: Invoice }>(`/api/v1/finance/invoices/${id}`),
        api.get<{ payments: Payment[] }>("/api/v1/finance/payments", { invoice_id: id }),
      ]);
      setInvoice(invoiceRes.invoice);
      setPayments(paymentsRes.payments ?? []);

      // The PDF is produced by a background job, so it may not exist yet.
      const docs = await api
        .get<{ documents: RenderedDoc[] }>("/api/v1/documents", { entity_id: id })
        .catch(() => ({ documents: [] }));
      setDocuments(docs.documents ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function issue() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/v1/finance/invoices/${id}/issue`);
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Skeleton className="h-64 w-full" />;
  if (!invoice) return <ErrorNote error={error ?? "Invoice not found."} />;

  const readyDoc = documents.find((d) => d.status === "completed");
  const pendingDoc = documents.find((d) => d.status === "pending");

  return (
    <div>
      <Link to="/finance/invoices" className="text-xs text-accent hover:underline">
        ← All invoices
      </Link>

      <PageHeader
        title={invoice.invoice_number}
        description={`Issued ${date(invoice.issue_date)} · due ${date(invoice.due_date)}`}
        actions={
          <>
            {readyDoc ? (
              <Button
                variant="outline"
                onClick={() =>
                  void downloadFile(
                    `/api/v1/documents/${readyDoc.id}/download`,
                    `${invoice.invoice_number}.pdf`,
                  )
                }
              >
                Download PDF
              </Button>
            ) : pendingDoc ? (
              <Button variant="outline" disabled>
                PDF rendering…
              </Button>
            ) : null}

            {writable && invoice.status === "draft" ? (
              <Button variant="primary" onClick={issue} disabled={busy}>
                {busy ? "Issuing…" : "Issue invoice"}
              </Button>
            ) : null}

            {writable && invoice.amount_due > 0 && invoice.status !== "draft" ? (
              <Button variant="primary" onClick={() => setPaying(true)}>
                Record payment
              </Button>
            ) : null}
          </>
        }
      />

      <ErrorNote error={error} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title="Line items" />
            <DataTable
              rows={invoice.lines ?? []}
              emptyTitle="No lines"
              columns={[
                { key: "description", header: "Description", render: (r) => r.description },
                { key: "qty", header: "Qty", align: "right", render: (r) => Number(r.quantity) },
                {
                  key: "unit",
                  header: "Unit",
                  align: "right",
                  render: (r) => money(r.unit_price, invoice.currency),
                },
                {
                  key: "tax",
                  header: "Tax",
                  align: "right",
                  render: (r) => `${Number(r.tax_rate)}%`,
                },
                {
                  key: "total",
                  header: "Total",
                  align: "right",
                  render: (r) => (
                    <span className="font-medium">
                      {money(r.line_total, invoice.currency)}
                    </span>
                  ),
                },
              ]}
            />
          </Card>

          <Card>
            <CardHeader
              title="Payments"
              description="Each one posted a cash entry against the receivable."
            />
            <DataTable
              rows={payments}
              emptyTitle="No payments recorded"
              columns={[
                {
                  key: "amount",
                  header: "Amount",
                  render: (r) => (
                    <span className="font-medium">{money(r.amount, invoice.currency)}</span>
                  ),
                },
                { key: "method", header: "Method", render: (r) => r.payment_method },
                { key: "reference", header: "Reference", render: (r) => r.reference ?? "—" },
                {
                  key: "when",
                  header: "Received",
                  align: "right",
                  render: (r) => dateTime(r.received_at),
                },
              ]}
            />
          </Card>
        </div>

        <Card>
          <CardHeader title="Summary" />
          <CardBody className="space-y-2 text-sm">
            <Row label="Status" value={<StatusBadge status={invoice.status} />} />
            <Row label="Subtotal" value={money(invoice.subtotal, invoice.currency)} />
            <Row label="Tax" value={money(invoice.tax_total, invoice.currency)} />
            <Row label="Total" value={money(invoice.total, invoice.currency)} />
            <Row label="Paid" value={money(invoice.amount_paid, invoice.currency)} />
            <div className="mt-2 border-t border-line pt-2">
              <Row
                label="Outstanding"
                value={
                  <span
                    className={`text-base font-semibold ${
                      invoice.amount_due > 0 ? "text-warning" : "text-positive"
                    }`}
                  >
                    {money(invoice.amount_due, invoice.currency)}
                  </span>
                }
              />
            </div>
            {invoice.order_id ? (
              <p className="pt-2 text-xs text-ink-3">
                Raised from sales order {invoice.order_id}.
              </p>
            ) : null}
          </CardBody>
        </Card>
      </div>

      <PaymentModal
        open={paying}
        invoice={invoice}
        onClose={() => setPaying(false)}
        onDone={() => {
          setPaying(false);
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

function PaymentModal({
  open,
  invoice,
  onClose,
  onDone,
}: {
  open: boolean;
  invoice: Invoice;
  onClose: () => void;
  onDone: () => void;
}) {
  const [amount, setAmount] = React.useState("");
  const [method, setMethod] = React.useState("bank_transfer");
  const [reference, setReference] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    if (open) {
      // Settling in full is the common case, so pre-fill it.
      setAmount(String(invoice.amount_due));
      setError(null);
    }
  }, [open, invoice.amount_due]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/v1/finance/invoices/${invoice.id}/pay`, {
        amount: Number(amount),
        payment_method: method,
        reference: reference || undefined,
      });
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Record payment for ${invoice.invoice_number}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={busy}>
            {busy ? "Recording…" : "Record payment"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field
          label="Amount"
          hint={`Outstanding: ${money(invoice.amount_due, invoice.currency)}`}
        >
          <Input
            type="number"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Method">
          <select
            className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          >
            <option value="bank_transfer">Bank transfer</option>
            <option value="card">Card</option>
            <option value="cash">Cash</option>
            <option value="cheque">Cheque</option>
          </select>
        </Field>
        <Field label="Reference">
          <Input value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}
