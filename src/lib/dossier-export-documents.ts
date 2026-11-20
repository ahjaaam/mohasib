export const DOSSIER_EXPORT_DOCUMENTS = [
  { id: "sales-xlsx", label: "Journal des Ventes", format: "Excel" },
  { id: "sales-pdf", label: "Journal des Ventes", format: "PDF" },
  { id: "purchases-xlsx", label: "Journal des Achats", format: "Excel" },
  { id: "ledger-xlsx", label: "Grand Livre (CGNC)", format: "Excel" },
  { id: "balance-xlsx", label: "Balance Comptable", format: "Excel" },
  { id: "payment-deadlines-xlsx", label: "Délais de paiement — DGI", format: "Excel" },
] as const;
