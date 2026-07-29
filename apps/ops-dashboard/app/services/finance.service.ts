import { apiFetch } from "~/lib/api-client";

export interface Invoice {
  id: string;
  invoice_number: string;
  order_id: string;
  amount: number;
  status: string;
  created_at: string;
}

export async function fetchInvoices(): Promise<Invoice[]> {
  try {
    const res = await apiFetch("http://api.kabbo.localhost/api/v1/finance/invoices");
    if (!res.ok) return [];
    const data = await res.json();
    return data.invoices || [];
  } catch (err) {
    return [];
  }
}

export async function createInvoice(order_id: string, amount: number): Promise<Invoice | null> {
  try {
    const res = await apiFetch("http://api.kabbo.localhost/api/v1/finance/invoices", {
      method: "POST",
      body: JSON.stringify({ order_id, amount })
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    return null;
  }
}
