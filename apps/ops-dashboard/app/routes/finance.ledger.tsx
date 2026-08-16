import * as React from "react";
import { Form, useNavigation, useSubmit } from "react-router";
import type { Route } from "./+types/finance.ledger";
import { api, withError } from "~/lib/api";
import { appContext } from "~/lib/session";
import { DataTable } from "~/components/data-table";
import {
  Badge,
  Card,
  CardHeader,
  ErrorNote,
  PageHeader,
  Select,
  Stat,
} from "~/components/ui";
import { dateTime, money } from "~/lib/format";

interface LedgerEntry {
  id: string;
  entry_group: string;
  account_code: string;
  debit: number;
  credit: number;
  reference_type: string | null;
  reference_id: string | null;
  description: string | null;
  created_at: string;
}

interface Account {
  code: string;
  name: string;
  account_type: string;
  normal_balance: string;
}

interface LedgerResponse {
  ledger_entries: LedgerEntry[];
  page_totals: { debit: number; credit: number };
  trial_balance: { debit: number; credit: number; balanced: boolean };
}

interface LedgerData {
  ledger: LedgerResponse | null;
  accounts: Account[];
  accountCode: string;
}

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  await appContext();

  const accountCode =
    new URL(request.url).searchParams.get("account_code") ?? "";

  return withError<LedgerData>(
    { ledger: null, accounts: [], accountCode },
    async () => {
      const [ledger, coa] = await Promise.all([
        api.get<LedgerResponse>("/api/v1/finance/ledger", {
          limit: 200,
          account_code: accountCode || undefined,
        }),
        api.get<{ accounts: Account[] }>("/api/v1/finance/accounts"),
      ]);
      return { ledger, accounts: coa.accounts ?? [], accountCode };
    },
  );
}

export default function Ledger({ loaderData }: Route.ComponentProps) {
  const { ledger, accounts, accountCode, error } = loaderData;
  const navigation = useNavigation();
  const submit = useSubmit();

  const accountName = React.useMemo(() => {
    const map = new Map(accounts.map((a) => [a.code, a.name]));
    return (code: string) => map.get(code) ?? code;
  }, [accounts]);

  const trial = ledger?.trial_balance;

  return (
    <div>
      <PageHeader
        title="General ledger"
        description="Append-only double-entry. Every posting is balanced before it is written, so the trial balance is an invariant rather than a hope."
      />

      {trial ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Stat label="Total debits" value={money(trial.debit)} />
          <Stat label="Total credits" value={money(trial.credit)} />
          <Stat
            label="Trial balance"
            value={trial.balanced ? "Balanced" : "Out of balance"}
            tone={trial.balanced ? "positive" : "danger"}
            hint={
              trial.balanced
                ? "Debits equal credits across the whole ledger."
                : `Difference of ${money(Math.abs(trial.debit - trial.credit))}`
            }
          />
        </div>
      ) : null}

      <ErrorNote error={error} />

      <Card className="mt-3">
        <CardHeader
          title="Entries"
          action={
            <Form method="get">
              <Select
                name="account_code"
                className="h-8 w-auto"
                aria-label="Filter by account"
                defaultValue={accountCode}
                onChange={(e) => void submit(e.currentTarget.form)}
              >
                <option value="">All accounts</option>
                {accounts.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </Select>
            </Form>
          }
        />
        <DataTable
          loading={navigation.state === "loading"}
          rows={ledger?.ledger_entries ?? []}
          emptyTitle="No entries yet"
          emptyDescription="Issue an invoice or record a payment to post the first entry."
          columns={[
            {
              key: "account",
              header: "Account",
              render: (r) => (
                <div>
                  <div className="font-medium">{r.account_code}</div>
                  <div className="text-xs text-ink-3">{accountName(r.account_code)}</div>
                </div>
              ),
            },
            {
              key: "description",
              header: "Description",
              render: (r) => (
                <div>
                  <div>{r.description ?? "—"}</div>
                  {r.reference_type ? (
                    <Badge className="mt-0.5">{r.reference_type}</Badge>
                  ) : null}
                </div>
              ),
            },
            {
              key: "debit",
              header: "Debit",
              align: "right",
              render: (r) => (r.debit > 0 ? money(r.debit) : ""),
            },
            {
              key: "credit",
              header: "Credit",
              align: "right",
              render: (r) => (r.credit > 0 ? money(r.credit) : ""),
            },
            {
              key: "when",
              header: "Posted",
              align: "right",
              render: (r) => dateTime(r.created_at),
            },
          ]}
        />
      </Card>
    </div>
  );
}
