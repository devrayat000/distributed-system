import * as React from "react";
import { api, downloadFile } from "~/lib/api";
import { DataTable } from "~/components/data-table";
import {
  Button,
  Card,
  CardHeader,
  ErrorNote,
  PageHeader,
  Select,
  StatusBadge,
} from "~/components/ui";
import { dateTime, humanize, number } from "~/lib/format";

interface RenderedDoc {
  id: string;
  document_type: string;
  entity_id: string;
  entity_number: string | null;
  status: string;
  size_bytes: number | null;
  error_message: string | null;
  created_at: string;
}

export default function Documents() {
  const [documents, setDocuments] = React.useState<RenderedDoc[]>([]);
  const [type, setType] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<{ documents: RenderedDoc[] }>("/api/v1/documents", {
        limit: 200,
        document_type: type || undefined,
      });
      setDocuments(data.documents ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [type]);

  React.useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <PageHeader
        title="Documents"
        description="Every PDF this system has rendered, held in object storage. Downloads stream back through the API, so the tenant check covers the bytes and not just the listing."
        actions={
          <Button variant="outline" onClick={() => void load()}>
            Refresh
          </Button>
        }
      />

      <ErrorNote error={error} />

      <Card className="mt-3">
        <CardHeader
          title="Rendered documents"
          action={
            <Select
              className="h-8 w-auto"
              aria-label="Filter by type"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="">All types</option>
              <option value="invoice">Invoices</option>
              <option value="quote">Quotes</option>
              <option value="sales_order">Sales orders</option>
            </Select>
          }
        />
        <DataTable
          loading={loading}
          rows={documents}
          emptyTitle="No documents yet"
          emptyDescription="Send a quote or issue an invoice; the PDF is rendered by a background job."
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
              header: "Rendered",
              align: "right",
              render: (r) => dateTime(r.created_at),
            },
            {
              key: "action",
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
                        `${r.entity_number ?? r.id}.pdf`,
                      )
                    }
                  >
                    Download
                  </Button>
                ) : r.error_message ? (
                  <span className="text-xs text-danger" title={r.error_message}>
                    Render failed
                  </span>
                ) : null,
            },
          ]}
        />
      </Card>
    </div>
  );
}
