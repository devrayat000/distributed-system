import * as React from "react";
import { authClient, useSession } from "~/lib/auth-client";
import { refreshGatewayToken, TOKEN_REFRESH_MS } from "~/lib/api";

interface Organization {
  id: string;
  name: string;
  slug?: string | null;
}

interface OrgContextValue {
  organizations: Organization[];
  activeOrg: Organization | null;
  role: string | null;
  /** False until the gateway token for the active org has been minted. */
  ready: boolean;
  switchOrg: (organizationId: string) => Promise<void>;
  reload: () => Promise<void>;
}

const OrgContext = React.createContext<OrgContextValue>({
  organizations: [],
  activeOrg: null,
  role: null,
  ready: false,
  switchOrg: async () => {},
  reload: async () => {},
});

export const useOrg = () => React.useContext(OrgContext);

/**
 * Holds the multi-tenant context and, critically, keeps the gateway token in
 * step with it.
 *
 * org_id and org_role are claims inside the JWT Traefik verifies, so switching
 * organizations is not a client-side state change -- the token has to be
 * reminted or every subsequent request is still scoped to the old tenant.
 */
export function OrgProvider({ children }: { children: React.ReactNode }) {
  const { data: session, isPending } = useSession();

  const [organizations, setOrganizations] = React.useState<Organization[]>([]);
  const [activeOrg, setActiveOrg] = React.useState<Organization | null>(null);
  const [role, setRole] = React.useState<string | null>(null);
  const [ready, setReady] = React.useState(false);

  const load = React.useCallback(async () => {
    if (!session?.user) {
      setOrganizations([]);
      setActiveOrg(null);
      setRole(null);
      setReady(true);
      return;
    }

    const list = await authClient.organization.list();
    const orgs = (list.data ?? []) as Organization[];
    setOrganizations(orgs);

    const activeId =
      (session.session as { activeOrganizationId?: string })?.activeOrganizationId ??
      orgs[0]?.id ??
      null;

    if (!activeId) {
      // Signed in with no organization yet -- the onboarding route handles it.
      setActiveOrg(null);
      setRole(null);
      setReady(true);
      return;
    }

    // A first sign-in has no active organization on the session, so adopt the
    // first one before minting a token, or the token carries a null org_id.
    if (
      (session.session as { activeOrganizationId?: string })?.activeOrganizationId !==
      activeId
    ) {
      await authClient.organization.setActive({ organizationId: activeId });
    }

    setActiveOrg(orgs.find((o) => o.id === activeId) ?? null);

    const member = await authClient.organization.getActiveMember().catch(() => null);
    setRole((member?.data as { role?: string } | null)?.role ?? "member");

    await refreshGatewayToken();
    setReady(true);
  }, [session]);

  React.useEffect(() => {
    if (isPending) return;
    void load();
  }, [isPending, load]);

  // The token is short-lived by design; keep it fresh while the tab is open.
  React.useEffect(() => {
    if (!session?.user) return;
    const timer = setInterval(() => void refreshGatewayToken(), TOKEN_REFRESH_MS);
    return () => clearInterval(timer);
  }, [session?.user]);

  const switchOrg = React.useCallback(async (organizationId: string) => {
    setReady(false);
    await authClient.organization.setActive({ organizationId });
    await refreshGatewayToken();
    // Simplest correct reset: every loaded page holds data for the previous
    // tenant, and a reload guarantees none of it survives the switch.
    window.location.reload();
  }, []);

  const value = React.useMemo(
    () => ({ organizations, activeOrg, role, ready, switchOrg, reload: load }),
    [organizations, activeOrg, role, ready, switchOrg, load],
  );

  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}
