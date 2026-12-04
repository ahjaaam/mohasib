import { isIsoDate } from "./chat-agent";
import { mergeDashboardDeadlines, parseDeadlineDate, type DashboardDeadline } from "./dashboard-deadlines";

export type FlowSource = "client" | "supplier" | "treasury";
export type CalendarFlow = {
  id: string;
  date: string | null;
  title: string;
  href: string;
  kind: "in" | "out";
  source: FlowSource;
  amount: number;
  currency: string;
};
export type CalendarDeclaration = {
  id: string;
  date: string;
  title: string;
  href?: string;
  kind: "declaration";
  source: "automatic" | "manual";
};
export type CalendarEvent = CalendarFlow | CalendarDeclaration | import("./calendar-events").CalendarAppointment;

export function declarationEvents(saved: DashboardDeadline[], month: string): CalendarDeclaration[] {
  const first = parseDeadlineDate(`${month}-01`);
  // The dashboard schedule returns the next occurrence after the reference date.
  first.setDate(first.getDate() - 1);
  return mergeDashboardDeadlines(saved, first).flatMap(item => {
    if (!isIsoDate(item.date) || !item.date.startsWith(`${month}-`)) return [];
    return [{
      id: `declaration-${item.id}-${item.date}`,
      date: item.date,
      title: item.title,
      href: item.link && /^https?:\/\//i.test(item.link) ? item.link : undefined,
      kind: "declaration",
      source: item.source ?? "manual",
    }];
  });
}

export function monthlyTotals(flows: CalendarFlow[], month: string) {
  const totals = {
    in: { invoices: new Map<string, number>(), treasury: new Map<string, number>() },
    out: { invoices: new Map<string, number>(), treasury: new Map<string, number>() },
  };
  for (const flow of flows) {
    if (!flow.date?.startsWith(`${month}-`)) continue;
    const amounts = totals[flow.kind][flow.source === "treasury" ? "treasury" : "invoices"];
    amounts.set(flow.currency, (amounts.get(flow.currency) ?? 0) + Math.round(flow.amount * 100));
  }
  return totals;
}
