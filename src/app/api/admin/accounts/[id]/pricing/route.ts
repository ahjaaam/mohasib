import { NextResponse } from "next/server";
import { logAdminAudit, requireAdminApi } from "@/lib/admin-api";
import { parsePackageQuote } from "@/lib/admin-packages";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user, admin, response } = await requireAdminApi();
  if (response) return response;
  const quote = parsePackageQuote(await request.json().catch(() => null));
  if (!quote) return NextResponse.json({ message: "Offre invalide. Vérifiez les montants, les limites et le motif." }, { status: 400 });
  const { data: company, error: readError } = await admin!.from("companies").select("id,raison_sociale,pricing_configuration,quoted_monthly_mad").eq("id", id).maybeSingle();
  if (readError) return NextResponse.json({ message: "Lecture du compte impossible." }, { status: 500 });
  if (!company) return NextResponse.json({ message: "Compte introuvable" }, { status: 404 });
  const { error } = await admin!.from("companies").update({ pricing_configuration: quote, quoted_monthly_mad: quote.monthly }).eq("id", id);
  if (error) return NextResponse.json({ message: "Enregistrement de l’offre impossible." }, { status: 500 });
  await logAdminAudit({ adminEmail: user!.email!, action: "PACKAGE_QUOTE_SAVE", entityType: "company", entityId: id, entityLabel: company.raison_sociale, companyId: id,
    oldValues: { pricing_configuration: company.pricing_configuration, quoted_monthly_mad: company.quoted_monthly_mad }, newValues: { pricing_configuration: quote, quoted_monthly_mad: quote.monthly } });
  return NextResponse.json({ ok: true, quote });
}
