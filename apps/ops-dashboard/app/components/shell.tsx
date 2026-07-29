import * as React from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import {
  BarChart3,
  Boxes,
  Building2,
  ClipboardList,
  Contact,
  FileText,
  Home,
  Layers,
  ListChecks,
  Receipt,
  Settings,
  Truck,
} from "lucide-react";
import { authClient, useSession } from "~/lib/auth-client";
import { cn } from "~/lib/utils";
import { useOrg } from "./org-context";
import { Button, Select, Skeleton } from "./ui";

const NAV: { group: string; items: { to: string; label: string; icon: typeof Home }[] }[] = [
  {
    group: "Overview",
    items: [
      { to: "/", label: "Dashboard", icon: Home },
      { to: "/analytics", label: "Analytics", icon: BarChart3 },
      { to: "/reports", label: "Reports", icon: FileText },
    ],
  },
  {
    group: "CRM",
    items: [
      { to: "/crm/accounts", label: "Accounts", icon: Building2 },
      { to: "/crm/contacts", label: "Contacts", icon: Contact },
      { to: "/crm/leads", label: "Leads", icon: Layers },
      { to: "/crm/deals", label: "Deals", icon: ClipboardList },
      { to: "/crm/quotes", label: "Quotes", icon: FileText },
      { to: "/crm/activities", label: "Activities", icon: ListChecks },
    ],
  },
  {
    group: "Inventory",
    items: [
      { to: "/inventory/products", label: "Products", icon: Boxes },
      { to: "/inventory/stock", label: "Stock", icon: Layers },
      { to: "/inventory/warehouses", label: "Warehouses", icon: Building2 },
      { to: "/inventory/orders", label: "Sales orders", icon: Truck },
      { to: "/inventory/suppliers", label: "Suppliers", icon: Truck },
      { to: "/inventory/purchase-orders", label: "Purchase orders", icon: ClipboardList },
    ],
  },
  {
    group: "Finance",
    items: [
      { to: "/finance/invoices", label: "Invoices", icon: Receipt },
      { to: "/finance/payments", label: "Payments", icon: Receipt },
      { to: "/finance/credit-notes", label: "Credit notes", icon: Receipt },
      { to: "/finance/ledger", label: "Ledger", icon: ListChecks },
    ],
  },
  {
    group: "System",
    items: [
      { to: "/jobs", label: "Background jobs", icon: ListChecks },
      { to: "/documents", label: "Documents", icon: FileText },
      { to: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

export function Shell() {
  const navigate = useNavigate();
  const { data: session, isPending } = useSession();
  const { organizations, activeOrg, role, ready, switchOrg } = useOrg();
  const [navOpen, setNavOpen] = React.useState(false);

  // Guard the whole shell rather than each route: nothing under here is
  // meaningful without a session.
  React.useEffect(() => {
    if (!isPending && !session?.user) navigate("/login", { replace: true });
  }, [isPending, session, navigate]);

  React.useEffect(() => {
    if (ready && session?.user && organizations.length === 0) {
      navigate("/onboarding", { replace: true });
    }
  }, [ready, session, organizations, navigate]);

  if (isPending || !session?.user) {
    return (
      <div className="p-8">
        <Skeleton className="h-8 w-56" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 w-60 shrink-0 overflow-y-auto border-r border-line bg-surface",
          "transition-transform lg:static lg:translate-x-0",
          navOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="border-b border-line px-4 py-3">
          <p className="text-sm font-semibold">Operations</p>
          <p className="text-xs text-ink-3">Lead-to-cash ERP &amp; CRM</p>
        </div>

        <nav className="p-2">
          {NAV.map((section) => (
            <div key={section.group} className="mb-3">
              <p className="px-2 py-1 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
                {section.group}
              </p>
              {section.items.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === "/"}
                  onClick={() => setNavOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm",
                      isActive
                        ? "bg-accent-soft font-medium text-accent"
                        : "text-ink-2 hover:bg-surface-2 hover:text-ink",
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      {navOpen ? (
        <div
          className="fixed inset-0 z-30 bg-black/30 lg:hidden"
          onClick={() => setNavOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-2.5">
          <Button
            variant="ghost"
            size="sm"
            className="lg:hidden"
            onClick={() => setNavOpen((v) => !v)}
            aria-label="Toggle navigation"
          >
            ☰
          </Button>

          {organizations.length > 0 ? (
            <Select
              className="h-8 w-auto max-w-56"
              aria-label="Active organization"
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

          <div className="ml-auto flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-xs font-medium">{session.user.name || session.user.email}</p>
              <p className="text-xs text-ink-3">
                {role ? role.replace(/_/g, " ") : "—"}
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
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 sm:p-6">
          {ready ? (
            <Outlet />
          ) : (
            // Rendering children before the gateway token exists would fire a
            // page of requests that all 401 and retry.
            <div className="space-y-3">
              <Skeleton className="h-8 w-48" />
              <Skeleton className="h-40 w-full" />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
