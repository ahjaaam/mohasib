"use client";

import { useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import type { ISODateString } from "@astryxdesign/core/Calendar";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { createClient } from "@/lib/supabase/client";

type Rate = { rate_code: string; valid_from: string; rate: number };

export default function PilotTaxPolicy({ companyId }: { companyId: string }) {
  const [taxPoint, setTaxPoint] = useState("");
  const [rounding, setRounding] = useState("rate_bucket");
  const [goLive, setGoLive] = useState<ISODateString>();
  const [rates, setRates] = useState<Rate[]>([]);
  const [rateCode, setRateCode] = useState("");
  const [rateValue, setRateValue] = useState("");
  const [rateFrom, setRateFrom] = useState<ISODateString>();
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    let current = true;
    const db = createClient();
    void Promise.all([
      db.from("company_tax_policies").select("tax_point,rounding_policy").eq("company_id", companyId).maybeSingle(),
      db.from("company_vat_rates").select("rate_code,valid_from,rate").eq("company_id", companyId).order("valid_from", { ascending: false }),
      db.from("companies").select("pilot_go_live_date").eq("id", companyId).single(),
    ]).then(([policy, dates, company]) => {
      if (!current) return;
      if (policy.error || dates.error || company.error) {
        setStatus("La politique TVA n’a pas pu être chargée.");
        return;
      }
      setTaxPoint(policy.data?.tax_point ?? "");
      setRounding(policy.data?.rounding_policy ?? "rate_bucket");
      setGoLive(company.data?.pilot_go_live_date ?? undefined);
      setRates(dates.data ?? []);
      setReady(true);
    });
    return () => { current = false; };
  }, [companyId]);

  async function save() {
    const hasRate = !!(rateCode || rateValue || rateFrom);
    const rate = Number(rateValue.replace(",", "."));
    if (hasRate && (!rateCode.trim() || !rateFrom || !rateValue.trim() || !Number.isFinite(rate) || rate < 0 || rate > 100)) {
      setStatus("Renseignez le code, la date d’effet et un taux valide.");
      return;
    }
    setSaving(true);
    const db = createClient();
    const result = await db.rpc("save_pilot_tax_policy", {
      p_company: companyId, p_tax_point: taxPoint || null, p_rounding: rounding, p_go_live: goLive ?? null,
      p_rate_code: hasRate ? rateCode.trim() : null, p_valid_from: rateFrom ?? null, p_rate: hasRate ? rate : null,
    });
    setSaving(false);
    if (result.error) {
      setStatus("La politique TVA n’a pas pu être enregistrée. Vérifiez la date et le taux.");
      return;
    }
    if (rateFrom && hasRate) {
      const code = rateCode.trim();
      setRates(previous => [...previous.filter(item => item.rate_code !== code || item.valid_from !== rateFrom),
        { rate_code: code, valid_from: rateFrom, rate }].sort((a, b) => b.valid_from.localeCompare(a.valid_from)));
      setRateCode("");
      setRateValue("");
      setRateFrom(undefined);
    }
    setStatus("Politique enregistrée · validation comptable en attente.");
  }

  return (
    <VStack as="section" gap={3} aria-label="Politique TVA du pilote">
      <Text weight="semibold">Politique TVA et démarrage du pilote</Text>
      <Text type="supporting">Validation comptable en attente.</Text>
      <HStack gap={3} wrap="wrap">
        <Selector label="Fait générateur" value={taxPoint} onChange={setTaxPoint} isDisabled={!ready || saving}
          placeholder="À déterminer" options={[
            { value: "", label: "À déterminer" },
            { value: "cash", label: "Encaissement" },
            { value: "debit", label: "Débit" },
          ]} />
        <Selector label="Arrondi de la TVA" value={rounding} onChange={setRounding} isDisabled={!ready || saving}
          options={[{ value: "rate_bucket", label: "Par taux" }, { value: "line", label: "Par ligne" }]} />
        <DateInput label="Date de démarrage" value={goLive} onChange={setGoLive} isDisabled={!ready || saving} />
      </HStack>
      <HStack gap={3} wrap="wrap">
        <TextInput label="Code du taux" value={rateCode} onChange={setRateCode} isDisabled={!ready || saving} />
        <TextInput label="Taux (%)" value={rateValue} onChange={setRateValue} isDisabled={!ready || saving} inputMode="decimal" />
        <DateInput label="Date d’effet du taux" value={rateFrom} onChange={setRateFrom} isDisabled={!ready || saving} />
      </HStack>
      {rates.map(rate => <Text key={`${rate.rate_code}-${rate.valid_from}`} type="supporting">
        {rate.rate_code} · {rate.rate}% · à partir du {rate.valid_from}
      </Text>)}
      <Button variant="secondary" label="Enregistrer la politique TVA" onClick={() => void save()} isDisabled={!ready || saving} />
      {status && <Text as="p" role="status" type="supporting">{status}</Text>}
    </VStack>
  );
}
