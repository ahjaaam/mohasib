import "server-only";
import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import { can } from "@/lib/rbac";
import { createVersion, logAudit } from "@/lib/audit";
import { getRequestMeta } from "@/lib/request-meta";
import { normalizeClientName } from "./chat-agent";
import type { ConversationScope } from "./conversation-context.server";

const FIELDS = ["name", "email", "phone", "address", "city", "ice", "rc", "notes"] as const;
const SELECT = "id,name,email,phone,address,city,ice,rc,notes,updated_at";
type Fields = Partial<Record<typeof FIELDS[number], string | null>>;
type ClientRow = Fields & { id: string; name: string; updated_at: string };
export class ClientToolError extends Error {}
function validate(input: unknown, creating: boolean): Fields {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ClientToolError("Précisez les informations du client.");
  const data: Fields = {};
  const limits: Record<string, number> = { name: 200, email: 254, phone: 80, address: 600, city: 120, ice: 30, rc: 100, notes: 4000 };
  for (const [key, value] of Object.entries(input)) {
    if (!FIELDS.includes(key as typeof FIELDS[number])) throw new ClientToolError(`Le champ ${key} ne peut pas être modifié depuis cet outil.`);
    if (value !== null && typeof value !== "string") throw new ClientToolError(`Le champ ${key} doit être du texte.`);
    let text = typeof value === "string" ? value.trim() : null;
    if (text && text.length > limits[key]) throw new ClientToolError(`Le champ ${key} est trop long.`);
    if (key === "name" && !text) throw new ClientToolError("Indiquez le nom ou la raison sociale du client.");
    if (key === "email" && text && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) || /[\r\n]/.test(text))) throw new ClientToolError("L’adresse email du client est invalide.");
    if (key === "ice" && text) { text = text.replace(/\s/g, ""); if (!/^\d{15}$/.test(text)) throw new ClientToolError("L’ICE doit contenir 15 chiffres, ou être omis s’il n’est pas connu."); }
    data[key as typeof FIELDS[number]] = text || null;
  }
  if (creating && !data.name) throw new ClientToolError("Indiquez le nom ou la raison sociale du client.");
  if (data.name && /^(?:mon nouveau client|nouveau client|new client|new customer|client inconnu)$/.test(normalizeClientName(data.name))) throw new ClientToolError("Quel est le nom ou la raison sociale de ce nouveau client ?");
  if (!Object.keys(data).length) throw new ClientToolError("Précisez au moins un champ à modifier.");
  return data;
}
async function authorize(scope: ConversationScope, write: boolean) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user || user.id !== scope.actorId || await resolveAccountOwnerId(user.id) !== scope.ownerId) throw new ClientToolError("Accès refusé à ce client.");
  const permission = { userId: scope.actorId, companyId: scope.companyId, dossierId: scope.dossierId, scope: scope.dossierId ? "comptable_pro" as const : "business" as const };
  // Matches the existing client editor's invoice:create permission.
  for (const action of write ? ["read", "create"] : ["read"]) if (!await can(permission, "invoice", action)) throw new ClientToolError("Vous n’avez pas la permission de consulter ou modifier les clients dans cet espace.");
  return { db, user };
}
function scoped(query: any, scope: ConversationScope) {
  query = query.eq("user_id", scope.ownerId);
  return scope.dossierId ? query.eq("dossier_id", scope.dossierId) : query.is("dossier_id", null);
}
async function allClients(db: Awaited<ReturnType<typeof createClient>>, scope: ConversationScope) {
  const rows: ClientRow[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await scoped(db.from("clients").select(SELECT), scope).order("id").range(offset, offset + 499);
    if (error || !data) throw new ClientToolError("Les clients ne peuvent pas être chargés. Aucun client n’a été créé ou modifié.");
    rows.push(...data as ClientRow[]);
    if (data.length < 500) return rows;
  }
}
function publicClient(client: ClientRow, scope: ConversationScope) {
  return { ...Object.fromEntries(["id", ...FIELDS, "updated_at"].map(key => [key, client[key as keyof ClientRow] ?? null])), id: client.id, name: client.name, lien: scope.dossierId ? `/comptable-pro/dossiers/${scope.dossierId}/clients/${client.id}` : `/clients/${client.id}` };
}
function identityMatches(clients: ClientRow[], data: Fields, excluding?: string) {
  return clients.filter(c => c.id !== excluding && ((data.name && normalizeClientName(c.name) === normalizeClientName(data.name)) || (data.ice && c.ice?.replace(/\s/g, "") === data.ice)));
}
function existingResult(matches: ClientRow[], data: Fields, scope: ConversationScope) {
  if (matches.length !== 1) return { statut: "ambiguous_client", clients: matches.map(c => publicClient(c, scope)), message: "Plusieurs fiches correspondent. Choisissez le client avant de continuer." };
  const client = matches[0];
  const conflicts = Object.entries(data).filter(([key, value]) => value !== null && value !== undefined && String(client[key as keyof ClientRow] ?? "").trim() !== value && !(key === "name" && normalizeClientName(client.name) === normalizeClientName(value))).map(([key]) => key);
  return { statut: conflicts.length ? "existing_client_conflict" : "client_ready", client: publicClient(client, scope), champs_differents: conflicts, message: conflicts.length ? "Ce client existe déjà avec des informations différentes. Confirmez la mise à jour des champs concernés ; aucune donnée n’a été écrasée." : "Client existant retrouvé. Aucune fiche en double créée." };
}
export async function findChatClients(input: Record<string, unknown>, scope: ConversationScope) {
  const { db } = await authorize(scope, false);
  if (input.query !== undefined && (typeof input.query !== "string" || input.query.length > 200)) throw new ClientToolError("Recherche de client invalide.");
  const offset = input.offset ?? 0;
  if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) throw new ClientToolError("Pagination invalide.");
  const query = normalizeClientName(String(input.query ?? ""));
  const clients = (await allClients(db, scope)).filter(c => !query || [c.name, c.email, c.ice].some(value => value && normalizeClientName(value).includes(query)));
  const page = clients.slice(offset, offset + 20);
  return { statut: clients.length ? "ok" : "empty", clients: page.map(c => publicClient(c, scope)), matching_count: clients.length, offset, next_offset: offset + page.length < clients.length ? offset + page.length : null, truncated: offset > 0 || offset + page.length < clients.length, message: "Réutilisez l’identifiant vérifié pour une modification. Ne choisissez pas arbitrairement entre plusieurs clients." };
}
export async function createChatClient(input: Record<string, unknown>, scope: ConversationScope, request: Request) {
  const data = validate(input, true);
  const { db, user } = await authorize(scope, true);
  const matches = identityMatches(await allClients(db, scope), data);
  if (matches.length) return existingResult(matches, data, scope);
  const hash = createHash("sha256").update(JSON.stringify([scope.ownerId, scope.dossierId, normalizeClientName(data.name!)])).digest("hex");
  const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const result = await db.from("clients").insert({ id, user_id: scope.ownerId, dossier_id: scope.dossierId, ...data }).select(SELECT).single();
  if (result.error?.code === "23505") {
    const existing = await scoped(db.from("clients").select(SELECT).eq("id", id), scope).maybeSingle();
    if (!existing.error && existing.data) return existingResult([existing.data as ClientRow], data, scope);
  }
  if (result.error || !result.data) throw new ClientToolError(/trial_limit_reached/i.test(result.error?.message ?? "") ? "La limite de clients de votre forfait est atteinte." : "Le client n’a pas pu être enregistré. Réessayez pour retrouver la même fiche, sans doublon.");
  const client = result.data as ClientRow;
  await Promise.allSettled([createVersion("client", id, client, user.id, user.email, "CREATE", "Client créé depuis Mohasib Agent"), logAudit({ userId: user.id, userEmail: user.email, companyId: scope.companyId, dossierId: scope.dossierId, action: "CREATE", entityType: "client", entityId: id, entityLabel: client.name, newValues: data, ...getRequestMeta(request) })]);
  return { statut: "client_created", client: publicClient(client, scope), message: "Client enregistré. Vous pouvez continuer la facture avec ce client vérifié." };
}
export async function updateChatClient(input: Record<string, unknown>, scope: ConversationScope, request: Request) {
  if (typeof input.client_id !== "string" || !input.client_id) throw new ClientToolError("Sélectionnez le client exact à modifier.");
  const patch = validate(input.changes, false);
  const { db, user } = await authorize(scope, true);
  const current = await scoped(db.from("clients").select(SELECT).eq("id", input.client_id), scope).maybeSingle();
  if (current.error || !current.data) throw new ClientToolError("Client introuvable dans cet espace.");
  const original = current.data as ClientRow;
  if (patch.name || patch.ice) {
    const matches = identityMatches(await allClients(db, scope), patch, original.id);
    if (matches.length) return { statut: "existing_client_conflict", clients: matches.map(c => publicClient(c, scope)), message: "Une autre fiche correspond déjà à ce nom ou cet ICE. Choisissez la bonne fiche ; aucune fusion ni modification automatique effectuée." };
  }
  const changed = Object.fromEntries(Object.entries(patch).filter(([key, value]) => (original[key as keyof ClientRow] ?? null) !== value));
  if (!Object.keys(changed).length) return { statut: "client_updated", client: publicClient(original, scope), changed_fields: [], message: "Ces informations sont déjà enregistrées." };
  if (input.expected_updated_at !== undefined && input.expected_updated_at !== original.updated_at) throw new ClientToolError("La fiche a changé. Retrouvez le client pour vérifier ses informations avant de modifier.");
  let query = scoped(db.from("clients").update(changed).eq("id", original.id), scope);
  if (original.updated_at) query = query.eq("updated_at", original.updated_at);
  const result = await query.select(SELECT).maybeSingle();
  if (result.error || !result.data) throw new ClientToolError("La modification n’a pas pu être confirmée, ou la fiche a changé. Retrouvez le client avant de réessayer.");
  await Promise.allSettled([createVersion("client", original.id, result.data, user.id, user.email, "UPDATE", "Client modifié depuis Mohasib Agent"), logAudit({ userId: user.id, userEmail: user.email, companyId: scope.companyId, dossierId: scope.dossierId, action: "UPDATE", entityType: "client", entityId: original.id, entityLabel: result.data.name, oldValues: original, newValues: changed, changedFields: Object.keys(changed), ...getRequestMeta(request) })]);
  return { statut: "client_updated", client: publicClient(result.data as ClientRow, scope), changed_fields: Object.keys(changed), message: "Seuls les champs demandés ont été modifiés. Les factures et brouillons d’emails existants restent inchangés." };
}
