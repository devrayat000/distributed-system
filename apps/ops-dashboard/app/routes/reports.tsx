import { useFetcher, useRevalidator } from "react-router";
import type { Route } from "./+types/reports";
import {
  actionError,
  api,
  downloadFile,
  withError,
  type ActionFailure,
} from "~/lib/api";
import { appContext } from "~/lib/session";
import { DataTable } from "~/components/data-table";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorNote,
  PageHeader,
  StatusBadge,
} from "~/components/ui";
import { dateTime, number } from "~/lib/format";

interface RenderedDoc {
  id: string;
  document_type: string;
  entity_number: string | null;
  status: string;
  size_bytes: number | null;
  created_at: string;
}

const REPORTS = [
  {
    type: "ar_aging",
    title: "Accounts receivable aging",
    description:
      "Outstanding invoices bucketed by how far past due they are. Also produced automatically at 02:00 daily.",
  },
  {
    type: "sales_pipeline",
    title: "Sales pipeline",
    description: "Every open deal with its stage, value and expected close date.",
  },
  {
    type: "stock_valuation",
    title: "Stock valuation",
    description: "On-hand quantity at unit cost, per product and warehouse.",
  },
] as const;

export async function clientLoader() {
  await appContext();

  return withError<{ documents: RenderedDoc[] }>({ documents: [] }, async () => {
    const data = await api.get<{ documents: RenderedDoc[] }>("/api/v1/documents", {
      limit: 100,
    });
    // Reports carry a "report:" document_type; invoices and quotes live on
    // their own pages.
    return {
      documents: (data.documents ?? []).filter((d) =>
        d.document_type.startsWith("report:"),
      ),
    };
  });
}

/**
 * Generating a report is a queued job, not a request/response.
 *
 * Rendering can take a while and can fail; handing it to BullMQ means it
 * retries with backoff instead of timing out whoever clicked the button. The
 * row appears in the table on the next reload, once the worker has it.
 */
export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const reportType = String(form.get("reportType"));

  try {
    await api.post("/api/v1/jobs/reports", { reportType });
  } catch (err) {
    return actionError(err);
  }

  return { queued: reportType };
}

export default function Reports({ loaderData }: Route.ComponentProps) {
  const { documents, error } = loaderData;
  const fetcher = useFetcher<{ queued: string } | ActionFailure>();
  const revalidator = useRevalidator();

  const queuing =
    fetcher.state !== "idle" ? String(fetcher.formData?.get("reportType")) : null;
  const queued = fetcher.data && "queued" in fetcher.data ? fetcher.data.queued : null;

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Generated as background jobs by the document service and stored in object storage."
        actions={
          <Button variant="outline" onClick={() => void revalidator.revalidate()}>
            Refresh
          </Button>
        }
      />

      <ErrorNote
        error={error ?? (fetcher.data && "error" in fetcher.data ? fetcher.data.error : null)}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {REPORTS.map((report) => (
          <Card key={report.type} className="flex flex-col">
            <CardBody className="flex-1">
              <h2 className="text-sm font-semibold">{report.title}</h2>
              <p className="mt-1 text-xs text-ink-2">{report.description}</p>
            </CardBody>
            <div className="flex items-center justify-between border-t border-line px-4 py-2.5">
              {queued === report.type ? (
                <Badge tone="accent">Queued</Badge>
              ) : (
                <span />
              )}
              <fetcher.Form method="post">
                <input type="hidden" name="reportType" value={report.type} />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={queuing === report.type}
                >
                  {queuing === report.type ? "Queuing…" : "Generate"}
                </Button>
              </fetcher.Form>
            </div>
          </Card>
        ))}
      </div>

      <Card className="mt-4">
        <CardHeader
          title="Generated reports"
          description="Newest first. A report appears here once its job completes."
        />
        <DataTable
          rows={documents}
          emptyTitle="No reports yet"
          emptyDescription="Generate one above; it will appear here when the worker finishes."
          columns={[
            {
              key: "type",
              header: "Report",
              render: (r) => (
                <span className="font-medium">
                  {(r.document_type.split(":")[1] ?? r.document_type).replace(/_/g, " ")}
                </span>
              ),
            },
            { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
            {
              key: "size",
              header: "Size",
              align: "right",
              render: (r) =>
                r.size_bytes ? `${number(Math.round(r.size_bytes / 1024))} KB` : "—",
            },
            {
              key: "created",
              header: "Generated",
              align: "right",
              render: (r) => dateTime(r.created_at),
            },
            {
              key: "download",
              header: "",
              align: "right",
              render: (r) =>
                r.status === "completed" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void downloadFile(
                        `/api/v1/documents/${r.id}/download`,
                        `${r.document_type.replace(":", "-")}.pdf`,
                      )
                    }
                  >
                    Download
                  </Button>
                ) : null,
            },
          ]}
        />
      </Card>
    </div>
  );
}
