"use client";

import { useWorkspaceState, useWorkspaceDirty } from "@/hooks/useWorkspaceState";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import type { Transaction } from "@/types";
import { TRANSACTION_CATEGORIES } from "@/lib/utils";
import { getAccountLabel, getExpenseAccount } from "@/lib/cgnc-mapping";
import { cgncAccounts } from "@/lib/cgnc-accounts";
import { CheckCircle, Plus, Upload, Link2, Loader2, X, Search, Paperclip, ReceiptText, ChevronRight, Info, SlidersHorizontal, MoreHorizontal } from "lucide-react";
import toast from "react-hot-toast";
import BankImportModal from "./BankImportModal";
import AllocateTransactionModal from "./AllocateTransactionModal";
import TransactionsNavigation from "./TransactionsNavigation";
import TransactionReconciliation from "./TransactionReconciliation";
import BankAccountHeader, { allBankAccounts, unassignedBankAccount } from "./BankAccountHeader";
import BankStatementHistory from "./BankStatementHistory";
import { bankStatementKey, belongsToBankStatement, type BankAccount, type BankStatement } from "@/lib/bank-account-workspace";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/VStack";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { HStack } from "@astryxdesign/core/HStack";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { usePlanEntitlements } from "@/hooks/usePlanEntitlements";
import { useAccountOwnerId } from "@/hooks/useAccountOwner";
import SortableTh, { compareValues, nextSort, type SortDirection } from "@/components/SortableTh";
import { BANK_STATEMENT_PDF_MAX_PAGES } from "@/lib/bank-import-limits";
import { isValidAccountingAccountCode, normalizeAccountingSettings } from "@/lib/accounting-settings";
import { peekPendingBankStatement, takePendingBankStatement } from "@/lib/pending-bank-statement";
import {
  INTERNAL_TRANSFER_CATEGORY,
  isBankMovementUncategorized,
  canReviewWithoutInvoice,
  isTransactionAwaitingInvoice,
  transactionNeedsAttention,
  isOutgoingMovementWithoutAttachedEvidence,
  isRecognizedInternalTransfer,
} from "@/lib/bank-workspace";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";

