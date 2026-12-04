# Business assistant: financial definitions and evidence

Implemented locally on 3 November 2026. Financial summaries now return two explicitly different measures, in both primary and comparison periods:

| Measure | Source and date | Meaning |
| --- | --- | --- |
| `entrees_enregistrees` | `transactions`, type `income`, transaction date | Recorded incoming movements, which may include money other than customer invoice receipts. |
| `encaissements_clients_confirmes` | `invoice_payments`, confirmed `encaissement`, payment date | Confirmed receipts against finalized customer invoices, including receipts entered without a linked movement. |
| `sorties_enregistrees` | `transactions`, type `expense`, transaction date | Magnitudes of recorded outgoing movements. |
| `flux_net` | Recorded incoming movements minus outgoing movements | A movement-based cash flow, not accounting profit. Customer receipts are not added again. |
| `tva_sur_factures_de_la_periode` | Finalized invoices minus customer credit notes, issue date | Invoice VAT, not VAT payable. Credit notes are not cash receipts. |

The former ambiguous `encaissements_enregistres` response field has been replaced with `entrees_enregistrees`. The assistant receives canonical definitions and is instructed to distinguish both measures for an ambiguous “combien ai-je encaissé ?”. An explicit customer-receipt question uses the confirmed-payment measure. Existing receivables still represent a current balance, not the receipts of either historical period.

## Scope and calculations

All transaction/invoice queries enforce owner and business/dossier boundaries. Receipt queries also run through the authenticated user client/RLS, require the same payment and invoice scope, and join to a verified owned customer invoice. Suggested/rejected allocations, supplier-document payments, draft/cancelled documents and future-dated records are excluded. Payment dates determine receipt periods; invoice issue dates do not have to fall within the period, so September receipts for a January invoice count in September. Every source is paginated in batches of 500; totals use integer centimes. Mixed currencies and unavailable source queries return errors instead of fabricated zero receipts.

## Explicit links between sources

A breakdown reports customer receipts linked by `transaction_id` to an incoming movement in the period, those without a transaction link, and those whose referenced transaction is not among the period's incoming movements. This last category does not prove a missing movement: its date/type/scope may differ. Equal amounts, dates or names do not establish a link.

The difference between incoming movements and customer receipts is reported as a scope/date difference, never automatically called an accounting error. No combined total adds the two overlapping measures. No reconciliation or payment record is written by these read tools.

## Evidence and navigation

Summaries include up to three verified records per measure, with total record counts, pagination state and links. These are explicitly partial examples when more records exist. `get_financial_records` returns up to 20 records per page for a named measure and exact period; the returned total is for the entire period, not only the displayed page. The tool requires invoice and accounting read access. Comparison-period evidence is obtained by passing that period's dates.

Movement links open the specific authorized transaction detail using `transaction_id`, independently of table filters and the initial movement list. Receipt links open their invoice; records also include the receipt ID, payment date, amount and optional transaction ID. Invoice-VAT links open the invoice/credit-note document behind the signed VAT amount.

## Verification

Tests cover overlapping linked/manual receipts without double counting, equal amounts without inferred matching, payment-date versus issue-date filtering, rejected/suggested/supplier allocations, document lifecycle, owner/company/dossier boundaries, unavailable payment data, records beyond 500, paginated evidence and receipt comparisons. No migration or external provider call is required.
