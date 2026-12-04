# Reviewed business actions in Mohasib chat

Updated locally on 3 November 2026. Invoice creation requests can create and issue a real invoice directly. Explicit preview/draft requests and email sending retain the review flow.

## Direct invoice creation

Example: “Crée une facture pour Adidas LLC : 3 jours de conseil à 2 000 DH HT par jour, TVA 20 %, échéance le 15 décembre 2026.”

- `create_invoice` resolves the scoped client and calculates amounts using the same validated inputs as the preview tool. It saves the invoice and calls the existing authenticated accounting finalization endpoint. Invoice read/create and accounting create permissions are required; period locks remain enforced.
- The completed receipt persists `issued: true` and the authenticated PDF URL. Chat displays the actual invoice PDF with its official number, download/open links and a separate email preparation action. Reloading history restores this document card.
- This action sends no email. Email preparation and sending keep their existing review and confirmation flow.
- A failed issuance retains the same action UUID/invoice ID for retry. The tool returns an incomplete action with the real error rather than falsely reporting success or creating another invoice. Repeated identical tool calls in the same turn reuse the cached result. Cross-request retries and interrupted creations now use [persistent invoice recovery](assistant-invoice-recovery.md).
- Explicit requests for a draft or a preview **before saving/issuing** still use `create_invoice_draft` below. The wording “prépare une facture” alone defaults to direct creation.

## Invoice preview workflow

Example: “Prépare une facture pour Atlas, trois jours de conseil à 2 000 DH HT. Montre-moi l’aperçu avant de l’enregistrer.”

1. The assistant calls `create_invoice_draft`. Despite its retained tool name, this now **prepares a preview**, without creating an invoice or consuming a document number.
2. Mohasib resolves an existing client within the active business/dossier scope, loads payment and TVA defaults, validates dates and calculates line amounts and totals. The card shows quantities, unit prices, total HT, TVA, total TTC and due date.
3. The owner can edit lines, quantities, prices, per-line TVA rates, global discounts, zero-VAT treatment and due date. “Actualiser l’aperçu” stores a replacement preview. Conversation changes can also prepare a complete revised preview.
4. “Enregistrer le brouillon” saves only the stored snapshot, with status `draft`. The confirmed result includes its actual invoice number and navigation link.
5. “Émettre et comptabiliser” explicitly uses the existing accounting finalization endpoint, including its permissions and period-lock controls.
6. “Préparer l’email” prepares an editable recipient, subject and body for an issued invoice. The card links to the actual authenticated PDF. The owner chooses “Envoyer depuis [connected address]” or “Envoyer depuis Mohasib” to submit that PDF and the reviewed message through the selected provider.

Chat invoices support up to 30 lines in MAD, per-line TVA rates (0, 7, 10, 14 or 20%), and global HT reductions: remise commerciale, rabais, réduction, ristourne or escompte, expressed as a percentage or fixed amount. Discounts use the invoice editor’s proportional VAT calculation and are stored in the same invoice fields consumed by accounting and the final PDF. Line prices remain gross HT so a discount is applied once. Mixed VAT and discount parameters survive preview revisions, server-owned invoice reuse, missing-client requests and durable conversation context. Zero-rate issuance asks for its VAT treatment before creating an invoice. Existing correction workflows retain their separate restrictions. No new database migration is needed.

## Customer-payment follow-up

Example: “Prépare une relance douce pour Atlas.”

1. `prepare_payment_reminder` uses the canonical customer-receivables service: confirmed receipts and finalized linked credit notes, current balances and Casablanca dates.
2. The preview includes all of this customer's overdue invoices with a positive remaining balance, their remaining amounts, the total, recipient and editable message. Friendly and firm tones are available. Missing email addresses can be filled in; no address is invented.
3. The prepared reminder remains a **Brouillon** without an expiry limit, including existing drafts whose legacy expiry timestamp has passed.
4. Either sender button sends the saved recipient, subject and message as reviewed by the owner. It checks permissions and the selected sending service, without recalculating receivables, replacing the message or cancelling it because recorded payments changed. The owner is responsible for deciding whether the reminder is still appropriate; payment recording can lag actual payment.
5. After provider acceptance, the card shows recipient, timestamp and provider reference. This means accepted by the email provider, not confirmed delivery to the recipient's inbox.
6. The execution receipt and legacy email/reminder tracking counters are committed together by `complete_chat_workflow_action`, once per action.

The assistant can revise subjects and messages conversationally, or the owner can edit them directly. Existing saved reminders stay unchanged when payment records change. Preparing a new reminder on the owner’s request still uses current recorded balances.

## Explicit sender choice

Email previews are displayed before any mailbox is connected. Preparing or editing a message never requires a usable sender; temporary sender-discovery failures also preserve the preview. A “Connecter mon adresse pour envoyer” link opens settings in another tab, and sender availability refreshes automatically when the card opens, when the chat regains focus or becomes visible, and when connectivity returns, without sending or discarding unsaved edits. There is no manual address-refresh button.

Email cards offer these sending choices:

- **Envoyer depuis [connected address]** sends through that scoped Gmail or Outlook mailbox. When both are connected, an address selector chooses which mailbox the first button uses.
- **Envoyer depuis Mohasib** sends through Resend using the configured Mohasib sender, with a business-specific display name and `Reply-To`. The card shows the actual sending address and reply address before submission.

Settings now contain separate **Réception des documents** and **Envoi des emails** sections. Receiving Gmail/Outlook accounts keep the original read/import connection and database columns. Sending accounts have dedicated `gmail_send_*` / `outlook_send_*` credentials, addresses and connection dates, on both companies and dossiers. Users independently authorize the same account or choose another account in the provider's account chooser. No receiving account is automatically copied or promoted to a sender.

