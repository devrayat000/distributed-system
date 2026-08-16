import * as React from "react";
import { Form, Link, redirect, useNavigate, useNavigation } from "react-router";
import type { Route } from "./+types/invoice-detail";
import { actionError, api, downloadFile } from "~/lib/api";
import { appContext } from "~/lib/session";
import { DataTable } from "~/components/data-table";
import {
  Button,
  buttonClass,
  Card,
  CardBody,
  CardHeader,
  ErrorNote,
  Modal,
  PageHeader,
  StatusBadge,
} from "~/components/ui";
import { date, money } from "~/lib/format";

interface InvoiceLine {
  id: string;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

interface Invoice {
  id: string;
  invoice_number: string;
  status: string;
  currency: string;
  subtotal: number;
  tax_total: number;
  total: number;
  amount_paid: number;
  amount_due: number;
  issue_date: string;
  due_date: string;
  notes: string | null;
  lines?: InvoiceLine[];
}

interface RenderedDoc {
  id: string;
  status: string;
}

export async function clientLoader({ params, request }: Route.ClientLoaderArgs) {
  await appContext();

  // Unlike a list, this page is nothing without its invoice, so a failure here
  // belongs on the error boundary rather than in a note above an empty page.
  const data = await api.get<{ invoice: Invoice }>(
    `/api/v1/finance/invoices/${params.id}`,
  );

  // The PDF comes from a background job, so it may not exist yet.
  const docs = await api
    .get<{ documents: RenderedDoc[] }>("/api/v1/documents", {
      entity_id: params.id,
    })
    .catch(() => ({ documents: [] as RenderedDoc[] }));

  return {
    invoice: data.invoice,
    doc: docs.documents?.find((d) => d.status === "completed") ?? null,
    paying: new URL(request.url).searchParams.has("pay"),
  };
}

export async function clientAction({ params }: Route.ClientActionArgs) {
  try {
    // No amount means settle in full; the service works out the balance so
    // the client cannot pay a stale figure.
    await api.post(`/api/v1/finance/invoices/${params.id}/pay`, {
      payment_method: "card",
    });
  } catch (err) {
    return actionError(err);
  }

  return redirect(`/invoices/${params.id}`);
}

export default function InvoiceDetail({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { invoice, doc, paying } = loaderData;

  return (
    <div>
      <Link to="/invoices" className="text-xs text-accent hover:underline">
        ← All invoices
      </Link>

      <PageHeader
        title={invoice.invoice_number}
        description={`Issued ${date(invoice.issue_date)} · due ${date(invoice.due_date)}`}
        actions={
          <>
            {doc ? (
              <Button
                variant="outline"
                onClick={() =>
                  void downloadFile(
                    `/api/v1/documents/${doc.id}/download`,
                    `${invoice.invoice_number}.pdf`,
                  )
                }
              >
                Download PDF
              </Button>
            ) : null}
            {invoice.amount_due > 0 && invoice.status !== "draft" ? (
              <Link
                to={`/invoices/${invoice.id}?pay=1`}
                className={buttonClass({ variant: "primary" })}
              >
                Pay {money(invoice.amount_due, invoice.currency)}
              </Link>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Line items" />
          <DataTable
            rows={invoice.lines ?? []}
            emptyTitle="No lines"
            columns={[
              {
                key: "description",
                header: "Description",
                render: (r) => r.description,
              },
              {
                key: "qty",
                header: "Qty",
                align: "right",
                render: (r) => Number(r.quantity),
              },
              {
                key: "unit",
                header: "Unit",
                align: "right",
                render: (r) => money(r.unit_price, invoice.currency),
              },
              {
                key: "total",
                header: "Amount",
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
          <CardHeader title="Summary" />
          <CardBody className="space-y-2 text-sm">
            <Row label="Status" value={<StatusBadge status={invoice.status} />} />
            <Row label="Subtotal" value={money(invoice.subtotal, invoice.currency)} />
            <Row label="Tax" value={money(invoice.tax_total, invoice.currency)} />
            <Row label="Total" value={money(invoice.total, invoice.currency)} />
            <Row label="Paid" value={money(invoice.amount_paid, invoice.currency)} />
            <div className="mt-2 border-t border-line pt-2">
              <Row
                label="Balance due"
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
            {invoice.notes ? (
              <p className="pt-2 text-xs whitespace-pre-wrap text-ink-3">
                {invoice.notes}
              </p>
            ) : null}
          </CardBody>
        </Card>
      </div>

      {paying ? (
        <PayModal invoice={invoice} error={actionData?.error ?? null} />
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

function PayModal({
  invoice,
  error,
}: {
  invoice: Invoice;
  error: string | null;
}) {
  const navigate = useNavigate();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  const close = `/invoices/${invoice.id}`;

  return (
    <Modal
      open
      onClose={() => void navigate(close)}
      title={`Pay ${invoice.invoice_number}`}
      footer={
        <Form method="post" className="flex gap-2">
          <Link to={close} className={buttonClass({ variant: "outline" })}>
            Cancel
          </Link>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy
              ? "Processing…"
              : `Pay ${money(invoice.amount_due, invoice.currency)}`}
          </Button>
        </Form>
      }
    >
      <p className="text-sm text-ink-2">
        This settles the outstanding balance of{" "}
        <strong className="text-ink">
          {money(invoice.amount_due, invoice.currency)}
        </strong>
        . A receipt is recorded against the invoice and the ledger is updated in
        the same transaction.
      </p>
      <p className="mt-2 text-xs text-ink-3">
        No payment provider is wired up in this environment; the payment is
        recorded directly.
      </p>
      <div className="mt-3">
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}
