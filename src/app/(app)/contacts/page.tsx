// Adapted from the Astryx table-grouped template.
"use client";

import NextLink from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Plus, Search, Users } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import PageHeader from "@/components/PageHeader";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { useAccountOwnerId } from "@/hooks/useAccountOwner";
import { usePermissions } from "@/hooks/usePermissions";
import { translateError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/client";
import { WORKSPACE_LABELS } from "@/lib/workspace-labels";
import { loadContacts, type ContactRow } from "./data";

const contactTypes = [
  { value: "client" as const, label: "Client" },
  { value: "supplier" as const, label: "Fournisseur" },
];
const kindLabel = { client: "Client", supplier: "Fournisseur" };

const columns: TableColumn<ContactRow>[] = [
  {
    key: "name", header: "Nom / Raison sociale", width: proportional(2),
    renderCell: (contact) => contact.href
      ? <Link as={NextLink} color="inherit" weight="semibold" href={contact.href}>{contact.name}</Link>
      : <Text weight="bold">{contact.name}</Text>,
  },
  { key: "kind", header: "Type", width: proportional(1), renderCell: (contact) => kindLabel[contact.kind] },
  { key: "email", header: "Email", width: proportional(2), renderCell: (contact) => contact.email || "—" },
  { key: "phone", header: "Téléphone", width: proportional(1), renderCell: (contact) => contact.phone || "—" },
];

export default function ContactsPage() {
  const ownerId = useAccountOwnerId();
  const { can } = usePermissions();
  const db = createClient();
  const canReadClients = can("invoice", "read");
  const canReadSuppliers = can("document", "read");
  const readableTypes = contactTypes.filter(({ value }) => value === "client" ? canReadClients : canReadSuppliers);
  const creatableTypes = readableTypes.filter(({ value }) => can(value === "client" ? "invoice" : "document", "create"));

  const [directory, setDirectory] = useState<{ ownerId: string; rows: ContactRow[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [adding, setAdding] = useState(false);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(false);
    try {
      const rows = await loadContacts(db, ownerId, canReadClients, canReadSuppliers);
      if (!signal?.aborted) setDirectory({ ownerId, rows });
    } catch {
      if (!signal?.aborted) setLoadError(true);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [db, ownerId, canReadClients, canReadSuppliers]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  const query = search.trim().toLocaleLowerCase("fr");
  const contacts = (directory?.ownerId === ownerId ? directory.rows : []).filter((contact) => (
    (contact.kind === "client" ? canReadClients : canReadSuppliers)
    && (filter === "all" || contact.kind === filter)
    && [contact.name, contact.email, contact.phone].some((value) => value?.toLocaleLowerCase("fr").includes(query))
  ));

  function contactSaved() {
    setAdding(false);
    setSearch("");
    setFilter("all");
    toast.success("Contact ajouté.");
    void refresh();
  }

  return (
    <section aria-label={WORKSPACE_LABELS.CONTACTS}>
      <PageHeader
        title={WORKSPACE_LABELS.CONTACTS}
        subtitle="L’annuaire de vos clients et fournisseurs"
        icon={<Icon icon={Users} aria-hidden="true" />}
        action={creatableTypes.length > 0 && (
          <Button label="Ajouter un contact" variant="primary" icon={<Icon icon={Plus} aria-hidden="true" />} onClick={() => setAdding(true)} />
        )}
      />
      <VStack gap={4}>
        <HStack gap={2} wrap="wrap" vAlign="center">
          <TextInput
            label="Rechercher un contact" isLabelHidden type="search" placeholder="Rechercher un contact"
            startIcon={Search} size="sm" value={search} onChange={setSearch}
          />
          {readableTypes.length > 1 && (
            <Selector
              label="Type de contact" isLabelHidden variant="secondary" size="sm"
              options={[{ value: "all", label: "Tous les contacts" }, ...readableTypes]}
              value={filter} onChange={setFilter}
            />
          )}
        </HStack>
        {loadError ? (
          <VStack gap={2} hAlign="start">
            <Text as="p" role="alert">Impossible de charger tous les contacts.</Text>
            <Button label="Réessayer" variant="secondary" onClick={() => void refresh()} />
          </VStack>
        ) : loading ? (
          <Text as="p" role="status">Chargement des contacts…</Text>
        ) : contacts.length === 0 ? (
          <Text as="p" role="status">{query || filter !== "all" ? "Aucun contact ne correspond à votre recherche." : "Aucun contact pour le moment."}</Text>
        ) : (
          <Table data={contacts} columns={columns} idKey="id" density="compact" dividers="rows" hasHover />
        )}
      </VStack>
      {adding && creatableTypes.length > 0 && (
        <AddContactDrawer
          key={ownerId}
          types={creatableTypes}
          onClose={() => setAdding(false)}
          onSaved={contactSaved}
        />
      )}
    </section>
  );
}

function AddContactDrawer({ types, onClose, onSaved }: {
  types: typeof contactTypes;
  onClose: () => void;
  onSaved: () => void;
}) {
  const ownerId = useAccountOwnerId();
  const db = createClient();
  const [kind, setKind] = useState<string>(types[0].value);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !types.some(({ value }) => value === kind)) return;
    if (!name.trim()) {
      setError("Saisissez le nom ou la raison sociale.");
      return;
    }

    if (name.trim().length > 200 || email.trim().length > 254 || phone.trim().length > 50) {
      setError("Le nom, l’email ou le téléphone dépasse la longueur autorisée.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const contact = { user_id: ownerId, name: name.trim(), email: email.trim() || null, phone: phone.trim() || null };
      const { error: insertError } = kind === "client"
        ? await db.from("clients").insert({ ...contact, dossier_id: null, country: "Maroc" })
        : await db.from("supplier_contacts").insert(contact);
      if (insertError) {
        setError(kind === "supplier" && insertError.code === "23505"
          ? "Un contact fournisseur porte déjà ce nom."
          : translateError(insertError));
        return;
      }
      onSaved();
    } catch {
      setError("Impossible d’enregistrer le contact. Réessayez.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <WorkspaceFormDrawer title="Ajouter un contact" open saving={saving} onClose={onClose}>
      <form onSubmit={save}>
        <VStack gap={4} padding={4}>
          <Selector label="Type de contact" width="100%" options={types} value={kind} onChange={setKind} isDisabled={saving} />
          <TextInput label="Nom / Raison sociale" isRequired width="100%" value={name} onChange={setName} isDisabled={saving} />
          <TextInput label="Email" type="email" width="100%" value={email} onChange={setEmail} isDisabled={saving} />
          <TextInput label="Téléphone" type="tel" width="100%" value={phone} onChange={setPhone} isDisabled={saving} />
          {error && <Text as="p" role="alert">{error}</Text>}
          <HStack gap={2} hAlign="end" wrap="wrap">
            <Button label="Annuler" variant="secondary" onClick={onClose} isDisabled={saving} />
            <Button label={saving ? "Enregistrement…" : "Enregistrer"} type="submit" variant="primary" isDisabled={saving} />
          </HStack>
        </VStack>
      </form>
    </WorkspaceFormDrawer>
  );
}
