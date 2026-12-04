export const ANNUAL_DISCOUNT_RATE = 0.2;

export const PACKAGE_LIMITS = {
  free: { ocr: 0, users: 1, dossiers: 0, storage: 0, bank: false, exports: false, avoirs: true },
  essentiel: { ocr: 100, users: 1, dossiers: 0, storage: -1, bank: false, exports: false, avoirs: true },
  business: { ocr: 400, users: 3, dossiers: 0, storage: -1, bank: true, exports: true, avoirs: true },
  custom: { ocr: 100, users: 1, dossiers: 0, storage: -1, bank: true, exports: true, avoirs: true },
} as const;
export const SIGNUP_PLANS = [
  {
    id: "free",
    name: "Gratuit",
    price: 0,
    description: "L’essentiel pour créer vos factures et commencer votre activité.",
    included: "Pour vos besoins de facturation",
    features: [
      "Devis, factures et avoirs",
      "Téléchargement des documents PDF",
      "Gestion des clients",
      "Suivi simple des règlements",
      "1 entreprise · 1 utilisateur",
    ],
  },
  {
    id: "essentiel",
    name: "Essentiel",
    price: 290,
    description: "Vos factures, dépenses et échéances, réunies au même endroit.",
    included: "Pour organiser votre gestion au quotidien",
    features: [
      "Devis, factures et avoirs",
      "Suivi des paiements et des échéances",
      "Gestion des dépenses et des justificatifs",
      "100 documents OCR par mois",
      "Tableau de bord et synthèses IA",
      "1 entreprise · 1 utilisateur",
      "Support standard",
    ],
  },
  {
    id: "business",
    name: "Business",
    price: 690,
    description: "Automatisez votre gestion et préparez vos dossiers pour votre comptable.",
    included: "Tout Essentiel, avec plus d’automatisation",
    features: [
      "Import des relevés bancaires",
      "Affectation des paiements aux factures",
      "Collecte des documents par email",
      "400 documents OCR par mois",
      "Analyses IA et exports comptables",
      "1 entreprise · 3 utilisateurs",
      "Support prioritaire et aide au démarrage",
    ],
  },
] as const;

export type SignupPackage = "free" | "essentiel" | "business" | "custom";
export type BillingPeriod = "monthly" | "yearly";
export function signupPackage(value: string | null): SignupPackage | null {
  return value === "free" || value === "essentiel" || value === "business" || value === "custom" ? value : null;
}
export function packagePrice(id: SignupPackage, billing: BillingPeriod) {
  const plan = SIGNUP_PLANS.find(plan => plan.id === id);
  if (!plan) return "Sur devis";
  const monthly = plan.price * (billing === "yearly" ? 1 - ANNUAL_DISCOUNT_RATE : 1);
  const money = (amount: number) => new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 0 }).format(amount);
  return plan.price === 0 ? "Gratuit, sans limite de durée" : billing === "yearly"
    ? `${money(monthly)} DH TTC / mois · ${money(monthly * 12)} DH TTC facturés par an`
    : `${money(monthly)} DH TTC / mois`;
}
