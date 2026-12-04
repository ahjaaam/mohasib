"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { Heading, Text } from "@astryxdesign/core/Text";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import frenchMessages from "@astryxdesign/core/locales/fr-FR.generated.js";
import { TextInput } from "@astryxdesign/core/TextInput";
import IntegrationCard, { IntegrationStatus } from "@/components/IntegrationCard";
import ManzaIntegration from "@/components/ManzaIntegration";
import YouCanIntegration from "@/components/YouCanIntegration";
import GoogleDriveIcon from "@/components/GoogleDriveIcon";
import { GmailLogo, OutlookLogo } from "@/components/IntegrationLogos";
import { ROUTES } from "../../../lib/routes";
import GoogleCalendarDeadlines from "./GoogleCalendarDeadlines";
import GoogleBusinessIntegration from "./GoogleBusinessIntegration";

interface Props {
  showGoogleBusiness?: boolean;
  company: {
    gmail_connected?: boolean;
    gmail_send_enabled?: boolean;
    gmail_send_connected?: boolean;
    gmail_send_email?: string | null;
    gmail_email?: string | null;
    gmail_last_sync?: string | null;
    gmail_import_count?: number | null;
    outlook_connected?: boolean;
    outlook_send_enabled?: boolean;
    outlook_send_connected?: boolean;
    outlook_send_email?: string | null;
    outlook_email?: string | null;
    outlook_last_sync?: string | null;
    outlook_import_count?: number | null;
  };
  dossierId?: string;
  onConnectionChange?: () => void;
}

