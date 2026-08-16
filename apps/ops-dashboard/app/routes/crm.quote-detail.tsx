import * as React from "react";
import {
  Form,
  Link,
  redirect,
  useFetcher,
  useNavigate,
  useNavigation,
} from "react-router";
import type { Route } from "./+types/crm.quote-detail";
import { actionError, api } from "~/lib/api";
import { appContext } from "~/lib/session";
import { canWrite } from "~/lib/auth-client";
import { withoutParams } from "~/lib/resource";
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

export async function clientLoader({ params, request }: Route.ClientLoaderArgs) {
  await appContext();

  const [quoteRes, linesRes] = await Promise.all([
    api.get<{ quote: Quote }>(`/api/v1/crm/quotes/${params.id}`),
    api.get<{ lines: Line[] }>(`/api/v1/crm/quotes/${params.id}/lines`),
  ]);

  return {
    quote: quoteRes.quote,
    lines: linesRes.lines ?? [],
    addingLine: new URL(request.url).searchParams.has("add-line"),
  };
}

export async function clientAction({ params, request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const base = `/api/v1/crm/quotes/${params.id}`;

  try {
    switch (form.get("intent")) {
      case "set-status":
        await api.patch(`${base}/status`, { status: String(form.get("status")) });
        break;

      case "remove-line":
        await api.delete(`${base}/lines/${String(form.get("lineId"))}`);
        break;

      case "add-line":
        await api.post(`${base}/lines`, {
          description: String(form.get("description")),
          skuCode: String(form.get("skuCode") ?? "") || undefined,
          quantity: Number(form.get("quantity") || 1),
          unitPrice: Number(form.get("unitPrice") || 0),
          discountPct: Number(form.get("discountPct") || 0),
          taxRate: Number(form.get("taxRate") || 0),
        });
        break;

      default:
        return null;
    }
  } catch (err) {
    return actionError(err);
  }

  // Totals are recomputed server-side from the lines, so the page is reloaded
  // rather than patched locally.
  return redirect(withoutParams(request, "add-line"));
}

export default function QuoteDetail({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { quote, lines, addingLine } = loaderData;
  const { role } = useOrg();
  const writable = canWrite("crm", role);
  const fetcher = useFetcher();

  const isDraft = quote.status === "draft";

  const setStatus = (status: string) =>
    void fetcher.submit({ intent: "set-status", status }, { method: "post" });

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
                <Button variant="primary" onClick={() => setStatus("sent")}>
                  Send quote
                </Button>
              ) : null}
              {quote.status === "sent" ? (
                <>
                  <Button variant="primary" onClick={() => setStatus("accepted")}>
                    Mark accepted
                  </Button>
                  <Button variant="outline" onClick={() => setStatus("rejected")}>
                    Mark rejected
                  </Button>
                </>
              ) : null}
            </>
          ) : null
        }
      />

      <ErrorNote error={fetcher.data?.error} />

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
                <Link to="?add-line=1" className={buttonClass({ size: "sm" })}>
                  Add line
                </Link>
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
                render: (r) => (
                  <span className="font-medium">{money(r.lineTotal, quote.currency)}</span>
                ),
              },
              {
                key: "remove",
                header: "",
                align: "right",
                render: (r) =>
                  writable && isDraft ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void fetcher.submit(
                          { intent: "remove-line", lineId: r.id },
                          { method: "post" },
                        )
                      }
                    >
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

      {addingLine ? (
        <AddLineModal
          closeTo={`/crm/quotes/${quote.id}`}
          error={actionData?.error ?? null}
        />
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

function AddLineModal({
  closeTo,
  error,
}: {
  closeTo: string;
  error: string | null;
}) {
  const navigate = useNavigate();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";

  return (
    <Modal
      open
      onClose={() => void navigate(closeTo)}
      title="Add line item"
      footer={
        <>
          <Link to={closeTo} className={buttonClass({ variant: "outline" })}>
            Cancel
          </Link>
          <Button
            type="submit"
            form="add-line-form"
            variant="primary"
            disabled={busy}
          >
            {busy ? "Adding…" : "Add line"}
          </Button>
        </>
      }
    >
      <Form method="post" id="add-line-form" className="space-y-3">
        <input type="hidden" name="intent" value="add-line" />

        <Field label="Description">
          <Input name="description" required />
        </Field>
        <Field label="SKU" hint="Free text: SKUs live in the inventory service.">
          <Input name="skuCode" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Quantity">
            <Input name="quantity" type="number" step="any" defaultValue="1" />
          </Field>
          <Field label="Unit price">
            <Input name="unitPrice" type="number" step="any" />
          </Field>
          <Field label="Discount %">
            <Input name="discountPct" type="number" step="any" defaultValue="0" />
          </Field>
          <Field label="Tax %">
            <Input name="taxRate" type="number" step="any" defaultValue="0" />
          </Field>
        </div>
        <ErrorNote error={error} />
      </Form>
    </Modal>
  );
}
