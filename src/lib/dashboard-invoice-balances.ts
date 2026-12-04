export type OpenInvoice = { remaining: number; dueDate?: string | null; currency: string };
export type InvoiceQueueItem = { amount: number; status: "draft" | "review" | "approval"; currency: string };

export function invoiceEvidenceForPeriod<T>(
  items: T[],
  { start, end }: { start: string; end: string },
  dateOf: (item: T) => string,
) {
  return items.filter(item => {
    const date = dateOf(item);
    return date >= start && date <= end;
  });
}

const dateLabel = new Intl.DateTimeFormat("fr-MA", { day: "numeric", month: "short", timeZone: "UTC" });

function offsetDate(date: string, offset: number) {
  const day = new Date(date);
  day.setUTCDate(day.getUTCDate() + offset);
  return day.toISOString().slice(0, 10);
}

export function summarizeInvoiceBalances(invoices: OpenInvoice[], queue: InvoiceQueueItem[], today: string) {
  const weekday = new Date(today).getUTCDay();
  const nextMonday = offsetDate(today, 7 - (weekday + 6) % 7);
  const followingMonday = offsetDate(nextMonday, 7);
  const later = offsetDate(followingMonday, 7);
  const label = (date: string) => dateLabel.format(new Date(date));
  const groups = new Map<string, ReturnType<typeof newBalance>>();

  function newBalance(currency: string) {
    return {
      currency, amount: 0, count: 0, overdueCount: 0, undated: 0,
      buckets: [
        { label: "En retard", amount: 0 },
        { label: "Cette sem.", amount: 0 },
        { label: label(nextMonday), amount: 0 },
        { label: label(followingMonday), amount: 0 },
        { label: `Dès le ${label(later)}`, amount: 0 },
      ],
      queue: {
        draft: { count: 0, amount: 0 },
        review: { count: 0, amount: 0 },
        approval: { count: 0, amount: 0 },
      },
    };
  }

  function groupFor(currency: string) {
    const normalized = currency.trim().toUpperCase();
    const code = /^[A-Z]{3}$/.test(normalized) ? normalized : "MAD";
    const group = groups.get(code) ?? newBalance(code);
    groups.set(code, group);
    return group;
  }

  for (const { remaining, dueDate, currency } of invoices) {
    const cents = Math.round(remaining * 100);
    if (!Number.isSafeInteger(cents) || cents <= 0) continue;
    const group = groupFor(currency);
    group.amount += cents;
    group.count++;
    if (!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      group.undated += cents;
      continue;
    }
    const index = dueDate < today ? 0 : dueDate < nextMonday ? 1 : dueDate < followingMonday ? 2 : dueDate < later ? 3 : 4;
    group.buckets[index].amount += cents;
    if (index === 0) group.overdueCount++;
  }

  for (const { amount, status, currency } of queue) {
    const group = groupFor(currency).queue[status];
    const cents = Math.round(amount * 100);
    group.count++;
    if (Number.isSafeInteger(cents) && cents > 0) group.amount += cents;
  }

  if (!groups.size) return [newBalance("MAD")];
  return [...groups.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

export type DashboardInvoiceBalance = ReturnType<typeof summarizeInvoiceBalances>[number];
