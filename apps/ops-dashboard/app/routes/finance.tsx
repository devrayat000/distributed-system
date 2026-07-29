import React, { useEffect, useState } from "react";
import { Link } from "react-router";

export default function FinanceRoute() {
  const [invoices, setInvoices] = useState<any[]>([]);

  useEffect(() => {
    fetch("/api/v1/finance/invoices", {
      headers: { "X-Organization-Id": "org_demo_123" }
    })
      .then(res => res.json())
      .then(data => setInvoices(data.invoices || []))
      .catch(console.error);
  }, []);

  return (
    <div style={{ padding: "2rem", maxWidth: "1200px", margin: "0 auto" }}>
      <Link to="/" style={{ color: "#38bdf8", textDecoration: "none" }}>← Back to Dashboard</Link>
      <h1 style={{ color: "#f43f5e", marginTop: "1rem" }}>Financial Ledger</h1>
      <p style={{ color: "#94a3b8" }}>Microservice Endpoint: <code>/api/v1/finance/*</code> (Double-Entry Bookkeeping)</p>

      <div style={{ background: "#1e293b", padding: "1.5rem", borderRadius: "0.75rem", marginTop: "1.5rem" }}>
        <h3>Invoices</h3>
        {invoices.length === 0 ? (
          <p style={{ color: "#64748b" }}>No invoices loaded or microservice offline.</p>
        ) : (
          <ul>
            {invoices.map((inv: any) => (
              <li key={inv.id}>{inv.invoice_number} - ${inv.amount} ({inv.status})</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
