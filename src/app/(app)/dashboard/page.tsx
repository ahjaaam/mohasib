import { toCentimes } from "@/lib/finance/money";
import { nextCalendarDay, pilotRevenueTotals, type PilotFinancialReport } from "@/lib/pilot-financial-report";
export const dynamic = "force-dynamic";

import { createClient } from "@/lib/supabase/server";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import Link from "next/link";
import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/Layout";
import { SettingsLink } from "@/components/SettingsPopupProvider";
import DashboardTasks from "./DashboardTasks";
import type { DashboardTask, SuggestedTaskGroup } from "@/lib/dashboard-tasks";
import DashboardGreeting from "./DashboardGreeting";
import DashboardQuickActions from "./DashboardQuickActions";
import DashboardAssistantBox from "./DashboardAssistantBox";
import DashboardCardSlider from "./DashboardCardSlider";
import DashboardCard from "./DashboardCard";
import DashboardCashFlowCard from "./DashboardCashFlowCard";
import DashboardPeriodViews from "./DashboardPeriodViews";
import DashboardSummaryCard, { type SummaryInvoiceAmounts } from "./DashboardSummaryCard";
import SpendingPieChart from "./SpendingPieChart";
import RevenueChart from "./RevenueChart";
import InvoiceBalanceCard from "./InvoiceBalanceCard";
import ReceivablesDialog from "./ReceivablesDialog";
import { getMonthlyUsage } from "@/lib/usage";
import { getPlanEntitlements } from "@/lib/plan-entitlements";
import { redirect } from "next/navigation";
import { mergeDashboardDeadlines, parseDeadlineDate, formatDateInTimeZone } from "@/lib/dashboard-deadlines";
import { getCustomerReceivables } from "@/lib/customer-receivables.server";
import { invoiceEvidenceForPeriod, summarizeInvoiceBalances, type OpenInvoice } from "@/lib/dashboard-invoice-balances";
import { loadDashboardInvoiceEvidence } from "@/lib/dashboard-invoice-balances.server";
import { findUpcomingPaymentGap } from "@/lib/dashboard-summary-insights";
import type { CustomerReceivables } from "@/lib/customer-receivables";
import { ROUTES } from "@/lib/routes";
import { WORKSPACE_LABELS } from "@/lib/workspace-labels";
import { isRecognizedInternalTransfer } from "@/lib/bank-workspace";
import { loadBankReconciliationBacklog } from "@/lib/bank-reconciliation.server";
import { getTreasuryAccess } from "@/lib/treasury-access.server";
import { buildTransactionInsights } from "@/lib/transaction-insights";
import { summarizeDashboardCashFlow } from "@/lib/dashboard-cash-flow";
import { addFinancialDays } from "@/lib/finance/period";
import { overviewPeriods, parseOverviewPreferences, parseOverviewRange, type OverviewRange } from "./overview-preferences";

export const metadata = { title: `${WORKSPACE_LABELS.OVERVIEW} | Mohasib` };

