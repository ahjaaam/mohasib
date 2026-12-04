import { isRecognizedInternalTransfer } from "./bank-workspace";
import { toCentimes } from "./finance/money";
import { addFinancialDays } from "./finance/period";

type CashMovement = {
  date: string;
  type: string;
  amount: number;
  category: string | null;
  currency: string | null;
};

type CashFlowPoint = { date: string; incoming: number; outgoing: number };

export type CashFlowSeries = {
  currency: string;
  incoming: number;
  outgoing: number;
  points: CashFlowPoint[];
};

export function summarizeDashboardCashFlow(
  transactions: CashMovement[],
  { start, end, daily }: { start: string; end: string; daily: boolean },
): CashFlowSeries[] {
  const buckets = new Map<string, Map<string, CashFlowPoint>>();
  for (const movement of transactions) {
    if (movement.date < start || movement.date > end || isRecognizedInternalTransfer(movement)) continue;
    if (movement.type !== "income" && movement.type !== "expense") continue;
    const amount = Math.abs(Number(movement.amount));
    if (!Number.isFinite(amount)) continue;
    const cents = Number(toCentimes(amount));
    if (cents === 0) continue;

    const currency = movement.currency?.trim().toUpperCase() || "MAD";
    const points = buckets.get(currency) ?? new Map<string, CashFlowPoint>();
    const date = daily ? movement.date : `${movement.date.slice(0, 7)}-01`;
    const point = points.get(date) ?? { date, incoming: 0, outgoing: 0 };
    if (movement.type === "income") point.incoming += cents;
    else point.outgoing += cents;
    points.set(date, point);
    buckets.set(currency, points);
  }

  const dates: string[] = [];
  for (let date = daily ? start : `${start.slice(0, 7)}-01`; date <= end;) {
    dates.push(date);
    if (daily) date = addFinancialDays(date, 1);
    else {
      const next = new Date(date);
      next.setUTCMonth(next.getUTCMonth() + 1);
      date = next.toISOString().slice(0, 10);
    }
  }

  return [...buckets].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amounts]) => {
    const points = dates.map(date => amounts.get(date) ?? { date, incoming: 0, outgoing: 0 });
    return {
      currency,
      points,
      incoming: points.reduce((total, point) => total + point.incoming, 0),
      outgoing: points.reduce((total, point) => total + point.outgoing, 0),
    };
  });
}
