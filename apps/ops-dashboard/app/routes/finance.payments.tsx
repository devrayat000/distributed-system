import { ResourcePage } from "~/components/resource-page";
import { Badge } from "~/components/ui";
import { dateTime, humanize, money } from "~/lib/format";

interface Payment {
  id: string;
  invoice_id: string;
  amount: number;
  payment_method: string;
  reference: string | null;
  received_at: string;
}

export default function Payments() {
  return (
    <ResourcePage<Payment>
      title="Payments"
      description="Every receipt posts its matching cash entry in the same transaction, so a payment cannot exist without the ledger line that explains it."
      endpoint="/api/v1/finance/payments"
      listKey="payments"
      domain="finance"
      searchable={false}
      columns={[
        {
          key: "invoice",
          header: "Invoice",
          render: (r) => <span className="font-mono text-xs">{r.invoice_id}</span>,
        },
        {
          key: "amount",
          header: "Amount",
          align: "right",
          render: (r) => <span className="font-medium">{money(r.amount)}</span>,
        },
        {
          key: "method",
          header: "Method",
          render: (r) => <Badge>{humanize(r.payment_method)}</Badge>,
        },
        { key: "reference", header: "Reference", render: (r) => r.reference ?? "—" },
        {
          key: "received",
          header: "Received",
          align: "right",
          render: (r) => dateTime(r.received_at),
        },
      ]}
      createFields={[
        { name: "invoice_id", label: "Invoice ID", required: true },
        { name: "amount", label: "Amount", type: "number", required: true },
        {
          name: "payment_method",
          label: "Method",
          type: "select",
          defaultValue: "bank_transfer",
          options: [
            { value: "bank_transfer", label: "Bank transfer" },
            { value: "card", label: "Card" },
            { value: "cash", label: "Cash" },
            { value: "cheque", label: "Cheque" },
          ],
        },
        { name: "reference", label: "Reference" },
      ]}
    />
  );
}
