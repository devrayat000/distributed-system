import * as React from "react";
import { api } from "~/lib/api";
import { BarSeries, ChartWithTable, RankedBars, TrendLine } from "~/components/charts";
import {
  Card,
  CardBody,
  CardHeader,
  ErrorNote,
  PageHeader,
  Skeleton,
  Stat,
} from "~/components/ui";
import { humanize, money, monthLabel, number, percent } from "~/lib/format";

interface CrmSummary {
  pipeline: { stage: string; count: number; value: number }[];
  totals: { openValue: number; wonValue: number; openCount: number; wonCount: number };
  leads: { status: string; count: number }[];
  accounts: number;
  revenueByMonth: { month: string; value: number }[];
}

interface RevenueReport {
  months: { month: string; invoiced: number; collected: number; invoice_count: number }[];
}

interface ArAging {
  buckets: Record<string, { invoice_count: number; outstanding: number }>;
  total_outstanding: number;
}

interface InventorySummary {
  products: number;
  on_hand: number;
  reserved: number;
  available: number;
  low_stock: number;
  open_orders: number;
  stock_value: number;
}

const AGING_LABELS: Record<string, string> = {
  current: "Not yet due",
  "1_30": "1–30 days",
  "31_60": "31–60 days",
  "61_90": "61–90 days",
  over_90: "Over 90 days",
};

export default function Analytics() {
  const [crm, setCrm] = React.useState<CrmSummary | null>(null);
  const [revenue, setRevenue] = React.useState<RevenueReport | null>(null);
  const [aging, setAging] = React.useState<ArAging | null>(null);
  const [inventory, setInventory] = React.useState<InventorySummary | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const [c, r, a, i] = await Promise.all([
          api.get<CrmSummary>("/api/v1/crm/summary"),
          api.get<RevenueReport>("/api/v1/finance/reports/revenue"),
          api.get<ArAging>("/api/v1/finance/reports/ar-aging"),
          api.get<InventorySummary>("/api/v1/inventory/summary"),
        ]);
        setCrm(c);
        setRevenue(r);
        setAging(a);
        setInventory(i);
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
        <Skeleton className="h-72" />
        <Skeleton className="h-72" />
      </div>
    );
  }

  const revenueRows = (revenue?.months ?? []).map((m) => ({
    month: monthLabel(m.month),
    invoiced: m.invoiced,
    collected: m.collected,
  }));

  const agingRows = Object.entries(aging?.buckets ?? {})
    // Object key order is not guaranteed, and an aging report only makes sense
    // oldest-last.
    .sort(
      ([a], [b]) =>
        ["current", "1_30", "31_60", "61_90", "over_90"].indexOf(a) -
        ["current", "1_30", "31_60", "61_90", "over_90"].indexOf(b),
    )
    .map(([key, value]) => ({
      label: AGING_LABELS[key] ?? key,
      value: value.outstanding,
      count: value.invoice_count,
    }));

  const pipelineRows = (crm?.pipeline ?? []).map((p) => ({
    label: humanize(p.stage),
    value: p.value ?? 0,
    count: p.count,
  }));

  const leadRows = (crm?.leads ?? []).map((l) => ({
    label: humanize(l.status),
    value: l.count,
  }));

  const won = crm?.totals.wonCount ?? 0;
  const lost =
    crm?.pipeline.find((p) => p.stage === "closed_lost")?.count ?? 0;
  const winRate = won + lost > 0 ? (won / (won + lost)) * 100 : 0;

  const invoiced = revenue?.months.reduce((s, m) => s + m.invoiced, 0) ?? 0;
  const collected = revenue?.months.reduce((s, m) => s + m.collected, 0) ?? 0;

  const avgDeal =
    (crm?.totals.wonCount ?? 0) > 0
      ? (crm?.totals.wonValue ?? 0) / crm!.totals.wonCount
      : 0;

  return (
    <div>
      <PageHeader
        title="Analytics"
        description="Cross-module figures, computed by the services that own the data."
      />

      <ErrorNote error={error} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Win rate"
          value={percent(winRate)}
          hint={`${number(won)} won · ${number(lost)} lost`}
          tone={winRate >= 50 ? "positive" : "neutral"}
        />
        <Stat label="Average won deal" value={money(avgDeal)} />
        <Stat
          label="Collection rate"
          value={invoiced > 0 ? percent((collected / invoiced) * 100) : "—"}
          hint={`${money(collected)} of ${money(invoiced)}`}
        />
        <Stat
          label="Stock value"
          value={money(inventory?.stock_value ?? 0)}
          hint={`${number(inventory?.products ?? 0)} products`}
        />
      </div>

      <Card className="mt-4">
        <CardHeader
          title="Invoiced against collected"
          description="Both measures are money on one scale, so they share one axis. The gap between them is working capital tied up in receivables."
        />
        <CardBody>
          {revenueRows.length === 0 ? (
            <Empty message="No invoices issued yet." />
          ) : (
            <ChartWithTable
              tableRows={revenueRows}
              tableColumns={[
                { key: "month", label: "Month" },
                { key: "invoiced", label: "Invoiced", format: (v) => money(v as number) },
                { key: "collected", label: "Collected", format: (v) => money(v as number) },
              ]}
            >
              <BarSeries
                data={revenueRows}
                xKey="month"
                series={[
                  { key: "invoiced", label: "Invoiced" },
                  { key: "collected", label: "Collected" },
                ]}
                height={280}
              />
            </ChartWithTable>
          )}
        </CardBody>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Receivables by age"
            description={`${money(aging?.total_outstanding ?? 0)} outstanding in total.`}
          />
          <CardBody>
            {agingRows.every((r) => r.value === 0) ? (
              <Empty message="Nothing outstanding." />
            ) : (
              <ChartWithTable
                tableRows={agingRows}
                tableColumns={[
                  { key: "label", label: "Age" },
                  { key: "count", label: "Invoices", format: (v) => number(v as number) },
                  { key: "value", label: "Outstanding", format: (v) => money(v as number) },
                ]}
              >
                <RankedBars data={agingRows} />
              </ChartWithTable>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Pipeline by stage"
            description="Every deal, including those already closed."
          />
          <CardBody>
            {pipelineRows.length === 0 ? (
              <Empty message="No deals yet." />
            ) : (
              <ChartWithTable
                tableRows={pipelineRows}
                tableColumns={[
                  { key: "label", label: "Stage" },
                  { key: "count", label: "Deals", format: (v) => number(v as number) },
                  { key: "value", label: "Value", format: (v) => money(v as number) },
                ]}
              >
                <RankedBars data={pipelineRows} />
              </ChartWithTable>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Won revenue trend"
            description="Deals closed won, by the month they closed."
          />
          <CardBody>
            {(crm?.revenueByMonth ?? []).length === 0 ? (
              <Empty message="No closed-won deals yet." />
            ) : (
              <TrendLine
                data={crm!.revenueByMonth.map((m) => ({
                  month: monthLabel(m.month),
                  value: m.value,
                }))}
                xKey="month"
                series={[{ key: "value", label: "Won revenue" }]}
              />
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Leads by status"
            description="Counts, not currency."
          />
          <CardBody>
            {leadRows.length === 0 ? (
              <Empty message="No leads yet." />
            ) : (
              <RankedBars data={leadRows} valueFormat="number" />
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function Empty({ message }: { message: string }) {
  return <p className="py-12 text-center text-sm text-ink-2">{message}</p>;
}
