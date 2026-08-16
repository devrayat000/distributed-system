import { authClient } from "./auth-client";
import { refreshGatewayToken, TOKEN_REFRESH_MS } from "./api";

export interface Organization {
  id: string;
  name: string;
  slug?: string | null;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

export interface AppContext {
  user: SessionUser | null;
  organizations: Organization[];
  activeOrg: Organization | null;
  role: string | null;
}

export const SIGNED_OUT: AppContext = {
  user: null,
  organizations: [],
  activeOrg: null,
  role: null,
};

let pending: Promise<AppContext> | null = null;
let refreshTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Session, organizations and gateway token, resolved once and shared.
 *
 * Every clientLoader awaits this before its first API call, because Traefik
 * verifies a JWT that is minted in here. The loaders of all matched routes run
 * in parallel, so this has to be a memoised promise rather than the `ready`
 * flag it replaces: whichever loader arrives first does the work, and the rest
 * await the same answer instead of racing to mint four tokens.
 */
export function appContext(): Promise<AppContext> {
  pending ??= load();
  return pending;
}

/** Drop the cache after anything that changes who the session belongs to. */
export function resetAppContext() {
  pending = null;
}

async function load(): Promise<AppContext> {
  const { data: session } = await authClient.getSession();

  if (!session?.user) {
    stopRefreshTimer();
    return SIGNED_OUT;
  }

  const user: SessionUser = {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
  };

  const list = await authClient.organization.list();
  const organizations = (list.data ?? []) as Organization[];

  const current = (session.session as { activeOrganizationId?: string | null })
    .activeOrganizationId;
  const activeId = current ?? organizations[0]?.id ?? null;

  if (!activeId) {
    // No organization yet: onboarding still needs a usable session.
    await refreshGatewayToken();
    startRefreshTimer();
    return { user, organizations, activeOrg: null, role: null };
  }

  if (current !== activeId) {
    await authClient.organization.setActive({ organizationId: activeId });
  }

  const member = await authClient.organization
    .getActiveMember()
    .catch(() => null);

  // org_id and org_role are baked into the token, so it is minted after the
  // active organization is settled, never before.
  await refreshGatewayToken();
  startRefreshTimer();

  return {
    user,
    organizations,
    activeOrg: organizations.find((o) => o.id === activeId) ?? null,
    role: (member?.data as { role?: string } | null)?.role ?? "member",
  };
}

/** The JWT outlives a single page view, so it is topped up on a timer. */
function startRefreshTimer() {
  refreshTimer ??= setInterval(() => void refreshGatewayToken(), TOKEN_REFRESH_MS);
}

function stopRefreshTimer() {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = null;
}
