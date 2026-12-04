import AppShell from "@/components/AppShell";
import AccessRestricted from "@/components/AccessRestricted";
import DossierBanner from "@/components/DossierBanner";
import { createClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getUserAccessProfile, resolveTeamContext } from "@/lib/team";
import { getPlanEntitlements } from "@/lib/plan-entitlements";
import { canEnterScope } from "@/lib/rbac";
import { isAccountApproved } from "@/lib/account-approval";
import { workspaceSettingsSnapshot } from "@/lib/workspace-settings.server";

const accountStateColumns = "raison_sociale,subscription_status,subscription_ends_at,trial_ends_at,is_suspended,suspended_reason,trial_invoices_used,trial_ocr_used,trial_documents_used,trial_bank_statements_used,trial_employees_used,trial_tva_declarations_used,trial_dossiers_used,trial_clients_used,trial_transactions_used,trial_accounting_entries_used";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) redirect("/connexion");
  if (!(await isAccountApproved(user.id))) redirect("/en-attente");

  const cookieStore = await cookies();
  const activeDossierId = cookieStore.get("active_dossier_id")?.value;
  const [teamContext, businessScopeAllowed, comptableScopeAllowed] = await Promise.all([
    resolveTeamContext(user.id),
    canEnterScope({ userId: user.id }, "business"),
    canEnterScope({ userId: user.id }, "comptable_pro"),
  ]);

  // Dossier-only collaborators should enter their permitted workspace instead
  // of seeing the restricted state for the owner's business dashboard.
  if (!businessScopeAllowed && comptableScopeAllowed) redirect("/comptable-pro");

  const ownerId = teamContext?.ownerId ?? user.id;
  const isFiduciaire = teamContext?.track === "comptable";
  const canReadOwnSettings = businessScopeAllowed && ownerId === user.id;
  const companies = supabase.from("companies");
  const [profileRes, dossierRes, dossiersRes, companyRes, prefsRes, access, entitlements] = await Promise.all([
    supabase.from("users").select("full_name, avatar_url, phone, role")
      .eq("id", user.id).single(),
    activeDossierId
      ? supabase.from("dossiers").select("id, raison_sociale, ice, regime_tva")
          .eq("id", activeDossierId).eq("fiduciaire_user_id", ownerId).single()
      : Promise.resolve({ data: null }),
    isFiduciaire
      ? supabase.from("dossiers").select("id, raison_sociale")
          .eq("fiduciaire_user_id", ownerId).eq("statut", "actif").order("raison_sociale")
      : Promise.resolve({ data: [] }),
    (canReadOwnSettings ? companies.select("*") : companies.select(accountStateColumns))
      .eq("user_id", ownerId).maybeSingle(),
    canReadOwnSettings
      ? supabase.from("user_preferences").select("dashboard_deadlines").eq("user_id", ownerId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    getUserAccessProfile(user.id),
    getPlanEntitlements(user.id),
  ]);

  const company = companyRes.data;
  const accountState = company
    ? Object.fromEntries(accountStateColumns.split(",").map(field => [field, company[field]]))
    : null;
  const settings = canReadOwnSettings && access.isOwner && company?.id && !company.is_suspended && !prefsRes.error
    ? workspaceSettingsSnapshot({ user, ownerId, company, profile: profileRes.data, prefs: prefsRes.data })
    : undefined;

  return (
    <AppShell
      userId={user.id}
      ownerId={ownerId}
      userEmail={user.email}
      userName={profileRes.data?.full_name ?? user.user_metadata?.full_name ?? user.email}
      userCompany={companyRes.data?.raison_sociale ?? teamContext?.accountName}
      cabinetCompanies={(dossiersRes.data ?? [])
        .filter((item) => !access.dossierScope?.length || access.dossierScope.includes(item.id))
        .map((item) => ({ id: item.id, name: item.raison_sociale }))}
      userAvatar={profileRes.data?.avatar_url}
      isFiduciaire={isFiduciaire}
      permissions={access.permissions}
      roleLabel={access.roleLabel}
      accessScope={access.accessScope}
      entitlements={entitlements}
      accountState={accountState}
      initialSettings={settings}>
      {businessScopeAllowed && dossierRes.data && <DossierBanner dossier={dossierRes.data} />}
      {businessScopeAllowed ? children : (
        <AccessRestricted backHref="/comptable-pro" message="Vous n'avez pas accès à cet espace." />
      )}
    </AppShell>
  );
}
