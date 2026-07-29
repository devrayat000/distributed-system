import React from "react";

export default function Home() {
  return (
    <div style={{ padding: "2rem", maxWidth: "1000px", margin: "0 auto" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "2rem", borderBottom: "1px solid #1e293b", paddingBottom: "1rem" }}>
        <h1 style={{ margin: 0, fontSize: "1.75rem", color: "#38bdf8" }}>
          B2B Client Portal
        </h1>
        <button style={{ padding: "0.5rem 1rem", background: "#3b82f6", color: "white", border: "none", borderRadius: "0.375rem", cursor: "pointer", fontWeight: "bold" }}>
          Sign In
        </button>
      </header>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.5rem" }}>
        <div style={{ background: "#111827", padding: "1.5rem", borderRadius: "0.75rem", border: "1px solid #1f2937" }}>
          <h3 style={{ marginTop: 0, color: "#f3f4f6" }}>Active Quotes & Proposals</h3>
          <p style={{ color: "#9ca3af", fontSize: "0.875rem" }}>Review open quotes, sign agreements, and request adjustments.</p>
        </div>

        <div style={{ background: "#111827", padding: "1.5rem", borderRadius: "0.75rem", border: "1px solid #1f2937" }}>
          <h3 style={{ marginTop: 0, color: "#f3f4f6" }}>Invoices & Payment History</h3>
          <p style={{ color: "#9ca3af", fontSize: "0.875rem" }}>Approve issued invoices and download branded PDF copies.</p>
        </div>
      </div>
    </div>
  );
}
