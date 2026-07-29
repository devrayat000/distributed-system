import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("crm", "routes/crm.tsx"),
  route("inventory", "routes/inventory.tsx"),
  route("finance", "routes/finance.tsx"),
] satisfies RouteConfig;
