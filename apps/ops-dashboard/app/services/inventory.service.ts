import { apiFetch } from "~/lib/api-client";

export interface StockItem {
  id: string;
  sku_id: string;
  warehouse_id: string;
  quantity: number;
  reserved_quantity: number;
}

export async function fetchStock(): Promise<StockItem[]> {
  try {
    const res = await apiFetch("http://api.kabbo.localhost/api/v1/inventory/stock");
    if (!res.ok) return [];
    const data = await res.json();
    return data.stock || [];
  } catch (err) {
    return [];
  }
}

export async function reserveStock(sku_id: string, quantity: number) {
  try {
    const res = await apiFetch("http://api.kabbo.localhost/api/v1/inventory/reserve", {
      method: "POST",
      body: JSON.stringify({ sku_id, quantity })
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    return null;
  }
}
