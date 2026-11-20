export interface RecordInvoicePaymentInput {
  invoiceId: string;
  amount: number;
  paymentDate: string;
  paymentMethod?: string | null;
  reference?: string | null;
  notes?: string | null;
  requestId: string;
}

export interface RecordSupplierPaymentInput {
  receiptId: string;
  amount: number;
  paymentDate: string;
  paymentMethod?: string | null;
  reference?: string | null;
  notes?: string | null;
  requestId: string;
}

/** Keep the same identifier when a request fails before the response arrives. */
export function paymentRequestIdFor(
  attempt: { current: { payload: string; id: string } | null },
  fields: readonly (string | number)[],
) {
  const payload = JSON.stringify(fields);
  if (attempt.current?.payload !== payload) {
    attempt.current = { payload, id: crypto.randomUUID() };
  }
  return attempt.current.id;
}

export async function recordInvoicePayment(input: RecordInvoicePaymentInput) {
  const response = await fetch("/api/invoice-payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      invoice_id: input.invoiceId,
      montant: input.amount,
      date_paiement: input.paymentDate,
      mode_paiement: input.paymentMethod ?? null,
      reference: input.reference ?? null,
      notes: input.notes ?? null,
      payment_type: "encaissement",
      request_id: input.requestId,
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.error || "Impossible d’enregistrer le paiement");
  }
  return result as { collection?: { id: string; received: number; unallocatedCredit: number } };
}

export async function recordSupplierPayment(input: RecordSupplierPaymentInput) {
  const response = await fetch("/api/invoice-payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      inbox_item_id: input.receiptId,
      montant: input.amount,
      date_paiement: input.paymentDate,
      mode_paiement: input.paymentMethod ?? null,
      reference: input.reference ?? null,
      notes: input.notes ?? null,
      payment_type: "decaissement",
      request_id: input.requestId,
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.error || "Impossible d’enregistrer le paiement fournisseur");
  }
  return result;
}
