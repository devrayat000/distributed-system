import * as React from "react";
import { Link } from "react-router";
import { api } from "~/lib/api";
import {
  Card,
  CardBody,
  CardHeader,
  ErrorNote,
  PageHeader,
  Skeleton,
  Stat,
  StatusBadge,
} from "~/components/ui";
import { date, money, number } from "~/lib/format";

interface FinanceSummary {
  invoice_count: number;
  invoiced: number;
  collected: number;
  outstanding: number;
  overdue_count: number;
  overdue_amount: number;
}

interface Invoice {
  id: string;
  invoice_number: string;
  status: string;
  currency: string;
  total: number;
  amount_due: number;
  due_date: string;
}

interface Quote {
  id: string;
  quoteNumber: string;
  status: string;
  currency: string;
  total: string;
  validUntil: string | null;
}

export default function Overview() {
  const [summary, setSummary] = React.useState<FinanceSummary | null>(null);
  const [invoices, setInvoices] = React.useState<Invoice[]>([]);
  const [quotes, setQuotes] = React.useState<Quote[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    void (async () => {
      setLoading(true);
      try {
        const [s, i, q] = await Promise.all([
          api.get<FinanceSummary>("/api/v1/finance/summary"),
          api.get<{ invoices: Invoice[] }>("/api/v1/finance/invoices", { limit: 5 }),
          api.get<{ quotes: Quote[] }>("/api/v1/crm/quotes", {
            limit: 5,
            status: "sent",
          }),
        ]);
        setSummary(s);
        setInvoices(i.invoices ?? []);
        setQuotes(q.quotes ?? []);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      </div>
    );
  }

  const openInvoices = invoices.filter((i) => i.amount_due > 0);

  return (
    <div>
      <PageHeader
        title="Overview"
        description="Your quotes, invoices and orders."
      />

      <ErrorNote error={error} />

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat
          label="Balance due"
          value={money(summary?.outstanding ?? 0)}
          hint={`${number(openInvoices.length)} open invoices`}
          tone={(summary?.outstanding ?? 0) > 0 ? "warning" : "positive"}
        />
        <Stat
          label="Overdue"
          value={money(summary?.overdue_amount ?? 0)}
          hint={`${number(summary?.overdue_count ?? 0)} past due`}
          tone={(summary?.overdue_amount ?? 0) > 0 ? "danger" : "neutral"}
        />
        <Stat
          label="Quotes awaiting your decision"
          value={number(quotes.length)}
          hint="Sent, not yet accepted or declined"
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Recent invoices"
            action={
              <Link to="/invoices" className="text-xs text-accent hover:underline">
                View all
              </Link>
            }
          />
          <CardBody className="space-y-2">
            {invoices.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-2">
                No invoices yet.
              </p>
            ) : (
              invoices.map((invoice) => (
                <Link
                  key={invoice.id}
                  to={`/invoices/${invoice.id}`}
                  className="flex items-center justify-between rounded-md px-2 py-1.5 hover:bg-surface-2"
                >
                  <div>
                    <p className="text-sm font-medium">{invoice.invoice_number}</p>
                    <p className="text-xs text-ink-3">Due {date(invoice.due_date)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium">
                      {money(invoice.total, invoice.currency)}
                    </p>
                    <StatusBadge status={invoice.status} />
                  </div>
                </Link>
              ))
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Quotes to review"
            action={
              <Link to="/quotes" className="text-xs text-accent hover:underline">
                View all
              </Link>
            }
          />
          <CardBody className="space-y-2">
            {quotes.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-2">
                Nothing awaiting your decision.
              </p>
            ) : (
              quotes.map((quote) => (
                <div
                  key={quote.id}
                  className="flex items-center justify-between rounded-md px-2 py-1.5"
                >
                  <div>
                    <p className="text-sm font-medium">{quote.quoteNumber}</p>
                    <p className="text-xs text-ink-3">
                      {quote.validUntil ? `Valid until ${date(quote.validUntil)}` : "No expiry"}
                    </p>
                  </div>
                  <p className="text-sm font-medium">
                    {money(quote.total, quote.currency)}
                  </p>
                </div>
              ))
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
