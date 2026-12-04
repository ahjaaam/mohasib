"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ExternalLink, Link2, Loader2, Search, X } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import type { Transaction } from "@/types";
import { paymentRequestIdFor } from "@/lib/invoice-payment-client";

type Candidate = {
  document_type: "client_invoice" | "supplier_document";
  document_id: string;
  label: string;
  counterparty: string;
  document_date: string;
  total: number;
  paid: number;
  remaining: number;
  score: number;
  evidence: string[];
};

type ExistingAllocation = {
  id: string;
  amount: number;
  document_type: "client_invoice" | "supplier_document";
  document_id: string;
  label: string;
};

type AllocationData = {
  transaction: {
    id: string;
    type: "income" | "expense";
    amount: number;
    date: string;
    description: string;
  };
  allocated_total: number;
  remaining: number;
  allocations: ExistingAllocation[];
  candidates: Candidate[];
  suggested_document_id: string | null;
  existing_payments?: { id: string; amount: number; reference: string | null; invoice_number: string }[];
};

function mad(value: number) {
  return `${value.toLocaleString("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD`;
}

function dateLabel(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString("fr-MA") : "—";
}

export default function AllocateTransactionModal({
  transaction,
  dossierId,
  startWithSearch = false,
  onClose,
  onSaved,
}: {
  transaction: Transaction;
  dossierId?: string | null;
  startWithSearch?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [data, setData] = useState<AllocationData | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAllCandidates, setShowAllCandidates] = useState(false);
  const [search, setSearch] = useState("");
  const panelRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef(onClose);

  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const returnTarget = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    searchRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { closeRef.current(); return; }
      const panel = panelRef.current;
      if (event.key !== "Tab" || !panel) return;
      const controls = Array.from(panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex="0"]',
      ));
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
        event.preventDefault(); first?.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (returnTarget?.isConnected) returnTarget.focus();
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setData(null);
    setAmounts({});
    setSearch("");
    async function load() {
      try {
        const response = await fetch(
          `/api/payment-allocations?transaction_id=${encodeURIComponent(transaction.id)}&include_existing_payments=1`,
        );
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Impossible de charger les documents.");
        if (!active) return;
        const allocationData = payload as AllocationData;
        setData(allocationData);
        setAmounts({});
        setShowAllCandidates(startWithSearch || !allocationData.suggested_document_id);
      } catch (reason: any) {
        if (active) setError(reason.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [transaction.id, startWithSearch]);

  const selected = useMemo(() => {
    if (!data) return [];
    return data.candidates
      .map(candidate => ({
        ...candidate,
        amount: Number(amounts[candidate.document_id] ?? 0),
      }))
      .filter(candidate => candidate.amount > 0);
  }, [amounts, data]);

  const cents = (amount: number) => Math.round(amount * 100);
  const totalCents = selected.reduce((sum, item) => sum + cents(item.amount), 0);
  const remainingCents = cents(data?.remaining ?? 0);
  const selectedTotal = totalCents / 100;
  const afterAllocation = Math.max(remainingCents - totalCents, 0) / 100;
  const invalid = selected.some(item => cents(item.amount) > cents(item.remaining))
    || totalCents > remainingCents;
  const suggestedCandidate = data?.candidates.find(
    candidate => candidate.document_id === data.suggested_document_id,
  ) ?? null;
  const searchQuery = search.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr");
  const showingSuggestion = Boolean(suggestedCandidate && !showAllCandidates && !searchQuery);
  const visibleCandidates = data
    ? searchQuery
      ? data.candidates.filter(candidate => {
        const text = [candidate.label, candidate.counterparty, candidate.document_date,
          dateLabel(candidate.document_date), candidate.total, candidate.remaining,
          mad(candidate.total), mad(candidate.remaining)]
          .join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr");
        return searchQuery.split(/\s+/).every(term => text.includes(term));
      })
      : showingSuggestion && suggestedCandidate ? [suggestedCandidate] : data.candidates
    : [];

  function toggle(candidate: Candidate) {
    setAmounts(current => {
      if (Number(current[candidate.document_id] ?? 0) > 0) {
        const next = { ...current };
        delete next[candidate.document_id];
        return next;
      }
      const alreadySelected = Object.entries(current)
        .filter(([id]) => id !== candidate.document_id)
        .reduce((sum, [, value]) => sum + Number(value || 0), 0);
      const available = Math.max((data?.remaining ?? 0) - alreadySelected, 0);
      return {
        ...current,
        [candidate.document_id]: Math.min(candidate.remaining, available).toFixed(2),
      };
    });
  }

  function dismissSuggestion() {
    if (data?.suggested_document_id) {
      setAmounts(current => {
        const next = { ...current };
        delete next[data.suggested_document_id!];
        return next;
      });
    }
    setShowAllCandidates(true);
  }

  const allocationAttempt = useRef<{ payload: string; id: string } | null>(null);

  async function save(existingPaymentId?: string) {
    if (!data || saving || (!existingPaymentId && (selected.length === 0 || invalid))) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/payment-allocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(existingPaymentId ? {
          transaction_id: transaction.id,
          existing_payment_id: existingPaymentId,
        } : {
          transaction_id: transaction.id,
          request_id: paymentRequestIdFor(allocationAttempt, [transaction.id, JSON.stringify(selected)]),
          allocations: selected.map(item => ({
            document_type: item.document_type,
            document_id: item.document_id,
            amount: item.amount,
          })),
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Impossible de confirmer l’affectation.");
      onSaved();
      onClose();
    } catch (reason: any) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/30"
      onMouseDown={event => event.target === event.currentTarget && onClose()}
    >
      <aside ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="allocation-panel-title" className="absolute inset-y-0 right-0 flex w-full max-w-xl flex-col bg-white shadow-2xl">
        <div className="flex shrink-0 items-start justify-between border-b border-black/5 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <Link2 size={17} className="text-gold" />
              <h2 id="allocation-panel-title" className="text-[16px] font-bold text-[#1A1A2E]">Rapprocher le mouvement</h2>
            </div>
            <p className="mt-1 text-[11.5px] text-[#6B7280]">
              {dateLabel(transaction.date)} · {transaction.description}
            </p>
          </div>
          <button type="button" aria-label="Fermer le rapprochement" onClick={onClose} className="shrink-0 rounded-lg p-1.5 text-[#9CA3AF] hover:bg-black/5 hover:text-[#1A1A2E]">
            <X size={17} />
          </button>
        </div>

        <div className="grid shrink-0 grid-cols-3 gap-px border-b border-black/5 bg-black/5">
          <div className="min-w-0 break-words bg-white px-3 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#9CA3AF]">Mouvement bancaire</div>
            <div className="mt-1 text-[14px] font-bold text-[#1A1A2E]">{mad(Math.abs(Number(transaction.amount)))}</div>
          </div>
          <div className="min-w-0 break-words bg-white px-3 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#9CA3AF]">Déjà affecté</div>
            <div className="mt-1 text-[14px] font-bold text-[#6B7280]">{mad(data?.allocated_total ?? 0)}</div>
          </div>
          <div className="min-w-0 break-words bg-white px-3 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#9CA3AF]">Reste à affecter</div>
            <div className="mt-1 text-[14px] font-bold text-gold">{mad(afterAllocation)}</div>
          </div>
        </div>

        <div className="shrink-0 border-b border-black/5 px-5 py-3">
          <div className="relative">
            <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9CA3AF]" />
            <input ref={searchRef} type="search" autoComplete="off" aria-label="Rechercher une facture ou un document" placeholder="Facture, client, fournisseur, montant…" value={search} onChange={event => setSearch(event.target.value)} className="h-10 w-full rounded-lg border border-black/10 bg-[#F8F9FB] pl-9 pr-9 text-[12px] text-[#1A1A2E] focus:border-gold focus:bg-white focus:outline-none focus:ring-2 focus:ring-gold/20" />
            {search && <button type="button" aria-label="Effacer la recherche" onClick={() => { setSearch(""); searchRef.current?.focus(); }} className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-2 text-[#6B7280] hover:bg-black/5"><X size={13} /></button>}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-16 text-[12px] text-[#6B7280]">
              <Loader2 size={16} className="animate-spin" /> Recherche des documents…
            </div>
          )}

          {!loading && data?.allocations.length ? (
            <section className="mb-5">
              <h3 className="mb-2 text-[10.5px] font-semibold uppercase tracking-wide text-[#6B7280]">
                Affectations confirmées
              </h3>
              <div className="divide-y divide-black/5 rounded-xl border border-emerald-100 bg-emerald-50/40">
                {data.allocations.map(allocation => (
                  <div key={allocation.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2 text-[12px] font-medium text-[#1A1A2E]">
                      <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />
                      <Link
                        href={allocation.document_type === "client_invoice"
                          ? dossierId
                            ? `/comptable-pro/dossiers/${dossierId}/factures/${allocation.document_id}`
                            : `/factures/${allocation.document_id}`
                          : dossierId
                            ? `/comptable-pro/dossiers/${dossierId}/achats?document_id=${allocation.document_id}`
                            : `/achats?document_id=${allocation.document_id}`}
                        className="flex min-w-0 items-center gap-1.5 font-semibold underline decoration-emerald-300 underline-offset-2 transition-colors hover:text-[#047857]"
                      >
                        <span className="truncate">{allocation.label}</span>
                        <ExternalLink size={11} className="shrink-0" />
                      </Link>
                    </div>
                    <span className="shrink-0 text-[12px] font-bold text-emerald-700">{mad(allocation.amount)}</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {!loading && data && data.remaining <= 0.009 ? (
            <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-8 text-center">
              <CheckCircle2 size={22} className="mx-auto text-emerald-600" />
              <p className="mt-2 text-[13px] font-semibold text-emerald-800">Mouvement entièrement affecté</p>
            </div>
          ) : null}

          {!loading && data && data.remaining > 0.009 ? (
            <section>
              {!!data.existing_payments?.length && (
                <section aria-label="Règlements déjà enregistrés" className="mb-4 space-y-2">
                  <Text as="h3" type="label">Règlements déjà enregistrés</Text>
                  <ul className="divide-y divide-astryx-border">
                    {data.existing_payments.map(payment => (
                      <li key={payment.id} className="py-2">
                        <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                          <Text type="supporting">{[payment.invoice_number, mad(payment.amount), payment.reference].filter(Boolean).join(" · ")}</Text>
                          <Button label="Lier le règlement" variant="secondary" size="sm"
                            isDisabled={saving} onClick={() => void save(payment.id)} />
                        </HStack>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <div className="mb-4 rounded-xl border border-blue-100 bg-blue-50/70 px-3.5 py-3 text-[11px] leading-relaxed text-blue-900">
                Mohasib suggère des correspondances à partir du montant, de la référence, du tiers et de la date.
                <strong className="ml-1">Aucun paiement n’est confirmé sans votre action.</strong>
              </div>
              <div className="mb-2 flex items-end justify-between gap-3">
                <div>
                  <h3 className="text-[10.5px] font-semibold uppercase tracking-wide text-[#6B7280]">
                    {showingSuggestion
                      ? "Correspondance suggérée"
                      : transaction.type === "income"
                        ? "Factures client ouvertes"
                        : "Documents fournisseur ouverts"}
                  </h3>
                  <p className="mt-0.5 text-[10.5px] text-[#9CA3AF]">
                    Vérifiez les raisons, puis confirmez ou choisissez un autre document.
                  </p>
                </div>
                <span className="text-[10.5px] text-[#9CA3AF]">{visibleCandidates.length} document(s){searchQuery ? ` sur ${data.candidates.length}` : ""}</span>
              </div>

              {visibleCandidates.length === 0 ? (
                <div className="rounded-xl border border-dashed border-black/10 px-4 py-10 text-center text-[12px] text-[#6B7280]">
                  {searchQuery ? "Aucun document ne correspond à votre recherche." : "Aucun document ouvert compatible avec cette transaction."}
                </div>
              ) : (
                <div className="divide-y divide-black/5 overflow-hidden rounded-xl border border-black/10">
                  {visibleCandidates.map(candidate => {
                    const value = amounts[candidate.document_id] ?? "";
                    const checked = Number(value) > 0;
                    return (
                      <div key={candidate.document_id} className={`grid items-center gap-3 px-3.5 py-3 grid-cols-[20px_minmax(0,1fr)] sm:grid-cols-[20px_minmax(0,1fr)_115px] ${checked ? "bg-[#FFF9EF]" : "bg-white"}`}>
                        <input
                          type="checkbox"
                          aria-label={`Sélectionner ${candidate.label}`}
                          checked={checked}
                          onChange={() => toggle(candidate)}
                          className="h-4 w-4 accent-gold"
                        />
                        <button type="button" onClick={() => toggle(candidate)} className="min-w-0 text-left">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[12px] font-semibold text-[#1A1A2E]">{candidate.label}</span>
                            {candidate.document_id === data.suggested_document_id && (
                              <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">
                                Correspondance suggérée
                              </span>
                            )}
                          </div>
                          <div className="mt-1 truncate text-[10.5px] text-[#6B7280]">
                            {candidate.counterparty} · {dateLabel(candidate.document_date)} · Reste {mad(candidate.remaining)}
                          </div>
                          {candidate.evidence.length > 0 && (
                            <div className="mt-1 text-[9.5px] text-[#9CA3AF]">{candidate.evidence.join(" · ")}</div>
                          )}
                        </button>
                        <div className="col-start-2 sm:col-start-auto">
                          <label htmlFor={`allocation-amount-${candidate.document_id}`} className="mb-1 block text-[9.5px] font-medium uppercase tracking-wide text-[#9CA3AF]">
                            Montant affecté
                          </label>
                          <input
                            id={`allocation-amount-${candidate.document_id}`}
                            type="number"
                            min="0"
                            max={Math.min(candidate.remaining, data.remaining)}
                            step="0.01"
                            disabled={!checked}
                            value={value}
                            onChange={event => setAmounts(current => ({
                              ...current,
                              [candidate.document_id]: event.target.value,
                            }))}
                            className="input text-right text-[12px] disabled:bg-gray-50 disabled:text-gray-300"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {showingSuggestion && (
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                  {data.candidates.length > 1 && (
                    <button type="button" onClick={() => setShowAllCandidates(true)} className="text-[11px] font-semibold text-[#8A5D20] hover:underline">
                      Choisir un autre document
                    </button>
                  )}
                  <button type="button" onClick={dismissSuggestion} className="text-[11px] font-semibold text-[#6B7280] hover:text-[#1A1A2E] hover:underline">
                    Ignorer cette suggestion
                  </button>
                </div>
              )}
            </section>
          ) : null}

          {error && (
            <div role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-[11.5px] text-red-700">{error}</div>
          )}
          {invalid && (
            <div className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800">
              Vérifiez les montants : l’affectation ne peut dépasser ni la transaction ni le solde d’un document.
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-col gap-3 border-t border-black/5 bg-[#FAFAF8] px-5 py-3.5">
          <div className="text-[11px] text-[#6B7280]">
            Sélectionné : <strong className="text-[#1A1A2E]">{mad(selectedTotal)}</strong>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button onClick={onClose} className="btn btn-outline">Laisser non rapproché</button>
            <button
              onClick={() => void save()}
              disabled={saving || selected.length === 0 || invalid}
              className="btn btn-gold flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {saving && <Loader2 size={13} className="animate-spin" />}
              Confirmer le rapprochement
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
