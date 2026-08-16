import * as React from "react";
import { SIGNED_OUT, type AppContext } from "~/lib/session";

/**
 * The shell route's loader data, handed down so a page deep in the tree can
 * read the active organization and role without threading props or
 * re-fetching them.
 *
 * There is no state and no effect here: the loader has already resolved by the
 * time anything under the shell renders.
 */
const OrgContext = React.createContext<AppContext>(SIGNED_OUT);

export const useOrg = () => React.useContext(OrgContext);

export function OrgProvider({
  value,
  children,
}: {
  value: AppContext;
  children: React.ReactNode;
}) {
  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}
