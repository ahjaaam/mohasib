import { currencyMinorDigits, minorUnitsNumber, toCentimes, toMinorUnits } from "@/lib/finance/money";
import { addFinancialDays, financialWeek } from "@/lib/finance/period";
import { notFound, redirect } from "next/navigation";
import { getCustomerReceivables } from "@/lib/customer-receivables.server";
import { receivablesToday, type CustomerReceivables } from "@/lib/customer-receivables";
import { isRouteAvailableForPlan } from "@/lib/plan-features";
import { can } from "@/lib/rbac";
import { ROUTES } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import { resolveTeamContext } from "@/lib/team";
import SalesOverview, { type SalesBalances, type SummaryMetric } from "./SalesOverview";

export const metadata = { title: "Aperçu des ventes | Mohasib" };

type SalesDocument = {
  invoice_type: "facture" | "devis" | null;
  recurring_source_invoice_id: string | null;
  devis_status: string | null;
  devis_expiry_date: string | null;
  total: number | string;
  currency: string | null;
};

function metric(label: string, documents: SalesDocument[], alert = false): SummaryMetric {
  const totals: Record<string, bigint> = {};
  for (const document of documents) {
    const currency = (document.currency ?? "MAD").toUpperCase();
    totals[currency] = (totals[currency] ?? BigInt(0)) + toMinorUnits(document.total, currencyMinorDigits(currency));
  }
  return {
    label,
    count: documents.length,
    amounts: Object.entries(totals).sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, cents]) => ({ currency, value: minorUnitsNumber(cents, currencyMinorDigits(currency)) })),
    alert,
  };
}

async function loadDocuments(db: Awaited<ReturnType<typeof createClient>>, ownerId: string) {
  const documents: SalesDocument[] = [];
  const batchSize = 500;
  for (let offset = 0; ; offset += batchSize) {
    const { data, error } = await db.from("invoices")
      .select("invoice_type,recurring_source_invoice_id,devis_status,devis_expiry_date,total,currency")
      .eq("user_id", ownerId).is("dossier_id", null)
      .or("invoice_type.eq.devis,and(status.eq.draft,or(invoice_type.eq.facture,invoice_type.is.null))")
      .order("id").range(offset, offset + batchSize - 1).returns<SalesDocument[]>();
    if (error) {
      console.error("[ventes] Could not load sales documents", error.code);
      return null;
    }
    documents.push(...data);
    if (data.length < batchSize) return documents;
  }
}

const monthFormat = new Intl.DateTimeFormat("fr-MA", { month: "short", timeZone: "UTC" });

