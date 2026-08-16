import * as React from "react";
import { Form, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/login";
import { authClient } from "~/lib/auth-client";
import { appContext, resetAppContext } from "~/lib/session";
import { Button, Card, ErrorNote, Field, Input } from "~/components/ui";

export async function clientLoader() {
  const context = await appContext();
  if (context.user) throw redirect("/");
  return null;
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const mode = form.get("mode") === "signup" ? "signup" : "signin";
  const email = String(form.get("email"));
  const password = String(form.get("password"));
  const name = String(form.get("name") ?? "");

  try {
    const result =
      mode === "signup"
        ? await authClient.signUp.email({ email, password, name: name || email })
        : await authClient.signIn.email({ email, password });

    if (result.error) {
      return { error: result.error.message ?? "Could not sign in." };
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not sign in." };
  }

  // The session cookie alone does not open the gateway; Traefik verifies a
  // JWT, so mint one before the first API call is made. The shell's loader
  // sends a brand-new account on to onboarding from here.
  resetAppContext();
  await appContext();
  return redirect("/");
}

export default function Login({ actionData }: Route.ComponentProps) {
  const navigation = useNavigation();
  const [mode, setMode] = React.useState<"signin" | "signup">("signin");

  const busy = navigation.state !== "idle";

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-lg font-semibold">
          {mode === "signup" ? "Create an account" : "Sign in"}
        </h1>
        <p className="mt-0.5 mb-5 text-sm text-ink-2">
          Operations dashboard · Lead-to-cash ERP &amp; CRM
        </p>

        <Form method="post" className="space-y-3">
          <input type="hidden" name="mode" value={mode} />

          {mode === "signup" ? (
            <Field label="Name">
              <Input name="name" autoComplete="name" placeholder="Ada Lovelace" />
            </Field>
          ) : null}

          <Field label="Email">
            <Input
              type="email"
              name="email"
              required
              autoComplete="email"
              placeholder="you@company.com"
            />
          </Field>

          <Field
            label="Password"
            hint={mode === "signup" ? "At least 8 characters." : undefined}
          >
            <Input
              type="password"
              name="password"
              required
              minLength={8}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
            />
          </Field>

          <ErrorNote error={actionData?.error} />

          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            {busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}
          </Button>
        </Form>

        <button
          type="button"
          className="mt-4 w-full text-xs text-ink-2 hover:text-ink"
          onClick={() => setMode(mode === "signup" ? "signin" : "signup")}
        >
          {mode === "signup"
            ? "Already have an account? Sign in"
            : "No account yet? Create one"}
        </button>
      </Card>
    </div>
  );
}
