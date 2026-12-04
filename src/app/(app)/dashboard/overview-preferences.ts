import { addFinancialDays, isFinancialDate } from "../../../lib/finance/period";

export const overviewPeriods = [
  { id: "year", label: "Cette année" },
  { id: "month", label: "Ce mois" },
  { id: "quarter", label: "Trimestre" },
  { id: "six-months", label: "6 mois" },
  { id: "custom", label: "Personnalisée" },
] as const;

export const overviewCards = {
  summary: "Synthèse de l’activité",
  revenue: "Facturation nette HT",
  spending: "Dépenses par catégorie",
  receivables: "Factures à encaisser",
  cash: "Encaissements et décaissements",
  payables: "Factures fournisseurs à payer",
};

export type OverviewPeriod = typeof overviewPeriods[number]["id"];
export type OverviewCard = keyof typeof overviewCards;
export type OverviewRange = { start: string; end: string };
export type OverviewPreferences = {
  version: 5;
  period: OverviewPeriod;
  range: OverviewRange | null;
  cards: OverviewCard[];
};

export function parseOverviewRange(start: unknown, end: unknown, today: string): OverviewRange | null {
  if (!isFinancialDate(start) || !isFinancialDate(end) || end < start || end > today || start < addFinancialDays(end, -365)) return null;
  return { start, end };
}

export function parseOverviewPreferences(value: unknown, today: string): OverviewPreferences {
  const input = value && typeof value === "object"
    ? value as Partial<Omit<OverviewPreferences, "version">> & { version?: number }
    : {};
  const range = parseOverviewRange(input.range?.start, input.range?.end, today);
  const period = overviewPeriods.find(option => option.id === input.period)?.id ?? "year";
  const allCards = Object.keys(overviewCards) as OverviewCard[];
  return {
    version: 5,
    period: period === "custom" && !range ? "year" : period,
    range,
    cards: Array.isArray(input.cards)
      ? allCards.filter(card => input.cards!.includes(card)
        || (card === "cash" && (input.version ?? 0) < 3)
        || (card === "summary" && (input.version ?? 0) < 5))
      : allCards,
  };
}
