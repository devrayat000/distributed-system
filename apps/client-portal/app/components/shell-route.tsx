import { redirect } from "react-router";
import type { Route } from "./+types/shell-route";
import { appContext } from "~/lib/session";
import { Shell } from "./shell";

/**
 * Guard the whole shell rather than each route: nothing under here is
 * meaningful without a session, and a redirect thrown from a loader happens
 * before any of it renders.
 */
export async function clientLoader() {
  const context = await appContext();
  if (!context.user) throw redirect("/login");
  return context;
}

export default function ShellRoute({ loaderData }: Route.ComponentProps) {
  return <Shell context={loaderData} />;
}
