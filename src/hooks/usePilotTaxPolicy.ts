"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { InvoiceTaxRounding } from "@/lib/invoice-discounts";

export function usePilotTaxPolicy(ownerId: string | undefined, issueDate: string) {
  const [state, setState] = useState<{ query: string; rates: number[]; rounding: InvoiceTaxRounding }>();
  const query = `${ownerId}/${issueDate}`;
  useEffect(() => {
    if (!ownerId || !issueDate) return;
    let active = true;
    void (async () => {
      const db = createClient();
      const company = await db.from("companies").select("id").eq("user_id", ownerId).maybeSingle();
      if (!company.data) return;
      const [policy, rows] = await Promise.all([
        db.from("company_tax_policies").select("rounding_policy").eq("company_id", company.data.id).maybeSingle(),
        db.from("company_vat_rates").select("rate_code,rate,valid_from").eq("company_id", company.data.id)
          .lte("valid_from", issueDate).order("valid_from", { ascending: false }),
      ]);
      const byCode = new Map<string, number>();
      for (const row of rows.data ?? []) if (!byCode.has(row.rate_code)) byCode.set(row.rate_code, Number(row.rate));
      if (active) setState({ query, rates: [...new Set(byCode.values())].sort((a, b) => a - b),
        rounding: policy.data?.rounding_policy === "line" ? "line" : "rate_bucket" });
    })();
    return () => { active = false; };
  }, [ownerId, issueDate, query]);
  return state?.query === query ? state : { rates: [], rounding: "rate_bucket" as const };
}
