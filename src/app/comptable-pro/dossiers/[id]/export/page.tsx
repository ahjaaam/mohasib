export const dynamic = "force-dynamic";

import { createClient } from "@/lib/supabase/server";
import { notFound, redirect } from "next/navigation";
import ExportClient from "./ExportClient";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import { requirePlanFeature } from "@/lib/api-plan";
import { resolveTeamContext } from "@/lib/team";

export default async function ExportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/connexion");
  const plan = await requirePlanFeature("export_fiduciaire");
  if (plan.response) redirect("/tarifs?feature=export_fiduciaire");
  const ownerId = await resolveAccountOwnerId(user.id);

  const { data: dossier } = await supabase
    .from("dossiers")
    .select("id, raison_sociale")
    .eq("id", id)
    .eq("fiduciaire_user_id", ownerId)
    .single();

  if (!dossier) notFound();

  const { data: company } = await supabase.from("companies").select("id").eq("user_id", ownerId).maybeSingle();
  const team = await resolveTeamContext(user.id);
  const companyId = team?.companyId ?? company?.id;
  if (!companyId) notFound();
  return <ExportClient dossier={dossier} companyId={companyId} />;
}
