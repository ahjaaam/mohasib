"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { TextInput } from "@astryxdesign/core/TextInput";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { parseQuantity, type StockArticle } from "@/lib/stocks";
import { saveStockCount } from "./actions";

type CountLine = { id: string; label: string; expected: number; counted: string };

const numberFormat = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 3 });
const signedFormat = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 3, signDisplay: "exceptZero" });

export default function StockCountDrawer({ articles, onClose }: {
  articles: StockArticle[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<CountLine[]>([]);
  const [requestId, setRequestId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function addLine(id: string) {
    const article = articles.find(item => item.id === id);
    const stock = article?.stock;
    if (!stock || lines.some(line => line.id === id)) return;
    setLines(current => [...current, {
      id, label: article.name, expected: stock.quantity, counted: "",
    }]);
  }

  async function confirm() {
    if (saving) return;
    const counts = lines.map(line => ({
      itemId: line.id, expectedQuantity: line.expected, quantity: parseQuantity(line.counted),
    }));
    if (!counts.length || counts.some(line => !Number.isFinite(line.quantity))) {
      setError("Saisissez la quantité comptée pour chaque article.");
      return;
    }

    const id = requestId || crypto.randomUUID();
    setRequestId(id);
    setError("");
    setSaving(true);
    try {
      const result = await saveStockCount({ id, lines: counts });
      if (result.error) {
        setError(result.error);
        return;
      }
      onClose();
      router.push(`/stocks/mouvements?inventaire=${id}`);
    } catch {
      setError("L’enregistrement a échoué. Réessayez.");
    } finally {
      setSaving(false);
    }
  }

  const columns: TableColumn<CountLine>[] = [
    { key: "label", header: "Article", width: proportional(2) },
    { key: "expected", header: "Théorique", renderCell: line => numberFormat.format(line.expected) },
    { key: "counted", header: "Compté", width: proportional(1), renderCell: line => (
      <TextInput label={`Quantité comptée pour ${line.label}`} isLabelHidden size="sm" inputMode="decimal"
        value={line.counted} isDisabled={saving}
        onChange={counted => setLines(current => current.map(row => row.id === line.id ? { ...row, counted } : row))} />
    ) },
    { key: "difference", header: "Écart", renderCell: line => {
      const actual = parseQuantity(line.counted);
      return Number.isFinite(actual) ? signedFormat.format(Number((actual - line.expected).toFixed(3))) : "—";
    } },
    { key: "remove", header: "Action", width: proportional(1), renderCell: line => (
      <Button label="Retirer" variant="ghost" size="sm" isDisabled={saving}
        onClick={() => setLines(current => current.filter(row => row.id !== line.id))} />
    ) },
  ];

  return (
    <WorkspaceFormDrawer open saving={saving} onClose={onClose} title="Nouvel inventaire">
      <VStack gap={4}>
        {error && <Banner status="error" title={error} />}
        <Selector label="Ajouter un article" value="" placeholder="Rechercher dans les articles suivis"
          hasSearch isDisabled={saving || lines.length >= 200}
          options={articles.filter(item => item.stock && !lines.some(line => line.id === item.id))
            .map(item => ({ value: item.id, label: item.stock?.sku ? `${item.name} · ${item.stock.sku}` : item.name }))}
          onChange={addLine} />
        {lines.length > 0 && (
          <VStack className="tbl">
            <Table data={lines} columns={columns} idKey="id" density="compact" />
          </VStack>
        )}
        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button label="Annuler" variant="secondary" onClick={onClose} isDisabled={saving} />
          <Button label="Confirmer l’inventaire" variant="primary" clickAction={confirm}
            isLoading={saving} isDisabled={lines.length === 0} />
        </HStack>
      </VStack>
    </WorkspaceFormDrawer>
  );
}
