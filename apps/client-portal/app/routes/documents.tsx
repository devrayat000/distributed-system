import type { Route } from "./+types/documents";
import { api, downloadFile, withError } from "~/lib/api";
import { appContext } from "~/lib/session";
import { DataTable } from "~/components/data-table";
import {
  Button,
  Card,
  CardHeader,
  ErrorNote,
  PageHeader,
  StatusBadge,
} from "~/components/ui";
import { dateTime, humanize, number } from "~/lib/format";

interface RenderedDoc {
  id: string;
  document_type: string;
  entity_number: string | null;
  entity_id: string;
  status: string;
  size_bytes: number | null;
  created_at: string;
}

export async function clientLoader() {
  await appContext();

  return withError<{ documents: RenderedDoc[] }>({ documents: [] }, async () => {
    const data = await api.get<{ documents: RenderedDoc[] }>("/api/v1/documents", {
      limit: 100,
    });
    // Internal reports are not the client's business.
    return {
      documents: (data.documents ?? []).filter(
        (d) => !d.document_type.startsWith("report:"),
      ),
    };
  });
}

export default function Documents({ loaderData }: Route.ComponentProps) {
  const { documents, error } = loaderData;

  return (
    <div>
      <PageHeader
        title="Documents"
        description="Your invoices and quotes as PDFs."
      />

      <ErrorNote error={error} />

      <Card>
        <CardHeader title="All documents" />
        <DataTable
          rows={documents}
          emptyTitle="No documents yet"
          emptyDescription="A PDF appears here once an invoice or quote has been issued to you."
          columns={[
            {
              key: "number",
              header: "Document",
              render: (r) => (
                <div>
                  <div className="font-medium">{r.entity_number ?? r.entity_id}</div>
                  <div className="text-xs text-ink-3">{humanize(r.document_type)}</div>
                </div>
              ),
            },
            {
              key: "status",
              header: "Status",
              render: (r) => <StatusBadge status={r.status} />,
            },
            {
              key: "size",
              header: "Size",
              align: "right",
              render: (r) =>
                r.size_bytes ? `${number(Math.round(r.size_bytes / 1024))} KB` : "—",
            },
            {
              key: "created",
              header: "Issued",
              align: "right",
              render: (r) => dateTime(r.created_at),
            },
            {
              key: "download",
              header: "",
              align: "right",
              // A download is a stream to disk, not a data mutation, so it
              // stays a plain handler rather than an action.
              render: (r) =>
                r.status === "completed" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void downloadFile(
                        `/api/v1/documents/${r.id}/download`,
                        `${r.entity_number ?? r.id}.pdf`,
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
