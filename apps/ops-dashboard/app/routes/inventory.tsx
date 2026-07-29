import React, { useEffect, useState } from "react";
import { Link } from "react-router";

export default function InventoryRoute() {
  const [stock, setStock] = useState<any[]>([]);

  useEffect(() => {
    fetch("/api/v1/inventory/stock", {
      headers: { "X-Organization-Id": "org_demo_123" }
    })
      .then(res => res.json())
      .then(data => setStock(data.stock || []))
      .catch(console.error);
  }, []);

  return (
    <div style={{ padding: "2rem", maxWidth: "1200px", margin: "0 auto" }}>
      <Link to="/" style={{ color: "#38bdf8", textDecoration: "none" }}>← Back to Dashboard</Link>
      <h1 style={{ color: "#4ade80", marginTop: "1rem" }}>Inventory Engine</h1>
      <p style={{ color: "#94a3b8" }}>Microservice Endpoint: <code>/api/v1/inventory/*</code> (Go + Postgres Advisory Locks)</p>

      <div style={{ background: "#1e293b", padding: "1.5rem", borderRadius: "0.75rem", marginTop: "1.5rem" }}>
        <h3>Stock Availability</h3>
        {stock.length === 0 ? (
          <p style={{ color: "#64748b" }}>No stock items loaded or microservice offline.</p>
        ) : (
          <ul>
            {stock.map((s: any) => (
              <li key={s.id}>SKU {s.sku_id} - Qty: {s.quantity} (Reserved: {s.reserved_quantity})</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
