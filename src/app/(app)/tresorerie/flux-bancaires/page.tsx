import { ChartNoAxesCombined } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import PageHeader from "@/components/PageHeader";
import { bankExpenseCategory, isRecognizedInternalTransfer } from "@/lib/bank-workspace";
import { formatDateInTimeZone } from "@/lib/dashboard-deadlines";
import { addFinancialDays } from "@/lib/finance/period";
import { readFinancePeriod } from "@/lib/finance/report.server";
import type { createClient } from "@/lib/supabase/server";
import { requireTreasuryAccess } from "@/lib/treasury-access.server";
import CashFlowOverview from "../CashFlowOverview";
import TransactionsLink from "../TransactionsLink";

async function loadCashFlows(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ownerId: string,
  through: string,
  start?: string,
) {
  type MonthlyCashFlow = { month: string; incoming: number; outgoing: number; expenses: Map<string, number> };
  const flows = new Map<string, Map<string, MonthlyCashFlow>>();
  const pageSize = 500;

  for (let offset = 0; ; offset += pageSize) {
    let query = supabase.from("transactions")
      .select("date,type,amount,category,currency")
      .eq("user_id", ownerId).is("dossier_id", null)
      .lte("date", through)
      .in("type", ["income", "expense"]);
    if (start) query = query.gte("date", start);
    const { data, error } = await query.order("id").range(offset, offset + pageSize - 1);

    if (error || !data) return null;

    for (const transaction of data) {
      if (isRecognizedInternalTransfer(transaction)) continue;
      const cents = Math.round(Math.abs(Number(transaction.amount)) * 100);
      if (!Number.isFinite(cents) || cents === 0) continue;

      const currency = transaction.currency?.trim().toUpperCase() || "MAD";
      const month = transaction.date.slice(0, 7);
      const byMonth = flows.get(currency) ?? new Map<string, MonthlyCashFlow>();
      const totals = byMonth.get(month) ?? { month, incoming: 0, outgoing: 0, expenses: new Map<string, number>() };
      if (transaction.type === "income") totals.incoming += cents;
      else {
        totals.outgoing += cents;
        const category = bankExpenseCategory(transaction);
        totals.expenses.set(category, (totals.expenses.get(category) ?? 0) + cents);
      }
      byMonth.set(month, totals);
      flows.set(currency, byMonth);
    }

    if (data.length < pageSize) break;
  }

  return [...flows].sort(([a], [b]) => a.localeCompare(b)).map(([currency, byMonth]) => ({
    currency,
    months: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month))
      .map(({ expenses, ...month }) => ({ ...month, expenses: [...expenses] })),
  }));
}

export default async function RecordedCashFlowsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase, ownerId } = await requireTreasuryAccess();
  const today = formatDateInTimeZone(new Date(), "Africa/Casablanca");
  const { from, until, currency } = await searchParams;
  const hasRange = from !== undefined || until !== undefined;
  const interval = hasRange ? readFinancePeriod(from, until) : null;
  const validRange = interval && interval.until <= addFinancialDays(today, 1) ? interval : null;
  const through = validRange ? addFinancialDays(validRange.until, -1) : today;
  const cashFlows = !hasRange || validRange ? await loadCashFlows(supabase, ownerId, through, validRange?.from) : null;

  return (
    <>
      <PageHeader title="Flux bancaires enregistrés" icon={<ChartNoAxesCombined size={18} aria-hidden="true" />}
        action={<TransactionsLink />} />
      {hasRange && !validRange ? (
        <Banner status="error" title="La période des flux bancaires est invalide." />
      ) : cashFlows === null ? (
        <Banner status="error" title="Impossible de charger les flux de trésorerie"
          description="Actualisez la page pour réessayer." />
      ) : (
        <CashFlowOverview cashFlows={cashFlows} through={through} start={validRange?.from}
          initialCurrency={typeof currency === "string" ? currency : undefined} />
      )}
    </>
  );
}
