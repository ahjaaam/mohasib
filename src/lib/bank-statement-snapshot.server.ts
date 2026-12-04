import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { bankAccountKey, bankStatementDetails } from "@/lib/bank-statement-details";

export const statementAccount = z.object({
  companyId: z.uuid(),
  accountKey: bankAccountKey,
  accountName: z.string(),
  bankName: z.string().nullable(),
  currency: bankStatementDetails.shape.currency,
});

export const statementSnapshot = statementAccount.extend({
  closingBalance: z.number(),
  closingDate: z.iso.date(),
});

export function makeStatementSnapshot(companyId: string, details: z.output<typeof bankStatementDetails>) {
  const { accountReference, bankName, currency, closingBalance, closingDate } = details;
  return {
    companyId,
    accountKey: createHash("sha256").update(`${currency}:${accountReference}`).digest("hex"),
    accountName: `Compte •••• ${accountReference.slice(-4)}`,
    bankName: bankName || null,
    currency,
    closingBalance,
    closingDate,
  };
}
