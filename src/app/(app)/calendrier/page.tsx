import { Banner } from "@astryxdesign/core/Banner";
import { VStack } from "@astryxdesign/core/VStack";
import { isIsoDate } from "@/lib/chat-agent";
import { getCustomerReceivables } from "@/lib/customer-receivables.server";
import { formatDateInTimeZone, type DashboardDeadline } from "@/lib/dashboard-deadlines";
import { can } from "@/lib/rbac";
import { ROUTES } from "@/lib/routes";
import { supplierDocumentBalance } from "@/lib/supplier-profiles";
import { requireTreasuryAccess } from "@/lib/treasury-access.server";
import { loadWorkspaceCalendarEvents } from "@/lib/calendar-events.server";
import { workspaceAppointment } from "@/lib/calendar-events";
import type { Receipt } from "@/types";
import { loadExpectedMovements, loadTreasuryAccounts } from "../tresorerie/data.server";
import type { CalendarFlow } from "@/lib/workspace-calendar";
import CalendarView from "./CalendarView";

type WorkspaceAccess = Awaited<ReturnType<typeof requireTreasuryAccess>>;
type SupplierDocument = Pick<Receipt, "id" | "file_name" | "status" | "ocr_data" | "document_area">;

async function loadSupplierFlows({ supabase, ownerId }: WorkspaceAccess, today: string) {
  const flows: CalendarFlow[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from("receipts")
      .select("id,file_name,status,ocr_data,document_area")
      .eq("user_id", ownerId).is("dossier_id", null).eq("status", "matched")
      .order("id").range(offset, offset + pageSize - 1).returns<SupplierDocument[]>();
    if (error || !data) return null;

    for (const receipt of data) {
      const ocr = receipt.ocr_data;
      if (!ocr || ocr.is_supplier_invoice === false) continue;
      const { remaining, currency } = supplierDocumentBalance(receipt, today);
      if (remaining === null || !Number.isFinite(remaining) || remaining <= 0) continue;
      const name = ocr.vendor_name || ocr.vendor || receipt.file_name || "Fournisseur";
      const reference = ocr.receipt_number || ocr.invoice_number;
      const path = receipt.document_area === "supporting_document" ? ROUTES.RECEIPTS : ROUTES.INBOX;
      flows.push({
        id: `supplier-${receipt.id}`, date: isIsoDate(ocr.due_date) ? ocr.due_date : null,
        title: reference ? `${name} · ${reference}` : name,
        href: `${path}?document_id=${encodeURIComponent(receipt.id)}`,
        kind: "out", source: "supplier", amount: remaining, currency,
      });
    }
    if (data.length < pageSize) return flows;
  }
}

export default async function CalendarPage() {
  const access = await requireTreasuryAccess();
  const { db, companyId, userId, ownerId } = access;
  const today = formatDateInTimeZone(new Date(), "Africa/Casablanca");
  const scope = { userId, companyId, scope: "business" } as const;
  const [canReadDocuments, canUpdateSettings, receivables, preferences, movements, accounts, appointments] = await Promise.all([
    can(scope, "document", "read"),
    userId === ownerId && can(scope, "settings", "update"),
    getCustomerReceivables(),
    db.from("user_preferences").select("dashboard_deadlines").eq("user_id", ownerId).maybeSingle(),
    loadExpectedMovements(db, companyId),
    loadTreasuryAccounts(db, companyId),
    loadWorkspaceCalendarEvents(db, { companyId }).then(data => ({ data, error: false })).catch(() => ({ data: [], error: true })),
  ]);
  const suppliers = canReadDocuments ? await loadSupplierFlows(access, today) : null;

  const flows: CalendarFlow[] = [...(suppliers ?? [])];
  if ("invoices" in receivables) {
    for (const invoice of receivables.invoices) {
      if (invoice.remaining <= 0) continue;
      flows.push({
        id: `client-${invoice.id}`, date: isIsoDate(invoice.due_date) ? invoice.due_date : null,
        title: invoice.clients?.name ? `${invoice.clients.name} · ${invoice.invoice_number}` : invoice.invoice_number,
        href: ROUTES.FACTURE_DETAIL(encodeURIComponent(invoice.id)),
        kind: "in", source: "client", amount: invoice.remaining, currency: receivables.currency,
      });
    }
  }

  if (movements.kind === "ready" && accounts.kind === "ready") {
    const accountById = new Map(
      [...accounts.statementAccounts, ...accounts.legacyAccounts].map(account => [account.id, account]),
    );
    for (const movement of movements.rows) {
      const account = accountById.get(movement.account_id);
      if (!account) continue;
      flows.push({
        id: `treasury-${movement.id}`, date: movement.expected_on, title: movement.label,
        href: "/tresorerie/prevision", kind: movement.direction,
        source: "treasury", amount: movement.amount, currency: account.currency,
      });
    }
  }

  const unavailable = [
    receivables.status === "unavailable" ? "encaissements clients" : null,
    canReadDocuments && !suppliers ? "paiements fournisseurs" : null,
    preferences.error ? "échéances personnalisées" : null,
    appointments.error ? "événements personnalisés" : null,
    movements.kind !== "ready" || accounts.kind !== "ready" ? "prévision de trésorerie" : null,
  ].filter(Boolean);
  const deadlines = (preferences.data?.dashboard_deadlines ?? []) as DashboardDeadline[];

  return (
    <VStack gap={4}>
      {unavailable.length > 0 && (
        <Banner status="warning" title="Certaines données du calendrier sont indisponibles"
          description={unavailable.join(" · ")} />
      )}
      <CalendarView today={today} flows={flows} deadlines={deadlines}
        appointments={(appointments.data ?? []).map(workspaceAppointment)} canWrite={access.canWrite && !appointments.error}
        canManageGoogle={!!canUpdateSettings} />
    </VStack>
  );
}
