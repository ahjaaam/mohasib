import { NextResponse } from "next/server";
import { logAdminAudit, requireAdminApi } from "@/lib/admin-api";
import { z } from "zod";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, admin, response } = await requireAdminApi(); if (response) return response;
  const { id } = await params;
  const body = z.object({ confirmed: z.boolean().default(true) }).safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ message: "Confirmation invalide" }, { status: 400 });
  const { data: subscription, error: readError } = await admin!.from("subscriptions").select("*").eq("id", id).maybeSingle();
  if (readError) return NextResponse.json({ message: "Lecture impossible" }, { status: 500 });
  if (!subscription) return NextResponse.json({ message: "Abonnement introuvable" }, { status: 404 });
  if (body.data.confirmed && (Number(subscription.amount_mad) <= 0 || !subscription.payment_method || subscription.payment_method === "gratuit" || !subscription.payment_reference)) return NextResponse.json({ message: "Renseignez un montant positif, un mode de paiement et une référence lors de l’activation." }, { status: 400 });
  const confirmedAt = body.data.confirmed ? subscription.payment_confirmed_at || new Date().toISOString() : null;
  const { error } = await admin!.from("subscriptions").update({ payment_confirmed_at: confirmedAt }).eq("id", id);
  if (error) return NextResponse.json({ message: "Enregistrement impossible" }, { status: 500 });
  await logAdminAudit({ adminEmail: user!.email!, action: "SUBSCRIPTION_PAYMENT_CONFIRM", entityType: "subscription", entityId: id, companyId: subscription.company_id, oldValues: { payment_confirmed_at: subscription.payment_confirmed_at }, newValues: { payment_confirmed_at: confirmedAt, amount_mad: subscription.amount_mad } });
  return NextResponse.json({ ok: true });
}
