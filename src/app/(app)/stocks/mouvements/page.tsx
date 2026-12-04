import { redirect } from "next/navigation";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { z } from "zod";
import { movementLabels, type StockKind } from "@/lib/stocks";
import { getStockAccess } from "@/lib/stocks.server";
import StocksLayout from "../StocksLayout";
import StockLinkButton from "../StockLinkButton";
import StockTableMessage from "../StockTableMessage";
import StockMovementTable from "./StockMovementTable";

type Movement = {
  id: string;
  kind: StockKind;
  delta: number;
  quantity_after: number;
  note: string | null;
  invoice_id: string | null;
  purchase_id: string | null;
  created_at: string;
  count_session_id: string | null;
  stock: { article: { name: string; unit: string | null } };
  invoice: { invoice_number: string } | null;
  purchase: { file_name: string | null; ocr_data: { invoice_number?: string; receipt_number?: string } } | null;
};

const perPage = 50;
const numberFormat = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 3 });
const signedFormat = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 3, signDisplay: "exceptZero" });
const dateFormat = new Intl.DateTimeFormat("fr-MA", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Casablanca" });

export default async function StockMovementsPage({ searchParams }: {
  searchParams: Promise<{ page?: string; inventaire?: string; type?: string }>;
}) {
  const access = await getStockAccess();
  if (!access) redirect("/factures");
  if (!access.hasStock) redirect("/stocks");

  const { page: pageParam, inventaire, type } = await searchParams;
  const session = z.uuid().safeParse(inventaire).data;
  const lossesOnly = type === "perte";
  function pageHref(pageNumber: number) {
    const query = new URLSearchParams();
    if (session) query.set("inventaire", session);
    if (lossesOnly) query.set("type", "perte");
    if (pageNumber > 1) query.set("page", String(pageNumber));
    return query.size ? `/stocks/mouvements?${query}` : "/stocks/mouvements";
  }
  const requestedPage = Number(pageParam);
  const page = Number.isInteger(requestedPage) && requestedPage > 0 && requestedPage <= 1000000 ? requestedPage : 1;
  const offset = (page - 1) * perPage;
  const purchaseColumns = access.canReadPurchases ? ",purchase:receipts(file_name,ocr_data)" : "";
  let query = access.db.from("stock_movements")
    .select(`id,kind,delta,quantity_after,note,invoice_id,purchase_id,count_session_id,created_at,stock:stock_items!inner(owner_id,article:invoice_items_catalog(name,unit)),invoice:invoices(invoice_number)${purchaseColumns}`, { count: "exact" })
    .eq("stock.owner_id", access.ownerId);
  if (session) query = query.eq("count_session_id", session);
  else if (lossesOnly) query = query.eq("kind", "loss");
  const { data, count, error } = await query.order("created_at", { ascending: false }).order("id", { ascending: false })
    .range(offset, offset + perPage - 1).returns<Movement[]>();

  const lastPage = Math.max(1, Math.ceil((count ?? 0) / perPage));
  if (!error && page > lastPage) redirect(pageHref(lastPage));

  const rows = (data ?? []).map(movement => {
    const article = movement.stock.article;
    const purchase = movement.purchase;
    return {
      id: movement.id,
      article: article.name,
      date: dateFormat.format(new Date(movement.created_at)),
      kind: movementLabels[movement.kind],
      delta: `${signedFormat.format(movement.delta)} ${article.unit ?? ""}`.trim(),
      balance: numberFormat.format(movement.quantity_after),
      note: movement.note ?? "—",
      document: movement.invoice_id && movement.invoice
        ? { href: `/factures/${movement.invoice_id}`, label: movement.invoice.invoice_number }
        : movement.purchase_id && purchase
          ? { href: `/achats?document_id=${movement.purchase_id}`,
              label: purchase.ocr_data?.invoice_number || purchase.ocr_data?.receipt_number || purchase.file_name || "Voir l’achat" }
          : movement.count_session_id ? {
            href: `/stocks/mouvements?inventaire=${movement.count_session_id}`,
            label: `Inventaire ${movement.count_session_id.slice(0, 8).toUpperCase()}`,
          } : null,
    };
  });

  return (
    <StocksLayout view="movements">
      <HStack gap={2} wrap="wrap" className="mb-4">
        <StockLinkButton href="/stocks/mouvements" label="Tous les mouvements" current={!session && !lossesOnly} />
        <StockLinkButton href="/stocks/mouvements?type=perte" label="Bons de perte" current={!session && lossesOnly} />
        {session && <Text color="secondary">Inventaire {session.slice(0, 8).toUpperCase()}</Text>}
      </HStack>
      {error ? <StockTableMessage error>Impossible de charger les mouvements de stock.</StockTableMessage> : rows.length ? (
        <VStack gap={4}>
          <StockMovementTable rows={rows} />
          {lastPage > 1 && (
            <HStack gap={3} vAlign="center" hAlign="end" wrap="wrap">
              <Text color="secondary">Page {page} sur {lastPage}</Text>
              {page > 1 && <StockLinkButton href={pageHref(page - 1)} label="Précédente" />}
              {page < lastPage && <StockLinkButton href={pageHref(page + 1)} label="Suivante" />}
            </HStack>
          )}
        </VStack>
      ) : (
        <StockTableMessage action={<StockLinkButton href="/stocks" label="Voir les articles" />}>
          Aucun mouvement enregistré.
        </StockTableMessage>
      )}
    </StocksLayout>
  );
}
