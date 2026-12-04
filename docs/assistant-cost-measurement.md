# Assistant usage and cost measurement

## Activation and access

Apply `supabase/migrations/136_ai_chat_measurements.sql` through the normal database migration process before deploying this feature. It creates two service-role-only tables and an aggregation RPC. The expected schema version is 136. No remote migration is applied by the code change itself.

The founder dashboard is **Admin → Coûts assistant** (`/admin/ai-usage`). It independently requires `adminContext()` before querying the service-role report, as well as the normal admin layout protection. Company filters, date ranges, and paginated recent requests are available. Filters use UTC; timestamps are displayed in Africa/Casablanca. Default reporting period is the current UTC month.

## What is measured

Each execution of the chat HTTP endpoint gets a fresh server-generated request ID. Each model iteration gets its own call row with company, actor, conversation and dossier references, model ID, provider message ID, timestamps, stop reason and token usage. A multi-step user request is therefore one request with several individually priced calls. A repeated HTTP request is another real execution and is counted separately even when its business action is deduplicated.

Usage comes from provider `message_start`, cumulative `message_delta`, and final-message counters. Final counters overwrite streaming counters; they are never added twice. Input includes the model's billed context (system prompt, conversation and tools). `max_tokens` is never used to estimate consumed output.

Token categories are priced separately: uncached input, output, cache reads, 5-minute cache writes and 1-hour cache writes when reported. Cache creation totals include both write lifetimes; the 1-hour portion is subtracted before applying the 5-minute rate. Default cache lifetime is 5 minutes. The current chat does not request extended-lifetime caching.

Only the verified Sonnet 4.6 model family is priced automatically initially. The registry in `src/lib/ai-chat-cost.ts` records standard/global direct Anthropic USD rates from https://platform.claude.com/docs/en/about-claude/pricing, checked 2026-11-03: $3 input, $15 output, $0.30 cache read, $3.75 5m write and $6 1h write per million tokens. Each call stores its rate snapshot and estimate; changing the registry does not rewrite historical estimates. Unknown models stay unpriced until explicitly added. No currency-conversion assumption is made.

Tool events store the tool name, duration, completed/needs-input/failed state, and optional workflow action ID. The report looks up the action's current stored status to distinguish a prepared workflow from one later confirmed by button. Completed workflow counts use distinct action IDs. This measures completion of prepared workflows, not all button attempts or their individual failure reasons.

## Interpreting the dashboard

- The known total sums available cost estimates, including partial estimates. It can be lower than the provider's actual charge.
- A request is cost-complete only when every recorded model call has complete usage and a known tariff. A truncated model answer can still have complete billing measurements.
- Average cost, 95th percentile and the 1,000-request projection use cost-complete requests only. The incomplete-request count remains visible. The projection assumes a similar workload, not a guaranteed future bill.
- No usage payload means unavailable cost, not free usage. Partial streamed usage survives provider failure. A process terminated before finalization leaves a visible running/incomplete row.
- All aggregate statistics run inside SQL, avoiding Supabase's REST row cap. Recent requests are paginated independently.
- Historical conversations cannot be backfilled accurately from text. Collection starts after activation.

This is an estimate of model-token charges at published standard rates, not a billing ledger. It excludes taxes, negotiated rates, unrelated services and any provider-side work whose usage was never returned. Compare totals with the Anthropic bill before setting final plan allowances.

## Failure behavior and privacy

Measurement writes are best effort and awaited in the existing request; they never rerun a tool or block successful business results when storage returns an error. One generic server error is logged per affected request. Missing measurement rows cannot be reconstructed reliably, so investigate those logs before relying on report coverage. Database/report errors display an unavailable state rather than zero spend.

These tables contain no prompts, tool arguments, financial amounts, email recipients, message bodies or raw provider error text. Browser and authenticated database roles have no direct access. Company deletion cascades the metrics; deleted conversation/dossier/user references become null. This feature does not change quotas or customer-visible allowances.

Automated tests cover streaming usage, cumulative counters, cache prices, unknown models, partial/missing measurements, multiple calls per request, tool metadata privacy, failure isolation, admin authorization, incomplete projections and report unavailability. The SQL migration still needs validation against the target database during the normal migration process.
