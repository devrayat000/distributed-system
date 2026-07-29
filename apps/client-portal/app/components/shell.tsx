import * as React from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import { FileText, Home, Receipt, Truck, User } from "lucide-react";
import { authClient, useSession } from "~/lib/auth-client";
import { cn } from "~/lib/utils";
import { useOrg } from "./org-context";
import { Button, Select, Skeleton } from "./ui";

const NAV = [
  { to: "/", label: "Overview", icon: Home },
  { to: "/quotes", label: "Quotes", icon: FileText },
  { to: "/invoices", label: "Invoices", icon: Receipt },
  { to: "/orders", label: "Orders", icon: Truck },
  { to: "/documents", label: "Documents", icon: FileText },
  { to: "/profile", label: "Profile", icon: User },
];

export function Shell() {
  const navigate = useNavigate();
  const { data: session, isPending } = useSession();
  const { organizations, activeOrg, ready, switchOrg } = useOrg();

  React.useEffect(() => {
    if (!isPending && !session?.user) navigate("/login", { replace: true });
  }, [isPending, session, navigate]);

  if (isPending || !session?.user) {
    return (
      <div className="p-8">
        <Skeleton className="h-8 w-56" />
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-screen max-w-5xl">
      <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3">
        <div className="mr-auto">
          <p className="text-sm font-semibold">Client portal</p>
          <p className="text-xs text-ink-3">
            {activeOrg?.name ?? "Your account"}
          </p>
        </div>

        {organizations.length > 1 ? (
          <Select
            className="h-8 w-auto max-w-48"
            aria-label="Account"
            value={activeOrg?.id ?? ""}
            onChange={(e) => void switchOrg(e.target.value)}
          >
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </Select>
        ) : null}

        <div className="hidden text-right sm:block">
          <p className="text-xs font-medium">
            {session.user.name || session.user.email}
          </p>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={async () => {
            await authClient.signOut();
            navigate("/login", { replace: true });
          }}
        >
          Sign out
        </Button>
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
        {ready ? (
          <Outlet />
        ) : (
          <div className="space-y-3">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-40 w-full" />
          </div>
        )}
      </main>
    </div>
  );
}
