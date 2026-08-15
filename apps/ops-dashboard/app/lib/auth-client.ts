import { createAuthClient } from "better-auth/react";
import { organizationClient } from "better-auth/client/plugins";

export const API_ORIGIN =
  import.meta.env.VITE_API_ORIGIN ?? "http://api.kabbo.localhost";

export const authClient = createAuthClient({
  baseURL: `${API_ORIGIN}/api/v1/auth`,
  plugins: [organizationClient()],
  fetchOptions: {
    // The session cookie is set on .kabbo.localhost, a parent of both this
    // app and the API, so it only travels if credentials are included.
    credentials: "include",
  },
});

const { useSession: useBetterAuthSession, signIn, signUp, signOut, organization } = authClient;

export function useSession() {
  if (typeof window === "undefined" || typeof window.document === "undefined") {
    return { data: null, isPending: true, error: null };
  }
  return useBetterAuthSession();
}

export { signIn, signUp, signOut, organization };

export type OrgRole =
  | "admin"
  | "accountant"
  | "sales_rep"
  | "inventory_manager"
  | "member";

export const ROLE_LABELS: Record<OrgRole, string> = {
  admin: "Admin",
  accountant: "Accountant",
  sales_rep: "Sales rep",
  inventory_manager: "Inventory manager",
  member: "Member",
};

/** Roles allowed to write, mirroring the checks each service enforces. */
export const WRITE_ROLES: Record<string, OrgRole[]> = {
  crm: ["admin", "sales_rep"],
  inventory: ["admin", "inventory_manager"],
  finance: ["admin", "accountant"],
};

export function canWrite(domain: keyof typeof WRITE_ROLES, role?: string | null) {
  if (!role) return false;
  return WRITE_ROLES[domain]?.includes(role as OrgRole) ?? false;
}
