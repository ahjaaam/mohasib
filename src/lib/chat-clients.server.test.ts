import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ db: vi.fn(), can: vi.fn(), audit: vi.fn(), version: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.db }));
vi.mock("@/lib/account-owner", () => ({ resolveAccountOwnerId: async () => "owner" }));
vi.mock("@/lib/rbac", () => ({ can: mocks.can }));
vi.mock("@/lib/audit", () => ({ createVersion: mocks.version, logAudit: mocks.audit }));
vi.mock("@/lib/request-meta", () => ({ getRequestMeta: () => ({}) }));
import { createChatClient, findChatClients, updateChatClient } from "./chat-clients.server";
import type { ConversationScope } from "./conversation-context.server";
type Row = Record<string, any>;
let clients: Row[];
let error: string | null;
let actor: string | null;
let insertError: string | null;
function from() {
  const filters: Array<(row: Row) => boolean> = [];
  let mode = "select", values: Row = {}, start = 0, end = Infinity;
  const run = () => {
    if (error) return { data: null, error: { message: error } };
    let rows = clients.filter(row => filters.every(f => f(row))).sort((a, b) => a.id.localeCompare(b.id)).slice(start, end + 1);
    if (mode === "insert") {
      if (insertError) return { data: null, error: { message: insertError } };
      if (clients.some(row => row.id === values.id)) return { data: null, error: { code: "23505", message: "Duplicate" } };
      rows = [{ email: null, phone: null, address: null, city: null, ice: null, rc: null, notes: null, updated_at: "v1", ...values }]; clients.push(...rows);
    }
    if (mode === "update") rows.forEach(row => Object.assign(row, values, { updated_at: "v2" }));
    return { data: structuredClone(rows), error: null };
  };
  const query = {
    select: () => query,
    eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return query; },
    is: (key: string, value: unknown) => { filters.push(row => (row[key] ?? null) === value); return query; },
    order: () => query,
    range: (a: number, b: number) => { start = a; end = b; return query; },
    insert: (v: Row) => { mode = "insert"; values = v; return query; },
    update: (v: Row) => { mode = "update"; values = v; return query; },
    maybeSingle: async () => { const result = run(); return { ...result, data: result.data?.[0] ?? null }; },
    single: async () => { const result = run(); return { ...result, data: result.data?.[0] ?? null }; },
    then: <T>(resolve: (r: ReturnType<typeof run>) => T) => Promise.resolve(run()).then(resolve),
  };
  return query;
}
const scope: ConversationScope = { actorId: "actor", ownerId: "owner", companyId: "company", dossierId: null, conversationId: "conversation", turnAt: "2026-11-03T12:00:00Z" };
const request = new Request("https://app.mohasibai.com/api/chat", { method: "POST" });
const client = (id = "atlas", extra: Row = {}) => ({ id, name: "Atlas", user_id: "owner", dossier_id: null, email: "old@atlas.ma", phone: "0600000000", ice: null, updated_at: "v1", ...extra });
beforeEach(() => {
  vi.clearAllMocks(); clients = []; error = null; insertError = null; actor = "actor";
  mocks.can.mockResolvedValue(true);
  mocks.db.mockResolvedValue({ from, auth: { getUser: async () => ({ data: { user: actor ? { id: actor, email: "actor@example.com" } : null } }) } });
});
describe("client creation from chat", () => {
  it("creates a minimal named client in the actual owner scope, with a link and audit", async () => {
    const result = await createChatClient({ name: "Boost Market" }, scope, request);
    expect(result.statut).toBe("client_created");
    expect(clients).toHaveLength(1);
    expect(clients[0]).toMatchObject({ user_id: "owner", dossier_id: null, name: "Boost Market", email: null });
    expect(result.client?.lien).toBe(`/clients/${clients[0].id}`);
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CREATE", entityType: "client" }));
  });
  it("deduplicates name variations, retries and concurrent requests", async () => {
    const results = await Promise.all([createChatClient({ name: "Café Atlas" }, scope, request), createChatClient({ name: "Cafe Atlas" }, scope, request)]);
    expect(results.map(r => r.statut)).toEqual(expect.arrayContaining(["client_created", "client_ready"]));
    expect(clients).toHaveLength(1);
    expect((await createChatClient({ name: "CAFÉ ATLAS" }, scope, request)).statut).toBe("client_ready");
  });
  it("does not overwrite a conflicting existing email or duplicate an ICE", async () => {
    clients = [client("atlas", { ice: "123456789012345" })];
    const result = await createChatClient({ name: "Atlas", email: "new@atlas.ma" }, scope, request);
    expect(result.statut).toBe("existing_client_conflict");
    expect(clients[0].email).toBe("old@atlas.ma");
    expect((await createChatClient({ name: "Autre nom", ice: "123456789012345" }, scope, request)).statut).toBe("existing_client_conflict");
    expect(clients).toHaveLength(1);
  });
  it("does not choose among existing duplicate names", async () => {
    clients = [client("one"), client("two")];
    expect((await createChatClient({ name: "Atlas" }, scope, request)).statut).toBe("ambiguous_client");
    expect(clients).toHaveLength(2);
  });
  it("isolates business and dossier clients and returns the dossier link", async () => {
    clients = [client("business"), client("foreign", { user_id: "other", dossier_id: "dossier" })];
    const result = await createChatClient({ name: "Atlas" }, { ...scope, dossierId: "dossier" }, request);
    expect(result.statut).toBe("client_created");
    expect(clients[2].dossier_id).toBe("dossier");
    expect(result.client?.lien).toContain("/dossiers/dossier/clients/");
  });
  it.each([{ name: "" }, { name: "mon nouveau client" }, { name: "Atlas", email: "bad email" }, { name: "Atlas", ice: "123" }, { name: "Atlas", user_id: "other" }])("rejects invalid or injected fields: %j", async data => {
    await expect(createChatClient(data, scope, request)).rejects.toThrow(); expect(clients).toHaveLength(0);
  });
  it("honors permissions, identity and trial limits", async () => {
    mocks.can.mockResolvedValue(false);
    await expect(createChatClient({ name: "Atlas" }, scope, request)).rejects.toThrow("permission");
    mocks.can.mockResolvedValue(true); actor = "other";
    await expect(createChatClient({ name: "Atlas" }, scope, request)).rejects.toThrow("refusé");
    actor = "actor"; insertError = "trial_limit_reached";
    await expect(createChatClient({ name: "Atlas" }, scope, request)).rejects.toThrow("limite");
    expect(clients).toHaveLength(0);
  });
});
describe("client update and lookup from chat", () => {
  it("updates only requested fields and supports explicit clearing and harmless replay", async () => {
    clients = [client()];
    const result = await updateChatClient({ client_id: "atlas", expected_updated_at: "v1", changes: { email: "new@atlas.ma" } }, scope, request);
    expect(result.changed_fields).toEqual(["email"]);
    expect(clients[0]).toMatchObject({ email: "new@atlas.ma", phone: "0600000000", name: "Atlas" });
    expect((await updateChatClient({ client_id: "atlas", expected_updated_at: "v1", changes: { email: "new@atlas.ma" } }, scope, request)).changed_fields).toEqual([]);
    await updateChatClient({ client_id: "atlas", changes: { email: null } }, scope, request);
    expect(clients[0].email).toBeNull(); expect(clients[0].phone).toBe("0600000000");
  });
  it("denies cross-scope changes, collisions and stale versions", async () => {
    clients = [client(), client("other", { name: "Boost" }), client("foreign", { user_id: "other" })];
    await expect(updateChatClient({ client_id: "foreign", changes: { email: "new@x.ma" } }, scope, request)).rejects.toThrow("introuvable");
    await expect(updateChatClient({ client_id: "atlas", changes: { name: "Boost" } }, scope, request)).resolves.toMatchObject({ statut: "existing_client_conflict" });
    await expect(updateChatClient({ client_id: "atlas", expected_updated_at: "stale", changes: { email: "new@x.ma" } }, scope, request)).rejects.toThrow("changé");
    expect(clients[0].email).toBe("old@atlas.ma");
  });
  it("searches beyond 500 clients and handles Arabic names without treating them as empty", async () => {
    clients = Array.from({ length: 501 }, (_, i) => client(String(i).padStart(3, "0"), { name: `Client ${i}` }));
    clients.push(client("arabic", { name: "شركة الأطلس" }));
    const found = await findChatClients({ query: "الأطلس" }, scope);
    expect(found.matching_count).toBe(1);
    expect(found.clients[0].id).toBe("arabic");
  });
  it("reports database errors rather than treating unavailable data as an empty client list", async () => {
    error = "Database down";
    await expect(findChatClients({ query: "Atlas" }, scope)).rejects.toThrow("chargés");
  });
});
