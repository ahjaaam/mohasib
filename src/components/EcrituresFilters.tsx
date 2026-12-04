"use client";

import { useRouter } from "next/navigation";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import type { JournalCode } from "@/types/fiduciaire";
import { JOURNAL_LABELS as JOURNAL_SHORT_LABELS } from "@/types/fiduciaire";

export type JournalFilter = JournalCode | "ALL";
export const JOURNAL_OPTIONS: JournalFilter[] = ["ALL", "VT", "AC", "BQ", "CA", "OD"];

export default function EcrituresFilters({
  basePath,
  period,
  journal,
  search,
}: {
  basePath: string;
  period: string;
  journal: JournalFilter;
  search: string;
}) {
  const router = useRouter();

  function navigate(next: { periode?: string; journal?: string }) {
    const params = new URLSearchParams({
      periode: next.periode ?? period,
      journal: next.journal ?? journal,
      ...(search ? { q: search } : {}),
    });
    router.push(`${basePath}?${params.toString()}`);
  }

  return (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <HStack as="label" gap={2} vAlign="center">
        <Text type="label" size="sm">Période</Text>
        <input type="month" defaultValue={period} className="input w-36"
          onChange={(e) => navigate({ periode: e.target.value })} />
      </HStack>
      <HStack as="label" gap={2} vAlign="center">
        <Text type="label" size="sm">Journal</Text>
        <select defaultValue={journal} className="input w-44" onChange={(e) => navigate({ journal: e.target.value })}>
          {JOURNAL_OPTIONS.map((j) => (
            <option key={j} value={j}>
              {j === "ALL" ? "Tous les journaux" : `${j} — ${JOURNAL_SHORT_LABELS[j]}`}
            </option>
          ))}
        </select>
      </HStack>
    </HStack>
  );
}
