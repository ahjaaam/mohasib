"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { CATALOG_UNITS } from "@/lib/invoice-items-import";
import type { StockArticle } from "@/lib/stocks";
import { deleteCatalogArticle, saveCatalogArticle } from "./actions";

export default function StockCatalogDrawer({ item, onClose }: { item: StockArticle | null; onClose: () => void }) {
  const router = useRouter();
  const [form, setForm] = useState({
    name: item?.name ?? "",
    category: item?.category ?? "",
    description: item?.description ?? "",
    unit: item?.unit ?? "unité",
    price: String(item?.unit_price ?? 0),
    tva: String(item?.tva_rate ?? 20),
    status: item?.is_active === false ? "inactive" : "active",
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function set(field: keyof typeof form, value: string) {
    setForm(current => ({ ...current, [field]: value }));
  }

  async function submit(remove = false) {
    if (saving) return;
    setError("");
    setSaving(true);
    try {
      const result = remove && item ? await deleteCatalogArticle(item.id) : await saveCatalogArticle({
        id: item?.id, name: form.name, category: form.category, description: form.description,
        unit: form.unit, unit_price: Number(form.price.trim().replace(",", ".")),
        tva_rate: Number(form.tva.trim().replace(",", ".")), is_active: form.status === "active",
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
      onClose();
    } catch {
      setError("Impossible d’enregistrer la modification. Réessayez.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <WorkspaceFormDrawer open saving={saving} onClose={onClose} title={item ? "Modifier l’article" : "Nouvel article"}>
      <VStack gap={4}>
        {error && <Banner status="error" title={error} />}
        <TextInput label="Nom" isRequired value={form.name} onChange={value => set("name", value)} isDisabled={saving} />
        <TextInput label="Catégorie" value={form.category} onChange={value => set("category", value)} isDisabled={saving} />
        <TextInput label="Description sur la facture" value={form.description}
          onChange={value => set("description", value)} isDisabled={saving} />
        <TextInput label="Prix unitaire HT (MAD)" inputMode="decimal" value={form.price}
          onChange={value => set("price", value)} isDisabled={saving} />
        <Selector label="Unité" value={form.unit} options={[...new Set([...CATALOG_UNITS, form.unit])]}
          onChange={value => set("unit", value)} isDisabled={saving} />
        <TextInput label="TVA (%)" inputMode="decimal" value={form.tva}
          onChange={value => set("tva", value)} isDisabled={saving} />
        {item && <Selector label="Statut dans le catalogue" value={form.status}
          options={[{ value: "active", label: "Actif" }, { value: "inactive", label: "Masqué" }]}
          onChange={value => set("status", value)} isDisabled={saving} />}
        <HStack gap={2} hAlign="end" wrap="wrap">
          {item && !item.stock && <Button label="Supprimer" variant="destructive" isDisabled={saving}
            clickAction={async () => { if (window.confirm(`Supprimer « ${item.name} » ?`)) await submit(true); }} />}
          <Button label="Annuler" variant="secondary" onClick={onClose} isDisabled={saving} />
          <Button label={item ? "Enregistrer" : "Ajouter l’article"} variant="primary" isLoading={saving}
            clickAction={() => submit()} />
        </HStack>
      </VStack>
    </WorkspaceFormDrawer>
  );
}
