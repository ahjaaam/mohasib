import { isFinancialDate } from "./period";
import { centimesNumber, toCentimes, type Decimal } from "./money";

export type CpcPeriod = { start: string; end: string };

type CpcAccount = {
  code: string;
  label: string;
  kind: "products" | "charges";
  amount: number;
};

export function previousCpcPeriod(period: CpcPeriod): CpcPeriod | null {
  if (period.start.startsWith("0001-")) return null;
  const previousYear = (date: string) => {
    const year = String(Number(date.slice(0, 4)) - 1).padStart(4, "0");
    const sameDay = year + date.slice(4);
    return isFinancialDate(sameDay) ? sameDay : `${year}-02-28`;
  };
  return { start: previousYear(period.start), end: previousYear(period.end) };
}

const cpcDates = new Intl.DateTimeFormat("fr-MA", { dateStyle: "medium", timeZone: "UTC" });

export function formatCpcPeriod({ start, end }: CpcPeriod) {
  return cpcDates.formatRange(new Date(start), new Date(end));
}

export type CpcLedgerEntry = {
  date_ecriture: string;
  compte: string;
  compte_label: string | null;
  debit: Decimal | null;
  credit: Decimal | null;
};

export function createCpcTotals() {
  let products = BigInt(0);
  let charges = BigInt(0);
  const accounts = new Map<string, { label: string | null; kind: CpcAccount["kind"]; amount: bigint }>();

  return {
    add(entry: CpcLedgerEntry) {
      const accountClass = entry.compte[0];
      if (accountClass !== "6" && accountClass !== "7") return;
      const debit = toCentimes(entry.debit ?? 0);
      const credit = toCentimes(entry.credit ?? 0);
      const kind = accountClass === "7" ? "products" : "charges";
      const amount = kind === "products" ? credit - debit : debit - credit;
      if (kind === "products") products += amount;
      else charges += amount;

      const account = accounts.get(entry.compte) ?? { label: null, kind, amount: BigInt(0) };
      account.label = entry.compte_label?.trim() || account.label;
      account.amount += amount;
      accounts.set(entry.compte, account);
    },
    report() {
      return {
        products: centimesNumber(products),
        charges: centimesNumber(charges),
        net: centimesNumber(products - charges),
        accounts: Array.from(accounts, ([code, { label, kind, amount }]): CpcAccount => ({
          code, label: label ?? "", kind, amount: centimesNumber(amount),
        })).sort((a, b) => a.code.localeCompare(b.code)),
      };
    },
  };
}

export type CpcReport = ReturnType<ReturnType<typeof createCpcTotals>["report"]>;
