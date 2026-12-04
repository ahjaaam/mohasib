"use client";

import { useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { receivablesToday } from "@/lib/customer-receivables";
import { nextMonthlyBillingDate } from "@/lib/invoice-recurrence";

type Schedule = { billing_day: number; next_run_on: string; last_run_on: string | null; enabled: boolean };
const days = Array.from({ length: 31 }, (_, index) => String(index + 1));

function displayDate(date: string) {
  return new Intl.DateTimeFormat("fr-MA", { dateStyle: "long", timeZone: "UTC" })
    .format(new Date(`${date}T12:00:00Z`));
}

export default function InvoiceRecurrence({ invoiceId }: { invoiceId: string }) {
  const endpoint = `/api/invoices/${invoiceId}/recurrence`;
  const [open, setOpen] = useState(false);
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [day, setDay] = useState("1");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [allowed, setAllowed] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { signal: controller.signal }).then(async (response) => {
      if (response.status === 403) {
        setAllowed(false);
        return;
      }
      if (!response.ok) throw new Error("Impossible de charger la planification.");
      const { schedule: current } = await response.json();
      setSchedule(current);
      if (current) setDay(String(current.billing_day));
    }).catch((reason) => {
      if (!controller.signal.aborted) setError(reason.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [endpoint]);

  async function save(enabled: boolean) {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, billingDay: Number(day) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setSchedule(result.schedule);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Impossible d’enregistrer la planification.");
    } finally {
      setSaving(false);
    }
  }

  if (!allowed) return null;
  const today = receivablesToday();
  const next = schedule?.enabled && schedule.billing_day === Number(day)
    ? schedule.next_run_on
    : nextMonthlyBillingDate(today, Number(day), schedule?.last_run_on);

  return (
    <VStack gap={2}>
      <Button label={schedule ? "Gérer la récurrence" : "Rendre récurrente"} size="sm"
        isDisabled={loading || saving} onClick={() => setOpen(!open)} aria-expanded={open} />
      {schedule?.enabled && !open && <Text size="sm">Prochain brouillon le {displayDate(schedule.next_run_on)}</Text>}
      {schedule && !schedule.enabled && !open && <Text size="sm">Récurrence en pause</Text>}
      {open && (
        <VStack gap={2}>
          <Selector label="Jour de facturation mensuelle" options={days} value={day} onChange={setDay} width="100%" />
          <Text size="sm">Prochain brouillon le {displayDate(next)}. Pour les mois plus courts, le dernier jour du mois est utilisé.</Text>
          <Button label="Enregistrer la récurrence" size="sm" isLoading={saving} onClick={() => save(true)} />
          {schedule?.enabled && <Button label="Mettre en pause" size="sm" variant="ghost" isDisabled={saving} onClick={() => save(false)} />}
        </VStack>
      )}
      {error && <p role="alert">{error}</p>}
    </VStack>
  );
}
