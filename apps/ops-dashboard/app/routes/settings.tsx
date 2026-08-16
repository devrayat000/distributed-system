import { Form, useNavigation } from "react-router";
import type { Route } from "./+types/settings";
import { withError } from "~/lib/api";
import { authClient, ROLE_LABELS, type OrgRole } from "~/lib/auth-client";
import { appContext } from "~/lib/session";
import { DataTable } from "~/components/data-table";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorNote,
  Field,
  Input,
  PageHeader,
  Select,
} from "~/components/ui";
import { date } from "~/lib/format";

interface Member {
  id: string;
  role: string;
  createdAt: string;
  user?: { id: string; name?: string | null; email: string };
}

interface Invitation {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string;
}

interface SettingsData {
  members: Member[];
  invitations: Invitation[];
}

export async function clientLoader() {
  const context = await appContext();

  const data = await withError<SettingsData>(
    { members: [], invitations: [] },
    async () => {
      if (!context.activeOrg) return { members: [], invitations: [] };

      const full = await authClient.organization.getFullOrganization({
        query: { organizationId: context.activeOrg.id },
      });

      // The client plugin is configured without our custom `ac`/`roles`, so
      // its inferred shape knows only owner/admin/member. The server is the
      // authority on roles; widen here rather than duplicating the access
      // control definition in the browser bundle.
      const org = full.data as unknown as
        | { members?: Member[]; invitations?: Invitation[] }
        | undefined;

      return {
        members: org?.members ?? [],
        invitations: (org?.invitations ?? []).filter((i) => i.status === "pending"),
      };
    },
  );

  return { ...data, context };
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const organizationId = String(form.get("organizationId"));
  if (!organizationId) return { error: "No active organization.", sent: false };

  try {
    const result = await authClient.organization.inviteMember({
      email: String(form.get("email")),
      // Same reason as the loader: `accountant`, `sales_rep` and
      // `inventory_manager` are defined on the server's access control.
      role: String(form.get("role")) as never,
      organizationId,
    });

    if (result.error) {
      return {
        error: result.error.message ?? "Could not send the invitation.",
        sent: false,
      };
    }
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : String(err),
      sent: false,
    };
  }

  return { error: null, sent: true };
}

export default function Settings({ loaderData, actionData }: Route.ComponentProps) {
  const { members, invitations, context, error } = loaderData;
  const { user, activeOrg, role } = context;
  const isAdmin = role === "admin";

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Organization, members and your own profile."
      />

      <ErrorNote error={error} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Organization" />
          <CardBody className="space-y-2 text-sm">
            <Row label="Name" value={activeOrg?.name ?? "—"} />
            <Row
              label="ID"
              value={<span className="font-mono text-xs">{activeOrg?.id ?? "—"}</span>}
            />
            <Row
              label="Your role"
              value={<Badge tone="accent">{ROLE_LABELS[role as OrgRole] ?? role}</Badge>}
            />
            <p className="pt-2 text-xs text-ink-3">
              This ID is the tenant boundary. Every record in every service
              carries it, and the gateway writes it into each request from your
              signed token.
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Your profile" />
          <CardBody className="space-y-2 text-sm">
            <Row label="Name" value={user?.name || "—"} />
            <Row label="Email" value={user?.email ?? "—"} />
            <Row
              label="User ID"
              value={<span className="font-mono text-xs">{user?.id ?? "—"}</span>}
            />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Roles" description="What each role may change." />
          <CardBody className="space-y-1.5 text-xs text-ink-2">
            <p><strong className="text-ink">Admin</strong> — everything.</p>
            <p><strong className="text-ink">Sales rep</strong> — CRM records.</p>
            <p><strong className="text-ink">Inventory manager</strong> — products, stock, orders.</p>
            <p><strong className="text-ink">Accountant</strong> — invoices, payments, the ledger.</p>
            <p><strong className="text-ink">Member</strong> — read only.</p>
            <p className="pt-2 text-ink-3">
              Enforced by each service, not only hidden in this UI.
            </p>
          </CardBody>
        </Card>
      </div>

      {isAdmin ? (
        <InviteCard
          organizationId={activeOrg?.id}
          error={actionData?.error ?? null}
          sent={actionData?.sent ?? false}
        />
      ) : null}

      <Card className="mt-4">
        <CardHeader title="Members" description={`${members.length} in this organization.`} />
        <DataTable
          rows={members}
          emptyTitle="No members"
          columns={[
            {
              key: "user",
              header: "User",
              render: (r) => (
                <div>
                  <div className="font-medium">{r.user?.name || r.user?.email}</div>
                  <div className="text-xs text-ink-3">{r.user?.email}</div>
                </div>
              ),
            },
            {
              key: "role",
              header: "Role",
              render: (r) => (
                <Badge tone={r.role === "admin" ? "accent" : "neutral"}>
                  {ROLE_LABELS[r.role as OrgRole] ?? r.role}
                </Badge>
              ),
            },
            {
              key: "joined",
              header: "Joined",
              align: "right",
              render: (r) => date(r.createdAt),
            },
          ]}
        />
      </Card>

      {invitations.length > 0 ? (
        <Card className="mt-4">
          <CardHeader
            title="Pending invitations"
            description="No mail server is configured, so the invitation link is written to the auth service log."
          />
          <DataTable
            rows={invitations}
            columns={[
              { key: "email", header: "Email", render: (r) => r.email },
              {
                key: "role",
                header: "Role",
                render: (r) => <Badge>{ROLE_LABELS[r.role as OrgRole] ?? r.role}</Badge>,
              },
              {
                key: "expires",
                header: "Expires",
                align: "right",
                render: (r) => date(r.expiresAt),
              },
            ]}
          />
        </Card>
      ) : null}
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-ink-2">{label}</span>
      <span>{value}</span>
    </div>
  );
}

function InviteCard({
  organizationId,
  error,
  sent,
}: {
  organizationId: string | undefined;
  error: string | null;
  sent: boolean;
}) {
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";

  return (
    <Card className="mt-4">
      <CardHeader
        title="Invite a member"
        description="The role decides what they may change once they accept."
      />
      <CardBody>
        <Form method="post" className="grid gap-3 sm:grid-cols-3 sm:items-end">
          <input type="hidden" name="organizationId" value={organizationId ?? ""} />

          <Field label="Email">
            <Input
              type="email"
              name="email"
              required
              placeholder="colleague@company.com"
            />
          </Field>
          <Field label="Role">
            <Select name="role" defaultValue="member">
              {(Object.keys(ROLE_LABELS) as OrgRole[]).map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Sending…" : "Send invitation"}
          </Button>
        </Form>

        {sent ? (
          <p className="mt-3 text-xs text-positive">
            Invitation created. The link is in the auth service log.
          </p>
        ) : null}
        <div className="mt-3">
          <ErrorNote error={error} />
        </div>
      </CardBody>
    </Card>
  );
}
