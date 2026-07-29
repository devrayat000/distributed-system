import React, { Suspense } from "react";
import { Link, Form } from "react-router";
import type { Route } from "./+types/inventory";
import { fetchStock, reserveStock, type StockItem } from "~/services/inventory.service";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "~/components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "~/components/ui/table";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const stock = await fetchStock();
  return { stock };
}

clientLoader.hydrate = true;

export async function clientAction({ request }: Route.ClientActionArgs) {
  const formData = await request.formData();
  const sku_id = String(formData.get("sku_id") || "SKU-99");
  const quantity = Number(formData.get("quantity")) || 10;
  const result = await reserveStock(sku_id, quantity);
  return { success: !!result, reservation: result };
}

export default function InventoryRoute({ loaderData }: Route.ComponentProps) {
  const { stock } = loaderData;

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6 font-sans">
      <div className="flex items-center justify-between">
        <div>
          <Link to="/" className="text-xs text-sky-400 hover:underline">← Operations Home</Link>
          <h1 className="text-2xl font-bold tracking-tight text-white mt-1">Inventory Engine</h1>
          <p className="text-xs text-slate-400">Endpoint: <code>http://api.kabbo.localhost/api/v1/inventory/*</code></p>
        </div>
        <Form method="post">
          <input type="hidden" name="sku_id" value="SKU-200" />
          <input type="hidden" name="quantity" value="15" />
          <Button size="sm" type="submit">
            Reserve Stock (SKU-200)
          </Button>
        </Form>
      </div>

      <Suspense fallback={<div className="p-8 text-center text-slate-400">Loading stock inventory...</div>}>
        <Card>
          <CardHeader>
            <CardTitle>Warehouse Stock Allocation</CardTitle>
            <CardDescription>Fetched via inventory.service inside clientLoader (clientLoader.hydrate = true).</CardDescription>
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
                  stock.map((item: StockItem) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-mono text-xs text-slate-400">{item.id}</TableCell>
                      <TableCell className="font-medium text-slate-200">{item.sku_id}</TableCell>
                      <TableCell className="text-slate-300">{item.warehouse_id}</TableCell>
                      <TableCell className="font-bold text-emerald-400">{item.quantity}</TableCell>
                      <TableCell className="font-bold text-amber-400">{item.reserved_quantity}</TableCell>
                      <TableCell>
                        <Badge variant="default">Advisory Lock Active</Badge>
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
