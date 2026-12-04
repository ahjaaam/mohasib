"use client";

import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useWorkspaceAccountId } from "@/hooks/useAccountOwner";
import { workspacePageKey, workspaceRead, workspaceWrite, subscribeWorkspace, workspaceRevision, setWorkspaceDirty, markWorkspaceDraftSaved } from "@/lib/workspace-session";

export const WorkspaceHrefContext = createContext<string | null>(null);

export function useWorkspacePageKey() {
  const href = useContext(WorkspaceHrefContext);
  const account = useWorkspaceAccountId();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  return workspacePageKey(account, href ?? `${pathname}${query ? `?${query}` : ""}`);
}

export function useWorkspaceState<T>(name: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const pageKey = useWorkspacePageKey();
  const key = `${pageKey}\u0000${name}`;
  const resolveInitial = () => typeof initial === "function" ? (initial as () => T)() : initial;
  const [defaults, setDefaults] = useState(() => ({ key, value: resolveInitial() }));
  let defaultValue = defaults.value;
  if (defaults.key !== key) {
    defaultValue = resolveInitial();
    setDefaults({ key, value: defaultValue });
  }
  const snapshot = useCallback(() => workspaceRead(key, defaultValue), [key, defaultValue]);
  const value = useSyncExternalStore(subscribeWorkspace, snapshot, () => defaultValue);
  const setValue = useCallback<Dispatch<SetStateAction<T>>>((next) => {
    const previous = workspaceRead(key, defaultValue);
    const resolved = typeof next === "function" ? (next as (value: T) => T)(previous) : next;
    if (!Object.is(previous, resolved)) workspaceWrite(key, resolved);
  }, [key, defaultValue]);
  return [value, setValue];
}

export function useWorkspaceDirty(name: string, changed: boolean) {
  const key = useWorkspacePageKey();
  useEffect(() => { setWorkspaceDirty(key, name, changed); }, [key, name, changed]);
}

export function useWorkspaceDraft(name: string, data: unknown) {
  const key = useWorkspacePageKey();
  const serialized = JSON.stringify(data);
  const baselineKey = `${key}\u0000baseline:${name}`;
  const [baseline] = useWorkspaceState(`baseline:${name}`, serialized);
  useEffect(() => {
    // Keep the original baseline across unmounts, even before the first edit.
    if (workspaceRead(baselineKey, null) === null) workspaceWrite(baselineKey, baseline);
    setWorkspaceDirty(key, name, serialized !== baseline);
  }, [key, baselineKey, name, serialized, baseline]);
  return useCallback((reset = false) => {
    markWorkspaceDraftSaved(key, name, serialized, reset);
  }, [key, name, serialized]);
}

export function useWorkspaceRevision() { return useSyncExternalStore(subscribeWorkspace, workspaceRevision, () => 0); }
