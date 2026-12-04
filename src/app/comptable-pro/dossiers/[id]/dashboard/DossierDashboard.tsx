"use client";

import DocumentStatusBadge from "@/components/DocumentStatusBadge";

import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import RevenueExpenseChart, { type FinanceChartPoint } from "@/app/(app)/dashboard/RevenueExpenseChart";
import DashboardNews from "@/app/(app)/dashboard/DashboardNews";
import DashboardGreeting from "@/app/(app)/dashboard/DashboardGreeting";

function fmt(n: number) {
  return n.toLocaleString("fr-MA") + " MAD";
}


function SectionLabel({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex h-[18px] items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <div className="h-4 w-[3px] flex-shrink-0 rounded-full bg-gold" />
        <span className="text-[11px] font-semibold uppercase tracking-[1px] text-[#6B7280]">{children}</span>
      </div>
      {action}
    </div>
  );
}

interface Props {
  receivables: import("@/lib/customer-receivables").CustomerReceivablesResult;
  dossier: {
    id: string;
    raison_sociale: string;
    regime_tva?: string | null;
    solde_banque_initial: number;
    solde_caisse_initial: number;
    dettes_fournisseurs_initiales: number;
    creances_clients_initiales?: number | null;
  };
  invoices: Array<{
    id: string;
    invoice_number: string;
    issue_date: string;
    due_date?: string | null;
    montant_recu?: number | string | null;
    subtotal?: number | string | null;
    tax_amount?: number | string | null;
    total: number;
    status: string;
    clients?: { name: string } | null;
  }>;
  transactions: Array<{
    id: string;
    date: string;
    description: string;
    amount: number;
    type: string;
    category: string | null;
  }>;
  chartData: FinanceChartPoint[];
  periodLabel: string;
  revenue: { billed: number; revenue: number; drift: number; documents: number; ledgerRows: number; foreignDocuments: number; asOf: string } | null;
  referenceDate: string;
  firstName: string;
  isClientPortal?: boolean;
}