function fmt(n: number, currency = "MAD") {
  return `${n.toLocaleString("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}
function fmtDate(d: string) { return new Date(d).toLocaleDateString("fr-MA"); }

const today = new Date().toISOString().split("T")[0];

type TransactionSortKey = "date" | "description" | "category" | "source" | "debit" | "credit" | "amount";
type BankActionFilter = "income_unmatched" | "missing_document" | "uncategorized" | null;

type AllocationSummary = {
  count: number;
  total: number;
  invoiceCount: number;
  documentCount: number;
};

type BankPostingPreview = {
  allocated: number;
  remainder: number;
  entries: { compte: string; debit: number; credit: number; numero_piece?: string }[];
};

const bankReceiptSuspenseAccount = "4497";

function bankPreviewEntries(preview: BankPostingPreview, counterpart: string) {
  return preview.entries.map((line, index) =>
    preview.remainder > 0 && index === preview.entries.length - 1 ? { ...line, compte: counterpart } : line,
  );
}

function isUncategorized(transaction: Transaction) {
  return isBankMovementUncategorized(transaction);
}

function isInternalTransfer(transaction: Transaction) {
  return isRecognizedInternalTransfer(transaction);
}

function sourceLabel(source: Transaction["source"] | null | undefined) {
  return source === "bank_import" ? "Relevé bancaire" : "Manuelle";
}

export default function TransactionsPage({ dossierId: propDossierId }: { dossierId?: string } = {}) {
  const ownerId = useAccountOwnerId();
  const entitlements = usePlanEntitlements();
  const searchParams = useSearchParams();
  const requestedSearch = searchParams.get("search") ?? "";
  const requestedAction = searchParams.get("action");
  const requestedTransactionId = searchParams.get("transaction_id");
  const dossierId = propDossierId ?? searchParams.get("dossier_id");
  const statementParam = dossierId ? null : searchParams.get("statement");
  const filterScope = statementParam ? `transactions.${statementParam}` : "transactions";
  const requestedBankUploadToken = searchParams.get("upload") === "bank-statement"
    ? searchParams.get("token")
    : null;
  const pendingBankStatement = requestedBankUploadToken
    ? peekPendingBankStatement(requestedBankUploadToken)
    : null;
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [movementRevision, setMovementRevision] = useState(0);
  const [userId, setUserId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addTransactionOpen, setAddTransactionOpen] = useWorkspaceState("transactions.addTransactionOpen", requestedAction === "expense");
  const addTransactionDialogRef = useRef<HTMLDivElement>(null);
  const addTransactionTriggerRef = useRef<HTMLElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const transactionDialogWasOpenRef = useRef(false);
  const [bankImportOpen, setBankImportOpen] = useState(Boolean(pendingBankStatement));
  const [bankImportInitialFile, setBankImportInitialFile] = useState<File | null>(pendingBankStatement);
  const [allocationTransaction, setAllocationTransaction] = useState<Transaction | null>(null);
  const [allocationSummaries, setAllocationSummaries] = useState<Record<string, AllocationSummary>>({});
  const [linkedDocumentCounts, setLinkedDocumentCounts] = useState<Record<string, number>>({});
  const [bookedTransactionIds, setBookedTransactionIds] = useState<Set<string>>(new Set());
  const detailDialogRef = useRef<HTMLElement>(null);
  const [detailTransaction, setDetailTransaction] = useState<Transaction | null>(null);
  const [updatingCategoryId, setUpdatingCategoryId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmingTransaction, setConfirmingTransaction] = useState<Transaction | null>(null);
  const [bookingTransaction, setBookingTransaction] = useState(false);
  const [accountingAccount, setAccountingAccount] = useState("");
  const [bankPostingPreview, setBankPostingPreview] = useState<BankPostingPreview | null>(null);
  const [bankClassificationReason, setBankClassificationReason] = useState("");
  const [accountingSettings, setAccountingSettings] = useState(() => normalizeAccountingSettings(null));

  // Filters
  const [filterDescState, setFilterDescState] = useWorkspaceState(`${filterScope}.filterDescState`, { source: requestedSearch, value: requestedSearch });
  const filterDesc = filterDescState.source === requestedSearch ? filterDescState.value : requestedSearch;
  const setFilterDesc = (value: string) => setFilterDescState({ source: requestedSearch, value });
  const [filterCat, setFilterCat] = useWorkspaceState(`${filterScope}.filterCat`, "Toutes");
  const [filterAmount, setFilterAmount] = useWorkspaceState(`${filterScope}.filterAmount`, "");
  const [selectedMonth, setSelectedMonth] = useWorkspaceState(`${filterScope}.month`, /^(0[1-9]|1[0-2])$/.test(searchParams.get("month") ?? "") ? searchParams.get("month")! : "all");
  const [selectedYear, setSelectedYear] = useWorkspaceState(`${filterScope}.year`, /^\d{4}$/.test(searchParams.get("year") ?? "") ? searchParams.get("year")! : "all");
  const [sortKey, setSortKey] = useWorkspaceState<TransactionSortKey>("transactions.sortKey", "date");
  const [sortDirection, setSortDirection] = useWorkspaceState<SortDirection>("transactions.sortDirection", "desc");
  const [actionFilter, setActionFilter] = useWorkspaceState<BankActionFilter>(`${filterScope}.actionFilter`, null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [reviewingInvoice, setReviewingInvoice] = useState(false);
  const [selectedCurrency, setSelectedCurrency] = useWorkspaceState("bank.currency", searchParams.get("currency") ?? "MAD");

  const supabase = createClient();
  const accountParam = searchParams.get("account");
  const view = searchParams.get("view");
  const statementView = !dossierId && (view === "statements" || (!view && !statementParam && !accountParam
    && !requestedSearch && !requestedTransactionId && requestedAction !== "expense"
    && !searchParams.has("month") && !searchParams.has("year")));
  const reconciliationView = !dossierId && view === "reconciliation";
  const [accountState, setAccountState] = useWorkspaceState("bank.account", { source: accountParam, key: accountParam ?? "" });
  const accountSelection = accountState.source === accountParam ? accountState.key : accountParam ?? "";
  const setAccountSelection = (key: string) => setAccountState({ source: accountParam, key });
  const [bankCatalog, setBankCatalog] = useState<{ accounts: BankAccount[]; statements: BankStatement[]; loadFailed: boolean } | null>(null);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const activeStatement = !statementView && statementParam
    ? bankCatalog?.statements.find(statement => bankStatementKey(statement) === statementParam)
    : undefined;
  const accountKeys = new Set(bankCatalog?.accounts.map(account => account.accountKey));
  const selectedAccount = activeStatement ? activeStatement.accountKey || unassignedBankAccount : !dossierId && accountSelection && (
    accountSelection === allBankAccounts || accountSelection === unassignedBankAccount || accountKeys.has(accountSelection)
  ) ? accountSelection : dossierId || statementView ? allBankAccounts : bankCatalog?.accounts[0]?.accountKey ?? allBankAccounts;
  const activeBank = bankCatalog?.accounts.find(account => account.accountKey === selectedAccount);
  const accountTransactions = transactions.filter(transaction =>
    statementParam && !statementView ? activeStatement && belongsToBankStatement(transaction, activeStatement)
      : selectedAccount === allBankAccounts || (selectedAccount === unassignedBankAccount
      ? !transaction.statement_account_key || !accountKeys.has(transaction.statement_account_key)
      : transaction.statement_account_key === selectedAccount),
  );

  useEffect(() => {
    if (dossierId) return;
    const controller = new AbortController();
    fetch("/api/bank/accounts", { signal: controller.signal, cache: "no-store" })
      .then(response => response.ok ? response.json() : Promise.reject(new Error("Bank accounts unavailable")))
      .then(catalog => {
        if (!controller.signal.aborted) setBankCatalog(catalog);
      })
      .catch(() => {
        if (!controller.signal.aborted) setBankCatalog({ accounts: [], statements: [], loadFailed: true });
      });
    return () => controller.abort();
  }, [catalogRevision, dossierId, ownerId]);

  useLayoutEffect(() => {
    if (requestedAction === "import-bank-statement" && entitlements.features.bank_import) {
      // Consume the action so closing the importer and navigating back behaves normally.
      setBankImportOpen(true);
      const url = new URL(window.location.href);
      url.searchParams.delete("action");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      return;
    }
    if (!requestedBankUploadToken || !pendingBankStatement) return;
    // The route may already be mounted; update before paint so the empty picker never flashes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBankImportInitialFile(pendingBankStatement);
    setBankImportOpen(true);
    takePendingBankStatement(requestedBankUploadToken);
    const url = new URL(window.location.href);
    url.searchParams.delete("upload");
    url.searchParams.delete("token");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [entitlements.features.bank_import, pendingBankStatement, requestedAction, requestedBankUploadToken]);

  const [form, setForm] = useWorkspaceState("transactions.form", {
    date: today,
    desc: "",
    cat: requestedAction === "expense" ? "Autre dépense" : "Revenu",
    amount: "",
    piece: "",
  });

  useWorkspaceDirty("new-transaction", Boolean(form.desc || form.amount || form.piece));

  const openAddTransactionModal = useCallback(() => {
    returnFocusRef.current = addTransactionTriggerRef.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setError(null);
    setAddTransactionOpen(true);
  }, [setAddTransactionOpen]);

  const closeAddTransactionModal = useCallback(() => {
    if (saving) return;
    setAddTransactionOpen(false);
    setError(null);
  }, [saving, setAddTransactionOpen]);

  useEffect(() => {
    if (!addTransactionOpen) {
      if (transactionDialogWasOpenRef.current) {
        const returnTarget = returnFocusRef.current ?? addTransactionTriggerRef.current;
        if (returnTarget?.isConnected) returnTarget.focus();
      }
      transactionDialogWasOpenRef.current = false;
      returnFocusRef.current = null;
      return;
    }

    transactionDialogWasOpenRef.current = true;
    const dialog = addTransactionDialogRef.current;
    const initialFocus = dialog?.querySelector<HTMLElement>("[autofocus]");
    (initialFocus ?? dialog)?.focus();

    function handleDialogKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeAddTransactionModal();
        return;
      }

      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleDialogKeyDown);
    return () => document.removeEventListener("keydown", handleDialogKeyDown);
  }, [addTransactionOpen, closeAddTransactionModal]);

  // Financial answers link to a specific movement, independently of saved
  // table filters or the first page of the movement list.
  useEffect(() => {
    if (!requestedTransactionId || !ownerId) return;
    let cancelled = false;
    const openLinkedMovement = async () => {
      let query = supabase.from("transactions").select("*, clients(id, name)").eq("id", requestedTransactionId).eq("user_id", ownerId);
      query = dossierId ? query.eq("dossier_id", dossierId) : query.is("dossier_id", null);
      const { data, error } = await query.maybeSingle();
      if (cancelled) return;
      if (error || !data) setError("Ce mouvement est introuvable ou n’est pas accessible dans cet espace.");
      else setDetailTransaction(data as Transaction);
    };
    void openLinkedMovement();
    return () => { cancelled = true; };
  }, [dossierId, ownerId, requestedTransactionId, supabase]);

  const detailTransactionId = detailTransaction?.id;
  useEffect(() => {
    if (!detailTransactionId) return;
    const returnTarget = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = detailDialogRef.current;
    dialog?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { setDetailTransaction(null); return; }
      if (event.key !== "Tab" || !dialog) return;
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex="0"]',
      ));
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first?.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (returnTarget?.isConnected) returnTarget.focus();
    };
  }, [detailTransactionId]);

  async function load() {
    setLoadError(null);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    setUserId(ownerId);
    async function loadMovementRows() {
      const rows: Transaction[] = [];
      const size = 500;
      for (let offset = 0; ; offset += size) {
        const { data, error } = await (dossierId
          ? supabase.from("transactions").select("*, clients(id, name)").eq("dossier_id", dossierId)
          : supabase.from("transactions").select(
            "*, clients(id, name), bank_line:bank_statement_lines!transactions_bank_line_id_fkey(statement_id), statement_lines:bank_statement_lines!bank_statement_lines_transaction_id_fkey(statement_id)",
          ).eq("user_id", ownerId).is("dossier_id", null))
          .order("date", { ascending: false }).order("id").range(offset, offset + size - 1)
          .returns<Transaction[]>();
        if (error) return null;
        rows.push(...(data ?? []));
        if (!data || data.length < size) return rows;
      }
    }
    const settingsQuery = dossierId
      ? supabase.from("dossiers").select("accounting_settings").eq("id", dossierId).maybeSingle()
      : supabase.from("companies").select("accounting_settings").eq("user_id", ownerId).maybeSingle();
    const [rows, { data: settingsRow }] = await Promise.all([loadMovementRows(), settingsQuery]);
    if (!rows) {
      setLoadError("Les mouvements bancaires n’ont pas pu être chargés.");
      setLoading(false);
      return;
    }
    setAccountingSettings(normalizeAccountingSettings(settingsRow?.accounting_settings));
    setTransactions(rows);
    setMovementRevision(revision => revision + 1);
    if (rows.length) {
      const summaries: Record<string, AllocationSummary> = {};
      const documentIds = new Map<string, Set<string>>();
      const bookedIds = new Set<string>();
      const batchSize = 100;
      for (let offset = 0; offset < rows.length; offset += batchSize) {
        const transactionIds = rows.slice(offset, offset + batchSize).map(row => row.id);
        const [{ data: allocations }, { data: bookedEntries }, { data: attachedReceipts }] = await Promise.all([
          supabase
            .from("invoice_payments")
            .select("transaction_id,montant,invoice_id,inbox_item_id")
            .in("transaction_id", transactionIds)
            .eq("allocation_status", "confirmed"),
          supabase
            .from("ecritures_comptables")
            .select("source_id")
            .eq("source_type", "bank")
            .eq("is_validated", true)
            .in("source_id", transactionIds),
          supabase
            .from("receipts")
            .select("id,transaction_id")
            .in("transaction_id", transactionIds),
        ]);
        for (const entry of bookedEntries ?? []) {
          if (entry.source_id) bookedIds.add(entry.source_id);
        }
        for (const allocation of allocations ?? []) {
          if (!allocation.transaction_id) continue;
          const summary = summaries[allocation.transaction_id] ?? { count: 0, total: 0, invoiceCount: 0, documentCount: 0 };
          summary.count += 1;
          summary.total += Number(allocation.montant ?? 0);
          if (allocation.invoice_id) summary.invoiceCount += 1;
          if (allocation.inbox_item_id) {
            summary.documentCount += 1;
            const ids = documentIds.get(allocation.transaction_id) ?? new Set<string>();
            ids.add(allocation.inbox_item_id);
            documentIds.set(allocation.transaction_id, ids);
          }
          summaries[allocation.transaction_id] = summary;
        }
        for (const receipt of attachedReceipts ?? []) {
          if (!receipt.transaction_id) continue;
          const ids = documentIds.get(receipt.transaction_id) ?? new Set<string>();
          ids.add(receipt.id);
          documentIds.set(receipt.transaction_id, ids);
        }
      }
      setBookedTransactionIds(bookedIds);
      for (const transaction of rows) {
        if (!transaction.vat_evidence_receipt_id) continue;
        const ids = documentIds.get(transaction.id) ?? new Set<string>();
        ids.add(transaction.vat_evidence_receipt_id);
        documentIds.set(transaction.id, ids);
      }
      setAllocationSummaries(summaries);
      setLinkedDocumentCounts(Object.fromEntries([...documentIds].map(([id, ids]) => [id, ids.size])));
      setLoading(false);
    } else {
      setAllocationSummaries({});
      setLinkedDocumentCounts({});
      setBookedTransactionIds(new Set());
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  // Open the modal when the topbar "+ Transaction" action is clicked.
  useEffect(() => {
    const handler = () => {
      returnFocusRef.current = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : addTransactionTriggerRef.current;
      setError(null);
      setAddTransactionOpen(true);
    };
    document.addEventListener("focus-tx-form", handler);
    return () => document.removeEventListener("focus-tx-form", handler);
  }, [setAddTransactionOpen]);

  // Open bank import modal from topbar button
  useEffect(() => {
    if (!entitlements.features.bank_import) return;
    const handler = () => setBankImportOpen(true);
    document.addEventListener("bank-import-open", handler);
    return () => document.removeEventListener("bank-import-open", handler);
  }, []);


  async function addTransaction() {
    if (!form.desc || !form.amount) { setError("Remplissez la description et le montant."); return; }
    setSaving(true);
    setError(null);
    const amt = parseFloat(form.amount);
    const type = amt >= 0 ? "income" : "expense";
    const { error: err } = await supabase.from("transactions").insert({
      user_id: userId,
      type,
      description: form.desc,
      amount: Math.abs(amt),
      date: form.date,
      category: form.cat || null,
      reference: form.piece || null,
      currency: activeBank?.currency ?? "MAD",
      source: "manual",
      ...(activeBank ? { statement_account_key: activeBank.accountKey } : {}),
      ...(dossierId ? { dossier_id: dossierId } : {}),
    });
    setSaving(false);
    if (err) { setError(err.message); }
    else {
      setForm({ date: today, desc: "", cat: "Revenu", amount: "", piece: "" });
      setAddTransactionOpen(false);
      load();
    }
  }

  async function confirmTransactionBooking() {
    if (!confirmingTransaction || bookingTransaction) return;
    const isIncome = confirmingTransaction.type === "income";
    if (isIncome && !bankPostingPreview) return;
    const counterpartAccount = bankPostingPreview?.remainder === 0 ? bankReceiptSuspenseAccount : accountingAccount;
    if (!isValidAccountingAccountCode(counterpartAccount, isIncome ? [3, 4, 7] : [2, 4, 6])) return;
    const needsEvidence = isIncome && (bankPostingPreview?.remainder ?? 0) > 0 && counterpartAccount !== bankReceiptSuspenseAccount;
    const reviewReason = bankClassificationReason.trim();
    if (needsEvidence && !reviewReason) return;
    const expectedEntries = bankPostingPreview && bankPreviewEntries(bankPostingPreview, counterpartAccount);
    setBookingTransaction(true);
    setError(null);
    try {
      const reviewResponse = await fetch(`/api/transactions/${confirmingTransaction.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ counterpartAccount, ...(needsEvidence ? { reviewReason } : {}) }),
      });
      const reviewResult = await reviewResponse.json().catch(() => ({}));
      if (!reviewResponse.ok && !(isIncome && reviewResult.code === "transaction_already_posted")) {
        throw new Error(reviewResult.message ?? reviewResult.error ?? "La validation a échoué.");
      }

      const response = await fetch("/api/accounting/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "bank",
          transactionIds: [confirmingTransaction.id],
          accountOverrides: { [confirmingTransaction.id]: counterpartAccount },
          dossierId: dossierId ?? null,
          expectedEntries,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message ?? result.error ?? "La comptabilisation a échoué.");

      setBookedTransactionIds(current => new Set(current).add(confirmingTransaction.id));
      setConfirmingTransaction(null);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "La comptabilisation a échoué.");
    } finally {
      setBookingTransaction(false);
    }
  }

  function openTransactionConfirmation(transaction: Transaction) {
    const suggestedAccount = transaction.type === "income"
      ? bankReceiptSuspenseAccount
      : getExpenseAccount(transaction.category ?? "", accountingSettings.expenseCategoryAccounts);
    setError(null);
    setBankPostingPreview(null);
    setBankClassificationReason("");
    setAccountingAccount(suggestedAccount);
    setConfirmingTransaction(transaction);
  }

  useEffect(() => {
    if (confirmingTransaction?.type !== "income") return;
    const id = confirmingTransaction.id;
    const controller = new AbortController();
    async function loadPreview() {
      try {
        const response = await fetch("/api/accounting/book", {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "bank", preview: true, transactionIds: [id], dossierId: dossierId ?? null,
            accountOverrides: { [id]: bankReceiptSuspenseAccount },
          }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Impossible d’afficher l’écriture.");
        if (!controller.signal.aborted) setBankPostingPreview(result);
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "Impossible d’afficher l’écriture.");
        }
      }
    }
    void loadPreview();
    return () => controller.abort();
  }, [confirmingTransaction, dossierId]);

  async function saveTransactionMetadata(transaction: Transaction, change: { category: string } | { notes: string | null }) {
    let query = supabase.from("transactions").update(change).eq("id", transaction.id).eq("updated_at", transaction.updated_at);
    query = dossierId ? query.eq("dossier_id", dossierId) : query.eq("user_id", ownerId).is("dossier_id", null);
    const { data, error: writeError } = await query.select("category,notes,updated_at").maybeSingle();
    if (writeError) {
      throw new Error(writeError.message.includes("period_locked")
        ? "La période comptable est verrouillée."
        : "La modification n’a pas pu être enregistrée.");
    }
    if (!data) throw new Error("Le mouvement a changé ou vous ne pouvez pas le modifier. Actualisez la page.");

    // The database resets invoice verification when the category changes.
    const updated = { ...data, ...(data.category !== transaction.category ? { invoice_not_required: false } : {}) };
    setTransactions(current => current.map(item => item.id === transaction.id ? { ...item, ...updated } : item));
    setDetailTransaction(current => current?.id === transaction.id ? { ...current, ...updated } : current);
    if (data.category !== transaction.category) setMovementRevision(revision => revision + 1);
  }

  async function updateTransactionCategory(transaction: Transaction, category: string, onError: (message: string) => void = setError) {
    if (!category || category === transaction.category || updatingCategoryId) return;
    setUpdatingCategoryId(transaction.id);
    setError(null);
    try {
      await saveTransactionMetadata(transaction, { category });
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : "La catégorie n’a pas pu être enregistrée.");
    } finally {
      setUpdatingCategoryId(null);
    }
  }

  async function reviewWithoutInvoice(transaction: Transaction) {
    if (reviewingInvoice) return;
    setReviewingInvoice(true);
    setError(null);
    try {
      const response = await fetch(`/api/transactions/${transaction.id}/invoice-requirement`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceNotRequired: !transaction.invoice_not_required }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "La vérification a échoué.");
      const updated = { invoice_not_required: result.invoiceNotRequired, updated_at: result.updatedAt ?? transaction.updated_at };
      setTransactions(current => current.map(item => item.id === transaction.id ? { ...item, ...updated } : item));
      setDetailTransaction(current => current?.id === transaction.id ? { ...current, ...updated } : current);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "La vérification a échoué.");
    } finally {
      setReviewingInvoice(false);
    }
  }

  const configuredCategories = [
    ...Object.keys(accountingSettings.revenueCategoryAccounts),
    ...Object.keys(accountingSettings.expenseCategoryAccounts),
  ].filter(category => category !== "__default");
  const allFormCats = Array.from(new Set([INTERNAL_TRANSFER_CATEGORY, ...TRANSACTION_CATEGORIES.income, ...TRANSACTION_CATEGORIES.expense, ...configuredCategories]));
  const allFilterCats = ["Toutes", ...allFormCats];

  const yearOptions = useMemo(() => {
    const years = new Set([today.slice(0, 4)]);
    for (const transaction of transactions) years.add(transaction.date.slice(0, 4));
    if (selectedYear !== "all") years.add(selectedYear);
    return [...years].sort().reverse();
  }, [transactions, selectedYear]);
  const monthOptions = Array.from({ length: 12 }, (_, index) => ({
    value: String(index + 1).padStart(2, "0"),
    label: new Date(2000, index, 1, 12).toLocaleDateString("fr-MA", { month: "long" }),
  }));
  function matchesDateFilters(transaction: Transaction) {
    return (selectedYear === "all" || transaction.date.slice(0, 4) === selectedYear)
      && (selectedMonth === "all" || transaction.date.slice(5, 7) === selectedMonth);
  }

  const currencyOptions = Array.from(new Set(accountTransactions.map(transaction => transaction.currency || "MAD"))).sort();
  const activeCurrency = activeStatement?.currency ?? activeBank?.currency ?? (currencyOptions.includes(selectedCurrency) ? selectedCurrency : currencyOptions[0] ?? "MAD");
  const matchesFieldFilters = useCallback((transaction: Transaction) => {
    if (filterDesc) {
      const query = filterDesc.toLowerCase();
      const searchable = [
        transaction.description,
        transaction.category,
        transaction.reference,
        transaction.bank_reference,
        transaction.notes,
        transaction.fournisseur,
        transaction.if_fournisseur,
        transaction.ice_fournisseur,
      ];
      if (!searchable.some(value => value?.toLowerCase().includes(query))) return false;
    }
    if (filterCat !== "Toutes" && (transaction.category ?? transaction.type) !== filterCat) return false;
    if (filterAmount && !String(transaction.amount).includes(filterAmount.replace(/\s/g, ""))) return false;
    return true;
  }, [filterDesc, filterCat, filterAmount]);
  const isPosted = useCallback(
    (transaction: Transaction) => transaction.workflow_status === "posted" || bookedTransactionIds.has(transaction.id),
    [bookedTransactionIds],
  );
  const isUnmatched = useCallback((transaction: Transaction) => {
    return isTransactionAwaitingInvoice(transaction, Number(allocationSummaries[transaction.id]?.total ?? 0));
  }, [allocationSummaries]);
  const isMissingDocument = useCallback((transaction: Transaction) => (
    !(transaction.invoice_not_required && canReviewWithoutInvoice(transaction))
    && isOutgoingMovementWithoutAttachedEvidence(transaction, Number(linkedDocumentCounts[transaction.id] ?? 0))
  ), [linkedDocumentCounts]);
  const needsAction = useCallback((transaction: Transaction) => transactionNeedsAttention(
    transaction, Number(allocationSummaries[transaction.id]?.total ?? 0),
  ), [allocationSummaries]);
  const filtered = accountTransactions.filter((tx) => {
    if (!matchesFieldFilters(tx)) return false;
    if (!matchesDateFilters(tx)) return false;
    if ((tx.currency || "MAD") !== activeCurrency) return false;
    if (actionFilter === "income_unmatched" && !isUnmatched(tx)) return false;
    if (actionFilter === "missing_document" && !isMissingDocument(tx)) return false;
    if (actionFilter === "uncategorized" && !isUncategorized(tx)) return false;
    return true;
  });

  function handleSort(nextKey: TransactionSortKey) {
    const next = nextSort(sortKey, sortDirection, nextKey);
    setSortKey(next.key);
    setSortDirection(next.direction);
  }

  const valueForSort = (tx: Transaction, key: TransactionSortKey): string | number | null => {
    switch (key) {
      case "date": return tx.date;
      case "description": return tx.description ?? "";
      case "category": return tx.category ?? tx.type ?? "";
      case "source": return sourceLabel(tx.source);
      case "debit": return tx.type === "expense" ? Number(tx.amount ?? 0) : null;
      case "credit": return tx.type === "income" ? Number(tx.amount ?? 0) : null;
      case "amount": return Number(tx.amount ?? 0);
      default: return "";
    }
  };
  const sorted = [...filtered].sort((a, b) => compareValues(valueForSort(a, sortKey), valueForSort(b, sortKey), sortDirection));

  const hasAdvancedFilter = filterCat !== "Toutes" || Boolean(filterAmount) || Boolean(actionFilter);
  const hasFilter = Boolean(filterDesc) || hasAdvancedFilter;
  const detailAllocation = detailTransaction ? allocationSummaries[detailTransaction.id] : undefined;
  const detailDocumentCount = detailTransaction ? Number(linkedDocumentCounts[detailTransaction.id] ?? 0) : 0;
  const supportingDocumentsHref = dossierId
    ? `/comptable-pro/dossiers/${dossierId}/notes-de-frais?action=upload&transaction_id=${detailTransaction?.id ?? ""}`
    : `/notes-de-frais?action=upload&transaction_id=${detailTransaction?.id ?? ""}`;

  return (
    <div>
      {entitlements.features.bank_import && (dossierId || bankCatalog) && userId && <BankImportModal
        open={bankImportOpen}
        onClose={() => {
          setBankImportOpen(false);
          setBankImportInitialFile(null);
        }}
        userId={userId}
        dossierId={dossierId}
        accounts={bankCatalog?.accounts}
        onImported={(accountKey) => {
          if (!dossierId) setAccountSelection(accountKey ?? unassignedBankAccount);
          setCatalogRevision(revision => revision + 1);
          setSelectedMonth("all");
          setSelectedYear("all");
          setFilterDesc("");
          setFilterCat("Toutes");
          setFilterAmount("");
          setActionFilter(null);
          load();
        }}
        initialFile={bankImportInitialFile}
        autoAnalyzeInitialFile={Boolean(bankImportInitialFile)}
      />}
      {allocationTransaction && (
        <AllocateTransactionModal
          transaction={allocationTransaction}
          dossierId={dossierId}
          startWithSearch={reconciliationView}
          onClose={() => setAllocationTransaction(null)}
          onSaved={load}
        />
      )}
      {detailTransaction && (
        <div className="fixed inset-0 z-[55] bg-black/30" onMouseDown={event => event.target === event.currentTarget && setDetailTransaction(null)}>
          <aside ref={detailDialogRef} role="dialog" aria-modal="true" tabIndex={-1} className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-2xl focus:outline-none" aria-label="Détail de la transaction">
            <div className="flex items-start justify-between border-b border-black/5 px-5 py-4">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-[0.6px] text-[#9CA3AF]">Mouvement bancaire</div>
                <h2 className="mt-1 truncate text-[16px] font-bold text-[#1A1A2E]">{detailTransaction.description}</h2>
                <p className="mt-1 text-[11px] text-[#6B7280]">{fmtDate(detailTransaction.date)} · {sourceLabel(detailTransaction.source)}</p>
              </div>
              <button type="button" onClick={() => setDetailTransaction(null)} className="rounded-lg p-2 text-[#9CA3AF] hover:bg-black/5 hover:text-[#1A1A2E]" aria-label="Fermer le détail">
                <X size={18} />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-black/8 bg-[#FAFAF8] p-3">
                  <div className="text-[9.5px] font-semibold uppercase tracking-wide text-[#9CA3AF]">Montant</div>
                  <div className={`mt-1 text-[16px] font-bold ${detailTransaction.type === "income" ? "text-[#059669]" : "text-[#DC2626]"}`}>
                    {detailTransaction.type === "income" ? "+" : "−"}{fmt(Math.abs(Number(detailTransaction.amount)), detailTransaction.currency || "MAD")}
                  </div>
                </div>
                <div className="rounded-xl border border-black/8 bg-[#FAFAF8] p-3">
                  <div className="text-[9.5px] font-semibold uppercase tracking-wide text-[#9CA3AF]">Comptabilité</div>
                  <div className="mt-1 text-[12px] font-semibold text-[#1A1A2E]">
                    {isPosted(detailTransaction) ? "Comptabilisé" : detailTransaction.workflow_status === "reviewed" ? "Prêt à comptabiliser" : "Non comptabilisé"}
                  </div>
                </div>
              </div>

              {detailTransaction.statement_balance_after != null && (
                <HStack gap={2} hAlign="between" vAlign="center">
                  <Text type="supporting">Solde après opération</Text>
                  <Text type="supporting" color="primary" weight="semibold" hasTabularNumbers>
                    {fmt(Number(detailTransaction.statement_balance_after), detailTransaction.currency || "MAD")}
                  </Text>
                </HStack>
              )}

              <section>
                <label htmlFor="movement-detail-category" className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-[#6B7280]">Catégorie</label>
                <select
                  id="movement-detail-category"
                  className="input w-full"
                  value={detailTransaction.category ?? ""}
                  disabled={updatingCategoryId !== null}
                  onChange={event => updateTransactionCategory(detailTransaction, event.target.value)}
                >
                  <option value="" disabled>Choisir une catégorie</option>
                  {allFormCats.map(category => <option key={category} value={category}>{category}</option>)}
                </select>
                {error && <p role="alert" className="mt-1.5 text-[10.5px] text-red-600">{error}</p>}
                {isInternalTransfer(detailTransaction) && (
                  <p className="mt-1.5 text-[10.5px] text-[#6B7280]">Ce transfert peut être traité sans facture associée.</p>
                )}
              </section>

              <section className="rounded-xl border border-black/8">
                <div className="border-b border-black/5 px-4 py-3 text-[10px] font-semibold uppercase tracking-wide text-[#6B7280]">Rapprochement et documents</div>
                <div className="space-y-3 px-4 py-3 text-[12px]">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[#6B7280]">Montant rapproché</span>
                    <strong>{fmt(Number(detailAllocation?.total ?? 0), detailTransaction.currency || "MAD")}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[#6B7280]">Factures associées</span>
                    <strong>{detailAllocation?.invoiceCount ?? 0}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[#6B7280]">Justificatifs joints</span>
                    <strong>{detailDocumentCount}</strong>
                  </div>
                  {detailTransaction.reference && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-[#6B7280]">Référence</span>
                      <strong className="truncate">{detailTransaction.reference}</strong>
                    </div>
                  )}
                </div>
              </section>

              {isMissingDocument(detailTransaction) && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
                  <div className="flex gap-2">
                    <Info size={15} className="mt-0.5 shrink-0 text-amber-700" />
                    <div>
                      <p className="text-[11.5px] font-semibold text-amber-900">Aucun justificatif n’est joint</p>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-amber-800">Cela ne signifie pas automatiquement qu’une pièce est obligatoire. Ajoutez-en une si ce mouvement doit être justifié.</p>
                    </div>
                  </div>
                  <Link href={supportingDocumentsHref} className="btn btn-outline mt-3 inline-flex w-full justify-center gap-1.5" onClick={() => setDetailTransaction(null)}>
                    <Paperclip size={13} /> Ajouter un justificatif
                  </Link>
                </div>
              )}
              {canReviewWithoutInvoice(detailTransaction) && (
                <section className="rounded-xl border border-black/8 p-4">
                  <p className="text-[12px] font-medium text-[#374151]">{isInternalTransfer(detailTransaction) ? "Transfert entre comptes" : "Frais bancaires"}</p>
                  <p className="mt-1 text-[11px] text-[#6B7280]">Vérifiez ce mouvement pour le traiter sans facture. Les justificatifs et la validation comptable restent accessibles.</p>
                  <button type="button" data-permission="accounting:create" disabled={reviewingInvoice} onClick={() => reviewWithoutInvoice(detailTransaction)} className="btn btn-outline mt-3 inline-flex items-center gap-2">
                    {reviewingInvoice ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle size={13} />}
                    {detailTransaction.invoice_not_required ? "Remettre à traiter" : "Vérifier sans facture"}
                  </button>
                </section>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-black/5 bg-[#FAFAF8] px-5 py-3.5">
              {!isInternalTransfer(detailTransaction) && (
                <button type="button" data-permission="accounting:create" className="btn btn-gold" onClick={() => { setAllocationTransaction(detailTransaction); setDetailTransaction(null); }}>
                  <Link2 size={13} /> Rapprocher
                </button>
              )}
              {!isPosted(detailTransaction) && (
                <button type="button" data-permission="accounting:create" className="btn btn-outline" onClick={() => { openTransactionConfirmation(detailTransaction); setDetailTransaction(null); }}>
                  Préparer l’écriture
                </button>
              )}
            </div>
          </aside>
        </div>
      )}
      {confirmingTransaction && (() => {
        const amount = Math.abs(Number(confirmingTransaction.amount));
        const isIncome = confirmingTransaction.type === "income";
        const allowedClasses = isIncome ? [3, 4, 7] : [2, 4, 6];
        const selectableAccounts = cgncAccounts.filter(account => allowedClasses.includes(Number(account.code[0])));
        const showCounterpart = !isIncome || (bankPostingPreview?.remainder ?? 0) > 0;
        const validCounterpartAccount = !showCounterpart || isValidAccountingAccountCode(accountingAccount, allowedClasses);
        const needsEvidence = isIncome && showCounterpart && accountingAccount !== bankReceiptSuspenseAccount;
        const entries = isIncome ? bankPostingPreview && bankPreviewEntries(bankPostingPreview, accountingAccount) : [
          { compte: accountingAccount, debit: amount, credit: 0, numero_piece: undefined },
          { compte: accountingSettings.bankAccount, debit: 0, credit: amount, numero_piece: undefined },
        ];
        return (
          <WorkspaceFormDrawer open saving={bookingTransaction} onClose={() => setConfirmingTransaction(null)}
            title={isIncome ? "Comptabiliser l’encaissement" : reconciliationView ? "Saisir une opération" : "Vérifier et comptabiliser"}
            subtitle={`${fmtDate(confirmingTransaction.date)} · ${confirmingTransaction.description} · ${fmt(amount, confirmingTransaction.currency || "MAD")}`}>
            <VStack gap={4}>
              {showCounterpart && <label className="grid gap-2">
                <Text type="label">{bankPostingPreview?.allocated ? "Compte du solde non rapproché" : "Compte comptable"}</Text>
                <input className="input w-full font-mono" list="transaction-account-options" inputMode="numeric" maxLength={12}
                  value={accountingAccount} disabled={bookingTransaction}
                  onChange={event => setAccountingAccount(event.target.value.replace(/\D/g, ""))} />
                <datalist id="transaction-account-options">{selectableAccounts.map(account => (
                  <option key={account.code} value={account.code}>{account.label}</option>
                ))}</datalist>
                <Text type="supporting">{validCounterpartAccount ? getAccountLabel(accountingAccount) : "Saisissez un compte compatible de 4 à 12 chiffres."}</Text>
              </label>}
              {needsEvidence && <label className="grid gap-2">
                <Text type="label">Justificatif de l’affectation</Text>
                <input className="input w-full" value={bankClassificationReason} maxLength={500} disabled={bookingTransaction}
                  onChange={event => setBankClassificationReason(event.target.value)} placeholder="Référence du justificatif et motif" />
              </label>}
              {isIncome && !bankPostingPreview && !error && <Text type="supporting">Chargement de l’écriture…</Text>}
              {entries && <section className="space-y-2">
                <Text type="label">Aperçu de l’écriture · Journal BQ</Text>
                <table className="w-full border-collapse text-sm">
                  <thead className="border-b border-astryx-border">
                    <tr><th scope="col" className="p-2 text-left">Compte</th><th scope="col" className="p-2 text-right">Débit</th><th scope="col" className="p-2 text-right">Crédit</th></tr>
                  </thead>
                  <tbody className="divide-y divide-astryx-border">
                    {entries.map((line, index) => {
                      const label = getAccountLabel(line.compte);
                      return (
                        <tr key={index}>
                          <td className="p-2">{[line.compte, label !== line.compte && label, line.numero_piece].filter(Boolean).join(" · ")}</td>
                          <td className="p-2 text-right">{line.debit ? fmt(line.debit) : "—"}</td>
                          <td className="p-2 text-right">{line.credit ? fmt(line.credit) : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>}
              {error && <Banner status="error" title={error} role="alert" />}
              <HStack gap={2} hAlign="end" wrap="wrap">
                <Button label="Annuler" isDisabled={bookingTransaction} onClick={() => setConfirmingTransaction(null)} />
                <Button label={bookingTransaction ? "Comptabilisation…" : "Confirmer et créer l’écriture"}
                  variant="primary" isLoading={bookingTransaction}
                  isDisabled={!validCounterpartAccount || !entries || (needsEvidence && !bankClassificationReason.trim())}
                  data-permission="accounting:create" onClick={() => void confirmTransactionBooking()} />
              </HStack>
            </VStack>
          </WorkspaceFormDrawer>
        );
      })()}
      {addTransactionOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: "rgba(13,21,38,0.5)", backdropFilter: "blur(4px)" }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeAddTransactionModal();
          }}
        >
          <div
            ref={addTransactionDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-transaction-title"
            aria-describedby="new-transaction-description"
            tabIndex={-1}
            className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
              <div>
                <h2 id="new-transaction-title" className="font-semibold text-[#1A1A2E]">Nouveau mouvement</h2>
                <p id="new-transaction-description" className="mt-0.5 text-[11px] text-[#9CA3AF]">Ajoutez manuellement un mouvement bancaire</p>
              </div>
              <button
                type="button"
                onClick={closeAddTransactionModal}
                className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
                aria-label="Fermer"
              >
                <X size={18} />
              </button>
            </div>

            <form
              className="space-y-4 p-5"
              onSubmit={(event) => {
                event.preventDefault();
                addTransaction();
              }}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label className="label" htmlFor="new-transaction-date">Date</label>
                  <input id="new-transaction-date" type="date" className="input" value={form.date}
                    onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="label" htmlFor="new-transaction-reference">N° de pièce</label>
                  <input id="new-transaction-reference" className="input" placeholder="Virement, chèque..." value={form.piece}
                    onChange={(e) => setForm((f) => ({ ...f, piece: e.target.value }))} />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="label" htmlFor="new-transaction-description-input">Description</label>
                <input id="new-transaction-description-input" autoFocus className="input" placeholder="ex: Loyer bureau..." value={form.desc}
                  onChange={(e) => setForm((f) => ({ ...f, desc: e.target.value }))} />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label className="label" htmlFor="new-transaction-category">Catégorie</label>
                  <select id="new-transaction-category" className="input" value={form.cat}
                    onChange={(e) => setForm((f) => ({ ...f, cat: e.target.value }))}>
                    {allFormCats.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="label" htmlFor="new-transaction-amount">Montant ({activeBank?.currency ?? "MAD"})</label>
                  <input id="new-transaction-amount" type="number" step="0.01" className="input" placeholder="-500 ou 5000"
                    value={form.amount}
                    onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} />
                  <p className="text-[10.5px] text-[#9CA3AF]">Utilisez un montant négatif pour une sortie bancaire.</p>
                </div>
              </div>

              {error && <p role="alert" className="rounded-lg bg-[#FEE2E2] px-3 py-2 text-[12px] text-[#DC2626]">{error}</p>}

              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={closeAddTransactionModal} className="btn btn-outline">
                  Annuler
                </button>
                <button
                  data-permission="accounting:create"
                  type="submit"
                  disabled={saving}
                  className="btn bg-[#1A1A2E] text-white hover:bg-[#292941]"
                >
                  {saving ? "Enregistrement..." : "Ajouter le mouvement"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {dossierId ? (
      <div className="mb-5 flex flex-col items-stretch justify-between gap-4 xl:flex-row xl:items-center">
        <div className="flex items-center gap-2.5">
          <div className="page-title-icon w-9 h-9 flex items-center justify-center flex-shrink-0">
            <NAVIGATION_ICONS.transactions size={18} />
          </div>
          <div>
            <h1 className="text-[18px] font-medium text-[#1A1A2E] leading-none">Transactions</h1>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5">Importez vos relevés, puis associez les transactions à leurs factures.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 xl:shrink-0">
          {entitlements.features.bank_import && <div className="relative group">
            <button type="button" data-permission="accounting:create" aria-describedby="bank-import-limits" className="workspace-action-filled inline-flex items-center justify-center whitespace-nowrap rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold" onClick={() => setBankImportOpen(true)}>
              <Upload size={13} strokeWidth={1.75} aria-hidden="true" /> Importer un relevé
            </button>
            <div id="bank-import-limits" role="tooltip" className="absolute left-0 top-full mt-1.5 bg-[#0D1526] text-white text-[11px] rounded-md px-2.5 py-1 whitespace-nowrap opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity pointer-events-none z-10 xl:left-auto xl:right-0">
              PDF max {BANK_STATEMENT_PDF_MAX_PAGES} pages · CSV max 200 lignes
            </div>
          </div>}
          <details className="relative">
            <summary ref={addTransactionTriggerRef} aria-label="Autres actions" className="workspace-action-outlined workspace-action-icon flex cursor-pointer list-none items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold [&::-webkit-details-marker]:hidden"><MoreHorizontal size={13} aria-hidden="true" /></summary>
            <div role="menu" className="absolute right-0 top-[calc(100%+6px)] z-50 min-w-[230px] rounded-lg border border-black/10 bg-white p-1.5 shadow-[0_12px_30px_rgba(13,21,38,0.14)]">
              <button
                type="button"
                data-permission="accounting:create"
                role="menuitem"
                className="flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left text-[12px] font-medium text-[#374151] transition-colors hover:bg-[#F4F3ED] hover:text-[#111621]"
                onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); openAddTransactionModal(); }}
              >
                <Plus size={15} strokeWidth={1.75} aria-hidden="true" /> Ajouter manuellement
              </button>
            </div>
          </details>
        </div>
      </div>

      ) : (
        <BankAccountHeader accounts={bankCatalog?.accounts ?? []} selected={selectedAccount}
          onSelect={setAccountSelection} loading={bankCatalog === null} loadFailed={bankCatalog?.loadFailed ?? false}
          statement={activeStatement} showBalance={!statementView && (!statementParam || Boolean(activeStatement))}
          actions={(
            <HStack gap={2} wrap="wrap" vAlign="center">
              {!statementParam && <Button label="Ajouter un mouvement" icon={<Plus size={14} aria-hidden="true" />}
                data-permission="accounting:create" onClick={openAddTransactionModal} />}
              {entitlements.features.bank_import && (
                <Button label="Importer un relevé" variant="primary" icon={<Upload size={14} aria-hidden="true" />}
                  data-permission="accounting:create" onClick={() => setBankImportOpen(true)} />
              )}
            </HStack>
          )} />
      )}

      <TransactionsNavigation active={statementView ? "statements" : reconciliationView ? "reconciliation" : "list"} dossierId={dossierId}
        month={selectedMonth} year={selectedYear} currency={activeCurrency} account={selectedAccount}
        statement={activeStatement ? statementParam : null} />

      {statementView ? (
        <BankStatementHistory statements={bankCatalog?.statements ?? []} selected={selectedAccount}
          loading={bankCatalog === null} loadFailed={bankCatalog?.loadFailed ?? false} />
      ) : statementParam && !activeStatement ? (
        <Text as="p" type="supporting" role="status">
          {bankCatalog === null ? "Chargement du relevé…" : "Ce relevé bancaire est introuvable ou indisponible."}
        </Text>
      ) : <>

      {!loading && transactions.length > 0 && (
        <>
          <div className="mb-4 flex flex-col gap-2.5 border-y border-black/[0.07] py-2.5 xl:flex-row xl:items-center">
            <div className="relative min-w-0 flex-1 xl:max-w-[320px]">
              <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8B929D]" />
              <input
                type="search"
                name="transaction-search"
                autoComplete="off"
                aria-label="Rechercher un mouvement"
                value={filterDesc}
                onChange={event => setFilterDesc(event.target.value)}
                onKeyDown={event => { if (event.key === "Escape") setFilterDesc(""); }}
                placeholder="Libellé, fournisseur ou référence…"
                className="h-9 w-full rounded-lg border border-transparent bg-[#F3F4F5] pl-9 pr-9 text-[11.5px] text-[#1A1A2E] placeholder:text-[#8B929D] hover:bg-[#ECEEF0] focus-visible:border-gold focus-visible:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/20"
              />
              {filterDesc && (
                <button type="button" onClick={() => setFilterDesc("")} aria-label="Effacer la recherche" className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#8B929D] hover:bg-black/[0.05] hover:text-[#374151] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30">
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>

          {currencyOptions.length > 1 && (
            <div className="w-full sm:w-auto">
              <label htmlFor="transactions-currency" className="sr-only">Devise des mouvements</label>
              <select id="transactions-currency" className="h-11 w-full rounded-lg border border-[#D7DADF] bg-white px-3 text-[12px] font-medium text-[#374151] sm:h-9 sm:w-[110px]" value={activeCurrency} onChange={event => setSelectedCurrency(event.target.value)}>
                {currencyOptions.map(currency => <option key={currency} value={currency}>{currency}</option>)}
              </select>
            </div>
          )}
          <div className="w-full sm:w-auto">
            <label htmlFor="transactions-month" className="sr-only">Mois des mouvements bancaires</label>
            <select id="transactions-month" className="h-11 w-full rounded-lg border border-[#D7DADF] bg-white px-3 text-[12px] font-medium text-[#374151] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold sm:h-9 sm:w-[150px]" value={selectedMonth} onChange={event => setSelectedMonth(event.target.value)}>
              <option value="all">Tous les mois</option>
              {monthOptions.map(month => <option key={month.value} value={month.value}>{month.label}</option>)}
            </select>
          </div>
          <div className="w-full sm:w-auto">
            <label htmlFor="transactions-year" className="sr-only">Année des transactions</label>
            <select id="transactions-year" className="h-11 w-full rounded-lg border border-[#D7DADF] bg-white px-3 text-[12px] font-medium text-[#374151] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold sm:h-9 sm:w-[150px]" value={selectedYear} onChange={event => setSelectedYear(event.target.value)}>
              <option value="all">Toutes les années</option>
              {yearOptions.map(year => <option key={year} value={year}>{year}</option>)}
            </select>
          </div>

            <button type="button" aria-expanded={filtersOpen} aria-controls="transaction-filters" onClick={() => setFiltersOpen(!filtersOpen)} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-black/10 px-3 text-[12px] text-[#4B5563] hover:bg-[#F8F9FB]">
              <SlidersHorizontal size={14} /> Filtres{hasAdvancedFilter ? " actifs" : ""}
            </button>

            <div className="flex items-center gap-1.5 xl:ml-auto">
              <span className="whitespace-nowrap text-[10.5px] text-[#9CA3AF]">{filtered.length} mouvement{filtered.length !== 1 ? "s" : ""}</span>
              {hasFilter && (
                <button type="button" onClick={() => { setFilterDesc(""); setFilterCat("Toutes"); setFilterAmount(""); setActionFilter(null); }} aria-label="Effacer tous les filtres" title="Effacer les filtres" className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-[#7B828D] hover:bg-[#F1F2F4] hover:text-[#20252D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30">
                  <X size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          {filtersOpen && (
            <div id="transaction-filters" className="mb-4 flex flex-wrap gap-2 rounded-lg bg-[#F8F9FB] p-3">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 xl:flex-nowrap">
              <label className="min-w-[180px] flex-1 xl:max-w-[220px]">
                <span className="sr-only">Filtrer par catégorie</span>
                <select
                  className="h-9 w-full rounded-lg border border-black/[0.09] bg-white px-2.5 text-[10.5px] text-[#4B5563] shadow-[0_1px_1px_rgba(13,21,38,0.03)] focus-visible:border-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/20"
                  value={filterCat}
                  onChange={event => setFilterCat(event.target.value)}
                >
                  {allFilterCats.map(category => <option key={category}>{category}</option>)}
                </select>
              </label>
              <label className="min-w-[120px] flex-1 xl:max-w-[150px]">
                <span className="sr-only">Filtrer par montant</span>
                <input
                  inputMode="decimal"
                  className="h-9 w-full rounded-lg border border-black/[0.09] bg-white px-2.5 text-[10.5px] text-[#4B5563] placeholder:text-[#8B929D] shadow-[0_1px_1px_rgba(13,21,38,0.03)] focus-visible:border-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/20"
                  placeholder="Montant…"
                  value={filterAmount}
                  onChange={event => setFilterAmount(event.target.value)}
                />
              </label>
            </div>

              <label>
                <span className="sr-only">Action à effectuer</span>
                <select value={actionFilter ?? ""} onChange={event => setActionFilter((event.target.value || null) as BankActionFilter)} className="h-9 rounded-lg border border-black/10 bg-white px-3 text-[11px] text-[#4B5563]">
                  <option value="">Toutes les actions</option>
                  <option value="income_unmatched">À rapprocher</option>
                  <option value="missing_document">Sans justificatif</option>
                  <option value="uncategorized">À catégoriser</option>
                </select>
              </label>
            </div>
          )}
        </>
      )}


      {loadError && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[12px] text-red-700">{loadError}</div>
      )}

      {activeStatement && !loading && !loadError && accountTransactions.length === 0 ? (
        <Text as="p" type="supporting" role="status">Aucun mouvement n’est rattaché à ce relevé.</Text>
      ) : reconciliationView ? (!loadError && (
        <TransactionReconciliation
          key={JSON.stringify([statementParam, selectedAccount, activeCurrency, selectedMonth, selectedYear, filterDesc, filterCat, filterAmount, actionFilter])}
          transactions={sorted} loading={loading || bankCatalog === null} revision={movementRevision}
          isPosted={isPosted}
          onDetails={transaction => { setError(null); setDetailTransaction(transaction); }}
          onSearch={setAllocationTransaction}
          onBook={openTransactionConfirmation}
          onSaveMetadata={saveTransactionMetadata}
          onSaved={load}
        />
      )) : !loading && !loadError && transactions.length === 0 && !activeBank ? (
        <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-white px-5 py-14 text-center">
          <NAVIGATION_ICONS.transactions size={32} className="mx-auto text-gold" />
          <h2 className="mt-3 text-[15px] font-semibold text-[#1A1A2E]">Commencez par importer un relevé bancaire</h2>
          <p className="mx-auto mt-1 max-w-md text-[11.5px] leading-relaxed text-[#6B7280]">Mohasib organisera les mouvements, détectera les rapprochements possibles et vous aidera à retrouver les pièces associées.</p>
          {entitlements.features.bank_import && (
            <button type="button" onClick={() => setBankImportOpen(true)} className="btn workspace-action-filled mt-4"><Upload size={13} /> Importer un relevé</button>
          )}
        </div>
      ) : (
      <div className="tbl overflow-x-auto">
        <table>
          <thead>
            <tr className="[&_th>button]:uppercase">
              <SortableTh sortKey="date" label="Date" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableTh sortKey="description" label="Description" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="w-[280px] max-w-[280px]" />
              {dossierId ? <SortableTh sortKey="amount" label="Montant" activeKey={sortKey} direction={sortDirection} onSort={handleSort} align="right" /> : <>
                <th>Référence</th>
                <SortableTh sortKey="debit" label="Sorties" activeKey={sortKey} direction={sortDirection} onSort={handleSort} align="right" />
                <SortableTh sortKey="credit" label="Entrées" activeKey={sortKey} direction={sortDirection} onSort={handleSort} align="right" />
                <th>Statut comptable</th>
              </>}
              <SortableTh sortKey="category" label="Catégorie" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <th>Facture associée</th>
              <th className="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={dossierId ? 6 : 9} className="loading-cell">Chargement...</td></tr>
            )}
            {!loading && filtered.length === 0 && (
              <tr><td colSpan={dossierId ? 6 : 9} className="text-center py-10 text-[#6B7280] text-[12px]">
                {hasFilter ? "Aucune transaction ne correspond à ces filtres" : activeBank ? "Aucun mouvement pour ce compte sur la période." : "Aucune transaction sur cette période"}
              </td></tr>
            )}
            {sorted.map((tx) => {
              const category = isUncategorized(tx) ? "" : tx.category ?? "";
              return (
                <tr key={tx.id}>
                  <td className="text-[#6B7280]">{fmtDate(tx.date)}</td>
                  <td className="w-[280px] max-w-[280px]">
                    <button type="button" onClick={() => { setError(null); setDetailTransaction(tx); }} className="block max-w-full truncate text-left hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold" title={tx.description}>{tx.description}</button>
                    <span className="mt-0.5 block text-[9.5px] text-[#9CA3AF]">{sourceLabel(tx.source)}</span>
                  </td>
                  {dossierId ? (
                    <td className={`text-right font-semibold ${tx.type === "income" ? "text-[#059669]" : "text-[#DC2626]"}`}>
                      {tx.type === "income" ? "+" : "−"}{fmt(Math.abs(Number(tx.amount)), tx.currency || "MAD")}
                    </td>
                  ) : <>
                    <td>{tx.bank_reference || tx.reference || "—"}</td>
                    <td className="text-right tabular-nums">{tx.type === "expense" ? fmt(Number(tx.amount), tx.currency) : "—"}</td>
                    <td className="text-right tabular-nums">{tx.type === "income" ? fmt(Number(tx.amount), tx.currency) : "—"}</td>
                    <td><Text type="supporting" weight={isPosted(tx) ? "semibold" : undefined}>
                      {isPosted(tx) ? "Comptabilisé" : tx.workflow_status === "reviewed" ? "À comptabiliser" : "À vérifier"}
                    </Text></td>
                  </>}
                  <td className="!py-1">
                    <Selector
                      label="Catégorie"
                      isLabelHidden
                      variant="ghost"
                      size="sm"
                      presentation="adaptive"
                      hasSearch
                      searchPlaceholder="Rechercher une catégorie…"
                      emptySearchText="Aucune catégorie trouvée"
                      placeholder="À catégoriser"
                      value={category}
                      options={category && !allFormCats.includes(category) ? [category, ...allFormCats] : allFormCats}
                      isDisabled={updatingCategoryId !== null}
                      isLoading={updatingCategoryId === tx.id}
                      containerClassName="w-fit max-w-full"
                      controlClassName={`!px-0 !py-0 !text-xs ${category ? "" : "[&_button>span]:font-semibold [&_button>span]:!text-red-800 [html[data-theme=dark]_&_button>span]:!text-red-300"}`}
                      renderValue={option => <Text type="supporting" color="primary" weight="semibold">{option.label}</Text>}
                      onChange={value => void updateTransactionCategory(tx, value, toast.error)}
                    />
                  </td>
                  <td>
                    {allocationSummaries[tx.id]?.invoiceCount ? (
                      <button type="button" onClick={() => setAllocationTransaction(tx)} className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-emerald-700 hover:underline"><ReceiptText size={11} /> {allocationSummaries[tx.id].invoiceCount} facture{allocationSummaries[tx.id].invoiceCount > 1 ? "s" : ""} rapprochée{allocationSummaries[tx.id].invoiceCount > 1 ? "s" : ""}</button>
                    ) : linkedDocumentCounts[tx.id] ? (
                      <button type="button" onClick={() => setAllocationTransaction(tx)} className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-emerald-700 hover:underline"><Paperclip size={11} /> {linkedDocumentCounts[tx.id]} justificatif{linkedDocumentCounts[tx.id] > 1 ? "s" : ""} associé{linkedDocumentCounts[tx.id] > 1 ? "s" : ""}</button>
                    ) : (
                      <span className="text-[10.5px] text-[#9CA3AF]">{tx.invoice_not_required && canReviewWithoutInvoice(tx) ? "Vérifiée sans facture" : "Aucune facture associée"}</span>
                    )}
                    {Number(allocationSummaries[tx.id]?.total ?? 0) > 0 && isUnmatched(tx) && (
                      <span className="mt-0.5 block text-[10px] text-amber-700">Rapprochement partiel</span>
                    )}
                  </td>
                  <td>
                    <div className="flex flex-wrap justify-end gap-2">
                      {isUnmatched(tx) && !isInternalTransfer(tx) && (
                        <button type="button" data-permission="accounting:create" onClick={() => setAllocationTransaction(tx)} className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50"><Link2 size={12} /> Rapprocher</button>
                      )}
                      {(canReviewWithoutInvoice(tx) || (!isUncategorized(tx) && !isUnmatched(tx))) && (
                        <button type="button" onClick={() => { setError(null); setDetailTransaction(tx); }} className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6B7280] hover:text-[#1A1A2E]">{needsAction(tx) ? "Vérifier" : "Voir le détail"} <ChevronRight size={12} /></button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
      </>}


    </div>
  );
}
