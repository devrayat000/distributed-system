import React, { useEffect, useState } from "react";
import { Link } from "react-router";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "../components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../components/ui/table";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";

export default function InventoryRoute() {
  const [stock, setStock] = useState<any[]>([]);

  useEffect(() => {
    fetch("http://api.kabbo.localhost/api/v1/inventory/stock", {
      headers: { "X-Organization-Id": "org_demo_123" }
    })
      .then(res => res.json())
      .then(data => setStock(data.stock || []))
      .catch(console.error);
  }, []);

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6 font-sans">
      <div className="flex items-center justify-between">
        <div>
          <Link to="/" className="text-xs text-sky-400 hover:underline">← Operations Home</Link>
          <h1 className="text-2xl font-bold tracking-tight text-white mt-1">Inventory & Stock Engine</h1>
          <p className="text-xs text-slate-400">Endpoint: <code>http://api.kabbo.localhost/api/v1/inventory/*</code> (Go + Advisory Locks)</p>
        </div>
        <Button size="sm">Add SKU</Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Warehouse Stock Allocation</CardTitle>
          <CardDescription>High-concurrency stock reservations guarded by PostgreSQL advisory locks.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Stock ID</TableHead>
                <TableHead>SKU ID</TableHead>
                <TableHead>Warehouse ID</TableHead>
                <TableHead>Total Quantity</TableHead>
                <TableHead>Reserved Quantity</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stock.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-slate-500 py-6">
                    No stock records found or API offline.
                  </TableCell>
                </TableRow>
              ) : (
                stock.map((item: any) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-mono text-xs text-slate-400">{item.id}</TableCell>
                    <TableCell className="font-medium text-slate-200">{item.sku_id}</TableCell>
                    <TableCell className="text-slate-300">{item.warehouse_id}</TableCell>
                    <TableCell className="font-bold text-emerald-400">{item.quantity}</TableCell>
                    <TableCell className="font-bold text-amber-400">{item.reserved_quantity}</TableCell>
                    <TableCell>
                      <Badge variant="success">Advisory Lock Active</Badge>
                    </TableCell>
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