export default function DossierDashboard({ dossier, invoices, receivables: receivablesResult, transactions, chartData, periodLabel, referenceDate, firstName, revenue }: Props) {
  const base = `/comptable-pro/dossiers/${dossier.id}`;
  const expenseTx = transactions.filter(t => t.type === "expense" || Number(t.amount) < 0);

  const receivables = receivablesResult.status === "ok" || receivablesResult.status === "empty" ? receivablesResult : null;
  const pendingInvs = receivables?.invoices.filter(invoice => invoice.remaining > 0) ?? [];
  const pendingTotal = receivables?.outstanding ?? 0;
  const totalAEncaisser = receivables?.outstanding ?? 0;
  const overdueCount = receivables?.overdue_count ?? 0;

  const charges = expenseTx.reduce((s, t) => s + Math.abs(Number(t.amount ?? 0)), 0);
  const txNet = transactions.reduce((s, t) => s + (t.type === "income" ? Number(t.amount) : -Math.abs(Number(t.amount))), 0);
  const tresorerie = txNet + Number(dossier.solde_banque_initial ?? 0) + Number(dossier.solde_caisse_initial ?? 0);
  const fournisseursAPayer = charges + Number(dossier.dettes_fournisseurs_initiales ?? 0);
  const regimeTva = (dossier.regime_tva ?? "mensuel").toLowerCase();

  return (
    <div>
      <DashboardGreeting firstName={firstName} />

      {/* Actions rapides + Prochaines échéances side by side */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-7 mb-8">
        <div className="flex flex-col">
          <SectionLabel>Actions rapides</SectionLabel>
          <div className="grid flex-1 grid-cols-1 grid-rows-4 gap-2.5 sm:grid-cols-2 sm:grid-rows-2">
            <Link data-permission="invoice:create" href={`${base}/factures/nouvelle`} className="qa-card">
              <span className="flex-shrink-0 text-[18px] leading-none" aria-hidden="true">🧾</span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold leading-tight text-[#1A1A2E]">Créer une facture</div>
                <div className="text-[11px] leading-snug text-[#6B7280]">ICE, TVA et WhatsApp intégrés</div>
              </div>
              <ArrowUpRight size={13} className="flex-shrink-0 text-[#0C1526]" />
            </Link>
            <Link data-permission="accounting:create" href={`${base}/transactions?action=expense`} className="qa-card">
              <span className="flex-shrink-0 text-[18px] leading-none" aria-hidden="true">💸</span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold leading-tight text-[#1A1A2E]">Ajouter un mouvement</div>
                <div className="text-[11px] leading-snug text-[#6B7280]">Saisie bancaire manuelle</div>
              </div>
              <ArrowUpRight size={13} className="flex-shrink-0 text-[#0C1526]" />
            </Link>
            <Link href={`${base}/factures`} className="qa-card">
              <span className="flex-shrink-0 text-[18px] leading-none" aria-hidden="true">📄</span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold leading-tight text-[#1A1A2E]">Voir les factures</div>
                <div className="text-[11px] leading-snug text-[#6B7280]">
                  {!receivables ? "Soldes indisponibles" : pendingInvs.length > 0 ? `${pendingInvs.length} en attente de paiement` : "Toutes à jour"}
                </div>
              </div>
              <ArrowUpRight size={13} className="flex-shrink-0 text-[#0C1526]" />
            </Link>
            <Link href={`${base}/archive`} className="qa-card">
              <span className="flex-shrink-0 text-[18px] leading-none" aria-hidden="true">🗂️</span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold leading-tight text-[#1A1A2E]">Gérer l&apos;archive</div>
                <div className="text-[11px] leading-snug text-[#6B7280]">Consulter et classer les documents</div>
              </div>
              <ArrowUpRight size={13} className="flex-shrink-0 text-[#0C1526]" />
            </Link>
          </div>
        </div>
        <div className="flex flex-col">
          <SectionLabel action={(
            <Link href={`${base}/recouvrement`} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#525866] transition-colors hover:text-[#1A1A2E]">
              <span className="underline underline-offset-4">Voir tout</span> <ArrowRight size={12} />
            </Link>
          )}>Prochaines échéances</SectionLabel>
          <DashboardNews deadlines={null} referenceDate={referenceDate} tvaRegime={dossier.regime_tva} tvaAssujetti={true} />
        </div>
      </div>

      {/* Overview + financial report */}
      <div className="mb-8 grid grid-cols-1 gap-7 md:grid-cols-2">
        <div>
          <SectionLabel>Vue d&apos;ensemble</SectionLabel>
          <div className="grid grid-cols-1 grid-rows-4 gap-2.5 sm:h-[210px] sm:grid-cols-2 sm:grid-rows-2">
          <div className="kpi flex min-w-0 flex-col justify-center" style={{ padding: "10px 14px" }}>
            <div className="kpi-label">Facturation nette HT</div>
            <div className="kpi-value">{revenue ? fmt(revenue.billed) : "—"}</div>
            <div className="truncate text-[11px] text-[#6B7280]" title={periodLabel}>{periodLabel}</div>
            {revenue && (
              <p className="text-muted-foreground">
                Chiffre d’affaires comptable : {fmt(revenue.revenue)} · écart : {fmt(revenue.drift)}.
                {" "}{revenue.documents} document(s) · {revenue.ledgerRows} écriture(s) · arrêté au {new Intl.DateTimeFormat("fr-MA", {
                  dateStyle: "short", timeStyle: "short", timeZone: "Africa/Casablanca",
                }).format(new Date(revenue.asOf))}
              </p>
            )}
          </div>
          <div className="kpi flex min-w-0 flex-col justify-center" style={{ padding: "10px 14px" }}>
            <div className="kpi-label">Factures en attente</div>
            <div className="kpi-value">{receivables ? pendingInvs.length : "—"}</div>
            <div className="text-[11px] text-[#6B7280]">
              {!receivables ? "Soldes indisponibles" : pendingInvs.length > 0 ? fmt(pendingTotal) : "Aucune en attente"}
            </div>
          </div>
            <div className="kpi flex min-w-0 flex-col justify-center" style={{ padding: "10px 14px" }}>
              <div className="kpi-label">Trésorerie</div>
              <div className="kpi-value">{fmt(tresorerie)}</div>
              <div className="text-[11px] text-[#6B7280]">{transactions.length} transaction{transactions.length > 1 ? "s" : ""}</div>
            </div>
          <div className="kpi flex min-w-0 flex-col justify-center" style={{ padding: "10px 14px" }}>
            <div className="kpi-label">Fournisseurs à payer</div>
            <div className="kpi-value">{fmt(fournisseursAPayer)}</div>
            <div className="text-[11px] text-[#6B7280]">
              Régime {regimeTva}
            </div>
          </div>
          </div>
        </div>
        <div>
          <SectionLabel action={(
            <Link href={`${base}/transactions`} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#525866] transition-colors hover:text-[#1A1A2E]">
              <span className="underline underline-offset-4">Voir tout</span> <ArrowRight size={12} />
            </Link>
          )}>Entrées et sorties bancaires</SectionLabel>
          <RevenueExpenseChart data={chartData} periodLabel={periodLabel} incomingLabel="Entrées" outgoingLabel="Sorties" />
        </div>
      </div>

      {/* Suivi des échéances widget */}
      <div className="mb-8">
        <SectionLabel>Suivi des échéances</SectionLabel>
        <div className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl p-4 flex items-center gap-6 flex-wrap" style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
          <div className="flex-1 min-w-[160px]">
            <div className="text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.5px] mb-1">À encaisser</div>
            <div className="text-[18px] font-bold text-[#1A1A2E]">{receivables ? fmt(totalAEncaisser) : "Indisponible"}</div>
            {!receivables ? <p role="status" className="mt-1 text-[11px] text-[#6B7280]">{"message" in receivablesResult ? receivablesResult.message : "Solde indisponible."}</p> : overdueCount > 0 ? (
              <div className="text-[11px] text-[#DC2626] mt-0.5 font-semibold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626] inline-block animate-pulse" />
                {overdueCount} facture{overdueCount > 1 ? "s" : ""} en retard
              </div>
            ) : (
              <div className="text-[11px] text-[#059669] mt-0.5">Aucun retard</div>
            )}
            {receivables && <p className="mt-1 text-[11px] text-[#6B7280]">Solde actuel après règlements et avoirs liés, toutes dates d’émission.</p>}
            {receivables?.warnings.length ? <p className="mt-1 text-[11px] text-amber-800">Des avoirs ou règlements sont à vérifier dans le suivi.</p> : null}
          </div>
          <div className="w-px h-10 bg-[rgba(0,0,0,0.08)] hidden md:block" />
          <div className="flex-1 min-w-[160px]">
            <div className="text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.5px] mb-1">Fournisseurs — À payer</div>
            <div className="text-[18px] font-bold text-[#1A1A2E]">{fmt(fournisseursAPayer)}</div>
            <div className="text-[11px] text-[#6B7280] mt-0.5">{expenseTx.length} dépense{expenseTx.length > 1 ? "s" : ""}</div>
          </div>
          <Link href={`${base}/transactions`} className="btn btn-gold flex-shrink-0 flex items-center gap-1.5">
            Voir la banque <ArrowRight size={12} />
          </Link>
        </div>
      </div>

      {/* Two-column tables */}
      <div>
        <SectionLabel>Factures récentes</SectionLabel>
        <div className="grid grid-cols-1 md:grid-cols-[1.6fr_1fr] gap-3">
          {/* Invoices */}
          <div className="tbl">
            <div className="tbl-header">
              <span className="tbl-title">Factures récentes</span>
              <Link href={`${base}/factures`} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#525866] transition-colors hover:text-[#1A1A2E]">
                <span className="underline underline-offset-4">Voir tout</span> <ArrowRight size={12} />
              </Link>
            </div>
            <table>
              <thead>
                <tr>
                  <th>N°</th>
                  <th>Client</th>
                  <th>TTC</th>
                  <th>Statut</th>
                </tr>
              </thead>
              <tbody>
                {invoices.length === 0 && (
                  <tr><td colSpan={4} className="text-center py-6 text-[#6B7280] text-[12px]">Aucune facture</td></tr>
                )}
                {invoices.slice(0, 5).map((inv) => (
                  <tr key={inv.id}>
                    <td className="font-medium text-[#6B7280] text-[11.5px]">{inv.invoice_number}</td>
                    <td>{inv.clients?.name ?? "—"}</td>
                    <td className="font-semibold">{fmt(Number(inv.total))}</td>
                    <td>
                      <DocumentStatusBadge status={inv.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mouvements bancaires */}
          <div className="tbl">
            <div className="tbl-header">
              <span className="tbl-title">Mouvements bancaires</span>
              <Link href={`${base}/transactions`} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#525866] transition-colors hover:text-[#1A1A2E]">
                <span className="underline underline-offset-4">Voir tout</span> <ArrowRight size={12} />
              </Link>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Description</th>
                  <th>Date</th>
                  <th>Montant</th>
                </tr>
              </thead>
              <tbody>
                {transactions.length === 0 && (
                  <tr><td colSpan={3} className="text-center py-6 text-[#6B7280] text-[12px]">Aucun mouvement bancaire</td></tr>
                )}
                {transactions.slice(0, 6).map((tx) => (
                  <tr key={tx.id}>
                    <td className="max-w-[120px] truncate">{tx.description}</td>
                    <td className="text-[11px] text-[#6B7280] whitespace-nowrap w-[1%]">
                      {new Date(tx.date).toLocaleDateString("fr-MA", { day: "numeric", month: "short" })}
                    </td>
                    <td className={`font-semibold whitespace-nowrap w-[1%] ${tx.type === "income" ? "text-[#059669]" : "text-[#DC2626]"}`}>
                      {tx.type === "income" ? "+" : "-"}{fmt(Math.abs(Number(tx.amount)))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
