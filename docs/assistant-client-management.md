# Client creation and updates in business chat

Implemented locally on 3 November 2026. The assistant can find, create and update a client, then continue the invoice already requested without sending the user to a separate screen.

## Tools and fields

- `find_clients`: search by name, email or ICE in the active owner/business/dossier scope. Matching is case/accent normalized and supports non-Latin client names. Reads all client pages and returns up to 20 results per page with counts, next offset, verified IDs, details and profile links.
- `create_client`: save a provided name plus optional email, phone, address, city, ICE, RC and notes. The name alone is sufficient, matching the existing quick-client form. Empty or placeholder names such as “mon nouveau client” require clarification. Email and supplied ICE values are validated; unknown details are not invented.
- `update_client`: accept a verified client ID and only the requested fields under `changes`. Omitted fields remain unchanged. An explicit null clears that field. Updates use the record's current `updated_at` as a compare-and-set guard, with an optional expected version from lookup. Repeating an already-applied patch is a harmless success.

Other fields from the full client editor are outside this first chat tool scope. Ownership IDs and scope fields are never accepted as contact fields.

## Existing records and retries

Creation checks normalized exact names and supplied ICEs within the active scope. A matching existing record is reused; different contact details trigger clarification rather than an automatic overwrite. Multiple matches require selection. Renaming or changing an ICE to collide with another record also requires clarification; records are not automatically merged.

New client IDs are derived from owner, dossier and normalized name, so concurrent/repeated creations of that identity use the same primary key across messages and conversations. Primary-key conflicts read the existing scoped record. No unfiltered fallback treats an unavailable client query as an empty database.

Both read and write operations authenticate the actor and verify the resolved owner. They use the authenticated Supabase client/RLS, scoped owner/dossier predicates and the existing invoice read/create permissions used by the client editor. Existing database trial-limit triggers remain effective. Creation and updates write audit/version records without falsely reporting the successful client operation as failed if audit storage is unavailable.

## Continue an unfinished invoice

If invoice creation/preparation cannot find its client, the tool returns `client_details_required` and the conversation stores a bounded proposal containing the invoice's requested services, quantity/prices, VAT, due date and create/preview mode. These are pending request parameters, not verified financial facts. Scope/ownership fields and invented totals are excluded.

The assistant asks for missing client details, saves or finds the actual client, and continues with the original invoice inputs and verified client name. A preview request stays a preview; it is never silently promoted to issuance. Successful invoice preparation/creation clears the pending proposal. If the current request is unrelated or the user has cancelled the invoice request, the assistant must not continue it automatically.

Example:

1. “Crée une facture pour mon nouveau client : 3 jours de conseil à 2 000 DH HT, TVA 20 %, échéance le 15 décembre 2026.”
2. Assistant asks for the client's real name and any optional contact details the user wants to include.
3. “Boost Market, contact@boost.ma.”
4. Assistant creates the client and finishes the 7,200 DH TTC invoice, returning its PDF.

A client-only request does not authorize an invoice. Updating a saved client does not rewrite issued invoices or existing email/reminder drafts, and no client tool sends an email. New invoice-email preparations use the client's saved address through the existing email workflow.

## Persistence and verification

No additional migration is introduced. Migration 133 from the conversation-context work is still required to persist unfinished invoice requests across reopened chats; the new fields live in that existing JSON state.

Tests cover minimal creation, name/ICE conflict handling, concurrent retry deduplication, scopes, validation/injection rejection, permissions/trial limits, partial updates and clearing, stale versions, searches beyond 500 records, Arabic names, missing-client proposal persistence, preview-mode preservation and a client-creation-to-issued-invoice/PDF flow using mocked databases/providers. No live clients, invoices or emails are created during verification.
