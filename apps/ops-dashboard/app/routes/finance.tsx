import React, { Suspense } from "react";
import { Link, Form } from "react-router";
import type { Route } from "./+types/finance";
import { fetchInvoices, createInvoice, type Invoice } from "~/services/finance.service";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "~/components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "~/components/ui/table";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const invoices = await fetchInvoices();
  return { invoices };
}

clientLoader.hydrate = true;

export async function clientAction({ request }: Route.ClientActionArgs) {
  const formData = await request.formData();
  const order_id = String(formData.get("order_id") || "ORD-501");
  const amount = Number(formData.get("amount")) || 1200;
  const result = await createInvoice(order_id, amount);
  return { success: !!result, invoice: result };
}

export default function FinanceRoute({ loaderData }: Route.ComponentProps) {
  const { invoices } = loaderData;

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6 font-sans">
      <div className="flex items-center justify-between">
        <div>
          <Link to="/" className="text-xs text-sky-400 hover:underline">← Operations Home</Link>
          <h1 className="text-2xl font-bold tracking-tight text-white mt-1">Financial Ledger</h1>
          <p className="text-xs text-slate-400">Endpoint: <code>http://api.kabbo.localhost/api/v1/finance/*</code></p>
        </div>
        <Form method="post">
          <input type="hidden" name="order_id" value="ORD-888" />
          <input type="hidden" name="amount" value="5600" />
          <Button size="sm" type="submit">
            Issue Invoice ($5.6k)
          </Button>
        </Form>
      </div>

      <Suspense fallback={<div className="p-8 text-center text-slate-400">Loading invoices...</div>}>
        <Card>
          <CardHeader>
            <CardTitle>Issued Invoices</CardTitle>
            <CardDescription>Fetched via finance.service inside clientLoader (clientLoader.hydrate = true).</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice #</TableHead>
                  <TableHead>Order ID</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created At</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-slate-500 py-6">
                      No invoices found or API offline.
                    </TableCell>
                  </TableRow>
                ) : (
                  invoices.map((inv: Invoice) => (
                    <TableRow key={inv.id}>
                      <TableCell className="font-mono text-xs text-sky-400 font-semibold">{inv.invoice_number}</TableCell>
                      <TableCell className="text-slate-300 font-mono text-xs">{inv.order_id}</TableCell>
                      <TableCell className="font-bold text-slate-100">${Number(inv.amount).toLocaleString()}</TableCell>
                      <TableCell>
                        <Badge variant={inv.status === "paid" ? "default" : "secondary"}>{inv.status}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-slate-400">{new Date(inv.created_at).toLocaleDateString()}</TableCell>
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
