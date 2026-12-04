# Admin aligned with the current product

The admin uses Gratuit, Essentiel (290 DH TTC/month), Business (690 DH TTC/month), and an explicitly negotiated custom offer. Standard annual billing uses the same 20% discount as signup and public pricing. `signup-plans.ts` is the catalogue; existing Entreprise/Cabinet quotes continue to resolve at their stored legacy calculation until an administrator saves a replacement offer.

## Account workflow

1. Review signup progress, declared needs, and requested package. Approval is retained.
2. Approve the signup. Existing account rights are preserved. A newly provisioned entrepreneur starts with free invoicing; a cabinet requires offer configuration. Neither step records a payment or grants an unlimited paid subscription.
3. Save the approved package or negotiated quote in the account. Saving only prepares the offer; it does not alter current rights or subscription history.
4. Apply the status and offer with the period/end date. Activation atomically installs entitlements and creates a subscription record. The previous active record becomes cancelled, retaining its original amount and quote.
5. Check “Paiement reçu et vérifié” only after verifying receipt, with payment method and reference. Alternatively confirm it later from the subscription list. This is manual verification, not payment processing or bank reconciliation.

Custom prices support separate monthly and annual agreed amounts. Custom limits use -1 for unlimited OCR/storage/dossiers and require at least one user. Direct account overrides remain available and require a reason. Expired overrides no longer appear as effective rights in admin. Historical `business` defaults remain unchanged for old accounts; applying a version-2 Business offer installs the current 400 OCR / 3 user limits explicitly.

## Acquisition and reporting

- `/admin/demos` reads the current public form's `demo_requests` table, supports status, notes, account linkage, pagination, and CSV export. The old waitlist remains separately accessible for historical records.
- Onboarding supports search and ongoing/interrupted/completed filters. Completed journeys link to approval; approval links to the account.
- Dashboard and KPIs share a database report. Current contracts/MRR are separate from period-based acquisition, product activity and confirmed payments. MRR is TTC, based on current positive contracts, with annual amounts divided by twelve. Active access is not proof of payment.
- Product activity includes invoices, receipts, archive documents, bank statements, transactions, payments and assistant requests. Outgoing communications do not count as activation.
- Unscoped legacy events whose owner has several companies are excluded from account attribution and reported as ambiguous. The admin does not guess which company owns those rows.
- The user directory lists every associated account and membership. Auth suspension and membership suspension are separate states. Synthetic health scores have been removed.
- Paginated operational screens and exports no longer silently stop at the default database row cap. Errors are surfaced instead of rendered as empty data.

## Rollout and verification

Apply `138_admin_product_alignment.sql` before deploying this code. It adds payment confirmation and demo administration fields plus service-role-only reporting/access functions. It does not reprice existing accounts or backfill historical payments as confirmed. Expected schema version is 138.

Run:

```sh
npm run test:admin:db
npm test
npm run typecheck
npm run migrations:check
npm run build
```

The database check uses an isolated PGlite fixture, never the configured Supabase database. It covers atomic rollback, current and legacy pricing, renewals, free downgrades, payment verification, service-only reports, multi-account identity and aggregation above 1,000 records. It supplements, rather than replaces, a staging migration and authenticated smoke test against the real schema.

Smoke-test approval → account → saved offer → activation → subscription/payment record on staging, including free and cabinet paths, a failed activation, an expired override and an existing negotiated account. Verify demo notes/status/linkage and filters/pagination. Send no real campaigns during testing.
