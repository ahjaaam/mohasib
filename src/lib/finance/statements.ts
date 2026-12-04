import { toCentimes } from "./money";

export type StatementAccount = {
  code: string;
  label: string | null;
  debit: string;
  credit: string;
  lines: number;
  openingNetDebit?: string;
};

export type StatementPeriod = {
  start: string;
  end: string;
  partialHistory: boolean;
  openingLines: number;
  pendingLines: number;
  accounts: StatementAccount[];
};

export type StatementEvidence = {
  id: string;
  date: string;
  journal: string;
  piece: string | null;
  label: string | null;
  debit: string;
  credit: string;
};

export type StatementSnapshot = {
  companyName: string | null;
  current: StatementPeriod;
  previousCpc: StatementPeriod;
  previousBalance: StatementPeriod;
  evidence: StatementEvidence[];
};

export const statementEvidencePageSize = 100;

const groups = {
  operatingRevenue: "Produits d’exploitation",
  operatingExpense: "Charges d’exploitation",
  financialRevenue: "Produits financiers",
  financialExpense: "Charges financières",
  exceptionalRevenue: "Produits non courants",
  exceptionalExpense: "Charges non courantes",
  incomeTax: "Impôts sur les résultats",
  fixedAssets: "Actif immobilisé",
  currentAssets: "Actif circulant hors trésorerie",
  cashAssets: "Trésorerie – Actif",
  permanentFunding: "Financement permanent",
  currentLiabilities: "Passif circulant hors trésorerie",
  cashLiabilities: "Trésorerie – Passif",
} as const;

type Group = keyof typeof groups;
const accountGroups: Record<string, Group> = {
  11: "permanentFunding", 13: "permanentFunding", 14: "permanentFunding",
  15: "permanentFunding", 16: "permanentFunding", 17: "permanentFunding",
  21: "fixedAssets", 22: "fixedAssets", 23: "fixedAssets", 24: "fixedAssets",
  25: "fixedAssets", 27: "fixedAssets", 28: "fixedAssets", 29: "fixedAssets",
  31: "currentAssets", 34: "currentAssets", 35: "currentAssets", 37: "currentAssets", 39: "currentAssets",
  44: "currentLiabilities", 45: "currentLiabilities", 47: "currentLiabilities",
  51: "cashAssets", 55: "cashLiabilities", 59: "cashAssets",
  61: "operatingExpense", 63: "financialExpense", 65: "exceptionalExpense", 67: "incomeTax",
  71: "operatingRevenue", 73: "financialRevenue", 75: "exceptionalRevenue",
};

export function calculateStatements(period: StatementPeriod) {
  const totals = new Map<Group, bigint>();
  const unmapped: string[] = [];
  const accounts = [];
  let ledgerDifference = BigInt(0);
  let closingEntries = false;

  for (const account of period.accounts) {
    const netDebit = toCentimes(account.debit) - toCentimes(account.credit);
    ledgerDifference += netDebit;
    const group = /^\d{4,20}$/.test(account.code) ? accountGroups[account.code.slice(0, 2)] : undefined;
    if (!group) {
      if (account.code.startsWith("8")) closingEntries = true;
      else unmapped.push(account.code);
    }
    if (account.code.startsWith("119") && netDebit !== BigInt(0)) {
      const opening = toCentimes(account.openingNetDebit ?? "0");
      const priorResultCarry = opening > BigInt(0)
        ? netDebit > BigInt(0) && netDebit <= opening
        : netDebit < BigInt(0) && netDebit >= opening;
      if (!priorResultCarry) closingEntries = true;
    }
    const creditSide = group?.endsWith("Revenue") || group?.endsWith("Liabilities") || group === "permanentFunding";
    const amount = creditSide ? -netDebit : netDebit;
    if (group) totals.set(group, (totals.get(group) ?? BigInt(0)) + amount);
    accounts.push({ ...account, group, amount });
  }

  const value = (key: Group) => totals.get(key) ?? BigInt(0);
  const row = (key: Group) => ({ key, label: groups[key], amount: value(key) });
  const operating = value("operatingRevenue") - value("operatingExpense");
  const financial = value("financialRevenue") - value("financialExpense");
  const exceptional = value("exceptionalRevenue") - value("exceptionalExpense");
  const beforeTax = operating + financial + exceptional;
  const net = beforeTax - value("incomeTax");
  const assets = value("fixedAssets") + value("currentAssets") + value("cashAssets");
  const liabilities = value("permanentFunding") + value("currentLiabilities") + value("cashLiabilities") + net;
  const netRow = { key: "net", label: "Résultat net de l’exercice", amount: net };

  return {
    accounts, unmapped, closingEntries, ledgerDifference, net, assets, liabilities,
    cpc: [
      row("operatingRevenue"), row("operatingExpense"),
      { key: "operating", label: "Résultat d’exploitation", amount: operating },
      row("financialRevenue"), row("financialExpense"),
      { key: "financial", label: "Résultat financier", amount: financial },
      { key: "ordinary", label: "Résultat courant", amount: operating + financial },
      row("exceptionalRevenue"), row("exceptionalExpense"),
      { key: "exceptional", label: "Résultat non courant", amount: exceptional },
      { key: "beforeTax", label: "Résultat avant impôts", amount: beforeTax },
      row("incomeTax"), netRow,
    ],
    actif: [row("fixedAssets"), row("currentAssets"), row("cashAssets"),
      { key: "assets", label: "Total actif", amount: assets }],
    passif: [{ ...row("permanentFunding"), label: "Financement permanent hors résultat" }, netRow,
      row("currentLiabilities"), row("cashLiabilities"),
      { key: "liabilities", label: "Total passif", amount: liabilities }],
  };
}

export function statementChecks(period: StatementPeriod, report: ReturnType<typeof calculateStatements>) {
  return [
    period.partialHistory && "Le calcul couvre les écritures à partir du démarrage du suivi dans Mohasib.",
    period.openingLines === 0 && "Aucun journal d’à-nouveaux validé au premier jour de la période. Vérifiez les soldes d’ouverture.",
    period.pendingLines === 1 && "Une ligne d’écriture reste à valider.",
    period.pendingLines > 1 && `${period.pendingLines} lignes d’écriture restent à valider.`,
    report.unmapped.length > 0 && `Comptes sans rubrique reconnue : ${report.unmapped.join(", ")}.`,
    report.ledgerDifference !== BigInt(0) && "La balance des écritures validées présente un écart entre le débit et le crédit.",
    report.assets !== report.liabilities && "Le total de l’actif diffère du total du passif.",
  ].filter((check): check is string => typeof check === "string");
}
