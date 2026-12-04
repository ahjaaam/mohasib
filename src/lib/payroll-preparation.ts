import { formatCentimes } from "./finance/money";

export const payrollHours = {
  regular_hours: "Heures normales",
  day_overtime: "Heures sup. de jour",
  night_overtime: "Heures sup. de nuit",
  rest_overtime: "Heures sup. sur repos hebdomadaire",
  holiday_overtime: "Heures sup. sur jour férié",
} as const;

export const payrollAmounts = {
  base_centimes: "Brut de base déclaré",
  bonus_centimes: "Primes",
  commission_centimes: "Commissions",
  advance_centimes: "Acomptes versés",
} as const;

export const payrollHourKeys = Object.keys(payrollHours) as (keyof typeof payrollHours)[];
export const payrollAmountKeys = Object.keys(payrollAmounts) as (keyof typeof payrollAmounts)[];

export type PayrollInput = Record<keyof typeof payrollHours, number>
  & Record<Exclude<keyof typeof payrollAmounts, "base_centimes">, number>
  & { base_centimes: number | null; employee_id: string; revision: number };

export function payrollInputTone(input: PayrollInput | undefined, base = input?.base_centimes ?? null) {
  if (!input) return "À saisir";
  return base === null ? "Base à renseigner" : "Saisie complète";
}

export function preparationDecimal(value: number | null | undefined) {
  return value == null ? "" : formatCentimes(BigInt(value)).replace(".", ",");
}
