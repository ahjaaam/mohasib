import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import { getCustomerReceivables } from "@/lib/customer-receivables.server";
import type { CustomerReceivablesResult } from "@/lib/customer-receivables";
import PageHeader from "@/components/PageHeader";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import SuiviClient from "./SuiviClient";

export default async function PaymentTrackingPage({ mode, dossierId, dueFilter }: {
  mode: "clients" | "suppliers";
  dossierId?: string;
  dueFilter?: string | string[];
}) {
  const initialSubTab = dueFilter === "retard" ? "overdue" : dueFilter === "semaine" ? "week" : "all";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/connexion");
  const ownerId = await resolveAccountOwnerId(user.id);
  const companyQuery = dossierId
    ? supabase.from("dossiers").select("id, raison_sociale").eq("id", dossierId).eq("fiduciaire_user_id", ownerId).single()
    : supabase.from("companies").select("id, raison_sociale").eq("user_id", ownerId).single();
  let supplierQuery = supabase.from("receipts").select("*").eq("user_id", ownerId).eq("status", "matched");
  supplierQuery = dossierId ? supplierQuery.eq("dossier_id", dossierId) : supplierQuery.is("dossier_id", null);
  const [companyRes, receivables, supplierRes] = await Promise.all([
    companyQuery,
    mode === "clients" ? getCustomerReceivables(dossierId) : Promise.resolve<CustomerReceivablesResult>({ status: "unavailable", message: "" }),
    mode === "suppliers" ? supplierQuery : Promise.resolve({ data: [], error: null }),
  ]);
  if (dossierId && !companyRes.data) notFound();
  if (supplierRes.error) throw new Error("Impossible de charger les factures fournisseurs.");
  const supplierItems = (supplierRes.data ?? []).filter((receipt) =>
    receipt.ocr_data?.document_type !== "avoir" && receipt.ocr_data?.is_supplier_invoice !== false
  );
  return (
    <>
      <PageHeader
        title={mode === "clients" ? "Recouvrement" : "À payer"}
        subtitle={mode === "clients" ? "Factures clients à encaisser et suivi des relances" : "Factures fournisseurs à payer et suivi des règlements"}
        icon={<NAVIGATION_ICONS.payments size={20} />}
      />
      <SuiviClient key={`${mode}:${initialSubTab}`} mode={mode} initialSubTab={initialSubTab}
        receivables={receivables} supplierItems={supplierItems}
        companyId={dossierId ? null : companyRes.data?.id ?? null}
        companyName={companyRes.data?.raison_sociale ?? null} dossierId={dossierId} />
    </>
  );
}
