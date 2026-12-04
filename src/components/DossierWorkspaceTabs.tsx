"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { FileText, X } from "lucide-react";
import { useWorkspaceAccountId } from "@/hooks/useAccountOwner";
import { useWorkspaceRevision } from "@/hooks/useWorkspaceState";
import { workspacePageKey, workspaceTitle, workspaceIsDirty, discardWorkspacePage, workspaceTabIdentity, deduplicateWorkspaceTabs, upsertWorkspaceTab, closeWorkspaceTab as removeWorkspaceTab, reorderWorkspaceTabs } from "@/lib/workspace-session";
import WorkspaceTabAddButton from "@/components/WorkspaceTabAddButton";

type WorkspaceTab = { href: string; label: string };

export default function DossierWorkspaceTabs({ base, storageKey, items }: {
  base: string;
  storageKey: string;
  items: Array<{ href: string; label: string; icon: LucideIcon }>;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const account = useWorkspaceAccountId();
  useWorkspaceRevision();
  const query = searchParams.toString();
  const href = `${pathname}${query ? `?${query}` : ""}`;
  const label = items.find(item => pathname === item.href || pathname.startsWith(`${item.href}/`))?.label ?? "Dossier";
  const [saved, setSaved] = useState<{ key: string; tabs: WorkspaceTab[] } | null>(null);
  const [draggedTab, setDraggedTab] = useState<string | null>(null);
  const tabs = saved?.key === storageKey ? saved.tabs : [{ href, label }];

  function persist(next: WorkspaceTab[]) {
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Storage is optional. */ }
  }

  useEffect(() => {
    let restored: WorkspaceTab[] = [];
    try {
      const value: unknown = JSON.parse(window.localStorage.getItem(storageKey) || "[]");
      if (Array.isArray(value)) restored = value.filter((tab): tab is WorkspaceTab =>
        tab && typeof tab.href === "string" && typeof tab.label === "string"
        && tab.href.split("?")[0].startsWith(`${base}/`),
      );
    } catch { /* Ignore invalid saved tabs. */ }
    restored = deduplicateWorkspaceTabs(restored);
    const next = upsertWorkspaceTab(restored, { href, label });
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Storage is optional. */ }
    setSaved({ key: storageKey, tabs: next });
  }, [base, storageKey, href, label]);

  function closeTab(closedHref: string) {
    if (tabs.length === 1) return;
    const key = workspacePageKey(account, closedHref);
    if (workspaceIsDirty(key) && !window.confirm("Cet onglet contient des modifications non enregistrées. Fermer et abandonner ces modifications ?")) return;
    discardWorkspacePage(key);
    const { tabs: next, next: nextActiveTab } = removeWorkspaceTab(tabs, closedHref);
    persist(next);
    setSaved({ key: storageKey, tabs: next });
    if (workspaceTabIdentity(closedHref) === workspaceTabIdentity(href) && nextActiveTab) router.push(nextActiveTab.href);
  }

  function moveTab(draggedHref: string, targetHref: string) {
    const next = reorderWorkspaceTabs(tabs, draggedHref, targetHref);
    if (next === tabs) return;
    persist(next);
    setSaved({ key: storageKey, tabs: next });
  }

  function moveTabWithKeyboard(tabHref: string, direction: -1 | 1) {
    const index = tabs.findIndex(tab => tab.href === tabHref);
    const target = tabs[index + direction];
    if (target) moveTab(tabHref, target.href);
  }

  return <div className="workspace-tab-bar">
  <nav aria-label="Onglets ouverts du dossier" className="workspace-tabs flex min-w-0 flex-1 items-stretch gap-1 overflow-x-auto pl-0 pr-2">
    {tabs.map(tab => {
      const tabPath = tab.href.split("?")[0];
      const Icon = items.find(item => tabPath === item.href || tabPath.startsWith(`${item.href}/`))?.icon ?? FileText;
      const active = workspaceTabIdentity(tab.href) === workspaceTabIdentity(href);
      const key = workspacePageKey(account, tab.href);
      const tabLabel = workspaceTitle(key) ?? tab.label;
      const dirty = workspaceIsDirty(key);
      return <div
        key={tab.href}
        draggable={tabs.length > 1}
        onDragStart={(event) => {
          if ((event.target as Element).closest(".workspace-tab__close")) { event.preventDefault(); return; }
          setDraggedTab(tab.href);
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", tab.href);
        }}
        onDragEnter={(event) => { event.preventDefault(); if (draggedTab) moveTab(draggedTab, tab.href); }}
        onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }}
        onDrop={(event) => { event.preventDefault(); setDraggedTab(null); }}
        onDragEnd={() => setDraggedTab(null)}
        className={`workspace-tab ${active ? "workspace-tab--active" : ""} ${draggedTab === tab.href ? "workspace-tab--dragging" : ""}`}
      >
        <button type="button" onClick={() => router.push(tab.href)} onKeyDown={(event) => { if (event.altKey && event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) { event.preventDefault(); moveTabWithKeyboard(tab.href, event.key === "ArrowLeft" ? -1 : 1); } }} aria-keyshortcuts="Alt+Shift+ArrowLeft Alt+Shift+ArrowRight" aria-current={active ? "page" : undefined} title={tabLabel} className="workspace-tab__label"><Icon size={14} aria-hidden="true" /><span>{tabLabel}</span>{dirty && <span className="workspace-tab__dirty" aria-label="Modifications non enregistrées">●</span>}</button>
        <button type="button" onClick={() => closeTab(tab.href)} disabled={tabs.length === 1} aria-label={`Fermer ${tabLabel}`} className="workspace-tab__close"><X size={14} /></button>
      </div>;
    })}
  </nav>
  <WorkspaceTabAddButton items={items} onSelect={(nextHref) => router.push(nextHref)} />
  </div>;
}
