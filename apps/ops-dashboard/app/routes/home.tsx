import React from "react";
import { Link } from "react-router";

export default function Home() {
  return (
    <div style={{ padding: "2rem", maxWidth: "1200px", margin: "0 auto" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "2rem", borderBottom: "1px solid #334155", paddingBottom: "1rem" }}>
        <h1 style={{ margin: 0, fontSize: "1.875rem", background: "linear-gradient(to right, #38bdf8, #818cf8)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>
          Internal Operations Dashboard
        </h1>
        <div style={{ display: "flex", gap: "1rem" }}>
          <span style={{ padding: "0.5rem 1rem", background: "#1e293b", borderRadius: "0.5rem", fontSize: "0.875rem" }}>
            Org: <strong>Acme Corp (org_demo_123)</strong>
          </span>
          <span style={{ padding: "0.5rem 1rem", background: "#0284c7", borderRadius: "0.5rem", fontSize: "0.875rem" }}>
            Role: <strong>Admin</strong>
          </span>
        </div>
      </header>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "1.5rem" }}>
        <div style={{ background: "#1e293b", padding: "1.5rem", borderRadius: "0.75rem", border: "1px solid #334155" }}>
          <h2 style={{ marginTop: 0, color: "#38bdf8" }}>Sales Pipeline (CRM)</h2>
          <p style={{ color: "#94a3b8" }}>Manage leads, accounts, and deal stages. Triggers automated stock allocation on <code>closed_won</code> deals.</p>
          <Link to="/crm" style={{ display: "inline-block", marginTop: "1rem", color: "#38bdf8", textDecoration: "none", fontWeight: "bold" }}>View Pipeline →</Link>
        </div>

        <div style={{ background: "#1e293b", padding: "1.5rem", borderRadius: "0.75rem", border: "1px solid #334155" }}>
          <h2 style={{ marginTop: 0, color: "#4ade80" }}>Inventory & Stock</h2>
          <p style={{ color: "#94a3b8" }}>High-concurrency stock reservations backed by PostgreSQL advisory locks and Redis streams.</p>
          <Link to="/inventory" style={{ display: "inline-block", marginTop: "1rem", color: "#4ade80", textDecoration: "none", fontWeight: "bold" }}>Manage Inventory →</Link>
        </div>

        <div style={{ background: "#1e293b", padding: "1.5rem", borderRadius: "0.75rem", border: "1px solid #334155" }}>
          <h2 style={{ marginTop: 0, color: "#f43f5e" }}>Financial Ledger</h2>
          <p style={{ color: "#94a3b8" }}>Double-entry bookkeeping engine with async PDF invoice rendering queue (Asynq + ARQ).</p>
          <Link to="/finance" style={{ display: "inline-block", marginTop: "1rem", color: "#f43f5e", textDecoration: "none", fontWeight: "bold" }}>View Ledger →</Link>
        </div>
      </div>
    </div>
  );
}
