import React, { Suspense } from "react";
import { Link, Form } from "react-router";
import type { Route } from "./+types/crm";
import { fetchDeals, createDeal, type Deal } from "~/services/crm.service";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "~/components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "~/components/ui/table";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const deals = await fetchDeals();
  return { deals };
}

clientLoader.hydrate = true;

export async function clientAction({ request }: Route.ClientActionArgs) {
  const formData = await request.formData();
  const title = String(formData.get("title") || "New Enterprise Deal");
  const amount = Number(formData.get("amount")) || 50000;
  const result = await createDeal(title, amount);
  return { success: !!result, deal: result };
}

export default function CRMRoute({ loaderData }: Route.ComponentProps) {
  const { deals } = loaderData;

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "closed_won":
        return <Badge variant="default">Closed Won</Badge>;
      case "closed_lost":
        return <Badge variant="destructive">Closed Lost</Badge>;
      case "negotiation":
        return <Badge variant="secondary">Negotiation</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6 font-sans">
      <div className="flex items-center justify-between">
        <div>
          <Link to="/" className="text-xs text-sky-400 hover:underline">
            ← Operations Home
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-white mt-1">
            CRM Sales Pipeline
          </h1>
          <p className="text-xs text-slate-400">
            Endpoint: <code>http://api.kabbo.localhost/api/v1/crm/*</code>
          </p>
        </div>
        <Form method="post">
          <input type="hidden" name="title" value="Enterprise Plan Renewal" />
          <input type="hidden" name="amount" value="85000" />
          <Button size="sm" type="submit">
            Quick Deal ($85k)
          </Button>
        </Form>
      </div>

      <Suspense
        fallback={
          <div className="p-8 text-center text-slate-400">
            Loading pipeline deals...
          </div>
        }
      >
        <Card>
          <CardHeader>
            <CardTitle>Active Deals</CardTitle>
            <CardDescription>
              Fetched cleanly via crm.service inside clientLoader
              (clientLoader.hydrate = true).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Deal ID</TableHead>
                  <TableHead>Title</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deals.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="text-center text-slate-500 py-6"
                    >
                      No deals found or API offline.
                    </TableCell>
                  </TableRow>
                ) : (
                  deals.map((deal: Deal) => (
                    <TableRow key={deal.id}>
                      <TableCell className="font-mono text-xs text-slate-400">
                        {deal.id}
                      </TableCell>
                      <TableCell className="font-medium text-slate-200">
                        {deal.title}
                      </TableCell>
                      <TableCell className="font-medium text-slate-200">
                        ${Number(deal.amount).toLocaleString()}
                      </TableCell>
                      <TableCell>{getStatusBadge(deal.status)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </Suspense>
    </div>
  );
}
