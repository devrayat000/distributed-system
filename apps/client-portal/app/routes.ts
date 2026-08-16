import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

export default [
  route("login", "routes/login.tsx"),
  // Action-only: sign-out and organization switching, posted to from the shell.
  route("session", "routes/session.tsx"),

  layout("components/shell-route.tsx", [
    index("routes/overview.tsx"),
    route("quotes", "routes/quotes.tsx"),
    route("invoices", "routes/invoices.tsx"),
    route("invoices/:id", "routes/invoice-detail.tsx"),
    route("orders", "routes/orders.tsx"),
    route("documents", "routes/documents.tsx"),
    route("profile", "routes/profile.tsx"),
  ]),
] satisfies RouteConfig;
