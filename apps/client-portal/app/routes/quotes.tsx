import * as React from "react";
import { api } from "~/lib/api";
import { DataTable } from "~/components/data-table";
import {
  Button,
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

export default function Quotes() {
  const [quotes, setQuotes] = React.useState<Quote[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);
  const [reviewing, setReviewing] = React.useState<Quote | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ quotes: Quote[] }>("/api/v1/crm/quotes", {
        limit: 100,
      });
      setQuotes(data.quotes ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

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
          loading={loading}
          rows={quotes}
          emptyTitle="No quotes yet"
          emptyDescription="A quote appears here once it has been sent to you."
          columns={[
            {
              key: "number",
              header: "Quote",
              render: (r) => <span className="font-medium">{r.quoteNumber}</span>,
            },
            { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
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
                  <Button size="sm" variant="primary" onClick={() => setReviewing(r)}>
                    Review
                  </Button>
                ) : null,
            },
          ]}
        />
      </Card>

      <ReviewModal
        quote={reviewing}
        onClose={() => setReviewing(null)}
        onDone={() => {
          setReviewing(null);
          void load();
        }}
      />
    </div>
  );
}

function ReviewModal({
  quote,
  onClose,
  onDone,
}: {
  quote: Quote | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [lines, setLines] = React.useState<Line[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    if (!quote) return;
    setError(null);
    void api
      .get<{ lines: Line[] }>(`/api/v1/crm/quotes/${quote.id}/lines`)
      .then((d) => setLines(d.lines ?? []))
      .catch(setError);
  }, [quote]);

  if (!quote) return null;

  async function decide(status: "accepted" | "rejected") {
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/api/v1/crm/quotes/${quote!.id}/status`, { status });
      onDone();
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
      title={`Quote ${quote.quoteNumber}`}
      footer={
        <>
          <Button variant="outline" onClick={() => void decide("rejected")} disabled={busy}>
            Decline
          </Button>
          <Button variant="primary" onClick={() => void decide("accepted")} disabled={busy}>
            {busy ? "Working…" : "Accept quote"}
          </Button>
        </>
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
