# Invoice lookup in business chat

Implemented locally on 3 November 2026. The existing `list_invoices` tool now searches the full scoped invoice history rather than only exposing the latest 20 documents.

Supported inputs:

- `client_name`: full or partial client name, with case/accent-normalized matching. Exact matches take precedence. Ambiguous names return scoped client choices and require clarification; missing clients never trigger an unfiltered search.
- `invoice_number`: exact reference, case insensitive.
- `number_contains`: partial reference, mutually exclusive with an exact number.
- `date_from` / `date_to`: optional inclusive issue-date boundaries, validated as real ISO dates.
- `status`: draft, sent, paid, overdue, partiellement_payee, cancelled or all.
- `limit` / `offset`: default 10, maximum 20 results per page. `next_offset` and `truncated` indicate pagination. One extra row detects the next page. Ordering is issue date descending, then ID descending for stable ties.

The tool searches `invoice_type = facture`. It does not claim to search quotes or credit notes. Every client and invoice query applies the resolved account owner and active dossier/business boundary. Client matching reads all scoped client pages, so a client beyond the first 500 is still searchable. LIKE percent/underscore/backslash characters are escaped; user strings are never interpolated into compound PostgREST filters.

Each result includes its exact invoice ID, reference, client ID/name, dates, actual currency and total, technical status, email tracking metadata, invoice-page link and authenticated PDF link. The `sent` status means issued; it is not evidence that an email was sent. Invoice totals are not remaining balances.

The assistant is instructed to pass the returned invoice ID to `prepare_invoice_email`, not invent an ID or derive one from a reference. When multiple invoices remain possible, it must ask which one, unless the request explicitly selects a result such as “la dernière facture.” Email preparation and sending retain their existing authorization, issuance and confirmation checks. Finding an invoice sends no email.

Example prompts:

- « Retrouve la facture Adidas de septembre 2026 et prépare son email. »
- « Ouvre le PDF de la facture FAC-2026-0042. »
- « Trouve les factures d’Atlas émises entre le 1er et le 30 septembre 2026. »
- « Montre les suivantes. »
- « Prépare l’email de la dernière facture Adidas. »

Verification covers old invoices beyond 20 recent documents, exact/partial references, inclusive dates, partial-payment status, ambiguity, absent clients, client pagination, stable invoice pagination, scope/currency boundaries, validation, database failures and a mocked model sequence that searches then prepares an email with the verified ID. This sequence does not send live emails. No migration is required.
