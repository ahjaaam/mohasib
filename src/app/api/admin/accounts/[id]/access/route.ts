import { NextResponse } from "next/server";
import { logAdminAudit, requireAdminApi } from "@/lib/admin-api";
import { newPackageQuote, resolveAccountQuote } from "@/lib/admin-packages";
import { nextSubscriptionEnd } from "@/lib/subscription-dates";
import { z } from "zod";
const schema = z.object({
  status: z.enum(["free", "trial", "active", "grace", "expired"]),
  ends_at: z.string().optional(), billing_period: z.enum(["monthly", "annual"]), restart: z.boolean().optional(),
  payment_method: z.enum(["", "virement", "cmi", "especes", "gratuit"]).default(""),
  payment_reference: z.string().trim().max(200).default(""), payment_confirmed: z.union([z.boolean(), z.literal("true")]).optional(),
});
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, admin, response } = await requireAdminApi();
  if (response) return response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ message: "Vérifiez le statut et la période." }, { status: 400 });
  const body = parsed.data;
  const { data: company, error } = await admin!.from("companies").select("*").eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ message: "Lecture du compte impossible." }, { status: 500 });
  if (!company) return NextResponse.json({ message: "Compte introuvable" }, { status: 404 });
  const status = body.restart ? "active" : body.status;
  const endDate = body.restart ? nextSubscriptionEnd(body.billing_period) : body.ends_at || null;
  if (endDate && (!/^\d{4}-\d{2}-\d{2}$/.test(endDate) || !Number.isFinite(Date.parse(endDate)) || new Date(endDate).toISOString().slice(0,10) !== endDate)) {
    return NextResponse.json({ message: "Date de fin invalide" }, { status: 400 });
  }
  if (["active", "trial"].includes(status) && (!endDate || endDate < new Date().toISOString().slice(0,10))) return NextResponse.json({ message: "Une date de fin actuelle ou future est obligatoire." }, { status: 400 });
  const quote = resolveAccountQuote(company.pricing_configuration);
  if (status === "active" && (!quote || quote.plan === "free")) return NextResponse.json({ message: "Enregistrez une offre payante avant l’activation." }, { status: 400 });
  const amount = status === "active" && quote ? (body.billing_period === "annual" ? quote.annual : quote.monthly) : 0;
  const confirmed = body.payment_confirmed === true || body.payment_confirmed === "true";
  if (confirmed && (status !== "active" || amount <= 0 || !body.payment_method || body.payment_method === "gratuit" || !body.payment_reference)) return NextResponse.json({ message: "Un paiement confirmé nécessite un montant positif, un mode et une référence." }, { status: 400 });
  const transition = await admin!.rpc("admin_transition_account", {
    p_company_id: id, p_status: status, p_end_date: endDate, p_billing_period: body.billing_period,
    p_quote: company.pricing_configuration, p_plan: quote?.plan ?? company.plan, p_monthly: quote?.monthly ?? 0, p_amount: amount,
    p_limits: status === "free" ? newPackageQuote("free").limits : status === "trial" ? { ocr: -1, users: 2, dossiers: -1, storage: 1, bank: true, exports: true, avoirs: true } : quote?.limits ?? null,
    p_payment_method: body.payment_method, p_payment_reference: body.payment_reference, p_payment_confirmed: confirmed, p_admin_email: user!.email,
  });
  if (transition.error) return NextResponse.json({ message: `Transition impossible : ${transition.error.message}` }, { status: 400 });
  await logAdminAudit({ adminEmail: user!.email!, action: "ACCOUNT_ACCESS_UPDATE", entityType: "company", entityId: id, entityLabel: company.raison_sociale, companyId: id,
    oldValues: { plan: company.plan, subscription_status: company.subscription_status }, newValues: { status, plan: quote?.plan, endDate, amount, payment_confirmed: confirmed } });
  return NextResponse.json({ ok: true, status, endsAt: endDate, amountMad: amount });
}
