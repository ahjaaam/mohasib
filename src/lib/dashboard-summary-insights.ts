import type { OpenInvoice } from "./dashboard-invoice-balances";
import { toCentimes } from "./finance/money";
import { isFinancialDate } from "./finance/period";

type DailyDue = { day: string; incoming: number; outgoing: number };

export function findUpcomingPaymentGap(customers: OpenInvoice[], suppliers: OpenInvoice[]) {
  const byCurrency = new Map<string, Map<string, DailyDue>>();
  for (const [direction, invoices] of [["incoming", customers], ["outgoing", suppliers]] as const) {
    for (const { remaining, currency, dueDate } of invoices) {
      if (!isFinancialDate(dueDate) || !Number.isFinite(remaining)) continue;
      const cents = Number(toCentimes(remaining));
      const code = currency.trim().toUpperCase();
      if (!Number.isSafeInteger(cents) || cents <= 0 || !/^[A-Z]{3}$/.test(code)) continue;
      const days = byCurrency.get(code) ?? new Map<string, DailyDue>();
      const day = days.get(dueDate) ?? { day: dueDate, incoming: 0, outgoing: 0 };
      day[direction] += cents;
      days.set(dueDate, day);
      byCurrency.set(code, days);
    }
  }

  let firstGap: { currency: string; paymentDate: string; receiptDate: string; cents: number } | null = null;
  for (const [currency, days] of byCurrency) {
    const schedule = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
    let net = 0;
    for (const [index, { day, incoming, outgoing }] of schedule.entries()) {
      net += incoming - outgoing;
      if (net >= 0 || outgoing === 0) continue;
      const nextReceipt = schedule.slice(index + 1).find(entry => entry.incoming > 0);
      if (!nextReceipt) break;
      if (!firstGap || day < firstGap.paymentDate || (day === firstGap.paymentDate && currency === "MAD")) {
        firstGap = { currency, paymentDate: day, receiptDate: nextReceipt.day, cents: -net };
      }
      break;
    }
  }
  return firstGap;
}
