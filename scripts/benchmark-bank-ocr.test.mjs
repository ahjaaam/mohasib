import test from "node:test";
import assert from "node:assert/strict";
import { estimateCost, parseExtraction, summarizeTransactions } from "./benchmark-bank-ocr.mjs";

test("costs use provider-reported usage and unknown usage is never free", () => {
  assert.equal(estimateCost("sonnet", { input_tokens: 30000, output_tokens: 10000 }), 0.24);
  assert.equal(estimateCost("haiku", { input_tokens: 30000, output_tokens: 10000 }), 0.08);
  assert.equal(estimateCost("mistral", { pages_processed: 10 }), 0.05);
  assert.equal(estimateCost("mistral", {}), null);
  assert.equal(estimateCost("sonnet", undefined), null);
  assert.equal(estimateCost("haiku", { input_tokens: 100, output_tokens: 100, cache_creation_input_tokens: 100 }), null);
});

test("preserves repeated transactions and rejects malformed monetary values", () => {
  const row = { date: "01/10/2026", description: "FRAIS", reference: null, debit: 1.23, credit: null, balance: null };
  const result = parseExtraction(`\`\`\`json\n${JSON.stringify({ transactions: [row, row] })}\n\`\`\``);
  assert.equal(result.transactions.length, 2);
  assert.deepEqual(summarizeTransactions(result.transactions), { count: 2, debit: 2.46, credit: 0, suspiciousRows: 0 });
  assert.throws(() => parseExtraction({ transactions: [{ ...row, debit: "1,23" }] }), /debit/);
  assert.throws(() => parseExtraction({ transactions: [null] }), /date\/description/);
  assert.throws(() => parseExtraction({}), /Missing transactions/);
});

test("flags ambiguous debit/credit placement without silently correcting it", () => {
  const base = { date: "01/10/2026", description: "TEST", balance: null };
  const result = summarizeTransactions([
    { ...base, debit: 10, credit: 20 },
    { ...base, debit: null, credit: null },
    { ...base, date: "unknown", debit: 10, credit: null },
    { ...base, debit: -10, credit: null },
  ]);
  assert.equal(result.suspiciousRows, 4);
});
