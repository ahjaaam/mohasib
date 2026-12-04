# Recovering invoice creation in business chat

Implemented locally on 3 November 2026. Invoice recovery is scoped to the authenticated actor, account owner, company, dossier/business space and conversation.

## Repeated creation and intentional copies

Direct creation uses a deterministic action UUID derived from the scope and validated invoice contents (resolved client, issue date, due date, tax and calculated lines). Separate requests with the same canonical contents therefore use the same persisted action and invoice primary key, including concurrent requests. Existing completed creations return their stored PDF receipt. Stable action insertion handles primary-key conflicts by reading the existing scoped action instead of minting another one.

An explicitly requested additional invoice can use `create_another=true`. The server only permits that mode when the latest user message explicitly asks for another/new/second invoice or a copy. Each chat submission carries a request UUID in JSON or multipart; this UUID keeps retransmissions of that explicit-copy request on the same action. Legacy callers without a request UUID receive a server-generated request key.

A repeated prompt with changed financial contents, dates or description is not guaranteed to have the same content-derived identity. Recovery is the path for resuming the existing task, including after date/default-setting changes; it does not reconstruct a new invoice from conversation text. This is not a global deduplication mechanism across unrelated conversations.

## Recovery tool

`resume_invoice_creation` accepts a verified action ID, or selects the latest direct creation in the current scoped conversation. It reads the server-owned payload and never accepts replacement invoice amounts or client details.

- Completed: return the existing receipt and PDF.
- Pending: finish the same action and invoice ID through the existing confirmation path.
- Processing: recover using the same invoice ID without resetting the original claim. Missing invoices use that ID; issued invoices repair their receipt without issuing again. Draft issuance uses the existing atomic accounting endpoint and SQL invoice row lock. If another request finishes issuance concurrently, the losing request rechecks the issued state rather than falsely claiming a second invoice is needed.
- Cancelled: preserve cancellation and ask for an explicit new invoice request.

Interrupted direct creations remain recoverable after the old one-hour preview timestamp. Unconfirmed preview-only invoices still expire and cannot be silently issued by this recovery tool. Emails are rejected by invoice recovery and are never resent.

The assistant is instructed to use recovery for retry/resume messages. A narrow server fallback also redirects bare requests such as “réessaie”, “reprends la création” or “la connexion a coupé, reprends” to recovery even if the model selects the creation tool. Requests with changed client/financial details are not treated as bare retries. The processing card offers “Reprendre la création”.

All recovery paths recheck access, invoice permissions and accounting issuance permissions. Every new or resumed email continues to require its own explicit sending confirmation.

## Verification

Tests cover repeated separate requests, concurrent insert conflicts, lost execution receipts, processing actions with missing invoices, period-lock failures, next-day recovery, explicit additional invoices and their retransmission, unconfirmed preview rejection, actor/conversation/dossier boundaries, revoked permissions, bare-retry tool routing and recovery-card presentation. Providers and accounting responses are mocked; no live invoices or emails are created. Existing SQL migrations provide primary-key uniqueness and atomic invoice issuance. No new migration is required.
