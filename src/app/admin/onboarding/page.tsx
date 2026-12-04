import Link from "next/link";
import { AdminPagination } from "@/components/admin/AdminPage";
import { adminPage, adminSearch, ADMIN_PAGE_SIZE } from "@/lib/admin-query";
import { packageLabel } from "@/lib/admin-packages";
import { adminContext, formatDate } from "@/lib/admin-data";
import { ONBOARDING_IDLE_MS, ONBOARDING_STEPS } from "@/lib/onboarding";

type Attempt = { id: string; step: number; created_at: string; updated_at: string; completed_at: string | null; notified_at: string | null;
  profile: { full_name: string; email: string; phone: string; company?: string; requested_package?: string; billing_period?: string;
    role?: string; organization_size?: string; monthly_volume?: string; needs?: string[]; other_need?: string } };

function attemptStatus(attempt: Attempt) {
  if (attempt.completed_at) return "Terminée";
  return Date.parse(attempt.updated_at) < Date.now() - ONBOARDING_IDLE_MS ? "Interrompue" : "En cours";
}

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const filters = await searchParams;
  const page = adminPage(filters.page); const q = adminSearch(filters.q);
  const { admin } = await adminContext();
  let query = admin.from("onboarding_attempts").select("id,step,profile,created_at,updated_at,completed_at,notified_at", { count: "exact" }).order("updated_at", { ascending: false }).order("id");
  if (q) query = query.or(`profile->>email.ilike.%${q}%,profile->>full_name.ilike.%${q}%,profile->>company.ilike.%${q}%`);
  if (filters.status === "completed") query = query.not("completed_at", "is", null);
  if (filters.status === "interrupted") query = query.is("completed_at", null).lt("updated_at", new Date(new Date().getTime() - ONBOARDING_IDLE_MS).toISOString());
  if (filters.status === "ongoing") query = query.is("completed_at", null).gte("updated_at", new Date(new Date().getTime() - ONBOARDING_IDLE_MS).toISOString());
  const { data, error, count } = await query.range((page - 1) * ADMIN_PAGE_SIZE, page * ADMIN_PAGE_SIZE - 1);
  const attempts = (data ?? []) as Attempt[];
  return <div>
    <h1 className="text-xl font-bold">Parcours d’inscription</h1>
    <p className="mb-5 mt-2 text-xs text-gray-500">Coordonnées et progression enregistrées pendant l’inscription. Après 30 minutes sans activité, un parcours non terminé apparaît comme interrompu. Notification par e-mail lors du traitement quotidien.</p>
    <form className="mb-5 flex flex-wrap gap-3 rounded-xl border bg-white p-4"><input aria-label="Rechercher un parcours" name="q" defaultValue={filters.q} placeholder="Nom, email, entreprise" className="input flex-1" /><select aria-label="État du parcours" name="status" defaultValue={filters.status || ""} className="input max-w-48"><option value="">Tous les parcours</option><option value="completed">Terminés</option><option value="interrupted">Interrompus</option><option value="ongoing">En cours</option></select><button className="rounded-lg bg-slate-900 px-4 text-xs text-white">Filtrer</button></form>
    {error ? <p role="alert" className="text-sm text-red-600">Les parcours ne sont pas disponibles. Vérifiez que la migration 137 a été appliquée.</p> :
    <div className="overflow-x-auto rounded-lg border border-black/10 bg-white"><table className="w-full text-left text-xs">
      <thead className="bg-gray-50 text-gray-500"><tr>{["Personne", "Coordonnées", "Formule", "Dernière étape", "Activité renseignée", "Dernière activité", "Statut"].map(label => <th key={label} className="p-3">{label}</th>)}</tr></thead>
      <tbody className="divide-y divide-gray-100">{attempts.map(a => <tr key={a.id}>
        <td className="p-3"><strong>{a.profile.full_name || "—"}</strong><p className="mt-1 text-gray-500">{a.profile.company || "Entreprise non renseignée"}</p></td>
        <td className="p-3"><a href={`mailto:${a.profile.email}`} className="underline">{a.profile.email}</a><p className="mt-1">{a.profile.phone || "—"}</p></td>
        <td className="p-3">{packageLabel(a.profile.requested_package)}{a.profile.requested_package && <p className="mt-1 text-gray-500">{a.profile.billing_period === "yearly" ? "Annuel" : "Mensuel"}</p>}</td>
        <td className="p-3">{a.step}/3 · {ONBOARDING_STEPS[a.step - 1]}</td>
        <td className="max-w-xs p-3 text-gray-600">{[a.profile.role, a.profile.organization_size && `Taille : ${a.profile.organization_size}`, a.profile.monthly_volume && `Documents/mois : ${a.profile.monthly_volume}`, a.profile.needs?.join(", "), a.profile.other_need].filter(Boolean).join(" · ") || "—"}</td>
        <td className="whitespace-nowrap p-3">{formatDate(a.updated_at)}<p className="mt-1 text-gray-400">Début : {formatDate(a.created_at)}</p></td>
        <td className="p-3">{attemptStatus(a)}{a.completed_at && <Link className="mt-2 block underline" href={`/admin/inscriptions?q=${encodeURIComponent(a.profile.email)}&status=`}>Voir l’inscription →</Link>}{a.notified_at && <p className="mt-1 text-gray-500">E-mail envoyé le {formatDate(a.notified_at)}</p>}</td>
      </tr>)}{!attempts.length && <tr><td colSpan={7} className="p-8 text-center text-gray-400">Aucun parcours enregistré.</td></tr>}</tbody>
    </table></div>}
    {!error && <AdminPagination page={page} total={count ?? 0} base="/admin/onboarding" filters={filters} />}
  </div>;
}
