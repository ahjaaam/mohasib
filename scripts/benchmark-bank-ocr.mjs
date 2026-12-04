import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { PDFDocument } from "pdf-lib";
import Anthropic from "@anthropic-ai/sdk";
import nextEnv from "@next/env";

export const MODELS = {
  mistral: { id: "mistral-ocr-4-1", perPage: 0.005, key: "MISTRAL_API_KEY" },
  haiku: { id: "claude-haiku-4-5-20251001", input: 1, output: 5, key: "ANTHROPIC_API_KEY" },
  sonnet: { id: "claude-sonnet-4-6", input: 3, output: 15, key: "ANTHROPIC_API_KEY" },
};

export const PROMPT = `Extract EVERY transaction from this Moroccan bank statement page group.
Return ONLY JSON with period (string or null), opening_balance (number or null),
closing_balance (number or null), and transactions (array).
Each transaction has date (DD/MM/YYYY), description (exact source text, including Arabic),
reference (string or null), debit (number or null), credit (number or null), balance (number or null).
Debit is money OUT; credit is money IN. Amounts are positive numbers.
Convert French amounts such as 1 500,00 and 1.500,00 to 1500.00.
Do not invent missing values. Do not count opening balances, carried-forward balances,
closing balances or summary totals as transactions. Preserve repeated legitimate rows.
Join multiline descriptions. Preserve page and row order. Do not categorize transactions.
Only set opening_balance and closing_balance if explicitly printed as statement boundary balances,
not intermediate page carry-forward balances. Use null if absent.`;

const nullableNumber = { type: ["number", "null"] };
const nullableString = { type: ["string", "null"] };
export const SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    period: nullableString, opening_balance: nullableNumber, closing_balance: nullableNumber,
    transactions: {
      type: "array", items: {
        type: "object", additionalProperties: false,
        properties: { date: { type: "string" }, description: { type: "string" },
          reference: nullableString, debit: nullableNumber, credit: nullableNumber, balance: nullableNumber },
        required: ["date", "description", "reference", "debit", "credit", "balance"],
      },
    },
  },
  required: ["period", "opening_balance", "closing_balance", "transactions"],
};

