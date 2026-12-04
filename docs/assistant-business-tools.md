# Assistant: archives, transactions and exports

Implemented in `chat-business.server.ts` and registered with `BUSINESS_TOOLS` in the chat route.

## Chat examples

- « Retrouve les contrats ajoutés dans mes archives en septembre 2026. »
- « Quels documents expirent avant le 31 décembre 2026 ? »
- « Renomme ce document “Bail bureau 2026” et classe-le dans Contrat. »
- « Liste les sorties de septembre 2026 entre 500 et 2 000 MAD. »
- « Montre-moi les détails de ce mouvement et ses allocations. »
- « Classe ce mouvement dans Logiciels. »
- « Exporte les mouvements de septembre 2026 en Excel. »
- « Donne-moi le journal des ventes du troisième trimestre 2026 en CSV. »
- « Exporte le grand livre du 1er janvier au 30 septembre 2026. »

## Capabilities and boundaries

`search_archive` searches one source at a time: company documents, purchase files, or invoices/credit notes. Search uses recorded metadata, not the contents of files. Date filters use document creation dates in Casablanca or invoice issue dates. Links use existing authenticated content/PDF routes. The assistant must not claim it has read the document text.

`update_archive_document` changes explicitly requested name, category, notes or expiration date of a company document. It does not rewrite, move, delete or email the underlying file. It requires document read/update permissions and the verified `updated_at` version.

`list_transactions` supports date range, description text, supplier, category, direction, currency, amount bounds and workflow state, with deterministic pagination. Returned amounts retain their original currency. For a complete financial total, use the existing financial-summary tool rather than summing one search page.

`get_transaction` includes verified payment allocation references. Invoice read permission is required for allocations; purchase allocation references additionally require document read permission. Proposed and confirmed allocations are separate. The tool creates no allocation.

`update_transaction_metadata` changes only description/category on unposted transactions, with accounting read/create permission and optimistic concurrency. It does not change money, bank records, allocations, VAT eligibility or accounting entries. Existing DB rules may reset the operational “invoice not required” verification when the category or description changes. Posted transactions require the existing correction flow outside these tools.

`prepare_business_export` supports CSV and Excel for:

| Kind | Data |
| --- | --- |
| transactions | Recorded bank movements, each in its original currency |
| sales_journal | Posted accounting dataset filtered to journal VT |
| purchase_journal | Posted accounting dataset filtered to journal AC |
| ledger | Accounting entries in the selected period |
| balance | Debit/credit movements and period net balances by account, without prior opening balances |
| archive_inventory | Company-document metadata added during the period; no files, invoices or purchases |

The accounting dataset follows the existing Exports page: validated entries or non-manual source entries; unvalidated manual entries are excluded. All accounting amounts are in MAD. These files do not replace the existing complete package/ZIP/PDF export screen.

The download route `/api/chat/business-export` creates real XLSX/CSV bytes on demand, without another model call or external AI service. The tool first validates access and loads the complete bounded dataset, returning its current row count and download URL. Download rechecks authentication, company/dossier scope and resource permission and reloads the data. A link is **not a frozen snapshot**, and can reflect later edits. No export files or new document records are stored. File responses are private/no-store. CSV formula prefixes are neutralized, and Excel business strings are text cells, not formulas.

All exports have explicit inclusive dates and a maximum of 10,000 source rows. They paginate the database and fail rather than returning a truncated file. Shorter periods are required above the cap. Concurrent edits during multi-page reads are not a transactional snapshot.

## Access and verification

Read/write helpers reauthenticate the actor, resolve the account owner and enforce resource permissions, then use the authenticated Supabase client plus explicit company/owner and dossier filters. Downloads also check portal membership and dossier ownership. Metadata writes use compare-and-update with `updated_at`, an unposted predicate for transactions, and an audit event; audit logging failure does not misreport an already committed change as failed.

No new migration or external integration credential is needed. Existing schema/RLS and accounting booking rules remain required.

Automated coverage includes cross-owner/dossier isolation, read/write permissions, stale writes/races, posted movement refusal, Ramadan and normal Casablanca date boundaries, literal LIKE wildcards, export pagination/caps, integer-cent balance arithmetic, formula protection, actual XLSX byte parsing, authenticated downloads, and chat dispatch/progress. A live authenticated UI/model walkthrough remains a manual verification step.
