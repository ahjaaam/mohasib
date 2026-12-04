"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Text } from "@astryxdesign/core/Text";
import { Search } from "lucide-react";
import { movementLabels, parseQuantity, type StockArticle, type StockDocument, type StockKind } from "@/lib/stocks";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import InvoiceItemsImport from "../settings/InvoiceItemsImport";
import StockCatalogDrawer from "./StockCatalogDrawer";
import StockCountDrawer from "./StockCountDrawer";
import StockTableMessage from "./StockTableMessage";
import { saveStockMovement, saveStockSettings } from "./actions";

const filters = [
  { id: "all", label: "Tous" },
  { id: "tracked", label: "Suivis" },
  { id: "low", label: "Stock faible" },
] as const;

const priceFormat = new Intl.NumberFormat("fr-MA", { style: "currency", currency: "MAD" });
const numberFormat = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 3 });

function isLow(item: StockArticle) {
  return item.stock !== null && (item.stock.quantity === 0
    || (item.stock.low_stock_threshold !== null && item.stock.quantity <= item.stock.low_stock_threshold));
}

function normalize(text: string) {
  return text.trim().toLocaleLowerCase("fr").normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

type DialogState = { articleId: string; view: "settings" | "movement" };

export default function StockArticles({ articles, canWrite, canManageCatalog, ownerId, hasStock, purchases, invoices, documentError }: {
  articles: StockArticle[];
  canWrite: boolean;
  canManageCatalog: boolean;
  ownerId: string;
  hasStock: boolean;
  purchases: StockDocument[];
  invoices: StockDocument[];
  documentError: boolean;
}) {
  const router = useRouter();
  const [catalogEdit, setCatalogEdit] = useState<{ item: StockArticle | null } | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [countOpen, setCountOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const article = articles.find(item => item.id === dialog?.articleId);
  const term = normalize(query);
  const visible = articles.filter(item =>
    (filter !== "low" || isLow(item)) && (filter !== "tracked" || item.stock)
    && (normalize(item.name).includes(term) || normalize(item.stock?.sku ?? "").includes(term)),
  );

  const columns: TableColumn<StockArticle>[] = [
    { key: "name", header: "Article", width: proportional(2), renderCell: item => (
      <VStack gap={1}>
        <Text weight="semibold">{item.name}</Text>
        {(item.category || item.description) && <Text color="secondary" type="supporting">{item.category || item.description}</Text>}
        {!item.is_active && <Text color="secondary" type="supporting">Article désactivé</Text>}
      </VStack>
    ) },
    { key: "unit_price", header: "Prix HT", renderCell: item => priceFormat.format(item.unit_price) },
    { key: "tva_rate", header: "TVA", renderCell: item => `${Number(item.tva_rate)} %` },
  ];
  if (hasStock) columns.push(
    { key: "sku", header: "Référence (SKU)", width: proportional(1), renderCell: item => item.stock?.sku ?? "—" },
    { key: "quantity", header: "En stock", align: "end", width: proportional(1), renderCell: item => item.stock
      ? `${numberFormat.format(item.stock.quantity)} ${item.unit ?? ""}`.trim() : "—" },
    { key: "status", header: "État", width: proportional(1), renderCell: item => {
      if (!item.stock) return "Non suivi";
      if (item.stock.quantity === 0) return "Rupture";
      return isLow(item) ? "Stock faible" : "En stock";
    } },
  );
  if (canWrite || canManageCatalog) columns.push({
    key: "actions", header: "Actions", width: proportional(2), renderCell: item => (
      <HStack gap={1} wrap="wrap">
        {canManageCatalog && <Button label="Modifier" size="sm" variant="ghost"
          onClick={() => setCatalogEdit({ item })} />}
        {canWrite && item.stock && <Button label="Mouvement" size="sm" variant="secondary"
          onClick={() => setDialog({ articleId: item.id, view: "movement" })} />}
        {canWrite && (item.is_active || item.stock) && <Button label={item.stock ? "Réglages" : "Suivre le stock"} size="sm" variant="ghost"
          onClick={() => setDialog({ articleId: item.id, view: "settings" })} />}
      </HStack>
    ),
  });

  return (
    <>
      {canManageCatalog && <HStack gap={2} wrap="wrap" hAlign="end" className="mb-3">
        <InvoiceItemsImport userId={ownerId} existingNames={articles.map(item => item.name)}
          onImported={() => router.refresh()} compact />
        <Button label="Nouvel article" variant="primary" size="sm" onClick={() => setCatalogEdit({ item: null })} />
      </HStack>}
      <HStack gap={2} vAlign="center" wrap="wrap" className="mb-4 border-y border-astryx-border py-2.5">
        <VStack className="w-full sm:w-64">
          <TextInput type="search" size="sm" label="Rechercher par article ou référence" isLabelHidden
            value={query} onChange={setQuery} hasClear placeholder="Article ou référence…" startIcon={Search} />
        </VStack>
        {hasStock && <HStack role="group" aria-label="Filtrer les articles" gap={1} wrap="wrap">
          {filters.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
              className={`h-8 shrink-0 rounded-full px-3 text-xs font-medium transition-colors ${filter === id
                ? "bg-navy text-white" : "text-astryx-secondary hover:bg-astryx-hover hover:text-astryx-text"}`}>
              {label}
            </button>
          ))}
        </HStack>}
        {canWrite && articles.some(item => item.stock) && (
          <HStack className="sm:ms-auto">
            <Button label="Nouvel inventaire" variant="primary" size="sm" onClick={() => setCountOpen(true)} />
          </HStack>
        )}
      </HStack>
      {visible.length > 0 ? (
        <VStack className="tbl">
          <Table data={visible} columns={columns} idKey="id" density="compact" hasHover />
        </VStack>
      ) : (
        <StockTableMessage action={articles.length ? <Button label="Effacer les filtres" size="sm" onClick={() => {
          setQuery("");
          setFilter("all");
        }} /> : undefined}>
          {articles.length ? "Aucun article ne correspond aux filtres." : canManageCatalog
            ? "Ajoutez un article ou importez un fichier Excel."
            : "Les articles apparaîtront ici une fois ajoutés au catalogue."}
        </StockTableMessage>
      )}
      {catalogEdit && <StockCatalogDrawer item={catalogEdit.item} onClose={() => setCatalogEdit(null)} />}
      {countOpen && <StockCountDrawer articles={articles} onClose={() => setCountOpen(false)} />}
      {dialog && article && (
        <StockDialog key={`${article.id}-${dialog.view}`} article={article} view={dialog.view}
          onClose={() => setDialog(null)} purchases={purchases} invoices={invoices} documentError={documentError} />
      )}
    </>
  );
}

