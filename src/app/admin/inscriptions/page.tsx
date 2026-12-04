import { ActivateSignupButton, StatusBadge } from "@/components/admin/AdminUI";
import Link from "next/link";
import { packageLabel } from "@/lib/admin-packages";
import { AdminError, AdminPagination } from "@/components/admin/AdminPage";
import { adminPage, adminSearch, ADMIN_PAGE_SIZE } from "@/lib/admin-query";
import { adminContext, authUserMap, formatDate } from "@/lib/admin-data";

export default async function SignupsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const filters = await searchParams;
  const { admin } = await adminContext();
  const page = adminPage(filters.page);
  const status = filters.status ?? "pending";
  const q = adminSearch(filters.q);
  let query = admin.from("fiduciaire_waitlist").select("*", { count: "exact" }).eq("request_kind", "signup").order("created_at", { ascending: false }).order("id");
  if (status) query = query.eq("status", status);
  if (q) query = query.or(`nom.ilike.%${q}%,email.ilike.%${q}%,telephone.ilike.%${q}%,entreprise.ilike.%${q}%`);
  const [{ data, error, count }, users] = await Promise.all([query.range((page - 1) * ADMIN_PAGE_SIZE, page * ADMIN_PAGE_SIZE - 1), authUserMap()]);
  const rows = data ?? [];

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-xl font-bold">Inscriptions à valider</h1>
        <p className="mt-1 text-xs text-gray-500">
          Vérifiez le profil et la formule demandée, puis approuvez l’accès. Les droits existants sont conservés ; la formule payante se configure dans le compte.
        </p>
      </div>

      <form className="mb-3 grid gap-2 rounded-md border border-black/10 bg-white p-3 lg:grid-cols-[1fr_170px_90px]">
        <input name="q" defaultValue={filters.q} placeholder="Nom, email, téléphone, entreprise" className="input text-xs" />
        <select name="status" defaultValue={status} className="input text-xs">
          <option value="">Tous les statuts</option>
          <option value="pending">En attente</option>
          <option value="approved">Activés</option>
          <option value="rejected">Refusés</option>
        </select>
        <button className="rounded bg-[#0D1526] text-xs font-bold text-white">Filtrer</button>
      </form>

      {error && <AdminError />}
      <div className="overflow-x-auto rounded-md border border-black/10 bg-white">
        <table className="w-full text-left text-[11px]">
          <thead className="bg-[#F8F8F5] text-gray-500">
            <tr>
              {["Nom / entreprise", "Email", "Téléphone", "Formule et qualification", "Statut", "Inscription", "Action"].map((label) => (
                <th key={label} className="px-3 py-2.5 font-semibold">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-black/5">
            {rows.map((item) => (
              <tr key={item.id}>
                <td className="px-3 py-3">
                  <div className="font-bold">{item.nom || "—"}</div>
                  {item.entreprise && <div className="mt-0.5 text-gray-400">{item.entreprise}</div>}
                </td>
                <td className="px-3 py-3">{item.email}</td>
                <td className="px-3 py-3">{item.telephone || "—"}</td>
                <td className="max-w-xs px-3 py-3"><b>{packageLabel(users.get(item.auth_user_id)?.user_metadata?.requested_package)}</b><p className="mt-1 text-gray-500">{users.get(item.auth_user_id)?.user_metadata?.billing_period === "yearly" ? "Annuel" : "Mensuel"} · {item.track === "comptable" ? "Cabinet" : "Entreprise"}</p><p className="mt-1 text-gray-500">{[users.get(item.auth_user_id)?.user_metadata?.role, users.get(item.auth_user_id)?.user_metadata?.organization_size, users.get(item.auth_user_id)?.user_metadata?.monthly_volume].filter(Boolean).join(" · ")}</p><Link className="mt-1 block underline" href={`/admin/onboarding?q=${encodeURIComponent(item.email)}`}>Voir le parcours</Link></td>
                <td className="px-3 py-3"><StatusBadge status={item.status || "pending"} /></td>
                <td className="px-3 py-3 text-gray-500">{formatDate(item.created_at)}</td>
                <td className="px-3 py-3">
                  {item.status === "pending" ? (
                    <ActivateSignupButton waitlistId={item.id} />
                  ) : (
                    <span className="font-semibold text-gray-500">{item.status === "approved" ? "Activé" : "Aucune action"}</span>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-gray-400">Aucune inscription pour ce filtre.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {!error && <AdminPagination page={page} total={count ?? 0} base="/admin/inscriptions" filters={filters} />}
    </div>
  );
}
