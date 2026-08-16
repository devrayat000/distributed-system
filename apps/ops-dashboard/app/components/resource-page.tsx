import * as React from "react";
import {
  Form,
  Link,
  useLocation,
  useNavigate,
  useNavigation,
  useSearchParams,
  useSubmit,
} from "react-router";
import type { ActionFailure } from "~/lib/api";
import { PAGE_SIZE, withoutParam, withParam } from "~/lib/resource";
import { canWrite, WRITE_ROLES } from "~/lib/auth-client";
import { useOrg } from "~/components/org-context";
import { DataTable, Pagination, type Column } from "./data-table";
import {
  Button,
  buttonClass,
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
 * filter-paginate-create page; only the columns and the fields differ.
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
  /** Which service owns this, for the write-permission check. */
  domain: keyof typeof WRITE_ROLES;
  /** From the route's clientLoader. */
  rows: T[];
  total: number;
  error?: string | null;
  /** From the route's clientAction, when a create failed validation. */
  actionData?: ActionFailure | null;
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

export function ResourcePage<T extends { id?: string }>({
  title,
  description,
  domain,
  rows,
  total,
  error,
  actionData,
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
  const [searchParams, setSearchParams] = useSearchParams();
  const navigation = useNavigation();
  const location = useLocation();
  const submit = useSubmit();

  const writable = canWrite(domain, role) && Boolean(createFields?.length);

  const search = searchParams.get("q") ?? "";
  const sort = searchParams.get("sort") ?? defaultSort;
  const order = searchParams.get("order") === "asc" ? "asc" : "desc";
  const offset = Number(searchParams.get("offset") ?? 0);
  const creating = searchParams.has("new");

  // Typing should not fire a request per keystroke. A ref and a timeout, not
  // an effect: the debounce belongs to the event, not to the render.
  const debounce = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const newHref = `${location.pathname}?${withParam(searchParams, "new", "1")}`;

  return (
    <div>
      <PageHeader
        title={title}
        description={description}
        actions={
          <>
            {actions}
            {writable ? (
              <Link to={newHref} className={buttonClass({ variant: "primary" })}>
                New
              </Link>
            ) : null}
          </>
        }
      />

      {children}

      <ErrorNote error={error} />

      <Card className="mt-3">
        {searchable || filters?.length ? (
          // One GET form: searching keeps the filters, filtering keeps the
          // search, and both reset paging by leaving `offset` out.
          <Form
            method="get"
            className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5"
          >
            {sort ? <input type="hidden" name="sort" value={sort} /> : null}
            <input type="hidden" name="order" value={order} />

            {searchable ? (
              <Input
                name="q"
                defaultValue={search}
                placeholder="Search…"
                className="h-8 max-w-56"
                aria-label={`Search ${title.toLowerCase()}`}
                onChange={(e) => {
                  const form = e.currentTarget.form;
                  if (debounce.current) clearTimeout(debounce.current);
                  debounce.current = setTimeout(
                    () => void submit(form, { replace: true }),
                    300,
                  );
                }}
              />
            ) : null}

            {filters?.map((filter) => (
              <Select
                key={filter.name}
                name={filter.name}
                aria-label={filter.label}
                className="h-8 w-auto"
                defaultValue={searchParams.get(filter.name) ?? ""}
                onChange={(e) => void submit(e.currentTarget.form)}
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
          </Form>
        ) : null}

        <DataTable
          columns={columns}
          rows={rows}
          loading={navigation.state === "loading"}
          onRowClick={onRowClick}
          sort={sort}
          order={order}
          onSortChange={(nextSort, nextOrder) => {
            setSearchParams((prev) => {
              prev.set("sort", nextSort);
              prev.set("order", nextOrder);
              prev.delete("offset");
              return prev;
            });
          }}
          emptyTitle={`No ${title.toLowerCase()} yet`}
          emptyDescription={
            search
              ? "No records match that search."
              : writable
                ? `Create the first one to get started.`
                : undefined
          }
          emptyAction={
            writable && !search ? (
              <Link to={newHref} className={buttonClass({ variant: "primary" })}>
                New
              </Link>
            ) : undefined
          }
        />

        <Pagination
          total={total}
          limit={PAGE_SIZE}
          offset={offset}
          onChange={(next) =>
            setSearchParams((prev) => {
              prev.set("offset", String(next));
              return prev;
            })
          }
        />
      </Card>

      {creating && createFields?.length ? (
        <CreateModal
          title={`New ${title.replace(/s$/, "").toLowerCase()}`}
          fields={createFields}
          actionData={actionData}
          closeTo={`${location.pathname}?${withoutParam(searchParams, "new")}`}
        />
      ) : null}
    </div>
  );
}

/**
 * Posts to the clientAction of whichever route renders it. The action redirects
 * on success, which is what closes this.
 */
export function CreateModal({
  title,
  fields,
  actionData,
  closeTo,
  intent,
}: {
  title: string;
  fields: FormField[];
  actionData?: ActionFailure | null;
  closeTo: string;
  /** Set when the route's action serves more than one kind of write. */
  intent?: string;
}) {
  const navigate = useNavigate();
  const navigation = useNavigation();
  const saving = navigation.state === "submitting";

  return (
    <Modal
      open
      onClose={() => void navigate(closeTo)}
      title={title}
      footer={
        <>
          <Link to={closeTo} className={buttonClass({ variant: "outline" })}>
            Cancel
          </Link>
          <Button
            type="submit"
            form="resource-create-form"
            variant="primary"
            disabled={saving}
          >
            {saving ? "Saving…" : "Create"}
          </Button>
        </>
      }
    >
      <Form method="post" id="resource-create-form" className="space-y-3">
        {intent ? <input type="hidden" name="intent" value={intent} /> : null}

        {fields.map((field) => (
          <Field key={field.name} label={field.label} hint={field.hint}>
            {field.type === "textarea" ? (
              <Textarea
                name={field.name}
                required={field.required}
                placeholder={field.placeholder}
                defaultValue={field.defaultValue}
              />
            ) : field.type === "select" ? (
              <Select
                name={field.name}
                required={field.required}
                defaultValue={field.defaultValue ?? ""}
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
                name={field.name}
                type={field.type ?? "text"}
                step={field.type === "number" ? "any" : undefined}
                required={field.required}
                placeholder={field.placeholder}
                defaultValue={field.defaultValue}
              />
            )}
          </Field>
        ))}

        <ValidationError failure={actionData} />
      </Form>
    </Modal>
  );
}

/** Surfaces the per-field issues the services return, not just the summary. */
function ValidationError({ failure }: { failure?: ActionFailure | null }) {
  if (!failure) return null;

  if (failure.issues) {
    return (
      <div
        role="alert"
        className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger"
      >
        <p className="font-medium">{failure.error}</p>
        <ul className="mt-1 list-inside list-disc">
          {failure.issues.map((issue, i) => (
            <li key={i}>
              {issue.path?.join(".") ?? "field"}: {issue.message}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return <ErrorNote error={failure.error} />;
}
