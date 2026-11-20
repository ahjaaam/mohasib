import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const refundRequest = z.object({
  requestId: z.uuid(),
  creditNoteId: z.uuid(),
  amount: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/),
  refundDate: z.iso.date(),
  reference: z.string().trim().min(1).max(250),
});

export async function POST(request: Request) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return Response.json({ error: "Connexion requise." }, { status: 401 });
  const parsed = refundRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Remboursement invalide." }, { status: 400 });
  const input = parsed.data;
  const { data, error } = await db.rpc("record_customer_refund", {
    p_request: input.requestId, p_credit: input.creditNoteId, p_amount: input.amount,
    p_date: input.refundDate, p_reference: input.reference,
  });
  if (error) {
    const messages: Record<string, string> = {
      refund_exceeds_available_credit: "Le remboursement dépasse le crédit disponible.",
      refund_credit_unavailable: "Avoir introuvable ou non admissible.",
      period_locked: "La période comptable est verrouillée.",
      payment_request_conflict: "Cette demande de remboursement a déjà été utilisée.",
    };
    return Response.json({ error: messages[error.message] ?? "Le remboursement n’a pas pu être enregistré." }, { status: 409 });
  }
  return Response.json(data);
}
