import { requiresIssuanceBeforeSharing } from "../../../../../lib/invoice-accounting-lifecycle";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { generateInvoicePDF } from "@/lib/pdf/generateInvoicePDF";
import { activeManza, createManzaInvoiceLink, getManzaInvoice, manzaScope } from "@/lib/manza.server";
import { Resend } from "resend";
import { loadInvoiceLogo } from "@/lib/pdf/loadInvoiceLogo";
import { checkRateLimit, getClientIp, tooManyRequests } from "@/lib/rate-limit";
import { authorizePermission } from "@/lib/api-permissions";
import { createVersion, getDiff, logAccountingEvent, logAudit } from "@/lib/audit";
import { getRequestMeta } from "@/lib/request-meta";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import { requirePlanFeature } from "@/lib/api-plan";
import { getInvoiceDocumentFilename, getInvoiceDocumentLabel } from "@/lib/pdf/document-label";

const EMAIL_LIMIT = 10;
const EMAIL_OPTS = { maxAttempts: EMAIL_LIMIT, windowMs: 60 * 60_000, blockMs: 60 * 60_000 };

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

async function invoicePaymentLink(invoiceId: string, dossierId: string | null) {
  const scope = await manzaScope(dossierId);
  const connection = await activeManza(scope);
  if (connection?.mode !== "live") return null;
  const current = await getManzaInvoice(scope, invoiceId);
  if (current.mode !== "live" || current.remaining <= 0) return null;
  const link = await createManzaInvoiceLink(scope, invoiceId, "live");
  if (link.mode !== "live" || link.state !== "active" || !link.url) return null;
  const verified = await getManzaInvoice(scope, invoiceId);
  if (verified.mode !== "live" || verified.link?.id !== link.id ||
    verified.link.state !== "active" || verified.link.balance_changed || !verified.link.url) {
    throw new Error("Le solde ou le lien Manza a changé avant l’envoi.");
  }
  return verified.link.url;
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("fr-MA", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function fmtAmount(n: number) {
  return n.toLocaleString("fr-MA", { minimumFractionDigits: 2 }) + " MAD";
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const rl = await checkRateLimit(getClientIp(req), "invoices/send-email", EMAIL_OPTS);
  if (!rl.allowed) return tooManyRequests(rl, EMAIL_LIMIT, "Trop de tentatives. Réessayez dans 1 heure.");

  try {
    const { id } = await params;
    const supabase = await createClient();

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!resend) {
      return NextResponse.json({
        error: "EMAIL_NOT_CONFIGURED",
        message: "Le service d'envoi d'emails n'est pas configuré.",
      }, { status: 503 });
    }

    const ownerId = await resolveAccountOwnerId(user.id);
    const payload = await req.json().catch(() => ({}));
    const includeManzaLink = payload?.includeManzaLink === true;
    const requestedRecipient = typeof payload?.recipientEmail === "string"
      ? payload.recipientEmail.trim().toLowerCase()
      : "";

    const { data: inv, error: invErr } = await supabase
      .from("invoices")
      .select("*, clients(*)")
      .eq("id", id)
      .eq("user_id", ownerId)
      .single();

    if (invErr || !inv) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    if (inv.invoice_type === "avoir") {
      const plan = await requirePlanFeature("avoirs");
      if (plan.response) return plan.response;
    }

    const permission = await authorizePermission("invoice", "send", {
      dossierId: inv.dossier_id ?? null,
    });
    if (permission.response) return permission.response;

    if (requiresIssuanceBeforeSharing(inv.status, inv.invoice_type)) {
      return NextResponse.json({ error: "Émettez et comptabilisez le document avant de l’envoyer." }, { status: 409 });
    }

    const client = inv.clients as any;
    const isInvoice = getInvoiceDocumentLabel(inv.invoice_type) === "Facture";
    const billingEmail = isInvoice ? client?.billing_email : null;
    const recipientEmail = requestedRecipient || String(billingEmail ?? client?.email ?? "").trim().toLowerCase();
    if (!recipientEmail) {
      return NextResponse.json({
        error: "NO_EMAIL",
        message: "Aucun destinataire. Ajoutez l'email du client ou saisissez une adresse lors de l'envoi.",
      }, { status: 422 });
    }
    if (!isValidEmail(recipientEmail)) {
      return NextResponse.json({
        error: "INVALID_EMAIL",
        message: "L'adresse email du destinataire n'est pas valide.",
      }, { status: 422 });
    }

    const { data: company } = await supabase
      .from("companies")
      .select("*")
      .eq("user_id", ownerId)
      .single();
    const { data: dossierPaymentSettings } = inv.dossier_id
      ? await supabase.from("dossiers").select("invoice_payment_method, bank_name, rib").eq("id", inv.dossier_id).maybeSingle()
      : { data: null };

    // Build PDF with a normalized raster logo supported by jsPDF.
    const logo = await loadInvoiceLogo(company?.logo_url);

    const generatedAt = new Date().toLocaleDateString("fr-MA", {
      day: "2-digit", month: "2-digit", year: "numeric",
    });

    const pdfInput = {
      invoice: {
        invoice_number: inv.invoice_number,
        currency: inv.currency,
        invoice_type: inv.invoice_type ?? "facture",
        avoir_reason: inv.avoir_reason ?? null,
        devis_objet: inv.devis_objet ?? null,
        devis_expiry_date: inv.devis_expiry_date ?? null,
        devis_conditions: inv.devis_conditions ?? null,
        issue_date: inv.issue_date,
        due_date: inv.due_date ?? null,
        payment_method: inv.payment_method ?? null,
        subtotal: Number(inv.subtotal),
        tax_rate: Number(inv.tax_rate),
        tax_amount: Number(inv.tax_amount),
        vat_treatment: inv.vat_treatment ?? null,
        total: Number(inv.total),
        discount_type: inv.discount_type ?? null,
        discount_mode: inv.discount_mode ?? null,
        discount_value: Number(inv.discount_value ?? 0),
        discount_amount: Number(inv.discount_amount ?? 0),
        notes: inv.notes ?? null,
        items: (inv.items ?? []) as any[],
      },
      client,
      company: company ? {
        ...company,
        ...(inv.dossier_id ? { bank_name: dossierPaymentSettings?.bank_name, rib: dossierPaymentSettings?.rib } : {}),
        invoice_payment_method: dossierPaymentSettings?.invoice_payment_method ?? company.invoice_payment_method,
        ...logo,
      } : null,
      generatedAt,
    };

    const pdfArrayBuffer = generateInvoicePDF(pdfInput);
    const pdfBuffer = Buffer.from(pdfArrayBuffer);

    const companyName = company?.raison_sociale ?? "Mohasib";
    const clientName = client?.name ?? "Client";
    const documentLabel = getInvoiceDocumentLabel(inv.invoice_type);
    const filename = getInvoiceDocumentFilename(inv.invoice_type, inv.invoice_number, clientName);

    const ttc = fmtAmount(Number(inv.total));
    const dueDate = inv.due_date ? fmtDate(inv.due_date) : null;

    let paymentLink: string | null = null;
    if (includeManzaLink) {
      if (isInvoice && inv.currency === "MAD" && ["sent", "overdue", "partiellement_payee"].includes(inv.status)) {
        try {
          paymentLink = await invoicePaymentLink(id, inv.dossier_id ?? null);
        } catch {
          // The sender can retry or choose a standard email from the invoice.
        }
      }
      if (!paymentLink) {
        return NextResponse.json({
          error: "MANZA_LINK_UNAVAILABLE",
          message: "Le lien de paiement Manza est indisponible. Vérifiez le solde et le statut du lien, ou choisissez l’envoi standard.",
        }, { status: 409 });
      }
    }
    let bodyHtml: string;
    if (company?.email_template) {
      const text = company.email_template
        .replace(/\{\{nom_client\}\}/g,     clientName)
        .replace(/\{\{numero_facture\}\}/g,  inv.invoice_number)
        .replace(/\{\{type_document\}\}/g, documentLabel)
        .replace(/\{\{montant_ttc\}\}/g,     ttc)
        .replace(/\{\{date_echeance\}\}/g,   isInvoice && dueDate ? `Date d'\u00E9ch\u00E9ance : ${dueDate}` : "")
        .replace(/\{\{nom_entreprise\}\}/g,  companyName)
        .replace(/\{\{telephone\}\}/g,       company?.phone ?? "");
      bodyHtml = text
        .split("\n")
        .map((line: string) => line.trim() === ""
          ? `<p style="margin:0 0 12px;"></p>`
          : `<p style="margin:0 0 12px;">${line}</p>`)
        .join("");
    } else {
      const documentDescription = inv.invoice_type === "devis" && inv.devis_objet
        ? `votre devis <strong>${inv.invoice_number}</strong> concernant <strong>${inv.devis_objet}</strong>`
        : `votre ${documentLabel.toLowerCase()} <strong>${inv.invoice_number}</strong>`;
      bodyHtml = `
  <p style="margin: 0 0 20px;">Bonjour ${clientName},</p>
  <p style="margin: 0 0 20px;">
    Veuillez trouver ci-joint ${documentDescription}
    d'un montant de <strong>${ttc}</strong>.
  </p>
  ${isInvoice && dueDate ? `<p style="margin: 0 0 20px;">Date d'\u00E9ch\u00E9ance : <strong>${dueDate}</strong></p>` : ""}
  <p style="margin: 0 0 32px;">Pour toute question, n'h\u00E9sitez pas \u00E0 nous contacter.</p>
  <p style="margin: 0 0 4px;">Cordialement,</p>
  <p style="margin: 0 0 4px; font-weight: 600;">${companyName}</p>
  ${company?.phone ? `<p style="margin: 0 0 4px; color: #6B7280;">${company.phone}</p>` : ""}
  ${company?.email ? `<p style="margin: 0; color: #6B7280;">${company.email}</p>` : ""}`;
    }

    const emailHtml = `
<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8" /></head>
<body style="font-family: Arial, sans-serif; color: #1A1A2E; max-width: 600px; margin: 0 auto; padding: 32px 24px;">
  ${bodyHtml}
  ${paymentLink ? `<p><a href="${escapeHtml(paymentLink)}">Payer le solde en ligne</a></p>` : ""}
  <hr style="margin: 32px 0; border: none; border-top: 1px solid #E5E7EB;" />
  <p style="margin: 0; font-size: 11px; color: #9CA3AF;">
    ${documentLabel} généré${documentLabel === "Facture" ? "e" : ""} via <a href="https://mohasibai.com" style="color: #C8924A; text-decoration: none;">Mohasib AI</a> — mohasibai.com
  </p>
</body>
</html>`;

    const configuredSender = process.env.RESEND_FROM_EMAIL || "noreply@mohasibai.com";
    const senderAddress = configuredSender.match(/<([^>]+)>/)?.[1] ?? configuredSender;
    const sender = `${companyName} via Mohasib AI <${senderAddress}>`;
    const { data: resendData, error: resendError } = await resend.emails.send({
      from: sender,
      to: recipientEmail,
      subject: `${documentLabel} ${inv.invoice_number} — ${companyName}`,
      html: emailHtml,
      attachments: [{ filename, content: pdfBuffer }],
    });
    if (resendError || !resendData?.id) {
      const message = resendError?.message || "Resend n'a pas confirmé l'envoi de l'email.";
      console.error("[send-email] Resend rejected message", {
        invoiceId: id,
        code: resendError?.name,
        message,
      });
      return NextResponse.json({
        error: "EMAIL_PROVIDER_ERROR",
        message,
      }, { status: 502 });
    }

    // Update invoice email tracking
    const currentCount = Number((inv as any).email_sent_count ?? 0);
    const updatedInvoice = {
      ...inv,
      email_sent_at: new Date().toISOString(),
      email_sent_count: currentCount + 1,
    };
    await supabase.from("invoices").update({
      email_sent_at: updatedInvoice.email_sent_at,
      email_sent_count: updatedInvoice.email_sent_count,
    }).eq("id", id);

    const diff = getDiff(inv as any, updatedInvoice as any);
    await createVersion(
      "invoice",
      id,
      updatedInvoice as any,
      user.id,
      user.email ?? null,
      "UPDATE",
      "Facture envoyée par email",
      diff,
    );
    await logAudit({
      userId: user.id,
      userEmail: user.email ?? null,
      companyId: company?.id ?? null,
      action: "SEND_INVOICE",
      entityType: "invoice",
      entityId: id,
      entityLabel: inv.invoice_number,
      oldValues: inv as any,
      newValues: updatedInvoice as any,
      changedFields: Object.keys(diff),
      ...getRequestMeta(req),
    });
    await logAccountingEvent({
      companyId: company?.id ?? null,
      eventType: "INVOICE_SENT",
      triggeredBy: user.id,
      triggeredByEmail: user.email ?? null,
      entityType: "invoice",
      entityId: id,
      amount: Number(inv.total ?? 0),
      periodMois: inv.issue_date ? Number(String(inv.issue_date).slice(5, 7)) : null,
      periodAnnee: inv.issue_date ? Number(String(inv.issue_date).slice(0, 4)) : null,
      eventData: { invoice: updatedInvoice, client_email: recipientEmail, resend_email_id: resendData.id },
    });

    return NextResponse.json({
      success: true,
      emailId: resendData.id,
      recipientEmail,
    });
  } catch (err: any) {
    const msg = err?.message ?? String(err);
    console.error("[send-email]", msg, err);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
