import { NextRequest, NextResponse } from "next/server";
import { calculateAgentDueDate } from "@/lib/chat-agent";
import { receivablesToday } from "@/lib/customer-receivables";
import { createClient } from "@/lib/supabase/server";
import { authorizePermission } from "@/lib/api-permissions";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import { logAudit } from "@/lib/audit";
import { getRequestMeta } from "@/lib/request-meta";
import { getInvoiceNumberPrefix, getNextInvoiceDocumentNumber } from "@/lib/document-numbers";
import { buildSalesInvoiceEntries } from "@/lib/accounting-engine";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const db = await createClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return NextResponse.json({ error: "Connexion requise." }, { status: 401 });
    const owner = await resolveAccountOwnerId(user.id);
    const { data: quote, error } = await db.from("invoices").select("*, clients(name)")
      .eq("id", id).eq("user_id", owner).eq("invoice_type", "devis").maybeSingle();
    if (error || !quote) return NextResponse.json({ error: "Devis introuvable." }, { status: 404 });

    const scope = { dossierId: quote.dossier_id };
    for (const resource of ["invoice", "accounting"]) {
      const permission = await authorizePermission(resource, "create", scope);
      if (permission.response) return permission.response;
    }

    const dossierId = quote.dossier_id;
    const settingsQuery = dossierId
      ? db.from("dossiers").select("id,invoice_payment_delay,accounting_settings").eq("id", dossierId).eq("fiduciaire_user_id", owner)
      : db.from("companies").select("id,invoice_payment_delay,accounting_settings").eq("user_id", owner);
    let clientQuery = db.from("clients").select("invoice_payment_delay").eq("user_id", owner).eq("id", quote.client_id);
    clientQuery = dossierId ? clientQuery.eq("dossier_id", dossierId) : clientQuery.is("dossier_id", null);
    const [settings, client] = await Promise.all([
      settingsQuery.maybeSingle(),
      quote.client_id ? clientQuery.maybeSingle() : { data: null, error: null },
    ]);
    if (!settings.data || settings.error || client.error) {
      return NextResponse.json({ error: "Paramètres de facturation indisponibles." }, { status: 503 });
    }

    const issueDate = receivablesToday();
    const dueDate = calculateAgentDueDate(issueDate, client.data?.invoice_payment_delay ?? settings.data.invoice_payment_delay);
    const getNumber = async () => getNextInvoiceDocumentNumber(db, {
      userId: owner,
      dossierId,
      prefix: await getInvoiceNumberPrefix(db, { userId: owner, dossierId }),
      year: Number(issueDate.slice(0, 4)),
    });
    const invoiceId = crypto.randomUUID();
    const companyId = dossierId ? null : settings.data.id;
    async function convert(number: string) {
      const entries = quote.converted_to_invoice_id ? [] : buildSalesInvoiceEntries({
        id: invoiceId,
        invoice_number: number,
        issue_date: issueDate,
        total: Number(quote.total),
        subtotal: Number(quote.subtotal),
        tax_amount: Number(quote.tax_amount),
        tax_rate: Number(quote.tax_rate),
        vat_treatment: quote.vat_treatment,
        discount_type: quote.discount_type,
        discount_amount: Number(quote.discount_amount ?? 0),
        items: quote.items ?? [],
        clients: quote.clients,
      }, settings.data?.accounting_settings);
      return db.rpc("convert_accepted_quote", {
        p_quote_id: id, p_revision: quote.updated_at, p_invoice_id: invoiceId,
        p_invoice_number: number, p_issue_date: issueDate, p_due_date: dueDate,
        p_company_id: companyId, p_dossier_id: dossierId,
        p_entries: entries.map(entry => ({
          ...entry, debit: Math.round(entry.debit * 100) / 100, credit: Math.round(entry.credit * 100) / 100,
        })),
      });
    }

    let result = await convert(quote.converted_to_invoice_id ? "" : await getNumber());
    if (result.error?.code === "23505" && result.error.message.includes("idx_invoices_number")) {
      result = await convert(await getNumber());
    }
    if (result.error || !result.data) {
      const errors: Record<string, string> = {
        quote_not_accepted: "Le devis doit être accepté avant sa conversion.",
        quote_changed: "Le devis a changé. Actualisez la page avant de réessayer.",
        quote_currency_invalid: "Seuls les devis en MAD peuvent être comptabilisés.",
        period_locked: "La période comptable est verrouillée.",
      };
      const key = result.error && Object.keys(errors).find(code => result.error?.message.includes(code));
      return NextResponse.json({ error: key ? errors[key] : "La facture n’a pas pu être créée et comptabilisée." }, { status: 409 });
    }

    if (!result.data.replayed) {
      await logAudit({
        userId: user.id, userEmail: user.email ?? null, companyId, dossierId,
        action: "CREATE", entityType: "invoice", entityId: result.data.invoice_id,
        entityLabel: result.data.invoice_number, newValues: { quoteId: id, ...result.data },
        ...getRequestMeta(req),
      });
    }
    return NextResponse.json({ success: true, ...result.data });
  } catch (error) {
    console.error("[devis/convert]", error);
    return NextResponse.json({ error: "La conversion a échoué." }, { status: 500 });
  }
}
