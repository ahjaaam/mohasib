
export interface DashboardDeadline {
  id: string;
  title: string;
  date: string;
  link?: string;
  source?: "automatic" | "manual";
}

type DashboardDeadlineOptions = {
  tvaRegime?: string | null;
  tvaAssujetti?: boolean | null;
};

const AUTOMATIC_DEADLINE_IDS = new Set([
  "tva",
  "tva-mensuelle",
  "tva-trimestrielle",
  "cnss",
  "is-acompte",
  "ir-annuel",
  "taxe-pro",
]);

function toDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatDateInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value;

  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function differenceInCalendarDays(date: Date, from: Date): number {
  const dateUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const fromUtc = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());

  return Math.round((dateUtc - fromUtc) / 86400000);
}

export function getDefaultDashboardDeadlines(now = new Date(), _options: DashboardDeadlineOptions = {}): DashboardDeadline[] {
  void _options; // Retained for existing callers storing company VAT preferences.
  const isSchedule = [
    { month: 2, day: 31, quarter: 1 },
    { month: 5, day: 30, quarter: 2 },
    { month: 8, day: 30, quarter: 3 },
    { month: 11, day: 31, quarter: 4 },
    { month: 14, day: 31, quarter: 1 },
  ];
  const nextIs = isSchedule.find(({ month, day }) => {
    const year = now.getFullYear() + (month >= 12 ? 1 : 0);
    return new Date(year, month % 12, day) > now;
  })!;

  let irDate = new Date(now.getFullYear(), 1, 28);
  if (irDate <= now) irDate = new Date(now.getFullYear() + 1, 1, 28);

  let professionalTaxDate = new Date(now.getFullYear(), 0, 31);
  if (professionalTaxDate <= now) professionalTaxDate = new Date(now.getFullYear() + 1, 0, 31);

  const deadlines: DashboardDeadline[] = [
    {
      id: "is-acompte",
      title: `Acompte IS — T${nextIs.quarter}`,
      date: toDateInput(new Date(now.getFullYear() + (nextIs.month >= 12 ? 1 : 0), nextIs.month % 12, nextIs.day)),
      link: "https://tax.gov.ma",
      source: "automatic",
    },
    { id: "ir-annuel", title: "Déclaration IR annuelle", date: toDateInput(irDate), link: "https://tax.gov.ma", source: "automatic" },
    { id: "taxe-pro", title: "Taxe professionnelle", date: toDateInput(professionalTaxDate), link: "https://tax.gov.ma", source: "automatic" },
  ];


  return deadlines;
}

export function parseDeadlineDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function mergeDashboardDeadlines(
  savedDeadlines: DashboardDeadline[] | null | undefined,
  now = new Date(),
  options: DashboardDeadlineOptions = {},
): DashboardDeadline[] {
  const automatic = getDefaultDashboardDeadlines(now, options);
  const saved = savedDeadlines ?? [];
  const savedById = new Map(saved.map(item => [item.id, item]));

  const mergedAutomatic = automatic.map(item => {
    const legacyTvaOverride = item.id === "tva"
      ? savedById.get("tva-mensuelle") ?? savedById.get("tva-trimestrielle")
      : undefined;
    const override = savedById.get(item.id) ?? legacyTvaOverride;
    return {
      ...item,
      title: override?.title?.trim() || item.title,
      link: override?.link ?? item.link,
      source: "automatic" as const,
    };
  });

  const manual = saved
    .filter(item => !AUTOMATIC_DEADLINE_IDS.has(item.id) && item.source !== "automatic")
    .map(item => ({ ...item, source: "manual" as const }));

  return [...mergedAutomatic, ...manual];
}
