"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import IntegrationCard from "@/components/IntegrationCard";
import { ManzaLogo } from "@/components/IntegrationLogos";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";

type Status = {
  connected: boolean;
  mode?: string;
  entity_name?: string;
  account_name?: string;
  webhook_ready: boolean;
  notice?: string;
  live_available: boolean;
};

export default function ManzaIntegration({ dossierId }: { dossierId?: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [key, setKey] = useState("");
  const [mode, setMode] = useState("sandbox");
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string }>>([]);
  const [account, setAccount] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const url = `/api/integrations/manza${dossierId ? `?dossierId=${encodeURIComponent(dossierId)}` : ""}`;

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(url, { signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Manza est indisponible.");
    setStatus(data);
  }, [url]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [refresh]);

  function clearAccounts() {
    setAccounts([]);
    setAccount("");
  }

  async function run(operation: "connect" | "disconnect" | "webhook") {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/integrations/manza", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation, dossierId,
          ...(operation === "connect" ? { api_key: key, mode, account_id: account || undefined } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Manza est indisponible.");
      if (result.needs_account) {
        setAccounts(result.accounts);
        setAccount(result.accounts[0]?.id ?? "");
        return;
      }
      setKey("");
      clearAccounts();
      await refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Manza est indisponible.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <IntegrationCard name="Manza" icon={<ManzaLogo />}
        description="Ajoutez un lien de paiement à vos factures et suivez vos règlements."
        state={status ? status.connected ? "connected" : "disconnected" : error ? "unavailable" : "pending"}>
        {status && (
          <VStack gap={2}>
            {status.connected && <Text type="supporting">{status.account_name}</Text>}
            <HStack>
              <Button size="sm" variant={status.connected ? "secondary" : "primary"}
                label={status.connected ? "Gérer Manza" : "Configurer Manza"} onClick={() => setOpen(true)} />
            </HStack>
          </VStack>
        )}
        {!status && error && <Text as="p" role="alert" type="supporting">{error}</Text>}
      </IntegrationCard>
      {open && status && (
        <WorkspaceFormDrawer title="Manza (ex-Zazu)" open={open} saving={busy} onClose={() => {
          setOpen(false);
          setKey("");
          setError("");
          clearAccounts();
        }}>
          <VStack gap={4} padding={4}>
            {error && <Text as="p" role="alert">{error}</Text>}
            {status.connected ? (
              <>
                <Text>{[status.entity_name, status.account_name, status.mode === "sandbox" ? "Test (aucun règlement réel)" : "Production"].filter(Boolean).join(" · ")}</Text>
                {!status.webhook_ready && <Text type="supporting">Les notifications de paiement restent à configurer.</Text>}
                {status.notice && <Text type="supporting">{status.notice}</Text>}
                <HStack gap={2} wrap="wrap">
                  {!status.webhook_ready && <Button size="sm" variant="primary" label="Configurer les notifications"
                    clickAction={() => run("webhook")} isDisabled={busy} />}
                  <Button size="sm" variant="secondary" label="Déconnecter Manza" clickAction={() => run("disconnect")} isDisabled={busy} />
                </HStack>
                <Text type="supporting">La déconnexion conserve les liens déjà envoyés. Les règlements sont ajoutés à Mohasib après votre confirmation.</Text>
              </>
            ) : (
              <form onSubmit={event => { event.preventDefault(); void run("connect"); }}>
                <FormLayout>
                  {status.live_available ? (
                    <Selector label="Environnement" value={mode}
                      options={[{ value: "sandbox", label: "Test (compte sandbox Maroc)" }, { value: "live", label: "Production" }]}
                      onChange={value => { setMode(value); clearAccounts(); }} />
                  ) : <Text type="supporting">Environnement de test · Compte sandbox Maroc</Text>}
                  <TextInput label="Clé API Manza" type="password" autoComplete="off" isRequired
                    value={key} onChange={value => { setKey(value); clearAccounts(); }}
                    placeholder="Clé de votre entreprise Manza" />
                  <Text type="supporting">Dans Manza, ouvrez Paramètres → Développeur → Clés API. Autorisez la lecture de l’entreprise et des comptes, la lecture et la création des liens de paiement et la gestion des notifications.</Text>
                  {!!accounts.length && (
                    <Selector label="Compte de réception en MAD" value={account} onChange={setAccount}
                      options={accounts.map(item => ({ value: item.id, label: item.name }))} />
                  )}
                  <Button size="sm" variant="primary" type="submit" isLoading={busy} isDisabled={!key.trim()} label="Connecter Manza" />
                </FormLayout>
              </form>
            )}
          </VStack>
        </WorkspaceFormDrawer>
      )}
    </>
  );
}
