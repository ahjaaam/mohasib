# Manza invoice payment integration

## Scope and activation

This version connects a merchant's Manza account, creates a single-use payment link for a finalized Mohasib invoice's verified outstanding balance, tracks acceptance and settlement, and lets an authorized user explicitly confirm the gross customer receipt in Mohasib. It does not initiate transfers, duplicate invoices in Manza, charge a card automatically, book fees, or create bank transactions.

1. Apply migration `140_manza_integration.sql`, after earlier pending migrations. Expected schema version is 140.
2. Ensure the existing `EMAIL_TOKEN_SECRET` or existing service-role encryption fallback is configured. Manza refuses plaintext credential storage. `NEXT_PUBLIC_APP_URL` must be the canonical public HTTPS app origin. Configure `CRON_SECRET` for recovery polling.
3. Test first against the documented Moroccan sandbox `https://ma.manza.dev`. A merchant creates a key in that sandbox; keys and data are separate from production.
4. Confirm the merchant's actual Moroccan **production origin** with Manza. Set `MANZA_LIVE_BASE_URL` to that HTTPS origin, without `/api`. No production host is guessed from the documentation's South African examples. Set `MANZA_PAYMENT_HOSTS` to the exact additional hosted-payment domain names Manza confirms (comma-separated hostnames); the configured API origin's host is already allowed. Optionally pin `MANZA_API_VERSION` to a version date agreed with Manza.
5. In **Espace de travail → Intégrations → Paiements → Manza**, choose test or production and enter the business's own API key. Required scopes: `entity:read`, `accounts:read`, `payment_links:read`, `payment_links:write`, `webhook_endpoints:read`, `webhook_endpoints:write`. No transfer authority is requested. Manza must also activate card collection/payment links for that entity; scopes do not enable a product by themselves.
6. Select an open MAD reception account if more than one is available. Connection validates entity/account access, encrypts the key and provisions the notification endpoint. Its signing secret is encrypted immediately and never returned to the browser. If setup fails, retry “Configurer les notifications”; connection and manual status checks remain usable.
7. Test invoice creation, paying in the sandbox, accepted-versus-settled status, duplicate deliveries and disconnection. A sandbox receipt can never be posted into Mohasib accounting. Production requires a consenting live merchant smoke test before release.

The source change does not apply migrations remotely, deploy, register a merchant, enable Manza products or connect a real account. API keys are merchant-specific and entered through HTTPS settings; they are not a shared platform merchant key stored in an environment file.

## User experience

An issued invoice's actions and the assistant's final invoice/PDF card display the Manza payment controls. Create/open/copy a link, refresh its status, cancel an active link, or explicitly confirm a settled live receipt. A disconnected account offers a link to integration settings. The UI refreshes local status when the window regains focus; webhooks perform provider refresh in the background.

The assistant exposes `create_manza_payment_link` and `get_manza_payment_status`, requiring a verified invoice ID. Example: “Crée un lien de paiement Manza pour cette facture, puis prépare son email avec ce lien.” Email sending retains its existing user confirmation. The status tool does not record a financial receipt. Existing invoice links can be recovered after lost responses.

Only MAD invoices and the full current remaining balance are supported initially. The balance uses confirmed customer payments and linked finalized credit notes, not cached invoice fields. Reads and writes recheck active company/dossier/portal scope and existing invoice/accounting permissions. Connecting/disconnecting requires settings-update permission; creating/cancelling links requires invoice-send permission; posting a receipt additionally requires accounting-create permission.

One active connection is supported per company/dossier scope. An entity/environment is assigned to one original Mohasib scope and reception account; moving it between scopes/accounts is not implemented. Disconnect clears local credentials and best-effort disables the webhook endpoint, while retaining historical links. **It does not cancel previously shared active payment links.** Reconnect the original account to manage those links.

## Financial meaning

