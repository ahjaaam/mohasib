# YouCan integration

## Setup

1. Apply migration `139_youcan_integration.sql` through the normal database migration process. It creates private connection/order tables, a durable webhook inbox and service-role-only import/report functions. Expected schema version: 139. Apply earlier pending migrations in order as well.
2. Create a YouCan Partner app in https://partners.youcan.shop. Configure it as external/non-embedded. Register the exact callback `https://YOUR_APP_ORIGIN/api/integrations/youcan/callback`.
3. Set `YOUCAN_CLIENT_ID` and `YOUCAN_CLIENT_SECRET` server-side. The same OAuth client secret verifies webhook signatures. Set the canonical `NEXT_PUBLIC_APP_URL`, the existing `EMAIL_TOKEN_SECRET` (or the existing service-role encryption fallback), and `CRON_SECRET`. The connector refuses unencrypted credential storage.
4. Deploy, then open **Espace de travail → Intégrations → Commerce → YouCan** (or the dossier's integration settings). The seller authorizes `view-store-info`, `read-orders`, and `edit-rest-hooks`. Credentials are encrypted server-side and never returned to settings or the assistant.
5. Returning to settings starts the initial historical import. Each request imports up to two pages; the card continues bounded batches, displays partial coverage and allows resuming. Large stores continue through subsequent syncs. Webhook registration requires a publicly reachable HTTPS app; it cannot work on localhost. The card displays registration failures separately from connection status.

The app credentials and a consenting real store are required to validate production behavior. They are not created or connected by the source change. Neither migrations nor deployment are applied remotely by this implementation.

## User capabilities

- Connect one active store per company/dossier scope, inspect its name, import count, freshness and historical coverage.
- Search imported orders by reference, provider ID, customer name/email/phone; inspect line items, shipping and payment statuses and provider discounts.
- Synchronize or resume without duplicate local orders. Disconnect removes credentials and stops processing while retaining imported history. A store can be reconnected to its original scope; moving it between Mohasib scopes is not supported by this first version.
- Ask the assistant: “Combien de commandes YouCan en octobre, comparé à septembre ?”, “Retrouve la commande YouCan 10245”, or “Quelles commandes YouCan sont encore impayées ?”.

Customer details belong to imported orders. This does not create or overwrite Mohasib client records. It does not issue Mohasib invoices, book sales or record invoice payments automatically. No YouCan order, inventory or payment mutation is requested.

## Financial meaning

The summary runs in SQL across all imported matching orders and groups currencies separately. Periods use order-creation dates in Africa/Casablanca, not payment dates. Current YouCan `paid` status is not proof of bank settlement, particularly for cash on delivery. The gross order total excludes known cancelled/canceled statuses. Partial refunds are not automatically deducted; this is not net revenue or a bank-collections report. Unknown payment labels stay unknown rather than being inferred from undocumented numeric codes. Discount values retain their provider type/value without guessing undocumented units.

YouCan totals remain separate from Mohasib financial summaries to avoid counting the same sale twice. Results expose whether historical import is incomplete, whether a refresh is in progress and when the last full import completed. Assistant order results cap item details at ten lines per order and link to the full settings record to bound token costs. Synchronization itself makes no AI calls.

## Synchronization and recovery

- Fixed provider API host, bounded timeouts, no credential-bearing redirects and numeric pagination rebuilt locally. Provider `next` URLs are never followed.
- OAuth state is encrypted, expires after ten minutes and binds the authenticated actor, dossier and company. Permissions are rechecked at callback time. Callback failures never expose codes, tokens or provider error payloads.
- Each store has an atomic lease covering synchronization and refresh-token rotation. Conditional token writes cannot overwrite a changed/disconnected connection. Disconnection invalidates active leases.
- A page and its cursor commit in one transaction. Orders are keyed by connection/provider order ID; older provider versions cannot replace newer snapshots. Failed imports keep their prior checkpoint and remain visibly incomplete.
- Subscribe to `order.created`, `order.updated`, `order.paid`, and `app.uninstalled`. Verify the HMAC-SHA256 hex signature over the exact raw request body, using the app's OAuth client secret. Bodies are limited to 1 MB.
- Order webhook notifications are saved before acknowledgment, using a hash of the verified body for deduplication. Only the order ID, connection, event time and hash are retained; no raw webhook body is stored. `after()` refreshes the authoritative order through the store's token after responding. A database failure before inbox persistence returns an error for provider redelivery.
- Pending notifications remain durable if refresh fails. `/api/cron/sync-youcan` retries a bounded pending batch and performs bounded catch-up polling, with a required non-empty `CRON_SECRET`. The configured schedule is every 30 minutes; the hosting plan must support that cadence and the route's execution duration. The endpoint can also be invoked by an equivalent authenticated scheduler.
- Uninstall clears credentials promptly. Events predating reconnection cannot uninstall or overwrite the new connection. Duplicate notifications and stale event deliveries do not blindly overwrite order snapshots.

Import walks orders in ascending creation order. It is resumable but does not provide a transactional point-in-time snapshot of the external store. Hard-deleted external records are not inferred from absence; no order-deletion event is documented/implemented here. Freshness must therefore be considered when reading historical data.

## Verification

Tests use documented response-shaped fixtures and mock HTTP/database boundaries. They cover currency precision, amounts, unknown statuses, signature validation, oversized payloads, OAuth actor/state binding, permissions and portal scope, token refresh, concurrent lease refusal, disconnect races, import checkpoints, duplicate records/notifications, durable pending notifications and assistant routing. They do not establish access to a real YouCan app, execute the migration against a live database, or prove live delivery latency. Complete a sandbox/real-store consented smoke test before release.

## Provider references

- OAuth: https://docs.youcan.shop/store-admin/introduction/oauth
- Store identity: https://docs.youcan.shop/store-admin/store/details
- Orders: https://docs.youcan.shop/store-admin/orders/listing
- Order fields: https://docs.youcan.shop/store-admin/entities/order
- Pagination: https://docs.youcan.shop/store-admin/introduction/query-filters
- Webhooks/security: https://docs.youcan.shop/store-admin/resthooks/overview
- Subscription API: https://docs.youcan.shop/store-admin/resthooks/subscribe
