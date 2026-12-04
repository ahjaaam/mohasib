type BankMovement = {
  type: string;
  amount: number | string;
  category?: string | null;
  vat_status?: string | null;
  invoice_not_required?: boolean;
};

export const INTERNAL_TRANSFER_CATEGORY = "Transfert interne";

const UNCATEGORIZED_LABELS = new Set(["", "income", "expense", "revenu", "autre revenu", "autre depense"]);

function normalized(value: unknown) {
  return String(value ?? "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr");
}

export function isBankMovementUncategorized(movement: Pick<BankMovement, "category">) {
  return UNCATEGORIZED_LABELS.has(normalized(movement.category));
}

export function bankExpenseCategory(movement: Pick<BankMovement, "category">) {
  return isBankMovementUncategorized(movement) ? "À catégoriser" : movement.category!.trim();
}

export function isRecognizedInternalTransfer(movement: Pick<BankMovement, "category">) {
  const category = normalized(movement.category);
  return category.includes("transfert interne") || category.includes("virement interne");
}

export function canReviewWithoutInvoice(movement: Pick<BankMovement, "category" | "type">) {
  return isRecognizedInternalTransfer(movement)
    || (movement.type === "expense" && ["banque", "charges bancaires"].includes(normalized(movement.category)));
}

export function isTransactionAwaitingInvoice(movement: BankMovement, allocatedTotal: number) {
  if (movement.invoice_not_required && canReviewWithoutInvoice(movement)) return false;
  return Number(allocatedTotal) < Math.abs(Number(movement.amount)) - 0.01;
}

export function transactionNeedsAttention(movement: BankMovement, allocatedTotal: number) {
  return isBankMovementUncategorized(movement) || isTransactionAwaitingInvoice(movement, allocatedTotal);
}

export function isIncomeAwaitingReconciliation(
  movement: Pick<BankMovement, "type" | "amount">,
  allocatedTotal: number,
) {
  return movement.type === "income"
    && Number(allocatedTotal) < Math.abs(Number(movement.amount)) - 0.01;
}

export function isOutgoingMovementWithoutAttachedEvidence(
  movement: Pick<BankMovement, "type" | "vat_status">,
  linkedDocumentCount: number,
) {
  return movement.type === "expense"
    && movement.vat_status === "pending_evidence"
    && linkedDocumentCount === 0;
}
