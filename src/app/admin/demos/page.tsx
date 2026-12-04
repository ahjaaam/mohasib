import Link from "next/link";
import { adminContext, formatDate } from "@/lib/admin-data";
import { ADMIN_PAGE_SIZE, adminPage, adminSearch } from "@/lib/admin-query";
import { AdminEmpty, AdminError, AdminPagination } from "@/components/admin/AdminPage";
import AdminDemoControls from "@/components/admin/AdminDemoControls";
export default async function DemosPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const filters = await searchParams; const { admin } = await adminContext(); const page = adminPage(filters.page); const q = adminSearch(filters.q);
  let query = admin.from("demo_requests").select("*", { count: "exact" }).order("created_at", { ascending: false }).order("id");
  if (q) query = query.or(`nom.ilike.%${q}%,email.ilike.%${q}%,entreprise.ilike.%${q}%,telephone.ilike.%${q}%`);
  if (filters.status) query = query.eq("status", filters.status);
  const { data, error, count } = await query.range((page - 1) * ADMIN_PAGE_SIZE, page * ADMIN_PAGE_SIZE - 1);
  return <div><div className="mb-5 flex items-start justify-between gap-4"><div><h1 className="text-2xl font-semibold">Demandes de démo</h1><p className="mt-2 text-sm text-slate-500">Demandes reçues depuis le formulaire actuel du site.</p></div><Link href="/api/admin/export/demos" className="rounded-lg border bg-white px-3 py-2 text-xs font-semibold">Exporter CSV</Link></div>
    <form className="mb-5 flex flex-wrap gap-3 rounded-xl border bg-white p-4"><input name="q" defaultValue={filters.q} aria-label="Rechercher une démo" placeholder="Nom, entreprise, email, téléphone" className="input flex-1" /><select name="status" defaultValue={filters.status || ""} aria-label="Statut" className="input max-w-48"><option value="">Tous les statuts</option>{["nouveau", "contacté", "finalisé", "cancelled"].map(status => <option key={status}>{status}</option>)}</select><button className="rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white">Filtrer</button></form>
    {error ? <AdminError /> : <><div className="space-y-4">{data?.map(item => <article key={item.id} className="grid gap-5 rounded-xl border bg-white p-5 lg:grid-cols-[1fr_1.5fr_1fr]"><div><h2 className="font-semibold">{item.nom || item.email}</h2><p className="mt-1 text-sm text-slate-500">{item.entreprise || "Entreprise non renseignée"}</p><a className="mt-3 block text-sm underline" href={`mailto:${item.email}`}>{item.email}</a><p className="mt-1 text-sm">{item.telephone || "—"}</p><p className="mt-3 text-xs text-slate-400">Reçue le {formatDate(item.created_at)}</p>{item.company_id && <Link className="mt-3 block text-xs underline" href={`/admin/comptes/${item.company_id}`}>Ouvrir le compte associé →</Link>}</div><div><h3 className="mb-2 text-xs font-semibold text-slate-500">Besoin exprimé</h3><p className="whitespace-pre-wrap text-sm leading-6">{item.besoin || "—"}</p></div><AdminDemoControls id={item.id} status={item.status} notes={item.admin_notes} companyId={item.company_id} /></article>)}</div>{!data?.length && <AdminEmpty />}<AdminPagination page={page} total={count ?? 0} base="/admin/demos" filters={filters} /></>}
  </div>;
}
