import { addFinancialDays, isFinancialDate } from "./finance/period";
import { centimesNumber, toCentimes } from "./finance/money";

export type PilotFinancialDay = {
  date: string;
  billed: number;
  revenue: number;
  documents: number;
  foreignDocuments: number;
  entries: number;
};

export type PilotLedgerRow = {
  id: string;
  date_ecriture: string;
  numero_piece: string | null;
  journal: string;
  compte: string;
  compte_label: string | null;
  libelle: string | null;
  debit: number | null;
  credit: number | null;
  source_type: string | null;
  source_id: string | null;
};

export type PilotFinancialReport = {
  asOf: string;
  goLiveDate: string | null;
  days: PilotFinancialDay[];
  rowCount: number;
  rows: PilotLedgerRow[] | null;
};

export function nextCalendarDay(day: string) {
  return addFinancialDays(day, 1);
}

export function ledgerMonthWindow(requested: string | undefined, businessDay: string) {
  const candidate = `${requested}-01`;
  const from = isFinancialDate(candidate) ? candidate : `${businessDay.slice(0, 7)}-01`;
  const date = new Date(`${from}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return { period: from.slice(0, 7), from, until: date.toISOString().slice(0, 10) };
}

export function pilotRevenueTotals(days: PilotFinancialDay[], start: string) {
  let billed = BigInt(0);
  let revenue = BigInt(0);
  let documents = 0;
  let ledgerRows = 0;
  let foreignDocuments = 0;
  for (const day of days) {
    if (day.date < start) continue;
    billed += toCentimes(day.billed);
    revenue += toCentimes(day.revenue);
    documents += day.documents;
    ledgerRows += day.entries;
    foreignDocuments += day.foreignDocuments;
  }
  return { billed: centimesNumber(billed), revenue: centimesNumber(revenue), drift: centimesNumber(billed - revenue), documents, ledgerRows, foreignDocuments };
}
