import { redirect } from "next/navigation";
import { businessDate, isFinancialDate } from "@/lib/finance/period";
import { statementEvidencePageSize, type StatementSnapshot } from "@/lib/finance/statements";
import { ROUTES } from "@/lib/routes";
import { getPcgeAccess } from "../pcge/access.server";
import FinancialStatements from "./FinancialStatements";

export const dynamic = "force-dynamic";

type SearchParams = { du?: string | string[]; au?: string | string[]; vue?: string; compte?: string; page?: string };

export default async function FinancialStatementsPage({ searchParams }: {
  searchParams: Promise<SearchParams>;
}) {
  const access = await getPcgeAccess(ROUTES.ETATS_FINANCIERS);
  if (!access) redirect(ROUTES.FACTURES);

  const params = await searchParams;
  const today = businessDate();
  const from = params.du ?? `${today.slice(0, 4)}-01-01`;
  const to = params.au ?? today;
  const view = params.vue === "bilan" ? "bilan" : "cpc";
  const account = typeof params.compte === "string" && /^\d{4,20}$/.test(params.compte) ? params.compte : null;
  const page = account && typeof params.page === "string" && /^[1-9]\d{0,5}$/.test(params.page) ? Number(params.page) : 1;
  const datesValid = isFinancialDate(from) && isFinancialDate(to);
  const start = datesValid ? from : `${today.slice(0, 4)}-01-01`;
  const end = datesValid ? to : today;
  const nextYear = String(Number(start.slice(0, 4)) + 1) + start.slice(4);
  const limit = start.endsWith("-02-29") && !isFinancialDate(nextYear)
    ? `${Number(start.slice(0, 4)) + 1}-02-28` : nextYear;
  const valid = datesValid && start >= "1900-01-01" && start <= end && end <= today && end < limit;
  const { data, error } = valid
    ? await access.db.rpc("workspace_financial_statements", {
      p_company: access.companyId,
      p_start: start,
      p_end: end,
      p_account: account,
      p_offset: (page - 1) * statementEvidencePageSize,
    })
    : { data: null, error: null };

  return <FinancialStatements key={`${start}/${end}`} start={start} end={end} today={today} view={view}
    selectedAccount={account} evidencePage={page} snapshot={!error && data ? data as StatementSnapshot : null}
    validPeriod={valid} />;
}
