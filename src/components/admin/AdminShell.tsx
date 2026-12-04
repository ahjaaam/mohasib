"use client";
import styles from "./AdminShell.module.css";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, BarChart3, Bell, CreditCard, FileText, Gauge, Inbox, LifeBuoy, ListChecks, Search, UserCheck, UserCog, Users } from "lucide-react";
import type { AdminNavigationCounts } from "@/lib/admin-data";
type NavGroup = { label: string; items: Array<{ href: string; label: string; icon: typeof Gauge; countKey?: keyof AdminNavigationCounts }> };
const GROUPS: NavGroup[] = [
  { label: "Pilotage", items: [{ href: "/admin", label: "Vue d’ensemble", icon: BarChart3 }, { href: "/admin/kpis", label: "Indicateurs", icon: Gauge }] },
  { label: "Acquisition", items: [{ href: "/admin/demos", label: "Demandes de démo", icon: Inbox, countKey: "demos" }, { href: "/admin/onboarding", label: "Parcours d’inscription", icon: ListChecks }, { href: "/admin/inscriptions", label: "Comptes à approuver", icon: UserCheck, countKey: "signups" }, { href: "/admin/leads", label: "Leads ressources", icon: FileText }, { href: "/admin/liste-attente", label: "Ancienne liste d’attente", icon: ListChecks, countKey: "waitlist" }] },
  { label: "Comptes et abonnements", items: [{ href: "/admin/comptes", label: "Comptes", icon: Users }, { href: "/admin/utilisateurs", label: "Utilisateurs", icon: UserCog }, { href: "/admin/responsables", label: "Équipes et accès", icon: UserCog }, { href: "/admin/abonnements", label: "Abonnements et paiements", icon: CreditCard }, { href: "/admin/demandes", label: "Changements d’offre", icon: Inbox, countKey: "requests" }] },
  { label: "Opérations", items: [{ href: "/admin/support", label: "Support", icon: LifeBuoy, countKey: "support" }, { href: "/admin/notifications", label: "Communications", icon: Bell }] },
  { label: "Intelligence artificielle", items: [{ href: "/admin/ai-usage", label: "Usage et coûts assistant", icon: Gauge }] },
];
export default function AdminShell({ children, email, navigationCounts }: { children: React.ReactNode; email: string; navigationCounts: AdminNavigationCounts }) {
  const pathname = usePathname();
  const active = (href: string) => href === "/admin" ? pathname === href : pathname.startsWith(href);
  const current = GROUPS.flatMap(g => g.items).find(item => active(item.href));
  const navigation = GROUPS.map(group => <div key={group.label} className="mb-5"><p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-widest text-slate-500">{group.label}</p>{group.items.map(item => {
    const count = 'countKey' in item ? navigationCounts[item.countKey!] ?? 0 : 0;
    return <Link key={item.href} href={item.href} aria-current={active(item.href) ? "page" : undefined} className={`mb-0.5 flex min-h-10 items-center gap-2.5 rounded-lg px-3 py-2 text-xs transition-colors ${active(item.href) ? "bg-white/10 font-semibold text-white" : "text-slate-400 hover:bg-white/5 hover:text-white"}`}><item.icon size={15} /><span>{item.label}</span>{count > 0 && <span className="ml-auto rounded-full bg-[#D7B47A] px-1.5 text-[10px] font-bold text-slate-950">{count > 99 ? '99+' : count}</span>}</Link>;
  })}</div>);
  return <div className={`${styles.workspace} admin-workspace min-h-screen bg-[#F5F6F8] text-[#0D1526]`}>
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-[#101827] md:flex"><Link href="/admin" className="border-b border-white/10 px-6 py-6"><span className="text-xl font-semibold tracking-tight text-white">mohasib<span className="text-[#D7B47A]">.</span></span><span className="mt-1 block text-[10px] uppercase tracking-widest text-slate-400">Administration</span></Link><nav aria-label="Administration" className="flex-1 overflow-y-auto p-3 pt-5">{navigation}</nav><div className="border-t border-white/10 p-4"><p className="truncate text-[11px] text-slate-400">{email}</p><Link href="/tableau-de-bord" className="mt-3 flex items-center gap-2 text-xs text-white">Ouvrir l’application <ArrowUpRight size={13} /></Link></div></aside>
    <div className="md:ml-64"><header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-5 py-3 backdrop-blur md:px-8"><div><p className="text-[10px] uppercase tracking-wider text-slate-400">Administration / Mohasib</p><p className="mt-1 text-sm font-semibold">{current?.label || "Détail du compte"}</p></div><form action="/admin/comptes" className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3"><Search size={14} className="text-slate-400" /><input aria-label="Rechercher un compte" name="q" placeholder="Rechercher un compte…" className="w-44 bg-transparent py-2 text-xs outline-none" /><button className="text-xs font-semibold">Chercher</button></form><details className="w-full md:hidden"><summary className="cursor-pointer py-2 text-sm font-semibold">Navigation</summary><nav aria-label="Administration mobile" className="max-h-[65vh] overflow-y-auto rounded-xl bg-[#101827] p-3">{navigation}</nav></details></header><main className="mx-auto max-w-[1600px] p-5 md:p-8">{children}</main></div>
  </div>;
}
