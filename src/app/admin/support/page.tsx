import Link from "next/link";
import { AdminError, AdminPagination } from "@/components/admin/AdminPage";
import { adminPage, adminSearch, ADMIN_PAGE_SIZE } from "@/lib/admin-query";
import { TicketStatus } from "@/components/admin/AdminControls";
import { adminContext, formatDate } from "@/lib/admin-data";

export default async function SupportTicketsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const filters = await searchParams; const page = adminPage(filters.page); const q = adminSearch(filters.q);
  const { admin } = await adminContext();
  let query = admin.from("support_tickets").select("*, companies(raison_sociale), dossiers(raison_sociale)", { count: "exact" }).order("created_at", { ascending: false }).order("id");
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.company) query = query.eq("company_id", filters.company);
  if (q) query = query.or(`subject.ilike.%${q}%,message.ilike.%${q}%,user_email.ilike.%${q}%`);
  const { data: tickets, error, count } = await query.range((page - 1) * ADMIN_PAGE_SIZE, page * ADMIN_PAGE_SIZE - 1);

  return (
    <div>
      <h1 className="text-xl font-bold">Tickets de support</h1>
      <p className="mt-1 text-xs text-gray-500">Demandes reçues depuis le panneau Aide de Mohasib</p>

      <form className="mt-5 flex flex-wrap gap-3 rounded-xl border bg-white p-4"><input aria-label="Rechercher un ticket" name="q" defaultValue={filters.q} placeholder="Sujet, message, email" className="input flex-1" />{filters.company && <input type="hidden" name="company" value={filters.company} />}<select name="status" aria-label="Statut du ticket" defaultValue={filters.status || ""} className="input max-w-48"><option value="">Tous les statuts</option>{["nouveau", "contacté", "finalisé", "cancelled"].map(value => <option key={value} value={value}>{value === "cancelled" ? "Annulé" : value}</option>)}</select><button className="rounded-lg bg-slate-900 px-4 text-xs text-white">Filtrer</button></form>
      {error && <AdminError />}
      <section className="mt-5 rounded-md border border-black/10 bg-white">
        <div className="divide-y divide-black/5">
          {!error && (tickets ?? []).length === 0 && (
            <div className="px-4 py-8 text-center text-[11px] text-gray-400">Aucun ticket pour le moment</div>
          )}
          {(tickets ?? []).map(ticket => {
            const company = (ticket.companies as { raison_sociale?: string } | null)?.raison_sociale;
            const dossier = (ticket.dossiers as { raison_sociale?: string } | null)?.raison_sociale;
            return (
              <div key={ticket.id} className="grid gap-2 px-4 py-3 text-[11px] sm:grid-cols-[1.4fr_2fr_1fr_130px_130px]">
                <div>
                  <b>{ticket.subject}</b>
                  <div className="mt-0.5 text-gray-500">{ticket.user_name || ticket.user_email}</div>
                  <div className="text-gray-400">{ticket.user_email}</div>
                </div>
                <div className="whitespace-pre-wrap text-gray-700">{ticket.message}</div>
                <div className="text-gray-500">
                  {company && <Link href={`/admin/comptes/${ticket.company_id}`} className="underline">{company}</Link>}
                  {dossier && <div>Dossier : {dossier}</div>}
                  {ticket.page_url && <div className="truncate text-gray-400">{ticket.page_url}</div>}
                </div>
                <span className="text-gray-500">{formatDate(ticket.created_at)}</span>
                <TicketStatus id={ticket.id} current={ticket.status} />
              </div>
            );
          })}
        </div>
      </section>
      {!error && <AdminPagination page={page} total={count ?? 0} base="/admin/support" filters={filters} />}
    </div>
  );
}
