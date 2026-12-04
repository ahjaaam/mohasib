"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack, StackItem } from "@astryxdesign/core/Stack";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { VStack } from "@astryxdesign/core/VStack";
import { Check, Link2, Plus, Search } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { INTERNAL_TRANSFER_CATEGORY, isRecognizedInternalTransfer } from "@/lib/bank-workspace";
import { getAccountLabel } from "@/lib/cgnc-mapping";
import { paymentRequestIdFor } from "@/lib/invoice-payment-client";
import { ROUTES } from "@/lib/routes";
import type { Transaction } from "@/types";

const pageSize = 10;
const tabs = [
  { id: "match", label: "Rapprocher" },
  { id: "create", label: "Créer" },
  { id: "transfer", label: "Virement" },
  { id: "discussion", label: "Discussion" },
];
const panelClass = "min-h-28 min-w-0 rounded-none border border-astryx-border lg:col-start-2 lg:row-start-2";
const arrowClass = "relative h-4 w-0 border-l border-dashed border-astryx-secondary opacity-60 after:absolute after:-left-1 after:size-2 after:rotate-45 after:border-astryx-secondary lg:h-0 lg:w-auto lg:border-l-0 lg:border-t lg:after:-top-1 lg:after:-rotate-45";

type SaveMetadata = (transaction: Transaction, change: { category: string } | { notes: string | null }) => Promise<void>;
const amountFormatter = new Intl.NumberFormat("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFormatter = new Intl.DateTimeFormat("fr-MA", {
  timeZone: "Africa/Casablanca",
  day: "numeric",
  month: "short",
  year: "numeric",
});

type DocumentMatch = {
  document_type: "client_invoice" | "supplier_document";
  document_id: string | null;
  label: string;
  document_date: string | null;
  document_area?: string | null;
};
type Suggestion = DocumentMatch & { document_id: string; counterparty: string; remaining: number; evidence: string[] };
type Reconciliation = {
  transaction: { id: string };
  remaining: number;
  allocations: Array<DocumentMatch & { id: string; amount: number }>;
  linked_documents: Array<DocumentMatch & { amount: null }>;
  can_match: boolean;
  suggestion: Suggestion | null;
  suggestion_error: string | null;
};

function amountLabel(value: number, currency: string) {
  const formatted = amountFormatter.format(value);
  return currency.toUpperCase() === "MAD" ? formatted : `${formatted} ${currency}`;
}

function AmountColumns({ type, amount }: { type: Transaction["type"]; amount: string }) {
  return (
    <>
      <dl className="min-w-0 space-y-1 border-l border-astryx-border px-2 py-3 text-right">
        <dt><Text type="supporting" display="block">Sorties</Text></dt>
        <dd>{type === "expense" && <Text type="label" weight="normal" hasTabularNumbers>{amount}</Text>}</dd>
      </dl>
      <dl className="min-w-0 space-y-1 border-l border-astryx-border px-2 py-3 text-right">
        <dt><Text type="supporting" display="block">Entrées</Text></dt>
        <dd>{type === "income" && <Text type="label" weight="normal" hasTabularNumbers>{amount}</Text>}</dd>
      </dl>
    </>
  );
}

function dateLabel(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return dateFormatter.formatToParts(date).map(({ type, value }) =>
    type === "month" ? value[0].toUpperCase() + value.slice(1).replace(/\.$/, "") : value,
  ).join("");
}

function documentHref(document: DocumentMatch) {
  if (!document.document_id) return null;
  if (document.document_type === "client_invoice") return ROUTES.FACTURE_DETAIL(document.document_id);
  const page = document.document_area === "supporting_document" ? ROUTES.RECEIPTS : ROUTES.INBOX;
  return `${page}?document_id=${encodeURIComponent(document.document_id)}`;
}