function fmtRelative(iso: string | null | undefined): string {
  if (!iso) return "Jamais";
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "À l'instant";
  if (min < 60) return `Il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `Il y a ${h}h`;
  return `Il y a ${Math.floor(h / 24)} jour(s)`;
}

// Isolated component so useSearchParams doesn't require Suspense on the whole page
function OAuthFeedback() {
  const searchParams = useSearchParams();
  useEffect(() => {
    const success = searchParams.get("success");
    const error = searchParams.get("error");
    const googleBusiness = searchParams.get("googleBusiness");
    if (googleBusiness === "connected") toast.success("Google Business Profile connecté.");
    if (googleBusiness === "failed") toast.error("Connexion à Google Business Profile échouée. Réessayez.");
    if (googleBusiness === "unavailable") toast.error("Google Business Profile est en attente d’activation.");
    if (googleBusiness === "already-connected") toast.error("Déconnectez d’abord le compte Google actuel.");
    if (success === "youcan") toast.success("Boutique YouCan connectée. L’import des commandes va démarrer.");
    if (error === "youcan_failed") toast.error("YouCan n’a pas pu être connecté. Vérifiez les autorisations puis réessayez.");
    if (success === "gmail") toast.success("Gmail connecté pour la réception des documents");
    if (success === "gmail_send") toast.success("Gmail connecté pour l’envoi des emails");
    if (success === "outlook") toast.success("Outlook connecté pour la réception des documents");
    if (success === "outlook_send") toast.success("Outlook connecté pour l’envoi des emails");
    if (success === "google_drive") toast.success("Google Drive connecté avec succès");
    if (error === "gmail_failed") toast.error("Connexion Gmail échouée. Réessayez.");
    if (error === "outlook_failed") toast.error("Connexion Outlook échouée. Réessayez.");
    if (error === "gmail_not_configured") toast.error("OAuth Gmail n'est pas encore configuré côté serveur.");
    if (error === "outlook_not_configured") toast.error("OAuth Outlook n'est pas encore configuré côté serveur.");
    if (error === "gmail_invalid_state") toast.error("La demande Gmail a expiré ou n'est plus valide. Recommencez la connexion.");
    if (error === "outlook_invalid_state") toast.error("La demande Outlook a expiré ou n'est plus valide. Recommencez la connexion.");
    if (error === "drive_failed") toast.error("Connexion Google Drive échouée. Réessayez.");
    if (error === "drive_not_configured") toast.error("Google Drive n'est pas encore configuré côté serveur.");
    if (error === "drive_invalid_state") toast.error("La demande Google Drive a expiré. Recommencez la connexion.");
    if (error === "drive_owner_required") toast.error("Seul le propriétaire du compte peut connecter Google Drive.");
    if (error === "drive_account_mismatch") toast.error("Déconnectez d'abord le compte Google Drive actuel avant d'en utiliser un autre.");
  }, [searchParams]);
  return null;
}

function reloadConnections() {
  window.location.reload();
}

function normalizeSearch(value: string) {
  return value.trim().toLocaleLowerCase("fr").normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

const mailProviders = [
  { id: "gmail", name: "Gmail", Logo: GmailLogo },
  { id: "outlook", name: "Outlook", Logo: OutlookLogo },
] as const;

type MailProvider = (typeof mailProviders)[number];

export default function IntegrationsTab({ company, dossierId, showGoogleBusiness = false, onConnectionChange = reloadConnections }: Props) {
  const [query, setQuery] = useState("");
  const terms = normalizeSearch(query).split(/\s+/);
  const apps = [
    ...mailProviders.map(provider => ({
      id: provider.id,
      keywords: `${provider.name} email messagerie réception envoi documents factures ${provider.id === "outlook" ? "Microsoft" : "Google"}`,
      content: <MailboxCard company={company} provider={provider} dossierId={dossierId} onConnectionChange={onConnectionChange} />,
    })),
    ...(!dossierId ? [
      { id: "drive", keywords: "Google Drive stockage sauvegarde archives documents", content: <GoogleDriveCard /> },
      { id: "calendar", keywords: "Google Agenda Calendar calendrier événements échéances", content: <GoogleCalendarDeadlines /> },
    ] : []),
    { id: "youcan", keywords: "YouCan commerce boutique commandes ventes", content: <YouCanIntegration dossierId={dossierId} /> },
    { id: "manza", keywords: "Manza Zazu paiements règlements factures", content: <ManzaIntegration dossierId={dossierId} /> },
    ...(!dossierId && showGoogleBusiness ? [
      { id: "business", keywords: "Google Business Profile établissement fiche avis", content: <GoogleBusinessIntegration /> },
    ] : []),
  ].map(app => ({ ...app, visible: terms.every(term => normalizeSearch(app.keywords).includes(term)) }));
  const hasResults = apps.some(app => app.visible);
  const hasMailResults = apps.some(app => app.visible && mailProviders.some(provider => provider.id === app.id));

  return (
    <InternationalizationProvider locale="fr-MA" messages={{ "fr-MA": frenchMessages }}>
      <VStack gap={5}>
        <Suspense fallback={null}><OAuthFeedback /></Suspense>
        <HStack>
          <TextInput
            type="search" label="Rechercher une application" isLabelHidden
            placeholder="Rechercher une application" startIcon="search" hasClear
            autoComplete="off" value={query} onChange={setQuery}
            containerClassName="w-full sm:max-w-sm"
            onKeyDown={event => { if (event.key === "Escape") setQuery(""); }}
          />
        </HStack>
        {!hasResults && (
          <VStack gap={1} paddingBlock={4} role="status">
            <Heading level={2} className="text-base">Aucune application trouvée</Heading>
            <Text type="supporting">Essayez un autre nom ou recherchez par usage, comme « paiement ».</Text>
          </VStack>
        )}
        <Grid columns={{ minWidth: 300, max: 3 }} gap={4} align="stretch">
          {/* Keep each provider mounted so filtering preserves its settings and any active sync. */}
          {apps.map(app => (
            <section key={`${dossierId ?? "workspace"}-${app.id}`} id={`integration-${app.id}`} hidden={!app.visible} className="min-w-0">
              <Suspense fallback={<Text type="supporting">Chargement de l’intégration…</Text>}>
                {app.content}
              </Suspense>
            </section>
          ))}
        </Grid>
        {hasMailResults && (
          <VStack gap={1}>
            <Text as="p" type="supporting">
              Les factures reçues sont importées toutes les 15 minutes dans{" "}
              <Link href={dossierId ? ROUTES.COMPTABLE_PRO_DOSSIER_ACHATS(dossierId) : ROUTES.INBOX}>Achats</Link>.
            </Text>
            <Text as="p" type="supporting">
              Pour l’envoi, choisissez la même adresse que pour la réception, ou une autre. L’assistant vous demande de confirmer chaque envoi.
            </Text>
          </VStack>
        )}
      </VStack>
    </InternationalizationProvider>
  );
}

function MailboxCard({ company, provider: { id, name, Logo }, dossierId, onConnectionChange }: {
  company: Props["company"];
  provider: MailProvider;
  dossierId?: string;
  onConnectionChange: () => void;
}) {
  const receiving = !!company[`${id}_connected`];
  const sending = !!company[`${id}_send_connected`];
  const sendEnabled = !!company[`${id}_send_enabled`];
  const receivingEmail = company[`${id}_email`];
  const sendingEmail = company[`${id}_send_email`];
  const sameEmail = sendingEmail && receivingEmail && sendingEmail.toLowerCase() === receivingEmail.toLowerCase();
  const scope = dossierId ? { dossierId } : {};
  const connectHref = `/api/oauth/${id}/connect${dossierId ? `?dossierId=${encodeURIComponent(dossierId)}` : ""}`;
  const sendHref = `${connectHref}${dossierId ? "&" : "?"}purpose=send`;
  const [busy, setBusy] = useState<"sync" | "receive" | "send" | null>(null);

  async function disconnect(purpose: "receive" | "send") {
    const prompt = purpose === "send"
      ? `Déconnecter ${name} pour l’envoi ? La réception des documents reste connectée.`
      : `Déconnecter ${name} pour la réception des documents ? L’adresse d’envoi reste connectée.`;
    if (busy || !window.confirm(prompt)) return;
    setBusy(purpose);
    try {
      const response = await fetch(`/api/oauth/${id}/disconnect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(purpose === "send" ? { ...scope, purpose } : scope),
      });
      if (!response.ok) throw new Error();
      toast.success(purpose === "send" ? "Adresse d’envoi déconnectée" : `${name} déconnecté`);
      onConnectionChange();
    } catch {
      toast.error("Erreur lors de la déconnexion");
    } finally {
      setBusy(null);
    }
  }

  async function sync() {
    if (busy) return;
    setBusy("sync");
    try {
      const response = await fetch(`/api/oauth/${id}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(scope),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Erreur de synchronisation");
      if (id === "gmail") {
        toast.success(data.messagesFound
          ? `${data.messagesFound} email(s) trouvé(s) · ${data.imported ?? 0} document(s) importé(s)`
          : `${data.messagesScanned ?? 0} email(s) vérifié(s), aucune facture trouvée`);
      } else {
        toast.success(data.imported
          ? `${data.imported} document(s) importé(s) depuis Outlook`
          : `${data.messagesScanned ?? 0} email(s) vérifié(s), ${data.attachmentsFound ?? 0} pièce(s) jointe(s) trouvée(s)`);
      }
      onConnectionChange();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erreur de synchronisation", { duration: 5000 });
    } finally {
      setBusy(null);
    }
  }

  return (
    <IntegrationCard
      name={name} icon={<Logo />}
      description="Importez vos factures reçues et envoyez vos factures et relances."
      state={receiving || (sending && sendEnabled) ? "connected" : sending ? "reconnect" : "disconnected"}
    >
      <VStack gap={3}>
        <Divider />
        <VStack gap={1}>
          <HStack gap={1} hAlign="between" vAlign="center" wrap="wrap">
            <Heading level={3} weight="medium" className="text-sm">Réception des documents</Heading>
            <IntegrationStatus state={receiving ? "connected" : "disconnected"} />
          </HStack>
          {receivingEmail && receiving && <Text type="supporting">{receivingEmail}</Text>}
          {receiving ? (
            <>
              <Text type="supporting">
                Dernière synchronisation · {fmtRelative(company[`${id}_last_sync`])}<br />
                Factures importées ce mois-ci · {company[`${id}_import_count`] ?? 0}
              </Text>
              <HStack gap={2} wrap="wrap">
                <Button size="sm" label="Synchroniser" variant="secondary" isLoading={busy === "sync"}
                  isDisabled={busy !== null && busy !== "sync"} onClick={() => void sync()} />
                <Button size="sm" label="Déconnecter" aria-label={`Déconnecter ${name} pour la réception`}
                  variant="secondary" isLoading={busy === "receive"} isDisabled={busy !== null && busy !== "receive"}
                  onClick={() => void disconnect("receive")} />
              </HStack>
            </>
          ) : (
            <HStack>
              <Button size="sm" variant="primary" label={`Connecter ${name}`} href={connectHref} />
            </HStack>
          )}
        </VStack>
        <Divider />
        <VStack gap={1}>
          <HStack gap={1} hAlign="between" vAlign="center" wrap="wrap">
            <Heading level={3} weight="medium" className="text-sm">Envoi des emails</Heading>
            <IntegrationStatus state={sending ? sendEnabled ? "connected" : "reconnect" : "disconnected"} />
          </HStack>
          {sendingEmail && sending && <Text type="supporting">{sendingEmail}</Text>}
          {sameEmail && <Text type="supporting">Même adresse que pour la réception ; connexion d’envoi indépendante.</Text>}
          <HStack gap={2} wrap="wrap">
            <Button size="sm" variant="secondary" href={sendHref}
              label={sending ? sendEnabled ? "Changer ou reconnecter l’adresse" : "Autoriser l’envoi" : `Connecter ${name} pour envoyer`} />
            {sending && <Button size="sm" label="Déconnecter l’envoi" aria-label={`Déconnecter l’envoi ${name}`}
              variant="secondary" isLoading={busy === "send"} isDisabled={busy !== null && busy !== "send"}
              onClick={() => void disconnect("send")} />}
          </HStack>
        </VStack>
      </VStack>
    </IntegrationCard>
  );
}

function GoogleDriveCard() {
  const [status, setStatus] = useState<{ connected: boolean; email: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/google-drive/archives", { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        setStatus(await response.json());
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);

  async function disconnect() {
    if (!window.confirm("Déconnecter Google Drive ? Les fichiers resteront dans Drive.")) return;
    setDisconnecting(true);
    try {
      const response = await fetch("/api/oauth/google-drive/disconnect", { method: "POST" });
      if (!response.ok) throw new Error();
      setStatus({ connected: false, email: null });
      toast.success("Google Drive déconnecté");
    } catch {
      toast.error("Erreur lors de la déconnexion de Google Drive");
    } finally {
      setDisconnecting(false);
    }
  }

  return (
    <IntegrationCard
      name="Google Drive" icon={<GoogleDriveIcon size={24} />}
      description="Sauvegardez automatiquement vos documents archivés dans Google Drive."
      state={status ? status.connected ? "connected" : "disconnected" : failed ? "unavailable" : "pending"}
    >
      {status && (
        <VStack gap={2}>
          {status.connected ? (
            <>
              {status.email && <Text type="supporting">{status.email}</Text>}
              <HStack>
                <Button size="sm" label="Déconnecter Google Drive" variant="secondary" isLoading={disconnecting}
                  onClick={() => void disconnect()} />
              </HStack>
            </>
          ) : (
            <HStack>
              <Button size="sm" label="Connecter Google Drive" variant="primary" href="/api/oauth/google-drive/connect" />
            </HStack>
          )}
        </VStack>
      )}
    </IntegrationCard>
  );
}
