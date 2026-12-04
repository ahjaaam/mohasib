import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { authorizePermission } from "@/lib/api-permissions";
import { logAudit } from "@/lib/audit";
import { getRequestMeta } from "@/lib/request-meta";
import { getCustomerReceivables } from "@/lib/customer-receivables.server";
import { receivablesToday } from "@/lib/customer-receivables";
import { isRecognizedInternalTransfer } from "@/lib/bank-workspace";
import { resolveAccountOwnerId } from "@/lib/account-owner";

type AllocationInput = {
  document_type: "client_invoice" | "supplier_document";
  document_id: string;
  amount: number;
};

function normalise(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function daysBetween(a: string, b: string) {
  return Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 86_400_000;
}

function candidateScore(input: {
  transactionAmount: number;
  transactionDate: string;
  transactionDescription: string;
  transactionReference?: string | null;
  remaining: number;
  documentDate?: string | null;
  documentReference?: string | null;
  counterparty?: string | null;
  counterpartyKind: "client" | "supplier";
}) {
  const evidence: string[] = [];
  let score = 0;
  if (Math.abs(input.transactionAmount - input.remaining) <= 0.01) {
    score += 60;
    evidence.push("Même montant");
  }

  const transactionText = normalise(`${input.transactionDescription} ${input.transactionReference ?? ""}`);
  const reference = normalise(input.documentReference);
  if (reference && transactionText.includes(reference)) {
    score += 25;
    evidence.push("Référence retrouvée");
  }

  const counterparty = normalise(input.counterparty);
  if (counterparty.length >= 3 && transactionText.includes(counterparty)) {
    score += 20;
    evidence.push(input.counterpartyKind === "client" ? "Client reconnu" : "Fournisseur reconnu");
  }

  if (input.documentDate) {
    const days = daysBetween(input.transactionDate, input.documentDate);
    if (days <= 7) {
      score += 10;
      evidence.push("Date proche");
    } else if (days <= 45) {
      score += 5;
      evidence.push("Date cohérente");
    }
  }

  return { score: Math.min(score, 100), evidence };
}

type Supabase = Awaited<ReturnType<typeof createClient>>;
type Movement = {
  id: string;
  user_id: string;
  dossier_id: string | null;
  type: "income" | "expense";
  amount: number;
  date: string;
  description: string;
  category: string | null;
  currency: string | null;
  reference: string | null;
  bank_reference: string | null;
  invoice_id: string | null;
  receipt_id: string | null;
  vat_evidence_receipt_id: string | null;
  workflow_status: string | null;
  counterpart_account: string | null;
};

const movementFields = "id,user_id,dossier_id,type,amount,date,description,category,currency,reference,bank_reference,invoice_id,receipt_id,vat_evidence_receipt_id,workflow_status,counterpart_account";
type CandidateDocument = {
  document_type: AllocationInput["document_type"];
  document_id: string;
  label: string;
  counterparty: string;
  document_date: string;
  matchDate: string | null;
  matchReference: string | null;
  total: number;
  paid: number;
  remaining: number;
};
type Receipt = {
  id: string;
  file_name: string | null;
  created_at: string;
  transaction_id: string | null;
  document_area: string | null;
  ocr_data: Partial<Record<"invoice_number" | "receipt_number" | "vendor_name" | "vendor" | "date" | "due_date" | "currency", string>
    & Record<"amount" | "montant_paye", string | number>> | null;
};
const receiptFields = "id,file_name,ocr_data,created_at,transaction_id,document_area";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadCandidates(db: Supabase, scope: Movement, movements: Movement[]): Promise<{
  invoiceError: string | null;
  income: CandidateDocument[];
  expense: CandidateDocument[];
}> {
  const needsSupplierDocuments = movements.some(movement => movement.type === "expense");
  const receiptQuery = db.from("receipts").select(receiptFields).eq("user_id", scope.user_id);
  const [receivables, receipts] = await Promise.all([
    movements.some(movement => movement.type === "income")
      ? getCustomerReceivables(scope.dossier_id)
      : null,
    needsSupplierDocuments
      ? (scope.dossier_id ? receiptQuery.eq("dossier_id", scope.dossier_id) : receiptQuery.is("dossier_id", null))
        .order("created_at", { ascending: false }).limit(250)
      : null,
  ]);
  if (receipts?.error) throw receipts.error;
  return {
    invoiceError: receivables && "message" in receivables ? receivables.message : null,
    income: (receivables && "invoices" in receivables ? receivables.invoices : [])
      .filter(invoice => invoice.remaining > 0.009)
      .map(invoice => ({
        document_type: "client_invoice" as const,
        document_id: invoice.id,
        label: invoice.invoice_number,
        counterparty: invoice.clients?.name ?? "Client",
        document_date: invoice.issue_date,
        matchDate: invoice.due_date ?? invoice.issue_date,
        matchReference: invoice.invoice_number,
        total: invoice.total,
        paid: invoice.received,
        remaining: invoice.remaining,
      })),
    expense: ((receipts?.data ?? []) as Receipt[]).flatMap((receipt): CandidateDocument[] => {
      const ocr = receipt.ocr_data;
      const total = Math.abs(Number(ocr?.amount ?? 0));
      const paid = Number(ocr?.montant_paye ?? 0);
      const remaining = Math.max(total - paid, 0);
      if (!(remaining > 0.009) || String(ocr?.currency ?? "MAD").toUpperCase() !== "MAD") return [];
      const reference = ocr?.invoice_number || ocr?.receipt_number || null;
      return [{
        document_type: "supplier_document" as const,
        document_id: receipt.id,
        label: String(reference || receipt.file_name || "Document fournisseur"),
        counterparty: String(ocr?.vendor_name || ocr?.vendor || "Fournisseur"),
        document_date: String(ocr?.date ?? receipt.created_at?.slice(0, 10) ?? ""),
        matchDate: ocr?.due_date || ocr?.date || null,
        matchReference: reference,
        total, paid, remaining,
      }];
    }),
  };
}

export async function GET(req: NextRequest) {
  try {
    const transactionId = req.nextUrl.searchParams.get("transaction_id");
    const requestedIds = req.nextUrl.searchParams.get("transaction_ids");
    const batch = requestedIds !== null;
    const ids = [...new Set(batch ? requestedIds.split(",") : transactionId ? [transactionId] : [])];
    if (!ids.length || ids.length > 10 || ids.some(id => !uuid.test(id))) {
      return NextResponse.json({ error: "Identifiants de mouvements invalides." }, { status: 400 });
    }

    const db = await createClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return NextResponse.json({ error: "Connectez-vous pour accéder au rapprochement." }, { status: 401 });
    if (batch) {
      const permission = await authorizePermission("accounting", "read");
      if (permission.response) return permission.response;
    }
    const query = db.from("transactions").select(movementFields).in("id", ids);
    const { data, error } = await (batch
      ? query.eq("user_id", await resolveAccountOwnerId(user.id)).is("dossier_id", null)
      : query);
    if (error) throw error;
    const movements = (data ?? []) as Movement[];
    if (!batch) {
      if (!movements.length) return NextResponse.json({ error: "Mouvement introuvable." }, { status: 404 });
      const permission = await authorizePermission("accounting", "create", { dossierId: movements[0].dossier_id });
      if (permission.response) return permission.response;
    }
    if (!movements.length) return NextResponse.json({ movements: [] });

    const { data: payments, error: paymentError } = await db.from("invoice_payments")
      .select("id,transaction_id,montant,invoice_id,inbox_item_id")
      .in("transaction_id", movements.map(movement => movement.id)).eq("allocation_status", "confirmed");
    if (paymentError) throw paymentError;

    const invoiceIds = [...new Set([
      ...movements.map(movement => movement.invoice_id), ...(payments ?? []).map(payment => payment.invoice_id),
    ].filter((id): id is string => Boolean(id)))];
    const receiptIds = [...new Set([
      ...movements.flatMap(movement => [movement.receipt_id, movement.vat_evidence_receipt_id]),
      ...(payments ?? []).map(payment => payment.inbox_item_id),
    ].filter((id): id is string => Boolean(id)))];
    const today = receivablesToday();
    const canMatch = (movement: Movement) =>
      (movement.currency || "MAD").toUpperCase() === "MAD" && movement.date <= today
      && (movement.type === "expense" || movement.workflow_status !== "posted" || movement.counterpart_account === "4497")
      && !isRecognizedInternalTransfer(movement);
    const needsCandidates = movements.filter(movement => canMatch(movement)
      && Math.abs(Number(movement.amount)) - (payments ?? [])
        .filter(payment => payment.transaction_id === movement.id)
        .reduce((total, payment) => total + Number(payment.montant), 0) > 0.009);
    const [invoices, receipts, attachments, pool] = await Promise.all([
      invoiceIds.length ? db.from("invoices").select("id,invoice_number,issue_date,clients(name)").in("id", invoiceIds) : null,
      receiptIds.length ? db.from("receipts").select(receiptFields).in("id", receiptIds) : null,
      batch ? db.from("receipts").select(receiptFields).in("transaction_id", movements.map(movement => movement.id)) : null,
      loadCandidates(db, movements[0], needsCandidates),
    ]);
    if (invoices?.error || receipts?.error || attachments?.error) throw (invoices?.error ?? receipts?.error ?? attachments?.error);
    if (!batch && pool.invoiceError) return NextResponse.json({ error: pool.invoiceError }, { status: 409 });

    const linkedReceipts = new Map(([
      ...(receipts?.data ?? []), ...(attachments?.data ?? []),
    ] as Receipt[]).map(receipt => [receipt.id, receipt]));
    const results = movements.map(movement => {
      const allocations = (payments ?? []).filter(payment => payment.transaction_id === movement.id).map(payment => {
        const invoice = invoices?.data?.find(item => item.id === payment.invoice_id);
        const receipt = payment.inbox_item_id ? linkedReceipts.get(payment.inbox_item_id) : undefined;
        return {
          id: payment.id,
          amount: Number(payment.montant),
          document_type: payment.invoice_id ? "client_invoice" : "supplier_document",
          document_id: payment.invoice_id ?? payment.inbox_item_id,
          label: invoice ? [invoice.invoice_number, (invoice.clients as unknown as { name?: string } | null)?.name].filter(Boolean).join(" · ")
            : receiptLabel(receipt) ?? (payment.invoice_id ? "Facture client" : payment.inbox_item_id ? "Document fournisseur" : "Règlement confirmé"),
          document_date: invoice?.issue_date ?? receipt?.ocr_data?.date ?? null,
          document_area: receipt?.document_area ?? null,
        };
      });
      const allocatedTotal = allocations.reduce((sum, item) => sum + item.amount, 0);
      const amount = Math.abs(Number(movement.amount));
      const remaining = Math.max(amount - allocatedTotal, 0);
      const candidates = canMatch(movement) && remaining > 0.009
        ? pool[movement.type].map(({ matchDate, matchReference, ...document }) => ({
          ...document,
          ...candidateScore({
            transactionAmount: remaining,
            transactionDate: movement.date,
            transactionDescription: movement.description,
            transactionReference: [movement.reference, movement.bank_reference].filter(Boolean).join(" "),
            remaining: document.remaining,
            documentDate: matchDate,
            documentReference: matchReference,
            counterparty: document.counterparty,
            counterpartyKind: movement.type === "income" ? "client" : "supplier",
          }),
        })).sort((a, b) => b.score - a.score || b.document_date.localeCompare(a.document_date))
        : [];
      const best = candidates[0];
      const suggestion = best && best.score >= 60 && (!candidates[1] || best.score > candidates[1].score) ? best : null;
      const result = {
        transaction: { id: movement.id, type: movement.type, amount, date: movement.date, description: movement.description },
        allocated_total: allocatedTotal,
        remaining,
        allocations,
      };
      if (!batch) return { ...result, candidates, suggested_document_id: suggestion?.document_id ?? null };

      const legacyInvoice = invoices?.data?.find(invoice => invoice.id === movement.invoice_id
        && !allocations.some(allocation => allocation.document_id === invoice.id));
      const linkedDocuments = [...linkedReceipts.values()]
        .filter(receipt => (receipt.transaction_id === movement.id || receipt.id === movement.receipt_id
          || receipt.id === movement.vat_evidence_receipt_id) && !allocations.some(allocation => allocation.document_id === receipt.id))
        .map(receipt => ({
          document_type: "supplier_document", document_id: receipt.id,
          label: receiptLabel(receipt) ?? "Justificatif", document_date: receipt.ocr_data?.date ?? null,
          document_area: receipt.document_area, amount: null,
        }));
      return {
        ...result,
        linked_documents: [
          ...(legacyInvoice ? [{
            document_type: "client_invoice", document_id: legacyInvoice.id, label: legacyInvoice.invoice_number,
            document_date: legacyInvoice.issue_date, amount: null,
          }] : []),
          ...linkedDocuments,
        ],
        can_match: canMatch(movement),
        suggestion: legacyInvoice ? null : suggestion,
        suggestion_error: movement.type === "income" && needsCandidates.includes(movement) ? pool.invoiceError : null,
      };
    });
    const headers = { "Cache-Control": "private, no-store" };
    if (batch) return NextResponse.json({ movements: results }, { headers });
    let existingPayments = [];
    if (movements[0].type === "income" && canMatch(movements[0]) && req.nextUrl.searchParams.has("include_existing_payments")) {
      const { data, error } = await db.rpc("link_bank_receipt_payment", { p_transaction: movements[0].id });
      if (error) throw error;
      existingPayments = data ?? [];
    }
    return NextResponse.json({ ...results[0], existing_payments: existingPayments }, { headers });
  } catch (error) {
    console.error("[payment-allocations GET]", error);
    return NextResponse.json({ error: "Impossible de charger le rapprochement." }, { status: 500 });
  }
}

function receiptLabel(receipt?: Receipt) {
  return receipt && String(receipt.ocr_data?.invoice_number || receipt.ocr_data?.receipt_number
    || receipt.ocr_data?.vendor_name || receipt.ocr_data?.vendor || receipt.file_name || "Document fournisseur");
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const transactionId = String(body.transaction_id ?? "");
    const existingPaymentId = String(body.existing_payment_id ?? "");
    const requestId = String(body.request_id ?? "");
    if (existingPaymentId ? !uuid.test(existingPaymentId) : !uuid.test(requestId)) {
      return NextResponse.json({ error: "Identifiant de règlement requis." }, { status: 400 });
    }
    const allocations = Array.isArray(body.allocations) ? body.allocations as AllocationInput[] : [];
    if (!transactionId || (!existingPaymentId && allocations.length === 0) || (existingPaymentId && allocations.length > 0)) {
      return NextResponse.json({ error: "Transaction et affectations requises" }, { status: 400 });
    }
    if (allocations.some(item =>
      !["client_invoice", "supplier_document"].includes(item.document_type)
      || !item.document_id
      || !/^\d{1,10}(?:\.\d{1,2})?$/.test(String(item.amount))
      || Number(item.amount) <= 0
    )) {
      return NextResponse.json({ error: "Affectation invalide" }, { status: 400 });
    }

    const { data: transaction } = await supabase
      .from("transactions")
      .select("id,user_id,dossier_id,type,amount,description")
      .eq("id", transactionId)
      .single();
    if (!transaction) return NextResponse.json({ error: "Transaction introuvable" }, { status: 404 });

    const permission = await authorizePermission("accounting", "create", { dossierId: transaction.dossier_id });
    if (permission.response) return permission.response;

    const { data, error } = existingPaymentId
      ? await supabase.rpc("link_bank_receipt_payment", { p_transaction: transactionId, p_payment: existingPaymentId })
      : await supabase.rpc("confirm_payment_allocations", {
      p_transaction_id: transactionId,
      p_allocations: allocations.map(item => ({
        document_type: item.document_type,
        document_id: item.document_id,
        amount: Number(item.amount),
      })),
      p_match_method: "manual",
      p_request_id: requestId,
    });
    if (error) {
      const messages: Record<string, string> = {
        payment_request_conflict: "Cette demande de règlement a déjà été utilisée.",
        period_locked: "La période comptable est verrouillée.",
        allocation_currency_or_date_invalid: "Le rapprochement exige un mouvement en MAD à une date échue.",
        allocation_exceeds_transaction: "Le total affecté dépasse le montant restant de la transaction.",
        allocation_exceeds_document: "Un montant affecté dépasse le solde du document.",
        client_invoice_requires_income: "Une facture client doit être liée à un encaissement.",
        supplier_document_requires_expense: "Une facture fournisseur doit être liée à un décaissement.",
        duplicate_document_allocation: "Le même document ne peut être sélectionné deux fois.",
        bank_receipt_invoice_posting_required: "Comptabilisez la facture avant d’affecter cet encaissement.",
        bank_receipt_suspense_unavailable: "Ce mouvement ne dispose plus d’un solde comptabilisé en attente.",
        bank_receipt_payment_link_unavailable: "Ce règlement ne peut plus être lié à ce mouvement. Actualisez le rapprochement.",
        bank_receipt_link_existing_payment: "Ce règlement existe déjà. Sélectionnez-le dans les règlements enregistrés.",
      };
      const known = Object.keys(messages).find(key => error.message.includes(key));
      return NextResponse.json({ error: known ? messages[known] : error.message }, { status: 400 });
    }

    if (data?.replayed) return NextResponse.json({ success: true, result: data });

    await logAudit({
      userId: user.id,
      userEmail: user.email ?? null,
      dossierId: transaction.dossier_id,
      action: "ALLOCATE_PAYMENT",
      entityType: "transaction",
      entityId: transaction.id,
      entityLabel: transaction.description,
      newValues: data as any,
      changedFields: ["payment_allocations"],
      ...getRequestMeta(req),
    });

    return NextResponse.json({ success: true, result: data });
  } catch (error: any) {
    console.error("[payment-allocations POST]", error);
    return NextResponse.json({ error: error.message ?? String(error) }, { status: 500 });
  }
}
