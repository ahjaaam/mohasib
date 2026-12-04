"use client";

import { useRef, useState } from "react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { INVOICE_VAT_TREATMENT_OPTIONS } from "@/lib/invoice-vat-treatment";
import type { projectBilling } from "@/lib/project-billing";
import { PROJECT_ENTRY_LABELS, type ProjectOption } from "@/lib/projects";
import { ROUTES } from "@/lib/routes";
import { formatCurrency } from "@/lib/utils";
import { createProjectInvoiceDraft } from "./actions";
import { ProjectDrawer, readAmount } from "./ProjectFormDrawer";

export type Billing = ReturnType<typeof projectBilling>;
type BillingRow = Billing["rows"][number];
const taxOptions = [0, 7, 10, 14, 20].map(rate => ({ value: String(rate), label: `${rate} %` }));

export function BillingTable({ billing, canApprove, canDeleteInvoice, busy, onApprove, onDeleteDraft }: {
  billing: Billing;
  canApprove: boolean;
  canDeleteInvoice: boolean;
  busy: boolean;
  onApprove: (entryId: string, approved: boolean) => Promise<void>;
  onDeleteDraft: (invoiceId: string) => void;
}) {
  const columns: TableColumn<BillingRow>[] = [
    { key: "title", header: "Poste", width: proportional(2), renderCell: row => (
      <VStack gap={1}>
        <Text weight="semibold">{row.title}</Text>
        <Text size="sm">{PROJECT_ENTRY_LABELS[row.kind]}</Text>
      </VStack>
    ) },
    { key: "approval", header: "Validation", renderCell: row => {
      if (!row.matchesMode) return "Hors du mode actif";
      if (!row.complete) return "À terminer";
      return canApprove ? <CheckboxInput label={`Valider pour facturation · ${row.title}`} isLabelHidden
        isDisabled={busy} value={row.approved_for_billing}
        changeAction={approved => onApprove(row.id, approved)} /> : row.approved_for_billing ? "Validé" : "À valider";
    } },
    { key: "available", header: "Disponible HT", renderCell: row => formatCurrency(billing.manualInvoices ? 0 : row.available) },
    { key: "linked", header: "Brouillons et factures", width: proportional(2), renderCell: row => row.linked.length > 0 ? (
      <VStack gap={1}>
        {row.linked.map(line => (
          <VStack gap={1} key={line.invoiceId} hAlign="start">
            <Text as="p" size="sm">
              <Link as={NextLink} href={ROUTES.FACTURE_DETAIL(line.invoiceId)}>{line.number}</Link>
              {" · "}{line.draft ? "Brouillon" : "Émise"}{" · "}{formatCurrency(line.amount)}
            </Text>
            {line.credits.map(credit => <Link as={NextLink} key={credit.id} href={ROUTES.FACTURE_DETAIL(credit.id)} size="sm">
              Avoir {credit.number}
            </Link>)}
          </VStack>
        ))}
      </VStack>
    ) : "—" },
  ];

  const drafts = new Map(billing.rows.flatMap(row => row.linked)
    .filter(line => line.draft).map(line => [line.invoiceId, line.number]));

  return (
    <VStack gap={3}>
      {billing.manualInvoices && <Banner status="warning"
        title="Facturation par poste indisponible pour ce projet"
        description="Une facture liée manuellement peut déjà couvrir ces postes. Consultez le solde global et les factures liées." />}
      {billing.rows.length > 0
        ? <Table columns={columns} data={billing.rows} idKey="id" dividers="rows" density="compact" />
        : <Text as="p">Ajoutez un poste avec une valeur facturable pour préparer une facture.</Text>}
      {canDeleteInvoice && drafts.size > 0 && <HStack gap={2} wrap="wrap">
        {[...drafts].map(([id, number]) => (
          <Button label={`Supprimer le brouillon ${number}`} size="sm" variant="ghost" key={id} isDisabled={busy}
            onClick={() => {
              if (window.confirm(`Supprimer le brouillon ${number} et libérer les montants réservés ?`)) onDeleteDraft(id);
            }} />
        ))}
      </HStack>}
    </VStack>
  );
}

