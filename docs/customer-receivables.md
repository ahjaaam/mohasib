# Customer receivables

The dashboard (business and dossier), payment follow-up, attention center, and
business assistant use `getCustomerReceivables` for current customer balances.
The pure calculation is in `src/lib/customer-receivables.ts`; authenticated data
access is in `src/lib/customer-receivables.server.ts`.

## Definition

- Include finalized customer invoices (`facture`), with status `sent`, `paid`,
  `overdue`, or `partiellement_payee`, issued on or before today in Casablanca.
- Read dated `invoice_payments` with `allocation_status = confirmed` and
  `payment_type = encaissement`. Future payments are excluded. Do not add bank
  transactions or the cached invoice paid fields to this evidence.
- Deduct finalized `avoir_client` documents only from their explicitly linked
  invoice and only when their customer identity matches. Draft/cancelled/future
  credits are excluded. Unlinked or invalidly linked credits are reported
  separately, never spread across other invoices or customers.
- Calculate in integer centimes. Remaining balance is the greater of zero and
  invoice total minus confirmed receipts minus linked credits. Excess settlement
  is flagged and does not reduce another invoice.
- An invoice is overdue only when its remaining balance is positive and its due
  date is strictly before today. Due today is current, not overdue.
- Credit settlement is distinct from cash received. The derived `settlement`
  field does not overwrite the invoice's stored status or paid amount.
- These are MAD balances. Unsupported currencies or invalid monetary/date
  evidence make the calculation unavailable instead of producing a misleading
  combined total.

Current balances deliberately include older unpaid invoices regardless of the
activity period selected in the dashboard. Payment-list date filters select
due dates and do not change the current total. Opening customer balances,
unlinked credits, refunds due to customers, and historical balance reconstruction
are not silently folded into invoice receivables.

## Authorization and errors

The service authenticates the actor, resolves account ownership, verifies dossier
ownership and client-portal assignment, and checks both invoice-read and
accounting-read access before reading financial records. It then uses the user's
database client with RLS and explicit owner/company/dossier filters. Both
invoices and payment evidence are paginated to avoid truncated aggregates.

`ok` and `empty` carry figures; `forbidden` and `unavailable` do not. The API at
`GET /api/customer-receivables` uses private/no-store responses. An optional
`dossier_id` selects an authorized dossier; `as_of` is rejected because this
endpoint calculates current balances only.

The assistant tool `get_customer_receivables` provides overall totals and a
20-invoice page, with `offset`, `next_offset`, and an explicit truncation flag.
`overdue_only` filters the list without changing the overall totals. Record IDs,
cash received, linked credits, remaining balances, and invoice paths let users
inspect the result through payment follow-up. Other chat read tools also check
their resource read permission before executing admin-backed queries.

## Boundaries

This change reads and explains settlement evidence. It does not rewrite payment
RPCs, change invoice/credit-note posting rules, or execute new payment actions.
Existing payment write services continue to control payment recording. Evidence
is fetched at request time; this service does not claim a historical snapshot or
an atomic database snapshot spanning concurrent edits.

## Verification

The financial fixtures cover partial receipts, unsupported paid statuses,
confirmed versus suggested/rejected payments, linked/unlinked/customer-mismatched
credits, credit-only settlement, future records, due-today behavior, centimes,
and invalid data. Service/API tests cover scope denial, retrieval failures,
pagination, and current-only requests. RBAC tests exercise actual role/scope
decisions. Chat route tests execute the streaming tool loop with a simulated
model, including authorization failures, exact balances, and further pages.
