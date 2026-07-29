import * as React from "react";
import { api, ApiError } from "~/lib/api";
import { canWrite, WRITE_ROLES } from "~/lib/auth-client";
import { useOrg } from "~/components/org-context";
import { DataTable, Pagination, type Column } from "./data-table";
import {
  Button,
  Card,
  ErrorNote,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Textarea,
} from "./ui";

/**
 * A create form is described, not written.
 *
 * Fifteen resources across three services all need the same list-search-
 * filter-paginate-create-delete page; only the columns and the fields differ.
 */
export interface FormField {
  name: string;
  label: string;
  type?: "text" | "number" | "email" | "date" | "textarea" | "select";
  options?: { value: string; label: string }[];
  required?: boolean;
  placeholder?: string;
  hint?: string;
  defaultValue?: string;
}

export interface FilterSpec {
  name: string;
  label: string;
  options: { value: string; label: string }[];
}

export interface ResourcePageProps<T> {
  title: string;
  description?: string;
  /** e.g. "/api/v1/crm/accounts" */
  endpoint: string;
  /** The key the list lives under in the response envelope. */
  listKey: string;
  /** Which service owns this, for the write-permission check. */
  domain: keyof typeof WRITE_ROLES;
  columns: Column<T>[];
  createFields?: FormField[];
  filters?: FilterSpec[];
  searchable?: boolean;
  defaultSort?: string;
  onRowClick?: (row: T) => void;
  /** Extra buttons in the page header. */
  actions?: React.ReactNode;
  /** Shown above the table -- a summary strip, a chart. */
  children?: React.ReactNode;
}

const PAGE_SIZE = 25;

