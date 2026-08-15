import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteError,
} from "react-router";
import "./app.css";
import { OrgProvider } from "~/components/org-context";

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Operations · Lead-to-Cash ERP &amp; CRM</title>
        <Meta />
        <Links />
      </head>
      <body className="min-h-screen bg-surface text-ink">
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function Root() {
  return (
    <OrgProvider>
      <Outlet />
    </OrgProvider>
  );
}

export function HydrateFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="text-center">
        <p className="text-sm font-medium text-ink-2">Loading Operations...</p>
      </div>
    </div>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();

  const title = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : "Something went wrong";
  const detail = isRouteErrorResponse(error)
    ? error.data
    : error instanceof Error
      ? error.message
      : "An unexpected error occurred.";

  return (
    <div className="mx-auto max-w-lg p-10">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-ink-2">{String(detail)}</p>
      <a href="/" className="mt-4 inline-block text-sm text-accent underline">
        Back to the dashboard
      </a>
    </div>
  );
}
