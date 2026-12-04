"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Store } from "lucide-react";
import IntegrationCard from "@/components/IntegrationCard";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { List, ListItem } from "@astryxdesign/core/List";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import toast from "react-hot-toast";
import {
  GOOGLE_BUSINESS_REPLY_BYTES, type GoogleBusinessAccount, type GoogleBusinessLocation,
  type GoogleBusinessReview, type GoogleBusinessReviewReply, type GoogleBusinessReviews,
  type GoogleBusinessStatus,
} from "../../../lib/google-business";

const ENDPOINT = "/api/integrations/google-business";
const CONNECT = "/api/oauth/google-business/connect";
const RATINGS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

async function request<T>(path = "", connectionId?: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers = new Headers();
  if (connectionId) headers.set("X-Google-Business-Connection", connectionId);
  if (body) headers.set("Content-Type", "application/json");
  const response = await fetch(ENDPOINT + path, {
    method, headers, cache: "no-store", signal,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(result?.error ?? "Impossible de joindre Google Business Profile.");
  }
  return result;
}

function useGooglePage<T>(connectionId: string, path: string) {
  const [pages, setPages] = useState<T[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (pageToken?: string, signal?: AbortSignal) => {
    setError("");
    setLoading(true);
    try {
      const params = new URLSearchParams(path);
      if (pageToken) params.set("pageToken", pageToken);
      const page = await request<T>(`?${params}`, connectionId, "GET", undefined, signal);
      if (!signal?.aborted) setPages(current => pageToken ? [...current, page] : [page]);
    } catch (error) {
      if (!signal?.aborted) setError(message(error));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [connectionId, path]);

  useEffect(() => {
    const controller = new AbortController();
    void load(undefined, controller.signal);
    return () => controller.abort();
  }, [load]);

  return { pages, loading, error, load };
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "Une erreur est survenue. Réessayez.";
}

function PageControls({ loader, nextPageToken, label }: {
  loader: Pick<ReturnType<typeof useGooglePage>, "error" | "loading" | "load">;
  nextPageToken?: string;
  label: string;
}) {
  return (
    <VStack gap={2} align="start">
      {loader.error && <Text as="p" role="alert">{loader.error}</Text>}
      {nextPageToken || loader.error ? (
        <Button size="sm" label={loader.error ? "Réessayer" : label}
          isLoading={loader.loading} onClick={() => void loader.load(nextPageToken)} />
      ) : loader.loading ? (
        <Text as="p" role="status" color="secondary">Chargement…</Text>
      ) : null}
    </VStack>
  );
}

export default function GoogleBusinessIntegration() {
  const status = useGooglePage<GoogleBusinessStatus>("", "");
  const connection = status.pages[0];
  const connectionId = connection?.connectionId;
  const [open, setOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  async function disconnect(connectionId: string) {
    if (!window.confirm("Déconnecter Google Business Profile de Mohasib ?")) return;
    setDisconnecting(true);
    try {
      const { revoked } = await request<{ revoked: boolean }>("", connectionId, "DELETE");
      await status.load();
      setOpen(false);
      toast.success("Google Business Profile déconnecté de Mohasib.");
      if (!revoked) {
        toast.error("Retirez aussi l’accès Mohasib dans les connexions de votre compte Google.", { duration: 8000 });
      }
    } catch (error) {
      toast.error(message(error));
    } finally {
      setDisconnecting(false);
    }
  }

  return (
    <>
      <IntegrationCard name="Google Business Profile" icon={<Icon icon={Store} size="lg" />}
        description="Gérez vos fiches d’établissement et répondez aux avis Google."
        state={connectionId ? "connected" : status.loading ? "pending" : connection?.configured ? "disconnected" : "unavailable"}>
        <VStack gap={2}>
          {!connection && status.error && <PageControls loader={status} label="Réessayer" />}
          {connectionId ? (
            <HStack>
              <Button size="sm" variant="secondary" label="Gérer les établissements" onClick={() => setOpen(true)} />
            </HStack>
          ) : connection?.configured ? (
            <HStack>
              <Button size="sm" variant="primary" href={CONNECT} label="Connecter un compte Google" />
            </HStack>
          ) : connection && (
            <Text as="p" type="supporting">Cette intégration est en attente d’activation.</Text>
          )}
        </VStack>
      </IntegrationCard>
      {open && connectionId && (
        <WorkspaceFormDrawer title="Google Business Profile" open={open} saving={disconnecting} onClose={() => setOpen(false)}>
          <VStack gap={4} padding={4}>
            <Button size="sm" variant="secondary" label="Déconnecter le compte Google" isLoading={disconnecting}
              onClick={() => void disconnect(connectionId)} />
            {disconnecting ? null : <GoogleAccounts key={connectionId} connectionId={connectionId} />}
          </VStack>
        </WorkspaceFormDrawer>
      )}
    </>
  );
}

function GoogleAccounts({ connectionId }: { connectionId: string }) {
  const loader = useGooglePage<{ accounts?: GoogleBusinessAccount[]; nextPageToken?: string }>(connectionId, "view=accounts");
  const accounts = loader.pages.flatMap(page => page.accounts ?? []);
  const [selected, setSelected] = useState("");
  const nextPageToken = loader.pages.at(-1)?.nextPageToken;
  const account = selected || (accounts.length === 1 && !nextPageToken ? accounts[0].name : "");
  return (
    <VStack gap={3}>
      {accounts.length > 0 && (
        <Selector label="Compte Business Profile" value={account} onChange={setSelected}
          placeholder="Choisir un compte" hasSearch searchPlaceholder="Rechercher un compte"
          options={accounts.map(item => ({ value: item.name, label: item.accountName }))} />
      )}
      {!loader.loading && !loader.error && accounts.length === 0 && (
        <Text as="p" color="secondary">Ce compte Google ne gère aucun compte Business Profile.</Text>
      )}
      <PageControls loader={loader} nextPageToken={nextPageToken} label="Plus de comptes" />
      {account && <GoogleLocations key={account} connectionId={connectionId} account={account} />}
    </VStack>
  );
}

function GoogleLocations({ connectionId, account }: { connectionId: string; account: string }) {
  const path = new URLSearchParams({ view: "locations", account }).toString();
  const loader = useGooglePage<{ locations?: GoogleBusinessLocation[]; nextPageToken?: string }>(connectionId, path);
  const locations = loader.pages.flatMap(page => page.locations ?? []);
  const [selected, setSelected] = useState("");
  const [updated, setUpdated] = useState<Record<string, GoogleBusinessLocation>>({});
  const nextPageToken = loader.pages.at(-1)?.nextPageToken;
  const name = selected || (locations.length === 1 && !nextPageToken ? locations[0].name : "");
  const location = updated[name] ?? locations.find(item => item.name === name);
  return (
    <VStack gap={3}>
      {locations.length > 0 && (
        <Selector label="Établissement" value={name} onChange={setSelected}
          placeholder="Choisir un établissement" hasSearch searchPlaceholder="Rechercher un établissement"
          options={locations.map(item => ({
            value: item.name,
            label: (updated[item.name] ?? item).title,
            description: [item.storefrontAddress?.addressLines?.join(", "), item.storefrontAddress?.locality]
              .filter(Boolean).join(", "),
          }))} />
      )}
      {!loader.loading && !loader.error && locations.length === 0 && (
        <Text as="p" color="secondary">Aucune fiche d’établissement accessible pour ce compte.</Text>
      )}
      <PageControls loader={loader} nextPageToken={nextPageToken} label="Plus d’établissements" />
      {location && (
        <VStack key={location.name} gap={5}>
          <GoogleListing connectionId={connectionId} location={location}
            onSaved={value => setUpdated(current => ({ ...current, [location.name]: value }))} />
          <GoogleReviews connectionId={connectionId} account={account} location={location.name} />
        </VStack>
      )}
    </VStack>
  );
}

function listingFields(location: GoogleBusinessLocation) {
  return {
    title: location.title,
    phone: location.phoneNumbers?.primaryPhone ?? "",
    website: location.websiteUri ?? "",
    description: location.profile?.description ?? "",
  };
}

function GoogleListing({ connectionId, location, onSaved }: {
  connectionId: string; location: GoogleBusinessLocation; onSaved: (location: GoogleBusinessLocation) => void;
}) {
  const initial = listingFields(location);
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const fields = Object.fromEntries((Object.keys(draft) as (keyof typeof draft)[])
    .filter(field => draft[field].trim() !== initial[field])
    .map(field => [field, draft[field].trim()]));

  const phoneValid = !("phone" in fields) || (draft.phone.trim().length > 0 && draft.phone.trim().length <= 80);
  const canSave = !!draft.title.trim() && phoneValid && draft.description.trim().length <= 750 && Object.keys(fields).length > 0;

  async function save() {
    if (!canSave || saving) return;
    setSaving(true);
    try {
      const result = await request<GoogleBusinessLocation>("", connectionId, "POST", {
        action: "save-listing", location: location.name, fields,
      });
      const saved = {
        ...location,
        ...result,
        websiteUri: result.websiteUri ?? ("website" in fields ? undefined : location.websiteUri),
        phoneNumbers: result.phoneNumbers ?? ("phone" in fields ? undefined : location.phoneNumbers),
        profile: result.profile ?? ("description" in fields ? undefined : location.profile),
      };
      setDraft(listingFields(saved));
      onSaved(saved);
      toast.success("Modifications transmises à Google.");
    } catch (error) {
      toast.error(message(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <VStack as="form" gap={3} onSubmit={event => { event.preventDefault(); void save(); }}>
      <Heading level={4}>Détails de la fiche</Heading>
      <TextInput label="Nom de l’établissement" value={draft.title}
        onChange={title => setDraft({ ...draft, title })} isDisabled={saving} />
      <TextInput label="Téléphone" type="tel" value={draft.phone}
        onChange={phone => setDraft({ ...draft, phone })} isDisabled={saving}
        status={phoneValid ? undefined : { type: "error", message: "Saisissez un numéro de téléphone valide." }} />
      <TextInput label="Site web" type="url" value={draft.website}
        onChange={website => setDraft({ ...draft, website })} isDisabled={saving} />
      <TextArea label="Description" rows={3} maxLength={750} value={draft.description}
        onChange={description => setDraft({ ...draft, description })} isDisabled={saving} />
      <HStack>
        <Button label="Enregistrer sur Google" variant="primary" type="submit" isLoading={saving}
          isDisabled={!canSave} />
      </HStack>
    </VStack>
  );
}

function GoogleReviews({ connectionId, account, location }: { connectionId: string; account: string; location: string }) {
  const path = new URLSearchParams({ view: "reviews", account, location }).toString();
  const loader = useGooglePage<GoogleBusinessReviews>(connectionId, path);
  const reviews = [...new Map(loader.pages.flatMap(page => (page.reviews ?? [])
    .map(review => [review.reviewId, review] as const))).values()];
  const summary = loader.pages[0];

  return (
    <VStack gap={2}>
      <Heading level={4}>Avis Google</Heading>
      {!!summary?.totalReviewCount && (
        <Text as="p" color="secondary">
          {summary.averageRating?.toLocaleString("fr-MA", { maximumFractionDigits: 1 }) ?? "—"}/5 · {summary.totalReviewCount} avis
        </Text>
      )}
      {summary && reviews.length === 0 && <Text as="p" color="secondary">Aucun avis pour cet établissement.</Text>}
      {reviews.length > 0 && (
        <List hasDividers edge="flush">
          {reviews.map(review => (
            <GoogleReviewRow key={review.reviewId} review={review} account={account}
              location={location} connectionId={connectionId} />
          ))}
        </List>
      )}
      <PageControls loader={loader} nextPageToken={loader.pages.at(-1)?.nextPageToken} label="Plus d’avis" />
    </VStack>
  );
}

function GoogleReviewRow({ review, connectionId, account, location }: {
  review: GoogleBusinessReview; connectionId: string; account: string; location: string;
}) {
  const [reply, setReply] = useState(review.reviewReply);
  const [draft, setDraft] = useState(reply?.comment ?? "");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const rating = RATINGS[review.starRating];
  const date = review.createTime && new Date(review.createTime).toLocaleDateString("fr-MA", { timeZone: "Africa/Casablanca" });
  const valid = draft.trim().length > 0 && new TextEncoder().encode(draft.trim()).length <= GOOGLE_BUSINESS_REPLY_BYTES;

  async function save(remove = false) {
    if (remove && !window.confirm("Supprimer votre réponse publique à cet avis Google ?")) return;
    setBusy(true);
    try {
      const target = { account, location, review: review.reviewId };
      if (remove) {
        await request("", connectionId, "POST", { ...target, action: "delete-reply" });
        setReply(undefined);
        toast.success("Réponse supprimée.");
      } else {
        const response = await request<GoogleBusinessReviewReply>("", connectionId, "POST", {
          ...target, action: "save-reply", comment: draft.trim(),
        });
        setReply(response);
        toast.success("Réponse transmise à Google.");
      }
      setEditing(false);
    } catch (error) {
      toast.error(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ListItem label={review.reviewer?.displayName || "Utilisateur Google"} description={
      <VStack gap={2} className="py-1">
        <Text as="p" type="supporting" color="secondary">{[rating && `${rating}/5`, date].filter(Boolean).join(" · ")}</Text>
        {review.comment && <Text as="p" className="whitespace-pre-wrap">{review.comment}</Text>}
        {reply && !editing && (
          <VStack gap={1}>
            <Text as="p" type="label">Votre réponse</Text>
            <Text as="p" className="whitespace-pre-wrap">{reply.comment}</Text>
            {reply.reviewReplyState === "PENDING" && <Text as="p" color="secondary">En cours de modération par Google</Text>}
            {reply.reviewReplyState === "REJECTED" && <Text as="p" color="secondary">Réponse refusée par Google</Text>}
          </VStack>
        )}
        {editing ? (
          <>
            <TextArea label="Réponse publique" rows={3} value={draft} onChange={setDraft} isDisabled={busy} />
            {draft.trim() && !valid && <Text as="p" role="alert">Votre réponse dépasse la longueur autorisée par Google.</Text>}
            <HStack gap={2} wrap="wrap">
              <Button label="Envoyer à Google" size="sm" variant="primary" isLoading={busy}
                isDisabled={!valid} onClick={() => void save()} />
              <Button label="Annuler" size="sm" variant="ghost" isDisabled={busy} onClick={() => setEditing(false)} />
            </HStack>
          </>
        ) : (
          <HStack gap={2} wrap="wrap">
            <Button label={reply ? "Modifier la réponse" : "Répondre"} size="sm" isDisabled={busy}
              onClick={() => { setDraft(reply?.comment ?? ""); setEditing(true); }} />
            {reply && (
              <Button label="Supprimer la réponse" size="sm" variant="ghost" isLoading={busy} onClick={() => void save(true)} />
            )}
          </HStack>
        )}
      </VStack>
    } />
  );
}
