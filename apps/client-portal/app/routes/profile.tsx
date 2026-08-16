import type { Route } from "./+types/profile";
import { appContext } from "~/lib/session";
import { Card, CardBody, CardHeader, PageHeader } from "~/components/ui";

export async function clientLoader() {
  // Already resolved by the shell; this just reads the shared result.
  return appContext();
}

export default function Profile({ loaderData }: Route.ComponentProps) {
  const { user, activeOrg, organizations } = loaderData;

  return (
    <div>
      <PageHeader title="Profile" description="Your sign-in and account details." />

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader title="You" />
          <CardBody className="space-y-2 text-sm">
            <Row label="Name" value={user?.name || "—"} />
            <Row label="Email" value={user?.email ?? "—"} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Account" />
          <CardBody className="space-y-2 text-sm">
            <Row label="Name" value={activeOrg?.name ?? "—"} />
            <Row
              label="Account ID"
              value={<span className="font-mono text-xs">{activeOrg?.id ?? "—"}</span>}
            />
            {organizations.length > 1 ? (
              <p className="pt-2 text-xs text-ink-3">
                You have access to {organizations.length} accounts. Switch between
                them from the header.
              </p>
            ) : null}
          </CardBody>
        </Card>
      </div>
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
