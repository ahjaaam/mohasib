import { PACKAGE_LIMITS } from "./signup-plans";

export type PlanFeature =
  | "bank_import"
  | "export_fiduciaire"
  | "avoirs"
  | "multi_users";

export type PlanEntitlements = {
  plan: string;
  features: Record<PlanFeature, boolean>;
  limits: {
    ocr: number;
    storageGb: number;
    dossiers: number;
    users: number;
    employees: number;
  };
};

export const FEATURE_COLUMNS: Record<Exclude<PlanFeature, "multi_users">, string> = {
  bank_import: "has_bank_import",
  export_fiduciaire: "has_export_fiduciaire",
  avoirs: "has_avoirs",
};

export const DEFAULT_PLAN_LIMITS: Record<string, Record<string, number | boolean>> = {
  essentiel:     { ocr_limit: PACKAGE_LIMITS.essentiel.ocr, storage_gb: PACKAGE_LIMITS.essentiel.storage, dossiers_limit: 0, users_limit: PACKAGE_LIMITS.essentiel.users, employee_limit: 0, has_bank_import: false, has_paie: false, has_export_fiduciaire: false, has_avoirs: true, has_tva_edi: false },
  free:          { ocr_limit: 0,    storage_gb: 0,   dossiers_limit: 0,  users_limit: 1,  employee_limit: 0,  has_bank_import: false, has_paie: false, has_export_fiduciaire: false, has_avoirs: true,  has_tva_edi: false },
  trial:         { ocr_limit: -1,   storage_gb: 1,   dossiers_limit: -1, users_limit: 2,  employee_limit: -1, has_bank_import: true,  has_paie: false,  has_export_fiduciaire: true,  has_avoirs: true,  has_tva_edi: false },
  starter:       { ocr_limit: 50,   storage_gb: 5,   dossiers_limit: 0,  users_limit: 1,  employee_limit: 0,  has_bank_import: false, has_paie: false, has_export_fiduciaire: false, has_avoirs: false, has_tva_edi: false },
  business:      { ocr_limit: 250,  storage_gb: 25,  dossiers_limit: 0,  users_limit: 1,  employee_limit: 10, has_bank_import: true,  has_paie: false,  has_export_fiduciaire: true,  has_avoirs: true,  has_tva_edi: false },
  business_pro:  { ocr_limit: -1,   storage_gb: -1,  dossiers_limit: 0,  users_limit: 3,  employee_limit: -1, has_bank_import: true,  has_paie: false,  has_export_fiduciaire: true,  has_avoirs: true,  has_tva_edi: false },
  comptable_s:   { ocr_limit: 100,  storage_gb: 25,  dossiers_limit: 5,  users_limit: 1,  employee_limit: 5,  has_bank_import: true,  has_paie: false,  has_export_fiduciaire: true,  has_avoirs: true,  has_tva_edi: false },
  comptable_pro: { ocr_limit: 500,  storage_gb: 100, dossiers_limit: 20, users_limit: 2,  employee_limit: 10, has_bank_import: true,  has_paie: false,  has_export_fiduciaire: true,  has_avoirs: true,  has_tva_edi: false },
  comptable_inf: { ocr_limit: -1,   storage_gb: -1,  dossiers_limit: -1, users_limit: 5,  employee_limit: -1, has_bank_import: true,  has_paie: false,  has_export_fiduciaire: true,  has_avoirs: true,  has_tva_edi: false },
  entreprise:    { ocr_limit: 100,  storage_gb: -1,  dossiers_limit: 0,  users_limit: 1,  employee_limit: 20, has_bank_import: true,  has_paie: false,  has_export_fiduciaire: true,  has_avoirs: true,  has_tva_edi: false },
  cabinet:       { ocr_limit: 1000, storage_gb: -1,  dossiers_limit: 10, users_limit: 12, employee_limit: 20, has_bank_import: true,  has_paie: false,  has_export_fiduciaire: true,  has_avoirs: true,  has_tva_edi: false },
  // Activating an account promotes it to `custom`. Custom accounts start with
  // full access; explicit company overrides remain the source of truth when an
  // administrator intentionally restricts a module or limit.
  custom:        { ocr_limit: -1, storage_gb: -1, dossiers_limit: -1, users_limit: 5, employee_limit: -1, has_bank_import: true, has_paie: false, has_export_fiduciaire: true, has_avoirs: true, has_tva_edi: false },
};

export const MAIN_ROUTE_FEATURES: Record<string, PlanFeature> = {
  "/exports": "export_fiduciaire",
  "/factures/avoirs": "avoirs",
  "/invoices/avoir": "avoirs",
  "/transactions/avoirs-fournisseurs": "avoirs",
};

export function featureForPath(pathname: string, routes = MAIN_ROUTE_FEATURES) {
  const route = Object.keys(routes)
    .sort((a, b) => b.length - a.length)
    .find(path => pathname === path || pathname.startsWith(`${path}/`));
  return route ? routes[route] : undefined;
}

const FREE_PLAN_ROUTES = [
  "/factures",
  "/invoices",
  "/devis",
  "/clients",
  "/parametres",
  "/settings",
] as const;

export function isFreePlan(plan: string | null | undefined) {
  return plan === "free";
}

export function isRouteAvailableForPlan(plan: string | null | undefined, pathname: string) {
  if (!isFreePlan(plan) || pathname === "/stocks") return true;
  return FREE_PLAN_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}
