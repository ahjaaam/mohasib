import { getCustomerReceivables } from "@/lib/customer-receivables.server";
import Link from "next/link";
import { ROUTES } from "@/lib/routes";
import DocumentStatusBadge from "@/components/DocumentStatusBadge";
import { createClient } from "@/lib/supabase/server";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import { formatDate } from "@/lib/utils";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import { notFound } from "next/navigation";
import InvoiceActions from "./InvoiceActions";
import PageHeader from "@/components/PageHeader";
import { DISCOUNT_LABELS, type DiscountType } from "@/lib/invoice-discounts";
import { invoiceVatBreakdown } from "@/lib/tva-invoice-aggregation";

function fmt(n: number) {
  return n.toLocaleString("fr-MA", { minimumFractionDigits: 2 }) + " MAD";
}
function fmtDate(d: string) {
  try { return new Date(d).toLocaleDateString("fr-MA", { day: "2-digit", month: "2-digit", year: "numeric" }); }
  catch { return d; }
}

export default async function InvoiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ action?: string | string[] }>;
}) {
  const [{ id }, { action }] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const ownerId = await resolveAccountOwnerId(user!.id);

  const { data: inv } = await supabase
    .from("invoices")
    .select("*, clients(*)")
    .eq("id", id)
    .eq("user_id", ownerId)
    .is("dossier_id", null)
    .single();

  if (!inv) notFound();

  const client = (inv as any).clients;

  const paiements: Array<{ date: string; montant: number; mode: string; note?: string }> =
    Array.isArray((inv as any).paiements) ? (inv as any).paiements : [];
  const receivables = (inv.invoice_type ?? "facture") === "facture" && inv.status !== "draft" && inv.status !== "cancelled" ? await getCustomerReceivables(null) : null;
  const verifiedBalance = receivables && "invoices" in receivables ? receivables.invoices.find(row => row.id === inv.id) : null;
  const montantPaye = verifiedBalance?.received ?? Math.max(Number((inv as any).montant_recu ?? 0), Number((inv as any).montant_paye ?? 0));
  const linkedCredits = verifiedBalance?.credited ?? 0;
  const resteAPayer = verifiedBalance?.remaining ?? null;
  const totalTtc = Number(inv.total);
  const vatBreakdown = invoiceVatBreakdown(inv);

  return (
    <div>
      <PageHeader
        title={inv.invoice_number}
        titleAccessory={
          <DocumentStatusBadge status={inv.status} documentType={inv.invoice_type} />
        }
        subtitle={client?.name ? `Facture client · ${client.name}` : "Facture client"}
        icon={<NAVIGATION_ICONS.invoices size={18} />}
      />

      {inv.project_billing_project_id && (
        <p className="mb-4 text-sm">
          <Link className="underline" href={ROUTES.PROJECT(inv.project_billing_project_id)}>Voir le projet et les postes facturés</Link>
          {inv.status === "draft" && " · Ce brouillon réserve les montants sélectionnés dans le projet."}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_260px] gap-3">
        {/* Main */}
        <div className="flex flex-col gap-3">
          {/* Client + dates */}
          <div className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl p-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-[10.5px] text-[#6B7280] uppercase tracking-[0.5px] mb-1">Facturé à</div>
                <div className="text-[13.5px] font-semibold text-[#1A1A2E]">{client?.name ?? "—"}</div>
                {client?.email && <div className="text-[12px] text-[#6B7280] mt-0.5">{client.email}</div>}
                {client?.address && <div className="text-[12px] text-[#6B7280]">{client.address}</div>}
                {client?.city && <div className="text-[12px] text-[#6B7280]">{client.city}</div>}
                {client?.ice && <div className="text-[11.5px] text-[#9CA3AF] mt-1">ICE: {client.ice}</div>}
              </div>
              <div className="flex flex-col gap-2">
                <div>
                  <div className="text-[10.5px] text-[#6B7280] uppercase tracking-[0.5px] mb-0.5">Date d&apos;émission</div>
                  <div className="text-[12.5px] font-medium text-[#1A1A2E]">{formatDate(inv.issue_date)}</div>
                </div>
                {inv.due_date && (
                  <div>
                    <div className="text-[10.5px] text-[#6B7280] uppercase tracking-[0.5px] mb-0.5">Échéance</div>
                    <div className="text-[12.5px] font-medium text-[#1A1A2E]">{formatDate(inv.due_date)}</div>
                  </div>
                )}
                <div>
                  <div className="text-[10.5px] text-[#6B7280] uppercase tracking-[0.5px] mb-0.5">Mode de paiement</div>
                  <div className="text-[12.5px] font-medium text-[#1A1A2E]">{inv.payment_method ?? "Virement bancaire"}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Line items */}
          <div className="tbl">
            <table>
              <thead>
                <tr>
                  <th>Description</th>
                  <th className="text-right">Qté</th>
                  <th className="text-right">P.U. HT</th>
                  <th className="text-right">TVA %</th>
                  <th className="text-right">Total HT</th>
                </tr>
              </thead>
              <tbody>
                {inv.items.map((item: any, i: number) => (
                  <tr key={i}>
                    <td>{item.description}</td>
                    <td className="text-right text-[#6B7280]">{item.quantity}</td>
                    <td className="text-right text-[#6B7280]">{fmt(item.unit_price)}</td>
                    <td className="text-right text-[#6B7280]">{Number(item.tva_rate ?? inv.tax_rate)}%</td>
                    <td className="text-right font-medium">{fmt(item.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {/* Totals */}
            <div className="totals-box mx-0 rounded-none border-0 border-t border-[rgba(0,0,0,0.07)]">
              <div className="total-row"><span>{Number(inv.discount_amount ?? 0) > 0 ? "Total HT brut" : "Total HT"}</span><span>{fmt(Number(inv.subtotal))}</span></div>
              {Number(inv.discount_amount ?? 0) > 0 && (
                <>
                  <div className="total-row text-[#7C3AED]"><span>{DISCOUNT_LABELS[(inv.discount_type ?? "remise_commerciale") as DiscountType]}</span><span>− {fmt(Number(inv.discount_amount))}</span></div>
                  <div className="total-row"><span>Net HT</span><span>{fmt(Number(inv.subtotal) - Number(inv.discount_amount))}</span></div>
                </>
              )}
              {vatBreakdown.map((line, index) => (
                <div key={`${line.rate}-${line.treatment ?? "taxable"}-${index}`} className="total-row">
                  <span>{line.rate === 0 ? "Base HT 0%" : `Base HT ${line.rate}%`}</span>
                  <span>{fmt(line.base)}</span>
                </div>
              ))}
              {vatBreakdown.filter((line) => line.rate > 0).map((line) => (
                <div key={`tax-${line.rate}`} className="total-row"><span>TVA {line.rate}%</span><span>{fmt(line.tax)}</span></div>
              ))}
              <div className="total-row grand"><span>Total TTC</span><span>{fmt(totalTtc)}</span></div>
            </div>
          </div>

          {/* Payment history */}
          {(paiements.length > 0 || linkedCredits > 0) && (
            <div className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[rgba(0,0,0,0.06)]">
                <span className="text-[11px] font-semibold text-[#6B7280] uppercase tracking-[0.5px]">
                  Historique des paiements
                </span>
              </div>
              <div className="divide-y divide-[rgba(0,0,0,0.05)]">
                {paiements.map((p, i) => (
                  <div key={i} className="px-4 py-3 flex items-center justify-between text-[12.5px]">
                    <div className="flex items-center gap-3 flex-wrap">
                      <span className="text-[#6B7280]">{fmtDate(p.date)}</span>
                      <span className="text-[#9CA3AF]">·</span>
                      <span className="text-[#374151]">{p.mode}</span>
                      {p.note && (
                        <span className="text-[#9CA3AF] text-[11.5px]">{p.note}</span>
                      )}
                    </div>
                    <span className="font-semibold text-[#1A1A2E] ml-4">{fmt(Number(p.montant))}</span>
                  </div>
                ))}
              </div>
              <div className="border-t border-[rgba(0,0,0,0.06)] px-4 py-3 bg-[#FFFFFF]">
                <div className="flex justify-between text-[12.5px] mb-1">
                  <span className="text-[#6B7280]">Total payé</span>
                  <span className="font-semibold text-[#059669]">{fmt(montantPaye)}</span>
                </div>
                {linkedCredits > 0 && <div className="flex justify-between text-[12.5px] mb-1"><span className="text-[#6B7280]">Avoirs liés</span><span className="font-semibold">{fmt(linkedCredits)}</span></div>}
                {resteAPayer === null && <p className="text-[12px] text-[#6B7280]">Solde actuel indisponible.</p>}
                {resteAPayer !== null && resteAPayer > 0.01 && (
                  <div className="flex justify-between text-[12.5px]">
                    <span className="text-[#6B7280]">Reste à payer</span>
                    <span className="font-bold text-gold">{fmt(resteAPayer)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {inv.notes && (
            <div className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl p-4">
              <div className="text-[10.5px] text-[#6B7280] uppercase tracking-[0.5px] mb-1">Notes</div>
              <p className="text-[12.5px] text-[#6B7280]">{inv.notes}</p>
            </div>
          )}

        </div>

        {/* Side */}
        <div className="flex flex-col gap-3">
          <div className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl p-4">
            <div className="text-[10.5px] text-[#6B7280] uppercase tracking-[0.5px] mb-1">Montant total</div>
            <div className="text-[26px] font-bold text-gold leading-none mb-1">{fmt(totalTtc)}</div>
            <div className="text-[11.5px] text-[#9CA3AF]">dont TVA {fmt(Number(inv.tax_amount))}</div>
          </div>
          <InvoiceActions
            invoiceId={inv.id}
            invoiceNumber={inv.invoice_number}
            status={inv.status}
            totalTtc={totalTtc}
            montantPaye={montantPaye}
            remainingBalance={resteAPayer}
            initialPaymentOpen={action === "payment"}
            paiements={paiements}
            clientPhone={client?.phone ?? null}
            currency={inv.currency ?? "MAD"}
            recurringSourceId={inv.recurring_source_invoice_id}
            projectBillingProjectId={inv.project_billing_project_id}
            clientEmail={(inv.invoice_type ?? "facture") === "facture" ? client?.billing_email ?? client?.email ?? null : client?.email ?? null}
            clientId={client?.id ?? null}
            invoiceType={(inv as any).invoice_type ?? "facture"}
            vatTreatment={(inv as any).vat_treatment ?? null}
            hasZeroRatedItems={Number(inv.tax_rate) === 0 || (Array.isArray(inv.items) && inv.items.some((item: any) => Number(item.tva_rate) === 0))}
          />
        </div>
      </div>
    </div>
  );
}