export function parseExtraction(value) {
  const parsed = typeof value === "string"
    ? JSON.parse(value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")) : value;
  if (!parsed || !Array.isArray(parsed.transactions)) throw new Error("Missing transactions array");
  for (const [i, tx] of parsed.transactions.entries()) {
    if (!tx || typeof tx.date !== "string" || typeof tx.description !== "string") {
      throw new Error(`Invalid transaction ${i + 1}: date/description`);
    }
    for (const key of ["debit", "credit", "balance"]) {
      if (tx[key] !== null && (typeof tx[key] !== "number" || !Number.isFinite(tx[key]))) {
        throw new Error(`Invalid transaction ${i + 1}: ${key}`);
      }
    }
  }
  return parsed;
}

export function estimateCost(provider, usage) {
  const rate = MODELS[provider];
  if (rate.perPage) return Number.isInteger(usage?.pages_processed) ? usage.pages_processed * rate.perPage : null;
  if (!Number.isFinite(usage?.input_tokens) || !Number.isFinite(usage?.output_tokens)) return null;
  // No caching is requested. Do not silently undercount unexpected cache billing.
  if (usage.cache_creation_input_tokens || usage.cache_read_input_tokens) return null;
  return (usage.input_tokens * rate.input + usage.output_tokens * rate.output) / 1e6;
}

export function summarizeTransactions(transactions) {
  const cents = n => Math.round((n ?? 0) * 100);
  return {
    count: transactions.length,
    debit: transactions.reduce((sum, tx) => sum + cents(tx.debit), 0) / 100,
    credit: transactions.reduce((sum, tx) => sum + cents(tx.credit), 0) / 100,
    suspiciousRows: transactions.filter(tx =>
      !/^\d{2}\/\d{2}\/\d{4}$/.test(tx.date)
      || (tx.debit === null && tx.credit === null)
      || (tx.debit !== null && tx.credit !== null)
      || (tx.debit ?? 0) < 0 || (tx.credit ?? 0) < 0).length,
  };
}

async function callProvider(provider, bytes) {
  const model = MODELS[provider].id;
  if (provider === "mistral") {
    const response = await fetch("https://api.mistral.ai/v1/ocr", {
      method: "POST", signal: AbortSignal.timeout(240_000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.MISTRAL_API_KEY}` },
      body: JSON.stringify({ model,
        document: { type: "document_url", document_url: `data:application/pdf;base64,${Buffer.from(bytes).toString("base64")}` },
        include_image_base64: false, table_format: "html",
        document_annotation_prompt: PROMPT,
        document_annotation_format: { type: "json_schema", json_schema: { name: "bank_statement", strict: true, schema: SCHEMA } },
      }),
    });
    // Avoid printing provider error bodies, which may echo document data.
    if (!response.ok) throw new Error(`Mistral HTTP ${response.status}; request ${response.headers.get("x-request-id") ?? "unknown"}`);
    const raw = await response.json();
    return { raw, usage: raw.usage_info, text: raw.document_annotation, truncated: false };
  }
  const client = new Anthropic({ maxRetries: 0, timeout: 240_000 });
  const stream = client.messages.stream({ model, max_tokens: 16000, temperature: 0,
    messages: [{ role: "user", content: [
      { type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(bytes).toString("base64") } },
      { type: "text", text: PROMPT },
    ] }],
  });
  const raw = await stream.finalMessage();
  return { raw, usage: raw.usage,
    text: raw.content.filter(block => block.type === "text").map(block => block.text).join(""),
    truncated: raw.stop_reason === "max_tokens" };
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    run: { type: "boolean", default: false }, help: { type: "boolean", default: false },
    providers: { type: "string", default: "mistral,haiku,sonnet" },
    "chunk-pages": { type: "string", default: "4" }, out: { type: "string" },
  } });
  if (values.help || !positionals.length) {
    console.log("Usage: node scripts/benchmark-bank-ocr.mjs [--run] [--providers mistral,haiku,sonnet] [--chunk-pages 4] [--out DIR] FILE.pdf ...\nDefault: dry run, no API calls. --run submits PDFs to selected providers and incurs charges.");
    return;
  }
  const providers = values.providers.split(",");
  if (providers.some(p => !Object.hasOwn(MODELS, p)) || new Set(providers).size !== providers.length) throw new Error("Invalid or duplicate providers");
  const chunkPages = Number(values["chunk-pages"]);
  if (!Number.isInteger(chunkPages) || chunkPages < 1 || chunkPages > 4) throw new Error("chunk-pages must be 1-4");
  nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
  const documents = [];
  for (const file of positionals) {
    if (!file.toLowerCase().endsWith(".pdf")) throw new Error("Only PDF files are supported");
    const bytes = await readFile(resolve(file));
    const pdf = await PDFDocument.load(bytes);
    documents.push({ file: basename(file), bytes, pdf, pages: pdf.getPageCount(), sha256: createHash("sha256").update(bytes).digest("hex") });
  }
  console.table(documents.map(d => ({ file: d.file, pages: d.pages, callsPerProvider: Math.ceil(d.pages / chunkPages) })));
  for (const provider of providers) console.log(`${provider}: ${MODELS[provider].id}; ${process.env[MODELS[provider].key] ? "key configured" : "KEY MISSING"}`);
  if (!values.run) { console.log("Dry run complete. No PDFs submitted and no API charges."); return; }
  for (const provider of providers) if (!process.env[MODELS[provider].key]) throw new Error(`Set ${MODELS[provider].key} in .env.local before running`);
  const out = resolve(values.out ?? join("output", "ocr-benchmark", new Date().toISOString().replaceAll(":", "-")));
  // Fresh directory prevents accidental overwriting of a previous paid run.
  await mkdir(resolve(out, ".."), { recursive: true });
  await mkdir(out, { mode: 0o700 });
  const calls = [];
  const summaries = [];
  const save = async (name, value) => writeFile(join(out, name), JSON.stringify(value, null, 2), { mode: 0o600 });
  await save("manifest.json", { startedAt: new Date().toISOString(), chunkPages, providers, models: MODELS,
    pricingChecked: "2026-11-03", pricingSources: ["https://docs.mistral.ai/models/ocr-4-1", "https://platform.claude.com/docs/en/about-claude/pricing"],
    prompt: PROMPT, schema: SCHEMA, documents: documents.map(({ file, pages, sha256 }) => ({ file, pages, sha256 })),
    scope: "Extraction only; excludes categorization, document classification, retries and production normalization. No automatic retries. Costs are list-price estimates, not invoice amounts.",
  });
  for (const [docIndex, doc] of documents.entries()) {
    const chunks = [];
    for (let start = 0; start < doc.pages; start += chunkPages) {
      const end = Math.min(start + chunkPages, doc.pages);
      const chunk = await PDFDocument.create();
      for (const page of await chunk.copyPages(doc.pdf, Array.from({ length: end - start }, (_, i) => start + i))) chunk.addPage(page);
      chunks.push({ bytes: await chunk.save(), start: start + 1, end });
    }
    for (const provider of providers) {
      const transactions = [];
      const documentCalls = [];
      const extractions = [];
      for (const chunk of chunks) {
        const id = `${docIndex + 1}-${provider}-${chunk.start}-${chunk.end}`;
        const call = { id, file: doc.file, sha256: doc.sha256, provider, model: MODELS[provider].id,
          startPage: chunk.start, endPage: chunk.end, status: "error", estimatedCostUsd: null };
        console.log(`${id}: processing`);
        const started = performance.now();
        try {
          const result = await callProvider(provider, chunk.bytes);
          call.durationMs = Math.round(performance.now() - started);
          call.usage = result.usage;
          call.estimatedCostUsd = estimateCost(provider, result.usage);
          await save(`${id}.raw.json`, result.raw);
          if (result.truncated) throw new Error("Output truncated; extraction is incomplete");
          const extraction = parseExtraction(result.text);
          if (provider === "mistral" && result.usage?.pages_processed !== chunk.end - chunk.start + 1) throw new Error("Reported page count differs from submitted chunk");
          await save(`${id}.extracted.json`, extraction);
          extractions.push(extraction);
          transactions.push(...extraction.transactions);
          call.status = "ok";
          Object.assign(call, summarizeTransactions(extraction.transactions));
        } catch (error) {
          // SDK error messages can include upstream response bodies. Keep console/report metadata only.
          call.error = error instanceof Anthropic.APIError ? `Anthropic HTTP ${error.status ?? "unknown"}` : error.message;
          call.durationMs ??= Math.round(performance.now() - started);
        }
        documentCalls.push(call); calls.push(call);
        await save("calls.json", calls);
        console.log(`${id}: ${call.status}; ${call.estimatedCostUsd === null ? "cost unknown" : `$${call.estimatedCostUsd.toFixed(6)}`}`);
      }
      const complete = documentCalls.every(c => c.status === "ok");
      const opening = extractions[0]?.opening_balance;
      const closing = extractions.at(-1)?.closing_balance;
      const totals = summarizeTransactions(transactions);
      const summary = { file: doc.file, sha256: doc.sha256, provider, complete, ...totals,
        estimatedCostUsd: documentCalls.every(c => c.estimatedCostUsd !== null) ? documentCalls.reduce((sum, c) => sum + c.estimatedCostUsd, 0) : null,
        knownCostUsd: documentCalls.reduce((sum, c) => sum + (c.estimatedCostUsd ?? 0), 0),
        durationMs: documentCalls.reduce((sum, c) => sum + c.durationMs, 0),
        balanceDifference: complete && Number.isFinite(opening) && Number.isFinite(closing)
          ? Math.round((opening + totals.credit - totals.debit - closing) * 100) / 100 : null,
        accuracy: "Requires manual comparison against the source PDF; agreement and reconciliation do not prove accuracy",
      };
      summaries.push(summary);
      await save(`${docIndex + 1}-${provider}.transactions.json`, transactions);
      await save("summary.json", summaries);
      const rows = summaries.map(s => `| ${s.file.replaceAll("|", "\\|")} | ${s.provider} | ${s.complete ? "Complete" : "INCOMPLETE"} | ${s.count} | ${s.debit} | ${s.credit} | ${s.estimatedCostUsd === null ? "Unknown" : s.estimatedCostUsd.toFixed(6)} | ${(s.durationMs / 1000).toFixed(1)} | ${s.balanceDifference ?? "Not available"} |`);
      await writeFile(join(out, "report.md"), `# Bank statement extraction comparison\n\nCosts are USD estimates from reported usage. No automatic retries. Extraction only, without categorization or classification.\n\n| File | Provider | Status | Rows | Debit | Credit | Cost USD | Seconds | Balance difference |\n|---|---|---|---:|---:|---:|---:|---:|---:|\n${rows.join("\n")}\n\nAccuracy has not been scored. Review each transaction against the PDF; matching totals alone do not prove correctness. Incomplete results must not be compared as successful extractions. Unknown costs can still represent billed requests. Raw responses and per-call usage are saved alongside this report.\n`, { mode: 0o600 });
    }
  }
  console.log(`Results: ${out}`);
  if (calls.some(c => c.status !== "ok")) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
