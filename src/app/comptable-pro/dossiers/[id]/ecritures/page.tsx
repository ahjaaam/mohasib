export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import { Download } from "lucide-react";
import EcrituresFilters, { type JournalFilter } from "@/components/EcrituresFilters";
import EcrituresTable, { type EcritureRow } from "@/components/EcrituresTable";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import { formatDateInTimeZone } from "@/lib/dashboard-deadlines";
import { ledgerMonthWindow, type PilotFinancialReport } from "@/lib/pilot-financial-report";
import { resolveTeamContext } from "@/lib/team";

const JOURNAL_LABELS: Record<JournalFilter, string> = {
  ALL: "Tous les journaux",
  VT: "Journal des Ventes",
  AC: "Journal des Achats",
  BQ: "Journal de Banque",
  CA: "Journal de Caisse",
  OD: "Opérations Diverses",
};

export default async function DossierEcrituresPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ periode?: string; journal?: string; q?: string }>;
}) {
  const { id } = await params;
  const { periode: periodeParam, journal: journalParam, q } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/connexion");
  const ownerId = await resolveAccountOwnerId(user.id);
  const team = await resolveTeamContext(user.id);

  const { data: dossier } = await supabase
    .from("dossiers")
    .select("id, raison_sociale, accounting_settings")
    .eq("id", id)
    .eq("fiduciaire_user_id", ownerId)
    .single();
  if (!dossier) notFound();
  const today = formatDateInTimeZone(new Date(), "Africa/Casablanca");
  const { period, from, until } = ledgerMonthWindow(periodeParam, today);
  const journal = typeof journalParam === "string" && Object.hasOwn(JOURNAL_LABELS, journalParam)
    ? journalParam as JournalFilter : "ALL";
  const search = (q ?? "").trim().toLocaleLowerCase("fr");
  const { data: company } = await supabase.from("companies").select("id")
    .eq("user_id", ownerId).maybeSingle();
  const base = `/comptable-pro/dossiers/${dossier.id}`;
  const companyId = team?.companyId ?? company?.id;
  const { data, error } = companyId ? await supabase.rpc("pilot_financial_snapshot", {
    p_company: companyId, p_dossier: dossier.id,
    p_from: from, p_until: until, p_journal: journal === "ALL" ? null : journal,
  }) : { data: null, error: null };
  const snapshot = !error ? data as PilotFinancialReport | null : null;
  const filteredRows = (snapshot?.rows ?? []).flatMap((row): EcritureRow[] => {
    if (search && ![row.id, row.numero_piece, row.compte, row.libelle].some(value =>
      value?.toLocaleLowerCase("fr").includes(search))) return [];
    return [{
      date: row.date_ecriture, numero_piece: row.numero_piece ?? "",
      compte: row.compte, libelle: row.libelle ?? "",
      debit: Number(row.debit ?? 0), credit: Number(row.credit ?? 0),
      journal: row.journal as EcritureRow["journal"], source: row.source_type === "manual" ? "manuel" : "automatique",
    }];
  });
  const periodLabel = new Intl.DateTimeFormat("fr-MA", { month: "long", year: "numeric", timeZone: "Africa/Casablanca" })
    .format(new Date(from + "T12:00:00Z"));

  return (
    <div>
      <div className="flex items-center gap-2.5 mb-3">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: "rgb(var(--color-brand-accent-rgb) / 0.12)" }}>
          <NAVIGATION_ICONS.entries size={18} className="text-workspace-accent" />
        </div>
        <div>
          <h1 className="text-[18px] font-bold text-[#1A1A2E] leading-none">Écritures</h1>
          <p className="text-[11px] text-[#9CA3AF] mt-0.5 capitalize">Journal des écritures — {dossier.raison_sociale}</p>
        </div>
      </div>

      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <EcrituresFilters basePath={`${base}/ecritures`} period={period} journal={journal} search={search} />

        <form action={`${base}/ecritures`} method="get" className="relative flex-1 max-w-[280px]">
          <input type="hidden" name="periode" value={period} />
          <input type="hidden" name="journal" value={journal} />
          <input name="q" defaultValue={search} placeholder="N° Pièce, Compte, Libellé..." className="input py-1.5 text-[12px] w-full" />
        </form>
      </div>

      <div className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#F9F9F6] border-b border-[rgba(0,0,0,0.06)]">
          <span className="text-[12.5px] font-semibold text-[#1A1A2E]">
            {JOURNAL_LABELS[journal]}
            <span className="ml-2 text-[11px] text-[#9CA3AF] font-normal capitalize">{periodLabel}</span>
          </span>
          <Link href={`${base}/exports`} className="flex items-center gap-1 text-[12px] font-semibold text-gold hover:underline">
            <Download size={12} /> Exporter
          </Link>
        </div>

        {snapshot?.rows ? (
          <>
            <p className="px-4 py-2 text-muted-foreground">
              {filteredRows.length} écriture(s) affichée(s) sur {snapshot.rowCount} · arrêté au {new Intl.DateTimeFormat("fr-MA", {
                dateStyle: "short", timeStyle: "short", timeZone: "Africa/Casablanca",
              }).format(new Date(snapshot.asOf))}
            </p>
            <EcrituresTable rows={filteredRows} compteLabel="Compte CGNC" />
          </>
        ) : <p role="status" className="p-4">{snapshot ? "Période trop longue. Choisissez une période plus courte." : "Écritures indisponibles."}</p>}
      </div>
    </div>
  );
}
