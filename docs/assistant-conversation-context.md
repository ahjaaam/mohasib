# Structured follow-up context in business chat

Implemented locally on 3 November 2026. The assistant receives structured state in its system context independently of the last 24 messages and six recent actions. This state is derived from successful server tool results, never from a model-authored memory summary or client-supplied context JSON. No extra model call summarizes the conversation.

## What is remembered

- Active client: verified ID and name.
- Active invoice: verified ID, reference, client and current status.
- Invoice service template: verified source invoice/action, descriptions, quantities, unit prices, VAT and deadline.
- Active workflow action and task, including whether a selection needs clarification.
- Last financial period and comparison boundaries, without caching financial totals or balances.

State is isolated by actor, account owner, company, dossier/business space and conversation. Reopening that same chat loads it again. Other conversations do not inherit it. Current permissions, active client/invoice ownership, and template source availability are rechecked. Actual invoice lines are reloaded for existing invoice references; an unconfirmed preview uses its server-owned workflow snapshot. Missing or cancelled source references are cleared. Financial questions still execute fresh queries.

Ambiguous searches do not select an arbitrary invoice or carry over an old service template. `list_invoices(select_latest=true)` can explicitly select the latest invoice when requested; other multiple matches require clarification. An explicit reference search that resolves one record becomes active context.

## Reusing invoice services

After creating a three-day consulting invoice at 2,000 DH HT per day, the user can say:

> Même prestation pour Boost Market, mais deux jours.

The assistant passes `reuse_invoice_id` (or `reuse_action_id` for an unsaved preview), the new client name and `quantity=2`. The server reads the authorized source, preserves descriptions/unit prices/VAT/deadline and changes the requested quantity. It calculates the new totals through the existing invoice engine: 4,000 DH HT, 800 DH VAT at 20%, 4,800 DH TTC. The original invoice stays unchanged. The new invoice receives its own issue date, number and PDF; no email is sent or recipient copied.

A quantity-only change on multiple service lines requires clarification. Explicit full-line changes use `items`. Discounts, unsupported currencies and mixed VAT are not silently flattened when reusing an existing invoice; the existing editor is required. A past reused deadline must be corrected before creation. Issued invoices cannot be edited as though they were previews. Existing duplicate/recovery rules remain active.

## Persistence and release

Apply **133_chat_conversation_context.sql** after existing migrations to enable durable context beyond workflow snapshots. It creates a server-only RLS-protected state table and a service-role-only atomic merge RPC. Browser and anonymous roles cannot read or write state directly. Conversation deletion cascades to this state. Newer turns take precedence over late responses from older turns; partial patches preserve unrelated context fields.

Until the migration is applied, old invoice workflows can bootstrap context from persisted action snapshots; full client-selection and financial-period persistence is unavailable. Bookkeeping failures do not misreport a successful business operation as failed. The global expected schema version is now 133. This change prepares the migration locally; it does not apply SQL to a remote database.

Verification covers reloads without source messages, source-template reuse, a new-client/two-day invoice, live invoice-detail refresh, ambiguous/latest selection, scope separation, deleted/cancelled references, revoked read access, no cached financial totals, stale-turn protection and missing-migration fallback. SQL ordering is checked; database RPC semantics still need the normal migration/release check against the target database. No live invoices or emails are created by these tests.
