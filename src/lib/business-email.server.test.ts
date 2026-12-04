import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simpleParser } from "mailparser";
const mocks = vi.hoisted(() => ({ admin: vi.fn(), usable: vi.fn(), send: vi.fn(), fetch: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
vi.mock("@/lib/email-oauth", () => ({ decodeTokenPayload: JSON.parse, encodeTokenPayload: JSON.stringify }));
vi.mock("@/lib/email-access-token", () => ({ usableEmailToken: mocks.usable }));
vi.mock("resend", () => ({ Resend: class { emails = { send: mocks.send }; } }));
import { buildBusinessMime, getEmailSenderChoices, getMohasibSenderChoice, hasEmailSendScope, prepareEmailDelivery } from "./business-email.server";

const ctx = { ownerId: "owner", companyId: "company", dossierId: null as string | null, actorEmail: "owner@atlas.ma" };
const content = { actionId: "d604213c-238f-497b-9c1a-eb0bd84d1bd3", recipient: "client@example.com", subject: "Facture — conseil à Casablanca", message: "Bonjour,\nVoici votre facture. شكراً", attachments: [{ filename: "FAC-2026-42.pdf", content: Buffer.from("actual-pdf-bytes") }] };
let rows: Record<string, any[]>;
let dbFailure: boolean;
let tokenChanged: boolean;
let mailboxFailure: boolean;
function from(table: string) {
  const conditions: Array<[string, unknown]> = [];
  let patch: Record<string, unknown> | null = null;
  let readsMailboxes = false;
  const query = {
    select: (fields: string) => { readsMailboxes = fields.includes("gmail_send_token_encrypted"); return query; },
    eq: (column: string, value: unknown) => { conditions.push([column, value]); return query; },
    update: (value: Record<string, unknown>) => { patch = value; return query; },
    maybeSingle: async () => {
      if (dbFailure || (mailboxFailure && readsMailboxes)) return { data: null, error: { message: "DB down" } };
      const row = rows[table].find((value) => conditions.every(([column, expected]) => value[column] === expected));
      if (!row || (patch && tokenChanged)) return { data: null, error: null };
      if (patch) Object.assign(row, patch);
      return { data: structuredClone(row), error: null };
    },
  };
  return query;
}
function connect(provider: "gmail" | "outlook", scope?: string, dossier = false) {
  const token = { access_token: "secret-access", refresh_token: "secret-refresh", scope: scope ?? (provider === "gmail" ? "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send" : "Mail.Read Mail.Send") };
  Object.assign(rows[dossier ? "dossiers" : "companies"][0], { [`${provider}_send_email`]: "compta@atlas.ma", [`${provider}_send_token_encrypted`]: JSON.stringify(token) });
  mocks.usable.mockResolvedValue(token);
}
beforeEach(() => {
  vi.clearAllMocks(); dbFailure = false; tokenChanged = false; mailboxFailure = false;
  vi.stubEnv("RESEND_API_KEY", "re_test_fake"); vi.stubEnv("RESEND_FROM_EMAIL", "Mohasib <factures@mohasibai.com>");
  rows = { companies: [{ id: "company", user_id: "owner", raison_sociale: "Atlas", email: "contact@atlas.ma" }], dossiers: [{ id: "dossier", fiduciaire_user_id: "owner", raison_sociale: "Dossier Atlas", contact_email: "dossier@atlas.ma" }] };
  mocks.admin.mockReturnValue({ from });
  mocks.send.mockResolvedValue({ data: { id: "resend-id" }, error: null });
  mocks.fetch.mockImplementation(async (url: string) => {
    if (url.endsWith("/userinfo")) return Response.json({ email: "compta@atlas.ma" });
    if (url.includes("?$select=")) return Response.json({ mail: "compta@atlas.ma" });
    if (url.includes("gmail")) return Response.json({ id: "gmail-id" });
    return new Response(null, { status: 202, headers: { "request-id": "outlook-request-id" } });
  });
  vi.stubGlobal("fetch", mocks.fetch);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("sender discovery and authorization", () => {
  it("lists only the current business's authorized mailbox without exposing credentials", async () => {
    connect("gmail");
    const choices = await getEmailSenderChoices(ctx);
    expect(choices[0]).toMatchObject({ id: "gmail", email: "compta@atlas.ma", available: true });
    expect(choices[1]).toMatchObject({ id: "mohasib", reply_to: "contact@atlas.ma" });
    expect(JSON.stringify(choices)).not.toContain("secret-");
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("never uses the document-import connection as a sending mailbox, even if its token has send scope", async () => {
    Object.assign(rows.companies[0], { gmail_email: "documents@atlas.ma", gmail_token_encrypted: JSON.stringify({ access_token: "receiving-secret", scope: "https://www.googleapis.com/auth/gmail.send" }) });
    expect((await getEmailSenderChoices(ctx)).map((choice) => choice.id)).toEqual(["mohasib"]);
    await expect(prepareEmailDelivery(ctx, "gmail", "documents@atlas.ma")).rejects.toMatchObject({ status: 409 });
    connect("gmail");
    const delivery = await prepareEmailDelivery(ctx, "gmail", "compta@atlas.ma");
    await delivery.send(content);
    expect(rows.companies[0].gmail_email).toBe("documents@atlas.ma");
    expect(JSON.parse(rows.companies[0].gmail_token_encrypted).access_token).toBe("receiving-secret");
  });
  it("requires explicit additional consent for a read-only mailbox", async () => {
    connect("gmail", "https://www.googleapis.com/auth/gmail.readonly");
    expect((await getEmailSenderChoices(ctx))[0]).toMatchObject({ available: false, connect_url: "/api/oauth/gmail/connect?purpose=send" });
    await expect(prepareEmailDelivery(ctx, "gmail", "compta@atlas.ma")).rejects.toMatchObject({ status: 409 });
    expect(mocks.fetch).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("isolates dossier mailboxes from the cabinet's mailbox", async () => {
    connect("gmail"); connect("outlook", undefined, true);
    const choices = await getEmailSenderChoices({ ...ctx, dossierId: "dossier" });
    expect(choices.map((choice) => choice.id)).toEqual(["outlook", "mohasib"]);
    expect(choices[0].connect_url).toContain("dossierId=dossier");
    expect(choices[1].reply_to).toBe("dossier@atlas.ma");
    await expect(getEmailSenderChoices({ ...ctx, dossierId: "foreign" })).rejects.toThrow("vérifiées");
  });
  it("fails closed on database errors, missing choices and a changed visible sender", async () => {
    await expect(prepareEmailDelivery(ctx, undefined, undefined)).rejects.toMatchObject({ status: 409 });
    connect("gmail");
    await expect(prepareEmailDelivery(ctx, "gmail", "previous@atlas.ma")).rejects.toMatchObject({ status: 409 });
    dbFailure = true;
    await expect(getEmailSenderChoices(ctx)).rejects.toMatchObject({ status: 503 });
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("keeps mailbox sending available when Resend is not configured", async () => {
    connect("gmail"); vi.stubEnv("RESEND_API_KEY", "");
    const choices = await getEmailSenderChoices(ctx);
    expect(choices[0].available).toBe(true); expect(choices[1].available).toBe(false);
    const delivery = await prepareEmailDelivery(ctx, "gmail", "compta@atlas.ma");
    await delivery.send(content);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("verifies the token's actual mailbox and detects a concurrent reconnection", async () => {
    connect("gmail");
    mocks.fetch.mockResolvedValueOnce(Response.json({ email: "someone-else@atlas.ma" }));
    await expect(prepareEmailDelivery(ctx, "gmail", "compta@atlas.ma")).rejects.toThrow("a changé");
    tokenChanged = true;
    await expect(prepareEmailDelivery(ctx, "gmail", "compta@atlas.ma")).rejects.toThrow("connexion a changé");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("accepts supported send scopes, but never read permission alone", () => {
    expect(hasEmailSendScope("outlook", "User.Read Mail.Read")).toBe(false);
    expect(hasEmailSendScope("outlook", "https://graph.microsoft.com/Mail.Send")).toBe(true);
    expect(hasEmailSendScope("gmail", "https://mail.google.com/")).toBe(true);
  });
});
describe("actual provider selection", () => {
  it("sends through Resend only when Mohasib is explicitly selected, with Reply-To and idempotency", async () => {
    connect("gmail");
    const delivery = await prepareEmailDelivery(ctx, "mohasib", "factures@mohasibai.com", "contact@atlas.ma");
    const receipt = await delivery.send(content);
    expect(mocks.send.mock.calls[0][0]).toMatchObject({ from: "Atlas via Mohasib <factures@mohasibai.com>", replyTo: "contact@atlas.ma", to: content.recipient, text: content.message });
    expect(mocks.send.mock.calls[0][1]).toEqual({ idempotencyKey: `mohasib-chat-${content.actionId}` });
    expect(receipt).toMatchObject({ sender_provider: "mohasib", email_id: "resend-id" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it.each([[429, false], [500, true], [null, true]])("classifies Resend rejection %s without permitting an unsafe retry", async (statusCode, uncertain) => {
    const delivery = await prepareEmailDelivery(ctx, "mohasib", "factures@mohasibai.com", "contact@atlas.ma");
    mocks.send.mockResolvedValue({ data: null, error: { statusCode, message: "Error" } });
    await expect(delivery.send(content)).rejects.toMatchObject({ uncertain });
  });
  it("requires another review if the Mohasib reply address changes", async () => {
    await expect(prepareEmailDelivery(ctx, "mohasib", "factures@mohasibai.com", "old@atlas.ma")).rejects.toThrow("adresse de réponse a changé");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("keeps Mohasib sending independent of failed connected-mailbox discovery", async () => {
    mailboxFailure = true;
    await expect(getEmailSenderChoices(ctx)).rejects.toMatchObject({ status: 503 });
    expect(await getMohasibSenderChoice(ctx)).toMatchObject({ id: "mohasib", available: true, reply_to: "contact@atlas.ma" });
    const delivery = await prepareEmailDelivery(ctx, "mohasib", "factures@mohasibai.com", "contact@atlas.ma");
    expect(await delivery.send(content)).toMatchObject({ sender_provider: "mohasib", email_id: "resend-id" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("sends a Unicode MIME message and the actual attachment through Gmail", async () => {
    connect("gmail");
    const delivery = await prepareEmailDelivery(ctx, "gmail", "compta@atlas.ma");
    const receipt = await delivery.send(content);
    const [url, init] = mocks.fetch.mock.calls[1];
    expect(url).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    const mime = Buffer.from(JSON.parse(init.body).raw, "base64url");
    const parsed = await simpleParser(mime);
    expect(parsed.from?.value[0].address).toBe("compta@atlas.ma");
    expect(parsed.to).toMatchObject({ value: [{ address: content.recipient }] });
    expect(parsed.subject).toBe(content.subject);
    expect(parsed.text?.replace(/\r\n/g, "\n")).toBe(content.message);
    expect(parsed.attachments[0].filename).toBe(content.attachments[0].filename);
    expect(parsed.attachments[0].content).toEqual(content.attachments[0].content);
    expect(receipt).toMatchObject({ email_id: "gmail-id", sender_provider: "gmail" });
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("uses Outlook's send API with attachment and Sent Items enabled", async () => {
    connect("outlook");
    const delivery = await prepareEmailDelivery(ctx, "outlook", "compta@atlas.ma");
    const receipt = await delivery.send(content);
    const [url, init] = mocks.fetch.mock.calls[1];
    expect(url).toBe("https://graph.microsoft.com/v1.0/me/sendMail");
    expect(JSON.parse(init.body)).toMatchObject({ saveToSentItems: true, message: { subject: content.subject, body: { content: content.message }, attachments: [{ contentBytes: content.attachments[0].content.toString("base64") }] } });
    expect(receipt).toMatchObject({ email_id: "outlook-request-id", sender_provider: "outlook", reference_type: "provider" });
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("labels an Outlook receipt as an internal reference when the provider returns none", async () => {
    connect("outlook");
    const delivery = await prepareEmailDelivery(ctx, "outlook", "compta@atlas.ma");
    mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 202 }));
    expect(await delivery.send(content)).toMatchObject({ email_id: content.actionId, reference_type: "mohasib" });
  });
  it("does not fall back to Resend on a mailbox rejection", async () => {
    connect("gmail");
    const delivery = await prepareEmailDelivery(ctx, "gmail", "compta@atlas.ma");
    mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(delivery.send(content)).rejects.toMatchObject({ status: 409, uncertain: false });
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each(["network", "server", "missing_id"])("marks %s send results as uncertain to prevent blind retries", async (failure) => {
    connect("gmail");
    const delivery = await prepareEmailDelivery(ctx, "gmail", "compta@atlas.ma");
    if (failure === "network") mocks.fetch.mockRejectedValueOnce(new Error("Disconnected"));
    else mocks.fetch.mockResolvedValueOnce(failure === "server" ? new Response(null, { status: 503 }) : Response.json({}));
    await expect(delivery.send(content)).rejects.toMatchObject({ uncertain: true });
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("rejects MIME header injection and folds long UTF-8 subjects", () => {
    expect(() => buildBusinessMime("compta@atlas.ma", { ...content, subject: "Facture\r\nBcc: attacker@example.com" })).toThrow();
    const mime = buildBusinessMime("compta@atlas.ma", { ...content, subject: "é".repeat(200) });
    expect(Math.max(...mime.split("\r\n").map((line) => Buffer.byteLength(line)))).toBeLessThan(998);
  });
});
