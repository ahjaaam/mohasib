import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import { can } from "@/lib/rbac";
import {
  calculateCustomerReceivables,
  type CustomerReceivablesResult,
  type ReceivableDocument,
  type ReceivablePayment,
} from "./customer-receivables";

const PAGE_SIZE = 500;
const DOCUMENT_FIELDS = "id,client_id,invoice_number,invoice_type,linked_invoice_id,issue_date,due_date,total,currency,status,relance_count,last_relance_at,clients(id,name,email,phone,whatsapp)";

export async function getCustomerReceivables(dossierId: string | null = null): Promise<CustomerReceivablesResult> {
  try {
    const db = await createClient();
    const { data: { user }, error: authError } = await db.auth.getUser();
    if (authError || !user) return { status: "forbidden", message: "Connectez-vous pour consulter les créances clients." };
    const ownerId = await resolveAccountOwnerId(user.id);
    const admin = createAdminClient();
    const { data: company, error: companyError } = await admin.from("companies")
      .select("id").eq("user_id", ownerId).maybeSingle();
    if (companyError) throw companyError;
    if (!company) return { status: "forbidden", message: "Compte introuvable." };

    // Portal scope is fixed by membership, never by a caller-provided dossier.
    const { data: portalMemberships, error: membershipError } = await admin.from("user_memberships")
      .select("dossier_id").eq("user_id", user.id).eq("status", "active").eq("role_name", "client_portal");
    if (membershipError) throw membershipError;
    if (portalMemberships?.length && (!dossierId || !portalMemberships.some((membership) => membership.dossier_id === dossierId))) {
      return { status: "forbidden", message: "Ce dossier ne fait pas partie de vos accès." };
    }
    if (dossierId) {
      const { data: dossier, error } = await admin.from("dossiers").select("id")
        .eq("id", dossierId).eq("fiduciaire_user_id", ownerId).maybeSingle();
      if (error) throw error;
      if (!dossier) return { status: "forbidden", message: "Ce dossier ne fait pas partie de vos accès." };
    }
    const context = { userId: user.id, companyId: company.id, dossierId, scope: dossierId ? "comptable_pro" as const : "business" as const };
    const [invoiceAccess, paymentAccess] = await Promise.all([
      can(context, "invoice", "read"),
      can(context, "accounting", "read"),
    ]);
    if (!invoiceAccess || !paymentAccess) {
      return { status: "forbidden", message: "La consultation des créances nécessite l’accès aux factures et aux règlements de cet espace." };
    }

    // Keep user RLS as a second boundary. Paginate both evidence sources so a
    // default API row limit never silently produces a partial balance.
    const documents: ReceivableDocument[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      let query = db.from("invoices").select(DOCUMENT_FIELDS).eq("user_id", ownerId)
        .in("invoice_type", ["facture", "avoir_client"])
        .in("status", ["sent", "paid", "overdue", "partiellement_payee"])
        .order("id").range(offset, offset + PAGE_SIZE - 1);
      query = dossierId ? query.eq("dossier_id", dossierId) : query.is("dossier_id", null);
      const { data, error } = await query;
      if (error || !data) throw error ?? new Error("Factures indisponibles.");
      documents.push(...data as unknown as ReceivableDocument[]);
      if (data.length < PAGE_SIZE) break;
    }
    const payments: ReceivablePayment[] = [];
    const invoiceIds = documents.filter((document) => document.invoice_type === "facture").map((document) => document.id);
    for (let batch = 0; batch < invoiceIds.length; batch += 200) {
      for (let offset = 0; ; offset += PAGE_SIZE) {
        let query = db.from("invoice_payments")
          .select("id,invoice_id,montant,date_paiement,allocation_status,payment_type")
          .in("invoice_id", invoiceIds.slice(batch, batch + 200))
          .eq("allocation_status", "confirmed").eq("payment_type", "encaissement")
          .order("id").range(offset, offset + PAGE_SIZE - 1);
        query = dossierId ? query.eq("dossier_id", dossierId) : query.eq("company_id", company.id).is("dossier_id", null);
        const { data, error } = await query;
        if (error || !data) throw error ?? new Error("Règlements indisponibles.");
        payments.push(...data);
        if (data.length < PAGE_SIZE) break;
      }
    }
    return calculateCustomerReceivables(documents, payments);
  } catch (error) {
    console.error("[customer-receivables] Calculation unavailable", error instanceof Error ? error.message : "database error");
    return { status: "unavailable", message: "Les créances clients ne peuvent pas être calculées actuellement. Réessayez après vérification des factures, des avoirs et des règlements." };
  }
}
