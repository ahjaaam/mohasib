import { redirect } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { getStockAccess } from "@/lib/stocks.server";
import type { StockArticle, StockDocument } from "@/lib/stocks";
import StockArticles from "./StockArticles";
import StocksLayout from "./StocksLayout";
import StockTableMessage from "./StockTableMessage";

export default async function StocksPage() {
  const access = await getStockAccess();
  if (!access) redirect("/factures");

  const { db, ownerId, canWrite, canReadPurchases, canManageCatalog, hasStock } = access;
  async function loadArticles(withStock: boolean) {
    const articles: StockArticle[] = [];
    const batchSize = 500;
    for (let offset = 0; ; offset += batchSize) {
      const { data, error } = await db.from("invoice_items_catalog")
        .select(`id,name,description,category,unit,unit_price,tva_rate,is_active${withStock ? ",stock:stock_items(sku,quantity,low_stock_threshold)" : ""}`)
        .eq("user_id", ownerId).is("dossier_id", null).order("name").order("id")
        .range(offset, offset + batchSize - 1).returns<StockArticle[]>();
      if (error) return { articles: null, missingStock: withStock && ["PGRST200", "42P01"].includes(error.code) };
      articles.push(...data.map(item => ({ ...item, stock: item.stock ?? null })));
      if (data.length < batchSize) return { articles, missingStock: false };
    }
  }

  const [catalog, purchases, invoices] = await Promise.all([
    loadArticles(hasStock),
    canWrite && canReadPurchases ? db.from("receipts")
      .select("id,file_name,ocr_data")
      .eq("user_id", ownerId).is("dossier_id", null).eq("status", "matched")
      .eq("document_area", "purchase")
      .eq("ocr_data->>document_type", "invoice").order("created_at", { ascending: false }).limit(100) : null,
    canWrite ? db.from("invoices")
      .select("id,invoice_number,invoice_type,status")
      .eq("user_id", ownerId).is("dossier_id", null)
      .in("status", ["sent", "paid", "overdue", "partiellement_payee", "cancelled"])
      .in("invoice_type", ["facture", "avoir_client"]).order("issue_date", { ascending: false }).limit(100) : null,
  ]);
  const stockAvailable = hasStock && !catalog.missingStock;
  const articles = catalog.missingStock ? (await loadArticles(false)).articles : catalog.articles;

  const purchaseDocuments: StockDocument[] = (purchases?.data ?? []).map(row => ({
    id: row.id,
    label: row.ocr_data?.invoice_number || row.ocr_data?.receipt_number || row.file_name || row.id,
  }));
  const salesDocuments: StockDocument[] = (invoices?.data ?? []).map(row => ({
    id: row.id,
    label: row.invoice_number,
    type: row.invoice_type === "facture" && row.status !== "cancelled" ? "dispatchable" : "return",
  }));

  return (
    <StocksLayout view="articles" hasStock={hasStock}>
      {catalog.missingStock && <Banner status="warning" title="Le suivi des quantités est temporairement indisponible." />}
      {articles ? <StockArticles articles={articles} canWrite={canWrite && stockAvailable} purchases={purchaseDocuments} invoices={salesDocuments}
        canManageCatalog={canManageCatalog} ownerId={ownerId} hasStock={stockAvailable} documentError={Boolean(purchases?.error || invoices?.error)} /> : (
        <StockTableMessage error>Impossible de charger le catalogue de stock.</StockTableMessage>
      )}
    </StocksLayout>
  );
}
