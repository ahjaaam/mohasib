import { expect, it } from "vitest";
import { normalizeBankMovementDate, verifyBankImportBalances } from "./bank-import-verification";

it("requires exact signed centimes and leaves invalid dates unresolved", () => {
  expect(normalizeBankMovementDate("29/02/2026")).toBeNull();
  expect(normalizeBankMovementDate("29/02/2028")).toBe("2028-02-29");
  expect(normalizeBankMovementDate(null)).toBeNull();
  const rows = [{ date: "2026-02-10", amount: 250 }, { date: "2026-02-11", amount: -80 }];
  expect(verifyBankImportBalances("1000", "1210", "2026-02-28", rows))
    .toEqual({ kind: "mismatch", difference: -4000 });
  expect(verifyBankImportBalances("1000", "1170", "2026-02-28", rows)).toEqual({ kind: "balanced" });
  expect(verifyBankImportBalances("0", "0.3", "2026-02-28", [
    { date: "2026-02-10", amount: 0.1 }, { date: "2026-02-10", amount: 0.2 },
  ])).toEqual({ kind: "balanced" });
  expect(verifyBankImportBalances("1000", "1170", "2026-02-28", [{ ...rows[0], date: null }]))
    .toEqual({ kind: "invalid_movement" });
  expect(verifyBankImportBalances("", "0", "2026-02-28", [])).toEqual({ kind: "missing_balances" });
});
