import { apiFetch } from "~/lib/api-client";

export interface Invoice {
  id: string;
  invoice_number: string;
  amount: number;
  status: string;
  created_at: string;
}

export async function fetchClientInvoices(): Promise<Invoice[]> {
  try {
    const res = await apiFetch("http://api.kabbo.localhost/api/v1/finance/invoices");
    if (!res.ok) return [];
    const data = await res.json();
    return data.invoices || [];
  } catch (err) {
    return [];
  }
}

export async function approveInvoicePayment(invoiceId: string) {
  try {
    const res = await apiFetch(`http://api.kabbo.localhost/api/v1/finance/invoices/${invoiceId}/pay`, {
      method: "POST"
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    return null;
  }
}
