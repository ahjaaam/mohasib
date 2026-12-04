# Recording customer payments from business chat

Implemented locally on 3 November 2026. `prepare_invoice_payment` prepares an allocation to one customer invoice. It does not record a payment until the owner clicks **Confirmer l’enregistrement**.

Example: “Atlas m’a payé 800 DH aujourd’hui par virement.” The assistant resolves the client/invoice; when multiple outstanding invoices match, it asks which invoice receives the payment. Explicit invoice IDs are verified against the current scoped receivables. A client name provided alongside an ID must match that invoice.

## Review and confirmation

The card shows client, invoice reference, amount, date, optional method/reference, current remaining balance after confirmed receipts and linked credit notes, and the balance after this payment. Amount/date/method/reference/notes can be revised before confirmation. Revising creates a replacement snapshot and invalidates the old one; it cannot change the invoice allocation through a forged edit payload. The invoice is opened through a scoped link.

Server validation requires a positive MAD amount with at most two decimals, a valid date no later than today in Casablanca, a supported payment method if supplied, an eligible issued customer invoice and enough remaining balance after linked credits. Missing methods remain unspecified. There is no expiry-based forced recreation; confirmation rechecks the financial facts.

Payments require invoice read plus accounting read/create permissions, independently of email sending permission. Current actor/owner/company/dossier/conversation checks apply to preparation, history and confirmation. A client confirmation cannot replace the saved amount, invoice or other financial fields.

## Atomic payment and receipt

Migration **134_chat_invoice_payments.sql** adds the `record_payment` workflow kind and a service-role-only confirmation RPC. It locks the saved action and invoice, verifies the scope and current period lock, recalculates confirmed payments/linked issued credits and compares the remaining balance to the reviewed snapshot. If the balance changed, the server prepares a fresh preview requiring another click; if the amount is no longer admissible, no payment is recorded.

The RPC reuses the existing `record_invoice_payment` engine, tags the payment with the action UUID/request ID and actor, updates the credit-aware remaining balance/status, and commits the completed workflow receipt in the same database transaction. Double/concurrent confirmation returns that same receipt. A failed transaction rolls back all financial changes; a committed transaction with a lost HTTP response is recovered through the same action's status or confirmation. The server never falls back to a non-idempotent write if the new RPC is unavailable.

Existing confirmed entries with future dates or inconsistent scope, and invalid/mixed-currency linked credits, require data verification rather than silently mixing them into the calculation. Separate independently prepared/confirmed proposals are separate payment instructions; this workflow does not infer bank matching or globally deduplicate similar-looking payments.

## Financial meaning

This records money the owner says has already been received. It does not initiate a transfer, send email, create a bank transaction or allocate an existing bank movement. Recorded customer receipts increase; incoming transaction totals remain separate, as defined in the assistant's financial definitions. One invoice is handled at a time. A multi-invoice receipt must be explicitly allocated and confirmed one invoice at a time.

Existing manual payment screens continue to use their existing route and RPC signature. The chat wrapper adds its own atomic receipt; it does not rewrite unrelated invoice/email workflows.

## Release and verification

Apply migration 134 in normal migration order, after pending migrations including 133. The expected schema version is now 134. SQL is prepared locally; it has not been applied to the target database.

Tests cover no writes during preparation, exact reviewed values, credits/partial payments, ambiguous invoice selection, validation, overpayment, period-lock and permission failures, refreshed confirmation after changed balances, concurrent/repeated confirmation, a committed receipt after a simulated lost response, editing and card presentation. Database/RPC responses are mocked; the new SQL function requires the normal execution/integration check against a PostgreSQL/Supabase test database before release. No live payments or emails are recorded in these checks.