export function ResourcePage<T extends { id?: string }>({
  title,
  description,
  endpoint,
  listKey,
  domain,
  columns,
  createFields,
  filters,
  searchable = true,
  defaultSort,
  onRowClick,
  actions,
  children,
}: ResourcePageProps<T>) {
  const { role } = useOrg();
  const writable = canWrite(domain, role) && Boolean(createFields?.length);

  const [rows, setRows] = React.useState<T[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<unknown>(null);

  const [search, setSearch] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [filterValues, setFilterValues] = React.useState<Record<string, string>>({});
  const [offset, setOffset] = React.useState(0);
  const [sort, setSort] = React.useState(defaultSort);
  const [order, setOrder] = React.useState<"asc" | "desc">("desc");

  const [creating, setCreating] = React.useState(false);

  // Typing should not fire a request per keystroke.
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setOffset(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<Record<string, unknown>>(endpoint, {
        limit: PAGE_SIZE,
        offset,
        q: debouncedSearch || undefined,
        sort,
        order,
        ...filterValues,
      });
      setRows((data[listKey] as T[]) ?? []);
      setTotal(Number(data.total ?? (data[listKey] as T[])?.length ?? 0));
    } catch (err) {
      setError(err);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [endpoint, listKey, offset, debouncedSearch, sort, order, filterValues]);

  React.useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <PageHeader
        title={title}
        description={description}
        actions={
          <>
            {actions}
            {writable ? (
              <Button variant="primary" onClick={() => setCreating(true)}>
                New
              </Button>
            ) : null}
          </>
        }
      />

      {children}

      <ErrorNote error={error} />

      <Card className="mt-3">
        {searchable || filters?.length ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
            {searchable ? (
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search…"
                className="h-8 max-w-56"
                aria-label={`Search ${title.toLowerCase()}`}
              />
            ) : null}

            {filters?.map((filter) => (
              <Select
                key={filter.name}
                aria-label={filter.label}
                className="h-8 w-auto"
                value={filterValues[filter.name] ?? ""}
                onChange={(e) => {
                  setFilterValues((prev) => ({
                    ...prev,
                    [filter.name]: e.target.value,
                  }));
                  setOffset(0);
                }}
              >
                <option value="">All {filter.label.toLowerCase()}</option>
                {filter.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            ))}

            <span className="ml-auto text-xs text-ink-3">
              {total} {total === 1 ? "record" : "records"}
            </span>
          </div>
        ) : null}

        <DataTable
          columns={columns}
          rows={rows}
          loading={loading}
          onRowClick={onRowClick}
          sort={sort}
          order={order}
          onSortChange={(nextSort, nextOrder) => {
            setSort(nextSort);
            setOrder(nextOrder);
            setOffset(0);
          }}
          emptyTitle={`No ${title.toLowerCase()} yet`}
          emptyDescription={
            debouncedSearch
              ? "No records match that search."
              : writable
                ? `Create the first one to get started.`
                : undefined
          }
          emptyAction={
            writable && !debouncedSearch ? (
              <Button variant="primary" onClick={() => setCreating(true)}>
                New
              </Button>
            ) : undefined
          }
        />

        <Pagination
          total={total}
          limit={PAGE_SIZE}
          offset={offset}
          onChange={setOffset}
        />
      </Card>

      {createFields?.length ? (
        <CreateModal
          open={creating}
          onClose={() => setCreating(false)}
          title={`New ${title.replace(/s$/, "").toLowerCase()}`}
          endpoint={endpoint}
          fields={createFields}
          onCreated={() => {
            setCreating(false);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

export function CreateModal({
  open,
  onClose,
  title,
  endpoint,
  fields,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  endpoint: string;
  fields: FormField[];
  onCreated: () => void;
}) {
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  React.useEffect(() => {
    if (!open) return;
    setValues(
      Object.fromEntries(
        fields.filter((f) => f.defaultValue).map((f) => [f.name, f.defaultValue!]),
      ),
    );
    setError(null);
  }, [open, fields]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      // Numbers must go over the wire as numbers: the services validate
      // types, and "5" is not 5.
      const body: Record<string, unknown> = {};
      for (const field of fields) {
        const raw = values[field.name];
        if (raw === undefined || raw === "") continue;
        body[field.name] = field.type === "number" ? Number(raw) : raw;
      }

      await api.post(endpoint, body);
      onCreated();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            form="resource-create-form"
            onClick={(e) => submit(e as unknown as React.FormEvent)}
            disabled={saving}
          >
            {saving ? "Saving…" : "Create"}
          </Button>
        </>
      }
    >
      <form id="resource-create-form" onSubmit={submit} className="space-y-3">
        {fields.map((field) => (
          <Field key={field.name} label={field.label} hint={field.hint}>
            {field.type === "textarea" ? (
              <Textarea
                value={values[field.name] ?? ""}
                required={field.required}
                placeholder={field.placeholder}
                onChange={(e) =>
                  setValues((v) => ({ ...v, [field.name]: e.target.value }))
                }
              />
            ) : field.type === "select" ? (
              <Select
                value={values[field.name] ?? ""}
                required={field.required}
                onChange={(e) =>
                  setValues((v) => ({ ...v, [field.name]: e.target.value }))
                }
              >
                <option value="">Select…</option>
                {field.options?.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                type={field.type ?? "text"}
                step={field.type === "number" ? "any" : undefined}
                value={values[field.name] ?? ""}
                required={field.required}
                placeholder={field.placeholder}
                onChange={(e) =>
                  setValues((v) => ({ ...v, [field.name]: e.target.value }))
                }
              />
            )}
          </Field>
        ))}

        {error ? <ValidationError error={error} /> : null}
      </form>
    </Modal>
  );
}

/** Surfaces the per-field issues the services return, not just the summary. */
function ValidationError({ error }: { error: unknown }) {
  if (error instanceof ApiError && Array.isArray(error.details)) {
    return (
      <div
        role="alert"
        className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger"
      >
        <p className="font-medium">{error.message}</p>
        <ul className="mt-1 list-inside list-disc">
          {(error.details as { path?: (string | number)[]; message: string }[]).map(
            (issue, i) => (
              <li key={i}>
                {issue.path?.join(".") ?? "field"}: {issue.message}
              </li>
            ),
          )}
        </ul>
      </div>
    );
  }
  return <ErrorNote error={error} />;
}
