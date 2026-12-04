import { toCentimes } from "./finance/money";
import { addFinancialDays } from "./finance/period";

export type BankBalance = {
  id: string;
  name: string;
  bank_name: string | null;
  currency: string;
  current_balance: number;
  balance_as_of: string | null;
  updated_at: string;
};

export type ExpectedMovement = {
  id: string;
  account_id: string;
  label: string;
  expected_on: string;
  direction: "in" | "out";
  amount: number;
  updated_at: string;
};

export function addForecastDays(day: string, days: number) {
  return addFinancialDays(day, days);
}

export function buildCashForecast(accounts: BankBalance[], movements: ExpectedMovement[], start: string, end: string) {
  const accountIds = new Set(accounts.map(account => account.id));
  const startingBalance = accounts.length && new Set(accounts.map(account => account.currency)).size === 1 && accounts.every(account => account.balance_as_of && account.balance_as_of <= start)
    ? accounts.reduce((total, account) => total + Number(toCentimes(account.current_balance)), 0)
    : null;
  const byDay = new Map<string, { incoming: number; outgoing: number }>();

  for (const movement of movements) {
    if (!accountIds.has(movement.account_id) || movement.expected_on < start || movement.expected_on > end) continue;
    const totals = byDay.get(movement.expected_on) ?? { incoming: 0, outgoing: 0 };
    const key = movement.direction === "in" ? "incoming" : "outgoing";
    totals[key] += Number(toCentimes(movement.amount));
    byDay.set(movement.expected_on, totals);
  }

  const rows = [];
  let balance = startingBalance;
  let totalIncoming = 0;
  let totalOutgoing = 0;
  for (const day of [...new Set([start, ...byDay.keys(), end])].sort()) {
    const { incoming, outgoing } = byDay.get(day) ?? { incoming: 0, outgoing: 0 };
    totalIncoming += incoming;
    totalOutgoing += outgoing;
    if (balance !== null) balance += incoming - outgoing;
    rows.push({ day, incoming, outgoing, balance });
  }

  return { rows, startingBalance, endingBalance: balance, totalIncoming, totalOutgoing };
}