Sending connections use `/api/oauth/[provider]/connect?purpose=send`. Gmail requests identity and `gmail.send`; Outlook requests `offline_access User.Read Mail.Send`. Receiving connections request their existing reading scopes. Purpose is signed into OAuth state and bound to a separate purpose-specific state cookie, so connecting the sender cannot overwrite receiving credentials. Callbacks use the verified state, never an untrusted purpose query parameter. Disconnecting either purpose clears only its own fields.

The settings show each address independently with separate connection/disconnection controls. An existing sending connection without usable send permission offers “Autoriser l’envoi”. Only derived connection flags and addresses are passed to client settings components; all four encrypted mailbox credential fields remain server-side.

Only mailboxes belonging to the active company or dossier are offered. Every send rechecks granted scope, refreshes credentials when needed and verifies the token's actual mailbox identity. Dossier mailboxes do not fall back to the cabinet's mailbox. Provider and displayed sender are chosen explicitly in the confirmation request, checked against current server data and stored atomically with the action claim. Changing the visible sender or the Mohasib reply address requires refreshing the preview. Neither provider rejection nor lost connectivity triggers another provider automatically. Mohasib/Resend discovery and confirmation use the business contact profile independently of connected-mailbox credential columns. If Gmail/Outlook discovery fails, the preview keeps the independently verified Mohasib option; its reply address comes from the business contact or authenticated actor, without requiring a connected mailbox. The UI distinguishes platform configuration, missing reply address and temporary service-status failures instead of asking the owner to refresh mailbox addresses for Mohasib.

Connected Gmail uses a UTF-8 MIME message, including the actual PDF attachment. Outlook uses Microsoft Graph `sendMail` with Sent Items enabled. Receipts include the actual sender and provider. Microsoft may return no message ID; in that case the card labels its correlation reference “Référence Mohasib”, rather than inventing a provider message ID.

Token refresh is shared with mailbox synchronization, preserving granted send permissions. Both synchronization and sending use conditional token writes to avoid overwriting a newly connected account. Credentials stay server-side; sender choices expose addresses, availability and authorization links only.

Provider references: [Gmail sending](https://developers.google.com/workspace/gmail/api/guides/sending), [Outlook sending](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0).

## Authorization, persistence and retries

- Migration `129_chat_workflow_actions.sql` stores previews and receipts separately from model/client history. Its table has RLS and no direct browser/anonymous access. Completion RPC execution is restricted to `service_role`.
- Every preparation, edit, status read and confirmation authenticates the actor, checks ownership of the conversation, resolves the current account owner, validates dossier/portal scope and checks current resource permissions. Invoice preparation requires invoice read/create; emails require invoice read/send; reminders additionally require accounting read.
- Confirmation accepts an action ID and operation, never a replacement financial payload. Edits create another immutable pending snapshot, invalidating older pending previews of the same workflow in the same scoped conversation.
- Email drafts do not expire; public email actions return `expires_at: null`. The existing database expiry column is ignored for emails, including old reminders. The one-hour validity rule applies only to invoice-creation previews. Old conversation history remains readable if migration 129 is missing, but preparing actions reports an unavailable error.
- Conditional pending-to-processing updates prevent concurrent confirmation. Invoice IDs equal the action UUID; Mohasib/Resend submissions use a stable idempotency key; Gmail/Outlook sends are protected by the persisted conditional action claim. Already-completed confirmations return the stored receipt.
- A provider rejection leaves the preview available for correction/retry. An uncertain network response leaves the action processing and blocks blind resends. “Vérifier le statut” reads the stored execution state. A process crash or failed receipt persistence may require checking the provider/database before manually reconciling that action; this version does not automatically reconcile uncertain external sends.
- Reminder sending uses the saved balance snapshot and exact saved message; it does not claim to know whether an unrecorded payment has occurred. No additional automatic check or warning is inserted at send time. Invoice-email PDF consistency validation remains separate from payment reminders.
- Previews and execution receipts reload with conversation history. No external message is sent by the model's preparation tools or merely by opening history.

## Installation and verification

Apply outstanding migrations in normal order, including **129** (actions) and **131** (independent sending mailboxes), before releasing this code. Migration 129 provides these workflows. Migration 131 adds independent outgoing-mailbox columns; the global expected schema version is 131. This change does not apply SQL remotely or deploy the app.

“Envoyer depuis Mohasib” uses `RESEND_API_KEY` and optional `RESEND_FROM_EMAIL`. Connected-mailbox sending uses the existing Google/Microsoft OAuth configuration and newly consented sending scope; it works independently of Resend configuration. Migration 131 is required for independent outgoing connections. Existing receiving/import credentials are preserved, and dedicated sending connections initially remain empty. Action sender metadata is stored in the action JSON from migration 129. This change does not grant permissions or reconnect existing mailboxes remotely.

Verification includes deterministic amounts/dates, multi-line invoices, action ownership, dossier/portal boundaries, permission revocation, immutable confirmation, competing clicks, invoice-preview expiry, non-expiring email drafts, unchanged messages after changed/settled balances or unavailable payment data, edited messages, provider failure, uncertain delivery, actual PDF attachment routing, SSE action events and card presentation. Browser interaction checks use the real card component with mocked APIs at desktop and mobile widths; they do not send live email or create live invoices. The SQL migration still needs to be exercised against the target database during the normal migration/release process.