function summarizeBalances({ invoices, as_of }: CustomerReceivables): SalesBalances {
  const today = new Date(`${as_of}T00:00:00Z`);
  const thisWeekEnd = financialWeek(as_of).until;
  const nextWeekEnd = addFinancialDays(thisWeekEnd, 7);
  const months = [-2, -1, 0, 1, 2].map(offset => {
    const month = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + offset, 1));
    return { key: month.toISOString().slice(0, 7), label: monthFormat.format(month), due: 0, overdue: 0 };
  });
  const older = { label: "Avant", due: 0, overdue: 0 };
  const future = { label: "Après", due: 0, overdue: 0 };
  const undated = { label: "Sans date", due: 0, overdue: 0 };
  const customers = new Map<string, SalesBalances["customers"][number]>();
  const paidInvoices: SalesBalances["paidInvoices"] = [];
  let thisWeek = 0;
  let nextWeek = 0;
  let received = 0;

  for (const invoice of invoices) {
    if (invoice.received > 0) {
      received += Number(toCentimes(invoice.received));
      paidInvoices.push({
        id: invoice.id,
        number: invoice.invoice_number,
        customer: invoice.clients?.name ?? "Client non renseigné",
        total: invoice.total,
        received: invoice.received,
        remaining: invoice.remaining,
        lastPaymentDate: invoice.last_payment_date,
      });
    }
    if (invoice.remaining <= 0) continue;
    const cents = Number(toCentimes(invoice.remaining));
    const id = invoice.client_id ?? "unassigned";
    const customer = customers.get(id) ?? {
      id, name: invoice.clients?.name ?? "Client non renseigné", due: 0, overdue: 0,
    };
    customer.due += cents;
    if (invoice.overdue) customer.overdue += cents;
    customers.set(id, customer);

    const dueDate = invoice.due_date;
    const monthKey = dueDate?.slice(0, 7);
    const period = monthKey
      ? months.find(month => month.key === monthKey) ?? (monthKey < months[0].key ? older : future)
      : undated;
    period[invoice.overdue ? "overdue" : "due"] += cents;
    if (!dueDate || dueDate < as_of) continue;
    if (dueDate < thisWeekEnd) thisWeek += cents;
    else if (dueDate < nextWeekEnd) nextWeek += cents;
  }

  return {
    thisWeek: thisWeek / 100,
    nextWeek: nextWeek / 100,
    received: received / 100,
    paidInvoices: paidInvoices.sort((a, b) => (b.lastPaymentDate ?? "").localeCompare(a.lastPaymentDate ?? "")
      || a.number.localeCompare(b.number) || a.id.localeCompare(b.id)),
    periods: [older, ...months, future, ...(undated.due ? [undated] : [])]
      .map(({ label, due, overdue }) => ({ label, due: due / 100, overdue: overdue / 100 })),
    customers: [...customers.values()].sort((a, b) => b.due - a.due || a.name.localeCompare(b.name))
      .slice(0, 6).map(customer => ({ ...customer, due: customer.due / 100, overdue: customer.overdue / 100 })),
  };
}

export default async function SalesOverviewPage() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect(ROUTES.CONNEXION);

  const team = await resolveTeamContext(user.id);
  if (!team || !isRouteAvailableForPlan(team.plan, ROUTES.VENTES)) notFound();
  const context = { userId: user.id, companyId: team.companyId, scope: "business" as const };
  if (!(await can(context, "invoice", "read"))) notFound();

  const [documents, receivables, canCreate] = await Promise.all([
    loadDocuments(db, team.ownerId),
    getCustomerReceivables(),
    can(context, "invoice", "create"),
  ]);
  const today = receivablesToday();
  const drafts = documents?.filter(document => document.invoice_type !== "devis");
  const quotes = documents?.filter(document => document.invoice_type === "devis");
  const quoteStatus = (quote: SalesDocument) => {
    const status = quote.devis_status ?? "brouillon";
    return status === "envoyé" && quote.devis_expiry_date && quote.devis_expiry_date < today
      ? "expiré" : status;
  };
  const balances = "invoices" in receivables ? receivables : null;

  return (
    <SalesOverview
      invoiceMetrics={[
        drafts ? metric("Brouillons", drafts.filter(document => !document.recurring_source_invoice_id)) : { label: "Brouillons" },
        drafts ? metric("À émettre · récurrentes", drafts.filter(document => document.recurring_source_invoice_id)) : { label: "À émettre · récurrentes" },
        {
          label: "À encaisser",
          count: balances?.outstanding_count,
          amounts: balances && [{ currency: balances.currency, value: balances.outstanding }],
        },
        {
          label: "En retard",
          count: balances?.overdue_count,
          amounts: balances && [{ currency: balances.currency, value: balances.overdue }],
          alert: true,
        },
      ]}
      quoteMetrics={[
        ["brouillon", "Brouillons"],
        ["envoyé", "Envoyés"],
        ["accepté", "Acceptés"],
        ["expiré", "Expirés"],
      ].map(([status, label]) => quotes
        ? metric(label, quotes.filter(quote => quoteStatus(quote) === status), status === "expiré")
        : { label })}
      balances={balances && summarizeBalances(balances)}
      receivablesMessage={"message" in receivables ? receivables.message : undefined}
      documentsUnavailable={!documents}
      canCreate={canCreate}
    />
  );
}
