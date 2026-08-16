import { Form, Link, redirect, useNavigate, useNavigation } from "react-router";
import type { Route } from "./+types/quotes";
import { actionError, api, withError } from "~/lib/api";
import { appContext } from "~/lib/session";
import { DataTable } from "~/components/data-table";
import {
  Button,
  buttonClass,
  Card,
  CardHeader,
  ErrorNote,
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
  taxTotal: string;
  total: string;
  validUntil: string | null;
}

interface Line {
  id: string;
  description: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
}

interface QuotesData {
  quotes: Quote[];
  /** The quote being reviewed, and its lines, when ?review= is set. */
  reviewing: Quote | null;
  lines: Line[];
}

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  await appContext();

  const reviewId = new URL(request.url).searchParams.get("review");

  return withError<QuotesData>(
    { quotes: [], reviewing: null, lines: [] },
    async () => {
      const data = await api.get<{ quotes: Quote[] }>("/api/v1/crm/quotes", {
        limit: 100,
      });
      const quotes = data.quotes ?? [];

      const reviewing = reviewId
        ? (quotes.find((q) => q.id === reviewId) ?? null)
        : null;

      // Lines are only needed while the review modal is open, so they are
      // fetched alongside the list rather than on a second round trip.
      const lines = reviewing
        ? ((
            await api.get<{ lines: Line[] }>(
              `/api/v1/crm/quotes/${reviewing.id}/lines`,
            )
          ).lines ?? [])
        : [];

      return { quotes, reviewing, lines };
    },
  );
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const id = String(form.get("id"));
  const status = form.get("status") === "accepted" ? "accepted" : "rejected";

  try {
    await api.patch(`/api/v1/crm/quotes/${id}/status`, { status });
  } catch (err) {
    return actionError(err);
  }

  // Dropping ?review= closes the modal and revalidates the list in one go.
  return redirect("/quotes");
}

export default function Quotes({ loaderData, actionData }: Route.ComponentProps) {
  const { quotes, reviewing, lines, error } = loaderData;

  return (
    <div>
      <PageHeader
        title="Quotes"
        description="Accepting a quote flows straight through to fulfilment and billing."
      />

      <ErrorNote error={error} />

      <Card>
        <CardHeader title="All quotes" />
        <DataTable
          rows={quotes}
          emptyTitle="No quotes yet"
          emptyDescription="A quote appears here once it has been sent to you."
          columns={[
            {
              key: "number",
              header: "Quote",
              render: (r) => <span className="font-medium">{r.quoteNumber}</span>,
            },
            {
              key: "status",
              header: "Status",
              render: (r) => <StatusBadge status={r.status} />,
            },
            {
              key: "total",
              header: "Total",
              align: "right",
              render: (r) => money(r.total, r.currency),
            },
            {
              key: "valid",
              header: "Valid until",
              align: "right",
              render: (r) => date(r.validUntil),
            },
            {
              key: "action",
              header: "",
              align: "right",
              render: (r) =>
                r.status === "sent" ? (
                  <Link
                    to={`/quotes?review=${r.id}`}
                    className={buttonClass({ size: "sm", variant: "primary" })}
                  >
                    Review
                  </Link>
                ) : null,
            },
          ]}
        />
      </Card>

      {reviewing ? (
        <ReviewModal
          quote={reviewing}
          lines={lines}
          error={actionData?.error ?? null}
        />
      ) : null}
    </div>
  );
}

function ReviewModal({
  quote,
  lines,
  error,
}: {
  quote: Quote;
  lines: Line[];
  error: string | null;
}) {
  const navigate = useNavigate();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";

  return (
    <Modal
      open
      // Escape and the backdrop close the modal by dropping ?review=.
      onClose={() => void navigate("/quotes")}
      title={`Quote ${quote.quoteNumber}`}
      footer={
        <Form method="post" className="flex gap-2">
          <input type="hidden" name="id" value={quote.id} />
          <Link to="/quotes" className={buttonClass({ variant: "ghost" })}>
            Cancel
          </Link>
          <Button type="submit" name="status" value="rejected" variant="outline" disabled={busy}>
            Decline
          </Button>
          <Button type="submit" name="status" value="accepted" variant="primary" disabled={busy}>
            {busy ? "Working…" : "Accept quote"}
          </Button>
        </Form>
      }
    >
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left">
            <th scope="col" className="px-2 py-1.5 text-xs font-medium text-ink-2">
              Description
            </th>
            <th scope="col" className="px-2 py-1.5 text-right text-xs font-medium text-ink-2">
              Qty
            </th>
            <th scope="col" className="px-2 py-1.5 text-right text-xs font-medium text-ink-2">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id} className="border-b border-line last:border-0">
              <td className="px-2 py-1.5">{line.description}</td>
              <td className="px-2 py-1.5 text-right">{Number(line.quantity)}</td>
              <td className="px-2 py-1.5 text-right">
                {money(line.lineTotal, quote.currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
        <Row label="Subtotal" value={money(quote.subtotal, quote.currency)} />
        <Row label="Tax" value={money(quote.taxTotal, quote.currency)} />
        <div className="flex items-center justify-between pt-1 font-semibold">
          <span>Total</span>
          <span>{money(quote.total, quote.currency)}</span>
        </div>
      </div>

      <div className="mt-3">
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-ink-2">{label}</span>
      <span>{value}</span>
    </div>
  );
}
