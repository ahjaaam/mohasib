"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { formatDateInTimeZone } from "@/lib/dashboard-deadlines";
import { getTreasuryAccess } from "@/lib/treasury-access.server";
import { bankStatementDetails, type BankStatementDetailsInput } from "@/lib/bank-statement-details";
import { makeStatementSnapshot, statementAccount, statementSnapshot } from "@/lib/bank-statement-snapshot.server";
import { can } from "@/lib/rbac";

const identity = {
  id: z.uuid(),
  updatedAt: z.iso.datetime({ offset: true }).optional(),
};
const money = z.string().trim().regex(/^-?\d{1,13}(?:[.,]\d{1,2})?$/)
  .transform(value => Number(value.replace(",", ".")));
const movementInput = z.object({
  ...identity,
  accountId: z.uuid(),
  label: z.string().trim().min(1).max(160),
  day: z.iso.date(),
  direction: z.enum(["in", "out"]),
  amount: money.refine(value => value > 0),
});

const unavailable = "Modification indisponible. Vérifiez vos droits d’accès.";
const conflict = "Les données ont changé. Actualisez la page avant de réessayer.";
const today = () => formatDateInTimeZone(new Date(), "Africa/Casablanca");
const nextVersion = (previous?: string) =>
  new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString();

function saved() {
  revalidatePath("/tresorerie/prevision");
  return { error: null };
}

export async function recoverStatementBalance(documentId: string, input?: BankStatementDetailsInput) {
  const access = await getTreasuryAccess();
  if (access.kind !== "allowed" || !access.canWrite || !z.uuid().safeParse(documentId).success
    || !await can({ userId: access.userId, companyId: access.companyId, scope: "business" }, "document", "read")) {
    return { error: unavailable };
  }
  const document = () => access.db.from("company_documents").select("created_at,treasury_statement")
    .eq("id", documentId).eq("user_id", access.ownerId).is("dossier_id", null).eq("document_category", "Relevé bancaire")
    .maybeSingle();
  let { data: archive } = await document();
  if (!archive) return { error: "Relevé archivé introuvable." };
  if (!statementSnapshot.safeParse(archive.treasury_statement).success) {
    const parsed = bankStatementDetails.safeParse(input);
    if (!parsed.success || parsed.data.closingDate > today()) {
      return { error: "Vérifiez la référence, la devise, le solde et la date de clôture." };
    }
    const snapshot = makeStatementSnapshot(access.companyId, parsed.data);
    const association = statementAccount.safeParse(archive.treasury_statement).data;
    if (archive.treasury_statement && (!association || association.companyId !== access.companyId
      || association.accountKey !== snapshot.accountKey)) {
      return { error: "Utilisez la référence et la devise du compte associé au relevé." };
    }
    // Claim one set of details per document so a retry uses the same values.
    const claim = await access.db.from("company_documents")
      .update({ treasury_statement: { ...snapshot, accountName: association?.accountName ?? snapshot.accountName } })
      .eq("id", documentId).eq("user_id", access.ownerId).is("dossier_id", null).eq("document_category", "Relevé bancaire")
      .is("treasury_statement->>closingDate", null).select("created_at,treasury_statement").maybeSingle();
    if (claim.error) return { error: "Impossible d’enregistrer les informations du relevé." };
    archive = claim.data ?? (await document()).data;
  }
  const snapshot = statementSnapshot.safeParse(archive?.treasury_statement);
  if (!archive || !snapshot.success || snapshot.data.companyId !== access.companyId) return { error: unavailable };
  const { accountKey, accountName, bankName, currency, closingBalance, closingDate } = snapshot.data;
  const values = {
    current_balance: closingBalance, balance_as_of: closingDate, updated_at: archive.created_at,
  };
  const insert = await access.db.from("treasury_accounts").upsert({
    ...values, name: accountName, company_id: access.companyId, statement_account_key: accountKey,
    account_type: "bank", currency, bank_name: bankName, created_by: access.userId,
  }, { onConflict: "company_id,statement_account_key", ignoreDuplicates: true });
  if (insert.error) return { error: "Impossible de mettre à jour le solde. Réessayez depuis le même relevé." };

  const update = await access.db.from("treasury_accounts")
    .update(values)
    .eq("company_id", access.companyId).eq("statement_account_key", accountKey)
    .or(`balance_as_of.is.null,balance_as_of.lt.${closingDate},and(balance_as_of.eq.${closingDate},updated_at.lt.${archive.created_at})`);
  if (update.error) return { error: "Impossible de mettre à jour le solde. Réessayez depuis le même relevé." };

  revalidatePath("/tresorerie");
  return saved();
}

export async function saveExpectedMovement(input: z.input<typeof movementInput>) {
  const parsed = movementInput.safeParse(input);
  if (!parsed.success || parsed.data.day < today()) {
    return { error: "Vérifiez le compte, le libellé, le montant et choisissez une date à partir d’aujourd’hui." };
  }
  const access = await getTreasuryAccess();
  if (access.kind !== "allowed" || !access.canWrite) return { error: unavailable };

  const { id, updatedAt, accountId, label, day, direction, amount } = parsed.data;
  const { data: account } = await access.db.from("treasury_accounts").select("id")
    .eq("id", accountId).eq("company_id", access.companyId).eq("account_type", "bank")
    .eq("is_active", true).maybeSingle();
  if (!account) return { error: "Compte bancaire indisponible." };

  const table = access.db.from("treasury_expected_movements");
  const values = { account_id: accountId, label, expected_on: day, direction, amount };
  if (updatedAt) {
    const result = await table.update({ ...values, updated_at: nextVersion(updatedAt) })
      .eq("id", id).eq("company_id", access.companyId).eq("updated_at", updatedAt)
      .is("removed_at", null).select("id").maybeSingle();
    if (result.error) return { error: "Impossible d’enregistrer le mouvement prévu." };
    return result.data ? saved() : { error: conflict };
  }

  const result = await table.insert({ ...values, id, company_id: access.companyId, created_by: access.userId });
  if (!result.error) return saved();
  if (result.error.code === "23505") {
    const { data } = await table.select("id").eq("id", id).eq("company_id", access.companyId)
      .eq("created_by", access.userId).is("removed_at", null).match(values).maybeSingle();
    if (data) return saved();
  }
  return { error: "Impossible d’ajouter le mouvement prévu." };
}

export async function removeExpectedMovement(input: { id: string; updatedAt: string }) {
  const parsed = z.object({ id: identity.id, updatedAt: z.iso.datetime({ offset: true }) }).safeParse(input);
  if (!parsed.success) return { error: conflict };
  const access = await getTreasuryAccess();
  if (access.kind !== "allowed" || !access.canWrite) return { error: unavailable };

  const timestamp = nextVersion(parsed.data.updatedAt);
  const result = await access.db.from("treasury_expected_movements")
    .update({ removed_at: timestamp, updated_at: timestamp })
    .eq("id", parsed.data.id).eq("company_id", access.companyId).eq("updated_at", parsed.data.updatedAt)
    .is("removed_at", null).select("id").maybeSingle();
  if (result.error) return { error: "Impossible de retirer le mouvement prévu." };
  return result.data ? saved() : { error: conflict };
}
