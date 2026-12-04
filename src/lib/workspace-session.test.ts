import { describe, expect, it } from "vitest";
import { closeWorkspaceTab, deduplicateWorkspaceTabs, reorderWorkspaceTabs, upsertWorkspaceTab, workspacePageKey, workspaceRead, workspaceTabsStorageKey, workspaceWrite, discardWorkspacePage, setWorkspaceDirty, workspaceIsDirty, workspaceHasUnsavedChanges, setWorkspaceTitle, workspaceTitle, markWorkspaceDraftSaved } from "./workspace-session";

describe("workspace working desk", () => {
  it("saving clears the dirty marker and establishes the restored draft baseline", () => {
    const key = workspacePageKey("saved-account", "/factures/one/modifier");
    const draft = JSON.stringify({ note: "Updated invoice" });
    setWorkspaceDirty(key, "invoice", true);
    markWorkspaceDraftSaved(key, "invoice", draft);
    expect(workspaceIsDirty(key)).toBe(false);
    expect(workspaceRead(`${key}\u0000baseline:invoice`, "")).toBe(draft);
    setWorkspaceDirty(key, "invoice", true);
    expect(workspaceIsDirty(key)).toBe(true);
    discardWorkspacePage(key);
  });
  it("keeps list filters in one tab and opens distinct records separately", () => {
    expect(workspacePageKey("owner", "/achats?search=Acme")).toBe(workspacePageKey("owner", "/achats?search=Other"));
    expect(workspacePageKey("owner", "/achats?document_id=one")).not.toBe(workspacePageKey("owner", "/achats?document_id=two"));
    expect(workspacePageKey("owner", "/clients?client_id=one")).not.toBe(workspacePageKey("owner", "/clients"));
  });

  it("restores drafts independently for each dossier and signed-in user", () => {
    const first = workspacePageKey("owner:user-one", "/comptable-pro/dossiers/one/factures/nouvelle");
    const otherDossier = workspacePageKey("owner:user-one", "/comptable-pro/dossiers/two/factures/nouvelle");
    const otherUser = workspacePageKey("owner:user-two", "/comptable-pro/dossiers/one/factures/nouvelle");
    workspaceWrite(`${first}\u0000form`, { client: "Acme", amount: 1250 });
    expect(workspaceRead(`${first}\u0000form`, null)).toEqual({ client: "Acme", amount: 1250 });
    expect(workspaceRead(`${otherDossier}\u0000form`, null)).toBeNull();
    expect(workspaceRead(`${otherUser}\u0000form`, null)).toBeNull();
    discardWorkspacePage(first);
  });

  it("does not clear another unsaved form when one form saves", () => {
    const key = workspacePageKey("draft-account", "/factures/nouvelle");
    setWorkspaceDirty(key, "invoice", true);
    setWorkspaceDirty(key, "client", true);
    setWorkspaceDirty(key, "invoice", false);
    expect(workspaceIsDirty(key)).toBe(true);
    expect(workspaceHasUnsavedChanges("draft-account")).toBe(true);
    expect(workspaceHasUnsavedChanges("different-account")).toBe(false);
    discardWorkspacePage(key);
    expect(workspaceIsDirty(key)).toBe(false);
  });

  it("closing one tab discards only its draft, title and scroll snapshot", () => {
    const one = workspacePageKey("closing-account", "/factures/one");
    const two = workspacePageKey("closing-account", "/factures/two");
    workspaceWrite(`${one}\u0000scroll`, 420);
    workspaceWrite(`${two}\u0000scroll`, 800);
    setWorkspaceTitle(one, "Facture F-042");
    setWorkspaceDirty(two, "invoice", true);
    discardWorkspacePage(one);
    expect(workspaceRead(`${one}\u0000scroll`, 0)).toBe(0);
    expect(workspaceTitle(one)).toBeUndefined();
    expect(workspaceRead(`${two}\u0000scroll`, 0)).toBe(800);
    expect(workspaceIsDirty(two)).toBe(true);
    discardWorkspacePage(two);
  });

  it("merges previously saved filter tabs without moving existing positions", () => {
    const tabs = deduplicateWorkspaceTabs([{ href: "/achats?search=one" }, { href: "/factures" }, { href: "/achats?search=two" }]);
    expect(tabs.map(tab => tab.href)).toEqual(["/achats?search=two", "/factures"]);
  });

  it("opens distinct records while updating transient filters in the existing tab", () => {
    const initial = [{ href: "/achats?search=one", label: "Achats" }];
    const filtered = upsertWorkspaceTab(initial, { href: "/achats?search=two", label: "Achats" });
    expect(filtered).toEqual([{ href: "/achats?search=two", label: "Achats" }]);
    const record = upsertWorkspaceTab(filtered, { href: "/achats?document_id=invoice-1", label: "Facture 1" });
    expect(record).toHaveLength(2);
  });

  it("closes a tab by identity and selects its left-hand neighbour", () => {
    const tabs = [
      { href: "/achats", label: "Achats" },
      { href: "/clients?search=Acme", label: "Clients" },
      { href: "/factures", label: "Factures" },
    ];
    const result = closeWorkspaceTab(tabs, "/clients?search=Other");
    expect(result.tabs.map(tab => tab.href)).toEqual(["/achats", "/factures"]);
    expect(result.next?.href).toBe("/achats");
  });

  it("keeps persisted tabs isolated by signed-in user", () => {
    expect(workspaceTabsStorageKey("owner", "user-one")).toBe("mohasib:workspace-tabs:owner:user-one");
    expect(workspaceTabsStorageKey("owner", "user-two")).not.toBe(workspaceTabsStorageKey("owner", "user-one"));
    expect(workspaceTabsStorageKey("owner", "user-one", true)).toBe("mohasib:workspace-tabs:guest");
  });

  it("restores the payroll preview and discards retired dossier payroll and VAT tabs", () => {
    const tabs = ["/paie", "/tva", "/declarations-tva?period=2026-09", "/comptable-pro/dossiers/one/paie", "/comptable-pro/dossiers/one/tva", "/factures", "/suivi-paiements"];
    expect(deduplicateWorkspaceTabs(tabs.map(href => ({ href }))).map(tab => tab.href))
      .toEqual(["/paie", "/factures", "/suivi-paiements"]);
  });

  it("reorders workspace tabs like a browser tab strip", () => {
    const tabs = [{ href: "/achats" }, { href: "/factures" }, { href: "/clients" }];
    expect(reorderWorkspaceTabs(tabs, "/clients", "/achats").map(tab => tab.href))
      .toEqual(["/clients", "/achats", "/factures"]);
    expect(reorderWorkspaceTabs(tabs, "/achats", "/clients").map(tab => tab.href))
      .toEqual(["/factures", "/clients", "/achats"]);
    expect(reorderWorkspaceTabs(tabs, "/missing", "/clients")).toBe(tabs);
  });
});
