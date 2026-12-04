"use client";

import { ChartNoAxesCombined } from "lucide-react";
import type { buildTransactionInsights } from "@/lib/transaction-insights";

type Props = {
  insights: ReturnType<typeof buildTransactionInsights>;
  currency: string;
  periodLabel: string;
};

export default function TransactionInsights({ insights, currency, periodLabel }: Props) {
  const money = (amount: number) => `${amount.toLocaleString("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  return (
    <section aria-label="Analyse de la période" className="rounded-xl border border-black/10 bg-white">
      <div className="flex items-center gap-3 px-4 py-3">
        <ChartNoAxesCombined size={17} aria-hidden="true" className="shrink-0 text-gold" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-[#1A1A2E]">Analyse</span>
          <span className="block text-[11px] text-[#6B7280]">{periodLabel} · {currency} · {insights.count} transaction{insights.count !== 1 ? "s" : ""}</span>
        </span>
      </div>
      <div className="border-t border-black/5 p-4">
        {insights.count === 0 ? (
          <p className="py-4 text-center text-[12px] text-[#6B7280]">Aucune transaction sur cette période pour établir l’analyse.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                { label: "Entrées", amount: insights.incoming, color: "text-emerald-700" },
                { label: "Sorties", amount: insights.outgoing, color: "text-[#1A1A2E]" },
                { label: "Variation de trésorerie", amount: insights.net, color: insights.net < 0 ? "text-red-700" : "text-[#1A1A2E]" },
              ].map(item => (
                <div key={item.label} className="min-w-0 rounded-lg bg-[#F8F9FB] p-3">
                  <div className="text-[11px] text-[#6B7280]">{item.label}</div>
                  <div className={`mt-1 break-words text-[18px] font-semibold tabular-nums ${item.color}`}>{money(item.amount)}</div>
                </div>
              ))}
            </div>
            <div className="mt-5 grid gap-6 md:grid-cols-2">
              <section aria-label="Répartition des sorties">
                <h3 className="mb-3 text-[12px] font-semibold text-[#1A1A2E]">Principales catégories de dépenses</h3>
                {insights.categories.length === 0 ? <p className="text-[11px] text-[#6B7280]">Aucune sortie sur cette période.</p> : (
                  <ul className="space-y-3">
                    {insights.categories.slice(0, 5).map(category => (
                      <li key={category.label}>
                        <div className="mb-1 flex justify-between gap-3 text-[11px]">
                          <span className="text-[#4B5563]">{category.label}</span>
                          <span className="text-right font-medium tabular-nums text-[#1A1A2E]">{money(category.amount)} <span className="font-normal text-[#6B7280]">· {category.share} %</span></span>
                        </div>
                        <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-[#F1F2F4]"><div className="h-full rounded-full bg-gold" style={{ width: `${category.share}%` }} /></div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section aria-label="Suivi du rapprochement">
                <h3 className="mb-3 text-[12px] font-semibold text-[#1A1A2E]">Rapprochement des transactions</h3>
                <dl className="space-y-2.5 text-[11px]">
                  {[
                    ["Entièrement rapprochées", insights.matched],
                    ["Partiellement rapprochées", insights.partial],
                    ["Sans rapprochement", insights.unmatched],
                    ["Vérifiées sans facture", insights.verifiedWithoutInvoice],
                  ].map(([label, count]) => <div key={label} className="flex justify-between gap-3"><dt className="text-[#6B7280]">{label}</dt><dd className="font-semibold tabular-nums text-[#1A1A2E]">{count}</dd></div>)}
                </dl>
                <p className="mt-3 border-t border-black/5 pt-3 text-[11px] text-[#6B7280]">{insights.uncategorized} transaction{insights.uncategorized !== 1 ? "s" : ""} à catégoriser.</p>
              </section>
            </div>
            <p className="mt-4 text-[10px] leading-relaxed text-[#8A909B]">Calculé sur la période et la devise sélectionnées. {insights.transfers > 0 ? `${insights.transfers} transfert(s) interne(s) exclu(s) des montants. ` : ""}La variation de trésorerie ne représente pas le bénéfice.</p>
          </>
        )}
      </div>
    </section>
  );
}
