import * as React from "react";
import { Link } from "react-router";
import { api } from "~/lib/api";
import { BarSeries, ChartWithTable, RankedBars } from "~/components/charts";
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
import { compactMoney, humanize, money, monthLabel, number } from "~/lib/format";

interface CrmSummary {
  pipeline: { stage: string; count: number; value: number }[];
  totals: { openValue: number; wonValue: number; openCount: number; wonCount: number };
  leads: { status: string; count: number }[];
  accounts: number;
  openActivities: number;
  revenueByMonth: { month: string; value: number }[];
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

interface FinanceSummary {
  invoice_count: number;
  invoiced: number;
  collected: number;
  outstanding: number;
  overdue_count: number;
  overdue_amount: number;
  ledger_balanced: boolean;
}

export default function Dashboard() {
  const [crm, setCrm] = React.useState<CrmSummary | null>(null);
  const [inventory, setInventory] = React.useState<InventorySummary | null>(null);
  const [finance, setFinance] = React.useState<FinanceSummary | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    void (async () => {
      setLoading(true);
      // One slow service should not blank the whole dashboard, so each panel
      // settles independently.
      const [crmRes, invRes, finRes] = await Promise.allSettled([
        api.get<CrmSummary>("/api/v1/crm/summary"),
        api.get<InventorySummary>("/api/v1/inventory/summary"),
        api.get<FinanceSummary>("/api/v1/finance/summary"),
      ]);

      if (crmRes.status === "fulfilled") setCrm(crmRes.value);
      if (invRes.status === "fulfilled") setInventory(invRes.value);
      if (finRes.status === "fulfilled") setFinance(finRes.value);

      const failed = [crmRes, invRes, finRes].filter((r) => r.status === "rejected");
      if (failed.length === 3) setError((failed[0] as PromiseRejectedResult).reason);

      setLoading(false);
    })();
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  const revenue = (crm?.revenueByMonth ?? []).map((r) => ({
    month: monthLabel(r.month),
    value: r.value,
  }));

  const pipeline = (crm?.pipeline ?? [])
    .filter((p) => !p.stage.startsWith("closed_"))
    .map((p) => ({ label: humanize(p.stage), value: p.value ?? 0 }));

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Live figures from the CRM, inventory and finance services."
      />

      <ErrorNote error={error} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Open pipeline"
          value={money(crm?.totals.openValue ?? 0)}
          hint={`${number(crm?.totals.openCount ?? 0)} open deals`}
        />
        <Stat
          label="Closed won"
          value={money(crm?.totals.wonValue ?? 0)}
          hint={`${number(crm?.totals.wonCount ?? 0)} deals won`}
          tone="positive"
        />
        <Stat
          label="Outstanding receivables"
          value={money(finance?.outstanding ?? 0)}
          hint={`${number(finance?.invoice_count ?? 0)} invoices issued`}
        />
        <Stat
          label="Overdue"
          value={money(finance?.overdue_amount ?? 0)}
          hint={`${number(finance?.overdue_count ?? 0)} past due`}
          tone={(finance?.overdue_amount ?? 0) > 0 ? "danger" : "neutral"}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Won revenue by month"
            description="Value of deals closed won over the last six months."
          />
          <CardBody>
            {revenue.length === 0 ? (
              <p className="py-10 text-center text-sm text-ink-2">
                No deals have closed won yet.
              </p>
            ) : (
              <ChartWithTable
                tableRows={revenue}
                tableColumns={[
                  { key: "month", label: "Month" },
                  {
                    key: "value",
                    label: "Won revenue",
                    format: (v) => money(v as number),
                  },
                ]}
              >
                <BarSeries
                  data={revenue}
                  xKey="month"
                  series={[{ key: "value", label: "Won revenue" }]}
                />
              </ChartWithTable>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Open pipeline by stage"
            description="Value still in play."
          />
          <CardBody>
            {pipeline.length === 0 ? (
              <p className="py-10 text-center text-sm text-ink-2">
                No open deals.
              </p>
            ) : (
              <RankedBars data={pipeline} />
            )}
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Inventory" />
          <CardBody className="space-y-2 text-sm">
            <Line label="Products" value={number(inventory?.products ?? 0)} />
            <Line label="On hand" value={number(inventory?.on_hand ?? 0)} />
            <Line label="Reserved" value={number(inventory?.reserved ?? 0)} />
            <Line label="Available" value={number(inventory?.available ?? 0)} />
            <Line label="Stock value" value={money(inventory?.stock_value ?? 0)} />
            <Line
              label="Below reorder point"
              value={
                (inventory?.low_stock ?? 0) > 0 ? (
                  <span className="text-danger">{number(inventory!.low_stock)}</span>
                ) : (
                  "0"
                )
              }
            />
            <Link
              to="/inventory/stock"
              className="mt-2 inline-block text-xs text-accent hover:underline"
            >
              Open stock →
            </Link>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Leads by status" />
          <CardBody>
            {(crm?.leads ?? []).length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-2">No leads yet.</p>
            ) : (
              <div className="space-y-2">
                {crm!.leads.map((lead) => (
                  <div key={lead.status} className="flex items-center justify-between">
                    <StatusBadge status={lead.status} />
                    <span className="text-sm font-medium">{number(lead.count)}</span>
                  </div>
                ))}
              </div>
            )}
            <Link
              to="/crm/leads"
              className="mt-3 inline-block text-xs text-accent hover:underline"
            >
              Open leads →
            </Link>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Finance health" />
          <CardBody className="space-y-2 text-sm">
            <Line label="Invoiced" value={money(finance?.invoiced ?? 0)} />
            <Line label="Collected" value={money(finance?.collected ?? 0)} />
            <Line
              label="Collection rate"
              value={
                (finance?.invoiced ?? 0) > 0
                  ? `${Math.round(((finance!.collected ?? 0) / finance!.invoiced) * 100)}%`
                  : "—"
              }
            />
            <Line
              label="Trial balance"
              value={
                finance?.ledger_balanced ? (
                  <span className="text-positive">Balanced</span>
                ) : (
                  <span className="text-danger">Out of balance</span>
                )
              }
            />
            <Line
              label="Open activities"
              value={number(crm?.openActivities ?? 0)}
            />
            <Link
              to="/finance/invoices"
              className="mt-2 inline-block text-xs text-accent hover:underline"
            >
              Open invoices →
            </Link>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function Line({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-ink-2">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  );
}
