import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const reversal = z.object({
  requestId: z.uuid(),
  companyId: z.uuid().nullish(),
  dossierId: z.uuid().nullish(),
  sourceType: z.string().trim().min(1).max(60),
  sourceId: z.uuid(),
  date: z.iso.date(),
  reason: z.string().trim().min(1).max(500),
}).refine(input => Boolean(input.companyId) !== Boolean(input.dossierId));

export async function POST(request: Request) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return Response.json({ error: "Connexion requise." }, { status: 401 });
  const parsed = reversal.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Demande d’extourne invalide." }, { status: 400 });
  const input = parsed.data;
  const { data, error } = await db.rpc("reverse_pilot_booking", {
    p_request: input.requestId, p_company: input.companyId ?? null, p_dossier: input.dossierId ?? null,
    p_source_type: input.sourceType, p_source_id: input.sourceId, p_date: input.date, p_reason: input.reason,
  });
  if (!error) return Response.json({ id: data });
  if (error.message === "accounting_reversal_forbidden") {
    return Response.json({ error: "Accès insuffisant." }, { status: 403 });
  }
  if (error.message === "bank_receipt_reversal_requires_reconciliation") {
    return Response.json({ error: "Cet encaissement a des règlements rapprochés. Faites vérifier les affectations par votre comptable avant de corriger l’écriture." }, { status: 409 });
  }
  return Response.json({ error: error.message === "period_locked"
    ? "La période d’extourne est verrouillée."
    : "L’écriture ne peut pas être extournée à cette date ou a déjà été corrigée." }, { status: 409 });
}
