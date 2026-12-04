import { expect, it } from "vitest";
import { bankAccountRegistration, BANK_REFERENCE_LIMIT_MESSAGE } from "./bank-account-registration";
import { bankStatementDetails } from "./bank-statement-details";

const input = { name: "Compte courant", bankName: "CIH Bank", currency: "mad" };

it("requires a listed Moroccan bank and keeps leading zeros in the reference", () => {
  expect(bankAccountRegistration.parse({ ...input, accountReference: "0000 1234-5678" }))
    .toMatchObject({ bankName: "CIH Bank", accountReference: "000012345678", currency: "MAD" });
  for (const bankName of [undefined, "", "Banque inconnue"]) {
    expect(bankAccountRegistration.safeParse({ ...input, bankName, accountReference: "1234" }).success).toBe(false);
  }
});

it("allows 23 digits and rejects longer references at registration without changing statement imports", () => {
  const accountReference = "1234 5678 9012 3456 7890 123";
  expect(bankAccountRegistration.safeParse({ ...input, accountReference }).success).toBe(true);
  const longReference = `${accountReference}4`;
  const result = bankAccountRegistration.safeParse({ ...input, accountReference: longReference });
  expect(result.error?.issues).toEqual([expect.objectContaining({ message: BANK_REFERENCE_LIMIT_MESSAGE })]);
  expect(bankStatementDetails.shape.accountReference.safeParse(longReference).success).toBe(true);
});
