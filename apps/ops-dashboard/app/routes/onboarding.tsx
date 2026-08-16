import { Form, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/onboarding";
import { authClient } from "~/lib/auth-client";
import { appContext, resetAppContext } from "~/lib/session";
import { Button, Card, ErrorNote, Field, Input } from "~/components/ui";

export async function clientLoader() {
  const context = await appContext();
  if (!context.user) throw redirect("/login");
  // Already in an organization: there is nothing to onboard.
  if (context.organizations.length > 0) throw redirect("/");
  return null;
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const name = String(form.get("name"));

  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    // Slugs are unique across the instance, so a suffix keeps two "Acme"s
    // from colliding on the very first screen a user sees.
    .concat("-", Math.random().toString(36).slice(2, 6));

  try {
    const created = await authClient.organization.create({ name, slug });
    if (created.error) {
      return {
        error: created.error.message ?? "Could not create the organization.",
      };
    }

    // The creator becomes admin; the token has to be reminted so org_id and
    // org_role reach the services.
    await authClient.organization.setActive({
      organizationId: (created.data as { id: string }).id,
    });
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "Could not create the organization.",
    };
  }

  resetAppContext();
  await appContext();
  return redirect("/");
}

export default function Onboarding({ actionData }: Route.ComponentProps) {
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-lg font-semibold">Create your organization</h1>
        <p className="mt-0.5 mb-5 text-sm text-ink-2">
          Every record in this system belongs to an organization. You will be its
          administrator.
        </p>

        <Form method="post" className="space-y-3">
          <Field label="Organization name">
            <Input name="name" required placeholder="Acme Industrial" />
          </Field>

          <ErrorNote error={actionData?.error} />

          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            {busy ? "Creating…" : "Create organization"}
          </Button>
        </Form>
      </Card>
    </div>
  );
}
