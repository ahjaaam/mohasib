import Link from "next/link";
import { adminDateRange } from "@/lib/admin-date-range";
import { getAdminReport } from "@/lib/admin-report";
import { AdminDateRangeFilter } from "@/components/admin/AdminDateRangeFilter";
import { AdminOverview } from "@/components/admin/AdminOverview";
import { AdminError } from "@/components/admin/AdminPage";
export default async function AdminDashboard({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const filters = await searchParams;
  const range = adminDateRange({ ...filters, range: filters.range ?? "month" });
  const report = await getAdminReport(range);
  return <div><div className="mb-6 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">Vue d’ensemble</h1><p className="mt-2 text-sm text-slate-500">Les comptes, les revenus contractuels et les actions à suivre.</p></div><Link href="/admin/comptes" className="rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white">Gérer les comptes →</Link></div><form className="mb-6 flex flex-wrap gap-3 rounded-xl border bg-white p-4"><AdminDateRangeFilter range={range} className="flex-1" /><button className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white">Appliquer</button></form>{report ? <AdminOverview report={report} period={range.label} /> : <AdminError message="Les indicateurs sont indisponibles. Vérifiez que la migration 138 est appliquée. Aucune valeur nulle ne peut être déduite de cette erreur." />}<p className="mt-5 text-xs leading-5 text-slate-400">Les contrats et le MRR représentent la situation actuelle. L’acquisition, l’activité et les paiements confirmés suivent la période choisie (UTC). Les anciens paiements sans confirmation explicite restent non vérifiés.</p></div>;
}
