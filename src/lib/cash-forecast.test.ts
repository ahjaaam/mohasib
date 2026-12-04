import { describe, expect, it } from "vitest";
import { addForecastDays, buildCashForecast, type BankBalance, type ExpectedMovement } from "./cash-forecast";

const today = "2026-11-15";
const end = "2026-11-17";
const checking: BankBalance = {
  id: "checking", name: "Compte courant", bank_name: null, currency: "MAD",
  current_balance: 100.01, balance_as_of: today, updated_at: today,
};
const savings = { ...checking, id: "savings", current_balance: 10.02 };
const euros = { ...checking, id: "euros", currency: "EUR", current_balance: 500 };
const flow = (id: string, day: string, amount: number, direction: "in" | "out", account_id = checking.id): ExpectedMovement => ({
  id, account_id, label: id, expected_on: day, direction, amount, updated_at: today,
});
const flows = [
  flow("rent", today, 130.01, "out"),
  flow("small refund", today, 0.01, "in"),
  flow("invoice", end, 50.12, "in", savings.id),
  flow("old", "2026-11-14", 900, "out"),
  flow("after cutoff", "2026-11-18", 900, "in"),
  flow("foreign", today, 900, "in", euros.id),
];

describe("cash forecast", () => {
  it("rolls up only the selected accounts and dates, preserving centimes and negative days", () => {
    const result = buildCashForecast([checking, savings], flows, today, end);
    expect(result).toEqual({
      startingBalance: 11003,
      totalIncoming: 5013,
      totalOutgoing: 13001,
      endingBalance: 3015,
      rows: [
        { day: today, incoming: 1, outgoing: 13001, balance: -1997 },
        { day: end, incoming: 5012, outgoing: 0, balance: 3015 },
      ],
    });
    expect(buildCashForecast([checking], flows, today, end).endingBalance).toBe(-2999);
  });

  it("keeps the projected balance unavailable when an account balance is unconfirmed", () => {
    const result = buildCashForecast([checking, { ...savings, balance_as_of: null }], flows, today, end);
    expect(result.startingBalance).toBeNull();
    expect(result.totalOutgoing).toBe(13001);
    expect(result.rows.every(row => row.balance === null)).toBe(true);
    expect(buildCashForecast([], [], today, end).endingBalance).toBeNull();
  });

  it("shows a starting shortfall on the first day and carries it through the horizon", () => {
    expect(buildCashForecast([{ ...checking, current_balance: -20.12 }], [], today, end).rows).toEqual([
      { day: today, incoming: 0, outgoing: 0, balance: -2012 },
      { day: end, incoming: 0, outgoing: 0, balance: -2012 },
    ]);
    expect(addForecastDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});
