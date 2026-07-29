import * as React from "react";
import { useNavigate } from "react-router";
import { authClient, useSession } from "~/lib/auth-client";
import { refreshGatewayToken } from "~/lib/api";
import { Button, Card, ErrorNote, Field, Input } from "~/components/ui";

export default function Login() {
  const navigate = useNavigate();
  const { data: session, isPending } = useSession();

  const [mode, setMode] = React.useState<"signin" | "signup">("signin");
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isPending && session?.user) navigate("/", { replace: true });
  }, [isPending, session, navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const result =
        mode === "signup"
          ? await authClient.signUp.email({ email, password, name: name || email })
          : await authClient.signIn.email({ email, password });

      if (result.error) {
        setError(result.error.message ?? "Could not sign in.");
        return;
      }

      // The session cookie alone does not open the gateway; Traefik verifies a
      // JWT, so mint one before the first API call is made.
      await refreshGatewayToken();
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm p-6">
        <h1 className="text-lg font-semibold">
          {mode === "signup" ? "Create an account" : "Sign in"}
        </h1>
        <p className="mt-0.5 mb-5 text-sm text-ink-2">
          Operations dashboard · Lead-to-cash ERP &amp; CRM
        </p>

        <form onSubmit={submit} className="space-y-3">
          {mode === "signup" ? (
            <Field label="Name">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                placeholder="Ada Lovelace"
              />
            </Field>
          ) : null}

          <Field label="Email">
            <Input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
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
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
            />
          </Field>

          <ErrorNote error={error} />

          <Button
            type="submit"
            variant="primary"
            className="w-full"
            disabled={busy}
            onClick={submit}
          >
            {busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}
          </Button>
        </form>

        <button
          type="button"
          className="mt-4 w-full text-xs text-ink-2 hover:text-ink"
          onClick={() => {
            setMode(mode === "signup" ? "signin" : "signup");
            setError(null);
          }}
        >
          {mode === "signup"
            ? "Already have an account? Sign in"
            : "No account yet? Create one"}
        </button>
      </Card>
    </div>
  );
}
