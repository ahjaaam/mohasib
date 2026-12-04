# Financial periods and comparisons in business chat

Implemented locally on 3 November 2026. `get_financial_summary` supports:

- `month`: current month through today in Africa/Casablanca.
- `year`: current calendar year through today.
- `all`: all recorded activity through today.
- `custom`, with inclusive `date_from` and `date_to` in YYYY-MM-DD format.
- Optional `comparison: { date_from, date_to }` for a separate, explicit reference period.

The assistant receives the current Casablanca date. It translates named months, weeks, quarters and relative periods into calendar boundaries, and asks for clarification when the year or intended interval is ambiguous in context. Natural-language interpretation is model-driven; the backend strictly validates the resulting dates. Invalid dates, missing custom boundaries, reversed ranges, conflicting presets and entirely future periods never silently fall back to this month.

Example prompts:

- « Combien ai-je encaissé en septembre 2026 ? »
- « Compare mes encaissements de septembre 2026 à août 2026, en DH et en pourcentage. »
- « Quelles sont mes sorties du 15 août au 15 septembre 2026 inclus ? »
- « Compare le troisième trimestre 2026 au troisième trimestre 2025. »
- « Compare le mois en cours au mois dernier. Précise si les périodes sont complètes. »

The backend reads every page of scoped transaction and finalized invoice/credit-note records for each interval, calculating currency amounts in integer centimes. Recorded incoming movements use transactions of type `income`; outgoing movements use the magnitude of `expense` transactions. Confirmed customer invoice receipts are now a separate metric, dated by payment date. The two overlapping measures are never added together; see [financial definitions](assistant-financial-definitions.md). Invoice VAT uses issue dates and deducts finalized customer credit-note VAT; draft documents are excluded. Existing permission, account and dossier checks apply to both intervals. A query failure never becomes a zero total or zero comparison.

The response preserves the existing primary metrics and adds `comparaison.periode_reference` and `comparaison.ecarts` when requested. Delta is primary minus reference. Percentage is delta divided by a strictly positive reference, times 100, rounded to two decimal places. Zero and negative reference values return a null percentage and an explicit reason; the MAD delta remains available. No daily normalization is performed when periods have different lengths.

`du` and `au` preserve the requested boundaries. `donnees_jusqu_au` caps actual data at today and `periode_incomplete` flags a requested interval extending into the future. Actual financial activity is not projected. Current receivables remain a separate current snapshot; they are never reported as the historical balance of either comparison period.

Verification covers calendar/leap-day validation, inclusive boundaries, future clipping, exact September/August deltas, safe percentage handling, credit-note VAT, more than 500 records, ownership/dossier isolation and failure of the comparison query. Model interpretation is not benchmarked by these deterministic tests. No database migration is required.
