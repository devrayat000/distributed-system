import { ResourcePage } from "~/components/resource-page";
import { date, money } from "~/lib/format";

interface CreditNote {
  id: string;
  credit_number: string;
  invoice_id: string | null;
  amount: number;
  reason: string | null;
  created_at: string;
}

export default function CreditNotes() {
  return (
    <ResourcePage<CreditNote>
      title="Credit notes"
      description="Reduces a receivable, posting the mirror of the original invoice entry."
      endpoint="/api/v1/finance/credit-notes"
      listKey="credit_notes"
      domain="finance"
      searchable={false}
      columns={[
        {
          key: "number",
          header: "Credit note",
          render: (r) => <span className="font-medium">{r.credit_number}</span>,
        },
        {
          key: "invoice",
          header: "Against invoice",
          render: (r) => (
            <span className="font-mono text-xs">{r.invoice_id ?? "—"}</span>
          ),
        },
        { key: "amount", header: "Amount", align: "right", render: (r) => money(r.amount) },
        { key: "reason", header: "Reason", render: (r) => r.reason ?? "—" },
        {
          key: "created",
          header: "Issued",
          align: "right",
          render: (r) => date(r.created_at),
        },
      ]}
      createFields={[
        { name: "invoice_id", label: "Invoice ID" },
        { name: "amount", label: "Amount", type: "number", required: true },
        { name: "reason", label: "Reason", type: "textarea" },
      ]}
    />
  );
}
