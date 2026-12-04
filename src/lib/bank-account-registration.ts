import { z } from "zod";
import { bankAccountDetails } from "./bank-statement-details";

export const MOROCCAN_BANKS = [
  "Al Barid Bank",
  "Al Akhdar Bank",
  "Attijariwafa Bank",
  "Bank Al Yousr",
  "Bank Assafa",
  "Bank of Africa (BMCE)",
  "Banque Populaire (BCP)",
  "BMCI",
  "BTI Bank",
  "CFG Bank",
  "CIH Bank",
  "Crédit Agricole du Maroc",
  "Crédit du Maroc",
  "Saham Bank",
  "Umnia Bank",
] as const;

export const BANK_REFERENCE_MAX_DIGITS = 23;
export const BANK_REFERENCE_LIMIT_MESSAGE = `La référence ne doit pas dépasser ${BANK_REFERENCE_MAX_DIGITS} chiffres.`;

export function exceedsBankReferenceLimit(reference: string) {
  return reference.replace(/\D/g, "").length > BANK_REFERENCE_MAX_DIGITS;
}

export const bankAccountRegistration = bankAccountDetails.extend({
  name: z.string().trim().min(1, "Saisissez le nom du compte.").max(120, "Le nom du compte est trop long."),
  bankName: z.enum(MOROCCAN_BANKS, { error: "Sélectionnez une banque dans la liste." }),
  accountReference: bankAccountDetails.shape.accountReference.refine(
    reference => !exceedsBankReferenceLimit(reference),
    BANK_REFERENCE_LIMIT_MESSAGE,
  ),
});
