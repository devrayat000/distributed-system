import * as React from "react";
import { useFetcher, useRevalidator } from "react-router";
import type { Route } from "./+types/jobs";
import { actionError, api, withError, type ActionFailure } from "~/lib/api";
import { appContext } from "~/lib/session";
import { DataTable } from "~/components/data-table";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ErrorNote,
  PageHeader,
  StatusBadge,
} from "~/components/ui";
import { dateTime, number, relativeTime } from "~/lib/format";

interface QueueInfo {
  name: string;
  owner: string;
  counts: Record<string, number>;
}

interface JobRun {
  id: string;
  queue: string;
  name: string;
  data: Record<string, unknown>;
  attempts: number;
  progress: number | object;
  failedReason: string | null;
  finishedOn: number | null;
  processedOn: number | null;
  timestamp: number;
}

/** Queue depths change without anything on this page doing it, so poll. */
const POLL_MS = 5000;

export async function clientLoader() {
  await appContext();

  return withError<{ queues: QueueInfo[]; runs: JobRun[] }>(
    { queues: [], runs: [] },
    async () => {
      const [q, r] = await Promise.all([
        api.get<{ queues: QueueInfo[] }>("/api/v1/jobs/queues"),
        api.get<{ runs: JobRun[] }>("/api/v1/jobs/runs"),
      ]);
      return { queues: q.queues ?? [], runs: r.runs ?? [] };
    },
  );
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const queue = encodeURIComponent(String(form.get("queue")));

  try {
    await api.post(`/api/v1/jobs/queues/${queue}/jobs/${String(form.get("id"))}/retry`);
  } catch (err) {
    return actionError(err);
  }
  return null;
}

export default function Jobs({ loaderData }: Route.ComponentProps) {
  const { queues, runs, error } = loaderData;
  const fetcher = useFetcher<ActionFailure | null>();
  const revalidator = useRevalidator();

  // A timer subscription, not a fetch: the loader is still the only thing that
  // talks to the API, this just asks it to run again.
  React.useEffect(() => {
    const timer = setInterval(() => void revalidator.revalidate(), POLL_MS);
    return () => clearInterval(timer);
  }, [revalidator]);

  function statusOf(run: JobRun) {
    if (run.failedReason) return "failed";
    if (run.finishedOn) return "completed";
    if (run.processedOn) return "active";
    return "pending";
  }

  return (
    <div>
      <PageHeader
        title="Background jobs"
        description="Long-running work runs on BullMQ. Queues are drained by whichever service owns the work — the PDF and report queues by the Python document worker, the rest by the Node jobs service."
        actions={
          <Button variant="outline" onClick={() => void revalidator.revalidate()}>
            Refresh
          </Button>
        }
      />

      <ErrorNote error={error ?? fetcher.data?.error} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {queues.map((queue) => (
          <Card key={queue.name} className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-mono text-sm font-medium">{queue.name}</p>
                <p className="mt-0.5 text-xs text-ink-3">{queue.owner}</p>
              </div>
              {queue.counts.failed > 0 ? (
                <Badge tone="danger">{number(queue.counts.failed)} failed</Badge>
              ) : queue.counts.active > 0 ? (
                <Badge tone="warning">Running</Badge>
              ) : (
                <Badge tone="positive">Idle</Badge>
              )}
            </div>

            <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
              {(["waiting", "active", "completed", "failed"] as const).map((key) => (
                <div key={key}>
                  <dt className="text-[11px] text-ink-3 capitalize">{key}</dt>
                  <dd
                    className={
                      key === "failed" && queue.counts.failed > 0
                        ? "text-sm font-semibold text-danger"
                        : "text-sm font-semibold"
                    }
                  >
                    {number(queue.counts[key] ?? 0)}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>
        ))}
      </div>

      <Card className="mt-4">
        <CardHeader
          title="Recent jobs"
          description="Scoped to this organization. A failed job can be retried; BullMQ keeps its original payload."
        />
        <DataTable
          rows={runs}
          emptyTitle="No jobs yet"
          emptyDescription="Issue an invoice or generate a report to put work on a queue."
          columns={[
            {
              key: "queue",
              header: "Queue",
              render: (r) => <span className="font-mono text-xs">{r.queue}</span>,
            },
            {
              key: "status",
              header: "Status",
              render: (r) => <StatusBadge status={statusOf(r)} />,
            },
            {
              key: "detail",
              header: "Detail",
              render: (r) => (
                <span className="text-xs text-ink-2">
                  {String(
                    r.data?.entityNumber ??
                      r.data?.reportType ??
                      r.data?.subject ??
                      r.data?.task ??
                      "—",
                  )}
                </span>
              ),
            },
            {
              key: "attempts",
              header: "Attempts",
              align: "right",
              render: (r) => number(r.attempts),
            },
            {
              key: "when",
              header: "Queued",
              align: "right",
              render: (r) => (
                <span title={dateTime(r.timestamp)}>{relativeTime(r.timestamp)}</span>
              ),
            },
            {
              key: "retry",
              header: "",
              align: "right",
              render: (r) =>
                r.failedReason ? (
                  <div className="flex items-center justify-end gap-2">
                    <span
                      className="max-w-40 truncate text-xs text-danger"
                      title={r.failedReason}
                    >
                      {r.failedReason}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={fetcher.state !== "idle"}
                      onClick={() =>
                        void fetcher.submit(
                          { queue: r.queue, id: r.id },
                          { method: "post" },
                        )
                      }
                    >
                      Retry
                    </Button>
                  </div>
                ) : null,
            },
          ]}
        />
      </Card>
    </div>
  );
}
