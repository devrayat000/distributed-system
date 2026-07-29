import React, { useEffect, useState } from "react";
import { Link } from "react-router";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "../components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../components/ui/table";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";

export default function CRMRoute() {
  const [deals, setDeals] = useState<any[]>([]);

  useEffect(() => {
    fetch("http://api.kabbo.localhost/api/v1/crm/deals", {
      headers: { "X-Organization-Id": "org_demo_123" }
    })
      .then(res => res.json())
      .then(data => setDeals(data.deals || []))
      .catch(console.error);
  }, []);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "closed_won":
        return <Badge variant="success">Closed Won</Badge>;
      case "closed_lost":
        return <Badge variant="destructive">Closed Lost</Badge>;
      case "negotiation":
        return <Badge variant="warning">Negotiation</Badge>;
      default:
        return <Badge variant="default">{status}</Badge>;
    }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6 font-sans">
      <div className="flex items-center justify-between">
        <div>
          <Link to="/" className="text-xs text-sky-400 hover:underline">← Operations Home</Link>
          <h1 className="text-2xl font-bold tracking-tight text-white mt-1">CRM Sales Pipeline</h1>
          <p className="text-xs text-slate-400">Endpoint: <code>http://api.kabbo.localhost/api/v1/crm/*</code></p>
        </div>
        <Button size="sm">New Deal</Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Active Deals</CardTitle>
          <CardDescription>Deals transition to closed_won triggers Redis event streams to reserve inventory stock.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Deal ID</TableHead>
                <TableHead>Title</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created At</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {deals.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-slate-500 py-6">
                    No deals found or API offline.
                  </TableCell>
                </TableRow>
              ) : (
                deals.map((deal: any) => (
                  <TableRow key={deal.id}>
                    <TableCell className="font-mono text-xs text-slate-400">{deal.id}</TableCell>
                    <TableCell className="font-medium text-slate-200">{deal.title}</TableCell>
                    <TableCell className="font-medium text-slate-200">${Number(deal.amount).toLocaleString()}</TableCell>
                    <TableCell>{getStatusBadge(deal.status)}</TableCell>
                    <TableCell className="text-xs text-slate-400">{new Date(deal.created_at).toLocaleDateString()}</TableCell>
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
