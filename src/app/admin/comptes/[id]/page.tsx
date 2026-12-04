import FinanceDiagnostics, { type FinanceDiagnosticSearch } from "@/components/admin/FinanceDiagnostics";
import { AdminError } from "@/components/admin/AdminPage";
import { allAdminRows } from "@/lib/admin-query";
import { notFound } from "next/navigation";
import Link from "next/link";
import { AccountControls, DeleteAccountControl, MemberAccessScopeSelect, MemberToggle, WorkspaceControls } from "@/components/admin/AdminControls";
import { AdminAction, StatusBadge } from "@/components/admin/AdminUI";
import { accountStatus, adminContext, formatDate, formatMoney } from "@/lib/admin-data";
import { DEFAULT_PLAN_LIMITS } from "@/lib/plan-features";
import { TRIAL_LIMITS } from "@/lib/trial-limits";
import { pricingPlanLabel } from "@/lib/pricing";

export default async function AccountDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<FinanceDiagnosticSearch> }) {
  const { id } = await params;
  const { admin } = await adminContext();
  const [companyRes, subscriptions, override, members, audits, limits] = await Promise.all([
    admin.from("companies").select("*").eq("id", id).maybeSingle(),
    admin.from("subscriptions").select("*").eq("company_id", id).order("created_at", { ascending: false }),
    admin.from("company_limit_overrides").select("*").eq("company_id", id).maybeSingle(),
    admin.from("user_memberships").select("*").eq("company_id", id).order("created_at", { ascending: false }),
    admin.from("audit_logs").select("*").eq("company_id", id).order("created_at", { ascending: false }).limit(30),
    admin.from("plan_limits").select("*"),
  ]);
  const company = companyRes.data;
  if (companyRes.error) return <AdminError />;
  if (!company) notFound();
  const ownerResult = await admin.auth.admin.getUserById(company.user_id);
  if (ownerResult.error || subscriptions.error || override.error || members.error || audits.error || limits.error) return <AdminError />;
  const owner = ownerResult.data.user;
  const qualification = owner?.user_metadata ?? {};
  const selectedNeeds = Array.isArray(qualification.needs) ? qualification.needs.filter((need: string) => need !== "Autre") : [];
  const needs = [
    ...(selectedNeeds as string[]),
    ...(qualification.other_need ? [`Autre : ${qualification.other_need}`] : []),
  ].join(", ") || qualification.needs;
  const plan = (limits.data ?? []).find(item => item.plan === company.plan);
  const overrideActive = !override.data?.expires_at || override.data.expires_at >= new Date().toISOString().slice(0, 10);
  const defaults = { ...(DEFAULT_PLAN_LIMITS[company.plan] ?? {}), ...(plan ?? {}) };
  const effectiveLimits = { ...defaults };
  if (overrideActive) Object.entries(override.data ?? {}).forEach(([key, value]) => { if (value != null) effectiveLimits[key] = value; });
  const activeOverride = overrideActive ? override.data : null;
  const { data: workspaces, error: workspaceError } = await admin.from("dossiers").select("*").eq("fiduciaire_user_id", company.user_id).order("raison_sociale");
  if (workspaceError) return <AdminError />;
  const workspaceIds = (workspaces ?? []).map(workspace => workspace.id);
  const [workspaceDocuments, workspaceInvoices, workspaceTransactions] = workspaceIds.length ? await Promise.all([
    allAdminRows<{ dossier_id: string }>((from, to) => admin.from("company_documents").select("dossier_id").in("dossier_id", workspaceIds).order("id").range(from, to)),
    allAdminRows<{ dossier_id: string }>((from, to) => admin.from("invoices").select("dossier_id").in("dossier_id", workspaceIds).order("id").range(from, to)),
    allAdminRows<{ dossier_id: string }>((from, to) => admin.from("transactions").select("dossier_id").in("dossier_id", workspaceIds).order("id").range(from, to)),
  ]) : [[], [], []];
  const countFor = (rows: Array<{ dossier_id?: string | null }> | null | undefined, dossierId: string) =>
    (rows ?? []).filter(row => row.dossier_id === dossierId).length;
  const staffMembers = (members.data ?? []).filter(member => !["client_portal", "owner", "cabinet_owner"].includes(member.role_name));
  const portalMembers = (members.data ?? []).filter(member => member.role_name === "client_portal");
  const [activityResult, ticketResult] = await Promise.all([
    admin.rpc("admin_account_activity", { p_company: id }),
    admin.from("support_tickets").select("id", { count: "exact", head: true }).eq("company_id", id).in("status", ["nouveau", "contacté"]),
  ]);
  if (activityResult.error || ticketResult.error) return <AdminError message="L’activité du compte est indisponible. Vérifiez la migration 138." />;
  const activity = activityResult.data as { attributable: boolean; last_activity: string | null; activity_30: number; first_invoice: string | null; first_document: string | null; recent: Array<{ at_time: string; kind: string; label: string | null }> };
  const usageEvents = activity.recent.map(event => ({ date: event.at_time, type: event.kind, label: event.label || event.kind }));
  const lastActivity = activity.last_activity;
  const activity30 = activity.activity_30;
  const openTickets = ticketResult.count ?? 0;
  const firstInvoice = activity.first_invoice;
  const firstDocument = activity.first_document;
  return <div>
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><h1 className="text-xl font-bold">{company.raison_sociale || "Compte sans nom"}</h1><StatusBadge status={accountStatus(company)} /></div><p className="mt-1 text-xs text-gray-500">{owner?.email || "—"} · {company.user_type || "—"} · créé {formatDate(company.created_at)}</p></div><div className="flex flex-wrap gap-2"><a href={`/api/admin/accounts/${company.id}/export`} className="rounded border border-black/15 px-3 py-2 text-xs font-semibold">Exporter les données</a><AdminAction endpoint={`/api/admin/accounts/${company.id}/reset-usage`} label="Réinitialiser l’usage" danger /><Link href={`/admin/notifications?company=${company.id}`} className="rounded bg-[#C8924A] px-3 py-2 text-xs font-bold text-white">Envoyer une notification</Link></div></div>
    <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{[
      ["Tarif", pricingPlanLabel(company.plan)],
      ["Fin abonnement", formatDate(company.subscription_ends_at || company.trial_ends_at)],
      ["OCR", `${company.ocr_used_this_month ?? 0} / ${effectiveLimits.ocr_limit ?? "—"}`],
      ["Utilisateurs", `${(members.data ?? []).filter(item => item.status === "active").length} / ${effectiveLimits.users_limit ?? "—"}`],
      ["Montants d’abonnements enregistrés", formatMoney((subscriptions.data ?? []).reduce((sum, item) => sum + Number(item.amount_mad ?? 0), 0))],
    ].map(([label, value]) => <div key={label} className="rounded-md border border-black/10 bg-white p-4"><div className="text-[10px] text-gray-500">{label}</div><div className="mt-2 text-sm font-bold">{value}</div></div>)}</div>
    <nav aria-label="Sections du compte" className="mb-5 flex flex-wrap gap-2">{[["Identité", "identite"], ["Activité", "activite"], ["Offre et accès", "offre"], ["Dossiers et équipe", "dossiers"], ["Historique", "historique"]].map(([label, anchor]) => <a key={anchor} href={`#${anchor}`} className="rounded-lg border bg-white px-3 py-2 text-xs font-semibold">{label}</a>)}</nav>
    <FinanceDiagnostics companyId={id} dossiers={workspaces ?? []} search={await searchParams} />
    <section id="identite" className="mb-5 scroll-mt-24 rounded-md border border-black/10 bg-white p-4"><h2 className="text-sm font-bold">Identité</h2><div className="mt-3 grid gap-3 text-[11px] sm:grid-cols-3 xl:grid-cols-7">{[["Email", owner?.email], ["Téléphone", company.phone || owner?.user_metadata?.phone], ["ICE", company.ice], ["IF", company.if_number], ["Ville", company.city], ["Type", company.user_type], ["Dernière connexion", formatDate(owner?.last_sign_in_at)]].map(([label, value]) => <div key={label}><div className="text-gray-400">{label}</div><div className="mt-1 font-semibold">{value || "—"}</div></div>)}</div></section>
    <section id="activite" className="mb-5 scroll-mt-24 rounded-md border border-black/10 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-bold">Activité et activation du compte</h2><p className="mt-1 text-[10.5px] text-gray-500">Signaux observés : connexion, création de documents et activité produit.</p></div><div className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold">{activity30} activité(s) produit sur 30 jours</div></div>
      {!activity.attributable && <p className="mt-3 text-xs text-amber-800">Plusieurs comptes partagent ce propriétaire. Les événements historiques sans compte explicite sont exclus pour éviter une attribution incorrecte.</p>}
      <div className="mt-4 grid gap-3 text-[11px] sm:grid-cols-2 xl:grid-cols-6">{[
        ["Inscription", formatDate(company.created_at)], ["Dernière connexion", formatDate(owner?.last_sign_in_at)], ["Première facture", formatDate(firstInvoice)], ["Premier document", formatDate(firstDocument)], ["Dernière activité", formatDate(lastActivity)], ["Activité 30 jours", `${activity30} événement(s)`],
      ].map(([label, value]) => <div key={label} className="rounded bg-[#F8F8F5] p-3"><div className="text-gray-400">{label}</div><div className="mt-1 font-semibold">{value}</div></div>)}</div>
      <div className="mt-4"><div className="mb-2 flex items-center justify-between"><h3 className="text-[11px] font-bold">Chronologie récente</h3>{openTickets > 0 && <Link href={`/admin/support?company=${id}`} className="text-[10px] font-semibold text-amber-700">{openTickets} ticket(s) ouvert(s)</Link>}</div><div className="max-h-64 divide-y divide-black/5 overflow-y-auto rounded border border-black/5">{usageEvents.slice(0, 30).map((event, index) => <div key={`${event.type}-${event.date}-${index}`} className="grid gap-1 px-3 py-2 text-[10.5px] sm:grid-cols-[100px_1fr_120px]"><b>{event.type}</b><span>{event.label}</span><span className="text-gray-400 sm:text-right">{formatDate(String(event.date))}</span></div>)}{usageEvents.length === 0 && <p className="px-3 py-6 text-center text-[11px] text-gray-400">Aucune activité enregistrée.</p>}</div></div>
    </section>
    {(qualification.role || qualification.organization_size || qualification.monthly_volume || needs) && (
      <section className="mb-5 rounded-md border border-[#C8924A]/30 bg-[#FFF9F0] p-4">
        <h2 className="text-sm font-bold">Profil et besoins déclarés à l’inscription</h2>
        <div className="mt-3 grid gap-3 text-[11px] sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["Rôle", qualification.role],
            [company.user_type === "fiduciaire" ? "Collaborateurs" : "Taille de l’entreprise", qualification.organization_size],
            [company.user_type === "fiduciaire" ? "Dossiers clients" : "Documents par mois", qualification.monthly_volume],
            ["Besoins", needs],
          ].map(([label, value]) => (
            <div key={String(label)}>
              <div className="text-gray-500">{String(label)}</div>
              <div className="mt-1 font-semibold">{String(value || "—")}</div>
            </div>
          ))}
        </div>
      </section>
    )}
    {company.subscription_status === "trial" && (
      <section className="mb-5 rounded-md border border-amber-200 bg-amber-50 p-4">
        <h2 className="text-sm font-bold">Utilisation essai</h2>
        <p className="mt-2 text-[12px] text-amber-900">
          Factures {company.trial_invoices_used ?? 0}/{TRIAL_LIMITS.invoices} · Scans {company.trial_ocr_used ?? 0}/{TRIAL_LIMITS.ocr_scans} · Documents {company.trial_documents_used ?? 0}/{TRIAL_LIMITS.documents} · Relevés {company.trial_bank_statements_used ?? 0}/{TRIAL_LIMITS.bank_statements} · Dossiers {company.trial_dossiers_used ?? 0}/{TRIAL_LIMITS.dossiers} · Clients {company.trial_clients_used ?? 0}/{TRIAL_LIMITS.clients} · Transactions {company.trial_transactions_used ?? 0}/{TRIAL_LIMITS.transactions} · Écritures {company.trial_accounting_entries_used ?? 0}/{TRIAL_LIMITS.accounting_entries}
        </p>
      </section>
    )}
    {!overrideActive && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Les dérogations précédentes ont expiré et ne sont plus appliquées.</p>}
    <div id="offre" className="scroll-mt-24"><AccountControls company={company} override={activeOverride} effectiveLimits={effectiveLimits} requestedPackage={qualification.requested_package} /></div>
    <section id="dossiers" className="mt-5 scroll-mt-24 rounded-md border border-black/10 bg-white">
      <div className="border-b border-black/10 px-4 py-3">
        <h2 className="text-sm font-bold">Sous-comptes et espaces clients</h2>
        <p className="mt-1 text-[11px] text-gray-500">{(workspaces ?? []).length} espace(s). Les droits globaux configurés plus haut s’appliquent à tous ces espaces.</p>
      </div>
      {(workspaces ?? []).length === 0 ? (
        <p className="px-4 py-6 text-[11px] text-gray-500">Ce compte ne possède aucun espace client.</p>
      ) : (
        <div className="divide-y divide-black/5">
          {(workspaces ?? []).map(workspace => {
            const clients = portalMembers.filter(member => member.dossier_id === workspace.id);
            return (
              <div key={workspace.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2"><b className="text-[12px]">{workspace.raison_sociale}</b><StatusBadge status={workspace.statut} /></div>
                    <p className="mt-1 text-[10.5px] text-gray-500">{workspace.ice || "ICE non renseigné"} · {workspace.regime_tva || "TVA non définie"} · créé {formatDate(workspace.created_at)}</p>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center text-[10px]">
                    {[
                      ["Documents", countFor(workspaceDocuments, workspace.id)],
                      ["Factures", countFor(workspaceInvoices, workspace.id)],
                      ["Transactions", countFor(workspaceTransactions, workspace.id)],
                    ].map(([label, value]) => <div key={String(label)} className="min-w-16 rounded bg-[#F8F8F5] px-2 py-1.5"><div className="font-bold">{value}</div><div className="text-gray-400">{label}</div></div>)}
                  </div>
                </div>
                <div className="mt-3">
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-gray-400">Accès clients</p>
                  {clients.length === 0 ? <p className="text-[10.5px] text-gray-500">Aucun utilisateur client connecté.</p> : (
                    <div className="flex flex-wrap gap-2">
                      {clients.map(member => (
                        <div key={member.id} className="flex items-center gap-2 rounded border border-black/10 px-2.5 py-1.5 text-[10.5px]">
                          <span><b>{member.user_email}</b> · {member.status}</span>
                          <MemberToggle id={member.id} suspended={member.status === "suspended"} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="mt-3"><WorkspaceControls workspace={workspace} /></div>
              </div>
            );
          })}
        </div>
      )}
    </section>
    <div className="mt-5 grid gap-5 xl:grid-cols-2">
      <section className="rounded-md border border-black/10 bg-white"><h2 className="border-b border-black/10 px-4 py-3 text-sm font-bold">Collaborateurs</h2><div className="divide-y divide-black/5">{staffMembers.map(member => <div key={member.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[11px]"><div><b>{`${member.first_name ?? ""} ${member.last_name ?? ""}`.trim() || member.user_email || "Invitation"}</b><div className="text-gray-500">{member.user_email} · Collaborateur · {member.status}</div></div><div className="flex flex-wrap items-center justify-end gap-2"><MemberAccessScopeSelect id={member.id} current={member.access_scope} /><MemberToggle id={member.id} suspended={member.status === "suspended"} /></div></div>)}</div></section>
      <section className="rounded-md border border-black/10 bg-white"><h2 className="border-b border-black/10 px-4 py-3 text-sm font-bold">Historique d’abonnement</h2><div className="divide-y divide-black/5">{(subscriptions.data ?? []).map(item => <div key={item.id} className="grid gap-1 px-4 py-3 text-[11px] sm:grid-cols-3 sm:gap-0"><b>{pricingPlanLabel(item.plan)}</b><span>{formatMoney(item.amount_mad)}</span><span className="text-gray-500 sm:text-right">{formatDate(item.starts_at)} → {formatDate(item.ends_at)}</span></div>)}</div></section>
    </div>
    <section id="historique" className="mt-5 scroll-mt-24 rounded-md border border-black/10 bg-white"><h2 className="border-b border-black/10 px-4 py-3 text-sm font-bold">Journal d’audit</h2><div className="divide-y divide-black/5">{(audits.data ?? []).map(item => <div key={item.id} className="grid gap-1 px-4 py-3 text-[11px] sm:grid-cols-[180px_1fr_180px]"><b>{item.action}</b><span>{item.entity_label || item.entity_type}</span><span className="text-gray-500 sm:text-right">{item.user_email} · {formatDate(item.created_at)}</span></div>)}</div></section>
    <DeleteAccountControl companyId={company.id} companyName={company.raison_sociale || "Compte sans nom"} />
  </div>;
}
