import { redirect } from "react-router";
import type { Route } from "./+types/session";
import { authClient } from "~/lib/auth-client";
import { appContext, resetAppContext } from "~/lib/session";

/**
 * Session mutations, on their own route so the shell can post to them from a
 * layout that has no path of its own.
 */
export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();

  switch (form.get("intent")) {
    case "sign-out": {
      await authClient.signOut();
      resetAppContext();
      return redirect("/login");
    }

    case "switch-org": {
      await authClient.organization.setActive({
        organizationId: String(form.get("organizationId")),
      });
      // org_id and org_role are baked into the gateway token, so it has to be
      // reminted before the next page's loaders run.
      resetAppContext();
      await appContext();
      return redirect("/");
    }

    default:
      return null;
  }
}
