import { apiFetch } from "~/lib/api-client";

export interface Deal {
  id: string;
  title: string;
  amount: number;
  status: string;
  created_at: string;
}

export async function fetchDeals(): Promise<Deal[]> {
  try {
    const res = await apiFetch("http://api.kabbo.localhost/api/v1/crm/deals");
    if (!res.ok) return [];
    const data = await res.json();
    return data.deals || [];
  } catch (err) {
    return [];
  }
}

export async function createDeal(title: string, amount: number): Promise<Deal | null> {
  try {
    const res = await apiFetch("http://api.kabbo.localhost/api/v1/crm/deals", {
      method: "POST",
      body: JSON.stringify({ title, amount })
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    return null;
  }
}
