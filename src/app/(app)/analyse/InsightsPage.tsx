"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChartNoAxesCombined } from "lucide-react";
import { useAccountOwnerId } from "@/hooks/useAccountOwner";
import { useWorkspaceState } from "@/hooks/useWorkspaceState";
import { createClient } from "@/lib/supabase/client";
import { buildTransactionInsights } from "@/lib/transaction-insights";
import type { Transaction } from "@/types";
import PageHeader from "@/components/PageHeader";
import { VStack } from "@astryxdesign/core/VStack";
import TransactionInsights from "../transactions/TransactionInsights";

export default function InsightsPage({ dossierId: propDossierId }: { dossierId?: string } = {}) {
  const ownerId = useAccountOwnerId();
  const searchParams = useSearchParams();
  const dossierId = propDossierId ?? searchParams.get("dossier_id");
  const requestedMonth = searchParams.get("month") ?? "all";
  const requestedYear = searchParams.get("year") ?? "all";
  const [month, setMonth] = useWorkspaceState("insights.month", /^(0[1-9]|1[0-2])$/.test(requestedMonth) ? requestedMonth : "all");
  const [year, setYear] = useWorkspaceState("insights.year", /^\d{4}$/.test(requestedYear) ? requestedYear : "all");
  const [currency, setCurrency] = useWorkspaceState("insights.currency", searchParams.get("currency") ?? "MAD");
  const [state, setState] = useState<{ scope: string; transactions: Transaction[]; allocations: Record<string, { total: number }>; error: string | null } | null>(null);
  const scope = `${ownerId}:${dossierId ?? "company"}`;
  const loaded = state?.scope === scope ? state : null;

  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    async function load() {
      try {
        const supabase = createClient();
        const transactions: Transaction[] = [];
        for (let offset = 0; ; offset += 500) {
          const query = supabase.from("transactions").select("*");
          const scopedQuery = dossierId ? query.eq("dossier_id", dossierId) : query.eq("user_id", ownerId).is("dossier_id", null);
          const { data, error } = await scopedQuery.order("id").range(offset, offset + 499);
          if (error) throw error;
          transactions.push(...(data ?? []) as Transaction[]);
          if (!active) return;
          if (!data || data.length < 500) break;
        }
        const allocations: Record<string, { total: number }> = {};
        // Bound each request so large workspaces do not exceed URL limits.
        for (let offset = 0; offset < transactions.length; offset += 100) {
          const { data: payments, error: allocationError } = await supabase.from("invoice_payments")
            .select("transaction_id,montant").eq("allocation_status", "confirmed")
            .in("transaction_id", transactions.slice(offset, offset + 100).map(transaction => transaction.id));
          if (allocationError) throw allocationError;
          for (const payment of payments ?? []) {
            if (!payment.transaction_id) continue;
            allocations[payment.transaction_id] = { total: (allocations[payment.transaction_id]?.total ?? 0) + Number(payment.montant ?? 0) };
          }
        }
        if (active) setState({ scope, transactions, allocations, error: null });
      } catch {
        if (active) setState({ scope, transactions: [], allocations: {}, error: "L’analyse n’a pas pu être chargée. Réessayez en actualisant la page." });
      }
    }
    load();
    return () => { active = false; };
  }, [ownerId, dossierId, scope]);

  const transactions = loaded?.transactions ?? [];
  const months = Array.from({ length: 12 }, (_, index) => ({ value: String(index + 1).padStart(2, "0"), label: new Date(2000, index, 1, 12).toLocaleDateString("fr-MA", { month: "long" }) }));
  const years = [...new Set([String(new Date().getFullYear()), ...transactions.map(transaction => transaction.date.slice(0, 4)), ...(year !== "all" ? [year] : [])])].sort().reverse();
  const currencies = [...new Set(transactions.map(transaction => transaction.currency || "MAD"))].sort();
  const activeCurrency = currencies.includes(currency) ? currency : currencies[0] ?? currency;
  const insights = buildTransactionInsights(transactions.filter(transaction =>
    (month === "all" || transaction.date.slice(5, 7) === month) && (year === "all" || transaction.date.slice(0, 4) === year),
  ), activeCurrency, loaded?.allocations ?? {});
  const periodLabel = `${month === "all" ? "Tous les mois" : months.find(item => item.value === month)?.label} · ${year === "all" ? "Toutes les années" : year}`;
  const selectClass = "h-10 rounded-lg border border-[#D7DADF] bg-white px-3 text-[12px] text-[#374151] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold";

  return (
    <VStack gap={0}>
      <PageHeader title="Analyse" subtitle="Analysez votre trésorerie et le rapprochement de vos transactions." icon={<ChartNoAxesCombined size={20} />} />
      <div className="mb-5 flex flex-wrap gap-2">
        <label><span className="sr-only">Mois de l’analyse</span><select className={selectClass} value={month} onChange={event => setMonth(event.target.value)}><option value="all">Tous les mois</option>{months.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label><span className="sr-only">Année de l’analyse</span><select className={selectClass} value={year} onChange={event => setYear(event.target.value)}><option value="all">Toutes les années</option>{years.map(value => <option key={value}>{value}</option>)}</select></label>
        {currencies.length > 1 && <label><span className="sr-only">Devise de l’analyse</span><select className={selectClass} value={activeCurrency} onChange={event => setCurrency(event.target.value)}>{currencies.map(value => <option key={value}>{value}</option>)}</select></label>}
      </div>
      {!loaded ? <p role="status" className="py-12 text-center text-[12px] text-[#6B7280]">Chargement de l’analyse…</p> : loaded.error ? <p role="alert" className="rounded-lg bg-red-50 p-4 text-[12px] text-red-700">{loaded.error}</p> : <TransactionInsights insights={insights} currency={activeCurrency} periodLabel={periodLabel} />}
    </VStack>
  );
}
