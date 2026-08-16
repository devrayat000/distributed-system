import { Form, NavLink, Outlet, useNavigation, useSubmit } from "react-router";
import { FileText, Home, Receipt, Truck, User } from "lucide-react";
import { cn } from "~/lib/utils";
import type { AppContext } from "~/lib/session";
import { OrgProvider } from "./org-context";
import { Button, Select } from "./ui";

const NAV = [
  { to: "/", label: "Overview", icon: Home },
  { to: "/quotes", label: "Quotes", icon: FileText },
  { to: "/invoices", label: "Invoices", icon: Receipt },
  { to: "/orders", label: "Orders", icon: Truck },
  { to: "/documents", label: "Documents", icon: FileText },
  { to: "/profile", label: "Profile", icon: User },
];

export function Shell({ context }: { context: AppContext }) {
  const submit = useSubmit();
  const navigation = useNavigation();
  const { user, organizations, activeOrg } = context;

  return (
    <OrgProvider value={context}>
      <div className="mx-auto min-h-screen max-w-5xl">
        {/* Loaders block the navigation, so the only cue that anything is
            happening has to come from here. */}
        <div
          aria-hidden="true"
          className={cn(
            "fixed inset-x-0 top-0 z-50 h-0.5 bg-accent transition-opacity",
            navigation.state === "idle" ? "opacity-0" : "animate-pulse opacity-100",
          )}
        />

        <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3">
          <div className="mr-auto">
            <p className="text-sm font-semibold">Client portal</p>
            <p className="text-xs text-ink-3">{activeOrg?.name ?? "Your account"}</p>
          </div>

          {organizations.length > 1 ? (
            <Form method="post" action="/session">
              <input type="hidden" name="intent" value="switch-org" />
              <Select
                name="organizationId"
                className="h-8 w-auto max-w-48"
                aria-label="Account"
                defaultValue={activeOrg?.id ?? ""}
                onChange={(e) => void submit(e.currentTarget.form)}
              >
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </Select>
            </Form>
          ) : null}

          <div className="hidden text-right sm:block">
            <p className="text-xs font-medium">{user?.name || user?.email}</p>
          </div>

          <Form method="post" action="/session">
            <input type="hidden" name="intent" value="sign-out" />
            <Button type="submit" size="sm" variant="outline">
              Sign out
            </Button>
          </Form>
        </header>

        {/* One flat row of tabs: the portal has six destinations, which does not
            warrant a sidebar. */}
        <nav className="flex gap-1 overflow-x-auto border-b border-line bg-surface px-2 py-1.5">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap",
                  isActive
                    ? "bg-accent-soft font-medium text-accent"
                    : "text-ink-2 hover:bg-surface-2 hover:text-ink",
                )
              }
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>

        <main className="p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </OrgProvider>
  );
}
