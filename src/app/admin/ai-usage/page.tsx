import Link from "next/link";
import { adminContext } from "@/lib/admin-data";
import { adminDateRange } from "@/lib/admin-date-range";
import { AdminDateRangeFilter } from "@/components/admin/AdminDateRangeFilter";
import { AI_PRICING_SOURCE, usd } from "@/lib/ai-chat-cost";
import { toolProgressLabel } from "@/lib/chat-progress";

type ModelCall = { id: string; model: string; status: string; usage_status: string; input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number; estimated_cost_usd: number | null; duration_ms: number | null; stop_reason: string | null; pricing: { input: number; output: number; checked_at: string } | null };
type RequestRow = { request_id: string; company_name: string | null; started_at: string; calls: number; cost: number | null; complete: boolean; failed: boolean; running: boolean; model_calls: ModelCall[] };
type CompanyRow = { company_id: string; company_name: string | null; requests: number; calls: number; cost: number | null; complete_requests: number; average_cost: number | null; p95_cost: number | null; failures: number };
type ToolRow = { tool: string; executions: number; failures: number; clarifications: number; average_ms: number; completed_workflows: number };
type Report = { totals: { requests: number; calls: number; cost: number | null; incomplete_requests: number; average_cost: number | null; p95_cost: number | null; failures: number }; companies: CompanyRow[]; tools: ToolRow[]; recent: RequestRow[] };
const number = (value: number) => value.toLocaleString("fr-FR");
const date = (value: string) => new Date(value).toLocaleString("fr-FR", { timeZone: "Africa/Casablanca", dateStyle: "short", timeStyle: "short" });
const cell = "px-3 py-3 text-left align-top";
export default async function AiUsagePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const filters = await searchParams;
  const range = adminDateRange({ ...filters, range: filters.range ?? "month" });
  const company = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(filters.company ?? "") ? filters.company! : null;
  const offset = Math.max(0, Math.min(1_000_000, Math.floor(Number(filters.offset) || 0)));
  // Authorize before every service-role report query, independently of the layout.
  const { admin } = await adminContext();
  const result = await admin.rpc("ai_chat_measurement_report", { p_from: range.from, p_to: range.to, p_company: company, p_offset: offset });
  const report = result.error ? null : result.data as Report | null;
  const pageLink = (next: number) => { const params = new URLSearchParams(); for (const [key, value] of Object.entries(filters)) if (value && key !== "offset") params.set(key, value); params.set("offset", String(next)); return `/admin/ai-usage?${params}`; };
  return <div className="space-y-6">
    <div><h1 className="text-2xl font-bold">Consommation et coût de l’assistant</h1><p className="mt-2 text-sm text-gray-600">Une demande utilisateur peut nécessiter plusieurs appels au modèle. Les coûts incluent chaque appel, avec ses entrées, sorties et tokens de cache.</p></div>
    <form className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4">
      <div><span className="mb-1 block text-xs text-gray-500">Période (UTC)</span><AdminDateRangeFilter range={range} /></div>
      <label className="text-xs">Identifiant entreprise (facultatif)<input className="input mt-1 text-xs" name="company" defaultValue={company ?? ""} placeholder="UUID entreprise" /></label>
      <button className="rounded-lg bg-[#0D1526] px-4 py-2 text-sm text-white" type="submit">Afficher</button>
      <Link className="text-sm underline" href="/admin/ai-usage">Ce mois</Link>
    </form>
    {!report ? <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm">Les mesures ne peuvent pas être chargées. Vérifiez que la migration 136 est appliquée et que la base est disponible. Aucun coût nul ne peut être déduit de cette erreur.</p> : <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
        ["Demandes utilisateur", number(report.totals.requests)], ["Appels au modèle", number(report.totals.calls)],
        ["Coût estimé connu (USD)", usd(report.totals.cost)], ["Coût moyen / demande complète", usd(report.totals.average_cost)],
        ["95 % des demandes complètes coûtent au plus", usd(report.totals.p95_cost)], ["Projection pour 1 000 demandes similaires", usd(report.totals.average_cost == null ? null : report.totals.average_cost * 1000)],
        ["Demandes avec mesure incomplète", number(report.totals.incomplete_requests)], ["Demandes avec échec du modèle", number(report.totals.failures)],
      ].map(([label, value]) => <div key={label} className="rounded-xl border bg-white p-4"><p className="text-xs text-gray-500">{label}</p><p className="mt-2 text-xl font-semibold">{value}</p></div>)}</div>
      {report.totals.incomplete_requests > 0 && <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm">Certaines demandes ont des tokens manquants, un appel encore en cours ou un modèle sans tarif connu. Le total connu peut sous-estimer le coût réel. Moyenne, projection et percentile utilisent uniquement les demandes dont tous les appels ont une mesure complète et un tarif connu.</p>}
      <section className="overflow-x-auto rounded-xl border bg-white p-4"><h2 className="mb-3 font-semibold">Coût par entreprise · {range.label}</h2><table className="w-full text-sm"><thead><tr>{["Entreprise", "Demandes / appels", "Coût connu", "Moyenne complète", "95e percentile", "Mesures complètes"].map(title => <th key={title} className={cell}>{title}</th>)}</tr></thead><tbody>{report.companies.map(row => <tr key={row.company_id} className="border-t"><td className={cell}><Link className="underline" href={`/admin/comptes/${row.company_id}`}>{row.company_name || "Sans nom"}</Link><p className="mt-1 text-xs text-gray-500">{row.company_id}</p></td><td className={cell}>{row.requests} / {row.calls}</td><td className={cell}>{usd(row.cost)}</td><td className={cell}>{usd(row.average_cost)}</td><td className={cell}>{usd(row.p95_cost)}</td><td className={cell}>{row.complete_requests} / {row.requests}</td></tr>)}</tbody></table>{!report.companies.length && <p className="py-4 text-sm text-gray-500">Aucune demande mesurée sur cette période. Les anciennes conversations ne sont pas reconstituées.</p>}</section>
      <section className="rounded-xl border bg-white p-4"><h2 className="mb-3 font-semibold">Détail des demandes</h2><p className="mb-4 text-xs text-gray-500">Dates affichées à Casablanca. Ouvrez une demande pour voir chaque appel facturable. Les montants « incomplets » sont des estimations partielles.</p>
        {report.recent.map(row => <details key={row.request_id} className="border-t py-3"><summary className="cursor-pointer text-sm">{date(row.started_at)} · {row.company_name || "Sans nom"} · {row.calls} appel(s) · <strong>{usd(row.cost)}</strong> · {row.complete ? "Mesure complète" : row.running ? "En cours / interrompue" : "Mesure incomplète"}</summary><p className="mt-2 break-all text-xs text-gray-500">Demande : {row.request_id}</p><div className="overflow-x-auto"><table className="mt-2 w-full text-xs"><thead><tr>{["Modèle / statut", "Entrée", "Sortie", "Cache lu / écrit", "Durée", "Coût estimé", "Tarif USD / million"].map(title => <th key={title} className={cell}>{title}</th>)}</tr></thead><tbody>{row.model_calls.map(call => <tr key={call.id} className="border-t"><td className={cell}>{call.model}<p className="mt-1 text-gray-500">{call.status} · {call.usage_status} · {call.stop_reason}</p></td><td className={cell}>{number(call.input_tokens)}</td><td className={cell}>{number(call.output_tokens)}</td><td className={cell}>{number(call.cache_read_input_tokens)} / {number(call.cache_creation_input_tokens)}</td><td className={cell}>{call.duration_ms == null ? "—" : `${(call.duration_ms / 1000).toFixed(2)} s`}</td><td className={cell}>{usd(call.estimated_cost_usd)}</td><td className={cell}>{call.pricing ? `${call.pricing.input} entrée / ${call.pricing.output} sortie (${call.pricing.checked_at})` : "Tarif inconnu"}</td></tr>)}</tbody></table></div></details>)}
        <nav aria-label="Pages des demandes" className="mt-4 flex gap-4 text-sm">{offset > 0 && <Link className="underline" href={pageLink(Math.max(0, offset - 30))}>Précédentes</Link>}{offset + report.recent.length < report.totals.requests && <Link className="underline" href={pageLink(offset + 30)}>Suivantes</Link>}</nav>
      </section>
      <section className="overflow-x-auto rounded-xl border bg-white p-4"><h2 className="mb-3 font-semibold">Actions et points de blocage</h2><table className="w-full text-sm"><thead><tr>{["Action", "Exécutions", "Échecs", "Précisions nécessaires", "Durée moyenne", "Actions confirmées"].map(title => <th key={title} className={cell}>{title}</th>)}</tr></thead><tbody>{report.tools.map(row => <tr className="border-t" key={row.tool}><td className={cell}>{toolProgressLabel(row.tool).replace(/…$/, "")}</td><td className={cell}>{row.executions}</td><td className={cell}>{row.failures}</td><td className={cell}>{row.clarifications}</td><td className={cell}>{(row.average_ms / 1000).toFixed(2)} s</td><td className={cell}>{row.completed_workflows}</td></tr>)}</tbody></table><p className="mt-3 text-xs text-gray-500">Les confirmations reflètent le statut actuel des actions préparées sur la période, y compris une confirmation ultérieure par bouton.</p></section>
    </>}
    <p className="text-xs leading-6 text-gray-500">Estimations en USD aux tarifs standard de l’API directe, hors taxes, remises contractuelles et autres services. À rapprocher de la facture Anthropic. La projection dépend du même mélange de demandes. <a className="underline" href={AI_PRICING_SOURCE} target="_blank" rel="noreferrer">Tarifs Anthropic</a>. Aucun texte de conversation ni contenu financier supplémentaire n’est enregistré pour ces mesures.</p>
  </div>;
}
