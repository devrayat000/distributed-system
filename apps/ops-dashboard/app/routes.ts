import {
  type RouteConfig,
  index,
  layout,
  route,
} from "@react-router/dev/routes";

export default [
  // Unauthenticated: outside the shell, which redirects to /login itself.
  route("login", "routes/login.tsx"),
  route("onboarding", "routes/onboarding.tsx"),
  // Action-only: sign-out and organization switching, posted to from the shell.
  route("session", "routes/session.tsx"),

  layout("components/shell-route.tsx", [
    index("routes/dashboard.tsx"),
    route("analytics", "routes/analytics.tsx"),
    route("reports", "routes/reports.tsx"),

    route("crm/accounts", "routes/crm.accounts.tsx"),
    route("crm/contacts", "routes/crm.contacts.tsx"),
    route("crm/leads", "routes/crm.leads.tsx"),
    route("crm/deals", "routes/crm.deals.tsx"),
    route("crm/quotes", "routes/crm.quotes.tsx"),
    route("crm/quotes/:id", "routes/crm.quote-detail.tsx"),
    route("crm/activities", "routes/crm.activities.tsx"),

    route("inventory/products", "routes/inventory.products.tsx"),
    route("inventory/stock", "routes/inventory.stock.tsx"),
    route("inventory/warehouses", "routes/inventory.warehouses.tsx"),
    route("inventory/orders", "routes/inventory.orders.tsx"),
    route("inventory/orders/:id", "routes/inventory.order-detail.tsx"),
    route("inventory/suppliers", "routes/inventory.suppliers.tsx"),
    route("inventory/purchase-orders", "routes/inventory.purchase-orders.tsx"),

    route("finance/invoices", "routes/finance.invoices.tsx"),
    route("finance/invoices/:id", "routes/finance.invoice-detail.tsx"),
    route("finance/payments", "routes/finance.payments.tsx"),
    route("finance/credit-notes", "routes/finance.credit-notes.tsx"),
    route("finance/ledger", "routes/finance.ledger.tsx"),

    route("jobs", "routes/jobs.tsx"),
    route("documents", "routes/documents.tsx"),
    route("settings", "routes/settings.tsx"),
  ]),
] satisfies RouteConfig;
