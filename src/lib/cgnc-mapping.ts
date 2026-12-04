// CGNC (Cadre Général de Normalisation Comptable) account mapping
// Extends src/lib/cgnc-accounts.ts with booking-specific helpers

export const DEFAULT_REVENUE_CATEGORY_ACCOUNTS: Record<string, string> = {
  "Ventes": "7111",
  "Marchandises": "7111",
  "Services": "7124",
  "Honoraires": "7124",
  "Travaux": "7141",
  "Loyer reçu": "7382",
  "Remboursement": "7311",
  "Autre revenu": "7124",
  "__default": "7124",
};

export const DEFAULT_EXPENSE_CATEGORY_ACCOUNTS: Record<string, string> = {
  "Achats": "6111",
  "Matières premières": "6121",
  "Fournitures": "61254",
  "Loyer": "6131",
  "Entretien": "6133",
  "Consulting": "6141",
  "Transport": "6142",
  "Déplacements": "6143",
  "Déplacements et missions": "6143",
  "Marketing": "6144",
  "Publicité": "6144",
  "Assurance": "6134",
  "Communication": "6145",
  "Télécom": "6145",
  "Fiscalité": "6161",
  "Salaires": "6171",
  "CNSS patronal": "6174",
  "Eau/Électricité": "6125",
  "Maintenance": "6133",
  "Formation": "6153",
  "Charges bancaires": "6311",
  "Banque": "6311",
  "Équipement": "2340",
  "Informatique": "2350",
  "Charges diverses": "6182",
  "Autre dépense": "6143",
  "__default": "6182",
};

export function getRevenueAccount(category: string, mapping: Record<string, string> = DEFAULT_REVENUE_CATEGORY_ACCOUNTS): string {
  return mapping[category] || mapping.__default || DEFAULT_REVENUE_CATEGORY_ACCOUNTS.__default;
}

export function getExpenseAccount(category: string, mapping: Record<string, string> = DEFAULT_EXPENSE_CATEGORY_ACCOUNTS): string {
  return mapping[category] || mapping.__default || DEFAULT_EXPENSE_CATEGORY_ACCOUNTS.__default;
}

export function getTVACollectedAccount(rate: number): string {
  void rate;
  return "4455"; // État TVA facturée (all rates use same account in Morocco)
}

export function getTVARecoverableAccount(): string {
  return "3455"; // État TVA récupérable
}

export function getAccountLabel(compte: string): string {
  const labels: Record<string, string> = {
    "1111": "Capital social",
    "1411": "Emprunts auprès des établissements de crédit",
    "2340": "Matériel de bureau",
    "2350": "Matériel informatique",
    "2410": "Mobilier de bureau",
    "3421": "Clients",
    "3455": "État TVA récupérable",
    "3491": "Créances diverses",
    "4411": "Fournisseurs",
    "4455": "État TVA facturée",
    "4456": "État TVA déductible",
    "4481": "Dettes sociales (CNSS)",
    "4491": "Dettes diverses",
    "4497": "Comptes transitoires ou d’attente – créditeurs",
    "5141": "Banques",
    "5161": "Caisse",
    "6111": "Achats de marchandises",
    "6119": "RRR obtenus sur achats de marchandises",
    "6121": "Achats de matières premières",
    "6123": "Achats d'emballages",
    "6125": "Achats non stockés de matières et fournitures",
    "61254": "Fournitures de bureau",
    "6129": "RRR obtenus sur achats consommés",
    "6131": "Locations et charges locatives",
    "6132": "Redevances de crédit-bail",
    "6133": "Entretien et réparations",
    "6141": "Études et recherches",
    "6142": "Transports",
    "6143": "Déplacements, missions et réceptions",
    "6144": "Publicité et relations publiques",
    "6145": "Frais postaux et télécommunications",
    "6146": "Cotisations et dons",
    "6147": "Services bancaires",
    "6149": "RRR obtenus sur autres charges externes",
    "6134": "Primes d'assurances",
    "6153": "Formation du personnel",
    "6161": "Impôts et taxes",
    "6171": "Rémunérations du personnel",
    "6174": "Charges sociales",
    "6182": "Pertes sur créances irrécouvrables",
    "6311": "Intérêts et charges financières",
    "6386": "Escomptes accordés",
    "7111": "Ventes de marchandises",
    "7119": "RRR accordés sur ventes de marchandises",
    "7121": "Ventes de biens produits",
    "7129": "RRR accordés sur ventes de biens et services produits",
    "7124": "Ventes de services produits au Maroc",
    "7131": "Variation des stocks de produits en cours",
    "7141": "Travaux facturés",
    "7311": "Produits financiers",
    "7386": "Escomptes obtenus",
    "7382": "Produits des immeubles",
  };
  return labels[compte] || compte;
}

export function getAccountClass(compte: string): number {
  return parseInt(compte.charAt(0), 10) || 0;
}

export function getAccountClassName(cls: number): string {
  const names: Record<number, string> = {
    1: "Classe 1 — Financement permanent",
    2: "Classe 2 — Actif immobilisé",
    3: "Classe 3 — Actif circulant",
    4: "Classe 4 — Passif circulant",
    5: "Classe 5 — Trésorerie",
    6: "Classe 6 — Charges",
    7: "Classe 7 — Produits",
  };
  return names[cls] || `Classe ${cls}`;
}

// Whether an account normally has a debit balance (assets, expenses)
export function isDebitNormal(compte: string): boolean {
  const cls = getAccountClass(compte);
  return [1, 2, 3, 5, 6].includes(cls) ? (cls !== 1) : false;
  // Classes 2,3,5,6 = debit normal; Classes 1,4,7 = credit normal
}
