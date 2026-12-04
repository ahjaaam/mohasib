import { AdminError, AdminPagination } from "@/components/admin/AdminPage";
import { adminPage, adminSearch, ADMIN_PAGE_SIZE } from "@/lib/admin-query";
import { pricingPlanLabel } from "@/lib/pricing";
import { CreateAccountButton } from "@/components/admin/AdminUI";
import { AdminAccountsTable, type AdminAccountRow } from "@/components/admin/AdminAccountsTable";
import { AdminDateRangeFilter } from "@/components/admin/AdminDateRangeFilter";
import { accountStatus, adminContext, authUserMap, formatDate } from "@/lib/admin-data";
import { adminDateRange } from "@/lib/admin-date-range";

export default async function AccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const filters = await searchParams;
  const dateRange = adminDateRange(filters);
  const { admin } = await adminContext();
  const page = adminPage(filters.page);
  const users = await authUserMap();
  const search = adminSearch(filters.q);
  let query = admin.from("companies").select("id,user_id,raison_sociale,email,phone,ice,user_type,plan,subscription_status,subscription_ends_at,trial_ends_at,is_suspended,lifecycle_stage,admin_tags,admin_owner_email,created_at", { count: "exact" }).order("created_at", { ascending: false }).order("id");
  if (search) {
    const owners = [...users.values()].filter(user => user.email?.toLowerCase().includes(search.toLowerCase())).map(user => user.id);
    const clauses = [`raison_sociale.ilike.%${search}%`, `email.ilike.%${search}%`, `phone.ilike.%${search}%`, `ice.ilike.%${search}%`];
    if (owners.length) clauses.push(`user_id.in.(${owners.join(",")})`);
    query = query.or(clauses.join(","));
  }
  if (filters.status === "archived") query = query.eq("lifecycle_stage", "archived");
  else if (filters.status) {
    query = query.or("lifecycle_stage.is.null,lifecycle_stage.neq.archived");
    if (filters.status === "suspended") query = query.eq("is_suspended", true);
    else query = query.eq("subscription_status", filters.status).or("is_suspended.is.null,is_suspended.eq.false");
  }
  if (filters.type) query = query.eq("user_type", filters.type);
  if (filters.plan) query = query.eq("plan", filters.plan);
  if (filters.tag) query = query.contains("admin_tags", [filters.tag.toLowerCase()]);
  if (dateRange.from) query = query.gte("created_at", dateRange.from);
  if (dateRange.to) query = query.lte("created_at", dateRange.to);
  const companies = await query.range((page - 1) * ADMIN_PAGE_SIZE, page * ADMIN_PAGE_SIZE - 1);
  const rows = companies.data ?? [];
  const tableRows: AdminAccountRow[] = rows.map(company => ({
    id: company.id,
    name: company.raison_sociale || "Sans nom",
    email: users.get(company.user_id)?.email || company.email || "—",
    phone: company.phone || users.get(company.user_id)?.user_metadata?.phone || "—",
    type: company.user_type || "—",
    status: accountStatus(company),
    plan: pricingPlanLabel(company.plan),
    endDate: formatDate(company.subscription_ends_at || company.trial_ends_at),
    createdDate: formatDate(company.created_at),
    tags: company.admin_tags ?? [],
    owner: company.admin_owner_email || "Non assigné",
  }));
  return <div>
    <div className="mb-5 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h1 className="text-xl font-bold">Comptes</h1><p className="mt-1 text-xs text-gray-500">{companies.count ?? 0} compte(s)</p></div><CreateAccountButton /></div>
    <form className="mb-3 grid gap-2 rounded-md border border-black/10 bg-white p-3 sm:grid-cols-7">
      <input name="q" defaultValue={filters.q} placeholder="Nom, email ou téléphone" className="input text-xs sm:col-span-2" />
      <select name="status" defaultValue={filters.status} className="input text-xs"><option value="">Tous les statuts</option>{["free", "trial", "active", "grace", "expired", "suspended", "archived"].map(value => <option key={value}>{value}</option>)}</select>
      <select name="type" defaultValue={filters.type} className="input text-xs"><option value="">Tous les types</option><option value="entrepreneur">Entrepreneur</option><option value="fiduciaire">Comptable</option></select>
      <select name="plan" defaultValue={filters.plan} aria-label="Formule du compte" className="input text-xs"><option value="">Toutes les formules</option>{["free", "essentiel", "business", "custom", "trial", "entreprise", "cabinet"].map(value => <option key={value} value={value}>{pricingPlanLabel(value)}</option>)}</select>
      <input name="tag" defaultValue={filters.tag} placeholder="Tag interne" className="input text-xs" />
      <AdminDateRangeFilter range={dateRange} className="sm:col-span-5" />
      <button className="min-h-10 rounded bg-[#0D1526] px-3 text-xs font-bold text-white">Filtrer</button>
    </form>
    {companies.error ? <AdminError /> : <><AdminAccountsTable rows={tableRows} /><AdminPagination page={page} total={companies.count ?? 0} base="/admin/comptes" filters={filters} /></>}
  </div>;
}
