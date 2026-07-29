import React, { useEffect, useState } from "react";
import { Link } from "react-router";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "../components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../components/ui/table";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";

export default function FinanceRoute() {
  const [invoices, setInvoices] = useState<any[]>([]);

  useEffect(() => {
    fetch("http://api.kabbo.localhost/api/v1/finance/invoices", {
      headers: { "X-Organization-Id": "org_demo_123" }
    })
      .then(res => res.json())
      .then(data => setInvoices(data.invoices || []))
      .catch(console.error);
  }, []);

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6 font-sans">
      <div className="flex items-center justify-between">
        <div>
          <Link to="/" className="text-xs text-sky-400 hover:underline">← Operations Home</Link>
          <h1 className="text-2xl font-bold tracking-tight text-white mt-1">Financial Ledger</h1>
          <p className="text-xs text-slate-400">Endpoint: <code>http://api.kabbo.localhost/api/v1/finance/*</code> (Go Double-Entry Ledger)</p>
        </div>
        <Button size="sm">Create Invoice</Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Issued Invoices</CardTitle>
          <CardDescription>Double-entry bookkeeping automatically enqueues pdf:generate tasks to Redis.</CardDescription>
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
                invoices.map((inv: any) => (
                  <TableRow key={inv.id}>
                    <TableCell className="font-mono text-xs text-sky-400 font-semibold">{inv.invoice_number}</TableCell>
                    <TableCell className="text-slate-300 font-mono text-xs">{inv.order_id}</TableCell>
                    <TableCell className="font-bold text-slate-100">${Number(inv.amount).toLocaleString()}</TableCell>
                    <TableCell>
                      <Badge variant={inv.status === "paid" ? "success" : "default"}>{inv.status}</Badge>
                    </TableCell>
                    <TableCell className="text-xs text-slate-400">{new Date(inv.created_at).toLocaleDateString()}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