const MAD_FORMAT = new Intl.NumberFormat("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Temporarily hide the introduction while previewing the dashboard layout.
const SHOW_DASHBOARD_INTRO = false;
const DUE_DATE_FORMAT = new Intl.DateTimeFormat("fr-MA", { dateStyle: "short", timeZone: "UTC" });

type DashboardTransaction = {
  id: string;
  date: string;
  type: string;
  amount: number;
  category: string | null;
  currency: string | null;
};

function fmt(value: number) {
  return `${MAD_FORMAT.format(value)} MAD`;
}

function OutstandingInvoices({ receivables, periods }: { receivables: CustomerReceivables; periods: OverviewRange[] }) {
  const outstanding = receivables.invoices.filter(invoice => invoice.remaining > 0);
  const lastDueDate = addFinancialDays(receivables.as_of, 7);

  return (
    <ReceivablesDialog showSummaries={false} periods={periods}
      rows={outstanding.map(invoice => {
        const dueSoon = invoice.due_date && invoice.due_date >= receivables.as_of && invoice.due_date <= lastDueDate;
        const filter = invoice.overdue ? "overdue" as const : dueSoon ? "dueSoon" as const : null;
        const href = ROUTES.FACTURE_DETAIL(invoice.id);
        return {
          filter,
          issueDate: invoice.issue_date,
          cents: Math.round(invoice.remaining * 100),
          content: <tr key={invoice.id} className="border-t border-black/[0.08]">
            <th scope="row" className="py-2 pr-4 align-top font-medium">
              <span className="block whitespace-nowrap">{invoice.invoice_number}</span>
              {invoice.clients?.name && <span className="block font-normal text-[#666662]">{invoice.clients.name}</span>}
            </th>
            <td className="whitespace-nowrap py-2 pr-4 align-top tabular-nums">
              {invoice.due_date ? (
                <time dateTime={invoice.due_date}>{DUE_DATE_FORMAT.format(new Date(invoice.due_date))}</time>
              ) : "—"}
              {invoice.overdue && <span className="block text-[11px] font-medium text-[#B42318]">En retard</span>}
            </td>
            <td className="whitespace-nowrap py-2 pr-4 text-right align-top font-medium tabular-nums">{fmt(invoice.remaining)}</td>
            <td className="py-2 align-top">
              <div className="flex flex-wrap gap-1.5">
                <Link href={href} prefetch={false} aria-label={`Ouvrir la facture ${invoice.invoice_number}`} className="whitespace-nowrap rounded-md border border-black/10 px-2 py-1 hover:bg-black/5">
                  Ouvrir
                </Link>
                {invoice.status !== "paid" && (
                  <Link href={`${href}?action=payment`} prefetch={false} aria-label={`Enregistrer un paiement pour ${invoice.invoice_number}`} className="whitespace-nowrap rounded-md bg-[#FAF3E8] px-2 py-1 font-semibold text-[#34230D] hover:underline">
                    Enregistrer un paiement
                  </Link>
                )}
              </div>
            </td>
          </tr>,
        };
      })}
    />
  );
}

function getDashboardPeriods(referenceDate: string, custom: OverviewRange | null) {
  const year = Number(referenceDate.slice(0, 4));
  const month = Number(referenceDate.slice(5, 7)) - 1;
  const quarter = Math.floor(month / 3);
  const monthStart = (index: number) => new Date(Date.UTC(year, index, 1)).toISOString().slice(0, 10);

  const periods = [
    { title: String(year), start: monthStart(0), end: referenceDate, daily: false },
    { title: "Ce mois", start: monthStart(month), end: referenceDate, daily: true },
    { title: `T${quarter + 1} ${year}`, start: monthStart(quarter * 3), end: referenceDate, daily: false },
    { title: "6 derniers mois", start: monthStart(month - 5), end: referenceDate, daily: false },
  ];
  if (custom) periods.push({ ...custom, title: "Période personnalisée", daily: custom.end < addFinancialDays(custom.start, 32) });
  return periods;
}

function buildRevenueViews(report: PilotFinancialReport, periods: ReturnType<typeof getDashboardPeriods>) {
  return periods.map(period => {
    const days = report.days.filter(day => day.date >= period.start && day.date <= period.end);
    const totals = new Map<string, number>();
    for (const day of days) {
      const key = period.daily ? day.date : day.date.slice(0, 7);
      totals.set(key, (totals.get(key) ?? 0) + Number(toCentimes(day.billed)));
    }
    const points: { date: string; cents: number }[] = [];
    const start = period.daily ? period.start : `${period.start.slice(0, 7)}-01`;
    for (const cursor = new Date(start); cursor <= new Date(period.end);) {
      const date = cursor.toISOString().slice(0, 10);
      points.push({ date, cents: totals.get(period.daily ? date : date.slice(0, 7)) ?? 0 });
      if (period.daily) cursor.setUTCDate(cursor.getUTCDate() + 1);
      else cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    const total = points.reduce((sum, point) => sum + point.cents, 0) / 100;

    return {
      title: period.title,
      daily: period.daily,
      points,
      amountParts: MAD_FORMAT.formatToParts(total),
      comparison: pilotRevenueTotals(days, period.start),
      asOf: report.asOf,
      from: period.start,
      until: nextCalendarDay(period.end),
    };
  });
}

async function getPeriodTransactions(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ownerId: string,
  start: string,
  end: string,
) {
  const pageSize = 500;
  const transactions: DashboardTransaction[] = [];

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from("transactions").select("id, date, type, amount, category, currency")
      .eq("user_id", ownerId).is("dossier_id", null).gte("date", start).lte("date", end)
      .order("id").range(offset, offset + pageSize - 1);
    if (error || !data) return null;
    transactions.push(...data);
    if (data.length < pageSize) return transactions;
  }
}

function SpendingBreakdown({ transactions, period }: {
  transactions: DashboardTransaction[] | null;
  period: OverviewRange;
}) {
  if (!transactions) {
    return <Text role="status">Répartition des dépenses indisponible.</Text>;
  }

  const expenses = transactions.filter(transaction =>
    transaction.type === "expense"
    && transaction.date >= period.start
    && transaction.date <= period.end
    && Math.abs(Number(transaction.amount)) >= 0.01
    && !isRecognizedInternalTransfer(transaction),
  );
  const currencies = [...new Set(expenses.map(transaction => transaction.currency || "MAD"))].sort();
  const currency = currencies.includes("MAD") ? "MAD" : currencies[0] ?? "MAD";
  const { categories, outgoing } = buildTransactionInsights(expenses, currency, {});

  if (!outgoing) {
    return <Text type="supporting">Aucune dépense enregistrée sur cette période.</Text>;
  }

  const mainCategories = categories.slice(0, 6).map(({ label, amount }) => ({ label, amount }));
  const otherAmount = categories.slice(6).reduce((total, category) => total + Number(toCentimes(category.amount)), 0);
  if (otherAmount > 0) mainCategories.push({ label: "Autres catégories", amount: otherAmount / 100 });

  return <SpendingPieChart categories={mainCategories} currency={currency} total={outgoing} />;
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(ROUTES.CONNEXION);
  const entitlements = await getPlanEntitlements(user.id);
  if (entitlements.plan === "free") redirect("/factures");
  const [ownerId, { data: overview }] = await Promise.all([
    resolveAccountOwnerId(user.id),
    supabase.from("user_preferences").select("overview_preferences").eq("user_id", user.id).maybeSingle(),
  ]);

  const companyRes = await supabase
    .from("companies")
    .select("id")
    .eq("user_id", ownerId)
    .single();
  const companyId = companyRes.data?.id ?? null;
  const now = new Date();
  const referenceDate = formatDateInTimeZone(now, "Africa/Casablanca");
  const preferences = parseOverviewPreferences(overview?.overview_preferences, referenceDate);
  const params = await searchParams;
  const requestedRange = params.periode === "custom" ? parseOverviewRange(params.du, params.au, referenceDate) : null;
  const custom = requestedRange ?? (preferences.period === "custom" ? preferences.range : null);
  const initialPeriod = overviewPeriods.find(option => option.id === params.periode && (option.id !== "custom" || requestedRange))?.id
    ?? preferences.period;
  const dashboardPeriods = getDashboardPeriods(referenceDate, custom);
  const showSummary = preferences.cards.includes("summary");
  const dashboardStart = dashboardPeriods.map(period => period.start).sort()[0];
  const bankSummaryQuery = getTreasuryAccess().then(async access => ({
    canViewReport: access.kind === "allowed",
    reviews: showSummary && access.kind === "allowed"
      ? await loadBankReconciliationBacklog(access, referenceDate) : null,
  }));
  const invoiceEvidenceQuery = companyId
    ? loadDashboardInvoiceEvidence(supabase, { userId: user.id, companyId, scope: "business" }, ownerId, referenceDate)
    : null;
  const revenueInvoicesQuery = companyId ? supabase.rpc("pilot_financial_snapshot", {
    p_company: companyId, p_dossier: null, p_from: dashboardStart, p_until: nextCalendarDay(referenceDate), p_journal: "__summary__",
  }) : Promise.resolve({ data: null, error: null });
  const spendingTransactionsQuery = getPeriodTransactions(supabase, ownerId, dashboardStart, referenceDate);

  const [revenueInvoices, spendingTransactions, pendingRes, prefsRes, bankSummary, invoiceEvidence, tasksRes] = await Promise.all([
    revenueInvoicesQuery,
    spendingTransactionsQuery,
    getCustomerReceivables(),
    supabase.from("user_preferences").select("dashboard_deadlines").eq("user_id", ownerId).maybeSingle(),
    bankSummaryQuery,
    invoiceEvidenceQuery,
    supabase.from("dashboard_tasks").select("id,title,description,due_date,completed_at").eq("user_id", user.id)
      .order("due_date", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false }),
  ]);

  const usageData = companyId ? await getMonthlyUsage(companyId) : null;
  const showUsageWarning = usageData && usageData.used / usageData.limit >= 0.8;

  const revenueViews = !revenueInvoices.error && revenueInvoices.data
    ? buildRevenueViews(revenueInvoices.data as PilotFinancialReport, dashboardPeriods) : null;
  const spendingViews = dashboardPeriods.map(period => (
    <SpendingBreakdown key={period.title} transactions={spendingTransactions} period={period} />
  ));
  const cashViews = dashboardPeriods.map(period => ({
    start: period.start,
    end: period.end,
    daily: period.daily,
    series: spendingTransactions ? summarizeDashboardCashFlow(spendingTransactions, period) : null,
  }));
  const receivables = pendingRes.status === "ok" || pendingRes.status === "empty" ? pendingRes : null;
  const supplier = invoiceEvidence?.supplier;
  const lastUpcomingDueDate = addFinancialDays(referenceDate, 7);
  const upcomingPeriod = { start: referenceDate, end: lastUpcomingDueDate };
  const customerInvoices = receivables?.invoices.map(({ remaining, due_date }) => ({
    remaining, dueDate: due_date, currency: receivables.currency,
  }));
  const overdueCustomers: SummaryInvoiceAmounts | null = receivables
    ? [{ currency: receivables.currency, cents: Number(toCentimes(receivables.overdue)), count: receivables.overdue_count }]
    : null;
  const dueInUpcomingPeriod = (invoices: OpenInvoice[] | undefined) =>
    invoices && invoiceEvidenceForPeriod(invoices, upcomingPeriod, invoice => invoice.dueDate ?? "");
  const upcomingCustomerInvoices = dueInUpcomingPeriod(customerInvoices);
  const upcomingSupplierInvoices = dueInUpcomingPeriod(supplier?.invoices);
  const upcomingAmounts = (invoices: OpenInvoice[] | undefined): SummaryInvoiceAmounts | null =>
    invoices ? summarizeInvoiceBalances(invoices, [], referenceDate).filter(group => group.count > 0)
      .map(({ currency, amount, count }) => ({ currency, cents: amount, count })) : null;
  const upcomingCustomers = upcomingAmounts(upcomingCustomerInvoices);
  const upcomingSuppliers = upcomingAmounts(upcomingSupplierInvoices);
  const upcomingGap = upcomingCustomerInvoices && upcomingSupplierInvoices
    ? findUpcomingPaymentGap(upcomingCustomerInvoices, upcomingSupplierInvoices) : null;
  const invoiceViews = dashboardPeriods.map(period => {
    const invoices = invoiceEvidenceForPeriod(receivables?.invoices ?? [], period, invoice => invoice.issue_date);
    return {
      customerBalances: receivables ? summarizeInvoiceBalances(
        invoices.map(invoice => ({ remaining: invoice.remaining, dueDate: invoice.due_date, currency: receivables.currency })),
        invoiceEvidenceForPeriod(invoiceEvidence?.drafts ?? [], period, item => item.date),
        receivables.as_of,
      ) : null,
      supplierBalances: supplier ? summarizeInvoiceBalances(
        invoiceEvidenceForPeriod(supplier.invoices, period, invoice => invoice.date),
        invoiceEvidenceForPeriod(supplier.queue, period, item => item.date),
        referenceDate,
      ) : null,
    };
  });
  const supplierBalances = supplier
    ? summarizeInvoiceBalances(supplier.invoices, supplier.queue, referenceDate)
    : null;
  const overdueSupplierAmounts = supplierBalances?.filter(group => group.overdueCount > 0)
    .map(({ currency, overdueCount, buckets }) => ({ currency, count: overdueCount, cents: buckets[0].amount })) ?? null;
  const overdueSuppliers = overdueSupplierAmounts?.reduce((sum, group) => sum + group.count, 0);

  const taskGroups: SuggestedTaskGroup[] = [];
  if (receivables?.overdue_count) taskGroups.push({ title: "Ventes", items: [{ id: "overdue-sales", title: `Relancer ${receivables.overdue_count} facture${receivables.overdue_count > 1 ? "s" : ""} en retard`, href: ROUTES.RECOUVREMENT, urgent: true }] });
  if (supplierBalances) {
    const review = supplierBalances.reduce((sum, group) => sum + group.queue.review.count, 0);
    const approval = supplierBalances.reduce((sum, group) => sum + group.queue.approval.count, 0);
    taskGroups.push({ title: "Achats", items: [
      ...(overdueSuppliers ? [{ id: "overdue-purchases", title: `Payer ${overdueSuppliers} facture${overdueSuppliers > 1 ? "s" : ""} en retard`, href: ROUTES.A_PAYER, urgent: true }] : []),
      ...(review ? [{ id: "review-purchases", title: `Vérifier ${review} facture${review > 1 ? "s" : ""}`, href: `${ROUTES.INBOX}?view=pending` }] : []),
      ...(approval ? [{ id: "approve-purchases", title: `Approuver ${approval} facture${approval > 1 ? "s" : ""}`, href: `${ROUTES.INBOX}?view=pending` }] : []),
    ] });
  }
  taskGroups.push({ title: "Échéances", items: mergeDashboardDeadlines(prefsRes.data?.dashboard_deadlines, parseDeadlineDate(referenceDate))
    .filter(item => item.date >= referenceDate).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4)
    .map(item => ({ id: item.id, title: item.title, date: item.date, href: ROUTES.CALENDRIER, urgent: item.date === referenceDate })) });

  return (
    <VStack className="w-full pb-5 [html[data-theme=dark]_&]:[--expense-accent-text:var(--gold2)] [html[data-theme=dark]_&]:[--expense-bar:#9A8877]">
      {SHOW_DASHBOARD_INTRO && <div className="mb-4 grid grid-cols-1 gap-x-2 gap-y-4 xl:grid-cols-3">
        <div dir="ltr" className="grid min-w-0 content-start gap-3 [--assistant-box-bg:var(--color-dashboard-chat-background)] [--assistant-box-radius:var(--radius-button)] [--assistant-box-shadow:var(--shadow-surface)] [--assistant-send-bg:var(--gold)] [--assistant-send-hover:var(--gold2)] xl:col-span-2">
          <header>
            <DashboardGreeting editorial alignStart showSuggestions={false} />
          </header>
          {showUsageWarning && usageData && (
            <div className={`flex items-center justify-between gap-3 border px-4 py-3 text-[12px] ${
              usageData.used >= usageData.limit
                ? "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]"
                : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
            }`}>
              <span>
                {usageData.used >= usageData.limit
                  ? `Limite mensuelle atteinte (${usageData.used}/${usageData.limit} documents). Imports désactivés jusqu'au ${usageData.resetDate}.`
                  : `Vous avez utilisé ${usageData.used}/${usageData.limit} documents ce mois (${usageData.remaining} restant${usageData.remaining > 1 ? "s" : ""}).`}
              </span>
              <SettingsLink href="/parametres?tab=abonnement" className="whitespace-nowrap font-semibold underline underline-offset-4">Voir l&apos;abonnement</SettingsLink>
            </div>
          )}
          <DashboardAssistantBox compact squareSendButton />
          <DashboardQuickActions />
        </div>
        <VStack gap={0} className="min-w-0 xl:pl-4 xl:pt-4">
          <DashboardTasks tasks={tasksRes.error ? null : tasksRes.data as DashboardTask[]} groups={taskGroups} referenceDate={referenceDate} />
        </VStack>
      </div>}

      <DashboardCardSlider
        key={`${initialPeriod}:${custom?.start}:${custom?.end}`}
        initialPeriod={initialPeriod}
        currentRange={custom}
        preferences={preferences}
        today={referenceDate}
        cards={{
          summary: <DashboardSummaryCard
            overdueCustomers={overdueCustomers}
            overdueSuppliers={overdueSupplierAmounts}
            bankReviews={bankSummary.reviews}
            upcomingCustomers={upcomingCustomers}
            upcomingSuppliers={upcomingSuppliers}
            upcomingGap={upcomingGap}
            pendingPurchases={supplierBalances?.map(({ currency, queue }) => ({
              currency, count: queue.review.count + queue.approval.count,
              cents: queue.review.amount + queue.approval.amount,
            })) ?? []}
            hasCustomerWarnings={Boolean(receivables?.warnings.length)}
          />,
          revenue: <DashboardCard title="Facturation nette HT"
            footer={revenueViews && <DashboardPeriodViews views={revenueViews.map(view => (
              <Button key={view.title} href={`${ROUTES.ECRITURES}?diagnostic=1&from=${view.from}&until=${view.until}`}
                label="Voir les pièces et écritures de la période" variant="secondary" size="sm" />
            ))} />}>
            {revenueViews ? <RevenueChart views={revenueViews} />
              : <Text type="supporting" role="status">Montants facturés indisponibles.</Text>}
          </DashboardCard>,
          spending: <DashboardCard title="Dépenses par catégorie"
            footer={<Button href={ROUTES.ANALYSE} variant="secondary" size="sm" label="Voir l’analyse" />}>
            <DashboardPeriodViews views={spendingViews} />
          </DashboardCard>,
          cash: <DashboardCashFlowCard views={cashViews} canViewReport={bankSummary.canViewReport} />,
          receivables: pendingRes.status !== "forbidden" && (
            <InvoiceBalanceCard title="Factures à encaisser" views={invoiceViews.map(view => view.customerBalances)} queueStatuses={["draft"]}
              queueUnavailable={!invoiceEvidence?.drafts}
              status={receivables?.warnings.length ? "Des règlements ou avoirs nécessitent une vérification."
                : "message" in pendingRes ? pendingRes.message : undefined}
              footer={<>
                {invoiceEvidence?.canCreateInvoice && <Button href={ROUTES.FACTURE_NOUVELLE} label="Nouvelle facture" variant="primary" size="sm" />}
                <Button href={ROUTES.FACTURES} label="Toutes les factures" variant="secondary" size="sm" />
                {receivables && <OutstandingInvoices receivables={receivables} periods={dashboardPeriods} />}
              </>} />
          ),
          payables: invoiceEvidence?.canReadPurchases && (
            <InvoiceBalanceCard title="Factures fournisseurs à payer" views={invoiceViews.map(view => view.supplierBalances)} queueStatuses={["review", "approval"]}
              footer={<>
                {invoiceEvidence.canUpload && <Button href={`${ROUTES.INBOX}?view=pending#supplier-invoice-upload`}
                  label="Importer une facture" variant="primary" size="sm" />}
                <Button href={`${ROUTES.INBOX}?view=matched`} label="Factures validées" variant="secondary" size="sm" />
                <Button href={ROUTES.A_PAYER} label="Suivre les paiements" variant="secondary" size="sm" />
              </>} />
          ),
        }}
      />
    </VStack>
  );
}
