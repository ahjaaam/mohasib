# Signup onboarding

The public signup is one shared three-step journey: identity and credentials, package, then business details. Credentials stay in React memory until the final Supabase signup request. They are never included in progress requests, browser storage, the admin view, or notifications.

Free invoicing asks only for a company name on the business step. Essentiel asks about everyday invoicing, purchases and deadlines. Business and Sur mesure also offer banking, email collection and export needs. Existing pricing links preselect the package without skipping the introduction. Invited collaborators use a single identity screen.

## Progress and incomplete signups

Apply `supabase/migrations/137_onboarding_progress.sql` before deploying this feature. The public `/api/onboarding/progress` endpoint requires same-origin requests, rate limits writes, validates a strict allowlist, and hashes the per-attempt secret. The attempt ID and random secret are stored in sessionStorage to survive OAuth redirects; no contact details or passwords are stored there. Database RLS and revoked grants prevent direct anonymous reads and writes. Only the server's service role can use the progress RPCs.

Autosave begins when a valid email has been entered, debounces edits by 800 ms, and sends a best-effort final update on page hide. Before that point the visitor cannot be identified. An interruption means **30 minutes since the last saved activity**, not an exact detection of a closed browser. Completed attempts are immutable and older revisions cannot overwrite newer ones. An auth trigger records completion and final allowlisted profile fields in the account-creation/profile-completion transaction, using `onboarding_attempt_id`, even if the browser’s final save is lost. The notification job also reconciles older matching accounts before claiming work.

`/admin/onboarding` shows saved details, selected package, last screen and timestamp, current/completed/interrupted state, and notification time. Only authorized admins can access it.

The existing `/api/cron/notifications` job processes up to 50 interrupted attempts daily at **07:30 UTC** (see `vercel.json`). Configure `CRON_SECRET`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and `FOUNDER_NOTIFICATION_EMAIL` (or the first `ADMIN_EMAILS` address). Emails include the last screen and time, contact details, package/billing, and business details already entered. No email is sent for an active or completed attempt. A notification claim prevents overlapping runs; provider idempotency protects retries, and each attempt is notified once. Failures remain retryable. A visitor who returns later may complete an attempt that was previously reported as interrupted; the admin view shows its current state.

This reuses the daily schedule; it does not promise an email exactly 30 minutes after exit. The dashboard updates from persisted progress whenever loaded. No follow-up email is sent to the visitor automatically.

## Verification

Browser tests intercept signup and progress writes: no real accounts or notification emails are created. Route and notification tests cover request validation, secret hashing, status handling and delivery behavior. Database functions additionally enforce monotonic revisions, token ownership and immutable completion; exercise those against a migrated staging database before production rollout.
