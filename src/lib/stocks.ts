export const movementLabels = {
  opening: "Stock initial",
  receipt: "Réception",
  dispatch: "Sortie",
  return: "Retour client",
  count: "Inventaire",
  loss: "Bon de perte",
};

export type StockKind = keyof typeof movementLabels;

export function parseQuantity(value: string) {
  const number = value.trim().replace(",", ".");
  return /^\d+(\.\d{1,3})?$/.test(number) ? Number(number) : NaN;
}

export type StockArticle = {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  unit_price: number;
  tva_rate: number;
  unit: string | null;
  is_active: boolean;
  stock: { sku: string | null; quantity: number; low_stock_threshold: number | null } | null;
};

export type StockDocument = { id: string; label: string; type?: string };
