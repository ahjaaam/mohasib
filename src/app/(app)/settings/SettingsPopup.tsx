"use client";

import { useEffect, useState } from "react";
import { Dialog } from "@astryxdesign/core/Dialog";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { X } from "lucide-react";
import MohasibToaster from "@/components/MohasibToaster";
import type { WorkspaceSettings } from "@/lib/workspace-settings.server";
import SettingsShell from "./SettingsShell";

export default function SettingsPopup({ initialTab, settings, onSettingsLoaded, onClose }: {
  initialTab: string;
  settings?: WorkspaceSettings;
  onSettingsLoaded: (value: WorkspaceSettings | undefined) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState(initialTab);
  const [needsInitialLoad] = useState(!settings);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const loadError = "Impossible de charger les paramètres de l’entreprise.";

  useEffect(() => {
    if (!needsInitialLoad && revision === 0) return;

    const controller = new AbortController();
    fetch("/api/settings", { signal: controller.signal })
      .then(async response => {
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          onSettingsLoaded(undefined);
          setError("Vous n’avez pas accès aux paramètres de ce compte.");
          return;
        }
        if (!response.ok) throw new Error(loadError);
        const result: WorkspaceSettings = await response.json();
        if (!controller.signal.aborted) {
          onSettingsLoaded(result);
          setError("");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(loadError);
      });

    return () => controller.abort();
  }, [needsInitialLoad, revision, loadError, onSettingsLoaded]);

  return (
    <Dialog isOpen aria-label="Paramètres" onOpenChange={open => { if (!open) onClose(); }}
      purpose="form" width="90vw" maxHeight="90dvh" padding={0}>
      <MohasibToaster />
      <VStack className="relative mx-auto min-h-0 w-full overflow-hidden" height="86dvh">
        <VStack className="absolute right-3 top-3 z-10">
          <IconButton label="Fermer les paramètres" icon={<X aria-hidden="true" />} variant="ghost" onClick={onClose} />
        </VStack>
        {settings && !error ? (
          <SettingsShell {...settings} popup={{ tab, onSelectTab: setTab, refresh: () => setRevision(value => value + 1) }} />
        ) : (
          <VStack padding={8}>
            <Text as="p" role={error ? "alert" : "status"}>{error || "Chargement des paramètres…"}</Text>
          </VStack>
        )}
      </VStack>
    </Dialog>
  );
}
