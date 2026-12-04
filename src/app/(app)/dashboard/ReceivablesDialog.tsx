"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { ChevronRight, X } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { invoiceEvidenceForPeriod } from "@/lib/dashboard-invoice-balances";
import { formatCurrency } from "@/lib/utils";
import { useDashboardPeriodIndex } from "./DashboardCardSlider";
import type { OverviewRange } from "./overview-preferences";

const filters = ["overdue", "dueSoon"] as const;
type Filter = (typeof filters)[number];
const labels = {
  all: { title: "Factures à encaisser", empty: "Aucune facture à encaisser." },
  overdue: { label: "En retard", title: "Factures en retard", empty: "Aucune facture en retard." },
  dueSoon: {
    label: "À échéance dans les 7 jours",
    title: "Factures à échéance dans les 7 jours",
    empty: "Aucune facture à échéance dans les 7 jours.",
  },
};

export default function ReceivablesDialog({ rows, periods, showSummaries = true }: {
  showSummaries?: boolean;
  rows: { filter: Filter | null; content: ReactNode; issueDate: string; cents: number }[];
  periods: OverviewRange[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [activeFilter, setActiveFilter] = useState<Filter | "all">("all");
  const period = periods[useDashboardPeriodIndex()];
  const periodRows = period ? invoiceEvidenceForPeriod(rows, period, row => row.issueDate) : [];
  const visibleRows = activeFilter === "all" ? periodRows : periodRows.filter(row => row.filter === activeFilter);

  function open(filter: Filter | "all") {
    setActiveFilter(filter);
    dialog.current?.showModal();
  }

  return (
    <>
      {showSummaries && <div className="mb-3 divide-y divide-black/[0.08] border-y border-black/[0.08]">
        {filters.map(filter => {
          const matching = periodRows.filter(row => row.filter === filter);
          const count = matching.length;
          const amount = formatCurrency(matching.reduce((sum, row) => sum + row.cents, 0) / 100);
          return (
            <button
              key={filter}
              type="button"
              aria-haspopup="dialog"
              onClick={() => open(filter)}
              className="flex min-h-9 w-full flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-1 py-1.5 text-left text-xs hover:bg-black/[0.03]"
            >
              <span className={filter === "overdue" && count > 0 ? "font-medium text-[#B42318]" : "font-medium text-[#262626]"}>
                {labels[filter].label}
              </span>
              <span className="flex items-center gap-1 whitespace-nowrap">
                <span>{count} facture{count !== 1 ? "s" : ""} · <span className="font-semibold tabular-nums text-[#262626]">{amount}</span></span>
                <ChevronRight size={13} aria-hidden="true" />
              </span>
            </button>
          );
        })}
      </div>}
      <Button
        label={`Consulter les factures (${periodRows.length})`}
        variant="secondary"
        size="sm"
        aria-haspopup="dialog"
        onClick={() => open("all")}
      />
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClick={event => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
        className="m-auto w-[calc(100%_-_2rem)] max-w-3xl overflow-hidden rounded-xl border border-black/10 bg-white p-0 text-[#262626] shadow-xl backdrop:bg-black/40"
      >
        <div className="flex max-h-[85dvh] flex-col">
          <header className="flex shrink-0 items-center justify-between gap-4 border-b border-black/10 px-4 py-3">
            <h2 id={titleId} className="text-base font-semibold">{labels[activeFilter].title} ({visibleRows.length})</h2>
            <button
              type="button"
              aria-label="Fermer"
              onClick={() => dialog.current?.close()}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-md hover:bg-black/5"
            >
              <X size={17} aria-hidden="true" />
            </button>
          </header>
          <div className="min-h-0 overflow-auto px-4 pb-3">
            {visibleRows.length === 0 ? (
              <p className="py-5 text-sm text-[#666662]">{labels[activeFilter].empty}</p>
            ) : (
              <table className="w-full text-left text-xs leading-5">
                <caption className="sr-only">Factures avec un solde restant dû</caption>
                <thead className="sticky top-0 bg-white text-[#666662]">
                  <tr>
                    <th scope="col" className="py-2 pr-4 font-medium">Facture</th>
                    <th scope="col" className="py-2 pr-4 font-medium">Échéance</th>
                    <th scope="col" className="whitespace-nowrap py-2 pr-4 text-right font-medium">Reste dû</th>
                    <th scope="col" className="py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>{visibleRows.map(row => row.content)}</tbody>
              </table>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
