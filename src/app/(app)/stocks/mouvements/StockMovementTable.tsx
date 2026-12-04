"use client";

import Link from "next/link";
import { VStack } from "@astryxdesign/core/Layout";
import { Button } from "@astryxdesign/core/Button";
import { Table, proportional, type TableColumn } from "@astryxdesign/core/Table";

type Row = {
  id: string;
  date: string;
  article: string;
  kind: string;
  delta: string;
  balance: string;
  document: { href: string; label: string } | null;
  note: string;
};

const columns: TableColumn<Row>[] = [
  { key: "date", header: "Date", width: proportional(1) },
  { key: "article", header: "Article", width: proportional(1) },
  { key: "kind", header: "Mouvement", width: proportional(1) },
  { key: "delta", header: "Variation", align: "end" },
  { key: "balance", header: "Stock après", align: "end" },
  { key: "document", header: "Document", width: proportional(1), renderCell: ({ document }) =>
    document ? <Button as={Link} {...document} size="sm" variant="ghost" /> : "—" },
  { key: "note", header: "Note", width: proportional(1) },
];

export default function StockMovementTable({ rows }: { rows: Row[] }) {
  return (
    <VStack className="tbl">
      <Table data={rows} columns={columns} idKey="id" density="compact" hasHover />
    </VStack>
  );
}
