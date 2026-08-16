import {
  Form,
  useNavigation,
  useRevalidator,
  useSubmit,
} from "react-router";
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

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  await appContext();

  const type = new URL(request.url).searchParams.get("document_type") ?? "";

  return withError<{ documents: RenderedDoc[]; type: string }>(
    { documents: [], type },
    async () => {
      const data = await api.get<{ documents: RenderedDoc[] }>("/api/v1/documents", {
        limit: 200,
        document_type: type || undefined,
      });
      return { documents: data.documents ?? [], type };
    },
  );
}

export default function Documents({ loaderData }: Route.ComponentProps) {
  const { documents, type, error } = loaderData;
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const submit = useSubmit();

  return (
    <div>
      <PageHeader
        title="Documents"
        description="Every PDF this system has rendered, held in object storage. Downloads stream back through the API, so the tenant check covers the bytes and not just the listing."
        actions={
          <Button variant="outline" onClick={() => void revalidator.revalidate()}>
            Refresh
          </Button>
        }
      />

      <ErrorNote error={error} />

      <Card className="mt-3">
        <CardHeader
          title="Rendered documents"
          action={
            <Form method="get">
              <Select
                name="document_type"
                className="h-8 w-auto"
                aria-label="Filter by type"
                defaultValue={type}
                onChange={(e) => void submit(e.currentTarget.form)}
              >
                <option value="">All types</option>
                <option value="invoice">Invoices</option>
                <option value="quote">Quotes</option>
                <option value="sales_order">Sales orders</option>
              </Select>
            </Form>
          }
        />
        <DataTable
          loading={navigation.state === "loading"}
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
