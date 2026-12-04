import { z } from "zod";

export const statementCurrency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/);

export const bankAccountDetails = z.object({
  bankName: z.string().trim().max(120),
  accountReference: z.string().trim().toUpperCase()
    .transform(value => value.replace(/[\s.-]/g, ""))
    .pipe(z.string().regex(/^[A-Z0-9]{4,40}$/)),
  currency: statementCurrency,
});

export const bankAccountKey = z.string().regex(/^[a-f0-9]{64}$/);

export const statementClosingDetails = z.object({
  closingBalance: z.string().trim().regex(/^-?\d{1,13}(?:[.,]\d{1,2})?$/)
    .transform(value => Number(value.replace(",", "."))),
  closingDate: z.iso.date(),
});

export const bankStatementDetails = bankAccountDetails.extend(statementClosingDetails.shape);

export type BankStatementDetailsInput = z.input<typeof bankStatementDetails>;

export function extractStatementDetails(value: unknown): Partial<BankStatementDetailsInput> & { openingBalance?: string } {
  const input = z.object({
    bankName: z.string().trim().min(1).max(120).nullish(),
    accountReference: z.string().trim().min(4).max(80).nullish(),
    currency: z.string().nullish(),
    openingBalance: z.union([z.string(), z.number()]).nullish(),
    closingBalance: z.union([z.string(), z.number()]).nullish(),
    closingDate: z.string().nullish(),
  }).partial().safeParse(value);
  if (!input.success) return {};
  const { bankName, accountReference, currency, openingBalance, closingBalance, closingDate } = input.data;
  return {
    bankName: bankName ?? undefined,
    accountReference: accountReference ?? undefined,
    currency: statementCurrency.safeParse(currency).data,
    ...(openingBalance == null ? {} : { openingBalance: String(openingBalance) }),
    closingBalance: closingBalance == null ? undefined : String(closingBalance),
    closingDate: z.iso.date().safeParse(closingDate).data,
  };
}
