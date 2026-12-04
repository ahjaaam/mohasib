"use client";

import { createContext, useContext } from "react";

const AccountOwnerContext = createContext<string | null>(null);
const WorkspaceAccountContext = createContext("guest");

export function AccountOwnerProvider({ ownerId, userId, children }: { ownerId: string; userId?: string | null; children: React.ReactNode }) {
  return <WorkspaceAccountContext.Provider value={`${ownerId}:${userId || ownerId}`}><AccountOwnerContext.Provider value={ownerId}>{children}</AccountOwnerContext.Provider></WorkspaceAccountContext.Provider>;
}

export function useWorkspaceAccountId() { return useContext(WorkspaceAccountContext); }

export function useAccountOwnerId() {
  const ownerId = useContext(AccountOwnerContext);
  if (ownerId === null) throw new Error("AccountOwnerProvider is missing");
  return ownerId;
}
