import "server-only";
import { Resend } from "resend";
import { createAdminClient } from "@/lib/supabase/admin";
import { decodeTokenPayload, encodeTokenPayload, type EmailProvider } from "@/lib/email-oauth";
import { usableEmailToken, type OAuthToken } from "@/lib/email-access-token";
import type { EmailSenderChoice, EmailSenderId } from "@/lib/chat-workflows";

export class EmailDeliveryError extends Error {
  constructor(message: string, public status = 503, public uncertain = false) { super(message); }
}
export type EmailSenderScope = { ownerId: string; companyId: string; dossierId: string | null; actorEmail: string | null };
type Attachment = { filename: string; content: Buffer };
type EmailContent = { recipient: string; subject: string; message: string; attachments?: Attachment[]; actionId: string };
const emailValid = (value: string) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value) && !/[\r\n]/.test(value) && value.length <= 254;
const senderAddress = () => (process.env.RESEND_FROM_EMAIL || "noreply@mohasibai.com").match(/<([^>]+)>/)?.[1]?.trim() || (process.env.RESEND_FROM_EMAIL || "noreply@mohasibai.com").trim();
export function hasEmailSendScope(provider: EmailProvider, scope?: string) {
  const scopes = new Set((scope ?? "").split(/\s+/).map((value) => value.toLowerCase()));
  return provider === "gmail"
    ? ["https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.modify", "https://www.googleapis.com/auth/gmail.compose", "https://mail.google.com/"].some((value) => scopes.has(value))
    : [...scopes].some((value) => value === "mail.send" || value === "https://graph.microsoft.com/mail.send");
}
async function scopedEmailRecord(ctx: EmailSenderScope, fields: string) {
  const admin = createAdminClient();
  const result = ctx.dossierId
    ? await admin.from("dossiers").select(fields).eq("id", ctx.dossierId).eq("fiduciaire_user_id", ctx.ownerId).maybeSingle()
    : await admin.from("companies").select(fields).eq("id", ctx.companyId).eq("user_id", ctx.ownerId).maybeSingle();
  if (result.error || !result.data) throw new EmailDeliveryError("Les adresses d’envoi ne peuvent pas être vérifiées actuellement.");
  return result.data as { gmail_send_email?: string; gmail_send_token_encrypted?: string; outlook_send_email?: string; outlook_send_token_encrypted?: string; raison_sociale?: string; contact_email?: string; email?: string };
}
async function senderDetails(ctx: EmailSenderScope, includeConnected = true) {
  const business = await scopedEmailRecord(ctx, ctx.dossierId ? "raison_sociale,contact_email" : "raison_sociale,email");
  const record = includeConnected ? { ...business, ...await scopedEmailRecord(ctx, "gmail_send_email,gmail_send_token_encrypted,outlook_send_email,outlook_send_token_encrypted") } : business;
  const choices: EmailSenderChoice[] = [];
  const tokens: Partial<Record<EmailProvider, string>> = {};
  for (const provider of includeConnected ? ["gmail", "outlook"] as const : []) {
    const email = record[`${provider}_send_email`] ?? "";
    const encoded = record[`${provider}_send_token_encrypted`];
    if (!email && !encoded) continue;
    let available = false;
    try {
      const token = encoded ? decodeTokenPayload<OAuthToken>(encoded) : null;
      available = !!token && !!(token.access_token || token.refresh_token) && hasEmailSendScope(provider, token.scope) && emailValid(email);
    } catch { /* Encrypted credentials never leave the server or appear in errors. */ }
    if (encoded) tokens[provider] = encoded;
    choices.push({ id: provider, email, available, ...(available ? {} : { reason: "Reconnectez cette adresse pour autoriser l’envoi." }), connect_url: `/api/oauth/${provider}/connect?purpose=send${ctx.dossierId ? `&dossierId=${encodeURIComponent(ctx.dossierId)}` : ""}` });
  }
  const replyTo = [record.contact_email, record.email, ctx.actorEmail].find((value): value is string => !!value && emailValid(value));
  const address = senderAddress();
  const available = !!process.env.RESEND_API_KEY && emailValid(address) && !!replyTo;
  choices.push({ id: "mohasib", email: address, available, reply_to: replyTo, ...(!available ? { reason: !process.env.RESEND_API_KEY || !emailValid(address) ? "L’envoi depuis Mohasib n’est pas configuré." : "Ajoutez une adresse de réponse dans les paramètres de l’entreprise." } : {}) });
  return { choices, tokens, record };
}
export async function getEmailSenderChoices(ctx: EmailSenderScope): Promise<EmailSenderChoice[]> {
  return (await senderDetails(ctx)).choices;
}