export default function TransactionReconciliation({
  transactions, loading, revision, isPosted, onDetails, onSearch, onBook, onSaveMetadata, onSaved,
}: {
  transactions: Transaction[];
  loading: boolean;
  revision: number;
  isPosted: (transaction: Transaction) => boolean;
  onDetails: (transaction: Transaction) => void;
  onSearch: (transaction: Transaction) => void;
  onBook: (transaction: Transaction) => void;
  onSaveMetadata: SaveMetadata;
  onSaved: () => Promise<void>;
}) {
  const [page, setPage] = useState(0);
  const lastPage = Math.max(0, Math.ceil(transactions.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  const visible = transactions.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const ids = loading ? "" : visible.map(transaction => transaction.id).join(",");
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([ids, revision, attempt]);
  const [result, setResult] = useState<{ key: string; data?: Record<string, Reconciliation> } | null>(null);

  useEffect(() => {
    if (!ids) return;
    const controller = new AbortController();
    fetch(`/api/payment-allocations?transaction_ids=${encodeURIComponent(ids)}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const payload = await response.json() as { movements: Reconciliation[] };
        if (!controller.signal.aborted) setResult({
          key,
          data: Object.fromEntries(payload.movements.map(item => [item.transaction.id, item])),
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key });
      });
    return () => controller.abort();
  }, [ids, key]);

  if (loading) return <Text as="p" type="supporting">Chargement des mouvements…</Text>;
  if (!transactions.length) return <Text as="p" type="supporting">Aucun mouvement pour ces filtres.</Text>;

  const current = result?.key === key ? result : null;
  return (
    <section aria-label="Rapprochement des mouvements bancaires" className="space-y-3">
      {current && !current.data && (
        <Banner status="error" title="Impossible de charger les rapprochements." role="alert"
          endContent={<Button label="Réessayer" size="sm" onClick={() => setAttempt(value => value + 1)} />} />
      )}
      <ul aria-busy={!current} className="space-y-3">
        {visible.map(transaction => (
          <ReconciliationRow key={transaction.id} transaction={transaction}
            match={current?.data?.[transaction.id]} loading={!current} posted={isPosted(transaction)}
            onDetails={() => onDetails(transaction)} onSearch={() => onSearch(transaction)}
            onBook={() => onBook(transaction)} onSaveMetadata={onSaveMetadata} onSaved={onSaved} />
        ))}
      </ul>
      {lastPage > 0 && (
        <HStack gap={2} wrap="wrap" vAlign="center" hAlign="end">
          <Text type="supporting">Page {currentPage + 1} sur {lastPage + 1}</Text>
          <Button label="Précédente" size="sm" isDisabled={currentPage === 0} onClick={() => setPage(currentPage - 1)} />
          <Button label="Suivante" size="sm" isDisabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)} />
        </HStack>
      )}
    </section>
  );
}

function ReconciliationRow({
  transaction, match, loading, posted, onDetails, onSearch, onBook, onSaveMetadata, onSaved,
}: {
  transaction: Transaction;
  match?: Reconciliation;
  loading: boolean;
  posted: boolean;
  onDetails: () => void;
  onSearch: () => void;
  onBook: () => void;
  onSaveMetadata: SaveMetadata;
  onSaved: () => Promise<void>;
}) {
  const id = useId();
  const { can } = usePermissions();
  const canEdit = can("accounting", "create");
  const [tab, setTab] = useState("match");
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ tab: string; message: string } | null>(null);
  const [draft, setDraft] = useState<{ value: string; original: string | null } | null>(null);
  const [noteSaved, setNoteSaved] = useState(false);
  const request = useRef<{ payload: string; id: string } | null>(null);
  const currency = transaction.currency || "MAD";
  const movementAmount = amountLabel(Math.abs(Number(transaction.amount)), currency);
  const reference = transaction.bank_reference || transaction.reference;
  const suggestion = match?.suggestion;
  const counterpartCode = transaction.counterpart_account;
  const counterpartLabel = counterpartCode && getAccountLabel(counterpartCode);
  const suggestedAmount = suggestion && match
    ? Math.round(Math.min(suggestion.remaining, match.remaining) * 100) / 100
    : 0;
  const canConfirm = tab === "match" && suggestedAmount > 0;
  const documents = match ? [...match.allocations, ...match.linked_documents] : [];
  const canSearch = match?.can_match && match.remaining > 0.009;
  const unmatched = match && !documents.length && !suggestion && !posted && !match.suggestion_error;
  const centerSearch = tab === "match" && unmatched && canSearch;
  const fullyAllocated = Boolean(match?.allocations.length && match.remaining < 0.01);
  const showConfirmedColumns = fullyAllocated && tab === "match";

  const transfer = isRecognizedInternalTransfer(transaction);
  const canClassifyTransfer = Boolean(match && !posted && !transfer && !transaction.invoice_id && !match.allocations.length);
  const canBook = match && !posted && (transaction.type === "income" || !fullyAllocated) && currency.toUpperCase() === "MAD";
  const canAttach = match && !documents.length && transaction.type === "expense";
  const note = draft?.value ?? transaction.notes ?? "";
  const noteChanged = (note.trim() || null) !== (transaction.notes ?? null);

  async function runAction(actionTab: string, action: () => Promise<void>) {
    if (pending) return;
    setPending(actionTab);
    setFailure(null);
    try {
      await action();
    } catch (reason) {
      setFailure({ tab: actionTab, message: reason instanceof Error ? reason.message : "La modification a échoué." });
    } finally {
      setPending(null);
    }
  }

  async function confirmSuggestion() {
    if (!suggestion || suggestedAmount <= 0) return;
    await runAction("match", async () => {
      const response = await fetch("/api/payment-allocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transaction_id: transaction.id,
          request_id: paymentRequestIdFor(request, [transaction.id, suggestion.document_id, suggestedAmount]),
          allocations: [{
            document_type: suggestion.document_type,
            document_id: suggestion.document_id,
            amount: suggestedAmount,
          }],
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error ?? "Impossible de confirmer le rapprochement.");
      }
      await onSaved();
    });
  }

  async function saveNote() {
    if (!draft || !noteChanged) return;
    await runAction("discussion", async () => {
      if ((transaction.notes ?? null) !== draft.original) {
        throw new Error("La note a changé depuis l’ouverture de cet onglet. Actualisez la page.");
      }
      await onSaveMetadata(transaction, { notes: note.trim() || null });
      setDraft(null);
      setNoteSaved(true);
    });
  }

  return (
    <li className="grid gap-y-1 lg:grid-cols-2 lg:gap-x-28">
      <section aria-label="Mouvement bancaire" className="mb-2 grid min-h-28 min-w-0 grid-cols-4 rounded-none border border-astryx-border bg-cream lg:col-start-1 lg:row-start-2 lg:mb-0">
        <VStack padding={3} gap={1.5} hAlign="start" className="col-span-2 min-w-0">
          <Text type="supporting" display="block">{dateLabel(transaction.date)}</Text>
          <Text weight="semibold" wordBreak="break-word">{transaction.description}</Text>
          {reference && <Text type="supporting" wordBreak="break-word">{reference}</Text>}
          <button type="button" onClick={onDetails}
            className="mt-auto text-left text-sm font-medium text-gold-dark underline underline-offset-2 hover:text-gold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold">
            Voir le détail
          </button>
        </VStack>
        <AmountColumns type={transaction.type} amount={movementAmount} />
      </section>
      <HStack gap={1} vAlign="center" className="flex-col self-center justify-self-center lg:col-span-2 lg:col-start-1 lg:row-start-2 lg:w-28 lg:flex-row">
        <StackItem size="fill" aria-hidden="true" className={`${arrowClass} after:top-0 after:border-l after:border-t lg:after:left-0`} />
        <Button label="OK" aria-label="Confirmer le rapprochement" size="sm" variant="primary"
          isLoading={pending === "match"} isDisabled={!canConfirm || Boolean(pending)}
          tooltip={suggestedAmount <= 0 ? "Aucune suggestion à confirmer." : tab !== "match" ? "Ouvrez l’onglet Rapprocher." : undefined}
          data-permission="accounting:create" onClick={() => void confirmSuggestion()} />
        <StackItem size="fill" aria-hidden="true" className={`${arrowClass} after:bottom-0 after:border-b after:border-r lg:after:bottom-auto lg:after:left-auto lg:after:right-0`} />
      </HStack>
      <header className="min-w-0 lg:col-start-2 lg:row-start-1">
        <TabList role="tablist" aria-label="Actions sur le mouvement" value={tab} onChange={setTab} size="md" layout="fill">
          {tabs.map(item => (
            <Tab key={item.id} id={`${id}-${item.id}-tab`} value={item.id} label={item.label}
              panelId={`${id}-${item.id}`}
              className="pt-1 text-xs !text-[color:var(--color-text-gray)] [&>span:first-child]:!hidden [&_.astryx-tab-indicator[data-selected]]:!bg-[color:var(--color-text-gray)]" />
          ))}
        </TabList>
      </header>
      <section role="tabpanel" id={`${id}-match`} aria-labelledby={`${id}-match-tab`} hidden={tab !== "match"} tabIndex={0}
        className={`${panelClass} ${showConfirmedColumns ? "grid grid-cols-4" : centerSearch ? "grid" : ""} ${fullyAllocated || posted ? "bg-calendar-green" : suggestion ? "bg-gold/5" : "bg-cream"}`}>
        <VStack padding={3} gap={2} hAlign={centerSearch ? "center" : undefined} vAlign={centerSearch ? "center" : undefined}
          className={showConfirmedColumns ? "col-span-2 min-w-0" : undefined}>
          {posted && (
            <HStack gap={2} wrap="wrap" vAlign="center">
              <Check size={16} aria-hidden="true" className="text-calendar-green-text" />
              <Text type="label">Opération comptabilisée</Text>
              {counterpartCode && !fullyAllocated && (
                <Text type="supporting" wordBreak="break-word">
                  {counterpartCode === "4497" && match
                    ? `${amountLabel(match.remaining, currency)} en attente d’affectation`
                    : `Compte ${counterpartCode}${counterpartLabel !== counterpartCode ? ` · ${counterpartLabel}` : ""}`}
                </Text>
              )}
            </HStack>
          )}
          {match && documents.length > 0 && (
            <VStack gap={1.5}>
              <Text type="label">{fullyAllocated ? "Rapprochement confirmé" : match.allocations.length ? "Rapprochement partiel" : "Pièce associée"}</Text>
              {documents.map(document => {
                const href = documentHref(document);
                return (
                  <HStack key={"id" in document ? document.id : document.document_id} gap={1} wrap="wrap" hAlign="between" vAlign="center">
                    <VStack gap={0.5}>
                      {href ? (
                        <Link href={href} className="min-w-0 break-words text-sm font-semibold text-astryx-text underline underline-offset-2">
                          {document.label}
                        </Link>
                      ) : <Text type="label">{document.label}</Text>}
                      {document.document_date && <Text type="supporting">{dateLabel(document.document_date)}</Text>}
                    </VStack>
                    {document.amount !== null && (!fullyAllocated || match.allocations.length > 1) && (
                      <Text hasTabularNumbers>{amountLabel(document.amount, currency)}</Text>
                    )}
                  </HStack>
                );
              })}
            </VStack>
          )}
          {loading && <Text type="supporting">Recherche des correspondances…</Text>}
          {match?.suggestion_error && <Text type="supporting">{match.suggestion_error}</Text>}
          {suggestion && suggestedAmount > 0 && (
            <VStack gap={1} hAlign="start">
              <Text type="label" color="accent">Correspondance suggérée</Text>
              <Text weight="semibold" wordBreak="break-word">{suggestion.counterparty} · {suggestion.label}</Text>
              <Text type="supporting" hasTabularNumbers>
                {suggestion.document_date && `${dateLabel(suggestion.document_date)} · `}
                {amountLabel(suggestedAmount, currency)} · {suggestion.evidence.join(" · ")}
              </Text>
            </VStack>
          )}
          {unmatched && !canSearch && (
            <Text type="label">{transfer ? "Virement interne" : currency.toUpperCase() === "MAD"
              ? "Rapprochement indisponible pour ce mouvement."
              : "Le rapprochement des pièces est disponible en MAD."}</Text>
          )}
          {failure?.tab === "match" && <Banner status="error" role="alert" title={failure.message} />}
          {canBook && match.allocations.length > 0 && transaction.type === "income" && (
            <Button label="Préparer l’écriture" size="sm" variant="primary"
              isDisabled={Boolean(pending)} data-permission="accounting:create" onClick={onBook} />
          )}
          {canSearch && (
            <HStack>
              <Button label={unmatched ? "Rechercher et rapprocher" : "Rechercher une pièce"}
                size="sm" variant={unmatched ? "primary" : "secondary"}
                icon={unmatched ? undefined : <Search size={14} aria-hidden="true" />} isDisabled={Boolean(pending)}
                data-permission="accounting:create" onClick={onSearch} />
            </HStack>
          )}
        </VStack>
        {showConfirmedColumns && match && (
          <AmountColumns type={transaction.type}
            amount={amountLabel(match.allocations.reduce((total, allocation) => total + allocation.amount, 0), currency)} />
        )}
      </section>
      <section role="tabpanel" id={`${id}-create`} aria-labelledby={`${id}-create-tab`} hidden={tab !== "create"} tabIndex={0} className={`${panelClass} bg-cream`}>
        <VStack padding={3} gap={2}>
          {loading && <Text type="supporting">Chargement du mouvement…</Text>}
          {!loading && !canBook && !canAttach && <Text type="supporting">Aucune création disponible pour ce mouvement.</Text>}
          <HStack gap={2} wrap="wrap" vAlign="center">
            {canBook && (
              <Button label={transaction.type === "income" ? "Préparer l’écriture" : "Saisir une opération"} size="sm" variant="primary" icon={<Plus size={14} aria-hidden="true" />}
                isDisabled={Boolean(pending)} data-permission="accounting:create" onClick={onBook} />
            )}
            {canAttach && (
              <Link href={`${ROUTES.RECEIPTS}?action=upload&transaction_id=${encodeURIComponent(transaction.id)}`}
                data-permission="document:create" className="inline-flex items-center gap-1 text-sm font-semibold text-gold-dark underline underline-offset-2">
                <Link2 size={14} aria-hidden="true" /> Ajouter un justificatif
              </Link>
            )}
          </HStack>
        </VStack>
      </section>
      <section role="tabpanel" id={`${id}-transfer`} aria-labelledby={`${id}-transfer-tab`} hidden={tab !== "transfer"} tabIndex={0} className={`${panelClass} bg-cream`}>
        <VStack padding={3} gap={2} hAlign="start">
          {transfer ? <Text type="label">Mouvement classé en virement interne.</Text> : (
            <>
              <Text type="supporting">{loading ? "Chargement du mouvement…" : canClassifyTransfer
                ? "Classez un déplacement de fonds entre vos propres comptes."
                : "Le classement en virement interne est indisponible pour ce mouvement."}</Text>
              {canClassifyTransfer && (
                <Button label="Classer en virement interne" size="sm" variant="primary" data-permission="accounting:create"
                  isLoading={pending === "transfer"} isDisabled={Boolean(pending)}
                  onClick={() => void runAction("transfer", () => onSaveMetadata(transaction, { category: INTERNAL_TRANSFER_CATEGORY }))} />
              )}
            </>
          )}
          {failure?.tab === "transfer" && <Banner status="error" role="alert" title={failure.message} />}
        </VStack>
      </section>
      <section role="tabpanel" id={`${id}-discussion`} aria-labelledby={`${id}-discussion-tab`} hidden={tab !== "discussion"} tabIndex={0} className={`${panelClass} bg-cream`}>
        <VStack padding={3} gap={2}>
          <TextArea label="Note interne" isLabelHidden placeholder="Ajouter une note sur ce mouvement…" value={note} rows={3} size="sm"
            isDisabled={pending === "discussion"} isReadOnly={!canEdit}
            onChange={value => {
              setDraft(current => ({ value, original: current ? current.original : transaction.notes ?? null }));
              setNoteSaved(false);
            }} />
          {failure?.tab === "discussion" && <Banner status="error" role="alert" title={failure.message} />}
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button label="Enregistrer la note" size="sm" variant="primary" data-permission="accounting:create"
              isDisabled={Boolean(pending) || !noteChanged}
              isLoading={pending === "discussion"} onClick={() => void saveNote()} />
            {noteSaved && <output><Text type="supporting">Note enregistrée.</Text></output>}
          </HStack>
        </VStack>
      </section>
    </li>
  );
}
