import React, { Suspense } from "react";
import type { Route } from "./+types/home";
import { fetchClientInvoices, approveInvoicePayment, type Invoice } from "~/services/portal.service";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "~/components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "~/components/ui/table";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { FileText, Download, CheckCircle, CreditCard, ShieldCheck } from "lucide-react";

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const invoices = await fetchClientInvoices();
  return { invoices };
}

clientLoader.hydrate = true;

export async function clientAction({ request }: Route.ClientActionArgs) {
  const formData = await request.formData();
  const invoiceId = String(formData.get("invoice_id") || "");
  const result = await approveInvoicePayment(invoiceId);
  return { success: !!result };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { invoices } = loaderData;

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-8 font-sans">
      {/* Client Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-gray-800 pb-6 gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-blue-500" />
            B2B Client Portal
          </h1>
          <p className="text-sm text-gray-400">Manage quotes, invoice approvals, and PDF downloads</p>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant="outline" className="px-3 py-1">Client: Acme Corp</Badge>
          <Button variant="secondary" size="sm">Sign Out</Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-gray-400">Open Invoices</CardTitle>
            <FileText className="h-4 w-4 text-blue-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{invoices.length} Pending</div>
            <p className="text-xs text-gray-500 mt-1">Ready for payment approval</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-gray-400">Approved Quotes</CardTitle>
            <CheckCircle className="h-4 w-4 text-emerald-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">3 Active</div>
            <p className="text-xs text-gray-500 mt-1">Order fulfillment in progress</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-gray-400">Account Balance</CardTitle>
            <CreditCard className="h-4 w-4 text-purple-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">$12,450.00</div>
            <p className="text-xs text-gray-500 mt-1">Current total due</p>
          </CardContent>
        </Card>
      </div>

      {/* Invoices Table */}
      <Suspense fallback={<div className="p-8 text-center text-gray-400">Loading invoices...</div>}>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Invoices & Payment Approvals</CardTitle>
              <CardDescription>Fetched via portal.service inside clientLoader (clientLoader.hydrate = true).</CardDescription>
            </div>
            <Button size="sm">Pay All</Button>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice #</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Date Issued</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-gray-500 py-8">
                      No active invoices found.
                    </TableCell>
                  </TableRow>
                ) : (
                  invoices.map((inv: Invoice) => (
                    <TableRow key={inv.id}>
                      <TableCell className="font-mono font-medium text-blue-400">{inv.invoice_number}</TableCell>
                      <TableCell className="font-bold text-slate-100">${Number(inv.amount).toLocaleString()}</TableCell>
                      <TableCell>
                        <Badge variant={inv.status === "paid" ? "default" : "secondary"}>{inv.status}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-gray-400">{new Date(inv.created_at).toLocaleDateString()}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" className="gap-2">
                          <Download className="h-3.5 w-3.5 text-gray-400" />
                          PDF
                        </Button>
                      </TableCell>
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