// Mohasib's sending service does not depend on connected mailbox discovery.
export async function getMohasibSenderChoice(ctx: EmailSenderScope): Promise<EmailSenderChoice> {
  return (await senderDetails(ctx, false)).choices[0];
}

const base64Lines = (value: Buffer) => value.toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? "";
function encodedSubject(subject: string) {
  const chunks: string[] = [];
  let chunk = "";
  for (const char of subject) {
    if (Buffer.byteLength(chunk + char, "utf8") > 42) { chunks.push(chunk); chunk = ""; }
    chunk += char;
  }
  if (chunk) chunks.push(chunk);
  return chunks.map((part) => `=?UTF-8?B?${Buffer.from(part).toString("base64")}?=`).join("\r\n ");
}
export function buildBusinessMime(from: string, content: EmailContent) {
  if (!emailValid(from) || !emailValid(content.recipient) || /[\r\n]/.test(content.subject) || !/^[a-zA-Z0-9-]+$/.test(content.actionId)) throw new EmailDeliveryError("Adresse ou objet invalide.", 400);
  const boundary = `mohasib-${content.actionId}`;
  const lines = [`From: ${from}`, `To: ${content.recipient}`, `Subject: ${encodedSubject(content.subject)}`, `Message-ID: <${content.actionId}@mohasibai.com>`, `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0", `Content-Type: multipart/mixed; boundary="${boundary}"`, "", `--${boundary}`, 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", base64Lines(Buffer.from(content.message, "utf8"))];
  for (const attachment of content.attachments ?? []) {
    const filename = attachment.filename.replace(/[\r\n"\\]/g, "_");
    lines.push(`--${boundary}`, "Content-Type: application/pdf", "Content-Transfer-Encoding: base64", `Content-Disposition: attachment; filename*=UTF-8''${encodeURIComponent(filename)}`, "", base64Lines(attachment.content));
  }
  lines.push(`--${boundary}--`, "");
  return lines.join("\r\n");
}
function rejection(response: Response) {
  return new EmailDeliveryError(response.status === 401 || response.status === 403
    ? "L’adresse connectée n’autorise plus l’envoi. Reconnectez-la pour continuer."
    : "Le service de messagerie n’a pas accepté l’envoi.", response.status === 401 || response.status === 403 ? 409 : 502, response.status >= 500 || response.status === 408);
}

// Called only after workflow ownership and invoice-send permission were verified.
// The returned closure holds server-side credentials; callers expose only choice.
export async function prepareEmailDelivery(ctx: EmailSenderScope, sender: unknown, expectedEmail: unknown, expectedReplyTo?: unknown) {
  const { choices, tokens, record } = await senderDetails(ctx, sender !== "mohasib");
  const choice = choices.find((candidate) => candidate.id === sender);
  if (!choice || !choice.available) throw new EmailDeliveryError(choice?.reason || "Choisissez une adresse d’envoi disponible.", 409);
  if (typeof expectedEmail !== "string" || choice.email.toLowerCase() !== expectedEmail.toLowerCase()) throw new EmailDeliveryError("L’adresse d’envoi a changé. Actualisez l’aperçu avant de confirmer.", 409);
  if (choice.id === "mohasib" && expectedReplyTo !== choice.reply_to) throw new EmailDeliveryError("L’adresse de réponse a changé. Actualisez les adresses avant de confirmer.", 409);
  let accessToken = "";
  if (choice.id !== "mohasib") {
    const provider = choice.id;
    const encoded = tokens[provider];
    if (!encoded) throw new EmailDeliveryError("Reconnectez cette adresse pour envoyer.", 409);
    let token: OAuthToken;
    try { token = await usableEmailToken(provider, encoded); }
    catch { throw new EmailDeliveryError("La connexion email doit être renouvelée. Reconnectez cette adresse.", 409); }
    if (!hasEmailSendScope(provider, token.scope)) throw new EmailDeliveryError("Autorisez l’envoi pour cette adresse.", 409);
    accessToken = token.access_token!;
    let identity: Response;
    try {
      identity = await fetch(provider === "gmail" ? "https://www.googleapis.com/oauth2/v2/userinfo" : "https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName", { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15_000) });
    } catch { throw new EmailDeliveryError("La connexion email ne peut pas être vérifiée actuellement."); }
    if (!identity.ok) throw new EmailDeliveryError("Reconnectez cette adresse pour vérifier son identité.", 409);
    const profile = await identity.json();
    const actualEmail = provider === "gmail" ? profile.email : profile.mail || profile.userPrincipalName;
    if (typeof actualEmail !== "string" || actualEmail.toLowerCase() !== choice.email.toLowerCase()) throw new EmailDeliveryError("L’adresse connectée a changé. Reconnectez-la avant d’envoyer.", 409);
    const admin = createAdminClient();
    const column = `${provider}_send_token_encrypted`;
    // Do not overwrite a newer connection or a token refreshed by another request.
    const saved = await admin.from(ctx.dossierId ? "dossiers" : "companies").update({ [column]: encodeTokenPayload(token) }).eq("id", ctx.dossierId || ctx.companyId).eq(column, encoded).select("id").maybeSingle();
    if (saved.error || !saved.data) throw new EmailDeliveryError("La connexion a changé. Actualisez les adresses avant d’envoyer.", 409);
  }
  return { choice, send: async (content: EmailContent) => {
    if (!emailValid(content.recipient) || /[\r\n]/.test(content.subject)) throw new EmailDeliveryError("Destinataire ou objet invalide.", 400);
    try {
      if (choice.id === "mohasib") {
        const businessName = (record.raison_sociale || "Votre entreprise").replace(/[\r\n<>"\\]/g, " ").slice(0, 100);
        const sent = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: `${businessName} via Mohasib <${choice.email}>`, replyTo: choice.reply_to, to: content.recipient, subject: content.subject, text: content.message, ...(content.attachments ? { attachments: content.attachments } : {}) }, { idempotencyKey: `mohasib-chat-${content.actionId}` });
        if (sent.error) {
          const uncertain = sent.error.statusCode == null || sent.error.statusCode >= 500 || sent.error.statusCode === 408;
          throw new EmailDeliveryError(uncertain ? "L’envoi n’a pas pu être confirmé." : "Le prestataire a refusé cet envoi. Vérifiez l’adresse et la configuration avant de réessayer.", 502, uncertain);
        }
        if (!sent.data?.id) throw new EmailDeliveryError("L’envoi n’a pas pu être confirmé.", 503, true);
        return { email_id: sent.data.id, reference_type: "provider" as const, sender: choice.email, sender_provider: choice.id as EmailSenderId };
      }
      const isGmail = choice.id === "gmail";
      const response = await fetch(isGmail ? "https://gmail.googleapis.com/gmail/v1/users/me/messages/send" : "https://graph.microsoft.com/v1.0/me/sendMail", {
        method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", "client-request-id": content.actionId }, signal: AbortSignal.timeout(30_000),
        body: JSON.stringify(isGmail ? { raw: Buffer.from(buildBusinessMime(choice.email, content)).toString("base64url") } : { message: { subject: content.subject, body: { contentType: "Text", content: content.message }, toRecipients: [{ emailAddress: { address: content.recipient } }], internetMessageHeaders: [{ name: "X-Mohasib-Action-ID", value: content.actionId }], ...(content.attachments ? { attachments: content.attachments.map((attachment) => ({ "@odata.type": "#microsoft.graph.fileAttachment", name: attachment.filename, contentType: "application/pdf", contentBytes: attachment.content.toString("base64") })) } : {}) }, saveToSentItems: true }),
      });
      if (!response.ok) throw rejection(response);
      if (isGmail) {
        const data = await response.json();
        if (!data.id) throw new EmailDeliveryError("L’envoi Gmail n’a pas pu être confirmé.", 503, true);
        return { email_id: String(data.id), reference_type: "provider" as const, sender: choice.email, sender_provider: choice.id as EmailSenderId };
      }
      const reference = response.headers.get("request-id");
      return { email_id: reference || content.actionId, reference_type: reference ? "provider" as const : "mohasib" as const, sender: choice.email, sender_provider: choice.id as EmailSenderId };
    } catch (error) {
      if (error instanceof EmailDeliveryError) throw error;
      throw new EmailDeliveryError("L’envoi n’a pas pu être confirmé. Vérifiez son état avant toute nouvelle tentative.", 503, true);
    }
  } };
}
