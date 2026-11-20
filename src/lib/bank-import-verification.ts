import { isIsoDate } from "./chat-agent";

function centimes(value: string | number | null | undefined) {
  const decimal = String(value ?? "").trim().replace(",", ".");
  if (!/^-?\d{1,13}(?:\.\d{1,2})?$/.test(decimal)) return null;
  const [whole, fraction = ""] = decimal.replace(/^-/, "").split(".");
  const magnitude = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return decimal.startsWith("-") ? -magnitude : magnitude;
}

export function normalizeBankMovementDate(value: unknown) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const parts = /^(\d{2})[/.\-](\d{2})[/.\-](\d{4})$/.exec(trimmed);
  const date = parts ? `${parts[3]}-${parts[2]}-${parts[1]}` : trimmed;
  return isIsoDate(date) ? date : null;
}

export function verifyBankImportBalances(
  opening: string, closing: string, closingDate: string,
  rows: ReadonlyArray<{ date: string | null; amount: number }>,
) {
  const start = centimes(opening);
  const end = centimes(closing);
  if (start === null || end === null || !isIsoDate(closingDate)) return { kind: "missing_balances" } as const;
  let movement = 0;
  for (const row of rows) {
    const amount = centimes(row.amount);
    if (!row.date || !isIsoDate(row.date) || row.date > closingDate || amount === null || amount === 0) {
      return { kind: "invalid_movement" } as const;
    }
    movement += amount;
    if (!Number.isSafeInteger(movement)) return { kind: "invalid_movement" } as const;
  }
  const difference = start + movement - end;
  if (!Number.isSafeInteger(difference)) return { kind: "invalid_movement" } as const;
  return difference === 0 ? { kind: "balanced" } as const : { kind: "mismatch", difference } as const;
}
