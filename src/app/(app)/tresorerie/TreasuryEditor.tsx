"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import type { ISODateString } from "@astryxdesign/core/Calendar";
import { DateInput } from "@astryxdesign/core/DateInput";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import type { BankBalance, ExpectedMovement } from "@/lib/cash-forecast";
import { removeExpectedMovement, saveExpectedMovement } from "./actions";

export type TreasuryEdit = { id: string; item?: ExpectedMovement; accountId?: string };

function pickerDate(value: string): ISODateString | undefined {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value as ISODateString : undefined;
}

export default function TreasuryEditor({ edit, accounts, today, onClose }: {
  edit: TreasuryEdit;
  accounts: BankBalance[];
  today: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const movement = edit.item;
  const [name, setName] = useState(movement?.label ?? "");
  const [amount, setAmount] = useState(String(movement?.amount ?? ""));
  const [day, setDay] = useState(movement?.expected_on ?? today);
  const [accountId, setAccountId] = useState(movement?.account_id ?? edit.accountId ?? accounts[0]?.id ?? "");
  const [direction, setDirection] = useState<string>(movement?.direction ?? "in");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const selectedAccount = accounts.find(item => item.id === accountId);
  const movementCurrency = selectedAccount ? ` (${selectedAccount.currency})` : "";

  async function submit(remove = false) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const result = remove && movement
        ? await removeExpectedMovement({ id: edit.id, updatedAt: movement.updated_at })
        : await saveExpectedMovement({
          id: edit.id, updatedAt: movement?.updated_at, accountId, label: name, day,
          direction: direction === "out" ? "out" : "in", amount,
        });

      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
      onClose();
    } catch {
      setError("Impossible de confirmer l’enregistrement. Réessayez.");
    } finally {
      setSaving(false);
    }
  }

  const title = movement ? "Modifier le mouvement prévu" : "Ajouter un mouvement prévu";

  return (
    <WorkspaceFormDrawer title={title} open saving={saving} onClose={onClose}>
      <VStack as="form" gap={4} onSubmit={event => { event.preventDefault(); void submit(); }}>
        {error && <Banner status="error" role="alert" title={error} />}
        <TextInput label="Libellé" value={name} onChange={setName} isRequired isDisabled={saving} />
        <Selector label="Compte bancaire" value={accountId} onChange={setAccountId} isRequired isDisabled={saving}
          options={accounts.map(item => ({ value: item.id, label: `${item.name} (${item.currency})` }))} />
        <Selector label="Type de mouvement" value={direction} onChange={setDirection} isRequired isDisabled={saving}
          options={[{ value: "in", label: "Encaissement" }, { value: "out", label: "Décaissement" }]} />
        <TextInput label={`Montant${movementCurrency}`} value={amount} onChange={setAmount}
          inputMode="decimal" isRequired isDisabled={saving} />
        <DateInput label="Date prévue" value={pickerDate(day)} onChange={value => setDay(value ?? "")}
          min={pickerDate(today)} isRequired isDisabled={saving} />
        <HStack gap={2} hAlign="end" wrap="wrap">
          {movement && (
            <Button label="Retirer de la prévision" variant="destructive" isDisabled={saving}
              clickAction={async () => {
                if (window.confirm(`Retirer « ${movement.label} » de la prévision ?`)) await submit(true);
              }} />
          )}
          <Button label="Annuler" onClick={onClose} isDisabled={saving} />
          <Button label="Enregistrer" type="submit" variant="primary" isLoading={saving} />
        </HStack>
      </VStack>
    </WorkspaceFormDrawer>
  );
}
