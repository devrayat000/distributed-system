import React, { useEffect, useState } from "react";
import { Link } from "react-router";

export default function CRMRoute() {
  const [deals, setDeals] = useState<any[]>([]);

  useEffect(() => {
    fetch("/api/v1/crm/deals", {
      headers: { "X-Organization-Id": "org_demo_123" }
    })
      .then(res => res.json())
      .then(data => setDeals(data.deals || []))
      .catch(console.error);
  }, []);

  return (
    <div style={{ padding: "2rem", maxWidth: "1200px", margin: "0 auto" }}>
      <Link to="/" style={{ color: "#38bdf8", textDecoration: "none" }}>← Back to Dashboard</Link>
      <h1 style={{ color: "#38bdf8", marginTop: "1rem" }}>Sales Pipeline (CRM)</h1>
      <p style={{ color: "#94a3b8" }}>Microservice Endpoint: <code>/api/v1/crm/*</code></p>
      
      <div style={{ background: "#1e293b", padding: "1.5rem", borderRadius: "0.75rem", marginTop: "1.5rem" }}>
        <h3>Active Deals</h3>
        {deals.length === 0 ? (
          <p style={{ color: "#64748b" }}>No deals loaded or microservice offline.</p>
        ) : (
          <ul>
            {deals.map((d: any) => (
              <li key={d.id}>{d.title} - ${d.amount} ({d.status})</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