export function ProjectBillingDrawer({ projectId, rows, customers, onClose }: {
  projectId: string;
  rows: BillingRow[];
  customers: ProjectOption[];
  onClose: () => void;
}) {
  const router = useRouter();
  const requestId = useRef<string>();
  const [customerId, setCustomerId] = useState(customers.length === 1 ? customers[0].value : "");
  const [tax, setTax] = useState("");
  const [vatTreatment, setVatTreatment] = useState("");
  const [selected, setSelected] = useState<Record<string, string>>({});
  const availableRows = rows.filter(row => row.available > 0);
  const items = availableRows.filter(row => row.id in selected).map(row => ({
    entry_id: row.id, amount: readAmount(selected[row.id]), available: row.available,
  }));
  const amountsValid = items.length > 0 && items.length <= 100
    && items.every(item => Number.isFinite(item.amount) && item.amount > 0 && item.amount <= item.available);
  const total = amountsValid ? items.reduce((sum, item) => sum + Math.round(item.amount * 100), 0) / 100 : 0;

  async function save() {
    if (!customerId || !tax || (tax === "0" && !vatTreatment) || !amountsValid) {
      return { error: "Choisissez le client et la TVA, puis saisissez un montant disponible pour chaque poste sélectionné." };
    }
    requestId.current ??= crypto.randomUUID();
    const result = await createProjectInvoiceDraft({
      projectId, customerId, requestId: requestId.current, taxRate: Number(tax), vatTreatment: tax === "0" ? vatTreatment : null,
      lines: items.map(({ entry_id, amount }) => ({ entry_id, amount })),
    });
    if ("id" in result && result.id) router.push(ROUTES.FACTURE_DETAIL(result.id));
    return result;
  }

  function select(row: BillingRow, checked: boolean) {
    setSelected(current => {
      const next = { ...current };
      if (checked) next[row.id] = String(row.available);
      else delete next[row.id];
      return next;
    });
  }

  return (
    <ProjectDrawer title="Créer un brouillon de facture" onClose={onClose} onSave={save} saveLabel="Créer le brouillon">
      {saving => {
        const columns: TableColumn<BillingRow>[] = [
          { key: "select", header: "Poste à inclure", width: proportional(2), renderCell: row => (
            <CheckboxInput label={row.title} description={`Disponible · ${formatCurrency(row.available)} HT`}
              value={row.id in selected} onChange={checked => select(row, checked)} isDisabled={saving} />
          ) },
          { key: "amount", header: "Montant HT", renderCell: row => row.id in selected ? (
            <TextInput label={`Montant HT · ${row.title}`} isLabelHidden inputMode="decimal"
              value={selected[row.id]} isDisabled={saving}
              onChange={value => setSelected(current => ({ ...current, [row.id]: value }))} />
          ) : "—" },
        ];

        return <>
          <Selector label="Client à facturer" placeholder="Sélectionnez un client" options={customers}
            value={customerId} onChange={setCustomerId} width="100%" isDisabled={saving} />
          <Selector label="Taux de TVA des lignes" placeholder="Sélectionnez un taux" options={taxOptions}
            value={tax} onChange={setTax} width="100%" isDisabled={saving} />
          {tax === "0" && <Selector label="Traitement de la TVA" placeholder="Sélectionnez le traitement" options={INVOICE_VAT_TREATMENT_OPTIONS}
            value={vatTreatment} onChange={setVatTreatment} width="100%" isDisabled={saving} />}
          <Table columns={columns} data={availableRows} idKey="id" dividers="rows" density="compact" />
          <HStack hAlign="between" wrap="wrap" gap={2}>
            <Text weight="semibold">Total sélectionné HT</Text>
            <Text weight="semibold">{formatCurrency(total)}</Text>
          </HStack>
        </>;
      }}
    </ProjectDrawer>
  );
}
