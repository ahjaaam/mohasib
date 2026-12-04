import Link from "next/link";
import { redirect } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import EcrituresFilters, { type JournalFilter } from "@/components/EcrituresFilters";
import EcrituresTable, { type EcritureRow } from "@/components/EcrituresTable";
import PageHeader from "@/components/PageHeader";
import { isAccountApproved } from "@/lib/account-approval";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import { isRouteAvailableForPlan } from "@/lib/plan-features";
import { can } from "@/lib/rbac";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { resolveTeamContext } from "@/lib/team";
import { JOURNAL_LABELS } from "@/types/fiduciaire";

const path = ROUTES.ECRITURES_AUTOMATIQUES;
const batchSize = 500;

type SearchParams = Record<string, string | string[] | undefined>;

export default async function AutomaticEntriesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(ROUTES.CONNEXION);
  if (!(await isAccountApproved(user.id))) redirect("/en-attente");

  const team = await resolveTeamContext(user.id);
  if (!team || !isRouteAvailableForPlan(team.plan, path)) redirect(ROUTES.FACTURES);
  const [canRead, { data: company }] = await Promise.all([
    can({ userId: user.id, companyId: team.companyId, scope: "business" }, "accounting", "read"),
    createAdminClient().from("companies").select("is_suspended,pilot_go_live_date").eq("id", team.companyId).maybeSingle(),
  ]);
  if (!canRead || !company || company.is_suspended) redirect(ROUTES.FACTURES);

  const { periode, journal: journalParam, q } = await searchParams;
  const period = typeof periode === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(periode) ? periode : "";
  const journal = typeof journalParam === "string" && Object.hasOwn(JOURNAL_LABELS, journalParam)
    ? journalParam as JournalFilter
    : "ALL";
  const search = typeof q === "string" ? q.trim() : "";
  const searchTerm = search.toLocaleLowerCase("fr");

  let query = supabase.from("ecritures_comptables")
    .select("date_ecriture,numero_piece,compte,libelle,debit,credit,journal,source_type,source_id,is_validated")
    .eq("company_id", team.companyId)
    .is("dossier_id", null)
    .neq("source_type", "manual")
    .order("date_ecriture")
    .order("id");

  if (period) {
    const [year, month] = period.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    query = query.gte("date_ecriture", `${period}-01`).lte("date_ecriture", `${period}-${lastDay}`);
  }
  if (journal !== "ALL") query = query.eq("journal", journal);

  const rows: EcritureRow[] = [];
  let loadFailed = false;
  for (let offset = 0; ; offset += batchSize) {
    const { data, error } = await query.range(offset, offset + batchSize - 1);
    if (error) {
      loadFailed = true;
      break;
    }
    for (const entry of data) {
      const { numero_piece, compte, libelle } = entry;
      if (searchTerm && ![numero_piece, compte, libelle].some(value =>
        value?.toLocaleLowerCase("fr").includes(searchTerm))) continue;
      rows.push({
        date: entry.date_ecriture,
        numero_piece: numero_piece ?? "",
        compte,
        libelle: libelle ?? "",
        debit: Number(entry.debit ?? 0),
        credit: Number(entry.credit ?? 0),
        journal: entry.journal,
        source: "automatique",
        reportStatus: entry.is_validated !== true ? "unvalidated"
          : company.pilot_go_live_date && entry.date_ecriture < company.pilot_go_live_date ? "beforeTracking" : "included",
        href: entry.source_id && (entry.source_type === "invoice" || entry.source_type === "avoir_client")
          ? `${ROUTES.FACTURES}/${encodeURIComponent(entry.source_id)}` : undefined,
      });
    }
    if (data.length < batchSize) break;
  }

  const allPeriodsParams = new URLSearchParams({ journal, ...(search ? { q: search } : {}) });
  return (
    <VStack as="section" padding={4} gap={8}>
      <PageHeader
        title="Écritures automatiques"
        subtitle="Écritures comptables enregistrées automatiquement"
        icon={<NAVIGATION_ICONS.entries size={18} aria-hidden="true" />}
      />

      <HStack gap={3} vAlign="center" wrap="wrap">
        <EcrituresFilters key={`${period}/${journal}`} basePath={path} period={period} journal={journal} search={search} />
        {period ? (
          <Link href={`${path}?${allPeriodsParams}`} className="text-sm text-astryx-text underline">Toutes les périodes</Link>
        ) : (
          <Text size="sm" color="secondary">Toutes les périodes</Text>
        )}

        <form action={path} method="get">
          <input type="hidden" name="periode" value={period} />
          <input type="hidden" name="journal" value={journal} />
          <HStack gap={2} vAlign="center" wrap="wrap">
            <input key={search} type="search" name="q" defaultValue={search}
              aria-label="Rechercher par pièce, compte ou libellé" placeholder="Pièce, compte ou libellé" className="input" />
            <Button type="submit" size="sm" label="Rechercher" />
          </HStack>
        </form>
      </HStack>

      {loadFailed ? (
        <Banner status="error" title="Impossible de charger les écritures automatiques." />
      ) : (
        <VStack className="overflow-hidden rounded-lg border border-astryx-border">
          <EcrituresTable rows={rows} />
        </VStack>
      )}
    </VStack>
  );
}
