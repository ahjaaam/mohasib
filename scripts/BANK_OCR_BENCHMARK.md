# Compare Mistral, Haiku and Sonnet on bank PDFs

This local runner submits the same four-page PDF groups to each selected provider.
It never writes transactions to Mohasib. Results stay under ignored `output/ocr-benchmark/`.
Run from the repository root with Node 24. No additional packages are required.

## Setup

Add `MISTRAL_API_KEY` to `.env.local`. The runner also requires `ANTHROPIC_API_KEY`.
Shell environment variables take precedence. Keys are never written to reports.
Do not put keys in command arguments or commit them.

Check the files and configuration first; this command makes no network calls:

```sh
node scripts/benchmark-bank-ocr.mjs "/absolute/path/statement.pdf"
```

Run all three providers (incurs API charges):

```sh
node scripts/benchmark-bank-ocr.mjs --run "/absolute/path/statement.pdf"
```

Multiple PDF paths are supported. To test only one provider:

```sh
node scripts/benchmark-bank-ocr.mjs --run --providers mistral "/absolute/path/statement.pdf"
```

Use `--chunk-pages 1` for a smaller initial experiment (default 4, matching production chunk size).
Use `--out /absolute/path/new-directory` to set an output directory; it must not already exist.
Each run is independent and billed again. There are no automatic retries or automatic splitting
after truncation; failures and unknown costs remain visible. API calls run sequentially.

## What is recorded

- `manifest.json`: file hashes, model IDs, shared prompt/schema, rates and scope.
- `calls.json`: each API call, reported usage, duration, status and estimated cost.
- `*.raw.json`: raw responses, including Mistral OCR text/tables for visual comparison.
- `*.extracted.json`: structured extraction for each successful page group.
- `*.transactions.json`: combined rows, preserving legitimate duplicates.
- `summary.json` and `report.md`: per-document/provider results, totals, suspicious-row count
  (JSON), and opening/closing balance difference when those balances are returned.

Reports contain sensitive bank data. Keep them local. Default directories are ignored by Git;
custom output paths must also be kept outside version control.

## Fair comparison and manual review

This is an **extraction-only** experiment, not a reproduction of the entire production import.
All providers receive the same extraction instructions and page groups. Mistral uses JSON schema
annotations; Claude receives the same field requirements in a prompt. Classification,
categorization, production normalization and retries are excluded. All three use a PDF input,
including Haiku (production currently uses Haiku for text bank imports).

Pricing checked November 3, 2026: Mistral OCR 4.1 **annotated** pages $0.005/page;
Haiku 4.5 $1/$5 per million input/output tokens; Sonnet 4.6 $3/$15.
The Mistral annotation rate is the full $5/1,000 pages, not $4 + $5.
See https://docs.mistral.ai/models/ocr-4-1 and
https://platform.claude.com/docs/en/about-claude/pricing.
Costs are estimates from reported usage, excluding taxes or negotiated rates. No prompt caching
is requested; unexpected cached usage is marked unknown. Transport/API failures may still incur
charges. Check provider billing before treating a run total as final.

Start with one short statement. Then include digital PDFs, scans, dense tables, multiline
French/Arabic descriptions and different Moroccan banks. For each result, review the source PDF:

1. Count expected rows and record missing, extra or duplicated rows.
2. Check exact dates, debit/credit placement, amounts and references.
3. Check description fidelity, including wrapped descriptions and Arabic.
4. Check opening balance + credits - debits = closing balance where available.
5. Record corrections required and total cost per usable statement.

Matching totals, valid JSON and agreement between providers do not prove extraction accuracy.
The runner does not declare any provider a winner or treat Sonnet as ground truth.
Review balance labels manually, especially for partial or out-of-order statements.

## Local checks

```sh
node --test scripts/benchmark-bank-ocr.test.mjs
```
