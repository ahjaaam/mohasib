# Invoice corrections in business chat

Implemented locally on 3 November 2026. `prepare_invoice_correction` inspects a scoped invoice, current confirmed payments and linked credits before proposing a correction. Preparation never changes a document or posts journal entries. The owner confirms the proposal through its card.

## Supported workflow

- With no proposed correction, the tool returns the actual invoice's lines, status, payment/credit amounts and verified invoice/editor links, then asks what should change.
- A draft can have its service lines, quantities/prices, common VAT rate or deadline corrected. Confirmation updates the same draft; it does not issue or book it.
- An issued invoice remains financially immutable. A straightforward reduction produces a linked credit note; explicit full cancellation produces a full credit. The note receives an AV number and actual PDF after confirmation.
- Example: 3 days of consulting at 2,000 DH HT with 20% VAT, corrected to 2 days, produces a 2,400 DH TTC credit. The original 7,200 DH invoice remains in history and the amount after correction becomes 4,800 DH.
- Confirmed payments remain payments. If the invoice was already fully paid, the card reports the excess to handle separately; no refund or bank transaction is created.
- The card shows the original total, proposed correction, resulting balance, date/VAT and corrected service quantities. After confirmation it embeds the real credit-note or updated-draft PDF and offers download links.

Invoice detail pages now use canonical confirmed-receipt/linked-credit balances for the remaining amount and payment form. Credits are shown separately from money paid; a temporarily unavailable balance disables the payment form rather than inventing a balance. Partial invoices remain eligible for recording their remaining payment.

## Clarification and handoff

Multiple service lines with a quantity-only change require a specific line. Existing issued credits require review of their purpose rather than silently adding a second correction for the same error. Discounts, mixed VAT, unsupported currencies, incompatible rounding, increases or client/VAT changes on issued documents are not silently flattened or rewritten. The assistant returns an explanation and verified links to the existing invoice/credit-note editor. It can prepare a full credit on explicit request, after which a replacement invoice is a separate creation task.

VAT-zero credits preserve the original VAT treatment; missing treatment requires verification. A credit note uses the current Casablanca date and existing accounting settings/plan rules. Issued due dates are not silently changed by an unrelated financial credit.

## Atomic persistence

Apply migration **135_chat_invoice_corrections.sql** after existing migrations including 133 and 134. It adds the correction action kind and a service-role-only confirmation RPC. The global expected schema version is 135. SQL is prepared locally, not applied remotely by this change.

Confirmation locks the action and source invoice, verifies scope/client/version and current payments/credits, and rejects stale proposals. Draft edits are allowed only for unbooked, unpaid drafts. For issued documents, the RPC inserts the linked draft credit with ID equal to the action UUID, invokes Mohasib's existing atomic credit-note finalizer, updates derived settlement fields and commits the workflow receipt in the same transaction. The existing TypeScript accounting engine constructs the configured, balanced reversal entries; no model-provided ledger entries are accepted.

Number collisions retry using the existing AV numbering engine. A failed booking, closed period or failed transaction leaves no partial issued credit or edited original. Repeated confirmation returns the existing receipt/PDF, including after a lost response. A changed source requires a new reviewed proposal. Permission and plan checks are repeated on confirmation. No email or refund is sent.

Conversation context retains the corrected service template after a completed credit, so a subsequent “même prestation” can use the reviewed corrected quantities rather than reconstructing them from the immutable original document.

## Verification

Tests cover the 3-to-2-day credit calculation, full credit, draft-only changes, due-date-only edits, immutable issued source data, overpayments/excesses, existing credits, scope/permission/plan checks, unsupported changes/rounding, real accounting-engine debit/credit balance, stale-source handling, confirmation of saved parameters and card/PDF presentation. Database/RPC responses are mocked; execute and integration-test the new SQL against a PostgreSQL/Supabase test database during release. No live corrections, emails or refunds are performed by these tests.