function StockDialog({ article, view, onClose, purchases, invoices, documentError }: {
  article: StockArticle;
  view: DialogState["view"];
  onClose: () => void;
  purchases: StockDocument[];
  invoices: StockDocument[];
  documentError: boolean;
}) {
  const router = useRouter();
  const [sku, setSku] = useState(article.stock?.sku ?? "");
  const [threshold, setThreshold] = useState(article.stock?.low_stock_threshold?.toString() ?? "");
  const [kind, setKind] = useState<StockKind>("receipt");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [documentId, setDocumentId] = useState("");
  const [requestId, setRequestId] = useState("");
  const [expectedQuantity] = useState(article.stock?.quantity ?? 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const settings = view === "settings";
  const opening = kind === "opening" || kind === "count";
  const canLinkDocument = !opening && kind !== "loss";
  const documentOptions = kind === "receipt" ? purchases
    : kind === "return" ? invoices : invoices.filter(invoice => invoice.type === "dispatchable");

  async function save() {
    if (saving) return;
    setError("");
    setSaving(true);
    try {
      let result;
      if (settings) {
        const nextThreshold = threshold.trim() ? parseQuantity(threshold) : null;
        if (nextThreshold !== null && !Number.isFinite(nextThreshold)) {
          setError("Saisissez un seuil positif avec au plus trois décimales.");
          return;
        }
        result = await saveStockSettings({ itemId: article.id, sku, threshold: nextThreshold });
      } else {
        const nextQuantity = parseQuantity(quantity);
        if (!Number.isFinite(nextQuantity) || (!opening && nextQuantity === 0)) {
          setError("Saisissez une quantité valide avec au plus trois décimales.");
          return;
        }
        const id = requestId || crypto.randomUUID();
        setRequestId(id);
        result = await saveStockMovement({ id, itemId: article.id, kind, quantity: nextQuantity,
          expectedQuantity, note, documentId: canLinkDocument ? documentId || null : null });
      }
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
      onClose();
    } catch {
      setError("L’enregistrement a échoué. Réessayez.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <WorkspaceFormDrawer open saving={saving} onClose={onClose}
      title={settings ? "Suivi du stock" : "Nouveau mouvement"} subtitle={article.name}>
      <VStack gap={4}>
      {error && <Banner status="error" title={error} />}
      {settings ? (
        <>
          <TextInput label="Référence (SKU)" value={sku} onChange={setSku} isDisabled={saving} />
          <TextInput label="Seuil de stock faible" inputMode="decimal" value={threshold}
            onChange={setThreshold} isDisabled={saving} />
        </>
      ) : (
        <>
          <Text color="secondary">Stock actuel · {numberFormat.format(expectedQuantity)} {article.unit}</Text>
          <Selector label="Type de mouvement" value={kind} options={Object.entries(movementLabels).map(([value, label]) => ({ value, label }))}
            onChange={value => { setKind(value as StockKind); setDocumentId(""); }} isDisabled={saving} />
          <TextInput label={kind === "count" ? "Quantité comptée" : "Quantité"} inputMode="decimal"
            value={quantity} onChange={setQuantity} isDisabled={saving} isRequired />
          {canLinkDocument && documentError && <Banner status="warning" title="Certains documents n’ont pas pu être chargés." />}
          {canLinkDocument && documentOptions.length > 0 && (
            <Selector label={kind === "receipt" ? "Facture fournisseur récente" : "Document de vente récent"}
              placeholder="Associer un document" value={documentId || undefined} onChange={value => setDocumentId(value ?? "")}
              options={documentOptions.map(doc => ({ value: doc.id, label: doc.label }))}
              isDisabled={saving} hasSearch hasClear />
          )}
          <TextInput label={kind === "loss" ? "Motif de la perte" : "Note"} value={note}
              onChange={setNote} isDisabled={saving} isRequired={kind === "loss"} />
        </>
      )}
        <HStack gap={2} hAlign="end" className="border-t border-astryx-border pt-4">
          <Button label="Annuler" variant="secondary" onClick={onClose} isDisabled={saving} />
          <Button label={settings && !article.stock ? "Activer le suivi" : "Enregistrer"}
            variant="primary" clickAction={save} isLoading={saving} />
        </HStack>
      </VStack>
    </WorkspaceFormDrawer>
  );
}