- `active`: customer may use the link. `clearing`: payment was accepted, but Manza has not confirmed settlement. `settled`: the refreshed provider record is `paid` with both paid and settled timestamps. A webhook's event name alone cannot establish these facts.
- A settled provider payment does not automatically become an invoice payment or bank transaction. The owner uses “Confirmer le règlement dans Mohasib”. The server refreshes provider truth immediately before confirmation.
- The atomic confirmation RPC locks the source link and invoice, rejects sandbox/unsettled/stale evidence, checks company/dossier identity, invoice currency/state, accounting-period locks, recorded payments and linked credit notes, then reuses `record_invoice_payment`. It records the gross invoice receipt at the customer-paid date, with provider evidence and a unique request ID. A stored payment ID makes a retry return the existing receipt.
- Fees and the merchant's net bank proceeds remain separate. This integration does not infer fees from a payment link or claim bank reconciliation is complete. The assistant's existing distinction between confirmed invoice receipts and incoming transactions remains in force.
- Payment links are fixed-amount snapshots. If a manual payment or credit changes the balance, the UI hides the active URL and asks the owner to cancel it before replacement. Previously shared external URLs remain payable until cancelled/expired at Manza. Cancellation is not atomic with unrelated invoice/payment edits. Any amount/balance mismatch blocks automatic receipt confirmation and requires manual review; overpayments, existing manually recorded receipts, fees, refunds and chargebacks are not automatically reconciled by this first version.

## Reliability and security

Connection/API records are service-role-only tables with RLS enabled and no anonymous/authenticated grants. Credentials and per-endpoint signing secrets are AES-GCM encrypted. Public endpoints expose derived connection state, verified payment URLs and receipt status, never credentials.

A connection lease serializes link creation, endpoint setup, polling and refresh. Conditional writes cannot continue after disconnection or credential replacement. Provider requests use a stored, validated origin, bounded timeouts and no redirects. Payment URLs require HTTPS and an approved exact hostname. Recovery cursor URLs are built locally; provider-supplied URLs are never followed with authorization headers.

Before creating an external link, Mohasib stores a unique internal reference and a local creation intent. The provider receives a fixed `single` link request with that reference. No undocumented provider idempotency guarantee is assumed. Repeated requests retrieve the local intent; ambiguous creation is recovered by matching the exact provider reference, amount, currency and reception account. If it cannot be found within bounded pagination, the result remains uncertain and requires Manza dashboard investigation. **A second POST is never issued blindly.** A definitive provider rejection can be retried after correction.

Provider status snapshots are checked against the expected link identity and cannot regress observed paid/settled timestamps. Changes commit through a lease-checked RPC. The financial confirmation separately rechecks a fresh persisted provider snapshot in a transaction.

Webhook verification uses the per-endpoint secret, HMAC-SHA256 over `timestamp.rawBody`, a five-minute clock tolerance and the `X-Manza-Event-Id`. Legacy X-Zazu headers are accepted for compatibility. Payloads are bounded to 1 MB. Verified events are persisted before returning success; no raw webhook body is retained. Only event ID, provider link ID, internal reference, body hash and processing timestamps are stored. `after()` then re-fetches the actual provider link; payload amounts are never trusted for posting. Pending notifications survive failed processing, and completed event IDs deduplicate retries. Notifications for unrelated Manza links never alter Mohasib invoices.

`/api/cron/sync-manza` retries pending events and polls a bounded set of unfinished links. It requires a non-empty `CRON_SECRET`. The configured 30-minute schedule and 120-second route duration require an appropriate hosting plan or equivalent authenticated scheduler. Polling and notifications make no AI calls.

## Verification limits

Automated tests mock provider/database boundaries and exercise request scope, canonical amounts, signature/replay checks, API failure classification, bounded cursor pagination, lost creation recovery, duplicate prevention, changed balances, test-mode restrictions, confirmation permissions, durable notifications and assistant routing. They do not execute the new SQL migration against a real database or establish production access/settlement semantics for a merchant. Validate the migration and complete a regional sandbox/live smoke test during release.

## Provider references

- https://zazu.africa/docs/overview
- https://zazu.africa/docs/testing
- https://zazu.africa/docs/api/accounts
- https://zazu.africa/docs/api/payment-links
- https://zazu.africa/docs/api/webhook-endpoints
- https://zazu.africa/docs/webhooks
