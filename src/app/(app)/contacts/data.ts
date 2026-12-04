import { visibleDocumentAreas } from "@/lib/document-area";
import { ROUTES } from "@/lib/routes";
import { supplierNameKey, supplierSummaries } from "@/lib/supplier-profiles";
import type { createClient } from "@/lib/supabase/client";
import type { Client, Receipt } from "@/types";

export type ContactKind = "client" | "supplier";
type ContactDetails = Pick<Client, "id" | "name" | "email" | "phone">;
type Purchase = Pick<Receipt, "id" | "status" | "ocr_data" | "created_at">;

export interface ContactRow extends Record<string, unknown>, ContactDetails {
  kind: ContactKind;
  href?: string;
}

const PAGE_SIZE = 500;

async function readAll<T>(readPage: (from: number, to: number) => PromiseLike<{
  data: T[] | null;
  error: { message: string } | null;
}>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await readPage(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

export async function loadContacts(
  db: ReturnType<typeof createClient>,
  ownerId: string,
  canReadClients: boolean,
  canReadSuppliers: boolean,
) {
  const [clients, suppliers, purchases] = await Promise.all([
    canReadClients ? readAll<ContactDetails>((from, to) => db.from("clients")
      .select("id,name,email,phone").eq("user_id", ownerId).is("dossier_id", null)
      .order("id").range(from, to)) : [],
    canReadSuppliers ? readAll<ContactDetails>((from, to) => db.from("supplier_contacts")
      .select("id,name,email,phone").eq("user_id", ownerId)
      .order("id").range(from, to)) : [],
    canReadSuppliers ? readAll<Purchase>((from, to) => db.from("receipts")
      .select("id,status,ocr_data,created_at").eq("user_id", ownerId).is("dossier_id", null)
      .in("document_area", visibleDocumentAreas("purchases")).neq("status", "ignored")
      .order("created_at", { ascending: false }).order("id").range(from, to)) : [],
  ]);

  return buildContactRows(clients, suppliers, purchases);
}

export function buildContactRows(clients: ContactDetails[], suppliers: ContactDetails[], purchases: Purchase[]) {
  const suppliersByName = new Map<string, ContactRow>();

  for (const supplier of supplierSummaries(purchases)) {
    suppliersByName.set(supplierNameKey(supplier.name), {
      id: `purchase:${supplier.receiptIds[0]}`,
      name: supplier.name,
      kind: "supplier",
      email: null,
      phone: null,
      href: `${ROUTES.INBOX}/fournisseurs/${supplier.receiptIds[0]}`,
    });
  }

  for (const supplier of suppliers) {
    const key = supplierNameKey(supplier.name);
    suppliersByName.set(key, {
      ...supplier,
      id: `supplier:${supplier.id}`,
      kind: "supplier",
      href: suppliersByName.get(key)?.href,
    });
  }

  return [
    ...clients.map((client): ContactRow => ({
      ...client,
      id: `client:${client.id}`,
      kind: "client",
      href: `${ROUTES.CLIENTS}/${client.id}`,
    })),
    ...suppliersByName.values(),
  ].sort((a, b) => a.name.localeCompare(b.name, "fr"));
}
