import "server-only";

import { isAccountApproved } from "@/lib/account-approval";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import type { DashboardDeadline } from "@/lib/dashboard-deadlines";
import { emailConnectionState } from "@/lib/email-connection-state.server";
import { canEnterScope } from "@/lib/rbac";
import { createClient } from "@/lib/supabase/server";
import { getUserAccessProfile } from "@/lib/team";

const companyFields = [
  "raison_sociale", "forme_juridique", "logo_url", "capital_social",
  "address", "city", "postal_code", "country", "email", "phone", "website", "whatsapp",
  "ice", "if_number", "patente", "rc", "cnss", "bank_name", "rib", "iban",
  "tva_assujetti", "tva_regime", "tva_taux_defaut", "tva_tax_point", "accounting_settings",
  "invoice_color", "invoice_prefix", "invoice_payment_delay", "invoice_payment_method", "invoice_mentions_legales",
  "show_logo", "show_rib", "show_capital", "show_cnss", "show_mentions", "show_page_number",
  "whatsapp_template", "email_template", "plan", "user_type", "subscription_status", "subscription_ends_at",
  "trial_ends_at", "trial_invoices_used", "trial_ocr_used", "trial_documents_used", "trial_bank_statements_used",
  "trial_employees_used", "trial_tva_declarations_used", "trial_dossiers_used", "trial_clients_used",
  "trial_transactions_used", "trial_accounting_entries_used",
  "gmail_connected", "gmail_email", "gmail_last_sync", "gmail_import_count",
  "gmail_send_connected", "gmail_send_enabled", "gmail_send_email",
  "outlook_connected", "outlook_email", "outlook_last_sync", "outlook_import_count",
  "outlook_send_connected", "outlook_send_enabled", "outlook_send_email",
];

export async function loadWorkspaceSettings() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { status: 401 as const };

  const [access, approved, businessScopeAllowed] = await Promise.all([
    getUserAccessProfile(user.id),
    isAccountApproved(user.id),
    canEnterScope({ userId: user.id }, "business"),
  ]);
  if (!access.isOwner || !approved || !businessScopeAllowed) return { status: 403 as const };

  const ownerId = await resolveAccountOwnerId(user.id);
  const [profileRes, companyRes, prefsRes] = await Promise.all([
    supabase.from("users").select("full_name, avatar_url, phone, role").eq("id", user.id).single(),
    supabase.from("companies").select("*").eq("user_id", ownerId).single(),
    supabase.from("user_preferences").select("dashboard_deadlines").eq("user_id", ownerId).single(),
  ]);

  if (companyRes.error || !companyRes.data) return { status: 500 as const };
  if (companyRes.data.is_suspended) return { status: 403 as const };

  return {
    status: 200 as const,
    settings: workspaceSettingsSnapshot({
      user, ownerId, company: companyRes.data, profile: profileRes.data, prefs: prefsRes.data,
    }),
  };
}

export function workspaceSettingsSnapshot({
  user, ownerId, company, profile, prefs,
}: {
  user: { id: string; email?: string };
  ownerId: string;
  company: Record<string, unknown> & { id: string };
  profile: { full_name?: string | null; avatar_url?: string | null; phone?: string | null; role?: string | null } | null;
  prefs: { dashboard_deadlines?: DashboardDeadline[] | null } | null;
}) {
  const safeCompany: Record<string, unknown> = emailConnectionState(company);

  return {
    userId: user.id,
    accountOwnerId: ownerId,
    userEmail: user.email ?? "",
    companyId: company.id,
    profile: profile ?? {},
    company: Object.fromEntries(companyFields.map(field => [field, safeCompany[field]])),
    prefs: { dashboard_deadlines: prefs?.dashboard_deadlines ?? null },
  };
}

export type WorkspaceSettings = ReturnType<typeof workspaceSettingsSnapshot>;
