"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import MohasibToaster from "@/components/MohasibToaster";
import type { WorkspaceSettings } from "@/lib/workspace-settings.server";

const SettingsPopup = dynamic(() => import("@/app/(app)/settings/SettingsPopup"));
const SettingsPopupContext = createContext<((tab: string) => void) | null>(null);

export function useOpenSettings() {
  const open = useContext(SettingsPopupContext);
  const pathname = usePathname();

  return (href: string) => {
    if (!open || pathname === "/parametres" || pathname === "/settings") return false;
    const [path, query] = href.split("?");
    if (path !== "/parametres") return false;

    const tab = new URLSearchParams(query).get("tab");
    if (tab === "integrations") return false;
    open(tab || "entreprise");
    return true;
  };
}

export function SettingsLink({ href, ...props }: Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & { href: string }) {
  const openSettings = useOpenSettings();

  return <Link {...props} href={href} onNavigate={event => {
    if (openSettings(href)) event.preventDefault();
  }} />;
}

export default function SettingsPopupProvider({ children, enabled, initialSettings }: {
  children: ReactNode;
  enabled: boolean;
  initialSettings?: WorkspaceSettings;
}) {
  const [request, setRequest] = useState<{ pathname: string; tab: string } | null>(null);
  const [settings, setSettings] = useState(initialSettings);
  const [seed, setSeed] = useState(initialSettings);
  if (initialSettings !== seed) {
    setSeed(initialSettings);
    setSettings(initialSettings);
    if (seed && !initialSettings) setRequest(null);
  }

  useEffect(() => {
    if (!enabled || !initialSettings) return;
    void import("@/app/(app)/settings/SettingsPopup").catch(() => {});
  }, [enabled, initialSettings]);

  const pathname = usePathname();
  if (request && (!enabled || request.pathname !== pathname)) setRequest(null);

  return (
    <SettingsPopupContext.Provider value={enabled ? tab => setRequest({ pathname, tab }) : null}>
      {children}
      {enabled && request?.pathname === pathname ? (
        <SettingsPopup
          initialTab={request.tab}
          settings={settings}
          onSettingsLoaded={setSettings}
          onClose={() => setRequest(null)}
        />
      ) : <MohasibToaster />}
    </SettingsPopupContext.Provider>
  );
}
