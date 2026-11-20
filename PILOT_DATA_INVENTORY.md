# Mohasib pilot database inventory

**Read-only observation on 20 November 2026 at 13:59 UTC (14:59 Africa/Casablanca).** Target was the Supabase project configured in the local checkout. Its deployment tier and purpose are **UNVERIFIED**. This report records exact per-table row counts. A populated table may contain operational, development, demo, or seed data. The counts do not establish provenance or customer ownership.

## Pilot implications

- The canonical ledger **ecritures_comptables** has **413 rows**. Frozen legacy **dossier_ecritures** has **309 rows**. Both are populated. Row count does not establish overlap, document coverage, or opening balances. The pilot should use a configured cutover date and preserve historical rows separately.
- The project has **92 invoices**, **17 invoice payments**, **388 receipts**, **935 transactions**, **2 bank statements**, **96 bank statement lines**, and **5 accounting booking batches**. The invoice total includes all status/type combinations. Payments and bookings need a cutover-aware evidence policy.
- **accounting_periods** and **avoirs_fournisseurs** are empty. Older tax, payroll, and bank reconciliation tables still contain rows. A clean pilot does not imply deletion of these rows.
- **dashboard_tasks**, **document_links**, **documents** and **whatsapp_users** returned HTTP 404 from the public-schema API. Their physical existence and row counts are **UNVERIFIED**.

## Method and scope

The catalogue was derived from MOHASIB_AUDIT.md §7 and supabase/migrations. One authenticated PostgREST HEAD request per relation requested an exact count and at most one result slot. HEAD returned headers without row bodies. The inventory issued no writes or RPCs. Counts were collected over separate requests, so they are independent observations and do not form a single database snapshot. Objects outside the audited names, Supabase Auth and Storage internals, views and deployment metadata remain **UNVERIFIED**. Credentials and the project hostname are omitted.

67 populated, 31 empty, and 4 unavailable through this API.

| Relation | State | Rows |
|---|---|---:|
| `accounting_booking_batches` | Populated | 5 |
| `accounting_events` | Populated | 45 |
| `ai_agent_monthly_usage` | Populated | 4 |
| `ai_chat_calls` | Populated | 4 |
| `ai_chat_tool_events` | Populated | 3 |
| `app_schema_version` | Populated | 1 |
| `audit_logs` | Populated | 3858 |
| `bank_statement_lines` | Populated | 96 |
| `bank_statements` | Populated | 2 |
| `bulletins_paie` | Populated | 16 |
| `cabinets` | Populated | 7 |
| `chat_conversation_context` | Populated | 2 |
| `chat_conversations` | Populated | 52 |
| `chat_messages` | Populated | 172 |
| `chat_workflow_actions` | Populated | 8 |
| `clients` | Populated | 16 |
| `cnss_declarations` | Populated | 2 |
| `companies` | Populated | 62 |
| `company_documents` | Populated | 12 |
| `company_limit_overrides` | Populated | 1 |
| `demo_requests` | Populated | 8 |
| `dossier_clotures` | Populated | 2 |
| `dossier_ecritures` | Populated | 309 |
| `dossier_tva` | Populated | 2 |
| `dossiers` | Populated | 4 |
| `ecritures_comptables` | Populated | 413 |
| `email_routing_rules` | Populated | 1 |
| `employee_heures` | Populated | 1 |
| `employee_leaves` | Populated | 1 |
| `employee_primes` | Populated | 1 |
| `employees` | Populated | 9 |
| `entity_versions` | Populated | 14 |
| `fiduciaire_events` | Populated | 2 |
| `fiduciaire_waitlist` | Populated | 65 |
| `invoice_items_catalog` | Populated | 1 |
| `invoice_payments` | Populated | 17 |
| `invoice_templates` | Populated | 3 |
| `invoices` | Populated | 92 |
| `jours_feries` | Populated | 32 |
| `knowledge_answer_usage` | Populated | 1 |
| `knowledge_chunks` | Populated | 1755 |
| `knowledge_sources` | Populated | 40 |
| `notification_campaigns` | Populated | 1 |
| `notification_deliveries` | Populated | 70 |
| `notifications` | Populated | 80 |
| `permissions` | Populated | 23 |
| `plan_limits` | Populated | 12 |
| `rapprochement_lignes` | Populated | 226 |
| `rapprochement_sessions` | Populated | 13 |
| `rate_limits` | Populated | 114 |
| `receipt_control_events` | Populated | 404 |
| `receipts` | Populated | 388 |
| `resource_leads` | Populated | 3 |
| `role_permissions` | Populated | 23 |
| `roles` | Populated | 7 |
| `signup_activation_settings` | Populated | 1 |
| `subscriptions` | Populated | 6 |
| `support_tickets` | Populated | 1 |
| `transaction_review_events` | Populated | 22 |
| `transactions` | Populated | 935 |
| `treasury_accounts` | Populated | 2 |
| `tva_declarations` | Populated | 4 |
| `tva_line_config` | Populated | 99 |
| `upload_logs` | Populated | 151 |
| `user_memberships` | Populated | 59 |
| `user_preferences` | Populated | 6 |
| `users` | Populated | 70 |
| `accounting_periods` | Empty | 0 |
| `avoirs_fournisseurs` | Empty | 0 |
| `custom_requests` | Empty | 0 |
| `devis_templates` | Empty | 0 |
| `document_archives` | Empty | 0 |
| `employee_documents` | Empty | 0 |
| `employee_leave_balance` | Empty | 0 |
| `google_business_connections` | Empty | 0 |
| `google_calendar_deadline_connections` | Empty | 0 |
| `google_drive_connections` | Empty | 0 |
| `inbox_global` | Empty | 0 |
| `leave_types` | Empty | 0 |
| `manza_connections` | Empty | 0 |
| `manza_invoice_links` | Empty | 0 |
| `manza_webhook_events` | Empty | 0 |
| `membership_permissions` | Empty | 0 |
| `ocr_corrections` | Empty | 0 |
| `onboarding_attempts` | Empty | 0 |
| `recurring_invoice_schedules` | Empty | 0 |
| `stock_count_sessions` | Empty | 0 |
| `stock_items` | Empty | 0 |
| `stock_movements` | Empty | 0 |
| `treasury_expected_movements` | Empty | 0 |
| `treasury_transfers` | Empty | 0 |
| `treasury_weekly_budgets` | Empty | 0 |
| `tva_releve_deductions` | Empty | 0 |
| `upgrade_requests` | Empty | 0 |
| `workspace_calendar_events` | Empty | 0 |
| `youcan_connections` | Empty | 0 |
| `youcan_orders` | Empty | 0 |
| `youcan_webhook_receipts` | Empty | 0 |
| `dashboard_tasks` | UNVERIFIED (HTTP 404) | — |
| `document_links` | UNVERIFIED (HTTP 404) | — |
| `documents` | UNVERIFIED (HTTP 404) | — |
| `whatsapp_users` | UNVERIFIED (HTTP 404) | — |
