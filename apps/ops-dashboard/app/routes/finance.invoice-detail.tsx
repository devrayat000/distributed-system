import * as React from "react";
import {
  Form,
  Link,
  redirect,
  useFetcher,
  useNavigate,
  useNavigation,
} from "react-router";
import type { Route } from "./+types/finance.invoice-detail";
import { actionError, api, downloadFile } from "~/lib/api";
import { appContext } from "~/lib/session";
import { canWrite } from "~/lib/auth-client";
import { useOrg } from "~/components/org-context";
import { DataTable } from "~/components/data-table";
import {
  Button,
  buttonClass,
  Card,
  CardBody,
  CardHeader,
  ErrorNote,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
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

export async function clientLoader({ params, request }: Route.ClientLoaderArgs) {
  await appContext();

  const [invoiceRes, paymentsRes] = await Promise.all([
    api.get<{ invoice: Invoice }>(`/api/v1/finance/invoices/${params.id}`),
    api.get<{ payments: Payment[] }>("/api/v1/finance/payments", {
      invoice_id: params.id,
    }),
  ]);

  // The PDF is produced by a background job, so it may not exist yet.
  const docs = await api
    .get<{ documents: RenderedDoc[] }>("/api/v1/documents", {
      entity_id: params.id,
    })
    .catch(() => ({ documents: [] as RenderedDoc[] }));

  return {
    invoice: invoiceRes.invoice,
    payments: paymentsRes.payments ?? [],
    documents: docs.documents ?? [],
    paying: new URL(request.url).searchParams.has("pay"),
  };
}

export async function clientAction({ params, request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const base = `/api/v1/finance/invoices/${params.id}`;

  try {
    switch (form.get("intent")) {
      case "issue":
        await api.post(`${base}/issue`);
        return null;

      case "pay":
        await api.post(`${base}/pay`, {
          amount: Number(form.get("amount")),
          payment_method: String(form.get("payment_method")),
          reference: String(form.get("reference") ?? "") || undefined,
        });
        // Dropping ?pay closes the modal and revalidates in one step.
        return redirect(`/finance/invoices/${params.id}`);

      default:
        return null;
    }
  } catch (err) {
    return actionError(err);
  }
}

export default function InvoiceDetail({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { invoice, payments, documents, paying } = loaderData;
  const { role } = useOrg();
  const writable = canWrite("finance", role);
  const fetcher = useFetcher();

  const readyDoc = documents.find((d) => d.status === "completed");
  const pendingDoc = documents.find((d) => d.status === "pending");
  const issuing = fetcher.state === "submitting";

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
              <Button
                variant="primary"
                disabled={issuing}
                onClick={() =>
                  void fetcher.submit({ intent: "issue" }, { method: "post" })
                }
              >
                {issuing ? "Issuing…" : "Issue invoice"}
              </Button>
            ) : null}

            {writable && invoice.amount_due > 0 && invoice.status !== "draft" ? (
              <Link
                to={`/finance/invoices/${invoice.id}?pay=1`}
                className={buttonClass({ variant: "primary" })}
              >
                Record payment
              </Link>
            ) : null}
          </>
        }
      />

      <ErrorNote error={fetcher.data?.error} />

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
                    <span className="font-medium">
                      {money(r.amount, invoice.currency)}
                    </span>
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

      {paying ? (
        <PaymentModal invoice={invoice} error={actionData?.error ?? null} />
      ) : null}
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
  invoice,
  error,
}: {
  invoice: Invoice;
  error: string | null;
}) {
  const navigate = useNavigate();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  const closeTo = `/finance/invoices/${invoice.id}`;

  return (
    <Modal
      open
      onClose={() => void navigate(closeTo)}
      title={`Record payment for ${invoice.invoice_number}`}
      footer={
        <>
          <Link to={closeTo} className={buttonClass({ variant: "outline" })}>
            Cancel
          </Link>
          <Button
            type="submit"
            form="record-payment-form"
            variant="primary"
            disabled={busy}
          >
            {busy ? "Recording…" : "Record payment"}
          </Button>
        </>
      }
    >
      <Form method="post" id="record-payment-form" className="space-y-3">
        <input type="hidden" name="intent" value="pay" />

        <Field
          label="Amount"
          hint={`Outstanding: ${money(invoice.amount_due, invoice.currency)}`}
        >
          {/* Settling in full is the common case, so pre-fill it. */}
          <Input
            name="amount"
            type="number"
            step="any"
            defaultValue={String(invoice.amount_due)}
          />
        </Field>
        <Field label="Method">
          <Select name="payment_method" defaultValue="bank_transfer">
            <option value="bank_transfer">Bank transfer</option>
            <option value="card">Card</option>
            <option value="cash">Cash</option>
            <option value="cheque">Cheque</option>
          </Select>
        </Field>
        <Field label="Reference">
          <Input name="reference" />
        </Field>
        <ErrorNote error={error} />
      </Form>
    </Modal>
  );
}
