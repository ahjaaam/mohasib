// Workspace UI snapshots live only in this browser session. Financial drafts
// are deliberately not written to localStorage.
const values = new Map<string, unknown>();
const titles = new Map<string, string>();
const dirty = new Map<string, Set<string>>();
const listeners = new Set<() => void>();
let revision = 0;
export function workspaceTabIdentity(href: string) {
  const url = new URL(href, "http://workspace.local");
  const identity = new URLSearchParams();
  for (const name of ["document_id", "client_id", "supplier", "tab", "mode", "action", "linked", "dossier_id"]) {
    const value = url.searchParams.get(name);
    if (value) identity.set(name, value);
  }
  const query = identity.toString();
  return `${url.pathname}${query ? `?${query}` : ""}`;
}
export function workspacePageKey(account: string, href: string) { return `${account}\u0000${workspaceTabIdentity(href)}`; }
export function workspaceTabsStorageKey(ownerId: string, userId?: string | null, guestMode = false) {
  return `mohasib:workspace-tabs:${guestMode ? "guest" : `${ownerId}:${userId || ownerId}`}`;
}
export function deduplicateWorkspaceTabs<T extends { href: string }>(tabs: T[]): T[] {
  const result: T[] = [];
  for (const tab of tabs) {
    const pathname = new URL(tab.href, "http://workspace.local").pathname;
    // Discard persisted tabs for modules removed from the product.
    if (/^\/(?:comptable-pro\/dossiers\/[^/]+\/)?(?:tva|declarations-tva)(?:\/|$)/.test(pathname)
      || /^\/comptable-pro\/dossiers\/[^/]+\/paie(?:\/|$)/.test(pathname)) continue;
    const index = result.findIndex(existing => workspaceTabIdentity(existing.href) === workspaceTabIdentity(tab.href));
    if (index < 0) result.push(tab); else result[index] = tab;
  }
  return result;
}
export function upsertWorkspaceTab<T extends { href: string }>(tabs: T[], tab: T): T[] {
  const identity = workspaceTabIdentity(tab.href);
  const index = tabs.findIndex(existing => workspaceTabIdentity(existing.href) === identity);
  if (index < 0) return [...tabs, tab];
  if (tabs[index].href === tab.href && Object.keys(tab).every(key => Object.is(tabs[index][key as keyof T], tab[key as keyof T]))) return tabs;
  return tabs.map((existing, existingIndex) => existingIndex === index ? tab : existing);
}
export function closeWorkspaceTab<T extends { href: string }>(tabs: T[], href: string) {
  const identity = workspaceTabIdentity(href);
  const index = tabs.findIndex(tab => workspaceTabIdentity(tab.href) === identity);
  if (index < 0) return { tabs, next: undefined as T | undefined };
  const nextTabs = tabs.filter((_, tabIndex) => tabIndex !== index);
  return { tabs: nextTabs, next: nextTabs[Math.max(0, index - 1)] };
}
export function reorderWorkspaceTabs<T extends { href: string }>(tabs: T[], draggedHref: string, targetHref: string): T[] {
  const from = tabs.findIndex(tab => tab.href === draggedHref);
  const to = tabs.findIndex(tab => tab.href === targetHref);
  if (from < 0 || to < 0 || from === to) return tabs;
  const next = [...tabs];
  const [dragged] = next.splice(from, 1);
  next.splice(to, 0, dragged);
  return next;
}
export function workspaceRead<T>(key: string, initial: T): T { return values.has(key) ? values.get(key) as T : initial; }
export function workspaceWrite(key: string, value: unknown) { values.set(key, value); emit(); }
export function workspaceWriteQuiet(key: string, value: unknown) { values.set(key, value); }
function emit() { revision++; listeners.forEach(listener => listener()); }
export function subscribeWorkspace(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function workspaceRevision() { return revision; }
export function workspaceTitle(key: string) { return titles.get(key); }
export function setWorkspaceTitle(key: string, title: string) { if (titles.get(key) !== title) { titles.set(key, title); emit(); } }
export function workspaceIsDirty(key: string) { return Boolean(dirty.get(key)?.size); }
export function setWorkspaceDirty(key: string, source: string, changed: boolean) {
  const sources = dirty.get(key) ?? new Set<string>();
  if (sources.has(source) === changed) return;
  if (changed) sources.add(source); else sources.delete(source);
  dirty.set(key, sources);
  emit();
}
export function discardWorkspacePage(key: string) {
  for (const valueKey of values.keys()) if (valueKey.startsWith(`${key}\u0000`)) values.delete(valueKey);
  dirty.delete(key); titles.delete(key); emit();
}
export function workspaceHasUnsavedChanges(account: string) {
  return [...dirty].some(([key, sources]) => key.startsWith(`${account}\u0000`) && sources.size > 0);
}
export function markWorkspaceDraftSaved(key: string, name: string, serialized: string, reset = false) {
  if (reset) { discardWorkspacePage(key); return; }
  workspaceWrite(`${key}\u0000baseline:${name}`, serialized);
  setWorkspaceDirty(key, name, false);
}
