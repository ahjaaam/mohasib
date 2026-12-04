"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import IntegrationCard from "@/components/IntegrationCard";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";

const API = "/api/integrations/google-calendar";
const CONNECT = "/api/oauth/google-calendar/connect";

type Status = {
  configured: boolean;
  needsReconnect: boolean;
  connected: boolean;
  email: string | null;
  lastSyncedAt: string | null;
};

class CalendarRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function requestStatus(method = "GET", signal?: AbortSignal): Promise<Status> {
  const response = await fetch(API, { method, headers: { "X-Mohasib-Action": "google-calendar" }, signal });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new CalendarRequestError(response.status, data?.error ?? "Google Agenda est momentanément indisponible.");
  return data;
}

export default function GoogleCalendarDeadlines() {
  const result = useSearchParams().get("calendar");
  const [status, setStatus] = useState<Status | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<"POST" | "DELETE" | null>(null);
  const [reconnect, setReconnect] = useState(false);
  const [feedback, setFeedback] = useState(
    result === "failed" ? "La connexion à Google Agenda a échoué. Réessayez en autorisant l’accès à votre agenda."
      : result === "sync-pending" ? "Google Agenda connecté. Lancez une synchronisation pour envoyer vos événements."
      : result === "unavailable" ? "Google Agenda est indisponible sur ce serveur." : "",
  );

  useEffect(() => {
    const controller = new AbortController();
    requestStatus("GET", controller.signal).then(setStatus).catch(error => {
      if (!controller.signal.aborted) {
        setFailed(true);
        setFeedback(error.message);
      }
    });
    return () => controller.abort();
  }, []);

  async function change(method: "POST" | "DELETE") {
    setPending(method);
    setFeedback("");
    try {
      setStatus(await requestStatus(method));
      setReconnect(false);
      setFeedback(method === "POST" ? "Événements et échéances synchronisés dans Google Agenda." : "Compte Google déconnecté. Les événements existants restent dans votre agenda.");
    } catch (error) {
      setReconnect(method === "POST" && error instanceof CalendarRequestError && error.status === 401);
      setFeedback(error instanceof Error ? error.message : "Google Agenda est momentanément indisponible.");
    } finally {
      setPending(null);
    }
  }

  return (
    <IntegrationCard name="Google Agenda" icon={<Icon icon="calendar" size="lg" />}
      description="Synchronisez vos échéances et événements entre Mohasib et Google Agenda."
      state={status?.connected
        ? reconnect || status.needsReconnect ? "reconnect" : "connected"
        : status ? status.configured ? "disconnected" : "unavailable" : failed ? "unavailable" : "pending"}>
      <VStack gap={2}>
        {status?.connected && (
          <Text as="p" type="supporting">
            {status.email}
            {status.lastSyncedAt && ` · Dernière synchronisation le ${new Intl.DateTimeFormat("fr-MA", {
              dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Casablanca",
            }).format(new Date(status.lastSyncedAt))}.`}
          </Text>
        )}
        {status && !status.configured && <Text as="p" type="supporting">Google Agenda est indisponible sur ce serveur.</Text>}
        {status?.needsReconnect && <Text as="p" type="supporting">Reconnectez votre compte pour autoriser l’affichage des événements Google dans Mohasib.</Text>}
        <HStack gap={2} wrap="wrap">
          {status?.connected ? (
            <>
              <Button label="Synchroniser le calendrier" size="sm" isLoading={pending === "POST"} isDisabled={!status.configured || pending === "DELETE"} clickAction={() => change("POST")} />
              {(reconnect || status.needsReconnect) && status.configured && <Button label="Reconnecter Google Agenda" size="sm" href={CONNECT} />}
              <Button label="Déconnecter" aria-label="Déconnecter Google Agenda" size="sm" variant="secondary" isLoading={pending === "DELETE"} isDisabled={pending === "POST"} clickAction={() => change("DELETE")} />
            </>
          ) : status?.configured && (
            <Button label="Connecter Google Agenda" variant="primary" size="sm" href={CONNECT} />
          )}
        </HStack>
        <output aria-live="polite">{feedback && <Text type="supporting">{feedback}</Text>}</output>
      </VStack>
    </IntegrationCard>
  );
}
