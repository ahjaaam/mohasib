"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import type { ISODateString } from "@astryxdesign/core/Calendar";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { TextInput } from "@astryxdesign/core/TextInput";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { type BankStatementDetailsInput } from "@/lib/bank-statement-details";
import { recoverStatementBalance } from "./actions";

export type RecoverableStatement = { id: string; fileName: string | null; uploadedAt: string; detailsSaved: boolean };

export default function StatementBalanceEditor({ statement, today, onClose }: {
  statement: RecoverableStatement;
  today: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [details, setDetails] = useState<BankStatementDetailsInput>({
    bankName: "", accountReference: "", currency: "MAD", closingBalance: "", closingDate: "",
  });
  const [busy, setBusy] = useState<"reading" | "saving" | null>(null);
  const [error, setError] = useState("");
  const contentUrl = `/api/archive/documents/${statement.id}/content`;

  function change(field: keyof BankStatementDetailsInput, value: string) {
    setDetails(previous => ({ ...previous, [field]: value }));
  }

  async function readStatement() {
    if (busy) return;
    setBusy("reading");
    setError("");
    try {
      const source = await fetch(contentUrl);
      if (!source.ok) throw new Error("Impossible d’ouvrir le relevé archivé.");
      const form = new FormData();
      form.set("file", await source.blob(), statement.fileName || "releve");
      form.set("treasury", "true");
      const response = await fetch("/api/import/bank-statement", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok || !result.statement) {
        throw new Error("Le solde de clôture est à vérifier sur le relevé.");
      }
      const parsed = result.statement as Partial<BankStatementDetailsInput>;
      setDetails(previous => ({ ...previous, ...parsed }));
      if (!parsed.closingDate || parsed.closingBalance == null) {
        setError("Vérifiez le solde et la date de clôture sur le relevé.");
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Impossible de lire le relevé.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (busy) return;
    setBusy("saving");
    setError("");
    try {
      const result = await recoverStatementBalance(statement.id, statement.detailsSaved ? undefined : details);
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
      onClose();
    } catch {
      setError("Impossible d’enregistrer le solde du relevé.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <WorkspaceFormDrawer title="Solde du relevé archivé" open saving={Boolean(busy)} onClose={onClose}>
      <VStack as="form" gap={4} onSubmit={event => { event.preventDefault(); void save(); }}>
        {error && <Banner status="error" role="alert" title={error} />}
        {!statement.detailsSaved && (
          <>
            <HStack gap={2} wrap="wrap">
              <Button label="Extraire le solde" onClick={readStatement} isLoading={busy === "reading"} isDisabled={busy === "saving"} />
              <Button label="Ouvrir le relevé" href={contentUrl} target="_blank" rel="noreferrer" variant="ghost" />
            </HStack>
            <TextInput label="Banque" value={details.bankName} onChange={value => change("bankName", value)} isDisabled={Boolean(busy)} />
            <TextInput label="Référence du compte" value={details.accountReference} onChange={value => change("accountReference", value)} isRequired isDisabled={Boolean(busy)} />
            <TextInput label="Devise" value={details.currency} onChange={value => change("currency", value)} isRequired isDisabled={Boolean(busy)} />
            <TextInput label="Solde de clôture" value={details.closingBalance} onChange={value => change("closingBalance", value)}
              inputMode="decimal" isRequired isDisabled={Boolean(busy)} />
            <DateInput label="Date de clôture" value={(details.closingDate || undefined) as ISODateString | undefined}
              max={today as ISODateString} onChange={value => change("closingDate", value ?? "")} isRequired isDisabled={Boolean(busy)} />
          </>
        )}
        <HStack gap={2} hAlign="end">
          <Button label="Annuler" onClick={onClose} isDisabled={Boolean(busy)} />
          <Button label="Enregistrer le solde" type="submit" variant="primary" isLoading={busy === "saving"} isDisabled={busy === "reading"} />
        </HStack>
      </VStack>
    </WorkspaceFormDrawer>
  );
}
