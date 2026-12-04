import { NextRequest, NextResponse } from "next/server";
import { authorizePermission } from "@/lib/api-permissions";
import { logAudit } from "@/lib/audit";
import { canReviewWithoutInvoice } from "@/lib/bank-workspace";
import { getRequestMeta } from "@/lib/request-meta";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

    const { data: transaction, error: readError } = await supabase.from("transactions")
      .select("id,dossier_id,type,category,description,invoice_not_required")
      .eq("id", id).maybeSingle();
    if (readError) throw readError;
    if (!transaction) return NextResponse.json({ error: "Transaction introuvable" }, { status: 404 });

    const permission = await authorizePermission("accounting", "create", { dossierId: transaction.dossier_id });
    if (permission.response) return permission.response;

    const body = await request.json().catch(() => null);
    if (typeof body?.invoiceNotRequired !== "boolean") {
      return NextResponse.json({ error: "Choix de vérification invalide." }, { status: 400 });
    }
    if (body.invoiceNotRequired && !canReviewWithoutInvoice(transaction)) {
      return NextResponse.json({ error: "Cette vérification est réservée aux frais bancaires et transferts internes." }, { status: 400 });
    }

    // Guard against a simultaneous category change after the eligibility check.
    let update = supabase.from("transactions")
      .update({ invoice_not_required: body.invoiceNotRequired }).eq("id", id).eq("type", transaction.type);
    update = transaction.category == null ? update.is("category", null) : update.eq("category", transaction.category);
    const { data: updated, error } = await update.select("id,updated_at").maybeSingle();
    if (error) throw error;
    if (!updated) return NextResponse.json({ error: "La transaction a changé. Actualisez la page." }, { status: 409 });

    await logAudit({
      userId: user.id,
      userEmail: user.email ?? null,
      dossierId: transaction.dossier_id,
      action: "REVIEW",
      entityType: "transaction",
      entityId: id,
      entityLabel: transaction.description,
      oldValues: { invoice_not_required: transaction.invoice_not_required },
      newValues: { invoice_not_required: body.invoiceNotRequired },
      changedFields: ["invoice_not_required"],
      ...getRequestMeta(request),
    });
    return NextResponse.json({ invoiceNotRequired: body.invoiceNotRequired, updatedAt: updated.updated_at });
  } catch {
    return NextResponse.json({ error: "La vérification n’a pas pu être enregistrée." }, { status: 500 });
  }
}
