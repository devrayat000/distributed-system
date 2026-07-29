import * as React from "react";
import { useNavigate } from "react-router";
import { authClient, useSession } from "~/lib/auth-client";
import { refreshGatewayToken } from "~/lib/api";
import { Button, Card, ErrorNote, Field, Input } from "~/components/ui";

export default function Onboarding() {
  const navigate = useNavigate();
  const { data: session, isPending } = useSession();

  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isPending && !session?.user) navigate("/login", { replace: true });
  }, [isPending, session, navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        // Slugs are unique across the instance, so a suffix keeps two
        // "Acme"s from colliding on the very first screen a user sees.
        .concat("-", Math.random().toString(36).slice(2, 6));

      const created = await authClient.organization.create({ name, slug });
      if (created.error) {
        setError(created.error.message ?? "Could not create the organization.");
        return;
      }

      // The creator becomes admin; the token has to be reminted so org_id and
      // org_role reach the services.
      await authClient.organization.setActive({
        organizationId: (created.data as { id: string }).id,
      });
      await refreshGatewayToken();

      window.location.href = "/";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the organization.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-lg font-semibold">Create your organization</h1>
        <p className="mt-0.5 mb-5 text-sm text-ink-2">
          Every record in this system belongs to an organization. You will be its
          administrator.
        </p>

        <form onSubmit={submit} className="space-y-3">
          <Field label="Organization name">
            <Input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Acme Industrial"
            />
          </Field>

          <ErrorNote error={error} />

          <Button
            type="submit"
            variant="primary"
            className="w-full"
            disabled={busy || name.trim().length === 0}
            onClick={submit}
          >
            {busy ? "Creating…" : "Create organization"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
