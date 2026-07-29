import { useSession } from "~/lib/auth-client";
import { useOrg } from "~/components/org-context";
import { Card, CardBody, CardHeader, PageHeader } from "~/components/ui";

export default function Profile() {
  const { data: session } = useSession();
  const { activeOrg, organizations } = useOrg();

  return (
    <div>
      <PageHeader title="Profile" description="Your sign-in and account details." />

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader title="You" />
          <CardBody className="space-y-2 text-sm">
            <Row label="Name" value={session?.user.name || "—"} />
            <Row label="Email" value={session?.user.email ?? "—"} />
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
