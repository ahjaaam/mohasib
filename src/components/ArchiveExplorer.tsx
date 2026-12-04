"use client";

import { useEffect, useState } from "react";
import { HStack } from "@astryxdesign/core/HStack";
import { VStack } from "@astryxdesign/core/VStack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Icon } from "@astryxdesign/core/Icon";
import ArchiveFileIcon from "@/components/ArchiveFileIcon";
import { ChevronDown, ChevronRight, Clock3, Folder, FolderPlus, LayoutGrid, List, MoreHorizontal, Search, Star, Trash2, X } from "lucide-react";

export interface ExplorerDoc {
  id: string;
  name: string;
  type: "invoice" | "recu" | "company_document";
  date: string;
  addedAt?: string;
  subtitle: string;
  mime_type?: string | null;
  file_name?: string | null;
}

type PersonalFolder = { id: string; name: string; parent: string | null };
type Organization = { folders: PersonalFolder[]; locations: Record<string, string>; favorites: string[]; trash: string[] };
const emptyOrganization: Organization = { folders: [], locations: {}, favorites: [], trash: [] };
const categories = [
  { id: "invoice", name: "Factures" },
  { id: "recu", name: "Pièces d’achat" },
  { id: "company_document", name: "Entreprise" },
];

export default function ArchiveExplorer({ docs, scope, loading, onOpen }: {
  docs: ExplorerDoc[]; scope: string; loading: boolean; onOpen: (id: string) => void;
}) {
  const [organization, setOrganization] = useState<Organization>(emptyOrganization);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState("recent");
  const [view, setView] = useState<"table" | "icons">("table");
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [menu, setMenu] = useState<string | null>(null);
  const [newFolder, setNewFolder] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [saveError, setSaveError] = useState(false);
  const storageKey = "mohasib:archive-organization:" + scope;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (saved && Array.isArray(saved.folders) && Array.isArray(saved.favorites) && Array.isArray(saved.trash) && saved.locations && typeof saved.locations === "object") {
        setOrganization(saved);
      }
    } catch { /* An unavailable browser store leaves the explorer usable. */ }
    setReady(true);
  }, [storageKey]);

  function update(next: Organization) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setSaveError(false);
      setOrganization(next);
    } catch { setSaveError(true); }
  }
  function toggleFavorite(id: string) {
    update({ ...organization, favorites: organization.favorites.includes(id) ? organization.favorites.filter((item) => item !== id) : [...organization.favorites, id] });
  }
  function toggleTrash(id: string) {
    update({ ...organization, trash: organization.trash.includes(id) ? organization.trash.filter((item) => item !== id) : [...organization.trash, id] });
    setMenu(null);
  }
  const location = (doc: ExplorerDoc) => organization.locations[doc.id] || doc.type;
  const label = (id: string) => categories.find((item) => item.id === id)?.name || organization.folders.find((item) => item.id === id)?.name || id;
  const visible = docs.filter((doc) => {
    const trashed = organization.trash.includes(doc.id);
    if (active === "trash" ? !trashed : trashed) return false;
    if (active === "starred" && !organization.favorites.includes(doc.id)) return false;
    if (!["all", "recent", "starred", "trash"].includes(active) && location(doc) !== active) return false;
    return (doc.name + " " + doc.subtitle).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  }).sort((a, b) => new Date(b.addedAt || b.date).getTime() - new Date(a.addedAt || a.date).getTime());
  const count = (id: string) => docs.filter((doc) => !organization.trash.includes(doc.id) && location(doc) === id).length;
  function navigate(id: string) { setActive(id); setMenu(null); }
  const navClass = (id: string) => `flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-workspace-accent ${active === id ? "bg-settings-sidebar-active text-astryx-text" : "text-astryx-secondary hover:bg-astryx-hover hover:text-astryx-text"}`;
  function folderBranch(id: string, name: string): React.ReactNode {
    const children = organization.folders.filter((item) => item.parent === id);
    const closed = collapsed.includes(id);
    return <VStack key={id} gap={0.5}>
      <HStack gap={0.5}>
        <button type="button" className={navClass(id)} aria-current={active === id || undefined} onClick={() => navigate(id)}>
          <Icon icon={Folder} size="sm" className="shrink-0" />
          <Text type="inherit" color="inherit" className="min-w-0 flex-1 truncate">{name}</Text>
          <Text type="inherit" color="secondary" hasTabularNumbers>{count(id)}</Text>
        </button>
        {children.length > 0 && <button type="button" className="rounded p-1 text-astryx-secondary hover:bg-astryx-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-workspace-accent" aria-label={(closed ? "Développer " : "Réduire ") + name} aria-expanded={!closed} onClick={() => setCollapsed(closed ? collapsed.filter((item) => item !== id) : [...collapsed, id])}><Icon icon={closed ? ChevronRight : ChevronDown} size="sm" /></button>}
      </HStack>
      {!closed && children.length > 0 && <VStack gap={0.5} paddingInlineStart={3}>{children.map((child) => folderBranch(child.id, child.name))}</VStack>}
    </VStack>;
  }
  const folderShortcuts = active === "recent" || active === "all"
    ? [...categories, ...organization.folders.filter((item) => !item.parent).map((item) => ({ id: item.id, name: item.name }))]
    : organization.folders.filter((item) => item.parent === active).map((item) => ({ id: item.id, name: item.name }));

  return <div className="flex min-h-0 flex-1 flex-col gap-4 px-4 pb-4 md:flex-row lg:px-5">
    <VStack as="aside" aria-label="Organisation des archives" padding={2} gap={4} className="w-full shrink-0 self-start rounded-xl border border-astryx-border bg-settings-sidebar md:max-h-full md:w-60 md:overflow-y-auto">
      <TextInput label="Rechercher dans les archives" isLabelHidden placeholder="Rechercher un fichier…" type="search" size="sm"
        startIcon={Search} value={search} onChange={setSearch} hasClear width="100%"
        controlClassName="border-astryx-border bg-astryx-hover [&>input]:text-xs" />
      <VStack as="nav" aria-label="Sections de la bibliothèque" gap={5}>
        <VStack gap={0.5}>
          <Text type="supporting" className="px-2 pb-1 font-medium">Bibliothèque</Text>
          <button type="button" className={navClass("all")} aria-current={active === "all" || undefined} onClick={() => navigate("all")}>
            <Icon icon={Folder} size="sm" className="shrink-0" />
            <Text type="inherit" color="inherit" className="flex-1">Tous les fichiers</Text>
            <Text type="inherit" color="secondary" hasTabularNumbers>{docs.filter((doc) => !organization.trash.includes(doc.id)).length}</Text>
          </button>
          {[
            { id: "recent", name: "Récents", icon: Clock3 },
            { id: "starred", name: "Favoris", icon: Star },
            { id: "trash", name: "Corbeille", icon: Trash2 },
          ].map((item) => <button key={item.id} type="button" className={navClass(item.id)} aria-current={active === item.id || undefined} onClick={() => navigate(item.id)}>
            <Icon icon={item.icon} size="sm" className="shrink-0" />
            <Text type="inherit" color="inherit">{item.name}</Text>
          </button>)}
        </VStack>
        <VStack gap={0.5}>
          <Text type="supporting" className="px-2 pb-1 font-medium">Dossiers</Text>
          {categories.map((item) => folderBranch(item.id, item.name))}
          {organization.folders.filter((item) => !item.parent).map((item) => folderBranch(item.id, item.name))}
        </VStack>
      </VStack>
      <button type="button" disabled={!ready} onClick={() => setNewFolder(true)} className="workspace-action-outlined inline-flex items-center justify-center rounded-lg"><Icon icon={FolderPlus} size="sm" />Nouveau dossier</button>
      {newFolder && <VStack as="form" gap={2} onSubmit={(event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!folderName.trim()) return;
        const id = "folder-" + crypto.randomUUID();
        update({ ...organization, folders: [...organization.folders, { id, name: folderName.trim(), parent: ["all", "recent", "starred", "trash"].includes(active) ? null : active }] });
        setFolderName(""); setNewFolder(false);
      }}>
        <TextInput label="Nom du dossier" hasAutoFocus value={folderName} onChange={(value) => setFolderName(value.slice(0, 80))} size="sm" width="100%" />
        <HStack gap={2}><button className="workspace-action-filled rounded">Créer</button><button type="button" className="text-xs text-astryx-secondary" onClick={() => setNewFolder(false)}>Annuler</button></HStack>
      </VStack>}
    </VStack>
    <main className="min-w-0 flex-1 overflow-y-auto py-2 md:px-2">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div><p className="mb-1 text-[11px] text-gray-400">Archive / {["all", "recent", "starred", "trash"].includes(active) ? "Bibliothèque" : "Dossiers"}</p><h2 className="text-lg font-semibold text-[#202633]">{{ all: "Tous les fichiers", recent: "Récemment ajoutés", starred: "Favoris", trash: "Corbeille" }[active] || label(active)}</h2></div>
        <div className="flex items-center gap-2"><button type="button" aria-label="Vue tableau" aria-pressed={view === "table"} onClick={() => setView("table")} className={`rounded-lg p-2 ${view === "table" ? "bg-[#FAF3EA] text-[#91642d]" : "text-gray-400"}`}><List size={18} /></button><button type="button" aria-label="Vue icônes" aria-pressed={view === "icons"} onClick={() => setView("icons")} className={`rounded-lg p-2 ${view === "icons" ? "bg-[#FAF3EA] text-[#91642d]" : "text-gray-400"}`}><LayoutGrid size={18} /></button></div>
      </div>
      {saveError && <p role="alert" className="mb-3 text-xs text-red-600">Impossible d’enregistrer cette organisation dans votre navigateur.</p>}
      {active === "trash" && <p className="mb-4 text-xs text-gray-500">Les fichiers masqués de l’archive peuvent être restaurés. Les documents d’origine restent disponibles dans leur module.</p>}
      {loading || !ready ? <p role="status" className="py-12 text-center text-sm text-gray-400">Chargement des documents…</p> : <>
        {visible.length === 0 && <p className="rounded-xl border border-dashed py-10 text-center text-sm text-gray-400">{search ? "Aucun résultat" : "Aucun fichier dans cette vue"}</p>}
        <div className={view === "icons" ? "grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4" : "tbl !border-0 !bg-transparent !shadow-none [&_td]:!border-0 [&_th]:!border-0"}>
          {view === "table" ? <table className="min-w-[520px]"><thead><tr><th scope="col">Nom</th><th scope="col">Date du document</th><th scope="col">Dossier</th><th scope="col" className="text-right">Actions</th></tr></thead><tbody>{visible.map((doc) => <tr key={doc.id} className="group"><td className="max-w-[300px]"><button type="button" onClick={() => onOpen(doc.id)} className="flex w-full items-center gap-3 text-left"><ArchiveFileIcon doc={doc} size={24} /><span className="truncate font-medium text-[#1A1A2E]">{doc.name}</span></button></td><td className="whitespace-nowrap text-[#525866]">{new Date(doc.date).toLocaleDateString("fr-MA")}</td><td className="text-[#525866]">{label(location(doc))}</td><td><div className="flex justify-end gap-2"><button type="button" aria-label={"Favori : " + doc.name} aria-pressed={organization.favorites.includes(doc.id)} onClick={() => toggleFavorite(doc.id)}><Star size={16} className={organization.favorites.includes(doc.id) ? "fill-[#efc870] text-gold" : "text-gray-400"} /></button><button type="button" aria-label={"Organiser " + doc.name} onClick={() => setMenu(menu === doc.id ? null : doc.id)}><MoreHorizontal size={18} className="text-gray-400" /></button></div></td></tr>)}</tbody></table>
          : visible.map((doc) => <div key={doc.id} className="rounded-xl border border-black/10 p-4 hover:bg-[#FBFAF8]"><button type="button" onClick={() => onOpen(doc.id)} className="w-full text-left"><div className="mb-4"><ArchiveFileIcon doc={doc} size={40} /></div><p className="truncate text-xs font-medium">{doc.name}</p><p className="mt-1 text-[10px] text-gray-400">{new Date(doc.date).toLocaleDateString("fr-MA")}</p></button><button type="button" aria-label={"Organiser " + doc.name} onClick={() => setMenu(doc.id)} className="mt-2 rounded p-1 text-gray-400"><MoreHorizontal size={18} /></button></div>)}
        </div>
        {folderShortcuts.length > 0 && <section className="mt-8"><h3 className="mb-3 text-sm font-semibold">Dossiers</h3><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{folderShortcuts.map((item) => <button key={item.id} type="button" onClick={() => navigate(item.id)} className="flex items-center gap-3 rounded-lg bg-[#F5F9FA] p-4 text-left hover:bg-[#EDF3F5]"><Icon icon={Folder} size="lg" stroke="var(--color-workspace-accent)" fill="var(--color-workspace-accent)" fillOpacity={0.35} className="shrink-0" /><span className="min-w-0 flex-1 truncate text-xs font-medium">{item.name}</span><span className="text-[10px] text-gray-400">{count(item.id)}</span></button>)}</div></section>}
      </>}
      {menu && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/20 p-4" onClick={() => setMenu(null)}><div role="dialog" aria-modal="true" aria-label="Organiser le fichier" className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl" onClick={(event) => event.stopPropagation()}><div className="mb-4 flex items-center justify-between"><h3 className="text-sm font-semibold">Organiser le fichier</h3><button type="button" aria-label="Fermer" onClick={() => setMenu(null)}><X size={18} /></button></div><button type="button" onClick={() => toggleFavorite(menu)} className="mb-4 flex items-center gap-2 text-xs"><Star size={16} />{organization.favorites.includes(menu) ? "Retirer des favoris" : "Ajouter aux favoris"}</button><label className="mb-2 block text-xs" htmlFor="archive-move">Déplacer vers</label><select id="archive-move" className="mb-4 w-full rounded border p-2 text-xs" value={location(docs.find((doc) => doc.id === menu)!)} onChange={(event) => update({ ...organization, locations: { ...organization.locations, [menu]: event.target.value } })}>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}{organization.folders.map((item) => <option key={item.id} value={item.id}>{item.parent ? label(item.parent) + " / " : ""}{item.name}</option>)}</select><button type="button" onClick={() => toggleTrash(menu)} className="flex items-center gap-2 text-xs text-[#91642d]"><Trash2 size={16} />{organization.trash.includes(menu) ? "Restaurer dans l’archive" : "Masquer dans la corbeille"}</button></div></div>}
    </main>
  </div>;
}
